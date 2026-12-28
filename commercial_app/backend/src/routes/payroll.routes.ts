import { Router } from "express";

import {
  createAdvanceTransaction,
  createEmployee,
  createMealPayout,
  bulkLinkLegacyMealPayouts,
  finalizePayrollPeriod,
  generatePayroll,
  getLegacyLinkCandidates,
  getPayrollDashboard,
  getPayrollPeriod,
  payPayrollRow,
  updateEmployee,
  updatePayrollRow,
  upsertAttendance,
  saveDailyAttendanceBatch,
} from "../controllers/payroll.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.use(authMiddleware, allowRoles("OWNER"));

router.get("/dashboard", getPayrollDashboard);
router.get("/period", getPayrollPeriod);
router.get("/link-candidates", getLegacyLinkCandidates);
router.post("/employees", createEmployee);
router.put("/employees/:id", updateEmployee);
router.post("/attendance", upsertAttendance);
router.post("/attendance/day", saveDailyAttendanceBatch);
router.post("/meal-payouts", createMealPayout);
router.post("/meal-payouts/bulk-legacy", bulkLinkLegacyMealPayouts);
router.post("/advances", createAdvanceTransaction);
router.post("/generate", generatePayroll);
router.patch("/rows/:id", updatePayrollRow);
router.post("/periods/:id/finalize", finalizePayrollPeriod);
router.post("/rows/:id/pay", payPayrollRow);

export default router;
