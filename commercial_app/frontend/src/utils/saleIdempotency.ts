/**
 * Tahap 10B-3. Only the SHA-256 fingerprint and UUID are persisted, never
 * cart contents or customer details. A timeout keeps the same key across
 * retries/reloads; a verified success removes it.
 *
 * Storage and WebCrypto are required: fail CLOSED instead of silently
 * generating a new key after a possibly committed transaction.
 */
export type SaleRequestKey = {
  key: string;
  storageKey: string;
};

const PREFIX = "bubiq:10b3:sale:";

function newUuidV4(): string {
  if (typeof crypto === "undefined" || !crypto.getRandomValues) {
    throw new Error("Random aman tidak tersedia di browser POS.");
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (v) => v.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isUuidV4(value: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

async function payloadSha256(payload: unknown): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle || typeof TextEncoder === "undefined") {
    throw new Error("WebCrypto tidak tersedia. POS tidak boleh menyimpan transaksi tanpa perlindungan retry.");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}

/**
 * One user + one exact checkout payload map to a stable UUID until success.
 * An ambiguous error MUST NOT clear this record.
 */
export async function getOrCreateSaleRequestKey(
  payload: unknown,
  userId: number | string | null | undefined,
): Promise<SaleRequestKey> {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("Kasir harus login kembali sebelum menyimpan nota.");
  }
  const hash = await payloadSha256(payload);
  const storageKey = `${PREFIX}${id}:${hash}`;
  let previous: string | null;
  try {
    previous = localStorage.getItem(storageKey);
  } catch {
    throw new Error("Penyimpanan lokal POS tidak tersedia. Periksa pengaturan browser/Electron.");
  }
  if (previous !== null) {
    if (!isUuidV4(previous)) {
      throw new Error("Kunci transaksi POS tersimpan tidak valid. Periksa status transaksi sebelumnya.");
    }
    return { key: previous, storageKey };
  }
  const key = newUuidV4();
  try {
    localStorage.setItem(storageKey, key);
  } catch {
    throw new Error("Gagal menyimpan kunci transaksi lokal. Tidak ada nota yang dikirim.");
  }
  return { key, storageKey };
}

export function clearSaleRequestKey(identity: SaleRequestKey): void {
  // Clear only the exact key used by the successful request. A concurrently
  // opened tab cannot erase another checkout's key by accident.
  try {
    if (localStorage.getItem(identity.storageKey) === identity.key) {
      localStorage.removeItem(identity.storageKey);
    }
  } catch {
    // The server has already committed; preserve the successful POS result.
  }
}
