from __future__ import annotations

import re
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    DecisionRecord,
    EvidenceRecord,
    ExperimentApprovalRecord,
    ExperimentRecord,
    HypothesisRecord,
    InvestigationRecord,
    ResearchRunRecord,
    utcnow,
)
from app.schemas.experiment import (
    ApprovalBlocker,
    BaselineSpec,
    ExperimentApprovalEvent,
    ExperimentApprovalRequest,
    ExperimentCreateRequest,
    ExperimentListResponse,
    ExperimentPatchRequest,
    ExperimentResponse,
    ExperimentSummary,
    LinkedEvidence,
    MetricConflict,
    MetricDefinition,
    MissingExperimentField,
    PrioritySelection,
    SuccessThreshold,
)


class DecisionNotConfirmedError(Exception):
    def __init__(self, decision_id: str) -> None:
        super().__init__("Experiment compilation requires a confirmed Decision Brief.")
        self.decision_id = decision_id


class ExperimentDecisionNotFoundError(Exception):
    def __init__(self, decision_id: str) -> None:
        super().__init__(f"Decision '{decision_id}' was not found.")
        self.decision_id = decision_id


class ExperimentNotFoundError(Exception):
    def __init__(self, experiment_id: str) -> None:
        super().__init__(f"Experiment '{experiment_id}' was not found.")
        self.experiment_id = experiment_id


class ExperimentInvestigationNotFoundError(Exception):
    def __init__(self, investigation_id: str) -> None:
        super().__init__(f"Investigation '{investigation_id}' was not found.")
        self.investigation_id = investigation_id


class ExperimentRunNotFoundError(Exception):
    def __init__(self, run_id: str) -> None:
        super().__init__(f"Research run '{run_id}' was not found for the selected investigation.")
        self.run_id = run_id


class ExperimentNotReadyError(Exception):
    def __init__(self, experiment_id: str, blockers: list[ApprovalBlocker]) -> None:
        super().__init__("Experiment approval is blocked by incomplete or conflicting inputs.")
        self.experiment_id = experiment_id
        self.blockers = blockers


class ExperimentAlreadyApprovedError(Exception):
    def __init__(self, experiment_id: str) -> None:
        super().__init__("An approved experiment cannot be modified.")
        self.experiment_id = experiment_id


class ExperimentTerminalStateError(Exception):
    def __init__(self, experiment_id: str, state: str) -> None:
        super().__init__(f"An experiment in '{state}' state cannot be modified or approved.")
        self.experiment_id = experiment_id
        self.state = state


def _normalize_metric_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")


def _compact(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value).strip()).lower()


def _metric_from_json(value: dict | None) -> MetricDefinition | None:
    if not value:
        return None
    try:
        return MetricDefinition.model_validate(value)
    except ValidationError:
        return None


def _baseline_from_json(value: dict | None) -> BaselineSpec | None:
    if not value:
        return None
    try:
        return BaselineSpec.model_validate(value)
    except ValidationError:
        return None


def _threshold_from_json(value: dict | None) -> SuccessThreshold | None:
    if not value:
        return None
    try:
        return SuccessThreshold.model_validate(value)
    except ValidationError:
        return None


def _priority_key(hypothesis: HypothesisRecord) -> tuple:
    impact = {"high": 0, "medium": 1, "low": 2}.get(hypothesis.impact_if_false, 2)
    uncertainty = {"high": 0, "medium": 1, "low": 2}.get(
        hypothesis.evidence_uncertainty,
        2,
    )
    reversal = {"high": 0, "medium": 1, "low": 2}.get(hypothesis.reversibility, 2)
    return (impact, uncertainty, reversal, hypothesis.position)


def _extract_metric_metadata(record: EvidenceRecord) -> list[tuple[str, str | None, str | None]]:
    metadata = dict(record.metadata_json or {})
    candidates: list[dict[str, Any]] = [metadata]
    nested = metadata.get("metrics")
    if isinstance(nested, list):
        candidates.extend(item for item in nested if isinstance(item, dict))
    elif isinstance(nested, dict):
        candidates.append(nested)

    results: list[tuple[str, str | None, str | None]] = []
    for item in candidates:
        name = next(
            (
                item[key]
                for key in ("metric_name", "metric", "kpi", "measure", "measure_name")
                if item.get(key) is not None
            ),
            None,
        )
        if name is None:
            continue
        definition = next(
            (
                item[key]
                for key in ("metric_definition", "definition", "formula", "description")
                if item.get(key) is not None
            ),
            None,
        )
        unit = next(
            (
                item[key]
                for key in ("unit", "units")
                if item.get(key) is not None
            ),
            None,
        )
        results.append((str(name).strip(), str(definition).strip() if definition else None,
                        str(unit).strip() if unit else None))
    return results


def _detect_metric_conflicts(
    evidence: list[EvidenceRecord],
    primary_metric: MetricDefinition | None = None,
    guardrail_metrics: list[MetricDefinition] | None = None,
) -> list[MetricConflict]:
    grouped: dict[str, dict[str, Any]] = {}
    for record in evidence:
        for name, definition, unit in _extract_metric_metadata(record):
            normalized = _normalize_metric_name(name)
            if not normalized:
                continue
            entry = grouped.setdefault(
                normalized,
                {
                    "names": set(),
                    "definitions": set(),
                    "definition_normalized": set(),
                    "units": set(),
                    "unit_normalized": set(),
                    "evidence_ids": set(),
                },
            )
            entry["names"].add(name)
            if definition:
                entry["definitions"].add(str(definition).strip())
                entry["definition_normalized"].add(_compact(definition))
            if unit:
                entry["units"].add(str(unit).strip())
                entry["unit_normalized"].add(_compact(unit))
            entry["evidence_ids"].add(record.evidence_id)

    supplied_metrics = [primary_metric] + list(guardrail_metrics or [])
    for metric in supplied_metrics:
        if metric is None:
            continue
        normalized = _normalize_metric_name(metric.name)
        if not normalized:
            continue
        entry = grouped.setdefault(
            normalized,
            {
                "names": set(),
                "definitions": set(),
                "definition_normalized": set(),
                "units": set(),
                "unit_normalized": set(),
                "evidence_ids": set(),
            },
        )
        entry["names"].add(metric.name)
        if metric.definition:
            entry["definitions"].add(str(metric.definition).strip())
            entry["definition_normalized"].add(_compact(metric.definition))
        if metric.unit:
            entry["units"].add(str(metric.unit).strip())
            entry["unit_normalized"].add(_compact(metric.unit))

    conflicts: list[MetricConflict] = []
    for normalized, entry in sorted(grouped.items()):
        definitions = sorted(entry["definitions"])
        units = sorted(entry["units"])
        conflict = (
            len(entry["definition_normalized"]) > 1
            or len(entry["unit_normalized"]) > 1
        )
        if not conflict:
            continue
        conflicts.append(
            MetricConflict(
                metric_name=min(entry["names"]),
                normalized_name=normalized,
                evidence_ids=sorted(entry["evidence_ids"]),
                definitions=definitions,
                units=units,
                reason=(
                    "Accepted or edited evidence and/or supplied primary or guardrail "
                    "values report conflicting definitions or units for the same "
                    "normalized metric."
                ),
            )
        )
    return conflicts


async def _get_decision(db: AsyncSession, decision_id: str) -> DecisionRecord:
    result = await db.execute(
        select(DecisionRecord).where(DecisionRecord.decision_id == decision_id)
    )
    decision = result.scalar_one_or_none()
    if decision is None:
        raise ExperimentDecisionNotFoundError(decision_id)
    return decision


async def _resolve_investigation(
    db: AsyncSession,
    decision_id: str,
    investigation_id: str | None,
) -> InvestigationRecord:
    if investigation_id:
        result = await db.execute(
            select(InvestigationRecord).where(
                InvestigationRecord.investigation_id == investigation_id,
                InvestigationRecord.decision_id == decision_id,
            )
        )
    else:
        result = await db.execute(
            select(InvestigationRecord)
            .where(InvestigationRecord.decision_id == decision_id)
            .order_by(InvestigationRecord.created_at.desc())
            .limit(1)
        )
    investigation = result.scalar_one_or_none()
    if investigation is None:
        raise ExperimentInvestigationNotFoundError(investigation_id or "")
    return investigation


async def _resolve_run(
    db: AsyncSession,
    decision_id: str,
    investigation_id: str,
    requested_run_id: str | None,
) -> str | None:
    if requested_run_id:
        result = await db.execute(
            select(ResearchRunRecord).where(
                ResearchRunRecord.run_id == requested_run_id,
                ResearchRunRecord.decision_id == decision_id,
                ResearchRunRecord.investigation_id == investigation_id,
            )
        )
        run = result.scalar_one_or_none()
        if run is None:
            raise ExperimentRunNotFoundError(requested_run_id)
        return run.run_id

    result = await db.execute(
        select(ResearchRunRecord)
        .where(
            ResearchRunRecord.decision_id == decision_id,
            ResearchRunRecord.investigation_id == investigation_id,
        )
        .order_by(ResearchRunRecord.created_at.desc())
        .limit(1)
    )
    run = result.scalar_one_or_none()
    return run.run_id if run else None


async def _get_hypothesis_records(
    db: AsyncSession,
    investigation_id: str,
) -> list[HypothesisRecord]:
    result = await db.execute(
        select(HypothesisRecord)
        .where(HypothesisRecord.investigation_id == investigation_id)
        .order_by(HypothesisRecord.position.asc())
    )
    return list(result.scalars().all())


async def _get_evidence(
    db: AsyncSession,
    decision_id: str,
    investigation_id: str,
    hypothesis_id: str,
    run_id: str | None,
) -> tuple[list[EvidenceRecord], list[EvidenceRecord]]:
    result = await db.execute(
        select(EvidenceRecord).where(
            EvidenceRecord.decision_id == decision_id,
            EvidenceRecord.investigation_id == investigation_id,
            EvidenceRecord.hypothesis_id == hypothesis_id,
        )
    )
    evidence = list(result.scalars().all())
    if run_id:
        evidence = [item for item in evidence if item.run_id == run_id]

    accepted = [
        item
        for item in evidence
        if item.review_status in {"accepted", "edited"}
    ]
    pending_or_unresolved = [
        item
        for item in evidence
        if item.review_status in {"pending", "unresolved"}
    ]
    return accepted, pending_or_unresolved


def _clean_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(value.split()).strip()
    return cleaned or None


def _build_linked_evidence(records: list[EvidenceRecord]) -> list[LinkedEvidence]:
    items: list[LinkedEvidence] = []
    for record in records:
        effective = record.human_relation or record.relation_suggestion
        items.append(
            LinkedEvidence(
                evidence_id=record.evidence_id,
                source_name=record.source_name,
                canonical_url=record.canonical_url,
                excerpt=record.excerpt,
                review_status=record.review_status,  # type: ignore[arg-type]
                effective_relation=effective,
            )
        )
    return items


def _calculate_state(
    *,
    cohort: str | None,
    inclusion_criteria: list[str],
    method: str | None,
    duration_days: int | None,
    primary_metric: MetricDefinition | None,
    baseline: BaselineSpec | None,
    guardrails: list[MetricDefinition],
    threshold: SuccessThreshold | None,
    failure_conditions: list[str],
    minimum_observations: int | None,
    owner: str | None,
    accepted_count: int,
    pending_or_unresolved: list[EvidenceRecord],
    conflicts: list[MetricConflict],
) -> tuple[list[MissingExperimentField], list[ApprovalBlocker], str]:
    missing: list[MissingExperimentField] = []
    blockers: list[ApprovalBlocker] = []

    def add_missing(field: str, label: str, reason: str) -> None:
        missing.append(MissingExperimentField(field=field, label=label, reason=reason))
        blockers.append(
            ApprovalBlocker(code="MISSING_FIELD", field=field, message=f"{label}: {reason}")
        )

    if not _clean_text(cohort):
        add_missing("cohort", "Cohort", "A target cohort must be identified.")
    if not inclusion_criteria:
        add_missing(
            "inclusion_criteria",
            "Inclusion criteria",
            "Explicit inclusion criteria must be human-supplied or sourced; none were provided.",
        )
    if not _clean_text(method):
        add_missing("method", "Method", "The experiment method must be explicitly supplied.")
    if duration_days is None:
        add_missing("duration_days", "Duration", "An explicit experiment duration must be supplied.")
    if primary_metric is None:
        add_missing("primary_metric", "Primary metric", "An explicit primary metric must be supplied.")
    elif not _clean_text(primary_metric.definition):
        add_missing(
            "primary_metric.definition",
            "Primary metric definition",
            "An exact primary metric definition must be supplied.",
        )
    for index, guardrail in enumerate(guardrails, start=1):
        if not _clean_text(guardrail.definition):
            add_missing(
                f"guardrail_metrics[{index - 1}].definition",
                f"Guardrail metric {index} definition",
                "An exact definition must be supplied for each guardrail metric.",
            )
    if baseline is None:
        add_missing("baseline", "Baseline", "A baseline value or explicit collection plan is required.")
    if not guardrails:
        add_missing("guardrail_metrics", "Guardrail metrics", "At least one guardrail metric must be supplied.")
    if threshold is None:
        add_missing("success_threshold", "Success threshold", "A success threshold must be explicitly supplied.")
    if not failure_conditions:
        add_missing("failure_conditions", "Failure conditions", "At least one failure condition must be supplied.")
    if minimum_observations is None:
        add_missing(
            "minimum_observations",
            "Minimum observations",
            "A minimum observation count must be explicitly supplied.",
        )
    if not _clean_text(owner):
        add_missing("owner", "Owner", "An accountable experiment owner must be explicitly supplied.")

    if accepted_count == 0:
        blockers.append(
            ApprovalBlocker(
                code="INSUFFICIENT_EVIDENCE",
                field="linked_evidence",
                message="At least one accepted or edited evidence item is required.",
            )
        )

    if pending_or_unresolved:
        ids = ", ".join(sorted(item.evidence_id for item in pending_or_unresolved))
        blockers.append(
            ApprovalBlocker(
                code="INCOMPLETE_EVIDENCE_REVIEW",
                field="linked_evidence",
                message=f"Evidence review is incomplete for: {ids}.",
            )
        )

    if conflicts:
        ids = ", ".join(sorted({e for conflict in conflicts for e in conflict.evidence_ids}))
        blockers.append(
            ApprovalBlocker(
                code="METRIC_CONFLICT",
                field="metric_conflicts",
                message=f"Unresolved metric conflicts remain for evidence: {ids}.",
            )
        )

    if conflicts:
        evidence_status = "conflicting"
    elif pending_or_unresolved:
        evidence_status = "incomplete"
    elif accepted_count == 0:
        evidence_status = "insufficient"
    else:
        evidence_status = "complete"
    return missing, blockers, evidence_status


def _event_response(record: ExperimentApprovalRecord) -> ExperimentApprovalEvent:
    return ExperimentApprovalEvent(
        event_id=record.event_id,
        experiment_id=record.experiment_id,
        decision_id=record.decision_id,
        action=record.action,  # type: ignore[arg-type]
        actor=record.actor,
        snapshot=record.snapshot_json,
        note=record.note,
        created_at=record.created_at,
    )


def _response(
    record: ExperimentRecord,
    events: list[ExperimentApprovalRecord] | None = None,
) -> ExperimentResponse:
    return ExperimentResponse(
        experiment_id=record.experiment_id,
        decision_id=record.decision_id,
        investigation_id=record.investigation_id,
        run_id=record.run_id,
        status=record.status,  # type: ignore[arg-type]
        evidence_status=record.evidence_status,  # type: ignore[arg-type]
        decision_question=record.decision_question,
        target_segment=record.target_segment,
        cohort=record.cohort,
        inclusion_criteria=list(record.inclusion_criteria_json),
        hypothesis_id=record.hypothesis_id,
        hypothesis=record.hypothesis_statement,
        falsifier=record.falsifier,
        rationale=record.rationale,
        method=record.method,
        duration_days=record.duration_days,
        primary_metric=_metric_from_json(record.primary_metric_json),
        baseline=_baseline_from_json(record.baseline_json),
        guardrail_metrics=[
            MetricDefinition.model_validate(item)
            for item in record.guardrail_metrics_json
        ],
        success_threshold=_threshold_from_json(record.success_threshold_json),
        failure_conditions=list(record.failure_conditions_json),
        minimum_observations=record.minimum_observations,
        owner=record.owner,
        linked_evidence=[
            LinkedEvidence.model_validate(item)
            for item in record.linked_evidence_json
        ],
        metric_conflicts=[
            MetricConflict.model_validate(item)
            for item in record.metric_conflicts_json
        ],
        missing_fields=[
            MissingExperimentField.model_validate(item)
            for item in record.missing_fields_json
        ],
        approval_blockers=[
            ApprovalBlocker.model_validate(item)
            for item in record.approval_blockers_json
        ],
        priority_selection=PrioritySelection.model_validate(record.priority_selection_json),
        scope_note=record.scope_note,
        approved_by=record.approved_by,
        approved_at=record.approved_at,
        approval_events=[
            _event_response(event) for event in (events or [])
        ],
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


async def compile_experiment_service(
    db: AsyncSession,
    decision_id: str,
    payload: ExperimentCreateRequest,
) -> ExperimentResponse:
    decision = await _get_decision(db, decision_id)
    if decision.status != "confirmed":
        raise DecisionNotConfirmedError(decision_id)

    investigation = await _resolve_investigation(
        db,
        decision_id,
        payload.investigation_id,
    )
    hypotheses = await _get_hypothesis_records(db, investigation.investigation_id)
    if not hypotheses:
        raise ExperimentInvestigationNotFoundError(investigation.investigation_id)
    hypothesis = min(hypotheses, key=_priority_key)
    resolved_run_id = await _resolve_run(
        db,
        decision_id,
        investigation.investigation_id,
        payload.run_id,
    )

    accepted, pending_or_unresolved = await _get_evidence(
        db,
        decision_id,
        investigation.investigation_id,
        hypothesis.hypothesis_id,
        resolved_run_id,
    )
    conflicts = _detect_metric_conflicts(
        accepted,
        payload.primary_metric,
        payload.guardrail_metrics,
    )
    linked = _build_linked_evidence(accepted)

    cohort = _clean_text(payload.cohort) or _clean_text(decision.target_segment)
    supplied_criteria = [
        cleaned
        for item in payload.inclusion_criteria
        if (cleaned := _clean_text(item)) is not None
    ]
    inclusion_criteria = supplied_criteria or (
        [_clean_text(decision.target_segment)]
        if _clean_text(decision.target_segment)
        else []
    )
    evidence_ids = [item.evidence_id for item in accepted]
    uncertainty_rationale = (
        f"Selected highest-priority hypothesis uncertainty: "
        f"impact_if_false={hypothesis.impact_if_false}; "
        f"evidence_uncertainty={hypothesis.evidence_uncertainty}; "
        f"reversibility={hypothesis.reversibility} "
        f"(raw reversibility is sorted high-first, matching low ease_of_reversal first). "
        f"Linked reviewed evidence IDs: {', '.join(evidence_ids) if evidence_ids else 'none'}. "
        f"Falsifier: {hypothesis.falsifier}"
    )
    human_rationale = _clean_text(payload.rationale)
    rationale = (
        f"{human_rationale} {uncertainty_rationale}"
        if human_rationale
        else uncertainty_rationale
    )
    if payload.failure_conditions is not None:
        failure_conditions = [
            cleaned
            for item in payload.failure_conditions
            if (cleaned := _clean_text(item)) is not None
        ]
    else:
        falsifier = _clean_text(hypothesis.falsifier)
        failure_conditions = [falsifier] if falsifier else []

    missing, blockers, evidence_status = _calculate_state(
        cohort=cohort,
        inclusion_criteria=inclusion_criteria,
        method=_clean_text(payload.method),
        duration_days=payload.duration_days,
        primary_metric=payload.primary_metric,
        baseline=payload.baseline,
        guardrails=payload.guardrail_metrics,
        threshold=payload.success_threshold,
        failure_conditions=failure_conditions,
        minimum_observations=payload.minimum_observations,
        owner=_clean_text(payload.owner),
        accepted_count=len(accepted),
        pending_or_unresolved=pending_or_unresolved,
        conflicts=conflicts,
    )

    priority_reason = (
        "Selected by existing ordinal priority fields: impact_if_false high first, "
        "evidence_uncertainty high first (lowest evidence sufficiency), and "
        "raw reversibility high first (mapped to ease_of_reversal low first)."
    )
    priority = PrioritySelection(
        hypothesis_id=hypothesis.hypothesis_id,
        impact_if_false=hypothesis.impact_if_false,  # type: ignore[arg-type]
        evidence_uncertainty=hypothesis.evidence_uncertainty,  # type: ignore[arg-type]
        reversibility=hypothesis.reversibility,  # type: ignore[arg-type]
        reason=priority_reason,
    )

    status = "ready_for_approval" if not blockers else "draft"
    record = ExperimentRecord(
        decision_id=decision_id,
        investigation_id=investigation.investigation_id,
        run_id=resolved_run_id,
        status=status,
        evidence_status=evidence_status,
        decision_question=decision.proposed_decision or "",
        target_segment=decision.target_segment or "",
        cohort=cohort,
        inclusion_criteria_json=inclusion_criteria,
        hypothesis_id=hypothesis.hypothesis_id,
        hypothesis_statement=hypothesis.statement,
        falsifier=hypothesis.falsifier,
        rationale=rationale or hypothesis.rationale,
        method=_clean_text(payload.method),
        duration_days=payload.duration_days,
        primary_metric_json=payload.primary_metric.model_dump() if payload.primary_metric else None,
        baseline_json=payload.baseline.model_dump() if payload.baseline else None,
        guardrail_metrics_json=[
            item.model_dump() for item in payload.guardrail_metrics
        ],
        success_threshold_json=(
            payload.success_threshold.model_dump() if payload.success_threshold else None
        ),
        failure_conditions_json=failure_conditions,
        minimum_observations=payload.minimum_observations,
        owner=_clean_text(payload.owner),
        linked_evidence_json=[item.model_dump() for item in linked],
        metric_conflicts_json=[item.model_dump() for item in conflicts],
        missing_fields_json=[item.model_dump() for item in missing],
        approval_blockers_json=[item.model_dump() for item in blockers],
        priority_selection_json=priority.model_dump(),
    )
    db.add(record)
    await db.flush()
    validated_response = ExperimentResponse.model_validate(_response(record, []))
    await db.commit()
    await db.refresh(record)
    return validated_response


async def list_experiments_service(
    db: AsyncSession,
    decision_id: str,
) -> ExperimentListResponse:
    await _get_decision(db, decision_id)
    result = await db.execute(
        select(ExperimentRecord)
        .where(ExperimentRecord.decision_id == decision_id)
        .order_by(ExperimentRecord.created_at.desc())
    )
    items = [
        ExperimentSummary(
            experiment_id=record.experiment_id,
            decision_id=record.decision_id,
            decision_question=record.decision_question,
            status=record.status,  # type: ignore[arg-type]
            evidence_status=record.evidence_status,  # type: ignore[arg-type]
            hypothesis_id=record.hypothesis_id,
            primary_metric=_metric_from_json(record.primary_metric_json),
            approved_at=record.approved_at,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )
        for record in result.scalars().all()
    ]
    return ExperimentListResponse(items=items)


async def get_experiment_service(
    db: AsyncSession,
    decision_id: str,
    experiment_id: str,
) -> ExperimentResponse:
    await _get_decision(db, decision_id)
    result = await db.execute(
        select(ExperimentRecord).where(
            ExperimentRecord.experiment_id == experiment_id,
            ExperimentRecord.decision_id == decision_id,
        )
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise ExperimentNotFoundError(experiment_id)
    events_result = await db.execute(
        select(ExperimentApprovalRecord)
        .where(ExperimentApprovalRecord.experiment_id == experiment_id)
        .order_by(ExperimentApprovalRecord.created_at.asc())
    )
    return _response(record, list(events_result.scalars().all()))


async def patch_experiment_service(
    db: AsyncSession,
    decision_id: str,
    experiment_id: str,
    payload: ExperimentPatchRequest,
) -> ExperimentResponse:
    await _get_decision(db, decision_id)
    result = await db.execute(
        select(ExperimentRecord).where(
            ExperimentRecord.experiment_id == experiment_id,
            ExperimentRecord.decision_id == decision_id,
        )
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise ExperimentNotFoundError(experiment_id)
    if record.status == "approved":
        raise ExperimentAlreadyApprovedError(experiment_id)
    if record.status == "rejected":
        raise ExperimentTerminalStateError(experiment_id, record.status)

    updates = payload.model_dump(exclude_unset=True)
    if "cohort" in updates:
        record.cohort = _clean_text(payload.cohort)
    if "inclusion_criteria" in updates:
        record.inclusion_criteria_json = [
            cleaned
            for item in (payload.inclusion_criteria or [])
            if (cleaned := _clean_text(item)) is not None
        ]
    if "method" in updates:
        record.method = _clean_text(payload.method)
    if "duration_days" in updates:
        record.duration_days = payload.duration_days
    if "primary_metric" in updates:
        record.primary_metric_json = (
            payload.primary_metric.model_dump() if payload.primary_metric else None
        )
    if "baseline" in updates:
        record.baseline_json = payload.baseline.model_dump() if payload.baseline else None
    if "guardrail_metrics" in updates:
        record.guardrail_metrics_json = [
            item.model_dump() for item in (payload.guardrail_metrics or [])
        ]
    if "success_threshold" in updates:
        record.success_threshold_json = (
            payload.success_threshold.model_dump() if payload.success_threshold else None
        )
    if "failure_conditions" in updates:
        record.failure_conditions_json = [
            cleaned
            for item in (payload.failure_conditions or [])
            if (cleaned := _clean_text(item)) is not None
        ]
    if "rationale" in updates:
        human_rationale = _clean_text(payload.rationale)
        if human_rationale:
            hypothesis_result = await db.execute(
                select(HypothesisRecord).where(
                    HypothesisRecord.investigation_id == record.investigation_id,
                    HypothesisRecord.hypothesis_id == record.hypothesis_id,
                )
            )
            selected = hypothesis_result.scalar_one_or_none()
            if selected:
                evidence_for_rationale = await db.execute(
                    select(EvidenceRecord).where(
                        EvidenceRecord.decision_id == decision_id,
                        EvidenceRecord.investigation_id == record.investigation_id,
                        EvidenceRecord.hypothesis_id == record.hypothesis_id,
                        EvidenceRecord.review_status.in_(["accepted", "edited"]),
                    )
                )
                ids = [
                    item.evidence_id
                    for item in evidence_for_rationale.scalars().all()
                ]
                record.rationale = (
                    f"{human_rationale} Selected highest-priority hypothesis uncertainty: "
                    f"impact_if_false={selected.impact_if_false}; "
                    f"evidence_uncertainty={selected.evidence_uncertainty}; "
                    f"reversibility={selected.reversibility} "
                    f"(raw reversibility is sorted high-first, matching low ease_of_reversal first). "
                    f"Linked reviewed evidence IDs: {', '.join(ids) if ids else 'none'}. "
                    f"Falsifier: {selected.falsifier}"
                )
    if "minimum_observations" in updates:
        record.minimum_observations = payload.minimum_observations
    if "owner" in updates:
        record.owner = _clean_text(payload.owner)

    evidence_result = await db.execute(
        select(EvidenceRecord).where(
            EvidenceRecord.decision_id == decision_id,
            EvidenceRecord.investigation_id == record.investigation_id,
            EvidenceRecord.hypothesis_id == record.hypothesis_id,
        )
    )
    evidence = list(evidence_result.scalars().all())
    if record.run_id:
        evidence = [item for item in evidence if item.run_id == record.run_id]
    accepted = [item for item in evidence if item.review_status in {"accepted", "edited"}]
    pending = [item for item in evidence if item.review_status in {"pending", "unresolved"}]
    conflicts = _detect_metric_conflicts(
        accepted,
        primary_metric=_metric_from_json(record.primary_metric_json),
        guardrail_metrics=[
            MetricDefinition.model_validate(item)
            for item in record.guardrail_metrics_json
        ],
    )

    primary_metric = _metric_from_json(record.primary_metric_json)
    baseline = _baseline_from_json(record.baseline_json)
    threshold = _threshold_from_json(record.success_threshold_json)
    guardrails = [
        MetricDefinition.model_validate(item)
        for item in record.guardrail_metrics_json
    ]
    missing, blockers, evidence_status = _calculate_state(
        cohort=record.cohort,
        inclusion_criteria=list(record.inclusion_criteria_json),
        method=record.method,
        duration_days=record.duration_days,
        primary_metric=primary_metric,
        baseline=baseline,
        guardrails=guardrails,
        threshold=threshold,
        failure_conditions=record.failure_conditions_json,
        minimum_observations=record.minimum_observations,
        owner=record.owner,
        accepted_count=len(accepted),
        pending_or_unresolved=pending,
        conflicts=conflicts,
    )
    record.linked_evidence_json = [
        item.model_dump() for item in _build_linked_evidence(accepted)
    ]
    record.metric_conflicts_json = [item.model_dump() for item in conflicts]
    record.missing_fields_json = [item.model_dump() for item in missing]
    record.approval_blockers_json = [item.model_dump() for item in blockers]
    record.evidence_status = evidence_status
    record.status = "ready_for_approval" if not blockers else "draft"
    record.updated_at = utcnow()

    await db.flush()
    events_result = await db.execute(
        select(ExperimentApprovalRecord)
        .where(ExperimentApprovalRecord.experiment_id == experiment_id)
        .order_by(ExperimentApprovalRecord.created_at.asc())
    )
    validated_response = ExperimentResponse.model_validate(
        _response(record, list(events_result.scalars().all()))
    )
    await db.commit()
    await db.refresh(record)
    return validated_response


async def approve_experiment_service(
    db: AsyncSession,
    decision_id: str,
    experiment_id: str,
    payload: ExperimentApprovalRequest,
) -> ExperimentResponse:
    await _get_decision(db, decision_id)
    result = await db.execute(
        select(ExperimentRecord).where(
            ExperimentRecord.experiment_id == experiment_id,
            ExperimentRecord.decision_id == decision_id,
        )
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise ExperimentNotFoundError(experiment_id)
    if record.status == "approved":
        raise ExperimentAlreadyApprovedError(experiment_id)
    if record.status == "rejected":
        raise ExperimentTerminalStateError(experiment_id, record.status)

    now = utcnow()

    evidence_result = await db.execute(
        select(EvidenceRecord).where(
            EvidenceRecord.decision_id == decision_id,
            EvidenceRecord.investigation_id == record.investigation_id,
            EvidenceRecord.hypothesis_id == record.hypothesis_id,
        )
    )
    evidence = list(evidence_result.scalars().all())
    if record.run_id:
        evidence = [item for item in evidence if item.run_id == record.run_id]
    accepted = [item for item in evidence if item.review_status in {"accepted", "edited"}]
    pending = [item for item in evidence if item.review_status in {"pending", "unresolved"}]
    primary_metric = _metric_from_json(record.primary_metric_json)
    baseline = _baseline_from_json(record.baseline_json)
    threshold = _threshold_from_json(record.success_threshold_json)
    guardrails = [
        MetricDefinition.model_validate(item)
        for item in record.guardrail_metrics_json
    ]
    conflicts = _detect_metric_conflicts(
        accepted,
        primary_metric=primary_metric,
        guardrail_metrics=guardrails,
    )
    missing, blockers, evidence_status = _calculate_state(
        cohort=record.cohort,
        inclusion_criteria=list(record.inclusion_criteria_json),
        method=record.method,
        duration_days=record.duration_days,
        primary_metric=primary_metric,
        baseline=baseline,
        guardrails=guardrails,
        threshold=threshold,
        failure_conditions=record.failure_conditions_json,
        minimum_observations=record.minimum_observations,
        owner=record.owner,
        accepted_count=len(accepted),
        pending_or_unresolved=pending,
        conflicts=conflicts,
    )
    record.linked_evidence_json = [
        item.model_dump() for item in _build_linked_evidence(accepted)
    ]
    record.metric_conflicts_json = [item.model_dump() for item in conflicts]
    record.missing_fields_json = [item.model_dump() for item in missing]
    record.approval_blockers_json = [item.model_dump() for item in blockers]
    record.evidence_status = evidence_status

    if payload.action == "approve" and blockers:
        raise ExperimentNotReadyError(experiment_id, blockers)

    if payload.action == "reject":
        record.status = "rejected"
        record.updated_at = now
    else:
        record.status = "approved"
        record.approved_by = payload.actor
        record.approved_at = now
        record.updated_at = now

    snapshot_record = _response(record, [])
    snapshot = snapshot_record.model_dump(mode="json")

    event = ExperimentApprovalRecord(
        experiment_id=experiment_id,
        decision_id=decision_id,
        action=payload.action,
        actor=payload.actor,
        note=_clean_text(payload.note),
        snapshot_json=snapshot,
        created_at=now,
    )
    db.add(event)

    await db.commit()
    await db.refresh(record)
    events_result = await db.execute(
        select(ExperimentApprovalRecord)
        .where(ExperimentApprovalRecord.experiment_id == experiment_id)
        .order_by(ExperimentApprovalRecord.created_at.asc())
    )
    return _response(record, list(events_result.scalars().all()))
