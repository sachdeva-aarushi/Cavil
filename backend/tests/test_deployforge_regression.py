from __future__ import annotations

import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import app.services.decision_interpreter as interpreter_mod
import httpx
import pytest
import pytest_asyncio
from app.core.config import settings
from app.db.models import (
    DecisionRecord,
    SourcePassageRecord,
    SourceRecord,
)
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from app.schemas.research import ResearchRunRequest
from app.services.brief_intake import extract_followup_updates
from app.services.research import run_research_service
from app.services.research.planner import build_deterministic_fallback_query_plans
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    """Provide an isolated SQLite database per test."""
    db_file = tmp_path / "test_deployforge.db"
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


def _valid_deployforge_hypotheses_payload(count: int = 3) -> dict[str, Any]:
    return {
        "hypotheses": [
            {
                "statement": f"Mid-market DevOps teams experience frequent deployment rollback pain #{idx}.",
                "why_it_matters": "High rollback frequency drives demand for automated canary rollback.",
                "supporting_evidence_needed": ["Support tickets citing deployment rollback delays"],
                "disconfirming_evidence_needed": ["Telemetry showing low rollback frequency"],
                "falsifier": "Active accounts rarely experience failed rollbacks in internal tickets or telemetry.",
                "rationale": "Verify core deployment rollback pain before building.",
                "uncertainty": "Ticket volume may be concentrated in one account.",
                "risk_assessment": {
                    "impact_if_false": "high",
                    "evidence_uncertainty": "medium",
                    "reversibility": "medium",
                },
            }
            for idx in range(1, count + 1)
        ]
    }


@pytest.mark.asyncio
async def test_deployforge_intake_field_isolation_and_company_context(
    client: AsyncClient,
) -> None:
    """Sequential target_field replies stay isolated and untargeted company size never leaks."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": "Should DeployForge build automated canary rollback for Kubernetes deployments?"
        },
    )
    assert create_resp.status_code == 201
    decision_id = create_resp.json()["decision_id"]

    # 1. Targeted reply with a label prefix for target_segment -> label stripped, isolated to target_segment
    seg_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": "Target Segment: Mid-market DevOps teams running Kubernetes",
            "target_field": "target_segment",
        },
    )
    assert seg_resp.status_code == 200
    assert seg_resp.json()["brief"]["target_segment"] == "Mid-market DevOps teams running Kubernetes"

    # 2. Targeted reply to desired_outcome containing a stray colon ("Target: ...") must NOT reroute
    out_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": "Target: reduce failed deployment rollback MTTR from 40m to 10m within 60 days",
            "target_field": "desired_outcome",
        },
    )
    assert out_resp.status_code == 200
    out_brief = out_resp.json()["brief"]
    assert (
        out_brief["desired_outcome"]
        == "Target: reduce failed deployment rollback MTTR from 40m to 10m within 60 days"
    )
    assert out_brief["target_segment"] == "Mid-market DevOps teams running Kubernetes"

    # 3. Targeted reply to company_context with natural-language cues stays in company_context
    ctx_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": "45-person B2B SaaS startup building CI/CD deployment tooling",
            "target_field": "company_context",
        },
    )
    assert ctx_resp.status_code == 200
    ctx_brief = ctx_resp.json()["brief"]
    assert (
        ctx_brief["company_context"]
        == "45-person B2B SaaS startup building CI/CD deployment tooling"
    )
    assert (
        ctx_brief["desired_outcome"]
        == "Target: reduce failed deployment rollback MTTR from 40m to 10m within 60 days"
    )

    # 4. Untargeted company-size replies map to company_context and NEVER leak into desired_outcome/target_segment
    for sample in ("45-person B2B SaaS startup", "45 employees", "Series A team of 45"):
        updates, _ = extract_followup_updates(
            content=sample,
            existing_brief={
                "proposed_decision": "Build automated canary rollback",
                "target_segment": None,
                "desired_outcome": None,
                "company_context": None,
                "constraints": None,
                "known_evidence": None,
            },
            last_asked_fields=["target_segment", "desired_outcome", "company_context"],
            target_field=None,
        )
        assert updates == {"company_context": sample}

    # 5. Multi-part untargeted reply where a company-size part appears out of order does not dump into desired_outcome
    multipart_updates, _ = extract_followup_updates(
        content="Mid-market DevOps teams\n45 employees",
        existing_brief={
            "proposed_decision": "Build automated canary rollback",
            "target_segment": None,
            "desired_outcome": None,
            "company_context": None,
            "constraints": None,
            "known_evidence": None,
        },
        last_asked_fields=["target_segment", "desired_outcome", "company_context"],
        target_field=None,
    )
    assert multipart_updates.get("company_context") == "45 employees"
    assert multipart_updates.get("desired_outcome") is None


@pytest.mark.asyncio
async def test_deployforge_qwen3_retry_succeeds_and_double_failure_falls_back(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Qwen3 schema failure triggers one controlled retry; double failure discloses deterministic_fallback."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "title": "DeployForge Automated Canary Rollback",
            "brief": {
                "company_context": "DeployForge is a 45-person B2B SaaS CI/CD startup.",
                "proposed_decision": "Launch automated canary rollback for Kubernetes deployments.",
                "target_segment": "Mid-market DevOps teams",
                "desired_outcome": "Cut deployment rollback MTTR from 40m to 10m within 60 days",
                "constraints": "Human approval required before production rollback",
                "known_evidence": "14 support tickets citing slow manual rollbacks",
                "decision_type": "feature_rollout",
            },
        },
    )
    assert create_resp.status_code == 201
    decision_id = create_resp.json()["decision_id"]
    confirm_resp = await client.post(f"/api/decisions/{decision_id}/confirm")
    assert confirm_resp.status_code == 200

    # Case A: Attempt 1 returns invalid JSON (<think> + bare invalid schema), Attempt 2 returns valid <think>+list
    calls_a: list[dict[str, Any]] = []

    async def _mock_retry_succeeds(payload: dict[str, Any]) -> str:
        calls_a.append(payload)
        assert payload["format"] == "json"
        if len(calls_a) == 1:
            return "<think>reasoning</think>```json\n{\"wrong_key\": []}\n```"
        valid_list = _valid_deployforge_hypotheses_payload(count=3)["hypotheses"]
        return f"<think>fixed</think>```json\n{json.dumps(valid_list)}\n```"

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_retry_succeeds)
    resp_ok = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert resp_ok.status_code == 201
    data_ok = resp_ok.json()
    assert len(calls_a) == 2
    assert data_ok["is_fallback"] is False
    assert data_ok["model_used"] == settings.OLLAMA_CHAT_MODEL
    assert data_ok["fallback_reason"] is None
    assert len(data_ok["hypotheses"]) == 3

    # Case B: Both attempts fail -> honest deterministic_fallback disclosure
    calls_b: list[dict[str, Any]] = []

    async def _mock_double_failure(payload: dict[str, Any]) -> str:
        calls_b.append(payload)
        return "{\"hypotheses\": [{\"statement\": \"missing required fields\"}]}"

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_double_failure)
    resp_fb = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert resp_fb.status_code == 201
    data_fb = resp_fb.json()
    assert len(calls_b) == 2
    assert data_fb["is_fallback"] is True
    assert data_fb["model_used"] == "deterministic_fallback"
    assert data_fb["fallback_reason"]
    assert "after retry" in data_fb["fallback_reason"].lower()


@pytest.mark.asyncio
async def test_deployforge_research_planner_coverage_retry_and_concise_queries(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Planner enforces supporting+disconfirming per hypothesis, retries on missing branch, and keeps queries concise."""
    async def _mock_interp_ok(_payload: dict[str, Any]) -> str:
        return json.dumps(_valid_deployforge_hypotheses_payload(count=3))

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp_ok)

    create_resp = await client.post(
        "/api/decisions",
        json={
            "title": "DeployForge Automated Canary Rollback",
            "brief": {
                "company_context": "DeployForge is a 45-person B2B SaaS CI/CD startup.",
                "proposed_decision": "Launch automated canary rollback for Kubernetes deployments.",
                "target_segment": "Mid-market DevOps teams",
                "desired_outcome": "Cut deployment rollback MTTR from 40m to 10m within 60 days",
                "constraints": "Human approval required before production rollback",
                "known_evidence": "14 support tickets citing slow manual rollbacks",
                "decision_type": "feature_rollout",
            },
        },
    )
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")
    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    inv_data = inv_resp.json()
    investigation_id = inv_data["investigation_id"]
    hyp_ids = [h["hypothesis_id"] for h in inv_data["hypotheses"]]

    # 1. Missing disconfirming branch on attempt 1 -> controlled retry with normalized IDs ("H1", "2", "h-003") succeeds
    planner_calls: list[dict[str, Any]] = []

    async def _mock_planner_retry_ok(payload: dict[str, Any]) -> str:
        planner_calls.append(payload)
        if len(planner_calls) == 1:
            return json.dumps(
                {
                    "query_plans": [
                        {
                            "hypothesis_id": "H-001",
                            "branch": "supporting",
                            "query_text": "kubernetes canary rollback mttr",
                            "target_adapters": ["internal_csv", "ingested_url"],
                            "rationale": "Check support evidence",
                        }
                    ]
                }
            )
        variant_ids = ["H1", "2", "h-003"]
        plans = []
        for variant, hid in zip(variant_ids, hyp_ids, strict=True):
            plans.append(
                {
                    "hypothesis_id": variant,
                    "branch": "supporting",
                    "query_text": f"canary rollback adoption {hid.lower()}",
                    "target_adapters": ["internal_csv", "ingested_url"],
                    "rationale": f"Support for {hid}",
                }
            )
            plans.append(
                {
                    "hypothesis_id": variant,
                    "branch": "disconfirming",
                    "query_text": f"canary rollback false positive {hid.lower()}",
                    "target_adapters": ["internal_csv", "ingested_url"],
                    "rationale": f"Disconfirm {hid}",
                }
            )
        return json.dumps({"query_plans": plans})

    async with test_session_factory() as session:
        run_ok = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=False, include_hn=False),
            ollama_client=_mock_planner_retry_ok,
        )
    assert len(planner_calls) == 2
    assert run_ok.planner_is_fallback is False
    assert run_ok.planner_model_used == settings.OLLAMA_CHAT_MODEL
    for hid in hyp_ids:
        sup = [p for p in run_ok.query_plans if p.hypothesis_id == hid and p.branch == "supporting"]
        dis = [p for p in run_ok.query_plans if p.hypothesis_id == hid and p.branch == "disconfirming"]
        assert len(sup) == 1 and len(dis) == 1

    # 2. Persistent missing branch after retry -> honest fallback with concise 3-6 term domain queries
    async def _mock_planner_missing_branch(_payload: dict[str, Any]) -> str:
        return json.dumps(
            {
                "query_plans": [
                    {
                        "hypothesis_id": "H-001",
                        "branch": "supporting",
                        "query_text": "kubernetes canary rollback",
                        "target_adapters": ["internal_csv"],
                        "rationale": "Missing disconfirming branch",
                    }
                ]
            }
        )

    async with test_session_factory() as session:
        run_fb = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=False, include_hn=False),
            ollama_client=_mock_planner_missing_branch,
        )
    assert run_fb.planner_is_fallback is True
    assert run_fb.planner_model_used == "deterministic_fallback"
    assert run_fb.planner_fallback_reason
    for hid in hyp_ids:
        sup = [p for p in run_fb.query_plans if p.hypothesis_id == hid and p.branch == "supporting"]
        dis = [p for p in run_fb.query_plans if p.hypothesis_id == hid and p.branch == "disconfirming"]
        assert len(sup) >= 1 and len(dis) >= 1
        assert len(sup[0].query_text.split()) <= 6
        assert len(dis[0].query_text.split()) <= 6
        assert "45-person" not in sup[0].query_text.lower()
        assert "mid-market devops teams" not in sup[0].query_text.lower()


@pytest.mark.asyncio
async def test_deployforge_retrieval_relevance_gate_and_source_priority(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Irrelevant GitHub issues (Elixir, Mastodon, generic tech-debt) are rejected; official docs rank ahead of GitHub."""
    async def _mock_interp_ok(_payload: dict[str, Any]) -> str:
        return json.dumps(_valid_deployforge_hypotheses_payload(count=3))

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp_ok)

    create_resp = await client.post(
        "/api/decisions",
        json={
            "title": "DeployForge Automated Canary Rollback",
            "brief": {
                "company_context": "DeployForge is a 45-person B2B SaaS CI/CD startup.",
                "proposed_decision": "Launch automated canary rollback for Kubernetes deployments.",
                "target_segment": "Mid-market DevOps teams",
                "desired_outcome": "Cut deployment rollback MTTR from 40m to 10m within 60 days",
                "constraints": "Human approval required before production rollback",
                "known_evidence": "14 support tickets citing slow manual rollbacks",
                "decision_type": "feature_rollout",
            },
        },
    )
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")
    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    investigation_id = inv_resp.json()["investigation_id"]

    # Seed official competitor documentation (Argo Rollouts)
    async with test_session_factory() as session:
        url_src = SourceRecord(
            source_id="SRC-DOCS-DF1",
            decision_id=decision_id,
            source_kind="public_url",
            source_type="official_docs",
            name="Argo Rollouts Canary Docs",
            submitted_url="https://argoproj.github.io/argo-rollouts/features/rollback/",
            canonical_url="https://argoproj.github.io/argo-rollouts/features/rollback/",
            fetch_status="fetched",
            page_title="Argo Rollouts Automated Canary Rollback",
            is_synthetic=False,
            captured_at=datetime.now(UTC),
        )
        session.add(url_src)
        session.add(
            SourcePassageRecord(
                source_id="SRC-DOCS-DF1",
                decision_id=decision_id,
                position=0,
                locator="section:canary-rollback",
                heading="Automated Canary Rollback",
                excerpt=(
                    "Argo Rollouts supports automated Kubernetes canary rollback when deployment "
                    "analysis metrics fail, reducing rollback MTTR."
                ),
                char_count=117,
            )
        )
        await session.commit()

    async def _mock_ollama_fail(_payload: dict[str, Any]) -> str:
        raise httpx.ConnectError("offline")

    async def _mock_github_mixed(
        _url: str,
        _params: dict[str, Any],
        _headers: dict[str, str],
        _timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        return 200, {
            "items": [
                {
                    "number": 101,
                    "html_url": "https://github.com/elixir-lang/elixir/issues/101",
                    "repository_url": "https://api.github.com/repos/elixir-lang/elixir",
                    "title": "Elixir GenServer supervisor restart backoff",
                    "body": "Elixir OTP process tree fails to restart cleanly under load.",
                    "created_at": "2026-10-01T12:00:00Z",
                },
                {
                    "number": 202,
                    "html_url": "https://github.com/mastodon/mastodon/issues/202",
                    "repository_url": "https://api.github.com/repos/mastodon/mastodon",
                    "title": "Mastodon ActivityPub federation timeline lag",
                    "body": "Federated home timelines stall during high toot volume.",
                    "created_at": "2026-10-02T12:00:00Z",
                },
                {
                    "number": 303,
                    "html_url": "https://github.com/generic/repo/issues/303",
                    "repository_url": "https://api.github.com/repos/generic/repo",
                    "title": "Generic technical debt cleanup in system tool",
                    "body": "Team needs to refactor old workflow code and reduce technical debt.",
                    "created_at": "2026-10-03T12:00:00Z",
                },
                {
                    "number": 404,
                    "html_url": "https://github.com/deployforge/k8s-agent/issues/404?utm_source=test",
                    "repository_url": "https://api.github.com/repos/deployforge/k8s-agent",
                    "title": "Kubernetes canary deployment rollback false positive",
                    "body": "Automated canary rollback triggered prematurely during deployment spike.",
                    "created_at": "2026-10-04T12:00:00Z",
                },
            ]
        }

    async with test_session_factory() as session:
        run_res = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=True, include_hn=False, max_sources_per_hypothesis=4),
            ollama_client=_mock_ollama_fail,
            github_http_get=_mock_github_mixed,
        )

    assert run_res.status == "completed"
    all_excerpts = " ".join(c.excerpt.lower() for c in run_res.evidence_candidates)
    assert "elixir" not in all_excerpts
    assert "mastodon" not in all_excerpts
    assert "generic technical debt" not in all_excerpts

    docs_cands = [c for c in run_res.evidence_candidates if c.source_type == "official_docs"]
    gh_cands = [c for c in run_res.evidence_candidates if c.source_type == "github"]
    assert docs_cands
    assert gh_cands
    assert gh_cands[0].canonical_url == "https://github.com/deployforge/k8s-agent/issues/404"
    assert gh_cands[0].locator == "github:issue=404"
    assert gh_cands[0].independence_group == "github:deployforge/k8s-agent"
    assert docs_cands[0].source_id == "SRC-DOCS-DF1"
    assert docs_cands[0].locator == "section:canary-rollback"

    # Verify priority ordering per hypothesis: official_docs appears before github
    for hid in ("H-001", "H-002", "H-003"):
        hyp_cands = [c for c in run_res.evidence_candidates if c.hypothesis_id == hid]
        assert hyp_cands
        if any(c.source_type == "official_docs" for c in hyp_cands) and any(
            c.source_type == "github" for c in hyp_cands
        ):
            first_doc_idx = next(i for i, c in enumerate(hyp_cands) if c.source_type == "official_docs")
            first_gh_idx = next(i for i, c in enumerate(hyp_cands) if c.source_type == "github")
            assert first_doc_idx < first_gh_idx
