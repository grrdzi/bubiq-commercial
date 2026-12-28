import { Request, Response } from "express";
import {
  PaymentIdempotencyError,
  identifyPaymentRequest,
  reservePaymentRequest,
  completePaymentRequest,
} from "../services/paymentIdempotency.service";
import { assertNoThirdPartyHistoryForMutation, assertThirdPartyDebtPaymentState, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import prisma from "../config/prisma";
import { postCommercialLiabilityAllocationForCustomerPayment, CommercialLiabilityIntegrityError } from "../services/commercialLiabilityPaymentPosting.service";
import { createActivityLog } from "../utils/activityLog";
import { calculateSaleFinancialSummary } from "../services/saleFinancial.service";
import {
  promotePendingThrForSale,
  replacePendingThrAllocationsForSale,
  syncThrCashReserveForSale,
} from "../services/thr.service";
import {
  isBusinessBankMethod,
  normalizeCashSource,
  recordFinancialEntry,
} from "../services/financialLedger.service";
import { getActiveCashSession } from "../services/saleTime.service";
import {
  isHeldCashDebtTransactionType,
  normalizeCustomerDebtPaymentMethod,
} from "../services/customerDebtPayment.service";
import {
  cleanupUploadedPaymentProofFile,
  renameCustomerDebtPaymentProofFile,
} from "../services/customerPaymentProof.service";
import {
  assertNoLegacyMarkupPayload,
  CommercialLegacyMarkupError,
} from "../services/commercialInputPolicy.service";
import {
  getHeldCashPaymentAmount,
  getTotalPositivePaymentAmount,
  normalizeCancelDebtRefundRows,
  recordCancelDebtCashDrawerEntry,
  recordCancelDebtHeldCashRelease,
} from "../services/customerDebtCancellation.service";

export const payCustomerDebt = async (
  req: Request,
  res: Response
) => {
  const originalProofPath = (req.file as Express.Multer.File | undefined)?.path;
  try {
    // Commercial-only: rejects all legacy markup keys, even when their value is 0.
    // Validate before entering the idempotent payment transaction.
    assertNoLegacyMarkupPayload(req.body);
    const user = (req as any).user;
    const sale_id = Number(req.params.id);

    const {
      payment_amount,
      payment_date,
      payment_method,
      notes,
      thr_allocations = [],
    } = req.body;

    const file = req.file as Express.Multer.File | undefined;
    const paymentIdentity = identifyPaymentRequest(req, "CUSTOMER_DEBT_PAYMENT", sale_id);
    let isReplay = false;

    const result = await prisma.$transaction(async (tx) => {
      const reservation = await reservePaymentRequest(tx, paymentIdentity);
      if (reservation.replayed) {
        isReplay = true;
        return reservation.saved;
      }

      // Tahap 10A: serialisasi pembayaran untuk nota yang sama.
      // Kunci sebelum membaca payment history/remaining agar dua request
      // paralel tidak sama-sama membaca saldo lama.
      const lockedSaleRows = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM sales WHERE id = ${sale_id} FOR UPDATE
      `;
      if (lockedSaleRows.length !== 1) {
        throw new Error("Sale not found");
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

      const hasTitipanHistory = await assertThirdPartyDebtPaymentState(tx, sale.id);

      const financial =
        calculateSaleFinancialSummary(sale);

      const currentPaid =
        financial.totalPaid;

      const currentGrandTotal =
        financial.finalRevenue;
      const currentPassThroughTotal = Math.max(
        Number(sale.pass_through_total || 0),
        0,
      );
      const currentBillableTotal =
        currentGrandTotal + currentPassThroughTotal;

      // For Commercial, the payment target equals the real store revenue
      // plus authentic third-party pass-through charges (not store revenue).
      // This preserves the legacy non-markup payment target exactly.
      const currentGrandTarget = currentBillableTotal;

      const currentRemaining = Math.max(
        currentGrandTarget - currentPaid,
        0,
      );

      if (currentRemaining <= 0) {
        throw new Error("Invoice already paid");
      }

      const payment = Number(payment_amount);

      if (payment <= 0) {
        throw new Error('Payment amount must be greater than 0');
      }

      const finalPayment =
        payment > currentRemaining
          ? currentRemaining
          : payment;

      const finalPaidAmount =
        currentPaid + finalPayment;

      const actualDebtRemainingAmount = Math.max(
        currentGrandTarget - finalPaidAmount,
        0,
      );

      const systemFinalPaidAmount = Math.min(
        finalPaidAmount,
        currentBillableTotal,
      );

      const remaining_amount = Math.max(
        currentBillableTotal - systemFinalPaidAmount,
        0,
      );

      let payment_status =
        actualDebtRemainingAmount <= 0 ? "PAID" : "PARTIAL";

      const customerDisplayName =
        sale.customers?.customer_name ||
        sale.customer_name ||
        "Umum";

      const normalizedDebtPaymentMethod =
        normalizeCustomerDebtPaymentMethod(payment_method);

      const proofImagePath = file
        ? renameCustomerDebtPaymentProofFile(file, {
            customerName: customerDisplayName,
            invoiceNumber: sale.invoice_number || `SALE-${sale.id}`,
            invoiceDate: sale.created_at,
            paymentMethod: normalizedDebtPaymentMethod || "BAYAR",
            nominalNota: currentGrandTarget,
          })
        : null;

      const debtPaymentTitle =
        remaining_amount <= 0
          ? "Pelunasan Nota Hutang"
          : "Bayar Sebagian Nota Hutang";

      const debtPaymentDescription = [
        `${debtPaymentTitle} ${sale.invoice_number}`,
        customerDisplayName,
        normalizedDebtPaymentMethod
          ? `via ${normalizedDebtPaymentMethod}`
          : null,
      ]
        .filter(Boolean)
        .join(" - ");

      const userPaymentNote = String(notes || "").trim();

      await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          paid_amount: systemFinalPaidAmount,

          remaining_amount,

          payment_status,

          actual_payment_target: currentGrandTarget,

          settled_at:
            actualDebtRemainingAmount <= 0
              ? payment_date
                ? new Date(payment_date)
                : new Date()
              : null,
        },
      });

      const paymentRecord = await tx.customer_payments.create({
        data: {
          sale_id: sale.id,

          payment_amount: Math.min(
            finalPayment,
            Math.max(currentBillableTotal - currentPaid, 0),
          ),

          payment_date: payment_date
            ? new Date(payment_date)
            : new Date(),

          payment_method: normalizedDebtPaymentMethod,

          proof_image: proofImagePath,

          created_by: user?.id || null,

          notes: userPaymentNote || debtPaymentDescription,
        },
      });

      // M2B3C2B: append the third-party ownership allocation inside the same
      // database transaction as the customer payment. Never credit cash/bank twice.
      // Sales without third-party obligations take a no-op path.
      await postCommercialLiabilityAllocationForCustomerPayment(tx, {
        saleId: sale.id,
        paymentId: paymentRecord.id,
        createdBy: user?.id || null,
      });

      if (hasTitipanHistory) await assertThirdPartyDebtPaymentState(tx, sale.id);

      if (isBusinessBankMethod(normalizedDebtPaymentMethod)) {
        await recordFinancialEntry(tx, {
          accountCode: "BUSINESS_BANK",
          direction: "IN",
          category: "CUSTOMER_DEBT_PAYMENT",
          amount: finalPayment,
          referenceType: "CUSTOMER_PAYMENT",
          referenceId: paymentRecord.id,
          description: userPaymentNote
            ? `${debtPaymentDescription} · Catatan: ${userPaymentNote}`
            : debtPaymentDescription,
          createdBy: user?.id || null,
        });
      }

      // Jika sale sebelumnya sudah lunas lalu muncul tambahan exchange,
      // pembayaran dialokasikan ke piutang exchange secara berurutan.
      let exchangePaymentToAllocate = finalPayment;

      const payableExchangeDebts = sale.exchange_transactions
        .filter(
          (exchange) =>
            exchange.settlement_type === "ADDITIONAL_PAYMENT" &&
            Number(exchange.previous_remaining_amount || 0) <= 0 &&
            ["UNPAID", "PARTIAL", "OVERDUE"].includes(
              exchange.settlement_status || "UNPAID",
            ),
        )
        .sort((a, b) => {
          const aTime = new Date(a.created_at || 0).getTime();
          const bTime = new Date(b.created_at || 0).getTime();
          return aTime - bTime || a.id - b.id;
        });

      for (const exchangeDebt of payableExchangeDebts) {
        if (exchangePaymentToAllocate <= 0) break;

        const exchangeRemaining = Math.max(
          Number(
            exchangeDebt.remaining_amount ||
              exchangeDebt.difference_amount ||
              0,
          ),
          0,
        );

        if (exchangeRemaining <= 0) continue;

        const allocatedAmount = Math.min(
          exchangePaymentToAllocate,
          exchangeRemaining,
        );
        const nextExchangePaid =
          Number(exchangeDebt.paid_amount || 0) + allocatedAmount;
        const nextExchangeRemaining = Math.max(
          exchangeRemaining - allocatedAmount,
          0,
        );

        await tx.exchange_transactions.update({
          where: { id: exchangeDebt.id },
          data: {
            paid_amount: nextExchangePaid,
            remaining_amount: nextExchangeRemaining,
            settlement_status:
              nextExchangeRemaining <= 0 ? "PAID" : "PARTIAL",
          },
        });

        exchangePaymentToAllocate -= allocatedAmount;
      }

      const isOriginalDebtLike =
        isHeldCashDebtTransactionType(sale.transaction_type);

      const openExchangeDebtDates = sale.exchange_transactions
        .filter(
          (exchange) =>
            exchange.settlement_type === "ADDITIONAL_PAYMENT" &&
            exchange.exchange_settlement_mode === "ADD_TO_DEBT" &&
            ["UNPAID", "PARTIAL", "OVERDUE"].includes(
              exchange.settlement_status || "UNPAID",
            ),
        )
        .map((exchange) => new Date(exchange.created_at || 0).getTime())
        .filter((value) => Number.isFinite(value) && value > 0);

      const exchangeDebtStartedAt =
        openExchangeDebtDates.length > 0
          ? Math.min(...openExchangeDebtDates)
          : null;

      const previousCashPayments = sale.customer_payments.reduce(
        (sum, payment) => {
          const previousPaymentMethod = String(
            payment.payment_method || "",
          )
            .trim()
            .toUpperCase();

          if (previousPaymentMethod !== "CASH") return sum;

          if (isOriginalDebtLike) {
            return sum + Number(payment.payment_amount || 0);
          }

          if (exchangeDebtStartedAt) {
            const paymentTime = new Date(payment.payment_date || 0).getTime();

            if (paymentTime >= exchangeDebtStartedAt) {
              return sum + Number(payment.payment_amount || 0);
            }
          }

          return sum;
        },
        0,
      );

      if (payment_status === 'PAID') {
        if (Array.isArray(thr_allocations) && thr_allocations.length > 0) {
          await replacePendingThrAllocationsForSale(tx, {
            saleId: sale.id,
            allocations: thr_allocations,
          });
        }

        await promotePendingThrForSale(tx, {
          saleId: sale.id,
          earnedAt: payment_date
            ? new Date(payment_date)
            : new Date(),
        });

        const openExchangeDebts =
          await tx.exchange_transactions.findMany({
            where: {
              sale_id: sale.id,
              settlement_status: {
                in: ["UNPAID", "PARTIAL", "OVERDUE"],
              },
            },
          });

        for (const exchangeDebt of openExchangeDebts) {
          await tx.exchange_transactions.update({
            where: { id: exchangeDebt.id },
            data: {
              settlement_status: "PAID",
              paid_amount: Number(exchangeDebt.difference_amount || 0),
              remaining_amount: 0,
            },
          });
        }

        const cashSettlementAmount =
          payment_status === "PAID"
            ? isOriginalDebtLike || exchangeDebtStartedAt
              ? previousCashPayments +
                (normalizedDebtPaymentMethod === "CASH" ? finalPayment : 0)
              : normalizedDebtPaymentMethod === "CASH"
              ? finalPayment
              : 0
            : 0;

        const existingSettlementCashEntry =
          await tx.cash_entries.findFirst({
            where: {
              reference_type: "SALE_SETTLEMENT",
              reference_id: sale.id,
            },
            orderBy: {
              id: "desc",
            },
          });

        if (cashSettlementAmount > 0) {
          const activeCashSession =
            await getActiveCashSession(tx);

          if (!activeCashSession) {
            throw new Error(
              "Cash session is not opened for today"
            );
          }

          const settlementDescription =
            previousCashPayments > 0
              ? `Pelunasan Nota Hutang ${sale.invoice_number} - ${customerDisplayName} via CASH (akumulasi cash tertahan)`
              : `Pelunasan Nota Hutang ${sale.invoice_number} - ${customerDisplayName} via CASH`;

          if (existingSettlementCashEntry) {
            await tx.cash_entries.update({
              where: {
                id: existingSettlementCashEntry.id,
              },
              data: {
                cash_session_id: activeCashSession.id,
                entry_type: "IN",
                category: "SALE_SETTLEMENT",
                amount: cashSettlementAmount,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: settlementDescription,
                created_by:
                  existingSettlementCashEntry.created_by || user?.id || null,
              },
            });
          } else {
            await tx.cash_entries.create({
              data: {
                cash_session_id: activeCashSession.id,
                entry_type: "IN",
                category: "SALE_SETTLEMENT",
                amount: cashSettlementAmount,
                affect_profit: false,
                affect_cash: true,
                payment_method: "CASH",
                description: settlementDescription,
                reference_type: "SALE_SETTLEMENT",
                reference_id: sale.id,
                created_by: user?.id || null,
              },
            });
          }
        }

        await syncThrCashReserveForSale(tx, {
          saleId: sale.id,
          userId: user?.id || null,
          description: `Pemisahan THR saat pelunasan ${sale.invoice_number}`,
        });
      }

      const updatedSale = await tx.sales.findUnique({
        where: {
          id: sale.id,
        },
        include: {
        users: true,
        customers: true,
          customer_payments: {
            orderBy: {
              payment_date: 'desc',
            },
          },
          sale_items: {
            include: {
              products: true,
              product_units: true,
            },
          },
        },
      });

      if (hasTitipanHistory) await assertThirdPartyDebtPaymentState(tx, sale.id);
      await completePaymentRequest(tx, paymentIdentity, updatedSale);
      return updatedSale;
    }, { timeout: 30000, maxWait: 10000 });

    if (isReplay) {
      cleanupUploadedPaymentProofFile(file);
      res.setHeader("Idempotency-Replayed", "true");
    } else {
      // A failed activity log must not turn a committed payment into a 500
      // and invite the client to submit a different key after a timeout.
      try {
        await createActivityLog({
          user_id: user?.id || null,
          action: 'PAY_CUSTOMER_DEBT',
      description: `Pembayaran piutang ${result?.invoice_number} - ${result?.customer_name || result?.customers?.customer_name || "Umum"}`,
      reference_type: 'SALE',
      reference_id: sale_id,
        });
      } catch (logError) {
        console.error("Payment succeeded but activity log failed:", logError);
      }
    }

    res.json(result);
  } catch (error) {
    // A committed transaction can be reported as failed if a connection
    // drops during COMMIT acknowledgement. Retain a renamed proof rather
    // than risk deleting evidence of an already-committed payment.
    const failedProof = req.file as Express.Multer.File | undefined;
    if (!failedProof || failedProof.path === originalProofPath) {
      cleanupUploadedPaymentProofFile(failedProof);
    } else {
      console.error("Payment state uncertain: renamed proof retained for audit", failedProof.filename);
    }

    console.error(error);

    if (error instanceof ThirdPartyCrossPathBlocked || error instanceof CommercialLiabilityIntegrityError) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    const status = error instanceof CommercialLegacyMarkupError
      ? error.statusCode
      : error instanceof PaymentIdempotencyError
        ? error.httpStatus
        : 500;
    res.status(status).json({
      ...(error instanceof CommercialLegacyMarkupError ? { code: error.code } : {}),
      message:
        error instanceof Error
          ? error.message
          : 'Failed to pay customer debt',
    });
  }
};

export const cancelDebtSale = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;
    const sale_id = Number(req.params.id);

    const {
      cancel_reason,
      refund_method,
      refunds,
      cash_source,
      cash_refund_source,
      held_cash_release_source,
    } = req.body;

    const result = await prisma.$transaction(async (tx) => {
      await assertNoThirdPartyHistoryForMutation(tx, sale_id);
      const sale = await tx.sales.findUnique({
        where: {
          id: sale_id,
        },
        include: {
          sale_items: {
            include: {
              sale_item_batches: true,
            },
          },
          customer_payments: true,
          exchange_transactions: true,
          returns: true,
        },
      });

      if (!sale) {
        throw new Error('Sale not found');
      }

      if (
        !["DEBT", "PARTIAL"].includes(
          sale.payment_status || ""
        )
      ) {
        throw new Error(
          "Hanya invoice hutang / DP yang belum lunas yang bisa dibatalkan melalui Cancel Debt"
        );
      }

      if (
        sale.exchange_transactions.length > 0
      ) {
        throw new Error(
          "Invoice yang sudah pernah exchange tidak bisa dicancel langsung. Batalkan/rollback exchange terlebih dahulu."
        );
      }

      if (
        sale.returns.length > 0
      ) {
        throw new Error(
          "Invoice yang sudah pernah retur tidak bisa dicancel langsung."
        );
      }

      if (sale.payment_status === 'PAID') {
        throw new Error('Paid invoice cannot be cancelled');
      }

      if (sale.cancelled_at) {
        throw new Error('Invoice already cancelled');
      }

      const paidAmount = getTotalPositivePaymentAmount(
        sale.customer_payments,
      );
      const heldCashAmount = getHeldCashPaymentAmount(
        sale.customer_payments,
      );

      const refundRows = normalizeCancelDebtRefundRows({
        refunds,
        refundMethod: refund_method,
        totalPaid: paidAmount,
        fallbackCashSource: cash_refund_source || cash_source,
      });

      const releaseCashSource = normalizeCashSource(
        held_cash_release_source,
        "CASH_STORAGE",
      );

      for (const item of sale.sale_items) {
        const product = await tx.products.findUnique({
          where: {
            id: item.product_id,
          },
        });

        if (!product) {
          throw new Error("Product not found");
        }

        const oldStock = Number(product.stock || 0);
        const newStock = oldStock + Number(item.converted_qty);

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
                increment: Number(batch.qty || 0),
              },
            },
          });
        }

        await tx.stock_movements.create({
          data: {
            product_id: item.product_id,
            user_id: user?.id || null,
            reference_type: 'CANCEL_DEBT',
            reference_id: sale.id,
            movement_type: 'IN',
            qty: item.converted_qty,
            before_stock: oldStock,
            after_stock: newStock,
            notes: `Cancel debt invoice ${sale.invoice_number}`,
          },
        });
      }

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

      let remainingHeldCash = heldCashAmount;
      const baseDescription =
        String(cancel_reason || "").trim() ||
        `Cancel invoice hutang ${sale.invoice_number}`;

      for (const refund of refundRows) {
        if (refund.method === "CASH") {
          const heldCashUsed = Math.min(
            remainingHeldCash,
            refund.amount,
          );
          const cashShortfall = Math.max(
            refund.amount - heldCashUsed,
            0,
          );

          remainingHeldCash -= heldCashUsed;

          if (cashShortfall > 0) {
            if (refund.cashSource === "CASH_DRAWER") {
              await recordCancelDebtCashDrawerEntry(tx, {
                direction: "OUT",
                category: "CANCEL_DEBT_REFUND",
                amount: cashShortfall,
                description:
                  `${baseDescription} · Refund cash tambahan dari kas laci ${sale.invoice_number}`,
                saleId: sale.id,
                userId: user?.id || null,
              });
            } else {
              await recordFinancialEntry(tx, {
                accountCode: "CASH_STORAGE",
                direction: "OUT",
                category: "CANCEL_DEBT_REFUND",
                amount: cashShortfall,
                referenceType: "CANCEL_DEBT",
                referenceId: sale.id,
                description:
                  `${baseDescription} · Refund cash tambahan dari kas simpanan ${sale.invoice_number}`,
                createdBy: user?.id || null,
              });
            }
          }

          await tx.customer_payments.create({
            data: {
              sale_id: sale.id,
              payment_amount: -refund.amount,
              payment_method: "CASH",
              notes:
                `${baseDescription} · Refund CASH ${refund.amount}. ` +
                `Dipakai dari uang titipan cash ${heldCashUsed}. ` +
                `Tambahan dari ${refund.cashSource === "CASH_DRAWER" ? "Kas Laci" : "Kas Simpanan"} ${cashShortfall}.`,
              created_by: user?.id || null,
            },
          });

          continue;
        }

        await recordFinancialEntry(tx, {
          accountCode: "BUSINESS_BANK",
          direction: "OUT",
          category: "CANCEL_DEBT_REFUND",
          amount: refund.amount,
          referenceType: "CANCEL_DEBT",
          referenceId: sale.id,
          description:
            `${baseDescription} · Refund ${refund.method} invoice ${sale.invoice_number}`,
          createdBy: user?.id || null,
        });

        await tx.customer_payments.create({
          data: {
            sale_id: sale.id,
            payment_amount: -refund.amount,
            payment_method: refund.method,
            notes:
              `${baseDescription} · Refund ${refund.method} karena invoice dibatalkan`,
            created_by: user?.id || null,
          },
        });
      }

      if (remainingHeldCash > 0) {
        await recordCancelDebtHeldCashRelease(tx, {
          cashSource: releaseCashSource,
          amount: remainingHeldCash,
          description:
            `${baseDescription} · Pelepasan uang titipan cash invoice ${sale.invoice_number} ke ${releaseCashSource === "CASH_DRAWER" ? "Kas Laci" : "Kas Simpanan"}`,
          saleId: sale.id,
          userId: user?.id || null,
        });
      }

      const cancelledSale = await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          payment_status: "CANCELLED",
          paid_amount: 0,
          remaining_amount: 0,
          settled_at: null,
          cancelled_at: new Date(),
          cancel_reason:
            cancel_reason || "Debt invoice cancelled",
        },
        include: {
          customers: true,
          customer_payments: true,
          sale_items: {
            include: {
              products: true,
              product_units: true,
            },
          },
        },
      });

      return cancelledSale;
    });
    await createActivityLog({
      user_id: user?.id || null,
      action: 'CANCEL_DEBT_SALE',
      description: `Membatalkan invoice hutang ${result.invoice_number}`,
      reference_type: 'SALE',
      reference_id: result.id,
    });

    res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to cancel debt sale',
    });
  }
};

export const refundSaleOverpayment = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;
    const saleId = Number(req.params.id);

    const {
      refund_method,
      cash_source,
      notes,
    } = req.body;

    if (!["CASH", "TRANSFER"].includes(refund_method)) {
      return res.status(400).json({
        message: "Metode refund harus CASH atau TRANSFER",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      await assertNoThirdPartyHistoryForMutation(tx, saleId);
      const sale = await tx.sales.findUnique({
        where: {
          id: saleId,
        },
        include: {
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
        throw new Error("Transaksi tidak ditemukan");
      }

      const financial =
        calculateSaleFinancialSummary(sale);

      const grandTotal =
        financial.finalRevenue;

      const paidAmount =
        financial.totalPaid;

      const overpaidAmount =
        paidAmount - grandTotal;

      if (overpaidAmount <= 0) {
        throw new Error("Transaksi tidak memiliki kelebihan bayar");
      }

      if (refund_method === "CASH") {
        const sourceCode = normalizeCashSource(cash_source, "CASH_DRAWER");

        if (sourceCode === "CASH_DRAWER") {
          const activeCashSession =
            await getActiveCashSession(tx);

          if (!activeCashSession) {
            throw new Error("Cash session hari ini belum dibuka");
          }

          await tx.cash_entries.create({
            data: {
              cash_session_id: activeCashSession.id,
              entry_type: "OUT",
              category: "CUSTOMER_REFUND",
              amount: overpaidAmount,
              affect_profit: false,
              affect_cash: true,
              payment_method: "CASH",
              description:
                notes ||
                `Refund kelebihan bayar ${sale.invoice_number} dari kas laci`,
              reference_type: "SALE",
              reference_id: sale.id,
              created_by: user?.id || null,
            },
          });
        } else {
          await recordFinancialEntry(tx, {
            accountCode: "CASH_STORAGE",
            direction: "OUT",
            category: "CUSTOMER_REFUND",
            amount: overpaidAmount,
            referenceType: "SALE",
            referenceId: sale.id,
            description:
              notes ||
              `Refund kelebihan bayar ${sale.invoice_number} dari kas simpanan`,
            createdBy: user?.id || null,
          });
        }
      } else if (isBusinessBankMethod(refund_method)) {
        await recordFinancialEntry(tx, {
          accountCode: "BUSINESS_BANK",
          direction: "OUT",
          category: "CUSTOMER_REFUND",
          amount: overpaidAmount,
          referenceType: "SALE",
          referenceId: sale.id,
          description:
            notes ||
            `Refund kelebihan bayar ${sale.invoice_number} via ${String(refund_method || "").toUpperCase()}`,
          createdBy: user?.id || null,
        });
      }

      await tx.customer_payments.create({
        data: {
          sale_id: sale.id,
          payment_amount: -overpaidAmount,
          payment_method: refund_method,
          notes:
            notes ||
            "Refund kelebihan bayar customer",
          created_by: user?.id || null,
        },
      });

      const updatedSale = await tx.sales.update({
        where: {
          id: sale.id,
        },
        data: {
          paid_amount: grandTotal,
          remaining_amount: 0,
          payment_status: "PAID",
          settled_at: new Date(),
        },
      });

      return updatedSale;
    });

    res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal refund kelebihan bayar",
    });
  }
};

