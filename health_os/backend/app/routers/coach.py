import json
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import CoachMessage, User, XPEvent
from app.services.coach_service import (
    COACH_DISCLAIMER_RU,
    CRAVING_BUTTONS,
    CRAVING_BY_CODE,
    build_user_coach_context,
    generate_coach_reply,
)
from app.services.health_logic import (
    COACH_DONE_DAILY_LIMIT,
    COACH_DONE_XP,
    local_today,
)

router = APIRouter(prefix="/api/coach", tags=["ai coach"])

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

    # Совместимость со старыми записями истории, где были только suggestions
    if "options" not in cleaned or not isinstance(cleaned.get("options"), list):
        legacy_sugg = cleaned.get("suggestions")
        if isinstance(legacy_sugg, list):
            cleaned["options"] = [
                {
                    "id": f"opt-{idx + 1}",
                    "title": s.get("title", ""),
                    "description": s.get("description") or s.get("detail") or "",
                    "category": s.get("category", "nutrition"),
                    "quick_recipe": s.get("quick_recipe"),
                    "steps": s.get("steps") or [],
                }
                for idx, s in enumerate(legacy_sugg)
                if isinstance(s, dict) and s.get("title")
            ]
        else:
            cleaned["options"] = []

    if not cleaned.get("is_emergency") and isinstance(cleaned.get("disclaimer"), str):
        if "Обсудите питание, самочувствие и результаты анализов с врачом" in cleaned["disclaimer"]:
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


async def _coach_xp_used_today(db: AsyncSession, user_id: int, today_str: str) -> int:
    cnt = await db.scalar(
        select(func.count(XPEvent.id)).where(
            XPEvent.user_id == user_id,
            XPEvent.date == today_str,
            XPEvent.type == "coach_done",
        )
    )
    return int(cnt or 0)


@router.get("/history")
async def get_coach_history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ctx = await build_user_coach_context(db, user)
    today_str = local_today(user.timezone).isoformat()
    used_today = await _coach_xp_used_today(db, user.id, today_str)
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
    return {
        "craving_buttons": CRAVING_BUTTONS,
        "context_badges": ctx.get("context_badges", []),
        "disclaimer": COACH_DISCLAIMER_RU,
        "coach_xp_award": COACH_DONE_XP,
        "coach_daily_limit": COACH_DONE_DAILY_LIMIT,
        "coach_xp_used_today": used_today,
        "coach_xp_remaining_today": max(0, COACH_DONE_DAILY_LIMIT - used_today),
        "messages": [_serialize_msg(r) for r in rows],
    }


@router.post("/message")
async def send_coach_message(
    payload: CoachMessageRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    craving_code = (payload.craving_code or "").strip() or None
    if craving_code and craving_code not in CRAVING_BY_CODE:
        raise HTTPException(status_code=400, detail="Неизвестный код кнопки быстрой тяги.")

    raw_msg = (payload.message or "").strip()
    if craving_code and not raw_msg:
        btn = CRAVING_BY_CODE[craving_code]
        display_user_text = f"{btn.get('emoji', '')} {btn['label']}".strip()
        llm_query_text = btn["prompt"]
    elif raw_msg:
        display_user_text = raw_msg
        llm_query_text = raw_msg
    else:
        raise HTTPException(status_code=400, detail="Введите сообщение или выберите кнопку быстрой тяги.")

    # Генерируем ответ единой системы MedLab ДО вставки новой реплики в историю
    structured = await generate_coach_reply(db, user, llm_query_text, craving_code=craving_code)

    user_row = CoachMessage(
        user_id=user.id,
        role="user",
        craving_code=craving_code,
        content=display_user_text,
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
        craving_code=craving_code,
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


@router.post("/messages/{message_id}/done")
async def mark_coach_action_done(
    message_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(CoachMessage, message_id)
    if not row or row.user_id != user.id or row.role != "assistant":
        raise HTTPException(status_code=404, detail="Ответ коуча не найден.")

    today_str = local_today(user.timezone).isoformat()
    done_today = await _coach_xp_used_today(db, user.id, today_str)

    if row.action_done:
        return {
            "action_done": True,
            "xp_gained": 0,
            "daily_limit_reached": done_today >= COACH_DONE_DAILY_LIMIT,
            "coach_xp_used_today": done_today,
            "coach_xp_remaining_today": max(0, COACH_DONE_DAILY_LIMIT - done_today),
            "message": _serialize_msg(row),
        }

    # Проверяем, что сообщение содержит реальные практические шаги (не оффтоп и не экстренный блок)
    eligible_for_xp = True
    try:
        parsed_payload = json.loads(row.payload_json or "{}")
        if isinstance(parsed_payload, dict):
            if parsed_payload.get("is_off_topic") or parsed_payload.get("is_emergency"):
                eligible_for_xp = False
            elif not (parsed_payload.get("options") or parsed_payload.get("suggestions")):
                eligible_for_xp = False
    except Exception:
        eligible_for_xp = True

    row.action_done = True

    xp_gained = 0
    if eligible_for_xp and done_today < COACH_DONE_DAILY_LIMIT:
        xp_gained = COACH_DONE_XP
        db.add(XPEvent(user_id=user.id, date=today_str, xp=COACH_DONE_XP, type="coach_done"))

    await db.commit()
    await db.refresh(row)
    used_after = done_today + (1 if xp_gained > 0 else 0)
    return {
        "action_done": True,
        "xp_gained": xp_gained,
        "daily_limit_reached": used_after >= COACH_DONE_DAILY_LIMIT,
        "coach_xp_used_today": used_after,
        "coach_xp_remaining_today": max(0, COACH_DONE_DAILY_LIMIT - used_after),
        "message": _serialize_msg(row),
    }


@router.delete("/history")
async def clear_coach_history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(delete(CoachMessage).where(CoachMessage.user_id == user.id))
    await db.commit()
    return {"cleared": True}
