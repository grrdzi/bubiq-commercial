import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { getAutoRoutineEvidence } from "../services/stockPolicyAuto.service";

type AuthRequest = Request & { user?: { id?: number; role?: string } };
type Policy = "AUTO" | "ROUTINE" | "ON_DEMAND" | "DISCONTINUED";
const VALID_POLICIES = new Set<Policy>(["AUTO", "ROUTINE", "ON_DEMAND", "DISCONTINUED"]);
const SALE_REFS = ["SALE", "RETURN", "VOID_SALE", "EXCHANGE", "EXCHANGE_RETURN", "DEBT_ADJUSTMENT"];
type ProductRow = {
  id: number; sku: string; name: string; category: string; category_id: number | null;
  stock: Prisma.Decimal | null; min_stock: Prisma.Decimal | null;
  base_unit: string; created_at: Date | null;
  policy: string; effective_policy: string; alert_enabled: boolean; min_alert_stock: Prisma.Decimal | null;
  effective_min: Prisma.Decimal; is_critical: boolean;
};

export async function listStockPolicies(req: AuthRequest, res: Response) {
  try {
    const page = Math.min(10000, Math.max(1, Number(req.query.page) || 1));
    const pageSize = 25;
    const search = String(req.query.search || "").trim().slice(0, 100);
    const policy = String(req.query.policy || "ALL").toUpperCase();
    const alertOnly = String(req.query.alert_only || "false") === "true";
    const category = req.query.category_id ? Number(req.query.category_id) : null;
    if ((policy !== "ALL" && !VALID_POLICIES.has(policy as Policy)) ||
        (category !== null && (!Number.isSafeInteger(category) || category <= 0))) {
      res.status(400).json({ message: "Filter kebijakan/kategori tidak valid." }); return;
    }
    const autoEvidence = await getAutoRoutineEvidence();
    const automaticIds = [...autoEvidence.keys()];
    const autoMatch = automaticIds.length ? Prisma.sql`p."id" IN (${Prisma.join(automaticIds)})` : Prisma.sql`FALSE`;
    const monitored = Prisma.sql`((sp."policy" = 'ROUTINE' AND sp."alert_enabled" = TRUE)
      OR (sp."product_id" IS NULL AND ${autoMatch}))`;
    const clause = Prisma.sql`
      FROM "products" p
      LEFT JOIN "categories" c ON c."id" = p."category_id"
      LEFT JOIN "product_stock_policies" sp ON sp."product_id" = p."id"
      WHERE p."is_active" = TRUE AND p."track_stock" = TRUE AND p."item_type" = 'STOCK'
        AND (${search} = '' OR p."name" ILIKE ${`%${search}%`} OR p."sku" ILIKE ${`%${search}%`})
        AND (${category}::int IS NULL OR p."category_id" = ${category}::int)
        AND (${policy} = 'ALL' OR (${policy} = 'AUTO' AND sp."product_id" IS NULL)
             OR (${policy} <> 'AUTO' AND sp."policy" = ${policy}))
        AND (${alertOnly} = FALSE OR (
          ${monitored}
          AND COALESCE(p."stock", 0) <= GREATEST(COALESCE(sp."min_alert_stock",p."min_stock",0),0)
        ))`;
    const [countRows, rows] = await Promise.all([
      prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`SELECT COUNT(*)::integer AS total ${clause}`),
      prisma.$queryRaw<ProductRow[]>(Prisma.sql`
        SELECT p."id", p."sku", p."name", COALESCE(c."name", 'Tanpa kategori') AS category,
               p."category_id", p."stock", p."min_stock", p."base_unit", p."created_at",
               COALESCE(sp."policy", 'AUTO') AS policy,
               CASE WHEN sp."product_id" IS NULL
                 THEN CASE WHEN ${autoMatch} THEN 'ROUTINE' ELSE 'ON_DEMAND' END
                 ELSE sp."policy" END AS effective_policy,
               CASE WHEN sp."product_id" IS NULL THEN ${autoMatch}
                 ELSE sp."alert_enabled" END AS alert_enabled,
               sp."min_alert_stock", GREATEST(COALESCE(sp."min_alert_stock", p."min_stock", 0),0) AS effective_min,
               (${monitored}
                AND COALESCE(p."stock", 0) <= GREATEST(COALESCE(sp."min_alert_stock",p."min_stock",0),0)) AS is_critical
        ${clause} ORDER BY p."name" ASC, p."id" ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`),
    ]);
    // Saran pada halaman aktif saja agar tidak memuat semua histori sekaligus.
    const ids = rows.map((row) => row.id);
    const since90 = new Date(Date.now() - 90 * 86400000);
    const sales = ids.length ? await prisma.stock_movements.groupBy({
      by: ["product_id", "movement_type"],
      where: { product_id: { in: ids }, created_at: { gte: since90 },
        reference_type: { in: SALE_REFS }, movement_type: { in: ["IN", "OUT"] } },
      _count: { _all: true }, _sum: { qty: true },
    }) : [];
    const eventCount = new Map<number, number>();
    const netQty = new Map<number, number>();
    for (const group of sales) {
      const factor = group.movement_type === "OUT" ? 1 : -1;
      netQty.set(group.product_id, (netQty.get(group.product_id) || 0) + factor * Math.abs(Number(group._sum.qty || 0)));
      if (factor === 1) eventCount.set(group.product_id, (eventCount.get(group.product_id) || 0) + group._count._all);
    }
    res.json({
      page, page_size: pageSize, total: countRows[0]?.total || 0,
      rows: rows.map((row) => {
        const events = eventCount.get(row.id) || 0;
        const net = Math.max(0, netQty.get(row.id) || 0);
        const oldEnough = !!row.created_at && row.created_at <= since90;
        const suggestion = row.policy === "ON_DEMAND" && events >= 8 && net > 0
          ? "PERTIMBANGKAN_RUTIN" : row.policy === "ROUTINE" && events === 0 && oldEnough
          ? "TINJAU_RUTIN" : null;
        const evidence = autoEvidence.get(row.id);
        return { ...row, outgoing_events_90_days: events, net_sold_90_days: Math.round(net * 100) / 100,
          automatic_sale_days_90: evidence?.saleDays90 ?? 0,
          automatic_sale_weeks_90: evidence?.saleWeeks90 ?? 0,
          suggestion };
      }),
    });
  } catch (error) {
    console.error("listStockPolicies:", error);
    res.status(500).json({ message: "Gagal memuat kebijakan stok. Pastikan migrasi Tahap 7C sudah dijalankan." });
  }
}

export async function bulkUpdateStockPolicies(req: AuthRequest, res: Response) {
  try {
    const input: unknown = req.body?.ids;
    if (!Array.isArray(input) || input.length === 0 || input.length > 200 ||
        input.some((x) => !Number.isSafeInteger(x) || Number(x) <= 0)) {
      res.status(400).json({ message: "Pilih 1–200 ID produk valid." }); return;
    }
    const ids = [...new Set(input as number[])];
    const policy = String(req.body.policy || "") as Policy;
    if (!VALID_POLICIES.has(policy)) {
      res.status(400).json({ message: "Kebijakan stok tidak valid." }); return;
    }
    const enabled = policy === "ROUTINE" ? req.body.alert_enabled !== false : false;
    const rawMin = req.body.min_alert_stock;
    const threshold = rawMin === null || rawMin === undefined || rawMin === "" ? null : Number(rawMin);
    if (threshold !== null && (!/^\d{1,10}(\.\d{1,2})?$/.test(String(rawMin)) || !Number.isFinite(threshold) || threshold > 9999999999.99)) {
      res.status(400).json({ message: "Batas minimal harus angka nonnegatif maksimal dua desimal (satuan dasar)." }); return;
    }
    const userId = req.user?.id || null;
    // Jangan mengubah stok/FIFO/min_stock produk, hanya aturan pemantauan.
    const changed = await prisma.$transaction(async (tx) => {
      const valid = await tx.products.count({ where: {
        id: { in: ids }, is_active: true, track_stock: true, item_type: "STOCK",
      } });
      if (valid !== ids.length) return null;
      // AUTO = hapus override; analisis penjualan akan kembali mengambil keputusan.
      if (policy === "AUTO") {
        const deleted = await tx.$executeRaw(Prisma.sql`
          DELETE FROM "product_stock_policies" WHERE "product_id" IN (${Prisma.join(ids)})`);
        await tx.activity_logs.create({ data: {
          user_id: userId, action: "UPDATE_STOCK_POLICY", reference_type: "STOCK_POLICY",
          reference_id: ids.length === 1 ? ids[0] : null,
          description: `Owner mengembalikan ${ids.length} produk ke pemantauan stok otomatis (override dihapus: ${deleted}).`,
        }});
        return ids.length;
      }
      const result = await tx.$queryRaw<Array<{ product_id: number }>>(Prisma.sql`
        INSERT INTO "product_stock_policies" ("product_id","policy","alert_enabled","min_alert_stock","updated_at","updated_by")
        SELECT p."id", ${policy}, ${enabled}, ${threshold}::numeric, NOW(), ${userId}::int
        FROM "products" p WHERE p."id" IN (${Prisma.join(ids)})
        ON CONFLICT ("product_id") DO UPDATE SET
          "policy" = EXCLUDED."policy", "alert_enabled" = EXCLUDED."alert_enabled",
          "min_alert_stock" = EXCLUDED."min_alert_stock", "updated_at" = NOW(), "updated_by" = EXCLUDED."updated_by"
        RETURNING "product_id"`);
      await tx.activity_logs.create({ data: {
        user_id: userId,
        action: "UPDATE_STOCK_POLICY",
        reference_type: "STOCK_POLICY",
        reference_id: ids.length === 1 ? ids[0] : null,
        description: `Owner mengubah kebijakan stok ${result.length} produk ke ${policy}; notifikasi ${enabled ? "aktif" : "nonaktif"}.`,
      }});
      return result.length;
    });
    if (changed === null) { res.status(409).json({ message: "Daftar produk berubah atau memuat produk non-stok. Muat ulang halaman." }); return; }
    res.json({ updated: changed });
  } catch (error) {
    console.error("bulkUpdateStockPolicies:", error);
    res.status(500).json({ message: "Gagal menyimpan kebijakan stok." });
  }
}
