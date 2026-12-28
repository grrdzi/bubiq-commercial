import { Router } from 'express';
import { reviewThirdPartyLedgerSnapshot } from '../services/commercialPaymentAllocationPreview.service';
import { loadThirdPartyReviewSnapshot, previewThirdPartyRefundGuard, previewThirdPartyRefundHistory, ThirdPartyLifecycleBlocked, ThirdPartyCrossPathBlocked } from '../services/commercialThirdPartyLifecycle.service';
import prisma from '../config/prisma';
import { previewCommercialReceiptQuote } from '../services/commercialReceiptPreview.service';
import { CommercialSaleContractError } from '../services/commercialSaleContract.service';
import { CommercialLegacyMarkupError } from '../services/commercialInputPolicy.service';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';
import { uploadPaymentProof } from '../middlewares/upload.middleware';
import { getPagedSales } from '../controllers/saleListPaged.controller';
import { getSaleCorrectionAudit, postSaleCorrectionAudit } from '../controllers/saleCorrectionAudit.controller';
import {
  getCustomerSpecificPrices,
  saveCustomerSpecificPrice,
  removeCustomerSpecificPrice,
  quoteCustomerSpecificPrices,
} from '../controllers/customerPricing.controller';

import {
  createSale,
  getSales,
  getSaleDetail,
  voidSale,
  returnSale,
  payCustomerDebt,
  cancelDebtSale,
  getCustomerDebtSummary,
  refundSaleOverpayment,
  getPrintServices,
  getCustomerProductPriceHistory,
  getLatestPrintableSale,
  validateSaleStock,
  previewSaleProfitGuard,
  getActiveCustomerDebtSales,
  getSaleDebtAdjustments,
  addDebtSaleItems,
  returnDebtSaleItems,
  updateSaleManualHpp,
} from '../controllers/sale.controller';

const router = Router();

// M2B3B: explicit temporary guard until pass-through liability ledger (M2B3C).
// Authentication + OWNER authorization still run before this handler.
const passThroughLedgerPending = (_req: import("express").Request, res: import("express").Response) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({
    code: "COMMERCIAL_PASS_THROUGH_LEDGER_PENDING",
    message: "Jasa titipan sementara belum tersedia sampai pencatatan kewajiban selesai.",
  });
};

router.get(
  '/customer-debt-summary',
  authMiddleware,
  allowRoles('OWNER'),
  getCustomerDebtSummary
);

router.get(
  '/print-services',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  getPrintServices
);

router.get('/customer-prices', authMiddleware, allowRoles('OWNER', 'STAFF'), getCustomerSpecificPrices);
router.put('/customer-prices', authMiddleware, allowRoles('OWNER'), saveCustomerSpecificPrice);
router.delete('/customer-prices', authMiddleware, allowRoles('OWNER'), removeCustomerSpecificPrice);
router.post('/customer-prices/quote', authMiddleware, allowRoles('OWNER', 'STAFF'), quoteCustomerSpecificPrices);

router.get(
  '/customer-price-history',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  getCustomerProductPriceHistory
);

router.get(
  '/latest-printable',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  getLatestPrintableSale
);

router.post(
  '/validate-stock',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  validateSaleStock
);

// M2B2-3B2A: Owner-only preflight, READ ONLY. No invoice, stock, or payment write.
router.post('/receipt-quote', authMiddleware, allowRoles('OWNER'), async (req, res) => {
  try {
    const quote = await previewCommercialReceiptQuote(prisma, req.body);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(quote);
  } catch (error) {
    if (error instanceof CommercialSaleContractError || error instanceof CommercialLegacyMarkupError) {
      return res.status(400).json({ code: error.code, message: error.message });
    }
    console.error('Commercial receipt-quote failed:', error);
    return res.status(500).json({ message: 'Gagal mempersiapkan preview nota.' });
  }
});

router.post(
  '/profit-guard',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  previewSaleProfitGuard
);

router.get(
  '/active-debts',
  authMiddleware,
  allowRoles('OWNER'),
  getActiveCustomerDebtSales
);

router.get('/paged', authMiddleware, allowRoles('OWNER', 'STAFF'), getPagedSales);

router.get('/', authMiddleware, allowRoles('OWNER', 'STAFF'), getSales);

router.get('/:id/correction-audit', authMiddleware, allowRoles('OWNER'), getSaleCorrectionAudit);
router.post('/:id/correction-audit', authMiddleware, allowRoles('OWNER'), postSaleCorrectionAudit);

// M4G: OWNER-only structural preview; never posts, replays or changes balances.
router.get('/:id/third-party-review', authMiddleware, allowRoles('OWNER'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawId = req.params.id;
  if (typeof rawId !== 'string' || !/^[1-9]\d*$/.test(rawId) ||
      !Number.isSafeInteger(Number(rawId)) || Number(rawId) > 2147483647) {
    return res.status(400).json({ message: 'ID nota tidak valid.' });
  }
  try {
    // Prisma can issue multiple SELECTs for relations: use one repeatable snapshot.
    const sale = await prisma.$transaction(tx => loadThirdPartyReviewSnapshot(tx, Number(rawId)), { isolationLevel: 'RepeatableRead' });
    if (!sale) return res.status(404).json({ message: 'Nota tidak ditemukan.' });
    return res.json(reviewThirdPartyLedgerSnapshot(sale));
  } catch (error) {
    console.error('Commercial third-party review failed:', error);
    return res.status(500).json({ message: 'Pemeriksaan titipan belum dapat dimuat.' });
  }
});

router.get('/:id', authMiddleware, allowRoles('OWNER', 'STAFF'), getSaleDetail);

router.post('/', authMiddleware, allowRoles('OWNER', 'STAFF'), createSale);

router.get(
  '/:id/debt-adjustments',
  authMiddleware,
  allowRoles('OWNER'),
  getSaleDebtAdjustments
);

router.post(
  '/:id/debt-adjustments/add-items',
  authMiddleware,
  allowRoles('OWNER'),
  addDebtSaleItems
);

router.post(
  '/:id/debt-adjustments/return-items',
  authMiddleware,
  allowRoles('OWNER'),
  returnDebtSaleItems
);

router.post(
  '/:id/debt-adjustments/pass-through-services',
  authMiddleware,
  allowRoles('OWNER'),
  passThroughLedgerPending
);

router.patch(
  '/:id/debt-adjustments/pass-through-services/:printItemId',
  authMiddleware,
  allowRoles('OWNER'),
  passThroughLedgerPending
);

router.post(
  '/:id/debt-adjustments/convert-item-to-pass-through',
  authMiddleware,
  allowRoles('OWNER'),
  passThroughLedgerPending
);

// M4K: reserve the future payout contract, explicitly closed. Do not import
// or mount the staged remitThirdPartyServiceFunds handler until integration.
router.post('/:id/third-party-obligations/:obligationId/remit', authMiddleware, allowRoles('OWNER'), (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({
    code: "COMMERCIAL_THIRD_PARTY_REMITTANCE_PENDING",
    message: "Penyerahan dana titipan belum aktif sampai pemeriksaan lintas fitur selesai.",
  });
});

// M4M: read-only OWNER preview. Payout and partner recovery remain closed.
router.get('/:id/third-party-obligations/:obligationId/refund-preview', authMiddleware, allowRoles('OWNER'), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const validId = (v: unknown) => typeof v === "string" && /^[1-9]\d*$/.test(v) &&
    Number.isSafeInteger(Number(v)) && Number(v) <= 2147483647;
  const amount = req.query.amount;
  if (!validId(req.params.id) || !validId(req.params.obligationId) ||
      typeof amount !== "string" || !/^(0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(amount)) {
    return res.status(400).json({ message: "ID atau nominal preview tidak valid." });
  }
  try {
    const result = await prisma.$transaction(tx => previewThirdPartyRefundGuard(tx, {
      saleId: Number(req.params.id), obligationId: Number(req.params.obligationId), amount,
    }), { isolationLevel: "RepeatableRead" });
    return res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyLifecycleBlocked || error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error("Commercial third-party refund preview failed:", error);
    return res.status(500).json({ message: "Preview refund tidak tersedia." });
  }
});
router.get('/:id/third-party-refund-review', authMiddleware, allowRoles('OWNER'), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const id = req.params.id;
  if (typeof id !== "string" || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) > 2147483647) {
    return res.status(400).json({ message: "ID nota tidak valid." });
  }
  try {
    const result = await prisma.$transaction(tx => previewThirdPartyRefundHistory(tx, Number(id)), { isolationLevel: "RepeatableRead" });
    return res.json(result);
  } catch (error) {
    if (error instanceof ThirdPartyLifecycleBlocked || error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error("Commercial refund history review failed:", error);
    return res.status(500).json({ message: "Pemeriksaan refund tidak tersedia." });
  }
});
router.post('/:id/third-party-obligations/:obligationId/refund', authMiddleware, allowRoles('OWNER'), (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({ code: "COMMERCIAL_THIRD_PARTY_REFUND_PENDING",
    message: "Refund dana titipan belum aktif sampai integrasi selesai." });
});
router.post('/:id/third-party-obligations/:obligationId/recover', authMiddleware, allowRoles('OWNER'), (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({ code: "COMMERCIAL_THIRD_PARTY_RECOVERY_PENDING",
    message: "Pemulihan dana dari penerima memerlukan kebijakan pencatatan terpisah." });
});

router.post('/:id/return', authMiddleware, allowRoles('OWNER'), returnSale);

router.post(
  '/:id/pay',
  authMiddleware,
  allowRoles('OWNER'),
  uploadPaymentProof.single('proof_image'),
  payCustomerDebt
);

router.post(
  '/:id/void',
  authMiddleware,
  allowRoles('OWNER', 'STAFF'),
  voidSale
);

router.post(
  '/:id/refund-overpayment',
  authMiddleware,
  allowRoles('OWNER'),
  refundSaleOverpayment
);

router.post(
  '/:id/cancel-debt',
  authMiddleware,
  allowRoles('OWNER'),
  cancelDebtSale
);

router.patch(
  '/:id/manual-hpp',
  authMiddleware,
  allowRoles('OWNER'),
  updateSaleManualHpp
);

export default router;
