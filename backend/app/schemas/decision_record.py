from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.decision import DecisionBrief
from app.schemas.evidence import EvidenceRelation, ReviewEventItem, ReviewStatus
from app.schemas.experiment import ExperimentApprovalEvent, ExperimentResponse


class DecisionRecordDecision(BaseModel):
    decision_id: str
    title: str
    status: Literal["confirmed"]
    brief: DecisionBrief
    confirmed_at: datetime
    created_at: datetime
    updated_at: datetime


class DecisionRecordConfirmationEvent(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: str
    stage: str
    status: str
    detail: str
    created_at: datetime


class DecisionRecordInvestigation(BaseModel):
    investigation_id: str
    status: str
    model_used: str
    is_fallback: bool
    fallback_reason: str | None = None
    created_at: datetime
    completed_at: datetime | None = None


class DecisionRecordResearchRun(BaseModel):
    run_id: str
    status: str
    current_stage: str
    adapter_statuses: list[dict[str, Any]]
    error_code: str | None = None
    error_message: str | None = None
    created_at: datetime
    completed_at: datetime | None = None


class DecisionRecordHypothesis(BaseModel):
    hypothesis_id: str
    position: int
    statement: str
    why_it_matters: str
    supporting_evidence_needed: list[str]
    disconfirming_evidence_needed: list[str]
    falsifier: str
    rationale: str
    uncertainty: str
    impact_if_false: str
    evidence_uncertainty: str
    reversibility: str
    status: str


class DecisionRecordEvidence(BaseModel):
    evidence_id: str
    decision_id: str
    investigation_id: str | None
    run_id: str | None
    candidate_id: str | None
    hypothesis_id: str
    source_id: str | None
    source_type: str
    source_name: str
    canonical_url: str | None
    captured_at: datetime
    published_at: datetime | None
    excerpt: str
    locator: str
    branch: str
    independence_group: str
    duplicate_count: int
    is_synthetic: bool
    relation_suggestion: EvidenceRelation
    relation_reason: str
    epistemic_status: str
    quality_dimensions: dict[str, str]
    quality_explanations: dict[str, str]
    limitations: list[str]
    review_status: ReviewStatus
    human_relation: EvidenceRelation | None
    effective_relation: EvidenceRelation
    human_note: str | None
    reviewed_by: str | None
    reviewed_at: datetime | None
    review_events: list[ReviewEventItem]
    metadata: dict[str, Any]

    model_config = ConfigDict(from_attributes=True)


class DecisionRecordExportResponse(BaseModel):
    """Versioned JSON dossier assembled from persisted records and approval snapshots."""

    record_type: Literal["cavil_decision_record"] = "cavil_decision_record"
    schema_version: Literal["1.0"] = "1.0"
    filename: str
    exported_at: datetime
    decision: DecisionRecordDecision
    confirmation_events: list[DecisionRecordConfirmationEvent]
    investigation: DecisionRecordInvestigation
    research_run: DecisionRecordResearchRun | None = None
    hypotheses: list[DecisionRecordHypothesis]
    evidence: list[DecisionRecordEvidence]
    experiment: ExperimentResponse
    approval_event: ExperimentApprovalEvent
    scope_note: str
