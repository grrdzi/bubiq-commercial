import type { Request, Response } from "express";
import prisma from "../config/prisma";

// The recommendations are deterministic, explainable inventory heuristics, NOT a
// generative prediction. Quantities are in products.base_unit, not POS sale units.
const DAY_MS = 86400000;
const LEAD_DAYS = 7;
const SAFETY_DAYS = 14;
const TARGET_DAYS = LEAD_DAYS + SAFETY_DAYS;
const MAX_RESULT = 30;
const SALE_MOVEMENTS = ["SALE", "RETURN", "VOID_SALE", "EXCHANGE", "EXCHANGE_RETURN", "DEBT_ADJUSTMENT"];

const asQty = (input: unknown) => {
  const value = Number(input || 0);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
};
const roundQty = (value: number) => Math.round(value * 100) / 100;

// Only confirmed indivisible base units are rounded upward. For unknown units,
// preserve the original 2-decimal recommendation rather than invent a rule.
const INDIVISIBLE_UNITS = new Set([
  "UNIT", "SET", "PCS", "PC", "BUAH", "BATANG", "ROLL", "PAK", "PACK",
  "BOX", "DUS", "LEMBAR", "BOTOL", "KARUNG", "IKAT", "BUNGKUS",
  "GALON", "TABUNG", "MESIN", "PASANG",
]);
const purchaseQty = (value: number, unit: string) => {
  if (value <= 0 || !Number.isFinite(value)) return 0;
  return INDIVISIBLE_UNITS.has((unit || "").trim().toUpperCase())
    ? Math.ceil(value - 0.000000001)
    : Math.ceil(value * 100 - 0.000000001) / 100;
};

type Segment = "X" | "Y" | "Z" | "?";
type ActionName = "REVIEW_RESTOCK" | "VERIFY_DEMAND" | "REVIEW_IDLE_STOCK";
const monthNet = (outgoing: number, incoming: number) => Math.max(0, outgoing - incoming);
function variationClass(months: number[], count: number): Segment {
  // Three 30-day buckets provide an indicator, not a robust statistical forecast.
  if (count < 3) return "?";
  const mean = months.reduce((sum, x) => sum + x, 0) / months.length;
  if (mean <= 0) return "?";
  const variance = months.reduce((sum, x) => sum + (x - mean) ** 2, 0) / months.length;
  const cv = Math.sqrt(variance) / mean;
  return cv <= 0.5 ? "X" : cv <= 1 ? "Y" : "Z";
}


type Usage = { outgoing: number; incoming: number; outEvents: number; lastSold: Date | null };
function reduceUsage(groups: Array<{
  product_id: number;
  movement_type: string;
  _sum: { qty: unknown };
  _count: { _all: number };
  _max: { created_at: Date | null };
}>): Map<number, Usage> {
  const map = new Map<number, Usage>();
  for (const group of groups) {
    const usage = map.get(group.product_id) || { outgoing: 0, incoming: 0, outEvents: 0, lastSold: null };
    const amount = Math.abs(Number(group._sum.qty || 0));
    if (group.movement_type === "OUT") {
      usage.outgoing += amount;
      usage.outEvents += group._count._all;
      if (group._max.created_at && (!usage.lastSold || group._max.created_at > usage.lastSold)) {
        usage.lastSold = group._max.created_at;
      }
    } else {
      usage.incoming += amount;
    }
    map.set(group.product_id, usage);
  }
  return map;
}

export const getAiRecommendations = async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const since90Days = new Date(now.getTime() - 90 * DAY_MS);
    const since30Days = new Date(now.getTime() - 30 * DAY_MS);
    const since60Days = new Date(now.getTime() - 60 * DAY_MS);
    // Select eligible products first. Filtering groupBy by product IDs avoids
    // Prisma generating a relation join where `created_at` is ambiguous (PG 42702).
    const products = await prisma.products.findMany({
      where: { is_active: true, track_stock: true, item_type: "STOCK" },
      select: {
        id: true, sku: true, name: true, base_unit: true, stock_display_unit: true,
        stock: true, min_stock: true, cost_price: true, created_at: true,
        categories: { select: { name: true } },
        product_units: { select: { unit_name: true, conversion_qty: true, selling_price: true, is_sellable: true } },
      },
    });

    const movementFilter = {
      product_id: { in: products.map((product) => product.id) },
      reference_type: { in: SALE_MOVEMENTS },
      movement_type: { in: ["IN", "OUT"] },
    };

    // Both windows are read in parallel. No relation filter / join in groupBy.
    const [groups90, groups60, groups30] = await Promise.all([
      prisma.stock_movements.groupBy({
        by: ["product_id", "movement_type"],
        where: { ...movementFilter, created_at: { gte: since90Days, lte: now } },
        _sum: { qty: true }, _count: { _all: true }, _max: { created_at: true },
      }),
      prisma.stock_movements.groupBy({
        by: ["product_id", "movement_type"],
        where: { ...movementFilter, created_at: { gte: since60Days, lte: now } },
        _sum: { qty: true }, _count: { _all: true }, _max: { created_at: true },
      }),
      prisma.stock_movements.groupBy({
        by: ["product_id", "movement_type"],
        where: { ...movementFilter, created_at: { gte: since30Days, lte: now } },
        _sum: { qty: true }, _count: { _all: true }, _max: { created_at: true },
      }),
    ]);
    const movement90 = reduceUsage(groups90);
    const movement60 = reduceUsage(groups60);
    const movement30 = reduceUsage(groups30);

    const analyzed = products.map((product) => {
      const ninety = movement90.get(product.id) || { outgoing: 0, incoming: 0, outEvents: 0, lastSold: null };
      const thirty = movement30.get(product.id) || { outgoing: 0, incoming: 0, outEvents: 0, lastSold: null };
      const sixty = movement60.get(product.id) || { outgoing: 0, incoming: 0, outEvents: 0, lastSold: null };
      const month30_60 = monthNet(sixty.outgoing - thirty.outgoing, sixty.incoming - thirty.incoming);
      const month60_90 = monthNet(ninety.outgoing - sixty.outgoing, ninety.incoming - sixty.incoming);
      const net90 = Math.max(0, ninety.outgoing - ninety.incoming);
      const net30 = Math.max(0, thirty.outgoing - thirty.incoming);
      const dailyDemand = Math.max(net30 / 30, net90 / 90);
      const stock = asQty(product.stock);
      const minStock = asQty(product.min_stock);
      const targetStock = Math.max(minStock, Math.ceil(dailyDemand * TARGET_DAYS * 100) / 100);
      const restockBase = purchaseQty(Math.max(0, targetStock - stock), product.base_unit);
      const coverage = dailyDemand > 0 ? roundQty(stock / dailyDemand) : null;
      const lastSold = ninety.lastSold;
      const daysSinceSold = lastSold ? Math.max(0, Math.floor((now.getTime() - lastSold.getTime()) / DAY_MS)) : null;
      const cost = asQty(product.cost_price);
      const basePriceUnit = product.product_units.find((unit) =>
        unit.is_sellable && unit.unit_name.toUpperCase() === product.base_unit.toUpperCase() &&
        Math.abs(Number(unit.conversion_qty) - 1) < 0.000001 && Number(unit.selling_price) > 0
      );
      // Only compare price and cost on the same base unit. No margin for ROLL vs METER.
      const price = basePriceUnit ? Number(basePriceUnit.selling_price) : null;
      const margin = price && price > 0 ? (price - cost) / price * 100 : null;
      const displayUnit = product.product_units.find((unit) =>
        unit.is_sellable && Number(unit.conversion_qty) > 1 &&
        unit.unit_name.toUpperCase() === (product.stock_display_unit || "").toUpperCase()
      );
      const conversion = displayUnit ? Number(displayUnit.conversion_qty) : 0;
      const suggestedPacks = conversion > 0 && restockBase > 0 ? Math.ceil(restockBase / conversion) : null;
      const item = {
        product_id: product.id, sku: product.sku, name: product.name,
        category: product.categories?.name || "Tanpa kategori", base_unit: product.base_unit,
        stock, min_stock: minStock, cost_price: cost,
        selling_price: price, margin_percent: margin,
        sold_qty_30_days: roundQty(net30), sold_qty_90_days: roundQty(net90),
        outgoing_events_90_days: ninety.outEvents, days_since_last_sold: daysSinceSold,
        stock_coverage_days: coverage, daily_demand_base: roundQty(dailyDemand),
        suggested_restock_qty: restockBase,
        suggested_pack_qty: suggestedPacks,
        suggested_pack_unit: suggestedPacks !== null ? displayUnit?.unit_name || null : null,
        pack_conversion: suggestedPacks !== null ? conversion : null,
        created_at: product.created_at,
        // 90-day cost consumption is a prioritization proxy, NOT FIFO valuation.
        consumption_cost_90: roundQty(net90 * cost),
        inventory_cost_proxy: roundQty(stock * cost),
        xyz: variationClass([net30, month30_60, month60_90], ninety.outEvents),
        abc: "?" as "A" | "B" | "C" | "?",
      };
      return item;
    });

    // ABC classification from estimated 90-day cost consumption; this is NOT FIFO.
    // All active stock products are included in cumulative proportions.
    const byConsumption = [...analyzed].sort((a, b) => b.consumption_cost_90 - a.consumption_cost_90);
    const sumConsumption = byConsumption.reduce((sum, item) => sum + item.consumption_cost_90, 0);
    let cumulative = 0;
    for (const item of byConsumption) {
      const before = cumulative;
      cumulative += item.consumption_cost_90;
      item.abc = sumConsumption <= 0 || item.consumption_cost_90 <= 0
        ? "?"
        : before / sumConsumption < 0.8 ? "A" : before / sumConsumption < 0.95 ? "B" : "C";
    }

    // Explainable action queue. No purchases or stock changes are made.
    const actionCandidates = analyzed.flatMap((item) => {
      let action: ActionName | null = null;
      let priority = 0;
      let reason = "";
      if (item.sold_qty_30_days === 0 && item.sold_qty_90_days > 0 &&
        (item.stock === 0 || item.suggested_restock_qty > 0)) {
        action = "VERIFY_DEMAND";
        priority = item.stock === 0 ? 78 : 55;
        reason = "Ada penjualan selama 90 hari, tetapi tidak ada penjualan bersih 30 hari terakhir. Periksa apakah stok kosong atau permintaan menurun sebelum membeli.";
      } else if (item.sold_qty_30_days > 0 && item.suggested_restock_qty > 0 && item.outgoing_events_90_days > 0 &&
        (item.stock < item.min_stock || (item.stock_coverage_days !== null && item.stock_coverage_days <= TARGET_DAYS))) {
        action = "REVIEW_RESTOCK";
        priority = item.stock === 0 ? 95 : (item.stock_coverage_days ?? 999) <= LEAD_DAYS ? 88 : 72;
        reason = item.stock === 0
          ? "Stok nol dan ada permintaan dalam 30 hari terakhir. Verifikasi pesanan berjalan, lead time, dan stok yang sudah dialokasikan."
          : "Ketahanan stok diperkirakan lebih pendek daripada target. Periksa lead time dan PO berjalan sebelum menyetujui pembelian.";
      } else if (item.stock > 0 && item.outgoing_events_90_days === 0 &&
        item.created_at && item.created_at.getTime() <= since90Days.getTime()) {
        action = "REVIEW_IDLE_STOCK";
        priority = item.inventory_cost_proxy >= 1000000 ? 48 : 30;
        reason = "Tidak ada pengeluaran stok penjualan tercatat selama 90 hari. Evaluasi kebutuhan, bukan otomatis diskon atau menganggap barang tidak laku.";
      }
      if (!action) return [];
      const dataQuality = item.outgoing_events_90_days >= 8 && item.sold_qty_30_days > 0
        ? "MODERATE" : "LIMITED";
      return [{
        ...item,
        action, priority, reason,
        data_quality: dataQuality,
        estimated_cost: action === "REVIEW_RESTOCK" && item.cost_price > 0
          ? roundQty(item.suggested_restock_qty * item.cost_price) : null,
      }];
    });
    const rankedActions = actionCandidates.sort((a, b) =>
      b.priority - a.priority || b.consumption_cost_90 - a.consumption_cost_90 || a.name.localeCompare(b.name)
    );
    const reviewRestockActions = rankedActions.filter((x) => x.action === "REVIEW_RESTOCK");
    const restockKnownCost = reviewRestockActions.filter((x) => x.estimated_cost !== null);
    const indicativeRestockCost = restockKnownCost.reduce((sum, x) => sum + (x.estimated_cost || 0), 0);

    const restockAll = analyzed.filter((item) =>
      item.outgoing_events_90_days > 0 && item.sold_qty_30_days > 0 && item.suggested_restock_qty > 0 &&
      (item.stock < item.min_stock || (item.stock_coverage_days !== null && item.stock_coverage_days <= TARGET_DAYS))
    ).sort((a, b) =>
      (a.stock_coverage_days ?? 99999) - (b.stock_coverage_days ?? 99999) ||
      b.outgoing_events_90_days - a.outgoing_events_90_days
    );
    const fastAll = analyzed.filter((item) => item.outgoing_events_90_days >= 8)
      .sort((a, b) => b.outgoing_events_90_days - a.outgoing_events_90_days);
    const slowAll = analyzed.filter((item) =>
      item.stock > 0 && item.outgoing_events_90_days > 0 &&
      item.outgoing_events_90_days <= 2 && (item.days_since_last_sold ?? 0) >= 30
    ).sort((a, b) => (b.days_since_last_sold || 0) - (a.days_since_last_sold || 0));
    const deadAll = analyzed.filter((item) =>
      item.stock > 0 && item.outgoing_events_90_days === 0 &&
      item.created_at && item.created_at.getTime() <= since90Days.getTime()
    ).sort((a, b) => b.stock - a.stock);
    const pricingAll = analyzed.filter((item) =>
      item.outgoing_events_90_days >= 5 && item.selling_price !== null &&
      item.cost_price > 0 && item.margin_percent !== null && item.margin_percent < 20
    ).sort((a, b) => (a.margin_percent ?? 100) - (b.margin_percent ?? 100));

    res.json({
      intelligence: {
        version: "V1_PILOT",
        calculated_at: now.toISOString(),
        summary: {
          actions_total: rankedActions.length,
          restock_review: reviewRestockActions.length,
          verify_demand: rankedActions.filter((x) => x.action === "VERIFY_DEMAND").length,
          idle_stock_review: rankedActions.filter((x) => x.action === "REVIEW_IDLE_STOCK").length,
          indicative_restock_cost: Math.round(indicativeRestockCost),
          cost_estimate_incomplete: restockKnownCost.length !== reviewRestockActions.length,
        },
        top_actions: rankedActions.slice(0, 10),
        // Each category is complete, independently of the top 10 dashboard.
        // Frontend paginates these read-only lists; no state is persisted.
        action_lists: {
          REVIEW_RESTOCK: reviewRestockActions,
          VERIFY_DEMAND: rankedActions.filter((x) => x.action === "VERIFY_DEMAND"),
          REVIEW_IDLE_STOCK: rankedActions.filter((x) => x.action === "REVIEW_IDLE_STOCK"),
        },
        notes: [
          "ABC memakai estimasi nilai konsumsi 90 hari = kuantitas bersih x cost_price; bukan HPP FIFO.",
          "XYZ hanya indikasi variasi tiga periode 30 hari; bukan model prediksi.",
          "Jumlah pembelian belum dikurangi PO berjalan, stok teralokasi, MOQ, atau lead time supplier aktual.",
          "Angka biaya adalah indikasi menggunakan cost_price, bukan harga supplier terbaru.",
          "Tidak ada pembelian, perubahan stok, atau penyesuaian harga otomatis.",
        ],
      },
      assumptions: { observation_days: 90, recent_days: 30, supplier_lead_days: LEAD_DAYS, safety_days: SAFETY_DAYS, target_days: TARGET_DAYS, quantities_in: "PRODUCT_BASE_UNIT" },
      summary: {
        fast_moving_count: fastAll.length, slow_moving_count: slowAll.length,
        dead_stock_count: deadAll.length, pricing_opportunity_count: pricingAll.length,
        restock_recommendation_count: restockAll.length,
      },
      restockRecommendation: restockAll.slice(0, MAX_RESULT).map((item) => ({
        ...item, recommendation: "Stok berpotensi tidak cukup sampai pembelian berikutnya. Periksa kebutuhan dan waktu kirim supplier."
      })),
      fastMoving: fastAll.slice(0, MAX_RESULT).map((item) => ({
        ...item, recommendation: "Sering ada pengeluaran stok untuk penjualan. Pantau kecukupan stok."
      })),
      slowMoving: slowAll.slice(0, MAX_RESULT).map((item) => ({
        ...item, recommendation: "Jarang terjual dalam 90 hari dan tidak bergerak selama 30 hari terakhir."
      })),
      deadStock: deadAll.slice(0, MAX_RESULT).map((item) => ({
        ...item, recommendation: "Sudah terdaftar minimal 90 hari, tetapi tidak ada pengeluaran stok penjualan dalam 90 hari terakhir."
      })),
      pricingOpportunity: pricingAll.slice(0, MAX_RESULT).map((item) => ({
        ...item,
        suggested_price: Math.ceil((item.cost_price / 0.8) / 1000) * 1000,
        recommendation: "Margin referensi satuan dasar di bawah 20%. Tinjau FIFO dan komponen sebelum mengubah harga."
      })),
    });
  } catch (error) {
    // Do not expose SQL text, connection strings, or customer data to the client.
    const prismaCode = error && typeof error === "object" && "code" in error &&
      typeof error.code === "string" && /^P[0-9]{4}$/.test(error.code)
      ? error.code : null;
    const errorCode = prismaCode || "AI_CALCULATION_FAILED";
    console.error(`[AI_RECOMMENDATION:${errorCode}]`, error);
    res.status(500).json({
      message: "Gagal menghitung rekomendasi produk.",
      error_code: errorCode,
    });
  }
};
