import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";
import {
  createExchange,
  createLegacyExchange,
  listLegacyExchanges,
  listLegacyQuarantineItems,
  resolveLegacyQuarantineItem,
  writeOffExchangeDebt,
} from "../controllers/exchange.controller";

const router = Router();

router.get(
  "/legacy",
  authMiddleware,
  allowRoles("OWNER"),
  listLegacyExchanges,
);

router.post(
  "/legacy",
  authMiddleware,
  allowRoles("OWNER"),
  createLegacyExchange,
);

router.get(
  "/legacy/quarantine",
  authMiddleware,
  allowRoles("OWNER"),
  listLegacyQuarantineItems,
);

router.post(
  "/legacy/quarantine/:itemId/resolve",
  authMiddleware,
  allowRoles("OWNER"),
  resolveLegacyQuarantineItem,
);


router.post(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  createExchange,
);

router.post(
  "/:id/write-off",
  authMiddleware,
  allowRoles("OWNER"),
  writeOffExchangeDebt,
);

export default router;