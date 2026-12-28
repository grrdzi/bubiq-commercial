import { Router } from "express";
import {
  getCategories,
  createCategory,
  deleteCategory,
} from "../controllers/category.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

router.get(
  "/",
  authMiddleware,
  getCategories
);

router.post(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  createCategory
);


router.delete(
  "/:id",
  authMiddleware,
  allowRoles("OWNER"),
  deleteCategory,
);

export default router;