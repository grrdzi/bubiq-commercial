import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {

  getSuppliers,

  getSupplierDetail,

  createSupplier,

  updateSupplier,

  deleteSupplier,

  updateSupplierStatus,

} from '../controllers/supplier.controller';

const router = Router();

router.get('/', authMiddleware, allowRoles('OWNER'), getSuppliers);

router.get('/:id', authMiddleware, allowRoles('OWNER'), getSupplierDetail);

router.post('/', authMiddleware, allowRoles('OWNER'), createSupplier);

router.put('/:id', authMiddleware, allowRoles('OWNER'), updateSupplier);

router.delete('/:id', authMiddleware, allowRoles('OWNER'), deleteSupplier);

router.patch("/:id/status", authMiddleware, updateSupplierStatus);

export default router;