import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

// Endpoint baru untuk list. Endpoint /stocks/movements lama tetap kompatibel.
const SOURCE_LABELS: Record<string, string> = {
  PURCHASE: 'Pembelian',
  PURCHASE_VOID: 'Void Pembelian',
  PURCHASE_EDIT: 'Edit Pembelian',
  PURCHASE_EDIT_REVERSE: 'Reverse Edit Pembelian',
  SALE: 'Penjualan',
  SALE_VOID: 'Void Penjualan',
  RETURN: 'Retur Customer',
  EXCHANGE: 'Tukar Barang',
  SUPPLIER_RETURN: 'Retur Supplier',
  SUPPLIER_RETURN_CANCEL: 'Cancel Retur Supplier',
  SUPPLIER_RETURN_REPLACEMENT: 'Retur Dikembalikan',
  STOCK_ADJUSTMENT: 'Stock Adjustment',
  ADJUSTMENT: 'Adjustment',
  MANUAL: 'Manual',
};

const queryString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const positiveInteger = (value: unknown, fallback: number, maximum: number) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0
    ? Math.min(number, maximum)
    : fallback;
};

export const getPagedStockMovements = async (req: Request, res: Response) => {
  try {
    const requestedPage = positiveInteger(req.query.page, 1, 100000);
    const pageSize = positiveInteger(req.query.page_size, 14, 50);
    const search = queryString(req.query.search).slice(0, 120);
    const type = queryString(req.query.type).toUpperCase();
    const source = queryString(req.query.source).toUpperCase();

    // Filter sumber dari pilihan UI, bukan nilai SQL mentah.
    if (source && source !== 'ALL' && !Object.prototype.hasOwnProperty.call(SOURCE_LABELS, source)) {
      return res.status(400).json({ message: 'Filter sumber mutasi tidak valid.' });
    }
    if (type && !['ALL', 'IN', 'OUT', 'ADJUSTMENT'].includes(type)) {
      return res.status(400).json({ message: 'Filter tipe mutasi tidak valid.' });
    }

    const conditions: Prisma.stock_movementsWhereInput[] = [];
    if (type === 'IN' || type === 'OUT') {
      conditions.push({ movement_type: type });
    } else if (type === 'ADJUSTMENT') {
      // Konsisten dengan UI lama: semua selain IN/OUT ditampilkan sebagai adjustment.
      conditions.push({ movement_type: { notIn: ['IN', 'OUT'] } });
    }
    if (source && source !== 'ALL') {
      conditions.push({ reference_type: source });
    }
    if (search) {
      const textFilter = { contains: search, mode: 'insensitive' as const };
      const sourceMatches = Object.entries(SOURCE_LABELS)
        .filter(([code, label]) =>
          code.toLowerCase().includes(search.toLowerCase()) ||
          label.toLowerCase().includes(search.toLowerCase()))
        .map(([code]) => code);

      const orConditions: Prisma.stock_movementsWhereInput[] = [
        { notes: textFilter },
        { reference_type: textFilter },
        { products: { is: { name: textFilter } } },
        { products: { is: { sku: textFilter } } },
        { users: { is: { name: textFilter } } },
      ];
      if (sourceMatches.length) {
        orConditions.push({ reference_type: { in: sourceMatches } });
      }
      conditions.push({ OR: orConditions });
    }
    const where: Prisma.stock_movementsWhereInput = conditions.length ? { AND: conditions } : {};

    // Ringkasan lintas produk menghitung kejadian, bukan menjumlah meter dan pcs.
    const groups = await prisma.stock_movements.groupBy({
      by: ['movement_type'],
      where,
      _count: { _all: true },
    });
    const totals = groups.reduce(
      (acc, group) => {
        const count = group._count._all;
        acc.total += count;
        if (group.movement_type === 'IN') acc.incoming += count;
        else if (group.movement_type === 'OUT') acc.outgoing += count;
        else acc.adjustments += count;
        return acc;
      },
      { total: 0, incoming: 0, outgoing: 0, adjustments: 0 },
    );
    const totalPages = Math.max(1, Math.ceil(totals.total / pageSize));
    const page = Math.min(requestedPage, totalPages);

    const movements = await prisma.stock_movements.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        product_id: true,
        reference_type: true,
        movement_type: true,
        qty: true,
        before_stock: true,
        after_stock: true,
        notes: true,
        created_at: true,
        products: {
          select: {
            id: true,
            name: true,
            base_unit: true,
            stock_display_unit: true,
            product_units: {
              select: { unit_name: true, conversion_qty: true },
            },
          },
        },
        users: { select: { name: true } },
      },
    });

    return res.json({
      data: movements,
      pagination: { page, pageSize, totalPages, total: totals.total },
      summary: totals,
    });
  } catch (error) {
    console.error('Failed to fetch paged stock movements:', error);
    return res.status(500).json({ message: 'Gagal mengambil mutasi stok.' });
  }
};
