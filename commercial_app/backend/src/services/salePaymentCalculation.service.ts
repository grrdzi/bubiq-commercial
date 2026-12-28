export type PaymentBreakdownItem = {
  payment_method: string;
  amount: number;
};

export function getMoneyReceivedBreakdown(args: {
  paymentMode: string;
  paymentMethod?: string | null;
  paymentBreakdown: PaymentBreakdownItem[];
  finalPaid: number;
}) {
  if (args.paymentMode === "SPLIT" || args.paymentMode === "DP") {
    return args.paymentBreakdown;
  }

  if (args.paymentMode === "DEBT") {
    return [];
  }

  const method = String(args.paymentMethod || "").trim();

  if (!method || Number(args.finalPaid || 0) <= 0) {
    return [];
  }

  return [
    {
      payment_method: method,
      amount: Number(args.finalPaid || 0),
    },
  ];
}

export function limitPaymentBreakdownToAmount(
  payments: PaymentBreakdownItem[],
  targetAmount: number,
) {
  let remaining = Math.max(Number(targetAmount || 0), 0);
  const result: PaymentBreakdownItem[] = [];

  for (const payment of payments || []) {
    if (remaining <= 0) break;

    const paymentAmount = Number(payment.amount || 0);

    if (!payment.payment_method || paymentAmount <= 0) continue;

    const allocatedAmount = Math.min(paymentAmount, remaining);

    if (allocatedAmount <= 0) continue;

    result.push({
      payment_method: payment.payment_method,
      amount: allocatedAmount,
    });

    remaining -= allocatedAmount;
  }

  return result;
}

export function getSystemCustomerPaymentBreakdown(args: {
  paymentMode: string;
  paymentMethod?: string | null;
  paymentBreakdown: PaymentBreakdownItem[];
  systemPaidAmount: number;
}) {
  const systemPaidAmount = Math.max(Number(args.systemPaidAmount || 0), 0);

  if (systemPaidAmount <= 0 || args.paymentMode === "DEBT") {
    return [];
  }

  if (args.paymentMode === "SPLIT" || args.paymentMode === "DP") {
    return limitPaymentBreakdownToAmount(
      args.paymentBreakdown,
      systemPaidAmount,
    );
  }

  const method = String(args.paymentMethod || "").trim();

  if (!method) return [];

  return [
    {
      payment_method: method,
      amount: systemPaidAmount,
    },
  ];
}

export function sumPaymentMethod(
  payments: PaymentBreakdownItem[],
  method: string,
) {
  const normalizedMethod = method.toUpperCase();

  return payments
    .filter(
      (payment) =>
        String(payment.payment_method || "").toUpperCase() ===
        normalizedMethod,
    )
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
}
