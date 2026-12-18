from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.chat import ChatConverseRequest, ChatConverseResponse
from app.schemas.decision import (
    AddMessageRequest,
    ConfirmDecisionRequest,
    CreateDecisionRequest,
    DecisionDetailResponse,
    DecisionListResponse,
    RestartDecisionRequest,
    UpdateDecisionRequest,
)
from app.schemas.investigation import InvestigationListResponse, InvestigationResponse
from app.services.brief_intake import (
    BriefIncompleteError,
    BriefNotConfirmedError,
    DecisionNotFoundError,
    add_message_service,
    confirm_decision_service,
    create_decision_service,
    delete_decision_service,
    get_decision_service,
    list_decisions_service,
    restart_decision_service,
    update_decision_service,
)
from app.services.chat_assistant import converse_service
from app.services.decision_interpreter import (
    list_investigations_for_decision_service,
    run_decision_interpreter_service,
)

router = APIRouter(prefix="/api/decisions", tags=["decisions"])
chat_router = APIRouter(prefix="/api/chat", tags=["chat"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


def _raise_not_found(exc: DecisionNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "DECISION_NOT_FOUND",
            "message": str(exc),
            "decision_id": exc.decision_id,
        },
    ) from exc


@router.post(
    "",
    response_model=DecisionDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_decision(
    db: DbSession,
    payload: Annotated[CreateDecisionRequest | None, Body()] = None,
) -> DecisionDetailResponse:
    """Create a new decision brief from an initial prompt or structured fields."""
    return await create_decision_service(db, payload or CreateDecisionRequest())


@router.get("", response_model=DecisionListResponse)
async def list_decisions(db: DbSession) -> DecisionListResponse:
    """List persisted decision briefs."""
    return await list_decisions_service(db)


@router.get("/{decision_id}", response_model=DecisionDetailResponse)
async def get_decision(
    decision_id: str,
    db: DbSession,
) -> DecisionDetailResponse:
    """Retrieve a single decision brief and its intake thread."""
    try:
        return await get_decision_service(db, decision_id)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)


@router.post("/{decision_id}/messages", response_model=DecisionDetailResponse)
async def add_decision_message(
    decision_id: str,
    payload: AddMessageRequest,
    db: DbSession,
) -> DecisionDetailResponse:
    """Append a founder intake message and update missing-field extraction."""
    try:
        return await add_message_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)


@router.patch("/{decision_id}", response_model=DecisionDetailResponse)
async def update_decision(
    decision_id: str,
    payload: UpdateDecisionRequest,
    db: DbSession,
) -> DecisionDetailResponse:
    """Apply inline edits to decision title or brief fields."""
    try:
        return await update_decision_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)


@router.post("/{decision_id}/confirm", response_model=DecisionDetailResponse)
async def confirm_decision(
    decision_id: str,
    db: DbSession,
    payload: Annotated[ConfirmDecisionRequest | None, Body()] = None,
) -> DecisionDetailResponse:
    """Confirm the Decision Brief so downstream research can unlock."""
    try:
        return await confirm_decision_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)
    except BriefIncompleteError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "BRIEF_INCOMPLETE",
                "message": str(exc),
                "missing_fields": [item.model_dump() for item in exc.missing_fields],
            },
        ) from exc


@router.post("/{decision_id}/restart", response_model=DecisionDetailResponse)
async def restart_decision(
    decision_id: str,
    db: DbSession,
    payload: Annotated[RestartDecisionRequest | None, Body()] = None,
) -> DecisionDetailResponse:
    """Clear current brief and messages and re-lock the research gate."""
    try:
        return await restart_decision_service(db, decision_id, payload)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)


@router.delete("/{decision_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_decision(
    decision_id: str,
    db: DbSession,
) -> Response:
    """Delete a decision brief and its cascaded messages/events."""
    try:
        await delete_decision_service(db, decision_id)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{decision_id}/investigations",
    response_model=InvestigationResponse,
    status_code=status.HTTP_201_CREATED,
)
async def start_investigation(
    decision_id: str,
    db: DbSession,
) -> InvestigationResponse:
    """Enforce Decision Brief confirmation gate and run Decision Interpreter (S0/S1)."""
    try:
        return await run_decision_interpreter_service(db, decision_id)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)
    except BriefNotConfirmedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "BRIEF_NOT_CONFIRMED",
                "message": "Research is blocked until the founder confirms the Decision Brief.",
                "decision_id": exc.decision_id,
                "status": exc.status,
                "missing_fields": [item.model_dump() for item in exc.missing_fields],
            },
        ) from exc


@router.get("/{decision_id}/investigations", response_model=InvestigationListResponse)
async def list_decision_investigations(
    decision_id: str,
    db: DbSession,
) -> InvestigationListResponse:
    """List persisted investigations for a decision."""
    try:
        return await list_investigations_for_decision_service(db, decision_id)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)


@chat_router.post("/converse", response_model=ChatConverseResponse)
async def chat_converse(
    payload: ChatConverseRequest,
    db: DbSession,
) -> ChatConverseResponse:
    """Handle stage-aware conversational intake, guardrails, and queries without a decision_id."""
    return await converse_service(db, payload, decision_id=None)


@router.post("/{decision_id}/converse", response_model=ChatConverseResponse)
async def decision_converse(
    decision_id: str,
    payload: ChatConverseRequest,
    db: DbSession,
) -> ChatConverseResponse:
    """Handle stage-aware conversational queries and brief clarifications for a decision."""
    try:
        return await converse_service(db, payload, decision_id=decision_id)
    except DecisionNotFoundError as exc:
        _raise_not_found(exc)
