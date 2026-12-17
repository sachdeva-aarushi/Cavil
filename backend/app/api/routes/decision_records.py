from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.decision_record import DecisionRecordExportResponse
from app.services.decision_record_export import (
    DecisionRecordNotConfirmedError,
    DecisionRecordNotFoundError,
    ExperimentForExportNotFoundError,
    ExperimentNotApprovedForExportError,
    export_decision_record_service,
)

router = APIRouter(prefix="/api/decisions", tags=["decision-records"])
DbSession = Annotated[AsyncSession, Depends(get_db)]


@router.get("/{decision_id}/export", response_model=DecisionRecordExportResponse)
async def export_decision_record(
    decision_id: str,
    db: DbSession,
    experiment_id: Annotated[str, Query(min_length=1)],
) -> DecisionRecordExportResponse:
    """Export the confirmed decision dossier for one explicitly approved experiment."""
    try:
        return await export_decision_record_service(db, decision_id, experiment_id)
    except DecisionRecordNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "DECISION_NOT_FOUND",
                "message": str(exc),
                "decision_id": exc.decision_id,
            },
        ) from exc
    except ExperimentForExportNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "EXPERIMENT_NOT_FOUND",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
    except DecisionRecordNotConfirmedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "DECISION_NOT_CONFIRMED",
                "message": str(exc),
                "decision_id": exc.decision_id,
            },
        ) from exc
    except ExperimentNotApprovedForExportError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPERIMENT_NOT_APPROVED",
                "message": str(exc),
                "experiment_id": exc.experiment_id,
            },
        ) from exc
