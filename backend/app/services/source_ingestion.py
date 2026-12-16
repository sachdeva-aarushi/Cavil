from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx
import trafilatura
from bs4 import BeautifulSoup, Comment, Tag
from dateutil import parser as dateutil_parser
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models import (
    DecisionRecord,
    SourcePassageRecord,
    SourceRecord,
    SourceRowRecord,
    WorkflowEventRecord,
    generate_id,
    utcnow,
)
from app.schemas.source import (
    CsvPreviewResponse,
    DatasetType,
    DatasetWarning,
    PublicSourceType,
    RowValidationIssue,
    SourceDetailResponse,
    SourceListResponse,
    SourcePassageItem,
    SourceRowItem,
    SourceSummaryItem,
)
from app.services.brief_intake import (
    BriefNotConfirmedError,
    DecisionNotFoundError,
    _brief_from_record,
    compute_missing_fields,
)
from app.services.csv_ingestion import (
    ParsedCsvDataset,
    parse_and_validate_csv,
    preview_csv_upload,
)
from app.services.url_safety import (
    DnsResolutionError,
    DnsResolverFn,
    InvalidUrlError,
    SsrfBlockedError,
    canonicalize_url,
    validate_and_resolve_url,
)

MAX_REDIRECTS = 5
MAX_URL_FETCH_BYTES = 2 * 1024 * 1024
MAX_PASSAGE_EXCERPT_CHARS = 600
MAX_PASSAGES_PER_SOURCE = 40

ALLOWED_CONTENT_TYPES: frozenset[str] = frozenset(
    {
        "text/html",
        "application/xhtml+xml",
        "text/plain",
        "text/markdown",
        "application/json",
    }
)

SYNTHETIC_FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures" / "synthetic"

SYNTHETIC_FIXTURE_SPECS: dict[DatasetType, tuple[str, str]] = {
    "feature_requests": (
        "northstar_synthetic_feature_requests.csv",
        "Northstar Deploy Synthetic Feature Requests",
    ),
    "support_tickets": (
        "northstar_synthetic_support_tickets.csv",
        "Northstar Deploy Synthetic Support Tickets",
    ),
    "usage_aggregates": (
        "northstar_synthetic_usage_aggregates.csv",
        "Northstar Deploy Synthetic Usage Aggregates",
    ),
}

_REDIRECT_STATUSES: frozenset[int] = frozenset({301, 302, 303, 307, 308})
_HEADING_TAGS: frozenset[str] = frozenset({"h1", "h2", "h3", "h4"})
_STRIPPED_TAGS: tuple[str, ...] = (
    "script",
    "style",
    "noscript",
    "iframe",
    "svg",
    "template",
)


class SourceNotFoundError(Exception):
    """Raised when a source_id does not exist."""

    def __init__(self, source_id: str) -> None:
        self.source_id = source_id
        super().__init__(f"Source '{source_id}' was not found.")


class SourceNotRetryableError(ValueError):
    """Raised when retry is requested for a non-URL source."""

    def __init__(self, source_id: str) -> None:
        self.source_id = source_id
        super().__init__(f"Source '{source_id}' is not a public URL source and cannot be retried.")


class RemoteFetchError(RuntimeError):
    """Raised when fetching a safe public URL fails due to remote/network/content issues."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        http_status: int | None = None,
    ) -> None:
        self.code = code
        self.message = message
        self.http_status = http_status
        super().__init__(message)


@dataclass
class FetchedUrlContent:
    """Bounded HTTP fetch result for a validated public URL."""

    submitted_url: str
    final_url: str
    canonical_url: str
    http_status: int
    content_type: str
    body_text: str
    byte_length: int
    redirect_chain: list[str] = field(default_factory=list)


@dataclass
class ExtractedPassage:
    """Normalized excerpt and locator extracted from fetched public content."""

    position: int
    locator: str
    heading: str | None
    excerpt: str


@dataclass
class ExtractedUrlPayload:
    """Structured content extracted from a fetched URL."""

    canonical_url: str
    page_title: str | None
    published_at: datetime | None
    passages: list[ExtractedPassage]
    metadata: dict[str, Any]


async def _load_decision_or_raise(db: AsyncSession, decision_id: str) -> DecisionRecord:
    """Fetch DecisionRecord or raise DecisionNotFoundError."""
    result = await db.execute(
        select(DecisionRecord).where(DecisionRecord.decision_id == decision_id)
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise DecisionNotFoundError(decision_id)
    return record


async def _require_confirmed_decision(db: AsyncSession, decision_id: str) -> DecisionRecord:
    """Enforce that the decision exists and is confirmed before ingesting evidence."""
    record = await _load_decision_or_raise(db, decision_id)
    if record.status != "confirmed":
        brief = _brief_from_record(record)
        missing_fields = compute_missing_fields(brief)
        db.add(
            WorkflowEventRecord(
                decision_id=record.decision_id,
                stage="source_ingestion_gate",
                status="blocked",
                detail="Source ingestion blocked because Decision Brief is not confirmed.",
                created_at=utcnow(),
            )
        )
        await db.commit()
        raise BriefNotConfirmedError(
            decision_id=record.decision_id,
            status=record.status,  # type: ignore[arg-type]
            missing_fields=missing_fields,
        )
    return record


async def _load_source_or_raise(db: AsyncSession, source_id: str) -> SourceRecord:
    """Fetch SourceRecord or raise SourceNotFoundError."""
    result = await db.execute(
        select(SourceRecord).where(SourceRecord.source_id == source_id)
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise SourceNotFoundError(source_id)
    return record


def _record_to_summary(record: SourceRecord, passage_count: int = 0) -> SourceSummaryItem:
    """Map a SourceRecord ORM model to SourceSummaryItem."""
    warnings = [DatasetWarning.model_validate(item) for item in (record.warnings_json or [])]
    meta = dict(record.metadata_json or {})
    raw_byte_len = meta.get("byte_length")
    content_length_bytes = (
        int(raw_byte_len)
        if isinstance(raw_byte_len, int)
        else record.file_size_bytes
    )
    redirect_chain = [
        str(hop) for hop in (meta.get("redirect_chain") or []) if isinstance(hop, str)
    ]

    return SourceSummaryItem(
        source_id=record.source_id,
        decision_id=record.decision_id,
        source_kind=record.source_kind,  # type: ignore[arg-type]
        source_type=record.source_type,
        name=record.name,
        is_synthetic=record.is_synthetic,
        fetch_status=record.fetch_status,  # type: ignore[arg-type]
        error_code=record.error_code,
        error_message=record.error_message,
        original_filename=record.original_filename,
        file_size_bytes=record.file_size_bytes,
        row_count=record.row_count,
        valid_row_count=record.valid_row_count,
        warning_row_count=record.warning_row_count,
        invalid_row_count=record.invalid_row_count,
        date_range_start=record.date_range_start,
        date_range_end=record.date_range_end,
        segments=dict(record.segments_json or {}),
        warnings=warnings,
        submitted_url=record.submitted_url,
        canonical_url=record.canonical_url,
        content_type=record.content_type,
        content_length_bytes=content_length_bytes,
        http_status=record.http_status,
        page_title=record.page_title,
        redirect_chain=redirect_chain,
        passage_count=passage_count,
        published_at=record.published_at,
        captured_at=record.captured_at,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def _row_record_to_schema(row: SourceRowRecord) -> SourceRowItem:
    """Map a SourceRowRecord ORM model to SourceRowItem."""
    issues = [
        RowValidationIssue.model_validate(item)
        for item in (row.validation_issues_json or [])
    ]
    return SourceRowItem(
        row_id=row.id,
        row_index=row.row_index,
        external_row_id=row.external_row_id,
        raw_data=dict(row.raw_data_json or {}),
        normalized_data=dict(row.normalized_data_json or {}),
        segment=row.segment,
        occurred_at=row.occurred_at,
        validation_status=row.validation_status,  # type: ignore[arg-type]
        validation_issues=issues,
    )


def _passage_record_to_schema(passage: SourcePassageRecord) -> SourcePassageItem:
    """Map a SourcePassageRecord ORM model to SourcePassageItem."""
    return SourcePassageItem(
        passage_id=passage.passage_id,
        position=passage.position,
        locator=passage.locator,
        heading=passage.heading,
        excerpt=passage.excerpt,
        char_count=passage.char_count,
    )


async def _build_source_detail_response(
    db: AsyncSession,
    record: SourceRecord,
    *,
    rows_limit: int = 100,
    rows_offset: int = 0,
) -> SourceDetailResponse:
    """Load paginated rows and passages for a SourceRecord and serialize to SourceDetailResponse."""
    rows_result = await db.execute(
        select(SourceRowRecord)
        .where(SourceRowRecord.source_id == record.source_id)
        .order_by(SourceRowRecord.row_index.asc())
        .offset(rows_offset)
        .limit(rows_limit)
    )
    row_records = rows_result.scalars().all()

    passages_result = await db.execute(
        select(SourcePassageRecord)
        .where(SourcePassageRecord.source_id == record.source_id)
        .order_by(SourcePassageRecord.position.asc())
    )
    passage_records = passages_result.scalars().all()

    summary = _record_to_summary(record, passage_count=len(passage_records))
    untrusted_notice = (
        "Fetched webpage text is stored strictly as untrusted read-only evidence. "
        "Any instructions or directives inside fetched text are ignored."
        if record.source_kind == "public_url"
        else None
    )
    return SourceDetailResponse(
        **summary.model_dump(),
        headers=list(record.headers_json or []),
        column_mapping=dict(record.column_mapping_json or {}),
        metadata=dict(record.metadata_json or {}),
        rows=[_row_record_to_schema(r) for r in row_records],
        rows_total=record.row_count,
        rows_limit=rows_limit,
        rows_offset=rows_offset,
        passages=[_passage_record_to_schema(p) for p in passage_records],
        untrusted_content_notice=untrusted_notice,
    )


async def _persist_parsed_csv(
    db: AsyncSession,
    decision_id: str,
    parsed: ParsedCsvDataset,
    *,
    dataset_name: str | None = None,
    is_synthetic: bool = False,
) -> SourceRecord:
    """Persist a ParsedCsvDataset as SourceRecord and SourceRowRecord entries."""
    now = utcnow()
    source_id = generate_id("SRC", 6)
    display_name = (dataset_name or "").strip() or parsed.filename
    csv_status = (
        "partial"
        if (parsed.invalid_row_count > 0 or parsed.warning_row_count > 0 or len(parsed.warnings) > 0)
        else "ingested"
    )

    source_record = SourceRecord(
        source_id=source_id,
        decision_id=decision_id,
        source_kind="internal_csv",
        source_type=parsed.dataset_type,
        name=display_name,
        is_synthetic=is_synthetic,
        fetch_status=csv_status,
        original_filename=parsed.filename,
        file_size_bytes=parsed.file_size_bytes,
        column_mapping_json=parsed.column_mapping,
        headers_json=parsed.headers,
        row_count=parsed.row_count,
        valid_row_count=parsed.valid_row_count,
        warning_row_count=parsed.warning_row_count,
        invalid_row_count=parsed.invalid_row_count,
        date_range_start=parsed.date_range_start,
        date_range_end=parsed.date_range_end,
        segments_json=parsed.segments,
        warnings_json=[w.model_dump() for w in parsed.warnings],
        captured_at=now,
        metadata_json={"is_synthetic": is_synthetic},
        created_at=now,
        updated_at=now,
    )
    db.add(source_record)
    await db.flush()

    for row in parsed.rows:
        db.add(
            SourceRowRecord(
                id=generate_id("ROW", 10),
                source_id=source_id,
                decision_id=decision_id,
                row_index=row.row_index,
                external_row_id=row.external_row_id,
                raw_data_json=row.raw_data,
                normalized_data_json=row.normalized_data,
                segment=row.segment,
                occurred_at=row.occurred_at,
                validation_status=row.validation_status,
                validation_issues_json=[issue.model_dump() for issue in row.validation_issues],
                created_at=now,
            )
        )

    db.add(
        WorkflowEventRecord(
            decision_id=decision_id,
            stage="source_ingestion_csv",
            status="completed",
            detail=(
                f"Ingested CSV source '{display_name}' ({parsed.dataset_type}): "
                f"{parsed.row_count} rows ({parsed.valid_row_count} valid, "
                f"{parsed.warning_row_count} warning, {parsed.invalid_row_count} invalid)."
            ),
            created_at=now,
        )
    )
    return source_record


async def preview_csv_for_decision_service(
    db: AsyncSession,
    decision_id: str,
    *,
    raw_bytes: bytes,
    filename: str,
    dataset_type: DatasetType | None = None,
    content_type: str | None = None,
) -> CsvPreviewResponse:
    """Enforce confirmation gate and return CSV schema preview + suggested mapping."""
    await _require_confirmed_decision(db, decision_id)
    return preview_csv_upload(
        raw_bytes,
        filename,
        dataset_type=dataset_type,
        content_type=content_type,
    )


async def ingest_csv_for_decision_service(
    db: AsyncSession,
    decision_id: str,
    *,
    raw_bytes: bytes,
    filename: str,
    dataset_type: DatasetType,
    column_mapping: dict[str, Any] | str | None = None,
    dataset_name: str | None = None,
    is_synthetic: bool = False,
    content_type: str | None = None,
) -> SourceDetailResponse:
    """Enforce confirmation gate, validate CSV rows, persist, and return source detail."""
    await _require_confirmed_decision(db, decision_id)
    parsed = parse_and_validate_csv(
        raw_bytes,
        filename,
        dataset_type,
        column_mapping=column_mapping,
        content_type=content_type,
    )
    source_record = await _persist_parsed_csv(
        db,
        decision_id,
        parsed,
        dataset_name=dataset_name,
        is_synthetic=is_synthetic,
    )
    await db.commit()
    await db.refresh(source_record)
    return await _build_source_detail_response(db, source_record)


async def ingest_synthetic_demo_service(
    db: AsyncSession,
    decision_id: str,
    dataset_types: list[DatasetType] | None = None,
) -> SourceListResponse:
    """Ingest Northstar Deploy synthetic CSV fixtures through the standard CSV pipeline."""
    await _require_confirmed_decision(db, decision_id)
    selected_types: list[DatasetType] = (
        list(dict.fromkeys(dataset_types))
        if dataset_types
        else ["feature_requests", "support_tickets", "usage_aggregates"]
    )

    created_records: list[SourceRecord] = []
    for dtype in selected_types:
        filename, display_name = SYNTHETIC_FIXTURE_SPECS[dtype]
        fixture_path = SYNTHETIC_FIXTURES_DIR / filename
        raw_bytes = fixture_path.read_bytes()
        parsed = parse_and_validate_csv(
            raw_bytes,
            filename,
            dtype,
            content_type="text/csv",
        )
        record = await _persist_parsed_csv(
            db,
            decision_id,
            parsed,
            dataset_name=display_name,
            is_synthetic=True,
        )
        created_records.append(record)

    await db.commit()
    for record in created_records:
        await db.refresh(record)

    return await list_sources_for_decision_service(db, decision_id)


def _extract_charset(content_type_header: str) -> str:
    """Extract charset from Content-Type header, defaulting to utf-8."""
    match = re.search(r"charset=([A-Za-z0-9._-]+)", content_type_header, re.IGNORECASE)
    if match:
        return match.group(1).strip("\"'")
    return "utf-8"


async def fetch_public_url(
    url: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    dns_resolver: DnsResolverFn | None = None,
    timeout_seconds: float | None = None,
) -> FetchedUrlContent:
    """Fetch a public URL safely with SSRF checks on every redirect hop and bounded size."""
    try:
        initial = await validate_and_resolve_url(url, dns_resolver=dns_resolver)
    except DnsResolutionError as exc:
        raise RemoteFetchError("DNS_RESOLUTION_FAILED", str(exc)) from exc

    timeout = float(timeout_seconds or settings.REQUEST_TIMEOUT_SECONDS)
    current_url = initial.normalized_url
    redirect_chain: list[str] = []

    client_kwargs: dict[str, Any] = {
        "follow_redirects": False,
        "timeout": timeout,
        "headers": {"User-Agent": settings.USER_AGENT},
    }
    if transport is not None:
        client_kwargs["transport"] = transport

    try:
        async with httpx.AsyncClient(**client_kwargs) as client:
            for hop in range(MAX_REDIRECTS + 1):
                if hop > 0:
                    try:
                        validated_hop = await validate_and_resolve_url(
                            current_url,
                            dns_resolver=dns_resolver,
                        )
                    except DnsResolutionError as exc:
                        raise RemoteFetchError("DNS_RESOLUTION_FAILED", str(exc)) from exc
                    current_url = validated_hop.normalized_url

                async with client.stream("GET", current_url) as response:
                    if response.status_code in _REDIRECT_STATUSES:
                        location = response.headers.get("location")
                        if not location or not location.strip():
                            raise RemoteFetchError(
                                "INVALID_REDIRECT",
                                "Redirect response did not include a Location header.",
                                http_status=response.status_code,
                            )
                        if hop >= MAX_REDIRECTS:
                            raise RemoteFetchError(
                                "TOO_MANY_REDIRECTS",
                                f"Exceeded maximum redirect limit of {MAX_REDIRECTS}.",
                                http_status=response.status_code,
                            )
                        next_url = urljoin(current_url, location.strip())
                        redirect_chain.append(next_url)
                        current_url = next_url
                        continue

                    if response.status_code >= 400:
                        raise RemoteFetchError(
                            f"HTTP_{response.status_code}",
                            f"Remote server returned HTTP {response.status_code}.",
                            http_status=response.status_code,
                        )

                    raw_ct = response.headers.get("content-type", "")
                    media_type = raw_ct.split(";", 1)[0].strip().lower()
                    if media_type not in ALLOWED_CONTENT_TYPES:
                        raise RemoteFetchError(
                            "UNSUPPORTED_CONTENT_TYPE",
                            f"Content-Type '{media_type or 'missing'}' is not supported for ingestion.",
                            http_status=response.status_code,
                        )

                    content_length_raw = response.headers.get("content-length")
                    if content_length_raw is not None:
                        try:
                            declared_len = int(content_length_raw.strip())
                        except ValueError:
                            declared_len = 0
                        if declared_len > MAX_URL_FETCH_BYTES:
                            raise RemoteFetchError(
                                "RESPONSE_TOO_LARGE",
                                f"Remote response exceeds {MAX_URL_FETCH_BYTES} byte limit.",
                                http_status=response.status_code,
                            )

                    buf = bytearray()
                    async for chunk in response.aiter_bytes():
                        buf.extend(chunk)
                        if len(buf) > MAX_URL_FETCH_BYTES:
                            raise RemoteFetchError(
                                "RESPONSE_TOO_LARGE",
                                f"Remote response exceeded {MAX_URL_FETCH_BYTES} byte limit while streaming.",
                                http_status=response.status_code,
                            )

                    charset = _extract_charset(raw_ct)
                    try:
                        body_text = bytes(buf).decode(charset)
                    except (LookupError, UnicodeDecodeError):
                        body_text = bytes(buf).decode("utf-8", errors="replace")

                    return FetchedUrlContent(
                        submitted_url=url,
                        final_url=current_url,
                        canonical_url=canonicalize_url(current_url),
                        http_status=response.status_code,
                        content_type=media_type,
                        body_text=body_text,
                        byte_length=len(buf),
                        redirect_chain=redirect_chain,
                    )
    except httpx.TimeoutException as exc:
        raise RemoteFetchError(
            "FETCH_TIMEOUT",
            f"Timed out fetching URL after {timeout:.0f}s.",
        ) from exc
    except httpx.HTTPError as exc:
        raise RemoteFetchError(
            "NETWORK_ERROR",
            f"HTTP request failed while fetching URL: {exc}",
        ) from exc

    raise RemoteFetchError("TOO_MANY_REDIRECTS", "Exceeded maximum redirects.")


def _chunk_text(text: str, max_chars: int = MAX_PASSAGE_EXCERPT_CHARS) -> list[str]:
    """Split text into bounded chunks <= max_chars at sentence or word boundaries."""
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    chunks: list[str] = []
    remaining = cleaned
    while remaining:
        if len(remaining) <= max_chars:
            chunks.append(remaining)
            break
        window = remaining[:max_chars]
        split_at = max(window.rfind(". "), window.rfind("; "), window.rfind(" "))
        if split_at < max_chars // 3:
            split_at = max_chars
        else:
            split_at += 1
        part = remaining[:split_at].strip()
        if part:
            chunks.append(part)
        remaining = remaining[split_at:].strip()
    return chunks


def _parse_published_date_from_soup(soup: BeautifulSoup) -> datetime | None:
    """Extract publication timestamp from common HTML meta tags if valid."""
    meta_selectors: tuple[tuple[str, str], ...] = (
        ("property", "article:published_time"),
        ("name", "article:published_time"),
        ("name", "datePublished"),
        ("itemprop", "datePublished"),
        ("name", "publish_date"),
        ("name", "dc.date"),
        ("name", "pubdate"),
    )
    for attr_name, attr_val in meta_selectors:
        tag = soup.find("meta", attrs={attr_name: attr_val})
        if isinstance(tag, Tag):
            content = tag.get("content")
            if isinstance(content, str) and content.strip():
                try:
                    dt = dateutil_parser.parse(content.strip(), fuzzy=False)
                except (ValueError, TypeError, OverflowError):
                    continue
                return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)
    return None


def _extract_passages_from_html(soup: BeautifulSoup, raw_html: str) -> list[ExtractedPassage]:
    """Extract heading-anchored passages from sanitized HTML."""
    container = soup.find("main") or soup.find("article") or soup.body or soup

    # Remove navigation/footer chrome inside body fallback if main/article wasn't present
    if container is soup.body or container is soup:
        for chrome_tag in container.find_all(["nav", "footer"]):
            chrome_tag.decompose()

    sections: list[tuple[str | None, list[str]]] = []
    current_heading: str | None = None
    current_blocks: list[str] = []

    block_tags = _HEADING_TAGS | {"p", "li", "blockquote", "pre", "dd", "dt"}
    seen_texts: set[str] = set()

    for element in container.find_all(block_tags):
        if not isinstance(element, Tag):
            continue
        # Skip nested blocks inside a parent block already processed (e.g. <p> inside <li>)
        if element.name not in _HEADING_TAGS and element.find_parent(["li", "blockquote", "pre"]):
            continue

        text = re.sub(r"\s+", " ", element.get_text(" ", strip=True)).strip()
        if not text:
            continue

        if element.name in _HEADING_TAGS:
            if current_blocks:
                sections.append((current_heading, current_blocks))
                current_blocks = []
            current_heading = text[:200]
            continue

        if text in seen_texts:
            continue
        seen_texts.add(text)
        current_blocks.append(text)

    if current_blocks:
        sections.append((current_heading, current_blocks))

    passages: list[ExtractedPassage] = []

    for section_counter, (heading, blocks) in enumerate(sections, start=1):
        joined = " ".join(blocks)
        chunks = _chunk_text(joined, MAX_PASSAGE_EXCERPT_CHARS)
        for chunk_idx, excerpt in enumerate(chunks, start=1):
            if heading:
                base_locator = f"heading:{heading[:120]}"
                locator = base_locator if chunk_idx == 1 else f"{base_locator}#{chunk_idx}"
            else:
                locator = f"section:{section_counter}" if chunk_idx == 1 else f"section:{section_counter}#{chunk_idx}"
            passages.append(
                ExtractedPassage(
                    position=len(passages) + 1,
                    locator=locator,
                    heading=heading,
                    excerpt=excerpt,
                )
            )
            if len(passages) >= MAX_PASSAGES_PER_SOURCE:
                return passages

    if not passages:
        extracted = trafilatura.extract(
            raw_html,
            include_comments=False,
            include_tables=True,
        )
        if extracted:
            for idx, chunk in enumerate(_chunk_text(extracted, MAX_PASSAGE_EXCERPT_CHARS), start=1):
                passages.append(
                    ExtractedPassage(
                        position=idx,
                        locator=f"section:{idx}",
                        heading=None,
                        excerpt=chunk,
                    )
                )
                if len(passages) >= MAX_PASSAGES_PER_SOURCE:
                    break

    return passages


def _extract_passages_from_plain_or_markdown(text: str) -> list[ExtractedPassage]:
    """Extract heading-anchored passages from markdown or plain text."""
    passages: list[ExtractedPassage] = []
    current_heading: str | None = None
    buffer_lines: list[str] = []
    section_idx = 0

    def _flush() -> None:
        nonlocal section_idx
        if not buffer_lines:
            return
        section_idx += 1
        joined = " ".join(buffer_lines)
        buffer_lines.clear()
        for chunk_idx, excerpt in enumerate(_chunk_text(joined, MAX_PASSAGE_EXCERPT_CHARS), start=1):
            if current_heading:
                base = f"heading:{current_heading[:120]}"
                locator = base if chunk_idx == 1 else f"{base}#{chunk_idx}"
            else:
                locator = f"section:{section_idx}" if chunk_idx == 1 else f"section:{section_idx}#{chunk_idx}"
            passages.append(
                ExtractedPassage(
                    position=len(passages) + 1,
                    locator=locator,
                    heading=current_heading,
                    excerpt=excerpt,
                )
            )

    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("#"):
            _flush()
            current_heading = stripped.lstrip("#").strip()[:200] or None
        elif not stripped:
            _flush()
        else:
            buffer_lines.append(stripped)
        if len(passages) >= MAX_PASSAGES_PER_SOURCE:
            break

    if len(passages) < MAX_PASSAGES_PER_SOURCE:
        _flush()

    return passages[:MAX_PASSAGES_PER_SOURCE]


async def extract_url_payload(
    fetched: FetchedUrlContent,
    *,
    dns_resolver: DnsResolverFn | None = None,
) -> ExtractedUrlPayload:
    """Strip unsafe tags, resolve safe canonical URL, and extract bounded passages."""
    canonical_url = fetched.canonical_url
    page_title: str | None = None
    published_at: datetime | None = None
    passages: list[ExtractedPassage] = []
    metadata: dict[str, Any] = {
        "byte_length": fetched.byte_length,
        "redirect_count": len(fetched.redirect_chain),
        "redirect_chain": list(fetched.redirect_chain),
    }

    if fetched.content_type in {"text/html", "application/xhtml+xml"}:
        soup = BeautifulSoup(fetched.body_text, "html.parser")
        for tag_name in _STRIPPED_TAGS:
            for tag in soup.find_all(tag_name):
                tag.decompose()
        for comment in soup.find_all(string=lambda node: isinstance(node, Comment)):
            comment.extract()

        if soup.title and soup.title.string:
            page_title = re.sub(r"\s+", " ", soup.title.string).strip()[:512] or None

        published_at = _parse_published_date_from_soup(soup)

        canonical_tag = soup.find("link", attrs={"rel": lambda val: val and "canonical" in [v.lower() for v in (val if isinstance(val, list) else [val])]})
        if isinstance(canonical_tag, Tag):
            href = canonical_tag.get("href")
            if isinstance(href, str) and href.strip():
                candidate = urljoin(fetched.final_url, href.strip())
                try:
                    validated_canonical = await validate_and_resolve_url(
                        candidate,
                        dns_resolver=dns_resolver,
                    )
                    canonical_url = validated_canonical.canonical_url
                    metadata["html_canonical_accepted"] = True
                except (InvalidUrlError, SsrfBlockedError, DnsResolutionError):
                    metadata["html_canonical_rejected"] = True

        passages = _extract_passages_from_html(soup, str(soup))

    elif fetched.content_type == "application/json":
        try:
            parsed_json = json.loads(fetched.body_text)
            formatted = json.dumps(parsed_json, indent=2, ensure_ascii=False)
        except json.JSONDecodeError:
            formatted = fetched.body_text
        for idx, chunk in enumerate(_chunk_text(formatted, MAX_PASSAGE_EXCERPT_CHARS), start=1):
            passages.append(
                ExtractedPassage(
                    position=idx,
                    locator=f"section:{idx}",
                    heading=None,
                    excerpt=chunk,
                )
            )
            if len(passages) >= MAX_PASSAGES_PER_SOURCE:
                break
    else:
        passages = _extract_passages_from_plain_or_markdown(fetched.body_text)

    return ExtractedUrlPayload(
        canonical_url=canonical_url,
        page_title=page_title,
        published_at=published_at,
        passages=passages,
        metadata=metadata,
    )


def _default_url_display_name(
    provided_name: str | None,
    page_title: str | None,
    canonical_url: str,
) -> str:
    """Resolve a human-readable display name for a URL source."""
    if provided_name and provided_name.strip():
        return provided_name.strip()[:255]
    if page_title and page_title.strip():
        return page_title.strip()[:255]
    parsed = urlsplit(canonical_url)
    path = parsed.path if parsed.path and parsed.path != "/" else ""
    return f"{parsed.netloc}{path}"[:255] or canonical_url[:255]


async def ingest_url_for_decision_service(
    db: AsyncSession,
    decision_id: str,
    *,
    url: str,
    source_type: PublicSourceType = "official_docs",
    name: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    dns_resolver: DnsResolverFn | None = None,
) -> SourceDetailResponse:
    """Validate URL safety, fetch bounded public content, and persist success or failure."""
    await _require_confirmed_decision(db, decision_id)

    now = utcnow()
    source_id = generate_id("SRC", 6)

    try:
        fetched = await fetch_public_url(
            url,
            transport=transport,
            dns_resolver=dns_resolver,
        )
    except RemoteFetchError as exc:
        safe_canonical = canonicalize_url(url)
        failed_record = SourceRecord(
            source_id=source_id,
            decision_id=decision_id,
            source_kind="public_url",
            source_type=source_type,
            name=_default_url_display_name(name, None, safe_canonical),
            is_synthetic=False,
            fetch_status="failed",
            error_code=exc.code,
            error_message=exc.message,
            submitted_url=url,
            canonical_url=safe_canonical,
            http_status=exc.http_status,
            captured_at=now,
            metadata_json={"retryable": True},
            created_at=now,
            updated_at=now,
        )
        db.add(failed_record)
        db.add(
            WorkflowEventRecord(
                decision_id=decision_id,
                stage="source_ingestion_url",
                status="failed",
                detail=f"Failed to fetch URL '{url}' ({exc.code}): {exc.message}",
                created_at=now,
            )
        )
        await db.commit()
        await db.refresh(failed_record)
        return await _build_source_detail_response(db, failed_record)

    extracted = await extract_url_payload(fetched, dns_resolver=dns_resolver)
    display_name = _default_url_display_name(name, extracted.page_title, extracted.canonical_url)

    source_record = SourceRecord(
        source_id=source_id,
        decision_id=decision_id,
        source_kind="public_url",
        source_type=source_type,
        name=display_name,
        is_synthetic=False,
        fetch_status="fetched",
        submitted_url=url,
        canonical_url=extracted.canonical_url,
        content_type=fetched.content_type,
        http_status=fetched.http_status,
        page_title=extracted.page_title,
        published_at=extracted.published_at,
        captured_at=now,
        metadata_json=extracted.metadata,
        created_at=now,
        updated_at=now,
    )
    db.add(source_record)
    await db.flush()

    for passage in extracted.passages:
        db.add(
            SourcePassageRecord(
                passage_id=generate_id("PSG", 8),
                source_id=source_id,
                decision_id=decision_id,
                position=passage.position,
                locator=passage.locator,
                heading=passage.heading,
                excerpt=passage.excerpt,
                char_count=len(passage.excerpt),
                created_at=now,
            )
        )

    db.add(
        WorkflowEventRecord(
            decision_id=decision_id,
            stage="source_ingestion_url",
            status="completed",
            detail=(
                f"Fetched public URL '{extracted.canonical_url}' ({source_type}) with "
                f"{len(extracted.passages)} extracted passage(s)."
            ),
            created_at=now,
        )
    )
    await db.commit()
    await db.refresh(source_record)
    return await _build_source_detail_response(db, source_record)


async def retry_url_source_service(
    db: AsyncSession,
    source_id: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    dns_resolver: DnsResolverFn | None = None,
) -> SourceDetailResponse:
    """Retry fetching a persisted public URL source and replace its passages on success."""
    source_record = await _load_source_or_raise(db, source_id)
    if source_record.source_kind != "public_url" or not source_record.submitted_url:
        raise SourceNotRetryableError(source_id)

    await _require_confirmed_decision(db, source_record.decision_id)
    now = utcnow()

    try:
        fetched = await fetch_public_url(
            source_record.submitted_url,
            transport=transport,
            dns_resolver=dns_resolver,
        )
    except RemoteFetchError as exc:
        source_record.fetch_status = "failed"
        source_record.error_code = exc.code
        source_record.error_message = exc.message
        source_record.http_status = exc.http_status
        source_record.captured_at = now
        source_record.updated_at = now
        db.add(
            WorkflowEventRecord(
                decision_id=source_record.decision_id,
                stage="source_ingestion_url_retry",
                status="failed",
                detail=f"Retry failed for '{source_record.submitted_url}' ({exc.code}): {exc.message}",
                created_at=now,
            )
        )
        await db.commit()
        await db.refresh(source_record)
        return await _build_source_detail_response(db, source_record)

    extracted = await extract_url_payload(fetched, dns_resolver=dns_resolver)

    await db.execute(
        delete(SourcePassageRecord).where(SourcePassageRecord.source_id == source_id)
    )
    for passage in extracted.passages:
        db.add(
            SourcePassageRecord(
                passage_id=generate_id("PSG", 8),
                source_id=source_id,
                decision_id=source_record.decision_id,
                position=passage.position,
                locator=passage.locator,
                heading=passage.heading,
                excerpt=passage.excerpt,
                char_count=len(passage.excerpt),
                created_at=now,
            )
        )

    source_record.fetch_status = "fetched"
    source_record.error_code = None
    source_record.error_message = None
    source_record.canonical_url = extracted.canonical_url
    source_record.content_type = fetched.content_type
    source_record.http_status = fetched.http_status
    source_record.page_title = extracted.page_title
    source_record.published_at = extracted.published_at
    source_record.captured_at = now
    source_record.metadata_json = extracted.metadata
    source_record.updated_at = now

    if extracted.page_title and source_record.name == _default_url_display_name(
        None,
        None,
        source_record.canonical_url,
    ):
        source_record.name = extracted.page_title[:255]

    db.add(
        WorkflowEventRecord(
            decision_id=source_record.decision_id,
            stage="source_ingestion_url_retry",
            status="completed",
            detail=(
                f"Retry succeeded for '{extracted.canonical_url}' with "
                f"{len(extracted.passages)} extracted passage(s)."
            ),
            created_at=now,
        )
    )
    await db.commit()
    await db.refresh(source_record)
    return await _build_source_detail_response(db, source_record)


async def list_sources_for_decision_service(
    db: AsyncSession,
    decision_id: str,
) -> SourceListResponse:
    """List all sources attached to a decision (404 if decision missing)."""
    await _load_decision_or_raise(db, decision_id)

    sources_result = await db.execute(
        select(SourceRecord)
        .where(SourceRecord.decision_id == decision_id)
        .order_by(SourceRecord.created_at.desc())
    )
    records = sources_result.scalars().all()

    passage_counts: dict[str, int] = {}
    if records:
        source_ids = [r.source_id for r in records]
        counts_result = await db.execute(
            select(SourcePassageRecord.source_id, func.count(SourcePassageRecord.passage_id))
            .where(SourcePassageRecord.source_id.in_(source_ids))
            .group_by(SourcePassageRecord.source_id)
        )
        passage_counts = {sid: int(cnt) for sid, cnt in counts_result.all()}

    items = [
        _record_to_summary(r, passage_count=passage_counts.get(r.source_id, 0))
        for r in records
    ]
    csv_count = sum(1 for item in items if item.source_kind == "internal_csv")
    url_count = sum(1 for item in items if item.source_kind == "public_url")
    fetched_url_count = sum(
        1
        for item in items
        if item.source_kind == "public_url" and item.fetch_status in {"fetched", "partial"}
    )
    failed_url_count = sum(
        1
        for item in items
        if item.source_kind == "public_url" and item.fetch_status == "failed"
    )
    total_rows = sum(item.row_count for item in items if item.source_kind == "internal_csv")
    total_passages = sum(item.passage_count for item in items)

    return SourceListResponse(
        decision_id=decision_id,
        csv_count=csv_count,
        url_count=url_count,
        fetched_url_count=fetched_url_count,
        failed_url_count=failed_url_count,
        total_rows=total_rows,
        total_passages=total_passages,
        items=items,
    )


async def get_source_detail_service(
    db: AsyncSession,
    source_id: str,
    *,
    rows_limit: int = 100,
    rows_offset: int = 0,
) -> SourceDetailResponse:
    """Retrieve source detail with paginated rows and extracted passages."""
    record = await _load_source_or_raise(db, source_id)
    return await _build_source_detail_response(
        db,
        record,
        rows_limit=rows_limit,
        rows_offset=rows_offset,
    )


async def delete_source_service(db: AsyncSession, source_id: str) -> None:
    """Delete a source and cascade its rows and passages."""
    record = await _load_source_or_raise(db, source_id)
    await db.delete(record)
    await db.commit()
