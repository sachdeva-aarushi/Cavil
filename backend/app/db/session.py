from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy import text

from app.core.config import settings
from app.db.models import Base


def build_async_engine(database_url: str) -> AsyncEngine:
    """Create an async SQLAlchemy engine configured for SQLite when applicable."""
    engine = create_async_engine(
        database_url,
        echo=False,
        future=True,
    )
    if database_url.startswith("sqlite"):

        @event.listens_for(engine.sync_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine: AsyncEngine = build_async_engine(settings.DATABASE_URL)
AsyncSessionLocal: async_sessionmaker[AsyncSession] = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def init_db(target_engine: AsyncEngine | None = None) -> None:
    """Create database tables if they do not exist."""
    active_engine = target_engine or engine
    async with active_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if str(active_engine.url).startswith("sqlite"):
            columns = await conn.run_sync(
                lambda sync_conn: {
                    row[1]
                    for row in sync_conn.execute(text("PRAGMA table_info(evidence_items)"))
                }
            )
            migrations = {
                "verification_json": "TEXT NOT NULL DEFAULT '{}'",
                "dedup_json": "TEXT NOT NULL DEFAULT '{}'",
                "segment_caveat_json": "TEXT",
                "contradiction_group_json": "TEXT",
                "priority_assessment_json": "TEXT",
            }
            for column, declaration in migrations.items():
                if column not in columns:
                    await conn.execute(
                        text(
                            f"ALTER TABLE evidence_items ADD COLUMN {column} {declaration}"
                        )
                    )


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield a transactional async database session."""
    async with AsyncSessionLocal() as session:
        yield session
