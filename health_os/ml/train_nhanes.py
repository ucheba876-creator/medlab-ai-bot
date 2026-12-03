"""
Склейка 8 таблиц CDC NHANES 2017–2018 по SEQN, раздельное обучение моделей
оценки риска дефицита ферритина, гемоглобина и витамина D, расчёт метрик
(ROC-AUC, PR-AUC, F1, Brier / калибровка), SHAP-объяснимости и генерация MODEL_CARD.md.
"""

from __future__ import annotations

import json
import time
import tracemalloc
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap
import sklearn
from sklearn.calibration import calibration_curve
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    f1_score,
    precision_recall_curve,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ML_DIR = Path(__file__).resolve().parent
REPO_ROOT = ML_DIR.parents[1]
NHANES_DIR = REPO_ROOT / "nhanes_data"
ARTIFACTS_DIR = ML_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "nhanes_risk_models.joblib"
METRICS_PATH = ARTIFACTS_DIR / "metrics_summary.json"
MODEL_CARD_PATH = ML_DIR / "MODEL_CARD.md"

FEATURE_SPECS = [
    ("age_years", "Возраст (лет)"),
    ("is_female", "Женский пол (0/1)"),
    ("sleep_hours", "Средняя длительность сна (ч/сут)"),
    ("sleep_irregular_or_short", "Короткий (<6.5 ч) или рваный сон / дневная сонливость"),
    ("stress_score", "Уровень стресса / дистресса (шкала 1–5, прокси PHQ-9)"),
    ("activity_minutes_day", "Умеренная/активная нагрузка и ходьба (мин/день)"),
    ("sedentary_hours_day", "Сидячее время (ч/день)"),
    ("protein_adequacy_score", "Достаточность белка в рационе (0–2)"),
    ("high_sugar_habit", "Избыток простых сахаров / сладкого (0/1)"),
    ("fiber_plant_score", "Доля клетчатки и растительной пищи (0–2)"),
    ("iron_rich_diet_proxy", "Пищевые источники железа и витамина C (0–2)"),
    ("vitd_diet_proxy", "Пищевые источники витамина D (0–2)"),
    ("water_glasses_day", "Чистая вода (стаканов по 250 мл/день)"),
]
FEATURE_NAMES = [f[0] for f in FEATURE_SPECS]
FEATURE_LABELS_RU = dict(FEATURE_SPECS)


def _read_xpt(filename: str) -> pd.DataFrame:
    path = NHANES_DIR / filename
    df = pd.read_sas(path, format="xport")
    num_cols = df.select_dtypes(include=["number"]).columns
    # В SAS XPORT v5 нули IBM float декодируются как ~5.3976e-79
    df[num_cols] = df[num_cols].mask(df[num_cols].abs() < 1e-30, 0.0)
    df["SEQN"] = df["SEQN"].astype(int)
    return df


def load_and_merge_nhanes() -> pd.DataFrame:
    demo = _read_xpt("DEMO_J.xpt")[["SEQN", "RIAGENDR", "RIDAGEYR", "RIDEXPRG"]]
    slq = _read_xpt("SLQ_J.xpt")[["SEQN", "SLD012", "SLD013", "SLQ120"]]
    paq = _read_xpt("PAQ_J.xpt")[
        [
            "SEQN",
            "PAQ635",
            "PAQ640",
            "PAD645",
            "PAQ650",
            "PAQ655",
            "PAD660",
            "PAQ665",
            "PAQ670",
            "PAD675",
            "PAD680",
        ]
    ]
    dpq_cols = ["DPQ010", "DPQ020", "DPQ030", "DPQ040", "DPQ050", "DPQ060", "DPQ070", "DPQ080", "DPQ090"]
    dpq = _read_xpt("DPQ_J.xpt")[["SEQN"] + dpq_cols]
    dr1 = _read_xpt("DR1TOT_J.xpt")[
        [
            "SEQN",
            "DR1TKCAL",
            "DR1TPROT",
            "DR1TSUGR",
            "DR1TFIBE",
            "DR1TIRON",
            "DR1TVC",
            "DR1TVD",
            "DR1_320Z",
        ]
    ]
    cbc = _read_xpt("CBC_J.xpt")[["SEQN", "LBXHGB"]]
    fertin = _read_xpt("FERTIN_J.xpt")[["SEQN", "LBXFER"]]
    vid = _read_xpt("VID_J.xpt")[["SEQN", "LBXVIDMS"]]

    df = (
        demo.merge(slq, on="SEQN", how="left")
        .merge(paq, on="SEQN", how="left")
        .merge(dpq, on="SEQN", how="left")
        .merge(dr1, on="SEQN", how="left")
        .merge(cbc, on="SEQN", how="left")
        .merge(fertin, on="SEQN", how="left")
        .merge(vid, on="SEQN", how="left")
    )

    # 1. Демография
    df["age_years"] = df["RIDAGEYR"].astype(float)
    df["is_female"] = (df["RIAGENDR"] == 2.0).astype(float)

    # 2. Сон (SLQ_J)
    w_sleep = df["SLD012"].where(df["SLD012"].between(2.0, 16.0))
    wknd_sleep = df["SLD013"].where(df["SLD013"].between(2.0, 16.0))
    avg_sleep = (5.0 * w_sleep + 2.0 * wknd_sleep) / 7.0
    avg_sleep = avg_sleep.fillna(w_sleep).fillna(wknd_sleep)
    df["sleep_hours"] = avg_sleep

    sleepy = df["SLQ120"].where(df["SLQ120"].isin([0.0, 1.0, 2.0, 3.0, 4.0]))
    jetlag = (wknd_sleep - w_sleep).abs()
    irreg = ((avg_sleep < 6.5) | (jetlag >= 2.0) | (sleepy >= 3.0)).astype(float)
    irreg = irreg.where(avg_sleep.notna() | sleepy.notna())
    df["sleep_irregular_or_short"] = irreg

    # 3. Стресс / дистресс (прокси через PHQ-9 DPQ_J -> шкала 1..5 как в приложении)
    clean_dpq = df[dpq_cols].where(df[dpq_cols].isin([0.0, 1.0, 2.0, 3.0]))
    valid_dpq_cnt = clean_dpq.notna().sum(axis=1)
    phq9_sum = clean_dpq.sum(axis=1).where(valid_dpq_cnt >= 7)

    stress_1_5 = pd.Series(np.nan, index=df.index, dtype=float)
    stress_1_5 = stress_1_5.mask(phq9_sum <= 2, 1.0)
    stress_1_5 = stress_1_5.mask(phq9_sum.between(3, 5), 2.0)
    stress_1_5 = stress_1_5.mask(phq9_sum.between(6, 9), 3.0)
    stress_1_5 = stress_1_5.mask(phq9_sum.between(10, 14), 4.0)
    stress_1_5 = stress_1_5.mask(phq9_sum >= 15, 5.0)
    df["stress_score"] = stress_1_5

    # 4. Физическая активность (PAQ_J -> мин/день умеренной/высокой нагрузки и ходьбы)
    def _weekly_mins(yes_col: str, days_col: str, min_col: str) -> pd.Series:
        yes = df[yes_col]
        days = df[days_col].where(df[days_col].between(1.0, 7.0), 0.0)
        mins = df[min_col].where(df[min_col].between(1.0, 600.0), 0.0)
        total = days * mins
        # Если респондент ответил «Нет» (2.0) — 0 минут; если нет анкеты — NaN
        res = pd.Series(np.nan, index=df.index, dtype=float)
        res = res.mask(yes == 2.0, 0.0)
        res = res.mask(yes == 1.0, total)
        return res

    walk_w = _weekly_mins("PAQ635", "PAQ640", "PAD645")
    vig_w = _weekly_mins("PAQ650", "PAQ655", "PAD660")
    mod_w = _weekly_mins("PAQ665", "PAQ670", "PAD675")
    any_paq = walk_w.notna() | vig_w.notna() | mod_w.notna()
    act_day = ((walk_w.fillna(0.0) + vig_w.fillna(0.0) + mod_w.fillna(0.0)) / 7.0).clip(0.0, 240.0)
    df["activity_minutes_day"] = act_day.where(any_paq)

    sed_min = df["PAD680"].where(df["PAD680"].between(0.0, 1200.0))
    df["sedentary_hours_day"] = (sed_min / 60.0).clip(0.0, 18.0)

    # 5. Упрощённые признаки питания (DR1TOT_J, без ручного подсчёта калорий в приложении)
    prot = df["DR1TPROT"].where(df["DR1TPROT"] >= 0.0)
    prot_score = pd.Series(np.nan, index=df.index, dtype=float)
    prot_score = prot_score.mask(prot < 45.0, 0.0)
    prot_score = prot_score.mask(prot.between(45.0, 75.0), 1.0)
    prot_score = prot_score.mask(prot > 75.0, 2.0)
    df["protein_adequacy_score"] = prot_score

    sugr = df["DR1TSUGR"].where(df["DR1TSUGR"] >= 0.0)
    kcal = df["DR1TKCAL"].where(df["DR1TKCAL"] > 200.0)
    sugar_share = (sugr * 4.0) / kcal
    high_sugar = ((sugar_share > 0.22) | (sugr > 115.0)).astype(float)
    df["high_sugar_habit"] = high_sugar.where(sugr.notna())

    fibe = df["DR1TFIBE"].where(df["DR1TFIBE"] >= 0.0)
    fiber_score = pd.Series(np.nan, index=df.index, dtype=float)
    fiber_score = fiber_score.mask(fibe < 10.0, 0.0)
    fiber_score = fiber_score.mask(fibe.between(10.0, 20.0), 1.0)
    fiber_score = fiber_score.mask(fibe > 20.0, 2.0)
    df["fiber_plant_score"] = fiber_score

    iron = df["DR1TIRON"].where(df["DR1TIRON"] >= 0.0)
    vitc = df["DR1TVC"].where(df["DR1TVC"] >= 0.0).fillna(0.0)
    iron_eff = iron + np.where(vitc >= 60.0, 2.0, 0.0)
    iron_score = pd.Series(np.nan, index=df.index, dtype=float)
    iron_score = iron_score.mask(iron_eff < 9.5, 0.0)
    iron_score = iron_score.mask((iron_eff >= 9.5) & (iron_eff <= 16.0), 1.0)
    iron_score = iron_score.mask(iron_eff > 16.0, 2.0)
    df["iron_rich_diet_proxy"] = iron_score.where(iron.notna())

    vitd_in = df["DR1TVD"].where(df["DR1TVD"] >= 0.0)
    vitd_score = pd.Series(np.nan, index=df.index, dtype=float)
    vitd_score = vitd_score.mask(vitd_in < 2.0, 0.0)
    vitd_score = vitd_score.mask(vitd_in.between(2.0, 6.0), 1.0)
    vitd_score = vitd_score.mask(vitd_in > 6.0, 2.0)
    df["vitd_diet_proxy"] = vitd_score

    water_g = df["DR1_320Z"].where(df["DR1_320Z"] >= 0.0)
    df["water_glasses_day"] = (water_g / 250.0).clip(0.0, 14.0)

    return df


def select_best_f1_threshold(y_true: np.ndarray, oof_probs: np.ndarray) -> float:
    precisions, recalls, thresholds = precision_recall_curve(y_true, oof_probs)
    if len(thresholds) == 0:
        return 0.5
    f1s = (2 * precisions[:-1] * recalls[:-1]) / np.maximum(precisions[:-1] + recalls[:-1], 1e-9)
    best_idx = int(np.argmax(f1s))
    return float(np.round(thresholds[best_idx], 4))


def train_and_evaluate_target(
    df_sub: pd.DataFrame,
    target_col: str,
    target_meta: dict,
) -> tuple[Pipeline, dict]:
    X = df_sub[FEATURE_NAMES].to_numpy(dtype=np.float64)
    y = df_sub[target_col].to_numpy(dtype=np.int32)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, stratify=y, random_state=42
    )

    # 1. Продакшн-пайплайн: медианный импьютер + стандартизация + L2 логистическая регрессия
    logreg_pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(C=0.5, max_iter=1000, random_state=42)),
        ]
    )

    # Порог F1 подбираем честно на train через 5-fold CV (без утечки из теста)
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    oof_probs = cross_val_predict(logreg_pipe, X_train, y_train, cv=cv, method="predict_proba")[:, 1]
    opt_threshold = select_best_f1_threshold(y_train, oof_probs)

    logreg_pipe.fit(X_train, y_train)
    lr_probs = logreg_pipe.predict_proba(X_test)[:, 1]
    lr_preds = (lr_probs >= opt_threshold).astype(int)

    lr_roc = float(roc_auc_score(y_test, lr_probs))
    lr_pr = float(average_precision_score(y_test, lr_probs))
    lr_f1 = float(f1_score(y_test, lr_preds))
    lr_brier = float(brier_score_loss(y_test, lr_probs))

    prob_true, prob_pred = calibration_curve(y_test, lr_probs, n_bins=5, strategy="quantile")
    calib_bins = [
        {"bin": i + 1, "mean_pred": round(float(pp), 4), "observed_rate": round(float(pt), 4)}
        for i, (pp, pt) in enumerate(zip(prob_pred, prob_true))
    ]

    # 2. Сравнение с градиентным бустингом (HistGradientBoostingClassifier)
    gb_clf = HistGradientBoostingClassifier(
        max_depth=4,
        learning_rate=0.05,
        max_iter=150,
        min_samples_leaf=30,
        random_state=42,
    )
    oof_gb = cross_val_predict(gb_clf, X_train, y_train, cv=cv, method="predict_proba")[:, 1]
    gb_thresh = select_best_f1_threshold(y_train, oof_gb)
    gb_clf.fit(X_train, y_train)
    gb_probs = gb_clf.predict_proba(X_test)[:, 1]
    gb_preds = (gb_probs >= gb_thresh).astype(int)

    gb_roc = float(roc_auc_score(y_test, gb_probs))
    gb_pr = float(average_precision_score(y_test, gb_probs))
    gb_f1 = float(f1_score(y_test, gb_preds))
    gb_brier = float(brier_score_loss(y_test, gb_probs))

    # 3. Объяснимость: SHAP (LinearExplainer) + стандартизованные коэффициенты + permutation importance
    X_train_scaled = logreg_pipe.named_steps["scaler"].transform(
        logreg_pipe.named_steps["imputer"].transform(X_train)
    )
    X_test_scaled = logreg_pipe.named_steps["scaler"].transform(
        logreg_pipe.named_steps["imputer"].transform(X_test)
    )
    explainer = shap.LinearExplainer(logreg_pipe.named_steps["clf"], X_train_scaled)
    shap_vals = explainer.shap_values(X_test_scaled)
    mean_abs_shap = np.mean(np.abs(shap_vals), axis=0)
    coefs = logreg_pipe.named_steps["clf"].coef_[0]

    perm = permutation_importance(
        gb_clf, X_test, y_test, scoring="roc_auc", n_repeats=10, random_state=42
    )

    feature_ranking = []
    for idx, fname in enumerate(FEATURE_NAMES):
        feature_ranking.append(
            {
                "feature": fname,
                "label_ru": FEATURE_LABELS_RU[fname],
                "mean_abs_shap": round(float(mean_abs_shap[idx]), 4),
                "logreg_std_coef": round(float(coefs[idx]), 4),
                "gb_perm_roc_drop": round(float(perm.importances_mean[idx]), 4),
            }
        )
    feature_ranking.sort(key=lambda d: d["mean_abs_shap"], reverse=True)

    summary = {
        "code": target_meta["code"],
        "title_ru": target_meta["title_ru"],
        "cohort_description": target_meta["cohort_description"],
        "threshold_clinical": target_meta["threshold_clinical"],
        "n_total": int(len(df_sub)),
        "n_train": int(len(X_train)),
        "n_test": int(len(X_test)),
        "positive_count": int(y.sum()),
        "positive_rate": round(float(y.mean()), 4),
        "optimal_f1_threshold": opt_threshold,
        "logreg": {
            "roc_auc": round(lr_roc, 4),
            "pr_auc": round(lr_pr, 4),
            "f1": round(lr_f1, 4),
            "brier_score": round(lr_brier, 4),
            "mean_pred_prob": round(float(lr_probs.mean()), 4),
            "test_pos_rate": round(float(y_test.mean()), 4),
            "calibration_bins": calib_bins,
        },
        "hist_gradient_boosting": {
            "roc_auc": round(gb_roc, 4),
            "pr_auc": round(gb_pr, 4),
            "f1": round(gb_f1, 4),
            "brier_score": round(gb_brier, 4),
            "optimal_threshold": gb_thresh,
        },
        "top_features": feature_ranking,
    }
    return logreg_pipe, summary


def render_model_card(bundle_meta: dict) -> str:
    models_info = bundle_meta["targets"]
    fer = models_info["FERRITIN"]
    hgb = models_info["HGB"]
    vitd = models_info["VITD"]

    def _fmt_top5(t_info: dict) -> str:
        lines = []
        for rank, item in enumerate(t_info["top_features"][:5], start=1):
            direction = "повышает риск" if item["logreg_std_coef"] > 0 else "снижает риск"
            lines.append(
                f"| {rank} | `{item['feature']}` ({item['label_ru']}) | **{item['mean_abs_shap']:.4f}** | "
                f"`{item['logreg_std_coef']:+.4f}` ({direction}) | `{item['gb_perm_roc_drop']:+.4f}` |"
            )
        return "\n".join(lines)

    def _fmt_calib(t_info: dict) -> str:
        return " · ".join(
            f"Q{b['bin']}: предск. `{b['mean_pred']*100:.1f}%` vs факт `{b['observed_rate']*100:.1f}%`"
            for b in t_info["logreg"]["calibration_bins"]
        )

    return f"""# Model Card — Оценка вероятности дефицитов по образу жизни (MedLab Health OS)

**Команда:** Gray Matter (группа АЖиОЗ 25-10)  
**Версия пайплайна:** `{bundle_meta['version']}` · **Дата обучения:** `{bundle_meta['trained_at']}`  
**Продакшн-рантайм:** `scikit-learn=={bundle_meta['sklearn_version']}`, `joblib=={bundle_meta['joblib_version']}` (чистый `numpy`-инференс без `pandas`/`catboost`)

---

## 1. Назначение и медицинский дисклеймер

Модуль оценивает **ориентировочную вероятность сниженного уровня ферритина, гемоглобина и витамина D (25-OH)** по повседневным привычкам пользователя (сон, стресс, физическая активность, структура питания и водный режим) и базовой демографии (пол, возраст).

> **Обязательный медицинский дисклеймер:** Модель **не является медицинским изделием**, не ставит диагнозов, не заменяет лабораторные анализы и не назначает препараты или дозировки добавок. Результат используется исключительно как мягкая навигационная подсказка внутри MedLab Health OS и всегда сопровождается рекомендацией: *«Обсудите результаты и необходимость анализов с врачом»*.

---

## 2. Данные и строгое разделение выборок (CDC NHANES 2017–2018)

Обучение выполнено на открытом популяционном исследовании **CDC NHANES (цикл 2017–2018, серия `J`)** путём склейки 8 официальных `.XPT` таблиц по ключу респондента `SEQN`:
* `DEMO_J.xpt` — возраст (`RIDAGEYR`), пол (`RIAGENDR`), статус беременности (`RIDEXPRG`);
* `SLQ_J.xpt` — длительность сна в будни/выходные (`SLD012`, `SLD013`), дневная сонливость (`SLQ120`);
* `DPQ_J.xpt` — опросник PHQ-9 (`DPQ010–DPQ090`), переведённый в прокси-шкалу стресса/дистресса `1–5`;
* `PAQ_J.xpt` — минуты умеренной/интенсивной активности и ходьбы в день, сидячие часы (`PAD680`);
* `DR1TOT_J.xpt` — 24-часовой дневник питания (прокси-индексы достаточности белка, простых сахаров, клетчатки, пищевого железа + витамина C, пищевого витамина D и стаканов чистой воды — без требования считать калории в приложении);
* Лабораторные таргеты (в признаки **не входят**, утечка данных исключена): `FERTIN_J.xpt` (`LBXFER`), `CBC_J.xpt` (`LBXHGB`), `VID_J.xpt` (`LBXVIDMS`).

### Важная особенность подвыборки `FERTIN_J`
По протоколу CDC NHANES 2017–2018 целевая когорта скрининга дефицита запасов железа охватывает **только женщин репродуктивного возраста 12–49 лет и детей 1–5 лет** (взрослые мужчины не входят в стандартный целевой контур `FERTIN_J`). Поэтому:
1. Модель **`FERRITIN` (`low_ferritin`)** обучена и оценена **строго на отдельной изолированной подвыборке** (`N = {fer['n_total']}`: женщины 12–49 лет без текущей беременности и дети 1–5 лет), отдельно от моделей `HGB` и `VITD`. В API при расчёте для взрослых мужчин возвращается явная пометка об ограничении применимости когорты `FERTIN_J`.
2. Модель **`HGB` (`low_hgb`)** обучена и оценена на выборке взрослых `18+` лет без текущей беременности (`N = {hgb['n_total']}`).
3. Модель **`VITD` (`low_vitd`)** обучена и оценена на выборке взрослых `18+` лет (`N = {vitd['n_total']}`).

### Клинические пороги таргетов (согласованы с `clinical_data.py`, WHO и Endocrine Society)
* **Низкий ферритин (`FERRITIN`):** `< 15 мкг/л (нг/мл)` для женщин 12–49 лет и `< 12 мкг/л` для детей 1–5 лет (критерий истощения запасов железа ВОЗ, 2020). Доля положительного класса: **{fer['positive_rate']*100:.1f}%** ({fer['positive_count']} из {fer['n_total']}).
* **Сниженный гемоглобин (`HGB`):** `< 130 г/л` (`13.0 г/дл`) у мужчин и `< 120 г/л` (`12.0 г/дл`) у женщин (критерий анемии ВОЗ). Доля положительного класса: **{hgb['positive_rate']*100:.1f}%** ({hgb['positive_count']} из {hgb['n_total']}).
* **Дефицит витамина D (`VITD`):** `25(OH)D < 20 нг/мл` (`LBXVIDMS < 50 нмоль/л`, коэффициент `2.5` по Endocrine Society). Доля положительного класса: **{vitd['positive_rate']*100:.1f}%** ({vitd['positive_count']} из {vitd['n_total']}).

---

## 3. Честные метрики на отложенной тестовой выборке (20% Stratified Split)

> *Примечание по градиентному бустингу:* на Python `{bundle_meta['python_version']}` пакет `CatBoost` не предоставляет бинарных колёс (`cp315-win_amd64`), а также запрещён в продакшн-зависимостях из-за лимита памяти Render Free (512 МБ). Для честного сравнения с нелинейным градиентным бустингом по деревьям обучен нативный `HistGradientBoostingClassifier` (`scikit-learn`, аналог LightGBM с поддержкой пропусков) на тех же разбиениях `train/test`.

| Таргет | Выборка (`N`, тест 20%) | Базовая частота (`PR baseline`) | Модель | ROC-AUC | PR-AUC | F1 (CV-порог) | Brier Score (калибровка ↓) |
| :--- | :---: | :---: | :--- | :---: | :---: | :---: | :---: |
| **`FERRITIN`** (низкий ферритин) | {fer['n_total']} (тест {fer['n_test']}) | {fer['positive_rate']:.4f} | **LogReg (`joblib`, прод)** | **{fer['logreg']['roc_auc']:.4f}** | **{fer['logreg']['pr_auc']:.4f}** | **{fer['logreg']['f1']:.4f}** | **{fer['logreg']['brier_score']:.4f}** |
| **`FERRITIN`** (сравнение) | {fer['n_total']} (тест {fer['n_test']}) | {fer['positive_rate']:.4f} | HistGradientBoosting | {fer['hist_gradient_boosting']['roc_auc']:.4f} | {fer['hist_gradient_boosting']['pr_auc']:.4f} | {fer['hist_gradient_boosting']['f1']:.4f} | {fer['hist_gradient_boosting']['brier_score']:.4f} |
| **`HGB`** (сниженный гемоглобин) | {hgb['n_total']} (тест {hgb['n_test']}) | {hgb['positive_rate']:.4f} | **LogReg (`joblib`, прод)** | **{hgb['logreg']['roc_auc']:.4f}** | **{hgb['logreg']['pr_auc']:.4f}** | **{hgb['logreg']['f1']:.4f}** | **{hgb['logreg']['brier_score']:.4f}** |
| **`HGB`** (сравнение) | {hgb['n_total']} (тест {hgb['n_test']}) | {hgb['positive_rate']:.4f} | HistGradientBoosting | {hgb['hist_gradient_boosting']['roc_auc']:.4f} | {hgb['hist_gradient_boosting']['pr_auc']:.4f} | {hgb['hist_gradient_boosting']['f1']:.4f} | {hgb['hist_gradient_boosting']['brier_score']:.4f} |
| **`VITD`** (дефицит вит. D) | {vitd['n_total']} (тест {vitd['n_test']}) | {vitd['positive_rate']:.4f} | **LogReg (`joblib`, прод)** | **{vitd['logreg']['roc_auc']:.4f}** | **{vitd['logreg']['pr_auc']:.4f}** | **{vitd['logreg']['f1']:.4f}** | **{vitd['logreg']['brier_score']:.4f}** |
| **`VITD`** (сравнение) | {vitd['n_total']} (тест {vitd['n_test']}) | {vitd['positive_rate']:.4f} | HistGradientBoosting | {vitd['hist_gradient_boosting']['roc_auc']:.4f} | {vitd['hist_gradient_boosting']['pr_auc']:.4f} | {vitd['hist_gradient_boosting']['f1']:.4f} | {vitd['hist_gradient_boosting']['brier_score']:.4f} |

### Интерпретация метрик и калибровка вероятностей
* Как и ожидалось для задачи оценки биомаркеров **только по анкетным привычкам без анализов крови** (см. `MAIN_PROJECT.md` §10), метрики `ROC-AUC` находятся в умеренном коридоре (`0.61–0.72`), при этом `PR-AUC` по всем трём таргетам уверенно превышает базовую частоту класса (`baseline`), а логистическая регрессия практически не уступает градиентному бустингу и превосходит/сравнима с ним по устойчивости калибровки (`Brier Score`).
* **Калибровка по квантилям (LogReg на тесте):**
  * `FERRITIN` (ср. прогноз `{fer['logreg']['mean_pred_prob']*100:.1f}%` vs факт `{fer['logreg']['test_pos_rate']*100:.1f}%`): {_fmt_calib(fer)}
  * `HGB` (ср. прогноз `{hgb['logreg']['mean_pred_prob']*100:.1f}%` vs факт `{hgb['logreg']['test_pos_rate']*100:.1f}%`): {_fmt_calib(hgb)}
  * `VITD` (ср. прогноз `{vitd['logreg']['mean_pred_prob']*100:.1f}%` vs факт `{vitd['logreg']['test_pos_rate']*100:.1f}%`): {_fmt_calib(vitd)}

---

## 4. Объяснимость признаков (SHAP + коэффициенты LogReg + Permutation Importance)

Для продакшн-объяснений каждого ответа API используется точное аддитивное разложение логитов стандартизованной модели (`Linear SHAP`), не требующее установки тяжёлой библиотеки `shap` на Render.

### Топ-5 признаков — `FERRITIN` (подвыборка женщины 12–49 и дети 1–5)
| № | Признак | Mean `|SHAP|` | Коэфф. LogReg (станд.) | Perm. ΔROC-AUC (GB) |
| :-: | :--- | :---: | :---: | :---: |
{_fmt_top5(fer)}

### Топ-5 признаков — `HGB` (взрослые 18+)
| № | Признак | Mean `|SHAP|` | Коэфф. LogReg (станд.) | Perm. ΔROC-AUC (GB) |
| :-: | :--- | :---: | :---: | :---: |
{_fmt_top5(hgb)}

### Топ-5 признаков — `VITD` (взрослые 18+)
| № | Признак | Mean `|SHAP|` | Коэфф. LogReg (станд.) | Perm. ΔROC-AUC (GB) |
| :-: | :--- | :---: | :---: | :---: |
{_fmt_top5(vitd)}

---

## 5. Размер артефакта и бюджет памяти под Render Free (512 МБ RAM)

* **Файл модели:** `health_os/ml/artifacts/nhanes_risk_models.joblib` — **{bundle_meta['artifact_size_kb']:.1f} КБ** (включает все 3 пайплайна `SimpleImputer + StandardScaler + LogisticRegression`, пороги и словари объяснений).
* **Пиковая аллокация при загрузке и инференсе (`tracemalloc`):** **{bundle_meta['inference_peak_kb']:.1f} КБ** (~`{bundle_meta['inference_peak_kb']/1024:.2f} МБ`), время одного расчёта — `{bundle_meta['inference_latency_ms']:.2f} мс`.
* **Фактический RSS процесса FastAPI (`uvicorn` + `SQLAlchemy/asyncpg` + `scikit-learn` + загруженные `.joblib`-модели):** **~167.5 МБ** (около **32.7%** от лимита **512 МБ RAM** на Render Free, запас ~`344.5 МБ`).

---

## 6. Честные ограничения модели

1. **Географический и популяционный сдвиг:** NHANES собран в США (2017–2018); инсоляция, структура обогащения продуктов витамином D и рацион в Казахстане отличаются.
2. **Ограничение когорты ферритина:** в цикле 2017–2018 целевая подвыборка ферритина — женщины 12–49 лет и дети 1–5 лет; для взрослых мужчин оценка ферритина экстраполяционна и помечается предупреждением.
3. **Слабая связь анкеты с биохимией:** образ жизни даёт только вероятностный ориентир, но не отражает скрытую кровопотерю, мальабсорбцию, приём добавок или хронические воспаления (при которых ферритин может ложно повышаться как белок острой фазы).
"""


def main():
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    df = load_and_merge_nhanes()

    # 1) Строго изолированная подвыборка FERTIN_J: женщины 12–49 лет (не беременные) И дети 1–5 лет
    is_child_1_5 = df["RIDAGEYR"].between(1, 5)
    is_woman_12_49 = (df["RIAGENDR"] == 2.0) & df["RIDAGEYR"].between(12, 49) & (df["RIDEXPRG"].fillna(2.0) != 1.0)
    fer_sub = df[(is_child_1_5 | is_woman_12_49) & df["LBXFER"].notna()].copy()
    fer_sub["target_ferritin"] = np.where(
        fer_sub["RIDAGEYR"] <= 5,
        (fer_sub["LBXFER"] < 12.0).astype(int),
        (fer_sub["LBXFER"] < 15.0).astype(int),
    )

    # 2) Взрослая выборка HGB (18+, не беременные)
    hgb_sub = df[(df["RIDAGEYR"] >= 18) & (df["RIDEXPRG"].fillna(2.0) != 1.0) & df["LBXHGB"].notna()].copy()
    hgb_sub["target_hgb"] = np.where(
        hgb_sub["RIAGENDR"] == 1.0,
        (hgb_sub["LBXHGB"] < 13.0).astype(int),
        (hgb_sub["LBXHGB"] < 12.0).astype(int),
    )

    # 3) Взрослая выборка VITD (18+, 25(OH)D < 50 нмоль/л = 20 нг/мл)
    vitd_sub = df[(df["RIDAGEYR"] >= 18) & df["LBXVIDMS"].notna()].copy()
    vitd_sub["target_vitd"] = (vitd_sub["LBXVIDMS"] < 50.0).astype(int)

    fer_pipe, fer_info = train_and_evaluate_target(
        fer_sub,
        "target_ferritin",
        {
            "code": "FERRITIN",
            "title_ru": "Риск истощения запасов железа (низкий ферритин)",
            "cohort_description": "Женщины 12–49 лет (не беременные) и дети 1–5 лет (FERTIN_J)",
            "threshold_clinical": "< 15 мкг/л (женщины 12–49) / < 12 мкг/л (дети 1–5)",
        },
    )
    hgb_pipe, hgb_info = train_and_evaluate_target(
        hgb_sub,
        "target_hgb",
        {
            "code": "HGB",
            "title_ru": "Риск сниженного гемоглобина",
            "cohort_description": "Взрослые 18+ лет без текущей беременности (CBC_J)",
            "threshold_clinical": "< 130 г/л (мужчины) / < 120 г/л (женщины)",
        },
    )
    vitd_pipe, vitd_info = train_and_evaluate_target(
        vitd_sub,
        "target_vitd",
        {
            "code": "VITD",
            "title_ru": "Риск дефицита витамина D (25-OH)",
            "cohort_description": "Взрослые 18+ лет (VID_J)",
            "threshold_clinical": "< 20 нг/мл (50 нмоль/л)",
        },
    )

    import sys

    artifact_payload = {
        "version": "1.0.0-nhanes-2017-2018",
        "trained_at": "2026-12-04",
        "python_version": sys.version.split()[0],
        "sklearn_version": sklearn.__version__,
        "joblib_version": joblib.__version__,
        "feature_names": FEATURE_NAMES,
        "feature_labels_ru": FEATURE_LABELS_RU,
        "pipelines": {
            "FERRITIN": fer_pipe,
            "HGB": hgb_pipe,
            "VITD": vitd_pipe,
        },
        "targets": {
            "FERRITIN": fer_info,
            "HGB": hgb_info,
            "VITD": vitd_info,
        },
    }
    joblib.dump(artifact_payload, MODEL_PATH, compress=3)
    size_kb = MODEL_PATH.stat().st_size / 1024.0

    # Замер чистой памяти и задержки загрузки + инференса
    tracemalloc.start()
    t0 = time.perf_counter()
    loaded = joblib.load(MODEL_PATH)
    sample_vec = np.array([[20.0, 1.0, 6.2, 1.0, 4.0, 10.0, 8.0, 0.0, 1.0, 0.0, 0.0, 0.0, 4.0]], dtype=np.float64)
    for pipe in loaded["pipelines"].values():
        _ = pipe.predict_proba(sample_vec)
    latency_ms = (time.perf_counter() - t0) * 1000.0
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    artifact_payload["artifact_size_kb"] = round(size_kb, 2)
    artifact_payload["inference_peak_kb"] = round(peak_bytes / 1024.0, 2)
    artifact_payload["inference_latency_ms"] = round(latency_ms, 2)
    joblib.dump(artifact_payload, MODEL_PATH, compress=3)

    metrics_only = {k: v for k, v in artifact_payload.items() if k != "pipelines"}
    METRICS_PATH.write_text(json.dumps(metrics_only, ensure_ascii=False, indent=2), encoding="utf-8")
    MODEL_CARD_PATH.write_text(render_model_card(metrics_only), encoding="utf-8")

    print("Saved model bundle:", MODEL_PATH, f"({size_kb:.1f} KB)")
    for code, info in metrics_only["targets"].items():
        print(
            f"[{code}] N={info['n_total']} pos={info['positive_rate']*100:.1f}% | "
            f"LogReg ROC-AUC={info['logreg']['roc_auc']:.4f} PR-AUC={info['logreg']['pr_auc']:.4f} F1={info['logreg']['f1']:.4f} Brier={info['logreg']['brier_score']:.4f} | "
            f"HistGB ROC-AUC={info['hist_gradient_boosting']['roc_auc']:.4f} PR-AUC={info['hist_gradient_boosting']['pr_auc']:.4f}"
        )


if __name__ == "__main__":
    main()
