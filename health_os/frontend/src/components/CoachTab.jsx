import React, { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";

const QUICK_STARTERS = [
  "Устал после пар и очень хочется шоколад",
  "Затекла спина и шея за ноутбуком, что сделать?",
  "Мало спал этой ночью, как не выгореть сегодня?",
];

function providerBadgeLabel(provider) {
  if (!provider) return "AI Coach";
  if (provider.startsWith("gemini")) return "Gemini Flash";
  if (provider.startsWith("claude")) return "Claude Haiku (фолбэк)";
  if (provider.includes("triage")) return "Фильтр безопасности (до ИИ)";
  return "Контекст-коуч";
}

export default function CoachTab({ onXpEarned }) {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [cravingButtons, setCravingButtons] = useState([]);
  const [contextBadges, setContextBadges] = useState([]);
  const [disclaimer, setDisclaimer] = useState("");
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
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
        setDisclaimer(data.disclaimer || "");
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
  }, [messages, sending]);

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
    } catch (err) {
      setError(err.message);
    }
  }

  function renderAssistantCard(msg) {
    const s = msg.structured;
    if (!s) {
      return (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5 text-xs text-slate-200 whitespace-pre-line">
          {msg.content}
        </div>
      );
    }

    if (s.is_emergency) {
      return (
        <div className="rounded-2xl bg-rose-950/80 border-2 border-rose-500/70 p-4 space-y-3 shadow-lg shadow-rose-950/40">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-400/40 px-2.5 py-0.5 text-[11px] font-bold text-rose-200">
              🚨 Экстренный блок 103 / 112
            </span>
            <span className="text-[10px] text-rose-300/80">
              {providerBadgeLabel(s.provider)}
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-white">{s.understood}</p>
            <p className="text-xs text-rose-200/90 leading-relaxed">{s.why_context}</p>
          </div>

          <div className="space-y-2">
            {(s.suggestions || []).map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-slate-950/85 border border-rose-500/35 p-3 space-y-0.5"
              >
                <div className="text-xs font-bold text-rose-200">{item.title}</div>
                <div className="text-[11px] text-slate-300 leading-snug">{item.detail}</div>
              </div>
            ))}
          </div>

          <p className="text-[11px] font-semibold text-rose-200">{s.disclaimer}</p>
        </div>
      );
    }

    return (
      <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-emerald-300">✦ ИИ-коуч</span>
          <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
            {providerBadgeLabel(s.provider)}
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-white leading-snug">{s.understood}</p>
          <p className="text-xs text-slate-300 leading-relaxed">{s.why_context}</p>
        </div>

        {Array.isArray(s.context_used) && s.context_used.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {s.context_used.map((tag, idx) => (
              <span
                key={idx}
                className="rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[10px] text-emerald-200"
              >
                Учтено: {tag}
              </span>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {(s.suggestions || []).map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-slate-950/90 border border-slate-800/90 p-3 space-y-1"
            >
              <div className="text-xs font-semibold text-white">
                {idx + 1}. {item.title}
              </div>
              <div className="text-[11px] text-slate-400 leading-snug">{item.detail}</div>
            </div>
          ))}
        </div>

        {s.follow_up && (
          <p className="text-[11px] text-slate-300 leading-snug">{s.follow_up}</p>
        )}

        <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500 leading-tight">
            {s.disclaimer || disclaimer}
          </span>
          <button
            type="button"
            disabled={msg.action_done}
            onClick={() => handleMarkDone(msg.id)}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
              msg.action_done
                ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
            }`}
          >
            {msg.action_done ? "✓ Выполнено" : "✓ Сделал (+15 XP)"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col space-y-3 pb-20">
      {/* Шапка и учтённый контекст пользователя */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">✦ Персональный ИИ-коуч</h2>
            <p className="text-[11px] text-slate-400">
              Без диагнозов, дозировок и подсчёта калорий
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-300"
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
                className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-0.5 text-[10px] text-slate-300"
              >
                {b}
              </span>
            ))}
          </div>
        )}

        {/* 5 активных умных кнопок быстрой тяги */}
        <div className="pt-1 space-y-1.5">
          <div className="text-[11px] font-medium text-emerald-300">
            Быстрые кнопки тяги (1 нажатие → 3–4 варианта):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cravingButtons.map((btn) => (
              <button
                key={btn.code}
                type="button"
                disabled={sending}
                onClick={() => handleSend({ cravingCode: btn.code })}
                className="rounded-xl bg-slate-950 hover:bg-emerald-500/15 hover:border-emerald-500/40 active:scale-95 border border-slate-700/90 px-2.5 py-1.5 text-xs font-medium text-slate-100 transition disabled:opacity-50"
              >
                {btn.emoji} {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Лента сообщений */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 text-center text-xs text-slate-400">
            Загружаем контекст и историю диалога…
          </div>
        ) : messages.length === 0 ? (
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-4 space-y-2.5">
            <p className="text-xs text-slate-300 leading-relaxed">
              Нажмите любую кнопку тяги выше или напишите своими словами, как себя чувствуете. Попробуйте готовый пример:
            </p>
            <div className="space-y-1.5">
              {QUICK_STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSend({ text: q })}
                  className="w-full text-left rounded-xl bg-slate-950 hover:border-slate-700 border border-slate-800 px-3 py-2 text-xs text-slate-200 transition"
                >
                  «{q}» →
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-emerald-500 text-slate-950 px-3.5 py-2.5 text-xs font-semibold shadow">
                  {msg.content}
                </div>
              </div>
            ) : (
              <div key={msg.id}>{renderAssistantCard(msg)}</div>
            )
          )
        )}

        {sending && (
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-3.5 flex items-center gap-2.5 text-xs text-slate-300">
            <span className="w-4 h-4 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin shrink-0" />
            <span>Коуч сверяет ваши привычки, назначения врача и анализы…</span>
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
        className="fixed bottom-[60px] left-0 right-0 z-20 bg-slate-950/95 backdrop-blur border-t border-slate-800/90 px-3 py-2"
      >
        <div className="max-w-md mx-auto flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            disabled={sending}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Напишите: «хочу шоколад», «устал», «затекла спина»…"
            className="flex-1 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-400 focus:outline-none px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition shrink-0"
          >
            Отпр.
          </button>
        </div>
      </form>
    </section>
  );
}
