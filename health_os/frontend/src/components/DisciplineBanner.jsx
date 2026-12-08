import React from "react";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  InfoIcon,
  SlidersIcon,
} from "./Icons.jsx";
import MascotRabbit from "./MascotRabbit.jsx";

function formatObservationDays(days) {
  const n = Math.max(0, Number(days) || 0);
  const mod100 = n % 100;
  const mod10 = n % 10;
  let word = "дней наблюдений";
  if (mod100 < 11 || mod100 > 14) {
    if (mod10 === 1) word = "день наблюдений";
    else if (mod10 >= 2 && mod10 <= 4) word = "дня наблюдений";
  }
  return `${n} ${word}`;
}

export default function DisciplineBanner({
  profile,
  dashboard,
  onOpenLabsPanel,
  onOpenProfile,
  onAskCoach,
  onClarifyNutrition,
}) {
  const rhythmTitle = dashboard?.daily_rhythm?.title || "Стандартный";
  const observationDays = dashboard?.observation_days ?? profile?.observation_days ?? 0;
  const bmi = profile?.bmi ?? dashboard?.anthropometry?.bmi ?? null;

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
  const needsClarification = Boolean(
    dailyFocus.needs_nutrition_clarification ||
      dashboard?.nlp_flags?.nutrition?.needs_clarification
  );

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4">
      {/* Сдержанная шапка: имя, антропометрия/ритм и компактный счётчик «Дни наблюдений» */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold tracking-tight text-ink whitespace-normal break-words">
              {profile.first_name}
            </h1>
            {profile.is_demo && (
              <span className="static-pill px-2 py-0.5 text-[10px] font-medium border border-dashed border-app-strong text-ink-muted">
                Демо-данные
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
              <span>Ритм: {rhythmTitle}</span>
              <ChevronRightIcon size={12} />
            </button>

            {bmi !== null && (
              <span className="static-pill px-2.5 py-1 text-[11px] border border-app-line text-ink-secondary tabular-nums">
                ИМТ {String(bmi).replace(".", ",")} кг/м²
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

      {/* Блок «Вывод / Фокус дня» с мгновенным пересчётом по отметкам и анализам */}
      <div className="relative pt-6">
        <div className="absolute right-3.5 -top-1.5 z-10">
          <MascotRabbit variant="peek" size={52} />
        </div>

        <div className="sub-panel px-3.5 py-3.5 text-xs text-ink-secondary leading-relaxed space-y-3">
          <div className="space-y-1 pr-12">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-brand">
              Вывод / Фокус дня
            </div>
            <p className="text-xs text-ink leading-relaxed whitespace-normal break-words">
              {focusText ||
                "Заполните любую карточку «Контекста дня» ниже — ориентир обновится сразу."}
            </p>
            {factsSummary && (
              <div className="text-[11px] text-ink-muted tabular-nums whitespace-normal break-words">
                Учтено за сегодня: {factsSummary}
              </div>
            )}
          </div>

          {needsClarification && (
            <div className="rounded-xl bg-app-card border border-app-line px-3 py-2.5 flex items-start justify-between gap-2.5 flex-wrap">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <InfoIcon size={14} className="shrink-0 mt-0.5 text-brand" />
                <span className="text-[11px] text-ink-secondary leading-snug whitespace-normal break-words">
                  Запись о питании получилась общей — уточните, что это за блюдо
                  или какие продукты внутри, чтобы мы не додумывали состав.
                </span>
              </div>
              {onClarifyNutrition && (
                <button
                  type="button"
                  onClick={() => {
                    hapticImpact("light");
                    onClarifyNutrition();
                  }}
                  className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] text-brand shrink-0"
                >
                  Уточнить блюдо
                </button>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-app-line/75 flex items-center justify-between gap-2 flex-wrap">
            {onAskCoach && (
              <button
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  onAskCoach(
                    coachPrompt ||
                      "Подскажи спокойный план на остаток дня с учётом моих отметок и анализов."
                  );
                }}
                className="tactile-btn inline-flex items-center gap-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft/80 border border-brand-border px-3 py-1.5 text-xs font-semibold text-brand"
              >
                <span>Обсудить с ИИ-Ассистентом</span>
                <ArrowRightIcon size={12} />
              </button>
            )}

            {dashboard?.lab_focus?.panel && onOpenLabsPanel && (
              <button
                type="button"
                onClick={() => onOpenLabsPanel(dashboard.lab_focus.panel)}
                className="tactile-btn inline-flex items-center gap-1 rounded-xl bg-app-card hover:bg-app-elevated border border-app-line px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink"
              >
                <span>Панель «{dashboard.lab_focus.panel_title}»</span>
                <ChevronRightIcon size={12} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
