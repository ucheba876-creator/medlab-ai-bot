import asyncio
from contextlib import asynccontextmanager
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
from app.demo_seed import delete_all_user_data, ensure_demo_user
from app.models import DailyCheckin, DoctorOrder, LabResult, User
from app.routers import coach, dashboard, labs, ml_risks, notifications, orders, summary
from app.services.notification_service import notification_scheduler_loop
from app.services.clinical_markers import normalize_lang
from app.services.health_logic import (
    AGE_MAX,
    AGE_MIN,
    compute_bmi,
    compute_bmi_note,
    get_age_range_error,
    get_rhythm_options,
    has_any_checkin_sphere,
    is_valid_adult_age,
    normalize_daily_rhythm,
    normalize_height_cm,
    normalize_weight_kg,
)
from app.services.ml_service import MODEL_ARTIFACT_PATH, get_process_rss_mb, is_ml_loaded, load_ml_bundle

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
log = logging.getLogger("health_os.api")

LOCAL_PROFILE_BASE_ID = 8_000_000_000_000
_resolved_bot_username: str | None = None
_resolved_bot_username_ts: float = 0.0


async def _get_bot_username() -> str:
    """Возвращает username бота без '@' для Telegram Login Widget (из конфига или через Bot API getMe)."""
    global _resolved_bot_username, _resolved_bot_username_ts
    configured = (settings.telegram_bot_username or "").strip().lstrip("@")
    if configured:
        return configured
    # Если уже успешно получили username — кэшируем; если была ошибка/пусто — пробуем повторно через 60 сек
    if _resolved_bot_username:
        return _resolved_bot_username
    if _resolved_bot_username == "" and (time.time() - _resolved_bot_username_ts) < 60.0:
        return ""

    token = settings.effective_bot_token
    if not token:
        _resolved_bot_username = ""
        _resolved_bot_username_ts = time.time()
        return ""

    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(f"https://api.telegram.org/bot{token}/getMe")
            if resp.status_code == 200:
                body = resp.json()
                uname = str((body.get("result") or {}).get("username") or "").strip().lstrip("@")
                _resolved_bot_username = uname
                _resolved_bot_username_ts = time.time()
                return uname
    except Exception:
        # В изолированной сети или офлайне тихо возвращаем пустую строку для fallback-режима
        pass

    _resolved_bot_username = ""
    _resolved_bot_username_ts = time.time()
    return ""


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_models()
    if MODEL_ARTIFACT_PATH.exists():
        load_ml_bundle()
        log.info("Loaded NHANES ML models into memory (RSS=%.2f MB)", get_process_rss_mb())
    notif_task = asyncio.create_task(notification_scheduler_loop())
    try:
        yield
    finally:
        notif_task.cancel()
        try:
            await notif_task
        except asyncio.CancelledError:
            pass
        await engine.dispose()


app = FastAPI(
    title="MedLab Health OS API",
    version="0.4.3",
    description="Спокойный HealthTech-ассистент здоровья (Спринт 4 Волна 3 — нормы 18–50 лет, Retest Tracker, Итоги периода, ИИ-Ассистент)",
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
    height_cm: float | None = Field(default=None)
    weight_kg: float | None = Field(default=None)
    daily_rhythm: str = Field(default="standard", pattern="^(gentle|standard|intensive)$")
    lang: str = Field(default="kk", pattern="^(kk|ru|en)$")
    language: str | None = Field(default=None, pattern="^(kk|ru|en)$")
    timezone: str = Field(default="Asia/Almaty", min_length=3, max_length=64)
    allergies: str = Field(default="", max_length=255)


class DemoAuthRequest(BaseModel):
    lang: str | None = Field(default=None, pattern="^(kk|ru|en)$")
    language: str | None = Field(default=None, pattern="^(kk|ru|en)$")


class ProfileSummaryResponse(BaseModel):
    user_id: int
    telegram_id: int | None = None
    auth_source: str = "local"
    first_name: str
    username: str
    lang: str
    language: str
    gender: str
    age: int
    height_cm: float | None = None
    weight_kg: float | None = None
    bmi: float | None = None
    bmi_note: str = ""
    daily_rhythm: str = "standard"
    allergies: str = ""
    timezone: str
    is_demo: bool
    notify_orders: bool = True
    notify_retest: bool = True
    notify_evening_checkin: bool = False
    evening_checkin_time: str = "20:30"
    observation_days: int
    checkin_days_total: int
    active_orders_count: int
    lab_markers_count: int


def _serialize_user(user: User) -> dict:
    bmi = compute_bmi(user.height_cm, user.weight_kg)
    lk = normalize_lang(user.lang)
    return {
        "user_id": user.id,
        "telegram_id": user.telegram_id,
        "auth_source": user.auth_source or ("demo" if user.is_demo else "local"),
        "first_name": user.first_name,
        "username": user.username,
        "lang": lk,
        "language": lk,
        "gender": user.gender,
        "age": user.age,
        "height_cm": user.height_cm,
        "weight_kg": user.weight_kg,
        "bmi": bmi,
        "bmi_note": compute_bmi_note(bmi, lk),
        "daily_rhythm": normalize_daily_rhythm(user.daily_rhythm),
        "allergies": user.allergies or "",
        "timezone": user.timezone,
        "is_demo": user.is_demo,
        "notify_orders": bool(getattr(user, "notify_orders", True)),
        "notify_retest": bool(getattr(user, "notify_retest", True)),
        "notify_evening_checkin": bool(getattr(user, "notify_evening_checkin", False)),
        "evening_checkin_time": getattr(user, "evening_checkin_time", "20:30") or "20:30",
    }


def _resolve_tg_lang(lang_code: str | None) -> str:
    low = (lang_code or "").strip().lower()
    if low.startswith("ru"):
        return "ru"
    if low.startswith("en"):
        return "en"
    return "kk"


async def _upsert_telegram_user(
    db: AsyncSession,
    tg_uid: int,
    first_name: str,
    username: str = "",
    lang_code: str = "kk",
) -> User:
    """Находит или создаёт единый профиль пользователя по telegram_id (общий для Mini App и Telegram Login Widget)."""
    user = await db.scalar(
        select(User).where(
            or_(User.telegram_id == tg_uid, User.id == tg_uid)
        )
    )
    if not user:
        resolved_lang = _resolve_tg_lang(lang_code)
        default_name = {"kk": "Пайдаланушы", "ru": "Пользователь", "en": "User"}[resolved_lang]
        user = User(
            id=tg_uid,
            telegram_id=tg_uid,
            auth_source="telegram",
            username=username or "",
            first_name=first_name or default_name,
            lang=resolved_lang,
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
        if first_name and user.first_name in ("", "Гость", "Қонақ", "Пользователь", "Пайдаланушы", "User"):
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
async def get_auth_config(lang: str = "kk"):
    lk = normalize_lang(lang)
    bot_username = await _get_bot_username()
    return {
        "has_bot_token": bool(settings.effective_bot_token),
        "bot_username": bot_username,
        "telegram_widget_enabled": bool(bot_username and settings.effective_bot_token),
        "default_lang": "kk",
        "supported_langs": ["kk", "ru", "en"],
        "rhythm_options": get_rhythm_options(lk),
        "age_range": {
            "min": AGE_MIN,
            "max": AGE_MAX,
            "error_message": get_age_range_error(lk),
        },
    }


@app.post("/api/auth/register")
async def register_local_profile(payload: RegisterProfileRequest, db: AsyncSession = Depends(get_db)):
    effective_lang = normalize_lang(payload.language or payload.lang or "kk")
    clean_name = payload.first_name.strip()
    if not clean_name:
        msg = {
            "kk": "Профиль жасау үшін атыңызды енгізіңіз.",
            "ru": "Укажите имя для создания профиля.",
            "en": "Enter a name to create your profile.",
        }[effective_lang]
        raise HTTPException(status_code=400, detail=msg)
    if not is_valid_adult_age(payload.age):
        raise HTTPException(status_code=422, detail=get_age_range_error(effective_lang))
    try:
        norm_h = normalize_height_cm(payload.height_cm, effective_lang)
        norm_w = normalize_weight_kg(payload.weight_kg, effective_lang)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    uid = LOCAL_PROFILE_BASE_ID + (int(time.time() * 1000) % 900_000_000_000) * 10 + secrets.randbelow(10)
    while await db.get(User, uid) is not None:
        uid += 1

    user = User(
        id=uid,
        telegram_id=None,
        auth_source="local",
        username="",
        first_name=clean_name,
        lang=effective_lang,
        gender=payload.gender,
        age=payload.age,
        height_cm=norm_h,
        weight_kg=norm_w,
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
        first_name=tg_user.get("first_name") or "",
        username=tg_user.get("username") or "",
        lang_code=tg_user.get("language_code") or "kk",
    )
    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "telegram", "user": _serialize_user(user)}


@app.post("/api/auth/telegram-widget")
@app.post("/api/auth/telegram/login")
async def auth_telegram_widget(request: Request, db: AsyncSession = Depends(get_db)):
    try:
        raw_body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Expected JSON with Telegram Login data.") from exc

    tg_data = verify_telegram_login_widget(raw_body, settings.effective_bot_token)
    uid = int(tg_data["id"])
    req_lang = raw_body.get("lang") or raw_body.get("language") or "kk"
    user = await _upsert_telegram_user(
        db=db,
        tg_uid=uid,
        first_name=tg_data.get("first_name") or "",
        username=tg_data.get("username") or "",
        lang_code=str(req_lang),
    )
    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "telegram_widget", "user": _serialize_user(user)}


@app.post("/api/auth/demo")
async def auth_demo(
    payload: DemoAuthRequest | None = None,
    lang: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    req_lang = (payload.language or payload.lang) if payload else None
    effective_lang = req_lang or lang
    demo_user = await ensure_demo_user(db, force_reset=False, lang=effective_lang)
    token = create_session_token(demo_user.id, is_demo=True)
    lk = normalize_lang(demo_user.lang)
    notice = {
        "kk": "Демо-режим мүмкіндіктермен танысу үшін синтетикалық деректерді пайдаланады.",
        "ru": "Демо-режим использует синтетические данные для знакомства с функциями.",
        "en": "Demo mode uses synthetic data to explore the app features.",
    }[lk]
    return {
        "token": token,
        "mode": "demo",
        "synthetic_notice": notice,
        "user": _serialize_user(demo_user),
    }


@app.post("/api/auth/demo/reset")
async def reset_demo(
    payload: DemoAuthRequest | None = None,
    lang: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    req_lang = (payload.language or payload.lang) if payload else None
    effective_lang = req_lang or lang
    demo_user = await ensure_demo_user(db, force_reset=True, lang=effective_lang)
    token = create_session_token(demo_user.id, is_demo=True)
    return {"token": token, "mode": "demo", "reset": True, "user": _serialize_user(demo_user)}


@app.get("/api/me", response_model=ProfileSummaryResponse)
async def get_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    checkin_rows = list(
        (await db.scalars(select(DailyCheckin).where(DailyCheckin.user_id == user.id))).all()
    )
    obs_days = len({c.date for c in checkin_rows if has_any_checkin_sphere(c)})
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
    bmi = compute_bmi(user.height_cm, user.weight_kg)
    lk = normalize_lang(user.lang)

    return ProfileSummaryResponse(
        user_id=user.id,
        telegram_id=user.telegram_id,
        auth_source=user.auth_source or ("demo" if user.is_demo else "local"),
        first_name=user.first_name,
        username=user.username,
        lang=lk,
        language=lk,
        gender=user.gender,
        age=user.age,
        height_cm=user.height_cm,
        weight_kg=user.weight_kg,
        bmi=bmi,
        bmi_note=compute_bmi_note(bmi, lk),
        daily_rhythm=normalize_daily_rhythm(user.daily_rhythm),
        allergies=user.allergies or "",
        timezone=user.timezone,
        is_demo=user.is_demo,
        notify_orders=bool(getattr(user, "notify_orders", True)),
        notify_retest=bool(getattr(user, "notify_retest", True)),
        notify_evening_checkin=bool(getattr(user, "notify_evening_checkin", False)),
        evening_checkin_time=getattr(user, "evening_checkin_time", "20:30") or "20:30",
        observation_days=int(obs_days),
        checkin_days_total=int(obs_days),
        active_orders_count=int(orders_cnt),
        lab_markers_count=int(labs_cnt),
    )


@app.delete("/api/me")
async def delete_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await delete_all_user_data(db, user.id)
    return {"deleted": True, "user_id": user.id}


app.include_router(dashboard.router)
app.include_router(orders.router)
app.include_router(ml_risks.router)
app.include_router(coach.router)
app.include_router(labs.router)
app.include_router(summary.router)
app.include_router(notifications.router)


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
