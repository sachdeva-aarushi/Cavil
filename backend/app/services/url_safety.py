from __future__ import annotations

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

ALLOWED_SCHEMES: frozenset[str] = frozenset({"http", "https"})

BLOCKED_HOSTNAMES: frozenset[str] = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata.google.internal",
        "metadata.goog",
        "169.254.169.254",
        "0.0.0.0",
        "::",
        "::1",
    }
)

BLOCKED_SUFFIXES: tuple[str, ...] = (
    ".localhost",
    ".local",
    ".internal",
    ".localdomain",
    ".home.arpa",
)

TRACKING_QUERY_PARAMS: frozenset[str] = frozenset(
    {
        "fbclid",
        "gclid",
        "dclid",
        "msclkid",
        "mc_cid",
        "mc_eid",
        "igshid",
    }
)

CGNAT_NETWORK = ipaddress.IPv4Network("100.64.0.0/10")

DnsResolverFn = Callable[[str, int], Awaitable[list[str]]]


class InvalidUrlError(ValueError):
    """Raised when a URL is malformed, missing a host, or embeds credentials."""

    code: str = "INVALID_URL"


class SsrfBlockedError(ValueError):
    """Raised when a URL violates SSRF safety rules."""

    code: str = "SSRF_BLOCKED"


class DnsResolutionError(RuntimeError):
    """Raised when DNS lookup fails for an otherwise syntactically safe public host."""

    code: str = "DNS_RESOLUTION_FAILED"


@dataclass(frozen=True)
class ValidatedUrl:
    """Validated public URL with resolved non-private IP addresses."""

    normalized_url: str
    canonical_url: str
    scheme: str
    hostname: str
    port: int
    resolved_ips: tuple[str, ...]


def is_blocked_ip(ip_str: str) -> bool:
    """Return True if the IP address is non-public, CGNAT, loopback, link-local, or reserved."""
    clean = ip_str.split("%", 1)[0].strip("[]")
    try:
        ip_obj = ipaddress.ip_address(clean)
    except ValueError:
        return True

    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj.ipv4_mapped is not None and is_blocked_ip(str(ip_obj.ipv4_mapped)):
            return True
        if ip_obj.sixtofour is not None and is_blocked_ip(str(ip_obj.sixtofour)):
            return True
        if ip_obj.teredo is not None:
            for endpoint in ip_obj.teredo:
                if is_blocked_ip(str(endpoint)):
                    return True

    if (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
        or not ip_obj.is_global
    ):
        return True

    return bool(isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in CGNAT_NETWORK)


def _is_blocked_hostname(hostname: str) -> bool:
    """Check whether a hostname matches localhost, metadata, or internal suffixes."""
    normalized = hostname.strip().rstrip(".").lower()
    if not normalized:
        return True
    if normalized in BLOCKED_HOSTNAMES:
        return True
    return any(normalized.endswith(suffix) for suffix in BLOCKED_SUFFIXES)


def canonicalize_url(raw_url: str) -> str:
    """Normalize scheme/host, strip fragments and tracking query parameters, and normalize path."""
    parsed = urlsplit(raw_url.strip())
    scheme = parsed.scheme.lower()
    hostname = (parsed.hostname or "").lower()
    try:
        port = parsed.port
    except ValueError as exc:
        raise InvalidUrlError("URL contains an invalid port.") from exc

    if ":" in hostname:
        host_part = f"[{hostname}]"
    else:
        host_part = hostname

    if port is not None and not (
        (scheme == "http" and port == 80) or (scheme == "https" and port == 443)
    ):
        netloc = f"{host_part}:{port}"
    else:
        netloc = host_part

    path = parsed.path or "/"
    filtered_query = [
        (key, value)
        for key, value in parse_qsl(parsed.query, keep_blank_values=True)
        if not key.lower().startswith("utm_") and key.lower() not in TRACKING_QUERY_PARAMS
    ]
    query_str = urlencode(filtered_query, doseq=True)
    return urlunsplit((scheme, netloc, path, query_str, ""))


async def resolve_host_ips(hostname: str, port: int) -> list[str]:
    """Resolve all A/AAAA IP addresses for a hostname using a worker thread."""

    def _lookup() -> list[str]:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        ips: list[str] = []
        for _family, _socktype, _proto, _canonname, sockaddr in infos:
            ip_val = str(sockaddr[0]).split("%", 1)[0]
            if ip_val not in ips:
                ips.append(ip_val)
        return ips

    try:
        ips = await asyncio.to_thread(_lookup)
    except OSError as exc:
        raise DnsResolutionError(f"DNS lookup failed for host '{hostname}': {exc}") from exc

    if not ips:
        raise DnsResolutionError(f"DNS lookup returned no addresses for host '{hostname}'.")
    return ips


async def validate_and_resolve_url(
    url: str,
    *,
    dns_resolver: DnsResolverFn | None = None,
) -> ValidatedUrl:
    """Validate URL syntax, enforce SSRF host/scheme rules, and verify all resolved IPs."""
    raw = (url or "").strip()
    if not raw or any(ch.isspace() for ch in raw):
        raise InvalidUrlError("URL must be a non-empty string without whitespace.")

    parsed = urlsplit(raw)
    scheme = parsed.scheme.lower()
    if not scheme:
        raise InvalidUrlError("URL must include an explicit http:// or https:// scheme.")
    if scheme not in ALLOWED_SCHEMES:
        raise SsrfBlockedError(
            f"URL scheme '{scheme}' is blocked; only http and https are allowed."
        )

    if parsed.username is not None or parsed.password is not None:
        raise InvalidUrlError("URLs with embedded credentials are not allowed.")

    hostname = (parsed.hostname or "").strip()
    if not hostname:
        raise InvalidUrlError("URL must contain a valid hostname.")

    try:
        port = parsed.port
    except ValueError as exc:
        raise InvalidUrlError("URL contains an invalid port number.") from exc
    resolved_port = port if port is not None else (443 if scheme == "https" else 80)
    if resolved_port < 1 or resolved_port > 65535:
        raise InvalidUrlError("URL port must be between 1 and 65535.")

    if _is_blocked_hostname(hostname):
        raise SsrfBlockedError(f"Access to restricted host '{hostname}' is blocked.")

    # Check IP literals immediately without DNS lookup
    stripped_host = hostname.strip("[]").split("%", 1)[0]
    try:
        ip_literal = ipaddress.ip_address(stripped_host)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if is_blocked_ip(str(ip_literal)):
            raise SsrfBlockedError(
                f"Access to restricted IP address '{ip_literal}' is blocked."
            )
        resolved_ips = (str(ip_literal),)
    else:
        resolver = dns_resolver or resolve_host_ips
        ips = await resolver(hostname, resolved_port)
        for ip_val in ips:
            if is_blocked_ip(ip_val):
                raise SsrfBlockedError(
                    f"Host '{hostname}' resolved to restricted IP '{ip_val}'."
                )
        resolved_ips = tuple(ips)

    normalized_url = urlunsplit(
        (
            scheme,
            parsed.netloc.lower() if parsed.netloc else hostname.lower(),
            parsed.path or "/",
            parsed.query,
            "",
        )
    )
    canonical = canonicalize_url(normalized_url)
    return ValidatedUrl(
        normalized_url=normalized_url,
        canonical_url=canonical,
        scheme=scheme,
        hostname=hostname.lower(),
        port=resolved_port,
        resolved_ips=resolved_ips,
    )
