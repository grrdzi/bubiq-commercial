/**
 * Bubiq Commercial M2B3C2B — transactional allocation for real customer-debt payments.
 *
 * POLICY: PRO_RATA, fixed by the owner (2026-12-18). Cents are exact bigint.
 * Financial side effect: ONLY append ALLOCATE liability events, never create a
 * second customer payment, cash entry, or financial account credit.
 *
 * The caller MUST hold SELECT ... FOR UPDATE on sales.id until transaction commit
 * and MUST create the customer_payments row inside the SAME Prisma transaction.
 * The existing payCustomerDebt controller satisfies both requirements.
 *
 * Endpoints to ADD / UPDATE / CONVERT third-party services remain disabled (503).
 * This service is not a substitute for recording ASSESS / REDUCE obligations.
 * Runtime, Prisma CLI and historical migrations must remain LOCKED.
 */
import type { Prisma } from "@prisma/client";
import {
  calculateThirdPartyLiability,
  formatThirdPartyCents,
  parseThirdPartyCents,
  type ThirdPartyEventType,
} from "./commercialPassThroughLedger.service";
import { previewCommercialPaymentAllocation, hasOnlyFullyReducedThirdPartyHistory, reviewThirdPartyLedgerSnapshot, splitPartnerCentsExact } from "./commercialPaymentAllocationPreview.service";
import { loadThirdPartyReviewSnapshot } from "./commercialThirdPartyLifecycle.service";

export class CommercialLiabilityIntegrityError extends Error {
  readonly code = "COMMERCIAL_LIABILITY_RECONCILIATION_REQUIRED";
  constructor(message: string) {
    super(message);
    this.name = "CommercialLiabilityIntegrityError";
  }
}

type AllocationResult = {
  policy: "PRO_RATA";
  payment_id: number;
  partner_allocated: string;
  store_allocated: string;
  event_count: number;
  state: "NO_LIABILITY" | "ALLOCATED" | "ALREADY_ALLOCATED";
};

type ObligationPortion = { id: number; remaining: bigint };
type StoredLiabilityEvent = {
  id: number; event_type: string; amount: unknown;
  customer_payment_id: number | null;
};
type StoredObligation = { id: number; entries: StoredLiabilityEvent[] };
type StoredPayment = { id: number; payment_amount: unknown };

function integrity(message: string): never {
  throw new CommercialLiabilityIntegrityError(message);
}

function toCents(value: unknown, label: string): bigint {
  try {
    return parseThirdPartyCents(String(value ?? ""));
  } catch {
    return integrity(`Nominal ${label} di database tidak valid.`);
  }
}

function asPositiveId(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) integrity(`${label} tidak valid.`);
  return value;
}

// Preserve the existing public API and CommercialLiabilityIntegrityError.
// The exact splitter is shared with the staged remittance replay.
export function splitPartnerCentsByObligation(
  total: bigint, items: readonly ObligationPortion[],
): Array<{ id: number; cents: bigint }> {
  return splitPartnerCentsExact(total, items, integrity);
}

/**
 * Post allocation for a payment that has already been persisted by the caller.
 * Any error rolls back the WHOLE outer transaction, including the payment row.
 * Directly coupled to the existing sale-row lock in payCustomerDebt.
 */
export async function postCommercialLiabilityAllocationForCustomerPayment(
  tx: Prisma.TransactionClient,
  args: { saleId: number; paymentId: number; createdBy?: number | null },
): Promise<AllocationResult> {
  const saleId = asPositiveId(args.saleId, "ID penjualan");
  const paymentId = asPositiveId(args.paymentId, "ID pembayaran");
  const sale = await tx.sales.findUnique({
    where: { id: saleId },
    select: { id: true, grand_total: true, pass_through_total: true,
      sale_print_items: { select: { charge_mode: true } } },
  });
  if (!sale) integrity("Nota pelanggan tidak ditemukan.");
  const currentPayment = await tx.customer_payments.findUnique({
    where: { id: paymentId },
    select: { id: true, sale_id: true, payment_amount: true },
  });
  if (!currentPayment || currentPayment.sale_id !== saleId) {
    integrity("Pembayaran tidak terkait dengan nota yang sama.");
  }
  const paymentCents = toCents(currentPayment.payment_amount, "pembayaran");
  if (paymentCents <= 0n) integrity("Pembayaran harus lebih besar dari nol.");
  const partnerBilledCents = toCents(sale.pass_through_total, "titipan");

  const obligations = (await tx.third_party_service_obligations.findMany({
    where: { sale_id: saleId },
    orderBy: { id: "asc" },
    include: { entries: { orderBy: { id: "asc" } } },
  })) as StoredObligation[];
  if (partnerBilledCents === 0n) {
    const hasPrintHistory = sale.sale_print_items.some(p => p.charge_mode.trim().toUpperCase() === "PASS_THROUGH");
    if (obligations.length === 0) {
      // Ordinary sales retain the existing no-op; orphan titipan rows do not
      // qualify as ordinary history, even if their header total is zero.
      if (hasPrintHistory) integrity("Baris titipan tanpa kewajiban perlu rekonsiliasi.");
    } else {
      // M4I: allow a zero-total sale with retained, completely cancelled
      // ASSESS/REDUCE history only. The caller has already recorded this real
      // payment and holds the same sale lock; do not append any ALLOCATE.
      const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!snapshot || !hasOnlyFullyReducedThirdPartyHistory(snapshot) ||
          reviewThirdPartyLedgerSnapshot(snapshot).state !== "STRUCTURE_OK" ||
          snapshot.customer_payments[snapshot.customer_payments.length - 1]?.id !== paymentId) {
        integrity("Riwayat titipan nol belum terbukti dibatalkan tanpa aktivitas dana.");
      }
    }
    return { policy: "PRO_RATA", payment_id: paymentId, partner_allocated: "0.00",
      store_allocated: formatThirdPartyCents(paymentCents), event_count: 0, state: "NO_LIABILITY" };
  }
  if (obligations.length === 0) {
    integrity("Tagihan titipan belum memiliki ledger kewajiban yang lengkap.");
  }
  // Returns/exchanges can change the effective invoice total independently of
  // sales.grand_total. Until they are reconciled against the liability ledger,
  // reject only those third-party invoices; ordinary BTP-parity sales are intact.
  const [returnCount, exchangeCount] = await Promise.all([
    tx.returns.count({ where: { sale_id: saleId } }),
    tx.exchange_transactions.count({ where: { sale_id: saleId } }),
  ]);
  if (returnCount > 0 || exchangeCount > 0) {
    integrity("Nota titipan dengan retur/exchange perlu rekonsiliasi terpisah.");
  }
  const storeBillCents = toCents(sale.grand_total, "omzet nota");
  const invoiceCents = storeBillCents + partnerBilledCents;
  const outstanding: ObligationPortion[] = [];
  const allocatedPerPayment = new Map<number, bigint>();
  let ledgerBilled = 0n;
  let ledgerAllocated = 0n;
  const seenAllocationKey = new Set<string>();
  let existingForCurrent = false;
  for (const obligation of obligations) {
    const events = obligation.entries.map((e) => ({
      event_type: e.event_type as ThirdPartyEventType, amount: String(e.amount),
    }));
    if (events.length === 0 || events[0].event_type !== "ASSESS") {
      integrity("Setiap kewajiban harus memiliki penetapan tagihan ASSESS pertama.");
    }
    if (events.some(e => e.event_type === "REFUND")) {
      integrity("Nota pernah direfund; rekonsiliasi refund diperlukan sebelum pembayaran baru.");
    }
    const balance = calculateThirdPartyLiability(events);
    const billed = toCents(balance.billed, "tagihan kewajiban");
    const allocated = toCents(balance.allocated, "alokasi kewajiban");
    const remain = toCents(balance.customerOutstanding, "sisa kewajiban");
    ledgerBilled += billed;
    ledgerAllocated += allocated;
    outstanding.push({ id: obligation.id, remaining: remain });
    for (const e of obligation.entries) {
      if (e.event_type !== "ALLOCATE") continue;
      if (typeof e.customer_payment_id !== "number" || !Number.isSafeInteger(e.customer_payment_id) || e.customer_payment_id <= 0) {
        integrity("Ada alokasi titipan tanpa sumber pembayaran pelanggan.");
      }
      const key = `${obligation.id}:${e.customer_payment_id}`;
      if (seenAllocationKey.has(key)) integrity("Alokasi ganda pada satu kewajiban dan pembayaran.");
      seenAllocationKey.add(key);
      const cents = toCents(e.amount, "alokasi pembayaran sebelumnya");
      allocatedPerPayment.set(e.customer_payment_id,
        (allocatedPerPayment.get(e.customer_payment_id) || 0n) + cents);
      if (e.customer_payment_id === paymentId) existingForCurrent = true;
    }
  }
  if (ledgerBilled !== partnerBilledCents) {
    integrity("Total ledger tidak cocok dengan tagihan titipan pada nota.");
  }
  const payments = (await tx.customer_payments.findMany({
    where: { sale_id: saleId },
    orderBy: { id: "asc" },
    select: { id: true, payment_amount: true },
  })) as StoredPayment[];
  if (payments.length === 0 || payments[payments.length - 1].id !== paymentId) {
    integrity("Pembayaran harus menjadi entri terakhir pada transaksi terkunci.");
  }
  const paymentIds = new Set(payments.map(p => p.id));
  if ([...allocatedPerPayment.keys()].some(id => !paymentIds.has(id))) {
    integrity("Ledger menunjuk pembayaran dari transaksi lain.");
  }

  // Replay validation: reconstruct the *entire* payment allocation history.
  // This also rejects late-added third-party charges on a partially paid sale
  // unless prior payments have been reconciled explicitly.
  let remainingStore = storeBillCents;
  let remainingPartner = partnerBilledCents;
  let expectedCurrentStore = 0n;
  let expectedCurrentPartner = 0n;
  for (const payment of payments) {
    const amount = toCents(payment.payment_amount, "riwayat pembayaran");
    if (amount <= 0n || amount > remainingStore + remainingPartner) {
      integrity("Riwayat pembayaran melebihi saldo invoice; perlu rekonsiliasi.");
    }
    const expected = previewCommercialPaymentAllocation({
      store_outstanding: formatThirdPartyCents(remainingStore),
      third_party_outstanding: formatThirdPartyCents(remainingPartner),
      payment_amount: formatThirdPartyCents(amount), policy: "PRO_RATA",
    });
    const allocatedStore = toCents(expected.store_allocated, "alokasi toko");
    const allocatedPartner = toCents(expected.third_party_allocated, "alokasi titipan");
    if (payment.id === paymentId) {
      expectedCurrentStore = allocatedStore;
      expectedCurrentPartner = allocatedPartner;
    } else if ((allocatedPerPayment.get(payment.id) || 0n) !== allocatedPartner) {
      integrity("Pembayaran lama belum direkonsiliasi sesuai kebijakan pro-rata.");
    }
    remainingStore -= allocatedStore;
    remainingPartner -= allocatedPartner;
  }
  if (existingForCurrent) {
    if ((allocatedPerPayment.get(paymentId) || 0n) !== expectedCurrentPartner) {
      integrity("Alokasi pembayaran berulang memiliki nominal tidak konsisten.");
    }
    return { policy: "PRO_RATA", payment_id: paymentId,
      partner_allocated: formatThirdPartyCents(expectedCurrentPartner),
      store_allocated: formatThirdPartyCents(expectedCurrentStore),
      event_count: 0, state: "ALREADY_ALLOCATED" };
  }
  if ((allocatedPerPayment.get(paymentId) || 0n) !== 0n) {
    integrity("Pembayaran ini memiliki alokasi yang tidak lengkap.");
  }
  if (expectedCurrentPartner > partnerBilledCents - ledgerAllocated) {
    integrity("Dana titipan yang akan dialokasikan melebihi saldo ledger.");
  }
  const distributed = splitPartnerCentsByObligation(expectedCurrentPartner, outstanding);
  let eventCount = 0;
  for (const row of distributed) {
    if (row.cents === 0n) continue;
    await tx.third_party_liability_events.create({
      data: {
        obligation_id: row.id,
        event_type: "ALLOCATE",
        amount: formatThirdPartyCents(row.cents),
        customer_payment_id: paymentId,
        idempotency_key: `CMBQ-ALLOC-P${paymentId}-O${row.id}`,
        notes: "Alokasi pro-rata pembayaran pelanggan; bukan penerimaan kas baru.",
        created_by: args.createdBy || null,
      },
    });
    eventCount++;
  }
  return { policy: "PRO_RATA", payment_id: paymentId,
    partner_allocated: formatThirdPartyCents(expectedCurrentPartner),
    store_allocated: formatThirdPartyCents(expectedCurrentStore),
    event_count: eventCount, state: "ALLOCATED" };
}

/** Default refund policy: only refundable funds held, not funds remitted. */
export function previewCommercialHeldFundsRefund(
  heldForThirdParty: string, alreadyRemitted: string, requestedRefund: string,
): { refundable: string; blocked: string; needsPartnerRecovery: boolean } {
  const held = toCents(heldForThirdParty, "titipan dipegang");
  const sent = toCents(alreadyRemitted, "titipan diserahkan");
  const request = toCents(requestedRefund, "refund diminta");
  if (request <= 0n || held + sent < request) {
    integrity("Refund harus positif dan tidak boleh melebihi dana titipan diterima.");
  }
  const allowed = request < held ? request : held;
  return {
    refundable: formatThirdPartyCents(allowed),
    blocked: formatThirdPartyCents(request - allowed),
    needsPartnerRecovery: request > allowed,
  };
}
