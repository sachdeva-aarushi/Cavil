from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.investigation import WorkflowProgressEvent
from app.schemas.research import (
    AdapterStatusItem,
    CandidateSourceType,
    ResearchBranch,
    ResearchRunError,
)

EvidenceRelation = Literal["supports", "contradicts", "qualifies", "neutral", "unverified"]
QualityLevel = Literal["high", "medium", "low", "unknown"]
ReviewStatus = Literal["pending", "accepted", "rejected", "edited", "unresolved"]
ReviewAction = Literal["accept", "reject", "edit_relation", "mark_unresolved"]

EVIDENCE_WORKSPACE_SCOPE_NOTE = (
    "Evidence items preserve retrieved passages, source provenance, transparent quality "
    "dimensions, and source limitations. Pre-NLI items default to 'unverified' and never "
    "fabricate factual truth or 0-100 viability scores; human adjudication is stored "
    "separately from original model suggestions."
)


class QualityDimensions(BaseModel):
    """Transparent ordinal quality dimensions without collapsing into a numeric score."""

    authority: QualityLevel
    recency: QualityLevel
    specificity: QualityLevel
    segment_fit: QualityLevel
    independence: QualityLevel
    behavioral_proximity: QualityLevel = "unknown"


class NliVerification(BaseModel):
    """Transparent local-NLI diagnostic attached to an evidence item."""

    status: Literal["verified", "ambiguous", "unavailable", "failed"]
    model_id: str
    revision: str | None = None
    runtime_label_mapping: dict[str, str] | None = None
    raw_label: str | None = None
    suggested_relation: EvidenceRelation | None = None
    relation_reason: str | None = None


class DedupMetadata(BaseModel):
    duplicate_of_id: str | None = None
    occurrence_count: int = Field(default=1, ge=1)
    independence_group: str
    syndicated: bool = False


class SegmentCaveat(BaseModel):
    mismatched: bool
    explanation: str | None = None


class ContradictionGroup(BaseModel):
    group_id: str
    is_genuine: bool
    explanation: str


class PriorityAssessment(BaseModel):
    """Transparent ordinal hypothesis priority dimensions; no composite score."""

    impact_if_wrong: Literal["low", "medium", "high"]
    evidence_sufficiency: Literal["low", "medium", "high"]
    ease_of_reversal: Literal["low", "medium", "high"]
    reason: str


class ReviewEventItem(BaseModel):
    """Append-only audit event for a human evidence review action."""

    model_config = ConfigDict(from_attributes=True)

    review_event_id: str
    evidence_id: str
    decision_id: str
    original_relation_suggestion: EvidenceRelation
    previous_review_status: ReviewStatus
    new_review_status: ReviewStatus
    action: ReviewAction
    reviewed_relation: EvidenceRelation | None = None
    note: str | None = None
    actor: str
    created_at: datetime


class EvidenceItem(BaseModel):
    """Materialized evidence card with quality metadata, limitations, and review state."""

    evidence_id: str
    decision_id: str
    investigation_id: str | None = None
    run_id: str | None = None
    candidate_id: str | None = None
    hypothesis_id: str
    source_id: str | None = None
    source_type: CandidateSourceType | str
    source_name: str
    canonical_url: str | None = None
    captured_at: datetime
    published_at: datetime | None = None
    excerpt: str
    locator: str
    branch: ResearchBranch
    independence_group: str
    duplicate_count: int
    is_synthetic: bool
    relation_suggestion: EvidenceRelation
    relation_reason: str
    epistemic_status: str
    quality_dimensions: QualityDimensions
    quality_explanations: dict[str, str] = Field(default_factory=dict)
    limitations: list[str] = Field(default_factory=list)
    verification: NliVerification | None = None
    dedup: DedupMetadata | None = None
    segment_caveat: SegmentCaveat | None = None
    contradiction_group: ContradictionGroup | None = None
    priority_assessment: PriorityAssessment | None = None
    review_status: ReviewStatus
    human_relation: EvidenceRelation | None = None
    effective_relation: EvidenceRelation
    human_note: str | None = None
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    review_events: list[ReviewEventItem] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class HypothesisEvidenceGroup(BaseModel):
    """Evidence items and review counts grouped under a single hypothesis."""

    hypothesis_id: str
    statement: str
    why_it_matters: str
    falsifier: str
    impact_if_false: str
    evidence_uncertainty: str
    reversibility: str
    priority_assessment: PriorityAssessment | None = None
    supporting_count: int = 0
    disconfirming_count: int = 0
    accepted_count: int = 0
    rejected_count: int = 0
    edited_count: int = 0
    unresolved_count: int = 0
    pending_count: int = 0
    items: list[EvidenceItem] = Field(default_factory=list)


class EvidenceSummaryCounts(BaseModel):
    """Aggregate counts across all materialized evidence items for the active run."""

    total_items: int = 0
    supporting_branch_count: int = 0
    disconfirming_branch_count: int = 0
    pending_count: int = 0
    accepted_count: int = 0
    rejected_count: int = 0
    edited_count: int = 0
    unresolved_count: int = 0
    source_type_counts: dict[str, int] = Field(default_factory=dict)
    relation_counts: dict[str, int] = Field(default_factory=dict)


class EvidenceMatrixResponse(BaseModel):
    """Full evidence workspace matrix grouped by hypothesis with run/adapter transparency."""

    decision_id: str
    decision_title: str
    decision_status: str
    investigation_id: str | None = None
    run_id: str | None = None
    run_status: str | None = None
    run_error: ResearchRunError | None = None
    adapter_statuses: list[AdapterStatusItem] = Field(default_factory=list)
    scope_note: str = EVIDENCE_WORKSPACE_SCOPE_NOTE
    summary: EvidenceSummaryCounts
    hypothesis_groups: list[HypothesisEvidenceGroup] = Field(default_factory=list)
    items: list[EvidenceItem] = Field(default_factory=list)
    events: list[WorkflowProgressEvent] = Field(default_factory=list)


class ReviewEvidenceRequest(BaseModel):
    """Human adjudication request for an evidence card."""

    action: ReviewAction
    human_relation: EvidenceRelation | None = None
    note: str | None = None
    actor: str = Field(default="founder", min_length=1, max_length=128)

    @field_validator("actor")
    @classmethod
    def validate_actor(cls, value: str) -> str:
        """Ensure actor identifier is non-blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("actor cannot be blank.")
        return cleaned

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        """Trim optional review notes and collapse empty whitespace to None."""
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_edit_relation_requires_human_relation(self) -> ReviewEvidenceRequest:
        """Require explicit human_relation when action is 'edit_relation'."""
        if self.action == "edit_relation" and self.human_relation is None:
            raise ValueError("human_relation is required when action is 'edit_relation'.")
        return self


class SyncEvidenceRequest(BaseModel):
    """Optional target run_id when synchronizing evidence items from a research run."""

    run_id: str | None = None
