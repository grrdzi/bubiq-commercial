import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {
  getDashboardSummary,
  getDashboardTransactions,
  getDashboardCharts,
} from '../controllers/dashboard.controller';


const router = Router();

router.get('/summary', authMiddleware, allowRoles('OWNER'), getDashboardSummary);
router.get(
  '/charts',
  authMiddleware,
  allowRoles('OWNER'),
  getDashboardCharts
);

router.get(
  '/transactions',
  authMiddleware,
  allowRoles('OWNER'),
  getDashboardTransactions
);

export default router;