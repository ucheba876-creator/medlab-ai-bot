import React, { useState } from "react";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact } from "../lib/telegram.js";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  SlidersIcon,
} from "./Icons.jsx";
import MascotRabbit from "./MascotRabbit.jsx";
import StreakFlame from "./StreakFlame.jsx";

const REGULARITY_STYLES = {
  warm: {
    dot: "bg-brand",
    bar: "bg-brand",
    fallbackLabel: "На пике",
    reaction: "На пике",
  },
  cooling: {
    dot: "bg-amber-500",
    bar: "bg-amber-500",
    fallbackLabel: "Импульс слабеет",
    reaction: "Начнём с одной сферы",
  },
  almost_cold: {
    dot: "bg-orange-500",
    bar: "bg-orange-500",
    fallbackLabel: "Почти угас",
    reaction: "Вернём темп за полминуты",
  },
  cold: {
    dot: "bg-slate-400",
    bar: "bg-slate-400",
    fallbackLabel: "Ждёт искры",
    reaction: "Ждёт искры",
  },
};

const RANK_LADDER = [
  { code: "starter", title: "Начальный шаг", threshold: 0 },
  { code: "steady", title: "Уверенный темп", threshold: 80 },
  { code: "strong", title: "Высокий тонус", threshold: 200 },
  { code: "iron", title: "Эталон дисциплины", threshold: 350 },
];

const RANK_BY_CODE = {
  starter: "Начальный шаг",
  steady: "Уверенный темп",
  strong: "Высокий тонус",
  iron: "Эталон дисциплины",
};

function resolveRegularityLabel(temp, fallback) {
  if (temp?.status && REGULARITY_STYLES[temp.status]) {
    return REGULARITY_STYLES[temp.status].fallbackLabel;
  }
  const cleaned = cleanUiText(temp?.label || "", { preserveNewlines: false });
  return cleaned || fallback;
}

function resolveRankTitle(rank) {
  if (rank?.code && RANK_BY_CODE[rank.code]) {
    return RANK_BY_CODE[rank.code];
  }
  const cleaned = cleanUiText(rank?.title || "", { preserveNewlines: false });
  if (RANK_LADDER.some((r) => r.title === cleaned)) {
    return cleaned;
  }
  return "Начальный шаг";
}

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
  onOpenProfile,
}) {
  const [showBubble, setShowBubble] = useState(false);
  const [showRegularityDetails, setShowRegularityDetails] = useState(false);

  const temp = dashboard?.badge_temperature || {
    status: "warm",
    label: "На пике",
    message: "",
  };
  const style = REGULARITY_STYLES[temp.status] || REGULARITY_STYLES.warm;
  const regularityLabel = resolveRegularityLabel(temp, style.fallbackLabel);

  const xp = dashboard?.xp_14d ?? 0;
  const xpToday = dashboard?.xp_today ?? 0;
  const rank = dashboard?.rank || {
    code: "starter",
    title: "Начальный шаг",
    next_threshold: 80,
  };
  const rankTitle = resolveRankTitle(rank);
  const rhythmTitle = dashboard?.daily_rhythm?.title || "Стандартный";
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
    <section className="surface-card p-4 sm:p-5 space-y-4">
      {/* Шапка: имя + статус регулярности слева, понятный «Баланс дня» справа */}
      <div className="flex items-start justify-between gap-3">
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
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
              <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
              <span>{regularityLabel}</span>
            </span>
            <span className="text-ink-muted text-xs">·</span>
            <button
              type="button"
              onClick={() => {
                hapticImpact("light");
                onOpenProfile?.();
              }}
              className="tactile-btn inline-flex items-center gap-1 rounded-lg bg-app-subtle hover:bg-brand-soft border border-app-line hover:border-brand-border px-2.5 py-1 text-[11px] font-semibold text-brand"
            >
              <SlidersIcon size={12} />
              <span>Ритм: {rhythmTitle}</span>
              <ChevronRightIcon size={12} />
            </button>
          </div>
        </div>

        <div className="text-right shrink-0 pl-2">
          <div className="text-[11px] font-semibold text-ink-secondary">
            Баланс дня
          </div>
          <div className="text-3xl font-bold text-brand leading-none mt-1 tabular-nums">
            {dashboard.health_index}
            <span className="text-xs font-normal text-ink-muted">/100</span>
          </div>
          <div className="text-[10px] text-ink-muted mt-1 leading-tight">
            по 4 сферам
          </div>
        </div>
      </div>

      {/* Ориентир на сегодня + выглядывающий белый кролик */}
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
            size={56}
            celebrateSignal={celebrateSignal}
            onTap={handleRabbitTap}
          />
        </div>

        <div className="sub-panel px-3.5 py-3 text-xs text-ink-secondary leading-relaxed space-y-2.5">
          <div className="whitespace-normal break-words">
            <span className="font-semibold text-brand">Ориентир на сегодня: </span>
            {goalText || "Отметьте сон и самочувствие в удобном темпе."}
          </div>

          {dashboard?.lab_focus?.panel && onOpenLabsPanel && (
            <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-app-line/75">
              <span className="text-[11px] text-ink-muted whitespace-normal break-words">
                Учтена панель анализов: «{dashboard.lab_focus.panel_title}»
              </span>
              <button
                type="button"
                onClick={() => onOpenLabsPanel(dashboard.lab_focus.panel)}
                className="tactile-btn inline-flex items-center gap-1 shrink-0 rounded-lg bg-app-card hover:bg-brand-soft border border-app-line hover:border-brand-border px-2.5 py-1 text-[11px] font-semibold text-brand"
              >
                <span>К анализам</span>
                <ArrowRightIcon size={12} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Анимированный огонёк серии и награды */}
      <StreakFlame
        streakDays={dashboard.streak_days}
        bestStreakDays={dashboard.best_streak_days}
        sleepStreakDays={dashboard.sleep_streak_days}
        streakActiveToday={Boolean(dashboard.streak_active_today)}
        badges={dashboard.badges || []}
      />

      {/* Компактный раскрываемый блок: из чего складывается Баланс дня и регулярность за 14 дней */}
      <div className="rounded-xl border border-app-line bg-app-subtle/75 overflow-hidden">
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            setShowRegularityDetails((v) => !v);
          }}
          aria-expanded={showRegularityDetails}
          className="tactile-btn w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-app-elevated/60"
        >
          <div className="min-w-0 flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-ink">{rankTitle}</span>
            <span className="text-[11px] text-ink-muted tabular-nums">
              · {xp} XP за 14 дней
              {xpToday > 0 ? ` (+${xpToday} сегодня)` : ""}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-brand shrink-0">
            <span>{showRegularityDetails ? "Скрыть" : "Подробнее"}</span>
            <ChevronDownIcon
              size={14}
              className={`transition-transform duration-200 ${
                showRegularityDetails ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>

        {showRegularityDetails && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-app-line space-y-2.5 text-xs animate-fade-in">
            {tempMessage && (
              <p className="text-ink-secondary leading-snug">{tempMessage}</p>
            )}

            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-app-card border border-app-line/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-between gap-2 flex-wrap text-[11px] text-ink-muted tabular-nums">
                <span>Очки регулярности за последние 14 дней</span>
                {rank.next_threshold ? (
                  <span>
                    До следующего уровня: {Math.max(0, rank.next_threshold - xp)} XP
                  </span>
                ) : (
                  <span>Максимальный уровень регулярности</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {RANK_LADDER.map((step) => {
                const isActive = step.title === rankTitle;
                const isReached = xp >= step.threshold;
                return (
                  <div
                    key={step.code}
                    className={`rounded-lg border px-2 py-1.5 text-[10px] leading-tight select-none ${
                      isActive
                        ? "bg-brand-soft border-brand text-brand font-semibold"
                        : isReached
                        ? "bg-app-card border-brand-border text-ink-secondary"
                        : "bg-app-card/70 border-app-line text-ink-muted"
                    }`}
                  >
                    <div>{step.title}</div>
                    <div className="tabular-nums opacity-80 mt-0.5">
                      от {step.threshold} XP
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-lg bg-app-card border border-app-line p-2.5 text-[11px] text-ink-muted leading-relaxed">
              <strong className="font-semibold text-ink-secondary">
                Как считается баланс дня:
              </strong>{" "}
              сон — 30%, стресс — 25%, питание и вода — 25%, движение — 20%
              с учётом вашего ритма «{rhythmTitle}».
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
