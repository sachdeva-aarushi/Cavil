from __future__ import annotations

import asyncio
import json
import math
import re
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models import (
    SourcePassageRecord,
    SourceRecord,
    SourceRowRecord,
    utcnow,
)
from app.schemas.research import AdapterName, CandidateSourceType, ResearchBranch
from app.services.decision_interpreter import sanitize_untrusted_text
from app.services.url_safety import InvalidUrlError, canonicalize_url

HttpGetFn = Callable[
    [str, dict[str, Any], dict[str, str], float],
    Awaitable[tuple[int, dict[str, Any]]],
]

GITHUB_SEARCH_URL = "https://api.github.com/search/issues"
HN_SEARCH_URL = "https://hn.algolia.com/api/v1/search"
MAX_EXCERPT_CHARS = 1200


class AdapterError(RuntimeError):
    """Raised when a retrieval adapter fails after bounded retries."""

    def __init__(self, adapter: AdapterName, code: str, message: str) -> None:
        super().__init__(message)
        self.adapter = adapter
        self.code = code
        self.message = message


@dataclass
class RawCandidate:
    """Normalized intermediate evidence candidate returned by a retrieval adapter."""

    hypothesis_id: str
    plan_id: str
    branch: ResearchBranch
    source_id: str | None
    source_type: CandidateSourceType
    source_name: str
    canonical_url: str | None
    locator: str
    excerpt: str
    independence_group: str
    bm25_score: float
    is_synthetic: bool = False
    published_at: datetime | None = None
    captured_at: datetime = field(default_factory=utcnow)
    metadata: dict[str, Any] = field(default_factory=dict)


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


_GENERIC_NOISE_WORDS: frozenset[str] = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "into",
        "will",
        "are",
        "was",
        "were",
        "not",
        "but",
        "can",
        "could",
        "would",
        "should",
        "more",
        "than",
        "when",
        "what",
        "which",
        "where",
        "who",
        "how",
        "about",
        "all",
        "any",
        "our",
        "your",
        "their",
        "they",
        "them",
        "have",
        "has",
        "had",
        "been",
        "being",
        "its",
        "per",
        "via",
        "over",
        "under",
        "within",
        "without",
        "while",
        "also",
        "only",
        "just",
        "even",
        "most",
        "some",
        "such",
        "each",
        "every",
        "both",
        "few",
        "many",
        "much",
        "other",
        "same",
        "too",
        "very",
        # Explicit generic noise words from relevance gate spec
        "build",
        "team",
        "teams",
        "users",
        "user",
        "risk",
        "risks",
        "feature",
        "features",
        "rollout",
        "company",
        "companies",
        "data",
        "issue",
        "issues",
        "system",
        "systems",
        "tool",
        "tools",
        "app",
        "apps",
        "new",
        "use",
        "using",
        "used",
        "help",
        "make",
        "work",
        "working",
        "time",
        "need",
        "want",
        "customer",
        "customers",
        "product",
        "products",
        "service",
        "services",
        "platform",
        "startup",
        "b2b",
        "saas",
        "software",
        "support",
        "ticket",
        "tickets",
        "request",
        "requests",
        "evidence",
        "baseline",
        "metric",
        "metrics",
        "target",
        "segment",
        "outcome",
        "decision",
        "hypothesis",
        "false",
        "true",
        "high",
        "low",
        "medium",
        "early",
        "stage",
        "mid",
        "market",
        "small",
        "large",
        "less",
        "reduce",
        "increase",
        "improve",
        "faster",
        "better",
        "manual",
        "automated",
        "auto",
        "ability",
        "workflow",
        "workflows",
        "process",
        "error",
        "errors",
        "failure",
        "failures",
        "rate",
        "rates",
        "level",
        "change",
        "changes",
        "current",
        "existing",
        "based",
        "show",
        "showing",
        "review",
        "window",
        "pilot",
        "able",
        "lack",
        "missing",
        "none",
        "provided",
        "unknown",
        "check",
        "test",
        "testing",
        "run",
        "running",
        "technical",
        "debt",
    }
)
_SHORT_DOMAIN_ACRONYMS: frozenset[str] = frozenset({"ai", "ci", "cd", "ml", "qa", "db", "ui", "pr"})


def extract_domain_tokens(*texts: str | None) -> set[str]:
    """Build a domain-context token set excluding generic noise words."""
    tokens: set[str] = set()
    for text in texts:
        if not text:
            continue
        for tok in _tokenize(text):
            if tok in _GENERIC_NOISE_WORDS or tok.isdigit():
                continue
            if len(tok) < 3 and tok not in _SHORT_DOMAIN_ACRONYMS:
                continue
            tokens.add(tok)
    return tokens


def build_domain_context_tokens(
    *,
    title: str | None = None,
    proposed_decision: str | None = None,
    company_context: str | None = None,
    target_segment: str | None = None,
    statement: str | None = None,
    falsifier: str | None = None,
) -> set[str]:
    """Build domain-context tokens from decision brief fields and target hypothesis."""
    return extract_domain_tokens(
        title,
        proposed_decision,
        company_context,
        target_segment,
        statement,
        falsifier,
    )


def compute_domain_relevance(text: str, domain_tokens: set[str]) -> int:
    """Count distinct meaningful domain tokens shared between candidate text and context."""
    if not text or not domain_tokens:
        return 0
    cand_tokens = extract_domain_tokens(text)
    return len(cand_tokens & domain_tokens)


def passes_relevance_gate(
    text: str,
    domain_tokens: set[str],
    bm25_score: float,
    *,
    min_shared_tokens: int | None = None,
    source_type: str | None = None,
) -> bool:
    """Deterministic relevance gate rejecting zero-BM25 or domain-irrelevant candidates."""
    if bm25_score <= 0.0:
        return False
    if not domain_tokens:
        return True
    if min_shared_tokens is None:
        if source_type in {"github", "hn"}:
            required = 2 if len(domain_tokens) >= 3 else 1
        else:
            required = 1
    else:
        required = min_shared_tokens
    return compute_domain_relevance(text, domain_tokens) >= required


_PROBLEM_SIGNAL_RE = re.compile(
    r"\b(?:pain|bottleneck|delay|delays|manual|toil|conflict|conflicts|complaint|complaints|"
    r"ticket|tickets|struggle|blocked|blocking|slow|broken|stale|friction|backlog|rework)\b",
    re.IGNORECASE,
)
_SOLUTION_EVIDENCE_RE = re.compile(
    r"\b(?:automated|remediation|resolved|resolves|reduced|reduces|improved|improves|fixed|"
    r"benchmark|benchmarks|pilot|case\s+study|effective|mitigated|auto-merge|merge\s+queue)\b",
    re.IGNORECASE,
)
_ALTERNATIVE_OR_FRICTION_RE = re.compile(
    r"\b(?:alternative|alternatives|competitor|competitors|already\s+built|native\s+support|"
    r"natively|workaround|workarounds|false\s+positive|false\s+positives|overhead|distrust|"
    r"limitation|limitations|rejected|noise|adoption\s+friction|does\s+not\s+work|doesn't\s+work|"
    r"disable|disabled|revert|reverted)\b",
    re.IGNORECASE,
)


def classify_evidence_role(
    source_type: str,
    branch: str,
    excerpt: str,
) -> str:
    """Distinguish problem-existence signals, solution efficacy evidence, and alternatives/friction."""
    text = excerpt or ""
    has_alt_or_friction = bool(_ALTERNATIVE_OR_FRICTION_RE.search(text))
    has_problem = bool(_PROBLEM_SIGNAL_RE.search(text))
    has_solution = bool(_SOLUTION_EVIDENCE_RE.search(text))

    if branch == "disconfirming" or has_alt_or_friction:
        if has_alt_or_friction or source_type in {"official_docs", "research", "github", "hn"}:
            return "alternative_or_friction"
    if has_problem and not has_solution:
        return "problem_signal"
    if has_solution:
        return "solution_evidence"
    if has_problem:
        return "problem_signal"
    return "general_context"


def compute_bm25_scores(
    query: str,
    documents: list[str],
    *,
    k1: float = 1.5,
    b: float = 0.75,
) -> list[float]:
    """Compute pure-Python BM25 relevance scores for a query against documents."""
    if not documents:
        return []
    query_terms = _tokenize(query)
    if not query_terms:
        return [0.0] * len(documents)

    tokenized_docs = [_tokenize(doc) for doc in documents]
    doc_count = len(tokenized_docs)
    avgdl = sum(len(doc) for doc in tokenized_docs) / max(doc_count, 1)
    if avgdl == 0:
        return [0.0] * doc_count

    doc_freqs: Counter[str] = Counter()
    unique_query_terms = list(dict.fromkeys(query_terms))
    for doc_tokens in tokenized_docs:
        token_set = set(doc_tokens)
        for term in unique_query_terms:
            if term in token_set:
                doc_freqs[term] += 1

    scores: list[float] = []
    for doc_tokens in tokenized_docs:
        dl = len(doc_tokens)
        if dl == 0:
            scores.append(0.0)
            continue
        tf_counts = Counter(doc_tokens)
        score = 0.0
        for term in unique_query_terms:
            tf = tf_counts.get(term, 0)
            if tf == 0:
                continue
            df = doc_freqs.get(term, 0)
            idf = math.log(((doc_count - df + 0.5) / (df + 0.5)) + 1.0)
            denom = tf + k1 * (1.0 - b + b * (dl / avgdl))
            score += idf * ((tf * (k1 + 1.0)) / denom)
        scores.append(round(score, 6))
    return scores


def sanitize_retrieved_excerpt(text: str | None, max_chars: int = MAX_EXCERPT_CHARS) -> str:
    """Isolate retrieved text as untrusted data by stripping prompt-injection markers."""
    cleaned = sanitize_untrusted_text(text)
    if len(cleaned) > max_chars:
        return cleaned[: max_chars - 3].rstrip() + "..."
    return cleaned


def _parse_iso_datetime(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        normalized = value.replace("Z", "+00:00")
        parsed = datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=UTC)
        return parsed
    except ValueError:
        return None


def _safe_canonical_url(raw_url: str | None) -> str | None:
    if not raw_url or not isinstance(raw_url, str):
        return None
    stripped = raw_url.strip()
    if not stripped:
        return None
    try:
        return canonicalize_url(stripped)
    except InvalidUrlError:
        return None


def _map_public_source_type(source_type: str | None) -> CandidateSourceType:
    if source_type == "research":
        return "research"
    return "official_docs"


async def _default_http_get(
    url: str,
    params: dict[str, Any],
    headers: dict[str, str],
    timeout_seconds: float,
) -> tuple[int, dict[str, Any]]:
    async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=False) as client:
        response = await client.get(url, params=params, headers=headers)
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        if response.status_code == 403 and response.headers.get("X-RateLimit-Remaining") == "0":
            payload = {**payload, "_rate_limit_remaining": "0"}
        return response.status_code, payload


async def _get_with_retries(
    *,
    adapter: AdapterName,
    url: str,
    params: dict[str, Any],
    headers: dict[str, str],
    timeout_seconds: float,
    http_get: HttpGetFn | None = None,
    max_retries: int = 2,
    base_backoff_seconds: float = 0.05,
) -> dict[str, Any]:
    requester = http_get or _default_http_get
    last_code = "ADAPTER_ERROR"
    last_message = f"{adapter} request failed."

    for attempt in range(max_retries + 1):
        try:
            status_code, payload = await requester(url, params, headers, timeout_seconds)
            if 200 <= status_code < 300:
                return payload
            if adapter == "github" and status_code == 403:
                payload_text = json.dumps(payload).lower()
                if str(payload.get("_rate_limit_remaining", "")) == "0" or "rate limit" in payload_text:
                    raise AdapterError(
                        adapter="github",
                        code="GITHUB_RATE_LIMITED",
                        message=(
                            "GitHub API rate limit reached (HTTP 403). "
                            "Configure optional GITHUB_TOKEN or retry later; continuing with remaining sources."
                        ),
                    )
            if status_code in {403, 429}:
                last_code = f"HTTP_{status_code}"
                last_message = f"{adapter} returned HTTP {status_code} (rate limited or forbidden)."
            elif status_code >= 500:
                last_code = f"HTTP_{status_code}"
                last_message = f"{adapter} returned server error HTTP {status_code}."
            else:
                raise AdapterError(
                    adapter=adapter,
                    code=f"HTTP_{status_code}",
                    message=f"{adapter} returned unexpected HTTP {status_code}.",
                )
        except AdapterError:
            raise
        except (httpx.TimeoutException, TimeoutError) as exc:
            last_code = "TIMEOUT"
            last_message = f"{adapter} request timed out: {exc}"
        except (httpx.HTTPError, OSError) as exc:
            last_code = "HTTP_ERROR"
            last_message = f"{adapter} HTTP error: {exc}"

        if attempt < max_retries:
            await asyncio.sleep(base_backoff_seconds * (2**attempt))

    raise AdapterError(adapter=adapter, code=last_code, message=last_message)


def _format_csv_row_text(row: SourceRowRecord) -> str:
    data = row.normalized_data_json or row.raw_data_json or {}
    parts = [f"{key}: {val}" for key, val in data.items() if val not in (None, "")]
    if row.segment:
        parts.append(f"segment: {row.segment}")
    return sanitize_retrieved_excerpt(" | ".join(parts))


async def retrieve_internal_csv_candidates(
    db: AsyncSession,
    *,
    decision_id: str,
    query_text: str,
    hypothesis_id: str,
    plan_id: str,
    branch: ResearchBranch,
    limit: int,
) -> list[RawCandidate]:
    """Retrieve and BM25-rank persisted internal CSV rows for a decision."""
    stmt = (
        select(SourceRowRecord, SourceRecord)
        .join(SourceRecord, SourceRowRecord.source_id == SourceRecord.source_id)
        .where(
            SourceRecord.decision_id == decision_id,
            SourceRecord.source_kind == "internal_csv",
        )
        .order_by(SourceRowRecord.row_index.asc())
    )
    rows = (await db.execute(stmt)).all()
    if not rows:
        return []

    formatted_docs = [_format_csv_row_text(row) for row, _src in rows]
    scores = compute_bm25_scores(query_text, formatted_docs)

    scored = [
        (score, doc, row, source)
        for score, doc, (row, source) in zip(scores, formatted_docs, rows, strict=True)
        if doc and score > 0.0
    ]
    scored.sort(key=lambda item: item[0], reverse=True)

    candidates: list[RawCandidate] = []
    for score, doc, row, source in scored[:limit]:
        row_ref = row.external_row_id or str(row.row_index)
        candidates.append(
            RawCandidate(
                hypothesis_id=hypothesis_id,
                plan_id=plan_id,
                branch=branch,
                source_id=source.source_id,
                source_type="internal_csv",
                source_name=source.name,
                canonical_url=None,
                locator=f"csv:{source.source_id}:row={row_ref}",
                excerpt=doc,
                independence_group=f"source:{source.source_id}",
                bm25_score=score,
                is_synthetic=bool(source.is_synthetic),
                published_at=row.occurred_at,
                captured_at=source.created_at,
                metadata={
                    "dataset_name": source.name,
                    "external_row_id": row.external_row_id,
                    "row_index": row.row_index,
                    "column_mapping": source.column_mapping_json or {},
                    "segment": row.segment,
                    "occurred_at": row.occurred_at.isoformat() if row.occurred_at else None,
                    "evidence_role": classify_evidence_role("internal_csv", branch, doc),
                },
            )
        )
    return candidates


async def retrieve_ingested_url_candidates(
    db: AsyncSession,
    *,
    decision_id: str,
    query_text: str,
    hypothesis_id: str,
    plan_id: str,
    branch: ResearchBranch,
    limit: int,
) -> list[RawCandidate]:
    """Retrieve and BM25-rank persisted passages from ingested public URLs."""
    stmt = (
        select(SourcePassageRecord, SourceRecord)
        .join(SourceRecord, SourcePassageRecord.source_id == SourceRecord.source_id)
        .where(
            SourceRecord.decision_id == decision_id,
            SourceRecord.source_kind == "public_url",
            SourceRecord.fetch_status == "fetched",
        )
        .order_by(SourcePassageRecord.position.asc())
    )
    rows = (await db.execute(stmt)).all()
    if not rows:
        return []

    docs = [
        sanitize_retrieved_excerpt(
            f"{passage.heading}: {passage.excerpt}" if passage.heading else passage.excerpt
        )
        for passage, _src in rows
    ]
    scores = compute_bm25_scores(query_text, docs)

    scored = [
        (score, doc, passage, source)
        for score, doc, (passage, source) in zip(scores, docs, rows, strict=True)
        if doc and score > 0.0
    ]
    scored.sort(key=lambda item: item[0], reverse=True)

    candidates: list[RawCandidate] = []
    for score, doc, passage, source in scored[:limit]:
        canon_url = _safe_canonical_url(source.canonical_url or source.submitted_url)
        host = urlsplit(canon_url).hostname if canon_url else None
        mapped_type = _map_public_source_type(source.source_type)
        candidates.append(
            RawCandidate(
                hypothesis_id=hypothesis_id,
                plan_id=plan_id,
                branch=branch,
                source_id=source.source_id,
                source_type=mapped_type,
                source_name=source.name or source.page_title or "Ingested Public URL",
                canonical_url=canon_url,
                locator=passage.locator,
                excerpt=doc,
                independence_group=f"host:{host}" if host else f"source:{source.source_id}",
                bm25_score=score,
                is_synthetic=bool(source.is_synthetic),
                published_at=source.published_at,
                captured_at=source.captured_at or utcnow(),
                metadata={
                    "heading": passage.heading,
                    "page_title": source.page_title,
                    "original_source_type": source.source_type,
                    "evidence_role": classify_evidence_role(mapped_type, branch, doc),
                },
            )
        )
    return candidates


def _extract_github_repo(item: dict[str, Any]) -> str:
    repo_url = str(item.get("repository_url") or "")
    match = re.search(r"/repos/([^/]+/[^/]+)$", repo_url)
    if match:
        return match.group(1)
    html_url = str(item.get("html_url") or "")
    parsed = urlsplit(html_url)
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) >= 2:
        return f"{parts[0]}/{parts[1]}"
    return "unknown/repo"


async def retrieve_github_candidates(
    *,
    query_text: str,
    hypothesis_id: str,
    plan_id: str,
    branch: ResearchBranch,
    limit: int,
    timeout_seconds: float,
    http_get: HttpGetFn | None = None,
    domain_tokens: set[str] | None = None,
) -> list[RawCandidate]:
    """Search GitHub issues/discussions via REST API with bounded retries."""
    headers: dict[str, str] = {
        "Accept": "application/vnd.github+json",
        "User-Agent": settings.USER_AGENT,
    }
    if settings.GITHUB_TOKEN.strip():
        headers["Authorization"] = f"Bearer {settings.GITHUB_TOKEN.strip()}"

    params: dict[str, Any] = {
        "q": query_text,
        "per_page": min(max(limit * 2, 6), 15),
        "sort": "relevance",
    }
    payload = await _get_with_retries(
        adapter="github",
        url=GITHUB_SEARCH_URL,
        params=params,
        headers=headers,
        timeout_seconds=timeout_seconds,
        http_get=http_get,
    )

    items = payload.get("items") or []
    if not isinstance(items, list) or not items:
        return []

    raw_docs: list[str] = []
    valid_items: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        body = str(item.get("body") or "").strip()
        excerpt = sanitize_retrieved_excerpt(f"{title}. {body}" if body else title)
        if not excerpt:
            continue
        raw_docs.append(excerpt)
        valid_items.append(item)

    scores = compute_bm25_scores(query_text, raw_docs)
    effective_tokens = domain_tokens if domain_tokens is not None else extract_domain_tokens(query_text)
    now = utcnow()
    candidates: list[RawCandidate] = []
    for score, excerpt, item in zip(scores, raw_docs, valid_items, strict=True):
        if not passes_relevance_gate(excerpt, effective_tokens, score, source_type="github"):
            continue
        owner_repo = _extract_github_repo(item)
        issue_num = item.get("number") or item.get("id") or "0"
        canon_url = _safe_canonical_url(str(item.get("html_url") or ""))
        candidates.append(
            RawCandidate(
                hypothesis_id=hypothesis_id,
                plan_id=plan_id,
                branch=branch,
                source_id=None,
                source_type="github",
                source_name=f"GitHub ({owner_repo})",
                canonical_url=canon_url,
                locator=f"github:issue={issue_num}",
                excerpt=excerpt,
                independence_group=f"github:{owner_repo}",
                bm25_score=score,
                is_synthetic=False,
                published_at=_parse_iso_datetime(item.get("created_at")),
                captured_at=now,
                metadata={
                    "repository": owner_repo,
                    "state": item.get("state"),
                    "comments": item.get("comments"),
                    "epistemic_caveat": "Public GitHub issue/discussion; reflects self-selected developer reports.",
                    "evidence_role": classify_evidence_role("github", branch, excerpt),
                },
            )
        )

    candidates.sort(key=lambda c: c.bm25_score, reverse=True)
    return candidates[:limit]


async def retrieve_hn_candidates(
    *,
    query_text: str,
    hypothesis_id: str,
    plan_id: str,
    branch: ResearchBranch,
    limit: int,
    timeout_seconds: float,
    http_get: HttpGetFn | None = None,
    domain_tokens: set[str] | None = None,
) -> list[RawCandidate]:
    """Search Hacker News via Algolia API and label results as qualitative anecdotal context."""
    headers: dict[str, str] = {"User-Agent": settings.USER_AGENT}
    params: dict[str, Any] = {
        "query": query_text,
        "hitsPerPage": min(max(limit * 2, 6), 15),
    }
    payload = await _get_with_retries(
        adapter="hn",
        url=HN_SEARCH_URL,
        params=params,
        headers=headers,
        timeout_seconds=timeout_seconds,
        http_get=http_get,
    )

    hits = payload.get("hits") or []
    if not isinstance(hits, list) or not hits:
        return []

    raw_docs: list[str] = []
    valid_hits: list[dict[str, Any]] = []
    for hit in hits:
        if not isinstance(hit, dict):
            continue
        title = str(hit.get("title") or hit.get("story_title") or "").strip()
        text_body = str(hit.get("comment_text") or hit.get("story_text") or "").strip()
        # Strip simple HTML tags from Algolia comment_text
        text_body = re.sub(r"<[^>]+>", " ", text_body)
        combined = f"{title}. {text_body}" if title and text_body else (title or text_body)
        excerpt = sanitize_retrieved_excerpt(combined)
        if not excerpt:
            continue
        raw_docs.append(excerpt)
        valid_hits.append(hit)

    scores = compute_bm25_scores(query_text, raw_docs)
    effective_tokens = domain_tokens if domain_tokens is not None else extract_domain_tokens(query_text)
    now = utcnow()
    candidates: list[RawCandidate] = []
    for score, excerpt, hit in zip(scores, raw_docs, valid_hits, strict=True):
        if not passes_relevance_gate(excerpt, effective_tokens, score, source_type="hn"):
            continue
        object_id = str(hit.get("objectID") or "0")
        raw_url = hit.get("url") or hit.get("story_url") or f"https://news.ycombinator.com/item?id={object_id}"
        canon_url = _safe_canonical_url(str(raw_url))
        host = urlsplit(canon_url).hostname if canon_url else None
        candidates.append(
            RawCandidate(
                hypothesis_id=hypothesis_id,
                plan_id=plan_id,
                branch=branch,
                source_id=None,
                source_type="hn",
                source_name="Hacker News (Algolia)",
                canonical_url=canon_url,
                locator=f"hn:item={object_id}",
                excerpt=excerpt,
                independence_group=f"hn:{host}" if host else f"hn:item={object_id}",
                bm25_score=score,
                is_synthetic=False,
                published_at=_parse_iso_datetime(hit.get("created_at")),
                captured_at=now,
                metadata={
                    "epistemic_caveat": "Qualitative anecdotal community context; self-selected sample, not statistical proof.",
                    "points": hit.get("points"),
                    "num_comments": hit.get("num_comments"),
                    "author": hit.get("author"),
                    "evidence_role": classify_evidence_role("hn", branch, excerpt),
                },
            )
        )

    candidates.sort(key=lambda c: c.bm25_score, reverse=True)
    return candidates[:limit]
