import React, { useCallback, useEffect, useState } from "react";
import CheckinModals from "./components/CheckinModals.jsx";
import CoachTab from "./components/CoachTab.jsx";
import DisciplineBanner from "./components/DisciplineBanner.jsx";
import DoctorOrdersCard from "./components/DoctorOrdersCard.jsx";
import FocusTimerCard from "./components/FocusTimerCard.jsx";
import HealthRings from "./components/HealthRings.jsx";
import LabsTab from "./components/LabsTab.jsx";
import MlRisksCard from "./components/MlRisksCard.jsx";
import { api, getStoredToken, setStoredToken } from "./lib/api.js";
import {
  getTelegramInitData,
  getTelegramWebApp,
  hapticImpact,
  hapticNotify,
  initTelegramWebApp,
} from "./lib/telegram.js";

const TABS = [
  { id: "home", label: "Главная", icon: "◎" },
  { id: "coach", label: "Коуч", icon: "✦" },
  { id: "labs", label: "Анализы", icon: "🧪" },
  { id: "profile", label: "Профиль", icon: "⚙" },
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

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 3200);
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
        // Сервер может ещё просыпаться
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
      showToast("Демо-данные сброшены к исходному набору.");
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
      // Обновляем ML-риски и профиль в фоне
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
      <div className="min-h-screen flex items-center justify-center bg-slate-950 px-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-400">Загружаем MedLab Health OS…</p>
        </div>
      </div>
    );
  }

  if (!profile || !dashboard) {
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
              4 кольца привычек за пару минут в день, умный таймер фокуса, назначения врача и ML-оценка рисков дефицитов без диагнозов и подсчёта калорий.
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
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] transition-all py-3.5 px-4 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-60"
            >
              {busy ? "Открываем демо-профиль…" : "Открыть демо-вход (1 нажатие)"}
            </button>
            <p className="text-[11px] text-slate-400 text-center leading-snug">
              Для проверки с любого телефона или браузера без регистрации. Все данные в демо-профиле синтетические.
            </p>
          </div>
        </div>

        <footer className="pt-6 border-t border-slate-900 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            БД:{" "}
            <strong className="text-slate-300">
              {health?.database === "neon_postgresql" ? "Neon PostgreSQL" : "SQLite"}
            </strong>
          </span>
          <span>{tgVersion ? `TG WebApp v${tgVersion}` : "Браузерный режим"}</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-24 max-w-md mx-auto px-4 pt-4 space-y-4">
      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 w-[90%] max-w-sm rounded-xl bg-emerald-500 text-slate-950 px-4 py-2.5 text-xs font-semibold shadow-xl text-center">
          {toast}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} className="text-rose-300">
            ✕
          </button>
        </div>
      )}

      {/* ВКЛАДКА 1: ГЛАВНАЯ */}
      {activeTab === "home" && (
        <div className="space-y-4">
          <DisciplineBanner profile={profile} dashboard={dashboard} />

          <HealthRings
            rings={dashboard.rings}
            todayCheckin={dashboard.today_checkin}
            onSelectSphere={(s) => setActiveSphere(s)}
          />

          <FocusTimerCard
            focusInfo={focusInfo}
            externalOrderStart={externalOrderStart}
            onClearExternalOrder={() => setExternalOrderStart(null)}
            onCompleted={loadAllUserData}
          />

          <DoctorOrdersCard
            ordersData={ordersData}
            onRefresh={loadAllUserData}
            onStartTimerForOrder={(order) => setExternalOrderStart(order)}
          />

          <MlRisksCard mlData={mlData} onRefresh={() => api.getMlRisks().then(setMlData).catch(() => {})} />
        </div>
      )}

      {/* ВКЛАДКА 2: ЖИВОЙ ИИ-КОУЧ И 5 КНОПОК ТЯГИ */}
      {activeTab === "coach" && (
        <CoachTab
          onXpEarned={(xp) => {
            loadAllUserData();
            showToast(xp > 0 ? `Отлично! Начислено +${xp} XP` : "Выполнение отмечено!");
          }}
        />
      )}

      {/* ВКЛАДКА 3: АНАЛИЗЫ (28 маркеров, ручная проверка, светофор, Было / Стало, Шпаргалка врачу) */}
      {activeTab === "labs" && (
        <LabsTab
          profile={profile}
          onProfileUpdated={loadAllUserData}
          onLabsSaved={loadAllUserData}
          showToast={showToast}
        />
      )}

      {/* ВКЛАДКА 4: ПРОФИЛЬ */}
      {activeTab === "profile" && (
        <section className="space-y-3 mt-1">
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">{profile.first_name}</h2>
                <p className="text-xs text-slate-400">
                  ID: {profile.user_id} · {profile.gender === "f" ? "Жен." : "Муж."}, {profile.age} лет
                </p>
              </div>
              <span
                className={`rounded-lg px-2 py-1 text-[11px] font-medium border ${
                  profile.is_demo
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                    : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                }`}
              >
                {profile.is_demo ? "Синтетическое демо" : "Telegram-аккаунт"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Язык анализов и шпаргалки:</label>
                <select
                  value={profile.lang || "ru"}
                  disabled={busy}
                  onChange={(e) =>
                    handleProfileUpdate(
                      { lang: e.target.value },
                      `Язык профиля: ${e.target.value === "kk" ? "Қазақша" : "Русский"}`
                    )
                  }
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white"
                >
                  <option value="ru">🇷🇺 Русский</option>
                  <option value="kk">🇰🇿 Қазақша</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Пол (для норм анализов):</label>
                <select
                  value={profile.gender || "f"}
                  disabled={busy}
                  onChange={(e) =>
                    handleProfileUpdate(
                      { gender: e.target.value },
                      `Референсные нормы: ${e.target.value === "m" ? "Мужские" : "Женские"}`
                    )
                  }
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white"
                >
                  <option value="f">Женский</option>
                  <option value="m">Мужской</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <label className="text-xs text-slate-400 block">
                Часовой пояс (для стриков, дневного лимита XP и напоминаний):
              </label>
              <select
                value={profile.timezone}
                disabled={busy}
                onChange={(e) => handleTimezoneChange(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-xs text-white"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <div className="text-slate-400">База данных</div>
                <div className="text-slate-200 font-medium mt-0.5">
                  {health?.database === "neon_postgresql" ? "Neon PostgreSQL" : "SQLite"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <div className="text-slate-400">ML-модель</div>
                <div className="text-emerald-300 font-medium mt-0.5">
                  {health?.ml_models_loaded ? "NHANES активна" : "Загрузка…"}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Управление сессией и приватностью
            </h3>

            {profile.is_demo && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDemoReset}
                className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 py-2.5 text-xs font-semibold text-amber-300 transition"
              >
                ↻ Сбросить синтетические демо-данные
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="w-full rounded-xl bg-slate-800/70 hover:bg-slate-800 py-2.5 text-xs font-medium text-slate-200 transition"
            >
              Выйти из сессии
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => {
                  hapticImpact("medium");
                  setConfirmDelete(true);
                }}
                className="w-full rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 py-2.5 text-xs font-semibold text-rose-300 transition"
              >
                🗑 Удалить все мои данные (/delete)
              </button>
            ) : (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 p-3 space-y-2">
                <p className="text-xs text-rose-200">
                  Удалить профиль, чек-ины, XP, назначения и анализы из базы данных безвозвратно?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeleteMe}
                    className="flex-1 rounded-lg bg-rose-500 py-2 text-xs font-semibold text-white"
                  >
                    Да, удалить всё
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="flex-1 rounded-lg bg-slate-800 py-2 text-xs text-slate-200"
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
        onSaveNutrition={(p) => handleCheckinSave(api.checkinNutrition, p, "Питание")}
        onSaveActivity={(p) => handleCheckinSave(api.checkinActivity, p, "Активность")}
      />

      {/* Нижняя навигация (4 вкладки) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-slate-950/95 backdrop-blur border-t border-slate-800 px-3 py-2">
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
                className={`flex flex-col items-center justify-center rounded-xl py-1.5 transition-all ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <span className="text-sm leading-none">{tab.icon}</span>
                <span className="text-[11px] font-medium mt-1">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
