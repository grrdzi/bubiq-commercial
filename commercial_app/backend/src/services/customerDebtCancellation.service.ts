import { Prisma } from "@prisma/client";
import {
  isBusinessBankMethod,
  normalizeCashSource,
  recordFinancialEntry,
} from "./financialLedger.service";
import { getActiveCashSession } from "./saleTime.service";

export type CancelDebtRefundRow = {
  method: string;
  amount: number;
  cashSource: "CASH_DRAWER" | "CASH_STORAGE";
};

function normalizeCancelDebtRefundMethod(value: unknown) {
  const method = String(value || "").trim().toUpperCase();

  if (method === "BANK") return "TRANSFER";

  return method;
}

function normalizePositiveAmount(value: unknown, fieldName: string) {
  const amount = Number(value || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`${fieldName} harus lebih besar dari 0`);
  }

  return amount;
}

function getPositiveSalePayments(
  payments: Array<{
    payment_amount?: unknown;
    payment_method?: string | null;
  }>,
) {
  return (payments || [])
    .map((payment) => ({
      amount: Number(payment.payment_amount || 0),
      method: normalizeCancelDebtRefundMethod(payment.payment_method),
    }))
    .filter((payment) => payment.amount > 0);
}

export function getHeldCashPaymentAmount(
  payments: Array<{
    payment_amount?: unknown;
    payment_method?: string | null;
  }>,
) {
  return getPositiveSalePayments(payments)
    .filter((payment) => payment.method === "CASH")
    .reduce((sum, payment) => sum + payment.amount, 0);
}

export function getTotalPositivePaymentAmount(
  payments: Array<{
    payment_amount?: unknown;
    payment_method?: string | null;
  }>,
) {
  return getPositiveSalePayments(payments).reduce(
    (sum, payment) => sum + payment.amount,
    0,
  );
}

export function normalizeCancelDebtRefundRows(args: {
  refunds: unknown;
  refundMethod: unknown;
  totalPaid: number;
  fallbackCashSource: unknown;
}) {
  const rawRows = Array.isArray(args.refunds)
    ? args.refunds
    : args.totalPaid > 0 && args.refundMethod
    ? [
        {
          method: args.refundMethod,
          amount: args.totalPaid,
          cash_source: args.fallbackCashSource,
        },
      ]
    : [];

  const rows = rawRows
    .map((row: any): CancelDebtRefundRow => {
      const method = normalizeCancelDebtRefundMethod(
        row?.method ?? row?.refund_method,
      );

      if (method !== "CASH" && !isBusinessBankMethod(method)) {
        throw new Error(
          "Metode refund cancel debt harus CASH, TRANSFER, QRIS, atau DEBIT",
        );
      }

      return {
        method,
        amount: normalizePositiveAmount(row?.amount, "Nominal refund"),
        cashSource: normalizeCashSource(
          row?.cash_source ?? row?.cashSource ?? args.fallbackCashSource,
          "CASH_STORAGE",
        ),
      };
    })
    .filter((row) => row.amount > 0);

  const totalRefund = rows.reduce(
    (sum, row) => sum + Number(row.amount || 0),
    0,
  );

  if (Math.round(totalRefund) !== Math.round(args.totalPaid || 0)) {
    throw new Error(
      `Total refund harus sama dengan total uang yang sudah dibayar (${args.totalPaid})`,
    );
  }

  return rows;
}

export async function recordCancelDebtCashDrawerEntry(
  tx: Prisma.TransactionClient,
  args: {
    direction: "IN" | "OUT";
    category: string;
    amount: number;
    description: string;
    saleId: number;
    userId?: number | null;
  },
) {
  const activeCashSession = await getActiveCashSession(tx);

  if (!activeCashSession) {
    throw new Error("Cash session hari ini belum dibuka");
  }

  return tx.cash_entries.create({
    data: {
      cash_session_id: activeCashSession.id,
      entry_type: args.direction,
      category: args.category,
      amount: args.amount,
      affect_profit: false,
      affect_cash: true,
      payment_method: "CASH",
      description: args.description,
      reference_type: "CANCEL_DEBT",
      reference_id: args.saleId,
      created_by: args.userId || null,
    },
  });
}

export async function recordCancelDebtHeldCashRelease(
  tx: Prisma.TransactionClient,
  args: {
    cashSource: "CASH_DRAWER" | "CASH_STORAGE";
    amount: number;
    description: string;
    saleId: number;
    userId?: number | null;
  },
) {
  if (args.amount <= 0) return;

  if (args.cashSource === "CASH_DRAWER") {
    await recordCancelDebtCashDrawerEntry(tx, {
      direction: "IN",
      category: "HELD_CASH_RELEASE",
      amount: args.amount,
      description: args.description,
      saleId: args.saleId,
      userId: args.userId || null,
    });
    return;
  }

  await recordFinancialEntry(tx, {
    accountCode: "CASH_STORAGE",
    direction: "IN",
    category: "HELD_CASH_RELEASE",
    amount: args.amount,
    referenceType: "CANCEL_DEBT",
    referenceId: args.saleId,
    description: args.description,
    createdBy: args.userId || null,
  });
}
