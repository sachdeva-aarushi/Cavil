from __future__ import annotations

import json
import re
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import app.services.decision_interpreter as interpreter_mod
import pytest
import pytest_asyncio
from app.core.config import settings
from app.db.models import (
    DecisionRecord,
    SourcePassageRecord,
    SourceRecord,
    SourceRowRecord,
)
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from app.schemas.investigation import NormalizedBrief
from app.schemas.research import ResearchRunRequest
from app.services.decision_interpreter import (
    build_deterministic_fallback_hypotheses,
    detect_material_gaps,
)
from app.services.research import run_research_service
from app.services.research.planner import build_deterministic_fallback_query_plans
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    """Provide an isolated SQLite database per test."""
    db_file = tmp_path / "test_branchwise.db"
    engine = build_async_engine(f"sqlite+aiosqlite:///{db_file}")
    await init_db(engine)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    try:
        yield session_factory
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def client(
    test_session_factory: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[AsyncClient, None]:
    """Return an AsyncClient wired to the FastAPI app with isolated test DB."""
    application = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with test_session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = _override_get_db
    transport = ASGITransport(app=application)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client


def _branchwise_brief_payload() -> dict[str, Any]:
    return {
        "title": "Branchwise Automated PR Branch-Policy & Merge-Conflict Remediation",
        "brief": {
            "company_context": "Branchwise builds developer workflow automation for multi-repo engineering orgs.",
            "proposed_decision": "Launch automated PR branch-policy enforcement and merge-conflict remediation.",
            "target_segment": "Mid-market platform engineering teams using GitHub",
            "desired_outcome": "Reduce manual PR merge-conflict rework and stale branch backlogs",
            "constraints": "Must require developer review before force-pushing conflict resolutions",
            "known_evidence": "Support tickets citing stale PR branches and recurring rebase conflicts",
            "decision_type": "feature_rollout",
        },
    }


def _qualitative_branchwise_hypotheses() -> dict[str, Any]:
    return {
        "hypotheses": [
            {
                "statement": "Platform engineering teams lose significant review cycles to recurring PR merge conflicts and stale branches.",
                "why_it_matters": "If merge-conflict toil is infrequent, automated remediation will see low adoption.",
                "supporting_evidence_needed": [
                    "Support tickets citing recurring PR rebase conflicts and stale branches",
                    "Developer workflow logs showing manual conflict resolution delays",
                ],
                "disconfirming_evidence_needed": [
                    "Engineering telemetry showing merge conflicts are rare or resolved quickly",
                ],
                "falsifier": "Internal tickets and workflow logs show platform teams rarely encounter recurring PR merge conflicts.",
                "rationale": "Validates problem frequency before building remediation automation.",
                "uncertainty": "Ticket volume may come from a narrow set of monorepo customers.",
                "risk_assessment": {
                    "impact_if_false": "high",
                    "evidence_uncertainty": "medium",
                    "reversibility": "medium",
                },
            },
            {
                "statement": "Automated branch-policy remediation reduces PR rework without introducing unsafe code merges.",
                "why_it_matters": "Unsafe auto-resolutions erode developer trust and get disabled.",
                "supporting_evidence_needed": [
                    "Technical benchmarks or pilot evidence of safe automated conflict resolution",
                ],
                "disconfirming_evidence_needed": [
                    "Reports of broken builds or false-positive policy blocks from automated PR bots",
                ],
                "falsifier": "Automated conflict resolutions introduce build regressions or require manual reverts.",
                "rationale": "Tests mechanism efficacy and safety under developer review constraints.",
                "uncertainty": "Semantic conflicts across concurrent PRs may not be safely auto-resolvable.",
                "risk_assessment": {
                    "impact_if_false": "high",
                    "evidence_uncertainty": "high",
                    "reversibility": "medium",
                },
            },
            {
                "statement": "Existing GitHub merge queues and native branch protection do not adequately solve multi-repo conflict remediation.",
                "why_it_matters": "Native GitHub parity would eliminate willingness to pay for Branchwise.",
                "supporting_evidence_needed": [
                    "Competitor documentation gaps around automated conflict remediation",
                ],
                "disconfirming_evidence_needed": [
                    "Official GitHub docs confirming native automated conflict resolution and branch-policy enforcement",
                ],
                "falsifier": "Native GitHub merge queues and branch protection already resolve these workflows with high satisfaction.",
                "rationale": "Evaluates competitive differentiation against incumbent platform tools.",
                "uncertainty": "Recent GitHub merge-queue updates may have closed the gap.",
                "risk_assessment": {
                    "impact_if_false": "medium",
                    "evidence_uncertainty": "medium",
                    "reversibility": "low",
                },
            },
        ]
    }


@pytest.mark.asyncio
async def test_branchwise_hypothesis_policy_rejects_invented_thresholds_and_retries(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Invented percentages/day counts trigger controlled repair retry; fallback emits zero invented numbers."""
    create_resp = await client.post("/api/decisions", json=_branchwise_brief_payload())
    assert create_resp.status_code == 201
    decision_id = create_resp.json()["decision_id"]
    confirm_resp = await client.post(f"/api/decisions/{decision_id}/confirm")
    assert confirm_resp.status_code == 200

    calls: list[dict[str, Any]] = []

    async def _mock_invented_then_clean(payload: dict[str, Any]) -> str:
        calls.append(payload)
        if len(calls) == 1:
            bad = _qualitative_branchwise_hypotheses()
            bad["hypotheses"][0]["falsifier"] = "Fewer than 42% of platform teams adopt remediation within 30 days."
            return json.dumps(bad)
        return json.dumps(_qualitative_branchwise_hypotheses())

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_invented_then_clean)
    resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert resp.status_code == 201
    data = resp.json()

    assert len(calls) == 2
    assert "42%" in calls[1]["messages"][-1]["content"] or "invented" in calls[1]["messages"][-1]["content"].lower()
    assert data["is_fallback"] is False
    assert data["model_used"] == settings.OLLAMA_CHAT_MODEL
    assert len(data["hypotheses"]) == 3

    # Verify deterministic fallback emits zero invented percentages or numerical thresholds
    norm_brief = NormalizedBrief.model_validate(data["normalized_brief"])
    gaps = detect_material_gaps(norm_brief)
    fallback_hyps = build_deterministic_fallback_hypotheses(norm_brief, gaps)
    for hyp in fallback_hyps:
        all_text = " ".join(
            [
                hyp.statement,
                hyp.why_it_matters,
                hyp.falsifier,
                hyp.rationale,
                hyp.uncertainty,
                *hyp.supporting_evidence_needed,
                *hyp.disconfirming_evidence_needed,
            ]
        )
        assert not re.search(r"\d+\s*(?:%|percent)\b", all_text, re.IGNORECASE)
        assert not re.search(r"\b\d+\s*(?:days?|weeks?|months?|x)\b", all_text, re.IGNORECASE)


@pytest.mark.asyncio
async def test_branchwise_research_planner_strips_numbers_and_builds_semantic_queries(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Planner forbids numerical thresholds and generates semantic mechanism/alternative/failure queries."""
    async def _mock_interp(_payload: dict[str, Any]) -> str:
        return json.dumps(_qualitative_branchwise_hypotheses())

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp)
    create_resp = await client.post("/api/decisions", json=_branchwise_brief_payload())
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")
    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    inv_data = inv_resp.json()
    investigation_id = inv_data["investigation_id"]

    # 1. LLM planner output with stray numbers gets stripped cleanly
    async def _mock_planner_with_numbers(_payload: dict[str, Any]) -> str:
        plans = []
        for h in inv_data["hypotheses"]:
            hid = h["hypothesis_id"]
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "supporting",
                    "query_text": "github merge conflict remediation workflow 42% 30d",
                    "target_adapters": ["internal_csv", "ingested_url"],
                    "rationale": "Investigate merge-conflict mechanism and developer behavior.",
                }
            )
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "disconfirming",
                    "query_text": "github merge queue native alternative friction 10x threshold",
                    "target_adapters": ["internal_csv", "ingested_url"],
                    "rationale": "Investigate existing alternatives and adoption friction.",
                }
            )
        return json.dumps({"query_plans": plans})

    async with test_session_factory() as session:
        run_res = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=False, include_hn=False),
            ollama_client=_mock_planner_with_numbers,
        )
    assert run_res.planner_is_fallback is False
    for plan in run_res.query_plans:
        assert not re.search(r"\b\d+(?:%|d|x|k)?\b", plan.query_text, re.IGNORECASE)
        assert "threshold" not in plan.query_text.lower()
        assert "percent" not in plan.query_text.lower()

    # 2. Deterministic fallback query plans contain zero numerical thresholds and distinct adversarial terms
    norm_brief = NormalizedBrief.model_validate(inv_data["normalized_brief"])
    async with test_session_factory() as session:
        from app.services.research.orchestrator import _load_investigation_with_hypotheses

        inv_rec = await _load_investigation_with_hypotheses(session, investigation_id)
        hyps = sorted(inv_rec.hypotheses, key=lambda h: h.position)
        fb_plans = build_deterministic_fallback_query_plans(
            norm_brief,
            hyps,
            ["internal_csv", "ingested_url", "github", "hn"],
        )
    assert len(fb_plans) == len(hyps) * 2
    for plan in fb_plans:
        assert not re.search(r"\b\d+(?:%|d|x|k)?\b", plan.query_text, re.IGNORECASE)
        assert len(plan.query_text.split()) >= 3
        if plan.branch == "disconfirming":
            assert any(
                term in plan.query_text.lower()
                for term in ("alternative", "friction", "failure", "limitation")
            )


@pytest.mark.asyncio
async def test_branchwise_relevance_gate_diversity_priority_and_evidence_roles(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rejects 1-word GitHub noise, prioritizes official_docs, enforces independence_group diversity, and tags evidence_role."""
    async def _mock_interp(_payload: dict[str, Any]) -> str:
        return json.dumps(_qualitative_branchwise_hypotheses())

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp)
    create_resp = await client.post("/api/decisions", json=_branchwise_brief_payload())
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")
    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    inv_data = inv_resp.json()
    investigation_id = inv_data["investigation_id"]

    # Seed internal CSV (problem_signal) + ingested official_docs (solution_evidence & alternative_or_friction)
    async with test_session_factory() as session:
        csv_src = SourceRecord(
            source_id="SRC-BWCSV1",
            decision_id=decision_id,
            source_kind="internal_csv",
            source_type="internal_csv",
            name="branchwise_support_tickets.csv",
            fetch_status="fetched",
            row_count=1,
            is_synthetic=True,
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        session.add(csv_src)
        session.add(
            SourceRowRecord(
                source_id="SRC-BWCSV1",
                decision_id=decision_id,
                row_index=0,
                external_row_id="TKT-501",
                raw_data_json={"summary": "PR merge conflict toil and stale branch pain"},
                normalized_data_json={
                    "summary": "Platform engineering teams report recurring PR merge conflict pain and stale branch backlog"
                },
                segment="Mid-market platform engineering",
            )
        )

        doc_src = SourceRecord(
            source_id="SRC-BWDOC1",
            decision_id=decision_id,
            source_kind="public_url",
            source_type="official_docs",
            name="GitHub Merge Queue Official Docs",
            submitted_url="https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue",
            canonical_url="https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue",
            fetch_status="fetched",
            page_title="Managing a merge queue - GitHub Docs",
            captured_at=datetime.now(UTC),
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        session.add(doc_src)
        session.add(
            SourcePassageRecord(
                source_id="SRC-BWDOC1",
                decision_id=decision_id,
                position=0,
                locator="section=1",
                heading="Native merge queue and branch protection",
                excerpt="GitHub merge queue provides native support for PR branch policy checks and automated rebase queues, reducing merge conflicts.",
                char_count=126,
            )
        )
        await session.commit()

    async def _mock_planner(_payload: dict[str, Any]) -> str:
        plans = []
        for h in inv_data["hypotheses"]:
            hid = h["hypothesis_id"]
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "supporting",
                    "query_text": "github pr merge conflict remediation",
                    "target_adapters": ["internal_csv", "ingested_url", "github"],
                    "rationale": "Check PR merge conflict pain and remediation.",
                }
            )
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "disconfirming",
                    "query_text": "github merge queue native alternative",
                    "target_adapters": ["ingested_url", "github"],
                    "rationale": "Check native GitHub alternatives and friction.",
                }
            )
        return json.dumps({"query_plans": plans})

    async def _mock_github_mixed(
        url: str,
        params: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        assert params["per_page"] >= 6
        return 200, {
            "items": [
                # Loosely related: only 1 shared domain token ("github") -> MUST be rejected
                {
                    "id": 101,
                    "number": 101,
                    "title": "GitHub Dark Theme CSS Alignment",
                    "body": "Sidebar icon padding looks slightly misaligned in Safari browser.",
                    "html_url": "https://github.com/random/theme-ui/issues/101",
                    "repository_url": "https://api.github.com/repos/random/theme-ui",
                    "state": "open",
                    "comments": 2,
                    "created_at": "2025-11-01T10:00:00Z",
                },
                # Relevant Branchwise issue from repo A (problem_signal)
                {
                    "id": 202,
                    "number": 202,
                    "title": "PR merge conflict backlog in GitHub branch protection workflow",
                    "body": "Platform engineering teams face recurring PR merge conflict toil and stale branch delays.",
                    "html_url": "https://github.com/branchwise/pr-bot/issues/202",
                    "repository_url": "https://api.github.com/repos/branchwise/pr-bot",
                    "state": "open",
                    "comments": 14,
                    "created_at": "2025-11-02T10:00:00Z",
                },
                # Second issue from same repo A (should not crowd out repo B)
                {
                    "id": 203,
                    "number": 203,
                    "title": "PR merge conflict retry queue in GitHub branch policy",
                    "body": "Automated PR merge queue remediation resolves stale branch conflicts.",
                    "html_url": "https://github.com/branchwise/pr-bot/issues/203",
                    "repository_url": "https://api.github.com/repos/branchwise/pr-bot",
                    "state": "open",
                    "comments": 6,
                    "created_at": "2025-11-03T10:00:00Z",
                },
                # Relevant issue from repo B (alternative_or_friction)
                {
                    "id": 304,
                    "number": 304,
                    "title": "GitHub merge queue alternative causes false positive policy blocks",
                    "body": "Developers disabled automated PR merge remediation due to false positives and friction.",
                    "html_url": "https://github.com/acme/dev-workflow/issues/304",
                    "repository_url": "https://api.github.com/repos/acme/dev-workflow",
                    "state": "open",
                    "comments": 9,
                    "created_at": "2025-11-04T10:00:00Z",
                },
            ]
        }

    async with test_session_factory() as session:
        run_res = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=True, include_hn=False, max_sources_per_hypothesis=4),
            ollama_client=_mock_planner,
            github_http_get=_mock_github_mixed,
        )

    assert run_res.status == "completed"
    all_excerpts = " ".join(c.excerpt.lower() for c in run_res.evidence_candidates)
    assert "dark theme css" not in all_excerpts

    # Verify official_docs ranks before github for hypotheses that have both
    for hid in [h["hypothesis_id"] for h in inv_data["hypotheses"]]:
        hyp_cands = [c for c in run_res.evidence_candidates if c.hypothesis_id == hid]
        assert hyp_cands
        if any(c.source_type == "official_docs" for c in hyp_cands) and any(
            c.source_type == "github" for c in hyp_cands
        ):
            first_doc = next(i for i, c in enumerate(hyp_cands) if c.source_type == "official_docs")
            first_gh = next(i for i, c in enumerate(hyp_cands) if c.source_type == "github")
            assert first_doc < first_gh

        # Verify independence_group diversity: distinct groups appear before repeating a group
        gh_groups = [c.independence_group for c in hyp_cands if c.source_type == "github"]
        if len(gh_groups) >= 2:
            assert len(set(gh_groups[:2])) == 2

    # Verify evidence_role distinguishes problem_signal, solution_evidence / alternative_or_friction
    roles = {c.metadata.get("evidence_role") for c in run_res.evidence_candidates}
    assert "problem_signal" in roles
    assert "alternative_or_friction" in roles


@pytest.mark.asyncio
async def test_branchwise_github_403_rate_limit_fails_fast_with_partial_status(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GitHub 403 rate limit fails fast with GITHUB_RATE_LIMITED while HN/internal/ingested succeed."""
    async def _mock_interp(_payload: dict[str, Any]) -> str:
        return json.dumps(_qualitative_branchwise_hypotheses())

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp)
    create_resp = await client.post("/api/decisions", json=_branchwise_brief_payload())
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")
    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    inv_data = inv_resp.json()
    investigation_id = inv_data["investigation_id"]

    async def _mock_planner(_payload: dict[str, Any]) -> str:
        plans = []
        for h in inv_data["hypotheses"]:
            hid = h["hypothesis_id"]
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "supporting",
                    "query_text": "github pr merge conflict remediation",
                    "target_adapters": ["github", "hn"],
                    "rationale": "Check GitHub and HN for merge conflict pain.",
                }
            )
            plans.append(
                {
                    "hypothesis_id": hid,
                    "branch": "disconfirming",
                    "query_text": "github merge queue alternative friction",
                    "target_adapters": ["github", "hn"],
                    "rationale": "Check GitHub and HN for alternatives.",
                }
            )
        return json.dumps({"query_plans": plans})

    github_calls = 0

    async def _mock_github_403(
        url: str,
        params: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        nonlocal github_calls
        github_calls += 1
        return 403, {"message": "API rate limit exceeded for unauthenticated requests"}

    async def _mock_hn_ok(
        url: str,
        params: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        return 200, {
            "hits": [
                {
                    "objectID": "778899",
                    "title": "Ask HN: GitHub PR merge conflict automation friction?",
                    "comment_text": "Platform engineering teams see PR merge conflict delays, though automated bots can cause false positives.",
                    "url": "https://example.com/branchwise-hn",
                    "created_at": "2025-11-05T12:00:00Z",
                    "points": 32,
                    "num_comments": 11,
                    "author": "eng_lead",
                }
            ]
        }

    async with test_session_factory() as session:
        run_res = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=True, include_hn=True, max_sources_per_hypothesis=4),
            ollama_client=_mock_planner,
            github_http_get=_mock_github_403,
            hn_http_get=_mock_hn_ok,
        )

    assert run_res.status == "partial"
    # Fail fast: 1 call per GitHub plan (6 plans), NOT 3x retries (18 calls)
    assert github_calls == 6
    status_map = {s.adapter: s for s in run_res.adapter_statuses}
    assert status_map["github"].status == "failed"
    assert status_map["github"].error_code == "GITHUB_RATE_LIMITED"
    assert "GITHUB_TOKEN" in (status_map["github"].error_message or "")
    assert status_map["hn"].status == "succeeded"
    assert len(run_res.evidence_candidates) > 0
