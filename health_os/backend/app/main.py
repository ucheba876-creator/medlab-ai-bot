import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
import logging
import os

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import create_session_token, get_current_user, verify_telegram_init_data
from app.config import FRONTEND_DIST_DIR, settings
from app.database import AsyncSessionLocal, get_db, init_models
from app.demo_seed import delete_all_user_data, ensure_demo_user, get_user_tz
from app.models import DailyCheckin, DoctorOrder, LabResult, User, XPEvent
from app.routers import coach, dashboard, focus, labs, ml_risks, orders
from app.services.ml_service import MODEL_ARTIFACT_PATH, get_process_rss_mb, is_ml_loaded, load_ml_bundle

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
log = logging.getLogger("health_os.api")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_models()
    if MODEL_ARTIFACT_PATH.exists():
        load_ml_bundle()
        log.info("Loaded NHANES ML models into memory (RSS=%.2f MB)", get_process_rss_mb())
    yield


app = FastAPI(
    title="MedLab Health OS API",
    version="0.1.0",
    description="Ежедневный помощник по здоровью (Спринт 2 — изолированное ядро в health_os/)",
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


class ProfileSummaryResponse(BaseModel):
    user_id: int
    first_name: str
    username: str
    lang: str
    gender: str
    age: int
    timezone: str
    is_demo: bool
    xp_14d: int
    checkin_days_total: int
    active_orders_count: int
    lab_markers_count: int


def _serialize_user(user: User) -> dict:
    return {
        "user_id": user.id,
        "first_name": user.first_name,
        "username": user.username,
        "lang": user.lang,
        "gender": user.gender,
        "age": user.age,
        "timezone": user.timezone,
        "is_demo": user.is_demo,
    }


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


@app.post("/api/auth/telegram")
async def auth_telegram(payload: TelegramAuthRequest, db: AsyncSession = Depends(get_db)):
    tg_user = verify_telegram_init_data(payload.init_data, settings.dev_bot_token)
    uid = int(tg_user["id"])

    user = await db.get(User, uid)
    if not user:
        lang_code = (tg_user.get("language_code") or "ru").lower()
        user = User(
            id=uid,
            username=tg_user.get("username") or "",
            first_name=tg_user.get("first_name") or "Пользователь",
            lang="kk" if lang_code.startswith("kk") else "ru",
            timezone="Asia/Almaty",
            is_demo=False,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    else:
        user.username = tg_user.get("username") or user.username
        user.first_name = tg_user.get("first_name") or user.first_name
        await db.commit()

    token = create_session_token(user.id, is_demo=False)
    return {"token": token, "mode": "telegram", "user": _serialize_user(user)}


@app.post("/api/auth/demo")
async def auth_demo(db: AsyncSession = Depends(get_db)):
    demo_user = await ensure_demo_user(db, force_reset=False)
    token = create_session_token(demo_user.id, is_demo=True)
    return {
        "token": token,
        "mode": "demo",
        "synthetic_notice": "Демо-режим использует синтетические данные (не реального пациента).",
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
        first_name=user.first_name,
        username=user.username,
        lang=user.lang,
        gender=user.gender,
        age=user.age,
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
