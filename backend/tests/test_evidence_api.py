from __future__ import annotations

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
    SourcePassageRecord,
    SourceRecord,
    SourceRowRecord,
)
from app.db.session import build_async_engine, get_db, init_db
from app.main import create_app
from app.schemas.research import ResearchRunRequest
from app.services.research import run_research_service
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@pytest_asyncio.fixture
async def test_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    """Provide an isolated SQLite database per test."""
    db_file = tmp_path / "test_evidence.db"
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


async def _setup_confirmed_decision(
    client: AsyncClient,
    *,
    with_investigation: bool = True,
    monkeypatch: pytest.MonkeyPatch | None = None,
) -> tuple[str, str | None, list[str]]:
    if monkeypatch is not None:
        async def _mock_interp_ollama(_payload: dict[str, Any]) -> str:
            raise httpx.ConnectError("use deterministic hypotheses")

        monkeypatch.setattr(interpreter_mod, "call_ollama_chat", _mock_interp_ollama)

    create_resp = await client.post(
        "/api/decisions",
        json={
            "title": "AI Incident Remediation Rollout",
            "brief": {
                "company_context": "Northstar Deploy is a 40-person B2B SaaS observability startup.",
                "proposed_decision": "Launch AI-assisted incident remediation suggestions in alert workflows.",
                "target_segment": "Mid-market DevOps teams (50-250 engineers)",
                "desired_outcome": "Reduce MTTR from 45 minutes baseline to 30 minutes within 90 days",
                "constraints": "Human approval required before any production action; SOC 2 compliance",
                "known_evidence": "18 support tickets and 12 feature requests in Q3",
                "decision_type": "feature_rollout",
            },
        },
    )
    assert create_resp.status_code == 201
    decision_id = create_resp.json()["decision_id"]

    confirm_resp = await client.post(f"/api/decisions/{decision_id}/confirm", json={})
    assert confirm_resp.status_code == 200

    if not with_investigation:
        return decision_id, None, []

    inv_resp = await client.post(f"/api/decisions/{decision_id}/investigations")
    assert inv_resp.status_code == 201
    inv_data = inv_resp.json()
    hyp_ids = [h["hypothesis_id"] for h in inv_data["hypotheses"]]
    return decision_id, inv_data["investigation_id"], hyp_ids


async def _seed_sources(
    session_factory: async_sessionmaker[AsyncSession],
    decision_id: str,
) -> None:
    now = datetime.now(UTC)
    async with session_factory() as session:
        csv_src = SourceRecord(
            source_id="SRC-CSV001",
            decision_id=decision_id,
            source_kind="internal_csv",
            source_type="support_tickets",
            name="Q3 Support Tickets",
            is_synthetic=True,
            fetch_status="fetched",
            column_mapping_json={"summary": "summary", "segment": "segment"},
            headers_json=["ticket_id", "summary", "segment"],
            row_count=2,
            valid_row_count=2,
        )
        session.add(csv_src)
        session.add(
            SourceRowRecord(
                id="ROW-000001",
                source_id="SRC-CSV001",
                decision_id=decision_id,
                row_index=1,
                external_row_id="TKT-101",
                raw_data_json={
                    "summary": "Mid-market DevOps teams request automated incident remediation suggestions to cut MTTR.",
                },
                normalized_data_json={
                    "summary": "Mid-market DevOps teams request automated incident remediation suggestions to cut MTTR.",
                },
                segment="mid_market",
                occurred_at=now,
            )
        )
        session.add(
            SourceRowRecord(
                id="ROW-000002",
                source_id="SRC-CSV001",
                decision_id=decision_id,
                row_index=2,
                external_row_id="TKT-102",
                raw_data_json={
                    "summary": "False positive remediation alerts caused manual rework and operator distrust.",
                },
                normalized_data_json={
                    "summary": "False positive remediation alerts caused manual rework and operator distrust.",
                },
                segment=None,
                occurred_at=now,
            )
        )

        url_src = SourceRecord(
            source_id="SRC-URL001",
            decision_id=decision_id,
            source_kind="public_url",
            source_type="official_docs",
            name="Competitor Incident Docs",
            is_synthetic=False,
            fetch_status="fetched",
            submitted_url="https://docs.competitor.example/incident-ai",
            canonical_url="https://docs.competitor.example/incident-ai",
            page_title="Competitor Incident AI",
            published_at=now,
            captured_at=now,
        )
        session.add(url_src)
        session.add(
            SourcePassageRecord(
                passage_id="PSG-000001",
                source_id="SRC-URL001",
                decision_id=decision_id,
                position=1,
                locator="sec:overview",
                heading="AI Incident Remediation Overview",
                excerpt=(
                    "Competitor offers automated incident remediation runbooks for DevOps teams "
                    "with mandatory human approval checkpoints before production rollout."
                ),
                char_count=142,
            )
        )
        await session.commit()


async def _run_sample_research(
    session_factory: async_sessionmaker[AsyncSession],
    investigation_id: str,
    *,
    partial_github_429: bool = False,
) -> str:
    async def _mock_ollama_fail(_payload: dict[str, Any]) -> str:
        raise httpx.ConnectError("offline")

    async def _mock_github_ok(
        _url: str,
        _params: dict[str, Any],
        _headers: dict[str, str],
        _timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        return 200, {
            "items": [
                {
                    "id": 101,
                    "number": 42,
                    "title": "AI remediation incident alert rollback failed in production",
                    "body": "Mid-market DevOps teams saw false positive remediation suggestions cause rollback delays.",
                    "html_url": "https://github.com/acme/ops-bot/issues/42",
                    "repository_url": "https://api.github.com/repos/acme/ops-bot",
                    "state": "open",
                    "comments": 7,
                    "created_at": "2026-11-10T10:00:00Z",
                },
                {
                    "id": 102,
                    "number": 43,
                    "title": "AI remediation incident alert rollback failed in production",
                    "body": "Mid-market DevOps teams saw false positive remediation suggestions cause rollback delays.",
                    "html_url": "https://github.com/acme/ops-bot/issues/42",
                    "repository_url": "https://api.github.com/repos/acme/ops-bot",
                    "state": "open",
                    "comments": 7,
                    "created_at": "2026-11-10T10:00:00Z",
                },
            ]
        }

    async def _mock_github_429(
        _url: str,
        _params: dict[str, Any],
        _headers: dict[str, str],
        _timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        return 429, {"message": "API rate limit exceeded"}

    async def _mock_hn_ok(
        _url: str,
        _params: dict[str, Any],
        _headers: dict[str, str],
        _timeout: float,
    ) -> tuple[int, dict[str, Any]]:
        return 200, {
            "hits": [
                {
                    "objectID": "998877",
                    "title": "DevOps incident remediation AI tools",
                    "comment_text": "Most teams distrust automated remediation without human approval.",
                    "url": "https://example.com/post",
                    "created_at": None,
                    "points": 44,
                    "num_comments": 19,
                    "author": "sre_lead",
                }
            ]
        }

    async with session_factory() as session:
        run_res = await run_research_service(
            session,
            investigation_id,
            ResearchRunRequest(include_github=True, include_hn=True, max_sources_per_hypothesis=6),
            ollama_client=_mock_ollama_fail,
            github_http_get=_mock_github_429 if partial_github_429 else _mock_github_ok,
            hn_http_get=_mock_hn_ok,
        )
    return run_res.run_id


@pytest.mark.asyncio
async def test_empty_matrix_when_no_research_run_exists(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hyp_ids = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )

    resp = await client.get(f"/api/decisions/{decision_id}/evidence")
    assert resp.status_code == 200
    data = resp.json()

    assert data["decision_id"] == decision_id
    assert data["investigation_id"] == investigation_id
    assert data["run_id"] is None
    assert data["run_status"] is None
    assert data["adapter_statuses"] == []
    assert data["items"] == []
    assert data["summary"]["total_items"] == 0
    assert data["summary"]["pending_count"] == 0
    assert len(data["hypothesis_groups"]) == len(hyp_ids)
    assert all(g["items"] == [] for g in data["hypothesis_groups"])

    sync_resp = await client.post(f"/api/decisions/{decision_id}/evidence/sync", json={})
    assert sync_resp.status_code == 200
    assert sync_resp.json()["items"] == []


@pytest.mark.asyncio
async def test_materializes_candidates_with_partial_status_quality_and_limitations(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hyp_ids = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )
    assert investigation_id is not None
    await _seed_sources(test_session_factory, decision_id)
    run_id = await _run_sample_research(
        test_session_factory,
        investigation_id,
        partial_github_429=True,
    )

    resp = await client.get(f"/api/decisions/{decision_id}/evidence")
    assert resp.status_code == 200
    data = resp.json()

    assert data["run_id"] == run_id
    assert data["run_status"] == "partial"
    assert any(
        a["adapter"] == "github" and a["status"] == "failed" and a["error_code"] == "HTTP_429"
        for a in data["adapter_statuses"]
    )
    assert data["summary"]["total_items"] == len(data["items"]) > 0
    assert data["summary"]["pending_count"] == len(data["items"])
    assert len(data["hypothesis_groups"]) == len(hyp_ids)

    source_types_seen = {item["source_type"] for item in data["items"]}
    assert {"internal_csv", "official_docs", "hn"}.issubset(source_types_seen)

    for item in data["items"]:
        assert item["evidence_id"].startswith("EV-")
        assert item["relation_suggestion"] == "unverified"
        assert item["effective_relation"] == "unverified"
        assert item["epistemic_status"] == "raw_candidate"
        assert item["review_status"] == "pending"
        assert item["human_relation"] is None
        assert set(item["quality_dimensions"].keys()) == {
            "authority",
            "recency",
            "specificity",
            "segment_fit",
            "independence",
            "behavioral_proximity",
        }
        assert set(item["quality_explanations"].keys()) >= {
            "authority",
            "recency",
            "freshness",
            "specificity",
            "segment_fit",
            "independence",
            "behavioral_proximity",
        }
        assert any("Pre-NLI" in lim for lim in item["limitations"])

    csv_items = [i for i in data["items"] if i["source_type"] == "internal_csv"]
    assert csv_items
    assert any(i["is_synthetic"] for i in csv_items)
    assert any(
        any("willingness to pay" in lim.lower() for lim in i["limitations"])
        for i in csv_items
    )
    assert any(
        any("synthetic" in lim.lower() for lim in i["limitations"])
        for i in csv_items
    )

    docs_items = [i for i in data["items"] if i["source_type"] == "official_docs"]
    assert docs_items
    assert docs_items[0]["quality_dimensions"]["authority"] == "high"
    assert any("vendor capability claims" in lim.lower() for lim in docs_items[0]["limitations"])

    hn_items = [i for i in data["items"] if i["source_type"] == "hn"]
    assert hn_items
    assert hn_items[0]["quality_dimensions"]["authority"] == "low"
    assert hn_items[0]["quality_dimensions"]["recency"] == "unknown"
    assert any("anecdotal" in lim.lower() for lim in hn_items[0]["limitations"])


@pytest.mark.asyncio
async def test_idempotent_sync_preserves_existing_human_reviews(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, _ = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )
    assert investigation_id is not None
    await _seed_sources(test_session_factory, decision_id)
    run_id = await _run_sample_research(test_session_factory, investigation_id)

    first_resp = await client.get(f"/api/decisions/{decision_id}/evidence")
    assert first_resp.status_code == 200
    items = first_resp.json()["items"]
    target_id = items[0]["evidence_id"]

    patch_resp = await client.patch(
        f"/api/evidence/{target_id}",
        json={
            "action": "edit_relation",
            "human_relation": "supports",
            "note": "Verified relevant to mid-market DevOps.",
            "actor": "oajjas",
        },
    )
    assert patch_resp.status_code == 200

    sync_resp = await client.post(
        f"/api/decisions/{decision_id}/evidence/sync",
        json={"run_id": run_id},
    )
    assert sync_resp.status_code == 200
    synced_items = sync_resp.json()["items"]
    assert len(synced_items) == len(items)

    reviewed_item = next(i for i in synced_items if i["evidence_id"] == target_id)
    assert reviewed_item["review_status"] == "edited"
    assert reviewed_item["human_relation"] == "supports"
    assert reviewed_item["relation_suggestion"] == "unverified"
    assert reviewed_item["human_note"] == "Verified relevant to mid-market DevOps."
    assert len(reviewed_item["review_events"]) == 1

    async with test_session_factory() as session:
        count_rows = (
            await session.execute(
                select(EvidenceRecord).where(EvidenceRecord.decision_id == decision_id)
            )
        ).scalars().all()
        assert len(count_rows) == len(items)


@pytest.mark.asyncio
async def test_human_review_actions_audit_trail_and_422_validation(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, _ = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )
    assert investigation_id is not None
    await _seed_sources(test_session_factory, decision_id)
    await _run_sample_research(test_session_factory, investigation_id)

    matrix = (await client.get(f"/api/decisions/{decision_id}/evidence")).json()
    items = matrix["items"]
    assert len(items) >= 3

    ev_primary = items[0]["evidence_id"]
    ev_reject = items[1]["evidence_id"]
    ev_unresolved = items[2]["evidence_id"]

    # Missing human_relation on edit_relation -> 422
    bad_edit = await client.patch(
        f"/api/evidence/{ev_primary}",
        json={"action": "edit_relation", "note": "Missing relation"},
    )
    assert bad_edit.status_code == 422

    # 1) edit_relation
    edit_resp = await client.patch(
        f"/api/evidence/{ev_primary}",
        json={
            "action": "edit_relation",
            "human_relation": "qualifies",
            "note": "Applies only with human approval.",
            "actor": "founder_a",
        },
    )
    assert edit_resp.status_code == 200
    edit_data = edit_resp.json()
    assert edit_data["review_status"] == "edited"
    assert edit_data["relation_suggestion"] == "unverified"
    assert edit_data["human_relation"] == "qualifies"
    assert edit_data["effective_relation"] == "qualifies"
    assert edit_data["reviewed_by"] == "founder_a"
    assert edit_data["reviewed_at"] is not None

    # 2) follow-up accept on same item preserves append-only history
    accept_resp = await client.patch(
        f"/api/evidence/{ev_primary}",
        json={
            "action": "accept",
            "human_relation": "supports",
            "note": "Confirmed as supporting after reading full ticket.",
            "actor": "founder_b",
        },
    )
    assert accept_resp.status_code == 200
    accept_data = accept_resp.json()
    assert accept_data["review_status"] == "accepted"
    assert accept_data["relation_suggestion"] == "unverified"
    assert accept_data["human_relation"] == "supports"
    assert accept_data["effective_relation"] == "supports"
    assert len(accept_data["review_events"]) == 2
    assert [e["action"] for e in accept_data["review_events"]] == ["edit_relation", "accept"]
    assert accept_data["review_events"][0]["previous_review_status"] == "pending"
    assert accept_data["review_events"][0]["new_review_status"] == "edited"
    assert accept_data["review_events"][1]["previous_review_status"] == "edited"
    assert accept_data["review_events"][1]["new_review_status"] == "accepted"
    assert all(
        e["original_relation_suggestion"] == "unverified"
        for e in accept_data["review_events"]
    )

    # 3) reject
    reject_resp = await client.patch(
        f"/api/evidence/{ev_reject}",
        json={"action": "reject", "note": "Out of scope segment.", "actor": "founder_a"},
    )
    assert reject_resp.status_code == 200
    reject_data = reject_resp.json()
    assert reject_data["review_status"] == "rejected"
    assert reject_data["human_relation"] is None
    assert reject_data["relation_suggestion"] == "unverified"
    assert reject_data["effective_relation"] == "unverified"

    # 4) mark_unresolved
    unres_resp = await client.patch(
        f"/api/evidence/{ev_unresolved}",
        json={"action": "mark_unresolved", "note": "Need customer follow-up."},
    )
    assert unres_resp.status_code == 200
    unres_data = unres_resp.json()
    assert unres_data["review_status"] == "unresolved"
    assert unres_data["human_relation"] is None
    assert unres_data["reviewed_at"] is not None

    # Verify summary counts & persistence on GET
    updated_matrix = (await client.get(f"/api/decisions/{decision_id}/evidence")).json()
    assert updated_matrix["summary"]["accepted_count"] == 1
    assert updated_matrix["summary"]["rejected_count"] == 1
    assert updated_matrix["summary"]["unresolved_count"] == 1
    assert updated_matrix["summary"]["edited_count"] == 0
    assert updated_matrix["summary"]["relation_counts"]["supports"] == 1


@pytest.mark.asyncio
async def test_filtering_matrix_keeps_all_hypothesis_groups_visible(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    decision_id, investigation_id, hyp_ids = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )
    assert investigation_id is not None
    await _seed_sources(test_session_factory, decision_id)
    await _run_sample_research(test_session_factory, investigation_id)

    full_matrix = (await client.get(f"/api/decisions/{decision_id}/evidence")).json()
    all_items = full_matrix["items"]
    assert all_items

    target_item = all_items[0]
    await client.patch(
        f"/api/evidence/{target_item['evidence_id']}",
        json={"action": "accept"},
    )

    # Filter by hypothesis_id
    hyp_resp = await client.get(
        f"/api/decisions/{decision_id}/evidence",
        params={"hypothesis_id": target_item["hypothesis_id"]},
    )
    assert hyp_resp.status_code == 200
    hyp_data = hyp_resp.json()
    assert hyp_data["items"]
    assert all(i["hypothesis_id"] == target_item["hypothesis_id"] for i in hyp_data["items"])
    # Summary remains run-wide; hypothesis_groups still includes all hypotheses
    assert hyp_data["summary"]["total_items"] == len(all_items)
    assert len(hyp_data["hypothesis_groups"]) == len(hyp_ids)
    for group in hyp_data["hypothesis_groups"]:
        if group["hypothesis_id"] != target_item["hypothesis_id"]:
            assert group["items"] == []

    # Filter by source_type
    src_resp = await client.get(
        f"/api/decisions/{decision_id}/evidence",
        params={"source_type": "internal_csv"},
    )
    assert src_resp.status_code == 200
    assert src_resp.json()["items"]
    assert all(i["source_type"] == "internal_csv" for i in src_resp.json()["items"])

    # Filter by review_status
    rev_resp = await client.get(
        f"/api/decisions/{decision_id}/evidence",
        params={"review_status": "accepted"},
    )
    assert rev_resp.status_code == 200
    assert len(rev_resp.json()["items"]) == 1
    assert rev_resp.json()["items"][0]["evidence_id"] == target_item["evidence_id"]

    # Filter by branch
    branch_resp = await client.get(
        f"/api/decisions/{decision_id}/evidence",
        params={"branch": "disconfirming"},
    )
    assert branch_resp.status_code == 200
    assert all(i["branch"] == "disconfirming" for i in branch_resp.json()["items"])


@pytest.mark.asyncio
async def test_gate_and_not_found_errors(
    client: AsyncClient,
    test_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 404 on missing decision / evidence / run_id
    missing_dec = await client.get("/api/decisions/DEC-DOESNOTEXIST/evidence")
    assert missing_dec.status_code == 404
    assert missing_dec.json()["detail"]["code"] == "DECISION_NOT_FOUND"

    missing_ev = await client.patch(
        "/api/evidence/EV-DOESNOTEXIST",
        json={"action": "accept"},
    )
    assert missing_ev.status_code == 404
    assert missing_ev.json()["detail"]["code"] == "EVIDENCE_NOT_FOUND"

    decision_id, investigation_id, _ = await _setup_confirmed_decision(
        client,
        with_investigation=True,
        monkeypatch=monkeypatch,
    )
    assert investigation_id is not None
    await _seed_sources(test_session_factory, decision_id)
    await _run_sample_research(test_session_factory, investigation_id)

    missing_run = await client.get(
        f"/api/decisions/{decision_id}/evidence",
        params={"run_id": "RUN-NOPE"},
    )
    assert missing_run.status_code == 404
    assert missing_run.json()["detail"]["code"] == "RESEARCH_RUN_NOT_FOUND"

    matrix = (await client.get(f"/api/decisions/{decision_id}/evidence")).json()
    ev_id = matrix["items"][0]["evidence_id"]

    # Editing the Decision Brief resets confirmation -> PATCH /api/evidence/{id} returns 409
    patch_dec = await client.patch(
        f"/api/decisions/{decision_id}",
        json={"brief": {"target_segment": "Enterprise SRE teams (500+ engineers)"}},
    )
    assert patch_dec.status_code == 200
    assert patch_dec.json()["status"] == "draft"

    blocked_review = await client.patch(
        f"/api/evidence/{ev_id}",
        json={"action": "accept"},
    )
    assert blocked_review.status_code == 409
    assert blocked_review.json()["detail"]["code"] == "BRIEF_NOT_CONFIRMED"
