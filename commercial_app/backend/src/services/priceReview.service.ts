import { Prisma, PrismaClient } from "@prisma/client";
import {
  getSuggestedProductPrices,
  normalizeProductType,
} from "../config/businessRules";

type DbClient = PrismaClient | Prisma.TransactionClient;

type ReviewBatch = {
  id: number;
  purchase_id: number | null;
  qty_in: Prisma.Decimal | number | string;
  qty_remaining: Prisma.Decimal | number | string;
  cost_price: Prisma.Decimal | number | string;
  created_at: Date | null;
  purchases?: {
    id: number;
    supplier_invoice: string | null;
    created_at: Date | null;
  } | null;
  component_stock_batches: Array<{
    qty_in: Prisma.Decimal | number | string;
    qty_remaining: Prisma.Decimal | number | string;
    cost_price: Prisma.Decimal | number | string;
  }>;
};

type LatestReference = {
  id: number;
  supplier_id: number | null;
  cost_amount: Prisma.Decimal | number | string;
  source: string;
  effective_date: Date;
  notes: string | null;
  suppliers?: { supplier_name: string } | null;
};

export type ProductPriceReviewUnit = {
  product_unit_id: number;
  unit_name: string;
  conversion_qty: number;
  cost_per_unit: number;
  current_selling_price: number;
  current_customer_price: number;
  customer_follows_retail: boolean;
  suggested_selling_price: number;
  suggested_customer_price: number;
  selling_price_gap: number;
  customer_price_gap: number;
  needs_selling_update: boolean;
  needs_customer_update: boolean;
};

export type ProductCostReferenceItem = {
  product_id: number;
  sku: string;
  name: string;
  category_name: string | null;
  pump_type: string | null;
  stock: number;
  outgoing_cost_base: number;
  highest_active_batch_cost_base: number;
  latest_supplier_cost_base: number;
  effective_reference_cost_base: number;
  effective_reference_source:
    | "SUPPLIER_CURRENT_COST"
    | "ACTIVE_BATCH_HIGHEST_HPP"
    | "PRODUCT_COST_FALLBACK";
  active_batch_count: number;
  supplier_reference_id: number | null;
  supplier_id: number | null;
  supplier_name: string | null;
  supplier_reference_source: string | null;
  supplier_reference_date: string | null;
  supplier_reference_notes: string | null;
};

export type ProductPriceReviewItem = ProductCostReferenceItem & {
  reference_cost_base: number;
  reference_source:
    | "SUPPLIER_CURRENT_COST"
    | "ACTIVE_BATCH_HIGHEST_HPP"
    | "PRODUCT_COST_FALLBACK";
  reference_batch_id: number | null;
  reference_purchase_id: number | null;
  reference_supplier_invoice: string | null;
  reference_purchase_date: string | null;
  maximum_price_gap: number;
  units: ProductPriceReviewUnit[];
};

export type ProductPriceReviewSnapshot = {
  generated_at: string;
  review_method: "HIGHEST_ACTIVE_OR_SUPPLIER_COST";
  total_products_reviewed: number;
  products_needing_review: number;
  units_needing_review: number;
  total_retail_gap: number;
  total_customer_gap: number;
  items: ProductPriceReviewItem[];
  reference_items: ProductCostReferenceItem[];
};

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getComponentCostPerBaseUnit(batch: ReviewBatch) {
  const mainQtyIn = Math.max(toNumber(batch.qty_in), 0);
  if (mainQtyIn <= 0) return 0;

  const componentTotal = batch.component_stock_batches.reduce(
    (sum, componentBatch) =>
      sum +
      Math.max(toNumber(componentBatch.qty_in), 0) *
        Math.max(toNumber(componentBatch.cost_price), 0),
    0,
  );

  return componentTotal / mainQtyIn;
}

function getEffectiveBatchCost(batch: ReviewBatch) {
  return (
    Math.max(toNumber(batch.cost_price), 0) +
    Math.max(getComponentCostPerBaseUnit(batch), 0)
  );
}

function getSuggestedPrices(costPerUnit: number, pumpType: string | null) {
  return getSuggestedProductPrices(costPerUnit, pumpType);
}

export async function loadProductPriceReview(
  client: DbClient,
  options?: { productId?: number },
): Promise<ProductPriceReviewSnapshot> {
  const products = await client.products.findMany({
    where: {
      ...(options?.productId ? { id: options.productId } : {}),
      OR: [{ is_active: true }, { is_active: null }],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    include: {
      categories: true,
      product_units: {
        where: { is_sellable: true },
        orderBy: { id: "asc" },
      },
      product_cost_references: {
        where: {
          is_active: true,
          effective_date: { lte: new Date() },
        },
        orderBy: [{ effective_date: "desc" }, { id: "desc" }],
        take: 1,
        include: {
          suppliers: {
            select: { supplier_name: true },
          },
        },
      },
      stock_batches: {
        where: {
          qty_remaining: { gt: 0 },
          item_role: "MAIN",
        },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        include: {
          purchases: {
            select: {
              id: true,
              supplier_invoice: true,
              created_at: true,
            },
          },
          component_stock_batches: {
            where: {
              qty_remaining: { gt: 0 },
              item_role: "COMPONENT",
            },
            select: {
              qty_in: true,
              qty_remaining: true,
              cost_price: true,
            },
          },
        },
      },
    },
  });

  const items: ProductPriceReviewItem[] = [];
  const referenceItems: ProductCostReferenceItem[] = [];
  let unitsNeedingReview = 0;
  let totalRetailGap = 0;
  let totalCustomerGap = 0;

  for (const product of products) {
    const activeBatches = product.stock_batches as ReviewBatch[];
    const latestReference = (product.product_cost_references?.[0] ||
      null) as LatestReference | null;

    let highestBatch: ReviewBatch | null = null;
    let lowestBatch: ReviewBatch | null = null;

    for (const batch of activeBatches) {
      const cost = getEffectiveBatchCost(batch);

      if (!highestBatch || cost > getEffectiveBatchCost(highestBatch)) {
        highestBatch = batch;
      }

      if (!lowestBatch || cost < getEffectiveBatchCost(lowestBatch)) {
        lowestBatch = batch;
      }
    }

    const highestActiveCost = highestBatch
      ? getEffectiveBatchCost(highestBatch)
      : 0;
    const outgoingCost = lowestBatch ? getEffectiveBatchCost(lowestBatch) : 0;
    const supplierCost = latestReference
      ? Math.max(toNumber(latestReference.cost_amount), 0)
      : 0;
    const productFallback = Math.max(toNumber(product.cost_price), 0);

    const effectiveReferenceCost = Math.max(
      highestActiveCost,
      supplierCost,
      productFallback,
    );

    const effectiveReferenceSource =
      supplierCost > 0 && supplierCost >= highestActiveCost && supplierCost >= productFallback
        ? "SUPPLIER_CURRENT_COST"
        : highestActiveCost > 0 && highestActiveCost >= productFallback
          ? "ACTIVE_BATCH_HIGHEST_HPP"
          : "PRODUCT_COST_FALLBACK";

    const baseReference: ProductCostReferenceItem = {
      product_id: product.id,
      sku: product.sku,
      name: product.name,
      category_name: product.categories?.name || null,
      pump_type: normalizeProductType(product.pump_type),
      stock: roundMoney(toNumber(product.stock)),
      outgoing_cost_base: roundMoney(outgoingCost),
      highest_active_batch_cost_base: roundMoney(highestActiveCost),
      latest_supplier_cost_base: roundMoney(supplierCost),
      effective_reference_cost_base: roundMoney(effectiveReferenceCost),
      effective_reference_source: effectiveReferenceSource,
      active_batch_count: activeBatches.length,
      supplier_reference_id: latestReference?.id || null,
      supplier_id: latestReference?.supplier_id || null,
      supplier_name: latestReference?.suppliers?.supplier_name || null,
      supplier_reference_source: latestReference?.source || null,
      supplier_reference_date:
        latestReference?.effective_date?.toISOString() || null,
      supplier_reference_notes: latestReference?.notes || null,
    };

    referenceItems.push(baseReference);

    if (effectiveReferenceCost <= 0 || product.product_units.length === 0) {
      continue;
    }

    const units: ProductPriceReviewUnit[] = [];

    for (const unit of product.product_units) {
      const conversionQty = Math.max(toNumber(unit.conversion_qty), 0);
      if (conversionQty <= 0) continue;

      const costPerUnit = effectiveReferenceCost * conversionQty;
      const suggested = getSuggestedPrices(
        costPerUnit,
        normalizeProductType(product.pump_type),
      );
      const currentSelling = Math.max(toNumber(unit.selling_price), 0);
      const storedCustomer = Math.max(toNumber(unit.customer_price), 0);
      const customerFollowsRetail = storedCustomer <= 0;
      const effectiveCustomer = customerFollowsRetail
        ? currentSelling
        : storedCustomer;

      const needsSellingUpdate =
        suggested.sellingPrice > 0 && currentSelling < suggested.sellingPrice;
      const needsCustomerUpdate =
        !customerFollowsRetail &&
        suggested.customerPrice > 0 &&
        effectiveCustomer < suggested.customerPrice;

      if (!needsSellingUpdate && !needsCustomerUpdate) continue;

      const sellingGap = needsSellingUpdate
        ? suggested.sellingPrice - currentSelling
        : 0;
      const customerGap = needsCustomerUpdate
        ? suggested.customerPrice - effectiveCustomer
        : 0;

      totalRetailGap += sellingGap;
      totalCustomerGap += customerGap;
      unitsNeedingReview += 1;

      units.push({
        product_unit_id: unit.id,
        unit_name: String(unit.unit_name || "").toUpperCase(),
        conversion_qty: roundMoney(conversionQty),
        cost_per_unit: roundMoney(costPerUnit),
        current_selling_price: roundMoney(currentSelling),
        current_customer_price: roundMoney(effectiveCustomer),
        customer_follows_retail: customerFollowsRetail,
        suggested_selling_price: roundMoney(suggested.sellingPrice),
        suggested_customer_price: roundMoney(suggested.customerPrice),
        selling_price_gap: roundMoney(sellingGap),
        customer_price_gap: roundMoney(customerGap),
        needs_selling_update: needsSellingUpdate,
        needs_customer_update: needsCustomerUpdate,
      });
    }

    if (units.length === 0) continue;

    const selectedReferenceBatch =
      effectiveReferenceSource === "ACTIVE_BATCH_HIGHEST_HPP"
        ? highestBatch
        : highestBatch;

    items.push({
      ...baseReference,
      reference_cost_base: roundMoney(effectiveReferenceCost),
      reference_source: effectiveReferenceSource,
      reference_batch_id: selectedReferenceBatch?.id || null,
      reference_purchase_id:
        selectedReferenceBatch?.purchases?.id ||
        selectedReferenceBatch?.purchase_id ||
        null,
      reference_supplier_invoice:
        selectedReferenceBatch?.purchases?.supplier_invoice || null,
      reference_purchase_date:
        selectedReferenceBatch?.purchases?.created_at?.toISOString() ||
        selectedReferenceBatch?.created_at?.toISOString() ||
        null,
      maximum_price_gap: Math.max(
        ...units.map((unit) =>
          Math.max(unit.selling_price_gap, unit.customer_price_gap),
        ),
      ),
      units,
    });
  }

  items.sort(
    (left, right) =>
      right.maximum_price_gap - left.maximum_price_gap ||
      left.name.localeCompare(right.name, "id"),
  );

  referenceItems.sort((left, right) =>
    left.name.localeCompare(right.name, "id"),
  );

  return {
    generated_at: new Date().toISOString(),
    review_method: "HIGHEST_ACTIVE_OR_SUPPLIER_COST",
    total_products_reviewed: products.length,
    products_needing_review: items.length,
    units_needing_review: unitsNeedingReview,
    total_retail_gap: roundMoney(totalRetailGap),
    total_customer_gap: roundMoney(totalCustomerGap),
    items,
    reference_items: referenceItems,
  };
}
