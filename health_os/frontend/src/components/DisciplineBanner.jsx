import React, { useState } from "react";
import { cleanUiText } from "../lib/cleanText.js";
import MascotRabbit from "./MascotRabbit.jsx";
import StreakFlame from "./StreakFlame.jsx";

const TEMP_STYLES = {
  warm: {
    dot: "bg-brand",
    pill: "bg-brand-soft border-brand-border text-brand",
    bar: "bg-brand",
    reaction: "В тонусе",
  },
  cooling: {
    dot: "bg-amber-500",
    pill: "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300",
    bar: "bg-amber-500",
    reaction: "Пора размяться",
  },
  almost_cold: {
    dot: "bg-slate-400",
    pill: "bg-app-subtle border-app-line text-ink-secondary",
    bar: "bg-slate-400",
    reaction: "Жду отметку",
  },
  cold: {
    dot: "bg-slate-400",
    pill: "bg-app-subtle border-app-line text-ink-secondary",
    bar: "bg-slate-400",
    reaction: "Начнём легко",
  },
};

function resolveHomeMascotState(dashboard) {
  const tempStatus = dashboard?.badge_temperature?.status || "warm";
  if (
    tempStatus === "cooling" ||
    tempStatus === "almost_cold" ||
    tempStatus === "cold"
  ) {
    return "cooling";
  }

  const sleepHours = dashboard?.today_checkin?.sleep_hours;
  if (typeof sleepHours === "number" && sleepHours > 0 && sleepHours < 6.5) {
    return "sleepy";
  }

  try {
    const tz = dashboard?.timezone || "Asia/Almaty";
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: tz,
    }).format(new Date());
    const hour = Number(hourStr);
    if (Number.isFinite(hour) && (hour >= 22 || hour < 6)) {
      return "sleepy";
    }
  } catch {
    // Оставляем базовое состояние при нестандартном часовом поясе
  }

  return "idle";
}

export default function DisciplineBanner({
  profile,
  dashboard,
  celebrateSignal = 0,
  onOpenLabsPanel,
}) {
  const [showBubble, setShowBubble] = useState(false);

  const temp = dashboard?.badge_temperature || {
    status: "warm",
    label: "Активный ритм",
    message: "",
  };
  const style = TEMP_STYLES[temp.status] || TEMP_STYLES.warm;
  const xp = dashboard?.xp_14d ?? 0;
  const rank = dashboard?.rank || {
    title: "Старт привычки",
    next_threshold: 100,
  };
  const progressPct = rank.next_threshold
    ? Math.min(100, Math.round((xp / rank.next_threshold) * 100))
    : 100;

  const mascotState = resolveHomeMascotState(dashboard);
  const goalText = cleanUiText(dashboard?.dynamic_goal || "", {
    preserveNewlines: false,
  });
  const tempMessage = cleanUiText(temp.message || "", {
    preserveNewlines: false,
  });

  function handleRabbitTap() {
    setShowBubble(true);
    setTimeout(() => setShowBubble(false), 1600);
  }

  return (
    <section className="space-y-3.5">
      {/* Главная карточка дня с выглядывающим кроликом и многоуровневым огоньком стрика */}
      <div className="surface-card p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold tracking-tight text-ink truncate">
                {profile.first_name}
              </h1>
              {profile.is_demo && (
                <span className="rounded-md bg-app-subtle border border-app-line px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                  Демо
                </span>
              )}
            </div>
            <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
              {dashboard.date} · {dashboard.timezone}
            </p>
            <div className="inline-flex items-center gap-1.5 mt-2">
              <span className={`w-2 h-2 rounded-full ${style.dot}`} />
              <span className="text-xs font-medium text-ink-secondary">
                {cleanUiText(temp.label, { preserveNewlines: false })}
              </span>
            </div>
          </div>

          <div className="text-right shrink-0 pl-2">
            <div className="text-[11px] font-medium text-ink-muted">
              Индекс дня
            </div>
            <div className="text-3xl font-bold text-brand leading-none mt-1 tabular-nums">
              {dashboard.health_index}
              <span className="text-xs font-normal text-ink-muted">/100</span>
            </div>
          </div>
        </div>

        {/* Ориентир дня, из-за правого верхнего края которого выглядывает белый кролик */}
        <div className="relative pt-7">
          <div className="absolute right-3 -top-1.5 z-10 flex items-center gap-1.5">
            {showBubble && (
              <span className="rounded-full bg-app-card border border-brand-border px-2.5 py-0.5 text-[10px] font-semibold text-brand shadow-sm animate-fade-in">
                {mascotState === "sleepy" ? "Спокойный режим" : style.reaction}
              </span>
            )}
            <MascotRabbit
              variant="peek"
              state={mascotState}
              size={58}
              celebrateSignal={celebrateSignal}
              onTap={handleRabbitTap}
            />
          </div>

          <div className="sub-panel px-3.5 py-3 text-xs text-ink-secondary leading-relaxed space-y-2">
            <div>
              <span className="font-semibold text-brand">Фокус дня: </span>
              {goalText || "Отметьте сон и самочувствие в удобном темпе."}
            </div>
            {dashboard?.lab_focus?.panel && onOpenLabsPanel && (
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-app-line/75">
                <span className="text-[11px] text-ink-muted truncate">
                  Учтена панель «{dashboard.lab_focus.panel_title}»
                </span>
                <button
                  type="button"
                  onClick={() => onOpenLabsPanel(dashboard.lab_focus.panel)}
                  className="tactile-btn shrink-0 rounded-lg bg-app-card hover:bg-app-elevated border border-app-line px-2.5 py-1 text-[11px] font-semibold text-brand"
                >
                  К анализам →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Анимированный многоуровневый огонёк серии */}
        <StreakFlame
          streakDays={dashboard.streak_days}
          sleepStreakDays={dashboard.sleep_streak_days}
          badges={dashboard.badges || []}
        />
      </div>

      {/* Ранг дисциплины: скользящее окно 14 дней XP */}
      <div className="surface-card p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-ink">
                {rank.title}
              </span>
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${style.pill}`}
              >
                {cleanUiText(temp.label, { preserveNewlines: false })}
              </span>
            </div>
            {tempMessage && (
              <p className="text-xs text-ink-secondary mt-1 leading-snug">
                {tempMessage}
              </p>
            )}
          </div>

          <div className="text-right shrink-0 tabular-nums">
            <div className="text-sm font-bold text-ink">{xp} XP</div>
            <div className="text-[11px] text-ink-muted">за 14 дней</div>
          </div>
        </div>

        <div>
          <div className="h-1.5 w-full rounded-full bg-app-subtle border border-app-line/70 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {rank.next_threshold && (
            <div className="flex justify-between text-[11px] text-ink-muted mt-1.5 tabular-nums">
              <span>Скользящее окно 14 дней</span>
              <span>
                До следующего уровня: {Math.max(0, rank.next_threshold - xp)} XP
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
