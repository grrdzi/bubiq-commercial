import { Router } from 'express';
import { listCashDifferenceReviews, getCashDifferenceReview, decideCashDifferenceReview } from '../controllers/cashReview.controller';

import {
  addCashEntry,
  approveCashDifferenceAsLoss,
  approveCashDifferenceAsProfit,
  closeCashSession,
  getCashSessions,
  getOpeningCashRecommendation,
  getTodayCashSession,
  ignoreCashDifference,
  moneyExchange,
  openCashSession,
  recalculateCashSession,
  reopenCashSession,
  sendCashSessionWhatsAppSummary,
} from '../controllers/cash.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

const router = Router();

// Tahap 7G: pemeriksaan selisih kas historis, owner-only.
router.get('/review', authMiddleware, allowRoles('OWNER'), listCashDifferenceReviews);
router.get('/review/:id', authMiddleware, allowRoles('OWNER'), getCashDifferenceReview);
router.post('/review/:id/decision', authMiddleware, allowRoles('OWNER'), decideCashDifferenceReview);

router.get(
  '/today',
  authMiddleware,
  allowRoles('OWNER'),
  getTodayCashSession,
);

router.get(
  '/opening-recommendation',
  authMiddleware,
  allowRoles('OWNER'),
  getOpeningCashRecommendation,
);

router.get(
  '/',
  authMiddleware,
  allowRoles('OWNER'),
  getCashSessions,
);

router.post(
  '/open',
  authMiddleware,
  allowRoles('OWNER'),
  openCashSession,
);

router.post(
  '/entries',
  authMiddleware,
  allowRoles('OWNER'),
  addCashEntry,
);

router.post(
  '/money-exchange',
  authMiddleware,
  allowRoles('OWNER'),
  moneyExchange,
);

router.post(
  '/:id/recalculate',
  authMiddleware,
  allowRoles('OWNER'),
  recalculateCashSession,
);

router.post(
  '/:id/reopen',
  authMiddleware,
  allowRoles('OWNER'),
  reopenCashSession,
);

router.post(
  '/:id/approve-loss',
  authMiddleware,
  allowRoles('OWNER'),
  approveCashDifferenceAsLoss,
);

router.post(
  '/:id/approve-profit',
  authMiddleware,
  allowRoles('OWNER'),
  approveCashDifferenceAsProfit,
);

router.post(
  '/:id/ignore-difference',
  authMiddleware,
  allowRoles('OWNER'),
  ignoreCashDifference,
);

router.post(
  '/:id/whatsapp-summary',
  authMiddleware,
  allowRoles('OWNER'),
  sendCashSessionWhatsAppSummary,
);

router.post(
  '/:id/close',
  authMiddleware,
  allowRoles('OWNER'),
  closeCashSession,
);

export default router;
