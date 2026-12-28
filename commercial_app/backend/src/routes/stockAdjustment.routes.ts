import { Router } from 'express';

import {
  createStockAdjustment,
  previewStockAdjustment,
} from '../controllers/stockAdjustment.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

const router = Router();

router.get(
  '/preview',
  authMiddleware,
  allowRoles('OWNER'),
  previewStockAdjustment,
);

router.post(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  createStockAdjustment,
);

export default router;
