import { Router } from 'express';

import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';
import { uploadUserAvatar } from '../middlewares/upload.middleware';

import {
  getUsers,
  getCurrentUser,
  createUser,
  updateUser,
  updateMyProfile,
  updateMyAvatar,
  updateUserAvatar,
  removeMyAvatar,
  updateUserStatus,
  deleteUser,
} from '../controllers/user.controller';

const router = Router();

router.get('/me', authMiddleware, getCurrentUser);
router.put('/me', authMiddleware, updateMyProfile);
router.post('/me/avatar', authMiddleware, uploadUserAvatar.single('avatar'), updateMyAvatar);
router.delete('/me/avatar', authMiddleware, removeMyAvatar);

router.get('/', authMiddleware, allowRoles('OWNER'), getUsers);
router.post('/', authMiddleware, allowRoles('OWNER'), createUser);
router.put('/:id', authMiddleware, allowRoles('OWNER'), updateUser);
router.post('/:id/avatar', authMiddleware, allowRoles('OWNER'), uploadUserAvatar.single('avatar'), updateUserAvatar);
router.patch('/:id/status', authMiddleware, allowRoles('OWNER'), updateUserStatus);
router.delete('/:id', authMiddleware, allowRoles('OWNER'), deleteUser);

export default router;
