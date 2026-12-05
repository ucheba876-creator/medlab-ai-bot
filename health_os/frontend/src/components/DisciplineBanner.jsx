import React from "react";
import { cleanUiText } from "../lib/cleanText.js";
import MascotRabbit from "./MascotRabbit.jsx";

const TEMP_STYLES = {
  warm: {
    dot: "bg-[#0F766E]",
    pill: "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]",
    bar: "bg-[#0F766E]",
  },
  cooling: {
    dot: "bg-amber-500",
    pill: "bg-amber-50 border-amber-200 text-amber-800",
    bar: "bg-amber-500",
  },
  almost_cold: {
    dot: "bg-slate-400",
    pill: "bg-slate-100 border-slate-200 text-slate-600",
    bar: "bg-slate-400",
  },
  cold: {
    dot: "bg-slate-400",
    pill: "bg-slate-100 border-slate-200 text-slate-600",
    bar: "bg-slate-400",
  },
};

function resolveHomeMascotState(dashboard) {
  const tempStatus = dashboard?.badge_temperature?.status || "warm";
  if (tempStatus === "cooling" || tempStatus === "almost_cold" || tempStatus === "cold") {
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

export default function DisciplineBanner({ profile, dashboard, celebrateSignal = 0 }) {
  const temp = dashboard?.badge_temperature || {
    status: "warm",
    label: "Активный ритм",
    message: "",
  };
  const style = TEMP_STYLES[temp.status] || TEMP_STYLES.warm;
  const xp = dashboard?.xp_14d ?? 0;
  const rank = dashboard?.rank || { title: "Старт привычки", next_threshold: 100 };
  const progressPct = rank.next_threshold
    ? Math.min(100, Math.round((xp / rank.next_threshold) * 100))
    : 100;

  const mascotState = resolveHomeMascotState(dashboard);
  const goalText = cleanUiText(dashboard?.dynamic_goal || "", { preserveNewlines: false });
  const tempMessage = cleanUiText(temp.message || "", { preserveNewlines: false });

  return (
    <section className="space-y-3">
      {/* Сводка дня + живой индикатор формы (белый кролик) + Индекс здоровья */}
      <div className="surface-card p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] p-1">
              <MascotRabbit
                state={mascotState}
                size={60}
                celebrateSignal={celebrateSignal}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-semibold text-slate-900 truncate">
                  {profile.first_name}
                </h1>
                {profile.is_demo && (
                  <span className="rounded-md bg-slate-100 border border-[#E5E7EB] px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    Демо
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {dashboard.date} · {dashboard.timezone}
              </p>
              <div className="inline-flex items-center gap-1.5 mt-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                <span className="text-[11px] font-medium text-slate-600">
                  {cleanUiText(temp.label, { preserveNewlines: false })}
                </span>
              </div>
            </div>
          </div>

          <div className="text-right shrink-0 pl-2">
            <div className="text-[11px] font-medium text-slate-500">Индекс дня</div>
            <div className="text-2xl font-bold text-[#0F766E] leading-none mt-1 tabular-nums">
              {dashboard.health_index}
              <span className="text-xs font-normal text-slate-400">/100</span>
            </div>
          </div>
        </div>

        {/* Ориентир дня */}
        {goalText && (
          <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
            <span className="font-semibold text-[#0F766E]">Фокус дня: </span>
            {goalText}
          </div>
        )}

        {/* Стрик и отметки серий 3 / 7 / 14 / 30 */}
        <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
          <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
            <span>
              Серия: <strong className="font-semibold text-slate-900">{dashboard.streak_days} дн.</strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              Сон 7–8 ч: <strong className="font-semibold text-slate-900">{dashboard.sleep_streak_days} дн.</strong>
            </span>
          </div>

          <div className="flex items-center gap-1 tabular-nums">
            {(dashboard.badges || []).map((b) => (
              <span
                key={b.code}
                title={b.title}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border transition-colors ${
                  b.unlocked
                    ? "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]"
                    : "bg-[#F6F7F9] border-[#E5E7EB] text-slate-400"
                }`}
              >
                {b.days}д
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Ритм дисциплины: скользящее окно 14 дней XP */}
      <div className="surface-card p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-900">{rank.title}</span>
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${style.pill}`}
              >
                {cleanUiText(temp.label, { preserveNewlines: false })}
              </span>
            </div>
            {tempMessage && (
              <p className="text-xs text-slate-500 mt-1 leading-snug">{tempMessage}</p>
            )}
          </div>

          <div className="text-right shrink-0 tabular-nums">
            <div className="text-sm font-semibold text-slate-900">{xp} XP</div>
            <div className="text-[11px] text-slate-500">за 14 дней</div>
          </div>
        </div>

        <div>
          <div className="h-1.5 w-full rounded-full bg-[#F6F7F9] border border-[#E5E7EB]/60 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {rank.next_threshold && (
            <div className="flex justify-between text-[11px] text-slate-500 mt-1.5 tabular-nums">
              <span>Скользящее окно 14 дней</span>
              <span>До следующего уровня: {Math.max(0, rank.next_threshold - xp)} XP</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
