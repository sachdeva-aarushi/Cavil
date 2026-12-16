from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text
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
