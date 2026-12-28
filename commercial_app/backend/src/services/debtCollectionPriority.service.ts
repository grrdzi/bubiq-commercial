const DAY_MS = 24 * 60 * 60 * 1000;

export type DebtCollectionPriorityLevel =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "SETTLED";

export type DebtCollectionDueState =
  | "OVERDUE"
  | "DUE_TODAY"
  | "DUE_SOON"
  | "UPCOMING"
  | "NO_DUE_DATE"
  | "SETTLED";

type DebtPaymentInput = {
  payment_amount?: unknown;
  payment_date?: Date | string | null;
};

export type DebtPriorityInput = {
  sale_id: number;
  customer_id?: number | null;
  created_at?: Date | string | null;
  due_date?: Date | string | null;
  settled_at?: Date | string | null;
  final_revenue: number;
  total_paid: number;
  remaining_debt: number;
  customer_payments?: DebtPaymentInput[];
};

export type DebtCollectionPriority = {
  level: DebtCollectionPriorityLevel;
  score: number;
  due_state: DebtCollectionDueState;
  overdue_days: number;
  age_days: number;
  days_until_due: number | null;
  days_since_last_payment: number | null;
  last_payment_at: string | null;
  has_payment_history: boolean;
  unpaid_ratio: number;
  customer_active_debt: number;
  customer_active_invoice_count: number;
  customer_historical_late_count: number;
  reasons: string[];
};

export type DebtCollectionPrioritySummary = {
  immediate_count: number;
  immediate_amount: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  overdue_count: number;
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

function getLatestPaymentDate(payments: DebtPaymentInput[] = []) {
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

function getPriorityLevel(score: number): DebtCollectionPriorityLevel {
  if (score >= 70) return "CRITICAL";
  if (score >= 45) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

function pushReason(reasons: string[], condition: boolean, reason: string) {
  if (condition && reasons.length < 4) {
    reasons.push(reason);
  }
}

export function buildDebtCollectionPriorities(
  debts: DebtPriorityInput[],
  referenceDate = new Date(),
) {
  const todayDay = toJakartaDayNumber(referenceDate) ?? 0;

  const customerActiveMap = new Map<
    number,
    { amount: number; count: number }
  >();
  const customerHistoricalLateMap = new Map<number, number>();

  for (const debt of debts) {
    const customerId = Number(debt.customer_id || 0);
    if (!customerId) continue;

    const remainingDebt = Math.max(toFiniteNumber(debt.remaining_debt), 0);

    if (remainingDebt > 0) {
      const current = customerActiveMap.get(customerId) || {
        amount: 0,
        count: 0,
      };

      current.amount += remainingDebt;
      current.count += 1;
      customerActiveMap.set(customerId, current);
    }

    const dueDay = toJakartaDayNumber(debt.due_date);
    const settledDay = toJakartaDayNumber(debt.settled_at);

    if (dueDay !== null && settledDay !== null && settledDay > dueDay) {
      customerHistoricalLateMap.set(
        customerId,
        (customerHistoricalLateMap.get(customerId) || 0) + 1,
      );
    }
  }

  const bySaleId = new Map<number, DebtCollectionPriority>();

  for (const debt of debts) {
    const remainingDebt = Math.max(toFiniteNumber(debt.remaining_debt), 0);
    const finalRevenue = Math.max(toFiniteNumber(debt.final_revenue), 0);
    const totalPaid = Math.max(toFiniteNumber(debt.total_paid), 0);
    const customerId = Number(debt.customer_id || 0);

    const createdDay = toJakartaDayNumber(debt.created_at) ?? todayDay;
    const dueDay = toJakartaDayNumber(debt.due_date);
    const ageDays = Math.max(todayDay - createdDay, 0);
    const daysUntilDue = dueDay === null ? null : dueDay - todayDay;
    const overdueDays = daysUntilDue !== null && daysUntilDue < 0
      ? Math.abs(daysUntilDue)
      : 0;

    const latestPaymentDate = getLatestPaymentDate(
      debt.customer_payments || [],
    );
    const latestPaymentDay = toJakartaDayNumber(latestPaymentDate);
    const daysSinceLastPayment = latestPaymentDay === null
      ? null
      : Math.max(todayDay - latestPaymentDay, 0);

    const hasPaymentHistory =
      (debt.customer_payments || []).some(
        (payment) => toFiniteNumber(payment.payment_amount) > 0,
      ) || totalPaid > 0;

    const unpaidRatio = finalRevenue > 0
      ? Math.min(Math.max(remainingDebt / finalRevenue, 0), 1)
      : remainingDebt > 0
      ? 1
      : 0;

    const customerActive = customerActiveMap.get(customerId) || {
      amount: remainingDebt,
      count: remainingDebt > 0 ? 1 : 0,
    };
    const historicalLateCount =
      customerHistoricalLateMap.get(customerId) || 0;

    if (remainingDebt <= 0) {
      bySaleId.set(debt.sale_id, {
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
        customer_active_debt: customerActive.amount,
        customer_active_invoice_count: customerActive.count,
        customer_historical_late_count: historicalLateCount,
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

    pushReason(
      reasons,
      overdueDays > 0,
      `Terlambat ${overdueDays} hari`,
    );

    if (daysUntilDue === 0) {
      score += 12;
      pushReason(reasons, true, "Jatuh tempo hari ini");
    } else if (daysUntilDue !== null && daysUntilDue > 0 && daysUntilDue <= 3) {
      score += 8;
      pushReason(reasons, true, `Jatuh tempo ${daysUntilDue} hari lagi`);
    } else if (daysUntilDue !== null && daysUntilDue > 3 && daysUntilDue <= 7) {
      score += 4;
    }

    if (dueDay === null) {
      if (ageDays >= 60) score += 30;
      else if (ageDays >= 30) score += 20;
      else if (ageDays >= 14) score += 10;

      pushReason(
        reasons,
        ageDays >= 14,
        `Belum ada jatuh tempo, umur piutang ${ageDays} hari`,
      );
    }

    if (remainingDebt >= 10_000_000) score += 20;
    else if (remainingDebt >= 5_000_000) score += 15;
    else if (remainingDebt >= 2_000_000) score += 10;
    else if (remainingDebt >= 1_000_000) score += 5;

    pushReason(
      reasons,
      remainingDebt >= 2_000_000,
      `Sisa tagihan Rp${Math.round(remainingDebt).toLocaleString("id-ID")}`,
    );

    if (!hasPaymentHistory && ageDays >= 7) {
      score += 15;
      pushReason(reasons, true, "Belum pernah ada pembayaran");
    } else if (daysSinceLastPayment !== null) {
      if (daysSinceLastPayment >= 30) score += 15;
      else if (daysSinceLastPayment >= 14) score += 10;
      else if (daysSinceLastPayment >= 7) score += 5;

      pushReason(
        reasons,
        daysSinceLastPayment >= 14,
        `Tidak ada pembayaran ${daysSinceLastPayment} hari`,
      );
    }

    if (unpaidRatio >= 0.9) score += 10;
    else if (unpaidRatio >= 0.5) score += 5;

    if (customerActive.amount >= 20_000_000) score += 10;
    else if (customerActive.amount >= 10_000_000) score += 6;

    if (customerActive.count >= 3) score += 8;
    else if (customerActive.count >= 2) score += 4;

    pushReason(
      reasons,
      customerActive.count >= 2,
      `${customerActive.count} invoice aktif customer ini`,
    );

    score += Math.min(historicalLateCount * 2, 10);

    pushReason(
      reasons,
      historicalLateCount >= 2,
      `${historicalLateCount} riwayat pelunasan terlambat`,
    );

    const dueState: DebtCollectionDueState = overdueDays > 0
      ? "OVERDUE"
      : daysUntilDue === 0
      ? "DUE_TODAY"
      : daysUntilDue !== null && daysUntilDue <= 7
      ? "DUE_SOON"
      : dueDay === null
      ? "NO_DUE_DATE"
      : "UPCOMING";

    const normalizedScore = Math.min(Math.max(Math.round(score), 0), 100);

    bySaleId.set(debt.sale_id, {
      level: getPriorityLevel(normalizedScore),
      score: normalizedScore,
      due_state: dueState,
      overdue_days: overdueDays,
      age_days: ageDays,
      days_until_due: daysUntilDue,
      days_since_last_payment: daysSinceLastPayment,
      last_payment_at: toIsoString(latestPaymentDate),
      has_payment_history: hasPaymentHistory,
      unpaid_ratio: Number(unpaidRatio.toFixed(4)),
      customer_active_debt: customerActive.amount,
      customer_active_invoice_count: customerActive.count,
      customer_historical_late_count: historicalLateCount,
      reasons,
    });
  }

  const summary: DebtCollectionPrioritySummary = {
    immediate_count: 0,
    immediate_amount: 0,
    critical_count: 0,
    high_count: 0,
    medium_count: 0,
    low_count: 0,
    overdue_count: 0,
    no_payment_count: 0,
    oldest_overdue_days: 0,
  };

  for (const debt of debts) {
    if (toFiniteNumber(debt.remaining_debt) <= 0) continue;

    const priority = bySaleId.get(debt.sale_id);
    if (!priority) continue;

    if (priority.level === "CRITICAL") summary.critical_count += 1;
    if (priority.level === "HIGH") summary.high_count += 1;
    if (priority.level === "MEDIUM") summary.medium_count += 1;
    if (priority.level === "LOW") summary.low_count += 1;

    if (priority.level === "CRITICAL" || priority.level === "HIGH") {
      summary.immediate_count += 1;
      summary.immediate_amount += Math.max(
        toFiniteNumber(debt.remaining_debt),
        0,
      );
    }

    if (priority.overdue_days > 0) summary.overdue_count += 1;
    if (!priority.has_payment_history) summary.no_payment_count += 1;

    summary.oldest_overdue_days = Math.max(
      summary.oldest_overdue_days,
      priority.overdue_days,
    );
  }

  return {
    bySaleId,
    summary,
  };
}
