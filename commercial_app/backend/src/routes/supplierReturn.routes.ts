import express from 'express';

import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {
  createSupplierReturn,
  getAvailableSupplierReturnBatches,
  getSupplierReturns,
  getSupplierReturnDetail,
  resolveSupplierReturnReplacement,
  resolveSupplierReturnCredit,
  cancelSupplierReturn,
} from '../controllers/supplierReturn.controller';

const router = express.Router();

router.get(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  getSupplierReturns
);

router.get(
  '/available-batches/:supplierId',
  authMiddleware,
  allowRoles('OWNER'),
  getAvailableSupplierReturnBatches
);

router.get(
  '/:id',
  authMiddleware,
  allowRoles('OWNER'),
  getSupplierReturnDetail
);

router.post(
  '/:id/resolve-replacement',
  authMiddleware,
  allowRoles('OWNER'),
  resolveSupplierReturnReplacement
);

router.post(
  '/:id/resolve-credit',
  authMiddleware,
  allowRoles('OWNER'),
  resolveSupplierReturnCredit
);

router.post(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  createSupplierReturn
);

router.patch(
  "/:id/cancel",
  authMiddleware,
  allowRoles("OWNER"),
  cancelSupplierReturn
);

export default router;