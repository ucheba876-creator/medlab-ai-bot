from datetime import datetime, timezone
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import User
from app.services.clinical_markers import normalize_lang
from app.services.notification_service import (
    DEFAULT_DEV_BOT_USERNAME,
    get_bot_connect_url,
    render_template,
    send_telegram_message,
)

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

TIME_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class NotificationSettingsUpdateRequest(BaseModel):
    notify_orders: bool | None = None
    notify_retest: bool | None = None
    notify_evening_checkin: bool | None = None
    evening_checkin_time: str | None = Field(default=None, max_length=5)


def _serialize_notification_settings(user: User) -> dict:
    bot_username = (settings.telegram_bot_username or DEFAULT_DEV_BOT_USERNAME).strip().lstrip("@")
    if not bot_username:
        bot_username = DEFAULT_DEV_BOT_USERNAME
    return {
        "notify_orders": bool(getattr(user, "notify_orders", True)),
        "notify_retest": bool(getattr(user, "notify_retest", True)),
        "notify_evening_checkin": bool(getattr(user, "notify_evening_checkin", False)),
        "evening_checkin_time": getattr(user, "evening_checkin_time", "20:30") or "20:30",
        "telegram_linked": user.telegram_id is not None,
        "telegram_id": user.telegram_id,
        "bot_username": bot_username,
        "connect_url": get_bot_connect_url(bot_username),
        "last_notified_at": user.last_notified_at.isoformat() if user.last_notified_at else None,
    }


@router.get("/settings")
async def get_notification_settings(user: User = Depends(get_current_user)):
    return _serialize_notification_settings(user)


@router.patch("/settings")
async def update_notification_settings(
    payload: NotificationSettingsUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.notify_orders is not None:
        user.notify_orders = bool(payload.notify_orders)
    if payload.notify_retest is not None:
        user.notify_retest = bool(payload.notify_retest)
    if payload.notify_evening_checkin is not None:
        user.notify_evening_checkin = bool(payload.notify_evening_checkin)
    if payload.evening_checkin_time is not None:
        cleaned = payload.evening_checkin_time.strip()
        if not TIME_HHMM_RE.match(cleaned):
            lk = normalize_lang(user.lang)
            msg = {
                "kk": "Уақытты СС:ММ форматында көрсетіңіз (мысалы, 20:30).",
                "ru": "Укажите время в формате ЧЧ:ММ (например, 20:30).",
                "en": "Enter time in HH:MM format (e.g., 20:30).",
            }[lk]
            raise HTTPException(status_code=422, detail=msg)
        user.evening_checkin_time = cleaned

    await db.commit()
    await db.refresh(user)
    return _serialize_notification_settings(user)


@router.post("/test")
async def send_test_notification(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lk = normalize_lang(user.lang)
    bot_username = (settings.telegram_bot_username or DEFAULT_DEV_BOT_USERNAME).strip().lstrip("@")
    if not bot_username:
        bot_username = DEFAULT_DEV_BOT_USERNAME

    if user.telegram_id is None:
        msg = {
            "kk": (
                f"Бұл профильге Telegram әлі байланбаған. Хабарламалар алу үшін Telegram арқылы кіріп, "
                f"@{bot_username} ботында /start басыңыз."
            ),
            "ru": (
                f"К этому профилю ещё не привязан Telegram. Войдите через Telegram "
                f"и нажмите /start в боте @{bot_username}, чтобы получать уведомления."
            ),
            "en": (
                f"Telegram is not linked to this profile yet. Sign in with Telegram "
                f"and press /start in @{bot_username} to receive notifications."
            ),
        }[lk]
        raise HTTPException(status_code=400, detail=msg)

    msg_text = render_template(lk, "test")
    ok, err_msg = await send_telegram_message(int(user.telegram_id), msg_text, lang=lk)
    if not ok:
        fallback_err = {
            "kk": f"Сынақ хабарламасын жіберу мүмкін болмады. @{bot_username} ботын ашып, /start басып қайталап көріңіз.",
            "ru": f"Не удалось отправить тестовое уведомление. Откройте @{bot_username}, нажмите /start и повторите.",
            "en": f"Could not send the test notification. Open @{bot_username}, press /start, and try again.",
        }[lk]
        raise HTTPException(status_code=400, detail=err_msg or fallback_err)

    user.last_notified_at = datetime.now(timezone.utc)
    await db.commit()
    ok_msg = {
        "kk": f"Сынақ хабарламасы @{bot_username} арқылы Telegram-ға жіберілді.",
        "ru": f"Тестовое уведомление отправлено в Telegram через @{bot_username}.",
        "en": f"Test notification sent to Telegram via @{bot_username}.",
    }[lk]
    return {
        "sent": True,
        "message": ok_msg,
        "sent_at": user.last_notified_at.isoformat(),
    }
