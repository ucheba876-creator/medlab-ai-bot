import json
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import CoachMessage, User
from app.services.clinical_markers import normalize_lang
from app.services.coach_service import (
    build_user_coach_context,
    generate_coach_reply,
    get_coach_disclaimer,
    get_quick_starters,
)

router = APIRouter(prefix="/api/coach", tags=["ai assistant"])

_LEGACY_MODEL_RE = re.compile(
    r"\b(?:gemini(?:\s+flash)?|claude(?:\s+haiku)?|haiku(?:\s*5[.-]5)?|chatgpt|gpt-?\d*|openai|anthropic)\b",
    re.IGNORECASE,
)


class CoachMessageRequest(BaseModel):
    message: str | None = Field(default=None, max_length=1000)
    craving_code: str | None = Field(default=None, max_length=32)


def _normalize_stored_payload(payload: dict | None) -> dict | None:
    if not isinstance(payload, dict):
        return None
    cleaned = dict(payload)
    # Полностью убираем внутренние названия моделей из ответов API (включая старую историю БД)
    cleaned.pop("provider", None)

    for field in ("understood", "why_context", "follow_up", "disclaimer"):
        if isinstance(cleaned.get(field), str):
            cleaned[field] = _LEGACY_MODEL_RE.sub("MedLab", cleaned[field])

    # Совместимость со старыми записями истории и полное вырезание сломанного шаблона quick_recipe
    raw_opts = cleaned.get("options")
    if not isinstance(raw_opts, list):
        raw_opts = cleaned.get("suggestions") if isinstance(cleaned.get("suggestions"), list) else []

    normalized_opts = []
    for idx, item in enumerate(raw_opts):
        if not isinstance(item, dict) or not item.get("title"):
            continue
        normalized_opts.append(
            {
                "id": item.get("id") or f"opt-{idx + 1}",
                "title": _LEGACY_MODEL_RE.sub("MedLab", str(item.get("title") or "")),
                "description": _LEGACY_MODEL_RE.sub(
                    "MedLab", str(item.get("description") or item.get("detail") or "")
                ),
                "category": item.get("category", "wellbeing"),
            }
        )
    cleaned["options"] = normalized_opts

    if not cleaned.get("is_emergency") and isinstance(cleaned.get("disclaimer"), str):
        # Убираем спам-футеры в конце сообщений (постоянная подпись вынесена под поле ввода)
        cleaned["disclaimer"] = ""

    return cleaned


def _serialize_msg(row: CoachMessage) -> dict:
    payload = None
    if row.role == "assistant" and row.payload_json:
        try:
            payload = _normalize_stored_payload(json.loads(row.payload_json))
        except Exception:
            payload = None
    content_out = _LEGACY_MODEL_RE.sub("MedLab", row.content or "")
    return {
        "id": row.id,
        "role": row.role,
        "craving_code": row.craving_code,
        "content": content_out,
        "structured": payload,
        "action_done": row.action_done,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


@router.get("/history")
async def get_coach_history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ctx = await build_user_coach_context(db, user)
    rows = list(
        (
            await db.scalars(
                select(CoachMessage)
                .where(CoachMessage.user_id == user.id)
                .order_by(CoachMessage.id.desc())
                .limit(30)
            )
        ).all()
    )
    rows.reverse()
    lk = normalize_lang(user.lang)
    return {
        "lang": lk,
        "quick_starters": get_quick_starters(lk),
        "context_badges": ctx.get("context_badges", []),
        "disclaimer": get_coach_disclaimer(lk),
        "messages": [_serialize_msg(r) for r in rows],
    }


@router.post("/message")
async def send_coach_message(
    payload: CoachMessageRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    raw_msg = (payload.message or "").strip()
    if not raw_msg:
        lk = normalize_lang(user.lang)
        msg = {
            "kk": "ЖИ-Ассистентке сұрағыңызды жазыңыз.",
            "ru": "Введите ваш вопрос для ИИ-Ассистента.",
            "en": "Enter your question for the AI Assistant.",
        }[lk]
        raise HTTPException(status_code=400, detail=msg)

    # Генерируем ответ ИИ-Ассистента MedLab ДО вставки новой реплики в историю
    structured = await generate_coach_reply(db, user, raw_msg)

    user_row = CoachMessage(
        user_id=user.id,
        role="user",
        craving_code=None,
        content=raw_msg,
        payload_json="{}",
    )
    db.add(user_row)
    await db.flush()

    summary_lines = [structured.get("understood", ""), structured.get("why_context", "")]
    for opt in structured.get("options", []):
        summary_lines.append(f"• {opt['title']}: {opt['description']}")
    if structured.get("follow_up"):
        summary_lines.append(structured["follow_up"])
    assistant_text = "\n".join(x for x in summary_lines if x)

    assistant_row = CoachMessage(
        user_id=user.id,
        role="assistant",
        craving_code=None,
        content=assistant_text,
        payload_json=json.dumps(structured, ensure_ascii=False),
    )
    db.add(assistant_row)
    await db.commit()
    await db.refresh(user_row)
    await db.refresh(assistant_row)

    return {
        "user_message": _serialize_msg(user_row),
        "assistant_message": _serialize_msg(assistant_row),
        "options": structured.get("options", []),
    }


@router.delete("/history")
async def clear_coach_history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(delete(CoachMessage).where(CoachMessage.user_id == user.id))
    await db.commit()
    return {"cleared": True}
