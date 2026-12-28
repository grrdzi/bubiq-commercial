import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

/**
 * Tahap 3C — list Pembelian ringan (Owner only, route protected).
 * Tidak mengubah GET /purchases lama karena SupplierPage masih memakainya.
 * Ringkasan tetap mengikuti perilaku lama: semua pembelian non-VOID untuk
 * supplier yang dipilih, tanpa dipersempit oleh search/status.
 */
const ALLOWED_STATUS = new Set(['ALL', 'UNPAID', 'PARTIAL', 'PAID', 'VOID']);

export const getPagedPurchases = async (req: Request, res: Response) => {
  try {
    const pageNumber = Number(req.query.page ?? 1);
    const sizeNumber = Number(req.query.page_size ?? 12);
    const supplierNumber = req.query.supplier_id == null
      ? 0 : Number(req.query.supplier_id);
    const status = req.query.status ?? 'ALL';
    const searchRaw = req.query.search ?? '';

    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 1_000_000 ||
        !Number.isSafeInteger(sizeNumber) || sizeNumber < 1 || sizeNumber > 100 ||
        !Number.isSafeInteger(supplierNumber) || supplierNumber < 0 ||
        typeof status !== 'string' || !ALLOWED_STATUS.has(status) ||
        typeof searchRaw !== 'string' || searchRaw.length > 150) {
      return res.status(400).json({ message: 'Parameter daftar pembelian tidak valid' });
    }

    const search = searchRaw.trim();
    const contextWhere: Prisma.purchasesWhereInput = supplierNumber > 0
      ? { supplier_id: supplierNumber }
      : {};

    // Totals lama dihitung dari daftar NON-VOID di konteks supplier, dan
    // tidak dipengaruhi keyword/status tab. Pertahankan semantiknya.
    const summaryWhere: Prisma.purchasesWhereInput = {
      ...contextWhere,
      payment_status: { not: 'VOID' },
    };

    const where: Prisma.purchasesWhereInput = {
      ...contextWhere,
      payment_status: status === 'ALL' ? { not: 'VOID' } : status,
      ...(search ? {
        OR: [
          { supplier_invoice: { contains: search, mode: 'insensitive' as const } },
          { suppliers: { is: {
            supplier_name: { contains: search, mode: 'insensitive' as const },
          } } },
        ],
      } : {}),
    };

    const todayLocal = new Date();
    todayLocal.setHours(0, 0, 0, 0);

    const [total, invoiceCount, summaryAmount, overdue, supplier] = await Promise.all([
      prisma.purchases.count({ where }),
      prisma.purchases.count({ where: summaryWhere }),
      prisma.purchases.aggregate({
        where: summaryWhere,
        _sum: { grand_total: true, remaining_amount: true },
      }),
      prisma.purchases.count({
        where: {
          ...summaryWhere,
          payment_status: { notIn: ['PAID', 'VOID'] },
          due_date: { lt: todayLocal },
        },
      }),
      supplierNumber > 0
        ? prisma.suppliers.findUnique({
            where: { id: supplierNumber },
            select: { supplier_name: true },
          })
        : Promise.resolve(null),
    ]);

    const pageSize = sizeNumber;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pageNumber, totalPages);

    const rows = await prisma.purchases.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        supplier_id: true,
        supplier_invoice: true,
        created_at: true,
        due_date: true,
        grand_total: true,
        paid_amount: true,
        remaining_amount: true,
        payment_status: true,
        suppliers: { select: { supplier_name: true } },
      },
    });

    return res.json({
      purchases: rows.map(({ suppliers, ...purchase }) => ({
        ...purchase,
        supplier_name: suppliers?.supplier_name ?? '-',
      })),
      page,
      page_size: pageSize,
      total,
      total_pages: totalPages,
      supplier_filter_name: supplier?.supplier_name ?? null,
      totals: {
        invoices: invoiceCount,
        purchases: summaryAmount._sum.grand_total ?? 0,
        debt: summaryAmount._sum.remaining_amount ?? 0,
        overdue,
      },
    });
  } catch (error) {
    console.error('Gagal mengambil daftar pembelian paginated:', error);
    return res.status(500).json({ message: 'Gagal mengambil daftar pembelian' });
  }
};
