import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

type PriceRow = {
  id: number;
  customer_id: number;
  product_id: number;
  product_unit_id: number;
  unit_price: Prisma.Decimal;
  reference_fifo_hpp: Prisma.Decimal | null;
  unit_name?: string;
};

type PriceQuoteInput = {
  cart_index: number;
  product_id: number;
  unit_name: string;
  qty: number;
  unit_price?: number;
  price_source?: 'BASE' | 'CUSTOMER' | 'HISTORY' | 'MANUAL';
};

type RecentPriceRow = {
  product_id: number;
  product_unit_id: number;
  unit_name: string;
  unit_price: Prisma.Decimal;
  sale_date: Date | null;
  invoice_number: string;
  historical_hpp: Prisma.Decimal | null;
};

const money = (value: unknown) => new Prisma.Decimal(String(value ?? 0));
const numberValue = (value: Prisma.Decimal | null | undefined) =>
  value === null || value === undefined ? null : Number(value);

function validId(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const getRequestUser = (req: Request) =>
  (req as Request & { user?: { id: number; role: string } }).user;

// FIFO valuation used solely for an informative pricing warning.
// The existing profit-guard is authoritative for actual sale profitability,
// including separately sold components, exchange, discounts and stock race conditions.
function estimateFifoUnitCost(
  batches: Array<{ qty_remaining: Prisma.Decimal; cost_price: Prisma.Decimal }>,
  baseQty: Prisma.Decimal,
  displayQty: Prisma.Decimal,
): Prisma.Decimal | null {
  if (baseQty.lte(0) || displayQty.lte(0)) return null;
  let remaining = baseQty;
  let total = new Prisma.Decimal(0);
  for (const batch of batches) {
    if (remaining.lte(0)) break;
    const available = money(batch.qty_remaining);
    if (available.lte(0)) continue;
    const taken = Prisma.Decimal.min(remaining, available);
    total = total.plus(taken.mul(money(batch.cost_price)));
    remaining = remaining.minus(taken);
  }
  if (remaining.gt(0)) return null;
  return total.div(displayQty).toDecimalPlaces(2);
}

async function getSingleUnitFifoCost(productId: number, conversion: Prisma.Decimal) {
  const batches = await prisma.stock_batches.findMany({
    where: { product_id: productId, qty_remaining: { gt: 0 } },
    select: { qty_remaining: true, cost_price: true },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
  });
  return estimateFifoUnitCost(batches, money(conversion), new Prisma.Decimal(1));
}

// The last *normal* selling price for every product/unit of one customer.
// This is an on-demand read; no changes to the recorded invoice or FIFO history.
// One-time discounts, packages, returns and exchange items
// are intentionally excluded to avoid promoting special deals into default prices.
async function getRecentNormalCustomerPrices(customerId: number, productIds?: number[]): Promise<RecentPriceRow[]> {
  const productFilter = productIds?.length
    ? Prisma.sql`AND si.product_id IN (${Prisma.join(productIds)})`
    : Prisma.empty;
  return prisma.$queryRaw<RecentPriceRow[]>(Prisma.sql`
    WITH recent AS (
      SELECT DISTINCT ON (si.product_unit_id)
        si.id AS sale_item_id, si.product_id, si.product_unit_id,
        pu.unit_name, si.unit_price, si.qty, si.converted_qty,
        s.created_at AS sale_date, s.invoice_number
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      JOIN product_units pu ON pu.id = si.product_unit_id
      WHERE s.customer_id = ${customerId}
        ${productFilter}
        AND s.cancelled_at IS NULL
        AND COALESCE(s.payment_status, '') NOT IN ('VOID', 'CANCELLED')
        AND COALESCE(s.is_legacy_debt, false) = false
        AND COALESCE(s.discount, 0) = 0
        AND si.product_unit_id IS NOT NULL
        AND si.qty > 0 AND si.unit_price > 0
        AND COALESCE(si.item_role, 'MAIN') = 'MAIN'
        AND si.group_name IS NULL
        AND COALESCE(si.discount, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM return_items ri WHERE ri.sale_item_id = si.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM exchange_return_items eri WHERE eri.sale_item_id = si.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM exchange_transactions et WHERE et.sale_id = s.id
        )
      ORDER BY si.product_unit_id, s.created_at DESC NULLS LAST, s.id DESC, si.id DESC
    )
    SELECT r.product_id, r.product_unit_id, r.unit_name, r.unit_price,
      r.sale_date, r.invoice_number,
      CASE
        WHEN bc.base_qty IS NOT NULL AND bc.base_qty >= r.converted_qty
          AND r.qty > 0
        THEN ROUND(bc.total_cost / r.qty, 2)
        ELSE NULL
      END AS historical_hpp
    FROM recent r
    LEFT JOIN LATERAL (
      SELECT SUM(sib.qty) AS base_qty, SUM(sib.total_cost) AS total_cost
      FROM sale_item_batches sib WHERE sib.sale_item_id = r.sale_item_id
    ) bc ON true
  `);
}

export const getCustomerSpecificPrices = async (req: Request, res: Response) => {
  try {
    const customerId = validId(req.query.customer_id);
    if (!customerId) return res.status(400).json({ message: 'Customer wajib dipilih.' });
    const customer = await prisma.customers.findUnique({
      where: { id: customerId }, select: { id: true },
    });
    if (!customer) return res.status(404).json({ message: 'Customer tidak ditemukan.' });
    const [rows, recentRows] = await Promise.all([
      prisma.$queryRaw<PriceRow[]>`
        SELECT cp.*, pu.unit_name
        FROM customer_product_prices cp
        JOIN product_units pu ON pu.id = cp.product_unit_id
        WHERE cp.customer_id = ${customerId}
      `,
      getRecentNormalCustomerPrices(customerId),
    ]);
    return res.json({
      customer_id: customerId,
      prices: rows.map((row) => ({
        product_id: row.product_id, product_unit_id: row.product_unit_id,
        unit_name: row.unit_name || '', unit_price: Number(row.unit_price),
      })),
      // Sales prices are safe for Staff. Historical and current HPP are NEVER
      // returned from GET (even if joined by the server to calculate warnings).
      recent_prices: recentRows.map((row) => ({
        product_id: row.product_id, product_unit_id: row.product_unit_id,
        unit_name: row.unit_name, unit_price: Number(row.unit_price),
        sale_date: row.sale_date, invoice_number: row.invoice_number,
      })),
    });
  } catch (error) {
    console.error('[Customer Pricing] read:', error);
    return res.status(500).json({ message: 'Gagal mengambil harga khusus customer.' });
  }
};

export const saveCustomerSpecificPrice = async (req: Request, res: Response) => {
  const customerId = validId(req.body?.customer_id);
  const productId = validId(req.body?.product_id);
  const unitId = validId(req.body?.product_unit_id);
  const rawPrice = Number(req.body?.unit_price);
  if (!customerId || !productId || !unitId || !Number.isFinite(rawPrice) || rawPrice <= 0 || rawPrice > 999999999999) {
    return res.status(400).json({ message: 'Customer, produk, satuan, atau harga tidak valid.' });
  }
  try {
    const [customer, unit] = await Promise.all([
      prisma.customers.findUnique({ where: { id: customerId }, select: { id: true, is_active: true } }),
      prisma.product_units.findFirst({
        where: { id: unitId, product_id: productId, is_sellable: true },
        select: { id: true, conversion_qty: true },
      }),
    ]);
    if (!customer || customer.is_active === false || !unit) {
      return res.status(400).json({ message: 'Customer atau satuan produk tidak tersedia.' });
    }
    const referenceCost = await getSingleUnitFifoCost(productId, unit.conversion_qty);
    const saved = await prisma.$transaction(async (tx) => {
      const previousRows = await tx.$queryRaw<PriceRow[]>`
        SELECT * FROM customer_product_prices
        WHERE customer_id = ${customerId} AND product_unit_id = ${unitId} FOR UPDATE
      `;
      const previous = previousRows[0] || null;
      const rows = await tx.$queryRaw<PriceRow[]>`
        INSERT INTO customer_product_prices (
          customer_id, product_id, product_unit_id, unit_price,
          reference_fifo_hpp, updated_by, created_at, updated_at
        ) VALUES (
          ${customerId}, ${productId}, ${unitId}, ${money(rawPrice).toDecimalPlaces(2)},
          ${referenceCost}, ${getRequestUser(req)?.id || null}, NOW(), NOW()
        )
        ON CONFLICT (customer_id, product_unit_id)
        DO UPDATE SET unit_price = EXCLUDED.unit_price,
          reference_fifo_hpp = EXCLUDED.reference_fifo_hpp,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
        RETURNING *
      `;
      const row = rows[0];
      await tx.activity_logs.create({
        data: {
          user_id: getRequestUser(req)?.id || null,
          action: 'CUSTOMER_PRICE_SET',
          reference_type: 'CUSTOMER_PRODUCT_PRICE', reference_id: row.id,
          description: `Customer #${customerId}, produk #${productId}, unit #${unitId}: ` +
            `${previous ? previous.unit_price.toString() : '(belum ada)'} -> ${row.unit_price.toString()}; ` +
            `HPP FIFO referensi: ${referenceCost?.toString() ?? 'tidak tersedia'}`,
        },
      });
      return row;
    });
    return res.json({
      price: { product_id: saved.product_id, product_unit_id: saved.product_unit_id, unit_price: Number(saved.unit_price) },
    });
  } catch (error) {
    console.error('[Customer Pricing] save:', error);
    return res.status(500).json({ message: 'Gagal menyimpan harga khusus customer.' });
  }
};

export const removeCustomerSpecificPrice = async (req: Request, res: Response) => {
  const customerId = validId(req.body?.customer_id);
  const unitId = validId(req.body?.product_unit_id);
  if (!customerId || !unitId) return res.status(400).json({ message: 'Customer dan satuan wajib diisi.' });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const previousRows = await tx.$queryRaw<PriceRow[]>`
        SELECT * FROM customer_product_prices
        WHERE customer_id = ${customerId} AND product_unit_id = ${unitId} FOR UPDATE
      `;
      const previous = previousRows[0] || null;
      if (!previous) return false;
      await tx.$executeRaw`
        DELETE FROM customer_product_prices WHERE id = ${previous.id}
      `;
      await tx.activity_logs.create({
        data: {
          user_id: getRequestUser(req)?.id || null,
          action: 'CUSTOMER_PRICE_REMOVED',
          reference_type: 'CUSTOMER_PRODUCT_PRICE', reference_id: previous.id,
          description: `Harga khusus customer #${customerId}, produk #${previous.product_id}, unit #${unitId} dihapus. Harga lama ${previous.unit_price.toString()}.`,
        },
      });
      return true;
    });
    return res.json({ removed: result });
  } catch (error) {
    console.error('[Customer Pricing] delete:', error);
    return res.status(500).json({ message: 'Gagal menghapus harga khusus customer.' });
  }
};

export const quoteCustomerSpecificPrices = async (req: Request, res: Response) => {
  const customerId = validId(req.body?.customer_id);
  const lines = req.body?.items as PriceQuoteInput[];
  if (!customerId || !Array.isArray(lines) || lines.length > 80) {
    return res.status(400).json({ message: 'Customer atau daftar keranjang tidak valid.' });
  }
  try {
    const parsed = lines.map((line) => ({
      cart_index: Number(line.cart_index),
      product_id: validId(line.product_id),
      unit_name: String(line.unit_name || '').trim().toUpperCase(),
      qty: Number(line.qty),
      unit_price: Number(line.unit_price),
      price_source: line.price_source || 'BASE',
    }));
    if (parsed.some((line) => !Number.isSafeInteger(line.cart_index) || line.cart_index < 0 || !line.product_id ||
      !line.unit_name || !Number.isFinite(line.qty) || line.qty <= 0 || line.qty > 1000000 ||
      !Number.isFinite(line.unit_price) || line.unit_price < 0 || line.unit_price > 999999999999 ||
      !['BASE', 'CUSTOMER', 'HISTORY', 'MANUAL'].includes(line.price_source))) {
      return res.status(400).json({ message: 'Baris keranjang tidak valid.' });
    }
    if (!parsed.length) return res.json({ quotes: [] });
    const productIds = [...new Set(parsed.map((line) => line.product_id!))];
    const [units, batches, profiles, recentRows] = await Promise.all([
      prisma.product_units.findMany({
        where: { product_id: { in: productIds } },
        select: { id: true, product_id: true, unit_name: true, conversion_qty: true },
      }),
      prisma.stock_batches.findMany({
        where: { product_id: { in: productIds }, qty_remaining: { gt: 0 } },
        select: { product_id: true, qty_remaining: true, cost_price: true },
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      }),
      prisma.$queryRaw<PriceRow[]>`
        SELECT * FROM customer_product_prices
        WHERE customer_id = ${customerId} AND product_id IN (${Prisma.join(productIds)})
      `,
      getRecentNormalCustomerPrices(customerId, productIds),
    ]);
    const recentByUnit = new Map(recentRows.map((r) => [r.product_unit_id, r]));
    const byProduct = new Map<number, typeof batches>();
    for (const batch of batches) {
      const list = byProduct.get(batch.product_id) || [];
      list.push(batch);
      byProduct.set(batch.product_id, list);
    }
    const byUnitId = new Map(profiles.map((p) => [p.product_unit_id, p]));
    const owner = getRequestUser(req)?.role === 'OWNER';
    const quotes = parsed.map((line) => {
      const unit = units.find((u) => u.product_id === line.product_id && u.unit_name.toUpperCase() === line.unit_name);
      const profile = unit ? byUnitId.get(unit.id) : null;
      const history = unit ? recentByUnit.get(unit.id) : null;
      const useApproved = Boolean(profile && line.price_source === 'CUSTOMER');
      const useHistory = Boolean(!profile && history && line.price_source === 'HISTORY');
      const currentCost = unit && (useApproved || useHistory) ? estimateFifoUnitCost(
        byProduct.get(line.product_id!) || [],
        money(unit.conversion_qty).mul(line.qty), money(line.qty),
      ) : null;
      const previousCost = useApproved ? profile?.reference_fifo_hpp ?? null
        : useHistory ? history?.historical_hpp ?? null : null;
      const costChanged = currentCost !== null && previousCost !== null && currentCost.minus(previousCost).abs().gte('0.01');
      const hasPrice = useApproved || useHistory;
      const status = !hasPrice ? 'NO_PROFILE' : currentCost === null ? 'STOCK_UNAVAILABLE' : previousCost === null ? 'NO_REFERENCE' : costChanged ? 'CHANGED' : 'SAME';
      const belowHpp = Boolean(hasPrice && currentCost && money(line.unit_price).lte(currentCost));
      return {
        cart_index: line.cart_index,
        has_saved_price: useApproved,
        has_historical_price: useHistory,
        cost_status: status,
        cost_changed: costChanged,
        price_below_hpp: belowHpp,
        // Staff must never receive any HPP/profit values, even in JSON.
        ...(owner ? {
          previous_hpp: numberValue(previousCost),
          current_hpp: numberValue(currentCost),
          saved_unit_price: numberValue(useApproved ? profile?.unit_price : useHistory ? history?.unit_price : null),
        } : {}),
      };
    });
    return res.json({ quotes });
  } catch (error) {
    console.error('[Customer Pricing] quote:', error);
    return res.status(500).json({ message: 'Gagal memeriksa perubahan HPP.' });
  }
};
