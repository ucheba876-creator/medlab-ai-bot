import React, { useState } from "react";
import { hapticImpact } from "../lib/telegram.js";

/**
 * Определяет уровень эволюции огонька стрика:
 * 0 дн.     -> dormant   (потухший контур)
 * 1–2 дн.   -> spark     (слабая маленькая искра)
 * 3–6 дн.   -> steady    (стабильное тёплое пламя)
 * 7–13 дн.  -> bright    (яркий живой огонь с мягким свечением)
 * 14–29 дн. -> strong    (мощное многослойное пламя)
 * 30–99 дн. -> intense   (интенсивное пламя с ярким ядром и мерцанием)
 * 100+ дн.  -> legendary (легендарное пламя с искрами)
 */
export function getStreakTier(daysRaw) {
  const days = Math.max(0, Math.floor(Number(daysRaw) || 0));

  if (days === 0) {
    return {
      id: "dormant",
      level: 0,
      title: "Ожидание старта",
      hint: "Отметьте любую сферу сегодня, чтобы зажечь серию",
      prevGoal: 0,
      nextGoal: 1,
      accentText: "text-ink-muted",
      barClass: "bg-ink-muted/40",
    };
  }
  if (days <= 2) {
    return {
      id: "spark",
      level: 1,
      title: "Первая искра",
      hint: "Начало положено — до устойчивого пламени пара дней",
      prevGoal: 1,
      nextGoal: 3,
      accentText: "text-amber-600 dark:text-amber-400",
      barClass: "bg-amber-500",
    };
  }
  if (days <= 6) {
    return {
      id: "steady",
      level: 2,
      title: "Тёплое пламя",
      hint: "Стабильный ритм без перегрузок",
      prevGoal: 3,
      nextGoal: 7,
      accentText: "text-orange-600 dark:text-orange-400",
      barClass: "bg-gradient-to-r from-amber-500 to-orange-500",
    };
  }
  if (days <= 13) {
    return {
      id: "bright",
      level: 3,
      title: "Живой огонь",
      hint: "Недельный рубеж пройден, привычка закрепляется",
      prevGoal: 7,
      nextGoal: 14,
      accentText: "text-orange-600 dark:text-orange-400",
      barClass: "bg-gradient-to-r from-orange-500 to-amber-400",
    };
  }
  if (days <= 29) {
    return {
      id: "strong",
      level: 4,
      title: "Крепкое пламя",
      hint: "Две недели регулярного внимания к себе",
      prevGoal: 14,
      nextGoal: 30,
      accentText: "text-orange-600 dark:text-amber-300",
      barClass: "bg-gradient-to-r from-rose-500 via-orange-500 to-amber-400",
    };
  }
  if (days <= 99) {
    return {
      id: "intense",
      level: 5,
      title: "Высокий тонус",
      hint: "Месяц непрерывного ритма",
      prevGoal: 30,
      nextGoal: 100,
      accentText: "text-orange-600 dark:text-amber-300",
      barClass: "bg-gradient-to-r from-rose-600 via-orange-500 to-yellow-400",
    };
  }
  return {
    id: "legendary",
    level: 6,
    title: "Сотня дней",
    hint: "Устойчивая система привычек",
    prevGoal: 100,
    nextGoal: null,
    accentText: "text-amber-600 dark:text-amber-300",
    barClass: "bg-gradient-to-r from-amber-500 via-orange-500 to-brand",
  };
}

function FlameGraphic({ tierId, pulse }) {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`overflow-visible transition-transform duration-200 ${
        pulse ? "scale-110" : "scale-100"
      }`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ml-flame-warm" x1="28" y1="8" x2="28" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBBF24" />
          <stop offset="55%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id="ml-flame-deep" x1="28" y1="5" x2="28" y2="51" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="45%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#DC2626" />
        </linearGradient>
        <radialGradient id="ml-flame-glow" cx="50%" cy="58%" r="48%">
          <stop offset="0%" stopColor="#FB923C" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FB923C" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Мягкое свечение для уровней 7+ дней */}
      {(tierId === "bright" ||
        tierId === "strong" ||
        tierId === "intense" ||
        tierId === "legendary") && (
        <circle
          cx="28"
          cy="31"
          r={tierId === "bright" ? 21 : 25}
          fill="url(#ml-flame-glow)"
          className="flame-aura"
        />
      )}

      {/* 0 дн.: потухший контур */}
      {tierId === "dormant" && (
        <g opacity="0.68">
          <path
            d="M28 11C28 11 16.5 22.2 16.5 33.2C16.5 39.8 21.6 45 28 45C34.4 45 39.5 39.8 39.5 33.2C39.5 27.6 36.2 22.8 33.6 19.8C33.1 22.9 31.2 24.6 29.5 25.2C31.2 20.4 30.6 15 28 11Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="3.5 3"
            className="text-ink-muted"
          />
          <line
            x1="21"
            y1="48.5"
            x2="35"
            y2="48.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="text-ink-muted/60"
          />
        </g>
      )}

      {/* 1–2 дн.: маленькая живая искра */}
      {tierId === "spark" && (
        <g>
          <path
            d="M28 12C28 12 17 22.8 17 33.4C17 39.8 21.9 45 28 45C34.1 45 39 39.8 39 33.4C39 25.5 32.8 17.5 28 12Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="3 3"
            className="text-ink-muted/35"
          />
          <g className="flame-origin flame-spark">
            <path
              d="M28 24.5C28 24.5 21.5 31 21.5 36.8C21.5 40.6 24.4 43.8 28 43.8C31.6 43.8 34.5 40.6 34.5 36.8C34.5 31 28 24.5 28 24.5Z"
              fill="url(#ml-flame-warm)"
            />
            <circle cx="28" cy="38.2" r="3" fill="#FEF08A" />
          </g>
        </g>
      )}

      {/* 3–6 дн.: стабильное тёплое пламя */}
      {tierId === "steady" && (
        <g className="flame-origin flame-steady">
          <path
            d="M28 11.5C28 11.5 16.8 22.4 16.8 33.4C16.8 40 21.8 45.2 28 45.2C34.2 45.2 39.2 40 39.2 33.4C39.2 27.6 36 22.6 33.3 19.5C32.7 22.6 30.9 24.3 29.2 24.9C30.9 20.1 30.4 15.2 28 11.5Z"
            fill="url(#ml-flame-warm)"
          />
          <path
            d="M28 25.5C28 25.5 22.8 31.2 22.8 36.2C22.8 39.4 25.1 42 28 42C30.9 42 33.2 39.4 33.2 36.2C33.2 31.2 28 25.5 28 25.5Z"
            fill="#FDE047"
            className="flame-core"
          />
        </g>
      )}

      {/* 7–13 дн.: яркий живой огонь */}
      {tierId === "bright" && (
        <g className="flame-origin flame-steady">
          <path
            d="M28.4 8.5C28.4 8.5 15.2 20.8 15.2 33.2C15.2 40.5 20.9 46.2 28 46.2C35.1 46.2 40.8 40.5 40.8 33.2C40.8 26.3 36.8 20.5 33.8 17.2C33.4 20.8 31.3 23 29.4 23.6C31.7 18.2 31.1 12.6 28.4 8.5Z"
            fill="url(#ml-flame-deep)"
          />
          <path
            d="M28 22.5C28 22.5 21.8 29.5 21.8 35.6C21.8 39.4 24.6 42.6 28 42.6C31.4 42.6 34.2 39.4 34.2 35.6C34.2 29.5 28 22.5 28 22.5Z"
            fill="#FEF08A"
            className="flame-core"
          />
        </g>
      )}

      {/* 14–29 дн.: мощное многослойное пламя */}
      {tierId === "strong" && (
        <g className="flame-origin flame-intense">
          <path
            d="M28.5 6.5C29.8 11.8 28.6 16.5 25.8 19.8C24.2 17.5 23.6 15.2 23.8 13C17.8 18.8 13.8 26.2 13.8 33.6C13.8 41.4 20.1 47 28 47C35.9 47 42.2 41.4 42.2 33.6C42.2 25.5 37.6 18.6 33.6 14.5C33.8 18.2 32.1 20.8 30.2 21.8C32.4 16.2 31.6 10.6 28.5 6.5Z"
            fill="url(#ml-flame-deep)"
          />
          <path
            d="M28 17.8C28 17.8 19.8 26.6 19.8 34.5C19.8 39.4 23.5 43.4 28 43.4C32.5 43.4 36.2 39.4 36.2 34.5C36.2 26.6 28 17.8 28 17.8Z"
            fill="#FB923C"
          />
          <path
            d="M28 25.5C28 25.5 23.2 31.2 23.2 36C23.2 39 25.3 41.5 28 41.5C30.7 41.5 32.8 39 32.8 36C32.8 31.2 28 25.5 28 25.5Z"
            fill="#FEF9C3"
            className="flame-core"
          />
        </g>
      )}

      {/* 30–99 дн. и 100+ дн.: интенсивное / легендарное пламя */}
      {(tierId === "intense" || tierId === "legendary") && (
        <g>
          <g className="flame-origin flame-intense">
            <path
              d="M28.6 5C30.4 10.8 29.2 16 26.1 19.5C24.2 17.2 23.4 14.5 23.8 11.8C16.8 18 12.6 25.8 12.6 33.8C12.6 42.2 19.5 48 28 48C36.5 48 43.4 42.2 43.4 33.8C43.4 24.8 38.4 17.5 34 13C34.3 17.2 32.5 20.2 30.4 21.4C33 15.2 32.1 9.4 28.6 5Z"
              fill="url(#ml-flame-deep)"
            />
            <path
              d="M28 15.8C28 15.8 18.8 25.6 18.8 34.4C18.8 39.9 22.9 44.2 28 44.2C33.1 44.2 37.2 39.9 37.2 34.4C37.2 25.6 28 15.8 28 15.8Z"
              fill="#F97316"
            />
            <path
              d="M28 23.2C28 23.2 22.4 29.8 22.4 35.6C22.4 39.1 24.9 42 28 42C31.1 42 33.6 39.1 33.6 35.6C33.6 29.8 28 23.2 28 23.2Z"
              fill="#FEF08A"
              className="flame-core"
            />
            <ellipse cx="28" cy="37.2" rx="3.2" ry="4.2" fill="#FFFFFF" opacity="0.92" />
          </g>

          {/* Восходящие искры для 100+ дней */}
          {tierId === "legendary" && (
            <g>
              <circle cx="17" cy="20" r="1.8" fill="#FBBF24" className="ember-a" />
              <circle cx="39" cy="18" r="1.6" fill="#FDE047" className="ember-b" />
              <circle cx="28" cy="10" r="1.5" fill="#FB923C" className="ember-c" />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}

export default function StreakFlame({
  streakDays = 0,
  sleepStreakDays = 0,
  badges = [],
}) {
  const [pulse, setPulse] = useState(false);
  const days = Math.max(0, Math.floor(Number(streakDays) || 0));
  const sleepDays = Math.max(0, Math.floor(Number(sleepStreakDays) || 0));
  const tier = getStreakTier(days);

  const progressPct = tier.nextGoal
    ? Math.min(
        100,
        Math.max(
          days > 0 ? 12 : 0,
          Math.round(
            ((days - tier.prevGoal) / Math.max(1, tier.nextGoal - tier.prevGoal)) *
              100
          )
        )
      )
    : 100;

  function handleFlameTap() {
    hapticImpact("light");
    setPulse(true);
    setTimeout(() => setPulse(false), 240);
  }

  return (
    <div className="sub-panel p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleFlameTap}
            aria-label="Серия дней подряд"
            className="tactile-btn relative w-12 h-12 rounded-2xl bg-app-card border border-app-line flex items-center justify-center shrink-0 focus:outline-none"
          >
            <FlameGraphic tierId={tier.id} pulse={pulse} />
          </button>

          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-lg font-bold text-ink tabular-nums leading-none">
                {days} {days === 1 ? "день" : days >= 2 && days <= 4 ? "дня" : "дн."}
              </span>
              <span className={`text-xs font-semibold ${tier.accentText}`}>
                {tier.title}
              </span>
            </div>
            <p className="text-xs text-ink-secondary mt-1 leading-snug">
              {tier.hint}
            </p>
          </div>
        </div>

        <div className="text-right shrink-0 pl-1 tabular-nums">
          <div className="text-[11px] text-ink-muted">Сон 7–8 ч</div>
          <div className="text-sm font-semibold text-ink mt-0.5">
            {sleepDays} дн.
          </div>
        </div>
      </div>

      {/* Прогресс до следующего рубежа и вехи 3 / 7 / 14 / 30 */}
      <div className="space-y-2">
        <div className="h-1.5 w-full rounded-full bg-app-card border border-app-line/70 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${tier.barClass}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] text-ink-muted tabular-nums">
            {tier.nextGoal
              ? `Следующий рубеж серии: ${tier.nextGoal} дн.`
              : "Максимальный уровень серии открыт"}
          </span>

          {badges.length > 0 && (
            <div className="flex items-center gap-1 tabular-nums">
              {badges.map((b) => (
                <span
                  key={b.code}
                  title={b.title}
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border transition-colors ${
                    b.unlocked
                      ? "bg-brand-soft border-brand-border text-brand"
                      : "bg-app-card border-app-line text-ink-muted"
                  }`}
                >
                  {b.days}д
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
