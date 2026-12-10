import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api.js";
import { cleanUiText } from "../lib/cleanText.js";
import { hapticImpact, hapticNotify } from "../lib/telegram.js";
import {
  BookCatalogIcon,
  ChartRiskIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardMedIcon,
  CloseIcon,
  CopyIcon,
  DoctorCheckupIcon,
  FileTextIcon,
  InfoIcon,
  PanelEnergyIcon,
  PanelImmunityIcon,
  PanelMetabolismIcon,
  PanelSleepThyroidIcon,
  PlusIcon,
  SparkRuleIcon,
  TimerIcon,
  TrendCompareIcon,
  UploadBlankIcon,
} from "./Icons.jsx";
import MlRisksCard from "./MlRisksCard.jsx";

const PANEL_ICONS = {
  energy_iron: PanelEnergyIcon,
  sleep_stress_thyroid: PanelSleepThyroidIcon,
  metabolism_nutrition: PanelMetabolismIcon,
  immunity_recovery: PanelImmunityIcon,
  doctor_checkup: DoctorCheckupIcon,
};

const PANEL_ESSENCE_FALLBACK = {
  energy_iron: {
    ru: "кислород и тонус",
    kk: "оттегі мен сергектік",
  },
  sleep_stress_thyroid: {
    ru: "восстановление и гормоны",
    kk: "тынығу мен гормондар",
  },
  metabolism_nutrition: {
    ru: "сахар и липиды",
    kk: "қант пен липидтер",
  },
  immunity_recovery: {
    ru: "защита и мышцы",
    kk: "қорғаныс пен бұлшықет",
  },
  doctor_checkup: {
    ru: "печень и почки",
    kk: "бауыр мен бүйрек",
  },
};

const FALLBACK_SOURCES = [
  {
    id: "tietz",
    title: "Tietz Fundamentals of Clinical Chemistry and Molecular Diagnostics",
    scope:
      "Взрослые референсы 18–50 лет: биохимия, ферменты, липиды, белковый обмен, электролиты и гормоны",
  },
  {
    id: "henrys",
    title: "Henry's Clinical Diagnosis and Management by Laboratory Methods",
    scope:
      "Общий анализ крови, эритроцитарные индексы, лейкоциты, тромбоциты и СОЭ (взрослые до 50 лет)",
  },
  {
    id: "medlineplus",
    title: "NIH MedlinePlus — Laboratory Tests (medlineplus.gov/lab-tests)",
    scope: "Клинико-лабораторный справочник Национальной медицинской библиотеки США",
  },
  {
    id: "who",
    title: "Всемирная организация здравоохранения (WHO, who.int)",
    scope: "Критерии гемоглобина (2024), запасов ферритина (2020) и гликемии натощак у взрослых",
  },
  {
    id: "mz_rk",
    title: "Клинические протоколы диагностики и лечения МЗ РК",
    scope: "Профильные протоколы для взрослого населения Республики Казахстан",
  },
];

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
      const ratio = Math.min(
        1,
        Math.max(0, (num - ghi) / Math.max(highCeil - ghi, 1e-6))
      );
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
    const ratio = Math.min(
      1,
      Math.max(0, (num - ghi) / Math.max(highCeil - ghi, 1e-6))
    );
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
  return (
    <span className={`inline-block ${dim} rounded-full shrink-0 ${color}`} />
  );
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
        className={`static-pill border border-brand-border bg-brand-soft text-brand font-medium ${
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]"
        }`}
      >
        {isKk ? "ЖИ-Ассистент ескереді" : "ИИ-Ассистент"}
      </span>
    );
  }
  return (
    <span
      className={`static-pill border border-app-line bg-app-subtle text-ink-muted font-medium ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]"
      }`}
    >
      {isKk ? "Тек дәрігерге" : "Для врача"}
    </span>
  );
}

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
      <div className="relative h-2 w-full rounded-full bg-app-subtle border border-app-line">
        <div
          className={`absolute top-0 bottom-0 bg-brand-soft ${
            isUpperOnly
              ? "rounded-l-full border-r border-brand-border"
              : "border-x border-brand-border"
          }`}
          style={{
            left: `${geom.norm_left_pct}%`,
            width: `${geom.norm_width_pct}%`,
          }}
        />
        <span
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-app-card shadow-sm transition-all duration-300 ${pinColor}`}
          style={{ left: `${geom.marker_pct}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-1 text-[10px] text-ink-muted tabular-nums">
        <span>{isUpperOnly ? "0" : isKk ? "Төмен" : "Ниже"}</span>
        <span className="text-center">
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
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <StatusDot code={m.status_code} />
            <span className="text-xs font-semibold text-ink whitespace-normal break-words leading-snug">
              {m.name}
            </span>
            <span className="text-[11px] text-ink-muted tabular-nums">
              ({m.code})
            </span>
          </div>
          {m.short_desc && (
            <p className="text-[11px] text-ink-secondary leading-snug mt-0.5 whitespace-normal break-words">
              {m.short_desc}
            </p>
          )}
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
  mlData,
  onRefreshMl,
  targetPanelRequest,
  onClearTargetPanel,
  onProfileUpdated,
  onLabsSaved,
  showToast,
}) {
  const [lang, setLang] = useState(profile?.lang === "kk" ? "kk" : "ru");
  const [loading, setLoading] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingRetest, setSavingRetest] = useState(false);
  const [error, setError] = useState("");

  const [overview, setOverview] = useState(null);
  const [draft, setDraft] = useState(null);
  const [draftDate, setDraftDate] = useState("");
  const [draftInputs, setDraftInputs] = useState({});
  const [addCode, setAddCode] = useState("");
  const [addValue, setAddValue] = useState("");

  const [showTextEntry, setShowTextEntry] = useState(false);
  const [rawText, setRawText] = useState("");
  const [activeLifePanel, setActiveLifePanel] = useState("");
  const [activeExtraDrawer, setActiveExtraDrawer] = useState(""); // "doctor" | "coach" | "before_after" | ""
  const [highlightedPanel, setHighlightedPanel] = useState("");
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [addedRules, setAddedRules] = useState({});

  // Retest Tracker UI state
  const [showRetestCycleTip, setShowRetestCycleTip] = useState(false);
  const [showRetestClinicalTip, setShowRetestClinicalTip] = useState(false);
  const [editingRetestCode, setEditingRetestCode] = useState(""); // "ALL" | marker_code | ""
  const [retestDateInput, setRetestDateInput] = useState("");
  const [copiedSummary, setCopiedSummary] = useState(false);

  const fileInputRef = useRef(null);
  const reviewCardRef = useRef(null);
  const panelRefs = useRef({});
  const expandedPanelRef = useRef(null);
  const extraDrawerRef = useRef(null);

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

  // Закрытие модалки 37 маркеров по Esc и блокировка скролла фона
  useEffect(() => {
    if (!showCatalogModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setShowCatalogModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showCatalogModal]);

  const focusPanel = useCallback((panelCode) => {
    if (!panelCode) return;
    if (panelCode === "doctor_checkup") {
      setActiveExtraDrawer("doctor");
      setHighlightedPanel("doctor_checkup");
      setTimeout(() => {
        extraDrawerRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 90);
    } else {
      setActiveLifePanel(panelCode);
      setHighlightedPanel(panelCode);
      setTimeout(() => {
        const el = panelRefs.current[panelCode] || expandedPanelRef.current;
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }, 90);
    }
    setTimeout(() => {
      setHighlightedPanel((curr) => (curr === panelCode ? "" : curr));
    }, 2200);
  }, []);

  // Переход к нужной панели с карточки ML-рисков или «Ориентира на сегодня» на Главной
  useEffect(() => {
    if (!loading && targetPanelRequest?.panel) {
      focusPanel(targetPanelRequest.panel);
      onClearTargetPanel?.();
    }
  }, [loading, targetPanelRequest, focusPanel, onClearTargetPanel]);

  const supportedCount =
    overview?.total_supported_markers ||
    overview?.markers_catalog?.length ||
    draft?.total_supported_markers ||
    draft?.markers_catalog?.length ||
    37;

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
    try {
      await api.updateProfile({ lang: nextLang });
      onProfileUpdated?.();
    } catch {
      // Локальный язык применён
    }
  }

  async function handleSaveRetestDate(e) {
    e?.preventDefault();
    if (!retestDateInput || savingRetest) return;
    hapticImpact("medium");
    setSavingRetest(true);
    setError("");
    try {
      const res = await api.setRetestDate({
        marker_code: editingRetestCode || "ALL",
        doctor_retest_date: retestDateInput,
        lang,
      });
      if (res.overview) setOverview(res.overview);
      setEditingRetestCode("");
      setRetestDateInput("");
      hapticNotify("success");
      showToast?.("Дата контрольной пересдачи обновлена");
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setSavingRetest(false);
    }
  }

  async function handleResetRetestDate(markerCode = "ALL") {
    if (savingRetest) return;
    hapticImpact("light");
    setSavingRetest(true);
    setError("");
    try {
      const res = await api.resetRetestDate(markerCode, lang);
      if (res.overview) setOverview(res.overview);
      setEditingRetestCode("");
      setRetestDateInput("");
      showToast?.("Возвращён справочный интервал наблюдения");
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingRetest(false);
    }
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const maxBytes =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf")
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
      // Автоматически раскрываем первую панель с данными после сохранения, чтобы сразу показать результат
      const firstSubmitted = (res.overview?.panels || []).find(
        (p) => !p.is_doctor_block && p.submitted_count > 0
      );
      if (firstSubmitted) {
        setActiveLifePanel(firstSubmitted.panel);
      }
      hapticNotify("success");
      onLabsSaved?.();
      showToast?.(
        isKk
          ? `Сақталды (${res.saved_count} көрсеткіш)`
          : `Анализы сохранены (${res.saved_count} пок.)`
      );
    } catch (err) {
      setError(err.message);
      hapticNotify("error");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyLabsPicture() {
    const txt = overview?.labs_picture?.copy_text;
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      hapticImpact("light");
      setCopiedSummary(true);
      showToast?.(isKk ? "Көшірілді" : "Выжимка по анализам скопирована");
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Буфер обмена недоступен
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
  const directoryByPanel = useMemo(() => {
    const map = {};
    for (const pd of panelsDirectory) {
      map[pd.panel] = pd;
    }
    return map;
  }, [panelsDirectory]);

  const clinicalSources =
    Array.isArray(overview?.clinical_sources) &&
    overview.clinical_sources.length > 0
      ? overview.clinical_sources
      : FALLBACK_SOURCES;
  const referenceNote =
    overview?.reference_meta?.note ||
    (isKk
      ? "Референстік диапазондар жынысты ескере отырып, 18–50 жас аралығындағы ересектерге арналған стандартты нормалар бойынша есептеледі."
      : "Расчёт референсных диапазонов ведётся по стандартным взрослым нормам для возраста 18–50 лет с учётом пола.");

  const hasSavedLabs = Boolean(overview && overview.counts?.total > 0);
  const coachRules = Array.isArray(overview?.coach_rules)
    ? overview.coach_rules
    : [];
  const beforeAfterList = Array.isArray(overview?.before_after)
    ? overview.before_after
    : [];
  const improvedCount = beforeAfterList.filter((x) => x.improved).length;

  const selectedLifePanelObj = useMemo(
    () => mainPanels.find((p) => p.panel === activeLifePanel) || null,
    [mainPanels, activeLifePanel]
  );

  function getPanelEssence(pnl) {
    if (pnl?.essence) return pnl.essence;
    const fb = PANEL_ESSENCE_FALLBACK[pnl?.panel];
    if (!fb) return "";
    return isKk ? fb.kk : fb.ru;
  }

  function toggleLifePanel(panelCode) {
    hapticImpact("light");
    setActiveLifePanel((curr) => (curr === panelCode ? "" : panelCode));
  }

  function toggleExtraDrawer(drawerKey) {
    hapticImpact("light");
    setActiveExtraDrawer((curr) => (curr === drawerKey ? "" : drawerKey));
  }

  function renderExpandedLifePanelContent(pnl) {
    if (!pnl) return null;
    const essence = getPanelEssence(pnl);
    const dirMeta = directoryByPanel[pnl.panel];
    const allMarkers = [...(pnl.deviations || []), ...(pnl.normals || [])];

    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusDot code={pnl.status_code} size="md" />
              <h4 className="text-sm font-semibold text-ink">{pnl.title}</h4>
              {essence && (
                <span className="static-pill px-2 py-0.5 text-[10px] font-medium border border-brand-border bg-brand-soft text-brand">
                  {essence}
                </span>
              )}
            </div>
            {pnl.explain ? (
              <p className="text-xs text-ink-secondary leading-relaxed whitespace-normal break-words">
                {pnl.explain}
              </p>
            ) : pnl.subtitle ? (
              <p className="text-xs text-ink-secondary leading-snug whitespace-normal break-words">
                {pnl.subtitle}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setActiveLifePanel("")}
            className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] shrink-0"
          >
            {isKk ? "Жасыру" : "Свернуть"}
          </button>
        </div>

        {allMarkers.length === 0 ? (
          <div className="sub-panel p-3.5 space-y-2">
            <p className="text-xs text-ink-secondary leading-relaxed">
              {isKk
                ? "Бұл панельден көрсеткіштер әзірге сақталмаған. Арнайы барып тапсырудың қажеті жоқ — қолыңызда дайын бланк болғанда жүктесеңіз жеткілікті."
                : "Показатели из этой панели пока не загружались. Сдавать их специально не требуется — система распознает их автоматически, если они встретятся в вашем готовом бланке."}
            </p>
            {dirMeta?.markers?.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {dirMeta.markers.map((m) => (
                  <span
                    key={m.code}
                    className="static-pill px-2 py-0.5 text-[10px] border border-app-line bg-app-card text-ink-muted tabular-nums"
                  >
                    {m.name} ({m.code})
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {allMarkers.map((m) => (
              <MarkerResultRow key={m.code} m={m} isKk={isKk} />
            ))}
          </div>
        )}
      </div>
    );
  }

  const catalogModalNode = showCatalogModal ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="medlab-markers-modal-title"
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={() => setShowCatalogModal(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="surface-card w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl animate-modal-pop"
      >
        {/* Шапка модального окна */}
        <div className="p-4 sm:p-5 border-b border-app-line flex items-start justify-between gap-3 shrink-0 bg-app-card">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3
                id="medlab-markers-modal-title"
                className="text-sm sm:text-base font-semibold text-ink tabular-nums"
              >
                {isKk
                  ? ` Анықтамалық: ${supportedCount} көрсеткіш және дереккөздер`
                  : `Справочник ${supportedCount} маркеров и клинические источники`}
              </h3>
              <span className="static-pill px-2 py-0.5 text-[10px] font-semibold border border-brand-border bg-brand-soft text-brand tabular-nums">
                {isKk ? "Ересектер: 18–50 жас" : "Взрослые нормы: 18–50 лет"}
              </span>
            </div>
            <p className="text-xs text-ink-muted leading-snug whitespace-normal break-words">
              {referenceNote}
            </p>
          </div>
          <button
            type="button"
            aria-label={isKk ? "Жабу" : "Закрыть"}
            onClick={() => setShowCatalogModal(false)}
            className="btn-secondary rounded-xl p-2 text-ink-secondary hover:text-ink shrink-0"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        {/* Легенда ролей маркеров */}
        <div className="px-4 sm:px-5 py-2.5 bg-app-subtle border-b border-app-line flex flex-wrap items-center gap-3 text-[11px] text-ink-secondary shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <RoleBadge role="lifestyle" isKk={isKk} compact />
            <span>
              {isKk
                ? "— режим мен ЖИ-Ассистент кеңестерінде ескеріледі"
                : "— учитывается в режиме дня и ИИ-Ассистенте"}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <RoleBadge role="clinical_only" isKk={isKk} compact />
            <span>
              {isKk
                ? "— тек «Жалпы көрініс» бөліміне енеді"
                : "— выносится только в «Общую картину» для врача"}
            </span>
          </span>
        </div>

        {/* Внутренний скролл со списком 37 маркеров и клиническими источниками */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
          {/* Клинические источники норм 18–50 лет */}
          <div className="rounded-xl border border-brand-border bg-brand-soft/45 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-ink">
                {isKk
                  ? "Клиникалық дереккөздер (18–50 жас, жыныс бойынша)"
                  : "Клинические источники референсов (18–50 лет, с учётом пола)"}
              </span>
              <span className="text-[11px] font-medium text-brand tabular-nums">
                {profile?.gender === "m"
                  ? isKk
                    ? "Профиль: Ер"
                    : "Профиль: Мужской"
                  : isKk
                  ? "Профиль: Әйел"
                  : "Профиль: Женский"}
              </span>
            </div>
            <ul className="space-y-1.5 text-xs">
              {clinicalSources.map((src, idx) => (
                <li
                  key={src.id || idx}
                  className="rounded-lg bg-app-card border border-app-line px-3 py-2 space-y-0.5"
                >
                  <div className="font-semibold text-ink leading-snug whitespace-normal break-words">
                    {src.title}
                  </div>
                  {src.scope && (
                    <div className="text-[11px] text-ink-muted leading-snug whitespace-normal break-words">
                      {src.scope}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Панели и все 37 маркеров без обрезки названий */}
          {panelsDirectory.map((pd) => (
            <div key={pd.panel} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-ink">
                      {pd.title}
                    </span>
                    {pd.essence && (
                      <span className="text-[10px] text-ink-muted">
                        · {pd.essence}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-ink-muted leading-snug">
                    {pd.subtitle}
                  </div>
                </div>
                <span className="static-pill px-2 py-0.5 text-[11px] border border-app-line text-ink-muted tabular-nums shrink-0">
                  {pd.markers.length}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {pd.markers.map((m) => (
                  <div
                    key={m.code}
                    className="sub-panel px-3 py-2.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap text-xs font-medium text-ink leading-snug">
                        {m.is_submitted && <StatusDot code="green" />}
                        <span className="whitespace-normal break-words">
                          {m.name}
                        </span>
                        <span className="text-[10px] text-ink-muted tabular-nums">
                          ({m.code})
                        </span>
                      </div>
                      <div className="text-[10px] text-ink-muted tabular-nums whitespace-normal break-words">
                        {m.range_f && m.range_m && m.range_f !== m.range_m
                          ? isKk
                            ? `Әйел: ${m.range_f} · Ер: ${m.range_m} ${m.unit}`
                            : `Жен.: ${m.range_f} · Муж.: ${m.range_m} ${m.unit}`
                          : `${isKk ? "Норма (18–50):" : "Норма (18–50):"} ${
                              m.range
                            } ${m.unit}`}
                      </div>
                    </div>
                    <div className="shrink-0">
                      <RoleBadge role={m.coach_role} isKk={isKk} compact />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Подвал модалки */}
        <div className="px-4 sm:px-5 py-3 border-t border-app-line bg-app-subtle flex items-center justify-between gap-2 shrink-0 text-[11px] text-ink-muted">
          <span>
            {isKk
              ? "Барлық тізімді тапсыру міндетті емес"
              : "Сдавать весь список не нужно — читаются любые строки бланка"}
          </span>
          <button
            type="button"
            onClick={() => setShowCatalogModal(false)}
            className="btn-primary rounded-lg px-3.5 py-1.5 text-xs shrink-0"
          >
            {isKk ? "Түсінікті" : "Закрыть"}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="space-y-4 pb-6">
      <section className="md:grid md:grid-cols-12 md:gap-5 lg:gap-6 md:items-start space-y-4 md:space-y-0">
        {/* ЛЕВАЯ КОЛОНКА НА ПК: загрузка бланка, взрослые нормы 18–50, справочник и ручная проверка */}
        <div className="md:col-span-5 lg:col-span-4 space-y-3.5">
          <div className="surface-card p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-semibold text-ink">
                  {isKk ? "Зертханалық талдаулар" : "Лабораторные анализы"}
                </h2>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="static-pill px-2 py-0.5 text-[10px] font-semibold border border-brand-border bg-brand-soft text-brand tabular-nums">
                    {isKk ? "Нормалар: 18–50 жас" : "Нормы: 18–50 лет"}
                  </span>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {profile?.gender === "m"
                      ? isKk
                        ? "Ер"
                        : "Муж."
                      : isKk
                      ? "Әйел"
                      : "Жен."}
                    , {profile?.age || 22} {isKk ? "жас" : "лет"}
                  </span>
                </div>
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

            {/* Спокойная этичная памятка */}
            <div className="sub-panel px-3 py-2.5 space-y-1 text-xs text-ink-secondary leading-relaxed">
              <div className="font-medium text-ink">
                {isKk
                  ? "Арнайы талдау тапсыру міндетті емес"
                  : "Сдавать все показатели не нужно"}
              </div>
              <p className="text-[11px] text-ink-secondary leading-relaxed">
                {isKk
                  ? "Қолданба 0 талдаумен де жұмыс істейді, ал кез келген 1 дайын бланк бағдарды нақтылайды. MedLab дәрігердің орнына талдау тағайындамайды."
                  : "Сервис работает и с 0 анализов, а 1 любой готовый бланк делает ориентиры точнее. MedLab не назначает анализы вместо врача."}
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="space-y-2">
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileInputRef.current?.click()}
                className="btn-primary w-full rounded-xl disabled:opacity-60 py-3 px-4 text-xs inline-flex items-center justify-center gap-2"
              >
                <UploadBlankIcon size={15} />
                <span>
                  {parsing
                    ? isKk
                      ? "Өңделуде…"
                      : "Обработка…"
                    : isKk
                    ? "Фото немесе PDF жүктеу"
                    : "Загрузить фото или PDF"}
                </span>
              </button>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => setShowTextEntry((v) => !v)}
                  className="btn-secondary rounded-xl py-2 px-2.5 text-xs inline-flex items-center justify-center gap-1"
                >
                  <FileTextIcon size={13} />
                  <span>{isKk ? "Мәтін" : "Текстом"}</span>
                </button>

                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => handleLoadDemoDraft("student_deficiency")}
                  className="tactile-btn rounded-xl bg-brand-soft hover:bg-brand-soft/80 border border-brand-border py-2 px-2 text-xs font-semibold text-brand tabular-nums"
                >
                  {isKk ? "Демо 1" : "Демо 1"}
                </button>

                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => handleLoadDemoDraft("student_followup")}
                  className="btn-secondary rounded-xl py-2 px-2 text-xs tabular-nums"
                >
                  {isKk ? "Демо 2" : "Демо 2"}
                </button>
              </div>
            </div>

            {parsing && (
              <div className="sub-panel px-3 py-2 flex items-center gap-2.5 text-xs text-ink-secondary animate-fade-in">
                <span
                  className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-brand/30 border-t-brand animate-spin"
                  aria-hidden="true"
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
                      ? "Мысалы: ферритин 14, магний 0,62, ТТГ 4,8, D дәрумені 18"
                      : "Например: ферритин 14, магний 0,62, ТТГ 4,8, витамин D 18"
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

            {/* Чёткая кнопка открытия модального справочника 37 маркеров и клинических источников */}
            <div className="pt-2 border-t border-app-line space-y-2">
              <button
                type="button"
                onClick={() => {
                  hapticImpact("light");
                  setShowCatalogModal(true);
                }}
                className="tactile-btn w-full rounded-xl bg-app-subtle hover:bg-app-elevated border border-app-line hover:border-brand px-3 py-2.5 text-xs font-medium text-ink flex items-center justify-between gap-2 text-left"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <BookCatalogIcon size={15} className="text-brand shrink-0" />
                  <span className="whitespace-normal break-words leading-snug">
                    {isKk
                      ? `Анықтамалық (${supportedCount}) және дереккөздер`
                      : `Справочник ${supportedCount} маркеров и источники`}
                  </span>
                </span>
                <ChevronRightIcon size={14} className="text-brand shrink-0" />
              </button>

              <p className="text-[11px] text-ink-muted leading-snug">
                {isKk
                  ? "Фото мен PDF дискіге жазылмай, жедел жадта өңделеді (Tietz, Henry's, NIH MedlinePlus, WHO, ҚР ДСМ)."
                  : "Разбор строго в памяти без записи на диск. Источники норм 18–50 лет: Tietz, Henry's, NIH MedlinePlus, WHO, МЗ РК."}
              </p>
            </div>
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
                  <span className="static-pill bg-brand-soft border border-brand-border px-2 py-0.5 text-[11px] font-semibold text-brand">
                    {isKk ? "Қолмен тексеру" : "Проверка значений"}
                  </span>
                  <h3 className="text-sm font-semibold text-ink mt-1.5">
                    {isKk
                      ? "Сақтау алдында сандарды тексеріңіз"
                      : "Проверьте цифры перед сохранением"}
                  </h3>
                </div>
                <span className="static-pill bg-app-subtle border border-app-line px-2 py-0.5 text-[11px] text-ink-muted">
                  {formatSourceLabel(draft.source_type, isKk)}
                </span>
              </div>

              {draft.notice && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-xs text-amber-800 dark:text-amber-300 whitespace-pre-line">
                  {cleanUiText(draft.notice)}
                </div>
              )}

              <div className="sub-panel flex items-center justify-between gap-3 px-3 py-2 flex-wrap">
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
                        className={`rounded-xl border p-2.5 space-y-2 ${statusCardClass(
                          statusCode
                        )}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink flex-wrap">
                              <StatusDot code={statusCode} />
                              <span className="whitespace-normal break-words">
                                {meta?.name || code}
                              </span>
                              <span className="text-[10px] text-ink-muted tabular-nums">
                                ({code})
                              </span>
                            </div>
                            <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                              {isKk ? "Норма:" : "Норма:"} {meta?.range || "—"}{" "}
                              {meta?.unit || ""}
                            </div>
                          </div>

                          <button
                            type="button"
                            aria-label={isKk ? "Өшіру" : "Убрать"}
                            onClick={() => handleRemoveDraftMarker(code)}
                            className="tactile-btn rounded-lg bg-app-card hover:bg-rose-500/10 border border-app-line p-1.5 text-ink-muted hover:text-rose-500 shrink-0"
                          >
                            <CloseIcon size={12} />
                          </button>
                        </div>

                        <div className="flex items-center justify-end gap-2">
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
                            className="w-24 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2.5 py-1 text-right text-xs font-semibold text-ink tabular-nums"
                          />
                          <span className="text-[11px] text-ink-secondary tabular-nums">
                            {meta?.unit || ""}
                          </span>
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
                  <div className="space-y-1.5">
                    <select
                      value={addCode}
                      onChange={(e) => setAddCode(e.target.value)}
                      className="w-full rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2 py-1.5 text-xs text-ink"
                    >
                      {availableToAdd.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.code} — {m.name} ({m.unit})
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={addValue}
                        onChange={(e) => setAddValue(e.target.value)}
                        placeholder="0.0"
                        className="flex-1 min-w-0 rounded-lg bg-app-card border border-app-line focus:border-brand focus:outline-none px-2.5 py-1.5 text-xs text-ink tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleAddManualMarker}
                        className="tactile-btn inline-flex items-center gap-1 rounded-lg bg-app-card hover:bg-app-elevated border border-app-line px-3 py-1.5 text-xs font-semibold text-brand shrink-0"
                      >
                        <PlusIcon size={12} />
                        <span>{isKk ? "Қосу" : "Добавить"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmSave}
                  className="btn-primary flex-1 rounded-xl disabled:opacity-60 py-2.5 px-3 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <CheckIcon size={13} />
                  <span>
                    {saving
                      ? isKk
                        ? "Сақталуда…"
                        : "Сохранение…"
                      : isKk
                      ? "Сақтау"
                      : "Сохранить"}
                  </span>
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

        {/* ПРАВАЯ КОЛОНКА НА ПК: сетка 2×2 жизненных панелей, 3 компактные кнопки доп. блоков и Шпаргалка врачу */}
        <div className="md:col-span-7 lg:col-span-8 space-y-4">
          {loading ? (
            <div className="surface-card p-6 text-center text-xs text-ink-muted">
              {isKk
                ? "Талдау тарихы жүктелуде…"
                : "Загрузка сохранённых результатов…"}
            </div>
          ) : (
            <>
              {/* Если бланков ещё нет — спокойная компактная карточка онбординга над сеткой 2×2 */}
              {!hasSavedLabs && (
                <div className="surface-card p-4 sm:p-5 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center text-brand shrink-0">
                    <ClipboardMedIcon size={18} />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <h3 className="text-sm font-semibold text-ink">
                      {isKk
                        ? "Сақталған талдаулар әзірге жоқ"
                        : "Сохранённых анализов пока нет"}
                    </h3>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {isKk
                        ? "Қолыңызда дайын бланк болғанда жүктеңіз немесе «Демо 1 / Демо 2» батырмасын басып көріңіз."
                        : "Загрузите готовый бланк или откройте «Демо 1 / Демо 2» слева для примера."}
                    </p>
                  </div>
                </div>
              )}

              {/* БЛОК 1: 4 ЖИЗНЕННЫЕ ПАНЕЛИ В КРУПНОЙ КЛИКАБЕЛЬНОЙ СЕТКЕ 2×2 */}
              <div className="surface-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      {isKk ? "4 өмірлік панель" : "Четыре жизненные панели"}
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {isKk
                        ? "Көрсеткіштерді ашу үшін панельді басыңыз"
                        : "Нажмите на карточку панели, чтобы раскрыть суть и показатели"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap tabular-nums">
                    {hasSavedLabs && (
                      <span className="static-pill px-2.5 py-1 text-[11px] font-medium border border-app-line text-ink-secondary">
                        {isKk
                          ? `Тапсырылды: ${overview.counts.total}`
                          : `Сдано показателей: ${overview.counts.total}`}
                      </span>
                    )}
                    {overview?.latest_taken_at && (
                      <span className="text-[11px] text-ink-muted">
                        {overview.latest_taken_at}
                      </span>
                    )}
                  </div>
                </div>

                {/* Сетка 2×2 на планшете/ПК и аккуратный стек на мобильном */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {mainPanels.map((pnl) => {
                    const isSelected = activeLifePanel === pnl.panel;
                    const isHighlighted = highlightedPanel === pnl.panel;
                    const PanelIcon =
                      PANEL_ICONS[pnl.panel] || PanelEnergyIcon;
                    const essence = getPanelEssence(pnl);

                    const statusSummary =
                      pnl.submitted_count === 0
                        ? isKk
                          ? "Тапсырылмаған"
                          : "Пока не сдано"
                        : pnl.deviations_count > 0
                        ? isKk
                          ? `Назар аудару: ${pnl.deviations_count}`
                          : `Отклонений: ${pnl.deviations_count}`
                        : isKk
                        ? "Барлығы қалыпты"
                        : "Все в норме";

                    const toneBorder = isSelected
                      ? "border-brand bg-brand-soft/45 ring-1 ring-brand"
                      : isHighlighted
                      ? "border-brand ring-2 ring-brand"
                      : pnl.status_code === "red"
                      ? "border-rose-500/35 bg-rose-500/[0.04] hover:border-rose-500/60"
                      : pnl.status_code === "yellow"
                      ? "border-amber-500/35 bg-amber-500/[0.04] hover:border-amber-500/60"
                      : "";

                    return (
                      <div
                        key={pnl.panel}
                        ref={(el) => {
                          panelRefs.current[pnl.panel] = el;
                        }}
                        className="flex flex-col"
                      >
                        <button
                          type="button"
                          aria-expanded={isSelected}
                          onClick={() => toggleLifePanel(pnl.panel)}
                          className={`interactive-card h-full p-4 text-left flex flex-col justify-between gap-3 ${toneBorder}`}
                        >
                          <div className="space-y-2 w-full">
                            <div className="flex items-start justify-between gap-2">
                              <div className="w-9 h-9 rounded-xl bg-app-subtle border border-app-line flex items-center justify-center text-brand shrink-0">
                                <PanelIcon size={17} />
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <StatusDot code={pnl.status_code} size="md" />
                                <span className="text-[11px] font-medium text-ink-secondary">
                                  {pnl.submitted_count}/{pnl.total_markers_count}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-0.5">
                              <div className="text-sm font-semibold text-ink leading-snug whitespace-normal break-words">
                                {pnl.title}
                              </div>
                              {/* Краткое пояснение сути панели (2–3 слова мелким шрифтом) */}
                              <div
                                className={`text-[11px] leading-tight transition-colors ${
                                  isSelected
                                    ? "text-brand font-semibold"
                                    : "text-ink-muted"
                                }`}
                              >
                                {essence}
                              </div>
                            </div>
                          </div>

                          <div className="w-full pt-2 border-t border-app-line/70 flex items-center justify-between gap-2 text-xs">
                            <span
                              className={`font-medium tabular-nums ${
                                pnl.status_code === "red"
                                  ? "text-rose-700 dark:text-rose-300"
                                  : pnl.status_code === "yellow"
                                  ? "text-amber-800 dark:text-amber-300"
                                  : pnl.status_code === "green"
                                  ? "text-brand"
                                  : "text-ink-muted"
                              }`}
                            >
                              {statusSummary}
                            </span>

                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand shrink-0">
                              <span>
                                {isSelected
                                  ? isKk
                                    ? "Жасыру"
                                    : "Скрыть"
                                  : isKk
                                  ? "Ашу"
                                  : "Показатели"}
                              </span>
                              <ChevronDownIcon
                                size={13}
                                className={`transition-transform duration-200 ${
                                  isSelected ? "rotate-180" : ""
                                }`}
                              />
                            </span>
                          </div>
                        </button>

                        {/* На мобильном (< sm) показатели раскрываются сразу под нажатой карточкой */}
                        {isSelected && (
                          <div className="sm:hidden mt-2.5 rounded-2xl border border-brand-border bg-app-subtle/75 p-3.5 animate-fade-in">
                            {renderExpandedLifePanelContent(pnl)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* На планшете и ПК (sm+) показатели выбранной панели раскрываются под сеткой 2×2 без перекоса карточек */}
                {selectedLifePanelObj && (
                  <div
                    ref={expandedPanelRef}
                    className="hidden sm:block rounded-2xl border border-brand-border bg-app-subtle/70 p-4 animate-fade-in"
                  >
                    {renderExpandedLifePanelContent(selectedLifePanelObj)}
                  </div>
                )}
              </div>

              {/* БЛОК 2: ТРИ КОМПАКТНЫЕ КНОПКИ ДОПОЛНИТЕЛЬНЫХ РАЗДЕЛОВ */}
              <div ref={extraDrawerRef} className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {/* Кнопка 1: Базовый чекап (для врача) */}
                  <button
                    type="button"
                    aria-expanded={activeExtraDrawer === "doctor"}
                    onClick={() => toggleExtraDrawer("doctor")}
                    className={`interactive-card p-3.5 text-left flex items-center justify-between gap-2.5 ${
                      activeExtraDrawer === "doctor" ||
                      highlightedPanel === "doctor_checkup"
                        ? "border-brand bg-brand-soft/45 ring-1 ring-brand"
                        : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-app-subtle border border-app-line flex items-center justify-center text-brand shrink-0">
                        <DoctorCheckupIcon size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
                          {isKk
                            ? "Базалық чекап (дәрігер үшін)"
                            : "Базовый чекап (для врача)"}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                          {doctorPanel?.submitted_count > 0
                            ? isKk
                              ? `Тапсырылды: ${doctorPanel.submitted_count}/${doctorPanel.total_markers_count}`
                              : `Сдано: ${doctorPanel.submitted_count} из ${doctorPanel.total_markers_count}`
                            : isKk
                            ? "Бауыр мен бүйрек"
                            : "Печень, почки, белок"}
                        </div>
                      </div>
                    </div>
                    <ChevronDownIcon
                      size={14}
                      className={`text-brand shrink-0 transition-transform duration-200 ${
                        activeExtraDrawer === "doctor" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {/* Кнопка 2: Что учтено в режиме дня и Ассистенте */}
                  <button
                    type="button"
                    aria-expanded={activeExtraDrawer === "coach"}
                    onClick={() => toggleExtraDrawer("coach")}
                    className={`interactive-card p-3.5 text-left flex items-center justify-between gap-2.5 ${
                      activeExtraDrawer === "coach"
                        ? "border-brand bg-brand-soft/45 ring-1 ring-brand"
                        : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-app-subtle border border-app-line flex items-center justify-center text-brand shrink-0">
                        <SparkRuleIcon size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
                          {isKk
                            ? "Режим мен Ассистентте ескерілді"
                            : "Учтено в режиме и Ассистенте"}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                          {coachRules.length > 0
                            ? isKk
                              ? `Белсенді бағдар: ${coachRules.length}`
                              : `Активных акцентов: ${coachRules.length}`
                            : isKk
                            ? "Өмір салты бойынша"
                            : "Сводка по образу жизни"}
                        </div>
                      </div>
                    </div>
                    <ChevronDownIcon
                      size={14}
                      className={`text-brand shrink-0 transition-transform duration-200 ${
                        activeExtraDrawer === "coach" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {/* Кнопка 3: Было / Стало */}
                  <button
                    type="button"
                    aria-expanded={activeExtraDrawer === "before_after"}
                    onClick={() => toggleExtraDrawer("before_after")}
                    className={`interactive-card p-3.5 text-left flex items-center justify-between gap-2.5 ${
                      activeExtraDrawer === "before_after"
                        ? "border-brand bg-brand-soft/45 ring-1 ring-brand"
                        : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-app-subtle border border-app-line flex items-center justify-center text-brand shrink-0">
                        <TrendCompareIcon size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink leading-snug whitespace-normal break-words">
                          {isKk ? "Болды / Қазір" : "Было / Стало"}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                          {beforeAfterList.length > 0
                            ? isKk
                              ? `Салыстыру: ${beforeAfterList.length} көрс.`
                              : `В динамике: ${beforeAfterList.length} пок.`
                            : isKk
                            ? "Екі бланк динамикасы"
                            : "Динамика по датам"}
                        </div>
                      </div>
                    </div>
                    <ChevronDownIcon
                      size={14}
                      className={`text-brand shrink-0 transition-transform duration-200 ${
                        activeExtraDrawer === "before_after" ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                </div>

                {/* Раскрываемая выжимка №1: Базовый чекап (для врача) */}
                {activeExtraDrawer === "doctor" && (
                  <div className="surface-card p-4 sm:p-5 space-y-3 animate-fade-in">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-semibold text-ink">
                            {doctorPanel?.title ||
                              (isKk
                                ? "Базалық чекап (дәрігер үшін)"
                                : "Базовый чекап (для врача)")}
                          </h4>
                          <RoleBadge role="clinical_only" isKk={isKk} compact />
                        </div>
                        <p className="text-xs text-ink-secondary leading-relaxed">
                          {doctorPanel?.explain ||
                            (isKk
                              ? "Бауыр мен бүйрек сынамалары, ақуыз және тромбоциттер тұрмыстық кеңестермен емес, дәрігермен бетпе-бет талқыланады. Барлық ауытқулар «Жалпы көрініс» бөлімінде жинақталады."
                              : "Печёночные и почечные пробы, белковый обмен и тромбоциты оценивает врач очно. ИИ-Ассистент не корректирует их едой, а при отклонениях выносит их в «Общую картину».")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveExtraDrawer("")}
                        className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] shrink-0"
                      >
                        {isKk ? "Жабу" : "Скрыть"}
                      </button>
                    </div>

                    {!doctorPanel || doctorPanel.submitted_count === 0 ? (
                      <div className="space-y-2.5">
                        <div className="sub-panel px-3.5 py-2.5 text-xs text-ink-muted">
                          {isKk
                            ? "Бұл блоктан көрсеткіштер әзірге жүктелмеген:"
                            : "Показатели этого блока пока не загружались:"}
                        </div>
                        {directoryByPanel.doctor_checkup?.markers?.length > 0 && (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                            {directoryByPanel.doctor_checkup.markers.map((m) => (
                              <div
                                key={m.code}
                                className="sub-panel px-3 py-2.5 space-y-0.5"
                              >
                                <div className="text-xs font-semibold text-ink">
                                  {m.name}{" "}
                                  <span className="text-[10px] font-normal text-ink-muted">
                                    ({m.code})
                                  </span>
                                </div>
                                {m.short_desc && (
                                  <p className="text-[11px] text-ink-secondary leading-snug">
                                    {m.short_desc}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                        {[
                          ...(doctorPanel.deviations || []),
                          ...(doctorPanel.normals || []),
                        ].map((m) => (
                          <MarkerResultRow key={m.code} m={m} isKk={isKk} />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Раскрываемая выжимка №2: Что учтено в режиме дня и ИИ-Ассистенте */}
                {activeExtraDrawer === "coach" && (
                  <div className="surface-card p-4 sm:p-5 space-y-3 animate-fade-in">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-ink">
                          {isKk
                            ? "Күнделікті режим мен ЖИ-Ассистентте не ескерілді"
                            : "Что учтено в режиме дня и ИИ-Ассистенте"}
                        </h4>
                        <p className="text-xs text-ink-secondary leading-relaxed">
                          {isKk
                            ? "Тамақтану, ұйқы және демалыс бойынша ескерілетін көрсеткіштер."
                            : "Показатели образа жизни, которые учитываются в рекомендациях Ассистента."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveExtraDrawer("")}
                        className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] shrink-0"
                      >
                        {isKk ? "Жабу" : "Скрыть"}
                      </button>
                    </div>

                    {coachRules.length === 0 ? (
                      <div className="sub-panel px-3.5 py-2.5 text-xs text-ink-secondary leading-relaxed">
                        {hasSavedLabs
                          ? isKk
                            ? "Өмір салты көрсеткіштері бойынша ауытқу жоқ — ЖИ-Ассистент сіздің күн ырғағыңызға және күнделікті белгілерге сүйенеді."
                            : "Сданные показатели образа жизни в норме — сейчас ИИ-Ассистент опирается на выбранный вами ритм дня и ежедневные отметки."
                          : isKk
                          ? "Бланк жүктелген соң, темір, D дәрумені, магний, глюкоза немесе липидтер бойынша тұрмыстық бағдар осында пайда болады."
                          : "После сохранения бланка здесь появятся персональные бытовые акценты (например, по железу, витамину D, магнию, сахару или липидам)."}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                        {coachRules.map((rule) => (
                          <div
                            key={rule.code}
                            className="sub-panel p-3.5 space-y-2 flex flex-col justify-between"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-semibold text-ink whitespace-normal break-words">
                                  {cleanUiText(rule.title, {
                                    preserveNewlines: false,
                                  })}
                                </span>
                                <span className="static-pill bg-app-card border border-app-line px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary tabular-nums shrink-0">
                                  {rule.markers}
                                </span>
                              </div>
                              <p className="text-xs text-ink-secondary leading-snug whitespace-normal break-words">
                                {cleanUiText(rule.detail, {
                                  preserveNewlines: false,
                                })}
                              </p>
                            </div>

                            {rule.suggested_order && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  disabled={Boolean(addedRules[rule.code])}
                                  onClick={() => handleAddOrderFromRule(rule)}
                                  className={`tactile-btn inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                                    addedRules[rule.code]
                                      ? "bg-brand-soft border-brand-border text-brand"
                                      : "bg-app-card hover:bg-app-elevated border-app-line text-brand"
                                  }`}
                                >
                                  {addedRules[rule.code] ? (
                                    <CheckIcon size={12} />
                                  ) : (
                                    <PlusIcon size={12} />
                                  )}
                                  <span>
                                    {addedRules[rule.code]
                                      ? isKk
                                        ? "Қосылды"
                                        : "Добавлено в памятку"
                                      : isKk
                                      ? "Шектеуге қосу"
                                      : "Закрепить в ограничениях"}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Раскрываемая выжимка №3: Было / Стало */}
                {activeExtraDrawer === "before_after" && (
                  <div className="surface-card p-4 sm:p-5 space-y-3 animate-fade-in">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-ink">
                          {isKk
                            ? "Болды / Қазір — көрсеткіштер динамикасы"
                            : "Было / Стало — динамика показателей"}
                        </h4>
                        <p className="text-xs text-ink-secondary leading-relaxed">
                          {beforeAfterList.length > 0
                            ? isKk
                              ? `Соңғы екі тапсыру күні арасында ${beforeAfterList.length} көрсеткіштің ${improvedCount}-інде жақсару байқалады.`
                              : `Между двумя датами сдачи улучшились или приблизились к норме ${improvedCount} из ${beforeAfterList.length} показателей.`
                            : isKk
                            ? "Екі түрлі күні тапсырылған бланкілерді сақтағанда, осында салыстыру пайда болады."
                            : "После сохранения бланков за две разные даты здесь появится сравнение динамики."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveExtraDrawer("")}
                        className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] shrink-0"
                      >
                        {isKk ? "Жабу" : "Скрыть"}
                      </button>
                    </div>

                    {beforeAfterList.length > 0 && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                        {beforeAfterList.map((item) => (
                          <div
                            key={item.code}
                            className="sub-panel p-3 flex items-start justify-between gap-2.5 tabular-nums"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-ink whitespace-normal break-words leading-snug">
                                {item.name}{" "}
                                <span className="text-[11px] font-normal text-ink-muted">
                                  ({item.unit})
                                </span>
                              </div>
                              <div className="text-[11px] text-ink-muted mt-0.5">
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
                                <span className="text-ink-muted">
                                  {item.arrow}
                                </span>
                              </div>
                              <div
                                className={`text-[11px] font-medium mt-0.5 ${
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
                    )}
                  </div>
                )}
              </div>

              {/* БЛОК 3: ТАЙМЕР КОНТРОЛЬНОЙ ПЕРЕСДАЧИ (RETEST TRACKER) */}
              {overview?.retest_tracker?.has_items &&
                (() => {
                  const rt = overview.retest_tracker;
                  const prep = rt.prep_dynamics;
                  return (
                    <div className="surface-card p-4 sm:p-5 space-y-3.5">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <TimerIcon
                              size={16}
                              className="text-brand shrink-0"
                            />
                            <h3 className="text-sm font-semibold text-ink">
                              Контрольная пересдача
                            </h3>
                            <button
                              type="button"
                              aria-label="Почему такой срок пересдачи"
                              onClick={() =>
                                setShowRetestCycleTip((v) => !v)
                              }
                              className="tactile-btn inline-flex items-center justify-center w-5 h-5 rounded-full bg-app-subtle border border-app-line text-[11px] font-semibold text-ink-secondary hover:text-brand hover:border-brand"
                            >
                              ?
                            </button>
                          </div>
                          {rt.next_retest && (
                            <p className="text-xs font-medium text-brand tabular-nums">
                              {rt.next_retest.countdown_label} · ориентир{" "}
                              {rt.next_retest.target_date}
                              {rt.next_retest.source === "doctor"
                                ? " (дата от врача)"
                                : ""}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              hapticImpact("light");
                              setEditingRetestCode((curr) =>
                                curr === "ALL" ? "" : "ALL"
                              );
                              setRetestDateInput(
                                rt.doctor_global_date ||
                                  rt.next_retest?.target_date ||
                                  ""
                              );
                            }}
                            className="btn-secondary rounded-xl px-3 py-1.5 text-[11px] text-brand"
                          >
                            Указать дату, назначенную врачом
                          </button>
                          {rt.doctor_global_date && (
                            <button
                              type="button"
                              disabled={savingRetest}
                              onClick={() => handleResetRetestDate("ALL")}
                              className="btn-secondary rounded-xl px-2.5 py-1.5 text-[11px] text-ink-muted"
                            >
                              Сбросить
                            </button>
                          )}
                        </div>
                      </div>

                      {showRetestCycleTip && (
                        <div className="sub-panel px-3 py-2.5 text-[11px] text-ink-secondary leading-relaxed animate-fade-in">
                          {rt.cycle_tooltip}
                        </div>
                      )}

                      {editingRetestCode && (
                        <form
                          onSubmit={handleSaveRetestDate}
                          className="sub-panel p-3 flex flex-wrap items-center gap-2 animate-fade-in"
                        >
                          <label className="text-xs text-ink-secondary font-medium">
                            Дата от врача (
                            {editingRetestCode === "ALL"
                              ? "для всех отклонений"
                              : editingRetestCode}
                            ):
                          </label>
                          <input
                            type="date"
                            required
                            value={retestDateInput}
                            onChange={(e) => setRetestDateInput(e.target.value)}
                            className="input-field px-2.5 py-1.5 text-xs bg-app-card tabular-nums"
                          />
                          <button
                            type="submit"
                            disabled={savingRetest || !retestDateInput}
                            className="btn-primary rounded-lg px-3 py-1.5 text-xs disabled:opacity-50"
                          >
                            {savingRetest ? "Сохранение…" : "Сохранить дату"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRetestCode("")}
                            className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs"
                          >
                            Отмена
                          </button>
                        </form>
                      )}

                      {/* Показатели образа жизни (lifestyle) + объяснение сроков + динамика подготовки */}
                      {rt.choice_note && (
                        <p className="text-xs text-ink-secondary leading-snug">
                          {rt.choice_note}
                        </p>
                      )}

                      {rt.lifestyle_items?.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                            {rt.lifestyle_items.map((item) => (
                              <div
                                key={item.code}
                                className="sub-panel p-3.5 space-y-2 tabular-nums"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <StatusDot code={item.status_code} />
                                      <span className="text-xs font-semibold text-ink">
                                        {item.name}
                                      </span>
                                      <span className="text-[11px] text-ink-muted">
                                        {item.value_fmt} {item.unit}
                                      </span>
                                    </div>
                                    <div className="text-[11px] font-medium text-brand">
                                      {item.countdown_label}
                                    </div>
                                    <div className="text-[10px] text-ink-muted">
                                      Сдано {item.taken_at} → ориентир{" "}
                                      {item.target_date}
                                      {item.source === "doctor"
                                        ? " (дата врача)"
                                        : ` (~${item.retest_weeks} нед.)`}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRetestCode(item.code);
                                      setRetestDateInput(item.target_date);
                                    }}
                                    className="btn-secondary rounded-lg px-2 py-1 text-[10px] shrink-0"
                                  >
                                    Дата
                                  </button>
                                </div>

                                {(item.retest_why_timing ||
                                  item.retest_why_purpose) && (
                                  <div className="pt-2 border-t border-app-line/70 space-y-1 text-[11px] text-ink-secondary leading-snug">
                                    {item.retest_why_timing && (
                                      <p className="whitespace-normal break-words">
                                        <span className="font-semibold text-ink">
                                          Почему ~{item.retest_weeks} нед.:{" "}
                                        </span>
                                        {item.retest_why_timing}
                                      </p>
                                    )}
                                    {item.retest_why_purpose && (
                                      <p className="whitespace-normal break-words">
                                        <span className="font-semibold text-ink">
                                          Зачем пересдавать:{" "}
                                        </span>
                                        {item.retest_why_purpose}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>

                          {/* Компактная динамика подготовки за период с даты анализа */}
                          {prep && prep.days_logged > 0 && (
                            <div className="rounded-xl border border-brand-border bg-brand-soft/35 p-3 space-y-1.5">
                              <div className="text-[11px] font-semibold text-brand">
                                Динамика режима с даты анализа ({prep.since_date})
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                                <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-1.5">
                                  <div className="text-[10px] text-ink-muted">
                                    Сон
                                  </div>
                                  <div className="font-semibold text-ink">
                                    {prep.avg_sleep_hours != null
                                      ? `${prep.avg_sleep_hours} ч`
                                      : "—"}
                                  </div>
                                </div>
                                <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-1.5">
                                  <div className="text-[10px] text-ink-muted">
                                    Спокойные дни
                                  </div>
                                  <div className="font-semibold text-ink">
                                    {prep.calm_pct != null
                                      ? `${prep.calm_pct}%`
                                      : "—"}
                                  </div>
                                </div>
                                <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-1.5">
                                  <div className="text-[10px] text-ink-muted">
                                    Движение
                                  </div>
                                  <div className="font-semibold text-ink">
                                    {prep.active_days} / {prep.days_logged} дн.
                                  </div>
                                </div>
                                <div className="rounded-lg bg-app-card border border-app-line px-2.5 py-1.5">
                                  <div className="text-[10px] text-ink-muted">
                                    Питание
                                  </div>
                                  <div className="font-semibold text-ink">
                                    {prep.nutrition_days} дн.
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Строгая изоляция clinical_only маркеров: без бытовых планов + понятное объяснение срока */}
                      {rt.clinical_only_items?.length > 0 && (
                        <div className="pt-2 border-t border-app-line space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-ink">
                              Клинические показатели (для обсуждения со специалистом)
                            </span>
                            <button
                              type="button"
                              aria-label="Почему отключены бытовые планы"
                              onClick={() =>
                                setShowRetestClinicalTip((v) => !v)
                              }
                              className="tactile-btn inline-flex items-center justify-center w-5 h-5 rounded-full bg-app-subtle border border-app-line text-[11px] font-semibold text-ink-secondary hover:text-brand hover:border-brand"
                            >
                              ?
                            </button>
                          </div>

                          {showRetestClinicalTip && (
                            <div className="sub-panel px-3 py-2 text-[11px] text-ink-secondary leading-relaxed animate-fade-in">
                              {rt.clinical_only_tooltip}
                            </div>
                          )}

                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                            {rt.clinical_only_items.map((item) => (
                              <div
                                key={item.code}
                                className="sub-panel p-3.5 space-y-2 tabular-nums"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <StatusDot code={item.status_code} />
                                      <span className="text-xs font-semibold text-ink">
                                        {item.name}
                                      </span>
                                      <span className="text-[11px] text-ink-muted">
                                        {item.value_fmt} {item.unit}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-ink-secondary">
                                      {item.countdown_label} · {item.target_date}
                                    </div>
                                  </div>
                                  <RoleBadge
                                    role="clinical_only"
                                    isKk={isKk}
                                    compact
                                  />
                                </div>
                                {(item.retest_why_timing ||
                                  item.retest_why_purpose) && (
                                  <div className="pt-2 border-t border-app-line/70 space-y-1 text-[11px] text-ink-secondary leading-snug">
                                    {item.retest_why_timing && (
                                      <p className="whitespace-normal break-words">
                                        <span className="font-semibold text-ink">
                                          Почему ~{item.retest_weeks} нед.:{" "}
                                        </span>
                                        {item.retest_why_timing}
                                      </p>
                                    )}
                                    {item.retest_why_purpose && (
                                      <p className="whitespace-normal break-words">
                                        <span className="font-semibold text-ink">
                                          Зачем пересдавать:{" "}
                                        </span>
                                        {item.retest_why_purpose}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-[11px] text-ink-muted leading-snug">
                        {rt.disclaimer}
                      </p>
                    </div>
                  );
                })()}

              {/* БЛОК 4: ВЫЖИМКА ПО АНАЛИЗАМ (Блок 1) */}
              {overview?.labs_picture && (
                <div className="surface-card p-4 sm:p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ChartRiskIcon
                        size={16}
                        className="text-brand shrink-0"
                      />
                      <h3 className="text-sm font-semibold text-ink">
                        {isKk ? "Талдаулар бойынша түйін" : "Выжимка по анализам"}
                      </h3>
                      {overview.labs_picture.latest_date && (
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          от {overview.labs_picture.latest_date}
                        </span>
                      )}
                    </div>

                    {overview.labs_picture.copy_text && (
                      <button
                        type="button"
                        onClick={handleCopyLabsPicture}
                        className={`tactile-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] shrink-0 ${
                          copiedSummary
                            ? "bg-brand-soft border-brand-border text-brand"
                            : "bg-app-subtle hover:bg-app-elevated border-app-line text-ink-muted hover:text-ink"
                        }`}
                      >
                        {copiedSummary ? (
                          <CheckIcon size={12} />
                        ) : (
                          <CopyIcon size={12} />
                        )}
                        <span>{copiedSummary ? "Скопировано" : "Скопировать"}</span>
                      </button>
                    )}
                  </div>

                  {overview.labs_picture.severe_warning?.active && (
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
                      <span
                        className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 mt-1"
                        aria-hidden="true"
                      />
                      <span className="whitespace-normal break-words">
                        {cleanUiText(
                          overview.labs_picture.severe_warning.message
                        )}
                      </span>
                    </div>
                  )}

                  <div className="text-xs font-semibold text-ink">
                    {cleanUiText(overview.labs_picture.headline, {
                      preserveNewlines: false,
                    })}
                  </div>

                  {Array.isArray(overview.labs_picture.summary_points) &&
                    overview.labs_picture.summary_points.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-ink-secondary leading-relaxed">
                        {overview.labs_picture.summary_points.map((pt, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="text-brand shrink-0">•</span>
                            <span className="whitespace-normal break-words">
                              {cleanUiText(pt, { preserveNewlines: false })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                  {overview.labs_picture.bmi_note && (
                    <div className="text-[11px] text-ink-muted tabular-nums">
                      {cleanUiText(overview.labs_picture.bmi_note, {
                        preserveNewlines: false,
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* БЛОК 5: ML-РИСКИ NHANES */}
              <MlRisksCard
                mlData={mlData}
                profileGender={profile?.gender}
                onRefresh={onRefreshMl}
                onOpenLabsPanel={focusPanel}
              />

              {overview?.disclaimer && (
                <p className="text-[11px] text-ink-muted leading-snug px-1">
                  {cleanUiText(overview.disclaimer, {
                    preserveNewlines: false,
                  })}
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {/* Нижняя кнопка справочника 37 маркеров также открывает центрированный портал */}
      {panelsDirectory.length > 0 && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              setShowCatalogModal(true);
            }}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-full bg-app-card hover:bg-brand-soft border border-app-line hover:border-brand-border px-4 py-2 text-xs font-medium text-ink-secondary hover:text-brand tabular-nums shadow-sm"
          >
            <BookCatalogIcon size={14} className="text-brand shrink-0" />
            <span>
              {isKk
                ? `Барлық ${supportedCount} көрсеткіш және клиникалық дереккөздер (18–50 жас)`
                : `Все ${supportedCount} маркеров и клинические источники (нормы 18–50 лет)`}
            </span>
          </button>
        </div>
      )}

      {/* Фиксированное модальное окно 37 маркеров строго по центру видимого экрана через React Portal */}
      {catalogModalNode &&
        (typeof document !== "undefined"
          ? createPortal(catalogModalNode, document.body)
          : catalogModalNode)}
    </div>
  );
}
