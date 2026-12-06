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

function computeClientScale(num, norms) {
  if (num === null || !Array.isArray(norms) || norms.length < 4) {
    return { norm_left_pct: 24, norm_width_pct: 52, marker_pct: 50 };
  }
  const [glo, ghi, ylo, yhi] = norms;
  if (glo === 0) {
    let pos;
    if (num <= ghi) {
      pos = Math.max(3, Math.min(65, (num / Math.max(ghi, 1e-6)) * 66));
    } else {
      const highCeil = Math.max(yhi * 1.35, ghi * 1.8, ghi + 1);
      const ratio = Math.min(1, Math.max(0, (num - ghi) / Math.max(highCeil - ghi, 1e-6)));
      pos = 68 + ratio * 28;
    }
    return { norm_left_pct: 0, norm_width_pct: 66, marker_pct: pos };
  }
  let pos;
  if (num < glo) {
    const lowSpan = Math.max(glo - ylo * 0.5, glo * 0.55, 1e-6);
    const ratio = Math.min(1, Math.max(0, (glo - num) / lowSpan));
    pos = 22 - ratio * 18;
  } else if (num <= ghi) {
    pos = 24 + ((num - glo) / Math.max(ghi - glo, 1e-6)) * 52;
    pos = Math.max(25.5, Math.min(74.5, pos));
  } else {
    const highCeil = Math.max(yhi * 1.25, ghi * 1.45, ghi + 1);
    const ratio = Math.min(1, Math.max(0, (num - ghi) / Math.max(highCeil - ghi, 1e-6)));
    pos = 78 + ratio * 18;
  }
  return {
    norm_left_pct: 24,
    norm_width_pct: 52,
    marker_pct: Math.max(3, Math.min(97, pos)),
  };
}

function StatusDot({ code, size = "sm" }) {
  const dim = size === "md" ? "w-2.5 h-2.5" : "w-2 h-2";
  const color =
    code === "red"
      ? "bg-rose-500"
      : code === "yellow"
      ? "bg-amber-500"
      : code === "green"
      ? "bg-brand"
      : "bg-ink-muted/45";
  return <span className={`inline-block ${dim} rounded-full shrink-0 ${color}`} />;
}

function statusCardClass(code) {
  if (code === "red") {
    return "border-rose-500/30 bg-rose-500/[0.07]";
  }
  if (code === "yellow") {
    return "border-amber-500/30 bg-amber-500/[0.07]";
  }
  if (code === "green") {
    return "border-app-line bg-app-card";
  }
  return "border-app-line bg-app-subtle";
}

function RoleBadge({ role, isKk, compact = false }) {
  const isLifestyle = role === "lifestyle";
  if (isLifestyle) {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-brand-border bg-brand-soft text-brand font-medium ${
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]"
        }`}
      >
        {isKk ? "Коуч ескереді" : "Советы коуча"}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center rounded-md border border-app-line bg-app-subtle text-ink-muted font-medium ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]"
      }`}
    >
      {isKk ? "Тек дәрігерге" : "Для врача"}
    </span>
  );
}

/**
 * Наглядная визуальная шкала нормы на чистом CSS:
 * зелёный коридор референса + текущая позиция маркера.
 */
function ReferenceScaleBar({ scale, norms, statusCode, range, unit, isKk }) {
  const geom = scale || computeClientScale(null, norms);
  const pinColor =
    statusCode === "red"
      ? "bg-rose-500"
      : statusCode === "yellow"
      ? "bg-amber-500"
      : "bg-brand";

  const isUpperOnly = geom.norm_left_pct === 0;

  return (
    <div className="space-y-1 pt-1">
      <div className="relative h-2 w-full rounded-full bg-app-subtle border border-app-line/90">
        {/* Коридор референсной нормы */}
        <div
          className={`absolute top-0 bottom-0 bg-brand/20 dark:bg-brand/25 ${
            isUpperOnly
              ? "rounded-l-full border-r border-brand/45"
              : "border-x border-brand/45"
          }`}
          style={{
            left: `${geom.norm_left_pct}%`,
            width: `${geom.norm_width_pct}%`,
          }}
        />
        {/* Текущая позиция значения */}
        <span
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-app-card shadow-sm transition-all duration-300 ${pinColor}`}
          style={{ left: `${geom.marker_pct}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[10px] text-ink-muted tabular-nums">
        <span>{isUpperOnly ? "0" : isKk ? "Төмен" : "Ниже"}</span>
        <span>
          {isKk ? "Норма:" : "Норма:"} {range} {unit}
        </span>
        <span>{isKk ? "Жоғары" : "Выше"}</span>
      </div>
    </div>
  );
}

function MarkerResultRow({ m, isKk }) {
  return (
    <div
      className={`rounded-xl border p-3 space-y-1.5 ${statusCardClass(
        m.status_code
      )}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <StatusDot code={m.status_code} />
            <span className="text-xs font-semibold text-ink">{m.name}</span>
            <span className="text-[11px] text-ink-muted tabular-nums">
              ({m.code})
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap mt-1">
            <RoleBadge role={m.coach_role} isKk={isKk} compact />
            {m.status_code !== "green" && (
              <span className="text-[10px] text-ink-muted tabular-nums">
                {isKk
                  ? `қайта тексеру ~${m.retest_weeks} апта`
                  : `контроль ~${m.retest_weeks} нед.`}
              </span>
            )}
          </div>
        </div>

        <div className="text-right shrink-0 tabular-nums">
          <div className="text-sm font-bold text-ink">
            {m.value_fmt}{" "}
            <span className="text-[11px] font-normal text-ink-muted">
              {m.unit}
            </span>
          </div>
          {m.prev && (
            <div className="text-[11px] text-ink-muted">
              {isKk ? "бұрын" : "было"} {m.prev.value_fmt} {m.prev.arrow}
            </div>
          )}
        </div>
      </div>

      <ReferenceScaleBar
        scale={m.scale}
        norms={m.norms}
        statusCode={m.status_code}
        range={m.range}
        unit={m.unit}
        isKk={isKk}
      />
    </div>
  );
}

function formatSourceLabel(sourceType, isKk) {
  const mapRu = {
    pdf_text: "PDF",
    pdf_vision: "Скан PDF",
    image: "Фото",
    text: "Текст",
    demo: "Демо",
    synthetic_demo: "Демо",
  };
  const mapKk = {
    pdf_text: "PDF",
    pdf_vision: "PDF скан",
    image: "Фото",
    text: "Мәтін",
    demo: "Демо",
    synthetic_demo: "Демо",
  };
  const dict = isKk ? mapKk : mapRu;
  return dict[sourceType] || (isKk ? "Жоба" : "Черновик");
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
  targetPanelRequest,
  onClearTargetPanel,
  onProfileUpdated,
  onLabsSaved,
  showToast,
}) {
  const [lang, setLang] = useState(profile?.lang === "kk" ? "kk" : "ru");
  const [memoLang, setMemoLang] = useState(profile?.lang === "kk" ? "kk" : "ru");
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
  const [openNormalPanels, setOpenNormalPanels] = useState({});
  const [doctorBlockOpen, setDoctorBlockOpen] = useState(false);
  const [highlightedPanel, setHighlightedPanel] = useState("");
  const [showClinicalNotes, setShowClinicalNotes] = useState(false);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [memoResult, setMemoResult] = useState(null);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [addedRules, setAddedRules] = useState({});

  const fileInputRef = useRef(null);
  const reviewCardRef = useRef(null);
  const panelRefs = useRef({});
  const isKk = lang === "kk";
  const isMemoKk = memoLang === "kk";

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

  const scrollToPanel = useCallback((panelCode) => {
    if (!panelCode) return;
    if (panelCode === "doctor_checkup") {
      setDoctorBlockOpen(true);
    }
    setHighlightedPanel(panelCode);
    setTimeout(() => {
      const el = panelRefs.current[panelCode];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 80);
    setTimeout(() => {
      setHighlightedPanel((curr) => (curr === panelCode ? "" : curr));
    }, 2200);
  }, []);

  // Переход к нужной панели с карточки ML-рисков или «Фокуса дня» на Главной
  useEffect(() => {
    if (!loading && targetPanelRequest?.panel) {
      scrollToPanel(targetPanelRequest.panel);
      onClearTargetPanel?.();
    }
  }, [loading, targetPanelRequest, scrollToPanel, onClearTargetPanel]);

  const supportedCount =
    overview?.total_supported_markers ||
    overview?.markers_catalog?.length ||
    draft?.total_supported_markers ||
    draft?.markers_catalog?.length ||
    0;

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
    setMemoLang(nextLang);
    setMemoResult(null);
    try {
      await api.updateProfile({ lang: nextLang });
      onProfileUpdated?.();
    } catch {
      // Локальный язык анализов применён
    }
  }

  async function fetchDoctorMemo(targetLang) {
    setMemoLoading(true);
    setError("");
    try {
      const res = await api.generateDoctorMemo({ lang: targetLang });
      setMemoResult(res);
      setCopiedMemo(false);
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setMemoLoading(false);
    }
  }

  async function handleSwitchMemoLang(nextMemoLang) {
    if (nextMemoLang === memoLang && memoResult) return;
    hapticImpact("light");
    setMemoLang(nextMemoLang);
    if (memoResult || (overview && overview.counts?.total > 0)) {
      await fetchDoctorMemo(nextMemoLang);
    }
  }

  async function handleGenerateMemo() {
    hapticImpact("medium");
    await fetchDoctorMemo(memoLang);
    hapticNotify("success");
  }

  async function handleCopyMemo() {
    if (!memoResult?.memo) return;
    const textToCopy = `${memoResult.title}\n${memoResult.memo}\n\n${memoResult.disclaimer}`;
    try {
      await navigator.clipboard.writeText(textToCopy);
      hapticImpact("light");
      setCopiedMemo(true);
      showToast?.(isMemoKk ? "Мәтін көшірілді" : "Шпаргалка скопирована");
      setTimeout(() => setCopiedMemo(false), 2200);
    } catch {
      // Буфер обмена недоступен в окружении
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
      setMemoResult(null);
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
  const mainPanels = useMemo(
    () => (overview?.panels || []).filter((p) => !p.is_doctor_block),
    [overview]
  );
  const doctorPanel = useMemo(
    () => (overview?.panels || []).find((p) => p.is_doctor_block) || null,
    [overview]
  );
  const panelsDirectory = overview?.panels_directory || [];
  const hasSavedLabs = Boolean(overview && overview.counts?.total > 0);

  return (
    <div className="space-y-3.5 pb-6">
      {/* ВЕРХНЯЯ КРАТКАЯ СВОДКА ПО 4 ОСНОВНЫМ ЖИЗНЕННЫМ ПАНЕЛЯМ */}
      {overview?.panels_summary && overview.panels_summary.length > 0 && (
        <div className="surface-card p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-ink">
                {isKk ? "4 негізгі панель бойынша күй" : "Статус по 4 жизненным панелям"}
              </h3>
              {hasSavedLabs && (
                <span className="rounded-md bg-app-subtle border border-app-line px-2 py-0.5 text-[10px] font-medium text-ink-muted tabular-nums">
                  {isKk
                    ? `Сдано: ${overview.counts.total}`
                    : `Сдано показателей: ${overview.counts.total}`}
                </span>
              )}
            </div>
            {overview.latest_taken_at && (
              <span className="text-[11px] text-ink-muted tabular-nums">
                {isKk ? "Соңғы бланк:" : "Последний бланк:"}{" "}
                {overview.latest_taken_at}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {overview.panels_summary.map((ps) => {
              const statusText =
                ps.submitted_count === 0
                  ? isKk
                    ? "Тапсырылмаған"
                    : "Не сдавалось"
                  : ps.deviations_count > 0
                  ? isKk
                    ? `Ауытқу: ${ps.deviations_count}`
                    : `Отклонений: ${ps.deviations_count}`
                  : isKk
                  ? "Барлығы қалыпты"
                  : "Все в норме";

              return (
                <button
                  key={ps.panel}
                  type="button"
                  onClick={() => {
                    hapticImpact("light");
                    scrollToPanel(ps.panel);
                  }}
                  className={`tactile-btn text-left rounded-xl border p-2.5 space-y-1 transition ${
                    ps.status_code === "red"
                      ? "bg-rose-500/[0.07] border-rose-500/30 hover:border-rose-500/50"
                      : ps.status_code === "yellow"
                      ? "bg-amber-500/[0.07] border-amber-500/30 hover:border-amber-500/50"
                      : ps.status_code === "green"
                      ? "bg-brand-soft/65 border-brand-border hover:border-brand"
                      : "bg-app-subtle border-app-line hover:border-app-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <StatusDot code={ps.status_code} size="md" />
                    <span className="text-[10px] text-ink-muted tabular-nums">
                      {ps.submitted_count}/{ps.total_markers_count}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-ink leading-snug line-clamp-1">
                    {ps.title}
                  </div>
                  <div className="text-[11px] text-ink-secondary tabular-nums truncate">
                    {statusText}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <section className="lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start space-y-3.5 lg:space-y-0">
        {/* Левая колонка: загрузка бланка, этичное пояснение, демо-наборы и ручная проверка */}
        <div className="lg:col-span-5 space-y-3.5">
          <div className="surface-card p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {isKk ? "Зертханалық талдаулар" : "Лабораторные анализы"}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                  {isKk
                    ? `${supportedCount || "—"} көрсеткіш танылады · нормалар: ${
                        profile?.gender === "m" ? "Ер" : "Әйел"
                      }, ${profile?.age || 20} жас`
                    : `Распознаётся ${supportedCount || "—"} пок. · нормы: ${
                        profile?.gender === "m" ? "Муж." : "Жен."
                      }, ${profile?.age || 20} лет`}
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-app-subtle border border-app-line p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSwitchLang("ru")}
                  className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    !isKk
                      ? "bg-app-card text-brand border border-app-line"
                      : "text-ink-muted hover:text-ink border border-transparent"
                  }`}
                >
                  РУС
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchLang("kk")}
                  className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    isKk
                      ? "bg-app-card text-brand border border-app-line"
                      : "text-ink-muted hover:text-ink border border-transparent"
                  }`}
                >
                  ҚАЗ
                </button>
              </div>
            </div>

            {/* Спокойная этичная памятка: не нужно сдавать всё, мы не назначаем анализы */}
            <div className="sub-panel px-3 py-2.5 space-y-1 text-xs text-ink-secondary leading-relaxed">
              <div className="font-medium text-ink">
                {isKk
                  ? "Барлық көрсеткіштерді тапсыру міндетті емес"
                  : "Сдавать все показатели не нужно"}
              </div>
              <p className="text-[11px] text-ink-secondary leading-relaxed">
                {isKk
                  ? "Қолданба 0 талдаумен де толық жұмыс істейді, ал 1 дайын бланк (мысалы, ЖҚА, биохимия немесе дәрумендер) жеке бағдарды күшейтеді. MedLab дәрігердің орнына талдау тағайындамайды — тек дайын бланкілерді түсінуге көмектеседі."
                  : "Приложение полноценно работает даже с 0 анализов, а персональные ориентиры усиливаются уже после 1 любого готового бланка (ОАК, биохимии или витаминов). MedLab не назначает анализы вместо врача, а помогает разобрать уже сданные бланки."}
              </p>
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
                className="btn-primary col-span-2 rounded-xl disabled:opacity-60 py-3 px-4 text-xs"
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
                className="btn-secondary rounded-xl py-2 px-3 text-xs"
              >
                {isKk ? "Мәтінмен енгізу" : "Ввести текстом"}
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => handleLoadDemoDraft("student_deficiency")}
                  className="tactile-btn rounded-xl bg-brand-soft border border-brand-border py-2 px-2 text-xs font-semibold text-brand tabular-nums"
                >
                  Демо 1
                </button>
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => handleLoadDemoDraft("student_followup")}
                  className="btn-secondary rounded-xl py-2 px-2 text-xs tabular-nums"
                >
                  Демо 2
                </button>
              </div>
            </div>

            <p className="text-[11px] text-ink-muted leading-snug">
              {isKk
                ? "Фото мен PDF дискіге жазылмай, жедел жадта (BytesIO) өңделеді. Сақтау алдында әр санды қолмен тексересіз."
                : "Фото и PDF разбираются строго в оперативной памяти без записи на диск. Перед сохранением вы проверяете каждую цифру."}
            </p>

            {parsing && (
              <div className="sub-panel px-3 py-2 flex items-center gap-2.5 text-xs text-ink-secondary animate-fade-in">
                <MascotRabbit
                  variant="full"
                  state="thinking"
                  size={38}
                  interactive={false}
                />
                <span>
                  {isKk
                    ? "Бланк жедел жадта талдануда…"
                    : "Разбираем показатели в оперативной памяти…"}
                </span>
              </div>
            )}

            {showTextEntry && (
              <form
                onSubmit={handleTextParse}
                className="space-y-2 pt-1 animate-fade-in"
              >
                <textarea
                  rows={2}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={
                    isKk
                      ? "Мысалы: ферритин 14, магний 0,62, ТТГ 4,8, D дәрумені 18, инсулин 11"
                      : "Например: ферритин 14, магний 0,62, ТТГ 4,8, витамин D 18, инсулин 11"
                  }
                  className="input-field w-full p-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={parsing || !rawText.trim()}
                  className="btn-primary w-full rounded-xl disabled:opacity-50 py-2 text-xs"
                >
                  {isKk ? "Мәтінді тексеру" : "Проверить текст"}
                </button>
              </form>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* ЭКРАН РУЧНОЙ ПРОВЕРКИ ЦИФР */}
          {draft && (
            <div
              ref={reviewCardRef}
              className="surface-card border-brand/50 p-4 sm:p-5 space-y-3 animate-fade-in"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center rounded-md bg-brand-soft border border-brand-border px-2 py-0.5 text-[11px] font-semibold text-brand">
                    {isKk ? "Қолмен тексеру" : "Проверка значений"}
                  </span>
                  <h3 className="text-sm font-semibold text-ink mt-1.5">
                    {isKk
                      ? "Сақтау алдында сандарды тексеріңіз"
                      : "Проверьте и при необходимости исправьте цифры"}
                  </h3>
                </div>
                <span className="rounded-md bg-app-subtle border border-app-line px-2 py-0.5 text-[11px] text-ink-muted">
                  {formatSourceLabel(draft.source_type, isKk)}
                </span>
              </div>

              {draft.notice && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-xs text-amber-800 dark:text-amber-300 whitespace-pre-line">
                  {cleanUiText(draft.notice)}
                </div>
              )}

              <div className="sub-panel flex items-center justify-between gap-3 px-3 py-2">
                <label className="text-xs text-ink-secondary font-medium">
                  {isKk ? "Тапсырылған күні:" : "Дата сдачи бланка:"}
                </label>
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2.5 py-1 text-xs text-ink tabular-nums"
                />
              </div>

              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                {draftEntries.length === 0 ? (
                  <div className="sub-panel p-3 text-xs text-ink-muted text-center">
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
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink truncate">
                            <StatusDot code={statusCode} />
                            <span className="truncate">
                              {code} · {meta?.name || code}
                            </span>
                          </div>
                          <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                            {isKk ? "Норма:" : "Норма:"} {meta?.range || "—"}{" "}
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
                            className="w-20 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1 text-right text-xs font-semibold text-ink tabular-nums"
                          />
                          <span className="text-[11px] text-ink-muted w-12 truncate">
                            {meta?.unit || ""}
                          </span>
                          <button
                            type="button"
                            aria-label={isKk ? "Өшіру" : "Убрать"}
                            onClick={() => handleRemoveDraftMarker(code)}
                            className="tactile-btn rounded-lg bg-app-card hover:bg-rose-500/10 border border-app-line p-1.5 text-ink-muted hover:text-rose-500"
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

              {availableToAdd.length > 0 && (
                <div className="sub-panel p-2.5 space-y-2">
                  <div className="text-xs font-medium text-ink-secondary">
                    {isKk
                      ? "Көрсеткішті қолмен қосу:"
                      : "Добавить показатель из справочника:"}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={addCode}
                      onChange={(e) => setAddCode(e.target.value)}
                      className="flex-1 min-w-0 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1.5 text-xs text-ink"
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
                      className="w-20 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1.5 text-xs text-ink tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualMarker}
                      className="tactile-btn rounded-lg bg-app-card hover:bg-app-elevated border border-app-line px-2.5 py-1.5 text-xs font-semibold text-brand shrink-0"
                    >
                      {isKk ? "Қосу" : "Добавить"}
                    </button>
                  </div>
                </div>
              )}

              {Array.isArray(draft.extra_markers) &&
                draft.extra_markers.length > 0 && (
                  <div className="sub-panel p-2.5 space-y-1">
                    <div className="text-xs font-semibold text-ink">
                      {isKk
                        ? "Бланктегі қосымша көрсеткіштер:"
                        : "Дополнительные строки из бланка:"}
                    </div>
                    {draft.extra_markers.map((ex, i) => (
                      <div
                        key={i}
                        className="text-xs text-ink-secondary tabular-nums"
                      >
                        • {ex.name}:{" "}
                        <span className="font-medium text-ink">{ex.value}</span>
                      </div>
                    ))}
                  </div>
                )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmSave}
                  className="btn-primary flex-1 rounded-xl disabled:opacity-60 py-2.5 px-3 text-xs"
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
                  className="btn-secondary rounded-xl py-2.5 px-3.5 text-xs"
                >
                  {isKk ? "Болдырмау" : "Отмена"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Правая колонка: этичный онбординг (если 0 бланков) ИЛИ 4+1 панели, динамика и 4-блочная шпаргалка */}
        <div className="lg:col-span-7 space-y-3.5">
          {loading ? (
            <div className="surface-card p-6 text-center text-xs text-ink-muted">
              {isKk
                ? "Талдау тарихы жүктелуде…"
                : "Загрузка сохранённых результатов…"}
            </div>
          ) : !hasSavedLabs ? (
            <div className="space-y-3.5">
              {/* Этичный онбординг при 0 сохранённых анализах */}
              <div className="surface-card p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                  <div className="shrink-0">
                    <MascotRabbit
                      variant="full"
                      state={parsing ? "thinking" : "idle"}
                      size={68}
                    />
                  </div>
                  <div className="space-y-1.5 text-center sm:text-left">
                    <h3 className="text-sm font-semibold text-ink">
                      {isKk
                        ? "Сақталған талдаулар әзірге жоқ — бұл қалыпты"
                        : "Сохранённых анализов пока нет — и это нормально"}
                    </h3>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {isKk
                        ? "Қолданбаны пайдалану үшін арнайы зертханаға барудың қажеті жоқ. Қолыңызда дайын бланк пайда болғанда ғана жүктеңіз."
                        : "Специально идти в лабораторию ради приложения не нужно. Загружайте бланки только тогда, когда они уже есть у вас на руках."}
                    </p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-2.5">
                  <div className="sub-panel p-3 space-y-1">
                    <div className="text-xs font-semibold text-ink">
                      {isKk ? "0 талдаумен жұмыс істейді" : "Работает с 0 анализов"}
                    </div>
                    <p className="text-[11px] text-ink-secondary leading-relaxed">
                      {isKk
                        ? "Әдеттер сақинасы, фокус таймері, NHANES тәуекел бағалауы және Коуч қазірдің өзінде ашық."
                        : "Кольца привычек, таймер фокуса, оценка рисков NHANES и Коуч уже доступны в полном объёме."}
                    </p>
                  </div>

                  <div className="sub-panel p-3 space-y-1">
                    <div className="text-xs font-semibold text-ink">
                      {isKk ? "1 бланк жеткілікті" : "Достаточно 1 бланка"}
                    </div>
                    <p className="text-[11px] text-ink-secondary leading-relaxed">
                      {isKk
                        ? "Кез келген 1 дайын нәтиже (ЖҚА, базалық биохимия не дәрумендер) кеңестерді дәлірек етеді."
                        : "Уже после одного любого бланка (ОАК, биохимии или витаминов) подсказки режима станут точнее."}
                    </p>
                  </div>

                  <div className="sub-panel p-3 space-y-1">
                    <div className="text-xs font-semibold text-ink">
                      {isKk ? "Дәрігерді алмастырмайды" : "Без назначения тестов"}
                    </div>
                    <p className="text-[11px] text-ink-secondary leading-relaxed">
                      {isKk
                        ? "MedLab талдау тағайындамайды, тек дайын сандарды жүйелеп, дәрігерге сұрақтар дайындайды."
                        : "MedLab не выписывает направления вместо врача, а помогает спокойно разобрать готовые цифры."}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ознакомительный обзор 4+1 панелей при переходе с Главной / ML-рисков */}
              <div className="surface-card p-4 sm:p-5 space-y-2.5">
                <div className="text-xs font-semibold text-ink">
                  {isKk
                    ? "Бланк жүктелгенде көрсеткіштер қалай топтастырылады"
                    : "Как группируются показатели после загрузки бланка"}
                </div>
                <div className="space-y-2">
                  {panelsDirectory.map((pd) => (
                    <div
                      key={pd.panel}
                      ref={(el) => {
                        panelRefs.current[pd.panel] = el;
                      }}
                      className={`sub-panel p-3 flex items-start justify-between gap-3 transition ${
                        highlightedPanel === pd.panel
                          ? "ring-2 ring-brand border-brand"
                          : ""
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-ink">
                          {pd.title}
                        </div>
                        <div className="text-[11px] text-ink-muted leading-snug">
                          {pd.subtitle}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-app-card border border-app-line px-2 py-0.5 text-[11px] text-ink-secondary tabular-nums">
                        {pd.markers.length} {isKk ? "көрс." : "пок."}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* 4 ВИДИМЫЕ ЖИЗНЕННЫЕ ПАНЕЛИ */}
              <div className="space-y-3">
                {mainPanels.map((pnl) => {
                  const isHighlighted = highlightedPanel === pnl.panel;
                  const collapseNormalsByDefault =
                    pnl.deviations_count > 0 && pnl.normals_count > 2;
                  const normalsVisible = collapseNormalsByDefault
                    ? Boolean(openNormalPanels[pnl.panel])
                    : true;

                  return (
                    <div
                      key={pnl.panel}
                      ref={(el) => {
                        panelRefs.current[pnl.panel] = el;
                      }}
                      className={`surface-card p-4 sm:p-5 space-y-3 transition ${
                        isHighlighted ? "ring-2 ring-brand border-brand" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <StatusDot code={pnl.status_code} size="md" />
                            <h3 className="text-sm font-semibold text-ink">
                              {pnl.title}
                            </h3>
                          </div>
                          {pnl.subtitle && (
                            <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                              {pnl.subtitle}
                            </p>
                          )}
                        </div>

                        <span className="shrink-0 rounded-lg bg-app-subtle border border-app-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary tabular-nums">
                          {pnl.submitted_count === 0
                            ? isKk
                              ? "0 тапсырылды"
                              : "0 сдано"
                            : pnl.deviations_count > 0
                            ? isKk
                              ? `Ауытқу: ${pnl.deviations_count}`
                              : `Отклонений: ${pnl.deviations_count}`
                            : isKk
                            ? `Қалыпты · ${pnl.normals_count}`
                            : `В норме · ${pnl.normals_count}`}
                        </span>
                      </div>

                      {pnl.submitted_count === 0 ? (
                        <div className="sub-panel px-3 py-2.5 text-xs text-ink-muted leading-snug">
                          {isKk
                            ? "Бұл панельден әзірге көрсеткіштер енгізілмеген — арнайы тапсыру міндетті емес."
                            : "Показатели из этой панели пока не загружались — сдавать их специально не требуется."}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {pnl.deviations.map((m) => (
                            <MarkerResultRow key={m.code} m={m} isKk={isKk} />
                          ))}

                          {pnl.normals_count > 0 && collapseNormalsByDefault && (
                            <button
                              type="button"
                              onClick={() => {
                                hapticImpact("light");
                                setOpenNormalPanels((prev) => ({
                                  ...prev,
                                  [pnl.panel]: !prev[pnl.panel],
                                }));
                              }}
                              className="tactile-btn w-full text-left rounded-xl bg-app-subtle hover:bg-app-elevated border border-app-line px-3 py-2 text-xs font-medium text-brand flex items-center justify-between"
                            >
                              <span>
                                {normalsVisible
                                  ? isKk
                                    ? "Қалыпты көрсеткіштерді жасыру"
                                    : "Свернуть показатели в норме"
                                  : isKk
                                  ? "Қалыпты көрсеткіштерді ашу"
                                  : "Показать показатели в норме"}
                              </span>
                              <span className="text-[11px] text-ink-muted tabular-nums">
                                {pnl.normals_count}
                              </span>
                            </button>
                          )}

                          {normalsVisible &&
                            pnl.normals.map((m) => (
                              <MarkerResultRow key={m.code} m={m} isKk={isKk} />
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* 5-Й СВЁРНУТЫЙ ПО УМОЛЧАНИЮ БЛОК: БАЗОВЫЙ ЧЕКАП (ДЛЯ ВРАЧА) */}
                {doctorPanel && (
                  <div
                    ref={(el) => {
                      panelRefs.current[doctorPanel.panel] = el;
                    }}
                    className={`surface-card p-4 sm:p-5 space-y-3 transition ${
                      highlightedPanel === doctorPanel.panel
                        ? "ring-2 ring-brand border-brand"
                        : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        hapticImpact("light");
                        setDoctorBlockOpen((v) => !v);
                      }}
                      className="w-full text-left flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusDot code={doctorPanel.status_code} size="md" />
                          <h3 className="text-sm font-semibold text-ink">
                            {doctorPanel.title}
                          </h3>
                          <RoleBadge role="clinical_only" isKk={isKk} compact />
                        </div>
                        <p className="text-[11px] text-ink-muted leading-snug">
                          {doctorPanel.subtitle}
                        </p>
                      </div>

                      <div className="shrink-0 flex items-center gap-2">
                        <span className="rounded-lg bg-app-subtle border border-app-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary tabular-nums">
                          {doctorPanel.submitted_count === 0
                            ? isKk
                              ? "0 тапсырылды"
                              : "0 сдано"
                            : doctorPanel.deviations_count > 0
                            ? isKk
                              ? `Ауытқу: ${doctorPanel.deviations_count}`
                              : `Отклонений: ${doctorPanel.deviations_count}`
                            : isKk
                            ? `Қалыпты · ${doctorPanel.normals_count}`
                            : `Сдано: ${doctorPanel.submitted_count}`}
                        </span>
                        <span className="rounded-lg bg-app-subtle border border-app-line px-2 py-1 text-xs text-ink-secondary">
                          {doctorBlockOpen
                            ? isKk
                              ? "Жасыру"
                              : "Скрыть"
                            : isKk
                            ? "Ашу"
                            : "Открыть"}
                        </span>
                      </div>
                    </button>

                    {doctorBlockOpen && (
                      <div className="pt-2 border-t border-app-line space-y-2 animate-fade-in">
                        <p className="text-[11px] text-ink-muted leading-relaxed">
                          {isKk
                            ? "Бұл клиникалық көрсеткіштер Коучтың тұрмыстық кеңестерімен түзетілмейді. Ауытқу болған жағдайда олар «Дәрігерге шпаргалка» құжатына енгізіледі."
                            : "Эти показатели оцениваются врачом очно: Коуч не пытается корректировать их привычками или едой, а при отклонениях включает их в «Шпаргалку врачу»."}
                        </p>

                        {doctorPanel.submitted_count === 0 ? (
                          <div className="sub-panel px-3 py-2.5 text-xs text-ink-muted">
                            {isKk
                              ? "Бұл блоктан көрсеткіштер әзірге сақталмаған."
                              : "Показатели из клинического блока пока не загружались."}
                          </div>
                        ) : (
                          <>
                            {doctorPanel.deviations.map((m) => (
                              <MarkerResultRow key={m.code} m={m} isKk={isKk} />
                            ))}
                            {doctorPanel.normals.map((m) => (
                              <MarkerResultRow key={m.code} m={m} isKk={isKk} />
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* СВЯЗЬ С КОУЧЕМ (только lifestyle-правила) */}
              {Array.isArray(overview.coach_rules) &&
                overview.coach_rules.length > 0 && (
                  <div className="surface-card p-4 sm:p-5 space-y-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        {isKk
                          ? "Күнделікті режим мен Коучқа бағдар"
                          : "Что учтено в режиме дня и Коуче"}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        {isKk
                          ? "Тек өмір салтымен реттелетін көрсеткіштер ескеріледі"
                          : "Только показатели образа жизни (без клинических проб для врача)"}
                      </p>
                    </div>

                    <div className="space-y-2">
                      {overview.coach_rules.map((rule) => (
                        <div key={rule.code} className="sub-panel p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">
                              {cleanUiText(rule.title, {
                                preserveNewlines: false,
                              })}
                            </span>
                            <span className="rounded bg-app-card border border-app-line px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary tabular-nums">
                              {rule.markers}
                            </span>
                          </div>
                          <p className="text-xs text-ink-secondary leading-snug">
                            {cleanUiText(rule.detail, {
                              preserveNewlines: false,
                            })}
                          </p>
                          {rule.suggested_order && (
                            <button
                              type="button"
                              disabled={Boolean(addedRules[rule.code])}
                              onClick={() => handleAddOrderFromRule(rule)}
                              className={`tactile-btn rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                                addedRules[rule.code]
                                  ? "bg-brand-soft border-brand-border text-brand"
                                  : "bg-app-card hover:bg-app-elevated border-app-line text-brand"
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

              {/* ДИНАМИКА «БЫЛО / СТАЛО» */}
              {Array.isArray(overview.before_after) &&
                overview.before_after.length > 0 && (
                  <div className="surface-card p-4 sm:p-5 space-y-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        {isKk ? "Болды / Қазір" : "Было / Стало"}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        {isKk
                          ? "Соңғы екі бланк күні бойынша өзгерістер"
                          : "Сравнение двух последних дат сдачи по показателям"}
                      </p>
                    </div>

                    <div className="space-y-2">
                      {overview.before_after.map((item) => (
                        <div
                          key={item.code}
                          className="sub-panel p-3 flex items-center justify-between gap-2 tabular-nums"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink truncate">
                              {item.name}{" "}
                              <span className="text-[11px] font-normal text-ink-muted">
                                ({item.unit})
                              </span>
                            </div>
                            <div className="text-[11px] text-ink-muted">
                              {item.prev_date} → {item.curr_date}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                              <StatusDot code={item.prev_status_code} />
                              <span>{item.prev_value_fmt}</span>
                              <span className="text-ink-muted">→</span>
                              <StatusDot code={item.curr_status_code} />
                              <span>{item.curr_value_fmt}</span>
                              <span className="text-ink-muted">{item.arrow}</span>
                            </div>
                            <div
                              className={`text-[11px] font-medium ${
                                item.improved
                                  ? "text-brand"
                                  : "text-amber-700 dark:text-amber-400"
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

              {/* НОВАЯ СТРУКТУРИРОВАННАЯ «ШПАРГАЛКА ВРАЧУ» ИЗ 4 БЛОКОВ */}
              <div className="surface-card p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      {isMemoKk ? "Дәрігерге шпаргалка" : "Шпаргалка врачу"}
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {isMemoKk
                        ? "4 блок: барлық ауытқулар, динамика, 14 күндік режим және терапевтке сұрақтар"
                        : "4 блока: все отклонения, динамика, сводка режима за 14 дней и вопросы терапевту"}
                    </p>
                  </div>

                  {/* Прямое переключение RU / ҚАЗ на карточке шпаргалки */}
                  <div className="inline-flex rounded-xl bg-app-subtle border border-app-line p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSwitchMemoLang("ru")}
                      className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        !isMemoKk
                          ? "bg-app-card text-brand border border-app-line"
                          : "text-ink-muted hover:text-ink border border-transparent"
                      }`}
                    >
                      РУС
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMemoLang("kk")}
                      className={`tactile-btn rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        isMemoKk
                          ? "bg-app-card text-brand border border-app-line"
                          : "text-ink-muted hover:text-ink border border-transparent"
                      }`}
                    >
                      ҚАЗ
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={memoLoading}
                    onClick={handleGenerateMemo}
                    className="btn-primary flex-1 rounded-xl disabled:opacity-60 py-2.5 px-4 text-xs"
                  >
                    {memoLoading
                      ? isMemoKk
                        ? "Дайындалуда…"
                        : "Формирование…"
                      : memoResult
                      ? isMemoKk
                        ? "Жаңарту"
                        : "Обновить шпаргалку"
                      : isMemoKk
                      ? "Шпаргалка құру"
                      : "Собрать шпаргалку"}
                  </button>

                  {memoResult && (
                    <button
                      type="button"
                      onClick={handleCopyMemo}
                      className={`tactile-btn rounded-xl border px-3.5 py-2.5 text-xs font-semibold shrink-0 ${
                        copiedMemo
                          ? "bg-brand-soft border-brand-border text-brand"
                          : "bg-app-subtle hover:bg-app-elevated border-app-line text-ink"
                      }`}
                    >
                      {copiedMemo
                        ? isMemoKk
                          ? "Көшірілді"
                          : "Скопировано"
                        : isMemoKk
                        ? "Көшіру"
                        : "Скопировать"}
                    </button>
                  )}
                </div>

                {memoResult && (
                  <div className="space-y-2.5 pt-1 animate-fade-in">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted tabular-nums px-0.5">
                      <span className="font-semibold text-brand">
                        {memoResult.title}
                      </span>
                      <span>{memoResult.patient_line}</span>
                    </div>

                    {Array.isArray(memoResult.blocks) &&
                    memoResult.blocks.length > 0 ? (
                      <div className="space-y-2.5">
                        {memoResult.blocks.map((block) => {
                          if (block.id === "deviations") {
                            return (
                              <div
                                key={block.id}
                                className="sub-panel p-3 space-y-2"
                              >
                                <div className="text-xs font-semibold text-ink">
                                  {block.title}
                                </div>
                                {block.items.length === 0 ? (
                                  <p className="text-xs text-ink-secondary">
                                    {block.empty_note}
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {block.items.map((it) => (
                                      <div
                                        key={it.code}
                                        className="rounded-lg bg-app-card border border-app-line px-2.5 py-2 flex items-center justify-between gap-2 text-xs tabular-nums"
                                      >
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-1.5">
                                            <StatusDot code={it.status_code} />
                                            <span className="font-semibold text-ink truncate">
                                              {it.name} ({it.code})
                                            </span>
                                          </div>
                                          <div className="text-[11px] text-ink-muted mt-0.5">
                                            {isMemoKk ? "Норма:" : "Норма:"}{" "}
                                            {it.range} {it.unit} ·{" "}
                                            {it.panel_title}
                                          </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                          <div className="font-bold text-ink">
                                            {it.value_fmt} {it.unit}
                                          </div>
                                          <div className="text-[10px] text-ink-secondary">
                                            {it.direction_label}
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (block.id === "before_after") {
                            return (
                              <div
                                key={block.id}
                                className="sub-panel p-3 space-y-2"
                              >
                                <div className="text-xs font-semibold text-ink">
                                  {block.title}
                                </div>
                                {!block.has_multiple_blanks ||
                                block.items.length === 0 ? (
                                  <p className="text-xs text-ink-secondary leading-snug">
                                    {block.empty_note}
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {block.items.map((it) => (
                                      <div
                                        key={it.code}
                                        className="rounded-lg bg-app-card border border-app-line px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs tabular-nums"
                                      >
                                        <div className="min-w-0 truncate">
                                          <span className="font-medium text-ink">
                                            {it.name}
                                          </span>{" "}
                                          <span className="text-[11px] text-ink-muted">
                                            ({it.prev_date} → {it.curr_date})
                                          </span>
                                        </div>
                                        <div className="shrink-0 font-semibold text-ink">
                                          {it.prev_value_fmt} →{" "}
                                          {it.curr_value_fmt} {it.unit}{" "}
                                          <span
                                            className={`text-[11px] font-medium ${
                                              it.improved
                                                ? "text-brand"
                                                : "text-amber-700 dark:text-amber-400"
                                            }`}
                                          >
                                            ({it.delta_fmt})
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (block.id === "regime_14d") {
                            const m = block.metrics || {};
                            return (
                              <div
                                key={block.id}
                                className="sub-panel p-3 space-y-2"
                              >
                                <div className="text-xs font-semibold text-ink">
                                  {block.title}
                                </div>
                                <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
                                  <div className="rounded-lg bg-app-card border border-app-line p-2">
                                    <div className="text-xs font-bold text-ink">
                                      {m.avg_sleep_hours != null
                                        ? `${m.avg_sleep_hours} ${
                                            isMemoKk ? "сағ" : "ч"
                                          }`
                                        : "—"}
                                    </div>
                                    <div className="text-[10px] text-ink-muted mt-0.5">
                                      {isMemoKk ? "Орташа ұйқы" : "Средний сон"}
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-app-card border border-app-line p-2">
                                    <div className="text-xs font-bold text-ink">
                                      {m.avg_stress_level != null
                                        ? `${m.avg_stress_level}/5`
                                        : "—"}
                                    </div>
                                    <div className="text-[10px] text-ink-muted mt-0.5">
                                      {isMemoKk ? "Стресс" : "Стресс"}
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-app-card border border-app-line p-2">
                                    <div className="text-xs font-bold text-brand">
                                      {m.orders_adherence_pct != null
                                        ? `${m.orders_adherence_pct}%`
                                        : "—"}
                                    </div>
                                    <div className="text-[10px] text-ink-muted mt-0.5">
                                      {isMemoKk
                                        ? "Тағайындаулар"
                                        : "Назначения"}
                                    </div>
                                  </div>
                                </div>
                                {Array.isArray(block.lines) && (
                                  <div className="space-y-0.5 text-[11px] text-ink-secondary tabular-nums pt-0.5">
                                    {block.lines.map((ln, idx) => (
                                      <div key={idx}>• {ln}</div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (block.id === "questions") {
                            return (
                              <div
                                key={block.id}
                                className="sub-panel p-3 space-y-2"
                              >
                                <div className="text-xs font-semibold text-ink">
                                  {block.title}
                                </div>
                                <ul className="space-y-1.5 text-xs text-ink-secondary leading-relaxed">
                                  {block.items.map((q, idx) => (
                                    <li key={idx} className="flex gap-2">
                                      <span className="text-brand font-semibold tabular-nums shrink-0">
                                        {idx + 1}.
                                      </span>
                                      <span>{q}</span>
                                    </li>
                                  ))}
                                </ul>
                                {block.specialist && (
                                  <div className="pt-2 border-t border-app-line flex items-center justify-between gap-2 text-xs">
                                    <span className="text-ink-muted">
                                      {isMemoKk
                                        ? "Бейінді дәрігер:"
                                        : "Профильный специалист:"}
                                    </span>
                                    <span className="font-semibold text-brand text-right">
                                      {block.specialist}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return null;
                        })}
                      </div>
                    ) : (
                      <div className="sub-panel p-3.5 text-xs text-ink whitespace-pre-line leading-relaxed tabular-nums">
                        {memoResult.memo}
                      </div>
                    )}

                    <div className="text-[11px] text-ink-muted leading-snug">
                      {memoResult.disclaimer}
                    </div>
                  </div>
                )}

                {overview.clinical_summary?.explanation && (
                  <div className="pt-2 border-t border-app-line space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-ink-secondary">
                        {isKk
                          ? "Физиологиялық анықтама мен дереккөздер"
                          : "Справочный разбор и источники"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowClinicalNotes((v) => !v)}
                        className="btn-secondary rounded-lg px-2.5 py-1 text-xs shrink-0"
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
                      <div className="sub-panel p-3 space-y-2 text-xs text-ink-secondary leading-relaxed animate-fade-in">
                        <p>{overview.clinical_summary.explanation}</p>
                        {overview.clinical_summary.connections && (
                          <p>
                            <strong className="font-semibold text-ink">
                              {isKk
                                ? "Көрсеткіштер байланысы: "
                                : "Взаимосвязи: "}
                            </strong>
                            {overview.clinical_summary.connections}
                          </p>
                        )}
                        {overview.clinical_summary.specialist && (
                          <p>
                            <strong className="font-semibold text-ink">
                              {isKk ? "Қай дәрігерге: " : "Профильный врач: "}
                            </strong>
                            {overview.clinical_summary.specialist}
                          </p>
                        )}
                        {overview.clinical_summary.sources && (
                          <div className="pt-1.5 border-t border-app-line text-[11px] text-ink-muted whitespace-pre-line">
                            {overview.clinical_summary.sources}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-ink-muted leading-snug">
                  {cleanUiText(overview.disclaimer, {
                    preserveNewlines: false,
                  })}
                </p>
              </div>
            </>
          )}
        </div>
      </section>

      {/* НЕБРОСКАЯ ПОЛУПРОЗРАЧНАЯ МИНИ-КНОПКА СПРАВОЧНИКА ВСЕХ РАСПОЗНАВАЕМЫХ МАРКЕРОВ */}
      {panelsDirectory.length > 0 && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              setShowCatalogModal(true);
            }}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-full bg-app-card/65 hover:bg-app-card border border-app-line/75 px-3.5 py-1.5 text-[11px] text-ink-muted hover:text-ink opacity-80 hover:opacity-100 tabular-nums"
          >
            <span>
              {isKk
                ? `Танылатын көрсеткіштер анықтамалығы (${supportedCount})`
                : `Список распознаваемых маркеров (${supportedCount})`}
            </span>
          </button>
        </div>
      )}

      {/* МОДАЛЬНОЕ ОКНО ПОЛНОГО СПРАВОЧНИКА МАРКЕРОВ (4+1 ПАНЕЛИ + МЕТКИ КОУЧ / ВРАЧ) */}
      {showCatalogModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCatalogModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full sm:max-w-2xl max-h-[86vh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden animate-sheet-up"
          >
            <div className="p-4 sm:p-5 border-b border-app-line flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-ink tabular-nums">
                  {isKk
                    ? `Барлық танылатын көрсеткіштер (${supportedCount})`
                    : `Все распознаваемые показатели (${supportedCount})`}
                </h3>
                <p className="text-xs text-ink-muted leading-snug">
                  {isKk
                    ? "Барлығын тапсырудың қажеті жоқ — дайын бланкідегі бар жолдар ғана автоматты түрде оқылады."
                    : "Сдавать весь список не нужно — система распознаёт любые строки, которые встретятся в вашем готовом бланке."}
                </p>
              </div>
              <button
                type="button"
                aria-label={isKk ? "Жабу" : "Закрыть"}
                onClick={() => setShowCatalogModal(false)}
                className="btn-secondary rounded-lg px-2.5 py-1 text-xs shrink-0"
              >
                {isKk ? "Жабу" : "Закрыть"}
              </button>
            </div>

            {/* Легенда ролей маркеров */}
            <div className="px-4 sm:px-5 py-2.5 bg-app-subtle border-b border-app-line flex flex-wrap items-center gap-3 text-[11px] text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <RoleBadge role="lifestyle" isKk={isKk} compact />
                <span>
                  {isKk
                    ? "— әдеттер мен ас мәзіріне енеді + шпаргалка"
                    : "— учитывается в советах Коуча и шпаргалке"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <RoleBadge role="clinical_only" isKk={isKk} compact />
                <span>
                  {isKk
                    ? "— тек «Дәрігерге шпаргалкаға» енеді"
                    : "— идёт только в «Шпаргалку врачу»"}
                </span>
              </span>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {panelsDirectory.map((pd) => (
                <div key={pd.panel} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        {pd.title}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {pd.subtitle}
                      </div>
                    </div>
                    <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                      {pd.markers.length}
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {pd.markers.map((m) => (
                      <div
                        key={m.code}
                        className="sub-panel px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-ink truncate">
                            {m.is_submitted && <StatusDot code="green" />}
                            <span className="truncate">{m.name}</span>
                            <span className="text-[10px] text-ink-muted tabular-nums">
                              ({m.code})
                            </span>
                          </div>
                          <div className="text-[10px] text-ink-muted tabular-nums mt-0.5">
                            {isKk ? "Норма:" : "Норма:"} {m.range} {m.unit}
                          </div>
                        </div>
                        <div className="shrink-0">
                          <RoleBadge
                            role={m.coach_role}
                            isKk={isKk}
                            compact
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
