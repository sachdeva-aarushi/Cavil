from __future__ import annotations

from typing import Annotated

from fastapi import (
    APIRouter,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas.source import (
    AddUrlSourceRequest,
    CsvPreviewResponse,
    DatasetType,
    SourceDetailResponse,
    SourceListResponse,
    SyntheticDemoRequest,
)
from app.services.brief_intake import BriefNotConfirmedError, DecisionNotFoundError
from app.services.csv_ingestion import CsvValidationError
from app.services.source_ingestion import (
    SourceNotFoundError,
    SourceNotRetryableError,
    delete_source_service,
    get_source_detail_service,
    ingest_csv_for_decision_service,
    ingest_synthetic_demo_service,
    ingest_url_for_decision_service,
    list_sources_for_decision_service,
    preview_csv_for_decision_service,
    retry_url_source_service,
)
from app.services.url_safety import InvalidUrlError, SsrfBlockedError

router = APIRouter(tags=["sources"])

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


def _raise_source_not_found(exc: SourceNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "SOURCE_NOT_FOUND",
            "message": str(exc),
            "source_id": exc.source_id,
        },
    ) from exc


def _raise_brief_not_confirmed(exc: BriefNotConfirmedError) -> None:
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "BRIEF_NOT_CONFIRMED",
            "message": "Evidence ingestion is blocked until the founder confirms the Decision Brief.",
            "decision_id": exc.decision_id,
            "status": exc.status,
            "missing_fields": [item.model_dump() for item in exc.missing_fields],
        },
    ) from exc


def _raise_csv_error(exc: CsvValidationError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={
            "code": exc.code,
            "message": exc.message,
            **exc.details,
        },
    ) from exc


@router.post(
    "/api/decisions/{decision_id}/sources/csv/preview",
    response_model=CsvPreviewResponse,
)
async def preview_csv_source(
    decision_id: str,
    db: DbSession,
    file: Annotated[UploadFile, File()],
    dataset_type: Annotated[DatasetType | None, Form()] = None,
) -> CsvPreviewResponse:
    """Inspect a CSV file and return schema preview, suggested mapping, and warnings."""
    raw_bytes = await file.read()
    try:
        return await preview_csv_for_decision_service(
            db,
            decision_id,
            raw_bytes=raw_bytes,
            filename=file.filename or "upload.csv",
            dataset_type=dataset_type,
            content_type=file.content_type,
        )
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        _raise_brief_not_confirmed(exc)
    except CsvValidationError as exc:
        _raise_csv_error(exc)


@router.post(
    "/api/decisions/{decision_id}/sources/csv",
    response_model=SourceDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def ingest_csv_source(
    decision_id: str,
    db: DbSession,
    file: Annotated[UploadFile, File()],
    dataset_type: Annotated[DatasetType, Form()],
    column_mapping: Annotated[str | None, Form()] = None,
    dataset_name: Annotated[str | None, Form()] = None,
    is_synthetic: Annotated[bool, Form()] = False,
) -> SourceDetailResponse:
    """Validate and persist an internal CSV dataset without dropping rows or inventing IDs."""
    raw_bytes = await file.read()
    try:
        return await ingest_csv_for_decision_service(
            db,
            decision_id,
            raw_bytes=raw_bytes,
            filename=file.filename or "upload.csv",
            dataset_type=dataset_type,
            column_mapping=column_mapping,
            dataset_name=dataset_name,
            is_synthetic=is_synthetic,
            content_type=file.content_type,
        )
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        _raise_brief_not_confirmed(exc)
    except CsvValidationError as exc:
        _raise_csv_error(exc)


@router.post(
    "/api/decisions/{decision_id}/sources/synthetic-demo",
    response_model=SourceListResponse,
    status_code=status.HTTP_201_CREATED,
)
async def ingest_synthetic_demo_sources(
    decision_id: str,
    db: DbSession,
    payload: Annotated[SyntheticDemoRequest | None, Body()] = None,
) -> SourceListResponse:
    """Load Northstar Deploy synthetic CSV fixtures through the standard ingestion pipeline."""
    try:
        return await ingest_synthetic_demo_service(
            db,
            decision_id,
            dataset_types=payload.dataset_types if payload else None,
        )
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        _raise_brief_not_confirmed(exc)


@router.post(
    "/api/decisions/{decision_id}/sources/url",
    response_model=SourceDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def ingest_url_source(
    decision_id: str,
    payload: AddUrlSourceRequest,
    db: DbSession,
) -> SourceDetailResponse:
    """Fetch, validate (SSRF-safe), canonicalize, and persist a public source URL."""
    try:
        return await ingest_url_for_decision_service(
            db,
            decision_id,
            url=payload.url,
            source_type=payload.source_type,
            name=payload.name,
        )
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        _raise_brief_not_confirmed(exc)
    except SsrfBlockedError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "SSRF_BLOCKED",
                "message": str(exc),
            },
        ) from exc
    except InvalidUrlError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "INVALID_URL",
                "message": str(exc),
            },
        ) from exc


@router.get(
    "/api/decisions/{decision_id}/sources",
    response_model=SourceListResponse,
)
async def list_decision_sources(
    decision_id: str,
    db: DbSession,
) -> SourceListResponse:
    """List all internal CSV and public URL sources attached to a decision."""
    try:
        return await list_sources_for_decision_service(db, decision_id)
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)


@router.get(
    "/api/sources/{source_id}",
    response_model=SourceDetailResponse,
)
async def get_source_detail(
    source_id: str,
    db: DbSession,
    rows_limit: Annotated[int, Query(ge=1, le=500)] = 100,
    rows_offset: Annotated[int, Query(ge=0)] = 0,
) -> SourceDetailResponse:
    """Retrieve persisted source metadata, column mapping, rows, and URL passages."""
    try:
        return await get_source_detail_service(
            db,
            source_id,
            rows_limit=rows_limit,
            rows_offset=rows_offset,
        )
    except SourceNotFoundError as exc:
        _raise_source_not_found(exc)


@router.post(
    "/api/sources/{source_id}/retry",
    response_model=SourceDetailResponse,
)
async def retry_url_source(
    source_id: str,
    db: DbSession,
) -> SourceDetailResponse:
    """Retry fetching a persisted public URL source."""
    try:
        return await retry_url_source_service(db, source_id)
    except SourceNotFoundError as exc:
        _raise_source_not_found(exc)
    except DecisionNotFoundError as exc:
        _raise_decision_not_found(exc)
    except BriefNotConfirmedError as exc:
        _raise_brief_not_confirmed(exc)
    except SourceNotRetryableError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "SOURCE_NOT_RETRYABLE",
                "message": str(exc),
                "source_id": exc.source_id,
            },
        ) from exc
    except SsrfBlockedError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "SSRF_BLOCKED",
                "message": str(exc),
            },
        ) from exc
    except InvalidUrlError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "INVALID_URL",
                "message": str(exc),
            },
        ) from exc


@router.delete(
    "/api/sources/{source_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_source(
    source_id: str,
    db: DbSession,
) -> Response:
    """Delete a persisted source and cascade its rows/passages."""
    try:
        await delete_source_service(db, source_id)
    except SourceNotFoundError as exc:
        _raise_source_not_found(exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
