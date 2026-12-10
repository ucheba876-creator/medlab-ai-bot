import { cleanUiText } from "./cleanText.js";

const TOKEN_KEY = "medlab_health_os_token";
const SAVED_PROFILES_KEY = "medlab_health_os_profiles";

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getSavedProfiles() {
  try {
    const raw = localStorage.getItem(SAVED_PROFILES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) => item && typeof item === "object" && item.user_id && item.token
    );
  } catch {
    return [];
  }
}

export function upsertSavedProfile(user, token) {
  if (!user || !user.user_id || !token) return getSavedProfiles();
  const existing = getSavedProfiles().filter(
    (p) => Number(p.user_id) !== Number(user.user_id)
  );
  const entry = {
    user_id: user.user_id,
    first_name: user.first_name || "Профиль",
    gender: user.gender || "f",
    age: user.age || 22,
    height_cm: user.height_cm ?? null,
    weight_kg: user.weight_kg ?? null,
    bmi: user.bmi ?? null,
    daily_rhythm: user.daily_rhythm || "standard",
    auth_source: user.auth_source || (user.is_demo ? "demo" : "local"),
    is_demo: Boolean(user.is_demo),
    token,
    updated_at: Date.now(),
  };
  const next = [entry, ...existing].slice(0, 8);
  try {
    localStorage.setItem(SAVED_PROFILES_KEY, JSON.stringify(next));
  } catch {
    // Игнорируем переполнение хранилища
  }
  return next;
}

export function removeSavedProfile(userId) {
  const next = getSavedProfiles().filter(
    (p) => Number(p.user_id) !== Number(userId)
  );
  try {
    localStorage.setItem(SAVED_PROFILES_KEY, JSON.stringify(next));
  } catch {
    // Игнорируем ошибки записи
  }
  return next;
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let rawDetail = data.detail;
    if (Array.isArray(rawDetail)) {
      rawDetail = rawDetail
        .map((d) => (typeof d === "string" ? d : d?.msg || ""))
        .filter(Boolean)
        .join("; ");
    }
    const err = new Error(
      cleanUiText(rawDetail || `Ошибка запроса (${res.status})`, {
        preserveNewlines: false,
      })
    );
    err.status = res.status;
    throw err;
  }
  return data;
}

function normalizeCoachMessage(msg) {
  if (!msg || typeof msg !== "object") return msg;
  const copy = { ...msg };
  if (copy.role === "assistant" && typeof copy.content === "string") {
    copy.content = cleanUiText(copy.content);
  }
  if (copy.structured && typeof copy.structured === "object") {
    const s = { ...copy.structured };
    delete s.provider;
    if (s.understood) s.understood = cleanUiText(s.understood);
    if (s.why_context) s.why_context = cleanUiText(s.why_context);
    if (s.follow_up) s.follow_up = cleanUiText(s.follow_up);
    if (s.disclaimer) s.disclaimer = cleanUiText(s.disclaimer);
    const rawOpts = Array.isArray(s.options)
      ? s.options
      : Array.isArray(s.suggestions)
      ? s.suggestions
      : [];
    s.options = rawOpts.map((opt, idx) => ({
      id: opt.id || `opt-${idx + 1}`,
      title: cleanUiText(opt.title || "", { preserveNewlines: false }),
      description: cleanUiText(opt.description || opt.detail || ""),
      category: opt.category || "nutrition",
      quick_recipe:
        opt.quick_recipe && typeof opt.quick_recipe === "object"
          ? {
              ingredients: Array.isArray(opt.quick_recipe.ingredients)
                ? opt.quick_recipe.ingredients.map((x) =>
                    cleanUiText(x, { preserveNewlines: false })
                  )
                : [],
              steps: Array.isArray(opt.quick_recipe.steps)
                ? opt.quick_recipe.steps.map((x) =>
                    cleanUiText(x, { preserveNewlines: false })
                  )
                : [],
            }
          : null,
      steps: Array.isArray(opt.steps)
        ? opt.steps.map((x) => cleanUiText(x, { preserveNewlines: false }))
        : [],
    }));
    copy.structured = s;
  }
  return copy;
}

function sanitizeLabPayload(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const copy = { ...payload };
  delete copy.provider;
  if (copy.notice) copy.notice = cleanUiText(copy.notice);
  if (copy.disclaimer) copy.disclaimer = cleanUiText(copy.disclaimer);
  if (copy.title) copy.title = cleanUiText(copy.title, { preserveNewlines: false });
  if (copy.patient_line) {
    copy.patient_line = cleanUiText(copy.patient_line, { preserveNewlines: false });
  }
  if (copy.memo) copy.memo = cleanUiText(copy.memo);
  if (Array.isArray(copy.blocks)) {
    copy.blocks = copy.blocks.map((b) => ({
      ...b,
      title: cleanUiText(b.title || "", { preserveNewlines: false }),
      empty_note: b.empty_note
        ? cleanUiText(b.empty_note, { preserveNewlines: false })
        : "",
      lines: Array.isArray(b.lines)
        ? b.lines.map((ln) => cleanUiText(ln, { preserveNewlines: false }))
        : undefined,
      items: Array.isArray(b.items)
        ? b.items.map((it) =>
            typeof it === "string"
              ? cleanUiText(it, { preserveNewlines: false })
              : it
          )
        : [],
    }));
  }
  if (copy.clinical_summary && typeof copy.clinical_summary === "object") {
    copy.clinical_summary = {
      ...copy.clinical_summary,
      explanation: cleanUiText(copy.clinical_summary.explanation || ""),
      connections: cleanUiText(copy.clinical_summary.connections || ""),
      specialist: cleanUiText(copy.clinical_summary.specialist || "", {
        preserveNewlines: false,
      }),
      sources: cleanUiText(copy.clinical_summary.sources || ""),
    };
  }
  return copy;
}

export const api = {
  health: () => request("/api/health"),
  getAuthConfig: () => request("/api/auth/config"),
  registerProfile: (payload) =>
    request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  loginTelegram: (initData) =>
    request("/api/auth/telegram", {
      method: "POST",
      body: JSON.stringify({ init_data: initData }),
    }),
  loginTelegramWidget: (authData) =>
    request("/api/auth/telegram-widget", {
      method: "POST",
      body: JSON.stringify(authData),
    }),
  loginDemo: () => request("/api/auth/demo", { method: "POST" }),
  resetDemo: () => request("/api/auth/demo/reset", { method: "POST" }),
  getMe: () => request("/api/me"),
  deleteMe: () => request("/api/me", { method: "DELETE" }),
  updateTimezone: (timezone) =>
    request("/api/me/timezone", {
      method: "PATCH",
      body: JSON.stringify({ timezone }),
    }),
  updateProfile: (payload) =>
    request("/api/me/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Главный экран и чек-ины
  getDashboard: () => request("/api/dashboard"),
  checkinSleep: (payload) =>
    request("/api/checkins/sleep", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkinStress: (payload) =>
    request("/api/checkins/stress", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkinNutrition: (payload) =>
    request("/api/checkins/nutrition", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkinActivity: (payload) =>
    request("/api/checkins/activity", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Назначения врача
  getOrders: () => request("/api/orders"),
  createOrder: (payload) =>
    request("/api/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  markOrderDone: (orderId) =>
    request(`/api/orders/${orderId}/done`, { method: "POST" }),
  deleteOrder: (orderId) =>
    request(`/api/orders/${orderId}`, { method: "DELETE" }),

  // ML-модель NHANES
  getMlRisks: () => request("/api/ml/risks"),
  getMlModelInfo: () => request("/api/ml/model-info"),

  // ИИ-Ассистент MedLab
  getCoachHistory: async () => {
    const data = await request("/api/coach/history");
    return {
      ...data,
      quick_starters: Array.isArray(data.quick_starters)
        ? data.quick_starters.map((s) => ({
            label: cleanUiText(s.label || "", { preserveNewlines: false }),
            prompt: cleanUiText(s.prompt || "", { preserveNewlines: false }),
          }))
        : [],
      context_badges: Array.isArray(data.context_badges)
        ? data.context_badges.map((b) => cleanUiText(b, { preserveNewlines: false }))
        : [],
      disclaimer: cleanUiText(
        data.disclaimer || "ИИ-Ассистент не ставит диагнозы и не назначает лечение",
        { preserveNewlines: false }
      ),
      messages: Array.isArray(data.messages)
        ? data.messages.map(normalizeCoachMessage)
        : [],
    };
  },
  sendCoachMessage: async (payload) => {
    const data = await request("/api/coach/message", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return {
      ...data,
      user_message: normalizeCoachMessage(data.user_message),
      assistant_message: normalizeCoachMessage(data.assistant_message),
    };
  },
  clearCoachHistory: () =>
    request("/api/coach/history", { method: "DELETE" }),

  // Вкладка «Анализы», Retest Tracker и «Общая картина / Итоги периода»
  getLabsMarkers: async (lang, gender) => {
    const params = new URLSearchParams();
    if (lang) params.set("lang", lang);
    if (gender) params.set("gender", gender);
    const qs = params.toString();
    const data = await request(`/api/labs/markers${qs ? `?${qs}` : ""}`);
    return sanitizeLabPayload(data);
  },
  getLabsOverview: async (lang) => {
    const data = await request(
      `/api/labs/overview${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`
    );
    return sanitizeLabPayload(data);
  },
  parseLabBlank: async (payload) => {
    const data = await request("/api/labs/parse", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return sanitizeLabPayload(data);
  },
  loadDemoLabDraft: async (presetId, lang) => {
    const data = await request("/api/labs/demo-draft", {
      method: "POST",
      body: JSON.stringify({ preset_id: presetId, lang }),
    });
    return sanitizeLabPayload(data);
  },
  confirmLabs: async (payload) => {
    const data = await request("/api/labs/confirm", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return {
      ...data,
      overview: sanitizeLabPayload(data.overview),
    };
  },
  setRetestDate: async (payload) => {
    const data = await request("/api/labs/retest-date", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return {
      ...data,
      overview: sanitizeLabPayload(data.overview),
    };
  },
  resetRetestDate: async (markerCode = "ALL", lang) => {
    const qs = lang ? `?lang=${encodeURIComponent(lang)}` : "";
    const data = await request(
      `/api/labs/retest-date/${encodeURIComponent(markerCode)}${qs}`,
      { method: "DELETE" }
    );
    return {
      ...data,
      overview: sanitizeLabPayload(data.overview),
    };
  },
  getPeriodSummary: async (days = "30", lang) => {
    const params = new URLSearchParams();
    if (days !== undefined && days !== null) params.set("days", String(days));
    if (lang) params.set("lang", lang);
    return request(`/api/summary/period?${params.toString()}`);
  },
};
