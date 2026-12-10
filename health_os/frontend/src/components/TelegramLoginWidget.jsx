import React, { useEffect, useRef, useState } from "react";
import { hapticImpact } from "../lib/telegram.js";
import { ChevronDownIcon } from "./Icons.jsx";

function isLocalHostname() {
  if (typeof window === "undefined") return true;
  const host = (window.location.hostname || "").toLowerCase();
  return (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local")
  );
}

/**
 * Официальный Telegram Login Widget для входа через браузер / PWA.
 * На локальном адресе или до привязки бота аккуратно свёрнут в компактную секцию,
 * чтобы не перегружать экран техническими деталями.
 */
export default function TelegramLoginWidget({
  botUsername,
  onAuth,
  disabled = false,
}) {
  const containerRef = useRef(null);
  const onAuthRef = useRef(onAuth);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [forceShowOnLocal, setForceShowOnLocal] = useState(false);

  onAuthRef.current = onAuth;

  const cleanUsername = (botUsername || "").trim().replace(/^@+/, "");
  const isLocal = isLocalHostname();
  const shouldMountWidget =
    Boolean(cleanUsername) && !disabled && (!isLocal || forceShowOnLocal);

  useEffect(() => {
    if (!shouldMountWidget || !containerRef.current) return undefined;

    const callbackName = "__onMedLabTelegramLogin";
    window[callbackName] = (tgUser) => {
      if (tgUser && typeof onAuthRef.current === "function") {
        onAuthRef.current(tgUser);
      }
    };

    const holder = containerRef.current;
    holder.innerHTML = "";
    setScriptFailed(false);

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", cleanUsername);
    script.setAttribute("data-size", "medium");
    script.setAttribute("data-radius", "12");
    script.setAttribute("data-request-access", "write");
    script.setAttribute("data-onauth", `${callbackName}(user)`);
    script.onerror = () => {
      setScriptFailed(true);
    };

    holder.appendChild(script);

    return () => {
      holder.innerHTML = "";
      try {
        if (window[callbackName]) {
          delete window[callbackName];
        }
      } catch {
        window[callbackName] = undefined;
      }
    };
  }, [cleanUsername, shouldMountWidget]);

  // В локальной среде или без username бота прячем подробности в аккуратную раскрываемую плашку
  if (!cleanUsername || (isLocal && !forceShowOnLocal)) {
    return (
      <div className="rounded-xl border border-app-line bg-app-subtle/75 overflow-hidden">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            hapticImpact("light");
            setExpanded((v) => !v);
          }}
          className="tactile-btn w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-medium text-ink-secondary hover:text-ink"
        >
          <span>Вход через аккаунт Telegram</span>
          <ChevronDownIcon
            size={14}
            className={`shrink-0 transition-transform duration-200 ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>

        {expanded && (
          <div className="px-3.5 pb-3 pt-2 border-t border-app-line space-y-2 text-[11px] text-ink-muted leading-relaxed animate-fade-in">
            {!cleanUsername ? (
              <p>
                Внутри Telegram Mini App вход выполняется автоматически. Для входа через обычный браузер привяжите домен к боту или используйте локальный профиль на устройстве.
              </p>
            ) : (
              <>
                <p>
                  Виджет входа @{cleanUsername} работает на публичном HTTPS-домене. На локальном адресе удобнее использовать профиль выше или демо-режим.
                </p>
                <button
                  type="button"
                  onClick={() => setForceShowOnLocal(true)}
                  className="btn-secondary rounded-lg px-3 py-1.5 text-[11px]"
                >
                  Загрузить кнопку Telegram
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sub-panel p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-ink">Вход через Telegram</span>
        <span className="text-[11px] text-ink-muted">@{cleanUsername}</span>
      </div>

      {scriptFailed ? (
        <p className="text-[11px] text-ink-muted leading-relaxed">
          Виджет Telegram сейчас недоступен в сети браузера. Создайте профиль выше или откройте приложение в Telegram.
        </p>
      ) : (
        <>
          <div
            ref={containerRef}
            className="min-h-[40px] flex items-center justify-center py-0.5"
          />
          <p className="text-[11px] text-ink-muted leading-snug">
            Синхронизирует единый профиль по вашему Telegram ID.
          </p>
        </>
      )}
    </div>
  );
}
