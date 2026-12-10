import json
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.demo_seed import get_user_tz
from app.models import DailyCheckin, LabResult, User
from app.services.checkin_nlp_service import (
    SLEEP_CHIP_CODES,
    SLEEP_DISRUPTION_CODES,
    load_nlp_flags_dict,
    normalize_sleep_tags,
)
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

# Настройка «Ритм дня» («Щадящий» / «Стандартный» / «Интенсивный»)
DAILY_RHYTHMS: dict[str, dict[str, Any]] = {
    "gentle": {
        "code": "gentle",
        "title": "Щадящий",
        "subtitle": "Мягкое восстановление при усталости, недосыпе или высокой загрузке",
        "activity_target_minutes": 20,
        "activity_target_steps": 5000,
        "activity_target_steps_label": "5 000",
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
        "activity_target_steps_label": "7 500",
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
        "activity_target_steps_label": "10 000+",
        "water_target_glasses": 8,
        "sleep_optimal_min": 7.5,
        "sleep_optimal_max": 9.0,
        "coach_hint": (
            "Выбран интенсивный ритм дня: учитывай регулярные тренировки (45+ минут движения или 10 000+ шагов), "
            "достаточный белок, водный баланс и качественное восстановление мышц и сна."
        ),
    },
}

SLEEP_QUALITY_LABELS = {
    "refreshed": "Бодро",
    "normal": "Всё было нормально",
    "groggy": "Со сбоями",
}

STRESS_STATES: dict[str, dict[str, Any]] = {
    "calm": {
        "code": "calm",
        "title": "Спокойно",
        "short_label": "Спокойно",
        "legacy_level": 1,
    },
    "tension": {
        "code": "tension",
        "title": "Умеренное напряжение",
        "short_label": "Умеренное напряжение",
        "legacy_level": 2,
    },
    "high_stress": {
        "code": "high_stress",
        "title": "Высокий стресс",
        "short_label": "Высокий стресс",
        "legacy_level": 4,
    },
    "exhaustion": {
        "code": "exhaustion",
        "title": "Истощение",
        "short_label": "Истощение",
        "legacy_level": 5,
    },
}

HYDRATION_LEVELS: dict[str, dict[str, Any]] = {
    "under_1l": {
        "code": "under_1l",
        "label": "До 1 л",
        "legacy_glasses": 3,
    },
    "1_2l": {
        "code": "1_2l",
        "label": "1–2 л",
        "legacy_glasses": 6,
    },
    "2_3l": {
        "code": "2_3l",
        "label": "2–3 л",
        "legacy_glasses": 9,
    },
    "3l_plus": {
        "code": "3l_plus",
        "label": "3+ л",
        "legacy_glasses": 12,
    },
}

ACTIVITY_LEVELS: dict[str, dict[str, Any]] = {
    "minimal": {
        "code": "minimal",
        "title": "Минимум движения",
        "short_label": "Минимум движения",
        "guide": "в основном сидя",
        "legacy_minutes": 8,
    },
    "short_walk": {
        "code": "short_walk",
        "title": "Короткая прогулка",
        "short_label": "Короткая прогулка",
        "guide": "15–25 мин пешком",
        "legacy_minutes": 20,
    },
    "active_day": {
        "code": "active_day",
        "title": "Активный день",
        "short_label": "Активный день",
        "guide": "много ходьбы, 7 000+",
        "legacy_minutes": 35,
    },
    "workout": {
        "code": "workout",
        "title": "Тренировка",
        "short_label": "Тренировка",
        "guide": "спорт, зал, бег",
        "legacy_minutes": 50,
    },
}

ACTIVITY_INTENSITIES: dict[str, dict[str, Any]] = {
    "light": {"code": "light", "label": "Лёгкая", "legacy_minutes": 30},
    "moderate": {"code": "moderate", "label": "Средняя", "legacy_minutes": 45},
    "high": {"code": "high", "label": "Высокая", "legacy_minutes": 60},
}

SLEEP_CHIP_LABELS_RU = {
    "ok": "Всё было нормально",
    "hard_to_fall_asleep": "Долго засыпал",
    "night_waking": "Просыпался ночью",
    "late_bedtime": "Поздний отбой",
    "noise_environment": "Мешала обстановка / шум",
}

SLEEP_FLAG_LABELS_RU = {
    "hard_to_fall_asleep": "долго засыпал",
    "night_waking": "просыпался ночью",
    "late_bedtime": "поздний отбой",
    "noise_environment": "мешала обстановка / шум",
    # Обратная совместимость со старыми записями БД
    "insomnia": "долго засыпал",
    "night_wakings": "просыпался ночью",
}

STRESS_CATEGORY_LABELS_RU = {
    "study_work": "Учёба и работа",
    "overload": "Дедлайны и перегрузка",
    "sleep_deficit": "Недосып",
    "relationships": "Отношения и общение",
    "finances": "Финансы",
    "health": "Самочувствие",
    "other": "Другие факторы",
}

NUTRITION_FLAG_LABELS_RU = {
    "protein": "Белковые блюда",
    "veggies": "Овощи и фрукты",
    "sweet": "Сладкое и выпечка",
    "fatty_fastfood": "Фастфуд и жареное",
    "late_meal": "Поздний приём пищи",
}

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

AGE_MIN = 18
AGE_MAX = 50
AGE_RANGE_ERROR_RU = (
    "Сейчас MedLab работает с возрастными нормами от 18 до 50 лет. "
    "Для других возрастов требуются отдельные медицинские референсы — "
    "поддержка аудитории 50+ запланирована в будущих обновлениях."
)

HEIGHT_MIN_CM = 120.0
HEIGHT_MAX_CM = 230.0
WEIGHT_MIN_KG = 30.0
WEIGHT_MAX_KG = 250.0
ANTHROPOMETRY_RANGE_ERROR_RU = (
    "Укажите корректные значения антропометрии: рост от 120 до 230 см, вес от 30 до 250 кг "
    "(либо оставьте поля пустыми)."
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


def is_valid_adult_age(age: int | None) -> bool:
    return age is not None and AGE_MIN <= int(age) <= AGE_MAX


def normalize_height_cm(val: float | int | None) -> float | None:
    if val is None:
        return None
    f = float(val)
    if f == 0.0:
        return None
    if not (HEIGHT_MIN_CM <= f <= HEIGHT_MAX_CM):
        raise ValueError(ANTHROPOMETRY_RANGE_ERROR_RU)
    return round(f, 1)


def normalize_weight_kg(val: float | int | None) -> float | None:
    if val is None:
        return None
    f = float(val)
    if f == 0.0:
        return None
    if not (WEIGHT_MIN_KG <= f <= WEIGHT_MAX_KG):
        raise ValueError(ANTHROPOMETRY_RANGE_ERROR_RU)
    return round(f, 1)


def compute_bmi(height_cm: float | None, weight_kg: float | None) -> float | None:
    """Рассчитывает индекс массы тела (вес / рост²) в кг/м²."""
    if height_cm is None or weight_kg is None:
        return None
    h_cm = float(height_cm)
    w_kg = float(weight_kg)
    if h_cm < HEIGHT_MIN_CM or h_cm > HEIGHT_MAX_CM or w_kg < WEIGHT_MIN_KG or w_kg > WEIGHT_MAX_KG:
        return None
    h_m = h_cm / 100.0
    return round(w_kg / (h_m * h_m), 1)


def compute_bmi_note(bmi: float | None, lang: str = "ru") -> str:
    """Возвращает нейтральную клиническую справку по ИМТ без осуждающих ярлыков."""
    if bmi is None:
        return ""
    if (lang or "ru").lower().startswith("kk"):
        if bmi < 18.5:
            return "Стандартты анықтамалық диапазоннан төмен (18.5–24.9 кг/м²)"
        if bmi < 25.0:
            return "Стандартты анықтамалық диапазонда (18.5–24.9 кг/м²)"
        return "Стандартты анықтамалық диапазоннан жоғары (18.5–24.9 кг/м²)"

    if bmi < 18.5:
        return "Ниже стандартного референсного диапазона (18.5–24.9 кг/м²)"
    if bmi < 25.0:
        return "В пределах стандартного референсного диапазона (18.5–24.9 кг/м²)"
    return "Выше стандартного референсного диапазона (18.5–24.9 кг/м²)"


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


def resolve_stress_state(checkin: DailyCheckin | None) -> str:
    """Возвращает нормализованный код состояния стресса (calm | tension | high_stress | exhaustion | '')."""
    if not checkin:
        return ""
    raw_state = (getattr(checkin, "stress_state", "") or "").strip().lower()
    if raw_state in STRESS_STATES:
        return raw_state
    sl = checkin.stress_level
    if sl is None:
        return ""
    if sl <= 1:
        return "calm"
    if sl <= 3:
        return "tension"
    if sl == 4:
        return "high_stress"
    return "exhaustion"


def resolve_hydration_level(checkin: DailyCheckin | None) -> str:
    """Возвращает код объёма жидкости (under_1l | 1_2l | 2_3l | 3l_plus | '')."""
    if not checkin:
        return ""
    raw_h = (getattr(checkin, "hydration_level", "") or "").strip().lower()
    if raw_h in HYDRATION_LEVELS:
        return raw_h
    glasses = int(checkin.water_glasses or 0)
    if glasses <= 0:
        return ""
    if glasses <= 3:
        return "under_1l"
    if glasses <= 7:
        return "1_2l"
    if glasses <= 10:
        return "2_3l"
    return "3l_plus"


def resolve_activity_level(checkin: DailyCheckin | None) -> str:
    """Возвращает код уровня движения (minimal | short_walk | active_day | workout | '')."""
    if not checkin:
        return ""
    raw_a = (getattr(checkin, "activity_level", "") or "").strip().lower()
    if raw_a in ACTIVITY_LEVELS:
        return raw_a
    act_min = int(checkin.activity_minutes or 0)
    act_steps = int(getattr(checkin, "activity_steps", 0) or 0)
    if not checkin.activity_done and act_min <= 0 and act_steps <= 0:
        return ""
    if act_min >= 40 or act_steps >= 10000:
        return "workout"
    if act_min >= 28 or act_steps >= 7000:
        return "active_day"
    if act_min >= 12 or act_steps >= 3500:
        return "short_walk"
    return "minimal"


def parse_nutrition_entries(checkin: DailyCheckin | None) -> list[str]:
    """Возвращает список отдельных приёмов пищи за день из nutrition_entries_json или nutrition_text."""
    if not checkin:
        return []
    raw_json = getattr(checkin, "nutrition_entries_json", "") or ""
    if raw_json:
        try:
            parsed = json.loads(raw_json)
            if isinstance(parsed, list):
                cleaned = [str(x).strip()[:200] for x in parsed if str(x).strip()]
                if cleaned:
                    return cleaned
        except Exception:
            pass
    txt = (getattr(checkin, "nutrition_text", "") or "").strip()
    if not txt:
        return []
    return [txt[:200]]


def resolve_sleep_tags(checkin: DailyCheckin | None, nlp_flags: dict[str, Any] | None = None) -> list[str]:
    """Возвращает нормализованный список кодов 5 быстрых кнопок сна для дня."""
    if not checkin:
        return []
    flags_dict = nlp_flags if isinstance(nlp_flags, dict) else load_nlp_flags_dict(getattr(checkin, "nlp_flags_json", "{}"))
    sleep_obj = flags_dict.get("sleep") or {}
    raw_tags = sleep_obj.get("tags")
    if isinstance(raw_tags, list) and raw_tags:
        tags, _ = normalize_sleep_tags(raw_tags)
        if tags:
            return tags
    raw_flags = sleep_obj.get("flags")
    if isinstance(raw_flags, list) and raw_flags:
        tags, _ = normalize_sleep_tags(raw_flags)
        if tags:
            return tags
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0:
        sq = (getattr(checkin, "sleep_quality", "") or "").strip().lower()
        if sq in {"normal", "refreshed", ""}:
            return ["ok"]
    return []


def resolve_sleep_disruptions(checkin: DailyCheckin | None, nlp_flags: dict[str, Any] | None = None) -> list[str]:
    """Возвращает только коды сбоев сна (без 'ok')."""
    tags = resolve_sleep_tags(checkin, nlp_flags)
    return [t for t in tags if t in SLEEP_DISRUPTION_CODES]


def resolve_activity_intensity(checkin: DailyCheckin | None, nlp_flags: dict[str, Any] | None = None) -> str:
    """Возвращает интенсивность нагрузки: явную от пользователя или из NLP-флагов."""
    if checkin:
        raw_i = (getattr(checkin, "activity_intensity", "") or "").strip().lower()
        if raw_i in ACTIVITY_INTENSITIES:
            return raw_i
    if nlp_flags:
        nlp_i = str((nlp_flags.get("activity") or {}).get("intensity") or "").strip().lower()
        if nlp_i in ACTIVITY_INTENSITIES:
            return nlp_i
    return ""


def _has_food_text_or_tags(checkin: DailyCheckin | None) -> bool:
    if not checkin:
        return False
    if parse_nutrition_entries(checkin):
        return True
    try:
        tags = json.loads(checkin.meals_tags_json or "[]")
        return isinstance(tags, list) and len(tags) > 0
    except Exception:
        return False


def _has_nutrition_record(checkin: DailyCheckin | None) -> bool:
    if not checkin:
        return False
    if _has_food_text_or_tags(checkin):
        return True
    if resolve_hydration_level(checkin):
        return True
    return (checkin.water_glasses or 0) > 0


def _format_meals_count_ru(count: int) -> str:
    if count == 1:
        return "1 приём"
    if 2 <= count <= 4:
        return f"{count} приёма"
    return f"{count} приёмов"


def build_sphere_facts(checkin: DailyCheckin | None) -> dict[str, str]:
    """Сухие факты за сегодня для 4 спокойных карточек «Контекст дня» (без баллов и процентов)."""
    if not checkin:
        return {"sleep": "—", "nutrition": "—", "activity": "—", "stress": "—"}

    sh = checkin.sleep_hours
    sleep_fact = f"{float(sh):g} ч" if (sh is not None and float(sh) > 0) else "—"

    hyd_code = resolve_hydration_level(checkin)
    entries = parse_nutrition_entries(checkin)
    has_food = len(entries) > 0 or _has_food_text_or_tags(checkin)
    meals_lbl = _format_meals_count_ru(len(entries)) if len(entries) > 1 else "записано"
    if hyd_code in HYDRATION_LEVELS and has_food:
        nutrition_fact = f"{HYDRATION_LEVELS[hyd_code]['label']} · {meals_lbl}"
    elif hyd_code in HYDRATION_LEVELS:
        nutrition_fact = HYDRATION_LEVELS[hyd_code]["label"]
    elif has_food:
        nutrition_fact = f"{_format_meals_count_ru(len(entries))}" if len(entries) > 1 else "Записано"
    else:
        nutrition_fact = "—"

    act_code = resolve_activity_level(checkin)
    if act_code in ACTIVITY_LEVELS:
        act_title = ACTIVITY_LEVELS[act_code]["title"]
        int_code = (getattr(checkin, "activity_intensity", "") or "").strip().lower()
        if act_code == "workout" and int_code in ACTIVITY_INTENSITIES:
            activity_fact = f"{act_title} · {ACTIVITY_INTENSITIES[int_code]['label'].lower()}"
        else:
            activity_fact = act_title
    else:
        activity_fact = "—"

    st_code = resolve_stress_state(checkin)
    stress_fact = STRESS_STATES[st_code]["title"] if st_code in STRESS_STATES else "—"

    return {
        "sleep": sleep_fact,
        "nutrition": nutrition_fact,
        "activity": activity_fact,
        "stress": stress_fact,
    }


def extract_recent_nutrition_entries(checkin_rows: list[DailyCheckin], limit: int = 5) -> list[str]:
    """Возвращает 3–5 последних уникальных записей приёмов пищи из БД для вставки в 1 тап."""
    seen_norm: set[str] = set()
    entries: list[str] = []
    for row in checkin_rows:
        row_items = parse_nutrition_entries(row)
        # Если в одном дне несколько записей, идём с самых свежих
        for item in reversed(row_items):
            txt = item.strip()
            if not txt or len(txt) < 3:
                continue
            key = " ".join(txt.lower().split())
            if key in seen_norm:
                continue
            seen_norm.add(key)
            entries.append(txt[:140])
            if len(entries) >= limit:
                return entries
    return entries


def build_daily_focus(
    checkin: DailyCheckin | None,
    nlp_flags: dict[str, Any],
    lifestyle_lab_focus: dict[str, Any] | None,
    daily_rhythm: str | None = "standard",
) -> dict[str, Any]:
    """Мгновенно пересчитывает «Вывод / Фокус дня» по свежим отметкам и анализам + готовит запрос для ИИ-Ассистента.

    Строго синхронизируется с уже введёнными фактами:
    - при жидкости 2–3 л или 3+ л НИКОГДА не советует «выпить ещё воды»;
    - при коротком сне + высоком стрессе предлагает восстановление, снижение нагрузки, лёгкий ужин и ранний отбой.
    """
    rhythm = get_rhythm_meta(daily_rhythm)
    target_min = int(rhythm["activity_target_minutes"])
    lab_hint = lifestyle_lab_focus["hint"] if lifestyle_lab_focus else ""
    lab_label = lifestyle_lab_focus["markers_label"] if lifestyle_lab_focus else ""

    nut_nlp = nlp_flags.get("nutrition") or {}

    facts = build_sphere_facts(checkin)
    filled_parts: list[str] = []
    if facts["sleep"] != "—":
        filled_parts.append(f"сон {facts['sleep']}")
    if facts["nutrition"] != "—":
        entries = parse_nutrition_entries(checkin)
        nut_preview = "; ".join(entries)[:64] if entries else ""
        hyd_code = resolve_hydration_level(checkin)
        hyd_lbl = HYDRATION_LEVELS[hyd_code]["label"] if hyd_code in HYDRATION_LEVELS else ""
        if nut_preview and hyd_lbl:
            filled_parts.append(f"питание ({nut_preview}), жидкость {hyd_lbl}")
        elif nut_preview:
            filled_parts.append(f"питание ({nut_preview})")
        elif hyd_lbl:
            filled_parts.append(f"жидкость {hyd_lbl}")
    if facts["activity"] != "—":
        filled_parts.append(f"движение «{facts['activity'].lower()}»")
    if facts["stress"] != "—":
        filled_parts.append(f"стресс «{facts['stress'].lower()}»")

    if not checkin or not filled_parts:
        if lifestyle_lab_focus:
            focus_text = (
                f"Заполните любую карточку «Контекста дня» — а с учётом сданных анализов ({lab_label}) сегодня {lab_hint}."
            )
            coach_prompt = (
                f"Подскажи спокойный план на день с учётом моих анализов ({lab_label}) и ритма «{rhythm['title']}»."
            )
        else:
            focus_text = (
                f"Ритм «{rhythm['title']}»: отметьте сон, питание, движение или стресс — вывод дня обновится сразу."
            )
            coach_prompt = (
                f"Подскажи простой ориентир на сегодня для ритма «{rhythm['title']}» по сну, питанию и отдыху."
            )
        return {
            "text": focus_text,
            "coach_prompt": coach_prompt,
            "facts_summary": "Записи за сегодня пока не внесены",
            "needs_nutrition_clarification": False,
        }

    sh = checkin.sleep_hours
    st_code = resolve_stress_state(checkin)
    hyd_code = resolve_hydration_level(checkin)
    act_code = resolve_activity_level(checkin)
    hydration_sufficient = hyd_code in {"2_3l", "3l_plus"}

    sleep_flags = set(resolve_sleep_disruptions(checkin, nlp_flags))
    nut_flags = set(nut_nlp.get("flags") or [])
    stress_cats = list((nlp_flags.get("stress") or {}).get("categories") or [])

    has_sleep_disruption = bool(sleep_flags)
    short_sleep = sh is not None and float(sh) < 6.5
    high_stress = st_code in {"high_stress", "exhaustion"}

    if (short_sleep or has_sleep_disruption) and high_stress:
        # Комбо: короткий сон + высокий стресс -> восстановление, снижение нагрузки, лёгкий ужин и гигиена сна
        disruption_detail = ""
        if sleep_flags:
            labels = [SLEEP_FLAG_LABELS_RU[f] for f in sleep_flags if f in SLEEP_FLAG_LABELS_RU]
            if labels:
                disruption_detail = f" ({', '.join(labels)})"
        focus_text = (
            f"Короткий сон{disruption_detail} и высокое напряжение требуют режима восстановления: "
            "сократите лишнюю нагрузку, выберите простой тёплый ужин без тяжести и приглушите экраны за 30–40 минут до сна."
        )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}{disruption_detail}. "
            "Как снизить нагрузку, что лёгкого приготовить на ужин и как спокойно подготовиться ко сну?"
        )
    elif short_sleep or has_sleep_disruption:
        disruption_detail = ""
        if sleep_flags:
            labels = [SLEEP_FLAG_LABELS_RU[f] for f in sleep_flags if f in SLEEP_FLAG_LABELS_RU]
            if labels:
                disruption_detail = f" ({', '.join(labels)})"
        if lifestyle_lab_focus:
            focus_text = (
                f"После неполного восстановления сна{disruption_detail} держите щадящий темп без перегрузок, "
                f"а с учётом анализов ({lab_label}) {lab_hint}."
            )
        elif hydration_sufficient:
            focus_text = (
                f"Сон сегодня неполный{disruption_detail}: питьевой режим уже в норме, "
                "выберите спокойный темп без тяжёлых тренировок, лёгкий ужин и ранний отбой."
            )
        else:
            focus_text = (
                f"Сон сегодня неполный{disruption_detail}: выберите спокойный темп без перегрузок, "
                "не заменяйте отдых лишним кофе и запланируйте ранний отбой."
            )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}{disruption_detail}"
            + (f"; анализы: {lab_label}." if lab_label else ".")
            + " Как мягко восстановиться до вечера и выстроить режим сна без перегрузки?"
        )
    elif high_stress:
        reason_hint = ""
        if stress_cats:
            cat_lbl = STRESS_CATEGORY_LABELS_RU.get(stress_cats[0], "")
            if cat_lbl:
                reason_hint = f" на фоне фактора «{cat_lbl.lower()}»"
        if lifestyle_lab_focus:
            focus_text = (
                f"Отмечено высокое напряжение{reason_hint}: сделайте короткую паузу без экрана, "
                f"а по рациону с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            focus_text = (
                f"Отмечено высокое напряжение{reason_hint}: устройте 5 минут тишины с плавным выдохом, "
                "выберите тёплый простой ужин и снизьте вечерний поток уведомлений."
            )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}{reason_hint}"
            + (f"; анализы: {lab_label}." if lab_label else ".")
            + " Как спокойно разгрузить вечер без экрана и подготовиться ко сну?"
        )
    elif hyd_code == "under_1l":
        focus_text = (
            "Жидкости пока меньше 1 л: держите под рукой чистую воду или несладкий чай, "
            + (
                f"а в следующем приёме пищи с учётом анализов ({lab_label}) {lab_hint}."
                if lifestyle_lab_focus
                else "а в следующем приёме пищи добавьте белок и свежие овощи."
            )
        )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}"
            + (f"; анализы: {lab_label}." if lab_label else ".")
            + " Предложи простой и доступный ужин из обычных продуктов для ровного самочувствия."
        )
    elif "fatty_fastfood" in nut_flags or "sweet" in nut_flags:
        if "fatty_fastfood" in nut_flags and "sweet" in nut_flags:
            food_lead = "В рационе сегодня были плотные и сладкие блюда"
        elif "sweet" in nut_flags:
            food_lead = "В рационе сегодня было сладкое"
        else:
            food_lead = "В рационе сегодня была плотная или жареная еда"
        if hydration_sufficient:
            focus_text = (
                f"{food_lead} — питьевой баланс уже достаточный, "
                "выровняйте день простым белково-овощным ужином"
                + (f" (с учётом анализов: {lab_label})." if lifestyle_lab_focus else ".")
            )
        else:
            focus_text = (
                f"{food_lead} — выровняйте баланс простым белково-овощным ужином "
                "и стаканом чистой воды"
                + (f" (с учётом анализов: {lab_label})." if lifestyle_lab_focus else ".")
            )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}"
            + (f"; анализы: {lab_label}." if lab_label else ".")
            + " Предложи 3 простых бюджетных варианта ужина из обычных продуктов."
        )
    elif act_code in {"", "minimal"}:
        if lifestyle_lab_focus:
            focus_text = (
                f"Движения сегодня пока минимум: 15–20 минут спокойной прогулки снимут статическую нагрузку, "
                f"а с учётом анализов ({lab_label}) {lab_hint}."
            )
        else:
            focus_text = (
                f"Движения пока минимум: короткая прогулка или {min(15, target_min)} минут мягкой разминки "
                "снимут статическую усталость перед вечером."
            )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}"
            + (f"; анализы: {lab_label}." if lab_label else ".")
            + " Подскажи короткую мягкую разгрузку для спины и шеи на 5–10 минут и план на вечер."
        )
    elif lifestyle_lab_focus:
        focus_text = (
            f"Ритм дня ровный ({', '.join(filled_parts[:2])}). "
            f"С учётом анализов ({lab_label}) сегодня {lab_hint}."
        )
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}; анализы: {lab_label}. "
            "Что простого приготовить на вечер с учётом этих показателей?"
        )
    else:
        tail = (
            "Приглушите экраны за 30 минут до сна, чтобы закрепить ровное восстановление."
            if hydration_sufficient
            else "Сохраните спокойный ритм и приглушите экраны за 30 минут до сна."
        )
        focus_text = f"Спокойный устойчивый ритм ({', '.join(filled_parts[:3])}). {tail}"
        coach_prompt = (
            f"Контекст дня: {', '.join(filled_parts)}. "
            "Подскажи идею простого ужина из обычных продуктов и спокойного завершения дня."
        )

    return {
        "text": focus_text,
        "coach_prompt": coach_prompt,
        "facts_summary": " · ".join(filled_parts),
        "needs_nutrition_clarification": False,
    }


def has_any_checkin_sphere(checkin: DailyCheckin | None) -> bool:
    """Проверяет, что в записи дня реально заполнена хотя бы одна сфера."""
    if not checkin:
        return False
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0:
        return True
    if resolve_stress_state(checkin):
        return True
    if _has_nutrition_record(checkin):
        return True
    return bool(resolve_activity_level(checkin))


def count_filled_spheres(checkin: DailyCheckin | None) -> int:
    """Возвращает число заполненных карточек «Контекста дня» за сегодня (0..4)."""
    if not checkin:
        return 0
    total = 0
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0:
        total += 1
    if _has_nutrition_record(checkin):
        total += 1
    if resolve_activity_level(checkin):
        total += 1
    if resolve_stress_state(checkin):
        total += 1
    return total


def is_all_four_spheres_filled(checkin: DailyCheckin | None) -> bool:
    return count_filled_spheres(checkin) == 4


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

    # Последние значения ТОЛЬКО lifestyle-маркеров для мягкого ориентира «Вывод / Фокус дня»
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

    sphere_facts = build_sphere_facts(today_checkin)
    today_nlp_flags = load_nlp_flags_dict(getattr(today_checkin, "nlp_flags_json", "{}") if today_checkin else "{}")
    daily_focus = build_daily_focus(
        checkin=today_checkin,
        nlp_flags=today_nlp_flags,
        lifestyle_lab_focus=lifestyle_lab_focus,
        daily_rhythm=rhythm_meta["code"],
    )

    checkin_rows = list(
        (
            await db.scalars(
                select(DailyCheckin)
                .where(DailyCheckin.user_id == user.id)
                .order_by(DailyCheckin.date.desc())
            )
        ).all()
    )

    recent_nutrition_entries = extract_recent_nutrition_entries(checkin_rows, limit=5)

    valid_checkin_dates = {c.date for c in checkin_rows if has_any_checkin_sphere(c)}
    observation_days = len(valid_checkin_dates)
    observation_days_14d = sum(1 for d in valid_checkin_dates if d >= window_start)
    filled_spheres_today = count_filled_spheres(today_checkin)

    meals_tags = []
    if today_checkin and today_checkin.meals_tags_json:
        try:
            meals_tags = json.loads(today_checkin.meals_tags_json)
        except Exception:
            meals_tags = []

    sleep_quality_code = (getattr(today_checkin, "sleep_quality", "") or "") if today_checkin else ""
    sleep_tags = resolve_sleep_tags(today_checkin, today_nlp_flags)
    sleep_tags_labels = [SLEEP_CHIP_LABELS_RU[t] for t in sleep_tags if t in SLEEP_CHIP_LABELS_RU]
    unrecognized_nutrition_items = list((today_nlp_flags.get("nutrition") or {}).get("unrecognized_items") or [])
    stress_state_code = resolve_stress_state(today_checkin)
    hydration_code = resolve_hydration_level(today_checkin)
    activity_code = resolve_activity_level(today_checkin)
    activity_intensity_code = resolve_activity_intensity(today_checkin, today_nlp_flags)
    today_nutrition_entries = parse_nutrition_entries(today_checkin)

    height_cm = getattr(user, "height_cm", None)
    weight_kg = getattr(user, "weight_kg", None)
    bmi = compute_bmi(height_cm, weight_kg)

    return {
        "date": today_iso,
        "server_local_date": today_iso,
        "timezone": user.timezone,
        "daily_rhythm": rhythm_meta,
        "rhythm_options": list(DAILY_RHYTHMS.values()),
        "anthropometry": {
            "height_cm": height_cm,
            "weight_kg": weight_kg,
            "bmi": bmi,
            "bmi_note": compute_bmi_note(bmi, user.lang),
        },
        "sphere_facts": sphere_facts,
        "nlp_flags": today_nlp_flags,
        "filled_spheres_today": filled_spheres_today,
        "all_spheres_completed_today": filled_spheres_today == 4,
        "observation_days": observation_days,
        "observation_days_14d": observation_days_14d,
        "dynamic_goal": daily_focus["text"],
        "daily_focus": daily_focus,
        "lab_focus": lifestyle_lab_focus,
        "recent_nutrition_entries": recent_nutrition_entries,
        "today_checkin": {
            "sleep_bedtime": today_checkin.sleep_bedtime if today_checkin else None,
            "sleep_waketime": today_checkin.sleep_waketime if today_checkin else None,
            "sleep_hours": today_checkin.sleep_hours if today_checkin else None,
            "sleep_quality": sleep_quality_code,
            "sleep_quality_label": SLEEP_QUALITY_LABELS.get(sleep_quality_code, ""),
            "sleep_tags": sleep_tags,
            "sleep_tags_labels": sleep_tags_labels,
            "sleep_note": (getattr(today_checkin, "sleep_note", "") or "") if today_checkin else "",
            "stress_state": stress_state_code,
            "stress_state_label": STRESS_STATES[stress_state_code]["title"] if stress_state_code in STRESS_STATES else "",
            "stress_level": today_checkin.stress_level if today_checkin else None,
            "stress_reason": today_checkin.stress_reason if today_checkin else "",
            "stress_note": (
                getattr(today_checkin, "stress_note", "")
                or (today_checkin.stress_reason if today_checkin else "")
            )
            if today_checkin
            else "",
            "nutrition_entries": today_nutrition_entries,
            "nutrition_text": (getattr(today_checkin, "nutrition_text", "") or "") if today_checkin else "",
            "unrecognized_nutrition_items": unrecognized_nutrition_items,
            "hydration_level": hydration_code,
            "hydration_label": HYDRATION_LEVELS[hydration_code]["label"] if hydration_code in HYDRATION_LEVELS else "",
            "meals_tags": meals_tags,
            "water_glasses": today_checkin.water_glasses if today_checkin else 0,
            "activity_done": today_checkin.activity_done if today_checkin else False,
            "activity_level": activity_code,
            "activity_level_label": ACTIVITY_LEVELS[activity_code]["title"] if activity_code in ACTIVITY_LEVELS else "",
            "activity_intensity": activity_intensity_code,
            "activity_intensity_label": (
                ACTIVITY_INTENSITIES[activity_intensity_code]["label"]
                if activity_intensity_code in ACTIVITY_INTENSITIES
                else ""
            ),
            "activity_minutes": today_checkin.activity_minutes if today_checkin else 0,
            "activity_steps": int(getattr(today_checkin, "activity_steps", 0) or 0) if today_checkin else 0,
            "activity_title": today_checkin.activity_title if today_checkin else "",
            "activity_note": (
                getattr(today_checkin, "activity_note", "")
                or (today_checkin.activity_title if today_checkin else "")
            )
            if today_checkin
            else "",
            "nlp_flags": today_nlp_flags,
        },
        "activity_library": ACTIVITY_LIBRARY,
    }
