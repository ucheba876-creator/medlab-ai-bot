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

# === Честная экономика XP (Спринт 3 Волна 4: сдержанная шкала + анти-чит) ===
SPHERE_CHECKIN_XP = 7          # Базовый чек-ин сферы (1 раз в сутки за реальное заполнение)
ALL_SPHERES_BONUS_XP = 10      # Дневной бонус за заполнение всех 4 сфер (1 раз в сутки)
FOCUS_SESSION_XP = 12          # Завершённая честная сессия фокуса (>=80% времени, без ухода >20 сек)
FOCUS_DAILY_LIMIT = 2          # Максимум 2 оплачиваемые XP сессии фокуса в сутки
COACH_DONE_XP = 8              # Реальный выполненный шаг из рекомендаций Коуча
COACH_DONE_DAILY_LIMIT = 2     # Строгий лимит: не более 2 шагов Коуча с XP в сутки
DOCTOR_ORDER_DONE_XP = 6       # Выполнение регулярного назначения врача
DOCTOR_ORDER_DAILY_LIMIT = 2   # Не более 2 начислений за назначения в сутки
LABS_SAVED_XP = 15             # Сохранение бланка анализов (не более 1 раза в сутки)

# Настройка «Ритм дня» («Щадящий» / «Стандартный» / «Интенсивный»)
DAILY_RHYTHMS: dict[str, dict[str, Any]] = {
    "gentle": {
        "code": "gentle",
        "title": "Щадящий",
        "subtitle": "Мягкое восстановление при усталости, недосыпе или высокой загрузке",
        "activity_target_minutes": 20,
        "activity_target_steps": 5000,
        "water_target_glasses": 5,
        "sleep_optimal_min": 7.5,
        "sleep_optimal_max": 9.0,
        "coach_hint": (
            "Выбран щадящий ритм дня: предлагай бережное восстановление без интенсивных нагрузок, "
            "простые быстрые шаги и приоритет отдыха."
        ),
    },
    "standard": {
        "code": "standard",
        "title": "Стандартный",
        "subtitle": "Ровный ежедневный баланс учёбы, работы, движения и отдыха",
        "activity_target_minutes": 30,
        "activity_target_steps": 7500,
        "water_target_glasses": 6,
        "sleep_optimal_min": 7.0,
        "sleep_optimal_max": 8.5,
        "coach_hint": (
            "Выбран стандартный ритм дня: поддерживай умеренную ежедневную активность "
            "(около 30 минут движения или 7500 шагов) и стабильный режим сна и питания."
        ),
    },
    "intensive": {
        "code": "intensive",
        "title": "Интенсивный",
        "subtitle": "Регулярные тренировки, высокий тонус и повышенный запрос на восстановление",
        "activity_target_minutes": 45,
        "activity_target_steps": 10000,
        "water_target_glasses": 8,
        "sleep_optimal_min": 7.5,
        "sleep_optimal_max": 9.0,
        "coach_hint": (
            "Выбран интенсивный ритм дня: учитывай регулярные тренировки (45+ минут движения или 10000 шагов), "
            "достаточный белок, водный баланс и качественное восстановление мышц и сна."
        ),
    },
}

SLEEP_QUALITY_LABELS = {
    "refreshed": "Бодро",
    "normal": "Нормально",
    "groggy": "Не выспался",
}

# Библиотека карточек активности и тренировок (от микро-разминки до полноценной тренировки)
ACTIVITY_LIBRARY = [
    {"code": "eye_posture_break", "title": "Перерыв для осанки и глаз", "minutes": 5, "category": "micro"},
    {"code": "neck_shoulders", "title": "Мягкая разгрузка шеи и плеч", "minutes": 8, "category": "spine"},
    {"code": "spine_warmup", "title": "Разминка для грудного отдела спины", "minutes": 10, "category": "spine"},
    {"code": "morning_joints", "title": "Утренняя суставная гимнастика", "minutes": 10, "category": "warmup"},
    {"code": "post_study_stretch", "title": "Растяжка после пар или ноутбука", "minutes": 10, "category": "stretch"},
    {"code": "breathing_stretch", "title": "Дыхательная растяжка вечером", "minutes": 10, "category": "relax"},
    {"code": "hips_lower_back", "title": "Мобильность таза и поясницы", "minutes": 12, "category": "spine"},
    {"code": "walk_15", "title": "Прогулка на свежем воздухе", "minutes": 15, "category": "walk"},
    {"code": "evening_walk_20", "title": "Спокойная прогулка 20 мин", "minutes": 20, "category": "walk"},
    {"code": "brisk_walk_30", "title": "Бодрая ходьба 30 мин", "minutes": 30, "category": "walk"},
    {"code": "home_workout_30", "title": "Домашняя тренировка / ОФП", "minutes": 30, "category": "workout"},
    {"code": "cardio_strength_45", "title": "Полноценная тренировка 45 мин", "minutes": 45, "category": "workout"},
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

AGE_MIN = 18
AGE_MAX = 50
AGE_RANGE_ERROR_RU = (
    "Сейчас MedLab работает с возрастными нормами от 18 до 50 лет. "
    "Для других возрастов требуются отдельные медицинские референсы — "
    "поддержка аудитории 50+ запланирована в будущих обновлениях."
)

ALLOWED_MEAL_TAGS = {
    "homemade",
    "protein",
    "vegetables",
    "fruit",
    "breakfast",
    "sweet",
    "fastfood",
    "soda",
    "late_meal",
}

MILESTONE_BADGES = [
    {"days": 3, "code": "streak_3", "icon": "spark", "title": "3 дня подряд", "subtitle": "Начало серии"},
    {"days": 7, "code": "streak_7", "icon": "shield", "title": "7 дней подряд", "subtitle": "Неделя в ритме"},
    {"days": 14, "code": "streak_14", "icon": "star", "title": "14 дней подряд", "subtitle": "Две недели"},
    {"days": 30, "code": "streak_30", "icon": "crown", "title": "30 дней подряд", "subtitle": "Месяц привычки"},
]


def is_valid_adult_age(age: int | None) -> bool:
    return age is not None and AGE_MIN <= int(age) <= AGE_MAX


def normalize_daily_rhythm(code: str | None) -> str:
    cleaned = (code or "").strip().lower()
    return cleaned if cleaned in DAILY_RHYTHMS else "standard"


def get_rhythm_meta(code: str | None) -> dict[str, Any]:
    return dict(DAILY_RHYTHMS[normalize_daily_rhythm(code)])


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
            hint = "отдайте приоритет запечённым блюдам, рыбе и свежим овощам вместо фритюра"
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
    daily_rhythm: str | None = "standard",
) -> dict:
    """Прозрачная формула 4 колец (0..100), Индекса здоровья и «Фокуса дня» с учётом daily_rhythm."""
    rhythm = get_rhythm_meta(daily_rhythm)
    target_min = int(rhythm["activity_target_minutes"])
    target_steps = int(rhythm["activity_target_steps"])
    water_target = int(rhythm["water_target_glasses"])

    lab_hint = lifestyle_lab_focus["hint"] if lifestyle_lab_focus else ""
    lab_label = lifestyle_lab_focus["markers_label"] if lifestyle_lab_focus else ""

    if not checkin:
        if lifestyle_lab_focus:
            goal = (
                f"Отметьте сон и самочувствие за полминуты, а с учётом анализов ({lab_label}) сегодня {lab_hint}."
            )
        else:
            goal = (
                f"Ритм «{rhythm['title']}»: ориентир на сегодня — {target_min} мин движения "
                f"(или {target_steps:,} шагов)".replace(",", " ")
                + f" и {water_target} ст. воды."
            )
        return {
            "sleep": 0,
            "stress": 0,
            "nutrition": 0,
            "activity": 0,
            "health_index": 0,
            "dynamic_goal": goal,
        }

    # 1. Кольцо сна (0..100): длительность + субъективное самочувствие после сна
    sh = checkin.sleep_hours
    sq = (getattr(checkin, "sleep_quality", "") or "").strip().lower()
    quality_mod = 6 if sq == "refreshed" else (-10 if sq == "groggy" else 0)

    if sh is None:
        sleep_ring = 20 if checkin.sleep_bedtime else 0
    else:
        if 7.0 <= sh <= 9.0:
            base_sleep = 95
        elif 6.5 <= sh < 7.0 or 9.0 < sh <= 10.0:
            base_sleep = 82
        elif 6.0 <= sh < 6.5 or 10.0 < sh <= 11.0:
            base_sleep = 68
        elif 5.0 <= sh < 6.0:
            base_sleep = 52
        else:
            base_sleep = 36
        sleep_ring = max(15, min(100, base_sleep + quality_mod))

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
        water_pts = round(30 * min(1.0, water / max(1, water_target)))
        nutrition_ring = min(100, nutrition_ring + water_pts)

    # 4. Кольцо активности (0..100): честная пропорция к дневной норме выбранного ритма (минуты + шаги)
    act_min = max(0, int(checkin.activity_minutes or 0))
    act_steps = max(0, int(getattr(checkin, "activity_steps", 0) or 0))
    if not checkin.activity_done and act_min == 0 and act_steps == 0:
        activity_ring = 0
    else:
        min_ratio = act_min / max(1, target_min)
        steps_ratio = act_steps / max(1, target_steps)
        combined_ratio = min_ratio + steps_ratio
        if combined_ratio <= 0:
            activity_ring = 0
        else:
            activity_ring = min(100, max(5, round(100 * combined_ratio)))

    health_index = round(
        0.30 * sleep_ring + 0.25 * stress_ring + 0.25 * nutrition_ring + 0.20 * activity_ring
    )

    # Динамический «Фокус дня» с учётом сна, стресса, выбранного ритма дня и lifestyle-анализов
    if (sh is not None and sh < 6.0) or sq == "groggy":
        if lifestyle_lab_focus:
            dynamic_goal = (
                f"Неполное восстановление после сна — держите бережный темп и ранний отбой, "
                f"а с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            dynamic_goal = (
                f"После короткого или тяжёлого сна лучше снизить нагрузку: {water_target} ст. воды, "
                "лёгкая прогулка без перегрузок и отбой пораньше."
            )
    elif sl is not None and sl >= 4:
        if lifestyle_lab_focus:
            dynamic_goal = (
                f"Высокое напряжение сегодня: сделайте 2 минуты спокойного дыхания, "
                f"а с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            dynamic_goal = "Высокое напряжение сегодня: сделайте 2 минуты дыхания и короткую прогулку без телефона."
    elif lifestyle_lab_focus:
        dynamic_goal = f"С учётом показателей ({lab_label}) и ритма «{rhythm['title']}»: {lab_hint}."
    elif activity_ring < 100:
        rem_min = max(5, round(target_min * (1.0 - activity_ring / 100.0)))
        steps_fmt = f"{target_steps:,}".replace(",", " ")
        dynamic_goal = (
            f"Ритм «{rhythm['title']}»: до закрытия кольца движения осталось около {rem_min} мин активности "
            f"(дневной ориентир — {target_min} мин или {steps_fmt} шагов)."
        )
    else:
        dynamic_goal = (
            f"Ритм «{rhythm['title']}» поддержан. Сохраните водный баланс ({water_target} ст.) "
            "и спокойный вечер без экранов за 20 минут до сна."
        )

    return {
        "sleep": sleep_ring,
        "stress": stress_ring,
        "nutrition": nutrition_ring,
        "activity": activity_ring,
        "health_index": health_index,
        "dynamic_goal": checkin.daily_goal_text or dynamic_goal,
    }


def compute_rank(xp_14d: int) -> dict:
    """Лестница рангов за последние 14 дней: Начальный шаг -> Уверенный темп -> Высокий тонус -> Эталон дисциплины."""
    if xp_14d >= 350:
        return {"code": "iron", "title": "Эталон дисциплины", "next_threshold": None}
    if xp_14d >= 200:
        return {"code": "strong", "title": "Высокий тонус", "next_threshold": 350}
    if xp_14d >= 80:
        return {"code": "steady", "title": "Уверенный темп", "next_threshold": 200}
    return {"code": "starter", "title": "Начальный шаг", "next_threshold": 80}


def compute_badge_temperature(days_without_marks: int | None) -> dict:
    """Статус регулярности без давления и слов «срыв/штраф/вина» (На пике / Импульс слабеет / Почти угас / Ждёт искры)."""
    if days_without_marks is None or days_without_marks >= 14:
        return {
            "status": "cold",
            "days_idle": days_without_marks if days_without_marks is not None else 14,
            "label": "Ждёт искры",
            "message": "Любая отметка сегодня обновит баланс дня и запустит серию.",
        }
    if days_without_marks <= 2:
        return {
            "status": "warm",
            "days_idle": days_without_marks,
            "label": "На пике",
            "message": "Регулярный ритм сохранён — продолжайте в удобном для себя темпе.",
        }
    if days_without_marks <= 6:
        return {
            "status": "cooling",
            "days_idle": days_without_marks,
            "label": "Импульс слабеет",
            "message": "Не было отметок пару дней — начните с любой одной сферы.",
        }
    return {
        "status": "almost_cold",
        "days_idle": days_without_marks,
        "label": "Почти угас",
        "message": "Около недели без отметок — короткая запись сна или воды вернёт темп.",
    }


def compute_longest_streak(active_dates: list[str]) -> int:
    """Находит максимальную непрерывную серию дней за всё время для честной выдачи наград."""
    if not active_dates:
        return 0
    parsed_days = sorted({date.fromisoformat(d) for d in active_dates})
    best = 1
    current = 1
    for idx in range(1, len(parsed_days)):
        if (parsed_days[idx] - parsed_days[idx - 1]).days == 1:
            current += 1
            if current > best:
                best = current
        else:
            current = 1
    return best


def compute_streaks(active_dates_desc: list[str], sleep_ok_dates_desc: list[str], today: date) -> tuple[int, int]:
    """Считает общий стрик и стрик здорового сна (7–9 ч) в локальном поясе пользователя."""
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
    """Идемпотентно начисляет XP по (user_id, date, type) строго не более 1 раза за локальные сутки."""
    await db.flush()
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
    await db.flush()
    return xp_amount


def has_any_checkin_sphere(checkin: DailyCheckin | None) -> bool:
    """Проверяет, что в записи дня реально заполнена хотя бы одна сфера (защита от пустых строк в стрике)."""
    if not checkin:
        return False
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0:
        return True
    if checkin.stress_level is not None:
        return True
    if (checkin.water_glasses or 0) > 0:
        return True
    try:
        tags = json.loads(checkin.meals_tags_json or "[]")
        if isinstance(tags, list) and len(tags) > 0:
            return True
    except Exception:
        pass
    act_min = int(checkin.activity_minutes or 0)
    act_steps = int(getattr(checkin, "activity_steps", 0) or 0)
    return bool(checkin.activity_done) and (act_min > 0 or act_steps > 0)


def is_all_four_spheres_filled(checkin: DailyCheckin | None) -> bool:
    """Проверяет, что за сегодня реально заполнены все 4 сферы (для дневного бонуса)."""
    if not checkin:
        return False
    sleep_ok = checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0
    stress_ok = checkin.stress_level is not None
    try:
        tags = json.loads(checkin.meals_tags_json or "[]")
        tags_ok = isinstance(tags, list) and len(tags) > 0
    except Exception:
        tags_ok = False
    nutrition_ok = tags_ok or (checkin.water_glasses or 0) > 0
    act_min = int(checkin.activity_minutes or 0)
    act_steps = int(getattr(checkin, "activity_steps", 0) or 0)
    activity_ok = bool(checkin.activity_done) and (act_min >= 5 or act_steps >= 500)
    return sleep_ok and stress_ok and nutrition_ok and activity_ok


async def maybe_award_all_spheres_bonus(
    db: AsyncSession,
    user_id: int,
    checkin: DailyCheckin | None,
    local_date_str: str,
) -> int:
    """Начисляет бонус за закрытие всех 4 сфер за день не более 1 раза в сутки."""
    if not is_all_four_spheres_filled(checkin):
        return 0
    return await award_xp_once_per_day(
        db,
        user_id=user_id,
        local_date_str=local_date_str,
        xp_type="all_spheres_bonus",
        xp_amount=ALL_SPHERES_BONUS_XP,
    )


async def build_dashboard_state(db: AsyncSession, user: User) -> dict:
    today = local_today(user.timezone)
    today_iso = today.isoformat()
    window_start = (today - timedelta(days=13)).isoformat()
    rhythm_meta = get_rhythm_meta(getattr(user, "daily_rhythm", "standard"))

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
        daily_rhythm=rhythm_meta["code"],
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

    xp_today = int(
        await db.scalar(
            select(func.coalesce(func.sum(XPEvent.xp), 0)).where(
                XPEvent.user_id == user.id,
                XPEvent.date == today_iso,
            )
        )
        or 0
    )

    checkin_rows = (
        await db.scalars(
            select(DailyCheckin)
            .where(DailyCheckin.user_id == user.id)
            .order_by(DailyCheckin.date.desc())
        )
    ).all()
    xp_dates = (
        await db.scalars(
            select(func.distinct(XPEvent.date))
            .where(
                XPEvent.user_id == user.id,
                XPEvent.xp > 0,
                XPEvent.type != "labs_saved",
            )
            .order_by(XPEvent.date.desc())
        )
    ).all()

    valid_checkin_dates = {c.date for c in checkin_rows if has_any_checkin_sphere(c)}
    all_active_dates = sorted(valid_checkin_dates | set(xp_dates), reverse=True)
    sleep_good_dates = [
        c.date
        for c in checkin_rows
        if c.sleep_hours is not None and 7.0 <= float(c.sleep_hours) <= 9.0
    ]

    streak_days, sleep_streak_days = compute_streaks(all_active_dates, sleep_good_dates, today)
    best_streak_days = max(streak_days, compute_longest_streak(all_active_dates))
    streak_active_today = today_iso in all_active_dates

    if all_active_dates:
        last_date_obj = date.fromisoformat(all_active_dates[0])
        days_idle = max(0, (today - last_date_obj).days)
    else:
        days_idle = None

    badges = [{**b, "unlocked": best_streak_days >= b["days"]} for b in MILESTONE_BADGES]

    meals_tags = []
    if today_checkin and today_checkin.meals_tags_json:
        try:
            meals_tags = json.loads(today_checkin.meals_tags_json)
        except Exception:
            meals_tags = []

    sleep_quality_code = (getattr(today_checkin, "sleep_quality", "") or "") if today_checkin else ""

    return {
        "date": today_iso,
        "timezone": user.timezone,
        "daily_rhythm": rhythm_meta,
        "rhythm_options": list(DAILY_RHYTHMS.values()),
        "rings": {
            "sleep": rings["sleep"],
            "stress": rings["stress"],
            "nutrition": rings["nutrition"],
            "activity": rings["activity"],
        },
        "all_spheres_completed_today": is_all_four_spheres_filled(today_checkin),
        "health_index": rings["health_index"],
        "dynamic_goal": rings["dynamic_goal"],
        "lab_focus": lifestyle_lab_focus,
        "streak_days": streak_days,
        "best_streak_days": best_streak_days,
        "sleep_streak_days": sleep_streak_days,
        "streak_active_today": streak_active_today,
        "xp_14d": xp_14d,
        "xp_today": xp_today,
        "xp_rules": {
            "sphere_xp": SPHERE_CHECKIN_XP,
            "all_spheres_bonus_xp": ALL_SPHERES_BONUS_XP,
            "focus_xp": FOCUS_SESSION_XP,
            "focus_daily_limit": FOCUS_DAILY_LIMIT,
            "coach_xp": COACH_DONE_XP,
            "coach_daily_limit": COACH_DONE_DAILY_LIMIT,
        },
        "rank": compute_rank(xp_14d),
        "badge_temperature": compute_badge_temperature(days_idle),
        "badges": badges,
        "today_checkin": {
            "sleep_bedtime": today_checkin.sleep_bedtime if today_checkin else None,
            "sleep_waketime": today_checkin.sleep_waketime if today_checkin else None,
            "sleep_hours": today_checkin.sleep_hours if today_checkin else None,
            "sleep_quality": sleep_quality_code,
            "sleep_quality_label": SLEEP_QUALITY_LABELS.get(sleep_quality_code, ""),
            "stress_level": today_checkin.stress_level if today_checkin else None,
            "stress_reason": today_checkin.stress_reason if today_checkin else "",
            "meals_tags": meals_tags,
            "water_glasses": today_checkin.water_glasses if today_checkin else 0,
            "activity_done": today_checkin.activity_done if today_checkin else False,
            "activity_minutes": today_checkin.activity_minutes if today_checkin else 0,
            "activity_steps": int(getattr(today_checkin, "activity_steps", 0) or 0) if today_checkin else 0,
            "activity_title": today_checkin.activity_title if today_checkin else "",
        },
        "activity_library": ACTIVITY_LIBRARY,
    }
