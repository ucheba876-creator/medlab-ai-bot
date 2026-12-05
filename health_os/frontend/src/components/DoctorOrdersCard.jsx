import React, { useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";

export default function DoctorOrdersCard({
  ordersData,
  onRefresh,
  onStartTimerForOrder,
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState("regular");
  const [title, setTitle] = useState("");
  const [intervalDays, setIntervalDays] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const restrictions = ordersData?.restrictions || [];
  const regular = ordersData?.regular || [];

  async function handleAdd(e) {
    e.preventDefault();
    if (!title.trim()) return;
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      await api.createOrder({
        kind,
        title: title.trim(),
        interval_days: kind === "regular" ? Number(intervalDays) || 2 : null,
      });
      setTitle("");
      setShowAdd(false);
      hapticNotify("success");
      onRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkDone(orderId) {
    hapticImpact("light");
    setBusy(true);
    try {
      await api.markOrderDone(orderId);
      hapticNotify("success");
      onRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(orderId) {
    hapticImpact("light");
    setBusy(true);
    try {
      await api.deleteOrder(orderId);
      onRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Назначения врача
          </h2>
          <p className="text-xs text-slate-500">
            Учитываются в советах коуча и таймере
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            setShowAdd((v) => !v);
          }}
          className="tactile-btn rounded-lg bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-[#0F766E]"
        >
          {showAdd ? "Закрыть" : "Добавить"}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2.5 animate-fade-in"
        >
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setKind("regular")}
              className={`tactile-btn rounded-lg py-1.5 font-medium border ${
                kind === "regular"
                  ? "bg-white border-[#0F766E] text-[#0F766E]"
                  : "bg-white/60 border-[#E5E7EB] text-slate-600"
              }`}
            >
              Регулярно
            </button>
            <button
              type="button"
              onClick={() => setKind("restriction")}
              className={`tactile-btn rounded-lg py-1.5 font-medium border ${
                kind === "restriction"
                  ? "bg-white border-amber-500 text-amber-800"
                  : "bg-white/60 border-[#E5E7EB] text-slate-600"
              }`}
            >
              Ограничение
            </button>
          </div>

          <input
            type="text"
            required
            placeholder={
              kind === "regular"
                ? "Например: разминка спины 10 мин"
                : "Например: без кофе после 16:00"
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400"
          />

          {kind === "regular" && (
            <label className="flex items-center justify-between text-xs text-slate-600">
              <span>Интервал (дней):</span>
              <input
                type="number"
                min={1}
                max={30}
                value={intervalDays}
                onChange={(e) => setIntervalDays(e.target.value)}
                className="w-16 rounded-lg bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2 py-1 text-center text-slate-900 tabular-nums"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] py-2 text-xs font-semibold text-white"
          >
            Сохранить
          </button>
        </form>
      )}

      {/* Ограничения */}
      {restrictions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-500">
            Ограничения
          </div>
          {restrictions.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-amber-50/70 border border-amber-200/80 px-3 py-2 text-xs"
            >
              <span className="text-slate-800">{item.title}</span>
              <button
                type="button"
                aria-label="Удалить"
                disabled={busy}
                onClick={() => handleDelete(item.id)}
                className="tactile-btn rounded-md p-1 text-slate-400 hover:text-rose-600"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                >
                  <path d="M4 4L12 12M12 4L4 12" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Регулярные действия */}
      {regular.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-medium text-slate-500">
            Регулярные действия
          </div>
          {regular.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-900">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    Каждые {item.interval_days} дн. ·{" "}
                    {item.is_due ? (
                      <span className="text-amber-700 font-medium">
                        Пора выполнить
                      </span>
                    ) : (
                      <span className="text-[#0F766E] font-medium">
                        Выполнено в срок
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Удалить"
                  disabled={busy}
                  onClick={() => handleDelete(item.id)}
                  className="tactile-btn rounded-md p-1 text-slate-400 hover:text-rose-600"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  >
                    <path d="M4 4L12 12M12 4L4 12" />
                  </svg>
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleMarkDone(item.id)}
                  className="tactile-btn flex-1 rounded-lg bg-white hover:bg-slate-50 border border-[#E5E7EB] py-1.5 text-xs font-medium text-slate-800"
                >
                  Отметить
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    hapticImpact("medium");
                    onStartTimerForOrder?.(item);
                  }}
                  className="tactile-btn flex-1 rounded-lg bg-[#F0FDFA] hover:bg-[#CCFBF1]/60 border border-[#CCFBF1] py-1.5 text-xs font-medium text-[#0F766E]"
                >
                  Начать таймер
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {restrictions.length === 0 && regular.length === 0 && (
        <p className="text-xs text-slate-500">
          Записей пока нет. Здесь можно сохранить рекомендации вашего врача.
        </p>
      )}

      <p className="text-[11px] text-slate-400 leading-snug">
        {cleanUiText(
          ordersData?.disclaimer ||
            "Приложение не назначает лечение и не заменяет консультацию врача.",
          { preserveNewlines: false }
        )}
      </p>
    </section>
  );
}
