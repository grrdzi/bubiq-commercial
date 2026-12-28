const HELD_CASH_DEBT_TRANSACTION_TYPES = new Set([
  "DP",
  "DEBT",
  "OPENING_CUSTOMER_DEBT",
]);

export function isHeldCashDebtTransactionType(value: unknown) {
  return HELD_CASH_DEBT_TRANSACTION_TYPES.has(
    String(value || "").trim().toUpperCase(),
  );
}

export function normalizeCustomerDebtPaymentMethod(value: unknown) {
  const rawMethod = String(value || "").trim().toUpperCase();
  const normalizedMethod = rawMethod === "BANK" ? "TRANSFER" : rawMethod;

  if (!["CASH", "TRANSFER", "QRIS", "DEBIT"].includes(normalizedMethod)) {
    throw new Error(
      "Metode pembayaran wajib dipilih: CASH, TRANSFER, QRIS, atau DEBIT",
    );
  }

  return normalizedMethod;
}
