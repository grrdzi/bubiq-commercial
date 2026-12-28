import { Router } from "express";

import { getOwnerDailyBrief } from "../controllers/ownerDailyBrief.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  getOwnerDailyBrief,
);

export default router;
