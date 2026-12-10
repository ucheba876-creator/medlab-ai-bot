"""Тихий фоновый NLP-разбор свободного текста чек-инов по 4 сферам дня (Спринт 4, Волна 2).

Архитектура:
1. Быстрый вызов Gemini Flash (строгий JSON, таймаут 3.5 сек) при наличии непустого текста и ключа.
2. Жёсткая валидация схемы кодом (никаких выдуманных тегов или галлюцинаций состава блюд).
3. Лёгкий детерминированный keyword-фолбэк при таймауте, сетевой ошибке или отсутствии ключа —
   сохранение любого чек-ина гарантированно возвращает 200 OK и никогда не падает в 500.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.config import settings

log = logging.getLogger("health_os.checkin_nlp")

ALLOWED_NUTRITION_FLAGS = ("protein", "veggies", "sweet", "fatty_fastfood", "late_meal")
ALLOWED_SLEEP_FLAGS = ("insomnia", "night_wakings", "late_bedtime")
ALLOWED_ACTIVITY_INTENSITIES = ("light", "moderate", "high")
ALLOWED_STRESS_CATEGORIES = (
    "study_work",
    "relationships",
    "sleep_deficit",
    "health",
    "finances",
    "overload",
    "other",
)

# Слишком общие фразы о еде, из которых нельзя честно угадать состав без уточнения
_VAGUE_NUTRITION_EXACT_RE = re.compile(
    r"^(?:поел[аи]?|покушал[аи]?|ел[аи]?|еда|обычн\w*\s*(?:еда)?|как\s+обычно|как\s+всегда|"
    r"нормально|норм|обычно|завтрак|обед|ужин|перекус|перекусил[аи]?|пообедал[аи]?|поужинал[аи]?|"
    r"позавтракал[аи]?|всякое|разное|ничего\s+особенного|чуть-чуть|немного|домашн\w*\s*еда|"
    r"столов\w*|кафе|ресторан|доставка|хз|не\s+помню)[.!?\s]*$",
    re.IGNORECASE,
)

# Детерминированные словари питания (включая локальные блюда РК и СНГ)
_PROTEIN_RE = re.compile(
    r"куриц\w*|курин\w*|индейк\w*|говядин\w*|мяс\w*|конин\w*|баранин\w*|казы|бешбармак\w*|"
    r"рыб\w*|лосос\w*|форел\w*|горбуш\w*|скумбри\w*|тунец|тунц\w*|котлет\w*|тефтел\w*|гуляш\w*|"
    r"яйц\w*|яичниц\w*|омлет\w*|глазунь\w*|пашот|шакшук\w*|творог\w*|творож\w*|сыр\w*|брынз\w*|"
    r"сулугун\w*|моцарелл\w*|кефир\w*|айран\w*|йогурт\w*|чечевиц\w*|нут\w*|хумус\w*|фасол\w*|"
    r"сорп\w*|шурпа|бульон\w*|плов\w*|мант\w*|лагман\w*|печен[ьи]\s+говяж|печ[её]нк\w*",
    re.IGNORECASE,
)
_VEGGIES_RE = re.compile(
    r"салат\w*|овощ\w*|огур\w*|помидор\w*|томат\w*|черри|ачичук|капуст\w*|брокколи|морков\w*|"
    r"перец|перц\w*|зелен\w*|шпинат\w*|руккол\w*|кабач\w*|баклажан\w*|свекл\w*|свёкл\w*|"
    r"тыкв\w*|борщ\w*|овощн\w+\s+суп|авокадо|яблок\w*|груш\w*|ягод\w*|апельсин\w*|мандарин\w*|фрукт\w*",
    re.IGNORECASE,
)
_SWEET_RE = re.compile(
    r"сладк\w*|шоколад\w*|конфет\w*|торт\w*|пирожн\w*|печень\w*|вафл\w*|булоч\w*|круассан\w*|"
    r"пончик\w*|морожен\w*|десерт\w*|батончик\w*|сникерс\w*|мармелад\w*|зефир\w*|пастил\w*|"
    r"сгущ[её]нк\w*|варень\w*|джем\w*|сироп\w*|кола|колы|колу|фант\w*|спрайт\w*|газировк\w*|"
    r"лимонад\w*|энергетик\w*|раф\b|бабл\s*ти|bubble\s*tea|чак-чак|баурсак\w*\s+со?\s+сгущ",
    re.IGNORECASE,
)
_FATTY_FASTFOOD_RE = re.compile(
    r"фастфуд\w*|бургер\w*|гамбургер\w*|чизбургер\w*|бигмак\w*|kfc|кфс|макдак\w*|баскет\w*|"
    r"наггетс\w*|картошк\w*\s+фри|\bфри\b|шаурм\w*|шаверм\w*|донер\w*|дёнер\w*|хот-?дог\w*|"
    r"пицц\w*|самс\w*|чебурек\w*|беляш\w*|пирожк\w*\s+жарен|баурсак\w*|чипс\w*|сухарик\w*|"
    r"колбас\w*|сосиск\w*|майонез\w*|жарен\w+\s+картош|доширак\w*|рам[её]н\w*\s+быстр|лапш\w+\s+быстр",
    re.IGNORECASE,
)
_LATE_MEAL_RE = re.compile(
    r"поздн\w+\s+ужин|поздно\s+(?:вечером|ночью|поел|поужинал)|ночью\s+(?:ел|поел|перекус)|"
    r"перед\s+сном|в\s+(?:23|00|01|02|час\s+ночи|два\s+ночи)|после\s+23|после\s+полуночи",
    re.IGNORECASE,
)
# Базовые узнаваемые продукты, которые не являются белком/овощами/сладким/фастфудом сами по себе (каши, гарниры, супы),
# но подтверждают, что пользователь написал реальное блюдо, а не абстракцию
_KNOWN_PLAIN_FOOD_RE = re.compile(
    r"гречк\w*|овсянк\w*|каш\w*|рис\w*|макарон\w*|паст\w*|спагетти|суп\w*|хлеб\w*|тост\w*|"
    r"лаваш\w*|картоф\w*|картош\w*|пюре|банан\w*|орех\w*|миндал\w*|чай|кофе|компот\w*",
    re.IGNORECASE,
)

# Словари сна
_INSOMNIA_RE = re.compile(
    r"не\s+мог\w*\s+уснуть|не\s+мог\w*\s+заснуть|долго\s+засыпа\w*|долго\s+не\s+спал\w*|"
    r"бессонниц\w*|ворочал\w*|крутил\w*|тревожн\w+\s+сон|плохо\s+засыпа\w*",
    re.IGNORECASE,
)
_NIGHT_WAKINGS_RE = re.compile(
    r"просыпал\w*|проснул\w*\s+ночью|прерывист\w+|вставал\w*\s+ночью|часто\s+просыпа\w*|"
    r"кошмар\w*|поверхностн\w+\s+сон|чутк\w+\s+сон|разбили?\s+сон",
    re.IGNORECASE,
)
_LATE_BEDTIME_RE = re.compile(
    r"поздно\s+л[её]г\w*|поздно\s+легли|уснул\w*\s+(?:в|после|около|под)\s*(?:[12345]|час|два|три|четыре|утр)|"
    r"до\s+[12345]\s*ночи|после\s+(?:полуночи|часу\s+ночи|2\s+ночи|3\s+ночи)|л[её]г\w*\s+в\s+[12345]",
    re.IGNORECASE,
)

# Словари интенсивности движения
_HIGH_INTENSITY_RE = re.compile(
    r"силов\w*|интенсив\w*|интервальн\w*|кроссфит\w*|crossfit|hiit|бег\w*|пробежк\w*|"
    r"бокс\w*|борьб\w*|футбол\w*|баскетбол\w*|волейбол\w*|теннис\w*|тяж[её]л\w+\s+трен|кардио\s+45|зал\s+1\s*ч",
    re.IGNORECASE,
)
_MODERATE_INTENSITY_RE = re.compile(
    r"трениров\w*|зал\b|фитнес\w*|плаван\w*|бассейн\w*|велосипед\w*|велотренаж\w*|пилатес\w*|"
    r"бодр\w+\s+ходьб|быстр\w+\s+шаг|офп\b|кардио",
    re.IGNORECASE,
)
_LIGHT_INTENSITY_RE = re.compile(
    r"прогулк\w*|прош[её]л\w*|пешком|разминк\w*|растяжк\w*|стретчинг|йог\w*|зарядк\w*|"
    r"суставн\w+|дыхательн\w+|спокойн\w+\s+шаг|л[её]гк\w+",
    re.IGNORECASE,
)

# Словари категорий стресса
_STRESS_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "study_work",
        re.compile(
            r"уч[её]б\w*|сесси\w*|экзамен\w*|зач[её]т\w*|защит\w*|диплом\w*|курсов\w*|пары\b|универ\w*|"
            r"работ\w*|проект\w*|начальник\w*|коллег\w*|клиент\w*|созвон\w*|отч[её]т\w*|задач\w*",
            re.IGNORECASE,
        ),
    ),
    (
        "overload",
        re.compile(
            r"дедлайн\w*|перегруз\w*|аврал\w*|много\s+дел|не\s+успева\w*|цейтнот\w*|выгоран\w*|завал\w*|сует\w*",
            re.IGNORECASE,
        ),
    ),
    (
        "sleep_deficit",
        re.compile(
            r"недосып\w*|мало\s+спал\w*|не\s+выспал\w*|бессонниц\w*|устал\w*\s+с\s+утра|сонливост\w*",
            re.IGNORECASE,
        ),
    ),
    (
        "relationships",
        re.compile(
            r"ссор\w*|конфликт\w*|отношени\w*|семь[яеию]|родител\w*|партн[её]р\w*|друз\w*|общение|одиночеств\w*|дом\w*\s+проблем",
            re.IGNORECASE,
        ),
    ),
    (
        "finances",
        re.compile(
            r"деньг\w*|финанс\w*|кредит\w*|долг\w*|оплат\w*|аренд\w*|зарплат\w*|расход\w*|бюджет\w*",
            re.IGNORECASE,
        ),
    ),
    (
        "health",
        re.compile(
            r"болит|бол[ьи]|голов\w*|простуд\w*|самочувств\w*|температур\w*|анализ\w*|врач\w*|болезн\w*|слабост\w*|пмс|цикл\w*",
            re.IGNORECASE,
        ),
    ),
]


def load_nlp_flags_dict(raw_json: str | None) -> dict[str, Any]:
    """Безопасно читает словарь nlp_flags_json из записи DailyCheckin."""
    if not raw_json:
        return {}
    try:
        parsed = json.loads(raw_json)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def merge_sphere_nlp_flags(raw_json: str | None, sphere: str, sphere_payload: dict[str, Any]) -> dict[str, Any]:
    """Обновляет флаги одной сферы внутри общего JSON-объекта чек-ина за день."""
    base = load_nlp_flags_dict(raw_json)
    base[sphere] = sphere_payload
    return base


def _extract_json_dict(raw_text: str) -> dict[str, Any] | None:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    i, j = cleaned.find("{"), cleaned.rfind("}")
    if i == -1 or j == -1 or j <= i:
        return None
    try:
        obj = json.loads(cleaned[i : j + 1])
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


async def _call_gemini_nlp_json(system_instruction: str, user_text: str) -> dict[str, Any] | None:
    """Короткий неблокирующий вызов Gemini Flash со строгим таймаутом 3.5 сек."""
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        return None

    model_candidates: list[str] = []
    for m in (settings.gemini_model, "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"):
        if m and m not in model_candidates:
            model_candidates.append(m)

    body = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": user_text[:500]}]}],
        "generationConfig": {
            "temperature": 0.0,
            "maxOutputTokens": 180,
            "responseMimeType": "application/json",
        },
    }

    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            for model_name in model_candidates[:2]:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                try:
                    resp = await client.post(url, params={"key": api_key}, json=body)
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
                    raw_out = "".join(str(p.get("text") or "") for p in parts)
                    parsed = _extract_json_dict(raw_out)
                    if parsed is not None:
                        return parsed
                except Exception as inner_exc:
                    log.debug("Gemini NLP model %s skipped: %s", model_name, inner_exc)
    except Exception as exc:
        log.debug("Gemini NLP fallback activated: %s", exc)
    return None


def fallback_nutrition_nlp(text: str) -> dict[str, Any]:
    """Детерминированный разбор свободного текста питания без выдумывания состава.
    Неопознанные названия блюд (вроде «сэт что там») спокойно игнорируются без флагов и без диалога уточнения.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return {"flags": [], "ignored_unrecognized": False, "needs_clarification": False}

    clauses = [c.strip() for c in re.split(r"[,;\n·]+", cleaned) if c.strip()]
    if not clauses:
        clauses = [cleaned]

    flags: list[str] = []
    unrecognized_count = 0

    for clause in clauses:
        if _VAGUE_NUTRITION_EXACT_RE.match(clause):
            unrecognized_count += 1
            continue

        clause_flags: list[str] = []
        if _PROTEIN_RE.search(clause):
            clause_flags.append("protein")
        if _VEGGIES_RE.search(clause):
            clause_flags.append("veggies")
        if _SWEET_RE.search(clause):
            clause_flags.append("sweet")
        if _FATTY_FASTFOOD_RE.search(clause):
            clause_flags.append("fatty_fastfood")
        if _LATE_MEAL_RE.search(clause):
            clause_flags.append("late_meal")

        known_plain = bool(_KNOWN_PLAIN_FOOD_RE.search(clause))
        if not clause_flags and not known_plain:
            # Неопознанное блюдо — просто игнорируем, не выдумывая флаги
            unrecognized_count += 1
            continue

        for fl in clause_flags:
            if fl not in flags:
                flags.append(fl)

    return {
        "flags": flags,
        "ignored_unrecognized": unrecognized_count > 0,
        "needs_clarification": False,
    }


async def analyze_nutrition_text(text: str) -> dict[str, Any]:
    """Возвращает строго {"flags": [...], "ignored_unrecognized": bool, "needs_clarification": False}."""
    cleaned = (text or "").strip()
    if not cleaned:
        return {"flags": [], "ignored_unrecognized": False, "needs_clarification": False}

    fb_res = fallback_nutrition_nlp(cleaned)
    if _VAGUE_NUTRITION_EXACT_RE.match(cleaned):
        return {"flags": [], "ignored_unrecognized": True, "needs_clarification": False}

    sys_prompt = (
        "Извлеки фактические флаги питания из текста пользователя. НИКОГДА не додумывай состав.\n"
        "Допустимые флаги в массиве flags (только из этого списка):\n"
        '- "protein": мясо, птица, рыба, яйца, творог, сыр, бобовые, плов/манты/бешбармак с мясом;\n'
        '- "veggies": овощи, салаты, зелень, фрукты, ягоды;\n'
        '- "sweet": сладости, выпечка, шоколад, десерты, сладкая газировка;\n'
        '- "fatty_fastfood": фастфуд, бургеры, шаурма, донер, самса, фри, пицца, чипсы, жареное во фритюре;\n'
        '- "late_meal": явно указана еда поздно вечером, ночью или перед сном.\n'
        "ЖЁСТКОЕ ПРАВИЛО ПО НЕОПОЗНАННЫМ БЛЮДАМ:\n"
        "- Если в тексте есть непонятное, выдуманное или брендовое название без ясного состава "
        "(например, «сэт что там», «комбо дня», «обычная еда», «фирменный сет»), СТРОГО ЗАПРЕЩЕНО "
        "выдумывать для него флаги или состав — просто игнорируй его и поставь ignored_unrecognized: true.\n"
        "- НЕ называй реальные понятные блюда (овсянка, плов, куриный суп, салат, творог, гречка и т.п.) неопознанными.\n"
        "- Если рядом с неизвестным названием есть реальное блюдо, верни флаги ТОЛЬКО для реального блюда.\n"
        'Формат ответа — строго JSON: {"flags": [], "ignored_unrecognized": false}'
    )

    llm_res = await _call_gemini_nlp_json(sys_prompt, cleaned)
    if isinstance(llm_res, dict):
        raw_flags = llm_res.get("flags")
        valid_flags: list[str] = []
        if isinstance(raw_flags, list):
            for item in raw_flags:
                s = str(item).strip()
                if s in ALLOWED_NUTRITION_FLAGS and s not in valid_flags:
                    valid_flags.append(s)
        ignored = bool(llm_res.get("ignored_unrecognized")) or (
            len(valid_flags) == 0 and fb_res["ignored_unrecognized"]
        )
        # Если детерминированный разбор не нашёл ни одного известного продукта, запрещаем LLM фантазировать флаги
        if not fb_res["flags"] and fb_res["ignored_unrecognized"] and not _KNOWN_PLAIN_FOOD_RE.search(cleaned):
            if ignored:
                valid_flags = []
        return {
            "flags": valid_flags,
            "ignored_unrecognized": ignored,
            "needs_clarification": False,
        }

    return fb_res


def fallback_sleep_nlp(text: str) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if not cleaned:
        return {"flags": []}

    flags: list[str] = []
    if _INSOMNIA_RE.search(cleaned):
        flags.append("insomnia")
    if _NIGHT_WAKINGS_RE.search(cleaned):
        flags.append("night_wakings")
    if _LATE_BEDTIME_RE.search(cleaned):
        flags.append("late_bedtime")
    return {"flags": flags}


async def analyze_sleep_text(text: str) -> dict[str, Any]:
    """Возвращает строго {"flags": ["insomnia"|"night_wakings"|"late_bedtime"]}."""
    cleaned = (text or "").strip()
    if not cleaned:
        return {"flags": []}

    sys_prompt = (
        "Извлеки флаги особенностей сна из заметки пользователя. Не додумывай.\n"
        "Допустимые значения в массиве flags:\n"
        '- "insomnia": долго не мог уснуть, бессонница, ворочался;\n'
        '- "night_wakings": просыпался ночью, прерывистый сон, кошмары;\n'
        '- "late_bedtime": лёг или уснул глубокой ночью / под утро.\n'
        "Если написано, что спал спокойно и без проблем — верни пустой список.\n"
        'Формат ответа — строго JSON: {"flags": []}'
    )
    llm_res = await _call_gemini_nlp_json(sys_prompt, cleaned)
    if isinstance(llm_res, dict) and isinstance(llm_res.get("flags"), list):
        valid_flags: list[str] = []
        for item in llm_res["flags"]:
            s = str(item).strip()
            if s in ALLOWED_SLEEP_FLAGS and s not in valid_flags:
                valid_flags.append(s)
        # Дополняем явными паттернами на случай пропуска очевидного ключевого слова
        for fb_flag in fallback_sleep_nlp(cleaned)["flags"]:
            if fb_flag not in valid_flags:
                valid_flags.append(fb_flag)
        return {"flags": valid_flags}

    return fallback_sleep_nlp(cleaned)


def fallback_activity_nlp(text: str, activity_level: str = "") -> dict[str, Any]:
    cleaned = (text or "").strip()
    if not cleaned:
        default_map = {
            "short_walk": "light",
            "active_day": "moderate",
            "workout": "high",
        }
        return {"intensity": default_map.get(activity_level)}

    if _HIGH_INTENSITY_RE.search(cleaned):
        return {"intensity": "high"}
    if _MODERATE_INTENSITY_RE.search(cleaned):
        return {"intensity": "moderate"}
    if _LIGHT_INTENSITY_RE.search(cleaned):
        return {"intensity": "light"}

    default_map = {
        "short_walk": "light",
        "active_day": "moderate",
        "workout": "moderate",
    }
    return {"intensity": default_map.get(activity_level)}


async def analyze_activity_text(
    text: str,
    activity_level: str = "",
    explicit_intensity: str | None = None,
) -> dict[str, Any]:
    """Возвращает строго {"intensity": "light"|"moderate"|"high"|null}.
    Если пользователь явно указал интенсивность тренировки, она имеет абсолютный приоритет.
    """
    exp = (explicit_intensity or "").strip().lower()
    if exp in ALLOWED_ACTIVITY_INTENSITIES:
        return {"intensity": exp}

    cleaned = (text or "").strip()
    if not cleaned:
        return fallback_activity_nlp("", activity_level)

    sys_prompt = (
        "Определи интенсивность физической нагрузки по короткому описанию пользователя.\n"
        'Допустимые значения поля intensity: "light" (прогулка, растяжка, лёгкая разминка), '
        '"moderate" (бодрая ходьба, бассейн, умеренная тренировка), '
        '"high" (интенсивная силовая, бег, кроссфит, игровой спорт) или null.\n'
        'Формат ответа — строго JSON: {"intensity": null}'
    )
    llm_res = await _call_gemini_nlp_json(sys_prompt, cleaned)
    if isinstance(llm_res, dict):
        raw_int = llm_res.get("intensity")
        if raw_int is None:
            return fallback_activity_nlp(cleaned, activity_level)
        s = str(raw_int).strip().lower()
        if s in ALLOWED_ACTIVITY_INTENSITIES:
            return {"intensity": s}

    return fallback_activity_nlp(cleaned, activity_level)


def fallback_stress_nlp(text: str) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if not cleaned:
        return {"categories": []}

    low = cleaned.lower()
    if low in {"спокойный день", "спокойно", "всё хорошо", "все хорошо", "нет", "ничего"}:
        return {"categories": []}

    cats: list[str] = []
    for cat_code, pattern in _STRESS_PATTERNS:
        if pattern.search(cleaned) and cat_code not in cats:
            cats.append(cat_code)

    if not cats:
        cats.append("other")
    return {"categories": cats}


async def analyze_stress_text(text: str) -> dict[str, Any]:
    """Возвращает строго {"categories": ["study_work"|"relationships"|"sleep_deficit"|"health"|"finances"|"overload"|"other"]}."""
    cleaned = (text or "").strip()
    if not cleaned:
        return {"categories": []}

    sys_prompt = (
        "Определи категории причин напряжения/стресса по заметке пользователя. Не додумывай лишних категорий.\n"
        "Допустимые категории в массиве categories:\n"
        '- "study_work": учёба, пары, экзамены, работа, задачи, проекты;\n'
        '- "relationships": отношения, ссоры, семья, общение;\n'
        '- "sleep_deficit": недосып, мало спал, бессонница;\n'
        '- "health": самочувствие, боли, болезнь, анализы;\n'
        '- "finances": деньги, расходы, кредиты, финансы;\n'
        '- "overload": перегрузка, дедлайны, аврал, нехватка времени;\n'
        '- "other": прочая конкретная причина вне списка выше.\n'
        "Если написано, что стресса нет («спокойный день») — верни пустой массив.\n"
        'Формат ответа — строго JSON: {"categories": []}'
    )
    llm_res = await _call_gemini_nlp_json(sys_prompt, cleaned)
    if isinstance(llm_res, dict) and isinstance(llm_res.get("categories"), list):
        valid_cats: list[str] = []
        for item in llm_res["categories"]:
            s = str(item).strip()
            if s in ALLOWED_STRESS_CATEGORIES and s not in valid_cats:
                valid_cats.append(s)
        if valid_cats:
            return {"categories": valid_cats}

    return fallback_stress_nlp(cleaned)
