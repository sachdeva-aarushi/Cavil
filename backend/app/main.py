from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.decision_records import router as decision_records_router
from app.api.routes.decisions import chat_router, router as decisions_router
from app.api.routes.evidence import router as evidence_router
from app.api.routes.experiments import router as experiments_router
from app.api.routes.health import router as health_router
from app.api.routes.investigations import router as investigations_router
from app.api.routes.sources import router as sources_router
from app.core.config import settings
from app.db.session import init_db


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Initialize persistence tables on application startup."""
    await init_db()
    yield


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application."""
    application = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health_router)
    application.include_router(decisions_router)
    application.include_router(chat_router)
    application.include_router(decision_records_router)
    application.include_router(investigations_router)
    application.include_router(sources_router)
    application.include_router(evidence_router)
    application.include_router(experiments_router)
    return application


app = create_app()
