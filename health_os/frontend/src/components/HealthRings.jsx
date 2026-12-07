import React from "react";
import { hapticImpact } from "../lib/telegram.js";
import {
  ActivitySphereIcon,
  CalmSphereIcon,
  CheckIcon,
  ChevronRightIcon,
  MoonSphereIcon,
  NutritionSphereIcon,
} from "./Icons.jsx";

function formatActivitySubtitle(checkin, dailyRhythm) {
  const min = Number(checkin?.activity_minutes || 0);
  const steps = Number(checkin?.activity_steps || 0);
  const targetMin = Number(dailyRhythm?.activity_target_minutes || 30);

  if (!checkin?.activity_done && min === 0 && steps === 0) {
    return `Цель: ${targetMin} мин`;
  }
  if (min > 0 && steps > 0) {
    return `${min} мин · ${steps.toLocaleString("ru-RU")} шаг.`;
  }
  if (steps > 0) {
    return `${steps.toLocaleString("ru-RU")} шагов`;
  }
  return `${min} из ${targetMin} мин`;
}

function formatSleepSubtitle(checkin) {
  if (!checkin?.sleep_hours) return "Не отмечено";
  const qLabel = checkin.sleep_quality_label || "";
  return qLabel
    ? `${checkin.sleep_hours} ч · ${qLabel}`
    : `${checkin.sleep_hours} ч`;
}

const RING_CONFIG = [
  {
    key: "sleep",
    label: "Сон",
    Icon: MoonSphereIcon,
    color: "var(--ring-sleep)",
    track: "var(--ring-track-sleep)",
    subtitle: (c) => formatSleepSubtitle(c),
  },
  {
    key: "stress",
    label: "Спокойствие",
    Icon: CalmSphereIcon,
    color: "var(--ring-stress)",
    track: "var(--ring-track-stress)",
    subtitle: (c) =>
      c?.stress_level ? `Напряжение ${c.stress_level} из 5` : "Не отмечено",
  },
  {
    key: "nutrition",
    label: "Питание и вода",
    Icon: NutritionSphereIcon,
    color: "var(--ring-nutrition)",
    track: "var(--ring-track-nutrition)",
    subtitle: (c, rhythm) => {
      const targetWater = rhythm?.water_target_glasses || 6;
      return c?.water_glasses || c?.meals_tags?.length
        ? `Вода: ${c.water_glasses}/${targetWater} ст.`
        : "Не отмечено";
    },
  },
  {
    key: "activity",
    label: "Движение",
    Icon: ActivitySphereIcon,
    color: "var(--ring-activity)",
    track: "var(--ring-track-activity)",
    subtitle: (c, rhythm) => formatActivitySubtitle(c, rhythm),
  },
];

function SingleRing({ value, color, track }) {
  const size = 56;
  const stroke = 5.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="ring-progress"
        />
      </svg>
      <span className="absolute text-xs font-bold text-ink tabular-nums">
        {clamped}
      </span>
    </div>
  );
}

export default function HealthRings({
  rings,
  todayCheckin,
  dailyRhythm,
  allSpheresCompleted = false,
  onSelectSphere,
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-ink">Четыре сферы дня</h2>
        {allSpheresCompleted ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-brand select-none">
            <CheckIcon size={13} />
            <span>Все 4 сферы заполнены</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted select-none">
            Нажмите на карточку для отметки
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {RING_CONFIG.map((cfg) => {
          const val = rings?.[cfg.key] ?? 0;
          const SphereIcon = cfg.Icon;
          return (
            <button
              key={cfg.key}
              type="button"
              onClick={() => {
                hapticImpact("light");
                onSelectSphere(cfg.key);
              }}
              className="interactive-card p-3.5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-center justify-between sm:justify-start gap-2.5 w-full sm:w-auto">
                <SingleRing value={val} color={cfg.color} track={cfg.track} />
                <span
                  className="sm:hidden inline-flex items-center gap-1 rounded-lg bg-app-subtle border border-app-line px-2 py-1 text-[11px] font-semibold"
                  style={{ color: cfg.color }}
                >
                  <span>{val > 0 ? "Изменить" : "Отметить"}</span>
                  <ChevronRightIcon size={12} />
                </span>
              </div>

              <div className="min-w-0 flex-1 w-full">
                <div className="flex items-center gap-1.5">
                  <span style={{ color: cfg.color }} className="shrink-0">
                    <SphereIcon size={14} />
                  </span>
                  <span className="text-sm font-semibold text-ink leading-snug whitespace-normal break-words">
                    {cfg.label}
                  </span>
                </div>
                <div className="text-xs text-ink-secondary mt-0.5 tabular-nums leading-snug whitespace-normal break-words">
                  {cfg.subtitle(todayCheckin, dailyRhythm)}
                </div>
                <div
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold mt-1.5"
                  style={{ color: cfg.color }}
                >
                  <span>{val > 0 ? "Изменить" : "Отметить"}</span>
                  <ChevronRightIcon size={12} />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
