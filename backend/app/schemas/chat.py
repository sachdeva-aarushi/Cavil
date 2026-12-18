from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.decision import BriefFieldKey, DecisionDetailResponse

ChatIntent = Literal[
    "greeting",
    "capabilities",
    "acknowledgement",
    "prompt_injection_or_secret",
    "autonomous_action_request",
    "unrelated_request",
    "investigation_question",
    "brief_clarification",
    "create_brief",
]

ChatWorkflowStage = Literal[
    "no_investigation",
    "decision_brief",
    "hypotheses",
    "evidence_matrix",
    "experiment",
]


class ChatConverseRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    target_field: BriefFieldKey | None = None


class ChatFindingItem(BaseModel):
    title: str
    detail: str
    relation_or_status: str | None = None
    source_label: str | None = None
    canonical_url: str | None = None
    locator: str | None = None


class ChatStageLink(BaseModel):
    label: str
    href: str


class ChatConverseResponse(BaseModel):
    intent: ChatIntent
    current_stage: ChatWorkflowStage
    summary: str
    findings: list[ChatFindingItem] = Field(default_factory=list)
    expandable_details: list[str] = Field(default_factory=list)
    stage_links: list[ChatStageLink] = Field(default_factory=list)
    suggested_prompts: list[str] = Field(default_factory=list)
    next_step: str | None = None
    decision: DecisionDetailResponse | None = None
