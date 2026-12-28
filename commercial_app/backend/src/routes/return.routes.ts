import { Router } from "express";

import {
  createReturn,
  getReturns,
} from "../controllers/return.controller";
import { authMiddleware } from "../middlewares/auth.middleware";
import { allowRoles } from "../middlewares/role.middleware";

const router = Router();

/**
 * Riwayat retur mengandung data transaksi, customer, produk, dan nilai refund.
 * Karena itu endpoint ini hanya boleh dibaca oleh OWNER.
 */
router.get(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  getReturns,
);

/**
 * Endpoint POST /api/returns adalah endpoint lama yang tidak menjalankan
 * keseluruhan alur retur Bubiq (stok FIFO, refund, finance, dan activity log).
 * Endpoint tetap dipasang agar pemanggil lama menerima pesan migrasi yang
 * jelas, tetapi tidak lagi boleh mengubah data.
 *
 * Gunakan endpoint resmi:
 * POST /api/sales/:id/return
 */
router.post(
  "/",
  authMiddleware,
  allowRoles("OWNER"),
  createReturn,
);

export default router;
