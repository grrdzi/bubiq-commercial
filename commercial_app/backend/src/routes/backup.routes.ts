import { Router } from 'express';

import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import { downloadDatabaseBackup } from '../controllers/backup.controller';
import { downloadFullBackup } from '../controllers/fullBackup.controller';

const router = Router();

router.get(
  '/download',
  authMiddleware,
  allowRoles('OWNER'),
  downloadDatabaseBackup
);

router.get('/full/download', authMiddleware, allowRoles('OWNER'), downloadFullBackup);

export default router;