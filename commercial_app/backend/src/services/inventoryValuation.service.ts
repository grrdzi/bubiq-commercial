import { Prisma, PrismaClient } from "@prisma/client";

const STOCK_TOLERANCE = 0.0001;

export const inventoryValuationProductSelect = {
  id: true,
  sku: true,
  name: true,
  stock: true,
  cost_price: true,
  is_active: true,
  stock_batches: {
    where: {
      qty_remaining: {
        gt: 0,
      },
    },
    select: {
      id: true,
      qty_remaining: true,
      cost_price: true,
    },
    orderBy: {
      created_at: "asc" as const,
    },
  },
} satisfies Prisma.productsSelect;

export type InventoryValuationProduct = Prisma.productsGetPayload<{
  select: typeof inventoryValuationProductSelect;
}>;

type InventoryValuationDb = Pick<PrismaClient, "products">;

type BatchValueInput = {
  qty_remaining?: Prisma.Decimal | number | string | null;
  cost_price?: Prisma.Decimal | number | string | null;
};

export type InventoryValuationIssue = {
  product_id: number;
  sku: string;
  name: string;
  product_stock: number;
  active_batch_stock: number;
  stock_difference: number;
  missing_batch_qty: number;
  excess_batch_qty: number;
  fallback_cost_price: number;
  fifo_value: number;
  estimated_missing_value: number;
  issue_type: "MISSING_BATCH" | "BATCH_QTY_MISMATCH";
};

export type InventoryValuationSnapshot = {
  generated_at: string;
  valuation_method: "ACTIVE_FIFO_BATCHES";
  total_fifo_value: number;
  estimated_missing_batch_value: number;
  active_product_count: number;
  reconciled_product_count: number;
  mismatch_product_count: number;
  missing_batch_product_count: number;
  excess_batch_product_count: number;
  is_reconciled: boolean;
  issues: InventoryValuationIssue[];
};

function toFiniteNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNonNegativeNumber(value: unknown) {
  return Math.max(toFiniteNumber(value), 0);
}

function roundQuantity(value: number) {
  return Math.round(value * 10000) / 10000;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export function calculateBatchInventoryValue(batch: BatchValueInput) {
  return (
    toNonNegativeNumber(batch.qty_remaining) *
    toNonNegativeNumber(batch.cost_price)
  );
}

export function calculateInventoryValueFromBatches(
  batches: BatchValueInput[],
) {
  return roundMoney(
    batches.reduce(
      (sum, batch) => sum + calculateBatchInventoryValue(batch),
      0,
    ),
  );
}

export function calculateProductInventoryValuation(
  product: InventoryValuationProduct,
) {
  const productStock = toNonNegativeNumber(product.stock);
  const activeBatchStock = product.stock_batches.reduce(
    (sum, batch) => sum + toNonNegativeNumber(batch.qty_remaining),
    0,
  );
  const fifoValue = calculateInventoryValueFromBatches(product.stock_batches);
  const stockDifference = roundQuantity(productStock - activeBatchStock);
  const missingBatchQty = Math.max(stockDifference, 0);
  const excessBatchQty = Math.max(-stockDifference, 0);
  const fallbackCostPrice = toNonNegativeNumber(product.cost_price);
  const estimatedMissingValue = roundMoney(
    missingBatchQty * fallbackCostPrice,
  );

  const hasMismatch = Math.abs(stockDifference) > STOCK_TOLERANCE;
  const issueType: InventoryValuationIssue["issue_type"] =
    activeBatchStock <= STOCK_TOLERANCE && productStock > STOCK_TOLERANCE
      ? "MISSING_BATCH"
      : "BATCH_QTY_MISMATCH";

  return {
    productStock: roundQuantity(productStock),
    activeBatchStock: roundQuantity(activeBatchStock),
    stockDifference,
    missingBatchQty: roundQuantity(missingBatchQty),
    excessBatchQty: roundQuantity(excessBatchQty),
    fallbackCostPrice: roundMoney(fallbackCostPrice),
    fifoValue,
    estimatedMissingValue,
    hasMismatch,
    issueType,
  };
}

export function summarizeInventoryValuation(
  products: InventoryValuationProduct[],
): InventoryValuationSnapshot {
  const activeProducts = products.filter(
    (product) => product.is_active !== false,
  );

  let totalFifoValue = 0;
  let estimatedMissingBatchValue = 0;
  let missingBatchProductCount = 0;
  let excessBatchProductCount = 0;
  const issues: InventoryValuationIssue[] = [];

  for (const product of activeProducts) {
    const valuation = calculateProductInventoryValuation(product);

    totalFifoValue += valuation.fifoValue;
    estimatedMissingBatchValue += valuation.estimatedMissingValue;

    if (!valuation.hasMismatch) continue;

    if (valuation.missingBatchQty > STOCK_TOLERANCE) {
      missingBatchProductCount += 1;
    }

    if (valuation.excessBatchQty > STOCK_TOLERANCE) {
      excessBatchProductCount += 1;
    }

    issues.push({
      product_id: product.id,
      sku: product.sku,
      name: product.name,
      product_stock: valuation.productStock,
      active_batch_stock: valuation.activeBatchStock,
      stock_difference: valuation.stockDifference,
      missing_batch_qty: valuation.missingBatchQty,
      excess_batch_qty: valuation.excessBatchQty,
      fallback_cost_price: valuation.fallbackCostPrice,
      fifo_value: valuation.fifoValue,
      estimated_missing_value: valuation.estimatedMissingValue,
      issue_type: valuation.issueType,
    });
  }

  issues.sort((first, second) => {
    const firstMagnitude = Math.abs(first.stock_difference);
    const secondMagnitude = Math.abs(second.stock_difference);

    if (firstMagnitude !== secondMagnitude) {
      return secondMagnitude - firstMagnitude;
    }

    return first.name.localeCompare(second.name, "id");
  });

  const mismatchProductCount = issues.length;

  return {
    generated_at: new Date().toISOString(),
    valuation_method: "ACTIVE_FIFO_BATCHES",
    total_fifo_value: roundMoney(totalFifoValue),
    estimated_missing_batch_value: roundMoney(
      estimatedMissingBatchValue,
    ),
    active_product_count: activeProducts.length,
    reconciled_product_count:
      activeProducts.length - mismatchProductCount,
    mismatch_product_count: mismatchProductCount,
    missing_batch_product_count: missingBatchProductCount,
    excess_batch_product_count: excessBatchProductCount,
    is_reconciled: mismatchProductCount === 0,
    issues: issues.slice(0, 100),
  };
}

export async function loadInventoryValuationSnapshot(
  db: InventoryValuationDb,
) {
  const products = await db.products.findMany({
    where: {
      is_active: true,
      track_stock: true,
    },
    select: inventoryValuationProductSelect,
    orderBy: {
      name: "asc",
    },
  });

  return summarizeInventoryValuation(products);
}
