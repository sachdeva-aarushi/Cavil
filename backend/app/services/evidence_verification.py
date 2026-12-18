from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.public_labels import (
    PUBLIC_AI_MODEL_LABEL,
    PUBLIC_EVIDENCE_UNAVAILABLE_REASON,
    sanitize_public_model_text,
)
from app.db.models import (
    EvidenceRecord,
    HypothesisRecord,
    WorkflowEventRecord,
    utcnow,
)
from app.services.nli_verifier import (
    NliLoader,
    _lazy_cross_encoder_loader,
    verify_nli_pair,
)


logger = logging.getLogger(__name__)


class VerificationLoadUnavailable(Exception):
    pass


def _unavailable_verification(
    model_id: str,
    revision: str | None,
    reason: str,
) -> dict[str, Any]:
    return {
        "status": "unavailable",
        "model_id": model_id,
        "revision": revision,
        "runtime_label_mapping": None,
        "raw_label": None,
        "suggested_relation": "unverified",
        "relation_reason": reason,
    }


def _priority_assessment(hypothesis: HypothesisRecord) -> dict[str, str]:
    def evidence_sufficiency(uncertainty: str) -> str:
        return {"low": "high", "medium": "medium", "high": "low"}[uncertainty]

    def ease_of_reversal(reversibility: str) -> str:
        return {"low": "high", "medium": "medium", "high": "low"}[reversibility]

    return {
        "impact_if_wrong": hypothesis.impact_if_false,
        "evidence_sufficiency": evidence_sufficiency(hypothesis.evidence_uncertainty),
        "ease_of_reversal": ease_of_reversal(hypothesis.reversibility),
        "reason": (
            f"Impact if wrong is {hypothesis.impact_if_false}; evidence uncertainty is "
            f"{hypothesis.evidence_uncertainty}; reversibility is {hypothesis.reversibility}. "
            "These ordinal axes are preserved separately and are not converted to a score."
        ),
    }


def _segment_caveat(record: EvidenceRecord, target_segment: str) -> dict[str, Any] | None:
    metadata = dict(record.metadata_json or {})
    segment = str(metadata.get("segment") or "").strip()
    if not segment or not target_segment:
        return None
    target = target_segment.lower()
    record_segment = segment.lower()
    if record_segment == target or record_segment in target or target in record_segment:
        return None
    return {
        "mismatched": True,
        "explanation": (
            f"Evidence segment '{segment}' differs from target segment '{target_segment}'. "
            "Its scope is qualifying context, not automatically support or contradiction."
        ),
    }


def _segment_scope(record: EvidenceRecord) -> str | None:
    """Return an explicit normalized evidence segment scope, or None when unknown."""
    segment = str((record.metadata_json or {}).get("segment") or "").strip().lower()
    return segment or None


def build_genuine_contradiction_pairs(
    records: list[EvidenceRecord],
) -> list[tuple[EvidenceRecord, EvidenceRecord, str]]:
    """Build pairwise genuine conflicts using only independent, matching-scope evidence."""
    pairs: list[tuple[EvidenceRecord, EvidenceRecord, str]] = []
    for index, left in enumerate(records):
        left_relation = left.human_relation or left.relation_suggestion
        if left_relation not in ("supports", "contradicts"):
            continue
        left_scope = _segment_scope(left)
        left_syndicated = left.duplicate_count > 1
        for right in records[index + 1 :]:
            right_relation = right.human_relation or right.relation_suggestion
            if right_relation not in ("supports", "contradicts"):
                continue
            if left_relation == right_relation:
                continue

            right_scope = _segment_scope(right)
            if left_scope is None or right_scope is None or left_scope != right_scope:
                continue
            if left_syndicated or right.duplicate_count > 1:
                continue
            if not left.independence_group or not right.independence_group:
                continue
            if left.independence_group == right.independence_group:
                continue

            explanation = (
                f"Direct opposite findings in matching segment scope '{left_scope}' come "
                f"from distinct independence groups '{left.independence_group}' and "
                f"'{right.independence_group}'."
            )
            pairs.append((left, right, explanation))
    return pairs


async def verify_evidence_from_run_service(
    db: AsyncSession,
    decision_id: str,
    payload: Any,
    *,
    loader: NliLoader | None = None,
) -> Any:
    """Materialize and locally verify evidence, preserving human review state."""
    from app.services.evidence_workspace import sync_evidence_from_run_service

    matrix = await sync_evidence_from_run_service(db, decision_id, payload)
    run_id = matrix.run_id
    if run_id is None:
        return matrix

    stmt = (
        select(EvidenceRecord)
        .where(
            EvidenceRecord.decision_id == decision_id,
            EvidenceRecord.run_id == run_id,
        )
        .options(selectinload(EvidenceRecord.review_events))
    )
    records = list((await db.execute(stmt)).scalars().all())
    if not records:
        return matrix

    model_id = settings.NLI_MODEL
    revision = settings.NLI_REVISION
    active_loader = loader or _lazy_cross_encoder_loader

    try:
        model = active_loader(model_id, revision)
    except Exception as exc:  # noqa: BLE001 - optional local model failures must degrade to unverified.
        logger.warning(
            "Evidence verification model '%s' is unavailable (%s): %s",
            model_id,
            type(exc).__name__,
            exc,
        )
        reason = PUBLIC_EVIDENCE_UNAVAILABLE_REASON
        for record in records:
            record.verification_json = _unavailable_verification(PUBLIC_AI_MODEL_LABEL, None, reason)
            record.epistemic_status = "nli_unavailable"
            record.updated_at = utcnow()
            if record.review_status == "pending":
                record.relation_suggestion = "unverified"
                record.relation_reason = reason
        await db.commit()
        return await sync_evidence_from_run_service(db, decision_id, payload)

    from app.db.models import DecisionRecord

    decision = (
        await db.execute(
            select(DecisionRecord).where(DecisionRecord.decision_id == decision_id)
        )
    ).scalar_one()

    hypothesis_stmt = select(HypothesisRecord).where(
        HypothesisRecord.decision_id == decision_id
    )
    hypotheses = {
        hypothesis.hypothesis_id: hypothesis
        for hypothesis in (await db.execute(hypothesis_stmt)).scalars().all()
    }

    for record in records:
        hypothesis = hypotheses.get(record.hypothesis_id)
        if hypothesis is None:
            continue

        result = verify_nli_pair(
            model,
            model_id,
            revision,
            hypothesis.statement,
            record.excerpt,
        )
        caveat = _segment_caveat(record, decision.target_segment)
        if caveat is not None and result["suggested_relation"] in (
            "supports",
            "contradicts",
            "neutral",
        ):
            result["suggested_relation"] = "qualifies"
            result["relation_reason"] = (
                f"{result['relation_reason']} Segment/context scope makes this evidence qualifying."
            )

        result["model_id"] = PUBLIC_AI_MODEL_LABEL
        result["revision"] = None
        if result.get("relation_reason"):
            result["relation_reason"] = sanitize_public_model_text(result["relation_reason"])
        record.verification_json = result
        record.segment_caveat_json = caveat
        record.dedup_json = {
            "duplicate_of_id": None,
            "occurrence_count": record.duplicate_count,
            "independence_group": record.independence_group,
            "syndicated": record.duplicate_count > 1,
        }
        record.priority_assessment_json = _priority_assessment(hypothesis)

        status = result["status"]
        record.epistemic_status = (
            "nli_verified"
            if status == "verified"
            else "nli_ambiguous"
            if status == "ambiguous"
            else "nli_failed"
        )
        if record.review_status == "pending":
            record.relation_suggestion = result["suggested_relation"] or "unverified"
            record.relation_reason = result["relation_reason"] or "NLI verification result."
        record.updated_at = utcnow()

    # Clear stale groups before rebuilding pairwise genuine conflicts.
    for record in records:
        record.contradiction_group_json = None

    by_hypothesis: dict[str, list[EvidenceRecord]] = {}
    for record in records:
        by_hypothesis.setdefault(record.hypothesis_id, []).append(record)
    for hypothesis_id, items in by_hypothesis.items():
        for pair_index, (left, right, explanation) in enumerate(
            build_genuine_contradiction_pairs(items),
            start=1,
        ):
            group_id = f"CG-{hypothesis_id}-{pair_index}"
            for item in (left, right):
                item.contradiction_group_json = {
                    "group_id": group_id,
                    "is_genuine": True,
                    "explanation": explanation,
                }

    db.add(
        WorkflowEventRecord(
            decision_id=decision_id,
            stage="S5_claim_verifier",
            status="completed",
            detail=f"Completed local NLI verification attempt for {len(records)} evidence item(s).",
            created_at=utcnow(),
        )
    )
    await db.commit()
    return await sync_evidence_from_run_service(db, decision_id, payload)
