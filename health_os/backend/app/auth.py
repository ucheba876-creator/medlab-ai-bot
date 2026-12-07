import base64
import hashlib
import hmac
import json
import time
from typing import Any
from urllib.parse import parse_qsl

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import User

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 14  # 14 дней
INIT_DATA_MAX_AGE_SECONDS = 60 * 60 * 24  # 24 часа


def verify_telegram_init_data(init_data: str, bot_token: str) -> dict:
    """Проверяет подпись Telegram WebApp initData по спецификации HMAC-SHA256."""
    if not bot_token or "REPLACE_WITH" in bot_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="BOT_TOKEN не настроен на сервере для проверки initData.",
        )

    parsed = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = parsed.pop("hash", None)
    if not received_hash:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Отсутствует hash в initData.")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    calculated_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(calculated_hash, received_hash.strip().lower()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверная подпись initData.")

    auth_date = int(parsed.get("auth_date", "0") or "0")
    if auth_date and (time.time() - auth_date > INIT_DATA_MAX_AGE_SECONDS):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Срок действия initData истёк.")

    raw_user = parsed.get("user")
    if not raw_user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="В initData нет поля user.")

    try:
        return json.loads(raw_user)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный JSON user в initData.") from exc


def verify_telegram_login_widget(auth_data: dict[str, Any], bot_token: str) -> dict[str, Any]:
    """
    Проверяет данные официального Telegram Login Widget (браузер / PWA) по спецификации Telegram:
    secret_key = SHA256(bot_token)
    hash = HMAC_SHA256(secret_key, data_check_string)
    """
    if not bot_token or "REPLACE_WITH" in bot_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="BOT_TOKEN не настроен на сервере для проверки Telegram Login.",
        )

    if not isinstance(auth_data, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректные данные авторизации Telegram.")

    received_hash = str(auth_data.get("hash") or "").strip().lower()
    if not received_hash:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Отсутствует подпись hash в Telegram Login.")

    if "id" not in auth_data or auth_data.get("id") in (None, ""):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Отсутствует поле id пользователя Telegram.")

    try:
        tg_id = int(auth_data["id"])
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный Telegram ID.") from exc

    try:
        auth_date = int(auth_data.get("auth_date") or 0)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Некорректный auth_date.") from exc

    if auth_date <= 0:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Отсутствует auth_date в Telegram Login.")

    check_pairs = []
    for key in sorted(auth_data.keys()):
        if key == "hash":
            continue
        val = auth_data[key]
        if val is None or val == "":
            continue
        check_pairs.append(f"{key}={val}")

    data_check_string = "\n".join(check_pairs)
    secret_key = hashlib.sha256(bot_token.encode("utf-8")).digest()
    calculated_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(calculated_hash, received_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверная подпись Telegram Login.")

    now_ts = time.time()
    if (now_ts - auth_date > INIT_DATA_MAX_AGE_SECONDS) or (auth_date - now_ts > 300):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Срок действия подписи Telegram Login истёк.")

    first_name = str(auth_data.get("first_name") or "").strip()
    last_name = str(auth_data.get("last_name") or "").strip()
    full_first = f"{first_name} {last_name}".strip() if (first_name and last_name) else (first_name or "Пользователь")

    return {
        "id": tg_id,
        "first_name": full_first[:128],
        "username": str(auth_data.get("username") or "").strip()[:128],
        "photo_url": str(auth_data.get("photo_url") or "").strip(),
    }


def create_session_token(user_id: int, is_demo: bool = False) -> str:
    payload = {
        "uid": user_id,
        "demo": is_demo,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii")
    sig = hmac.new(settings.app_secret_key.encode("utf-8"), raw.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{raw}.{sig}"


def decode_session_token(token: str) -> dict:
    try:
        raw, sig = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверный формат токена.") from exc

    expected_sig = hmac.new(settings.app_secret_key.encode("utf-8"), raw.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_sig, sig):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Неверная подпись токена.")

    try:
        payload = json.loads(base64.urlsafe_b64decode(raw.encode("ascii")).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Повреждённый токен.") from exc

    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Сессия истекла.")
    return payload


async def get_current_user(
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Требуется авторизация.")

    token = authorization.split(" ", 1)[1].strip()
    payload = decode_session_token(token)
    user = await db.get(User, int(payload["uid"]))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Пользователь не найден.")
    return user
