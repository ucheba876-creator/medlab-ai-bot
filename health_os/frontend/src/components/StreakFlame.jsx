import React, { useId, useState } from "react";
import { hapticImpact } from "../lib/telegram.js";
import {
  CheckIcon,
  ChevronDownIcon,
  LockMiniIcon,
  MilestoneBadgeIcon,
} from "./Icons.jsx";

const DEFAULT_MILESTONES = [
  { days: 3, code: "streak_3", icon: "spark", title: "3 дня подряд" },
  { days: 7, code: "streak_7", icon: "shield", title: "7 дней подряд" },
  { days: 14, code: "streak_14", icon: "star", title: "14 дней подряд" },
  { days: 30, code: "streak_30", icon: "crown", title: "30 дней подряд" },
];

const FLAME_LEVELS_OVERVIEW = [
  { sampleDays: 0, range: "0 дн.", label: "Старт" },
  { sampleDays: 1, range: "1–2 дн.", label: "Искра" },
  { sampleDays: 4, range: "3–6 дн.", label: "Пламя" },
  { sampleDays: 9, range: "7–13 дн.", label: "Неделя" },
  { sampleDays: 18, range: "14–29 дн.", label: "2 недели" },
  { sampleDays: 45, range: "30–99 дн.", label: "Месяц" },
  { sampleDays: 105, range: "100+ дн.", label: "Сотня" },
];

/**
 * Определяет уровень огонька серии простыми словами:
 * 0 дн.     -> dormant   (очаг готов к старту)
 * 1–2 дн.   -> spark     (первая искра)
 * 3–6 дн.   -> steady    (ровное пламя)
 * 7–13 дн.  -> bright    (яркое пламя недели)
 * 14–29 дн. -> strong    (устойчивый огонь двух недель)
 * 30–99 дн. -> intense   (высокое пламя месяца)
 * 100+ дн.  -> legendary (пламя с искрами)
 */
export function getStreakTier(daysRaw) {
  const days = Math.max(0, Math.floor(Number(daysRaw) || 0));

  if (days === 0) {
    return {
      id: "dormant",
      level: 0,
      title: "Ждёт искры",
      hint: "Отметьте любую сферу сегодня, чтобы запустить серию дней",
      prevGoal: 0,
      nextGoal: 3,
      accentText: "text-ink-secondary",
      boxTone: "bg-app-card border-app-strong",
      barClass: "bg-ink-muted/35",
    };
  }
  if (days <= 2) {
    return {
      id: "spark",
      level: 1,
      title: "Начало серии",
      hint: "Первые дни отмечены — до первой награды осталось совсем немного",
      prevGoal: 0,
      nextGoal: 3,
      accentText: "text-amber-700 dark:text-amber-300",
      boxTone: "bg-amber-500/10 border-amber-500/30",
      barClass: "bg-amber-500",
    };
  }
  if (days <= 6) {
    return {
      id: "steady",
      level: 2,
      title: "Ритм набирает ход",
      hint: "Спокойная регулярность без перегрузок",
      prevGoal: 3,
      nextGoal: 7,
      accentText: "text-orange-700 dark:text-orange-300",
      boxTone: "bg-orange-500/10 border-orange-500/30",
      barClass: "bg-gradient-to-r from-amber-500 to-orange-500",
    };
  }
  if (days <= 13) {
    return {
      id: "bright",
      level: 3,
      title: "Неделя подряд",
      hint: "Недельный рубеж пройден, привычка закрепляется",
      prevGoal: 7,
      nextGoal: 14,
      accentText: "text-orange-700 dark:text-amber-300",
      boxTone: "bg-orange-500/12 border-orange-500/35",
      barClass: "bg-gradient-to-r from-orange-500 to-amber-400",
    };
  }
  if (days <= 29) {
    return {
      id: "strong",
      level: 4,
      title: "Две недели подряд",
      hint: "Устойчивое внимание к режиму сна, питания и отдыха",
      prevGoal: 14,
      nextGoal: 30,
      accentText: "text-orange-700 dark:text-amber-300",
      boxTone: "bg-orange-500/14 border-orange-500/40",
      barClass: "bg-gradient-to-r from-rose-500 via-orange-500 to-amber-400",
    };
  }
  if (days <= 99) {
    return {
      id: "intense",
      level: 5,
      title: "Месяц в ритме",
      hint: "Целый месяц регулярных отметок в удобном темпе",
      prevGoal: 30,
      nextGoal: 100,
      accentText: "text-orange-700 dark:text-amber-300",
      boxTone: "bg-orange-500/15 border-orange-500/45",
      barClass: "bg-gradient-to-r from-rose-600 via-orange-500 to-yellow-400",
    };
  }
  return {
    id: "legendary",
    level: 6,
    title: "100+ дней подряд",
    hint: "Сформирована долгая устойчивая привычка",
    prevGoal: 100,
    nextGoal: null,
    accentText: "text-amber-700 dark:text-amber-300",
    boxTone: "bg-amber-500/15 border-amber-500/45",
    barClass: "bg-gradient-to-r from-amber-500 via-orange-500 to-brand",
  };
}

export function FlameGraphic({ tierId = "dormant", pulse = false, size = 44, animated = true }) {
  const validTiers = new Set([
    "dormant",
    "spark",
    "steady",
    "bright",
    "strong",
    "intense",
    "legendary",
  ]);
  const safeTier = validTiers.has(tierId) ? tierId : "dormant";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const warmId = `ml-fw-${uid}`;
  const deepId = `ml-fd-${uid}`;
  const intenseId = `ml-fi-${uid}`;
  const glowId = `ml-fg-${uid}`;

  const animSpark = animated ? "flame-origin flame-spark" : "";
  const animSteady = animated ? "flame-origin flame-steady" : "";
  const animIntense = animated ? "flame-origin flame-intense" : "";
  const animCore = animated ? "flame-core" : "";
  const animAura = animated ? "flame-aura" : "";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`overflow-visible transition-transform duration-200 ${
        pulse ? "scale-110" : "scale-100"
      }`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={warmId} x1="28" y1="10" x2="28" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FCD34D" />
          <stop offset="55%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id={deepId} x1="28" y1="6" x2="28" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="45%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#DC2626" />
        </linearGradient>
        <linearGradient id={intenseId} x1="28" y1="4" x2="28" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF9C3" />
          <stop offset="38%" stopColor="#FB923C" />
          <stop offset="82%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#BE123C" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="56%" r="48%">
          <stop offset="0%" stopColor="#FB923C" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#FB923C" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Мягкое тёплое свечение для серий от 7 дней */}
      {(safeTier === "bright" ||
        safeTier === "strong" ||
        safeTier === "intense" ||
        safeTier === "legendary") && (
        <circle
          cx="28"
          cy="31"
          r={safeTier === "bright" ? 21 : 25}
          fill={`url(#${glowId})`}
          className={animAura}
        />
      )}

      {/* Подставка-очаг, видимая на всех уровнях в светлой и тёмной теме */}
      <line
        x1="19.5"
        y1="48.5"
        x2="36.5"
        y2="48.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        className={
          safeTier === "dormant"
            ? "text-ink-secondary/65"
            : "text-orange-500/55 dark:text-amber-400/50"
        }
      />

      {/* 0 дн.: чёткий незажжённый контур с тёплым угольком старта */}
      {safeTier === "dormant" && (
        <g>
          <path
            d="M28 11.5C28 11.5 17 22.4 17 33.2C17 39.6 21.9 44.6 28 44.6C34.1 44.6 39 39.6 39 33.2C39 27.6 35.8 22.8 33.3 19.8C32.8 22.7 31 24.4 29.4 25C31 20.3 30.5 15.2 28 11.5Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-ink-secondary"
          />
          <circle cx="28" cy="36.5" r="3.6" fill="#F59E0B" fillOpacity="0.78" />
        </g>
      )}

      {/* 1–2 дн.: живая первая искра */}
      {safeTier === "spark" && (
        <g>
          <path
            d="M28 12.5C28 12.5 17.5 23 17.5 33.4C17.5 39.6 22.2 44.6 28 44.6C33.8 44.6 38.5 39.6 38.5 33.4C38.5 25.8 32.6 18 28 12.5Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeDasharray="3 3"
            className="text-amber-500/55"
          />
          <g className={animSpark}>
            <path
              d="M28 21.5C28 21.5 20.4 29 20.4 36C20.4 40.4 23.8 44 28 44C32.2 44 35.6 40.4 35.6 36C35.6 29 28 21.5 28 21.5Z"
              fill={`url(#${warmId})`}
            />
            <circle cx="28" cy="37.2" r="3.3" fill="#FEF08A" />
          </g>
        </g>
      )}

      {/* 3–6 дн.: ровное тёплое пламя */}
      {safeTier === "steady" && (
        <g className={animSteady}>
          <path
            d="M28 11.5C28 11.5 16.8 22.4 16.8 33.4C16.8 40 21.8 45.2 28 45.2C34.2 45.2 39.2 40 39.2 33.4C39.2 27.6 36 22.6 33.3 19.5C32.7 22.6 30.9 24.3 29.2 24.9C30.9 20.1 30.4 15.2 28 11.5Z"
            fill={`url(#${warmId})`}
          />
          <path
            d="M28 25.2C28 25.2 22.6 31.1 22.6 36.2C22.6 39.4 25 42 28 42C31 42 33.4 39.4 33.4 36.2C33.4 31.1 28 25.2 28 25.2Z"
            fill="#FDE047"
            className={animCore}
          />
        </g>
      )}

      {/* 7–13 дн.: яркий огонь недели */}
      {safeTier === "bright" && (
        <g className={animSteady}>
          <path
            d="M28.4 8.5C28.4 8.5 15.2 20.8 15.2 33.2C15.2 40.5 20.9 46.2 28 46.2C35.1 46.2 40.8 40.5 40.8 33.2C40.8 26.3 36.8 20.5 33.8 17.2C33.4 20.8 31.3 23 29.4 23.6C31.7 18.2 31.1 12.6 28.4 8.5Z"
            fill={`url(#${deepId})`}
          />
          <path
            d="M28 22.2C28 22.2 21.6 29.4 21.6 35.6C21.6 39.4 24.5 42.6 28 42.6C31.5 42.6 34.4 39.4 34.4 35.6C34.4 29.4 28 22.2 28 22.2Z"
            fill="#FEF08A"
            className={animCore}
          />
        </g>
      )}

      {/* 14–29 дн.: многослойное пламя двух недель */}
      {safeTier === "strong" && (
        <g className={animIntense}>
          <path
            d="M28.5 6.5C29.8 11.8 28.6 16.5 25.8 19.8C24.2 17.5 23.6 15.2 23.8 13C17.8 18.8 13.8 26.2 13.8 33.6C13.8 41.4 20.1 47 28 47C35.9 47 42.2 41.4 42.2 33.6C42.2 25.5 37.6 18.6 33.6 14.5C33.8 18.2 32.1 20.8 30.2 21.8C32.4 16.2 31.6 10.6 28.5 6.5Z"
            fill={`url(#${deepId})`}
          />
          <path
            d="M28 17.8C28 17.8 19.8 26.6 19.8 34.5C19.8 39.4 23.5 43.4 28 43.4C32.5 43.4 36.2 39.4 36.2 34.5C36.2 26.6 28 17.8 28 17.8Z"
            fill="#FB923C"
          />
          <path
            d="M28 25.5C28 25.5 23.2 31.2 23.2 36C23.2 39 25.3 41.5 28 41.5C30.7 41.5 32.8 39 32.8 36C32.8 31.2 28 25.5 28 25.5Z"
            fill="#FEF9C3"
            className={animCore}
          />
        </g>
      )}

      {/* 30–99 дн. и 100+ дн.: высокое пламя с белым ядром */}
      {(safeTier === "intense" || safeTier === "legendary") && (
        <g>
          <g className={animIntense}>
            <path
              d="M28.6 5C30.4 10.8 29.2 16 26.1 19.5C24.2 17.2 23.4 14.5 23.8 11.8C16.8 18 12.6 25.8 12.6 33.8C12.6 42.2 19.5 48 28 48C36.5 48 43.4 42.2 43.4 33.8C43.4 24.8 38.4 17.5 34 13C34.3 17.2 32.5 20.2 30.4 21.4C33 15.2 32.1 9.4 28.6 5Z"
              fill={`url(#${intenseId})`}
            />
            <path
              d="M28 15.8C28 15.8 18.8 25.6 18.8 34.4C18.8 39.9 22.9 44.2 28 44.2C33.1 44.2 37.2 39.9 37.2 34.4C37.2 25.6 28 15.8 28 15.8Z"
              fill="#F97316"
            />
            <path
              d="M28 23.2C28 23.2 22.4 29.8 22.4 35.6C22.4 39.1 24.9 42 28 42C31.1 42 33.6 39.1 33.6 35.6C33.6 29.8 28 23.2 28 23.2Z"
              fill="#FEF08A"
              className={animCore}
            />
            <ellipse cx="28" cy="37.2" rx="3.2" ry="4.2" fill="#FFFFFF" opacity="0.92" />
          </g>

          {safeTier === "legendary" && (
            <g>
              <circle cx="17" cy="20" r="1.8" fill="#FBBF24" className={animated ? "ember-a" : ""} />
              <circle cx="39" cy="18" r="1.6" fill="#FDE047" className={animated ? "ember-b" : ""} />
              <circle cx="28" cy="10" r="1.5" fill="#FB923C" className={animated ? "ember-c" : ""} />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}

function formatDaysWord(days) {
  const mod100 = days % 100;
  const mod10 = days % 10;
  if (mod100 >= 11 && mod100 <= 14) return "дней";
  if (mod10 === 1) return "день";
  if (mod10 >= 2 && mod10 <= 4) return "дня";
  return "дней";
}

export default function StreakFlame({
  streakDays = 0,
  bestStreakDays,
  sleepStreakDays = 0,
  streakActiveToday = false,
  badges = [],
}) {
  const [pulse, setPulse] = useState(false);
  const [showEvolution, setShowEvolution] = useState(false);

  const days = Math.max(0, Math.floor(Number(streakDays) || 0));
  const bestDays = Math.max(
    days,
    Math.floor(Number(bestStreakDays ?? streakDays) || 0)
  );
  const sleepDays = Math.max(0, Math.floor(Number(sleepStreakDays) || 0));
  const tier = getStreakTier(days);

  const milestoneList =
    Array.isArray(badges) && badges.length > 0
      ? badges.map((b, idx) => {
          const fallback = DEFAULT_MILESTONES[idx] || DEFAULT_MILESTONES[0];
          const bDays = Number(b.days || fallback.days || 0);
          return {
            ...fallback,
            ...b,
            days: bDays,
            code: b.code || fallback.code,
            icon: b.code || b.icon || fallback.icon,
            unlocked: Boolean(b.unlocked) || bestDays >= bDays,
          };
        })
      : DEFAULT_MILESTONES.map((m) => ({
          ...m,
          unlocked: bestDays >= m.days,
        }));

  const unlockedCount = milestoneList.filter((b) => b.unlocked).length;

  const progressPct = tier.nextGoal
    ? days <= 0
      ? 0
      : Math.min(
          100,
          Math.max(12, Math.round((days / Math.max(1, tier.nextGoal)) * 100))
        )
    : 100;

  function handleToggleEvolution() {
    hapticImpact("light");
    setPulse(true);
    setShowEvolution((prev) => !prev);
    setTimeout(() => setPulse(false), 240);
  }

  return (
    <div className="sub-panel p-3.5 sm:p-4 space-y-3.5">
      {/* Верхняя строка: живой огонёк серии + счётчик дней + здоровый сон */}
      <div className="flex items-start justify-between gap-2.5 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleToggleEvolution}
            aria-expanded={showEvolution}
            aria-label="Показать ступени серии"
            className={`tactile-btn relative w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 focus:outline-none hover:border-brand ${tier.boxTone}`}
          >
            <FlameGraphic tierId={tier.id} pulse={pulse} size={44} />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-lg font-bold text-ink tabular-nums leading-none">
                {days} {formatDaysWord(days)} подряд
              </span>
              <span className={`text-xs font-semibold ${tier.accentText}`}>
                {tier.title}
              </span>
              <span
                className={`static-pill px-2 py-0.5 text-[10px] font-medium border ${
                  streakActiveToday
                    ? "bg-brand-soft border-brand-border text-brand"
                    : "bg-app-card border-app-line text-ink-muted"
                }`}
              >
                {streakActiveToday
                  ? "Сегодня отмечено"
                  : days > 0
                  ? "Ждёт отметки сегодня"
                  : "День не отмечен"}
              </span>
            </div>
            <p className="text-xs text-ink-secondary mt-1 leading-snug whitespace-normal break-words">
              {tier.hint}
            </p>
          </div>
        </div>

        <div className="static-pill px-2.5 py-1.5 border border-app-line/70 text-right shrink-0 tabular-nums">
          <div>
            <div className="text-[10px] text-ink-muted leading-none">
              Сон 7–9 ч
            </div>
            <div className="text-xs font-semibold text-ink mt-1 leading-none">
              {sleepDays} дн.
            </div>
          </div>
        </div>
      </div>

      {/* Полоса прогресса до следующей ступени огонька */}
      <div className="space-y-1.5">
        <div className="h-1.5 w-full rounded-full bg-app-card border border-app-line/75 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${tier.barClass}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <span className="text-ink-muted tabular-nums">
            {tier.nextGoal
              ? `Следующий рубеж серии: ${tier.nextGoal} дн.`
              : "Открыт максимальный уровень серии"}
          </span>

          <button
            type="button"
            onClick={handleToggleEvolution}
            aria-expanded={showEvolution}
            className="tactile-btn inline-flex items-center gap-1 font-medium text-brand hover:underline"
          >
            <span>Ступени огонька</span>
            <ChevronDownIcon
              size={13}
              className={`transition-transform duration-200 ${
                showEvolution ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* Раскрываемая шкала всех 7 уровней огонька (по клику на огонёк или кнопку) */}
      {showEvolution && (
        <div className="rounded-xl bg-app-card border border-app-line p-3 space-y-2 animate-fade-in">
          <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>Как меняется огонёк от длины непрерывной серии</span>
            <span className="tabular-nums">Рекорд: {bestDays} дн.</span>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {FLAME_LEVELS_OVERVIEW.map((item) => {
              const sampleTier = getStreakTier(item.sampleDays);
              const isCurrent = sampleTier.id === tier.id;
              return (
                <div
                  key={sampleTier.id}
                  className={`rounded-lg border p-1.5 flex flex-col items-center text-center ${
                    isCurrent
                      ? "bg-brand-soft border-brand text-brand"
                      : "bg-app-subtle border-app-line/80 text-ink-secondary"
                  }`}
                >
                  <FlameGraphic
                    tierId={sampleTier.id}
                    size={28}
                    animated={isCurrent}
                  />
                  <span className="text-[10px] font-semibold text-ink tabular-nums mt-0.5 leading-tight">
                    {item.range}
                  </span>
                  <span className="text-[9px] text-ink-muted leading-tight">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Награды за регулярность: 4 карточки со значками для светлой и тёмной тем */}
      <div className="pt-2 border-t border-app-line/75 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-ink-secondary">
            Награды за серию дней
          </span>
          <span className="text-ink-muted tabular-nums">
            Открыто: {unlockedCount} из {milestoneList.length}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {milestoneList.map((b) => {
            const unlocked = Boolean(b.unlocked);
            return (
              <div
                key={b.code}
                className={`rounded-xl border px-2.5 py-2 flex items-center gap-2.5 select-none ${
                  unlocked
                    ? "bg-brand-soft border-brand-border text-ink"
                    : "bg-app-card border-app-line text-ink-secondary"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                    unlocked
                      ? "bg-app-card border-brand text-brand shadow-sm"
                      : "bg-app-subtle border-app-strong text-ink-secondary"
                  }`}
                >
                  <MilestoneBadgeIcon
                    kind={b.code || b.icon}
                    days={b.days}
                    unlocked={unlocked}
                    size={18}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[11px] font-semibold leading-tight whitespace-normal break-words ${
                      unlocked ? "text-ink" : "text-ink-secondary"
                    }`}
                  >
                    {b.title || `${b.days} дн.`}
                  </div>
                  <div className="inline-flex items-center gap-1 text-[10px] mt-0.5 tabular-nums">
                    {unlocked ? (
                      <span className="inline-flex items-center gap-0.5 text-brand font-medium">
                        <CheckIcon size={11} />
                        <span>Открыто</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-ink-muted">
                        <LockMiniIcon size={10} />
                        <span>Цель {b.days} дн.</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
