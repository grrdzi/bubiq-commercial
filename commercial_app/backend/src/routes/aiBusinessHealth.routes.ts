import express from "express";
import { allowRoles } from "../middlewares/role.middleware";
import { authMiddleware } from "../middlewares/auth.middleware";
import { getBusinessHealth } from "../controllers/aiBusinessHealth.controller";

const router = express.Router();

router.get("/", authMiddleware, allowRoles('OWNER'), getBusinessHealth);

export default router;