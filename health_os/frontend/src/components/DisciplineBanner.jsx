import React from "react";

const TEMP_STYLES = {
  warm: {
    card: "bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-slate-900 border-amber-500/40 badge-warm-glow",
    dot: "bg-amber-400",
    text: "text-amber-300",
    icon: "🔥",
  },
  cooling: {
    card: "bg-gradient-to-br from-amber-500/10 via-slate-900 to-slate-900 border-amber-500/25 opacity-95",
    dot: "bg-amber-300/70",
    text: "text-amber-200/80",
    icon: "🌤️",
  },
  almost_cold: {
    card: "bg-gradient-to-br from-sky-500/10 via-slate-900 to-slate-900 border-sky-500/25 opacity-90",
    dot: "bg-sky-300/60",
    text: "text-sky-200/80",
    icon: "❄️",
  },
  cold: {
    card: "bg-slate-900/90 border-slate-800 opacity-85",
    dot: "bg-slate-500",
    text: "text-slate-300",
    icon: "🧊",
  },
};

export default function DisciplineBanner({ profile, dashboard }) {
  const temp = dashboard?.badge_temperature || { status: "warm", label: "Тёплый значок", message: "" };
  const style = TEMP_STYLES[temp.status] || TEMP_STYLES.warm;
  const xp = dashboard?.xp_14d ?? 0;
  const rank = dashboard?.rank || { title: "Старт привычки", next_threshold: 100 };
  const progressPct = rank.next_threshold
    ? Math.min(100, Math.round((xp / rank.next_threshold) * 100))
    : 100;

  return (
    <section className="space-y-3">
      {/* Приветствие + Индекс здоровья */}
      <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-white">
                Привет, {profile.first_name}
              </h1>
              {profile.is_demo && (
                <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                  Демо
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {dashboard.date} · {dashboard.timezone}
            </p>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Индекс дня</div>
            <div className="text-2xl font-extrabold text-emerald-400 leading-none mt-0.5">
              {dashboard.health_index}
              <span className="text-xs font-normal text-slate-500">/100</span>
            </div>
          </div>
        </div>

        {/* Динамическая бережная цель дня */}
        <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 px-3 py-2.5 text-xs text-slate-200 leading-relaxed">
          <span className="text-emerald-400 font-semibold">Фокус дня: </span>
          {dashboard.dynamic_goal}
        </div>

        {/* Стрик + значки серий 3 / 7 / 14 / 30 */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
              🔥 {dashboard.streak_days} дн. стрик
            </span>
            <span className="text-slate-400">
              🌙 Сон 7–8ч: <strong className="text-slate-200">{dashboard.sleep_streak_days} дн.</strong>
            </span>
          </div>

          <div className="flex items-center gap-1">
            {(dashboard.badges || []).map((b) => (
              <span
                key={b.code}
                title={b.title}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border transition ${
                  b.unlocked
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-slate-950 border-slate-800 text-slate-600"
                }`}
              >
                {b.days}д
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Значок дисциплины: температура + скользящее окно 14 дней XP */}
      <div className={`rounded-2xl border p-3.5 transition-all duration-500 ${style.card}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xl leading-none">{style.icon}</span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-bold ${style.text}`}>{rank.title}</span>
                <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                <span className="text-[11px] text-slate-300">{temp.label}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{temp.message}</p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-sm font-bold text-white">{xp} XP</div>
            <div className="text-[10px] text-slate-400">за 14 дней</div>
          </div>
        </div>

        <div className="mt-2.5">
          <div className="h-1.5 w-full rounded-full bg-slate-950/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-400 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {rank.next_threshold && (
            <div className="flex justify-between text-[10px] text-slate-400 mt-1">
              <span>Окно 14 дней без списаний</span>
              <span>До следующего ранга: {Math.max(0, rank.next_threshold - xp)} XP</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
