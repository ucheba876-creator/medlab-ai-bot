const TOKEN_KEY = "medlab_health_os_token";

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
    const err = new Error(data.detail || `Ошибка запроса (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request("/api/health"),
  loginTelegram: (initData) =>
    request("/api/auth/telegram", {
      method: "POST",
      body: JSON.stringify({ init_data: initData }),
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

  // Умный таймер фокуса
  getFocusPresets: () => request("/api/focus/presets"),
  startFocus: (payload) =>
    request("/api/focus/start", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  completeFocus: (sessionId, activeSeconds) =>
    request(`/api/focus/${sessionId}/complete`, {
      method: "POST",
      body: JSON.stringify({ active_seconds: activeSeconds }),
    }),

  // ML-модель NHANES
  getMlRisks: () => request("/api/ml/risks"),
  getMlModelInfo: () => request("/api/ml/model-info"),

  // ИИ-коуч и умные кнопки тяги
  getCoachHistory: () => request("/api/coach/history"),
  sendCoachMessage: (payload) =>
    request("/api/coach/message", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  markCoachDone: (messageId) =>
    request(`/api/coach/messages/${messageId}/done`, { method: "POST" }),
  clearCoachHistory: () =>
    request("/api/coach/history", { method: "DELETE" }),

  // Вкладка «Анализы» (28 маркеров, ручная проверка, светофор, Было/Стало, Шпаргалка врачу)
  getLabsOverview: (lang) =>
    request(`/api/labs/overview${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`),
  parseLabBlank: (payload) =>
    request("/api/labs/parse", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  loadDemoLabDraft: (presetId, lang) =>
    request("/api/labs/demo-draft", {
      method: "POST",
      body: JSON.stringify({ preset_id: presetId, lang }),
    }),
  confirmLabs: (payload) =>
    request("/api/labs/confirm", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  generateDoctorMemo: (payload = {}) =>
    request("/api/labs/memo", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
