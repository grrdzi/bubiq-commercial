import { Router } from 'express';

import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {
  getActivityLogs,
} from '../controllers/activityLog.controller';

const router = Router();

router.get(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  getActivityLogs
);

export default router;