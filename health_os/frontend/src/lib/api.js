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
};
