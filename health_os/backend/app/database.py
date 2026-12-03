import logging
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

log = logging.getLogger("health_os.db")


class Base(DeclarativeBase):
    pass


db_url, connect_args = settings.sqlalchemy_url_and_args()

engine_kwargs: dict = {
    "echo": False,
    "connect_args": connect_args,
}
if settings.is_postgres:
    engine_kwargs.update(
        {
            "pool_pre_ping": True,
            "pool_size": 3,
            "max_overflow": 2,
            "pool_recycle": 300,
        }
    )

engine = create_async_engine(db_url, **engine_kwargs)
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def init_models() -> None:
    import app.models  # noqa: F401 — регистрирует таблицы в Base.metadata

    backend_kind = "Neon PostgreSQL (asyncpg, ssl=require)" if settings.is_postgres else "SQLite local fallback (aiosqlite)"
    log.info("Initializing database schema on %s", backend_kind)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
