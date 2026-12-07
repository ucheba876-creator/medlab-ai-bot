import React, { useState } from "react";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";
import {
  ArrowRightIcon,
  ChartRiskIcon,
  ChevronDownIcon,
  InfoIcon,
  RefreshIcon,
} from "./Icons.jsx";

const LEVEL_BADGE = {
  elevated: {
    label: "Повышенный риск",
    dot: "bg-rose-500",
    cls: "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300",
    bar: "bg-rose-500",
  },
  moderate: {
    label: "Умеренный риск",
    dot: "bg-amber-500",
    cls: "bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-500",
  },
  low: {
    label: "Низкий риск",
    dot: "bg-brand",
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
  const [expandedCode, setExpandedCode] = useState("");
  const [showMethodNote, setShowMethodNote] = useState(false);

  if (!mlData || !mlData.risks) {
    return (
      <section className="surface-card p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <ChartRiskIcon size={16} className="text-brand shrink-0" />
          <span className="whitespace-normal break-words">
            Вероятность дефицитов по привычкам
          </span>
        </div>
        <p className="text-xs text-ink-muted mt-1.5">
          Расчёт по данным анкеты и отметок дня…
        </p>
      </section>
    );
  }

  const orderedCodes = ["FERRITIN", "HGB", "VITD"];

  return (
    <section className="surface-card p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <ChartRiskIcon size={16} className="text-brand shrink-0" />
            <h2 className="text-sm font-semibold text-ink whitespace-normal break-words">
              Оценка рисков дефицитов
            </h2>
          </div>
          <p className="text-xs text-ink-muted tabular-nums whitespace-normal break-words leading-snug">
            По анкете и режиму дня (выборка NHANES) · учтено дней:{" "}
            {mlData.checkin_days_analyzed ?? 0}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            onRefresh?.();
          }}
          className="btn-secondary inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs shrink-0"
        >
          <RefreshIcon size={13} />
          <span>Обновить</span>
        </button>
      </div>

      <div className="space-y-3">
        {orderedCodes.map((code) => {
          const r = mlData.risks[code];
          if (!r) return null;
          const lvl = LEVEL_BADGE[r.risk_level] || LEVEL_BADGE.low;
          const isOpen = expandedCode === code;
          const panelLink = TARGET_LAB_PANEL[code];

          return (
            <div key={code} className="sub-panel p-3.5 space-y-2.5">
              {/* Полное название дефицита с переносом строк без обрезки на 360–390 px */}
              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-ink leading-snug whitespace-normal break-words">
                  {cleanUiText(r.title_ru, { preserveNewlines: false })}
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap tabular-nums">
                  <span
                    className={`static-pill px-2 py-0.5 text-[11px] font-medium border ${lvl.cls}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${lvl.dot}`} />
                    <span>{lvl.label}</span>
                  </span>
                  <span className="text-sm font-bold text-ink">
                    {r.probability_pct}%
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

              <div className="text-[11px] text-ink-muted tabular-nums leading-snug whitespace-normal break-words">
                Порог дефицита: {r.threshold_clinical} · средний уровень в выборке:{" "}
                {r.population_baseline_pct}%
              </div>

              {r.applicability_warning && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300 leading-snug whitespace-normal break-words">
                  {cleanUiText(r.applicability_warning, {
                    preserveNewlines: false,
                  })}
                </div>
              )}

              {/* Раскрываемые факторы модели простым языком */}
              {isOpen && (
                <div className="pt-2.5 border-t border-app-line space-y-2 animate-fade-in">
                  <div className="text-[11px] font-medium text-ink-muted tabular-nums whitespace-normal break-words">
                    Что сильнее всего повлияло на оценку (точность ROC-AUC{" "}
                    {r.model_roc_auc}):
                  </div>

                  <div className="space-y-1.5">
                    {(r.top_factors || []).map((f) => {
                      const inc = f.direction === "increases_risk";
                      return (
                        <div
                          key={f.feature}
                          className="rounded-lg bg-app-card border border-app-line/80 px-2.5 py-2 flex items-start justify-between gap-2 text-xs"
                        >
                          <span className="text-ink-secondary leading-snug whitespace-normal break-words flex-1 min-w-0">
                            {cleanUiText(f.label_ru, { preserveNewlines: false })}
                          </span>
                          <span
                            className={`shrink-0 text-[11px] font-medium tabular-nums ${
                              inc
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-brand"
                            }`}
                          >
                            {inc ? "Повышает" : "Снижает"}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {r.advice_ru && (
                    <p className="text-[11px] text-ink-muted leading-relaxed whitespace-normal break-words">
                      {cleanUiText(r.advice_ru, { preserveNewlines: false })}
                    </p>
                  )}
                </div>
              )}

              {/* Адаптивная сетка кнопок: стек на узких экранах (360–420px), 2 колонки на широких */}
              <div className="pt-2 border-t border-app-line/70 grid grid-cols-1 min-[440px]:grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    hapticImpact("light");
                    setExpandedCode(isOpen ? "" : code);
                  }}
                  className="tactile-btn w-full inline-flex items-center justify-between gap-1.5 rounded-xl bg-app-card hover:bg-app-elevated border border-app-line px-3 py-2 text-[11px] font-medium text-ink-secondary hover:text-ink text-left"
                >
                  <span className="whitespace-normal break-words leading-tight">
                    {isOpen ? "Скрыть факторы" : "Факторы расчёта"}
                  </span>
                  <ChevronDownIcon
                    size={13}
                    className={`shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {panelLink && onOpenLabsPanel && (
                  <button
                    type="button"
                    onClick={() => onOpenLabsPanel(panelLink.panel)}
                    className="tactile-btn w-full inline-flex items-center justify-between gap-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft/80 border border-brand-border px-3 py-2 text-[11px] font-semibold text-brand text-left"
                  >
                    <span className="whitespace-normal break-words leading-tight">
                      К панели «{panelLink.panelTitle}»
                    </span>
                    <ArrowRightIcon size={12} className="shrink-0" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Компактная раскрываемая сноска о методике и медицинском ограничении */}
      <div className="rounded-xl border border-app-line bg-app-subtle/70 overflow-hidden">
        <button
          type="button"
          aria-expanded={showMethodNote}
          onClick={() => {
            hapticImpact("light");
            setShowMethodNote((v) => !v);
          }}
          className="tactile-btn w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[11px] text-ink-muted hover:text-ink-secondary"
        >
          <span className="inline-flex items-center gap-1.5 whitespace-normal break-words">
            <InfoIcon size={13} className="shrink-0" />
            <span>Не заменяет анализы · о расчёте модели</span>
          </span>
          <ChevronDownIcon
            size={13}
            className={`shrink-0 transition-transform duration-200 ${
              showMethodNote ? "rotate-180" : ""
            }`}
          />
        </button>

        {showMethodNote && (
          <div className="px-3 pb-2.5 pt-1.5 border-t border-app-line text-[11px] text-ink-muted leading-relaxed whitespace-normal break-words animate-fade-in">
            {cleanUiText(mlData.disclaimer, { preserveNewlines: false })}
          </div>
        )}
      </div>
    </section>
  );
}
