"""Сервис «Общая картина / Итоги периода» и «Таймер контрольной пересдачи» (Спринт 4, Волна 3).

Архитектура:
1. Блок 1 — Выжимка по анализам человеческим языком (без искусственных вопросов врачу,
   с предупреждением ТОЛЬКО при сильных отклонениях status_code == 'red').
2. Блок 2 — Точный расчёт «Итогов периода» кодом (Спокойный vs Нагруженный день,
   триггеры стресса в цифрах и %, реальное качество сна, топ-3 упоминаний,
   ритм недели, сравнение «Прошлый период vs Сейчас», сопоставление стресса со сном и питанием)
   + гибрид «Код + ИИ» (Gemini Flash получает ТОЛЬКО посчитанные цифры, с детерминированным фолбэком).
3. Retest Tracker — обратный отсчёт пересдачи на базе retest_weeks, ручная дата врача
   (ho_retest_overrides), динамика подготовки и строгая изоляция clinical_only маркеров.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
import json
import logging
import math
import re
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import DailyCheckin, LabResult, RetestOverride, User
from app.services.checkin_nlp_service import load_nlp_flags_dict
from app.services.clinical_markers import (
    CODES,
    MARKERS,
    fmt_val,
    get_retest_weeks,
    marker_coach_role,
    marker_direction,
    marker_name,
    marker_panel,
    marker_range,
    marker_status_code,
    marker_unit,
    normalize_gender,
    normalize_lang,
    panel_title,
)
from app.services.health_logic import (
    SLEEP_FLAG_LABELS_RU,
    STRESS_CATEGORY_LABELS_RU,
    compute_bmi,
    compute_bmi_note,
    has_any_checkin_sphere,
    local_today,
    parse_nutrition_entries,
    resolve_activity_level,
    resolve_hydration_level,
    resolve_stress_state,
)

log = logging.getLogger("health_os.period_summary")

WEEKDAY_SHORT_RU = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]

PERIOD_OPTIONS = [
    {"key": "7", "days": 7, "label": "7 дн"},
    {"key": "30", "days": 30, "label": "30 дн"},
    {"key": "90", "days": 90, "label": "90 дн"},
    {"key": "180", "days": 180, "label": "Полгода"},
    {"key": "365", "days": 365, "label": "Год"},
    {"key": "all", "days": 0, "label": "Всё время"},
]

EXTERNAL_FACTORS_NOTE_RU = (
    "Сопоставление опирается только на внесённые в дневник записи "
    "и не учитывает внешние факторы вне трекера."
)

RETEST_CYCLE_TOOLTIP_RU = (
    "У каждого показателя свой физиологический цикл обновления: "
    "запасы железа и эритроциты меняются за 6–12 недель, витамин D и липиды — за 8–12 недель, "
    "глюкоза и печёночные ферменты — за 4 недели. Сдавать контроль раньше обычно малоинформативно."
)

RETEST_CLINICAL_ONLY_TOOLTIP_RU = (
    "Показатели печени, почек, щитовидной железы, воспаления и свёртывания крови "
    "оценивает только врач — бытовые планы по питанию и режиму для них намеренно отключены."
)

RETEST_DISCLAIMER_RU = "Справочный интервал наблюдения, не является назначением врача."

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


def classify_day_load(checkin: DailyCheckin) -> str:
    """Нейтральное деление без оценок «хорошо/плохо»: 'calm' (Спокойный) | 'loaded' (Нагруженный)."""
    st_code = resolve_stress_state(checkin)
    nlp = load_nlp_flags_dict(getattr(checkin, "nlp_flags_json", "{}"))
    sleep_flags = set((nlp.get("sleep") or {}).get("flags") or [])
    sh = checkin.sleep_hours

    if st_code in {"high_stress", "exhaustion"}:
        return "loaded"
    if sh is not None and float(sh) > 0 and float(sh) < 6.0:
        return "loaded"
    if st_code == "tension" and (bool(sleep_flags) or (sh is not None and float(sh) < 6.5)):
        return "loaded"
    return "calm"


def _has_sleep_disruption(checkin: DailyCheckin) -> bool:
    nlp = load_nlp_flags_dict(getattr(checkin, "nlp_flags_json", "{}"))
    sleep_flags = (nlp.get("sleep") or {}).get("flags") or []
    if sleep_flags:
        return True
    if (getattr(checkin, "sleep_quality", "") or "") == "groggy":
        return True
    if checkin.sleep_hours is not None and float(checkin.sleep_hours) > 0 and float(checkin.sleep_hours) < 6.5:
        return True
    return False


# ==============================================================================
# 1. БЛОК 1 «ОБЩЕЙ КАРТИНЫ» — ВЫЖИМКА ПО АНАЛИЗАМ ЧЕЛОВЕЧЕСКИМ ЯЗЫКОМ
# ==============================================================================
def build_general_picture_labs(
    vals: dict[str, float],
    gender: str,
    lang: str = "ru",
    bmi: float | None = None,
    latest_date: str | None = None,
) -> dict[str, Any]:
    """Формирует человеческую выжимку по последним анализам без искусственных вопросов врачу.
    Красное предупреждение выводится ТОЛЬКО при сильном отклонении (status_code == 'red'), не на пограничных.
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
                    "Төмендегі «Кезең қорытындылары» тек күнделікті жазбалар бойынша есептеледі. "
                    "Дайын бланк болғанда жүктесеңіз, мұнда қарапайым тілдегі түйін шығады."
                    if lk == "kk"
                    else "Раздел «Итоги периода» ниже уже работает по вашим дневным записям. "
                    "Когда загрузите готовый бланк, здесь появится понятная выжимка по анализам."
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
                "Если при нормальных цифрах вас всё равно беспокоят усталость или другие жалобы, стоит обсудить их с врачом.",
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

    # Есть отклонения: гибкое число пунктов строго по делу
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
            "Эти показатели часто связаны с ощущением усталости и запасом сил."
        )

    sleep_hits = [c for c in ("VITD", "MG", "CORT") if c in fset]
    if sleep_hits:
        points.append(
            f"Восстановление и нагрузка: отмечен сдвиг по {_fmt_list(sleep_hits)} — "
            "показатели чувствительны к режиму сна, солнечному свету и длительному стрессу."
        )

    thyroid_hits = [c for c in ("TSH", "FT4", "FT3") if c in fset]
    if thyroid_hits:
        points.append(
            f"Щитовидная железа (оценка у врача): {_fmt_list(thyroid_hits)}. "
            "Гормональные показатели интерпретирует специалист очно."
        )

    metab_hits = [c for c in ("GLU", "HBA1C", "INS", "CHOL", "LDL", "HDL", "TG", "UA") if c in fset]
    if metab_hits:
        points.append(
            f"Обмен и питание: обращают на себя внимание {_fmt_list(metab_hits)}. "
            "Их оценивают натощак вместе с привычным рационом и активностью."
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
            "Они не корректируются бытовыми советами — их разбирает врач с учётом самочувствия и принимаемых препаратов."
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
                "Сначала сверьте цифры с оригиналом бланка на случай ошибки распознавания. "
                "Если значения верны — не откладывайте очный визит к врачу."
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
# 2. RETEST TRACKER («ТАЙМЕР КОНТРОЛЬНОЙ ПЕРЕСДАЧИ»)
# ==============================================================================
async def build_retest_tracker(
    db: AsyncSession,
    user: User,
    latest_rows: dict[str, LabResult],
    gender: str,
    lang: str = "ru",
) -> dict[str, Any]:
    """Считает обратный отсчёт контрольной пересдачи по retest_weeks с поддержкой ручной даты врача
    и строгой изоляцией clinical_only маркеров.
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
                "Срок пересдачи наступил"
                if role == "lifestyle"
                else "Пора обсудить контроль с врачом"
            )
        elif days_left == 0:
            status = "due_today"
            countdown_label = "Рекомендуемая дата — сегодня"
        elif days_left <= 7:
            status = "due_soon"
            countdown_label = (
                f"Контрольная пересдача через {_plural_days(days_left)}"
                if role == "lifestyle"
                else f"Контроль у врача через {_plural_days(days_left)}"
            )
        else:
            status = "upcoming"
            countdown_label = (
                f"Контрольная пересдача через {_plural_weeks(weeks_left)}"
                if role == "lifestyle"
                else f"Контроль со специалистом через {_plural_weeks(weeks_left)}"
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
        calm_days = sum(1 for c in valid_prep if classify_day_load(c) == "calm")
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
            "calm_pct": round((calm_days / len(valid_prep)) * 100) if valid_prep else None,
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
        "disclaimer": RETEST_DISCLAIMER_RU,
    }


# ==============================================================================
# 3. БЛОК 2 «ИТОГИ ПЕРИОДА» — КОД + ГИБРИД GEMINI FLASH
# ==============================================================================
def _compute_window_metrics(rows: list[DailyCheckin]) -> dict[str, Any]:
    valid = [c for c in rows if has_any_checkin_sphere(c)]
    n = len(valid)
    if n == 0:
        return {
            "days": 0,
            "avg_sleep": None,
            "calm_pct": None,
            "active_pct": None,
            "hydration_ok_pct": None,
        }
    sleep_vals = [float(c.sleep_hours) for c in valid if c.sleep_hours is not None and float(c.sleep_hours) > 0]
    calm_cnt = sum(1 for c in valid if classify_day_load(c) == "calm")
    act_cnt = sum(
        1 for c in valid if resolve_activity_level(c) in {"short_walk", "active_day", "workout"}
    )
    hyd_rows = [c for c in valid if resolve_hydration_level(c)]
    hyd_ok = sum(1 for c in hyd_rows if resolve_hydration_level(c) in {"2_3l", "3l_plus"})
    return {
        "days": n,
        "avg_sleep": round(sum(sleep_vals) / len(sleep_vals), 1) if sleep_vals else None,
        "calm_pct": round((calm_cnt / n) * 100),
        "active_pct": round((act_cnt / n) * 100),
        "hydration_ok_pct": round((hyd_ok / len(hyd_rows)) * 100) if hyd_rows else None,
    }


def _extract_top_mentions(rows: list[DailyCheckin], limit: int = 3) -> list[dict[str, Any]]:
    """Топ-3 повторяющихся упоминаний блюд/продуктов из записей питания за период."""
    counter: Counter[str] = Counter()
    display_map: dict[str, str] = {}

    for c in rows:
        entries = parse_nutrition_entries(c)
        seen_day: set[str] = set()
        for entry in entries:
            # Разбиваем сложную запись на отдельные блюда по запятой / « и »
            parts = [p.strip() for p in re.split(r"[,;·\n]+", entry) if p.strip()]
            for part in parts:
                cleaned = re.sub(r"\s+", " ", part).strip(" .:-")
                low = cleaned.lower()
                # Отсекаем короткие и общие слова
                if len(low) < 4 or low in _STOP_MENTIONS:
                    continue
                # Берём ключевую нормализованную основу (первые 2 значимых слова)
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

    out: list[dict[str, Any]] = []
    for key, cnt in counter.most_common(limit):
        out.append({"label": display_map.get(key, key), "count": int(cnt)})
    return out


def _build_deterministic_observations(stats_payload: dict[str, Any]) -> list[str]:
    """Детерминированный фолбэк: 2–3 спокойные фразы-сопоставления строго по посчитанным цифрам без «из-за»."""
    days = int(stats_payload.get("actual_data_days") or 0)
    if days == 0:
        return [
            "За выбранный период записей в «Контексте дня» пока нет — достаточно отмечать сон, питание, движение или стресс 3–5 дней, чтобы увидеть первые закономерности."
        ]

    lines: list[str] = []
    calm_days = int(stats_payload.get("calm_days") or 0)
    loaded_days = int(stats_payload.get("loaded_days") or 0)
    avg_sleep = stats_payload.get("sleep_avg_hours")
    disrupted_pct = stats_payload.get("sleep_disrupted_pct")

    if avg_sleep is not None:
        sleep_part = f"средний сон составил {avg_sleep:g} ч"
        if disrupted_pct is not None and disrupted_pct > 0:
            sleep_part += f", при этом сбои сна отмечались в {disrupted_pct}% ночей"
        lines.append(
            f"За {days} дн. наблюдений соотношение спокойных и нагруженных дней — {calm_days} к {loaded_days}; {sleep_part}."
        )
    else:
        lines.append(
            f"За {days} дн. наблюдений зафиксировано {calm_days} спокойных и {loaded_days} нагруженных дней."
        )

    corr = stats_payload.get("correlations") or {}
    if corr.get("available"):
        sl_l = corr.get("sleep_loaded_avg")
        sl_c = corr.get("sleep_calm_avg")
        food_l = corr.get("unbalanced_food_loaded_pct")
        food_c = corr.get("unbalanced_food_calm_pct")
        if sl_l is not None and sl_c is not None and abs(sl_c - sl_l) >= 0.4:
            lines.append(
                f"Нагруженные дни совпадают с более коротким сном ({sl_l:g} ч против {sl_c:g} ч в спокойные дни)."
            )
        if food_l is not None and food_c is not None and food_l > food_c + 10:
            lines.append(
                f"На фоне высокого напряжения сладкое или фастфуд встречались чаще ({food_l}% дней против {food_c}% в спокойные дни)."
            )

    triggers = stats_payload.get("top_stress_triggers") or []
    if triggers and len(lines) < 3:
        top_t = triggers[0]
        lines.append(
            f"Среди отмеченных причин напряжения чаще всего фигурировала тема «{top_t['label'].lower()}» ({top_t['count']} дн., {top_t['pct']}%)."
        )

    comp = stats_payload.get("comparison") or {}
    if comp.get("available") and len(lines) < 3:
        sl_m = (comp.get("metrics") or {}).get("sleep") or {}
        if sl_m.get("prev") is not None and sl_m.get("curr") is not None:
            diff = round(float(sl_m["curr"]) - float(sl_m["prev"]), 1)
            if abs(diff) >= 0.2:
                direction = "вырос" if diff > 0 else "снизился"
                lines.append(
                    f"По сравнению с предыдущим отрезком средний сон {direction} с {sl_m['prev']:g} ч до {sl_m['curr']:g} ч."
                )

    return lines[:3]


async def _generate_hybrid_observations(stats_payload: dict[str, Any]) -> list[str]:
    """Гибрид «Код + ИИ»: Gemini Flash получает ТОЛЬКО посчитанные кодом цифры и пишет 2–3 живые фразы."""
    if int(stats_payload.get("actual_data_days") or 0) < 3:
        return _build_deterministic_observations(stats_payload)

    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        return _build_deterministic_observations(stats_payload)

    sys_prompt = (
        "Ты — аналитический модуль MedLab Health OS. Тебе передан JSON с уже ПОСЧИТАННЫМИ КОДОМ цифрами "
        "за период (сон, спокойные и нагруженные дни, триггеры стресса, питание, ИМТ и выжимка по анализам).\n"
        "Задача: напиши 2–3 короткие, спокойные, живые фразы-сопоставления на русском языке.\n"
        "ЖЁСТКИЕ ПРАВИЛА:\n"
        "1. Опирайся СТРОГО на переданные цифры. Запрещено выдумывать любые новые числа, проценты или факты.\n"
        "2. ЗАПРЕЩЕНЫ жёсткие причинно-следственные формулировки («из-за», «потому что», «вызвало», «привело к»). "
        "Используй только мягкие сопоставления («совпадает с», «на фоне», «в эти дни чаще отмечалось»).\n"
        "3. Без восклицательных знаков, без смайликов, без оценок «хорошо/плохо», без диагнозов и назначений.\n"
        '4. Верни строго JSON: {"observations": ["фраза 1", "фраза 2"]}'
    )

    body = {
        "systemInstruction": {"parts": [{"text": sys_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps(stats_payload, ensure_ascii=False)}]}],
        "generationConfig": {
            "temperature": 0.2,
            "maxOutputTokens": 320,
            "responseMimeType": "application/json",
        },
    }

    candidates = []
    for m in (settings.gemini_model, "gemini-flash-latest", "gemini-2.5-flash"):
        if m and m not in candidates:
            candidates.append(m)

    try:
        async with httpx.AsyncClient(timeout=4.5) as client:
            for model_name in candidates[:2]:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                try:
                    resp = await client.post(url, params={"key": api_key}, json=body)
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
                    raw_out = "".join(str(p.get("text") or "") for p in parts).strip()
                    i, j = raw_out.find("{"), raw_out.rfind("}")
                    if i == -1 or j <= i:
                        continue
                    parsed = json.loads(raw_out[i : j + 1])
                    raw_obs = parsed.get("observations")
                    if isinstance(raw_obs, list):
                        clean_obs: list[str] = []
                        for item in raw_obs[:3]:
                            s = str(item or "").strip().replace("!", ".")
                            # Дополнительная страховка от жёсткого «из-за»
                            s = re.sub(r"\bиз-за\b", "на фоне", s, flags=re.IGNORECASE)
                            if len(s) >= 12:
                                clean_obs.append(s)
                        if clean_obs:
                            return clean_obs
                except Exception as inner_exc:
                    log.debug("Period summary Gemini candidate %s skipped: %s", model_name, inner_exc)
    except Exception as exc:
        log.debug("Period summary Gemini fallback activated: %s", exc)

    return _build_deterministic_observations(stats_payload)


async def build_period_summary(
    db: AsyncSession,
    user: User,
    days_param: int | str = 30,
    lang_override: str | None = None,
) -> dict[str, Any]:
    """Строит полную «Общую картину»: Блок 1 (анализы) + Блок 2 (Итоги периода с кодовыми метриками и ИИ)."""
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
        prev_start_iso = (start_date - timedelta(days=window_days)).isoformat()
        prev_end_iso = (start_date - timedelta(days=1)).isoformat()

        period_rows = [c for c in valid_all if start_iso <= c.date <= today.isoformat()]
        prev_rows = [c for c in valid_all if prev_start_iso <= c.date <= prev_end_iso]
    else:
        period_rows = list(valid_all)
        # Для «Всё время» сравниваем первую и вторую половину, если достаточно записей
        if len(period_rows) >= 6:
            mid = len(period_rows) // 2
            prev_rows = period_rows[:mid]
            curr_half_rows = period_rows[mid:]
        else:
            prev_rows = []
            curr_half_rows = period_rows

    actual_data_days = len(period_rows)
    data_volume_label = (
        f"Данные за {_plural_days(actual_data_days)}"
        if actual_data_days > 0
        else "Пока нет записей за этот период"
    )

    # 2. Деление: Спокойный vs Нагруженный день
    calm_rows: list[DailyCheckin] = []
    loaded_rows: list[DailyCheckin] = []
    for c in period_rows:
        if classify_day_load(c) == "loaded":
            loaded_rows.append(c)
        else:
            calm_rows.append(c)

    calm_days = len(calm_rows)
    loaded_days = len(loaded_rows)
    calm_pct = round((calm_days / actual_data_days) * 100) if actual_data_days else 0
    loaded_pct = (100 - calm_pct) if actual_data_days else 0

    # 3. Триггеры стресса в цифрах и %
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

    # 4. Реальное качество сна (часы + % ночей со сбоями + мини-график)
    sleep_rows = [c for c in period_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
    sleep_vals = [float(c.sleep_hours) for c in sleep_rows]
    sleep_avg = round(sum(sleep_vals) / len(sleep_vals), 1) if sleep_vals else None
    disrupted_nights = sum(1 for c in sleep_rows if _has_sleep_disruption(c))
    disrupted_pct = round((disrupted_nights / len(sleep_rows)) * 100) if sleep_rows else 0
    short_nights = sum(1 for v in sleep_vals if v < 6.5)

    sleep_flag_counts: Counter[str] = Counter()
    for c in sleep_rows:
        nlp = load_nlp_flags_dict(getattr(c, "nlp_flags_json", "{}"))
        for fl in set((nlp.get("sleep") or {}).get("flags") or []):
            sleep_flag_counts[fl] += 1

    sleep_sparkline = []
    for c in sleep_rows[-14:]:
        try:
            dt = date.fromisoformat(c.date)
            wd = WEEKDAY_SHORT_RU[dt.weekday()]
            short_dt = dt.strftime("%d.%m")
        except Exception:
            wd = ""
            short_dt = c.date[-5:]
        sleep_sparkline.append({
            "date": c.date,
            "label": short_dt,
            "weekday": wd,
            "hours": round(float(c.sleep_hours), 1),
            "disrupted": _has_sleep_disruption(c),
        })

    # 5. Топ-3 упоминаний
    top_mentions = _extract_top_mentions(period_rows, limit=3)

    # 6. Ритм недели (Пн..Вс)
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
        b_sleep = [float(c.sleep_hours) for c in b_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        b_loaded = sum(1 for c in b_rows if classify_day_load(c) == "loaded")
        b_n = len(b_rows)
        weekday_rhythm.append({
            "weekday": WEEKDAY_SHORT_RU[idx],
            "days_count": b_n,
            "avg_sleep": round(sum(b_sleep) / len(b_sleep), 1) if b_sleep else None,
            "loaded_pct": round((b_loaded / b_n) * 100) if b_n else 0,
            "calm_pct": round(((b_n - b_loaded) / b_n) * 100) if b_n else 0,
        })

    # 7. Сравнение «Прошлый период vs Сейчас»
    curr_comp_rows = curr_half_rows if period_key == "all" else period_rows
    prev_m = _compute_window_metrics(prev_rows)
    curr_m = _compute_window_metrics(curr_comp_rows)

    # Если для 30д/90д в прошлом окне пусто, но внутри текущего >= 10 дней — сравним 1-ю и 2-ю половины текущего окна
    comp_mode_label = ("Прошлый период", "Сейчас")
    if prev_m["days"] < 2 and len(period_rows) >= 8:
        half = len(period_rows) // 2
        prev_m = _compute_window_metrics(period_rows[:half])
        curr_m = _compute_window_metrics(period_rows[half:])
        comp_mode_label = ("Начало периода", "Последние дни")

    comparison_available = prev_m["days"] >= 2 and curr_m["days"] >= 2
    comparison = {
        "available": comparison_available,
        "prev_label": comp_mode_label[0],
        "curr_label": comp_mode_label[1],
        "prev_days": prev_m["days"],
        "curr_days": curr_m["days"],
        "metrics": {
            "sleep": {
                "label": "Средний сон",
                "unit": "ч",
                "prev": prev_m["avg_sleep"],
                "curr": curr_m["avg_sleep"],
                "delta": (
                    round(curr_m["avg_sleep"] - prev_m["avg_sleep"], 1)
                    if (curr_m["avg_sleep"] is not None and prev_m["avg_sleep"] is not None)
                    else None
                ),
            },
            "calm": {
                "label": "Спокойные дни",
                "unit": "%",
                "prev": prev_m["calm_pct"],
                "curr": curr_m["calm_pct"],
                "delta": (
                    int(curr_m["calm_pct"] - prev_m["calm_pct"])
                    if (curr_m["calm_pct"] is not None and prev_m["calm_pct"] is not None)
                    else None
                ),
            },
            "activity": {
                "label": "Дни с движением",
                "unit": "%",
                "prev": prev_m["active_pct"],
                "curr": curr_m["active_pct"],
                "delta": (
                    int(curr_m["active_pct"] - prev_m["active_pct"])
                    if (curr_m["active_pct"] is not None and prev_m["active_pct"] is not None)
                    else None
                ),
            },
            "hydration": {
                "label": "Жидкость 2+ л",
                "unit": "%",
                "prev": prev_m["hydration_ok_pct"],
                "curr": curr_m["hydration_ok_pct"],
                "delta": (
                    int(curr_m["hydration_ok_pct"] - prev_m["hydration_ok_pct"])
                    if (curr_m["hydration_ok_pct"] is not None and prev_m["hydration_ok_pct"] is not None)
                    else None
                ),
            },
        },
    }

    # 8. Точное сопоставление стресса со сном и питанием (при выборке от 7 дней)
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

        def _low_water_pct(subset: list[DailyCheckin]) -> int | None:
            with_h = [r for r in subset if resolve_hydration_level(r)]
            if not with_h:
                return None
            hits = sum(1 for r in with_h if resolve_hydration_level(r) == "under_1l")
            return round((hits / len(with_h)) * 100)

        correlations = {
            "available": True,
            "sleep_loaded_avg": sl_l,
            "sleep_calm_avg": sl_c,
            "sleep_diff_hours": round(sl_l - sl_c, 1) if (sl_l is not None and sl_c is not None) else None,
            "unbalanced_food_loaded_pct": _unbalanced_pct(loaded_rows),
            "unbalanced_food_calm_pct": _unbalanced_pct(calm_rows),
            "low_water_loaded_pct": _low_water_pct(loaded_rows),
            "low_water_calm_pct": _low_water_pct(calm_rows),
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
            "low_water_loaded_pct": None,
            "low_water_calm_pct": None,
        }

    # 9. Календарная сетка/точки дней (до 28 последних дней окна)
    by_date = {c.date: c for c in period_rows}
    cal_span = min(28, window_days) if window_days > 0 else 28
    calendar_dots: list[dict[str, Any]] = []
    for offset in range(cal_span - 1, -1, -1):
        d = today - timedelta(days=offset)
        d_iso = d.isoformat()
        row = by_date.get(d_iso)
        if row:
            state = classify_day_load(row)
            sh_val = round(float(row.sleep_hours), 1) if row.sleep_hours else None
            act_val = resolve_activity_level(row)
        else:
            state = "empty"
            sh_val = None
            act_val = ""
        calendar_dots.append({
            "date": d_iso,
            "day_num": d.day,
            "weekday": WEEKDAY_SHORT_RU[d.weekday()],
            "state": state,  # calm | loaded | empty
            "sleep_hours": sh_val,
            "activity_level": act_val,
        })

    # 10. Блок 1: Выжимка по последним анализам + ИМТ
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

    # 11. Гибрид «Код + ИИ» — передаём в Gemini ТОЛЬКО посчитанные кодом цифры
    llm_input_stats = {
        "period_label": period_label,
        "actual_data_days": actual_data_days,
        "calm_days": calm_days,
        "loaded_days": loaded_days,
        "calm_pct": calm_pct,
        "loaded_pct": loaded_pct,
        "sleep_avg_hours": sleep_avg,
        "sleep_disrupted_pct": disrupted_pct,
        "sleep_short_nights": short_nights,
        "top_stress_triggers": stress_triggers[:3],
        "top_mentions": top_mentions,
        "comparison": comparison if comparison["available"] else {"available": False},
        "correlations": correlations,
        "bmi": user_bmi,
        "labs_headline": labs_picture["headline"],
    }
    observations = await _generate_hybrid_observations(llm_input_stats)

    # 12. Чистый текст «Скопировать для себя»
    copy_blocks = [f"Общая картина MedLab ({period_label} · {data_volume_label})"]
    if labs_picture.get("copy_text"):
        copy_blocks.append("\n1. Анализы:\n" + labs_picture["copy_text"])
    period_lines = [
        f"• Спокойные дни: {calm_days} ({calm_pct}%) · Нагруженные дни: {loaded_days} ({loaded_pct}%)",
    ]
    if sleep_avg is not None:
        period_lines.append(f"• Средний сон: {sleep_avg:g} ч · ночей со сбоями: {disrupted_pct}%")
    if stress_triggers:
        tr_str = ", ".join(f"{t['label']} ({t['count']} дн., {t['pct']}%)" for t in stress_triggers[:3])
        period_lines.append(f"• Частые факторы напряжения: {tr_str}")
    if observations:
        period_lines.extend(f"• {obs}" for obs in observations)
    period_lines.append(EXTERNAL_FACTORS_NOTE_RU)
    copy_blocks.append("\n2. Итоги периода:\n" + "\n".join(period_lines))

    return {
        "period_key": period_key,
        "period_label": period_label,
        "period_options": PERIOD_OPTIONS,
        "actual_data_days": actual_data_days,
        "total_logged_days_all_time": len(valid_all),
        "data_volume_label": data_volume_label,
        "labs_picture": labs_picture,
        "day_balance": {
            "calm_days": calm_days,
            "loaded_days": loaded_days,
            "calm_pct": calm_pct,
            "loaded_pct": loaded_pct,
        },
        "sleep": {
            "avg_hours": sleep_avg,
            "nights_tracked": len(sleep_rows),
            "disrupted_nights": disrupted_nights,
            "disrupted_pct": disrupted_pct,
            "short_nights": short_nights,
            "flags_breakdown": [
                {"code": fl, "label": SLEEP_FLAG_LABELS_RU.get(fl, fl), "count": int(cnt)}
                for fl, cnt in sleep_flag_counts.most_common()
            ],
            "sparkline": sleep_sparkline,
        },
        "stress_triggers": stress_triggers,
        "top_mentions": top_mentions,
        "weekday_rhythm": weekday_rhythm,
        "comparison": comparison,
        "correlations": correlations,
        "calendar_dots": calendar_dots,
        "ai_observations": observations,
        "external_factors_note": EXTERNAL_FACTORS_NOTE_RU,
        "copy_text": "\n".join(copy_blocks),
    }
