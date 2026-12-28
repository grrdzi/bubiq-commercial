import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {
  getCustomers,
  getCustomerDetail,
  createCustomer,
  updateCustomer,
  deactivateCustomer,
  updateCustomerStatus,
  deleteCustomer,
} from '../controllers/customer.controller';

const router = Router();

router.get('/', authMiddleware, allowRoles('OWNER', 'STAFF'), getCustomers);

router.get('/:id', authMiddleware, allowRoles('OWNER', 'STAFF'), getCustomerDetail);

router.post('/', authMiddleware, allowRoles('OWNER', 'STAFF'), createCustomer);

router.put('/:id', authMiddleware, allowRoles('OWNER'), updateCustomer);

router.delete(
  "/:id",
  authMiddleware,
  allowRoles("OWNER"),
  deleteCustomer
);

router.patch(
  "/:id/status",
  authMiddleware,
  allowRoles("OWNER"),
  updateCustomerStatus
);

router.patch('/:id/deactivate', authMiddleware, allowRoles('OWNER'), deactivateCustomer);

export default router;