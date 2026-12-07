from datetime import datetime, timezone
import math

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import DoctorOrder, FocusSession, User, XPEvent
from app.services.health_logic import (
    FOCUS_DAILY_LIMIT,
    FOCUS_PRESETS,
    FOCUS_SESSION_XP,
    local_today,
)

router = APIRouter(prefix="/api/focus", tags=["focus timer"])

DAILY_BONUS_XP = FOCUS_SESSION_XP
DAILY_BONUS_LIMIT = FOCUS_DAILY_LIMIT
COMPLETION_RATIO_THRESHOLD = 0.80  # Сервер требует >= 80% цели (MAIN_PROJECT.md §6)


class StartFocusRequest(BaseModel):
    preset_code: str | None = None
    doctor_order_id: int | None = None
    target_seconds: int | None = Field(default=None, ge=60, le=7200)


class CompleteFocusRequest(BaseModel):
    active_seconds: int = Field(..., ge=0, le=10800)


async def _bonuses_used_today(db: AsyncSession, user_id: int, today_str: str) -> int:
    cnt = await db.scalar(
        select(func.count(XPEvent.id)).where(
            XPEvent.user_id == user_id,
            XPEvent.date == today_str,
            XPEvent.type == "focus_bonus",
        )
    )
    return int(cnt or 0)


@router.get("/presets")
async def get_focus_presets(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    today_str = local_today(user.timezone).isoformat()
    used = await _bonuses_used_today(db, user.id, today_str)
    return {
        "presets": list(FOCUS_PRESETS.values()),
        "bonus_xp": DAILY_BONUS_XP,
        "daily_bonus_limit": DAILY_BONUS_LIMIT,
        "bonuses_used_today": used,
        "bonuses_remaining_today": max(0, DAILY_BONUS_LIMIT - used),
    }


@router.post("/start")
async def start_focus_session(
    payload: StartFocusRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target_sec = payload.target_seconds
    preset_meta = None

    if payload.preset_code:
        preset_meta = FOCUS_PRESETS.get(payload.preset_code)
        if not preset_meta:
            raise HTTPException(status_code=400, detail="Неизвестный пресет таймера фокуса.")
        if target_sec is None:
            target_sec = preset_meta["target_seconds"]

    if payload.doctor_order_id is not None:
        order = await db.get(DoctorOrder, payload.doctor_order_id)
        if not order or order.user_id != user.id or not order.active:
            raise HTTPException(status_code=404, detail="Назначение врача не найдено.")
        if target_sec is None:
            target_sec = 600  # 10 минут по умолчанию для назначения врача

    if target_sec is None:
        raise HTTPException(status_code=400, detail="Укажите preset_code, doctor_order_id или target_seconds.")

    now_utc = datetime.now(timezone.utc)
    session = FocusSession(
        user_id=user.id,
        preset_code=payload.preset_code,
        doctor_order_id=payload.doctor_order_id,
        target_seconds=target_sec,
        started_at=now_utc,
        xp_awarded=0,
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)

    return {
        "session_id": session.id,
        "preset_code": session.preset_code,
        "preset_title": preset_meta["title"] if preset_meta else None,
        "doctor_order_id": session.doctor_order_id,
        "target_seconds": session.target_seconds,
        "min_required_seconds": math.ceil(session.target_seconds * COMPLETION_RATIO_THRESHOLD),
        "started_at": session.started_at.isoformat(),
    }


@router.post("/{session_id}/complete")
async def complete_focus_session(
    session_id: int,
    payload: CompleteFocusRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    session = await db.get(FocusSession, session_id)
    if not session or session.user_id != user.id:
        raise HTTPException(status_code=404, detail="Сессия таймера не найдена.")
    if session.completed_at is not None:
        raise HTTPException(status_code=400, detail="Эта сессия таймера уже завершена.")

    now_utc = datetime.now(timezone.utc)
    started_at = session.started_at
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)

    wall_elapsed = (now_utc - started_at).total_seconds()
    min_required = math.ceil(session.target_seconds * COMPLETION_RATIO_THRESHOLD)
    effective_active = min(payload.active_seconds, int(wall_elapsed) + 5)

    if wall_elapsed < min_required:
        raise HTTPException(
            status_code=400,
            detail=f"Прошло недостаточно серверного времени ({int(wall_elapsed)} сек из минимум {min_required} сек).",
        )
    if effective_active < min_required:
        raise HTTPException(
            status_code=400,
            detail=f"Активное время ({effective_active} сек) меньше порога 80% ({min_required} сек).",
        )

    today_str = local_today(user.timezone).isoformat()
    used_today = await _bonuses_used_today(db, user.id, today_str)

    xp_awarded = 0
    limit_reached = True
    if used_today < DAILY_BONUS_LIMIT:
        xp_awarded = DAILY_BONUS_XP
        limit_reached = False
        db.add(XPEvent(user_id=user.id, date=today_str, xp=DAILY_BONUS_XP, type="focus_bonus"))

    session.completed_at = now_utc
    session.active_seconds = effective_active
    session.xp_awarded = xp_awarded

    if session.doctor_order_id:
        order = await db.get(DoctorOrder, session.doctor_order_id)
        if order and order.user_id == user.id:
            order.last_done_at = now_utc

    await db.commit()
    bonuses_after = used_today + (1 if xp_awarded > 0 else 0)

    return {
        "session_id": session.id,
        "completed": True,
        "xp_awarded": xp_awarded,
        "daily_bonus_limit_reached": limit_reached,
        "bonuses_used_today": bonuses_after,
        "bonuses_remaining_today": max(0, DAILY_BONUS_LIMIT - bonuses_after),
    }
