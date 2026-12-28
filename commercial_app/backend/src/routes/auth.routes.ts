import { Router } from "express";

import {
  getSetupStatus,
  login,
  setupOwner,
} from "../controllers/auth.controller";

const router = Router();

router.get("/setup-status", getSetupStatus);
router.post("/setup-owner", setupOwner);
router.post("/login", login);

export default router;
