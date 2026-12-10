import React, { useEffect, useState } from "react";
import { LanguageSwitcher, useLang } from "../i18n.js";
import { api } from "../lib/api.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import { CheckIcon, InfoIcon, SendIcon } from "./Icons.jsx";
import TelegramLoginWidget from "./TelegramLoginWidget.jsx";

const DEFAULT_CONNECT_URL = "https://t.me/MedLab_Health_OS_Dev_bot?start=notify";

function ToggleSwitch({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
        checked ? "bg-brand border-brand" : "bg-app-card border-app-strong"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export default function ProfileTab({
  profile,
  dashboard,
  health,
  authConfig,
  theme,
  busy,
  isInsideTelegramMiniApp,
  observationDays,
  rhythmOptions,
  RhythmSelector,
  formatStepsTarget,
  TIMEZONE_OPTIONS,
  AGE_MIN,
  AGE_MAX,
  AGE_RANGE_NOTICE,
  HEIGHT_MIN,
  HEIGHT_MAX,
  WEIGHT_MIN,
  WEIGHT_MAX,
  parseAgeValidation,
  computeLiveBmi,
  editName,
  setEditName,
  editGender,
  setEditGender,
  editAge,
  setEditAge,
  editHeight,
  setEditHeight,
  editWeight,
  setEditWeight,
  editAllergies,
  setEditAllergies,
  regName,
  setRegName,
  regGender,
  setRegGender,
  regAge,
  setRegAge,
  showNewProfileFormInTab,
  setShowNewProfileFormInTab,
  savedProfiles,
  confirmDelete,
  setConfirmDelete,
  error,
  setError,
  onProfileFormSubmit,
  onProfileUpdate,
  onChangeLanguage,
  onSelectTheme,
  onTimezoneChange,
  onRegisterProfile,
  onSwitchSavedProfile,
  onTelegramWidgetAuth,
  onDemoReset,
  onDemoLogin,
  onLogout,
  onDeleteMe,
  showToast,
}) {
  const { lang, t, formatDecimal } = useLang();
  const [notifSettings, setNotifSettings] = useState({
    notify_orders: profile?.notify_orders ?? true,
    notify_retest: profile?.notify_retest ?? true,
    notify_evening_checkin: profile?.notify_evening_checkin ?? false,
    evening_checkin_time: profile?.evening_checkin_time || "20:30",
    telegram_linked: Boolean(profile?.telegram_id),
    bot_username: "MedLab_Health_OS_Dev_bot",
    connect_url: DEFAULT_CONNECT_URL,
  });
  const [notifBusy, setNotifBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null); // { ok: bool, text: string }

  useEffect(() => {
    let cancelled = false;
    api
      .getNotificationSettings()
      .then((data) => {
        if (!cancelled && data) {
          setNotifSettings(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profile?.user_id, profile?.telegram_id]);

  async function handleNotifPatch(patch, toastText) {
    hapticImpact("light");
    setNotifBusy(true);
    setTestFeedback(null);
    const prev = notifSettings;
    setNotifSettings((cur) => ({ ...cur, ...patch }));
    try {
      const updated = await api.updateNotificationSettings(patch);
      setNotifSettings(updated);
      if (toastText) showToast?.(toastText);
    } catch (err) {
      setNotifSettings(prev);
      setError?.(err.message);
      hapticNotify("error");
    } finally {
      setNotifBusy(false);
    }
  }

  async function handleSendTestNotification() {
    hapticImpact("medium");
    setTestBusy(true);
    setTestFeedback(null);
    try {
      const res = await api.sendTestNotification();
      hapticNotify("success");
      setTestFeedback({
        ok: true,
        text: res.message || t("notif.testOkFallback"),
      });
    } catch (err) {
      hapticNotify("warning");
      setTestFeedback({
        ok: false,
        text: err.message || t("notif.testErrFallback"),
      });
    } finally {
      setTestBusy(false);
    }
  }

  const editAgeState = parseAgeValidation(editAge);
  const tabRegAgeState = parseAgeValidation(regAge);
  const liveBmiInfo = computeLiveBmi(editHeight, editWeight);
  const displayBmi = liveBmiInfo?.bmi ?? profile.bmi ?? null;
  const displayBmiNote = liveBmiInfo?.note || profile.bmi_note || "";
  const connectUrl = notifSettings.connect_url || DEFAULT_CONNECT_URL;

  return (
    <section
      key="tab-profile"
      className="md:grid md:grid-cols-2 md:gap-5 lg:gap-6 md:items-start space-y-3.5 md:space-y-0 animate-fade-in"
    >
      {/* Колонка 1: Личные данные, Рост / Вес / ИМТ и Ритм дня */}
      <div className="surface-card p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-ink whitespace-normal break-words">
              {profile.first_name}
            </h2>
            <p className="text-xs text-ink-muted tabular-nums mt-0.5">
              ID {profile.user_id} ·{" "}
              {profile.gender === "f" ? t("common.genderF") : t("common.genderM")},{" "}
              {t("common.yearsOld", { age: profile.age })}
            </p>
          </div>
          <span
            className={`static-pill px-2.5 py-1 text-[11px] font-medium border ${
              profile.is_demo
                ? "bg-app-subtle border-app-line text-ink-secondary"
                : profile.auth_source === "telegram"
                ? "bg-brand-soft border-brand-border text-brand"
                : "bg-app-subtle border-brand-border text-brand"
            }`}
          >
            {profile.is_demo
              ? t("common.demoProfile")
              : profile.auth_source === "telegram"
              ? "Telegram"
              : t("common.personalProfile")}
          </span>
        </div>

        <form
          noValidate
          onSubmit={onProfileFormSubmit}
          className="space-y-3 pt-3 border-t border-app-line"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              {t("profile.personalTitle")}
            </span>
            <span className="static-pill px-2 py-0.5 text-[10px] border border-app-line text-ink-muted tabular-nums">
              {t("profile.normsBadge", { min: AGE_MIN, max: AGE_MAX })}
            </span>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-ink-muted block">
              {t("profile.nameLabel")}
            </label>
            <input
              type="text"
              required
              maxLength={64}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="input-field w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                {t("profile.genderLabel")}
              </label>
              <select
                value={editGender}
                onChange={(e) => setEditGender(e.target.value)}
                className="input-field w-full px-2.5 py-2 text-xs"
              >
                <option value="f">{t("common.genderF")}</option>
                <option value="m">{t("common.genderM")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                {t("profile.ageLabel")}
              </label>
              <input
                type="number"
                inputMode="numeric"
                aria-valuemin={AGE_MIN}
                aria-valuemax={AGE_MAX}
                value={editAge}
                onChange={(e) => {
                  setEditAge(e.target.value);
                  if (error === AGE_RANGE_NOTICE) setError("");
                }}
                className={`input-field w-full px-2.5 py-2 text-xs tabular-nums ${
                  editAgeState.showRangeNotice
                    ? "border-amber-500 focus:border-amber-500"
                    : ""
                }`}
              />
            </div>
          </div>

          {editAgeState.showRangeNotice && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2 animate-fade-in">
              <InfoIcon
                size={15}
                className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300"
              />
              <span>{AGE_RANGE_NOTICE}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                {t("profile.heightLabel")}
              </label>
              <input
                type="number"
                inputMode="decimal"
                min={HEIGHT_MIN}
                max={HEIGHT_MAX}
                step="0.5"
                placeholder="120–230"
                value={editHeight}
                onChange={(e) => setEditHeight(e.target.value)}
                className="input-field w-full px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                {t("profile.weightLabel")}
              </label>
              <input
                type="number"
                inputMode="decimal"
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                step="0.1"
                placeholder="30–250"
                value={editWeight}
                onChange={(e) => setEditWeight(e.target.value)}
                className="input-field w-full px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="sub-panel px-3 py-2.5 flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
              <span className="text-ink-muted">{t("profile.bmiTitle")}</span>
              <span className="font-semibold text-ink">
                {displayBmi !== null
                  ? `${formatDecimal(displayBmi)} ${t("common.bmiUnit")}`
                  : "—"}
              </span>
            </div>
            <div className="text-[11px] text-ink-muted leading-snug">
              {displayBmi !== null
                ? displayBmiNote
                : t("profile.bmiEmptyHint")}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-ink-muted block">
              {t("profile.allergiesLabel")}
            </label>
            <input
              type="text"
              maxLength={255}
              placeholder={t("profile.allergiesPlaceholder")}
              value={editAllergies}
              onChange={(e) => setEditAllergies(e.target.value)}
              className="input-field w-full px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={busy || editAgeState.showRangeNotice}
            className="btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <CheckIcon size={13} />
            <span>{t("profile.saveBtn")}</span>
          </button>
        </form>

        {/* Настройка «Ритм дня» */}
        <div className="space-y-2 pt-3 border-t border-app-line">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-ink">
              {t("profile.rhythmTitle")}
            </span>
            <span className="text-[11px] text-ink-muted">
              {t("profile.rhythmHint")}
            </span>
          </div>
          <RhythmSelector
            value={profile.daily_rhythm || "standard"}
            options={rhythmOptions}
            disabled={busy}
            onChange={(nextRhythm) =>
              onProfileUpdate(
                { daily_rhythm: nextRhythm },
                t("auth.toastRhythmUpdated")
              )
            }
          />
          {dashboard.daily_rhythm?.subtitle && (
            <p className="text-[11px] text-ink-muted leading-snug">
              {t("profile.rhythmTarget", {
                subtitle: dashboard.daily_rhythm.subtitle,
                min: dashboard.daily_rhythm.activity_target_minutes,
                steps: formatStepsTarget(dashboard.daily_rhythm),
              })}
            </p>
          )}
        </div>

        {/* Тема, язык (ҚАЗ · РУС · ENG) и часовой пояс */}
        <div className="pt-3 border-t border-app-line space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs text-ink-muted block">
              {t("profile.themeLabel")}
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-app-subtle border border-app-line p-1">
              <button
                type="button"
                onClick={() => onSelectTheme("light")}
                className={`tactile-btn rounded-lg py-2 text-xs font-semibold ${
                  theme === "light"
                    ? "bg-app-card text-brand shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {t("common.themeLight")}
              </button>
              <button
                type="button"
                onClick={() => onSelectTheme("dark")}
                className={`tactile-btn rounded-lg py-2 text-xs font-semibold ${
                  theme === "dark"
                    ? "bg-app-card text-brand shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {t("common.themeDark")}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-ink-muted block">
              {t("profile.langLabel")}
            </label>
            <LanguageSwitcher
              value={lang}
              disabled={busy}
              fullWidth
              onChange={(nextLang) => onChangeLanguage?.(nextLang)}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-ink-muted block">
              {t("profile.tzLabel")}
            </label>
            <select
              value={profile.timezone}
              disabled={busy}
              onChange={(e) => onTimezoneChange(e.target.value)}
              className="input-field w-full px-2.5 py-2 text-xs"
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Колонка 2: Уведомления в Telegram, Переключение профилей и Управление данными */}
      <div className="space-y-3.5">
        <div className="surface-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-ink">
                {t("notif.title")}
              </h3>
              <p className="text-[11px] text-ink-muted leading-snug">
                {t("notif.subtitle", {
                  bot: notifSettings.bot_username || "MedLab_Health_OS_Dev_bot",
                })}
              </p>
            </div>
            <span
              className={`static-pill px-2.5 py-0.5 text-[10px] font-medium border ${
                notifSettings.telegram_linked
                  ? "bg-brand-soft border-brand-border text-brand"
                  : "bg-app-subtle border-app-line text-ink-muted"
              }`}
            >
              {notifSettings.telegram_linked
                ? t("notif.linked")
                : t("notif.notLinked")}
            </span>
          </div>

          <div className="space-y-2.5 pt-1 border-t border-app-line">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  {t("notif.ordersTitle")}
                </div>
                <div className="text-[11px] text-ink-muted leading-snug">
                  {t("notif.ordersSub")}
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(notifSettings.notify_orders)}
                disabled={notifBusy}
                label={t("notif.ordersAria")}
                onChange={(val) =>
                  handleNotifPatch(
                    { notify_orders: val },
                    val ? t("notif.ordersOn") : t("notif.ordersOff")
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  {t("notif.retestTitle")}
                </div>
                <div className="text-[11px] text-ink-muted leading-snug">
                  {t("notif.retestSub")}
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(notifSettings.notify_retest)}
                disabled={notifBusy}
                label={t("notif.retestAria")}
                onChange={(val) =>
                  handleNotifPatch(
                    { notify_retest: val },
                    val ? t("notif.retestOn") : t("notif.retestOff")
                  )
                }
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink">
                    {t("notif.eveningTitle")}
                  </div>
                  <div className="text-[11px] text-ink-muted leading-snug">
                    {t("notif.eveningSub")}
                  </div>
                </div>
                <ToggleSwitch
                  checked={Boolean(notifSettings.notify_evening_checkin)}
                  disabled={notifBusy}
                  label={t("notif.eveningAria")}
                  onChange={(val) =>
                    handleNotifPatch(
                      { notify_evening_checkin: val },
                      val ? t("notif.eveningOn") : t("notif.eveningOff")
                    )
                  }
                />
              </div>

              {notifSettings.notify_evening_checkin && (
                <label className="sub-panel px-3 py-2 flex items-center justify-between gap-2 text-xs text-ink-secondary">
                  <span>{t("notif.eveningTimeLabel")}</span>
                  <input
                    type="time"
                    disabled={notifBusy}
                    value={notifSettings.evening_checkin_time || "20:30"}
                    onChange={(e) =>
                      handleNotifPatch(
                        { evening_checkin_time: e.target.value },
                        t("notif.eveningTimeToast", { time: e.target.value })
                      )
                    }
                    className="rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1 text-xs text-ink tabular-nums"
                  />
                </label>
              )}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-app-line">
            <a
              href={connectUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary w-full rounded-xl py-2.5 px-3 text-xs inline-flex items-center justify-center gap-1.5"
            >
              <SendIcon size={13} />
              <span>{t("notif.connectBtn")}</span>
            </a>

            <button
              type="button"
              disabled={testBusy}
              onClick={handleSendTestNotification}
              className="btn-secondary w-full rounded-xl py-2 px-3 text-xs disabled:opacity-50"
            >
              {testBusy ? t("notif.testSending") : t("notif.testBtn")}
            </button>

            <p className="text-[10px] text-ink-muted leading-snug">
              {t("notif.helperNote")}
            </p>

            {testFeedback && (
              <div
                className={`rounded-xl px-3 py-2 text-xs leading-snug animate-fade-in ${
                  testFeedback.ok
                    ? "bg-brand-soft border border-brand-border text-brand"
                    : "bg-amber-500/10 border border-amber-500/35 text-amber-900 dark:text-amber-200"
                }`}
              >
                {testFeedback.text}
              </div>
            )}
          </div>
        </div>

        {!isInsideTelegramMiniApp && (
          <div className="surface-card p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-ink">
                {t("profile.accountsTitle")}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewProfileFormInTab((prev) => !prev)}
                className="btn-secondary rounded-lg px-2.5 py-1 text-xs text-brand"
              >
                {showNewProfileFormInTab
                  ? t("common.close")
                  : t("profile.newProfileBtn")}
              </button>
            </div>

            {showNewProfileFormInTab && (
              <form
                noValidate
                onSubmit={onRegisterProfile}
                className="sub-panel p-3 space-y-2.5 animate-fade-in"
              >
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    required
                    maxLength={64}
                    placeholder={t("profile.newProfilePlaceholder")}
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className="input-field col-span-12 sm:col-span-6 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={regGender}
                    onChange={(e) => setRegGender(e.target.value)}
                    className="input-field col-span-6 sm:col-span-3 px-2 py-1.5 text-xs"
                  >
                    <option value="f">{t("common.genderFShort")}</option>
                    <option value="m">{t("common.genderMShort")}</option>
                  </select>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-valuemin={AGE_MIN}
                    aria-valuemax={AGE_MAX}
                    placeholder="18–50"
                    value={regAge}
                    onChange={(e) => {
                      setRegAge(e.target.value);
                      if (error === AGE_RANGE_NOTICE) setError("");
                    }}
                    className={`input-field col-span-6 sm:col-span-3 px-2 py-1.5 text-xs text-center tabular-nums ${
                      tabRegAgeState.showRangeNotice
                        ? "border-amber-500 focus:border-amber-500"
                        : ""
                    }`}
                  />
                </div>
                {tabRegAgeState.showRangeNotice && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                    {AGE_RANGE_NOTICE}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy || tabRegAgeState.showRangeNotice}
                  className="btn-primary w-full rounded-xl py-2 text-xs disabled:opacity-50"
                >
                  {t("profile.createAndSwitch")}
                </button>
              </form>
            )}

            {savedProfiles.length > 1 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-ink-muted">
                  {t("profile.quickSwitch")}
                </div>
                {savedProfiles.map((sp) => {
                  const isCurrent =
                    Number(sp.user_id) === Number(profile.user_id);
                  return (
                    <div
                      key={sp.user_id}
                      className="sub-panel px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink whitespace-normal break-words">
                          {sp.first_name}
                        </div>
                        <div className="text-[10px] text-ink-muted tabular-nums">
                          ID {sp.user_id}
                          {sp.is_demo ? ` · ${t("common.demo")}` : ""}
                        </div>
                      </div>
                      {isCurrent ? (
                        <span className="text-[11px] font-semibold text-brand">
                          {t("profile.activeBadge")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSwitchSavedProfile(sp)}
                          className="btn-secondary rounded-lg px-2.5 py-1 text-xs"
                        >
                          {t("profile.selectBtn")}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {profile.auth_source !== "telegram" && (
              <TelegramLoginWidget
                botUsername={authConfig?.bot_username || ""}
                onAuth={onTelegramWidgetAuth}
                disabled={busy}
              />
            )}
          </div>
        )}

        <div className="surface-card p-4 sm:p-5 space-y-2.5">
          <h3 className="text-xs font-semibold text-ink-muted">
            {t("profile.dataTitle")}
          </h3>

          <div className="grid grid-cols-3 gap-2 text-xs pb-1 tabular-nums">
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">
                {t("profile.obsLabel")}
              </div>
              <div className="text-ink font-semibold mt-0.5">
                {observationDays} {t("common.daysShort")}
              </div>
            </div>
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">
                {t("profile.dbLabel")}
              </div>
              <div className="text-ink font-medium mt-0.5">
                {health?.database === "neon_postgresql" ? "Neon PG" : "SQLite"}
              </div>
            </div>
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">
                {t("profile.mlLabel")}
              </div>
              <div className="text-brand font-medium mt-0.5">
                {health?.ml_models_loaded ? "NHANES" : t("profile.mlLoading")}
              </div>
            </div>
          </div>

          {profile.is_demo && (
            <button
              type="button"
              disabled={busy}
              onClick={onDemoReset}
              className="btn-secondary w-full rounded-xl py-2.5 text-xs"
            >
              {t("profile.resetDemo")}
            </button>
          )}

          {!profile.is_demo && !isInsideTelegramMiniApp && (
            <button
              type="button"
              disabled={busy}
              onClick={onDemoLogin}
              className="btn-secondary w-full rounded-xl py-2.5 text-xs"
            >
              {t("profile.openDemo")}
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="btn-secondary w-full rounded-xl py-2.5 text-xs text-ink-secondary"
          >
            {t("profile.logout")}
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
              {t("profile.deleteBtn")}
            </button>
          ) : (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2.5 animate-fade-in">
              <p className="text-xs text-rose-800 dark:text-rose-200 leading-snug">
                {t("profile.deleteConfirmText")}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onDeleteMe}
                  className="tactile-btn flex-1 rounded-lg bg-rose-600 hover:bg-rose-700 py-2 text-xs font-semibold text-white"
                >
                  {t("common.delete")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="btn-secondary flex-1 rounded-lg py-2 text-xs"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
