import React, { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticSelection } from "../lib/telegram.js";
import {
  ActivitySphereIcon,
  CalmSphereIcon,
  ChartRiskIcon,
  CheckIcon,
  CopyIcon,
  InfoIcon,
  MoonSphereIcon,
  NutritionSphereIcon,
  SparkRuleIcon,
} from "./Icons.jsx";

const PERIOD_TABS = [
  { key: "7", label: "7 дн" },
  { key: "30", label: "30 дн" },
  { key: "90", label: "90 дн" },
  { key: "180", label: "Полгода" },
  { key: "365", label: "Год" },
  { key: "all", label: "Всё время" },
];

// Единая палитра 4 уровней напряжения (шкала, цифры, календарь, ритм недели)
const STRESS_STYLE = {
  calm: {
    label: "Спокойно",
    bg: "bg-green-600",
    dot: "bg-green-600",
    hex: "#16A34A",
    cal: "bg-green-600 text-white border-green-700",
    text: "text-green-700 dark:text-green-400",
  },
  tension: {
    label: "Умеренное напряжение",
    bg: "bg-yellow-400",
    dot: "bg-yellow-400",
    hex: "#EAB308",
    cal: "bg-yellow-400 text-neutral-900 border-yellow-500",
    text: "text-yellow-700 dark:text-yellow-300",
  },
  high_stress: {
    label: "Высокий стресс",
    bg: "bg-orange-600",
    dot: "bg-orange-600",
    hex: "#EA580C",
    cal: "bg-orange-600 text-white border-orange-700",
    text: "text-orange-700 dark:text-orange-400",
  },
  exhaustion: {
    label: "Истощение",
    bg: "bg-red-600",
    dot: "bg-red-600",
    hex: "#DC2626",
    cal: "bg-red-600 text-white border-red-700",
    text: "text-red-700 dark:text-red-400",
  },
  recorded: {
    label: "Без оценки стресса",
    bg: "bg-app-strong",
    dot: "bg-app-strong",
    hex: "#9CA3AF",
    cal: "bg-app-elevated text-ink-secondary border-app-strong",
    text: "text-ink-muted",
  },
  empty: {
    label: "Нет записи",
    bg: "bg-app-line",
    dot: "bg-app-line",
    hex: "#CBD2C9",
    cal: "bg-app-card text-ink-muted border-app-line",
    text: "text-ink-muted",
  },
};

// Единая палитра 3 клинических зон сна
const SLEEP_ZONE_STYLE = {
  normal: {
    label: "Норма (7+ ч)",
    short: "7+ ч",
    bg: "bg-green-600",
    dot: "bg-green-600",
    hex: "#16A34A",
    text: "text-green-700 dark:text-green-400",
  },
  deficit: {
    label: "Недосып (5–6,5 ч)",
    short: "5–6,5 ч",
    bg: "bg-yellow-400",
    dot: "bg-yellow-400",
    hex: "#EAB308",
    text: "text-yellow-700 dark:text-yellow-300",
  },
  critical: {
    label: "Критический недосып (< 5 ч)",
    short: "< 5 ч",
    bg: "bg-red-600",
    dot: "bg-red-600",
    hex: "#DC2626",
    text: "text-red-700 dark:text-red-400",
  },
};

function formatRuNum(val) {
  if (val === null || val === undefined) return "—";
  return String(val).replace(".", ",");
}

function SleepZonesChartSvg({ sparkline }) {
  if (!Array.isArray(sparkline) || sparkline.length === 0) return null;

  const w = 360;
  const h = 112;
  const padLeft = 24;
  const padRight = 10;
  const padTop = 12;
  const padBottom = 20;
  const chartW = w - padLeft - padRight;
  const chartH = h - padTop - padBottom;
  const maxH = 10.0;

  const yForHours = (hrs) => {
    const clamped = Math.max(0, Math.min(maxH, Number(hrs) || 0));
    return padTop + chartH * (1 - clamped / maxH);
  };

  const ref7Y = yForHours(7.0);
  const ref5Y = yForHours(5.0);
  const count = sparkline.length;
  const slotW = chartW / Math.max(count, 1);
  const barW = Math.max(8, Math.min(20, slotW * 0.62));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[116px] overflow-visible"
        role="img"
        aria-label="График длительности сна по дням в трёх зонах"
      >
        {/* Ориентир 7 ч (норма) */}
        <line
          x1={padLeft}
          y1={ref7Y}
          x2={w - padRight}
          y2={ref7Y}
          stroke="#16A34A"
          strokeOpacity="0.45"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text
          x={padLeft - 4}
          y={ref7Y + 3}
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="8.5"
        >
          7 ч
        </text>

        {/* Ориентир 5 ч (граница критического недосыпа) */}
        <line
          x1={padLeft}
          y1={ref5Y}
          x2={w - padRight}
          y2={ref5Y}
          stroke="#DC2626"
          strokeOpacity="0.45"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text
          x={padLeft - 4}
          y={ref5Y + 3}
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="8.5"
        >
          5 ч
        </text>

        {/* Базовая ось */}
        <line
          x1={padLeft}
          y1={padTop + chartH}
          x2={w - padRight}
          y2={padTop + chartH}
          stroke="var(--border-subtle)"
          strokeWidth="1"
        />

        {sparkline.map((pt, idx) => {
          const cx = padLeft + slotW * idx + slotW / 2;
          const topY = yForHours(pt.hours);
          const barH = Math.max(4, padTop + chartH - topY);
          const zoneCfg = SLEEP_ZONE_STYLE[pt.zone] || SLEEP_ZONE_STYLE.normal;
          const showLabel =
            count <= 8 ||
            idx === 0 ||
            idx === count - 1 ||
            idx % Math.ceil(count / 6) === 0;

          return (
            <g key={pt.date}>
              <rect
                x={cx - barW / 2}
                y={topY}
                width={barW}
                height={barH}
                rx="3.5"
                fill={zoneCfg.hex}
              >
                <title>{`${pt.label} (${pt.weekday}): ${formatRuNum(pt.hours)} ч — ${zoneCfg.label}`}</title>
              </rect>
              {count <= 10 && (
                <text
                  x={cx}
                  y={topY - 3}
                  textAnchor="middle"
                  fill="var(--text-secondary)"
                  fontSize="7.8"
                >
                  {formatRuNum(pt.hours)}
                </text>
              )}
              {showLabel && (
                <text
                  x={cx}
                  y={h - 4}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize="8"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function SummaryTab({ lang = "ru", refreshKey = 0, showToast }) {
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
      showToast?.("Итоги периода скопированы");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Буфер обмена недоступен
    }
  }

  const stressBalance = data?.stress_balance || { tracked_days: 0, levels: [] };
  const stressLevels = Array.isArray(stressBalance.levels)
    ? stressBalance.levels
    : [];
  const stressTriggers = Array.isArray(data?.stress_triggers)
    ? data.stress_triggers
    : [];
  const calendarDots = Array.isArray(data?.calendar_dots)
    ? data.calendar_dots
    : [];

  const sleep = data?.sleep || {};
  const sleepZones = Array.isArray(sleep.zones) ? sleep.zones : [];
  const sleepDisruptions = Array.isArray(sleep.disruptions_breakdown)
    ? sleep.disruptions_breakdown
    : [];

  const nutrition = data?.nutrition || {
    days_tracked: 0,
    flags: [],
    hydration: { days_tracked: 0, avg_liters: null, avg_label: "—", levels: [] },
    top_mentions: [],
  };
  const nutritionFlags = Array.isArray(nutrition.flags) ? nutrition.flags : [];
  const hydration = nutrition.hydration || {};
  const topMentions = Array.isArray(nutrition.top_mentions)
    ? nutrition.top_mentions
    : [];

  const activity = data?.activity || {
    days_tracked: 0,
    levels: [],
    workouts_total: 0,
    workout_intensities: [],
  };
  const activityLevels = Array.isArray(activity.levels) ? activity.levels : [];
  const workoutIntensities = Array.isArray(activity.workout_intensities)
    ? activity.workout_intensities
    : [];

  const weekdayRhythm = Array.isArray(data?.weekday_rhythm)
    ? data.weekday_rhythm
    : [];
  const weekdaySummary = data?.weekday_summary || {};
  const keyHighlights = Array.isArray(data?.key_highlights)
    ? data.key_highlights
    : [];

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      {/* Шапка вкладки и переключатель периода */}
      <div className="surface-card p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ChartRiskIcon size={17} className="text-brand shrink-0" />
              <h1 className="text-base font-semibold text-ink">Итоги</h1>
              {data?.data_volume_label && (
                <span className="static-pill px-2.5 py-0.5 text-[11px] border border-app-line text-ink-secondary tabular-nums">
                  {data.data_volume_label}
                </span>
              )}
            </div>
          </div>

          {data?.copy_text && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Скопировать итоги"
              className={`tactile-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs shrink-0 ${
                copied
                  ? "bg-brand-soft border-brand-border text-brand"
                  : "bg-app-subtle hover:bg-app-elevated border-app-line text-ink-secondary hover:text-ink"
              }`}
            >
              {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
              <span>{copied ? "Скопировано" : "Скопировать"}</span>
            </button>
          )}
        </div>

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
                className={`tactile-btn rounded-xl px-3 py-1.5 text-xs font-semibold border tabular-nums ${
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
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="surface-card p-6 text-center text-xs text-ink-muted">
          Загружаем статистику за период…
        </div>
      ) : data && data.actual_data_days === 0 ? (
        <div className="surface-card p-5 space-y-2">
          <div className="text-sm font-semibold text-ink">
            За выбранный период записей пока нет
          </div>
          <p className="text-xs text-ink-secondary leading-relaxed">
            Отмечайте сон, питание, движение и напряжение во вкладке «Главное» —
            после первых записей здесь появятся графики и закономерности.
          </p>
        </div>
      ) : (
        data && (
          <div className="space-y-4">
            {/* ==============================================================
                КАРТОЧКА 1: НАПРЯЖЕНИЕ И БАЛАНС ДНЕЙ (4 УРОВНЯ + КАЛЕНДАРЬ)
               ============================================================== */}
            <section className="surface-card p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <CalmSphereIcon size={16} className="text-brand shrink-0" />
                    <h2 className="text-sm font-semibold text-ink">
                      Напряжение и баланс дней
                    </h2>
                  </div>
                  <p className="text-xs text-ink-muted">
                    Доля дней по 4 уровням напряжения и их распределение по датам
                    в календаре.
                  </p>
                </div>
                <span className="text-xs text-ink-muted tabular-nums">
                  Оценено дней: {stressBalance.tracked_days}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-6 space-y-3">
                  {/* Шкала 4 уровней */}
                  <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-app-elevated border border-app-line">
                    {stressLevels.map((lv) => {
                      if (!lv.pct || lv.pct <= 0) return null;
                      const st = STRESS_STYLE[lv.code] || STRESS_STYLE.calm;
                      return (
                        <div
                          key={lv.code}
                          title={`${lv.label}: ${lv.days} дн. (${lv.pct}%)`}
                          className={`h-full transition-all duration-300 ${st.bg}`}
                          style={{ width: `${lv.pct}%` }}
                        />
                      );
                    })}
                  </div>

                  {/* 4 карточки уровней */}
                  <div className="grid grid-cols-2 gap-2 tabular-nums">
                    {stressLevels.map((lv) => {
                      const st = STRESS_STYLE[lv.code] || STRESS_STYLE.calm;
                      return (
                        <div
                          key={lv.code}
                          className="sub-panel px-3 py-2.5 space-y-1"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`}
                            />
                            <span className="leading-tight whitespace-normal break-words">
                              {lv.label}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-ink">
                            {lv.days} дн.{" "}
                            <span className="text-xs font-medium text-ink-muted">
                              ({lv.pct}%)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Причины напряжения */}
                  {stressTriggers.length > 0 && (
                    <div className="pt-2 border-t border-app-line space-y-2">
                      <div className="text-xs font-semibold text-ink">
                        Частые факторы напряжения
                      </div>
                      <div className="space-y-1.5">
                        {stressTriggers.slice(0, 4).map((tr) => (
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
                                className="h-full rounded-full bg-orange-500"
                                style={{ width: `${Math.max(8, tr.pct)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Календарь наблюдений в тех же 4 цветах */}
                <div className="lg:col-span-6 sub-panel p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">
                      Календарь наблюдений
                    </span>
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      последние {calendarDots.length} дн.
                    </span>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarDots.map((dot) => {
                      const st =
                        STRESS_STYLE[dot.stress_level] || STRESS_STYLE.empty;
                      return (
                        <div
                          key={dot.date}
                          title={`${dot.date} (${dot.weekday}) · ${dot.stress_label}${
                            dot.sleep_hours
                              ? ` · сон ${formatRuNum(dot.sleep_hours)} ч`
                              : ""
                          }`}
                          className={`h-7 rounded-md border flex items-center justify-center text-[11px] font-semibold tabular-nums select-none ${st.cal}`}
                        >
                          {dot.day_num}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[10px] text-ink-muted">
                    {["calm", "tension", "high_stress", "exhaustion"].map(
                      (code) => (
                        <span
                          key={code}
                          className="inline-flex items-center gap-1"
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${STRESS_STYLE[code].dot}`}
                          />
                          <span>{STRESS_STYLE[code].label}</span>
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* ==============================================================
                КАРТОЧКА 2: СОН (3 КЛИНИЧЕСКИЕ ЗОНЫ + 5 КНОПОК СНА)
               ============================================================== */}
            <section className="surface-card p-4 sm:p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <MoonSphereIcon size={16} className="text-brand shrink-0" />
                    <h2 className="text-sm font-semibold text-ink">Сон</h2>
                  </div>
                  <p className="text-xs text-ink-muted">
                    Длительность сна по дням в трёх зонах: норма (7+ ч), недосып
                    (5–6,5 ч) и критический недосып (&lt; 5 ч).
                  </p>
                </div>

                <div className="flex items-center gap-3 text-xs tabular-nums flex-wrap">
                  <span className="text-ink-secondary">
                    Средний:{" "}
                    <strong className="text-ink font-bold">
                      {sleep.avg_hours != null
                        ? `${formatRuNum(sleep.avg_hours)} ч`
                        : "—"}
                    </strong>
                  </span>
                  <span
                    className={`static-pill px-2 py-0.5 text-[11px] font-semibold border ${
                      (sleep.critical_nights || 0) > 0
                        ? "bg-red-600/10 border-red-600/35 text-red-700 dark:text-red-300"
                        : "border-app-line text-ink-secondary"
                    }`}
                  >
                    Критический недосып: {sleep.critical_nights ?? 0} (
                    {sleep.critical_pct ?? 0}%)
                  </span>
                </div>
              </div>

              {sleep.nights_tracked > 0 ? (
                <>
                  <div className="sub-panel p-3.5 space-y-2.5">
                    <SleepZonesChartSvg sparkline={sleep.sparkline} />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 tabular-nums">
                      {sleepZones.map((z) => {
                        const zs =
                          SLEEP_ZONE_STYLE[z.code] || SLEEP_ZONE_STYLE.normal;
                        return (
                          <div
                            key={z.code}
                            className="rounded-lg bg-app-card border border-app-line px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary min-w-0">
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${zs.dot}`}
                              />
                              <span className="leading-tight whitespace-normal break-words">
                                {z.label}
                              </span>
                            </span>
                            <span className="text-xs font-bold text-ink shrink-0">
                              {z.nights} ({z.pct}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Частые сбои по 5 кнопкам сна */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-ink">
                      Особенности сна по отметкам
                    </div>
                    {sleepDisruptions.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Сбои сна не отмечались — «Всё было нормально» (
                        {sleep.ok_chip_nights ?? 0} ноч.).
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2 tabular-nums">
                        {sleepDisruptions.map((item) => (
                          <span
                            key={item.code}
                            className="static-pill px-2.5 py-1 text-xs border border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200 font-medium"
                          >
                            {item.label}: {item.count} ({item.pct}%)
                          </span>
                        ))}
                        {(sleep.ok_chip_nights || 0) > 0 && (
                          <span className="static-pill px-2.5 py-1 text-xs border border-brand-border bg-brand-soft text-brand font-medium">
                            Всё было нормально: {sleep.ok_chip_nights} (
                            {sleep.ok_chip_pct}%)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-ink-muted">
                  Записи о сне за этот период пока не внесены.
                </p>
              )}
            </section>

            {/* ==============================================================
                КАРТОЧКА 3 + КАРТОЧКА 4 В СЕТКЕ 2 КОЛОНКИ НА ПК
               ============================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* КАРТОЧКА 3: ПИТАНИЕ И ЖИДКОСТЬ */}
              <section className="surface-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <NutritionSphereIcon
                        size={16}
                        className="text-brand shrink-0"
                      />
                      <h2 className="text-sm font-semibold text-ink">
                        Питание и жидкость
                      </h2>
                    </div>
                    <p className="text-xs text-ink-muted">
                      Сколько дней в рационе встречались ключевые категории и
                      средний объём жидкости.
                    </p>
                  </div>
                  <span className="static-pill px-2.5 py-0.5 text-[11px] font-semibold border border-brand-border bg-brand-soft text-brand tabular-nums">
                    Жидкость: {hydration.avg_label || "—"}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {nutritionFlags.map((fl) => {
                    const barColor =
                      fl.tone === "positive"
                        ? "bg-green-600"
                        : fl.code === "late_meal"
                        ? "bg-orange-500"
                        : "bg-amber-500";
                    return (
                      <div key={fl.code} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="text-ink-secondary">{fl.label}</span>
                          <span className="font-semibold text-ink">
                            {fl.days} дн. · {fl.pct}%
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-app-elevated overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{
                              width: `${fl.days > 0 ? Math.max(6, fl.pct) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Жидкость по уровням */}
                {Array.isArray(hydration.levels) &&
                  hydration.days_tracked > 0 && (
                    <div className="pt-2.5 border-t border-app-line space-y-2">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-ink">
                          Жидкость по дням
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {hydration.days_tracked} дн.
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 tabular-nums">
                        {hydration.levels.map((lv) => (
                          <div
                            key={lv.code}
                            className="sub-panel px-2 py-2 text-center space-y-0.5"
                          >
                            <div className="text-[10px] text-ink-muted">
                              {lv.label}
                            </div>
                            <div className="text-xs font-bold text-ink">
                              {lv.days}
                            </div>
                            <div className="text-[10px] text-ink-muted">
                              {lv.pct}%
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {topMentions.length > 0 && (
                  <div className="pt-2 border-t border-app-line flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-ink-muted">
                      Частые блюда:
                    </span>
                    {topMentions.map((m, idx) => (
                      <span
                        key={idx}
                        className="static-pill px-2 py-0.5 text-[11px] border border-app-line bg-app-subtle text-ink-secondary tabular-nums"
                      >
                        {m.label} ({m.count})
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* КАРТОЧКА 4: ДВИЖЕНИЕ И ТРЕНИРОВКИ */}
              <section className="surface-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <ActivitySphereIcon
                        size={16}
                        className="text-brand shrink-0"
                      />
                      <h2 className="text-sm font-semibold text-ink">
                        Движение и тренировки
                      </h2>
                    </div>
                    <p className="text-xs text-ink-muted">
                      Распределение дней по 4 уровням активности и число
                      тренировок по интенсивности.
                    </p>
                  </div>
                  <span className="static-pill px-2.5 py-0.5 text-[11px] font-semibold border border-app-line text-ink tabular-nums">
                    Тренировок: {activity.workouts_total ?? 0}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {activityLevels.map((lv) => {
                    const barColor =
                      lv.code === "minimal"
                        ? "bg-orange-500"
                        : lv.code === "short_walk"
                        ? "bg-yellow-500"
                        : "bg-green-600";
                    return (
                      <div key={lv.code} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="text-ink-secondary">{lv.label}</span>
                          <span className="font-semibold text-ink">
                            {lv.days} дн. · {lv.pct}%
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-app-elevated overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{
                              width: `${lv.days > 0 ? Math.max(6, lv.pct) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2.5 border-t border-app-line space-y-2">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-semibold text-ink">
                      Тренировки по интенсивности
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      всего {activity.workouts_total ?? 0}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    {workoutIntensities.map((it) => (
                      <div
                        key={it.code}
                        className="sub-panel px-3 py-2.5 text-center space-y-0.5"
                      >
                        <div className="text-[11px] text-ink-muted">
                          {it.label}
                        </div>
                        <div className="text-base font-bold text-ink">
                          {it.count}
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          {it.pct}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>

            {/* ==============================================================
                КАРТОЧКА 5: РИТМ НЕДЕЛИ (Пн–Вс)
               ============================================================== */}
            <section className="surface-card p-4 sm:p-5 space-y-3.5">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-ink">Ритм недели</h2>
                <p className="text-xs text-ink-muted">
                  Высота столбика — средние часы сна в этот день недели, цвет —
                  преобладающий уровень напряжения.
                </p>
              </div>

              <div className="sub-panel p-4 space-y-3">
                <div className="grid grid-cols-7 gap-2 items-end pt-1">
                  {weekdayRhythm.map((wd) => {
                    const sleepH = wd.avg_sleep || 0;
                    const heightPct =
                      wd.days_count > 0
                        ? Math.max(
                            18,
                            Math.min(100, Math.round((sleepH / 9.5) * 100))
                          )
                        : 10;
                    const st =
                      STRESS_STYLE[wd.dominant_stress] || STRESS_STYLE.empty;
                    return (
                      <div
                        key={wd.weekday}
                        className="flex flex-col items-center gap-1.5"
                        title={
                          wd.days_count > 0
                            ? `${wd.weekday}: средний сон ${
                                wd.avg_sleep != null
                                  ? `${formatRuNum(wd.avg_sleep)} ч`
                                  : "—"
                              } · ${wd.dominant_stress_label} (${wd.days_count} дн.)`
                            : `${wd.weekday}: нет записей`
                        }
                      >
                        <span className="text-[11px] font-medium text-ink-secondary tabular-nums">
                          {wd.avg_sleep != null
                            ? `${formatRuNum(wd.avg_sleep)} ч`
                            : "—"}
                        </span>
                        <div className="h-24 w-full max-w-[44px] rounded-lg bg-app-elevated flex items-end overflow-hidden p-1">
                          <div
                            className={`w-full rounded-md transition-all duration-300 ${st.bg}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-ink">
                          {wd.weekday}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Чёткая легенда высоты и цвета */}
                <div className="pt-2.5 border-t border-app-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span>Высота = средний сон</span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {["calm", "tension", "high_stress", "exhaustion"].map(
                      (code) => (
                        <span
                          key={code}
                          className="inline-flex items-center gap-1"
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${STRESS_STYLE[code].dot}`}
                          />
                          <span>{STRESS_STYLE[code].label}</span>
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>

              {weekdaySummary.line && (
                <p className="text-xs font-medium text-ink">
                  {weekdaySummary.line}
                </p>
              )}
            </section>

            {/* ==============================================================
                ФИНАЛЬНЫЙ БЛОК (КРУПНЫЙ ВИЗУАЛЬНЫЙ АКЦЕНТ): «КЛЮЧЕВЫЕ МОМЕНТЫ»
               ============================================================== */}
            <section className="rounded-2xl border-2 border-brand-border bg-brand-soft p-5 sm:p-6 space-y-3.5 shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-brand text-brand-on flex items-center justify-center shrink-0">
                  <SparkRuleIcon size={16} />
                </div>
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-ink">
                    Ключевые моменты
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    Системные закономерности за выбранный период
                  </p>
                </div>
              </div>

              {keyHighlights.length > 0 ? (
                <ul className="space-y-2.5">
                  {keyHighlights.map((item, idx) => {
                    const dotColor =
                      item.tone === "alert"
                        ? "bg-red-600"
                        : item.tone === "caution"
                        ? "bg-orange-500"
                        : item.tone === "positive"
                        ? "bg-green-600"
                        : "bg-brand";
                    return (
                      <li
                        key={idx}
                        className="rounded-xl bg-app-card border border-app-line px-4 py-3 flex items-start gap-3 text-sm text-ink leading-relaxed"
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1.5 ${dotColor}`}
                          aria-hidden="true"
                        />
                        <span className="whitespace-normal break-words">
                          {cleanUiText(item.text, { preserveNewlines: false })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-xl bg-app-card border border-app-line px-4 py-3 text-xs text-ink-secondary leading-relaxed">
                  Системные закономерности появятся после 3–5 дней наблюдений.
                </div>
              )}

              <div className="flex items-start gap-1.5 pt-1 text-[11px] text-ink-muted leading-snug">
                <InfoIcon size={13} className="shrink-0 mt-0.5" />
                <span>{data.external_factors_note}</span>
              </div>
            </section>
          </div>
        )
      )}
    </div>
  );
}
