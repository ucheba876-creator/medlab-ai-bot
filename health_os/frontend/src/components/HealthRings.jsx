import React from "react";
import { hapticImpact } from "../lib/telegram.js";

const RING_CONFIG = [
  {
    key: "sleep",
    label: "Сон",
    color: "#5B6B9C",
    track: "#ECEFF6",
    subtitle: (c) => (c?.sleep_hours ? `${c.sleep_hours} ч` : "Не отмечено"),
  },
  {
    key: "stress",
    label: "Стресс",
    color: "#3B82A0",
    track: "#E9F2F6",
    subtitle: (c) =>
      c?.stress_level ? `Уровень ${c.stress_level} из 5` : "Не отмечено",
  },
  {
    key: "nutrition",
    label: "Питание",
    color: "#0F766E",
    track: "#E5F3F1",
    subtitle: (c) =>
      c?.water_glasses || c?.meals_tags?.length
        ? `Вода: ${c.water_glasses} ст.`
        : "Не отмечено",
  },
  {
    key: "activity",
    label: "Активность",
    color: "#C27838",
    track: "#F7EFE6",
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
      <span className="absolute text-sm font-semibold text-slate-900 tabular-nums">
        {clamped}
      </span>
    </div>
  );
}

export default function HealthRings({ rings, todayCheckin, onSelectSphere }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-sm font-semibold text-slate-900">Четыре сферы дня</h2>
        <span className="text-xs text-slate-500">Нажмите для отметки</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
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
              className="surface-card tactile-btn flex items-center gap-3 hover:border-slate-300 p-3 text-left"
            >
              <SingleRing value={val} color={cfg.color} track={cfg.track} />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {cfg.label}
                </div>
                <div className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                  {cfg.subtitle(todayCheckin)}
                </div>
                <div
                  className="text-[11px] font-medium mt-1.5"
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
