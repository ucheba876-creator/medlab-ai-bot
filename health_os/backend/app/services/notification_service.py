"""Лёгкий сервис Telegram-уведомлений MedLab Health OS (без ИИ-токенов, без Redis/Celery/APScheduler).

Отправляет через Bot API (`DEV_BOT_TOKEN`):
1. Назначения врача — по расписанию (interval_days + remind_time по локальному времени профиля),
   с проверкой `last_sent_at` в БД против дублей при перезапуске Render.
2. Пересдача анализов (Retest Tracker) — автоматически за 3 дня и в день контрольной даты
   (приоритет ручной даты врача, иначе расчёт по retest_weeks).
3. Вечернее напоминание о «Контексте дня» — по тумблеру, если сегодня чек-ин ещё пустой.
"""

from __future__ import annotations

import asyncio
from datetime import date, datetime, time as dt_time, timedelta, timezone
import logging
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal
from app.demo_seed import get_user_tz
from app.models import DailyCheckin, DoctorOrder, LabResult, NotificationLog, RetestOverride, User
from app.services.clinical_markers import (
    CODES,
    MARKERS,
    get_retest_weeks,
    marker_name,
    marker_status_code,
    normalize_gender,
)
from app.services.health_logic import has_any_checkin_sphere

log = logging.getLogger("health_os.notifications")

DEFAULT_DEV_BOT_USERNAME = "MedLab_Health_OS_Dev_bot"
SCHEDULER_INTERVAL_SECONDS = 15 * 60  # проверка каждые 15 минут
SCHEDULER_INITIAL_DELAY_SECONDS = 60  # мягкая пауза после старта сервера

# Шаблоны текстов без траты токенов ИИ (структура под язык профиля: kk / ru / en)
NOTIFICATION_TEMPLATES: dict[str, dict[str, str]] = {
    "kk": {
        "test": (
            "MedLab Health OS · Хабарламаларды тексеру\n\n"
            "Telegram хабарламалары сәтті қосылды. "
            "Мұнда дәрігер тағайындаулары бойынша жеке еске салғыштар, "
            "талдауды бақылау қайта тапсыру мерзімдері және қосылған болса кешкі «Күн контексті» келеді."
        ),
        "order": (
            "MedLab · Жеке еске салғыш ({time})\n\n"
            "{title}\n\n"
            "Қаласаңыз, MedLab ішінде орындалғанын белгілей аласыз."
        ),
        "retest_3d": (
            "MedLab · Бақылау қайта тапсыруына 3 күн қалды ({target_date})\n\n"
            "Келесі көрсеткіштер бойынша бақылау мерзімі жақындады:\n{markers_list}\n\n"
            "Қайта тапсыру туралы шешімді өзіңіз қабылдайсыз."
        ),
        "retest_0d": (
            "MedLab · Бақылау қайта тапсыру күні бүгін ({target_date})\n\n"
            "Келесі көрсеткіштер бойынша бақылау бағдары келді:\n{markers_list}\n\n"
            "Қанды аш қарынға тапсыратын болсаңыз, зертханаға таңертең барған ыңғайлы."
        ),
        "evening_checkin": (
            "MedLab · Күн контексті\n\n"
            "Бүгінгі ұйқы, кернеу, тамақтану және қозғалыс белгілері әлі толтырылмаған. "
            "Бір минут уақытыңыз болса, MedLab ішінде бүгінгі күннің қысқаша көрінісін белгілеңіз."
        ),
    },
    "ru": {
        "test": (
            "MedLab Health OS · Проверка уведомлений\n\n"
            "Telegram-уведомления подключены корректно. "
            "Сюда будут приходить ваши личные напоминания о назначениях, сроках пересдачи анализов "
            "и, если включено, вечерний «Контекст дня»."
        ),
        "order": (
            "MedLab · Личное напоминание ({time})\n\n"
            "{title}\n\n"
            "Откройте MedLab, чтобы отметить выполнение при желании."
        ),
        "retest_3d": (
            "MedLab · Пересдача анализов через 3 дня ({target_date})\n\n"
            "Ориентировочный срок контроля подходит для показателей:\n{markers_list}\n\n"
            "Решение о повторной сдаче остаётся за вами."
        ),
        "retest_0d": (
            "MedLab · Контрольная дата пересдачи сегодня ({target_date})\n\n"
            "Подошёл ориентир пересдачи для показателей:\n{markers_list}\n\n"
            "При сдаче крови натощак удобнее планировать визит в лабораторию утром."
        ),
        "evening_checkin": (
            "MedLab · Контекст дня\n\n"
            "Сегодняшние отметки сна, напряжения, питания и движения пока пусты. "
            "Если есть минута — зафиксируйте короткую картину дня в MedLab."
        ),
    },
    "en": {
        "test": (
            "MedLab Health OS · Notification check\n\n"
            "Telegram notifications are connected. You will receive your scheduled personal reminders, "
            "lab retest notices, and optional evening Daily Context prompts here."
        ),
        "order": (
            "MedLab · Personal reminder ({time})\n\n"
            "{title}\n\n"
            "Open MedLab if you would like to mark it done."
        ),
        "retest_3d": (
            "MedLab · Lab retest in 3 days ({target_date})\n\n"
            "Suggested control check window is approaching for:\n{markers_list}\n\n"
            "The decision to retest is always up to you."
        ),
        "retest_0d": (
            "MedLab · Lab retest date today ({target_date})\n\n"
            "Suggested control check date reached for:\n{markers_list}\n\n"
            "For fasting blood work, scheduling a morning lab visit is usually most convenient."
        ),
        "evening_checkin": (
            "MedLab · Daily Context\n\n"
            "Today's sleep, stress, nutrition, and movement entries are still empty. "
            "If you have a minute, log a quick snapshot of your day in MedLab."
        ),
    },
}


def resolve_notification_lang(lang: str | None) -> str:
    code = (lang or "kk").strip().lower()[:2]
    return code if code in NOTIFICATION_TEMPLATES else "kk"


def get_bot_connect_url(bot_username: str | None = None) -> str:
    uname = (bot_username or settings.telegram_bot_username or DEFAULT_DEV_BOT_USERNAME).strip().lstrip("@")
    if not uname:
        uname = DEFAULT_DEV_BOT_USERNAME
    return f"https://t.me/{uname}?start=notify"


def render_template(lang: str | None, key: str, **kwargs: Any) -> str:
    lk = resolve_notification_lang(lang)
    tpl = NOTIFICATION_TEMPLATES.get(lk, NOTIFICATION_TEMPLATES["kk"]).get(
        key, NOTIFICATION_TEMPLATES["kk"].get(key, "")
    )
    return tpl.format(**kwargs)


def _parse_hhmm(raw: str | None, fallback: dt_time = dt_time(9, 0)) -> dt_time:
    val = (raw or "").strip()
    try:
        parts = val.split(":")
        h = int(parts[0])
        m = int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return dt_time(h, m)
    except Exception:
        pass
    return fallback


async def send_telegram_message(telegram_id: int, text: str, lang: str = "kk") -> tuple[bool, str | None]:
    """Отправляет текстовое сообщение через Telegram Bot API (DEV_BOT_TOKEN -> BOT_TOKEN).
    Возвращает (ok, human_error_message).
    """
    lk = resolve_notification_lang(lang)
    token = settings.effective_bot_token
    if not token:
        return (
            False,
            {
                "kk": "Серверде Telegram-бот токені (DEV_BOT_TOKEN) бапталмаған.",
                "ru": "На сервере не настроен токен Telegram-бота (DEV_BOT_TOKEN). Проверьте переменные окружения.",
                "en": "Telegram bot token (DEV_BOT_TOKEN) is not configured on the server.",
            }[lk],
        )

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = {
        "chat_id": int(telegram_id),
        "text": text,
        "disable_web_page_preview": True,
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json=payload)
        body: dict[str, Any] = {}
        try:
            body = resp.json()
        except Exception:
            body = {}

        if resp.status_code == 200 and body.get("ok") is True:
            return True, None

        desc = str(body.get("description") or f"HTTP {resp.status_code}")
        low_desc = desc.lower()
        if (
            resp.status_code in (400, 403)
            and any(
                k in low_desc
                for k in (
                    "bot was blocked",
                    "chat not found",
                    "can't initiate conversation",
                    "user is deactivated",
                    "forbidden",
                )
            )
        ):
            return (
                False,
                {
                    "kk": f"@{DEFAULT_DEV_BOT_USERNAME} боты сізге бірінші болып жаза алмайды. «Telegram хабарламаларын қосу» батырмасын басып, ботқа /start жіберіңіз.",
                    "ru": f"Бот @{DEFAULT_DEV_BOT_USERNAME} не может написать вам первым. Нажмите «Подключить уведомления в Telegram», отправьте /start боту и повторите проверку.",
                    "en": f"Bot @{DEFAULT_DEV_BOT_USERNAME} cannot message you first. Open Telegram notifications, send /start to the bot, and try again.",
                }[lk],
            )
        return (
            False,
            {
                "kk": f"Telegram жіберу кезінде қате қайтарды ({desc}).",
                "ru": f"Telegram вернул ошибку при отправке ({desc}).",
                "en": f"Telegram returned an error while sending ({desc}).",
            }[lk],
        )
    except Exception as exc:
        log.warning("Telegram sendMessage failed (chat_id=%s): %s", telegram_id, exc)
        return (
            False,
            {
                "kk": "Telegram API-мен байланысу мүмкін болмады. Бір минуттан кейін қайталап көріңіз.",
                "ru": "Не удалось связаться с Telegram API. Попробуйте повторить через минуту.",
                "en": "Could not reach Telegram API. Please try again in a minute.",
            }[lk],
        )


async def _has_dedupe_log(db: AsyncSession, user_id: int, dedupe_key: str) -> bool:
    existing = await db.scalar(
        select(NotificationLog.id).where(
            NotificationLog.user_id == user_id,
            NotificationLog.dedupe_key == dedupe_key,
        )
    )
    return existing is not None


async def _record_dedupe_log(db: AsyncSession, user_id: int, kind: str, dedupe_key: str) -> None:
    db.add(
        NotificationLog(
            user_id=user_id,
            kind=kind,
            dedupe_key=dedupe_key,
            sent_at=datetime.now(timezone.utc),
        )
    )


async def _process_user_order_reminders(
    db: AsyncSession,
    user: User,
    now_local: datetime,
    now_utc: datetime,
) -> int:
    if not getattr(user, "notify_orders", True) or not user.telegram_id:
        return 0

    orders = list(
        (
            await db.scalars(
                select(DoctorOrder)
                .where(
                    DoctorOrder.user_id == user.id,
                    DoctorOrder.kind == "regular",
                    DoctorOrder.active.is_(True),
                    DoctorOrder.remind_telegram.is_(True),
                )
                .order_by(DoctorOrder.id.asc())
            )
        ).all()
    )
    if not orders:
        return 0

    tz = get_user_tz(user.timezone)
    today_local = now_local.date()
    sent_count = 0

    for order in orders:
        target_t = _parse_hhmm(getattr(order, "remind_time", "09:00"), dt_time(9, 0))
        if now_local.time() < target_t:
            continue

        interval = max(1, int(order.interval_days or 1))
        last_sent = getattr(order, "last_sent_at", None)
        if last_sent is not None:
            if last_sent.tzinfo is None:
                last_sent = last_sent.replace(tzinfo=timezone.utc)
            last_local_date = last_sent.astimezone(tz).date()
            if (today_local - last_local_date).days < interval:
                continue

        msg = render_template(
            user.lang,
            "order",
            time=order.remind_time or "09:00",
            title=order.title,
        )
        ok, _ = await send_telegram_message(int(user.telegram_id), msg)
        if ok:
            order.last_sent_at = now_utc
            user.last_notified_at = now_utc
            sent_count += 1

    return sent_count


async def _process_user_retest_reminders(
    db: AsyncSession,
    user: User,
    now_local: datetime,
    now_utc: datetime,
) -> int:
    if not getattr(user, "notify_retest", True) or not user.telegram_id:
        return 0

    # Не беспокоим ночью: отправляем напоминания о пересдаче с 10:00 локального времени
    if now_local.time() < dt_time(10, 0):
        return 0

    lab_rows = list(
        (
            await db.scalars(
                select(LabResult)
                .where(LabResult.user_id == user.id)
                .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
            )
        ).all()
    )
    if not lab_rows:
        return 0

    latest_by_code: dict[str, LabResult] = {}
    for row in lab_rows:
        if row.marker_code in MARKERS and row.marker_code not in latest_by_code:
            latest_by_code[row.marker_code] = row

    override_rows = list(
        (await db.scalars(select(RetestOverride).where(RetestOverride.user_id == user.id))).all()
    )
    overrides = {r.marker_code.upper(): r for r in override_rows}
    global_ov = overrides.get("ALL")

    g = normalize_gender(user.gender)
    lk = resolve_notification_lang(user.lang)
    today_local = now_local.date()

    due_3d: list[tuple[str, date]] = []
    due_0d: list[tuple[str, date]] = []

    for code in CODES:
        row = latest_by_code.get(code)
        if not row:
            continue
        if marker_status_code(code, g, float(row.value)) == "green":
            continue

        try:
            taken_dt = date.fromisoformat(row.taken_at)
        except Exception:
            taken_dt = today_local

        target_dt = taken_dt + timedelta(weeks=get_retest_weeks(code))
        ov = overrides.get(code) or global_ov
        if ov:
            try:
                target_dt = date.fromisoformat(ov.doctor_retest_date)
            except Exception:
                pass

        days_left = (target_dt - today_local).days
        if days_left == 3:
            due_3d.append((marker_name(code, lk), target_dt))
        elif days_left == 0:
            due_0d.append((marker_name(code, lk), target_dt))

    sent_count = 0
    for stage, items in (("retest_3d", due_3d), ("retest_0d", due_0d)):
        if not items:
            continue
        dedupe_key = f"{stage}:{today_local.isoformat()}"
        if await _has_dedupe_log(db, user.id, dedupe_key):
            continue
        target_str = items[0][1].strftime("%d.%m.%Y")
        markers_list = "\n".join(f"• {name}" for name, _ in items[:8])
        msg = render_template(
            user.lang,
            stage,
            target_date=target_str,
            markers_list=markers_list,
        )
        ok, _ = await send_telegram_message(int(user.telegram_id), msg)
        if ok:
            await _record_dedupe_log(db, user.id, stage, dedupe_key)
            user.last_notified_at = now_utc
            sent_count += 1

    return sent_count


async def _process_user_evening_checkin(
    db: AsyncSession,
    user: User,
    now_local: datetime,
    now_utc: datetime,
) -> int:
    if not getattr(user, "notify_evening_checkin", False) or not user.telegram_id:
        return 0

    today_iso = now_local.date().isoformat()
    if getattr(user, "last_evening_notified_date", None) == today_iso:
        return 0

    evening_t = _parse_hhmm(getattr(user, "evening_checkin_time", "20:30"), dt_time(20, 30))
    if now_local.time() < evening_t:
        return 0

    today_checkin = await db.scalar(
        select(DailyCheckin).where(
            DailyCheckin.user_id == user.id,
            DailyCheckin.date == today_iso,
        )
    )
    if today_checkin is not None and has_any_checkin_sphere(today_checkin):
        return 0

    dedupe_key = f"evening_checkin:{today_iso}"
    if await _has_dedupe_log(db, user.id, dedupe_key):
        user.last_evening_notified_date = today_iso
        return 0

    msg = render_template(user.lang, "evening_checkin")
    ok, _ = await send_telegram_message(int(user.telegram_id), msg)
    if ok:
        user.last_evening_notified_date = today_iso
        user.last_notified_at = now_utc
        await _record_dedupe_log(db, user.id, "evening_checkin", dedupe_key)
        return 1
    return 0


async def run_notification_tick(db: AsyncSession) -> dict[str, int]:
    """Однократный проход проверки уведомлений для всех пользователей с привязанным telegram_id."""
    if not settings.effective_bot_token:
        return {"users_checked": 0, "sent": 0}

    users = list(
        (
            await db.scalars(
                select(User).where(
                    User.telegram_id.is_not(None),
                    User.is_demo.is_(False),
                )
            )
        ).all()
    )
    now_utc = datetime.now(timezone.utc)
    total_sent = 0

    for user in users:
        try:
            tz = get_user_tz(user.timezone)
            now_local = now_utc.astimezone(tz)
            sent_u = 0
            sent_u += await _process_user_order_reminders(db, user, now_local, now_utc)
            sent_u += await _process_user_retest_reminders(db, user, now_local, now_utc)
            sent_u += await _process_user_evening_checkin(db, user, now_local, now_utc)
            if sent_u > 0:
                await db.commit()
                total_sent += sent_u
        except Exception as exc:
            await db.rollback()
            log.warning("Notification processing error for user_id=%s: %s", user.id, exc)

    return {"users_checked": len(users), "sent": total_sent}


async def notification_scheduler_loop(
    interval_seconds: int = SCHEDULER_INTERVAL_SECONDS,
    initial_delay_seconds: int = SCHEDULER_INITIAL_DELAY_SECONDS,
) -> None:
    """Лёгкий фоновый asyncio-цикл в lifespan FastAPI (тихий try/except, без Celery/Redis)."""
    try:
        if initial_delay_seconds > 0:
            await asyncio.sleep(initial_delay_seconds)
        while True:
            try:
                async with AsyncSessionLocal() as db:
                    stats = await run_notification_tick(db)
                    if stats["sent"] > 0:
                        log.info(
                            "Telegram notifications tick completed: checked=%d sent=%d",
                            stats["users_checked"],
                            stats["sent"],
                        )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("Telegram notification loop tick error (non-fatal): %s", exc)

            await asyncio.sleep(interval_seconds)
    except asyncio.CancelledError:
        log.info("Telegram notification scheduler stopped cleanly.")
        raise
