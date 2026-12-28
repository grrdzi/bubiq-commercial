import { Prisma } from "@prisma/client";
import { parseThirdPartyCents, formatThirdPartyCents } from "./commercialPassThroughLedger.service";
import { isHeldCashDebtTransactionType } from "./customerDebtPayment.service";
import {
  createQuarantineRecord,
  resolveStockDestination,
  type QuarantineMetadata,
} from "./quarantine.service";

type DebtReturnStockItem = Prisma.sale_itemsGetPayload<{
  include: {
    products: true;
    product_units: true;
    sale_item_batches: true;
  };
}>;

export function assertActiveDebtSale(sale: {
  cancelled_at?: Date | null;
  payment_status?: string | null;
  remaining_amount?: Prisma.Decimal | number | string | null;
  transaction_type?: string | null;
}) {
  if (sale.cancelled_at) {
    throw new Error("Nota sudah dibatalkan dan tidak bisa disesuaikan");
  }

  const status = String(sale.payment_status || "").toUpperCase();
  const transactionType = String(sale.transaction_type || "").toUpperCase();
  const remainingAmount = Number(sale.remaining_amount || 0);

  if (
    !(
      ["DEBT", "PARTIAL"].includes(status) ||
      isHeldCashDebtTransactionType(transactionType)
    )
  ) {
    throw new Error("Hanya nota hutang/DP aktif yang bisa disesuaikan");
  }

  if (remainingAmount <= 0) {
    throw new Error(
      "Nota ini sudah lunas, tidak bisa disesuaikan dari fitur hutang aktif",
    );
  }
}

export function toPositiveDebtNumber(value: unknown, fieldName: string) {
  const result = Number(value || 0);

  if (!Number.isFinite(result) || result <= 0) {
    throw new Error(`${fieldName} harus lebih dari 0`);
  }

  return result;
}

export function getDebtAdjustmentStatus(args: {
  paidAmount: number;
  remainingAmount: number;
}) {
  if (args.remainingAmount <= 0) return "PAID";
  return args.paidAmount > 0 ? "PARTIAL" : "DEBT";
}

export async function restoreDebtSaleItemStock(
  tx: Prisma.TransactionClient,
  args: {
    adjustmentId: number;
    saleItem: DebtReturnStockItem;
    qty: number;
    userId: number | null;
    invoiceNumber: string;
    saleId: number;
    customerId?: number | null;
    customerName?: string | null;
    quarantineMetadata?: QuarantineMetadata;
    notes?: string | null;
  },
) {
  const saleItem = args.saleItem;
  const currentQty = Number(saleItem.qty || 0);

  if (currentQty <= 0) {
    throw new Error(
      `${saleItem.products?.name || "Item"} sudah tidak memiliki qty tersisa`,
    );
  }

  if (args.qty > currentQty) {
    throw new Error(
      `Qty batal ${saleItem.products?.name || "item"} melebihi qty nota saat ini`,
    );
  }

  const ratio = args.qty / currentQty;
  const convertedQty = Number(saleItem.converted_qty || 0) * ratio;
  const lineDiscount = Number(saleItem.discount || 0) * ratio;
  const lineTotal = Number(saleItem.total_price || 0) * ratio;

  if (convertedQty <= 0) {
    throw new Error(`Qty stok ${saleItem.products?.name || "item"} tidak valid`);
  }

  const product = await tx.products.findUnique({
    where: {
      id: saleItem.product_id,
    },
  });

  if (!product) {
    throw new Error("Produk tidak ditemukan");
  }

  const isNonStock =
    String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
    product.track_stock === false;
  const stockDestination = isNonStock
    ? "SELLABLE"
    : resolveStockDestination(args.quarantineMetadata);
  const quarantineBatches: Array<{
    sale_item_batch_id: number | null;
    stock_batch_id: number;
    product_id: number;
    qty: number;
    cost_price: number;
    total_cost: number;
  }> = [];

  if (!isNonStock) {
    let remainingToRestore = convertedQty;

    for (const batch of saleItem.sale_item_batches) {
      if (remainingToRestore <= 0) break;

      const batchQty = Number(batch.qty || 0);
      const restoreQty = Math.min(batchQty, remainingToRestore);

      if (restoreQty <= 0) continue;

      await tx.sale_item_batches.update({
        where: {
          id: batch.id,
        },
        data: {
          qty: {
            decrement: restoreQty,
          },
          total_cost: {
            decrement: restoreQty * Number(batch.cost_price || 0),
          },
        },
      });

      if (stockDestination === "SELLABLE") {
        await tx.stock_batches.update({
          where: {
            id: batch.stock_batch_id,
          },
          data: {
            qty_remaining: {
              increment: restoreQty,
            },
          },
        });
      }

      quarantineBatches.push({
        sale_item_batch_id: batch.id,
        stock_batch_id: batch.stock_batch_id,
        product_id: saleItem.product_id,
        qty: restoreQty,
        cost_price: Number(batch.cost_price || 0),
        total_cost: restoreQty * Number(batch.cost_price || 0),
      });

      remainingToRestore -= restoreQty;
    }

    if (remainingToRestore > 0.0001) {
      throw new Error(
        `Batch stok untuk ${saleItem.products?.name || product.name} tidak cukup untuk dibatalkan`,
      );
    }

    if (stockDestination === "SELLABLE") {
      const beforeStock = Number(product.stock || 0);
      const afterStock = beforeStock + convertedQty;

      await tx.products.update({
        where: {
          id: product.id,
        },
        data: {
          stock: {
            increment: convertedQty,
          },
        },
      });

      await tx.stock_movements.create({
        data: {
          product_id: product.id,
          user_id: args.userId,
          reference_type: "DEBT_ADJUSTMENT",
          reference_id: args.adjustmentId,
          movement_type: "IN",
          qty: convertedQty,
          before_stock: beforeStock,
          after_stock: afterStock,
          notes: `Pembatalan item hutang ${args.invoiceNumber}`,
        },
      });
    }
  }

  await tx.sale_items.update({
    where: {
      id: saleItem.id,
    },
    data: {
      qty: {
        decrement: args.qty,
      },
      converted_qty: {
        decrement: convertedQty,
      },
      discount: {
        decrement: lineDiscount,
      },
      total_price: {
        decrement: lineTotal,
      },
    },
  });

  const adjustmentItem = await tx.sale_debt_adjustment_items.create({
    data: {
      adjustment_id: args.adjustmentId,
      sale_item_id: saleItem.id,
      product_id: saleItem.product_id,
      product_unit_id: saleItem.product_unit_id,
      direction: "RETURN",
      qty: args.qty,
      converted_qty: convertedQty,
      unit_price: Number(saleItem.unit_price || 0),
      discount: lineDiscount,
      total_amount: -lineTotal,
      notes: args.notes || null,
    },
  });

  if (
    !isNonStock &&
    stockDestination === "QUARANTINE" &&
    quarantineBatches.length > 0
  ) {
    await createQuarantineRecord(tx, {
      productId: product.id,
      saleId: args.saleId,
      customerId: args.customerId || null,
      sourceType: "DEBT_ADJUSTMENT",
      sourceId: args.adjustmentId,
      sourceLineId: adjustmentItem.id,
      sourceInvoice: args.invoiceNumber,
      customerName: args.customerName || null,
      productName: product.name,
      unitName: product.base_unit || null,
      sourceQty: args.qty,
      qty: convertedQty,
      metadata: args.quarantineMetadata || {},
      batches: quarantineBatches,
      userId: args.userId,
    });
  }

  return {
    lineTotal,
    ratio,
  };
}

export class TitipanFullRestoreError extends Error {
  constructor(message: string) { super(message); this.name = "TitipanFullRestoreError"; }
}

// M4J: dedicated full-line restoration for the staged titipan conversion.
// Ordinary proportional debt returns keep their existing implementation.
// Caller must hold the sale row lock in the same Serializable transaction.
export async function restoreFullDebtItemForTitipan(
  tx: Prisma.TransactionClient,
  args: { saleId: number; saleItemId: number; adjustmentId: number; userId: number;
    invoiceNumber: string; stockReturnConfirmed: boolean; notes: string },
) {
  const fail = (message: string): never => { throw new TitipanFullRestoreError(message); };
  const cents = (value: unknown) => {
    try { return parseThirdPartyCents(String(value)); }
    catch { return fail("Nominal atau kuantitas FIFO tidak valid."); }
  };
  const text = formatThirdPartyCents;
  const max = 999999999999n;
  const item = await tx.sale_items.findFirst({
    where: { id: args.saleItemId, sale_id: args.saleId },
    include: { sale_item_batches: { orderBy: { stock_batch_id: "asc" } } },
  });
  if (!item) throw new TitipanFullRestoreError("Item konversi tidak ditemukan.");
  const qty = cents(item.qty);
  const converted = cents(item.converted_qty);
  const discount = cents(item.discount);
  const total = cents(item.total_price);
  if (qty <= 0n || converted <= 0n) fail("Item konversi tidak memiliki kuantitas aktif.");

  // Lock product before reading stock; use exact stored batch allocation qty
  // and total_cost instead of recomputing a full reversal from a rounded ratio.
  const productLocks = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
    SELECT id FROM products WHERE id = ${item.product_id} FOR UPDATE
  `);
  if (productLocks.length !== 1) fail("Produk konversi tidak ditemukan.");
  const product = await tx.products.findUnique({ where: { id: item.product_id } });
  if (!product) throw new TitipanFullRestoreError("Produk konversi tidak ditemukan.");
  const nonStock = String(product.item_type || "STOCK").toUpperCase() === "SERVICE" || product.track_stock === false;
  const allocations = item.sale_item_batches;
  let allocationQty = 0n;
  let removedHpp = 0n;
  const perBatch = new Map<number, bigint>();
  for (const allocation of allocations) {
    if (allocation.product_id !== item.product_id) fail("Alokasi FIFO menunjuk produk berbeda.");
    const batchQty = cents(allocation.qty);
    const batchCost = cents(allocation.total_cost);
    if (batchQty === 0n && batchCost !== 0n) fail("Alokasi FIFO nol masih memiliki HPP.");
    allocationQty += batchQty;
    removedHpp += batchCost;
    if (batchQty > 0n) perBatch.set(allocation.stock_batch_id, (perBatch.get(allocation.stock_batch_id) ?? 0n) + batchQty);
  }
  if (nonStock) {
    if (allocationQty !== 0n || removedHpp !== 0n) fail("Jasa non-stok memiliki alokasi FIFO yang belum direkonsiliasi.");
  } else {
    if (!args.stockReturnConfirmed) fail("Konfirmasi fisik barang kembali ke stok jual diperlukan.");
    if (allocationQty !== converted) fail("Kuantitas FIFO tidak cocok dengan kuantitas konversi.");
    const beforeStock = cents(product.stock);
    const afterStock = beforeStock + converted;
    if (afterStock > max) fail("Stok melebihi batas nominal.");
    // Restore each original batch exactly; never create substitute batches.
    for (const [batchId, amount] of [...perBatch].sort((a, b) => a[0] - b[0])) {
      const rows = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT id FROM stock_batches WHERE id = ${batchId} FOR UPDATE
      `);
      if (rows.length !== 1) fail("Batch FIFO asal tidak ditemukan.");
      const batch = await tx.stock_batches.findUnique({ where: { id: batchId } });
      if (!batch || batch.product_id !== item.product_id) throw new TitipanFullRestoreError("Batch FIFO asal berbeda produk.");
      const next = cents(batch.qty_remaining) + amount;
      if (next > cents(batch.qty_in) || next > max) fail("Pengembalian akan melebihi kapasitas batch asal.");
      const saved = await tx.stock_batches.update({
        where: { id: batchId }, data: { qty_remaining: text(next) },
        select: { qty_remaining: true },
      });
      if (cents(saved.qty_remaining) !== next) fail("Pemeriksaan stok batch setelah pengembalian gagal.");
    }
    const savedProduct = await tx.products.update({
      where: { id: item.product_id }, data: { stock: text(afterStock) }, select: { stock: true },
    });
    if (cents(savedProduct.stock) !== afterStock) fail("Pemeriksaan stok produk setelah pengembalian gagal.");
    await tx.stock_movements.create({
      data: { product_id: item.product_id, user_id: args.userId,
        reference_type: "DEBT_ADJUSTMENT", reference_id: args.adjustmentId, movement_type: "IN",
        qty: text(converted), before_stock: text(beforeStock), after_stock: text(afterStock),
        notes: `Konversi menjadi titipan ${args.invoiceNumber}` },
    });
  }
  // Keep original allocation rows and unit cost; zero only the fully reversed
  // residual qty/HPP. Store exact original allocation evidence on the adjustment.
  const originalAllocations = allocations.map(row => ({
    id: row.id, stock_batch_id: row.stock_batch_id, qty: String(row.qty),
    cost_price: String(row.cost_price), total_cost: String(row.total_cost),
  }));
  for (const allocation of allocations) {
    const saved = await tx.sale_item_batches.update({
      where: { id: allocation.id }, data: { qty: "0.00", total_cost: "0.00" },
      select: { qty: true, total_cost: true },
    });
    if (cents(saved.qty) !== 0n || cents(saved.total_cost) !== 0n) fail("Alokasi FIFO setelah konversi tidak nol.");
  }
  const updated = await tx.sale_items.update({
    where: { id: item.id }, data: { qty: "0.00", converted_qty: "0.00", discount: "0.00", total_price: "0.00" },
    select: { qty: true, converted_qty: true, discount: true, total_price: true },
  });
  if ([updated.qty, updated.converted_qty, updated.discount, updated.total_price].some(value => cents(value) !== 0n)) {
    fail("Item setelah konversi masih memiliki saldo.");
  }
  await tx.sale_debt_adjustment_items.create({
    data: {
      adjustment_id: args.adjustmentId, sale_item_id: item.id, product_id: item.product_id,
      product_unit_id: item.product_unit_id, direction: "RETURN", qty: text(qty),
      converted_qty: text(converted), unit_price: text(cents(item.unit_price)), discount: text(discount),
      total_amount: total === 0n ? "0.00" : `-${text(total)}`,
      notes: JSON.stringify({ stage: "M4J", notes: args.notes, original_hpp: text(removedHpp), allocations: originalAllocations }),
    },
  });
  return { removedHppCents: removedHpp, removedTotalCents: total };
}

export async function loadDebtSaleForResponse(
  tx: Prisma.TransactionClient,
  saleId: number,
) {
  return tx.sales.findUnique({
    where: {
      id: saleId,
    },
    include: {
      users: true,
      customers: true,
      customer_payments: {
        orderBy: {
          payment_date: "desc",
        },
      },
      sale_debt_adjustments: {
        orderBy: {
          created_at: "desc",
        },
        include: {
          users: true,
          sale_debt_adjustment_items: {
            include: {
              products: true,
              product_units: true,
              sale_items: {
                include: {
                  products: true,
                  product_units: true,
                },
              },
            },
          },
        },
      },
      sale_print_items: {
        orderBy: { sort_order: "asc" },
      },
      sale_items: {
        include: {
          products: true,
          product_units: true,
          sale_item_batches: true,
          component_sale_items: {
            include: {
              products: true,
              product_units: true,
              sale_item_batches: true,
            },
          },
        },
      },
    },
  });
}
