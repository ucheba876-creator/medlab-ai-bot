import React from "react";
import { hapticImpact } from "../lib/telegram.js";

const RING_CONFIG = [
  {
    key: "sleep",
    label: "Сон",
    color: "var(--ring-sleep)",
    track: "var(--ring-track-sleep)",
    subtitle: (c) => (c?.sleep_hours ? `${c.sleep_hours} ч` : "Не отмечено"),
  },
  {
    key: "stress",
    label: "Стресс",
    color: "var(--ring-stress)",
    track: "var(--ring-track-stress)",
    subtitle: (c) =>
      c?.stress_level ? `Уровень ${c.stress_level} из 5` : "Не отмечено",
  },
  {
    key: "nutrition",
    label: "Питание",
    color: "var(--ring-nutrition)",
    track: "var(--ring-track-nutrition)",
    subtitle: (c) =>
      c?.water_glasses || c?.meals_tags?.length
        ? `Вода: ${c.water_glasses} ст.`
        : "Не отмечено",
  },
  {
    key: "activity",
    label: "Активность",
    color: "var(--ring-activity)",
    track: "var(--ring-track-activity)",
    subtitle: (c) =>
      c?.activity_done ? `${c.activity_minutes} мин` : "Не отмечено",
  },
];

function SingleRing({ value, color, track }) {
  const size = 64;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
      <svg width={size} height={size} className="-rotate-90">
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
      <span className="absolute text-sm font-bold text-ink tabular-nums">
        {clamped}
      </span>
    </div>
  );
}

export default function HealthRings({ rings, todayCheckin, onSelectSphere }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-sm font-semibold text-ink">Четыре сферы дня</h2>
        <span className="text-xs text-ink-muted">Нажмите для отметки</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {RING_CONFIG.map((cfg) => {
          const val = rings?.[cfg.key] ?? 0;
          return (
            <button
              key={cfg.key}
              type="button"
              onClick={() => {
                hapticImpact("light");
                onSelectSphere(cfg.key);
              }}
              className="surface-card tactile-btn flex items-center gap-3 hover:border-app-strong p-3.5 text-left"
            >
              <SingleRing value={val} color={cfg.color} track={cfg.track} />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink truncate">
                  {cfg.label}
                </div>
                <div className="text-xs text-ink-secondary truncate mt-0.5 tabular-nums">
                  {cfg.subtitle(todayCheckin)}
                </div>
                <div
                  className="text-[11px] font-semibold mt-1.5"
                  style={{ color: cfg.color }}
                >
                  {val > 0 ? "Изменить" : "Отметить"}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
