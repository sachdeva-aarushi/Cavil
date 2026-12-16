from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.decision import DecisionType

InvestigationStatus = Literal["pending", "running", "completed", "partial", "failed"]
GapSeverityLevel = Literal["high", "medium", "low"]
RiskLevel = Literal["low", "medium", "high"]


class NormalizedBrief(BaseModel):
    """Normalized and sanitized representation of a confirmed Decision Brief."""

    decision_id: str
    title: str
    decision_type: DecisionType | str
    company_context: str
    proposed_decision: str
    target_segment: str
    desired_outcome: str
    constraints: list[str] = Field(default_factory=list)
    known_evidence_summary: str | None = None
    scope_note: str


class MaterialGapItem(BaseModel):
    """Material context gap detected deterministically from the normalized brief."""

    gap_id: str
    field: str
    severity: GapSeverityLevel
    description: str
    why_it_matters: str


class RiskAssessment(BaseModel):
    """Transparent ordinal risk prioritization for a hypothesis."""

    impact_if_false: RiskLevel
    evidence_uncertainty: RiskLevel
    reversibility: RiskLevel


class HypothesisItem(BaseModel):
    """Atomic, falsifiable hypothesis produced by the Decision Interpreter."""

    hypothesis_id: str = Field(..., pattern=r"^H-00[1-7]$")
    statement: str = Field(..., min_length=1)
    why_it_matters: str = Field(..., min_length=1)
    supporting_evidence_needed: list[str] = Field(..., min_length=1)
    disconfirming_evidence_needed: list[str] = Field(..., min_length=1)
    falsifier: str = Field(..., min_length=1)
    rationale: str = Field(..., min_length=1)
    uncertainty: str = Field(..., min_length=1)
    risk_assessment: RiskAssessment
    status: Literal["untested"] = "untested"

    @field_validator("supporting_evidence_needed", "disconfirming_evidence_needed")
    @classmethod
    def validate_non_empty_evidence_items(cls, value: list[str]) -> list[str]:
        """Ensure evidence requirements contain non-blank items."""
        cleaned = [item.strip() for item in value if item and item.strip()]
        if not cleaned:
            raise ValueError("Evidence list must contain at least one non-empty item.")
        return cleaned

    @field_validator("statement", "why_it_matters", "falsifier", "rationale", "uncertainty")
    @classmethod
    def validate_non_blank_text(cls, value: str) -> str:
        """Ensure required hypothesis text fields are non-blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Hypothesis text field cannot be blank.")
        return cleaned


class WorkflowProgressEvent(BaseModel):
    """Persisted workflow event surfaced on an investigation response."""

    model_config = ConfigDict(from_attributes=True)

    event_id: str
    stage: str
    status: str
    detail: str
    created_at: datetime


class InvestigationError(BaseModel):
    """Structured error object when an investigation fails or degrades."""

    code: str
    message: str


class InvestigationResponse(BaseModel):
    """Full investigation payload returned by investigation endpoints."""

    investigation_id: str
    decision_id: str
    status: InvestigationStatus
    current_stage: str
    research_unlocked: bool = True
    message: str
    next_stage: str = "research_planning"
    model_used: str
    is_fallback: bool
    fallback_reason: str | None = None
    normalized_brief: NormalizedBrief | None = None
    material_gaps: list[MaterialGapItem] = Field(default_factory=list)
    hypotheses: list[HypothesisItem] = Field(default_factory=list)
    events: list[WorkflowProgressEvent] = Field(default_factory=list)
    error: InvestigationError | None = None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None


class InvestigationListResponse(BaseModel):
    """Collection of persisted investigations for a decision."""

    items: list[InvestigationResponse]
