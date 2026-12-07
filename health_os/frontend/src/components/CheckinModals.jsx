import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  hapticImpact,
  hapticNotify,
  hapticSelection,
} from "../lib/telegram.js";

const SLEEP_PRESETS = [5, 6, 7, 7.5, 8, 9];

const SLEEP_QUALITIES = [
  {
    code: "groggy",
    label: "Не выспался",
    hint: "Тяжёлый подъём",
  },
  {
    code: "normal",
    label: "Нормально",
    hint: "Ровное состояние",
  },
  {
    code: "refreshed",
    label: "Бодро",
    hint: "Свежая голова",
  },
];

const STRESS_LEVELS = [
  { val: 1, label: "Спокойно" },
  { val: 2, label: "Ровно" },
  { val: 3, label: "Умеренно" },
  { val: 4, label: "Плотно" },
  { val: 5, label: "Тяжело" },
];

const STRESS_REASONS = [
  "Учёба",
  "Недосып",
  "Усталость",
  "Работа",
  "Спокойный день",
];

const MEAL_TAGS = [
  { id: "homemade", label: "Домашняя еда" },
  { id: "protein", label: "Белок" },
  { id: "vegetables", label: "Овощи" },
  { id: "fruit", label: "Фрукты" },
  { id: "sweet", label: "Сладкое" },
  { id: "fastfood", label: "Фастфуд" },
  { id: "late_meal", label: "Поздний ужин" },
];

const QUICK_STEP_OPTIONS = [3000, 5000, 7500, 10000];

export default function CheckinModals({
  sphere,
  todayCheckin,
  dailyRhythm,
  activityLibrary,
  busy,
  onClose,
  onSaveSleep,
  onSaveStress,
  onSaveNutrition,
  onSaveActivity,
}) {
  const [sleepHours, setSleepHours] = useState(7.5);
  const [sleepQuality, setSleepQuality] = useState("normal");
  const [stressLevel, setStressLevel] = useState(2);
  const [stressReason, setStressReason] = useState("");
  const [mealTags, setMealTags] = useState([]);
  const [waterGlasses, setWaterGlasses] = useState(5);
  const [actMinutes, setActMinutes] = useState(0);
  const [actSteps, setActSteps] = useState(0);
  const [actTitle, setActTitle] = useState("");

  useEffect(() => {
    if (!sphere) return;
    const initialSleep =
      typeof todayCheckin?.sleep_hours === "number" &&
      todayCheckin.sleep_hours > 0
        ? todayCheckin.sleep_hours
        : 7.5;
    setSleepHours(initialSleep);
    setSleepQuality(todayCheckin?.sleep_quality || "normal");
    setStressLevel(todayCheckin?.stress_level || 2);
    setStressReason(todayCheckin?.stress_reason || "");
    setMealTags(todayCheckin?.meals_tags || []);
    setWaterGlasses(
      todayCheckin?.water_glasses ??
        (dailyRhythm?.water_target_glasses || 6)
    );
    setActMinutes(Number(todayCheckin?.activity_minutes || 0));
    setActSteps(Number(todayCheckin?.activity_steps || 0));
    setActTitle(todayCheckin?.activity_title || "");
  }, [sphere, todayCheckin, dailyRhythm]);

  useEffect(() => {
    if (!sphere) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sphere, onClose]);

  if (!sphere) return null;

  function toggleTag(id) {
    hapticSelection();
    setMealTags((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function adjustSleepHours(delta) {
    hapticSelection();
    setSleepHours((prev) => {
      const next = Math.round((Number(prev || 7.5) + delta) * 2) / 2;
      return Math.max(2.0, Math.min(13.0, next));
    });
  }

  const targetMin = Number(dailyRhythm?.activity_target_minutes || 30);
  const targetSteps = Number(dailyRhythm?.activity_target_steps || 7500);
  const rhythmTitle = dailyRhythm?.title || "Стандартный";

  const previewActRatio =
    (Math.max(0, Number(actMinutes) || 0) / Math.max(1, targetMin)) +
    (Math.max(0, Number(actSteps) || 0) / Math.max(1, targetSteps));
  const previewActPct =
    previewActRatio <= 0
      ? 0
      : Math.min(100, Math.max(5, Math.round(100 * previewActRatio)));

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
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-ink">
            {sphere === "sleep" && "Сон и самочувствие"}
            {sphere === "stress" && "Уровень стресса"}
            {sphere === "nutrition" && "Питание и вода"}
            {sphere === "activity" && "Активность за день"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
          >
            Закрыть
          </button>
        </div>

        {/* СОН: интуитивный выбор часов + короткая оценка качества сна */}
        {sphere === "sleep" && (
          <div className="space-y-4">
            <div className="sub-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink-secondary">
                  Сколько спали этой ночью
                </span>
                <span className="text-[11px] text-ink-muted tabular-nums">
                  Ориентир: 7–8.5 ч
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-label="Меньше на полчаса"
                  onClick={() => adjustSleepHours(-0.5)}
                  className="tactile-btn w-11 h-11 rounded-xl bg-app-card border border-app-line text-base font-semibold text-ink"
                >
                  −
                </button>
                <div className="text-center">
                  <div className="text-3xl font-bold text-brand tabular-nums">
                    {sleepHours}{" "}
                    <span className="text-base font-medium text-ink-secondary">
                      ч
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Больше на полчаса"
                  onClick={() => adjustSleepHours(0.5)}
                  className="tactile-btn w-11 h-11 rounded-xl bg-app-card border border-app-line text-base font-semibold text-ink"
                >
                  +
                </button>
              </div>

              <input
                type="range"
                min={3}
                max={11}
                step={0.5}
                value={Math.max(3, Math.min(11, sleepHours))}
                onChange={(e) => {
                  hapticSelection();
                  setSleepHours(parseFloat(e.target.value));
                }}
                className="w-full accent-[var(--brand)] cursor-pointer"
              />

              <div className="grid grid-cols-6 gap-1.5 tabular-nums">
                {SLEEP_PRESETS.map((h) => {
                  const active = Number(sleepHours) === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setSleepHours(h);
                      }}
                      className={`tactile-btn rounded-lg py-1.5 text-xs font-medium border ${
                        active
                          ? "bg-brand text-brand-on border-brand"
                          : "bg-app-card text-ink-secondary border-app-line hover:border-app-strong"
                      }`}
                    >
                      {h} ч
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-ink-secondary block">
                Как самочувствие после сна
              </span>
              <div className="grid grid-cols-3 gap-2">
                {SLEEP_QUALITIES.map((q) => {
                  const active = sleepQuality === q.code;
                  return (
                    <button
                      key={q.code}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setSleepQuality(q.code);
                      }}
                      className={`tactile-btn rounded-xl p-2.5 text-left border ${
                        active
                          ? "bg-brand-soft border-brand text-brand"
                          : "bg-app-subtle border-app-line text-ink-secondary"
                      }`}
                    >
                      <div className="text-xs font-semibold text-ink">
                        {q.label}
                      </div>
                      <div className="text-[10px] text-ink-muted mt-0.5 leading-tight">
                        {q.hint}
                      </div>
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
                  sleep_quality: sleepQuality,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить сон"}
            </button>
          </div>
        )}

        {/* СТРЕСС */}
        {sphere === "stress" && (
          <div className="space-y-4">
            <div className="grid grid-cols-5 gap-1.5">
              {STRESS_LEVELS.map((item) => {
                const active = stressLevel === item.val;
                return (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setStressLevel(item.val);
                    }}
                    className={`tactile-btn flex flex-col items-center rounded-xl py-2.5 px-1 border ${
                      active
                        ? "bg-brand-soft border-brand text-brand"
                        : "bg-app-subtle border-app-line text-ink-secondary"
                    }`}
                  >
                    <span className="text-base font-semibold tabular-nums">
                      {item.val}
                    </span>
                    <span className="text-[10px] mt-0.5 leading-tight text-center whitespace-normal break-words">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-ink-muted">Основной фактор:</span>
              <div className="flex flex-wrap gap-1.5">
                {STRESS_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setStressReason(reason);
                    }}
                    className={`tactile-btn rounded-lg px-2.5 py-1.5 text-xs border ${
                      stressReason === reason
                        ? "bg-brand-soft border-brand text-brand font-medium"
                        : "bg-app-subtle border-app-line text-ink-secondary"
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Короткая заметка о состоянии"
                value={stressReason}
                onChange={(e) => setStressReason(e.target.value)}
                className="input-field w-full px-3 py-2 text-xs mt-2"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                onSaveStress({
                  stress_level: stressLevel,
                  stress_reason: stressReason,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* ПИТАНИЕ */}
        {sphere === "nutrition" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs text-ink-muted">
                Что было в рационе сегодня (без подсчёта калорий):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {MEAL_TAGS.map((tag) => {
                  const active = mealTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`tactile-btn rounded-xl px-3 py-1.5 text-xs font-medium border ${
                        active
                          ? "bg-brand border-brand text-brand-on"
                          : "bg-app-subtle border-app-line text-ink-secondary"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sub-panel p-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-ink">Вода сегодня</div>
                <div className="text-[11px] text-ink-muted tabular-nums">
                  Стаканы по 250 мл · норма ритма:{" "}
                  {dailyRhythm?.water_target_glasses || 6} ст.
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Уменьшить"
                  onClick={() => {
                    hapticSelection();
                    setWaterGlasses((w) => Math.max(0, w - 1));
                  }}
                  className="tactile-btn w-8 h-8 rounded-lg bg-app-card border border-app-line text-ink font-semibold"
                >
                  −
                </button>
                <span className="text-base font-bold text-brand w-6 text-center tabular-nums">
                  {waterGlasses}
                </span>
                <button
                  type="button"
                  aria-label="Увеличить"
                  onClick={() => {
                    hapticSelection();
                    setWaterGlasses((w) => Math.min(16, w + 1));
                  }}
                  className="tactile-btn w-8 h-8 rounded-lg bg-app-card border border-app-line text-ink font-semibold"
                >
                  +
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                onSaveNutrition({
                  meals_tags: mealTags,
                  water_glasses: waterGlasses,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* АКТИВНОСТЬ: честное заполнение по дневной норме выбранного ритма (минуты + шаги) */}
        {sphere === "activity" && (
          <div className="space-y-3.5">
            <div className="sub-panel p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">
                  Ритм «{rhythmTitle}»
                </span>
                <span className="font-bold text-brand tabular-nums">
                  Кольцо: {previewActPct}/100
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-app-card border border-app-line overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-300"
                  style={{ width: `${previewActPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-muted tabular-nums">
                <span>
                  Дневная норма: {targetMin} мин или{" "}
                  {targetSteps.toLocaleString("ru-RU")} шагов
                </span>
                {(actMinutes > 0 || actSteps > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticImpact("light");
                      setActMinutes(0);
                      setActSteps(0);
                      setActTitle("");
                    }}
                    className="text-ink-secondary hover:text-ink underline"
                  >
                    Сбросить
                  </button>
                )}
              </div>
            </div>

            {/* Минуты реальной активности / тренировки */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink-secondary">
                  Активные минуты / тренировка
                </span>
                <span className="font-semibold text-ink tabular-nums">
                  {actMinutes} / {targetMin} мин
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setActMinutes((m) => Math.max(0, Number(m || 0) - 5));
                  }}
                  className="tactile-btn w-9 h-9 rounded-xl bg-app-subtle border border-app-line text-sm font-semibold text-ink"
                >
                  −5
                </button>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={actMinutes}
                  onChange={(e) =>
                    setActMinutes(
                      Math.max(0, Math.min(300, Number(e.target.value) || 0))
                    )
                  }
                  className="input-field w-20 px-2.5 py-2 text-xs text-center font-semibold tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setActMinutes((m) => Math.min(300, Number(m || 0) + 5));
                  }}
                  className="tactile-btn w-9 h-9 rounded-xl bg-app-subtle border border-app-line text-sm font-semibold text-ink"
                >
                  +5
                </button>
                <input
                  type="text"
                  placeholder="Вид движения (прогулка, зал…)"
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  className="input-field flex-1 px-3 py-2 text-xs min-w-0"
                />
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {(activityLibrary || []).map((card) => (
                  <div
                    key={card.code}
                    className="sub-panel flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-ink leading-snug whitespace-normal break-words">
                        {card.title}
                      </div>
                      <div className="text-[11px] text-ink-muted tabular-nums">
                        +{card.minutes} мин (
                        {Math.min(
                          100,
                          Math.round((card.minutes / targetMin) * 100)
                        )}
                        % нормы)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setActMinutes((prev) =>
                          Math.min(300, Number(prev || 0) + card.minutes)
                        );
                        setActTitle((prev) =>
                          prev && !prev.includes(card.title)
                            ? `${prev}, ${card.title}`.slice(0, 120)
                            : prev || card.title
                        );
                      }}
                      className="btn-secondary shrink-0 rounded-lg px-2.5 py-1 text-xs text-brand"
                    >
                      +{card.minutes} мин
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Шаги за день (опционально или вместо минут) */}
            <div className="pt-2 border-t border-app-line space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink-secondary">
                  Или шаги за сегодня
                </span>
                <span className="text-[11px] text-ink-muted tabular-nums">
                  Цель: {targetSteps.toLocaleString("ru-RU")}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {QUICK_STEP_OPTIONS.map((st) => {
                  const active = Number(actSteps) === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setActSteps(active ? 0 : st);
                      }}
                      className={`tactile-btn rounded-lg px-2.5 py-1.5 text-xs font-medium tabular-nums border ${
                        active
                          ? "bg-brand text-brand-on border-brand"
                          : "bg-app-subtle text-ink-secondary border-app-line"
                      }`}
                    >
                      {st.toLocaleString("ru-RU")}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={0}
                  max={60000}
                  step={500}
                  placeholder="Шаги"
                  value={actSteps || ""}
                  onChange={(e) =>
                    setActSteps(
                      Math.max(0, Math.min(60000, Number(e.target.value) || 0))
                    )
                  }
                  className="input-field w-24 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                const finalMin = Math.max(0, Number(actMinutes) || 0);
                const finalSteps = Math.max(0, Number(actSteps) || 0);
                onSaveActivity({
                  activity_title:
                    actTitle.trim() ||
                    (finalMin > 0 ? "Движение и разминка" : "Ходьба"),
                  activity_minutes: finalMin,
                  activity_steps: finalSteps,
                  mode: "set",
                  activity_done: finalMin > 0 || finalSteps > 0,
                });
              }}
              className="btn-primary w-full rounded-xl py-3 text-sm disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить активность"}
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
