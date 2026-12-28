import { createHash } from "crypto";
/**
 * Bubiq Commercial M2B3C2A — PURE PAYMENT ALLOCATION PREVIEW AND READ-ONLY REVIEW.
 * NO DATABASE OPERATIONS, NO FINANCIAL ENTRIES AND NO CHANGES TO LIVE SALES.
 * Allocation preview requires an explicit policy. M4G review uses the existing OWNER-approved PRO_RATA payment policy.
 */
import { calculateThirdPartyLiability, formatThirdPartyCents, parseThirdPartyCents, type ThirdPartyMoney, type ThirdPartyEventType, type ThirdPartyLedgerBalance } from "./commercialPassThroughLedger.service";

export type ThirdPartyAllocationPolicy =
  | "STORE_FIRST"
  | "THIRD_PARTY_FIRST"
  | "PRO_RATA"
  | "EXPLICIT";

export type PaymentAllocationPreviewInput = {
  store_outstanding: ThirdPartyMoney;
  third_party_outstanding: ThirdPartyMoney;
  payment_amount: ThirdPartyMoney;
  policy: ThirdPartyAllocationPolicy;
  explicit_store_amount?: ThirdPartyMoney;
  explicit_third_party_amount?: ThirdPartyMoney;
};

export type PaymentAllocationPreview = {
  policy: ThirdPartyAllocationPolicy;
  payment: string;
  store_allocated: string;
  third_party_allocated: string;
  store_outstanding_after: string;
  third_party_outstanding_after: string;
  total_outstanding_after: string;
  canonical_invoice_remaining: string;
  is_fully_settled: boolean;
};

const MAX_CENTS = 99999999999999n;
const min = (a: bigint, b: bigint) => a < b ? a : b;

export function previewCommercialPaymentAllocation(
  input: PaymentAllocationPreviewInput,
): PaymentAllocationPreview {
  const store = parseThirdPartyCents(input.store_outstanding);
  const partner = parseThirdPartyCents(input.third_party_outstanding);
  const payment = parseThirdPartyCents(input.payment_amount);
  const total = store + partner;
  if (total > MAX_CENTS) throw new Error("Jumlah kewajiban melebihi batas nominal");
  if (payment <= 0n) throw new Error("Pembayaran wajib lebih dari nol");
  if (payment > total) throw new Error("Pembayaran melebihi sisa tagihan");

  let toStore: bigint;
  let toPartner: bigint;
  switch (input.policy) {
    case "STORE_FIRST":
      toStore = min(store, payment);
      toPartner = payment - toStore;
      break;
    case "THIRD_PARTY_FIRST":
      toPartner = min(partner, payment);
      toStore = payment - toPartner;
      break;
    case "PRO_RATA":
      // Exact integer arithmetic: half-cent tie goes to partner; store is residual.
      // Full settlement allocates all remaining amounts without residual rounding.
      toPartner = payment === total ? partner : (payment * partner + total / 2n) / total;
      toPartner = min(toPartner, partner);
      toStore = payment - toPartner;
      // For extreme cent-level balances, cap and rebalance, preserving conservation.
      if (toStore > store) {
        toStore = store;
        toPartner = payment - toStore;
      }
      break;
    case "EXPLICIT":
      if (input.explicit_store_amount === undefined || input.explicit_third_party_amount === undefined) {
        throw new Error("Alokasi manual wajib menentukan kedua nominal");
      }
      toStore = parseThirdPartyCents(input.explicit_store_amount);
      toPartner = parseThirdPartyCents(input.explicit_third_party_amount);
      break;
    default:
      throw new Error("Kebijakan alokasi harus dipilih secara eksplisit");
  }
  if (toStore < 0n || toPartner < 0n || toStore > store || toPartner > partner) {
    throw new Error("Alokasi melebihi saldo masing-masing komponen");
  }
  if (toStore + toPartner !== payment) throw new Error("Total alokasi harus sama persis dengan pembayaran");
  const remainStore = store - toStore;
  const remainPartner = partner - toPartner;
  return {
    policy: input.policy,
    payment: formatThirdPartyCents(payment),
    store_allocated: formatThirdPartyCents(toStore),
    third_party_allocated: formatThirdPartyCents(toPartner),
    store_outstanding_after: formatThirdPartyCents(remainStore),
    third_party_outstanding_after: formatThirdPartyCents(remainPartner),
    total_outstanding_after: formatThirdPartyCents(remainStore + remainPartner),
    canonical_invoice_remaining: formatThirdPartyCents(total - payment),
    is_fully_settled: remainStore === 0n && remainPartner === 0n,
  };
}

/**
 * Largest remainder allocation: sums EXACTLY to target, deterministic ties by id.
 * No obligation receives more than its outstanding amount.
 */
export function splitPartnerCentsExact(
  total: bigint, items: readonly { id: number; remaining: bigint }[],
  integrity: (message: string) => never = (message) => { throw new Error(message); },
): Array<{ id: number; cents: bigint }> {
  if (total < 0n) integrity("Alokasi dana pihak ketiga tidak boleh negatif.");
  if (new Set(items.map(x => x.id)).size !== items.length ||
      items.some(x => !Number.isSafeInteger(x.id) || x.id <= 0 || x.remaining < 0n)) {
    integrity("Daftar kewajiban pihak ketiga tidak valid.");
  }
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const capacity = sorted.reduce((s, x) => s + x.remaining, 0n);
  if (total > capacity) integrity("Alokasi pihak ketiga melebihi saldo terutang.");
  if (capacity === 0n) {
    if (total !== 0n) integrity("Tidak ada saldo kewajiban.");
    return sorted.map(x => ({ id: x.id, cents: 0n }));
  }
  const work = sorted.map(x => {
    const product = total * x.remaining;
    return {
      id: x.id, capacity: x.remaining,
      cents: product / capacity,
      remainder: product % capacity,
    };
  });
  let rest = total - work.reduce((s, x) => s + x.cents, 0n);
  const priority = [...work].sort((a, b) =>
    a.remainder === b.remainder ? a.id - b.id : a.remainder > b.remainder ? -1 : 1,
  );
  for (const row of priority) {
    if (rest === 0n) break;
    if (row.cents < row.capacity) { row.cents++; rest--; }
  }
  if (rest !== 0n || work.some(x => x.cents > x.capacity)) {
    integrity("Distribusi sen tidak konsisten.");
  }
  return work.map(x => ({ id: x.id, cents: x.cents }));
}

// M4G: structural read-only reconciliation. No payment allocation or posting.
// A successful check is NOT proof of per-obligation historical distribution, available cash,
// or authorization to remit; the existing mutation gates remain closed.
type ReviewSnapshot = {
  id: number;
  pass_through_total: unknown;
  grand_total: unknown;
  paid_amount: unknown;
  sale_print_items: readonly {
    id: number; charge_mode: string; is_active: boolean; total_price: unknown; qty: unknown; unit_price: unknown;
    cancelled_at: Date | null; cancelled_by: number | null; cancel_reason: string | null;
  }[];
  customer_payments: readonly { id: number; payment_amount: unknown; payment_method: string | null; created_by: number | null; }[];
  third_party_service_obligations: readonly {
    id: number; sale_print_item_id: number | null; payee_name: string; service_name: string;
    entries: readonly {
      id: number; event_type: string; amount: unknown; customer_payment_id: number | null;
      created_by: number | null; idempotency_key: string | null; notes: string | null;
      financial_entry_id: number | null;
      financial_entry: {
        direction: string; category: string; amount: unknown;
        reference_type: string | null; reference_id: number | null;
        account: { code: string }; balance_before: unknown; balance_after: unknown;
        transfer_group: string | null; created_by: number | null;
        _count: { third_party_liability_events: number };
      } | null;
    }[];
  }[];
  _count: { returns: number; exchange_transactions: number };
};

// M4I: a cancelled row is evidence, not a deleted or zeroed historical amount.
// Only a first ASSESS followed by positive REDUCE events with no fund references
// can qualify; the final reduction must equal the retained cancelled row value.
function isFullyReducedThirdPartyRow(
  item: ReviewSnapshot["sale_print_items"][number],
  obligation: ReviewSnapshot["third_party_service_obligations"][number],
): boolean {
  if (item.charge_mode !== "PASS_THROUGH" || item.is_active ||
      !item.cancelled_at || !(typeof item.cancelled_by === "number" &&
        Number.isSafeInteger(item.cancelled_by) && item.cancelled_by > 0) ||
      !item.cancel_reason?.trim() || obligation.sale_print_item_id !== item.id ||
      !obligation.payee_name.trim() || !obligation.service_name.trim()) return false;
  const entries = obligation.entries;
  if (entries.length < 2 || entries[0].event_type !== "ASSESS" ||
      entries.slice(1).some(e => e.event_type !== "REDUCE") ||
      entries.some(e => e.customer_payment_id !== null || e.financial_entry_id !== null)) return false;
  try {
    const balance = calculateThirdPartyLiability(entries.map(e => ({
      event_type: e.event_type as ThirdPartyEventType, amount: String(e.amount),
    })));
    const finalAmount = parseThirdPartyCents(String(entries[entries.length - 1].amount));
    return balance.billed === "0.00" && balance.allocated === "0.00" &&
      balance.heldForThirdParty === "0.00" && balance.remitted === "0.00" &&
      finalAmount > 0n && finalAmount === parseThirdPartyCents(String(item.total_price));
  } catch {
    return false;
  }
}

// True only when *all* titipan rows and obligations are paired, inactive,
// completely reduced, and have never referenced actual money.
export function hasOnlyFullyReducedThirdPartyHistory(sale: ReviewSnapshot): boolean {
  try {
    if (parseThirdPartyCents(String(sale.pass_through_total)) !== 0n) return false;
    const items = sale.sale_print_items.filter(p => p.charge_mode.trim().toUpperCase() === "PASS_THROUGH");
    const obligations = sale.third_party_service_obligations;
    if (!items.length || items.length !== obligations.length) return false;
    const seen = new Set<number>();
    for (const obligation of obligations) {
      const item = items.find(p => p.id === obligation.sale_print_item_id);
      if (!item || seen.has(item.id) || !isFullyReducedThirdPartyRow(item, obligation)) return false;
      seen.add(item.id);
    }
    return seen.size === items.length;
  } catch {
    return false;
  }
}

// M4K: validate the exact single-account OUT evidence, not merely its category.
type ReviewEvent = ReviewSnapshot["third_party_service_obligations"][number]["entries"][number];
export function hasExactRemittanceFinancialLink(event: ReviewEvent, obligationId: number): boolean {
  const entry = event.financial_entry;
  if (event.event_type !== "REMIT" || event.customer_payment_id !== null ||
      !event.financial_entry_id || !entry || entry.direction !== "OUT" ||
      entry.category !== "THIRD_PARTY_REMITTANCE" || entry.reference_type !== "THIRD_PARTY_OBLIGATION" ||
      entry.reference_id !== obligationId || entry.transfer_group !== null ||
      !["CASH_STORAGE", "BUSINESS_BANK"].includes(entry.account.code) ||
      typeof event.created_by !== "number" || !Number.isSafeInteger(event.created_by) ||
      event.created_by <= 0 || entry.created_by !== event.created_by ||
      entry._count.third_party_liability_events !== 1) return false;
  try {
    const amount = parseThirdPartyCents(String(event.amount));
    const before = parseThirdPartyCents(String(entry.balance_before));
    const after = parseThirdPartyCents(String(entry.balance_after));
    return amount > 0n && parseThirdPartyCents(String(entry.amount)) === amount &&
      before >= amount && before - amount === after;
  } catch { return false; }
}

// M4K: additionally prove the per-recipient distribution for every stored payment.
// No write or new allocation policy. Fail closed if assessment/reduction history
// follows any actual allocation or the original deterministic split cannot be replayed.
export function hasExactRemittanceAllocationHistory(sale: ReviewSnapshot): boolean {
  try {
    const review = reviewThirdPartyLedgerSnapshot(sale);
    if (review.state !== "STRUCTURE_OK") return false;
    const money = (v: unknown) => parseThirdPartyCents(String(v));
    const obligations = sale.third_party_service_obligations;
    const events = obligations.flatMap(o => o.entries).sort((a, b) => a.id - b.id);
    if (new Set(events.map(e => e.id)).size !== events.length) return false;
    let fundsAllocated = false;
    for (const event of events) {
      if (event.event_type === "ALLOCATE") fundsAllocated = true;
      if (fundsAllocated && (event.event_type === "ASSESS" || event.event_type === "REDUCE")) return false;
    }
    const remaining = new Map(review.obligations.map(o => [o.id, money(o.balance.billed)]));
    let remainingStore = money(sale.grand_total);
    let remainingPartner = money(sale.pass_through_total);
    if (remainingPartner <= 0n) return false;
    const historical = new Map<string, bigint>();
    for (const obligation of obligations) {
      for (const event of obligation.entries) {
        if (event.event_type !== "ALLOCATE") continue;
        const key = `${obligation.id}:${event.customer_payment_id}`;
        if (historical.has(key)) return false;
        historical.set(key, money(event.amount));
      }
    }
    for (const payment of [...sale.customer_payments].sort((a, b) => a.id - b.id)) {
      const expected = previewCommercialPaymentAllocation({
        store_outstanding: formatThirdPartyCents(remainingStore),
        third_party_outstanding: formatThirdPartyCents(remainingPartner),
        payment_amount: formatThirdPartyCents(money(payment.payment_amount)), policy: "PRO_RATA",
      });
      const parts = splitPartnerCentsExact(money(expected.third_party_allocated),
        [...remaining].map(([id, amount]) => ({ id, remaining: amount })));
      for (const part of parts) {
        const key = `${part.id}:${payment.id}`;
        if ((historical.get(key) ?? 0n) !== part.cents) return false;
        historical.delete(key);
        remaining.set(part.id, remaining.get(part.id)! - part.cents);
      }
      remainingStore = money(expected.store_outstanding_after);
      remainingPartner = money(expected.third_party_outstanding_after);
    }
    return historical.size === 0 && [...remaining.values()].reduce((sum, n) => sum + n, 0n) === remainingPartner;
  } catch { return false; }
}

export function reviewThirdPartyLedgerSnapshot(sale: ReviewSnapshot) {
  const issues = new Set<string>();
  const rows: { id: number; payee_name: string; service_name: string; balance: ThirdPartyLedgerBalance }[] = [];
  const money = (value: unknown) => parseThirdPartyCents(String(value));
  const printItems = sale.sale_print_items.filter(item => item.charge_mode.trim().toUpperCase() === "PASS_THROUGH");
  const obligations = sale.third_party_service_obligations;
  const allocationTotals = new Map<number, bigint>();
  const matchedPrintIds = new Set<number>();
  let billedTotal = 0n;
  let activePrintTotal = 0n;
  let invoiceTotal: bigint | null = null;
  try {
    invoiceTotal = money(sale.pass_through_total);
    for (const item of printItems) {
      if (item.charge_mode !== "PASS_THROUGH") issues.add("Kode charge mode titipan tidak kanonis.");
      if (item.is_active) {
        const amount = money(item.total_price);
        if (amount <= 0n) issues.add("Nominal baris titipan aktif tidak positif.");
        activePrintTotal += amount;
      }
    }
    if (invoiceTotal !== activePrintTotal) issues.add("Total titipan nota berbeda dari baris cetak aktif.");
    if (invoiceTotal === 0n && !printItems.length && !obligations.length) {
      return { sale_id: sale.id, state: "NO_LIABILITY" as const, issues: [], obligations: [] };
    }
    const payments = new Map(sale.customer_payments.map(p => [p.id, money(p.payment_amount)]));
    for (const obligation of obligations) {
      const item = printItems.find(p => p.id === obligation.sale_print_item_id);
      if (!item || matchedPrintIds.has(item.id)) {
        issues.add("Kewajiban tidak memiliki baris titipan unik pada nota yang sama.");
      } else {
        matchedPrintIds.add(item.id);
      }
      if (!obligation.payee_name.trim() || !obligation.service_name.trim()) {
        issues.add("Identitas penerima atau jasa belum lengkap.");
      }
      if (!obligation.entries.length || obligation.entries[0].event_type !== "ASSESS") {
        issues.add("Riwayat kewajiban tidak diawali ASSESS.");
        continue;
      }
      let balance: ThirdPartyLedgerBalance;
      try {
        balance = calculateThirdPartyLiability(obligation.entries.map(e => ({
          event_type: e.event_type as ThirdPartyEventType, amount: String(e.amount),
        })));
      } catch {
        issues.add("Urutan atau nominal event ledger tidak konsisten.");
        continue;
      }
      const billed = money(balance.billed);
      billedTotal += billed;
      if (item && billed !== (item.is_active ? money(item.total_price) : 0n)) {
        issues.add("Saldo tagihan kewajiban berbeda dari status atau nominal baris titipan.");
      }
      if (item && !item.is_active && !isFullyReducedThirdPartyRow(item, obligation)) {
        issues.add("Riwayat pembatalan titipan belum terbukti sebagai pengurangan tanpa aktivitas dana.");
      }
      const seenPayments = new Set<number>();
      for (const e of obligation.entries) {
        const amount = money(e.amount);
        if (e.event_type === "ALLOCATE") {
          const paymentId = e.customer_payment_id;
          if (paymentId === null || !payments.has(paymentId) || e.financial_entry_id !== null ||
              seenPayments.has(paymentId)) {
            issues.add("Alokasi tidak memiliki referensi pembayaran yang unik dan valid.");
          } else {
            seenPayments.add(paymentId);
            allocationTotals.set(paymentId, (allocationTotals.get(paymentId) ?? 0n) + amount);
          }
        } else if (e.event_type === "REMIT") {
          if (!hasExactRemittanceFinancialLink(e, obligation.id)) {
            issues.add("Referensi penyerahan dana tidak cocok dengan ledger keuangan.");
          }
        } else if (e.event_type === "REFUND") {
          issues.add("Riwayat refund titipan memerlukan rekonsiliasi terpisah.");
        } else if (e.customer_payment_id !== null || e.financial_entry_id !== null) {
          issues.add("Event penetapan atau pengurangan memiliki referensi dana yang tidak semestinya.");
        }
      }
      rows.push({ id: obligation.id, payee_name: obligation.payee_name,
        service_name: obligation.service_name, balance });
    }
    if (printItems.some(item => !matchedPrintIds.has(item.id))) {
      issues.add("Ada baris jasa titipan tanpa kewajiban ledger, termasuk riwayat yang dibatalkan.");
    }
    if (billedTotal !== invoiceTotal) issues.add("Total kewajiban berbeda dari total titipan nota.");
    for (const [id, allocated] of allocationTotals) {
      if (allocated > (payments.get(id) ?? 0n)) issues.add("Alokasi melebihi pembayaran pelanggan.");
    }
    if (printItems.length || obligations.length || invoiceTotal !== 0n) {
      const paymentTotal = [...payments.values()].reduce((sum, value) => sum + value, 0n);
      if (paymentTotal !== money(sale.paid_amount)) {
        issues.add("Riwayat pembayaran berbeda dari nominal dibayar pada nota.");
      }
      if (sale._count.returns || sale._count.exchange_transactions) {
        issues.add("Nota dengan retur atau exchange memerlukan rekonsiliasi terpisah.");
      }
      // Same owner-approved aggregate PRO_RATA preview as payment posting;
      // replay all stored payments in ascending ID order, not just the latest.
      // Never reallocate or write events, nor claim historical item-level proof.
      if (invoiceTotal > 0n) {
        let storeRemaining = money(sale.grand_total);
        let partnerRemaining = invoiceTotal;
        for (const payment of [...sale.customer_payments].sort((a, b) => a.id - b.id)) {
          const amount = payments.get(payment.id)!;
          try {
            const expected = previewCommercialPaymentAllocation({
              store_outstanding: formatThirdPartyCents(storeRemaining),
              third_party_outstanding: formatThirdPartyCents(partnerRemaining),
              payment_amount: formatThirdPartyCents(amount), policy: "PRO_RATA",
            });
            if ((allocationTotals.get(payment.id) ?? 0n) !== money(expected.third_party_allocated)) {
              issues.add("Riwayat alokasi pembayaran titipan tidak sesuai pro-rata.");
            }
            storeRemaining = money(expected.store_outstanding_after);
            partnerRemaining = money(expected.third_party_outstanding_after);
          } catch {
            issues.add("Riwayat pembayaran tidak dapat direkonsiliasi dengan tagihan saat ini.");
            break;
          }
        }
      }
      if (obligations.length && invoiceTotal === 0n) {
        if (!hasOnlyFullyReducedThirdPartyHistory(sale)) {
          issues.add("Seluruh kewajiban nol, tetapi riwayat pembatalan titipan belum konsisten.");
        } else if (paymentTotal > money(sale.grand_total)) {
          issues.add("Pembayaran melebihi tagihan toko setelah seluruh titipan dibatalkan.");
        }
      }
    }
  } catch {
    issues.add("Nominal tersimpan tidak dapat dibaca sebagai nilai uang yang valid.");
  }
  const state = issues.size ? "REVIEW_REQUIRED" as const
    : !printItems.length && !obligations.length && invoiceTotal === 0n ? "NO_LIABILITY" as const
    : "STRUCTURE_OK" as const;
  // Do not publish a partial aggregate as a verified balance.
  return {
    sale_id: sale.id, state, issues: [...issues],
    obligations: state === "STRUCTURE_OK" ? rows : [],
  };
}

// M4M: separate, exact proof of paid-invoice refund/reduction. The ordinary
// review, existing pro-rata splitter and payment poster remain unchanged.
// Refund is a real negative payment + linked OUT, paired with an equal REDUCE;
// there is no RECOVER event and no new allocation of historic payments.
export function signedThirdPartyPaymentCents(value: unknown): bigint {
  const text = String(value).trim();
  if (text.startsWith("-")) {
    const amount = parseThirdPartyCents(text.slice(1));
    if (amount <= 0n) throw new Error("Nominal pembayaran negatif tidak valid.");
    return -amount;
  }
  return parseThirdPartyCents(text);
}

export function hasExactRefundFinancialLink(event: ReviewEvent, obligationId: number): boolean {
  const entry = event.financial_entry;
  if (event.event_type !== "REFUND" || !event.customer_payment_id ||
      !event.financial_entry_id || !entry || entry.direction !== "OUT" ||
      entry.category !== "THIRD_PARTY_REFUND" || entry.reference_type !== "THIRD_PARTY_OBLIGATION" ||
      entry.reference_id !== obligationId || entry.transfer_group !== null ||
      entry.account.code !== "BUSINESS_BANK" || typeof event.created_by !== "number" ||
      !Number.isSafeInteger(event.created_by) || event.created_by <= 0 ||
      entry.created_by !== event.created_by || entry._count.third_party_liability_events !== 1) return false;
  try {
    const amount = parseThirdPartyCents(String(event.amount));
    const before = parseThirdPartyCents(String(entry.balance_before));
    const after = parseThirdPartyCents(String(entry.balance_after));
    return amount > 0n && parseThirdPartyCents(String(entry.amount)) === amount &&
      before >= amount && before - amount === after;
  } catch { return false; }
}

export type ThirdPartyRefundEvidence = {
  stage: "M4M"; sale_id: number; obligation_id: number; print_item_id: number;
  amount: string; expected_held: string; expected_billed: string;
  account: "BUSINESS_BANK"; refund_confirmed: true; reason: string; transfer_reference: string;
};

export function thirdPartyRefundKeys(requestKey: string, transferReference: string) {
  if (typeof requestKey !== "string" || !/^[A-Za-z0-9._:-]{12,96}$/.test(requestKey)) {
    throw new Error("Kunci refund tidak valid.");
  }
  if (typeof transferReference !== "string" || !transferReference.trim() || transferReference.trim().length > 255) {
    throw new Error("Referensi transfer tidak valid.");
  }
  // One confirmed bank transfer per staged refund. Unique reduction key
  // blocks the same external reference even with a different request key.
  const referenceHash = createHash("sha256").update(transferReference.trim().toUpperCase()).digest("hex");
  return { refund: `CMBQ-RFD-OUT-${requestKey}`, reduction: `CMBQ-RFD-REDUCE-${referenceHash}` };
}

export function hasThirdPartyRefundHistory(sale: ReviewSnapshot): boolean {
  return sale.third_party_service_obligations.some(o => o.entries.some(e => e.event_type === "REFUND"));
}

// A verified refund history must reconstruct the full original, fully paid
// invoice and the same historic allocation split, while proving each actual
// refund independently against its available held balance at that event.
export function reviewThirdPartyRefundHistory(sale: ReviewSnapshot): {
  sale_id: number; state: "REFUND_VERIFIED"; issues: string[];
  obligations: Array<{ id: number; payee_name: string; service_name: string; balance: ThirdPartyLedgerBalance }>;
} | null {
  try {
    if (!hasThirdPartyRefundHistory(sale) || sale._count.returns || sale._count.exchange_transactions) return null;
    const money = (v: unknown) => parseThirdPartyCents(String(v));
    const allEvents = sale.third_party_service_obligations.flatMap(o => o.entries.map(e => ({ e, obligationId: o.id })))
      .sort((a, b) => a.e.id - b.e.id);
    if (new Set(allEvents.map(row => row.e.id)).size !== allEvents.length) return null;
    const payments = [...sale.customer_payments].sort((a, b) => a.id - b.id);
    if (new Set(payments.map(p => p.id)).size !== payments.length) return null;
    const positive = payments.filter(p => signedThirdPartyPaymentCents(p.payment_amount) > 0n);
    const negative = payments.filter(p => signedThirdPartyPaymentCents(p.payment_amount) < 0n);
    if (!positive.length || !negative.length || positive.length + negative.length !== payments.length ||
        positive[positive.length - 1].id >= negative[0].id ||
        positive.some(p => !["TRANSFER", "QRIS", "DEBIT", "BANK"].includes(p.payment_method ?? ""))) return null;
    const refundIds = new Set<number>();
    const removedEventIds = new Set<number>();
    const refundedItems = new Map<number, { original: bigint; last: ThirdPartyRefundEvidence; actor: number }>();
    let cumulativeRefund = 0n, lastPaymentId = 0;
    const firstRefundIndex = allEvents.findIndex(row => row.e.event_type === "REFUND");
    if (firstRefundIndex < 0 || allEvents.slice(firstRefundIndex).some(row => row.e.event_type === "ALLOCATE" ||
        row.e.event_type === "ASSESS")) return null;
    for (let i = firstRefundIndex; i < allEvents.length; i++) {
      const { e: refund, obligationId } = allEvents[i];
      if (refund.event_type === "REMIT") continue;
      if (refund.event_type !== "REFUND" || !refund.idempotency_key?.startsWith("CMBQ-RFD-OUT-") ||
          !refund.notes || !hasExactRefundFinancialLink(refund, obligationId)) return null;
      const next = allEvents[i + 1];
      const info = JSON.parse(refund.notes) as ThirdPartyRefundEvidence;
      const keys = thirdPartyRefundKeys(refund.idempotency_key.slice("CMBQ-RFD-OUT-".length), info.transfer_reference);
      if (!next || next.obligationId !== obligationId || next.e.event_type !== "REDUCE" ||
          next.e.idempotency_key !== keys.reduction || next.e.notes !== refund.notes ||
          next.e.created_by !== refund.created_by || money(next.e.amount) !== money(refund.amount) ||
          next.e.customer_payment_id !== null || next.e.financial_entry_id !== null) return null;
      const obligation = sale.third_party_service_obligations.find(o => o.id === obligationId);
      const item = sale.sale_print_items.find(p => p.id === obligation?.sale_print_item_id);
      if (!obligation || !item || item.charge_mode !== "PASS_THROUGH" || money(item.qty) !== 100n ||
          !info || info.stage !== "M4M" || info.sale_id !== sale.id || info.obligation_id !== obligationId ||
          info.print_item_id !== item.id || info.account !== "BUSINESS_BANK" || info.refund_confirmed !== true ||
          typeof info.reason !== "string" || !info.reason.trim() || info.reason.length > 1000 ||
          typeof info.transfer_reference !== "string" || !info.transfer_reference.trim() || info.transfer_reference.length > 255 ||
          typeof info.amount !== "string" || typeof info.expected_held !== "string" || typeof info.expected_billed !== "string") return null;
      const amount = money(refund.amount);
      if (amount <= 0n || money(info.amount) !== amount || !refund.customer_payment_id ||
          refund.customer_payment_id <= lastPaymentId || refundIds.has(refund.customer_payment_id)) return null;
      const payment = negative.find(p => p.id === refund.customer_payment_id);
      if (!payment || signedThirdPartyPaymentCents(payment.payment_amount) !== -amount ||
          payment.payment_method !== "TRANSFER" || payment.created_by !== refund.created_by) return null;
      const before = calculateThirdPartyLiability(obligation.entries.filter(e => e.id < refund.id)
        .map(e => ({ event_type: e.event_type as ThirdPartyEventType, amount: String(e.amount) })));
      if (money(before.heldForThirdParty) !== money(info.expected_held) ||
          money(before.billed) !== money(info.expected_billed) ||
          amount > money(before.heldForThirdParty) || amount > money(before.billed) ||
          money(before.customerOutstanding) !== 0n) return null;
      const prior = refundedItems.get(item.id);
      refundedItems.set(item.id, { original: prior?.original ?? money(info.expected_billed), last: info,
        actor: refund.created_by! });
      refundIds.add(payment.id);
      lastPaymentId = payment.id;
      removedEventIds.add(refund.id);
      removedEventIds.add(next.e.id);
      cumulativeRefund += amount;
      i++; // Skip only the proven matching REDUCE.
    }
    if (refundIds.size !== negative.length || cumulativeRefund <= 0n) return null;
    const afterRows = sale.third_party_service_obligations.map(o => ({
      id: o.id, payee_name: o.payee_name, service_name: o.service_name,
      balance: calculateThirdPartyLiability(o.entries.map(e => ({ event_type: e.event_type as ThirdPartyEventType, amount: String(e.amount) }))),
    }));
    if (afterRows.some(o => money(o.balance.customerOutstanding) !== 0n)) return null;
    const currentPartner = money(sale.pass_through_total);
    const currentInvoice = money(sale.grand_total) + currentPartner;
    if (currentInvoice <= 0n || money(sale.paid_amount) !== currentInvoice ||
        afterRows.reduce((n, o) => n + money(o.balance.billed), 0n) !== currentPartner ||
        payments.reduce((n, p) => n + signedThirdPartyPaymentCents(p.payment_amount), 0n) !== currentInvoice ||
        positive.reduce((n, p) => n + signedThirdPartyPaymentCents(p.payment_amount), 0n) !== currentInvoice + cumulativeRefund) return null;

    for (const [itemId, info] of refundedItems) {
      const item = sale.sale_print_items.find(p => p.id === itemId)!;
      const obligation = sale.third_party_service_obligations.find(o => o.sale_print_item_id === itemId)!;
      const row = afterRows.find(o => o.id === obligation.id)!;
      const billed = money(row.balance.billed);
      if (billed === 0n) {
        if (item.is_active || !item.cancelled_at || item.cancelled_by !== info.actor ||
            item.cancel_reason !== info.last.reason || money(item.total_price) !== money(info.last.expected_billed) ||
            money(item.unit_price) !== money(info.last.expected_billed)) return null;
      } else if (!item.is_active || item.cancelled_at !== null || item.cancelled_by !== null ||
                 item.cancel_reason !== null || money(item.total_price) !== billed || money(item.unit_price) !== billed) return null;
    }
    // Reconstruct the original billing/payment history. Later REMITs stay in
    // the reconstructed ledger; the real chronological balances above also
    // prove they never spent refunded money. No stored allocations are rewritten.
    const original: ReviewSnapshot = {
      ...sale,
      pass_through_total: formatThirdPartyCents(currentPartner + cumulativeRefund),
      paid_amount: formatThirdPartyCents(currentInvoice + cumulativeRefund),
      customer_payments: positive,
      sale_print_items: sale.sale_print_items.map(item => {
        const info = refundedItems.get(item.id);
        return info ? { ...item, is_active: true, cancelled_at: null, cancelled_by: null, cancel_reason: null,
          total_price: formatThirdPartyCents(info.original), unit_price: formatThirdPartyCents(info.original) } : item;
      }),
      third_party_service_obligations: sale.third_party_service_obligations.map(o =>
        ({ ...o, entries: o.entries.filter(e => !removedEventIds.has(e.id)) })),
    };
    if (reviewThirdPartyLedgerSnapshot(original).state !== "STRUCTURE_OK" ||
        !hasExactRemittanceAllocationHistory(original)) return null;
    // Unmodified rows must still match current billing; check exact active sum.
    const active = sale.sale_print_items.filter(p => p.charge_mode === "PASS_THROUGH" && p.is_active);
    if (active.reduce((n, p) => n + money(p.total_price), 0n) !== currentPartner) return null;
    for (const obligation of sale.third_party_service_obligations) {
      const item = sale.sale_print_items.find(p => p.id === obligation.sale_print_item_id);
      const row = afterRows.find(o => o.id === obligation.id);
      if (!item || !row || money(row.balance.billed) !== (item.is_active ? money(item.total_price) : 0n)) return null;
    }
    return { sale_id: sale.id, state: "REFUND_VERIFIED", issues: [], obligations: afterRows };
  } catch { return null; }
}
