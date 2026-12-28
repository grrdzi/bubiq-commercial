import { assertNoThirdPartyHistoryForMutation, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from "express";
import { sanitizeResponseByRole } from "../services/responseSecurity.service";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import {
  calculateSaleFinancialSummary,
} from "../services/saleFinancial.service";
import {
  evaluateSaleProfitGuardPreview,
  ProfitGuardError,
  sanitizeProfitGuardForStaff,
} from "../services/profitGuard.service";
import { createSaleWithBusinessRules } from "../services/createSale.service";
import { assertNoLegacyMarkupPayload, CommercialLegacyMarkupError } from "../services/commercialInputPolicy.service";
import { CommercialSaleContractError } from "../services/commercialSaleContract.service";
import { PaymentIdempotencyError } from "../services/paymentIdempotency.service";
import { identifySaleRequest } from "../services/saleIdempotency.service";

export const previewSaleProfitGuard = async (
  req: Request,
  res: Response,
) => {
  try {
    assertNoLegacyMarkupPayload(req.body);
    const result = await evaluateSaleProfitGuardPreview(prisma, {
      items: Array.isArray(req.body?.items) ? req.body.items : [],
      discount: req.body?.discount,
    });

    res.setHeader("Cache-Control", "no-store");

    if (String((req as any).user?.role || "").toUpperCase() !== "OWNER") {
      return res.json(sanitizeProfitGuardForStaff(result));
    }

    return res.json(result);
  } catch (error) {
    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error("Failed to preview Profit Guard:", error);

    return res.status(400).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menghitung Profit Guard",
    });
  }
};

export const createSale = async (
  req: Request,
  res: Response,
) => {
  try {
    const identity = identifySaleRequest(req);
    const { sale: result, profitGuardOverrideResult, replayed } =
      await createSaleWithBusinessRules({
        user: (req as any).user,
        body: req.body,
        idempotency: identity,
      });

    if (!replayed) {
      // Logging sesudah COMMIT bersifat best-effort.
      try {
        await createActivityLog({
          user_id: (req as any).user?.id || null,
          action: "CREATE_SALE",
          description: `Membuat transaksi ${result.invoice_number}`,
          reference_type: "SALE",
          reference_id: result.id,
        });
    
        if (result.sale_print_items.length > 0) {
          const printedTotal = result.sale_print_items.reduce(
            (sum, item) => sum + Number(item.total_price || 0),
            0,
          );
    
          await createActivityLog({
            user_id: (req as any).user?.id || null,
            action: "CREATE_CUSTOM_PRINT_RECEIPT",
            description: `Menggunakan Atur Nota Cetak untuk ${result.invoice_number}. Omzet transaksi ${Number(result.grand_total || 0)}, titipan ${Number((result as any).pass_through_total || 0)}, total snapshot nota ${printedTotal}. Catatan: sinkronisasi baris nota ditangani M2B2-3.`,
            reference_type: "SALE",
            reference_id: result.id,
          });
        }
    
        if (profitGuardOverrideResult) {
          await createActivityLog({
            user_id: (req as any).user?.id || null,
            action: "OVERRIDE_PROFIT_GUARD",
            description: `OWNER menyetujui transaksi ${result.invoice_number} dengan margin di bawah batas Profit Guard`,
            reference_type: "SALE",
            reference_id: result.id,
          });
        }
      } catch (activityLogError) {
        console.error("Sale committed; activity log failed:", activityLogError);
      }
    } else {
      res.setHeader("Idempotency-Replayed", "true");
    }

    return res.status(replayed ? 200 : 201).json(sanitizeResponseByRole(result, (req as any).user?.role));
  } catch (error) {
    console.error(error);

    if (error instanceof CommercialLegacyMarkupError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    if (error instanceof CommercialSaleContractError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }

    if (error instanceof PaymentIdempotencyError) {
      return res.status(error.httpStatus).json({ message: error.message });
    }


    if (error instanceof ProfitGuardError) {
      const isOwner =
        String((req as any).user?.role || "").trim().toUpperCase() ===
        "OWNER";

      return res.status(error.statusCode).json({
        message: error.message,
        code: error.code,
        profit_guard: isOwner
          ? error.result
          : sanitizeProfitGuardForStaff(error.result),
      });
    }

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to create sale",
    });
  }
};

export const updateSaleManualHpp = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const amount = Number(req.body?.manual_hpp_amount || 0);
    const note = String(req.body?.manual_hpp_note || "").trim();

    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({
        message: "HPP manual tidak valid",
      });
    }

    const updatedSale = await prisma.$transaction(async (tx) => {
      await assertNoThirdPartyHistoryForMutation(tx, id);
      return tx.sales.update({
        where: {
          id,
        },
        data: {
          manual_hpp_amount: amount,
          manual_hpp_note: note || null,
          is_legacy_debt: true,
        },
        include: {
          users: true,
          customers: true,
          customer_payments: {
            orderBy: {
              payment_date: "desc",
            },
          },
          sale_items: {
            include: {
              products: true,
              product_units: true,
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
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
        },
      });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "UPDATE_MANUAL_HPP",
      description: `Mengubah HPP manual invoice ${updatedSale.invoice_number} menjadi ${amount}`,
      reference_type: "SALE",
      reference_id: updatedSale.id,
    });

    const financial = calculateSaleFinancialSummary(updatedSale);

    return res.json({
      ...updatedSale,
      financial_summary: financial,
    });
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menyimpan HPP manual",
    });
  }
};
