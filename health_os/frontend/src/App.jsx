import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  InfoIcon,
} from "./components/Icons.jsx";
import CheckinModals from "./components/CheckinModals.jsx";
import CoachTab from "./components/CoachTab.jsx";
import DisciplineBanner from "./components/DisciplineBanner.jsx";
import DoctorOrdersCard from "./components/DoctorOrdersCard.jsx";
import HealthRings from "./components/HealthRings.jsx";
import LabsTab from "./components/LabsTab.jsx";
import MascotRabbit from "./components/MascotRabbit.jsx";
import MedLabLogo from "./components/MedLabLogo.jsx";
import MlRisksCard from "./components/MlRisksCard.jsx";
import ProfileTab from "./components/ProfileTab.jsx";
import SummaryTab from "./components/SummaryTab.jsx";
import TelegramLoginWidget from "./components/TelegramLoginWidget.jsx";
import {
  getLangNativeName,
  LanguageSwitcher,
  normalizeLang,
  useLang,
} from "./i18n.js";
import {
  api,
  getSavedProfiles,
  getStoredToken,
  removeSavedProfile,
  setStoredToken,
  upsertSavedProfile,
} from "./lib/api.js";
import {
  getTelegramInitData,
  getTelegramWebApp,
  hapticImpact,
  hapticNotify,
  hapticSelection,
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
        <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" />
        <rect x="13" y="3.5" width="7.5" height="7.5" rx="2" />
        <rect x="3.5" y="13" width="7.5" height="7.5" rx="2" />
        <rect x="13" y="13" width="7.5" height="7.5" rx="2" />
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
  if (id === "summary") {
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
        <path d="M4 19.5h16" />
        <rect x="6" y="11" width="2.8" height="5.5" rx="0.8" />
        <rect x="10.6" y="7.5" width="2.8" height="9" rx="0.8" />
        <rect x="15.2" y="5" width="2.8" height="11.5" rx="0.8" />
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

const AGE_MIN = 18;
const AGE_MAX = 50;

const HEIGHT_MIN = 120;
const HEIGHT_MAX = 230;
const WEIGHT_MIN = 30;
const WEIGHT_MAX = 250;

function parseAgeValidation(rawAge) {
  const str = String(rawAge ?? "").trim();
  if (!str) {
    return { valid: false, num: null, showRangeNotice: false };
  }
  const num = Number(str);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { valid: false, num: null, showRangeNotice: true };
  }
  if (num < AGE_MIN || num > AGE_MAX) {
    return { valid: false, num, showRangeNotice: true };
  }
  return { valid: true, num, showRangeNotice: false };
}

function parseOptionalMetric(rawVal, min, max) {
  const str = String(rawVal ?? "")
    .trim()
    .replace(",", ".");
  if (!str) return { valid: true, num: null };
  const num = Number(str);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { valid: false, num: null };
  }
  return { valid: true, num: Math.round(num * 10) / 10 };
}

const TAB_IDS = ["home", "labs", "summary", "coach", "profile"];

const TIMEZONE_OPTIONS = [
  "Asia/Almaty",
  "Asia/Qyzylorda",
  "Asia/Aqtobe",
  "Asia/Atyrau",
  "Europe/Moscow",
  "UTC",
];

function buildDefaultRhythms(t) {
  return [
    {
      code: "gentle",
      title: t("rhythm.gentle.title"),
      subtitle: t("rhythm.gentle.subtitle"),
      activity_target_minutes: 20,
      activity_target_steps: 5000,
      activity_target_steps_label: "5 000",
      water_target_glasses: 5,
    },
    {
      code: "standard",
      title: t("rhythm.standard.title"),
      subtitle: t("rhythm.standard.subtitle"),
      activity_target_minutes: 30,
      activity_target_steps: 7500,
      activity_target_steps_label: "7 500",
      water_target_glasses: 6,
    },
    {
      code: "intensive",
      title: t("rhythm.intensive.title"),
      subtitle: t("rhythm.intensive.subtitle"),
      activity_target_minutes: 45,
      activity_target_steps: 10000,
      activity_target_steps_label: "10 000+",
      water_target_glasses: 8,
    },
  ];
}

function formatStepsTarget(r) {
  if (!r) return "7 500";
  if (r.activity_target_steps_label) return r.activity_target_steps_label;
  if (r.code === "intensive" || Number(r.activity_target_steps) >= 10000) {
    return "10 000+";
  }
  return Number(r.activity_target_steps || 7500).toLocaleString("ru-RU");
}

function getLocalDateIsoForTz(tzName = "Asia/Almaty") {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tzName || "Asia/Almaty",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
}

function RhythmSelector({ value, options, onChange, disabled = false }) {
  const { t } = useLang();
  const items =
    Array.isArray(options) && options.length > 0
      ? options
      : buildDefaultRhythms(t);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {items.map((r) => {
        const active = value === r.code;
        return (
          <button
            key={r.code}
            type="button"
            disabled={disabled}
            onClick={() => {
              hapticSelection();
              onChange(r.code);
            }}
            className={`tactile-btn rounded-xl p-2.5 text-left border ${
              active
                ? "bg-brand-soft border-brand text-brand"
                : "bg-app-subtle border-app-line text-ink-secondary hover:border-app-strong"
            }`}
          >
            <div className="text-xs font-semibold text-ink">{r.title}</div>
            <div className="text-[10px] text-ink-muted mt-0.5 tabular-nums">
              {r.activity_target_minutes} {t("common.minShort")} ·{" "}
              {formatStepsTarget(r)} {t("common.stepsShort")}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export default function App() {
  const { lang, setLang, t, formatDecimal, formatBmiNote } = useLang();
  const [theme, setTheme] = useState(() => getInitialTheme());
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [health, setHealth] = useState(null);
  const [authConfig, setAuthConfig] = useState(null);
  const [savedProfiles, setSavedProfiles] = useState(() => getSavedProfiles());
  const [profile, setProfile] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [ordersData, setOrdersData] = useState(null);
  const [mlData, setMlData] = useState(null);
  const [activeTab, setActiveTab] = useState("home");
  const [labsTargetPanel, setLabsTargetPanel] = useState(null);
  const [coachInitialPrompt, setCoachInitialPrompt] = useState(null);
  const [activeSphere, setActiveSphere] = useState(null);
  const [unrecognizedNutritionItems, setUnrecognizedNutritionItems] = useState(
    []
  );
  const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Поля создания нового профиля (ритм дня при регистрации — необязателен, по умолчанию «Стандартный»)
  const [regName, setRegName] = useState("");
  const [regGender, setRegGender] = useState("f");
  const [regAge, setRegAge] = useState(22);
  const [regHeight, setRegHeight] = useState("");
  const [regWeight, setRegWeight] = useState("");
  const [regRhythm, setRegRhythm] = useState("standard");
  const [showRegRhythm, setShowRegRhythm] = useState(false);
  const [showNewProfileFormInTab, setShowNewProfileFormInTab] = useState(false);

  // Поля редактирования текущего профиля во вкладке Профиль
  const [editName, setEditName] = useState("");
  const [editGender, setEditGender] = useState("f");
  const [editAge, setEditAge] = useState(22);
  const [editHeight, setEditHeight] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [editAllergies, setEditAllergies] = useState("");

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 3000);
  }, []);

  const ageRangeNotice = t("auth.errAgeRange");

  const computeLiveBmi = useCallback(
    (rawHeight, rawWeight) => {
      const h = parseOptionalMetric(rawHeight, HEIGHT_MIN, HEIGHT_MAX);
      const w = parseOptionalMetric(rawWeight, WEIGHT_MIN, WEIGHT_MAX);
      if (!h.valid || !w.valid || h.num === null || w.num === null) return null;
      const hm = h.num / 100;
      const bmi = Math.round((w.num / (hm * hm)) * 10) / 10;
      return { bmi, note: formatBmiNote(bmi) };
    },
    [formatBmiNote]
  );

  const loadAllUserData = useCallback(async () => {
    const [me, dash, orders, ml] = await Promise.all([
      api.getMe(),
      api.getDashboard(),
      api.getOrders(),
      api.getMlRisks().catch(() => null),
    ]);
    setProfile(me);
    setDashboard(dash);
    setOrdersData(orders);
    setMlData(ml);
    if (me?.lang) {
      setLang(normalizeLang(me.lang));
    }
    const tok = getStoredToken();
    if (tok && me) {
      setSavedProfiles(upsertSavedProfile(me, tok));
    }
  }, [setLang]);

  const handleChangeLanguage = useCallback(
    async (nextLang) => {
      const normalized = normalizeLang(nextLang);
      hapticImpact("light");
      setLang(normalized);
      if (!getStoredToken()) {
        api.getAuthConfig(normalized).then(setAuthConfig).catch(() => {});
        return;
      }
      setBusy(true);
      setError("");
      try {
        await api.updateProfile({ lang: normalized, language: normalized });
        await loadAllUserData();
        setSummaryRefreshKey((k) => k + 1);
        showToast(
          t("common.langSwitched", { lang: getLangNativeName(normalized) })
        );
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    },
    [setLang, loadAllUserData, showToast, t]
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Автоматическое обновление карточек «Контекста дня» после 00:00 по локальному времени профиля
  useEffect(() => {
    if (!profile || !dashboard?.date) return undefined;
    const tz = profile.timezone || dashboard.timezone || "Asia/Almaty";

    const checkMidnightRollover = () => {
      const nowLocalDate = getLocalDateIsoForTz(tz);
      if (nowLocalDate && dashboard.date && nowLocalDate !== dashboard.date) {
        loadAllUserData().catch(() => {});
      }
    };

    const intervalId = window.setInterval(checkMidnightRollover, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        checkMidnightRollover();
      }
    };
    window.addEventListener("focus", checkMidnightRollover);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", checkMidnightRollover);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [profile, dashboard?.date, dashboard?.timezone, loadAllUserData]);

  useEffect(() => {
    if (!profile) return;
    setEditName(profile.first_name || "");
    setEditGender(profile.gender || "f");
    setEditAge(profile.age || 22);
    setEditHeight(
      profile.height_cm !== null && profile.height_cm !== undefined
        ? String(profile.height_cm)
        : ""
    );
    setEditWeight(
      profile.weight_kg !== null && profile.weight_kg !== undefined
        ? String(profile.weight_kg)
        : ""
    );
    setEditAllergies(profile.allergies || "");
  }, [profile]);

  function handleSelectTheme(nextTheme) {
    hapticImpact("light");
    setTheme(nextTheme === "dark" ? "dark" : "light");
  }

  function handleToggleTheme() {
    handleSelectTheme(theme === "dark" ? "light" : "dark");
  }

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      initTelegramWebApp(getInitialTheme());
      try {
        const [h, cfg] = await Promise.all([
          api.health().catch(() => null),
          api.getAuthConfig(lang).catch(() => null),
        ]);
        if (!cancelled) {
          if (h) setHealth(h);
          if (cfg) setAuthConfig(cfg);
        }
      } catch {
        // Игнорируем ошибку раннего старта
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

  async function handleRegisterProfile(e) {
    e?.preventDefault();
    const trimmed = regName.trim();
    if (!trimmed) {
      setError(t("auth.errEmptyName"));
      return;
    }
    const ageCheck = parseAgeValidation(regAge);
    if (!ageCheck.valid) {
      setError(ageRangeNotice);
      hapticNotify("warning");
      return;
    }
    const hCheck = parseOptionalMetric(regHeight, HEIGHT_MIN, HEIGHT_MAX);
    const wCheck = parseOptionalMetric(regWeight, WEIGHT_MIN, WEIGHT_MAX);
    if (!hCheck.valid || !wCheck.valid) {
      setError(
        t("auth.errMetrics", {
          hMin: HEIGHT_MIN,
          hMax: HEIGHT_MAX,
          wMin: WEIGHT_MIN,
          wMax: WEIGHT_MAX,
        })
      );
      hapticNotify("warning");
      return;
    }

    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.registerProfile({
        first_name: trimmed,
        gender: regGender,
        age: ageCheck.num,
        height_cm: hCheck.num,
        weight_kg: wCheck.num,
        daily_rhythm: regRhythm,
        lang,
      });
      setStoredToken(res.token);
      setSavedProfiles(upsertSavedProfile(res.user, res.token));
      await loadAllUserData();
      setRegName("");
      setRegHeight("");
      setRegWeight("");
      setShowNewProfileFormInTab(false);
      hapticNotify("success");
      showToast(t("auth.toastCreated", { name: res.user.first_name }));
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchSavedProfile(item) {
    if (!item?.token) return;
    hapticImpact("light");
    setBusy(true);
    setError("");
    const prevToken = getStoredToken();
    try {
      setStoredToken(item.token);
      await loadAllUserData();
      setConfirmDelete(false);
      setShowNewProfileFormInTab(false);
      hapticNotify("success");
      showToast(t("auth.toastSwitched", { name: item.first_name }));
    } catch {
      setSavedProfiles(removeSavedProfile(item.user_id));
      setStoredToken(prevToken);
      setError(t("auth.errSessionExpired"));
    } finally {
      setBusy(false);
    }
  }

  async function handleTelegramWidgetAuth(tgUser) {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.loginTelegramWidget({ ...tgUser, lang });
      setStoredToken(res.token);
      setSavedProfiles(upsertSavedProfile(res.user, res.token));
      await loadAllUserData();
      hapticNotify("success");
      showToast(t("auth.toastTgLogin", { name: res.user.first_name }));
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoLogin() {
    hapticImpact("medium");
    setBusy(true);
    setError("");
    try {
      const res = await api.loginDemo(lang);
      setStoredToken(res.token);
      setSavedProfiles(upsertSavedProfile(res.user, res.token));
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
      const res = await api.resetDemo(lang);
      setStoredToken(res.token);
      await loadAllUserData();
      hapticNotify("success");
      showToast(t("auth.toastDemoReset"));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMe() {
    if (!profile) return;
    hapticImpact("heavy");
    setBusy(true);
    setError("");
    const deletedId = profile.user_id;
    try {
      await api.deleteMe();
      const remaining = removeSavedProfile(deletedId);
      setSavedProfiles(remaining);
      setStoredToken("");
      setProfile(null);
      setDashboard(null);
      setOrdersData(null);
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
      showToast(t("auth.toastTzUpdated", { tz }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleProfileUpdate(patch, toastMsg) {
    hapticImpact("light");
    setBusy(true);
    setError("");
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

  async function handleProfileFormSubmit(e) {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) {
      setError(t("auth.errProfileEmptyName"));
      return;
    }
    const ageCheck = parseAgeValidation(editAge);
    if (!ageCheck.valid) {
      setError(ageRangeNotice);
      hapticNotify("warning");
      return;
    }
    const hCheck = parseOptionalMetric(editHeight, HEIGHT_MIN, HEIGHT_MAX);
    const wCheck = parseOptionalMetric(editWeight, WEIGHT_MIN, WEIGHT_MAX);
    if (!hCheck.valid || !wCheck.valid) {
      setError(
        t("auth.errMetrics", {
          hMin: HEIGHT_MIN,
          hMax: HEIGHT_MAX,
          wMin: WEIGHT_MIN,
          wMax: WEIGHT_MAX,
        })
      );
      hapticNotify("warning");
      return;
    }

    await handleProfileUpdate(
      {
        first_name: trimmed,
        gender: editGender,
        age: ageCheck.num,
        height_cm: hCheck.num,
        weight_kg: wCheck.num,
        allergies: editAllergies.trim(),
      },
      t("auth.toastProfileSaved")
    );
  }

  async function handleCheckinSave(fn, payload, sphereKey) {
    setBusy(true);
    setError("");
    try {
      const res = await fn(payload);
      setDashboard(res.dashboard);
      setSummaryRefreshKey((k) => k + 1);
      api.getMlRisks().then(setMlData).catch(() => {});
      api.getMe().then(setProfile).catch(() => {});

      const sphereLabel = t(`rings.${sphereKey}`);
      const unrec = Array.isArray(res.unrecognized_items)
        ? res.unrecognized_items
        : [];
      if (sphereKey === "nutrition") {
        setUnrecognizedNutritionItems(unrec);
        if (unrec.length > 0) {
          showToast(t("auth.toastNutritionUnrec"));
        } else {
          setActiveSphere(null);
          showToast(t("auth.toastSavedSphere", { sphere: sphereLabel }));
        }
      } else {
        setActiveSphere(null);
        showToast(t("auth.toastSavedSphere", { sphere: sphereLabel }));
      }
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

  function handleAskCoachFromFocus(promptText) {
    hapticImpact("light");
    setCoachInitialPrompt({ text: promptText, ts: Date.now() });
    setActiveTab("coach");
  }

  const isInsideTelegramMiniApp = Boolean(getTelegramInitData());
  const tgVersion = getTelegramWebApp()?.version || null;
  const rhythmOptions =
    dashboard?.rhythm_options ||
    authConfig?.rhythm_options ||
    buildDefaultRhythms(t);
  const tabs = TAB_IDS.map((id) => ({ id, label: t(`nav.${id}`) }));

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-app-bg px-6">
        <div className="text-center space-y-3 flex flex-col items-center">
          <MascotRabbit variant="full" size={64} />
          <p className="text-xs text-ink-muted">{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  if (!profile || !dashboard) {
    const regAgeState = parseAgeValidation(regAge);
    const regLiveBmi = computeLiveBmi(regHeight, regWeight);
    return (
      <div className="min-h-screen flex flex-col justify-between bg-app-bg px-4 sm:px-6 lg:px-8 py-6 max-w-md md:max-w-[1140px] mx-auto">
        <div className="space-y-6 mt-1 animate-fade-in">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <MedLabLogo size="md" />
            <div className="flex items-center gap-2">
              <LanguageSwitcher
                value={lang}
                onChange={handleChangeLanguage}
                disabled={busy}
              />
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label={t("common.toggleTheme")}
                className="btn-secondary rounded-xl px-3 py-2 text-xs text-ink-secondary inline-flex items-center gap-1.5"
              >
                <ThemeIcon theme={theme} />
                <span className="hidden sm:inline">
                  {theme === "dark"
                    ? t("common.themeLightFull")
                    : t("common.themeDarkFull")}
                </span>
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2.5">
              <InfoIcon
                size={15}
                className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300"
              />
              <span>{error}</span>
            </div>
          )}

          <div className="md:grid md:grid-cols-12 md:gap-6 md:items-start space-y-5 md:space-y-0 pt-2">
            <div className="md:col-span-5 space-y-4">
              <div className="relative pt-7">
                <div className="absolute right-5 -top-1 z-10">
                  <MascotRabbit variant="peek" size={58} />
                </div>

                <div className="surface-card p-5 sm:p-6 space-y-4">
                  <div className="space-y-2 pr-14">
                    <span className="static-pill px-2.5 py-0.5 text-[11px] font-medium border border-brand-border bg-brand-soft text-brand">
                      {t("auth.badge")}
                    </span>
                    <h1 className="text-xl font-bold tracking-tight text-ink leading-snug">
                      {t("auth.heroTitle")}
                    </h1>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {t("auth.heroSubtitle")}
                    </p>
                  </div>

                  {savedProfiles.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-app-line">
                      <div className="text-xs font-semibold text-ink-secondary">
                        {t("auth.savedProfiles")}
                      </div>
                      <div className="space-y-1.5">
                        {savedProfiles.map((sp) => (
                          <div
                            key={sp.user_id}
                            className="sub-panel px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-ink whitespace-normal break-words">
                                {sp.first_name}
                              </div>
                              <div className="text-[11px] text-ink-muted tabular-nums">
                                {sp.gender === "m"
                                  ? t("common.genderMShort")
                                  : t("common.genderFShort")}
                                , {t("common.yearsOld", { age: sp.age })}
                                {sp.is_demo ? ` · ${t("common.demo")}` : ""}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleSwitchSavedProfile(sp)}
                                className="btn-primary rounded-lg px-3 py-1.5 text-xs inline-flex items-center gap-1"
                              >
                                <span>{t("auth.signIn")}</span>
                                <ChevronRightIcon size={12} />
                              </button>
                              <button
                                type="button"
                                aria-label={t("auth.removeFromList")}
                                onClick={() =>
                                  setSavedProfiles(
                                    removeSavedProfile(sp.user_id)
                                  )
                                }
                                className="btn-secondary rounded-lg px-2 py-1.5 text-xs text-ink-muted"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-app-line flex items-center justify-between gap-3">
                    <span className="text-[11px] text-ink-muted leading-snug">
                      {t("auth.demoHint")}
                    </span>
                    <button
                      type="button"
                      onClick={handleDemoLogin}
                      disabled={busy}
                      className="btn-secondary shrink-0 rounded-xl px-3.5 py-2 text-xs inline-flex items-center gap-1 text-brand border-brand-border"
                    >
                      <span>{t("auth.demoMode")}</span>
                      <ArrowRightIcon size={12} />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="md:col-span-7">
              <div className="surface-card p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-sm font-semibold text-ink">
                    {t("auth.newProfile")}
                  </div>
                  <span className="static-pill px-2 py-0.5 text-[11px] border border-app-line text-ink-muted tabular-nums">
                    {t("auth.ageRangePill", { min: AGE_MIN, max: AGE_MAX })}
                  </span>
                </div>

                <form
                  noValidate
                  onSubmit={handleRegisterProfile}
                  className="space-y-3.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-6 space-y-1">
                      <label className="text-[11px] text-ink-muted block">
                        {t("auth.nameLabel")}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={64}
                        placeholder={t("auth.namePlaceholder")}
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className="input-field w-full px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-[11px] text-ink-muted block">
                        {t("auth.genderLabel")}
                      </label>
                      <select
                        value={regGender}
                        onChange={(e) => setRegGender(e.target.value)}
                        className="input-field w-full px-2.5 py-2 text-xs"
                      >
                        <option value="f">{t("common.genderF")}</option>
                        <option value="m">{t("common.genderM")}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-[11px] text-ink-muted block">
                        {t("auth.ageLabel")}
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        aria-valuemin={AGE_MIN}
                        aria-valuemax={AGE_MAX}
                        value={regAge}
                        onChange={(e) => {
                          setRegAge(e.target.value);
                          if (error === ageRangeNotice) setError("");
                        }}
                        aria-label={t("auth.ageAria")}
                        placeholder="18–50"
                        className={`input-field w-full px-2.5 py-2 text-xs text-center tabular-nums ${
                          regAgeState.showRangeNotice
                            ? "border-amber-500 focus:border-amber-500"
                            : ""
                        }`}
                      />
                    </div>
                  </div>

                  {regAgeState.showRangeNotice && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2 animate-fade-in">
                      <InfoIcon
                        size={15}
                        className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300"
                      />
                      <span>{ageRangeNotice}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] text-ink-muted block">
                        {t("auth.heightLabel")}
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        placeholder={t("auth.heightPlaceholder")}
                        value={regHeight}
                        onChange={(e) => setRegHeight(e.target.value)}
                        className="input-field w-full px-3 py-2 text-xs tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-ink-muted block">
                        {t("auth.weightLabel")}
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        placeholder={t("auth.weightPlaceholder")}
                        value={regWeight}
                        onChange={(e) => setRegWeight(e.target.value)}
                        className="input-field w-full px-3 py-2 text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  {regLiveBmi && (
                    <div className="sub-panel px-3 py-2 text-[11px] text-ink-secondary tabular-nums">
                      {t("common.bmiShort")}:{" "}
                      <strong className="font-semibold text-ink">
                        {formatDecimal(regLiveBmi.bmi)} {t("common.bmiUnit")}
                      </strong>{" "}
                      · {regLiveBmi.note}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRegRhythm((v) => !v)}
                      className="tactile-btn text-[11px] font-medium text-ink-muted hover:text-brand inline-flex items-center gap-1"
                    >
                      <span>
                        {showRegRhythm
                          ? t("auth.hideRhythm")
                          : t("auth.showRhythm")}
                      </span>
                      <ChevronRightIcon
                        size={11}
                        className={`transition-transform ${showRegRhythm ? "rotate-90" : ""}`}
                      />
                    </button>
                    {showRegRhythm && (
                      <div className="animate-fade-in">
                        <RhythmSelector
                          value={regRhythm}
                          options={rhythmOptions}
                          onChange={setRegRhythm}
                          disabled={busy}
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busy || regAgeState.showRangeNotice}
                    className="btn-primary w-full rounded-xl py-3 px-4 text-sm disabled:opacity-50"
                  >
                    {busy ? t("auth.creatingBtn") : t("auth.createBtn")}
                  </button>
                </form>

                {!isInsideTelegramMiniApp && (
                  <div className="pt-2 border-t border-app-line">
                    <TelegramLoginWidget
                      botUsername={authConfig?.bot_username || ""}
                      onAuth={handleTelegramWidgetAuth}
                      disabled={busy}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <footer className="pt-5 mt-6 border-t border-app-line space-y-2 text-[11px] text-ink-muted">
          <p className="text-center md:text-left leading-snug">
            {t("common.footerDisclaimer")}
          </p>
          <div className="flex items-center justify-between tabular-nums">
            <span>
              {t("auth.dbLabel")}{" "}
              <strong className="font-medium text-ink-secondary">
                {health?.database === "neon_postgresql"
                  ? "Neon PostgreSQL"
                  : "SQLite"}
              </strong>
            </span>
            <span>
              {tgVersion ? `Telegram v${tgVersion}` : t("auth.webPwa")}
            </span>
          </div>
        </footer>
      </div>
    );
  }

  const activeTabMeta = tabs.find((tb) => tb.id === activeTab) || tabs[0];
  const observationDays =
    dashboard?.observation_days ?? profile?.observation_days ?? 0;

  return (
    <div className="min-h-screen bg-app-bg">
      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-sm rounded-xl bg-app-card border border-brand-border text-ink px-4 py-2.5 text-xs font-medium shadow-md flex items-center justify-center gap-2 tabular-nums animate-fade-in">
          <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="max-w-[1200px] mx-auto px-3.5 sm:px-5 pt-3.5 pb-24 md:px-6 lg:px-8 md:py-6 md:flex md:items-start md:gap-6">
        {/* Боковая панель для ноутбука и ПК */}
        <aside className="hidden md:flex md:flex-col md:w-56 lg:w-60 shrink-0 md:sticky md:top-6 space-y-4">
          <div className="surface-card p-4 space-y-4">
            <MedLabLogo size="md" />

            <nav className="space-y-1">
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      hapticImpact("light");
                      setActiveTab(tab.id);
                    }}
                    className={`tactile-btn w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
                      active
                        ? "bg-brand-soft text-brand border-brand-border"
                        : "text-ink-secondary hover:text-ink hover:bg-app-subtle border-transparent"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <TabIcon id={tab.id} />
                      <span>{tab.label}</span>
                    </span>
                    <ChevronRightIcon
                      size={13}
                      className={active ? "text-brand" : "text-ink-muted/60"}
                    />
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-app-line space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">{t("sidebar.profile")}</span>
                <span className="font-semibold text-ink truncate max-w-[116px]">
                  {profile.first_name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">{t("sidebar.rhythm")}</span>
                <span className="font-medium text-brand">
                  {dashboard.daily_rhythm?.title || t("rhythm.standard.title")}
                </span>
              </div>
              {profile.bmi !== null && profile.bmi !== undefined && (
                <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="text-ink-muted">{t("common.bmiShort")}</span>
                  <span className="font-semibold text-ink">
                    {formatDecimal(profile.bmi)} {t("common.bmiUnit")}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">
                  {t("sidebar.observationDays")}
                </span>
                <span className="font-semibold text-ink">
                  {observationDays}
                </span>
              </div>
            </div>

            {/* Переключатель языка ҚАЗ · РУС · ENG на ПК */}
            <div className="pt-3 border-t border-app-line space-y-1.5">
              <div className="text-[11px] font-medium text-ink-muted">
                {t("common.language")}
              </div>
              <LanguageSwitcher
                value={lang}
                disabled={busy}
                fullWidth
                onChange={handleChangeLanguage}
              />
            </div>

            {/* Переключатель темы на ПК */}
            <div className="pt-3 border-t border-app-line space-y-1.5">
              <div className="text-[11px] font-medium text-ink-muted">
                {t("common.theme")}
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
                  {t("common.themeLight")}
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
                  {t("common.themeDark")}
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Основная рабочая область */}
        <main className="flex-1 min-w-0 max-w-md mx-auto md:max-w-none w-full space-y-3.5">
          {/* Мобильная шапка с логотипом, ҚАЗ·РУС·ENG и темой */}
          <header className="md:hidden flex items-center justify-between gap-2 px-0.5 pb-0.5">
            <MedLabLogo size="sm" />

            <div className="flex items-center gap-1.5">
              <LanguageSwitcher
                value={lang}
                compact
                disabled={busy}
                onChange={handleChangeLanguage}
              />
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label={t("common.toggleTheme")}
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
                aria-label={t("common.close")}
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

          {activeTab === "home" && (
            <div
              key="tab-home"
              className="md:grid md:grid-cols-12 md:gap-5 lg:gap-6 md:items-start space-y-3.5 md:space-y-0 animate-fade-in"
            >
              <div className="md:col-span-7 space-y-3.5">
                <DisciplineBanner
                  profile={profile}
                  dashboard={dashboard}
                  onOpenLabsPanel={handleOpenLabsPanel}
                  onOpenProfile={() => setActiveTab("profile")}
                  onAskCoach={handleAskCoachFromFocus}
                />

                <HealthRings
                  sphereFacts={dashboard.sphere_facts}
                  todayCheckin={dashboard.today_checkin}
                  nlpFlags={dashboard.nlp_flags}
                  filledCount={dashboard.filled_spheres_today}
                  allSpheresCompleted={dashboard.all_spheres_completed_today}
                  onSelectSphere={(s) => {
                    setActiveSphere(s);
                  }}
                />
              </div>

              <div className="md:col-span-5 space-y-3.5">
                <DoctorOrdersCard
                  ordersData={ordersData}
                  onRefresh={loadAllUserData}
                />

                <MlRisksCard
                  mlData={mlData}
                  profileGender={profile.gender}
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

          {activeTab === "labs" && (
            <div key="tab-labs" className="animate-fade-in">
              <LabsTab
                profile={profile}
                mlData={mlData}
                onRefreshMl={() =>
                  api
                    .getMlRisks()
                    .then(setMlData)
                    .catch(() => {})
                }
                onChangeLanguage={handleChangeLanguage}
                targetPanelRequest={labsTargetPanel}
                onClearTargetPanel={() => setLabsTargetPanel(null)}
                onProfileUpdated={loadAllUserData}
                onLabsSaved={() => {
                  loadAllUserData();
                  setSummaryRefreshKey((k) => k + 1);
                }}
                showToast={showToast}
              />
            </div>
          )}

          {activeTab === "summary" && (
            <div key="tab-summary">
              <SummaryTab
                refreshKey={summaryRefreshKey}
                showToast={showToast}
              />
            </div>
          )}

          {activeTab === "coach" && (
            <div key="tab-coach">
              <CoachTab
                initialPrompt={coachInitialPrompt}
                onInitialPromptConsumed={() => setCoachInitialPrompt(null)}
              />
            </div>
          )}

          {activeTab === "profile" && (
            <ProfileTab
              profile={profile}
              dashboard={dashboard}
              health={health}
              authConfig={authConfig}
              theme={theme}
              busy={busy}
              isInsideTelegramMiniApp={isInsideTelegramMiniApp}
              observationDays={observationDays}
              rhythmOptions={rhythmOptions}
              RhythmSelector={RhythmSelector}
              formatStepsTarget={formatStepsTarget}
              TIMEZONE_OPTIONS={TIMEZONE_OPTIONS}
              AGE_MIN={AGE_MIN}
              AGE_MAX={AGE_MAX}
              AGE_RANGE_NOTICE={ageRangeNotice}
              HEIGHT_MIN={HEIGHT_MIN}
              HEIGHT_MAX={HEIGHT_MAX}
              WEIGHT_MIN={WEIGHT_MIN}
              WEIGHT_MAX={WEIGHT_MAX}
              parseAgeValidation={parseAgeValidation}
              computeLiveBmi={computeLiveBmi}
              editName={editName}
              setEditName={setEditName}
              editGender={editGender}
              setEditGender={setEditGender}
              editAge={editAge}
              setEditAge={setEditAge}
              editHeight={editHeight}
              setEditHeight={setEditHeight}
              editWeight={editWeight}
              setEditWeight={setEditWeight}
              editAllergies={editAllergies}
              setEditAllergies={setEditAllergies}
              regName={regName}
              setRegName={setRegName}
              regGender={regGender}
              setRegGender={setRegGender}
              regAge={regAge}
              setRegAge={setRegAge}
              showNewProfileFormInTab={showNewProfileFormInTab}
              setShowNewProfileFormInTab={setShowNewProfileFormInTab}
              savedProfiles={savedProfiles}
              confirmDelete={confirmDelete}
              setConfirmDelete={setConfirmDelete}
              error={error}
              setError={setError}
              onProfileFormSubmit={handleProfileFormSubmit}
              onProfileUpdate={handleProfileUpdate}
              onChangeLanguage={handleChangeLanguage}
              onSelectTheme={handleSelectTheme}
              onTimezoneChange={handleTimezoneChange}
              onRegisterProfile={handleRegisterProfile}
              onSwitchSavedProfile={handleSwitchSavedProfile}
              onTelegramWidgetAuth={handleTelegramWidgetAuth}
              onDemoReset={handleDemoReset}
              onDemoLogin={handleDemoLogin}
              onLogout={handleLogout}
              onDeleteMe={handleDeleteMe}
              showToast={showToast}
            />
          )}

          {activeTab !== "coach" && (
            <footer className="pt-4 mt-2 border-t border-app-line text-[11px] text-ink-muted text-center md:text-left leading-snug">
              {t("common.footerDisclaimer")}
            </footer>
          )}
        </main>
      </div>

      <CheckinModals
        sphere={activeSphere}
        todayCheckin={dashboard.today_checkin}
        recentNutritionEntries={dashboard.recent_nutrition_entries}
        unrecognizedNutritionItems={unrecognizedNutritionItems}
        busy={busy}
        onClose={() => {
          setActiveSphere(null);
          setUnrecognizedNutritionItems([]);
        }}
        onSaveSleep={(p) => handleCheckinSave(api.checkinSleep, p, "sleep")}
        onSaveStress={(p) => handleCheckinSave(api.checkinStress, p, "stress")}
        onSaveNutrition={(p) =>
          handleCheckinSave(api.checkinNutrition, p, "nutrition")
        }
        onSaveActivity={(p) =>
          handleCheckinSave(api.checkinActivity, p, "activity")
        }
      />

      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-app-card border-t border-app-line px-1.5 pt-1.5 safe-bottom-nav">
        <div className="max-w-md mx-auto grid grid-cols-5 gap-0.5 h-[54px]">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  setActiveTab(tab.id);
                }}
                className={`tactile-btn flex flex-col items-center justify-center rounded-xl py-1 px-0.5 border ${
                  active
                    ? "bg-brand-soft text-brand border-brand-border"
                    : "text-ink-muted hover:text-ink border-transparent"
                }`}
              >
                <TabIcon id={tab.id} />
                <span className="text-[10px] font-medium mt-0.5 leading-none truncate max-w-full">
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
