from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.public_labels import PUBLIC_AI_MODEL_LABEL, sanitize_public_model_text
from app.db.models import (
    DecisionRecord,
    EvidenceRecord,
    ExperimentApprovalRecord,
    ExperimentRecord,
    HypothesisRecord,
    InvestigationRecord,
    ResearchRunRecord,
    WorkflowEventRecord,
)
from app.schemas.decision import DecisionBrief
from app.schemas.decision_record import (
    DecisionRecordConfirmationEvent,
    DecisionRecordDecision,
    DecisionRecordEvidence,
    DecisionRecordExportResponse,
    DecisionRecordHypothesis,
    DecisionRecordInvestigation,
    DecisionRecordResearchRun,
)
from app.schemas.evidence import ReviewEventItem
from app.schemas.experiment import ExperimentApprovalEvent, ExperimentResponse


class DecisionRecordNotFoundError(Exception):
    def __init__(self, decision_id: str) -> None:
        super().__init__(f"Decision '{decision_id}' was not found.")
        self.decision_id = decision_id


class ExperimentForExportNotFoundError(Exception):
    def __init__(self, experiment_id: str) -> None:
        super().__init__(f"Experiment '{experiment_id}' was not found for this decision.")
        self.experiment_id = experiment_id


class DecisionRecordNotConfirmedError(Exception):
    def __init__(self, decision_id: str) -> None:
        super().__init__("A decision record can be exported only for a confirmed brief.")
        self.decision_id = decision_id


class ExperimentNotApprovedForExportError(Exception):
    def __init__(self, experiment_id: str) -> None:
        super().__init__("A decision record can be exported only after experiment approval.")
        self.experiment_id = experiment_id


async def export_decision_record_service(
    db: AsyncSession,
    decision_id: str,
    experiment_id: str,
) -> DecisionRecordExportResponse:
    decision = (
        await db.execute(
            select(DecisionRecord).where(DecisionRecord.decision_id == decision_id)
        )
    ).scalar_one_or_none()
    if decision is None:
        raise DecisionRecordNotFoundError(decision_id)
    if decision.status != "confirmed" or decision.confirmed_at is None:
        raise DecisionRecordNotConfirmedError(decision_id)

    experiment = (
        await db.execute(
            select(ExperimentRecord).where(
                ExperimentRecord.experiment_id == experiment_id,
                ExperimentRecord.decision_id == decision_id,
            )
        )
    ).scalar_one_or_none()
    if experiment is None:
        raise ExperimentForExportNotFoundError(experiment_id)
    if experiment.status != "approved":
        raise ExperimentNotApprovedForExportError(experiment_id)

    investigation = (
        await db.execute(
            select(InvestigationRecord).where(
                InvestigationRecord.investigation_id == experiment.investigation_id,
                InvestigationRecord.decision_id == decision_id,
            )
        )
    ).scalar_one_or_none()
    if investigation is None:
        raise ExperimentForExportNotFoundError(experiment_id)

    hypotheses = list(
        (
            await db.execute(
                select(HypothesisRecord)
                .where(HypothesisRecord.investigation_id == investigation.investigation_id)
                .order_by(HypothesisRecord.position.asc())
            )
        )
        .scalars()
        .all()
    )

    evidence_stmt = (
        select(EvidenceRecord)
        .where(
            EvidenceRecord.decision_id == decision_id,
            EvidenceRecord.investigation_id == investigation.investigation_id,
        )
        .options(selectinload(EvidenceRecord.review_events))
        .order_by(EvidenceRecord.created_at.asc(), EvidenceRecord.evidence_id.asc())
    )
    if experiment.run_id is not None:
        evidence_stmt = evidence_stmt.where(EvidenceRecord.run_id == experiment.run_id)
    evidence_records = list((await db.execute(evidence_stmt)).scalars().all())

    run_record: ResearchRunRecord | None = None
    if experiment.run_id is not None:
        run_record = (
            await db.execute(
                select(ResearchRunRecord).where(
                    ResearchRunRecord.run_id == experiment.run_id,
                    ResearchRunRecord.decision_id == decision_id,
                    ResearchRunRecord.investigation_id == investigation.investigation_id,
                )
            )
        ).scalar_one_or_none()

    confirmation_records = list(
        (
            await db.execute(
                select(WorkflowEventRecord)
                .where(
                    WorkflowEventRecord.decision_id == decision_id,
                    WorkflowEventRecord.stage == "confirmation",
                )
                .order_by(WorkflowEventRecord.created_at.asc(), WorkflowEventRecord.event_id.asc())
            )
        )
        .scalars()
        .all()
    )
    approval_record = (
        await db.execute(
            select(ExperimentApprovalRecord)
            .where(
                ExperimentApprovalRecord.experiment_id == experiment_id,
                ExperimentApprovalRecord.decision_id == decision_id,
                ExperimentApprovalRecord.action == "approve",
            )
            .order_by(
                ExperimentApprovalRecord.created_at.desc(),
                ExperimentApprovalRecord.event_id.desc(),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if approval_record is None:
        raise ExperimentNotApprovedForExportError(experiment_id)

    approved_snapshot = ExperimentResponse.model_validate(approval_record.snapshot_json)
    approval_event = ExperimentApprovalEvent(
        event_id=approval_record.event_id,
        experiment_id=approval_record.experiment_id,
        decision_id=approval_record.decision_id,
        action=approval_record.action,  # type: ignore[arg-type]
        actor=approval_record.actor,
        snapshot=dict(approval_record.snapshot_json or {}),
        note=approval_record.note,
        created_at=approval_record.created_at,
    )
    exported_at = datetime.now(UTC)

    return DecisionRecordExportResponse(
        filename=f"cavil-decision-record-{decision_id}-{experiment_id}.json",
        exported_at=exported_at,
        decision=DecisionRecordDecision(
            decision_id=decision.decision_id,
            title=decision.title,
            status="confirmed",
            brief=DecisionBrief(
                company_context=decision.company_context,
                proposed_decision=decision.proposed_decision,
                target_segment=decision.target_segment,
                desired_outcome=decision.desired_outcome,
                constraints=decision.constraints,
                known_evidence=decision.known_evidence,
                decision_type=decision.decision_type,  # type: ignore[arg-type]
            ),
            confirmed_at=decision.confirmed_at,
            created_at=decision.created_at,
            updated_at=decision.updated_at,
        ),
        confirmation_events=[
            DecisionRecordConfirmationEvent.model_validate(record)
            for record in confirmation_records
        ],
        investigation=DecisionRecordInvestigation(
            investigation_id=investigation.investigation_id,
            status=investigation.status,
            model_used=sanitize_public_model_text(investigation.model_used) or PUBLIC_AI_MODEL_LABEL,
            is_fallback=investigation.is_fallback,
            fallback_reason=sanitize_public_model_text(investigation.fallback_reason),
            created_at=investigation.created_at,
            completed_at=investigation.completed_at,
        ),
        research_run=(
            DecisionRecordResearchRun(
                run_id=run_record.run_id,
                status=run_record.status,
                current_stage=run_record.current_stage,
                adapter_statuses=list(run_record.adapter_statuses_json or []),
                error_code=run_record.error_code,
                error_message=sanitize_public_model_text(run_record.error_message),
                created_at=run_record.created_at,
                completed_at=run_record.completed_at,
            )
            if run_record is not None
            else None
        ),
        hypotheses=[
            DecisionRecordHypothesis(
                hypothesis_id=item.hypothesis_id,
                position=item.position,
                statement=item.statement,
                why_it_matters=item.why_it_matters,
                supporting_evidence_needed=list(item.supporting_evidence_needed_json or []),
                disconfirming_evidence_needed=list(item.disconfirming_evidence_needed_json or []),
                falsifier=item.falsifier,
                rationale=item.rationale,
                uncertainty=item.uncertainty,
                impact_if_false=item.impact_if_false,
                evidence_uncertainty=item.evidence_uncertainty,
                reversibility=item.reversibility,
                status=item.status,
            )
            for item in hypotheses
        ],
        evidence=[
            DecisionRecordEvidence(
                evidence_id=item.evidence_id,
                decision_id=item.decision_id,
                investigation_id=item.investigation_id,
                run_id=item.run_id,
                candidate_id=item.candidate_id,
                hypothesis_id=item.hypothesis_id,
                source_id=item.source_id,
                source_type=item.source_type,
                source_name=item.source_name,
                canonical_url=item.canonical_url,
                captured_at=item.captured_at,
                published_at=item.published_at,
                excerpt=item.excerpt,
                locator=item.locator,
                branch=item.branch,
                independence_group=item.independence_group,
                duplicate_count=item.duplicate_count,
                is_synthetic=item.is_synthetic,
                relation_suggestion=item.relation_suggestion,  # type: ignore[arg-type]
                relation_reason=sanitize_public_model_text(item.relation_reason) or item.relation_reason,
                epistemic_status=item.epistemic_status,
                quality_dimensions=dict(item.quality_dimensions_json or {}),
                quality_explanations=dict(item.quality_explanations_json or {}),
                limitations=list(item.limitations_json or []),
                review_status=item.review_status,  # type: ignore[arg-type]
                human_relation=item.human_relation,  # type: ignore[arg-type]
                effective_relation=item.human_relation or item.relation_suggestion,  # type: ignore[arg-type]
                human_note=item.human_note,
                reviewed_by=item.reviewed_by,
                reviewed_at=item.reviewed_at,
                review_events=[
                    ReviewEventItem.model_validate(event)
                    for event in item.review_events
                ],
                metadata=dict(item.metadata_json or {}),
            )
            for item in evidence_records
        ],
        experiment=approved_snapshot,
        approval_event=approval_event,
        scope_note=approved_snapshot.scope_note,
    )
