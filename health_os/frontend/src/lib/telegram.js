export function getTelegramWebApp() {
  if (typeof window !== "undefined" && window.Telegram && window.Telegram.WebApp) {
    return window.Telegram.WebApp;
  }
  return null;
}

export function initTelegramWebApp() {
  const tg = getTelegramWebApp();
  if (!tg) return null;
  try {
    tg.ready();
    tg.expand();
    if (typeof tg.setHeaderColor === "function") {
      tg.setHeaderColor("#F6F7F9");
    }
    if (typeof tg.setBackgroundColor === "function") {
      tg.setBackgroundColor("#F6F7F9");
    }
  } catch {
    // Игнорируем различия старых версий клиентов Telegram
  }
  return tg;
}

export function getTelegramInitData() {
  const tg = getTelegramWebApp();
  return tg && tg.initData ? tg.initData : "";
}

export function hapticImpact(style = "light") {
  const tg = getTelegramWebApp();
  try {
    tg?.HapticFeedback?.impactOccurred(style);
  } catch {
    // Тихий no-op в обычном браузере
  }
}

export function hapticSelection() {
  const tg = getTelegramWebApp();
  try {
    tg?.HapticFeedback?.selectionChanged();
  } catch {
    // Тихий no-op
  }
}

export function hapticNotify(type = "success") {
  const tg = getTelegramWebApp();
  try {
    tg?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // Тихий no-op
  }
}

/**
 * Подписывается на сворачивание/возврат вкладки (visibilitychange)
 * и события Telegram WebApp deactivated / activated (если поддерживаются).
 */
export function subscribeAppVisibility(onHidden, onVisible) {
  const handleVis = () => {
    if (document.hidden) {
      onHidden();
    } else {
      onVisible();
    }
  };
  document.addEventListener("visibilitychange", handleVis);

  const tg = getTelegramWebApp();
  const hasTgEvents = Boolean(tg && typeof tg.onEvent === "function");
  if (hasTgEvents) {
    try {
      tg.onEvent("deactivated", onHidden);
      tg.onEvent("activated", onVisible);
    } catch {
      // Старые клиенты Telegram не поддерживают deactivated/activated
    }
  }

  return () => {
    document.removeEventListener("visibilitychange", handleVis);
    if (hasTgEvents && typeof tg.offEvent === "function") {
      try {
        tg.offEvent("deactivated", onHidden);
        tg.offEvent("activated", onVisible);
      } catch {
        // Игнорируем
      }
    }
  };
}
