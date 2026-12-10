import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CoachMessage,
    DailyCheckin,
    DoctorOrder,
    FocusSession,
    LabResult,
    NotificationLog,
    RetestOverride,
    User,
    XPEvent,
)

DEMO_USER_ID = 999001


def get_user_tz(tz_name: str = "Asia/Almaty"):
    try:
        return ZoneInfo(tz_name or "Asia/Almaty")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=5))


async def delete_all_user_data(db: AsyncSession, user_id: int) -> None:
    """Полное удаление данных пользователя (/delete, MAIN_PROJECT.md §11)."""
    await db.execute(delete(XPEvent).where(XPEvent.user_id == user_id))
    await db.execute(delete(DailyCheckin).where(DailyCheckin.user_id == user_id))
    await db.execute(delete(DoctorOrder).where(DoctorOrder.user_id == user_id))
    await db.execute(delete(FocusSession).where(FocusSession.user_id == user_id))
    await db.execute(delete(LabResult).where(LabResult.user_id == user_id))
    await db.execute(delete(RetestOverride).where(RetestOverride.user_id == user_id))
    await db.execute(delete(CoachMessage).where(CoachMessage.user_id == user_id))
    await db.execute(delete(NotificationLog).where(NotificationLog.user_id == user_id))
    await db.execute(delete(User).where(User.id == user_id))
    await db.commit()


# 16 осмысленных дней демо-истории для наглядной работы «Итогов периода» (Spotify Wrapped),
# мини-истории питания и сопоставления прошлых/текущих недель.
DEMO_HISTORY_DAYS = [
    {
        "days_ago": 16,
        "sleep_hours": 7.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Овсянка с бананом, куриный суп и гречка с котлетой",
        "hydration_level": "1_2l",
        "water_glasses": 6,
        "nut_flags": ["protein"],
        "meals_tags": ["homemade", "protein"],
        "activity_level": "short_walk",
        "activity_minutes": 25,
        "activity_steps": 6400,
        "activity_note": "Вечерняя прогулка у дома",
        "act_intensity": "light",
    },
    {
        "days_ago": 15,
        "sleep_hours": 6.0,
        "sleep_note": "",
        "sleep_tags": ["hard_to_fall_asleep"],
        "sleep_flags": ["hard_to_fall_asleep"],
        "stress_state": "high_stress",
        "stress_level": 4,
        "stress_note": "Учёба, сложный семинар и много заданий",
        "stress_cats": ["study_work", "overload"],
        "nutrition_text": "Самса по дороге на пары, кофе с шоколадкой, вечером макароны",
        "hydration_level": "under_1l",
        "water_glasses": 3,
        "nut_flags": ["sweet", "fatty_fastfood"],
        "meals_tags": ["sweet", "fastfood"],
        "activity_level": "minimal",
        "activity_minutes": 8,
        "activity_steps": 2300,
        "activity_note": "Весь день за ноутбуком",
        "act_intensity": None,
    },
    {
        "days_ago": 14,
        "sleep_hours": 4.5,
        "sleep_note": "",
        "sleep_tags": ["late_bedtime", "night_waking"],
        "sleep_flags": ["late_bedtime", "night_waking"],
        "stress_state": "high_stress",
        "stress_level": 4,
        "stress_note": "Дедлайны по курсовой и сильный недосып",
        "stress_cats": ["overload", "sleep_deficit", "study_work"],
        "nutrition_text": "Бутерброды с сыром, вечером бургер и сладкий чай поздно ночью",
        "hydration_level": "under_1l",
        "water_glasses": 3,
        "nut_flags": ["protein", "sweet", "fatty_fastfood", "late_meal"],
        "meals_tags": ["protein", "sweet", "fastfood", "late_meal"],
        "activity_level": "minimal",
        "activity_minutes": 10,
        "activity_steps": 2600,
        "activity_note": "",
        "act_intensity": None,
    },
    {
        "days_ago": 13,
        "sleep_hours": 7.0,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "tension",
        "stress_level": 2,
        "stress_note": "Рабочие созвоны и учебные задачи",
        "stress_cats": ["study_work"],
        "nutrition_text": "Яичница с помидорами, суп-лапша с курицей и свежий салат",
        "hydration_level": "1_2l",
        "water_glasses": 6,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "short_walk",
        "activity_minutes": 20,
        "activity_steps": 5800,
        "activity_note": "Пешком с учёбы",
        "act_intensity": "light",
    },
    {
        "days_ago": 12,
        "sleep_hours": 4.5,
        "sleep_note": "",
        "sleep_tags": ["night_waking", "noise_environment"],
        "sleep_flags": ["night_waking", "noise_environment"],
        "stress_state": "exhaustion",
        "stress_level": 5,
        "stress_note": "Аврал по проекту, ссора и нехватка сна",
        "stress_cats": ["overload", "relationships", "sleep_deficit"],
        "nutrition_text": "Донер и картошка фри днём, вечером печенье с чаем перед сном",
        "hydration_level": "under_1l",
        "water_glasses": 3,
        "nut_flags": ["sweet", "fatty_fastfood", "late_meal"],
        "meals_tags": ["sweet", "fastfood", "late_meal"],
        "activity_level": "minimal",
        "activity_minutes": 5,
        "activity_steps": 1900,
        "activity_note": "",
        "act_intensity": None,
    },
    {
        "days_ago": 11,
        "sleep_hours": 8.0,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Творог с ягодами, плов с говядиной и салат из огурцов и томатов",
        "hydration_level": "2_3l",
        "water_glasses": 9,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "active_day",
        "activity_minutes": 40,
        "activity_steps": 8400,
        "activity_note": "Долгая прогулка в парке",
        "act_intensity": "moderate",
    },
    {
        "days_ago": 10,
        "sleep_hours": 8.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Омлет с зеленью, запечённая рыба с рисом и овощной салат",
        "hydration_level": "2_3l",
        "water_glasses": 9,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "workout",
        "activity_minutes": 45,
        "activity_steps": 9100,
        "activity_note": "Тренировка и растяжка для спины 45 мин",
        "act_intensity": "moderate",
    },
    {
        "days_ago": 9,
        "sleep_hours": 6.5,
        "sleep_note": "",
        "sleep_tags": ["late_bedtime"],
        "sleep_flags": ["late_bedtime"],
        "stress_state": "tension",
        "stress_level": 2,
        "stress_note": "Учёба и планирование расходов на месяц",
        "stress_cats": ["study_work", "finances"],
        "nutrition_text": "Овсянка с яблоком, чечевичный суп и лаваш с сыром",
        "hydration_level": "1_2l",
        "water_glasses": 6,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "short_walk",
        "activity_minutes": 20,
        "activity_steps": 5400,
        "activity_note": "Короткая прогулка вечером",
        "act_intensity": "light",
    },
    {
        "days_ago": 8,
        "sleep_hours": 7.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Греческий йогурт с бананом, тушёная индейка с гречкой и огурцами",
        "hydration_level": "1_2l",
        "water_glasses": 6,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "active_day",
        "activity_minutes": 35,
        "activity_steps": 7900,
        "activity_note": "Бодрая ходьба по делам",
        "act_intensity": "moderate",
    },
    {
        "days_ago": 7,
        "sleep_hours": 7.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "tension",
        "stress_level": 2,
        "stress_note": "Подготовка отчёта по практике",
        "stress_cats": ["study_work"],
        "nutrition_text": "Тост с авокадо и яйцом, куриная грудка с овощами на ужин",
        "hydration_level": "2_3l",
        "water_glasses": 8,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "short_walk",
        "activity_minutes": 25,
        "activity_steps": 6300,
        "activity_note": "Разминка шеи и вечерняя прогулка",
        "act_intensity": "light",
    },
    {
        "days_ago": 6,
        "sleep_hours": 5.5,
        "sleep_note": "",
        "sleep_tags": ["hard_to_fall_asleep", "late_bedtime"],
        "sleep_flags": ["hard_to_fall_asleep", "late_bedtime"],
        "stress_state": "high_stress",
        "stress_level": 4,
        "stress_note": "Защита модуля в университете, дедлайн и недосып",
        "stress_cats": ["study_work", "overload", "sleep_deficit"],
        "nutrition_text": "Самса и сладкий латте утром, вечером пицца и шоколад",
        "hydration_level": "under_1l",
        "water_glasses": 3,
        "nut_flags": ["sweet", "fatty_fastfood"],
        "meals_tags": ["sweet", "fastfood"],
        "activity_level": "minimal",
        "activity_minutes": 10,
        "activity_steps": 2900,
        "activity_note": "",
        "act_intensity": None,
    },
    {
        "days_ago": 5,
        "sleep_hours": 7.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Овсянка с бананом, куриный суп и гречка с котлетой",
        "hydration_level": "1_2l",
        "water_glasses": 6,
        "nut_flags": ["protein"],
        "meals_tags": ["homemade", "protein"],
        "activity_level": "active_day",
        "activity_minutes": 30,
        "activity_steps": 7400,
        "activity_note": "Бодрая ходьба 30 мин",
        "act_intensity": "moderate",
    },
    {
        "days_ago": 4,
        "sleep_hours": 8.0,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Шакшука с брынзой и томатами, манты с тыквой и мясом, зелёный чай",
        "hydration_level": "2_3l",
        "water_glasses": 8,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "workout",
        "activity_minutes": 45,
        "activity_steps": 8800,
        "activity_note": "Интервальная тренировка и растяжка",
        "act_intensity": "high",
    },
    {
        "days_ago": 3,
        "sleep_hours": 7.5,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "tension",
        "stress_level": 2,
        "stress_note": "Рабочие задачи и учёба",
        "stress_cats": ["study_work"],
        "nutrition_text": "Творог с орехами, запечённая форель с овощным салатом",
        "hydration_level": "2_3l",
        "water_glasses": 8,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "short_walk",
        "activity_minutes": 25,
        "activity_steps": 6700,
        "activity_note": "Спокойная прогулка перед сном",
        "act_intensity": "light",
    },
    {
        "days_ago": 2,
        "sleep_hours": 6.0,
        "sleep_note": "",
        "sleep_tags": ["night_waking"],
        "sleep_flags": ["night_waking"],
        "stress_state": "high_stress",
        "stress_level": 4,
        "stress_note": "Много задач по учёбе и усталость глаз",
        "stress_cats": ["study_work", "overload", "health"],
        "nutrition_text": "Круассан с кофе, вечером бургер и кусочек торта",
        "hydration_level": "1_2l",
        "water_glasses": 5,
        "nut_flags": ["sweet", "fatty_fastfood"],
        "meals_tags": ["sweet", "fastfood"],
        "activity_level": "minimal",
        "activity_minutes": 10,
        "activity_steps": 2800,
        "activity_note": "",
        "act_intensity": None,
    },
    {
        "days_ago": 1,
        "sleep_hours": 8.0,
        "sleep_note": "",
        "sleep_flags": [],
        "stress_state": "calm",
        "stress_level": 1,
        "stress_note": "",
        "stress_cats": [],
        "nutrition_text": "Плов с говядиной и свежий салат ачичук, вечером кефир",
        "hydration_level": "2_3l",
        "water_glasses": 8,
        "nut_flags": ["protein", "veggies"],
        "meals_tags": ["homemade", "protein", "vegetables"],
        "activity_level": "active_day",
        "activity_minutes": 35,
        "activity_steps": 8100,
        "activity_note": "Утренняя разминка и прогулка 35 мин",
        "act_intensity": "moderate",
    },
]


async def ensure_demo_user(db: AsyncSession, force_reset: bool = False, lang: str | None = None) -> User:
    """Создаёт или обновляет синтетический демо-профиль (16 дней записей с текстами и NLP-флагами)."""
    tz = get_user_tz("Asia/Almaty")
    now_local = datetime.now(tz)
    today = now_local.date()
    target_lang = lang if lang in ("kk", "ru", "en") else None

    if force_reset:
        await delete_all_user_data(db, DEMO_USER_ID)

    existing = await db.get(User, DEMO_USER_ID)
    if existing:
        latest_row = await db.scalar(
            select(DailyCheckin)
            .where(DailyCheckin.user_id == DEMO_USER_ID)
            .order_by(DailyCheckin.date.desc())
            .limit(1)
        )
        total_cnt = int(
            await db.scalar(select(func.count(DailyCheckin.id)).where(DailyCheckin.user_id == DEMO_USER_ID)) or 0
        )
        yesterday_iso = (today - timedelta(days=1)).isoformat()
        tsh_exists = await db.scalar(
            select(LabResult.id).where(LabResult.user_id == DEMO_USER_ID, LabResult.marker_code == "TSH").limit(1)
        )
        has_wave3_data = bool(
            latest_row
            and latest_row.date >= yesterday_iso
            and total_cnt >= 14
            and tsh_exists is not None
            and (getattr(latest_row, "nutrition_entries_json", "[]") or "[]") != "[]"
            and '"tags"' in (getattr(latest_row, "nlp_flags_json", "{}") or "{}")
        )
        if has_wave3_data:
            if target_lang and existing.lang != target_lang:
                existing.lang = target_lang
                await db.commit()
                await db.refresh(existing)
            return existing
        await delete_all_user_data(db, DEMO_USER_ID)

    demo_user = User(
        id=DEMO_USER_ID,
        telegram_id=None,
        auth_source="demo",
        username="demo_medlab_kz",
        first_name="Демо-профиль",
        lang=target_lang or "kk",
        gender="f",
        age=22,
        height_cm=166.0,
        weight_kg=58.0,
        daily_rhythm="standard",
        timezone="Asia/Almaty",
        allergies="",
        is_demo=True,
    )
    db.add(demo_user)
    await db.flush()

    for item in DEMO_HISTORY_DAYS:
        days_ago = int(item["days_ago"])
        d_str = (today - timedelta(days=days_ago)).isoformat()
        sleep_tags = list(item.get("sleep_tags") or item["sleep_flags"] or ["ok"])
        sleep_disruptions = [t for t in sleep_tags if t != "ok"]
        nlp_payload = {
            "sleep": {"tags": sleep_tags, "flags": sleep_disruptions},
            "stress": {"categories": item["stress_cats"]},
            "nutrition": {"flags": item["nut_flags"], "unrecognized_items": [], "needs_clarification": False},
            "activity": {"intensity": item["act_intensity"]},
        }
        sleep_q = "groggy" if sleep_disruptions else "normal"
        raw_meals = [part.strip() for part in item["nutrition_text"].split(",") if part.strip()]
        entries_list = raw_meals if raw_meals else ([item["nutrition_text"]] if item["nutrition_text"] else [])

        db.add(
            DailyCheckin(
                user_id=DEMO_USER_ID,
                date=d_str,
                sleep_bedtime="23:30",
                sleep_waketime="07:00",
                sleep_hours=float(item["sleep_hours"]),
                sleep_quality=sleep_q,
                sleep_note=item["sleep_note"],
                stress_level=int(item["stress_level"]),
                stress_state=item["stress_state"],
                stress_reason=item["stress_note"][:128],
                stress_note=item["stress_note"],
                meals_tags_json=json.dumps(item["meals_tags"], ensure_ascii=False),
                nutrition_entries_json=json.dumps(entries_list, ensure_ascii=False),
                nutrition_text=item["nutrition_text"],
                hydration_level=item["hydration_level"],
                water_glasses=int(item["water_glasses"]),
                activity_done=True,
                activity_level=item["activity_level"],
                activity_intensity=str(item["act_intensity"] or ""),
                activity_minutes=int(item["activity_minutes"]),
                activity_steps=int(item["activity_steps"]),
                activity_title=(item["activity_note"] or "Движение за день")[:128],
                activity_note=item["activity_note"],
                nlp_flags_json=json.dumps(nlp_payload, ensure_ascii=False),
                daily_goal_text="",
            )
        )

    # Назначения врача (MAIN_PROJECT.md §6)
    db.add_all(
        [
            DoctorOrder(
                user_id=DEMO_USER_ID,
                kind="restriction",
                title="Ограничить добавленный сахар и сладкие напитки вечером",
                remind_time="09:00",
                remind_telegram=False,
                active=True,
            ),
            DoctorOrder(
                user_id=DEMO_USER_ID,
                kind="regular",
                title="Разминка грудного отдела 10 мин",
                interval_days=2,
                remind_time="19:30",
                remind_telegram=True,
                last_done_at=datetime.now(timezone.utc) - timedelta(days=2, hours=4),
                active=True,
            ),
        ]
    )

    # Два синтетических набора анализов «Было / Стало» (MAIN_PROJECT.md §9, §11)
    prev_date = (today - timedelta(days=120)).isoformat()
    curr_date = (today - timedelta(days=14)).isoformat()
    synthetic_labs = [
        (prev_date, "FERRITIN", 11.2, "мкг/л"),
        (curr_date, "FERRITIN", 18.4, "мкг/л"),
        (prev_date, "HGB", 116.0, "г/л"),
        (curr_date, "HGB", 124.0, "г/л"),
        (prev_date, "VITD", 16.5, "нг/мл"),
        (curr_date, "VITD", 24.8, "нг/мл"),
        (prev_date, "MG", 0.63, "ммоль/л"),
        (curr_date, "MG", 0.78, "ммоль/л"),
        (prev_date, "GLU", 5.8, "ммоль/л"),
        (curr_date, "GLU", 5.2, "ммоль/л"),
        (prev_date, "CHOL", 5.4, "ммоль/л"),
        (curr_date, "CHOL", 4.9, "ммоль/л"),
        # Клинические маркеры для демонстрации изоляции clinical_only в Retest Tracker и «Базовом чекапе»
        (prev_date, "TSH", 4.9, "мкМЕ/мл"),
        (curr_date, "TSH", 4.4, "мкМЕ/мл"),
        (curr_date, "ALT", 22.0, "Ед/л"),
        (curr_date, "AST", 21.0, "Ед/л"),
        (curr_date, "CREAT", 64.0, "мкмоль/л"),
        (curr_date, "PLT", 248.0, "×10⁹/л"),
    ]
    for taken_at, code, val, unit in synthetic_labs:
        db.add(
            LabResult(
                user_id=DEMO_USER_ID,
                taken_at=taken_at,
                marker_code=code,
                value=val,
                unit=unit,
                is_synthetic=True,
            )
        )

    await db.commit()
    result = await db.execute(select(User).where(User.id == DEMO_USER_ID))
    return result.scalar_one()
