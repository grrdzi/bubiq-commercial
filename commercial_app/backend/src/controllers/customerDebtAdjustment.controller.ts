import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import type { AuthRequest } from "../middlewares/auth.middleware";
import { parseThirdPartyCents, formatThirdPartyCents } from "../services/commercialPassThroughLedger.service";
import { reviewThirdPartyLedgerSnapshot } from "../services/commercialPaymentAllocationPreview.service";
import { loadThirdPartyReviewSnapshot, stageThirdPartyAssessment, stageThirdPartyRemittance, stageThirdPartyRefund, ThirdPartyLifecycleBlocked, assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { assertNoLegacyMarkupPayload, CommercialLegacyMarkupError } from "../services/commercialInputPolicy.service";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import {
  deductSaleStock,
  type PreparedSaleItem,
} from "../services/saleStockDeduction.service";
import { applyIncludedComponentSetHpp } from "../services/saleComponentSetHpp.service";
import {
  assertActiveDebtSale,
  getDebtAdjustmentStatus,
  loadDebtSaleForResponse,
  restoreDebtSaleItemStock,
  restoreFullDebtItemForTitipan,
  TitipanFullRestoreError,
  toPositiveDebtNumber,
} from "../services/debtSaleAdjustment.service";
import { resolveProductReward } from "../services/productReward.service";
import {
  createDebtAdjustmentThrIncrease,
  createDebtAdjustmentThrReversal,
  resolveHistoricalSaleItemRewardSnapshot,
  promotePendingThrForSale,
  syncThrCashReserveForSale,
} from "../services/thr.service";

type DebtSaleItemPayload = {
  product_id?: unknown;
  unit_name?: unknown;
  qty?: unknown;
  unit_price?: unknown;
  discount?: unknown;
  group_name?: unknown;
  include_component?: unknown;
  product_component_id?: unknown;
};

type DebtReturnItemPayload = {
  sale_item_id?: unknown;
  qty?: unknown;
  notes?: unknown;
  stock_destination?: unknown;
  return_reason_code?: unknown;
  condition_code?: unknown;
  customer_complaint?: unknown;
  location_note?: unknown;
};


export const addDebtSaleItems = async (
  req: Request,
  res: Response,
) => {
  try {
    assertNoLegacyMarkupPayload(req.body);
    const user = (req as any).user;
    const saleId = Number(req.params.id || 0);
    const items = Array.isArray(req.body?.items) ? req.body.items as DebtSaleItemPayload[] : [];
    const notes = String(req.body?.notes || "").trim();

    if (!Number.isInteger(saleId) || saleId <= 0) {
      return res.status(400).json({
        message: "ID nota tidak valid",
      });
    }

    if (items.length === 0) {
      return res.status(400).json({
        message: "Item tambahan wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      await assertNoThirdPartyHistoryForMutation(tx, saleId);
      const sale = await tx.sales.findUnique({
        where: {
          id: saleId,
        },
      });

      if (!sale) {
        throw new Error("Nota tidak ditemukan");
      }

      assertActiveDebtSale(sale);

      const preparedItems: PreparedSaleItem[] = [];
      let addTotal = 0;

      for (const rawItem of items) {
        const productId = Number(rawItem.product_id || 0);
        const product = await tx.products.findUnique({
          where: { id: productId },
          include: {
            product_classification: {
              select: {
                reward_enabled: true,
                reward_amount: true,
              },
            },
          },
        });

        if (!product || product.is_active === false) {
          throw new Error("Product not found");
        }

        const productReward = resolveProductReward(product);

        const productUnit = await tx.product_units.findFirst({
          where: {
            product_id: product.id,
            unit_name: String(rawItem.unit_name || "").trim(),
            is_sellable: true,
          },
        });

        if (!productUnit) {
          throw new Error(
            `Satuan ${String(rawItem.unit_name || "")} untuk ${product.name} tidak dapat dijual`,
          );
        }

        const qty = toPositiveDebtNumber(rawItem.qty, `Qty ${product.name}`);
        const conversionQty = toPositiveDebtNumber(
          productUnit.conversion_qty,
          `Konversi satuan ${product.name}`,
        );
        const convertedQty = qty * conversionQty;
        const unitPrice = Math.max(Number(rawItem.unit_price || 0), 0);
        const itemDiscount = Math.max(Number(rawItem.discount || 0), 0);
        const totalPrice = qty * unitPrice - itemDiscount;

        if (totalPrice < 0) {
          throw new Error(`Diskon ${product.name} tidak valid`);
        }

        const mainBatchAllocations = await deductSaleStock(tx, {
          productId: product.id,
          convertedQty,
          userId: user?.id || null,
          invoiceNumber: `${sale.invoice_number} / tambah hutang`,
        });

        const mainSourceIndex = preparedItems.length;

        preparedItems.push({
          product_id: product.id,
          product_unit_id: productUnit.id,
          qty,
          unit_price: unitPrice,
          discount: itemDiscount,
          total_price: totalPrice,
          converted_qty: convertedQty,
          group_name: String(rawItem.group_name || "").trim() || null,
          batch_allocations: mainBatchAllocations,
          item_role: "MAIN",
          parent_source_index: null,
          product_component_id: null,
          reward_amount_per_unit: productReward.amount_per_unit,
          reward_source: productReward.source,
        });

        addTotal += totalPrice;

        if (!rawItem.include_component) {
          continue;
        }

        const requestedRelationId = Number(rawItem.product_component_id || 0);
        const relation = await tx.product_components.findFirst({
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

        if (!relation || !relation.component_product) {
          throw new Error(
            `Konfigurasi control box untuk ${product.name} tidak ditemukan`,
          );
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
          throw new Error(
            `Satuan control box ${componentProduct.name} tidak ditemukan`,
          );
        }

        const componentQty = qty * Number(relation.quantity || 1);
        const componentConvertedQty =
          componentQty * Number(componentUnit.conversion_qty || 1);

        const physicalComponentBatchAllocations = await deductSaleStock(tx, {
          productId: componentProduct.id,
          convertedQty: componentConvertedQty,
          userId: user?.id || null,
          invoiceNumber: `${sale.invoice_number} / tambah hutang`,
        });

        const componentBatchAllocations = relation.included_on_purchase
          ? await applyIncludedComponentSetHpp(tx, {
              physicalAllocations: physicalComponentBatchAllocations,
              mainBatchAllocations,
              productComponentId: relation.id,
              componentProductId: componentProduct.id,
              componentConvertedQty,
            })
          : physicalComponentBatchAllocations;

        preparedItems.push({
          product_id: componentProduct.id,
          product_unit_id: componentUnit.id,
          qty: componentQty,
          unit_price: 0,
          discount: 0,
          total_price: 0,
          converted_qty: componentConvertedQty,
          group_name: String(rawItem.group_name || "").trim() || null,
          batch_allocations: componentBatchAllocations,
          item_role: "COMPONENT",
          parent_source_index: mainSourceIndex,
          product_component_id: relation.id,
          reward_amount_per_unit: 0,
          reward_source: "NONE",
        });
      }

      if (addTotal <= 0) {
        throw new Error("Total tambahan item harus lebih dari 0");
      }

      const adjustment = await tx.sale_debt_adjustments.create({
        data: {
          sale_id: sale.id,
          customer_id: sale.customer_id,
          adjustment_type: "ADD_ITEM",
          total_amount: addTotal,
          notes: notes || null,
          created_by: user?.id || null,
        },
      });

      const createdSaleItemIds: number[] = [];

      for (let sourceIndex = 0; sourceIndex < preparedItems.length; sourceIndex++) {
        const sourceItem = preparedItems[sourceIndex];
        const parentSaleItemId =
          sourceItem.parent_source_index !== null
            ? createdSaleItemIds[sourceItem.parent_source_index] || null
            : null;

        const createdSaleItem = await tx.sale_items.create({
          data: {
            sale_id: sale.id,
            product_id: sourceItem.product_id,
            product_unit_id: sourceItem.product_unit_id,
            qty: sourceItem.qty,
            unit_price: sourceItem.unit_price,
            discount: sourceItem.discount,
            total_price: sourceItem.total_price,
            converted_qty: sourceItem.converted_qty,
            group_name: sourceItem.group_name,
            parent_sale_item_id: parentSaleItemId,
            product_component_id: sourceItem.product_component_id,
            item_role: sourceItem.item_role,
            reward_amount_per_unit: sourceItem.reward_amount_per_unit,
            reward_source: sourceItem.reward_source,
          },
        });

        createdSaleItemIds[sourceIndex] = createdSaleItem.id;

        for (const allocation of sourceItem.batch_allocations) {
          await tx.sale_item_batches.create({
            data: {
              sale_item_id: createdSaleItem.id,
              stock_batch_id: allocation.stock_batch_id,
              product_id: allocation.product_id,
              qty: allocation.qty,
              cost_price: allocation.cost_price,
              total_cost: allocation.total_cost,
            },
          });
        }

        await tx.sale_debt_adjustment_items.create({
          data: {
            adjustment_id: adjustment.id,
            sale_item_id: createdSaleItem.id,
            product_id: sourceItem.product_id,
            product_unit_id: sourceItem.product_unit_id,
            direction: "ADD",
            qty: sourceItem.qty,
            converted_qty: sourceItem.converted_qty,
            unit_price: sourceItem.unit_price,
            discount: sourceItem.discount,
            total_amount: sourceItem.total_price,
            notes: notes || null,
          },
        });
      }

      // Item yang ditambahkan melalui Kelola Piutang Aktif sebelumnya hanya
      // menambah sale_items/hutang, tetapi tidak membuat ledger THR tambahan.
      // Gunakan snapshot reward yang sudah disimpan pada setiap sale_item agar
      // perubahan rule klasifikasi di masa depan tidak mengubah histori.
      if (!sale.product_thr_disabled) {
        const addedThr = preparedItems.reduce(
          (summary, item) => {
            const qty = Number(item.qty || 0);
            const amountPerUnit = Math.max(
              Number(item.reward_amount_per_unit || 0),
              0,
            );

            if (qty <= 0 || amountPerUnit <= 0) return summary;

            summary.qty += qty;
            summary.amount += qty * amountPerUnit;
            return summary;
          },
          { qty: 0, amount: 0 },
        );

        if (addedThr.amount > 0) {
          await createDebtAdjustmentThrIncrease(tx, {
            adjustmentId: adjustment.id,
            saleId: sale.id,
            customerId: sale.customer_id || null,
            qty: addedThr.qty,
            amount: addedThr.amount,
          });
        }
      }

      const paidAmount = Number(sale.paid_amount || 0);
      const newRemainingAmount = Number(sale.remaining_amount || 0) + addTotal;

      await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          subtotal: {
            increment: addTotal,
          },
          grand_total: {
            increment: addTotal,
          },
          remaining_amount: newRemainingAmount,
          actual_payment_target: {
            increment: addTotal,
          },
          payment_status: getDebtAdjustmentStatus({
            paidAmount,
            remainingAmount: newRemainingAmount,
          }),
          settled_at: null,
        },
      });

      return loadDebtSaleForResponse(tx, sale.id);
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "ADJUST_CUSTOMER_DEBT_ADD_ITEM",
      description: `Menambah item ke nota hutang #${saleId}`,
      reference_type: "SALE",
      reference_id: saleId,
    });

    return res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menambah item ke hutang aktif",
    });
  }
};

export const returnDebtSaleItems = async (
  req: Request,
  res: Response,
) => {
  try {
    assertNoLegacyMarkupPayload(req.body);
    const user = (req as any).user;
    const saleId = Number(req.params.id || 0);
    const items = Array.isArray(req.body?.items) ? req.body.items as DebtReturnItemPayload[] : [];
    const notes = String(req.body?.notes || "").trim();

    if (!Number.isInteger(saleId) || saleId <= 0) {
      return res.status(400).json({
        message: "ID nota tidak valid",
      });
    }

    if (items.length === 0) {
      return res.status(400).json({
        message: "Item yang dibatalkan wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      await assertNoThirdPartyHistoryForMutation(tx, saleId);
      const sale = await tx.sales.findUnique({
        where: {
          id: saleId,
        },
      });

      if (!sale) {
        throw new Error("Nota tidak ditemukan");
      }

      assertActiveDebtSale(sale);

      const adjustment = await tx.sale_debt_adjustments.create({
        data: {
          sale_id: sale.id,
          customer_id: sale.customer_id,
          adjustment_type: "RETURN_ITEM",
          total_amount: 0,
          notes: notes || null,
          created_by: user?.id || null,
        },
      });

      let returnTotal = 0;

      const returnedThr = {
        qty: 0,
        amount: 0,
      };

      for (const rawItem of items) {
        const saleItemId = Number(rawItem.sale_item_id || 0);
        const qty = toPositiveDebtNumber(rawItem.qty, "Qty batal");
        const itemNotes = String(rawItem.notes || notes || "").trim();
        const quarantineMetadata = {
          stock_destination: rawItem.stock_destination,
          return_reason_code: rawItem.return_reason_code,
          condition_code: rawItem.condition_code,
          customer_complaint: rawItem.customer_complaint,
          location_note: rawItem.location_note,
          reason_note: itemNotes,
        };

        const saleItem = await tx.sale_items.findFirst({
          where: {
            id: saleItemId,
            sale_id: sale.id,
          },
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
        });

        if (!saleItem) {
          throw new Error("Item nota tidak ditemukan");
        }

        if (String(saleItem.item_role || "MAIN").toUpperCase() === "COMPONENT") {
          throw new Error("Pilih item utama, bukan komponen control box");
        }

        /*
        * Snapshot THR harus mengikuti histori transaksi,
        * bukan klasifikasi produk saat ini.
        */
        let rewardAmountPerUnit = 0;

        if (saleItem.reward_amount_per_unit !== null) {
          rewardAmountPerUnit = Math.max(
            Number(saleItem.reward_amount_per_unit || 0),
            0,
          );
        } else {
          const historicalReward =
            await resolveHistoricalSaleItemRewardSnapshot(
              tx,
              saleItem.id,
            );

          rewardAmountPerUnit = Math.max(
            Number(historicalReward.amount_per_unit || 0),
            0,
          );
        }

        /*
        * Hanya main item yang membawa THR.
        * Component control box tidak dihitung lagi.
        */
        if (
          !sale.product_thr_disabled &&
          rewardAmountPerUnit > 0
        ) {
          returnedThr.qty += qty;
          returnedThr.amount += qty * rewardAmountPerUnit;
        }

        const currentQty = Number(saleItem.qty || 0);
        const ratio = qty / currentQty;

        const mainResult = await restoreDebtSaleItemStock(tx, {
          adjustmentId: adjustment.id,
          saleItem,
          qty,
          userId: user?.id || null,
          invoiceNumber: sale.invoice_number,
          saleId: sale.id,
          customerId: sale.customer_id || null,
          customerName: sale.customer_name || null,
          quarantineMetadata,
          notes: itemNotes || null,
        });

        returnTotal += mainResult.lineTotal;

        for (const componentItem of saleItem.component_sale_items) {
          const componentQty = Number(componentItem.qty || 0) * ratio;

          if (componentQty <= 0) continue;

          await restoreDebtSaleItemStock(tx, {
            adjustmentId: adjustment.id,
            saleItem: componentItem,
            qty: componentQty,
            userId: user?.id || null,
            invoiceNumber: sale.invoice_number,
            saleId: sale.id,
            customerId: sale.customer_id || null,
            customerName: sale.customer_name || null,
            quarantineMetadata,
            notes: itemNotes || null,
          });
        }
      }

      if (returnTotal <= 0) {
        throw new Error("Total item yang dibatalkan harus lebih dari 0");
      }

      const oldRemainingAmount = Number(sale.remaining_amount || 0);

      if (returnTotal > oldRemainingAmount + 0.0001) {
        throw new Error(
          "Nominal pembatalan item melebihi sisa piutang. Lakukan pelunasan/refund/penyesuaian manual terlebih dahulu.",
        );
      }

      /*
        * RETURN_ITEM eligible harus mempunyai pasangan THR reversal.
        *
        * Karena fitur ini hanya boleh digunakan pada nota hutang aktif
        * (remaining_amount > 0), reversal dibuat sebagai PENDING.
        *
        * Saat nota kemudian dilunasi, promotePendingThrForSale()
        * akan mempromosikan +THR dan -THR bersama-sama.
        */
        if (
          !sale.product_thr_disabled &&
          returnedThr.amount > 0
        ) {
          await createDebtAdjustmentThrReversal(tx, {
            adjustmentId: adjustment.id,
            saleId: sale.id,
            customerId: sale.customer_id || null,
            qty: returnedThr.qty,
            amount: returnedThr.amount,
          });
        }

      const paidAmount = Number(sale.paid_amount || 0);
      const newRemainingAmount = Math.max(oldRemainingAmount - returnTotal, 0);

      await tx.sale_debt_adjustments.update({
        where: {
          id: adjustment.id,
        },
        data: {
          total_amount: -returnTotal,
        },
      });

      const settledAt =
        newRemainingAmount <= 0
          ? new Date()
          : sale.settled_at;

      await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          subtotal: {
            decrement: returnTotal,
          },
          grand_total: {
            decrement: returnTotal,
          },
          remaining_amount: newRemainingAmount,
          actual_payment_target: {
            decrement: returnTotal,
          },
          payment_status: getDebtAdjustmentStatus({
            paidAmount,
            remainingAmount: newRemainingAmount,
          }),
          settled_at: settledAt,
        },
      });

      /*
      * Jika pembatalan item membuat sisa piutang menjadi 0,
      * invoice otomatis settled.
      *
      * Jangan biarkan THR masih PENDING.
      */
      if (newRemainingAmount <= 0) {
        await promotePendingThrForSale(tx, {
          saleId: sale.id,
          earnedAt: settledAt || new Date(),
        });

        await syncThrCashReserveForSale(tx, {
          saleId: sale.id,
          userId: user?.id || null,
          description:
            `Sinkronisasi THR setelah penyesuaian piutang ${sale.invoice_number}`,
        });
      }

      return loadDebtSaleForResponse(tx, sale.id);
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "ADJUST_CUSTOMER_DEBT_RETURN_ITEM",
      description: `Membatalkan item dari nota hutang #${saleId}`,
      reference_type: "SALE",
      reference_id: saleId,
    });

    return res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membatalkan item hutang aktif",
    });
  }
};


async function ensureDebtSalePrintSnapshot(
  tx: Prisma.TransactionClient,
  saleId: number,
) {
  const existingCount = await tx.sale_print_items.count({
    where: {
      sale_id: saleId,
      is_active: true,
    },
  });

  if (existingCount > 0) return;

  const saleItems = await tx.sale_items.findMany({
    where: {
      sale_id: saleId,
      qty: { gt: 0 },
      item_role: { not: "COMPONENT" },
    },
    include: {
      products: true,
      product_units: true,
    },
    orderBy: { id: "asc" },
  });

  for (let index = 0; index < saleItems.length; index += 1) {
    const item = saleItems[index];

    await tx.sale_print_items.create({
      data: {
        sale_id: saleId,
        source_sale_item_id: item.id,
        product_id: item.product_id,
        product_unit_id: item.product_unit_id,
        name_snapshot: item.products?.name || `Item #${item.id}`,
        unit_name_snapshot: item.product_units?.unit_name || null,
        qty: item.qty,
        unit_price: item.unit_price,
        total_price: item.total_price,
        item_type_snapshot:
          String(item.products?.item_type || "STOCK").toUpperCase() ===
          "SERVICE"
            ? "SERVICE"
            : "PRODUCT",
        show_qty:
          String(item.products?.item_type || "STOCK").toUpperCase() !==
          "SERVICE",
        sort_order: index,
        source_type: "ACTUAL_MODIFIED",
        charge_mode: "ACTUAL",
        is_active: true,
      },
    });
  }
}

// M4H: staged atomic ADD. The public route remains HTTP 503 until cancellation,
// remittance, return/exchange/void/refund, UI and integration gates are complete.
// Never activate this handler alone. Existing OWNER middleware must remain.
export const addDebtPassThroughService = async (
  req: Request,
  res: Response,
) => {
  res.setHeader("Cache-Control", "no-store");
  const actor = (req as AuthRequest).user;
  if (!actor || actor.role !== "OWNER" || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    return res.status(403).json({ message: "Akses OWNER diperlukan." });
  }
  try {
    assertNoLegacyMarkupPayload(req.body);
    const rawId = req.params.id;
    if (typeof rawId !== "string" || !/^[1-9]\d*$/.test(rawId) ||
        !Number.isSafeInteger(Number(rawId)) || Number(rawId) > 2147483647) {
      return res.status(400).json({ message: "ID nota tidak valid." });
    }
    const saleId = Number(rawId);
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["name", "payee_name", "amount", "notes", "idempotency_key"].includes(k))) {
      return res.status(400).json({ message: "Payload jasa titipan tidak valid." });
    }
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    const payeeName = typeof body.payee_name === "string" ? body.payee_name.trim().replace(/\s+/g, " ") : "";
    const notes = body.notes == null ? "" : typeof body.notes === "string" ? body.notes.trim() : null;
    const requestKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    if (!name || name.length > 255 || !payeeName || payeeName.length > 255 ||
        notes === null || notes.length > 1000 || !/^[A-Za-z0-9._:-]{12,100}$/.test(requestKey)) {
      return res.status(400).json({ message: "Nama jasa, penerima, catatan, atau kunci permintaan tidak valid." });
    }
    const idempotencyKey = `CMBQ-ADD-${requestKey}`;
    const maxSaleCents = 999999999999n; // Decimal(12,2)
    let amount: bigint;
    try {
      amount = parseThirdPartyCents(body.amount);
      if (amount <= 0n || amount > maxSaleCents) throw new Error("out of range");
    } catch {
      return res.status(400).json({ message: "Nominal harus positif, maksimal dua desimal dan sesuai batas nota." });
    }
    const amountText = formatThirdPartyCents(amount);
    const conflict = (message: string): never => { throw new ThirdPartyLifecycleBlocked(message); };
    const storedCents = (value: unknown) => {
      try { return parseThirdPartyCents(String(value)); }
      catch { return conflict("Nominal nota tidak valid; perlu rekonsiliasi."); }
    };

    const result = await prisma.$transaction(async (tx) => {
      // Same sale-row lock as customer payment posting. Serializable is an
      // additional defense, not a replacement for future cross-path locking.
      const rows = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE
      `);
      if (rows.length !== 1) conflict("Nota tidak ditemukan.");

      // Check the committed operation before current eligibility: a replay
      // must never create another obligation, even after subsequent payment.
      const prior = await tx.third_party_liability_events.findUnique({
        where: { idempotency_key: idempotencyKey },
        select: {
          event_type: true, amount: true, notes: true, created_by: true,
          customer_payment_id: true, financial_entry_id: true,
          obligation: { select: { id: true, sale_id: true, sale_print_item_id: true,
            payee_name: true, service_name: true } },
        },
      });
      if (prior) {
        if (prior.event_type !== "ASSESS" || prior.obligation.sale_id !== saleId ||
            prior.obligation.sale_print_item_id === null || prior.created_by !== actor.id ||
            prior.obligation.payee_name !== payeeName || prior.obligation.service_name !== name ||
            storedCents(prior.amount) !== amount || (prior.notes ?? "") !== notes ||
            prior.customer_payment_id !== null || prior.financial_entry_id !== null) {
          conflict("Kunci permintaan sudah digunakan untuk payload berbeda.");
        }
        return { sale_id: saleId, obligation_id: prior.obligation.id,
          print_item_id: prior.obligation.sale_print_item_id, state: "ALREADY_ASSESSED" as const };
      }

      const sale = await tx.sales.findUnique({ where: { id: saleId } });
      if (!sale) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      // Deliberately stage only the unpaid, ordinary Commercial debt subset.
      // Partially paid/legacy/COD and historical corrections need separate review.
      if (sale.cancelled_at || sale.settled_at || sale.is_legacy_debt ||
          sale.transaction_type !== "DEBT" || sale.payment_status !== "DEBT" ||
          sale.payment_term !== "IMMEDIATE" || sale.delivery_status !== "NOT_REQUIRED" ||
          !sale.customer_id || storedCents(sale.paid_amount) !== 0n ||
          storedCents(sale.change_amount) !== 0n) {
        conflict("Penetapan titipan ini hanya disiapkan untuk nota hutang Commercial aktif yang belum pernah dibayar.");
      }
      const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!snapshot) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      if (snapshot.customer_payments.length || snapshot._count.returns || snapshot._count.exchange_transactions) {
        conflict("Riwayat pembayaran, retur, atau exchange perlu rekonsiliasi terlebih dahulu.");
      }
      const before = reviewThirdPartyLedgerSnapshot(snapshot);
      if (before.state === "REVIEW_REQUIRED") {
        conflict("Ledger titipan sebelumnya belum konsisten; tidak boleh menambah kewajiban.");
      }
      const storeBill = storedCents(sale.grand_total);
      const partnerBill = storedCents(sale.pass_through_total);
      const oldTotal = storeBill + partnerBill;
      if (oldTotal <= 0n || storedCents(sale.actual_payment_target) !== oldTotal ||
          storedCents(sale.remaining_amount) !== oldTotal) {
        conflict("Tagihan dan piutang nota tidak cocok; perlu rekonsiliasi.");
      }
      const newTotal = oldTotal + amount;
      const newPartner = partnerBill + amount;
      if (newTotal > maxSaleCents || newPartner > maxSaleCents) {
        conflict("Penambahan melebihi batas nominal nota.");
      }

      // Existing receipt snapshot logic; canonical rows already present are
      // not overwritten. No merchandise/FIFO/HPP/THR changes.
      await ensureDebtSalePrintSnapshot(tx, saleId);
      const last = await tx.sale_print_items.findFirst({
        where: { sale_id: saleId }, orderBy: { sort_order: "desc" },
        select: { sort_order: true },
      });
      if (last && last.sort_order >= 2147483647) conflict("Urutan nota melebihi batas.");
      const row = await tx.sale_print_items.create({
        data: {
          sale_id: saleId, name_snapshot: name, qty: 1, unit_price: amountText,
          total_price: amountText, item_type_snapshot: "SERVICE", show_qty: false,
          sort_order: (last?.sort_order ?? 0) + 1, source_type: "SERVICE",
          charge_mode: "PASS_THROUGH", is_active: true,
        },
      });
      await tx.sales.update({
        where: { id: saleId },
        data: {
          pass_through_total: formatThirdPartyCents(newPartner),
          actual_payment_target: formatThirdPartyCents(newTotal),
          remaining_amount: formatThirdPartyCents(newTotal),
          payment_status: "DEBT",
          settled_at: null,
        },
      });
      const assessed = await stageThirdPartyAssessment(tx, {
        saleId, printItemId: row.id, payeeName, serviceName: name,
        createdBy: actor.id, idempotencyKey, notes: notes || null,
      });
      await tx.sale_debt_adjustments.create({
        data: {
          sale_id: saleId, customer_id: sale.customer_id, adjustment_type: "ADD_PASS_THROUGH",
          total_amount: amountText, notes: notes || `Tambah jasa titipan: ${name}`, created_by: actor.id,
        },
      });
      // Record activity inside this transaction, not after commit.
      await tx.activity_logs.create({
        data: {
          user_id: actor.id, action: "ADD_PASS_THROUGH_SERVICE",
          description: `Menambahkan jasa titipan ${name} sebesar ${amountText} pada ${sale.invoice_number}`,
          reference_type: "SALE", reference_id: saleId,
        },
      });

      const after = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!after || reviewThirdPartyLedgerSnapshot(after).state !== "STRUCTURE_OK" ||
          storedCents(after.grand_total) !== storeBill || storedCents(after.pass_through_total) !== newPartner ||
          storedCents(after.paid_amount) !== 0n || after.customer_payments.length !== 0) {
        conflict("Pemeriksaan ledger setelah penetapan gagal; transaksi dibatalkan.");
      }
      const updated = await tx.sales.findUnique({
        where: { id: saleId }, select: { actual_payment_target: true, remaining_amount: true },
      });
      if (!updated || storedCents(updated.actual_payment_target) !== newTotal ||
          storedCents(updated.remaining_amount) !== newTotal) {
        conflict("Pemeriksaan nilai tagihan setelah penetapan gagal; transaksi dibatalkan.");
      }
      // Minimal acknowledgement; caller must refresh debt list/review. Do not
      // return the existing full users relation (includes password field).
      return { sale_id: saleId, obligation_id: assessed.obligationId,
        print_item_id: row.id, state: "ASSESSED" as const };
    }, { isolationLevel: "Serializable" });
    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }
    if (error instanceof ThirdPartyLifecycleBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_RETRY_SAME_KEY",
        message: "Konflik transaksi. Muat ulang nota dan ulangi dengan kunci permintaan yang sama." });
    }
    console.error("Commercial staged titipan assessment failed:", error);
    return res.status(500).json({ message: "Penetapan jasa titipan gagal. Jangan ulangi dengan kunci baru sebelum status dipastikan." });
  }
};

// M4I: staged unpaid REDUCE/cancel. Public mutation route remains HTTP 503.
// Never activate until UI, remittance and cross-path settlement safety are ready.
export const updateDebtPassThroughService = async (
  req: Request,
  res: Response,
) => {
  res.setHeader("Cache-Control", "no-store");
  const actor = (req as AuthRequest).user;
  if (!actor || actor.role !== "OWNER" || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    return res.status(403).json({ message: "Akses OWNER diperlukan." });
  }
  try {
    assertNoLegacyMarkupPayload(req.body);
    const validId = (value: unknown): value is string => typeof value === "string" &&
      /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647;
    if (!validId(req.params.id) || !validId(req.params.printItemId)) {
      return res.status(400).json({ message: "ID nota atau jasa titipan tidak valid." });
    }
    const saleId = Number(req.params.id);
    const printItemId = Number(req.params.printItemId);
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["cancel", "amount", "expected_amount", "notes", "idempotency_key"].includes(k)) ||
        typeof body.cancel !== "boolean") {
      return res.status(400).json({ message: "Payload pengurangan titipan tidak valid." });
    }
    const cancel = body.cancel;
    const notes = body.notes == null ? "" : typeof body.notes === "string" ? body.notes.trim() : null;
    const requestKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    if (notes === null || notes.length > 1000 || !/^[A-Za-z0-9._:-]{12,96}$/.test(requestKey)) {
      return res.status(400).json({ message: "Catatan atau kunci permintaan tidak valid." });
    }
    const key = `CMBQ-ADJUST-${requestKey}`;
    const maxSaleCents = 999999999999n;
    let expected: bigint;
    let target: bigint;
    try {
      expected = parseThirdPartyCents(body.expected_amount);
      target = cancel && body.amount == null ? 0n : parseThirdPartyCents(body.amount);
      if (expected <= 0n || expected > maxSaleCents || target >= expected ||
          (cancel ? target !== 0n : target <= 0n)) throw new Error("invalid reduction");
    } catch {
      return res.status(400).json({ message: "Nominal pengurangan wajib lebih kecil dari nominal awal. Gunakan pembatalan untuk target nol." });
    }
    const reduced = expected - target;
    const expectedText = formatThirdPartyCents(expected);
    const targetText = formatThirdPartyCents(target);
    const reducedText = formatThirdPartyCents(reduced);
    // Persist exact normalized request evidence in the REDUCE event's notes.
    // One namespace covers reduce and cancel so a reused key cannot change type.
    const operationNotes = JSON.stringify({ stage: "M4I", cancel,
      expected_amount: expectedText, target_amount: targetText, notes });
    const conflict = (message: string): never => { throw new ThirdPartyLifecycleBlocked(message); };
    const storedCents = (value: unknown) => {
      try { return parseThirdPartyCents(String(value)); }
      catch { return conflict("Nominal nota tidak valid; perlu rekonsiliasi."); }
    };

    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE
      `);
      if (rows.length !== 1) conflict("Nota tidak ditemukan.");

      // Replay before checking active status; a committed cancel made the
      // print row inactive. Same-key replay never changes current balances.
      const prior = await tx.third_party_liability_events.findUnique({
        where: { idempotency_key: key },
        select: { event_type: true, amount: true, notes: true, created_by: true,
          customer_payment_id: true, financial_entry_id: true,
          obligation: { select: { id: true, sale_id: true, sale_print_item_id: true } },
        },
      });
      if (prior) {
        if (prior.event_type !== "REDUCE" || prior.obligation.sale_id !== saleId ||
            prior.obligation.sale_print_item_id !== printItemId || prior.created_by !== actor.id ||
            prior.notes !== operationNotes || storedCents(prior.amount) !== reduced ||
            prior.customer_payment_id !== null || prior.financial_entry_id !== null) {
          conflict("Kunci permintaan sudah digunakan untuk payload berbeda.");
        }
        return { sale_id: saleId, obligation_id: prior.obligation.id,
          print_item_id: printItemId, state: "ALREADY_REDUCED" as const };
      }

      const sale = await tx.sales.findUnique({ where: { id: saleId } });
      if (!sale) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      if (sale.cancelled_at || sale.settled_at || sale.is_legacy_debt ||
          sale.transaction_type !== "DEBT" || sale.payment_status !== "DEBT" ||
          sale.payment_term !== "IMMEDIATE" || sale.delivery_status !== "NOT_REQUIRED" ||
          !sale.customer_id || storedCents(sale.paid_amount) !== 0n ||
          storedCents(sale.change_amount) !== 0n) {
        conflict("Pengurangan ini hanya disiapkan untuk nota hutang Commercial aktif yang belum pernah dibayar.");
      }
      const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!snapshot) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      if (snapshot.customer_payments.length || snapshot._count.returns || snapshot._count.exchange_transactions) {
        conflict("Riwayat pembayaran, retur, atau exchange perlu rekonsiliasi terlebih dahulu.");
      }
      const review = reviewThirdPartyLedgerSnapshot(snapshot);
      if (review.state !== "STRUCTURE_OK") conflict("Ledger titipan belum konsisten.");

      const item = await tx.sale_print_items.findFirst({
        where: { id: printItemId, sale_id: saleId, charge_mode: "PASS_THROUGH", is_active: true },
        select: { id: true, name_snapshot: true, total_price: true, unit_price: true, qty: true },
      });
      if (!item || storedCents(item.total_price) !== expected ||
          storedCents(item.unit_price) !== expected || storedCents(item.qty) !== 100n) {
        throw new ThirdPartyLifecycleBlocked("Baris jasa titipan berubah atau tidak valid; muat ulang nota.");
      }
      const obligation = snapshot.third_party_service_obligations.find(o => o.sale_print_item_id === item.id);
      if (!obligation) throw new ThirdPartyLifecycleBlocked("Kewajiban jasa titipan tidak ditemukan.");
      const ledger = review.obligations.find(o => o.id === obligation.id);
      if (!ledger || storedCents(ledger.balance.billed) !== expected ||
          obligation.entries.some(e => !["ASSESS", "REDUCE"].includes(e.event_type) ||
            e.customer_payment_id !== null || e.financial_entry_id !== null)) {
        conflict("Kewajiban sudah memiliki aktivitas dana atau nominal berbeda.");
      }
      const storeBill = storedCents(sale.grand_total);
      const partnerBill = storedCents(sale.pass_through_total);
      const oldTotal = storeBill + partnerBill;
      if (oldTotal <= 0n || storedCents(sale.actual_payment_target) !== oldTotal ||
          storedCents(sale.remaining_amount) !== oldTotal || partnerBill < reduced) {
        conflict("Tagihan dan piutang nota tidak cocok; perlu rekonsiliasi.");
      }
      const newPartner = partnerBill - reduced;
      const newTotal = oldTotal - reduced;
      // The zero-whole-invoice settlement/THR workflow is not part of M4I.
      // Do not implicitly mark a sale paid or promote a reward with no payment.
      if (newTotal <= 0n) conflict("Pembatalan seluruh nilai nota memerlukan alur penyelesaian terpisah.");

      // Cancel retains the last billed amount (and historical name) on the
      // inactive receipt row; partial reduction updates only current price.
      await tx.sale_print_items.update({
        where: { id: item.id },
        data: cancel ? {
          is_active: false, cancelled_at: new Date(), cancelled_by: actor.id,
          cancel_reason: notes || "Jasa titipan dibatalkan",
        } : { unit_price: targetText, total_price: targetText },
      });
      await tx.third_party_liability_events.create({
        data: { obligation_id: obligation.id, event_type: "REDUCE", amount: reducedText,
          idempotency_key: key, notes: operationNotes, created_by: actor.id },
      });
      await tx.sales.update({
        where: { id: saleId },
        data: {
          pass_through_total: formatThirdPartyCents(newPartner),
          actual_payment_target: formatThirdPartyCents(newTotal),
          remaining_amount: formatThirdPartyCents(newTotal),
          payment_status: "DEBT", settled_at: null,
        },
      });
      await tx.sale_debt_adjustments.create({
        data: { sale_id: saleId, customer_id: sale.customer_id,
          adjustment_type: cancel ? "CANCEL_PASS_THROUGH" : "UPDATE_PASS_THROUGH",
          total_amount: `-${reducedText}`, notes: notes || `${cancel ? "Batalkan" : "Kurangi"} jasa titipan: ${item.name_snapshot}`,
          created_by: actor.id },
      });
      await tx.activity_logs.create({
        data: { user_id: actor.id, action: cancel ? "CANCEL_PASS_THROUGH_SERVICE" : "UPDATE_PASS_THROUGH_SERVICE",
          description: `${cancel ? "Membatalkan" : "Mengurangi"} jasa titipan ${item.name_snapshot} sebesar ${reducedText} pada ${sale.invoice_number}`,
          reference_type: "SALE", reference_id: saleId },
      });

      const after = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!after || reviewThirdPartyLedgerSnapshot(after).state !== "STRUCTURE_OK" ||
          storedCents(after.grand_total) !== storeBill || storedCents(after.pass_through_total) !== newPartner ||
          storedCents(after.paid_amount) !== 0n || after.customer_payments.length !== 0) {
        conflict("Pemeriksaan ledger setelah pengurangan gagal; transaksi dibatalkan.");
      }
      const updated = await tx.sales.findUnique({
        where: { id: saleId }, select: { actual_payment_target: true, remaining_amount: true },
      });
      if (!updated || storedCents(updated.actual_payment_target) !== newTotal ||
          storedCents(updated.remaining_amount) !== newTotal) {
        conflict("Pemeriksaan tagihan setelah pengurangan gagal; transaksi dibatalkan.");
      }
      return { sale_id: saleId, obligation_id: obligation.id, print_item_id: item.id,
        state: cancel ? "CANCELLED" as const : "REDUCED" as const };
    }, { isolationLevel: "Serializable" });
    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }
    if (error instanceof ThirdPartyLifecycleBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_RETRY_SAME_KEY",
        message: "Konflik transaksi. Muat ulang nota dan ulangi dengan kunci permintaan yang sama." });
    }
    console.error("Commercial staged titipan reduction failed:", error);
    return res.status(500).json({ message: "Pengurangan jasa titipan gagal. Jangan ulangi dengan kunci baru sebelum status dipastikan." });
  }
};

// M4J: staged full item conversion; mutation endpoint remains HTTP 503.
// Only activate after all payment, cancellation, remittance and UI gates close.
export const convertDebtItemToPassThroughService = async (
  req: Request,
  res: Response,
) => {
  res.setHeader("Cache-Control", "no-store");
  const actor = (req as AuthRequest).user;
  if (!actor || actor.role !== "OWNER" || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    return res.status(403).json({ message: "Akses OWNER diperlukan." });
  }
  try {
    assertNoLegacyMarkupPayload(req.body);
    const validId = (v: unknown) => (typeof v === "string" || typeof v === "number") &&
      /^[1-9]\d*$/.test(String(v)) && Number.isSafeInteger(Number(v)) && Number(v) <= 2147483647;
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["sale_item_id", "name", "payee_name", "expected_qty", "expected_amount",
          "stock_return_confirmed", "notes", "idempotency_key"].includes(k)) ||
        !validId(req.params.id) || !validId(body.sale_item_id) || typeof body.stock_return_confirmed !== "boolean") {
      return res.status(400).json({ message: "Payload konversi jasa titipan tidak valid." });
    }
    const saleId = Number(req.params.id);
    const saleItemId = Number(body.sale_item_id);
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    const payeeName = typeof body.payee_name === "string" ? body.payee_name.trim().replace(/\s+/g, " ") : "";
    const notes = body.notes == null ? "" : typeof body.notes === "string" ? body.notes.trim() : null;
    const requestKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    if (!name || name.length > 255 || !payeeName || payeeName.length > 255 || notes === null ||
        notes.length > 500 || !/^[A-Za-z0-9._:-]{12,96}$/.test(requestKey)) {
      return res.status(400).json({ message: "Nama jasa, penerima, catatan, atau kunci permintaan tidak valid." });
    }
    const key = `CMBQ-CONVERT-${requestKey}`;
    const max = 999999999999n;
    let expectedQty: bigint;
    let expectedAmount: bigint;
    try {
      expectedQty = parseThirdPartyCents(body.expected_qty);
      expectedAmount = parseThirdPartyCents(body.expected_amount);
      if (expectedQty <= 0n || expectedQty > max || expectedAmount <= 0n || expectedAmount > max) throw new Error("invalid amount");
    } catch {
      return res.status(400).json({ message: "Qty dan nominal item awal harus positif dan valid." });
    }
    const text = formatThirdPartyCents;
    const operationNotes = JSON.stringify({ stage: "M4J", sale_item_id: saleItemId,
      expected_qty: text(expectedQty), expected_amount: text(expectedAmount),
      stock_return_confirmed: body.stock_return_confirmed, notes });
    if (operationNotes.length > 1000) return res.status(400).json({ message: "Catatan konversi terlalu panjang." });
    const conflict = (message: string): never => { throw new ThirdPartyLifecycleBlocked(message); };
    const cents = (v: unknown) => {
      try { return parseThirdPartyCents(String(v)); }
      catch { return conflict("Nominal atau kuantitas tersimpan tidak valid; perlu rekonsiliasi."); }
    };
    const signedCents = (v: unknown) => {
      const raw = String(v);
      return raw.startsWith("-") ? -cents(raw.slice(1)) : cents(raw);
    };

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT id FROM sales WHERE id = ${saleId} FOR UPDATE
      `);
      if (locked.length !== 1) conflict("Nota tidak ditemukan.");
      const prior = await tx.third_party_liability_events.findUnique({
        where: { idempotency_key: key },
        select: { event_type: true, amount: true, notes: true, created_by: true,
          customer_payment_id: true, financial_entry_id: true,
          obligation: { select: { id: true, sale_id: true, sale_print_item_id: true,
            payee_name: true, service_name: true } },
        },
      });
      if (prior) {
        if (prior.event_type !== "ASSESS" || prior.obligation.sale_id !== saleId ||
            prior.obligation.sale_print_item_id === null || prior.created_by !== actor.id ||
            prior.obligation.service_name !== name || prior.obligation.payee_name !== payeeName ||
            prior.notes !== operationNotes || cents(prior.amount) !== expectedAmount ||
            prior.customer_payment_id !== null || prior.financial_entry_id !== null) {
          conflict("Kunci permintaan sudah digunakan untuk payload berbeda.");
        }
        return { sale_id: saleId, obligation_id: prior.obligation.id,
          print_item_id: prior.obligation.sale_print_item_id, state: "ALREADY_CONVERTED" as const };
      }
      const sale = await tx.sales.findUnique({ where: { id: saleId } });
      if (!sale) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      if (sale.cancelled_at || sale.settled_at || sale.is_legacy_debt ||
          sale.transaction_type !== "DEBT" || sale.payment_status !== "DEBT" ||
          sale.payment_term !== "IMMEDIATE" || sale.delivery_status !== "NOT_REQUIRED" ||
          !sale.customer_id || cents(sale.paid_amount) !== 0n || cents(sale.change_amount) !== 0n ||
          cents(sale.discount) !== 0n || cents(sale.thr_expense_total) !== 0n ||
          (sale.manual_hpp_amount !== null && cents(sale.manual_hpp_amount) !== 0n)) {
        conflict("Konversi tahap ini hanya untuk nota aktif belum dibayar, tanpa diskon tingkat nota atau HPP manual.");
      }
      const snapshot = await loadThirdPartyReviewSnapshot(tx, saleId);
      if (!snapshot) throw new ThirdPartyLifecycleBlocked("Nota tidak ditemukan.");
      if (snapshot.customer_payments.length || snapshot._count.returns || snapshot._count.exchange_transactions) {
        conflict("Nota memiliki riwayat pembayaran, retur, atau exchange.");
      }
      if (reviewThirdPartyLedgerSnapshot(snapshot).state === "REVIEW_REQUIRED") conflict("Ledger titipan belum konsisten.");

      const items = await tx.sale_items.findMany({ where: { sale_id: saleId },
        include: { products: { select: { item_type: true, track_stock: true } },
          sale_item_batches: { select: { total_cost: true } } } });
      const main = items.find(item => item.id === saleItemId);
      if (!main || main.item_role !== "MAIN" || main.parent_sale_item_id !== null ||
          main.group_name || cents(main.qty) !== expectedQty || cents(main.total_price) !== expectedAmount) {
        throw new ThirdPartyLifecycleBlocked("Item utama berubah atau merupakan bagian paket; muat ulang dan rekonsiliasi.");
      }
      const children = items.filter(item => item.parent_sale_item_id === main.id);
      // Preserve included zero-price component behavior; separately priced,
      // nested or grouped components require an explicit allocation decision.
      if (children.some(item => item.item_role !== "COMPONENT" || item.group_name ||
          items.some(other => other.parent_sale_item_id === item.id) ||
          cents(item.qty) <= 0n || cents(item.total_price) !== 0n ||
          cents(item.unit_price) !== 0n || cents(item.discount) !== 0n ||
          item.reward_amount_per_unit === null || cents(item.reward_amount_per_unit) !== 0n)) {
        conflict("Komponen berharga terpisah, historis, atau bertingkat perlu rekonsiliasi.");
      }
      const targets = [main, ...children].sort((a, b) => a.product_id - b.product_id || a.id - b.id);
      const ids = targets.map(item => item.id);
      if (targets.some(item => item.products.track_stock !== false &&
          String(item.products.item_type || "STOCK").toUpperCase() !== "SERVICE") && !body.stock_return_confirmed) {
        conflict("Konfirmasi pengembalian fisik barang layak jual diperlukan.");
      }
      const storeBill = cents(sale.grand_total);
      const partnerBill = cents(sale.pass_through_total);
      const subtotal = cents(sale.subtotal);
      const invoice = storeBill + partnerBill;
      if (subtotal !== storeBill || items.reduce((sum, item) => sum + cents(item.total_price), 0n) !== subtotal ||
          storeBill < expectedAmount || invoice <= 0n || cents(sale.actual_payment_target) !== invoice ||
          cents(sale.remaining_amount) !== invoice || partnerBill + expectedAmount > max) {
        conflict("Nilai item, omzet, dan target piutang tidak cocok.");
      }
      const newStore = storeBill - expectedAmount;
      const newPartner = partnerBill + expectedAmount;

      // THR: only one proven beneficiary/funding source, all rows pending.
      // Do not infer a split or package allocation. Reuse the existing pending
      // reversal routine and refuse fractional rounding cases rather than
      // introducing a new reward formula.
      const rewardFor = (item: typeof main) => {
        if (!item || item.reward_amount_per_unit === null) return conflict("Snapshot THR tidak tersedia.");
        const q = cents(item.qty);
        const reward = cents(item.reward_amount_per_unit);
        if (sale.product_thr_disabled || q === 0n || reward === 0n) return { qty: 0n, amount: 0n };
        const scaled = q * reward;
        if (scaled % 10000n !== 0n) return conflict("THR dengan pembulatan pecahan perlu rekonsiliasi.");
        return { qty: q, amount: scaled / 100n };
      };
      for (const item of items) {
        if (cents(item.qty) > 0n && !["MAIN", "COMPONENT"].includes(item.item_role)) conflict("Peran item tidak valid.");
      }
      const rewards = items.filter(item => item.item_role === "MAIN" && cents(item.qty) > 0n)
        .map(rewardFor);
      const rewardQty = rewards.reduce((sum, reward) => sum + reward.qty, 0n);
      const rewardAmount = rewards.reduce((sum, reward) => sum + reward.amount, 0n);
      const targetReward = rewardFor(main);
      if (rewardQty > 9999999999n || rewardAmount > max) conflict("Snapshot THR melebihi batas.");
      const readThr = async () => {
        const rows = await tx.customer_thr_transactions.findMany({ where: { sale_id: saleId },
          select: { customer_id: true, status: true, funding_source: true, transaction_type: true, qty: true, amount: true } });
        if (rows.some(row => row.customer_id !== sale.customer_id || row.status !== "PENDING" ||
            row.funding_source !== "STORE_PROFIT" ||
            !["SALE_EARN", "DEBT_ADJUSTMENT_INCREASE", "DEBT_ADJUSTMENT_REVERSAL"].includes(row.transaction_type))) {
          conflict("THR split, paket, atau THR yang sudah posted membutuhkan rekonsiliasi terpisah.");
        }
        return { qty: rows.reduce((sum, row) => sum + signedCents(row.qty), 0n),
          amount: rows.reduce((sum, row) => sum + signedCents(row.amount), 0n) };
      };
      const initialThr = await readThr();
      if (initialThr.qty !== rewardQty || initialThr.amount !== rewardAmount) conflict("Ledger THR tidak cocok dengan snapshot item saat ini.");
      const expectedHppRemoved = targets.reduce((sum, item) =>
        sum + item.sale_item_batches.reduce((n, batch) => n + cents(batch.total_cost), 0n), 0n);

      await ensureDebtSalePrintSnapshot(tx, saleId);
      const activeRows = await tx.sale_print_items.findMany({ where: { sale_id: saleId, is_active: true,
        source_sale_item_id: { in: ids } }, select: { id: true, source_sale_item_id: true, charge_mode: true } });
      if (activeRows.some(row => row.charge_mode !== "ACTUAL") ||
          new Set(activeRows.map(row => row.source_sale_item_id)).size !== activeRows.length) {
        conflict("Baris nota item tidak kanonis; perlu rekonsiliasi.");
      }
      const adjustment = await tx.sale_debt_adjustments.create({
        data: { sale_id: saleId, customer_id: sale.customer_id, adjustment_type: "CONVERT_TO_PASS_THROUGH",
          total_amount: "0.00", notes: notes || `Konversi item #${saleItemId} menjadi jasa titipan`, created_by: actor.id },
      });
      let removedHpp = 0n;
      let removedTotal = 0n;
      for (const item of targets) {
        const restored = await restoreFullDebtItemForTitipan(tx, {
          saleId, saleItemId: item.id, adjustmentId: adjustment.id, userId: actor.id,
          invoiceNumber: sale.invoice_number, stockReturnConfirmed: body.stock_return_confirmed,
          notes: notes || "Konversi menjadi jasa titipan/non-omzet",
        });
        removedHpp += restored.removedHppCents;
        removedTotal += restored.removedTotalCents;
      }
      if (removedHpp !== expectedHppRemoved || removedTotal !== expectedAmount) conflict("Pengembalian item/FIFO tidak cocok.");
      if (targetReward.amount > 0n) {
        const reversed = await createDebtAdjustmentThrReversal(tx, {
          adjustmentId: adjustment.id, saleId, customerId: sale.customer_id,
          qty: Number(text(targetReward.qty)), amount: Number(text(targetReward.amount)),
        });
        if (!reversed) conflict("THR reversal tidak tercatat.");
      }
      const finalThr = await readThr();
      if (finalThr.qty !== rewardQty - targetReward.qty || finalThr.amount !== rewardAmount - targetReward.amount) {
        conflict("Saldo THR setelah konversi tidak sesuai.");
      }
      const deactivated = await tx.sale_print_items.updateMany({
        where: { sale_id: saleId, id: { in: activeRows.map(row => row.id) }, is_active: true, charge_mode: "ACTUAL" },
        data: { is_active: false, cancelled_at: new Date(), cancelled_by: actor.id,
          cancel_reason: "Dikonversi menjadi jasa titipan/non-omzet" },
      });
      if (deactivated.count !== activeRows.length) conflict("Baris nota berubah saat konversi.");
      const last = await tx.sale_print_items.findFirst({ where: { sale_id: saleId },
        orderBy: { sort_order: "desc" }, select: { sort_order: true } });
      if (last && last.sort_order >= 2147483647) conflict("Urutan nota melebihi batas.");
      const printRow = await tx.sale_print_items.create({
        data: { sale_id: saleId, name_snapshot: name, qty: 1, unit_price: text(expectedAmount),
          total_price: text(expectedAmount), item_type_snapshot: "SERVICE", show_qty: false,
          sort_order: (last?.sort_order ?? 0) + 1, source_type: "SERVICE", charge_mode: "PASS_THROUGH", is_active: true },
      });
      await tx.sales.update({
        where: { id: saleId }, data: { subtotal: text(newStore), grand_total: text(newStore),
          pass_through_total: text(newPartner) },
      });
      const assessed = await stageThirdPartyAssessment(tx, {
        saleId, printItemId: printRow.id, payeeName, serviceName: name, createdBy: actor.id,
        idempotencyKey: key, notes: operationNotes,
      });
      await tx.activity_logs.create({
        data: { user_id: actor.id, action: "CONVERT_ITEM_TO_PASS_THROUGH_SERVICE",
          description: `Konversi item #${saleItemId} menjadi titipan ${name}; nilai ${text(expectedAmount)}, HPP dibalik ${text(removedHpp)}`,
          reference_type: "SALE", reference_id: saleId },
      });
      const after = await loadThirdPartyReviewSnapshot(tx, saleId);
      const header = await tx.sales.findUnique({ where: { id: saleId },
        select: { subtotal: true, discount: true, remaining_amount: true, actual_payment_target: true,
          payment_status: true, thr_expense_total: true } });
      if (!after || !header || reviewThirdPartyLedgerSnapshot(after).state !== "STRUCTURE_OK" ||
          cents(after.grand_total) !== newStore || cents(after.pass_through_total) !== newPartner ||
          cents(header.subtotal) !== newStore || cents(header.discount) !== 0n ||
          cents(header.remaining_amount) !== invoice || cents(header.actual_payment_target) !== invoice ||
          cents(after.paid_amount) !== 0n || after.customer_payments.length !== 0 ||
          header.payment_status !== "DEBT" || cents(header.thr_expense_total) !== 0n) conflict("Pemeriksaan akhir konversi gagal; transaksi dibatalkan.");
      return { sale_id: saleId, obligation_id: assessed.obligationId, print_item_id: printRow.id,
        state: "CONVERTED" as const };
    }, { isolationLevel: "Serializable" });
    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }
    if (error instanceof ThirdPartyLifecycleBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_RETRY_SAME_KEY",
        message: "Konflik transaksi. Muat ulang nota dan ulangi dengan kunci permintaan yang sama." });
    }
    if (error instanceof TitipanFullRestoreError) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_FIFO_BLOCKED", message: error.message });
    }
    console.error("Commercial staged titipan conversion failed:", error);
    return res.status(500).json({ message: "Konversi jasa titipan gagal. Jangan ulangi dengan kunci baru sebelum status dipastikan." });
  }
};

// M4K: STAGED ONLY; never mount before cross-path/finance/refund guards and UI closure.
export const remitThirdPartyServiceFunds = async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const actor = (req as AuthRequest).user;
  if (!actor || actor.role !== "OWNER" || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    return res.status(403).json({ message: "Akses OWNER diperlukan." });
  }
  try {
    assertNoLegacyMarkupPayload(req.body);
    const validId = (v: unknown): boolean => (typeof v === "string" || typeof v === "number") &&
      /^[1-9]\d*$/.test(String(v)) && Number.isSafeInteger(Number(v)) && Number(v) <= 2147483647;
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["amount", "expected_held", "account", "payout_confirmed",
          "notes", "idempotency_key"].includes(k)) ||
        !validId(req.params.id) || !validId(req.params.obligationId) ||
        !["CASH_STORAGE", "BUSINESS_BANK"].includes(body.account) || body.payout_confirmed !== true ||
        typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{12,96}$/.test(body.idempotency_key) ||
        (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.trim().length > 1000))) {
      return res.status(400).json({ message: "Payload penyerahan dana titipan tidak valid." });
    }
    let amount: string;
    let expectedHeld: string;
    try {
      if (typeof body.amount !== "string" || typeof body.expected_held !== "string") throw new Error("invalid money");
      const a = parseThirdPartyCents(body.amount);
      const held = parseThirdPartyCents(body.expected_held);
      if (a <= 0n || a > held) throw new Error("invalid amount");
      amount = formatThirdPartyCents(a);
      expectedHeld = formatThirdPartyCents(held);
    } catch {
      return res.status(400).json({ message: "Nominal wajib positif, dalam string desimal, dan tidak melebihi saldo titipan." });
    }
    const result = await prisma.$transaction(tx => stageThirdPartyRemittance(tx, {
      saleId: Number(req.params.id), obligationId: Number(req.params.obligationId), amount, expectedHeld,
      account: body.account, payoutConfirmed: body.payout_confirmed, createdBy: actor.id,
      idempotencyKey: body.idempotency_key, notes: body.notes,
    }), { isolationLevel: "Serializable" });
    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof ThirdPartyLifecycleBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_RETRY_SAME_KEY",
        message: "Konflik pencatatan. Pastikan status penyerahan dan gunakan kunci yang sama, bukan menyerahkan dana lagi." });
    }
    console.error("Commercial staged third-party remittance failed:", error);
    return res.status(500).json({ message: "Pencatatan penyerahan gagal. Pastikan status sebelum mencoba lagi; jangan serahkan uang dua kali." });
  }
};

// M4M: unmounted. Never send the customer money again because a retry is needed.
export const refundThirdPartyServiceFunds = async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const actor = (req as AuthRequest).user;
  if (!actor || actor.role !== "OWNER" || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    return res.status(403).json({ message: "Akses OWNER diperlukan." });
  }
  try {
    assertNoLegacyMarkupPayload(req.body);
    const validId = (v: unknown) => typeof v === "string" && /^[1-9]\d*$/.test(v) &&
      Number.isSafeInteger(Number(v)) && Number(v) <= 2147483647;
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(k => !["amount", "expected_held", "expected_billed", "account", "refund_confirmed",
          "reason", "transfer_reference", "idempotency_key"].includes(k)) ||
        !validId(req.params.id) || !validId(req.params.obligationId) ||
        body.account !== "BUSINESS_BANK" || body.refund_confirmed !== true ||
        typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{12,96}$/.test(body.idempotency_key) ||
        typeof body.reason !== "string" || !body.reason.trim() || body.reason.trim().length > 1000 ||
        typeof body.transfer_reference !== "string" || !body.transfer_reference.trim() || body.transfer_reference.trim().length > 255) {
      return res.status(400).json({ message: "Payload refund dana titipan tidak valid." });
    }
    let amount: string, expectedHeld: string, expectedBilled: string;
    try {
      if ([body.amount, body.expected_held, body.expected_billed].some(v => typeof v !== "string")) throw new Error("invalid money");
      const requested = parseThirdPartyCents(body.amount);
      const held = parseThirdPartyCents(body.expected_held);
      const billed = parseThirdPartyCents(body.expected_billed);
      if (requested <= 0n || requested > held || requested > billed) throw new Error("invalid refund");
      amount = formatThirdPartyCents(requested);
      expectedHeld = formatThirdPartyCents(held);
      expectedBilled = formatThirdPartyCents(billed);
    } catch {
      return res.status(400).json({ message: "Nominal refund wajib positif dan tidak melebihi dana yang tersedia." });
    }
    const result = await prisma.$transaction(tx => stageThirdPartyRefund(tx, {
      saleId: Number(req.params.id), obligationId: Number(req.params.obligationId), amount, expectedHeld, expectedBilled,
      account: body.account, refundConfirmed: body.refund_confirmed, reason: body.reason,
      transferReference: body.transfer_reference, createdBy: actor.id, idempotencyKey: body.idempotency_key,
    }), { isolationLevel: "Serializable" });
    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) return res.status(400).json({ code: error.code, message: error.message });
    if (error instanceof ThirdPartyLifecycleBlocked || error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ code: "COMMERCIAL_TITIPAN_RETRY_SAME_KEY",
        message: "Pastikan status refund dan gunakan kunci yang sama. Jangan transfer uang lagi." });
    }
    console.error("Commercial staged third-party refund failed:", error);
    return res.status(500).json({ message: "Pencatatan refund gagal. Periksa status sebelum retry; jangan transfer dua kali." });
  }
};
