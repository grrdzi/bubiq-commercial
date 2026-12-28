import { Router } from "express";

import {
  createFinanceAdjustment,
  createFinanceOutflow,
  getFinanceEntries,
  getFinanceOverview,
  initializeFinanceAccounts,
  reconcileFinanceLedger,
  transferBusinessFund,
} from "../controllers/finance.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/overview",
  authMiddleware,
  allowRoles("OWNER"),
  getFinanceOverview,
);

router.get(
  "/entries",
  authMiddleware,
  allowRoles("OWNER"),
  getFinanceEntries,
);

router.post(
  "/initialize",
  authMiddleware,
  allowRoles("OWNER"),
  initializeFinanceAccounts,
);

router.post(
  "/reconcile",
  authMiddleware,
  allowRoles("OWNER"),
  reconcileFinanceLedger,
);

router.post(
  "/transfer",
  authMiddleware,
  allowRoles("OWNER"),
  transferBusinessFund,
);

router.post(
  "/outflow",
  authMiddleware,
  allowRoles("OWNER"),
  createFinanceOutflow,
);

router.post(
  "/adjustment",
  authMiddleware,
  allowRoles("OWNER"),
  createFinanceAdjustment,
);

export default router;
