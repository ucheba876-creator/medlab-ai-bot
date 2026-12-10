import React, { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticSelection } from "../lib/telegram.js";
import {
  ChartRiskIcon,
  CheckIcon,
  CopyIcon,
  InfoIcon,
} from "./Icons.jsx";

const PERIOD_TABS = [
  { key: "7", label: "7 дн" },
  { key: "30", label: "30 дн" },
  { key: "90", label: "90 дн" },
  { key: "180", label: "Полгода" },
  { key: "365", label: "Год" },
  { key: "all", label: "Всё время" },
];

function SleepMiniChartSvg({ sparkline }) {
  if (!Array.isArray(sparkline) || sparkline.length === 0) return null;

  const w = 320;
  const h = 84;
  const padX = 12;
  const padTop = 10;
  const padBottom = 18;
  const chartH = h - padTop - padBottom;
  const minH = 3.5;
  const maxH = 10.0;

  const yForHours = (hrs) => {
    const clamped = Math.max(minH, Math.min(maxH, Number(hrs) || 0));
    const ratio = (clamped - minH) / (maxH - minH);
    return padTop + chartH * (1 - ratio);
  };

  const ref7Y = yForHours(7.0);
  const count = sparkline.length;
  const stepX = count > 1 ? (w - padX * 2) / (count - 1) : 0;
  const barW = Math.max(8, Math.min(18, (w - padX * 2) / Math.max(count * 1.6, 1)));

  const points = sparkline.map((pt, i) => ({
    ...pt,
    x: count > 1 ? padX + i * stepX : w / 2,
    y: yForHours(pt.hours),
  }));

  const polylinePts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[88px] overflow-visible"
        role="img"
        aria-label="Мини-график длительности сна по дням"
      >
        {/* Пунктирная линия ориентира 7 часов */}
        <line
          x1={padX}
          y1={ref7Y}
          x2={w - padX}
          y2={ref7Y}
          stroke="var(--border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text
          x={w - padX}
          y={ref7Y - 3}
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="8.5"
        >
          7 ч
        </text>

        {/* Лёгкие столбики */}
        {points.map((p) => {
          const barTop = p.y;
          const barHeight = Math.max(3, padTop + chartH - barTop);
          return (
            <g key={p.date}>
              <rect
                x={p.x - barW / 2}
                y={barTop}
                width={barW}
                height={barHeight}
                rx="3"
                fill={p.disrupted ? "rgba(217, 119, 6, 0.25)" : "var(--brand-soft)"}
              />
            </g>
          );
        })}

        {/* Линия динамики */}
        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--brand)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePts}
          />
        )}

        {/* Точки и подписи дат */}
        {points.map((p, idx) => {
          const showLabel =
            points.length <= 7 ||
            idx === 0 ||
            idx === points.length - 1 ||
            idx % Math.ceil(points.length / 5) === 0;
          return (
            <g key={`dot-${p.date}`}>
              <circle
                cx={p.x}
                cy={p.y}
                r="2.8"
                fill={p.disrupted ? "#D97706" : "var(--brand)"}
                stroke="var(--bg-card)"
                strokeWidth="1.2"
              >
                <title>{`${p.label} (${p.weekday}): ${p.hours} ч`}</title>
              </circle>
              {showLabel && (
                <text
                  x={p.x}
                  y={h - 3}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize="8"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * «Общая картина / Итоги периода» — полная замена «Шпаргалки врачу».
 * Блок 1: Выжимка по анализам человеческим языком (+ предупреждение ТОЛЬКО на сильных red отклонениях).
 * Блок 2: Итоги периода строго на чистом CSS/SVG + гибридные 2–3 фразы-сопоставления (Код + ИИ).
 */
export default function PeriodSummaryCard({
  lang = "ru",
  refreshKey = 0,
  showToast,
}) {
  const [periodKey, setPeriodKey] = useState("30");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const loadSummary = useCallback(
    async (targetPeriod) => {
      setLoading(true);
      setError("");
      try {
        const res = await api.getPeriodSummary(targetPeriod, lang);
        setData(res);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [lang]
  );

  useEffect(() => {
    loadSummary(periodKey);
  }, [periodKey, refreshKey, loadSummary]);

  async function handleCopy() {
    if (!data?.copy_text) return;
    try {
      await navigator.clipboard.writeText(data.copy_text);
      hapticImpact("light");
      setCopied(true);
      showToast?.("Общая картина скопирована");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Буфер обмена недоступен
    }
  }

  const labsPic = data?.labs_picture;
  const balance = data?.day_balance || {
    calm_days: 0,
    loaded_days: 0,
    calm_pct: 0,
    loaded_pct: 0,
  };
  const sleep = data?.sleep || {};
  const triggers = Array.isArray(data?.stress_triggers) ? data.stress_triggers : [];
  const topMentions = Array.isArray(data?.top_mentions) ? data.top_mentions : [];
  const weekdayRhythm = Array.isArray(data?.weekday_rhythm) ? data.weekday_rhythm : [];
  const comparison = data?.comparison;
  const correlations = data?.correlations;
  const calendarDots = Array.isArray(data?.calendar_dots) ? data.calendar_dots : [];
  const observations = Array.isArray(data?.ai_observations) ? data.ai_observations : [];

  return (
    <div className="surface-card p-4 sm:p-5 space-y-4">
      {/* Заголовок и незаметная иконка «Скопировать для себя» */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <ChartRiskIcon size={16} className="text-brand shrink-0" />
            <h3 className="text-sm font-semibold text-ink">
              Общая картина и итоги периода
            </h3>
          </div>
          <p className="text-xs text-ink-muted">
            Спокойная выжимка по анализам и наблюдениям без оценок «хорошо / плохо»
          </p>
        </div>

        {data?.copy_text && (
          <button
            type="button"
            title="Скопировать для себя"
            aria-label="Скопировать для себя"
            onClick={handleCopy}
            className={`tactile-btn inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] shrink-0 ${
              copied
                ? "bg-brand-soft border-brand-border text-brand"
                : "bg-app-subtle hover:bg-app-elevated border-app-line text-ink-muted hover:text-ink"
            }`}
          >
            {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
            <span className="hidden sm:inline">
              {copied ? "Скопировано" : "Скопировать для себя"}
            </span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="sub-panel p-5 text-center text-xs text-ink-muted">
          Собираем общую картину…
        </div>
      ) : (
        data && (
          <div className="space-y-4">
            {/* =======================================================
                БЛОК 1 — ВЫЖИМКА ПО АНАЛИЗАМ ЧЕЛОВЕЧЕСКИМ ЯЗЫКОМ
               ======================================================= */}
            {labsPic && (
              <div className="sub-panel p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ink">
                    1. Выжимка по анализам
                  </span>
                  {labsPic.latest_date && (
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      от {labsPic.latest_date}
                    </span>
                  )}
                </div>

                {/* Предупреждение ТОЛЬКО при сильном выходе за норму (status_code == 'red') */}
                {labsPic.severe_warning?.active && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 mt-1"
                      aria-hidden="true"
                    />
                    <span className="whitespace-normal break-words">
                      {cleanUiText(labsPic.severe_warning.message)}
                    </span>
                  </div>
                )}

                <div className="text-xs font-medium text-ink">
                  {cleanUiText(labsPic.headline, { preserveNewlines: false })}
                </div>

                {Array.isArray(labsPic.summary_points) &&
                  labsPic.summary_points.length > 0 && (
                    <ul className="space-y-1.5 text-xs text-ink-secondary leading-relaxed">
                      {labsPic.summary_points.map((pt, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-brand shrink-0">•</span>
                          <span className="whitespace-normal break-words">
                            {cleanUiText(pt, { preserveNewlines: false })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                {labsPic.bmi_note && (
                  <div className="text-[11px] text-ink-muted tabular-nums">
                    {cleanUiText(labsPic.bmi_note, { preserveNewlines: false })}
                  </div>
                )}
              </div>
            )}

            {/* =======================================================
                БЛОК 2 — ИТОГИ ПЕРИОДА (CSS/SVG + ГИБРИД КОД И ИИ)
               ======================================================= */}
            <div className="space-y-3.5 pt-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-ink">
                  2. Итоги периода
                </span>
                <span className="static-pill px-2.5 py-0.5 text-[11px] border border-app-line text-ink-secondary tabular-nums">
                  {data.data_volume_label}
                </span>
              </div>

              {/* Переключатель периода */}
              <div className="flex flex-wrap gap-1.5">
                {PERIOD_TABS.map((tab) => {
                  const active = periodKey === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        hapticSelection();
                        setPeriodKey(tab.key);
                      }}
                      className={`tactile-btn rounded-xl px-2.5 py-1.5 text-[11px] font-semibold border tabular-nums ${
                        active
                          ? "bg-brand text-brand-on border-brand"
                          : "bg-app-subtle text-ink-secondary border-app-line hover:border-app-strong"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {data.actual_data_days === 0 ? (
                <div className="sub-panel p-4 text-xs text-ink-secondary leading-relaxed">
                  {observations[0] ||
                    "За выбранный период записей пока нет — заполните карточки «Контекста дня» на Главной, чтобы видеть динамику."}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Полоска соотношения «Спокойный день» vs «Нагруженный день» + календарная сетка */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="sub-panel p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ink">
                          Баланс дней
                        </span>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {balance.calm_days + balance.loaded_days} дн.
                        </span>
                      </div>

                      <div className="h-3 w-full rounded-full overflow-hidden flex bg-app-elevated border border-app-line">
                        {balance.calm_pct > 0 && (
                          <div
                            className="h-full bg-brand transition-all duration-300"
                            style={{ width: `${balance.calm_pct}%` }}
                          />
                        )}
                        {balance.loaded_pct > 0 && (
                          <div
                            className="h-full bg-amber-500/80 transition-all duration-300"
                            style={{ width: `${balance.loaded_pct}%` }}
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                          <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
                          <span>
                            Спокойный день: <strong className="text-ink">{balance.calm_days}</strong> ({balance.calm_pct}%)
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                          <span>
                            Нагруженный: <strong className="text-ink">{balance.loaded_days}</strong> ({balance.loaded_pct}%)
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Календарные точки дней */}
                    <div className="sub-panel p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">
                          Календарь наблюдений
                        </span>
                        <span className="text-[10px] text-ink-muted">
                          последние {calendarDots.length} дн.
                        </span>
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {calendarDots.map((dot) => {
                          const dotClass =
                            dot.state === "calm"
                              ? "bg-brand/85 text-brand-on border-brand/40"
                              : dot.state === "loaded"
                              ? "bg-amber-500/80 text-white border-amber-500/40"
                              : "bg-app-card text-ink-muted/60 border-app-line";
                          return (
                            <div
                              key={dot.date}
                              title={`${dot.date} (${dot.weekday})${
                                dot.sleep_hours ? ` · сон ${dot.sleep_hours} ч` : ""
                              }`}
                              className={`h-6 rounded-md border flex items-center justify-center text-[10px] font-medium tabular-nums select-none ${dotClass}`}
                            >
                              {dot.day_num}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Реальное качество сна (цифры + чистый SVG мини-график) */}
                  <div className="sub-panel p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-ink">
                        Качество сна
                      </span>
                      <div className="flex items-center gap-3 text-[11px] tabular-nums">
                        <span className="text-ink-secondary">
                          Средний:{" "}
                          <strong className="text-ink">
                            {sleep.avg_hours != null ? `${sleep.avg_hours} ч` : "—"}
                          </strong>
                        </span>
                        <span className="text-ink-secondary">
                          Ночей со сбоями:{" "}
                          <strong
                            className={
                              (sleep.disrupted_pct || 0) >= 35
                                ? "text-amber-700 dark:text-amber-300"
                                : "text-ink"
                            }
                          >
                            {sleep.disrupted_pct ?? 0}%
                          </strong>
                        </span>
                      </div>
                    </div>

                    <SleepMiniChartSvg sparkline={sleep.sparkline} />

                    {Array.isArray(sleep.flags_breakdown) &&
                      sleep.flags_breakdown.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {sleep.flags_breakdown.map((fl) => (
                            <span
                              key={fl.code}
                              className="static-pill px-2 py-0.5 text-[10px] border border-app-line bg-app-card text-ink-secondary tabular-nums"
                            >
                              {fl.label}: {fl.count}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>

                  {/* Триггеры стресса + Топ-3 упоминаний + Ритм недели */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="sub-panel p-3.5 space-y-2.5">
                      <span className="text-xs font-semibold text-ink block">
                        Факторы напряжения
                      </span>
                      {triggers.length === 0 ? (
                        <p className="text-[11px] text-ink-muted">
                          Причины стресса в этом периоде не отмечались.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {triggers.slice(0, 4).map((tr) => (
                            <div key={tr.code} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                <span className="text-ink-secondary">
                                  {tr.label}
                                </span>
                                <span className="font-semibold text-ink">
                                  {tr.count} дн. · {tr.pct}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-app-elevated overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-amber-500/80"
                                  style={{ width: `${Math.max(8, tr.pct)}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {topMentions.length > 0 && (
                        <div className="pt-2 border-t border-app-line space-y-1.5">
                          <span className="text-[11px] font-medium text-ink-muted block">
                            Топ-3 упоминаний в рационе:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {topMentions.map((m, idx) => (
                              <span
                                key={idx}
                                className="static-pill px-2 py-0.5 text-[10px] border border-app-line bg-app-card text-ink-secondary tabular-nums"
                              >
                                {m.label} ({m.count})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Ритм недели */}
                    <div className="sub-panel p-3.5 space-y-2.5">
                      <span className="text-xs font-semibold text-ink block">
                        Ритм недели
                      </span>
                      <div className="grid grid-cols-7 gap-1.5 items-end pt-1">
                        {weekdayRhythm.map((wd) => {
                          const sleepH = wd.avg_sleep || 0;
                          const heightPct = sleepH
                            ? Math.max(18, Math.min(100, Math.round((sleepH / 9.5) * 100)))
                            : 10;
                          const isLoadedDay = wd.loaded_pct >= 50 && wd.days_count > 0;
                          return (
                            <div
                              key={wd.weekday}
                              className="flex flex-col items-center gap-1"
                              title={
                                wd.days_count > 0
                                  ? `${wd.weekday}: сон ${wd.avg_sleep ?? "—"} ч · нагруженных ${wd.loaded_pct}%`
                                  : `${wd.weekday}: нет записей`
                              }
                            >
                              <span className="text-[9px] text-ink-muted tabular-nums">
                                {wd.avg_sleep ? `${wd.avg_sleep}` : "—"}
                              </span>
                              <div className="h-14 w-full rounded-md bg-app-elevated flex items-end overflow-hidden p-0.5">
                                <div
                                  className={`w-full rounded-sm transition-all ${
                                    wd.days_count === 0
                                      ? "bg-app-line/60"
                                      : isLoadedDay
                                      ? "bg-amber-500/80"
                                      : "bg-brand/80"
                                  }`}
                                  style={{ height: `${heightPct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-medium text-ink-secondary">
                                {wd.weekday}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Сравнение «Прошлый период vs Сейчас» + Сопоставление стресса со сном и питанием */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {comparison?.available && (
                      <div className="sub-panel p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-ink">
                            {comparison.prev_label} → {comparison.curr_label}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 tabular-nums">
                          {Object.entries(comparison.metrics || {}).map(
                            ([k, m]) => (
                              <div
                                key={k}
                                className="rounded-lg bg-app-card border border-app-line px-2.5 py-2 space-y-0.5"
                              >
                                <div className="text-[10px] text-ink-muted">
                                  {m.label}
                                </div>
                                <div className="text-xs font-semibold text-ink">
                                  {m.prev != null ? `${m.prev}${m.unit}` : "—"} →{" "}
                                  <span className="text-brand">
                                    {m.curr != null ? `${m.curr}${m.unit}` : "—"}
                                  </span>
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {correlations?.available && (
                      <div className="sub-panel p-3.5 space-y-2">
                        <span className="text-xs font-semibold text-ink block">
                          Сопоставление: нагруженные vs спокойные дни
                        </span>
                        <div className="space-y-1.5 text-xs text-ink-secondary tabular-nums">
                          {correlations.sleep_loaded_avg != null &&
                            correlations.sleep_calm_avg != null && (
                              <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-2 flex items-center justify-between gap-2">
                                <span>Сон в нагруженные / спокойные:</span>
                                <span className="font-semibold text-ink">
                                  {correlations.sleep_loaded_avg} ч /{" "}
                                  {correlations.sleep_calm_avg} ч
                                </span>
                              </div>
                            )}
                          {correlations.unbalanced_food_loaded_pct != null &&
                            correlations.unbalanced_food_calm_pct != null && (
                              <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-2 flex items-center justify-between gap-2">
                                <span>Сладкое или фастфуд:</span>
                                <span className="font-semibold text-ink">
                                  {correlations.unbalanced_food_loaded_pct}% /{" "}
                                  {correlations.unbalanced_food_calm_pct}%
                                </span>
                              </div>
                            )}
                          {correlations.low_water_loaded_pct != null &&
                            correlations.low_water_calm_pct != null && (
                              <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-2 flex items-center justify-between gap-2">
                                <span>Жидкость менее 1 л:</span>
                                <span className="font-semibold text-ink">
                                  {correlations.low_water_loaded_pct}% /{" "}
                                  {correlations.low_water_calm_pct}%
                                </span>
                              </div>
                            )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Гибрид Код + ИИ: 2–3 спокойные фразы-сопоставления */}
                  {observations.length > 0 && (
                    <div className="rounded-xl border border-brand-border bg-brand-soft/40 p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-brand">
                        Ключевые наблюдения по цифрам периода
                      </div>
                      <ul className="space-y-1.5 text-xs text-ink leading-relaxed">
                        {observations.map((obs, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="text-brand shrink-0">•</span>
                            <span className="whitespace-normal break-words">
                              {cleanUiText(obs, { preserveNewlines: false })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex items-start gap-1.5 pt-1 text-[10px] text-ink-muted leading-snug">
                        <InfoIcon size={12} className="shrink-0 mt-0.5" />
                        <span>{data.external_factors_note}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
