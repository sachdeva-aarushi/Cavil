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
from app.db.models import (
    EvidenceRecord,
    InvestigationRecord,
    ResearchRunRecord,
    ReviewEventRecord,
)
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    engine = build_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'test_experiment_api.db'}")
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
    application = create_app()

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with test_session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=application)
    async with AsyncClient(transport=transport, base_url="http://testserver") as api:
        yield api


@pytest.fixture(scope="module")
def experiment_cases() -> list[dict[str, Any]]:
    fixture_path = Path(__file__).parent / "fixtures" / "experiment_compiler_cases.json"
    return json.loads(fixture_path.read_text(encoding="utf-8"))


async def _setup_confirmed_decision(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[str, str, str]:
    async def offline_ollama(_payload: dict[str, Any]) -> dict[str, Any]:
        raise httpx.ConnectError("use deterministic hypotheses")

    monkeypatch.setattr(interpreter_mod, "call_ollama_chat", offline_ollama)
    created = await client.post(
        "/api/decisions",
        json={
            "title": "AI Remediation API QA",
            "brief": {
                "company_context": "Synthetic QA company",
                "proposed_decision": "Pilot AI-assisted remediation",
                "target_segment": "Mid-market DevOps teams",
                "desired_outcome": "Reduce MTTR by 30 percent",
                "constraints": "Human approval required",
            },
        },
    )
    assert created.status_code == 201
    decision_id = created.json()["decision_id"]
    confirmed = await client.post(
        f"/api/decisions/{decision_id}/confirm",
        json={"confirmed_by": "qa-founder"},
    )
    assert confirmed.status_code == 200
    investigation = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert investigation.status_code == 201
    data = investigation.json()
    hypotheses = data["hypotheses"]
    impact_rank = {"high": 0, "medium": 1, "low": 2}
    uncertainty_rank = {"high": 0, "medium": 1, "low": 2}
    reversal_rank = {"high": 0, "medium": 1, "low": 2}
    selected = min(
        hypotheses,
        key=lambda hypothesis: (
            impact_rank[hypothesis["risk_assessment"]["impact_if_false"]],
            uncertainty_rank[hypothesis["risk_assessment"]["evidence_uncertainty"]],
            reversal_rank[hypothesis["risk_assessment"]["reversibility"]],
            hypotheses.index(hypothesis),
        ),
    )
    return decision_id, data["investigation_id"], selected["hypothesis_id"]


async def _add_evidence(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    decision_id: str,
    investigation_id: str,
    hypothesis_id: str,
    review_status: str,
    evidence_id: str,
    run_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    async with session_factory() as session:
        session.add(
            EvidenceRecord(
                evidence_id=evidence_id,
                decision_id=decision_id,
                investigation_id=investigation_id,
                run_id=run_id,
                hypothesis_id=hypothesis_id,
                source_type="internal_csv",
                source_name="Synthetic isolation evidence",
                canonical_url=None,
                captured_at=datetime.now(UTC),
                published_at=None,
                excerpt="Synthetic QA evidence.",
                locator="row-1",
                branch="supporting",
                independence_group="qa",
                duplicate_count=1,
                is_synthetic=True,
                relation_suggestion="supports",
                relation_reason="Synthetic",
                epistemic_status="candidate",
                review_status=review_status,
                metadata_json=metadata or {},
            )
        )
        await session.commit()


def _complete_payload() -> dict[str, Any]:
    return {
        "cohort": "Mid-market DevOps",
        "inclusion_criteria": ["Active incident responders"],
        "method": "Human-approved pilot",
        "duration_days": 30,
        "primary_metric": {
            "name": "MTTR",
            "definition": "Minutes from alert trigger to incident resolution",
            "unit": "minutes",
        },
        "baseline": {"collection_plan": "Collect 30 days of incident telemetry"},
        "guardrail_metrics": [
            {
                "name": "Rollback rate",
                "definition": "Percentage of incidents requiring rollback",
                "unit": "percent",
            }
        ],
        "success_threshold": {"operator": "lte", "value": 30, "unit": "minutes"},
        "failure_conditions": ["Rollback rate exceeds 5 percent"],
        "minimum_observations": 100,
        "owner": "QA founder",
    }


@pytest.mark.asyncio
async def test_decision_and_experiment_not_found_contract(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, _, _ = await _setup_confirmed_decision(client, monkeypatch)

    wrong_decision = await client.get("/api/decisions/DEC-NOPE/experiments")
    assert wrong_decision.status_code == 404
    assert wrong_decision.json()["detail"]["code"] == "DECISION_NOT_FOUND"

    wrong_experiment = await client.get(
        f"/api/decisions/{decision_id}/experiments/EXP-NOPE"
    )
    assert wrong_experiment.status_code == 404
    assert wrong_experiment.json()["detail"]["code"] == "EXPERIMENT_NOT_FOUND"


@pytest.mark.asyncio
async def test_compile_requires_confirmed_decision(
    client: AsyncClient,
) -> None:
    created = await client.post(
        "/api/decisions",
        json={
            "title": "Unconfirmed experiment",
            "brief": {
                "proposed_decision": "Test",
                "target_segment": "QA",
                "desired_outcome": "Improve QA",
            },
        },
    )
    decision_id = created.json()["decision_id"]
    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={},
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "BRIEF_NOT_CONFIRMED"


@pytest.mark.asyncio
async def test_investigation_and_run_isolation(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    async with test_session_factory() as session:
        run = ResearchRunRecord(
            run_id="RUN-OTHER",
            decision_id=decision_id,
            investigation_id=investigation_id,
            status="completed",
        )
        session.add(run)
        await session.commit()

    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
        evidence_id="EV-RUN-A",
        run_id="RUN-OTHER",
    )

    wrong_investigation = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={"investigation_id": "INV-NOPE"},
    )
    assert wrong_investigation.status_code == 404
    assert wrong_investigation.json()["detail"]["code"] == "INVESTIGATION_NOT_FOUND"

    wrong_run = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={"investigation_id": investigation_id, "run_id": "RUN-NOPE"},
    )
    assert wrong_run.status_code == 404
    assert wrong_run.json()["detail"]["code"] == "RESEARCH_RUN_NOT_FOUND"

    isolated = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={
            "investigation_id": investigation_id,
            "run_id": "RUN-OTHER",
            **_complete_payload(),
        },
    )
    assert isolated.status_code == 201
    assert isolated.json()["investigation_id"] == investigation_id
    assert isolated.json()["run_id"] == "RUN-OTHER"
    assert [item["evidence_id"] for item in isolated.json()["linked_evidence"]] == [
        "EV-RUN-A"
    ]


@pytest.mark.asyncio
async def test_evidence_scoping_excludes_other_investigation_with_colliding_hypothesis_id(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
        evidence_id="EV-CURRENT",
    )

    async with test_session_factory() as session:
        other_investigation = InvestigationRecord(
            investigation_id="INV-COLLISION",
            decision_id=decision_id,
            status="completed",
            current_stage="S1_hypothesis_decomposer",
        )
        session.add(other_investigation)
        await session.flush()
        session.add(
            EvidenceRecord(
                evidence_id="EV-COLLISION",
                decision_id=decision_id,
                investigation_id="INV-COLLISION",
                run_id=None,
                hypothesis_id=hypothesis_id,
                source_type="internal_csv",
                source_name="Other investigation",
                canonical_url=None,
                captured_at=datetime.now(UTC),
                published_at=None,
                excerpt="Evidence from the wrong investigation.",
                locator="row-other",
                branch="supporting",
                independence_group="other",
                duplicate_count=1,
                is_synthetic=True,
                relation_suggestion="supports",
                relation_reason="QA",
                epistemic_status="candidate",
                review_status="accepted",
                metadata_json={
                    "metric_name": "MTTR",
                    "metric_definition": "Other definition",
                    "unit": "seconds",
                },
            )
        )
        await session.commit()

    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={
            "investigation_id": investigation_id,
            **_complete_payload(),
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert [item["evidence_id"] for item in data["linked_evidence"]] == ["EV-CURRENT"]
    assert all(
        item["evidence_id"] != "EV-COLLISION"
        for item in data["linked_evidence"]
    )


@pytest.mark.asyncio
async def test_incomplete_draft_patch_and_nested_get(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="pending",
        evidence_id="EV-PENDING",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={},
    )
    assert created.status_code == 201
    experiment_id = created.json()["experiment_id"]

    patched = await client.patch(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}",
        json={"baseline": {"value": 45, "unit": "minutes"}},
    )
    assert patched.status_code == 200
    assert patched.json()["baseline"]["value"] == 45

    fetched = await client.get(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}"
    )
    assert fetched.status_code == 200
    assert fetched.json()["baseline"]["value"] == 45
    assert fetched.json()["status"] == "draft"


@pytest.mark.asyncio
async def test_approval_blocked_on_draft_with_missing_fields(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
        evidence_id="EV-READY",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={},
    )
    experiment_id = created.json()["experiment_id"]

    approval = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}/approve",
        json={"action": "approve", "actor": "qa-founder"},
    )
    assert approval.status_code == 409
    detail = approval.json()["detail"]
    assert detail["code"] == "EXPERIMENT_APPROVAL_BLOCKED"
    assert detail["approval_blockers"]


@pytest.mark.asyncio
async def test_decision_record_export_requires_approved_experiment_and_preserves_audit(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, selected_hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=selected_hypothesis_id,
        review_status="edited",
        evidence_id="EV-EXPORT-EDITED",
        metadata={"dataset_name": "Synthetic support tickets", "segment": "mid-market"},
    )
    await _add_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=selected_hypothesis_id,
        review_status="rejected",
        evidence_id="EV-EXPORT-REJECTED",
    )

    reviewed_at = datetime.now(UTC)
    async with test_session_factory() as session:
        item = await session.get(EvidenceRecord, "EV-EXPORT-EDITED")
        assert item is not None
        item.canonical_url = "https://docs.example.test/incident-remediation"
        item.human_relation = "qualifies"
        item.human_note = "Only applies to teams with human approval."
        item.reviewed_by = "qa-founder"
        item.reviewed_at = reviewed_at
        session.add(
            ReviewEventRecord(
                review_event_id="REV-EXPORT-001",
                evidence_id=item.evidence_id,
                decision_id=decision_id,
                original_relation_suggestion="supports",
                previous_review_status="pending",
                new_review_status="edited",
                action="edit_relation",
                reviewed_relation="qualifies",
                note=item.human_note,
                actor="qa-founder",
                created_at=reviewed_at,
            )
        )
        await session.commit()

    payload = {
        "cohort": "Mid-market DevOps teams",
        "inclusion_criteria": ["Active incident responders"],
        "method": "Human-reviewed pilot",
        "duration_days": 21,
        "primary_metric": {
            "name": "Mean time to resolution",
            "definition": "Minutes from incident alert to resolved status",
            "unit": "minutes",
        },
        "baseline": {"collection_plan": "Measure the prior 30 days"},
        "guardrail_metrics": [
            {
                "name": "Rollback rate",
                "definition": "Incidents requiring rollback divided by pilot incidents",
                "unit": "percent",
            }
        ],
        "success_threshold": {
            "operator": "lte",
            "value": 30,
            "unit": "minutes",
            "rationale": "Meet the stated outcome target.",
        },
        "failure_conditions": ["Rollback rate exceeds the agreed guardrail"],
        "minimum_observations": 20,
        "owner": "QA founder",
        "rationale": "Test the selected hypothesis with a bounded cohort.",
    }
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=payload,
    )
    assert created.status_code == 201
    experiment_id = created.json()["experiment_id"]

    premature_export = await client.get(
        f"/api/decisions/{decision_id}/export",
        params={"experiment_id": experiment_id},
    )
    assert premature_export.status_code == 409
    assert premature_export.json()["detail"]["code"] == "EXPERIMENT_NOT_APPROVED"

    approved = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}/approve",
        json={
            "action": "approve",
            "actor": "qa-founder",
            "note": "Approved for human-run pilot only.",
        },
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"

    exported = await client.get(
        f"/api/decisions/{decision_id}/export",
        params={"experiment_id": experiment_id},
    )
    assert exported.status_code == 200
    data = exported.json()

    assert data["record_type"] == "cavil_decision_record"
    assert data["schema_version"] == "1.0"
    assert data["filename"] == f"cavil-decision-record-{decision_id}-{experiment_id}.json"
    assert data["decision"]["status"] == "confirmed"
    assert data["decision"]["brief"]["proposed_decision"] == "Pilot AI-assisted remediation"
    assert data["decision"]["confirmed_at"] is not None
    assert any(event["stage"] == "confirmation" for event in data["confirmation_events"])
    assert data["investigation"]["investigation_id"] == investigation_id
    exported_hypothesis_ids = {item["hypothesis_id"] for item in data["hypotheses"]}
    assert selected_hypothesis_id in exported_hypothesis_ids
    assert len(exported_hypothesis_ids) >= 3

    evidence_by_id = {item["evidence_id"]: item for item in data["evidence"]}
    assert set(evidence_by_id) == {"EV-EXPORT-EDITED", "EV-EXPORT-REJECTED"}
    edited_evidence = evidence_by_id["EV-EXPORT-EDITED"]
    assert edited_evidence["canonical_url"] == "https://docs.example.test/incident-remediation"
    assert edited_evidence["locator"] == "row-1"
    assert edited_evidence["excerpt"] == "Synthetic QA evidence."
    assert edited_evidence["metadata"]["dataset_name"] == "Synthetic support tickets"
    assert edited_evidence["review_status"] == "edited"
    assert edited_evidence["relation_suggestion"] == "supports"
    assert edited_evidence["human_relation"] == "qualifies"
    assert edited_evidence["effective_relation"] == "qualifies"
    assert edited_evidence["reviewed_by"] == "qa-founder"
    assert edited_evidence["reviewed_at"] is not None
    assert edited_evidence["review_events"][0]["original_relation_suggestion"] == "supports"
    assert edited_evidence["review_events"][0]["note"] == (
        "Only applies to teams with human approval."
    )
    assert evidence_by_id["EV-EXPORT-REJECTED"]["review_status"] == "rejected"

    assert data["experiment"]["experiment_id"] == experiment_id
    assert data["experiment"]["status"] == "approved"
    assert data["experiment"]["cohort"] == payload["cohort"]
    assert data["experiment"]["method"] == payload["method"]
    assert data["experiment"]["duration_days"] == payload["duration_days"]
    assert data["experiment"]["primary_metric"]["name"] == payload["primary_metric"]["name"]
    assert data["experiment"]["baseline"]["collection_plan"] == payload["baseline"]["collection_plan"]
    assert data["experiment"]["guardrail_metrics"] == payload["guardrail_metrics"]
    assert data["experiment"]["success_threshold"]["rationale"] == (
        payload["success_threshold"]["rationale"]
    )
    assert data["experiment"]["failure_conditions"] == payload["failure_conditions"]
    assert data["approval_event"]["action"] == "approve"
    assert data["approval_event"]["actor"] == "qa-founder"
    assert data["approval_event"]["note"] == "Approved for human-run pilot only."
    assert data["approval_event"]["snapshot"]["status"] == "approved"
    assert "does not authorize" in data["scope_note"].lower()


@pytest.mark.asyncio
async def test_decision_record_export_not_found_and_confirmation_gate(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, _, _ = await _setup_confirmed_decision(client, monkeypatch)

    missing_decision = await client.get(
        "/api/decisions/DEC-NOT-FOUND/export",
        params={"experiment_id": "EXP-NOT-FOUND"},
    )
    assert missing_decision.status_code == 404
    assert missing_decision.json()["detail"]["code"] == "DECISION_NOT_FOUND"

    missing_experiment = await client.get(
        f"/api/decisions/{decision_id}/export",
        params={"experiment_id": "EXP-NOT-FOUND"},
    )
    assert missing_experiment.status_code == 404
    assert missing_experiment.json()["detail"]["code"] == "EXPERIMENT_NOT_FOUND"

    decision = await client.get(f"/api/decisions/{decision_id}")
    assert decision.status_code == 200
    updated = await client.patch(
        f"/api/decisions/{decision_id}",
        json={"brief": {"target_segment": "Enterprise operators"}},
    )
    assert updated.status_code == 200

    unconfirmed_export = await client.get(
        f"/api/decisions/{decision_id}/export",
        params={"experiment_id": "EXP-NOT-FOUND"},
    )
    assert unconfirmed_export.status_code == 409
    assert unconfirmed_export.json()["detail"]["code"] == "DECISION_NOT_CONFIRMED"
