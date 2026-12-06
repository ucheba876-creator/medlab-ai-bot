import { syncTelegramThemeColors } from "./telegram.js";

const THEME_KEY = "medlab_theme";

export function getInitialTheme() {
  if (typeof window === "undefined") return "light";
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // Игнорируем ограничения хранилища
  }
  return "light";
}

export function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", next === "dark");
    const meta = document.getElementById("meta-theme-color");
    if (meta) {
      meta.setAttribute("content", next === "dark" ? "#111412" : "#F2F3F0");
    }
  }
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Игнорируем ограничения хранилища
  }
  syncTelegramThemeColors(next);
  return next;
}
