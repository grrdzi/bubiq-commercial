import express from "express";
import {
  getBusinessOverviewReport,
  getSalesReport,
  getExpenseReport,
} from "../controllers/report.controller";
import { allowRoles } from '../middlewares/role.middleware';
import { authMiddleware } from "../middlewares/auth.middleware";
import { getPeriodicProductSales } from "../controllers/periodicProductSales.controller";

const router = express.Router();

router.get(
  "/business-overview",
  authMiddleware,
  allowRoles("OWNER"),
  getBusinessOverviewReport
);

router.get("/periodic-product-sales", authMiddleware, allowRoles("OWNER"), getPeriodicProductSales);

router.get(
  "/sales",
  authMiddleware,
  allowRoles("OWNER"),
  getSalesReport
);

router.get(
  "/expenses",
  authMiddleware,
  allowRoles("OWNER"),
  getExpenseReport
);

export default router;
