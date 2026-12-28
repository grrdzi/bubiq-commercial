import { assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { assertNoLegacyMarkupPayload, CommercialLegacyMarkupError } from "../services/commercialInputPolicy.service";
import { PaymentIdempotencyError, reservePaymentRequest, completePaymentRequest } from "../services/paymentIdempotency.service";
import { identifyMutationRequest } from "../services/mutationIdempotency.service";
import { createActivityLog } from "../utils/activityLog";
import {
  cancelPendingThrForExchange,
  createExchangeThrAdjustment,
  resolveHistoricalSaleItemRewardSnapshot,
  syncThrCashReserveForSale,
} from "../services/thr.service";
import {
  getCashSourceLabel,
  isBusinessBankMethod,
  normalizeCashSource,
  recordFinancialEntry,
} from "../services/financialLedger.service";
import { resolveProductReward } from "../services/productReward.service";
import { getSaleInvoicePrefix } from "../services/saleInvoice.service";
import {
  deductSaleStock,
  type PreparedSaleItem,
} from "../services/saleStockDeduction.service";
import {
  createQuarantineRecord,
  resolveStockDestination,
  type QuarantineMetadata,
  type StockDestination,
} from "../services/quarantine.service";
import {
  resolveComponentBaseUnit,
  resolveComponentRulesForProduct,
  resolveSelectedComponentRules,
} from "../services/componentRule.service";

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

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
  const today = getJakartaTodayDate();

  const cashSession = await tx.cash_sessions.findFirst({
    where: {
      session_date: today,
      status: "OPEN",
    },
  });

  if (!cashSession) {
    throw new Error("Cash session hari ini belum dibuka");
  }

  return cashSession;
}

function generateExchangeNumber(totalThisYear: number) {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  const runningNumber = String(totalThisYear + 1).padStart(4, "0");

  return `EX/${year}/${month}/${day}/${runningNumber}`;
}

function toNumber(value: unknown) {
  return Number(value || 0);
}

type PreparedExchangeNewItem = {
  product_id: number;
  product_unit_id: number | null;
  qty: number;
  unit_price: number;
  total: number;
  converted_qty: number;
  item_role: "MAIN" | "COMPONENT";
  parent_source_index: number | null;
  product_component_id: number | null;
  reward_amount_per_unit: number;
  reward_source: string;
  batch_allocations: {
    stock_batch_id: number;
    product_id: number;
    qty: number;
    cost_price: number;
    total_cost: number;
  }[];
};

async function prepareExchangeNewItemStock(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    unitName?: string | null;
    qty: number;
    unitPrice: number;
    lineTotal?: number | null;
    userId: number | null;
    exchangeNumber: string;
    itemRole: "MAIN" | "COMPONENT";
    parentSourceIndex: number | null;
    productComponentId: number | null;
  },
): Promise<PreparedExchangeNewItem> {
  const product = await tx.products.findUnique({
    where: {
      id: args.productId,
    },
    include: {
      product_units: true,
      product_classification: {
        select: {
          reward_enabled: true,
          reward_amount: true,
        },
      },
    },
  });

  if (!product) {
    throw new Error("Produk pengganti tidak ditemukan");
  }

  const rewardSnapshot =
    args.itemRole === "MAIN"
      ? resolveProductReward(product)
      : { amount_per_unit: 0, source: "NONE" as const };

  const requestedUnitName = String(args.unitName || "").trim();

  const productUnit = requestedUnitName
    ? product.product_units.find((unit) => unit.unit_name === requestedUnitName)
    : product.product_units.find(
        (unit) =>
          String(unit.unit_name || "").toUpperCase() ===
          String(product.base_unit || "").toUpperCase(),
      ) ||
      product.product_units.find(
        (unit) => String(unit.unit_name || "").toUpperCase() === "PCS",
      ) ||
      product.product_units[0];

  if (!productUnit) {
    throw new Error(`Unit produk ${product.name} tidak ditemukan`);
  }

  const qty = Number(args.qty || 0);

  if (qty <= 0) {
    throw new Error("Qty barang pengganti harus lebih dari 0");
  }

  const convertedQty = qty * Number(productUnit.conversion_qty || 1);
  const unitPrice =
    args.itemRole === "COMPONENT" ? 0 : Number(args.unitPrice || 0);

  const requestedLineTotal = Number(args.lineTotal);
  const hasExplicitLineTotal =
    args.itemRole !== "COMPONENT" &&
    args.lineTotal !== null &&
    args.lineTotal !== undefined &&
    Number.isFinite(requestedLineTotal) &&
    requestedLineTotal >= 0;

  // Total baris menjadi sumber kebenaran agar qty bonus tetap bisa memiliki
  // nilai tukar exact walaupun total / qty menghasilkan harga per unit pecahan.
  const total = hasExplicitLineTotal
    ? Math.round(requestedLineTotal * 100) / 100
    : Math.round(qty * unitPrice * 100) / 100;

  const isNonStock =
    String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
    product.track_stock === false;
  const oldStock = Number(product.stock || 0);
  const afterStock = isNonStock ? oldStock : oldStock - convertedQty;
  const batchAllocations: PreparedExchangeNewItem["batch_allocations"] = [];

  if (!isNonStock) {
    if (oldStock < convertedQty) {
      throw new Error(`Stok ${product.name} tidak cukup`);
    }

    await tx.products.update({
      where: {
        id: product.id,
      },
      data: {
        stock: {
          decrement: convertedQty,
        },
      },
    });

    let remainingToDeduct = convertedQty;

    const batchOrderBy =
      product.batch_strategy === "CHEAPEST_FIRST"
        ? [
            { cost_price: "asc" as const },
            { created_at: "asc" as const },
          ]
        : [{ created_at: "asc" as const }];

    const batches = await tx.stock_batches.findMany({
      where: {
        product_id: product.id,
        qty_remaining: { gt: 0 },
      },
      orderBy: batchOrderBy,
    });

    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;

      const batchRemaining = Number(batch.qty_remaining || 0);
      const deductQty = Math.min(batchRemaining, remainingToDeduct);

      batchAllocations.push({
        stock_batch_id: batch.id,
        product_id: product.id,
        qty: deductQty,
        cost_price: Number(batch.cost_price || 0),
        total_cost: deductQty * Number(batch.cost_price || 0),
      });

      await tx.stock_batches.update({
        where: { id: batch.id },
        data: {
          qty_remaining: { decrement: deductQty },
        },
      });

      remainingToDeduct -= deductQty;
    }

    if (remainingToDeduct > 0) {
      throw new Error(`Batch stok ${product.name} tidak cukup`);
    }

    await tx.stock_movements.create({
      data: {
        product_id: product.id,
        user_id: args.userId,
        reference_type:
          args.itemRole === "COMPONENT"
            ? "EXCHANGE_NEW_COMPONENT"
            : "EXCHANGE_NEW",
        reference_id: product.id,
        movement_type: "OUT",
        qty: convertedQty,
        before_stock: oldStock,
        after_stock: afterStock,
        notes:
          args.itemRole === "COMPONENT"
            ? `Exchange new component ${args.exchangeNumber}`
            : `Exchange new item ${args.exchangeNumber}`,
      },
    });
  }

  return {
    product_id: product.id,
    product_unit_id: productUnit.id,
    qty,
    unit_price: unitPrice,
    total,
    converted_qty: convertedQty,
    item_role: args.itemRole,
    parent_source_index: args.parentSourceIndex,
    product_component_id: args.productComponentId,
    reward_amount_per_unit: rewardSnapshot.amount_per_unit,
    reward_source: rewardSnapshot.source,
    batch_allocations: batchAllocations,
  };
}

function isComponentSaleItemRecord(item: { item_role?: string | null; parent_sale_item_id?: unknown }) {
  return (
    String(item.item_role || "").toUpperCase() === "COMPONENT" ||
    Number(item.parent_sale_item_id || 0) > 0
  );
}

function isComponentExchangeNewItemRecord(item: {
  item_role?: string | null;
  parent_exchange_new_item_id?: unknown;
}) {
  return (
    String(item.item_role || "").toUpperCase() === "COMPONENT" ||
    Number(item.parent_exchange_new_item_id || 0) > 0
  );
}

type ExchangeReturnSourceType = "SALE_ITEM" | "EXCHANGE_NEW_ITEM";

function getExchangeReturnSource(rawItem: Record<string, unknown>) {
  const explicitType = String(rawItem.source_type || "").toUpperCase();
  const exchangeNewItemId = Number(rawItem.exchange_new_item_id || 0);

  if (explicitType === "EXCHANGE_NEW_ITEM" || exchangeNewItemId > 0) {
    return {
      sourceType: "EXCHANGE_NEW_ITEM" as ExchangeReturnSourceType,
      sourceId: exchangeNewItemId || Number(rawItem.source_id || 0),
    };
  }

  return {
    sourceType: "SALE_ITEM" as ExchangeReturnSourceType,
    sourceId: Number(rawItem.sale_item_id || rawItem.source_id || 0),
  };
}

function getRemainingSaleItemQtyForExchange(
  item: ExchangeSaleItemLike,
) {
  return Math.max(
    0,
    toNumber(item.qty) -
      getReturnedQtyForExchangeValue(item) -
      getExchangedQtyForExchangeValue(item),
  );
}


type ExchangeSaleItemLike = {
  id: number;
  group_name?: string | null;
  item_role?: string | null;
  parent_sale_item_id?: number | null;
  qty?: unknown;
  total_price?: unknown;
  unit_price?: unknown;
  return_items?: {
    qty?: unknown;
    total?: unknown;
  }[];
  exchange_return_items?: {
    qty?: unknown;
    total?: unknown;
  }[];
};

function getReturnedQtyForExchangeValue(item: ExchangeSaleItemLike) {
  return (item.return_items || []).reduce(
    (sum, returnedItem) => sum + toNumber(returnedItem.qty),
    0,
  );
}

function getReturnedValueForExchangeValue(item: ExchangeSaleItemLike) {
  return (item.return_items || []).reduce(
    (sum, returnedItem) => sum + toNumber(returnedItem.total),
    0,
  );
}

function getExchangedQtyForExchangeValue(item: ExchangeSaleItemLike) {
  return (item.exchange_return_items || []).reduce(
    (sum, returnedItem) => sum + toNumber(returnedItem.qty),
    0,
  );
}

function getExchangedValueForExchangeValue(item: ExchangeSaleItemLike) {
  return (item.exchange_return_items || []).reduce(
    (sum, returnedItem) => sum + toNumber(returnedItem.total),
    0,
  );
}

function getPackageKeyForExchangeValue(item: ExchangeSaleItemLike) {
  const groupName = String(item.group_name || "").trim();

  return groupName ? `GROUP:${groupName}` : `ITEM:${item.id}`;
}

function getEffectiveExchangePriceForSaleItem(
  saleItems: ExchangeSaleItemLike[],
  targetSaleItemId: number,
) {
  const targetItem = saleItems.find((item) => item.id === targetSaleItemId);

  if (!targetItem) return 0;

  const packageKey = getPackageKeyForExchangeValue(targetItem);

  const activeItems = saleItems
    .map((item) => {
      const remainingQty = Math.max(
        0,
        toNumber(item.qty) -
          getReturnedQtyForExchangeValue(item) -
          getExchangedQtyForExchangeValue(item),
      );

      const remainingAllocatedValue = Math.max(
        0,
        toNumber(item.total_price) -
          getReturnedValueForExchangeValue(item) -
          getExchangedValueForExchangeValue(item),
      );

      return {
        item,
        packageKey: getPackageKeyForExchangeValue(item),
        remainingQty,
        remainingAllocatedValue,
      };
    })
    .filter((item) => item.remainingQty > 0);

  const targetMeta = activeItems.find(
    (item) => item.item.id === targetSaleItemId,
  );

  if (!targetMeta) return toNumber(targetItem.unit_price);

  const isPackageGroup = packageKey.startsWith("GROUP:");

  if (!isPackageGroup) {
    return targetMeta.remainingQty > 0
      ? targetMeta.remainingAllocatedValue / targetMeta.remainingQty
      : toNumber(targetItem.unit_price);
  }

  const groupSaleItems = saleItems.filter(
    (item) => getPackageKeyForExchangeValue(item) === packageKey,
  );

  const groupActiveItems = activeItems.filter(
    (item) => item.packageKey === packageKey,
  );

  const groupOriginalValue = groupSaleItems.reduce(
    (sum, item) => sum + toNumber(item.total_price),
    0,
  );

  const groupReturnedValue = groupSaleItems.reduce(
    (sum, item) =>
      sum +
      getReturnedValueForExchangeValue(item) +
      getExchangedValueForExchangeValue(item),
    0,
  );

  const groupActiveValue = Math.max(
    0,
    groupOriginalValue - groupReturnedValue,
  );

  const groupActiveAllocatedValue = groupActiveItems.reduce(
    (sum, item) => sum + item.remainingAllocatedValue,
    0,
  );

  const activeItemCount = Math.max(groupActiveItems.length, 1);

  const activeShare =
    groupActiveAllocatedValue > 0
      ? targetMeta.remainingAllocatedValue / groupActiveAllocatedValue
      : 1 / activeItemCount;

  const targetActiveValue = groupActiveValue * activeShare;

  return targetMeta.remainingQty > 0
    ? targetActiveValue / targetMeta.remainingQty
    : toNumber(targetItem.unit_price);
}



function roundLegacyMoney(value: unknown) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function normalizeLegacyText(value: unknown, maxLength = 255) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function generateLegacyExchangeNumber(totalThisYear: number) {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const runningNumber = String(totalThisYear + 1).padStart(4, "0");

  return `LEX/${year}/${month}/${day}/${runningNumber}`;
}

type LegacyPreparedReturnItem = {
  product_id: number | null;
  product_name: string;
  qty: number;
  original_price: number;
  credit_amount: number;
  carrying_value: number;
  condition_note: string | null;
};

async function prepareLegacyReplacementItems(
  tx: Prisma.TransactionClient,
  args: {
    rawItems: unknown[];
    userId: number | null;
    invoiceNumber: string;
  },
): Promise<PreparedSaleItem[]> {
  const preparedItems: PreparedSaleItem[] = [];

  for (const rawValue of args.rawItems) {
    const rawItem = rawValue as Record<string, unknown>;
    const productId = Number(rawItem.product_id || 0);

    const product = await tx.products.findUnique({
      where: { id: productId },
      include: {
        product_units: true,
        product_classification: {
          select: {
            reward_enabled: true,
            reward_amount: true,
          },
        },
      },
    });

    if (!product || product.is_active === false) {
      throw new Error("Produk pengganti tidak ditemukan atau sedang nonaktif");
    }

    const requestedUnitName = normalizeLegacyText(rawItem.unit_name, 50);
    const productUnit =
      product.product_units.find(
        (unit) =>
          unit.is_sellable !== false &&
          String(unit.unit_name || "").toUpperCase() ===
            requestedUnitName.toUpperCase(),
      ) ||
      product.product_units.find(
        (unit) =>
          unit.is_sellable !== false &&
          String(unit.unit_name || "").toUpperCase() ===
            String(product.base_unit || "").toUpperCase(),
      ) ||
      product.product_units.find((unit) => unit.is_sellable !== false);

    if (!productUnit) {
      throw new Error(`Satuan jual ${product.name} tidak ditemukan`);
    }

    const isServiceProduct =
      String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
      product.track_stock === false;
    const qty = isServiceProduct ? 1 : Number(rawItem.qty || 0);
    const conversionQty = isServiceProduct
      ? 1
      : Number(productUnit.conversion_qty || 0);
    const unitPrice = Number(rawItem.unit_price || 0);
    const totalPrice = roundLegacyMoney(qty * unitPrice);

    if (
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(conversionQty) ||
      conversionQty <= 0
    ) {
      throw new Error(`Qty ${product.name} tidak valid`);
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error(`Harga ${product.name} tidak valid`);
    }

    const convertedQty = qty * conversionQty;
    const batchAllocations = await deductSaleStock(tx, {
      productId: product.id,
      convertedQty,
      userId: args.userId,
      invoiceNumber: args.invoiceNumber,
    });
    const rewardSnapshot = isServiceProduct
      ? { amount_per_unit: 0, source: "NONE" }
      : resolveProductReward(product);
    const parentSourceIndex = preparedItems.length;

    preparedItems.push({
      product_id: product.id,
      product_unit_id: productUnit.id,
      qty,
      unit_price: unitPrice,
      discount: 0,
      total_price: totalPrice,
      converted_qty: convertedQty,
      group_name: null,
      batch_allocations: batchAllocations,
      item_role: "MAIN",
      parent_source_index: null,
      product_component_id: null,
      classification_component_rule_id: null,
      component_sale_mode_snapshot: null,
      component_price_mode_snapshot: null,
      component_print_mode_snapshot: null,
      component_name_snapshot: null,
      reward_amount_per_unit: Number(rewardSnapshot.amount_per_unit || 0),
      reward_source: String(rewardSnapshot.source || "NONE"),
      item_type: isServiceProduct ? "SERVICE" : "STOCK",
      track_stock: !isServiceProduct,
    });

    const componentRules = isServiceProduct
      ? []
      : await resolveComponentRulesForProduct(tx, product.id);
    const selectedComponents = resolveSelectedComponentRules({
      rules: componentRules,
      selections: rawItem.component_selections,
      legacyIncludeComponent: rawItem.include_component,
      legacyProductComponentId: rawItem.product_component_id,
    });

    for (const selectedComponent of selectedComponents) {
      const componentProduct = selectedComponent.component_product;
      const componentUnit = resolveComponentBaseUnit(selectedComponent);

      if (
        !componentProduct ||
        componentProduct.is_active === false ||
        !componentUnit
      ) {
        throw new Error(`Komponen ${product.name} tidak dapat diproses`);
      }

      const componentQty =
        qty * Number(selectedComponent.quantity || 1);
      const componentConvertedQty =
        componentQty * Number(componentUnit.conversion_qty || 1);
      const componentUnitPrice = Number(
        selectedComponent.selected_unit_price || 0,
      );
      const componentTotalPrice = roundLegacyMoney(
        componentQty * componentUnitPrice,
      );
      const componentBatchAllocations = await deductSaleStock(tx, {
        productId: componentProduct.id,
        convertedQty: componentConvertedQty,
        userId: args.userId,
        invoiceNumber: args.invoiceNumber,
      });

      preparedItems.push({
        product_id: componentProduct.id,
        product_unit_id: componentUnit.id,
        qty: componentQty,
        unit_price: componentUnitPrice,
        discount: 0,
        total_price: componentTotalPrice,
        converted_qty: componentConvertedQty,
        group_name: null,
        batch_allocations: componentBatchAllocations,
        item_role: "COMPONENT",
        parent_source_index: parentSourceIndex,
        product_component_id:
          selectedComponent.product_component_id,
        classification_component_rule_id:
          selectedComponent.classification_component_rule_id,
        component_sale_mode_snapshot: selectedComponent.sale_mode,
        component_price_mode_snapshot: selectedComponent.price_mode,
        component_print_mode_snapshot: selectedComponent.print_mode,
        component_name_snapshot:
          selectedComponent.print_label || componentProduct.name,
        reward_amount_per_unit: 0,
        reward_source: "NONE",
        item_type: "STOCK",
        track_stock: true,
      });
    }
  }

  return preparedItems;
}

export const listLegacyExchanges = async (_req: Request, res: Response) => {
  try {
    const records = await (prisma as any).legacy_exchange_transactions.findMany({
      orderBy: {
        created_at: "desc",
      },
      include: {
        customer: true,
        return_items: {
          include: {
            product: true,
          },
        },
        replacement_sale: {
          include: {
            sale_items: {
              include: {
                products: true,
                product_units: true,
              },
            },
          },
        },
      },
    });

    return res.json(records);
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({
      message: error?.message || "Riwayat legacy exchange gagal dimuat",
    });
  }
};


const ACTIVE_LEGACY_QUARANTINE_STATUSES = ["QUARANTINE", "REPAIR"];
const FINAL_LEGACY_QUARANTINE_STATUSES = [
  "READY_FOR_RESALE",
  "SUPPLIER_RETURN",
  "WRITTEN_OFF",
];

type LegacyQuarantineResolutionAction =
  | "SUPPLIER_RETURN"
  | "REPAIR"
  | "READY_FOR_RESALE"
  | "WRITTEN_OFF";

function normalizeLegacyResolutionAction(
  value: unknown,
): LegacyQuarantineResolutionAction | null {
  const normalized = String(value || "").trim().toUpperCase();

  return [
    "SUPPLIER_RETURN",
    "REPAIR",
    "READY_FOR_RESALE",
    "WRITTEN_OFF",
  ].includes(normalized)
    ? (normalized as LegacyQuarantineResolutionAction)
    : null;
}

async function syncLegacyExchangeQuarantineStatus(
  tx: Prisma.TransactionClient,
  legacyExchangeId: number,
) {
  const delegate = (tx as any).legacy_exchange_return_items;
  const items = await delegate.findMany({
    where: { legacy_exchange_id: legacyExchangeId },
    select: { inventory_status: true },
  });

  const statuses = items.map((item: { inventory_status: string }) =>
    String(item.inventory_status || "QUARANTINE").toUpperCase(),
  );

  let quarantineStatus = "RESOLVED";

  if (statuses.length === 0 || statuses.includes("QUARANTINE")) {
    quarantineStatus = "QUARANTINE";
  } else if (statuses.includes("REPAIR")) {
    quarantineStatus = "REPAIR";
  } else if (statuses.every((status: string) => status === statuses[0])) {
    quarantineStatus = statuses[0];
  }

  await (tx as any).legacy_exchange_transactions.update({
    where: { id: legacyExchangeId },
    data: { quarantine_status: quarantineStatus },
  });

  return quarantineStatus;
}

function createLegacySupplierReturnNumber(itemId: number) {
  const now = new Date();
  const jakarta = new Date(now.getTime() + JAKARTA_OFFSET_MS);
  const year = jakarta.getUTCFullYear();
  const month = String(jakarta.getUTCMonth() + 1).padStart(2, "0");
  const day = String(jakarta.getUTCDate()).padStart(2, "0");

  return `SRL/${year}/${month}/${day}/${String(itemId).padStart(5, "0")}`;
}

export const listLegacyQuarantineItems = async (
  req: Request,
  res: Response,
) => {
  try {
    const requestedStatus = String(req.query.status || "ALL")
      .trim()
      .toUpperCase();

    const where =
      requestedStatus === "ALL"
        ? undefined
        : requestedStatus === "ACTIVE"
          ? { inventory_status: { in: ACTIVE_LEGACY_QUARANTINE_STATUSES } }
          : { inventory_status: requestedStatus };

    const items = await (prisma as any).legacy_exchange_return_items.findMany({
      where,
      orderBy: [{ resolved_at: "desc" }, { created_at: "desc" }],
      include: {
        product: true,
        legacy_exchange: {
          include: {
            customer: true,
            replacement_sale: {
              select: {
                id: true,
                invoice_number: true,
                customer_name: true,
                created_at: true,
              },
            },
          },
        },
      },
    });

    const supplierReturnIds = items
      .filter(
        (item: any) =>
          item.resolution_reference_type === "SUPPLIER_RETURN" &&
          Number(item.resolution_reference_id || 0) > 0,
      )
      .map((item: any) => Number(item.resolution_reference_id));

    const supplierReturns = supplierReturnIds.length
      ? await prisma.supplier_returns.findMany({
          where: { id: { in: supplierReturnIds } },
          include: { suppliers: true },
        })
      : [];

    const supplierReturnMap = new Map(
      supplierReturns.map((record) => [record.id, record]),
    );

    return res.json({
      items: items.map((item: any) => ({
        ...item,
        supplier_return:
          item.resolution_reference_type === "SUPPLIER_RETURN"
            ? supplierReturnMap.get(Number(item.resolution_reference_id)) || null
            : null,
      })),
      summary: {
        total: items.length,
        active: items.filter((item: any) =>
          ACTIVE_LEGACY_QUARANTINE_STATUSES.includes(
            String(item.inventory_status || "").toUpperCase(),
          ),
        ).length,
        quarantine: items.filter(
          (item: any) => item.inventory_status === "QUARANTINE",
        ).length,
        repair: items.filter((item: any) => item.inventory_status === "REPAIR")
          .length,
        resolved: items.filter((item: any) =>
          FINAL_LEGACY_QUARANTINE_STATUSES.includes(
            String(item.inventory_status || "").toUpperCase(),
          ),
        ).length,
        carrying_value: items.reduce(
          (sum: number, item: any) => sum + Number(item.carrying_value || 0),
          0,
        ),
        recovery_value: items.reduce(
          (sum: number, item: any) => sum + Number(item.recovery_value || 0),
          0,
        ),
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Stok karantina Legacy Exchange gagal dimuat",
    });
  }
};

export const resolveLegacyQuarantineItem = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const itemId = Number(req.params.itemId);
    const action = normalizeLegacyResolutionAction(req.body?.action);
    const resolutionNote = normalizeLegacyText(
      req.body?.resolution_note,
      2000,
    );

    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ message: "ID barang karantina tidak valid" });
    }

    if (!action) {
      return res.status(400).json({ message: "Aksi penyelesaian tidak valid" });
    }

    if (action === "WRITTEN_OFF" && !resolutionNote) {
      return res.status(400).json({ message: "Alasan write-off wajib diisi" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const delegate = (tx as any).legacy_exchange_return_items;
      const item = await delegate.findUnique({
        where: { id: itemId },
        include: {
          product: true,
          legacy_exchange: {
            include: {
              customer: true,
              replacement_sale: true,
            },
          },
        },
      });

      if (!item) {
        throw new Error("Barang karantina tidak ditemukan");
      }

      const currentStatus = String(item.inventory_status || "").toUpperCase();

      if (!ACTIVE_LEGACY_QUARANTINE_STATUSES.includes(currentStatus)) {
        throw new Error(
          `Barang sudah diselesaikan dengan status ${currentStatus}`,
        );
      }

      if (action === "REPAIR" && currentStatus === "REPAIR") {
        throw new Error("Barang sudah berada dalam proses perbaikan");
      }

      const qty = Number(item.qty || 0);
      const carryingValue = Number(item.carrying_value || 0);
      const requestedRecoveryValue = Number(req.body?.recovery_value);
      const recoveryValue =
        action === "WRITTEN_OFF"
          ? 0
          : Number.isFinite(requestedRecoveryValue) && requestedRecoveryValue >= 0
            ? requestedRecoveryValue
            : carryingValue;

      if (qty <= 0) {
        throw new Error("Qty barang karantina tidak valid");
      }

      let referenceType: string | null = null;
      let referenceId: number | null = null;
      let resolvedAt: Date | null = new Date();
      let responseMessage = "Barang karantina berhasil diselesaikan";

      if (action === "REPAIR") {
        resolvedAt = null;
        responseMessage = "Barang dipindahkan ke status proses perbaikan";
      }

      if (action === "SUPPLIER_RETURN") {
        const supplierId = Number(req.body?.supplier_id || 0);
        const supplierResolution = String(
          req.body?.supplier_resolution || "CREDIT_NOTE",
        )
          .trim()
          .toUpperCase();

        if (!item.product_id || !item.product) {
          throw new Error(
            "Produk lama harus dihubungkan ke katalog sebelum diretur ke supplier",
          );
        }

        if (!supplierId) {
          throw new Error("Supplier wajib dipilih");
        }

        if (!["CREDIT_NOTE", "REPLACEMENT"].includes(supplierResolution)) {
          throw new Error("Hasil retur supplier tidak valid");
        }

        const supplier = await tx.suppliers.findUnique({
          where: { id: supplierId },
        });

        if (!supplier) {
          throw new Error("Supplier tidak ditemukan");
        }

        const returnNumber = createLegacySupplierReturnNumber(item.id);
        const existingSupplierReturn = await tx.supplier_returns.findUnique({
          where: { return_number: returnNumber },
        });

        if (existingSupplierReturn) {
          throw new Error(
            `Retur supplier untuk barang ini sudah pernah dibuat: ${returnNumber}`,
          );
        }

        const supplierReturn = await tx.supplier_returns.create({
          data: {
            supplier_id: supplierId,
            return_number: returnNumber,
            total_return: recoveryValue,
            resolution_type: supplierResolution,
            status: "RESOLVED",
            notes:
              resolutionNote ||
              `Retur penuh barang Legacy Exchange ${item.legacy_exchange.exchange_number}`,
            created_by: user?.id || null,
            resolved_at: new Date(),
          },
        });

        const supplierReturnItem = await tx.supplier_return_items.create({
          data: {
            supplier_return_id: supplierReturn.id,
            product_id: item.product_id,
            qty,
            total: recoveryValue,
            reason:
              item.condition_note ||
              `Retur Legacy Exchange ${item.legacy_exchange.exchange_number}`,
          },
        });

        await tx.supplier_return_batches.create({
          data: {
            supplier_return_item_id: supplierReturnItem.id,
            stock_batch_id: null,
            purchase_item_id: null,
            product_id: item.product_id,
            qty,
            cost_price: qty > 0 ? recoveryValue / qty : 0,
            total_cost: recoveryValue,
          },
        });

        if (supplierResolution === "REPLACEMENT") {
          if (item.product.track_stock === false || item.product.item_type === "SERVICE") {
            throw new Error("Produk non-stok tidak dapat menerima unit pengganti");
          }

          const beforeStock = Number(item.product.stock || 0);
          const afterStock = beforeStock + qty;
          const replacementBatch = await tx.stock_batches.create({
            data: {
              product_id: item.product_id,
              supplier_id: supplierId,
              purchase_id: null,
              purchase_item_id: null,
              qty_in: qty,
              qty_remaining: qty,
              cost_price: qty > 0 ? recoveryValue / qty : 0,
              item_role: "MAIN",
            },
          });

          await tx.products.update({
            where: { id: item.product_id },
            data: { stock: afterStock },
          });

          await tx.stock_movements.create({
            data: {
              product_id: item.product_id,
              user_id: user?.id || null,
              reference_type: "LEGACY_SUPPLIER_REPLACEMENT",
              reference_id: supplierReturn.id,
              movement_type: "IN",
              qty,
              before_stock: beforeStock,
              after_stock: afterStock,
              notes:
                `Unit pengganti supplier ${returnNumber}; batch #${replacementBatch.id}`,
            },
          });
        }

        referenceType = "SUPPLIER_RETURN";
        referenceId = supplierReturn.id;
        responseMessage =
          supplierResolution === "REPLACEMENT"
            ? "Retur supplier selesai dan unit pengganti masuk stok"
            : "Retur supplier penuh berhasil dicatat";
      }

      if (action === "READY_FOR_RESALE") {
        if (!item.product_id || !item.product) {
          throw new Error(
            "Produk lama harus dihubungkan ke katalog sebelum masuk stok jual",
          );
        }

        if (item.product.track_stock === false || item.product.item_type === "SERVICE") {
          throw new Error("Produk non-stok tidak dapat dimasukkan ke stok jual");
        }

        const beforeStock = Number(item.product.stock || 0);
        const afterStock = beforeStock + qty;
        const stockBatch = await tx.stock_batches.create({
          data: {
            product_id: item.product_id,
            supplier_id: null,
            purchase_id: null,
            purchase_item_id: null,
            qty_in: qty,
            qty_remaining: qty,
            cost_price: qty > 0 ? recoveryValue / qty : 0,
            item_role: "MAIN",
          },
        });

        await tx.products.update({
          where: { id: item.product_id },
          data: { stock: afterStock },
        });

        await tx.stock_movements.create({
          data: {
            product_id: item.product_id,
            user_id: user?.id || null,
            reference_type: "LEGACY_QUARANTINE_RELEASE",
            reference_id: item.id,
            movement_type: "IN",
            qty,
            before_stock: beforeStock,
            after_stock: afterStock,
            notes:
              `Barang Legacy Exchange siap dijual; batch #${stockBatch.id}`,
          },
        });

        referenceType = "STOCK_BATCH";
        referenceId = stockBatch.id;
        responseMessage = "Barang karantina berhasil dimasukkan ke stok jual";
      }

      const updatedItem = await delegate.update({
        where: { id: item.id },
        data: {
          inventory_status: action,
          recovery_value: recoveryValue,
          resolution_note: resolutionNote || null,
          resolution_reference_type: referenceType,
          resolution_reference_id: referenceId,
          resolved_by: user?.id || null,
          resolved_at: resolvedAt,
        },
      });

      const parentStatus = await syncLegacyExchangeQuarantineStatus(
        tx,
        item.legacy_exchange_id,
      );

      await tx.activity_logs.create({
        data: {
          user_id: user?.id || null,
          action: `RESOLVE_LEGACY_QUARANTINE_${action}`,
          description:
            `${item.product_name} (${qty}) dari ${item.legacy_exchange.exchange_number} ` +
            `diubah dari ${currentStatus} menjadi ${action}. ` +
            `Nilai pemulihan ${recoveryValue}.`,
          reference_type: "LEGACY_QUARANTINE_ITEM",
          reference_id: item.id,
        },
      });

      return {
        message: responseMessage,
        item: updatedItem,
        parent_status: parentStatus,
        resolution_reference: referenceType
          ? { type: referenceType, id: referenceId }
          : null,
      };
    });

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message:
        error instanceof Error
          ? error.message
          : "Barang karantina gagal diselesaikan",
    });
  }
};

export const createLegacyExchange = async (req: Request, res: Response) => {
  try {
    // Commercial: reject alternate markup fields before entering any mutation.
    assertNoLegacyMarkupPayload(req.body);
    const user = (req as any).user;
    const {
      customer_id,
      customer_name,
      legacy_purchase_date,
      legacy_invoice_reference,
      return_items,
      new_items,
      payment_method,
      refund_method,
      cash_source,
      notes,
    } = req.body || {};

    const result = await prisma.$transaction(async (tx) => {
      if (!Array.isArray(return_items) || return_items.length === 0) {
        throw new Error("Barang lama yang diterima wajib diisi");
      }

      if (!Array.isArray(new_items) || new_items.length === 0) {
        throw new Error("Barang pengganti wajib diisi");
      }

      let customerRecord: {
        id: number;
        customer_name: string;
      } | null = null;

      if (Number(customer_id || 0) > 0) {
        customerRecord = await tx.customers.findUnique({
          where: { id: Number(customer_id) },
          select: {
            id: true,
            customer_name: true,
          },
        });

        if (!customerRecord) {
          throw new Error("Customer tidak ditemukan");
        }
      }

      const finalCustomerName =
        customerRecord?.customer_name ||
        normalizeLegacyText(customer_name, 255) ||
        "Umum";

      const preparedReturnItems: LegacyPreparedReturnItem[] =
        return_items.map((rawValue: unknown, index: number) => {
          const rawItem = rawValue as Record<string, unknown>;
          const productId = Number(rawItem.product_id || 0) || null;
          const productName = normalizeLegacyText(
            rawItem.product_name,
            255,
          );
          const qty = Number(rawItem.qty || 0);
          const originalPrice = roundLegacyMoney(rawItem.original_price);
          const creditAmount = roundLegacyMoney(rawItem.credit_amount);
          const carryingValue =
            rawItem.carrying_value === null ||
            rawItem.carrying_value === undefined ||
            rawItem.carrying_value === ""
              ? creditAmount
              : roundLegacyMoney(rawItem.carrying_value);

          if (!productName) {
            throw new Error(
              `Nama barang lama pada baris ${index + 1} wajib diisi`,
            );
          }

          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error(
              `Qty barang lama ${productName} harus lebih dari 0`,
            );
          }

          if (
            !Number.isFinite(creditAmount) ||
            creditAmount <= 0 ||
            !Number.isFinite(carryingValue) ||
            carryingValue < 0
          ) {
            throw new Error(
              `Nilai kredit barang lama ${productName} tidak valid`,
            );
          }

          return {
            product_id: productId,
            product_name: productName,
            qty,
            original_price: originalPrice,
            credit_amount: creditAmount,
            carrying_value: carryingValue,
            condition_note:
              normalizeLegacyText(rawItem.condition_note, 1000) || null,
          };
        });

      for (const returnItem of preparedReturnItems) {
        if (!returnItem.product_id) continue;

        const product = await tx.products.findUnique({
          where: { id: returnItem.product_id },
          select: {
            id: true,
            name: true,
          },
        });

        if (!product) {
          throw new Error(
            `Produk referensi ${returnItem.product_name} tidak ditemukan`,
          );
        }
      }

      const now = new Date();
      const year = now.getFullYear();
      const startOfYear = new Date(year, 0, 1, 0, 0, 0);
      const endOfYear = new Date(year + 1, 0, 1, 0, 0, 0);
      const totalLegacyThisYear =
        await (tx as any).legacy_exchange_transactions.count({
          where: {
            created_at: {
              gte: startOfYear,
              lt: endOfYear,
            },
          },
        });
      const exchangeNumber = generateLegacyExchangeNumber(
        totalLegacyThisYear,
      );

      const totalSalesThisYear = await tx.sales.count({
        where: {
          created_at: {
            gte: startOfYear,
            lt: endOfYear,
          },
        },
      });
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      const runningNumber = String(totalSalesThisYear + 1).padStart(4, "0");
      const invoicePrefix = await getSaleInvoicePrefix(tx);
      const invoiceNumber =
        `${invoicePrefix}/${year}/${month}/${day}/${runningNumber}`;

      const preparedSaleItems = await prepareLegacyReplacementItems(tx, {
        rawItems: new_items,
        userId: user?.id || null,
        invoiceNumber,
      });

      const tradeInCredit = roundLegacyMoney(
        preparedReturnItems.reduce(
          (sum, item) => sum + item.credit_amount,
          0,
        ),
      );
      const replacementTotal = roundLegacyMoney(
        preparedSaleItems.reduce(
          (sum, item) => sum + Number(item.total_price || 0),
          0,
        ),
      );
      const differenceAmount = roundLegacyMoney(
        replacementTotal - tradeInCredit,
      );
      const settlementType =
        differenceAmount > 0
          ? "ADDITIONAL_PAYMENT"
          : differenceAmount < 0
            ? "REFUND"
            : "EVEN";
      const normalizedPaymentMethod = String(
        payment_method || "",
      ).toUpperCase();
      const normalizedRefundMethod = String(
        refund_method || "",
      ).toUpperCase();
      const normalizedCashSource = normalizeCashSource(
        cash_source,
        "CASH_STORAGE",
      );

      if (replacementTotal <= 0) {
        throw new Error("Total barang pengganti harus lebih dari 0");
      }

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        !["CASH", "TRANSFER", "QRIS", "DEBIT"].includes(
          normalizedPaymentMethod,
        )
      ) {
        throw new Error("Metode pembayaran tambahan tidak valid");
      }

      if (
        settlementType === "REFUND" &&
        !["CASH", "TRANSFER"].includes(normalizedRefundMethod)
      ) {
        throw new Error("Metode refund tidak valid");
      }

      const saleHeader = await tx.sales.create({
        data: {
          invoice_number: invoiceNumber,
          user_id: user?.id || null,
          customer_id: customerRecord?.id || null,
          customer_name: finalCustomerName,
          payment_method: "LEGACY_EXCHANGE",
          transaction_type: "LEGACY_EXCHANGE",
          payment_status: "PAID",
          settled_at: now,
          subtotal: replacementTotal,
          discount: 0,
          grand_total: replacementTotal,
          paid_amount: replacementTotal,
          remaining_amount: 0,
          change_amount: 0,
          actual_payment_target: replacementTotal,
          pass_through_total: 0,
          product_thr_disabled: true,
          product_thr_disable_reason:
            "THR dinonaktifkan pada Legacy Exchange; pembelian asal terjadi sebelum Bubiq.",
        },
      });

      const createdSaleItemIds: number[] = [];

      for (
        let index = 0;
        index < preparedSaleItems.length;
        index += 1
      ) {
        const item = preparedSaleItems[index];
        const parentSaleItemId =
          item.parent_source_index !== null
            ? createdSaleItemIds[item.parent_source_index] || null
            : null;

        const createdItem = await tx.sale_items.create({
          data: {
            sale_id: saleHeader.id,
            product_id: item.product_id,
            product_unit_id: item.product_unit_id,
            qty: item.qty,
            unit_price: item.unit_price,
            discount: item.discount,
            total_price: item.total_price,
            converted_qty: item.converted_qty,
            group_name: item.group_name,
            parent_sale_item_id: parentSaleItemId,
            product_component_id: item.product_component_id,
            classification_component_rule_id:
              item.classification_component_rule_id,
            component_sale_mode_snapshot:
              item.component_sale_mode_snapshot,
            component_price_mode_snapshot:
              item.component_price_mode_snapshot,
            component_print_mode_snapshot:
              item.component_print_mode_snapshot,
            component_name_snapshot:
              item.component_name_snapshot,
            item_role: item.item_role,
            reward_amount_per_unit:
              item.reward_amount_per_unit,
            reward_source: item.reward_source,
          },
        });

        createdSaleItemIds[index] = createdItem.id;

        for (const batch of item.batch_allocations) {
          await tx.sale_item_batches.create({
            data: {
              sale_item_id: createdItem.id,
              stock_batch_id: batch.stock_batch_id,
              product_id: batch.product_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              total_cost: batch.total_cost,
            },
          });
        }
      }

      await tx.customer_payments.create({
        data: {
          sale_id: saleHeader.id,
          payment_amount: tradeInCredit,
          payment_method: "TRADE_IN_CREDIT",
          notes: `Kredit barang lama Legacy Exchange ${exchangeNumber}`,
          created_by: user?.id || null,
        },
      });

      if (differenceAmount > 0) {
        await tx.customer_payments.create({
          data: {
            sale_id: saleHeader.id,
            payment_amount: differenceAmount,
            payment_method: normalizedPaymentMethod,
            notes: `Tambah bayar Legacy Exchange ${exchangeNumber}`,
            created_by: user?.id || null,
          },
        });
      } else if (differenceAmount < 0) {
        await tx.customer_payments.create({
          data: {
            sale_id: saleHeader.id,
            payment_amount: differenceAmount,
            payment_method: `REFUND_${normalizedRefundMethod}`,
            notes: `Refund Legacy Exchange ${exchangeNumber}`,
            created_by: user?.id || null,
          },
        });
      }

      const legacyExchange =
        await (tx as any).legacy_exchange_transactions.create({
          data: {
            exchange_number: exchangeNumber,
            replacement_sale_id: saleHeader.id,
            customer_id: customerRecord?.id || null,
            legacy_purchase_date: legacy_purchase_date
              ? new Date(legacy_purchase_date)
              : null,
            legacy_invoice_reference:
              normalizeLegacyText(
                legacy_invoice_reference,
                150,
              ) || null,
            trade_in_credit: tradeInCredit,
            replacement_total: replacementTotal,
            difference_amount: differenceAmount,
            settlement_type: settlementType,
            payment_method:
              settlementType === "ADDITIONAL_PAYMENT"
                ? normalizedPaymentMethod
                : null,
            refund_method:
              settlementType === "REFUND"
                ? normalizedRefundMethod
                : null,
            cash_source:
              (
                settlementType === "ADDITIONAL_PAYMENT" &&
                normalizedPaymentMethod === "CASH"
              ) ||
              (
                settlementType === "REFUND" &&
                normalizedRefundMethod === "CASH"
              )
                ? normalizedCashSource
                : null,
            quarantine_status: "QUARANTINE",
            notes: normalizeLegacyText(notes, 2000) || null,
            created_by: user?.id || null,
            return_items: {
              create: preparedReturnItems.map((item) => ({
                product_id: item.product_id,
                product_name: item.product_name,
                qty: item.qty,
                original_price: item.original_price,
                credit_amount: item.credit_amount,
                carrying_value: item.carrying_value,
                condition_note: item.condition_note,
                inventory_status: "QUARANTINE",
              })),
            },
          },
        });

      const settlementAmount = Math.abs(differenceAmount);

      if (differenceAmount > 0) {
        if (normalizedPaymentMethod === "CASH") {
          if (normalizedCashSource === "CASH_DRAWER") {
            const cashSession = await getOpenCashSession(tx);

            await tx.cash_entries.create({
              data: {
                cash_session_id: cashSession.id,
                entry_type: "IN",
                category: "LEGACY_EXCHANGE_ADD",
                amount: settlementAmount,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: `Tambah bayar ${exchangeNumber}`,
                reference_type: "LEGACY_EXCHANGE",
                reference_id: legacyExchange.id,
                created_by: user?.id || null,
              },
            });
          } else {
            await recordFinancialEntry(tx, {
              accountCode: "CASH_STORAGE",
              direction: "IN",
              category: "LEGACY_EXCHANGE_ADD",
              amount: settlementAmount,
              referenceType: "LEGACY_EXCHANGE",
              referenceId: legacyExchange.id,
              description: `Tambah bayar ${exchangeNumber} ke Kas Simpanan`,
              createdBy: user?.id || null,
            });
          }
        } else if (isBusinessBankMethod(normalizedPaymentMethod)) {
          await recordFinancialEntry(tx, {
            accountCode: "BUSINESS_BANK",
            direction: "IN",
            category: "LEGACY_EXCHANGE_ADD",
            amount: settlementAmount,
            referenceType: "LEGACY_EXCHANGE",
            referenceId: legacyExchange.id,
            description: `Tambah bayar ${exchangeNumber} via ${normalizedPaymentMethod}`,
            createdBy: user?.id || null,
          });
        }
      }

      if (differenceAmount < 0) {
        if (normalizedRefundMethod === "CASH") {
          if (normalizedCashSource === "CASH_DRAWER") {
            const cashSession = await getOpenCashSession(tx);

            await tx.cash_entries.create({
              data: {
                cash_session_id: cashSession.id,
                entry_type: "OUT",
                category: "LEGACY_EXCHANGE_REFUND",
                amount: settlementAmount,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: `Refund ${exchangeNumber}`,
                reference_type: "LEGACY_EXCHANGE",
                reference_id: legacyExchange.id,
                created_by: user?.id || null,
              },
            });
          } else {
            await recordFinancialEntry(tx, {
              accountCode: "CASH_STORAGE",
              direction: "OUT",
              category: "LEGACY_EXCHANGE_REFUND",
              amount: settlementAmount,
              referenceType: "LEGACY_EXCHANGE",
              referenceId: legacyExchange.id,
              description: `Refund ${exchangeNumber} dari Kas Simpanan`,
              createdBy: user?.id || null,
              allowNegativeBalance: false,
            });
          }
        } else if (isBusinessBankMethod(normalizedRefundMethod)) {
          await recordFinancialEntry(tx, {
            accountCode: "BUSINESS_BANK",
            direction: "OUT",
            category: "LEGACY_EXCHANGE_REFUND",
            amount: settlementAmount,
            referenceType: "LEGACY_EXCHANGE",
            referenceId: legacyExchange.id,
            description: `Refund ${exchangeNumber} via ${normalizedRefundMethod}`,
            createdBy: user?.id || null,
            allowNegativeBalance: false,
          });
        }
      }

      await tx.activity_logs.create({
        data: {
          user_id: user?.id || null,
          action: "CREATE_LEGACY_EXCHANGE",
          description:
            `Legacy Exchange ${exchangeNumber}: kredit barang lama ` +
            `${tradeInCredit}, barang pengganti ${replacementTotal}, ` +
            `selisih ${differenceAmount}. Barang lama masuk karantina.`,
          reference_type: "LEGACY_EXCHANGE",
          reference_id: legacyExchange.id,
        },
      });

      return (tx as any).legacy_exchange_transactions.findUnique({
        where: { id: legacyExchange.id },
        include: {
          customer: true,
          return_items: {
            include: {
              product: true,
            },
          },
          replacement_sale: {
            include: {
              sale_items: {
                include: {
                  products: true,
                  product_units: true,
                  sale_item_batches: true,
                },
              },
              customer_payments: true,
            },
          },
        },
      });
    });

    return res.status(201).json(result);
  } catch (error: any) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error(error);
    return res.status(400).json({
      message: error?.message || "Legacy Exchange gagal disimpan",
    });
  }
};

export const createExchange = async (req: Request, res: Response) => {
  try {
    // Commercial: reject alternate markup fields before entering any mutation.
    assertNoLegacyMarkupPayload(req.body);
    const user = (req as any).user;

    const {
      sale_id,
      return_items,
      new_items,
      payment_method,
      refund_method,
      cash_source,
      notes,
      exchange_settlement_mode = "PAY_NOW",
      manual_difference,
      suggested_difference,
      pricing_mode = "MANUAL",
    } = req.body;

        // BUBIQ_10C2B_IDEMP_createExchange: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SALE_EXCHANGE", Number(sale_id));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      // BUBIQ_10C2A_ROWLOCK_createExchange: serialize operations on the same business record.
      const bubiq10c2aRowId = Number(sale_id);
      if (!Number.isSafeInteger(bubiq10c2aRowId) || bubiq10c2aRowId <= 0) {
        throw new Error("ID transaksi tidak valid");
      }
      await tx.$queryRaw`SELECT id FROM public.sales WHERE id = ${bubiq10c2aRowId} FOR UPDATE`;
      const bubiq10c2bReserved = bubiq10c2bRequest ? await reservePaymentRequest(tx, bubiq10c2bRequest) : null;
      if (bubiq10c2bReserved?.replayed) {
        bubiq10c2bReplayed = true;
        return bubiq10c2bReserved.saved;
      }

      const sale = await tx.sales.findUnique({
        where: {
          id: Number(sale_id),
        },
        include: {
          customers: true,
          sale_items: {
            include: {
              products: true,
              product_units: true,
              sale_item_batches: true,
              return_items: true,
              exchange_return_items: true,
            },
          },
        },
      });

      if (!sale) {
        throw new Error("Invoice asal tidak ditemukan");
      }

      // BUBIQ_10C2A_SALE_STATUS_createExchange: never mutate a voided/cancelled invoice.
      if (["VOID", "CANCELLED"].includes(String(sale.payment_status || "").toUpperCase())) {
        throw new Error("Nota sudah VOID/CANCELLED; retur atau exchange tidak diperbolehkan");
      }

      await assertNoThirdPartyHistoryForMutation(tx, sale.id);

      if (!Array.isArray(return_items) || return_items.length === 0) {
        throw new Error("Barang yang dikembalikan wajib diisi");
      }

      if (!Array.isArray(new_items) || new_items.length === 0) {
        throw new Error("Barang pengganti wajib diisi");
      }

      const selectedReturnSourceKeys = new Set(
        return_items
          .map((rawItem: Record<string, unknown>) => {
            const source = getExchangeReturnSource(rawItem);
            return source.sourceId > 0
              ? `${source.sourceType}:${source.sourceId}`
              : "";
          })
          .filter(Boolean),
      );

      const expandedReturnItems: Array<Record<string, unknown>> = [];

      for (const rawItem of return_items as Array<Record<string, unknown>>) {
        const source = getExchangeReturnSource(rawItem);

        if (source.sourceId <= 0) {
          throw new Error("Sumber barang lama tidak valid");
        }

        const normalizedRawItem: Record<string, unknown> = {
          ...rawItem,
          source_type: source.sourceType,
          source_id: source.sourceId,
          sale_item_id:
            source.sourceType === "SALE_ITEM" ? source.sourceId : null,
          exchange_new_item_id:
            source.sourceType === "EXCHANGE_NEW_ITEM" ? source.sourceId : null,
        };

        expandedReturnItems.push(normalizedRawItem);

        if (source.sourceType === "SALE_ITEM") {
          const parentSaleItem = sale.sale_items.find(
            (item) => item.id === source.sourceId,
          );

          if (!parentSaleItem || isComponentSaleItemRecord(parentSaleItem)) {
            continue;
          }

          const parentQty = Number(parentSaleItem.qty || 0);
          const requestedParentQty = Number(rawItem.qty || 0);
          const returnRatio =
            parentQty > 0 ? requestedParentQty / parentQty : 0;

          if (returnRatio <= 0) continue;

          const componentItems = sale.sale_items.filter(
            (item) =>
              isComponentSaleItemRecord(item) &&
              Number(item.parent_sale_item_id || 0) === source.sourceId &&
              !selectedReturnSourceKeys.has(`SALE_ITEM:${item.id}`),
          );

          for (const componentItem of componentItems) {
            const remainingComponentQty = getRemainingSaleItemQtyForExchange(
              componentItem as ExchangeSaleItemLike,
            );
            const componentQty = Math.min(
              remainingComponentQty,
              Number(componentItem.qty || 0) * returnRatio,
            );

            if (componentQty <= 0) continue;

            expandedReturnItems.push({
              ...normalizedRawItem,
              source_type: "SALE_ITEM",
              source_id: componentItem.id,
              sale_item_id: componentItem.id,
              exchange_new_item_id: null,
              qty: componentQty,
              exchange_price: 0,
              __auto_component: true,
            });
          }

          continue;
        }

        const parentExchangeNewItem = await tx.exchange_new_items.findUnique({
          where: { id: source.sourceId },
          include: { exchange_transactions: true },
        });

        if (!parentExchangeNewItem) {
          throw new Error("Barang hasil exchange sebelumnya tidak ditemukan");
        }

        if (parentExchangeNewItem.exchange_transactions.sale_id !== Number(sale_id)) {
          throw new Error("Barang hasil exchange tidak sesuai dengan invoice asal");
        }

        if (isComponentExchangeNewItemRecord(parentExchangeNewItem)) {
          continue;
        }

        const parentQty = Number(parentExchangeNewItem.qty || 0);
        const requestedParentQty = Number(rawItem.qty || 0);
        const returnRatio =
          parentQty > 0 ? requestedParentQty / parentQty : 0;

        if (returnRatio <= 0) continue;

        const componentItems = await tx.exchange_new_items.findMany({
          where: {
            exchange_id: parentExchangeNewItem.exchange_id,
            parent_exchange_new_item_id: parentExchangeNewItem.id,
          },
        });

        for (const componentItem of componentItems) {
          if (
            selectedReturnSourceKeys.has(
              `EXCHANGE_NEW_ITEM:${componentItem.id}`,
            )
          ) {
            continue;
          }

          const priorComponentReturns = await (tx as any).exchange_return_items.findMany({
            where: { exchange_new_item_id: componentItem.id },
            select: { qty: true },
          });

          const alreadyReturnedQty = (priorComponentReturns || []).reduce(
            (sum: number, returnedItem: any) =>
              sum + Number(returnedItem.qty || 0),
            0,
          );

          const remainingComponentQty = Math.max(
            0,
            Number(componentItem.qty || 0) - alreadyReturnedQty,
          );
          const componentQty = Math.min(
            remainingComponentQty,
            Number(componentItem.qty || 0) * returnRatio,
          );

          if (componentQty <= 0) continue;

          expandedReturnItems.push({
            ...normalizedRawItem,
            source_type: "EXCHANGE_NEW_ITEM",
            source_id: componentItem.id,
            sale_item_id: null,
            exchange_new_item_id: componentItem.id,
            qty: componentQty,
            exchange_price: 0,
            __auto_component: true,
          });
        }
      }

      const now = new Date();
      const year = now.getFullYear();

      const totalExchangeThisYear =
        await tx.exchange_transactions.count({
          where: {
            created_at: {
              gte: new Date(year, 0, 1),
              lt: new Date(year + 1, 0, 1),
            },
          },
        });

      const exchangeNumber = generateExchangeNumber(totalExchangeThisYear);

      let oldTotal = 0;
      let newTotal = 0;

      const returnItemsData: {
        sale_item_id: number | null;
        exchange_new_item_id: number | null;
        product_id: number;
        qty: number;
        unit_price: number;
        total: number;
        reward_amount_per_unit: number;
        reward_source: string;
        stock_destination: StockDestination;
        quarantine_metadata: QuarantineMetadata;
        product_name: string;
        unit_name: string | null;
        converted_qty: number;

        batch_allocations: {
          sale_item_batch_id: number | null;
          exchange_new_item_batch_id: number | null;
          stock_batch_id: number;
          product_id: number;
          qty: number;
          cost_price: number;
          total_cost: number;
        }[];
      }[] = [];

      const newItemsData: PreparedExchangeNewItem[] = [];

      // Barang lama dapat berasal dari penjualan awal ATAU hasil exchange sebelumnya.
      // Keduanya mengembalikan stok/HPP berdasarkan batch sumber asli masing-masing.
      for (const item of expandedReturnItems) {
        const source = getExchangeReturnSource(item);
        const qty = Number(item.qty || 0);
        const quarantineMetadata: QuarantineMetadata = {
          stock_destination: item.stock_destination,
          return_reason_code: item.return_reason_code,
          condition_code: item.condition_code,
          customer_complaint: item.customer_complaint,
          location_note: item.location_note,
          reason_note: item.reason_note || notes,
        };
        const stockDestination = resolveStockDestination(quarantineMetadata);

        if (qty <= 0) {
          throw new Error("Qty barang lama harus lebih dari 0");
        }

        let sourceProductId = 0;
        let sourceQty = 0;
        let sourceConvertedQty = 0;
        let sourceUnitPrice = 0;
        let sourceUnitName: string | null = null;
        let sourceIsComponent = Boolean(item.__auto_component);
        let rewardAmountPerUnit = 0;
        let rewardSource = "NONE";
        let effectiveSaleItemUnitPrice = 0;

        type SourceBatch = {
          id: number;
          stock_batch_id: number;
          qty: unknown;
          cost_price: unknown;
          source_type: ExchangeReturnSourceType;
        };

        let sourceBatches: SourceBatch[] = [];

        if (source.sourceType === "SALE_ITEM") {
          const saleItem = await tx.sale_items.findUnique({
            where: { id: source.sourceId },
            include: {
              products: true,
              product_units: true,
              sale_item_batches: true,
              return_items: true,
              exchange_return_items: true,
            },
          });

          if (!saleItem) {
            throw new Error("Item invoice lama tidak ditemukan");
          }

          if (saleItem.sale_id !== Number(sale_id)) {
            throw new Error("Item tidak sesuai dengan invoice asal");
          }

          const remainingQty = getRemainingSaleItemQtyForExchange(
            saleItem as ExchangeSaleItemLike,
          );

          if (qty - remainingQty > 0.000001) {
            throw new Error(
              `Qty ${saleItem.products?.name || "barang lama"} yang dapat ditukar hanya ${remainingQty}`,
            );
          }

          const rewardSnapshot =
            await resolveHistoricalSaleItemRewardSnapshot(tx, saleItem.id);

          sourceProductId = saleItem.product_id;
          sourceQty = Number(saleItem.qty || 0);
          sourceConvertedQty = Number(saleItem.converted_qty || 0);
          sourceUnitPrice = Number(saleItem.unit_price || 0);
          sourceUnitName = saleItem.product_units?.unit_name || null;
          sourceIsComponent =
            sourceIsComponent || isComponentSaleItemRecord(saleItem);
          rewardAmountPerUnit = Number(rewardSnapshot.amount_per_unit || 0);
          rewardSource = String(rewardSnapshot.source || "NONE");
          effectiveSaleItemUnitPrice = sourceIsComponent
            ? 0
            : getEffectiveExchangePriceForSaleItem(
                sale.sale_items as ExchangeSaleItemLike[],
                saleItem.id,
              );
          sourceBatches = saleItem.sale_item_batches.map((batch) => ({
            id: batch.id,
            stock_batch_id: batch.stock_batch_id,
            qty: batch.qty,
            cost_price: batch.cost_price,
            source_type: "SALE_ITEM" as ExchangeReturnSourceType,
          }));
        } else {
          const exchangeNewItem = await tx.exchange_new_items.findUnique({
            where: { id: source.sourceId },
            include: {
              products: true,
              product_units: true,
              exchange_new_item_batches: true,
              exchange_transactions: true,
            },
          });

          if (!exchangeNewItem) {
            throw new Error("Barang hasil exchange sebelumnya tidak ditemukan");
          }

          if (exchangeNewItem.exchange_transactions.sale_id !== Number(sale_id)) {
            throw new Error("Barang hasil exchange tidak sesuai dengan invoice asal");
          }

          const priorReturns = await (tx as any).exchange_return_items.findMany({
            where: { exchange_new_item_id: exchangeNewItem.id },
            select: { qty: true },
          });
          const alreadyReturnedQty = (priorReturns || []).reduce(
            (sum: number, returnedItem: any) =>
              sum + Number(returnedItem.qty || 0),
            0,
          );
          const remainingQty = Math.max(
            0,
            Number(exchangeNewItem.qty || 0) - alreadyReturnedQty,
          );

          if (qty - remainingQty > 0.000001) {
            throw new Error(
              `Qty ${exchangeNewItem.products?.name || "barang hasil exchange"} yang dapat ditukar hanya ${remainingQty}`,
            );
          }

          sourceProductId = exchangeNewItem.product_id;
          sourceQty = Number(exchangeNewItem.qty || 0);
          sourceConvertedQty = Number(exchangeNewItem.converted_qty || 0);
          sourceUnitPrice = Number(exchangeNewItem.unit_price || 0);
          sourceUnitName = exchangeNewItem.product_units?.unit_name || null;
          sourceIsComponent =
            sourceIsComponent || isComponentExchangeNewItemRecord(exchangeNewItem);
          rewardAmountPerUnit = Number(
            exchangeNewItem.reward_amount_per_unit || 0,
          );
          rewardSource = String(exchangeNewItem.reward_source || "NONE");
          sourceBatches = exchangeNewItem.exchange_new_item_batches.map(
            (batch) => ({
              id: batch.id,
              stock_batch_id: batch.stock_batch_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              source_type: "EXCHANGE_NEW_ITEM" as ExchangeReturnSourceType,
            }),
          );
        }

        if (sourceQty <= 0) {
          throw new Error("Qty sumber exchange tidak valid");
        }

        const convertedQty = (sourceConvertedQty / sourceQty) * qty;
        const unitPrice = sourceIsComponent
          ? 0
          : Number(item.exchange_price || 0) > 0
            ? Number(item.exchange_price)
            : effectiveSaleItemUnitPrice || sourceUnitPrice;
        const total = unitPrice * qty;

        const product = await tx.products.findUnique({
          where: { id: sourceProductId },
        });

        if (!product) {
          throw new Error("Produk lama tidak ditemukan");
        }

        const isNonStock =
          String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
          product.track_stock === false;
        const oldStock = Number(product.stock || 0);
        const newStock = isNonStock ? oldStock : oldStock + convertedQty;

        const returnBatchAllocations: {
          sale_item_batch_id: number | null;
          exchange_new_item_batch_id: number | null;
          stock_batch_id: number;
          product_id: number;
          qty: number;
          cost_price: number;
          total_cost: number;
        }[] = [];

        let remainingBatchQtyToRestore = isNonStock ? 0 : convertedQty;
        const qtyTolerance = 0.000001;

        if (!isNonStock && sourceBatches.length === 0) {
          throw new Error(`Batch sumber ${product.name} tidak ditemukan`);
        }

        for (const batch of sourceBatches) {
          if (remainingBatchQtyToRestore <= qtyTolerance) break;

          let alreadyReturnedFromBatch = 0;

          if (batch.source_type === "SALE_ITEM") {
            const normalReturnAggregate =
              await tx.return_item_batches.aggregate({
                _sum: { qty: true },
                where: { sale_item_batch_id: batch.id },
              });

            const exchangeReturnAggregate =
              await tx.exchange_return_item_batches.aggregate({
                _sum: { qty: true },
                where: { sale_item_batch_id: batch.id },
              });

            alreadyReturnedFromBatch =
              Number(normalReturnAggregate._sum.qty || 0) +
              Number(exchangeReturnAggregate._sum.qty || 0);
          } else {
            const exchangeReturnAggregate =
              await (tx as any).exchange_return_item_batches.aggregate({
                _sum: { qty: true },
                where: { exchange_new_item_batch_id: batch.id },
              });

            alreadyReturnedFromBatch = Number(
              exchangeReturnAggregate?._sum?.qty || 0,
            );
          }

          const remainingReturnableFromBatch = Math.max(
            0,
            Number(batch.qty || 0) - alreadyReturnedFromBatch,
          );

          if (remainingReturnableFromBatch <= qtyTolerance) continue;

          const restoredQty = Math.min(
            remainingReturnableFromBatch,
            remainingBatchQtyToRestore,
          );
          const costPrice = Number(batch.cost_price || 0);

          returnBatchAllocations.push({
            sale_item_batch_id:
              batch.source_type === "SALE_ITEM" ? batch.id : null,
            exchange_new_item_batch_id:
              batch.source_type === "EXCHANGE_NEW_ITEM" ? batch.id : null,
            stock_batch_id: batch.stock_batch_id,
            product_id: product.id,
            qty: restoredQty,
            cost_price: costPrice,
            total_cost: restoredQty * costPrice,
          });

          if (stockDestination === "SELLABLE") {
            await tx.stock_batches.update({
              where: { id: batch.stock_batch_id },
              data: { qty_remaining: { increment: restoredQty } },
            });
          }

          remainingBatchQtyToRestore -= restoredQty;
        }

        if (remainingBatchQtyToRestore > qtyTolerance) {
          throw new Error(
            `Qty batch exchange ${product.name} tidak mencukupi. Sisa yang belum bisa dialokasikan: ${remainingBatchQtyToRestore}`,
          );
        }

        if (!isNonStock && stockDestination === "SELLABLE") {
          await tx.products.update({
            where: { id: product.id },
            data: { stock: { increment: convertedQty } },
          });

          await tx.stock_movements.create({
            data: {
              product_id: product.id,
              user_id: user?.id || null,
              reference_type: "EXCHANGE_RETURN",
              reference_id: sale.id,
              movement_type: "IN",
              qty: convertedQty,
              before_stock: oldStock,
              after_stock: newStock,
              notes: `Exchange return ${exchangeNumber}`,
            },
          });
        }

        oldTotal += total;

        returnItemsData.push({
          sale_item_id:
            source.sourceType === "SALE_ITEM" ? source.sourceId : null,
          exchange_new_item_id:
            source.sourceType === "EXCHANGE_NEW_ITEM" ? source.sourceId : null,
          product_id: product.id,
          qty,
          unit_price: unitPrice,
          total,
          reward_amount_per_unit: rewardAmountPerUnit,
          reward_source: rewardSource,
          stock_destination: stockDestination,
          quarantine_metadata: quarantineMetadata,
          product_name: product.name,
          unit_name: sourceUnitName || product.base_unit || null,
          converted_qty: convertedQty,
          batch_allocations: returnBatchAllocations,
        });
      }

      // Barang baru keluar stok. Produk komponen bawaan seperti control box
      // dibuat otomatis sebagai COMPONENT dengan harga jual 0. HPP/stok tetap jalan.
      for (const item of new_items) {
        const mainSourceIndex = newItemsData.length;

        const preparedMainItem = await prepareExchangeNewItemStock(tx, {
          productId: Number(item.product_id),
          unitName: String(item.unit_name || ""),
          qty: Number(item.qty || 0),
          unitPrice: Number(item.unit_price || 0),
          lineTotal:
            item.line_total === null || item.line_total === undefined
              ? null
              : Number(item.line_total),
          userId: user?.id || null,
          exchangeNumber,
          itemRole: "MAIN",
          parentSourceIndex: null,
          productComponentId: null,
        });

        newItemsData.push(preparedMainItem);
        newTotal += preparedMainItem.total;

        const componentRelations = await tx.product_components.findMany({
          where: {
            parent_product_id: preparedMainItem.product_id,
            is_active: true,
            default_on_sale: true,
          },
          include: {
            component_product: {
              include: {
                product_units: true,
              },
            },
          },
        });

        for (const relation of componentRelations) {
          const componentProduct = relation.component_product;

          if (!componentProduct || componentProduct.is_active === false) {
            continue;
          }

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

          const componentQty =
            preparedMainItem.qty * Number(relation.quantity || 1);

          const preparedComponentItem = await prepareExchangeNewItemStock(tx, {
            productId: componentProduct.id,
            unitName: componentUnit.unit_name,
            qty: componentQty,
            unitPrice: 0,
            lineTotal: 0,
            userId: user?.id || null,
            exchangeNumber,
            itemRole: "COMPONENT",
            parentSourceIndex: mainSourceIndex,
            productComponentId: relation.id,
          });

          newItemsData.push(preparedComponentItem);
        }
      }

      const calculatedSuggestedDifference = newTotal - oldTotal;
      const requestedSuggestedDifference = Number(suggested_difference);

      // Pada mode MANUAL, frontend mengirim referensi harga jual normal sebelum
      // penyesuaian owner. Simpan nilai itu untuk audit; total item baru sendiri
      // sudah memakai line_total final yang exact.
      const suggestedDifference =
        pricing_mode === "MANUAL" &&
        Number.isFinite(requestedSuggestedDifference)
          ? requestedSuggestedDifference
          : calculatedSuggestedDifference;

      const finalDifferenceAmount =
        pricing_mode === "SYSTEM"
          ? calculatedSuggestedDifference
          : Number(manual_difference || 0);

      const differenceAmount =
        Math.round(finalDifferenceAmount * 100) / 100;

      const expectedNewTotal =
        Math.round(Math.max(oldTotal + differenceAmount, 0) * 100) / 100;

      if (
        pricing_mode === "MANUAL" &&
        Math.abs(newTotal - expectedNewTotal) > 0.01
      ) {
        throw new Error(
          `Total final barang pengganti tidak sinkron. Seharusnya ${expectedNewTotal}, saat ini ${newTotal}. Terapkan kembali harga pengganti.`,
        );
      }

      const previousPaidAmount =
        Number(sale.paid_amount || 0);

      const previousRemainingAmount =
        Number(sale.remaining_amount || 0);

      const previousGrandTotal =
        Number(sale.grand_total || 0);

      const isDebtLikeSale =
        sale.payment_status === "DEBT" ||
        sale.payment_status === "PARTIAL" ||
        Number(sale.remaining_amount || 0) > 0;

      const wasPaidSale =
        !isDebtLikeSale &&
        Number(sale.remaining_amount || 0) <= 0 &&
        sale.payment_status === "PAID";

      const newGrandTotal =
         previousGrandTotal + differenceAmount;

      const additionalPayment =
        differenceAmount > 0 &&
        exchange_settlement_mode === "PAY_NOW"
          ? Math.abs(differenceAmount)
          : 0;

      const refundAmount =
        differenceAmount < 0 && !isDebtLikeSale
          ? Math.abs(differenceAmount)
          : 0;

      const rawNewPaidAmount =
        previousPaidAmount +
        additionalPayment -
        refundAmount;

      const newPaidAmount =
        !isDebtLikeSale &&
        exchange_settlement_mode === "PAY_NOW" &&
        differenceAmount > 0
          ? newGrandTotal
          : rawNewPaidAmount;

      const newRemainingAmount =
        Math.max(newGrandTotal - newPaidAmount, 0);

      const newPaymentStatus =
        newRemainingAmount <= 0
          ? "PAID"
          : newPaidAmount > 0
          ? "PARTIAL"
          : "DEBT";

      let settlementType = "EVEN";

      if (differenceAmount > 0) {
        settlementType = "ADDITIONAL_PAYMENT";
      }

      if (differenceAmount < 0) {
        settlementType = isDebtLikeSale
          ? "DEBT_REDUCTION"
          : "REFUND";
      }
      

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        exchange_settlement_mode === "ADD_TO_DEBT"
      ) {
        if (!sale.customer_id) {
          throw new Error(
            "Customer umum wajib langsung melunasi kekurangan exchange",
          );
        }

        const existingOpenExchangeDebt =
          await tx.exchange_transactions.findFirst({
            where: {
              sale_id: sale.id,
              settlement_type: "ADDITIONAL_PAYMENT",
              settlement_status: {
                in: ["UNPAID", "PARTIAL", "OVERDUE"],
              },
            },
            select: {
              exchange_number: true,
            },
          });

        if (existingOpenExchangeDebt) {
          throw new Error(
            `Masih ada tambahan exchange ${existingOpenExchangeDebt.exchange_number} yang belum diselesaikan`,
          );
        }
      }

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        exchange_settlement_mode === "PAY_NOW" &&
        !payment_method
      ) {
        throw new Error("Metode pembayaran tambahan wajib dipilih");
      }

      if (settlementType === "REFUND" && !refund_method) {
        throw new Error("Metode refund wajib dipilih");
      }

      const exchange = await tx.exchange_transactions.create({
        data: {
          exchange_number: exchangeNumber,
          sale_id: sale.id,
          customer_id: sale.customer_id || null,
          old_total: oldTotal,
          new_total: newTotal,
          difference_amount: Math.abs(differenceAmount),
          suggested_difference: suggestedDifference,
          manual_difference: differenceAmount,
          pricing_mode,
          settlement_type: settlementType,
          payment_method:
            settlementType === "ADDITIONAL_PAYMENT" &&
            exchange_settlement_mode === "PAY_NOW"
              ? payment_method || null
              : null,
          refund_method:
            settlementType === "REFUND"
              ? refund_method || null
              : null,
          notes: notes || null,
          created_by: user?.id || null,
          previous_paid_amount: previousPaidAmount,
          previous_remaining_amount: previousRemainingAmount,
          new_remaining_amount: newRemainingAmount,
          previous_grand_total: previousGrandTotal,
          new_grand_total: newGrandTotal,
          exchange_return_items: {
            create: returnItemsData.map((item) => ({
              sale_item_id: item.sale_item_id,
              exchange_new_item_id: item.exchange_new_item_id,
              product_id: item.product_id,
              qty: item.qty,
              unit_price: item.unit_price,
              total: item.total,
            })),
          } as any,
          exchange_settlement_mode,
          settlement_status:
            settlementType === "ADDITIONAL_PAYMENT" &&
            exchange_settlement_mode === "ADD_TO_DEBT"
              ? "UNPAID"
              : "PAID",
          paid_amount:
            settlementType === "ADDITIONAL_PAYMENT" &&
            exchange_settlement_mode === "PAY_NOW"
              ? Math.abs(differenceAmount)
              : 0,
          remaining_amount:
            settlementType === "ADDITIONAL_PAYMENT" &&
            exchange_settlement_mode === "ADD_TO_DEBT"
              ? Math.abs(differenceAmount)
              : 0,
          due_date:
            settlementType === "ADDITIONAL_PAYMENT" &&
            exchange_settlement_mode === "ADD_TO_DEBT" &&
            req.body.due_date
              ? new Date(req.body.due_date)
              : null,
          exchange_new_items: {
            create: newItemsData.map((item) => ({
              product_id: item.product_id,
              product_unit_id: item.product_unit_id,
              qty: item.qty,
              unit_price: item.unit_price,
              total: item.total,
              converted_qty: item.converted_qty,
              item_role: item.item_role,
              product_component_id: item.product_component_id,
              reward_amount_per_unit: item.reward_amount_per_unit,
              reward_source: item.reward_source,
            })),
          },
        },
        include: {
          sales: true,
          customers: true,
          exchange_return_items: {
            include: {
              products: true,
              sale_items: true,
              exchange_return_item_batches: true,
            },
          },
          exchange_new_items: {
            include: {
              products: true,
              product_units: true,
            },
          },
        },
      });

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        exchange_settlement_mode === "ADD_TO_DEBT"
      ) {
        if (!sale.customer_id) {
          throw new Error(
            "Tambah ke piutang wajib menggunakan customer terdaftar"
          );
        }

        await tx.sales.update({
          where: {
            id: sale.id,
          },
          data: {
            paid_amount: previousPaidAmount,
            remaining_amount: newRemainingAmount,
            payment_status: newPaymentStatus,
            settled_at: null,
          },
        });
      }

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        exchange_settlement_mode === "PAY_NOW"
      ) {
        await tx.sales.update({
          where: {
            id: sale.id,
          },
          data: {
            paid_amount: newPaidAmount,
            remaining_amount: newRemainingAmount,
            payment_status: newPaymentStatus,
            settled_at:
              newRemainingAmount <= 0
                ? new Date()
                : null,
          },
        });
      }

      // Jika nilai barang pengganti lebih rendah pada nota yang masih memiliki
      // piutang, exchange bertipe DEBT_REDUCTION. Revenue final tetap dihitung
      // dari sale.grand_total asli + ledger exchange; jangan mengubah grand_total
      // di sini karena itu akan membuat adjustment terhitung dua kali. Namun
      // snapshot saldo piutang pada sales WAJIB ikut disinkronkan agar halaman
      // piutang, status invoice, dan workflow lain tidak terus membaca sisa lama.
      if (settlementType === "DEBT_REDUCTION") {
        await tx.sales.update({
          where: {
            id: sale.id,
          },
          data: {
            paid_amount: previousPaidAmount,
            remaining_amount: newRemainingAmount,
            payment_status: newPaymentStatus,
            settled_at:
              newRemainingAmount <= 0
                ? new Date()
                : null,
          },
        });
      }
      /*
      await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          grand_total: newGrandTotal,
          paid_amount: newPaidAmount,
          remaining_amount: newRemainingAmount,
          payment_status: newPaymentStatus,
          settled_at:
            newRemainingAmount <= 0
              ? new Date()
              : null,
        },
      });
      */

      for (
        let index = 0;
        index < exchange.exchange_return_items.length;
        index++
      ) {
        const createdReturnItem =
          exchange.exchange_return_items[index];

        const sourceReturnItem =
          returnItemsData[index];

        if (
          !createdReturnItem ||
          !sourceReturnItem
        )
          continue;

        for (const batch of sourceReturnItem.batch_allocations) {
          await tx.exchange_return_item_batches.create({
            data: {
              exchange_return_item_id:
                createdReturnItem.id,

              sale_item_batch_id:
                batch.sale_item_batch_id,

              exchange_new_item_batch_id:
                batch.exchange_new_item_batch_id,

              stock_batch_id:
                batch.stock_batch_id,

              product_id:
                batch.product_id,

              qty: batch.qty,

              cost_price:
                batch.cost_price,

              total_cost:
                batch.total_cost,
            } as any,
          });
        }

        if (
          sourceReturnItem.stock_destination === "QUARANTINE" &&
          sourceReturnItem.converted_qty > 0 &&
          sourceReturnItem.batch_allocations.length > 0
        ) {
          await createQuarantineRecord(tx, {
            productId: sourceReturnItem.product_id,
            saleId: sale.id,
            customerId: sale.customer_id || null,
            sourceType: "EXCHANGE",
            sourceId: exchange.id,
            sourceLineId: createdReturnItem.id,
            sourceInvoice: sale.invoice_number,
            customerName:
              sale.customers?.customer_name || sale.customer_name || null,
            productName: sourceReturnItem.product_name,
            unitName: sourceReturnItem.unit_name,
            sourceQty: sourceReturnItem.qty,
            qty: sourceReturnItem.converted_qty,
            metadata: sourceReturnItem.quarantine_metadata,
            batches: sourceReturnItem.batch_allocations.map((batch) => ({
              sale_item_batch_id: batch.sale_item_batch_id,
              stock_batch_id: batch.stock_batch_id,
              product_id: batch.product_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              total_cost: batch.total_cost,
            })),
            userId: user?.id || null,
          });
        }
      }

      for (let index = 0; index < exchange.exchange_new_items.length; index++) {
        const createdNewItem = exchange.exchange_new_items[index];
        const sourceNewItem = newItemsData[index];

        if (
          createdNewItem &&
          sourceNewItem &&
          sourceNewItem.parent_source_index !== null
        ) {
          const parentCreatedItem =
            exchange.exchange_new_items[sourceNewItem.parent_source_index];

          if (parentCreatedItem) {
            await tx.exchange_new_items.update({
              where: {
                id: createdNewItem.id,
              },
              data: {
                parent_exchange_new_item_id: parentCreatedItem.id,
              },
            });
          }
        }
      }

      for (let index = 0; index < exchange.exchange_new_items.length; index++) {
        const createdNewItem = exchange.exchange_new_items[index];
        const sourceNewItem = newItemsData[index];

        if (!createdNewItem || !sourceNewItem) continue;

        for (const batch of sourceNewItem.batch_allocations) {
          await tx.exchange_new_item_batches.create({
            data: {
              exchange_new_item_id: createdNewItem.id,
              stock_batch_id: batch.stock_batch_id,
              product_id: batch.product_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              total_cost: batch.total_cost,
            },
          });
        }
      }

      if (
        settlementType === "ADDITIONAL_PAYMENT" &&
        exchange_settlement_mode === "PAY_NOW"
      ) {
        if (!payment_method) {
          throw new Error("Metode pembayaran tambahan wajib dipilih");
        }

        await tx.customer_payments.create({
          data: {
            sale_id: sale.id,
            payment_amount: Math.abs(differenceAmount),
            payment_method,
            notes: `Pembayaran tambahan exchange ${exchangeNumber}`,
            created_by: user?.id || null,
          },
        });
        

        const additionalAmount = Math.abs(differenceAmount);
        const normalizedPaymentMethod = String(payment_method || "").toUpperCase();

        if (normalizedPaymentMethod === "CASH") {
          const cashSession = await getOpenCashSession(tx);

          await tx.cash_entries.create({
            data: {
              cash_session_id: cashSession.id,
              entry_type: "IN",
              category: "EXCHANGE_ADD",
              amount: additionalAmount,
              affect_profit: false,
              affect_cash: true,
              payment_method: "CASH",
              description: `Tukar tambah ${exchangeNumber}`,
              reference_type: "EXCHANGE",
              reference_id: exchange.id,
              created_by: user?.id || null,
            },
          });
        } else if (isBusinessBankMethod(normalizedPaymentMethod)) {
          await recordFinancialEntry(tx, {
            accountCode: "BUSINESS_BANK",
            direction: "IN",
            category: "EXCHANGE_ADD",
            amount: additionalAmount,
            referenceType: "EXCHANGE",
            referenceId: exchange.id,
            description: `Tukar tambah ${exchangeNumber} via ${normalizedPaymentMethod}`,
            createdBy: user?.id || null,
          });
        }
      }

      if (settlementType === "REFUND" && !isDebtLikeSale) {
        if (!refund_method) {
          throw new Error("Metode refund wajib dipilih");
        }

        const refundAmountValue = Math.abs(differenceAmount);
        const normalizedRefundMethod = String(refund_method || "").toUpperCase();
        const refundCashSource = normalizeCashSource(
          cash_source,
          "CASH_DRAWER",
        );

        await tx.customer_payments.create({
          data: {
            sale_id: sale.id,
            payment_amount: -refundAmountValue,
            payment_method: normalizedRefundMethod,
            notes:
              normalizedRefundMethod === "CASH"
                ? `Refund exchange ${exchangeNumber} dari ${getCashSourceLabel(refundCashSource)}`
                : `Refund exchange ${exchangeNumber}`,
            created_by: user?.id || null,
          },
        });

        if (normalizedRefundMethod === "CASH") {
          if (refundCashSource === "CASH_DRAWER") {
            const cashSession = await getOpenCashSession(tx);

            await tx.cash_entries.create({
              data: {
                cash_session_id: cashSession.id,
                entry_type: "OUT",
                category: "EXCHANGE_REFUND",
                amount: refundAmountValue,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: `Refund tukar barang ${exchangeNumber}`,
                reference_type: "EXCHANGE",
                reference_id: exchange.id,
                created_by: user?.id || null,
              },
            });
          } else {
            await recordFinancialEntry(tx, {
              accountCode: "CASH_STORAGE",
              direction: "OUT",
              category: "EXCHANGE_REFUND",
              amount: refundAmountValue,
              referenceType: "EXCHANGE",
              referenceId: exchange.id,
              description: `Refund tukar barang ${exchangeNumber} dari Kas Simpanan`,
              createdBy: user?.id || null,
            });
          }
        } else if (isBusinessBankMethod(normalizedRefundMethod)) {
          await recordFinancialEntry(tx, {
            accountCode: "BUSINESS_BANK",
            direction: "OUT",
            category: "EXCHANGE_REFUND",
            amount: refundAmountValue,
            referenceType: "EXCHANGE",
            referenceId: exchange.id,
            description: `Refund tukar barang ${exchangeNumber} via ${normalizedRefundMethod}`,
            createdBy: user?.id || null,
          });
        } else {
          throw new Error("Metode refund exchange tidak valid");
        }
      }

      await createExchangeThrAdjustment(tx, {
        exchangeId: exchange.id,
        saleId: sale.id,
        customerId: sale.customer_id,
        returnedItems: returnItemsData.map((item) => ({
          qty: item.qty,
          reward_amount_per_unit: item.reward_amount_per_unit,
          reward_source: item.reward_source,
        })),
        newItems: newItemsData
          .filter((item) => item.item_role !== "COMPONENT")
          .map((item) => ({
            qty: item.qty,
            reward_amount_per_unit: item.reward_amount_per_unit,
            reward_source: item.reward_source,
          })),
        isFullyPaid: newRemainingAmount <= 0,
      });

      await syncThrCashReserveForSale(tx, {
        saleId: sale.id,
        userId: user?.id || null,
        description: `Penyesuaian reserve THR exchange ${exchangeNumber}`,
      });

      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, exchange);
      return exchange;
    });
    
    if (!bubiq10c2bReplayed) {
      await createActivityLog({
      user_id: user?.id || null,
      action: "EXCHANGE_SALE",
      description: `Melakukan tukar barang ${result.exchange_number}`,
      reference_type: "EXCHANGE",
      reference_id: result.id,
    });
    }

    res.status(bubiq10c2bReplayed ? 200 : 201).json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
      if (error instanceof CommercialLegacyMarkupError) {
        return res.status(error.statusCode).json({ code: error.code, message: error.message });
      }
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membuat tukar barang",
    });
  }
};

export const writeOffExchangeDebt = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const exchangeId = Number(req.params.id);
    const reason = String(req.body.reason || "").trim();

    if (!Number.isInteger(exchangeId) || exchangeId <= 0) {
      return res.status(400).json({
        message: "ID exchange tidak valid",
      });
    }

    if (!reason) {
      return res.status(400).json({
        message: "Alasan write-off wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const relation = await tx.exchange_transactions.findUnique({
        where: { id: exchangeId }, select: { sale_id: true },
      });
      if (!relation) throw new Error("Exchange tidak ditemukan");
      await assertNoThirdPartyHistoryForMutation(tx, relation.sale_id);
      const exchange = await tx.exchange_transactions.findUnique({
        where: { id: exchangeId },
        include: {
          sales: true,
        },
      });

      if (!exchange || exchange.sale_id !== relation.sale_id) {
        throw new Error("Exchange tidak ditemukan");
      }

      if (exchange.settlement_type !== "ADDITIONAL_PAYMENT") {
        throw new Error(
          "Hanya tambahan pembayaran exchange yang dapat di-write-off",
        );
      }

      if (Number(exchange.previous_remaining_amount || 0) > 0) {
        throw new Error(
          "Write-off ini hanya untuk sale yang sudah lunas sebelum exchange",
        );
      }

      if (
        ["PAID", "WRITTEN_OFF", "CANCELLED"].includes(
          exchange.settlement_status || "PAID",
        )
      ) {
        throw new Error("Kewajiban exchange ini sudah diselesaikan");
      }

      const outstandingAmount = Math.max(
        Number(exchange.remaining_amount || exchange.difference_amount || 0),
        0,
      );

      if (outstandingAmount <= 0) {
        throw new Error("Tidak ada sisa tambahan exchange untuk di-write-off");
      }

      const cashSession = await getOpenCashSession(tx);
      const saleRemaining = Number(exchange.sales.remaining_amount || 0);
      const remainingAfterWriteOff = Math.max(
        saleRemaining - outstandingAmount,
        0,
      );

      const updatedExchange = await tx.exchange_transactions.update({
        where: { id: exchange.id },
        data: {
          settlement_status: "WRITTEN_OFF",
          written_off_amount: outstandingAmount,
          written_off_reason: reason,
          written_off_at: new Date(),
          written_off_by: user?.id || null,
          remaining_amount: 0,
        },
      });

      await tx.sales.update({
        where: { id: exchange.sale_id },
        data: {
          remaining_amount: remainingAfterWriteOff,
          payment_status:
            remainingAfterWriteOff <= 0
              ? "WRITTEN_OFF"
              : Number(exchange.sales.paid_amount || 0) > 0
              ? "PARTIAL"
              : "DEBT",
          settled_at:
            remainingAfterWriteOff <= 0
              ? new Date()
              : null,
        },
      });

      await cancelPendingThrForExchange(tx, exchange.id);

      // Cicilan CASH tambahan exchange selama belum lunas sebelumnya ditahan
      // di luar laci. Saat sisa piutang ditutup sebagai kerugian, cash yang
      // benar-benar sudah diterima tetap dimasukkan ke kas hari ini.
      const heldCashPayments =
        await tx.customer_payments.aggregate({
          where: {
            sale_id: exchange.sale_id,
            payment_method: "CASH",
            payment_date: {
              gte: exchange.created_at || new Date(0),
            },
          },
          _sum: {
            payment_amount: true,
          },
        });

      const heldCashAmount = Number(
        heldCashPayments._sum.payment_amount || 0,
      );

      const existingHeldCashRelease =
        await tx.cash_entries.aggregate({
          where: {
            reference_type: "EXCHANGE_SETTLEMENT",
            reference_id: exchange.id,
            entry_type: "IN",
            category: "SALE_SETTLEMENT",
            affect_cash: true,
          },
          _sum: {
            amount: true,
          },
        });

      const cashToDrawer = Math.max(
        heldCashAmount -
          Number(existingHeldCashRelease._sum.amount || 0),
        0,
      );

      if (cashToDrawer > 0) {
        await tx.cash_entries.create({
          data: {
            cash_session_id: cashSession.id,
            entry_type: "IN",
            category: "SALE_SETTLEMENT",
            amount: cashToDrawer,
            affect_profit: false,
            affect_cash: true,
            payment_method: "CASH",
            description: `Cash cicilan exchange ${exchange.exchange_number} yang sudah diterima`,
            reference_type: "EXCHANGE_SETTLEMENT",
            reference_id: exchange.id,
            created_by: user?.id || null,
          },
        });
      }

      await tx.cash_entries.create({
        data: {
          cash_session_id: cashSession.id,
          entry_type: "OUT",
          category: "BAD_DEBT_EXPENSE",
          amount: outstandingAmount,
          affect_profit: true,
          affect_cash: false,
          payment_method: "NON_CASH",
          description: `Kerugian piutang exchange ${exchange.exchange_number}: ${reason}`,
          reference_type: "EXCHANGE_WRITE_OFF",
          reference_id: exchange.id,
          created_by: user?.id || null,
        },
      });

      return updatedExchange;
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "WRITE_OFF_EXCHANGE_DEBT",
      description: `Menghapus piutang exchange ${result.exchange_number} sebagai kerugian`,
      reference_type: "EXCHANGE",
      reference_id: result.id,
    });

    return res.json({
      message: "Piutang tambahan exchange dicatat sebagai kerugian",
      exchange: result,
    });
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(400).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal melakukan write-off exchange",
    });
  }
};