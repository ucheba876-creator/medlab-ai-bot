import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CoachMessage, DailyCheckin, DoctorOrder, FocusSession, LabResult, User, XPEvent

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
    await db.execute(delete(CoachMessage).where(CoachMessage.user_id == user_id))
    await db.execute(delete(User).where(User.id == user_id))
    await db.commit()


async def ensure_demo_user(db: AsyncSession, force_reset: bool = False) -> User:
    """Создаёт или обновляет синтетический демо-профиль для проверки без Telegram-аккаунта."""
    if force_reset:
        await delete_all_user_data(db, DEMO_USER_ID)

    existing = await db.get(User, DEMO_USER_ID)
    if existing:
        return existing

    tz = get_user_tz("Asia/Almaty")
    now_local = datetime.now(tz)
    today = now_local.date()

    demo_user = User(
        id=DEMO_USER_ID,
        username="demo_student_kz",
        first_name="Айгерим (Демо)",
        lang="ru",
        gender="f",
        age=20,
        timezone="Asia/Almaty",
        allergies="",
        is_demo=True,
    )
    db.add(demo_user)
    await db.flush()

    # Синтетическая серия за последние 6 дней (помечена через is_demo профиля)
    sample_days = [
        (5, 7.5, 2, ["homemade"], 6, True, 20, "Прогулка 20 минут"),
        (4, 6.5, 3, ["homemade", "sweet"], 5, True, 15, "Разминка для спины"),
        (3, 7.2, 2, ["homemade"], 7, True, 15, "Прогулка без телефона"),
        (2, 6.0, 4, ["fastfood"], 4, False, 0, ""),
        (1, 7.8, 2, ["homemade"], 6, True, 15, "Утренняя разминка"),
    ]
    for days_ago, sleep_h, stress, tags, water, act_done, act_min, act_title in sample_days:
        d_str = (today - timedelta(days=days_ago)).isoformat()
        db.add(
            DailyCheckin(
                user_id=DEMO_USER_ID,
                date=d_str,
                sleep_bedtime="23:30",
                sleep_waketime="07:00",
                sleep_hours=sleep_h,
                stress_level=stress,
                stress_reason="Учёба / дедлайны" if stress >= 3 else "Спокойный день",
                meals_tags_json=json.dumps(tags, ensure_ascii=False),
                water_glasses=water,
                activity_done=act_done,
                activity_minutes=act_min,
                activity_title=act_title,
                daily_goal_text="Лечь до 23:30 и сделать 10-минутную разминку",
            )
        )
        db.add(XPEvent(user_id=DEMO_USER_ID, date=d_str, xp=25, type="checkin"))
        if act_done:
            db.add(XPEvent(user_id=DEMO_USER_ID, date=d_str, xp=30, type="focus_bonus"))

    # Назначения врача (MAIN_PROJECT.md §6)
    db.add_all(
        [
            DoctorOrder(
                user_id=DEMO_USER_ID,
                kind="restriction",
                title="Ограничить добавленный сахар и сладкие напитки вечером",
                active=True,
            ),
            DoctorOrder(
                user_id=DEMO_USER_ID,
                kind="regular",
                title="Разминка для грудного отдела спины (10 мин)",
                interval_days=2,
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
        (prev_date, "GLU", 5.8, "ммоль/л"),
        (curr_date, "GLU", 5.2, "ммоль/л"),
        (prev_date, "CHOL", 5.4, "ммоль/л"),
        (curr_date, "CHOL", 4.9, "ммоль/л"),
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
