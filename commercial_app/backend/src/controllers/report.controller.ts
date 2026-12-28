import { Request, Response } from "express";
import prisma from "../config/prisma";
import {
  calculateSaleFinancialSummary,
  getSaleRecognitionDate,
  isSaleCreatedWithinRange,
  isSaleRecognizedWithinRange,
} from "../services/saleFinancial.service";
import {
  loadInventoryValuationSnapshot,
} from "../services/inventoryValuation.service";

function getDateRange(
  period: string,
  start?: string,
  end?: string
) {
  const now = new Date();

  if (start && end) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);

    return { startDate, endDate };
  }

  const startDate = new Date();
  const endDate = new Date();

  if (period === "daily") {
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "weekly") {
    startDate.setDate(now.getDate() - 6);
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "monthly") {
    // Bulan Ini memakai rentang kalender dan mulai kembali dari tanggal 1.
    startDate.setFullYear(now.getFullYear(), now.getMonth(), 1);
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "3months") {
    startDate.setMonth(now.getMonth() - 3);
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "6months") {
    startDate.setMonth(now.getMonth() - 6);
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "1year") {
    startDate.setFullYear(now.getFullYear() - 1);
    startDate.setHours(0, 0, 0, 0);
  }

  if (period === "ytd") {
    startDate.setMonth(0, 1);
    startDate.setHours(0, 0, 0, 0);
  }

  endDate.setHours(23, 59, 59, 999);

  return { startDate, endDate };
}

function getCalendarYearRange(year: number) {
  const now = new Date();
  const startDate = new Date(year, 0, 1, 0, 0, 0, 0);
  // Tahun berjalan sampai hari ini, bukan seolah-olah sudah tutup 31 Desember.
  const endDate = year === now.getFullYear()
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    : new Date(year, 11, 31, 23, 59, 59, 999);
  return { startDate, endDate };
}

function formatDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function toNumber(value: unknown) {
  return Number(value || 0);
}

function toDateOnlyUtc(value: Date) {
  return new Date(
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()),
  );
}

function nextDateOnlyUtc(value: Date) {
  const date = toDateOnlyUtc(value);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function getPreviousDateRange(
  startDate: Date,
  endDate: Date,
  period?: string,
  isCustomRange = false,
) {
  if (period === "calendar_year" && !isCustomRange) {
    const previousYear = startDate.getFullYear() - 1;
    const previousStartDate = new Date(previousYear, 0, 1, 0, 0, 0, 0);
    const comparableDay = Math.min(
      endDate.getDate(),
      new Date(previousYear, endDate.getMonth() + 1, 0).getDate(),
    );
    const previousEndDate = new Date(
      previousYear, endDate.getMonth(), comparableDay, 23, 59, 59, 999,
    );
    return { previousStartDate, previousEndDate };
  }

  if (period === "monthly" && !isCustomRange) {
    const previousStartDate = new Date(
      startDate.getFullYear(),
      startDate.getMonth() - 1,
      1,
      0,
      0,
      0,
      0,
    );
    const previousMonthLastDay = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      0,
    ).getDate();
    const comparableDay = Math.min(endDate.getDate(), previousMonthLastDay);
    const previousEndDate = new Date(
      startDate.getFullYear(),
      startDate.getMonth() - 1,
      comparableDay,
      23,
      59,
      59,
      999,
    );

    return { previousStartDate, previousEndDate };
  }

  const duration = endDate.getTime() - startDate.getTime();
  const previousEndDate = new Date(startDate.getTime() - 1);
  const previousStartDate = new Date(previousEndDate.getTime() - duration);

  return { previousStartDate, previousEndDate };
}

function calculateComparisonPercent(
  currentValue: number,
  previousValue: number,
) {
  if (!Number.isFinite(currentValue) || !Number.isFinite(previousValue)) {
    return null;
  }

  if (Math.abs(previousValue) < 1) {
    return null;
  }

  return ((currentValue - previousValue) / Math.abs(previousValue)) * 100;
}

function summarizeBusinessPeriod({
  sales,
  cashExpenses,
  financialExpenses,
  inventoryExpenses,
  payrollExpenses,
  mealAttendanceExpenses,
  startDate,
  endDate,
}: {
  sales: any[];
  cashExpenses: any[];
  financialExpenses: any[];
  inventoryExpenses: any[];
  payrollExpenses: any[];
  mealAttendanceExpenses: any[];
  startDate: Date;
  endDate: Date;
}) {
  let transactionCount = 0;
  let realizedRevenue = 0;
  let realizedHpp = 0;
  let realizedGrossProfit = 0;
  let realizedThrExpense = 0;
  let realizedProfitAfterThr = 0;

  for (const sale of sales) {
    const financial = calculateSaleFinancialSummary(sale);
    const isRealized = isSaleRecognizedWithinRange(
      sale,
      startDate,
      endDate,
      financial,
    );

    if (!isRealized) continue;

    transactionCount += 1;
    realizedRevenue += financial.finalRevenue;
    realizedHpp += financial.finalHpp;
    realizedGrossProfit += financial.grossProfit;
    realizedThrExpense += financial.thrExpense;
    realizedProfitAfterThr += financial.profitAfterThr;
  }

  const totalExpense =
    [...cashExpenses, ...financialExpenses].reduce(
      (sum, entry) => sum + toNumber(entry.amount),
      0,
    ) +
    inventoryExpenses.reduce(
      (sum, adjustment) => sum + toNumber(adjustment.total_cost),
      0,
    ) +
    payrollExpenses.reduce(
      (sum, payroll) => sum + toNumber(payroll.payroll_expense_amount),
      0,
    ) +
    mealAttendanceExpenses.reduce(
      (sum, attendance) => sum + toNumber(attendance.meal_amount),
      0,
    );

  const netProfit = realizedProfitAfterThr - totalExpense;

  return {
    transaction_count: transactionCount,
    revenue_paid: realizedRevenue,
    hpp_paid: realizedHpp,
    gross_profit: realizedGrossProfit,
    thr_expense: realizedThrExpense,
    profit_after_thr: realizedProfitAfterThr,
    expense: totalExpense,
    net_profit: netProfit,
  };
}

function getCategoryLabel(category?: string | null) {
  const labels: Record<string, string> = {
    OPERATIONAL_EXPENSE: "Operasional",
    THIRD_PARTY_REMITTANCE: "Penyerahan Dana Titipan",
    THIRD_PARTY_REFUND: "Refund Dana Titipan",
    OWNER_WITHDRAWAL: "Pengambilan Owner Bulanan",
    MARKUP_COMMISSION_PAYMENT: "Komisi Tukang",
    BAD_DEBT_EXPENSE: "Kerugian Piutang",
    CASH_DIFFERENCE_LOSS: "Selisih Kas",
    EMPLOYEE_MEAL_ALLOWANCE: "Pembayaran Uang Makan",
    EMPLOYEE_MEAL_ACCRUAL: "Hak Uang Makan Karyawan",
    EMPLOYEE_PAYROLL: "Gaji & Komisi Karyawan",
    EMPLOYEE_PAYROLL_PAYMENT: "Pembayaran Gaji",
    EMPLOYEE_ADVANCE: "Kasbon Karyawan",
    EMPLOYEE_ADVANCE_REPAYMENT: "Pengembalian Kasbon",
    MANUAL_ADJUSTMENT: "Koreksi",
    STOCK_LOSS: "Selisih / Barang Hilang",
    DAMAGED: "Barang Rusak",
    INTERNAL_USE: "Pemakaian Toko",
    OWNER_USE: "Pemakaian Sendiri",
    OTHER_OUT: "Pengeluaran Stok Lainnya",
  };

  return labels[String(category || "")] || String(category || "Lainnya").replace(/_/g, " ");
}

function makeDateLabel(dateKey: string) {
  return new Date(dateKey).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
  });
}

type TrendBucket = {
  date: string;
  label: string;
  revenue: number;
  gross_profit: number;
  thr_expense: number;
  profit_after_thr: number;
  expense: number;
  net_profit: number;
};

function ensureTrendBucket(map: Map<string, TrendBucket>, date: Date) {
  const key = formatDateKey(date);

  if (!map.has(key)) {
    map.set(key, {
      date: key,
      label: makeDateLabel(key),
      revenue: 0,
      gross_profit: 0,
      thr_expense: 0,
      profit_after_thr: 0,
      expense: 0,
      net_profit: 0,
    });
  }

  return map.get(key)!;
}

function getTopValues<T extends Record<string, any>>(
  rows: T[],
  key: keyof T,
  limit = 10,
) {
  return [...rows]
    .sort((a, b) => Number(b[key] || 0) - Number(a[key] || 0))
    .slice(0, limit);
}

type ProductPerformanceBucket = {
  product_id: number;
  product_name: string;
  sku: string;
  qty: number;
  revenue: number;
  hpp: number;
  gross_profit: number;
};

type ProductPerformanceMap = Map<number, ProductPerformanceBucket>;

type SaleItemPerformanceRow = {
  item: any;
  qty: number;
  revenue: number;
  hpp: number;
};

function isControlBoxText(value?: string | null) {
  return /control\s*box|controlbox|ctrl\s*box/i.test(String(value || ""));
}

function isControlBoxProduct(item: any) {
  return (
    String(item?.products?.pump_type || "").toUpperCase() === "CONTROL_BOX" ||
    isControlBoxText(item?.products?.name) ||
    isControlBoxText(item?.products?.product_name) ||
    isControlBoxText(item?.name)
  );
}

function isIncludedControlBoxPerformanceRow(row: SaleItemPerformanceRow) {
  return (
    isControlBoxProduct(row.item) &&
    Number(row.revenue || 0) <= 0 &&
    toNumber(row.item?.total_price ?? row.item?.total) <= 0
  );
}

function addProductPerformance(
  productMap: ProductPerformanceMap,
  item: any,
  qty: number,
  revenue: number,
  hpp: number,
) {
  const productId = Number(item.product_id || 0);

  if (productId <= 0) return;

  const existing = productMap.get(productId) || {
    product_id: productId,
    product_name:
      item.products?.name ||
      item.products?.product_name ||
      item.name ||
      "-",
    sku: item.products?.sku || item.sku || "-",
    qty: 0,
    revenue: 0,
    hpp: 0,
    gross_profit: 0,
  };

  existing.qty += Number(qty || 0);
  existing.revenue += Number(revenue || 0);
  existing.hpp += Number(hpp || 0);
  existing.gross_profit += Number(revenue || 0) - Number(hpp || 0);

  productMap.set(productId, existing);
}

function findIncludedControlBoxParentRow(
  rows: SaleItemPerformanceRow[],
  currentIndex: number,
) {
  const currentRow = rows[currentIndex];
  const currentGroupName = String(currentRow.item?.group_name || "").trim();

  const previousRows = rows.slice(0, currentIndex).reverse();

  if (currentGroupName) {
    const sameGroupParent = previousRows.find(
      (row) =>
        String(row.item?.group_name || "").trim() === currentGroupName &&
        !isIncludedControlBoxPerformanceRow(row),
    );

    if (sameGroupParent) {
      return sameGroupParent;
    }
  }

  return previousRows.find(
    (row) => !isIncludedControlBoxPerformanceRow(row),
  );
}

function addSaleItemRowsToProductPerformance(
  productMap: ProductPerformanceMap,
  rows: SaleItemPerformanceRow[],
) {
  rows.forEach((row, index) => {
    if (isIncludedControlBoxPerformanceRow(row)) {
      const parentRow = findIncludedControlBoxParentRow(rows, index);

      if (parentRow) {
        // Control Box bawaan pompa/paket bukan produk terpisah di report.
        // HPP-nya ditempel ke item induk supaya profit pompa/paket akurat.
        addProductPerformance(productMap, parentRow.item, 0, 0, row.hpp);
        return;
      }
    }

    addProductPerformance(
      productMap,
      row.item,
      row.qty,
      row.revenue,
      row.hpp,
    );
  });
}

export const getBusinessOverviewReport = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(req.query.period || "monthly");
    // Default hanya 12 rincian terbaru. Semua rincian tetap tersedia
    // bila halaman Pengeluaran/PDF memintanya secara eksplisit.
    const includeExpenseDetails = req.query.includeExpenseDetails === "1";

    const start = req.query.startDate
      ? String(req.query.startDate)
      : undefined;

    const end = req.query.endDate
      ? String(req.query.endDate)
      : undefined;

    const requestedYear = Number(req.query.year);
    if (
      period === "calendar_year" &&
      (!Number.isInteger(requestedYear) || requestedYear < 2020 || requestedYear > new Date().getFullYear())
    ) {
      return res.status(400).json({ message: "Tahun laporan tidak valid" });
    }

    const { startDate, endDate } = period === "calendar_year"
      ? getCalendarYearRange(requestedYear)
      : getDateRange(period, start, end);

    const { previousStartDate, previousEndDate } =
      getPreviousDateRange(
        startDate,
        endDate,
        period,
        Boolean(start && end),
      );
    const attendanceStartDate = toDateOnlyUtc(startDate);
    const attendanceEndExclusive = nextDateOnlyUtc(endDate);
    const previousAttendanceStartDate = toDateOnlyUtc(previousStartDate);
    const previousAttendanceEndExclusive = nextDateOnlyUtc(previousEndDate);

    const [
      sales,
      cashExpenses,
      financialExpenses,
      inventoryExpenses,
      payrollExpenses,
      mealAttendanceExpenses,
      financialAccounts,
      inventoryValuation,
      customerDebtAggregate,
      supplierDebtAggregate,
      openCashSessions,
    ] = await Promise.all([
      prisma.sales.findMany({
        where: {
          payment_status: {
            notIn: ["VOID", "CANCELLED"],
          },
          OR: [
            {
              created_at: {
                gte: startDate,
                lte: endDate,
              },
            },
            {
              settled_at: {
                gte: startDate,
                lte: endDate,
              },
            },
          ],
        },
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  products: true,
                  sale_items: {
                    include: {
                      product_units: true,
                      sale_item_batches: true,
                    },
                  },
                  exchange_return_item_batches: true,
                },
              },
              exchange_new_items: {
                include: {
                  products: true,
                  product_units: true,
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              products: true,
              product_units: true,
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                  returns: true,
                },
              },
            },
          },
        },
        orderBy: {
          created_at: "asc",
        },
      }),

      prisma.cash_entries.findMany({
        where: {
          entry_type: "OUT",
          affect_profit: true,
          category: { not: "EMPLOYEE_MEAL_ALLOWANCE" },
          created_at: {
            gte: startDate,
            lte: endDate,
          },
        },
        orderBy: {
          created_at: "desc",
        },
      }),

      prisma.financial_entries.findMany({
        where: {
          direction: "OUT",
          category: {
            in: [
              "OPERATIONAL_EXPENSE",
              "OWNER_WITHDRAWAL",
              "BAD_DEBT_EXPENSE",
              "CASH_DIFFERENCE_LOSS",
            ],
          },
          created_at: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          account: true,
        },
        orderBy: {
          created_at: "desc",
        },
      }),

      prisma.stock_adjustments.findMany({
        where: {
          direction: "OUT",
          impact_type: "INVENTORY_LOSS",
          created_at: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          products: {
            select: {
              id: true,
              name: true,
              sku: true,
              base_unit: true,
            },
          },
          users: {
            select: {
              name: true,
              username: true,
            },
          },
        },
        orderBy: {
          created_at: "desc",
        },
      }),

      (prisma as any).employee_payrolls.findMany({
        where: {
          status: { in: ["FINALIZED", "PAID"] },
          period: {
            period_end: { gte: attendanceStartDate, lt: attendanceEndExclusive },
          },
        },
        include: { employee: true, period: true },
        orderBy: { period: { period_end: "desc" } },
      }),

      (prisma as any).employee_attendances.findMany({
        where: {
          work_date: { gte: attendanceStartDate, lt: attendanceEndExclusive },
          meal_amount: { gt: 0 },
        },
        include: { employee: true },
        orderBy: [{ work_date: "desc" }, { id: "desc" }],
      }),

      prisma.financial_accounts.findMany({
        where: {
          code: {
            in: ["CASH_STORAGE", "BUSINESS_BANK"],
          },
        },
      }),

      loadInventoryValuationSnapshot(prisma),

      prisma.sales.aggregate({
        where: {
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            notIn: ["VOID", "CANCELLED", "RETURNED", "PAID"],
          },
        },
        _sum: {
          remaining_amount: true,
        },
      }),

      prisma.purchases.aggregate({
        where: {
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            notIn: ["PAID", "VOID", "CANCELLED"],
          },
        },
        _sum: {
          remaining_amount: true,
        },
      }),

      prisma.cash_sessions.findMany({
        where: {
          status: "OPEN",
        },
        include: {
          cash_entries: true,
        },
      }),
    ]);

    const [
      previousSales,
      previousCashExpenses,
      previousFinancialExpenses,
      previousInventoryExpenses,
      previousPayrollExpenses,
      previousMealAttendanceExpenses,
    ] = await Promise.all([
      prisma.sales.findMany({
        // Tahap 9B: periode pembanding hanya butuh angka finansial,
        // bukan semua kolom produk, user, dan detail pembayaran.
        where: {
          payment_status: { notIn: ["VOID", "CANCELLED"] },
          OR: [
            { created_at: { gte: previousStartDate, lte: previousEndDate } },
            { settled_at: { gte: previousStartDate, lte: previousEndDate } },
          ],
        },
        select: {
          id: true,
          grand_total: true,
          created_at: true,
          settled_at: true,
          payment_status: true,
          remaining_amount: true,
          cancelled_at: true,
          manual_hpp_amount: true,
          thr_expense_total: true,
          pass_through_total: true,
          is_legacy_debt: true,
          customer_payments: { select: { payment_amount: true } },
          returns: { select: { total_return: true } },
          sale_items: {
            select: {
              total_price: true,
              sale_item_batches: { select: { total_cost: true } },
              return_items: {
                select: {
                  return_item_batches: { select: { total_cost: true } },
                },
              },
            },
          },
          exchange_transactions: {
            select: {
              settlement_type: true,
              difference_amount: true,
              manual_difference: true,
              exchange_return_items: {
                select: {
                  qty: true,
                  exchange_return_item_batches: { select: { total_cost: true } },
                  sale_items: {
                    select: {
                      qty: true,
                      sale_item_batches: { select: { total_cost: true } },
                    },
                  },
                },
              },
              exchange_new_items: {
                select: {
                  exchange_new_item_batches: { select: { total_cost: true } },
                },
              },
            },
          },
        },
        orderBy: { created_at: "asc" },
      }),

      prisma.cash_entries.findMany({
        where: {
          entry_type: "OUT",
          affect_profit: true,
          category: { not: "EMPLOYEE_MEAL_ALLOWANCE" },
          created_at: {
            gte: previousStartDate,
            lte: previousEndDate,
          },
        },
      }),

      prisma.financial_entries.findMany({
        where: {
          direction: "OUT",
          category: {
            in: [
              "OPERATIONAL_EXPENSE",
              "OWNER_WITHDRAWAL",
              "BAD_DEBT_EXPENSE",
              "CASH_DIFFERENCE_LOSS",
            ],
          },
          created_at: {
            gte: previousStartDate,
            lte: previousEndDate,
          },
        },
      }),

      prisma.stock_adjustments.findMany({
        where: {
          direction: "OUT",
          impact_type: "INVENTORY_LOSS",
          created_at: {
            gte: previousStartDate,
            lte: previousEndDate,
          },
        },
        select: {
          total_cost: true,
        },
      }),

      (prisma as any).employee_payrolls.findMany({
        where: {
          status: { in: ["FINALIZED", "PAID"] },
          period: {
            period_end: {
              gte: previousAttendanceStartDate,
              lt: previousAttendanceEndExclusive,
            },
          },
        },
        select: { payroll_expense_amount: true },
      }),

      (prisma as any).employee_attendances.findMany({
        where: {
          work_date: {
            gte: previousAttendanceStartDate,
            lt: previousAttendanceEndExclusive,
          },
          meal_amount: { gt: 0 },
        },
        select: { meal_amount: true },
      }),
    ]);

    const previousSummary = summarizeBusinessPeriod({
      sales: previousSales,
      cashExpenses: previousCashExpenses,
      financialExpenses: previousFinancialExpenses,
      inventoryExpenses: previousInventoryExpenses,
      payrollExpenses: previousPayrollExpenses,
      mealAttendanceExpenses: previousMealAttendanceExpenses,
      startDate: previousStartDate,
      endDate: previousEndDate,
    });

    const trends = new Map<string, TrendBucket>();
    const productMap: ProductPerformanceMap = new Map();

    let transactionCount = 0;
    let realizedRevenue = 0;
    let realizedHpp = 0;
    let realizedGrossProfit = 0;
    let realizedThrExpense = 0;
    let realizedProfitAfterThr = 0;

    let allRevenue = 0;
    let allHpp = 0;
    let allGrossProfit = 0;
    let allThrExpense = 0;
    let allProfitAfterThr = 0;

    for (const sale of sales) {
      const financial = calculateSaleFinancialSummary(sale);
      const isCreatedInPeriod = isSaleCreatedWithinRange(
        sale,
        startDate,
        endDate,
      );

      const isRealized = isSaleRecognizedWithinRange(
        sale,
        startDate,
        endDate,
        financial,
      );

      if (isCreatedInPeriod) {
        allRevenue += financial.finalRevenue;
        allHpp += financial.finalHpp;
        allGrossProfit += financial.grossProfit;
        allThrExpense += financial.thrExpense;
        allProfitAfterThr += financial.profitAfterThr;
      }

      if (!isRealized) continue;

      transactionCount += 1;
      realizedRevenue += financial.finalRevenue;
      realizedHpp += financial.finalHpp;
      realizedGrossProfit += financial.grossProfit;
      realizedThrExpense += financial.thrExpense;
      realizedProfitAfterThr += financial.profitAfterThr;

      const recognitionDate =
        getSaleRecognitionDate(sale, financial);

      if (!recognitionDate) continue;

      const bucket = ensureTrendBucket(
        trends,
        recognitionDate,
      );

      bucket.revenue += financial.finalRevenue;
      bucket.gross_profit += financial.grossProfit;
      bucket.thr_expense += financial.thrExpense;
      bucket.profit_after_thr += financial.profitAfterThr;

      const exchangeReturnItems = sale.exchange_transactions.flatMap(
        (exchange) => exchange.exchange_return_items || [],
      );

      const saleItemPerformanceRows: SaleItemPerformanceRow[] =
        (sale.sale_items || [])
          .map((item) => {
            const soldQty = toNumber(item.qty);
            if (soldQty <= 0) return null;

            const returnedQty = (item.return_items || []).reduce(
              (sum, ret) => sum + toNumber(ret.qty),
              0,
            );

            const exchangedQty = exchangeReturnItems
              .filter((exchangeItem) => toNumber(exchangeItem.sale_item_id) === item.id)
              .reduce((sum, exchangeItem) => sum + toNumber(exchangeItem.qty), 0);

            const remainingQty = Math.max(
              0,
              soldQty - returnedQty - exchangedQty,
            );

            if (remainingQty <= 0) return null;

            const unitRevenue = toNumber(item.total_price) / soldQty;
            const itemRevenue = remainingQty * unitRevenue;

            const totalItemHpp = (item.sale_item_batches || []).reduce(
              (sum, batch) => sum + toNumber(batch.total_cost),
              0,
            );

            const itemHpp =
              soldQty > 0
                ? totalItemHpp * (remainingQty / soldQty)
                : totalItemHpp;

            return {
              item,
              qty: remainingQty,
              revenue: itemRevenue,
              hpp: itemHpp,
            };
          })
          .filter(Boolean) as SaleItemPerformanceRow[];

      addSaleItemRowsToProductPerformance(
        productMap,
        saleItemPerformanceRows,
      );

      for (const exchange of sale.exchange_transactions || []) {
        const exchangeNewItemRows: SaleItemPerformanceRow[] =
          (exchange.exchange_new_items || [])
            .map((item) => {
              const qty = toNumber(item.qty);
              if (qty <= 0) return null;

              const revenue = toNumber(item.total);
              const hpp = (item.exchange_new_item_batches || []).reduce(
                (sum, batch) => sum + toNumber(batch.total_cost),
                0,
              );

              return {
                item,
                qty,
                revenue,
                hpp,
              };
            })
            .filter(Boolean) as SaleItemPerformanceRow[];

        addSaleItemRowsToProductPerformance(
          productMap,
          exchangeNewItemRows,
        );
      }
    }

    const cashExpenseRows = cashExpenses.map((entry) => ({
      id: entry.id,
      source: "CASH_DRAWER",
      date: entry.created_at,
      category: entry.category || "OPERATIONAL_EXPENSE",
      category_label: getCategoryLabel(entry.category),
      description: entry.description || "-",
      amount: toNumber(entry.amount),
      payment_method: entry.payment_method || "CASH",
    }));

    const financialExpenseRows = financialExpenses.map((entry) => ({
      id: entry.id,
      source: entry.account?.code || "FINANCE",
      source_label:
        entry.account?.code === "BUSINESS_BANK"
          ? "Rekening Usaha"
          : "Kas Simpanan",
      date: entry.created_at,
      category: entry.category || "OPERATIONAL_EXPENSE",
      category_label: getCategoryLabel(entry.category),
      description: entry.description || "-",
      amount: toNumber(entry.amount),
      payment_method:
        entry.account?.code === "BUSINESS_BANK"
          ? "REKENING"
          : "KAS_SIMPANAN",
      reference_type: entry.reference_type || null,
      reference_id: entry.reference_id || null,
      product_name: null,
      product_sku: null,
      qty: null,
      unit: null,
      notes: null,
    }));

    const inventoryExpenseRows = inventoryExpenses.map((adjustment) => {
      const reason = String(adjustment.reason || "OTHER_OUT");
      const qty = Math.abs(toNumber(adjustment.difference));
      const productName = adjustment.products?.name || "Produk";
      const productSku = adjustment.products?.sku || "-";
      const unit = adjustment.products?.base_unit || "UNIT";
      const notes = String(adjustment.notes || "").trim();

      return {
        id: adjustment.id,
        source: "INVENTORY",
        source_label: "Persediaan / Non-Tunai",
        date: adjustment.created_at,
        category: reason,
        category_label: getCategoryLabel(reason),
        description: `${productName} - ${qty} ${unit}${
          notes ? ` | ${notes}` : ""
        }`,
        amount: toNumber(adjustment.total_cost),
        payment_method: "NON_TUNAI",
        reference_type: "STOCK_ADJUSTMENT",
        reference_id: adjustment.id,
        product_name: productName,
        product_sku: productSku,
        qty,
        unit,
        notes: notes || null,
      };
    });

    const payrollExpenseRows = payrollExpenses.map((payroll: any) => ({
      id: payroll.id,
      source: "PAYROLL",
      source_label: "Penggajian",
      date: payroll.period?.period_end || payroll.finalized_at || payroll.updated_at || payroll.created_at,
      category: "EMPLOYEE_PAYROLL",
      category_label: getCategoryLabel("EMPLOYEE_PAYROLL"),
      description: `${payroll.employee?.name || "Karyawan"} · ${String(payroll.period?.period_start || "").slice(0, 7)}`,
      amount: toNumber(payroll.payroll_expense_amount),
      payment_method: "ACCRUAL",
      reference_type: "EMPLOYEE_PAYROLL",
      reference_id: payroll.id,
      product_name: null,
      product_sku: null,
      qty: null,
      unit: null,
      notes: payroll.notes || null,
    }));

    const mealAccrualExpenseRows = mealAttendanceExpenses.map((attendance: any) => ({
      id: attendance.id,
      source: "EMPLOYEE_MEAL_ACCRUAL",
      source_label: "Hak Uang Makan",
      date: attendance.work_date,
      category: "EMPLOYEE_MEAL_ACCRUAL",
      category_label: getCategoryLabel("EMPLOYEE_MEAL_ACCRUAL"),
      description: `${attendance.employee?.name || "Karyawan"} · ${String(attendance.work_date || "").slice(0, 10)}`,
      amount: toNumber(attendance.meal_amount),
      payment_method: "ACCRUAL",
      reference_type: "EMPLOYEE_ATTENDANCE",
      reference_id: attendance.id,
      product_name: null,
      product_sku: null,
      qty: null,
      unit: null,
      notes: attendance.notes || null,
    }));

    const normalizedCashExpenseRows = cashExpenseRows.map((entry) => ({
      ...entry,
      source_label: "Kas Laci",
      reference_type: null,
      reference_id: null,
      product_name: null,
      product_sku: null,
      qty: null,
      unit: null,
      notes: null,
    }));

    const expenseRows = [
      ...normalizedCashExpenseRows,
      ...financialExpenseRows,
      ...inventoryExpenseRows,
      ...payrollExpenseRows,
      ...mealAccrualExpenseRows,
    ].sort(
      (a, b) =>
        new Date(b.date || new Date()).getTime() -
        new Date(a.date || new Date()).getTime(),
    );

    const totalExpense = expenseRows.reduce(
      (sum, entry) => sum + entry.amount,
      0,
    );

    for (const expense of expenseRows) {
      const bucket = ensureTrendBucket(
        trends,
        new Date(expense.date || new Date()),
      );

      bucket.expense += expense.amount;
    }

    const trendRows = Array.from(trends.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => ({
        ...row,
        profit_after_thr: row.gross_profit - row.thr_expense,
        net_profit: row.gross_profit - row.thr_expense - row.expense,
      }));

    const expenseBreakdownMap = new Map<
      string,
      {
        category: string;
        label: string;
        amount: number;
      }
    >();

    for (const expense of expenseRows) {
      const key = expense.category;
      const existing = expenseBreakdownMap.get(key) || {
        category: key,
        label: expense.category_label,
        amount: 0,
      };

      existing.amount += expense.amount;
      expenseBreakdownMap.set(key, existing);
    }

    // Product Value dan Business Composition memakai satu sumber resmi:
    // nilai batch FIFO aktif dari inventoryValuation.service.ts.
    // Stok tanpa batch tidak dimasukkan diam-diam dan akan muncul sebagai
    // temuan rekonsiliasi pada Product Page / Bubiq Health Check.
    const stockValue = inventoryValuation.total_fifo_value;

    const cashStorage = financialAccounts.find(
      (account) => account.code === "CASH_STORAGE",
    );

    const businessBank = financialAccounts.find(
      (account) => account.code === "BUSINESS_BANK",
    );

    const cashDrawer = openCashSessions.reduce((sum, session) => {
      const opening = toNumber(session.opening_cash);

      const movement = (session.cash_entries || []).reduce((acc, entry) => {
        if (!entry.affect_cash) return acc;

        const amount = toNumber(entry.amount);

        return entry.entry_type === "IN"
          ? acc + amount
          : acc - amount;
      }, 0);

      return sum + opening + movement;
    }, 0);

    const cashStorageBalance = toNumber(cashStorage?.balance);
    const businessBankBalance = toNumber(businessBank?.balance);
    const customerDebt = toNumber(customerDebtAggregate._sum.remaining_amount);
    const supplierDebt = toNumber(supplierDebtAggregate._sum.remaining_amount);

    const netBusinessValue =
      cashDrawer +
      cashStorageBalance +
      businessBankBalance +
      stockValue +
      customerDebt -
      supplierDebt;

    const productPerformance = Array.from(productMap.values()).map((product) => ({
      ...product,
      average_price:
        product.qty > 0
          ? product.revenue / product.qty
          : 0,
      margin_percent:
        product.revenue > 0
          ? (product.gross_profit / product.revenue) * 100
          : 0,
    }));

    const topProductsByProfit = getTopValues(
      productPerformance,
      "gross_profit",
      10,
    );

    const topProductsByRevenue = getTopValues(
      productPerformance,
      "revenue",
      10,
    );

    const topProductsByQty = getTopValues(
      productPerformance,
      "qty",
      10,
    );

    const netProfit = realizedProfitAfterThr - totalExpense;

    return res.json({
      period,
      range: {
        start_date: startDate,
        end_date: endDate,
      },
      summary: {
        transaction_count: transactionCount,
        revenue_paid: realizedRevenue,
        revenue_all: allRevenue,
        hpp_paid: realizedHpp,
        hpp_all: allHpp,
        gross_profit: realizedGrossProfit,
        gross_profit_all: allGrossProfit,
        thr_expense: realizedThrExpense,
        thr_expense_all: allThrExpense,
        profit_after_thr: realizedProfitAfterThr,
        profit_after_thr_all: allProfitAfterThr,
        expense: totalExpense,
        net_profit: netProfit,
        average_transaction:
          transactionCount > 0
            ? realizedRevenue / transactionCount
            : 0,
        is_profit_positive: netProfit >= 0,
      },
      comparison: {
        previous_range: {
          start_date: previousStartDate,
          end_date: previousEndDate,
        },
        current: {
          revenue_paid: realizedRevenue,
          gross_profit: realizedGrossProfit,
          thr_expense: realizedThrExpense,
          profit_after_thr: realizedProfitAfterThr,
          net_profit: netProfit,
        },
        previous: {
          revenue_paid: previousSummary.revenue_paid,
          gross_profit: previousSummary.gross_profit,
          thr_expense: previousSummary.thr_expense,
          profit_after_thr: previousSummary.profit_after_thr,
          net_profit: previousSummary.net_profit,
        },
        revenue_percent: calculateComparisonPercent(
          realizedRevenue,
          previousSummary.revenue_paid,
        ),
        gross_profit_percent: calculateComparisonPercent(
          realizedGrossProfit,
          previousSummary.gross_profit,
        ),
        profit_after_thr_percent: calculateComparisonPercent(
          realizedProfitAfterThr,
          previousSummary.profit_after_thr,
        ),
        net_profit_percent: calculateComparisonPercent(
          netProfit,
          previousSummary.net_profit,
        ),
      },
      // Posisi finansial adalah saldo LIVE, bukan rekonstruksi pada akhir tahun pilihan.
      position_as_of: new Date().toISOString(),
      business_position: {
        cash_drawer: cashDrawer,
        cash_storage: cashStorageBalance,
        business_bank: businessBankBalance,
        stock_value: stockValue,
        customer_debt: customerDebt,
        supplier_debt: supplierDebt,
        net_business_value: netBusinessValue,
        is_business_value_positive: netBusinessValue >= 0,
      },
      trends: trendRows,
      expense_breakdown: getTopValues(
        Array.from(expenseBreakdownMap.values()),
        "amount",
        8,
      ),
      product_performance: {
        top_by_profit: topProductsByProfit,
        top_by_revenue: topProductsByRevenue,
        top_by_qty: topProductsByQty,
      },
      recent_expenses: expenseRows.slice(0, 12),
      expense_count: expenseRows.length,
      ...(includeExpenseDetails ? { expense_details: expenseRows } : {}),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch business overview report",
    });
  }
};


export const getSalesReport = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(
      req.query.period || "daily"
    );

    const start = req.query.startDate
      ? String(req.query.startDate)
      : undefined;

    const end = req.query.endDate
      ? String(req.query.endDate)
      : undefined;

    const { startDate, endDate } =
      getDateRange(period, start, end);

    const sales = await prisma.sales.findMany({
      where: {
        payment_status: {
          notIn: ["VOID", "CANCELLED"],
        },
        OR: [
          {
            created_at: {
              gte: startDate,
              lte: endDate,
            },
          },
          {
            settled_at: {
              gte: startDate,
              lte: endDate,
            },
          },
        ],
      },
      include: {
        customer_payments: true,
        returns: true,
        exchange_transactions: {
          include: {
            exchange_return_items: {
              include: {
                products: true,
                sale_items: {
                  include: {
                    product_units: true,
                    sale_item_batches: true,
                  },
                },
                exchange_return_item_batches: true,
              },
            },
            exchange_new_items: {
              include: {
                products: true,
                product_units: true,
                exchange_new_item_batches: true,
              },
            },
          },
        },
        sale_items: {
          include: {
            products: true,
            product_units: true,
            sale_item_batches: true,
            return_items: {
              include: {
                return_item_batches: true,
                returns: true,
              },
            },
          },
        },
      },

      orderBy: {
        created_at: "desc",
      },
    });

    const rows = sales
      .map((sale) => {
        const financial =
          calculateSaleFinancialSummary(sale);

        const isRealized = isSaleRecognizedWithinRange(
          sale,
          startDate,
          endDate,
          financial,
        );

        if (!isRealized) {
          return null;
        }

        const recognitionDate =
          getSaleRecognitionDate(sale, financial);

      return {
        id: sale.id,
        date: recognitionDate || sale.created_at,
        invoice_number: sale.invoice_number,
        customer_name: sale.customer_name || "Umum",
        payment_method: sale.payment_method || "-",

        original_sales: financial.originalRevenue,
        return_amount: financial.returnRevenue,
        exchange_adjustment: financial.exchangeAdjustment,
        net_sales: financial.finalRevenue,

        discount: Number(sale.discount || 0),

        hpp: financial.finalHpp,
        gross_profit: financial.grossProfit,
        thr_expense: financial.thrExpense,
        profit_after_thr: financial.profitAfterThr,

        total_paid: financial.totalPaid,
        remaining_debt: financial.remainingDebt,

        is_realized: isRealized,
        realized_sales: isRealized ? financial.finalRevenue : 0,
        realized_hpp: isRealized ? financial.finalHpp : 0,
        realized_gross_profit: isRealized ? financial.grossProfit : 0,
        realized_thr_expense: isRealized ? financial.thrExpense : 0,
        realized_profit_after_thr: isRealized ? financial.profitAfterThr : 0,

        potential_sales: !isRealized ? financial.finalRevenue : 0,
        potential_hpp: !isRealized ? financial.finalHpp : 0,
        potential_gross_profit: !isRealized ? financial.grossProfit : 0,
        potential_thr_expense: !isRealized ? financial.thrExpense : 0,
        potential_profit_after_thr: !isRealized ? financial.profitAfterThr : 0,

        exchanges: sale.exchange_transactions.map((exchange) => ({
          id: exchange.id,
          exchange_number: exchange.exchange_number,
          settlement_type: exchange.settlement_type,
          difference_amount: Number(exchange.difference_amount || 0),
          
          pricing_mode: exchange.pricing_mode,
          manual_difference: Number(
            exchange.manual_difference || 0
          ),

          suggested_difference: Number(
            exchange.suggested_difference || 0
          ),
          
          payment_method: exchange.payment_method || null,
          refund_method: exchange.refund_method || null,

          old_items: exchange.exchange_return_items.map((item) => ({
            id: item.id,
            product_name: item.products?.name || "-",
            qty: Number(item.qty || 0),
            unit: item.sale_items?.product_units?.unit_name || "-",
            unit_price: Number(item.unit_price || 0),
            total: Number(item.total || 0),
          })),

          new_items: exchange.exchange_new_items.map((item) => ({
            id: item.id,
            product_name: item.products?.name || "-",
            qty: Number(item.qty || 0),
            unit: item.product_units?.unit_name || "-",
            unit_price: Number(item.unit_price || 0),
            total: Number(item.total || 0),
          })),
        })),

          items: sale.sale_items
            .map((item) => {
              const returnedQty = item.return_items.reduce(
                (sum, ret) => sum + Number(ret.qty || 0),
                0
              );

              const remainingQty =
                Number(item.qty || 0) - returnedQty;

              if (remainingQty <= 0) {
                return null;
              }

              const unitPrice =
                Number(item.total_price || 0) /
                Number(item.qty || 1);

              return {
                id: item.id,
                product_name: item.products?.name || "-",
                sku: item.products?.sku || "-",
                qty: remainingQty,
                unit: item.product_units?.unit_name || "-",
                unit_price: unitPrice,
                total_price: remainingQty * unitPrice,
                group_name: item.group_name || null,
                returned_qty: returnedQty,
                returned_amount: Number(item.total_price || 0) - remainingQty * unitPrice,
              };
            })
            .filter(Boolean),
        };
      })
      .filter(Boolean);

    res.json({
      period,
      rows,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        "Failed to fetch sales report",
    });
  }
};

export const getExpenseReport = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(req.query.period || "daily");

    const start = req.query.startDate
      ? String(req.query.startDate)
      : undefined;

    const end = req.query.endDate
      ? String(req.query.endDate)
      : undefined;

    const { startDate, endDate } =
      getDateRange(period, start, end);

    const attendanceStartDate = toDateOnlyUtc(startDate);
    const attendanceEndExclusive = nextDateOnlyUtc(endDate);

    const [cashExpenses, financialExpenses, inventoryExpenses, payrollExpenses, mealAttendanceExpenses] =
      await Promise.all([
        prisma.cash_entries.findMany({
          where: {
            entry_type: "OUT",
            created_at: {
              gte: startDate,
              lte: endDate,
            },
          },
          orderBy: {
            created_at: "desc",
          },
        }),

        prisma.financial_entries.findMany({
          where: {
            direction: "OUT",
            created_at: {
              gte: startDate,
              lte: endDate,
            },
          },
          include: {
            account: true,
          },
          orderBy: {
            created_at: "desc",
          },
        }),

        prisma.stock_adjustments.findMany({
          where: {
            direction: "OUT",
            impact_type: "INVENTORY_LOSS",
            created_at: {
              gte: startDate,
              lte: endDate,
            },
          },
          include: {
            products: {
              select: {
                name: true,
                sku: true,
                base_unit: true,
              },
            },
          },
          orderBy: {
            created_at: "desc",
          },
        }),

        (prisma as any).employee_payrolls.findMany({
          where: {
            status: { in: ["FINALIZED", "PAID"] },
            period: {
              period_end: { gte: attendanceStartDate, lt: attendanceEndExclusive },
            },
          },
          include: { employee: true, period: true },
          orderBy: { period: { period_end: "desc" } },
        }),

        (prisma as any).employee_attendances.findMany({
          where: {
            work_date: { gte: attendanceStartDate, lt: attendanceEndExclusive },
            meal_amount: { gt: 0 },
          },
          include: { employee: true },
          orderBy: [{ work_date: "desc" }, { id: "desc" }],
        }),
      ]);

    const items = [
      ...cashExpenses.map((expense) => ({
        id: expense.id,
        source: "CASH_DRAWER",
        source_label: "Kas Laci",
        date: expense.created_at,
        category: expense.category || "OPERATIONAL_EXPENSE",
        category_label: getCategoryLabel(expense.category),
        description: expense.description || "-",
        payment_method: expense.payment_method || "CASH",
        amount: toNumber(expense.amount),
        affect_profit:
          String(expense.category || "") === "EMPLOYEE_MEAL_ALLOWANCE"
            ? false
            : Boolean(expense.affect_profit),
        affect_cash: expense.affect_cash !== false,
      })),

      ...financialExpenses.map((expense) => ({
        id: expense.id,
        source: expense.account?.code || "FINANCE",
        source_label:
          expense.account?.code === "BUSINESS_BANK"
            ? "Rekening Usaha"
            : "Kas Simpanan",
        date: expense.created_at,
        category: expense.category || "OPERATIONAL_EXPENSE",
        category_label: getCategoryLabel(expense.category),
        description: expense.description || "-",
        payment_method:
          expense.account?.code === "BUSINESS_BANK"
            ? "REKENING"
            : "KAS_SIMPANAN",
        amount: toNumber(expense.amount),
        affect_profit: [
          "OPERATIONAL_EXPENSE",
          "OWNER_WITHDRAWAL",
          "BAD_DEBT_EXPENSE",
          "CASH_DIFFERENCE_LOSS",
        ].includes(String(expense.category || "")),
        affect_cash: true,
      })),

      ...payrollExpenses.map((payroll: any) => ({
        id: payroll.id,
        source: "PAYROLL",
        source_label: "Penggajian",
        date: payroll.period?.period_end || payroll.finalized_at || payroll.updated_at || payroll.created_at,
        category: "EMPLOYEE_PAYROLL",
        category_label: getCategoryLabel("EMPLOYEE_PAYROLL"),
        description: `${payroll.employee?.name || "Karyawan"} · ${String(payroll.period?.period_start || "").slice(0, 7)}`,
        payment_method: "ACCRUAL",
        amount: toNumber(payroll.payroll_expense_amount),
        affect_profit: true,
        affect_cash: false,
      })),

      ...mealAttendanceExpenses.map((attendance: any) => ({
        id: attendance.id,
        source: "EMPLOYEE_MEAL_ACCRUAL",
        source_label: "Hak Uang Makan",
        date: attendance.work_date,
        category: "EMPLOYEE_MEAL_ACCRUAL",
        category_label: getCategoryLabel("EMPLOYEE_MEAL_ACCRUAL"),
        description: `${attendance.employee?.name || "Karyawan"} · ${String(attendance.work_date || "").slice(0, 10)}`,
        payment_method: "ACCRUAL",
        amount: toNumber(attendance.meal_amount),
        affect_profit: true,
        affect_cash: false,
      })),

      ...inventoryExpenses.map((adjustment) => {
        const qty = Math.abs(toNumber(adjustment.difference));
        const unit = adjustment.products?.base_unit || "UNIT";
        const productName = adjustment.products?.name || "Produk";
        const notes = String(adjustment.notes || "").trim();

        return {
          id: adjustment.id,
          source: "INVENTORY",
          source_label: "Persediaan / Non-Tunai",
          date: adjustment.created_at,
          category: adjustment.reason || "OTHER_OUT",
          category_label: getCategoryLabel(adjustment.reason),
          description: `${productName} - ${qty} ${unit}${
            notes ? ` | ${notes}` : ""
          }`,
          payment_method: "NON_TUNAI",
          amount: toNumber(adjustment.total_cost),
          affect_profit: true,
          affect_cash: false,
        };
      }),
    ].sort(
      (a, b) =>
        new Date(b.date || new Date()).getTime() -
        new Date(a.date || new Date()).getTime(),
    );

    const grouped = new Map<string, any>();

    for (const expense of items) {
      const dateKey = new Date(expense.date || new Date())
        .toISOString()
        .slice(0, 10);

      if (!grouped.has(dateKey)) {
        grouped.set(dateKey, {
          date: dateKey,
          total_cash_out: 0,
          total_financial_out: 0,
          total_non_cash_expense: 0,
          operational_expense: 0,
          non_operational_expense: 0,
          items: [],
        });
      }

      const row = grouped.get(dateKey);

      if (expense.source === "CASH_DRAWER" && expense.affect_cash) {
        row.total_cash_out += expense.amount;
      } else if (expense.source === "INVENTORY") {
        row.total_non_cash_expense += expense.amount;
      } else if (expense.affect_cash) {
        row.total_financial_out += expense.amount;
      }

      if (expense.affect_profit) {
        row.operational_expense += expense.amount;
      } else {
        row.non_operational_expense += expense.amount;
      }

      row.items.push(expense);
    }

    const rows = Array.from(grouped.values());

    const total_expense = rows.reduce(
      (sum, row) => sum + row.operational_expense,
      0,
    );

    const total_cash_out = rows.reduce(
      (sum, row) => sum + row.total_cash_out,
      0,
    );

    const total_financial_out = rows.reduce(
      (sum, row) => sum + row.total_financial_out,
      0,
    );

    const total_non_cash_expense = rows.reduce(
      (sum, row) => sum + row.total_non_cash_expense,
      0,
    );

    res.json({
      period,
      total_expense,
      total_cash_out,
      total_financial_out,
      total_non_cash_expense,
      rows,
      items,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch expense report",
    });
  }
};