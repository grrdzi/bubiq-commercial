const DAY_MS = 24 * 60 * 60 * 1000;

export type SupplierPaymentPriorityLevel =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "SETTLED";

export type SupplierPaymentDueState =
  | "OVERDUE"
  | "DUE_TODAY"
  | "DUE_SOON"
  | "UPCOMING"
  | "NO_DUE_DATE"
  | "SETTLED";

type SupplierPaymentInput = {
  payment_amount?: unknown;
  payment_date?: Date | string | null;
};

export type SupplierPaymentPriorityInput = {
  purchase_id: number;
  supplier_id?: number | null;
  created_at?: Date | string | null;
  due_date?: Date | string | null;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  purchase_payments?: SupplierPaymentInput[];
};

export type SupplierPaymentPriority = {
  level: SupplierPaymentPriorityLevel;
  score: number;
  due_state: SupplierPaymentDueState;
  overdue_days: number;
  age_days: number;
  days_until_due: number | null;
  days_since_last_payment: number | null;
  last_payment_at: string | null;
  has_payment_history: boolean;
  unpaid_ratio: number;
  supplier_active_debt: number;
  supplier_active_invoice_count: number;
  supplier_historical_late_count: number;
  reasons: string[];
};

export type SupplierPaymentPrioritySummary = {
  immediate_count: number;
  immediate_amount: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  overdue_count: number;
  due_next_7_days_count: number;
  due_next_7_days_amount: number;
  no_payment_count: number;
  oldest_overdue_days: number;
};

function toFiniteNumber(value: unknown) {
  const numberValue = Number(value || 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toJakartaDayNumber(value: Date | string | null | undefined) {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const parts = jakartaDateFormatter.formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);

  if (!year || !month || !day) return null;

  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function toIsoString(value: Date | string | null | undefined) {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString();
}

function getLatestPaymentDate(payments: SupplierPaymentInput[] = []) {
  let latest: Date | null = null;

  for (const payment of payments) {
    if (!payment.payment_date) continue;

    const paymentDate =
      payment.payment_date instanceof Date
        ? payment.payment_date
        : new Date(payment.payment_date);

    if (Number.isNaN(paymentDate.getTime())) continue;

    if (!latest || paymentDate.getTime() > latest.getTime()) {
      latest = paymentDate;
    }
  }

  return latest;
}

function getPriorityLevel(score: number): SupplierPaymentPriorityLevel {
  if (score >= 70) return "CRITICAL";
  if (score >= 45) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

function pushReason(reasons: string[], condition: boolean, reason: string) {
  if (condition && reasons.length < 4) reasons.push(reason);
}

export function buildSupplierPaymentPriorities(
  purchases: SupplierPaymentPriorityInput[],
  referenceDate = new Date(),
) {
  const todayDay = toJakartaDayNumber(referenceDate) ?? 0;

  const supplierActiveMap = new Map<
    number,
    { amount: number; count: number }
  >();
  const supplierHistoricalLateMap = new Map<number, number>();

  for (const purchase of purchases) {
    const supplierId = Number(purchase.supplier_id || 0);
    if (!supplierId) continue;

    const remaining = Math.max(toFiniteNumber(purchase.remaining_amount), 0);

    if (remaining > 0) {
      const current = supplierActiveMap.get(supplierId) || {
        amount: 0,
        count: 0,
      };

      current.amount += remaining;
      current.count += 1;
      supplierActiveMap.set(supplierId, current);
    }

    const dueDay = toJakartaDayNumber(purchase.due_date);
    const latestPaymentDate = getLatestPaymentDate(
      purchase.purchase_payments || [],
    );
    const settledDay =
      remaining <= 0 ? toJakartaDayNumber(latestPaymentDate) : null;

    if (dueDay !== null && settledDay !== null && settledDay > dueDay) {
      supplierHistoricalLateMap.set(
        supplierId,
        (supplierHistoricalLateMap.get(supplierId) || 0) + 1,
      );
    }
  }

  const byPurchaseId = new Map<number, SupplierPaymentPriority>();

  const summary: SupplierPaymentPrioritySummary = {
    immediate_count: 0,
    immediate_amount: 0,
    critical_count: 0,
    high_count: 0,
    medium_count: 0,
    low_count: 0,
    overdue_count: 0,
    due_next_7_days_count: 0,
    due_next_7_days_amount: 0,
    no_payment_count: 0,
    oldest_overdue_days: 0,
  };

  for (const purchase of purchases) {
    const remaining = Math.max(toFiniteNumber(purchase.remaining_amount), 0);
    const totalAmount = Math.max(toFiniteNumber(purchase.total_amount), 0);
    const paidAmount = Math.max(toFiniteNumber(purchase.paid_amount), 0);
    const supplierId = Number(purchase.supplier_id || 0);

    const createdDay = toJakartaDayNumber(purchase.created_at) ?? todayDay;
    const dueDay = toJakartaDayNumber(purchase.due_date);
    const ageDays = Math.max(todayDay - createdDay, 0);
    const daysUntilDue = dueDay === null ? null : dueDay - todayDay;
    const overdueDays =
      daysUntilDue !== null && daysUntilDue < 0
        ? Math.abs(daysUntilDue)
        : 0;

    const latestPaymentDate = getLatestPaymentDate(
      purchase.purchase_payments || [],
    );
    const latestPaymentDay = toJakartaDayNumber(latestPaymentDate);
    const daysSinceLastPayment =
      latestPaymentDay === null
        ? null
        : Math.max(todayDay - latestPaymentDay, 0);

    const hasPaymentHistory =
      (purchase.purchase_payments || []).some(
        (payment) => toFiniteNumber(payment.payment_amount) > 0,
      ) || paidAmount > 0;

    const unpaidRatio =
      totalAmount > 0
        ? Math.min(Math.max(remaining / totalAmount, 0), 1)
        : remaining > 0
          ? 1
          : 0;

    const supplierActive = supplierActiveMap.get(supplierId) || {
      amount: remaining,
      count: remaining > 0 ? 1 : 0,
    };
    const supplierHistoricalLateCount =
      supplierHistoricalLateMap.get(supplierId) || 0;

    if (remaining <= 0) {
      byPurchaseId.set(purchase.purchase_id, {
        level: "SETTLED",
        score: 0,
        due_state: "SETTLED",
        overdue_days: 0,
        age_days: ageDays,
        days_until_due: daysUntilDue,
        days_since_last_payment: daysSinceLastPayment,
        last_payment_at: toIsoString(latestPaymentDate),
        has_payment_history: hasPaymentHistory,
        unpaid_ratio: 0,
        supplier_active_debt: supplierActive.amount,
        supplier_active_invoice_count: supplierActive.count,
        supplier_historical_late_count: supplierHistoricalLateCount,
        reasons: [],
      });
      continue;
    }

    let score = 0;
    const reasons: string[] = [];

    if (overdueDays >= 60) score += 55;
    else if (overdueDays >= 30) score += 45;
    else if (overdueDays >= 14) score += 35;
    else if (overdueDays >= 7) score += 25;
    else if (overdueDays > 0) score += 15;

    pushReason(reasons, overdueDays > 0, `Terlambat ${overdueDays} hari`);

    if (daysUntilDue === 0) {
      score += 15;
      pushReason(reasons, true, "Jatuh tempo hari ini");
    } else if (
      daysUntilDue !== null &&
      daysUntilDue > 0 &&
      daysUntilDue <= 3
    ) {
      score += 10;
      pushReason(reasons, true, `Jatuh tempo ${daysUntilDue} hari lagi`);
    } else if (
      daysUntilDue !== null &&
      daysUntilDue > 3 &&
      daysUntilDue <= 7
    ) {
      score += 5;
      pushReason(reasons, true, `Jatuh tempo ${daysUntilDue} hari lagi`);
    }

    if (dueDay === null) {
      if (ageDays >= 60) score += 22;
      else if (ageDays >= 30) score += 14;
      else if (ageDays >= 14) score += 7;

      pushReason(
        reasons,
        ageDays >= 14,
        `Belum ada jatuh tempo, umur hutang ${ageDays} hari`,
      );
    }

    if (remaining >= 20_000_000) score += 20;
    else if (remaining >= 10_000_000) score += 15;
    else if (remaining >= 5_000_000) score += 10;
    else if (remaining >= 2_000_000) score += 5;

    pushReason(
      reasons,
      remaining >= 5_000_000,
      `Sisa hutang besar Rp${Math.round(remaining).toLocaleString("id-ID")}`,
    );

    if (unpaidRatio >= 0.9) score += 10;
    else if (unpaidRatio >= 0.5) score += 5;

    if (!hasPaymentHistory && ageDays >= 14) {
      score += 8;
      pushReason(reasons, true, "Belum pernah dibayar");
    }

    if (daysSinceLastPayment !== null) {
      if (daysSinceLastPayment >= 30) score += 8;
      else if (daysSinceLastPayment >= 14) score += 4;

      pushReason(
        reasons,
        daysSinceLastPayment >= 14,
        `Pembayaran terakhir ${daysSinceLastPayment} hari lalu`,
      );
    }

    if (supplierActive.amount >= 30_000_000) score += 10;
    else if (supplierActive.amount >= 15_000_000) score += 6;

    if (supplierActive.count >= 3) {
      score += 5;
      pushReason(
        reasons,
        true,
        `${supplierActive.count} nota aktif pada supplier ini`,
      );
    }

    if (supplierHistoricalLateCount >= 3) score += 8;
    else if (supplierHistoricalLateCount >= 1) score += 3;

    const level = getPriorityLevel(score);
    const dueState: SupplierPaymentDueState =
      overdueDays > 0
        ? "OVERDUE"
        : daysUntilDue === 0
          ? "DUE_TODAY"
          : daysUntilDue !== null && daysUntilDue <= 7
            ? "DUE_SOON"
            : dueDay === null
              ? "NO_DUE_DATE"
              : "UPCOMING";

    const priority: SupplierPaymentPriority = {
      level,
      score,
      due_state: dueState,
      overdue_days: overdueDays,
      age_days: ageDays,
      days_until_due: daysUntilDue,
      days_since_last_payment: daysSinceLastPayment,
      last_payment_at: toIsoString(latestPaymentDate),
      has_payment_history: hasPaymentHistory,
      unpaid_ratio: unpaidRatio,
      supplier_active_debt: supplierActive.amount,
      supplier_active_invoice_count: supplierActive.count,
      supplier_historical_late_count: supplierHistoricalLateCount,
      reasons,
    };

    byPurchaseId.set(purchase.purchase_id, priority);

    if (level === "CRITICAL") summary.critical_count += 1;
    else if (level === "HIGH") summary.high_count += 1;
    else if (level === "MEDIUM") summary.medium_count += 1;
    else summary.low_count += 1;

    if (level === "CRITICAL" || level === "HIGH") {
      summary.immediate_count += 1;
      summary.immediate_amount += remaining;
    }

    if (overdueDays > 0) {
      summary.overdue_count += 1;
      summary.oldest_overdue_days = Math.max(
        summary.oldest_overdue_days,
        overdueDays,
      );
    }

    if (daysUntilDue !== null && daysUntilDue <= 7) {
      summary.due_next_7_days_count += 1;
      summary.due_next_7_days_amount += remaining;
    }

    if (!hasPaymentHistory) summary.no_payment_count += 1;
  }

  return { byPurchaseId, summary };
}
