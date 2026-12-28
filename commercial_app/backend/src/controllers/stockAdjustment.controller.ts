import { Prisma } from '@prisma/client';
import { Response } from 'express';

import prisma from '../config/prisma';
import { AuthRequest } from '../middlewares/auth.middleware';
import { createActivityLog } from '../utils/activityLog';

type AdjustmentDirection = 'IN' | 'OUT';

type AdjustmentReason =
  | 'STOCK_LOSS'
  | 'DAMAGED'
  | 'INTERNAL_USE'
  | 'OWNER_USE'
  | 'OTHER_OUT'
  | 'STOCK_SURPLUS'
  | 'FOUND_STOCK'
  | 'OPENING_CORRECTION'
  | 'OTHER_IN';

type BatchAllocation = {
  stock_batch_id: number;
  qty: number;
  cost_price: number;
  total_cost: number;
};

type IncomingComponentPreview = {
  product_component_id: number;
  component_product_id: number;
  sku: string;
  name: string;
  base_unit: string;
  system_stock: number;
  incoming_qty: number;
  physical_stock: number;
  cost_price: number;
  total_cost: number;
};

type IncomingBatchInput = {
  qty: number;
  cost_price: number;
  total_cost: number;
  notes?: string | null;
};

type IncomingBatchPayload = {
  qty?: unknown;
  cost_price?: unknown;
  costPrice?: unknown;
  notes?: unknown;
};

const OUT_REASONS = new Set<AdjustmentReason>([
  'OPENING_CORRECTION',
  'STOCK_LOSS',
  'DAMAGED',
  'INTERNAL_USE',
  'OWNER_USE',
  'OTHER_OUT',
]);

const IN_REASONS = new Set<AdjustmentReason>([
  'STOCK_SURPLUS',
  'FOUND_STOCK',
  'OPENING_CORRECTION',
  'OTHER_IN',
]);

const REASON_LABELS: Record<AdjustmentReason, string> = {
  STOCK_LOSS: 'Selisih / barang hilang',
  DAMAGED: 'Barang rusak',
  INTERNAL_USE: 'Pemakaian operasional toko',
  OWNER_USE: 'Pemakaian sendiri / owner',
  OTHER_OUT: 'Pengeluaran stok lainnya',
  STOCK_SURPLUS: 'Stok fisik lebih',
  FOUND_STOCK: 'Barang ditemukan',
  OPENING_CORRECTION: 'Koreksi stok awal',
  OTHER_IN: 'Penambahan stok lainnya',
};

function roundQuantity(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toFiniteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function formatQuantity(value: number) {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

function parseReason(value: unknown): AdjustmentReason | null {
  if (typeof value !== 'string') return null;

  const normalized = value.trim().toUpperCase() as AdjustmentReason;

  if (OUT_REASONS.has(normalized) || IN_REASONS.has(normalized)) {
    return normalized;
  }

  return null;
}


function parseIncomingBatchPayload(value: unknown): IncomingBatchPayload[] {
  if (value === null || value === undefined || value === '') {
    return [];
  }

  let parsed = value;

  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch (_error) {
      throw new Error('Format rincian batch stok masuk tidak valid');
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Rincian batch stok masuk harus berupa daftar');
  }

  return parsed as IncomingBatchPayload[];
}

function buildIncomingBatchInputs(args: {
  totalQty: number;
  suggestedCost: number;
  singleCost?: number;
  rawBatches?: unknown;
}): IncomingBatchInput[] {
  const totalQty = roundQuantity(args.totalQty);

  if (totalQty <= 0) return [];

  const rawBatches = parseIncomingBatchPayload(args.rawBatches);

  if (rawBatches.length === 0) {
    const costPrice =
      Number.isFinite(args.singleCost) && Number(args.singleCost || 0) > 0
        ? roundMoney(Number(args.singleCost || 0))
        : roundMoney(args.suggestedCost);

    if (costPrice <= 0) {
      throw new Error(
        'Modal stok lebih wajib diisi karena produk belum mempunyai riwayat modal',
      );
    }

    return [
      {
        qty: totalQty,
        cost_price: costPrice,
        total_cost: roundMoney(totalQty * costPrice),
        notes: null,
      },
    ];
  }

  const batches = rawBatches.map((batch, index) => {
    const qty = roundQuantity(toFiniteNumber(batch.qty));
    const costPrice = roundMoney(
      toFiniteNumber(batch.cost_price ?? batch.costPrice),
    );
    const notes =
      typeof batch.notes === 'string' && batch.notes.trim()
        ? batch.notes.trim()
        : null;

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`Qty batch masuk baris ${index + 1} harus lebih dari 0`);
    }

    if (!Number.isFinite(costPrice) || costPrice <= 0) {
      throw new Error(
        `Modal/HPP batch masuk baris ${index + 1} harus lebih dari 0`,
      );
    }

    return {
      qty,
      cost_price: costPrice,
      total_cost: roundMoney(qty * costPrice),
      notes,
    };
  });

  const batchQtyTotal = roundQuantity(
    batches.reduce((sum, batch) => sum + batch.qty, 0),
  );

  if (Math.abs(batchQtyTotal - totalQty) > 0.0001) {
    throw new Error(
      `Total qty rincian batch (${formatQuantity(
        batchQtyTotal,
      )}) harus sama dengan selisih stok masuk (${formatQuantity(totalQty)})`,
    );
  }

  return batches;
}

function sumIncomingBatchCost(batches: IncomingBatchInput[]) {
  return roundMoney(
    batches.reduce((sum, batch) => sum + Number(batch.total_cost || 0), 0),
  );
}

function getWeightedCostPrice(batches: IncomingBatchInput[]) {
  const totalQty = roundQuantity(
    batches.reduce((sum, batch) => sum + Number(batch.qty || 0), 0),
  );
  const totalCost = sumIncomingBatchCost(batches);

  return totalQty > 0 ? roundMoney(totalCost / totalQty) : 0;
}

async function getSuggestedSurplusCost(
  tx: Prisma.TransactionClient,
  productId: number,
  productCostPrice: number,
) {
  const latestBatch = await tx.stock_batches.findFirst({
    where: {
      product_id: productId,
      cost_price: {
        gt: 0,
      },
    },
    orderBy: [
      {
        created_at: 'desc',
      },
      {
        id: 'desc',
      },
    ],
    select: {
      cost_price: true,
    },
  });

  const latestBatchCost = Number(latestBatch?.cost_price || 0);

  if (latestBatchCost > 0) {
    return roundMoney(latestBatchCost);
  }

  return roundMoney(productCostPrice);
}

async function buildOutgoingAllocations(
  tx: Prisma.TransactionClient,
  productId: number,
  quantity: number,
  batchStrategy: string | null | undefined,
) {
  const strategy =
    String(batchStrategy || 'FIFO').toUpperCase() === 'LIFO'
      ? 'LIFO'
      : 'FIFO';

  const batches = await tx.stock_batches.findMany({
    where: {
      product_id: productId,
      qty_remaining: {
        gt: 0,
      },
    },
    orderBy: [
      {
        created_at: strategy === 'FIFO' ? 'asc' : 'desc',
      },
      {
        id: strategy === 'FIFO' ? 'asc' : 'desc',
      },
    ],
    select: {
      id: true,
      qty_remaining: true,
      cost_price: true,
      created_at: true,
    },
  });

  const availableQuantity = roundQuantity(
    batches.reduce(
      (sum, batch) => sum + Number(batch.qty_remaining || 0),
      0,
    ),
  );

  if (availableQuantity + 0.0001 < quantity) {
    throw new Error(
      `Qty batch tidak cukup. Stok batch tersedia ${formatQuantity(
        availableQuantity,
      )}, sedangkan adjustment membutuhkan ${formatQuantity(quantity)}.`,
    );
  }

  let remaining = quantity;
  const allocations: BatchAllocation[] = [];

  for (const batch of batches) {
    if (remaining <= 0) break;

    const batchRemaining = Number(batch.qty_remaining || 0);
    const takeQty = roundQuantity(Math.min(batchRemaining, remaining));

    if (takeQty <= 0) continue;

    const costPrice = roundMoney(Number(batch.cost_price || 0));
    const totalCost = roundMoney(takeQty * costPrice);

    allocations.push({
      stock_batch_id: batch.id,
      qty: takeQty,
      cost_price: costPrice,
      total_cost: totalCost,
    });

    remaining = roundQuantity(remaining - takeQty);
  }

  if (remaining > 0.0001) {
    throw new Error(
      `Alokasi batch belum lengkap. Masih tersisa ${formatQuantity(
        remaining,
      )}.`,
    );
  }

  return {
    strategy,
    available_quantity: availableQuantity,
    allocations,
    total_cost: roundMoney(
      allocations.reduce(
        (sum, allocation) => sum + allocation.total_cost,
        0,
      ),
    ),
  };
}


async function buildIncomingComponentPreviews(
  tx: Prisma.TransactionClient,
  parentProductId: number,
  adjustmentQty: number,
) {
  const componentLinks = await tx.product_components.findMany({
    where: {
      parent_product_id: parentProductId,
      is_active: true,
      included_on_purchase: true,
    },
    select: {
      id: true,
      quantity: true,
      default_cost_amount: true,
      component_product: {
        select: {
          id: true,
          sku: true,
          name: true,
          base_unit: true,
          stock: true,
          cost_price: true,
        },
      },
    },
    orderBy: {
      id: 'asc',
    },
  });

  const previews: IncomingComponentPreview[] = [];

  for (const link of componentLinks) {
    const componentProduct = link.component_product;
    const componentQty = roundQuantity(
      adjustmentQty * Number(link.quantity || 0),
    );

    if (componentQty <= 0) continue;

    const defaultComponentCost = roundMoney(
      Number(link.default_cost_amount || 0),
    );

    const appliedCost =
      defaultComponentCost > 0
        ? defaultComponentCost
        : await getSuggestedSurplusCost(
            tx,
            componentProduct.id,
            Number(componentProduct.cost_price || 0),
          );

    previews.push({
      product_component_id: link.id,
      component_product_id: componentProduct.id,
      sku: componentProduct.sku,
      name: componentProduct.name,
      base_unit: componentProduct.base_unit,
      system_stock: roundQuantity(Number(componentProduct.stock || 0)),
      incoming_qty: componentQty,
      physical_stock: roundQuantity(
        Number(componentProduct.stock || 0) + componentQty,
      ),
      cost_price: appliedCost,
      total_cost: roundMoney(componentQty * appliedCost),
    });
  }

  return previews;
}


async function createIncomingComponentStockAdjustments(
  tx: Prisma.TransactionClient,
  args: {
    parentProductId: number;
    parentProductName: string;
    parentIncomingBatches: BatchAllocation[];
    reason: AdjustmentReason;
    notes: string;
    userId?: number | null;
  },
) {
  const componentLinks = await tx.product_components.findMany({
    where: {
      parent_product_id: args.parentProductId,
      is_active: true,
      included_on_purchase: true,
    },
    select: {
      id: true,
      quantity: true,
      default_cost_amount: true,
      component_product: {
        select: {
          id: true,
          sku: true,
          name: true,
          base_unit: true,
          stock: true,
          cost_price: true,
        },
      },
    },
    orderBy: {
      id: 'asc',
    },
  });

  const componentAdjustments = [];

  for (const link of componentLinks) {
    const componentProduct = link.component_product;
    const componentQtyPerParent = Number(link.quantity || 0);

    if (componentQtyPerParent <= 0) continue;

    const defaultComponentCost = roundMoney(
      Number(link.default_cost_amount || 0),
    );

    const componentCost =
      defaultComponentCost > 0
        ? defaultComponentCost
        : await getSuggestedSurplusCost(
            tx,
            componentProduct.id,
            Number(componentProduct.cost_price || 0),
          );

    if (componentCost <= 0) {
      throw new Error(
        `Modal komponen ${componentProduct.name} wajib diisi sebelum stok komponen bisa ditambahkan`,
      );
    }

    const componentBatchInputs = args.parentIncomingBatches
      .map((parentBatch) => {
        const qty = roundQuantity(parentBatch.qty * componentQtyPerParent);

        if (qty <= 0) return null;

        return {
          parent_stock_batch_id: parentBatch.stock_batch_id,
          qty,
          cost_price: componentCost,
          total_cost: roundMoney(qty * componentCost),
        };
      })
      .filter(Boolean) as Array<{
      parent_stock_batch_id: number;
      qty: number;
      cost_price: number;
      total_cost: number;
    }>;

    const totalComponentQty = roundQuantity(
      componentBatchInputs.reduce((sum, batch) => sum + batch.qty, 0),
    );

    if (totalComponentQty <= 0) continue;

    const systemStock = roundQuantity(Number(componentProduct.stock || 0));
    const physicalStock = roundQuantity(systemStock + totalComponentQty);
    const componentTotalCost = roundMoney(
      componentBatchInputs.reduce(
        (sum, batch) => sum + Number(batch.total_cost || 0),
        0,
      ),
    );

    const componentAdjustment = await tx.stock_adjustments.create({
      data: {
        product_id: componentProduct.id,
        user_id: args.userId || null,
        system_stock: systemStock,
        physical_stock: physicalStock,
        difference: totalComponentQty,
        direction: 'IN',
        reason: args.reason,
        total_cost: componentTotalCost,
        impact_type: 'INVENTORY_SURPLUS',
        notes: [
          `Komponen otomatis dari stock adjustment ${args.parentProductName}`,
          args.notes || null,
        ]
          .filter(Boolean)
          .join(' | '),
      },
    });

    const componentBatches = [];

    for (const batchInput of componentBatchInputs) {
      const componentBatch = await tx.stock_batches.create({
        data: {
          product_id: componentProduct.id,
          parent_stock_batch_id: batchInput.parent_stock_batch_id,
          product_component_id: link.id,
          item_role: 'COMPONENT',
          qty_in: batchInput.qty,
          qty_remaining: batchInput.qty,
          cost_price: batchInput.cost_price,
        },
        select: {
          id: true,
        },
      });

      await tx.stock_adjustment_batches.create({
        data: {
          stock_adjustment_id: componentAdjustment.id,
          stock_batch_id: componentBatch.id,
          qty: batchInput.qty,
          cost_price: batchInput.cost_price,
          total_cost: batchInput.total_cost,
          direction: 'IN',
        },
      });

      componentBatches.push({
        stock_batch_id: componentBatch.id,
        parent_stock_batch_id: batchInput.parent_stock_batch_id,
        qty: batchInput.qty,
        cost_price: batchInput.cost_price,
        total_cost: batchInput.total_cost,
      });
    }

    const updatedComponentProduct = await tx.products.update({
      where: {
        id: componentProduct.id,
      },
      data: {
        stock: physicalStock,
      },
      select: {
        id: true,
        name: true,
        base_unit: true,
        stock: true,
      },
    });

    await tx.stock_movements.create({
      data: {
        product_id: componentProduct.id,
        user_id: args.userId || null,
        reference_type: 'STOCK_ADJUSTMENT_COMPONENT',
        reference_id: componentAdjustment.id,
        movement_type: 'ADJUSTMENT_IN',
        qty: totalComponentQty,
        before_stock: systemStock,
        after_stock: physicalStock,
        notes: [
          `Komponen otomatis dari ${args.parentProductName}`,
          `Nilai persediaan masuk ${formatRupiah(componentTotalCost)}`,
          args.notes || null,
        ]
          .filter(Boolean)
          .join(' | '),
      },
    });

    componentAdjustments.push({
      adjustment: componentAdjustment,
      product: updatedComponentProduct,
      product_component_id: link.id,
      qty: totalComponentQty,
      cost_price: componentCost,
      total_cost: componentTotalCost,
      batches: componentBatches,
    });
  }

  return componentAdjustments;
}

export const previewStockAdjustment = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const productId = Number(req.query.product_id);
    const physicalStock = toFiniteNumber(req.query.physical_stock);
    const requestedSurplusCost = toFiniteNumber(
      req.query.surplus_cost_price,
    );
    const requestedIncomingBatches =
      req.query.incoming_batches_json || req.query.surplus_batches_json;

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({
        message: 'Produk tidak valid',
      });
    }

    if (!Number.isFinite(physicalStock) || physicalStock < 0) {
      return res.status(400).json({
        message: 'Stok fisik tidak valid',
      });
    }

    const preview = await prisma.$transaction(async (tx) => {
      const product = await tx.products.findUnique({
        where: {
          id: productId,
        },
        select: {
          id: true,
          sku: true,
          name: true,
          base_unit: true,
          stock: true,
          cost_price: true,
          batch_strategy: true,
          item_type: true,
          track_stock: true,
        },
      });

      if (!product) {
        throw new Error('Produk tidak ditemukan');
      }

      if (
        String(product.item_type || 'STOCK').toUpperCase() === 'SERVICE' ||
        product.track_stock === false
      ) {
        throw new Error(
          'Jasa / non-stok tidak dapat diproses melalui Stock Adjustment',
        );
      }

      const systemStock = roundQuantity(Number(product.stock || 0));
      const finalPhysicalStock = roundQuantity(physicalStock);
      const difference = roundQuantity(finalPhysicalStock - systemStock);

      if (difference === 0) {
        return {
          product,
          direction: 'SAME' as const,
          system_stock: systemStock,
          physical_stock: finalPhysicalStock,
          difference,
          total_cost: 0,
          suggested_cost_price: 0,
          batch_strategy: product.batch_strategy || 'FIFO',
          allocations: [],
        };
      }

      if (difference < 0) {
        const outgoing = await buildOutgoingAllocations(
          tx,
          product.id,
          Math.abs(difference),
          product.batch_strategy,
        );

        return {
          product,
          direction: 'OUT' as const,
          system_stock: systemStock,
          physical_stock: finalPhysicalStock,
          difference,
          total_cost: outgoing.total_cost,
          suggested_cost_price: 0,
          batch_strategy: outgoing.strategy,
          available_batch_qty: outgoing.available_quantity,
          allocations: outgoing.allocations,
        };
      }

      const suggestedCost = await getSuggestedSurplusCost(
        tx,
        product.id,
        Number(product.cost_price || 0),
      );

      const incoming_batches = buildIncomingBatchInputs({
        totalQty: difference,
        suggestedCost,
        singleCost: requestedSurplusCost,
        rawBatches: requestedIncomingBatches,
      });

      const main_total_cost = sumIncomingBatchCost(incoming_batches);
      const appliedCost = getWeightedCostPrice(incoming_batches);

      const component_previews = await buildIncomingComponentPreviews(
        tx,
        product.id,
        difference,
      );

      const component_total_cost = roundMoney(
        component_previews.reduce(
          (sum, component) => sum + component.total_cost,
          0,
        ),
      );

      return {
        product,
        direction: 'IN' as const,
        system_stock: systemStock,
        physical_stock: finalPhysicalStock,
        difference,
        total_cost: main_total_cost,
        component_total_cost,
        inventory_total_cost: roundMoney(
          main_total_cost + component_total_cost,
        ),
        suggested_cost_price: suggestedCost,
        applied_cost_price: appliedCost,
        batch_strategy: product.batch_strategy || 'FIFO',
        allocations: [],
        incoming_batches,
        component_previews,
      };
    });

    return res.json(preview);
  } catch (error) {
    console.error('Preview stock adjustment failed:', error);

    return res.status(400).json({
      message:
        error instanceof Error
          ? error.message
          : 'Gagal membuat preview stock adjustment',
    });
  }
};

export const createStockAdjustment = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;

    const productId = Number(req.body.product_id);
    const physicalStockInput = toFiniteNumber(req.body.physical_stock);
    const reason = parseReason(req.body.reason);
    const notes =
      typeof req.body.notes === 'string'
        ? req.body.notes.trim()
        : '';
    const surplusCostInput = toFiniteNumber(
      req.body.surplus_cost_price,
    );
    const rawIncomingBatches = req.body.incoming_batches;

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({
        message: 'Produk tidak valid',
      });
    }

    if (!Number.isFinite(physicalStockInput) || physicalStockInput < 0) {
      return res.status(400).json({
        message: 'Stok fisik tidak valid',
      });
    }

    if (!reason) {
      return res.status(400).json({
        message: 'Alasan stock adjustment wajib dipilih',
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.products.findUnique({
        where: {
          id: productId,
        },
        select: {
          id: true,
          sku: true,
          name: true,
          base_unit: true,
          stock: true,
          cost_price: true,
          batch_strategy: true,
          item_type: true,
          track_stock: true,
        },
      });

      if (!product) {
        throw new Error('Produk tidak ditemukan');
      }

      if (
        String(product.item_type || 'STOCK').toUpperCase() === 'SERVICE' ||
        product.track_stock === false
      ) {
        throw new Error(
          'Jasa / non-stok tidak dapat diproses melalui Stock Adjustment',
        );
      }

      const systemStock = roundQuantity(Number(product.stock || 0));
      const physicalStock = roundQuantity(physicalStockInput);
      const difference = roundQuantity(physicalStock - systemStock);

      if (difference === 0) {
        throw new Error('Tidak ada selisih stok');
      }

      const direction: AdjustmentDirection =
        difference > 0 ? 'IN' : 'OUT';

      if (direction === 'OUT' && !OUT_REASONS.has(reason)) {
        throw new Error(
          'Alasan yang dipilih tidak sesuai untuk stok berkurang',
        );
      }

      if (direction === 'IN' && !IN_REASONS.has(reason)) {
        throw new Error(
          'Alasan yang dipilih tidak sesuai untuk stok bertambah',
        );
      }

      const requestedAffectProfit =
        req.body.affect_profit === undefined
          ? undefined
          : Boolean(req.body.affect_profit);

      const isStockCorrectionOnly =
        direction === 'OUT' && reason === 'OPENING_CORRECTION';

      const affectProfit =
        direction === 'OUT'
          ? isStockCorrectionOnly
            ? false
            : requestedAffectProfit ?? true
          : false;

      const adjustmentQty = roundQuantity(Math.abs(difference));
      let totalCost = 0;
      let allocations: BatchAllocation[] = [];
      let incomingBatchId: number | null = null;
      let appliedCostPrice = 0;
      let componentAdjustments: Awaited<
        ReturnType<typeof createIncomingComponentStockAdjustments>
      > = [];

      if (direction === 'OUT') {
        const outgoing = await buildOutgoingAllocations(
          tx,
          product.id,
          adjustmentQty,
          product.batch_strategy,
        );

        allocations = outgoing.allocations;
        totalCost = outgoing.total_cost;

        for (const allocation of allocations) {
          await tx.stock_batches.update({
            where: {
              id: allocation.stock_batch_id,
            },
            data: {
              qty_remaining: {
                decrement: allocation.qty,
              },
            },
          });
        }
      } else {
        const suggestedCost = await getSuggestedSurplusCost(
          tx,
          product.id,
          Number(product.cost_price || 0),
        );

        const incomingBatches = buildIncomingBatchInputs({
          totalQty: adjustmentQty,
          suggestedCost,
          singleCost: surplusCostInput,
          rawBatches: rawIncomingBatches,
        });

        totalCost = sumIncomingBatchCost(incomingBatches);
        appliedCostPrice = getWeightedCostPrice(incomingBatches);

        for (const batchInput of incomingBatches) {
          const incomingBatch = await tx.stock_batches.create({
            data: {
              product_id: product.id,
              qty_in: batchInput.qty,
              qty_remaining: batchInput.qty,
              cost_price: batchInput.cost_price,
              item_role: 'MAIN',
            },
            select: {
              id: true,
            },
          });

          incomingBatchId = incomingBatchId || incomingBatch.id;
          allocations.push({
            stock_batch_id: incomingBatch.id,
            qty: batchInput.qty,
            cost_price: batchInput.cost_price,
            total_cost: batchInput.total_cost,
          });
        }
      }

      const adjustment = await tx.stock_adjustments.create({
        data: {
          product_id: product.id,
          user_id: user?.id || null,
          system_stock: systemStock,
          physical_stock: physicalStock,
          difference,
          direction,
          reason,
          total_cost: totalCost,
          impact_type:
            direction === 'OUT'
              ? affectProfit
                ? 'INVENTORY_LOSS'
                : 'INVENTORY_CORRECTION'
              : 'INVENTORY_SURPLUS',
          notes: notes || null,
        },
      });

      await tx.stock_adjustment_batches.createMany({
        data: allocations.map((allocation) => ({
          stock_adjustment_id: adjustment.id,
          stock_batch_id: allocation.stock_batch_id,
          qty: allocation.qty,
          cost_price: allocation.cost_price,
          total_cost: allocation.total_cost,
          direction,
        })),
      });

      if (direction === 'IN' && allocations.length > 0) {
        componentAdjustments = await createIncomingComponentStockAdjustments(
          tx,
          {
            parentProductId: product.id,
            parentProductName: product.name,
            parentIncomingBatches: allocations,
            reason,
            notes,
            userId: user?.id || null,
          },
        );
      }

      const updatedProduct = await tx.products.update({
        where: {
          id: product.id,
        },
        data: {
          stock: physicalStock,
        },
      });

      const reasonLabel = REASON_LABELS[reason];
      const impactLabel =
        direction === 'OUT'
          ? affectProfit
            ? `Kerugian HPP ${formatRupiah(totalCost)}`
            : `Koreksi stok tanpa kerugian ${formatRupiah(totalCost)}`
          : `Nilai persediaan masuk ${formatRupiah(totalCost)}`;

      await tx.stock_movements.create({
        data: {
          product_id: product.id,
          user_id: user?.id || null,
          reference_type: 'STOCK_ADJUSTMENT',
          reference_id: adjustment.id,
          movement_type:
            direction === 'IN'
              ? 'ADJUSTMENT_IN'
              : affectProfit
              ? 'ADJUSTMENT_OUT'
              : 'ADJUSTMENT_OUT_CORR',
          qty: adjustmentQty,
          before_stock: systemStock,
          after_stock: physicalStock,
          notes: [reasonLabel, impactLabel, notes]
            .filter(Boolean)
            .join(' | '),
        },
      });

      return {
        adjustment,
        product: updatedProduct,
        direction,
        reason,
        reason_label: reasonLabel,
        total_cost: totalCost,
        affect_profit: affectProfit,
        impact_type:
          direction === 'OUT'
            ? affectProfit
              ? 'INVENTORY_LOSS'
              : 'INVENTORY_CORRECTION'
            : 'INVENTORY_SURPLUS',
        cost_price:
          direction === 'IN'
            ? appliedCostPrice
            : null,
        incoming_batch_id: incomingBatchId,
        incoming_batch_ids: allocations.map((allocation) => allocation.stock_batch_id),
        allocations,
        component_adjustments: componentAdjustments,
        component_total_cost: roundMoney(
          componentAdjustments.reduce(
            (sum, component) => sum + Number(component.total_cost || 0),
            0,
          ),
        ),
        inventory_total_cost: roundMoney(
          totalCost +
            componentAdjustments.reduce(
              (sum, component) => sum + Number(component.total_cost || 0),
              0,
            ),
        ),
      };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'STOCK_ADJUSTMENT',
      description: `${result.reason_label} ${result.product.name}: ${formatQuantity(
        Number(result.adjustment.system_stock),
      )} menjadi ${formatQuantity(
        Number(result.adjustment.physical_stock),
      )} ${result.product.base_unit} | ${
        result.direction === 'OUT'
          ? result.affect_profit
            ? `Kerugian ${formatRupiah(result.total_cost)}`
            : `Koreksi stok tanpa kerugian ${formatRupiah(result.total_cost)}`
          : `Surplus persediaan ${formatRupiah(result.total_cost)}`
      }${
        result.component_adjustments.length > 0
          ? ` | Komponen otomatis ${result.component_adjustments.length} item`
          : ''
      }`,
      reference_type: 'PRODUCT',
      reference_id: result.product.id,
    });

    return res.status(201).json(result);
  } catch (error) {
    console.error('Create stock adjustment failed:', error);

    return res.status(400).json({
      message:
        error instanceof Error
          ? error.message
          : 'Gagal melakukan stock adjustment',
    });
  }
};
