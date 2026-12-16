from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DecisionStatus = Literal["draft", "needs_clarification", "confirmed"]
DecisionType = Literal[
    "feature_rollout",
    "pricing_packaging",
    "segment_expansion",
    "workflow_change",
    "other",
]
BriefFieldKey = Literal[
    "company_context",
    "proposed_decision",
    "target_segment",
    "desired_outcome",
    "constraints",
    "known_evidence",
]
GapSeverity = Literal["required", "recommended"]
MessageRole = Literal["founder", "cavil", "system"]


class DecisionBrief(BaseModel):
    """Structured Decision Brief captured during intake."""

    model_config = ConfigDict(from_attributes=True)

    company_context: str | None = None
    proposed_decision: str | None = None
    target_segment: str | None = None
    desired_outcome: str | None = None
    constraints: str | None = None
    known_evidence: str | None = None
    decision_type: DecisionType = "feature_rollout"


class DecisionBriefPatch(BaseModel):
    """Partial update payload for Decision Brief fields."""

    company_context: str | None = None
    proposed_decision: str | None = None
    target_segment: str | None = None
    desired_outcome: str | None = None
    constraints: str | None = None
    known_evidence: str | None = None
    decision_type: DecisionType | None = None


class MissingFieldItem(BaseModel):
    """Materially missing field surfaced to the founder for clarification."""

    field: BriefFieldKey
    label: str
    severity: GapSeverity
    question: str
    reason: str


class DecisionMessage(BaseModel):
    """Single message in the intake conversation thread."""

    model_config = ConfigDict(from_attributes=True)

    message_id: str
    decision_id: str
    role: MessageRole
    content: str
    extracted_fields: list[BriefFieldKey] = Field(default_factory=list)
    asked_fields: list[BriefFieldKey] = Field(default_factory=list)
    created_at: datetime


class WorkflowStageGate(BaseModel):
    """Explicit gate blocking downstream hypothesis decomposition until confirmation."""

    research_unlocked: bool
    blocked_reason: str | None = None
    next_stage: Literal["hypothesis_decomposition"] = "hypothesis_decomposition"


class DecisionDetailResponse(BaseModel):
    """Full Decision Brief, gap analysis, research gate, and message thread."""

    decision_id: str
    title: str
    status: DecisionStatus
    brief: DecisionBrief
    missing_fields: list[MissingFieldItem]
    can_confirm: bool
    research_gate: WorkflowStageGate
    messages: list[DecisionMessage]
    confirmed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class DecisionSummaryItem(BaseModel):
    """Compact summary item for decision listing."""

    decision_id: str
    title: str
    status: DecisionStatus
    can_confirm: bool
    research_unlocked: bool
    missing_required_count: int
    created_at: datetime
    updated_at: datetime


class DecisionListResponse(BaseModel):
    """Collection of decision summaries."""

    items: list[DecisionSummaryItem]


class CreateDecisionRequest(BaseModel):
    """Request body to start a new decision intake."""

    initial_prompt: str | None = None
    title: str | None = None
    brief: DecisionBriefPatch | None = None


class AddMessageRequest(BaseModel):
    """Request body to append a founder intake message."""

    content: str = Field(..., min_length=1)
    target_field: BriefFieldKey | None = None

    @field_validator("content")
    @classmethod
    def validate_non_blank_content(cls, value: str) -> str:
        """Reject whitespace-only chat messages."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message content cannot be blank.")
        return cleaned


class UpdateDecisionRequest(BaseModel):
    """Request body for inline edits to title or brief fields."""

    title: str | None = None
    brief: DecisionBriefPatch | None = None


class ConfirmDecisionRequest(BaseModel):
    """Request body to confirm the Decision Brief before research starts."""

    confirmed_by: str | None = None


class RestartDecisionRequest(BaseModel):
    """Request body to reset the current decision intake."""

    mode: Literal["reset_current"] = "reset_current"
