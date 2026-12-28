import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';
import { getProtectedPaymentProof } from '../controllers/paymentProof.controller';

const router = Router();
router.get('/:filename', authMiddleware, allowRoles('OWNER'), getProtectedPaymentProof);
export default router;
