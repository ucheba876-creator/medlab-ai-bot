import React, { useState } from "react";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";

const LEVEL_BADGE = {
  elevated: {
    label: "Повышенный",
    cls: "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300",
    bar: "bg-rose-500",
  },
  moderate: {
    label: "Умеренный",
    cls: "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-500",
  },
  low: {
    label: "Низкий",
    cls: "bg-brand-soft border-brand-border text-brand",
    bar: "bg-brand",
  },
};

const TARGET_LAB_PANEL = {
  FERRITIN: {
    panel: "energy_iron",
    panelTitle: "Энергия и железо",
  },
  HGB: {
    panel: "energy_iron",
    panelTitle: "Энергия и железо",
  },
  VITD: {
    panel: "sleep_stress_thyroid",
    panelTitle: "Сон, стресс и щитовидка",
  },
};

export default function MlRisksCard({ mlData, onRefresh, onOpenLabsPanel }) {
  const [expandedCode, setExpandedCode] = useState("VITD");

  if (!mlData || !mlData.risks) {
    return (
      <section className="surface-card p-4 sm:p-5">
        <div className="text-sm font-semibold text-ink">
          Оценка рисков дефицитов
        </div>
        <p className="text-xs text-ink-muted mt-1">
          Расчёт по данным анкеты и отметок дня…
        </p>
      </section>
    );
  }

  const orderedCodes = ["FERRITIN", "HGB", "VITD"];

  return (
    <section className="surface-card p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            Оценка рисков дефицитов
          </h2>
          <p className="text-xs text-ink-muted tabular-nums">
            Модель NHANES 2017–2018 · отметок в расчёте:{" "}
            {mlData.checkin_days_analyzed ?? 0}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            onRefresh?.();
          }}
          className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
        >
          Обновить
        </button>
      </div>

      <div className="space-y-2.5">
        {orderedCodes.map((code) => {
          const r = mlData.risks[code];
          if (!r) return null;
          const lvl = LEVEL_BADGE[r.risk_level] || LEVEL_BADGE.low;
          const isOpen = expandedCode === code;
          const panelLink = TARGET_LAB_PANEL[code];

          return (
            <div key={code} className="sub-panel p-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  setExpandedCode(isOpen ? "" : code);
                }}
                className="w-full text-left space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-ink truncate">
                      {cleanUiText(r.title_ru, { preserveNewlines: false })}
                    </div>
                    <div className="text-[11px] text-ink-muted tabular-nums">
                      Порог: {r.threshold_clinical} · база NHANES:{" "}
                      {r.population_baseline_pct}%
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span className="text-sm font-bold text-ink">
                      {r.probability_pct}%
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${lvl.cls}`}
                    >
                      {lvl.label}
                    </span>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-app-card border border-app-line/70 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${lvl.bar}`}
                    style={{
                      width: `${Math.min(100, Math.max(4, r.probability_pct))}%`,
                    }}
                  />
                </div>
              </button>

              {r.applicability_warning && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                  {cleanUiText(r.applicability_warning, {
                    preserveNewlines: false,
                  })}
                </div>
              )}

              {isOpen && (
                <div className="pt-2 border-t border-app-line space-y-1.5 animate-fade-in">
                  <div className="text-[11px] font-medium text-ink-muted tabular-nums">
                    Вклад факторов (SHAP · ROC-AUC {r.model_roc_auc})
                  </div>
                  {(r.top_factors || []).map((f) => {
                    const inc = f.direction === "increases_risk";
                    return (
                      <div
                        key={f.feature}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-ink-secondary truncate">
                          {cleanUiText(f.label_ru, { preserveNewlines: false })}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[11px] tabular-nums ${
                            inc
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-brand"
                          }`}
                        >
                          {inc ? "↑" : "↓"}{" "}
                          {f.log_odds_contribution > 0 ? "+" : ""}
                          {f.log_odds_contribution.toFixed(3)}
                        </span>
                      </div>
                    );
                  })}
                  {r.advice_ru && (
                    <p className="text-xs text-ink-secondary pt-1 leading-relaxed">
                      {cleanUiText(r.advice_ru, { preserveNewlines: false })}
                    </p>
                  )}
                </div>
              )}

              {/* Прямой переход во вкладку «Анализы» к релевантной панели */}
              {panelLink && onOpenLabsPanel && (
                <div className="pt-1.5 border-t border-app-line/70 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-ink-muted truncate">
                    Панель: {panelLink.panelTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenLabsPanel(panelLink.panel)}
                    className="tactile-btn shrink-0 rounded-lg bg-app-card hover:bg-app-elevated border border-app-line px-2.5 py-1 text-[11px] font-semibold text-brand"
                  >
                    В анализы →
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="sub-panel px-3 py-2 text-[11px] text-ink-muted leading-relaxed">
        <strong className="font-medium text-ink-secondary">Примечание:</strong>{" "}
        {cleanUiText(mlData.disclaimer, { preserveNewlines: false })}
      </div>
    </section>
  );
}
