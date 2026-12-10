from datetime import datetime, timezone
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import User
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
            raise HTTPException(
                status_code=422,
                detail="Укажите время в формате ЧЧ:ММ (например, 20:30).",
            )
        user.evening_checkin_time = cleaned

    await db.commit()
    await db.refresh(user)
    return _serialize_notification_settings(user)


@router.post("/test")
async def send_test_notification(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    bot_username = (settings.telegram_bot_username or DEFAULT_DEV_BOT_USERNAME).strip().lstrip("@")
    if not bot_username:
        bot_username = DEFAULT_DEV_BOT_USERNAME

    if user.telegram_id is None:
        raise HTTPException(
            status_code=400,
            detail=(
                f"К этому профилю ещё не привязан Telegram. Войдите через Telegram "
                f"и нажмите /start в боте @{bot_username}, чтобы получать уведомления."
            ),
        )

    msg = render_template(user.lang, "test")
    ok, err_msg = await send_telegram_message(int(user.telegram_id), msg)
    if not ok:
        raise HTTPException(
            status_code=400,
            detail=err_msg
            or f"Не удалось отправить тестовое уведомление. Откройте @{bot_username}, нажмите /start и повторите.",
        )

    user.last_notified_at = datetime.now(timezone.utc)
    await db.commit()
    return {
        "sent": True,
        "message": f"Тестовое уведомление отправлено в Telegram через @{bot_username}.",
        "sent_at": user.last_notified_at.isoformat(),
    }
