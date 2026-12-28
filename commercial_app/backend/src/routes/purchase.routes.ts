import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';
import { uploadPaymentProof } from '../middlewares/upload.middleware';
import { checkSupplierInvoice, getSupplierInvoicePreview } from "../controllers/supplierInvoice.controller";

import {
  createPurchase,
  getPurchases,
  getPurchaseDetail,
  payPurchase,
  getPurchaseDebtSummary,
  getSupplierPaymentPriority,
  getSupplierDebtDetail,
  voidPurchase,
  updatePurchase,
} from '../controllers/purchase.controller';

import { getPagedPurchases } from '../controllers/purchaseListPaged.controller';

const router = Router();

router.get('/debt/summary', authMiddleware, allowRoles('OWNER'), getPurchaseDebtSummary);
router.get(
  "/debt/priority",
  authMiddleware,
  allowRoles("OWNER"),
  getSupplierPaymentPriority,
);

// Harus diletakkan sebelum /:id agar tidak dianggap sebagai ID pembelian.
router.get('/invoice-preview', authMiddleware, allowRoles('OWNER'), getSupplierInvoicePreview);
router.get('/invoice-check', authMiddleware, allowRoles('OWNER'), checkSupplierInvoice);

// Endpoint list ringan, harus sebelum /:id agar tidak ditangkap sebagai ID.
router.get('/paged', authMiddleware, allowRoles('OWNER'), getPagedPurchases);

router.get('/', authMiddleware, allowRoles('OWNER'), getPurchases);

router.get('/:id', authMiddleware, allowRoles('OWNER'), getPurchaseDetail);

router.post('/', authMiddleware, allowRoles('OWNER'), createPurchase);

router.put(
  "/:id",
  authMiddleware,
  allowRoles("OWNER"),
  updatePurchase
);

router.get(
  '/supplier-debt-detail/:supplierId',
  authMiddleware,
  allowRoles('OWNER'),
  getSupplierDebtDetail
);

router.post(
  '/:id/pay',
  authMiddleware,
  allowRoles('OWNER'),
  uploadPaymentProof.single('proof_image'),
  payPurchase
);

router.patch(
  '/:id/void',
  authMiddleware,
  allowRoles('OWNER'),
  voidPurchase
);

export default router;