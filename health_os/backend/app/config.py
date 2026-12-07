from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

HEALTH_OS_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST_DIR = HEALTH_OS_ROOT / "frontend" / "dist"
DEFAULT_SQLITE_PATH = HEALTH_OS_ROOT / "backend" / "health_os_dev.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(HEALTH_OS_ROOT / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    dev_bot_token: str = ""
    bot_token: str = ""
    telegram_bot_username: str = ""
    mini_app_url: str = "http://localhost:5173"
    database_url: str = ""
    app_secret_key: str = "medlab-health-os-dev-secret-change-in-prod"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-flash-latest"
    anthropic_api_key: str = ""
    claude_api_key: str = ""
    claude_model: str = "claude-haiku-5-5"
    cron_secret: str = "health-os-cron-secret"
    port: int = 10000

    @property
    def effective_bot_token(self) -> str:
        for candidate in (self.dev_bot_token, self.bot_token):
            cleaned = (candidate or "").strip()
            if cleaned and "REPLACE_WITH" not in cleaned:
                return cleaned
        return ""

    @property
    def effective_anthropic_key(self) -> str:
        return (self.anthropic_api_key or self.claude_api_key or "").strip()

    @property
    def is_postgres(self) -> bool:
        raw = (self.database_url or "").strip()
        if not raw or "ep-example" in raw:
            return False
        return raw.startswith(("postgres://", "postgresql://", "postgresql+asyncpg://"))

    def sqlalchemy_url_and_args(self) -> tuple[str, dict]:
        """Нормализует Neon PostgreSQL URL под asyncpg (ssl=require) либо возвращает локальный SQLite."""
        raw = (self.database_url or "").strip()
        if not self.is_postgres:
            return f"sqlite+aiosqlite:///{DEFAULT_SQLITE_PATH.as_posix()}", {}

        if raw.startswith("postgres://"):
            raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
        elif raw.startswith("postgresql://"):
            raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]

        parts = urlsplit(raw)
        # asyncpg не принимает libpq-параметры sslmode / channel_binding в строке запроса
        filtered_query = [
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if k.lower() not in {"sslmode", "channel_binding"}
        ]
        clean_url = urlunsplit(
            (parts.scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
        )
        return clean_url, {"ssl": "require", "timeout": 15, "command_timeout": 20}


settings = Settings()
