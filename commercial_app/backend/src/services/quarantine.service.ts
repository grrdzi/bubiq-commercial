import { Prisma } from "@prisma/client";

export const QUARANTINE_ACTIVE_STATUSES = [
  "WAITING_INSPECTION",
  "NEEDS_REPAIR",
  "READY_FOR_RESALE",
  "WAITING_SUPPLIER_RETURN",
  "PARTIAL_SUPPLIER_RETURN",
  "SUPPLIER_RETURN_PENDING",
] as const;

export type StockDestination = "SELLABLE" | "QUARANTINE";

export type QuarantineMetadata = {
  stock_destination?: unknown;
  return_reason_code?: unknown;
  condition_code?: unknown;
  customer_complaint?: unknown;
  location_note?: unknown;
  reason_note?: unknown;
};

export type QuarantineBatchInput = {
  sale_item_batch_id?: number | null;
  stock_batch_id?: number | null;
  product_id: number;
  qty: number;
  cost_price: number;
  total_cost: number;
};

type QuarantineStatusSource = {
  condition_code?: unknown;
  remaining_qty?: unknown;
};

function normalizeCode(value: unknown) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_")
    .slice(0, 40);
}

export function resolveStockDestination(
  metadata: QuarantineMetadata | null | undefined,
): StockDestination {
  const explicit = normalizeCode(metadata?.stock_destination);
  const reason = normalizeCode(metadata?.return_reason_code);
  const condition = normalizeCode(metadata?.condition_code);

  // Keputusan aman: alasan/kondisi bermasalah selalu menang atas payload
  // SELLABLE. Ini mencegah barang rusak kembali ke stok jual karena payload UI
  // lama, request manual, atau data yang tidak konsisten.
  if (explicit === "QUARANTINE") return "QUARANTINE";
  if (reason === "BARANG_BERMASALAH") return "QUARANTINE";

  if (
    condition &&
    !["GOOD", "SALEABLE", "BAIK_DAN_DAPAT_DIJUAL"].includes(condition)
  ) {
    return "QUARANTINE";
  }

  if (explicit === "SELLABLE") return "SELLABLE";
  return "SELLABLE";
}

export function normalizeQuarantineMetadata(
  metadata: QuarantineMetadata | null | undefined,
) {
  const reasonCode =
    normalizeCode(metadata?.return_reason_code) || "BARANG_BERMASALAH";
  const conditionCode =
    normalizeCode(metadata?.condition_code) || "UNINSPECTED";
  const complaint = String(metadata?.customer_complaint || "").trim();
  const locationNote = String(metadata?.location_note || "").trim();
  const reasonNote = String(metadata?.reason_note || "").trim();

  const complaintRequired =
    reasonCode === "BARANG_BERMASALAH" ||
    ["PROBLEMATIC", "HEAVY_DAMAGE", "MISSING_COMPONENT"].includes(
      conditionCode,
    );

  if (complaintRequired && !complaint) {
    throw new Error(
      "Keluhan customer wajib diisi ketika barang bermasalah",
    );
  }

  return {
    reasonCode,
    conditionCode,
    complaint: complaint || null,
    locationNote: locationNote || null,
    reasonNote: reasonNote || null,
  };
}

export function getQuarantineStatusFromCondition(
  item: QuarantineStatusSource,
) {
  const condition = normalizeCode(item.condition_code);

  if (["SALEABLE", "GOOD", "BAIK_DAN_DAPAT_DIJUAL"].includes(condition)) {
    return "READY_FOR_RESALE";
  }

  if (condition === "NEEDS_REPAIR") {
    return "NEEDS_REPAIR";
  }

  if (["UNSELLABLE", "SUPPLIER_RETURN"].includes(condition)) {
    return "WAITING_SUPPLIER_RETURN";
  }

  return "WAITING_INSPECTION";
}

export async function createQuarantineRecord(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    saleId?: number | null;
    customerId?: number | null;
    sourceType: string;
    sourceId?: number | null;
    sourceLineId?: number | null;
    sourceInvoice?: string | null;
    customerName?: string | null;
    productName: string;
    unitName?: string | null;
    sourceQty: number;
    qty: number;
    metadata: QuarantineMetadata;
    batches: QuarantineBatchInput[];
    userId?: number | null;
    supplierId?: number | null;
    physicalLocation?: string | null;
    entryMode?: string | null;
    stockTreatment?: string | null;
    sourceReferenceStatus?: string | null;
    supplierSentAt?: Date | null;
    externalReturnReference?: string | null;
    proposedReturnValue?: number | null;
    initialStatus?: string | null;
  },
) {
  if (!Number.isFinite(args.qty) || args.qty <= 0) {
    throw new Error("Qty stok karantina harus lebih dari 0");
  }

  const metadata = normalizeQuarantineMetadata(args.metadata);

  // Normalisasi referensi batch: beberapa histori lama hanya menyimpan
  // sale_item_batch_id. Jika memungkinkan, pulihkan stock_batch_id asal agar
  // barang yang nanti kembali layak jual dapat masuk kembali ke batch FIFO
  // yang benar, bukan hanya menambah products.stock.
  const normalizedBatches: QuarantineBatchInput[] = [];
  for (const batch of args.batches) {
    let stockBatchId = Number(batch.stock_batch_id || 0) || null;
    const saleItemBatchId = Number(batch.sale_item_batch_id || 0) || null;

    if (!stockBatchId && saleItemBatchId) {
      const saleBatch = await tx.sale_item_batches.findUnique({
        where: { id: saleItemBatchId },
        select: { stock_batch_id: true, product_id: true },
      });

      if (saleBatch && Number(saleBatch.product_id) === Number(batch.product_id)) {
        stockBatchId = Number(saleBatch.stock_batch_id || 0) || null;
      }
    }

    normalizedBatches.push({
      ...batch,
      stock_batch_id: stockBatchId,
      sale_item_batch_id: saleItemBatchId,
    });
  }

  const totalBatchQty = normalizedBatches.reduce(
    (sum, batch) => sum + Number(batch.qty || 0),
    0,
  );

  if (Math.abs(totalBatchQty - args.qty) > 0.0001) {
    throw new Error(
      `Alokasi batch karantina tidak sama dengan qty barang (${totalBatchQty} != ${args.qty})`,
    );
  }

  const qtx = tx as any;
  const stockBatchIds = normalizedBatches
    .map((batch) => Number(batch.stock_batch_id || 0))
    .filter((id) => id > 0);

  const sourceBatches = stockBatchIds.length
    ? await tx.stock_batches.findMany({
        where: { id: { in: stockBatchIds } },
        select: {
          id: true,
          supplier_id: true,
        },
      })
    : [];

  const supplierIds = Array.from(
    new Set(
      sourceBatches
        .map((batch) => Number(batch.supplier_id || 0))
        .filter((id) => id > 0),
    ),
  );

  const totalCost = normalizedBatches.reduce(
    (sum, batch) => sum + Number(batch.total_cost || 0),
    0,
  );
  const weightedCost = args.qty > 0 ? totalCost / args.qty : 0;
  const initialStatus =
    normalizeCode(args.initialStatus) ||
    getQuarantineStatusFromCondition({
      condition_code: metadata.conditionCode,
    });
  const physicalLocation =
    normalizeCode(args.physicalLocation) || "IN_STORE";
  const entryMode = normalizeCode(args.entryMode) || "SYSTEM_FLOW";
  const stockTreatment =
    normalizeCode(args.stockTreatment) || "SYSTEM_MANAGED";
  const sourceReferenceStatus =
    normalizeCode(args.sourceReferenceStatus) || "LINKED";

  return qtx.quarantine_items.create({
    data: {
      product_id: args.productId,
      supplier_id:
        args.supplierId || (supplierIds.length === 1 ? supplierIds[0] : null),
      customer_id: args.customerId || null,
      sale_id: args.saleId || null,
      source_type: normalizeCode(args.sourceType) || "UNKNOWN",
      source_id: args.sourceId || null,
      source_line_id: args.sourceLineId || null,
      source_invoice_snapshot: args.sourceInvoice || null,
      customer_name_snapshot: args.customerName || null,
      product_name_snapshot: args.productName,
      unit_name_snapshot: args.unitName || null,
      source_qty: args.sourceQty,
      qty: args.qty,
      remaining_qty: args.qty,
      reason_code: metadata.reasonCode,
      reason_note: metadata.reasonNote,
      condition_code: metadata.conditionCode,
      customer_complaint: metadata.complaint,
      location_note: metadata.locationNote,
      physical_location: physicalLocation,
      entry_mode: entryMode,
      stock_treatment: stockTreatment,
      source_reference_status: sourceReferenceStatus,
      supplier_sent_at: args.supplierSentAt || null,
      external_return_reference:
        String(args.externalReturnReference || "").trim() || null,
      proposed_return_value:
        args.proposedReturnValue == null
          ? null
          : Number(args.proposedReturnValue),
      status: initialStatus,
      cost_price_snapshot: weightedCost,
      total_cost_snapshot: totalCost,
      created_by: args.userId || null,
      batch_allocations: {
        create: normalizedBatches.map((batch) => ({
          product_id: batch.product_id,
          stock_batch_id: batch.stock_batch_id || null,
          sale_item_batch_id: batch.sale_item_batch_id || null,
          qty: batch.qty,
          remaining_qty: batch.qty,
          cost_price: batch.cost_price,
          total_cost: batch.total_cost,
        })),
      },
      movements: {
        create: {
          movement_type: `IN_FROM_${normalizeCode(args.sourceType) || "RETURN"}`,
          qty: args.qty,
          from_status:
            stockTreatment === "MOVE_FROM_SELLABLE"
              ? "SELLABLE"
              : physicalLocation === "AT_SUPPLIER"
                ? "EXTERNAL_SUPPLIER"
                : "EXTERNAL_OR_UNTRACKED",
          to_status: initialStatus,
          reference_type: normalizeCode(args.sourceType) || "RETURN",
          reference_id: args.sourceId || null,
          notes:
            metadata.reasonNote ||
            metadata.complaint ||
            "Barang masuk stok karantina",
          created_by: args.userId || null,
        },
      },
    },
    include: {
      batch_allocations: true,
    },
  });
}

export async function consumeQuarantineAllocations(
  tx: Prisma.TransactionClient,
  args: {
    quarantineItemId: number;
    qty: number;
  },
) {
  const qtx = tx as any;

  // Mengunci item selama transaksi agar double-click / dua request bersamaan
  // tidak dapat mengonsumsi qty karantina yang sama dua kali.
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM quarantine_items WHERE id = ${args.quarantineItemId} FOR UPDATE`,
  );

  const item = await qtx.quarantine_items.findUnique({
    where: { id: args.quarantineItemId },
    include: {
      batch_allocations: {
        orderBy: { id: "asc" },
      },
    },
  });

  if (!item) throw new Error("Barang karantina tidak ditemukan");

  const qty = Number(args.qty || 0);
  const remainingQty = Number(item.remaining_qty || 0);

  if (qty <= 0) throw new Error("Qty harus lebih dari 0");
  if (qty > remainingQty + 0.0001) {
    throw new Error(
      `Qty melebihi stok karantina tersedia. Tersedia: ${remainingQty}`,
    );
  }

  let remainingToConsume = qty;
  const allocations: Array<{
    id: number;
    stock_batch_id: number | null;
    sale_item_batch_id: number | null;
    product_id: number;
    qty: number;
    cost_price: number;
    total_cost: number;
  }> = [];

  for (const allocation of item.batch_allocations as any[]) {
    if (remainingToConsume <= 0.000001) break;

    const available = Number(allocation.remaining_qty || 0);
    if (available <= 0.000001) continue;

    const consumeQty = Math.min(available, remainingToConsume);
    const costPrice = Number(allocation.cost_price || 0);

    allocations.push({
      id: allocation.id,
      stock_batch_id: allocation.stock_batch_id || null,
      sale_item_batch_id: allocation.sale_item_batch_id || null,
      product_id: allocation.product_id,
      qty: consumeQty,
      cost_price: costPrice,
      total_cost: consumeQty * costPrice,
    });

    remainingToConsume -= consumeQty;
  }

  if (remainingToConsume > 0.0001) {
    throw new Error(
      `Alokasi stok karantina tidak mencukupi. Selisih: ${remainingToConsume}`,
    );
  }

  return { item, allocations };
}

export async function decrementQuarantineAllocations(
  tx: Prisma.TransactionClient,
  allocations: Array<{ id: number; qty: number }>,
) {
  const qtx = tx as any;

  for (const allocation of allocations) {
    await qtx.quarantine_batch_allocations.update({
      where: { id: allocation.id },
      data: {
        remaining_qty: { decrement: allocation.qty },
      },
    });
  }
}

export async function incrementQuarantineAllocations(
  tx: Prisma.TransactionClient,
  allocations: Array<{ id: number; qty: number }>,
) {
  const qtx = tx as any;

  for (const allocation of allocations) {
    const current = await qtx.quarantine_batch_allocations.findUnique({
      where: { id: allocation.id },
    });

    if (!current) {
      throw new Error("Alokasi karantina asal tidak ditemukan");
    }

    const next = Number(current.remaining_qty || 0) + allocation.qty;
    if (next > Number(current.qty || 0) + 0.0001) {
      throw new Error("Qty pengembalian ke karantina melebihi qty awal");
    }

    await qtx.quarantine_batch_allocations.update({
      where: { id: allocation.id },
      data: { remaining_qty: next },
    });
  }
}

export async function setQuarantineRemaining(
  tx: Prisma.TransactionClient,
  args: {
    quarantineItemId: number;
    delta: number;
    statusWhenZero: string;
    statusWhenRemaining?: string;
    userId?: number | null;
  },
) {
  const qtx = tx as any;
  const item = await qtx.quarantine_items.findUnique({
    where: { id: args.quarantineItemId },
  });
  if (!item) throw new Error("Barang karantina tidak ditemukan");

  const next = Number(item.remaining_qty || 0) + args.delta;
  if (next < -0.0001 || next > Number(item.qty || 0) + 0.0001) {
    throw new Error("Perubahan qty karantina tidak valid");
  }

  const normalizedNext = Math.max(0, next);
  const status =
    normalizedNext <= 0
      ? args.statusWhenZero
      : args.statusWhenRemaining || item.status;

  return qtx.quarantine_items.update({
    where: { id: item.id },
    data: {
      remaining_qty: normalizedNext,
      status,
      resolved_at: normalizedNext <= 0 ? new Date() : null,
      resolved_by: normalizedNext <= 0 ? args.userId || null : null,
    },
  });
}
