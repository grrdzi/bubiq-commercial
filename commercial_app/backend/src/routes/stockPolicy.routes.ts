import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";
import { listStockPolicies, bulkUpdateStockPolicies } from "../controllers/stockPolicy.controller";
const router = Router();
router.get("/", authMiddleware, allowRoles("OWNER"), listStockPolicies);
router.put("/bulk", authMiddleware, allowRoles("OWNER"), bulkUpdateStockPolicies);
export default router;
