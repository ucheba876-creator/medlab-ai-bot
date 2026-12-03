import React, { useState } from "react";
import { hapticImpact } from "../lib/telegram.js";

const LEVEL_BADGE = {
  elevated: { label: "Повышенный", cls: "bg-rose-500/15 border-rose-500/35 text-rose-300", bar: "bg-rose-400" },
  moderate: { label: "Умеренный", cls: "bg-amber-500/15 border-amber-500/35 text-amber-300", bar: "bg-amber-400" },
  low: { label: "Низкий", cls: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300", bar: "bg-emerald-400" },
};

export default function MlRisksCard({ mlData, onRefresh }) {
  const [expandedCode, setExpandedCode] = useState("VITD");

  if (!mlData || !mlData.risks) {
    return (
      <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
        <div className="text-sm font-semibold text-white">🧠 Оценка рисков (ML NHANES)</div>
        <p className="text-xs text-slate-400 mt-1">Загружаем расчёт по вашим привычкам…</p>
      </section>
    );
  }

  const orderedCodes = ["FERRITIN", "HGB", "VITD"];

  return (
    <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">🧠 Оценка рисков дефицитов (ML)</h2>
          <p className="text-[11px] text-slate-400">
            Модель NHANES 2017–2018 · учтено чек-инов: {mlData.checkin_days_analyzed ?? 0}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            onRefresh?.();
          }}
          className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200"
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
              className="rounded-xl bg-slate-950/90 border border-slate-800 p-3 space-y-2"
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
                    <div className="text-xs font-semibold text-white truncate">{r.title_ru}</div>
                    <div className="text-[10px] text-slate-400">
                      Порог: {r.threshold_clinical} · база NHANES: {r.population_baseline_pct}%
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-bold text-white">{r.probability_pct}%</span>
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${lvl.cls}`}>
                      {lvl.label}
                    </span>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${lvl.bar}`}
                    style={{ width: `${Math.min(100, Math.max(4, r.probability_pct))}%` }}
                  />
                </div>
              </button>

              {r.applicability_warning && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200 leading-snug">
                  ⚠️ {r.applicability_warning}
                </div>
              )}

              {isOpen && (
                <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Топ-3 фактора (Linear SHAP · ROC-AUC {r.model_roc_auc})
                  </div>
                  {(r.top_factors || []).map((f) => {
                    const inc = f.direction === "increases_risk";
                    return (
                      <div
                        key={f.feature}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="text-slate-300 truncate">{f.label_ru}</span>
                        <span
                          className={`shrink-0 font-mono text-[10px] ${
                            inc ? "text-rose-300" : "text-emerald-300"
                          }`}
                        >
                          {inc ? "↑" : "↓"} {f.log_odds_contribution > 0 ? "+" : ""}
                          {f.log_odds_contribution.toFixed(3)}
                        </span>
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-sky-300/90 pt-1">{r.advice_ru}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Обязательный медицинский дисклеймер */}
      <div className="rounded-xl bg-slate-950 border border-slate-800/90 px-3 py-2 text-[10px] text-slate-400 leading-relaxed">
        <strong className="text-slate-300">Дисклеймер:</strong> {mlData.disclaimer}
      </div>
    </section>
  );
}
