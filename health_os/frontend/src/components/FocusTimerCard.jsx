import React, { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import {
  hapticImpact,
  hapticNotify,
  subscribeAppVisibility,
} from "../lib/telegram.js";
import { CheckIcon, PauseIcon, PlayIcon, TimerIcon } from "./Icons.jsx";

const RETURN_GRACE_MS = 20_000; // Окно честного возврата: 20 секунд

const SHORT_PRESET_TITLES = {
  sleep_detox_20m: "Отдых от экрана перед сном",
  warmup_10m: "Разминка для спины и шеи",
  breathing_2m: "Спокойное дыхание",
  walk_15m: "Прогулка без телефона",
};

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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [resetStatus, setResetStatus] = useState(null);
  const [error, setError] = useState("");

  const hiddenAtRef = useRef(null);
  const lastStartSpecRef = useRef(null);
  const pausedBeforeHideRef = useRef(false);
  const sessionRef = useRef(null);
  const pausedRef = useRef(false);

  sessionRef.current = session;
  pausedRef.current = paused;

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
    if (!session) {
      hiddenAtRef.current = null;
      return undefined;
    }

    const handleHidden = () => {
      if (hiddenAtRef.current === null) {
        hiddenAtRef.current = Date.now();
        pausedBeforeHideRef.current = pausedRef.current;
      }
    };

    const handleVisible = () => {
      if (hiddenAtRef.current === null) return;
      const awayMs = Math.max(0, Date.now() - hiddenAtRef.current);
      hiddenAtRef.current = null;

      const currentSession = sessionRef.current;
      if (!currentSession) return;

      if (awayMs > RETURN_GRACE_MS) {
        const awaySec = Math.round(awayMs / 1000);
        setSession(null);
        setActiveSeconds(0);
        setPaused(false);
        setNotice("");
        setError("");
        setResetStatus({
          title: currentSession.displayTitle,
          awaySeconds: awaySec,
          restartSpec: lastStartSpecRef.current,
        });
        hapticNotify("warning");
      } else if (!pausedBeforeHideRef.current) {
        const gainedSec = Math.floor(awayMs / 1000);
        if (gainedSec > 0) {
          setActiveSeconds((prev) =>
            Math.min(currentSession.target_seconds + 30, prev + gainedSec)
          );
        }
      }
    };

    return subscribeAppVisibility(handleHidden, handleVisible);
  }, [session]);

  useEffect(() => {
    if (!session || paused) return undefined;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) {
        if (hiddenAtRef.current === null) {
          hiddenAtRef.current = Date.now();
          pausedBeforeHideRef.current = false;
        }
        return;
      }
      setActiveSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [session, paused]);

  async function handleStart(spec) {
    const { preset_code, doctor_order_id, titleOverride } = spec || {};
    hapticImpact("medium");
    setBusy(true);
    setError("");
    setNotice("");
    setResetStatus(null);
    hiddenAtRef.current = null;

    try {
      const payload = {};
      if (preset_code) payload.preset_code = preset_code;
      if (doctor_order_id) payload.doctor_order_id = doctor_order_id;
      const res = await api.startFocus(payload);
      const humanTitle =
        titleOverride ||
        SHORT_PRESET_TITLES[preset_code] ||
        res.preset_title ||
        "Практика по рекомендации врача";
      lastStartSpecRef.current = {
        preset_code,
        doctor_order_id,
        titleOverride: humanTitle,
      };
      setSession({
        ...res,
        displayTitle: humanTitle,
      });
      setActiveSeconds(0);
      setPaused(false);
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete() {
    if (!session) return;

    if (
      hiddenAtRef.current !== null &&
      Date.now() - hiddenAtRef.current > RETURN_GRACE_MS
    ) {
      const awaySec = Math.round((Date.now() - hiddenAtRef.current) / 1000);
      hiddenAtRef.current = null;
      setSession(null);
      setActiveSeconds(0);
      setPaused(false);
      setResetStatus({
        title: session.displayTitle,
        awaySeconds: awaySec,
        restartSpec: lastStartSpecRef.current,
      });
      return;
    }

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
          `Практика завершена (+${res.xp_awarded} XP). Осталось с бонусом сегодня: ${res.bonuses_remaining_today}.`
        );
      } else {
        setNotice(
          "Практика сохранена. Дневной лимит очков за таймер на сегодня выполнен."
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
    hiddenAtRef.current = null;
    setSession(null);
    setActiveSeconds(0);
    setPaused(false);
    setError("");
  }

  const presets = focusInfo?.presets || [];
  const used = focusInfo?.bonuses_used_today ?? 0;
  const limit = focusInfo?.daily_bonus_limit ?? 2;
  const bonusXp = focusInfo?.bonus_xp ?? 12;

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
    <section className="surface-card p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <TimerIcon size={16} className="text-brand shrink-0" />
            <h2 className="text-sm font-semibold text-ink">Короткие практики с таймером</h2>
          </div>
          <p className="text-xs text-ink-muted">
            Выберите практику без телефона на 2–20 минут
          </p>
        </div>

        <span className="static-pill px-2.5 py-1 text-[11px] font-medium border border-app-line/70 text-ink-secondary shrink-0 tabular-nums">
          +{bonusXp} XP · {used}/{limit} сегодня
        </span>
      </div>

      {resetStatus && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2.5 animate-fade-in">
          <p className="text-xs text-amber-800 dark:text-amber-200 leading-snug tabular-nums whitespace-normal break-words">
            Сессия «{resetStatus.title}» остановлена без начисления очков: приложение было свёрнуто {resetStatus.awaySeconds} сек (допустимо до 20 сек).
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {resetStatus.restartSpec && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStart(resetStatus.restartSpec)}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs"
              >
                <PlayIcon size={11} />
                <span>Начать заново</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setResetStatus(null)}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
            >
              Скрыть
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-brand-soft border border-brand-border px-3 py-2 text-xs text-brand tabular-nums">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {session ? (
        <div className="sub-panel p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink whitespace-normal break-words">
                {session.displayTitle}
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
                Прошло: {formatClock(activeSeconds)}
                {!canComplete && ` · до зачёта: ${formatClock(leftToThreshold)}`}
              </div>
            </div>
            <span className="text-2xl font-bold text-brand tabular-nums shrink-0">
              {formatClock(remaining)}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-app-card border border-app-line overflow-hidden">
            <div
              className="h-full rounded-full bg-brand transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>

          <p className="text-[11px] text-ink-muted leading-snug">
            Окно возврата при сворачивании вкладки — до 20 секунд.
          </p>

          {paused && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
              Таймер поставлен на паузу
            </div>
          )}

          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                hapticImpact("light");
                setPaused((p) => !p);
              }}
              className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
            >
              {paused ? <PlayIcon size={12} /> : <PauseIcon size={12} />}
              <span>{paused ? "Продолжить" : "Пауза"}</span>
            </button>
            <button
              type="button"
              disabled={!canComplete || busy}
              onClick={handleComplete}
              className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl disabled:opacity-40 py-2 px-3 text-xs"
            >
              <CheckIcon size={13} />
              <span>Завершить</span>
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="btn-secondary rounded-xl px-3 py-2 text-xs text-ink-secondary"
            >
              Отменить
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {presets.map((p) => {
            const label = SHORT_PRESET_TITLES[p.code] || p.title;
            const mins = Math.round(p.target_seconds / 60);
            return (
              <button
                key={p.code}
                type="button"
                disabled={busy}
                onClick={() => handleStart({ preset_code: p.code })}
                className="interactive-card p-3 text-left flex items-center justify-between gap-3 disabled:opacity-50"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
                    {label}
                  </div>
                  <div className="text-[11px] text-ink-muted tabular-nums">
                    {mins} мин · без экрана
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-brand-soft border border-brand-border px-2.5 py-1.5 text-[11px] font-semibold text-brand shrink-0">
                  <PlayIcon size={11} />
                  <span>Начать</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
