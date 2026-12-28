import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";

// Tahap 7D: Analisis permintaan OTOMATIS, tanpa mengubah produk/stock/FIFO.
// Hanya transaksi penjualan fisik yang valid, berdasarkan pergerakan OUT pada stok.
// Menghitung HARI aktif dan MINGGU aktif; bukan kuantitas meter/roll yang dicampur.
export type AutoRoutineEvidence = {
  saleDays90: number;
  saleWeeks90: number;
  lastSaleAt: Date;
};

type RawEvidence = {
  product_id: number;
  sale_days: bigint;
  sale_weeks: bigint;
  last_sale: Date;
};

const WINDOW_MS = 90 * 86_400_000;
const RECENT_MS = 30 * 86_400_000;
const CACHE_MS = 5 * 60_000;
let cache: Map<number, AutoRoutineEvidence> | null = null;
let expiresAt = 0;
let pending: Promise<Map<number, AutoRoutineEvidence>> | null = null;

/**
 * Default AUTO (belum pernah di-override Owner): dianggap rutin hanya bila
 * ada >=6 hari penjualan berbeda, >=4 minggu penjualan berbeda, dan
 * minimal satu penjualan dalam 30 hari terakhir.
 * Untuk produk baru / histori minim, tidak ada alert otomatis (fail-quiet).
 */
export async function getAutoRoutineEvidence(): Promise<Map<number, AutoRoutineEvidence>> {
  if (cache && Date.now() < expiresAt) return cache;
  if (pending) return pending;
  pending = (async () => {
    const since = new Date(Date.now() - WINDOW_MS);
    const recent = new Date(Date.now() - RECENT_MS);
    const rows = await prisma.$queryRaw<RawEvidence[]>(Prisma.sql`
      SELECT m."product_id", COUNT(DISTINCT m."created_at"::date)::bigint AS sale_days,
             COUNT(DISTINCT date_trunc('week',m."created_at"))::bigint AS sale_weeks,
             MAX(m."created_at") AS last_sale
      FROM "stock_movements" m
      INNER JOIN "products" p ON p."id" = m."product_id"
      WHERE m."created_at" >= ${since}
        AND m."movement_type" = 'OUT'
        AND m."reference_type" = 'SALE'
        AND EXISTS (
          SELECT 1 FROM "sales" s
          WHERE s."id" = m."reference_id" AND s."cancelled_at" IS NULL
            AND COALESCE(s."payment_status", '') NOT IN ('VOID','CANCELLED','RETURNED')
        )
        AND p."is_active" = TRUE AND p."track_stock" = TRUE AND p."item_type" = 'STOCK'
      GROUP BY m."product_id"
      HAVING COUNT(DISTINCT m."created_at"::date) >= 6
         AND COUNT(DISTINCT date_trunc('week',m."created_at")) >= 4
         AND MAX(m."created_at") >= ${recent}
    `);
    const result = new Map<number, AutoRoutineEvidence>();
    for (const row of rows) result.set(row.product_id, {
      saleDays90: Number(row.sale_days), saleWeeks90: Number(row.sale_weeks), lastSaleAt: row.last_sale,
    });
    cache = result;
    expiresAt = Date.now() + CACHE_MS;
    return result;
  })();
  try { return await pending; } finally { pending = null; }
}
