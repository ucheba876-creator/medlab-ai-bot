import React, { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { hapticImpact, hapticNotify, subscribeAppVisibility } from "../lib/telegram.js";

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export default function FocusTimerCard({ focusInfo, externalOrderStart, onClearExternalOrder, onCompleted }) {
  const [session, setSession] = useState(null);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Запуск таймера из карточки назначений врача
  useEffect(() => {
    if (externalOrderStart && !session) {
      handleStart({ doctor_order_id: externalOrderStart.id, titleOverride: externalOrderStart.title });
      onClearExternalOrder?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOrderStart]);

  // Автопауза при сворачивании вкладки (visibilitychange) или Telegram WebApp deactivated
  useEffect(() => {
    if (!session) return undefined;
    return subscribeAppVisibility(
      () => {
        setPaused(true);
        setPauseReason("Пауза: вкладка свёрнута, прогресс сохранён");
      },
      () => {
        setPaused(false);
        setPauseReason("");
      }
    );
  }, [session]);

  // Тик активных секунд
  useEffect(() => {
    if (!session || paused) return undefined;
    const id = setInterval(() => {
      setActiveSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [session, paused]);

  async function handleStart({ preset_code, doctor_order_id, titleOverride }) {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {};
      if (preset_code) payload.preset_code = preset_code;
      if (doctor_order_id) payload.doctor_order_id = doctor_order_id;
      const res = await api.startFocus(payload);
      setSession({
        ...res,
        displayTitle: titleOverride || res.preset_title || "Фокус по назначению врача",
      });
      setActiveSeconds(0);
      setPaused(false);
      setPauseReason("");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete() {
    if (!session) return;
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.completeFocus(session.session_id, activeSeconds);
      hapticNotify("success");
      setSession(null);
      setActiveSeconds(0);
      setPaused(false);
      if (res.xp_awarded > 0) {
        setNotice(`Сессия засчитана: +${res.xp_awarded} XP! Осталось бонусов сегодня: ${res.bonuses_remaining_today}.`);
      } else {
        setNotice("Сессия засчитана! Дневной лимит бонусов (2 × +30 XP) на сегодня уже выполнен.");
      }
      onCompleted?.();
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    hapticImpact("light");
    setSession(null);
    setActiveSeconds(0);
    setPaused(false);
    setPauseReason("");
    setError("");
  }

  const presets = focusInfo?.presets || [];
  const used = focusInfo?.bonuses_used_today ?? 0;
  const limit = focusInfo?.daily_bonus_limit ?? 2;
  const bonusXp = focusInfo?.bonus_xp ?? 30;

  const remaining = session ? Math.max(0, session.target_seconds - activeSeconds) : 0;
  const pct = session ? Math.min(100, Math.round((activeSeconds / session.target_seconds) * 100)) : 0;
  const canComplete = session ? activeSeconds >= session.min_required_seconds : false;

  return (
    <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">⏱️ Таймер фокуса</h2>
          <p className="text-[11px] text-slate-400">
            Быстрые пресеты · пауза при сворачивании
          </p>
        </div>
        <span className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 text-[11px] font-medium text-emerald-300 shrink-0">
          Бонус +{bonusXp} XP: {used}/{limit}
        </span>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {session ? (
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">{session.displayTitle}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Активно: {formatClock(activeSeconds)} · порог 80%: {formatClock(session.min_required_seconds)}
              </div>
            </div>
            <span className="text-2xl font-mono font-bold text-emerald-400">
              {formatClock(remaining)}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>

          {paused && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200">
              {pauseReason || "Таймер на паузе"}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                hapticImpact("light");
                setPaused((p) => !p);
                setPauseReason("");
              }}
              className="rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200"
            >
              {paused ? "Продолжить" : "Пауза"}
            </button>
            <button
              type="button"
              disabled={!canComplete || busy}
              onClick={handleComplete}
              className="flex-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 py-2 text-xs font-semibold text-slate-950 transition"
            >
              {canComplete ? "Готово (засчитать)" : `Ещё ${formatClock(session.min_required_seconds - activeSeconds)}`}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-xl bg-slate-900 border border-slate-700 px-2.5 py-2 text-xs text-slate-400"
            >
              ✕
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {presets.map((p) => (
            <button
              key={p.code}
              type="button"
              disabled={busy}
              onClick={() => handleStart({ preset_code: p.code })}
              className="rounded-xl bg-slate-950/90 border border-slate-800 hover:border-emerald-500/40 active:scale-[0.98] transition p-3 text-left space-y-1"
            >
              <div className="text-xs font-medium text-white leading-snug">{p.title}</div>
              <div className="text-[11px] text-emerald-400 font-medium">
                Запустить ({Math.round(p.target_seconds / 60)} мин) →
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
