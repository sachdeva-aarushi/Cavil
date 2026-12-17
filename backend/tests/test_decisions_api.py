from __future__ import annotations

from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
import pytest_asyncio
from app.core.config import Settings
from app.db.models import DecisionMessageRecord, WorkflowEventRecord
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    """Provide an isolated SQLite database per test."""
    db_file = tmp_path / "test_cavil.db"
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


def test_settings_cors_origins_parsing() -> None:
    """CORS_ORIGINS should accept JSON string, quoted JSON string, CSV, and list."""
    from_json = Settings(CORS_ORIGINS='["http://localhost:3000","http://127.0.0.1:3000"]')
    assert from_json.CORS_ORIGINS == ["http://localhost:3000", "http://127.0.0.1:3000"]

    from_quoted = Settings(CORS_ORIGINS="'[\"http://localhost:3000\"]'")
    assert from_quoted.CORS_ORIGINS == ["http://localhost:3000"]

    from_csv = Settings(CORS_ORIGINS="http://localhost:3000, http://127.0.0.1:3000")
    assert from_csv.CORS_ORIGINS == ["http://localhost:3000", "http://127.0.0.1:3000"]

    from_list = Settings(CORS_ORIGINS=["http://localhost:3000"])
    assert from_list.CORS_ORIGINS == ["http://localhost:3000"]


@pytest.mark.asyncio
async def test_health_check(client: AsyncClient) -> None:
    """GET /api/health returns service ok payload."""
    response = await client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["app"] == "CAVIL"


@pytest.mark.asyncio
async def test_create_decision_partial_prompt_persists_and_asks_only_missing(
    client: AsyncClient,
) -> None:
    """Partial prompt extracts available fields, asks only for missing ones, and persists."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": (
                "Should we build an AI-assisted incident remediation feature "
                "for mid-market DevOps teams?"
            )
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    decision_id = created["decision_id"]

    assert decision_id.startswith("DEC-")
    assert created["status"] == "needs_clarification"
    assert created["can_confirm"] is False
    assert created["research_gate"]["research_unlocked"] is False
    assert created["brief"]["proposed_decision"] is not None
    assert "AI-assisted incident remediation" in created["brief"]["proposed_decision"]
    assert created["brief"]["target_segment"] == "mid-market DevOps teams"
    assert created["brief"]["company_context"] is None
    assert created["brief"]["desired_outcome"] is None

    missing_keys = {item["field"] for item in created["missing_fields"]}
    assert missing_keys == {
        "desired_outcome",
        "company_context",
        "constraints",
        "known_evidence",
    }

    assert len(created["messages"]) == 2
    founder_msg, cavil_msg = created["messages"]
    assert founder_msg["role"] == "founder"
    assert set(founder_msg["extracted_fields"]) == {
        "proposed_decision",
        "target_segment",
    }
    assert cavil_msg["role"] == "cavil"
    assert "proposed_decision" not in cavil_msg["asked_fields"]
    assert "target_segment" not in cavil_msg["asked_fields"]
    assert set(cavil_msg["asked_fields"]) == {"desired_outcome", "company_context"}

    # Verify persistence across GET
    get_resp = await client.get(f"/api/decisions/{decision_id}")
    assert get_resp.status_code == 200
    assert get_resp.json()["decision_id"] == decision_id
    assert get_resp.json()["brief"] == created["brief"]


@pytest.mark.asyncio
async def test_followup_messages_fill_missing_fields_and_handle_negative_replies(
    client: AsyncClient,
) -> None:
    """Follow-up messages populate missing fields without re-asking populated ones."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": (
                "Should we build an AI-assisted incident remediation feature "
                "for mid-market DevOps teams?"
            )
        },
    )
    decision_id = create_resp.json()["decision_id"]

    # First follow-up fills company_context and desired_outcome naturally
    msg1_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": (
                "We are an early-stage B2B SaaS observability startup with 450 customers, "
                "and our goal is to reduce MTTR by 30%."
            )
        },
    )
    assert msg1_resp.status_code == 200
    after_msg1 = msg1_resp.json()
    assert after_msg1["status"] == "draft"
    assert after_msg1["can_confirm"] is True
    assert after_msg1["brief"]["company_context"] is not None
    assert "observability startup" in after_msg1["brief"]["company_context"]
    assert after_msg1["brief"]["desired_outcome"] == "reduce MTTR by 30%"
    # Original fields remain intact
    assert after_msg1["brief"]["target_segment"] == "mid-market DevOps teams"
    # Last cavil message should only ask for remaining recommended fields
    last_cavil = after_msg1["messages"][-1]
    assert last_cavil["role"] == "cavil"
    assert set(last_cavil["asked_fields"]) == {"constraints", "known_evidence"}

    # Explicit negative reply for evidence & constraints via separate follow-ups
    msg2_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={"content": "No constraints yet"},
    )
    assert msg2_resp.status_code == 200
    after_msg2 = msg2_resp.json()
    assert after_msg2["brief"]["constraints"] == "None provided by founder at intake"
    assert after_msg2["messages"][-1]["asked_fields"] == ["known_evidence"]

    msg3_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={"content": "none"},
    )
    assert msg3_resp.status_code == 200
    after_msg3 = msg3_resp.json()
    assert after_msg3["brief"]["known_evidence"] == "None provided by founder at intake"
    assert after_msg3["missing_fields"] == []
    assert after_msg3["messages"][-1]["asked_fields"] == []


@pytest.mark.asyncio
async def test_followup_explicit_target_field_and_multipart_mapping(
    client: AsyncClient,
) -> None:
    """Explicit target_field and unlabeled multi-part answers map cleanly."""
    create_resp = await client.post(
        "/api/decisions",
        json={"initial_prompt": "Add automated alert deduplication"},
    )
    decision_id = create_resp.json()["decision_id"]

    # Multi-part unlabeled response maps sequentially to asked required fields
    # asked_fields order: target_segment, desired_outcome, company_context
    multipart_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": (
                "1. Mid-market SRE teams\n"
                "2. Cut noisy pages by 40%\n"
                "3. Series A monitoring platform"
            )
        },
    )
    assert multipart_resp.status_code == 200
    data = multipart_resp.json()
    assert data["brief"]["target_segment"] == "Mid-market SRE teams"
    assert data["brief"]["desired_outcome"] == "Cut noisy pages by 40%"
    assert data["brief"]["company_context"] == "Series A monitoring platform"
    assert data["can_confirm"] is True

    # Explicit target_field updates constraints directly
    targeted_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": "Cannot touch production PagerDuty routing without approval",
            "target_field": "constraints",
        },
    )
    assert targeted_resp.status_code == 200
    assert (
        targeted_resp.json()["brief"]["constraints"]
        == "Cannot touch production PagerDuty routing without approval"
    )


@pytest.mark.asyncio
async def test_suggested_prompts_and_labeled_lines_extraction(
    client: AsyncClient,
) -> None:
    """Suggested prompt strings and labeled intake lines extract cleanly."""
    incident_prompt = (
        "We are an early-stage B2B SaaS monitoring startup (Northstar Deploy). "
        "Should we build an AI-assisted incident remediation feature for mid-market DevOps teams "
        "to reduce MTTR by 30%? "
        "Constraints: must ship an MVP within 6 weeks with human-in-the-loop approval. "
        "We have support tickets, feature requests, and competitor docs."
    )
    resp1 = await client.post(
        "/api/decisions",
        json={"initial_prompt": incident_prompt},
    )
    assert resp1.status_code == 201
    d1 = resp1.json()
    assert d1["brief"]["decision_type"] == "feature_rollout"
    assert d1["brief"]["company_context"] is not None
    assert d1["brief"]["proposed_decision"] is not None
    assert d1["brief"]["target_segment"] == "mid-market DevOps teams"
    assert d1["brief"]["desired_outcome"] == "reduce MTTR by 30%"
    assert d1["brief"]["constraints"] is not None
    assert d1["brief"]["known_evidence"] is not None
    assert d1["can_confirm"] is True
    assert d1["status"] == "draft"

    pricing_prompt = (
        "Company: Seed-stage developer analytics platform\n"
        "Decision: Switch from seat-based to usage-based pricing\n"
        "Target: Mid-market engineering leaders\n"
        "Goal: Increase net dollar retention by 15%\n"
        "Evidence: No prior evidence"
    )
    resp2 = await client.post(
        "/api/decisions",
        json={"initial_prompt": pricing_prompt},
    )
    assert resp2.status_code == 201
    d2 = resp2.json()
    assert d2["brief"]["decision_type"] == "pricing_packaging"
    assert d2["brief"]["company_context"] == "Seed-stage developer analytics platform"
    assert d2["brief"]["proposed_decision"] == "Switch from seat-based to usage-based pricing"
    assert d2["brief"]["target_segment"] == "Mid-market engineering leaders"
    assert d2["brief"]["desired_outcome"] == "Increase net dollar retention by 15%"
    assert d2["brief"]["known_evidence"] == "None provided by founder at intake"
    assert d2["can_confirm"] is True

    # Suggested prompt: Self-Serve Enterprise Audit
    audit_prompt = (
        "Test whether our support tickets and competitor docs justify building "
        "self-serve SOC2 export workflows this quarter for compliance-conscious SaaS buyers."
    )
    resp3 = await client.post(
        "/api/decisions",
        json={"initial_prompt": audit_prompt},
    )
    assert resp3.status_code == 201
    d3 = resp3.json()
    assert d3["brief"]["target_segment"] == "compliance-conscious SaaS buyers"
    assert d3["brief"]["constraints"] is None
    assert d3["brief"]["known_evidence"] == "our support tickets and competitor docs"

    # Single-line multi-label follow-up updates all labeled fields even when target_field is set
    followup_resp = await client.post(
        f"/api/decisions/{d3['decision_id']}/messages",
        json={
            "content": "Company: Northstar Deploy B2B SaaS. Outcome: Cut compliance export tickets by 40%.",
            "target_field": "company_context",
        },
    )
    assert followup_resp.status_code == 200
    d3_after = followup_resp.json()
    assert d3_after["brief"]["company_context"] == "Northstar Deploy B2B SaaS"
    assert d3_after["brief"]["desired_outcome"] == "Cut compliance export tickets by 40%"
    assert d3_after["can_confirm"] is True


@pytest.mark.asyncio
async def test_confirmation_gate_and_inline_patch_resets_confirmation(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Confirm fails 422 when incomplete, succeeds when complete, and resets on edit."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": "Should we launch AI incident remediation for mid-market DevOps teams?"
        },
    )
    decision_id = create_resp.json()["decision_id"]

    # Confirm before required fields are complete -> 422 BRIEF_INCOMPLETE
    bad_confirm = await client.post(f"/api/decisions/{decision_id}/confirm")
    assert bad_confirm.status_code == 422
    bad_detail = bad_confirm.json()["detail"]
    assert bad_detail["code"] == "BRIEF_INCOMPLETE"
    assert len(bad_detail["missing_fields"]) == 2

    # Research before confirm -> 409 BRIEF_NOT_CONFIRMED
    blocked_research = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert blocked_research.status_code == 409
    blocked_detail = blocked_research.json()["detail"]
    assert blocked_detail["code"] == "BRIEF_NOT_CONFIRMED"
    assert blocked_detail["decision_id"] == decision_id

    # Complete missing required fields via inline PATCH
    patch_resp = await client.patch(
        f"/api/decisions/{decision_id}",
        json={
            "title": "AI Incident Remediation Pilot",
            "brief": {
                "company_context": "Early-stage B2B SaaS observability platform",
                "desired_outcome": "Reduce MTTR by 30%",
            },
        },
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["title"] == "AI Incident Remediation Pilot"
    assert patched["status"] == "draft"
    assert patched["can_confirm"] is True

    # Confirm succeeds now
    confirm_resp = await client.post(
        f"/api/decisions/{decision_id}/confirm",
        json={"confirmed_by": "founder@northstar.dev"},
    )
    assert confirm_resp.status_code == 200
    confirmed = confirm_resp.json()
    assert confirmed["status"] == "confirmed"
    assert confirmed["confirmed_at"] is not None
    assert confirmed["research_gate"]["research_unlocked"] is True
    assert confirmed["research_gate"]["blocked_reason"] is None

    # Research gate is now open -> 201 Created with persisted InvestigationResponse
    async def _mock_ollama(_payload: dict) -> dict:
        return {
            "hypotheses": [
                {
                    "statement": "Mid-market DevOps teams face high alert-triage toil during incidents.",
                    "why_it_matters": "Without recurring pain, remediation automation will not be adopted.",
                    "supporting_evidence_needed": ["Support tickets mentioning manual incident triage"],
                    "disconfirming_evidence_needed": ["Usage logs showing low incident volume"],
                    "falsifier": "Active accounts rarely report triage delays in support tickets.",
                    "rationale": "Establishes problem frequency in the target cohort.",
                    "uncertainty": "Internal ticket volume has not been segmented yet.",
                    "risk_assessment": {
                        "impact_if_false": "high",
                        "evidence_uncertainty": "medium",
                        "reversibility": "medium",
                    },
                },
                {
                    "statement": "AI-assisted remediation reduces MTTR without increasing rollback incidents.",
                    "why_it_matters": "Safety regressions would block production trust.",
                    "supporting_evidence_needed": ["Pilot MTTR telemetry before and after remediation"],
                    "disconfirming_evidence_needed": ["Incident postmortems showing failed automated actions"],
                    "falsifier": "Pilot accounts experience frequent rollbacks or no MTTR improvement.",
                    "rationale": "Connects the feature directly to the desired outcome.",
                    "uncertainty": "Baseline MTTR variance across accounts is unknown.",
                    "risk_assessment": {
                        "impact_if_false": "high",
                        "evidence_uncertainty": "high",
                        "reversibility": "medium",
                    },
                },
                {
                    "statement": "Incumbent observability tools do not already solve this workflow adequately.",
                    "why_it_matters": "Competitor parity would limit differentiation.",
                    "supporting_evidence_needed": ["Competitor docs lacking automated remediation"],
                    "disconfirming_evidence_needed": ["Competitor changelogs shipping native remediation"],
                    "falsifier": "Primary competitors already offer native one-click remediation.",
                    "rationale": "Checks external market differentiation.",
                    "uncertainty": "Competitor adoption rates are unverified.",
                    "risk_assessment": {
                        "impact_if_false": "medium",
                        "evidence_uncertainty": "medium",
                        "reversibility": "low",
                    },
                },
            ]
        }

    import app.services.decision_interpreter as interpreter_mod

    original_call = interpreter_mod.call_ollama_chat
    interpreter_mod.call_ollama_chat = _mock_ollama
    try:
        open_research = await client.post(f"/api/decisions/{decision_id}/investigations")
    finally:
        interpreter_mod.call_ollama_chat = original_call

    assert open_research.status_code == 201
    inv = open_research.json()
    assert inv["investigation_id"].startswith("INV-")
    assert inv["decision_id"] == decision_id
    assert inv["status"] == "completed"
    assert inv["research_unlocked"] is True
    assert inv["normalized_brief"]["desired_outcome"] == "Reduce MTTR by 30%"
    assert 3 <= len(inv["hypotheses"]) <= 7
    assert [h["hypothesis_id"] for h in inv["hypotheses"]] == ["H-001", "H-002", "H-003"]
    assert len(inv["material_gaps"]) >= 1
    assert any(evt["stage"] == "S0_decision_interpreter" for evt in inv["events"])
    assert any(evt["stage"] == "S1_hypothesis_decomposer" for evt in inv["events"])

    # Inline PATCH after confirm resets confirmation back to draft/needs_clarification
    edit_after_confirm = await client.patch(
        f"/api/decisions/{decision_id}",
        json={"brief": {"desired_outcome": "Reduce MTTR by 40%"}},
    )
    assert edit_after_confirm.status_code == 200
    downgraded = edit_after_confirm.json()
    assert downgraded["status"] == "draft"
    assert downgraded["confirmed_at"] is None
    assert downgraded["research_gate"]["research_unlocked"] is False

    # Re-verify research is blocked again after edit
    reblocked = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert reblocked.status_code == 409
    assert reblocked.json()["detail"]["code"] == "BRIEF_NOT_CONFIRMED"

    # Re-confirm and test that clearing a required field downgrades to needs_clarification
    await client.post(f"/api/decisions/{decision_id}/confirm")
    clear_required = await client.patch(
        f"/api/decisions/{decision_id}",
        json={"brief": {"target_segment": ""}},
    )
    assert clear_required.status_code == 200
    assert clear_required.json()["status"] == "needs_clarification"
    assert clear_required.json()["confirmed_at"] is None
    assert clear_required.json()["can_confirm"] is False

    # Confirm workflow events were persisted
    async with test_session_factory() as session:
        events = (
            await session.execute(
                select(WorkflowEventRecord).where(
                    WorkflowEventRecord.decision_id == decision_id
                )
            )
        ).scalars().all()
        stages = {(e.stage, e.status) for e in events}
        assert ("research_gate", "blocked") in stages
        assert ("S0_decision_interpreter", "completed") in stages
        assert ("S1_hypothesis_decomposer", "completed") in stages
        assert ("confirmation", "completed") in stages


@pytest.mark.asyncio
async def test_restart_clears_draft_messages_and_reblocks_research(
    client: AsyncClient,
) -> None:
    """POST /restart resets brief, title, messages, confirmation, and re-blocks research."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": (
                "We are an early-stage B2B SaaS observability startup. "
                "Should we build AI incident remediation for mid-market DevOps teams "
                "to reduce MTTR by 30%?"
            )
        },
    )
    decision_id = create_resp.json()["decision_id"]
    await client.post(f"/api/decisions/{decision_id}/confirm")

    restart_resp = await client.post(
        f"/api/decisions/{decision_id}/restart",
        json={"mode": "reset_current"},
    )
    assert restart_resp.status_code == 200
    restarted = restart_resp.json()
    assert restarted["title"] == "Untitled Decision Brief"
    assert restarted["status"] == "needs_clarification"
    assert restarted["confirmed_at"] is None
    assert restarted["can_confirm"] is False
    assert restarted["research_gate"]["research_unlocked"] is False
    assert restarted["messages"] == []
    assert restarted["brief"] == {
        "company_context": None,
        "proposed_decision": None,
        "target_segment": None,
        "desired_outcome": None,
        "constraints": None,
        "known_evidence": None,
        "decision_type": "feature_rollout",
    }

    gate_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert gate_resp.status_code == 409
    assert gate_resp.json()["detail"]["code"] == "BRIEF_NOT_CONFIRMED"


@pytest.mark.asyncio
async def test_list_and_delete_decisions(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """List returns decision summaries and delete removes decision and child rows."""
    r1 = await client.post("/api/decisions", json={"title": "First Bet"})
    r2 = await client.post(
        "/api/decisions",
        json={"initial_prompt": "Should we add usage-based pricing for mid-market teams?"},
    )
    id1 = r1.json()["decision_id"]
    id2 = r2.json()["decision_id"]

    list_resp = await client.get("/api/decisions")
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert len(items) == 2
    assert {item["decision_id"] for item in items} == {id1, id2}

    del_resp = await client.delete(f"/api/decisions/{id2}")
    assert del_resp.status_code == 204

    get_deleted = await client.get(f"/api/decisions/{id2}")
    assert get_deleted.status_code == 404
    assert get_deleted.json()["detail"]["code"] == "DECISION_NOT_FOUND"

    # Verify child messages were cascade deleted
    async with test_session_factory() as session:
        remaining_msgs = (
            await session.execute(
                select(DecisionMessageRecord).where(
                    DecisionMessageRecord.decision_id == id2
                )
            )
        ).scalars().all()
        assert remaining_msgs == []

    # Deleting non-existent decision returns 404
    del_missing = await client.delete("/api/decisions/DEC-DOESNOTEXIST")
    assert del_missing.status_code == 404


@pytest.mark.asyncio
async def test_post_message_after_confirm_resets_confirmation_and_rejects_blank(
    client: AsyncClient,
) -> None:
    """POST /messages resets confirmation when brief changes and rejects blank content."""
    create_resp = await client.post(
        "/api/decisions",
        json={
            "initial_prompt": (
                "Should we expand our compliance workflow into healthcare IT teams "
                "to improve enterprise onboarding conversion by 20%? "
                "We are a Series A security workflow startup."
            )
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    decision_id = created["decision_id"]
    assert created["brief"]["decision_type"] == "segment_expansion"
    assert created["brief"]["target_segment"] == "healthcare IT teams"
    assert created["can_confirm"] is True

    confirm_resp = await client.post(f"/api/decisions/{decision_id}/confirm")
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["status"] == "confirmed"

    # Blank message is rejected with 422
    blank_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={"content": "   "},
    )
    assert blank_resp.status_code == 422

    # Updating brief via chat message after confirmation downgrades status and clears confirmed_at
    followup_resp = await client.post(
        f"/api/decisions/{decision_id}/messages",
        json={
            "content": "Ship pilot within 4 weeks with human review",
            "target_field": "constraints",
        },
    )
    assert followup_resp.status_code == 200
    updated = followup_resp.json()
    assert updated["status"] == "draft"
    assert updated["confirmed_at"] is None
    assert updated["research_gate"]["research_unlocked"] is False
    assert updated["brief"]["constraints"] == "Ship pilot within 4 weeks with human review"

