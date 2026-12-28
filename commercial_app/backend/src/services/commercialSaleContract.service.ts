/**
 * Bubiq Commercial M2B2-1: deterministic, database-free financial contract.
 * Staged for integration in M2B2-2+. NOT wired to createSale yet.
 *
 * Monetary amounts are IDR values with at most two fractional digits,
 * consistently represented internally as integer hundredths to match
 * existing DECIMAL(12,2) columns. A future IDR integer-only policy must
 * be separately approved before changing arithmetic.
 */
export type CommercialLineKind = "PRODUCT" | "STORE_SERVICE" | "PASS_THROUGH";
export type CommercialPaymentMode = "NORMAL" | "SPLIT" | "DP" | "DEBT";
export type CommercialPaymentMethod = "CASH" | "TRANSFER" | "QRIS" | "DEBIT";

export type CommercialQuoteLine = {
  id: string;
  kind: CommercialLineKind;
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  /** Required for PASS_THROUGH only. Other liability ledger fields arrive in M2B3. */
  beneficiaryName?: string;
};

export type CommercialQuoteInput = {
  lines: CommercialQuoteLine[];
  invoiceDiscount?: number;
};

export type CanonicalCommercialLine = {
  id: string;
  kind: CommercialLineKind;
  description: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
  beneficiaryName: string | null;
};

export type CanonicalCommercialQuote = {
  lines: CanonicalCommercialLine[];
  storeSubtotal: number;
  invoiceDiscount: number;
  storeRevenue: number;
  passThroughTotal: number;
  billableTotal: number;
};

export type CommercialPayment = {
  payment_method: CommercialPaymentMethod;
  amount: number;
};

export type CommercialSettlementInput = {
  quote: CanonicalCommercialQuote;
  paymentMode: CommercialPaymentMode;
  paymentMethod?: CommercialPaymentMethod | null;
  payments?: CommercialPayment[];
  paidAmount?: number;
  customerId?: number | null;
};

export type CanonicalCommercialSettlement = {
  billableTotal: number;
  moneyReceived: number;
  amountApplied: number;
  changeAmount: number;
  remainingAmount: number;
  paymentStatus: "PAID" | "PARTIAL" | "DEBT";
  allocatedPayments: CommercialPayment[];
};

export class CommercialSaleContractError extends Error {
  readonly code = "COMMERCIAL_SALE_CONTRACT_INVALID";
  constructor(message: string) {
    super(message);
    this.name = "CommercialSaleContractError";
  }
}

function fail(message: string): never {
  throw new CommercialSaleContractError(message);
}

function numberInRange(value: unknown, label: string, allowZero: boolean): number {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      Math.abs(value) > 1e12 ||
      value < 0 || (!allowZero && value === 0)) {
    fail(`${label} harus angka valid ${allowZero ? ">= 0" : "> 0"}.`);
  }
  return value;
}

/** Precise as possible with JavaScript numbers: reject arbitrary sub-cent input. */
export function moneyToCents(value: number, label = "Nominal"): number {
  const number = numberInRange(value, label, true);
  if (number > 9999999999.99) fail(`${label} melebihi batas DECIMAL(12,2).`);
  const cents = Math.round((number + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(cents - number * 100) > 1e-7) {
    fail(`${label} maksimal dua digit pecahan.`);
  }
  return cents;
}

function centsToMoney(cents: number): number {
  if (!Number.isSafeInteger(cents)) fail("Perhitungan uang melebihi batas aman.");
  return cents / 100;
}

function normalizeLabel(label: unknown, field: string): string {
  const value = String(label ?? "").replace(/\s+/g, " ").trim();
  if (!value || value.length > 255) fail(`${field} wajib diisi (maks 255 karakter).`);
  return value;
}

/** Computes economic facts only. Receipt and payment must consume this quote. */
export function computeCommercialQuote(input: CommercialQuoteInput): CanonicalCommercialQuote {
  if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 1000) {
    fail("Transaksi harus berisi 1 sampai 1000 baris.");
  }

  const ids = new Set<string>();
  let storeSubtotalCents = 0;
  let passThroughCents = 0;
  const lines = input.lines.map((line, index) => {
    const id = normalizeLabel(line.id, `ID baris ${index + 1}`);
    if (ids.has(id)) fail(`ID baris duplikat: ${id}.`);
    ids.add(id);
    if (!["PRODUCT", "STORE_SERVICE", "PASS_THROUGH"].includes(line.kind)) {
      fail(`Jenis baris ${id} tidak dikenali.`);
    }
    const description = normalizeLabel(line.description, `Deskripsi baris ${id}`);
    const quantity = numberInRange(line.quantity, `Qty ${id}`, false);
    if (quantity > 1e6) fail(`Qty ${id} terlalu besar.`);
    const unitPriceCents = moneyToCents(line.unitPrice, `Harga ${id}`);
    const discountCents = moneyToCents(line.discount ?? 0, `Diskon ${id}`);
    const lineGrossCents = Math.round(quantity * unitPriceCents);
    if (!Number.isSafeInteger(lineGrossCents)) fail(`Nominal baris ${id} melebihi batas aman.`);
    if (discountCents > lineGrossCents) fail(`Diskon baris ${id} melebihi harga.`);
    const lineTotalCents = lineGrossCents - discountCents;
    let beneficiary: string | null = null;
    if (line.kind === "PASS_THROUGH") {
      beneficiary = normalizeLabel(line.beneficiaryName, `Penerima titipan ${id}`);
      if (discountCents !== 0) fail(`Titipan ${id} tidak boleh menerima diskon omzet toko.`);
      passThroughCents += lineTotalCents;
    } else {
      storeSubtotalCents += lineTotalCents;
    }
    if (!Number.isSafeInteger(storeSubtotalCents + passThroughCents) ||
        storeSubtotalCents + passThroughCents > 999999999999) {
      fail("Total transaksi terlalu besar.");
    }
    return {
      id, kind: line.kind, description, quantity,
      unitPrice: centsToMoney(unitPriceCents),
      discount: centsToMoney(discountCents),
      total: centsToMoney(lineTotalCents),
      beneficiaryName: beneficiary,
    };
  });
  const invoiceDiscountCents = moneyToCents(input.invoiceDiscount ?? 0, "Diskon nota");
  if (invoiceDiscountCents > storeSubtotalCents) {
    fail("Diskon nota tidak boleh melebihi subtotal toko.");
  }
  const storeRevenueCents = storeSubtotalCents - invoiceDiscountCents;
  return {
    lines,
    storeSubtotal: centsToMoney(storeSubtotalCents),
    invoiceDiscount: centsToMoney(invoiceDiscountCents),
    storeRevenue: centsToMoney(storeRevenueCents),
    passThroughTotal: centsToMoney(passThroughCents),
    billableTotal: centsToMoney(storeRevenueCents + passThroughCents),
  };
}

function assertSupportedPaymentMethod(value: unknown): asserts value is CommercialPaymentMethod {
  if (!["CASH", "TRANSFER", "QRIS", "DEBIT"].includes(String(value || ""))) {
    fail("Metode pembayaran tidak dikenal.");
  }
}

/** Computes received, applied, change and debt without markup or print values. */
export function computeCommercialSettlement(input: CommercialSettlementInput): CanonicalCommercialSettlement {
  const targetCents = moneyToCents(input.quote.billableTotal, "Tagihan");
  const mode = input.paymentMode;
  if (!["NORMAL", "SPLIT", "DP", "DEBT"].includes(mode)) {
    fail("Mode pembayaran tidak dikenal.");
  }
  const rawPayments = input.payments ?? [];
  if (!Array.isArray(rawPayments)) fail("Rincian pembayaran tidak valid.");
  const split = mode === "SPLIT" || mode === "DP";
  if (!split && rawPayments.length > 0) {
    fail("Rincian multi-metode hanya berlaku untuk DP atau SPLIT.");
  }
  const allocations = rawPayments.map((p, i) => {
    assertSupportedPaymentMethod(p.payment_method);
    const cents = moneyToCents(p.amount, `Pembayaran ${i + 1}`);
    if (cents === 0) fail("Rincian pembayaran harus lebih dari nol.");
    return { payment_method: p.payment_method, amount: centsToMoney(cents) };
  });
  if (split && (input.paidAmount ?? 0) !== 0) {
    fail("DP/SPLIT tidak boleh mencampur paidAmount dan rincian pembayaran.");
  }
  let receivedCents = 0;
  if (split) {
    receivedCents = allocations.reduce((sum, p) => sum + moneyToCents(p.amount), 0);
  } else if (mode === "NORMAL") {
    receivedCents = moneyToCents(input.paidAmount ?? 0, "Uang diterima");
    assertSupportedPaymentMethod(input.paymentMethod);
  } else {
    if ((input.paidAmount ?? 0) !== 0) fail("Transaksi DEBT tidak boleh memiliki pembayaran awal.");
  }
  if (!Number.isSafeInteger(receivedCents)) fail("Nominal pembayaran terlalu besar.");
  if (mode === "SPLIT") {
    if (allocations.length < 2) fail("SPLIT minimal dua baris metode pembayaran.");
    if (receivedCents !== targetCents) fail("Jumlah SPLIT harus sama dengan total tagihan.");
  }
  if (mode === "DP") {
    if (!Number.isSafeInteger(input.customerId) || Number(input.customerId) <= 0) {
      fail("DP wajib menggunakan pelanggan terdaftar.");
    }
    if (receivedCents <= 0 || receivedCents >= targetCents) {
      fail("DP harus positif dan lebih kecil dari tagihan.");
    }
  }
  if (mode === "DEBT" && (!Number.isSafeInteger(input.customerId) || Number(input.customerId) <= 0)) {
    fail("Piutang wajib menggunakan pelanggan terdaftar.");
  }
  if (mode === "NORMAL" && input.paymentMethod !== "CASH" && receivedCents > targetCents) {
    fail("Kelebihan transfer/QRIS/debit harus ditangani sebagai pengembalian nyata, bukan kembalian tunai.");
  }
  const appliedCents = Math.min(receivedCents, targetCents);
  const remainingCents = targetCents - appliedCents;
  const changeCents = receivedCents - appliedCents;
  const allocatedPayments = split ? allocations :
    mode === "NORMAL" && appliedCents > 0 ? [{
      payment_method: input.paymentMethod as CommercialPaymentMethod,
      amount: centsToMoney(appliedCents),
    }] : [];
  return {
    billableTotal: centsToMoney(targetCents),
    moneyReceived: centsToMoney(receivedCents),
    amountApplied: centsToMoney(appliedCents),
    changeAmount: centsToMoney(changeCents),
    remainingAmount: centsToMoney(remainingCents),
    paymentStatus: remainingCents === 0 ? "PAID" : appliedCents > 0 ? "PARTIAL" : "DEBT",
    allocatedPayments,
  };
}

export type ReceiptRow = {
  sourceLineId: string;
  /** Presentation-only alias; must not modify economic identity/amount. */
  label?: string;
  quantity?: number;
  unitPrice?: number;
  total?: number;
};

/**
 * Cannot add, remove, duplicate, or change financial lines. Reordering and
 * adding a presentation-only label are allowed. Grouping UI can be added later
 * with a separately tested reversible mapping to these immutable lines.
 */
export function assertCanonicalReceiptRows(quote: CanonicalCommercialQuote, rows: ReceiptRow[]): void {
  if (!Array.isArray(rows) || rows.length !== quote.lines.length) {
    fail("Nota harus merepresentasikan setiap baris transaksi tepat satu kali.");
  }
  const source = new Map(quote.lines.map(line => [line.id, line]));
  const used = new Set<string>();
  for (const row of rows) {
    const line = source.get(row.sourceLineId);
    if (!line) fail("Nota memuat baris yang tidak ada dalam transaksi.");
    if (used.has(line.id)) fail("Nota memiliki baris transaksi ganda.");
    used.add(line.id);
    if (row.label !== undefined) normalizeLabel(row.label, `Label ${line.id}`);
    if (row.quantity !== undefined && row.quantity !== line.quantity) fail(`Qty nota ${line.id} berbeda dari transaksi.`);
    if (row.unitPrice !== undefined && moneyToCents(row.unitPrice) !== moneyToCents(line.unitPrice)) {
      fail(`Harga nota ${line.id} berbeda dari transaksi.`);
    }
    if (row.total !== undefined && moneyToCents(row.total) !== moneyToCents(line.total)) {
      fail(`Total nota ${line.id} berbeda dari transaksi.`);
    }
  }
}
