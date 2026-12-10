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
    STRESS_STATES,
    compute_bmi,
    compute_bmi_note,
    get_activity_intensity_label,
    get_activity_label,
    get_hydration_label,
    get_sleep_chip_label,
    get_stress_category_label,
    get_stress_label,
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

WEEKDAY_SHORT_I18N: dict[str, list[str]] = {
    "kk": ["Дс", "Сс", "Ср", "Бс", "Жм", "Сб", "Жк"],
    "ru": ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
    "en": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
}
WEEKDAY_FULL_I18N: dict[str, list[str]] = {
    "kk": ["дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі", "жексенбі"],
    "ru": ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"],
    "en": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
}

PERIOD_LABELS_I18N: dict[str, dict[str, str]] = {
    "kk": {"7": "7 күн", "30": "30 күн", "90": "90 күн", "180": "Жарты жыл", "365": "Жыл", "all": "Барлық уақыт"},
    "ru": {"7": "7 дн", "30": "30 дн", "90": "90 дн", "180": "Полгода", "365": "Год", "all": "Всё время"},
    "en": {"7": "7d", "30": "30d", "90": "90d", "180": "6m", "365": "1y", "all": "All time"},
}

STRESS_LEVEL_ORDER = (
    ("calm", "green", 0),
    ("tension", "yellow", 1),
    ("high_stress", "dark_orange", 2),
    ("exhaustion", "red", 3),
)
STRESS_SEVERITY_MAP = {code: sev for code, _, sev in STRESS_LEVEL_ORDER}

HYDRATION_MIDPOINT_LITERS = {
    "under_1l": 0.75,
    "1_2l": 1.5,
    "2_3l": 2.5,
    "3l_plus": 3.25,
}

NUTRITION_STATS_ORDER = (
    ("protein", "positive"),
    ("veggies", "positive"),
    ("sweet", "caution"),
    ("fatty_fastfood", "caution"),
    ("late_meal", "caution"),
)

NUTRITION_LABELS_I18N: dict[str, dict[str, str]] = {
    "kk": {
        "protein": "Ақуыз",
        "veggies": "Көкөністер",
        "sweet": "Тәтті тағам",
        "fatty_fastfood": "Фастфуд / майлы тағам",
        "late_meal": "Кешкі кеш тамақтану",
    },
    "ru": {
        "protein": "Белок",
        "veggies": "Овощи",
        "sweet": "Сладкое",
        "fatty_fastfood": "Фастфуд / жирное",
        "late_meal": "Поздний ужин",
    },
    "en": {
        "protein": "Protein",
        "veggies": "Vegetables",
        "sweet": "Sweets",
        "fatty_fastfood": "Fast food / rich meals",
        "late_meal": "Late dinner",
    },
}

ACTIVITY_LEVEL_ORDER = ("minimal", "short_walk", "active_day", "workout")
WORKOUT_INTENSITY_ORDER = ("light", "moderate", "high")

EXTERNAL_FACTORS_NOTE_I18N = {
    "kk": "Статистика күнделікке енгізілген жазбалар негізінде құрылады және трекерден тыс сыртқы факторларды есепке алмайды.",
    "ru": "Статистика строится по внесённым записям дневника и не учитывает внешние факторы вне трекера.",
    "en": "Statistics are based strictly on your logged diary entries and do not account for external factors outside the tracker.",
}

RETEST_CYCLE_TOOLTIP_I18N = {
    "kk": (
        "Әр көрсеткіштің өзіндік физиологиялық жаңару циклі бар: "
        "темір қоры мен эритроциттер 6–8 аптада, D дәрумені мен липидтер 8–12 аптада, "
        "глюкоза мен бауыр ферменттері 4 аптада, қабыну маркерлері 2 аптада өзгереді. "
        "Бақылауды одан ерте тапсыру әдетте жеткілікті ақпарат бермейді."
    ),
    "ru": (
        "У каждого показателя свой физиологический цикл обновления: "
        "запасы железа и эритроциты меняются за 6–8 недель, витамин D и липиды — за 8–12 недель, "
        "глюкоза и ферменты печени — за 4 недели, маркеры воспаления — за 2 недели. "
        "Сдавать контроль раньше обычно малоинформативно."
    ),
    "en": (
        "Each biomarker has its own physiological renewal cycle: "
        "iron stores and red blood cells shift over 6–8 weeks, vitamin D and lipids over 8–12 weeks, "
        "glucose and liver enzymes over 4 weeks, and inflammatory markers over 2 weeks. "
        "Retesting earlier rarely shows meaningful change."
    ),
}

RETEST_CLINICAL_ONLY_TOOLTIP_I18N = {
    "kk": (
        "Бауыр, бүйрек, қалқанша без, қабыну және қан ұю көрсеткіштерін дәрігер бағалайды — "
        "олар үшін тамақтану мен режим бойынша тұрмыстық жоспарлар өшірілген."
    ),
    "ru": (
        "Показатели печени, почек, щитовидной железы, воспаления и свёртывания крови "
        "оценивает врач — бытовые планы по питанию и режиму для них отключены."
    ),
    "en": (
        "Liver, kidney, thyroid, inflammatory, and clotting markers are evaluated by a physician — "
        "lifestyle meal and routine plans are disabled for these markers."
    ),
}

RETEST_CHOICE_NOTE_I18N = {
    "kk": "Мерзімдер тек бағдар ретінде берілген — қайта тапсыру туралы шешімді әрқашан өзіңіз қабылдайсыз.",
    "ru": "Сроки носят ориентировочный характер — решение о повторной сдаче всегда остаётся за вами.",
    "en": "Timeframes are reference guidelines only — the decision to retest is always up to you.",
}

RETEST_DISCLAIMER_I18N = {
    "kk": "Бақылаудың болжамды аралығы, медициналық тағайындау болып табылмайды.",
    "ru": "Ориентировочный интервал наблюдения, не является медицинским назначением.",
    "en": "Reference monitoring interval only; not a medical prescription.",
}


def _pick(lk: str, kk: str, ru: str, en: str) -> str:
    return kk if lk == "kk" else (en if lk == "en" else ru)


def _get_period_options(lk: str) -> list[dict[str, Any]]:
    lbls = PERIOD_LABELS_I18N[lk]
    return [
        {"key": "7", "days": 7, "label": lbls["7"]},
        {"key": "30", "days": 30, "label": lbls["30"]},
        {"key": "90", "days": 90, "label": lbls["90"]},
        {"key": "180", "days": 180, "label": lbls["180"]},
        {"key": "365", "days": 365, "label": lbls["365"]},
        {"key": "all", "days": 0, "label": lbls["all"]},
    ]


_STOP_MENTIONS = {
    "утром", "днём", "днем", "вечером", "ночью", "поздно", "немного", "чуть",
    "просто", "обычно", "дома", "на", "из", "со", "без", "или", "под", "для",
    "после", "перед", "очень", "много", "мало", "сегодня", "вчера",
}


def _plural_days(n: int, lk: str = "kk") -> str:
    n = abs(int(n))
    if lk == "kk":
        return f"{n} күн"
    if lk == "en":
        return "1 day" if n == 1 else f"{n} days"
    m100 = n % 100
    m10 = n % 10
    if 11 <= m100 <= 14:
        return f"{n} дн."
    if m10 == 1:
        return f"{n} день"
    if 2 <= m10 <= 4:
        return f"{n} дня"
    return f"{n} дн."


def _plural_weeks(n: int, lk: str = "kk") -> str:
    n = abs(int(n))
    if lk == "kk":
        return f"{n} апта"
    if lk == "en":
        return "1 week" if n == 1 else f"{n} weeks"
    m100 = n % 100
    m10 = n % 10
    if 11 <= m100 <= 14:
        return f"{n} недель"
    if m10 == 1:
        return f"{n} неделю"
    if 2 <= m10 <= 4:
        return f"{n} недели"
    return f"{n} недель"


def _plural_nights(n: int, lk: str = "kk") -> str:
    n = abs(int(n))
    if lk == "kk":
        return f"{n} түн"
    if lk == "en":
        return "1 night" if n == 1 else f"{n} nights"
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
    lang: str = "kk",
    bmi: float | None = None,
    latest_date: str | None = None,
) -> dict[str, Any]:
    """Формирует выжимку по последним анализам (kk / ru / en).
    Красное предупреждение выводится ТОЛЬКО при сильном отклонении (status_code == 'red').
    """
    g = normalize_gender(gender)
    lk = normalize_lang(lang)

    bmi_unit = "kg/m²" if lk == "en" else "кг/м²"

    if not vals:
        bmi_empty = (
            _pick(
                lk,
                f"Профиль ДСИ: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk)}).",
                f"ИМТ профиля: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk)}).",
                f"Profile BMI: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk)}).",
            )
            if bmi is not None
            else ""
        )
        return {
            "status": "empty",
            "markers_count": 0,
            "latest_date": None,
            "headline": _pick(
                lk,
                "Сақталған талдау бланкілері әзірге жоқ",
                "Сохранённых анализов пока нет",
                "No saved lab results yet",
            ),
            "summary_points": [
                _pick(
                    lk,
                    "Дайын бланк болғанда жүктесеңіз, осында көрсеткіштер бойынша қысқаша қорытынды шығады.",
                    "Когда загрузите готовый бланк, здесь появится сводка по ключевым показателям.",
                    "Upload a lab report whenever you have one to see a concise summary of key biomarkers here.",
                )
            ],
            "severe_warning": None,
            "bmi_note": bmi_empty,
            "copy_text": "",
        }

    reds = [c for c in CODES if c in vals and marker_status_code(c, g, vals[c]) == "red"]
    yellows = [c for c in CODES if c in vals and marker_status_code(c, g, vals[c]) == "yellow"]
    flagged = reds + yellows

    bmi_line = (
        _pick(
            lk,
            f"ДСИ ескерілді: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk).lower()}).",
            f"Учтён ИМТ: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk).lower()}).",
            f"BMI factored in: {bmi} {bmi_unit} ({compute_bmi_note(bmi, lk).lower()}).",
        )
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
        elif lk == "en":
            headline = f"All {len(vals)} tested biomarkers are within reference range"
            points = [
                "Values fall within standard adult reference ranges for ages 18–50 adjusted for sex.",
                "If fatigue or other symptoms persist despite normal numbers, consider reviewing them with a physician.",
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

    points = []
    fset = set(flagged)

    def _fmt_list(codes: list[str]) -> str:
        parts = []
        for c in codes:
            d = marker_direction(c, g, vals[c])
            d_txt = _pick(
                lk,
                "төмен" if d == "low" else "жоғары",
                "ниже нормы" if d == "low" else "выше нормы",
                "below range" if d == "low" else "above range",
            )
            parts.append(f"{marker_name(c, lk)} {fmt_val(vals[c])} {marker_unit(c, lk)} ({d_txt})")
        return ", ".join(parts)

    iron_hits = [c for c in ("FERRITIN", "IRON", "HGB", "RBC", "MCV", "VITB12", "FOLATE") if c in fset]
    if iron_hits:
        fl = _fmt_list(iron_hits)
        points.append(_pick(
            lk,
            f"Энергия және оттегі тасымалдау: референстен тыс {fl}. Бұл көрсеткіштер күш қорымен және жүктемеге төзімділікпен жиі байланысты.",
            f"Энергия и перенос кислорода: вне референса {fl}. Эти показатели часто связаны с запасом сил и переносимостью нагрузок.",
            f"Energy & oxygen transport: out of range — {fl}. These markers are closely tied to stamina and workload tolerance.",
        ))

    sleep_hits = [c for c in ("VITD", "MG", "CORT") if c in fset]
    if sleep_hits:
        fl = _fmt_list(sleep_hits)
        points.append(_pick(
            lk,
            f"Қалпына келу және жүктеме: {fl} бойынша ауытқу бар — көрсеткіштер ұйқы режиміне, күндізгі жарыққа және ұзақ стресске сезімтал.",
            f"Восстановление и нагрузка: сдвиг по {fl} — показатели чувствительны к режиму сна, дневному свету и длительному стрессу.",
            f"Recovery & stress load: shifts in {fl} — these markers respond to sleep routine, daylight exposure, and sustained stress.",
        ))

    thyroid_hits = [c for c in ("TSH", "FT4", "FT3") if c in fset]
    if thyroid_hits:
        fl = _fmt_list(thyroid_hits)
        points.append(_pick(
            lk,
            f"Қалқанша без: {fl}. Гормондық көрсеткіштерді маман бетпе-бет бағалайды.",
            f"Щитовидная железа: {fl}. Гормональные показатели интерпретирует специалист очно.",
            f"Thyroid axis: {fl}. Hormonal markers should be interpreted in person by a specialist.",
        ))

    metab_hits = [c for c in ("GLU", "HBA1C", "INS", "CHOL", "LDL", "HDL", "TG", "UA") if c in fset]
    if metab_hits:
        fl = _fmt_list(metab_hits)
        points.append(_pick(
            lk,
            f"Зат алмасу және тамақтану: назар аударатын көрсеткіштер — {fl}. Олар әдеттегі рацион мен қозғалысты ескеріп, аш қарынға бағаланады.",
            f"Обмен и питание: обращают на себя внимание {fl}. Их оценивают натощак с учётом привычного рациона и подвижности.",
            f"Metabolism & nutrition: notable values — {fl}. Evaluated fasting alongside your usual diet and activity level.",
        ))

    rec_hits = [c for c in ("ZN", "K", "NA", "CK") if c in fset]
    if rec_hits:
        fl = _fmt_list(rec_hits)
        points.append(_pick(
            lk,
            f"Минералдар мен бұлшықет қалпына келуі: {fl} — су теңгерімі мен қарқынды жаттығуларға әсерленуі мүмкін.",
            f"Минералы и восстановление мышц: {fl} — могут реагировать на питьевой баланс и интенсивные тренировки.",
            f"Minerals & muscle recovery: {fl} — can shift with hydration balance and intense workouts.",
        ))

    clin_hits = [c for c in ("CRP", "WBC", "ESR", "ALT", "AST", "TBIL", "DBIL", "CREAT", "UREA", "TP", "ALB", "PLT") if c in fset]
    if clin_hits:
        fl = _fmt_list(clin_hits)
        points.append(_pick(
            lk,
            f"Клиникалық көрсеткіштер (дәрігермен талдау үшін): {fl}. Оларды дәрігер шағымдар мен қабылданатын дәрілерді ескере отырып бағалайды.",
            f"Клинические показатели (для очного разбора): {fl}. Их разбирает врач с учётом самочувствия и принимаемых препаратов.",
            f"Clinical markers (for physician review): {fl}. Best reviewed with a doctor alongside symptoms and current medications.",
        ))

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
            "message": _pick(
                lk,
                f"Қалыпты мәннен айқын ауытқу: {severe_names}. Тану қатесі болмас үшін сандарды түпнұсқа бланкпен салыстырыңыз; мәндер дұрыс болса, дәрігерге бетпе-бет қаралуды жоспарлаңыз.",
                f"Заметное отклонение от нормы: {severe_names}. Сверьте цифры с оригиналом бланка на случай ошибки распознавания; если значения верны, стоит запланировать очную консультацию врача.",
                f"Notable deviation from reference range: {severe_names}. Double-check the figures against your original lab report; if accurate, consider scheduling an in-person doctor visit.",
            ),
        }

    headline = _pick(
        lk,
        f"{len(vals)} көрсеткіштің {len(flagged)}-і референстен тыс",
        f"Из {len(vals)} показателей вне референса — {len(flagged)}",
        f"{len(flagged)} of {len(vals)} biomarkers are outside reference range",
    )

    copy_lines = [headline]
    if latest_date:
        copy_lines[0] += _pick(lk, f" ({latest_date})", f" (от {latest_date})", f" ({latest_date})")
    if severe_warning:
        copy_lines.append(_pick(
            lk,
            f"Маңызды: {severe_warning['message']}",
            f"Важно: {severe_warning['message']}",
            f"Important: {severe_warning['message']}",
        ))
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
                _pick(
                    lk,
                    "Бақылау мерзімі келді",
                    "Ориентировочный срок контроля подошёл",
                    "Suggested retest window reached",
                )
                if role == "lifestyle"
                else _pick(
                    lk,
                    "Қайта бақылауды маманмен талқылауға болады",
                    "Можно обсудить повторный контроль со специалистом",
                    "Consider discussing follow-up testing with a doctor",
                )
            )
        elif days_left == 0:
            status = "due_today"
            countdown_label = _pick(
                lk,
                "Бақылаудың болжамды күні — бүгін",
                "Ориентировочная дата контроля — сегодня",
                "Suggested retest date is today",
            )
        elif days_left <= 7:
            status = "due_soon"
            d_str = _plural_days(days_left, lk)
            countdown_label = (
                _pick(
                    lk,
                    f"Қайта тапсыру бағдары {d_str} кейін",
                    f"Ориентир пересдачи через {d_str}",
                    f"Suggested retest in {d_str}",
                )
                if role == "lifestyle"
                else _pick(
                    lk,
                    f"Бақылау бағдары {d_str} кейін",
                    f"Ориентир контроля через {d_str}",
                    f"Suggested check in {d_str}",
                )
            )
        else:
            status = "upcoming"
            w_str = _plural_weeks(weeks_left, lk)
            countdown_label = (
                _pick(
                    lk,
                    f"Қайта тапсыру бағдары {w_str} кейін",
                    f"Ориентир пересдачи через {w_str}",
                    f"Suggested retest in {w_str}",
                )
                if role == "lifestyle"
                else _pick(
                    lk,
                    f"Бақылау бағдары {w_str} кейін",
                    f"Ориентир контроля через {w_str}",
                    f"Suggested check in {w_str}",
                )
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
            "retest_why_timing": get_retest_why(code, lk),
            "retest_why_purpose": get_retest_purpose(code, lk),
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
        "cycle_tooltip": RETEST_CYCLE_TOOLTIP_I18N[lk],
        "clinical_only_tooltip": RETEST_CLINICAL_ONLY_TOOLTIP_I18N[lk],
        "choice_note": RETEST_CHOICE_NOTE_I18N[lk],
        "disclaimer": RETEST_DISCLAIMER_I18N[lk],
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
    lang: str = "kk",
) -> list[dict[str, str]]:
    """Формирует блок «Ключевые моменты» на языке профиля (kk / ru / en) — только системные паттерны."""
    lk = normalize_lang(lang)
    hr_unit = _pick(lk, "сағ", "ч", "h")
    day_short = _pick(lk, "күн", "дн.", "d")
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
        top_disruption_note = _pick(
            lk,
            f"; ең жиі белгіленгені — «{td['label'].lower()}» ({td['count']} түн)",
            f"; чаще всего отмечалось «{td['label'].lower()}» ({td['count']} ноч.)",
            f"; most frequent note — {td['label'].lower()} ({td['count']} nights)",
        )

    has_sleep_issue = False
    if nights_tracked >= 3:
        if crit_n >= 2 or (crit_n >= 1 and nights_tracked <= 4 and crit_pct >= 25 and short_total >= 2):
            has_sleep_issue = True
            highlights.append({
                "kind": "sleep",
                "tone": "alert",
                "text": _pick(
                    lk,
                    f"Жүйелі түрде сыни ұйқы жетіспеушілігі (< 5 {hr_unit}): {nights_tracked} түннің {_plural_nights(crit_n, lk)} ({crit_pct}%), орташа ұйқы — {sleep_avg:g} {hr_unit}{top_disruption_note}.",
                    f"Регулярный критический недосып (< 5 ч): {_plural_nights(crit_n, lk)} из {nights_tracked} ({crit_pct}%), средний сон — {sleep_avg:g} ч{top_disruption_note}.",
                    f"Recurring critical sleep deficit (< 5 h): {_plural_nights(crit_n, lk)} of {nights_tracked} ({crit_pct}%), averaging {sleep_avg:g} h{top_disruption_note}.",
                ),
            })
        elif short_total >= 3 and short_total_pct >= 45:
            has_sleep_issue = True
            highlights.append({
                "kind": "sleep",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Ұйқы жетіспеушілігі (< 7 {hr_unit}) жүйелі қайталанады: {nights_tracked} түннің {_plural_nights(short_total, lk)} ({short_total_pct}%), орташа ұзақтығы — {sleep_avg:g} {hr_unit}{top_disruption_note}.",
                    f"Недосып (< 7 ч) повторяется системно: {_plural_nights(short_total, lk)} из {nights_tracked} ({short_total_pct}%), средняя длительность — {sleep_avg:g} ч{top_disruption_note}.",
                    f"Consistent short sleep (< 7 h): {_plural_nights(short_total, lk)} of {nights_tracked} ({short_total_pct}%), averaging {sleep_avg:g} h{top_disruption_note}.",
                ),
            })
        elif disruptions:
            has_sleep_issue = True
            td = disruptions[0]
            highlights.append({
                "kind": "sleep",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Ұйқы жазбаларында «{td['label'].lower()}» жиі қайталанады — {_plural_nights(td['count'], lk)} ({td['pct']}%).",
                    f"В записях сна регулярно повторяется сбой «{td['label'].lower()}» — {_plural_nights(td['count'], lk)} ({td['pct']}%).",
                    f"Sleep logs repeatedly note «{td['label'].lower()}» — {_plural_nights(td['count'], lk)} ({td['pct']}%).",
                ),
            })

    # 2. Стресс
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
            trigger_note = _pick(
                lk,
                f"; негізгі қайталанатын фактор — «{tr0['label'].lower()}» ({tr0['count']} {day_short})",
                f"; главный повторяющийся фактор — «{tr0['label'].lower()}» ({tr0['count']} дн.)",
                f"; top recurring factor — {tr0['label'].lower()} ({tr0['count']} d)",
            )
        if exh_cnt >= 2:
            highlights.append({
                "kind": "stress",
                "tone": "alert",
                "text": _pick(
                    lk,
                    f"Жоғары стресс пен сарқылу {st_tracked} күннің {heavy_stress_cnt}-інде ({heavy_stress_pct}%), соның ішінде {exh_cnt} күн сарқылу белгіленді{trigger_note}.",
                    f"Высокий стресс и истощение отмечались в {heavy_stress_cnt} из {st_tracked} дней ({heavy_stress_pct}%), включая {exh_cnt} дн. истощения{trigger_note}.",
                    f"High stress and exhaustion appeared on {heavy_stress_cnt} of {st_tracked} days ({heavy_stress_pct}%), including {exh_cnt} exhaustion days{trigger_note}.",
                ),
            })
        else:
            highlights.append({
                "kind": "stress",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Қайталанатын жоғары стресс: {st_tracked} күннің {heavy_stress_cnt}-і ({heavy_stress_pct}%){trigger_note}.",
                    f"Повторяющийся высокий стресс: {heavy_stress_cnt} из {st_tracked} дней ({heavy_stress_pct}%){trigger_note}.",
                    f"Recurring high stress: {heavy_stress_cnt} of {st_tracked} days ({heavy_stress_pct}%){trigger_note}.",
                ),
            })

    # 3. Связь стресса со сном / питанием
    if correlations.get("available"):
        sl_l = correlations.get("sleep_loaded_avg")
        sl_c = correlations.get("sleep_calm_avg")
        food_l = correlations.get("unbalanced_food_loaded_pct")
        food_c = correlations.get("unbalanced_food_calm_pct")
        if sl_l is not None and sl_c is not None and (sl_c - sl_l) >= 0.7:
            highlights.append({
                "kind": "stress",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Кернеулі күндері ұйқы тұрақты түрде қысқа: тыныш күндердегі {sl_c:g} {hr_unit} орнына орташа {sl_l:g} {hr_unit}.",
                    f"В напряжённые дни сон стабильно короче: в среднем {sl_l:g} ч против {sl_c:g} ч в спокойные дни.",
                    f"Sleep is consistently shorter on high-load days: averaging {sl_l:g} h vs {sl_c:g} h on calm days.",
                ),
            })
        if food_l is not None and food_c is not None and (food_l - food_c) >= 20:
            highlights.append({
                "kind": "nutrition",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Жоғары кернеу кезінде тәтті немесе фастфуд жиірек кездеседі (тыныш күндердегі {food_c}% орнына {food_l}%).",
                    f"На фоне высокого напряжения сладкое или фастфуд встречаются заметно чаще ({food_l}% против {food_c}% в спокойные дни).",
                    f"Sweets or fast food appear noticeably more often on stressed days ({food_l}% vs {food_c}% on calm days).",
                ),
            })

    # 4. Питание и жидкость
    nut_days = int(nutrition_block.get("days_tracked") or 0)
    nut_map = {f["code"]: f for f in (nutrition_block.get("flags") or [])}
    has_food_issue = False
    if nut_days >= 4:
        caution_hits = []
        for code in ("sweet", "fatty_fastfood", "late_meal"):
            item = nut_map.get(code) or {}
            if int(item.get("days") or 0) >= 3 and int(item.get("pct") or 0) >= 40:
                short_name = NUTRITION_LABELS_I18N[lk][code].lower()
                caution_hits.append(f"{short_name} ({item['days']} {day_short}, {item['pct']}%)")
        if caution_hits:
            has_food_issue = True
            highlights.append({
                "kind": "nutrition",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Рациондағы тұрақты үрдіс: {', '.join(caution_hits)}.",
                    f"Устойчивый акцент в рационе: {', '.join(caution_hits)}.",
                    f"Consistent pattern in meals: {', '.join(caution_hits)}.",
                ),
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
            "text": _pick(
                lk,
                f"Сұйықтықты аз ішу (< 1 л) {hyd_days} күннің {under_1l['days']}-інде ({under_1l['pct']}%) қайталанды.",
                f"Низкое потребление жидкости (< 1 л) повторялось в {under_1l['days']} из {hyd_days} дней ({under_1l['pct']}%).",
                f"Low fluid intake (< 1 L) occurred on {under_1l['days']} of {hyd_days} days ({under_1l['pct']}%).",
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
                "text": _pick(
                    lk,
                    f"Қозғалыстың аздығы басым: {act_days} күннің {minimal_item['days']}-інде ({minimal_item['pct']}%) қозғалыс өте аз болды.",
                    f"Преобладает низкая подвижность: минимум движения отмечен в {minimal_item['days']} из {act_days} дней ({minimal_item['pct']}%).",
                    f"Mostly sedentary pattern: minimal movement logged on {minimal_item['days']} of {act_days} days ({minimal_item['pct']}%).",
                ),
            })
        elif workouts_total >= 3 and round((workouts_total / act_days) * 100) >= 20:
            highlights.append({
                "kind": "activity",
                "tone": "positive",
                "text": _pick(
                    lk,
                    f"Тұрақты жаттығу ырғағы: кезең ішінде {workouts_total} жаттығу.",
                    f"Стабильный тренировочный ритм: {workouts_total} тренировок за период.",
                    f"Consistent workout rhythm: {workouts_total} workouts logged this period.",
                ),
            })

    # 6. Связь со сданными анализами
    if latest_lab_vals:
        g = normalize_gender(gender)
        low_energy_labs = [
            marker_name(c, lk).lower()
            for c in ("FERRITIN", "HGB", "IRON", "VITD", "MG")
            if c in latest_lab_vals and marker_direction(c, g, latest_lab_vals[c]) == "low"
        ]
        if low_energy_labs and (has_sleep_issue or has_stress_issue):
            highlights.append({
                "kind": "labs",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Талдаулардағы төмендеген көрсеткіштер ({', '.join(low_energy_labs[:3])}) ұйқы жетіспеушілігі немесе жоғары кернеу кезеңімен сәйкес келіп тұр — қазір ұйқы мен режимді қалпына келтіру аса маңызды.",
                    f"Сниженные показатели по анализам ({', '.join(low_energy_labs[:3])}) совпадают с периодом недосыпа или повышенного напряжения — восстановление сна и режима сейчас особенно важно.",
                    f"Lower lab values ({', '.join(low_energy_labs[:3])}) overlap with short sleep or elevated stress — prioritizing sleep and recovery is especially helpful now.",
                ),
            })

        high_metab_labs = [
            marker_name(c, lk).lower()
            for c in ("GLU", "HBA1C", "INS", "CHOL", "LDL", "TG")
            if c in latest_lab_vals and marker_direction(c, g, latest_lab_vals[c]) == "high"
        ]
        sweet_days = int((nut_map.get("sweet") or {}).get("days") or 0)
        ff_days = int((nut_map.get("fatty_fastfood") or {}).get("days") or 0)
        if high_metab_labs and (sweet_days >= 3 or ff_days >= 3):
            highlights.append({
                "kind": "labs",
                "tone": "caution",
                "text": _pick(
                    lk,
                    f"Талдауларда зат алмасу көрсеткіштері жоғары ({', '.join(high_metab_labs[:3])}), ал күнделікте тәтті немесе майлы тағам жиі кездеседі.",
                    f"В анализах отмечены повышенные показатели обмена ({', '.join(high_metab_labs[:3])}), а в дневнике регулярно встречаются сладкое или плотная еда.",
                    f"Elevated metabolic markers ({', '.join(high_metab_labs[:3])}) coincide with frequent sweets or rich meals in your diary.",
                ),
            })

    # 7. Стабильно ровные показатели
    if not has_sleep_issue and nights_tracked >= 3 and sleep_avg is not None and sleep_avg >= 7.0 and crit_n == 0:
        norm_pct = int(sleep_block.get("normal_pct") or 0)
        if norm_pct >= 70:
            highlights.append({
                "kind": "stable",
                "tone": "positive",
                "text": _pick(
                    lk,
                    f"Тұрақты ұйқы: орташа {sleep_avg:g} {hr_unit}, қалыпты аймақта (7+ {hr_unit}) — түндердің {norm_pct}%.",
                    f"Стабильный сон: в среднем {sleep_avg:g} ч, в зоне нормы (7+ ч) — {norm_pct}% ночей.",
                    f"Steady sleep: averaging {sleep_avg:g} h, with {norm_pct}% of nights in the healthy zone (7+ h).",
                ),
            })

    if not has_stress_issue and st_tracked >= 3 and calm_pct >= 60:
        highlights.append({
            "kind": "stable",
            "tone": "positive",
            "text": _pick(
                lk,
                f"Бірқалыпты эмоционалдық фон: {st_tracked} күннің {calm_cnt}-інде ({calm_pct}%) тыныш күй басым болды.",
                f"Ровный эмоциональный фон: спокойное состояние преобладало в {calm_cnt} из {st_tracked} дней ({calm_pct}%).",
                f"Steady emotional baseline: calm state prevailed on {calm_cnt} of {st_tracked} days ({calm_pct}%).",
            ),
        })

    if not highlights and not has_food_issue and not has_activity_issue:
        highlights.append({
            "kind": "stable",
            "tone": "neutral",
            "text": _pick(
                lk,
                f"{_plural_days(actual_data_days, lk)} ішінде ұйқы, кернеу және режим бойынша күрт жүйелі ауытқу байқалған жоқ.",
                f"За {_plural_days(actual_data_days, lk)} резких системных перекосов по сну, напряжению и режиму не выявлено.",
                f"Over {_plural_days(actual_data_days, lk)}, no sharp systemic imbalances in sleep, stress, or routine were observed.",
            ),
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
    wd_short = WEEKDAY_SHORT_I18N[lk]
    wd_full = WEEKDAY_FULL_I18N[lk]
    period_labels = PERIOD_LABELS_I18N[lk]
    hr_unit = _pick(lk, "сағ", "ч", "h")
    day_short = _pick(lk, "күн", "дн.", "d")

    raw_key = str(days_param or "30").strip().lower()
    if raw_key in {"0", "all"}:
        period_key = "all"
        window_days = 0
        period_label = period_labels["all"]
    else:
        try:
            d_num = int(raw_key)
        except ValueError:
            d_num = 30
        allowed_keys = (7, 30, 90, 180, 365)
        if d_num not in allowed_keys:
            d_num = min(allowed_keys, key=lambda x: abs(x - d_num))
        period_key = str(d_num)
        window_days = d_num
        period_label = period_labels[period_key]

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
        _pick(
            lk,
            f"{_plural_days(actual_data_days, lk)} деректері",
            f"Данные за {_plural_days(actual_data_days, lk)}",
            f"{_plural_days(actual_data_days, lk)} of data",
        )
        if actual_data_days > 0
        else _pick(lk, "Кезең бойынша жазба жоқ", "Нет записей за период", "No entries for this period")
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
    for code, color, _ in STRESS_LEVEL_ORDER:
        cnt = int(stress_counts.get(code, 0))
        pct = round((cnt / stress_tracked_days) * 100) if stress_tracked_days else 0
        stress_levels_list.append({
            "code": code,
            "label": get_stress_label(code, lk),
            "color": color,
            "days": cnt,
            "pct": pct,
        })

    # Календарь наблюдений (до 28 последних дней окна) в тех же 4 цветах
    by_date = {c.date: c for c in period_rows}
    cal_span = min(28, window_days) if window_days > 0 else 28
    calendar_dots: list[dict[str, Any]] = []
    recorded_no_stress_lbl = _pick(lk, "Стресс бағасынсыз жазба", "Запись без оценки стресса", "Entry without stress rating")
    no_entry_lbl = _pick(lk, "Жазба жоқ", "Нет записи", "No entry")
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
            "weekday": wd_short[d.weekday()],
            "stress_level": dot_level,
            "state": dot_level,
            "stress_label": get_stress_label(dot_level, lk) if dot_level in STRESS_STATES else (recorded_no_stress_lbl if dot_level == "recorded" else no_entry_lbl),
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
            "label": get_stress_category_label(cat_code, lk),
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
            "label": _pick(lk, "Қалыпты (7+ сағ)", "Норма (7+ ч)", "Healthy (7+ h)"),
            "range": f"7+ {hr_unit}",
            "color": "green",
            "nights": normal_nights,
            "pct": normal_pct,
        },
        {
            "code": "deficit",
            "label": _pick(lk, "Ұйқы жетіспеушілігі (5–6.5 сағ)", "Недосып (5–6.5 ч)", "Short sleep (5–6.5 h)"),
            "range": f"5–6.5 {hr_unit}",
            "color": "yellow",
            "nights": deficit_nights,
            "pct": deficit_pct,
        },
        {
            "code": "critical",
            "label": _pick(lk, "Сыни ұйқы жетіспеушілігі (< 5 сағ)", "Критический недосып (< 5 ч)", "Critical deficit (< 5 h)"),
            "range": f"< 5 {hr_unit}",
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
                "label": get_sleep_chip_label(code, lk),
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
            wd = wd_short[dt.weekday()]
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
            "zone": zone,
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
    for code, tone in NUTRITION_STATS_ORDER:
        cnt = int(nutrition_flag_days.get(code, 0))
        pct = round((cnt / nutrition_days_tracked) * 100) if nutrition_days_tracked else 0
        nutrition_flags_list.append({
            "code": code,
            "label": NUTRITION_LABELS_I18N[lk][code],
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
            "label": get_hydration_label(code, lk),
            "days": cnt,
            "pct": round((cnt / hyd_days_tracked) * 100) if hyd_days_tracked else 0,
        })

    top_mentions = _extract_top_mentions(period_rows, limit=3)

    if avg_liters is not None:
        avg_liters_lbl = _pick(
            lk,
            f"~{str(avg_liters).replace('.', ',')} л/күн",
            f"~{str(avg_liters).replace('.', ',')} л/день",
            f"~{avg_liters:g} L/day",
        )
    else:
        avg_liters_lbl = "—"

    nutrition_block = {
        "days_tracked": nutrition_days_tracked,
        "flags": nutrition_flags_list,
        "hydration": {
            "days_tracked": hyd_days_tracked,
            "avg_liters": avg_liters,
            "avg_label": avg_liters_lbl,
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
            "label": get_activity_label(code, lk),
            "days": cnt,
            "pct": round((cnt / act_days_tracked) * 100) if act_days_tracked else 0,
        })

    workout_intensities_list = []
    for code in WORKOUT_INTENSITY_ORDER:
        cnt = int(workout_intensity_counts.get(code, 0))
        workout_intensities_list.append({
            "code": code,
            "label": get_activity_intensity_label(code, lk),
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
    # КАРТОЧКА 5: РИТМ НЕДЕЛИ
    # ==========================================================================
    wd_buckets: dict[int, list[DailyCheckin]] = {i: [] for i in range(7)}
    for c in period_rows:
        try:
            wd_idx = date.fromisoformat(c.date).weekday()
            wd_buckets[wd_idx].append(c)
        except Exception:
            pass

    no_stress_wd_lbl = _pick(lk, "Стресс бағасынсыз", "Без оценки стресса", "No stress rating")
    no_records_wd_lbl = _pick(lk, "Жазба жоқ", "Нет записей", "No entries")

    weekday_rhythm: list[dict[str, Any]] = []
    for idx in range(7):
        b_rows = wd_buckets[idx]
        b_n = len(b_rows)
        b_sleep = [float(c.sleep_hours) for c in b_rows if c.sleep_hours is not None and float(c.sleep_hours) > 0]
        b_stresses = [resolve_stress_state(c) for c in b_rows if resolve_stress_state(c) in STRESS_SEVERITY_MAP]

        if b_stresses:
            st_counter = Counter(b_stresses)
            dominant_stress = max(
                st_counter.keys(),
                key=lambda code: (st_counter[code], STRESS_SEVERITY_MAP[code]),
            )
            dominant_stress_label = get_stress_label(dominant_stress, lk)
            severity_avg = round(sum(STRESS_SEVERITY_MAP[s] for s in b_stresses) / len(b_stresses), 2)
        elif b_n > 0:
            dominant_stress = "recorded"
            dominant_stress_label = no_stress_wd_lbl
            severity_avg = None
        else:
            dominant_stress = "empty"
            dominant_stress_label = no_records_wd_lbl
            severity_avg = None

        b_loaded = sum(1 for c in b_rows if classify_day_load(c) == "loaded")
        weekday_rhythm.append({
            "weekday": wd_short[idx],
            "weekday_full": wd_full[idx],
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
            weekday_summary_line = _pick(
                lk,
                f"Ең жүктемелі күн — {busiest_day}, ең тыныш күн — {calmest_day}.",
                f"Самый нагруженный день — {busiest_day}, самый спокойный — {calmest_day}.",
                f"Most demanding day — {busiest_day}, calmest day — {calmest_day}.",
            )
        else:
            weekday_summary_line = _pick(
                lk,
                "Апта күндері бойынша жүктеме бірқалыпты бөлінген.",
                "Нагрузка по дням недели распределена ровно.",
                "Workload is evenly balanced across days of the week.",
            )
    elif len(scored_weekdays) == 1:
        weekday_summary_line = _pick(
            lk,
            f"Әзірге жазбалар тек {scored_weekdays[0]['weekday_full']} күні үшін бар.",
            f"Пока есть записи только за {scored_weekdays[0]['weekday_full']}.",
            f"Entries so far are only logged for {scored_weekdays[0]['weekday_full']}.",
        )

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

    # Последние анализы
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

    # ФИНАЛЬНЫЙ БЛОК: «КЛЮЧЕВЫЕ МОМЕНТЫ»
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
        lang=lk,
    )
    ai_observations = [h["text"] for h in key_highlights]

    # Чистый текст «Скопировать»
    copy_lines = [_pick(
        lk,
        f"MedLab кезең қорытындылары ({period_label} · {data_volume_label})",
        f"Итоги периода MedLab ({period_label} · {data_volume_label})",
        f"MedLab Period Summary ({period_label} · {data_volume_label})",
    )]
    if stress_tracked_days > 0:
        st_str = ", ".join(
            f"{lv['label']}: {lv['days']} ({lv['pct']}%)"
            for lv in stress_levels_list
            if lv["days"] > 0
        )
        copy_lines.append(_pick(lk, f"• Кернеу: {st_str}", f"• Напряжение: {st_str}", f"• Stress: {st_str}"))
    if sleep_avg is not None:
        copy_lines.append(_pick(
            lk,
            f"• Ұйқы: орташа {sleep_avg:g} сағ · қалыпты {normal_nights} ({normal_pct}%), жетіспеушілік {deficit_nights} ({deficit_pct}%), сыни {critical_nights} ({critical_pct}%)",
            f"• Сон: средний {sleep_avg:g} ч · норма {normal_nights} ({normal_pct}%), недосып {deficit_nights} ({deficit_pct}%), критический недосып {critical_nights} ({critical_pct}%)",
            f"• Sleep: avg {sleep_avg:g} h · healthy {normal_nights} ({normal_pct}%), short {deficit_nights} ({deficit_pct}%), critical {critical_nights} ({critical_pct}%)",
        ))
    if nutrition_days_tracked > 0 or hyd_days_tracked > 0:
        nut_parts = [f"{f['label']} {f['days']} {day_short} ({f['pct']}%)" for f in nutrition_flags_list if f["days"] > 0]
        if avg_liters is not None:
            nut_parts.append(_pick(lk, f"сұйықтық {avg_liters_lbl}", f"жидкость {avg_liters_lbl}", f"fluids {avg_liters_lbl}"))
        if nut_parts:
            copy_lines.append(_pick(lk, "• Тамақтану және сұйықтық: ", "• Питание и жидкость: ", "• Nutrition & fluids: ") + ", ".join(nut_parts))
    if act_days_tracked > 0:
        copy_lines.append(_pick(
            lk,
            f"• Қозғалыс: {act_days_tracked} күн, жаттығулар: {workouts_total}",
            f"• Движение: {act_days_tracked} дн., тренировок: {workouts_total}",
            f"• Activity: {act_days_tracked} d, workouts: {workouts_total}",
        ))
    if weekday_summary_line:
        copy_lines.append(_pick(lk, f"• Апта ырғағы: {weekday_summary_line}", f"• Ритм недели: {weekday_summary_line}", f"• Weekly rhythm: {weekday_summary_line}"))
    if key_highlights:
        copy_lines.append(_pick(lk, "\nНегізгі сәттер:", "\nКлючевые моменты:", "\nKey highlights:"))
        copy_lines.extend(f"• {h['text']}" for h in key_highlights)
    copy_lines.append(EXTERNAL_FACTORS_NOTE_I18N[lk])

    return {
        "lang": lk,
        "period_key": period_key,
        "period_label": period_label,
        "period_options": _get_period_options(lk),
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
        "external_factors_note": EXTERNAL_FACTORS_NOTE_I18N[lk],
        "copy_text": "\n".join(copy_lines),
    }
