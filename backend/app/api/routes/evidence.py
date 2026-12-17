from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.evidence import (
    EvidenceItem,
    EvidenceMatrixResponse,
    ReviewEvidenceRequest,
    ReviewStatus,
    SyncEvidenceRequest,
)
from app.schemas.research import ResearchBranch
from app.services.brief_intake import BriefNotConfirmedError, DecisionNotFoundError
from app.services.evidence_verification import verify_evidence_from_run_service
from app.services.evidence_workspace import (
    EvidenceNotFoundError,
    get_decision_evidence_matrix,
    review_evidence_service,
    sync_evidence_from_run_service,
)
from app.services.research import ResearchRunNotFoundError

router = APIRouter(tags=["evidence"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


def _raise_decision_not_found(exc: DecisionNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "DECISION_NOT_FOUND",
            "message": str(exc),
            "decision_id": exc.decision_id,
        },
    ) from exc


def _raise_run_not_found(exc: ResearchRunNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "RESEARCH_RUN_NOT_FOUND",
            "message": str(exc),
            "run_id": exc.run_id,
        },
    ) from exc


@router.get(
    "/api/decisions/{decision_id}/evidence",
    response_model=EvidenceMatrixResponse,
)
async def get_decision_evidence(
    decision_id: str,
    db: DbSession,
    hypothesis_id: Annotated[str | None, Query()] = None,
    source_type: Annotated[str | None, Query()] = None,
    review_status: Annotated[ReviewStatus | None, Query()] = None,
    branch: Annotated[ResearchBranch | None, Query()] = None,
    run_id: Annotated[str | None, Query()] = None,
) -> EvidenceMatrixResponse:
    """Return hypothesis-grouped evidence matrix for a decision's latest or target research run."""
    try:
        return await get_decision_evidence_matrix(
            db,
            decision_id,
            hypothesis_id=hypothesis_id,
            source_type=source_type,
            review_status=review_status,
            branch=branch,
            run_id=run_id,
        )
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except ResearchRunNotFoundError as exc:
        _raise_run_not_found(exc)


@router.post(
    "/api/decisions/{decision_id}/evidence/sync",
    response_model=EvidenceMatrixResponse,
)
async def sync_decision_evidence(
    decision_id: str,
    db: DbSession,
    payload: Annotated[SyncEvidenceRequest | None, Body()] = None,
) -> EvidenceMatrixResponse:
    """Idempotently materialize evidence candidates from a research run without overwriting reviews."""
    try:
        return await sync_evidence_from_run_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except ResearchRunNotFoundError as exc:
        _raise_run_not_found(exc)


@router.post(
    "/api/decisions/{decision_id}/evidence/verify",
    response_model=EvidenceMatrixResponse,
)
async def verify_decision_evidence(
    decision_id: str,
    db: DbSession,
    payload: Annotated[SyncEvidenceRequest | None, Body()] = None,
) -> EvidenceMatrixResponse:
    """Locally verify materialized evidence; never overwrites a human override."""
    try:
        return await verify_evidence_from_run_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except ResearchRunNotFoundError as exc:
        _raise_run_not_found(exc)


@router.patch(
    "/api/evidence/{evidence_id}",
    response_model=EvidenceItem,
)
async def review_evidence(
    evidence_id: str,
    payload: ReviewEvidenceRequest,
    db: DbSession,
) -> EvidenceItem:
    """Persist human evidence adjudication while keeping original model suggestion intact."""
    try:
        return await review_evidence_service(db, evidence_id, payload)
    except EvidenceNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "EVIDENCE_NOT_FOUND",
                "message": str(exc),
                "evidence_id": exc.evidence_id,
            },
        ) from exc
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "BRIEF_NOT_CONFIRMED",
                "message": "Human evidence review is blocked until the founder confirms the Decision Brief.",
                "decision_id": exc.decision_id,
                "status": exc.status,
                "missing_fields": [item.model_dump() for item in exc.missing_fields],
            },
        ) from exc
