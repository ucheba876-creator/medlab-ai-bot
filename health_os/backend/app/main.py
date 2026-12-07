import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
import logging
import os
import secrets
import time

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    create_session_token,
    get_current_user,
    verify_telegram_init_data,
    verify_telegram_login_widget,
)
from app.config import FRONTEND_DIST_DIR, settings
from app.database import AsyncSessionLocal, engine, get_db, init_models
from app.demo_seed import delete_all_user_data, ensure_demo_user, get_user_tz
from app.models import DailyCheckin, DoctorOrder, LabResult, User, XPEvent
from app.routers import coach, dashboard, focus, labs, ml_risks, orders
from app.services.health_logic import (
    AGE_MAX,
    AGE_MIN,
    AGE_RANGE_ERROR_RU,
    DAILY_RHYTHMS,
    is_valid_adult_age,
    normalize_daily_rhythm,
)
from app.services.ml_service import MODEL_ARTIFACT_PATH, get_process_rss_mb, is_ml_loaded, load_ml_bundle

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
log = logging.getLogger("health_os.api")

LOCAL_PROFILE_BASE_ID = 8_000_000_000_000
_resolved_bot_username: str | None = None


async def _get_bot_username() -> str:
    """Возвращает username бота для Telegram Login Widget (из конфига или однократно через Bot API getMe)."""
    global _resolved_bot_username
    configured = (settings.telegram_bot_username or "").strip().lstrip("@")
    if configured:
        return configured
    if _resolved_bot_username is not None:
        return _resolved_bot_username

    token = settings.effective_bot_token
    if not token:
        _resolved_bot_username = ""
        return ""

    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(f"https://api.telegram.org/bot{token}/getMe")
            if resp.status_code == 200:
                body = resp.json()
                uname = str((body.get("result") or {}).get("username") or "").strip().lstrip("@")
                _resolved_bot_username = uname
                return uname
    except Exception:
        # В изолированной сети или офлайне тихо возвращаем пустую строку для fallback-режима
        pass

    _resolved_bot_username = ""
    return ""


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_models()
    if MODEL_ARTIFACT_PATH.exists():
        load_ml_bundle()
        log.info("Loaded NHANES ML models into memory (RSS=%.2f MB)", get_process_rss_mb())
    try:
        yield
    finally:
        await engine.dispose()


app = FastAPI(
    title="MedLab Health OS API",
    version="0.4.1",
    description="Ежедневный помощник по здоровью (Спринт 4 Волна 1 — взрослые нормы 18–50 лет в health_os/)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TelegramAuthRequest(BaseModel):
    init_data: str


class RegisterProfileRequest(BaseModel):
    first_name: str = Field(..., min_length=1, max_length=64)
    gender: str = Field(default="f", pattern="^(f|m)$")
    age: int = Field(default=22)
    daily_rhythm: str = Field(default="standard", pattern="^(gentle|standard|intensive)$")
    lang: str = Field(default="ru", pattern="^(ru|kk)$")
    timezone: str = Field(default="Asia/Almaty", min_length=3, max_length=64)
    allergies: str = Field(default="", max_length=255)


class ProfileSummaryResponse(BaseModel):
    user_id: int
    telegram_id: int | None = None
    auth_source: str = "local"
    first_name: str
    username: str
    lang: str
    gender: str
    age: int
    daily_rhythm: str = "standard"
    allergies: str = ""
    timezone: str
    is_demo: bool
    xp_14d: int
    checkin_days_total: int
    active_orders_count: int
    lab_markers_count: int


def _serialize_user(user: User) -> dict:
    return {
        "user_id": user.id,
        "telegram_id": user.telegram_id,
        "auth_source": user.auth_source or ("demo" if user.is_demo else "local"),
        "first_name": user.first_name,
        "username": user.username,
        "lang": user.lang,
        "gender": user.gender,
        "age": user.age,
        "daily_rhythm": normalize_daily_rhythm(user.daily_rhythm),
        "allergies": user.allergies or "",
        "timezone": user.timezone,
        "is_demo": user.is_demo,
    }


async def _upsert_telegram_user(
    db: AsyncSession,
    tg_uid: int,
    first_name: str,
    username: str = "",
    lang_code: str = "ru",
) -> User:
    """Находит или создаёт единый профиль пользователя по telegram_id (общий для Mini App и Telegram Login Widget)."""
    user = await db.scalar(
        select(User).where(
            or_(User.telegram_id == tg_uid, User.id == tg_uid)
        )
    )
    if not user:
        user = User(
            id=tg_uid,
            telegram_id=tg_uid,
            auth_source="telegram",
            username=username or "",
            first_name=first_name or "Пользователь",
            lang="kk" if (lang_code or "").lower().startswith("kk") else "ru",
            gender="f",
            age=22,
            daily_rhythm="standard",
            timezone="Asia/Almaty",
            is_demo=False,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    else:
        user.telegram_id = tg_uid
        user.auth_source = "telegram"
        user.is_demo = False
        if username:
            user.username = username
        if first_name and user.first_name in ("", "Гость", "Пользователь"):
            user.first_name = first_name
        await db.commit()
        await db.refresh(user)
    return user


@app.api_route("/health", methods=["GET", "HEAD"])
@app.api_route("/api/health", methods=["GET", "HEAD"])
async def healthcheck(request: Request):
    # Для HEAD-пингов UptimeRobot / cron-job.org мгновенно отдаём 200 OK (без 405 и без лишнего пробуждения Neon)
    if request.method == "HEAD":
        return Response(status_code=200)

    db_ok = True
    try:
        async with AsyncSessionLocal() as db:
            await asyncio.wait_for(db.execute(select(1)), timeout=4.0)
    except Exception as exc:
        log.warning("Healthcheck DB probe warning: %s", exc)
        db_ok = False

    return {
        "status": "ok",
        "db_reachable": db_ok,
        "service": "medlab-health-os",
        "database": "neon_postgresql" if settings.is_postgres else "sqlite_local",
        "frontend_built": FRONTEND_DIST_DIR.exists(),
        "ml_models_loaded": is_ml_loaded(),
        "rss_memory_mb": get_process_rss_mb(),
        "render_free_limit_mb": 512,
        "pid": os.getpid(),
    }


@app.get("/api/auth/config")
async def get_auth_config():
    bot_username = await _get_bot_username()
    return {
        "has_bot_token": bool(settings.effective_bot_token),
        "bot_username": bot_username,
        "telegram_widget_enabled": bool(bot_username and settings.effective_bot_token),
        "rhythm_options": list(DAILY_RHYTHMS.values()),
        "age_range": {
            "min": AGE_MIN,
            "max": AGE_MAX,
            "error_message": AGE_RANGE_ERROR_RU,
        },
    }


@app.post("/api/auth/register")
async def register_local_profile(payload: RegisterProfileRequest, db: AsyncSession = Depends(get_db)):
    clean_name = payload.first_name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Укажите имя для создания профиля.")
    if not is_valid_adult_age(payload.age):
        raise HTTPException(status_code=422, detail=AGE_RANGE_ERROR_RU)

    uid = LOCAL_PROFILE_BASE_ID + (int(time.time() * 1000) % 900_000_000_000) * 10 + secrets.randbelow(10)
    while await db.get(User, uid) is not None:
        uid += 1

    user = User(
        id=uid,
        telegram_id=None,
        auth_source="local",
        username="",
        first_name=clean_name,
        lang=payload.lang,
        gender=payload.gender,
        age=payload.age,
        daily_rhythm=normalize_daily_rhythm(payload.daily_rhythm),
        timezone=payload.timezone.strip(),
        allergies=payload.allergies.strip(),
        is_demo=False,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "local", "user": _serialize_user(user)}


@app.post("/api/auth/telegram")
async def auth_telegram(payload: TelegramAuthRequest, db: AsyncSession = Depends(get_db)):
    tg_user = verify_telegram_init_data(payload.init_data, settings.effective_bot_token)
    uid = int(tg_user["id"])
    user = await _upsert_telegram_user(
        db=db,
        tg_uid=uid,
        first_name=tg_user.get("first_name") or "Пользователь",
        username=tg_user.get("username") or "",
        lang_code=tg_user.get("language_code") or "ru",
    )
    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "telegram", "user": _serialize_user(user)}


@app.post("/api/auth/telegram-widget")
@app.post("/api/auth/telegram/login")
async def auth_telegram_widget(request: Request, db: AsyncSession = Depends(get_db)):
    try:
        raw_body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Ожидается JSON с данными Telegram Login.") from exc

    tg_data = verify_telegram_login_widget(raw_body, settings.effective_bot_token)
    uid = int(tg_data["id"])
    user = await _upsert_telegram_user(
        db=db,
        tg_uid=uid,
        first_name=tg_data.get("first_name") or "Пользователь",
        username=tg_data.get("username") or "",
        lang_code="ru",
    )
    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "telegram_widget", "user": _serialize_user(user)}


@app.post("/api/auth/demo")
async def auth_demo(db: AsyncSession = Depends(get_db)):
    demo_user = await ensure_demo_user(db, force_reset=False)
    token = create_session_token(demo_user.id, is_demo=True)
    return {
        "token": token,
        "mode": "demo",
        "synthetic_notice": "Демо-режим использует синтетические данные для знакомства с функциями.",
        "user": _serialize_user(demo_user),
    }


@app.post("/api/auth/demo/reset")
async def reset_demo(db: AsyncSession = Depends(get_db)):
    demo_user = await ensure_demo_user(db, force_reset=True)
    token = create_session_token(demo_user.id, is_demo=True)
    return {"token": token, "mode": "demo", "reset": True, "user": _serialize_user(demo_user)}


@app.get("/api/me", response_model=ProfileSummaryResponse)
async def get_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    tz = get_user_tz(user.timezone)
    window_start = (datetime.now(tz).date() - timedelta(days=13)).isoformat()

    xp_14d = (
        await db.scalar(
            select(func.coalesce(func.sum(XPEvent.xp), 0)).where(
                XPEvent.user_id == user.id,
                XPEvent.date >= window_start,
            )
        )
        or 0
    )
    checkin_days = (
        await db.scalar(select(func.count(DailyCheckin.id)).where(DailyCheckin.user_id == user.id)) or 0
    )
    orders_cnt = (
        await db.scalar(
            select(func.count(DoctorOrder.id)).where(
                DoctorOrder.user_id == user.id,
                DoctorOrder.active.is_(True),
            )
        )
        or 0
    )
    labs_cnt = (
        await db.scalar(
            select(func.count(func.distinct(LabResult.marker_code))).where(LabResult.user_id == user.id)
        )
        or 0
    )

    return ProfileSummaryResponse(
        user_id=user.id,
        telegram_id=user.telegram_id,
        auth_source=user.auth_source or ("demo" if user.is_demo else "local"),
        first_name=user.first_name,
        username=user.username,
        lang=user.lang,
        gender=user.gender,
        age=user.age,
        daily_rhythm=normalize_daily_rhythm(user.daily_rhythm),
        allergies=user.allergies or "",
        timezone=user.timezone,
        is_demo=user.is_demo,
        xp_14d=int(xp_14d),
        checkin_days_total=int(checkin_days),
        active_orders_count=int(orders_cnt),
        lab_markers_count=int(labs_cnt),
    )


@app.delete("/api/me")
async def delete_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await delete_all_user_data(db, user.id)
    return {"deleted": True, "user_id": user.id}


app.include_router(dashboard.router)
app.include_router(orders.router)
app.include_router(focus.router)
app.include_router(ml_risks.router)
app.include_router(coach.router)
app.include_router(labs.router)


# Раздача собранного React SPA (Mini App + браузерная версия) из одного Render-сервиса
if FRONTEND_DIST_DIR.exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    async def serve_spa(full_path: str, request: Request):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        if request.method == "HEAD":
            return Response(status_code=200)
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(FRONTEND_DIST_DIR.resolve())):
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
