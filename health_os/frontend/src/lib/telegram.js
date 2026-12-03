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
      tg.setHeaderColor("#020617");
    }
    if (typeof tg.setBackgroundColor === "function") {
      tg.setBackgroundColor("#020617");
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
    // В обычном браузере тихий no-op
  }
}

export function hapticNotify(type = "success") {
  const tg = getTelegramWebApp();
  try {
    tg?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // В обычном браузере тихий no-op
  }
}
