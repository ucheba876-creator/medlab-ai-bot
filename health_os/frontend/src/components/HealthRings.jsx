import React from "react";
import { useLang } from "../i18n.js";
import { hapticImpact } from "../lib/telegram.js";
import {
  ActivitySphereIcon,
  CalmSphereIcon,
  CheckIcon,
  ChevronRightIcon,
  MoonSphereIcon,
  NutritionSphereIcon,
} from "./Icons.jsx";

function buildSleepDetail(checkin, t) {
  if (!checkin?.sleep_hours) return t("rings.sleepEmpty");
  const labels = Array.isArray(checkin.sleep_tags_labels)
    ? checkin.sleep_tags_labels.filter(Boolean)
    : [];
  if (labels.length > 0) return labels.join(" · ");
  if (checkin.sleep_quality === "normal") return t("rings.sleepNormal");
  return checkin.sleep_quality_label || t("rings.recorded");
}

function buildNutritionDetail(checkin, t) {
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
    return t("rings.nutritionFluidOnly");
  }
  return t("rings.nutritionEmpty");
}

function buildActivityDetail(checkin, t, lang) {
  const steps = Number(checkin?.activity_steps || 0);
  const note = (checkin?.activity_note || "").trim();
  const parts = [];
  if (steps > 0) {
    const numStr = steps.toLocaleString(lang === "en" ? "en-US" : "ru-RU");
    parts.push(`${numStr} ${t("common.stepsShort")}`);
  }
  if (
    note &&
    note !== checkin?.activity_level_label &&
    note !== "Движение за день"
  ) {
    parts.push(note.length > 44 ? `${note.slice(0, 44)}…` : note);
  }
  if (parts.length > 0) return parts.join(" · ");
  if (checkin?.activity_level) return t("rings.activityRecorded");
  return t("rings.activityEmpty");
}

function buildStressDetail(checkin, t) {
  const note = (checkin?.stress_note || "").trim();
  if (note) {
    return note.length > 50 ? `${note.slice(0, 50)}…` : note;
  }
  if (checkin?.stress_state) return t("rings.stressRecorded");
  return t("rings.stressEmpty");
}

const CONTEXT_CARDS = [
  {
    key: "sleep",
    labelKey: "rings.sleep",
    Icon: MoonSphereIcon,
    accent: "var(--ring-sleep)",
    detail: (c, t) => buildSleepDetail(c, t),
  },
  {
    key: "nutrition",
    labelKey: "rings.nutrition",
    Icon: NutritionSphereIcon,
    accent: "var(--ring-nutrition)",
    detail: (c, t) => buildNutritionDetail(c, t),
  },
  {
    key: "activity",
    labelKey: "rings.activity",
    Icon: ActivitySphereIcon,
    accent: "var(--ring-activity)",
    detail: (c, t, lang) => buildActivityDetail(c, t, lang),
  },
  {
    key: "stress",
    labelKey: "rings.stress",
    Icon: CalmSphereIcon,
    accent: "var(--ring-stress)",
    detail: (c, t) => buildStressDetail(c, t),
  },
];

export default function HealthRings({
  sphereFacts,
  todayCheckin,
  filledCount = 0,
  allSpheresCompleted = false,
  onSelectSphere,
}) {
  const { lang, t } = useLang();

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-ink">{t("rings.title")}</h2>
        {allSpheresCompleted ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-brand select-none">
            <CheckIcon size={13} />
            <span>{t("rings.allFilled")}</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted tabular-nums select-none">
            {t("rings.filledCount", { count: filledCount })}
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
                    {t(cfg.labelKey)}
                  </span>
                </div>

                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand shrink-0">
                  <span>{isFilled ? t("common.edit") : t("common.record")}</span>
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
                  {cfg.detail(todayCheckin, t, lang)}
                </div>
                {cfg.key === "nutrition" &&
                  Array.isArray(todayCheckin?.unrecognized_nutrition_items) &&
                  todayCheckin.unrecognized_nutrition_items.length > 0 && (
                    <div className="text-[10px] text-amber-800 dark:text-amber-300 leading-snug whitespace-normal break-words">
                      {t("rings.unrecognizedPrefix")} «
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
