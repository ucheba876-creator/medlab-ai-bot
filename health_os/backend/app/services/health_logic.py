import json
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.demo_seed import get_user_tz
from app.models import DailyCheckin, FocusSession, LabResult, User, XPEvent
from app.services.clinical_markers import (
    LIFESTYLE_CODES,
    MARKERS,
    marker_direction,
    marker_name,
    marker_panel,
    marker_status_code,
    normalize_gender,
    panel_title,
)

# Библиотека из 9 карточек безопасной активности без шагомера (MAIN_PROJECT.md §2)
ACTIVITY_LIBRARY = [
    {"code": "walk_15", "title": "Прогулка на свежем воздухе 15 мин", "minutes": 15, "category": "walk"},
    {"code": "spine_warmup", "title": "Разминка для грудного отдела спины", "minutes": 10, "category": "spine"},
    {"code": "neck_shoulders", "title": "Мягкая разгрузка шеи и плеч", "minutes": 8, "category": "spine"},
    {"code": "morning_joints", "title": "Утренняя суставная гимнастика", "minutes": 10, "category": "warmup"},
    {"code": "post_study_stretch", "title": "Растяжка после пар / ноутбука", "minutes": 10, "category": "stretch"},
    {"code": "evening_walk_20", "title": "Спокойная вечерняя прогулка 20 мин", "minutes": 20, "category": "walk"},
    {"code": "hips_lower_back", "title": "Мобильность таза и поясницы без рывков", "minutes": 12, "category": "spine"},
    {"code": "eye_posture_break", "title": "Перерыв для осанки и глаз 5 мин", "minutes": 5, "category": "micro"},
    {"code": "breathing_stretch", "title": "Дыхательная растяжка перед сном", "minutes": 10, "category": "relax"},
]

# 4 быстрых пресета таймера фокуса (MAIN_PROJECT.md §2, §6)
FOCUS_PRESETS = {
    "sleep_detox_20m": {
        "code": "sleep_detox_20m",
        "title": "Фокус на сон (цифровой детокс 20 мин)",
        "target_seconds": 1200,
        "sphere": "sleep",
    },
    "warmup_10m": {
        "code": "warmup_10m",
        "title": "Фокус на зарядку / разминку (10 мин)",
        "target_seconds": 600,
        "sphere": "activity",
    },
    "breathing_2m": {
        "code": "breathing_2m",
        "title": "Дыхание и антистресс (2 мин)",
        "target_seconds": 120,
        "sphere": "stress",
    },
    "walk_15m": {
        "code": "walk_15m",
        "title": "Прогулка без телефона (15 мин)",
        "target_seconds": 900,
        "sphere": "activity",
    },
}

MILESTONE_BADGES = [
    {"days": 3, "code": "streak_3", "title": "3 дня в ритме"},
    {"days": 7, "code": "streak_7", "title": "Неделя заботы о себе"},
    {"days": 14, "code": "streak_14", "title": "2 недели устойчивости"},
    {"days": 30, "code": "streak_30", "title": "Месяц привычки"},
]


def local_today(tz_name: str = "Asia/Almaty") -> date:
    return datetime.now(get_user_tz(tz_name)).date()


def calc_sleep_hours(bedtime: str | None, waketime: str | None) -> float | None:
    """Считает длительность сна по строкам HH:MM (с переходом через полночь)."""
    if not bedtime or not waketime:
        return None
    try:
        bh, bm = [int(x) for x in bedtime.strip().split(":")[:2]]
        wh, wm = [int(x) for x in waketime.strip().split(":")[:2]]
        b_min = bh * 60 + bm
        w_min = wh * 60 + wm
        diff_min = (w_min - b_min) if w_min >= b_min else (24 * 60 - b_min + w_min)
        return round(diff_min / 60.0, 2)
    except Exception:
        return None


def build_lifestyle_lab_focus(
    latest_lifestyle_vals: dict[str, float],
    gender: str | None,
) -> dict[str, Any] | None:
    """Формирует мягкий бытовой приоритет для «Фокуса дня» ТОЛЬКО по lifestyle-маркерам."""
    if not latest_lifestyle_vals:
        return None
    gk = normalize_gender(gender)

    def is_low(c: str) -> bool:
        return c in latest_lifestyle_vals and marker_direction(c, gk, latest_lifestyle_vals[c]) == "low"

    def is_high(c: str) -> bool:
        return c in latest_lifestyle_vals and marker_direction(c, gk, latest_lifestyle_vals[c]) == "high"

    def is_dev(c: str) -> bool:
        return c in latest_lifestyle_vals and marker_status_code(c, gk, latest_lifestyle_vals[c]) != "green"

    energy_hits = [c for c in ("FERRITIN", "IRON", "HGB", "VITB12", "FOLATE") if is_low(c)]
    if energy_hits:
        names = ", ".join(marker_name(c, "ru").lower() for c in energy_hits[:2])
        return {
            "panel": "energy_iron",
            "panel_title": panel_title("energy_iron", "ru"),
            "markers": energy_hits,
            "markers_label": names,
            "hint": "включите белковое блюдо со свежими овощами и не запивайте основные приёмы пищи крепким чаем или кофе",
        }

    sleep_hits = [c for c in ("VITD", "MG") if is_low(c)] + (["CORT"] if is_high("CORT") else [])
    if sleep_hits:
        names = ", ".join(marker_name(c, "ru").lower() for c in sleep_hits[:2])
        if "VITD" in sleep_hits and len(sleep_hits) == 1:
            hint = "выделите 15–20 минут на прогулку при дневном свете и поддержите рацион рыбой или яйцами"
        else:
            hint = "отложите телефон за 30 минут до сна и добавьте в рацион простые источники магния (гречку, орехи или зелень)"
        return {
            "panel": "sleep_stress_thyroid",
            "panel_title": panel_title("sleep_stress_thyroid", "ru"),
            "markers": sleep_hits,
            "markers_label": names,
            "hint": hint,
        }

    sugar_hits = [c for c in ("GLU", "HBA1C", "INS") if is_high(c)]
    lipid_hits = [c for c in ("CHOL", "LDL", "TG", "UA") if is_high(c)] + (["HDL"] if is_low("HDL") else [])
    if sugar_hits or lipid_hits:
        combined = sugar_hits + [c for c in lipid_hits if c not in sugar_hits]
        names = ", ".join(marker_name(c, "ru").lower() for c in combined[:2])
        if sugar_hits:
            hint = "держите ровный режим питания без сладких напитков и быстрых углеводов во второй половине дня"
        elif "UA" in lipid_hits and len(lipid_hits) == 1:
            hint = "поддержите спокойный питьевой режим чистой водой без сладкой газировки"
        else:
            hint = "отдайте приоритет запечённым или отварным блюдам и овощам вместо жареного"
        return {
            "panel": "metabolism_nutrition",
            "panel_title": panel_title("metabolism_nutrition", "ru"),
            "markers": combined,
            "markers_label": names,
            "hint": hint,
        }

    rec_hits = [c for c in ("ZN", "K", "NA", "CK") if is_dev(c)]
    if rec_hits:
        names = ", ".join(marker_name(c, "ru").lower() for c in rec_hits[:2])
        hint = (
            "выберите мягкое восстановление без силовых перегрузок и поддержите водный баланс"
            if is_high("CK")
            else "поддержите водно-минеральный баланс чистой водой и домашней едой без избытка соли"
        )
        return {
            "panel": "immunity_recovery",
            "panel_title": panel_title("immunity_recovery", "ru"),
            "markers": rec_hits,
            "markers_label": names,
            "hint": hint,
        }

    # Если есть редкое отклонение вверх в прочих lifestyle-маркерах (например, высокий HGB/IRON)
    other_lifestyle = [c for c in LIFESTYLE_CODES if is_dev(c)]
    if other_lifestyle:
        first = other_lifestyle[0]
        p_code = marker_panel(first)
        return {
            "panel": p_code,
            "panel_title": panel_title(p_code, "ru"),
            "markers": other_lifestyle,
            "markers_label": marker_name(first, "ru").lower(),
            "hint": "поддерживайте спокойный питьевой режим и ровный график сна и питания",
        }

    return None


def compute_rings_and_index(
    checkin: DailyCheckin | None,
    breathing_done_today: bool = False,
    lifestyle_lab_focus: dict[str, Any] | None = None,
) -> dict:
    """Прозрачная формула 4 колец (0..100), Индекса здоровья и «Фокуса дня»."""
    lab_hint = lifestyle_lab_focus["hint"] if lifestyle_lab_focus else ""
    lab_label = lifestyle_lab_focus["markers_label"] if lifestyle_lab_focus else ""

    if not checkin:
        if lifestyle_lab_focus:
            goal = (
                f"Отметьте сон и самочувствие за минуту, а с учётом анализов ({lab_label}) сегодня {lab_hint}."
            )
        else:
            goal = "Начните с короткой отметки сна и самочувствия — это займёт меньше минуты."
        return {
            "sleep": 0,
            "stress": 0,
            "nutrition": 0,
            "activity": 0,
            "health_index": 0,
            "dynamic_goal": goal,
        }

    # 1. Кольцо сна (0..100)
    sh = checkin.sleep_hours
    if sh is None:
        sleep_ring = 25 if checkin.sleep_bedtime else 0
    elif 7.0 <= sh <= 8.5:
        sleep_ring = 100
    elif 6.5 <= sh < 7.0 or 8.5 < sh <= 9.5:
        sleep_ring = 85
    elif 6.0 <= sh < 6.5 or 9.5 < sh <= 10.5:
        sleep_ring = 70
    elif 5.0 <= sh < 6.0:
        sleep_ring = 55
    else:
        sleep_ring = 40

    # 2. Кольцо стресса / баланса (0..100)
    sl = checkin.stress_level
    stress_map = {1: 100, 2: 85, 3: 70, 4: 55, 5: 45}
    stress_ring = stress_map.get(sl, 0) if sl is not None else 0
    if stress_ring > 0 and breathing_done_today:
        stress_ring = min(100, stress_ring + 15)

    # 3. Кольцо питания без калорий (0..100)
    try:
        tags = json.loads(checkin.meals_tags_json or "[]")
        if not isinstance(tags, list):
            tags = []
    except Exception:
        tags = []
    water = max(0, int(checkin.water_glasses or 0))

    if not tags and water == 0:
        nutrition_ring = 0
    else:
        nutrition_ring = 45 if tags else 20
        healthy_tags = {"homemade", "vegetables", "protein", "fruit", "breakfast"}
        heavy_tags = {"fastfood", "sweet", "soda", "late_meal"}
        if any(t in healthy_tags for t in tags):
            nutrition_ring += 25
        if any(t in heavy_tags for t in tags):
            nutrition_ring = max(40, nutrition_ring - 10)
        nutrition_ring = min(100, nutrition_ring + min(30, water * 5))

    # 4. Кольцо активности без шагомера (0..100)
    act_min = max(0, int(checkin.activity_minutes or 0))
    if not checkin.activity_done and act_min == 0:
        activity_ring = 0
    elif act_min >= 15:
        activity_ring = 100
    elif act_min >= 10:
        activity_ring = 85
    else:
        activity_ring = 70

    health_index = round(
        0.30 * sleep_ring + 0.25 * stress_ring + 0.25 * nutrition_ring + 0.20 * activity_ring
    )

    # Динамический бережный «Фокус дня» с мягким учётом lifestyle-анализов
    if sh is not None and sh < 6.0:
        if lifestyle_lab_focus:
            dynamic_goal = (
                f"Мало сна прошлой ночью — держите щадящий темп и ранний отбой, а с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            dynamic_goal = "Мало сна прошлой ночью — сегодня щадящий режим: 5 стаканов воды и ранний отбой без перегрузок."
    elif sl is not None and sl >= 4:
        if lifestyle_lab_focus:
            dynamic_goal = (
                f"Высокая нагрузка сегодня: сделайте 2 минуты спокойного дыхания, а с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            dynamic_goal = "Высокая нагрузка сегодня: сделайте 2 минуты дыхания и короткую прогулку без телефона."
    elif lifestyle_lab_focus:
        dynamic_goal = f"С учётом ваших показателей ({lab_label}) мягкий ориентир на сегодня: {lab_hint}."
    elif activity_ring == 0:
        dynamic_goal = "Добавьте 10–15 минут лёгкой разминки или прогулки, чтобы поддержать тонус."
    else:
        dynamic_goal = "Ровный ритм. Поддержите водный баланс и спокойный вечер без экранов за 20 минут до сна."

    return {
        "sleep": sleep_ring,
        "stress": stress_ring,
        "nutrition": nutrition_ring,
        "activity": activity_ring,
        "health_index": health_index,
        "dynamic_goal": checkin.daily_goal_text or dynamic_goal,
    }


def compute_rank(xp_14d: int) -> dict:
    """Ранг дисциплины по сумме XP за скользящее окно 14 дней (MAIN_PROJECT.md §5)."""
    if xp_14d >= 450:
        return {"code": "iron", "title": "Железная дисциплина", "next_threshold": None}
    if xp_14d >= 250:
        return {"code": "strong", "title": "Крепкая форма", "next_threshold": 450}
    if xp_14d >= 100:
        return {"code": "steady", "title": "Уверенный ритм", "next_threshold": 250}
    return {"code": "starter", "title": "Старт привычки", "next_threshold": 100}


def compute_badge_temperature(days_without_marks: int | None) -> dict:
    """Температура значка без наказаний и слов «срыв/штраф/вина» (MAIN_PROJECT.md §5)."""
    if days_without_marks is None or days_without_marks >= 14:
        return {
            "status": "cold",
            "days_idle": days_without_marks if days_without_marks is not None else 14,
            "label": "Значок остыл",
            "message": "Любая честная отметка сегодня сразу вернёт тепло и запустит серию.",
        }
    if days_without_marks <= 2:
        return {
            "status": "warm",
            "days_idle": days_without_marks,
            "label": "Тёплый значок",
            "message": "Привычка в тонусе — продолжайте в комфортном темпе.",
        }
    if days_without_marks <= 6:
        return {
            "status": "cooling",
            "days_idle": days_without_marks,
            "label": "Форма остывает",
            "message": "Форма остывает, вернёмся с лёгкой цели на пару минут.",
        }
    return {
        "status": "almost_cold",
        "days_idle": days_without_marks,
        "label": "Почти остыл",
        "message": "Сделайте любую короткую отметку, чтобы снова согреть значок.",
    }


def compute_streaks(active_dates_desc: list[str], sleep_ok_dates_desc: list[str], today: date) -> tuple[int, int]:
    """Считает общий стрик и стрик здорового сна (7–8.5 ч) в локальном поясе пользователя."""
    active_set = set(active_dates_desc)
    sleep_set = set(sleep_ok_dates_desc)

    def _count_consecutive(d_set: set[str]) -> int:
        if not d_set:
            return 0
        cursor = today if today.isoformat() in d_set else (today - timedelta(days=1))
        if cursor.isoformat() not in d_set:
            return 0
        streak = 0
        while cursor.isoformat() in d_set:
            streak += 1
            cursor -= timedelta(days=1)
        return streak

    return _count_consecutive(active_set), _count_consecutive(sleep_set)


async def award_xp_once_per_day(
    db: AsyncSession,
    user_id: int,
    local_date_str: str,
    xp_type: str,
    xp_amount: int,
) -> int:
    """Начисляет XP за честную отметку сферы не более 1 раза в сутки по типу."""
    existing = await db.scalar(
        select(XPEvent.id).where(
            XPEvent.user_id == user_id,
            XPEvent.date == local_date_str,
            XPEvent.type == xp_type,
        )
    )
    if existing:
        return 0
    db.add(XPEvent(user_id=user_id, date=local_date_str, xp=xp_amount, type=xp_type))
    return xp_amount


async def build_dashboard_state(db: AsyncSession, user: User) -> dict:
    today = local_today(user.timezone)
    today_iso = today.isoformat()
    window_start = (today - timedelta(days=13)).isoformat()

    today_checkin = await db.scalar(
        select(DailyCheckin).where(
            DailyCheckin.user_id == user.id,
            DailyCheckin.date == today_iso,
        )
    )

    day_start_utc = datetime.combine(today, datetime.min.time(), tzinfo=get_user_tz(user.timezone))
    breathing_done = bool(
        await db.scalar(
            select(FocusSession.id).where(
                FocusSession.user_id == user.id,
                FocusSession.preset_code == "breathing_2m",
                FocusSession.completed_at.is_not(None),
                FocusSession.started_at >= day_start_utc,
            )
        )
    )

    # Загружаем последние значения ТОЛЬКО lifestyle-маркеров для мягкого ориентира «Фокус дня»
    lifestyle_rows = (
        await db.scalars(
            select(LabResult)
            .where(LabResult.user_id == user.id, LabResult.marker_code.in_(LIFESTYLE_CODES))
            .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
        )
    ).all()
    latest_lifestyle_vals: dict[str, float] = {}
    for row in lifestyle_rows:
        if row.marker_code in MARKERS and row.marker_code not in latest_lifestyle_vals:
            latest_lifestyle_vals[row.marker_code] = float(row.value)

    lifestyle_lab_focus = build_lifestyle_lab_focus(latest_lifestyle_vals, user.gender)

    rings = compute_rings_and_index(
        today_checkin,
        breathing_done_today=breathing_done,
        lifestyle_lab_focus=lifestyle_lab_focus,
    )

    xp_14d = int(
        await db.scalar(
            select(func.coalesce(func.sum(XPEvent.xp), 0)).where(
                XPEvent.user_id == user.id,
                XPEvent.date >= window_start,
            )
        )
        or 0
    )

    checkin_rows = (
        await db.execute(
            select(DailyCheckin.date, DailyCheckin.sleep_hours)
            .where(DailyCheckin.user_id == user.id)
            .order_by(DailyCheckin.date.desc())
        )
    ).all()
    xp_dates = (
        await db.scalars(
            select(func.distinct(XPEvent.date))
            .where(XPEvent.user_id == user.id)
            .order_by(XPEvent.date.desc())
        )
    ).all()

    all_active_dates = sorted({r[0] for r in checkin_rows} | set(xp_dates), reverse=True)
    sleep_good_dates = [r[0] for r in checkin_rows if r[1] is not None and 7.0 <= float(r[1]) <= 8.5]

    streak_days, sleep_streak_days = compute_streaks(all_active_dates, sleep_good_dates, today)
    max_days = max(streak_days, len(all_active_dates))

    if all_active_dates:
        last_date_obj = date.fromisoformat(all_active_dates[0])
        days_idle = max(0, (today - last_date_obj).days)
    else:
        days_idle = None

    badges = [
        {**b, "unlocked": max_days >= b["days"]}
        for b in MILESTONE_BADGES
    ]

    meals_tags = []
    if today_checkin and today_checkin.meals_tags_json:
        try:
            meals_tags = json.loads(today_checkin.meals_tags_json)
        except Exception:
            meals_tags = []

    return {
        "date": today_iso,
        "timezone": user.timezone,
        "rings": {
            "sleep": rings["sleep"],
            "stress": rings["stress"],
            "nutrition": rings["nutrition"],
            "activity": rings["activity"],
        },
        "health_index": rings["health_index"],
        "dynamic_goal": rings["dynamic_goal"],
        "lab_focus": lifestyle_lab_focus,
        "streak_days": streak_days,
        "sleep_streak_days": sleep_streak_days,
        "xp_14d": xp_14d,
        "rank": compute_rank(xp_14d),
        "badge_temperature": compute_badge_temperature(days_idle),
        "badges": badges,
        "today_checkin": {
            "sleep_bedtime": today_checkin.sleep_bedtime if today_checkin else None,
            "sleep_waketime": today_checkin.sleep_waketime if today_checkin else None,
            "sleep_hours": today_checkin.sleep_hours if today_checkin else None,
            "stress_level": today_checkin.stress_level if today_checkin else None,
            "stress_reason": today_checkin.stress_reason if today_checkin else "",
            "meals_tags": meals_tags,
            "water_glasses": today_checkin.water_glasses if today_checkin else 0,
            "activity_done": today_checkin.activity_done if today_checkin else False,
            "activity_minutes": today_checkin.activity_minutes if today_checkin else 0,
            "activity_title": today_checkin.activity_title if today_checkin else "",
        },
        "activity_library": ACTIVITY_LIBRARY,
    }
