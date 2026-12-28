import type { AxiosInstance, AxiosResponse } from "axios";
import { useAuthStore } from "../store/authStore";

/**
 * 10C-2B: Stable key for a byte-identical mutation until success.
 * Persist only SHA-256 + UUID, never the transaction data.
 * Timeout or uncertain failure deliberately leaves the key for retry.
 */
const PREFIX = "bubiq:10c2b:mutation:";

function uuidV4(): string {
  if (typeof crypto === "undefined" || !crypto.getRandomValues) {
    throw new Error("Random aman tidak tersedia; transaksi tidak dikirim.");
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function validUuid(s: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s);
}

async function digestPayload(value: unknown): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle || typeof TextEncoder === "undefined") {
    throw new Error("WebCrypto tidak tersedia; transaksi tidak dikirim tanpa pelindung retry.");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sendProtectedMutation(
  api: AxiosInstance,
  method: "POST" | "PATCH",
  url: string,
  payload?: unknown,
): Promise<AxiosResponse<any>> {
  const uid = Number(useAuthStore.getState().user?.id);
  if (!Number.isSafeInteger(uid) || uid <= 0) {
    throw new Error("Sesi login tidak valid; silakan login kembali.");
  }
  const digest = await digestPayload({ method, url, uid, payload: payload ?? null });
  const storageKey = `${PREFIX}${uid}:${digest}`;
  let key: string | null;
  try {
    key = localStorage.getItem(storageKey);
    if (key !== null && !validUuid(key)) {
      throw new Error("Kunci retry lokal rusak. Periksa histori sebelum mencoba kembali.");
    }
    if (key === null) {
      key = uuidV4();
      localStorage.setItem(storageKey, key);
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Penyimpanan lokal tidak tersedia; transaksi tidak dikirim.");
  }
  // Any error (including timeout and 409) intentionally keeps the identity.
  const response = await api.request({ method, url, data: payload, headers: { "Idempotency-Key": key } });
  try {
    if (localStorage.getItem(storageKey) === key) localStorage.removeItem(storageKey);
  } catch { /* server committed successfully; do not obscure response */ }
  return response;
}
