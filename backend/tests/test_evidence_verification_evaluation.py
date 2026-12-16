import json
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.session import build_async_engine, get_db, init_db
from app.db.models import (
    DecisionRecord,
    EvidenceCandidateRecord,
    EvidenceRecord,
    HypothesisRecord,
    InvestigationRecord,
    ResearchQueryPlanRecord,
    ResearchRunRecord,
)
from app.main import create_app
from app.schemas.evidence import EvidenceItem, SyncEvidenceRequest
from app.services.nli_verifier import verify_nli_pair
from app.services.evidence_verification import (
    build_genuine_contradiction_pairs,
    verify_evidence_from_run_service,
)
from app.services.evidence_workspace import sync_evidence_from_run_service


FIXTURE_PATH = Path(__file__).parent / "fixtures" / "evidence_verification_cases.json"


def load_cases() -> list[dict]:
    with FIXTURE_PATH.open("r", encoding="utf-8") as fixture:
        return json.load(fixture)


def build_evidence(case: dict, **overrides) -> EvidenceItem:
    item = {
        "evidence_id": f"EV-{case['id']}",
        "decision_id": "DEC-TEST01",
        "hypothesis_id": "H-001",
        "source_type": "official_docs",
        "source_name": "Annotated evaluation source",
        "canonical_url": "https://example.test/evidence",
        "captured_at": "2026-12-16T12:00:00Z",
        "published_at": "2026-12-16T12:00:00Z",
        "excerpt": case["excerpt"],
        "locator": "section:1",
        "branch": "supporting",
        "independence_group": "host:example.test",
        "duplicate_count": 1,
        "is_synthetic": True,
        "relation_suggestion": "unverified",
        "relation_reason": "Pre-verification candidate.",
        "epistemic_status": "raw_candidate",
        "quality_dimensions": {
            "authority": "medium",
            "recency": "high",
            "specificity": "medium",
            "segment_fit": "high",
            "independence": "high",
        },
        "quality_explanations": {
            "authority": "Official vendor claim.",
            "recency": "Recently published.",
            "freshness": "Recently published.",
            "specificity": "Concrete passage.",
            "segment_fit": "Matches the target segment.",
            "independence": "Independent source.",
            "behavioral_proximity": "Observed operational behaviour.",
        },
        "limitations": [],
        "review_status": "pending",
        "human_relation": None,
        "effective_relation": "unverified",
        "verification": case["nli"],
    }
    item.update(overrides)
    return EvidenceItem.model_validate(item)


@pytest.mark.parametrize(
    "case_id,expected",
    [
        ("runtime-entailment", "supports"),
        ("runtime-contradiction", "contradicts"),
        ("runtime-neutral", "neutral"),
        ("runtime-qualifying", "qualifies"),
        ("runtime-unverified", "unverified"),
    ],
)
def test_runtime_nli_mapping_has_five_relation_outcomes(case_id: str, expected: str):
    case = next(case for case in load_cases() if case["id"] == case_id)
    item = build_evidence(case)
    dumped = item.model_dump()

    if case_id != "runtime-unverified":
        assert dumped["verification"]["runtime_label_mapping"] is not None
    assert dumped["verification"]["suggested_relation"] == expected
    assert set(dumped["quality_explanations"]) >= {
        "authority",
        "recency",
        "freshness",
        "specificity",
        "segment_fit",
        "independence",
        "behavioral_proximity",
    }


def test_ambiguous_and_failed_verification_need_review_without_fabrication():
    cases = {case["id"]: case for case in load_cases()}

    ambiguous = build_evidence(cases["ambiguous"]).model_dump()
    failed = build_evidence(cases["failed"]).model_dump()

    assert ambiguous["verification"]["status"] == "ambiguous"
    assert ambiguous["verification"]["suggested_relation"] is None
    assert "ambiguous" in ambiguous["verification"]["relation_reason"].lower()
    assert failed["verification"]["status"] == "failed"
    assert failed["verification"]["suggested_relation"] is None


def test_duplicate_syndication_and_genuine_contradiction_contract():
    case = next(case for case in load_cases() if case["id"] == "runtime-contradiction")
    repeated = build_evidence(
        case,
        duplicate_count=4,
        independence_group="press-release-group",
        dedup={
            "duplicate_of_id": "EV-ORIGINAL",
            "occurrence_count": 4,
            "independence_group": "press-release-group",
            "syndicated": True,
        },
    ).model_dump()

    independent = build_evidence(
        case,
        independence_group="source-independent",
        dedup={
            "duplicate_of_id": None,
            "occurrence_count": 1,
            "independence_group": "source-independent",
            "syndicated": False,
        },
        contradiction_group={
            "group_id": "CG-001",
            "is_genuine": True,
            "explanation": "Independent sources disagree about mandatory approval.",
        },
    ).model_dump()

    repeat_group = build_evidence(
        case,
        contradiction_group={
            "group_id": "CG-002",
            "is_genuine": False,
            "explanation": "The repeated passages originate from the same syndicated claim.",
        },
    ).model_dump()

    assert repeated["dedup"]["occurrence_count"] == 4
    assert repeated["dedup"]["syndicated"] is True
    assert independent["contradiction_group"]["is_genuine"] is True
    assert repeat_group["contradiction_group"]["is_genuine"] is False


def test_segment_caveat_priority_axes_and_no_aggregate_score():
    case = next(case for case in load_cases() if case["id"] == "runtime-entailment")
    item = build_evidence(
        case,
        segment_caveat={
            "mismatched": True,
            "explanation": "The passage describes enterprise teams, not mid-market DevOps.",
        },
        priority_assessment={
            "impact_if_wrong": "high",
            "evidence_sufficiency": "low",
            "ease_of_reversal": "medium",
            "reason": "Failure would materially change the decision and evidence is incomplete.",
        },
    ).model_dump()

    assert item["segment_caveat"]["mismatched"] is True
    priority = item["priority_assessment"]
    assert set(priority) == {
        "impact_if_wrong",
        "evidence_sufficiency",
        "ease_of_reversal",
        "reason",
    }
    assert set(priority).isdisjoint({"score", "viability_score", "probability"})


def test_human_override_is_preserved_separately():
    case = next(case for case in load_cases() if case["id"] == "runtime-contradiction")
    item = build_evidence(
        case,
        relation_suggestion="contradicts",
        relation_reason="Model suggested contradiction.",
        human_relation="qualifies",
        effective_relation="qualifies",
        review_status="edited",
        human_note="This only qualifies automatic rollback, not all remediation.",
        reviewed_by="founder",
    ).model_dump()

    assert item["relation_suggestion"] == "contradicts"
    assert item["human_relation"] == "qualifies"
    assert item["effective_relation"] == "qualifies"
    assert item["review_status"] == "edited"


class _FakeConfig:
    def __init__(self, id2label):
        self.id2label = id2label


class _FakeCrossEncoder:
    def __init__(self, scores, id2label):
        self.config = _FakeConfig(id2label)
        self._scores = scores

    def predict(self, pairs):
        assert pairs == [["The passage", "The hypothesis"]]
        return [self._scores]


def test_runtime_label_mapping_without_weight_download():
    model = _FakeCrossEncoder(
        [0.05, 0.90, 0.05],
        {0: "neutral", 1: "contradiction", 2: "entailment"},
    )

    result = verify_nli_pair(
        model,
        "cross-encoder/nli-deberta-v3-small",
        "test-revision",
        "The hypothesis",
        "The passage",
    )

    assert result["status"] == "verified"
    assert result["runtime_label_mapping"] == {
        "0": "neutral",
        "1": "contradiction",
        "2": "entailment",
    }
    assert result["raw_label"] == "contradiction"
    assert result["suggested_relation"] == "contradicts"


def test_ambiguous_margin_is_never_forced_to_a_relation():
    model = _FakeCrossEncoder(
        [0.44, 0.56, 0.00],
        {0: "entailment", 1: "contradiction", 2: "neutral"},
    )

    result = verify_nli_pair(
        model,
        "cross-encoder/nli-deberta-v3-small",
        None,
        "The hypothesis",
        "The passage",
    )

    assert result["status"] == "ambiguous"
    assert result["suggested_relation"] is None
    assert "human review" in result["relation_reason"].lower()


def test_numeric_index_mapping_is_not_hardcoded():
    model = _FakeCrossEncoder(
        [0.05, 0.05, 0.90],
        {0: "LABEL_NEUTRAL", 1: "LABEL_ENTAILMENT", 2: "LABEL_CONTRADICTION"},
    )

    result = verify_nli_pair(
        model,
        "runtime-model",
        "runtime-revision",
        "The hypothesis",
        "The passage",
    )

    assert result["status"] == "verified"
    assert result["runtime_label_mapping"]["2"] == "LABEL_CONTRADICTION"
    assert result["suggested_relation"] == "contradicts"


def test_unavailable_loader_is_distinct_from_inference_failure():
    unavailable = build_evidence(
        next(case for case in load_cases() if case["id"] == "runtime-unverified")
    ).model_dump()
    failed = build_evidence(
        next(case for case in load_cases() if case["id"] == "failed")
    ).model_dump()

    assert unavailable["verification"]["status"] == "unavailable"
    assert failed["verification"]["status"] == "failed"


def evidence_record_for_contradiction(
    relation: str,
    group: str,
    segment: str,
    duplicate_count: int = 1,
):
    return SimpleNamespace(
        human_relation=None,
        relation_suggestion=relation,
        independence_group=group,
        metadata_json={"segment": segment},
        duplicate_count=duplicate_count,
    )


def test_genuine_contradiction_requires_distinct_independent_matching_scope():
    left = evidence_record_for_contradiction(
        "supports", "source-a", "mid-market devops"
    )
    right = evidence_record_for_contradiction(
        "contradicts", "source-b", "mid-market devops"
    )

    pairs = build_genuine_contradiction_pairs([left, right])

    assert len(pairs) == 1
    assert pairs[0][0] is left
    assert pairs[0][1] is right


@pytest.mark.parametrize(
    "right_relation,right_group,right_segment,right_duplicates",
    [
        ("supports", "source-b", "mid-market devops", 1),
        ("contradicts", "source-a", "mid-market devops", 1),
        ("contradicts", "source-b", "enterprise sre", 1),
        ("contradicts", "source-b", "mid-market devops", 3),
    ],
)
def test_non_genuine_contradiction_cases(
    right_relation: str,
    right_group: str,
    right_segment: str,
    right_duplicates: int,
):
    left = evidence_record_for_contradiction(
        "supports", "source-a", "mid-market devops"
    )
    right = evidence_record_for_contradiction(
        right_relation,
        right_group,
        right_segment,
        right_duplicates,
    )

    assert build_genuine_contradiction_pairs([left, right]) == []


@pytest_asyncio.fixture
async def api_client(tmp_path: Path):
    engine = build_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'verification.db'}")
    await init_db(engine)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    application = create_app()

    async def override_get_db():
        async with session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=application)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client

    await engine.dispose()


@pytest.mark.asyncio
async def test_verify_route_contract_and_decision_not_found(api_client: AsyncClient):
    response = await api_client.post(
        "/api/decisions/DEC-MISSING/evidence/verify",
        json={},
    )

    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "DECISION_NOT_FOUND"


@pytest.mark.asyncio
async def test_verify_route_run_not_found(api_client: AsyncClient):
    created = await api_client.post(
        "/api/decisions",
        json={
            "title": "Verification route fixture",
            "brief": {
                "company_context": "Test company",
                "proposed_decision": "Launch AI incident remediation.",
                "target_segment": "Mid-market DevOps",
                "desired_outcome": "Reduce MTTR.",
                "constraints": "Human approval.",
                "known_evidence": "Annotated fixture only.",
                "decision_type": "feature_rollout",
            },
        },
    )
    assert created.status_code == 201
    decision_id = created.json()["decision_id"]

    response = await api_client.post(
        f"/api/decisions/{decision_id}/evidence/verify",
        json={"run_id": "RUN-MISSING"},
    )

    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "RESEARCH_RUN_NOT_FOUND"


@pytest.mark.asyncio
async def test_verify_is_idempotent_and_preserves_human_override(tmp_path: Path):
    engine = build_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'override.db'}")
    await init_db(engine)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        decision = DecisionRecord(
            decision_id="DEC-OVERRIDE",
            title="Override fixture",
            status="confirmed",
            target_segment="Mid-market DevOps",
            proposed_decision="Launch AI incident remediation.",
            confirmed_at=datetime.now(UTC),
        )
        investigation = InvestigationRecord(
            investigation_id="INV-OVERRIDE",
            decision_id=decision.decision_id,
            status="completed",
            current_stage="S4_evidence_normalizer",
        )
        hypothesis = HypothesisRecord(
            id="HYP-OVERRIDE",
            investigation_id=investigation.investigation_id,
            decision_id=decision.decision_id,
            hypothesis_id="H-001",
            position=1,
            statement="AI remediation remains under human approval.",
            why_it_matters="Approval protects operators.",
            supporting_evidence_needed_json=["Human approval evidence"],
            disconfirming_evidence_needed_json=["Automatic rollout evidence"],
            falsifier="The product requires no approval.",
            rationale="Approval scope is material.",
            uncertainty="Public claims are mixed.",
            impact_if_false="high",
            evidence_uncertainty="medium",
            reversibility="medium",
            status="untested",
        )
        run = ResearchRunRecord(
            run_id="RUN-OVERRIDE",
            investigation_id=investigation.investigation_id,
            decision_id=decision.decision_id,
            status="completed",
            current_stage="S4_evidence_normalizer",
            budget_json={
                "max_hypotheses": 7,
                "max_sources_per_hypothesis": 6,
                "max_total_fetched_pages": 20,
                "request_timeout_seconds": 30,
            },
            usage_json={
                "hypotheses_planned": 1,
                "queries_planned": 2,
                "pages_fetched": 1,
                "candidates_retrieved": 1,
                "candidates_kept": 1,
                "duplicates_collapsed": 0,
            },
        )
        plan = ResearchQueryPlanRecord(
            plan_id="PLN-OVERRIDE",
            run_id=run.run_id,
            investigation_id=investigation.investigation_id,
            decision_id=decision.decision_id,
            hypothesis_id="H-001",
            branch="supporting",
            query_text="Human approval evidence",
            target_adapters_json=["official_docs"],
            rationale="Test the approval scope.",
        )
        candidate = EvidenceCandidateRecord(
            candidate_id="EVC-OVERRIDE",
            run_id=run.run_id,
            investigation_id=investigation.investigation_id,
            decision_id=decision.decision_id,
            hypothesis_id="H-001",
            plan_id=plan.plan_id,
            branch="supporting",
            source_type="official_docs",
            source_name="Override fixture source",
            canonical_url="https://example.test/override",
            locator="section:1",
            excerpt="The product requires mandatory human approval.",
            content_hash="override-fixture-hash",
            independence_group="host:example.test",
            duplicate_count=1,
            bm25_score=1.0,
            is_synthetic=True,
            metadata_json={"segment": "Mid-market DevOps"},
        )
        session.add_all([decision, investigation, hypothesis])
        await session.commit()
        session.add(run)
        await session.commit()
        session.add(plan)
        await session.commit()
        session.add(candidate)
        await session.commit()

        await sync_evidence_from_run_service(
            session,
            decision.decision_id,
            SyncEvidenceRequest(run_id=run.run_id),
        )
        record = (
            await session.execute(
                select(EvidenceRecord).where(
                    EvidenceRecord.decision_id == decision.decision_id
                )
            )
        ).scalar_one()
        record.review_status = "edited"
        record.human_relation = "qualifies"
        record.human_note = "Only applies to this deployment."
        await session.commit()

        fake_model = _FakeCrossEncoder(
            [0.05, 0.90, 0.05],
            {0: "neutral", 1: "contradiction", 2: "entailment"},
        )

        first = await verify_evidence_from_run_service(
            session,
            decision.decision_id,
            SyncEvidenceRequest(run_id=run.run_id),
            loader=lambda _model_id, _revision: fake_model,
        )
        second = await verify_evidence_from_run_service(
            session,
            decision.decision_id,
            SyncEvidenceRequest(run_id=run.run_id),
            loader=lambda _model_id, _revision: fake_model,
        )

        item = next(
            item for item in second.items
            if item.evidence_id == first.items[0].evidence_id
        )
        assert item.review_status == "edited"
        assert item.human_relation == "qualifies"
        assert item.effective_relation == "qualifies"
        assert item.human_note == "Only applies to this deployment."

        count = len(
            (
                await session.execute(
                    select(EvidenceRecord).where(
                        EvidenceRecord.decision_id == decision.decision_id
                    )
                )
            ).scalars().all()
        )
        assert count == 1

    await engine.dispose()
