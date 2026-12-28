import { assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from "express";
import prisma from "../config/prisma";
import { PaymentIdempotencyError, reservePaymentRequest, completePaymentRequest } from "../services/paymentIdempotency.service";
import { identifyMutationRequest } from "../services/mutationIdempotency.service";
import { createActivityLog } from "../utils/activityLog";
import { calculateSaleFinancialSummary } from "../services/saleFinancial.service";
import {
  createReturnThrReversal,
  resolveHistoricalSaleItemRewardSnapshot,
  syncThrCashReserveForSale,
} from "../services/thr.service";
import {
  isBusinessBankMethod,
  normalizeCashSource,
  recordFinancialEntry,
} from "../services/financialLedger.service";
import { getActiveCashSession } from "../services/saleTime.service";
import {
  createQuarantineRecord,
  resolveStockDestination,
  type QuarantineMetadata,
  type StockDestination,
} from "../services/quarantine.service";

export const returnSale = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;
    const sale_id = Number(req.params.id);

    const { items, reason, refund_method, cash_source } = req.body;

    if (!reason) {
      return res.status(400).json({
        message: 'Return reason is required',
      });
    }

    if (!["CASH", "TRANSFER"].includes(refund_method)) {
      return res.status(400).json({
        message: "Metode refund harus CASH atau TRANSFER",
      });
    }

        // BUBIQ_10C2B_IDEMP_returnSale: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SALE_RETURN", Number(sale_id));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      // BUBIQ_10C2A_ROWLOCK_returnSale: serialize operations on the same business record.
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
          id: sale_id,
        },
        include: {
          customers: true,
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

      if (!sale) {
        throw new Error('Sale not found');
      }

      // BUBIQ_10C2A_SALE_STATUS_returnSale: never mutate a voided/cancelled invoice.
      if (["VOID", "CANCELLED"].includes(String(sale.payment_status || "").toUpperCase())) {
        throw new Error("Nota sudah VOID/CANCELLED; retur atau exchange tidak diperbolehkan");
      }

      await assertNoThirdPartyHistoryForMutation(tx, sale.id);

      const financial =
        calculateSaleFinancialSummary(sale);

      if (financial.remainingDebt > 0) {
        throw new Error("Invoice belum lunas, retur belum bisa dilakukan");
      }

      let total_return = 0;

      const returnItemsData: {
        sale_item_id: number;
        product_id: number;
        qty: number;
        total: number;
        reward_amount_per_unit: number;
        reward_source: string;
        stock_destination: StockDestination;
        quarantine_metadata: QuarantineMetadata;
        product_name: string;
        unit_name: string | null;
        converted_qty: number;
        batches: {
          return_stock_batch_id: number;
          sale_item_batch_id: number | null;
          qty: number;
          cost_price: number;
          total_cost: number;
        }[];
      }[] = [];

      const allExchangeReturns = sale.exchange_transactions.flatMap(
        (exchange) => exchange.exchange_return_items || [],
      );

      const isComponentSaleItem = (saleItem: {
        item_role?: string | null;
        parent_sale_item_id?: unknown;
      }) =>
        String(saleItem.item_role || "").toUpperCase() === "COMPONENT" ||
        Number(saleItem.parent_sale_item_id || 0) > 0;

      const getAlreadyReturnedQty = (saleItemId: number) => {
        const normalReturnedQty = sale.sale_items
          .find((saleItem) => saleItem.id === saleItemId)
          ?.return_items?.reduce(
            (sum, returnItem) => sum + Number(returnItem.qty || 0),
            0,
          ) || 0;

        const exchangeReturnedQty = allExchangeReturns
          .filter((returnItem) => Number(returnItem.sale_item_id || 0) === saleItemId)
          .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

        return normalReturnedQty + exchangeReturnedQty;
      };

      const selectedSaleItemIds = new Set(
        (items || [])
          .map((item: any) => Number(item.sale_item_id || item.source_id || 0))
          .filter((id: number) => id > 0),
      );

      const expandedReturnItems: Array<Record<string, unknown>> = [];

      for (const rawItem of items || []) {
        // Item yang dipilih langsung oleh user bukan auto-component return.
        // Flag internal selalu dioverride agar payload client tidak dapat
        // memaksa item eksplisit dianggap sebagai komponen otomatis.
        expandedReturnItems.push({
          ...rawItem,
          __auto_component: false,
        });

        const parentSaleItemId = Number(
          rawItem.sale_item_id || rawItem.source_id || 0,
        );
        const parentSaleItem = sale.sale_items.find(
          (saleItem) => saleItem.id === parentSaleItemId,
        );

        if (!parentSaleItem || isComponentSaleItem(parentSaleItem)) {
          continue;
        }

        const parentQty = Number(parentSaleItem.qty || 0);
        const requestedParentQty = Number(rawItem.return_qty || rawItem.qty || 0);
        const returnRatio = parentQty > 0 ? requestedParentQty / parentQty : 0;

        if (returnRatio <= 0) continue;

        const componentItems = sale.sale_items.filter(
          (saleItem) =>
            isComponentSaleItem(saleItem) &&
            Number(saleItem.parent_sale_item_id || 0) === parentSaleItemId &&
            !selectedSaleItemIds.has(saleItem.id),
        );

        for (const componentItem of componentItems) {
          const remainingComponentQty = Math.max(
            0,
            Number(componentItem.qty || 0) - getAlreadyReturnedQty(componentItem.id),
          );

          const componentQty = Math.min(
            remainingComponentQty,
            Number(componentItem.qty || 0) * returnRatio,
          );

          if (componentQty <= 0) continue;

          expandedReturnItems.push({
            ...rawItem,
            sale_item_id: componentItem.id,
            source_id: componentItem.id,
            return_qty: componentQty,
            manual_return_amount: 0,
            __auto_component: true,
          });
        }
      }

      for (const item of expandedReturnItems) {
        const saleItemId = Number(item.sale_item_id || item.source_id || 0);

        if (!saleItemId) {
          throw new Error("Sale item return tidak valid");
        }

        const saleItem = await tx.sale_items.findUnique({
          where: {
            id: saleItemId,
          },
        });

        if (!saleItem) {
          throw new Error('Sale item not found');
        }

        if (saleItem.sale_id !== sale_id) {
          throw new Error('Sale item does not belong to this invoice');
        }

        const rewardSnapshot =
          await resolveHistoricalSaleItemRewardSnapshot(tx, saleItem.id);

        const return_qty = Number(item.return_qty);
        const quarantineMetadata: QuarantineMetadata = {
          stock_destination: item.stock_destination,
          return_reason_code: item.return_reason_code,
          condition_code: item.condition_code,
          customer_complaint: item.customer_complaint,
          location_note: item.location_note,
          reason_note: item.reason_note || reason,
        };
        const stockDestination = resolveStockDestination(quarantineMetadata);


        const returnBatchesData: {
          return_stock_batch_id: number;
          sale_item_batch_id: number | null;
          qty: number;
          cost_price: number;
          total_cost: number;
        }[] = [];

        if (return_qty <= 0) {
          throw new Error('Return qty must be greater than 0');
        }

        const previousReturns = await tx.return_items.aggregate({
          _sum: {
            qty: true,
          },
          where: {
            sale_item_id: saleItem.id,
          },
        });

        const alreadyReturnedQty =
          Number(previousReturns._sum.qty || 0);

        const purchasedQty = Number(saleItem.qty);

        const remainingReturnableQty =
          purchasedQty - alreadyReturnedQty;

        if (return_qty > remainingReturnableQty) {
          throw new Error(
            `Return quantity exceeds remaining returnable quantity. Remaining: ${remainingReturnableQty}`
          );
        }

        const converted_qty =
          (Number(saleItem.converted_qty) / purchasedQty) *
          return_qty;


        const isAutoComponentReturn = Boolean(item.__auto_component);
        const isComponentReturnItem =
          isAutoComponentReturn ||
          String((saleItem as any).item_role || "").toUpperCase() === "COMPONENT" ||
          Number((saleItem as any).parent_sale_item_id || 0) > 0;

        const manualReturnAmount = Number(
          item.manual_return_amount || 0,
        );

        if (
          !Number.isFinite(manualReturnAmount) ||
          manualReturnAmount < 0
        ) {
          throw new Error(
            "Nominal refund manual harus berupa angka nol atau lebih",
          );
        }

        /*
         * Komponen otomatis yang ikut diretur karena produk induknya diretur
         * tetap bernilai Rp0 agar tidak terjadi refund ganda.
         *
         * Namun komponen yang DIPILIH LANGSUNG oleh user boleh mendapat
         * nominal refund manual. Ini diperlukan untuk komponen included yang
         * harga barisnya Rp0 (contoh control box), tetapi secara bisnis akan
         * dikembalikan Rp100.000 kepada customer.
         */
        const refund_amount = isAutoComponentReturn
          ? 0
          : manualReturnAmount > 0
          ? manualReturnAmount
          : isComponentReturnItem
          ? 0
          : (Number(saleItem.total_price) / purchasedQty) * return_qty;

        total_return += refund_amount;

        const product = await tx.products.findUnique({
          where: {
            id: saleItem.product_id,
          },
        });

        if (!product) {
          throw new Error("Produk retur tidak ditemukan");
        }

        const isNonStock =
          String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
          product.track_stock === false;
        const oldStock = Number(product.stock || 0);
        const newStock = isNonStock ? oldStock : oldStock + converted_qty;

        let remainingBatchQtyToRestore = isNonStock ? 0 : converted_qty;
        let returnTotalCost = 0;
        const qtyTolerance = 0.000001;

        const saleItemBatches = isNonStock
          ? []
          : await tx.sale_item_batches.findMany({
              where: {
                sale_item_id: saleItem.id,
              },
              orderBy: {
                id: "asc",
              },
            });

        if (!isNonStock && saleItemBatches.length === 0) {
          throw new Error(
            `Batch penjualan ${product.name || "produk"} tidak ditemukan`
          );
        }

        for (const batch of saleItemBatches) {
          if (remainingBatchQtyToRestore <= qtyTolerance) {
            break;
          }

          const previousBatchReturns =
            await tx.return_item_batches.aggregate({
              _sum: {
                qty: true,
              },
              where: {
                sale_item_batch_id: batch.id,
              },
            });

          const batchQty = Number(batch.qty || 0);
          const alreadyReturnedFromBatch = Number(
            previousBatchReturns._sum.qty || 0,
          );
          const remainingReturnableFromBatch = Math.max(
            0,
            batchQty - alreadyReturnedFromBatch,
          );

          if (remainingReturnableFromBatch <= qtyTolerance) {
            continue;
          }

          const restoredQty = Math.min(
            remainingReturnableFromBatch,
            remainingBatchQtyToRestore,
          );

          if (stockDestination === "SELLABLE") {
            await tx.stock_batches.update({
              where: {
                id: batch.stock_batch_id,
              },
              data: {
                qty_remaining: {
                  increment: restoredQty,
                },
              },
            });
          }

          const costPrice = Number(batch.cost_price || 0);
          const totalCost = restoredQty * costPrice;

          returnBatchesData.push({
            return_stock_batch_id: batch.stock_batch_id,
            sale_item_batch_id: batch.id,
            qty: restoredQty,
            cost_price: costPrice,
            total_cost: totalCost,
          });

          returnTotalCost += totalCost;
          remainingBatchQtyToRestore -= restoredQty;
        }

        if (remainingBatchQtyToRestore > qtyTolerance) {
          throw new Error(
            `Qty batch retur ${product?.name || "produk"} tidak mencukupi. Sisa yang belum bisa dialokasikan: ${remainingBatchQtyToRestore}`
          );
        }

        if (!isNonStock && stockDestination === "SELLABLE") {
          await tx.products.update({
            where: {
              id: saleItem.product_id,
            },
            data: {
              stock: {
                increment: converted_qty,
              },
            },
          });

          await tx.stock_movements.create({
            data: {
              product_id: saleItem.product_id,
              user_id: user?.id || null,
              reference_type: 'RETURN',
              reference_id: sale_id,
              movement_type: 'IN',
              qty: converted_qty,
              before_stock: oldStock,
              after_stock: newStock,
              notes: `Return Sale ID ${sale_id}`,
            },
          });
        }

        returnItemsData.push({
          sale_item_id: saleItem.id,
          product_id: saleItem.product_id,
          qty: return_qty,
          total: refund_amount,
          reward_amount_per_unit: rewardSnapshot.amount_per_unit,
          reward_source: rewardSnapshot.source,
          stock_destination: stockDestination,
          quarantine_metadata: quarantineMetadata,
          product_name: product.name,
          unit_name: product.base_unit || null,
          converted_qty,
          batches: returnBatchesData,
        });
      }

      const returnData = await tx.returns.create({
        data: {
          sale_id,
          user_id: user?.id || null,
          total_return,
          notes: reason,
        },
      });

      if (total_return > 0) {
        await tx.customer_payments.create({
          data: {
            sale_id: sale.id,
            payment_amount: -total_return,
            payment_method: refund_method,
            notes: `Refund return invoice ${sale.invoice_number}`,
            created_by: user?.id || null,
          },
        });
      }

      for (const item of returnItemsData) {
        const createdReturnItem =
          await tx.return_items.create({
            data: {
              return_id: returnData.id,
              sale_item_id: item.sale_item_id,
              qty: item.qty,
              total: item.total,
            },
          });

        for (const batch of item.batches) {
          await tx.return_item_batches.create({
            data: {
              return_item_id: createdReturnItem.id,
              sale_item_batch_id: batch.sale_item_batch_id,
              stock_batch_id: batch.return_stock_batch_id,
              product_id: item.product_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              total_cost: batch.total_cost,
            },
          });
        }

        if (
          item.stock_destination === "QUARANTINE" &&
          item.converted_qty > 0 &&
          item.batches.length > 0
        ) {
          await createQuarantineRecord(tx, {
            productId: item.product_id,
            saleId: sale.id,
            customerId: sale.customer_id || null,
            sourceType: "RETURN",
            sourceId: returnData.id,
            sourceLineId: createdReturnItem.id,
            sourceInvoice: sale.invoice_number,
            customerName:
              sale.customers?.customer_name || sale.customer_name || null,
            productName: item.product_name,
            unitName: item.unit_name,
            sourceQty: item.qty,
            qty: item.converted_qty,
            metadata: item.quarantine_metadata,
            batches: item.batches.map((batch) => ({
              sale_item_batch_id: batch.sale_item_batch_id,
              stock_batch_id: batch.return_stock_batch_id,
              product_id: item.product_id,
              qty: batch.qty,
              cost_price: batch.cost_price,
              total_cost: batch.total_cost,
            })),
            userId: user?.id || null,
          });
        }
      }

      await createReturnThrReversal(tx, {
        returnId: returnData.id,
        saleId: sale.id,
        items: returnItemsData.map((item) => ({
          qty: item.qty,
          reward_amount_per_unit: item.reward_amount_per_unit,
          reward_source: item.reward_source,
        })),
      });

      await syncThrCashReserveForSale(tx, {
        saleId: sale.id,
        userId: user?.id || null,
        description: `Penyesuaian THR karena retur ${sale.invoice_number}`,
      });

      if (total_return > 0) {
        const method = String(refund_method || "").toUpperCase();

        if (method === "CASH") {
          const sourceCode = normalizeCashSource(cash_source, "CASH_DRAWER");

          if (sourceCode === "CASH_DRAWER") {
            const activeCashSession =
              await getActiveCashSession(tx);

            if (!activeCashSession) {
              throw new Error(
                "Cash session is not opened for today"
              );
            }

            await tx.cash_entries.create({
              data: {
                cash_session_id: activeCashSession.id,
                entry_type: "OUT",
                category: "RETURN",
                amount: total_return,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: `Return invoice ${sale.invoice_number} dari kas laci`,
                reference_type: "RETURN",
                reference_id: returnData.id,
                created_by: user?.id || null,
              },
            });
          } else {
            await recordFinancialEntry(tx, {
              accountCode: "CASH_STORAGE",
              direction: "OUT",
              category: "RETURN_REFUND",
              amount: total_return,
              referenceType: "RETURN",
              referenceId: returnData.id,
              description: `Return invoice ${sale.invoice_number} dari kas simpanan`,
              createdBy: user?.id || null,
            });
          }
        } else if (isBusinessBankMethod(method)) {
          await recordFinancialEntry(tx, {
            accountCode: "BUSINESS_BANK",
            direction: "OUT",
            category: "RETURN_REFUND",
            amount: total_return,
            referenceType: "RETURN",
            referenceId: returnData.id,
            description: `Return invoice ${sale.invoice_number} via ${method}`,
            createdBy: user?.id || null,
          });
        }
      }

      let newPaymentStatus = 'PAID';

      const saleItemsAfterReturn =
        await tx.sale_items.findMany({
          where: {
            sale_id: sale.id,
          },
        });

      const isFullyReturned = await Promise.all(
        saleItemsAfterReturn.map(async (saleItem) => {
          const returnedQtyAggregate =
            await tx.return_items.aggregate({
              _sum: {
                qty: true,
              },
              where: {
                sale_item_id: saleItem.id,
              },
            });

          const totalReturnedQty = Number(
            returnedQtyAggregate._sum.qty || 0
          );

          return (
            totalReturnedQty >= Number(saleItem.qty || 0)
          );
        })
      ).then((results) => results.every(Boolean));

      await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          payment_status: isFullyReturned
            ? 'RETURNED'
            : 'PARTIAL_RETURN',

          settled_at: isFullyReturned
            ? null
            : sale.settled_at,
        },
      });

      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, returnData);
      return returnData;
    });

    if (!bubiq10c2bReplayed) {
      await createActivityLog({
      user_id: user?.id || null,
      action: 'RETURN_SALE',
      description: `Retur invoice ${sale_id} dengan tujuan stok jual/karantina sesuai kondisi barang`,
      reference_type: 'RETURN',
      reference_id: result.id,
    });
    }

    res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Return failed',
    });
  }
};
