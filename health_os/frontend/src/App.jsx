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
  const [activeSphere, setActiveSphere] = useState(null);
  const [externalOrderStart, setExternalOrderStart] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [celebrateSignal, setCelebrateSignal] = useState(0);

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
      initTelegramWebApp();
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

  const tgVersion = getTelegramWebApp()?.version || null;

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] px-6">
        <div className="text-center space-y-3 flex flex-col items-center">
          <MascotRabbit state="thinking" size={64} interactive={false} />
          <p className="text-xs text-slate-500">Загрузка MedLab…</p>
        </div>
      </div>
    );
  }

  if (!profile || !dashboard) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-[#F6F7F9] px-5 py-7 max-w-md mx-auto">
        <div className="space-y-6 mt-2 animate-fade-in">
          <MedLabLogo size="md" subtitle="Дневник привычек и показателей здоровья" />

          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] p-1.5">
                <MascotRabbit state="idle" size={72} />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-semibold tracking-tight text-slate-900 leading-snug">
                  Спокойный контроль здоровья каждый день
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Четыре сферы привычек, таймер фокуса, разбор анализов и советы по вашему профилю без подсчёта калорий.
                </p>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={busy}
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] py-3.5 px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Вход…" : "Войти в демо"}
            </button>
            <p className="text-[11px] text-slate-400 text-center leading-snug">
              Открывает готовый синтетический профиль для проверки всех четырёх вкладок с телефона или браузера.
            </p>
          </div>
        </div>

        <footer className="pt-5 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
          <span>
            База:{" "}
            <strong className="font-medium text-slate-700">
              {health?.database === "neon_postgresql" ? "Neon PostgreSQL" : "SQLite"}
            </strong>
          </span>
          <span>{tgVersion ? `Telegram v${tgVersion}` : "Браузерный режим"}</span>
        </footer>
      </div>
    );
  }

  const activeTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-24 max-w-md mx-auto px-4 pt-3.5 space-y-3.5">
      {/* Чистая шапка приложения с логотипом MedLab */}
      <header className="flex items-center justify-between gap-2 px-0.5 pb-0.5">
        <MedLabLogo size="sm" />
        <span className="rounded-full bg-white border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-medium text-slate-600">
          {activeTabMeta.label}
        </span>
      </header>

      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 w-[90%] max-w-sm rounded-xl bg-white border border-[#0F766E]/35 text-slate-900 px-4 py-2.5 text-xs font-medium shadow-sm flex items-center justify-center gap-2 tabular-nums animate-fade-in">
          <span className="w-2 h-2 rounded-full bg-[#0F766E] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 flex items-center justify-between gap-2">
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

      {/* ВКЛАДКА 1: ГЛАВНАЯ */}
      {activeTab === "home" && (
        <div key="tab-home" className="space-y-3.5 animate-fade-in">
          <DisciplineBanner
            profile={profile}
            dashboard={dashboard}
            celebrateSignal={celebrateSignal}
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

          <DoctorOrdersCard
            ordersData={ordersData}
            onRefresh={loadAllUserData}
            onStartTimerForOrder={(order) => setExternalOrderStart(order)}
          />

          <MlRisksCard
            mlData={mlData}
            onRefresh={() => api.getMlRisks().then(setMlData).catch(() => {})}
          />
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
                xp > 0
                  ? `Шаг отмечен (+${xp} XP)`
                  : "Шаг отмечен в дневнике"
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
        <section key="tab-profile" className="space-y-3 animate-fade-in">
          <div className="surface-card p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {profile.first_name}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  ID {profile.user_id} ·{" "}
                  {profile.gender === "f" ? "Женский" : "Мужской"},{" "}
                  {profile.age} лет
                </p>
              </div>
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border ${
                  profile.is_demo
                    ? "bg-[#F6F7F9] border-[#E5E7EB] text-slate-600"
                    : "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]"
                }`}
              >
                {profile.is_demo ? "Демо-профиль" : "Telegram"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-[#E5E7EB]">
              <div className="space-y-1">
                <label className="text-xs text-slate-500 block">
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
                  className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="ru">Русский</option>
                  <option value="kk">Қазақша</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500 block">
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
                  className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="f">Женский</option>
                  <option value="m">Мужской</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 pt-2.5 border-t border-[#E5E7EB]">
              <label className="text-xs text-slate-500 block">
                Часовой пояс (для серий отметок и дневного лимита XP):
              </label>
              <select
                value={profile.timezone}
                disabled={busy}
                onChange={(e) => handleTimezoneChange(e.target.value)}
                className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-3 py-2 text-xs text-slate-900"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs pt-1">
              <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-2.5">
                <div className="text-[11px] text-slate-500">База данных</div>
                <div className="text-slate-900 font-medium mt-0.5">
                  {health?.database === "neon_postgresql"
                    ? "Neon PostgreSQL"
                    : "SQLite"}
                </div>
              </div>
              <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-2.5">
                <div className="text-[11px] text-slate-500">Оценка рисков</div>
                <div className="text-[#0F766E] font-medium mt-0.5">
                  {health?.ml_models_loaded ? "NHANES активна" : "Загрузка…"}
                </div>
              </div>
            </div>
          </div>

          <div className="surface-card p-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500">
              Сессия и данные
            </h3>

            {profile.is_demo && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDemoReset}
                className="tactile-btn w-full rounded-xl bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] py-2.5 text-xs font-medium text-slate-800"
              >
                Сбросить демо
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="tactile-btn w-full rounded-xl bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] py-2.5 text-xs font-medium text-slate-700"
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
                className="tactile-btn w-full rounded-xl bg-rose-50 hover:bg-rose-100/70 border border-rose-200 py-2.5 text-xs font-semibold text-rose-700"
              >
                Удалить данные
              </button>
            ) : (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-2.5 animate-fade-in">
                <p className="text-xs text-rose-800 leading-snug">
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
                    className="tactile-btn flex-1 rounded-lg bg-white border border-[#E5E7EB] py-2 text-xs font-medium text-slate-700"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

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

      {/* Нижняя навигация (4 вкладки) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur border-t border-[#E5E7EB] px-3 py-1.5">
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
                className={`tactile-btn flex flex-col items-center justify-center rounded-xl py-1.5 border ${
                  active
                    ? "bg-[#F0FDFA] text-[#0F766E] border-[#CCFBF1]"
                    : "text-slate-500 hover:text-slate-800 border-transparent"
                }`}
              >
                <TabIcon id={tab.id} />
                <span className="text-[11px] font-medium mt-1">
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
