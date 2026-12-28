import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import prisma from "../config/prisma";
import { getJakartaTodayRange } from "../services/saleTime.service";

/**
 * Read-only, compact transaction list for SalesPage.
 * Intentionally separate from GET /sales and GET /sales/:id so existing
 * receipt, refund, exchange, debt, and FIFO consumers remain unchanged.
 *
 * Financial amounts follow calculateSaleFinancialSummary's revenue/payment
 * rules. The page never exposes cost/profit columns to Staff.
 */
type SaleListRow = {
  id: number;
  invoice_number: string;
  customer_name: string;
  payment_method: string;
  payment_status: string;
  final_payment_status: string;
  total_amount: Prisma.Decimal | number;
  paid_amount: Prisma.Decimal | number;
  remaining_amount: Prisma.Decimal | number;
  change_amount: Prisma.Decimal | number;
  created_at: Date | null;
  item_count: number | bigint;
  has_exchange: boolean;
  has_markup: boolean;
  markup_total: Prisma.Decimal | number;
};

type SaleListSummary = {
  total_count: number | bigint;
  total_amount: Prisma.Decimal | number;
  total_paid: Prisma.Decimal | number;
  total_balance: Prisma.Decimal | number;
};

const VALID_FILTERS = new Set([
  "All", "Sales", "Returns", "Exchanges", "Debt", "Markup",
]);

function parseJakartaDay(value: unknown, nextDay: boolean): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00+07:00`);
  if (!Number.isFinite(date.getTime())) return null;
  // Reject impossible dates rather than silently normalizing (e.g. Feb 31).
  if (new Date(date.getTime() + 7 * 60 * 60 * 1000)
    .toISOString().slice(0, 10) !== value) return null;
  return nextDay ? new Date(date.getTime() + 86_400_000) : date;
}

function normalizeNumber(value: unknown): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export const getPagedSales = async (req: Request, res: Response) => {
  try {
    const currentUser = (req as Request & {
      user?: { id?: number; role?: string };
    }).user;

    if (!currentUser?.id || !["OWNER", "STAFF"].includes(currentUser.role || "")) {
      return res.status(403).json({ message: "Akses ditolak" });
    }

    const pageRaw = Number(req.query.page ?? 1);
    const sizeRaw = Number(req.query.page_size ?? 10);
    if (!Number.isSafeInteger(pageRaw) || pageRaw < 1 ||
        !Number.isSafeInteger(sizeRaw) || sizeRaw < 1) {
      return res.status(400).json({ message: "Nomor halaman tidak valid" });
    }
    const page = Math.min(pageRaw, 1_000_000);
    const pageSize = Math.min(sizeRaw, 250);
    const offset = (page - 1) * pageSize;

    const filter = String(req.query.type ?? "All");
    if (!VALID_FILTERS.has(filter)) {
      return res.status(400).json({ message: "Filter transaksi tidak dikenal" });
    }
    const search = String(req.query.search ?? "").trim().slice(0, 150);
    const dateStart = req.query.date_start;
    const dateEnd = req.query.date_end;
    if ((dateStart !== undefined && typeof dateStart !== "string") ||
        (dateEnd !== undefined && typeof dateEnd !== "string")) {
      return res.status(400).json({ message: "Rentang tanggal tidak valid" });
    }
    const start = dateStart ? parseJakartaDay(dateStart, false) : null;
    const end = dateEnd ? parseJakartaDay(dateEnd, true) : null;
    if ((dateStart && !start) || (dateEnd && !end) ||
        (start && end && start >= end)) {
      return res.status(400).json({ message: "Rentang tanggal tidak valid" });
    }

    const clauses: Prisma.Sql[] = [];
    if (currentUser.role !== "OWNER") {
      const { startDate, endDate } = getJakartaTodayRange();
      clauses.push(Prisma.sql`s.user_id = ${currentUser.id}`);
      clauses.push(Prisma.sql`s.created_at >= ${startDate.toISOString().replace("Z", "")}::timestamp`);
      clauses.push(Prisma.sql`s.created_at < ${endDate.toISOString().replace("Z", "")}::timestamp`);
    }
    if (start) {
      clauses.push(Prisma.sql`s.created_at >= ${start.toISOString().replace("Z", "")}::timestamp`);
    }
    if (end) {
      clauses.push(Prisma.sql`s.created_at < ${end.toISOString().replace("Z", "")}::timestamp`);
    }

    const baseWhere = clauses.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(clauses, " AND ")}`
      : Prisma.empty;

    const typeWhere: Record<string, Prisma.Sql> = {
      All: Prisma.sql`TRUE`,
      Sales: Prisma.sql`NOT c.has_exchange AND NOT c.has_markup AND UPPER(COALESCE(c.payment_status, '')) NOT IN ('RETURNED', 'PARTIAL_RETURN')`,
      Returns: Prisma.sql`UPPER(COALESCE(c.payment_status, '')) IN ('RETURNED', 'PARTIAL_RETURN')`,
      Exchanges: Prisma.sql`c.has_exchange`,
      Debt: Prisma.sql`c.remaining_amount > 0`,
      Markup: Prisma.sql`c.has_markup`,
    };
    const searchWhere = search
      ? Prisma.sql`AND (
          POSITION(LOWER(${search}) IN LOWER(c.invoice_number)) > 0
          OR POSITION(LOWER(${search}) IN LOWER(c.customer_name)) > 0
          OR POSITION(LOWER(${search}) IN LOWER(c.payment_method)) > 0
        )`
      : Prisma.empty;

    // All cross-table financial adjustments are aggregated in SQL, without
    // loading FIFO batches, nested exchange items, or password-bearing users.
    // SUM of paid excludes cancelled rows only in the final UI columns,
    // matching the current SalesPage behavior.
    const filteredCte = Prisma.sql`
      WITH base AS (
        SELECT s.id, s.invoice_number,
          COALESCE(NULLIF(BTRIM(s.customer_name), ''), c.customer_name, 'Umum') AS customer_name,
          COALESCE(s.payment_status, 'PAID') AS payment_status,
          s.created_at, s.change_amount,
          -- Compatibility aliases only: the clean Commercial schema has no markup columns.
          0::numeric AS markup_total,
          FALSE AS has_markup,
          COALESCE(ex.exchange_count, 0) > 0 AS has_exchange,
          COALESCE(pay.methods, NULLIF(UPPER(BTRIM(s.payment_method)), ''), '-') AS payment_method,
          COALESCE(pay.total_paid, 0) AS total_paid_raw,
          COALESCE(s.grand_total, 0) - COALESCE(ret.return_total, 0)
            + COALESCE(ex.exchange_adjustment, 0) AS revenue_raw,
          COALESCE(s.pass_through_total, 0) AS pass_through_total,
          (UPPER(COALESCE(s.payment_status, '')) IN ('VOID','CANCELLED')
            OR s.cancelled_at IS NOT NULL) AS is_cancelled
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(p.payment_amount), 0) AS total_paid,
            STRING_AGG(DISTINCT UPPER(NULLIF(BTRIM(p.payment_method), '')), ' + ')
              FILTER (WHERE p.payment_amount > 0) AS methods
          FROM customer_payments p WHERE p.sale_id = s.id
        ) pay ON TRUE
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(r.total_return), 0) AS return_total
          FROM returns r WHERE r.sale_id = s.id
        ) ret ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS exchange_count,
            COALESCE(SUM(CASE
              WHEN e.settlement_type = 'ADDITIONAL_PAYMENT' THEN
                ABS(COALESCE(e.manual_difference, e.difference_amount, 0))
              WHEN e.settlement_type IN ('REFUND','DEBT_REDUCTION') THEN
                -ABS(COALESCE(e.manual_difference, e.difference_amount, 0))
              ELSE COALESCE(e.manual_difference, e.difference_amount, 0)
            END), 0) AS exchange_adjustment
          FROM exchange_transactions e WHERE e.sale_id = s.id
        ) ex ON TRUE
        ${baseWhere}
      ),
      computed AS (
        SELECT b.*,
          CASE WHEN b.is_cancelled THEN 0::numeric ELSE b.revenue_raw END AS total_amount,
          CASE WHEN b.is_cancelled THEN 0::numeric ELSE b.total_paid_raw END AS paid_amount,
          CASE WHEN b.is_cancelled THEN 0::numeric ELSE
            GREATEST(b.revenue_raw + GREATEST(b.pass_through_total, 0) - b.total_paid_raw, 0)
          END AS remaining_amount,
          CASE WHEN b.is_cancelled THEN b.payment_status
               WHEN GREATEST(b.revenue_raw + GREATEST(b.pass_through_total, 0) - b.total_paid_raw, 0) > 0
                 THEN CASE WHEN b.total_paid_raw > 0 THEN 'PARTIAL' ELSE 'DEBT' END
               ELSE b.payment_status
          END AS final_payment_status
        FROM base b
      ),
      filtered AS (
        SELECT * FROM computed c
        WHERE ${typeWhere[filter]} ${searchWhere}
      )
    `;

    const [summaries, rows] = await Promise.all([
      prisma.$queryRaw<SaleListSummary[]>(Prisma.sql`
        ${filteredCte}
        SELECT COUNT(*)::int AS total_count,
          COALESCE(SUM(total_amount), 0) AS total_amount,
          COALESCE(SUM(paid_amount), 0) AS total_paid,
          COALESCE(SUM(remaining_amount), 0) AS total_balance
        FROM filtered
      `),
      prisma.$queryRaw<SaleListRow[]>(Prisma.sql`
        ${filteredCte}
        SELECT f.id, f.invoice_number, f.customer_name, f.payment_method,
          f.payment_status, f.final_payment_status,
          f.total_amount, f.paid_amount, f.remaining_amount,
          f.change_amount, f.created_at, f.has_exchange, f.has_markup,
          f.markup_total,
          (SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = f.id) AS item_count
        FROM filtered f
        ORDER BY f.created_at DESC NULLS LAST, f.id DESC
        LIMIT ${pageSize} OFFSET ${offset}
      `),
    ]);

    const summary = summaries[0] || {
      total_count: 0, total_amount: 0, total_paid: 0, total_balance: 0,
    };
    return res.json({
      page,
      page_size: pageSize,
      total_count: normalizeNumber(summary.total_count),
      summary: {
        total_amount: normalizeNumber(summary.total_amount),
        total_paid: normalizeNumber(summary.total_paid),
        total_balance: normalizeNumber(summary.total_balance),
      },
      sales: rows.map((r) => ({
        id: r.id,
        invoice_number: r.invoice_number,
        customer_name: r.customer_name,
        payment_method: r.payment_method,
        payment_status: r.payment_status,
        final_payment_status: r.final_payment_status,
        total_amount: normalizeNumber(r.total_amount),
        paid_amount: normalizeNumber(r.paid_amount),
        remaining_amount: normalizeNumber(r.remaining_amount),
        change_amount: normalizeNumber(r.change_amount),
        created_at: r.created_at,
        item_count: normalizeNumber(r.item_count),
        has_exchange: r.has_exchange,
        has_markup: r.has_markup,
        markup_total: normalizeNumber(r.markup_total),
      })),
    });
  } catch (error) {
    console.error("Gagal mengambil daftar transaksi paginated:", error);
    return res.status(500).json({ message: "Gagal mengambil daftar transaksi" });
  }
};
