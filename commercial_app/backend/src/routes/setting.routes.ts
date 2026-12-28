import { Router } from 'express';
import {
  getPublicSettings,
  getSettings,
  removeStoreLogo,
  updateSettings,
  uploadStoreLogo as uploadStoreLogoController,
} from '../controllers/setting.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';
import { uploadStoreLogo } from '../middlewares/upload.middleware';

const router = Router();

router.get('/public', getPublicSettings);

router.get('/', authMiddleware, allowRoles('OWNER'), getSettings);
router.put('/', authMiddleware, allowRoles('OWNER'), updateSettings);
router.post(
  '/logo',
  authMiddleware,
  allowRoles('OWNER'),
  uploadStoreLogo.single('logo'),
  uploadStoreLogoController,
);
router.delete(
  '/logo',
  authMiddleware,
  allowRoles('OWNER'),
  removeStoreLogo,
);

export default router;
