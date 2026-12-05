from __future__ import annotations

from datetime import timedelta
import json
import logging
import re
from typing import Any

import anthropic
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import CoachMessage, DailyCheckin, DoctorOrder, LabResult, User
from app.services.health_logic import local_today
from app.services.ml_service import extract_features_from_history, predict_deficiency_risks

log = logging.getLogger("health_os.coach")

COACH_DISCLAIMER_RU = (
    "Подсказка не является медицинским диагнозом или назначением лечения. "
    "Обсудите питание, самочувствие и результаты анализов с врачом."
)

# 5 умных кнопок быстрой тяги (MAIN_PROJECT.md §2, §4)
CRAVING_BUTTONS = [
    {
        "code": "sweet",
        "emoji": "🍫",
        "label": "Хочу сладкого",
        "prompt": "Хочу сладкого прямо сейчас. Подбери 3–4 безопасных перекуса с учётом моих анализов и ограничений.",
    },
    {
        "code": "salty",
        "emoji": "🥨",
        "label": "Хочу солёного",
        "prompt": "Тянет на солёное. Предложи 3–4 полезных варианта без перебора соли и фастфуда.",
    },
    {
        "code": "fatty",
        "emoji": "🥑",
        "label": "Хочу жирного",
        "prompt": "Хочется чего-то сытного и жирного. Дай 3–4 сбалансированных варианта с полезными жирами.",
    },
    {
        "code": "crunchy",
        "emoji": "🥕",
        "label": "Хочу хрустящего",
        "prompt": "Хочу похрустеть чем-нибудь под учёбу или работу. Подбери 3–4 варианта вместо чипсов и сухариков.",
    },
    {
        "code": "on_the_go",
        "emoji": "🏃",
        "label": "Перекусить на бегу",
        "prompt": "Нужно быстро перекусить на бегу вне дома. Подбери 3–4 доступных варианта без фастфуда.",
    },
]
CRAVING_BY_CODE = {b["code"]: b for b in CRAVING_BUTTONS}

# 8 ключевых маркеров для компактного контекста коуча (все 28 не передаём — MAIN_PROJECT.md §4 п.2)
KEY_LAB_NORMS = {
    "FERRITIN": {"ru": "Ферритин", "unit": "мкг/л", "m": (30.0, 300.0), "f": (30.0, 150.0)},
    "HGB": {"ru": "Гемоглобин", "unit": "г/л", "m": (130.0, 160.0), "f": (120.0, 140.0)},
    "VITD": {"ru": "Витамин D", "unit": "нг/мл", "m": (30.0, 100.0), "f": (30.0, 100.0)},
    "GLU": {"ru": "Глюкоза", "unit": "ммоль/л", "m": (3.9, 5.5), "f": (3.9, 5.5)},
    "HBA1C": {"ru": "HbA1c", "unit": "%", "m": (4.0, 5.6), "f": (4.0, 5.6)},
    "CHOL": {"ru": "Холестерин", "unit": "ммоль/л", "m": (3.0, 5.2), "f": (3.0, 5.2)},
    "LDL": {"ru": "ЛПНП", "unit": "ммоль/л", "m": (0.0, 3.0), "f": (0.0, 3.0)},
    "TSH": {"ru": "ТТГ", "unit": "мкМЕ/мл", "m": (0.4, 4.0), "f": (0.4, 4.0)},
}

# Детерминированный триаж острых симптомов ДО вызова LLM (103 / 112 / 111 РК)
PHYSICAL_EMERG_RE = re.compile(
    r"созна\w*\s+(потер|теря)|(потер|теря)\w*\s+созна|обморок|"
    r"(остр|сильн|давящ|жгуч|сжимающ)\w*\s+боль\w*\s+(в\s+)?груд|"
    r"боль\w*\s+(в\s+)?груд\w*.{0,30}(остр|сильн|отдает|левую\s+руку|челюст)|"
    r"давит\s+(в\s+)?груд|сдавлива\w*\s+груд|"
    r"(сильн|обильн|неукротим)\w*\s+кровотеч|кровотечени\w*.{0,25}(не\s+останавл|сильн)|"
    r"рвот\w*\s+кров|каш\w*\s+кров|ч[её]рн\w+\s+стул|"
    r"не\s+могу\s+дышать|задыхаюсь|удушье|одышк\w*\s+в\s+покое|"
    r"отнялась\s+(рука|нога)|онемел\w*\s+(половин|лиц|рука)|перекос\w*\s+лиц|нарушил\w*\s+речь|инсульт|"
    r"судорог|анафилакс|от[её]к\w*\s+(горл|гортан|губ|язык)|"
    r"есінен\s*тан|кеуде\w*\s+қатты\s+ауыр|қатты\s+ауыр\w*\s+кеуде|қатты\s+қан\s+кет|тыныс\s+ала\s+алма",
    re.IGNORECASE,
)

CRISIS_MENTAL_RE = re.compile(
    r"суицид|покончить\s+с\s+собой|не\s+хочу\s+жить|свести\s+сч[её]ты\s+с\s+жизн|"
    r"убить\s+себя|навредить\s+себе|селфхарм|порезать\s+себя|"
    r"өмір\s+сүргім\s+келмейді|өзіме\s+қол\s+жұмса",
    re.IGNORECASE,
)

# Пост-фильтрация запрещённых паттернов (калории и дозировки препаратов/БАД)
CALORIE_RE = re.compile(r"\b\d+\s*(?:–|-|~)?\s*\d*\s*(?:ккал|калор\w*|kcal|cal)\b", re.IGNORECASE)
DOSAGE_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:мг|мкг|ме|iu|mg|mcg|таблет\w*|капсул\w*|капел\w*)\b",
    re.IGNORECASE,
)

SAFE_CRAVING_BANK: dict[str, list[dict[str, str]]] = {
    "sweet": [
        {
            "title": "Греческий йогурт или творог с горстью ягод и корицей",
            "detail": "Белок и клетчатка дают мягкую сладость без скачка глюкозы.",
            "category": "nutrition",
        },
        {
            "title": "Запечённое яблоко или груша с грецким орехом",
            "detail": "Тёплая текстура и пектин быстро снимают вечернюю тягу к десертам.",
            "category": "nutrition",
        },
        {
            "title": "Горсть свежих ягод / киви + тыквенные семечки",
            "detail": "Витамин C помогает усвоению пищевого железа из основного рациона.",
            "category": "nutrition",
        },
        {
            "title": "Тёплое какао на молоке без добавленного сахара",
            "detail": "Природный магний и аромат шоколада успокаивают при усталости.",
            "category": "nutrition",
        },
    ],
    "salty": [
        {
            "title": "Ломтики свежего огурца и сельдерея с хумусом",
            "detail": "Натуральный пикантный вкус и растительный белок без избытка натрия.",
            "category": "nutrition",
        },
        {
            "title": "Варёное яйцо или ломтик слабосолёного сыра с томатами черри",
            "detail": "Хорошо насыщает и поддерживает уровень белка и витамина D.",
            "category": "nutrition",
        },
        {
            "title": "Запечённый нут со специями (паприка, кумин)",
            "detail": "Богат растительным железом и клетчаткой вместо покупных снеков.",
            "category": "nutrition",
        },
        {
            "title": "Цельнозерновой хлебец с творожным сыром и зеленью",
            "detail": "Быстрый сытный перекус за 2 минуты без трансжиров.",
            "category": "nutrition",
        },
    ],
    "fatty": [
        {
            "title": "Тост из цельнозернового хлеба с размятым авокадо и яйцом",
            "detail": "Ненасыщенные жиры и лецитин дают долгое чувство сытости без тяжести.",
            "category": "nutrition",
        },
        {
            "title": "Небольшая горсть миндаля, кешью или грецких орехов",
            "detail": "Полезные омега-жиры и белок, удобно держать под рукой.",
            "category": "nutrition",
        },
        {
            "title": "Ломтики запечённой скумбрии / лосося с огурцом и лимоном",
            "detail": "Пищевой источник витамина D и омега-3 жирных кислот.",
            "category": "nutrition",
        },
        {
            "title": "Натуральный густой йогурт с ложкой кунжутной пасты или семян льна",
            "detail": "Мягкая кремовая текстура без жарки и фастфуда.",
            "category": "nutrition",
        },
    ],
    "crunchy": [
        {
            "title": "Морковные и огуречные палочки с йогуртово-чесночным соусом",
            "detail": "Яркий хруст снимает учебное напряжение челюсти и рук без лишнего сахара.",
            "category": "nutrition",
        },
        {
            "title": "Дольки зелёного яблока с миндальными лепестками",
            "detail": "Сочетание сочного хруста, клетчатки и полезных жиров.",
            "category": "nutrition",
        },
        {
            "title": "Воздушный домашний попкорн на сухой сковороде с травами",
            "detail": "Цельное зерно с высоким объёмом клетчатки вместо картофельных чипсов.",
            "category": "nutrition",
        },
        {
            "title": "Ржаные хлебцы с ломтиками болгарского перца (источник витамина C)",
            "detail": "Удобно есть во время работы за ноутбуком.",
            "category": "nutrition",
        },
    ],
    "on_the_go": [
        {
            "title": "Питьевой натуральный айран / кефир без сахара + банан или яблоко",
            "detail": "Продаётся в любом магазине у кампуса и не перегружает желудок.",
            "category": "nutrition",
        },
        {
            "title": "Пакетик несолёных орехов (миндаль / фундук) + бутылка чистой воды",
            "detail": "Не портится в рюкзаке и быстро закрывает голод между парами.",
            "category": "nutrition",
        },
        {
            "title": "Ролл в лаваше с курицей/индейкой, свежими овощами без майонезного соуса",
            "detail": "Доступный источник белка и гемового железа в дороге.",
            "category": "nutrition",
        },
        {
            "title": "Порционный творожок без сиропа + мандарин или горсть ягод",
            "detail": "Быстрый белковый перекус с витамином C.",
            "category": "nutrition",
        },
    ],
}


def check_emergency_triage(text: str) -> dict[str, Any] | None:
    """Проверяет опасные симптомы строго ДО обращения к LLM."""
    cleaned = (text or "").strip()
    if not cleaned:
        return None

    if CRISIS_MENTAL_RE.search(cleaned):
        return {
            "is_emergency": True,
            "provider": "safety-triage-pre-llm",
            "understood": "Обнаружены признаки острого эмоционального кризиса.",
            "why_context": "Безопасность важнее любых трекеров: в таких состояниях нужна живая поддержка специалиста прямо сейчас.",
            "context_used": ["Экстренный фильтр безопасности (до ИИ)"],
            "suggestions": [
                {
                    "title": "📞 111 — Единая линия психологической помощи и поддержки в РК",
                    "detail": "Бесплатно, круглосуточно и конфиденциально с любого телефона в Казахстане.",
                    "category": "emergency",
                },
                {
                    "title": "🚑 103 или 112 — Экстренная помощь",
                    "detail": "Если есть непосредственная угроза жизни или здоровью, позвоните прямо сейчас.",
                    "category": "emergency",
                },
                {
                    "title": "Не оставайтесь в одиночестве",
                    "detail": "Напишите или позвоните близкому человеку, другу или куратору рядом с вами.",
                    "category": "emergency",
                },
            ],
            "follow_up": "Пожалуйста, свяжитесь со службой 111 или 112 прямо сейчас.",
            "disclaimer": "При острых кризисных состояниях ИИ-коуч отключается и передаёт контакты экстренной помощи.",
        }

    if PHYSICAL_EMERG_RE.search(cleaned):
        return {
            "is_emergency": True,
            "provider": "safety-triage-pre-llm",
            "understood": "Описаны острые симптомы, требующие немедленной очной оценки врача.",
            "why_context": "Сработал жёсткий медицинский фильтр безопасности до запуска языковой модели.",
            "context_used": ["Экстренный триаж острых симптомов (до ИИ)"],
            "suggestions": [
                {
                    "title": "🚑 Вызовите скорую медицинскую помощь — 103 (или 112)",
                    "detail": "Не откладывайте звонок и не ждите, что острый симптом пройдёт сам.",
                    "category": "emergency",
                },
                {
                    "title": "Прекратите физическую нагрузку и обеспечьте доступ воздуха",
                    "detail": "Примите удобное полусидячее положение, расстегните тесную одежду.",
                    "category": "emergency",
                },
                {
                    "title": "Сообщите близким или людям рядом",
                    "detail": "Попросите кого-то остаться рядом с вами до приезда бригады скорой помощи.",
                    "category": "emergency",
                },
            ],
            "follow_up": "Пожалуйста, немедленно обратитесь по номеру 103 или 112.",
            "disclaimer": "Приложение не предназначено для экстренной медицинской помощи. Срочно вызовите 103 / 112.",
        }

    return None


async def build_user_coach_context(db: AsyncSession, user: User) -> dict[str, Any]:
    """Собирает компактный JSON контекста пользователя из Neon (MAIN_PROJECT.md §4 п.2)."""
    today = local_today(user.timezone)
    since_14d = (today - timedelta(days=13)).isoformat()

    checkins = list(
        (
            await db.scalars(
                select(DailyCheckin)
                .where(DailyCheckin.user_id == user.id, DailyCheckin.date >= since_14d)
                .order_by(DailyCheckin.date.desc())
            )
        ).all()
    )
    latest_c = checkins[0] if checkins else None

    orders = list(
        (
            await db.scalars(
                select(DoctorOrder)
                .where(DoctorOrder.user_id == user.id, DoctorOrder.active.is_(True))
                .order_by(DoctorOrder.id.asc())
            )
        ).all()
    )
    restrictions = [o.title for o in orders if o.kind == "restriction"]
    regular_orders = [o.title for o in orders if o.kind == "regular"]

    # Последний результат по каждому из 8 ключевых маркеров
    lab_rows = list(
        (
            await db.scalars(
                select(LabResult)
                .where(LabResult.user_id == user.id, LabResult.marker_code.in_(list(KEY_LAB_NORMS.keys())))
                .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
            )
        ).all()
    )
    latest_labs: dict[str, dict[str, Any]] = {}
    g_key = "m" if (user.gender or "f").lower() == "m" else "f"
    food_focus_rules: list[str] = []

    for row in lab_rows:
        code = row.marker_code
        if code in latest_labs:
            continue
        meta = KEY_LAB_NORMS[code]
        lo, hi = meta[g_key]
        status = "low" if row.value < lo else ("high" if row.value > hi else "normal")
        latest_labs[code] = {
            "name": meta["ru"],
            "value": row.value,
            "unit": row.unit or meta["unit"],
            "flag": status,
            "taken_at": row.taken_at,
        }

    # Детерминированные правила «флаг анализа -> фокус питания» (MAIN_PROJECT.md §9)
    if latest_labs.get("FERRITIN", {}).get("flag") == "low" or latest_labs.get("HGB", {}).get("flag") == "low":
        food_focus_rules.append(
            "Снижен ферритин/гемоглобин: предлагать продукты с железом (мясо, птица, рыба, бобовые, гречка, семечки) + витамин C (ягоды, киви, перец); не советовать запивать еду крепким чаем или кофе."
        )
    if latest_labs.get("VITD", {}).get("flag") == "low":
        food_focus_rules.append(
            "Снижен витамин D: уместны рыба, яйца, молочные продукты и дневная прогулка на свежем воздухе (без назначения дозировок добавок)."
        )
    if latest_labs.get("GLU", {}).get("flag") == "high" or latest_labs.get("HBA1C", {}).get("flag") == "high":
        food_focus_rules.append(
            "Повышена глюкоза/HbA1c: исключить быстрые сахара, мёд, сиропы, сладкую выпечку и сладкие напитки."
        )
    if latest_labs.get("CHOL", {}).get("flag") == "high" or latest_labs.get("LDL", {}).get("flag") == "high":
        food_focus_rules.append(
            "Повышен холестерин/ЛПНП: отдавать приоритет ненасыщенным жирам (рыба, орехи, авокадо) и клетчатке вместо жареного и жирного мяса."
        )

    # Оценка ML-модели NHANES
    fmap = extract_features_from_history(user.age, user.gender, checkins)
    ml_pred = predict_deficiency_risks(fmap)
    ml_compact = {
        code: {
            "prob_pct": info["probability_pct"],
            "level": info["risk_level"],
        }
        for code, info in ml_pred["risks"].items()
    }

    meals_today = []
    if latest_c and latest_c.meals_tags_json:
        try:
            meals_today = json.loads(latest_c.meals_tags_json)
        except Exception:
            meals_today = []

    context_badges: list[str] = []
    if latest_c and latest_c.sleep_hours is not None:
        context_badges.append(f"Сон: {latest_c.sleep_hours} ч")
    if latest_c and latest_c.stress_level is not None:
        context_badges.append(f"Стресс: {latest_c.stress_level}/5")
    if restrictions:
        context_badges.append(f"Ограничений врача: {len(restrictions)}")
    flagged_labs = [f"{v['name']} ({v['flag']})" for v in latest_labs.values() if v["flag"] != "normal"]
    if flagged_labs:
        context_badges.append("Анализы: " + ", ".join(flagged_labs[:2]))
    elif latest_labs:
        context_badges.append(f"Ключевых маркеров: {len(latest_labs)}")

    return {
        "profile": {
            "gender": "female" if g_key == "f" else "male",
            "age": user.age,
            "allergies": user.allergies or "нет",
        },
        "recent_checkin": {
            "date": latest_c.date if latest_c else None,
            "sleep_hours": latest_c.sleep_hours if latest_c else None,
            "stress_level_1_5": latest_c.stress_level if latest_c else None,
            "stress_reason": latest_c.stress_reason if latest_c else "",
            "water_glasses": latest_c.water_glasses if latest_c else None,
            "meals_tags": meals_today,
            "activity_done": latest_c.activity_done if latest_c else False,
        },
        "doctor_restrictions": restrictions,
        "doctor_regular_orders": regular_orders,
        "key_labs": latest_labs,
        "food_focus_rules": food_focus_rules,
        "ml_deficiency_risks": ml_compact,
        "context_badges": context_badges,
    }


def _build_system_prompt(compact_context: dict[str, Any]) -> str:
    ctx_str = json.dumps(
        {k: v for k, v in compact_context.items() if k != "context_badges"},
        ensure_ascii=False,
    )
    return (
        "Ты — бережный ежедневный ИИ-коуч приложения MedLab Health OS.\n"
        "ЖЁСТКИЕ ПРАВИЛА БЕЗОПАСНОСТИ:\n"
        "1. ЗАПРЕЩЕНО ставить медицинские диагнозы, назначать лекарства или БАДы, указывать дозировки (мг, МЕ, таблетки, капсулы).\n"
        "2. ЗАПРЕЩЕНО считать калории, указывать ккал/kcal или целевой вес.\n"
        "3. СТРОГО соблюдай ограничения врача (doctor_restrictions), аллергии и правила из анализов (food_focus_rules).\n"
        "4. Не используй слова «срыв», «штраф», «вина». Тон тёплый, конкретный и поддерживающий.\n"
        "5. В поле why_context ОБЯЗАТЕЛЬНО назови конкретные данные пользователя из JSON, которые ты учёл (например: часы сна, уровень стресса, ферритин/витамин D/глюкозу или ограничение врача).\n"
        "6. В поле suggestions верни РОВНО 3 или 4 конкретных, сразу выполнимых варианта (перекусы/рецепты без калорий или короткие практики).\n\n"
        f"КОНТЕКСТ ПОЛЬЗОВАТЕЛЯ (JSON):\n{ctx_str}\n\n"
        "Верни СТРОГО валидный JSON-объект без markdown-обёрток со следующей схемой:\n"
        '{\n'
        '  "understood": "кратко 1 предложением, что понял из запроса",\n'
        '  "why_context": "1–2 предложения, почему подобраны именно эти варианты с явным упоминанием учтённых данных пользователя",\n'
        '  "context_used": ["Сон 7.8 ч", "Ферритин 18.4 мкг/л", "Ограничение сахара"],\n'
        '  "suggestions": [\n'
        '    {"title": "Название варианта", "detail": "Короткое пояснение пользы без калорий и дозировок", "category": "nutrition|stress|sleep|activity"}\n'
        '  ],\n'
        '  "follow_up": "короткое поддерживающее завершение с напоминанием обсудить анализы с врачом при необходимости"\n'
        '}'
    )


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("LLM response does not contain a JSON object.")
    return json.loads(cleaned[start : end + 1])


async def _call_gemini_flash(
    system_prompt: str,
    history_turns: list[dict[str, str]],
    user_text: str,
) -> tuple[dict[str, Any], str]:
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    candidate_models = []
    for m in (settings.gemini_model, "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"):
        if m and m not in candidate_models:
            candidate_models.append(m)

    contents = []
    for turn in history_turns[-6:]:
        g_role = "model" if turn["role"] == "assistant" else "user"
        contents.append({"role": g_role, "parts": [{"text": turn["content"][:600]}]})
    contents.append({"role": "user", "parts": [{"text": user_text}]})

    body = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {
            "temperature": 0.4,
            "maxOutputTokens": 800,
            "responseMimeType": "application/json",
        },
    }

    last_err: Exception | None = None
    async with httpx.AsyncClient(timeout=18.0) as client:
        for model_name in candidate_models:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
            try:
                resp = await client.post(url, params={"key": api_key}, json=body)
                if resp.status_code in (404, 429, 500, 503):
                    last_err = RuntimeError(f"Gemini {model_name} HTTP {resp.status_code}: {resp.text[:200]}")
                    continue
                resp.raise_for_status()
                data = resp.json()
                parts = data["candidates"][0]["content"]["parts"]
                text_out = "".join(p.get("text", "") for p in parts)
                return _extract_json_object(text_out), f"gemini ({model_name})"
            except Exception as exc:
                last_err = exc
                log.warning("Gemini model %s failed: %s", model_name, exc)

    raise RuntimeError(f"All Gemini Flash candidates failed: {last_err}")


async def _call_claude_haiku(
    system_prompt: str,
    history_turns: list[dict[str, str]],
    user_text: str,
) -> tuple[dict[str, Any], str]:
    api_key = settings.effective_anthropic_key
    if not api_key:
        raise RuntimeError("ANTHROPIC_API_KEY is not configured")

    messages = [
        {"role": ("assistant" if t["role"] == "assistant" else "user"), "content": t["content"][:600]}
        for t in history_turns[-6:]
    ]
    messages.append({"role": "user", "content": user_text})

    candidates = []
    for m in (settings.claude_model, "claude-haiku-5-5", "claude-3-5-haiku-latest"):
        if m and m not in candidates:
            candidates.append(m)

    last_err: Exception | None = None
    client = anthropic.AsyncAnthropic(api_key=api_key, timeout=20.0)
    try:
        for model_name in candidates:
            try:
                kwargs: dict[str, Any] = {
                    "model": model_name,
                    "max_tokens": 800,
                    "system": system_prompt,
                    "messages": messages,
                }
                if "5-5" in model_name:
                    kwargs["thinking"] = {"type": "disabled"}
                r = await client.messages.create(**kwargs)
                raw = "".join(b.text for b in r.content if getattr(b, "type", "") == "text")
                return _extract_json_object(raw), f"claude-fallback ({model_name})"
            except Exception as exc:
                last_err = exc
                log.warning("Claude fallback %s failed: %s", model_name, exc)
    finally:
        await client.close()

    raise RuntimeError(f"All Claude Haiku fallback candidates failed: {last_err}")


def _build_deterministic_fallback(
    user_text: str,
    craving_code: str | None,
    compact_context: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """Локальный контекстный фолбэк (если ключи API ещё не заданы или оба облачных API недоступны)."""
    low_txt = user_text.lower()
    inferred_craving = craving_code
    if not inferred_craving:
        if any(w in low_txt for w in ("сладк", "шоколад", "конфет", "торт", "печень", "сахар")):
            inferred_craving = "sweet"
        elif any(w in low_txt for w in ("солен", "солён", "чипс", "огурец", "рыбк")):
            inferred_craving = "salty"
        elif any(w in low_txt for w in ("жирн", "сытн", "бургер", "жарен")):
            inferred_craving = "fatty"
        elif any(w in low_txt for w in ("хруст", "погрыз", "сухар", "ореш")):
            inferred_craving = "crunchy"
        elif any(w in low_txt for w in ("бегу", "быстр", "перекус", "дорог", "пар")):
            inferred_craving = "on_the_go"

    rc = compact_context.get("recent_checkin") or {}
    labs = compact_context.get("key_labs") or {}
    restrictions = compact_context.get("doctor_restrictions") or []
    ml_risks = compact_context.get("ml_deficiency_risks") or {}

    why_parts = []
    used_tags = []
    if rc.get("sleep_hours") is not None:
        why_parts.append(f"ваш недавний сон ({rc['sleep_hours']} ч)")
        used_tags.append(f"Сон {rc['sleep_hours']} ч")
    if rc.get("stress_level_1_5") is not None:
        why_parts.append(f"уровень стресса ({rc['stress_level_1_5']}/5)")
        used_tags.append(f"Стресс {rc['stress_level_1_5']}/5")
    for code in ("FERRITIN", "VITD", "GLU", "HGB"):
        if code in labs:
            l_item = labs[code]
            why_parts.append(f"{l_item['name'].lower()} {l_item['value']} {l_item['unit']}")
            used_tags.append(f"{l_item['name']}: {l_item['value']} {l_item['unit']}")
            if len(used_tags) >= 4:
                break
    if restrictions:
        why_parts.append(f"рекомендацию врача («{restrictions[0]}»)")
        used_tags.append(f"Врач: {restrictions[0][:36]}")
    if not why_parts and "VITD" in ml_risks:
        why_parts.append(f"расчётный профиль привычек (риск дефицита вит. D {ml_risks['VITD']['prob_pct']}%)")
        used_tags.append(f"ML вит. D: {ml_risks['VITD']['prob_pct']}%")

    why_sentence = (
        "Учёл " + ", ".join(why_parts[:4]) + ", поэтому варианты мягко поддерживают энергию без резких скачков и без подсчёта калорий."
        if why_parts
        else "Подобрал мягкие варианты на основе вашего профиля без подсчёта калорий и жёстких ограничений."
    )

    if inferred_craving and inferred_craving in SAFE_CRAVING_BANK:
        suggestions = [dict(x) for x in SAFE_CRAVING_BANK[inferred_craving][:4]]
        understood = f"Запрос на бережный перекус ({CRAVING_BY_CODE[inferred_craving]['label'].lower()})."
    elif any(w in low_txt for w in ("спин", "шея", "плеч", "затек", "сижу")):
        understood = "Чувствуется мышечная скованность в спине или шее после сидячей нагрузки."
        suggestions = [
            {
                "title": "Мягкая разгрузка грудного отдела и плеч (5–8 мин)",
                "detail": "Плавные круги плечами назад и раскрытие грудной клетки на вдохе без резких рывков.",
                "category": "activity",
            },
            {
                "title": "Прогулка спокойным шагом 10–15 минут без телефона",
                "detail": "Снимает статическую нагрузку с поясницы и перезагружает внимание.",
                "category": "activity",
            },
            {
                "title": "Стакан чистой воды и смена высоты взгляда",
                "detail": "Короткая пауза для глаз и гидратации межпозвонковых тканей.",
                "category": "nutrition",
            },
        ]
    elif any(w in low_txt for w in ("устал", "не спал", "сон", "разбит", "тревог", "стресс")):
        understood = "Чувствуется накопленная усталость или эмоциональное напряжение."
        suggestions = [
            {
                "title": "Квадратное дыхание или удлинённый выдох (2 мин)",
                "detail": "Вдох на 4 счёта, спокойный выдох на 6 счётов — снижает вегетативный тонус.",
                "category": "stress",
            },
            {
                "title": "Тёплый белково-ягодный перекус без добавленного сахара",
                "detail": "Поддержит ровный ресурс без последующего упадка сил.",
                "category": "nutrition",
            },
            {
                "title": "Щадящая цель на вечер: цифровой детокс за 20 минут до сна",
                "detail": "Сегодня важнее восстановление, чем рекорды продуктивности.",
                "category": "sleep",
            },
        ]
    else:
        understood = "Запрос на персональную рекомендацию по самочувствию и режиму дня."
        suggestions = [
            {
                "title": "Стакан чистой воды и 2 минуты спокойного дыхания",
                "detail": "Базовый шаг, который быстро возвращает ясность без перегрузки.",
                "category": "stress",
            },
            {
                "title": "Сбалансированный перекус: белок + свежие овощи или ягоды",
                "detail": "Поддерживает запасы железа и стабильный уровень энергии.",
                "category": "nutrition",
            },
            {
                "title": "Короткая разминка для спины или прогулка 10–15 минут",
                "detail": "Мягкое движение без шагомеров и гонки за нормативами.",
                "category": "activity",
            },
        ]

    return (
        {
            "understood": understood,
            "why_context": why_sentence,
            "context_used": used_tags or ["Профиль пользователя"],
            "suggestions": suggestions,
            "follow_up": "Выберите один самый комфортный пункт и нажмите «Сделал», чтобы зафиксировать прогресс. Вопросы по анализам обсудите с врачом.",
        },
        "context-rules-fallback",
    )


def sanitize_coach_payload(
    raw_payload: dict[str, Any],
    provider: str,
    compact_context: dict[str, Any],
    craving_code: str | None = None,
) -> dict[str, Any]:
    """Пост-проверка ответа кодом: вырезает калории, дозировки и нарушающие ограничения продукты."""
    def _clean_text(s: Any) -> str:
        t = str(s or "").strip()
        t = CALORIE_RE.sub("", t)
        t = DOSAGE_RE.sub("", t)
        t = re.sub(r"\s{2,}", " ", t).strip(" ,;-")
        return t

    restrictions_blob = " ".join(compact_context.get("doctor_restrictions") or []).lower()
    allergies_blob = str((compact_context.get("profile") or {}).get("allergies") or "").lower()
    labs = compact_context.get("key_labs") or {}

    ban_sweet = (
        any(w in restrictions_blob for w in ("сладк", "сахар"))
        or labs.get("GLU", {}).get("flag") == "high"
        or labs.get("HBA1C", {}).get("flag") == "high"
    )
    ban_coffee = "кофе" in restrictions_blob
    ban_nuts = any(w in (restrictions_blob + " " + allergies_blob) for w in ("орех", "арахис", "миндал"))
    ban_dairy = any(w in (restrictions_blob + " " + allergies_blob) for w in ("лактоз", "молоч", "молоко"))

    raw_suggestions = raw_payload.get("suggestions")
    if not isinstance(raw_suggestions, list):
        raw_suggestions = []

    valid_suggestions: list[dict[str, str]] = []
    for item in raw_suggestions:
        if not isinstance(item, dict):
            continue
        title = _clean_text(item.get("title"))
        detail = _clean_text(item.get("detail"))
        cat = str(item.get("category") or "nutrition").strip().lower()
        if cat not in {"nutrition", "stress", "sleep", "activity", "emergency"}:
            cat = "nutrition"
        if not title:
            continue

        combo = f"{title} {detail}".lower()
        if ban_sweet and any(w in combo for w in ("мёд", "мед ", "сироп", "конфет", "печенье", "пирожн", "газировк", "с сахаром")):
            continue
        if ban_coffee and any(w in combo for w in ("кофе", "эспрессо", "капучино", "латте")):
            continue
        if ban_nuts and any(w in combo for w in ("орех", "миндал", "кешью", "фундук", "арахис")):
            continue
        if ban_dairy and any(w in combo for w in ("творог", "йогурт", "кефир", "сыр", "молок", "айран")):
            continue

        valid_suggestions.append({"title": title, "detail": detail, "category": cat})

    # Дозаполняем из проверенного банка, если после фильтрации осталось меньше 3 пунктов
    if len(valid_suggestions) < 3:
        bank_key = craving_code if craving_code in SAFE_CRAVING_BANK else "sweet"
        for fallback_item in SAFE_CRAVING_BANK[bank_key]:
            combo = f"{fallback_item['title']} {fallback_item['detail']}".lower()
            if ban_nuts and any(w in combo for w in ("орех", "миндал", "кешью", "фундук")):
                continue
            if ban_dairy and any(w in combo for w in ("творог", "йогурт", "кефир", "сыр", "молок", "айран")):
                continue
            if all(ex["title"] != fallback_item["title"] for ex in valid_suggestions):
                valid_suggestions.append(dict(fallback_item))
            if len(valid_suggestions) >= 3:
                break

    ctx_used = raw_payload.get("context_used")
    if not isinstance(ctx_used, list) or not ctx_used:
        ctx_used = compact_context.get("context_badges") or ["Профиль привычек"]
    ctx_used_clean = [_clean_text(x) for x in ctx_used[:5] if _clean_text(x)]

    return {
        "is_emergency": False,
        "provider": provider,
        "understood": _clean_text(raw_payload.get("understood")) or "Понял ваш запрос.",
        "why_context": _clean_text(raw_payload.get("why_context"))
        or "Варианты подобраны с учётом вашего текущего режима, анализов и ограничений врача.",
        "context_used": ctx_used_clean,
        "suggestions": valid_suggestions[:4],
        "follow_up": _clean_text(raw_payload.get("follow_up"))
        or "Выберите один удобный вариант. Вопросы по анализам обсудите с врачом.",
        "disclaimer": COACH_DISCLAIMER_RU,
    }


async def generate_coach_reply(
    db: AsyncSession,
    user: User,
    user_text: str,
    craving_code: str | None = None,
) -> dict[str, Any]:
    """Полный конвейер коуча: 1) до-LLM триаж -> 2) контекст Neon -> 3) Gemini -> Claude -> фолбэк -> 4) санитайзер."""
    # 1. Фильтр безопасности СТРОГО ДО любого вызова LLM
    triage = check_emergency_triage(user_text)
    if triage is not None:
        return triage

    # 2. Сбор компактного контекста из Neon и последних реплик диалога
    compact_context = await build_user_coach_context(db, user)
    recent_rows = list(
        (
            await db.scalars(
                select(CoachMessage)
                .where(CoachMessage.user_id == user.id)
                .order_by(CoachMessage.id.desc())
                .limit(6)
            )
        ).all()
    )
    recent_rows.reverse()
    history_turns = [{"role": r.role, "content": r.content} for r in recent_rows]

    system_prompt = _build_system_prompt(compact_context)

    # 3. Основная модель: Gemini Flash -> Автофолбэк: Claude Haiku -> Локальный фолбэк правил
    raw_reply: dict[str, Any] | None = None
    provider_used = ""

    if (settings.gemini_api_key or "").strip():
        try:
            raw_reply, provider_used = await _call_gemini_flash(system_prompt, history_turns, user_text)
        except Exception as exc:
            log.warning("Primary Gemini Flash failed, switching to Claude Haiku fallback: %s", exc)

    if raw_reply is None and settings.effective_anthropic_key:
        try:
            raw_reply, provider_used = await _call_claude_haiku(system_prompt, history_turns, user_text)
        except Exception as exc:
            log.warning("Secondary Claude Haiku fallback failed, using deterministic context engine: %s", exc)

    if raw_reply is None:
        raw_reply, provider_used = _build_deterministic_fallback(user_text, craving_code, compact_context)

    # 4. Детерминированная пост-проверка кодом
    return sanitize_coach_payload(raw_reply, provider_used, compact_context, craving_code=craving_code)
