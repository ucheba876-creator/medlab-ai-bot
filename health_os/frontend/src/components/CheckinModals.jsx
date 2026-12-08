import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { InfoIcon } from "./Icons.jsx";
import {
  hapticImpact,
  hapticNotify,
  hapticSelection,
} from "../lib/telegram.js";

const HYDRATION_OPTIONS = [
  { code: "under_1l", label: "До 1 л" },
  { code: "1_2l", label: "1–2 л" },
  { code: "2_3l", label: "2–3 л" },
  { code: "3l_plus", label: "3+ л" },
];

const ACTIVITY_OPTIONS = [
  { code: "minimal", label: "Минимум движения" },
  { code: "short_walk", label: "Короткая прогулка" },
  { code: "active_day", label: "Активный день" },
  { code: "workout", label: "Тренировка" },
];

const STRESS_OPTIONS = [
  { code: "calm", label: "Спокойно" },
  { code: "tension", label: "Умеренное напряжение" },
  { code: "high_stress", label: "Высокий стресс" },
  { code: "exhaustion", label: "Истощение" },
];

export default function CheckinModals({
  sphere,
  todayCheckin,
  recentNutritionEntries = [],
  clarificationNotice = false,
  busy,
  onClose,
  onSaveSleep,
  onSaveStress,
  onSaveNutrition,
  onSaveActivity,
}) {
  // Сон: один ползунок (шаг 0.5 ч) + «Всё было нормально» ИЛИ текстовое поле «Как спалось?»
  const [sleepHours, setSleepHours] = useState(7.5);
  const [sleepMode, setSleepMode] = useState("all_good"); // "all_good" | "note"
  const [sleepNote, setSleepNote] = useState("");

  // Питание и жидкость
  const [nutritionText, setNutritionText] = useState("");
  const [hydrationLevel, setHydrationLevel] = useState("1_2l");

  // Движение
  const [activityLevel, setActivityLevel] = useState("short_walk");
  const [activityNote, setActivityNote] = useState("");
  const [activitySteps, setActivitySteps] = useState("");

  // Стресс
  const [stressState, setStressState] = useState("calm");
  const [stressNote, setStressNote] = useState("");

  useEffect(() => {
    if (!sphere) return;

    const initialSleep =
      typeof todayCheckin?.sleep_hours === "number" &&
      todayCheckin.sleep_hours > 0
        ? todayCheckin.sleep_hours
        : 7.5;
    setSleepHours(initialSleep);

    const existingSleepNote = (todayCheckin?.sleep_note || "").trim();
    if (existingSleepNote) {
      setSleepMode("note");
      setSleepNote(existingSleepNote);
    } else {
      setSleepMode("all_good");
      setSleepNote("");
    }

    setNutritionText(todayCheckin?.nutrition_text || "");
    setHydrationLevel(todayCheckin?.hydration_level || "1_2l");

    setActivityLevel(todayCheckin?.activity_level || "short_walk");
    const rawActNote = (todayCheckin?.activity_note || "").trim();
    const isAutoTitle =
      rawActNote === todayCheckin?.activity_level_label ||
      rawActNote === "Движение за день";
    setActivityNote(isAutoTitle ? "" : rawActNote);
    const stepsNum = Number(todayCheckin?.activity_steps || 0);
    setActivitySteps(stepsNum > 0 ? String(stepsNum) : "");

    setStressState(todayCheckin?.stress_state || "calm");
    setStressNote(todayCheckin?.stress_note || "");
  }, [sphere, todayCheckin]);

  useEffect(() => {
    if (!sphere) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sphere, onClose]);

  if (!sphere) return null;

  function insertRecentMeal(entry) {
    hapticSelection();
    setNutritionText((prev) => {
      const cleanPrev = prev.trim();
      if (!cleanPrev) return entry;
      if (cleanPrev.toLowerCase().includes(entry.toLowerCase())) return cleanPrev;
      return `${cleanPrev}, ${entry}`.slice(0, 600);
    });
  }

  const historyItems = Array.isArray(recentNutritionEntries)
    ? recentNutritionEntries.slice(0, 5)
    : [];

  const showNutritionClarify =
    clarificationNotice ||
    Boolean(todayCheckin?.nlp_flags?.nutrition?.needs_clarification);

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-app-card border border-app-line p-5 space-y-4 max-h-[88vh] overflow-y-auto animate-sheet-up shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ink">
            {sphere === "sleep" && "Сон"}
            {sphere === "nutrition" && "Питание и жидкость"}
            {sphere === "activity" && "Движение"}
            {sphere === "stress" && "Стресс"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
          >
            Закрыть
          </button>
        </div>

        {/* 1. СОН: один чистый ползунок (шаг 0.5 ч) + «Всё было нормально» ИЛИ текстовое поле «Как спалось?» */}
        {sphere === "sleep" && (
          <div className="space-y-4">
            <div className="sub-panel p-4 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-ink-secondary">
                  Длительность сна
                </span>
                <span className="text-2xl font-bold text-brand tabular-nums">
                  {String(sleepHours).replace(".", ",")}{" "}
                  <span className="text-sm font-medium text-ink-secondary">
                    ч
                  </span>
                </span>
              </div>

              <input
                type="range"
                min={3}
                max={12}
                step={0.5}
                aria-label="Длительность сна в часах"
                value={Math.max(3, Math.min(12, sleepHours))}
                onChange={(e) => {
                  hapticSelection();
                  setSleepHours(parseFloat(e.target.value));
                }}
                className="w-full accent-[var(--brand)] cursor-pointer"
              />

              <div className="flex justify-between text-[11px] text-ink-muted tabular-nums">
                <span>3 ч</span>
                <span>7–8,5 ч</span>
                <span>12 ч</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setSleepMode("all_good");
                  }}
                  className={`tactile-btn rounded-xl px-3 py-2.5 text-xs font-semibold border ${
                    sleepMode === "all_good"
                      ? "bg-brand-soft border-brand text-brand"
                      : "bg-app-subtle border-app-line text-ink-secondary"
                  }`}
                >
                  Всё было нормально
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setSleepMode("note");
                  }}
                  className={`tactile-btn rounded-xl px-3 py-2.5 text-xs font-semibold border ${
                    sleepMode === "note"
                      ? "bg-brand-soft border-brand text-brand"
                      : "bg-app-subtle border-app-line text-ink-secondary"
                  }`}
                >
                  Как спалось?
                </button>
              </div>

              {sleepMode === "note" && (
                <div className="space-y-1.5 animate-fade-in">
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={sleepNote}
                    onChange={(e) => setSleepNote(e.target.value)}
                    placeholder="Например: просыпался ночью, не мог уснуть до 3 ночи"
                    className="input-field w-full px-3 py-2 text-xs leading-relaxed resize-none"
                  />
                  <p className="text-[11px] text-ink-muted">
                    Примеры: «просыпался ночью», «не мог уснуть до 3 ночи».
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                const isAllGood =
                  sleepMode === "all_good" || !sleepNote.trim();
                onSaveSleep({
                  sleep_hours: Number(sleepHours),
                  sleep_all_good: isAllGood,
                  sleep_note: isAllGood ? "" : sleepNote.trim(),
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* 2. ПИТАНИЕ И ЖИДКОСТЬ: свободный текст + мини-история 3–5 записей + 4 кнопки жидкости */}
        {sphere === "nutrition" && (
          <div className="space-y-4">
            {showNutritionClarify && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2 animate-fade-in">
                <InfoIcon
                  size={15}
                  className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300"
                />
                <div className="space-y-1">
                  <p>
                    Уточните, пожалуйста, что это за блюдо или какие основные
                    продукты были внутри — система не додумывает состав
                    автоматически.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="text-[11px] font-semibold underline"
                  >
                    Оставить запись без уточнения
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary block">
                Что ели сегодня (свободным текстом, без калорий)
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={nutritionText}
                onChange={(e) => setNutritionText(e.target.value)}
                placeholder="Например: овсянка с бананом, куриный суп, салат из огурцов и томатов"
                className="input-field w-full px-3 py-2.5 text-xs leading-relaxed resize-none"
              />
            </div>

            {historyItems.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] text-ink-muted block">
                  Недавние записи (вставка в 1 нажатие):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {historyItems.map((entry, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => insertRecentMeal(entry)}
                      className="tactile-btn rounded-xl bg-app-subtle hover:bg-brand-soft border border-app-line hover:border-brand-border px-2.5 py-1.5 text-[11px] text-ink-secondary hover:text-brand text-left max-w-full"
                    >
                      <span className="line-clamp-1 break-all">{entry}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="sub-panel p-3.5 space-y-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-ink">
                  Объём жидкости за день
                </div>
                <div className="text-[11px] text-ink-muted">
                  вода, чай, супы — без газировки
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {HYDRATION_OPTIONS.map((opt) => {
                  const active = hydrationLevel === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setHydrationLevel(opt.code);
                      }}
                      className={`tactile-btn rounded-xl py-2 px-1.5 text-xs font-semibold tabular-nums border ${
                        active
                          ? "bg-brand text-brand-on border-brand"
                          : "bg-app-card text-ink-secondary border-app-line hover:border-app-strong"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                onSaveNutrition({
                  nutrition_text: nutritionText.trim(),
                  hydration_level: hydrationLevel,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* 3. ДВИЖЕНИЕ: 4 честные кнопки + необязательное описание нагрузки + мелкое поле шагов */}
        {sphere === "activity" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary block">
                Уровень движения за сегодня
              </span>
              <div className="grid grid-cols-2 gap-2">
                {ACTIVITY_OPTIONS.map((opt) => {
                  const active = activityLevel === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setActivityLevel(opt.code);
                      }}
                      className={`tactile-btn rounded-xl p-3 text-left text-xs font-semibold border ${
                        active
                          ? "bg-brand-soft border-brand text-brand"
                          : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-ink-muted block">
                Описание нагрузки (необязательно)
              </label>
              <input
                type="text"
                maxLength={400}
                value={activityNote}
                onChange={(e) => setActivityNote(e.target.value)}
                placeholder="Например: прогулка в парке, разминка для спины, бассейн"
                className="input-field w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1 border-t border-app-line">
              <label className="text-[11px] text-ink-muted">
                Шаги за день (необязательно):
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={60000}
                step={500}
                placeholder="Напр. 6500"
                value={activitySteps}
                onChange={(e) => setActivitySteps(e.target.value)}
                className="input-field w-28 px-2.5 py-1.5 text-xs text-right tabular-nums"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                const parsedSteps = activitySteps.trim()
                  ? Math.max(0, Math.min(60000, Number(activitySteps) || 0))
                  : 0;
                onSaveActivity({
                  activity_level: activityLevel,
                  activity_note: activityNote.trim(),
                  activity_steps: parsedSteps,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* 4. СТРЕСС: 4 понятные кнопки + необязательное поле «Из-за чего?» */}
        {sphere === "stress" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary block">
                Состояние за сегодня
              </span>
              <div className="grid grid-cols-2 gap-2">
                {STRESS_OPTIONS.map((opt) => {
                  const active = stressState === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setStressState(opt.code);
                      }}
                      className={`tactile-btn rounded-xl p-3 text-left text-xs font-semibold border ${
                        active
                          ? "bg-brand-soft border-brand text-brand"
                          : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-ink-muted block">
                Из-за чего? (необязательно)
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={stressNote}
                onChange={(e) => setStressNote(e.target.value)}
                placeholder="Например: учёба, работа, ссоры, недосып"
                className="input-field w-full px-3 py-2 text-xs leading-relaxed resize-none"
              />
              <p className="text-[11px] text-ink-muted">
                Примеры: «учёба, работа, ссоры, недосып».
              </p>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                onSaveStress({
                  stress_state: stressState,
                  stress_note: stressNote.trim(),
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalNode, document.body)
    : modalNode;
}
