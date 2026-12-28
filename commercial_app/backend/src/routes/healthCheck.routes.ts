import { Router } from "express";

import { getHealthCheck } from "../controllers/healthCheck.controller";
import {
  executeHealthRepairController,
  previewHealthRepair,
} from "../controllers/healthCheckRepair.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  },
  getHealthCheck,
);

router.post(
  "/repair/preview",
  authMiddleware,
  allowRoles("OWNER"),
  previewHealthRepair,
);

router.post(
  "/repair/execute",
  authMiddleware,
  allowRoles("OWNER"),
  executeHealthRepairController,
);

export default router;
