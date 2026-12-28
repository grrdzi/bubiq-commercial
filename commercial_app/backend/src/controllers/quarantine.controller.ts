import { Request, Response } from "express";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import {
  consumeQuarantineAllocations,
  createQuarantineRecord,
  decrementQuarantineAllocations,
  setQuarantineRemaining,
  type QuarantineBatchInput,
} from "../services/quarantine.service";

function asPositiveNumber(value: unknown, label: string) {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} harus lebih dari 0`);
  }
  return number;
}

function asPositiveId(value: unknown, label: string) {
  const id = Number(value || 0);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`${label} tidak valid`);
  }
  return id;
}

function errorStatus(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("tidak ditemukan")) return 404;
  if (
    message.includes("harus") ||
    message.includes("wajib") ||
    message.includes("melebihi") ||
    message.includes("tidak dapat") ||
    message.includes("sedang berada") ||
    message.includes("sudah selesai") ||
    message.includes("tidak valid")
  ) {
    return 400;
  }
  return 500;
}

function errorResponse(res: Response, error: unknown, fallback: string) {
  console.error(error);
  return res.status(errorStatus(error)).json({
    message: error instanceof Error ? error.message : fallback,
  });
}

const quarantineInclude = {
  products: {
    include: {
      product_units: true,
    },
  },
  suppliers: true,
  customers: true,
  sales: {
    select: {
      id: true,
      invoice_number: true,
      customer_name: true,
      payment_status: true,
      created_at: true,
    },
  },
  batch_allocations: {
    include: {
      stock_batches: {
        include: {
          suppliers: true,
          purchases: true,
          purchase_items: true,
        },
      },
    },
    orderBy: {
      id: "asc",
    },
  },
  movements: {
    orderBy: {
      created_at: "desc",
    },
  },
  supplier_return_items: {
    include: {
      supplier_returns: {
        include: {
          suppliers: true,
        },
      },
      supplier_return_batches: true,
    },
    orderBy: {
      created_at: "desc",
    },
  },
} as const;


function asOptionalPositiveId(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("ID pilihan tidak valid");
  }
  return id;
}

function normalizeCode(value: unknown, fallback = "") {
  const normalized = String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_")
    .slice(0, 50);
  return normalized || fallback;
}

function normalizeText(value: unknown, maxLength = 2000) {
  return String(value || "").trim().slice(0, maxLength);
}

function roundQuantity(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function roundMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function parseOptionalDate(value: unknown) {
  const text = String(value || "").trim();
  if (!text) return null;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Tanggal dikirim ke supplier tidak valid");
  }
  return date;
}

type PreparedManualAllocation = QuarantineBatchInput & {
  current_remaining?: number;
};

async function prepareSellableAllocations(
  tx: any,
  args: { productId: number; qty: number },
) {
  await tx.$queryRawUnsafe(
    `SELECT id FROM products WHERE id = $1 FOR UPDATE`,
    args.productId,
  );

  const product = await tx.products.findUnique({
    where: { id: args.productId },
  });
  if (!product) throw new Error("Produk tidak ditemukan");
  if (String(product.item_type || "STOCK").toUpperCase() === "SERVICE" || product.track_stock === false) {
    throw new Error("Produk jasa/non-stok tidak dapat dimasukkan ke Stok Karantina");
  }

  const productStock = Number(product.stock || 0);
  if (productStock + 0.0001 < args.qty) {
    throw new Error(
      `Stok jual tidak cukup. Tersedia ${roundQuantity(productStock)}, dibutuhkan ${roundQuantity(args.qty)}`,
    );
  }

  const strategy =
    String(product.batch_strategy || "FIFO").toUpperCase() === "LIFO"
      ? "desc"
      : "asc";

  const batches = await tx.stock_batches.findMany({
    where: {
      product_id: args.productId,
      qty_remaining: { gt: 0 },
    },
    orderBy: [{ created_at: strategy }, { id: strategy }],
  });

  const availableBatchQty = batches.reduce(
    (sum: number, batch: any) => sum + Number(batch.qty_remaining || 0),
    0,
  );
  if (availableBatchQty + 0.0001 < args.qty) {
    throw new Error(
      `Batch FIFO tidak cukup. Stok produk ${roundQuantity(productStock)}, tetapi batch aktif hanya ${roundQuantity(availableBatchQty)}. Jalankan rekonsiliasi stok sebelum memindahkan barang lama`,
    );
  }

  let remaining = args.qty;
  const allocations: PreparedManualAllocation[] = [];
  for (const batch of batches) {
    if (remaining <= 0.0001) break;
    const available = Number(batch.qty_remaining || 0);
    const take = roundQuantity(Math.min(available, remaining));
    if (take <= 0) continue;
    const cost = roundMoney(Number(batch.cost_price || 0));
    allocations.push({
      stock_batch_id: batch.id,
      sale_item_batch_id: null,
      product_id: args.productId,
      qty: take,
      cost_price: cost,
      total_cost: roundMoney(take * cost),
      current_remaining: available,
    });
    remaining = roundQuantity(remaining - take);
  }

  if (remaining > 0.0001) {
    throw new Error(`Alokasi FIFO belum lengkap. Selisih ${remaining}`);
  }

  return { product, allocations };
}

async function moveSellableToQuarantine(
  tx: any,
  args: {
    product: any;
    allocations: PreparedManualAllocation[];
    qty: number;
    quarantineItemId: number;
    userId: number | null;
    notes: string;
  },
) {
  for (const allocation of args.allocations) {
    if (!allocation.stock_batch_id) continue;
    await tx.stock_batches.update({
      where: { id: allocation.stock_batch_id },
      data: { qty_remaining: { decrement: allocation.qty } },
    });
  }

  const beforeStock = Number(args.product.stock || 0);
  const afterStock = roundQuantity(beforeStock - args.qty);
  await tx.products.update({
    where: { id: args.product.id },
    data: { stock: { decrement: args.qty } },
  });

  await tx.stock_movements.create({
    data: {
      product_id: args.product.id,
      user_id: args.userId,
      reference_type: "MANUAL_QUARANTINE",
      reference_id: args.quarantineItemId,
      movement_type: "OUT",
      qty: args.qty,
      before_stock: beforeStock,
      after_stock: afterStock,
      notes: args.notes,
    },
  });
}

async function createPendingSupplierReturnForQuarantine(
  tx: any,
  args: {
    quarantineItemId: number;
    qty: number;
    supplierId: number;
    reason: string;
    notes?: string | null;
    userId: number | null;
    sentAt?: Date | null;
    externalReference?: string | null;
    proposedReturnValue?: number | null;
  },
) {
  const qtx = tx as any;
  await assertNoPendingSupplierReturn(qtx, args.quarantineItemId);

  const supplier = await tx.suppliers.findUnique({
    where: { id: args.supplierId },
  });
  if (!supplier) throw new Error("Supplier tidak ditemukan");

  const { item, allocations } = await consumeQuarantineAllocations(tx, {
    quarantineItemId: args.quarantineItemId,
    qty: args.qty,
  });

  const allocationCost = roundMoney(
    allocations.reduce(
      (sum: number, allocation: any) => sum + Number(allocation.total_cost || 0),
      0,
    ),
  );
  const totalReturn =
    args.proposedReturnValue != null
      ? roundMoney(args.proposedReturnValue)
      : allocationCost;

  const supplierReturn = await tx.supplier_returns.create({
    data: {
      supplier_id: args.supplierId,
      return_number: null,
      total_return: totalReturn,
      status: "PENDING",
      notes:
        normalizeText(args.notes) ||
        `Retur dari stok karantina ${item.source_invoice_snapshot || `#${args.quarantineItemId}`}`,
      created_by: args.userId,
    },
  });

  const now = args.sentAt || new Date();
  const returnNumber = `SRQ/${now.getFullYear()}/${String(
    now.getMonth() + 1,
  ).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")}/${String(
    supplierReturn.id,
  ).padStart(6, "0")}`;

  await tx.supplier_returns.update({
    where: { id: supplierReturn.id },
    data: { return_number: returnNumber },
  });

  const returnItem = await qtx.supplier_return_items.create({
    data: {
      supplier_return_id: supplierReturn.id,
      product_id: item.product_id,
      quarantine_item_id: item.id,
      qty: args.qty,
      total: totalReturn,
      reason: args.reason,
    },
  });

  for (const allocation of allocations) {
    const stockBatch = allocation.stock_batch_id
      ? await tx.stock_batches.findUnique({
          where: { id: allocation.stock_batch_id },
        })
      : null;

    await qtx.supplier_return_batches.create({
      data: {
        supplier_return_item_id: returnItem.id,
        stock_batch_id: allocation.stock_batch_id,
        purchase_item_id: stockBatch?.purchase_item_id || null,
        quarantine_batch_allocation_id: allocation.id,
        product_id: item.product_id,
        qty: allocation.qty,
        cost_price: allocation.cost_price,
        total_cost: allocation.total_cost,
      },
    });
  }

  await decrementQuarantineAllocations(tx, allocations);
  const updatedItem = await setQuarantineRemaining(tx, {
    quarantineItemId: args.quarantineItemId,
    delta: -args.qty,
    statusWhenZero: "SUPPLIER_RETURN_PENDING",
    statusWhenRemaining: "PARTIAL_SUPPLIER_RETURN",
    userId: args.userId,
  });

  const physicalLocation =
    Number(updatedItem.remaining_qty || 0) > 0 ? "MIXED" : "AT_SUPPLIER";
  await qtx.quarantine_items.update({
    where: { id: args.quarantineItemId },
    data: {
      supplier_id: args.supplierId,
      physical_location: physicalLocation,
      supplier_sent_at: args.sentAt || new Date(),
      external_return_reference:
        normalizeText(args.externalReference, 150) || null,
    },
  });

  await qtx.quarantine_movements.create({
    data: {
      quarantine_item_id: args.quarantineItemId,
      movement_type: "OUT_TO_SUPPLIER_RETURN",
      qty: args.qty,
      from_status: item.status,
      to_status: updatedItem.status,
      reference_type: "SUPPLIER_RETURN",
      reference_id: supplierReturn.id,
      notes: `${returnNumber} - ${supplier.supplier_name}: ${args.reason}`,
      created_by: args.userId,
    },
  });

  return qtx.supplier_returns.findUnique({
    where: { id: supplierReturn.id },
    include: {
      suppliers: true,
      supplier_return_items: {
        include: {
          products: true,
          supplier_return_batches: true,
          quarantine_item: true,
        },
      },
    },
  });
}


async function createPendingSupplierReturnForQuarantineBulk(
  tx: any,
  args: {
    supplierId: number;
    items: Array<{
      quarantineItemId: number;
      qty: number;
      reason: string;
    }>;
    notes?: string | null;
    userId: number | null;
    sentAt?: Date | null;
    externalReference?: string | null;
  },
) {
  const qtx = tx as any;

  if (!Array.isArray(args.items) || args.items.length === 0) {
    throw new Error("Pilih minimal satu item karantina untuk diretur");
  }

  const duplicateIds = args.items
    .map((line) => line.quarantineItemId)
    .filter((id, index, rows) => rows.indexOf(id) !== index);
  if (duplicateIds.length > 0) {
    throw new Error(
      `Item karantina tidak boleh dipilih dua kali: ${[...new Set(duplicateIds)].join(", ")}`,
    );
  }

  const supplier = await tx.suppliers.findUnique({
    where: { id: args.supplierId },
  });
  if (!supplier) throw new Error("Supplier tidak ditemukan");

  const prepared: Array<{
    input: (typeof args.items)[number];
    item: any;
    allocations: any[];
    totalReturn: number;
  }> = [];

  // Kunci dan validasi SEMUA item dahulu. Jika salah satu gagal,
  // transaction rollback dan tidak ada retur parsial yang tersimpan.
  for (const input of args.items) {
    await assertNoPendingSupplierReturn(qtx, input.quarantineItemId);

    const { item, allocations } = await consumeQuarantineAllocations(tx, {
      quarantineItemId: input.quarantineItemId,
      qty: input.qty,
    });

    const existingSupplierId = Number(item.supplier_id || 0);
    if (existingSupplierId > 0 && existingSupplierId !== args.supplierId) {
      throw new Error(
        `${item.product_name_snapshot || `Karantina #${item.id}`} terhubung ke supplier lain dan tidak dapat digabung dalam retur ini`,
      );
    }

    const reason = normalizeText(input.reason, 1000);
    if (!reason) {
      throw new Error(
        `Alasan retur ${item.product_name_snapshot || `karantina #${item.id}`} wajib diisi`,
      );
    }

    const totalReturn = roundMoney(
      allocations.reduce(
        (sum: number, allocation: any) =>
          sum + Number(allocation.total_cost || 0),
        0,
      ),
    );

    prepared.push({
      input: { ...input, reason },
      item,
      allocations,
      totalReturn,
    });
  }

  const grandTotal = roundMoney(
    prepared.reduce((sum, row) => sum + row.totalReturn, 0),
  );

  const supplierReturn = await tx.supplier_returns.create({
    data: {
      supplier_id: args.supplierId,
      return_number: null,
      total_return: grandTotal,
      status: "PENDING",
      notes:
        normalizeText(args.notes) ||
        `Retur gabungan ${prepared.length} item dari Stok Karantina`,
      created_by: args.userId,
    },
  });

  const now = args.sentAt || new Date();
  const returnNumber = `SRQ/${now.getFullYear()}/${String(
    now.getMonth() + 1,
  ).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")}/${String(
    supplierReturn.id,
  ).padStart(6, "0")}`;

  await tx.supplier_returns.update({
    where: { id: supplierReturn.id },
    data: { return_number: returnNumber },
  });

  for (const row of prepared) {
    const returnItem = await qtx.supplier_return_items.create({
      data: {
        supplier_return_id: supplierReturn.id,
        product_id: row.item.product_id,
        quarantine_item_id: row.item.id,
        qty: row.input.qty,
        total: row.totalReturn,
        reason: row.input.reason,
      },
    });

    for (const allocation of row.allocations) {
      const stockBatch = allocation.stock_batch_id
        ? await tx.stock_batches.findUnique({
            where: { id: allocation.stock_batch_id },
          })
        : null;

      await qtx.supplier_return_batches.create({
        data: {
          supplier_return_item_id: returnItem.id,
          stock_batch_id: allocation.stock_batch_id,
          purchase_item_id: stockBatch?.purchase_item_id || null,
          quarantine_batch_allocation_id: allocation.id,
          product_id: row.item.product_id,
          qty: allocation.qty,
          cost_price: allocation.cost_price,
          total_cost: allocation.total_cost,
        },
      });
    }

    await decrementQuarantineAllocations(tx, row.allocations);
    const updatedItem = await setQuarantineRemaining(tx, {
      quarantineItemId: row.item.id,
      delta: -row.input.qty,
      statusWhenZero: "SUPPLIER_RETURN_PENDING",
      statusWhenRemaining: "PARTIAL_SUPPLIER_RETURN",
      userId: args.userId,
    });

    const physicalLocation =
      Number(updatedItem.remaining_qty || 0) > 0 ? "MIXED" : "AT_SUPPLIER";

    await qtx.quarantine_items.update({
      where: { id: row.item.id },
      data: {
        supplier_id: args.supplierId,
        physical_location: physicalLocation,
        supplier_sent_at: now,
        external_return_reference:
          normalizeText(args.externalReference, 150) || null,
      },
    });

    await qtx.quarantine_movements.create({
      data: {
        quarantine_item_id: row.item.id,
        movement_type: "OUT_TO_SUPPLIER_RETURN",
        qty: row.input.qty,
        from_status: row.item.status,
        to_status: updatedItem.status,
        reference_type: "SUPPLIER_RETURN",
        reference_id: supplierReturn.id,
        notes: `${returnNumber} - ${supplier.supplier_name}: ${row.input.reason}`,
        created_by: args.userId,
      },
    });
  }

  return qtx.supplier_returns.findUnique({
    where: { id: supplierReturn.id },
    include: {
      suppliers: true,
      supplier_return_items: {
        include: {
          products: true,
          supplier_return_batches: true,
          quarantine_item: true,
        },
        orderBy: { id: "asc" },
      },
    },
  });
}

async function assertNoPendingSupplierReturn(
  tx: any,
  quarantineItemId: number,
) {
  const pending = await tx.supplier_return_items.findFirst({
    where: {
      quarantine_item_id: quarantineItemId,
      supplier_returns: {
        is: {
          status: "PENDING",
        },
      },
    },
    select: {
      supplier_returns: {
        select: {
          return_number: true,
        },
      },
    },
  });

  if (pending) {
    throw new Error(
      `Barang masih terikat retur supplier ${pending.supplier_returns?.return_number || "PENDING"}. Selesaikan atau batalkan retur tersebut terlebih dahulu`,
    );
  }
}

export const listQuarantineItems = async (req: Request, res: Response) => {
  try {
    const qprisma = prisma as any;
    const status = String(req.query.status || "ACTIVE").toUpperCase();
    const location = String(req.query.location || "ALL").toUpperCase();
    const search = String(req.query.search || "").trim();

    const activeStatuses = [
      "WAITING_INSPECTION",
      "READY_FOR_RESALE",
      "NEEDS_REPAIR",
      "WAITING_SUPPLIER_RETURN",
      "PARTIAL_SUPPLIER_RETURN",
      "SUPPLIER_RETURN_PENDING",
    ];

    const where: any = {};

    if (status === "ACTIVE") {
      where.status = { in: activeStatuses };
    } else if (status !== "ALL") {
      where.status = status;
    }

    if (location === "IN_STORE") {
      where.physical_location = { in: ["IN_STORE", "MIXED"] };
    } else if (location === "AT_SUPPLIER") {
      where.physical_location = { in: ["AT_SUPPLIER", "MIXED"] };
    } else if (location === "RESOLVED") {
      where.physical_location = "RESOLVED";
    }

    if (search) {
      where.OR = [
        { product_name_snapshot: { contains: search, mode: "insensitive" } },
        { source_invoice_snapshot: { contains: search, mode: "insensitive" } },
        { customer_name_snapshot: { contains: search, mode: "insensitive" } },
        { customer_complaint: { contains: search, mode: "insensitive" } },
        { location_note: { contains: search, mode: "insensitive" } },
        { products: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const rawItems = await qprisma.quarantine_items.findMany({
      where,
      include: quarantineInclude,
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
    });

    const items = (rawItems as any[]).map((item) => {
      const inStoreCost = (item.batch_allocations || []).reduce(
        (sum: number, allocation: any) =>
          sum +
          Number(allocation.remaining_qty || 0) *
            Number(allocation.cost_price || 0),
        0,
      );
      const pendingSupplierLinks = (item.supplier_return_items || []).filter(
        (link: any) =>
          String(link.supplier_returns?.status || "").toUpperCase() ===
          "PENDING",
      );
      const pendingSupplierQty = pendingSupplierLinks.reduce(
        (sum: number, link: any) => sum + Number(link.qty || 0),
        0,
      );
      const pendingSupplierCost = pendingSupplierLinks.reduce(
        (sum: number, link: any) =>
          sum +
          (link.supplier_return_batches || []).reduce(
            (batchSum: number, batch: any) =>
              batchSum + Number(batch.total_cost || 0),
            0,
          ),
        0,
      );
      const activeQty =
        Number(item.remaining_qty || 0) + pendingSupplierQty;

      return {
        ...item,
        in_store_qty: Number(item.remaining_qty || 0),
        pending_supplier_qty: pendingSupplierQty,
        active_qty: activeQty,
        active_cost: inStoreCost + pendingSupplierCost,
      };
    });

    const totals = items.reduce(
      (summary, item) => {
        const activeQty = Number(item.active_qty || 0);
        summary.total_items += 1;
        summary.total_qty += activeQty;
        summary.total_cost += Number(item.active_cost || 0);
        if (activeStatuses.includes(String(item.status || ""))) {
          summary.active_items += 1;
        }
        if (["IN_STORE", "MIXED"].includes(String(item.physical_location))) {
          summary.in_store_items += 1;
        }
        if (["AT_SUPPLIER", "MIXED"].includes(String(item.physical_location))) {
          summary.at_supplier_items += 1;
        }
        if (String(item.physical_location) === "RESOLVED") {
          summary.resolved_items += 1;
        }
        return summary;
      },
      {
        total_items: 0,
        active_items: 0,
        total_qty: 0,
        total_cost: 0,
        in_store_items: 0,
        at_supplier_items: 0,
        resolved_items: 0,
      },
    );

    res.setHeader("Cache-Control", "no-store");
    return res.json({ items, summary: totals });
  } catch (error) {
    return errorResponse(res, error, "Gagal mengambil stok karantina");
  }
};

export const getQuarantineItem = async (req: Request, res: Response) => {
  try {
    const qprisma = prisma as any;
    const id = asPositiveId(req.params.id, "ID barang karantina");
    const item = await qprisma.quarantine_items.findUnique({
      where: { id },
      include: quarantineInclude,
    });

    if (!item) {
      return res.status(404).json({ message: "Barang karantina tidak ditemukan" });
    }

    res.setHeader("Cache-Control", "no-store");
    return res.json(item);
  } catch (error) {
    return errorResponse(res, error, "Gagal mengambil detail stok karantina");
  }
};


export const createManualQuarantineItem = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const productId = asPositiveId(req.body?.product_id, "Produk");
    const qty = asPositiveNumber(req.body?.qty, "Qty");
    const supplierId = asOptionalPositiveId(req.body?.supplier_id);
    const physicalLocation = normalizeCode(
      req.body?.physical_location,
      "IN_STORE",
    );
    const stockTreatment = normalizeCode(
      req.body?.stock_treatment,
      "NO_STOCK_CHANGE",
    );
    const conditionCode = normalizeCode(
      req.body?.condition_code,
      "UNINSPECTED",
    );
    const reasonCode = normalizeCode(
      req.body?.reason_code,
      "BARANG_BERMASALAH",
    );
    const complaint = normalizeText(req.body?.customer_complaint);
    const reasonNote = normalizeText(req.body?.reason_note);
    const locationNote = normalizeText(req.body?.location_note, 500);
    const sourceInvoice = normalizeText(req.body?.source_invoice, 120);
    const customerName = normalizeText(req.body?.customer_name, 255);
    const manualCost = Number(req.body?.cost_price || 0);
    const supplierSentAt = parseOptionalDate(req.body?.supplier_sent_at);
    const externalReference = normalizeText(
      req.body?.external_return_reference,
      150,
    );
    const proposedReturnValueRaw = req.body?.proposed_return_value;
    const proposedReturnValue =
      proposedReturnValueRaw === null ||
      proposedReturnValueRaw === undefined ||
      proposedReturnValueRaw === ""
        ? null
        : Number(proposedReturnValueRaw);

    if (!["IN_STORE", "AT_SUPPLIER"].includes(physicalLocation)) {
      return res.status(400).json({
        message: "Lokasi fisik harus IN_STORE atau AT_SUPPLIER",
      });
    }
    if (
      !["MOVE_FROM_SELLABLE", "NO_STOCK_CHANGE"].includes(stockTreatment)
    ) {
      return res.status(400).json({
        message:
          "Perlakuan stok harus MOVE_FROM_SELLABLE atau NO_STOCK_CHANGE",
      });
    }
    if (!complaint) {
      return res.status(400).json({
        message: "Keluhan/kondisi barang wajib diisi",
      });
    }
    if (physicalLocation === "AT_SUPPLIER" && !supplierId) {
      return res.status(400).json({
        message: "Supplier wajib dipilih untuk barang yang sudah di supplier",
      });
    }
    if (!Number.isFinite(manualCost) || manualCost < 0) {
      return res.status(400).json({ message: "HPP manual tidak valid" });
    }
    if (
      proposedReturnValue !== null &&
      (!Number.isFinite(proposedReturnValue) || proposedReturnValue < 0)
    ) {
      return res.status(400).json({
        message: "Nilai retur yang diajukan tidak valid",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const qtx = tx as any;
      const product = await tx.products.findUnique({
        where: { id: productId },
        include: { product_units: true },
      });
      if (!product) throw new Error("Produk tidak ditemukan");

      let allocations: PreparedManualAllocation[];
      let lockedProduct = product;

      if (stockTreatment === "MOVE_FROM_SELLABLE") {
        const prepared = await prepareSellableAllocations(tx, {
          productId,
          qty,
        });
        allocations = prepared.allocations;
        lockedProduct = prepared.product;
      } else {
        const fallbackCost =
          manualCost > 0 ? manualCost : Number(product.cost_price || 0);
        allocations = [
          {
            product_id: productId,
            stock_batch_id: null,
            sale_item_batch_id: null,
            qty,
            cost_price: roundMoney(fallbackCost),
            total_cost: roundMoney(qty * fallbackCost),
          },
        ];
      }

      const quarantineItem = await createQuarantineRecord(tx, {
        productId,
        supplierId,
        sourceType: "MANUAL_LEGACY",
        sourceId: null,
        sourceLineId: null,
        sourceInvoice: sourceInvoice || null,
        customerName: customerName || null,
        productName: product.name,
        unitName: product.base_unit || null,
        sourceQty: qty,
        qty,
        metadata: {
          return_reason_code: reasonCode,
          condition_code: conditionCode,
          customer_complaint: complaint,
          location_note: locationNote || null,
          reason_note: reasonNote || null,
        },
        batches: allocations,
        userId: user?.id || null,
        physicalLocation,
        entryMode: "MANUAL_ENTRY",
        stockTreatment,
        sourceReferenceStatus: "LEGACY_NO_PURCHASE_REFERENCE",
        supplierSentAt:
          physicalLocation === "AT_SUPPLIER"
            ? supplierSentAt || new Date()
            : null,
        externalReturnReference: externalReference || null,
        proposedReturnValue,
        initialStatus:
          physicalLocation === "AT_SUPPLIER"
            ? "WAITING_SUPPLIER_RETURN"
            : null,
      });

      if (stockTreatment === "MOVE_FROM_SELLABLE") {
        await moveSellableToQuarantine(tx, {
          product: lockedProduct,
          allocations,
          qty,
          quarantineItemId: quarantineItem.id,
          userId: user?.id || null,
          notes: `Pindah stok jual ke karantina manual #${quarantineItem.id}: ${complaint}`,
        });
      }

      let supplierReturn = null;
      if (physicalLocation === "AT_SUPPLIER" && supplierId) {
        supplierReturn = await createPendingSupplierReturnForQuarantine(tx, {
          quarantineItemId: quarantineItem.id,
          qty,
          supplierId,
          reason: complaint,
          notes:
            reasonNote ||
            `Barang legacy sudah berada di supplier${externalReference ? ` (${externalReference})` : ""}`,
          userId: user?.id || null,
          sentAt: supplierSentAt || new Date(),
          externalReference: externalReference || null,
          proposedReturnValue,
        });
      }

      const item = await qtx.quarantine_items.findUnique({
        where: { id: quarantineItem.id },
        include: quarantineInclude,
      });

      return { item, supplier_return: supplierReturn };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_MANUAL_CREATED",
      description: `Tambah barang karantina manual: ${result.item?.product_name_snapshot || `produk #${productId}`} qty ${qty}`,
      reference_type: "QUARANTINE",
      reference_id: result.item?.id || null,
    });

    return res.status(201).json(result);
  } catch (error) {
    return errorResponse(res, error, "Gagal menambah barang karantina manual");
  }
};

export const listLegacyExchangeCandidates = async (
  req: Request,
  res: Response,
) => {
  try {
    const qprisma = prisma as any;
    const search = normalizeText(req.query.search, 150).toLocaleLowerCase(
      "id-ID",
    );

    const existing = await qprisma.quarantine_items.findMany({
      where: {
        source_type: "EXCHANGE",
        source_line_id: { not: null },
      },
      select: { source_line_id: true },
    });
    const importedIds = existing
      .map((row: any) => Number(row.source_line_id || 0))
      .filter((id: number) => id > 0);

    const rows = await qprisma.exchange_return_items.findMany({
      where: importedIds.length ? { id: { notIn: importedIds } } : {},
      include: {
        products: true,
        exchange_return_item_batches: {
          include: { stock_batches: true },
          orderBy: { id: "asc" },
        },
        exchange_transactions: {
          include: {
            customers: true,
            sales: {
              include: { customers: true },
            },
          },
        },
      },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      take: 300,
    });

    const candidates = (rows as any[])
      .map((row) => {
        const batches = row.exchange_return_item_batches || [];
        const batchQty = batches.reduce(
          (sum: number, batch: any) => sum + Number(batch.qty || 0),
          0,
        );
        const totalCost = batches.reduce(
          (sum: number, batch: any) => sum + Number(batch.total_cost || 0),
          0,
        );
        const qty = Number(row.qty || 0);
        const costPrice =
          qty > 0 && totalCost > 0
            ? totalCost / qty
            : Number(row.products?.cost_price || 0);
        const exchange = row.exchange_transactions;
        const sale = exchange?.sales;
        const customerName =
          exchange?.customers?.customer_name ||
          sale?.customers?.customer_name ||
          sale?.customer_name ||
          null;
        const text = [
          exchange?.exchange_number,
          sale?.invoice_number,
          customerName,
          row.products?.name,
          row.products?.sku,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("id-ID");

        return {
          candidate_type: "EXCHANGE",
          id: row.id,
          exchange_id: row.exchange_id,
          exchange_number: exchange?.exchange_number || null,
          exchange_date: exchange?.created_at || row.created_at || null,
          sale_id: exchange?.sale_id || null,
          invoice_number: sale?.invoice_number || null,
          customer_id: exchange?.customer_id || sale?.customer_id || null,
          customer_name: customerName,
          product_id: row.product_id,
          product_name: row.products?.name || `Produk #${row.product_id}`,
          sku: row.products?.sku || null,
          unit_name: row.products?.base_unit || null,
          qty,
          cost_price: roundMoney(costPrice),
          total_cost: roundMoney(totalCost || qty * costPrice),
          current_sellable_stock: Number(row.products?.stock || 0),
          historical_batch_qty: roundQuantity(batchQty),
          purchase_reference_available: batches.some(
            (batch: any) =>
              Boolean(
                batch.stock_batches?.purchase_id ||
                  batch.stock_batches?.purchase_item_id,
              ),
          ),
        };
      })
      .filter((candidate) => {
        if (!search) return true;
        return [
          candidate.exchange_number,
          candidate.invoice_number,
          candidate.customer_name,
          candidate.product_name,
          candidate.sku,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("id-ID")
          .includes(search);
      });

    res.setHeader("Cache-Control", "no-store");
    return res.json({ candidates });
  } catch (error) {
    return errorResponse(
      res,
      error,
      "Gagal mengambil kandidat riwayat exchange",
    );
  }
};

export const importLegacyExchangeCandidate = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const candidateId = asPositiveId(req.body?.candidate_id, "Item exchange");
    const stockTreatment = normalizeCode(
      req.body?.stock_treatment,
      "NO_STOCK_CHANGE",
    );
    const physicalLocation = normalizeCode(
      req.body?.physical_location,
      "IN_STORE",
    );
    const supplierId = asOptionalPositiveId(req.body?.supplier_id);
    const complaint = normalizeText(req.body?.customer_complaint);
    const locationNote = normalizeText(req.body?.location_note, 500);
    const supplierSentAt = parseOptionalDate(req.body?.supplier_sent_at);
    const externalReference = normalizeText(
      req.body?.external_return_reference,
      150,
    );

    if (
      ![
        "MOVE_FROM_SELLABLE",
        "NO_STOCK_CHANGE",
        "ITEM_NOT_PRESENT",
      ].includes(stockTreatment)
    ) {
      return res.status(400).json({
        message: "Pilihan perlakuan stok riwayat exchange tidak valid",
      });
    }
    if (!["IN_STORE", "AT_SUPPLIER", "RESOLVED"].includes(physicalLocation)) {
      return res.status(400).json({ message: "Lokasi fisik tidak valid" });
    }
    if (stockTreatment !== "ITEM_NOT_PRESENT" && !complaint) {
      return res.status(400).json({
        message: "Keluhan/kondisi barang wajib diisi",
      });
    }
    if (
      stockTreatment !== "ITEM_NOT_PRESENT" &&
      physicalLocation === "AT_SUPPLIER" &&
      !supplierId
    ) {
      return res.status(400).json({
        message: "Supplier wajib dipilih untuk barang yang sudah di supplier",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const qtx = tx as any;
      await tx.$queryRawUnsafe(
        `SELECT id FROM exchange_return_items WHERE id = $1 FOR UPDATE`,
        candidateId,
      );

      const duplicate = await qtx.quarantine_items.findFirst({
        where: { source_type: "EXCHANGE", source_line_id: candidateId },
      });
      if (duplicate) {
        throw new Error(
          `Item exchange ini sudah masuk Stok Karantina #${duplicate.id}`,
        );
      }

      const sourceItem = await qtx.exchange_return_items.findUnique({
        where: { id: candidateId },
        include: {
          products: true,
          exchange_return_item_batches: {
            include: { stock_batches: true },
            orderBy: { id: "asc" },
          },
          exchange_transactions: {
            include: {
              customers: true,
              sales: { include: { customers: true } },
            },
          },
        },
      });
      if (!sourceItem) throw new Error("Item riwayat exchange tidak ditemukan");

      const qty = Number(sourceItem.qty || 0);
      if (qty <= 0) throw new Error("Qty item exchange tidak valid");
      const exchange = sourceItem.exchange_transactions;
      const sale = exchange?.sales;
      const customerName =
        exchange?.customers?.customer_name ||
        sale?.customers?.customer_name ||
        sale?.customer_name ||
        null;

      const historicalBatches = sourceItem.exchange_return_item_batches || [];
      const historicalTotalCost = historicalBatches.reduce(
        (sum: number, batch: any) => sum + Number(batch.total_cost || 0),
        0,
      );
      const historicalCost =
        historicalTotalCost > 0
          ? historicalTotalCost / qty
          : Number(sourceItem.products?.cost_price || 0);

      let allocations: PreparedManualAllocation[];
      let lockedProduct = sourceItem.products;

      if (stockTreatment === "MOVE_FROM_SELLABLE") {
        const prepared = await prepareSellableAllocations(tx, {
          productId: sourceItem.product_id,
          qty,
        });
        allocations = prepared.allocations;
        lockedProduct = prepared.product;
      } else if (historicalBatches.length > 0) {
        const sourceBatchQty = historicalBatches.reduce(
          (sum: number, batch: any) => sum + Number(batch.qty || 0),
          0,
        );
        if (Math.abs(sourceBatchQty - qty) <= 0.0001) {
          allocations = historicalBatches.map((batch: any) => ({
            product_id: sourceItem.product_id,
            stock_batch_id: batch.stock_batch_id || null,
            sale_item_batch_id: batch.sale_item_batch_id || null,
            qty: Number(batch.qty || 0),
            cost_price: Number(batch.cost_price || 0),
            total_cost: Number(batch.total_cost || 0),
          }));
        } else {
          allocations = [
            {
              product_id: sourceItem.product_id,
              stock_batch_id: null,
              sale_item_batch_id: null,
              qty,
              cost_price: roundMoney(historicalCost),
              total_cost: roundMoney(qty * historicalCost),
            },
          ];
        }
      } else {
        allocations = [
          {
            product_id: sourceItem.product_id,
            stock_batch_id: null,
            sale_item_batch_id: null,
            qty,
            cost_price: roundMoney(historicalCost),
            total_cost: roundMoney(qty * historicalCost),
          },
        ];
      }

      const noPurchaseReference = !historicalBatches.some((batch: any) =>
        Boolean(
          batch.stock_batches?.purchase_id ||
            batch.stock_batches?.purchase_item_id,
        ),
      );
      const isNotPresent = stockTreatment === "ITEM_NOT_PRESENT";

      const quarantineItem = await createQuarantineRecord(tx, {
        productId: sourceItem.product_id,
        supplierId,
        saleId: exchange?.sale_id || null,
        customerId: exchange?.customer_id || sale?.customer_id || null,
        sourceType: "EXCHANGE",
        sourceId: sourceItem.exchange_id,
        sourceLineId: sourceItem.id,
        sourceInvoice: sale?.invoice_number || null,
        customerName,
        productName:
          sourceItem.products?.name || `Produk #${sourceItem.product_id}`,
        unitName: sourceItem.products?.base_unit || null,
        sourceQty: qty,
        qty,
        metadata: {
          return_reason_code: "BARANG_BERMASALAH",
          condition_code: isNotPresent ? "UNSELLABLE" : "UNINSPECTED",
          customer_complaint:
            complaint || "Barang historis sudah tidak berada di toko",
          location_note: locationNote || null,
          reason_note: `Import riwayat ${exchange?.exchange_number || `exchange #${sourceItem.exchange_id}`}`,
        },
        batches: allocations,
        userId: user?.id || null,
        physicalLocation: isNotPresent ? "RESOLVED" : physicalLocation,
        entryMode: "LEGACY_EXCHANGE_IMPORT",
        stockTreatment,
        sourceReferenceStatus: noPurchaseReference
          ? "LEGACY_NO_PURCHASE_REFERENCE"
          : "LINKED_EXCHANGE_BATCH",
        supplierSentAt:
          physicalLocation === "AT_SUPPLIER"
            ? supplierSentAt || new Date()
            : null,
        externalReturnReference: externalReference || null,
        initialStatus: isNotPresent
          ? "HISTORICAL_NOT_PRESENT"
          : physicalLocation === "AT_SUPPLIER"
            ? "WAITING_SUPPLIER_RETURN"
            : null,
      });

      if (stockTreatment === "MOVE_FROM_SELLABLE") {
        await moveSellableToQuarantine(tx, {
          product: lockedProduct,
          allocations,
          qty,
          quarantineItemId: quarantineItem.id,
          userId: user?.id || null,
          notes: `Import exchange lama ${exchange?.exchange_number || sourceItem.exchange_id} ke karantina`,
        });
      }

      if (isNotPresent) {
        await qtx.quarantine_batch_allocations.updateMany({
          where: { quarantine_item_id: quarantineItem.id },
          data: { remaining_qty: 0 },
        });
        await qtx.quarantine_items.update({
          where: { id: quarantineItem.id },
          data: {
            remaining_qty: 0,
            status: "HISTORICAL_NOT_PRESENT",
            physical_location: "RESOLVED",
            resolved_at: new Date(),
            resolved_by: user?.id || null,
          },
        });
        await qtx.quarantine_movements.create({
          data: {
            quarantine_item_id: quarantineItem.id,
            movement_type: "HISTORICAL_REVIEW_NOT_PRESENT",
            qty,
            from_status: "LEGACY_EXCHANGE_REVIEW",
            to_status: "HISTORICAL_NOT_PRESENT",
            reference_type: "EXCHANGE",
            reference_id: sourceItem.exchange_id,
            notes:
              complaint || "Barang sudah tidak ada saat pemeriksaan historis",
            created_by: user?.id || null,
          },
        });
      } else if (physicalLocation === "AT_SUPPLIER" && supplierId) {
        await createPendingSupplierReturnForQuarantine(tx, {
          quarantineItemId: quarantineItem.id,
          qty,
          supplierId,
          reason: complaint,
          notes: `Retur supplier dari import ${exchange?.exchange_number || `exchange #${sourceItem.exchange_id}`}`,
          userId: user?.id || null,
          sentAt: supplierSentAt || new Date(),
          externalReference: externalReference || null,
        });
      }

      return qtx.quarantine_items.findUnique({
        where: { id: quarantineItem.id },
        include: quarantineInclude,
      });
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_LEGACY_EXCHANGE_IMPORTED",
      description: `Import item exchange lama #${candidateId} ke Stok Karantina`,
      reference_type: "QUARANTINE",
      reference_id: result?.id || null,
    });

    return res.status(201).json(result);
  } catch (error) {
    return errorResponse(
      res,
      error,
      "Gagal mengimpor riwayat exchange ke Stok Karantina",
    );
  }
};

export const inspectQuarantineItem = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const id = asPositiveId(req.params.id, "ID barang karantina");
    const resultCode = String(req.body?.result || "").trim().toUpperCase();
    const inspectionNote = String(req.body?.inspection_note || "").trim();

    const statusMap: Record<string, { status: string; condition: string }> = {
      SALEABLE: { status: "READY_FOR_RESALE", condition: "SALEABLE" },
      NEEDS_REPAIR: { status: "NEEDS_REPAIR", condition: "NEEDS_REPAIR" },
      SUPPLIER_RETURN: {
        status: "WAITING_SUPPLIER_RETURN",
        condition: "UNSELLABLE",
      },
      UNSELLABLE: {
        status: "WAITING_SUPPLIER_RETURN",
        condition: "UNSELLABLE",
      },
    };

    const next = statusMap[resultCode];
    if (!next) {
      return res.status(400).json({
        message:
          "Hasil pemeriksaan harus SALEABLE, NEEDS_REPAIR, atau SUPPLIER_RETURN",
      });
    }

    if (!inspectionNote) {
      return res.status(400).json({
        message: "Catatan pemeriksaan wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const qtx = tx as any;
      const item = await qtx.quarantine_items.findUnique({ where: { id } });
      if (!item) throw new Error("Barang karantina tidak ditemukan");
      if (Number(item.remaining_qty || 0) <= 0) {
        throw new Error("Barang karantina sudah selesai diproses");
      }

      await assertNoPendingSupplierReturn(qtx, id);

      const updated = await qtx.quarantine_items.update({
        where: { id },
        data: {
          status: next.status,
          condition_code: next.condition,
          inspection_note: inspectionNote,
          inspected_by: user?.id || null,
          inspected_at: new Date(),
        },
      });

      await qtx.quarantine_movements.create({
        data: {
          quarantine_item_id: id,
          movement_type: "INSPECTION",
          qty: 0,
          from_status: item.status,
          to_status: next.status,
          notes: inspectionNote,
          created_by: user?.id || null,
        },
      });

      return updated;
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_INSPECTED",
      description: `Pemeriksaan stok karantina #${id}: ${resultCode}`,
      reference_type: "QUARANTINE",
      reference_id: id,
    });

    return res.json(result);
  } catch (error) {
    return errorResponse(res, error, "Gagal memeriksa barang karantina");
  }
};

export const releaseQuarantineToStock = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const id = asPositiveId(req.params.id, "ID barang karantina");
    const qty = asPositiveNumber(req.body?.qty, "Qty");
    const notes = String(req.body?.notes || "").trim();

    const result = await prisma.$transaction(async (tx) => {
      const qtx = tx as any;
      await assertNoPendingSupplierReturn(qtx, id);

      const { item, allocations } = await consumeQuarantineAllocations(tx, {
        quarantineItemId: id,
        qty,
      });

      if (
        item.status !== "READY_FOR_RESALE" ||
        !["SALEABLE", "GOOD", "BAIK_DAN_DAPAT_DIJUAL"].includes(
          String(item.condition_code || "").toUpperCase(),
        )
      ) {
        throw new Error(
          "Barang harus diperiksa dan dinyatakan layak dijual terlebih dahulu",
        );
      }

      const product = await tx.products.findUnique({
        where: { id: item.product_id },
      });
      if (!product) throw new Error("Produk tidak ditemukan");

      let restoredBatchQty = 0;

      for (const allocation of allocations) {
        if (Number(allocation.product_id) !== Number(product.id)) {
          throw new Error("Alokasi batch karantina tidak sesuai dengan produk");
        }

        let stockBatchId = Number(allocation.stock_batch_id || 0) || null;

        // Repair otomatis data lama: jika stock_batch_id kosong tetapi
        // sale_item_batch_id masih ada, pulihkan relasi ke batch FIFO asal.
        if (!stockBatchId && allocation.sale_item_batch_id) {
          const saleBatch = await tx.sale_item_batches.findUnique({
            where: { id: Number(allocation.sale_item_batch_id) },
            select: { stock_batch_id: true, product_id: true },
          });

          if (
            saleBatch &&
            Number(saleBatch.product_id) === Number(product.id) &&
            Number(saleBatch.stock_batch_id || 0) > 0
          ) {
            stockBatchId = Number(saleBatch.stock_batch_id);

            // Simpan hasil repair agar aksi berikutnya tidak perlu resolve ulang.
            await qtx.quarantine_batch_allocations.update({
              where: { id: allocation.id },
              data: { stock_batch_id: stockBatchId },
            });
          }
        }

        if (stockBatchId) {
          await tx.$queryRawUnsafe(
            `SELECT id FROM stock_batches WHERE id = $1 FOR UPDATE`,
            stockBatchId,
          );

          const batch = await tx.stock_batches.findUnique({
            where: { id: stockBatchId },
          });
          if (!batch) {
            throw new Error("Batch asal stok karantina tidak ditemukan");
          }
          if (Number(batch.product_id) !== Number(product.id)) {
            throw new Error("Batch asal stok karantina tidak sesuai dengan produk");
          }

          const nextRemaining =
            Number(batch.qty_remaining || 0) + Number(allocation.qty || 0);
          const qtyIn = Number(batch.qty_in || 0);

          if (nextRemaining > qtyIn + 0.0001) {
            throw new Error(
              `Pengembalian ke batch #${stockBatchId} melebihi qty batch asal. ` +
                `Qty masuk ${qtyIn}, hasil pengembalian ${nextRemaining}. ` +
                `Hentikan proses dan cek histori batch agar tidak double restore.`,
            );
          }

          await tx.stock_batches.update({
            where: { id: stockBatchId },
            data: { qty_remaining: nextRemaining },
          });
        } else {
          // Data legacy yang benar-benar tidak mempunyai jejak batch.
          // Tetap WAJIB dibuatkan batch FIFO baru sebelum products.stock ditambah.
          await tx.stock_batches.create({
            data: {
              product_id: product.id,
              supplier_id: item.supplier_id || null,
              purchase_id: null,
              purchase_item_id: null,
              item_role: "MAIN",
              qty_in: allocation.qty,
              qty_remaining: allocation.qty,
              cost_price: allocation.cost_price,
            },
          });
        }

        restoredBatchQty += Number(allocation.qty || 0);
      }

      // Critical invariant: stok produk tidak boleh naik jika seluruh qty belum
      // benar-benar tersedia di stock_batches.
      if (Math.abs(restoredBatchQty - qty) > 0.0001) {
        throw new Error(
          `Restore batch tidak lengkap (${restoredBatchQty} != ${qty}). Stok jual tidak diubah.`,
        );
      }

      const beforeStock = Number(product.stock || 0);
      const afterStock = beforeStock + qty;

      await tx.products.update({
        where: { id: product.id },
        data: { stock: { increment: qty } },
      });

      await decrementQuarantineAllocations(tx, allocations);
      const updated = await setQuarantineRemaining(tx, {
        quarantineItemId: id,
        delta: -qty,
        statusWhenZero: "RELEASED_TO_STOCK",
        statusWhenRemaining: "READY_FOR_RESALE",
        userId: user?.id || null,
      });

      await qtx.quarantine_items.update({
        where: { id },
        data: {
          physical_location:
            Number(updated.remaining_qty || 0) <= 0 ? "RESOLVED" : "IN_STORE",
        },
      });

      const stockMovement = await tx.stock_movements.create({
        data: {
          product_id: product.id,
          user_id: user?.id || null,
          reference_type: "QUARANTINE_RELEASE",
          reference_id: id,
          movement_type: "IN",
          qty,
          before_stock: beforeStock,
          after_stock: afterStock,
          notes: notes || `Dilepas dari stok karantina #${id}`,
        },
      });

      await qtx.quarantine_movements.create({
        data: {
          quarantine_item_id: id,
          movement_type: "OUT_TO_SELLABLE",
          qty,
          from_status: item.status,
          to_status: updated.status,
          reference_type: "STOCK_MOVEMENT",
          reference_id: stockMovement.id,
          notes: notes || "Barang layak dikembalikan ke stok jual",
          created_by: user?.id || null,
        },
      });

      return updated;
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_RELEASED_TO_STOCK",
      description: `Melepas ${qty} stok karantina #${id} ke stok jual dan batch FIFO`,
      reference_type: "QUARANTINE",
      reference_id: id,
    });

    return res.json(result);
  } catch (error) {
    return errorResponse(res, error, "Gagal melepas barang ke stok jual");
  }
};

export const writeOffQuarantineItem = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const id = asPositiveId(req.params.id, "ID barang karantina");
    const qty = asPositiveNumber(req.body?.qty, "Qty");
    const reason = String(req.body?.reason || "").trim();

    if (!reason) {
      return res.status(400).json({ message: "Alasan barang rusak wajib diisi" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const qtx = tx as any;
      await assertNoPendingSupplierReturn(qtx, id);

      const { item, allocations } = await consumeQuarantineAllocations(tx, {
        quarantineItemId: id,
        qty,
      });

      await decrementQuarantineAllocations(tx, allocations);
      const updated = await setQuarantineRemaining(tx, {
        quarantineItemId: id,
        delta: -qty,
        statusWhenZero: "WRITTEN_OFF",
        statusWhenRemaining: item.status,
        userId: user?.id || null,
      });

      await qtx.quarantine_items.update({
        where: { id },
        data: {
          physical_location:
            Number(updated.remaining_qty || 0) <= 0 ? "RESOLVED" : "IN_STORE",
        },
      });

      await qtx.quarantine_movements.create({
        data: {
          quarantine_item_id: id,
          movement_type: "OUT_TO_WRITE_OFF",
          qty,
          from_status: item.status,
          to_status: updated.status,
          reference_type: "QUARANTINE_WRITE_OFF",
          reference_id: id,
          notes: reason,
          created_by: user?.id || null,
        },
      });

      return updated;
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_WRITTEN_OFF",
      description: `Menyatakan ${qty} barang karantina #${id} rusak: ${reason}`,
      reference_type: "QUARANTINE",
      reference_id: id,
    });

    return res.json(result);
  } catch (error) {
    return errorResponse(res, error, "Gagal menyelesaikan barang rusak");
  }
};


export const createBulkSupplierReturnFromQuarantine = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const supplierId = asPositiveId(req.body?.supplier_id, "Supplier");
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const notes = normalizeText(req.body?.notes);
    const sentAt = parseOptionalDate(req.body?.supplier_sent_at) || new Date();
    const externalReference =
      normalizeText(req.body?.external_return_reference, 150) || null;

    if (rawItems.length === 0) {
      return res.status(400).json({
        message: "Pilih minimal satu item karantina untuk diretur",
      });
    }

    if (rawItems.length > 100) {
      return res.status(400).json({
        message: "Maksimal 100 item dalam satu transaksi retur supplier",
      });
    }

    const items = rawItems.map((line: any, index: number) => ({
      quarantineItemId: asPositiveId(
        line?.quarantine_item_id,
        `Item karantina baris ${index + 1}`,
      ),
      qty: asPositiveNumber(line?.qty, `Qty baris ${index + 1}`),
      reason: normalizeText(line?.reason, 1000),
    }));

    const missingReason = items.findIndex((line) => !line.reason);
    if (missingReason >= 0) {
      return res.status(400).json({
        message: `Alasan retur baris ${missingReason + 1} wajib diisi`,
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      return createPendingSupplierReturnForQuarantineBulk(tx, {
        supplierId,
        items,
        notes: notes || null,
        userId: user?.id || null,
        sentAt,
        externalReference,
      });
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_BULK_SENT_TO_SUPPLIER",
      description: `Membuat retur supplier gabungan ${result?.return_number || result?.id} dari ${items.length} item stok karantina`,
      reference_type: "SUPPLIER_RETURN",
      reference_id: result?.id || null,
    });

    return res.status(201).json(result);
  } catch (error) {
    return errorResponse(
      res,
      error,
      "Gagal membuat retur supplier gabungan dari stok karantina",
    );
  }
};

export const createSupplierReturnFromQuarantine = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const id = asPositiveId(req.params.id, "ID barang karantina");
    const qty = asPositiveNumber(req.body?.qty, "Qty retur supplier");
    const supplierId = asPositiveId(req.body?.supplier_id, "Supplier");
    const reason = String(req.body?.reason || "").trim();
    const notes = String(req.body?.notes || "").trim();

    if (!reason) {
      return res.status(400).json({
        message: "Alasan retur supplier wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      return createPendingSupplierReturnForQuarantine(tx, {
        quarantineItemId: id,
        qty,
        supplierId,
        reason,
        notes: notes || null,
        userId: user?.id || null,
        sentAt: parseOptionalDate(req.body?.supplier_sent_at) || new Date(),
        externalReference:
          normalizeText(req.body?.external_return_reference, 150) || null,
      });
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "QUARANTINE_SENT_TO_SUPPLIER",
      description: `Membuat retur supplier dari stok karantina #${id}`,
      reference_type: "SUPPLIER_RETURN",
      reference_id: result?.id || null,
    });

    return res.status(201).json(result);
  } catch (error) {
    return errorResponse(
      res,
      error,
      "Gagal membuat retur supplier dari stok karantina",
    );
  }
};
