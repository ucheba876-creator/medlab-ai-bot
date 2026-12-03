from datetime import timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import DailyCheckin, User
from app.services.health_logic import local_today
from app.services.ml_service import extract_features_from_history, load_ml_bundle, predict_deficiency_risks

router = APIRouter(prefix="/api/ml", tags=["ml risk model"])


class CustomRiskPredictRequest(BaseModel):
    age_years: float | None = Field(default=None, ge=1, le=100)
    is_female: float | None = Field(default=None, ge=0, le=1)
    sleep_hours: float | None = Field(default=None, ge=2, le=16)
    stress_score: float | None = Field(default=None, ge=1, le=5)
    activity_minutes_day: float | None = Field(default=None, ge=0, le=300)
    water_glasses_day: float | None = Field(default=None, ge=0, le=20)
    high_sugar_habit: float | None = Field(default=None, ge=0, le=1)
    protein_adequacy_score: float | None = Field(default=None, ge=0, le=2)


async def _recent_checkins(db: AsyncSession, user: User) -> list[DailyCheckin]:
    since = (local_today(user.timezone) - timedelta(days=13)).isoformat()
    rows = (
        await db.scalars(
            select(DailyCheckin)
            .where(DailyCheckin.user_id == user.id, DailyCheckin.date >= since)
            .order_by(DailyCheckin.date.desc())
        )
    ).all()
    return list(rows)


@router.get("/risks")
async def get_my_ml_risks(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    checkins = await _recent_checkins(db, user)
    fmap = extract_features_from_history(user.age, user.gender, checkins)
    result = predict_deficiency_risks(fmap)
    result["checkin_days_analyzed"] = len(checkins)
    return result


@router.post("/predict")
async def predict_custom_ml_risks(
    payload: CustomRiskPredictRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkins = await _recent_checkins(db, user)
    overrides = payload.model_dump(exclude_none=True)
    if "sleep_hours" in overrides:
        overrides["sleep_irregular_or_short"] = 1.0 if overrides["sleep_hours"] < 6.5 else 0.0
    fmap = extract_features_from_history(user.age, user.gender, checkins, overrides=overrides)
    return predict_deficiency_risks(fmap)


@router.get("/model-info")
async def get_ml_model_info():
    bundle = load_ml_bundle()
    return {
        "version": bundle["version"],
        "trained_at": bundle["trained_at"],
        "sklearn_version": bundle["sklearn_version"],
        "artifact_size_kb": bundle.get("artifact_size_kb"),
        "targets": {
            code: {
                "title_ru": info["title_ru"],
                "cohort_description": info["cohort_description"],
                "n_total": info["n_total"],
                "positive_rate": info["positive_rate"],
                "logreg_metrics": info["logreg"],
                "hist_gradient_boosting_metrics": info["hist_gradient_boosting"],
                "top_5_features": info["top_features"][:5],
            }
            for code, info in bundle["targets"].items()
        },
    }
