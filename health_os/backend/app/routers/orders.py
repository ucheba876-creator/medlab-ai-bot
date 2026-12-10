from datetime import datetime, timezone
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import DoctorOrder, User, XPEvent
from app.services.clinical_markers import normalize_lang
from app.services.health_logic import local_today

router = APIRouter(prefix="/api/orders", tags=["doctor orders"])

TIME_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

ORDERS_TEXT_I18N: dict[str, dict[str, str]] = {
    "kk": {
        "disclaimer": "Тағайындауларды пайдаланушы дәрігердің сөзімен өзі енгізеді. Қосымша диагноз қоймайды және ем тағайындамайды.",
        "restriction_hint": "Тамақтану мен күн тәртібі бойынша ЖИ-Ассистент ұсыныстарында ескеріледі",
        "reminder_privacy_hint": "Жеке еске салғыш — тағайындаулар тізімі ЖИ-Ассистент промптына жіберілмейді",
        "err_time": "Еске салу уақытын СС:ММ форматында көрсетіңіз (мысалы, 09:00 немесе 20:30).",
        "err_interval": "Еске салғыш үшін жиілікті көрсетіңіз (interval_days >= 1).",
        "err_not_found": "Тағайындау табылмады.",
        "err_title_len": "Атауы кемінде 2 таңбадан тұруы тиіс.",
        "err_done_only_regular": "Орындалды белгісі тек тұрақты еске салғыштар үшін қолжетімді.",
    },
    "ru": {
        "disclaimer": "Назначения вносятся самим пользователем со слов врача. Приложение не ставит диагнозов и не назначает лечение.",
        "restriction_hint": "Учитывается ИИ-Ассистентом в рекомендациях по питанию и режиму",
        "reminder_privacy_hint": "Личная напоминалка — список назначений не передаётся в промпт ИИ-Ассистента",
        "err_time": "Укажите время напоминания в формате ЧЧ:ММ (например, 09:00 или 20:30).",
        "err_interval": "Для напоминания укажите периодичность (interval_days >= 1).",
        "err_not_found": "Назначение не найдено.",
        "err_title_len": "Название должно содержать минимум 2 символа.",
        "err_done_only_regular": "Отметка выполнения доступна только для регулярных напоминаний.",
    },
    "en": {
        "disclaimer": "Entries are added by the user based on their doctor's advice. The app does not diagnose or prescribe treatment.",
        "restriction_hint": "Considered by the AI Assistant in nutrition and routine guidance",
        "reminder_privacy_hint": "Private reminder — your list of orders is never sent to the AI Assistant prompt",
        "err_time": "Enter reminder time in HH:MM format (e.g., 09:00 or 20:30).",
        "err_interval": "Specify a repeat interval for the reminder (interval_days >= 1).",
        "err_not_found": "Order not found.",
        "err_title_len": "Title must be at least 2 characters long.",
        "err_done_only_regular": "Completion tracking is only available for recurring reminders.",
    },
}


def _normalize_remind_time(raw: str | None, lang: str = "kk") -> str:
    cleaned = (raw or "09:00").strip()
    if not TIME_HHMM_RE.match(cleaned):
        lk = normalize_lang(lang)
        raise HTTPException(status_code=422, detail=ORDERS_TEXT_I18N[lk]["err_time"])
    return cleaned


class CreateOrderRequest(BaseModel):
    kind: str = Field(..., pattern="^(restriction|regular)$")
    title: str = Field(..., min_length=2, max_length=255)
    interval_days: int | None = Field(default=None, ge=1, le=90)
    remind_time: str | None = Field(default="09:00", max_length=5)
    remind_telegram: bool = Field(default=True)


class UpdateOrderRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    interval_days: int | None = Field(default=None, ge=1, le=90)
    remind_time: str | None = Field(default=None, max_length=5)
    remind_telegram: bool | None = None


def _interval_label(interval_days: int | None, lang: str = "kk") -> str:
    if not interval_days:
        return ""
    n = int(interval_days)
    lk = normalize_lang(lang)
    if lk == "kk":
        if n == 1:
            return "Күн сайын"
        if n == 2:
            return "Күнара"
        if n == 7:
            return "Аптасына 1 рет"
        return f"Әр {n} күн сайын"
    if lk == "en":
        if n == 1:
            return "Every day"
        if n == 2:
            return "Every 2 days"
        if n == 7:
            return "Once a week"
        return f"Every {n} days"
    if n == 1:
        return "Каждый день"
    if n == 2:
        return "Через день"
    if n == 7:
        return "Раз в неделю"
    return f"Каждые {n} дн."


def _serialize_order(order: DoctorOrder, now_utc: datetime, lang: str = "kk") -> dict:
    is_due = False
    days_since_done = None
    if order.kind == "regular" and order.interval_days:
        if order.last_done_at is None:
            is_due = True
        else:
            last_dt = order.last_done_at
            if last_dt.tzinfo is None:
                last_dt = last_dt.replace(tzinfo=timezone.utc)
            delta_days = (now_utc - last_dt).total_seconds() / 86400.0
            days_since_done = round(delta_days, 1)
            is_due = delta_days >= float(order.interval_days)

    return {
        "id": order.id,
        "kind": order.kind,
        "title": order.title,
        "interval_days": order.interval_days,
        "interval_label": _interval_label(order.interval_days, lang) if order.kind == "regular" else "",
        "remind_time": (order.remind_time or "09:00") if order.kind == "regular" else None,
        "remind_telegram": bool(order.remind_telegram) if order.kind == "regular" else False,
        "last_sent_at": order.last_sent_at.isoformat() if order.last_sent_at else None,
        "last_done_at": order.last_done_at.isoformat() if order.last_done_at else None,
        "days_since_done": days_since_done,
        "is_due": is_due,
        "active": order.active,
    }


@router.get("")
async def list_orders(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now_utc = datetime.now(timezone.utc)
    lk = normalize_lang(user.lang)
    rows = (
        await db.scalars(
            select(DoctorOrder)
            .where(DoctorOrder.user_id == user.id, DoctorOrder.active.is_(True))
            .order_by(DoctorOrder.id.asc())
        )
    ).all()
    items = [_serialize_order(o, now_utc, lk) for o in rows]
    texts = ORDERS_TEXT_I18N[lk]
    return {
        "lang": lk,
        "disclaimer": texts["disclaimer"],
        "restriction_hint": texts["restriction_hint"],
        "reminder_privacy_hint": texts["reminder_privacy_hint"],
        "restrictions": [i for i in items if i["kind"] == "restriction"],
        "regular": [i for i in items if i["kind"] == "regular"],
        "items": items,
    }


@router.post("")
async def create_order(
    payload: CreateOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lk = normalize_lang(user.lang)
    if payload.kind == "regular" and not payload.interval_days:
        raise HTTPException(status_code=400, detail=ORDERS_TEXT_I18N[lk]["err_interval"])

    r_time = _normalize_remind_time(payload.remind_time, lk) if payload.kind == "regular" else "09:00"
    order = DoctorOrder(
        user_id=user.id,
        kind=payload.kind,
        title=payload.title.strip(),
        interval_days=payload.interval_days if payload.kind == "regular" else None,
        remind_time=r_time,
        remind_telegram=bool(payload.remind_telegram) if payload.kind == "regular" else False,
        last_sent_at=None,
        active=True,
    )
    db.add(order)
    await db.commit()
    await db.refresh(order)
    return _serialize_order(order, datetime.now(timezone.utc), lk)


@router.patch("/{order_id}")
async def update_order(
    order_id: int,
    payload: UpdateOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lk = normalize_lang(user.lang)
    order = await db.get(DoctorOrder, order_id)
    if not order or order.user_id != user.id or not order.active:
        raise HTTPException(status_code=404, detail=ORDERS_TEXT_I18N[lk]["err_not_found"])

    if payload.title is not None:
        cleaned = payload.title.strip()
        if len(cleaned) < 2:
            raise HTTPException(status_code=400, detail=ORDERS_TEXT_I18N[lk]["err_title_len"])
        order.title = cleaned

    if order.kind == "regular":
        if payload.interval_days is not None:
            order.interval_days = int(payload.interval_days)
        if payload.remind_time is not None:
            order.remind_time = _normalize_remind_time(payload.remind_time, lk)
        if payload.remind_telegram is not None:
            order.remind_telegram = bool(payload.remind_telegram)

    await db.commit()
    await db.refresh(order)
    return _serialize_order(order, datetime.now(timezone.utc), lk)


@router.post("/{order_id}/done")
async def mark_order_done(
    order_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lk = normalize_lang(user.lang)
    order = await db.get(DoctorOrder, order_id)
    if not order or order.user_id != user.id or not order.active:
        raise HTTPException(status_code=404, detail=ORDERS_TEXT_I18N[lk]["err_not_found"])
    if order.kind != "regular":
        raise HTTPException(status_code=400, detail=ORDERS_TEXT_I18N[lk]["err_done_only_regular"])

    now_utc = datetime.now(timezone.utc)
    order.last_done_at = now_utc
    today_str = local_today(user.timezone).isoformat()
    already_logged = await db.scalar(
        select(XPEvent.id).where(
            XPEvent.user_id == user.id,
            XPEvent.date == today_str,
            XPEvent.type == f"order_{order.id}",
        )
    )
    if not already_logged:
        db.add(XPEvent(user_id=user.id, date=today_str, xp=0, type=f"order_{order.id}"))
    await db.commit()
    return {"done": True, "order": _serialize_order(order, now_utc, lk)}


@router.delete("/{order_id}")
async def delete_order(
    order_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lk = normalize_lang(user.lang)
    order = await db.get(DoctorOrder, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(status_code=404, detail=ORDERS_TEXT_I18N[lk]["err_not_found"])
    order.active = False
    await db.commit()
    return {"deleted": True, "id": order_id}
