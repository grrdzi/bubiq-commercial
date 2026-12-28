import { Router } from "express";
import { getBusinessRules } from "../controllers/businessRules.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER", "STAFF"),
  getBusinessRules,
);

export default router;
