import React from "react";
import { useLang } from "../i18n.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  SlidersIcon,
} from "./Icons.jsx";
import MascotRabbit from "./MascotRabbit.jsx";

function resolveMascotMood(dashboard) {
  const tc = dashboard?.today_checkin;
  if (!tc) return "calm";
  const sh = tc.sleep_hours;
  const st = tc.stress_state;
  const sleepFlags = dashboard?.nlp_flags?.sleep?.flags || [];
  if (
    (typeof sh === "number" && sh > 0 && sh < 6.5) ||
    tc.sleep_quality === "groggy" ||
    sleepFlags.length > 0 ||
    st === "high_stress" ||
    st === "exhaustion"
  ) {
    return "tired";
  }
  const filled = Number(dashboard?.filled_spheres_today || 0);
  if (
    filled >= 3 ||
    (typeof sh === "number" && sh >= 7 && Boolean(tc.activity_level))
  ) {
    return "energetic";
  }
  return "calm";
}

export default function DisciplineBanner({
  profile,
  dashboard,
  onOpenLabsPanel,
  onOpenProfile,
  onAskCoach,
}) {
  const { t, formatDecimal, formatObservationDays } = useLang();
  const rhythmTitle =
    dashboard?.daily_rhythm?.title || t("rhythm.standard.title");
  const observationDays = dashboard?.observation_days ?? profile?.observation_days ?? 0;
  const bmi = profile?.bmi ?? dashboard?.anthropometry?.bmi ?? null;
  const mascotMood = resolveMascotMood(dashboard);

  const dailyFocus = dashboard?.daily_focus || {};
  const focusText = cleanUiText(
    dailyFocus.text || dashboard?.dynamic_goal || "",
    { preserveNewlines: false }
  );
  const factsSummary = cleanUiText(dailyFocus.facts_summary || "", {
    preserveNewlines: false,
  });
  const coachPrompt = cleanUiText(dailyFocus.coach_prompt || "", {
    preserveNewlines: false,
  });

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold tracking-tight text-ink whitespace-normal break-words">
              {profile.first_name}
            </h1>
            {profile.is_demo && (
              <span className="static-pill px-2 py-0.5 text-[10px] font-medium border border-dashed border-app-strong text-ink-muted">
                {t("common.demoData")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                hapticImpact("light");
                onOpenProfile?.();
              }}
              className="tactile-btn inline-flex items-center gap-1 rounded-lg bg-app-subtle hover:bg-brand-soft border border-app-line hover:border-brand-border px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:text-brand"
            >
              <SlidersIcon size={12} />
              <span>
                {t("home.rhythmPrefix")} {rhythmTitle}
              </span>
              <ChevronRightIcon size={12} />
            </button>

            {bmi !== null && (
              <span className="static-pill px-2.5 py-1 text-[11px] border border-app-line text-ink-secondary tabular-nums">
                {t("common.bmiShort")} {formatDecimal(bmi)}{" "}
                {t("common.bmiUnit")}
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0">
          <span className="static-pill px-2.5 py-1 text-xs font-medium border border-app-line bg-app-subtle text-ink-secondary tabular-nums">
            {formatObservationDays(observationDays)}
          </span>
        </div>
      </div>

      <div className="relative pt-6">
        <div className="absolute right-3.5 -top-1.5 z-10">
          <MascotRabbit variant="peek" mood={mascotMood} size={52} />
        </div>

        <div className="sub-panel px-3.5 py-3.5 text-xs text-ink-secondary leading-relaxed space-y-3">
          <div className="space-y-1 pr-12">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-brand">
              {t("home.dailyFocusTitle")}
            </div>
            <p className="text-xs text-ink leading-relaxed whitespace-normal break-words">
              {focusText || t("home.dailyFocusFallback")}
            </p>
            {factsSummary && (
              <div className="text-[11px] text-ink-muted tabular-nums whitespace-normal break-words">
                {t("home.todayFactsPrefix")} {factsSummary}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-app-line/75 flex items-center justify-between gap-2 flex-wrap">
            {onAskCoach && (
              <button
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  onAskCoach(coachPrompt || t("home.askCoachFallback"));
                }}
                className="tactile-btn inline-flex items-center gap-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft/80 border border-brand-border px-3 py-1.5 text-xs font-semibold text-brand"
              >
                <span>{t("home.askCoachBtn")}</span>
                <ArrowRightIcon size={12} />
              </button>
            )}

            {dashboard?.lab_focus?.panel && onOpenLabsPanel && (
              <button
                type="button"
                onClick={() => onOpenLabsPanel(dashboard.lab_focus.panel)}
                className="tactile-btn inline-flex items-center gap-1 rounded-xl bg-app-card hover:bg-app-elevated border border-app-line px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink"
              >
                <span>
                  {t("home.panelBtn", { title: dashboard.lab_focus.panel_title })}
                </span>
                <ChevronRightIcon size={12} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
