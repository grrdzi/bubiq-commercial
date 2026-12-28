import { Router } from "express";

import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

import {
  createPrinterProfile,
  deletePrinterProfile,
  getDefaultPrinterProfile,
  getPrinterProfiles,
  setDefaultPrinterProfile,
  updatePrinterProfile,
} from "../controllers/printerProfile.controller";

const router = Router();

router.get("/", authMiddleware, allowRoles("OWNER"), getPrinterProfiles);
router.get(
  "/default",
  authMiddleware,
  allowRoles("OWNER", "STAFF"),
  getDefaultPrinterProfile,
);
router.post("/", authMiddleware, allowRoles("OWNER"), createPrinterProfile);
router.put("/:id", authMiddleware, allowRoles("OWNER"), updatePrinterProfile);
router.patch(
  "/:id/default",
  authMiddleware,
  allowRoles("OWNER"),
  setDefaultPrinterProfile,
);
router.delete(
  "/:id",
  authMiddleware,
  allowRoles("OWNER"),
  deletePrinterProfile,
);

export default router;
