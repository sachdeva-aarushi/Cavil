from __future__ import annotations

import asyncio
import hashlib
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.public_labels import PUBLIC_AI_MODEL_LABEL, sanitize_public_model_text
from app.db.models import (
    DecisionRecord,
    EvidenceCandidateRecord,
    InvestigationRecord,
    ResearchQueryPlanRecord,
    ResearchRunRecord,
    WorkflowEventRecord,
    generate_id,
    utcnow,
)
from app.schemas.investigation import NormalizedBrief, WorkflowProgressEvent
from app.schemas.research import (
    RESEARCH_SCOPE_NOTE,
    AdapterName,
    AdapterStatusItem,
    EvidenceCandidateItem,
    ResearchBudget,
    ResearchQueryPlanItem,
    ResearchRunError,
    ResearchRunListResponse,
    ResearchRunRequest,
    ResearchRunResponse,
    ResearchRunStatus,
    ResearchUsage,
)
from app.services.brief_intake import BriefNotConfirmedError
from app.services.decision_interpreter import (
    InvestigationNotFoundError,
    OllamaChatFn,
    normalize_confirmed_brief,
)
from app.services.research.adapters import (
    AdapterError,
    HttpGetFn,
    RawCandidate,
    build_domain_context_tokens,
    classify_evidence_role,
    passes_relevance_gate,
    retrieve_github_candidates,
    retrieve_hn_candidates,
    retrieve_ingested_url_candidates,
    retrieve_internal_csv_candidates,
)
from app.services.research.planner import plan_research_queries

CONCURRENCY_LIMIT = 4
_SOURCE_TYPE_PRIORITY: dict[str, int] = {
    "official_docs": 3,
    "research": 3,
    "internal_csv": 2,
    "github": 1,
    "hn": 0,
}


class ResearchRunNotFoundError(Exception):
    """Raised when a research run ID does not exist."""

    def __init__(self, run_id: str) -> None:
        super().__init__(f"Research run '{run_id}' was not found.")
        self.run_id = run_id


def _normalize_excerpt_hash(excerpt: str) -> str:
    normalized = re.sub(r"\s+", " ", excerpt.strip().lower())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _deduplicate_and_cap_candidates(
    raw_candidates: list[RawCandidate],
    max_sources_per_hypothesis: int,
) -> tuple[list[tuple[RawCandidate, str, int]], int]:
    """Deduplicate by (canonical_url, content_hash) and normalized excerpt hash, then cap per hypothesis."""
    kept: list[dict[str, Any]] = []
    by_url_hash: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    by_excerpt_hash: dict[tuple[str, str, str], dict[str, Any]] = {}
    duplicates_collapsed = 0

    for cand in raw_candidates:
        content_hash = _normalize_excerpt_hash(cand.excerpt)
        excerpt_key = (cand.hypothesis_id, cand.branch, content_hash)
        url_key = (
            (cand.hypothesis_id, cand.branch, cand.canonical_url, content_hash)
            if cand.canonical_url
            else None
        )

        existing = by_url_hash.get(url_key) if url_key is not None else None
        if existing is None:
            existing = by_excerpt_hash.get(excerpt_key)

        if existing is not None:
            existing["duplicate_count"] += 1
            duplicates_collapsed += 1
            existing["candidate"].bm25_score = max(existing["candidate"].bm25_score, cand.bm25_score)
            continue

        entry = {
            "candidate": cand,
            "content_hash": content_hash,
            "duplicate_count": 1,
        }
        kept.append(entry)
        by_excerpt_hash[excerpt_key] = entry
        if url_key is not None:
            by_url_hash[url_key] = entry

    # Cap per hypothesis while preserving highest-scoring candidates
    grouped: dict[str, list[dict[str, Any]]] = {}
    for entry in kept:
        hyp_id = entry["candidate"].hypothesis_id
        grouped.setdefault(hyp_id, []).append(entry)

    final_entries: list[tuple[RawCandidate, str, int]] = []
    for hyp_id in sorted(grouped.keys()):
        entries = grouped[hyp_id]
        entries.sort(
            key=lambda e: (
                _SOURCE_TYPE_PRIORITY.get(e["candidate"].source_type, 0),
                e["candidate"].bm25_score,
            ),
            reverse=True,
        )
        selected: list[dict[str, Any]] = []
        seen_source_types: set[str] = set()
        seen_groups: set[tuple[str, str]] = set()
        after_type_pass: list[dict[str, Any]] = []
        for entry in entries:
            stype = entry["candidate"].source_type
            group_key = (stype, entry["candidate"].independence_group)
            if (
                stype not in seen_source_types
                and group_key not in seen_groups
                and len(selected) < max_sources_per_hypothesis
            ):
                seen_source_types.add(stype)
                seen_groups.add(group_key)
                selected.append(entry)
            else:
                after_type_pass.append(entry)

        after_group_pass: list[dict[str, Any]] = []
        for entry in after_type_pass:
            group_key = (entry["candidate"].source_type, entry["candidate"].independence_group)
            if group_key not in seen_groups and len(selected) < max_sources_per_hypothesis:
                seen_groups.add(group_key)
                selected.append(entry)
            else:
                after_group_pass.append(entry)

        for entry in after_group_pass:
            if len(selected) >= max_sources_per_hypothesis:
                break
            selected.append(entry)
        selected.sort(
            key=lambda e: (
                _SOURCE_TYPE_PRIORITY.get(e["candidate"].source_type, 0),
                e["candidate"].bm25_score,
            ),
            reverse=True,
        )
        for entry in selected:
            final_entries.append(
                (entry["candidate"], entry["content_hash"], entry["duplicate_count"])
            )

    return final_entries, duplicates_collapsed


def _to_research_run_response(
    run: ResearchRunRecord,
    events: list[WorkflowEventRecord],
) -> ResearchRunResponse:
    budget = ResearchBudget.model_validate(run.budget_json)
    usage = ResearchUsage.model_validate(run.usage_json)
    adapter_statuses = [
        AdapterStatusItem.model_validate(item)
        for item in (run.adapter_statuses_json or [])
    ]
    query_plans = [
        ResearchQueryPlanItem(
            plan_id=plan.plan_id,
            hypothesis_id=plan.hypothesis_id,
            branch=plan.branch,  # type: ignore[arg-type]
            query_text=plan.query_text,
            target_adapters=list(plan.target_adapters_json or []),  # type: ignore[arg-type]
            rationale=plan.rationale,
        )
        for plan in run.query_plans
    ]
    evidence_candidates = [
        EvidenceCandidateItem(
            candidate_id=cand.candidate_id,
            hypothesis_id=cand.hypothesis_id,
            plan_id=cand.plan_id,
            branch=cand.branch,  # type: ignore[arg-type]
            source_id=cand.source_id,
            source_type=cand.source_type,  # type: ignore[arg-type]
            source_name=cand.source_name,
            canonical_url=cand.canonical_url,
            locator=cand.locator,
            excerpt=cand.excerpt,
            content_hash=cand.content_hash,
            independence_group=cand.independence_group,
            duplicate_count=cand.duplicate_count,
            bm25_score=cand.bm25_score,
            is_synthetic=cand.is_synthetic,
            published_at=cand.published_at,
            captured_at=cand.captured_at,
            metadata=dict(cand.metadata_json or {}),
            epistemic_status=cand.epistemic_status,
        )
        for cand in run.evidence_candidates
    ]
    error_obj = (
        ResearchRunError(
            code=run.error_code,
            message=sanitize_public_model_text(run.error_message) or "",
        )
        if run.error_code and run.error_message
        else None
    )
    event_items = []
    for evt in events:
        event_item = WorkflowProgressEvent.model_validate(evt)
        event_item.detail = sanitize_public_model_text(event_item.detail) or ""
        event_items.append(event_item)

    return ResearchRunResponse(
        run_id=run.run_id,
        investigation_id=run.investigation_id,
        decision_id=run.decision_id,
        status=run.status,  # type: ignore[arg-type]
        current_stage=run.current_stage,
        planner_model_used=sanitize_public_model_text(run.planner_model_used) or PUBLIC_AI_MODEL_LABEL,
        planner_is_fallback=run.planner_is_fallback,
        planner_fallback_reason=sanitize_public_model_text(run.planner_fallback_reason),
        scope_note=RESEARCH_SCOPE_NOTE,
        budget=budget,
        usage=usage,
        adapter_statuses=adapter_statuses,
        query_plans=query_plans,
        evidence_candidates=evidence_candidates,
        events=event_items,
        error=error_obj,
        created_at=run.created_at,
        updated_at=run.updated_at,
        completed_at=run.completed_at,
    )


async def _load_investigation_with_hypotheses(
    db: AsyncSession,
    investigation_id: str,
) -> InvestigationRecord:
    stmt = (
        select(InvestigationRecord)
        .options(selectinload(InvestigationRecord.hypotheses))
        .where(InvestigationRecord.investigation_id == investigation_id)
        .execution_options(populate_existing=True)
    )
    record = (await db.execute(stmt)).scalar_one_or_none()
    if record is None:
        raise InvestigationNotFoundError(investigation_id)
    return record


async def _load_decision_events(
    db: AsyncSession,
    decision_id: str,
) -> list[WorkflowEventRecord]:
    stmt = (
        select(WorkflowEventRecord)
        .where(WorkflowEventRecord.decision_id == decision_id)
        .order_by(WorkflowEventRecord.created_at.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def run_research_service(
    db: AsyncSession,
    investigation_id: str,
    request: ResearchRunRequest,
    *,
    ollama_client: OllamaChatFn | None = None,
    github_http_get: HttpGetFn | None = None,
    hn_http_get: HttpGetFn | None = None,
) -> ResearchRunResponse:
    """Execute S2 research planning, S3 bounded retrieval, and S4 normalization."""
    investigation = await _load_investigation_with_hypotheses(db, investigation_id)
    decision = (
        await db.execute(
            select(DecisionRecord).where(DecisionRecord.decision_id == investigation.decision_id)
        )
    ).scalar_one()

    if decision.status != "confirmed":
        db.add(
            WorkflowEventRecord(
                decision_id=decision.decision_id,
                stage="research_gate",
                status="blocked",
                detail="Autonomous research blocked because Decision Brief is not confirmed.",
                created_at=utcnow(),
            )
        )
        await db.commit()
        raise BriefNotConfirmedError(
            decision.decision_id,
            decision.status,  # type: ignore[arg-type]
            missing_fields=[],
        )

    max_sources_per_hyp = (
        min(request.max_sources_per_hypothesis, settings.MAX_SOURCES_PER_HYPOTHESIS)
        if request.max_sources_per_hypothesis is not None
        else settings.MAX_SOURCES_PER_HYPOTHESIS
    )
    budget = ResearchBudget(
        max_hypotheses=settings.MAX_HYPOTHESES,
        max_sources_per_hypothesis=max_sources_per_hyp,
        max_total_fetched_pages=settings.MAX_TOTAL_FETCHED_PAGES,
        request_timeout_seconds=settings.REQUEST_TIMEOUT_SECONDS,
    )

    enabled_adapters: list[AdapterName] = ["internal_csv", "ingested_url"]
    if request.include_github:
        enabled_adapters.append("github")
    if request.include_hn:
        enabled_adapters.append("hn")

    hypotheses = sorted(investigation.hypotheses, key=lambda h: h.position)[: budget.max_hypotheses]
    brief = (
        NormalizedBrief.model_validate(investigation.normalized_brief_json)
        if investigation.normalized_brief_json
        else normalize_confirmed_brief(decision)
    )

    now = utcnow()
    run = ResearchRunRecord(
        run_id=generate_id("RUN", 6),
        investigation_id=investigation.investigation_id,
        decision_id=decision.decision_id,
        status="running",
        current_stage="S2_research_planner",
        budget_json=budget.model_dump(),
        usage_json=ResearchUsage().model_dump(),
        adapter_statuses_json=[],
        created_at=now,
        updated_at=now,
    )
    db.add(run)
    await db.flush()

    # Stage S2: Research Planner
    plan_items, planner_model, planner_is_fallback, planner_fallback_reason = (
        await plan_research_queries(
            brief=brief,
            hypotheses=hypotheses,
            enabled_adapters=enabled_adapters,
            ollama_client=ollama_client,
        )
    )
    run.planner_model_used = planner_model
    run.planner_is_fallback = planner_is_fallback
    run.planner_fallback_reason = planner_fallback_reason

    persisted_plans: list[ResearchQueryPlanRecord] = []
    for item in plan_items:
        plan_rec = ResearchQueryPlanRecord(
            plan_id=generate_id("PLN", 6),
            run_id=run.run_id,
            investigation_id=investigation.investigation_id,
            decision_id=decision.decision_id,
            hypothesis_id=item.hypothesis_id,
            branch=item.branch,
            query_text=item.query_text,
            target_adapters_json=list(item.target_adapters),
            rationale=item.rationale,
            created_at=utcnow(),
        )
        db.add(plan_rec)
        persisted_plans.append(plan_rec)
    await db.flush()

    db.add(
        WorkflowEventRecord(
            decision_id=decision.decision_id,
            stage="S2_research_planner",
            status="fallback" if planner_is_fallback else "completed",
            detail=(
                f"Planned {len(persisted_plans)} supporting/disconfirming queries "
                f"across {len(hypotheses)} hypotheses using {planner_model}."
            ),
            created_at=utcnow(),
        )
    )

    # Stage S3: Bounded Parallel Retrieval
    domain_tokens_by_hyp: dict[str, set[str]] = {
        hyp.hypothesis_id: build_domain_context_tokens(
            title=brief.title,
            proposed_decision=brief.proposed_decision,
            company_context=brief.company_context,
            target_segment=brief.target_segment,
            statement=hyp.statement,
            falsifier=hyp.falsifier,
        )
        for hyp in hypotheses
    }
    run.current_stage = "S3_parallel_retrieval"
    semaphore = asyncio.Semaphore(CONCURRENCY_LIMIT)
    db_lock = asyncio.Lock()
    budget_lock = asyncio.Lock()
    pages_fetched = 0

    adapter_success_counts: dict[AdapterName, int] = {a: 0 for a in enabled_adapters}
    adapter_candidate_counts: dict[AdapterName, int] = {a: 0 for a in enabled_adapters}
    adapter_errors: dict[AdapterName, tuple[str, str]] = {}

    async def _run_plan_adapter(
        plan_rec: ResearchQueryPlanRecord,
        adapter: AdapterName,
    ) -> list[RawCandidate]:
        nonlocal pages_fetched
        async with semaphore:
            if adapter in {"github", "hn"}:
                async with budget_lock:
                    if pages_fetched >= budget.max_total_fetched_pages:
                        return []
                    pages_fetched += 1

            try:
                if adapter == "internal_csv":
                    async with db_lock:
                        results = await retrieve_internal_csv_candidates(
                            db,
                            decision_id=decision.decision_id,
                            query_text=plan_rec.query_text,
                            hypothesis_id=plan_rec.hypothesis_id,
                            plan_id=plan_rec.plan_id,
                            branch=plan_rec.branch,  # type: ignore[arg-type]
                            limit=budget.max_sources_per_hypothesis,
                        )
                elif adapter == "ingested_url":
                    async with db_lock:
                        results = await retrieve_ingested_url_candidates(
                            db,
                            decision_id=decision.decision_id,
                            query_text=plan_rec.query_text,
                            hypothesis_id=plan_rec.hypothesis_id,
                            plan_id=plan_rec.plan_id,
                            branch=plan_rec.branch,  # type: ignore[arg-type]
                            limit=budget.max_sources_per_hypothesis,
                        )
                elif adapter == "github":
                    results = await retrieve_github_candidates(
                        query_text=plan_rec.query_text,
                        hypothesis_id=plan_rec.hypothesis_id,
                        plan_id=plan_rec.plan_id,
                        branch=plan_rec.branch,  # type: ignore[arg-type]
                        limit=budget.max_sources_per_hypothesis,
                        timeout_seconds=float(budget.request_timeout_seconds),
                        http_get=github_http_get,
                        domain_tokens=domain_tokens_by_hyp.get(plan_rec.hypothesis_id),
                    )
                else:
                    results = await retrieve_hn_candidates(
                        query_text=plan_rec.query_text,
                        hypothesis_id=plan_rec.hypothesis_id,
                        plan_id=plan_rec.plan_id,
                        branch=plan_rec.branch,  # type: ignore[arg-type]
                        limit=budget.max_sources_per_hypothesis,
                        timeout_seconds=float(budget.request_timeout_seconds),
                        http_get=hn_http_get,
                        domain_tokens=domain_tokens_by_hyp.get(plan_rec.hypothesis_id),
                    )
            except AdapterError as exc:
                adapter_errors[adapter] = (exc.code, exc.message)
                return []
            except Exception as exc:  # noqa: BLE001 - all adapter errors must surface as partial results.
                adapter_errors[adapter] = (type(exc).__name__, str(exc))
                return []

            adapter_success_counts[adapter] += 1
            adapter_candidate_counts[adapter] += len(results)
            return results

    tasks = [
        _run_plan_adapter(plan_rec, adapter)  # type: ignore[arg-type]
        for plan_rec in persisted_plans
        for adapter in (plan_rec.target_adapters_json or [])
        if adapter in enabled_adapters
    ]
    task_results = await asyncio.gather(*tasks)
    raw_candidates = [cand for batch in task_results for cand in batch]

    adapter_statuses: list[AdapterStatusItem] = []
    for adapter in enabled_adapters:
        err = adapter_errors.get(adapter)
        succ = adapter_success_counts.get(adapter, 0)
        count = adapter_candidate_counts.get(adapter, 0)
        if err and succ == 0:
            adapter_statuses.append(
                AdapterStatusItem(
                    adapter=adapter,
                    status="failed",
                    candidates_found=count,
                    error_code=err[0],
                    error_message=err[1],
                )
            )
        elif err and succ > 0:
            adapter_statuses.append(
                AdapterStatusItem(
                    adapter=adapter,
                    status="partial",
                    candidates_found=count,
                    error_code=err[0],
                    error_message=err[1],
                )
            )
        else:
            adapter_statuses.append(
                AdapterStatusItem(
                    adapter=adapter,
                    status="succeeded",
                    candidates_found=count,
                )
            )

    if not request.include_github:
        adapter_statuses.append(
            AdapterStatusItem(adapter="github", status="skipped", candidates_found=0)
        )
    if not request.include_hn:
        adapter_statuses.append(
            AdapterStatusItem(adapter="hn", status="skipped", candidates_found=0)
        )

    any_failed = any(s.status in {"failed", "partial"} for s in adapter_statuses)
    any_succeeded = any(s.status in {"succeeded", "partial"} for s in adapter_statuses)

    db.add(
        WorkflowEventRecord(
            decision_id=decision.decision_id,
            stage="S3_parallel_retrieval",
            status="partial" if any_failed and any_succeeded else ("failed" if any_failed else "completed"),
            detail=(
                f"Retrieved {len(raw_candidates)} raw candidates across "
                f"{len(enabled_adapters)} enabled adapters ({pages_fetched} external pages fetched)."
            ),
            created_at=utcnow(),
        )
    )

    # Stage S4: Evidence Normalizer & Deduplication (with relevance gate enforcement)
    run.current_stage = "S4_evidence_normalizer"
    gated_candidates = [
        cand
        for cand in raw_candidates
        if cand.source_type not in {"github", "hn"}
        or passes_relevance_gate(
            cand.excerpt,
            domain_tokens_by_hyp.get(cand.hypothesis_id, set()),
            cand.bm25_score,
            source_type=cand.source_type,
        )
    ]
    kept_entries, duplicates_collapsed = _deduplicate_and_cap_candidates(
        gated_candidates,
        budget.max_sources_per_hypothesis,
    )

    for cand, content_hash, dup_count in kept_entries:
        metadata_payload = dict(cand.metadata or {})
        metadata_payload.setdefault(
            "evidence_role",
            classify_evidence_role(cand.source_type, cand.branch, cand.excerpt),
        )
        db.add(
            EvidenceCandidateRecord(
                candidate_id=generate_id("EVC", 6),
                run_id=run.run_id,
                investigation_id=investigation.investigation_id,
                decision_id=decision.decision_id,
                hypothesis_id=cand.hypothesis_id,
                plan_id=cand.plan_id,
                branch=cand.branch,
                source_id=cand.source_id,
                source_type=cand.source_type,
                source_name=cand.source_name,
                canonical_url=cand.canonical_url,
                locator=cand.locator,
                excerpt=cand.excerpt,
                content_hash=content_hash,
                independence_group=cand.independence_group,
                duplicate_count=dup_count,
                bm25_score=cand.bm25_score,
                is_synthetic=cand.is_synthetic,
                published_at=cand.published_at,
                captured_at=cand.captured_at,
                metadata_json=metadata_payload,
                epistemic_status="raw_candidate",
                created_at=utcnow(),
            )
        )

    usage = ResearchUsage(
        hypotheses_planned=len(hypotheses),
        queries_planned=len(persisted_plans),
        pages_fetched=pages_fetched,
        candidates_retrieved=len(raw_candidates),
        candidates_kept=len(kept_entries),
        duplicates_collapsed=duplicates_collapsed,
    )

    db.add(
        WorkflowEventRecord(
            decision_id=decision.decision_id,
            stage="S4_evidence_normalizer",
            status="completed",
            detail=(
                f"Normalized and persisted {len(kept_entries)} evidence candidates "
                f"({duplicates_collapsed} duplicates collapsed)."
            ),
            created_at=utcnow(),
        )
    )

    final_status: ResearchRunStatus
    if any_failed and not any_succeeded and len(kept_entries) == 0:
        final_status = "failed"
        run.error_code = "ALL_ADAPTERS_FAILED"
        run.error_message = "All enabled retrieval adapters failed without returning candidates."
    elif any_failed:
        final_status = "partial"
    else:
        final_status = "completed"

    completed_ts = utcnow()
    run.status = final_status
    run.usage_json = usage.model_dump()
    run.adapter_statuses_json = [item.model_dump() for item in adapter_statuses]
    run.updated_at = completed_ts
    run.completed_at = completed_ts

    await db.commit()
    return await get_research_run_service(db, run.run_id)


async def get_research_run_service(
    db: AsyncSession,
    run_id: str,
) -> ResearchRunResponse:
    """Retrieve a persisted research run with query plans, candidates, and events."""
    stmt = (
        select(ResearchRunRecord)
        .options(
            selectinload(ResearchRunRecord.query_plans),
            selectinload(ResearchRunRecord.evidence_candidates),
        )
        .where(ResearchRunRecord.run_id == run_id)
        .execution_options(populate_existing=True)
    )
    run = (await db.execute(stmt)).scalar_one_or_none()
    if run is None:
        raise ResearchRunNotFoundError(run_id)

    events = await _load_decision_events(db, run.decision_id)
    return _to_research_run_response(run, events)


async def list_research_runs_service(
    db: AsyncSession,
    investigation_id: str,
) -> ResearchRunListResponse:
    """List persisted research runs for an investigation."""
    investigation = await _load_investigation_with_hypotheses(db, investigation_id)
    stmt = (
        select(ResearchRunRecord)
        .options(
            selectinload(ResearchRunRecord.query_plans),
            selectinload(ResearchRunRecord.evidence_candidates),
        )
        .where(ResearchRunRecord.investigation_id == investigation.investigation_id)
        .order_by(ResearchRunRecord.created_at.desc())
        .execution_options(populate_existing=True)
    )
    runs = list((await db.execute(stmt)).scalars().all())
    events = await _load_decision_events(db, investigation.decision_id)
    return ResearchRunListResponse(
        items=[_to_research_run_response(run, events) for run in runs]
    )
