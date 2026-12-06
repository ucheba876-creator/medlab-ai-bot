import React, { useCallback, useEffect, useState } from "react";
import CheckinModals from "./components/CheckinModals.jsx";
import CoachTab from "./components/CoachTab.jsx";
import DisciplineBanner from "./components/DisciplineBanner.jsx";
import DoctorOrdersCard from "./components/DoctorOrdersCard.jsx";
import FocusTimerCard from "./components/FocusTimerCard.jsx";
import HealthRings from "./components/HealthRings.jsx";
import LabsTab from "./components/LabsTab.jsx";
import MascotRabbit from "./components/MascotRabbit.jsx";
import MedLabLogo from "./components/MedLabLogo.jsx";
import MlRisksCard from "./components/MlRisksCard.jsx";
import { api, getStoredToken, setStoredToken } from "./lib/api.js";
import {
  getTelegramInitData,
  getTelegramWebApp,
  hapticImpact,
  hapticNotify,
  initTelegramWebApp,
} from "./lib/telegram.js";
import { applyTheme, getInitialTheme } from "./lib/theme.js";

function TabIcon({ id }) {
  if (id === "home") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    );
  }
  if (id === "coach") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 12a8 8 0 0 1-8 8H7l-4 3v-6.5A8 8 0 1 1 21 12Z" />
      </svg>
    );
  }
  if (id === "labs") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 3h6" />
        <path d="M10 3v5.4L5.2 17a2.5 2.5 0 0 0 2.2 3.7h9.2a2.5 2.5 0 0 0 2.2-3.7L14 8.4V3" />
        <path d="M7.5 14h9" />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="3.8" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function ThemeIcon({ theme }) {
  if (theme === "dark") {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="4.5" />
        <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

const TABS = [
  { id: "home", label: "Главная" },
  { id: "coach", label: "Коуч" },
  { id: "labs", label: "Анализы" },
  { id: "profile", label: "Профиль" },
];

const TIMEZONE_OPTIONS = [
  "Asia/Almaty",
  "Asia/Qyzylorda",
  "Asia/Aqtobe",
  "Asia/Atyrau",
  "Europe/Moscow",
  "UTC",
];

export default function App() {
  const [theme, setTheme] = useState(() => getInitialTheme());
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [health, setHealth] = useState(null);
  const [profile, setProfile] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [ordersData, setOrdersData] = useState(null);
  const [focusInfo, setFocusInfo] = useState(null);
  const [mlData, setMlData] = useState(null);
  const [activeTab, setActiveTab] = useState("home");
  const [labsTargetPanel, setLabsTargetPanel] = useState(null);
  const [activeSphere, setActiveSphere] = useState(null);
  const [externalOrderStart, setExternalOrderStart] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [celebrateSignal, setCelebrateSignal] = useState(0);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  function handleSelectTheme(nextTheme) {
    hapticImpact("light");
    setTheme(nextTheme === "dark" ? "dark" : "light");
  }

  function handleToggleTheme() {
    handleSelectTheme(theme === "dark" ? "light" : "dark");
  }

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 3000);
  }, []);

  const loadAllUserData = useCallback(async () => {
    const [me, dash, orders, presets, ml] = await Promise.all([
      api.getMe(),
      api.getDashboard(),
      api.getOrders(),
      api.getFocusPresets(),
      api.getMlRisks().catch(() => null),
    ]);
    setProfile(me);
    setDashboard(dash);
    setOrdersData(orders);
    setFocusInfo(presets);
    setMlData(ml);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      initTelegramWebApp(getInitialTheme());
      try {
        const h = await api.health();
        if (!cancelled) setHealth(h);
      } catch {
        // Сервер может ещё запускаться
      }

      const initData = getTelegramInitData();
      if (initData) {
        try {
          const authRes = await api.loginTelegram(initData);
          setStoredToken(authRes.token);
          await loadAllUserData();
          if (!cancelled) setBooting(false);
          return;
        } catch (err) {
          if (!cancelled) setError(err.message);
        }
      }

      const existingToken = getStoredToken();
      if (existingToken) {
        try {
          await loadAllUserData();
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
  }, [loadAllUserData]);

  async function handleDemoLogin() {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.loginDemo();
      setStoredToken(res.token);
      await loadAllUserData();
      setCelebrateSignal((n) => n + 1);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoReset() {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.resetDemo();
      setStoredToken(res.token);
      await loadAllUserData();
      hapticNotify("success");
      showToast("Демо-данные восстановлены.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMe() {
    hapticImpact("heavy");
    setBusy(true);
    setError("");
    try {
      await api.deleteMe();
      setStoredToken("");
      setProfile(null);
      setDashboard(null);
      setOrdersData(null);
      setFocusInfo(null);
      setMlData(null);
      setConfirmDelete(false);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTimezoneChange(tz) {
    hapticImpact("light");
    setBusy(true);
    try {
      const dash = await api.updateTimezone(tz);
      setDashboard(dash);
      setProfile((p) => (p ? { ...p, timezone: tz } : p));
      showToast(`Часовой пояс обновлён: ${tz}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleProfileUpdate(patch, toastMsg) {
    hapticImpact("light");
    setBusy(true);
    try {
      await api.updateProfile(patch);
      await loadAllUserData();
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckinSave(fn, payload, sphereLabel) {
    setBusy(true);
    setError("");
    try {
      const res = await fn(payload);
      setDashboard(res.dashboard);
      setActiveSphere(null);
      setCelebrateSignal((n) => n + 1);
      api.getMlRisks().then(setMlData).catch(() => {});
      api.getMe().then(setProfile).catch(() => {});
      showToast(
        res.xp_gained > 0
          ? `${sphereLabel}: сохранено (+${res.xp_gained} XP)`
          : `${sphereLabel}: обновлено`
      );
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    hapticImpact("light");
    setStoredToken("");
    setProfile(null);
    setDashboard(null);
    setConfirmDelete(false);
  }

  function handleOpenLabsPanel(panelCode) {
    hapticImpact("light");
    setLabsTargetPanel({ panel: panelCode, ts: Date.now() });
    setActiveTab("labs");
  }

  const tgVersion = getTelegramWebApp()?.version || null;

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-app-bg px-6">
        <div className="text-center space-y-3 flex flex-col items-center">
          <MascotRabbit
            variant="full"
            state="thinking"
            size={68}
            interactive={false}
          />
          <p className="text-xs text-ink-muted">Загрузка MedLab…</p>
        </div>
      </div>
    );
  }

  if (!profile || !dashboard) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-app-bg px-5 py-7 max-w-lg mx-auto">
        <div className="space-y-8 mt-2 animate-fade-in">
          <div className="flex items-center justify-between gap-3">
            <MedLabLogo size="md" />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Переключить тему"
              className="btn-secondary rounded-xl p-2 text-ink-secondary"
            >
              <ThemeIcon theme={theme} />
            </button>
          </div>

          <div className="relative pt-8">
            <div className="absolute right-5 -top-1 z-10">
              <MascotRabbit variant="peek" state="idle" size={64} />
            </div>

            <div className="surface-card p-6 space-y-4">
              <div className="space-y-1.5 pr-16">
                <h1 className="text-xl font-bold tracking-tight text-ink leading-snug">
                  Спокойный контроль здоровья каждый день
                </h1>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  Четыре сферы привычек, живая серия дней, таймер фокуса, разбор анализов и советы по вашему профилю без подсчёта калорий.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={busy}
                className="btn-primary w-full rounded-xl py-3.5 px-4 text-sm disabled:opacity-60"
              >
                {busy ? "Вход…" : "Войти в демо"}
              </button>
              <p className="text-[11px] text-ink-muted text-center leading-snug">
                Открывает готовый синтетический профиль для проверки всех четырёх разделов с телефона или компьютера.
              </p>
            </div>
          </div>
        </div>

        <footer className="pt-5 border-t border-app-line flex items-center justify-between text-[11px] text-ink-muted tabular-nums">
          <span>
            База:{" "}
            <strong className="font-medium text-ink-secondary">
              {health?.database === "neon_postgresql"
                ? "Neon PostgreSQL"
                : "SQLite"}
            </strong>
          </span>
          <span>{tgVersion ? `Telegram v${tgVersion}` : "Веб-приложение"}</span>
        </footer>
      </div>
    );
  }

  const activeTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <div className="min-h-screen bg-app-bg">
      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-sm rounded-xl bg-app-card border border-brand-border text-ink px-4 py-2.5 text-xs font-medium shadow-md flex items-center justify-center gap-2 tabular-nums animate-fade-in">
          <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Адаптивный каркас: мобильная колонка / десктоп с боковой навигацией */}
      <div className="max-w-6xl mx-auto px-4 pt-3.5 pb-24 md:px-6 md:py-6 md:flex md:items-start md:gap-6">
        {/* Боковая панель для ноутбука и ПК */}
        <aside className="hidden md:flex md:flex-col md:w-60 lg:w-64 shrink-0 md:sticky md:top-6 space-y-4">
          <div className="surface-card p-4 space-y-4">
            <MedLabLogo size="md" />

            <nav className="space-y-1">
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
                    className={`tactile-btn w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
                      active
                        ? "bg-brand-soft text-brand border-brand-border"
                        : "text-ink-secondary hover:text-ink hover:bg-app-subtle border-transparent"
                    }`}
                  >
                    <TabIcon id={tab.id} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-app-line space-y-2">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-ink-muted">Индекс дня</span>
                <span className="font-bold text-brand">
                  {dashboard.health_index}/100
                </span>
              </div>
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-ink-muted">Серия подряд</span>
                <span className="font-semibold text-ink">
                  {dashboard.streak_days} дн.
                </span>
              </div>
            </div>

            {/* Переключатель темы на ПК */}
            <div className="pt-3 border-t border-app-line space-y-1.5">
              <div className="text-[11px] font-medium text-ink-muted">
                Оформление
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-app-subtle border border-app-line p-1">
                <button
                  type="button"
                  onClick={() => handleSelectTheme("light")}
                  className={`tactile-btn rounded-lg py-1.5 text-xs font-semibold ${
                    theme === "light"
                      ? "bg-app-card text-brand shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Светлая
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTheme("dark")}
                  className={`tactile-btn rounded-lg py-1.5 text-xs font-semibold ${
                    theme === "dark"
                      ? "bg-app-card text-brand shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Тёмная
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Основная рабочая область */}
        <main className="flex-1 min-w-0 max-w-md mx-auto md:max-w-none w-full space-y-3.5">
          {/* Мобильная шапка с логотипом +M и переключателем темы */}
          <header className="md:hidden flex items-center justify-between gap-2 px-0.5 pb-0.5">
            <MedLabLogo size="sm" />

            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-app-card border border-app-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
                {activeTabMeta.label}
              </span>
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label="Переключить тему"
                className="tactile-btn rounded-full bg-app-card border border-app-line p-1.5 text-ink-secondary hover:text-ink"
              >
                <ThemeIcon theme={theme} />
              </button>
            </div>
          </header>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setError("")}
                className="tactile-btn rounded-md p-1 text-rose-500 hover:text-rose-700"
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
          )}

          {/* ВКЛАДКА 1: ГЛАВНАЯ (двухколоночная сетка на ноутбуке/ПК) */}
          {activeTab === "home" && (
            <div
              key="tab-home"
              className="lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start space-y-3.5 lg:space-y-0 animate-fade-in"
            >
              <div className="lg:col-span-7 space-y-3.5">
                <DisciplineBanner
                  profile={profile}
                  dashboard={dashboard}
                  celebrateSignal={celebrateSignal}
                  onOpenLabsPanel={handleOpenLabsPanel}
                />

                <HealthRings
                  rings={dashboard.rings}
                  todayCheckin={dashboard.today_checkin}
                  onSelectSphere={(s) => setActiveSphere(s)}
                />

                <FocusTimerCard
                  focusInfo={focusInfo}
                  externalOrderStart={externalOrderStart}
                  onClearExternalOrder={() => setExternalOrderStart(null)}
                  onCompleted={() => {
                    setCelebrateSignal((n) => n + 1);
                    loadAllUserData();
                  }}
                />
              </div>

              <div className="lg:col-span-5 space-y-3.5">
                <DoctorOrdersCard
                  ordersData={ordersData}
                  onRefresh={loadAllUserData}
                  onStartTimerForOrder={(order) => setExternalOrderStart(order)}
                />

                <MlRisksCard
                  mlData={mlData}
                  onRefresh={() =>
                    api
                      .getMlRisks()
                      .then(setMlData)
                      .catch(() => {})
                  }
                  onOpenLabsPanel={handleOpenLabsPanel}
                />
              </div>
            </div>
          )}

          {/* ВКЛАДКА 2: КОУЧ MEDLAB */}
          {activeTab === "coach" && (
            <div key="tab-coach" className="animate-fade-in">
              <CoachTab
                onXpEarned={(xp) => {
                  setCelebrateSignal((n) => n + 1);
                  loadAllUserData();
                  showToast(
                    xp > 0 ? `Шаг отмечен (+${xp} XP)` : "Шаг отмечен в дневнике"
                  );
                }}
              />
            </div>
          )}

          {/* ВКЛАДКА 3: АНАЛИЗЫ */}
          {activeTab === "labs" && (
            <div key="tab-labs" className="animate-fade-in">
              <LabsTab
                profile={profile}
                targetPanelRequest={labsTargetPanel}
                onClearTargetPanel={() => setLabsTargetPanel(null)}
                onProfileUpdated={loadAllUserData}
                onLabsSaved={() => {
                  setCelebrateSignal((n) => n + 1);
                  loadAllUserData();
                }}
                showToast={showToast}
              />
            </div>
          )}

          {/* ВКЛАДКА 4: ПРОФИЛЬ */}
          {activeTab === "profile" && (
            <section
              key="tab-profile"
              className="lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start space-y-3.5 lg:space-y-0 animate-fade-in"
            >
              <div className="surface-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-ink">
                      {profile.first_name}
                    </h2>
                    <p className="text-xs text-ink-muted tabular-nums mt-0.5">
                      ID {profile.user_id} ·{" "}
                      {profile.gender === "f" ? "Женский" : "Мужской"},{" "}
                      {profile.age} лет
                    </p>
                  </div>
                  <span
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border ${
                      profile.is_demo
                        ? "bg-app-subtle border-app-line text-ink-secondary"
                        : "bg-brand-soft border-brand-border text-brand"
                    }`}
                  >
                    {profile.is_demo ? "Демо-профиль" : "Telegram"}
                  </span>
                </div>

                {/* Переключатель темы оформления в Профиле */}
                <div className="pt-2.5 border-t border-app-line space-y-1.5">
                  <label className="text-xs text-ink-muted block">
                    Тема оформления:
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-app-subtle border border-app-line p-1">
                    <button
                      type="button"
                      onClick={() => handleSelectTheme("light")}
                      className={`tactile-btn rounded-lg py-2 text-xs font-semibold ${
                        theme === "light"
                          ? "bg-app-card text-brand shadow-sm"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Светлая
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTheme("dark")}
                      className={`tactile-btn rounded-lg py-2 text-xs font-semibold ${
                        theme === "dark"
                          ? "bg-app-card text-brand shadow-sm"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Тёмная
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-app-line">
                  <div className="space-y-1">
                    <label className="text-xs text-ink-muted block">
                      Язык анализов:
                    </label>
                    <select
                      value={profile.lang || "ru"}
                      disabled={busy}
                      onChange={(e) =>
                        handleProfileUpdate(
                          { lang: e.target.value },
                          `Язык анализов: ${
                            e.target.value === "kk" ? "Қазақша" : "Русский"
                          }`
                        )
                      }
                      className="input-field w-full px-2.5 py-2 text-xs"
                    >
                      <option value="ru">Русский</option>
                      <option value="kk">Қазақша</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-ink-muted block">
                      Пол для норм:
                    </label>
                    <select
                      value={profile.gender || "f"}
                      disabled={busy}
                      onChange={(e) =>
                        handleProfileUpdate(
                          { gender: e.target.value },
                          `Нормы анализов: ${
                            e.target.value === "m" ? "Мужские" : "Женские"
                          }`
                        )
                      }
                      className="input-field w-full px-2.5 py-2 text-xs"
                    >
                      <option value="f">Женский</option>
                      <option value="m">Мужской</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5 pt-2.5 border-t border-app-line">
                  <label className="text-xs text-ink-muted block">
                    Часовой пояс (для серий отметок и дневного лимита XP):
                  </label>
                  <select
                    value={profile.timezone}
                    disabled={busy}
                    onChange={(e) => handleTimezoneChange(e.target.value)}
                    className="input-field w-full px-3 py-2 text-xs"
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div className="sub-panel p-2.5">
                    <div className="text-[11px] text-ink-muted">База данных</div>
                    <div className="text-ink font-medium mt-0.5">
                      {health?.database === "neon_postgresql"
                        ? "Neon PostgreSQL"
                        : "SQLite"}
                    </div>
                  </div>
                  <div className="sub-panel p-2.5">
                    <div className="text-[11px] text-ink-muted">
                      Оценка рисков
                    </div>
                    <div className="text-brand font-medium mt-0.5">
                      {health?.ml_models_loaded ? "NHANES активна" : "Загрузка…"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="surface-card p-4 sm:p-5 space-y-2.5">
                <h3 className="text-xs font-semibold text-ink-muted">
                  Сессия и данные
                </h3>

                {profile.is_demo && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDemoReset}
                    className="btn-secondary w-full rounded-xl py-2.5 text-xs"
                  >
                    Сбросить демо
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-secondary w-full rounded-xl py-2.5 text-xs text-ink-secondary"
                >
                  Выйти
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      hapticImpact("medium");
                      setConfirmDelete(true);
                    }}
                    className="tactile-btn w-full rounded-xl bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/30 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
                  >
                    Удалить данные
                  </button>
                ) : (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2.5 animate-fade-in">
                    <p className="text-xs text-rose-800 dark:text-rose-200 leading-snug">
                      Удалить профиль, отметки дня, историю коуча, назначения и анализы без возможности восстановления?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleDeleteMe}
                        className="tactile-btn flex-1 rounded-lg bg-rose-600 hover:bg-rose-700 py-2 text-xs font-semibold text-white"
                      >
                        Удалить
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="btn-secondary flex-1 rounded-lg py-2 text-xs"
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Модалки чек-инов по 4 сферам */}
      <CheckinModals
        sphere={activeSphere}
        todayCheckin={dashboard.today_checkin}
        activityLibrary={dashboard.activity_library}
        busy={busy}
        onClose={() => setActiveSphere(null)}
        onSaveSleep={(p) => handleCheckinSave(api.checkinSleep, p, "Сон")}
        onSaveStress={(p) => handleCheckinSave(api.checkinStress, p, "Стресс")}
        onSaveNutrition={(p) =>
          handleCheckinSave(api.checkinNutrition, p, "Питание")
        }
        onSaveActivity={(p) =>
          handleCheckinSave(api.checkinActivity, p, "Активность")
        }
      />

      {/* Нижняя мобильная навигация (скрыта на md+) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-app-card/95 backdrop-blur-md border-t border-app-line px-3 pt-1.5 safe-bottom-nav">
        <div className="max-w-md mx-auto grid grid-cols-4 gap-1 h-[54px]">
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
                className={`tactile-btn flex flex-col items-center justify-center rounded-xl py-1 border ${
                  active
                    ? "bg-brand-soft text-brand border-brand-border"
                    : "text-ink-muted hover:text-ink border-transparent"
                }`}
              >
                <TabIcon id={tab.id} />
                <span className="text-[11px] font-medium mt-0.5">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
