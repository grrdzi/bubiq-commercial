import axios from "axios";

export const API_BASE_URL =
  "http://127.0.0.1:3131/api";

export function getApiAssetBaseUrl() {
  return String(API_BASE_URL || "")
    .trim()
    .replace(/\/api\/?$/i, "")
    .replace(/\/+$/, "");
}

export function getMediaUrl(value?: string | null) {
  const raw = String(value || "").trim();

  if (!raw) return "";

  if (/^(data:|blob:|https?:\/\/|file:\/\/)/i.test(raw)) {
    return raw;
  }

  const baseUrl = getApiAssetBaseUrl();

  if (!baseUrl) return raw;

  if (raw.startsWith("/")) {
    return `${baseUrl}${raw}`;
  }

  return `${baseUrl}/${raw.replace(/^\/+/, "")}`;
}

const api = axios.create({
  baseURL: API_BASE_URL,
});

let sessionToastDispatched = false;

function getStoredToken() {
  const directToken = localStorage.getItem("token");

  if (directToken) {
    return directToken;
  }

  try {
    const authStorage = localStorage.getItem("auth-storage");
    const parsedAuthStorage = authStorage ? JSON.parse(authStorage) : null;

    const zustandToken =
      parsedAuthStorage?.state?.token ||
      parsedAuthStorage?.token ||
      null;

    if (zustandToken) {
      return zustandToken;
    }
  } catch {
    // Abaikan parse error localStorage supaya request tetap jalan.
  }

  return null;
}

function clearAuthStorage() {
  [
    "token",
    "user",
    "auth-storage",
    "authStore",
    "bubiq-auth",
  ].forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Abaikan error localStorage.
    }
  });
}

function notifySessionInactive() {
  if (sessionToastDispatched) return;

  sessionToastDispatched = true;

  window.dispatchEvent(
    new CustomEvent("bubiq-session-inactive", {
      detail: {
        message: "Sesi login sudah berakhir. Silakan login ulang.",
      },
    }),
  );

  window.setTimeout(() => {
    sessionToastDispatched = false;
  }, 3500);
}

function redirectToLogin() {
  const currentHash = window.location.hash || "";
  const currentPath = window.location.pathname || "";

  const alreadyOnLogin =
    currentHash.includes("/login") || currentPath.endsWith("/login");

  if (alreadyOnLogin) {
    return;
  }

  window.location.hash = "#/login";
}

api.interceptors.request.use((config) => {
  // Axios getUri uses the actual base/relative URL combination, including overrides.
  const effective = new URL(api.getUri(config), API_BASE_URL + "/");
  if (effective.origin !== "http://127.0.0.1:3131" ||
      effective.username || effective.password ||
      !(effective.pathname === "/api" || effective.pathname.startsWith("/api/"))) {
    throw new Error("Tujuan API tidak diizinkan.");
  }
  // Also require the configured base to stay fixed. Never attach bearer to a
  // different base (even when a caller supplies a valid-looking relative path).
  if (config.baseURL !== API_BASE_URL) {
    throw new Error("Base URL API tidak diizinkan.");
  }

  const token = getStoredToken();

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const requestUrl = String(error.config?.url || "");
    const fullUrl = String(error.config?.baseURL || "") + requestUrl;

    const isLoginRequest =
      requestUrl.includes("/auth/login") || fullUrl.includes("/auth/login");

    if (status === 401 && !isLoginRequest) {
      notifySessionInactive();
      clearAuthStorage();
      redirectToLogin();
    }

    return Promise.reject(error);
  },
);

export default api;
