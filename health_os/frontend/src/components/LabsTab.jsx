import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import MascotRabbit from "./MascotRabbit.jsx";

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
    return "unknown";
  }
  const [glo, ghi, ylo, yhi] = norms;
  if (num >= glo && num <= ghi) return "green";
  if (num >= ylo && num <= yhi) return "yellow";
  return "red";
}

function StatusDot({ code }) {
  const color =
    code === "red"
      ? "bg-rose-500"
      : code === "yellow"
      ? "bg-amber-500"
      : code === "green"
      ? "bg-[#0F766E]"
      : "bg-slate-300";
  return <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${color}`} />;
}

function statusCardClass(code) {
  if (code === "red") return "border-rose-200 bg-rose-50/60";
  if (code === "yellow") return "border-amber-200 bg-amber-50/60";
  if (code === "green") return "border-[#CCFBF1] bg-[#F0FDFA]/50";
  return "border-[#E5E7EB] bg-[#F6F7F9]";
}

function formatSourceLabel(sourceType, isKk) {
  const mapRu = {
    pdf_text: "PDF",
    pdf_vision: "Скан PDF",
    image: "Фото",
    text: "Текст",
    demo: "Демо",
  };
  const mapKk = {
    pdf_text: "PDF",
    pdf_vision: "PDF скан",
    image: "Фото",
    text: "Мәтін",
    demo: "Демо",
  };
  const dict = isKk ? mapKk : mapRu;
  return dict[sourceType] || (isKk ? "Черновик" : "Черновик");
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () =>
      reject(new Error("Не удалось прочитать выбранный файл."));
    reader.readAsDataURL(file);
  });
}

export default function LabsTab({
  profile,
  onProfileUpdated,
  onLabsSaved,
  showToast,
}) {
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
      reviewCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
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
      // Локальный переключатель обновляет данные на выбранном языке
    }
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const maxBytes =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
        ? 15 * 1024 * 1024
        : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(
        isKk
          ? "Файл тым үлкен (сурет — 10 МБ дейін, PDF — 15 МБ дейін)."
          : "Файл превышает допустимый размер (фото — до 10 МБ, PDF — до 15 МБ)."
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
            ? `Сақталды (${res.saved_count} көрсеткіш, +${res.xp_gained} XP)`
            : `Анализы сохранены (${res.saved_count} пок., +${res.xp_gained} XP)`
          : isKk
          ? `Жаңартылды (${res.saved_count} көрсеткіш)`
          : `Показатели обновлены (${res.saved_count} пок.)`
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
      await navigator.clipboard.writeText(
        `${memoResult.title}\n\n${memoResult.memo}\n\n${memoResult.disclaimer}`
      );
      hapticImpact("light");
      showToast?.(isKk ? "Мәтін көшірілді" : "Текст скопирован");
    } catch {
      // Игнорируем ограничения буфера обмена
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
          ? "Шектеу тағайындауларға қосылды"
          : "Правило добавлено в ограничения"
      );
    } catch (err) {
      setError(err.message);
    }
  }

  const draftEntries = Object.entries(draftInputs);

  return (
    <section className="space-y-3.5 pb-6">
      {/* 1. Шапка + переключатель РУС / ҚАЗ */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isKk ? "Зертханалық талдаулар" : "Лабораторные анализы"}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {isKk
                ? `28 көрсеткіш · референстер: ${
                    profile?.gender === "m" ? "Ер" : "Әйел"
                  }, ${profile?.age || 20} жас`
                : `28 показателей · нормы: ${
                    profile?.gender === "m" ? "Муж." : "Жен."
                  }, ${profile?.age || 20} лет`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchLang("ru")}
              className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                !isKk
                  ? "bg-white text-[#0F766E] border border-[#E5E7EB]"
                  : "text-slate-500 hover:text-slate-800 border border-transparent"
              }`}
            >
              РУС
            </button>
            <button
              type="button"
              onClick={() => handleSwitchLang("kk")}
              className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                isKk
                  ? "bg-white text-[#0F766E] border border-[#E5E7EB]"
                  : "text-slate-500 hover:text-slate-800 border border-transparent"
              }`}
            >
              ҚАЗ
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2 text-xs text-slate-600 leading-snug">
          {isKk
            ? "Файлдар дискіге жазылмай, тек жедел жадта өңделеді. Сақтау алдында әр санды қолмен тексересіз."
            : "Файлы обрабатываются только в оперативной памяти без сохранения на диск. Перед записью вы проверяете каждое значение."}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={parsing}
            onClick={() => fileInputRef.current?.click()}
            className="tactile-btn col-span-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 py-3 px-4 text-xs font-semibold text-white"
          >
            {parsing
              ? isKk
                ? "Өңделуде…"
                : "Обработка…"
              : isKk
              ? "Бланк жүктеу"
              : "Загрузить бланк"}
          </button>

          <button
            type="button"
            disabled={parsing}
            onClick={() => setShowTextEntry((v) => !v)}
            className="tactile-btn rounded-xl bg-[#F6F7F9] hover:bg-slate-200/60 border border-[#E5E7EB] py-2 px-3 text-xs font-medium text-slate-700"
          >
            {isKk ? "Мәтінмен енгізу" : "Ввести текстом"}
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={parsing}
              onClick={() => handleLoadDemoDraft("student_deficiency")}
              className="tactile-btn rounded-xl bg-[#F0FDFA] hover:bg-[#CCFBF1]/60 border border-[#CCFBF1] py-2 px-2 text-xs font-medium text-[#0F766E] tabular-nums"
            >
              {isKk ? "Демо 1" : "Демо 1"}
            </button>
            <button
              type="button"
              disabled={parsing}
              onClick={() => handleLoadDemoDraft("student_followup")}
              className="tactile-btn rounded-xl bg-[#F6F7F9] hover:bg-slate-200/60 border border-[#E5E7EB] py-2 px-2 text-xs font-medium text-slate-700 tabular-nums"
            >
              {isKk ? "Демо 2" : "Демо 2"}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          {isKk
            ? "Демо 1 және Демо 2 жиынтықтары файл жүктемей-ақ динамиканы тексеруге мүмкіндік береді."
            : "Демо 1 и Демо 2 позволяют проверить экран правки и динамику показателей без загрузки файла."}
        </p>

        {parsing && (
          <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2 flex items-center gap-2.5 text-xs text-slate-600 animate-fade-in">
            <MascotRabbit state="thinking" size={38} interactive={false} />
            <span>
              {isKk
                ? "Бланк жедел жадта талдануда…"
                : "Разбираем показатели в оперативной памяти…"}
            </span>
          </div>
        )}

        {showTextEntry && (
          <form onSubmit={handleTextParse} className="space-y-2 pt-1 animate-fade-in">
            <textarea
              rows={2}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                isKk
                  ? "Мысалы: гемоглобин 112, ферритин 9,4*, ТТГ 5,2 H, D дәрумені 16"
                  : "Например: гемоглобин 112, ферритин 9,4*, ТТГ 5,2 H, витамин D 16"
              }
              className="w-full rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none p-2.5 text-xs text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={parsing || !rawText.trim()}
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 py-2 text-xs font-semibold text-white"
            >
              {isKk ? "Мәтінді тексеру" : "Проверить текст"}
            </button>
          </form>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* 2. ЭКРАН РУЧНОЙ ПРОВЕРКИ ЦИФР */}
      {draft && (
        <div
          ref={reviewCardRef}
          className="surface-card border-[#0F766E]/50 p-4 space-y-3 animate-fade-in"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center rounded-md bg-[#F0FDFA] border border-[#CCFBF1] px-2 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                {isKk ? "Қолмен тексеру" : "Проверка значений"}
              </span>
              <h3 className="text-sm font-semibold text-slate-900 mt-1.5">
                {isKk
                  ? "Сақтау алдында сандарды тексеріңіз"
                  : "Проверьте и при необходимости исправьте цифры"}
              </h3>
            </div>
            <span className="rounded-md bg-[#F6F7F9] border border-[#E5E7EB] px-2 py-0.5 text-[11px] text-slate-500">
              {formatSourceLabel(draft.source_type, isKk)}
            </span>
          </div>

          {draft.notice && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800 whitespace-pre-line">
              {cleanUiText(draft.notice)}
            </div>
          )}

          {/* Дата сдачи анализа */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3 py-2">
            <label className="text-xs text-slate-600 font-medium">
              {isKk ? "Тапсырылған күні:" : "Дата сдачи бланка:"}
            </label>
            <input
              type="date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              className="rounded-lg bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2.5 py-1 text-xs text-slate-900 tabular-nums"
            />
          </div>

          {/* Список распознанных показателей */}
          <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
            {draftEntries.length === 0 ? (
              <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 text-xs text-slate-500 text-center">
                {isKk
                  ? "Төмендегі тізімнен қажетті көрсеткіштерді қосыңыз."
                  : "Добавьте нужные показатели через список ниже."}
              </div>
            ) : (
              draftEntries.map(([code, rawVal]) => {
                const meta = catalogByCode[code];
                const parsedNum = parseLocalNumber(rawVal);
                const statusCode = evalLiveStatus(parsedNum, meta?.norms);
                return (
                  <div
                    key={code}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${statusCardClass(
                      statusCode
                    )}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 truncate">
                        <StatusDot code={statusCode} />
                        <span className="truncate">
                          {code} · {meta?.name || code}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {isKk ? "Қалыпты:" : "Норма:"} {meta?.range || "—"}{" "}
                        {meta?.unit || ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={rawVal}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({
                            ...prev,
                            [code]: e.target.value,
                          }))
                        }
                        className="w-20 rounded-lg bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2 py-1 text-right text-xs font-semibold text-slate-900 tabular-nums"
                      />
                      <span className="text-[11px] text-slate-500 w-12 truncate">
                        {meta?.unit || ""}
                      </span>
                      <button
                        type="button"
                        aria-label={isKk ? "Өшіру" : "Убрать"}
                        onClick={() => handleRemoveDraftMarker(code)}
                        className="tactile-btn rounded-lg bg-white hover:bg-rose-50 border border-[#E5E7EB] p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <svg
                          width="12"
                          height="12"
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
                  </div>
                );
              })
            )}
          </div>

          {/* Ручное добавление любого из 28 маркеров */}
          {availableToAdd.length > 0 && (
            <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-2.5 space-y-2">
              <div className="text-xs font-medium text-slate-600">
                {isKk
                  ? "Көрсеткішті қолмен қосу:"
                  : "Добавить показатель из списка:"}
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={addCode}
                  onChange={(e) => setAddCode(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2 py-1.5 text-xs text-slate-900"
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
                  className="w-20 rounded-lg bg-white border border-[#E5E7EB] focus:border-[#0F766E] focus:outline-none px-2 py-1.5 text-xs text-slate-900 tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleAddManualMarker}
                  className="tactile-btn rounded-lg bg-white hover:bg-slate-50 border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] shrink-0"
                >
                  {isKk ? "Қосу" : "Добавить"}
                </button>
              </div>
            </div>
          )}

          {Array.isArray(draft.extra_markers) && draft.extra_markers.length > 0 && (
            <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-2.5 space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                {isKk
                  ? "Бланктегі қосымша көрсеткіштер:"
                  : "Дополнительные показатели из бланка:"}
              </div>
              {draft.extra_markers.map((ex, i) => (
                <div key={i} className="text-xs text-slate-600 tabular-nums">
                  • {ex.name}:{" "}
                  <span className="font-medium text-slate-900">{ex.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirmSave}
              className="tactile-btn flex-1 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 py-2.5 px-3 text-xs font-semibold text-white"
            >
              {saving
                ? isKk
                  ? "Сақталуда…"
                  : "Сохранение…"
                : isKk
                ? "Сақтау"
                : "Сохранить"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft(null)}
              className="tactile-btn rounded-xl bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] py-2.5 px-3.5 text-xs font-medium text-slate-700"
            >
              {isKk ? "Болдырмау" : "Отмена"}
            </button>
          </div>
        </div>
      )}

      {/* 3. СОХРАНЁННЫЕ РЕЗУЛЬТАТЫ: СВЕТОФОР, ДИНАМИКА, ПРАВИЛА, ШПАРГАЛКА ВРАЧУ */}
      {loading ? (
        <div className="surface-card p-5 text-center text-xs text-slate-500">
          {isKk
            ? "Талдау тарихы жүктелуде…"
            : "Загрузка сохранённых результатов…"}
        </div>
      ) : !overview || overview.counts?.total === 0 ? (
        <div className="surface-card p-6 text-center space-y-2.5 flex flex-col items-center">
          <MascotRabbit
            state={parsing ? "thinking" : "idle"}
            size={68}
          />
          <div className="text-sm font-semibold text-slate-900">
            {isKk
              ? "Сақталған талдаулар әзірге жоқ"
              : "Сохранённых анализов пока нет"}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed max-w-xs">
            {isKk
              ? "Жоғарыдан фото немесе PDF жүктеңіз, не тексеру экранын көру үшін «Демо 1» батырмасын таңдаңыз."
              : "Загрузите фото или PDF бланка выше либо откройте «Демо 1», чтобы проверить распознавание и светофор."}
          </p>
        </div>
      ) : (
        <>
          {/* Сводка светофора */}
          <div className="surface-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {isKk ? "Көрсеткіштер күйі" : "Сводка показателей"}
              </h3>
              {overview.latest_taken_at && (
                <span className="text-xs text-slate-500 tabular-nums">
                  {isKk ? "Күні:" : "Дата:"} {overview.latest_taken_at}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-2.5">
                <div className="text-base font-semibold text-rose-700">
                  {overview.counts.red}
                </div>
                <div className="text-[11px] text-rose-700/80 mt-0.5">
                  {isKk ? "Назар аудару" : "Внимание"}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2.5">
                <div className="text-base font-semibold text-amber-800">
                  {overview.counts.yellow}
                </div>
                <div className="text-[11px] text-amber-800/80 mt-0.5">
                  {isKk ? "Шекаралық" : "Погранично"}
                </div>
              </div>
              <div className="rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] p-2.5">
                <div className="text-base font-semibold text-[#0F766E]">
                  {overview.counts.green}
                </div>
                <div className="text-[11px] text-[#0F766E] mt-0.5">
                  {isKk ? "Қалыпты" : "В норме"}
                </div>
              </div>
            </div>

            {/* Группы маркеров: отклонения сверху, норма сворачивается */}
            <div className="space-y-2.5 pt-1">
              {overview.grouped.map((grp) => {
                const normalsExpanded = Boolean(openNormalGroups[grp.group]);
                return (
                  <div
                    key={grp.group}
                    className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {cleanUiText(grp.title, { preserveNewlines: false })}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {grp.deviations_count > 0
                          ? isKk
                            ? `Ауытқу: ${grp.deviations_count}`
                            : `Отклонений: ${grp.deviations_count}`
                          : isKk
                          ? "Қалыпты"
                          : "Все в норме"}
                      </span>
                    </div>

                    {grp.deviations.map((m) => (
                      <div
                        key={m.code}
                        className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 ${statusCardClass(
                          m.status_code
                        )}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                            <StatusDot code={m.status_code} />
                            <span className="truncate">
                              {m.name}{" "}
                              <span className="text-[11px] font-normal text-slate-500">
                                ({m.code})
                              </span>
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            {isKk ? "Қалыпты" : "Норма"}: {m.range} {m.unit} ·{" "}
                            {isKk
                              ? `бақылау ~${m.retest_weeks} апта`
                              : `контроль ~${m.retest_weeks} нед.`}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-xs font-semibold text-slate-900">
                            {m.value_fmt}{" "}
                            <span className="font-normal text-slate-500">
                              {m.unit}
                            </span>
                          </div>
                          {m.prev && (
                            <div className="text-[11px] text-slate-500">
                              {isKk ? "бұрын" : "было"} {m.prev.value_fmt}{" "}
                              {m.prev.arrow}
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
                          className="tactile-btn w-full text-left rounded-lg bg-white hover:bg-slate-50 border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#0F766E] flex items-center justify-between"
                        >
                          <span>
                            {normalsExpanded
                              ? isKk
                                ? "Қалыптыны жасыру"
                                : "Скрыть норму"
                              : isKk
                              ? "Қалыптыны көрсету"
                              : "Показать норму"}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {grp.normals_count}
                          </span>
                        </button>

                        {normalsExpanded && (
                          <div className="space-y-1.5 mt-2 animate-fade-in">
                            {grp.normals.map((m) => (
                              <div
                                key={m.code}
                                className="rounded-lg bg-white border border-[#E5E7EB] px-2.5 py-1.5 flex items-center justify-between text-xs tabular-nums"
                              >
                                <span className="flex items-center gap-2 text-slate-700 truncate">
                                  <StatusDot code="green" />
                                  <span className="truncate">
                                    {m.name}{" "}
                                    <span className="text-[11px] text-slate-400">
                                      ({m.range})
                                    </span>
                                  </span>
                                </span>
                                <span className="font-semibold text-[#0F766E] shrink-0 ml-2">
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
          {Array.isArray(overview.before_after) &&
            overview.before_after.length > 0 && (
              <div className="surface-card p-4 space-y-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isKk ? "Болды / Қазір" : "Было / Стало"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isKk
                      ? "Соңғы екі талдау күнін салыстыру"
                      : "Сравнение двух последних дат сдачи по показателям"}
                  </p>
                </div>

                <div className="space-y-2">
                  {overview.before_after.map((item) => (
                    <div
                      key={item.code}
                      className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 flex items-center justify-between gap-2 tabular-nums"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {item.name}{" "}
                          <span className="text-[11px] font-normal text-slate-500">
                            ({item.unit})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.prev_date} → {item.curr_date}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <StatusDot code={item.prev_status_code} />
                          <span>{item.prev_value_fmt}</span>
                          <span className="text-slate-400">→</span>
                          <StatusDot code={item.curr_status_code} />
                          <span>{item.curr_value_fmt}</span>
                          <span className="text-slate-500">{item.arrow}</span>
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            item.improved ? "text-[#0F766E]" : "text-amber-700"
                          }`}
                        >
                          {item.delta > 0 ? `+${item.delta}` : item.delta}{" "}
                          {item.unit}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Правила «Флаг анализа -> Фокус коуча и ограничения» */}
          {Array.isArray(overview.coach_rules) &&
            overview.coach_rules.length > 0 && (
              <div className="surface-card p-4 space-y-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isKk
                      ? "Режим мен тамақтануға бағдар"
                      : "Связь с рекомендациями коуча"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isKk
                      ? "Коуч осы көрсеткіштерді ескеріп, мәзір мен режимді бейімдейді"
                      : "Отклонения автоматически учитываются в советах коуча"}
                  </p>
                </div>

                <div className="space-y-2">
                  {overview.coach_rules.map((rule) => (
                    <div
                      key={rule.code}
                      className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {cleanUiText(rule.title, { preserveNewlines: false })}
                        </span>
                        <span className="rounded bg-white border border-[#E5E7EB] px-1.5 py-0.5 text-[10px] font-medium text-slate-600 tabular-nums">
                          {rule.markers}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-snug">
                        {cleanUiText(rule.detail, { preserveNewlines: false })}
                      </p>
                      {rule.suggested_order && (
                        <button
                          type="button"
                          disabled={Boolean(addedRules[rule.code])}
                          onClick={() => handleAddOrderFromRule(rule)}
                          className={`tactile-btn rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                            addedRules[rule.code]
                              ? "bg-[#F0FDFA] border-[#CCFBF1] text-[#0F766E]"
                              : "bg-white hover:bg-slate-50 border-[#E5E7EB] text-[#0F766E]"
                          }`}
                        >
                          {addedRules[rule.code]
                            ? isKk
                              ? "Қосылды"
                              : "Добавлено"
                            : isKk
                            ? "Шектеуге қосу"
                            : "В ограничения"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Шпаргалка врачу */}
          <div className="surface-card p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {isKk ? "Дәрігерге шпаргалка" : "Шпаргалка врачу"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isKk
                  ? "Қабылдауға дайындық: ауытқулар, нақты сұрақтар және бейінді маман"
                  : "Сводка отклонений, практические вопросы к приёму и профильный врач"}
              </p>
            </div>

            <button
              type="button"
              disabled={memoLoading}
              onClick={handleGenerateMemo}
              className="tactile-btn w-full rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 py-2.5 px-4 text-xs font-semibold text-white"
            >
              {memoLoading
                ? isKk
                  ? "Дайындалуда…"
                  : "Подготовка…"
                : isKk
                ? "Шпаргалка құру"
                : "Собрать шпаргалку"}
            </button>

            {memoResult && (
              <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3.5 space-y-2.5 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F766E]">
                    {memoResult.title}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMemo}
                    className="tactile-btn rounded-lg bg-white hover:bg-slate-50 border border-[#E5E7EB] px-2.5 py-1 text-xs font-medium text-slate-700"
                  >
                    {isKk ? "Көшіру" : "Скопировать"}
                  </button>
                </div>
                <div className="text-xs text-slate-800 whitespace-pre-line leading-relaxed tabular-nums">
                  {memoResult.memo}
                </div>
                <div className="pt-2 border-t border-[#E5E7EB] text-[11px] text-slate-500">
                  {memoResult.disclaimer}
                </div>
              </div>
            )}

            {/* Справочное объяснение */}
            {overview.clinical_summary?.explanation && (
              <div className="pt-2 border-t border-[#E5E7EB] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    {isKk
                      ? "Физиологиялық түсіндірме мен дереккөздер"
                      : "Справочный разбор и источники"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowClinicalNotes((v) => !v)}
                    className="tactile-btn rounded-lg bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E5E7EB] px-2.5 py-1 text-xs font-medium text-slate-700 shrink-0"
                  >
                    {showClinicalNotes
                      ? isKk
                        ? "Анықтаманы жасыру"
                        : "Скрыть справку"
                      : isKk
                      ? "Анықтаманы ашу"
                      : "Открыть справку"}
                  </button>
                </div>

                {showClinicalNotes && (
                  <div className="rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] p-3 space-y-2 text-xs text-slate-700 leading-relaxed animate-fade-in">
                    <p>{overview.clinical_summary.explanation}</p>
                    {overview.clinical_summary.connections && (
                      <p>
                        <strong className="font-semibold text-slate-900">
                          {isKk ? "Көрсеткіштер байланысы: " : "Взаимосвязи: "}
                        </strong>
                        {overview.clinical_summary.connections}
                      </p>
                    )}
                    {overview.clinical_summary.specialist && (
                      <p>
                        <strong className="font-semibold text-slate-900">
                          {isKk ? "Қай дәрігерге: " : "Профильный врач: "}
                        </strong>
                        {overview.clinical_summary.specialist}
                      </p>
                    )}
                    {overview.clinical_summary.sources && (
                      <div className="pt-1.5 border-t border-[#E5E7EB] text-[11px] text-slate-500 whitespace-pre-line">
                        {overview.clinical_summary.sources}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] text-slate-400 leading-snug">
              {cleanUiText(overview.disclaimer, { preserveNewlines: false })}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
