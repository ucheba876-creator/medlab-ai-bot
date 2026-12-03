import React, { useState } from "react";
import { api } from "../lib/api.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";

export default function DoctorOrdersCard({ ordersData, onRefresh, onStartTimerForOrder }) {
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
    <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">🩺 Назначения врача</h2>
          <p className="text-[11px] text-slate-400">
            Вносится вами; учитывается коучем и таймером
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            setShowAdd((v) => !v);
          }}
          className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-emerald-300"
        >
          {showAdd ? "Скрыть" : "+ Добавить"}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className="rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setKind("regular")}
              className={`rounded-lg py-1.5 font-medium border ${
                kind === "regular"
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                  : "bg-slate-900 border-slate-800 text-slate-400"
              }`}
            >
              Регулярное действие
            </button>
            <button
              type="button"
              onClick={() => setKind("restriction")}
              className={`rounded-lg py-1.5 font-medium border ${
                kind === "restriction"
                  ? "bg-amber-500/20 border-amber-400 text-amber-200"
                  : "bg-slate-900 border-slate-800 text-slate-400"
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
            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
          />

          {kind === "regular" && (
            <label className="flex items-center justify-between text-xs text-slate-300">
              <span>Повторять каждые (дней):</span>
              <input
                type="number"
                min={1}
                max={30}
                value={intervalDays}
                onChange={(e) => setIntervalDays(e.target.value)}
                className="w-16 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-center text-white"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 py-2 text-xs font-semibold text-slate-950"
          >
            Сохранить назначение
          </button>
        </form>
      )}

      {/* Ограничения */}
      {restrictions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-amber-300/90">Ограничения</div>
          {restrictions.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/5 border border-amber-500/20 px-3 py-2 text-xs"
            >
              <span className="text-slate-200">{item.title}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDelete(item.id)}
                className="text-slate-500 hover:text-rose-400 px-1"
                title="Удалить"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Регулярные действия */}
      {regular.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-medium text-emerald-300/90">Регулярные действия</div>
          {regular.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-white">{item.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Каждые {item.interval_days} дн. ·{" "}
                    {item.is_due ? (
                      <span className="text-amber-300 font-medium">Пора выполнить</span>
                    ) : (
                      <span className="text-emerald-400">Выполнено в срок</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDelete(item.id)}
                  className="text-slate-500 hover:text-rose-400 text-xs px-1"
                >
                  ✕
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleMarkDone(item.id)}
                  className="flex-1 rounded-lg bg-slate-800 hover:bg-slate-700 py-1.5 text-xs font-medium text-white"
                >
                  ✓ Сделал (+15 XP)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    hapticImpact("medium");
                    onStartTimerForOrder?.(item);
                  }}
                  className="flex-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 py-1.5 text-xs font-medium text-emerald-300"
                >
                  ⏱️ Таймер (+30 XP)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {restrictions.length === 0 && regular.length === 0 && (
        <p className="text-xs text-slate-400">Пока нет записей. Добавьте рекомендации вашего врача.</p>
      )}

      <p className="text-[10px] text-slate-500 leading-snug">
        {ordersData?.disclaimer || "Приложение не назначает лечение и не проверяет назначения медицински."}
      </p>
    </section>
  );
}
