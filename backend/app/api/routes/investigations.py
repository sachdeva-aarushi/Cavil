from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.investigation import InvestigationResponse
from app.schemas.research import (
    ResearchRunListResponse,
    ResearchRunRequest,
    ResearchRunResponse,
)
from app.services.brief_intake import BriefNotConfirmedError
from app.services.decision_interpreter import (
    InvestigationNotFoundError,
    get_investigation_service,
)
from app.services.research import (
    ResearchRunNotFoundError,
    get_research_run_service,
    list_research_runs_service,
    run_research_service,
)

router = APIRouter(prefix="/api/investigations", tags=["investigations"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


@router.get("/research-runs/{run_id}", response_model=ResearchRunResponse)
async def get_research_run(
    run_id: str,
    db: DbSession,
) -> ResearchRunResponse:
    """Retrieve a persisted autonomous research run."""
    try:
        return await get_research_run_service(db, run_id)
    except ResearchRunNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "RESEARCH_RUN_NOT_FOUND",
                "message": str(exc),
                "run_id": exc.run_id,
            },
        ) from exc


@router.get("/{investigation_id}", response_model=InvestigationResponse)
async def get_investigation(
    investigation_id: str,
    db: DbSession,
) -> InvestigationResponse:
    """Retrieve a persisted investigation and its decomposed hypotheses."""
    try:
        return await get_investigation_service(db, investigation_id)
    except InvestigationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "INVESTIGATION_NOT_FOUND",
                "message": str(exc),
                "investigation_id": exc.investigation_id,
            },
        ) from exc


@router.post(
    "/{investigation_id}/research",
    response_model=ResearchRunResponse,
    status_code=status.HTTP_201_CREATED,
)
async def start_research_run(
    investigation_id: str,
    db: DbSession,
    payload: Annotated[ResearchRunRequest, Body(default_factory=ResearchRunRequest)],
) -> ResearchRunResponse:
    """Launch bounded autonomous supporting & disconfirming research for an investigation."""
    try:
        return await run_research_service(db, investigation_id, payload)
    except InvestigationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "INVESTIGATION_NOT_FOUND",
                "message": str(exc),
                "investigation_id": exc.investigation_id,
            },
        ) from exc
    except BriefNotConfirmedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "BRIEF_NOT_CONFIRMED",
                "message": str(exc),
                "decision_id": exc.decision_id,
                "missing_fields": exc.missing_fields,
            },
        ) from exc


@router.get("/{investigation_id}/research", response_model=ResearchRunListResponse)
async def list_research_runs(
    investigation_id: str,
    db: DbSession,
) -> ResearchRunListResponse:
    """List persisted research runs for an investigation."""
    try:
        return await list_research_runs_service(db, investigation_id)
    except InvestigationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "INVESTIGATION_NOT_FOUND",
                "message": str(exc),
                "investigation_id": exc.investigation_id,
            },
        ) from exc
