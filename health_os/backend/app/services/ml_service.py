from __future__ import annotations

import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import sys
from typing import Any

import joblib
import numpy as np

from app.config import HEALTH_OS_ROOT

MODEL_ARTIFACT_PATH = HEALTH_OS_ROOT / "ml" / "artifacts" / "nhanes_risk_models.joblib"

MEDICAL_DISCLAIMER_RU = (
    "Результат рассчитан статистической ML-моделью (CDC NHANES 2017–2018) по анкетным привычкам, "
    "не является медицинским диагнозом и не заменяет лабораторную диагностику. "
    "Обсудите самочувствие и необходимость сдачи анализов с врачом."
)

_MODEL_BUNDLE: dict[str, Any] | None = None


def get_process_rss_mb() -> float:
    """Возвращает фактический RSS текущего процесса в МБ (Linux / Render и Windows) без psutil."""
    if sys.platform.startswith("linux"):
        try:
            with open("/proc/self/status", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        kb = float(line.split()[1])
                        return round(kb / 1024.0, 2)
        except Exception:
            pass
        try:
            import resource

            return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)
        except Exception:
            return 0.0

    if os.name == "nt":
        try:

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            pmc = PROCESS_MEMORY_COUNTERS()
            pmc.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
            kernel32 = ctypes.windll.kernel32
            kernel32.GetCurrentProcess.restype = wintypes.HANDLE
            handle = kernel32.GetCurrentProcess()
            get_mem = getattr(kernel32, "K32GetProcessMemoryInfo", None) or ctypes.windll.psapi.GetProcessMemoryInfo
            get_mem.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), wintypes.DWORD]
            get_mem.restype = wintypes.BOOL
            if get_mem(handle, ctypes.byref(pmc), pmc.cb):
                return round(pmc.WorkingSetSize / (1024.0 * 1024.0), 2)
        except Exception:
            return 0.0
    return 0.0


def load_ml_bundle() -> dict[str, Any]:
    global _MODEL_BUNDLE
    if _MODEL_BUNDLE is None:
        if not MODEL_ARTIFACT_PATH.exists():
            raise FileNotFoundError(f"Файл ML-модели не найден: {MODEL_ARTIFACT_PATH}")
        _MODEL_BUNDLE = joblib.load(MODEL_ARTIFACT_PATH)
    return _MODEL_BUNDLE


def is_ml_loaded() -> bool:
    return _MODEL_BUNDLE is not None


def extract_features_from_history(
    age: int,
    gender: str,
    checkins: list[Any],
    overrides: dict[str, float | None] | None = None,
) -> dict[str, float]:
    """Строит словарь из 13 признаков NHANES по профилю и чек-инам пользователя."""
    nan = float("nan")
    sleep_vals = [float(c.sleep_hours) for c in checkins if c.sleep_hours is not None]
    stress_vals = [float(c.stress_level) for c in checkins if c.stress_level is not None]
    act_vals = [float(c.activity_minutes or 0) for c in checkins]
    water_vals = [float(c.water_glasses) for c in checkins if c.water_glasses is not None]

    tag_days: list[set[str]] = []
    for c in checkins:
        if c.meals_tags_json:
            try:
                parsed = json.loads(c.meals_tags_json)
                if isinstance(parsed, list) and parsed:
                    tag_days.append({str(t).lower() for t in parsed})
            except Exception:
                pass

    avg_sleep = float(np.mean(sleep_vals)) if sleep_vals else nan
    if sleep_vals:
        sleep_span = max(sleep_vals) - min(sleep_vals) if len(sleep_vals) >= 2 else 0.0
        irreg_sleep = 1.0 if (avg_sleep < 6.5 or sleep_span >= 2.0) else 0.0
    else:
        irreg_sleep = nan

    avg_stress = float(np.mean(stress_vals)) if stress_vals else nan
    avg_act = float(np.mean(act_vals)) if checkins else nan
    sedentary_h = (8.5 if avg_act < 15.0 else 6.0) if checkins else nan
    avg_water = float(np.mean(water_vals)) if water_vals else nan

    if tag_days:
        n_d = float(len(tag_days))
        good_protein_ratio = sum(1 for s in tag_days if s & {"protein", "homemade", "meat", "fish"}) / n_d
        sweet_ratio = sum(1 for s in tag_days if s & {"sweet", "soda"}) / n_d
        plant_ratio = sum(1 for s in tag_days if s & {"vegetables", "fruit", "homemade"}) / n_d
        fastfood_ratio = sum(1 for s in tag_days if "fastfood" in s) / n_d

        prot_score = 2.0 if good_protein_ratio >= 0.65 else (1.0 if good_protein_ratio >= 0.30 else 0.0)
        high_sugar = 1.0 if sweet_ratio >= 0.35 else 0.0
        fiber_score = 2.0 if plant_ratio >= 0.65 else (1.0 if plant_ratio >= 0.30 else 0.0)
        iron_proxy = (
            2.0
            if (good_protein_ratio >= 0.65 and fastfood_ratio < 0.3)
            else (1.0 if good_protein_ratio >= 0.30 else 0.0)
        )
        vitd_proxy = 1.0 if good_protein_ratio >= 0.50 else 0.0
    else:
        prot_score = nan
        high_sugar = nan
        fiber_score = nan
        iron_proxy = nan
        vitd_proxy = nan

    features = {
        "age_years": float(age or 20),
        "is_female": 1.0 if (gender or "f").lower() == "f" else 0.0,
        "sleep_hours": avg_sleep,
        "sleep_irregular_or_short": irreg_sleep,
        "stress_score": avg_stress,
        "activity_minutes_day": avg_act,
        "sedentary_hours_day": sedentary_h,
        "protein_adequacy_score": prot_score,
        "high_sugar_habit": high_sugar,
        "fiber_plant_score": fiber_score,
        "iron_rich_diet_proxy": iron_proxy,
        "vitd_diet_proxy": vitd_proxy,
        "water_glasses_day": avg_water,
    }

    if overrides:
        for k, v in overrides.items():
            if k in features and v is not None:
                features[k] = float(v)

    return features


def _risk_band(prob: float, opt_threshold: float) -> str:
    if prob >= max(opt_threshold, 0.30):
        return "elevated"
    if prob >= opt_threshold * 0.65:
        return "moderate"
    return "low"


def predict_deficiency_risks(feature_map: dict[str, float]) -> dict[str, Any]:
    bundle = load_ml_bundle()
    fnames: list[str] = bundle["feature_names"]
    flabels: dict[str, str] = bundle["feature_labels_ru"]

    x_vec = np.array([[feature_map.get(f, float("nan")) for f in fnames]], dtype=np.float64)

    is_adult_male = feature_map.get("is_female", 1.0) < 0.5 and feature_map.get("age_years", 20.0) > 5.0

    results = {}
    for code in ("FERRITIN", "HGB", "VITD"):
        pipe = bundle["pipelines"][code]
        t_meta = bundle["targets"][code]

        prob = float(pipe.predict_proba(x_vec)[0, 1])
        opt_thresh = float(t_meta["optimal_f1_threshold"])

        # Точный аддитивный вклад признаков в лог-шансы (Linear SHAP относительно медианы популяции)
        x_imp = pipe.named_steps["imputer"].transform(x_vec)
        z_vec = pipe.named_steps["scaler"].transform(x_imp)[0]
        coefs = pipe.named_steps["clf"].coef_[0]
        contribs = z_vec * coefs

        ranked_idx = np.argsort(np.abs(contribs))[::-1]
        top_factors = []
        for idx in ranked_idx[:3]:
            fname = fnames[int(idx)]
            impact = float(contribs[int(idx)])
            top_factors.append(
                {
                    "feature": fname,
                    "label_ru": flabels.get(fname, fname),
                    "value_used": round(float(x_imp[0, int(idx)]), 2),
                    "log_odds_contribution": round(impact, 4),
                    "direction": "increases_risk" if impact >= 0 else "reduces_risk",
                }
            )

        applicability_warning = None
        if code == "FERRITIN" and is_adult_male:
            applicability_warning = (
                "Внимание: в цикле CDC NHANES 2017–2018 модель ферритина обучалась на женщинах 12–49 лет "
                "и детях 1–5 лет; для взрослых мужчин оценка экстраполяционна."
            )

        results[code] = {
            "marker_code": code,
            "title_ru": t_meta["title_ru"],
            "probability": round(prob, 4),
            "probability_pct": round(prob * 100.0, 1),
            "risk_level": _risk_band(prob, opt_thresh),
            "population_baseline_pct": round(float(t_meta["positive_rate"]) * 100.0, 1),
            "threshold_clinical": t_meta["threshold_clinical"],
            "model_roc_auc": t_meta["logreg"]["roc_auc"],
            "top_factors": top_factors,
            "applicability_warning": applicability_warning,
            "advice_ru": "Обсудите результат и необходимость лабораторной проверки с врачом.",
        }

    return {
        "model_version": bundle["version"],
        "disclaimer": MEDICAL_DISCLAIMER_RU,
        "features_used": {
            k: (None if np.isnan(v) else round(float(v), 2))
            for k, v in feature_map.items()
        },
        "risks": results,
    }
