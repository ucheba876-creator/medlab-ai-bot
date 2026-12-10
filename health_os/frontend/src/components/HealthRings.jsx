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

function buildSleepDetail(checkin) {
  if (!checkin?.sleep_hours) return "Нажмите, чтобы отметить длительность";
  const labels = Array.isArray(checkin.sleep_tags_labels)
    ? checkin.sleep_tags_labels.filter(Boolean)
    : [];
  if (labels.length > 0) return labels.join(" · ");
  if (checkin.sleep_quality === "normal") return "Всё было нормально";
  return checkin.sleep_quality_label || "Записано";
}

function buildNutritionDetail(checkin) {
  const entries = Array.isArray(checkin?.nutrition_entries)
    ? checkin.nutrition_entries.filter(Boolean)
    : [];
  const txt =
    entries.length > 0
      ? entries.join(" · ")
      : (checkin?.nutrition_text || "").trim();
  if (txt) {
    return txt.length > 54 ? `${txt.slice(0, 54)}…` : txt;
  }
  if (checkin?.hydration_label) {
    return "Жидкость отмечена · рацион не записан";
  }
  return "Нажмите, чтобы записать еду и воду";
}

function buildActivityDetail(checkin) {
  const steps = Number(checkin?.activity_steps || 0);
  const note = (checkin?.activity_note || "").trim();
  const parts = [];
  if (steps > 0) {
    parts.push(`${steps.toLocaleString("ru-RU")} шаг.`);
  }
  if (
    note &&
    note !== checkin?.activity_level_label &&
    note !== "Движение за день"
  ) {
    parts.push(note.length > 44 ? `${note.slice(0, 44)}…` : note);
  }
  if (parts.length > 0) return parts.join(" · ");
  if (checkin?.activity_level) return "Отмечено за сегодня";
  return "Нажмите, чтобы выбрать уровень нагрузки";
}

function buildStressDetail(checkin) {
  const note = (checkin?.stress_note || "").trim();
  if (note) {
    return note.length > 50 ? `${note.slice(0, 50)}…` : note;
  }
  if (checkin?.stress_state) return "Отмечено за сегодня";
  return "Нажмите, чтобы отметить состояние";
}

const CONTEXT_CARDS = [
  {
    key: "sleep",
    label: "Сон",
    Icon: MoonSphereIcon,
    accent: "var(--ring-sleep)",
    detail: (c) => buildSleepDetail(c),
  },
  {
    key: "nutrition",
    label: "Питание",
    Icon: NutritionSphereIcon,
    accent: "var(--ring-nutrition)",
    detail: (c) => buildNutritionDetail(c),
  },
  {
    key: "activity",
    label: "Движение",
    Icon: ActivitySphereIcon,
    accent: "var(--ring-activity)",
    detail: (c) => buildActivityDetail(c),
  },
  {
    key: "stress",
    label: "Стресс",
    Icon: CalmSphereIcon,
    accent: "var(--ring-stress)",
    detail: (c) => buildStressDetail(c),
  },
];

export default function HealthRings({
  sphereFacts,
  todayCheckin,
  nlpFlags,
  filledCount = 0,
  allSpheresCompleted = false,
  onSelectSphere,
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-ink">Контекст дня</h2>
        {allSpheresCompleted ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-brand select-none">
            <CheckIcon size={13} />
            <span>Все 4 карточки заполнены</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted tabular-nums select-none">
            Заполнено: {filledCount} из 4
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {CONTEXT_CARDS.map((cfg) => {
          const fact = sphereFacts?.[cfg.key] || "—";
          const isFilled = fact !== "—";
          const SphereIcon = cfg.Icon;

          return (
            <button
              key={cfg.key}
              type="button"
              onClick={() => {
                hapticImpact("light");
                onSelectSphere(cfg.key);
              }}
              className="interactive-card p-3.5 text-left flex flex-col justify-between gap-2 min-h-[108px]"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="inline-flex items-center gap-1.5 min-w-0">
                  <span style={{ color: cfg.accent }} className="shrink-0">
                    <SphereIcon size={14} />
                  </span>
                  <span className="text-xs font-semibold text-ink-secondary">
                    {cfg.label}
                  </span>
                </div>

                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand shrink-0">
                  <span>{isFilled ? "Изменить" : "Записать"}</span>
                  <ChevronRightIcon size={12} />
                </span>
              </div>

              <div className="space-y-1 w-full">
                <div
                  className={`text-sm font-bold leading-snug tabular-nums whitespace-normal break-words ${
                    isFilled ? "text-ink" : "text-ink-muted"
                  }`}
                >
                  {fact}
                </div>
                <div className="text-[11px] text-ink-muted leading-snug whitespace-normal break-words">
                  {cfg.detail(todayCheckin, nlpFlags)}
                </div>
                {cfg.key === "nutrition" &&
                  Array.isArray(todayCheckin?.unrecognized_nutrition_items) &&
                  todayCheckin.unrecognized_nutrition_items.length > 0 && (
                    <div className="text-[10px] text-amber-800 dark:text-amber-300 leading-snug whitespace-normal break-words">
                      Не распознано: «
                      {todayCheckin.unrecognized_nutrition_items.join("», «")}»
                    </div>
                  )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
