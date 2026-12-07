from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import DoctorOrder, User, XPEvent
from app.services.health_logic import (
    DOCTOR_ORDER_DAILY_LIMIT,
    DOCTOR_ORDER_DONE_XP,
    award_xp_once_per_day,
    local_today,
)

router = APIRouter(prefix="/api/orders", tags=["doctor orders"])


class CreateOrderRequest(BaseModel):
    kind: str = Field(..., pattern="^(restriction|regular)$")
    title: str = Field(..., min_length=2, max_length=255)
    interval_days: int | None = Field(default=None, ge=1, le=90)


def _serialize_order(order: DoctorOrder, now_utc: datetime) -> dict:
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
        "last_done_at": order.last_done_at.isoformat() if order.last_done_at else None,
        "days_since_done": days_since_done,
        "is_due": is_due,
        "active": order.active,
    }


@router.get("")
async def list_orders(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now_utc = datetime.now(timezone.utc)
    rows = (
        await db.scalars(
            select(DoctorOrder)
            .where(DoctorOrder.user_id == user.id, DoctorOrder.active.is_(True))
            .order_by(DoctorOrder.id.asc())
        )
    ).all()
    items = [_serialize_order(o, now_utc) for o in rows]
    return {
        "disclaimer": "Назначения вносятся самим пользователем со слов врача. Приложение не ставит диагнозов и не назначает лечение.",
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
    if payload.kind == "regular" and not payload.interval_days:
        raise HTTPException(status_code=400, detail="Для регулярного назначения укажите interval_days (>= 1).")

    order = DoctorOrder(
        user_id=user.id,
        kind=payload.kind,
        title=payload.title.strip(),
        interval_days=payload.interval_days if payload.kind == "regular" else None,
        active=True,
    )
    db.add(order)
    await db.commit()
    await db.refresh(order)
    return _serialize_order(order, datetime.now(timezone.utc))


@router.post("/{order_id}/done")
async def mark_order_done(
    order_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    order = await db.get(DoctorOrder, order_id)
    if not order or order.user_id != user.id or not order.active:
        raise HTTPException(status_code=404, detail="Назначение не найдено.")
    if order.kind != "regular":
        raise HTTPException(status_code=400, detail="Отметка выполнения доступна только для регулярных действий.")

    now_utc = datetime.now(timezone.utc)
    was_due = bool(_serialize_order(order, now_utc)["is_due"])
    order.last_done_at = now_utc
    today_str = local_today(user.timezone).isoformat()
    orders_done_today = int(
        await db.scalar(
            select(func.count(XPEvent.id)).where(
                XPEvent.user_id == user.id,
                XPEvent.date == today_str,
                XPEvent.type.like("order_%"),
            )
        )
        or 0
    )
    xp_gained = 0
    if was_due and orders_done_today < DOCTOR_ORDER_DAILY_LIMIT:
        xp_gained = await award_xp_once_per_day(
            db, user.id, today_str, f"order_{order.id}", DOCTOR_ORDER_DONE_XP
        )
    await db.commit()
    return {"xp_gained": xp_gained, "order": _serialize_order(order, now_utc)}


@router.delete("/{order_id}")
async def delete_order(
    order_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    order = await db.get(DoctorOrder, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Назначение не найдено.")
    order.active = False
    await db.commit()
    return {"deleted": True, "id": order_id}
