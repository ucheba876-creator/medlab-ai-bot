import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";

function parseLocalNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .trim()
    .replace(/[*↑↓▲▼]+/g, "")
    .replace(/\b(high|low|h|l)\b/gi, "")
    .replace(",", ".");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function evalLiveStatus(num, norms) {
  if (num === null || !Array.isArray(norms) || norms.length < 4) {
    return { code: "unknown", emoji: "⚪" };
  }
  const [glo, ghi, ylo, yhi] = norms;
  if (num >= glo && num <= ghi) return { code: "green", emoji: "🟢" };
  if (num >= ylo && num <= yhi) return { code: "yellow", emoji: "🟡" };
  return { code: "red", emoji: "🔴" };
}

function statusBorderClass(code) {
  if (code === "red") return "border-rose-500/45 bg-rose-950/35";
  if (code === "yellow") return "border-amber-500/40 bg-amber-950/25";
  if (code === "green") return "border-emerald-500/30 bg-slate-950/80";
  return "border-slate-700 bg-slate-950";
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Не удалось прочитать выбранный файл."));
    reader.readAsDataURL(file);
  });
}

export default function LabsTab({ profile, onProfileUpdated, onLabsSaved, showToast }) {
  const [lang, setLang] = useState(profile?.lang === "kk" ? "kk" : "ru");
  const [loading, setLoading] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [memoLoading, setMemoLoading] = useState(false);
  const [error, setError] = useState("");

  const [overview, setOverview] = useState(null);
  const [draft, setDraft] = useState(null);
  const [draftDate, setDraftDate] = useState("");
  const [draftInputs, setDraftInputs] = useState({});
  const [addCode, setAddCode] = useState("");
  const [addValue, setAddValue] = useState("");

  const [showTextEntry, setShowTextEntry] = useState(false);
  const [rawText, setRawText] = useState("");
  const [openNormalGroups, setOpenNormalGroups] = useState({});
  const [showClinicalNotes, setShowClinicalNotes] = useState(false);
  const [memoResult, setMemoResult] = useState(null);
  const [addedRules, setAddedRules] = useState({});

  const fileInputRef = useRef(null);
  const reviewCardRef = useRef(null);
  const isKk = lang === "kk";

  const loadOverview = useCallback(async (targetLang) => {
    setLoading(true);
    setError("");
    try {
      const data = await api.getLabsOverview(targetLang);
      setOverview(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview(lang);
  }, [lang, loadOverview]);

  const catalogByCode = useMemo(() => {
    const src = draft?.markers_catalog || overview?.markers_catalog || [];
    const map = {};
    for (const item of src) {
      map[item.code] = item;
    }
    return map;
  }, [draft, overview]);

  const availableToAdd = useMemo(() => {
    const src = draft?.markers_catalog || overview?.markers_catalog || [];
    return src.filter((m) => !(m.code in draftInputs));
  }, [draft, overview, draftInputs]);

  useEffect(() => {
    if (availableToAdd.length > 0 && (!addCode || addCode in draftInputs)) {
      setAddCode(availableToAdd[0].code);
    }
  }, [availableToAdd, addCode, draftInputs]);

  function openDraftEditor(draftPayload) {
    const initialMap = {};
    for (const [code, val] of Object.entries(draftPayload.values || {})) {
      initialMap[code] = String(val);
    }
    setDraft(draftPayload);
    setDraftDate(draftPayload.suggested_taken_at || overview?.today || "");
    setDraftInputs(initialMap);
    setMemoResult(null);
    setTimeout(() => {
      reviewCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  async function handleSwitchLang(nextLang) {
    if (nextLang === lang) return;
    hapticImpact("light");
    setLang(nextLang);
    setMemoResult(null);
    try {
      await api.updateProfile({ lang: nextLang });
      onProfileUpdated?.();
    } catch {
      // Локальный переключатель всё равно обновит обзор на выбранном языке
    }
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const maxBytes = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
      ? 15 * 1024 * 1024
      : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(
        isKk
          ? "Файл тым үлкен (сурет — 10 МБ дейін, PDF — 15 МБ дейін)."
          : "Файл слишком большой (фото — до 10 МБ, PDF — до 15 МБ)."
      );
      hapticNotify("error");
      return;
    }

    hapticImpact("medium");
    setParsing(true);
    setError("");
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.parseLabBlank({
        filename: file.name,
        content_type: file.type || "",
        file_base64: dataUrl,
        lang,
      });
      openDraftEditor(res);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setParsing(false);
    }
  }

  async function handleTextParse(e) {
    e.preventDefault();
    if (!rawText.trim() || parsing) return;
    hapticImpact("medium");
    setParsing(true);
    setError("");
    try {
      const res = await api.parseLabBlank({
        text_input: rawText.trim(),
        lang,
      });
      openDraftEditor(res);
      setRawText("");
      setShowTextEntry(false);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setParsing(false);
    }
  }

  async function handleLoadDemoDraft(presetId) {
    hapticImpact("light");
    setParsing(true);
    setError("");
    try {
      const res = await api.loadDemoLabDraft(presetId, lang);
      openDraftEditor(res);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
    } finally {
      setParsing(false);
    }
  }

  function handleAddManualMarker() {
    if (!addCode) return;
    const parsed = parseLocalNumber(addValue);
    if (parsed === null) {
      setError(
        isKk
          ? "Көрсеткіштің сандық мәнін енгізіңіз (мысалы: 24.5)."
          : "Введите корректное число для показателя (например: 24.5)."
      );
      return;
    }
    hapticImpact("light");
    setError("");
    setDraftInputs((prev) => ({ ...prev, [addCode]: String(parsed) }));
    setAddValue("");
  }

  function handleRemoveDraftMarker(code) {
    hapticImpact("light");
    setDraftInputs((prev) => {
      const copy = { ...prev };
      delete copy[code];
      return copy;
    });
  }

  async function handleConfirmSave() {
    const cleanMap = {};
    for (const [code, rawVal] of Object.entries(draftInputs)) {
      const num = parseLocalNumber(rawVal);
      if (num !== null) {
        cleanMap[code] = num;
      }
    }
    if (Object.keys(cleanMap).length === 0) {
      setError(
        isKk
          ? "Сақтау үшін кемінде бір сандық көрсеткіш енгізіңіз."
          : "Укажите хотя бы один корректный показатель перед сохранением."
      );
      return;
    }

    hapticImpact("medium");
    setSaving(true);
    setError("");
    try {
      const res = await api.confirmLabs({
        taken_at: draftDate || undefined,
        values: cleanMap,
        is_synthetic: Boolean(draft?.is_synthetic),
        lang,
      });
      setOverview(res.overview);
      setDraft(null);
      setDraftInputs({});
      hapticNotify("success");
      onLabsSaved?.(res.xp_gained);
      showToast?.(
        res.xp_gained > 0
          ? isKk
            ? `Neon базасына сақталды (${res.saved_count} маркер, +${res.xp_gained} XP)`
            : `Сохранено в Neon (${res.saved_count} пок., +${res.xp_gained} XP)`
          : isKk
          ? `Neon базасында жаңартылды (${res.saved_count} маркер)`
          : `Обновлено в Neon (${res.saved_count} пок.)`
      );
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateMemo() {
    hapticImpact("medium");
    setMemoLoading(true);
    setError("");
    try {
      const res = await api.generateDoctorMemo({ lang });
      setMemoResult(res);
      hapticNotify("success");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setMemoLoading(false);
    }
  }

  async function handleCopyMemo() {
    if (!memoResult?.memo) return;
    try {
      await navigator.clipboard.writeText(`${memoResult.title}\n\n${memoResult.memo}\n\n${memoResult.disclaimer}`);
      hapticImpact("light");
      showToast?.(isKk ? "Шпаргалка көшірілді!" : "Шпаргалка скопирована в буфер!");
    } catch {
      // Fallback ignored
    }
  }

  async function handleAddOrderFromRule(rule) {
    if (!rule?.suggested_order || addedRules[rule.code]) return;
    hapticImpact("medium");
    try {
      await api.createOrder({
        kind: "restriction",
        title: rule.suggested_order,
      });
      setAddedRules((prev) => ({ ...prev, [rule.code]: true }));
      onProfileUpdated?.();
      showToast?.(
        isKk
          ? "Шектеу дәрігер тағайындауларына қосылды"
          : "Добавлено в назначения и ограничения для коуча"
      );
    } catch (err) {
      setError(err.message);
    }
  }

  const draftEntries = Object.entries(draftInputs);

  return (
    <section className="space-y-3.5 pb-6">
      {/* 1. Шапка + переключатель RU / ҚАЗ */}
      <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">
              {isKk ? "🧪 Ағзаны тексеру (28 көрсеткіш)" : "🧪 Проверка организма (28 маркеров)"}
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {isKk
                ? `Референстер: ${profile?.gender === "m" ? "Ер" : "Әйел"}, ${profile?.age || 20} жас · PyMuPDF + Claude Haiku Vision`
                : `Нормы: ${profile?.gender === "m" ? "Муж." : "Жен."}, ${profile?.age || 20} лет · PyMuPDF + Claude Haiku Vision`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchLang("ru")}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                !isKk ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              РУС
            </button>
            <button
              type="button"
              onClick={() => handleSwitchLang("kk")}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                isKk ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              ҚАЗ
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/90 border border-slate-800/90 px-3 py-2 text-[11px] text-slate-300 leading-snug">
          {isKk
            ? "🔒 Бланк файлдары дискіге жазылмайды — тек жедел жадта (BytesIO) өңделеді. Сақтау алдында барлық сандарды қолмен тексеріп, түзете аласыз."
            : "🔒 Фото и PDF обрабатываются строго в оперативной памяти (BytesIO, без записи на диск). Перед сохранением в БД вы проверяете и правите каждую цифру."}
        </div>

        {/* Загрузка фото / PDF + текстовый ввод + демо-наборы */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            disabled={parsing}
            onClick={() => fileInputRef.current?.click()}
            className="col-span-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-60 py-3 px-4 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/15 transition"
          >
            {parsing
              ? isKk
                ? "⏳ Бланк жадта талдануда…"
                : "⏳ Разбираем бланк в памяти…"
              : isKk
              ? "📸 Фото немесе PDF бланк жүктеу"
              : "📸 Загрузить фото или PDF бланка"}
          </button>

          <button
            type="button"
            disabled={parsing}
            onClick={() => setShowTextEntry((v) => !v)}
            className="rounded-xl bg-slate-950 hover:border-slate-700 border border-slate-800 py-2 px-3 text-[11px] font-medium text-slate-200 transition"
          >
            {isKk ? "✍️ Мәтінмен енгізу" : "✍️ Ввести текстом"}
          </button>

          <button
            type="button"
            disabled={parsing}
            onClick={() => handleLoadDemoDraft("student_deficiency")}
            className="rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 py-2 px-3 text-[11px] font-medium text-sky-200 transition"
          >
            {isKk ? "⚡ Демо-бланк (Тексеру)" : "⚡ Демо-бланк (Проверка)"}
          </button>
        </div>

        {/* Второй демо-набор для мгновенной демонстрации «Было / Стало» без файла */}
        <button
          type="button"
          disabled={parsing}
          onClick={() => handleLoadDemoDraft("student_followup")}
          className="w-full rounded-xl bg-slate-950/70 hover:bg-slate-900 border border-slate-800 py-1.5 px-3 text-[11px] text-slate-400 hover:text-slate-200 transition"
        >
          {isKk
            ? "📈 Демо-жиынтық №2 («Қазір» — оң динамиканы тексеру)"
            : "📈 Открыть демо-бланк №2 («Стало» — для проверки динамики без файла)"}
        </button>

        {showTextEntry && (
          <form onSubmit={handleTextParse} className="space-y-2 pt-1">
            <textarea
              rows={2}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                isKk
                  ? "Мысалы: гемоглобин 112, ферритин 9,4*, ТТГ 5,2 H, D дәрумені 16"
                  : "Например: гемоглобин 112, ферритин 9,4*, ТТГ 5,2 H, витамин D 16"
              }
              className="w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none p-2.5 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={parsing || !rawText.trim()}
              className="w-full rounded-xl bg-emerald-500/90 hover:bg-emerald-400 disabled:opacity-50 py-2 text-xs font-bold text-slate-950"
            >
              {isKk ? "Сандарды тану және тексеру экранына өту" : "Распознать и перейти к ручной проверке"}
            </button>
          </form>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* 2. ЭКРАН РУЧНОЙ ПРОВЕРКИ И ПРАВКИ ЦИФР ПЕРЕД СОХРАНЕНИЕМ В NEON */}
      {draft && (
        <div
          ref={reviewCardRef}
          className="rounded-2xl bg-slate-900 border-2 border-emerald-500/55 p-4 space-y-3 shadow-xl shadow-emerald-950/30"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                {isKk ? "ҚАДАМ 2 · ҚОЛМЕН ТЕКСЕРУ" : "ШАГ 2 · РУЧНАЯ ПРОВЕРКА ЦИФР"}
              </span>
              <h3 className="text-sm font-bold text-white mt-1.5">
                {isKk
                  ? "Сақтау алдында танылған мәндерді тексеріңіз"
                  : "Проверьте и при необходимости поправьте цифры"}
              </h3>
            </div>
            <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
              {draft.source_type}
            </span>
          </div>

          {draft.notice && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-200 whitespace-pre-line">
              {draft.notice}
            </div>
          )}

          {/* Дата сдачи анализа */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2">
            <label className="text-xs text-slate-300 font-medium">
              {isKk ? "Талдау тапсырылған күн:" : "Дата сдачи бланка:"}
            </label>
            <input
              type="date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs text-white"
            />
          </div>

          {/* Список распознанных показателей с живым редактированием */}
          <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
            {draftEntries.length === 0 ? (
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs text-slate-400 text-center">
                {isKk
                  ? "Төмендегі тізімнен қажетті көрсеткіштерді қолмен қосыңыз."
                  : "Добавьте нужные показатели вручную через селектор ниже."}
              </div>
            ) : (
              draftEntries.map(([code, rawVal]) => {
                const meta = catalogByCode[code];
                const parsedNum = parseLocalNumber(rawVal);
                const live = evalLiveStatus(parsedNum, meta?.norms);
                return (
                  <div
                    key={code}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${statusBorderClass(
                      live.code
                    )}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        {live.emoji} {code} · {meta?.name || code}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {isKk ? "Қалыпты:" : "Норма:"} {meta?.range || "—"} {meta?.unit || ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={rawVal}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({ ...prev, [code]: e.target.value }))
                        }
                        className="w-20 rounded-lg bg-slate-900 border border-slate-700 focus:border-emerald-400 focus:outline-none px-2 py-1 text-right text-xs font-bold text-white"
                      />
                      <span className="text-[10px] text-slate-400 w-12 truncate">
                        {meta?.unit || ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftMarker(code)}
                        title={isKk ? "Өшіру" : "Убрать"}
                        className="rounded-lg bg-slate-900 hover:bg-rose-500/20 border border-slate-800 px-2 py-1 text-xs text-slate-400 hover:text-rose-300"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Ручное добавление любого из 28 маркеров */}
          {availableToAdd.length > 0 && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 space-y-2">
              <div className="text-[11px] font-medium text-slate-300">
                {isKk ? "+ Көрсеткішті қолмен қосу:" : "+ Добавить показатель из 28 базовых:"}
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={addCode}
                  onChange={(e) => setAddCode(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white"
                >
                  {availableToAdd.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.code} — {m.name} ({m.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  value={addValue}
                  onChange={(e) => setAddValue(e.target.value)}
                  placeholder="0.0"
                  className="w-20 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleAddManualMarker}
                  className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 shrink-0"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {/* Дополнительные (не базовые) показатели с бланка */}
          {Array.isArray(draft.extra_markers) && draft.extra_markers.length > 0 && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-300">
                {isKk ? "➕ Бланктегі қосымша көрсеткіштер:" : "➕ Дополнительные показатели из бланка:"}
              </div>
              {draft.extra_markers.map((ex, i) => (
                <div key={i} className="text-[11px] text-slate-400">
                  • {ex.name}: <span className="text-slate-200">{ex.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirmSave}
              className="flex-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 py-2.5 px-3 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition"
            >
              {saving
                ? isKk
                  ? "Сақталуда…"
                  : "Сохраняем в Neon…"
                : isKk
                ? "💾 Растау және Neon-ға сақтау (+25 XP)"
                : "💾 Подтвердить и сохранить в Neon (+25 XP)"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft(null)}
              className="rounded-xl bg-slate-800 hover:bg-slate-700 py-2.5 px-3.5 text-xs font-medium text-slate-200"
            >
              {isKk ? "Болдырмау" : "Отмена"}
            </button>
          </div>
        </div>
      )}

      {/* 3. СОХРАНЁННЫЕ ДАННЫЕ ИЗ NEON: СВЕТОФОР, ГРУППЫ, БЫЛО / СТАЛО, ШПАРГАЛКА ВРАЧУ */}
      {loading ? (
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 text-center text-xs text-slate-400">
          {isKk ? "Талдау тарихы жүктелуде…" : "Загружаем результаты анализов из базы…"}
        </div>
      ) : !overview || overview.counts?.total === 0 ? (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 text-center space-y-2">
          <div className="text-sm font-semibold text-white">
            {isKk ? "Әзірге сақталған талдаулар жоқ" : "Сохранённых анализов пока нет"}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isKk
              ? "Жоғарыдан фото/PDF жүктеңіз немесе «Демо-бланк» батырмасын басып, тексеру экранын сынап көріңіз."
              : "Загрузите фото/PDF бланка выше или нажмите «Демо-бланк», чтобы пройти экран проверки и увидеть светофор."}
          </p>
        </div>
      ) : (
        <>
          {/* Сводка светофора */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                {isKk ? "🚦 Бағдаршам" : "🚦 Светофор показателей"}
              </h3>
              {overview.latest_taken_at && (
                <span className="text-[11px] text-slate-400">
                  {isKk ? "Соңғы күн:" : "Актуально на:"} {overview.latest_taken_at}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-rose-950/45 border border-rose-500/35 p-2.5">
                <div className="text-base font-extrabold text-rose-300">{overview.counts.red}</div>
                <div className="text-[10px] text-rose-200/90 mt-0.5">
                  {isKk ? "🔴 Назар аудару" : "🔴 Внимание"}
                </div>
              </div>
              <div className="rounded-xl bg-amber-950/35 border border-amber-500/35 p-2.5">
                <div className="text-base font-extrabold text-amber-300">{overview.counts.yellow}</div>
                <div className="text-[10px] text-amber-200/90 mt-0.5">
                  {isKk ? "🟡 Шекаралық" : "🟡 Погранично"}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/30 p-2.5">
                <div className="text-base font-extrabold text-emerald-300">{overview.counts.green}</div>
                <div className="text-[10px] text-emerald-200/90 mt-0.5">
                  {isKk ? "🟢 Қалыпты" : "🟢 В норме"}
                </div>
              </div>
            </div>

            {/* Группы маркеров: отклонения сверху, норма свёрнута (MAIN_PROJECT.md §9) */}
            <div className="space-y-2.5 pt-1">
              {overview.grouped.map((grp) => {
                const normalsExpanded = Boolean(openNormalGroups[grp.group]);
                return (
                  <div
                    key={grp.group}
                    className="rounded-xl bg-slate-950/90 border border-slate-800/90 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-100">{grp.title}</span>
                      <span className="text-[10px] text-slate-400">
                        {grp.deviations_count > 0
                          ? isKk
                            ? `Ауытқу: ${grp.deviations_count}`
                            : `Отклонений: ${grp.deviations_count}`
                          : isKk
                          ? "Барлығы қалыпты"
                          : "Все в норме"}
                      </span>
                    </div>

                    {grp.deviations.map((m) => (
                      <div
                        key={m.code}
                        className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 ${statusBorderClass(
                          m.status_code
                        )}`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white">
                            {m.status_emoji} {m.name}{" "}
                            <span className="text-[10px] text-slate-400">({m.code})</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {isKk ? "Қалыпты" : "Норма"}: {m.range} {m.unit} ·{" "}
                            {isKk ? `қайта тапсыру ~${m.retest_weeks} апта` : `контроль ~${m.retest_weeks} нед.`}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-extrabold text-white">
                            {m.value_fmt} <span className="font-normal text-slate-300">{m.unit}</span>
                          </div>
                          {m.prev && (
                            <div className="text-[10px] text-slate-300">
                              {isKk ? "бұрын" : "было"} {m.prev.value_fmt} {m.prev.arrow}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}

                    {grp.normals_count > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenNormalGroups((prev) => ({
                              ...prev,
                              [grp.group]: !prev[grp.group],
                            }))
                          }
                          className="w-full text-left rounded-lg bg-slate-900/90 hover:bg-slate-900 px-2.5 py-1.5 text-[11px] text-emerald-300/90 flex items-center justify-between"
                        >
                          <span>
                            {normalsExpanded
                              ? isKk
                                ? `🟢 Қалыпты көрсеткіштерді жасыру (${grp.normals_count})`
                                : `🟢 Свернуть показатели в норме (${grp.normals_count})`
                              : isKk
                              ? `🟢 Қалыпты көрсеткіштерді көрсету (${grp.normals_count})`
                              : `🟢 Показать показатели в норме (${grp.normals_count})`}
                          </span>
                          <span>{normalsExpanded ? "▴" : "▾"}</span>
                        </button>

                        {normalsExpanded && (
                          <div className="space-y-1.5 mt-2">
                            {grp.normals.map((m) => (
                              <div
                                key={m.code}
                                className="rounded-lg bg-slate-900/60 border border-slate-800 px-2.5 py-1.5 flex items-center justify-between text-xs"
                              >
                                <span className="text-slate-200 truncate">
                                  🟢 {m.name} <span className="text-[10px] text-slate-500">({m.range})</span>
                                </span>
                                <span className="font-semibold text-emerald-300 shrink-0 ml-2">
                                  {m.value_fmt} {m.unit}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Динамика «Было / Стало» */}
          {Array.isArray(overview.before_after) && overview.before_after.length > 0 && (
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-2.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isKk ? "📈 Болды / Қазір (Динамика)" : "📈 Было / Стало (Динамика)"}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isKk
                    ? "Әр көрсеткіш бойынша соңғы екі талдау күні салыстырылады"
                    : "Сравнение двух последних дат сдачи по каждому показателю"}
                </p>
              </div>

              <div className="space-y-2">
                {overview.before_after.map((item) => (
                  <div
                    key={item.code}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {item.name} <span className="text-[10px] text-slate-400">({item.unit})</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {item.prev_date} → {item.curr_date}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold text-slate-100">
                        {item.prev_value_fmt} {item.prev_status_emoji} → {item.curr_value_fmt}{" "}
                        {item.curr_status_emoji} {item.arrow}
                      </div>
                      <span
                        className={`inline-block text-[10px] font-medium ${
                          item.improved ? "text-emerald-300" : "text-amber-300"
                        }`}
                      >
                        {item.delta > 0 ? `+${item.delta}` : item.delta} {item.unit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Правила «Флаг анализа -> Фокус ИИ-коуча и Ограничения» */}
          {Array.isArray(overview.coach_rules) && overview.coach_rules.length > 0 && (
            <div className="rounded-2xl bg-slate-900/90 border border-emerald-500/25 p-4 space-y-2.5">
              <div>
                <h3 className="text-sm font-bold text-emerald-300">
                  {isKk
                    ? "✦ Талдау → ИИ-коуч фокусы мен шектеулер"
                    : "✦ Связь с ИИ-коучем (правила «флаг → фокус»)"}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isKk
                    ? "Коуч осы маркерлерді ескеріп, тамақтану мен режим ұсыныстарын бейімдейді"
                    : "Эти отклонения уже учитываются в ответах коуча и 5 кнопках тяги"}
                </p>
              </div>

              <div className="space-y-2">
                {overview.coach_rules.map((rule) => (
                  <div
                    key={rule.code}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{rule.title}</span>
                      <span className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                        {rule.markers}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">{rule.detail}</p>
                    {rule.suggested_order && (
                      <button
                        type="button"
                        disabled={Boolean(addedRules[rule.code])}
                        onClick={() => handleAddOrderFromRule(rule)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          addedRules[rule.code]
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 hover:bg-slate-700 text-emerald-300"
                        }`}
                      >
                        {addedRules[rule.code]
                          ? isKk
                            ? "✓ Тағайындауларға қосылды"
                            : "✓ Добавлено в назначения"
                          : isKk
                          ? "+ Басты экрандағы шектеулерге қосу"
                          : "+ Закрепить как ограничение на Главной"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Генератор «Шпаргалки врачу» (с фиксом мкХБ/мл и ББҚ для ҚАЗ) */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isKk ? "🩺 Дәрігерге шпаргалка" : "🩺 Шпаргалка врачу"}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isKk
                    ? "Қабылдауға дайындық: ауытқулар, 3–4 нақты сұрақ және маман"
                    : "Краткая сводка отклонений, 3–4 практических вопроса к приёму и профильный врач"}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={memoLoading}
              onClick={handleGenerateMemo}
              className="w-full rounded-xl bg-sky-500 hover:bg-sky-400 active:scale-[0.99] disabled:opacity-60 py-2.5 px-4 text-xs font-bold text-slate-950 transition"
            >
              {memoLoading
                ? isKk
                  ? "⏳ Шпаргалка дайындалуда…"
                  : "⏳ Готовим шпаргалку врачу…"
                : isKk
                ? "🩺 Дәрігерге шпаргалка құрастыру (ҚАЗ)"
                : "🩺 Сформировать «Шпаргалку врачу»"}
            </button>

            {memoResult && (
              <div className="rounded-xl bg-slate-950 border border-sky-500/35 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-300">{memoResult.title}</span>
                  <button
                    type="button"
                    onClick={handleCopyMemo}
                    className="rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 px-2.5 py-1 text-[10px] font-medium text-slate-200"
                  >
                    {isKk ? "Көшіру" : "Скопировать"}
                  </button>
                </div>
                <div className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
                  {memoResult.memo}
                </div>
                <div className="pt-2 border-t border-slate-800 text-[10px] text-slate-400">
                  {memoResult.disclaimer}
                </div>
              </div>
            )}

            {/* Справочное объяснение, взаимосвязи и источники */}
            {overview.clinical_summary?.explanation && (
              <div className="pt-1 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setShowClinicalNotes((v) => !v)}
                  className="w-full text-left text-xs font-semibold text-slate-300 hover:text-white flex items-center justify-between py-1"
                >
                  <span>
                    {isKk
                      ? "📚 Физиологиялық түсіндірме және дереккөздер"
                      : "📚 Справочный разбор, взаимосвязи и источники"}
                  </span>
                  <span>{showClinicalNotes ? "▴" : "▾"}</span>
                </button>

                {showClinicalNotes && (
                  <div className="mt-2 rounded-xl bg-slate-950 border border-slate-800 p-3 space-y-2 text-xs text-slate-300 leading-relaxed">
                    <p>{overview.clinical_summary.explanation}</p>
                    {overview.clinical_summary.connections && (
                      <p className="text-slate-300">
                        <strong className="text-white">
                          {isKk ? "Көрсеткіштер байланысы: " : "Взаимосвязи: "}
                        </strong>
                        {overview.clinical_summary.connections}
                      </p>
                    )}
                    {overview.clinical_summary.specialist && (
                      <p>
                        <strong className="text-white">
                          {isKk ? "Қай дәрігерге: " : "К какому врачу: "}
                        </strong>
                        {overview.clinical_summary.specialist}
                      </p>
                    )}
                    {overview.clinical_summary.sources && (
                      <div className="pt-1.5 border-t border-slate-800 text-[11px] text-slate-400 whitespace-pre-line">
                        {overview.clinical_summary.sources}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <p className="text-[10px] text-slate-500 leading-snug">{overview.disclaimer}</p>
          </div>
        </>
      )}
    </section>
  );
}
