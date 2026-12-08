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
    label: "Повышенная вероятность",
    dot: "bg-rose-500",
    cls: "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300",
    bar: "bg-rose-500",
  },
  moderate: {
    label: "Умеренная вероятность",
    dot: "bg-amber-500",
    cls: "bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-500",
  },
  low: {
    label: "Низкая вероятность",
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

const DEFAULT_PROBABILITY_HUMAN = {
  low: "Низкая статистическая вероятность — у людей с похожим профилем дефицит встречается редко; точный ответ даёт только анализ крови.",
  moderate:
    "Умеренная статистическая вероятность — в выборке NHANES при близких параметрах снижение встречается периодически; при жалобах стоит проверить анализ.",
  elevated:
    "Повышенная статистическая вероятность — в выборке NHANES при похожем профиле дефицит встречается чаще среднего; имеет смысл обсудить проверку с врачом.",
};

function formatPctRu(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return "—";
  }
  return `${Number(val).toFixed(1).replace(".", ",")}%`;
}

export default function MlRisksCard({
  mlData,
  profileGender,
  onRefresh,
  onOpenLabsPanel,
}) {
  const [expandedCode, setExpandedCode] = useState("");
  const [showTooltip, setShowTooltip] = useState(false);
  const [showMethodNote, setShowMethodNote] = useState(false);

  if (!mlData || !mlData.risks) {
    return (
      <section className="surface-card p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <ChartRiskIcon size={16} className="text-brand shrink-0" />
          <span className="whitespace-normal break-words">
            Статистическая оценка дефицитов (NHANES)
          </span>
        </div>
        <p className="text-xs text-ink-muted mt-1.5">
          Расчёт по данным профиля…
        </p>
      </section>
    );
  }

  const effectiveGender = (
    profileGender ||
    mlData.gender ||
    "f"
  ).toLowerCase();
  const isMale = effectiveGender === "m";

  // Для женщин — все 3 модели (FERRITIN, HGB, VITD); для мужчин — 2 активные модели (HGB, VITD) + честная строка по ферритину
  const activeCodes = isMale
    ? ["HGB", "VITD"]
    : ["FERRITIN", "HGB", "VITD"];
  const ferritinObj = mlData.risks.FERRITIN;

  const tooltipText = cleanUiText(
    mlData.tooltip_ru ||
      "Процент — это статистическая вероятность по популяционной базе CDC NHANES (подсказка, что стоит проверить в лаборатории), а не медицинский диагноз.",
    { preserveNewlines: false }
  );

  const lifestyleContext = Array.isArray(mlData.lifestyle_context)
    ? mlData.lifestyle_context
    : [];

  return (
    <section className="surface-card p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <ChartRiskIcon size={16} className="text-brand shrink-0" />
            <h2 className="text-sm font-semibold text-ink whitespace-normal break-words">
              Оценка вероятности дефицитов
            </h2>
            <button
              type="button"
              aria-label="Пояснение о статистической вероятности NHANES"
              aria-expanded={showTooltip}
              onClick={() => {
                hapticImpact("light");
                setShowTooltip((v) => !v);
              }}
              className={`tactile-btn inline-flex items-center justify-center w-5 h-5 rounded-full border text-[11px] font-bold leading-none ${
                showTooltip
                  ? "bg-brand text-brand-on border-brand"
                  : "bg-app-subtle text-ink-secondary border-app-line hover:border-brand"
              }`}
              title={tooltipText}
            >
              ?
            </button>
          </div>
          <p className="text-xs text-ink-muted tabular-nums whitespace-normal break-words leading-snug">
            Популяционная выборка CDC NHANES 2017–2018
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

      {/* Аккуратный тултип (?) по нажатию */}
      {showTooltip && (
        <div className="rounded-xl bg-brand-soft/75 border border-brand-border px-3 py-2.5 text-xs text-ink leading-relaxed animate-fade-in">
          {tooltipText}
        </div>
      )}

      <div className="space-y-3">
        {activeCodes.map((code) => {
          const r = mlData.risks[code];
          if (!r || r.applicable === false) return null;
          const lvl = LEVEL_BADGE[r.risk_level] || LEVEL_BADGE.low;
          const isOpen = expandedCode === code;
          const panelLink = TARGET_LAB_PANEL[code];
          const humanExplanation = cleanUiText(
            r.probability_human_ru ||
              DEFAULT_PROBABILITY_HUMAN[r.risk_level] ||
              DEFAULT_PROBABILITY_HUMAN.low,
            { preserveNewlines: false }
          );

          return (
            <div key={code} className="sub-panel p-3.5 space-y-2.5">
              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-ink leading-snug whitespace-normal break-words">
                  {cleanUiText(r.title_ru, { preserveNewlines: false })}
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap tabular-nums">
                  <span
                    className={`static-pill px-2 py-0.5 text-[11px] font-medium border ${lvl.cls}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${lvl.dot}`}
                    />
                    <span>{lvl.label}</span>
                  </span>
                  <span className="text-sm font-bold text-ink">
                    {formatPctRu(r.probability_pct)}
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full rounded-full bg-app-card border border-app-line/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${lvl.bar}`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(4, Number(r.probability_pct) || 0)
                    )}%`,
                  }}
                />
              </div>

              {/* Человеческий перевод процента рядом с оценкой */}
              <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
                {humanExplanation}
              </p>

              <div className="text-[11px] text-ink-muted tabular-nums leading-snug whitespace-normal break-words">
                Лабораторный порог в модели: {r.threshold_clinical} · базовая
                частота в выборке: {formatPctRu(r.population_baseline_pct)}
              </div>

              {/* Честный блок «Вклад факторов» — только реальные признаки модели (веса / Linear SHAP, без выдуманных %) */}
              {isOpen && (
                <div className="pt-2.5 border-t border-app-line space-y-2 animate-fade-in">
                  <div className="text-[11px] font-semibold text-ink tabular-nums whitespace-normal break-words">
                    Вклад факторов модели (Linear SHAP · ROC-AUC{" "}
                    {r.model_roc_auc}):
                  </div>

                  <div className="space-y-1.5">
                    {(r.top_factors || []).map((f) => {
                      const inc = f.direction === "increases_risk";
                      const shapVal = Number(f.log_odds_contribution || 0);
                      const shapStr =
                        (shapVal >= 0 ? "+" : "") +
                        shapVal.toFixed(2).replace(".", ",");
                      return (
                        <div
                          key={f.feature}
                          className="rounded-lg bg-app-card border border-app-line/80 px-2.5 py-2 flex items-start justify-between gap-2 text-xs"
                        >
                          <span className="text-ink-secondary leading-snug whitespace-normal break-words flex-1 min-w-0">
                            {cleanUiText(f.label_ru, {
                              preserveNewlines: false,
                            })}
                          </span>
                          <span
                            className={`shrink-0 text-[11px] font-medium tabular-nums ${
                              inc
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-brand"
                            }`}
                          >
                            {inc ? "Выше фон" : "Ниже фон"} ({shapStr})
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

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
                    {isOpen ? "Скрыть вклад факторов" : "Вклад факторов"}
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

        {/* Для мужчин: одна честная строка по ферритину без ложного процента */}
        {(isMale || ferritinObj?.applicable === false) && (
          <div className="rounded-xl bg-app-subtle border border-app-line px-3.5 py-2.5 text-xs text-ink-secondary leading-relaxed">
            <span className="font-semibold text-ink">Ферритин: </span>
            {cleanUiText(
              ferritinObj?.not_applicable_reason_ru ||
                "модель NHANES 2017–2018 валидирована только для женской выборки (12–49 лет); для мужчин запас железа оценивается напрямую по анализу крови.",
              { preserveNewlines: false }
            )}
          </div>
        )}
      </div>

      {/* Отдельный честный блок «Контекст образа жизни» из дневника и профиля (не смешан с математикой ML) */}
      {lifestyleContext.length > 0 && (
        <div className="sub-panel p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-ink">
              Контекст образа жизни
            </span>
            <span className="text-[10px] text-ink-muted">
              Факты дневника и профиля (отдельно от ML)
            </span>
          </div>
          <div className="space-y-1.5">
            {lifestyleContext.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-3 text-xs border-t first:border-t-0 border-app-line/60 pt-1.5 first:pt-0"
              >
                <span className="text-[11px] font-medium text-ink-muted shrink-0">
                  {cleanUiText(item.label, { preserveNewlines: false })}
                </span>
                <span className="text-xs text-ink-secondary sm:text-right tabular-nums whitespace-normal break-words">
                  {cleanUiText(item.value, { preserveNewlines: false })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Сноска об ограничениях статистической модели */}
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
            <span>Не является диагнозом · методика NHANES</span>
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
