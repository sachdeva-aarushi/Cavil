from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.experiment import (
    ExperimentApprovalRequest,
    ExperimentCreateRequest,
    ExperimentListResponse,
    ExperimentPatchRequest,
    ExperimentResponse,
)
from app.services.experiment_compiler import (
    DecisionNotConfirmedError,
    ExperimentAlreadyApprovedError,
    ExperimentDecisionNotFoundError,
    ExperimentInvestigationNotFoundError,
    ExperimentNotFoundError,
    ExperimentNotReadyError,
    ExperimentRunNotFoundError,
    ExperimentTerminalStateError,
    approve_experiment_service,
    compile_experiment_service,
    get_experiment_service,
    list_experiments_service,
    patch_experiment_service,
)

router = APIRouter(prefix="/api/decisions", tags=["experiments"])
DbSession = Annotated[AsyncSession, Depends(get_db)]


def _decision_not_found(exc: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "DECISION_NOT_FOUND",
            "message": str(exc),
            "decision_id": getattr(exc, "decision_id", None),
        },
    )


@router.get("/{decision_id}/experiments", response_model=ExperimentListResponse)
async def list_experiments(
    decision_id: str,
    db: DbSession,
) -> ExperimentListResponse:
    try:
        return await list_experiments_service(db, decision_id)
    except ExperimentDecisionNotFoundError as exc:
        raise _decision_not_found(exc) from exc


@router.post(
    "/{decision_id}/experiments",
    response_model=ExperimentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def compile_experiment(
    decision_id: str,
    payload: ExperimentCreateRequest,
    db: DbSession,
) -> ExperimentResponse:
    try:
        return await compile_experiment_service(db, decision_id, payload)
    except ExperimentDecisionNotFoundError as exc:
        raise _decision_not_found(exc) from exc
    except DecisionNotConfirmedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "BRIEF_NOT_CONFIRMED",
                "message": str(exc),
                "decision_id": exc.decision_id,
            },
        ) from exc
    except ExperimentInvestigationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "INVESTIGATION_NOT_FOUND",
                "message": str(exc),
                "investigation_id": exc.investigation_id,
            },
        ) from exc
    except ExperimentRunNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "RESEARCH_RUN_NOT_FOUND",
                "message": str(exc),
                "run_id": exc.run_id,
            },
        ) from exc


@router.get(
    "/{decision_id}/experiments/{experiment_id}",
    response_model=ExperimentResponse,
)
async def get_experiment(
    decision_id: str,
    experiment_id: str,
    db: DbSession,
) -> ExperimentResponse:
    try:
        return await get_experiment_service(db, decision_id, experiment_id)
    except ExperimentDecisionNotFoundError as exc:
        raise _decision_not_found(exc) from exc
    except ExperimentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "EXPERIMENT_NOT_FOUND",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc


@router.patch(
    "/{decision_id}/experiments/{experiment_id}",
    response_model=ExperimentResponse,
)
async def patch_experiment(
    decision_id: str,
    experiment_id: str,
    payload: ExperimentPatchRequest,
    db: DbSession,
) -> ExperimentResponse:
    try:
        return await patch_experiment_service(db, decision_id, experiment_id, payload)
    except ExperimentDecisionNotFoundError as exc:
        raise _decision_not_found(exc) from exc
    except ExperimentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "EXPERIMENT_NOT_FOUND",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
    except ExperimentAlreadyApprovedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_ALREADY_APPROVED",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
    except ExperimentTerminalStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_TERMINAL_STATE",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
                "status": exc.state,
            },
        ) from exc


@router.post(
    "/{decision_id}/experiments/{experiment_id}/approve",
    response_model=ExperimentResponse,
)
async def approve_experiment(
    decision_id: str,
    experiment_id: str,
    payload: ExperimentApprovalRequest,
    db: DbSession,
) -> ExperimentResponse:
    try:
        return await approve_experiment_service(
            db,
            decision_id,
            experiment_id,
            payload,
        )
    except ExperimentDecisionNotFoundError as exc:
        raise _decision_not_found(exc) from exc
    except ExperimentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "EXPERIMENT_NOT_FOUND",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
    except ExperimentAlreadyApprovedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_ALREADY_APPROVED",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
    except ExperimentTerminalStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_TERMINAL_STATE",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
                "status": exc.state,
            },
        ) from exc
    except ExperimentNotReadyError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_APPROVAL_BLOCKED",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
                "approval_blockers": [item.model_dump() for item in exc.blockers],
            },
        ) from exc
