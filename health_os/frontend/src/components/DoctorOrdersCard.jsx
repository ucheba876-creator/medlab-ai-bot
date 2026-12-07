import React, { useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import { CheckIcon, ClipboardMedIcon, PlayIcon, PlusIcon } from "./Icons.jsx";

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
    <section className="surface-card p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <ClipboardMedIcon size={16} className="text-brand shrink-0" />
            <h2 className="text-sm font-semibold text-ink">Назначения врача</h2>
          </div>
          <p className="text-xs text-ink-muted">
            Учитываются в советах коуча и практиках
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact("light");
            setShowAdd((v) => !v);
          }}
          className="btn-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-brand shrink-0"
        >
          {!showAdd && <PlusIcon size={13} />}
          <span>{showAdd ? "Закрыть" : "Добавить"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="sub-panel p-3 space-y-2.5 animate-fade-in"
        >
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setKind("regular")}
              className={`tactile-btn rounded-lg py-1.5 font-medium border ${
                kind === "regular"
                  ? "bg-app-card border-brand text-brand"
                  : "bg-app-card/50 border-app-line text-ink-secondary"
              }`}
            >
              Регулярное действие
            </button>
            <button
              type="button"
              onClick={() => setKind("restriction")}
              className={`tactile-btn rounded-lg py-1.5 font-medium border ${
                kind === "restriction"
                  ? "bg-app-card border-amber-500 text-amber-700 dark:text-amber-300"
                  : "bg-app-card/50 border-app-line text-ink-secondary"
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
            className="w-full rounded-xl bg-app-card border border-app-line focus:border-brand focus:outline-none px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />

          {kind === "regular" && (
            <label className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Повторять каждые (дней):</span>
              <input
                type="number"
                min={1}
                max={30}
                value={intervalDays}
                onChange={(e) => setIntervalDays(e.target.value)}
                className="w-16 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1 text-center text-ink tabular-nums"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="btn-primary w-full rounded-xl py-2 text-xs"
          >
            Сохранить
          </button>
        </form>
      )}

      {/* Ограничения (статичные памятки + иконка удаления) */}
      {restrictions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-ink-muted">
            Памятка по ограничениям
          </div>
          {restrictions.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs"
            >
              <span className="text-ink leading-snug whitespace-normal break-words">
                {item.title}
              </span>
              <button
                type="button"
                aria-label="Удалить ограничение"
                disabled={busy}
                onClick={() => handleDelete(item.id)}
                className="tactile-btn rounded-md p-1 text-ink-muted hover:text-rose-500 shrink-0"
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
          <div className="text-[11px] font-medium text-ink-muted">
            Регулярные действия
          </div>
          {regular.map((item) => (
            <div key={item.id} className="sub-panel p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink leading-snug whitespace-normal break-words">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
                    Каждые {item.interval_days} дн. ·{" "}
                    {item.is_due ? (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        Пора выполнить
                      </span>
                    ) : (
                      <span className="text-brand font-medium">
                        Выполнено в срок
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Удалить действие"
                  disabled={busy}
                  onClick={() => handleDelete(item.id)}
                  className="tactile-btn rounded-md p-1 text-ink-muted hover:text-rose-500 shrink-0"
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

              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleMarkDone(item.id)}
                  className="btn-secondary flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2.5 text-xs"
                >
                  <CheckIcon size={13} />
                  <span>Отметить</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    hapticImpact("medium");
                    onStartTimerForOrder?.(item);
                  }}
                  className="tactile-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-soft hover:bg-brand-soft/80 border border-brand-border py-1.5 px-2.5 text-xs font-semibold text-brand"
                >
                  <PlayIcon size={11} />
                  <span>Таймер</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {restrictions.length === 0 && regular.length === 0 && (
        <p className="text-xs text-ink-muted">
          Записей пока нет. Здесь можно сохранить рекомендации вашего врача.
        </p>
      )}

      <p className="text-[11px] text-ink-muted leading-snug">
        {cleanUiText(
          ordersData?.disclaimer ||
            "Приложение не назначает лечение и не заменяет консультацию врача.",
          { preserveNewlines: false }
        )}
      </p>
    </section>
  );
}
