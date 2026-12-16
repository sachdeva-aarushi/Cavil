from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.investigation import InvestigationResponse
from app.services.decision_interpreter import (
    InvestigationNotFoundError,
    get_investigation_service,
)

router = APIRouter(prefix="/api/investigations", tags=["investigations"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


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
