import { Prisma } from "@prisma/client";
import type {
  ComponentPrintMode,
  ComponentPriceMode,
  ComponentSaleMode,
} from "./componentRule.service";

export type SaleBatchAllocation = {
  stock_batch_id: number;
  product_id: number;
  qty: number;
  cost_price: number;
  total_cost: number;
};

export type PreparedSaleItem = {
  product_id: number;
  product_unit_id: number | null;
  qty: number;
  unit_price: number;
  discount: number;
  total_price: number;
  converted_qty: number;
  group_name: string | null;
  batch_allocations: SaleBatchAllocation[];
  item_role: "MAIN" | "COMPONENT";
  parent_source_index: number | null;
  product_component_id: number | null;
  classification_component_rule_id?: number | null;
  component_sale_mode_snapshot?: ComponentSaleMode | null;
  component_price_mode_snapshot?: ComponentPriceMode | null;
  component_print_mode_snapshot?: ComponentPrintMode | null;
  component_name_snapshot?: string | null;
  reward_amount_per_unit: number;
  reward_source: string;
  item_type?: "STOCK" | "SERVICE";
  track_stock?: boolean;
};

export async function deductSaleStock(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    convertedQty: number;
    userId: number | null;
    invoiceNumber: string;
  },
): Promise<SaleBatchAllocation[]> {
  const product = await tx.products.findUnique({
    where: { id: args.productId },
  });

  if (!product) {
    throw new Error("Product not found");
  }

  const convertedQty = Number(args.convertedQty || 0);

  if (convertedQty <= 0) {
    throw new Error(`Qty ${product.name} tidak valid`);
  }

  const isNonStock =
    String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
    product.track_stock === false;

  if (isNonStock) {
    return [];
  }

  const oldStock = Number(product.stock || 0);

  if (oldStock < convertedQty) {
    throw new Error(`Stok ${product.name} tidak mencukupi`);
  }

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

  const allocations: SaleBatchAllocation[] = [];
  let remainingToDeduct = convertedQty;

  for (const batch of batches) {
    if (remainingToDeduct <= 0) break;

    const batchRemaining = Number(batch.qty_remaining || 0);
    const deductedQty = Math.min(batchRemaining, remainingToDeduct);

    if (deductedQty <= 0) continue;

    allocations.push({
      stock_batch_id: batch.id,
      product_id: product.id,
      qty: deductedQty,
      cost_price: Number(batch.cost_price || 0),
      total_cost: deductedQty * Number(batch.cost_price || 0),
    });

    await tx.stock_batches.update({
      where: { id: batch.id },
      data: {
        qty_remaining: {
          decrement: deductedQty,
        },
      },
    });

    remainingToDeduct -= deductedQty;
  }

  if (remainingToDeduct > 0) {
    throw new Error(`Stok batch ${product.name} tidak mencukupi`);
  }

  const newStock = oldStock - convertedQty;

  await tx.products.update({
    where: { id: product.id },
    data: {
      stock: {
        decrement: convertedQty,
      },
    },
  });

  await tx.stock_movements.create({
    data: {
      product_id: product.id,
      user_id: args.userId,
      reference_type: "SALE",
      reference_id: product.id,
      movement_type: "OUT",
      qty: convertedQty,
      before_stock: oldStock,
      after_stock: newStock,
      notes: `Sale Invoice ${args.invoiceNumber}`,
    },
  });

  return allocations;
}
