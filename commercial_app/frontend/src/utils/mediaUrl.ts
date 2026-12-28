const API_BASE_URL =
  "http://127.0.0.1:3131/api";

const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, "");

export function getMediaUrl(value?: string | null) {
  const raw = String(value || "").trim();

  if (!raw) return "";

  if (
    raw.startsWith("http://") ||
    raw.startsWith("https://") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:") ||
    raw.startsWith("file:")
  ) {
    return raw;
  }

  if (raw.startsWith("/uploads/")) {
    return `${API_ORIGIN}${raw}`;
  }

  if (raw.startsWith("uploads/")) {
    return `${API_ORIGIN}/${raw}`;
  }

  return raw;
}