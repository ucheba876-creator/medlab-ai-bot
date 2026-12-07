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
    AGE_RANGE_ERROR_RU,
    ALLOWED_MEAL_TAGS,
    SPHERE_CHECKIN_XP,
    award_xp_once_per_day,
    build_dashboard_state,
    calc_sleep_hours,
    is_valid_adult_age,
    local_today,
    maybe_award_all_spheres_bonus,
    normalize_daily_rhythm,
)

router = APIRouter(prefix="/api", tags=["dashboard & checkins"])

VALID_SLEEP_QUALITIES = {"", "refreshed", "normal", "groggy"}


class SleepCheckinRequest(BaseModel):
    action: str | None = Field(default=None, description="'bedtime' | 'wake' | None")
    sleep_bedtime: str | None = None
    sleep_waketime: str | None = None
    sleep_hours: float | None = Field(default=None, ge=1.0, le=16.0)
    sleep_quality: str | None = Field(default=None, max_length=24)


class StressCheckinRequest(BaseModel):
    stress_level: int = Field(..., ge=1, le=5)
    stress_reason: str = Field(default="", max_length=128)


class NutritionCheckinRequest(BaseModel):
    meals_tags: list[str] = Field(default_factory=list)
    water_glasses: int = Field(default=0, ge=0, le=20)


class ActivityCheckinRequest(BaseModel):
    activity_code: str | None = None
    activity_title: str = Field(default="", max_length=128)
    activity_minutes: int | None = Field(default=None, ge=0, le=300)
    activity_steps: int | None = Field(default=None, ge=0, le=60000)
    mode: str = Field(default="set", pattern="^(set|add)$")
    activity_done: bool = True


class TimezoneUpdateRequest(BaseModel):
    timezone: str = Field(..., min_length=3, max_length=64)


class ProfileSettingsUpdateRequest(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=64)
    lang: str | None = Field(default=None, pattern="^(ru|kk)$")
    gender: str | None = Field(default=None, pattern="^(f|m)$")
    age: int | None = Field(default=None)
    daily_rhythm: str | None = Field(default=None, pattern="^(gentle|standard|intensive)$")
    allergies: str | None = Field(default=None, max_length=255)
    timezone: str | None = Field(default=None, min_length=3, max_length=64)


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
    if payload.first_name is not None:
        cleaned_name = payload.first_name.strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Имя профиля не может быть пустым.")
        user.first_name = cleaned_name
    if payload.lang is not None:
        user.lang = payload.lang
    if payload.gender is not None:
        user.gender = payload.gender
    if payload.age is not None:
        if not is_valid_adult_age(payload.age):
            raise HTTPException(status_code=422, detail=AGE_RANGE_ERROR_RU)
        user.age = int(payload.age)
    if payload.daily_rhythm is not None:
        user.daily_rhythm = normalize_daily_rhythm(payload.daily_rhythm)
    if payload.allergies is not None:
        user.allergies = payload.allergies.strip()
    if payload.timezone is not None:
        user.timezone = payload.timezone.strip()
    await db.commit()
    await db.refresh(user)
    return {
        "user_id": user.id,
        "telegram_id": user.telegram_id,
        "auth_source": user.auth_source,
        "first_name": user.first_name,
        "username": user.username,
        "lang": user.lang,
        "gender": user.gender,
        "age": user.age,
        "daily_rhythm": normalize_daily_rhythm(user.daily_rhythm),
        "allergies": user.allergies,
        "timezone": user.timezone,
        "is_demo": user.is_demo,
    }


@router.post("/checkins/sleep")
async def checkin_sleep(
    payload: SleepCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    now_hhmm = datetime.now(get_user_tz(user.timezone)).strftime("%H:%M")

    if payload.sleep_quality is not None:
        sq = payload.sleep_quality.strip().lower()
        if sq not in VALID_SLEEP_QUALITIES:
            raise HTTPException(status_code=400, detail="Некорректная оценка качества сна.")
        checkin.sleep_quality = sq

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

    sphere_xp = 0
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0:
        sphere_xp = await award_xp_once_per_day(db, user.id, today_str, "sleep", SPHERE_CHECKIN_XP)
    bonus_xp = await maybe_award_all_spheres_bonus(db, user.id, checkin, today_str)

    await db.commit()
    state = await build_dashboard_state(db, user)
    return {
        "xp_gained": sphere_xp + bonus_xp,
        "sphere_xp": sphere_xp,
        "all_spheres_bonus_xp": bonus_xp,
        "dashboard": state,
    }


@router.post("/checkins/stress")
async def checkin_stress(
    payload: StressCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    checkin.stress_level = payload.stress_level
    checkin.stress_reason = payload.stress_reason.strip()

    sphere_xp = await award_xp_once_per_day(db, user.id, today_str, "stress", SPHERE_CHECKIN_XP)
    bonus_xp = await maybe_award_all_spheres_bonus(db, user.id, checkin, today_str)

    await db.commit()
    state = await build_dashboard_state(db, user)
    return {
        "xp_gained": sphere_xp + bonus_xp,
        "sphere_xp": sphere_xp,
        "all_spheres_bonus_xp": bonus_xp,
        "dashboard": state,
    }


@router.post("/checkins/nutrition")
async def checkin_nutrition(
    payload: NutritionCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    raw_tags = [str(t).strip().lower()[:32] for t in payload.meals_tags if str(t).strip()]
    clean_tags = list(dict.fromkeys(t for t in raw_tags if t in ALLOWED_MEAL_TAGS))
    checkin.meals_tags_json = json.dumps(clean_tags, ensure_ascii=False)
    checkin.water_glasses = payload.water_glasses

    sphere_xp = 0
    if len(clean_tags) > 0 or payload.water_glasses >= 1:
        sphere_xp = await award_xp_once_per_day(db, user.id, today_str, "nutrition", SPHERE_CHECKIN_XP)
    bonus_xp = await maybe_award_all_spheres_bonus(db, user.id, checkin, today_str)

    await db.commit()
    state = await build_dashboard_state(db, user)
    return {
        "xp_gained": sphere_xp + bonus_xp,
        "sphere_xp": sphere_xp,
        "all_spheres_bonus_xp": bonus_xp,
        "dashboard": state,
    }


@router.post("/checkins/activity")
async def checkin_activity(
    payload: ActivityCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, today_str = await _get_or_create_today_checkin(db, user)
    title = payload.activity_title.strip()
    delta_minutes = payload.activity_minutes

    if payload.activity_code:
        matched = next((a for a in ACTIVITY_LIBRARY if a["code"] == payload.activity_code), None)
        if not matched:
            raise HTTPException(status_code=400, detail="Неизвестный код карточки активности.")
        title = title or matched["title"]
        if delta_minutes is None:
            delta_minutes = int(matched["minutes"])

    if not payload.activity_done:
        checkin.activity_done = False
        checkin.activity_minutes = 0
        checkin.activity_steps = 0
        checkin.activity_title = ""
    else:
        prev_minutes = max(0, int(checkin.activity_minutes or 0))
        prev_steps = max(0, int(checkin.activity_steps or 0))

        if payload.mode == "add":
            add_min = max(0, int(delta_minutes or 0))
            add_steps = max(0, int(payload.activity_steps or 0))
            new_minutes = min(300, prev_minutes + add_min)
            new_steps = min(60000, prev_steps + add_steps)
            if title:
                if checkin.activity_title and title not in checkin.activity_title:
                    combined_title = f"{checkin.activity_title}, {title}"
                    checkin.activity_title = combined_title[:128]
                elif not checkin.activity_title:
                    checkin.activity_title = title[:128]
        else:
            new_minutes = prev_minutes if delta_minutes is None else max(0, min(300, int(delta_minutes)))
            new_steps = prev_steps if payload.activity_steps is None else max(0, min(60000, int(payload.activity_steps)))
            if title and (new_minutes > 0 or new_steps > 0):
                checkin.activity_title = title[:128]
            elif not checkin.activity_title and (new_minutes > 0 or new_steps > 0):
                checkin.activity_title = "Движение за день" if new_steps > 0 and new_minutes == 0 else "Разминка / прогулка"
            elif new_minutes == 0 and new_steps == 0:
                checkin.activity_title = ""

        checkin.activity_minutes = new_minutes
        checkin.activity_steps = new_steps
        checkin.activity_done = bool(new_minutes > 0 or new_steps > 0)

    sphere_xp = 0
    if checkin.activity_done and ((checkin.activity_minutes or 0) >= 5 or (checkin.activity_steps or 0) >= 500):
        sphere_xp = await award_xp_once_per_day(db, user.id, today_str, "activity", SPHERE_CHECKIN_XP)
    bonus_xp = await maybe_award_all_spheres_bonus(db, user.id, checkin, today_str)

    await db.commit()
    state = await build_dashboard_state(db, user)
    return {
        "xp_gained": sphere_xp + bonus_xp,
        "sphere_xp": sphere_xp,
        "all_spheres_bonus_xp": bonus_xp,
        "dashboard": state,
    }
