import { Request, Response } from 'express';
import prisma from '../config/prisma';
import { PaymentIdempotencyError, reservePaymentRequest, completePaymentRequest } from "../services/paymentIdempotency.service";
import { identifyMutationRequest } from "../services/mutationIdempotency.service";
import { createActivityLog } from "../utils/activityLog";
import {
  getQuarantineStatusFromCondition,
  incrementQuarantineAllocations,
} from "../services/quarantine.service";

async function finalizeLinkedQuarantineItems(
  tx: any,
  args: {
    supplierReturn: any;
    resolution: "REPLACEMENT" | "CREDIT_NOTE";
    userId: number | null;
  },
) {
  const groups = new Map<number, number>();

  for (const item of args.supplierReturn.supplier_return_items || []) {
    const quarantineItemId = Number(item.quarantine_item_id || 0);
    if (!quarantineItemId) continue;

    groups.set(
      quarantineItemId,
      (groups.get(quarantineItemId) || 0) + Number(item.qty || 0),
    );
  }

  for (const [quarantineItemId, resolvedQty] of groups) {
    const quarantineItem = await tx.quarantine_items.findUnique({
      where: { id: quarantineItemId },
    });

    if (!quarantineItem) continue;

    const hasRemaining = Number(quarantineItem.remaining_qty || 0) > 0;
    const nextStatus = hasRemaining
      ? getQuarantineStatusFromCondition(quarantineItem)
      : args.resolution === "REPLACEMENT"
        ? "REPLACED_BY_SUPPLIER"
        : "CREDITED_BY_SUPPLIER";

    await tx.quarantine_items.update({
      where: { id: quarantineItemId },
      data: {
        status: nextStatus,
        physical_location: hasRemaining ? "IN_STORE" : "RESOLVED",
        resolved_at: hasRemaining ? null : new Date(),
        resolved_by: hasRemaining ? null : args.userId,
      },
    });

    await tx.quarantine_movements.create({
      data: {
        quarantine_item_id: quarantineItemId,
        movement_type:
          args.resolution === "REPLACEMENT"
            ? "SUPPLIER_REPLACEMENT_RECEIVED"
            : "SUPPLIER_RETURN_CREDIT_RESOLVED",
        qty: resolvedQty,
        from_status: quarantineItem.status,
        to_status: nextStatus,
        reference_type: "SUPPLIER_RETURN",
        reference_id: args.supplierReturn.id,
        notes:
          args.resolution === "REPLACEMENT"
            ? `Barang pengganti diterima dari ${args.supplierReturn.suppliers?.supplier_name || "supplier"}`
            : `Retur supplier ${args.supplierReturn.return_number || args.supplierReturn.id} diselesaikan sebagai potong nota`,
        created_by: args.userId,
      },
    });
  }
}


export const createSupplierReturn = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;

    const {
      supplier_id,
      notes,
      items,
    } = req.body;

        // BUBIQ_10C2B_IDEMP_createSupplierReturn: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SUPPLIER_RETURN_CREATE", Number(Number(supplier_id)));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      const bubiq10c2bReserved = bubiq10c2bRequest ? await reservePaymentRequest(tx, bubiq10c2bRequest) : null;
      if (bubiq10c2bReserved?.replayed) {
        bubiq10c2bReplayed = true;
        return bubiq10c2bReserved.saved;
      }

      if (!supplier_id) {
        throw new Error('Supplier wajib dipilih');
      }

      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('Item retur supplier wajib diisi');
      }

      const supplier = await tx.suppliers.findUnique({
        where: { id: Number(supplier_id) },
      });

      if (!supplier) {
        throw new Error('Supplier tidak ditemukan');
      }

      let totalReturn = 0;

      const now = new Date();

      const year = now.getFullYear();

      const month = String(
        now.getMonth() + 1
      ).padStart(2, "0");

      const day = String(
        now.getDate()
      ).padStart(2, "0");

      const startOfYear = new Date(
        year,
        0,
        1,
        0,
        0,
        0
      );

      const endOfYear = new Date(
        year + 1,
        0,
        1,
        0,
        0,
        0
      );

      const totalReturnsThisYear =
        await tx.supplier_returns.count({
          where: {
            created_at: {
              gte: startOfYear,
              lt: endOfYear,
            },
          },
        });

      const runningNumber = String(
        totalReturnsThisYear + 1
      ).padStart(4, "0");

      const returnNumber =
        `SR/${year}/${month}/${day}/${runningNumber}`;

      const supplierReturn = await tx.supplier_returns.create({
        data: {
          supplier_id: Number(supplier_id),
          return_number: returnNumber,
          total_return: 0,
          status: 'PENDING',
          notes: notes || null,
          created_by: user?.id || null,
        },
      });

      for (const item of items) {
        const productId = Number(item.product_id);
        const stockBatchId = Number(item.stock_batch_id);
        const qty = Number(item.qty);
        const reason = item.reason || null;

        if (!productId || !stockBatchId) {
          throw new Error('Product dan batch wajib dipilih');
        }

        if (qty <= 0) {
          throw new Error('Qty retur harus lebih dari 0');
        }

        const product = await tx.products.findUnique({
          where: { id: productId },
        });

        if (!product) {
          throw new Error('Product tidak ditemukan');
        }

        const batch = await tx.stock_batches.findUnique({
          where: { id: stockBatchId },
        });

        if (!batch) {
          throw new Error('Stock batch tidak ditemukan');
        }

        if (Number(batch.product_id) !== productId) {
          throw new Error('Batch tidak sesuai dengan product');
        }

        if (Number(batch.qty_remaining) < qty) {
          throw new Error(
            `Qty retur melebihi sisa batch untuk product ${product.name}`
          );
        }

        const costPrice = Number(batch.cost_price || 0);
        const totalCost = qty * costPrice;

        const oldStock = Number(product.stock || 0);
        const newStock = oldStock - qty;

        if (newStock < 0) {
          throw new Error(`Stok product ${product.name} tidak cukup`);
        }

        const returnItem = await tx.supplier_return_items.create({
          data: {
            supplier_return_id: supplierReturn.id,
            product_id: productId,
            qty,
            total: totalCost,
            reason,
          },
        });

        await tx.supplier_return_batches.create({
          data: {
            supplier_return_item_id: returnItem.id,
            stock_batch_id: stockBatchId,
            purchase_item_id: batch.purchase_item_id || null,
            product_id: productId,
            qty,
            cost_price: costPrice,
            total_cost: totalCost,
          },
        });

        await tx.products.update({
          where: { id: productId },
          data: {
            stock: {
              decrement: qty,
            },
          },
        });

        await tx.stock_batches.update({
          where: { id: stockBatchId },
          data: {
            qty_remaining: {
              decrement: qty,
            },
          },
        });

        await tx.stock_movements.create({
          data: {
            product_id: productId,
            user_id: user?.id || null,
            reference_type: 'SUPPLIER_RETURN',
            reference_id: supplierReturn.id,
            movement_type: 'OUT',
            qty,
            before_stock: oldStock,
            after_stock: newStock,
            notes: `Retur supplier ${returnNumber} - ${supplier.supplier_name}`,
          },
        });

        totalReturn += totalCost;
      }

      const updatedReturn = await tx.supplier_returns.update({
        where: { id: supplierReturn.id },
        data: {
          total_return: totalReturn,
        },
        include: {
          suppliers: true,
          supplier_return_items: {
            include: {
              products: {
                include: {
                  product_units: true,
                  },
              },
              supplier_return_batches: {
                include: {
                  stock_batches: true,
                  purchase_items: true,
                },
              },
            },
          },
        },
      });

      await createActivityLog({
        user_id: user?.id || null,
        action: "SUPPLIER_RETURN",
        description: `Membuat retur supplier ${updatedReturn.return_number}`,
        reference_type: "SUPPLIER_RETURN",
        reference_id: updatedReturn.id,
      });

      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, updatedReturn);
      return updatedReturn;
    });

    res.status(bubiq10c2bReplayed ? 200 : 201).json(result);
  } catch (error) {
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Gagal membuat retur supplier',
    });
  }
};

export const getAvailableSupplierReturnBatches = async (
  req: Request,
  res: Response
) => {
  try {
    const supplierId = Number(req.params.supplierId);

    const batches = await prisma.stock_batches.findMany({
      where: {
        supplier_id: supplierId,
        qty_remaining: {
          gt: 0,
        },
      },
      orderBy: {
        created_at: 'asc',
      },
      include: {
        products: {
          include: {
            product_units: true,
          },
        },
        purchases: true,
        purchase_items: true,
      },
    });

    res.json(batches);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch supplier batches',
    });
  }
};

export const getSupplierReturns = async (
  req: Request,
  res: Response
) => {
  try {
    const returns = await prisma.supplier_returns.findMany({
      orderBy: {
        created_at: 'desc',
      },
      include: {
        suppliers: true,
        supplier_return_items: true,
      },
    });

    res.json(returns);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch supplier returns',
    });
  }
};

export const getSupplierReturnDetail = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);

    const supplierReturn = await (prisma.supplier_returns as any).findUnique({
      where: { id },
      include: {
        suppliers: true,
        supplier_return_items: {
          include: {
            products: {
              include: {
                product_units: true,
              },
            },
            supplier_return_batches: {
              include: {
                stock_batches: true,
                purchase_items: true,
              },
            },
            quarantine_item: true,
          },
        },
        supplier_return_credits: {
          include: {
            purchases: true,
          },
        },
      },
    });

    if (!supplierReturn) {
      return res.status(404).json({
        message: 'Retur supplier tidak ditemukan',
      });
    }

    res.json(supplierReturn);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch supplier return detail',
    });
  }
};

export const resolveSupplierReturnReplacement = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;
    const supplierReturnId = Number(req.params.id);

        // BUBIQ_10C2B_IDEMP_resolveSupplierReturnReplacement: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SUPPLIER_RETURN_REPLACEMENT", Number(supplierReturnId));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      // BUBIQ_10C2A_ROWLOCK_resolveSupplierReturnReplacement: serialize operations on the same business record.
      const bubiq10c2aRowId = Number(supplierReturnId);
      if (!Number.isSafeInteger(bubiq10c2aRowId) || bubiq10c2aRowId <= 0) {
        throw new Error("ID transaksi tidak valid");
      }
      await tx.$queryRaw`SELECT id FROM public.supplier_returns WHERE id = ${bubiq10c2aRowId} FOR UPDATE`;
      const bubiq10c2bReserved = bubiq10c2bRequest ? await reservePaymentRequest(tx, bubiq10c2bRequest) : null;
      if (bubiq10c2bReserved?.replayed) {
        bubiq10c2bReplayed = true;
        return bubiq10c2bReserved.saved;
      }

      const supplierReturn = await (tx.supplier_returns as any).findUnique({
        where: { id: supplierReturnId },
        include: {
          suppliers: true,
          supplier_return_items: {
            include: {
              supplier_return_batches: true,
              quarantine_item: true,
            },
          },
        },
      });

      if (!supplierReturn) {
        throw new Error('Retur supplier tidak ditemukan');
      }

      if (supplierReturn.status !== 'PENDING') {
        throw new Error('Retur supplier sudah diselesaikan');
      }

      for (const item of supplierReturn.supplier_return_items) {
        const product = await tx.products.findUnique({
          where: { id: item.product_id },
        });

        if (!product) {
          throw new Error('Produk tidak ditemukan');
        }

        let runningProductStock = Number(product.stock || 0);

        for (const batch of item.supplier_return_batches) {
          const qty = Number(batch.qty || 0);
          const costPrice = Number(batch.cost_price || 0);

          const oldStock = runningProductStock;
          const newStock = oldStock + qty;

          await tx.products.update({
            where: { id: product.id },
            data: {
              stock: {
                increment: qty,
              },
            },
          });

          let targetStockBatchId = batch.stock_batch_id || null;

          if (targetStockBatchId) {
            const stockBatch = await tx.stock_batches.findUnique({
              where: {
                id: targetStockBatchId,
              },
            });

            if (!stockBatch) {
              throw new Error("Stock batch asal retur tidak ditemukan");
            }

            await tx.stock_batches.update({
              where: {
                id: targetStockBatchId,
              },
              data: {
                qty_remaining: {
                  increment: qty,
                },
              },
            });
          } else if (item.quarantine_item_id) {
            const createdBatch = await tx.stock_batches.create({
              data: {
                product_id: product.id,
                supplier_id: supplierReturn.supplier_id,
                purchase_id: null,
                purchase_item_id: null,
                qty_in: qty,
                qty_remaining: qty,
                cost_price: costPrice,
              },
            });

            targetStockBatchId = createdBatch.id;

            await (tx.supplier_return_batches as any).update({
              where: { id: batch.id },
              data: { stock_batch_id: createdBatch.id },
            });
          } else {
            throw new Error(
              "Batch asal retur sudah tidak tersedia. Penyelesaian retur ini tidak dapat diproses otomatis",
            );
          }

          await tx.stock_movements.create({
            data: {
              product_id: product.id,
              user_id: user?.id || null,
              reference_type: 'SUPPLIER_RETURN_REPLACEMENT',
              reference_id: supplierReturn.id,
              movement_type: 'IN',
              qty,
              before_stock: oldStock,
              after_stock: newStock,
              notes: `Barang pengganti retur supplier ${supplierReturn.return_number}`,
            },
          });

          runningProductStock = newStock;
        }
      }

      await finalizeLinkedQuarantineItems(tx as any, {
        supplierReturn,
        resolution: "REPLACEMENT",
        userId: user?.id || null,
      });

      const updatedReturn = await tx.supplier_returns.update({
        where: { id: supplierReturn.id },
        data: {
          status: 'RESOLVED',
          resolution_type: 'REPLACEMENT',
          resolved_at: new Date(),
        },
        include: {
          suppliers: true,
          supplier_return_items: {
            include: {
              products: {
                include: {
                  product_units: true,
                },
              },
              supplier_return_batches: true,
            },
          },
        },
      });

      await createActivityLog({
        user_id: user?.id || null,
        action: "RESOLVE_SUPPLIER_RETURN",
        description: `Menyelesaikan retur supplier ${updatedReturn.return_number}`,
        reference_type: "SUPPLIER_RETURN",
        reference_id: updatedReturn.id,
      });

      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, updatedReturn);
      return updatedReturn;
    });

    res.json(result);
  } catch (error) {
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Gagal menyelesaikan retur supplier dengan barang pengganti',
    });
  }
};

export const resolveSupplierReturnCredit =
  async (
    req: Request,
    res: Response
  ) => {
    try {
      const user = (req as any).user;

      const supplierReturnId = Number(
        req.params.id
      );

      const {
        purchase_id,
        amount,
      } = req.body;

            // BUBIQ_10C2B_IDEMP_resolveSupplierReturnCredit: key is checked inside SAME transaction as stock/cash writes.
      const bubiq10c2bRequest = identifyMutationRequest(req, "SUPPLIER_RETURN_CREDIT", Number(supplierReturnId));
      let bubiq10c2bReplayed = false;

      const result =
        await prisma.$transaction(
          async (tx) => {
            // BUBIQ_10C2A_ROWLOCK_resolveSupplierReturnCredit: serialize operations on the same business record.
            const bubiq10c2aRowId = Number(supplierReturnId);
            if (!Number.isSafeInteger(bubiq10c2aRowId) || bubiq10c2aRowId <= 0) {
              throw new Error("ID transaksi tidak valid");
            }
            await tx.$queryRaw`SELECT id FROM public.supplier_returns WHERE id = ${bubiq10c2aRowId} FOR UPDATE`;
            const bubiq10c2bReserved = bubiq10c2bRequest ? await reservePaymentRequest(tx, bubiq10c2bRequest) : null;
            if (bubiq10c2bReserved?.replayed) {
              bubiq10c2bReplayed = true;
              return bubiq10c2bReserved.saved;
            }

            const supplierReturn =
              await (tx.supplier_returns as any).findUnique({
                where: {
                  id: supplierReturnId,
                },
                include: {
                  suppliers: true,
                  supplier_return_items: {
                    include: {
                      quarantine_item: true,
                    },
                  },
                },
              });

            if (!supplierReturn) {
              throw new Error(
                'Retur supplier tidak ditemukan'
              );
            }

            if (
              supplierReturn.status !==
              'PENDING'
            ) {
              throw new Error(
                'Retur supplier sudah diselesaikan'
              );
            }

            const purchase =
              await tx.purchases.findUnique({
                where: {
                  id: Number(purchase_id),
                },
              });

            if (!purchase) {
              throw new Error(
                'Purchase tidak ditemukan'
              );
            }

            const remainingAmount =
              Number(
                purchase.remaining_amount || 0
              );

            const creditAmount =
              Number(amount || 0);

            const totalReturn = Number(
              supplierReturn.total_return || 0
            );

            if (creditAmount > totalReturn) {
              throw new Error(
                "Nominal potongan tidak boleh melebihi total retur supplier"
              );
            }

            if (creditAmount > remainingAmount) {
              throw new Error(
                "Nominal potongan tidak boleh melebihi sisa hutang invoice supplier"
              );
            }

            if (
              creditAmount <= 0
            ) {
              throw new Error(
                'Nominal credit tidak valid'
              );
            }

            const newRemaining =
              Math.max(
                0,
                remainingAmount -
                  creditAmount
              );

            let paymentStatus =
              'PARTIAL';

            if (
              newRemaining <= 0
            ) {
              paymentStatus =
                'PAID';
            }

            await tx.supplier_return_credits.create(
              {
                data: {
                  supplier_return_id:
                    supplierReturn.id,

                  purchase_id:
                    purchase.id,

                  amount:
                    creditAmount,
                },
              }
            );

            await tx.purchase_payments.create({
              data: {
                purchase_id:
                  purchase.id,

                payment_amount:
                  creditAmount,

                payment_method:
                  'SUPPLIER_RETURN_CREDIT',

                notes:
                  `Potong nota dari retur supplier ${supplierReturn.return_number}`,

                created_by:
                  user?.id || null,
              },
            });

            await tx.purchases.update({
              where: {
                id: purchase.id,
              },

              data: {
                paid_amount: {
                  increment: creditAmount,
                },

                remaining_amount:
                  newRemaining,

                payment_status:
                  paymentStatus,
              },
            });

            await finalizeLinkedQuarantineItems(tx as any, {
              supplierReturn,
              resolution: "CREDIT_NOTE",
              userId: user?.id || null,
            });

            const updatedReturn =
              await tx.supplier_returns.update({
                where: {
                  id:
                    supplierReturn.id,
                },

                data: {
                  status:
                    'RESOLVED',

                  resolution_type:
                    'CREDIT_NOTE',

                  resolved_at:
                    new Date(),
                },
              });

            if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, updatedReturn);
            return updatedReturn;
          }
        );

      if (!bubiq10c2bReplayed) {
        await createActivityLog({
        user_id: user?.id || null,
        action: "RESOLVE_SUPPLIER_RETURN",
        description: `Menyelesaikan retur supplier ${result.return_number}`,
        reference_type: "SUPPLIER_RETURN",
        reference_id: result.id,
      });
      }

      res.json(result);
    } catch (error) {
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

      console.error(error);

      res.status(500).json({
        message:
          error instanceof Error
            ? error.message
            : 'Gagal resolve credit note supplier return',
      });
    }
  };

  export const cancelSupplierReturn = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || "").trim();

    if (!reason) {
      return res.status(400).json({
        message: "Alasan pembatalan retur supplier wajib diisi",
      });
    }

        // BUBIQ_10C2B_IDEMP_cancelSupplierReturn: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SUPPLIER_RETURN_CANCEL", Number(id));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      // BUBIQ_10C2A_ROWLOCK_cancelSupplierReturn: serialize operations on the same business record.
      const bubiq10c2aRowId = Number(id);
      if (!Number.isSafeInteger(bubiq10c2aRowId) || bubiq10c2aRowId <= 0) {
        throw new Error("ID transaksi tidak valid");
      }
      await tx.$queryRaw`SELECT id FROM public.supplier_returns WHERE id = ${bubiq10c2aRowId} FOR UPDATE`;
      const bubiq10c2bReserved = bubiq10c2bRequest ? await reservePaymentRequest(tx, bubiq10c2bRequest) : null;
      if (bubiq10c2bReserved?.replayed) {
        bubiq10c2bReplayed = true;
        return bubiq10c2bReserved.saved;
      }

      const qtx = tx as any;
      const supplierReturn = await qtx.supplier_returns.findUnique({
        where: { id },
        include: {
          supplier_return_items: {
            include: {
              supplier_return_batches: true,
              quarantine_item: true,
            },
          },
          supplier_return_credits: true,
        },
      });

      if (!supplierReturn) {
        throw new Error("Supplier return not found");
      }

      if (supplierReturn.status === "CANCELLED") {
        throw new Error("Retur supplier sudah dibatalkan");
      }

      if (supplierReturn.status !== "PENDING") {
        throw new Error(
          "Retur supplier hanya bisa dibatalkan jika status masih PENDING",
        );
      }

      if (supplierReturn.supplier_return_credits.length > 0) {
        throw new Error(
          "Retur supplier tidak bisa dibatalkan karena sudah menjadi potong nota",
        );
      }

      for (const item of supplierReturn.supplier_return_items as any[]) {
        if (item.quarantine_item_id) {
          const allocationRestores = item.supplier_return_batches.map(
            (batch: any) => {
              if (!batch.quarantine_batch_allocation_id) {
                throw new Error(
                  "Alokasi karantina asal retur supplier tidak ditemukan",
                );
              }

              return {
                id: batch.quarantine_batch_allocation_id,
                qty: Number(batch.qty || 0),
              };
            },
          );

          await incrementQuarantineAllocations(tx, allocationRestores);

          const restoredQty = allocationRestores.reduce(
            (sum: number, allocation: { qty: number }) => sum + allocation.qty,
            0,
          );
          const quarantineItem = await qtx.quarantine_items.findUnique({
            where: { id: item.quarantine_item_id },
          });

          if (!quarantineItem) {
            throw new Error("Barang karantina asal tidak ditemukan");
          }

          const nextRemaining =
            Number(quarantineItem.remaining_qty || 0) + restoredQty;

          if (nextRemaining > Number(quarantineItem.qty || 0) + 0.0001) {
            throw new Error(
              "Pembatalan retur supplier membuat qty karantina melebihi qty awal",
            );
          }

          const nextStatus = getQuarantineStatusFromCondition(quarantineItem);

          await qtx.quarantine_items.update({
            where: { id: quarantineItem.id },
            data: {
              remaining_qty: nextRemaining,
              status: nextStatus,
              physical_location: "IN_STORE",
              supplier_sent_at: null,
              resolved_at: null,
              resolved_by: null,
            },
          });

          await qtx.quarantine_movements.create({
            data: {
              quarantine_item_id: quarantineItem.id,
              movement_type: "SUPPLIER_RETURN_CANCELLED",
              qty: restoredQty,
              from_status: quarantineItem.status,
              to_status: nextStatus,
              reference_type: "SUPPLIER_RETURN",
              reference_id: supplierReturn.id,
              notes: `Retur supplier dibatalkan: ${reason}`,
              created_by: user?.id || null,
            },
          });

          continue;
        }

        for (const batch of item.supplier_return_batches as any[]) {
          const qty = Number(batch.qty || 0);

          if (!batch.stock_batch_id) {
            throw new Error(
              "Batch asal retur sudah tidak tersedia. Retur ini tidak dapat dibatalkan otomatis",
            );
          }

          const stockBatch = await tx.stock_batches.findUnique({
            where: { id: batch.stock_batch_id },
          });

          if (!stockBatch) {
            throw new Error("Stock batch asal retur tidak ditemukan");
          }

          const product = await tx.products.findUnique({
            where: { id: batch.product_id },
          });

          if (!product) {
            throw new Error("Product not found");
          }

          const beforeStock = Number(product.stock || 0);
          const afterStock = beforeStock + qty;

          await tx.stock_batches.update({
            where: { id: stockBatch.id },
            data: { qty_remaining: { increment: qty } },
          });

          await tx.products.update({
            where: { id: product.id },
            data: { stock: afterStock },
          });

          await tx.stock_movements.create({
            data: {
              product_id: product.id,
              user_id: user?.id || null,
              reference_type: "SUPPLIER_RETURN_CANCEL",
              reference_id: supplierReturn.id,
              movement_type: "IN",
              qty,
              before_stock: beforeStock,
              after_stock: afterStock,
              notes: `Cancel retur supplier ${
                supplierReturn.return_number || supplierReturn.id
              }. Reason: ${reason}`,
            },
          });
        }
      }

      const updatedReturn = await qtx.supplier_returns.update({
        where: { id: supplierReturn.id },
        data: {
          status: "CANCELLED",
          notes: `${supplierReturn.notes || ""}\nCANCELLED: ${reason}`.trim(),
        },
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

      await createActivityLog({
        user_id: user?.id || null,
        action: "CANCEL_SUPPLIER_RETURN",
        description: `Membatalkan retur supplier ${
          supplierReturn.return_number || supplierReturn.id
        }. Alasan: ${reason}`,
        reference_type: "SUPPLIER_RETURN",
        reference_id: supplierReturn.id,
      });

      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, updatedReturn);
      return updatedReturn;
    });

    res.json(result);
  } catch (error) {
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to cancel supplier return",
    });
  }
};
