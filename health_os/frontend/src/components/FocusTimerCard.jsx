import React, { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import {
  hapticImpact,
  hapticNotify,
  subscribeAppVisibility,
} from "../lib/telegram.js";

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export default function FocusTimerCard({
  focusInfo,
  externalOrderStart,
  onClearExternalOrder,
  onCompleted,
}) {
  const [session, setSession] = useState(null);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (externalOrderStart && !session) {
      handleStart({
        doctor_order_id: externalOrderStart.id,
        titleOverride: externalOrderStart.title,
      });
      onClearExternalOrder?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOrderStart]);

  useEffect(() => {
    if (!session) return undefined;
    return subscribeAppVisibility(
      () => {
        setPaused(true);
        setPauseReason("Пауза: вкладка свёрнута, время сохранено");
      },
      () => {
        setPaused(false);
        setPauseReason("");
      }
    );
  }, [session]);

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
        displayTitle:
          titleOverride || res.preset_title || "Фокус по назначению врача",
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
        setNotice(
          `Сессия сохранена (+${res.xp_awarded} XP). Осталось бонусов сегодня: ${res.bonuses_remaining_today}.`
        );
      } else {
        setNotice(
          "Сессия сохранена. Дневной лимит бонусов на сегодня уже выполнен."
        );
      }
      onCompleted?.(res.xp_awarded);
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

  const remaining = session
    ? Math.max(0, session.target_seconds - activeSeconds)
    : 0;
  const pct = session
    ? Math.min(100, Math.round((activeSeconds / session.target_seconds) * 100))
    : 0;
  const canComplete = session
    ? activeSeconds >= session.min_required_seconds
    : false;
  const leftToThreshold = session
    ? Math.max(0, session.min_required_seconds - activeSeconds)
    : 0;

  return (
    <section className="surface-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Таймер фокуса</h2>
          <p className="text-xs text-slate-500">
            Короткие сессии с автопаузой при сворачивании
          </p>
        </div>
        <span className="rounded-lg bg-[#F0FDFA] border border-[#CCFBF1] px-2.5 py-1 text-[11px] font-medium text-[#0F766E] shrink-0 tabular-nums">
          +{bonusXp} XP · {used}/{limit}
        </span>
      </div>

      {notice && (
        <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] px-3 py-2 text-xs text-[#134E4A] tabular-nums">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {session ? (
        <div className="rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">
                {session.displayTitle}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Активно: {formatClock(activeSeconds)}
                {!canComplete && ` · до зачёта: ${formatClock(leftToThreshold)}`}
              </div>
            </div>
            <span className="text-2xl font-semibold text-[#0F766E] tabular-nums shrink-0">
              {formatClock(remaining)}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-white border border-[#E5E7EB] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0F766E] transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>

          {paused && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800">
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
              className="tactile-btn rounded-xl bg-white hover:bg-slate-50 border border-[#E5E7EB] px-3.5 py-2 text-xs font-medium text-slate-700"
            >
              {paused ? "Продолжить" : "Пауза"}
            </button>
            <button
              type="button"
              disabled={!canComplete || busy}
              onClick={handleComplete}
              className="tactile-btn flex-1 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:bg-slate-200 disabled:text-slate-400 py-2 text-xs font-semibold text-white"
            >
              Завершить
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="tactile-btn rounded-xl bg-white hover:bg-slate-50 border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-slate-500"
            >
              Пропустить
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {presets.map((p) => (
            <div
              key={p.code}
              className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="text-xs font-medium text-slate-900 leading-snug">
                  {p.title}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {Math.round(p.target_seconds / 60)} мин
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStart({ preset_code: p.code })}
                className="tactile-btn w-full rounded-lg bg-white hover:border-[#0F766E]/40 border border-[#E5E7EB] py-1.5 text-xs font-semibold text-[#0F766E]"
              >
                Начать
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
