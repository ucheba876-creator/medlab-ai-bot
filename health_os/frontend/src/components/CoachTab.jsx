import React, { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import { ChevronDownIcon, ChevronRightIcon, SendIcon } from "./Icons.jsx";
import MascotRabbit from "./MascotRabbit.jsx";

const DEFAULT_QUICK_STARTERS = [
  {
    label: "БАДы по анализам",
    prompt:
      "Какие базовые формы витамина D, магния или омега-3 обычно рассматривают по анализам и как они лучше усваиваются?",
  },
  {
    label: "Алкоголь и сон",
    prompt:
      "Как бокал вина или пиво вечером влияют на сон и мои текущие показатели, и чем реально заменить этот ритуал?",
  },
  {
    label: "Мало спал и устал",
    prompt:
      "Спал около 5 часов и чувствую напряжение — как спокойно выстроить остаток дня и вечер?",
  },
  {
    label: "Простой ужин дома",
    prompt:
      "Напиши 2 простых бюджетных рецепта ужина из обычных продуктов на 10–15 минут",
  },
];

const STATIC_DISCLAIMER =
  "ИИ-Ассистент не ставит диагнозы и не назначает лечение";

export default function CoachTab({
  initialPrompt = null,
  onInitialPromptConsumed,
}) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [quickStarters, setQuickStarters] = useState(DEFAULT_QUICK_STARTERS);
  const [contextBadges, setContextBadges] = useState([]);
  const [showContextList, setShowContextList] = useState(false);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const consumedPromptTsRef = useRef(null);

  // Предзаполненный запрос (например, из «Вывода дня» на Главной): кладём текст
  // в поле ввода и фокусируем его без автоматической отправки.
  useEffect(() => {
    const ts = initialPrompt?.ts;
    const text = (initialPrompt?.text || "").trim();
    if (!ts || !text || consumedPromptTsRef.current === ts) return;
    consumedPromptTsRef.current = ts;
    setInputText(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        try {
          el.setSelectionRange(text.length, text.length);
        } catch {
          /* noop */
        }
      }
    });
    onInitialPromptConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt?.ts]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const data = await api.getCoachHistory();
        if (cancelled) return;
        if (Array.isArray(data.quick_starters) && data.quick_starters.length > 0) {
          setQuickStarters(data.quick_starters);
        }
        setContextBadges(data.context_badges || []);
        setMessages(data.messages || []);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  async function handleSend(text) {
    if (sending) return;
    const trimmed = (text || "").trim();
    if (!trimmed) return;

    hapticImpact("medium");
    setSending(true);
    setError("");
    setInputText("");

    try {
      const res = await api.sendCoachMessage({ message: trimmed });
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      if (res.assistant_message?.structured?.is_emergency) {
        hapticNotify("warning");
      } else {
        hapticNotify("success");
      }
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    hapticImpact("light");
    try {
      await api.clearCoachHistory();
      setMessages([]);
    } catch (err) {
      setError(err.message);
    }
  }

  function renderPointCard(opt, idx) {
    const optKey = opt.id || `opt-${idx + 1}`;
    return (
      <div
        key={optKey}
        className="rounded-xl border border-app-line bg-app-subtle px-3.5 py-2.5 space-y-1"
      >
        <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
          {opt.title}
        </div>
        {opt.description && (
          <div className="text-[11px] text-ink-secondary leading-relaxed whitespace-pre-line break-words">
            {opt.description}
          </div>
        )}
      </div>
    );
  }

  function renderAssistantCard(msg) {
    const s = msg.structured;
    if (!s) {
      return (
        <div className="surface-card p-4 text-xs text-ink whitespace-pre-line break-words animate-fade-in">
          {cleanUiText(msg.content)}
        </div>
      );
    }

    const options = Array.isArray(s.options)
      ? s.options
      : Array.isArray(s.suggestions)
      ? s.suggestions.map((x, i) => ({
          id: `opt-${i + 1}`,
          title: cleanUiText(x.title || "", { preserveNewlines: false }),
          description: cleanUiText(x.description || x.detail || ""),
          category: x.category || "wellbeing",
        }))
      : [];

    if (s.is_emergency) {
      return (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/40 p-4 space-y-3 animate-fade-in">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-app-card border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums select-none">
              Экстренная помощь · 103 / 112
            </span>
            <span className="text-[11px] text-rose-700/80 dark:text-rose-300/80 select-none">
              MedLab
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-ink whitespace-pre-line break-words">
              {s.understood}
            </p>
            {s.why_context && (
              <p className="text-xs text-ink-secondary leading-relaxed whitespace-pre-line break-words">
                {s.why_context}
              </p>
            )}
          </div>

          <div className="space-y-2">
            {options.map((item, idx) => (
              <div
                key={item.id || idx}
                className="rounded-xl bg-app-card border border-rose-500/25 p-3 space-y-0.5"
              >
                <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 whitespace-normal break-words">
                  {item.title}
                </div>
                <div className="text-xs text-ink-secondary leading-snug whitespace-normal break-words">
                  {item.description}
                </div>
              </div>
            ))}
          </div>

          {s.disclaimer && (
            <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300 whitespace-normal break-words">
              {s.disclaimer}
            </p>
          )}
        </div>
      );
    }

    if (s.is_off_topic) {
      return (
        <div className="surface-card p-4 space-y-1.5 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              ИИ-Ассистент MedLab
            </span>
            <span className="static-pill px-2 py-0.5 text-[10px] text-ink-muted">
              Только здоровье
            </span>
          </div>
          <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
            {s.understood}
          </p>
        </div>
      );
    }

    return (
      <div className="surface-card p-4 space-y-3.5 animate-fade-in">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-brand">
            ИИ-Ассистент MedLab
          </span>
          <span className="static-pill px-2 py-0.5 text-[10px] text-ink-muted">
            По вашему профилю
          </span>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-ink leading-relaxed whitespace-pre-line break-words">
            {s.understood}
          </p>
          {s.why_context && (
            <p className="text-xs text-ink-secondary leading-relaxed whitespace-pre-line break-words">
              {s.why_context}
            </p>
          )}
        </div>

        {Array.isArray(s.context_used) && s.context_used.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
            <span>Учтено:</span>
            {s.context_used.map((tag, idx) => (
              <span
                key={idx}
                className="static-pill px-2 py-0.5 text-[10px] text-ink-secondary"
              >
                {cleanUiText(tag, { preserveNewlines: false })}
              </span>
            ))}
          </div>
        )}

        {options.length > 0 && (
          <div className="space-y-2">
            {options.map((opt, idx) => renderPointCard(opt, idx))}
          </div>
        )}

        {s.follow_up && (
          <p className="text-[11px] text-ink-muted leading-relaxed whitespace-normal break-words pt-1 border-t border-app-line">
            {s.follow_up}
          </p>
        )}
      </div>
    );
  }

  return (
    <section className="md:grid md:grid-cols-12 md:gap-5 lg:gap-6 md:items-start space-y-4 md:space-y-0 pb-[182px] md:pb-6">
      {/* Левая колонка на ПК: заголовок, «Что учтено из профиля» и быстрые примеры вопросов */}
      <div className="md:col-span-5 lg:col-span-4 md:sticky md:top-6 space-y-3">
        <div className="surface-card p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-ink">
                ИИ-Ассистент MedLab
              </h2>
              <p className="text-xs text-ink-muted leading-snug">
                Сон, питание, привычки, безопасные формы БАДов и расшифровка анализов
              </p>
            </div>
            <MascotRabbit variant="full" mood="calm" size={44} />
          </div>

          {/* Кнопка просмотра контекста профиля */}
          {contextBadges.length > 0 && (
            <div className="rounded-xl border border-app-line bg-app-subtle/70 overflow-hidden">
              <button
                type="button"
                aria-expanded={showContextList}
                onClick={() => {
                  hapticImpact("light");
                  setShowContextList((v) => !v);
                }}
                className="tactile-btn w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[11px] font-medium text-ink-secondary hover:text-ink"
              >
                <span>Что учтено из профиля ({contextBadges.length})</span>
                <ChevronDownIcon
                  size={13}
                  className={`shrink-0 transition-transform duration-200 ${
                    showContextList ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showContextList && (
                <div className="px-3 pb-2.5 pt-1.5 border-t border-app-line flex flex-wrap gap-1.5 animate-fade-in">
                  {contextBadges.map((b, i) => (
                    <span
                      key={i}
                      className="static-pill px-2 py-0.5 text-[11px] border border-app-line/60 text-ink-secondary tabular-nums whitespace-normal break-words"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Компактные чипы-примеры вопросов */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-ink-muted">
              Примеры вопросов:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickStarters.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSend(item.prompt)}
                  className="tactile-btn inline-flex items-center gap-1 rounded-xl bg-app-subtle hover:bg-brand-soft hover:border-brand-border hover:text-brand border border-app-line px-2.5 py-1.5 text-[11px] font-medium text-ink disabled:opacity-50"
                >
                  <span>{item.label}</span>
                  <ChevronRightIcon size={11} className="text-ink-muted" />
                </button>
              ))}
            </div>
          </div>

          {messages.length > 0 && (
            <div className="pt-1 border-t border-app-line flex justify-end">
              <button
                type="button"
                onClick={handleClear}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs text-ink-secondary"
              >
                Очистить диалог
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Правая колонка: лента сообщений и строка ввода с тихой постоянной подписью */}
      <div className="md:col-span-7 lg:col-span-8 flex flex-col space-y-3.5 min-w-0">
        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="space-y-3.5">
          {loading ? (
            <div className="surface-card p-6 text-center text-xs text-ink-muted">
              Загрузка истории и контекста…
            </div>
          ) : messages.length === 0 ? (
            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center gap-3">
                <MascotRabbit variant="full" mood="calm" size={56} className="shrink-0" />
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-ink">
                    Задайте вопрос своими словами
                  </div>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Можно спросить про безопасные формы БАДов по анализам, влияние привычек на сон, восстановление или попросить простой рецепт ужина.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end animate-fade-in">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brand text-brand-on px-3.5 py-2.5 text-xs font-medium shadow-sm whitespace-normal break-words">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id}>{renderAssistantCard(msg)}</div>
              )
            )
          )}

          {sending && (
            <div className="surface-card p-3.5 flex items-center gap-3 text-xs text-ink-secondary animate-fade-in">
              <span
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-brand/30 border-t-brand animate-spin"
                aria-hidden="true"
              />
              <span>ИИ-Ассистент готовит ответ по вашему профилю…</span>
            </div>
          )}

          <div ref={bottomRef} className="h-3 scroll-mb-48" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(inputText);
          }}
          className="fixed left-0 right-0 z-20 coach-mobile-composer bg-app-bg border-t border-app-line px-3 py-2.5 md:static md:mt-2 md:rounded-2xl md:border md:bg-app-card md:p-3 md:shadow-sm space-y-1.5"
        >
          <div className="max-w-md mx-auto md:max-w-none flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              disabled={sending}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Сон, питание, БАДы, привычки, анализы или рецепт…"
              className="flex-1 min-w-0 rounded-xl bg-app-card md:bg-app-subtle border border-app-line focus:border-brand focus:outline-none px-3.5 py-2.5 text-xs text-ink placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="btn-primary inline-flex items-center gap-1.5 rounded-xl disabled:opacity-40 px-3.5 py-2.5 text-xs shrink-0"
            >
              <span>Отправить</span>
              <SendIcon size={12} />
            </button>
          </div>
          <p className="max-w-md mx-auto md:max-w-none text-[10px] text-ink-muted text-center md:text-left px-0.5">
            {STATIC_DISCLAIMER}
          </p>
        </form>
      </div>
    </section>
  );
}
