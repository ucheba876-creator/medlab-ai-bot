import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.demo_seed import get_user_tz
from app.models import DailyCheckin, User
from app.services.health_logic import (
    ACTIVITY_LIBRARY,
    award_xp_once_per_day,
    build_dashboard_state,
    calc_sleep_hours,
    local_today,
)

router = APIRouter(prefix="/api", tags=["dashboard & checkins"])


class SleepCheckinRequest(BaseModel):
    action: str | None = Field(default=None, description="'bedtime' | 'wake' | None")
    sleep_bedtime: str | None = None
    sleep_waketime: str | None = None
    sleep_hours: float | None = Field(default=None, ge=0.5, le=18.0)


class StressCheckinRequest(BaseModel):
    stress_level: int = Field(..., ge=1, le=5)
    stress_reason: str = Field(default="", max_length=128)


class NutritionCheckinRequest(BaseModel):
    meals_tags: list[str] = Field(default_factory=list)
    water_glasses: int = Field(default=0, ge=0, le=20)


class ActivityCheckinRequest(BaseModel):
    activity_code: str | None = None
    activity_title: str = Field(default="", max_length=128)
    activity_minutes: int = Field(default=15, ge=1, le=240)
    activity_done: bool = True


class TimezoneUpdateRequest(BaseModel):
    timezone: str = Field(..., min_length=3, max_length=64)


class ProfileSettingsUpdateRequest(BaseModel):
    lang: str | None = Field(default=None, pattern="^(ru|kk)$")
    gender: str | None = Field(default=None, pattern="^(f|m)$")
    age: int | None = Field(default=None, ge=14, le=90)
    allergies: str | None = Field(default=None, max_length=255)


async def _get_or_create_today_checkin(db: AsyncSession, user: User) -> tuple[DailyCheckin, str]:
    today_str = local_today(user.timezone).isoformat()
    checkin = await db.scalar(
        select(DailyCheckin).where(
            DailyCheckin.user_id == user.id,
            DailyCheckin.date == today_str,
        )
    )
    if not checkin:
        checkin = DailyCheckin(user_id=user.id, date=today_str)
        db.add(checkin)
        await db.flush()
    return checkin, today_str


@router.get("/dashboard")
async def get_dashboard(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return await build_dashboard_state(db, user)


@router.patch("/me/timezone")
async def update_timezone(
    payload: TimezoneUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user.timezone = payload.timezone.strip()
    await db.commit()
    return await build_dashboard_state(db, user)


@router.patch("/me/profile")
async def update_profile_settings(
    payload: ProfileSettingsUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.lang is not None:
        user.lang = payload.lang
    if payload.gender is not None:
        user.gender = payload.gender
    if payload.age is not None:
        user.age = payload.age
    if payload.allergies is not None:
        user.allergies = payload.allergies.strip()
    await db.commit()
    return {
        "user_id": user.id,
        "lang": user.lang,
        "gender": user.gender,
        "age": user.age,
        "allergies": user.allergies,
        "timezone": user.timezone,
    }


@router.post("/checkins/sleep")
async def checkin_sleep(
    payload: SleepCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    now_hhmm = datetime.now(get_user_tz(user.timezone)).strftime("%H:%M")

    if payload.action == "bedtime":
        checkin.sleep_bedtime = payload.sleep_bedtime or now_hhmm
    elif payload.action == "wake":
        checkin.sleep_waketime = payload.sleep_waketime or now_hhmm
        if checkin.sleep_bedtime:
            computed = calc_sleep_hours(checkin.sleep_bedtime, checkin.sleep_waketime)
            if computed is not None:
                checkin.sleep_hours = computed
    else:
        if payload.sleep_bedtime is not None:
            checkin.sleep_bedtime = payload.sleep_bedtime
        if payload.sleep_waketime is not None:
            checkin.sleep_waketime = payload.sleep_waketime
        if payload.sleep_hours is not None:
            checkin.sleep_hours = round(float(payload.sleep_hours), 2)
        elif checkin.sleep_bedtime and checkin.sleep_waketime:
            computed = calc_sleep_hours(checkin.sleep_bedtime, checkin.sleep_waketime)
            if computed is not None:
                checkin.sleep_hours = computed

    xp_gained = await award_xp_once_per_day(db, user.id, today_str, "sleep", 15)
    await db.commit()
    state = await build_dashboard_state(db, user)
    return {"xp_gained": xp_gained, "dashboard": state}


@router.post("/checkins/stress")
async def checkin_stress(
    payload: StressCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    checkin.stress_level = payload.stress_level
    checkin.stress_reason = payload.stress_reason.strip()
    xp_gained = await award_xp_once_per_day(db, user.id, today_str, "stress", 15)
    await db.commit()
    state = await build_dashboard_state(db, user)
    return {"xp_gained": xp_gained, "dashboard": state}


@router.post("/checkins/nutrition")
async def checkin_nutrition(
    payload: NutritionCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    clean_tags = [str(t).strip().lower()[:32] for t in payload.meals_tags if str(t).strip()]
    checkin.meals_tags_json = json.dumps(clean_tags, ensure_ascii=False)
    checkin.water_glasses = payload.water_glasses
    xp_gained = await award_xp_once_per_day(db, user.id, today_str, "nutrition", 15)
    await db.commit()
    state = await build_dashboard_state(db, user)
    return {"xp_gained": xp_gained, "dashboard": state}


@router.post("/checkins/activity")
async def checkin_activity(
    payload: ActivityCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    title = payload.activity_title.strip()
    minutes = payload.activity_minutes
    if payload.activity_code:
        matched = next((a for a in ACTIVITY_LIBRARY if a["code"] == payload.activity_code), None)
        if not matched:
            raise HTTPException(status_code=400, detail="Неизвестный код карточки активности.")
        title = title or matched["title"]
        minutes = matched["minutes"]

    checkin.activity_done = payload.activity_done
    checkin.activity_minutes = minutes if payload.activity_done else 0
    checkin.activity_title = title or "Разминка / прогулка"

    xp_gained = await award_xp_once_per_day(db, user.id, today_str, "activity", 20) if payload.activity_done else 0
    await db.commit()
    state = await build_dashboard_state(db, user)
    return {"xp_gained": xp_gained, "dashboard": state}
