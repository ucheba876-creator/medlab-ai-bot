import React, { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  SendIcon,
} from "./Icons.jsx";
import MascotRabbit from "./MascotRabbit.jsx";

const QUICK_STARTERS = [
  {
    label: "Хочу жирного",
    prompt: "Хочу жирного, предложи вкусные простые блюда за 10–15 минут",
  },
  {
    label: "Нет сил готовить",
    prompt: "Совсем нет сил готовить, что вкусного быстро съесть за 3 минуты",
  },
  {
    label: "Отдых вечером",
    prompt: "Что поделать вечером от стресса без экрана",
  },
];

const CRAVING_SHORT_LABELS = {
  fatty: "Хочу жирного",
  sweet: "Хочу сладкого",
  salty: "Хочу солёного",
  crunchy: "Хочу хрустящего",
  low_energy: "Нет сил",
  on_the_go: "Перекус на бегу",
};

export default function CoachTab({ onXpEarned }) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [cravingButtons, setCravingButtons] = useState([]);
  const [contextBadges, setContextBadges] = useState([]);
  const [showContextList, setShowContextList] = useState(false);
  const [messages, setMessages] = useState([]);
  const [coachXpAward, setCoachXpAward] = useState(8);
  const [coachDailyLimit, setCoachDailyLimit] = useState(2);
  const [coachXpUsed, setCoachXpUsed] = useState(0);
  const [inputText, setInputText] = useState("");
  const [openOptionByMsg, setOpenOptionByMsg] = useState({});
  const [celebrateSignal, setCelebrateSignal] = useState(0);
  const bottomRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const data = await api.getCoachHistory();
        if (cancelled) return;
        setCravingButtons(data.craving_buttons || []);
        setContextBadges(data.context_badges || []);
        setMessages(data.messages || []);
        if (typeof data.coach_xp_award === "number") {
          setCoachXpAward(data.coach_xp_award);
        }
        if (typeof data.coach_daily_limit === "number") {
          setCoachDailyLimit(data.coach_daily_limit);
        }
        if (typeof data.coach_xp_used_today === "number") {
          setCoachXpUsed(data.coach_xp_used_today);
        }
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

  function toggleOption(msgId, optId) {
    hapticImpact("light");
    setOpenOptionByMsg((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === optId ? null : optId,
    }));
  }

  async function handleSend({ text, cravingCode }) {
    if (sending) return;
    const trimmed = (text || "").trim();
    if (!trimmed && !cravingCode) return;

    hapticImpact("medium");
    setSending(true);
    setError("");
    if (trimmed) setInputText("");

    try {
      const res = await api.sendCoachMessage({
        message: trimmed || undefined,
        craving_code: cravingCode || undefined,
      });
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

  async function handleMarkDone(msgId) {
    hapticImpact("medium");
    try {
      const res = await api.markCoachDone(msgId);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? res.message : m))
      );
      if (typeof res.coach_xp_used_today === "number") {
        setCoachXpUsed(res.coach_xp_used_today);
      }
      setCelebrateSignal((n) => n + 1);
      hapticNotify("success");
      onXpEarned?.(res.xp_gained);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleClear() {
    hapticImpact("light");
    try {
      await api.clearCoachHistory();
      setMessages([]);
      setOpenOptionByMsg({});
    } catch (err) {
      setError(err.message);
    }
  }

  function renderOptionCard(msgId, opt, idx) {
    const optKey = opt.id || `opt-${idx + 1}`;
    const isOpen = openOptionByMsg[msgId] === optKey;
    const hasRecipe =
      opt.quick_recipe &&
      Array.isArray(opt.quick_recipe.ingredients) &&
      opt.quick_recipe.ingredients.length > 0;
    const hasSteps = Array.isArray(opt.steps) && opt.steps.length > 0;
    const expandable = hasRecipe || hasSteps;

    const actionLabel = hasRecipe
      ? isOpen
        ? "Скрыть"
        : "Рецепт"
      : isOpen
      ? "Скрыть"
      : "Шаги";

    return (
      <div
        key={optKey}
        className={`rounded-xl border transition-colors ${
          isOpen
            ? "bg-app-card border-brand"
            : "bg-app-subtle border-app-line hover:border-brand/55"
        }`}
      >
        <button
          type="button"
          aria-expanded={expandable ? isOpen : undefined}
          onClick={() => expandable && toggleOption(msgId, optKey)}
          className="tactile-btn w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2.5"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
              {opt.title}
            </div>
            {opt.description && (
              <div className="text-[11px] text-ink-secondary leading-snug whitespace-normal break-words">
                {opt.description}
              </div>
            )}
          </div>

          {expandable && (
            <span
              className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                isOpen
                  ? "bg-brand-soft border-brand-border text-brand"
                  : "bg-app-card border-app-line text-brand"
              }`}
            >
              <span>{actionLabel}</span>
              <ChevronDownIcon
                size={13}
                className={`transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </span>
          )}
        </button>

        {expandable && (
          <div
            className={`grid transition-all duration-200 ease-out ${
              isOpen
                ? "grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="px-3.5 pb-3 pt-2 border-t border-app-line space-y-2.5 text-xs">
                {hasRecipe ? (
                  <>
                    <div className="space-y-1">
                      <div className="font-semibold text-brand">Продукты:</div>
                      <ul className="space-y-0.5 text-ink-secondary">
                        {opt.quick_recipe.ingredients.map((ing, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-brand">•</span>
                            <span className="whitespace-normal break-words">
                              {ing}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {Array.isArray(opt.quick_recipe.steps) &&
                      opt.quick_recipe.steps.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold text-ink">
                            Приготовление:
                          </div>
                          <ol className="space-y-1 text-ink-secondary">
                            {opt.quick_recipe.steps.map((step, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <span className="text-ink-muted font-semibold shrink-0 tabular-nums">
                                  {i + 1}.
                                </span>
                                <span className="whitespace-normal break-words">
                                  {step}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                  </>
                ) : (
                  <div className="space-y-1">
                    <div className="font-semibold text-brand">
                      Порядок действий:
                    </div>
                    <ol className="space-y-1 text-ink-secondary">
                      {opt.steps.map((step, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-ink-muted font-semibold shrink-0 tabular-nums">
                            {i + 1}.
                          </span>
                          <span className="whitespace-normal break-words">
                            {step}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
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
          category: x.category || "nutrition",
          quick_recipe: x.quick_recipe || null,
          steps: x.steps || [],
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
            <p className="text-xs font-semibold text-ink whitespace-normal break-words">
              {s.understood}
            </p>
            {s.why_context && (
              <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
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
        <div className="surface-card p-4 space-y-2 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">Коуч MedLab</span>
            <span className="static-pill px-2 py-0.5 text-[10px] text-ink-muted">
              Только здоровье
            </span>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-ink leading-relaxed whitespace-normal break-words">
              {s.understood}
            </p>
            {s.why_context && (
              <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
                {s.why_context}
              </p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="surface-card p-4 space-y-3.5 animate-fade-in">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-brand">Коуч MedLab</span>
          <span className="static-pill px-2 py-0.5 text-[10px] text-ink-muted">
            По вашему профилю
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink leading-snug whitespace-normal break-words">
            {s.understood}
          </p>
          {s.why_context && (
            <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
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
            <div className="text-[11px] text-ink-muted">
              Нажмите на подходящий вариант, чтобы открыть подробности:
            </div>
            {options.map((opt, idx) => renderOptionCard(msg.id, opt, idx))}
          </div>
        )}

        {s.follow_up && (
          <p className="text-xs text-ink-secondary leading-snug whitespace-normal break-words">
            {s.follow_up}
          </p>
        )}

        {s.disclaimer && (
          <div className="sub-panel px-3 py-2 text-[11px] text-ink-muted leading-snug whitespace-normal break-words">
            {s.disclaimer}
          </div>
        )}

        {options.length > 0 && (
          <div className="pt-2.5 border-t border-app-line flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-ink-muted tabular-nums">
              {msg.action_done
                ? "Шаг учтён в дневнике"
                : coachXpUsed >= coachDailyLimit
                ? `Лимит очков на сегодня выполнен (${coachXpUsed}/${coachDailyLimit})`
                : `+${coachXpAward} XP за выполненный шаг (${coachXpUsed}/${coachDailyLimit} сегодня)`}
            </span>
            <button
              type="button"
              disabled={msg.action_done}
              onClick={() => handleMarkDone(msg.id)}
              className={`tactile-btn inline-flex items-center gap-1.5 shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                msg.action_done
                  ? "bg-brand-soft border border-brand-border text-brand"
                  : "btn-primary"
              }`}
            >
              <CheckIcon size={13} />
              <span>{msg.action_done ? "Выполнено" : "Отметить шаг"}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="md:grid md:grid-cols-12 md:gap-5 lg:gap-6 md:items-start space-y-4 md:space-y-0 pb-[164px] md:pb-6">
      {/* Левая колонка на ПК (или верхняя карточка на смартфоне): контекст + кролик + подбор еды */}
      <div className="md:col-span-5 lg:col-span-4 md:sticky md:top-6 space-y-3">
        <div className="relative pt-5">
          <div className="absolute right-4 -top-1 z-10">
            <MascotRabbit
              variant="peek"
              state={sending ? "thinking" : "idle"}
              size={52}
              celebrateSignal={celebrateSignal}
            />
          </div>

          <div className="surface-card p-4 space-y-3.5">
            <div className="pr-14 space-y-0.5">
              <h2 className="text-sm font-semibold text-ink">Коуч MedLab</h2>
              <p className="text-xs text-ink-muted leading-snug">
                Рекомендации по сну, питанию, отдыху и движению
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-ink-secondary">
                Быстрый подбор еды и перекусов:
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {cravingButtons.map((btn) => {
                  const shortLabel =
                    CRAVING_SHORT_LABELS[btn.code] || btn.label || "Подобрать";
                  return (
                    <button
                      key={btn.code}
                      type="button"
                      disabled={sending}
                      onClick={() => handleSend({ cravingCode: btn.code })}
                      className="tactile-btn flex items-center justify-between gap-1.5 rounded-xl bg-app-subtle hover:bg-brand-soft hover:border-brand-border hover:text-brand border border-app-line px-2.5 py-2 text-xs font-medium text-ink disabled:opacity-50 text-left"
                    >
                      <span className="whitespace-normal break-words leading-tight">
                        {shortLabel}
                      </span>
                      <ChevronRightIcon size={12} className="text-ink-muted shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Второстепенный контекст профиля спрятан в аккуратную раскрываемую строку */}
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
                  <span>Учитывается из вашего профиля ({contextBadges.length})</span>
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
      </div>

      {/* Правая колонка: лента сообщений и строка ввода */}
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
              <p className="text-xs text-ink-secondary leading-relaxed">
                Выберите кнопку перекуса или опишите самочувствие своими словами. Примеры быстрых запросов:
              </p>
              <div className="flex flex-wrap gap-2">
                {QUICK_STARTERS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend({ text: item.prompt })}
                    className="tactile-btn inline-flex items-center gap-1.5 rounded-xl bg-app-subtle hover:bg-brand-soft hover:border-brand-border hover:text-brand border border-app-line px-3 py-2 text-xs font-medium text-ink"
                  >
                    <span>{item.label}</span>
                    <ChevronRightIcon size={12} className="text-ink-muted" />
                  </button>
                ))}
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
              <MascotRabbit
                variant="full"
                state="thinking"
                size={42}
                interactive={false}
              />
              <span>Подбираем рекомендации по вашему профилю…</span>
            </div>
          )}

          <div ref={bottomRef} className="h-3 scroll-mb-44" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend({ text: inputText });
          }}
          className="fixed left-0 right-0 z-20 coach-mobile-composer bg-app-bg/95 backdrop-blur-md border-t border-app-line px-3 py-2.5 md:static md:mt-2 md:rounded-2xl md:border md:bg-app-card md:p-2.5 md:shadow-sm"
        >
          <div className="max-w-md mx-auto md:max-w-none flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              disabled={sending}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Сон, стресс, питание или самочувствие…"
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
        </form>
      </div>
    </section>
  );
}
