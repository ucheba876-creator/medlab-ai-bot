"""Эндпоинты «Общая картина / Итоги периода» (Спринт 4, Волна 3)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import User
from app.services.period_summary_service import build_period_summary

router = APIRouter(prefix="/api/summary", tags=["period summary"])


@router.get("/period")
async def get_period_summary(
    days: str = Query(default="30", description="7 | 30 | 90 | 180 | 365 | all"),
    lang: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await build_period_summary(db, user, days_param=days, lang_override=lang)
