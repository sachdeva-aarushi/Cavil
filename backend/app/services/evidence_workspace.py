from __future__ import annotations

import re
from collections import Counter
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.public_labels import PUBLIC_AI_MODEL_LABEL, sanitize_public_model_text
from app.db.models import (
    DecisionRecord,
    EvidenceCandidateRecord,
    EvidenceRecord,
    HypothesisRecord,
    InvestigationRecord,
    ResearchRunRecord,
    ReviewEventRecord,
    WorkflowEventRecord,
    generate_id,
    utcnow,
)
from app.schemas.evidence import (
    EVIDENCE_WORKSPACE_SCOPE_NOTE,
    ContradictionGroup,
    DedupMetadata,
    EvidenceItem,
    EvidenceMatrixResponse,
    EvidenceRelation,
    EvidenceSummaryCounts,
    HypothesisEvidenceGroup,
    NliVerification,
    PriorityAssessment,
    QualityDimensions,
    QualityLevel,
    ReviewEventItem,
    ReviewEvidenceRequest,
    ReviewStatus,
    SegmentCaveat,
    SyncEvidenceRequest,
)
from app.schemas.investigation import WorkflowProgressEvent
from app.schemas.research import (
    AdapterStatusItem,
    ResearchBranch,
    ResearchRunError,
)
from app.services.brief_intake import (
    BriefNotConfirmedError,
    DecisionNotFoundError,
    _brief_from_record,
    compute_missing_fields,
)
from app.services.research import ResearchRunNotFoundError

_STOPWORDS = frozenset(
    {
        "and",
        "are",
        "for",
        "from",
        "into",
        "our",
        "that",
        "the",
        "their",
        "this",
        "users",
        "with",
    }
)


class EvidenceNotFoundError(Exception):
    """Raised when an evidence record ID does not exist."""

    def __init__(self, evidence_id: str) -> None:
        super().__init__(f"Evidence item '{evidence_id}' was not found.")
        self.evidence_id = evidence_id


def _ensure_utc(dt: datetime | None) -> datetime | None:
    """Normalize SQLite-loaded datetimes to timezone-aware UTC."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _extract_tokens(text: str | None) -> set[str]:
    """Extract normalized alphanumeric keyword tokens for segment-fit checks."""
    if not text:
        return set()
    return {
        tok
        for tok in re.findall(r"[a-z0-9]+", text.lower())
        if len(tok) >= 3 and tok not in _STOPWORDS
    }


def _assess_authority(source_type: str) -> tuple[QualityLevel, str]:
    mapping: dict[str, tuple[QualityLevel, str]] = {
        "official_docs": (
            "high",
            "Official vendor documentation establishes capability claims directly from the source.",
        ),
        "internal_csv": (
            "medium",
            "Internal company records reflect captured customer/operational history, not independent market proof.",
        ),
        "research": (
            "high",
            "Research/technical publication source; evaluate methodology and applicability.",
        ),
        "github": (
            "medium",
            "Public GitHub issue or discussion reflects practitioner reports rather than verified product guarantees.",
        ),
        "hn": (
            "low",
            "Hacker News community discussion is anecdotal and self-selected.",
        ),
    }
    return mapping.get(
        source_type,
        ("unknown", "Source authority could not be established from metadata."),
    )


def _assess_recency(published_at: datetime | None) -> tuple[QualityLevel, str]:
    pub = _ensure_utc(published_at)
    if pub is None:
        return (
            "unknown",
            "No publication or occurrence timestamp was provided by the source.",
        )
    age_days = max((utcnow() - pub).days, 0)
    date_label = pub.date().isoformat()
    if age_days <= 180:
        return ("high", f"Timestamped {date_label} (within 6 months).")
    if age_days <= 540:
        return ("medium", f"Timestamped {date_label} (6-18 months old).")
    return (
        "low",
        f"Timestamped {date_label} (over 18 months old; verify current relevance).",
    )


def _assess_specificity(
    excerpt: str,
    locator: str,
    metadata: dict[str, Any],
) -> tuple[QualityLevel, str]:
    excerpt_len = len(excerpt.strip())
    has_anchor = bool(
        metadata.get("heading")
        or metadata.get("external_row_id")
        or metadata.get("repository")
        or re.search(r"\d", excerpt)
    )
    if excerpt_len >= 120 and has_anchor:
        return (
            "high",
            f"Concrete excerpt ({excerpt_len} chars) anchored at locator '{locator}'.",
        )
    if excerpt_len >= 40:
        return (
            "medium",
            f"Moderate excerpt detail ({excerpt_len} chars) at locator '{locator}'.",
        )
    return ("low", "Short or terse excerpt with limited contextual detail.")


def _assess_segment_fit(
    decision_target_segment: str | None,
    excerpt: str,
    metadata: dict[str, Any],
) -> tuple[QualityLevel, str]:
    target = (decision_target_segment or "").strip()
    target_tokens = _extract_tokens(target)
    if not target or not target_tokens:
        return (
            "unknown",
            "Decision target segment is not specified enough to assess segment fit.",
        )

    seg_meta = str(metadata.get("segment") or "").strip()
    if seg_meta:
        seg_tokens = _extract_tokens(seg_meta)
        overlap = target_tokens & seg_tokens
        if overlap or seg_meta.lower() in target.lower() or target.lower() in seg_meta.lower():
            return (
                "high",
                f"Record segment '{seg_meta}' aligns with target segment '{target}'.",
            )
        return (
            "low",
            f"Record segment '{seg_meta}' differs from target segment '{target}'.",
        )

    excerpt_tokens = _extract_tokens(excerpt)
    overlap = target_tokens & excerpt_tokens
    threshold = 1 if len(target_tokens) <= 2 else 2
    if len(overlap) >= threshold:
        return (
            "medium",
            f"Excerpt references terms matching target segment '{target}', though explicit segment metadata is absent.",
        )
    return (
        "unknown",
        f"Source does not specify whether subjects match target segment '{target}'.",
    )


def _assess_independence(
    source_type: str,
    source_name: str,
    independence_group: str,
    duplicate_count: int,
) -> tuple[QualityLevel, str]:
    if duplicate_count > 1:
        return (
            "low",
            f"Collapsed {duplicate_count} duplicate/syndicated occurrences under '{independence_group}'.",
        )
    if source_type == "internal_csv":
        return (
            "medium",
            f"Single internal record in dataset '{source_name}'; check customer concentration before generalizing.",
        )
    return (
        "high",
        f"Unique source occurrence within independence group '{independence_group}'.",
    )


def _assess_candidate_quality_and_limitations(
    candidate: EvidenceCandidateRecord,
    decision: DecisionRecord,
) -> tuple[dict[str, str], dict[str, str], list[str]]:
    """Compute honest ordinal quality dimensions, 1-line explanations, and explicit limitations."""
    metadata = dict(candidate.metadata_json or {})

    authority_lvl, authority_exp = _assess_authority(candidate.source_type)
    recency_lvl, recency_exp = _assess_recency(candidate.published_at)
    specificity_lvl, specificity_exp = _assess_specificity(
        candidate.excerpt,
        candidate.locator,
        metadata,
    )
    segment_lvl, segment_exp = _assess_segment_fit(
        decision.target_segment,
        candidate.excerpt,
        metadata,
    )
    independence_lvl, independence_exp = _assess_independence(
        candidate.source_type,
        candidate.source_name,
        candidate.independence_group,
        candidate.duplicate_count,
    )

    quality_dimensions: dict[str, str] = {
        "authority": authority_lvl,
        "recency": recency_lvl,
        "specificity": specificity_lvl,
        "segment_fit": segment_lvl,
        "independence": independence_lvl,
        "behavioral_proximity": (
            "high"
            if candidate.source_type == "internal_csv"
            else "medium"
            if candidate.source_type in {"github", "hn"}
            else "unknown"
        ),
    }
    quality_explanations: dict[str, str] = {
        "authority": authority_exp,
        "recency": recency_exp,
        "freshness": recency_exp,
        "specificity": specificity_exp,
        "segment_fit": segment_exp,
        "independence": independence_exp,
        "behavioral_proximity": (
            "Internal observed behavior or operational records are closer to behavior than intent."
            if candidate.source_type == "internal_csv"
            else "Community or public-source reports show expressed observations, not measured behavior."
            if candidate.source_type in {"github", "hn"}
            else "No direct behavioral outcome or usage observation is established."
        ),
    }

    limitations: list[str] = []
    if candidate.epistemic_status == "raw_candidate":
        limitations.append(
            "Pre-NLI candidate: semantic entailment/contradiction has not yet been verified by NLI or human review."
        )

    source_limitations = {
        "internal_csv": (
            "Internal CSV records (e.g., customer requests or tickets) express interest or "
            "past issues, not proof of willingness to pay or broad adoption."
        ),
        "official_docs": (
            "Official documentation establishes vendor capability claims, not independent "
            "proof of customer adoption, reliability, or quality."
        ),
        "hn": (
            "Hacker News discussions are anecdotal and self-selected; not representative of "
            "target market demand."
        ),
        "github": (
            "GitHub issues and discussions reflect a self-selected developer/reporter sample, "
            "not representative buyer demand."
        ),
        "research": (
            "Research source provides contextual or technical findings; verify applicability "
            "to your target buyer segment."
        ),
    }
    if candidate.source_type in source_limitations:
        limitations.append(source_limitations[candidate.source_type])

    if candidate.source_type == "internal_csv" and not metadata.get("segment"):
        limitations.append(
            "Internal CSV row lacks explicit customer segment metadata; segment fit cannot be verified."
        )

    if candidate.duplicate_count > 1:
        limitations.append(
            f"Syndicated or repeated material collapsed ({candidate.duplicate_count} occurrences in "
            f"'{candidate.independence_group}'); counted as a single claim."
        )

    if candidate.is_synthetic:
        limitations.append(
            "Synthetic demo fixture data for walkthrough/testing; not real customer or production evidence."
        )

    if candidate.published_at is None:
        limitations.append(
            "Publication or occurrence timestamp is missing; recency cannot be verified."
        )

    return quality_dimensions, quality_explanations, limitations


def _build_relation_reason(candidate: EvidenceCandidateRecord) -> str:
    """Build an honest pre-NLI retrieval rationale without fabricating entailment verdicts."""
    return (
        f"Retrieved under the {candidate.branch} research branch for hypothesis "
        f"{candidate.hypothesis_id} from {candidate.source_name}; semantic relation awaits "
        "NLI verification and human review."
    )


def _serialize_evidence_record(record: EvidenceRecord) -> EvidenceItem:
    """Convert an EvidenceRecord ORM instance into the typed EvidenceItem response."""
    review_events = [
        ReviewEventItem.model_validate(evt)
        for evt in (record.review_events or [])
    ]
    effective_relation: EvidenceRelation = (
        record.human_relation or record.relation_suggestion  # type: ignore[assignment]
    )
    verification = (
        NliVerification.model_validate(
            {
                **record.verification_json,
                "model_id": sanitize_public_model_text(record.verification_json.get("model_id"))
                or PUBLIC_AI_MODEL_LABEL,
                "relation_reason": sanitize_public_model_text(
                    record.verification_json.get("relation_reason")
                ),
            }
        )
        if record.verification_json
        else None
    )
    dedup_payload = dict(record.dedup_json or {})
    dedup = DedupMetadata.model_validate(
        {
            "duplicate_of_id": dedup_payload.get("duplicate_of_id"),
            "occurrence_count": dedup_payload.get(
                "occurrence_count",
                record.duplicate_count,
            ),
            "independence_group": dedup_payload.get(
                "independence_group",
                record.independence_group,
            ),
            "syndicated": dedup_payload.get(
                "syndicated",
                record.duplicate_count > 1,
            ),
        }
    )
    quality_explanations = dict(record.quality_explanations_json or {})
    quality_explanations.setdefault(
        "behavioral_proximity",
        "Behavioral proximity could not be established without outcome or usage evidence.",
    )
    quality_explanations.setdefault(
        "freshness",
        quality_explanations.get("recency", "Freshness could not be established."),
    )
    return EvidenceItem(
        evidence_id=record.evidence_id,
        decision_id=record.decision_id,
        investigation_id=record.investigation_id,
        run_id=record.run_id,
        candidate_id=record.candidate_id,
        hypothesis_id=record.hypothesis_id,
        source_id=record.source_id,
        source_type=record.source_type,
        source_name=record.source_name,
        canonical_url=record.canonical_url,
        captured_at=_ensure_utc(record.captured_at) or record.captured_at,
        published_at=_ensure_utc(record.published_at),
        excerpt=record.excerpt,
        locator=record.locator,
        branch=record.branch,  # type: ignore[arg-type]
        independence_group=record.independence_group,
        duplicate_count=record.duplicate_count,
        is_synthetic=record.is_synthetic,
        relation_suggestion=record.relation_suggestion,  # type: ignore[arg-type]
        relation_reason=record.relation_reason,
        epistemic_status=record.epistemic_status,
        quality_dimensions=QualityDimensions.model_validate(record.quality_dimensions_json),
        quality_explanations=quality_explanations,
        limitations=list(record.limitations_json or []),
        verification=verification,
        dedup=dedup,
        segment_caveat=(
            SegmentCaveat.model_validate(record.segment_caveat_json)
            if record.segment_caveat_json
            else None
        ),
        contradiction_group=(
            ContradictionGroup.model_validate(record.contradiction_group_json)
            if record.contradiction_group_json
            else None
        ),
        priority_assessment=(
            PriorityAssessment.model_validate(record.priority_assessment_json)
            if record.priority_assessment_json
            else None
        ),
        review_status=record.review_status,  # type: ignore[arg-type]
        human_relation=record.human_relation,  # type: ignore[arg-type]
        effective_relation=effective_relation,
        human_note=record.human_note,
        reviewed_by=record.reviewed_by,
        reviewed_at=_ensure_utc(record.reviewed_at),
        review_events=review_events,
        metadata=dict(record.metadata_json or {}),
    )


async def _load_decision_or_raise(db: AsyncSession, decision_id: str) -> DecisionRecord:
    result = await db.execute(
        select(DecisionRecord).where(DecisionRecord.decision_id == decision_id)
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise DecisionNotFoundError(decision_id)
    return record


async def _resolve_target_run(
    db: AsyncSession,
    decision_id: str,
    run_id: str | None,
) -> ResearchRunRecord | None:
    if run_id is not None:
        stmt = select(ResearchRunRecord).where(
            ResearchRunRecord.run_id == run_id,
            ResearchRunRecord.decision_id == decision_id,
        )
        run = (await db.execute(stmt)).scalar_one_or_none()
        if run is None:
            raise ResearchRunNotFoundError(run_id)
        return run

    stmt = (
        select(ResearchRunRecord)
        .where(ResearchRunRecord.decision_id == decision_id)
        .order_by(ResearchRunRecord.created_at.desc(), ResearchRunRecord.run_id.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def _load_investigation(
    db: AsyncSession,
    decision_id: str,
    investigation_id: str | None,
) -> InvestigationRecord | None:
    if investigation_id is not None:
        stmt = (
            select(InvestigationRecord)
            .where(InvestigationRecord.investigation_id == investigation_id)
            .options(selectinload(InvestigationRecord.hypotheses))
        )
        return (await db.execute(stmt)).scalar_one_or_none()

    stmt = (
        select(InvestigationRecord)
        .where(InvestigationRecord.decision_id == decision_id)
        .options(selectinload(InvestigationRecord.hypotheses))
        .order_by(
            InvestigationRecord.created_at.desc(),
            InvestigationRecord.investigation_id.desc(),
        )
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def _load_evidence_for_run(
    db: AsyncSession,
    *,
    decision_id: str,
    run_id: str | None,
) -> list[EvidenceRecord]:
    stmt = (
        select(EvidenceRecord)
        .where(EvidenceRecord.decision_id == decision_id)
        .options(selectinload(EvidenceRecord.review_events))
        .execution_options(populate_existing=True)
        .order_by(EvidenceRecord.created_at.asc(), EvidenceRecord.evidence_id.asc())
    )
    if run_id is not None:
        stmt = stmt.where(EvidenceRecord.run_id == run_id)
    return list((await db.execute(stmt)).scalars().all())


async def materialize_evidence_from_run(
    db: AsyncSession,
    *,
    decision: DecisionRecord,
    run: ResearchRunRecord,
) -> list[EvidenceRecord]:
    """
    Idempotently materialize persisted EvidenceCandidateRecords into EvidenceRecords.

    Never fabricates evidence when candidates are absent, and preserves any existing
    EvidenceRecord and human review state untouched.
    """
    cand_stmt = (
        select(EvidenceCandidateRecord)
        .where(EvidenceCandidateRecord.run_id == run.run_id)
        .order_by(
            EvidenceCandidateRecord.created_at.asc(),
            EvidenceCandidateRecord.candidate_id.asc(),
        )
    )
    candidates = list((await db.execute(cand_stmt)).scalars().all())
    if not candidates:
        return await _load_evidence_for_run(
            db,
            decision_id=decision.decision_id,
            run_id=run.run_id,
        )

    candidate_ids = [cand.candidate_id for cand in candidates]
    existing_stmt = select(EvidenceRecord.candidate_id).where(
        EvidenceRecord.candidate_id.in_(candidate_ids)
    )
    existing_candidate_ids = set((await db.execute(existing_stmt)).scalars().all())

    inserted_count = 0
    now = utcnow()
    for cand in candidates:
        if cand.candidate_id in existing_candidate_ids:
            continue
        q_dims, q_explanations, limitations = _assess_candidate_quality_and_limitations(
            cand,
            decision,
        )
        record = EvidenceRecord(
            evidence_id=generate_id("EV", 6),
            decision_id=decision.decision_id,
            investigation_id=run.investigation_id,
            run_id=run.run_id,
            candidate_id=cand.candidate_id,
            hypothesis_id=cand.hypothesis_id,
            source_id=cand.source_id,
            source_type=cand.source_type,
            source_name=cand.source_name,
            canonical_url=cand.canonical_url,
            captured_at=cand.captured_at,
            published_at=cand.published_at,
            excerpt=cand.excerpt,
            locator=cand.locator,
            branch=cand.branch,
            independence_group=cand.independence_group,
            duplicate_count=cand.duplicate_count,
            is_synthetic=cand.is_synthetic,
            relation_suggestion="unverified",
            relation_reason=_build_relation_reason(cand),
            epistemic_status=cand.epistemic_status,
            quality_dimensions_json=q_dims,
            quality_explanations_json=q_explanations,
            limitations_json=limitations,
            review_status="pending",
            human_relation=None,
            human_note=None,
            reviewed_by=None,
            reviewed_at=None,
            metadata_json=dict(cand.metadata_json or {}),
            created_at=now,
            updated_at=now,
        )
        db.add(record)
        inserted_count += 1

    if inserted_count > 0:
        db.add(
            WorkflowEventRecord(
                decision_id=decision.decision_id,
                stage="evidence_materialization",
                status="completed",
                detail=(
                    f"Materialized {inserted_count} evidence item(s) from research run "
                    f"{run.run_id} with pre-NLI quality dimensions and limitations."
                ),
                created_at=now,
            )
        )
        await db.commit()

    return await _load_evidence_for_run(
        db,
        decision_id=decision.decision_id,
        run_id=run.run_id,
    )


def _compute_summary(items: list[EvidenceItem]) -> EvidenceSummaryCounts:
    status_counts = Counter(item.review_status for item in items)
    branch_counts = Counter(item.branch for item in items)
    source_type_counts = dict(sorted(Counter(str(item.source_type) for item in items).items()))
    relation_counts = dict(sorted(Counter(item.effective_relation for item in items).items()))

    return EvidenceSummaryCounts(
        total_items=len(items),
        supporting_branch_count=branch_counts.get("supporting", 0),
        disconfirming_branch_count=branch_counts.get("disconfirming", 0),
        pending_count=status_counts.get("pending", 0),
        accepted_count=status_counts.get("accepted", 0),
        rejected_count=status_counts.get("rejected", 0),
        edited_count=status_counts.get("edited", 0),
        unresolved_count=status_counts.get("unresolved", 0),
        source_type_counts=source_type_counts,
        relation_counts=relation_counts,
    )


def _build_hypothesis_groups(
    hypotheses: list[HypothesisRecord],
    items: list[EvidenceItem],
) -> list[HypothesisEvidenceGroup]:
    by_hypothesis: dict[str, list[EvidenceItem]] = {}
    for item in items:
        by_hypothesis.setdefault(item.hypothesis_id, []).append(item)

    groups: list[HypothesisEvidenceGroup] = []
    for hyp in sorted(hypotheses, key=lambda h: h.position):
        group_items = by_hypothesis.get(hyp.hypothesis_id, [])
        branch_counts = Counter(i.branch for i in group_items)
        status_counts = Counter(i.review_status for i in group_items)
        groups.append(
            HypothesisEvidenceGroup(
                hypothesis_id=hyp.hypothesis_id,
                statement=hyp.statement,
                why_it_matters=hyp.why_it_matters,
                falsifier=hyp.falsifier,
                impact_if_false=hyp.impact_if_false,
                evidence_uncertainty=hyp.evidence_uncertainty,
                reversibility=hyp.reversibility,
                priority_assessment=PriorityAssessment(
                    impact_if_wrong=hyp.impact_if_false,  # type: ignore[arg-type]
                    evidence_sufficiency={
                        "low": "high",
                        "medium": "medium",
                        "high": "low",
                    }[hyp.evidence_uncertainty],  # type: ignore[arg-type]
                    ease_of_reversal={
                        "low": "high",
                        "medium": "medium",
                        "high": "low",
                    }[hyp.reversibility],  # type: ignore[arg-type]
                    reason=(
                        f"Impact if wrong is {hyp.impact_if_false}; evidence uncertainty is "
                        f"{hyp.evidence_uncertainty}; reversibility is {hyp.reversibility}. "
                        "Presented as separate ordinal axes, not a composite score."
                    ),
                ),
                supporting_count=branch_counts.get("supporting", 0),
                disconfirming_count=branch_counts.get("disconfirming", 0),
                accepted_count=status_counts.get("accepted", 0),
                rejected_count=status_counts.get("rejected", 0),
                edited_count=status_counts.get("edited", 0),
                unresolved_count=status_counts.get("unresolved", 0),
                pending_count=status_counts.get("pending", 0),
                items=group_items,
            )
        )
    return groups


async def sync_evidence_from_run_service(
    db: AsyncSession,
    decision_id: str,
    payload: SyncEvidenceRequest | None = None,
) -> EvidenceMatrixResponse:
    """Explicitly materialize candidates from the latest or specified research run."""
    decision = await _load_decision_or_raise(db, decision_id)
    target_run_id = payload.run_id if payload is not None else None
    run = await _resolve_target_run(db, decision_id, target_run_id)
    if run is not None:
        await materialize_evidence_from_run(db, decision=decision, run=run)
    return await get_decision_evidence_matrix(
        db,
        decision_id,
        run_id=run.run_id if run is not None else None,
    )


async def get_decision_evidence_matrix(
    db: AsyncSession,
    decision_id: str,
    *,
    hypothesis_id: str | None = None,
    source_type: str | None = None,
    review_status: ReviewStatus | None = None,
    branch: ResearchBranch | None = None,
    run_id: str | None = None,
) -> EvidenceMatrixResponse:
    """Return the hypothesis-grouped evidence matrix with transparent limitations and reviews."""
    decision = await _load_decision_or_raise(db, decision_id)
    run = await _resolve_target_run(db, decision_id, run_id)
    investigation = await _load_investigation(
        db,
        decision_id,
        run.investigation_id if run is not None else None,
    )

    if run is not None:
        records = await materialize_evidence_from_run(db, decision=decision, run=run)
    else:
        records = []

    all_items = [_serialize_evidence_record(rec) for rec in records]
    summary = _compute_summary(all_items)

    filtered_items = [
        item
        for item in all_items
        if (hypothesis_id is None or item.hypothesis_id == hypothesis_id)
        and (source_type is None or item.source_type == source_type)
        and (review_status is None or item.review_status == review_status)
        and (branch is None or item.branch == branch)
    ]

    hypotheses = list(investigation.hypotheses) if investigation is not None else []
    hypothesis_groups = _build_hypothesis_groups(hypotheses, filtered_items)

    evt_stmt = (
        select(WorkflowEventRecord)
        .where(WorkflowEventRecord.decision_id == decision_id)
        .order_by(WorkflowEventRecord.created_at.asc())
    )
    events = [
        WorkflowProgressEvent.model_validate(evt)
        for evt in (await db.execute(evt_stmt)).scalars().all()
    ]

    run_error = (
        ResearchRunError(code=run.error_code, message=run.error_message or "")
        if run is not None and run.error_code
        else None
    )
    adapter_statuses = (
        [AdapterStatusItem.model_validate(item) for item in (run.adapter_statuses_json or [])]
        if run is not None
        else []
    )

    return EvidenceMatrixResponse(
        decision_id=decision.decision_id,
        decision_title=decision.title,
        decision_status=decision.status,
        investigation_id=investigation.investigation_id if investigation is not None else None,
        run_id=run.run_id if run is not None else None,
        run_status=run.status if run is not None else None,
        run_error=run_error,
        adapter_statuses=adapter_statuses,
        scope_note=EVIDENCE_WORKSPACE_SCOPE_NOTE,
        summary=summary,
        hypothesis_groups=hypothesis_groups,
        items=filtered_items,
        events=events,
    )


async def review_evidence_service(
    db: AsyncSession,
    evidence_id: str,
    payload: ReviewEvidenceRequest,
) -> EvidenceItem:
    """Persist human evidence adjudication while preserving model suggestion and audit history."""
    stmt = (
        select(EvidenceRecord)
        .where(EvidenceRecord.evidence_id == evidence_id)
        .options(selectinload(EvidenceRecord.review_events))
    )
    record = (await db.execute(stmt)).scalar_one_or_none()
    if record is None:
        raise EvidenceNotFoundError(evidence_id)

    decision = await _load_decision_or_raise(db, record.decision_id)
    if decision.status != "confirmed":
        brief = _brief_from_record(decision)
        missing_fields = compute_missing_fields(brief)
        db.add(
            WorkflowEventRecord(
                decision_id=decision.decision_id,
                stage="human_evidence_review_gate",
                status="blocked",
                detail="Human evidence review blocked because Decision Brief is not confirmed.",
                created_at=utcnow(),
            )
        )
        await db.commit()
        raise BriefNotConfirmedError(
            decision_id=decision.decision_id,
            status=decision.status,  # type: ignore[arg-type]
            missing_fields=missing_fields,
        )

    previous_status = record.review_status
    now = utcnow()

    if payload.action == "accept":
        new_status: ReviewStatus = "accepted"
        new_human_relation = (
            payload.human_relation
            if payload.human_relation is not None
            else record.relation_suggestion
        )
    elif payload.action == "reject":
        new_status = "rejected"
        new_human_relation = None
    elif payload.action == "edit_relation":
        if payload.human_relation is None:
            raise ValueError("human_relation is required when action is 'edit_relation'.")
        new_status = "edited"
        new_human_relation = payload.human_relation
    elif payload.action == "mark_unresolved":
        new_status = "unresolved"
        new_human_relation = payload.human_relation
    else:  # pragma: no cover - defensive exhaustive check
        raise ValueError(f"Unsupported review action: {payload.action}")

    record.review_status = new_status
    record.human_relation = new_human_relation
    record.human_note = payload.note
    record.reviewed_by = payload.actor
    record.reviewed_at = now
    record.updated_at = now

    review_event = ReviewEventRecord(
        review_event_id=generate_id("REV", 8),
        evidence_id=record.evidence_id,
        decision_id=record.decision_id,
        original_relation_suggestion=record.relation_suggestion,
        previous_review_status=previous_status,
        new_review_status=new_status,
        action=payload.action,
        reviewed_relation=new_human_relation,
        note=payload.note,
        actor=payload.actor,
        created_at=now,
    )
    db.add(review_event)

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="human_evidence_review",
            status="completed",
            detail=(
                f"Human review '{payload.action}' recorded on {record.evidence_id} "
                f"(status={new_status}, suggestion_preserved={record.relation_suggestion})."
            ),
            created_at=now,
        )
    )
    await db.commit()

    refreshed = (
        await db.execute(
            select(EvidenceRecord)
            .where(EvidenceRecord.evidence_id == record.evidence_id)
            .options(selectinload(EvidenceRecord.review_events))
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    return _serialize_evidence_record(refreshed)
