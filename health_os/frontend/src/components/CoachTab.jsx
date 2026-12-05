import React, { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import MascotRabbit from "./MascotRabbit.jsx";

const QUICK_STARTERS = [
  {
    label: "Вечерний перекус",
    prompt: "Хочу солёного вечером, что простого съесть",
  },
  {
    label: "Отдых вечером",
    prompt: "Что поделать вечером от стресса без экрана",
  },
  {
    label: "Размять спину",
    prompt: "Затекла спина и шея за ноутбуком",
  },
];

const CRAVING_SHORT_LABELS = {
  sweet: "Хочу сладкого",
  salty: "Хочу солёного",
  fatty: "Хочу сытного",
  crunchy: "Хочу хрустящего",
  on_the_go: "Перекус на бегу",
};

export default function CoachTab({ onXpEarned }) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [cravingButtons, setCravingButtons] = useState([]);
  const [contextBadges, setContextBadges] = useState([]);
  const [messages, setMessages] = useState([]);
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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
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
        ? "Скрыть рецепт"
        : "Открыть рецепт"
      : isOpen
      ? "Скрыть шаги"
      : "Открыть шаги";

    return (
      <div
        key={optKey}
        className={`rounded-xl border transition-colors ${
          isOpen
            ? "bg-white border-[#0F766E]/45"
            : "bg-[#F6F7F9] border-[#E5E7EB] hover:border-slate-300"
        }`}
      >
        <button
          type="button"
          onClick={() => expandable && toggleOption(msgId, optKey)}
          className="w-full text-left px-3 py-2.5 flex items-start justify-between gap-2.5"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 leading-snug">
              {opt.title}
            </div>
            {opt.description && (
              <div className="text-[11px] text-slate-600 leading-snug">
                {opt.description}
              </div>
            )}
          </div>

          {expandable && (
            <span
              className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                isOpen
                  ? "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]"
                  : "bg-white border-[#E5E7EB] text-slate-700"
              }`}
            >
              <span>{actionLabel}</span>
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
              <div className="px-3 pb-3 pt-2 border-t border-[#E5E7EB] space-y-2.5 text-xs">
                {hasRecipe ? (
                  <>
                    <div className="space-y-1">
                      <div className="font-semibold text-[#0F766E]">
                        Продукты:
                      </div>
                      <ul className="space-y-0.5 text-slate-700">
                        {opt.quick_recipe.ingredients.map((ing, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-[#0F766E]">•</span>
                            <span>{ing}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {Array.isArray(opt.quick_recipe.steps) &&
                      opt.quick_recipe.steps.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-900">
                            Приготовление:
                          </div>
                          <ol className="space-y-1 text-slate-700">
                            {opt.quick_recipe.steps.map((step, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <span className="text-slate-400 font-semibold shrink-0 tabular-nums">
                                  {i + 1}.
                                </span>
                                <span>{step}</span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                  </>
                ) : (
                  <div className="space-y-1">
                    <div className="font-semibold text-[#0F766E]">
                      Порядок действий:
                    </div>
                    <ol className="space-y-1 text-slate-700">
                      {opt.steps.map((step, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-slate-400 font-semibold shrink-0 tabular-nums">
                            {i + 1}.
                          </span>
                          <span>{step}</span>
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
        <div className="surface-card p-3.5 text-xs text-slate-800 whitespace-pre-line animate-fade-in">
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
        <div className="rounded-2xl bg-rose-50 border border-rose-300 p-4 space-y-3 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-rose-200 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 tabular-nums">
              Экстренная помощь · 103 / 112
            </span>
            <span className="text-[11px] text-rose-700/80">MedLab</span>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-rose-950">{s.understood}</p>
            {s.why_context && (
              <p className="text-xs text-rose-900 leading-relaxed">
                {s.why_context}
              </p>
            )}
          </div>

          <div className="space-y-2">
            {options.map((item, idx) => (
              <div
                key={item.id || idx}
                className="rounded-xl bg-white border border-rose-200 p-3 space-y-0.5"
              >
                <div className="text-xs font-semibold text-rose-900">
                  {item.title}
                </div>
                <div className="text-xs text-slate-700 leading-snug">
                  {item.description}
                </div>
              </div>
            ))}
          </div>

          {s.disclaimer && (
            <p className="text-[11px] font-medium text-rose-800">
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
            <span className="text-xs font-semibold text-slate-800">
              Коуч MedLab
            </span>
            <span className="rounded-md bg-[#F6F7F9] border border-[#E5E7EB] px-2 py-0.5 text-[10px] text-slate-500">
              Темы здоровья
            </span>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-slate-900 leading-relaxed">
              {s.understood}
            </p>
            {s.why_context && (
              <p className="text-xs text-slate-600 leading-relaxed">
                {s.why_context}
              </p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="surface-card p-4 space-y-3 animate-fade-in">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#0F766E]">
            Коуч MedLab
          </span>
          <span className="rounded-md bg-[#F6F7F9] border border-[#E5E7EB] px-2 py-0.5 text-[10px] text-slate-500">
            С учётом профиля
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-900 leading-snug">
            {s.understood}
          </p>
          {s.why_context && (
            <p className="text-xs text-slate-600 leading-relaxed">
              {s.why_context}
            </p>
          )}
        </div>

        {Array.isArray(s.context_used) && s.context_used.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {s.context_used.map((tag, idx) => (
              <span
                key={idx}
                className="rounded-md bg-[#F0FDFA] border border-[#CCFBF1] px-2 py-0.5 text-[10px] font-medium text-[#0F766E]"
              >
                Учтено: {cleanUiText(tag, { preserveNewlines: false })}
              </span>
            ))}
          </div>
        )}

        {options.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-500">
              Выберите подходящий вариант, чтобы посмотреть подробности:
            </div>
            {options.map((opt, idx) => renderOptionCard(msg.id, opt, idx))}
          </div>
        )}

        {s.follow_up && (
          <p className="text-xs text-slate-600 leading-snug">{s.follow_up}</p>
        )}

        {s.disclaimer && (
          <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2 text-[11px] text-slate-500 leading-snug">
            {s.disclaimer}
          </div>
        )}

        <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400 tabular-nums">
            {msg.action_done ? "Шаг учтён в дневнике" : "+15 XP за выполнение"}
          </span>
          <button
            type="button"
            disabled={msg.action_done}
            onClick={() => handleMarkDone(msg.id)}
            className={`tactile-btn shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
              msg.action_done
                ? "bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E]"
                : "bg-[#0F766E] hover:bg-[#115E59] text-white"
            }`}
          >
            {msg.action_done ? "Выполнено" : "Отметить шаг"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col space-y-3 pb-20">
      {/* Шапка вкладки Коуча с маскотом-компаньоном */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] p-1">
              <MascotRabbit
                state={sending ? "thinking" : "idle"}
                size={50}
                celebrateSignal={celebrateSignal}
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">
                Коуч MedLab
              </h2>
              <p className="text-xs text-slate-500 leading-snug mt-0.5">
                Сон, стресс, питание и движение по вашему профилю
              </p>
            </div>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="tactile-btn rounded-lg bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-slate-600 shrink-0"
            >
              Очистить
            </button>
          )}
        </div>

        {contextBadges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {contextBadges.map((b, i) => (
              <span
                key={i}
                className="rounded-lg bg-[#F6F7F9] border border-[#E5E7EB] px-2 py-0.5 text-[11px] text-slate-600 tabular-nums"
              >
                {b}
              </span>
            ))}
          </div>
        )}

        {/* 5 быстрых кнопок тяги (1–3 слова, без эмодзи) */}
        <div className="pt-0.5 space-y-1.5">
          <div className="text-xs font-medium text-slate-600">
            Подбор простой еды и перекусов:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cravingButtons.map((btn) => {
              const shortLabel =
                CRAVING_SHORT_LABELS[btn.code] || btn.label || "Подобрать";
              return (
                <button
                  key={btn.code}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSend({ cravingCode: btn.code })}
                  className="tactile-btn rounded-xl bg-[#F6F7F9] hover:bg-[#F0FDFA] hover:border-[#0F766E]/40 hover:text-[#0F766E] border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-50"
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* Лента сообщений */}
      <div className="space-y-3">
        {loading ? (
          <div className="surface-card p-5 text-center text-xs text-slate-500">
            Загрузка истории и контекста…
          </div>
        ) : messages.length === 0 ? (
          <div className="surface-card p-4 space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Выберите тему выше или опишите самочувствие своими словами. Быстрые темы для старта:
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_STARTERS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSend({ text: item.prompt })}
                  className="tactile-btn rounded-xl bg-[#F6F7F9] hover:border-[#0F766E]/40 hover:text-[#0F766E] border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-slate-800"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="flex justify-end animate-fade-in">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#0F766E] text-white px-3.5 py-2.5 text-xs font-medium">
                  {msg.content}
                </div>
              </div>
            ) : (
              <div key={msg.id}>{renderAssistantCard(msg)}</div>
            )
          )
        )}

        {/* Живой индикатор размышления с маскотом */}
        {sending && (
          <div className="surface-card p-3 flex items-center gap-3 text-xs text-slate-600 animate-fade-in">
            <MascotRabbit state="thinking" size={40} interactive={false} />
            <span>Подбираем рекомендации по вашему профилю…</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Поле ввода свободного текста */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend({ text: inputText });
        }}
        className="fixed bottom-[64px] left-0 right-0 z-20 bg-[#F6F7F9]/95 backdrop-blur border-t border-[#E5E7EB] px-3 py-2"
      >
        <div className="max-w-md mx-auto flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            disabled={sending}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Сон, стресс, питание или самочувствие…"
            className="flex-1 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="tactile-btn rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:bg-slate-200 disabled:text-slate-400 px-4 py-2.5 text-xs font-semibold text-white shrink-0"
          >
            Отправить
          </button>
        </div>
      </form>
    </section>
  );
}
