import React, { useEffect, useState } from "react";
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
        text: res.message || "Тестовое уведомление отправлено в Telegram.",
      });
    } catch (err) {
      hapticNotify("warning");
      setTestFeedback({
        ok: false,
        text:
          err.message ||
          "Не удалось отправить уведомление. Подключите бота и нажмите /start.",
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
              {profile.gender === "f" ? "Женский" : "Мужской"}, {profile.age}{" "}
              лет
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
              ? "Демо-профиль"
              : profile.auth_source === "telegram"
              ? "Telegram"
              : "Личный профиль"}
          </span>
        </div>

        <form
          noValidate
          onSubmit={onProfileFormSubmit}
          className="space-y-3 pt-3 border-t border-app-line"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              Личные данные и антропометрия
            </span>
            <span className="static-pill px-2 py-0.5 text-[10px] border border-app-line text-ink-muted tabular-nums">
              Нормы {AGE_MIN}–{AGE_MAX} лет
            </span>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-ink-muted block">Имя:</label>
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
                Пол (для референсов и NHANES):
              </label>
              <select
                value={editGender}
                onChange={(e) => setEditGender(e.target.value)}
                className="input-field w-full px-2.5 py-2 text-xs"
              >
                <option value="f">Женский</option>
                <option value="m">Мужской</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                Возраст (18–50 лет):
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

          {/* Необязательные поля Рост (см) и Вес (кг) + нейтральный автоматический расчёт ИМТ */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                Рост, см (необязательно):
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
                Вес, кг (необязательно):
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
              <span className="text-ink-muted">
                Индекс массы тела (вес / рост²)
              </span>
              <span className="font-semibold text-ink">
                {displayBmi !== null
                  ? `${String(displayBmi).replace(".", ",")} кг/м²`
                  : "—"}
              </span>
            </div>
            <div className="text-[11px] text-ink-muted leading-snug">
              {displayBmi !== null
                ? displayBmiNote
                : "Укажите рост и вес для расчёта ИМТ и учёта в сводке анализов и ИИ-Ассистенте."}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-ink-muted block">
              Аллергии или пищевые ограничения:
            </label>
            <input
              type="text"
              maxLength={255}
              placeholder="Например: лактоза, арахис (или оставьте пустым)"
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
            <span>Сохранить профиль</span>
          </button>
        </form>

        {/* Настройка «Ритм дня» */}
        <div className="space-y-2 pt-3 border-t border-app-line">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">Ритм дня</span>
            <span className="text-[11px] text-ink-muted">
              Учитывается в «Фокусе дня» и Ассистенте
            </span>
          </div>
          <RhythmSelector
            value={profile.daily_rhythm || "standard"}
            options={rhythmOptions}
            disabled={busy}
            onChange={(nextRhythm) =>
              onProfileUpdate(
                { daily_rhythm: nextRhythm },
                "Ритм дня обновлён"
              )
            }
          />
          {dashboard.daily_rhythm?.subtitle && (
            <p className="text-[11px] text-ink-muted leading-snug">
              {dashboard.daily_rhythm.subtitle}. Ориентир движения:{" "}
              {dashboard.daily_rhythm.activity_target_minutes} мин или{" "}
              {formatStepsTarget(dashboard.daily_rhythm)} шагов.
            </p>
          )}
        </div>

        {/* Тема, язык анализов и часовой пояс */}
        <div className="pt-3 border-t border-app-line space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs text-ink-muted block">
              Тема оформления:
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
                Светлая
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
                Тёмная
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs text-ink-muted block">
                Язык анализов и уведомлений:
              </label>
              <select
                value={profile.lang || "ru"}
                disabled={busy}
                onChange={(e) =>
                  onProfileUpdate(
                    { lang: e.target.value },
                    `Язык: ${e.target.value === "kk" ? "Қазақша" : "Русский"}`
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
                Часовой пояс:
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
      </div>

      {/* Колонка 2: Уведомления в Telegram, Переключение профилей и Управление данными */}
      <div className="space-y-3.5">
        {/* Блок «Уведомления в Telegram» */}
        <div className="surface-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-ink">
                Уведомления в Telegram
              </h3>
              <p className="text-[11px] text-ink-muted leading-snug">
                Приходят через @{notifSettings.bot_username || "MedLab_Health_OS_Dev_bot"} по локальному времени профиля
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
                ? "Telegram привязан"
                : "Не привязан"}
            </span>
          </div>

          <div className="space-y-2.5 pt-1 border-t border-app-line">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  Назначения врача
                </div>
                <div className="text-[11px] text-ink-muted leading-snug">
                  Личные напоминания по заданному расписанию
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(notifSettings.notify_orders)}
                disabled={notifBusy}
                label="Уведомления о назначениях врача"
                onChange={(val) =>
                  handleNotifPatch(
                    { notify_orders: val },
                    val
                      ? "Напоминания о назначениях включены"
                      : "Напоминания о назначениях выключены"
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  Пересдача анализов
                </div>
                <div className="text-[11px] text-ink-muted leading-snug">
                  Автоматически за 3 дня и в день контрольной даты
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(notifSettings.notify_retest)}
                disabled={notifBusy}
                label="Уведомления о пересдаче анализов"
                onChange={(val) =>
                  handleNotifPatch(
                    { notify_retest: val },
                    val
                      ? "Напоминания о пересдаче включены"
                      : "Напоминания о пересдаче выключены"
                  )
                }
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink">
                    Вечерний «Контекст дня»
                  </div>
                  <div className="text-[11px] text-ink-muted leading-snug">
                    Мягкое напоминание, если сегодня чек-ин ещё пустой
                  </div>
                </div>
                <ToggleSwitch
                  checked={Boolean(notifSettings.notify_evening_checkin)}
                  disabled={notifBusy}
                  label="Вечернее напоминание о Контексте дня"
                  onChange={(val) =>
                    handleNotifPatch(
                      { notify_evening_checkin: val },
                      val
                        ? "Вечернее напоминание включено"
                        : "Вечернее напоминание выключено"
                    )
                  }
                />
              </div>

              {notifSettings.notify_evening_checkin && (
                <label className="sub-panel px-3 py-2 flex items-center justify-between gap-2 text-xs text-ink-secondary">
                  <span>Время вечернего напоминания:</span>
                  <input
                    type="time"
                    disabled={notifBusy}
                    value={notifSettings.evening_checkin_time || "20:30"}
                    onChange={(e) =>
                      handleNotifPatch(
                        { evening_checkin_time: e.target.value },
                        `Время напоминания: ${e.target.value}`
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
              <span>Подключить уведомления в Telegram</span>
            </a>

            <button
              type="button"
              disabled={testBusy}
              onClick={handleSendTestNotification}
              className="btn-secondary w-full rounded-xl py-2 px-3 text-xs disabled:opacity-50"
            >
              {testBusy
                ? "Отправка проверки…"
                : "Отправить тестовое уведомление"}
            </button>

            <p className="text-[10px] text-ink-muted leading-snug">
              Чтобы бот мог писать вам, откройте его по кнопке выше и нажмите
              «Запустить» (/start).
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
                Профили и вход через Telegram
              </h3>
              <button
                type="button"
                onClick={() => setShowNewProfileFormInTab((prev) => !prev)}
                className="btn-secondary rounded-lg px-2.5 py-1 text-xs text-brand"
              >
                {showNewProfileFormInTab ? "Закрыть" : "Новый профиль"}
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
                    placeholder="Имя профиля"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className="input-field col-span-12 sm:col-span-6 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={regGender}
                    onChange={(e) => setRegGender(e.target.value)}
                    className="input-field col-span-6 sm:col-span-3 px-2 py-1.5 text-xs"
                  >
                    <option value="f">Жен.</option>
                    <option value="m">Муж.</option>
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
                  Создать и переключиться
                </button>
              </form>
            )}

            {savedProfiles.length > 1 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-ink-muted">
                  Быстрое переключение:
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
                          {sp.is_demo ? " · Демо" : ""}
                        </div>
                      </div>
                      {isCurrent ? (
                        <span className="text-[11px] font-semibold text-brand">
                          Активен
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSwitchSavedProfile(sp)}
                          className="btn-secondary rounded-lg px-2.5 py-1 text-xs"
                        >
                          Выбрать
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
            Сводка наблюдений и управление данными
          </h3>

          <div className="grid grid-cols-3 gap-2 text-xs pb-1 tabular-nums">
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">Наблюдения</div>
              <div className="text-ink font-semibold mt-0.5">
                {observationDays} дн.
              </div>
            </div>
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">База данных</div>
              <div className="text-ink font-medium mt-0.5">
                {health?.database === "neon_postgresql" ? "Neon PG" : "SQLite"}
              </div>
            </div>
            <div className="sub-panel p-2.5">
              <div className="text-[11px] text-ink-muted">Модель рисков</div>
              <div className="text-brand font-medium mt-0.5">
                {health?.ml_models_loaded ? "NHANES" : "Загрузка…"}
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
              Сбросить демо
            </button>
          )}

          {!profile.is_demo && !isInsideTelegramMiniApp && (
            <button
              type="button"
              disabled={busy}
              onClick={onDemoLogin}
              className="btn-secondary w-full rounded-xl py-2.5 text-xs"
            >
              Открыть демо-профиль
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="btn-secondary w-full rounded-xl py-2.5 text-xs text-ink-secondary"
          >
            Сменить профиль / Выйти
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
              Удалить данные профиля
            </button>
          ) : (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2.5 animate-fade-in">
              <p className="text-xs text-rose-800 dark:text-rose-200 leading-snug">
                Удалить этот профиль, записи «Контекста дня», историю
                ассистента, назначения и анализы без возможности восстановления?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onDeleteMe}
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
      </div>
    </section>
  );
}
