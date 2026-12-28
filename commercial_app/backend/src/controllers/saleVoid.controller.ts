import { assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Prisma } from "@prisma/client";
import { Request, Response } from "express";
import prisma from "../config/prisma";
import { PaymentIdempotencyError, reservePaymentRequest, completePaymentRequest } from "../services/paymentIdempotency.service";
import { identifyMutationRequest } from "../services/mutationIdempotency.service";
import { createActivityLog } from "../utils/activityLog";
import {
  createVoidThrReversal,
  syncThrCashReserveForSale,
} from "../services/thr.service";
import { getActiveCashSession } from "../services/saleTime.service";
import { recordFinancialEntry } from "../services/financialLedger.service";
import {
  assertCleanCommercialCommissionBoundary,
  LegacyCommissionReconciliationRequired,
} from "../services/markupCommission.service";

function money(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount)
    ? Math.round((amount + Number.EPSILON) * 100) / 100
    : 0;
}

function sumSignedEntries<
  T extends { direction?: string | null; amount?: unknown },
>(entries: T[]) {
  return money(
    entries.reduce((total, entry) => {
      const amount = money(entry.amount);
      return total +
        (String(entry.direction || "").toUpperCase() === "OUT"
          ? -amount
          : amount);
    }, 0),
  );
}

async function getSaleMoneyStillRecorded(
  tx: Prisma.TransactionClient,
  saleId: number,
  paymentIds: number[],
) {
  const relatedFinancialEntries = await tx.financial_entries.findMany({
    where: {
      account: {
        code: "BUSINESS_BANK",
      },
      OR: [
        {
          reference_type: "SALE",
          reference_id: saleId,
        },
        ...(paymentIds.length > 0
          ? [
              {
                reference_type: "CUSTOMER_PAYMENT",
                reference_id: {
                  in: paymentIds,
                },
              },
            ]
          : []),
      ],
    },
    select: {
      direction: true,
      amount: true,
    },
  });

  const priorBankVoidRefunds = await tx.financial_entries.findMany({
    where: {
      account: {
        code: "BUSINESS_BANK",
      },
      direction: "OUT",
      category: "VOID_SALE_REFUND",
      reference_type: "VOID_SALE",
      reference_id: saleId,
    },
    select: {
      amount: true,
      direction: true,
    },
  });

  const relatedCashEntries = await tx.cash_entries.findMany({
    where: {
      affect_cash: true,
      OR: [
        {
          reference_type: "SALE",
          reference_id: saleId,
        },
        {
          reference_type: "SALE_SETTLEMENT",
          reference_id: saleId,
        },
      ],
    },
    select: {
      entry_type: true,
      amount: true,
    },
  });

  const priorCashVoidRefunds = await tx.cash_entries.findMany({
    where: {
      entry_type: "OUT",
      category: "VOID_SALE_REFUND",
      reference_type: "VOID_SALE",
      reference_id: saleId,
    },
    select: {
      amount: true,
    },
  });

  const bankNetBeforeVoid = sumSignedEntries(relatedFinancialEntries);
  const bankAlreadyReversed = money(
    priorBankVoidRefunds.reduce(
      (total, entry) => total + money(entry.amount),
      0,
    ),
  );

  const cashNetBeforeVoid = money(
    relatedCashEntries.reduce((total, entry) => {
      const amount = money(entry.amount);
      return total +
        (String(entry.entry_type || "").toUpperCase() === "OUT"
          ? -amount
          : amount);
    }, 0),
  );
  const cashAlreadyReversed = money(
    priorCashVoidRefunds.reduce(
      (total, entry) => total + money(entry.amount),
      0,
    ),
  );

  return {
    bankToReverse: Math.max(
      money(bankNetBeforeVoid - bankAlreadyReversed),
      0,
    ),
    cashToReverse: Math.max(
      money(cashNetBeforeVoid - cashAlreadyReversed),
      0,
    ),
  };
}

async function zeroCustomerPayments(
  tx: Prisma.TransactionClient,
  args: {
    saleId: number;
    invoiceNumber: string;
    userId?: number | null;
  },
) {
  const payments = await tx.customer_payments.findMany({
    where: {
      sale_id: args.saleId,
    },
    orderBy: {
      id: "asc",
    },
  });

  const netByMethod = new Map<string, number>();

  for (const payment of payments) {
    const method = String(payment.payment_method || "UNKNOWN").toUpperCase();
    netByMethod.set(
      method,
      money((netByMethod.get(method) || 0) + money(payment.payment_amount)),
    );
  }

  for (const [method, netAmount] of netByMethod.entries()) {
    if (netAmount <= 0) continue;

    await tx.customer_payments.create({
      data: {
        sale_id: args.saleId,
        payment_amount: -netAmount,
        payment_method: method,
        notes: `Pembalikan pembayaran karena void ${args.invoiceNumber}`,
        created_by: args.userId || null,
      },
    });
  }
}

export const voidSale = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const saleId = Number(req.params.id);
    const {
      void_reason,
      reverse_paid_markup = false,
      markup_money_returned = false,
    } = req.body;

    // Accept the two literal false flags from older clients; never silently
    // discard a requested historical reversal or truthy/non-boolean flags.
    if (reverse_paid_markup !== false || markup_money_returned !== false) {
      throw new LegacyCommissionReconciliationRequired();
    }

        // BUBIQ_10C2B_IDEMP_voidSale: key is checked inside SAME transaction as stock/cash writes.
    const bubiq10c2bRequest = identifyMutationRequest(req, "SALE_VOID", Number(saleId));
    let bubiq10c2bReplayed = false;

    const result = await prisma.$transaction(async (tx) => {
      // BUBIQ_10C2A_ROWLOCK_voidSale: serialize operations on the same business record.
      const bubiq10c2aRowId = Number(saleId);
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
          id: saleId,
        },
        include: {
          sale_items: {
            include: {
              sale_item_batches: true,
            },
          },
          customer_payments: true,
          returns: {
            select: {
              id: true,
            },
          },
          exchange_transactions: {
            select: {
              id: true,
            },
          },
        },
      });

      if (!sale) {
        throw new Error("Sale not found");
      }

      if (
        sale.payment_status === "VOID" ||
        sale.payment_status === "CANCELLED"
      ) {
        throw new Error("Sale already cancelled or voided");
      }

      if (sale.returns.length > 0 || sale.exchange_transactions.length > 0) {
        throw new Error(
          "Transaksi yang sudah memiliki retur atau exchange tidak dapat langsung di-void. Selesaikan rollback retur/exchange terlebih dahulu.",
        );
      }

      if (user?.role !== "OWNER") {
        if (sale.user_id !== user?.id) {
          throw new Error(
            "Staff hanya boleh void transaksi miliknya sendiri",
          );
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        if (!sale.created_at) {
          throw new Error("Tanggal transaksi tidak ditemukan");
        }

        const saleDate = new Date(sale.created_at);
        if (saleDate < today || saleDate >= tomorrow) {
          throw new Error("Staff hanya boleh void transaksi hari ini");
        }
      }

      await assertNoThirdPartyHistoryForMutation(tx, sale.id);

      await assertCleanCommercialCommissionBoundary(tx);

      const { bankToReverse, cashToReverse } =
        await getSaleMoneyStillRecorded(
          tx,
          sale.id,
          sale.customer_payments.map((payment) => payment.id),
        );

      const activeCashSession =
        cashToReverse > 0
          ? await getActiveCashSession(tx)
          : null;

      if (cashToReverse > 0 && !activeCashSession) {
        throw new Error(
          "Kas harian harus dibuka untuk membalik uang kas transaksi ini.",
        );
      }

      for (const item of sale.sale_items) {
        const product = await tx.products.findUnique({
          where: {
            id: item.product_id,
          },
        });

        const oldStock = money(product?.stock);
        const restoredQty = money(item.converted_qty);
        const newStock = money(oldStock + restoredQty);

        await tx.products.update({
          where: {
            id: item.product_id,
          },
          data: {
            stock: {
              increment: item.converted_qty,
            },
          },
        });

        for (const batch of item.sale_item_batches) {
          await tx.stock_batches.update({
            where: {
              id: batch.stock_batch_id,
            },
            data: {
              qty_remaining: {
                increment: money(batch.qty),
              },
            },
          });
        }

        await tx.stock_movements.create({
          data: {
            product_id: item.product_id,
            user_id: user?.id || null,
            reference_type: "VOID_SALE",
            reference_id: sale.id,
            movement_type: "IN",
            qty: restoredQty,
            before_stock: oldStock,
            after_stock: newStock,
            notes: `Void invoice ${sale.invoice_number}`,
          },
        });
      }

      if (cashToReverse > 0 && activeCashSession) {
        await tx.cash_entries.create({
          data: {
            cash_session_id: activeCashSession.id,
            entry_type: "OUT",
            category: "VOID_SALE_REFUND",
            amount: cashToReverse,
            affect_profit: false,
            affect_cash: true,
            payment_method: "CASH",
            description: `Pembalikan uang kas karena void ${sale.invoice_number}`,
            reference_type: "VOID_SALE",
            reference_id: sale.id,
            created_by: user?.id || null,
          },
        });
      }

      if (bankToReverse > 0) {
        await recordFinancialEntry(tx, {
          accountCode: "BUSINESS_BANK",
          direction: "OUT",
          category: "VOID_SALE_REFUND",
          amount: bankToReverse,
          referenceType: "VOID_SALE",
          referenceId: sale.id,
          description: `Pembalikan uang rekening karena void ${sale.invoice_number}`,
          createdBy: user?.id || null,
          allowNegativeBalance: false,
        });
      }

      await zeroCustomerPayments(tx, {
        saleId: sale.id,
        invoiceNumber: sale.invoice_number,
        userId: user?.id || null,
      });

      await tx.customer_thr_transactions.updateMany({
        where: {
          sale_id: sale.id,
          status: "PENDING",
        },
        data: {
          status: "CANCELLED",
          earned_at: null,
        },
      });

      await createVoidThrReversal(tx, {
        saleId: sale.id,
        customerId: sale.customer_id,
      });

      await syncThrCashReserveForSale(tx, {
        saleId: sale.id,
        userId: user?.id || null,
        description: `Pengembalian reserve THR karena void ${sale.invoice_number}`,
      });

      const bubiq10c2bFinal = await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          payment_status: "VOID",
          paid_amount: 0,
          change_amount: 0,
          settled_at: null,
          remaining_amount: 0,
          cancelled_at: new Date(),
          cancel_reason: void_reason || "Sale voided by owner",
        },
        include: {
          users: true,
          customers: true,
          sale_items: {
            include: {
              products: true,
              product_units: true,
            },
          },
          customer_payments: true,
          returns: true,
        },
      });
      if (bubiq10c2bRequest) await completePaymentRequest(tx, bubiq10c2bRequest, bubiq10c2bFinal);
      return bubiq10c2bFinal;
    });

    if (!bubiq10c2bReplayed) {
      await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "VOID_SALE",
      description: `Void transaksi ${result.invoice_number}; pembayaran kas/rekening dibalik berdasarkan mutasi aktual`,
      reference_type: "SALE",
      reference_id: result.id,
    });
    }

    res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
      if (error instanceof LegacyCommissionReconciliationRequired) {
        return res.status(error.statusCode).json({ code: error.code, message: error.message });
      }
      if (error instanceof PaymentIdempotencyError) {
        return res.status(error.httpStatus).json({ message: error.message });
      }

    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to void sale",
    });
  }
};
