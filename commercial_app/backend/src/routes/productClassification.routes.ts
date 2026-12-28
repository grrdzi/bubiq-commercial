import { Router } from "express";
import {
  bulkAssignProductClassification,
  createProductClassification,
  getClassificationProductOptions,
  getClassificationProducts,
  getProductClassifications,
  previewProductClassificationUpdate,
  updateProductClassification,
} from "../controllers/productClassification.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER", "STAFF"),
  getProductClassifications,
);

router.get(
  "/product-options",
  authMiddleware,
  allowRoles("OWNER"),
  getClassificationProductOptions,
);

router.get(
  "/:id/products",
  authMiddleware,
  allowRoles("OWNER"),
  getClassificationProducts,
);

router.post(
  "/:id/preview-update",
  authMiddleware,
  allowRoles("OWNER"),
  previewProductClassificationUpdate,
);

router.post(
  "/bulk-assign",
  authMiddleware,
  allowRoles("OWNER"),
  bulkAssignProductClassification,
);

router.post(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  createProductClassification,
);

router.put(
  "/:id",
  authMiddleware,
  allowRoles("OWNER"),
  updateProductClassification,
);

export default router;
