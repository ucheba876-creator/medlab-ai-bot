"""Тихий фоновый NLP-разбор свободного текста чек-инов по сферам дня (Спринт 5, Шаг 1).

Архитектура:
1. Умный разбор питания:
   - Понимает опечатки в реальных блюдах (например, «чичевичный суп», «салатик», «авсянка», «тварог»)
     за счёт расширенных словарей и лёгкого нечёткого сопоставления основ (без тяжёлых библиотек).
   - Жёстко запрещает угадывать и ставить ложные флаги (sweet, fatty_fastfood, late_meal и т.д.)
     на бессмысленный текст, случайные символы или непонятные названия без ясного состава.
   - Возвращает точный список unrecognized_items: list[str] для отображения спокойного уведомления в UI.
2. Быстрые кнопки сна (5 кодов без свободного текста):
   - ok, hard_to_fall_asleep, night_waking, late_bedtime, noise_environment
   - + безопасная нормализация старых флагов БД (insomnia, night_wakings).
3. Лёгкий детерминированный фолбэк гарантирует 200 OK даже без сети/ключа Gemini.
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

SLEEP_CHIP_CODES = (
    "ok",
    "hard_to_fall_asleep",
    "night_waking",
    "late_bedtime",
    "noise_environment",
)
SLEEP_DISRUPTION_CODES = (
    "hard_to_fall_asleep",
    "night_waking",
    "late_bedtime",
    "noise_environment",
)
LEGACY_SLEEP_FLAG_MAP = {
    "ok": "ok",
    "insomnia": "hard_to_fall_asleep",
    "hard_to_fall_asleep": "hard_to_fall_asleep",
    "night_wakings": "night_waking",
    "night_waking": "night_waking",
    "late_bedtime": "late_bedtime",
    "noise_environment": "noise_environment",
}
ALLOWED_SLEEP_FLAGS = SLEEP_DISRUPTION_CODES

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

# Слишком общие фразы или брендовые комбо без ясного состава -> строго в unrecognized_items
_VAGUE_NUTRITION_EXACT_RE = re.compile(
    r"^(?:поел[аи]?|покушал[аи]?|ел[аи]?|еда|обычн\w*\s*(?:еда)?|как\s+обычно|как\s+всегда|"
    r"нормально|норм|обычно|завтрак|обед|ужин|перекус|перекусил[аи]?|пообедал[аи]?|поужинал[аи]?|"
    r"позавтракал[аи]?|всякое|разное|ничего\s+особенного|чуть-чуть|немного|домашн\w*\s*еда|"
    r"столов\w*|кафе|ресторан|доставка|хз|не\s+помню|что-?то|что\s+попало|вс[её]\s+подряд|"
    r"с[эе]т\s+что\s+там|фирменн\w*\s+с[эе]т|комбо(?:\s+дня|\s+\d+)?|тест\w*|проверк\w*)[.!?\s]*$",
    re.IGNORECASE,
)

# Явные маркеры бессмысленного ввода / клавиатурного мусора
_KEYBOARD_MASH_RE = re.compile(
    r"фыва|йцук|ячсм|олдж|прол|вапр|qwer|asdf|zxcv|hjkl|uiop|абвг|ываф|фвап|блабл|тралял|крякоз|абырвал",
    re.IGNORECASE,
)
_CYR_CONSONANTS_CLUSTER_RE = re.compile(r"[бвгджзйклмнпрстфхцчшщ]{5,}", re.IGNORECASE)
_LAT_CONSONANTS_CLUSTER_RE = re.compile(r"[bcdfghjklmnpqrstvwxz]{5,}", re.IGNORECASE)
_TRIPLE_CHAR_RE = re.compile(r"(.)\1{2,}", re.IGNORECASE)
_ONLY_NON_ALPHA_RE = re.compile(r"^[^а-яёәғқңөұүһіa-z]+$", re.IGNORECASE)

# Детерминированные словари питания (включая локальные блюда РК и СНГ + частые опечатки)
_PROTEIN_RE = re.compile(
    r"куриц\w*|курин\w*|курочк\w*|индейк\w*|индюш\w*|говядин\w*|говяж\w*|мяс\w*|конин\w*|баранин\w*|свинин\w*|"
    r"казы|карта|бешбармак\w*|беш\b|рыб\w*|лосос\w*|форел\w*|горбуш\w*|скумбри\w*|тунец|тунц\w*|треск\w*|минта\w*|"
    r"креветк\w*|кальмар\w*|миди\w*|котлет\w*|тефтел\w*|гуляш\w*|стейк\w*|шашлык\w*|отбивн\w*|фарш\w*|"
    r"яйц\w*|яичк\w*|яичниц\w*|омлет\w*|глазунь\w*|пашот|шакшук\w*|творог\w*|тварог\w*|творож\w*|сырник\w*|"
    r"сыр\w*|брынз\w*|сулугун\w*|моцарелл\w*|кефир\w*|айран\w*|шубат\w*|кумыс\w*|ряженк\w*|йогурт\w*|"
    r"чечевиц\w*|чечевич\w*|чичевиц\w*|чичевич\w*|нут\w*|хумус\w*|фасол\w*|горох\w*|горохов\w*|тофу|протеин\w*|"
    r"сорп\w*|шурпа|бульон\w*|плов\w*|мант\w*|лагман\w*|пельмен\w*|хинкал\w*|голубц\w*|печен[ьи]\w*|печ[её]нк\w*|уха|уху",
    re.IGNORECASE,
)
_VEGGIES_RE = re.compile(
    r"салат\w*|солат\w*|овощ\w*|авощ\w*|огур\w*|агур\w*|помидор\w*|памедор\w*|памидор\w*|томат\w*|черри|ачичук|"
    r"капуст\w*|копуст\w*|брокколи|броколи|морков\w*|марков\w*|перец|перц\w*|зелен\w*|укроп\w*|петрушк\w*|"
    r"шпинат\w*|руккол\w*|рукол\w*|кабач\w*|баклажан\w*|свекл\w*|свёкл\w*|редис\w*|сельдере\w*|"
    r"тыкв\w*|борщ\w*|винегрет\w*|рагу|овощн\w+\s+суп|авокадо|яблок\w*|груш\w*|ягод\w*|клубник\w*|малин\w*|"
    r"черник\w*|виноград\w*|персик\w*|слив\w*|киви|апельсин\w*|мандарин\w*|фрукт\w*|сухофрукт\w*",
    re.IGNORECASE,
)
_SWEET_RE = re.compile(
    r"сладк\w*|шоколад\w*|шаколад\w*|конфет\w*|канфет\w*|торт\w*|пирожн\w*|печень\w*|печенюш\w*|вафл\w*|"
    r"булоч\w*|круассан\w*|круасан\w*|пончик\w*|морожен\w*|десерт\w*|батончик\w*|сникерс\w*|мармелад\w*|"
    r"зефир\w*|пастил\w*|халв\w*|пахлав\w*|эклер\w*|маффин\w*|кекс\w*|пряник\w*|суфле|тирамису|чизкейк\w*|"
    r"сгущ[её]нк\w*|варень\w*|джем\w*|сироп\w*|кола|колы|колу|фант\w*|спрайт\w*|газировк\w*|пепси|"
    r"лимонад\w*|энергетик\w*|раф\b|бабл\s*ти|bubble\s*tea|чак-чак|баурсак\w*\s+со?\s+сгущ|м[её]д\b",
    re.IGNORECASE,
)
_FATTY_FASTFOOD_RE = re.compile(
    r"фастфуд\w*|бургер\w*|гамбургер\w*|чизбургер\w*|бигмак\w*|kfc|кфс|макдак\w*|баскет\w*|"
    r"наггетс\w*|нагетс\w*|картошк\w*\s+фри|\bфри\b|шаурм\w*|шаверм\w*|донер\w*|дёнер\w*|хот-?дог\w*|"
    r"пицц\w*|пиц\b|самс\w*|чебурек\w*|беляш\w*|пирожк\w*\s+жарен|баурсак\w*|чипс\w*|сухарик\w*|"
    r"колбас\w*|сосиск\w*|майонез\w*|жарен\w+\s+картош|доширак\w*|рам[её]н\w*\s+быстр|лапш\w+\s+быстр|роллтон\w*",
    re.IGNORECASE,
)
_LATE_MEAL_RE = re.compile(
    r"поздн\w+\s+ужин|поздно\s+(?:вечером|ночью|поел\w*|поужинал\w*)|ночью\s+(?:ел\w*|поел\w*|перекус\w*)|"
    r"перед\s+сном|в\s+(?:23|00|01|02|час\s+ночи|два\s+ночи)|после\s+23|после\s+полуночи",
    re.IGNORECASE,
)
# Базовые узнаваемые нейтральные продукты/блюда (без флагов, но однозначно еда)
_KNOWN_PLAIN_FOOD_RE = re.compile(
    r"гречк\w*|гречнев\w*|овсянк\w*|авсянк\w*|овсян\w*|каш\w*|рис\w*|пшен\w*|перлов\w*|булгур\w*|киноа|кус-?кус\w*|"
    r"макарон\w*|мокарон\w*|паст\w*|спагетти|спагети|лапш\w*|вермишел\w*|суп\w*|солянк\w*|рассольник\w*|окрошк\w*|"
    r"харчо|хлеб\w*|тост\w*|лаваш\w*|леп[её]шк\w*|бутерброд\w*|сэндвич\w*|сендвич\w*|блин\w*|оладь\w*|вареник\w*|"
    r"картоф\w*|картош\w*|пюре|банан\w*|орех\w*|миндал\w*|кешью|фундук\w*|семечк\w*|мюсл\w*|гранол\w*|"
    r"ролл\w*|суши|запеканк\w*|хачапури|чай|ча[её]к|кофе|капучино|латте|американо|компот\w*|морс\w*|сок\b|смузи|вода|воды",
    re.IGNORECASE,
)

# Словарь канонических основ для нечёткого сопоставления опечаток (чистый Python, без зависимостей)
_FUZZY_FOOD_STEMS: list[tuple[str, str]] = [
    # protein
    ("чечевич", "protein"),
    ("чечевиц", "protein"),
    ("куриц", "protein"),
    ("курин", "protein"),
    ("индейк", "protein"),
    ("говядин", "protein"),
    ("баранин", "protein"),
    ("бешбармак", "protein"),
    ("лосос", "protein"),
    ("форел", "protein"),
    ("скумбри", "protein"),
    ("креветк", "protein"),
    ("котлет", "protein"),
    ("тефтел", "protein"),
    ("яичниц", "protein"),
    ("омлет", "protein"),
    ("шакшук", "protein"),
    ("творог", "protein"),
    ("творож", "protein"),
    ("сырник", "protein"),
    ("йогурт", "protein"),
    ("кефир", "protein"),
    ("фасол", "protein"),
    ("горохов", "protein"),
    ("пельмен", "protein"),
    ("лагман", "protein"),
    ("шашлык", "protein"),
    ("голубц", "protein"),
    # veggies
    ("салат", "veggies"),
    ("овощн", "veggies"),
    ("огурц", "veggies"),
    ("помидор", "veggies"),
    ("томат", "veggies"),
    ("капуст", "veggies"),
    ("брокколи", "veggies"),
    ("морков", "veggies"),
    ("шпинат", "veggies"),
    ("кабачк", "veggies"),
    ("баклажан", "veggies"),
    ("винегрет", "veggies"),
    ("авокадо", "veggies"),
    ("яблок", "veggies"),
    ("апельсин", "veggies"),
    ("мандарин", "veggies"),
    ("клубник", "veggies"),
    # sweet
    ("шоколад", "sweet"),
    ("конфет", "sweet"),
    ("пирожн", "sweet"),
    ("печень", "sweet"),
    ("круассан", "sweet"),
    ("морожен", "sweet"),
    ("десерт", "sweet"),
    ("мармелад", "sweet"),
    ("сгущенк", "sweet"),
    ("варень", "sweet"),
    ("газировк", "sweet"),
    ("лимонад", "sweet"),
    ("энергетик", "sweet"),
    ("чизкейк", "sweet"),
    # fatty_fastfood
    ("фастфуд", "fatty_fastfood"),
    ("бургер", "fatty_fastfood"),
    ("гамбургер", "fatty_fastfood"),
    ("чизбургер", "fatty_fastfood"),
    ("наггетс", "fatty_fastfood"),
    ("шаурм", "fatty_fastfood"),
    ("шаверм", "fatty_fastfood"),
    ("чебурек", "fatty_fastfood"),
    ("баурсак", "fatty_fastfood"),
    ("колбас", "fatty_fastfood"),
    ("сосиск", "fatty_fastfood"),
    ("майонез", "fatty_fastfood"),
    ("доширак", "fatty_fastfood"),
    # plain
    ("гречк", "plain"),
    ("гречнев", "plain"),
    ("овсянк", "plain"),
    ("овсян", "plain"),
    ("перловк", "plain"),
    ("булгур", "plain"),
    ("макарон", "plain"),
    ("спагетти", "plain"),
    ("вермишел", "plain"),
    ("рассольник", "plain"),
    ("солянк", "plain"),
    ("окрошк", "plain"),
    ("бутерброд", "plain"),
    ("сэндвич", "plain"),
    ("вареник", "plain"),
    ("картошк", "plain"),
    ("картофел", "plain"),
    ("банан", "plain"),
    ("гранол", "plain"),
    ("запеканк", "plain"),
    ("хачапури", "plain"),
    ("капучино", "plain"),
    ("американо", "plain"),
    ("компот", "plain"),
]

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


def _levenshtein(a: str, b: str, max_dist: int = 2) -> int:
    """Быстрый ограниченный расчёт расстояния Левенштейна (без сторонних пакетов)."""
    if a == b:
        return 0
    la, lb = len(a), len(b)
    if abs(la - lb) > max_dist:
        return max_dist + 1
    prev = list(range(lb + 1))
    for i, ca in enumerate(a, 1):
        curr = [i] + [0] * lb
        row_min = i
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            v = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
            curr[j] = v
            if v < row_min:
                row_min = v
        if row_min > max_dist:
            return max_dist + 1
        prev = curr
    return prev[lb]


def _phonetic_norm_ru(word: str) -> str:
    """Мягкая фонетическая нормализация русских безударных гласных для ловли опечаток."""
    w = word.lower().replace("ё", "е")
    w = w.replace("а", "о").replace("и", "е").replace("я", "е")
    return w


def _fuzzy_match_clause(clause: str) -> tuple[list[str], bool]:
    """Ищет реальные блюда с опечатками (например, «чичевичный суп», «авсянка», «тварог»)."""
    tokens = re.findall(r"[а-яёa-z]+", clause.lower().replace("ё", "е"))
    found_flags: list[str] = []
    matched_any = False

    for tok in tokens:
        if len(tok) < 5:
            continue
        tok_phon = _phonetic_norm_ru(tok)
        for stem, kind in _FUZZY_FOOD_STEMS:
            sl = len(stem)
            if len(tok) < sl - 1:
                continue
            # Берём префикс токена по длине основы (или полное слово)
            candidate = tok[:sl] if len(tok) >= sl else tok
            dist = _levenshtein(candidate, stem, max_dist=2)

            is_hit = False
            if dist == 0:
                is_hit = True
            elif dist == 1:
                # Для коротких основ (5 букв) требуем совпадение после фонетической нормализации или первой буквы
                if sl >= 6 or candidate[0] == stem[0] or _phonetic_norm_ru(candidate) == _phonetic_norm_ru(stem):
                    is_hit = True
            elif dist == 2 and sl >= 7:
                # Дистанцию 2 допускаем только для длинных основ, если фонетическая форма почти совпадает
                if _levenshtein(tok_phon[:sl], _phonetic_norm_ru(stem), max_dist=1) <= 1:
                    is_hit = True

            if is_hit:
                matched_any = True
                if kind in ALLOWED_NUTRITION_FLAGS and kind not in found_flags:
                    found_flags.append(kind)
                break

    return found_flags, matched_any


def _is_obvious_gibberish(clause: str) -> bool:
    """Определяет заведомо бессмысленный текст, который нельзя отправлять в LLM на угадывание."""
    cleaned = (clause or "").strip()
    if not cleaned or len(cleaned) < 2:
        return True
    if _ONLY_NON_ALPHA_RE.match(cleaned):
        return True
    if _VAGUE_NUTRITION_EXACT_RE.match(cleaned):
        return True
    if _KEYBOARD_MASH_RE.search(cleaned):
        return True
    if _TRIPLE_CHAR_RE.search(cleaned):
        return True
    tokens = re.findall(r"[а-яёәғқңөұүһіa-z]+", cleaned.lower())
    if not tokens:
        return True
    # Если все слова содержат невозможные скопления согласных или слишком короткие бессвязные обрывки
    bad_tokens = 0
    for tok in tokens:
        if _CYR_CONSONANTS_CLUSTER_RE.search(tok) or _LAT_CONSONANTS_CLUSTER_RE.search(tok):
            bad_tokens += 1
        elif len(tok) >= 4 and not re.search(r"[аеёиоуыэюяәөұүіaeiouy]", tok):
            bad_tokens += 1
    if bad_tokens == len(tokens):
        return True
    return False


def normalize_sleep_tags(raw_tags: list[str] | None) -> tuple[list[str], list[str]]:
    """Нормализует коды 5 быстрых кнопок сна и возвращает (tags, disruption_flags).

    Выбор 'ok' взаимоисключающий с 4 нарушениями; при наличии нарушений 'ok' не возвращается.
    """
    if not raw_tags:
        return [], []
    mapped: list[str] = []
    for item in raw_tags:
        code = LEGACY_SLEEP_FLAG_MAP.get(str(item or "").strip().lower())
        if code and code not in mapped:
            mapped.append(code)
    disruptions = [c for c in mapped if c in SLEEP_DISRUPTION_CODES]
    if disruptions:
        return disruptions, disruptions
    if "ok" in mapped:
        return ["ok"], []
    return [], []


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
            "maxOutputTokens": 240,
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


def _split_nutrition_clauses(text: str) -> list[str]:
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    raw_parts = [c.strip() for c in re.split(r"[,;\n·]+", cleaned) if c.strip()]
    return raw_parts or [cleaned]


def _classify_clause_deterministic(clause: str) -> tuple[list[str], bool]:
    """Возвращает (flags, recognized) для одного фрагмента текста питания."""
    if _is_obvious_gibberish(clause):
        return [], False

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

    # Нечёткий поиск опечаток (например, «чичевичный суп», «тварог», «авсянка»)
    fuzzy_flags, fuzzy_matched = _fuzzy_match_clause(clause)
    for fl in fuzzy_flags:
        if fl not in clause_flags:
            clause_flags.append(fl)

    recognized = bool(clause_flags or known_plain or fuzzy_matched)
    return clause_flags, recognized


def fallback_nutrition_nlp(text: str) -> dict[str, Any]:
    """Детерминированный разбор свободного текста питания:
    - понимает опечатки в реальных блюдах;
    - непонятные слова/выражения помещает в unrecognized_items и НЕ ставит для них флаги.
    """
    clauses = _split_nutrition_clauses(text)
    if not clauses:
        return {
            "flags": [],
            "unrecognized_items": [],
            "ignored_unrecognized": False,
            "needs_clarification": False,
        }

    flags: list[str] = []
    unrecognized_items: list[str] = []

    for clause in clauses:
        c_flags, recognized = _classify_clause_deterministic(clause)
        if not recognized:
            if clause not in unrecognized_items:
                unrecognized_items.append(clause[:120])
            continue
        for fl in c_flags:
            if fl not in flags:
                flags.append(fl)

    return {
        "flags": flags,
        "unrecognized_items": unrecognized_items,
        "ignored_unrecognized": len(unrecognized_items) > 0,
        "needs_clarification": False,
    }


async def analyze_nutrition_text(text: str) -> dict[str, Any]:
    """Умный разбор питания:
    - возвращает {"flags": [...], "unrecognized_items": [...], "ignored_unrecognized": bool, "needs_clarification": False};
    - опечатки в реальных блюдах распознаются;
    - бессмысленный текст и непонятные выражения попадают в unrecognized_items и НИКОГДА не получают флаги.
    """
    clauses = _split_nutrition_clauses(text)
    if not clauses:
        return {
            "flags": [],
            "unrecognized_items": [],
            "ignored_unrecognized": False,
            "needs_clarification": False,
        }

    flags: list[str] = []
    hard_unrecognized: list[str] = []
    ambiguous_clauses: list[str] = []

    for clause in clauses:
        c_flags, recognized = _classify_clause_deterministic(clause)
        if recognized:
            for fl in c_flags:
                if fl not in flags:
                    flags.append(fl)
        elif _is_obvious_gibberish(clause):
            if clause not in hard_unrecognized:
                hard_unrecognized.append(clause[:120])
        else:
            ambiguous_clauses.append(clause[:120])

    # Если все фрагменты уже точно разобраны локально (реальные блюда или явный мусор) — не тратим запрос к LLM
    if not ambiguous_clauses:
        return {
            "flags": flags,
            "unrecognized_items": hard_unrecognized,
            "ignored_unrecognized": len(hard_unrecognized) > 0,
            "needs_clarification": False,
        }

    # Для оставшихся неоднозначных названий (например, редкое реальное блюдо или опечатка вне словаря)
    # спрашиваем Gemini со строгим запретом угадывать флаги по неизвестным словам.
    sys_prompt = (
        "Ты разбираешь список записей о еде пользователя.\n"
        "Твоя задача — отличить РЕАЛЬНЫЕ блюда (включая очевидные опечатки вроде «чичевичный суп» = чечевичный суп, «салатик» = салат) "
        "от НЕПОНЯТНЫХ слов, бессмысленного текста, не-еды или выдуманных названий без состава.\n"
        "Допустимые флаги в массиве flags (только из этого списка):\n"
        '- "protein": мясо, птица, рыба, морепродукты, яйца, творог, сыр, бобовые, чечевица, нут;\n'
        '- "veggies": овощи, салаты, зелень, фрукты, ягоды;\n'
        '- "sweet": сладости, выпечка, шоколад, десерты, сладкие напитки;\n'
        '- "fatty_fastfood": фастфуд, бургеры, шаурма, донер, самса, фри, пицца, чипсы, жареное во фритюре;\n'
        '- "late_meal": явно указана еда поздно вечером, ночью или перед сном.\n'
        "ЖЁСТКИЕ ПРАВИЛА:\n"
        "1. Если элемент НЕ является однозначно понятной едой (бессмысленный набор букв, случайные слова, не-еда, неясный сет/комбо) — "
        "ОБЯЗАТЕЛЬНО помести исходную строку в unrecognized_items и НЕ добавляй для неё НИ ОДНОГО флага.\n"
        "2. ЗАПРЕЩЕНО угадывать sweet, fatty_fastfood, late_meal, protein или veggies по незнакомым словам.\n"
        "3. В recognized_items перечисли только те реальные блюда, которые удалось однозначно опознать (если их нет — верни пустой массив и flags: []).\n"
        'Формат ответа — строго JSON: {"recognized_items": [], "flags": [], "unrecognized_items": []}'
    )

    llm_res = await _call_gemini_nlp_json(sys_prompt, json.dumps(ambiguous_clauses, ensure_ascii=False))
    unrecognized_out = list(hard_unrecognized)

    if isinstance(llm_res, dict):
        raw_rec = llm_res.get("recognized_items")
        recognized_items = [str(x).strip() for x in raw_rec if str(x).strip()] if isinstance(raw_rec, list) else []

        raw_unrec = llm_res.get("unrecognized_items")
        llm_unrec = [str(x).strip()[:120] for x in raw_unrec if str(x).strip()] if isinstance(raw_unrec, list) else []

        for item in llm_unrec:
            if item not in unrecognized_out:
                unrecognized_out.append(item)

        # Анти-галлюцинация: флаги от LLM принимаем ТОЛЬКО если LLM явно подтвердила реальное распознанное блюдо
        if recognized_items:
            raw_flags = llm_res.get("flags")
            if isinstance(raw_flags, list):
                for fl in raw_flags:
                    s = str(fl).strip()
                    if s in ALLOWED_NUTRITION_FLAGS and s not in flags:
                        flags.append(s)
        else:
            # LLM не опознала ни одного реального блюда — все ambiguous_clauses считаются неопознанными
            for cl in ambiguous_clauses:
                if cl not in unrecognized_out:
                    unrecognized_out.append(cl)
    else:
        # Фолбэк без сети/ключа: неизвестные слова честно идут в unrecognized_items без флагов
        for cl in ambiguous_clauses:
            if cl not in unrecognized_out:
                unrecognized_out.append(cl)

    return {
        "flags": flags,
        "unrecognized_items": unrecognized_out,
        "ignored_unrecognized": len(unrecognized_out) > 0,
        "needs_clarification": False,
    }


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
