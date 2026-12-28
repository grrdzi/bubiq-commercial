import { Router } from 'express';

import {
  cancelMarkupCommission,
  getMarkupCommissionDetail,
  getMarkupCommissions,
  getMarkupCommissionSummary,
  payMarkupCommission,
} from '../controllers/markupCommission.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

const router = Router();

router.get(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  getMarkupCommissions,
);

router.get(
  '/summary',
  authMiddleware,
  allowRoles('OWNER'),
  getMarkupCommissionSummary,
);

router.get(
  '/:id',
  authMiddleware,
  allowRoles('OWNER'),
  getMarkupCommissionDetail,
);

router.post(
  '/:id/pay',
  authMiddleware,
  allowRoles('OWNER'),
  payMarkupCommission,
);

router.post(
  '/:id/cancel',
  authMiddleware,
  allowRoles('OWNER'),
  cancelMarkupCommission,
);

export default router;
