import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLang } from "../i18n.js";
import { CloseIcon, InfoIcon, PlusIcon } from "./Icons.jsx";
import {
  hapticImpact,
  hapticNotify,
  hapticSelection,
} from "../lib/telegram.js";

const SLEEP_CHIP_CODES = [
  "ok",
  "hard_to_fall_asleep",
  "night_waking",
  "late_bedtime",
  "noise_environment",
];

const HYDRATION_CODES = ["under_1l", "1_2l", "2_3l", "3l_plus"];
const ACTIVITY_CODES = ["minimal", "short_walk", "active_day", "workout"];
const INTENSITY_CODES = ["light", "moderate", "high"];
const STRESS_CODES = ["calm", "tension", "high_stress", "exhaustion"];

export default function CheckinModals({
  sphere,
  todayCheckin,
  recentNutritionEntries = [],
  unrecognizedNutritionItems = [],
  busy,
  onClose,
  onSaveSleep,
  onSaveStress,
  onSaveNutrition,
  onSaveActivity,
}) {
  const { t, formatDecimal } = useLang();
  // Сон: ползунок длительности (шаг 0.5 ч) + 5 быстрых кнопок-чипов
  const [sleepHours, setSleepHours] = useState(7.5);
  const [sleepTags, setSleepTags] = useState(["ok"]);

  // Питание и жидкость: список приёмов пищи за сегодня + одна строка добавления + 4 уровня жидкости
  const [mealEntries, setMealEntries] = useState([]);
  const [newMealInput, setNewMealInput] = useState("");
  const [hydrationLevel, setHydrationLevel] = useState("1_2l");

  // Движение и тренировки
  const [activityLevel, setActivityLevel] = useState("short_walk");
  const [activityIntensity, setActivityIntensity] = useState("moderate");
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

    const existingTags = Array.isArray(todayCheckin?.sleep_tags)
      ? todayCheckin.sleep_tags.filter(Boolean)
      : [];
    setSleepTags(existingTags.length > 0 ? existingTags : ["ok"]);

    const existingEntries = Array.isArray(todayCheckin?.nutrition_entries)
      ? todayCheckin.nutrition_entries.filter(Boolean)
      : todayCheckin?.nutrition_text
      ? [todayCheckin.nutrition_text]
      : [];
    setMealEntries(existingEntries);
    setNewMealInput("");
    setHydrationLevel(todayCheckin?.hydration_level || "1_2l");

    setActivityLevel(todayCheckin?.activity_level || "short_walk");
    setActivityIntensity(todayCheckin?.activity_intensity || "moderate");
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

  function handleToggleSleepTag(code) {
    hapticSelection();
    if (code === "ok") {
      setSleepTags(["ok"]);
      return;
    }
    setSleepTags((prev) => {
      const withoutOk = prev.filter((c) => c !== "ok");
      if (withoutOk.includes(code)) {
        const next = withoutOk.filter((c) => c !== code);
        return next.length > 0 ? next : ["ok"];
      }
      return [...withoutOk, code];
    });
  }

  function handleAddMealEntry(rawText) {
    const clean = String(rawText ?? newMealInput).trim();
    if (!clean) return;
    hapticSelection();
    setMealEntries((prev) => [...prev, clean.slice(0, 200)].slice(0, 15));
    if (rawText === undefined) {
      setNewMealInput("");
    }
  }

  function handleRemoveMealEntry(idx) {
    hapticImpact("light");
    setMealEntries((prev) => prev.filter((_, i) => i !== idx));
  }

  const historyItems = Array.isArray(recentNutritionEntries)
    ? recentNutritionEntries.slice(0, 5)
    : [];

  const activeUnrecognized =
    Array.isArray(unrecognizedNutritionItems) &&
    unrecognizedNutritionItems.length > 0
      ? unrecognizedNutritionItems
      : Array.isArray(todayCheckin?.unrecognized_nutrition_items)
      ? todayCheckin.unrecognized_nutrition_items
      : [];

  const sleepZoneHint =
    sleepHours < 5
      ? { label: t("modal.sleepZoneCritical"), cls: "text-red-600 dark:text-red-400" }
      : sleepHours < 7
      ? { label: t("modal.sleepZoneDeficit"), cls: "text-amber-700 dark:text-amber-300" }
      : { label: t("modal.sleepZoneNormal"), cls: "text-brand" };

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
            {sphere === "sleep" && t("modal.sleepTitle")}
            {sphere === "nutrition" && t("modal.nutritionTitle")}
            {sphere === "activity" && t("modal.activityTitle")}
            {sphere === "stress" && t("modal.stressTitle")}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
          >
            {t("common.close")}
          </button>
        </div>

        {/* 1. СОН: ползунок длительности + 5 быстрых кнопок-чипов */}
        {sphere === "sleep" && (
          <div className="space-y-4">
            <div className="sub-panel p-4 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-ink-secondary">
                  {t("modal.sleepDuration")}
                </span>
                <div className="text-right">
                  <span className="text-2xl font-bold text-brand tabular-nums">
                    {formatDecimal(sleepHours)}{" "}
                    <span className="text-sm font-medium text-ink-secondary">
                      {t("common.hoursShort")}
                    </span>
                  </span>
                </div>
              </div>

              <input
                type="range"
                min={3}
                max={12}
                step={0.5}
                aria-label={t("modal.sleepDurationAria")}
                value={Math.max(3, Math.min(12, sleepHours))}
                onChange={(e) => {
                  hapticSelection();
                  setSleepHours(parseFloat(e.target.value));
                }}
                className="w-full accent-[var(--brand)] cursor-pointer"
              />

              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="text-ink-muted">
                  3 {t("common.hoursShort")}
                </span>
                <span className={`font-medium ${sleepZoneHint.cls}`}>
                  {sleepZoneHint.label}
                </span>
                <span className="text-ink-muted">
                  12 {t("common.hoursShort")}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-ink-secondary block">
                {t("modal.sleepFeatures")}
              </span>
              <div className="flex flex-wrap gap-2">
                {SLEEP_CHIP_CODES.map((code) => {
                  const active = sleepTags.includes(code);
                  const isOk = code === "ok";
                  return (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleToggleSleepTag(code)}
                      className={`tactile-btn rounded-xl px-3 py-2 text-xs font-semibold border text-left ${
                        active
                          ? isOk
                            ? "bg-brand-soft border-brand text-brand"
                            : "bg-amber-500/15 border-amber-500 text-amber-800 dark:text-amber-300"
                          : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
                      }`}
                    >
                      {t(`modal.sleepChip.${code}`)}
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
                onSaveSleep({
                  sleep_hours: Number(sleepHours),
                  sleep_tags: sleepTags.length > 0 ? sleepTags : ["ok"],
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? t("common.saving") : t("common.save")}
            </button>
          </div>
        )}

        {/* 2. ПИТАНИЕ И ЖИДКОСТЬ */}
        {sphere === "nutrition" && (
          <div className="space-y-4">
            {mealEntries.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-ink-muted">
                  <span>
                    {t("modal.mealsLoggedToday", { count: mealEntries.length })}
                  </span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                  {mealEntries.map((entry, idx) => (
                    <div
                      key={`${idx}-${entry.slice(0, 12)}`}
                      className="sub-panel px-3 py-2 flex items-center justify-between gap-2 text-xs text-ink"
                    >
                      <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">
                        {entry}
                      </span>
                      <button
                        type="button"
                        aria-label={t("modal.removeEntryAria")}
                        onClick={() => handleRemoveMealEntry(idx)}
                        className="tactile-btn rounded-lg p-1 text-ink-muted hover:text-rose-500 shrink-0"
                      >
                        <CloseIcon size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary block">
                {t("modal.addMealLabel")}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={200}
                  value={newMealInput}
                  onChange={(e) => setNewMealInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddMealEntry();
                    }
                  }}
                  placeholder={t("modal.addMealPlaceholder")}
                  className="input-field flex-1 min-w-0 px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!newMealInput.trim()}
                  onClick={() => handleAddMealEntry()}
                  className="btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs text-brand disabled:opacity-40 shrink-0"
                >
                  <PlusIcon size={13} />
                  <span>{t("common.add")}</span>
                </button>
              </div>

              {activeUnrecognized.length > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-snug flex items-start gap-2 animate-fade-in">
                  <InfoIcon
                    size={13}
                    className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300"
                  />
                  <span className="whitespace-normal break-words">
                    {t("modal.unrecognizedAlert", {
                      items: activeUnrecognized.join("», «"),
                    })}
                  </span>
                </div>
              )}
            </div>

            {historyItems.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] text-ink-muted block">
                  {t("modal.recentMeals")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {historyItems.map((entry, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAddMealEntry(entry)}
                      className="tactile-btn rounded-xl bg-app-subtle hover:bg-brand-soft border border-app-line hover:border-brand-border px-2.5 py-1.5 text-[11px] text-ink-secondary hover:text-brand text-left max-w-full"
                    >
                      <span className="line-clamp-1 break-all">+ {entry}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="sub-panel p-3.5 space-y-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-ink">
                  {t("modal.fluidTitle")}
                </div>
                <div className="text-[11px] text-ink-muted">
                  {t("modal.fluidSubtitle")}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {HYDRATION_CODES.map((code) => {
                  const active = hydrationLevel === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setHydrationLevel(code);
                      }}
                      className={`tactile-btn rounded-xl py-2 px-1.5 text-xs font-semibold tabular-nums border ${
                        active
                          ? "bg-brand text-brand-on border-brand"
                          : "bg-app-card text-ink-secondary border-app-line hover:border-app-strong"
                      }`}
                    >
                      {t(`modal.hyd.${code}`)}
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
                const pending = newMealInput.trim();
                const finalList = pending
                  ? [...mealEntries, pending.slice(0, 200)].slice(0, 15)
                  : mealEntries;
                if (pending) {
                  setMealEntries(finalList);
                  setNewMealInput("");
                }
                onSaveNutrition({
                  nutrition_entries: finalList,
                  hydration_level: hydrationLevel,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? t("common.saving") : t("common.save")}
            </button>
          </div>
        )}

        {/* 3. ДВИЖЕНИЕ */}
        {sphere === "activity" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary block">
                {t("modal.actLevelTitle")}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {ACTIVITY_CODES.map((code) => {
                  const active = activityLevel === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setActivityLevel(code);
                      }}
                      className={`tactile-btn rounded-xl p-3 text-left border space-y-0.5 ${
                        active
                          ? "bg-brand-soft border-brand text-brand"
                          : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
                      }`}
                    >
                      <div className="text-xs font-semibold text-ink leading-snug">
                        {t(`modal.act.${code}.label`)}
                      </div>
                      <div className="text-[10px] text-ink-muted leading-snug">
                        {t(`modal.act.${code}.guide`)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activityLevel === "workout" ? (
              <div className="sub-panel p-3.5 space-y-3 animate-fade-in">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-ink block">
                    {t("modal.workoutQuestion")}
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={activityNote}
                    onChange={(e) => setActivityNote(e.target.value)}
                    placeholder={t("modal.workoutPlaceholder")}
                    className="input-field w-full px-3 py-2 text-xs bg-app-card"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-ink-secondary block">
                    {t("modal.intensityTitle")}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {INTENSITY_CODES.map((code) => {
                      const active = activityIntensity === code;
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => {
                            hapticSelection();
                            setActivityIntensity(code);
                          }}
                          className={`tactile-btn rounded-xl py-2 px-2 text-xs font-semibold border ${
                            active
                              ? "bg-brand text-brand-on border-brand"
                              : "bg-app-card text-ink-secondary border-app-line hover:border-app-strong"
                          }`}
                        >
                          {t(`modal.int.${code}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs text-ink-muted block">
                  {t("modal.noteOptional")}
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={activityNote}
                  onChange={(e) => setActivityNote(e.target.value)}
                  placeholder={t("modal.actNotePlaceholder")}
                  className="input-field w-full px-3 py-2 text-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1 border-t border-app-line">
              <label className="text-[11px] text-ink-muted">
                {t("modal.stepsLabel")}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100000}
                step={500}
                placeholder={t("modal.stepsPlaceholder")}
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
                  ? Math.max(0, Math.min(100000, Number(activitySteps) || 0))
                  : 0;
                onSaveActivity({
                  activity_level: activityLevel,
                  activity_intensity:
                    activityLevel === "workout" ? activityIntensity : "",
                  activity_note: activityNote.trim(),
                  activity_steps: parsedSteps,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? t("common.saving") : t("common.save")}
            </button>
          </div>
        )}

        {/* 4. СТРЕСС */}
        {sphere === "stress" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary block">
                {t("modal.stressStateTitle")}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {STRESS_CODES.map((code) => {
                  const active = stressState === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setStressState(code);
                      }}
                      className={`tactile-btn rounded-xl p-3 text-left text-xs font-semibold border ${
                        active
                          ? "bg-brand-soft border-brand text-brand"
                          : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
                      }`}
                    >
                      {t(`modal.stress.${code}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-ink-muted block">
                {t("modal.stressReasonLabel")}
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={stressNote}
                onChange={(e) => setStressNote(e.target.value)}
                placeholder={t("modal.stressReasonPlaceholder")}
                className="input-field w-full px-3 py-2 text-xs leading-relaxed resize-none"
              />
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
              {busy ? t("common.saving") : t("common.save")}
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
