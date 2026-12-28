import { Prisma } from "@prisma/client";
import { recordFinancialEntry } from "./financialLedger.service";

const POSTED_THR_STATUSES = ["EARNED", "REVERSED"];

export type ThrPayoutFundingSource =
  | "THR_CASH_RESERVE"
  | "CASH_STORAGE"
  | "BUSINESS_BANK"
  | "CASH_DRAWER"
  | "NONE";

function roundMoney(value: number | string | null | undefined) {
  return Math.round(Number(value || 0));
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Terjadi kesalahan";
}

function getJakartaTodayDate() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const [year, month, day] = formatter
    .format(new Date())
    .split("-")
    .map(Number);

  return new Date(Date.UTC(year, month - 1, day));
}

async function getOpenCashSession(tx: Prisma.TransactionClient) {
  return tx.cash_sessions.findFirst({
    where: {
      session_date: getJakartaTodayDate(),
      status: "OPEN",
    },
  });
}

function normalizeFundingSource(value?: unknown): ThrPayoutFundingSource {
  const source = String(value || "").trim().toUpperCase();

  if (
    source === "THR_CASH_RESERVE" ||
    source === "THR_RESERVE" ||
    source === "KAS_THR"
  ) {
    return "THR_CASH_RESERVE";
  }

  if (source === "CASH_DRAWER" || source === "KAS_LACI") {
    return "CASH_DRAWER";
  }

  if (
    source === "BUSINESS_BANK" ||
    source === "BANK" ||
    source === "TRANSFER" ||
    source === "REKENING"
  ) {
    return "BUSINESS_BANK";
  }

  if (
    source === "NONE" ||
    source === "NO_CASH" ||
    source === "LEDGER_ONLY"
  ) {
    return "NONE";
  }

  return "THR_CASH_RESERVE";
}

function getFundingSourceLabel(source: ThrPayoutFundingSource) {
  if (source === "THR_CASH_RESERVE") return "Kas THR";
  if (source === "CASH_DRAWER") return "Kas Laci";
  if (source === "BUSINESS_BANK") return "Rekening Usaha";
  if (source === "NONE") return "Tanpa mutasi kas";

  return "Kas Simpanan";
}

export function toThrErrorMessage(error: unknown) {
  return getErrorMessage(error);
}

export async function getCustomerThrBalance(
  tx: Prisma.TransactionClient,
  customerId: number,
) {
  const customer = await tx.customers.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      customer_name: true,
      phone: true,
      address: true,
    },
  });

  if (!customer) {
    throw new Error("Customer tidak ditemukan");
  }

  const [posted, pending, reversed] = await Promise.all([
    tx.customer_thr_transactions.aggregate({
      where: {
        customer_id: customerId,
        status: { in: POSTED_THR_STATUSES },
      },
      _sum: {
        amount: true,
        qty: true,
      },
    }),
    tx.customer_thr_transactions.aggregate({
      where: {
        customer_id: customerId,
        status: "PENDING",
      },
      _sum: {
        amount: true,
        qty: true,
      },
    }),
    tx.customer_thr_transactions.aggregate({
      where: {
        customer_id: customerId,
        status: "REVERSED",
      },
      _sum: {
        amount: true,
        qty: true,
      },
    }),
  ]);

  const balanceAmount = Math.max(roundMoney(Number(posted._sum.amount || 0)), 0);
  const balanceQty = Math.max(Number(posted._sum.qty || 0), 0);

  return {
    customer,
    balance_amount: balanceAmount,
    balance_qty: balanceQty,
    earned_amount: balanceAmount,
    earned_qty: balanceQty,
    pending_amount: Math.max(roundMoney(Number(pending._sum.amount || 0)), 0),
    pending_qty: Math.max(Number(pending._sum.qty || 0), 0),
    reversed_amount: Math.abs(roundMoney(Number(reversed._sum.amount || 0))),
    reversed_qty: Math.abs(Number(reversed._sum.qty || 0)),
  };
}

export async function getCustomerThrLedger(
  tx: Prisma.TransactionClient,
  customerId: number,
) {
  await getCustomerThrBalance(tx, customerId);

  return tx.customer_thr_transactions.findMany({
    where: {
      customer_id: customerId,
    },
    orderBy: {
      created_at: "desc",
    },
    take: 100,
    include: {
      sales: {
        select: {
          id: true,
          invoice_number: true,
          created_at: true,
        },
      },
    },
  });
}

export async function getGlobalThrSummary(tx: Prisma.TransactionClient) {
  const [posted, pending, cashReserveAccount] = await Promise.all([
    tx.customer_thr_transactions.aggregate({
      where: {
        status: { in: POSTED_THR_STATUSES },
      },
      _sum: {
        amount: true,
        qty: true,
      },
    }),
    tx.customer_thr_transactions.aggregate({
      where: {
        status: "PENDING",
      },
      _sum: {
        amount: true,
        qty: true,
      },
    }),
    tx.financial_accounts.findUnique({
      where: {
        code: "THR_CASH_RESERVE",
      },
      select: {
        balance: true,
      },
    }),
  ]);

  const earnedAmount = Math.max(roundMoney(Number(posted._sum.amount || 0)), 0);
  const cashReserveAmount = Math.max(
    roundMoney(Number(cashReserveAccount?.balance || 0)),
    0,
  );
  const unfundedAmount = Math.max(earnedAmount - cashReserveAmount, 0);
  const overfundedAmount = Math.max(cashReserveAmount - earnedAmount, 0);

  return {
    earned_amount: earnedAmount,
    earned_qty: Math.max(Number(posted._sum.qty || 0), 0),
    pending_amount: Math.max(roundMoney(Number(pending._sum.amount || 0)), 0),
    pending_qty: Math.max(Number(pending._sum.qty || 0), 0),

    // Kewajiban logis kepada customer.
    total_thr_reserve: earnedAmount,

    // Uang fisik yang benar-benar sudah disisihkan ke penyimpanan THR.
    cash_reserve_amount: cashReserveAmount,
    unfunded_amount: unfundedAmount,
    overfunded_amount: overfundedAmount,
    funding_coverage_percent:
      earnedAmount > 0
        ? Number(((cashReserveAmount / earnedAmount) * 100).toFixed(2))
        : cashReserveAmount > 0
          ? 100
          : 0,
  };
}

async function recordThrPayoutFunding(
  tx: Prisma.TransactionClient,
  args: {
    source: ThrPayoutFundingSource;
    amount: number;
    payoutId: number;
    customerName: string;
    userId?: number | null;
    notes?: string | null;
  },
) {
  const amount = roundMoney(args.amount);
  if (amount <= 0 || args.source === "NONE") return null;

  const description =
    args.notes ||
    `Berikan THR ${args.customerName} dari ${getFundingSourceLabel(args.source)}`;

  if (args.source === "CASH_DRAWER") {
    const session = await getOpenCashSession(tx);

    if (!session) {
      throw new Error(
        "Kas harian belum dibuka. Untuk THR dari uang simpanan, pilih Kas Simpanan.",
      );
    }

    return tx.cash_entries.create({
      data: {
        cash_session_id: session.id,
        entry_type: "OUT",
        category: "CUSTOMER_THR_PAYOUT",
        amount,
        affect_profit: false,
        affect_cash: true,
        payment_method: "CASH",
        description,
        reference_type: "CUSTOMER_THR",
        reference_id: args.payoutId,
        created_by: args.userId || null,
      },
    });
  }

  const accountCode =
    args.source === "BUSINESS_BANK"
      ? "BUSINESS_BANK"
      : args.source === "THR_CASH_RESERVE"
        ? "THR_CASH_RESERVE"
        : "CASH_STORAGE";

  return recordFinancialEntry(tx, {
    accountCode,
    direction: "OUT",
    category: "CUSTOMER_THR_PAYOUT",
    amount,
    referenceType: "CUSTOMER_THR",
    referenceId: args.payoutId,
    description,
    createdBy: args.userId || null,
    allowNegativeBalance: false,
  });
}

export async function giveCustomerThr(
  tx: Prisma.TransactionClient,
  args: {
    customerId: number;
    amount: number;
    notes?: string | null;
    userId?: number | null;
    fundingSource?: unknown;
  },
) {
  const customerId = Number(args.customerId || 0);
  const amount = roundMoney(args.amount);
  const fundingSource = normalizeFundingSource(args.fundingSource);

  if (!customerId) {
    throw new Error("Customer wajib dipilih");
  }

  if (amount <= 0) {
    throw new Error("Nominal THR yang diberikan harus lebih dari 0");
  }

  const before = await getCustomerThrBalance(tx, customerId);

  if (before.balance_amount <= 0) {
    throw new Error("Customer ini tidak memiliki saldo THR earned");
  }

  if (amount > before.balance_amount) {
    throw new Error(
      `Nominal THR tidak boleh melebihi saldo Rp${before.balance_amount.toLocaleString("id-ID")}`,
    );
  }

  // sale_id sekarang opsional untuk ledger yang bukan berasal dari nota penjualan,
  // misalnya opening THR dan payout THR.
  const latestPostedThr = await tx.customer_thr_transactions.findFirst({
    where: {
      customer_id: customerId,
      status: { in: POSTED_THR_STATUSES },
      amount: { gt: 0 },
    },
    orderBy: {
      created_at: "desc",
    },
    select: {
      sale_id: true,
    },
  });

  const sourceLabel = getFundingSourceLabel(fundingSource);
  const cleanNotes = String(args.notes || "").trim();
  const notes =
    cleanNotes || `THR diberikan kepada ${before.customer.customer_name} dari ${sourceLabel}`;

  const payout = await tx.customer_thr_transactions.create({
    data: {
      customer_id: customerId,
      sale_id: latestPostedThr?.sale_id || null,
      qty: 0,
      amount: -amount,
      status: "REVERSED",
      transaction_type: "THR_PAYOUT",
      source_type: "THR_PAYOUT",
      source_id: null,
      notes,
      earned_at: new Date(),
    },
  });

  const fundingEntry = await recordThrPayoutFunding(tx, {
    source: fundingSource,
    amount,
    payoutId: payout.id,
    customerName: before.customer.customer_name,
    userId: args.userId || null,
    notes: `Berikan THR ${before.customer.customer_name} sebesar Rp${amount.toLocaleString(
      "id-ID",
    )} dari ${sourceLabel}${cleanNotes ? ` · ${cleanNotes}` : ""}`,
  });

  await tx.activity_logs.create({
    data: {
      user_id: args.userId || null,
      action: "GIVE_CUSTOMER_THR",
      description: `Berikan THR ${before.customer.customer_name} sebesar Rp${amount.toLocaleString(
        "id-ID",
      )} dari ${sourceLabel}. Saldo Rp${before.balance_amount.toLocaleString(
        "id-ID",
      )} -> Rp${(before.balance_amount - amount).toLocaleString("id-ID")}`,
      reference_type: "CUSTOMER_THR",
      reference_id: payout.id,
    },
  });

  return {
    payout,
    funding_entry: fundingEntry,
    funding_source: fundingSource,
    funding_source_label: sourceLabel,
    customer: before.customer,
    before_balance: before.balance_amount,
    payout_amount: amount,
    after_balance: Math.max(before.balance_amount - amount, 0),
  };
}
