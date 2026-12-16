from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


ExperimentStatus = Literal["draft", "ready_for_approval", "approved", "rejected"]
EvidenceStatus = Literal["complete", "incomplete", "conflicting", "insufficient"]
ApprovalAction = Literal["approve", "reject"]


class MetricDefinition(BaseModel):
    name: str = Field(..., min_length=1)
    definition: str | None = None
    unit: str | None = None

    @model_validator(mode="before")
    @classmethod
    def normalize_metric_fields(cls, value: object) -> object:
        if not isinstance(value, dict):
            return value
        normalized = dict(value)
        for key in ("name", "definition", "unit"):
            if isinstance(normalized.get(key), str):
                cleaned = " ".join(normalized[key].split()).strip()
                normalized[key] = cleaned or None
        if not normalized.get("name"):
            raise ValueError("Metric name cannot be blank.")
        return normalized


class BaselineSpec(BaseModel):
    """A known baseline value or an explicit plan to collect it; never inferred."""

    value: str | int | float | None = None
    unit: str | None = None
    collection_plan: str | None = None

    @model_validator(mode="after")
    def require_value_or_collection_plan(self) -> BaselineSpec:
        if self.value is None and not (self.collection_plan and self.collection_plan.strip()):
            raise ValueError("baseline requires a value or an explicit collection_plan.")
        return self


class SuccessThreshold(BaseModel):
    operator: Literal["gte", "lte", "gt", "lt", "eq"]
    value: str | int | float
    unit: str | None = None
    rationale: str | None = None


class LinkedEvidence(BaseModel):
    evidence_id: str
    source_name: str
    canonical_url: str | None = None
    excerpt: str
    review_status: Literal["accepted", "edited"]
    effective_relation: str


class MetricConflict(BaseModel):
    metric_name: str
    normalized_name: str
    evidence_ids: list[str]
    definitions: list[str]
    units: list[str]
    reason: str


class MissingExperimentField(BaseModel):
    field: str
    label: str
    reason: str


class ApprovalBlocker(BaseModel):
    code: str
    field: str | None = None
    message: str


class PrioritySelection(BaseModel):
    hypothesis_id: str
    impact_if_false: Literal["low", "medium", "high"]
    evidence_uncertainty: Literal["low", "medium", "high"]
    reversibility: Literal["low", "medium", "high"]
    reason: str


class ExperimentCreateRequest(BaseModel):
    """Human-supplied experiment values are optional; derived values are never invented."""

    investigation_id: str | None = None
    run_id: str | None = None
    cohort: str | None = None
    inclusion_criteria: list[str] = Field(default_factory=list)
    method: str | None = None
    duration_days: int | None = Field(default=None, ge=1)
    primary_metric: MetricDefinition | None = None
    baseline: BaselineSpec | None = None
    guardrail_metrics: list[MetricDefinition] = Field(default_factory=list)
    success_threshold: SuccessThreshold | None = None
    failure_conditions: list[str] | None = None
    rationale: str | None = None
    minimum_observations: int | None = Field(default=None, ge=1)
    owner: str | None = None


class ExperimentPatchRequest(BaseModel):
    cohort: str | None = None
    inclusion_criteria: list[str] | None = None
    method: str | None = None
    duration_days: int | None = Field(default=None, ge=1)
    primary_metric: MetricDefinition | None = None
    baseline: BaselineSpec | None = None
    guardrail_metrics: list[MetricDefinition] | None = None
    success_threshold: SuccessThreshold | None = None
    failure_conditions: list[str] | None = None
    rationale: str | None = None
    minimum_observations: int | None = Field(default=None, ge=1)
    owner: str | None = None


class ExperimentApprovalRequest(BaseModel):
    action: ApprovalAction
    actor: str = Field(default="founder", min_length=1, max_length=128)
    note: str | None = None

    @field_validator("actor")
    @classmethod
    def validate_actor(cls, value: str) -> str:
        cleaned = " ".join(value.split()).strip()
        if not cleaned:
            raise ValueError("actor cannot be blank.")
        return cleaned


class ExperimentApprovalEvent(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: str
    experiment_id: str
    decision_id: str
    action: ApprovalAction
    actor: str
    snapshot: dict
    note: str | None = None
    created_at: datetime


class ExperimentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    experiment_id: str
    decision_id: str
    investigation_id: str
    run_id: str | None
    status: ExperimentStatus
    evidence_status: EvidenceStatus
    decision_question: str
    target_segment: str
    cohort: str | None
    inclusion_criteria: list[str]
    hypothesis_id: str
    hypothesis: str
    falsifier: str
    rationale: str
    method: str | None
    duration_days: int | None
    primary_metric: MetricDefinition | None
    baseline: BaselineSpec | None
    guardrail_metrics: list[MetricDefinition]
    success_threshold: SuccessThreshold | None
    failure_conditions: list[str]
    minimum_observations: int | None
    owner: str | None
    linked_evidence: list[LinkedEvidence]
    metric_conflicts: list[MetricConflict]
    missing_fields: list[MissingExperimentField]
    approval_blockers: list[ApprovalBlocker]
    priority_selection: PrioritySelection
    scope_note: str
    approved_by: str | None
    approved_at: datetime | None
    approval_events: list[ExperimentApprovalEvent] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ExperimentSummary(BaseModel):
    experiment_id: str
    decision_id: str
    decision_question: str
    status: ExperimentStatus
    evidence_status: EvidenceStatus
    hypothesis_id: str
    primary_metric: MetricDefinition | None
    approved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ExperimentListResponse(BaseModel):
    items: list[ExperimentSummary]
