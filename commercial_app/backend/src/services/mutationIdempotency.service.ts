import { createHash } from "crypto";
import type { Request } from "express";
import { PaymentIdempotencyError, type PaymentRequestIdentity } from "./paymentIdempotency.service";

/**
 * 10C-2B: opt-in idempotency for return/exchange/void/supplier-return writes.
 * Missing header preserves compatibility with older frontend builds; 10C-2A row lock still applies.
 * Once frontend is updated, its relevant actions always send the header.
 */
export type BubiqMutationKind =
  | "SALE_RETURN"
  | "SALE_EXCHANGE"
  | "SALE_VOID"
  | "SUPPLIER_RETURN_CREATE"
  | "SUPPLIER_RETURN_REPLACEMENT"
  | "SUPPLIER_RETURN_CREDIT"
  | "SUPPLIER_RETURN_CANCEL";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function identifyMutationRequest(
  req: Request,
  kind: BubiqMutationKind,
  recordId: number,
): PaymentRequestIdentity | null {
  const candidate = req.headers["idempotency-key"];
  // Backward compatible: clients without a key keep 10C-2A row locks.
  if (candidate === undefined) return null;
  const key = typeof candidate === "string" ? candidate.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key)) {
    throw new PaymentIdempotencyError("Idempotency-Key harus UUID v4.", 400);
  }
  if (!Number.isSafeInteger(recordId) || recordId <= 0) {
    throw new PaymentIdempotencyError("ID transaksi tidak valid.", 400);
  }
  const user = (req as Request & { user?: { id?: number } }).user;
  const fingerprint = createHash("sha256").update(canonical({
    kind, recordId, userId: user?.id ?? null,
    method: req.method.toUpperCase(),
    // URL is included to prevent cross-endpoint key/body reuse.
    url: req.originalUrl.split("?")[0],
    body: req.body,
  })).digest("hex");
  return { scope: `${kind}:${recordId}`, key, fingerprint };
}
