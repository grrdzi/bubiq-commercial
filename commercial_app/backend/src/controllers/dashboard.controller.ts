import { Request, Response } from 'express';
import {
  calculateSaleFinancialSummary,
  getSaleRecognitionDate,
  isSaleFinanciallyRealized,
} from "../services/saleFinancial.service";
import prisma from '../config/prisma';

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;


const paidMethods = [
  'CASH',
  'TRANSFER',
  'QRIS',
  'DEBIT',
];

const POSTED_THR_STATUSES = ['EARNED', 'REVERSED'];

const profitAffectingFinanceCategories = [
  'OPERATIONAL_EXPENSE',
  'OWNER_WITHDRAWAL',
];

function getJakartaRange(period: string) {
  const now = new Date();
  const jakartaNow = new Date(now.getTime() + JAKARTA_OFFSET_MS);

  const start = new Date(jakartaNow);
  start.setUTCHours(0, 0, 0, 0);

  if (period === '7days') {
    start.setUTCDate(start.getUTCDate() - 6);
  }

  if (period === 'month') {
    start.setUTCDate(1);
  }

  if (period === "30days") {
    start.setUTCDate(start.getUTCDate() - 29);
  }

  if (period === "lastMonth") {
    start.setUTCMonth(start.getUTCMonth() - 1, 1);

    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);

    return {
      startDate: new Date(start.getTime() - JAKARTA_OFFSET_MS),
      endDate: new Date(end.getTime() - JAKARTA_OFFSET_MS),
    };
  }

  if (period === "3months") {
    start.setUTCMonth(start.getUTCMonth() - 3);
  }

  if (period === "6months") {
    start.setUTCMonth(start.getUTCMonth() - 6);
  }

  if (period === "1year") {
    start.setUTCFullYear(start.getUTCFullYear() - 1);
  }

  if (period === "ytd") {
    start.setUTCMonth(0, 1);
  }

  const end = new Date(jakartaNow);
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() + 1);

  return {
    startDate: new Date(start.getTime() - JAKARTA_OFFSET_MS),
    endDate: new Date(end.getTime() - JAKARTA_OFFSET_MS),
  };
}

function getPreviousRange(period: string) {
  const { startDate, endDate } = getJakartaRange(period);
  const durationMs = endDate.getTime() - startDate.getTime();

  if (period === "today") {
    const previousStart = new Date(startDate);
    previousStart.setDate(previousStart.getDate() - 1);

    return {
      startDate: previousStart,
      endDate: startDate,
    };
  }

  if (period === "month") {
    const previousStart = new Date(startDate);
    previousStart.setMonth(previousStart.getMonth() - 1);

    return {
      startDate: previousStart,
      endDate: startDate,
    };
  }

  if (period === "lastMonth") {
    const previousStart = new Date(startDate);
    previousStart.setMonth(previousStart.getMonth() - 1);

    return {
      startDate: previousStart,
      endDate: startDate,
    };
  }

  if (period === "ytd") {
    const previousStart = new Date(startDate);
    previousStart.setFullYear(previousStart.getFullYear() - 1);

    const previousEnd = new Date(endDate);
    previousEnd.setFullYear(previousEnd.getFullYear() - 1);

    return {
      startDate: previousStart,
      endDate: previousEnd,
    };
  }

  return {
    startDate: new Date(startDate.getTime() - durationMs),
    endDate: startDate,
  };
}

function formatJakartaDate(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function dateRangeWhere(startDate: Date, endDate?: Date) {
  return endDate
    ? {
        gte: startDate,
        lt: endDate,
      }
    : {
        gte: startDate,
      };
}

function completedSalesWhere(startDate: Date, endDate?: Date) {
  const range = dateRangeWhere(startDate, endDate);

  return {
    payment_status: {
      notIn: ["VOID", "CANCELLED", "RETURNED"],
    },

    remaining_amount: {
      lte: 0,
    },

    OR: [
      {
        settled_at: range,
      },
      {
        settled_at: null,
        created_at: range,
      },
    ],
  };
}

function validSalesWhere(startDate: Date, endDate?: Date) {
  const range = dateRangeWhere(startDate, endDate);

  return {
    payment_status: {
      notIn: ["VOID", "CANCELLED"],
    },

    OR: [
      {
        remaining_amount: {
          gt: 0,
        },
        created_at: range,
      },
      {
        remaining_amount: {
          lte: 0,
        },
        settled_at: range,
      },
      {
        remaining_amount: {
          lte: 0,
        },
        settled_at: null,
        created_at: range,
      },
    ],
  };
}

function calculateTrend(current: number, previous: number) {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }

  return Number(
    (((current - previous) / previous) * 100).toFixed(1)
  );
}

export const getDashboardSummary = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(req.query.period || "today");

    const {
      startDate: periodStart,
      endDate: periodEnd,
    } = getJakartaRange(period);

    const debtSalesInPeriod =
      await prisma.sales.findMany({
        where: {
          created_at: {
            gte: periodStart,
            lt: periodEnd,
          },
          payment_status: {
            notIn: ["VOID", "CANCELLED", "RETURNED"],
          },
        },
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    let debtIncrease = 0;

    for (const sale of debtSalesInPeriod) {
      const financial =
        calculateSaleFinancialSummary(sale);

      if (financial.remainingDebt > 0) {
        debtIncrease += financial.remainingDebt;
      }
    }

    const debtPaymentsInPeriod =
      await prisma.customer_payments.aggregate({
        _sum: {
          payment_amount: true,
        },
        where: {
          payment_date: {
            gte: periodStart,
            lt: periodEnd,
          },
          sales: {
            payment_status: {
              notIn: ["VOID", "CANCELLED", "RETURNED"],
            },
          },
        },
      });

    const debtDecrease =
      Number(debtPaymentsInPeriod._sum.payment_amount || 0);

    const {
      startDate: previousStart,
      endDate: previousEnd,
    } = getPreviousRange(period);

    const {
      startDate: today,
      endDate: tomorrow,
    } = getJakartaRange("today");

    const {
      startDate: startMonth,
    } = getJakartaRange("month");

    const next7Days = new Date(today);
    next7Days.setDate(next7Days.getDate() + 7);

    const completedSalesToday =
      await prisma.sales.findMany({
        where: completedSalesWhere(periodStart, periodEnd),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    let salesTodayAmount = 0;

    for (const sale of completedSalesToday) {
      const financial = calculateSaleFinancialSummary(sale);

      // completedSalesWhere() sudah memastikan transaksi lunas dan memakai
      // settled_at sebagai tanggal revenue. Jangan skip DEBT lama hanya
      // karena helper financial membaca status historisnya sebagai piutang.
      salesTodayAmount += financial.finalRevenue;
    }

    // Saldo THR pada kartu Dashboard adalah posisi saat ini dan tidak
    // mengikuti filter periode. Aktivitas periodenya tersedia melalui
    // thr_expense_today / monthly_thr_expense.
    const [thrReserve, thrCashReserveAccount] = await Promise.all([
      prisma.customer_thr_transactions.aggregate({
        where: {
          status: {
            in: ["EARNED", "REVERSED"],
          },
        },
        _sum: {
          amount: true,
          qty: true,
        },
      }),
      prisma.financial_accounts.findUnique({
        where: {
          code: "THR_CASH_RESERVE",
        },
        select: {
          balance: true,
        },
      }),
    ]);

    const thrReserveAmount = Math.max(
      Number(thrReserve._sum.amount || 0),
      0,
    );
    const thrCashReserveAmount = Math.max(
      Number(thrCashReserveAccount?.balance || 0),
      0,
    );
    const thrUnfundedAmount = Math.max(
      thrReserveAmount - thrCashReserveAmount,
      0,
    );
      
    const returnsToday =
      await prisma.returns.aggregate({
        _sum: {
          total_return: true,
        },
        _count: {
          id: true,
        },
        where: {
          created_at: {
            gte: periodStart,
            lt: periodEnd,
          },
        },
      });

    const soldItemsToday =
      await prisma.sale_items.count({
        where: {
          sales: validSalesWhere(periodStart, periodEnd),
        },
      });

    const validSalesToday =
      await prisma.sales.findMany({
        where: validSalesWhere(periodStart, periodEnd),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    let grossProfit = 0;
    let thrExpenseToday = 0;
    let profitAfterThrToday = 0;
    let potentialSalesToday = 0;
    let potentialGrossProfitToday = 0;
    let potentialThrExpenseToday = 0;
    let potentialProfitAfterThrToday = 0;

    for (const sale of validSalesToday) {
      const financial =
        calculateSaleFinancialSummary(sale);

      if (isSaleFinanciallyRealized(sale, financial)) {
        grossProfit += financial.grossProfit;
        thrExpenseToday += financial.thrExpense;
        profitAfterThrToday += financial.profitAfterThr;
      } else {
        potentialSalesToday += financial.finalRevenue;
        potentialGrossProfitToday += financial.grossProfit;
        potentialThrExpenseToday += financial.thrExpense;
        potentialProfitAfterThrToday += financial.profitAfterThr;
      }
    }

    const previousValidSales =
      await prisma.sales.findMany({
        where: validSalesWhere(previousStart, previousEnd),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    let previousSalesAmount = 0;
    let previousGrossProfit = 0;
    let previousProfitAfterThr = 0;

    for (const sale of previousValidSales) {
      const financial = calculateSaleFinancialSummary(sale);

      if (isSaleFinanciallyRealized(sale, financial)) {
        previousSalesAmount += financial.finalRevenue;
        previousGrossProfit += financial.grossProfit;
        previousProfitAfterThr += financial.profitAfterThr;
      }
    }

    const validMonthlySales =
      await prisma.sales.findMany({
        where: validSalesWhere(startMonth),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    let monthlyGrossProfit = 0;
    let monthlyThrExpense = 0;
    let monthlyProfitAfterThr = 0;
    let monthlyPotentialSales = 0;
    let monthlyPotentialGrossProfit = 0;
    let monthlyPotentialThrExpense = 0;
    let monthlyPotentialProfitAfterThr = 0;

    for (const sale of validMonthlySales) {
      const financial =
        calculateSaleFinancialSummary(sale);

      if (isSaleFinanciallyRealized(sale, financial)) {
        monthlyGrossProfit += financial.grossProfit;
        monthlyThrExpense += financial.thrExpense;
        monthlyProfitAfterThr += financial.profitAfterThr;
      } else {
        monthlyPotentialSales += financial.finalRevenue;
        monthlyPotentialGrossProfit += financial.grossProfit;
        monthlyPotentialThrExpense += financial.thrExpense;
        monthlyPotentialProfitAfterThr += financial.profitAfterThr;
      }
    }

    const [
      operationalExpenseToday,
      financialExpenseToday,
      previousOperationalExpense,
      previousFinancialExpense,
      monthlyOperationalExpense,
      monthlyFinancialExpense,
    ] = await Promise.all([
      prisma.cash_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          entry_type: 'OUT',
          category: {
            in: ['OPERATIONAL_EXPENSE', 'BAD_DEBT_EXPENSE'],
          },
          affect_profit: true,
          affect_cash: {
            not: false,
          },
          created_at: {
            gte: periodStart,
            lt: periodEnd,
          },
        },
      }),

      prisma.financial_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          direction: 'OUT',
          category: {
            in: profitAffectingFinanceCategories,
          },
          created_at: {
            gte: periodStart,
            lt: periodEnd,
          },
        },
      }),

      prisma.cash_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          entry_type: "OUT",
          category: {
            in: ["OPERATIONAL_EXPENSE", "BAD_DEBT_EXPENSE"],
          },
          affect_profit: true,
          affect_cash: {
            not: false,
          },
          created_at: {
            gte: previousStart,
            lt: previousEnd,
          },
        },
      }),

      prisma.financial_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          direction: 'OUT',
          category: {
            in: profitAffectingFinanceCategories,
          },
          created_at: {
            gte: previousStart,
            lt: previousEnd,
          },
        },
      }),

      prisma.cash_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          entry_type: 'OUT',
          category: {
            in: ['OPERATIONAL_EXPENSE', 'BAD_DEBT_EXPENSE'],
          },
          affect_profit: true,
          created_at: {
            gte: startMonth,
          },
        },
      }),

      prisma.financial_entries.aggregate({
        _sum: {
          amount: true,
        },
        where: {
          direction: 'OUT',
          category: {
            in: profitAffectingFinanceCategories,
          },
          created_at: {
            gte: startMonth,
          },
        },
      }),
    ]);

    const previousOperationalExpenseAmount =
      Number(previousOperationalExpense._sum.amount || 0) +
      Number(previousFinancialExpense._sum.amount || 0);

    const monthlyStockLossMovements =
      await prisma.stock_movements.findMany({
        where: {
          movement_type: 'ADJUSTMENT_OUT',
          created_at: {
            gte: startMonth,
          },
        },
        include: {
          products: true,
        },
      });

    const monthlyStockLoss =
      monthlyStockLossMovements.reduce(
        (sum, movement) =>
          sum +
          Number(movement.qty || 0) *
            Number(movement.products.cost_price || 0),
        0
      );

    const monthlyOperationalExpenseAmount =
      Number(monthlyOperationalExpense._sum.amount || 0) +
      Number(monthlyFinancialExpense._sum.amount || 0);

    const monthlyNetProfit =
      monthlyProfitAfterThr -
      monthlyOperationalExpenseAmount -
      monthlyStockLoss;

    const operationalExpenseAmount =
      Number(operationalExpenseToday._sum.amount || 0) +
      Number(financialExpenseToday._sum.amount || 0);

    const netProfitToday =
      profitAfterThrToday -
      operationalExpenseAmount;

    const jakartaTodayKey = formatJakartaDate(new Date());

    const todayCashSession =
      await prisma.cash_sessions.findFirst({
        where: {
          session_date: new Date(jakartaTodayKey),
        },
        include: {
          cash_entries: true,
        },
      });

    let openingCash = 0;
    let cashSales = 0;
    let customerPaymentCash = 0;
    let operationalExpense = 0;
    let nonOperationalOut = 0;
    let expectedCash = 0;
    let totalCashOutToday = 0;

    if (todayCashSession) {
      const totalCashInToday =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'IN' &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      totalCashOutToday =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'OUT' &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      openingCash =
        Number(todayCashSession.opening_cash || 0);

      cashSales =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'IN' &&
              ['SALES', 'EXCHANGE_ADD'].includes(entry.category) &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      customerPaymentCash =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'IN' &&
              ['CUSTOMER_PAYMENT', 'SALE_SETTLEMENT'].includes(entry.category) &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      operationalExpense =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'OUT' &&
              entry.category === 'OPERATIONAL_EXPENSE' &&
              entry.affect_profit &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      nonOperationalOut =
        todayCashSession.cash_entries
          .filter(
            (entry) =>
              entry.entry_type === 'OUT' &&
              !entry.affect_profit &&
              entry.affect_cash !== false
          )
          .reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );

      expectedCash =
        openingCash +
        totalCashInToday -
        totalCashOutToday;
    }

    const lowStock =
      await prisma.products.count({
        where: {
          is_active: true,
          track_stock: true,
          stock: {
            lte: prisma.products.fields.min_stock,
          },
        },
      });

    const outOfStock =
      await prisma.products.count({
        where: {
          is_active: true,
          track_stock: true,
          stock: {
            lte: 0,
          },
        },
      });

    const lowStockItems =
      await prisma.products.findMany({
        where: {
          is_active: true,
          track_stock: true,
          stock: {
            lte: prisma.products.fields.min_stock,
          },
        },
        select: {
          id: true,
          name: true,
          sku: true,
          stock: true,
          min_stock: true,
        },
        orderBy: {
          stock: "asc",
        },
        take: 5,
      });

    const completedMonthlySales =
      await prisma.sales.findMany({
        where: completedSalesWhere(startMonth),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    const monthlySalesAmount =
      completedMonthlySales.reduce((sum, sale) => {
        const financial =
          calculateSaleFinancialSummary(sale);

        return sum + financial.finalRevenue;
      }, 0);

    const finalMonthlyNetProfit =
      monthlyNetProfit;

    const recentTransactions =
      await prisma.sales.findMany({
        orderBy: {
          created_at: 'desc',
        },
        take: 10,
        include: {
          customers: true,
        },
      });

    const recentReturns =
      await prisma.returns.findMany({
        orderBy: {
          created_at: 'desc',
        },
        take: 10,
        include: {
          sales: true,
          return_items: {
            include: {
              sale_items: {
                include: {
                  products: true,
                },
              },
            },
          },
        },
      });

    const debtSales =
      await prisma.sales.findMany({
        where: {
          payment_status: {
            notIn: ["VOID", "CANCELLED", "RETURNED"],
          },
        },
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    const activeDebtSales = debtSales
      .map((sale) => ({
        sale,
        financial: calculateSaleFinancialSummary(sale),
      }))
      .filter((item) => item.financial.remainingDebt > 0);

    const totalCustomerDebt = activeDebtSales.reduce(
      (sum, item) => sum + item.financial.remainingDebt,
      0
    );

    const customerDebtNetChange =
      debtIncrease - debtDecrease;

    const customerDebtTrend =
      totalCustomerDebt > 0
        ? Number(
            (
              (customerDebtNetChange / totalCustomerDebt) *
              100
            ).toFixed(1)
          )
        : 0;

    const customerDebtDueSoon =
      activeDebtSales.filter((item) => {
        const dueDate = item.sale.due_date;

        if (!dueDate) return false;

        return dueDate >= today && dueDate <= next7Days;
      }).length;

    const customerDebtOverdue =
      activeDebtSales.filter((item) => {
        const dueDate = item.sale.due_date;

        if (!dueDate) return false;

        return dueDate < today;
      }).length;

    const recentCustomerDebts =
      activeDebtSales
        .sort((a, b) => {
          const aTime = a.sale.created_at
            ? new Date(a.sale.created_at).getTime()
            : 0;

          const bTime = b.sale.created_at
            ? new Date(b.sale.created_at).getTime()
            : 0;

          return bTime - aTime;
        })
        .slice(0, 10)
        .map((item) => ({
          ...item.sale,
          remaining_amount: item.financial.remainingDebt,
        }));

    const debtDueSoonLimit = new Date(today);
      debtDueSoonLimit.setDate(debtDueSoonLimit.getDate() + 10);

      const debtDueSoonItems =
        activeDebtSales
          .filter((item) => {
            const dueDate = item.sale.due_date;

            if (!dueDate) return false;

            return dueDate <= debtDueSoonLimit;
          })
          .sort((a, b) => {
            const aTime = a.sale.due_date
              ? new Date(a.sale.due_date).getTime()
              : 0;

            const bTime = b.sale.due_date
              ? new Date(b.sale.due_date).getTime()
              : 0;

            return aTime - bTime;
          })
          .slice(0, 5)
          .map((item) => ({
            id: item.sale.id,
            invoice_number: item.sale.invoice_number,
            customer_name:
              item.sale.customer_name || "Customer Umum",
            due_date: item.sale.due_date,
            remaining_amount: item.financial.remainingDebt,
          }));

    const allCategories =
      await prisma.categories.findMany({
        orderBy: {
          name: "asc",
        },
      });

    const salesByTypeRaw =
      await prisma.sale_items.findMany({
        where: {
          sales: completedSalesWhere(periodStart, periodEnd),
        },
        include: {
          products: {
            include: {
              categories: true,
            },
          },
        },
      });

    const categoryMap: Record<string, number> = {};

    for (const category of allCategories) {
      categoryMap[category.name] = 0;
    }

    for (const item of salesByTypeRaw) {
      const categoryName =
        item.products?.categories?.name || "Tanpa Kategori";

      if (categoryMap[categoryName] === undefined) {
        categoryMap[categoryName] = 0;
      }

      categoryMap[categoryName] += Number(item.total_price || 0);
    }

    const totalSalesByType =
      Object.values(categoryMap).reduce(
        (sum, value) => sum + value,
        0
      );

    const sortedCategories =
      Object.entries(categoryMap)
        .filter(([, value]) => value > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    const salesByType =
      sortedCategories.map(([label, value]) => ({
        label,
        value,
        percent:
          totalSalesByType > 0
            ? Number(((value / totalSalesByType) * 100).toFixed(1))
            : 0,
      }));

    const supplierDebt =
      await prisma.purchases.aggregate({
        _sum: {
          remaining_amount: true,
        },
        _count: {
          id: true,
        },
        where: {
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            in: ['UNPAID', 'PARTIAL'],
          },
        },
      });

    const voidSalesToday =
      await prisma.sales.count({
        where: {
          created_at: {
            gte: today,
            lt: tomorrow,
          },
          payment_status: 'VOID',
        },
      });

    const grossProfitMargin =
      salesTodayAmount > 0
        ? Number(((grossProfit / salesTodayAmount) * 100).toFixed(1))
        : 0;

    const salesTrend =
      calculateTrend(salesTodayAmount, previousSalesAmount);

    const grossProfitTrend =
      calculateTrend(grossProfit, previousGrossProfit);

    const profitAfterThrTrend =
      calculateTrend(profitAfterThrToday, previousProfitAfterThr);

    const expenseTrend =
      calculateTrend(
        operationalExpenseAmount,
        previousOperationalExpenseAmount
      );

    const lastDashboardUpdates = await Promise.all([
      prisma.sales.findFirst({
        orderBy: { created_at: "desc" },
        select: { created_at: true },
      }),

      prisma.returns.findFirst({
        orderBy: { created_at: "desc" },
        select: { created_at: true },
      }),

      prisma.customer_payments.findFirst({
        orderBy: { payment_date: "desc" },
        select: { payment_date: true },
      }),

      prisma.cash_entries.findFirst({
        orderBy: { created_at: "desc" },
        select: { created_at: true },
      }),

      prisma.financial_entries.findFirst({
        orderBy: { created_at: "desc" },
        select: { created_at: true },
      }),

      prisma.stock_movements.findFirst({
        orderBy: { created_at: "desc" },
        select: { created_at: true },
      }),
    ]);

    const lastUpdated =
      lastDashboardUpdates
        .flatMap((item) =>
          item
            ? Object.values(item).filter(Boolean)
            : []
        )
        .map((value) => new Date(value as Date).getTime())
        .sort((a, b) => b - a)[0] || Date.now();

    res.json({
      transactions_today:
        completedSalesToday.length,

      debt_due_soon_items: debtDueSoonItems,

      sales_today:
        salesTodayAmount,

      last_updated: new Date(lastUpdated).toISOString(),

      returns_today:
        returnsToday._count.id || 0,

      return_amount_today:
        returnsToday._sum.total_return || 0,

      gross_profit_today:
        grossProfit,

      thr_expense_today:
        thrExpenseToday,

      profit_after_thr_today:
        profitAfterThrToday,

      sales_trend: salesTrend,

      gross_profit_margin: grossProfitMargin,

      gross_profit_trend: grossProfitTrend,
      profit_after_thr_trend: profitAfterThrTrend,

      expense_trend: expenseTrend,   

      thrReserve: {
        amount: thrReserveAmount,
        qty: Math.max(Number(thrReserve._sum.qty || 0), 0),
      },

      cashThrReserve: {
        amount: thrCashReserveAmount,
        qty: 0,
      },

      thr_unfunded_amount: thrUnfundedAmount,

      low_stock_items: lowStockItems,

      sales_by_type: salesByType,

      net_profit_today:
        netProfitToday,
      
      customer_debt_trend: customerDebtTrend,
      customer_debt_net_change: customerDebtNetChange,

      potential_sales_today:
        potentialSalesToday,

      potential_gross_profit_today:
        potentialGrossProfitToday,

      potential_thr_expense_today:
        potentialThrExpenseToday,

      potential_profit_after_thr_today:
        potentialProfitAfterThrToday,

      monthly_potential_sales:
        monthlyPotentialSales,

      monthly_potential_gross_profit:
        monthlyPotentialGrossProfit,

      monthly_potential_thr_expense:
        monthlyPotentialThrExpense,

      monthly_potential_profit_after_thr:
        monthlyPotentialProfitAfterThr,

      products_sold_today:
        soldItemsToday,

      low_stock_products:
        lowStock,

      out_of_stock_products:
        outOfStock,

      monthly_sales:
        monthlySalesAmount,

      total_customer_debt:
        totalCustomerDebt,

      active_debt_count:
        activeDebtSales.length,

      total_supplier_debt:
        supplierDebt._sum.remaining_amount || 0,

      active_supplier_debt_count:
        supplierDebt._count.id || 0,

      customer_debt_due_soon:
        customerDebtDueSoon,

      customer_debt_overdue:
        customerDebtOverdue,

      void_sales_today:
        voidSalesToday,

      total_cash_out_today:
        totalCashOutToday,

      monthly_gross_profit:
        monthlyGrossProfit,

      monthly_thr_expense:
        monthlyThrExpense,

      monthly_profit_after_thr:
        monthlyProfitAfterThr,

      monthly_operational_expense:
        monthlyOperationalExpenseAmount,

      monthly_stock_loss:
        monthlyStockLoss,

      monthly_net_profit:
        finalMonthlyNetProfit,

      cash_session_status:
        todayCashSession?.status || 'NOT OPEN',

      opening_cash_today:
        openingCash,

      cash_sales_today:
        cashSales,

      customer_payment_cash_today:
        customerPaymentCash,

      operational_expense_today:
        operationalExpenseAmount,

      non_operational_out_today:
        nonOperationalOut,

      expected_cash_today:
        expectedCash,

      recent_transactions:
        recentTransactions,

      recent_returns:
        recentReturns,

      recent_customer_debts:
        recentCustomerDebts,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch dashboard',
    });
  }
};

export const getDashboardCharts = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(req.query.period || 'today');

    const { startDate, endDate } =
      getJakartaRange(period);

    const chartDays = Math.ceil(
      (endDate.getTime() - startDate.getTime()) /
        (24 * 60 * 60 * 1000)
    );

    const salesForChart =
      await prisma.sales.findMany({
        where: validSalesWhere(startDate, endDate),
        include: {
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    const salesChartMap = new Map<
      string,
      {
        date: string;
        sales: number;
        gross_profit: number;
        expenses: number;
      }
    >();

    for (let i = 0; i < chartDays; i++) {
      const date = new Date(
        startDate.getTime() + i * 24 * 60 * 60 * 1000
      );

      const key = formatJakartaDate(date);

      salesChartMap.set(key, {
        date: key,
        sales: 0,
        gross_profit: 0,
        expenses: 0,
      });
    }

    const paymentMethodMap: Record<string, number> = {
      CASH: 0,
      TRANSFER: 0,
      QRIS: 0,
      DEBIT: 0,
    };

    let incomeAmount = 0;

    for (const sale of salesForChart) {
      const financial =
        calculateSaleFinancialSummary(sale);

      if (!isSaleFinanciallyRealized(sale, financial)) {
        continue;
      }

      const revenueDate =
        getSaleRecognitionDate(sale, financial);

      if (!revenueDate) continue;

      incomeAmount += financial.finalRevenue;

      const key = formatJakartaDate(revenueDate);
      const existing = salesChartMap.get(key);

      if (existing) {
        existing.sales += financial.finalRevenue;
        existing.gross_profit += financial.grossProfit;
      }

      for (const payment of sale.customer_payments || []) {
        const method = String(
          payment.payment_method || ""
        ).toUpperCase();

        if (!paidMethods.includes(method)) {
          continue;
        }

        paymentMethodMap[method] += Number(
          payment.payment_amount || 0
        );
      }
    }

    const [cashExpensesData, financialExpensesData] =
      await Promise.all([
        prisma.cash_entries.findMany({
          where: {
            entry_type: 'OUT',
            category: {
              in: ['OPERATIONAL_EXPENSE', 'BAD_DEBT_EXPENSE'],
            },
            affect_profit: true,
            created_at: {
              gte: startDate,
              lt: endDate,
            },
          },
          select: {
            amount: true,
            created_at: true,
          },
        }),

        prisma.financial_entries.findMany({
          where: {
            direction: 'OUT',
            category: {
              in: profitAffectingFinanceCategories,
            },
            created_at: {
              gte: startDate,
              lt: endDate,
            },
          },
          select: {
            amount: true,
            created_at: true,
          },
        }),
      ]);

    const expensesData = [
      ...cashExpensesData,
      ...financialExpensesData,
    ];

    let totalOperationalExpense = 0;

    for (const expense of expensesData) {
      if (!expense.created_at) continue;

      const amount = Number(expense.amount || 0);

      totalOperationalExpense += amount;

      const key = formatJakartaDate(expense.created_at);
      const existing = salesChartMap.get(key);

      if (existing) {
        existing.expenses += amount;
      }
    }

    res.json({
      cashflow_summary: {
        income: incomeAmount,
        expenses: totalOperationalExpense,
      },

      sales_last_7_days:
        Array.from(salesChartMap.values()),

      payment_method_distribution:
        Object.entries(paymentMethodMap).map(
          ([name, value]) => ({
            name,
            value,
          })
        ),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to fetch dashboard charts',
    });
  }
};

export const getDashboardTransactions = async (
  req: Request,
  res: Response
) => {
  try {
    const period = String(req.query.period || "today");

    const {
      startDate: periodStart,
      endDate: periodEnd,
    } = getJakartaRange(period);

    const sales =
      await prisma.sales.findMany({
        where: validSalesWhere(periodStart, periodEnd),
        include: {
          customers: true,
          customer_payments: true,
          returns: true,
          exchange_transactions: {
            include: {
              exchange_return_items: {
                include: {
                  exchange_return_item_batches: true,
                  sale_items: {
                    include: {
                      sale_item_batches: true,
                    },
                  },
                },
              },
              exchange_new_items: {
                include: {
                  exchange_new_item_batches: true,
                },
              },
            },
          },
          sale_items: {
            include: {
              sale_item_batches: true,
              return_items: {
                include: {
                  return_item_batches: true,
                },
              },
            },
          },
        },
      });

    const formatted = sales
      .map((sale) => {
        const financial =
          calculateSaleFinancialSummary(sale);

        const revenueDate =
          getSaleRecognitionDate(sale, financial) ||
          sale.created_at;

        return {
          id: sale.id,
          invoice_number: sale.invoice_number,
          customer:
            sale.customer_name ||
            sale.customers?.customer_name ||
            "Customer Umum",

          total: financial.finalRevenue,
          paid_amount: financial.totalPaid,
          remaining_amount: financial.remainingDebt,

          payment_method:
            sale.payment_method || "-",

          payment_status:
            isSaleFinanciallyRealized(sale, financial)
              ? "PAID"
              : financial.totalPaid > 0
              ? "PARTIAL"
              : "DEBT",
          created_at:
            revenueDate,
        };
      })
      .sort((a, b) => {
        const aTime = a.created_at
          ? new Date(a.created_at).getTime()
          : 0;

        const bTime = b.created_at
          ? new Date(b.created_at).getTime()
          : 0;

        return bTime - aTime;
      })
      .slice(0, 12);

    res.json(formatted);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to fetch dashboard transactions',
    });
  }
};