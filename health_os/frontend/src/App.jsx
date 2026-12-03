import React, { useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "./lib/api.js";
import {
  getTelegramInitData,
  getTelegramWebApp,
  hapticImpact,
  hapticNotify,
  initTelegramWebApp,
} from "./lib/telegram.js";

const TABS = [
  { id: "today", label: "Сегодня" },
  { id: "coach", label: "Коуч" },
  { id: "focus", label: "Фокус" },
  { id: "labs", label: "Анализы" },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [health, setHealth] = useState(null);
  const [profile, setProfile] = useState(null);
  const [activeTab, setActiveTab] = useState("today");

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      initTelegramWebApp();
      try {
        const h = await api.health();
        if (!cancelled) setHealth(h);
      } catch {
        // Если бэкенд ещё поднимается, покажем ошибку ниже
      }

      const initData = getTelegramInitData();
      if (initData) {
        try {
          const authRes = await api.loginTelegram(initData);
          setStoredToken(authRes.token);
          const me = await api.getMe();
          if (!cancelled) setProfile(me);
          if (!cancelled) setBooting(false);
          return;
        } catch (err) {
          if (!cancelled) setError(err.message);
        }
      }

      const existingToken = getStoredToken();
      if (existingToken) {
        try {
          const me = await api.getMe();
          if (!cancelled) setProfile(me);
        } catch {
          setStoredToken("");
        }
      }
      if (!cancelled) setBooting(false);
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDemoLogin() {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.loginDemo();
      setStoredToken(res.token);
      const me = await api.getMe();
      setProfile(me);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoReset() {
    hapticImpact("light");
    setBusy(true);
    setError("");
    try {
      const res = await api.resetDemo();
      setStoredToken(res.token);
      const me = await api.getMe();
      setProfile(me);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    hapticImpact("light");
    setStoredToken("");
    setProfile(null);
  }

  const tgVersion = getTelegramWebApp()?.version || null;

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 px-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-400">Запускаем MedLab Health OS…</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-slate-950 px-5 py-8 max-w-md mx-auto">
        <div className="space-y-6 mt-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 text-xs font-medium text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            MedLab Health OS · Sprint 2
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Ежедневный помощник сохранения здоровья
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Привычки за пару минут в день, рекомендации врача, разбор 28 биомаркеров и ИИ-коуч без диагнозов и подсчёта калорий.
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={busy}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] transition-all py-3.5 px-4 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-60"
            >
              {busy ? "Открываем демо-профиль…" : "Открыть демо-вход (1 нажатие)"}
            </button>
            <p className="text-[11px] text-slate-400 text-center leading-snug">
              Для проверки с любого телефона или ноутбука без регистрации. Все данные в демо-профиле синтетические.
            </p>
          </div>
        </div>

        <footer className="pt-6 border-t border-slate-900 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            БД:{" "}
            <strong className="text-slate-300">
              {health?.database === "neon_postgresql"
                ? "Neon PostgreSQL"
                : health?.database === "sqlite_local"
                ? "SQLite (локально)"
                : "проверка…"}
            </strong>
          </span>
          <span>{tgVersion ? `TG WebApp v${tgVersion}` : "Браузерный режим"}</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-24 max-w-md mx-auto px-4 pt-4 space-y-4">
      {/* Верхняя панель профиля */}
      <header className="flex items-center justify-between gap-2 rounded-2xl bg-slate-900/90 border border-slate-800 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-white">{profile.first_name}</span>
            {profile.is_demo && (
              <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                Синтетическое демо
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Пояс: {profile.timezone} · 14д: <strong className="text-emerald-300">{profile.xp_14d} XP</strong>
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {profile.is_demo && (
            <button
              type="button"
              onClick={handleDemoReset}
              disabled={busy}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs text-slate-200 transition"
            >
              Сброс
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg bg-slate-800/70 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-400 transition"
          >
            Выйти
          </button>
        </div>
      </header>

      {/* Сводка каркаса Дня 1 */}
      <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Вкладка: {TABS.find((t) => t.id === activeTab)?.label}
          </h2>
          <span className="text-[11px] text-emerald-400">
            {health?.database === "neon_postgresql" ? "Neon подключён" : "Локальная БД"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3">
            <div className="text-slate-400">Дней чек-ина</div>
            <div className="text-lg font-bold text-white mt-0.5">{profile.checkin_days_total}</div>
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3">
            <div className="text-slate-400">Опыт за 14 дней</div>
            <div className="text-lg font-bold text-emerald-400 mt-0.5">{profile.xp_14d} XP</div>
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3">
            <div className="text-slate-400">Назначения врача</div>
            <div className="text-lg font-bold text-white mt-0.5">{profile.active_orders_count}</div>
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3">
            <div className="text-slate-400">Маркеры анализов</div>
            <div className="text-lg font-bold text-sky-400 mt-0.5">{profile.lab_markers_count}</div>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Каркас Mini App + FastAPI + БД готов к проверке. Следующими шагами сюда подключаются ML-модель NHANES, 4 SVG-кольца здоровья, ИИ-коуч и вкладка анализов.
        </p>
      </section>

      {/* Нижняя навигация */}
      <nav className="fixed bottom-0 left-0 right-0 bg-slate-950/95 backdrop-blur border-t border-slate-800 px-4 py-2">
        <div className="max-w-md mx-auto grid grid-cols-4 gap-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  setActiveTab(tab.id);
                }}
                className={`rounded-xl py-2 text-xs font-medium transition-all ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
