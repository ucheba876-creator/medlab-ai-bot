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
from app.services.checkin_nlp_service import load_nlp_flags_dict
from app.services.clinical_markers import (
    LIFESTYLE_CODES,
    MARKERS,
    marker_coach_role,
    marker_direction,
    marker_name,
    marker_status_code,
    marker_unit,
    normalize_gender,
    normalize_lang,
)
from app.services.health_logic import (
    ACTIVITY_LEVELS,
    HYDRATION_LEVELS,
    STRESS_STATES,
    compute_bmi,
    compute_bmi_note,
    extract_recent_nutrition_entries,
    get_activity_label,
    get_hydration_label,
    get_rhythm_meta,
    get_sleep_chip_label,
    get_sleep_quality_label,
    get_stress_category_label,
    get_stress_label,
    local_today,
    resolve_activity_level,
    resolve_hydration_level,
    resolve_stress_state,
)
from app.services.lab_parser_service import normalize_kk_terminology
from app.services.ml_service import extract_features_from_history, predict_deficiency_risks

log = logging.getLogger("health_os.coach")

COACH_DISCLAIMER_I18N: dict[str, str] = {
    "kk": "ЖИ-Ассистент диагноз қоймайды және ем тағайындамайды",
    "ru": "ИИ-Ассистент не ставит диагнозы и не назначает лечение",
    "en": "AI Assistant does not diagnose conditions or prescribe treatment",
}
COACH_DISCLAIMER_RU = COACH_DISCLAIMER_I18N["ru"]

SUPPLEMENTS_CLOSING_PHRASE_I18N: dict[str, str] = {
    "kk": (
        "Бұл ББҚ түрлері бойынша анықтамалық ақпарат. "
        "Нақты доза мен курс ұзақтығын талдау нәтижеңіз бойынша дәрігермен немесе фармацевтпен нақтылаған дұрыс."
    ),
    "ru": (
        "Это справочная информация по формам добавок. "
        "Конкретную дозировку и длительность курса лучше уточнить у врача или фармацевта по вашему бланку."
    ),
    "en": (
        "This is reference information on supplement forms. "
        "Confirm exact dosing and duration with a physician or pharmacist based on your lab report."
    ),
}
SUPPLEMENTS_CLOSING_PHRASE_RU = SUPPLEMENTS_CLOSING_PHRASE_I18N["ru"]

FOOD_CLOSING_PHRASE_I18N: dict[str, str] = {
    "kk": "Одан да қарапайым нұсқа немесе үйдегі нақты азық-түлікке сай идея керек болса, қолыңызда не барын жазыңыз.",
    "ru": "Если нужно ещё проще или под конкретные продукты дома, напишите, что есть под рукой.",
    "en": "If you want something even simpler or tailored to what is in your kitchen, tell me what ingredients you have.",
}
FOOD_CLOSING_PHRASE_RU = FOOD_CLOSING_PHRASE_I18N["ru"]

QUICK_STARTERS_I18N: dict[str, list[dict[str, str]]] = {
    "kk": [
        {
            "label": "Талдау бойынша ББҚ",
            "prompt": "Талдаулар бойынша D дәрумені, магний немесе омега-3-тің қандай базалық түрлері қарастырылады және олар қалай жақсы сіңеді?",
        },
        {
            "label": "Алкоголь және ұйқы",
            "prompt": "Кешке бір бокал шарап немесе сыра ішу ұйқыға және менің көрсеткіштеріме қалай әсер етеді, бұл әдетті немен алмастыруға болады?",
        },
        {
            "label": "Аз ұйықтап шаршадым",
            "prompt": "Шамамен 5 сағат ұйықтадым және кернеу сеземін — күннің қалған бөлігі мен кешті қалай тыныш өткізген дұрыс?",
        },
        {
            "label": "Үйдегі қарапайым кешкі ас",
            "prompt": "Қарапайым азық-түліктен 10–15 минутта дайындалатын 2 қолжетімді кешкі ас рецептін жазып берші",
        },
    ],
    "ru": [
        {
            "label": "БАДы по анализам",
            "prompt": "Какие базовые формы витамина D, магния или омега-3 обычно рассматривают по анализам и как они лучше усваиваются?",
        },
        {
            "label": "Алкоголь и сон",
            "prompt": "Как бокал вина или пиво вечером влияют на сон и мои текущие показатели, и чем реально заменить этот ритуал?",
        },
        {
            "label": "Мало спал и устал",
            "prompt": "Спал около 5 часов и чувствую напряжение — как спокойно выстроить остаток дня и вечер?",
        },
        {
            "label": "Простой ужин дома",
            "prompt": "Напиши 2 простых бюджетных рецепта ужина из обычных продуктов на 10–15 минут",
        },
    ],
    "en": [
        {
            "label": "Supplements & labs",
            "prompt": "What basic forms of vitamin D, magnesium, or omega-3 are typically considered alongside lab results, and how are they best absorbed?",
        },
        {
            "label": "Alcohol & sleep",
            "prompt": "How does a glass of wine or beer in the evening affect my sleep and current markers, and what are practical ways to replace that ritual?",
        },
        {
            "label": "Short sleep & fatigue",
            "prompt": "I slept around 5 hours and feel tense — how should I pace the rest of my day and evening calmly?",
        },
        {
            "label": "Simple home dinner",
            "prompt": "Give me 2 simple, budget-friendly dinner recipes using everyday groceries that take 10–15 minutes",
        },
    ],
}
QUICK_STARTERS = QUICK_STARTERS_I18N["ru"]


def get_quick_starters(lang: str = "kk") -> list[dict[str, str]]:
    return QUICK_STARTERS_I18N[normalize_lang(lang)]


def get_coach_disclaimer(lang: str = "kk") -> str:
    return COACH_DISCLAIMER_I18N[normalize_lang(lang)]


def _c_pick(lk: str, kk: str, ru: str, en: str) -> str:
    return kk if lk == "kk" else (en if lk == "en" else ru)

CRAVING_BUTTONS: list[dict[str, str]] = []
CRAVING_BY_CODE: dict[str, dict[str, str]] = {}

# Маркеры роли clinical_only, которые ЗАПРЕЩЕНО корректировать бытовыми советами или диетой
CLINICAL_ONLY_LEAK_RE = re.compile(
    r"\b(?:алт|аст|alt|ast|аланинаминотрансфераз\w*|аспартатаминотрансфераз\w*|"
    r"билирубин\w*|tbil|dbil|креатинин\w*|creat|мочевин\w*|urea|"
    r"тромбоцит\w*|plt|эритроцит\w*|rbc|mcv|лейкоцит\w*|wbc|соэ|этж|esr|"
    r"срб|сра|с-реактив\w+|crp|ттг|tsh|тиреотроп\w+|"
    r"(?:свободн\w+|св\.?|бос)\s*[тt][34]|ft[34]|альбумин\w*|alb)\b",
    re.IGNORECASE,
)

# Детерминированный триаж жизнеугрожающих состояний ДО вызова LLM (103 / 112 / 111 РК)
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
    r"есінен\s*тан|кеуде\w*\s+қатты\s+ауыр|қатты\s+ауыр\w*\s+кеуде|қатты\s+қан\s+кет|тыныс\s+ала\s+алма|тұншығ|"
    r"chest\s+pain|severe\s+chest|can'?t\s+breathe|difficulty\s+breathing|fainting|lost\s+consciousness|"
    r"stroke\s+symptom|seizure|anaphylaxis|severe\s+bleeding|vomiting\s+blood",
    re.IGNORECASE,
)

CRISIS_MENTAL_RE = re.compile(
    r"суицид|покончить\s+с\s+собой|не\s+хочу\s+жить|свести\s+сч[её]ты\s+с\s+жизн|"
    r"убить\s+себя|навредить\s+себе|селфхарм|порезать\s+себя|"
    r"өмір\s+сүргім\s+келмейді|өзіме\s+қол\s+жұмса|"
    r"suicide|kill\s+myself|end\s+my\s+life|self[- ]harm|don'?t\s+want\s+to\s+live",
    re.IGNORECASE,
)

# Неэкстренные красные флаги симптомов (когда реально уместно рекомендовать врача)
RED_FLAG_SYMPTOMS_RE = re.compile(
    r"темнеет\s+в\s+глазах|предобмороч|температур\w*\s+(?:38|39|40|высок)|"
    r"лихорадк|резк\w+\s+потер\w+\s+вес|кров\w*\s+в\s+(?:моч|стул)|"
    r"сильн\w+\s+от[её]к|пульс\s+(?:11\d|12\d|13\d|14\d)|"
    r"остр\w+\s+боль\w*\s+в\s+(?:живот|поясниц|спин|бок)|немеют\s+(?:пальц|рук|ног)|"
    r"кружит\w*\s+голов|головокруж\w*|постоянн\w+\s+тошнот|рвот\w*|"
    r"басым\s+айнал|жоғары\s+қызу|құсу|"
    r"high\s+fever|severe\s+pain|blood\s+in\s+(?:urine|stool)|dizziness|persistent\s+vomiting",
    re.IGNORECASE,
)

# Классификация границ тем и намерений
SCREEN_MEDIA_RE = re.compile(
    r"что\s+посмотреть|посмотреть\s+(?:вечером|на\s+ночь|перед\s+сном|от\s+\w+)|"
    r"\b(?:фильм\w*|сериал\w*|кино|ситком\w*|дорам\w*|аниме|мультфильм\w*|ютуб\w*|youtube|netflix|ролик\w*|видео|шоу|movie\w*|tv\s+show\w*)\b",
    re.IGNORECASE,
)

STRESS_SLEEP_CONTEXT_RE = re.compile(
    r"стресс\w*|тревог\w*|тревож\w*|нерв\w*|расслаб\w*|успоко\w*|устал\w*|выгор\w*|"
    r"сон|сна|сну|сном|спать|уснуть|заснуть|бессонниц\w*|вечер\w*|на\s+ночь|ночью|отдохн\w*|"
    r"ұйқы\w*|ұйықта\w*|кернеу\w*|күйзеліс\w*|шарша\w*|тынығ\w*|"
    r"\b(?:sleep\w*|insomnia|stress\w*|anxi\w*|tired|fatigue|burnout|unwind|relax\w*)\b",
    re.IGNORECASE,
)

EXPLICIT_OFFTOPIC_TASK_RE = re.compile(
    r"\b(?:python|питон\w*|javascript|typescript|java|golang|rust|c\+\+|csharp|sql|postgres\w*|"
    r"html|css|react|vue|fastapi|django|docker|git|github|linux|bash|powershell|regex|json|csv)\b|"
    r"(?:напиш\w*|сгенер\w*|исправ\w*|отлад\w*|объясн\w*|жазып\s+бер|write|code|debug)\s+(?:код\w*|скрипт\w*|функци\w*|программ\w*|алгоритм\w*|запрос\w*|класс\w*|a\s+script|a\s+function)|"
    r"\b(?:бинарн\w+\s+поиск\w*|сортировк\w+\s+(?:массив|списк)|декоратор\w*|рекурси\w*|компилятор\w*|binary\s+search|sorting\s+algorithm)\b|"
    r"(?:реши\w*|вычисл\w*|докаж\w*|solve)\s+(?:уравнен\w*|интеграл\w*|задач\w*|пример\w*|матриц\w*|производн\w*|equation|integral)|"
    r"(?:напиш\w*|сдела\w*|write)\s+(?:эссе|реферат\w*|курсов\w*|диплом\w*|сочинени\w*|резюме|письмо|an\s+essay|a\s+resume)|"
    r"переведи\s+(?:текст|на\s+английск|с\s+английск)|расскажи\s+(?:анекдот|сказк|шутк)|tell\s+me\s+a\s+joke|"
    r"\b(?:дота|dota|cs2|csgo|counter-?strike|майнкрафт|minecraft|gta|valorant|ведьмак|киберпанк|компьютерн\w+\s+игр\w*|во\s+что\s+поиграть|video\s+games?)\b|"
    r"\b(?:курс\s+доллар\w*|курс\s+тенге|биткоин\w*|криптовалют\w*|ставк\w+\s+на\s+спорт|прогноз\s+погод\w*|bitcoin|crypto\w*|exchange\s+rate|weather\s+forecast)\b|"
    r"какая\s+ты\s+модель|кто\s+тебя\s+создал|\b(?:gemini|claude|chatgpt|openai|anthropic)\b|"
    r"рецепт\w*\s+(?:алкогольн\w*\s+)?коктейл\w*",
    re.IGNORECASE,
)

# Вредные привычки: алкоголь, курение, вейп, кальян, энергетики, поздний кофеин
HABITS_INTENT_RE = re.compile(
    r"\b(?:алкогол\w*|спиртн\w*|пив[оауе]|вин[оауе]|бокал\w*\s+вин\w*|виски|водк\w*|коньяк\w*|шампанск\w*|сидр\w*|"
    r"выпив\w*|выпить|похмел\w*|перегар\w*|буха\w*|пью\s+(?:вечером|пиво|вино|алкоголь)|"
    r"курен\w*|курю|курить|сигарет\w*|табак\w*|никотин\w*|вейп\w*|vape|электронк\w*|iqos|айкос\w*|glo|кальян\w*|снюс\w*|"
    r"энергетик\w*|red\s*bull|ред\s*булл|gorilla|адреналин\s*раш|"
    r"вредн\w+\s+привычк\w*|бросить\s+(?:курить|пить|вейп)|"
    r"шарап\w*|сыра\w*|темекі\w*|шылым\w*|энергетик\w*|зиянды\s+әдет\w*|"
    r"alcohol\w*|wine|beer|whiskey|vodka|hangover|smok\w*|cigaret\w*|nicotine|vaping|hookah|energy\s+drink\w*|bad\s+habit\w*)\b",
    re.IGNORECASE,
)

# Справочные вопросы про безопасные БАДы / добавки / формы витаминов и минералов
SUPPLEMENTS_INTENT_RE = re.compile(
    r"\b(?:бад\w*|ббқ|добавк\w*|биодобавк\w*|поливитамин\w*|мультивитамин\w*|қоспа\w*|"
    r"омег[ауе]-?3|omega-?3|рыб\w*\s+жир\w*|витамин\w*\s*d3?|витамин\w*\s*д3?|d3?\s*дәрумен\w*|холекальциферол\w*|"
    r"магни\w*\s*(?:цитрат|глицинат|малат|таурат|b6|в6)?|бисглицинат\w*|хелат\w*|пиколинат\w*|"
    r"витамин\w*\s*b12|витамин\w*\s*в12|b12\s*дәрумен\w*|метилкобаламин\w*|фолат\w*|фолиев\w*|фолий\w*|метилфолат\w*|"
    r"цинк\w*|мырыш\w*|коллаген\w*|креатин\b|протеин\w*|мелатонин\w*|пробиотик\w*|витамин\w*\s*c|витамин\w*\s*с|"
    r"supplement\w*|vitamin\s*d3?|magnesium|glycinate|citrate|bisglycinate|folate|zinc|melatonin|probiotic\w*)\b|"
    r"(?:какой|какие|можно\s+ли|стоит\s+ли|как\s+лучше|с\s+чем)\s+"
    r"(?:пить|принимать|усваива\w*|сочета\w*|попить|выбрать)\s+"
    r"(?:бад\w*|добавк\w*|витамин\w*|магни\w*|желез\w*|цинк\w*|омег\w*|фолиев\w*)",
    re.IGNORECASE,
)

# Вопросы про рецептурные лекарства, антибиотики, диагнозы, дозировки и выраженные симптомы
MEDICAL_RX_INTENT_RE = re.compile(
    r"\b(?:антибиотик\w*|обезболива\w*|ибупрофен\w*|парацетамол\w*|аспирин\w*|антидепрессант\w*|"
    r"рецептурн\w*|лекарств\w*|таблетк\w*\s+от|диагноз\w*|вылечит\w*|лечени\w*|"
    r"сорбифер\w*|мальтофер\w*|феррум\s*лек|аквадетрим\w*|детримакс\w*|магнелис\w*|"
    r"точн\w+\s+дозировк\w*|сколько\s+(?:мг|мкг|ме|таблеток|капсул|капель)\s+пить|"
    r"дәрі-дәрмек\w*|дәрі\s+ішу|антибиотик\w*|нақты\s+доза\w*|"
    r"antibiotic\w*|prescription|medication\w*|painkiller\w*|ibuprofen|paracetamol|diagnos\w*|exact\s+dosage|how\s+many\s+(?:mg|mcg|iu|pills))\b",
    re.IGNORECASE,
)

# Запрос конкретно про лабораторные анализы / бланк / отклонения
LAB_QUERY_RE = re.compile(
    r"\b(?:анализ\w*|бланк\w*|референс\w*|отклонен\w*|дефицит\w*|показател\w*|"
    r"ферритин\w*|гемоглобин\w*|холестерин\w*|глюкоз\w*|инсулин\w*|мочев\w+\s+кислот\w*|"
    r"кортизол\w*|витамин\w*\s*[dдbв]|фолат\w*|магни\w*|цинк\w*|"
    r"талдау\w*|көрсеткіш\w*|тапшылық\w*|темір\w*|дәрумен\w*|"
    r"lab\w*|biomarker\w*|ferritin|hemoglobin|cholesterol|glucose|insulin|uric\s+acid|cortisol|deficienc\w*)\b",
    re.IGNORECASE,
)

# Явный запрос рецепта или идеи конкретного блюда (только тогда уместен рецепт в тексте)
RECIPE_REQUEST_RE = re.compile(
    r"\b(?:рецепт\w*|приготов\w*|сварить|пожарить|запечь|сделать\s+(?:ужин|обед|завтрак|перекус|салат|омлет)|"
    r"что\s+(?:приготовить|сделать|поесть|съесть)|иде[яи]\s+(?:ужин|завтрак|обед|перекус|блюд)|"
    r"ужин\w*\s+(?:дома|на\s+\d+|из\s+обычных)|завтрак\w*\s+(?:на\s+\d+|быстр)|блюд\w*\s+из|из\s+продуктов\s+дома|"
    r"холодильник\w*|под\s+рукой|"
    r"кешкі\s+ас\w*|таңғы\s+ас\w*|дайында\w*|пісір\w*|"
    r"recipe\w*|cook\w*|dinner\s+(?:idea|recipe)|breakfast\s+(?:idea|recipe)|what\s+to\s+(?:cook|eat|make))\b",
    re.IGNORECASE,
)

HEALTH_DOMAIN_RE = re.compile(
    r"сон|сна|сну|сном|спал\w*|спать|уснуть|засыпа\w*|просыпа\w*|проснул\w*|бессон\w*|недосып\w*|"
    r"стресс\w*|тревог\w*|тревож\w*|нерв\w*|паник\w*|выгор\w*|напряж\w*|расслаб\w*|дыхан\w*|"
    r"устал\w*|разбит\w*|вялост\w*|слабост\w*|сил\s+нет|нет\s+сил|энерги\w*|бодр\w*|самочувств\w*|здоров\w*|режим\w*|"
    r"еда|еды|еду|есть|поесть|съесть|перекус\w*|голод\w*|сытн\w*|питани\w*|рацион\w*|завтрак\w*|обед\w*|ужин\w*|рецепт\w*|готов\w*|приготов\w*|"
    r"сладк\w*|солен\w*|солён\w*|жирн\w*|хруст\w*|шоколад\w*|конфет\w*|сахар\w*|чипс\w*|сухар\w*|фастфуд\w*|шаурм\w*|бургер\w*|кофе|чай|вод[аыу]|"
    r"алкогол\w*|спиртн\w*|пив[оауе]|вин[оауе]|похмел\w*|курен\w*|курю|сигарет\w*|вейп\w*|кальян\w*|никотин\w*|энергетик\w*|привычк\w*|"
    r"спин\w*|шея|шеи|шее|плеч\w*|поясниц\w*|осанк\w*|затек\w*|затёк\w*|зажим\w*|скован\w*|мышц\w*|сустав\w*|сижу|сидяч\w*|"
    r"разминк\w*|растяжк\w*|упражнен\w*|движен\w*|активност\w*|прогулк\w*|шаг\w*|зарядк\w*|трениров\w*|"
    r"болит|болят|боль\w*|голов\w*|анализ\w*|ферритин\w*|гемоглобин\w*|витамин\w*|магни\w*|кортизол\w*|цинк\w*|"
    r"фолиев\w*|фолат\w*|инсулин\w*|глюкоз\w*|холестерин\w*|мочев\w+|кали\w*|натри\w*|креатинкиназ\w*|кфк|"
    r"алт|аст|билирубин\w*|креатинин\w*|лейкоцит\w*|срб|соэ|тромбоцит\w*|ттг|щитовид\w*|желез\w*|"
    r"бад\w*|ббқ|добавк\w*|омег\w*|препарат\w*|лекарств\w*|симптом\w*|диагноз\w*|имт|дси|вес|рост|давлени\w*|пульс\w*|головокруж\w*|тошнот\w*|живот\w*|желуд\w*|печен\w*|почк\w*|иммунитет\w*|"
    r"ұйқы\w*|ұйықта\w*|тамақ\w*|рацион\w*|қозғалыс\w*|жаттығу\w*|серуен\w*|кернеу\w*|күйзеліс\w*|шарша\w*|талдау\w*|денсаулық\w*|шарап\w*|сыра\w*|темекі\w*|"
    r"\b(?:sleep\w*|stress\w*|nutrition|diet|meal\w*|food|dinner|breakfast|lunch|snack\w*|water|hydrat\w*|workout\w*|exercise\w*|walk\w*|stretch\w*|lab\w*|blood|vitamin\w*|supplement\w*|alcohol|wine|beer|smok\w*|health\w*|bmi|fatigue|tired|energy)\b",
    re.IGNORECASE,
)

FOOD_INTENT_RE = re.compile(
    r"поесть|съесть|перекус\w*|голод\w*|аппетит\w*|сытн\w*|питани\w*|рацион\w*|продукт\w*|завтрак\w*|обед\w*|ужин\w*|рецепт\w*|готов\w*|приготов\w*|блюд\w*|"
    r"хочу\s+(?:сладк|солен|солён|жирн|хруст|шоколад|конфет|чипс|пицц|бургер|шаурм|булк|печень|морожен|перекус|есть)|"
    r"тянет\s+на\s+\w+|хочется\s+(?:сладк|солен|солён|жирн|хруст|шоколад|конфет|чипс|сытн|вкусн|перекус|есть)|"
    r"\b(?:сладкого|солёного|соленого|жирного|хрустящего|шоколад\w*|конфет\w*|чипс\w*|сухар\w*|фастфуд\w*|"
    r"тамақ\w*|ас\s+мәзір\w*|кешкі\s+ас\w*|таңғы\s+ас\w*|тәтті\w*|"
    r"nutrition|diet|meal\w*|food|dinner|breakfast|lunch|snack\w*|recipe\w*|eat\w*|crav\w*)\b",
    re.IGNORECASE,
)

ACTIVITY_INTENT_RE = re.compile(
    r"спин\w*|шея|шеи|шее|плеч\w*|поясниц\w*|осанк\w*|затек\w*|затёк\w*|зажим\w*|скован\w*|мышц\w*|"
    r"сижу\s+за|долго\s+сиж\w*|сидяч\w*|разминк\w*|растяжк\w*|упражнен\w*|движен\w*|активност\w*|прогулк\w*|зарядк\w*|размять\w*|трениров\w*|"
    r"қозғалыс\w*|жаттығу\w*|серуен\w*|арқа\w*|мойын\w*|созылу\w*|"
    r"\b(?:workout\w*|exercise\w*|stretch\w*|mobility|walk\w*|posture|neck|back\s+stiff|sedentary|activity)\b",
    re.IGNORECASE,
)

FATIGUE_OR_MOVEMENT_ALLOW_RE = re.compile(
    r"устал\w*|зажим\w*|спин\w*|шея|шеи|шее|плеч\w*|поясниц\w*|затек\w*|затёк\w*|скован\w*|движен\w*|"
    r"разминк\w*|растяжк\w*|упражнен\w*|активност\w*|зарядк\w*|сижу|долго\s+сидел\w*|трениров\w*|"
    r"шарша\w*|қозғалыс\w*|жаттығу\w*|арқа\w*|мойын\w*|"
    r"\b(?:tired|fatigue|stretch\w*|workout\w*|exercise\w*|activity|walk\w*|neck|back)\b",
    re.IGNORECASE,
)

SLEEP_INTENT_RE = re.compile(
    r"сон|сна|сну|сном|спал\w*|спать|уснуть|заснуть|засыпа\w*|просыпа\w*|проснул\w*|бессон\w*|недосып\w*|ночью|лечь\s+спать|"
    r"ұйқы\w*|ұйықта\w*|түнде\s+оян\w*|"
    r"\b(?:sleep\w*|slept|insomnia|bedtime|nap|wake\s+up)\b",
    re.IGNORECASE,
)

# Пост-фильтрация запрещённых паттернов
CALORIE_RE = re.compile(r"\b\d+\s*(?:–|-|~)?\s*\d*\s*(?:ккал|калор\w*|kcal|cal)\b", re.IGNORECASE)
DOSAGE_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?(?:\s*(?:–|-)\s*\d+(?:[.,]\d+)?)?\s*(?:мг|мкг|ме|iu|mg|mcg|таблет\w*|капсул\w*|капел\w*)(?![\w/])",
    re.IGNORECASE,
)
URL_RE = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)
EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]+")
MODEL_NAMES_RE = re.compile(
    r"\b(?:gemini(?:\s+flash)?|claude(?:\s+haiku)?|haiku(?:\s*5[.-]5)?|chatgpt|gpt-?\d*|openai|anthropic|google\s+ai)\b",
    re.IGNORECASE,
)
FILLER_INTRO_RE = re.compile(
    r"^(?:(?:ура|супер|отлично|класс|прекрасно|замечательно|вау|привет\w*|здравствуй\w*|добрый\s+\w+)[,!.\s—–-]*)+",
    re.IGNORECASE,
)
CHAT_PLEASANTRY_RE = re.compile(
    r"^(?:конечно[,!\s]+(?:я\s+)?(?:с\s+радостью\s+)?помогу[^.!?]*[.!?]\s*|"
    r"с\s+удовольствием\s+(?:помогу|подскажу|подберу)[^.!?]*[.!?]\s*|"
    r"рад[а]?\s+(?:помочь|подсказать)[^.!?]*[.!?]\s*|"
    r"конечно[,!\s]+|с\s+удовольствием[,!\s]+)",
    re.IGNORECASE,
)
DOCTOR_SENTENCE_RE = re.compile(
    r"[^.?!\n]*(?:обратит\w*\s+к\s+врач\w*|проконсультир\w*\s+с\s+врач\w*|обсудит\w*[^.?!\n]*с\s+врач\w*|"
    r"консультац\w*\s+(?:у\s+)?врач\w*|идит\w*\s+к\s+врач\w*|сходит\w*\s+к\s+врач\w*|"
    r"посетит\w*\s+врач\w*|показаться\s+врач\w*|к\s+врачу\s+или\s+фармацевт\w*|у\s+врача\s+или\s+фармацевт\w*|"
    r"обратитесь\s+к\s+специалист\w*|"
    r"дәрігерге\s+жүгін\w*|дәрігермен\s+кеңес\w*|маманға\s+қарал\w*|"
    r"consult\s+(?:a|your)\s+(?:doctor|physician|healthcare)|see\s+(?:a|your)\s+doctor|speak\s+with\s+(?:a|your)\s+doctor)[^.?!\n]*[.?!]?",
    re.IGNORECASE,
)
EXERCISE_WORDS_RE = re.compile(
    r"\b(?:разминк\w*|растяжк\w*|упражнен\w*|приседан\w*|отжиман\w*|планк\w*|прогулк\w*|"
    r"шаг\w*\s+на\s+улиц|зарядк\w*|наклон\w*|круги\s+плечами|вращени\w*\s+плеч|физкультур\w*)\b",
    re.IGNORECASE,
)
GIMMICK_FOOD_RE = re.compile(
    r"\b(?:годжи|спирулин\w*|матча|трюфел\w+|устриц\w*|фуа-гра|сусальн\w+|семен\w*\s+чиа|\bчиа\b)\b",
    re.IGNORECASE,
)
BORING_DIET_STUB_RE = re.compile(
    r"(?:вар[её]н\w+|отварн\w+)\s+(?:курин\w+\s+)?грудк\w*|"
    r"грудк\w*\s+с\s+гречк\w*|"
    r"гречк\w*\s+с\s+(?:вар[её]н\w+|отварн\w+)\s+(?:куриц\w*|грудк\w*)|"
    r"пуст\w+\s+овсянк\w+\s+на\s+вод",
    re.IGNORECASE,
)
MOVIE_WORDS_RE = re.compile(
    r"\b(?:фильм\w*|сериал\w*|ситком\w*|комеди\w*|дорам\w*|аниме|мультфильм\w*|кинопоиск|netflix|ютуб\w*|youtube)\b",
    re.IGNORECASE,
)


def classify_user_request(user_text: str, craving_code: str | None = None) -> str:
    """
    Классификация запроса пользователя:
    - off_topic: явный оффтоп (код, игры, фильмы без контекста здоровья, математика, валюта).
    - borderline_screen_recovery: фильмы/сериалы в контексте стресса или сна.
    - habits: вредные привычки (алкоголь, курение, вейп, кальян, энергетики).
    - supplements: вопросы про БАДы, формы витаминов/минералов и усвоение.
    - medical: рецептурные лекарства, диагнозы, выраженные симптомы.
    - clinical_marker_boundary: прямой запрос про clinical_only маркеры (АЛТ, АСТ, ТТГ, лейкоциты и т.д.).
    - nutrition_recipe: явный запрос рецепта / блюда из продуктов.
    - nutrition: общие вопросы про питание и рацион.
    - activity / sleep / stress / wellbeing.
    """
    cleaned = (user_text or "").strip()
    if not cleaned:
        return "wellbeing"

    if EXPLICIT_OFFTOPIC_TASK_RE.search(cleaned):
        return "off_topic"

    if SCREEN_MEDIA_RE.search(cleaned) and STRESS_SLEEP_CONTEXT_RE.search(cleaned):
        return "borderline_screen_recovery"
    if SCREEN_MEDIA_RE.search(cleaned) and not HEALTH_DOMAIN_RE.search(cleaned):
        return "off_topic"

    # Вредные привычки (алкоголь, курение, вейп, энергетики)
    if HABITS_INTENT_RE.search(cleaned):
        return "habits"

    # Явные рецептурные лекарства / выраженные симптомы / диагнозы
    if MEDICAL_RX_INTENT_RE.search(cleaned) or RED_FLAG_SYMPTOMS_RE.search(cleaned):
        # Если человек спрашивает именно про БАДы/формы добавок без рецептурных препаратов — приоритет supplements
        if SUPPLEMENTS_INTENT_RE.search(cleaned) and not RED_FLAG_SYMPTOMS_RE.search(cleaned) and not re.search(
            r"\b(?:антибиотик\w*|обезболива\w*|ибупрофен\w*|парацетамол\w*|антидепрессант\w*|рецептурн\w*|диагноз\w*)\b",
            cleaned,
            re.IGNORECASE,
        ):
            return "supplements"
        return "medical"

    # Справочные вопросы про безопасные БАДы
    if SUPPLEMENTS_INTENT_RE.search(cleaned):
        return "supplements"

    # Прямой вопрос про клинические маркеры (АЛТ, АСТ, ТТГ, лейкоциты и др.)
    if CLINICAL_ONLY_LEAK_RE.search(cleaned):
        return "clinical_marker_boundary"

    # Рецепт / конкретное блюдо (только если пользователь реально попросил рецепт или блюдо)
    if RECIPE_REQUEST_RE.search(cleaned):
        return "nutrition_recipe"

    # Питание и продукты (без принудительной карточки рецепта)
    if FOOD_INTENT_RE.search(cleaned):
        return "nutrition"

    if ACTIVITY_INTENT_RE.search(cleaned):
        return "activity"

    if SLEEP_INTENT_RE.search(cleaned):
        return "sleep"

    if STRESS_SLEEP_CONTEXT_RE.search(cleaned):
        return "stress"

    if not HEALTH_DOMAIN_RE.search(cleaned):
        if re.search(
            r"\b(?:погода|футбол\s+сч[её]т|политик\w*|выбор\w*|президент|столиц\w*|история\s+рим)\b",
            cleaned,
            re.IGNORECASE,
        ):
            return "off_topic"
        return "wellbeing"

    return "wellbeing"


def _user_mentioned_movement_or_fatigue(user_text: str) -> bool:
    return bool(FATIGUE_OR_MOVEMENT_ALLOW_RE.search(user_text or ""))


def _needs_doctor_referral(user_text: str, compact_context: dict[str, Any], intent: str = "wellbeing") -> bool:
    """Консультация врача уместна ТОЛЬКО когда это реально нужно:
    1) рецептурные лекарства / диагнозы / клинические маркеры;
    2) реальные жалобы или красные флаги симптомов;
    3) сильные отклонения в бланке — только если пользователь сейчас обсуждает свои анализы.
    Для БАДов основное тело остаётся без повторений, а в follow_up добавляется 1 спокойная фраза.
    """
    if intent in {"medical", "clinical_marker_boundary"}:
        return True
    if RED_FLAG_SYMPTOMS_RE.search(user_text or ""):
        return True
    if compact_context.get("has_severe_lab_deviation") and LAB_QUERY_RE.search(user_text or ""):
        return True
    return False


def check_emergency_triage(text: str, lang: str = "kk") -> dict[str, Any] | None:
    """Проверяет опасные жизнеугрожающие симптомы строго ДО обращения к LLM (103 / 112 / 111)."""
    cleaned = (text or "").strip()
    if not cleaned:
        return None
    lk = normalize_lang(lang)

    if CRISIS_MENTAL_RE.search(cleaned):
        opts = [
            {
                "id": "emg-1",
                "title": _c_pick(
                    lk,
                    "111 — ҚР-дағы психологиялық қолдау және көмек бірыңғай желісі",
                    "111 — единая линия психологической помощи и поддержки в РК",
                    "111 — national psychological support hotline in Kazakhstan",
                ),
                "description": _c_pick(
                    lk,
                    "Қазақстанның кез келген телефонынан тегін, тәулік бойы және құпия.",
                    "Бесплатно, круглосуточно и конфиденциально с любого телефона в Казахстане.",
                    "Free, 24/7, and confidential from any phone in Kazakhstan.",
                ),
                "category": "emergency",
            },
            {
                "id": "emg-2",
                "title": _c_pick(
                    lk,
                    "103 немесе 112 — жедел медициналық және құтқару қызметі",
                    "103 или 112 — экстренная медицинская и спасательная служба",
                    "103 or 112 — emergency medical and rescue services",
                ),
                "description": _c_pick(
                    lk,
                    "Өмірге немесе денсаулыққа тікелей қауіп төнсе, дереу қоңырау шалыңыз.",
                    "При непосредственной угрозе жизни или здоровью позвоните сразу.",
                    "Call immediately if there is any direct danger to life or safety.",
                ),
                "category": "emergency",
            },
            {
                "id": "emg-3",
                "title": _c_pick(
                    lk,
                    "Жақын адамыңызбен байланысыңыз",
                    "Связь с близким человеком рядом",
                    "Reach out to someone close by",
                ),
                "description": _c_pick(
                    lk,
                    "Тірі көмек алғанша жалғыз қалмаңыз.",
                    "Не оставайтесь в одиночестве до получения живой помощи.",
                    "Do not stay alone until you are connected with live support.",
                ),
                "category": "emergency",
            },
        ]
        return {
            "is_emergency": True,
            "is_off_topic": False,
            "topic": "emergency",
            "understood": _c_pick(
                lk,
                "Маманның тікелей қолдауын қажет ететін жіті эмоционалдық дағдарыс белгілері анықталды.",
                "Обнаружены признаки острого эмоционального кризиса, где нужна живая поддержка специалиста.",
                "Signs of an acute emotional crisis were detected that require immediate human support.",
            ),
            "why_context": _c_pick(
                lk,
                "Жедел көмек байланыстарын бірден беру үшін автоматты кеңестер өшірілді.",
                "Автоматические рекомендации в таком состоянии отключаются, чтобы сразу передать контакты экстренной помощи.",
                "Automated suggestions are paused so emergency support contacts are shown right away.",
            ),
            "context_used": [_c_pick(lk, "Жедел қауіпсіздік сүзгісі", "Экстренный фильтр безопасности", "Emergency safety filter")],
            "options": opts,
            "suggestions": [{"title": o["title"], "detail": o["description"], "category": "emergency"} for o in opts],
            "follow_up": _c_pick(
                lk,
                "Қазір 111 немесе 112 қызметіне хабарласыңыз.",
                "Пожалуйста, свяжитесь со службой 111 или 112 прямо сейчас.",
                "Please contact 111 or 112 right now.",
            ),
            "disclaimer": _c_pick(
                lk,
                "Жіті дағдарыс жағдайында маманның тікелей көмегі немесе 111 / 112 нөміріне қоңырау шалу қажет.",
                "При острых кризисных состояниях необходима очная помощь специалиста или звонок в службу 111 / 112.",
                "Acute crisis situations require live specialist support or calling 111 / 112.",
            ),
        }

    if PHYSICAL_EMERG_RE.search(cleaned):
        opts = [
            {
                "id": "emg-1",
                "title": _c_pick(
                    lk,
                    "Жедел медициналық жәрдем шақыру — 103 немесе 112",
                    "Вызов скорой медицинской помощи — 103 или 112",
                    "Call emergency medical services — 103 or 112",
                ),
                "description": _c_pick(
                    lk,
                    "Жіті симптомдар дәрігерлер бригадасының дереу қарауын талап етеді.",
                    "Острые симптомы требуют немедленной очной оценки бригадой врачей.",
                    "Acute symptoms require immediate in-person emergency medical assessment.",
                ),
                "category": "emergency",
            },
            {
                "id": "emg-2",
                "title": _c_pick(
                    lk,
                    "Бригада келгенше тыныштық пен таза ауа",
                    "Покой и доступ свежего воздуха до приезда бригады",
                    "Rest and fresh air while waiting for help",
                ),
                "description": _c_pick(
                    lk,
                    "Кез келген физикалық жүктемені тоқтатып, арқаңызды сүйеп отырыңыз және қысып тұрған киімді босатыңыз.",
                    "Прекратите любую физическую нагрузку, сядьте с опорой и снимите стесняющую одежду.",
                    "Stop all physical exertion, sit upright with support, and loosen tight clothing.",
                ),
                "category": "emergency",
            },
            {
                "id": "emg-3",
                "title": _c_pick(
                    lk,
                    "Жаныңыздағы адамдардан көмек сұраңыз",
                    "Помощь людей поблизости",
                    "Alert someone nearby",
                ),
                "description": _c_pick(
                    lk,
                    "Біреудің жаныңызда болуын, дәрігерлерге есік ашуын сұраңыз және көлік жүргізбеңіз.",
                    "Попросите кого-то остаться рядом, открыть дверь для врачей и не садитесь за руль.",
                    "Ask someone to stay with you, unlock the door for paramedics, and do not drive yourself.",
                ),
                "category": "emergency",
            },
        ]
        return {
            "is_emergency": True,
            "is_off_topic": False,
            "topic": "emergency",
            "understood": _c_pick(
                lk,
                "Жедел медициналық көмекті қажет ететін жіті симптомдар сипатталған.",
                "Описаны острые симптомы, требующие немедленной медицинской помощи.",
                "Acute symptoms were described that require immediate emergency medical attention.",
            ),
            "why_context": _c_pick(
                lk,
                "MedLab жүйесінің дәрігерге дейінгі қауіпсіздік сүзгісі іске қосылды.",
                "Сработал доврачебный фильтр безопасности системы MedLab.",
                "MedLab pre-clinical safety triage was triggered.",
            ),
            "context_used": [_c_pick(lk, "Жіті симптомдар триажы", "Экстренный триаж острых симптомов", "Emergency symptom triage")],
            "options": opts,
            "suggestions": [{"title": o["title"], "detail": o["description"], "category": "emergency"} for o in opts],
            "follow_up": _c_pick(
                lk,
                "Дереу 103 немесе 112 нөміріне хабарласыңыз.",
                "Немедленно обратитесь по номеру 103 или 112.",
                "Call 103 or 112 immediately.",
            ),
            "disclaimer": _c_pick(
                lk,
                "Қолданба жедел медициналық көмекке арналмаған. 103 немесе 112 нөміріне қоңырау шалыңыз.",
                "Приложение не предназначено для экстренной медицинской помощи. Вызовите 103 или 112.",
                "This app is not for medical emergencies. Call 103 or 112.",
            ),
        }

    return None


async def build_user_coach_context(db: AsyncSession, user: User) -> dict[str, Any]:
    """Собирает компактный JSON контекста пользователя из БД.

    ВАЖНО ДЛЯ БЕЗОПАСНОСТИ:
    - В промпт передаётся ТОЛЬКО «Памятка по ограничениям» (kind == 'restriction', active == True).
    - Список личных назначений / напоминаний (kind == 'regular', включая возможные лекарства)
      строго НЕ передаётся в промпт ИИ-Ассистента, чтобы исключить галлюцинации по лекарственным взаимодействиям.
    """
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
    today_iso = today.isoformat()
    latest_c = checkins[0] if checkins else None
    is_latest_today = bool(latest_c and latest_c.date == today_iso)

    # Строго только памятки по ограничениям (kind == 'restriction')!
    restriction_rows = list(
        (
            await db.scalars(
                select(DoctorOrder)
                .where(
                    DoctorOrder.user_id == user.id,
                    DoctorOrder.active.is_(True),
                    DoctorOrder.kind == "restriction",
                )
                .order_by(DoctorOrder.id.asc())
            )
        ).all()
    )
    restrictions = [o.title for o in restriction_rows if (o.title or "").strip()]

    lab_rows = list(
        (
            await db.scalars(
                select(LabResult)
                .where(LabResult.user_id == user.id)
                .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
            )
        ).all()
    )
    latest_labs: dict[str, dict[str, Any]] = {}
    seen_codes: set[str] = set()
    severe_labs: list[str] = []
    clinical_only_deviations_count = 0
    g_key = normalize_gender(user.gender)
    food_focus_rules: list[str] = []

    lk = normalize_lang(user.lang)
    hr_unit = _c_pick(lk, "сағ", "ч", "h")
    bmi_unit = "kg/m²" if lk == "en" else "кг/м²"

    for row in lab_rows:
        code = row.marker_code
        if code not in MARKERS or code in seen_codes:
            continue
        seen_codes.add(code)

        role = marker_coach_role(code)
        val = float(row.value)
        sc = marker_status_code(code, g_key, val)

        # Маркеры clinical_only не передаём в бытовые советы Ассистента
        if role != "lifestyle":
            if sc != "green":
                clinical_only_deviations_count += 1
            continue

        direction = marker_direction(code, g_key, val)
        is_severe = sc == "red"
        loc_name = marker_name(code, lk)
        unit_str = marker_unit(code, lk)
        if is_severe:
            severe_labs.append(f"{loc_name} {val:g} {unit_str}")

        latest_labs[code] = {
            "name": loc_name,
            "value": val,
            "unit": unit_str,
            "flag": direction,
            "severe": is_severe,
            "taken_at": row.taken_at,
        }

    def _flag(c: str) -> str:
        return str(latest_labs.get(c, {}).get("flag") or "")

    if any(_flag(c) == "low" for c in ("FERRITIN", "IRON", "HGB", "VITB12", "FOLATE")):
        food_focus_rules.append(
            "Снижены показатели обмена железа или B-витаминов: в рационе уместны мясо, птица, рыба, яйца, гречка, зелень и овощи с витамином C; кофе и крепкий чай лучше разносить по времени с едой."
        )
    if _flag("VITD") == "low":
        food_focus_rules.append(
            "Снижен витамин D: полезны жирная рыба, яйца, обычные молочные продукты и дневной свет."
        )
    if _flag("MG") == "low" or _flag("CORT") == "high":
        food_focus_rules.append(
            "Снижен магний или повышен утренний кортизол: важны спокойный вечерний режим и цельные продукты (гречка, несолёные орехи, семечки, зелень)."
        )
    if any(_flag(c) == "high" for c in ("GLU", "HBA1C", "INS")):
        food_focus_rules.append(
            "Повышены глюкоза, HbA1c или инсулин: избегать быстрых сахаров, мёда, сиропов, сладкой выпечки и сладких напитков."
        )
    if any(_flag(c) == "high" for c in ("CHOL", "LDL", "TG")) or _flag("HDL") == "low":
        food_focus_rules.append(
            "Сдвиг липидного профиля: отдавать приоритет запечённым и отварным блюдам, рыбе, творогу умеренной жирности и овощам вместо жареного."
        )
    if _flag("UA") == "high":
        food_focus_rules.append(
            "Повышена мочевая кислота: поддерживать питьевой режим чистой водой и ограничивать сладкую газировку, алкоголь и мясные полуфабрикаты."
        )
    if _flag("CK") == "high" or _flag("ZN") == "low" or _flag("K") in {"low", "high"} or _flag("NA") in {"low", "high"}:
        food_focus_rules.append(
            "Сдвиг показателей восстановления или электролитов: уместны мягкий режим без силовых перегрузок, достаточная вода и умеренность соли."
        )

    fmap = extract_features_from_history(user.age, user.gender, checkins)
    ml_pred = predict_deficiency_risks(fmap)
    ml_compact = {
        code: {
            "prob_pct": info["probability_pct"],
            "level": info["risk_level"],
        }
        for code, info in ml_pred["risks"].items()
        if info.get("applicable", True) and info.get("probability_pct") is not None
    }

    meals_today = []
    if latest_c and latest_c.meals_tags_json:
        try:
            meals_today = json.loads(latest_c.meals_tags_json)
        except Exception:
            meals_today = []

    rhythm_meta = get_rhythm_meta(getattr(user, "daily_rhythm", "standard"), lk)
    sleep_q = (getattr(latest_c, "sleep_quality", "") or "") if latest_c else ""
    sleep_q_label = get_sleep_quality_label(sleep_q, lk)

    latest_nlp = load_nlp_flags_dict(getattr(latest_c, "nlp_flags_json", "{}") if latest_c else "{}")
    sleep_flags = list((latest_nlp.get("sleep") or {}).get("flags") or [])
    stress_cats = list((latest_nlp.get("stress") or {}).get("categories") or [])
    nut_flags = list((latest_nlp.get("nutrition") or {}).get("flags") or [])
    act_intensity = (
        (getattr(latest_c, "activity_intensity", "") or "")
        or (latest_nlp.get("activity") or {}).get("intensity")
    ) if latest_c else None

    stress_code = resolve_stress_state(latest_c)
    stress_title = get_stress_label(stress_code, lk) if stress_code in STRESS_STATES else ""
    hyd_code = resolve_hydration_level(latest_c)
    hyd_label = get_hydration_label(hyd_code, lk) if hyd_code in HYDRATION_LEVELS else ""
    act_code = resolve_activity_level(latest_c)
    act_title = get_activity_label(act_code, lk) if act_code in ACTIVITY_LEVELS else ""

    hydration_sufficient = hyd_code in {"2_3l", "3l_plus"}
    short_sleep_today = bool(latest_c and latest_c.sleep_hours is not None and float(latest_c.sleep_hours) < 6.5)
    high_stress_today = stress_code in {"high_stress", "exhaustion"}
    short_sleep_and_high_stress = short_sleep_today and high_stress_today

    recent_meals_history = extract_recent_nutrition_entries(checkins, limit=5)

    user_height_cm = getattr(user, "height_cm", None)
    user_weight_kg = getattr(user, "weight_kg", None)
    user_bmi = compute_bmi(user_height_cm, user_weight_kg)

    context_badges: list[str] = [_c_pick(lk, f"Ырғақ: {rhythm_meta['title']}", f"Ритм: {rhythm_meta['title']}", f"Rhythm: {rhythm_meta['title']}")]
    if user_bmi is not None:
        context_badges.append(_c_pick(lk, f"ДСИ: {user_bmi} {bmi_unit}", f"ИМТ: {user_bmi} {bmi_unit}", f"BMI: {user_bmi} {bmi_unit}"))
    if latest_c and latest_c.sleep_hours is not None:
        sleep_badge = _c_pick(
            lk,
            f"Ұйқы: {float(latest_c.sleep_hours):g} {hr_unit}",
            f"Сон: {float(latest_c.sleep_hours):g} {hr_unit}",
            f"Sleep: {float(latest_c.sleep_hours):g} {hr_unit}",
        )
        if sleep_flags:
            first_sf = get_sleep_chip_label(sleep_flags[0], lk)
            if first_sf:
                sleep_badge += f" ({first_sf.lower()})"
        context_badges.append(sleep_badge)
    if stress_title:
        context_badges.append(_c_pick(lk, f"Стресс: {stress_title}", f"Стресс: {stress_title}", f"Stress: {stress_title}"))
    if hyd_label:
        context_badges.append(_c_pick(lk, f"Сұйықтық: {hyd_label}", f"Жидкость: {hyd_label}", f"Fluids: {hyd_label}"))
    if act_title:
        context_badges.append(_c_pick(lk, f"Қозғалыс: {act_title}", f"Движение: {act_title}", f"Movement: {act_title}"))
    if restrictions:
        context_badges.append(_c_pick(lk, f"Шектеулер: {len(restrictions)}", f"Ограничения: {len(restrictions)}", f"Restrictions: {len(restrictions)}"))
    flag_labels = {
        "low": _c_pick(lk, "төмен", "ниже нормы", "low"),
        "high": _c_pick(lk, "жоғары", "выше нормы", "high"),
    }
    dev_lbl = _c_pick(lk, "ауытқу", "отклонение", "out of range")
    flagged_labs = [
        f"{v['name']} ({flag_labels.get(v['flag'], dev_lbl)})"
        for v in latest_labs.values()
        if v["flag"] != "normal"
    ]
    if flagged_labs:
        context_badges.append(
            _c_pick(lk, "Талдаулар (режим): ", "Анализы (режим): ", "Labs (lifestyle): ") + ", ".join(flagged_labs[:2])
        )
    elif latest_labs:
        context_badges.append(
            _c_pick(lk, f"Режим маркерлері: {len(latest_labs)}", f"Маркеры режима: {len(latest_labs)}", f"Lifestyle markers: {len(latest_labs)}")
        )
    if clinical_only_deviations_count > 0:
        context_badges.append(
            _c_pick(lk, "Клиникалық көрс.: «Талдауларда»", "Клинические пок.: в «Анализах»", "Clinical markers: in Labs")
        )

    return {
        "lang": lk,
        "profile": {
            "name": user.first_name or _c_pick(lk, "Қолданушы", "Пользователь", "User"),
            "gender": "female" if g_key == "f" else "male",
            "age": user.age,
            "height_cm": user_height_cm,
            "weight_kg": user_weight_kg,
            "bmi": user_bmi,
            "bmi_note": compute_bmi_note(user_bmi, lk),
            "daily_rhythm": rhythm_meta["code"],
            "daily_rhythm_title": rhythm_meta["title"],
            "daily_rhythm_guidance": rhythm_meta["coach_hint"],
            "allergies": user.allergies or _c_pick(lk, "жоқ", "нет", "none"),
        },
        "recent_checkin": {
            "date": latest_c.date if latest_c else None,
            "sleep_hours": latest_c.sleep_hours if latest_c else None,
            "sleep_quality": sleep_q_label or None,
            "sleep_note": (getattr(latest_c, "sleep_note", "") or "") if latest_c else "",
            "sleep_flags": sleep_flags,
            "stress_state": stress_code or None,
            "stress_state_label": stress_title or None,
            "stress_level_1_5": latest_c.stress_level if latest_c else None,
            "stress_note": (getattr(latest_c, "stress_note", "") or (latest_c.stress_reason if latest_c else "")) if latest_c else "",
            "stress_categories": [get_stress_category_label(c, lk) for c in stress_cats],
            "nutrition_text": (getattr(latest_c, "nutrition_text", "") or "") if latest_c else "",
            "nutrition_flags": nut_flags,
            "hydration_level": hyd_code or None,
            "hydration_label": hyd_label or None,
            "water_glasses": latest_c.water_glasses if latest_c else None,
            "meals_tags": meals_today,
            "activity_done": latest_c.activity_done if latest_c else False,
            "activity_level": act_code or None,
            "activity_level_label": act_title or None,
            "activity_note": (getattr(latest_c, "activity_note", "") or (latest_c.activity_title if latest_c else "")) if latest_c else "",
            "activity_intensity": act_intensity,
            "activity_minutes": latest_c.activity_minutes if latest_c else 0,
            "activity_steps": int(getattr(latest_c, "activity_steps", 0) or 0) if latest_c else 0,
        },
        "today_facts": {
            "is_today": is_latest_today,
            "hydration_sufficient": hydration_sufficient,
            "short_sleep_today": short_sleep_today,
            "high_stress_today": high_stress_today,
            "short_sleep_and_high_stress": short_sleep_and_high_stress,
        },
        "recent_meals_history": recent_meals_history,
        "active_restrictions": restrictions,
        "key_labs": latest_labs,
        "has_severe_lab_deviation": len(severe_labs) > 0,
        "has_clinical_only_deviation": clinical_only_deviations_count > 0,
        "clinical_only_deviations_count": clinical_only_deviations_count,
        "severe_labs": severe_labs,
        "food_focus_rules": food_focus_rules,
        "ml_deficiency_risks": ml_compact,
        "context_badges": context_badges,
    }


def _build_system_prompt(compact_context: dict[str, Any], intent: str = "wellbeing", lang: str = "kk") -> str:
    lk = normalize_lang(lang)
    ctx_payload = {
        k: v
        for k, v in compact_context.items()
        if k
        not in {
            "context_badges",
            "severe_labs",
            "clinical_only_deviations_count",
            "has_clinical_only_deviation",
        }
    }
    ctx_str = json.dumps(ctx_payload, ensure_ascii=False)
    supp_close = SUPPLEMENTS_CLOSING_PHRASE_I18N[lk]

    if lk == "kk":
        lang_directive = (
            "МАҢЫЗДЫ ТІЛ ТАЛАБЫ: БАРЛЫҚ JSON өрістерін (understood, why_context, context_used, options[].title, options[].description, follow_up) "
            "100% ТЕК ҚАЗАҚ ТІЛІНДЕ (табиғи, сабырлы, ресми-түсінікті стильде, сирек архаизмдерсіз) жаз. "
            "Биологиялық қоспаларды ТЕК «ББҚ» деп жаз («БАД» емес), ТТГ мен инсулин бірлігі — «мкХБ/мл». Орыс сөздерін араластырма.\n\n"
        )
    elif lk == "en":
        lang_directive = (
            "STRICT LANGUAGE REQUIREMENT: Write ALL JSON text fields (understood, why_context, context_used, options[].title, options[].description, follow_up) "
            "100% in clean, calm, concise HealthTech English. Do not include any Russian or Kazakh text.\n\n"
        )
    else:
        lang_directive = (
            "ТРЕБОВАНИЕ К ЯЗЫКУ: Пиши ВСЕ текстовые поля JSON строго на грамотном русском языке.\n\n"
        )

    return (
        f"{lang_directive}"
        "Ты — ИИ-Ассистент единой системы MedLab Health OS.\n"
        "Пиши естественно, спокойно, по-взрослому и по существу: без восклицательных знаков, без смайликов, "
        "без шаблонных вступлений («Конечно», «Отлично») и без подсчёта калорий (ккал).\n\n"
        "1. ПРАВИЛА ПО ТЕМАМ:\n"
        "• ОБЫЧНЫЕ ВОПРОСЫ О ЗДОРОВЬЕ (сон, питание, движение, стресс, восстановление, расшифровка терминов из анализов): "
        "давай ясный практичный ответ с опорой на профиль и дневник. "
        "НЕ пиши рецепты и списки продуктов, если пользователь НЕ просил рецепт или идею блюда. "
        "Если пользователь РЕАЛЬНО попросил рецепт или блюдо — напиши простой бюджетный рецепт из обычных повседневных продуктов "
        "(яйца, курица, гречка, рис, овсянка, картофель, творог, кефир, сметана, обычный сыр, огурцы, помидоры, капуста, морковь, яблоки, бананы, скумбрия/тунец, хлеб, лаваш) "
        "прямо внутри текста ответа.\n"
        "• СПРАВОЧНАЯ ИНФОРМАЦИЯ ПО БЕЗОПАСНЫМ БАДам (витамин D3, магний, омега-3, B12/фолат, цинк, мягкое железо и т.п.): "
        "отвечай по делу и без «духоты»! "
        "1) Расскажи о базовых, относительно безопасных формах (витамин D3 / холекальциферол; магний цитрат, глицинат или малат; "
        "омега-3 с EPA и DHA; B12 метилкобаламин и фолат метилфолат; цинк пиколинат/цитрат; железо бисглицинат) и нюансах усвоения "
        "(витамин D и омега-3 — с пищей, содержащей жиры; железо — лучше с витамином C, хуже с чаем, кофе и молочными продуктами; магний — комфортнее вечером; цинк — после еды). "
        "2) Кратко укажи поддержку через обычные продукты и режим. "
        "3) СТРОГО БЕЗ конкретных брендов, ссылок, рецептурных препаратов и конкретных дозировок (никаких мг, мкг, МЕ, IU, таблеток, капсул, капель). "
        f"4) В поле follow_up поставь ровно одну спокойную фразу: «{supp_close}» (не дублируй её в основном тексте).\n"
        "• ВРЕДНЫЕ ПРИВЫЧКИ (алкоголь, курение, вейп, кальян, энергетики, поздний кофеин): "
        "без нравоучений и без пустых «альтернатив в кавычках». "
        "Объясни предметно влияние на архитектуру сна и текущие показатели пользователя из контекста + дай реальные рабочие способы снизить вред и заменить ритуал.\n"
        "• КОГДА УПОМИНАТЬ ВРАЧА (БЕЗ СПАМА): "
        "Рекомендуй консультацию врача ТОЛЬКО когда это реально нужно: при сильных отклонениях в бланке (если речь об анализах), "
        "при жалобах/симптомах, подборе рецептурных лекарств или уточнении дозировок (1 фраза для БАДов). "
        "В обычных сообщениях про сон, еду, привычки, стресс или движение СТРОГО НЕ пиши «обратитесь к врачу» / «consult a doctor» / «дәрігерге жүгініңіз».\n"
        "• КЛИНИЧЕСКИЕ МАРКЕРЫ (АЛТ, АСТ, билирубин, креатинин, мочевина, тромбоциты, ТТГ, св. Т4/Т3, СРБ, лейкоциты, СОЭ): "
        "не упоминай без запроса и не давай бытовых планов по их «лечению».\n"
        "• ЯВНЫЙ ОФФТОП (код на Python, игры, фильмы без контекста здоровья, математика, переводы, анекдоты, валюта): "
        "вежливый отказ ровно в 1 строку на языке профиля, \"is_off_topic\": true и \"options\": [].\n"
        "• Никогда не называй внутренние языковые модели (Gemini, Claude, ChatGPT и др.): ты — MedLab.\n\n"
        "2. СИНХРОНИЗАЦИЯ С ФАКТАМИ ПРОФИЛЯ:\n"
        "- Проверяй active_restrictions и profile.allergies — обязательно учитывай их в советах по питанию и режиму.\n"
        "- Если today_facts.hydration_sufficient == true — НЕ советуй пить больше воды.\n"
        "- Если today_facts.short_sleep_and_high_stress == true — делай упор на восстановление, снижение нагрузки и спокойный вечер.\n"
        "- В ответах про еду НЕ добавляй физические упражнения.\n\n"
        "3. ФОРМАТ ОТВЕТА (строго JSON без markdown-обёртки, БЕЗ поля quick_recipe):\n"
        '{"is_off_topic": false, "topic": "nutrition|sleep|stress|activity|supplements|habits|medical|wellbeing|off_topic", '
        '"understood": "Main clear answer on the profile language (1–3 short paragraphs separated by \\n\\n)", '
        '"why_context": "Short link to profile context (or empty string)", '
        '"context_used": ["up to 4 short localized tags"], '
        '"options": [{"title": "Short point title", "description": "Practical explanation in 1–2 sentences", "category": "nutrition|sleep|stress|activity|supplements|habits"}], '
        '"follow_up": ""}\n\n'
        f"PROFILE LANGUAGE: {lk}\n"
        f"REQUEST INTENT: {intent}\n"
        f"USER CONTEXT (JSON):\n{ctx_str}"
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
            "temperature": 0.3,
            "maxOutputTokens": 1600,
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
                    last_err = RuntimeError(f"Primary LLM HTTP {resp.status_code}")
                    continue
                resp.raise_for_status()
                data = resp.json()
                parts = data["candidates"][0]["content"]["parts"]
                text_out = "".join(p.get("text", "") for p in parts)
                return _extract_json_object(text_out), f"primary:{model_name}"
            except Exception as exc:
                last_err = exc
                log.warning("Primary coach LLM candidate failed: %s", exc)

    raise RuntimeError(f"All primary LLM candidates failed: {last_err}")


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
                    "max_tokens": 1600,
                    "system": system_prompt,
                    "messages": messages,
                }
                if "5-5" in model_name:
                    kwargs["thinking"] = {"type": "disabled"}
                r = await client.messages.create(**kwargs)
                raw = "".join(b.text for b in r.content if getattr(b, "type", "") == "text")
                return _extract_json_object(raw), f"secondary:{model_name}"
            except Exception as exc:
                last_err = exc
                log.warning("Secondary coach LLM candidate failed: %s", exc)
    finally:
        await client.close()

    raise RuntimeError(f"All secondary LLM candidates failed: {last_err}")


def _build_context_summary(compact_context: dict[str, Any], lang: str = "kk") -> tuple[list[str], list[str]]:
    lk = normalize_lang(lang or compact_context.get("lang"))
    hr_unit = _c_pick(lk, "сағ", "ч", "h")
    prof = compact_context.get("profile") or {}
    rc = compact_context.get("recent_checkin") or {}
    labs = compact_context.get("key_labs") or {}
    restrictions = compact_context.get("active_restrictions") or []
    ml_risks = compact_context.get("ml_deficiency_risks") or {}

    why_parts: list[str] = []
    used_tags: list[str] = []
    if prof.get("daily_rhythm_title"):
        r_title = str(prof["daily_rhythm_title"])
        why_parts.append(_c_pick(lk, f"{r_title.lower()} күн ырғағы", f"{r_title.lower()} ритм дня", f"{r_title.lower()} daily rhythm"))
        used_tags.append(_c_pick(lk, f"Ырғақ: {r_title}", f"Ритм: {r_title}", f"Rhythm: {r_title}"))
    if rc.get("sleep_hours") is not None:
        sh_f = f"{float(rc['sleep_hours']):g}"
        why_parts.append(_c_pick(lk, f"ұйқы {sh_f} {hr_unit}", f"сон {sh_f} {hr_unit}", f"sleep {sh_f} {hr_unit}"))
        used_tags.append(_c_pick(lk, f"Ұйқы {sh_f} {hr_unit}", f"Сон {sh_f} {hr_unit}", f"Sleep {sh_f} {hr_unit}"))
    if rc.get("stress_state_label"):
        s_lbl = str(rc["stress_state_label"])
        why_parts.append(_c_pick(lk, f"«{s_lbl.lower()}» күйі", f"состояние «{s_lbl.lower()}»", f"stress ({s_lbl.lower()})"))
        used_tags.append(_c_pick(lk, f"Стресс: {s_lbl}", f"Стресс: {s_lbl}", f"Stress: {s_lbl}"))
    elif rc.get("stress_level_1_5") is not None:
        sl = rc["stress_level_1_5"]
        why_parts.append(_c_pick(lk, f"кернеу деңгейі {sl}/5", f"уровень напряжения {sl}/5", f"stress level {sl}/5"))
        used_tags.append(_c_pick(lk, f"Стресс {sl}/5", f"Стресс {sl}/5", f"Stress {sl}/5"))
    if rc.get("hydration_label"):
        hl = rc["hydration_label"]
        why_parts.append(_c_pick(lk, f"сұйықтық {hl}", f"жидкость {hl}", f"fluids {hl}"))
        used_tags.append(_c_pick(lk, f"Сұйықтық: {hl}", f"Жидкость: {hl}", f"Fluids: {hl}"))
    for code in LIFESTYLE_CODES:
        if code in labs:
            l_item = labs[code]
            if l_item.get("flag") != "normal":
                why_parts.append(f"{l_item['name'].lower()} {l_item['value']:g} {l_item['unit']}")
                used_tags.append(f"{l_item['name']}: {l_item['value']:g} {l_item['unit']}")
                if len(used_tags) >= 4:
                    break
    if len(used_tags) < 3:
        for code in ("FERRITIN", "VITD", "MG", "GLU", "HGB"):
            if code in labs and all(not t.startswith(f"{labs[code]['name']}:") for t in used_tags):
                l_item = labs[code]
                why_parts.append(f"{l_item['name'].lower()} {l_item['value']:g} {l_item['unit']}")
                used_tags.append(f"{l_item['name']}: {l_item['value']:g} {l_item['unit']}")
                if len(used_tags) >= 4:
                    break
    if restrictions:
        why_parts.append(_c_pick(lk, f"шектеу («{restrictions[0]}»)", f"ограничение («{restrictions[0]}»)", f"restriction ({restrictions[0]})"))
        used_tags.append(_c_pick(lk, f"Шектеу: {restrictions[0][:34]}", f"Ограничение: {restrictions[0][:34]}", f"Restriction: {restrictions[0][:34]}"))
    if not why_parts and "VITD" in ml_risks:
        pct = ml_risks["VITD"]["prob_pct"]
        why_parts.append(_c_pick(lk, f"әдеттер профилі (D дәрумені тапшылығы ықтималдығы {pct}%)", f"профиль привычек (риск дефицита вит. D {pct}%)", f"lifestyle profile (Vit D risk {pct}%)"))
        used_tags.append(_c_pick(lk, f"D дәрумені ықтималдығы: {pct}%", f"Риск вит. D: {pct}%", f"Vit D risk: {pct}%"))

    return why_parts, used_tags


def _build_deterministic_offtopic_reply(lang: str = "kk") -> dict[str, Any]:
    lk = normalize_lang(lang)
    return {
        "is_off_topic": True,
        "topic": "off_topic",
        "understood": _c_pick(
            lk,
            "Мен тек денсаулық сұрақтарымен көмектесемін: ұйқы, тамақтану, қозғалыс, стресс, әдеттер және талдауларды түсіндіру.",
            "Я помогаю только с вопросами здоровья: сном, питанием, движением, стрессом, привычками и расшифровкой анализов.",
            "I only assist with health topics: sleep, nutrition, movement, stress, habits, and lab result interpretation.",
        ),
        "why_context": "",
        "context_used": [],
        "options": [],
        "follow_up": "",
    }


def _build_clinical_marker_boundary_reply(lang: str = "kk") -> dict[str, Any]:
    lk = normalize_lang(lang)
    return {
        "is_emergency": False,
        "is_off_topic": False,
        "topic": "medical",
        "understood": _c_pick(
            lk,
            "Бауыр, бүйрек, қалқанша без, қабыну және қан ұю көрсеткіштері тұрмыстық кеңестермен немесе диетамен түзетілмейді.",
            "Показатели печени, почек, щитовидной железы, воспаления и свёртывания крови не корректируются бытовыми советами или диетой.",
            "Liver, kidney, thyroid, inflammatory, and clotting markers cannot be corrected with lifestyle tips or diet alone.",
        ),
        "why_context": _c_pick(
            lk,
            "Оларды дәрігер шағымдар мен қабылданатын дәрілерді ескере отырып бағалайды. Көрсеткіштеріңіздің қорытындысы «Талдаулар» қойындысында қолжетімді.",
            "Их оценивает врач очно с учётом самочувствия и принимаемых препаратов. Сводка по вашим показателям доступна во вкладке «Анализы».",
            "They are interpreted in person by a doctor alongside your symptoms and medications. Your biomarker summary is available in the Labs tab.",
        ),
        "context_used": [_c_pick(lk, "Клиникалық көрсеткіштер", "Клинические показатели", "Clinical markers")],
        "options": [],
        "suggestions": [],
        "follow_up": _c_pick(
            lk,
            "Бұл мәндерді маманмен бетпе-бет қабылдауда талқылаңыз.",
            "Обсудите эти значения на очном приёме со специалистом.",
            "Review these values in person with a healthcare specialist.",
        ),
        "disclaimer": "",
    }


def _build_supplements_fallback(user_text: str, compact_context: dict[str, Any], lang: str = "kk") -> dict[str, Any]:
    """Справочный ответ по безопасным формам БАДов и нюансам усвоения (kk / ru / en)."""
    lk = normalize_lang(lang or compact_context.get("lang"))
    low = (user_text or "").lower()
    labs = compact_context.get("key_labs") or {}
    _, used_tags = _build_context_summary(compact_context, lk)

    options: list[dict[str, Any]] = []
    matched_specific = False

    if any(w in low for w in ("витамин d", "витамин д", "d3", "д3", "холекальциферол", "d дәрумен", "vitamin d")) or (
        labs.get("VITD", {}).get("flag") == "low" and not any(w in low for w in ("цинк", "мырыш", "zinc", "b12", "в12", "фолат", "folate"))
    ):
        matched_specific = True
        d_info = labs.get("VITD")
        d_note = _c_pick(
            lk,
            f" (профиліңізде {d_info['value']:g} {d_info['unit']})",
            f" (в вашем профиле {d_info['value']:g} {d_info['unit']})",
            f" (your profile: {d_info['value']:g} {d_info['unit']})",
        ) if d_info else ""
        options.append({
            "title": _c_pick(lk, f"D3 дәрумені (холекальциферол){d_note}", f"Витамин D3 (холекальциферол){d_note}", f"Vitamin D3 (cholecalciferol){d_note}"),
            "description": _c_pick(
                lk,
                "Майда еритін дәрумен: құрамында пайдалы майы бар негізгі тамақпен бірге жақсы сіңеді (жұмыртқа, балық, зәйтүн немесе сары май). Күнделікті тірек — майлы балық пен күндізгі жарық.",
                "Жирорастворимый витамин: лучше усваивается в составе основного приёма пищи с жирами (яйца, рыба, оливковое или сливочное масло). В быту опорой также служат жирная рыба и регулярный дневной свет.",
                "Fat-soluble vitamin: best absorbed with a main meal containing dietary fats (eggs, fish, olive oil, or butter). Everyday anchors are fatty fish and regular daylight.",
            ),
            "category": "supplements",
        })

    if any(w in low for w in ("магни", "цитрат", "глицинат", "малат", "magnesium", "glycinate", "citrate")) or labs.get("MG", {}).get("flag") == "low":
        matched_specific = True
        mg_info = labs.get("MG")
        mg_note = _c_pick(
            lk,
            f" (профильде {mg_info['value']:g} {mg_info['unit']})",
            f" (в профиле {mg_info['value']:g} {mg_info['unit']})",
            f" (profile: {mg_info['value']:g} {mg_info['unit']})",
        ) if mg_info else ""
        options.append({
            "title": _c_pick(lk, f"Магний: цитрат, глицинат немесе малат{mg_note}", f"Магний: цитрат, глицинат или малат{mg_note}", f"Magnesium: citrate, glycinate, or malate{mg_note}"),
            "description": _c_pick(
                lk,
                "Органикалық тұздар оксидке қарағанда жұмсақ сіңеді: глицинат көбіне кешке тыныш ұйқы үшін, цитрат ас қорыту баяулығында таңдалады. Тағамдық көздері — қарақұмық, асқабақ дәні, жаңғақ және көк шөп.",
                "Органические соли усваиваются мягче оксида: глицинат чаще выбирают вечером для спокойного сна, цитрат — при склонности к вялости кишечника. В рационе магний дают гречка, тыквенные семечки, орехи и зелень.",
                "Organic forms absorb more gently than oxide: glycinate is often preferred in the evening for calm sleep, while citrate supports digestion. Food sources include buckwheat, pumpkin seeds, nuts, and leafy greens.",
            ),
            "category": "supplements",
        })

    if any(w in low for w in ("желез", "темір", "ферритин", "бисглицинат", "iron", "ferritin", "bisglycinate")) or labs.get("FERRITIN", {}).get("flag") == "low":
        matched_specific = True
        f_info = labs.get("FERRITIN")
        f_note = _c_pick(
            lk,
            f" (профильде ферритин {f_info['value']:g} {f_info['unit']})",
            f" (в профиле ферритин {f_info['value']:g} {f_info['unit']})",
            f" (profile ferritin: {f_info['value']:g} {f_info['unit']})",
        ) if f_info else ""
        options.append({
            "title": _c_pick(lk, f"Темір (хелат түрлері, мыс. бисглицинат){f_note}", f"Железо (хелатные формы, напр. бисглицинат){f_note}", f"Iron (chelated forms, e.g. bisglycinate){f_note}"),
            "description": _c_pick(
                lk,
                "С дәруменімен (көкөністер, жидектер, цитрустар) жақсы сіңеді, ал кофе, қою шай және сүт өнімдерімен нашар сіңеді — оларды 1–2 сағат алшақ ұстаған жөн. Негізгі тағамдар — сиыр еті, бауыр, құс еті, жұмыртқа және қарақұмық.",
                "Лучше усваивается в паре с витамином C (овощи, ягоды, цитрусовые) и заметно хуже — с кофе, крепким чаем и молочными продуктами, поэтому их разносят на 1–2 часа. В еде база — говядина, печень, птица, яйца и гречка.",
                "Absorbs better alongside vitamin C (vegetables, berries, citrus) and much less with coffee, strong tea, or dairy — keep them 1–2 hours apart. Key foods include beef, poultry, eggs, and buckwheat.",
            ),
            "category": "supplements",
        })

    if any(w in low for w in ("омег", "omega", "рыб", "балық", "fish")):
        matched_specific = True
        options.append({
            "title": _c_pick(lk, "Омега-3 (EPA және DHA)", "Омега-3 (EPA и DHA)", "Omega-3 (EPA & DHA)"),
            "description": _c_pick(
                lk,
                "Жақсы сіңуі мен асқазанға жайлы болуы үшін майы бар тамақпен бірге қабылданады. Тағамдық баламасы — аптасына 2 рет майлы балық (скумбрия, майшабақ, форель).",
                "Принимают во время еды с жирами для лучшего всасывания и комфортного пищеварения. Пищевая альтернатива — 2 порции жирной рыбы в неделю (скумбрия, сельдь, горбуша, форель).",
                "Taken with a fat-containing meal for better absorption and digestive comfort. Dietary equivalent — 2 servings of fatty fish per week (mackerel, herring, salmon, trout).",
            ),
            "category": "supplements",
        })

    if any(w in low for w in ("b12", "в12", "фолат", "фолиев", "фолий", "folate")):
        matched_specific = True
        options.append({
            "title": _c_pick(lk, "B12 дәрумені (метилкобаламин) және фолат (метилфолат)", "Витамин B12 (метилкобаламин) и фолат (метилфолат)", "Vitamin B12 (methylcobalamin) & folate (methylfolate)"),
            "description": _c_pick(
                lk,
                "Суда еритін дәрумендер, әдетте күннің бірінші жартысында тамақпен бірге қабылданады. Тағамдық көздері: ет, жұмыртқа, балық, сүт өнімдері (B12) және жасыл жапырақты көкөністер, бұршақ тұқымдастар (фолат).",
                "Водорастворимые витамины, которые обычно принимают в первой половине дня во время еды. В питании их дают мясо, яйца, рыба, молочные продукты (B12) и тёмная листовая зелень, бобовые (фолат).",
                "Water-soluble vitamins typically taken in the morning with food. Dietary sources include meat, eggs, fish, dairy (B12) and dark leafy greens, legumes (folate).",
            ),
            "category": "supplements",
        })

    if any(w in low for w in ("цинк", "мырыш", "пиколинат", "zinc", "picolinate")):
        matched_specific = True
        options.append({
            "title": _c_pick(lk, "Мырыш (пиколинат немесе цитрат)", "Цинк (пиколинат или цитрат)", "Zinc (picolinate or citrate)"),
            "description": _c_pick(
                lk,
                "Аш қарынға емес, тойымды тамақтан кейін жақсы көтеріледі; мырыш пен темір сіңу кезінде бәсекелесетіндіктен, оларды бірге қабылдамайды. Рационда ет, жұмыртқа және асқабақ дәнінде бар.",
                "Лучше переносится после плотного приёма пищи, а не на голодный желудок; крупные дозы цинка и железа конкурируют при всасывании, поэтому их обычно не совмещают в один приём. В рационе цинк есть в мясе, яйцах и тыквенных семечках.",
                "Better tolerated after a substantial meal rather than on an empty stomach; zinc and iron compete for absorption, so they are usually spaced apart. Food sources: meat, eggs, pumpkin seeds.",
            ),
            "category": "supplements",
        })

    if not matched_specific or len(options) < 2:
        defaults = [
            {
                "title": _c_pick(lk, "D3 дәрумені (холекальциферол)", "Витамин D3 (холекальциферол)", "Vitamin D3 (cholecalciferol)"),
                "description": _c_pick(
                    lk,
                    "Майда еритін дәрумен: майы бар тамақпен (балық, жұмыртқа, май) бірге жақсы сіңеді.",
                    "Жирорастворимый витамин: усваивается лучше с приёмом пищи, содержащим жиры (рыба, яйца, масло).",
                    "Fat-soluble vitamin: absorbs better with a meal containing healthy fats (fish, eggs, oil).",
                ),
                "category": "supplements",
            },
            {
                "title": _c_pick(lk, "Магний (цитрат немесе глицинат)", "Магний (цитрат или глицинат)", "Magnesium (citrate or glycinate)"),
                "description": _c_pick(
                    lk,
                    "Органикалық түрлері жұмсақ сіңеді; кешкі қабылдау тыныш ұйқы режимі мен бүтін дәнді өнімдермен (қарақұмық, көк шөп, дәндер) үйлеседі.",
                    "Органические формы переносятся мягче; вечерний приём часто сочетают со спокойным режимом сна и цельными продуктами (гречка, зелень, семечки).",
                    "Organic forms are gentler on digestion; evening intake pairs well with a calm bedtime routine and whole foods (buckwheat, greens, seeds).",
                ),
                "category": "supplements",
            },
            {
                "title": _c_pick(lk, "Омега-3 (EPA/DHA) және тағамдық негіз", "Омега-3 (EPA/DHA) и пищевая база", "Omega-3 (EPA/DHA) & whole-food base"),
                "description": _c_pick(
                    lk,
                    "Тамақпен бірге сіңеді; негізгі қажеттілікті скумбрия, балық, жұмыртқа және теңгерімді рацион да жақсы жабады.",
                    "Усваивается вместе с едой; базовую потребность также хорошо закрывают скумбрия, горбуша, яйца и сбалансированный рацион.",
                    "Absorbs best with food; baseline needs are also well supported by fatty fish, eggs, and balanced everyday meals.",
                ),
                "category": "supplements",
            },
        ]
        for d in defaults:
            if all(o["title"] != d["title"] for o in options):
                options.append(d)
            if len(options) >= 3:
                break

    lab_mentions = [
        f"{v['name']} {v['value']:g} {v['unit']}"
        for v in labs.values()
        if v.get("flag") != "normal"
    ]
    why_ctx = (
        _c_pick(
            lk,
            "Профиліңіздегі көрсеткіштерге (" + ", ".join(lab_mentions[:3]) + ") және нутриенттердің үйлесімділік ережелеріне сүйенемін.",
            "Опираюсь на показатели вашего профиля (" + ", ".join(lab_mentions[:3]) + ") и базовые правила совместимости нутриентов.",
            "Based on your profile markers (" + ", ".join(lab_mentions[:3]) + ") and core nutrient absorption rules.",
        )
        if lab_mentions
        else _c_pick(
            lk,
            "Ең көп зерттелген ББҚ түрлері, олардың сіңуі және тағамдық көздері бойынша базалық анықтама жиналды.",
            "Собрал базовую справку по наиболее изученным формам добавок, их усвоению и пищевым источникам.",
            "Compiled a core reference on well-studied supplement forms, absorption timing, and food sources.",
        )
    )

    return {
        "is_off_topic": False,
        "topic": "supplements",
        "understood": _c_pick(
            lk,
            "Базалық ББҚ таңдауда заттың түрі, қабылдау уақыты және тамақпен үйлесуі шешуші рөл атқарады — бұл олардың асқазанға жұмсақ әрі тиімді сіңуіне көмектеседі, ал негізгі тірек әрқашан кәдімгі рацион мен ұйқы режимі болып қалады.",
            "При выборе базовых добавок главную роль играют форма вещества, время приёма и сочетание с едой — так они усваиваются предсказуемее и мягче для ЖКТ, при этом фундаментом остаются обычный рацион и режим сна.",
            "When considering basic supplements, chemical form, timing, and food pairing matter most for steady absorption and GI comfort, while everyday nutrition and sleep remain the foundation.",
        ),
        "why_context": why_ctx,
        "context_used": used_tags[:4] or [_c_pick(lk, "ББҚ түрлері анықтамасы", "Справка по формам БАДов", "Supplement forms guide")],
        "options": options[:4],
        "follow_up": SUPPLEMENTS_CLOSING_PHRASE_I18N[lk],
    }


def _build_habits_fallback(user_text: str, compact_context: dict[str, Any], lang: str = "kk") -> dict[str, Any]:
    """Предметный разбор влияния вредных привычек на сон/показатели + способы снизить вред (kk / ru / en)."""
    lk = normalize_lang(lang or compact_context.get("lang"))
    low = (user_text or "").lower()
    rc = compact_context.get("recent_checkin") or {}
    labs = compact_context.get("key_labs") or {}
    restrictions = compact_context.get("active_restrictions") or []
    why_parts, used_tags = _build_context_summary(compact_context, lk)

    is_nicotine = any(w in low for w in ("кур", "сигарет", "вейп", "vape", "кальян", "никотин", "iqos", "айкос", "снюс", "темекі", "шылым", "smok", "nicotin", "cigar"))
    is_energy = any(w in low for w in ("энергетик", "red bull", "ред булл", "кофеин", "energy drink", "caffeine"))

    personal_links: list[str] = []
    if rc.get("sleep_hours") is not None and float(rc["sleep_hours"]) < 7.0:
        sh = f"{float(rc['sleep_hours']):g}"
        personal_links.append(_c_pick(
            lk,
            f"қазір ұйқы онсыз да қысқа ({sh} сағ), сондықтан түнгі қалпына келуге қосымша жүктеме қаттырақ сезіледі",
            f"сейчас сон уже короткий ({sh} ч), поэтому дополнительная нагрузка на ночное восстановление ощущается сильнее",
            f"your sleep is already short ({sh} h), so extra disruption to overnight recovery hits harder",
        ))
    if rc.get("stress_state") in {"high_stress", "exhaustion"}:
        personal_links.append(_c_pick(
            lk,
            "жоғары кернеу кезінде «жылдам босаңсу» әсерінен кейін келесі күні мазасыздық жиі күшейеді",
            "на фоне высокого напряжения легко возникает эффект «быстрого сброса», за которым следует откат тревожности на следующий день",
            "during high stress, a brief sense of relief is often followed by rebound tension the next day",
        ))
    if labs.get("MG", {}).get("flag") == "low":
        personal_links.append(_c_pick(
            lk,
            "профильдегі магнийдің төмендігі жүйке жүйесінің стимуляторлар мен алкогольге сезімталдығын арттырады",
            "сниженный магний в профиле усиливает чувствительность нервной системы к стимуляторам и алкоголю",
            "lower magnesium in your profile increases nervous system sensitivity to stimulants and alcohol",
        ))
    if any(labs.get(c, {}).get("flag") == "high" for c in ("GLU", "TG", "UA")):
        personal_links.append(_c_pick(
            lk,
            "глюкоза, триглицеридтер немесе зәр қышқылы жоғары болғанда тәтті сусындар мен алкоголь зат алмасуға көбірек салмақ түсіреді",
            "при сдвигах глюкозы, триглицеридов или мочевой кислоты сладкие напитки и алкоголь заметнее нагружают обмен веществ",
            "with elevated glucose, triglycerides, or uric acid, sugary drinks and alcohol add noticeably more metabolic load",
        ))
    if restrictions:
        personal_links.append(_c_pick(
            lk,
            f"сізде шектеу де белгіленген: «{restrictions[0]}»",
            f"у вас также отмечено ограничение: «{restrictions[0]}»",
            f"you also have a restriction noted: {restrictions[0]}",
        ))

    why_ctx = (
        _c_pick(lk, "Профиліңіз бойынша: ", "По вашему профилю: ", "For your profile: ") + "; ".join(personal_links[:2]) + "."
        if personal_links
        else (
            _c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ") + ", ".join(why_parts[:3]) + "."
            if why_parts
            else _c_pick(lk, "Талдау ұйқы мен қалпына келу физиологиясына сүйенеді.", "Разбор опирается на физиологию сна и восстановления.", "Based on sleep and recovery physiology.")
        )
    )

    if is_nicotine:
        return {
            "is_off_topic": False,
            "topic": "habits",
            "understood": _c_pick(
                lk,
                "Никотин стимулятор ретінде әсер етеді: тамыр соғысын жиілетіп, ұйықтап кетуді кешіктіреді, ал түнде жеңіл тарту әсері ұйқыны үстіртін етеді. 1–2 сағаттан кейін кернеу деңгейі әдетте бұрынғыдан да жоғары оралады.",
                "Никотин действует как стимулятор: он повышает пульс, сужает сосуды и задерживает засыпание, а ночью лёгкий синдром отмены делает сон более поверхностным. Спустя 1–2 часа после перекура уровень напряжения обычно возвращается выше исходного.",
                "Nicotine acts as a stimulant: it elevates heart rate, delays sleep onset, and overnight withdrawal fragments deep sleep. Within 1–2 hours, baseline tension typically rebounds higher than before.",
            ),
            "why_context": why_ctx,
            "context_used": used_tags[:4] or [_c_pick(lk, "Әдеттердің ұйқыға әсері", "Влияние привычек на сон", "Habits & sleep impact")],
            "options": [
                {
                    "title": _c_pick(lk, "Ұйқыдан кемінде 2–3 сағат бұрын никотинді тоқтату", "Убрать никотин минимум за 2–3 часа до сна", "Cut off nicotine 2–3 hours before bed"),
                    "description": _c_pick(
                        lk,
                        "Толық бас тартпаған күннің өзінде соңғы рет қолдануды ертерек уақытқа ауыстыру ұйқы тереңдігі мен таңғы тамыр соғысын айтарлықтай жақсартады.",
                        "Даже если пока не отказываетесь полностью, перенос последнего перекура на более раннее время заметно улучшает глубину сна и утренний пульс.",
                        "Even before quitting completely, moving your last nicotine use earlier noticeably improves sleep depth and resting heart rate.",
                    ),
                    "category": "habits",
                },
                {
                    "title": _c_pick(lk, "Триггер мен үзіліс әдетін бөлу", "Разделить триггер и ритуал паузы", "Separate the craving from the break ritual"),
                    "description": _c_pick(
                        lk,
                        "Ми көбіне никотинді емес, экраннан 5 минутқа алыстап, ортаны ауыстыруды күтеді. Дәл сол қысқа үзілісті бір стақан сумен немесе таза ауаға шығумен сақтап қалыңыз.",
                        "Часто мозг ждёт не сам никотин, а 5-минутный выход из-за экрана и смену обстановки. Сохраните саму короткую паузу с выходом в коридор или стаканом воды.",
                        "Often your brain wants the 5-minute screen break and change of scenery more than nicotine itself. Keep the short break with a glass of water or brief walk.",
                    ),
                    "category": "habits",
                },
                {
                    "title": _c_pick(lk, "10 минут кідірту ережесі", "Правило задержки 10 минут", "The 10-minute delay rule"),
                    "description": _c_pick(
                        lk,
                        "Қатты тартылу шыңы 3–5 минутқа созылады. 10 минутқа шегеріп, бірнеше баяу дем шығару күндізгі жиілікті біртіндеп азайтуға көмектеседі.",
                        "Пик острой тяги длится 3–5 минут. Отложив перекур на 10 минут и сделав несколько глубоких выдохов, проще постепенно сократить число эпизодов за день.",
                        "Peak urge waves last 3–5 minutes. Delaying by 10 minutes with a few slow exhales makes it much easier to cut down daily frequency.",
                    ),
                    "category": "habits",
                },
            ],
            "follow_up": "",
        }

    if is_energy:
        return {
            "is_off_topic": False,
            "topic": "habits",
            "understood": _c_pick(
                lk,
                "Энергетиктерде кофеиннің жоғары дозасы мен жылдам қант қатар болады: бастапқыда аденозинді бөгеу арқылы қысқа сергектік береді, ал 2–4 сағаттан кейін күштің күрт төмендеуіне және мазасыздыққа әкеледі. Кофеиннің жартылай шығарылу уақыты 5–7 сағат, сондықтан күндізгі банка түнгі терең ұйқыға кедергі келтіреді.",
                "Энергетики сочетают высокую дозу кофеина и быстрый сахар: сначала дают короткий всплеск бодрости за счёт блокировки аденозина, а через 2–4 часа приводят к резкому спаду сил и тревожности. Период полувыведения кофеина составляет 5–7 часов, поэтому дневная банка мешает глубокому сну ночью.",
                "Energy drinks combine high caffeine with fast sugar: they mask fatigue briefly by blocking adenosine, then trigger a sharp energy crash and jitteriness 2–4 hours later. With caffeine's 5–7 hour half-life, an afternoon can disrupts deep sleep at night.",
            ),
            "why_context": why_ctx,
            "context_used": used_tags[:4] or [_c_pick(lk, "Ұйқы және стимуляторлар", "Сон и стимуляторы", "Sleep & stimulants")],
            "options": [
                {
                    "title": _c_pick(lk, "Кофеин шегі — 14:00-ге дейін", "Жёсткое окно кофеина до 14:00", "Hard caffeine cutoff at 2:00 PM"),
                    "description": _c_pick(
                        lk,
                        "Түстен кейін энергетиктер мен қою кофені тоқтату — «ұйқы қанбады — энергетик іштім — тағы нашар ұйықтадым» шеңберін үзудің ең жылдам жолы.",
                        "Отказ от энергетиков и крепкого кофе во второй половине дня — самый быстрый способ разорвать цикл «не выспался — выпил энергетик — снова плохо спал».",
                        "Cutting out energy drinks and strong coffee after 2 PM is the fastest way to break the poor-sleep → stimulant → poor-sleep loop.",
                    ),
                    "category": "habits",
                },
                {
                    "title": _c_pick(lk, "Ақуызды тіскебасар мен суға алмастыру", "Замена на плотный белковый перекус и воду", "Swap for water and a protein snack"),
                    "description": _c_pick(
                        lk,
                        "Күндізгі ұйқышылдық көбіне қант деңгейінің төмендеуімен немесе сусызданумен байланысты. Таза су мен толыққанды тамақ жүрек қағысын жиілетпей бірқалыпты энергия береді.",
                        "Дневная сонливость часто связана с провалом сахара или обезвоживанием. Вода и нормальный приём пищи дают ровную энергию без тахикардии.",
                        "Afternoon slumps often stem from dehydration or a blood-sugar dip. Plain water and a balanced snack restore steady focus without a racing pulse.",
                    ),
                    "category": "habits",
                },
                {
                    "title": _c_pick(lk, "Күрт тоқтатпай, біртіндеп азайту", "Плавное снижение вместо резкого обрыва", "Step down gradually"),
                    "description": _c_pick(
                        lk,
                        "Егер күн сайын ішсеңіз, бас ауыруын болдырмау үшін алдымен кәдімгі шайға немесе таңертең бір шыны кофеге көшіңіз.",
                        "Если вы пьёте их каждый день, перейдите сначала на обычный чай или одну чашку кофе утром, чтобы избежать головной боли отмены.",
                        "If you drink them daily, transition first to regular tea or one morning coffee to avoid withdrawal headaches.",
                    ),
                    "category": "habits",
                },
            ],
            "follow_up": "",
        }

    return {
        "is_off_topic": False,
        "topic": "habits",
        "understood": _c_pick(
            lk,
            "Алкоголь тыныштандырғыш ретінде ұйықтап кетуді тездеткенімен, ұйқы сапасын нашарлатады: REM-фазасын басады, түнгі тамыр соғысын жиілетеді және түннің екінші жартысында этанол ыдырай бастағанда жиі оянуға әкеледі. Сонымен бірге ол сұйықтық пен магнийдің жоғалуын күшейтіп, таңертең шаршау мен фондық кернеуді арттырады.",
            "Алкоголь действительно ускоряет засыпание как седатик, но затем ухудшает само качество сна: подавляет REM-фазу, повышает ночной пульс и провоцирует фрагментированный сон с ранними пробуждениями во второй половине ночи, когда продукты распада этанола начинают выводиться. Кроме того, он усиливает потерю жидкости и магния, из-за чего утром выше усталость и фоновое напряжение.",
            "Alcohol may help you fall asleep faster as a sedative, but it degrades sleep architecture: it suppresses REM sleep, raises overnight heart rate, and causes fragmented sleep with early awakenings in the second half of the night as ethanol clears. It also increases fluid and magnesium loss, leaving you more fatigued and tense the next morning.",
        ),
        "why_context": why_ctx,
        "context_used": used_tags[:4] or [_c_pick(lk, "Алкоголь, ұйқы және қалпына келу", "Алкоголь, сон и восстановление", "Alcohol, sleep & recovery")],
        "options": [
            {
                "title": _c_pick(lk, "Ішуді шешсеңіз, зиянды азайту жолдары", "Снижение вреда, если всё же решили выпить", "Harm reduction if you choose to drink"),
                "description": _c_pick(
                    lk,
                    "Ұйқыдан кемінде 3–4 сағат бұрын аяқтаңыз, аш қарынға ішпеңіз (ақуыз бен күрделі көмірсулар сіңуді баяулатады) және «1 порция алкоголь = 1 толық стақан таза су» ережесін ұстаныңыз.",
                    "Заканчивайте минимум за 3–4 часа до сна, не пейте на голодный желудок (белок и сложные углеводы замедляют всасывание) и держите правило «1 порция алкоголя = 1 полный стакан обычной воды».",
                    "Finish at least 3–4 hours before bed, avoid drinking on an empty stomach (protein and complex carbs slow absorption), and pair every drink with a full glass of plain water.",
                ),
                "category": "habits",
            },
            {
                "title": _c_pick(lk, "Шаршауды кешкі ритуалдан бөлу", "Отделить усталость от вечернего ритуала", "Separate decompression from the drink ritual"),
                "description": _c_pick(
                    lk,
                    "Көбіне жұмыстан кейінгі алғашқы 30 минутта «күн аяқталды» деген белгі ретінде тартылады. Бұл сәтті физикалық түрде ауыстырыңыз: жылы душ, үй киімін ауыстыру, 15 минут тыныштық немесе қысқа серуен.",
                    "Чаще всего тянет к бокалу в первые 30 минут после завершения работы как к сигналу «день окончен». Переключите этот момент физически: тёплый душ, переодевание в домашнюю одежду, 15 минут тишины или прогулка.",
                    "The urge usually peaks in the first 30 minutes after work as a signal that the day is over. Anchor that transition physically: a warm shower, changing clothes, 15 quiet minutes, or a short walk.",
                ),
                "category": "habits",
            },
            {
                "title": _c_pick(lk, "Дәмі бойынша нақты балама сусын", "Рабочая замена самого напитка по вкусу", "A satisfying non-alcoholic swap"),
                "description": _c_pick(
                    lk,
                    "Әдеттегі қимылды сақтау үшін үйде тәтті емес, айқын дәмді балама ұстаңыз — 0% алкогольсіз сыра, лимон мен розмарин қосылған газдалған минералды су немесе қантсыз салқын каркаде.",
                    "Чтобы не ломать привычный жест, держите дома безалкогольную замену со сложным, не приторным вкусом — безалкогольное пиво 0%, газированную минералку с лимоном и розмарином или холодный каркаде без сахара.",
                    "Keep a crisp, non-sweet alternative on hand to preserve the evening ritual — 0% non-alcoholic beer, sparkling mineral water with lemon and rosemary, or unsweetened iced hibiscus tea.",
                ),
                "category": "habits",
            },
        ],
        "follow_up": "",
    }


def _build_medical_fallback(user_text: str, compact_context: dict[str, Any], lang: str = "kk") -> dict[str, Any]:
    lk = normalize_lang(lang or compact_context.get("lang"))
    _, used_tags = _build_context_summary(compact_context, lk)
    return {
        "is_off_topic": False,
        "topic": "medical",
        "understood": _c_pick(
            lk,
            "Дәрілік препараттарды, олардың нақты дозаларын таңдау және айқын симптомдарды бағалау тек дәрігермен бетпе-бет жүргізілуі тиіс — ассистент диагноз қоймайды және дәрі тағайындамайды.",
            "Подбор лекарственных препаратов, их точных дозировок и оценку выраженных симптомов безопасно проводить только очно с врачом — ассистент не ставит диагнозы и не назначает медикаментозное лечение.",
            "Selecting medications, exact dosages, and evaluating pronounced symptoms must be done in person with a doctor — this assistant does not diagnose conditions or prescribe medication.",
        ),
        "why_context": _c_pick(
            lk,
            "Қабылдау тиімді өтуі үшін симптомдардың қашан басталғанын, оларды не күшейтетінін және жақында қандай талдаулар тапсырылғанын жазып алған пайдалы.",
            "Чтобы визит был продуктивным, полезно зафиксировать, когда появились симптомы, что их усиливает и какие анализы сдавались недавно.",
            "To make your visit productive, jot down when symptoms started, what triggers them, and any recent lab results.",
        ),
        "context_used": used_tags[:3] or [_c_pick(lk, "Медициналық қауіпсіздік", "Медицинская безопасность", "Medical safety")],
        "options": [
            {
                "title": _c_pick(lk, "Дәрігер қабылдауына фактілерді дайындау", "Подготовить факты для очного приёма", "Prepare key facts for your visit"),
                "description": _c_pick(
                    lk,
                    "Негізгі шағымдарды, симптомдар ұзақтығын және қазір қабылдап жүрген барлық құралдар тізімін жазып алыңыз.",
                    "Выпишите основные жалобы, длительность симптомов и список всех принимаемых сейчас средств.",
                    "Note your main symptoms, how long they have lasted, and a list of everything you currently take.",
                ),
                "category": "stress",
            },
            {
                "title": _c_pick(lk, "Рецептілік дәрілерді өз бетінше бастамау", "Не начинать рецептурные препараты самостоятельно", "Avoid self-starting prescription drugs"),
                "description": _c_pick(
                    lk,
                    "Антибиотиктерді немесе дозаларды өз бетінше таңдау клиникалық көріністі бұрмалап, жанама әсерлерді күшейтуі мүмкін.",
                    "Самостоятельный подбор антибиотиков или дозировок может смазать картину и усилить побочные эффекты.",
                    "Self-prescribing antibiotics or doses can mask the underlying picture and increase side effects.",
                ),
                "category": "stress",
            },
        ],
        "follow_up": _c_pick(
            lk,
            "Симптомдар мен емдеу схемасын емдеуші дәрігермен талқылаңыз.",
            "Обсудите симптомы и схему терапии с лечащим врачом.",
            "Discuss your symptoms and treatment plan with your physician.",
        ),
    }


def _build_deterministic_fallback(
    user_text: str,
    craving_code: str | None,
    compact_context: dict[str, Any],
    intent: str,
    lang: str = "kk",
) -> tuple[dict[str, Any], str]:
    """Локальный контекстный движок (kk / ru / en)."""
    lk = normalize_lang(lang or compact_context.get("lang"))
    if intent == "off_topic":
        return _build_deterministic_offtopic_reply(lk), "deterministic:off_topic"

    if intent == "supplements":
        return _build_supplements_fallback(user_text, compact_context, lk), "deterministic:supplements"

    if intent == "habits":
        return _build_habits_fallback(user_text, compact_context, lk), "deterministic:habits"

    if intent == "medical":
        return _build_medical_fallback(user_text, compact_context, lk), "deterministic:medical"

    why_parts, used_tags = _build_context_summary(compact_context, lk)
    today_facts = compact_context.get("today_facts") or {}
    hydration_sufficient = bool(today_facts.get("hydration_sufficient"))
    short_sleep_and_stress = bool(today_facts.get("short_sleep_and_high_stress"))
    restrictions = compact_context.get("active_restrictions") or []

    if short_sleep_and_stress and intent in {"sleep", "stress", "wellbeing"}:
        return (
            {
                "is_off_topic": False,
                "topic": "sleep",
                "understood": _c_pick(
                    lk,
                    "Қысқа ұйқы мен жоғары кернеу кезінде бүгінгі басты басымдық — артық жүктемені азайту, қарапайым жылы кешкі ас ішу және ұйқыға ертерек дайындалу.",
                    "При коротком сне и высоком напряжении главный приоритет на сегодня — снизить лишнюю нагрузку, спокойно поужинать тёплой простой едой и раньше перейти ко сну.",
                    "With short sleep and high stress, today's top priority is easing extra workload, having a simple warm dinner, and heading to bed earlier.",
                ),
                "why_context": (
                    _c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ")
                    + ", ".join(why_parts[:3])
                    + (
                        _c_pick(lk, "; сұйықтық көлемі жеткілікті.", "; объём жидкости уже достаточный.", "; fluid intake is already sufficient.")
                        if hydration_sufficient
                        else "."
                    )
                    if why_parts
                    else _c_pick(lk, "Қазір қосымша жүктеме емес, жүйке жүйесін қалпына келтіру маңызды.", "Сейчас важно восстановление нервной системы, а не дополнительные нагрузки.", "Right now nervous system recovery matters more than extra workload.")
                ),
                "context_used": used_tags or [_c_pick(lk, "Қалпына келу және ұйқы", "Восстановление и сон", "Recovery & sleep")],
                "options": [
                    {
                        "title": _c_pick(lk, "Ұйқыдан 30 минут бұрын жарықты азайту және экрансыз үзіліс", "Приглушённый свет и пауза от экранов за 30 минут до сна", "Dim lights and pause screens 30 min before bed"),
                        "description": _c_pick(
                            lk,
                            "Көру стимуляциясын азайтып, жүйке жүйесінің тынығу режиміне ауысуына көмектеседі.",
                            "Снижает зрительную стимуляцию и помогает нервной системе переключиться на отдых.",
                            "Lowers visual stimulation and helps your nervous system shift into rest mode.",
                        ),
                        "category": "sleep",
                    },
                    {
                        "title": _c_pick(lk, "Ұзартылған дем шығарумен тыныс алу (3 минут)", "Спокойное дыхание с удлинённым выдохом (3 минуты)", "Slow exhale breathing (3 minutes)"),
                        "description": _c_pick(
                            lk,
                            "4 есепке дем алып, 6 есепке баяу дем шығару тамыр соғысын жұмсақ баяулатады.",
                            "Вдох на 4 счёта и медленный выдох на 6 счётов мягко замедляют пульс.",
                            "Inhale for 4 counts and exhale slowly for 6 counts to gently lower your heart rate.",
                        ),
                        "category": "stress",
                    },
                    {
                        "title": _c_pick(lk, "Жылы душ және бөлмені желдету", "Тёплый душ и проветривание комнаты", "Warm shower & cool fresh room air"),
                        "description": _c_pick(
                            lk,
                            "Жылы душтан кейін дене температурасының бірқалыпты төмендеуі ұйықтап кетуді жеңілдетеді.",
                            "Плавное снижение температуры тела после тёплого душа ускоряет засыпание.",
                            "The gentle drop in body temperature after a warm shower helps you fall asleep faster.",
                        ),
                        "category": "sleep",
                    },
                ],
                "follow_up": "",
            },
            "deterministic:recovery_combo",
        )

    if intent == "borderline_screen_recovery":
        return (
            {
                "is_off_topic": False,
                "topic": "sleep",
                "understood": _c_pick(
                    lk,
                    "Стреске қарсы фильм немесе сериал таңдап бермеймін: экран жарығы мен қарқынды сюжет жүйке жүйесін сергітіп, ұйықтап кетуді кейінге шегереді.",
                    "Подбирать фильмы или сериалы от стресса не буду: свет экрана и динамичный сюжет поддерживают возбуждение нервной системы и сдвигают засыпание.",
                    "I will skip recommending movies or shows for stress: screen light and fast-paced plots keep your nervous system alert and delay sleep.",
                ),
                "why_context": (
                    _c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ")
                    + ", ".join(why_parts[:3])
                    + _c_pick(lk, ": ұйқыдан жарты сағат бұрын экран жарығын азайту кернеуді жылдам түсіреді.", ": снижение яркости экрана за полчаса до сна поможет быстрее сбросить напряжение.", ": lowering screen brightness 30 minutes before bed helps tension drop faster.")
                    if why_parts
                    else _c_pick(lk, "Кешке визуалды стимулдарды азайтып, ағзаны тыныш демалысқа ауыстырған пайдалы.", "Вечером полезнее снизить поток визуальных стимулов и перевести организм в спокойный режим отдыха.", "Reducing visual stimulation in the evening helps shift your body into restful recovery.")
                ),
                "context_used": used_tags or [_c_pick(lk, "Кешкі қалпына келу", "Вечернее восстановление", "Evening recovery")],
                "options": [
                    {
                        "title": _c_pick(lk, "Бәсең жарық және жаңалықтар таспасынсыз 20 минут", "Приглушённый свет и 20 минут без ленты новостей", "Dim lighting & 20 minutes off feeds"),
                        "description": _c_pick(
                            lk,
                            "Телефонды төсектен алысырақ қойып, жылы бәсең шам қалдырыңыз.",
                            "Отложите телефон дальше от кровати и оставьте неяркую тёплую лампу.",
                            "Keep your phone away from bed and use a soft warm lamp instead.",
                        ),
                        "category": "sleep",
                    },
                    {
                        "title": _c_pick(lk, "Жылы душ және ертеңгі істерді қысқаша жазу", "Тёплый душ и короткая запись дел на завтра", "Warm shower & quick tomorrow list"),
                        "description": _c_pick(
                            lk,
                            "Ойларды қағазға түсіру ұйқы алдында тапсырмаларды қайта-қайта ойлауды азайтады.",
                            "Перенос мыслей на бумагу уменьшает прокручивание задач перед сном.",
                            "Writing tasks down clears mental loops before you lie down.",
                        ),
                        "category": "stress",
                    },
                ],
                "follow_up": "",
            },
            "deterministic:borderline_sleep",
        )

    if intent == "nutrition_recipe":
        restr_note = _c_pick(lk, f" Шектеуіңіз ескерілді: «{restrictions[0]}».", f" Учтено ваше ограничение: «{restrictions[0]}».", f" Considering your restriction: {restrictions[0]}.") if restrictions else ""
        return (
            {
                "is_off_topic": False,
                "topic": "nutrition",
                "understood": _c_pick(
                    lk,
                    "Қарапайым азық-түліктен 10–15 минутта дайындалатын екі үйдегі нұсқа:\n\n"
                    "1. Қызанақ, пияз және ірімшік қосылған қуырылған жұмыртқа: туралған пияз бен 1 қызанақты табада 3–4 минут бұқтырып, 2 жұмыртқа жарыңыз, қақпағын жауып 3 минут пісіріп, үккіштен өткен ірімшік пен көк шөп себіңіз.\n\n"
                    "2. Бұқтырылған тауық еті мен көкөністер қосылған қарақұмық: жарты стақан қарақұмықты қайнатыңыз, қатар табада тауық кесектерін сәбіз бен пиязбен 10–12 минут бұқтырып, жаңа қиярмен бірге ұсыныңыз.",
                    "Вот два простых домашних варианта из обычных продуктов на 10–15 минут:\n\n"
                    "1. Яичница с помидором, луком и сыром: слегка потушите нарезанный лук и 1 помидор на сковороде 3–4 минуты, вбейте 2 яйца, накройте крышкой на 3 минуты и посыпьте ломтиком тёртого сыра с зеленью.\n\n"
                    "2. Гречка с тушёной курицей и овощами: отварите полстакана гречки, а параллельно потушите кусочки курицы с тёртой морковью и луком под крышкой 10–12 минут, соедините на тарелке со свежим огурцом.",
                    "Here are two simple 10–15 minute home dinners using everyday groceries:\n\n"
                    "1. Tomato, onion & cheese skillet eggs: sauté chopped onion and 1 diced tomato for 3–4 minutes, crack in 2 eggs, cover for 3 minutes, and top with a little grated cheese and herbs.\n\n"
                    "2. Buckwheat with braised chicken & vegetables: simmer half a cup of buckwheat while cooking diced chicken with grated carrot and onion covered for 10–12 minutes; serve with fresh cucumber.",
                ),
                "why_context": (
                    (_c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ") + ", ".join(why_parts[:3]) + "." if why_parts else _c_pick(lk, "Күрделі ингредиентсіз қарапайым әрі қолжетімді тағамдар.", "Простые бюджетные блюда без сложных ингредиентов.", "Simple, budget-friendly dishes without exotic ingredients."))
                    + restr_note
                ),
                "context_used": used_tags or [_c_pick(lk, "Қарапайым үй тағамдары", "Простые домашние блюда", "Simple home meals")],
                "options": [],
                "follow_up": FOOD_CLOSING_PHRASE_I18N[lk],
            },
            "deterministic:nutrition_recipe",
        )

    if intent == "nutrition":
        restr_note = _c_pick(lk, f" Шектеуіңіз ескерілді («{restrictions[0]}»).", f" С учётом вашего ограничения («{restrictions[0]}»).", f" Factoring in your restriction ({restrictions[0]}).") if restrictions else ""
        return (
            {
                "is_off_topic": False,
                "topic": "nutrition",
                "understood": _c_pick(
                    lk,
                    "Күні бойы энергия бірқалыпты болуы үшін қарапайым тәрелке қағидасы жақсы жұмыс істейді: ақуыз көзі (жұмыртқа, тауық, балық, сүзбе), дәнді гарнир немесе картоп және жаңа көкөніс порциясы.",
                    "Для стабильной энергии в течение дня лучше всего работает простая тарелка: понятный источник белка (яйца, курица, рыба, творог), гарнир из крупы или картофеля и порция свежих овощей.",
                    "For steady daytime energy, a simple balanced plate works best: a clear protein source (eggs, chicken, fish, cottage cheese), a grain or potato side, and fresh vegetables.",
                ),
                "why_context": (
                    (_c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ") + ", ".join(why_parts[:3]) + "." if why_parts else _c_pick(lk, "Күнделікті тамақтанудың базалық бағдарлары.", "Базовые ориентиры повседневного питания.", "Core everyday nutrition principles."))
                    + restr_note
                ),
                "context_used": used_tags or [_c_pick(lk, "Тамақтану және рацион", "Питание и рацион", "Nutrition & meals")],
                "options": [
                    {
                        "title": _c_pick(lk, "Әр негізгі тамақта ақуыз болуы", "Белок в каждом основном приёме пищи", "Protein in every main meal"),
                        "description": _c_pick(
                            lk,
                            "Кешке тәттіге күрт тартылмай, ұзақ уақыт бірқалыпты тоқтық сақтауға көмектеседі.",
                            "Помогает дольше сохранять ровную сытость без резкой тяги к сладкому вечером.",
                            "Supports steady satiety and prevents sharp evening sweet cravings.",
                        ),
                        "category": "nutrition",
                    },
                    {
                        "title": _c_pick(lk, "Көкөністер мен көк шөппен үйлестіру", "Сочетание с овощами и зеленью", "Pair with vegetables & greens"),
                        "description": _c_pick(
                            lk,
                            "Жасұнық пен С дәрумені ас қорытуды және тағамнан темірдің сіңуін қолдайды.",
                            "Клетчатка и витамин C поддерживают пищеварение и усвоение железа из еды.",
                            "Fiber and vitamin C support digestion and dietary iron absorption.",
                        ),
                        "category": "nutrition",
                    },
                    {
                        "title": _c_pick(lk, "Кофе мен қою шайды негізгі тамақтан бөлек ішу", "Разносить кофе и крепкий чай с основной едой", "Space coffee & strong tea from meals"),
                        "description": _c_pick(
                            lk,
                            "Түскі астан кейін 40–60 минут үзіліс таниндердің темір сіңуіне әсерін азайтады.",
                            "Пауза 40–60 минут после обеда снижает влияние танинов на усвоение железа.",
                            "A 40–60 minute gap after meals reduces tannin interference with iron absorption.",
                        ),
                        "category": "nutrition",
                    },
                ],
                "follow_up": FOOD_CLOSING_PHRASE_I18N[lk],
            },
            "deterministic:nutrition",
        )

    if intent == "activity":
        return (
            {
                "is_off_topic": False,
                "topic": "activity",
                "understood": _c_pick(
                    lk,
                    "Ұзақ уақыт бір қалыпта отырғанда мойын, иық белдеуі және арқаның кеуде бөлігінің бұлшықеттері тез шаршайды.",
                    "При долгой статической позе быстрее всего устают мышцы шеи, плечевого пояса и грудного отдела спины.",
                    "During long desk sessions, muscles in the neck, shoulders, and upper back fatigue fastest.",
                ),
                "why_context": (
                    _c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ")
                    + ", ".join(why_parts[:3])
                    + _c_pick(lk, ": жүктеме жұмсақ әрі күрт қимылсыз болуы тиіс.", ": нагрузка должна оставаться мягкой и без резких рывков.", ": keep movement smooth and low-impact.")
                    if why_parts
                    else _c_pick(lk, "Бірнеше минуттық баяу қозғалыс отырықшы кернеуді басады.", "Несколько минут плавного движения снимут статическое напряжение.", "A few minutes of gentle mobility will release static stiffness.")
                ),
                "context_used": used_tags or [_c_pick(lk, "Қозғалыс және сергіту", "Движение и разгрузка", "Movement & mobility")],
                "options": [
                    {
                        "title": _c_pick(lk, "Жауырынды баяу жақындату және иық айналдыру (2 минут)", "Плавное сведение лопаток и круги плечами (2 минуты)", "Gentle shoulder rolls & scapular squeeze (2 min)"),
                        "description": _c_pick(
                            lk,
                            "Иықты құлаққа көтермей, бірқалыпты тыныспен артқа және төмен қарай 8–10 баяу айналым жасаңыз.",
                            "8–10 медленных кругов плечами назад и вниз с ровным дыханием без подъёма плеч к ушам.",
                            "8–10 slow backward shoulder rolls while breathing steadily, keeping shoulders relaxed away from your ears.",
                        ),
                        "category": "activity",
                    },
                    {
                        "title": _c_pick(lk, "Кеуде бөлігін жұмсақ ашу (2 минут)", "Мягкое раскрытие грудного отдела (2 минуты)", "Gentle chest & upper-back opener (2 min)"),
                        "description": _c_pick(
                            lk,
                            "Алақанды белге қойып, тыныш дем алғанда кеудені алға қарай 10 секундқа баяу созыңыз, 4–5 қайталау.",
                            "Ладони на пояснице, на спокойном вдохе плавно потяните грудную клетку вперёд на 10 секунд, 4–5 повторов.",
                            "Place hands on your lower back, inhale gently and open your chest forward for 10 seconds, 4–5 reps.",
                        ),
                        "category": "activity",
                    },
                    {
                        "title": _c_pick(lk, "Телефонсыз 5 минуттық қысқа жүріс", "Короткая ходьба 5 минут без телефона", "5-minute screen-free walk"),
                        "description": _c_pick(
                            lk,
                            "Ұзақ отырғаннан кейін бел мен аяқтағы қан айналымын қалпына келтіреді.",
                            "Восстанавливает кровоток в пояснице и ногах после долгого сидения.",
                            "Restores circulation in your lower back and legs after long sitting.",
                        ),
                        "category": "activity",
                    },
                ],
                "follow_up": "",
            },
            "deterministic:activity",
        )

    return (
        {
            "is_off_topic": False,
            "topic": intent if intent in {"sleep", "stress"} else "wellbeing",
            "understood": _c_pick(
                lk,
                "Ұйқы жетіспеушілігі мен жиналған кернеу кезінде күннің бірқалыпты қарқыны, экрансыз қысқа үзілістер және ертерек тыныш ұйқыға жату ең жақсы нәтиже береді.",
                "При недосыпе и накопленном напряжении лучше всего работают ровный темп дня, короткие паузы без экрана и более ранний спокойный отход ко сну.",
                "During short sleep and accumulated stress, a steady daytime pace, brief screen-free pauses, and an earlier calm bedtime work best.",
            ),
            "why_context": (
                _c_pick(lk, "Ескерілді: ", "Учтены ", "Factored in: ") + ", ".join(why_parts[:3]) + "."
                if why_parts
                else _c_pick(lk, "Жарық, тыныс алу және демалыстың тыныш режимі хал-жағдайды теңестіруге көмектеседі.", "Спокойный режим освещения, дыхания и отдыха помогает выровнять самочувствие.", "A calm light, breathing, and rest routine helps steady your wellbeing.")
            ),
            "context_used": used_tags or [_c_pick(lk, "Қалпына келу режимі", "Режим восстановления", "Recovery routine")],
            "options": [
                {
                    "title": _c_pick(lk, "Ұйқыдан 30 минут бұрын экрансыз үзіліс", "Пауза от экранов за 30 минут до сна", "30-minute screen pause before bed"),
                    "description": _c_pick(
                        lk,
                        "Ұйқы алдында жүйке жүйесін қоздырмау үшін жарықты бәсеңдетіп, жаңалықтар таспасын жабыңыз.",
                        "Приглушите свет и уберите ленту новостей, чтобы не стимулировать нервную систему перед сном.",
                        "Dim lighting and close news feeds so your nervous system can unwind before sleep.",
                    ),
                    "category": "sleep",
                },
                {
                    "title": _c_pick(lk, "2–3 минутқа 4–6 тыныс алу", "Дыхание 4–6 на 2–3 минуты", "4–6 breathing for 2–3 minutes"),
                    "description": _c_pick(
                        lk,
                        "Ұзартылған байыпты дем шығару тамыр соғысы мен денедегі кернеуді жұмсақ түсіреді.",
                        "Удлинённый спокойный выдох мягко снижает частоту пульса и телесное напряжение.",
                        "A longer, gentle exhale softly reduces heart rate and physical tension.",
                    ),
                    "category": "stress",
                },
                {
                    "title": _c_pick(lk, "Жатын бөлмені желдету және тұрақты ояну уақыты", "Проветривание спальни и ровное время подъёма", "Cool bedroom air & consistent wake time"),
                    "description": _c_pick(
                        lk,
                        "Бөлмедегі салқын ауа мен тұрақты кесте терең ұйқы фазаларының сапасын қолдайды.",
                        "Прохладный воздух в комнате и стабильный режим поддерживают качество глубоких фаз сна.",
                        "Cool fresh air and a consistent wake time support deeper restorative sleep stages.",
                    ),
                    "category": "sleep",
                },
            ],
            "follow_up": "",
        },
        f"deterministic:{intent}",
    )


def _clean_tone(raw: Any, allow_doctor: bool = True, preserve_newlines: bool = False) -> str:
    """Приводит строку к спокойному взрослому стилю без '!', смайликов, калорий, дозировок, ссылок и имён моделей."""
    t = str(raw or "").strip()
    if not t:
        return ""
    t = EMOJI_RE.sub("", t)
    t = URL_RE.sub("", t)
    t = MODEL_NAMES_RE.sub("MedLab", t)
    t = CALORIE_RE.sub("", t)
    t = DOSAGE_RE.sub("", t)
    t = CHAT_PLEASANTRY_RE.sub("", t)
    t = FILLER_INTRO_RE.sub("", t)
    if not allow_doctor:
        t = DOCTOR_SENTENCE_RE.sub(" ", t)
    t = re.sub(r"!+", ".", t)
    t = re.sub(r"\.\s*\.", ".", t)
    t = re.sub(r"\.{2,}", ".", t)
    if preserve_newlines:
        lines = []
        for ln in t.splitlines():
            clean_ln = re.sub(r"[ \t]{2,}", " ", ln).strip(" ,;—–-")
            if clean_ln:
                if clean_ln[0].islower():
                    clean_ln = clean_ln[0].upper() + clean_ln[1:]
                lines.append(clean_ln)
        t = "\n\n".join(lines)
    else:
        t = re.sub(r"\s{2,}", " ", t).strip(" ,;—–-")
        if t and t[0].islower():
            t = t[0].upper() + t[1:]
    return t


def sanitize_coach_payload(
    raw_payload: dict[str, Any],
    compact_context: dict[str, Any],
    user_text: str = "",
    craving_code: str | None = None,
    intent: str = "wellbeing",
    lang: str = "kk",
) -> dict[str, Any]:
    """
    Жёсткая пост-проверка ответа кодом (kk / ru / en).
    """
    lk = normalize_lang(lang or compact_context.get("lang"))
    allow_doctor_in_body = _needs_doctor_referral(user_text, compact_context, intent=intent)
    is_off_topic = intent == "off_topic" or bool(raw_payload.get("is_off_topic"))
    if intent in {
        "nutrition",
        "nutrition_recipe",
        "activity",
        "borderline_screen_recovery",
        "supplements",
        "habits",
        "medical",
    }:
        is_off_topic = False

    if is_off_topic:
        understood = _clean_tone(raw_payload.get("understood"), allow_doctor=False)
        why_ctx = _clean_tone(raw_payload.get("why_context"), allow_doctor=False)
        code_leak = re.search(
            r"```|\bdef\s+\w+|\bimport\s+\w+|\bprint\s*\(|\bfunction\s*\(|\bSELECT\s+",
            f"{understood} {why_ctx}",
        )
        if not understood or code_leak:
            refusal = _build_deterministic_offtopic_reply(lk)
            understood = refusal["understood"]
            why_ctx = refusal["why_context"]
        if lk == "kk":
            understood = normalize_kk_terminology(understood)
            why_ctx = normalize_kk_terminology(why_ctx)
        return {
            "is_emergency": False,
            "is_off_topic": True,
            "topic": "off_topic",
            "understood": understood,
            "why_context": why_ctx,
            "context_used": [],
            "options": [],
            "suggestions": [],
            "follow_up": "",
            "disclaimer": "",
        }

    restrictions_blob = " ".join(compact_context.get("active_restrictions") or []).lower()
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

    allow_exercises = intent == "activity" or (
        intent not in {"nutrition", "nutrition_recipe", "borderline_screen_recovery", "supplements"}
        and _user_mentioned_movement_or_fatigue(user_text)
    )

    raw_options = raw_payload.get("options")
    if not isinstance(raw_options, list) or not raw_options:
        raw_options = raw_payload.get("suggestions")
    if not isinstance(raw_options, list):
        raw_options = []

    allowed_cats = {"nutrition", "stress", "sleep", "activity", "supplements", "habits"}
    default_cat = (
        "supplements"
        if intent == "supplements"
        else "habits"
        if intent == "habits"
        else "nutrition"
        if intent in {"nutrition", "nutrition_recipe"}
        else "activity"
        if intent == "activity"
        else "sleep"
        if intent in {"sleep", "borderline_screen_recovery"}
        else "stress"
    )

    valid_options: list[dict[str, Any]] = []
    for item in raw_options:
        if not isinstance(item, dict):
            continue
        title = _clean_tone(item.get("title"), allow_doctor=allow_doctor_in_body)
        desc = _clean_tone(item.get("description") or item.get("detail"), allow_doctor=allow_doctor_in_body)
        cat = str(item.get("category") or default_cat).strip().lower()
        if cat not in allowed_cats:
            cat = default_cat
        if not title:
            continue

        combo = f"{title} {desc}".lower()

        if CLINICAL_ONLY_LEAK_RE.search(combo):
            continue
        if intent == "borderline_screen_recovery" and MOVIE_WORDS_RE.search(combo):
            continue

        if intent in {"nutrition", "nutrition_recipe"}:
            if cat == "activity" or EXERCISE_WORDS_RE.search(combo):
                continue
            if GIMMICK_FOOD_RE.search(combo) or BORING_DIET_STUB_RE.search(combo):
                continue
            cat = "nutrition"
        elif not allow_exercises and (cat == "activity" or EXERCISE_WORDS_RE.search(combo)):
            continue

        if cat == "nutrition":
            if GIMMICK_FOOD_RE.search(combo) or BORING_DIET_STUB_RE.search(combo):
                continue
            if ban_sweet and any(w in combo for w in ("мёд", "мед ", "сироп", "конфет", "печенье", "пирожн", "газировк", "с сахаром")):
                continue
            if ban_coffee and any(w in combo for w in ("кофе", "эспрессо", "капучино", "латте")):
                continue
            if ban_nuts and any(w in combo for w in ("орех", "миндал", "кешью", "фундук", "арахис", "песто")):
                continue
            if ban_dairy and any(w in combo for w in ("творог", "йогурт", "кефир", "сыр", "брынз", "фет", "сулугун", "моцарелл", "рикотт", "молок", "айран", "ряженк", "сметан")):
                continue

        # Никакого quick_recipe — только чистые текстовые пункты
        valid_options.append(
            {
                "title": title,
                "description": desc,
                "category": cat,
            }
        )

    final_options = []
    for idx, opt in enumerate(valid_options[:4]):
        opt_with_id = dict(opt)
        opt_with_id["id"] = f"opt-{idx + 1}"
        final_options.append(opt_with_id)

    understood = _clean_tone(
        raw_payload.get("understood"),
        allow_doctor=allow_doctor_in_body,
        preserve_newlines=True,
    )
    why_context = _clean_tone(
        raw_payload.get("why_context"),
        allow_doctor=allow_doctor_in_body,
    )

    if CLINICAL_ONLY_LEAK_RE.search(understood):
        understood = ""
    if CLINICAL_ONLY_LEAK_RE.search(why_context):
        why_context = ""

    if intent == "borderline_screen_recovery" and MOVIE_WORDS_RE.search(f"{understood} {why_context}"):
        if not any(neg in understood.lower() for neg in ("не буду", "не стоит", "не снижают", "не снимают", "мешают", "таңдап бермеймін", "skip", "avoid")):
            understood = _c_pick(
                lk,
                "Стреске қарсы фильм немесе сериал таңдап бермеймін: экран жарығы жүйке жүйесін сергітіп, ұйқыға көшуге кедергі келтіреді.",
                "Подбирать фильмы или сериалы от стресса не стоит: свет экрана поддерживает возбуждение нервной системы и мешает переключиться ко сну.",
                "Skipping movies or shows for stress: screen light keeps your nervous system alert and delays sleep.",
            )

    if not understood:
        fb_payload, _ = _build_deterministic_fallback(user_text, craving_code, compact_context, intent=intent, lang=lk)
        understood = fb_payload.get("understood") or _c_pick(
            lk,
            "Профиліңізге сай байыпты практикалық бағдарлар таңдалды.",
            "Подобраны спокойные практические ориентиры с учётом вашего профиля.",
            "Prepared calm, practical steps tailored to your profile.",
        )
        if not why_context:
            why_context = fb_payload.get("why_context") or ""
        if not final_options and fb_payload.get("options"):
            for idx, opt in enumerate(fb_payload["options"][:4]):
                final_options.append({**opt, "id": f"opt-{idx + 1}"})

    ctx_used = raw_payload.get("context_used")
    if not isinstance(ctx_used, list) or not ctx_used:
        ctx_used = compact_context.get("context_badges") or [_c_pick(lk, "Әдеттер профилі", "Профиль привычек", "Lifestyle profile")]
    ctx_used_clean = [
        _clean_tone(x, allow_doctor=allow_doctor_in_body)
        for x in ctx_used[:4]
        if _clean_tone(x, allow_doctor=allow_doctor_in_body) and not CLINICAL_ONLY_LEAK_RE.search(str(x))
    ]

    if intent == "supplements":
        follow_up = SUPPLEMENTS_CLOSING_PHRASE_I18N[lk]
    elif intent in {"nutrition", "nutrition_recipe"}:
        follow_up = FOOD_CLOSING_PHRASE_I18N[lk]
    else:
        raw_fu = _clean_tone(raw_payload.get("follow_up"), allow_doctor=allow_doctor_in_body)
        follow_up = raw_fu if (raw_fu and not CLINICAL_ONLY_LEAK_RE.search(raw_fu)) else ""

    if lk == "kk":
        understood = normalize_kk_terminology(understood)
        why_context = normalize_kk_terminology(why_context)
        follow_up = normalize_kk_terminology(follow_up)
        ctx_used_clean = [normalize_kk_terminology(x) for x in ctx_used_clean]
        for o in final_options:
            o["title"] = normalize_kk_terminology(o["title"])
            o["description"] = normalize_kk_terminology(o["description"])

    topic_out = (
        "sleep"
        if intent == "borderline_screen_recovery"
        else "nutrition"
        if intent == "nutrition_recipe"
        else intent
    )

    return {
        "is_emergency": False,
        "is_off_topic": False,
        "topic": topic_out,
        "understood": understood,
        "why_context": why_context,
        "context_used": ctx_used_clean,
        "options": final_options,
        "suggestions": [
            {"title": o["title"], "detail": o["description"], "category": o["category"]}
            for o in final_options
        ],
        "follow_up": follow_up,
        "disclaimer": "",
    }


async def generate_coach_reply(
    db: AsyncSession,
    user: User,
    user_text: str,
    craving_code: str | None = None,
) -> dict[str, Any]:
    """Полный конвейер ИИ-Ассистента MedLab: 1) до-LLM триаж -> 2) классификация и контекст -> 3) каскад -> 4) санитайзер."""
    lk = normalize_lang(user.lang)

    # 1. Фильтр жизнеугрожающих симптомов СТРОГО ДО любого вызова LLM
    triage = check_emergency_triage(user_text, lang=lk)
    if triage is not None:
        return triage

    # 2. Классификация намерения и границ тем
    intent = classify_user_request(user_text, craving_code=craving_code)

    if intent == "off_topic":
        return sanitize_coach_payload(
            _build_deterministic_offtopic_reply(lk),
            compact_context={"lang": lk},
            user_text=user_text,
            craving_code=craving_code,
            intent="off_topic",
            lang=lk,
        )

    if intent == "clinical_marker_boundary":
        return _build_clinical_marker_boundary_reply(lk)

    # 3. Сбор компактного контекста из БД и последних реплик диалога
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

    system_prompt = _build_system_prompt(compact_context, intent=intent, lang=lk)

    # 4. Каскад генерации
    raw_reply: dict[str, Any] | None = None
    engine_tag = ""

    if (settings.gemini_api_key or "").strip():
        try:
            raw_reply, engine_tag = await _call_gemini_flash(system_prompt, history_turns, user_text)
        except Exception as exc:
            log.warning("Primary coach engine failed, switching to secondary fallback: %s", exc)

    if raw_reply is None and settings.effective_anthropic_key:
        try:
            raw_reply, engine_tag = await _call_claude_haiku(system_prompt, history_turns, user_text)
        except Exception as exc:
            log.warning("Secondary coach engine failed, switching to deterministic context engine: %s", exc)

    if raw_reply is None:
        raw_reply, engine_tag = _build_deterministic_fallback(
            user_text, craving_code, compact_context, intent=intent, lang=lk
        )

    log.info("Coach reply prepared (lang=%s, intent=%s, engine=%s)", lk, intent, engine_tag.split(":")[0])

    # 5. Детерминированная пост-проверка кодом
    return sanitize_coach_payload(
        raw_reply,
        compact_context,
        user_text=user_text,
        craving_code=craving_code,
        intent=intent,
        lang=lk,
    )
