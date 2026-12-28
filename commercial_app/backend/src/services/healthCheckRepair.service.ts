import { createHash } from "crypto";
import { Prisma } from "@prisma/client";

import { hasThirdPartyFinanceHistory, hasThirdPartySaleHistory, assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "./commercialThirdPartyLifecycle.service";
import prisma from "../config/prisma";

export const HEALTH_REPAIR_CODES = [
  "CASH_SESSION_EXPECTED_MISMATCH",
  "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH",
  "FINANCIAL_LEDGER_CHAIN_BROKEN",
  "FINANCIAL_ACCOUNT_BALANCE_MISMATCH",
  "CUSTOMER_DEBT_CASH_SETTLEMENT_MISMATCH",
] as const;

export type HealthRepairCode = (typeof HEALTH_REPAIR_CODES)[number];

type DbClient = Prisma.TransactionClient | typeof prisma;

type RepairChange = {
  key: string;
  label: string;
  before: number | string | null;
  after: number | string | null;
  value_type: "MONEY" | "NUMBER" | "TEXT" | "DATE";
};

export type HealthRepairPreview = {
  supported: boolean;
  repairable: boolean;
  code: string;
  entity_id: number;
  title: string;
  message: string;
  warning: string;
  fingerprint: string | null;
  changes: RepairChange[];
  metadata: Record<string, unknown>;
};

const MONEY_TOLERANCE = 0.005;
const CASH_INFORMATION_ONLY_CATEGORIES = new Set([
  "THR_RESERVE",
  "THR_RELEASE",
]);
const DEBT_TRANSACTION_TYPES = new Set([
  "DP",
  "DEBT",
  "OPENING_CUSTOMER_DEBT",
]);

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: unknown) {
  const amount = toNumber(value);
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function sameMoney(left: unknown, right: unknown) {
  return Math.abs(roundMoney(left) - roundMoney(right)) < MONEY_TOLERANCE;
}

function fingerprint(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

function normalizeCode(value: unknown): HealthRepairCode | null {
  const clean = String(value || "").trim().toUpperCase();

  return (HEALTH_REPAIR_CODES as readonly string[]).includes(clean)
    ? (clean as HealthRepairCode)
    : null;
}

function getJakartaDateOnly(value: Date) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const [year, month, day] = formatter.format(value).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function toDateLabel(value: Date | null | undefined) {
  if (!value) return "-";
  return value.toISOString().slice(0, 10);
}

function calculateCashSnapshot(session: {
  status: string;
  opening_cash: unknown;
  closing_cash?: unknown | null;
  expected_cash?: unknown | null;
  difference?: unknown | null;
  difference_status?: string | null;
  cash_entries: Array<{
    entry_type: string;
    category: string;
    amount: unknown;
    affect_cash: boolean;
  }>;
}) {
  const entryNet = session.cash_entries.reduce((sum, entry) => {
    if (entry.affect_cash === false) return sum;

    const category = String(entry.category || "").trim().toUpperCase();
    if (CASH_INFORMATION_ONLY_CATEGORIES.has(category)) return sum;

    const amount = toNumber(entry.amount);
    const entryType = String(entry.entry_type || "").trim().toUpperCase();
    return entryType === "OUT" ? sum - amount : sum + amount;
  }, 0);

  const expectedCash = roundMoney(toNumber(session.opening_cash) + entryNet);
  const closingCash =
    session.closing_cash === null || session.closing_cash === undefined
      ? null
      : roundMoney(session.closing_cash);
  const difference =
    String(session.status || "").toUpperCase() === "CLOSED" &&
    closingCash !== null
      ? roundMoney(closingCash - expectedCash)
      : null;
  const differenceStatus =
    String(session.status || "").toUpperCase() === "CLOSED"
      ? difference === 0
        ? "BALANCED"
        : "PENDING"
      : session.difference_status || "PENDING";

  return {
    expectedCash,
    closingCash,
    difference,
    differenceStatus,
  };
}

async function buildCashSessionPreview(
  db: DbClient,
  entityId: number,
): Promise<HealthRepairPreview> {
  const session = await db.cash_sessions.findUnique({
    where: { id: entityId },
    include: {
      cash_entries: {
        select: {
          id: true,
          entry_type: true,
          category: true,
          amount: true,
          affect_cash: true,
        },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!session) {
    throw new Error("Cash session tidak ditemukan");
  }

  const snapshot = calculateCashSnapshot(session);
  const status = String(session.status || "").toUpperCase();
  const repairable = status === "CLOSED";
  const state = {
    id: session.id,
    status,
    expected_cash: roundMoney(session.expected_cash),
    difference:
      session.difference === null ? null : roundMoney(session.difference),
    difference_status: session.difference_status || null,
    entry_count: session.cash_entries.length,
    entry_ids: session.cash_entries.map((entry) => entry.id),
    calculated_expected_cash: snapshot.expectedCash,
    calculated_difference: snapshot.difference,
  };

  return {
    supported: true,
    repairable,
    code: "CASH_SESSION_EXPECTED_MISMATCH",
    entity_id: entityId,
    title: "Sinkronkan snapshot Kas Harian",
    message: repairable
      ? `Sesi kas ${toDateLabel(session.session_date)} akan dihitung ulang dari opening cash dan seluruh cash_entries.`
      : "Sesi kas masih OPEN. Cash Page sudah menghitung saldo secara live sehingga snapshot tidak perlu diperbaiki.",
    warning:
      "Repair tidak membuat transaksi kas baru dan tidak mengubah closing cash. Hanya expected_cash, difference, serta difference_status yang disinkronkan.",
    fingerprint: repairable ? fingerprint(state) : null,
    changes: [
      {
        key: "expected_cash",
        label: "Expected cash",
        before: roundMoney(session.expected_cash),
        after: snapshot.expectedCash,
        value_type: "MONEY",
      },
      {
        key: "difference",
        label: "Selisih sesi",
        before:
          session.difference === null ? null : roundMoney(session.difference),
        after: snapshot.difference,
        value_type: "MONEY",
      },
      {
        key: "difference_status",
        label: "Status selisih",
        before: session.difference_status || "PENDING",
        after: snapshot.differenceStatus,
        value_type: "TEXT",
      },
    ],
    metadata: {
      session_date: toDateLabel(session.session_date),
      status,
      entry_count: session.cash_entries.length,
      closing_cash: snapshot.closingCash,
    },
  };
}

async function resolveFinanceAccountId(
  db: DbClient,
  code: HealthRepairCode,
  entityId: number,
) {
  if (code === "FINANCIAL_ACCOUNT_BALANCE_MISMATCH") {
    return entityId;
  }

  const entry = await db.financial_entries.findUnique({
    where: { id: entityId },
    select: { account_id: true },
  });

  if (!entry) {
    throw new Error("Financial entry tidak ditemukan");
  }

  return entry.account_id;
}

async function buildFinancePreview(
  db: DbClient,
  code: HealthRepairCode,
  entityId: number,
): Promise<HealthRepairPreview> {
  const accountId = await resolveFinanceAccountId(db, code, entityId);
  const account = await db.financial_accounts.findUnique({
    where: { id: accountId },
    include: {
      entries: {
        orderBy: [{ created_at: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!account) {
    throw new Error("Akun Finance tidak ditemukan");
  }

  if (await hasThirdPartyFinanceHistory(db, accountId)) {
    return { supported: true, repairable: false, code, entity_id: entityId,
      title: "Rekonsiliasi mutasi dana titipan",
      message: "Akun mengandung riwayat dana titipan; repair otomatis diblokir.",
      warning: "Perlu rekonsiliasi kewajiban dan mutasi terkait sebelum membangun ulang ledger.",
      fingerprint: null, changes: [], metadata: { account_id: accountId, third_party_history: true } };
  }

  const firstEntry = account.entries[0];
  const openingBaseBalance = firstEntry
    ? firstEntry.category === "OPENING_BALANCE"
      ? 0
      : roundMoney(firstEntry.balance_before)
    : roundMoney(account.balance);

  let runningBalance = openingBaseBalance;
  let correctedEntryCount = 0;
  const entryStates: Array<{
    id: number;
    before: number;
    after: number;
    expected_before: number;
    expected_after: number;
  }> = [];

  for (const entry of account.entries) {
    const expectedBefore = roundMoney(runningBalance);
    const expectedAfter = roundMoney(
      String(entry.direction || "").toUpperCase() === "OUT"
        ? expectedBefore - toNumber(entry.amount)
        : expectedBefore + toNumber(entry.amount),
    );

    const currentBefore = roundMoney(entry.balance_before);
    const currentAfter = roundMoney(entry.balance_after);
    if (
      !sameMoney(currentBefore, expectedBefore) ||
      !sameMoney(currentAfter, expectedAfter)
    ) {
      correctedEntryCount += 1;
    }

    entryStates.push({
      id: entry.id,
      before: currentBefore,
      after: currentAfter,
      expected_before: expectedBefore,
      expected_after: expectedAfter,
    });

    runningBalance = expectedAfter;
  }

  const oldBalance = roundMoney(account.balance);
  const newBalance = roundMoney(runningBalance);
  const state = {
    account_id: account.id,
    account_balance: oldBalance,
    opening_base_balance: openingBaseBalance,
    entries: entryStates,
  };

  return {
    supported: true,
    repairable: account.is_active !== false,
    code,
    entity_id: entityId,
    title: `Bangun ulang ledger ${account.name}`,
    message: `${correctedEntryCount} dari ${account.entries.length} mutasi akan diperiksa ulang secara berurutan dari mutasi pertama sampai terakhir.`,
    warning:
      "Nominal, direction, kategori, referensi, dan tanggal transaksi tidak diubah. Repair hanya membangun ulang balance_before, balance_after, dan saldo akun akhir.",
    fingerprint: account.is_active !== false ? fingerprint(state) : null,
    changes: [
      {
        key: "corrected_entries",
        label: "Mutasi yang perlu dikoreksi",
        before: correctedEntryCount,
        after: 0,
        value_type: "NUMBER",
      },
      {
        key: "account_balance",
        label: "Saldo akun",
        before: oldBalance,
        after: newBalance,
        value_type: "MONEY",
      },
    ],
    metadata: {
      account_id: account.id,
      account_code: account.code,
      account_name: account.name,
      entry_count: account.entries.length,
      corrected_entry_count: correctedEntryCount,
      opening_base_balance: openingBaseBalance,
    },
  };
}

async function getDebtSettlementSource(
  db: DbClient,
  entityId: number,
) {
  const sale = await db.sales.findUnique({
    where: { id: entityId },
    include: {
      customers: {
        select: { customer_name: true },
      },
      customer_payments: {
        orderBy: [{ payment_date: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!sale) {
    throw new Error("Invoice piutang tidak ditemukan");
  }

  const transactionType = String(sale.transaction_type || "").toUpperCase();
  const paymentStatus = String(sale.payment_status || "").toUpperCase();
  const cashPayments = sale.customer_payments.filter((payment) => {
    return (
      String(payment.payment_method || "").trim().toUpperCase() === "CASH" &&
      toNumber(payment.payment_amount) > 0
    );
  });
  const expectedAmount = roundMoney(
    cashPayments.reduce(
      (total, payment) => total + toNumber(payment.payment_amount),
      0,
    ),
  );
  const latestPaymentDate = cashPayments.reduce<Date | null>(
    (latest, payment) => {
      if (!payment.payment_date) return latest;
      if (!latest || payment.payment_date > latest) return payment.payment_date;
      return latest;
    },
    null,
  );
  const settlementMoment =
    sale.settled_at || latestPaymentDate || sale.created_at || new Date();
  const settlementDate = getJakartaDateOnly(settlementMoment);
  const targetSession = await db.cash_sessions.findUnique({
    where: { session_date: settlementDate },
  });
  const entries = await db.cash_entries.findMany({
    where: {
      reference_type: "SALE_SETTLEMENT",
      reference_id: sale.id,
    },
    orderBy: { id: "asc" },
  });

  return {
    sale,
    transactionType,
    paymentStatus,
    expectedAmount,
    cashPayments,
    settlementDate,
    targetSession,
    entries,
  };
}

async function buildDebtSettlementPreview(
  db: DbClient,
  entityId: number,
): Promise<HealthRepairPreview> {
  const source = await getDebtSettlementSource(db, entityId);
  const titipanHistory = await hasThirdPartySaleHistory(db, entityId);
  const actualAmount = roundMoney(
    source.entries.reduce((sum, entry) => sum + toNumber(entry.amount), 0),
  );
  const hasDuplicate = source.entries.length > 1;
  const validDebtType = DEBT_TRANSACTION_TYPES.has(source.transactionType);
  const isPaid = source.paymentStatus === "PAID";
  const hasTargetSession = Boolean(source.targetSession);
  const repairable =
    !titipanHistory &&
    validDebtType &&
    isPaid &&
    source.expectedAmount > 0 &&
    !hasDuplicate &&
    hasTargetSession;
  const existingEntry = source.entries[0] || null;

  const state = {
    sale_id: source.sale.id,
    transaction_type: source.transactionType,
    payment_status: source.paymentStatus,
    expected_amount: source.expectedAmount,
    payment_ids: source.cashPayments.map((payment) => payment.id),
    payment_amounts: source.cashPayments.map((payment) =>
      roundMoney(payment.payment_amount),
    ),
    settlement_entries: source.entries.map((entry) => ({
      id: entry.id,
      amount: roundMoney(entry.amount),
      cash_session_id: entry.cash_session_id,
      entry_type: entry.entry_type,
      category: entry.category,
      affect_cash: entry.affect_cash,
      payment_method: entry.payment_method,
    })),
    target_session_id: source.targetSession?.id || null,
    target_session_date: toDateLabel(source.settlementDate),
  };

  let blockingReason = "";
  if (titipanHistory) {
    blockingReason = "Nota memiliki riwayat dana titipan; settlement kas memerlukan rekonsiliasi terpisah.";
  } else if (!validDebtType) {
    blockingReason = `Transaction type ${source.transactionType || "-"} bukan jenis piutang tertahan yang aman diperbaiki otomatis.`;
  } else if (!isPaid) {
    blockingReason = "Invoice belum berstatus PAID.";
  } else if (source.expectedAmount <= 0) {
    blockingReason = "Tidak ditemukan pembayaran CASH positif pada invoice ini.";
  } else if (hasDuplicate) {
    blockingReason = `Ditemukan ${source.entries.length} SALE_SETTLEMENT. Duplikasi harus diperiksa manual sebelum repair.`;
  } else if (!hasTargetSession) {
    blockingReason = `Cash session tanggal ${toDateLabel(source.settlementDate)} tidak ditemukan.`;
  }

  return {
    supported: true,
    repairable,
    code: "CUSTOMER_DEBT_CASH_SETTLEMENT_MISMATCH",
    entity_id: entityId,
    title: `Perbaiki settlement ${source.sale.invoice_number}`,
    message: repairable
      ? "Satu SALE_SETTLEMENT akan dibuat atau diperbarui agar sama dengan seluruh pembayaran CASH tertahan pada invoice ini."
      : blockingReason,
    warning:
      "Repair tidak mengubah total invoice, customer_payments, omzet, profit, Rekening Usaha, atau metode pembayaran. Cash session yang terdampak akan dihitung ulang.",
    fingerprint: repairable ? fingerprint(state) : null,
    changes: [
      {
        key: "settlement_amount",
        label: "Nominal SALE_SETTLEMENT",
        before: actualAmount,
        after: source.expectedAmount,
        value_type: "MONEY",
      },
      {
        key: "cash_session",
        label: "Cash session tujuan",
        before: existingEntry
          ? `#${existingEntry.cash_session_id}`
          : "Belum ada",
        after: source.targetSession
          ? `#${source.targetSession.id} · ${toDateLabel(source.targetSession.session_date)}`
          : `Tidak ditemukan · ${toDateLabel(source.settlementDate)}`,
        value_type: "TEXT",
      },
      {
        key: "settlement_count",
        label: "Jumlah entry settlement",
        before: source.entries.length,
        after: 1,
        value_type: "NUMBER",
      },
    ],
    metadata: {
      invoice_number: source.sale.invoice_number,
      third_party_history: titipanHistory,
      customer_name:
        source.sale.customer_name ||
        source.sale.customers?.customer_name ||
        "Umum",
      transaction_type: source.transactionType,
      payment_status: source.paymentStatus,
      cash_payment_count: source.cashPayments.length,
      settlement_entry_count: source.entries.length,
      target_session_id: source.targetSession?.id || null,
      target_session_date: toDateLabel(source.settlementDate),
    },
  };
}

export function isHealthRepairCode(value: unknown): value is HealthRepairCode {
  return normalizeCode(value) !== null;
}

export async function buildHealthRepairPreview(args: {
  code: unknown;
  entityId: number;
  db?: DbClient;
}) {
  const code = normalizeCode(args.code);
  if (!code) {
    return {
      supported: false,
      repairable: false,
      code: String(args.code || ""),
      entity_id: args.entityId,
      title: "Repair otomatis belum tersedia",
      message:
        "Temuan ini membutuhkan pemeriksaan manual karena Bubiq tidak dapat menentukan sumber data yang benar dengan aman.",
      warning:
        "Gunakan tombol Buka Data dan lakukan koreksi setelah sumber masalah dipastikan.",
      fingerprint: null,
      changes: [],
      metadata: {},
    } satisfies HealthRepairPreview;
  }

  const db = args.db || prisma;

  if (code === "CASH_SESSION_EXPECTED_MISMATCH") {
    return buildCashSessionPreview(db, args.entityId);
  }

  if (
    code === "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH" ||
    code === "FINANCIAL_LEDGER_CHAIN_BROKEN" ||
    code === "FINANCIAL_ACCOUNT_BALANCE_MISMATCH"
  ) {
    return buildFinancePreview(db, code, args.entityId);
  }

  return buildDebtSettlementPreview(db, args.entityId);
}

async function recalculateSessionSnapshot(
  tx: Prisma.TransactionClient,
  sessionId: number,
) {
  const session = await tx.cash_sessions.findUnique({
    where: { id: sessionId },
    include: {
      cash_entries: {
        select: {
          entry_type: true,
          category: true,
          amount: true,
          affect_cash: true,
        },
      },
    },
  });

  if (!session) return null;
  const snapshot = calculateCashSnapshot(session);

  return tx.cash_sessions.update({
    where: { id: session.id },
    data: {
      expected_cash: snapshot.expectedCash,
      difference: snapshot.difference,
      difference_status: snapshot.differenceStatus,
      difference_note:
        String(session.status || "").toUpperCase() === "CLOSED" &&
        snapshot.difference !== 0
          ? null
          : session.difference_note,
    },
  });
}

async function executeCashRepair(
  tx: Prisma.TransactionClient,
  entityId: number,
) {
  await tx.$queryRaw(Prisma.sql`
    SELECT id
    FROM cash_sessions
    WHERE id = ${entityId}
    FOR UPDATE
  `);

  const updated = await recalculateSessionSnapshot(tx, entityId);
  if (!updated) throw new Error("Cash session tidak ditemukan");

  return {
    referenceType: "CASH_SESSION",
    referenceId: updated.id,
    action: "HEALTH_REPAIR_CASH_SESSION",
    description: `Health Check memperbarui snapshot sesi kas ${toDateLabel(updated.session_date)}. Expected cash ${roundMoney(updated.expected_cash)}, selisih ${updated.difference === null ? "-" : roundMoney(updated.difference)}.`,
  };
}

async function executeFinanceRepair(
  tx: Prisma.TransactionClient,
  code: HealthRepairCode,
  entityId: number,
) {
  const accountId = await resolveFinanceAccountId(tx, code, entityId);
  await tx.$queryRaw(Prisma.sql`
    SELECT id
    FROM financial_accounts
    WHERE id = ${accountId}
    FOR UPDATE
  `);

  const account = await tx.financial_accounts.findUnique({
    where: { id: accountId },
  });
  if (!account) throw new Error("Akun Finance tidak ditemukan");

  if (await hasThirdPartyFinanceHistory(tx, accountId)) throw new ThirdPartyCrossPathBlocked(
    "Repair ledger akun dengan dana titipan belum aman.");
  const entries = await tx.financial_entries.findMany({
    where: { account_id: accountId },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  const firstEntry = entries[0];
  let runningBalance = firstEntry
    ? firstEntry.category === "OPENING_BALANCE"
      ? 0
      : roundMoney(firstEntry.balance_before)
    : roundMoney(account.balance);
  let corrected = 0;

  for (const entry of entries) {
    const expectedBefore = roundMoney(runningBalance);
    const expectedAfter = roundMoney(
      String(entry.direction || "").toUpperCase() === "OUT"
        ? expectedBefore - toNumber(entry.amount)
        : expectedBefore + toNumber(entry.amount),
    );

    if (
      !sameMoney(entry.balance_before, expectedBefore) ||
      !sameMoney(entry.balance_after, expectedAfter)
    ) {
      await tx.financial_entries.update({
        where: { id: entry.id },
        data: {
          balance_before: expectedBefore,
          balance_after: expectedAfter,
        },
      });
      corrected += 1;
    }

    runningBalance = expectedAfter;
  }

  const oldBalance = roundMoney(account.balance);
  const newBalance = roundMoney(runningBalance);
  if (!sameMoney(oldBalance, newBalance)) {
    await tx.financial_accounts.update({
      where: { id: account.id },
      data: { balance: newBalance },
    });
  }

  return {
    referenceType: "FINANCIAL_ACCOUNT",
    referenceId: account.id,
    action: "HEALTH_REPAIR_FINANCE_LEDGER",
    description: `Health Check membangun ulang ledger ${account.name}. ${corrected} mutasi dikoreksi, saldo ${oldBalance} menjadi ${newBalance}.`,
  };
}

async function executeDebtSettlementRepair(
  tx: Prisma.TransactionClient,
  entityId: number,
  userId: number | null,
) {
  await tx.$queryRaw(Prisma.sql`
    SELECT id
    FROM sales
    WHERE id = ${entityId}
    FOR UPDATE
  `);

  await assertNoThirdPartyHistoryForMutation(tx, entityId);
  const source = await getDebtSettlementSource(tx, entityId);
  if (!DEBT_TRANSACTION_TYPES.has(source.transactionType)) {
    throw new Error("Transaction type invoice tidak aman untuk repair otomatis");
  }
  if (source.paymentStatus !== "PAID") {
    throw new Error("Invoice belum berstatus PAID");
  }
  if (source.expectedAmount <= 0) {
    throw new Error("Tidak ditemukan pembayaran CASH positif");
  }
  if (source.entries.length > 1) {
    throw new Error(
      "Ditemukan lebih dari satu SALE_SETTLEMENT. Periksa duplikasi secara manual.",
    );
  }
  if (!source.targetSession) {
    throw new Error(
      `Cash session tanggal ${toDateLabel(source.settlementDate)} tidak ditemukan`,
    );
  }

  const oldSessionId = source.entries[0]?.cash_session_id || null;
  const targetSessionId = source.targetSession.id;
  const sessionIds = Array.from(
    new Set([oldSessionId, targetSessionId].filter(Boolean) as number[]),
  ).sort((left, right) => left - right);

  if (sessionIds.length > 0) {
    await tx.$queryRaw(Prisma.sql`
      SELECT id
      FROM cash_sessions
      WHERE id IN (${Prisma.join(sessionIds)})
      ORDER BY id
      FOR UPDATE
    `);
  }

  const customerName =
    source.sale.customer_name ||
    source.sale.customers?.customer_name ||
    "Umum";
  const description = `Pelunasan Nota Hutang ${source.sale.invoice_number} - ${customerName} via CASH (repair Health Check)`;

  if (source.entries[0]) {
    await tx.cash_entries.update({
      where: { id: source.entries[0].id },
      data: {
        cash_session_id: targetSessionId,
        entry_type: "IN",
        category: "SALE_SETTLEMENT",
        amount: source.expectedAmount,
        affect_profit: false,
        affect_cash: true,
        payment_method: "CASH",
        description,
        reference_type: "SALE_SETTLEMENT",
        reference_id: source.sale.id,
        created_by: source.entries[0].created_by || userId,
      },
    });
  } else {
    await tx.cash_entries.create({
      data: {
        cash_session_id: targetSessionId,
        entry_type: "IN",
        category: "SALE_SETTLEMENT",
        amount: source.expectedAmount,
        affect_profit: false,
        affect_cash: true,
        payment_method: "CASH",
        description,
        reference_type: "SALE_SETTLEMENT",
        reference_id: source.sale.id,
        created_by: userId,
        created_at: source.sale.settled_at || source.settlementDate,
      },
    });
  }

  for (const sessionId of sessionIds) {
    await recalculateSessionSnapshot(tx, sessionId);
  }

  return {
    referenceType: "SALE",
    referenceId: source.sale.id,
    action: "HEALTH_REPAIR_DEBT_SETTLEMENT",
    description: `Health Check memperbaiki SALE_SETTLEMENT ${source.sale.invoice_number} menjadi ${source.expectedAmount} pada cash session ${toDateLabel(source.targetSession.session_date)}.`,
  };
}

export async function executeHealthRepair(args: {
  code: unknown;
  entityId: number;
  expectedFingerprint: string;
  userId: number | null;
}) {
  const code = normalizeCode(args.code);
  if (!code) {
    throw new Error("Repair otomatis belum tersedia untuk temuan ini");
  }

  return prisma.$transaction(async (tx) => {
    /*
     * Kunci entity utama sebelum fingerprint dihitung ulang.
     * Ini mencegah preview lama dieksekusi ketika ada mutasi lain yang
     * masuk bersamaan pada sesi kas, akun Finance, atau invoice piutang.
     */
    if (code === "CASH_SESSION_EXPECTED_MISMATCH") {
      await tx.$queryRaw(Prisma.sql`
        SELECT id
        FROM cash_sessions
        WHERE id = ${args.entityId}
        FOR UPDATE
      `);
    } else if (
      code === "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH" ||
      code === "FINANCIAL_LEDGER_CHAIN_BROKEN" ||
      code === "FINANCIAL_ACCOUNT_BALANCE_MISMATCH"
    ) {
      const accountId = await resolveFinanceAccountId(
        tx,
        code,
        args.entityId,
      );
      await tx.$queryRaw(Prisma.sql`
        SELECT id
        FROM financial_accounts
        WHERE id = ${accountId}
        FOR UPDATE
      `);
    } else {
      await tx.$queryRaw(Prisma.sql`
        SELECT id
        FROM sales
        WHERE id = ${args.entityId}
        FOR UPDATE
      `);
    }

    const latestPreview: HealthRepairPreview = await buildHealthRepairPreview({
      code,
      entityId: args.entityId,
      db: tx,
    });

    if (latestPreview.metadata.third_party_history === true) throw new ThirdPartyCrossPathBlocked(latestPreview.message);
    if (!latestPreview.repairable || !latestPreview.fingerprint) {
      throw new Error(latestPreview.message || "Temuan tidak dapat diperbaiki");
    }

    if (latestPreview.fingerprint !== args.expectedFingerprint) {
      throw new Error(
        "Data berubah setelah preview. Jalankan Preview Perbaikan ulang sebelum melanjutkan.",
      );
    }

    let activity:
      | Awaited<ReturnType<typeof executeCashRepair>>
      | Awaited<ReturnType<typeof executeFinanceRepair>>
      | Awaited<ReturnType<typeof executeDebtSettlementRepair>>;

    if (code === "CASH_SESSION_EXPECTED_MISMATCH") {
      activity = await executeCashRepair(tx, args.entityId);
    } else if (
      code === "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH" ||
      code === "FINANCIAL_LEDGER_CHAIN_BROKEN" ||
      code === "FINANCIAL_ACCOUNT_BALANCE_MISMATCH"
    ) {
      activity = await executeFinanceRepair(tx, code, args.entityId);
    } else {
      activity = await executeDebtSettlementRepair(
        tx,
        args.entityId,
        args.userId,
      );
    }

    await tx.activity_logs.create({
      data: {
        user_id: args.userId,
        action: activity.action,
        description: activity.description,
        reference_type: activity.referenceType,
        reference_id: activity.referenceId,
      },
    });

    return {
      success: true,
      code,
      entity_id: args.entityId,
      action: activity.action,
      message: "Perbaikan berhasil dijalankan dan dicatat di Activity Logs.",
    };
  });
}
