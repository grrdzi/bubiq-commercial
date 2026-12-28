import express from "express";
import { getAiRecommendations } from "../controllers/aiRecommendation.controller";
import { allowRoles } from "../middlewares/role.middleware";
import { authMiddleware } from "../middlewares/auth.middleware";

const router = express.Router();

router.get("/", authMiddleware, allowRoles('OWNER'), getAiRecommendations);

export default router;