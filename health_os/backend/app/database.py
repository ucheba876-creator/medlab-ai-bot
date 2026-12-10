import logging
from collections.abc import AsyncGenerator

from sqlalchemy import text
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


async def _ensure_schema_columns(conn) -> None:
    """Мягкая идемпотентная миграция колонок Спринтов 3–5 на живой БД Neon PostgreSQL / SQLite."""
    if settings.is_postgres:
        statements = [
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS telegram_id BIGINT",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS auth_source VARCHAR(24) DEFAULT 'local' NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS daily_rhythm VARCHAR(24) DEFAULT 'standard' NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS height_cm DOUBLE PRECISION",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS weight_kg DOUBLE PRECISION",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS notify_orders BOOLEAN DEFAULT TRUE NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS notify_retest BOOLEAN DEFAULT TRUE NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS notify_evening_checkin BOOLEAN DEFAULT FALSE NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS evening_checkin_time VARCHAR(5) DEFAULT '20:30' NOT NULL",
            "ALTER TABLE ho_users ADD COLUMN IF NOT EXISTS last_evening_notified_date VARCHAR(10)",
            "ALTER TABLE ho_doctor_orders ADD COLUMN IF NOT EXISTS remind_time VARCHAR(5) DEFAULT '09:00' NOT NULL",
            "ALTER TABLE ho_doctor_orders ADD COLUMN IF NOT EXISTS remind_telegram BOOLEAN DEFAULT TRUE NOT NULL",
            "ALTER TABLE ho_doctor_orders ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS sleep_quality VARCHAR(24) DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS sleep_note TEXT DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS stress_state VARCHAR(24) DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS stress_note TEXT DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS nutrition_entries_json TEXT DEFAULT '[]' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS nutrition_text TEXT DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS hydration_level VARCHAR(24) DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS activity_level VARCHAR(24) DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS activity_intensity VARCHAR(16) DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS activity_steps INTEGER DEFAULT 0 NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS activity_note TEXT DEFAULT '' NOT NULL",
            "ALTER TABLE ho_daily_checkins ADD COLUMN IF NOT EXISTS nlp_flags_json TEXT DEFAULT '{}' NOT NULL",
            "CREATE INDEX IF NOT EXISTS ix_ho_users_telegram_id ON ho_users (telegram_id)",
            "UPDATE ho_users SET auth_source = 'demo' WHERE is_demo = TRUE AND auth_source = 'local'",
            (
                "UPDATE ho_users SET telegram_id = id, auth_source = 'telegram' "
                "WHERE telegram_id IS NULL AND is_demo = FALSE AND id < 8000000000000"
            ),
        ]
        for stmt in statements:
            await conn.execute(text(stmt))
    else:
        user_cols_res = await conn.execute(text("PRAGMA table_info(ho_users)"))
        user_cols = {row[1] for row in user_cols_res.fetchall()}
        if "telegram_id" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN telegram_id BIGINT"))
        if "auth_source" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN auth_source VARCHAR(24) DEFAULT 'local' NOT NULL"))
        if "daily_rhythm" not in user_cols:
            await conn.execute(
                text("ALTER TABLE ho_users ADD COLUMN daily_rhythm VARCHAR(24) DEFAULT 'standard' NOT NULL")
            )
        if "height_cm" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN height_cm FLOAT"))
        if "weight_kg" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN weight_kg FLOAT"))
        if "notify_orders" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN notify_orders BOOLEAN DEFAULT 1 NOT NULL"))
        if "notify_retest" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN notify_retest BOOLEAN DEFAULT 1 NOT NULL"))
        if "notify_evening_checkin" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN notify_evening_checkin BOOLEAN DEFAULT 0 NOT NULL"))
        if "evening_checkin_time" not in user_cols:
            await conn.execute(
                text("ALTER TABLE ho_users ADD COLUMN evening_checkin_time VARCHAR(5) DEFAULT '20:30' NOT NULL")
            )
        if "last_evening_notified_date" not in user_cols:
            await conn.execute(text("ALTER TABLE ho_users ADD COLUMN last_evening_notified_date VARCHAR(10)"))

        order_cols_res = await conn.execute(text("PRAGMA table_info(ho_doctor_orders)"))
        order_cols = {row[1] for row in order_cols_res.fetchall()}
        if "remind_time" not in order_cols:
            await conn.execute(
                text("ALTER TABLE ho_doctor_orders ADD COLUMN remind_time VARCHAR(5) DEFAULT '09:00' NOT NULL")
            )
        if "remind_telegram" not in order_cols:
            await conn.execute(
                text("ALTER TABLE ho_doctor_orders ADD COLUMN remind_telegram BOOLEAN DEFAULT 1 NOT NULL")
            )
        if "last_sent_at" not in order_cols:
            await conn.execute(text("ALTER TABLE ho_doctor_orders ADD COLUMN last_sent_at DATETIME"))

        chk_cols_res = await conn.execute(text("PRAGMA table_info(ho_daily_checkins)"))
        chk_cols = {row[1] for row in chk_cols_res.fetchall()}
        sqlite_checkin_additions = [
            ("sleep_quality", "VARCHAR(24) DEFAULT '' NOT NULL"),
            ("sleep_note", "TEXT DEFAULT '' NOT NULL"),
            ("stress_state", "VARCHAR(24) DEFAULT '' NOT NULL"),
            ("stress_note", "TEXT DEFAULT '' NOT NULL"),
            ("nutrition_entries_json", "TEXT DEFAULT '[]' NOT NULL"),
            ("nutrition_text", "TEXT DEFAULT '' NOT NULL"),
            ("hydration_level", "VARCHAR(24) DEFAULT '' NOT NULL"),
            ("activity_level", "VARCHAR(24) DEFAULT '' NOT NULL"),
            ("activity_intensity", "VARCHAR(16) DEFAULT '' NOT NULL"),
            ("activity_steps", "INTEGER DEFAULT 0 NOT NULL"),
            ("activity_note", "TEXT DEFAULT '' NOT NULL"),
            ("nlp_flags_json", "TEXT DEFAULT '{}' NOT NULL"),
        ]
        for col_name, col_def in sqlite_checkin_additions:
            if col_name not in chk_cols:
                await conn.execute(text(f"ALTER TABLE ho_daily_checkins ADD COLUMN {col_name} {col_def}"))


async def init_models() -> None:
    import app.models  # noqa: F401 — регистрирует таблицы в Base.metadata

    backend_kind = "Neon PostgreSQL (asyncpg, ssl=require)" if settings.is_postgres else "SQLite local fallback (aiosqlite)"
    log.info("Initializing database schema on %s", backend_kind)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_columns(conn)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
