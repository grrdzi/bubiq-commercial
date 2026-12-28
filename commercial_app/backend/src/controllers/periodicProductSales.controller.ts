import type { Request, Response } from 'express';
import prisma from '../config/prisma';

/**
 * Read-only report of actual sellable STOCK movements, grouped in BASE units.
 * A reference_type whitelist deliberately excludes purchases and adjustments.
 * Date range uses local WIB calendar days, end-exclusive for precision.
 */
const REFERENCE_TYPES = ['SALE', 'RETURN', 'VOID_SALE', 'EXCHANGE', 'EXCHANGE_RETURN', 'DEBT_ADJUSTMENT'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function parseWibDay(raw: string, nextDay: boolean): Date | null {
  if (!YMD.test(raw)) return null;
  const parts = raw.split('-').map(Number);
  const year = parts[0], month = parts[1], day = parts[2];
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  if (nextDay) date.setUTCDate(date.getUTCDate() + 1);
  return new Date(date.getTime() - 7 * 60 * 60 * 1000);
}

const validPositiveInt = (value: unknown) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

type ProductTotals = {
  product_id: number;
  sold_qty: number;
  exchange_out_qty: number;
  returned_qty: number;
  exchange_in_qty: number;
  net_out_qty: number;
  events: number;
};

export const getPeriodicProductSales = async (req: Request, res: Response) => {
  try {
    const startText = typeof req.query.start_date === 'string' ? req.query.start_date : '';
    const endText = typeof req.query.end_date === 'string' ? req.query.end_date : '';
    const start = parseWibDay(startText, false);
    const endExclusive = parseWibDay(endText, true);
    if (!start || !endExclusive || start >= endExclusive || endExclusive.getTime() - start.getTime() > 93 * 86400000) {
      return res.status(400).json({ message: 'Tanggal harus valid, awal tidak melebihi akhir, maksimal 92 hari.' });
    }
    const rawIds = typeof req.query.category_ids === 'string' ? req.query.category_ids.trim() : '';
    const fragments = rawIds ? rawIds.split(',') : [];
    if (fragments.length > 100) return res.status(400).json({ message: 'Terlalu banyak kategori.' });
    const ids = fragments.map(validPositiveInt);
    if (ids.some((id) => id === null)) return res.status(400).json({ message: 'Kategori tidak valid.' });
    const categoryIds = [...new Set(ids as number[])];
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const requestedPage = validPositiveInt(req.query.page) || 1;
    const pageSize = Math.min(validPositiveInt(req.query.page_size) || 25, 100);
    const productFilters = {
      item_type: 'STOCK',
      ...(categoryIds.length ? { category_id: { in: categoryIds } } : {}),
      ...(search ? { OR: [
        { name: { contains: search, mode: 'insensitive' as const } },
        { sku: { contains: search, mode: 'insensitive' as const } },
      ] } : {}),
    };

    const [categories, groups] = await Promise.all([
      prisma.categories.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.stock_movements.groupBy({
        by: ['product_id', 'reference_type', 'movement_type'],
        where: {
          reference_type: { in: REFERENCE_TYPES },
          movement_type: { in: ['IN', 'OUT'] },
          created_at: { gte: start, lt: endExclusive },
          products: { is: productFilters },
        },
        _sum: { qty: true },
        _count: { _all: true },
      }),
    ]);
    const totals = new Map<number, ProductTotals>();
    for (const group of groups) {
      const qty = Math.abs(Number(group._sum.qty || 0));
      const current = totals.get(group.product_id) || {
        product_id: group.product_id,
        sold_qty: 0,
        exchange_out_qty: 0,
        returned_qty: 0,
        exchange_in_qty: 0,
        net_out_qty: 0,
        events: 0,
      };
      if (group.movement_type === 'OUT') {
        if (group.reference_type === 'EXCHANGE') current.exchange_out_qty += qty;
        else current.sold_qty += qty;
      } else if (group.reference_type === 'EXCHANGE_RETURN') {
        current.exchange_in_qty += qty;
      } else {
        current.returned_qty += qty;
      }
      current.events += group._count._all;
      current.net_out_qty = current.sold_qty + current.exchange_out_qty - current.returned_qty - current.exchange_in_qty;
      totals.set(group.product_id, current);
    }

    const productIds = [...totals.keys()];
    const products = productIds.length ? await prisma.products.findMany({
      where: { id: { in: productIds } },
      select: { id: true, sku: true, name: true, base_unit: true, stock: true, categories: { select: { id: true, name: true } } },
    }) : [];
    const rows = products.map((product) => ({
      ...totals.get(product.id)!,
      sku: product.sku,
      name: product.name,
      category_id: product.categories?.id ?? null,
      category: product.categories?.name || 'Tanpa kategori',
      base_unit: product.base_unit,
      current_stock: Number(product.stock || 0),
    })).sort((a, b) => (b.sold_qty + b.exchange_out_qty) - (a.sold_qty + a.exchange_out_qty) || a.name.localeCompare(b.name));

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
    return res.json({
      categories,
      rows: pageRows,
      total_products: total,
      total_events: rows.reduce((sum, row) => sum + row.events, 0),
      total_pages: totalPages,
      page,
      page_size: pageSize,
      date_range: { start_date: startText, end_date: endText },
      // Quantities must NEVER be summed between products with different base_unit.
      quantity_summary_by_unit: Object.entries(rows.reduce<Record<string, { sold: number; returned: number; net: number }>>((acc, row) => {
        const key = row.base_unit;
        const record = acc[key] || { sold: 0, returned: 0, net: 0 };
        record.sold += row.sold_qty + row.exchange_out_qty;
        record.returned += row.returned_qty + row.exchange_in_qty;
        record.net += row.net_out_qty;
        acc[key] = record;
        return acc;
      }, {})).map(([unit, amounts]) => ({ unit, ...amounts })),
    });
  } catch (error) {
    console.error('periodic product sales report failed', error);
    return res.status(500).json({ message: 'Gagal memuat laporan penjualan periodik.' });
  }
};
