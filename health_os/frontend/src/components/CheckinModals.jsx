import React, { useEffect, useState } from "react";
import { hapticImpact, hapticNotify, hapticSelection } from "../lib/telegram.js";

const STRESS_LEVELS = [
  { val: 1, emoji: "😌", label: "Спокойно" },
  { val: 2, emoji: "🙂", label: "Легко" },
  { val: 3, emoji: "😐", label: "Средне" },
  { val: 4, emoji: "😣", label: "Напряг" },
  { val: 5, emoji: "🤯", label: "Тяжело" },
];

const STRESS_REASONS = [
  "Учёба / дедлайны",
  "Недосып",
  "Усталость",
  "Работа / дела",
  "Спокойный день",
];

const MEAL_TAGS = [
  { id: "homemade", label: "Домашняя еда" },
  { id: "protein", label: "Белок / мясо / рыба" },
  { id: "vegetables", label: "Овощи" },
  { id: "fruit", label: "Фрукты" },
  { id: "sweet", label: "Сладкое" },
  { id: "fastfood", label: "Фастфуд" },
  { id: "late_meal", label: "Поздний приём" },
];

export default function CheckinModals({
  sphere,
  todayCheckin,
  activityLibrary,
  busy,
  onClose,
  onSaveSleep,
  onSaveStress,
  onSaveNutrition,
  onSaveActivity,
}) {
  const [bedtime, setBedtime] = useState("23:30");
  const [waketime, setWaketime] = useState("07:15");
  const [sleepHours, setSleepHours] = useState("");
  const [stressLevel, setStressLevel] = useState(2);
  const [stressReason, setStressReason] = useState("");
  const [mealTags, setMealTags] = useState([]);
  const [waterGlasses, setWaterGlasses] = useState(5);
  const [customActTitle, setCustomActTitle] = useState("");
  const [customActMinutes, setCustomActMinutes] = useState(15);

  useEffect(() => {
    if (!sphere) return;
    setBedtime(todayCheckin?.sleep_bedtime || "23:30");
    setWaketime(todayCheckin?.sleep_waketime || "07:15");
    setSleepHours(todayCheckin?.sleep_hours ? String(todayCheckin.sleep_hours) : "");
    setStressLevel(todayCheckin?.stress_level || 2);
    setStressReason(todayCheckin?.stress_reason || "");
    setMealTags(todayCheckin?.meals_tags || []);
    setWaterGlasses(todayCheckin?.water_glasses ?? 5);
    setCustomActTitle(todayCheckin?.activity_title || "");
    setCustomActMinutes(todayCheckin?.activity_minutes || 15);
  }, [sphere, todayCheckin]);

  if (!sphere) return null;

  function toggleTag(id) {
    hapticSelection();
    setMealTags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700/80 p-5 space-y-4 max-h-[85vh] overflow-y-auto animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">
            {sphere === "sleep" && "🌙 Отметка сна"}
            {sphere === "stress" && "🫧 Оценка стресса"}
            {sphere === "nutrition" && "🥗 Питание и вода (без калорий)"}
            {sphere === "activity" && "🏃 Активность без шагомера"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300"
          >
            Закрыть
          </button>
        </div>

        {/* СОН */}
        {sphere === "sleep" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  hapticImpact("medium");
                  onSaveSleep({ action: "bedtime" });
                }}
                className="rounded-xl bg-indigo-500/20 border border-indigo-400/40 py-2.5 text-xs font-semibold text-indigo-200 active:scale-[0.98]"
              >
                😴 Ложусь спать сейчас
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  hapticImpact("medium");
                  onSaveSleep({ action: "wake" });
                }}
                className="rounded-xl bg-emerald-500/20 border border-emerald-400/40 py-2.5 text-xs font-semibold text-emerald-200 active:scale-[0.98]"
              >
                ☀️ Проснулся сейчас
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Отбой</span>
                <input
                  type="time"
                  value={bedtime}
                  onChange={(e) => setBedtime(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Подъём</span>
                <input
                  type="time"
                  value={waketime}
                  onChange={(e) => setWaketime(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-400">Или быстро выбери часы сна:</span>
              <div className="flex flex-wrap gap-1.5">
                {[5.5, 6.5, 7.0, 7.5, 8.0, 9.0].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSleepHours(String(h));
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border ${
                      sleepHours === String(h)
                        ? "bg-indigo-500 text-slate-950 border-indigo-400"
                        : "bg-slate-950 text-slate-300 border-slate-800"
                    }`}
                  >
                    {h} ч
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                const payload = sleepHours
                  ? { sleep_hours: parseFloat(sleepHours), sleep_bedtime: bedtime, sleep_waketime: waketime }
                  : { sleep_bedtime: bedtime, sleep_waketime: waketime };
                onSaveSleep(payload);
              }}
              className="w-full rounded-xl bg-indigo-500 hover:bg-indigo-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60"
            >
              {busy ? "Сохраняем…" : "Сохранить сон (+15 XP)"}
            </button>
          </div>
        )}

        {/* СТРЕСС */}
        {sphere === "stress" && (
          <div className="space-y-4">
            <div className="grid grid-cols-5 gap-1.5">
              {STRESS_LEVELS.map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setStressLevel(item.val);
                  }}
                  className={`flex flex-col items-center rounded-xl py-2.5 border transition ${
                    stressLevel === item.val
                      ? "bg-sky-500/20 border-sky-400 text-white"
                      : "bg-slate-950 border-slate-800 text-slate-400"
                  }`}
                >
                  <span className="text-xl">{item.emoji}</span>
                  <span className="text-[10px] mt-1">{item.val}</span>
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-400">Причина одним нажатием:</span>
              <div className="flex flex-wrap gap-1.5">
                {STRESS_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setStressReason(reason);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs border ${
                      stressReason === reason
                        ? "bg-sky-500/20 border-sky-400 text-sky-200"
                        : "bg-slate-950 border-slate-800 text-slate-300"
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Или напиши своими словами…"
                value={stressReason}
                onChange={(e) => setStressReason(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white mt-2"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hapticNotify("success");
                onSaveStress({ stress_level: stressLevel, stress_reason: stressReason });
              }}
              className="w-full rounded-xl bg-sky-400 hover:bg-sky-300 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60"
            >
              {busy ? "Сохраняем…" : "Сохранить оценку стресса (+15 XP)"}
            </button>
          </div>
        )}

        {/* ПИТАНИЕ */}
        {sphere === "nutrition" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs text-slate-400">Что было в рационе сегодня (честная отметка):</span>
              <div className="flex flex-wrap gap-1.5">
                {MEAL_TAGS.map((tag) => {
                  const active = mealTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition ${
                        active
                          ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                          : "bg-slate-950 border-slate-800 text-slate-300"
                      }`}
                    >
                      {active ? "✓ " : ""}{tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-white">Вода сегодня</div>
                <div className="text-[11px] text-slate-400">Стаканов по 250 мл</div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setWaterGlasses((w) => Math.max(0, w - 1));
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-800 text-white font-bold"
                >
                  −
                </button>
                <span className="text-base font-bold text-emerald-400 w-6 text-center">
                  {waterGlasses}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setWaterGlasses((w) => Math.min(16, w + 1));
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-800 text-white font-bold"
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
                onSaveNutrition({ meals_tags: mealTags, water_glasses: waterGlasses });
              }}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60"
            >
              {busy ? "Сохраняем…" : "Сохранить питание (+15 XP)"}
            </button>
          </div>
        )}

        {/* АКТИВНОСТЬ — библиотека из 9 карточек */}
        {sphere === "activity" && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400">
              Выбери готовую карточку и нажми «Сделал» — без шагомера и сложных трекеров:
            </p>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {(activityLibrary || []).map((card) => (
                <div
                  key={card.code}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">{card.title}</div>
                    <div className="text-[11px] text-slate-400">{card.minutes} мин</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      hapticNotify("success");
                      onSaveActivity({ activity_code: card.code, activity_done: true });
                    }}
                    className="shrink-0 rounded-lg bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-xs font-semibold text-slate-950 active:scale-95"
                  >
                    Сделал
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 flex gap-2">
              <input
                type="text"
                placeholder="Своя активность…"
                value={customActTitle}
                onChange={(e) => setCustomActTitle(e.target.value)}
                className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                min={5}
                max={180}
                value={customActMinutes}
                onChange={(e) => setCustomActMinutes(Number(e.target.value) || 10)}
                className="w-16 rounded-xl bg-slate-950 border border-slate-700 px-2 py-2 text-xs text-white text-center"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  hapticNotify("success");
                  onSaveActivity({
                    activity_title: customActTitle || "Разминка",
                    activity_minutes: customActMinutes,
                    activity_done: true,
                  });
                }}
                className="rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-amber-300"
              >
                +20 XP
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
