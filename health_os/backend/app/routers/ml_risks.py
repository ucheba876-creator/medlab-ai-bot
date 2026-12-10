from datetime import timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import DailyCheckin, User
from app.services.health_logic import compute_bmi, compute_bmi_note, has_any_checkin_sphere, local_today
from app.services.ml_service import (
    build_lifestyle_context_summary,
    extract_features_from_history,
    load_ml_bundle,
    model_expects_bmi,
    predict_deficiency_risks,
)

router = APIRouter(prefix="/api/ml", tags=["ml risk model"])


class CustomRiskPredictRequest(BaseModel):
    age_years: float | None = Field(default=None, ge=1, le=100)
    is_female: float | None = Field(default=None, ge=0, le=1)
    bmi: float | None = Field(default=None, ge=12, le=70)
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
    return [r for r in rows if has_any_checkin_sphere(r)]


@router.get("/risks")
async def get_my_ml_risks(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    checkins = await _recent_checkins(db, user)
    user_bmi = compute_bmi(getattr(user, "height_cm", None), getattr(user, "weight_kg", None))
    bmi_note = compute_bmi_note(user_bmi, user.lang)
    fmap = extract_features_from_history(user.age, user.gender, checkins, bmi=user_bmi)
    lifestyle_ctx = build_lifestyle_context_summary(checkins, bmi=user_bmi, bmi_note=bmi_note, lang=user.lang)
    result = predict_deficiency_risks(fmap, lifestyle_context=lifestyle_ctx, user_bmi=user_bmi, lang=user.lang)
    result["checkin_days_analyzed"] = len(checkins)
    return result


@router.post("/predict")
async def predict_custom_ml_risks(
    payload: CustomRiskPredictRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    checkins = await _recent_checkins(db, user)
    user_bmi = payload.bmi if payload.bmi is not None else compute_bmi(getattr(user, "height_cm", None), getattr(user, "weight_kg", None))
    overrides = payload.model_dump(exclude_none=True)
    if "bmi" in overrides:
        overrides["BMXBMI"] = overrides["bmi"]
    if "sleep_hours" in overrides:
        overrides["sleep_irregular_or_short"] = 1.0 if overrides["sleep_hours"] < 6.5 else 0.0
    fmap = extract_features_from_history(user.age, user.gender, checkins, bmi=user_bmi, overrides=overrides)
    lifestyle_ctx = build_lifestyle_context_summary(
        checkins,
        bmi=user_bmi,
        bmi_note=compute_bmi_note(user_bmi, user.lang),
        lang=user.lang,
    )
    return predict_deficiency_risks(fmap, lifestyle_context=lifestyle_ctx, user_bmi=user_bmi, lang=user.lang)


@router.get("/model-info")
async def get_ml_model_info():
    bundle = load_ml_bundle()
    return {
        "version": bundle["version"],
        "trained_at": bundle["trained_at"],
        "sklearn_version": bundle["sklearn_version"],
        "artifact_size_kb": bundle.get("artifact_size_kb"),
        "feature_names": bundle["feature_names"],
        "model_uses_bmi": model_expects_bmi(),
        "targets": {
            code: {
                "title_ru": info["title_ru"],
                "cohort_description": info["cohort_description"],
                "female_only_validated": code == "FERRITIN",
                "n_total": info["n_total"],
                "positive_rate": info["positive_rate"],
                "logreg_metrics": info["logreg"],
                "hist_gradient_boosting_metrics": info["hist_gradient_boosting"],
                "top_5_features": info["top_features"][:5],
            }
            for code, info in bundle["targets"].items()
        },
    }
