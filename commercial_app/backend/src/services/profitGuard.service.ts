import { Prisma, PrismaClient } from "@prisma/client";
import {
  getProfitGuardMinimum,
  normalizeProductType,
} from "../config/businessRules";
import { applyIncludedComponentSetHpp } from "./saleComponentSetHpp.service";

type DbClient = PrismaClient | Prisma.TransactionClient;

type BatchCostState = Map<
  number,
  {
    remainingStock: number;
    fallbackCost: number;
    batches: Array<{ id: number; remaining: number; cost: number }>;
  }
>;

type EstimatedCostResult = {
  totalCost: number;
  costDataMissing: boolean;
  allocations: Array<{
    stock_batch_id: number;
    product_id: number;
    qty: number;
    cost_price: number;
    total_cost: number;
  }>;
};

export type ProfitGuardInputItem = {
  product_id: number | string;
  unit_name: string;
  qty: number | string;
  unit_price: number | string;
  discount?: number | string | null;
  include_component?: boolean;
  product_component_id?: number | string | null;
};

export type PreparedProfitGuardItem = {
  product_id: number;
  qty: number;
  total_price: number;
  batch_allocations: Array<{
    total_cost: number;
  }>;
  converted_qty?: number | string | null;
  item_role: "MAIN" | "COMPONENT";
  parent_source_index: number | null;
  item_type?: "STOCK" | "SERVICE";
  track_stock?: boolean;
};

export type ProfitGuardLine = {
  product_id: number;
  product_name: string;
  pump_type: string | null;
  qty: number;
  revenue: number;
  fifo_cost: number;
  profit: number;
  margin_percent: number;
  minimum_profit: number;
  shortfall: number;
  rule_code:
    | "SATELIT_MIN_PROFIT"
    | "PUMP_MIN_PROFIT"
    | "MIN_MARGIN_20"
    | "COST_DATA_MISSING";
  rule_label: string;
  status: "SAFE" | "REVIEW" | "LOSS";
};

export type ProfitGuardResult = {
  status: "SAFE" | "REVIEW" | "BLOCKED";
  requires_owner_approval: boolean;
  total_revenue: number;
  total_fifo_cost: number;
  total_profit: number;
  margin_percent: number;
  minimum_profit: number;
  total_shortfall: number;
  lines: ProfitGuardLine[];
};

export class ProfitGuardError extends Error {
  statusCode = 403;
  code = "PROFIT_GUARD_APPROVAL_REQUIRED";
  result: ProfitGuardResult;

  constructor(result: ProfitGuardResult) {
    super(
      result.status === "BLOCKED"
        ? "Transaksi berpotensi rugi dan memerlukan persetujuan OWNER"
        : "Margin transaksi di bawah batas Profit Guard dan memerlukan persetujuan OWNER",
    );

    this.result = result;
  }
}

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getMinimumProfitRule(args: {
  pumpType: string | null;
  qty: number;
  revenue: number;
}) {
  return getProfitGuardMinimum({
    productType: args.pumpType,
    qty: args.qty,
    revenue: args.revenue,
  });
}

async function estimateBatchCost(
  client: DbClient,
  product: {
    id: number;
    name: string;
    stock: Prisma.Decimal | number | string | null;
    cost_price: Prisma.Decimal | number | string | null;
    batch_strategy: string;
    item_type?: string | null;
    track_stock?: boolean | null;
  },
  requiredQty: number,
  state?: BatchCostState,
): Promise<EstimatedCostResult> {
  const normalizedQty = Math.max(toNumber(requiredQty), 0);

  if (normalizedQty <= 0) {
    return { totalCost: 0, costDataMissing: false, allocations: [] };
  }

  const isNonStock =
    String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
    product.track_stock === false;

  if (isNonStock) {
    return { totalCost: 0, costDataMissing: false, allocations: [] };
  }

  let inventoryState = state?.get(product.id);

  if (!inventoryState) {
    const fallbackCost = Math.max(toNumber(product.cost_price), 0);
    const batches = await client.stock_batches.findMany({
      where: {
        product_id: product.id,
        qty_remaining: { gt: 0 },
      },
      orderBy:
        product.batch_strategy === "CHEAPEST_FIRST"
          ? [{ cost_price: "asc" }, { created_at: "asc" }, { id: "asc" }]
          : [{ created_at: "asc" }, { id: "asc" }],
      select: {
        id: true,
        qty_remaining: true,
        cost_price: true,
      },
    });

    inventoryState = {
      remainingStock: toNumber(product.stock),
      fallbackCost,
      batches: batches.map((batch) => ({
        id: Number(batch.id),
        remaining: toNumber(batch.qty_remaining),
        cost: Math.max(toNumber(batch.cost_price), 0),
      })),
    };

    state?.set(product.id, inventoryState);
  }

  if (inventoryState.remainingStock < normalizedQty) {
    throw new Error(`Stok ${product.name} tidak mencukupi`);
  }

  let remaining = normalizedQty;
  let totalCost = 0;
  let costDataMissing = false;
  const allocations: EstimatedCostResult["allocations"] = [];

  for (const batch of inventoryState.batches) {
    if (remaining <= 0) break;

    const used = Math.min(batch.remaining, remaining);

    if (used <= 0) continue;

    const effectiveCost =
      batch.cost > 0 ? batch.cost : inventoryState.fallbackCost;

    if (effectiveCost <= 0) {
      costDataMissing = true;
    }

    const usedCost = used * Math.max(effectiveCost, 0);
    totalCost += usedCost;
    allocations.push({
      stock_batch_id: batch.id,
      product_id: product.id,
      qty: used,
      cost_price: Math.max(effectiveCost, 0),
      total_cost: roundMoney(usedCost),
    });
    batch.remaining -= used;
    remaining -= used;
  }

  if (remaining > 0.000001) {
    throw new Error(`Stok batch ${product.name} tidak mencukupi`);
  }

  inventoryState.remainingStock -= normalizedQty;

  return {
    totalCost: roundMoney(totalCost),
    costDataMissing,
    allocations,
  };
}

function finalizeProfitGuard(
  rawLines: Array<{
    product_id: number;
    product_name: string;
    pump_type: string | null;
    qty: number;
    revenue: number;
    fifo_cost: number;
    cost_data_missing?: boolean;
  }>,
  invoiceDiscount: number,
): ProfitGuardResult {
  const subtotal = rawLines.reduce(
    (sum, line) => sum + Math.max(toNumber(line.revenue), 0),
    0,
  );

  const normalizedDiscount = Math.min(
    Math.max(toNumber(invoiceDiscount), 0),
    subtotal,
  );

  const lines = rawLines.map((rawLine) => {
    const allocatedDiscount =
      subtotal > 0
        ? normalizedDiscount * (Math.max(rawLine.revenue, 0) / subtotal)
        : 0;

    const revenue = Math.max(rawLine.revenue - allocatedDiscount, 0);
    const fifoCost = Math.max(rawLine.fifo_cost, 0);
    const profit = revenue - fifoCost;
    const marginPercent = revenue > 0 ? (profit / revenue) * 100 : 0;
    const standardRule = getMinimumProfitRule({
      pumpType: rawLine.pump_type,
      qty: rawLine.qty,
      revenue,
    });
    const rule = rawLine.cost_data_missing
      ? {
          minimumProfit: standardRule.minimumProfit,
          ruleCode: "COST_DATA_MISSING" as const,
          ruleLabel: "HPP FIFO/produk belum tersedia; OWNER wajib memeriksa HPP",
        }
      : standardRule;
    const shortfall = Math.max(rule.minimumProfit - profit, 0);

    return {
      product_id: rawLine.product_id,
      product_name: rawLine.product_name,
      pump_type: rawLine.pump_type,
      qty: roundMoney(rawLine.qty),
      revenue: roundMoney(revenue),
      fifo_cost: roundMoney(fifoCost),
      profit: roundMoney(profit),
      margin_percent: roundMoney(marginPercent),
      minimum_profit: roundMoney(rule.minimumProfit),
      shortfall: roundMoney(shortfall),
      rule_code: rule.ruleCode,
      rule_label: rule.ruleLabel,
      status: profit < 0
        ? ("LOSS" as const)
        : rawLine.cost_data_missing || shortfall > 0
        ? ("REVIEW" as const)
        : ("SAFE" as const),
    };
  });

  const totalRevenue = lines.reduce((sum, line) => sum + line.revenue, 0);
  const totalFifoCost = lines.reduce((sum, line) => sum + line.fifo_cost, 0);
  const totalProfit = totalRevenue - totalFifoCost;
  const minimumProfit = lines.reduce(
    (sum, line) => sum + line.minimum_profit,
    0,
  );
  const totalShortfall = Math.max(minimumProfit - totalProfit, 0);
  const hasLoss = lines.some((line) => line.status === "LOSS") || totalProfit < 0;
  const hasReview = lines.some((line) => line.status === "REVIEW");

  return {
    status: hasLoss ? "BLOCKED" : hasReview ? "REVIEW" : "SAFE",
    requires_owner_approval: hasLoss || hasReview,
    total_revenue: roundMoney(totalRevenue),
    total_fifo_cost: roundMoney(totalFifoCost),
    total_profit: roundMoney(totalProfit),
    margin_percent: roundMoney(
      totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0,
    ),
    minimum_profit: roundMoney(minimumProfit),
    total_shortfall: roundMoney(totalShortfall),
    lines,
  };
}

export async function evaluateSaleProfitGuardPreview(
  client: DbClient,
  args: {
    items: ProfitGuardInputItem[];
    discount?: number | string | null;
  },
): Promise<ProfitGuardResult> {
  if (!Array.isArray(args.items) || args.items.length === 0) {
    throw new Error("Item transaksi wajib diisi");
  }

  const batchCostState: BatchCostState = new Map();

  const rawLines: Array<{
    product_id: number;
    product_name: string;
    pump_type: string | null;
    qty: number;
    revenue: number;
    fifo_cost: number;
    cost_data_missing?: boolean;
  }> = [];

  for (const rawItem of args.items) {
    const productId = Number(rawItem.product_id || 0);
    const product = await client.products.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        stock: true,
        cost_price: true,
        batch_strategy: true,
        pump_type: true,
        item_type: true,
        track_stock: true,
      },
    });

    if (!product) {
      throw new Error("Product not found");
    }

    const productUnit = await client.product_units.findFirst({
      where: {
        product_id: product.id,
        unit_name: String(rawItem.unit_name || "").trim(),
        is_sellable: true,
      },
      select: {
        id: true,
        conversion_qty: true,
      },
    });

    if (!productUnit) {
      throw new Error(
        `Satuan ${String(rawItem.unit_name || "")} untuk ${product.name} tidak dapat dijual`,
      );
    }

    const qty = toNumber(rawItem.qty);
    const conversionQty = toNumber(productUnit.conversion_qty);
    const convertedQty = qty * conversionQty;
    const revenue = qty * toNumber(rawItem.unit_price) - toNumber(rawItem.discount);

    if (qty <= 0 || convertedQty <= 0 || revenue < 0) {
      throw new Error(`Harga, diskon, atau qty ${product.name} tidak valid`);
    }

    const mainCostResult = await estimateBatchCost(
      client,
      product,
      convertedQty,
      batchCostState,
    );
    let fifoCost = mainCostResult.totalCost;
    let costDataMissing = mainCostResult.costDataMissing;

    if (rawItem.include_component) {
      const requestedRelationId = Number(rawItem.product_component_id || 0);
      const relation = await client.product_components.findFirst({
        where: {
          ...(requestedRelationId > 0 ? { id: requestedRelationId } : {}),
          parent_product_id: product.id,
          is_active: true,
        },
        include: {
          component_product: {
            include: {
              product_units: true,
            },
          },
        },
      });

      if (!relation?.component_product) {
        throw new Error(`Konfigurasi komponen untuk ${product.name} tidak ditemukan`);
      }

      const componentProduct = relation.component_product;
      const componentUnit =
        componentProduct.product_units.find(
          (unit) =>
            String(unit.unit_name || "").toUpperCase() ===
            String(componentProduct.base_unit || "").toUpperCase(),
        ) ||
        componentProduct.product_units.find(
          (unit) => String(unit.unit_name || "").toUpperCase() === "PCS",
        ) ||
        componentProduct.product_units[0];

      if (!componentUnit) {
        throw new Error(`Satuan komponen ${componentProduct.name} tidak ditemukan`);
      }

      const componentQty = qty * toNumber(relation.quantity || 1);
      const componentConvertedQty =
        componentQty * toNumber(componentUnit.conversion_qty || 1);

      const physicalComponentCostResult = await estimateBatchCost(
        client,
        componentProduct,
        componentConvertedQty,
        batchCostState,
      );

      const componentAllocations = relation.included_on_purchase
        ? await applyIncludedComponentSetHpp(client, {
            physicalAllocations: physicalComponentCostResult.allocations,
            mainBatchAllocations: mainCostResult.allocations,
            productComponentId: relation.id,
            componentProductId: componentProduct.id,
            componentConvertedQty,
          })
        : physicalComponentCostResult.allocations;

      const effectiveComponentCost = componentAllocations.reduce(
        (sum, allocation) => sum + toNumber(allocation.total_cost),
        0,
      );

      fifoCost += effectiveComponentCost;
      costDataMissing =
        costDataMissing || physicalComponentCostResult.costDataMissing;
    }

    rawLines.push({
      product_id: product.id,
      product_name: product.name,
      pump_type: normalizeProductType(product.pump_type),
      qty,
      revenue,
      fifo_cost: fifoCost,
      cost_data_missing: costDataMissing,
    });
  }

  return finalizeProfitGuard(rawLines, toNumber(args.discount));
}

export async function evaluatePreparedSaleProfitGuard(
  client: DbClient,
  items: PreparedProfitGuardItem[],
  invoiceDiscount: number,
): Promise<ProfitGuardResult> {
  const productIds = Array.from(
    new Set(items.map((item) => item.product_id)),
  );

  const products = await client.products.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      name: true,
      pump_type: true,
      cost_price: true,
      item_type: true,
      track_stock: true,
    },
  });

  const productMap = new Map(products.map((product) => [product.id, product]));

  const resolvePreparedCost = (item: PreparedProfitGuardItem) => {
    const allocatedCost = item.batch_allocations.reduce(
      (sum, allocation) => sum + toNumber(allocation.total_cost),
      0,
    );

    if (allocatedCost > 0) {
      return { cost: allocatedCost, costDataMissing: false };
    }

    const product = productMap.get(item.product_id);
    const isNonStock =
      String(product?.item_type || item.item_type || "STOCK").toUpperCase() ===
        "SERVICE" ||
      product?.track_stock === false ||
      item.track_stock === false;

    if (isNonStock) {
      return { cost: 0, costDataMissing: false };
    }

    const fallbackUnitCost = Math.max(toNumber(product?.cost_price), 0);
    const convertedQty = Math.max(
      toNumber(item.converted_qty ?? item.qty),
      0,
    );

    if (fallbackUnitCost > 0 && convertedQty > 0) {
      return {
        cost: fallbackUnitCost * convertedQty,
        costDataMissing: false,
      };
    }

    return { cost: 0, costDataMissing: true };
  };

  const rawLines = items
    .map((item, sourceIndex) => ({ item, sourceIndex }))
    .filter(({ item }) => item.item_role === "MAIN")
    .map(({ item, sourceIndex }) => {
      const product = productMap.get(item.product_id);
      const mainCostResult = resolvePreparedCost(item);

      const componentCostResult = items
        .filter(
          (candidate) =>
            candidate.item_role === "COMPONENT" &&
            candidate.parent_source_index === sourceIndex,
        )
        .reduce(
          (acc, component) => {
            const resolved = resolvePreparedCost(component);

            return {
              cost: acc.cost + resolved.cost,
              costDataMissing:
                acc.costDataMissing || resolved.costDataMissing,
            };
          },
          { cost: 0, costDataMissing: false },
        );

      return {
        product_id: item.product_id,
        product_name: product?.name || `Produk #${item.product_id}`,
        pump_type: normalizeProductType(product?.pump_type),
        qty: toNumber(item.qty),
        revenue: toNumber(item.total_price),
        fifo_cost: mainCostResult.cost + componentCostResult.cost,
        cost_data_missing:
          mainCostResult.costDataMissing ||
          componentCostResult.costDataMissing,
      };
    });

  return finalizeProfitGuard(rawLines, invoiceDiscount);
}

export function sanitizeProfitGuardForStaff(result: ProfitGuardResult) {
  return {
    status: result.status,
    requires_owner_approval: result.requires_owner_approval,
    violating_items: result.lines
      .filter((line) => line.status !== "SAFE")
      .map((line) => ({
        product_id: line.product_id,
        product_name: line.product_name,
        rule_label: line.rule_label,
        status: line.status,
      })),
  };
}
