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
from app.services.checkin_nlp_service import (
    SLEEP_CHIP_CODES,
    analyze_activity_text,
    analyze_nutrition_text,
    analyze_stress_text,
    load_nlp_flags_dict,
    merge_sphere_nlp_flags,
    normalize_sleep_tags,
)
from app.services.clinical_markers import normalize_lang
from app.services.health_logic import (
    ACTIVITY_INTENSITIES,
    ACTIVITY_LEVELS,
    ACTIVITY_LIBRARY,
    ALLOWED_MEAL_TAGS,
    HYDRATION_LEVELS,
    STRESS_STATES,
    build_dashboard_state,
    calc_sleep_hours,
    compute_bmi,
    compute_bmi_note,
    get_age_range_error,
    is_valid_adult_age,
    local_today,
    normalize_daily_rhythm,
    normalize_height_cm,
    normalize_weight_kg,
    parse_nutrition_entries,
)

router = APIRouter(prefix="/api", tags=["dashboard & checkins"])

VALID_SLEEP_QUALITIES = {"", "refreshed", "normal", "groggy"}


class SleepCheckinRequest(BaseModel):
    action: str | None = Field(default=None, description="'bedtime' | 'wake' | None")
    sleep_bedtime: str | None = None
    sleep_waketime: str | None = None
    sleep_hours: float | None = Field(default=None, ge=1.0, le=16.0)
    sleep_tags: list[str] | None = Field(
        default=None,
        description="Коды 5 быстрых кнопок сна: ok | hard_to_fall_asleep | night_waking | late_bedtime | noise_environment",
    )
    sleep_all_good: bool | None = Field(default=None, description="Быстрый выбор «Всё было нормально»")
    sleep_quality: str | None = Field(default=None, max_length=24)


class StressCheckinRequest(BaseModel):
    stress_state: str | None = Field(
        default=None,
        max_length=24,
        description="'calm' | 'tension' | 'high_stress' | 'exhaustion'",
    )
    stress_level: int | None = Field(default=None, ge=1, le=5)
    stress_note: str | None = Field(default=None, max_length=400)
    stress_reason: str = Field(default="", max_length=256)


class NutritionCheckinRequest(BaseModel):
    nutrition_entries: list[str] | None = Field(default=None, description="Полный список приёмов пищи за сегодня")
    add_entry: str | None = Field(default=None, max_length=240, description="Добавить один новый приём пищи за сегодня")
    remove_entry_index: int | None = Field(default=None, ge=0, le=50)
    nutrition_text: str | None = Field(default=None, max_length=600)
    hydration_level: str | None = Field(
        default=None,
        max_length=24,
        description="'under_1l' | '1_2l' | '2_3l' | '3l_plus' | ''",
    )
    meals_tags: list[str] = Field(default_factory=list)
    water_glasses: int | None = Field(default=None, ge=0, le=20)


class ActivityCheckinRequest(BaseModel):
    activity_level: str | None = Field(
        default=None,
        max_length=24,
        description="'minimal' | 'short_walk' | 'active_day' | 'workout'",
    )
    activity_intensity: str | None = Field(
        default=None,
        max_length=16,
        description="'light' | 'moderate' | 'high' | ''",
    )
    activity_note: str | None = Field(default=None, max_length=400)
    activity_steps: int | None = Field(default=None, ge=0, le=100000)
    # Обратная совместимость со старыми вызовами
    activity_code: str | None = None
    activity_title: str = Field(default="", max_length=128)
    activity_minutes: int | None = Field(default=None, ge=0, le=300)
    mode: str = Field(default="set", pattern="^(set|add)$")
    activity_done: bool = True


class TimezoneUpdateRequest(BaseModel):
    timezone: str = Field(..., min_length=3, max_length=64)


class ProfileSettingsUpdateRequest(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=64)
    lang: str | None = Field(default=None, pattern="^(kk|ru|en)$")
    language: str | None = Field(default=None, pattern="^(kk|ru|en)$")
    gender: str | None = Field(default=None, pattern="^(f|m)$")
    age: int | None = Field(default=None)
    height_cm: float | None = Field(default=None)
    weight_kg: float | None = Field(default=None)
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


def _format_checkin_response(state: dict) -> dict:
    return {
        "saved": True,
        "sphere_facts": state["sphere_facts"],
        "nlp_flags": state["nlp_flags"],
        "daily_focus": state["daily_focus"],
        "observation_days": state["observation_days"],
        "dashboard": state,
    }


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


@router.patch("/me")
@router.patch("/me/profile")
async def update_profile_settings(
    payload: ProfileSettingsUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    new_lang = payload.language or payload.lang
    effective_lang = normalize_lang(new_lang or user.lang)
    if new_lang is not None:
        user.lang = effective_lang
    if payload.first_name is not None:
        cleaned_name = payload.first_name.strip()
        if not cleaned_name:
            msg = {
                "kk": "Профиль аты бос болмауы тиіс.",
                "ru": "Имя профиля не может быть пустым.",
                "en": "Profile name cannot be empty.",
            }[effective_lang]
            raise HTTPException(status_code=400, detail=msg)
        user.first_name = cleaned_name
    if payload.gender is not None:
        user.gender = payload.gender
    if payload.age is not None:
        if not is_valid_adult_age(payload.age):
            raise HTTPException(status_code=422, detail=get_age_range_error(effective_lang))
        user.age = int(payload.age)
    if "height_cm" in payload.model_fields_set:
        try:
            user.height_cm = normalize_height_cm(payload.height_cm, effective_lang)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    if "weight_kg" in payload.model_fields_set:
        try:
            user.weight_kg = normalize_weight_kg(payload.weight_kg, effective_lang)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    if payload.daily_rhythm is not None:
        user.daily_rhythm = normalize_daily_rhythm(payload.daily_rhythm)
    if payload.allergies is not None:
        user.allergies = payload.allergies.strip()
    if payload.timezone is not None:
        user.timezone = payload.timezone.strip()
    await db.commit()
    await db.refresh(user)
    bmi = compute_bmi(user.height_cm, user.weight_kg)
    lk = normalize_lang(user.lang)
    return {
        "user_id": user.id,
        "telegram_id": user.telegram_id,
        "auth_source": user.auth_source,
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
    checkin, _ = await _get_or_create_today_checkin(db, user)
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
            # Нормализуем к шагу 0.5 ч
            checkin.sleep_hours = round(float(payload.sleep_hours) * 2.0) / 2.0
        elif checkin.sleep_bedtime and checkin.sleep_waketime:
            computed = calc_sleep_hours(checkin.sleep_bedtime, checkin.sleep_waketime)
            if computed is not None:
                checkin.sleep_hours = computed

    # Обработка 5 быстрых кнопок сна (мультивыбор; 'ok' сбрасывает остальные)
    if payload.sleep_tags is not None:
        raw_tags = [str(t or "").strip().lower() for t in payload.sleep_tags if str(t or "").strip()]
        invalid = [t for t in raw_tags if t not in SLEEP_CHIP_CODES and t not in {"insomnia", "night_wakings"}]
        if invalid:
            raise HTTPException(
                status_code=400,
                detail=f"Некорректный код особенности сна: {', '.join(invalid)}",
            )
        tags, disruptions = normalize_sleep_tags(raw_tags)
        if not tags:
            tags = ["ok"]
            disruptions = []
        checkin.sleep_note = ""
        checkin.sleep_quality = "groggy" if disruptions else "normal"
        sleep_nlp = {"tags": tags, "flags": disruptions}
    elif payload.sleep_all_good:
        checkin.sleep_note = ""
        checkin.sleep_quality = "normal"
        sleep_nlp = {"tags": ["ok"], "flags": []}
    else:
        if payload.sleep_quality is not None:
            sq = payload.sleep_quality.strip().lower()
            if sq not in VALID_SLEEP_QUALITIES:
                raise HTTPException(status_code=400, detail="Некорректная оценка качества сна.")
            checkin.sleep_quality = sq
        existing_sleep = (load_nlp_flags_dict(checkin.nlp_flags_json).get("sleep") or {})
        existing_tags, existing_disruptions = normalize_sleep_tags(
            existing_sleep.get("tags") or existing_sleep.get("flags") or []
        )
        if not existing_tags:
            existing_tags = ["ok"]
            existing_disruptions = []
        sleep_nlp = {"tags": existing_tags, "flags": existing_disruptions}

    merged_flags = merge_sphere_nlp_flags(checkin.nlp_flags_json, "sleep", sleep_nlp)
    checkin.nlp_flags_json = json.dumps(merged_flags, ensure_ascii=False)
    checkin.daily_goal_text = ""

    await db.commit()
    state = await build_dashboard_state(db, user)
    resp = _format_checkin_response(state)
    resp["sleep_tags"] = sleep_nlp["tags"]
    return resp


@router.post("/checkins/stress")
async def checkin_stress(
    payload: StressCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, _ = await _get_or_create_today_checkin(db, user)

    state_code = (payload.stress_state or "").strip().lower()
    if state_code:
        if state_code not in STRESS_STATES:
            raise HTTPException(status_code=400, detail="Некорректный статус состояния стресса.")
        checkin.stress_state = state_code
        checkin.stress_level = STRESS_STATES[state_code]["legacy_level"]
    elif payload.stress_level is not None:
        lvl = int(payload.stress_level)
        checkin.stress_level = lvl
        if lvl <= 1:
            checkin.stress_state = "calm"
        elif lvl <= 3:
            checkin.stress_state = "tension"
        elif lvl == 4:
            checkin.stress_state = "high_stress"
        else:
            checkin.stress_state = "exhaustion"
    else:
        raise HTTPException(status_code=400, detail="Выберите состояние стресса.")

    raw_note = payload.stress_note if payload.stress_note is not None else payload.stress_reason
    note_clean = (raw_note or "").strip()
    checkin.stress_note = note_clean
    checkin.stress_reason = note_clean[:128]

    stress_nlp = await analyze_stress_text(note_clean)
    merged_flags = merge_sphere_nlp_flags(checkin.nlp_flags_json, "stress", stress_nlp)
    checkin.nlp_flags_json = json.dumps(merged_flags, ensure_ascii=False)
    checkin.daily_goal_text = ""

    await db.commit()
    state = await build_dashboard_state(db, user)
    return _format_checkin_response(state)


@router.post("/checkins/nutrition")
async def checkin_nutrition(
    payload: NutritionCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, _ = await _get_or_create_today_checkin(db, user)

    hyd_code = (payload.hydration_level or "").strip().lower()
    if hyd_code and hyd_code not in HYDRATION_LEVELS:
        raise HTTPException(status_code=400, detail="Некорректный уровень объёма жидкости.")

    # Поддержка нескольких приёмов пищи за один день + обратная совместимость с nutrition_text
    current_entries = parse_nutrition_entries(checkin)
    if payload.nutrition_entries is not None:
        current_entries = [str(x).strip()[:200] for x in payload.nutrition_entries if str(x).strip()][:15]
        if payload.add_entry and payload.add_entry.strip():
            current_entries.append(payload.add_entry.strip()[:200])
    elif payload.add_entry is not None:
        added = payload.add_entry.strip()[:200]
        if added:
            current_entries.append(added)
        current_entries = current_entries[:15]
    elif payload.remove_entry_index is not None:
        if 0 <= payload.remove_entry_index < len(current_entries):
            current_entries.pop(payload.remove_entry_index)
    elif payload.nutrition_text is not None:
        raw_txt = payload.nutrition_text.strip()
        current_entries = [raw_txt[:200]] if raw_txt else []

    nut_text = "; ".join(current_entries)[:600]
    checkin.nutrition_entries_json = json.dumps(current_entries, ensure_ascii=False)
    checkin.nutrition_text = nut_text

    if payload.hydration_level is not None:
        checkin.hydration_level = hyd_code
        checkin.water_glasses = HYDRATION_LEVELS[hyd_code]["legacy_glasses"] if hyd_code else 0
    elif payload.water_glasses is not None:
        wg = int(payload.water_glasses)
        checkin.water_glasses = wg
        if wg <= 0:
            checkin.hydration_level = ""
        elif wg <= 3:
            checkin.hydration_level = "under_1l"
        elif wg <= 7:
            checkin.hydration_level = "1_2l"
        elif wg <= 10:
            checkin.hydration_level = "2_3l"
        else:
            checkin.hydration_level = "3l_plus"

    nutrition_nlp = await analyze_nutrition_text(nut_text)
    extracted_flags = list(nutrition_nlp.get("flags") or [])
    unrecognized_items = list(nutrition_nlp.get("unrecognized_items") or [])

    # Синхронизируем с legacy meals_tags_json для ML-признаков NHANES и проверки ограничений врача
    mapped_tags: list[str] = []
    if payload.meals_tags:
        for t in payload.meals_tags:
            ct = str(t).strip().lower()[:32]
            if ct in ALLOWED_MEAL_TAGS and ct not in mapped_tags:
                mapped_tags.append(ct)
    flag_to_tag = {
        "protein": "protein",
        "veggies": "vegetables",
        "sweet": "sweet",
        "fatty_fastfood": "fastfood",
        "late_meal": "late_meal",
    }
    for fl in extracted_flags:
        tg = flag_to_tag.get(fl)
        if tg and tg not in mapped_tags:
            mapped_tags.append(tg)
    if nut_text and extracted_flags and "fatty_fastfood" not in extracted_flags:
        if "homemade" not in mapped_tags:
            mapped_tags.append("homemade")
    checkin.meals_tags_json = json.dumps(mapped_tags, ensure_ascii=False)

    merged_flags = merge_sphere_nlp_flags(checkin.nlp_flags_json, "nutrition", nutrition_nlp)
    checkin.nlp_flags_json = json.dumps(merged_flags, ensure_ascii=False)
    checkin.daily_goal_text = ""

    await db.commit()
    state = await build_dashboard_state(db, user)
    resp = _format_checkin_response(state)
    resp["unrecognized_items"] = unrecognized_items
    return resp


@router.post("/checkins/activity")
async def checkin_activity(
    payload: ActivityCheckinRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkin, _ = await _get_or_create_today_checkin(db, user)

    act_code = (payload.activity_level or "").strip().lower()
    raw_intensity = (payload.activity_intensity or "").strip().lower()
    if raw_intensity and raw_intensity not in ACTIVITY_INTENSITIES:
        raise HTTPException(status_code=400, detail="Некорректная интенсивность тренировки (light | moderate | high).")

    if act_code:
        if act_code not in ACTIVITY_LEVELS:
            raise HTTPException(status_code=400, detail="Некорректный уровень движения.")
        meta = ACTIVITY_LEVELS[act_code]
        note_clean = (payload.activity_note if payload.activity_note is not None else payload.activity_title).strip()
        checkin.activity_level = act_code
        checkin.activity_intensity = raw_intensity if act_code == "workout" else ""
        checkin.activity_note = note_clean
        checkin.activity_title = (note_clean or meta["title"])[:128]
        default_mins = (
            int(ACTIVITY_INTENSITIES[raw_intensity]["legacy_minutes"])
            if act_code == "workout" and raw_intensity in ACTIVITY_INTENSITIES
            else int(meta["legacy_minutes"])
        )
        checkin.activity_minutes = (
            max(0, min(300, int(payload.activity_minutes)))
            if payload.activity_minutes is not None
            else default_mins
        )
        if payload.activity_steps is not None:
            checkin.activity_steps = max(0, min(100000, int(payload.activity_steps)))
        checkin.activity_done = True
    else:
        # Обратная совместимость со старым форматом запроса
        title = (payload.activity_note or payload.activity_title or "").strip()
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
            checkin.activity_level = ""
            checkin.activity_minutes = 0
            checkin.activity_steps = 0
            checkin.activity_title = ""
            checkin.activity_note = ""
        else:
            prev_minutes = max(0, int(checkin.activity_minutes or 0))
            prev_steps = max(0, int(checkin.activity_steps or 0))
            if payload.mode == "add":
                new_minutes = min(300, prev_minutes + max(0, int(delta_minutes or 0)))
                new_steps = min(60000, prev_steps + max(0, int(payload.activity_steps or 0)))
            else:
                new_minutes = prev_minutes if delta_minutes is None else max(0, min(300, int(delta_minutes)))
                new_steps = prev_steps if payload.activity_steps is None else max(0, min(60000, int(payload.activity_steps)))
            checkin.activity_minutes = new_minutes
            checkin.activity_steps = new_steps
            checkin.activity_note = title
            checkin.activity_title = (title or ("Движение за день" if (new_minutes > 0 or new_steps > 0) else ""))[:128]
            checkin.activity_done = bool(new_minutes > 0 or new_steps > 0)
            if new_minutes >= 40 or new_steps >= 10000:
                checkin.activity_level = "workout"
            elif new_minutes >= 28 or new_steps >= 7000:
                checkin.activity_level = "active_day"
            elif new_minutes >= 12 or new_steps >= 3500:
                checkin.activity_level = "short_walk"
            elif new_minutes > 0 or new_steps > 0:
                checkin.activity_level = "minimal"

    activity_nlp = await analyze_activity_text(
        checkin.activity_note or "",
        checkin.activity_level or "",
        explicit_intensity=checkin.activity_intensity or None,
    )
    merged_flags = merge_sphere_nlp_flags(checkin.nlp_flags_json, "activity", activity_nlp)
    checkin.nlp_flags_json = json.dumps(merged_flags, ensure_ascii=False)
    checkin.daily_goal_text = ""

    await db.commit()
    state = await build_dashboard_state(db, user)
    return _format_checkin_response(state)
