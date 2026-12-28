import { createHash } from "crypto";
import type { Request } from "express";
import {
  PaymentIdempotencyError,
  type PaymentRequestIdentity,
} from "./paymentIdempotency.service";

/**
 * Tahap 10B-3: a POS submission must identify one intentional checkout.
 * The same UUID + same payload replays its first committed response.
 * Different UUIDs represent distinct sales (even when products match).
 * Never trust a user ID supplied in the request body.
 */
const UUID_V4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((key) =>
      `${JSON.stringify(key)}:${canonical(obj[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function identifySaleRequest(req: Request): PaymentRequestIdentity {
  const raw = req.headers["idempotency-key"];
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!UUID_V4.test(key)) {
    throw new PaymentIdempotencyError(
      "POS membutuhkan Idempotency-Key UUID v4. Perbarui frontend Bubiq ke Tahap 10B-3.",
      428,
    );
  }
  const userId = Number((req as any).user?.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new PaymentIdempotencyError("Sesi kasir tidak valid, silakan login ulang.", 401);
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new PaymentIdempotencyError("Data transaksi POS tidak valid", 400);
  }

  const fingerprint = createHash("sha256")
    .update(canonical({ userId, body: req.body }))
    .digest("hex");

  return {
    scope: `SALE_CREATE:USER:${userId}`,
    key: key.toLowerCase(),
    fingerprint,
  };
}
