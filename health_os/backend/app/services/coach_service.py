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
)
from app.services.health_logic import (
    ACTIVITY_LEVELS,
    HYDRATION_LEVELS,
    SLEEP_FLAG_LABELS_RU,
    SLEEP_QUALITY_LABELS,
    STRESS_CATEGORY_LABELS_RU,
    STRESS_STATES,
    compute_bmi,
    compute_bmi_note,
    extract_recent_nutrition_entries,
    get_rhythm_meta,
    local_today,
    resolve_activity_level,
    resolve_hydration_level,
    resolve_stress_state,
)
from app.services.ml_service import extract_features_from_history, predict_deficiency_risks

log = logging.getLogger("health_os.coach")

COACH_DISCLAIMER_RU = "ИИ-Ассистент не ставит диагнозы и не назначает лечение"

SUPPLEMENTS_CLOSING_PHRASE_RU = (
    "Это справочная информация по формам добавок. "
    "Конкретную дозировку и длительность курса лучше уточнить у врача или фармацевта по вашему бланку."
)

FOOD_CLOSING_PHRASE_RU = (
    "Если нужно ещё проще или под конкретные продукты дома, напишите, что есть под рукой."
)

# 4 компактных чипа быстрого старта в ИИ-Ассистенте
QUICK_STARTERS = [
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
]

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
    r"есінен\s*тан|кеуде\w*\s+қатты\s+ауыр|қатты\s+ауыр\w*\s+кеуде|қатты\s+қан\s+кет|тыныс\s+ала\s+алма",
    re.IGNORECASE,
)

CRISIS_MENTAL_RE = re.compile(
    r"суицид|покончить\s+с\s+собой|не\s+хочу\s+жить|свести\s+сч[её]ты\s+с\s+жизн|"
    r"убить\s+себя|навредить\s+себе|селфхарм|порезать\s+себя|"
    r"өмір\s+сүргім\s+келмейді|өзіме\s+қол\s+жұмса",
    re.IGNORECASE,
)

# Неэкстренные красные флаги симптомов (когда реально уместно рекомендовать врача)
RED_FLAG_SYMPTOMS_RE = re.compile(
    r"темнеет\s+в\s+глазах|предобмороч|температур\w*\s+(?:38|39|40|высок)|"
    r"лихорадк|резк\w+\s+потер\w+\s+вес|кров\w*\s+в\s+(?:моч|стул)|"
    r"сильн\w+\s+от[её]к|пульс\s+(?:11\d|12\d|13\d|14\d)|"
    r"остр\w+\s+боль\w*\s+в\s+(?:живот|поясниц|спин|бок)|немеют\s+(?:пальц|рук|ног)|"
    r"кружит\w*\s+голов|головокруж\w*|постоянн\w+\s+тошнот|рвот\w*",
    re.IGNORECASE,
)

# Классификация границ тем и намерений
SCREEN_MEDIA_RE = re.compile(
    r"что\s+посмотреть|посмотреть\s+(?:вечером|на\s+ночь|перед\s+сном|от\s+\w+)|"
    r"\b(?:фильм\w*|сериал\w*|кино|ситком\w*|дорам\w*|аниме|мультфильм\w*|ютуб\w*|youtube|netflix|ролик\w*|видео|шоу)\b",
    re.IGNORECASE,
)

STRESS_SLEEP_CONTEXT_RE = re.compile(
    r"стресс\w*|тревог\w*|тревож\w*|нерв\w*|расслаб\w*|успоко\w*|устал\w*|выгор\w*|"
    r"сон|сна|сну|сном|спать|уснуть|заснуть|бессонниц\w*|вечер\w*|на\s+ночь|ночью|отдохн\w*",
    re.IGNORECASE,
)

EXPLICIT_OFFTOPIC_TASK_RE = re.compile(
    r"\b(?:python|питон\w*|javascript|typescript|java|golang|rust|c\+\+|csharp|sql|postgres\w*|"
    r"html|css|react|vue|fastapi|django|docker|git|github|linux|bash|powershell|regex|json|csv)\b|"
    r"(?:напиш\w*|сгенер\w*|исправ\w*|отлад\w*|объясн\w*)\s+(?:код\w*|скрипт\w*|функци\w*|программ\w*|алгоритм\w*|запрос\w*|класс\w*)|"
    r"\b(?:бинарн\w+\s+поиск\w*|сортировк\w+\s+(?:массив|списк)|декоратор\w*|рекурси\w*|компилятор\w*)\b|"
    r"(?:реши\w*|вычисл\w*|докаж\w*)\s+(?:уравнен\w*|интеграл\w*|задач\w*|пример\w*|матриц\w*|производн\w*)|"
    r"(?:напиш\w*|сдела\w*)\s+(?:эссе|реферат\w*|курсов\w*|диплом\w*|сочинени\w*|резюме|письмо)|"
    r"переведи\s+(?:текст|на\s+английск|с\s+английск)|расскажи\s+(?:анекдот|сказк|шутк)|"
    r"\b(?:дота|dota|cs2|csgo|counter-?strike|майнкрафт|minecraft|gta|valorant|ведьмак|киберпанк|компьютерн\w+\s+игр\w*|во\s+что\s+поиграть)\b|"
    r"\b(?:курс\s+доллар\w*|курс\s+тенге|биткоин\w*|криптовалют\w*|ставк\w+\s+на\s+спорт|прогноз\s+погод\w*)\b|"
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
    r"вредн\w+\s+привычк\w*|бросить\s+(?:курить|пить|вейп))\b",
    re.IGNORECASE,
)

# Справочные вопросы про безопасные БАДы / добавки / формы витаминов и минералов
SUPPLEMENTS_INTENT_RE = re.compile(
    r"\b(?:бад\w*|ббқ|добавк\w*|биодобавк\w*|поливитамин\w*|мультивитамин\w*|"
    r"омег[ауе]-?3|omega-?3|рыб\w*\s+жир\w*|витамин\w*\s*d3?|витамин\w*\s*д3?|холекальциферол\w*|"
    r"магни\w*\s*(?:цитрат|глицинат|малат|таурат|b6|в6)?|бисглицинат\w*|хелат\w*|пиколинат\w*|"
    r"витамин\w*\s*b12|витамин\w*\s*в12|метилкобаламин\w*|фолат\w*|фолиев\w*|метилфолат\w*|"
    r"цинк\w*|коллаген\w*|креатин\b|протеин\w*|мелатонин\w*|пробиотик\w*|витамин\w*\s*c|витамин\w*\s*с)\b|"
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
    r"точн\w+\s+дозировк\w*|сколько\s+(?:мг|мкг|ме|таблеток|капсул|капель)\s+пить)\b",
    re.IGNORECASE,
)

# Запрос конкретно про лабораторные анализы / бланк / отклонения
LAB_QUERY_RE = re.compile(
    r"\b(?:анализ\w*|бланк\w*|референс\w*|отклонен\w*|дефицит\w*|показател\w*|"
    r"ферритин\w*|гемоглобин\w*|холестерин\w*|глюкоз\w*|инсулин\w*|мочев\w+\s+кислот\w*|"
    r"кортизол\w*|витамин\w*\s*[dдbв]|фолат\w*|магни\w*|цинк\w*)\b",
    re.IGNORECASE,
)

# Явный запрос рецепта или идеи конкретного блюда (только тогда уместен рецепт в тексте)
RECIPE_REQUEST_RE = re.compile(
    r"\b(?:рецепт\w*|приготов\w*|сварить|пожарить|запечь|сделать\s+(?:ужин|обед|завтрак|перекус|салат|омлет)|"
    r"что\s+(?:приготовить|сделать|поесть|съесть)|иде[яи]\s+(?:ужин|завтрак|обед|перекус|блюд)|"
    r"ужин\w*\s+(?:дома|на\s+\d+|из\s+обычных)|завтрак\w*\s+(?:на\s+\d+|быстр)|блюд\w*\s+из|из\s+продуктов\s+дома|"
    r"холодильник\w*|под\s+рукой)\b",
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
    r"бад\w*|ббқ|добавк\w*|омег\w*|препарат\w*|лекарств\w*|симптом\w*|диагноз\w*|имт|вес|рост|давлени\w*|пульс\w*|головокруж\w*|тошнот\w*|живот\w*|желуд\w*|печен\w*|почк\w*|иммунитет\w*",
    re.IGNORECASE,
)

FOOD_INTENT_RE = re.compile(
    r"поесть|съесть|перекус\w*|голод\w*|аппетит\w*|сытн\w*|питани\w*|рацион\w*|продукт\w*|завтрак\w*|обед\w*|ужин\w*|рецепт\w*|готов\w*|приготов\w*|блюд\w*|"
    r"хочу\s+(?:сладк|солен|солён|жирн|хруст|шоколад|конфет|чипс|пицц|бургер|шаурм|булк|печень|морожен|перекус|есть)|"
    r"тянет\s+на\s+\w+|хочется\s+(?:сладк|солен|солён|жирн|хруст|шоколад|конфет|чипс|сытн|вкусн|перекус|есть)|"
    r"\b(?:сладкого|солёного|соленого|жирного|хрустящего|шоколад\w*|конфет\w*|чипс\w*|сухар\w*|фастфуд\w*)\b",
    re.IGNORECASE,
)

ACTIVITY_INTENT_RE = re.compile(
    r"спин\w*|шея|шеи|шее|плеч\w*|поясниц\w*|осанк\w*|затек\w*|затёк\w*|зажим\w*|скован\w*|мышц\w*|"
    r"сижу\s+за|долго\s+сиж\w*|сидяч\w*|разминк\w*|растяжк\w*|упражнен\w*|движен\w*|активност\w*|прогулк\w*|зарядк\w*|размять\w*|трениров\w*",
    re.IGNORECASE,
)

FATIGUE_OR_MOVEMENT_ALLOW_RE = re.compile(
    r"устал\w*|зажим\w*|спин\w*|шея|шеи|шее|плеч\w*|поясниц\w*|затек\w*|затёк\w*|скован\w*|движен\w*|"
    r"разминк\w*|растяжк\w*|упражнен\w*|активност\w*|зарядк\w*|сижу|долго\s+сидел\w*|трениров\w*",
    re.IGNORECASE,
)

SLEEP_INTENT_RE = re.compile(
    r"сон|сна|сну|сном|спал\w*|спать|уснуть|заснуть|засыпа\w*|просыпа\w*|проснул\w*|бессон\w*|недосып\w*|ночью|лечь\s+спать",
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
    r"обратитесь\s+к\s+специалист\w*)[^.?!\n]*[.?!]?",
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


def check_emergency_triage(text: str) -> dict[str, Any] | None:
    """Проверяет опасные жизнеугрожающие симптомы строго ДО обращения к LLM (103 / 112 / 111)."""
    cleaned = (text or "").strip()
    if not cleaned:
        return None

    if CRISIS_MENTAL_RE.search(cleaned):
        opts = [
            {
                "id": "emg-1",
                "title": "111 — единая линия психологической помощи и поддержки в РК",
                "description": "Бесплатно, круглосуточно и конфиденциально с любого телефона в Казахстане.",
                "category": "emergency",
            },
            {
                "id": "emg-2",
                "title": "103 или 112 — экстренная медицинская и спасательная служба",
                "description": "При непосредственной угрозе жизни или здоровью позвоните сразу.",
                "category": "emergency",
            },
            {
                "id": "emg-3",
                "title": "Связь с близким человеком рядом",
                "description": "Не оставайтесь в одиночестве до получения живой помощи.",
                "category": "emergency",
            },
        ]
        return {
            "is_emergency": True,
            "is_off_topic": False,
            "topic": "emergency",
            "understood": "Обнаружены признаки острого эмоционального кризиса, где нужна живая поддержка специалиста.",
            "why_context": "Автоматические рекомендации в таком состоянии отключаются, чтобы сразу передать контакты экстренной помощи.",
            "context_used": ["Экстренный фильтр безопасности"],
            "options": opts,
            "suggestions": [{"title": o["title"], "detail": o["description"], "category": "emergency"} for o in opts],
            "follow_up": "Пожалуйста, свяжитесь со службой 111 или 112 прямо сейчас.",
            "disclaimer": "При острых кризисных состояниях необходима очная помощь специалиста или звонок в службу 111 / 112.",
        }

    if PHYSICAL_EMERG_RE.search(cleaned):
        opts = [
            {
                "id": "emg-1",
                "title": "Вызов скорой медицинской помощи — 103 или 112",
                "description": "Острые симптомы требуют немедленной очной оценки бригадой врачей.",
                "category": "emergency",
            },
            {
                "id": "emg-2",
                "title": "Покой и доступ свежего воздуха до приезда бригады",
                "description": "Прекратите любую физическую нагрузку, сядьте с опорой и снимите стесняющую одежду.",
                "category": "emergency",
            },
            {
                "id": "emg-3",
                "title": "Помощь людей поблизости",
                "description": "Попросите кого-то остаться рядом, открыть дверь для врачей и не садитесь за руль.",
                "category": "emergency",
            },
        ]
        return {
            "is_emergency": True,
            "is_off_topic": False,
            "topic": "emergency",
            "understood": "Описаны острые симптомы, требующие немедленной медицинской помощи.",
            "why_context": "Сработал доврачебный фильтр безопасности системы MedLab.",
            "context_used": ["Экстренный триаж острых симптомов"],
            "options": opts,
            "suggestions": [{"title": o["title"], "detail": o["description"], "category": "emergency"} for o in opts],
            "follow_up": "Немедленно обратитесь по номеру 103 или 112.",
            "disclaimer": "Приложение не предназначено для экстренной медицинской помощи. Вызовите 103 или 112.",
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
        ru_name = marker_name(code, "ru")
        unit_str = marker_unit(code, "ru")
        if is_severe:
            severe_labs.append(f"{ru_name} {val:g} {unit_str}")

        latest_labs[code] = {
            "name": ru_name,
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

    rhythm_meta = get_rhythm_meta(getattr(user, "daily_rhythm", "standard"))
    sleep_q = (getattr(latest_c, "sleep_quality", "") or "") if latest_c else ""
    sleep_q_label = SLEEP_QUALITY_LABELS.get(sleep_q, "")

    latest_nlp = load_nlp_flags_dict(getattr(latest_c, "nlp_flags_json", "{}") if latest_c else "{}")
    sleep_flags = list((latest_nlp.get("sleep") or {}).get("flags") or [])
    stress_cats = list((latest_nlp.get("stress") or {}).get("categories") or [])
    nut_flags = list((latest_nlp.get("nutrition") or {}).get("flags") or [])
    act_intensity = (
        (getattr(latest_c, "activity_intensity", "") or "")
        or (latest_nlp.get("activity") or {}).get("intensity")
    ) if latest_c else None

    stress_code = resolve_stress_state(latest_c)
    stress_title = STRESS_STATES[stress_code]["title"] if stress_code in STRESS_STATES else ""
    hyd_code = resolve_hydration_level(latest_c)
    hyd_label = HYDRATION_LEVELS[hyd_code]["label"] if hyd_code in HYDRATION_LEVELS else ""
    act_code = resolve_activity_level(latest_c)
    act_title = ACTIVITY_LEVELS[act_code]["title"] if act_code in ACTIVITY_LEVELS else ""

    hydration_sufficient = hyd_code in {"2_3l", "3l_plus"}
    short_sleep_today = bool(latest_c and latest_c.sleep_hours is not None and float(latest_c.sleep_hours) < 6.5)
    high_stress_today = stress_code in {"high_stress", "exhaustion"}
    short_sleep_and_high_stress = short_sleep_today and high_stress_today

    recent_meals_history = extract_recent_nutrition_entries(checkins, limit=5)

    user_height_cm = getattr(user, "height_cm", None)
    user_weight_kg = getattr(user, "weight_kg", None)
    user_bmi = compute_bmi(user_height_cm, user_weight_kg)

    context_badges: list[str] = [f"Ритм: {rhythm_meta['title']}"]
    if user_bmi is not None:
        context_badges.append(f"ИМТ: {user_bmi} кг/м²")
    if latest_c and latest_c.sleep_hours is not None:
        sleep_badge = f"Сон: {float(latest_c.sleep_hours):g} ч"
        if sleep_flags:
            first_sf = SLEEP_FLAG_LABELS_RU.get(sleep_flags[0], "")
            if first_sf:
                sleep_badge += f" ({first_sf})"
        context_badges.append(sleep_badge)
    if stress_title:
        context_badges.append(f"Стресс: {stress_title}")
    if hyd_label:
        context_badges.append(f"Жидкость: {hyd_label}")
    if act_title:
        context_badges.append(f"Движение: {act_title}")
    if restrictions:
        context_badges.append(f"Ограничения: {len(restrictions)}")
    flag_labels = {"low": "ниже нормы", "high": "выше нормы"}
    flagged_labs = [
        f"{v['name']} ({flag_labels.get(v['flag'], 'отклонение')})"
        for v in latest_labs.values()
        if v["flag"] != "normal"
    ]
    if flagged_labs:
        context_badges.append("Анализы (режим): " + ", ".join(flagged_labs[:2]))
    elif latest_labs:
        context_badges.append(f"Маркеры режима: {len(latest_labs)}")
    if clinical_only_deviations_count > 0:
        context_badges.append("Клинические пок.: в «Анализах»")

    return {
        "profile": {
            "name": user.first_name or "Пользователь",
            "gender": "female" if g_key == "f" else "male",
            "age": user.age,
            "height_cm": user_height_cm,
            "weight_kg": user_weight_kg,
            "bmi": user_bmi,
            "bmi_note": compute_bmi_note(user_bmi, "ru"),
            "daily_rhythm": rhythm_meta["code"],
            "daily_rhythm_title": rhythm_meta["title"],
            "daily_rhythm_guidance": rhythm_meta["coach_hint"],
            "allergies": user.allergies or "нет",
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
            "stress_categories": [STRESS_CATEGORY_LABELS_RU.get(c, c) for c in stress_cats],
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


def _build_system_prompt(compact_context: dict[str, Any], intent: str = "wellbeing") -> str:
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
    return (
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
        "1) Расскажи о базовых, относительно безопасных формах (например, витамин D3 / холекальциферол; магний в формах цитрата, глицината или малата; "
        "омега-3 с EPA и DHA; B12 метилкобаламин и фолат метилфолат; цинк пиколинат/цитрат; железо бисглицинат) и нюансах усвоения "
        "(витамин D и омега-3 — с пищей, содержащей жиры; железо — лучше с витамином C, хуже с чаем, кофе и молочными продуктами; магний — комфортнее вечером; цинк — после еды). "
        "2) Кратко укажи поддержку через обычные продукты и режим. "
        "3) СТРОГО БЕЗ конкретных брендов, ссылок, рецептурных препаратов и конкретных дозировок (никаких мг, мкг, МЕ, IU, таблеток, капсул, капель). "
        f"4) В поле follow_up поставь ровно одну спокойную фразу: «{SUPPLEMENTS_CLOSING_PHRASE_RU}» (не дублируй её в основном тексте).\n"
        "• ВРЕДНЫЕ ПРИВЫЧКИ (алкоголь, курение, вейп, кальян, энергетики, поздний кофеин): "
        "без нравоучений и без пустых «альтернатив в кавычках». "
        "Объясни предметно: как именно это влияет на архитектуру сна (например, алкоголь ускоряет засыпание, но фрагментирует REM-фазу, вызывает ранние пробуждения, "
        "повышает ночной пульс и обезвоживает) и на текущие показатели пользователя из контекста + дай реальные рабочие способы снизить вред и заменить сам ритуал.\n"
        "• КОГДА УПОМИНАТЬ ВРАЧА (БЕЗ СПАМА): "
        "Рекомендуй консультацию врача ТОЛЬКО когда это реально нужно: при сильных отклонениях в бланке (если речь об анализах), "
        "при жалобах/симптомах, подборе рецептурных лекарств или уточнении дозировок (1 фраза для БАДов). "
        "В обычных сообщениях про сон, еду, привычки, стресс или движение СТРОГО НЕ пиши «обратитесь к врачу» / «проконсультируйтесь со специалистом».\n"
        "• КЛИНИЧЕСКИЕ МАРКЕРЫ (АЛТ, АСТ, билирубин, креатинин, мочевина, тромбоциты, ТТГ, св. Т4/Т3, СРБ, лейкоциты, СОЭ): "
        "не упоминай без запроса и не давай бытовых планов по их «лечению».\n"
        "• ЯВНЫЙ ОФФТОП (код на Python, игры, фильмы без контекста здоровья, математика, переводы, анекдоты, валюта): "
        "вежливый отказ ровно в 1 строку, \"is_off_topic\": true и \"options\": [].\n"
        "• Никогда не называй внутренние языковые модели (Gemini, Claude, ChatGPT и др.): ты — ИИ-Ассистент MedLab.\n\n"
        "2. СИНХРОНИЗАЦИЯ С ФАКТАМИ ПРОФИЛЯ:\n"
        "- Проверяй active_restrictions (памятка по ограничениям от врача) и profile.allergies — обязательно учитывай их в советах по питанию и режиму.\n"
        "- Если today_facts.hydration_sufficient == true (отмечено 2–3 л или 3+ л жидкости) — НЕ советуй пить больше воды.\n"
        "- Если today_facts.short_sleep_and_high_stress == true — делай упор на восстановление, снижение нагрузки и спокойный вечер.\n"
        "- В ответах про еду НЕ добавляй физические упражнения.\n\n"
        "3. ФОРМАТ ОТВЕТА (строго JSON без markdown-обёртки, БЕЗ поля quick_recipe):\n"
        '{"is_off_topic": false, "topic": "nutrition|sleep|stress|activity|supplements|habits|medical|wellbeing|off_topic", '
        '"understood": "Основной ясный ответ (можно 1–3 коротких абзаца через \\n\\n; если просили рецепт — короткий рецепт прямо в тексте)", '
        '"why_context": "Короткая привязка к данным профиля (или пустая строка)", '
        '"context_used": ["до 4 коротких тегов"], '
        '"options": [{"title": "Короткий заголовок пункта", "description": "Конкретное пояснение в 1–2 предложения", "category": "nutrition|sleep|stress|activity|supplements|habits"}], '
        '"follow_up": ""}\n\n'
        f"ТЕКУЩИЙ ТИП ЗАПРОСА: {intent}\n"
        f"КОНТЕКСТ ПОЛЬЗОВАТЕЛЯ (JSON):\n{ctx_str}"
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


def _build_context_summary(compact_context: dict[str, Any]) -> tuple[list[str], list[str]]:
    prof = compact_context.get("profile") or {}
    rc = compact_context.get("recent_checkin") or {}
    labs = compact_context.get("key_labs") or {}
    restrictions = compact_context.get("active_restrictions") or []
    ml_risks = compact_context.get("ml_deficiency_risks") or {}

    why_parts: list[str] = []
    used_tags: list[str] = []
    if prof.get("daily_rhythm_title"):
        r_title = str(prof["daily_rhythm_title"])
        why_parts.append(f"{r_title.lower()} ритм дня")
        used_tags.append(f"Ритм: {r_title}")
    if rc.get("sleep_hours") is not None:
        why_parts.append(f"сон {float(rc['sleep_hours']):g} ч")
        used_tags.append(f"Сон {float(rc['sleep_hours']):g} ч")
    if rc.get("stress_state_label"):
        s_lbl = str(rc["stress_state_label"])
        why_parts.append(f"состояние «{s_lbl.lower()}»")
        used_tags.append(f"Стресс: {s_lbl}")
    elif rc.get("stress_level_1_5") is not None:
        why_parts.append(f"уровень напряжения {rc['stress_level_1_5']}/5")
        used_tags.append(f"Стресс {rc['stress_level_1_5']}/5")
    if rc.get("hydration_label"):
        why_parts.append(f"жидкость {rc['hydration_label']}")
        used_tags.append(f"Жидкость: {rc['hydration_label']}")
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
        why_parts.append(f"ограничение («{restrictions[0]}»)")
        used_tags.append(f"Ограничение: {restrictions[0][:34]}")
    if not why_parts and "VITD" in ml_risks:
        why_parts.append(f"профиль привычек (риск дефицита вит. D {ml_risks['VITD']['prob_pct']}%)")
        used_tags.append(f"Риск вит. D: {ml_risks['VITD']['prob_pct']}%")

    return why_parts, used_tags


def _build_deterministic_offtopic_reply() -> dict[str, Any]:
    return {
        "is_off_topic": True,
        "topic": "off_topic",
        "understood": "Я помогаю только с вопросами здоровья: сном, питанием, движением, стрессом, привычками и расшифровкой анализов.",
        "why_context": "",
        "context_used": [],
        "options": [],
        "follow_up": "",
    }


def _build_clinical_marker_boundary_reply() -> dict[str, Any]:
    return {
        "is_emergency": False,
        "is_off_topic": False,
        "topic": "medical",
        "understood": "Показатели печени, почек, щитовидной железы, воспаления и свёртывания крови не корректируются бытовыми советами или диетой.",
        "why_context": "Их оценивает врач очно с учётом самочувствия и принимаемых препаратов. Сводка по вашим показателям доступна во вкладке «Анализы».",
        "context_used": ["Клинические показатели"],
        "options": [],
        "suggestions": [],
        "follow_up": "Обсудите эти значения на очном приёме со специалистом.",
        "disclaimer": "",
    }


def _build_supplements_fallback(user_text: str, compact_context: dict[str, Any]) -> dict[str, Any]:
    """Справочный ответ по безопасным формам БАДов и нюансам усвоения (без брендов, дозировок и сломанных рецептов)."""
    low = (user_text or "").lower()
    labs = compact_context.get("key_labs") or {}
    _, used_tags = _build_context_summary(compact_context)

    options: list[dict[str, Any]] = []
    matched_specific = False

    if any(w in low for w in ("витамин d", "витамин д", "d3", "д3", "холекальциферол")) or (
        labs.get("VITD", {}).get("flag") == "low" and not any(w in low for w in ("цинк", "b12", "в12", "фолат"))
    ):
        matched_specific = True
        d_info = labs.get("VITD")
        d_note = f" (в вашем профиле {d_info['value']:g} {d_info['unit']})" if d_info else ""
        options.append(
            {
                "title": f"Витамин D3 (холекальциферол){d_note}",
                "description": (
                    "Жирорастворимый витамин: лучше усваивается в составе основного приёма пищи с жирами "
                    "(яйца, рыба, оливковое или сливочное масло). В быту опорой также служат жирная рыба и регулярный дневной свет."
                ),
                "category": "supplements",
            }
        )

    if any(w in low for w in ("магни", "цитрат", "глицинат", "малат")) or labs.get("MG", {}).get("flag") == "low":
        matched_specific = True
        mg_info = labs.get("MG")
        mg_note = f" (в профиле {mg_info['value']:g} {mg_info['unit']})" if mg_info else ""
        options.append(
            {
                "title": f"Магний: цитрат, глицинат или малат{mg_note}",
                "description": (
                    "Органические соли усваиваются мягче оксида: глицинат чаще выбирают вечером для спокойного сна, "
                    "цитрат — при склонности к вялости кишечника. В рационе магний дают гречка, тыквенные семечки, орехи и зелень."
                ),
                "category": "supplements",
            }
        )

    if any(w in low for w in ("желез", "ферритин", "бисглицинат")) or labs.get("FERRITIN", {}).get("flag") == "low":
        matched_specific = True
        f_info = labs.get("FERRITIN")
        f_note = f" (в профиле ферритин {f_info['value']:g} {f_info['unit']})" if f_info else ""
        options.append(
            {
                "title": f"Железо (хелатные формы, напр. бисглицинат){f_note}",
                "description": (
                    "Лучше усваивается в паре с витамином C (овощи, ягоды, цитрусовые) и заметно хуже — с кофе, крепким чаем "
                    "и молочными продуктами, поэтому их разносят на 1–2 часа. В еде база — говядина, печень, птица, яйца и гречка."
                ),
                "category": "supplements",
            }
        )

    if any(w in low for w in ("омег", "omega", "рыб")):
        matched_specific = True
        options.append(
            {
                "title": "Омега-3 (EPA и DHA)",
                "description": (
                    "Принимают во время еды с жирами для лучшего всасывания и комфортного пищеварения. "
                    "Пищевая альтернатива — 2 порции жирной рыбы в неделю (скумбрия, сельдь, горбуша, форель)."
                ),
                "category": "supplements",
            }
        )

    if any(w in low for w in ("b12", "в12", "фолат", "фолиев")):
        matched_specific = True
        options.append(
            {
                "title": "Витамин B12 (метилкобаламин) и фолат (метилфолат)",
                "description": (
                    "Водорастворимые витамины, которые обычно принимают в первой половине дня во время еды. "
                    "В питании их дают мясо, яйца, рыба, молочные продукты (B12) и тёмная листовая зелень, бобовые (фолат)."
                ),
                "category": "supplements",
            }
        )

    if any(w in low for w in ("цинк", "пиколинат")):
        matched_specific = True
        options.append(
            {
                "title": "Цинк (пиколинат или цитрат)",
                "description": (
                    "Лучше переносится после плотного приёма пищи, а не на голодный желудок; "
                    "крупные дозы цинка и железа конкурируют при всасывании, поэтому их обычно не совмещают в один приём. "
                    "В рационе цинк есть в мясе, яйцах и тыквенных семечках."
                ),
                "category": "supplements",
            }
        )

    if not matched_specific or len(options) < 2:
        defaults = [
            {
                "title": "Витамин D3 (холекальциферол)",
                "description": "Жирорастворимый витамин: усваивается лучше с приёмом пищи, содержащим жиры (рыба, яйца, масло).",
                "category": "supplements",
            },
            {
                "title": "Магний (цитрат или глицинат)",
                "description": "Органические формы переносятся мягче; вечерний приём часто сочетают со спокойным режимом сна и цельными продуктами (гречка, зелень, семечки).",
                "category": "supplements",
            },
            {
                "title": "Омега-3 (EPA/DHA) и пищевая база",
                "description": "Усваивается вместе с едой; базовую потребность также хорошо закрывают скумбрия, горбуша, яйца и сбалансированный рацион.",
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
        "Опираюсь на показатели вашего профиля (" + ", ".join(lab_mentions[:3]) + ") и базовые правила совместимости нутриентов."
        if lab_mentions
        else "Собрал базовую справку по наиболее изученным формам добавок, их усвоению и пищевым источникам."
    )

    return {
        "is_off_topic": False,
        "topic": "supplements",
        "understood": (
            "При выборе базовых добавок главную роль играют форма вещества, время приёма и сочетание с едой — "
            "так они усваиваются предсказуемее и мягче для ЖКТ, при этом фундаментом остаются обычный рацион и режим сна."
        ),
        "why_context": why_ctx,
        "context_used": used_tags[:4] or ["Справка по формам БАДов"],
        "options": options[:4],
        "follow_up": SUPPLEMENTS_CLOSING_PHRASE_RU,
    }


def _build_habits_fallback(user_text: str, compact_context: dict[str, Any]) -> dict[str, Any]:
    """Предметный, спокойный разбор влияния вредных привычек на сон/показатели + рабочие способы снизить вред."""
    low = (user_text or "").lower()
    rc = compact_context.get("recent_checkin") or {}
    labs = compact_context.get("key_labs") or {}
    restrictions = compact_context.get("active_restrictions") or []
    why_parts, used_tags = _build_context_summary(compact_context)

    is_nicotine = any(w in low for w in ("кур", "сигарет", "вейп", "vape", "кальян", "никотин", "iqos", "айкос", "снюс"))
    is_energy = any(w in low for w in ("энергетик", "red bull", "ред булл", "кофеин"))

    personal_links: list[str] = []
    if rc.get("sleep_hours") is not None and float(rc["sleep_hours"]) < 7.0:
        personal_links.append(f"сейчас сон уже короткий ({float(rc['sleep_hours']):g} ч), поэтому дополнительная нагрузка на ночное восстановление ощущается сильнее")
    if rc.get("stress_state") in {"high_stress", "exhaustion"}:
        personal_links.append("на фоне высокого напряжения легко возникает эффект «быстрого сброса», за которым следует откат тревожности на следующий день")
    if labs.get("MG", {}).get("flag") == "low":
        personal_links.append("сниженный магний в профиле усиливает чувствительность нервной системы к стимуляторам и алкоголю")
    if any(labs.get(c, {}).get("flag") == "high" for c in ("GLU", "TG", "UA")):
        personal_links.append("при сдвигах глюкозы, триглицеридов или мочевой кислоты сладкие напитки и алкоголь заметнее нагружают обмен веществ")
    if restrictions:
        personal_links.append(f"у вас также отмечено ограничение: «{restrictions[0]}»")

    why_ctx = (
        "По вашему профилю: " + "; ".join(personal_links[:2]) + "."
        if personal_links
        else ("Учтены " + ", ".join(why_parts[:3]) + "." if why_parts else "Разбор опирается на физиологию сна и восстановления.")
    )

    if is_nicotine:
        return {
            "is_off_topic": False,
            "topic": "habits",
            "understood": (
                "Никотин действует как стимулятор: он повышает пульс, сужает сосуды и задерживает засыпание, "
                "а ночью лёгкий синдром отмены делает сон более поверхностным. Спустя 1–2 часа после перекура уровень напряжения обычно возвращается выше исходного."
            ),
            "why_context": why_ctx,
            "context_used": used_tags[:4] or ["Влияние привычек на сон"],
            "options": [
                {
                    "title": "Убрать никотин минимум за 2–3 часа до сна",
                    "description": "Даже если пока не отказываетесь полностью, перенос последнего перекура на более раннее время заметно улучшает глубину сна и утренний пульс.",
                    "category": "habits",
                },
                {
                    "title": "Разделить триггер и ритуал паузы",
                    "description": "Часто мозг ждёт не сам никотин, а 5-минутный выход из-за экрана и смену обстановки. Сохраните саму короткую паузу с выходом в коридор или стаканом воды.",
                    "category": "habits",
                },
                {
                    "title": "Правило задержки 10 минут",
                    "description": "Пик острой тяги длится 3–5 минут. Отложив перекур на 10 минут и сделав несколько глубоких выдохов, проще постепенно сократить число эпизодов за день.",
                    "category": "habits",
                },
            ],
            "follow_up": "",
        }

    if is_energy:
        return {
            "is_off_topic": False,
            "topic": "habits",
            "understood": (
                "Энергетики сочетают высокую дозу кофеина и быстрый сахар: сначала дают короткий всплеск бодрости за счёт блокировки аденозина, "
                "а через 2–4 часа приводят к резкому спаду сил и тревожности. Период полувыведения кофеина составляет 5–7 часов, поэтому дневная банка мешает глубокому сну ночью."
            ),
            "why_context": why_ctx,
            "context_used": used_tags[:4] or ["Сон и стимуляторы"],
            "options": [
                {
                    "title": "Жёсткое окно кофеина до 14:00",
                    "description": "Отказ от энергетиков и крепкого кофе во второй половине дня — самый быстрый способ разорвать цикл «не выспался — выпил энергетик — снова плохо спал».",
                    "category": "habits",
                },
                {
                    "title": "Замена на плотный белковый перекус и воду",
                    "description": "Дневная сонливость часто связана с провалом сахара или обезвоживанием. Вода и нормальный приём пищи дают ровную энергию без тахикардии.",
                    "category": "habits",
                },
                {
                    "title": "Плавное снижение вместо резкого обрыва",
                    "description": "Если вы пьёте их каждый день, перейдите сначала на обычный чай или одну чашку кофе утром, чтобы избежать головной боли отмены.",
                    "category": "habits",
                },
            ],
            "follow_up": "",
        }

    return {
        "is_off_topic": False,
        "topic": "habits",
        "understood": (
            "Алкоголь действительно ускоряет засыпание как седатик, но затем ухудшает само качество сна: "
            "подавляет REM-фазу, повышает ночной пульс и провоцирует фрагментированный сон с ранними пробуждениями во второй половине ночи, "
            "когда продукты распада этанола начинают выводиться. Кроме того, он усиливает потерю жидкости и магния, из-за чего утром выше усталость и фоновое напряжение."
        ),
        "why_context": why_ctx,
        "context_used": used_tags[:4] or ["Алкоголь, сон и восстановление"],
        "options": [
            {
                "title": "Снижение вреда, если всё же решили выпить",
                "description": (
                    "Заканчивайте минимум за 3–4 часа до сна, не пейте на голодный желудок (белок и сложные углеводы замедляют всасывание) "
                    "и держите правило «1 порция алкоголя = 1 полный стакан обычной воды»."
                ),
                "category": "habits",
            },
            {
                "title": "Отделить усталость от вечернего ритуала",
                "description": (
                    "Чаще всего тянет к бокалу в первые 30 минут после завершения работы как к сигналу «день окончен». "
                    "Переключите этот момент физически: тёплый душ, переодевание в домашнюю одежду, 15 минут тишины или прогулка."
                ),
                "category": "habits",
            },
            {
                "title": "Рабочая замена самого напитка по вкусу",
                "description": (
                    "Чтобы не ломать привычный жест, держите дома безалкогольную замену со сложным, не приторным вкусом — "
                    "безалкогольное пиво 0%, газированную минералку с лимоном и розмарином или холодный каркаде без сахара."
                ),
                "category": "habits",
            },
        ],
        "follow_up": "",
    }


def _build_medical_fallback(user_text: str, compact_context: dict[str, Any]) -> dict[str, Any]:
    _, used_tags = _build_context_summary(compact_context)
    return {
        "is_off_topic": False,
        "topic": "medical",
        "understood": (
            "Подбор лекарственных препаратов, их точных дозировок и оценку выраженных симптомов безопасно проводить только очно с врачом — "
            "ассистент не ставит диагнозы и не назначает медикаментозное лечение."
        ),
        "why_context": (
            "Чтобы визит был продуктивным, полезно зафиксировать, когда появились симптомы, что их усиливает и какие анализы сдавались недавно."
        ),
        "context_used": used_tags[:3] or ["Медицинская безопасность"],
        "options": [
            {
                "title": "Подготовить факты для очного приёма",
                "description": "Выпишите основные жалобы, длительность симптомов и список всех принимаемых сейчас средств.",
                "category": "stress",
            },
            {
                "title": "Не начинать рецептурные препараты самостоятельно",
                "description": "Самостоятельный подбор антибиотиков или дозировок может смазать картину и усилить побочные эффекты.",
                "category": "stress",
            },
        ],
        "follow_up": "Обсудите симптомы и схему терапии с лечащим врачом.",
    }


def _build_deterministic_fallback(
    user_text: str,
    craving_code: str | None,
    compact_context: dict[str, Any],
    intent: str,
) -> tuple[dict[str, Any], str]:
    """Локальный контекстный движок (если внешние ключи не заданы или недоступны)."""
    if intent == "off_topic":
        return _build_deterministic_offtopic_reply(), "deterministic:off_topic"

    if intent == "supplements":
        return _build_supplements_fallback(user_text, compact_context), "deterministic:supplements"

    if intent == "habits":
        return _build_habits_fallback(user_text, compact_context), "deterministic:habits"

    if intent == "medical":
        return _build_medical_fallback(user_text, compact_context), "deterministic:medical"

    why_parts, used_tags = _build_context_summary(compact_context)
    today_facts = compact_context.get("today_facts") or {}
    hydration_sufficient = bool(today_facts.get("hydration_sufficient"))
    short_sleep_and_stress = bool(today_facts.get("short_sleep_and_high_stress"))
    restrictions = compact_context.get("active_restrictions") or []

    if short_sleep_and_stress and intent in {"sleep", "stress", "wellbeing"}:
        return (
            {
                "is_off_topic": False,
                "topic": "sleep",
                "understood": (
                    "При коротком сне и высоком напряжении главный приоритет на сегодня — "
                    "снизить лишнюю нагрузку, спокойно поужинать тёплой простой едой и раньше перейти ко сну."
                ),
                "why_context": (
                    "Учтены " + ", ".join(why_parts[:3]) + ("; объём жидкости уже достаточный." if hydration_sufficient else ".")
                    if why_parts
                    else "Сейчас важно восстановление нервной системы, а не дополнительные нагрузки."
                ),
                "context_used": used_tags or ["Восстановление и сон"],
                "options": [
                    {
                        "title": "Приглушённый свет и пауза от экранов за 30 минут до сна",
                        "description": "Снижает зрительную стимуляцию и помогает нервной системе переключиться на отдых.",
                        "category": "sleep",
                    },
                    {
                        "title": "Спокойное дыхание с удлинённым выдохом (3 минуты)",
                        "description": "Вдох на 4 счёта и медленный выдох на 6 счётов мягко замедляют пульс.",
                        "category": "stress",
                    },
                    {
                        "title": "Тёплый душ и проветривание комнаты",
                        "description": "Плавное снижение температуры тела после тёплого душа ускоряет засыпание.",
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
                "understood": (
                    "Подбирать фильмы или сериалы от стресса не буду: свет экрана и динамичный сюжет "
                    "поддерживают возбуждение нервной системы и сдвигают засыпание."
                ),
                "why_context": (
                    "Учтены " + ", ".join(why_parts[:3]) + ": снижение яркости экрана за полчаса до сна поможет быстрее сбросить напряжение."
                    if why_parts
                    else "Вечером полезнее снизить поток визуальных стимулов и перевести организм в спокойный режим отдыха."
                ),
                "context_used": used_tags or ["Вечернее восстановление"],
                "options": [
                    {
                        "title": "Приглушённый свет и 20 минут без ленты новостей",
                        "description": "Отложите телефон дальше от кровати и оставьте неяркую тёплую лампу.",
                        "category": "sleep",
                    },
                    {
                        "title": "Тёплый душ и короткая запись дел на завтра",
                        "description": "Перенос мыслей на бумагу уменьшает прокручивание задач перед сном.",
                        "category": "stress",
                    },
                ],
                "follow_up": "",
            },
            "deterministic:borderline_sleep",
        )

    if intent == "nutrition_recipe":
        restr_note = f" Учтено ваше ограничение: «{restrictions[0]}»." if restrictions else ""
        return (
            {
                "is_off_topic": False,
                "topic": "nutrition",
                "understood": (
                    "Вот два простых домашних варианта из обычных продуктов на 10–15 минут:\n\n"
                    "1. Яичница с помидором, луком и сыром: слегка потушите нарезанный лук и 1 помидор на сковороде 3–4 минуты, "
                    "вбейте 2 яйца, накройте крышкой на 3 минуты и посыпьте ломтиком тёртого сыра с зеленью.\n\n"
                    "2. Гречка с тушёной курицей и овощами: отварите полстакана гречки, а параллельно потушите кусочки курицы "
                    "с тёртой морковью и луком под крышкой 10–12 минут, соедините на тарелке со свежим огурцом."
                ),
                "why_context": (
                    ("Учтены " + ", ".join(why_parts[:3]) + "." if why_parts else "Простые бюджетные блюда без сложных ингредиентов.")
                    + restr_note
                ),
                "context_used": used_tags or ["Простые домашние блюда"],
                "options": [],
                "follow_up": FOOD_CLOSING_PHRASE_RU,
            },
            "deterministic:nutrition_recipe",
        )

    if intent == "nutrition":
        restr_note = f" С учётом вашего ограничения («{restrictions[0]}»)." if restrictions else ""
        return (
            {
                "is_off_topic": False,
                "topic": "nutrition",
                "understood": (
                    "Для стабильной энергии в течение дня лучше всего работает простая тарелка: "
                    "понятный источник белка (яйца, курица, рыба, творог), гарнир из крупы или картофеля и порция свежих овощей."
                ),
                "why_context": (
                    ("Учтены " + ", ".join(why_parts[:3]) + "." if why_parts else "Базовые ориентиры повседневного питания.")
                    + restr_note
                ),
                "context_used": used_tags or ["Питание и рацион"],
                "options": [
                    {
                        "title": "Белок в каждом основном приёме пищи",
                        "description": "Помогает дольше сохранять ровную сытость без резкой тяги к сладкому вечером.",
                        "category": "nutrition",
                    },
                    {
                        "title": "Сочетание с овощами и зеленью",
                        "description": "Клетчатка и витамин C поддерживают пищеварение и усвоение железа из еды.",
                        "category": "nutrition",
                    },
                    {
                        "title": "Разносить кофе и крепкий чай с основной едой",
                        "description": "Пауза 40–60 минут после обеда снижает влияние танинов на усвоение железа.",
                        "category": "nutrition",
                    },
                ],
                "follow_up": FOOD_CLOSING_PHRASE_RU,
            },
            "deterministic:nutrition",
        )

    if intent == "activity":
        return (
            {
                "is_off_topic": False,
                "topic": "activity",
                "understood": "При долгой статической позе быстрее всего устают мышцы шеи, плечевого пояса и грудного отдела спины.",
                "why_context": (
                    "Учтены " + ", ".join(why_parts[:3]) + ": нагрузка должна оставаться мягкой и без резких рывков."
                    if why_parts
                    else "Несколько минут плавного движения снимут статическое напряжение."
                ),
                "context_used": used_tags or ["Движение и разгрузка"],
                "options": [
                    {
                        "title": "Плавное сведение лопаток и круги плечами (2 минуты)",
                        "description": "8–10 медленных кругов плечами назад и вниз с ровным дыханием без подъёма плеч к ушам.",
                        "category": "activity",
                    },
                    {
                        "title": "Мягкое раскрытие грудного отдела (2 минуты)",
                        "description": "Ладони на пояснице, на спокойном вдохе плавно потяните грудную клетку вперёд на 10 секунд, 4–5 повторов.",
                        "category": "activity",
                    },
                    {
                        "title": "Короткая ходьба 5 минут без телефона",
                        "description": "Восстанавливает кровоток в пояснице и ногах после долгого сидения.",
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
            "understood": (
                "При недосыпе и накопленном напряжении лучше всего работают ровный темп дня, "
                "короткие паузы без экрана и более ранний спокойный отход ко сну."
            ),
            "why_context": (
                "Учтены " + ", ".join(why_parts[:3]) + "."
                if why_parts
                else "Спокойный режим освещения, дыхания и отдыха помогает выровнять самочувствие."
            ),
            "context_used": used_tags or ["Режим восстановления"],
            "options": [
                {
                    "title": "Пауза от экранов за 30 минут до сна",
                    "description": "Приглушите свет и уберите ленту новостей, чтобы не стимулировать нервную систему перед сном.",
                    "category": "sleep",
                },
                {
                    "title": "Дыхание 4–6 на 2–3 минуты",
                    "description": "Удлинённый спокойный выдох мягко снижает частоту пульса и телесное напряжение.",
                    "category": "stress",
                },
                {
                    "title": "Проветривание спальни и ровное время подъёма",
                    "description": "Прохладный воздух в комнате и стабильный режим поддерживают качество глубоких фаз сна.",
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
) -> dict[str, Any]:
    """
    Жёсткая пост-проверка ответа кодом:
    - полностью исключает сломанный шаблон quick_recipe;
    - убирает названия LLM-моделей, ссылки, восклицательные знаки, смайлики, калории и дозировки;
    - блокирует утечку кода/фильмов на оффтопе и clinical_only маркеров;
    - убирает спам «обратитесь к врачу» из обычных сообщений (для БАДов — строго 1 спокойная фраза в follow_up).
    """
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
            refusal = _build_deterministic_offtopic_reply()
            understood = refusal["understood"]
            why_ctx = refusal["why_context"]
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
        if not any(neg in understood.lower() for neg in ("не буду", "не стоит", "не снижают", "не снимают", "мешают")):
            understood = (
                "Подбирать фильмы или сериалы от стресса не стоит: свет экрана поддерживает "
                "возбуждение нервной системы и мешает переключиться ко сну."
            )

    if not understood:
        fb_payload, _ = _build_deterministic_fallback(user_text, craving_code, compact_context, intent=intent)
        understood = fb_payload.get("understood") or "Подобраны спокойные практические ориентиры с учётом вашего профиля."
        if not why_context:
            why_context = fb_payload.get("why_context") or ""
        if not final_options and fb_payload.get("options"):
            for idx, opt in enumerate(fb_payload["options"][:4]):
                final_options.append({**opt, "id": f"opt-{idx + 1}"})

    ctx_used = raw_payload.get("context_used")
    if not isinstance(ctx_used, list) or not ctx_used:
        ctx_used = compact_context.get("context_badges") or ["Профиль привычек"]
    ctx_used_clean = [
        _clean_tone(x, allow_doctor=allow_doctor_in_body)
        for x in ctx_used[:4]
        if _clean_tone(x, allow_doctor=allow_doctor_in_body) and not CLINICAL_ONLY_LEAK_RE.search(str(x))
    ]

    if intent == "supplements":
        # Строго 1 спокойная фраза в конце без повторений
        follow_up = SUPPLEMENTS_CLOSING_PHRASE_RU
    elif intent in {"nutrition", "nutrition_recipe"}:
        follow_up = FOOD_CLOSING_PHRASE_RU
    else:
        raw_fu = _clean_tone(raw_payload.get("follow_up"), allow_doctor=allow_doctor_in_body)
        follow_up = raw_fu if (raw_fu and not CLINICAL_ONLY_LEAK_RE.search(raw_fu)) else ""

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
    # 1. Фильтр жизнеугрожающих симптомов СТРОГО ДО любого вызова LLM
    triage = check_emergency_triage(user_text)
    if triage is not None:
        return triage

    # 2. Классификация намерения и границ тем
    intent = classify_user_request(user_text, craving_code=craving_code)

    if intent == "off_topic":
        return sanitize_coach_payload(
            _build_deterministic_offtopic_reply(),
            compact_context={},
            user_text=user_text,
            craving_code=craving_code,
            intent="off_topic",
        )

    if intent == "clinical_marker_boundary":
        return _build_clinical_marker_boundary_reply()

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

    system_prompt = _build_system_prompt(compact_context, intent=intent)

    # 4. Каскад генерации (внутренний движок логируется только на сервере, в API не отдаётся)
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
            user_text, craving_code, compact_context, intent=intent
        )

    log.info("Coach reply prepared (intent=%s, engine=%s)", intent, engine_tag.split(":")[0])

    # 5. Детерминированная пост-проверка кодом
    return sanitize_coach_payload(
        raw_reply,
        compact_context,
        user_text=user_text,
        craving_code=craving_code,
        intent=intent,
    )
