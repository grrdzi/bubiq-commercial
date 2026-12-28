import { createHash } from "crypto";
import fs from "fs";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";

/**
 * Tahap 10B-2. Each key is reserved and COMPLETED in the SAME database
 * transaction as the payment/ledger writes. Concurrent requests sharing a
 * key wait on PostgreSQL's unique index; rolled-back requests can retry.
 * Do not move these calls outside the interactive Prisma transaction.
 */
export class PaymentIdempotencyError extends Error {
  constructor(message: string, public readonly httpStatus: number) {
    super(message);
    this.name = "PaymentIdempotencyError";
  }
}

export interface PaymentRequestIdentity {
  scope: string;
  key: string;
  fingerprint: string;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((part) => canonical(part)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((key) =>
      `${JSON.stringify(key)}:${canonical(obj[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function identifyPaymentRequest(
  req: Request,
  kind: "CUSTOMER_DEBT_PAYMENT" | "SUPPLIER_DEBT_PAYMENT",
  recordId: number,
): PaymentRequestIdentity {
  const candidate = req.headers["idempotency-key"];
  const key = typeof candidate === "string" ? candidate.trim() : "";
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) {
    throw new PaymentIdempotencyError(
      "Idempotency-Key wajib berupa UUID v4. Perbarui frontend Bubiq ke Tahap 10B-2.",
      428,
    );
  }
  if (!Number.isSafeInteger(recordId) || recordId <= 0) {
    throw new PaymentIdempotencyError("ID nota tidak valid", 400);
  }
  const file = req.file as Express.Multer.File | undefined;
  // Hash the bytes, not the randomly generated multer filename. This also
  // rejects a reused key with a different proof document.
  const proof = file
    ? {
        sha256: createHash("sha256").update(fs.readFileSync(file.path)).digest("hex"),
        size: file.size,
        mime: file.mimetype,
      }
    : null;
  const user = (req as Request & { user?: { id?: number } }).user;
  const requestBytes = canonical({
    recordId,
    kind,
    userId: user?.id ?? null,
    body: req.body,
    proof,
  });
  return {
    scope: `${kind}:${recordId}`,
    key: key.toLowerCase(),
    fingerprint: createHash("sha256").update(requestBytes).digest("hex"),
  };
}

export async function reservePaymentRequest(
  tx: Prisma.TransactionClient,
  request: PaymentRequestIdentity,
): Promise<{ replayed: false } | { replayed: true; saved: any }> {
  // The unique index is also a cross-process lock. ON CONFLICT DO NOTHING
  // blocks on an uncommitted prior insertion, then continues after commit.
  const inserted = await tx.$executeRaw`
    INSERT INTO public.bubiq_idempotency_requests
      (scope, request_key, request_hash)
    VALUES (${request.scope}, ${request.key}, ${request.fingerprint})
    ON CONFLICT (scope, request_key) DO NOTHING
  `;
  if (inserted === 1) return { replayed: false };
  const previous = await tx.$queryRaw<Array<{
    request_hash: string;
    response_json: unknown;
  }>>`
    SELECT request_hash, response_json
    FROM public.bubiq_idempotency_requests
    WHERE scope = ${request.scope} AND request_key = ${request.key}
    FOR UPDATE
  `;
  const row = previous[0];
  if (!row) {
    throw new PaymentIdempotencyError("Status pembayaran belum pasti. Coba lagi menggunakan kunci yang sama.", 503);
  }
  if (row.request_hash !== request.fingerprint) {
    throw new PaymentIdempotencyError(
      "Kunci pembayaran sudah digunakan dengan rincian berbeda. Periksa histori sebelum membuat pembayaran baru.",
      409,
    );
  }
  if (row.response_json === null) {
    throw new PaymentIdempotencyError("Pembayaran dengan kunci ini masih diproses. Ulangi dengan kunci yang sama.", 503);
  }
  return { replayed: true, saved: row.response_json };
}

export async function completePaymentRequest(
  tx: Prisma.TransactionClient,
  request: PaymentRequestIdentity,
  payload: unknown,
): Promise<void> {
  const json = JSON.stringify(payload);
  if (!json || json === "null") {
    throw new Error("Tidak dapat menyimpan respons pembayaran kosong");
  }
  const count = await tx.$executeRaw`
    UPDATE public.bubiq_idempotency_requests
    SET response_json = CAST(${json} AS jsonb), completed_at = NOW()
    WHERE scope = ${request.scope}
      AND request_key = ${request.key}
      AND request_hash = ${request.fingerprint}
      AND response_json IS NULL
  `;
  if (count !== 1) {
    throw new Error("Penyimpanan idempotensi pembayaran gagal; transaksi dibatalkan");
  }
}
