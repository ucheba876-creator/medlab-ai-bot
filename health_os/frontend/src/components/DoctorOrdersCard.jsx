import React, { useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import { CheckIcon, ClipboardMedIcon, LockMiniIcon, PlusIcon } from "./Icons.jsx";

const INTERVAL_PRESETS = [
  { days: 1, label: "Каждый день" },
  { days: 2, label: "Через день" },
  { days: 7, label: "Раз в неделю" },
];

function formatIntervalLabel(days) {
  const n = Number(days) || 1;
  if (n === 1) return "Каждый день";
  if (n === 2) return "Через день";
  if (n === 7) return "Раз в неделю";
  return `Каждые ${n} дн.`;
}

export default function DoctorOrdersCard({ ordersData, onRefresh }) {
  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState("regular");
  const [title, setTitle] = useState("");
  const [intervalDays, setIntervalDays] = useState(1);
  const [remindTime, setRemindTime] = useState("09:00");
  const [remindTelegram, setRemindTelegram] = useState(true);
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
      const parsedDays = Math.max(1, Math.min(90, Number(intervalDays) || 1));
      await api.createOrder({
        kind,
        title: title.trim(),
        interval_days: kind === "regular" ? parsedDays : null,
        remind_time: kind === "regular" ? remindTime || "09:00" : "09:00",
        remind_telegram: kind === "regular" ? Boolean(remindTelegram) : false,
      });
      setTitle("");
      setIntervalDays(1);
      setRemindTime("09:00");
      setRemindTelegram(true);
      setShowAdd(false);
      hapticNotify("success");
      onRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleReminder(item) {
    hapticImpact("light");
    setBusy(true);
    setError("");
    try {
      await api.updateOrder(item.id, {
        remind_telegram: !item.remind_telegram,
      });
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
    <section className="surface-card p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <ClipboardMedIcon size={16} className="text-brand shrink-0" />
            <h2 className="text-sm font-semibold text-ink">Назначения врача</h2>
          </div>
          <p className="text-xs text-ink-muted">
            Ограничения и личные напоминания по расписанию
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
          className="sub-panel p-3 space-y-3 animate-fade-in"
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
              Напоминание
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
                ? "Например: Разминка грудного отдела 10 мин"
                : "Например: Ограничить добавленный сахар / алкоголь вечером"
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl bg-app-card border border-app-line focus:border-brand focus:outline-none px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />

          {kind === "regular" ? (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <div className="text-[11px] text-ink-muted">Периодичность:</div>
                <div className="flex flex-wrap gap-1.5">
                  {INTERVAL_PRESETS.map((p) => {
                    const active = Number(intervalDays) === p.days;
                    return (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setIntervalDays(p.days)}
                        className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-medium border ${
                          active
                            ? "bg-brand-soft border-brand text-brand"
                            : "bg-app-card border-app-line text-ink-secondary"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] text-ink-muted block">
                    Своё число дней:
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={intervalDays}
                    onChange={(e) => setIntervalDays(e.target.value)}
                    className="w-full rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2.5 py-1.5 text-xs text-ink tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-ink-muted block">
                    Время (локальное):
                  </span>
                  <input
                    type="time"
                    value={remindTime}
                    onChange={(e) => setRemindTime(e.target.value)}
                    className="w-full rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2.5 py-1.5 text-xs text-ink tabular-nums"
                  />
                </label>
              </div>

              <label className="flex items-center justify-between gap-2 text-xs text-ink-secondary pt-0.5 cursor-pointer select-none">
                <span>Напоминать в Telegram</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={remindTelegram}
                  onClick={() => setRemindTelegram((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                    remindTelegram
                      ? "bg-brand border-brand"
                      : "bg-app-card border-app-strong"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                      remindTelegram ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </label>

              <p className="text-[10px] text-ink-muted flex items-center gap-1 leading-snug">
                <LockMiniIcon size={11} className="shrink-0" />
                <span>
                  Работает строго как личная напоминалка и не передаётся в
                  ИИ-Ассистент.
                </span>
              </p>
            </div>
          ) : (
            <p className="text-[10px] text-ink-muted leading-snug">
              Учитывается ИИ-Ассистентом в рекомендациях по питанию и режиму.
            </p>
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

      {/* Блок 1: Памятка по ограничениям (передаётся в ИИ-Ассистент) */}
      <div className="space-y-1.5">
        <div className="space-y-0.5">
          <div className="text-[11px] font-semibold text-ink">
            Памятка по ограничениям
          </div>
          <p className="text-[10px] text-ink-muted leading-snug">
            Учитывается ИИ-Ассистентом в рекомендациях по питанию и режиму
          </p>
        </div>

        {restrictions.length > 0 ? (
          <div className="space-y-1.5">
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
        ) : (
          <p className="text-[11px] text-ink-muted">
            Ограничений пока не добавлено.
          </p>
        )}
      </div>

      {/* Блок 2: Личные назначения / напоминания (НЕ передаются в ИИ-Ассистент) */}
      <div className="space-y-2 pt-3 border-t border-app-line">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink">
              Список назначений и напоминаний
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
              <LockMiniIcon size={10} />
              <span>Личное</span>
            </span>
          </div>
          <p className="text-[10px] text-ink-muted leading-snug">
            Личная напоминалка (в т.ч. в Telegram) · не передаётся в промпт
            ИИ-Ассистента
          </p>
        </div>

        {regular.length > 0 ? (
          <div className="space-y-2">
            {regular.map((item) => {
              const tgOn = Boolean(item.remind_telegram);
              return (
                <div key={item.id} className="sub-panel p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink leading-snug whitespace-normal break-words">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-ink-muted tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>
                          {item.interval_label ||
                            formatIntervalLabel(item.interval_days)}
                        </span>
                        <span>·</span>
                        <span>{item.remind_time || "09:00"}</span>
                        <span>·</span>
                        {item.is_due ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Пора выполнить
                          </span>
                        ) : (
                          <span className="text-brand font-medium">
                            Выполнено
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label="Удалить напоминание"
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

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-app-line">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tgOn}
                      disabled={busy}
                      onClick={() => handleToggleReminder(item)}
                      className="tactile-btn inline-flex items-center gap-2 text-[11px] text-ink-secondary"
                    >
                      <span
                        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
                          tgOn
                            ? "bg-brand border-brand"
                            : "bg-app-card border-app-strong"
                        }`}
                      >
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-full bg-white shadow-sm transition-transform ${
                            tgOn ? "translate-x-3.5" : "translate-x-0.5"
                          }`}
                        />
                      </span>
                      <span className={tgOn ? "text-ink font-medium" : "text-ink-muted"}>
                        {tgOn ? "Напоминание вкл." : "Напоминание выкл."}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleMarkDone(item.id)}
                      className="btn-secondary inline-flex items-center justify-center gap-1 rounded-lg py-1 px-2.5 text-[11px]"
                    >
                      <CheckIcon size={12} />
                      <span>Отметить</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-ink-muted">
            Напоминаний пока нет. Нажмите «Добавить», чтобы задать расписание.
          </p>
        )}
      </div>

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
