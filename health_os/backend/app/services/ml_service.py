from __future__ import annotations

import ctypes
from ctypes import wintypes
import json
import os
import sys
from typing import Any

import joblib
import numpy as np

from app.config import HEALTH_OS_ROOT

MODEL_ARTIFACT_PATH = HEALTH_OS_ROOT / "ml" / "artifacts" / "nhanes_risk_models.joblib"

MEDICAL_DISCLAIMER_RU = (
    "Оценка рассчитана статистической моделью на выборке CDC NHANES 2017–2018, "
    "не является медицинским диагнозом и не заменяет лабораторную диагностику. "
    "Необходимость сдачи анализов обсудите с врачом."
)

RISK_TOOLTIP_RU = (
    "Процент отражает статистическую вероятность дефицита в популяционной базе CDC NHANES "
    "среди людей с близкими анкетными параметрами. Это ориентир, что может стоить проверить "
    "в лаборатории, а не диагноз и не результат анализа крови."
)

FERRITIN_MALE_NOTE_RU = (
    "Модель ферритина в цикле CDC NHANES 2017–2018 валидирована только для женской выборки (12–49 лет). "
    "Для мужчин статистический расчёт отключён — запасы железа оцениваются по анализу крови."
)

_HUMAN_PROBABILITY_TEXT_RU = {
    "low": (
        "Низкая статистическая вероятность — у людей с похожим профилем дефицит встречается редко; "
        "точный ответ даёт только анализ крови."
    ),
    "moderate": (
        "Умеренная статистическая вероятность — в выборке NHANES при близких параметрах снижение показателя "
        "встречается периодически; при усталости или жалобах стоит проверить анализ в лаборатории."
    ),
    "elevated": (
        "Повышенная статистическая вероятность — среди участников выборки NHANES с похожим профилем дефицит "
        "встречается чаще среднего; имеет смысл обсудить лабораторную проверку с врачом."
    ),
}

_CLEAN_FACTOR_LABELS_RU = {
    "age_years": "Возраст",
    "is_female": "Пол профиля",
    "BMXBMI": "Индекс массы тела (ИМТ)",
    "bmi": "Индекс массы тела (ИМТ)",
    "sleep_hours": "Средняя длительность сна (анкетный признак NHANES)",
    "sleep_irregular_or_short": "Короткий или нерегулярный сон (< 6.5 ч)",
    "stress_score": "Анкетный индекс напряжения (шкала 1–5)",
    "activity_minutes_day": "Физическая активность (мин/день)",
    "sedentary_hours_day": "Сидячая нагрузка (ч/день)",
    "protein_adequacy_score": "Доля белковых продуктов в анкете",
    "high_sugar_habit": "Частое присутствие сладкого в рационе",
    "fiber_plant_score": "Растительная пища и клетчатка в анкете",
    "iron_rich_diet_proxy": "Пищевые источники железа в анкете",
    "vitd_diet_proxy": "Пищевые источники витамина D в анкете",
    "water_glasses_day": "Потребление чистой воды (анкетный признак)",
}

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


def model_expects_bmi() -> bool:
    """Проверяет, входит ли признак ИМТ (BMXBMI / bmi) во входной вектор загруженной модели."""
    bundle = load_ml_bundle()
    fnames = set(bundle.get("feature_names") or [])
    return bool(fnames & {"BMXBMI", "bmi"})


def extract_features_from_history(
    age: int,
    gender: str,
    checkins: list[Any],
    bmi: float | None = None,
    overrides: dict[str, float | None] | None = None,
) -> dict[str, float]:
    """Строит входные признаки NHANES по профилю и чек-инам пользователя (с поддержкой BMXBMI при наличии в модели)."""
    nan = float("nan")
    sleep_vals = [float(c.sleep_hours) for c in checkins if c.sleep_hours is not None and float(c.sleep_hours) > 0]
    stress_vals = [float(c.stress_level) for c in checkins if c.stress_level is not None]
    act_vals = [
        float(c.activity_minutes or 0)
        for c in checkins
        if getattr(c, "activity_level", "") or c.activity_done or (c.activity_minutes or 0) > 0
    ]
    water_vals = [
        float(c.water_glasses)
        for c in checkins
        if c.water_glasses is not None and (int(c.water_glasses) > 0 or getattr(c, "hydration_level", ""))
    ]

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
    avg_act = float(np.mean(act_vals)) if act_vals else nan
    sedentary_h = (8.5 if avg_act < 15.0 else 6.0) if act_vals else nan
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

    bmi_val = float(bmi) if bmi is not None else nan

    features: dict[str, float] = {
        "age_years": float(age or 22),
        "is_female": 1.0 if (gender or "f").lower() == "f" else 0.0,
        "BMXBMI": bmi_val,
        "bmi": bmi_val,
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


def build_lifestyle_context_summary(
    checkins: list[Any],
    bmi: float | None = None,
    bmi_note: str = "",
) -> list[dict[str, str]]:
    """Формирует отдельный честный блок «Контекст образа жизни» по реальным записям дневника и антропометрии (без смешивания с весами ML)."""
    items: list[dict[str, str]] = []

    if bmi is not None:
        detail = f"{bmi} кг/м²" + (f" · {bmi_note}" if bmi_note else "")
        items.append({"label": "Антропометрия (ИМТ)", "value": detail})

    valid_days = [
        c
        for c in checkins
        if (c.sleep_hours is not None and float(c.sleep_hours) > 0)
        or getattr(c, "stress_state", "")
        or c.stress_level is not None
        or (getattr(c, "nutrition_text", "") or "").strip()
        or getattr(c, "hydration_level", "")
        or getattr(c, "activity_level", "")
        or c.activity_done
    ]

    if not valid_days:
        items.append(
            {
                "label": "Дневник «Контекст дня»",
                "value": "За последние 14 дней записей пока нет — заполняйте карточки, чтобы видеть сводку привычек рядом с расчётом NHANES.",
            }
        )
        return items

    sleep_vals = [float(c.sleep_hours) for c in valid_days if c.sleep_hours is not None and float(c.sleep_hours) > 0]
    if sleep_vals:
        avg_s = round(float(np.mean(sleep_vals)), 1)
        short_cnt = sum(1 for v in sleep_vals if v < 6.5)
        s_text = f"в среднем {avg_s:g} ч ({len(sleep_vals)} дн.)"
        if short_cnt > 0:
            s_text += f", менее 6.5 ч — {short_cnt} дн."
        items.append({"label": "Сон за 14 дней", "value": s_text})

    hyd_labels = {"under_1l": "До 1 л", "1_2l": "1–2 л", "2_3l": "2–3 л", "3l_plus": "3+ л"}
    hyd_codes = [getattr(c, "hydration_level", "") for c in valid_days if getattr(c, "hydration_level", "") in hyd_labels]
    nut_texts = [c for c in valid_days if (getattr(c, "nutrition_text", "") or "").strip()]
    if hyd_codes or nut_texts:
        parts: list[str] = []
        if hyd_codes:
            most_common = max(set(hyd_codes), key=hyd_codes.count)
            parts.append(f"жидкость чаще {hyd_labels[most_common].lower()}")
        if nut_texts:
            parts.append(f"записей рациона: {len(nut_texts)}")
        items.append({"label": "Питание и жидкость", "value": " · ".join(parts)})

    act_days = sum(
        1
        for c in valid_days
        if getattr(c, "activity_level", "") in {"short_walk", "active_day", "workout"}
        or (c.activity_minutes or 0) >= 15
    )
    high_stress_days = sum(
        1
        for c in valid_days
        if getattr(c, "stress_state", "") in {"high_stress", "exhaustion"} or (c.stress_level or 0) >= 4
    )
    items.append(
        {
            "label": "Движение и стресс",
            "value": f"активных дней: {act_days} из {len(valid_days)} · высокий стресс: {high_stress_days} дн.",
        }
    )

    return items


def _risk_band(prob: float, opt_threshold: float) -> str:
    if prob >= max(opt_threshold, 0.30):
        return "elevated"
    if prob >= opt_threshold * 0.65:
        return "moderate"
    return "low"


def _format_factor_label(fname: str, val: float, fallback_label: str) -> str:
    if fname == "age_years":
        return f"Возраст ({int(round(val))} лет)"
    if fname == "is_female":
        return "Пол профиля (женский)" if val >= 0.5 else "Пол профиля (мужской)"
    if fname in {"BMXBMI", "bmi"}:
        return f"ИМТ ({val:.1f} кг/м²)"
    return _CLEAN_FACTOR_LABELS_RU.get(fname, fallback_label)


def predict_deficiency_risks(
    feature_map: dict[str, float],
    lifestyle_context: list[dict[str, str]] | None = None,
    user_bmi: float | None = None,
) -> dict[str, Any]:
    bundle = load_ml_bundle()
    fnames: list[str] = bundle["feature_names"]
    flabels: dict[str, str] = bundle["feature_labels_ru"]
    uses_bmi = bool(set(fnames) & {"BMXBMI", "bmi"})

    raw_vals = [feature_map.get(f, float("nan")) for f in fnames]
    observed_mask = [not np.isnan(v) for v in raw_vals]
    x_vec = np.array([raw_vals], dtype=np.float64)

    is_female = feature_map.get("is_female", 1.0) >= 0.5
    gender_code = "f" if is_female else "m"

    results: dict[str, Any] = {}
    active_models: list[str] = []

    for code in ("FERRITIN", "HGB", "VITD"):
        t_meta = bundle["targets"][code]

        # Критичный фильтр по полу: модель ферритина в NHANES 2017–2018 валидирована только на женской выборке
        if code == "FERRITIN" and not is_female:
            results[code] = {
                "marker_code": code,
                "title_ru": t_meta["title_ru"],
                "applicable": False,
                "probability": None,
                "probability_pct": None,
                "risk_level": "not_applicable",
                "probability_human_ru": None,
                "population_baseline_pct": round(float(t_meta["positive_rate"]) * 100.0, 1),
                "threshold_clinical": t_meta["threshold_clinical"],
                "model_roc_auc": t_meta["logreg"]["roc_auc"],
                "top_factors": [],
                "not_applicable_reason_ru": FERRITIN_MALE_NOTE_RU,
                "applicability_warning": FERRITIN_MALE_NOTE_RU,
                "advice_ru": "Уровень ферритина у мужчин оценивается напрямую по лабораторному анализу крови.",
            }
            continue

        active_models.append(code)
        pipe = bundle["pipelines"][code]

        prob = float(pipe.predict_proba(x_vec)[0, 1])
        opt_thresh = float(t_meta["optimal_f1_threshold"])
        band = _risk_band(prob, opt_thresh)

        # Честный аддитивный вклад реальных признаков модели в лог-шансы (Linear SHAP = z * coef)
        # Не показываем выдуманные проценты и не выдаём медианную заглушку незаполненных полей за фактор пользователя
        x_imp = pipe.named_steps["imputer"].transform(x_vec)
        z_vec = pipe.named_steps["scaler"].transform(x_imp)[0]
        coefs = pipe.named_steps["clf"].coef_[0]
        contribs = z_vec * coefs

        observed_indices = [i for i, is_obs in enumerate(observed_mask) if is_obs]
        ranked_idx = sorted(observed_indices, key=lambda idx: abs(float(contribs[idx])), reverse=True)

        top_factors = []
        for idx in ranked_idx[:4]:
            fname = fnames[int(idx)]
            impact = float(contribs[int(idx)])
            if abs(impact) < 1e-4 and len(top_factors) >= 2:
                continue
            val_used = float(x_imp[0, int(idx)])
            top_factors.append(
                {
                    "feature": fname,
                    "label_ru": _format_factor_label(fname, val_used, flabels.get(fname, fname)),
                    "value_used": round(val_used, 2),
                    "log_odds_contribution": round(impact, 4),
                    "direction": "increases_risk" if impact >= 0 else "reduces_risk",
                }
            )

        results[code] = {
            "marker_code": code,
            "title_ru": t_meta["title_ru"],
            "applicable": True,
            "probability": round(prob, 4),
            "probability_pct": round(prob * 100.0, 1),
            "risk_level": band,
            "probability_human_ru": _HUMAN_PROBABILITY_TEXT_RU[band],
            "population_baseline_pct": round(float(t_meta["positive_rate"]) * 100.0, 1),
            "threshold_clinical": t_meta["threshold_clinical"],
            "model_roc_auc": t_meta["logreg"]["roc_auc"],
            "top_factors": top_factors,
            "not_applicable_reason_ru": None,
            "applicability_warning": None,
            "advice_ru": "Точный уровень показателя определяется только лабораторным анализом крови.",
        }

    return {
        "model_version": bundle["version"],
        "gender": gender_code,
        "active_models": active_models,
        "model_uses_bmi": uses_bmi,
        "user_bmi": user_bmi,
        "tooltip_ru": RISK_TOOLTIP_RU,
        "disclaimer": MEDICAL_DISCLAIMER_RU,
        "features_used": {
            f: (None if np.isnan(feature_map.get(f, float("nan"))) else round(float(feature_map[f]), 2))
            for f in fnames
        },
        "lifestyle_context": lifestyle_context or [],
        "risks": results,
    }
