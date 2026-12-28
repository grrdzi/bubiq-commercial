import { Router } from "express";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";
import {
  createBulkSupplierReturnFromQuarantine,
  createManualQuarantineItem,
  createSupplierReturnFromQuarantine,
  getQuarantineItem,
  importLegacyExchangeCandidate,
  inspectQuarantineItem,
  listLegacyExchangeCandidates,
  listQuarantineItems,
  releaseQuarantineToStock,
  writeOffQuarantineItem,
} from "../controllers/quarantine.controller";

const router = Router();

router.use(authMiddleware, allowRoles("OWNER"));
router.get("/", listQuarantineItems);
router.get("/legacy-exchange-candidates", listLegacyExchangeCandidates);
router.post("/manual", createManualQuarantineItem);
router.post("/import-legacy-exchange", importLegacyExchangeCandidate);
router.post("/bulk-supplier-return", createBulkSupplierReturnFromQuarantine);
router.get("/:id", getQuarantineItem);
router.post("/:id/inspect", inspectQuarantineItem);
router.post("/:id/release-to-stock", releaseQuarantineToStock);
router.post("/:id/write-off", writeOffQuarantineItem);
router.post("/:id/supplier-return", createSupplierReturnFromQuarantine);

export default router;
