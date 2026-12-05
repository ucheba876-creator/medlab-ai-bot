import React, { useEffect, useState } from "react";
import { hapticImpact, hapticNotify, hapticSelection } from "../lib/telegram.js";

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
    setMealTags((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 backdrop-blur-[2px] p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white border border-[#E5E7EB] p-5 space-y-4 max-h-[85vh] overflow-y-auto animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900">
            {sphere === "sleep" && "Режим сна"}
            {sphere === "stress" && "Уровень стресса"}
            {sphere === "nutrition" && "Питание и вода"}
            {sphere === "activity" && "Движение за день"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="tactile-btn rounded-lg bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-slate-700"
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
                className="tactile-btn rounded-xl bg-[#F6F7F9] hover:bg-slate-100 border border-[#E5E7EB] py-2.5 text-xs font-medium text-slate-800"
              >
                Отметить отбой
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  hapticImpact("medium");
                  onSaveSleep({ action: "wake" });
                }}
                className="tactile-btn rounded-xl bg-[#F0FDFA] hover:bg-[#CCFBF1]/60 border border-[#CCFBF1] py-2.5 text-xs font-medium text-[#0F766E]"
              >
                Отметить подъём
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500">Отбой</span>
                <input
                  type="time"
                  value={bedtime}
                  onChange={(e) => setBedtime(e.target.value)}
                  className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-slate-900 tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Подъём</span>
                <input
                  type="time"
                  value={waketime}
                  onChange={(e) => setWaketime(e.target.value)}
                  className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-slate-900 tabular-nums"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">Длительность сна:</span>
              <div className="flex flex-wrap gap-1.5 tabular-nums">
                {[5.5, 6.5, 7.0, 7.5, 8.0, 9.0].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSleepHours(String(h));
                    }}
                    className={`tactile-btn rounded-lg px-2.5 py-1.5 text-xs font-medium border ${
                      sleepHours === String(h)
                        ? "bg-[#0F766E] text-white border-[#0F766E]"
                        : "bg-[#F6F7F9] text-slate-700 border-[#E5E7EB]"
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
                  ? {
                      sleep_hours: parseFloat(sleepHours),
                      sleep_bedtime: bedtime,
                      sleep_waketime: waketime,
                    }
                  : { sleep_bedtime: bedtime, sleep_waketime: waketime };
                onSaveSleep(payload);
              }}
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Отметить сон"}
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
                        ? "bg-[#F0FDFA] border-[#0F766E] text-[#0F766E]"
                        : "bg-[#F6F7F9] border-[#E5E7EB] text-slate-600"
                    }`}
                  >
                    <span className="text-base font-semibold tabular-nums">
                      {item.val}
                    </span>
                    <span className="text-[10px] mt-0.5 truncate max-w-full">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">Основной фактор:</span>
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
                        ? "bg-[#F0FDFA] border-[#0F766E] text-[#0F766E] font-medium"
                        : "bg-[#F6F7F9] border-[#E5E7EB] text-slate-700"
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
                className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 mt-2"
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
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* ПИТАНИЕ */}
        {sphere === "nutrition" && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">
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
                          ? "bg-[#0F766E] border-[#0F766E] text-white"
                          : "bg-[#F6F7F9] border-[#E5E7EB] text-slate-700"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-900">Вода сегодня</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Стаканы по 250 мл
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
                  className="tactile-btn w-8 h-8 rounded-lg bg-white border border-[#E5E7EB] text-slate-700 font-semibold"
                >
                  −
                </button>
                <span className="text-base font-semibold text-[#0F766E] w-6 text-center tabular-nums">
                  {waterGlasses}
                </span>
                <button
                  type="button"
                  aria-label="Увеличить"
                  onClick={() => {
                    hapticSelection();
                    setWaterGlasses((w) => Math.min(16, w + 1));
                  }}
                  className="tactile-btn w-8 h-8 rounded-lg bg-white border border-[#E5E7EB] text-slate-700 font-semibold"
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
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
        )}

        {/* АКТИВНОСТЬ */}
        {sphere === "activity" && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              Выберите вариант разминки или добавьте свою активность:
            </p>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {(activityLibrary || []).map((card) => (
                <div
                  key={card.code}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 truncate">
                      {card.title}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {card.minutes} мин
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      hapticNotify("success");
                      onSaveActivity({
                        activity_code: card.code,
                        activity_done: true,
                      });
                    }}
                    className="tactile-btn shrink-0 rounded-lg bg-[#0F766E] hover:bg-[#115E59] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Отметить
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-[#E5E7EB] flex gap-2">
              <input
                type="text"
                placeholder="Своя активность"
                value={customActTitle}
                onChange={(e) => setCustomActTitle(e.target.value)}
                className="flex-1 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400"
              />
              <input
                type="number"
                min={5}
                max={180}
                value={customActMinutes}
                onChange={(e) =>
                  setCustomActMinutes(Number(e.target.value) || 10)
                }
                className="w-16 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2 py-2 text-xs text-slate-900 text-center tabular-nums"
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
                className="tactile-btn rounded-xl bg-[#0F766E] hover:bg-[#115E59] px-3 py-2 text-xs font-medium text-white"
              >
                Добавить
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
