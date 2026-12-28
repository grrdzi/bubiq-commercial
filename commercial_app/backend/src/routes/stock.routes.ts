import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { getPagedStockMovements } from '../controllers/stockMovementPaged.controller';
import { allowRoles } from '../middlewares/role.middleware';

import {
  getStockMovements,
  adjustStock,
} from '../controllers/stock.controller';

const router = Router();

router.get('/movements/paged', authMiddleware, allowRoles('OWNER'), getPagedStockMovements);

router.get('/movements', authMiddleware, allowRoles('OWNER'), getStockMovements);

router.post('/adjust', authMiddleware, allowRoles('OWNER'), adjustStock);

export default router;