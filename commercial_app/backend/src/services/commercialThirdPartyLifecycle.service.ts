/**
 * Bubiq Commercial — M2B3C3 (STAGED, NOT ROUTED)
 * Third-party obligation assessment, remittance and refund safeguards.
 * M4H: writes remain STAGED; read-only snapshot query is shared with M4G.
 *
 * This is a transaction-only building block; the three legacy pass-through
 * endpoints remain HTTP 503. No database migrations or runtime unlocks.
 *
 * Accounting invariants:
 *  - ASSESS never adds cash; it represents the third-party part of the invoice.
 *  - ALLOCATE never adds cash; the original customer payment already did.
 *  - REMIT debits exactly one real financial account and adds one linked event.
 *  - Refund is PLANNING ONLY here: cannot debit cash without atomic changes
 *    to customer payment/refund history and accounts receivable.
 */
import { Prisma } from "@prisma/client";
import { recordFinancialEntry } from "./financialLedger.service";
import { hasExactRemittanceAllocationHistory, hasExactRemittanceFinancialLink, hasOnlyFullyReducedThirdPartyHistory, reviewThirdPartyLedgerSnapshot, hasThirdPartyRefundHistory, reviewThirdPartyRefundHistory, thirdPartyRefundKeys, signedThirdPartyPaymentCents, type ThirdPartyRefundEvidence } from "./commercialPaymentAllocationPreview.service";
import {
  calculateThirdPartyLiability,
  formatThirdPartyCents,
  parseThirdPartyCents,
  type ThirdPartyEventType,
} from "./commercialPassThroughLedger.service";

export class ThirdPartyLifecycleBlocked extends Error {
  readonly code = "COMMERCIAL_THIRD_PARTY_BLOCKED";
  constructor(message: string) { super(message); this.name = "ThirdPartyLifecycleBlocked"; }
}

type Db = Prisma.TransactionClient;

type Account = "CASH_STORAGE" | "BUSINESS_BANK";

type LedgerEvent = { event_type: string; amount: unknown; customer_payment_id?: number | null; financial_entry_id?: number | null };

type Obligation = {
  id: number; sale_id: number; sale_print_item_id: number | null;
  payee_name: string; service_name: string;
  entries: LedgerEvent[];
};

function fail(message: string): never { throw new ThirdPartyLifecycleBlocked(message); }
function posId(n: number, label: string): number {
  if (!Number.isSafeInteger(n) || n <= 0) fail(`${label} tidak valid.`);
  return n;
}
function key(value: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{12,110}$/.test(value)) {
    fail("Idempotency key wajib 12–110 karakter aman.");
  }
  return value;
}
function cents(value: string, label: string): bigint {
  try { return parseThirdPartyCents(value); }
  catch { return fail(`Nominal ${label} tidak valid.`); }
}
function balance(events: LedgerEvent[]) {
  try { return calculateThirdPartyLiability(events.map(e => ({event_type: e.event_type as ThirdPartyEventType,amount: String(e.amount)}))); }
  catch { return fail("Riwayat ledger kewajiban tidak konsisten; perlu rekonsiliasi."); }
}

/**
 * Must be invoked INSIDE an interactive Prisma transaction.
 * The sale-row lock serializes with payment posting and other sale adjustments.
 */
async function lockSale(tx: Db, saleId: number): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE
  `);
  if (!rows.length) fail("Transaksi tidak ditemukan.");
}

// M4L: fail closed on ANY titipan evidence, even an inactive/cancelled row,
// zero header with an obligation, or a payment linked to another obligation.
// Not a business formula; ordinary sales without evidence retain existing paths.
export class ThirdPartyCrossPathBlocked extends Error {
  readonly code = "COMMERCIAL_TITIPAN_CROSS_PATH_REVIEW_REQUIRED";
  constructor(message = "Nota memiliki riwayat dana titipan. Perubahan ini belum aman; diperlukan rekonsiliasi titipan.") {
    super(message);
    this.name = "ThirdPartyCrossPathBlocked";
  }
}

// Decimal is stored natively in PostgreSQL; nonzero (including negative) or
// unexpected null is evidence. SQL also checks reverse payment-event links.
const thirdPartySaleEvidence = Prisma.sql`
  (s.pass_through_total IS NULL OR s.pass_through_total <> 0
   OR EXISTS (SELECT 1 FROM third_party_service_obligations o WHERE o.sale_id = s.id)
   OR EXISTS (SELECT 1 FROM sale_print_items p WHERE p.sale_id = s.id
      AND UPPER(BTRIM(p.charge_mode)) = 'PASS_THROUGH')
   OR EXISTS (SELECT 1 FROM customer_payments cp JOIN third_party_liability_events e
      ON e.customer_payment_id = cp.id WHERE cp.sale_id = s.id))
`;
export async function hasThirdPartySaleHistory(db: Db, saleId: number): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT s.id FROM sales s WHERE s.id = ${saleId} AND ${thirdPartySaleEvidence}
  `);
  return rows.length > 0;
}

// Set-based proof for rare product history conversion (avoid one query per sale).
export async function hasThirdPartyProductHistory(db: Db, productId: number): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT s.id FROM sales s WHERE ${thirdPartySaleEvidence}
      AND (EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.product_id = ${productId})
        OR EXISTS (SELECT 1 FROM sale_print_items p WHERE p.sale_id = s.id AND p.product_id = ${productId}))
    LIMIT 1
  `);
  return rows.length > 0;
}

// Call in the same interactive transaction BEFORE reading mutable sale state
// or writing stock/payment/THR/finance. Existing sale-row locks may be reacquired.
export async function assertNoThirdPartyHistoryForMutation(tx: Db, saleId: number): Promise<void> {
  await lockSale(tx, posId(saleId, "ID nota"));
  if (await hasThirdPartySaleHistory(tx, saleId)) throw new ThirdPartyCrossPathBlocked();
}

// M4L: normal customer debt payments are the one allowed write path with
// evidenced titipan history. Validate before and after existing exact allocation;
// no new formula, receipt of cash, or alteration of a committed replay.
export async function assertThirdPartyDebtPaymentState(tx: Db, saleId: number): Promise<boolean> {
  await lockSale(tx, posId(saleId, "ID nota"));
  if (!await hasThirdPartySaleHistory(tx, saleId)) return false;
  const blocked = (): never => { throw new ThirdPartyCrossPathBlocked(
    "Riwayat pembayaran atau dana titipan belum konsisten; pembayaran ini memerlukan rekonsiliasi."); };
  const header = await tx.sales.findUnique({ where: { id: saleId }, select: {
    transaction_type: true, payment_status: true, payment_term: true, delivery_status: true,
    customer_id: true, cancelled_at: true, settled_at: true, is_legacy_debt: true,
    actual_payment_target: true, remaining_amount: true, change_amount: true,
  } });
  const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
  if (!header || !snapshot) throw new ThirdPartyCrossPathBlocked();
  if (header.cancelled_at || header.is_legacy_debt || !header.customer_id ||
      header.transaction_type !== "DEBT" || header.payment_term !== "IMMEDIATE" ||
      header.delivery_status !== "NOT_REQUIRED") blocked();
  const stored = (value: unknown) => {
    try { return parseThirdPartyCents(String(value)); } catch { return blocked(); }
  };
  const partner = stored(snapshot.pass_through_total);
  const invoice = stored(snapshot.grand_total) + partner;
  const paid = stored(snapshot.paid_amount);
  const remaining = stored(header.remaining_amount);
  if (paid > invoice || invoice <= 0n || remaining !== invoice - paid ||
      stored(header.actual_payment_target) !== invoice || stored(header.change_amount) !== 0n ||
      (remaining === 0n ? header.payment_status !== "PAID" || !header.settled_at :
        header.payment_status !== (paid === 0n ? "DEBT" : "PARTIAL") || !!header.settled_at)) blocked();
  if (reviewThirdPartyLedgerSnapshot(snapshot).state !== "STRUCTURE_OK" ||
      (partner > 0n ? !hasExactRemittanceAllocationHistory(snapshot) : !hasOnlyFullyReducedThirdPartyHistory(snapshot))) blocked();

  // Detect reverse links the invoice-local review cannot see: a payment from
  // this sale must not be referenced from an obligation belonging to another.
  const foreignLink = await tx.third_party_liability_events.findFirst({ where: {
    customer_payment: { is: { sale_id: saleId } },
    obligation: { is: { sale_id: { not: saleId } } },
  }, select: { id: true } });
  if (foreignLink) blocked();

  const ids = snapshot.third_party_service_obligations.map(o => o.id);
  const linked = snapshot.third_party_service_obligations.flatMap(o => o.entries
    .filter(e => e.event_type === "REMIT").map(e => e.financial_entry_id));
  const postings = ids.length ? await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT id FROM financial_entries
    WHERE UPPER(BTRIM(COALESCE(reference_type, ''))) = 'THIRD_PARTY_OBLIGATION'
      AND reference_id IN (${Prisma.join(ids)})
  `) : [];
  if (linked.some(id => id === null) || new Set(linked).size !== linked.length ||
      postings.length !== linked.length || postings.some(entry => !linked.includes(entry.id))) blocked();
  return true;
}

// Finance and payroll must never reinterpret actual titipan evidence as manual
// cash, an employee allowance/advance, or a routine finance-chain repair.
export function isThirdPartyLedgerMarker(value: unknown): boolean {
  const code = String(value ?? "").trim().toUpperCase();
  return code.startsWith("THIRD_PARTY_") || code === "PASS_THROUGH";
}

export async function hasThirdPartyFinanceHistory(db: Db, accountId: number): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT f.id FROM financial_entries f
    WHERE f.account_id = ${accountId}
      AND (LEFT(UPPER(BTRIM(f.category)), 12) = 'THIRD_PARTY_'
        OR LEFT(UPPER(BTRIM(COALESCE(f.reference_type, ''))), 12) = 'THIRD_PARTY_'
        OR UPPER(BTRIM(f.category)) = 'PASS_THROUGH'
        OR UPPER(BTRIM(COALESCE(f.reference_type, ''))) = 'PASS_THROUGH'
        OR EXISTS (SELECT 1 FROM third_party_liability_events e WHERE e.financial_entry_id = f.id))
    LIMIT 1
  `);
  return rows.length > 0;
}

// Existing linked sale/payment/return/exchange cash or finance entries must
// not be reclassified by payroll or forged by the generic manual cash route.
// Locks the actual sale before a caller writes. Unrelated references unchanged.
export async function assertThirdPartyLedgerReferenceSafe(tx: Db, args: {
  category: unknown; reference_type: unknown; reference_id: unknown;
}): Promise<void> {
  if (isThirdPartyLedgerMarker(args.category) || isThirdPartyLedgerMarker(args.reference_type)) {
    throw new ThirdPartyCrossPathBlocked("Mutasi dana titipan tidak dapat dibuat atau direklasifikasi melalui jalur manual.");
  }
  const ref = String(args.reference_type ?? "").trim().toUpperCase();
  const id = Number(args.reference_id ?? 0);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) return;
  let saleId: number | null = null;
  if (["SALE", "SALE_SETTLEMENT", "VOID_SALE", "CANCEL_DEBT"].includes(ref)) saleId = id;
  else if (ref === "CUSTOMER_PAYMENT") {
    const payment = await tx.customer_payments.findUnique({ where: { id }, select: {
      sale_id: true, _count: { select: { third_party_liability_events: true } },
    } });
    if (payment && payment._count.third_party_liability_events > 0) throw new ThirdPartyCrossPathBlocked();
    saleId = payment?.sale_id ?? null;
  } else if (["EXCHANGE", "EXCHANGE_SETTLEMENT", "EXCHANGE_WRITE_OFF"].includes(ref)) {
    const exchange = await tx.exchange_transactions.findUnique({ where: { id }, select: { sale_id: true } });
    saleId = exchange?.sale_id ?? null;
  } else if (ref === "RETURN") {
    const returned = await tx.returns.findUnique({ where: { id }, select: { sale_id: true } });
    saleId = returned?.sale_id ?? null;
  } else if (ref === "DEBT_ADJUSTMENT") {
    const adjustment = await tx.sale_debt_adjustments.findUnique({ where: { id }, select: { sale_id: true } });
    saleId = adjustment?.sale_id ?? null;
  }
  if (saleId !== null) {
    // Preserve previously accepted ordinary/dangling references, but serialize
    // all existing-sale reference checks with the staged lifecycle.
    const rows = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
      SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE
    `);
    if (rows.length && await hasThirdPartySaleHistory(tx, saleId)) throw new ThirdPartyCrossPathBlocked();
  }
}

// M4H: shared read-only query, used by OWNER review and atomic assessment.
// Caller supplies a consistent transaction snapshot.
export function loadThirdPartyReviewSnapshot(tx: Db, saleId: number) {
  return tx.sales.findUnique({
      where: { id: saleId },
      select: {
        id: true, pass_through_total: true, grand_total: true, paid_amount: true,
        sale_print_items: { orderBy: { id: "asc" }, select: { id: true, charge_mode: true, is_active: true, total_price: true, qty: true, unit_price: true, cancelled_at: true, cancelled_by: true, cancel_reason: true } },
        customer_payments: { orderBy: { id: 'asc' }, select: { id: true, payment_amount: true, payment_method: true, created_by: true } },
        third_party_service_obligations: {
          orderBy: { id: 'asc' },
          select: {
            id: true, sale_print_item_id: true, payee_name: true, service_name: true,
            entries: {
              orderBy: { id: 'asc' },
              select: {
                id: true, event_type: true, amount: true, customer_payment_id: true, financial_entry_id: true, created_by: true, idempotency_key: true, notes: true,
                financial_entry: { select: {
                  direction: true, category: true, amount: true, reference_type: true, reference_id: true,
                  account: { select: { code: true } }, balance_before: true, balance_after: true,
                  transfer_group: true, created_by: true,
                  _count: { select: { third_party_liability_events: true } },
                } },
              },
            },
          },
        },
        _count: { select: { returns: true, exchange_transactions: true } },
      },
    });
}

/**
 * Register ASSESS for a real PASS_THROUGH print item, when its invoice total
 * has ALREADY been updated within the same transaction. Does not change sale
 * totals, customer payments, cash or financial entries.
 *
 * Historical paid/DP sales MUST be reconciled first; cannot silently assume
 * prior payments were pro-rata. Source controller may not enable add yet.
 */
export async function stageThirdPartyAssessment(
  tx: Db,
  args: { saleId: number; printItemId: number; payeeName: string; serviceName: string; createdBy?: number | null; idempotencyKey: string; notes?: string | null },
) {
  const saleId = posId(args.saleId, "ID transaksi");
  const printItemId = posId(args.printItemId, "ID item titipan");
  const idempotencyKey = key(args.idempotencyKey);
  const notes = args.notes ?? null;
  if (notes !== null && (typeof notes !== "string" || notes.length > 1000)) fail("Catatan penetapan tidak valid.");
  const payeeName = String(args.payeeName || "").trim();
  const serviceName = String(args.serviceName || "").trim();
  if (!payeeName || !serviceName || payeeName.length > 255 || serviceName.length > 255) {
    fail("Nama penerima dan jasa wajib diisi (maksimum 255 karakter).");
  }
  await lockSale(tx, saleId);
  const previous = await tx.third_party_liability_events.findUnique({ where: { idempotency_key: idempotencyKey } });
  if (previous) fail("Kunci idempotency sudah digunakan; jangan buat penetapan ganda.");
  const item = await tx.sale_print_items.findUnique({
    where: { id: printItemId },
    select: { id: true, sale_id: true, charge_mode: true, is_active: true, total_price: true },
  });
  if (!item || item.sale_id !== saleId || item.charge_mode !== "PASS_THROUGH" || !item.is_active) {
    fail("Hanya jasa titipan aktif dari transaksi yang sama dapat menjadi kewajiban.");
  }
  const amount = cents(String(item.total_price), "tagihan titipan");
  if (amount <= 0n) fail("Jumlah titipan harus positif.");
  const sale = await tx.sales.findUnique({
    where: { id: saleId }, select: { id: true, pass_through_total: true, paid_amount: true },
  });
  if (!sale) fail("Transaksi tidak ditemukan.");
  const oldPayments = await tx.customer_payments.count({ where: { sale_id: saleId } });
  if (oldPayments !== 0 || cents(String(sale.paid_amount ?? "0"), "pembayaran sebelumnya") !== 0n) {
    fail("Nota yang sudah pernah dibayar memerlukan rekonsiliasi titipan terlebih dahulu.");
  }
  const existing = await tx.third_party_service_obligations.findUnique({ where: { sale_print_item_id: printItemId } });
  if (existing) fail("Jasa ini sudah punya kewajiban; tidak boleh ASSESS dua kali.");
  const otherObligations = await tx.third_party_service_obligations.findMany({
    where: { sale_id: saleId }, include: { entries: { orderBy: { id: "asc" } } },
  });
  const billedOther = (otherObligations as Obligation[]).reduce((sum, obj) =>
    sum + cents(balance(obj.entries).billed, "ledger"), 0n);
  if (billedOther + amount !== cents(String(sale.pass_through_total), "total titipan nota")) {
    fail("Jumlah seluruh kewajiban harus sama persis dengan total titipan pada nota.");
  }
  const obligation = await tx.third_party_service_obligations.create({
    data: { sale_id: saleId, sale_print_item_id: printItemId, payee_name: payeeName,
      service_name: serviceName, created_by: args.createdBy || null },
  });
  await tx.third_party_liability_events.create({
    data: { obligation_id: obligation.id, event_type: "ASSESS", amount: formatThirdPartyCents(amount),
      idempotency_key: idempotencyKey, notes, created_by: args.createdBy || null },
  });
  return { obligationId: obligation.id, assessed: formatThirdPartyCents(amount) };
}

/**
 * M4K staged payout; no public route may call this until cross-path guards close.
 * Must run in the caller's Serializable interactive transaction. The caller
 * confirms actual money handed over; this records it, not a bank transfer.
 */
export async function stageThirdPartyRemittance(
  tx: Db,
  args: { saleId: number; obligationId: number; amount: string; expectedHeld: string;
    account: Account; createdBy: number; idempotencyKey: string; payoutConfirmed: boolean; notes?: string },
) {
  const saleId = posId(args.saleId, "ID nota");
  const obligationId = posId(args.obligationId, "ID kewajiban");
  const actorId = posId(args.createdBy, "ID OWNER");
  if (typeof args.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{12,96}$/.test(args.idempotencyKey)) {
    fail("Kunci penyerahan dana tidak valid.");
  }
  const idempotencyKey = `CMBQ-REMIT-${args.idempotencyKey}`;
  if (args.account !== "BUSINESS_BANK" && args.account !== "CASH_STORAGE") {
    fail("Rekening penyerahan wajib CASH_STORAGE atau BUSINESS_BANK.");
  }
  if (args.payoutConfirmed !== true) fail("Konfirmasi penyerahan dana aktual diperlukan.");
  const notes = args.notes === undefined ? "" : typeof args.notes === "string" ? args.notes.trim() : null;
  if (notes === null || notes.length > 1000) fail("Catatan penyerahan tidak valid.");
  const amount = cents(args.amount, "penyerahan dana");
  const expectedHeld = cents(args.expectedHeld, "saldo titipan yang ditampilkan");
  if (amount <= 0n || amount > expectedHeld) fail("Nominal penyerahan melebihi saldo yang dikonfirmasi.");
  const amountText = formatThirdPartyCents(amount);
  const operationNotes = JSON.stringify({ stage: "M4K", sale_id: saleId, obligation_id: obligationId,
    expected_held: formatThirdPartyCents(expectedHeld), account: args.account, payout_confirmed: true, notes });
  const stored = (v: unknown, label: string) => cents(String(v), label);
  await lockSale(tx, saleId);
  const actor = await tx.users.findUnique({ where: { id: actorId }, select: { role: true, is_active: true } });
  if (!actor || actor.role !== "OWNER" || actor.is_active !== true) fail("OWNER aktif diperlukan.");
  const relation = await tx.third_party_service_obligations.findUnique({
    where: { id: obligationId }, select: { sale_id: true },
  });
  if (!relation || relation.sale_id !== saleId) fail("Kewajiban bukan bagian dari nota ini.");

  // Replay matches all normalized parameters and cash evidence; don't use the
  // now-changed available balance to reject a genuinely committed identical retry.
  const previous = await tx.third_party_liability_events.findUnique({
    where: { idempotency_key: idempotencyKey },
    include: { financial_entry: { include: {
      account: { select: { code: true } },
      _count: { select: { third_party_liability_events: true } },
    } } },
  });
  if (previous) {
    if (previous.obligation_id !== obligationId || previous.event_type !== "REMIT" ||
        previous.created_by !== actorId || previous.notes !== operationNotes ||
        stored(previous.amount, "penyerahan sebelumnya") !== amount ||
        !hasExactRemittanceFinancialLink(previous, obligationId) ||
        previous.financial_entry?.account.code !== args.account) {
      fail("Kunci penyerahan telah digunakan untuk payload berbeda atau bukti ledger tidak cocok.");
    }
    return { saleId, obligationId, state: "ALREADY_REMITTED" as const, eventId: previous.id,
      financialEntryId: previous.financial_entry_id!, amount: amountText };
  }

  const readHeader = () => tx.sales.findUnique({ where: { id: saleId }, select: {
    cancelled_at: true, settled_at: true, is_legacy_debt: true, customer_id: true,
    transaction_type: true, payment_status: true, payment_term: true, delivery_status: true,
    actual_payment_target: true, remaining_amount: true, change_amount: true,
  } });
  const sale = await readHeader();
  const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
  if (!sale || !snapshot || sale.cancelled_at || sale.is_legacy_debt || !sale.customer_id ||
      sale.transaction_type !== "DEBT" || sale.payment_term !== "IMMEDIATE" ||
      sale.delivery_status !== "NOT_REQUIRED" || !["PARTIAL", "PAID"].includes(sale.payment_status ?? "")) {
    fail("Penyerahan masih terbatas pada nota piutang biasa yang telah menerima pembayaran.");
  }
  const invoice = stored(snapshot.grand_total, "omzet nota") + stored(snapshot.pass_through_total, "titipan nota");
  const paid = stored(snapshot.paid_amount, "pembayaran");
  const remaining = stored(sale.remaining_amount, "sisa nota");
  if (paid <= 0n || paid > invoice || remaining !== invoice - paid ||
      stored(sale.actual_payment_target, "target pembayaran") !== invoice ||
      stored(sale.change_amount, "kembalian") !== 0n ||
      (remaining === 0n ? sale.payment_status !== "PAID" || !sale.settled_at
        : sale.payment_status !== "PARTIAL" || !!sale.settled_at)) {
    fail("Status dan nominal pembayaran nota belum konsisten.");
  }
  const review = await verifiedRemittanceReview(tx, saleId, snapshot);
  // No orphan finance OUT may exist for any obligation on this invoice.
  const assertNoOrphanFinanceLink = async (state: NonNullable<typeof snapshot>) => {
    const ids = state.third_party_service_obligations.map(o => o.id);
    const linked = state.third_party_service_obligations.flatMap(o => o.entries
      .filter(e => e.event_type === "REMIT" || e.event_type === "REFUND").map(e => e.financial_entry_id));
    const entries = await tx.financial_entries.findMany({
      where: { reference_type: "THIRD_PARTY_OBLIGATION", reference_id: { in: ids } },
      select: { id: true },
    });
    if (linked.some(id => id === null) || new Set(linked).size !== linked.length ||
        entries.length !== linked.length || entries.some(e => !linked.includes(e.id))) {
      fail("Ada mutasi akun titipan tanpa event penyerahan yang cocok.");
    }
  };
  await assertNoOrphanFinanceLink(snapshot);
  const target = snapshot.third_party_service_obligations.find(o => o.id === obligationId);
  const row = review.obligations.find(o => o.id === obligationId);
  if (!target || !row || !snapshot.sale_print_items.some(p => p.id === target.sale_print_item_id &&
      p.is_active && p.charge_mode === "PASS_THROUGH")) fail("Jasa titipan aktif tidak ditemukan.");
  const held = stored(row.balance.heldForThirdParty, "saldo titipan tersedia");
  if (held !== expectedHeld || amount > held) fail("Saldo titipan berubah atau tidak mencukupi; muat ulang nota.");

  // Lock and verify the exact real financial account independently of liability.
  // Use the existing ledger helper, never alter its ordinary finance arithmetic.
  const accounts = await tx.$queryRaw<Array<{id: number; balance: Prisma.Decimal; is_active: boolean}>>(Prisma.sql`
    SELECT id, balance, is_active FROM financial_accounts WHERE code = ${args.account} FOR UPDATE
  `);
  const account = accounts[0];
  if (accounts.length !== 1 || !account || !account.is_active) fail("Akun penyerahan tidak aktif.");
  const beforeAccount = stored(account.balance, "saldo akun");
  if (beforeAccount < amount) fail("Saldo akun sumber tidak mencukupi.");
  const entry = await recordFinancialEntry(tx, {
    accountCode: args.account, direction: "OUT", category: "THIRD_PARTY_REMITTANCE",
    amount: Number(amountText), referenceType: "THIRD_PARTY_OBLIGATION", referenceId: obligationId,
    description: `Penyerahan titipan ${target.service_name} kepada ${target.payee_name}${notes ? " - " + notes : ""}`,
    createdBy: actorId, allowNegativeBalance: false,
  });
  const event = await tx.third_party_liability_events.create({
    data: { obligation_id: obligationId, event_type: "REMIT", amount: amountText,
      financial_entry_id: entry.id, idempotency_key: idempotencyKey, notes: operationNotes, created_by: actorId },
  });
  const actualAccount = await tx.financial_accounts.findUnique({ where: { id: account.id } });
  const after = await loadThirdPartyReviewSnapshot(tx, saleId);
  if (!actualAccount || actualAccount.code !== args.account || !actualAccount.is_active ||
      entry.account_id !== account.id || stored(entry.balance_before, "saldo akun awal") !== beforeAccount ||
      stored(entry.balance_after, "saldo akun akhir") !== beforeAccount - amount ||
      stored(actualAccount.balance, "saldo aktual akun akhir") !== beforeAccount - amount || !after) {
    fail("Mutasi akun tidak sesuai sen yang dikonfirmasi.");
  }
  const afterReview = await verifiedRemittanceReview(tx, saleId, after);
  const afterTarget = after.third_party_service_obligations.find(o => o.id === obligationId);
  const afterRow = afterReview.obligations.find(o => o.id === obligationId);
  const afterEvent = afterTarget?.entries[afterTarget.entries.length - 1];
  if (!afterTarget || !afterRow || !afterEvent || afterEvent.id !== event.id ||
      afterEvent.financial_entry_id !== entry.id || !hasExactRemittanceFinancialLink(afterEvent, obligationId) ||
      stored(afterRow.balance.heldForThirdParty, "saldo titipan akhir") !== held - amount ||
      stored(afterRow.balance.remitted, "total penyerahan akhir") !== stored(row.balance.remitted, "total penyerahan awal") + amount) {
    fail("Bukti penyerahan akhir tidak konsisten.");
  }
  // Prove that the only snapshot delta is appending this one REMIT event.
  const withoutNewEvent = { ...after, third_party_service_obligations: after.third_party_service_obligations.map(o =>
    o.id === obligationId ? { ...o, entries: o.entries.slice(0, -1) } : o) };
  if (JSON.stringify(withoutNewEvent) !== JSON.stringify(snapshot) ||
      JSON.stringify(await readHeader()) !== JSON.stringify(sale)) fail("Nota, pembayaran atau ledger lain berubah.");
  await assertNoOrphanFinanceLink(after);
  await tx.activity_logs.create({ data: {
    user_id: actorId, action: "COMMERCIAL_THIRD_PARTY_REMITTANCE",
    description: `Penyerahan titipan ${amountText} dari ${args.account}; nota ${saleId}; event ${event.id}; mutasi ${entry.id}`,
    reference_type: "THIRD_PARTY_OBLIGATION", reference_id: obligationId,
  } });
  return { saleId, obligationId, state: "REMITTED" as const, eventId: event.id,
    financialEntryId: entry.id, amount: amountText };
}


// M4M shared paid-bank refund proof. No generic balance adjustment is a refund.
// Only positive, fully evidenced original bank receipts qualify for this subset.
type RefundSnapshot = NonNullable<Awaited<ReturnType<typeof loadThirdPartyReviewSnapshot>>>;
const exactStoredCents = (v: unknown, label: string) => cents(String(v), label);

async function assertRefundReferenceClosure(tx: Db, snapshot: RefundSnapshot) {
  const saleId = snapshot.id;
  const foreignLink = await tx.third_party_liability_events.findFirst({ where: {
    customer_payment: { is: { sale_id: saleId } },
    obligation: { is: { sale_id: { not: saleId } } },
  }, select: { id: true } });
  if (foreignLink) fail("Pembayaran memiliki tautan ke kewajiban nota lain.");
  const ids = snapshot.third_party_service_obligations.map(o => o.id);
  const linked = snapshot.third_party_service_obligations.flatMap(o => o.entries
    .filter(e => e.event_type === "REMIT" || e.event_type === "REFUND").map(e => e.financial_entry_id));
  const actual = ids.length ? await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT id FROM financial_entries
    WHERE UPPER(BTRIM(COALESCE(reference_type, ''))) = 'THIRD_PARTY_OBLIGATION'
      AND reference_id IN (${Prisma.join(ids)})
  `) : [];
  if (linked.some(id => id === null) || new Set(linked).size !== linked.length ||
      linked.length !== actual.length || actual.some(e => !linked.includes(e.id))) {
    fail("Mutasi titipan tidak memiliki tautan ledger yang lengkap.");
  }
}

async function hasExactBankReceiptEvidence(tx: Db, snapshot: RefundSnapshot): Promise<boolean> {
  try {
    const payments = snapshot.customer_payments;
    const positive = payments.filter(p => signedThirdPartyPaymentCents(p.payment_amount) > 0n);
    if (!positive.length || positive.some(p => !["TRANSFER", "QRIS", "DEBIT", "BANK"].includes(p.payment_method ?? "") ||
        typeof p.created_by !== "number" || !Number.isSafeInteger(p.created_by) || p.created_by <= 0)) return false;
    const related = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
      SELECT id FROM financial_entries
      WHERE UPPER(BTRIM(COALESCE(reference_type, ''))) = 'CUSTOMER_PAYMENT'
        AND reference_id IN (${Prisma.join(payments.map(p => p.id))})
    `);
    const entries = await tx.financial_entries.findMany({
      where: { id: { in: related.map(e => e.id) } },
      include: { account: { select: { code: true } }, _count: { select: { third_party_liability_events: true } } },
    });
    // Includes all negative IDs in the lookup to detect an extra independent
    // OUT against a refund payment, which would double-debit the customer refund.
    if (related.length !== positive.length || entries.length !== positive.length) return false;
    for (const payment of positive) {
      const linked = entries.filter(e => e.reference_id === payment.id);
      if (linked.length !== 1) return false;
      const entry = linked[0];
      const amount = signedThirdPartyPaymentCents(payment.payment_amount);
      if (entry.direction !== "IN" || entry.category !== "CUSTOMER_DEBT_PAYMENT" ||
          entry.reference_type !== "CUSTOMER_PAYMENT" || entry.account.code !== "BUSINESS_BANK" ||
          entry.transfer_group !== null || entry.created_by !== payment.created_by ||
          entry._count.third_party_liability_events !== 0 ||
          exactStoredCents(entry.amount, "mutasi penerimaan") !== amount ||
          exactStoredCents(entry.balance_after, "saldo setelah penerimaan") -
            exactStoredCents(entry.balance_before, "saldo sebelum penerimaan") !== amount) return false;
    }
    const alternateBankReceipt = await tx.financial_entries.findFirst({ where: {
      direction: "IN", reference_type: { in: ["SALE", "SALE_SETTLEMENT"] }, reference_id: snapshot.id,
    }, select: { id: true } });
    if (alternateBankReceipt) return false;
    const cashReceipt = await tx.cash_entries.findFirst({ where: { entry_type: "IN", affect_cash: true,
      OR: [{ reference_type: { in: ["SALE", "SALE_SETTLEMENT"] }, reference_id: snapshot.id },
        { reference_type: "CUSTOMER_PAYMENT", reference_id: { in: payments.map(p => p.id) } }],
    }, select: { id: true } });
    return !cashReceipt;
  } catch { return false; }
}

async function verifiedRefundContext(tx: Db, saleId: number, provided?: RefundSnapshot) {
  await lockSale(tx, posId(saleId, "ID nota"));
  const sale = await tx.sales.findUnique({ where: { id: saleId } });
  const snapshot = provided ?? await loadThirdPartyReviewSnapshot(tx, saleId);
  if (!sale || !snapshot || snapshot.id !== saleId || sale.cancelled_at || sale.is_legacy_debt ||
      !sale.customer_id || sale.transaction_type !== "DEBT" || sale.payment_term !== "IMMEDIATE" ||
      sale.delivery_status !== "NOT_REQUIRED") fail("Nota bukan piutang Commercial biasa yang aktif.");
  const total = exactStoredCents(snapshot.grand_total, "omzet") + exactStoredCents(snapshot.pass_through_total, "titipan");
  const paid = exactStoredCents(snapshot.paid_amount, "pembayaran");
  const remaining = exactStoredCents(sale.remaining_amount, "sisa piutang");
  if (paid > total || total <= 0n || remaining !== total - paid ||
      exactStoredCents(sale.actual_payment_target, "target pembayaran") !== total ||
      exactStoredCents(sale.change_amount, "kembalian") !== 0n ||
      (remaining === 0n ? sale.payment_status !== "PAID" || !sale.settled_at
        : sale.payment_status !== (paid === 0n ? "DEBT" : "PARTIAL") || !!sale.settled_at)) {
    fail("Status dan nominal nota tidak konsisten.");
  }
  const hasRefund = hasThirdPartyRefundHistory(snapshot);
  let review;
  if (hasRefund) {
    review = reviewThirdPartyRefundHistory(snapshot);
    if (!review || remaining !== 0n) fail("Riwayat refund/tarikan dana belum dapat dibuktikan.");
  } else {
    await assertThirdPartyDebtPaymentState(tx, saleId);
    const ordinary = reviewThirdPartyLedgerSnapshot(snapshot);
    if (ordinary.state !== "STRUCTURE_OK") fail("Ledger titipan belum terverifikasi.");
    review = ordinary;
  }
  await assertRefundReferenceClosure(tx, snapshot);
  const eligible = remaining === 0n && paid > 0n && await hasExactBankReceiptEvidence(tx, snapshot);
  // After an actual staged refund, bank receipt evidence is part of the
  // historical proof. Do not allow subsequent mutations on a broken receipt chain.
  if (hasRefund && !eligible) fail("Bukti penerimaan bank untuk riwayat refund tidak konsisten.");
  return { sale, snapshot, review, total, paid, eligible };
}

async function verifiedRemittanceReview(tx: Db, saleId: number, snapshot: RefundSnapshot) {
  if (hasThirdPartyRefundHistory(snapshot)) {
    const context = await verifiedRefundContext(tx, saleId, snapshot);
    if (!context.eligible || context.review.state !== "REFUND_VERIFIED") fail("Riwayat refund belum terverifikasi.");
    return context.review;
  }
  await assertThirdPartyDebtPaymentState(tx, saleId);
  const review = reviewThirdPartyLedgerSnapshot(snapshot);
  if (review.state !== "STRUCTURE_OK" || !hasExactRemittanceAllocationHistory(snapshot)) {
    fail("Riwayat penagihan, pembayaran, alokasi per penerima atau penyerahan belum terverifikasi.");
  }
  return review;
}

function getRefundTarget(context: Awaited<ReturnType<typeof verifiedRefundContext>>, obligationId: number) {
  const obligation = context.snapshot.third_party_service_obligations.find(o => o.id === obligationId);
  const item = context.snapshot.sale_print_items.find(p => p.id === obligation?.sale_print_item_id);
  const row = context.review.obligations.find(o => o.id === obligationId);
  if (!obligation || !item || !row || item.charge_mode !== "PASS_THROUGH" || !item.is_active ||
      item.cancelled_at !== null || item.cancelled_by !== null || item.cancel_reason !== null ||
      exactStoredCents(item.qty, "qty titipan") !== 100n ||
      exactStoredCents(item.total_price, "tagihan titipan") !== exactStoredCents(item.unit_price, "harga titipan") ||
      exactStoredCents(row.balance.billed, "ledger tagihan") !== exactStoredCents(item.total_price, "baris titipan")) {
    fail("Kewajiban jasa titipan aktif tidak dapat dibuktikan.");
  }
  return { obligation, item, row, held: exactStoredCents(row.balance.heldForThirdParty, "saldo titipan"),
    billed: exactStoredCents(row.balance.billed, "tagihan titipan"),
    remitted: exactStoredCents(row.balance.remitted, "dana diserahkan") };
}

// Separate evidence endpoint for completed refunds, including a cancelled
// last titipan row. Never returns authorization for a mutation.
export async function previewThirdPartyRefundHistory(tx: Db, saleId: number) {
  const context = await verifiedRefundContext(tx, posId(saleId, "ID nota"));
  return { sale_id: saleId, state: context.review.state, obligations: context.review.obligations,
    paid_bank_subset_verified: context.eligible, can_post: false };
}

/**
 * OWNER-only read-only recovery plan. This never posts, commits a portion,
 * initiates a bank transfer, or treats a promised recovery as received funds.
 */
export async function previewThirdPartyRefundGuard(
  tx: Db, args: { saleId: number; obligationId: number; amount: string },
) {
  const context = await verifiedRefundContext(tx, posId(args.saleId, "ID nota"));
  const target = getRefundTarget(context, posId(args.obligationId, "ID kewajiban"));
  const amount = cents(args.amount, "refund");
  if (amount <= 0n || amount > target.held + target.remitted || amount > target.billed) {
    fail("Refund harus positif dan tidak melebihi dana titipan yang telah diterima.");
  }
  const heldPortion = amount < target.held ? amount : target.held;
  const recovery = amount - heldPortion;
  return {
    sale_id: context.sale.id, obligation_id: target.obligation.id,
    state: recovery > 0n ? "PARTNER_RECOVERY_REQUIRED" as const
      : context.eligible && context.total > amount ? "HELD_FUNDS_ONLY_STAGED" as const : "RECONCILIATION_REQUIRED" as const,
    requested: formatThirdPartyCents(amount), billed: formatThirdPartyCents(target.billed),
    held: formatThirdPartyCents(target.held), remitted: formatThirdPartyCents(target.remitted),
    held_portion: formatThirdPartyCents(heldPortion), recovery_required: formatThirdPartyCents(recovery),
    paid_bank_subset_verified: context.eligible, can_post: false,
    possible_remittance_evidence: target.obligation.entries.filter(e => e.event_type === "REMIT")
      .map(e => ({ event_id: e.id, amount: formatThirdPartyCents(exactStoredCents(e.amount, "penyerahan")),
        financial_entry_id: e.financial_entry_id, account: e.financial_entry?.account.code })),
    message: recovery > 0n ? "Dana yang telah diserahkan belum tersedia untuk refund. Pemulihan perlu dibuktikan dan dicatat melalui kebijakan terpisah."
      : "Preview saja. Refund belum diaktifkan; saldo ledger bukan bukti pemindahan uang fisik.",
  };
}

/**
 * STAGED ONLY: reduce a fully paid pass-through charge and record confirmed
 * bank refund atomically. Partial and full-line reductions are supported,
 * including repeated independently proven refunds. No refund for remitted
 * funds, no zero-whole-invoice settlement, no cash drawer or recovery posting.
 */
export async function stageThirdPartyRefund(tx: Db, args: {
  saleId: number; obligationId: number; amount: string; expectedHeld: string; expectedBilled: string;
  account: "BUSINESS_BANK"; refundConfirmed: boolean; reason: string; transferReference: string;
  createdBy: number; idempotencyKey: string;
}) {
  const saleId = posId(args.saleId, "ID nota");
  const obligationId = posId(args.obligationId, "ID kewajiban");
  const actorId = posId(args.createdBy, "ID OWNER");
  if (args.account !== "BUSINESS_BANK" || args.refundConfirmed !== true) fail("Konfirmasi aktual refund transfer wajib.");
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  const transferReference = typeof args.transferReference === "string" ? args.transferReference.trim() : "";
  if (!reason || reason.length > 1000 || !transferReference || transferReference.length > 255) fail("Alasan dan referensi transfer wajib.");
  let keys: ReturnType<typeof thirdPartyRefundKeys>;
  try { keys = thirdPartyRefundKeys(args.idempotencyKey, transferReference); } catch { return fail("Kunci atau referensi refund tidak valid."); }
  const amount = cents(args.amount, "refund");
  const expectedHeld = cents(args.expectedHeld, "saldo sebelumnya");
  const expectedBilled = cents(args.expectedBilled, "tagihan sebelumnya");
  if (amount <= 0n || amount > expectedHeld || amount > expectedBilled) fail("Nominal refund tidak tersedia dalam saldo titipan.");
  const amountText = formatThirdPartyCents(amount);
  await lockSale(tx, saleId);
  const actor = await tx.users.findUnique({ where: { id: actorId }, select: { role: true, is_active: true } });
  if (!actor || actor.role !== "OWNER" || actor.is_active !== true) fail("OWNER aktif diperlukan.");
  const relation = await tx.third_party_service_obligations.findUnique({
    where: { id: obligationId }, select: { sale_id: true, sale_print_item_id: true },
  });
  if (!relation || relation.sale_id !== saleId || !relation.sale_print_item_id) fail("Kewajiban bukan bagian nota ini.");
  const evidence: ThirdPartyRefundEvidence = { stage: "M4M", sale_id: saleId, obligation_id: obligationId,
    print_item_id: relation.sale_print_item_id, amount: amountText, expected_held: formatThirdPartyCents(expectedHeld),
    expected_billed: formatThirdPartyCents(expectedBilled), account: "BUSINESS_BANK", refund_confirmed: true,
    reason, transfer_reference: transferReference };
  const notes = JSON.stringify(evidence);
  const context = await verifiedRefundContext(tx, saleId);
  const prior = await tx.third_party_liability_events.findMany({ where: { idempotency_key: { in: [keys.refund, keys.reduction] } } });
  // Replay before current held/active checks. A committed refund may already
  // have deactivated the print row. Verify the complete paired proof again.
  if (prior.length) {
    const refunded = prior.find(e => e.idempotency_key === keys.refund);
    const reduced = prior.find(e => e.idempotency_key === keys.reduction);
    if (prior.length !== 2 || !refunded || !reduced || refunded.event_type !== "REFUND" ||
        reduced.event_type !== "REDUCE" || refunded.obligation_id !== obligationId || reduced.obligation_id !== obligationId ||
        refunded.created_by !== actorId || reduced.created_by !== actorId || refunded.notes !== notes || reduced.notes !== notes ||
        exactStoredCents(refunded.amount, "refund sebelumnya") !== amount ||
        exactStoredCents(reduced.amount, "pengurangan sebelumnya") !== amount ||
        context.review.state !== "REFUND_VERIFIED" || !context.eligible) fail("Kunci refund mengarah ke payload atau riwayat berbeda.");
    return { sale_id: saleId, obligation_id: obligationId, state: "ALREADY_REFUNDED" as const,
      refund_event_id: refunded.id, payment_id: refunded.customer_payment_id!, financial_entry_id: refunded.financial_entry_id!,
      amount: amountText };
  }
  const target = getRefundTarget(context, obligationId);
  if (!context.eligible) fail("Refund ini hanya disiapkan untuk nota lunas dengan seluruh penerimaan bank yang terbukti.");
  if (target.held !== expectedHeld || target.billed !== expectedBilled) fail("Saldo atau tagihan titipan berubah; muat ulang.");
  if (amount > target.held) fail("Dana telah diserahkan. Pemulihan pihak ketiga diperlukan sebelum refund.");
  if (amount > target.billed || context.total <= amount) fail("Refund seluruh nilai nota memerlukan penyelesaian terpisah.");
  const nextBilled = target.billed - amount;
  const nextPartner = exactStoredCents(context.snapshot.pass_through_total, "total titipan") - amount;
  const nextTotal = context.total - amount;
  // Real bank account must be active and sufficient. Validate exact cent
  // arithmetic around the unchanged, ordinary finance ledger helper.
  const accounts = await tx.$queryRaw<Array<{ id: number; balance: Prisma.Decimal; is_active: boolean }>>(Prisma.sql`
    SELECT id, balance, is_active FROM financial_accounts WHERE code = 'BUSINESS_BANK' FOR UPDATE
  `);
  const account = accounts[0];
  if (accounts.length !== 1 || !account || !account.is_active) fail("Rekening Usaha tidak aktif.");
  const beforeAccount = exactStoredCents(account.balance, "saldo rekening");
  if (beforeAccount < amount) fail("Saldo Rekening Usaha tidak mencukupi.");
  const payment = await tx.customer_payments.create({
    data: { sale_id: saleId, payment_amount: `-${amountText}`, payment_method: "TRANSFER",
      payment_date: new Date(), created_by: actorId,
      notes: `Refund titipan ${target.obligation.service_name}; ref ${transferReference}; ${reason}` },
  });
  const entry = await recordFinancialEntry(tx, {
    accountCode: "BUSINESS_BANK", direction: "OUT", category: "THIRD_PARTY_REFUND",
    amount: Number(amountText), referenceType: "THIRD_PARTY_OBLIGATION", referenceId: obligationId,
    description: `Refund titipan ${target.obligation.service_name}; nota ${saleId}; ref ${transferReference}`,
    createdBy: actorId, allowNegativeBalance: false,
  });
  const refund = await tx.third_party_liability_events.create({ data: {
    obligation_id: obligationId, event_type: "REFUND", amount: amountText, customer_payment_id: payment.id,
    financial_entry_id: entry.id, idempotency_key: keys.refund, notes, created_by: actorId,
  } });
  await tx.third_party_liability_events.create({ data: {
    obligation_id: obligationId, event_type: "REDUCE", amount: amountText,
    idempotency_key: keys.reduction, notes, created_by: actorId,
  } });
  await tx.sale_print_items.update({ where: { id: target.item.id }, data: nextBilled === 0n ? {
    is_active: false, cancelled_at: new Date(), cancelled_by: actorId, cancel_reason: reason,
  } : { unit_price: formatThirdPartyCents(nextBilled), total_price: formatThirdPartyCents(nextBilled) } });
  await tx.sales.update({ where: { id: saleId }, data: {
    pass_through_total: formatThirdPartyCents(nextPartner), actual_payment_target: formatThirdPartyCents(nextTotal),
    paid_amount: formatThirdPartyCents(nextTotal),
  } });
  await tx.sale_debt_adjustments.create({ data: {
    sale_id: saleId, customer_id: context.sale.customer_id, adjustment_type: "REFUND_PASS_THROUGH",
    total_amount: `-${amountText}`, notes, created_by: actorId,
  } });
  const bankAfter = await tx.financial_accounts.findUnique({ where: { id: account.id } });
  const after = await verifiedRefundContext(tx, saleId);
  const afterRow = after.review.obligations.find(o => o.id === obligationId);
  const afterTarget = after.snapshot.third_party_service_obligations.find(o => o.id === obligationId);
  if (!bankAfter || !bankAfter.is_active || bankAfter.code !== "BUSINESS_BANK" || entry.account_id !== account.id ||
      exactStoredCents(entry.balance_before, "saldo awal rekening") !== beforeAccount ||
      exactStoredCents(entry.balance_after, "saldo akhir mutasi") !== beforeAccount - amount ||
      exactStoredCents(bankAfter.balance, "saldo akhir rekening") !== beforeAccount - amount ||
      !after.eligible || after.review.state !== "REFUND_VERIFIED" || !afterRow || !afterTarget ||
      exactStoredCents(afterRow.balance.heldForThirdParty, "saldo titipan akhir") !== target.held - amount ||
      exactStoredCents(afterRow.balance.billed, "tagihan titipan akhir") !== nextBilled ||
      exactStoredCents(afterRow.balance.refunded, "refund kumulatif") !==
        exactStoredCents(target.row.balance.refunded, "refund sebelumnya") + amount ||
      after.total !== nextTotal || after.paid !== nextTotal) fail("Bukti atomik refund tidak konsisten.");

  // Assert exactly one appended negative payment, one pair of events, one
  // target item change and the three intended header money fields changed.
  const reverted = { ...after.snapshot, pass_through_total: context.snapshot.pass_through_total,
    paid_amount: context.snapshot.paid_amount, sale_print_items: after.snapshot.sale_print_items.map(p =>
      p.id === target.item.id ? target.item : p),
    customer_payments: after.snapshot.customer_payments.filter(p => p.id !== payment.id),
    third_party_service_obligations: after.snapshot.third_party_service_obligations.map(o =>
      o.id === obligationId ? { ...o, entries: o.entries.slice(0, -2) } : o) };
  const revertedHeader = { ...after.sale, pass_through_total: context.sale.pass_through_total,
    paid_amount: context.sale.paid_amount, actual_payment_target: context.sale.actual_payment_target };
  if (JSON.stringify(reverted) !== JSON.stringify(context.snapshot) ||
      JSON.stringify(revertedHeader) !== JSON.stringify(context.sale)) fail("Nota atau riwayat lain ikut berubah saat refund.");
  await tx.activity_logs.create({ data: { user_id: actorId, action: "COMMERCIAL_THIRD_PARTY_REFUND",
    description: `Refund titipan ${amountText}; nota ${saleId}; event ${refund.id}; mutasi ${entry.id}`,
    reference_type: "THIRD_PARTY_OBLIGATION", reference_id: obligationId } });
  return { sale_id: saleId, obligation_id: obligationId, state: "REFUNDED" as const,
    refund_event_id: refund.id, payment_id: payment.id, financial_entry_id: entry.id, amount: amountText };
}
