from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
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
    sources: Mapped[list[SourceRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="SourceRecord.created_at",
    )
    research_runs: Mapped[list[ResearchRunRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="ResearchRunRecord.created_at",
    )
    evidence_items: Mapped[list[EvidenceRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="EvidenceRecord.created_at",
    )
    review_events: Mapped[list[ReviewEventRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="ReviewEventRecord.created_at",
    )
    experiments: Mapped[list[ExperimentRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="ExperimentRecord.created_at",
    )
    experiment_approval_events: Mapped[list[ExperimentApprovalRecord]] = relationship(
        back_populates="decision",
        cascade="all, delete-orphan",
        order_by="ExperimentApprovalRecord.created_at",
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
    research_runs: Mapped[list[ResearchRunRecord]] = relationship(
        back_populates="investigation",
        cascade="all, delete-orphan",
        order_by="ResearchRunRecord.created_at",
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


class SourceRecord(Base):
    """Persisted internal CSV dataset or external public URL source."""

    __tablename__ = "sources"

    source_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("SRC", 6),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    source_type: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    fetch_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="fetched",
    )
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Internal CSV metadata
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    column_mapping_json: Mapped[dict[str, str] | None] = mapped_column(
        JSON,
        nullable=True,
    )
    headers_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    valid_row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    warning_row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    invalid_row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    date_range_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    date_range_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    segments_json: Mapped[dict[str, int]] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )
    warnings_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )

    # Public URL metadata
    submitted_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    canonical_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_title: Mapped[str | None] = mapped_column(String(512), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    captured_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)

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

    decision: Mapped[DecisionRecord] = relationship(back_populates="sources")
    rows: Mapped[list[SourceRowRecord]] = relationship(
        back_populates="source",
        cascade="all, delete-orphan",
        order_by="SourceRowRecord.row_index",
    )
    passages: Mapped[list[SourcePassageRecord]] = relationship(
        back_populates="source",
        cascade="all, delete-orphan",
        order_by="SourcePassageRecord.position",
    )


class SourceRowRecord(Base):
    """Persisted CSV row preserving raw data, normalized fields, and validation issues."""

    __tablename__ = "source_rows"

    id: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
        default=lambda: generate_id("ROW", 10),
    )
    source_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("sources.source_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    external_row_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    raw_data_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    normalized_data_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    segment: Mapped[str | None] = mapped_column(String(255), nullable=True)
    occurred_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    validation_status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="valid",
    )
    validation_issues_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    source: Mapped[SourceRecord] = relationship(back_populates="rows")


class SourcePassageRecord(Base):
    """Extracted heading-anchored passage from a fetched public URL source."""

    __tablename__ = "source_passages"

    passage_id: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
        default=lambda: generate_id("PSG", 8),
    )
    source_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("sources.source_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    locator: Mapped[str] = mapped_column(String(255), nullable=False)
    heading: Mapped[str | None] = mapped_column(String(512), nullable=True)
    excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    char_count: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    source: Mapped[SourceRecord] = relationship(back_populates="passages")


class ResearchRunRecord(Base):
    """Persisted autonomous research run for an investigation."""

    __tablename__ = "research_runs"

    run_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("RUN", 6),
    )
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
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    current_stage: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="S2_research_planner",
    )
    planner_model_used: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    planner_is_fallback: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    planner_fallback_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    budget_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    usage_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    adapter_statuses_json: Mapped[list[dict]] = mapped_column(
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

    investigation: Mapped[InvestigationRecord] = relationship(back_populates="research_runs")
    decision: Mapped[DecisionRecord] = relationship(back_populates="research_runs")
    query_plans: Mapped[list[ResearchQueryPlanRecord]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
        order_by="ResearchQueryPlanRecord.created_at",
    )
    evidence_candidates: Mapped[list[EvidenceCandidateRecord]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
        order_by="EvidenceCandidateRecord.created_at",
    )


class ResearchQueryPlanRecord(Base):
    """Persisted supporting or disconfirming query plan for a hypothesis."""

    __tablename__ = "research_query_plans"

    plan_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("PLN", 6),
    )
    run_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("research_runs.run_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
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
    hypothesis_id: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    branch: Mapped[str] = mapped_column(String(32), nullable=False)
    query_text: Mapped[str] = mapped_column(Text, nullable=False)
    target_adapters_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    run: Mapped[ResearchRunRecord] = relationship(back_populates="query_plans")


class EvidenceCandidateRecord(Base):
    """Persisted normalized raw evidence candidate retrieved during a research run."""

    __tablename__ = "evidence_candidates"

    candidate_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("EVC", 6),
    )
    run_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("research_runs.run_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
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
    hypothesis_id: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    plan_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("research_query_plans.plan_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    branch: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_name: Mapped[str] = mapped_column(String(255), nullable=False)
    canonical_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    locator: Mapped[str] = mapped_column(String(255), nullable=False)
    excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    independence_group: Mapped[str] = mapped_column(String(255), nullable=False)
    duplicate_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    bm25_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    captured_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    epistemic_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="raw_candidate",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    run: Mapped[ResearchRunRecord] = relationship(back_populates="evidence_candidates")


class EvidenceRecord(Base):
    """Persisted materialized evidence card with quality metadata and human adjudication."""

    __tablename__ = "evidence_items"

    evidence_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("EV", 6),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    investigation_id: Mapped[str | None] = mapped_column(
        String(32),
        ForeignKey("investigations.investigation_id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    run_id: Mapped[str | None] = mapped_column(
        String(32),
        ForeignKey("research_runs.run_id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    candidate_id: Mapped[str | None] = mapped_column(
        String(32),
        ForeignKey("evidence_candidates.candidate_id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    hypothesis_id: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    source_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_name: Mapped[str] = mapped_column(String(255), nullable=False)
    canonical_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    locator: Mapped[str] = mapped_column(String(255), nullable=False)
    branch: Mapped[str] = mapped_column(String(32), nullable=False)
    independence_group: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        default="",
    )
    duplicate_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    relation_suggestion: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="unverified",
    )
    relation_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    epistemic_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="raw_candidate",
    )
    quality_dimensions_json: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )
    quality_explanations_json: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )
    limitations_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    verification_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    dedup_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    segment_caveat_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    contradiction_group_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    priority_assessment_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    review_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",
    )
    human_relation: Mapped[str | None] = mapped_column(String(32), nullable=True)
    human_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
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

    decision: Mapped[DecisionRecord] = relationship(back_populates="evidence_items")
    review_events: Mapped[list[ReviewEventRecord]] = relationship(
        back_populates="evidence_item",
        cascade="all, delete-orphan",
        order_by="ReviewEventRecord.created_at",
    )


class ReviewEventRecord(Base):
    """Append-only human evidence review audit event preserving original model suggestions."""

    __tablename__ = "evidence_review_events"

    review_event_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("REV", 8),
    )
    evidence_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("evidence_items.evidence_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    original_relation_suggestion: Mapped[str] = mapped_column(String(32), nullable=False)
    previous_review_status: Mapped[str] = mapped_column(String(32), nullable=False)
    new_review_status: Mapped[str] = mapped_column(String(32), nullable=False)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    reviewed_relation: Mapped[str | None] = mapped_column(String(32), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor: Mapped[str] = mapped_column(String(128), nullable=False, default="founder")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    evidence_item: Mapped[EvidenceRecord] = relationship(back_populates="review_events")
    decision: Mapped[DecisionRecord] = relationship(back_populates="review_events")


class ExperimentRecord(Base):
    """Persisted experiment draft or explicitly approved experiment revision."""

    __tablename__ = "experiments"

    experiment_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("EXP", 8),
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    investigation_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("investigations.investigation_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    run_id: Mapped[str | None] = mapped_column(
        String(32),
        ForeignKey("research_runs.run_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="draft",
    )
    evidence_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="incomplete",
    )
    decision_question: Mapped[str] = mapped_column(Text, nullable=False)
    target_segment: Mapped[str] = mapped_column(Text, nullable=False)
    cohort: Mapped[str | None] = mapped_column(Text, nullable=True)
    inclusion_criteria_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    hypothesis_id: Mapped[str] = mapped_column(String(16), nullable=False)
    hypothesis_statement: Mapped[str] = mapped_column(Text, nullable=False)
    falsifier: Mapped[str] = mapped_column(Text, nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    method: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    primary_metric_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    baseline_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    guardrail_metrics_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    success_threshold_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    failure_conditions_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    minimum_observations: Mapped[int | None] = mapped_column(Integer, nullable=True)
    owner: Mapped[str | None] = mapped_column(String(128), nullable=True)
    linked_evidence_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    metric_conflicts_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    missing_fields_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    approval_blockers_json: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    priority_selection_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    scope_note: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="Approval authorizes review of this experiment only; it does not authorize an autonomous build, kill, pivot, or rollout decision.",
    )
    approved_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(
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

    decision: Mapped[DecisionRecord] = relationship(back_populates="experiments")
    approval_events: Mapped[list[ExperimentApprovalRecord]] = relationship(
        back_populates="experiment",
        cascade="all, delete-orphan",
        order_by="ExperimentApprovalRecord.created_at",
    )


class ExperimentApprovalRecord(Base):
    """Append-only approval or rejection snapshot for an experiment."""

    __tablename__ = "experiment_approval_events"

    event_id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
        default=lambda: generate_id("EXPAPR", 8),
    )
    experiment_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("experiments.experiment_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("decisions.decision_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(16), nullable=False)
    actor: Mapped[str] = mapped_column(String(128), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    experiment: Mapped[ExperimentRecord] = relationship(back_populates="approval_events")
    decision: Mapped[DecisionRecord] = relationship(
        back_populates="experiment_approval_events",
    )
