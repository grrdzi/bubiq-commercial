import { Router } from "express";

import { getNotifications } from "../controllers/notification.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER", "STAFF"),
  getNotifications,
);

export default router;
