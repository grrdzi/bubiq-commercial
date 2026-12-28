/**
 * Tahap 10B-2: key persists within this browser tab across a network timeout
 * and page reload. Success clears the key, so the next intentional payment
 * gets a new identity. An edited form uses a new identity; always review the
 * payment history before editing a form after an uncertain network error.
 */
const PREFIX = "bubiq:10b2:payment:";

function newUuidV4(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function keyFor(kind: "customer" | "supplier", id: number) {
  return `${PREFIX}${kind}:${id}`;
}

function fingerprint(form: FormData): string {
  const fields: string[] = [];
  form.forEach((value, key) => {
    if (typeof value === "string") fields.push(JSON.stringify([key, value]));
    else fields.push(JSON.stringify([key, value.name, value.size, value.type, value.lastModified]));
  });
  return JSON.stringify(fields.sort());
}

export function getPaymentIdempotencyKey(
  kind: "customer" | "supplier",
  id: number,
  form: FormData,
): string {
  const storageKey = keyFor(kind, id);
  const signature = fingerprint(form);
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored) as { signature?: string; key?: string };
      if (parsed.signature === signature && parsed.key) return parsed.key;
    }
  } catch {
    // Some browser contexts disable sessionStorage. A fresh key is still safe
    // within one request but not across reloads; do not interrupt checkout.
  }
  const key = newUuidV4();
  try { sessionStorage.setItem(storageKey, JSON.stringify({ signature, key })); } catch { /* storage unavailable */ }
  return key;
}

export function clearPaymentIdempotencyKey(kind: "customer" | "supplier", id: number) {
  try { sessionStorage.removeItem(keyFor(kind, id)); } catch { /* ignore */ }
}
