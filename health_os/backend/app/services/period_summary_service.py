"""Сервис «Итоги периода», «Выжимка по анализам» и «Retest Tracker» (Спринт 5, Шаг 1).

Архитектура:
1. Блок 1 — Выжимка по анализам (остаётся во вкладке «Анализы»).
2. Retest Tracker — обратный отсчёт пересдачи + понятные объяснения «почему именно такой срок»
   и «зачем пересдавать» в спокойном уважительном тоне.
3. Вкладка «Итоги» (GET /api/summary/period):
   - Карточка 1: Напряжение и баланс дней (4 уровня: calm / tension / high_stress / exhaustion) + календарь наблюдений.
   - Карточка 2: Сон (3 клинические зоны: 7+ ч / 5–6.5 ч / < 5 ч «Критический недосып») + 5 быстрых кнопок сна.
   - Карточка 3: Питание и жидкость (дни и % по 5 флагам + средний объём жидкости).
   - Карточка 4: Движение и тренировки (4 уровня движения + тренировки по интенсивности Лёгкая/Средняя/Высокая).
   - Карточка 5: Ритм недели (Пн–Вс: высота = средний сон, цвет = преобладающий уровень напряжения + 1 строка вывода).
   - Финальный блок: «Ключевые моменты» (key_highlights) — строго системные паттерны без воды и единичных мелочей.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
import logging
import math
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import DailyCheckin, LabResult, RetestOverride, User
from app.services.checkin_nlp_service import (
    SLEEP_CHIP_CODES,
    SLEEP_DISRUPTION_CODES,
    load_nlp_flags_dict,
)
from app.services.clinical_markers import (
    CODES,
    MARKERS,
    fmt_val,
    get_retest_purpose,
    get_retest_weeks,
    get_retest_why,
    marker_coach_role,
    marker_direction,
    marker_name,
    marker_panel,
    marker_range,
    marker_status_code,
    marker_unit,
    normalize_gender,
    normalize_lang,
)
from app.services.health_logic import (
    ACTIVITY_INTENSITIES,
    ACTIVITY_LEVELS,
    HYDRATION_LEVELS,
    SLEEP_CHIP_LABELS_RU,
    STRESS_CATEGORY_LABELS_RU,
    STRESS_STATES,
    compute_bmi,
    compute_bmi_note,
    has_any_checkin_sphere,
    local_today,
    parse_nutrition_entries,
    resolve_activity_intensity,
    resolve_activity_level,
    resolve_hydration_level,
    resolve_sleep_disruptions,
    resolve_sleep_tags,
    resolve_stress_state,
)

log = logging.getLogger("health_os.period_summary")

WEEKDAY_SHORT_RU = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
WEEKDAY_FULL_RU = [
    "понедельник",
    "вторник",
    "среда",
    "четверг",
    "пятница",
    "суббота",
    "воскресенье",
]

PERIOD_OPTIONS = [
    {"key": "7", "days": 7, "label": "7 дн"},
    {"key": "30", "days": 30, "label": "30 дн"},
    {"key": "90", "days": 90, "label": "90 дн"},
    {"key": "180", "days": 180, "label": "Полгода"},
    {"key": "365", "days": 365, "label": "Год"},
    {"key": "all", "days": 0, "label": "Всё время"},
]

STRESS_LEVEL_ORDER = (
    ("calm", "Спокойно", "green", 0),
    ("tension", "Умеренное напряжение", "yellow", 1),
    ("high_stress", "Высокий стресс", "dark_orange", 2),
    ("exhaustion", "Истощение", "red", 3),
)
STRESS_SEVERITY_MAP = {code: sev for code, _, _, sev in STRESS_LEVEL_ORDER}

HYDRATION_MIDPOINT_LITERS = {
    "under_1l": 0.75,
    "1_2l": 1.5,
    "2_3l": 2.5,
    "3l_plus": 3.25,
}

NUTRITION_STATS_ORDER = (
    ("protein", "Белок", "positive"),
    ("veggies", "Овощи", "positive"),
    ("sweet", "Сладкое", "caution"),
    ("fatty_fastfood", "Фастфуд / жирное", "caution"),
    ("late_meal", "Поздний ужин", "caution"),
)

ACTIVITY_LEVEL_ORDER = ("minimal", "short_walk", "active_day", "workout")
WORKOUT_INTENSITY_ORDER = ("light", "moderate", "high")

EXTERNAL_FACTORS_NOTE_RU = (
    "Статистика строится по внесённым записям дневника и не учитывает внешние факторы вне трекера."
)

RETEST_CYCLE_TOOLTIP_RU = (
    "У каждого показателя свой физиологический цикл обновления: "
    "запасы железа и эритроциты меняются за 6–8 недель, витамин D и липиды — за 8–12 недель, "
    "глюкоза и ферменты печени — за 4 недели, маркеры воспаления — за 2 недели. "
    "Сдавать контроль раньше обычно малоинформативно."
)

RETEST_CLINICAL_ONLY_TOOLTIP_RU = (
    "Показатели печени, почек, щитовидной железы, воспаления и свёртывания крови "
    "оценивает врач — бытовые планы по питанию и режиму для них отключены."
)

RETEST_CHOICE_NOTE_RU = (
    "Сроки носят ориентировочный характер — решение о повторной сдаче всегда остаётся за вами."
)

RETEST_DISCLAIMER_RU = "Ориентировочный интервал наблюдения, не является медицинским назначением."

_STOP_MENTIONS = {
    "утром", "днём", "днем", "вечером", "ночью", "поздно", "немного", "чуть",
    "просто", "обычно", "дома", "на", "из", "со", "без", "или", "под", "для",
    "после", "перед", "очень", "много", "мало", "сегодня", "вчера",
}


def _plural_days(n: int) -> str:
    n = abs(int(n))
    m100 = n % 100
    m10 = n % 10
    if 11 <= m100 <= 14:
        return f"{n} дн."
    if m10 == 1:
        return f"{n} день"
    if 2 <= m10 <= 4:
        return f"{n} дня"
    return f"{n} дн."


def _plural_weeks(n: int) -> str:
    n = abs(int(n))
    m100 = n % 100
    m10 = n % 10
    if 11 <= m100 <= 14:
        return f"{n} недель"
    if m10 == 1:
        return f"{n} неделю"
    if 2 <= m10 <= 4:
        return f"{n} недели"
    return f"{n} недель"


def _plural_nights(n: int) -> str:
    n = abs(int(n))
    m100 = n % 100
    m10 = n % 10
    if 11 <= m100 <= 14:
        return f"{n} ночей"
    if m10 == 1:
        return f"{n} ночь"
    if 2 <= m10 <= 4:
        return f"{n} ночи"
    return f"{n} ночей"


def classify_sleep_zone(hours: float | None) -> str:
    """3 клинические зоны сна: normal (7+ ч) | deficit (5–6.5 ч) | critical (< 5 ч)."""
    if hours is None or float(hours) <= 0:
        return "empty"
    h = float(hours)
    if h >= 7.0:
        return "normal"
    if h >= 5.0:
        return "deficit"
    return "critical"


def classify_day_load(checkin: DailyCheckin) -> str:
    """Вспомогательное бинарное деление для расчёта сопоставлений: 'calm' | 'loaded'."""
    st_code = resolve_stress_state(checkin)
    disruptions = resolve_sleep_disruptions(checkin)
    sh = checkin.sleep_hours

    if st_code in {"high_stress", "exhaustion"}:
        return "loaded"
    if sh is not None and float(sh) > 0 and float(sh) < 5.0:
        return "loaded"
    if st_code == "tension" and (bool(disruptions) or (sh is not None and float(sh) < 6.5)):
        return "loaded"
    return "calm"


def _has_sleep_disruption(checkin: DailyCheckin) -> bool:
    if resolve_sleep_disruptions(checkin):
        return True
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0 and float(checkin.sleep_hours) < 7.0:
        return True
    return False


# ==============================================================================
# 1. БЛОК 1 — ВЫЖИМКА ПО АНАЛИЗАМ (ВО ВКЛАДКЕ «АНАЛИЗЫ»)
# ==============================================================================
def build_general_picture_labs(
    vals: dict[str, float],
    gender: str,
    lang: str = "ru",
    bmi: float | None = None,
    latest_date: str | None = None,
) -> dict[str, Any]:
    """Формирует выжимку по последним анализам.
    Красное предупреждение выводится ТОЛЬКО при сильном отклонении (status_code == 'red').
    """
    g = normalize_gender(gender)
    lk = normalize_lang(lang)

    if not vals:
        return {
            "status": "empty",
            "markers_count": 0,
            "latest_date": None,
            "headline": (
                "Сақталған талдау бланкілері әзірге жоқ"
                if lk == "kk"
                else "Сохранённых анализов пока нет"
            ),
            "summary_points": [
                (
                    "Дайын бланк болғанда жүктесеңіз, осында көрсеткіштер бойынша қысқаша қорытынды шығады."
                    if lk == "kk"
                    else "Когда загрузите готовый бланк, здесь появится сводка по ключевым показателям."
                )
            ],
            "severe_warning": None,
            "bmi_note": (
                f"ИМТ профиля: {bmi} кг/м² ({compute_bmi_note(bmi, lk)})." if bmi is not None else ""
            ),
            "copy_text": "",
        }

    reds = [c for c in CODES if c in vals and marker_status_code(c, g, vals[c]) == "red"]
    yellows = [c for c in CODES if c in vals and marker_status_code(c, g, vals[c]) == "yellow"]
    flagged = reds + yellows

    bmi_line = (
        f"Учтён ИМТ: {bmi} кг/м² ({compute_bmi_note(bmi, lk).lower()})."
        if bmi is not None
        else ""
    )

    if not flagged:
        if lk == "kk":
            headline = f"Барлық {len(vals)} көрсеткіш қалыпты диапазонда"
            points = [
                "Тексерілген көрсеткіштер 18–50 жас аралығындағы ересектердің стандартты референсіне сәйкес келеді.",
                "Егер қалыпты сандарға қарамастан шаршау немесе басқа шағымдар мазаласа, оларды дәрігермен талқылаған дұрыс.",
            ]
        else:
            headline = f"Все {len(vals)} проверенных показателей в пределах нормы"
            points = [
                "Значения укладываются в стандартные взрослые референсы для 18–50 лет с учётом пола.",
                "Если при нормальных цифрах сохраняются жалобы на самочувствие, имеет смысл обсудить их с врачом.",
            ]

        copy_lines = [headline, *[f"• {p}" for p in points]]
        if bmi_line:
            copy_lines.append(bmi_line)
        return {
            "status": "all_normal",
            "markers_count": len(vals),
            "latest_date": latest_date,
            "headline": headline,
            "summary_points": points,
            "severe_warning": None,
            "bmi_note": bmi_line,
            "copy_text": "\n".join(copy_lines),
        }

    points: list[str] = []
    fset = set(flagged)

    def _fmt_list(codes: list[str]) -> str:
        parts = []
        for c in codes:
            d = marker_direction(c, g, vals[c])
            d_txt = ("ниже нормы" if d == "low" else "выше нормы") if lk != "kk" else ("төмен" if d == "low" else "жоғары")
            parts.append(f"{marker_name(c, lk)} {fmt_val(vals[c])} {marker_unit(c, lk)} ({d_txt})")
        return ", ".join(parts)

    iron_hits = [c for c in ("FERRITIN", "IRON", "HGB", "RBC", "MCV", "VITB12", "FOLATE") if c in fset]
    if iron_hits:
        points.append(
            f"Энергия и перенос кислорода: вне референса {_fmt_list(iron_hits)}. "
            "Эти показатели часто связаны с запасом сил и переносимостью нагрузок."
        )

    sleep_hits = [c for c in ("VITD", "MG", "CORT") if c in fset]
    if sleep_hits:
        points.append(
            f"Восстановление и нагрузка: сдвиг по {_fmt_list(sleep_hits)} — "
            "показатели чувствительны к режиму сна, дневному свету и длительному стрессу."
        )

    thyroid_hits = [c for c in ("TSH", "FT4", "FT3") if c in fset]
    if thyroid_hits:
        points.append(
            f"Щитовидная железа: {_fmt_list(thyroid_hits)}. "
            "Гормональные показатели интерпретирует специалист очно."
        )

    metab_hits = [c for c in ("GLU", "HBA1C", "INS", "CHOL", "LDL", "HDL", "TG", "UA") if c in fset]
    if metab_hits:
        points.append(
            f"Обмен и питание: обращают на себя внимание {_fmt_list(metab_hits)}. "
            "Их оценивают натощак с учётом привычного рациона и подвижности."
        )

    rec_hits = [c for c in ("ZN", "K", "NA", "CK") if c in fset]
    if rec_hits:
        points.append(
            f"Минералы и восстановление мышц: {_fmt_list(rec_hits)} — "
            "могут реагировать на питьевой баланс и интенсивные тренировки."
        )

    clin_hits = [c for c in ("CRP", "WBC", "ESR", "ALT", "AST", "TBIL", "DBIL", "CREAT", "UREA", "TP", "ALB", "PLT") if c in fset]
    if clin_hits:
        points.append(
            f"Клинические показатели (для очного разбора): {_fmt_list(clin_hits)}. "
            "Их разбирает врач с учётом самочувствия и принимаемых препаратов."
        )

    severe_warning: dict[str, Any] | None = None
    if reds:
        severe_items = [
            {
                "code": c,
                "name": marker_name(c, lk),
                "value_fmt": fmt_val(vals[c]),
                "unit": marker_unit(c, lk),
                "range": marker_range(c, g),
                "direction": marker_direction(c, g, vals[c]),
            }
            for c in reds
        ]
        severe_names = ", ".join(f"{it['name']} ({it['value_fmt']} {it['unit']})" for it in severe_items)
        severe_warning = {
            "active": True,
            "markers": severe_items,
            "message": (
                f"Заметное отклонение от нормы: {severe_names}. "
                "Сверьте цифры с оригиналом бланка на случай ошибки распознавания; "
                "если значения верны, стоит запланировать очную консультацию врача."
            ),
        }

    headline = (
        f"Из {len(vals)} показателей вне референса — {len(flagged)}"
        if lk != "kk"
        else f"{len(vals)} көрсеткіштің {len(flagged)}-і референстен тыс"
    )

    copy_lines = [headline]
    if latest_date:
        copy_lines[0] += f" (от {latest_date})"
    if severe_warning:
        copy_lines.append(f"Важно: {severe_warning['message']}")
    copy_lines.extend(f"• {p}" for p in points)
    if bmi_line:
        copy_lines.append(bmi_line)

    return {
        "status": "has_deviations",
        "markers_count": len(vals),
        "deviations_count": len(flagged),
        "severe_count": len(reds),
        "latest_date": latest_date,
        "headline": headline,
        "summary_points": points,
        "severe_warning": severe_warning,
        "bmi_note": bmi_line,
        "copy_text": "\n".join(copy_lines),
    }


# ==============================================================================
# 2. RETEST TRACKER (ПОНЯТНЫЙ СМЫСЛ СРОКА И ПРАВО ВЫБОРА)
# ==============================================================================
async def build_retest_tracker(
    db: AsyncSession,
    user: User,
    latest_rows: dict[str, LabResult],
    gender: str,
    lang: str = "ru",
) -> dict[str, Any]:
    """Считает ориентир контрольной пересдачи по retest_weeks с поддержкой ручной даты врача,
    объяснением физиологического срока и смысла пересдачи, а также изоляцией clinical_only маркеров.
    """
    g = normalize_gender(gender)
    lk = normalize_lang(lang)
    today = local_today(user.timezone)

    override_rows = list(
        (
            await db.scalars(
                select(RetestOverride).where(RetestOverride.user_id == user.id)
            )
        ).all()
    )
    overrides_by_code = {r.marker_code.upper(): r for r in override_rows}
    global_override = overrides_by_code.get("ALL")

    lifestyle_items: list[dict[str, Any]] = []
    clinical_only_items: list[dict[str, Any]] = []
    earliest_lifestyle_taken: str | None = None

    for code in CODES:
        row = latest_rows.get(code)
        if not row:
            continue
        val = float(row.value)
        sc = marker_status_code(code, g, val)
        if sc == "green":
            continue

        try:
            taken_dt = date.fromisoformat(row.taken_at)
        except Exception:
            taken_dt = today

        ref_weeks = get_retest_weeks(code)
        ref_date = taken_dt + timedelta(weeks=ref_weeks)

        ov = overrides_by_code.get(code) or global_override
        if ov:
            try:
                target_dt = date.fromisoformat(ov.doctor_retest_date)
                source = "doctor"
                override_note = ov.note or ""
                override_scope = ov.marker_code
            except Exception:
                target_dt = ref_date
                source = "reference"
                override_note = ""
                override_scope = ""
        else:
            target_dt = ref_date
            source = "reference"
            override_note = ""
            override_scope = ""

        days_left = (target_dt - today).days
        weeks_left = max(0, math.ceil(days_left / 7.0)) if days_left > 0 else 0
        role = marker_coach_role(code)

        if days_left < 0:
            status = "overdue"
            countdown_label = (
                "Ориентировочный срок контроля подошёл"
                if role == "lifestyle"
                else "Можно обсудить повторный контроль со специалистом"
            )
        elif days_left == 0:
            status = "due_today"
            countdown_label = "Ориентировочная дата контроля — сегодня"
        elif days_left <= 7:
            status = "due_soon"
            countdown_label = (
                f"Ориентир пересдачи через {_plural_days(days_left)}"
                if role == "lifestyle"
                else f"Ориентир контроля через {_plural_days(days_left)}"
            )
        else:
            status = "upcoming"
            countdown_label = (
                f"Ориентир пересдачи через {_plural_weeks(weeks_left)}"
                if role == "lifestyle"
                else f"Ориентир контроля через {_plural_weeks(weeks_left)}"
            )

        item = {
            "code": code,
            "name": marker_name(code, lk),
            "value_fmt": fmt_val(val),
            "unit": marker_unit(code, lk),
            "status_code": sc,
            "coach_role": role,
            "panel": marker_panel(code),
            "taken_at": row.taken_at,
            "retest_weeks": ref_weeks,
            "retest_why_timing": get_retest_why(code),
            "retest_why_purpose": get_retest_purpose(code),
            "reference_date": ref_date.isoformat(),
            "target_date": target_dt.isoformat(),
            "source": source,  # "reference" | "doctor"
            "override_scope": override_scope,
            "override_note": override_note,
            "days_left": days_left,
            "weeks_left": weeks_left,
            "status": status,
            "countdown_label": countdown_label,
        }

        if role == "lifestyle":
            lifestyle_items.append(item)
            if earliest_lifestyle_taken is None or row.taken_at < earliest_lifestyle_taken:
                earliest_lifestyle_taken = row.taken_at
        else:
            clinical_only_items.append(item)

    lifestyle_items.sort(key=lambda x: x["days_left"])
    clinical_only_items.sort(key=lambda x: x["days_left"])

    # Компактная динамика подготовки (сон/стресс/питание/движение) ТОЛЬКО при наличии lifestyle-отклонений
    prep_dynamics: dict[str, Any] | None = None
    if lifestyle_items and earliest_lifestyle_taken:
        prep_rows = list(
            (
                await db.scalars(
                    select(DailyCheckin)
                    .where(
                        DailyCheckin.user_id == user.id,
                        DailyCheckin.date >= earliest_lifestyle_taken,
                        DailyCheckin.date <= today.isoformat(),
                    )
                    .order_by(DailyCheckin.date.asc())
                )
            ).all()
        )
        valid_prep = [c for c in prep_rows if has_any_checkin_sphere(c)]
        sleep_vals = [float(c.sleep_hours) for c in valid_prep if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        calm_days = sum(1 for c in valid_prep if resolve_stress_state(c) == "calm")
        stress_days_cnt = sum(1 for c in valid_prep if resolve_stress_state(c))
        active_days = sum(
            1
            for c in valid_prep
            if resolve_activity_level(c) in {"short_walk", "active_day", "workout"}
        )
        nutrition_days = sum(1 for c in valid_prep if parse_nutrition_entries(c))
        prep_dynamics = {
            "since_date": earliest_lifestyle_taken,
            "days_logged": len(valid_prep),
            "avg_sleep_hours": round(sum(sleep_vals) / len(sleep_vals), 1) if sleep_vals else None,
            "calm_days": calm_days,
            "calm_pct": round((calm_days / stress_days_cnt) * 100) if stress_days_cnt else None,
            "active_days": active_days,
            "nutrition_days": nutrition_days,
        }

    all_items = sorted(lifestyle_items + clinical_only_items, key=lambda x: x["days_left"])
    next_item = all_items[0] if all_items else None

    return {
        "has_items": len(all_items) > 0,
        "total_count": len(all_items),
        "next_retest": next_item,
        "lifestyle_items": lifestyle_items,
        "clinical_only_items": clinical_only_items,
        "doctor_global_date": global_override.doctor_retest_date if global_override else None,
        "prep_dynamics": prep_dynamics,
        "cycle_tooltip": RETEST_CYCLE_TOOLTIP_RU,
        "clinical_only_tooltip": RETEST_CLINICAL_ONLY_TOOLTIP_RU,
        "choice_note": RETEST_CHOICE_NOTE_RU,
        "disclaimer": RETEST_DISCLAIMER_RU,
    }


# ==============================================================================
# 3. ВКЛАДКА «ИТОГИ» — 5 КАРТОЧЕК + ФИНАЛЬНЫЙ БЛОК «КЛЮЧЕВЫЕ МОМЕНТЫ»
# ==============================================================================
def _extract_top_mentions(rows: list[DailyCheckin], limit: int = 3) -> list[dict[str, Any]]:
    """Топ-3 повторяющихся упоминаний блюд/продуктов из записей питания за период."""
    counter: Counter[str] = Counter()
    display_map: dict[str, str] = {}

    for c in rows:
        nlp = load_nlp_flags_dict(getattr(c, "nlp_flags_json", "{}"))
        unrecognized_set = {
            str(u).strip().lower()
            for u in ((nlp.get("nutrition") or {}).get("unrecognized_items") or [])
            if str(u).strip()
        }
        entries = parse_nutrition_entries(c)
        seen_day: set[str] = set()
        for entry in entries:
            parts = [p.strip() for p in re.split(r"[,;·\n]+", entry) if p.strip()]
            for part in parts:
                cleaned = re.sub(r"\s+", " ", part).strip(" .:-")
                low = cleaned.lower()
                if len(low) < 4 or low in _STOP_MENTIONS or low in unrecognized_set:
                    continue
                words = [w for w in re.findall(r"[а-яёa-z0-9-]+", low) if w not in _STOP_MENTIONS and len(w) >= 3]
                if not words:
                    continue
                norm_key = " ".join(words[:2])
                if norm_key in seen_day:
                    continue
                seen_day.add(norm_key)
                counter[norm_key] += 1
                if norm_key not in display_map or len(cleaned) < len(display_map[norm_key]):
                    display_map[norm_key] = cleaned[0].upper() + cleaned[1:48]

    return [
        {"label": display_map.get(key, key), "count": int(cnt)}
        for key, cnt in counter.most_common(limit)
    ]


def _build_key_highlights(
    *,
    actual_data_days: int,
    stress_balance: dict[str, Any],
    stress_triggers: list[dict[str, Any]],
    sleep_block: dict[str, Any],
    nutrition_block: dict[str, Any],
    activity_block: dict[str, Any],
    correlations: dict[str, Any],
    latest_lab_vals: dict[str, float],
    gender: str,
) -> list[dict[str, str]]:
    """Формирует блок «Ключевые моменты» — ровно столько пунктов, сколько есть системных паттернов.
    Единичные мелочи (вроде «в один день спал 6 часов») строго отфильтровываются.
    """
    highlights: list[dict[str, str]] = []
    if actual_data_days < 3:
        return highlights

    # 1. Сон: системный критический недосып или регулярный недосып
    nights_tracked = int(sleep_block.get("nights_tracked") or 0)
    sleep_avg = sleep_block.get("avg_hours")
    crit_n = int(sleep_block.get("critical_nights") or 0)
    crit_pct = int(sleep_block.get("critical_pct") or 0)
    def_n = int(sleep_block.get("deficit_nights") or 0)
    short_total = crit_n + def_n
    short_total_pct = round((short_total / nights_tracked) * 100) if nights_tracked else 0

    disruptions = [
        d for d in (sleep_block.get("disruptions_breakdown") or [])
        if d.get("code") != "ok" and int(d.get("count") or 0) >= 3 and int(d.get("pct") or 0) >= 25
    ]
    top_disruption_note = ""
    if disruptions:
        td = disruptions[0]
        top_disruption_note = f"; чаще всего отмечалось «{td['label'].lower()}» ({td['count']} ноч.)"

    has_sleep_issue = False
    if nights_tracked >= 3:
        if crit_n >= 2 or (crit_n >= 1 and nights_tracked <= 4 and crit_pct >= 25 and short_total >= 2):
            has_sleep_issue = True
            highlights.append({
                "kind": "sleep",
                "tone": "alert",
                "text": (
                    f"Регулярный критический недосып (< 5 ч): {_plural_nights(crit_n)} из {nights_tracked} ({crit_pct}%), "
                    f"средний сон — {sleep_avg:g} ч{top_disruption_note}."
                ),
            })
        elif short_total >= 3 and short_total_pct >= 45:
            has_sleep_issue = True
            highlights.append({
                "kind": "sleep",
                "tone": "caution",
                "text": (
                    f"Недосып (< 7 ч) повторяется системно: {_plural_nights(short_total)} из {nights_tracked} ({short_total_pct}%), "
                    f"средняя длительность — {sleep_avg:g} ч{top_disruption_note}."
                ),
            })
        elif disruptions:
            has_sleep_issue = True
            td = disruptions[0]
            highlights.append({
                "kind": "sleep",
                "tone": "caution",
                "text": (
                    f"В записях сна регулярно повторяется сбой «{td['label'].lower()}» — "
                    f"{_plural_nights(td['count'])} ({td['pct']}%)."
                ),
            })

    # 2. Стресс: повторяющийся высокий стресс / истощение
    st_tracked = int(stress_balance.get("tracked_days") or 0)
    lvl_map = {lv["code"]: lv for lv in (stress_balance.get("levels") or [])}
    high_cnt = int((lvl_map.get("high_stress") or {}).get("days") or 0)
    exh_cnt = int((lvl_map.get("exhaustion") or {}).get("days") or 0)
    calm_cnt = int((lvl_map.get("calm") or {}).get("days") or 0)
    calm_pct = int((lvl_map.get("calm") or {}).get("pct") or 0)
    heavy_stress_cnt = high_cnt + exh_cnt
    heavy_stress_pct = round((heavy_stress_cnt / st_tracked) * 100) if st_tracked else 0

    has_stress_issue = False
    if st_tracked >= 3 and (exh_cnt >= 2 or (heavy_stress_cnt >= 3 and heavy_stress_pct >= 30)):
        has_stress_issue = True
        trigger_note = ""
        if stress_triggers and int(stress_triggers[0].get("count") or 0) >= 2:
            tr0 = stress_triggers[0]
            trigger_note = f"; главный повторяющийся фактор — «{tr0['label'].lower()}» ({tr0['count']} дн.)"
        if exh_cnt >= 2:
            highlights.append({
                "kind": "stress",
                "tone": "alert",
                "text": (
                    f"Высокий стресс и истощение отмечались в {heavy_stress_cnt} из {st_tracked} дней ({heavy_stress_pct}%), "
                    f"включая {exh_cnt} дн. истощения{trigger_note}."
                ),
            })
        else:
            highlights.append({
                "kind": "stress",
                "tone": "caution",
                "text": (
                    f"Повторяющийся высокий стресс: {heavy_stress_cnt} из {st_tracked} дней ({heavy_stress_pct}%){trigger_note}."
                ),
            })

    # 3. Связь стресса со сном / питанием (только при выборке >= 7 дней и ощутимой разнице)
    if correlations.get("available"):
        sl_l = correlations.get("sleep_loaded_avg")
        sl_c = correlations.get("sleep_calm_avg")
        food_l = correlations.get("unbalanced_food_loaded_pct")
        food_c = correlations.get("unbalanced_food_calm_pct")
        if sl_l is not None and sl_c is not None and (sl_c - sl_l) >= 0.7:
            highlights.append({
                "kind": "stress",
                "tone": "caution",
                "text": (
                    f"В напряжённые дни сон стабильно короче: в среднем {sl_l:g} ч против {sl_c:g} ч в спокойные дни."
                ),
            })
        if food_l is not None and food_c is not None and (food_l - food_c) >= 20:
            highlights.append({
                "kind": "nutrition",
                "tone": "caution",
                "text": (
                    f"На фоне высокого напряжения сладкое или фастфуд встречаются заметно чаще ({food_l}% против {food_c}% в спокойные дни)."
                ),
            })

    # 4. Устойчивые паттерны питания и жидкости
    nut_days = int(nutrition_block.get("days_tracked") or 0)
    nut_map = {f["code"]: f for f in (nutrition_block.get("flags") or [])}
    has_food_issue = False
    if nut_days >= 4:
        caution_hits = []
        for code, short_name in (
            ("sweet", "сладкое"),
            ("fatty_fastfood", "фастфуд / жирное"),
            ("late_meal", "поздний ужин"),
        ):
            item = nut_map.get(code) or {}
            if int(item.get("days") or 0) >= 3 and int(item.get("pct") or 0) >= 40:
                caution_hits.append(f"{short_name} ({item['days']} дн., {item['pct']}%)")
        if caution_hits:
            has_food_issue = True
            highlights.append({
                "kind": "nutrition",
                "tone": "caution",
                "text": f"Устойчивый акцент в рационе: {', '.join(caution_hits)}.",
            })

    hyd_block = nutrition_block.get("hydration") or {}
    hyd_days = int(hyd_block.get("days_tracked") or 0)
    hyd_levels = {lv["code"]: lv for lv in (hyd_block.get("levels") or [])}
    under_1l = hyd_levels.get("under_1l") or {}
    if hyd_days >= 4 and int(under_1l.get("days") or 0) >= 3 and int(under_1l.get("pct") or 0) >= 40:
        has_food_issue = True
        highlights.append({
            "kind": "nutrition",
            "tone": "caution",
            "text": (
                f"Низкое потребление жидкости (< 1 л) повторялось в {under_1l['days']} из {hyd_days} дней ({under_1l['pct']}%)."
            ),
        })

    # 5. Движение и тренировки
    act_days = int(activity_block.get("days_tracked") or 0)
    act_map = {lv["code"]: lv for lv in (activity_block.get("levels") or [])}
    minimal_item = act_map.get("minimal") or {}
    workouts_total = int(activity_block.get("workouts_total") or 0)
    has_activity_issue = False
    if act_days >= 4:
        if int(minimal_item.get("days") or 0) >= 4 and int(minimal_item.get("pct") or 0) >= 55:
            has_activity_issue = True
            highlights.append({
                "kind": "activity",
                "tone": "caution",
                "text": (
                    f"Преобладает низкая подвижность: минимум движения отмечен в {minimal_item['days']} из {act_days} дней ({minimal_item['pct']}%)."
                ),
            })
        elif workouts_total >= 3 and round((workouts_total / act_days) * 100) >= 20:
            highlights.append({
                "kind": "activity",
                "tone": "positive",
                "text": f"Стабильный тренировочный ритм: {workouts_total} тренировок за период.",
            })

    # 6. Связь со сданными анализами (только при реальном совпадении с паттерном дневника)
    if latest_lab_vals:
        g = normalize_gender(gender)
        low_energy_labs = [
            marker_name(c, "ru").lower()
            for c in ("FERRITIN", "HGB", "IRON", "VITD", "MG")
            if c in latest_lab_vals and marker_direction(c, g, latest_lab_vals[c]) == "low"
        ]
        if low_energy_labs and (has_sleep_issue or has_stress_issue):
            highlights.append({
                "kind": "labs",
                "tone": "caution",
                "text": (
                    f"Сниженные показатели по анализам ({', '.join(low_energy_labs[:3])}) "
                    "совпадают с периодом недосыпа или повышенного напряжения — восстановление сна и режима сейчас особенно важно."
                ),
            })

        high_metab_labs = [
            marker_name(c, "ru").lower()
            for c in ("GLU", "HBA1C", "INS", "CHOL", "LDL", "TG")
            if c in latest_lab_vals and marker_direction(c, g, latest_lab_vals[c]) == "high"
        ]
        sweet_days = int((nut_map.get("sweet") or {}).get("days") or 0)
        ff_days = int((nut_map.get("fatty_fastfood") or {}).get("days") or 0)
        if high_metab_labs and (sweet_days >= 3 or ff_days >= 3):
            highlights.append({
                "kind": "labs",
                "tone": "caution",
                "text": (
                    f"В анализах отмечены повышенные показатели обмена ({', '.join(high_metab_labs[:3])}), "
                    "а в дневнике регулярно встречаются сладкое или плотная еда."
                ),
            })

    # 7. Стабильно ровные показатели (если системных перекосов нет)
    if not has_sleep_issue and nights_tracked >= 3 and sleep_avg is not None and sleep_avg >= 7.0 and crit_n == 0:
        norm_pct = int(sleep_block.get("normal_pct") or 0)
        if norm_pct >= 70:
            highlights.append({
                "kind": "stable",
                "tone": "positive",
                "text": f"Стабильный сон: в среднем {sleep_avg:g} ч, в зоне нормы (7+ ч) — {norm_pct}% ночей.",
            })

    if not has_stress_issue and st_tracked >= 3 and calm_pct >= 60:
        highlights.append({
            "kind": "stable",
            "tone": "positive",
            "text": f"Ровный эмоциональный фон: спокойное состояние преобладало в {calm_cnt} из {st_tracked} дней ({calm_pct}%).",
        })

    if not highlights and not has_food_issue and not has_activity_issue:
        highlights.append({
            "kind": "stable",
            "tone": "neutral",
            "text": f"За {_plural_days(actual_data_days)} резких системных перекосов по сну, напряжению и режиму не выявлено.",
        })

    return highlights


async def build_period_summary(
    db: AsyncSession,
    user: User,
    days_param: int | str = 30,
    lang_override: str | None = None,
) -> dict[str, Any]:
    """Строит данные для вкладки «Итоги» (5 карточек + «Ключевые моменты») и выжимку по анализам."""
    g = normalize_gender(user.gender)
    lk = normalize_lang(lang_override or user.lang)
    today = local_today(user.timezone)

    # Нормализуем выбранный период
    raw_key = str(days_param or "30").strip().lower()
    if raw_key in {"0", "all"}:
        period_key = "all"
        window_days = 0
        period_label = "Всё время"
    else:
        try:
            d_num = int(raw_key)
        except ValueError:
            d_num = 30
        allowed_map = {7: "7 дн", 30: "30 дн", 90: "90 дн", 180: "Полгода", 365: "Год"}
        if d_num not in allowed_map:
            d_num = min(allowed_map.keys(), key=lambda x: abs(x - d_num))
        period_key = str(d_num)
        window_days = d_num
        period_label = allowed_map[d_num]

    # 1. Загружаем все чек-ины пользователя
    all_checkins = list(
        (
            await db.scalars(
                select(DailyCheckin)
                .where(DailyCheckin.user_id == user.id)
                .order_by(DailyCheckin.date.asc())
            )
        ).all()
    )
    valid_all = [c for c in all_checkins if has_any_checkin_sphere(c)]

    if window_days > 0:
        start_date = today - timedelta(days=window_days - 1)
        start_iso = start_date.isoformat()
        period_rows = [c for c in valid_all if start_iso <= c.date <= today.isoformat()]
    else:
        period_rows = list(valid_all)

    actual_data_days = len(period_rows)
    data_volume_label = (
        f"Данные за {_plural_days(actual_data_days)}"
        if actual_data_days > 0
        else "Нет записей за период"
    )

    # ==========================================================================
    # КАРТОЧКА 1: НАПРЯЖЕНИЕ И БАЛАНС ДНЕЙ (4 УРОВНЯ + КАЛЕНДАРЬ + ТРИГГЕРЫ)
    # ==========================================================================
    stress_counts: Counter[str] = Counter()
    for c in period_rows:
        st_code = resolve_stress_state(c)
        if st_code in STRESS_SEVERITY_MAP:
            stress_counts[st_code] += 1

    stress_tracked_days = sum(stress_counts.values())
    stress_levels_list: list[dict[str, Any]] = []
    for code, label, color, _ in STRESS_LEVEL_ORDER:
        cnt = int(stress_counts.get(code, 0))
        pct = round((cnt / stress_tracked_days) * 100) if stress_tracked_days else 0
        stress_levels_list.append({
            "code": code,
            "label": label,
            "color": color,
            "days": cnt,
            "pct": pct,
        })

    # Календарь наблюдений (до 28 последних дней окна) в тех же 4 цветах
    by_date = {c.date: c for c in period_rows}
    cal_span = min(28, window_days) if window_days > 0 else 28
    calendar_dots: list[dict[str, Any]] = []
    for offset in range(cal_span - 1, -1, -1):
        d = today - timedelta(days=offset)
        d_iso = d.isoformat()
        row = by_date.get(d_iso)
        if row:
            st_val = resolve_stress_state(row)
            dot_level = st_val if st_val in STRESS_SEVERITY_MAP else "recorded"
            sh_val = round(float(row.sleep_hours), 1) if row.sleep_hours else None
            act_val = resolve_activity_level(row)
        else:
            dot_level = "empty"
            sh_val = None
            act_val = ""
        calendar_dots.append({
            "date": d_iso,
            "day_num": d.day,
            "weekday": WEEKDAY_SHORT_RU[d.weekday()],
            "stress_level": dot_level,  # calm | tension | high_stress | exhaustion | recorded | empty
            "state": dot_level,
            "stress_label": STRESS_STATES[dot_level]["title"] if dot_level in STRESS_STATES else ("Запись без оценки стресса" if dot_level == "recorded" else "Нет записи"),
            "sleep_hours": sh_val,
            "activity_level": act_val,
        })

    # Триггеры стресса
    stress_cat_counts: Counter[str] = Counter()
    days_with_stress_cats = 0
    for c in period_rows:
        nlp = load_nlp_flags_dict(getattr(c, "nlp_flags_json", "{}"))
        cats = list((nlp.get("stress") or {}).get("categories") or [])
        if cats:
            days_with_stress_cats += 1
            for cat in set(cats):
                stress_cat_counts[cat] += 1

    stress_triggers: list[dict[str, Any]] = []
    denom_stress = max(1, days_with_stress_cats)
    for cat_code, cnt in stress_cat_counts.most_common(6):
        stress_triggers.append({
            "code": cat_code,
            "label": STRESS_CATEGORY_LABELS_RU.get(cat_code, cat_code),
            "count": int(cnt),
            "pct": round((cnt / denom_stress) * 100),
        })

    # Совместимый бинарный баланс
    calm_rows = [c for c in period_rows if classify_day_load(c) == "calm"]
    loaded_rows = [c for c in period_rows if classify_day_load(c) == "loaded"]
    calm_days = len(calm_rows)
    loaded_days = len(loaded_rows)
    calm_pct = round((calm_days / actual_data_days) * 100) if actual_data_days else 0
    loaded_pct = (100 - calm_pct) if actual_data_days else 0

    stress_balance = {
        "tracked_days": stress_tracked_days,
        "levels": stress_levels_list,
    }

    # ==========================================================================
    # КАРТОЧКА 2: СОН (3 КЛИНИЧЕСКИЕ ЗОНЫ + 5 БЫСТРЫХ КНОПОК)
    # ==========================================================================
    sleep_rows = [c for c in period_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
    sleep_vals = [float(c.sleep_hours) for c in sleep_rows]
    nights_tracked = len(sleep_rows)
    sleep_avg = round(sum(sleep_vals) / nights_tracked, 1) if nights_tracked else None

    normal_nights = sum(1 for v in sleep_vals if v >= 7.0)
    deficit_nights = sum(1 for v in sleep_vals if 5.0 <= v < 7.0)
    critical_nights = sum(1 for v in sleep_vals if v < 5.0)

    normal_pct = round((normal_nights / nights_tracked) * 100) if nights_tracked else 0
    deficit_pct = round((deficit_nights / nights_tracked) * 100) if nights_tracked else 0
    critical_pct = round((critical_nights / nights_tracked) * 100) if nights_tracked else 0

    sleep_zones = [
        {
            "code": "normal",
            "label": "Норма (7+ ч)",
            "range": "7+ ч",
            "color": "green",
            "nights": normal_nights,
            "pct": normal_pct,
        },
        {
            "code": "deficit",
            "label": "Недосып (5–6.5 ч)",
            "range": "5–6.5 ч",
            "color": "yellow",
            "nights": deficit_nights,
            "pct": deficit_pct,
        },
        {
            "code": "critical",
            "label": "Критический недосып (< 5 ч)",
            "range": "< 5 ч",
            "color": "red",
            "nights": critical_nights,
            "pct": critical_pct,
        },
    ]

    sleep_tag_counts: Counter[str] = Counter()
    for c in sleep_rows:
        tags = resolve_sleep_tags(c)
        for t in set(tags):
            if t in SLEEP_CHIP_CODES:
                sleep_tag_counts[t] += 1

    disruptions_breakdown: list[dict[str, Any]] = []
    for code in SLEEP_DISRUPTION_CODES:
        cnt = int(sleep_tag_counts.get(code, 0))
        if cnt > 0:
            disruptions_breakdown.append({
                "code": code,
                "label": SLEEP_CHIP_LABELS_RU[code],
                "count": cnt,
                "pct": round((cnt / nights_tracked) * 100) if nights_tracked else 0,
            })
    disruptions_breakdown.sort(key=lambda x: (-x["count"], x["code"]))

    ok_nights_chip = int(sleep_tag_counts.get("ok", 0))
    disrupted_nights = sum(1 for c in sleep_rows if _has_sleep_disruption(c))
    disrupted_pct = round((disrupted_nights / nights_tracked) * 100) if nights_tracked else 0

    sleep_sparkline: list[dict[str, Any]] = []
    for c in sleep_rows[-14:]:
        try:
            dt = date.fromisoformat(c.date)
            wd = WEEKDAY_SHORT_RU[dt.weekday()]
            short_dt = dt.strftime("%d.%m")
        except Exception:
            wd = ""
            short_dt = c.date[-5:]
        hrs = round(float(c.sleep_hours), 1)
        zone = classify_sleep_zone(hrs)
        tags = resolve_sleep_tags(c)
        sleep_sparkline.append({
            "date": c.date,
            "label": short_dt,
            "weekday": wd,
            "hours": hrs,
            "zone": zone,  # normal | deficit | critical
            "tags": tags,
            "disrupted": zone != "normal" or any(t != "ok" for t in tags),
        })

    sleep_block = {
        "avg_hours": sleep_avg,
        "nights_tracked": nights_tracked,
        "normal_nights": normal_nights,
        "normal_pct": normal_pct,
        "deficit_nights": deficit_nights,
        "deficit_pct": deficit_pct,
        "critical_nights": critical_nights,
        "critical_pct": critical_pct,
        "ok_chip_nights": ok_nights_chip,
        "ok_chip_pct": round((ok_nights_chip / nights_tracked) * 100) if nights_tracked else 0,
        "disrupted_nights": disrupted_nights,
        "disrupted_pct": disrupted_pct,
        "short_nights": deficit_nights + critical_nights,
        "zones": sleep_zones,
        "disruptions_breakdown": disruptions_breakdown,
        "flags_breakdown": disruptions_breakdown,
        "sparkline": sleep_sparkline,
    }

    # ==========================================================================
    # КАРТОЧКА 3: ПИТАНИЕ И ЖИДКОСТЬ
    # ==========================================================================
    nutrition_flag_days: Counter[str] = Counter()
    nutrition_days_tracked = 0
    hydration_counts: Counter[str] = Counter()
    hydration_liters_vals: list[float] = []

    for c in period_rows:
        nlp = load_nlp_flags_dict(getattr(c, "nlp_flags_json", "{}"))
        n_flags = set((nlp.get("nutrition") or {}).get("flags") or [])
        entries = parse_nutrition_entries(c)
        if entries or n_flags:
            nutrition_days_tracked += 1
            for fl in n_flags:
                nutrition_flag_days[fl] += 1

        h_code = resolve_hydration_level(c)
        if h_code in HYDRATION_LEVELS:
            hydration_counts[h_code] += 1
            hydration_liters_vals.append(HYDRATION_MIDPOINT_LITERS[h_code])

    nutrition_flags_list: list[dict[str, Any]] = []
    for code, label, tone in NUTRITION_STATS_ORDER:
        cnt = int(nutrition_flag_days.get(code, 0))
        pct = round((cnt / nutrition_days_tracked) * 100) if nutrition_days_tracked else 0
        nutrition_flags_list.append({
            "code": code,
            "label": label,
            "tone": tone,
            "days": cnt,
            "pct": pct,
        })

    hyd_days_tracked = len(hydration_liters_vals)
    avg_liters = round(sum(hydration_liters_vals) / hyd_days_tracked, 1) if hyd_days_tracked else None
    hydration_levels_list = []
    for code in ("under_1l", "1_2l", "2_3l", "3l_plus"):
        cnt = int(hydration_counts.get(code, 0))
        hydration_levels_list.append({
            "code": code,
            "label": HYDRATION_LEVELS[code]["label"],
            "days": cnt,
            "pct": round((cnt / hyd_days_tracked) * 100) if hyd_days_tracked else 0,
        })

    top_mentions = _extract_top_mentions(period_rows, limit=3)

    nutrition_block = {
        "days_tracked": nutrition_days_tracked,
        "flags": nutrition_flags_list,
        "hydration": {
            "days_tracked": hyd_days_tracked,
            "avg_liters": avg_liters,
            "avg_label": f"~{str(avg_liters).replace('.', ',')} л/день" if avg_liters is not None else "—",
            "levels": hydration_levels_list,
        },
        "top_mentions": top_mentions,
    }

    # ==========================================================================
    # КАРТОЧКА 4: ДВИЖЕНИЕ И ТРЕНИРОВКИ
    # ==========================================================================
    activity_counts: Counter[str] = Counter()
    workout_intensity_counts: Counter[str] = Counter()
    workouts_total = 0

    for c in period_rows:
        a_code = resolve_activity_level(c)
        if a_code in ACTIVITY_LEVELS:
            activity_counts[a_code] += 1
            if a_code == "workout":
                workouts_total += 1
                nlp = load_nlp_flags_dict(getattr(c, "nlp_flags_json", "{}"))
                i_code = resolve_activity_intensity(c, nlp)
                if i_code not in ACTIVITY_INTENSITIES:
                    i_code = "moderate"
                workout_intensity_counts[i_code] += 1

    act_days_tracked = sum(activity_counts.values())
    activity_levels_list = []
    for code in ACTIVITY_LEVEL_ORDER:
        cnt = int(activity_counts.get(code, 0))
        activity_levels_list.append({
            "code": code,
            "label": ACTIVITY_LEVELS[code]["title"],
            "days": cnt,
            "pct": round((cnt / act_days_tracked) * 100) if act_days_tracked else 0,
        })

    workout_intensities_list = []
    for code in WORKOUT_INTENSITY_ORDER:
        cnt = int(workout_intensity_counts.get(code, 0))
        workout_intensities_list.append({
            "code": code,
            "label": ACTIVITY_INTENSITIES[code]["label"],
            "count": cnt,
            "pct": round((cnt / workouts_total) * 100) if workouts_total else 0,
        })

    activity_block = {
        "days_tracked": act_days_tracked,
        "levels": activity_levels_list,
        "workouts_total": workouts_total,
        "workout_intensities": workout_intensities_list,
    }

    # ==========================================================================
    # КАРТОЧКА 5: РИТМ НЕДЕЛИ (Пн–Вс: ВЫСОТА = СОН, ЦВЕТ = НАПРЯЖЕНИЕ + 1 СТРОКА)
    # ==========================================================================
    wd_buckets: dict[int, list[DailyCheckin]] = {i: [] for i in range(7)}
    for c in period_rows:
        try:
            wd_idx = date.fromisoformat(c.date).weekday()
            wd_buckets[wd_idx].append(c)
        except Exception:
            pass

    weekday_rhythm: list[dict[str, Any]] = []
    for idx in range(7):
        b_rows = wd_buckets[idx]
        b_n = len(b_rows)
        b_sleep = [float(c.sleep_hours) for c in b_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        b_stresses = [resolve_stress_state(c) for c in b_rows if resolve_stress_state(c) in STRESS_SEVERITY_MAP]

        if b_stresses:
            st_counter = Counter(b_stresses)
            # При равной частоте выбираем более высокий уровень напряжения для честности
            dominant_stress = max(
                st_counter.keys(),
                key=lambda code: (st_counter[code], STRESS_SEVERITY_MAP[code]),
            )
            dominant_stress_label = STRESS_STATES[dominant_stress]["title"]
            severity_avg = round(sum(STRESS_SEVERITY_MAP[s] for s in b_stresses) / len(b_stresses), 2)
        elif b_n > 0:
            dominant_stress = "recorded"
            dominant_stress_label = "Без оценки стресса"
            severity_avg = None
        else:
            dominant_stress = "empty"
            dominant_stress_label = "Нет записей"
            severity_avg = None

        b_loaded = sum(1 for c in b_rows if classify_day_load(c) == "loaded")
        weekday_rhythm.append({
            "weekday": WEEKDAY_SHORT_RU[idx],
            "weekday_full": WEEKDAY_FULL_RU[idx],
            "days_count": b_n,
            "avg_sleep": round(sum(b_sleep) / len(b_sleep), 1) if b_sleep else None,
            "dominant_stress": dominant_stress,
            "dominant_stress_label": dominant_stress_label,
            "stress_severity_avg": severity_avg,
            "loaded_pct": round((b_loaded / b_n) * 100) if b_n else 0,
            "calm_pct": round(((b_n - b_loaded) / b_n) * 100) if b_n else 0,
        })

    scored_weekdays = [wd for wd in weekday_rhythm if wd["stress_severity_avg"] is not None]
    busiest_day: str | None = None
    calmest_day: str | None = None
    weekday_summary_line = ""
    if len(scored_weekdays) >= 2:
        busiest_obj = max(
            scored_weekdays,
            key=lambda w: (w["stress_severity_avg"], -(w["avg_sleep"] if w["avg_sleep"] is not None else 9.0)),
        )
        calmest_obj = min(
            scored_weekdays,
            key=lambda w: (w["stress_severity_avg"], -(w["avg_sleep"] if w["avg_sleep"] is not None else 0.0)),
        )
        if busiest_obj["weekday"] != calmest_obj["weekday"] and (
            busiest_obj["stress_severity_avg"] > calmest_obj["stress_severity_avg"]
            or (
                busiest_obj["avg_sleep"] is not None
                and calmest_obj["avg_sleep"] is not None
                and calmest_obj["avg_sleep"] - busiest_obj["avg_sleep"] >= 0.5
            )
        ):
            busiest_day = busiest_obj["weekday_full"]
            calmest_day = calmest_obj["weekday_full"]
            weekday_summary_line = f"Самый нагруженный день — {busiest_day}, самый спокойный — {calmest_day}."
        else:
            weekday_summary_line = "Нагрузка по дням недели распределена ровно."
    elif len(scored_weekdays) == 1:
        weekday_summary_line = f"Пока есть записи только за {scored_weekdays[0]['weekday_full']}."

    weekday_summary = {
        "busiest_day": busiest_day,
        "calmest_day": calmest_day,
        "line": weekday_summary_line,
    }

    # Сопоставление стресса со сном и питанием (от 7 дней)
    corr_available = actual_data_days >= 7 and len(loaded_rows) >= 1 and len(calm_rows) >= 1
    if corr_available:
        l_sleep = [float(c.sleep_hours) for c in loaded_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        c_sleep = [float(c.sleep_hours) for c in calm_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        sl_l = round(sum(l_sleep) / len(l_sleep), 1) if l_sleep else None
        sl_c = round(sum(c_sleep) / len(c_sleep), 1) if c_sleep else None

        def _unbalanced_pct(subset: list[DailyCheckin]) -> int | None:
            if not subset:
                return None
            hits = 0
            for r in subset:
                nlp = load_nlp_flags_dict(getattr(r, "nlp_flags_json", "{}"))
                nfl = set((nlp.get("nutrition") or {}).get("flags") or [])
                if nfl & {"sweet", "fatty_fastfood", "late_meal"}:
                    hits += 1
            return round((hits / len(subset)) * 100)

        correlations = {
            "available": True,
            "sleep_loaded_avg": sl_l,
            "sleep_calm_avg": sl_c,
            "sleep_diff_hours": round(sl_l - sl_c, 1) if (sl_l is not None and sl_c is not None) else None,
            "unbalanced_food_loaded_pct": _unbalanced_pct(loaded_rows),
            "unbalanced_food_calm_pct": _unbalanced_pct(calm_rows),
        }
    else:
        correlations = {
            "available": False,
            "min_days_needed": 7,
            "sleep_loaded_avg": None,
            "sleep_calm_avg": None,
            "sleep_diff_hours": None,
            "unbalanced_food_loaded_pct": None,
            "unbalanced_food_calm_pct": None,
        }

    # Последние анализы для сопоставления в «Ключевых моментах» и для Блока 1
    lab_rows = list(
        (
            await db.scalars(
                select(LabResult)
                .where(LabResult.user_id == user.id)
                .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
            )
        ).all()
    )
    latest_vals: dict[str, float] = {}
    latest_lab_date: str | None = None
    for lr in lab_rows:
        if lr.marker_code in MARKERS and lr.marker_code not in latest_vals:
            latest_vals[lr.marker_code] = float(lr.value)
            if latest_lab_date is None or lr.taken_at > latest_lab_date:
                latest_lab_date = lr.taken_at

    user_bmi = compute_bmi(getattr(user, "height_cm", None), getattr(user, "weight_kg", None))
    labs_picture = build_general_picture_labs(
        latest_vals,
        g,
        lk,
        bmi=user_bmi,
        latest_date=latest_lab_date,
    )

    # ==========================================================================
    # ФИНАЛЬНЫЙ БЛОК: «КЛЮЧЕВЫЕ МОМЕНТЫ» (ТОЛЬКО СИСТЕМНЫЕ ПАТТЕРНЫ)
    # ==========================================================================
    key_highlights = _build_key_highlights(
        actual_data_days=actual_data_days,
        stress_balance=stress_balance,
        stress_triggers=stress_triggers,
        sleep_block=sleep_block,
        nutrition_block=nutrition_block,
        activity_block=activity_block,
        correlations=correlations,
        latest_lab_vals=latest_vals,
        gender=g,
    )
    ai_observations = [h["text"] for h in key_highlights]

    # Чистый текст «Скопировать»
    copy_lines = [f"Итоги периода MedLab ({period_label} · {data_volume_label})"]
    if stress_tracked_days > 0:
        st_str = ", ".join(
            f"{lv['label']}: {lv['days']} ({lv['pct']}%)"
            for lv in stress_levels_list
            if lv["days"] > 0
        )
        copy_lines.append(f"• Напряжение: {st_str}")
    if sleep_avg is not None:
        copy_lines.append(
            f"• Сон: средний {sleep_avg:g} ч · норма {normal_nights} ({normal_pct}%), "
            f"недосып {deficit_nights} ({deficit_pct}%), критический недосып {critical_nights} ({critical_pct}%)"
        )
    if nutrition_days_tracked > 0 or hyd_days_tracked > 0:
        nut_parts = [f"{f['label']} {f['days']} дн. ({f['pct']}%)" for f in nutrition_flags_list if f["days"] > 0]
        if avg_liters is not None:
            nut_parts.append(f"жидкость ~{avg_liters:g} л/день")
        if nut_parts:
            copy_lines.append("• Питание и жидкость: " + ", ".join(nut_parts))
    if act_days_tracked > 0:
        copy_lines.append(f"• Движение: {act_days_tracked} дн., тренировок: {workouts_total}")
    if weekday_summary_line:
        copy_lines.append(f"• Ритм недели: {weekday_summary_line}")
    if key_highlights:
        copy_lines.append("\nКлючевые моменты:")
        copy_lines.extend(f"• {h['text']}" for h in key_highlights)
    copy_lines.append(EXTERNAL_FACTORS_NOTE_RU)

    return {
        "period_key": period_key,
        "period_label": period_label,
        "period_options": PERIOD_OPTIONS,
        "actual_data_days": actual_data_days,
        "total_logged_days_all_time": len(valid_all),
        "data_volume_label": data_volume_label,
        "labs_picture": labs_picture,
        "stress_balance": stress_balance,
        "day_balance": {
            "calm_days": calm_days,
            "loaded_days": loaded_days,
            "calm_pct": calm_pct,
            "loaded_pct": loaded_pct,
        },
        "stress_triggers": stress_triggers,
        "calendar_dots": calendar_dots,
        "sleep": sleep_block,
        "nutrition": nutrition_block,
        "activity": activity_block,
        "top_mentions": top_mentions,
        "weekday_rhythm": weekday_rhythm,
        "weekday_summary": weekday_summary,
        "correlations": correlations,
        "key_highlights": key_highlights,
        "ai_observations": ai_observations,
        "external_factors_note": EXTERNAL_FACTORS_NOTE_RU,
        "copy_text": "\n".join(copy_lines),
    }
