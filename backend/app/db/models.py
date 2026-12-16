from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    """Return the current UTC timestamp."""
    return datetime.now(UTC)


def generate_id(prefix: str, length: int = 6) -> str:
    """Generate a prefixed uppercase hex identifier."""
    return f"{prefix}-{uuid.uuid4().hex[:length].upper()}"


class Base(DeclarativeBase):
    """Base ORM class for CAVIL persistence models."""


class DecisionRecord(Base):
    """Persisted Decision Brief and intake lifecycle state."""

    __tablename__ = "decisions"

    decision_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("DEC", 6),
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="needs_clarification",
    )
    decision_type: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="feature_rollout",
    )
    company_context: Mapped[str | None] = mapped_column(Text, nullable=True)
    proposed_decision: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_segment: Mapped[str | None] = mapped_column(Text, nullable=True)
    desired_outcome: Mapped[str | None] = mapped_column(Text, nullable=True)
    constraints: Mapped[str | None] = mapped_column(Text, nullable=True)
    known_evidence: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )

    messages: Mapped[list[DecisionMessageRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="DecisionMessageRecord.created_at",
    )
    workflow_events: Mapped[list[WorkflowEventRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="WorkflowEventRecord.created_at",
    )
    investigations: Mapped[list[InvestigationRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="InvestigationRecord.created_at",
    )
    hypotheses: Mapped[list[HypothesisRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="HypothesisRecord.position",
    )


class DecisionMessageRecord(Base):
    """Persisted intake chat message between founder, CAVIL, and system."""

    __tablename__ = "decision_messages"

    message_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("MSG", 8),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_fields_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    asked_fields_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    decision: Mapped[DecisionRecord] = relationship(back_populates="messages")


class WorkflowEventRecord(Base):
    """Audit trail of intake, confirmation, restart, and gate events."""

    __tablename__ = "workflow_events"

    event_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("EVT", 8),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    stage: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    decision: Mapped[DecisionRecord] = relationship(back_populates="workflow_events")


class InvestigationRecord(Base):
    """Persisted investigation run and normalized brief/gap state."""

    __tablename__ = "investigations"

    investigation_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("INV", 6),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",
    )
    current_stage: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="S0_decision_interpreter",
    )
    model_used: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    is_fallback: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    fallback_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    normalized_brief_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    material_gaps_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    decision: Mapped[DecisionRecord] = relationship(back_populates="investigations")
    hypotheses: Mapped[list[HypothesisRecord]] = relationship(
        back_populates="investigation",
        cascade="all, delete-orphan",
        order_by="HypothesisRecord.position",
    )


class HypothesisRecord(Base):
    """Persisted falsifiable hypothesis belonging to an investigation."""

    __tablename__ = "hypotheses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    investigation_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("investigations.investigation_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    hypothesis_id: Mapped[str] = mapped_column(String(16), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    statement: Mapped[str] = mapped_column(Text, nullable=False)
    why_it_matters: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_evidence_needed_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    disconfirming_evidence_needed_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    falsifier: Mapped[str] = mapped_column(Text, nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    uncertainty: Mapped[str] = mapped_column(Text, nullable=False)
    impact_if_false: Mapped[str] = mapped_column(String(16), nullable=False)
    evidence_uncertainty: Mapped[str] = mapped_column(String(16), nullable=False)
    reversibility: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="untested")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    investigation: Mapped[InvestigationRecord] = relationship(back_populates="hypotheses")
    decision: Mapped[DecisionRecord] = relationship(back_populates="hypotheses")
