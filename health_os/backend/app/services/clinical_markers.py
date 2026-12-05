"""Изолированный клинический справочник 28 маркеров MedLab Health OS (MAIN_PROJECT.md §9).

Полностью детерминированный расчёт светофора, референсов, локализованных единиц (RU / ҚАЗ)
и правил «флаг анализа -> фокус привычек / ограничение» без модификации корневого clinical_data.py.
"""

from __future__ import annotations

import json
from pathlib import Path
import re
from typing import Any

MARKERS_JSON_PATH = Path(__file__).resolve().parent.parent / "data" / "markers.json"

with MARKERS_JSON_PATH.open("r", encoding="utf-8") as _f:
    _RAW_DATA = json.load(_f)

GROUPS: dict[str, dict[str, Any]] = _RAW_DATA["groups"]
MARKERS: dict[str, dict[str, Any]] = {
    code: {
        **meta,
        "norms": {
            "m": tuple(float(x) for x in meta["norms"]["m"]),
            "f": tuple(float(x) for x in meta["norms"]["f"]),
        },
    }
    for code, meta in _RAW_DATA["markers"].items()
}
CODES: list[str] = list(MARKERS.keys())

# Синонимы базовых маркеров, чтобы они никогда не дублировались в extra_markers
BASE_MARKER_ALIASES: set[str] = {
    "hgb", "hb", "гемоглобин",
    "rbc", "эритроциты", "эритроциттер",
    "mcv", "средний объем эритроцита", "средний объём эритроцита",
    "wbc", "лейкоциты", "лейкоциттер",
    "plt", "тромбоциты", "тромбоциттер",
    "esr", "соэ", "этж", "скорость оседания эритроцитов",
    "ferritin", "ферритин",
    "iron", "fe", "железо", "сывороточное железо", "сарысулық темір",
    "vitd", "vitamin d", "25-oh", "витамин d", "витамин д", "d дәрумені",
    "vitb12", "b12", "витамин b12", "витамин в12", "цианокобаламин", "b12 дәрумені",
    "folate", "b9", "фолиевая кислота", "фолат", "фолий қышқылы",
    "glu", "glucose", "глюкоза", "сахар крови",
    "hba1c", "гликированный гемоглобин", "гликирленген гемоглобин",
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
    "tsh", "ттг", "тиреотропный гормон",
    "ft4", "free t4", "свободный т4", "св. т4", "св т4", "бос т4",
}

UNIT_CONVERSION_PROMPT = (
    "Автоконвертация единиц перед записью в values (приводи строго к каноническим единицам): "
    "HGB -> г/л (если г/дл, умножь на 10); RBC -> ×10¹²/л; MCV -> фл; WBC -> ×10⁹/л; PLT -> ×10⁹/л; ESR -> мм/ч; "
    "FERRITIN -> мкг/л (нг/мл = мкг/л); IRON -> мкмоль/л (если мкг/дл, умножь на 0.179); "
    "VITD -> нг/мл (если нмоль/л, раздели на 2.5); VITB12 -> пг/мл (если пмоль/л, умножь на 1.355); FOLATE -> нг/мл (если нмоль/л, раздели на 2.266); "
    "GLU -> ммоль/л (если мг/дл, раздели на 18); HBA1C -> %; "
    "ALT/AST -> Ед/л; TBIL/DBIL -> мкмоль/л (если мг/дл, умножь на 17.1); "
    "CREAT -> мкмоль/л (если мг/дл, умножь на 88.4); UREA -> ммоль/л (если мг/дл, раздели на 6); TP/ALB -> г/л (если г/дл, умножь на 10); "
    "CHOL/LDL/HDL -> ммоль/л (если мг/дл, раздели на 38.67); TG -> ммоль/л (если мг/дл, раздели на 88.57); "
    "CRP -> мг/л (если мг/дл, умножь на 10); TSH -> мкМЕ/мл / мкХБ/мл (мМЕ/л = мкМЕ/мл = мкХБ/мл); FT4 -> пмоль/л (если нг/дл, умножь на 12.87)."
)

KNOW_RU = (
    "Профильные врачи:\n"
    "- HGB, RBC, MCV, FERRITIN, IRON, VITB12, FOLATE — гематолог или терапевт (женщинам при обильных менструациях — дополнительно гинеколог; высокий ферритин — гастроэнтеролог/гепатолог).\n"
    "- WBC, ESR, CRP — терапевт (при стойких сдвигах лейкоцитов — гематолог, при аллергии/эозинофилии — аллерголог-иммунолог, при суставных болях — ревматолог).\n"
    "- PLT — гематолог (при спонтанных синяках или кровоточивости — срочно к врачу).\n"
    "- GLU, HBA1C, VITD, TSH, FT4 — эндокринолог или терапевт.\n"
    "- ALT, AST, TBIL, DBIL — гастроэнтеролог или гепатолог (изолированный высокий AST + боль/сдавление в груди — кардиолог).\n"
    "- CREAT, UREA — нефролог или терапевт; TP, ALB — терапевт, гастроэнтеролог или нефролог.\n"
    "- CHOL, LDL, HDL, TG — терапевт или кардиолог.\n\n"
    "Клинические взаимосвязи и физиология (объясняй живым, понятным человеческим языком):\n"
    "1) Низкие HGB + FERRITIN / IRON + низкий MCV (микроцитоз) — классическая картина истощения запасов железа и железодефицитной анемии (частые причины в 18–25 лет: несбалансированное питание, дефицит белка/мяса, донорство, у женщин — обильные менструации). Важно: ферритин — это «склад» железа, он падает раньше гемоглобина; препараты железа и дозу подбирает врач.\n"
    "2) Низкие HGB / RBC + высокий MCV (макроцитоз) + низкие VITB12 или FOLATE — дефицит B12 или фолиевой кислоты, необходимый для деления клеток крови и работы нервной системы.\n"
    "3) Высокие ALT + AST + TBIL — нагрузка или повреждение клеток печени / желчевыводящих путей (лекарства, БАД, спортивные добавки, алкоголь, жировой гепатоз, вирусные гепатиты; изолированный непрямой билирубин у молодых часто бывает при синдроме Жильбера). Желтуха, потемнение мочи или острая боль справа — повод обратиться срочно.\n"
    "4) Высокие WBC + ESR + CRP — активная воспалительная реакция (инфекция, аутоиммунный процесс; СРБ реагирует быстрее всего — за 6–12 часов, СОЭ меняется медленнее).\n"
    "5) Повышенные GLU + HBA1C — нарушение углеводного обмена (HbA1c отражает средний сахар за последние 2–3 месяца; требует консультации эндокринолога и оценки образа жизни).\n"
    "6) Высокий TSH + низкий FT4 — гипотиреоз (снижение функции щитовидной железы: часто даёт сонливость, зябкость, отёчность, колебания веса); низкий TSH + высокий FT4 — гипертиреоз (учащённый пульс, тревожность, потливость).\n"
    "7) Высокие CHOL + LDL + TG (особенно при низком HDL) — атерогенный сдвиг липидов (риск для сосудов в перспективе; важно уточнить, сдавался ли анализ строго натощак).\n"
    "8) Повышенные CREAT + UREA — оценка фильтрационной работы почек (у молодых спортсменов креатинин может быть слегка выше из-за большой мышечной массы или приёма креатина/высокобелковой диеты, но требует проверки СКФ у врача).\n"
    "9) Низкие TP + ALB — снижение белкового резерва (недостаток белка в рационе, нарушение всасывания в ЖКТ или потери белка).\n\n"
    "Разрешённые источники (ЗАПРЕЩЕНО придумывать глубокие URL, номера страниц, несуществующие приказы и указывать государственные веб-ссылки РК):\n"
    "- Клинические протоколы диагностики и лечения МЗ РК (указывай только текстом, без веб-ссылки)\n"
    "- Справочник лабораторных тестов NIH MedlinePlus: medlineplus.gov/lab-tests\n"
    "- Руководства Всемирной организации здравоохранения (WHO): who.int\n"
    "- Клиническая лабораторная диагностика: Tietz Fundamentals of Clinical Chemistry / Henry's Clinical Diagnosis\n"
    "- Профильные руководства: Endocrine Society (витамин D, щитовидная железа), ACG (печёночные пробы АЛТ/АСТ), ESC/EAS (липидный профиль)."
)

# Для казахской локализации используем ББҚ вместо русскоязычного БАДы, чтобы модель не калькировала «БАДтар»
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
    return "🟢" if sc == "green" else ("🟡" if sc == "yellow" else "🔴")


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


def group_title(group_code: str, lang: str = "ru") -> str:
    lk = normalize_lang(lang)
    meta = GROUPS.get(group_code) or {"ru": group_code, "kk": group_code}
    return meta.get(lk) or meta["ru"]


def get_retest_weeks(code: str) -> int:
    return int(MARKERS.get(code, {}).get("retest_weeks", 4))


def is_base_marker_name(name: str | None) -> bool:
    low = re.sub(r"\s+", " ", str(name or "").strip().lower())
    if not low:
        return False
    if low in BASE_MARKER_ALIASES:
        return True
    tokens = set(re.split(r"[^a-zа-яәғқңөұүһі0-9-]+", low))
    return bool(tokens & {c.lower() for c in CODES})


def norms_text(g: str, lang: str = "ru") -> str:
    """Строка референсов для промптов LLM с учётом языка (исправляет мкМЕ/мл -> мкХБ/мл для kk)."""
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
            f"{c}({unit_str}):🟢{marker_range(c, gk)},🟡{y_str},🔴{outside_lbl} {fmt_val(ylo)}–{fmt_val(yhi)}"
        )
    return "; ".join(out)


def status_text(vals: dict[str, float], g: str, lang: str = "ru") -> str:
    """Сводка текущих значений пользователя для промпта с локализованными единицами (мкХБ/мл при kk)."""
    gk = normalize_gender(g)
    lk = normalize_lang(lang)
    norm_lbl = "қалыпты" if lk == "kk" else "норма"
    empty_lbl = "жоқ" if lk == "kk" else "нет"
    parts = []
    for c in CODES:
        if c in vals:
            v = vals[c]
            parts.append(
                f"{c}={fmt_val(v)} {marker_unit(c, lk)} {marker_status(c, gk, v)} "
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
        # Убираем звёздочки, стрелки и флаги отклонений H / L / High / Low рядом с цифрами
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
    # Поддерживаем регистронезависимые ключи из ответа LLM или ручной формы
    upper_map = {str(k).strip().upper(): v for k, v in raw.items()}
    for c in CODES:
        parsed = clean_numeric_token(upper_map.get(c))
        if parsed is not None:
            out[c] = parsed
    return out


def build_flag_focus_rules(vals: dict[str, float], gender: str, lang: str = "ru") -> list[dict[str, str]]:
    """Детерминированные правила «флаг анализа -> фокус привычек / ограничение» (MAIN_PROJECT.md §9)."""
    gk = normalize_gender(gender)
    lk = normalize_lang(lang)
    rules: list[dict[str, str]] = []

    def is_low(code: str) -> bool:
        return code in vals and marker_direction(code, gk, vals[code]) == "low"

    def is_high(code: str) -> bool:
        return code in vals and marker_direction(code, gk, vals[code]) == "high"

    if is_low("FERRITIN") or is_low("HGB") or is_low("IRON"):
        rules.append({
            "code": "iron_focus",
            "severity": "attention",
            "markers": ", ".join([c for c in ("FERRITIN", "HGB", "IRON") if is_low(c)]),
            "title": (
                "Темір қорын қолдау (коуч фокусы)"
                if lk == "kk"
                else "Фокус на запасах железа и белке"
            ),
            "detail": (
                "Тамақтануда ет, балық, бұршақ дақылдары мен С дәруменін (жидектер, киви, болгар бұрышы) біріктіру; шай мен кофені тамақтан 1 сағат бөлек ішу."
                if lk == "kk"
                else "Коуч предлагает продукты с гемовым/растительным железом + витамин C и напоминает не запивать еду крепким чаем или кофе."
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
            "markers": "VITD",
            "title": (
                "D дәрумені және күндізгі серуен"
                if lk == "kk"
                else "Фокус на витамине D и дневном свете"
            ),
            "detail": (
                "Рационға майлы балық пен жұмыртқа қосу, күндізгі уақытта 15–20 минут таза ауада серуендеу (ББҚ дозасын тек дәрігер тағайындайды)."
                if lk == "kk"
                else "В рационе приоритет рыбе и яйцам + короткие дневные прогулки (подбор профилактической дозы обсудите с врачом)."
            ),
            "suggested_order": (
                "Күндізгі жарықта 15 минут серуендеу"
                if lk == "kk"
                else "Дневная прогулка на свежем воздухе 15–20 минут"
            ),
        })

    if is_high("GLU") or is_high("HBA1C"):
        rules.append({
            "code": "sugar_restriction",
            "severity": "restriction",
            "markers": ", ".join([c for c in ("GLU", "HBA1C") if is_high(c)]),
            "title": (
                "Қосылған қантты шектеу"
                if lk == "kk"
                else "Ограничение быстрых сахаров"
            ),
            "detail": (
                "Коуч тәтті сусындарды, сироптарды және ақ ұннан пісірілген тағамдарды ұсыныстардан алып тастайды."
                if lk == "kk"
                else "Коуч исключает сладкие напитки, сиропы и выпечку в кнопках тяги, предлагая белково-ягодные альтернативы."
            ),
            "suggested_order": (
                "Тәтті газдалған сусындар мен кешкі десерттерді шектеу"
                if lk == "kk"
                else "Ограничить сладкие напитки и быстрые сахара вечером"
            ),
        })

    if is_high("CHOL") or is_high("LDL") or is_high("TG"):
        rules.append({
            "code": "lipid_balance",
            "severity": "restriction",
            "markers": ", ".join([c for c in ("CHOL", "LDL", "TG") if is_high(c)]),
            "title": (
                "Липидтік тепе-теңдік (пайдалы майлар)"
                if lk == "kk"
                else "Баланс жиров и клетчатки"
            ),
            "detail": (
                "Қуырылған тағам мен фастфудтың орнына балық, жаңғақ, авокадо және көкөніс жасұнығына басымдық беру."
                if lk == "kk"
                else "В перекусах коуч заменяет жареное и насыщенные жиры на рыбу, орехи, авокадо и клетчатку."
            ),
            "suggested_order": (
                "Фастфуд пен қуырылған майлы тағамды шектеу"
                if lk == "kk"
                else "Исключить фастфуд и жареные закуски в пользу запечённых блюд"
            ),
        })

    if is_high("ALT") or is_high("AST") or is_high("TBIL"):
        rules.append({
            "code": "liver_care",
            "severity": "restriction",
            "markers": ", ".join([c for c in ("ALT", "AST", "TBIL") if is_high(c)]),
            "title": (
                "Бауырға жүктемені азайту"
                if lk == "kk"
                else "Щадящий режим для печени"
            ),
            "detail": (
                "Дәрігермен кеңеспей жаңа ББҚ/спорттық қоспалар қабылдамау, ауыр майлы тағам мен энергетиктерден бас тарту."
                if lk == "kk"
                else "Избегать энергетиков, жирной пищи и приёма любых несогласованных БАД / спортивных добавок до консультации врача."
            ),
            "suggested_order": (
                "Энергетиктер мен ауыр қуырылған тағамды тоқтату"
                if lk == "kk"
                else "Исключить энергетики и тяжёлую жареную пищу"
            ),
        })

    if is_high("TSH") or is_low("TSH") or is_low("FT4") or is_high("FT4"):
        rules.append({
            "code": "thyroid_sleep_care",
            "severity": "attention",
            "markers": ", ".join([c for c in ("TSH", "FT4") if is_high(c) or is_low(c)]),
            "title": (
                "Ұйқы режимі және эндокринолог бақылауы"
                if lk == "kk"
                else "Бережный режим сна и консультация эндокринолога"
            ),
            "detail": (
                "ТТГ / бос Т4 ауытқуы кезінде тұрақты ұйқы режимін сақтау және йодты ББҚ-ны өз бетінше ішпеу маңызды."
                if lk == "kk"
                else "При сдвиге ТТГ / св. Т4 важен стабильный график сна и отказ от самостоятельного приёма препаратов йода до осмотра эндокринолога."
            ),
            "suggested_order": (
                "Тұрақты уақытта ұйықтау (23:30-ға дейін)"
                if lk == "kk"
                else "Стабильный отход ко сну до 23:30"
            ),
        })

    return rules
