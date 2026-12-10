"""Изолированный клинический справочник маркеров MedLab Health OS (MAIN_PROJECT.md §9, Спринт 3 Волна 3).

Включает все 28 исходных маркеров КТ 4 + ключевые показатели образа жизни и обмена:
- 4 жизненные панели + 1 свёрнутый по умолчанию блок «Базовый чекап (для врача)»;
- разделение ролей ИИ (`coach_role`: `"lifestyle"` vs `"clinical_only"`);
- детерминированный расчёт светофора, координат шкалы нормы, референсов и локализованных единиц (RU / ҚАЗ)
  без модификации корневого clinical_data.py.
"""

from __future__ import annotations

import json
from pathlib import Path
import re
from typing import Any

MARKERS_JSON_PATH = Path(__file__).resolve().parent.parent / "data" / "markers.json"

with MARKERS_JSON_PATH.open("r", encoding="utf-8") as _f:
    _RAW_DATA = json.load(_f)

REFERENCE_META: dict[str, Any] = _RAW_DATA.get("reference_meta") or {
    "age_min": 18,
    "age_max": 50,
    "note_ru": "Расчёт референсных диапазонов ведётся по стандартным взрослым нормам для возраста 18–50 лет с учётом пола.",
    "note_kk": "Референстік диапазондар жынысты ескере отырып, 18–50 жас аралығындағы ересектерге арналған стандартты нормалар бойынша есептеледі.",
}
CLINICAL_SOURCES: list[dict[str, str]] = list(_RAW_DATA.get("clinical_sources") or [])
PANELS: dict[str, dict[str, Any]] = _RAW_DATA["panels"]
GROUPS: dict[str, dict[str, Any]] = _RAW_DATA["groups"]
MARKERS: dict[str, dict[str, Any]] = {
    code: {
        **meta,
        "panel": meta.get("panel", "doctor_checkup"),
        "coach_role": meta.get("coach_role", "clinical_only"),
        "norms": {
            "m": tuple(float(x) for x in meta["norms"]["m"]),
            "f": tuple(float(x) for x in meta["norms"]["f"]),
        },
    }
    for code, meta in _RAW_DATA["markers"].items()
}
CODES: list[str] = list(MARKERS.keys())
LIFESTYLE_CODES: list[str] = [c for c, m in MARKERS.items() if m["coach_role"] == "lifestyle"]
CLINICAL_ONLY_CODES: list[str] = [c for c, m in MARKERS.items() if m["coach_role"] == "clinical_only"]

# Синонимы базовых маркеров (RU / EN / ҚАЗ), чтобы они никогда не дублировались в extra_markers
BASE_MARKER_ALIASES: set[str] = {
    "hgb", "hb", "гемоглобин",
    "rbc", "эритроциты", "эритроциттер",
    "mcv", "средний объем эритроцита", "средний объём эритроцита", "орташа көлемі",
    "wbc", "лейкоциты", "лейкоциттер",
    "plt", "тромбоциты", "тромбоциттер",
    "esr", "соэ", "этж", "скорость оседания эритроцитов",
    "ferritin", "ферритин",
    "iron", "fe", "железо", "сывороточное железо", "сарысулық темір",
    "vitd", "vitamin d", "25-oh", "витамин d", "витамин д", "d дәрумені",
    "vitb12", "b12", "витамин b12", "витамин в12", "цианокобаламин", "b12 дәрумені",
    "folate", "b9", "фолиевая кислота", "фолат", "фолий қышқылы", "витамин b9",
    "mg", "magnesium", "магний", "сарысулық магний",
    "cort", "cortisol", "кортизол", "кортизол утренний", "таңертеңгі кортизол",
    "zn", "zinc", "цинк", "мырыш",
    "glu", "glucose", "глюкоза", "сахар крови", "қандағы қант",
    "hba1c", "гликированный гемоглобин", "гликирленген гемоглобин",
    "ins", "insulin", "инсулин",
    "ua", "uric acid", "мочевая кислота", "зәр қышқылы",
    "k", "k+", "potassium", "калий",
    "na", "na+", "sodium", "натрий",
    "ck", "cpk", "кфк", "креатинкиназа", "креатинфосфокиназа", "creatine kinase",
    "alt", "алт", "аланинаминотрансфераза",
    "ast", "аст", "аспартатаминотрансфераза",
    "tbil", "билирубин общий", "общий билирубин", "жалпы билирубин",
    "dbil", "билирубин прямой", "прямой билирубин", "тікелей билирубин",
    "creat", "creatinine", "креатинин",
    "urea", "мочевина",
    "tp", "total protein", "общий белок", "жалпы ақуыз",
    "alb", "albumin", "альбумин",
    "chol", "cholesterol", "холестерин", "общий холестерин", "жалпы холестерин",
    "ldl", "лпнп", "ттлп", "холестерин лпнп",
    "hdl", "лпвп", "жтлп", "холестерин лпвп",
    "tg", "triglycerides", "триглицериды", "триглицеридтер",
    "crp", "срб", "сра", "с-реактивный белок", "с-реактивті ақуыз",
    "tsh", "ттг", "тиреотропный гормон", "тиреотропты гормон",
    "ft4", "free t4", "свободный т4", "св. т4", "св т4", "бос т4",
    "ft3", "free t3", "свободный т3", "св. т3", "св т3", "бос т3",
}

UNIT_CONVERSION_PROMPT = (
    "Автоконвертация единиц перед записью в values (приводи строго к каноническим единицам): "
    "HGB -> г/л (если г/дл, умножь на 10); RBC -> ×10¹²/л; MCV -> фл; WBC -> ×10⁹/л; PLT -> ×10⁹/л; ESR -> мм/ч; "
    "FERRITIN -> мкг/л (нг/мл = мкг/л); IRON -> мкмоль/л (если мкг/дл, умножь на 0.179); "
    "VITD -> нг/мл (если нмоль/л, раздели на 2.5); VITB12 -> пг/мл (если пмоль/л, умножь на 1.355); FOLATE -> нг/мл (если нмоль/л, раздели на 2.266); "
    "MG -> ммоль/л (если мг/дл, умножь на 0.411); CORT -> нмоль/л (если мкг/дл, умножь на 27.59); ZN -> мкмоль/л (если мкг/дл, умножь на 0.153; если мкг/л, умножь на 0.0153); "
    "GLU -> ммоль/л (если мг/дл, раздели на 18); HBA1C -> %; INS -> мкМЕ/мл / мкХБ/мл (если пмоль/л, раздели на 6.945); "
    "UA -> мкмоль/л (если мг/дл, умножь на 59.48); K -> ммоль/л; NA -> ммоль/л; CK -> Ед/л; "
    "ALT/AST -> Ед/л; TBIL/DBIL -> мкмоль/л (если мг/дл, умножь на 17.1); "
    "CREAT -> мкмоль/л (если мг/дл, умножь на 88.4); UREA -> ммоль/л (если мг/дл, раздели на 6); TP/ALB -> г/л (если г/дл, умножь на 10); "
    "CHOL/LDL/HDL -> ммоль/л (если мг/дл, раздели на 38.67); TG -> ммоль/л (если мг/дл, раздели на 88.57); "
    "CRP -> мг/л (если мг/дл, умножь на 10); TSH -> мкМЕ/мл / мкХБ/мл (мМЕ/л = мкМЕ/мл = мкХБ/мл); "
    "FT4 -> пмоль/л (если нг/дл, умножь на 12.87); FT3 -> пмоль/л (если пг/мл, умножь на 1.536)."
)

KNOW_RU = (
    "Профильные врачи:\n"
    "- HGB, RBC, MCV, FERRITIN, IRON, VITB12, FOLATE — гематолог или терапевт (женщинам при обильных менструациях — дополнительно гинеколог; высокий ферритин — гастроэнтеролог/гепатолог).\n"
    "- WBC, ESR, CRP, ZN — терапевт (при стойких сдвигах лейкоцитов — гематолог, при суставных болях — ревматолог).\n"
    "- PLT — гематолог (при спонтанных синяках или кровоточивости — срочно к врачу).\n"
    "- GLU, HBA1C, INS, VITD, MG, CORT, TSH, FT4, FT3 — эндокринолог или терапевт.\n"
    "- ALT, AST, TBIL, DBIL — гастроэнтеролог или гепатолог.\n"
    "- CREAT, UREA, K, NA — нефролог или терапевт; TP, ALB, CK — терапевт.\n"
    "- CHOL, LDL, HDL, TG, UA — терапевт или кардиолог (при высокой мочевой кислоте и болях в суставах — ревматолог).\n\n"
    "Клинические взаимосвязи и физиология (объясняй спокойным, понятным человеческим языком):\n"
    "1) Низкие HGB + FERRITIN / IRON + низкий MCV — картина истощения запасов железа. Ферритин отражает депо железа и снижается раньше гемоглобина; препараты железа и дозу подбирает врач.\n"
    "2) Низкие HGB / RBC + высокий MCV + низкие VITB12 или FOLATE — дефицит B12 или фолиевой кислоты.\n"
    "3) Сниженные VITD и MG при повышенном утреннем CORT часто сопровождают хронический недосып и высокую учебную или рабочую нагрузку.\n"
    "4) Высокие ALT + AST + TBIL — нагрузка на клетки печени и желчеотток (лекарства, БАД, спортивные добавки, жировой гепатоз).\n"
    "5) Высокие WBC + ESR + CRP — воспалительная реакция (СРБ реагирует быстрее, СОЭ меняется медленнее).\n"
    "6) Повышенные GLU + HBA1C + INS — нагрузка на углеводный обмен и чувствительность к инсулину (оцениваются строго натощак).\n"
    "7) Сдвиги TSH + FT4 / FT3 — ось щитовидной железы (интерпретируются только врачом в комплексе).\n"
    "8) Высокие CHOL + LDL + TG (особенно при низком HDL) и повышенная UA — липидный и пуриновый обмен.\n"
    "9) Повышенная CK часто бывает после непривычной силовой тренировки за 1–3 дня до сдачи крови; K и NA отражают водно-электролитный баланс.\n\n"
    "Разрешённые источники (ЗАПРЕЩЕНО придумывать глубокие URL, номера страниц, несуществующие приказы и указывать государственные веб-ссылки РК):\n"
    "- Клинические протоколы диагностики и лечения МЗ РК (указывай только текстом, без веб-ссылки)\n"
    "- Справочник лабораторных тестов NIH MedlinePlus: medlineplus.gov/lab-tests\n"
    "- Руководства Всемирной организации здравоохранения (WHO): who.int\n"
    "- Клиническая лабораторная диагностика: Tietz Fundamentals of Clinical Chemistry / Henry's Clinical Diagnosis\n"
    "- Профильные руководства: Endocrine Society, ACG, ESC/EAS."
)

KNOW_KK = KNOW_RU.replace("лекарства, БАД,", "дәрі-дәрмектер, ББҚ (биологиялық белсенді қоспалар),")

SRC_FALLBACK = (
    "• Физиология маркеров и референсы: Tietz Fundamentals of Clinical Chemistry / Henry's Clinical Diagnosis\n"
    "• Справочник лабораторных тестов: NIH MedlinePlus (medlineplus.gov/lab-tests)\n"
    "• Клинические рекомендации: Клинические протоколы МЗ РК и ВОЗ (who.int)"
)

SRC_FALLBACK_KK = (
    "• Көрсеткіштер физиологиясы мен референстер: Tietz Fundamentals of Clinical Chemistry / Henry's Clinical Diagnosis\n"
    "• Зертханалық тесттер анықтамалығы: NIH MedlinePlus (medlineplus.gov/lab-tests)\n"
    "• Клиникалық ұсынымдар: ҚР Денсаулық сақтау министрлігінің клиникалық хаттамалары және ДДҰ (who.int)"
)


def normalize_gender(g: str | None) -> str:
    return "m" if str(g or "f").strip().lower() == "m" else "f"


def normalize_lang(lang: str | None) -> str:
    return "kk" if str(lang or "ru").strip().lower() == "kk" else "ru"


def fmt_val(v: float | int) -> str:
    return f"{float(v):g}"


def marker_status_code(code: str, g: str, v: float) -> str:
    gk = normalize_gender(g)
    glo, ghi, ylo, yhi = MARKERS[code]["norms"][gk]
    if glo <= v <= ghi:
        return "green"
    return "yellow" if ylo <= v <= yhi else "red"


def marker_status(code: str, g: str, v: float) -> str:
    sc = marker_status_code(code, g, v)
    return "В норме" if sc == "green" else ("Погранично" if sc == "yellow" else "Отклонение")


def marker_direction(code: str, g: str, v: float) -> str:
    """Возвращает 'normal' | 'low' | 'high' относительно зелёного коридора."""
    gk = normalize_gender(g)
    glo, ghi = MARKERS[code]["norms"][gk][:2]
    if v < glo:
        return "low"
    if v > ghi:
        return "high"
    return "normal"


def marker_range(code: str, g: str) -> str:
    gk = normalize_gender(g)
    glo, ghi = MARKERS[code]["norms"][gk][:2]
    return f"≤ {fmt_val(ghi)}" if glo == 0 else f"{fmt_val(glo)}–{fmt_val(ghi)}"


def marker_unit(code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    return MARKERS[code]["unit_kk"] if lk == "kk" else MARKERS[code]["unit"]


def marker_name(code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    return MARKERS[code]["kk"] if lk == "kk" else MARKERS[code]["ru"]


def marker_panel(code: str) -> str:
    return str(MARKERS.get(code, {}).get("panel", "doctor_checkup"))


def marker_coach_role(code: str) -> str:
    return str(MARKERS.get(code, {}).get("coach_role", "clinical_only"))


def panel_title(panel_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = PANELS.get(panel_code) or {"ru": panel_code, "kk": panel_code}
    return meta.get(lk) or meta["ru"]


def panel_subtitle(panel_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = PANELS.get(panel_code) or {}
    key = "subtitle_kk" if lk == "kk" else "subtitle_ru"
    return str(meta.get(key) or "")


def panel_essence(panel_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = PANELS.get(panel_code) or {}
    key = "essence_kk" if lk == "kk" else "essence_ru"
    return str(meta.get(key) or "")


def panel_explain(panel_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = PANELS.get(panel_code) or {}
    key = "explain_kk" if lk == "kk" else "explain_ru"
    return str(meta.get(key) or "")


def marker_short_desc(code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = MARKERS.get(code) or {}
    key = "short_kk" if lk == "kk" else "short_ru"
    return str(meta.get(key) or "")


def get_reference_meta(lang: str = "ru") -> dict[str, Any]:
    lk = normalize_lang(lang)
    return {
        "age_min": int(REFERENCE_META.get("age_min", 18)),
        "age_max": int(REFERENCE_META.get("age_max", 50)),
        "age_range": f"{REFERENCE_META.get('age_min', 18)}–{REFERENCE_META.get('age_max', 50)}",
        "note": str(REFERENCE_META.get("note_kk" if lk == "kk" else "note_ru") or ""),
    }


def get_clinical_sources(lang: str = "ru") -> list[dict[str, str]]:
    lk = normalize_lang(lang)
    t_key = "title_kk" if lk == "kk" else "title_ru"
    s_key = "scope_kk" if lk == "kk" else "scope_ru"
    return [
        {
            "id": str(src.get("id") or ""),
            "title": str(src.get(t_key) or src.get("title_ru") or ""),
            "scope": str(src.get(s_key) or src.get("scope_ru") or ""),
        }
        for src in CLINICAL_SOURCES
    ]


def group_title(group_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = GROUPS.get(group_code) or {"ru": group_code, "kk": group_code}
    return meta.get(lk) or meta["ru"]


def get_retest_weeks(code: str) -> int:
    return int(MARKERS.get(code, {}).get("retest_weeks", 4))


def get_retest_why(code: str) -> str:
    """Почему именно такой срок контрольной пересдачи (физиология обновления показателя)."""
    meta = MARKERS.get(code) or {}
    val = str(meta.get("retest_why_ru") or "").strip()
    if val:
        return val
    weeks = get_retest_weeks(code)
    return f"Физиологическое обновление этого показателя обычно занимает около {weeks} недель — раньше динамика часто не видна."


def get_retest_purpose(code: str) -> str:
    """Зачем пересдавать показатель (спокойно и с уважением к выбору пользователя)."""
    meta = MARKERS.get(code) or {}
    val = str(meta.get("retest_purpose_ru") or "").strip()
    if val:
        return val
    return "Увидеть, дали ли эффект изменения, и не пропустить усиление отклонения."


def compute_scale_position(code: str, g: str, v: float) -> dict[str, float]:
    """Вычисляет геометрию визуальной CSS-шкалы нормы (проценты 0..100 без сторонних библиотек)."""
    gk = normalize_gender(g)
    glo, ghi, ylo, yhi = MARKERS[code]["norms"][gk]

    if glo == 0:
        # Односторонний верхний порог (например, ≤ 5.0 для СРБ, ≤ 41 для АЛТ)
        norm_left = 0.0
        norm_width = 66.0
        if v <= ghi:
            pos = (v / max(ghi, 1e-6)) * 66.0
            pos = max(3.0, min(65.0, pos))
        else:
            high_ceil = max(yhi * 1.35, ghi * 1.8, ghi + 1.0)
            ratio = min(1.0, max(0.0, (v - ghi) / max(high_ceil - ghi, 1e-6)))
            pos = 68.0 + ratio * 28.0
    else:
        # Двусторонний коридор нормы (зелёная зона занимает центральные 24%..76%)
        norm_left = 24.0
        norm_width = 52.0
        if v < glo:
            low_span = max(glo - (ylo * 0.5), glo * 0.55, 1e-6)
            ratio = min(1.0, max(0.0, (glo - v) / low_span))
            pos = 22.0 - ratio * 18.0
        elif v <= ghi:
            span = max(ghi - glo, 1e-6)
            pos = 24.0 + ((v - glo) / span) * 52.0
            pos = max(25.5, min(74.5, pos))
        else:
            high_ceil = max(yhi * 1.25, ghi * 1.45, ghi + 1.0)
            ratio = min(1.0, max(0.0, (v - ghi) / max(high_ceil - ghi, 1e-6)))
            pos = 78.0 + ratio * 18.0

    return {
        "norm_left_pct": round(norm_left, 1),
        "norm_width_pct": round(norm_width, 1),
        "marker_pct": round(max(3.0, min(97.0, pos)), 1),
        "glo": glo,
        "ghi": ghi,
    }


def is_base_marker_name(name: str | None) -> bool:
    low = re.sub(r"\s+", " ", str(name or "").strip().lower())
    if not low:
        return False
    if low in BASE_MARKER_ALIASES:
        return True
    tokens = set(re.split(r"[^a-zа-яәғқңөұүһі0-9+-]+", low))
    return bool(tokens & {c.lower() for c in CODES})


def norms_text(g: str, lang: str = "ru") -> str:
    """Строка референсов для промптов разбора бланка с учётом языка (мкХБ/мл для kk)."""
    gk = normalize_gender(g)
    lk = normalize_lang(lang)
    none_lbl = "жоқ" if lk == "kk" else "нет"
    outside_lbl = "тыс" if lk == "kk" else "вне"
    out = []
    for c, meta in MARKERS.items():
        glo, ghi, ylo, yhi = meta["norms"][gk]
        yellow = []
        if ylo < glo:
            yellow.append(f"{fmt_val(ylo)}–{fmt_val(glo)}")
        if ghi < yhi:
            yellow.append(f"{fmt_val(ghi)}–{fmt_val(yhi)}")
        y_str = "/".join(yellow) if yellow else none_lbl
        unit_str = marker_unit(c, lk)
        out.append(
            f"{c}({unit_str}):норма {marker_range(c, gk)},погр.{y_str},{outside_lbl} {fmt_val(ylo)}–{fmt_val(yhi)}"
        )
    return "; ".join(out)


def status_text(vals: dict[str, float], g: str, lang: str = "ru") -> str:
    """Сводка текущих значений пользователя с локализованными единицами."""
    gk = normalize_gender(g)
    lk = normalize_lang(lang)
    norm_lbl = "қалыпты" if lk == "kk" else "норма"
    empty_lbl = "жоқ" if lk == "kk" else "нет"
    parts = []
    for c in CODES:
        if c in vals:
            v = vals[c]
            sc = marker_status_code(c, gk, v)
            parts.append(
                f"{c}={fmt_val(v)} {marker_unit(c, lk)} [{sc}] "
                f"({norm_lbl} {marker_range(c, gk)})"
            )
    return "; ".join(parts) or empty_lbl


def clean_numeric_token(raw_val: Any) -> float | None:
    """Очищает числовое значение от запятых и лабораторных пометок (*, **, H, L, ↑, ↓)."""
    if isinstance(raw_val, bool) or raw_val is None:
        return None
    if isinstance(raw_val, (int, float)):
        val = float(raw_val)
        return round(val, 4) if val >= 0 else None
    if isinstance(raw_val, str):
        cleaned = raw_val.strip()
        if not cleaned or cleaned.lower() in {"null", "none", "-", "—", "н/д", "жоқ", "нет"}:
            return None
        cleaned = re.sub(r"[*↑↓▲▼]+", " ", cleaned)
        cleaned = re.sub(r"(?i)\b(?:high|low|norm|h|l)\b", " ", cleaned)
        m = re.search(r"-?\d+(?:[.,]\d+)?", cleaned)
        if not m:
            return None
        val = float(m.group(0).replace(",", "."))
        return round(val, 4) if val >= 0 else None
    return None


def clean_values(raw: Any) -> dict[str, float]:
    out: dict[str, float] = {}
    if not isinstance(raw, dict):
        return out
    upper_map = {str(k).strip().upper(): v for k, v in raw.items()}
    for c in CODES:
        parsed = clean_numeric_token(upper_map.get(c))
        if parsed is not None:
            out[c] = parsed
    return out


def build_flag_focus_rules(vals: dict[str, float], gender: str, lang: str = "ru") -> list[dict[str, str]]:
    """Детерминированные правила «флаг анализа -> фокус привычек ИИ-Ассистента».

    ВАЖНО: Учитываются ТОЛЬКО маркеры с coach_role == 'lifestyle'.
    Маркеры clinical_only (АЛТ, АСТ, ТТГ, Т4, Т3, СРБ, лейкоциты, СОЭ, креатинин и др.)
    сюда не попадают — они идут исключительно в «Общую картину» для врача.
    """
    gk = normalize_gender(gender)
    lk = normalize_lang(lang)
    rules: list[dict[str, str]] = []

    def is_low(code: str) -> bool:
        return (
            code in vals
            and marker_coach_role(code) == "lifestyle"
            and marker_direction(code, gk, vals[code]) == "low"
        )

    def is_high(code: str) -> bool:
        return (
            code in vals
            and marker_coach_role(code) == "lifestyle"
            and marker_direction(code, gk, vals[code]) == "high"
        )

    if any(is_low(c) for c in ("FERRITIN", "IRON", "HGB", "VITB12", "FOLATE")):
        hit = [c for c in ("FERRITIN", "IRON", "HGB", "VITB12", "FOLATE") if is_low(c)]
        rules.append({
            "code": "iron_energy_focus",
            "severity": "attention",
            "panel": "energy_iron",
            "markers": ", ".join(hit),
            "title": (
                "Энергия және темір қорын қолдау"
                if lk == "kk"
                else "Фокус на запасах железа, B-витаминах и белке"
            ),
            "detail": (
                "Тамақтануда ет, құс еті, балық, жұмыртқа, қарақұмық пен көкөністі біріктіру; шай мен кофені негізгі тамақтан 60 минут бөлек ішу."
                if lk == "kk"
                else "ИИ-Ассистент отдаёт приоритет белковым блюдам, гречке, зелени и витамину C, а также напоминает не запивать еду крепким чаем или кофе."
            ),
            "suggested_order": (
                "Шай мен кофені негізгі тамақтан 60 минут бөлек ішу"
                if lk == "kk"
                else "Не запивать основные приёмы пищи крепким чаем или кофе (интервал 60 мин)"
            ),
        })

    if is_low("VITD"):
        rules.append({
            "code": "vitd_focus",
            "severity": "attention",
            "panel": "sleep_stress_thyroid",
            "markers": "VITD",
            "title": (
                "D дәрумені және күндізгі жарық"
                if lk == "kk"
                else "Фокус на витамине D и дневном свете"
            ),
            "detail": (
                "Рационға балық, жұмыртқа және сүт өнімдерін қосу, күндіз 15–20 минут таза ауада серуендеу (ББҚ дозасын дәрігер анықтайды)."
                if lk == "kk"
                else "В рационе акцент на рыбу и яйца плюс короткая прогулка в светлое время дня (дозировки добавок подбирает только врач)."
            ),
            "suggested_order": (
                "Күндізгі жарықта 15–20 минут серуендеу"
                if lk == "kk"
                else "Дневная прогулка при естественном свете 15–20 минут"
            ),
        })

    if is_low("MG") or is_high("CORT"):
        hit = [c for c in ("MG", "CORT") if is_low(c) or is_high(c)]
        rules.append({
            "code": "sleep_stress_recovery",
            "severity": "attention",
            "panel": "sleep_stress_thyroid",
            "markers": ", ".join(hit),
            "title": (
                "Кешкі тынығу және магний көздері"
                if lk == "kk"
                else "Спокойный вечерний режим и источники магния"
            ),
            "detail": (
                "Ұйқы алдында 30 минут экрансыз тынығу, ал ас мәзіріне қарақұмық, жаңғақ, дәндер мен көк шөп қосу."
                if lk == "kk"
                else "ИИ-Ассистент смещает акцент на снижение экранной нагрузки вечером, ранний отбой и цельные продукты (гречка, семечки, орехи, зелень)."
            ),
            "suggested_order": (
                "Ұйқыдан 30 минут бұрын экранды өшіру"
                if lk == "kk"
                else "Откладывать телефон и ноутбук за 30 минут до сна"
            ),
        })

    if is_high("GLU") or is_high("HBA1C") or is_high("INS"):
        hit = [c for c in ("GLU", "HBA1C", "INS") if is_high(c)]
        rules.append({
            "code": "sugar_restriction",
            "severity": "restriction",
            "panel": "metabolism_nutrition",
            "markers": ", ".join(hit),
            "title": (
                "Қосылған қантты шектеу"
                if lk == "kk"
                else "Ограничение быстрых сахаров и сладких напитков"
            ),
            "detail": (
                "ЖИ-Ассистент тәтті сусындарды, сироптарды және тәтті нан өнімдерін ұсыныстардан алып тастап, ақуыз бен көкөністі таңдайды."
                if lk == "kk"
                else "ИИ-Ассистент исключает сладкие напитки, сиропы и выпечку в перекусах, предлагая белковые и овощные сочетания."
            ),
            "suggested_order": (
                "Тәтті сусындар мен кешкі тәттілерді шектеу"
                if lk == "kk"
                else "Ограничить сладкие напитки и быстрые углеводы вечером"
            ),
        })

    if is_high("CHOL") or is_high("LDL") or is_high("TG") or is_low("HDL"):
        hit = [c for c in ("CHOL", "LDL", "TG") if is_high(c)] + (["HDL"] if is_low("HDL") else [])
        rules.append({
            "code": "lipid_balance",
            "severity": "restriction",
            "panel": "metabolism_nutrition",
            "markers": ", ".join(hit),
            "title": (
                "Липидтік тепе-теңдік және жасұнық"
                if lk == "kk"
                else "Баланс жиров и овощной клетчатки"
            ),
            "detail": (
                "Қуырылған тағам мен фастфудтың орнына бұқтырылған не пісірілген балық, құс еті және көкөністер ұсынылады."
                if lk == "kk"
                else "В рекомендациях ИИ-Ассистент заменяет жареное и фастфуд на запечённые или отварные блюда, рыбу, несолёные орехи и свежие овощи."
            ),
            "suggested_order": (
                "Фастфуд пен қуырылған тағамды шектеу"
                if lk == "kk"
                else "Исключить фастфуд и жарку во фритюре в пользу запекания"
            ),
        })

    if is_high("UA"):
        rules.append({
            "code": "uric_hydration",
            "severity": "restriction",
            "panel": "metabolism_nutrition",
            "markers": "UA",
            "title": (
                "Су режимі және пуриндік тепе-теңдік"
                if lk == "kk"
                else "Водный баланс и умеренность в рационе"
            ),
            "detail": (
                "Күні бойы жеткілікті таза су ішу, тәтті газдалған сусындар мен қою сорпаларды азайту."
                if lk == "kk"
                else "ИИ-Ассистент поддерживает регулярный питьевой режим чистой водой и ограничивает сладкую газировку и избыток мясных полуфабрикатов."
            ),
            "suggested_order": (
                "Тәтті газдалған сусындардан бас тартып, таза су ішу"
                if lk == "kk"
                else "Пить чистую воду в течение дня и исключить сладкую газировку"
            ),
        })

    if is_low("ZN") or is_low("K") or is_high("K") or is_low("NA") or is_high("NA") or is_high("CK"):
        hit = [
            c
            for c in ("ZN", "K", "NA", "CK")
            if is_low(c) or is_high(c)
        ]
        rules.append({
            "code": "recovery_hydration",
            "severity": "attention",
            "panel": "immunity_recovery",
            "markers": ", ".join(hit),
            "title": (
                "Берекелі қалпына келу және су-тұз теңгерімі"
                if lk == "kk"
                else "Щадящее восстановление и водно-минеральный баланс"
            ),
            "detail": (
                "Артық физикалық жүктемені азайту, жеткілікті су ішу және ас мәзірінде тұзды шектеп, қарапайым үй тағамын таңдау."
                if lk == "kk"
                else "При сдвиге электролитов, цинка или креатинкиназы ИИ-Ассистент предлагает мягкий режим без силовых перегрузок и еду без избытка соли."
            ),
            "suggested_order": (
                "Жаттығу жүктемесін жеңілдетіп, тұзды тағамды шектеу"
                if lk == "kk"
                else "Соблюдать щадящий режим нагрузок и умеренность соли"
            ),
        })

    return rules
