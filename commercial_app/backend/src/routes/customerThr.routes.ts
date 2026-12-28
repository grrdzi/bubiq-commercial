import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";
import {
  getCustomerThrLedgerController,
  getCustomerThrSummaryController,
  getThrSummary,
  giveCustomerThrController,
} from "../controllers/customerThr.controller";

const router = Router();

router.get(
  "/summary",
  authMiddleware,
  allowRoles("OWNER"),
  getThrSummary,
);

router.get(
  "/customers/:customerId/summary",
  authMiddleware,
  allowRoles("OWNER"),
  getCustomerThrSummaryController,
);

router.get(
  "/customers/:customerId/ledger",
  authMiddleware,
  allowRoles("OWNER"),
  getCustomerThrLedgerController,
);

router.post(
  "/customers/:customerId/give",
  authMiddleware,
  allowRoles("OWNER"),
  giveCustomerThrController,
);

export default router;
