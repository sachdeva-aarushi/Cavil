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
from app.db.models import EvidenceRecord, HypothesisRecord
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    engine = build_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'test_experiment_compiler.db'}")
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
    create = await client.post(
        "/api/decisions",
        json={
            "title": "AI Incident Remediation Pilot",
            "brief": {
                "company_context": "Synthetic Northstar test company",
                "proposed_decision": "Pilot AI-assisted incident remediation",
                "target_segment": "Mid-market DevOps teams",
                "desired_outcome": "Reduce MTTR from 45 to 30 minutes within 90 days",
                "constraints": "Human approval required; SOC 2 audit trail",
                "known_evidence": "Synthetic usage and support evidence",
            },
        },
    )
    assert create.status_code == 201
    decision_id = create.json()["decision_id"]
    confirmed = await client.post(
        f"/api/decisions/{decision_id}/confirm",
        json={"confirmed_by": "founder@example.test"},
    )
    assert confirmed.status_code == 200
    investigation = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert investigation.status_code == 201
    investigation_data = investigation.json()
    hypotheses = investigation_data["hypotheses"]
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
    return (
        decision_id,
        investigation_data["investigation_id"],
        selected["hypothesis_id"],
    )


async def _seed_evidence(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    decision_id: str,
    investigation_id: str,
    hypothesis_id: str,
    review_status: str,
    metadata: dict[str, Any] | None = None,
    evidence_id: str = "EV-EXPERIMENT",
) -> str:
    now = datetime.now(UTC)
    async with session_factory() as session:
        record = EvidenceRecord(
            evidence_id=evidence_id,
            decision_id=decision_id,
            investigation_id=investigation_id,
            run_id=None,
            hypothesis_id=hypothesis_id,
            source_type="internal_csv",
            source_name="Synthetic QA usage export",
            canonical_url=None,
            captured_at=now,
            published_at=None,
            excerpt="Synthetic evidence for experiment compiler QA.",
            locator="row synthetic-1",
            branch="supporting",
            independence_group="synthetic-qa",
            duplicate_count=1,
            is_synthetic=True,
            relation_suggestion="supports",
            relation_reason="Synthetic fixture",
            epistemic_status="candidate",
            review_status=review_status,
            human_relation="supports" if review_status in {"accepted", "edited"} else None,
            human_note="QA review",
            reviewed_by="qa-founder" if review_status != "pending" else None,
            reviewed_at=now if review_status != "pending" else None,
            metadata_json=metadata or {},
        )
        session.add(record)
        await session.commit()
    return evidence_id


def _complete_payload() -> dict[str, Any]:
    return {
        "cohort": "Mid-market DevOps teams",
        "inclusion_criteria": ["Active Sev-1 or Sev-2 incident responders"],
        "method": "A 90-day human-in-the-loop pilot",
        "duration_days": 90,
        "primary_metric": {
            "name": "Median MTTR",
            "definition": "Median minutes from alert trigger to incident resolution",
            "unit": "minutes",
        },
        "baseline": {"value": 45, "unit": "minutes"},
        "guardrail_metrics": [
            {
                "name": "Rollback rate",
                "definition": "Percentage of incidents requiring rollback",
                "unit": "percent",
            }
        ],
        "success_threshold": {
            "operator": "lte",
            "value": 30,
            "unit": "minutes",
            "rationale": "Explicitly approved target.",
        },
        "failure_conditions": ["No MTTR improvement after the pilot"],
        "minimum_observations": 100,
        "owner": "Founder",
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("review_status", ["pending", "unresolved"])
async def test_pending_or_unresolved_evidence_blocks_compile(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    review_status: str,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status=review_status,
    )

    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    assert response.status_code == 201
    data = response.json()
    assert data["status"] == "draft"
    assert data["evidence_status"] == "incomplete"
    assert data["linked_evidence"] == []
    assert any(
        blocker["code"] == "INCOMPLETE_EVIDENCE_REVIEW"
        for blocker in data["approval_blockers"]
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("review_status", ["accepted", "edited"])
async def test_accepted_or_edited_evidence_is_eligible(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    review_status: str,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    evidence_id = await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status=review_status,
    )

    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    assert response.status_code == 201
    data = response.json()
    assert data["status"] == "ready_for_approval"
    assert data["evidence_status"] == "complete"
    assert data["decision_question"] == "Pilot AI-assisted incident remediation"
    assert data["inclusion_criteria"] == ["Active Sev-1 or Sev-2 incident responders"]
    assert [item["evidence_id"] for item in data["linked_evidence"]] == [evidence_id]
    assert data["priority_selection"]["impact_if_false"] == "high"
    assert data["priority_selection"]["evidence_uncertainty"] in {"low", "medium", "high"}
    assert data["priority_selection"]["reversibility"] in {"low", "medium", "high"}


@pytest.mark.asyncio
async def test_rejected_evidence_is_excluded_and_insufficient(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="rejected",
    )

    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    assert response.status_code == 201
    data = response.json()
    assert data["linked_evidence"] == []
    assert data["status"] == "draft"
    assert data["evidence_status"] == "insufficient"
    assert any(
        blocker["code"] == "INSUFFICIENT_EVIDENCE"
        for blocker in data["approval_blockers"]
    )


@pytest.mark.asyncio
async def test_missing_baseline_and_success_threshold_persist_and_block(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
    )

    payload = _complete_payload()
    payload.pop("baseline")
    payload.pop("success_threshold")
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=payload,
    )
    assert created.status_code == 201
    draft = created.json()
    assert draft["status"] == "draft"
    assert draft["baseline"] is None
    assert draft["success_threshold"] is None
    assert {item["field"] for item in draft["missing_fields"]} >= {
        "baseline",
        "success_threshold",
    }

    get = await client.get(
        f"/api/decisions/{decision_id}/experiments/{draft['experiment_id']}"
    )
    assert get.status_code == 200
    persisted = get.json()
    assert persisted["baseline"] is None
    assert persisted["success_threshold"] is None
    assert persisted["status"] == "draft"

    approve = await client.post(
        f"/api/decisions/{decision_id}/experiments/{draft['experiment_id']}/approve",
        json={"action": "approve", "actor": "qa-founder"},
    )
    assert approve.status_code == 409
    assert approve.json()["detail"]["code"] == "EXPERIMENT_APPROVAL_BLOCKED"


@pytest.mark.asyncio
async def test_metric_conflicts_persist_and_block_approval(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
        metadata={
            "metric_name": "Mean Time to Resolution",
            "metric_definition": "Minutes from alert trigger to incident resolution",
            "unit": "minutes",
        },
    )

    payload = _complete_payload()
    payload["primary_metric"] = {
        "name": "Mean Time to Resolution",
        "definition": "Median time from incident start to resolution",
        "unit": "hours",
    }
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=payload,
    )
    assert created.status_code == 201
    draft = created.json()
    assert draft["status"] == "draft"
    assert draft["evidence_status"] == "conflicting"
    assert draft["metric_conflicts"]
    assert any(
        blocker["code"] == "METRIC_CONFLICT"
        for blocker in draft["approval_blockers"]
    )

    approval = await client.post(
        f"/api/decisions/{decision_id}/experiments/{draft['experiment_id']}/approve",
        json={"action": "approve"},
    )
    assert approval.status_code == 409
    assert approval.json()["detail"]["code"] == "EXPERIMENT_APPROVAL_BLOCKED"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"primary_metric": {"name": "   ", "definition": "Resolution time"}}, "name"),
        ({"baseline": {"unit": "minutes"}}, "baseline"),
        ({"duration_days": 0}, "duration_days"),
        ({"minimum_observations": 0}, "minimum_observations"),
    ],
)
async def test_schema_validation_rejects_invalid_values(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    payload: dict[str, Any],
    field: str,
) -> None:
    decision_id, _, _ = await _setup_confirmed_decision(client, monkeypatch)
    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=payload,
    )
    assert response.status_code == 422
    assert field in response.text


@pytest.mark.asyncio
async def test_empty_compile_does_not_invent_values(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, _, _ = await _setup_confirmed_decision(client, monkeypatch)
    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["method"] is None
    assert data["duration_days"] is None
    assert data["primary_metric"] is None
    assert data["baseline"] is None
    assert data["guardrail_metrics"] == []
    assert data["success_threshold"] is None
    assert data["minimum_observations"] is None
    assert data["owner"] is None
    assert data["linked_evidence"] == []


@pytest.mark.asyncio
async def test_draft_patch_persists_and_lists(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={},
    )
    experiment_id = created.json()["experiment_id"]

    patched = await client.patch(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}",
        json={
            "method": "Controlled pilot",
            "duration_days": 30,
            "owner": "Product lead",
        },
    )
    assert patched.status_code == 200
    assert patched.json()["method"] == "Controlled pilot"
    assert patched.json()["duration_days"] == 30
    assert patched.json()["owner"] == "Product lead"

    listed = await client.get(f"/api/decisions/{decision_id}/experiments")
    assert listed.status_code == 200
    assert [item["experiment_id"] for item in listed.json()["items"]] == [experiment_id]

    fetched = await client.get(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}"
    )
    assert fetched.status_code == 200
    assert fetched.json()["method"] == "Controlled pilot"


@pytest.mark.asyncio
async def test_explicit_approval_creates_append_only_snapshot(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    assert created.status_code == 201
    experiment = created.json()
    assert experiment["status"] == "ready_for_approval"

    approved = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment['experiment_id']}/approve",
        json={"action": "approve", "actor": "founder-a", "note": "Approve QA pilot"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert approved.json()["approved_by"] == "founder-a"
    assert approved.json()["approved_at"] is not None
    assert len(approved.json()["approval_events"]) == 1
    event = approved.json()["approval_events"][0]
    assert event["action"] == "approve"
    assert event["actor"] == "founder-a"
    assert event["snapshot"]["experiment_id"] == experiment["experiment_id"]
    assert event["snapshot"]["status"] == "approved"

    modified = await client.patch(
        f"/api/decisions/{decision_id}/experiments/{experiment['experiment_id']}",
        json={"owner": "Changed later"},
    )
    assert modified.status_code == 409
    assert modified.json()["detail"]["code"] == "EXPERIMENT_ALREADY_APPROVED"

    reapproved = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment['experiment_id']}/approve",
        json={"action": "approve"},
    )
    assert reapproved.status_code == 409
    assert reapproved.json()["detail"]["code"] == "EXPERIMENT_ALREADY_APPROVED"


@pytest.mark.asyncio
async def test_highest_priority_selection_is_deterministic(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, _ = await _setup_confirmed_decision(
        client, monkeypatch
    )
    async with test_session_factory() as session:
        session.add_all(
            [
                HypothesisRecord(
                    id="HYP-QA-A",
                    investigation_id=investigation_id,
                    decision_id=decision_id,
                    hypothesis_id="H-QA-A",
                    position=1,
                    statement="QA hypothesis A",
                    why_it_matters="QA",
                    supporting_evidence_needed_json=[],
                    disconfirming_evidence_needed_json=[],
                    falsifier="Falsifier A",
                    rationale="Rationale A",
                    uncertainty="Unknown",
                    impact_if_false="high",
                    evidence_uncertainty="high",
                    reversibility="low",
                    status="untested",
                ),
                HypothesisRecord(
                    id="HYP-QA-B",
                    investigation_id=investigation_id,
                    decision_id=decision_id,
                    hypothesis_id="H-QA-B",
                    position=2,
                    statement="QA hypothesis B",
                    why_it_matters="QA",
                    supporting_evidence_needed_json=[],
                    disconfirming_evidence_needed_json=[],
                    falsifier="Falsifier B",
                    rationale="Rationale B",
                    uncertainty="Unknown",
                    impact_if_false="high",
                    evidence_uncertainty="high",
                    reversibility="high",
                    status="untested",
                ),
            ]
        )
        await session.commit()

    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id="H-QA-B",
        review_status="accepted",
        evidence_id="EV-PRIORITY",
    )
    response = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json={"investigation_id": investigation_id, **_complete_payload()},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["priority_selection"]["hypothesis_id"] == "H-QA-B"
    assert data["priority_selection"]["impact_if_false"] == "high"
    assert data["priority_selection"]["evidence_uncertainty"] == "high"
    assert data["priority_selection"]["reversibility"] == "high"
    assert [item["evidence_id"] for item in data["linked_evidence"]] == ["EV-PRIORITY"]


@pytest.mark.asyncio
async def test_actor_whitespace_is_rejected(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    experiment_id = created.json()["experiment_id"]

    response = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}/approve",
        json={"action": "approve", "actor": "   ", "note": "Whitespace actor"},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_rejection_is_append_only_and_cannot_be_approved(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hypothesis_id = await _setup_confirmed_decision(
        client, monkeypatch
    )
    await _seed_evidence(
        test_session_factory,
        decision_id=decision_id,
        investigation_id=investigation_id,
        hypothesis_id=hypothesis_id,
        review_status="accepted",
    )
    created = await client.post(
        f"/api/decisions/{decision_id}/experiments",
        json=_complete_payload(),
    )
    experiment_id = created.json()["experiment_id"]

    rejected = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}/approve",
        json={"action": "reject", "actor": "founder-a", "note": "Revise the pilot"},
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    assert len(rejected.json()["approval_events"]) == 1
    assert rejected.json()["approval_events"][0]["action"] == "reject"
    assert rejected.json()["approval_events"][0]["snapshot"]["status"] == "rejected"

    reapproved = await client.post(
        f"/api/decisions/{decision_id}/experiments/{experiment_id}/approve",
        json={"action": "approve", "actor": "founder-a"},
    )
    assert reapproved.status_code == 409
