import { Prisma } from "@prisma/client";

const POSTED_THR_STATUSES = ["EARNED", "REVERSED"];

// Commercial THR is funded exclusively by actual store profit.
export type ThrFundingSource = "STORE_PROFIT";

function normalizeThrFundingSource(value: unknown): ThrFundingSource {
  const source = String(value ?? "").trim().toUpperCase() || "STORE_PROFIT";
  if (source !== "STORE_PROFIT") {
    throw new Error("Sumber THR Commercial tidak valid: hanya STORE_PROFIT yang diizinkan");
  }
  return "STORE_PROFIT";
}

type ThrSourceType =
  | "SALE"
  | "SALE_PACKAGE"
  | "SALE_THR_SPLIT"
  | "RETURN"
  | "EXCHANGE"
  | "EXCHANGE_PENDING"
  | "DEBT_ADJUSTMENT"
  | "DEBT_ADJUSTMENT_PENDING"
  | "THR_RECONCILIATION"
  | "VOID";

type ThrTransactionType =
  | "SALE_EARN"
  | "PACKAGE_EARN"
  | "RETURN_REVERSAL"
  | "EXCHANGE_INCREASE"
  | "EXCHANGE_REVERSAL"
  | "DEBT_ADJUSTMENT_INCREASE"
  | "DEBT_ADJUSTMENT_REVERSAL"
  | "VOID_REVERSAL";

type ThrAllocationInput = {
  customer_id: number;
  amount: number;
  notes?: string | null;
};

type ManualPackageThrInput = {
  label?: string | null;
  amount: number;
  allocations: ThrAllocationInput[];
  notes?: string | null;
};

function roundMoney(value: number) {
  return Math.round(Number(value || 0));
}

function roundThrQty(value: number) {
  return Number(Number(value || 0).toFixed(2));
}

function distributeThrQtyByAmount(args: {
  totalQty: number;
  totalAmount: number;
  allocations: { amount: number }[];
}) {
  const totalQty = roundThrQty(args.totalQty);
  const totalAmount = roundMoney(args.totalAmount);

  if (totalQty === 0 || totalAmount <= 0 || args.allocations.length === 0) {
    return args.allocations.map(() => 0);
  }

  let remainingQty = totalQty;

  return args.allocations.map((allocation, index) => {
    if (index === args.allocations.length - 1) {
      return roundThrQty(remainingQty);
    }

    const allocationQty = roundThrQty(
      totalQty * (roundMoney(allocation.amount) / totalAmount),
    );

    remainingQty = roundThrQty(remainingQty - allocationQty);
    return allocationQty;
  });
}

function validateThrAllocations(args: {
  totalAmount: number;
  allocations: ThrAllocationInput[];
  label?: string | null;
}) {
  const totalAmount = roundMoney(args.totalAmount);
  const label = String(args.label || "THR").trim() || "THR";

  if (totalAmount <= 0) {
    throw new Error("Nominal THR harus lebih dari 0");
  }

  if (!Array.isArray(args.allocations) || args.allocations.length === 0) {
    throw new Error(`Pembagian ${label} wajib diisi`);
  }

  const allocationTotal = args.allocations.reduce(
    (sum, allocation) => sum + roundMoney(allocation.amount),
    0,
  );

  if (allocationTotal !== totalAmount) {
    throw new Error(
      `Total pembagian ${label} harus sama dengan Rp${totalAmount.toLocaleString("id-ID")}`,
    );
  }

  for (const allocation of args.allocations) {
    if (!Number(allocation.customer_id || 0)) {
      throw new Error("Penerima THR wajib customer terdaftar");
    }

    if (roundMoney(allocation.amount) <= 0) {
      throw new Error("Nominal pembagian THR harus lebih dari 0");
    }
  }
}

function groupAllocationsByCustomer(allocations: ThrAllocationInput[]) {
  const grouped = new Map<
    number,
    {
      customer_id: number;
      amount: number;
      notes: string[];
    }
  >();

  for (const allocation of allocations) {
    const customerId = Number(allocation.customer_id || 0);
    const amount = roundMoney(allocation.amount);

    if (!customerId || amount <= 0) continue;

    const current = grouped.get(customerId) || {
      customer_id: customerId,
      amount: 0,
      notes: [],
    };

    current.amount += amount;

    if (allocation.notes) {
      current.notes.push(String(allocation.notes));
    }

    grouped.set(customerId, current);
  }

  return Array.from(grouped.values());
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

type ThrSnapshotItemInput = {
  qty: number;
  reward_amount_per_unit?: Prisma.Decimal | number | string | null;
  reward_source?: string | null;
};

type ThrEligibleSummary = {
  qty: number;
  amount: number;
};

function normalizeSnapshotAmount(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.max(amount, 0) : 0;
}

function summarizeRewardSnapshots(
  items: ThrSnapshotItemInput[],
): ThrEligibleSummary {
  return (items || []).reduce<ThrEligibleSummary>(
    (summary, item) => {
      const qty = Number(item.qty || 0);
      const amountPerUnit = normalizeSnapshotAmount(
        item.reward_amount_per_unit,
      );

      if (qty === 0 || amountPerUnit <= 0) return summary;

      summary.qty += qty;
      summary.amount += qty * amountPerUnit;
      return summary;
    },
    { qty: 0, amount: 0 },
  );
}

function normalizeLegacyProductType(value?: string | null) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Menentukan snapshot reward transaksi lama tanpa membaca rule klasifikasi
 * saat ini. Jika nominal historis tidak dapat dibuktikan dari ledger THR,
 * fungsi sengaja menolak agar saldo customer tidak dikoreksi dengan tebakan.
 */

export async function resolveHistoricalSaleItemRewardSnapshot(
  tx: Prisma.TransactionClient,
  saleItemId: number,
) {
  const target = await tx.sale_items.findUnique({
    where: { id: saleItemId },
    include: {
      products: {
        select: {
          id: true,
          pump_type: true,
          is_thr_eligible: true,
        },
      },
    },
  });

  if (!target) {
    throw new Error(`Sale item ${saleItemId} tidak ditemukan`);
  }

  if (target.reward_amount_per_unit !== null) {
    return {
      amount_per_unit: normalizeSnapshotAmount(
        target.reward_amount_per_unit,
      ),
      source: target.reward_source || "SNAPSHOT",
    };
  }

  const isComponent =
    String(target.item_role || "").toUpperCase() === "COMPONENT" ||
    Number(target.parent_sale_item_id || 0) > 0;

  if (isComponent) {
    return { amount_per_unit: 0, source: "LEGACY_COMPONENT" };
  }

  const originalReward = await tx.customer_thr_transactions.aggregate({
    where: {
      sale_id: target.sale_id,
      transaction_type: "SALE_EARN",
      source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
      amount: { gt: 0 },
    },
    _sum: { amount: true },
  });

  const originalAmount = roundMoney(
    Number(originalReward._sum.amount || 0),
  );

  if (originalAmount <= 0) {
    return { amount_per_unit: 0, source: "LEGACY_NONE" };
  }

  const saleItems = await tx.sale_items.findMany({
    where: {
      sale_id: target.sale_id,
      item_role: "MAIN",
      parent_sale_item_id: null,
    },
    include: {
      products: {
        select: {
          id: true,
          pump_type: true,
          is_thr_eligible: true,
        },
      },
    },
    orderBy: { id: "asc" },
  });

  const candidates = saleItems.filter((item) => {
    if (normalizeSnapshotAmount(item.reward_amount_per_unit) > 0) {
      return true;
    }

    const type = normalizeLegacyProductType(item.products.pump_type);
    return (
      item.products.is_thr_eligible === true ||
      type === "SATELIT" ||
      type === "MOTOR_SATELIT"
    );
  });

  const targetCandidate = candidates.find((item) => item.id === target.id);
  if (!targetCandidate) {
    return { amount_per_unit: 0, source: "LEGACY_NONE" };
  }

  const knownTotal = candidates.reduce((sum, item) => {
    if (item.reward_amount_per_unit === null) return sum;
    return (
      sum +
      Number(item.qty || 0) *
        normalizeSnapshotAmount(item.reward_amount_per_unit)
    );
  }, 0);

  const unresolved = candidates.filter(
    (item) => item.reward_amount_per_unit === null,
  );
  const residual = originalAmount - roundMoney(knownTotal);

  if (residual < 0) {
    throw new Error(
      `Snapshot THR lama invoice #${target.sale_id} tidak konsisten dengan ledger`,
    );
  }

  const patterns = [
    {
      source: "LEGACY_PATTERN_20_10",
      rate: (item: (typeof unresolved)[number]) => {
        const type = normalizeLegacyProductType(item.products.pump_type);
        return type === "SATELIT" ? 20_000 : 10_000;
      },
    },
    {
      source: "LEGACY_PATTERN_10_10",
      rate: () => 10_000,
    },
  ];

  for (const pattern of patterns) {
    const candidateTotal = roundMoney(
      unresolved.reduce(
        (sum, item) => sum + Number(item.qty || 0) * pattern.rate(item),
        0,
      ),
    );

    if (candidateTotal === residual) {
      return {
        amount_per_unit: pattern.rate(targetCandidate),
        source: pattern.source,
      };
    }
  }

  const unresolvedProductIds = new Set(
    unresolved.map((item) => item.product_id),
  );
  const unresolvedQty = unresolved.reduce(
    (sum, item) => sum + Number(item.qty || 0),
    0,
  );

  if (
    unresolved.length > 0 &&
    unresolvedProductIds.size === 1 &&
    unresolvedQty > 0 &&
    residual >= 0
  ) {
    return {
      amount_per_unit: residual / unresolvedQty,
      source: "LEGACY_DERIVED_SINGLE_PRODUCT",
    };
  }

  throw new Error(
    `Reward transaksi lama untuk item ${saleItemId} belum memiliki snapshot yang dapat dibuktikan. ` +
      "Buka Bubiq Health Check sebelum retur/exchange agar saldo THR tidak salah.",
  );
}

function distributeMoneyByWeights(total: number, weights: number[]) {
  const target = Math.abs(roundMoney(total));
  const positiveWeights = weights.map((weight) => Math.max(Number(weight || 0), 0));
  const weightTotal = positiveWeights.reduce((sum, weight) => sum + weight, 0);

  if (target <= 0 || weightTotal <= 0) {
    return positiveWeights.map(() => 0);
  }

  let remaining = target;
  return positiveWeights.map((weight, index) => {
    if (index === positiveWeights.length - 1) return remaining;
    const allocated = Math.min(
      remaining,
      Math.round(target * (weight / weightTotal)),
    );
    remaining -= allocated;
    return allocated;
  });
}

async function createProductRewardReversals(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    qty: number;
    amount: number;
    transactionType:
      | "RETURN_REVERSAL"
      | "EXCHANGE_REVERSAL"
      | "DEBT_ADJUSTMENT_REVERSAL";
    sourceType: "RETURN" | "EXCHANGE" | "DEBT_ADJUSTMENT";
    pendingSourceType?: "EXCHANGE_PENDING" | "DEBT_ADJUSTMENT_PENDING";
    sourceId: number;
    notes: string;
    capToAvailable?: boolean;
  },
) {
  const targetAmount = Math.abs(roundMoney(args.amount));
  const targetQty = Math.abs(roundThrQty(args.qty));
  if (targetAmount <= 0) return [];

  const supportedStatuses = args.pendingSourceType
    ? ["PENDING", ...POSTED_THR_STATUSES]
    : POSTED_THR_STATUSES;

  const rows = await (tx.customer_thr_transactions as any).groupBy({
    by: ["customer_id", "status", "funding_source"],
    where: {
      sale_id: args.saleId,
      status: { in: supportedStatuses },
      transaction_type: {
        in: [
          "SALE_EARN",
          "RETURN_REVERSAL",
          "EXCHANGE_INCREASE",
          "EXCHANGE_REVERSAL",
          "DEBT_ADJUSTMENT_INCREASE",
          "DEBT_ADJUSTMENT_REVERSAL",
          "VOID_REVERSAL",
        ],
      },
    },
    _sum: { amount: true, qty: true },
  });

  const availabilityByCustomer = new Map<
    number,
    {
      customer_id: number;
      fundingSource: ThrFundingSource;
      pendingAmount: number;
      pendingQty: number;
      postedAmount: number;
      postedQty: number;
    }
  >();

  for (const row of rows) {
    const fundingSource = normalizeThrFundingSource(row.funding_source);
    // Single commercial funding source; group by customer without legacy markup partitions.
    const mapKey = Number(row.customer_id);
    const current = availabilityByCustomer.get(mapKey) || {
      customer_id: row.customer_id,
      fundingSource,
      pendingAmount: 0,
      pendingQty: 0,
      postedAmount: 0,
      postedQty: 0,
    };

    if (row.status === "PENDING") {
      current.pendingAmount += Number(row._sum.amount || 0);
      current.pendingQty += Number(row._sum.qty || 0);
    } else {
      current.postedAmount += Number(row._sum.amount || 0);
      current.postedQty += Number(row._sum.qty || 0);
    }

    availabilityByCustomer.set(mapKey, current);
  }

  const available = [...availabilityByCustomer.values()]
    .map((row) => ({
      ...row,
      pendingAmount: Math.max(roundMoney(row.pendingAmount), 0),
      pendingQty: Math.max(roundThrQty(row.pendingQty), 0),
      postedAmount: Math.max(roundMoney(row.postedAmount), 0),
      postedQty: Math.max(roundThrQty(row.postedQty), 0),
    }))
    .map((row) => ({
      ...row,
      amount: row.pendingAmount + row.postedAmount,
      qty: roundThrQty(row.pendingQty + row.postedQty),
    }))
    .filter((row) => row.amount > 0);

  const availableAmount = roundMoney(
    available.reduce((sum, row) => sum + row.amount, 0),
  );

  if (availableAmount <= 0) return [];

  let effectiveTargetAmount = targetAmount;
  let effectiveTargetQty = targetQty;

  if (availableAmount < targetAmount) {
    if (!args.capToAvailable) {
      throw new Error(
        `Saldo reward transaksi tidak cukup untuk reversal. Tersedia Rp${availableAmount.toLocaleString("id-ID")}, ` +
          `dibutuhkan Rp${targetAmount.toLocaleString("id-ID")}`,
      );
    }

    effectiveTargetAmount = availableAmount;
    effectiveTargetQty = roundThrQty(
      targetAmount > 0 ? targetQty * (availableAmount / targetAmount) : 0,
    );
  }

  const allocatedAmounts = distributeMoneyByWeights(
    effectiveTargetAmount,
    available.map((row) => row.amount),
  );
  const allocatedQty = distributeThrQtyByAmount({
    totalQty: effectiveTargetQty,
    totalAmount: effectiveTargetAmount,
    allocations: allocatedAmounts.map((amount) => ({ amount })),
  });

  const entryPromises: Promise<unknown>[] = [];

  available.forEach((row, index) => {
    const customerAmount = allocatedAmounts[index] || 0;
    const customerQty = allocatedQty[index] || 0;
    if (customerAmount <= 0) return;

    const pendingAmount = args.pendingSourceType
      ? Math.min(customerAmount, row.pendingAmount)
      : 0;
    const postedAmount = customerAmount - pendingAmount;

    const splitQty = distributeThrQtyByAmount({
      totalQty: customerQty,
      totalAmount: customerAmount,
      allocations: [{ amount: pendingAmount }, { amount: postedAmount }],
    });

    if (pendingAmount > 0 && args.pendingSourceType) {
      entryPromises.push(
        createLedgerEntry(tx, {
          customerId: row.customer_id,
          saleId: args.saleId,
          qty: -Math.abs(splitQty[0] || 0),
          amount: -Math.abs(pendingAmount),
          status: "PENDING",
          transactionType: args.transactionType,
          sourceType: args.pendingSourceType,
          sourceId: args.sourceId,
          notes: `${args.notes} (reward masih pending)`,
          fundingSource: row.fundingSource,
        }),
      );
    }

    if (postedAmount > 0) {
      entryPromises.push(
        createLedgerEntry(tx, {
          customerId: row.customer_id,
          saleId: args.saleId,
          qty: -Math.abs(splitQty[1] || 0),
          amount: -Math.abs(postedAmount),
          status: "REVERSED",
          transactionType: args.transactionType,
          sourceType: args.sourceType,
          sourceId: args.sourceId,
          notes: args.notes,
          fundingSource: row.fundingSource,
        }),
      );
    }
  });

  return Promise.all(entryPromises);
}

async function createLedgerEntry(
  tx: Prisma.TransactionClient,
  args: {
    customerId: number;
    saleId: number;
    qty: number;
    amount: number;
    status: "PENDING" | "EARNED" | "REVERSED" | "CANCELLED";
    transactionType: ThrTransactionType;
    sourceType: ThrSourceType;
    sourceId: number;
    notes?: string | null;
    earnedAt?: Date | null;
    fundingSource?: ThrFundingSource | string | null;
  },
) {
  const amount = roundMoney(args.amount);

  if (Number(args.qty || 0) === 0 && amount === 0) return null;

  const existing = await tx.customer_thr_transactions.findFirst({
    where: {
      customer_id: args.customerId,
      source_type: args.sourceType,
      source_id: args.sourceId,
      transaction_type: args.transactionType,
    },
  });

  if (existing) return existing;

  return (tx.customer_thr_transactions as any).create({
    data: {
      customer_id: args.customerId,
      sale_id: args.saleId,
      qty: args.qty,
      amount,
      status: args.status,
      transaction_type: args.transactionType,
      source_type: args.sourceType,
      source_id: args.sourceId,
      funding_source: normalizeThrFundingSource(args.fundingSource),
      notes: args.notes || null,
      earned_at:
        args.status === "EARNED" || args.status === "REVERSED"
          ? args.earnedAt || new Date()
          : null,
    },
  });
}

export async function createInitialSaleThr(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    customerId: number | null;
    items: ThrSnapshotItemInput[];
    paid: boolean;

    // Opsional: untuk split THR produk eligible.
    allocations?: ThrAllocationInput[];
    fundingSource?: ThrFundingSource | string | null;
    disabled?: boolean;
  },
) {
  if (args.disabled) return null;
  if (!args.customerId && !args.allocations?.length) return null;

  const eligibleThr = summarizeRewardSnapshots(args.items);

  if (eligibleThr.amount <= 0) return null;

  const eligibleQty = eligibleThr.qty;
  const totalThrAmount = roundMoney(eligibleThr.amount);
  const status = args.paid ? "EARNED" : "PENDING";

  if (Array.isArray(args.allocations) && args.allocations.length > 0) {
    validateThrAllocations({
      totalAmount: totalThrAmount,
      allocations: args.allocations,
      label: "THR produk eligible",
    });

    const groupedAllocations = groupAllocationsByCustomer(args.allocations);
    const allocatedQty = distributeThrQtyByAmount({
      totalQty: eligibleQty,
      totalAmount: totalThrAmount,
      allocations: groupedAllocations,
    });

    return Promise.all(
      groupedAllocations.map((allocation, index) =>
        createLedgerEntry(tx, {
          customerId: allocation.customer_id,
          saleId: args.saleId,
          qty: allocatedQty[index] || 0,
          amount: allocation.amount,
          status,
          transactionType: "SALE_EARN",
          sourceType: "SALE",
          sourceId: args.saleId,
          notes:
            allocation.notes.join("; ") ||
            "THR dari transaksi penjualan - split",
          fundingSource: args.fundingSource,
        }),
      ),
    );
  }

  if (!args.customerId) return null;


  return createLedgerEntry(tx, {
    customerId: args.customerId,
    saleId: args.saleId,
    qty: eligibleQty,
    amount: totalThrAmount,
    status,
    transactionType: "SALE_EARN",
    sourceType: "SALE",
    sourceId: args.saleId,
    notes: "THR dari transaksi penjualan",
    fundingSource: args.fundingSource,
  });
}

export async function createManualPackageSaleThr(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    entries?: ManualPackageThrInput[];
    paid: boolean;
  },
) {
  if (!Array.isArray(args.entries) || args.entries.length === 0) {
    return [];
  }

  const status = args.paid ? "EARNED" : "PENDING";
  const allocations: ThrAllocationInput[] = [];

  for (const entry of args.entries) {
    const amount = roundMoney(entry.amount);
    const label = String(entry.label || "THR Paket").trim() || "THR Paket";

    validateThrAllocations({
      totalAmount: amount,
      allocations: entry.allocations,
      label,
    });

    for (const allocation of entry.allocations) {
      allocations.push({
        customer_id: Number(allocation.customer_id),
        amount: roundMoney(allocation.amount),
        notes:
          allocation.notes ||
          `${label} - Rp${amount.toLocaleString("id-ID")}`,
      });
    }
  }

  const groupedAllocations = groupAllocationsByCustomer(allocations);

  return Promise.all(
    groupedAllocations.map((allocation) =>
      createLedgerEntry(tx, {
        customerId: allocation.customer_id,
        saleId: args.saleId,
        // Reward paket berbasis nominal, bukan jumlah unit produk.
        qty: 0,
        amount: allocation.amount,
        status,
        transactionType: "PACKAGE_EARN",
        sourceType: "SALE_PACKAGE",
        sourceId: args.saleId,
        notes:
          allocation.notes.join("; ") ||
          "THR dari paket manual",
      }),
    ),
  );
}

export async function replacePendingThrAllocationsForSale(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    allocations?: ThrAllocationInput[];
  },
) {
  if (!Array.isArray(args.allocations) || args.allocations.length === 0) {
    return null;
  }

  const pendingSourceRow = await (tx.customer_thr_transactions as any).findFirst({
    where: {
      sale_id: args.saleId,
      status: "PENDING",
      transaction_type: "SALE_EARN",
      source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
    },
    select: { funding_source: true },
  });
  const pendingFundingSource = normalizeThrFundingSource(
    pendingSourceRow?.funding_source,
  );

  const pending = await tx.customer_thr_transactions.aggregate({
    where: {
      sale_id: args.saleId,
      status: "PENDING",
      transaction_type: "SALE_EARN",
      source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
    },
    _sum: {
      amount: true,
      qty: true,
    },
  });

  const totalPendingAmount = roundMoney(Number(pending._sum.amount || 0));
  const totalPendingQty = roundThrQty(Number(pending._sum.qty || 0));

  if (totalPendingAmount <= 0) return null;

  validateThrAllocations({
    totalAmount: totalPendingAmount,
    allocations: args.allocations,
    label: "THR pending",
  });

  await tx.customer_thr_transactions.deleteMany({
    where: {
      sale_id: args.saleId,
      status: "PENDING",
      transaction_type: "SALE_EARN",
      source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
    },
  });

  const groupedAllocations = groupAllocationsByCustomer(args.allocations);
  const allocatedQty = distributeThrQtyByAmount({
    totalQty: totalPendingQty,
    totalAmount: totalPendingAmount,
    allocations: groupedAllocations,
  });

  return Promise.all(
    groupedAllocations.map((allocation, index) =>
      createLedgerEntry(tx, {
        customerId: allocation.customer_id,
        saleId: args.saleId,
        qty: allocatedQty[index] || 0,
        amount: allocation.amount,
        status: "PENDING",
        transactionType: "SALE_EARN",
        sourceType: "SALE_THR_SPLIT",
        sourceId: args.saleId,
        notes:
          allocation.notes.join("; ") ||
          "Pembagian ulang THR saat pelunasan",
        fundingSource: pendingFundingSource,
      }),
    ),
  );
}

export async function createReturnThrReversal(
  tx: Prisma.TransactionClient,
  args: {
    returnId: number;
    saleId: number;
    items: ThrSnapshotItemInput[];
  },
) {
  const eligibleThr = summarizeRewardSnapshots(args.items);

  if (eligibleThr.amount <= 0) return null;

  return createProductRewardReversals(tx, {
    saleId: args.saleId,
    qty: eligibleThr.qty,
    amount: eligibleThr.amount,
    transactionType: "RETURN_REVERSAL",
    sourceType: "RETURN",
    sourceId: args.returnId,
    notes: "Penarikan reward akibat retur barang eligible",
  });
}

export async function createExchangeThrAdjustment(
  tx: Prisma.TransactionClient,
  args: {
    exchangeId: number;
    saleId: number;
    customerId: number | null;
    returnedItems: ThrSnapshotItemInput[];
    newItems: ThrSnapshotItemInput[];
    isFullyPaid: boolean;
  },
) {
  const returnedEligibleThr = summarizeRewardSnapshots(args.returnedItems);
  const newEligibleThr = summarizeRewardSnapshots(args.newItems);

  const adjustmentQty = newEligibleThr.qty - returnedEligibleThr.qty;
  const adjustmentAmount = roundMoney(
    newEligibleThr.amount - returnedEligibleThr.amount,
  );

  if (adjustmentAmount === 0) return null;

  if (adjustmentAmount < 0) {
    return createProductRewardReversals(tx, {
      saleId: args.saleId,
      qty: Math.abs(adjustmentQty),
      amount: Math.abs(adjustmentAmount),
      transactionType: "EXCHANGE_REVERSAL",
      sourceType: "EXCHANGE",
      pendingSourceType: "EXCHANGE_PENDING",
      sourceId: args.exchangeId,
      notes: "Pengurangan reward akibat exchange barang eligible",
    });
  }

  if (!args.customerId) return null;

  const originalFunding = await (tx.customer_thr_transactions as any).findFirst({
    where: {
      sale_id: args.saleId,
      transaction_type: "SALE_EARN",
      source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
    },
    select: { funding_source: true },
  });

  return createLedgerEntry(tx, {
    customerId: args.customerId,
    saleId: args.saleId,
    qty: adjustmentQty,
    amount: adjustmentAmount,
    status: args.isFullyPaid ? "EARNED" : "PENDING",
    transactionType: "EXCHANGE_INCREASE",
    sourceType: "EXCHANGE",
    sourceId: args.exchangeId,
    notes: args.isFullyPaid
      ? "Tambahan reward exchange yang langsung lunas"
      : "Tambahan reward exchange menunggu pelunasan",
    fundingSource: normalizeThrFundingSource(originalFunding?.funding_source),
  });
}


export async function createDebtAdjustmentThrIncrease(
  tx: Prisma.TransactionClient,
  args: {
    adjustmentId: number;
    saleId: number;
    customerId: number | null;
    qty: number;
    amount: number;
  },
) {
  const totalAmount = Math.abs(roundMoney(args.amount));
  const totalQty = Math.abs(roundThrQty(args.qty));

  if (!args.customerId || totalAmount <= 0) return [];

  const currentRows = await (tx.customer_thr_transactions as any).findMany({
    where: {
      sale_id: args.saleId,
      status: "PENDING",
      transaction_type: {
        in: [
          "SALE_EARN",
          "RETURN_REVERSAL",
          "EXCHANGE_INCREASE",
          "EXCHANGE_REVERSAL",
          "DEBT_ADJUSTMENT_INCREASE",
          "DEBT_ADJUSTMENT_REVERSAL",
        ],
      },
    },
    select: {
      customer_id: true,
      amount: true,
      funding_source: true,
    },
  });

  const allocationMap = new Map<
    number,
    {
      customerId: number;
      amount: number;
      fundingSource: ThrFundingSource;
      fundingWeight: number;
    }
  >();

  for (const row of currentRows) {
    const customerId = Number(row.customer_id || 0);
    if (!customerId) continue;

    const amount = Number(row.amount || 0);
    const fundingSource = normalizeThrFundingSource(row.funding_source);
    const current = allocationMap.get(customerId) || {
      customerId,
      amount: 0,
      fundingSource,
      fundingWeight: 0,
    };

    current.amount += amount;

    if (Math.abs(amount) >= current.fundingWeight) {
      current.fundingSource = fundingSource;
      current.fundingWeight = Math.abs(amount);
    }

    allocationMap.set(customerId, current);
  }

  let allocations = [...allocationMap.values()]
    .map((row) => ({
      customerId: row.customerId,
      amount: Math.max(roundMoney(row.amount), 0),
      fundingSource: row.fundingSource,
    }))
    .filter((row) => row.amount > 0);

  if (allocations.length === 0) {
    const originalFunding = await (tx.customer_thr_transactions as any).findFirst({
      where: {
        sale_id: args.saleId,
        transaction_type: "SALE_EARN",
        source_type: { in: ["SALE", "SALE_THR_SPLIT"] },
      },
      orderBy: { id: "asc" },
      select: { funding_source: true },
    });

    allocations = [
      {
        customerId: args.customerId,
        amount: totalAmount,
        fundingSource: normalizeThrFundingSource(
          originalFunding?.funding_source,
        ),
      },
    ];
  } else {
    const distributedAmounts = distributeMoneyByWeights(
      totalAmount,
      allocations.map((row) => row.amount),
    );

    allocations = allocations.map((row, index) => ({
      ...row,
      amount: distributedAmounts[index] || 0,
    }));
  }

  const allocatedQty = distributeThrQtyByAmount({
    totalQty,
    totalAmount,
    allocations: allocations.map((row) => ({ amount: row.amount })),
  });

  return Promise.all(
    allocations.map((allocation, index) =>
      createLedgerEntry(tx, {
        customerId: allocation.customerId,
        saleId: args.saleId,
        qty: allocatedQty[index] || 0,
        amount: allocation.amount,
        status: "PENDING",
        transactionType: "DEBT_ADJUSTMENT_INCREASE",
        sourceType: "DEBT_ADJUSTMENT",
        sourceId: args.adjustmentId,
        notes: "Tambahan THR dari item Kelola Piutang Aktif",
        fundingSource: allocation.fundingSource,
      }),
    ),
  );
}


export async function createDebtAdjustmentThrReversal(
  tx: Prisma.TransactionClient,
  args: {
    adjustmentId: number;
    saleId: number;
    customerId: number | null;
    qty: number;
    amount: number;
  },
) {
  if (!args.customerId) return null;

  const qty = Math.abs(
    Number(Number(args.qty || 0).toFixed(2)),
  );

  const amount = Math.abs(
    Math.round(Number(args.amount || 0)),
  );

  if (qty <= 0 || amount <= 0) {
    return null;
  }

  /*
   * Kelola Piutang Aktif hanya dapat dipakai ketika invoice
   * masih mempunyai remaining_amount > 0.
   *
   * Maka THR yang dibatalkan juga masih berada dalam fase
   * PENDING dan akan ikut dipromosikan saat pelunasan.
   */
  return createLedgerEntry(tx, {
    customerId: args.customerId,
    saleId: args.saleId,

    qty: -qty,
    amount: -amount,

    status: "PENDING",

    transactionType: "DEBT_ADJUSTMENT_REVERSAL",
    sourceType: "DEBT_ADJUSTMENT",
    sourceId: args.adjustmentId,

    notes:
      "Pengurangan THR karena item dibatalkan melalui Kelola Piutang Aktif",
  });
}

export async function promotePendingThrForSale(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    earnedAt?: Date;
  },
) {
  return tx.customer_thr_transactions.updateMany({
    where: {
      sale_id: args.saleId,
      status: "PENDING",
    },
    data: {
      status: "EARNED",
      earned_at: args.earnedAt || new Date(),
    },
  });
}

export async function cancelPendingThrForExchange(
  tx: Prisma.TransactionClient,
  exchangeId: number,
) {
  return tx.customer_thr_transactions.updateMany({
    where: {
      source_type: { in: ["EXCHANGE", "EXCHANGE_PENDING"] },
      source_id: exchangeId,
      status: "PENDING",
    },
    data: {
      status: "CANCELLED",
    },
  });
}

export async function createVoidThrReversal(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    customerId: number | null;
  },
) {
  const postedByCustomer = await (tx.customer_thr_transactions as any).groupBy({
    by: ["customer_id", "funding_source"],
    where: {
      sale_id: args.saleId,
      status: { in: POSTED_THR_STATUSES },
    },
    _sum: {
      qty: true,
      amount: true,
    },
  });

  const reversals = [];

  for (const row of postedByCustomer) {
    const currentQty = Number(row._sum.qty || 0);
    const currentAmount = Number(row._sum.amount || 0);

    if (currentAmount <= 0) continue;

    reversals.push(
      createLedgerEntry(tx, {
        customerId: row.customer_id,
        saleId: args.saleId,
        qty: -Math.abs(currentQty),
        amount: -Math.abs(currentAmount),
        status: "REVERSED",
        transactionType: "VOID_REVERSAL",
        sourceType: "VOID",
        sourceId: args.saleId,
        notes: "Penarikan THR karena transaksi di-void",
        fundingSource: normalizeThrFundingSource(row.funding_source),
      }),
    );
  }

  return Promise.all(reversals);
}

export async function syncSaleThrExpenseTotal(
  tx: Prisma.TransactionClient,
  saleId: number,
) {
  const storeFundedThr = await (tx.customer_thr_transactions as any).aggregate({
    where: {
      sale_id: saleId,
      status: { in: POSTED_THR_STATUSES },
      funding_source: "STORE_PROFIT",
      transaction_type: {
        in: [
          "SALE_EARN",
          "PACKAGE_EARN",
          "EXCHANGE_INCREASE",
          "RETURN_REVERSAL",
          "EXCHANGE_REVERSAL",

          "DEBT_ADJUSTMENT_INCREASE",
          "DEBT_ADJUSTMENT_REVERSAL",

          "VOID_REVERSAL",
        ],
      },
    },
    _sum: { amount: true },
  });

  const amount = Math.max(Number(storeFundedThr._sum.amount || 0), 0);

  await (tx.sales as any).update({
    where: { id: saleId },
    data: { thr_expense_total: amount },
  });

  return amount;
}

export async function syncThrCashReserveForSale(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    userId: number | null;
    description?: string;
  },
) {
  await syncSaleThrExpenseTotal(tx, args.saleId);

  /*
   * Tahap 21:
   * THR yang EARNED langsung menjadi beban profit transaksi melalui
   * sales.thr_expense_total. Uang fisik THR tidak lagi dipotong otomatis
   * dari transaksi CASH karena pembayaran TRANSFER/QRIS/DEBIT juga dapat
   * menghasilkan THR. Pendanaan fisik dilakukan satu kali dari Cash Page
   * saat penutupan kas agar Kas Simpanan dan Kas THR tetap sinkron.
   */
  const postedThr = await tx.customer_thr_transactions.aggregate({
    where: {
      sale_id: args.saleId,
      status: { in: POSTED_THR_STATUSES },
      transaction_type: {
        in: [
          "SALE_EARN",
          "PACKAGE_EARN",
          "EXCHANGE_INCREASE",
          "RETURN_REVERSAL",
          "EXCHANGE_REVERSAL",
          "DEBT_ADJUSTMENT_INCREASE",
          "DEBT_ADJUSTMENT_REVERSAL",
          "VOID_REVERSAL",
        ],
      },
    },
    _sum: {
      amount: true,
    },
  });

  return {
    desiredReserve: Math.max(Number(postedThr._sum.amount || 0), 0),
    currentReserve: 0,
    movementAmount: 0,
    manualFundingRequired: true,
  };
}

export async function getCustomerThrSummary(
  tx: Prisma.TransactionClient,
  customerId: number,
) {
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

  return {
    balance_amount: Math.max(Number(posted._sum.amount || 0), 0),
    balance_qty: Math.max(Number(posted._sum.qty || 0), 0),
    pending_amount: Math.max(Number(pending._sum.amount || 0), 0),
    pending_qty: Math.max(Number(pending._sum.qty || 0), 0),
    reversed_amount: Math.abs(Number(reversed._sum.amount || 0)),
    reversed_qty: Math.abs(Number(reversed._sum.qty || 0)),
  };
}
