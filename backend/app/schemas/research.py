from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.investigation import WorkflowProgressEvent

ResearchBranch = Literal["supporting", "disconfirming"]
AdapterName = Literal["internal_csv", "ingested_url", "github", "hn"]
ResearchRunStatus = Literal["pending", "running", "completed", "partial", "failed"]
AdapterRunStatus = Literal["succeeded", "failed", "skipped", "partial"]
CandidateSourceType = Literal["internal_csv", "official_docs", "github", "hn", "research"]

RESEARCH_SCOPE_NOTE = (
    "Raw evidence candidates are unverified excerpts retrieved from internal and "
    "public sources; they are not factual truth, causal proof, or decision scores."
)


class ResearchBudget(BaseModel):
    """Explicit bounded execution limits for a research run."""

    max_hypotheses: int = Field(..., ge=1)
    max_sources_per_hypothesis: int = Field(..., ge=1)
    max_total_fetched_pages: int = Field(..., ge=1)
    request_timeout_seconds: int = Field(..., ge=1)


class ResearchUsage(BaseModel):
    """Observed resource usage counters for a research run."""

    hypotheses_planned: int = 0
    queries_planned: int = 0
    pages_fetched: int = 0
    candidates_retrieved: int = 0
    candidates_kept: int = 0
    duplicates_collapsed: int = 0


class AdapterStatusItem(BaseModel):
    """Per-adapter execution status reported honestly on partial or full runs."""

    adapter: AdapterName
    status: AdapterRunStatus
    candidates_found: int = 0
    error_code: str | None = None
    error_message: str | None = None


class ResearchQueryPlanItem(BaseModel):
    """Supporting or disconfirming query plan for a single hypothesis."""

    plan_id: str | None = None
    hypothesis_id: str = Field(..., min_length=1)
    branch: ResearchBranch
    query_text: str = Field(..., min_length=1)
    target_adapters: list[AdapterName] = Field(..., min_length=1)
    rationale: str = Field(..., min_length=1)

    @field_validator("query_text", "rationale")
    @classmethod
    def validate_non_blank(cls, value: str) -> str:
        """Ensure query text and rationale are non-blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Research query plan text fields cannot be blank.")
        return cleaned


class EvidenceCandidateItem(BaseModel):
    """Normalized raw evidence candidate preserved with provenance and dedup counts."""

    candidate_id: str
    hypothesis_id: str
    plan_id: str
    branch: ResearchBranch
    source_id: str | None = None
    source_type: CandidateSourceType
    source_name: str
    canonical_url: str | None = None
    locator: str
    excerpt: str
    content_hash: str
    independence_group: str
    duplicate_count: int = 1
    bm25_score: float = 0.0
    is_synthetic: bool = False
    published_at: datetime | None = None
    captured_at: datetime
    metadata: dict[str, Any] = Field(default_factory=dict)
    epistemic_status: str = "raw_candidate"


class ResearchRunRequest(BaseModel):
    """Request parameters to launch an autonomous bounded research run."""

    include_github: bool = True
    include_hn: bool = True
    max_sources_per_hypothesis: int | None = Field(default=None, ge=1, le=20)


class ResearchRunError(BaseModel):
    """Structured error payload when a research run fails."""

    code: str
    message: str


class ResearchRunResponse(BaseModel):
    """Full persisted research run payload."""

    run_id: str
    investigation_id: str
    decision_id: str
    status: ResearchRunStatus
    current_stage: str
    planner_model_used: str
    planner_is_fallback: bool
    planner_fallback_reason: str | None = None
    scope_note: str = RESEARCH_SCOPE_NOTE
    budget: ResearchBudget
    usage: ResearchUsage
    adapter_statuses: list[AdapterStatusItem] = Field(default_factory=list)
    query_plans: list[ResearchQueryPlanItem] = Field(default_factory=list)
    evidence_candidates: list[EvidenceCandidateItem] = Field(default_factory=list)
    events: list[WorkflowProgressEvent] = Field(default_factory=list)
    error: ResearchRunError | None = None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None


class ResearchRunListResponse(BaseModel):
    """Collection of persisted research runs for an investigation."""

    items: list[ResearchRunResponse]
