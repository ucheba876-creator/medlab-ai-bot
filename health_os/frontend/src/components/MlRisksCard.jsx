import React, { useState } from "react";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";

const LEVEL_BADGE = {
  elevated: {
    label: "Повышенный",
    cls: "bg-rose-50 border-rose-200 text-rose-700",
    bar: "bg-rose-500",
  },
  moderate: {
    label: "Умеренный",
    cls: "bg-amber-50 border-amber-200 text-amber-800",
    bar: "bg-amber-500",
  },
  low: {
    label: "Низкий",
    cls: "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]",
    bar: "bg-[#0F766E]",
  },
};

export default function MlRisksCard({ mlData, onRefresh }) {
  const [expandedCode, setExpandedCode] = useState("VITD");

  if (!mlData || !mlData.risks) {
    return (
      <section className="surface-card p-4">
        <div className="text-sm font-semibold text-slate-900">
          Оценка рисков дефицитов
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Расчёт по данным анкеты и отметок дня…
        </p>
      </section>
    );
  }

  const orderedCodes = ["FERRITIN", "HGB", "VITD"];

  return (
    <section className="surface-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Оценка рисков дефицитов
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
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
          className="tactile-btn rounded-lg bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-slate-700"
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

          return (
            <div
              key={code}
              className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2"
            >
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
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {cleanUiText(r.title_ru, { preserveNewlines: false })}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Порог: {r.threshold_clinical} · база NHANES:{" "}
                      {r.population_baseline_pct}%
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span className="text-sm font-semibold text-slate-900">
                      {r.probability_pct}%
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${lvl.cls}`}
                    >
                      {lvl.label}
                    </span>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-white border border-[#E5E7EB]/80 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${lvl.bar}`}
                    style={{
                      width: `${Math.min(100, Math.max(4, r.probability_pct))}%`,
                    }}
                  />
                </div>
              </button>

              {r.applicability_warning && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800 leading-snug">
                  {cleanUiText(r.applicability_warning, {
                    preserveNewlines: false,
                  })}
                </div>
              )}

              {isOpen && (
                <div className="pt-2 border-t border-[#E5E7EB] space-y-1.5 animate-fade-in">
                  <div className="text-[11px] font-medium text-slate-500 tabular-nums">
                    Вклад факторов (SHAP · ROC-AUC {r.model_roc_auc})
                  </div>
                  {(r.top_factors || []).map((f) => {
                    const inc = f.direction === "increases_risk";
                    return (
                      <div
                        key={f.feature}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-700 truncate">
                          {cleanUiText(f.label_ru, { preserveNewlines: false })}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[11px] tabular-nums ${
                            inc ? "text-rose-600" : "text-[#0F766E]"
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
                    <p className="text-xs text-slate-600 pt-1 leading-relaxed">
                      {cleanUiText(r.advice_ru, { preserveNewlines: false })}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2 text-[11px] text-slate-500 leading-relaxed">
        <strong className="font-medium text-slate-700">Примечание:</strong>{" "}
        {cleanUiText(mlData.disclaimer, { preserveNewlines: false })}
      </div>
    </section>
  );
}
