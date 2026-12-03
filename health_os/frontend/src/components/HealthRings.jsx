import React from "react";
import { hapticImpact } from "../lib/telegram.js";

const RING_CONFIG = [
  {
    key: "sleep",
    label: "Сон",
    color: "#818cf8", // indigo-400
    track: "rgba(129, 140, 248, 0.16)",
    subtitle: (c) => (c?.sleep_hours ? `${c.sleep_hours} ч` : "Отметить"),
  },
  {
    key: "stress",
    label: "Стресс",
    color: "#38bdf8", // sky-400
    track: "rgba(56, 189, 248, 0.16)",
    subtitle: (c) => (c?.stress_level ? `Уровень ${c.stress_level}/5` : "Оценить"),
  },
  {
    key: "nutrition",
    label: "Питание",
    color: "#34d399", // emerald-400
    track: "rgba(52, 211, 153, 0.16)",
    subtitle: (c) =>
      c?.water_glasses || c?.meals_tags?.length
        ? `Вода: ${c.water_glasses} ст.`
        : "Отметить",
  },
  {
    key: "activity",
    label: "Активность",
    color: "#fbbf24", // amber-400
    track: "rgba(251, 191, 36, 0.16)",
    subtitle: (c) => (c?.activity_done ? `${c.activity_minutes} мин` : "Карточки"),
  },
];

function SingleRing({ value, color, track }) {
  const size = 68;
  const stroke = 6.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-[68px] h-[68px] flex items-center justify-center shrink-0">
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
      <span className="absolute text-sm font-bold text-white">{clamped}</span>
    </div>
  );
}

export default function HealthRings({ rings, todayCheckin, onSelectSphere }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-sm font-semibold text-white">4 сферы дня</h2>
        <span className="text-[11px] text-slate-400">Нажми на кольцо для отметки</span>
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
              className="group flex items-center gap-3 rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 active:scale-[0.97] transition-all p-3 text-left"
            >
              <SingleRing value={val} color={cfg.color} track={cfg.track} />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{cfg.label}</div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {cfg.subtitle(todayCheckin)}
                </div>
                <div
                  className="text-[10px] font-medium mt-1.5"
                  style={{ color: cfg.color }}
                >
                  {val > 0 ? "Обновить →" : "+ Отметить"}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
