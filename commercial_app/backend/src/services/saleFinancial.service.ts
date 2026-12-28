type BatchLike = {
  total_cost?: unknown;
};

type ReturnItemLike = {
  total?: unknown;
  return_item_batches?: BatchLike[];
};

type SaleItemLike = {
  total_price?: unknown;
  sale_item_batches?: BatchLike[];
  return_items?: ReturnItemLike[];
};

type ExchangeReturnItemLike = {
  total?: unknown;
  exchange_return_item_batches?: BatchLike[];
  sale_items?: {
    qty?: unknown;
    sale_item_batches?: BatchLike[];
  } | null;
  qty?: unknown;
};

type ExchangeNewItemLike = {
  total?: unknown;
  exchange_new_item_batches?: BatchLike[];
};

type ExchangeLike = {
  settlement_type?: string | null;
  difference_amount?: unknown;
  suggested_difference?: unknown;
  manual_difference?: unknown;
  pricing_mode?: string | null;
  exchange_settlement_mode?: string | null;
  exchange_return_items?: ExchangeReturnItemLike[];
  exchange_new_items?: ExchangeNewItemLike[];
};

type PaymentLike = {
  payment_amount?: unknown;
};

export type SaleFinancialInput = {
  grand_total?: unknown;
  subtotal?: unknown;
  discount?: unknown;
  payment_status?: string | null;
  remaining_amount?: unknown;
  created_at?: Date | string | null;
  settled_at?: Date | string | null;
  cancelled_at?: unknown;
  manual_hpp_amount?: unknown;
  manual_hpp_note?: string | null;
  is_legacy_debt?: boolean | null;
  thr_expense_total?: unknown;
  pass_through_total?: unknown;

  sale_items?: SaleItemLike[];
  returns?: {
    total_return?: unknown;
  }[];

  exchange_transactions?: ExchangeLike[];
  customer_payments?: PaymentLike[];
};

export type SaleFinancialSummary = {
  originalRevenue: number;
  returnRevenue: number;
  exchangeAdjustment: number;
  finalRevenue: number;

  passThroughTotal: number;
  finalBillableTotal: number;

  originalHpp: number;
  returnHpp: number;
  exchangeHppAdjustment: number;
  finalHpp: number;

  manualHpp: number;
  usesManualHpp: boolean;
  hppIsUnknown: boolean;

  grossProfit: number;

  // THR tidak mengubah omzet atau HPP. Nilainya mengurangi profit
  // ketika reward benar-benar berstatus EARNED.
  thrExpense: number;
  profitAfterThr: number;

  totalPaid: number;
  remainingDebt: number;

  isPaid: boolean;
};

export const INVALID_SALE_STATUSES = [
  "VOID",
  "CANCELLED",
  "RETURNED",
] as const;

function toNumber(value: unknown) {
  const numberValue = Number(value || 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function toValidDate(value: unknown): Date | null {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(String(value));

  return Number.isNaN(date.getTime()) ? null : date;
}

function sumBatchCost(batches?: BatchLike[]) {
  return (batches || []).reduce(
    (sum, batch) => sum + toNumber(batch.total_cost),
    0,
  );
}

export function normalizeSaleStatus(value?: string | null) {
  return String(value || "").trim().toUpperCase();
}

export function isInvalidSaleStatus(value?: string | null) {
  return INVALID_SALE_STATUSES.includes(
    normalizeSaleStatus(value) as (typeof INVALID_SALE_STATUSES)[number],
  );
}

function getExchangeRevenueAdjustment(exchange: ExchangeLike) {
  const manualDifference =
    exchange.manual_difference === null ||
    exchange.manual_difference === undefined
      ? null
      : toNumber(exchange.manual_difference);

  const fallbackDifference = toNumber(exchange.difference_amount);

  const rawDifference =
    manualDifference !== null
      ? manualDifference
      : fallbackDifference;

  if (exchange.settlement_type === "ADDITIONAL_PAYMENT") {
    return Math.abs(rawDifference);
  }

  if (
    exchange.settlement_type === "REFUND" ||
    exchange.settlement_type === "DEBT_REDUCTION"
  ) {
    return -Math.abs(rawDifference);
  }

  return rawDifference;
}

function getExchangeReturnCost(item: ExchangeReturnItemLike) {
  const storedBatchCost = sumBatchCost(
    item.exchange_return_item_batches,
  );

  if (storedBatchCost > 0) {
    return storedBatchCost;
  }

  const saleItem = item.sale_items;

  if (!saleItem) {
    return 0;
  }

  const saleQty = toNumber(saleItem.qty);
  const exchangedQty = toNumber(item.qty);

  const ratio = saleQty > 0 ? exchangedQty / saleQty : 0;

  return sumBatchCost(saleItem.sale_item_batches) * ratio;
}

export function calculateSaleFinancialSummary(
  sale: SaleFinancialInput,
): SaleFinancialSummary {
  const paymentStatus = normalizeSaleStatus(sale.payment_status);
  const isCancelledLike =
    paymentStatus === "VOID" ||
    paymentStatus === "CANCELLED" ||
    Boolean(sale.cancelled_at);

  const originalRevenue = toNumber(sale.grand_total);

  const itemHpp = (sale.sale_items || []).reduce(
    (sum, item) => sum + sumBatchCost(item.sale_item_batches),
    0,
  );

  const hasSaleItems = (sale.sale_items || []).length > 0;
  const manualHpp = Math.max(toNumber(sale.manual_hpp_amount), 0);
  const usesManualHpp = !hasSaleItems && manualHpp > 0;
  const hppIsUnknown =
    !hasSaleItems && manualHpp <= 0 && originalRevenue > 0;

  const originalHpp = usesManualHpp ? manualHpp : itemHpp;

  const totalPaid = (sale.customer_payments || []).reduce(
    (sum, payment) => sum + toNumber(payment.payment_amount),
    0,
  );

  if (isCancelledLike) {
    return {
      originalRevenue,
      returnRevenue: 0,
      exchangeAdjustment: -originalRevenue,
      finalRevenue: 0,

      passThroughTotal: 0,
      finalBillableTotal: 0,

      originalHpp,
      returnHpp: 0,
      exchangeHppAdjustment: -originalHpp,
      finalHpp: 0,

      manualHpp,
      usesManualHpp,
      hppIsUnknown: false,

      grossProfit: 0,
      thrExpense: 0,
      profitAfterThr: 0,

      totalPaid,
      remainingDebt: 0,

      isPaid: true,
    };
  }

  const returnRevenue = (sale.returns || []).reduce(
    (sum, ret) => sum + toNumber(ret.total_return),
    0,
  );

  const exchangeAdjustment = (sale.exchange_transactions || []).reduce(
    (sum, exchange) => sum + getExchangeRevenueAdjustment(exchange),
    0,
  );

  const finalRevenue =
    originalRevenue - returnRevenue + exchangeAdjustment;
  const passThroughTotal = Math.max(
    toNumber(sale.pass_through_total),
    0,
  );
  const finalBillableTotal = finalRevenue + passThroughTotal;

  const returnHpp = usesManualHpp
    ? 0
    : (sale.sale_items || []).reduce(
        (sum, item) =>
          sum +
          (item.return_items || []).reduce(
            (returnSum, ret) =>
              returnSum + sumBatchCost(ret.return_item_batches),
            0,
          ),
        0,
      );

  const exchangeHppAdjustment = usesManualHpp
    ? 0
    : (sale.exchange_transactions || []).reduce(
        (sum, exchange) => {
          const exchangeReturnCost = (
            exchange.exchange_return_items || []
          ).reduce(
            (itemSum, item) =>
              itemSum + getExchangeReturnCost(item),
            0,
          );

          const exchangeNewCost = (
            exchange.exchange_new_items || []
          ).reduce(
            (itemSum, item) =>
              itemSum +
              sumBatchCost(item.exchange_new_item_batches),
            0,
          );

          return sum - exchangeReturnCost + exchangeNewCost;
        },
        0,
      );

  const finalHpp =
    originalHpp - returnHpp + exchangeHppAdjustment;

  const grossProfit = hppIsUnknown
    ? 0
    : finalRevenue - finalHpp;

  const thrExpense = Math.max(toNumber(sale.thr_expense_total), 0);
  const profitAfterThr = hppIsUnknown
    ? 0
    : grossProfit - thrExpense;

  const remainingDebt = Math.max(finalBillableTotal - totalPaid, 0);

  return {
    originalRevenue,
    returnRevenue,
    exchangeAdjustment,
    finalRevenue,

    passThroughTotal,
    finalBillableTotal,

    originalHpp,
    returnHpp,
    exchangeHppAdjustment,
    finalHpp,

    manualHpp,
    usesManualHpp,
    hppIsUnknown,

    grossProfit,
    thrExpense,
    profitAfterThr,

    totalPaid,
    remainingDebt,

    isPaid: remainingDebt <= 0,
  };
}

export function isSaleFinanciallyRealized(
  sale: SaleFinancialInput,
  summary = calculateSaleFinancialSummary(sale),
) {
  return (
    !isInvalidSaleStatus(sale.payment_status) &&
    !sale.cancelled_at &&
    summary.remainingDebt <= 0
  );
}

export function getSaleRecognitionDate(
  sale: SaleFinancialInput,
  summary = calculateSaleFinancialSummary(sale),
): Date | null {
  if (isSaleFinanciallyRealized(sale, summary)) {
    const settledDate = toValidDate(sale.settled_at);

    if (settledDate) {
      return settledDate;
    }
  }

  return toValidDate(sale.created_at);
}

export function isDateWithinRange(
  date: Date | string | null | undefined,
  startDate: Date,
  endDate: Date,
) {
  const parsedDate = toValidDate(date);

  if (!parsedDate) return false;

  const timestamp = parsedDate.getTime();

  return (
    timestamp >= startDate.getTime() &&
    timestamp <= endDate.getTime()
  );
}

export function isSaleCreatedWithinRange(
  sale: SaleFinancialInput,
  startDate: Date,
  endDate: Date,
) {
  return isDateWithinRange(sale.created_at, startDate, endDate);
}

export function isSaleRecognizedWithinRange(
  sale: SaleFinancialInput,
  startDate: Date,
  endDate: Date,
  summary = calculateSaleFinancialSummary(sale),
) {
  const recognitionDate = getSaleRecognitionDate(sale, summary);

  return (
    isSaleFinanciallyRealized(sale, summary) &&
    isDateWithinRange(recognitionDate, startDate, endDate)
  );
}
