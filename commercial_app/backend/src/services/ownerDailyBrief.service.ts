import prisma from "../config/prisma";
import {
  buildDebtCollectionPriorities,
  type DebtCollectionPriorityLevel,
} from "./debtCollectionPriority.service";
import {
  buildSupplierPaymentPriorities,
  type SupplierPaymentPriorityLevel,
} from "./supplierPaymentPriority.service";
import {
  calculateSaleFinancialSummary,
  getSaleRecognitionDate,
  isDateWithinRange,
  isInvalidSaleStatus,
  isSaleFinanciallyRealized,
} from "./saleFinancial.service";
import { loadProductPriceReview } from "./priceReview.service";

const MONEY_TOLERANCE = 0.01;
const QTY_TOLERANCE = 0.0001;
const INFORMATION_ONLY_CASH_CATEGORIES = new Set([
  "THR_RESERVE",
  "THR_RELEASE",
]);

const IMPORTANT_ACTIVITY_ACTIONS = [
  "VOID_SALE",
  "RETURN_SALE",
  "EXCHANGE_SALE",
  "OVERRIDE_PROFIT_GUARD",
  "CANCEL_DEBT_SALE",
  "VOID_PURCHASE",
  "STOCK_ADJUSTMENT",
  "REOPEN_CASH",
  "PAY_CUSTOMER_DEBT",
  "PAY_SUPPLIER_DEBT",
  "GIVE_CUSTOMER_THR",
] as const;

type BriefPriorityLevel =
  | DebtCollectionPriorityLevel
  | SupplierPaymentPriorityLevel;

type BriefHealthAlert = {
  code: string;
  severity: "CRITICAL" | "WARNING";
  title: string;
  description: string;
  action_path: string;
};

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function nearlyEqual(
  first: number,
  second: number,
  tolerance = MONEY_TOLERANCE,
) {
  return Math.abs(first - second) <= tolerance;
}

function getJakartaDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const parts = formatter.formatToParts(date);

  const year = Number(
    parts.find((part) => part.type === "year")?.value,
  );
  const month = Number(
    parts.find((part) => part.type === "month")?.value,
  );
  const day = Number(
    parts.find((part) => part.type === "day")?.value,
  );

  return { year, month, day };
}

function getJakartaDayRange(referenceDate = new Date()) {
  const { year, month, day } = getJakartaDateParts(referenceDate);
  const dateKey = [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");

  const start = new Date(`${dateKey}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const cashSessionDate = new Date(Date.UTC(year, month - 1, day));

  return { start, end, dateKey, cashSessionDate };
}

function calculateLiveCash(
  openingCash: unknown,
  entries: Array<{
    entry_type: string;
    category: string;
    amount: unknown;
    affect_cash: boolean;
  }>,
) {
  let balance = toNumber(openingCash);
  let cashIn = 0;
  let cashOut = 0;

  for (const entry of entries) {
    if (entry.affect_cash === false) continue;

    const category = String(entry.category || "").toUpperCase();
    if (INFORMATION_ONLY_CASH_CATEGORIES.has(category)) continue;

    const amount = toNumber(entry.amount);

    if (String(entry.entry_type || "").toUpperCase() === "OUT") {
      balance -= amount;
      cashOut += amount;
    } else {
      balance += amount;
      cashIn += amount;
    }
  }

  return {
    balance: roundMoney(balance),
    cash_in: roundMoney(cashIn),
    cash_out: roundMoney(cashOut),
  };
}

function getPriorityWeight(level: BriefPriorityLevel) {
  if (level === "CRITICAL") return 4;
  if (level === "HIGH") return 3;
  if (level === "MEDIUM") return 2;
  if (level === "LOW") return 1;
  return 0;
}

export async function buildOwnerDailyBrief(referenceDate = new Date()) {
  const { start, end, dateKey, cashSessionDate } =
    getJakartaDayRange(referenceDate);

  const [
    dailySaleCandidates,
    debtSales,
    supplierPurchases,
    currentCashSession,
    financialAccounts,
    activeProducts,
    zeroCostBatchCount,
    closedCashSessions,
    importantActivities,
    returnsToday,
    exchangesToday,
    paidDebtSales,
    settlementEntries,
  ] = await Promise.all([
    prisma.sales.findMany({
      where: {
        cancelled_at: null,
        payment_status: {
          notIn: ["VOID", "CANCELLED", "RETURNED"],
        },
        OR: [
          { created_at: { gte: start, lt: end } },
          { settled_at: { gte: start, lt: end } },
        ],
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
      orderBy: { id: "desc" },
    }),

    prisma.sales.findMany({
      where: {
        cancelled_at: null,
        transaction_type: {
          in: ["DP", "DEBT", "OPENING_CUSTOMER_DEBT"],
        },
        payment_status: {
          notIn: ["VOID", "CANCELLED", "RETURNED"],
        },
      },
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
                  include: { sale_item_batches: true },
                },
              },
            },
            exchange_new_items: {
              include: { exchange_new_item_batches: true },
            },
          },
        },
        sale_items: {
          include: {
            sale_item_batches: true,
            return_items: {
              include: { return_item_batches: true },
            },
          },
        },
      },
      orderBy: { id: "desc" },
    }),

    prisma.purchases.findMany({
      where: {
        remaining_amount: { gt: 0 },
        payment_status: { notIn: ["PAID", "CANCELLED", "VOID"] },
      },
      include: {
        suppliers: true,
        purchase_payments: true,
      },
      orderBy: { id: "desc" },
    }),

    prisma.cash_sessions.findFirst({
      where: {
        OR: [
          { status: "OPEN" },
          { session_date: cashSessionDate },
        ],
      },
      include: {
        cash_entries: {
          orderBy: [{ created_at: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [
        { status: "desc" },
        { session_date: "desc" },
        { id: "desc" },
      ],
    }),

    prisma.financial_accounts.findMany({
      where: {
        is_active: true,
        code: { in: ["CASH_SAVINGS", "BUSINESS_BANK"] },
      },
      select: {
        id: true,
        code: true,
        name: true,
        balance: true,
        entries: {
          orderBy: [{ created_at: "asc" }, { id: "asc" }],
          select: {
            id: true,
            direction: true,
            amount: true,
            balance_before: true,
            balance_after: true,
          },
        },
      },
    }),

    prisma.products.findMany({
      where: {
        OR: [{ is_active: true }, { is_active: null }],
      },
      select: {
        id: true,
        sku: true,
        name: true,
        stock: true,
        min_stock: true,
        stock_batches: {
          select: {
            qty_remaining: true,
          },
        },
      },
      orderBy: [{ stock: "asc" }, { name: "asc" }],
    }),

    prisma.stock_batches.count({
      where: {
        qty_remaining: { gt: 0 },
        cost_price: { lte: 0 },
      },
    }),

    prisma.cash_sessions.findMany({
      where: { status: "CLOSED" },
      take: 30,
      orderBy: { session_date: "desc" },
      select: {
        id: true,
        session_date: true,
        opening_cash: true,
        expected_cash: true,
        cash_entries: {
          select: {
            entry_type: true,
            category: true,
            amount: true,
            affect_cash: true,
          },
        },
      },
    }),

    prisma.activity_logs.findMany({
      where: {
        created_at: { gte: start, lt: end },
        action: { in: [...IMPORTANT_ACTIVITY_ACTIONS] },
      },
      include: {
        users: {
          select: { id: true, name: true, username: true },
        },
      },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
    }),

    prisma.returns.aggregate({
      where: { created_at: { gte: start, lt: end } },
      _count: { id: true },
      _sum: { total_return: true },
    }),

    prisma.exchange_transactions.aggregate({
      where: { created_at: { gte: start, lt: end } },
      _count: { id: true },
      _sum: { difference_amount: true },
    }),

    prisma.sales.findMany({
      where: {
        cancelled_at: null,
        payment_status: "PAID",
        transaction_type: {
          in: ["DP", "DEBT", "OPENING_CUSTOMER_DEBT"],
        },
      },
      select: {
        id: true,
        invoice_number: true,
        customer_payments: {
          select: {
            payment_amount: true,
            payment_method: true,
          },
        },
      },
    }),

    prisma.cash_entries.findMany({
      where: { reference_type: "SALE_SETTLEMENT" },
      select: {
        reference_id: true,
        amount: true,
      },
    }),
  ]);

  let recognizedRevenue = 0;
  let recognizedHpp = 0;
  let grossProfit = 0;
  let recognizedCount = 0;
  let unknownHppCount = 0;
  let directPaidCount = 0;
  let settledDebtCount = 0;
  let createdDpCount = 0;
  let createdDebtCount = 0;
  let newDebtAmount = 0;

  for (const sale of dailySaleCandidates) {
    if (isInvalidSaleStatus(sale.payment_status)) continue;

    const financial = calculateSaleFinancialSummary(sale);
    const recognitionDate = getSaleRecognitionDate(sale, financial);

    if (
      isSaleFinanciallyRealized(sale, financial) &&
      isDateWithinRange(recognitionDate, start, end)
    ) {
      recognizedCount += 1;
      recognizedRevenue += financial.finalRevenue;
      recognizedHpp += financial.finalHpp;
      grossProfit += financial.grossProfit;

      if (financial.hppIsUnknown) unknownHppCount += 1;

      const wasSettledToday =
        sale.settled_at &&
        isDateWithinRange(sale.settled_at, start, end) &&
        sale.created_at &&
        !isDateWithinRange(sale.created_at, start, end);

      if (wasSettledToday) settledDebtCount += 1;
      else directPaidCount += 1;
    }

    if (sale.created_at && isDateWithinRange(sale.created_at, start, end)) {
      const type = String(sale.transaction_type || "").toUpperCase();
      if (type === "DP") createdDpCount += 1;
      if (type === "DEBT" || type === "OPENING_CUSTOMER_DEBT") {
        createdDebtCount += 1;
      }

      if (financial.remainingDebt > 0) {
        newDebtAmount += financial.remainingDebt;
      }
    }
  }

  const debtPriorityInputs = debtSales.map((sale) => {
    const financial = calculateSaleFinancialSummary(sale);

    return {
      sale_id: sale.id,
      customer_id: sale.customer_id,
      created_at: sale.created_at,
      due_date: sale.due_date,
      settled_at: sale.settled_at,
      final_revenue: financial.finalRevenue,
      total_paid: financial.totalPaid,
      remaining_debt: financial.remainingDebt,
      customer_payments: sale.customer_payments,
    };
  });

  const debtPriorities = buildDebtCollectionPriorities(
    debtPriorityInputs,
    referenceDate,
  );

  const topCustomerDebts = debtSales
    .map((sale) => {
      const financial = calculateSaleFinancialSummary(sale);
      const priority = debtPriorities.bySaleId.get(sale.id);

      return {
        sale_id: sale.id,
        invoice_number: sale.invoice_number,
        customer_name:
          sale.customers?.customer_name || sale.customer_name || "Customer",
        remaining_amount: roundMoney(financial.remainingDebt),
        due_date: sale.due_date?.toISOString() || null,
        level: priority?.level || "LOW",
        score: priority?.score || 0,
        overdue_days: priority?.overdue_days || 0,
        reasons: priority?.reasons || [],
      };
    })
    .filter((item) => item.remaining_amount > 0)
    .sort((first, second) => {
      const levelDifference =
        getPriorityWeight(second.level) - getPriorityWeight(first.level);
      if (levelDifference !== 0) return levelDifference;
      if (second.score !== first.score) return second.score - first.score;
      return second.remaining_amount - first.remaining_amount;
    })
    .slice(0, 5);

  const supplierPriorityInputs = supplierPurchases.map((purchase) => ({
    purchase_id: purchase.id,
    supplier_id: purchase.supplier_id,
    created_at: purchase.created_at,
    due_date: purchase.due_date,
    total_amount: toNumber(purchase.grand_total),
    paid_amount: toNumber(purchase.paid_amount),
    remaining_amount: toNumber(purchase.remaining_amount),
    purchase_payments: purchase.purchase_payments,
  }));

  const supplierPriorities = buildSupplierPaymentPriorities(
    supplierPriorityInputs,
    referenceDate,
  );

  const topSupplierDebts = supplierPurchases
    .map((purchase) => {
      const priority = supplierPriorities.byPurchaseId.get(purchase.id);

      return {
        purchase_id: purchase.id,
        supplier_invoice: purchase.supplier_invoice,
        supplier_name: purchase.suppliers.supplier_name,
        remaining_amount: roundMoney(toNumber(purchase.remaining_amount)),
        due_date: purchase.due_date?.toISOString() || null,
        level: priority?.level || "LOW",
        score: priority?.score || 0,
        overdue_days: priority?.overdue_days || 0,
        reasons: priority?.reasons || [],
      };
    })
    .sort((first, second) => {
      const levelDifference =
        getPriorityWeight(second.level) - getPriorityWeight(first.level);
      if (levelDifference !== 0) return levelDifference;
      if (second.score !== first.score) return second.score - first.score;
      return second.remaining_amount - first.remaining_amount;
    })
    .slice(0, 5);

  const liveCash = currentCashSession
    ? calculateLiveCash(
        currentCashSession.opening_cash,
        currentCashSession.cash_entries,
      )
    : { balance: 0, cash_in: 0, cash_out: 0 };

  const accountBalance = (code: string) =>
    roundMoney(
      toNumber(
        financialAccounts.find((account) => account.code === code)?.balance,
      ),
    );

  const lowStockProducts = activeProducts
    .filter((product) => {
      const minimum = toNumber(product.min_stock);
      return minimum > 0 && toNumber(product.stock) <= minimum;
    })
    .map((product) => ({
      product_id: product.id,
      sku: product.sku,
      name: product.name,
      stock: toNumber(product.stock),
      min_stock: toNumber(product.min_stock),
      is_out_of_stock: toNumber(product.stock) <= 0,
    }))
    .sort((first, second) => {
      if (first.is_out_of_stock !== second.is_out_of_stock) {
        return first.is_out_of_stock ? -1 : 1;
      }
      return first.stock - second.stock;
    });

  const stockMismatchCount = activeProducts.reduce((count, product) => {
    const batchStock = product.stock_batches.reduce(
      (sum, batch) => sum + toNumber(batch.qty_remaining),
      0,
    );

    return Math.abs(toNumber(product.stock) - batchStock) > QTY_TOLERANCE
      ? count + 1
      : count;
  }, 0);

  const cashSnapshotMismatchCount = closedCashSessions.reduce(
    (count, session) => {
      const live = calculateLiveCash(
        session.opening_cash,
        session.cash_entries,
      );
      const stored = toNumber(session.expected_cash);

      return nearlyEqual(live.balance, stored) ? count : count + 1;
    },
    0,
  );

  const financeMismatchCount = financialAccounts.reduce((count, account) => {
    let runningBalance: number | null = null;
    let hasBrokenChain = false;

    for (const entry of account.entries) {
      const before = toNumber(entry.balance_before);
      const amount = toNumber(entry.amount);
      const expectedAfter =
        String(entry.direction).toUpperCase() === "OUT"
          ? before - amount
          : before + amount;

      if (runningBalance !== null && !nearlyEqual(before, runningBalance)) {
        hasBrokenChain = true;
      }

      if (!nearlyEqual(toNumber(entry.balance_after), expectedAfter)) {
        hasBrokenChain = true;
      }

      runningBalance = toNumber(entry.balance_after);
    }

    const finalLedgerBalance = runningBalance ?? toNumber(account.balance);
    const balanceMismatch = !nearlyEqual(
      finalLedgerBalance,
      toNumber(account.balance),
    );

    return hasBrokenChain || balanceMismatch ? count + 1 : count;
  }, 0);

  const settlementMap = new Map<number, number>();
  for (const entry of settlementEntries) {
    const referenceId = Number(entry.reference_id || 0);
    if (!referenceId) continue;
    settlementMap.set(
      referenceId,
      (settlementMap.get(referenceId) || 0) + toNumber(entry.amount),
    );
  }

  const debtSettlementMismatchCount = paidDebtSales.reduce((count, sale) => {
    const expectedCash = sale.customer_payments.reduce((sum, payment) => {
      return String(payment.payment_method || "").toUpperCase() === "CASH"
        ? sum + toNumber(payment.payment_amount)
        : sum;
    }, 0);

    if (expectedCash <= MONEY_TOLERANCE) return count;

    const actualCash = settlementMap.get(sale.id) || 0;
    return nearlyEqual(expectedCash, actualCash) ? count : count + 1;
  }, 0);

  const healthAlerts: BriefHealthAlert[] = [];

  if (stockMismatchCount > 0) {
    healthAlerts.push({
      code: "PRODUCT_BATCH_STOCK_MISMATCH",
      severity: "CRITICAL",
      title: `${stockMismatchCount} produk perlu rekonsiliasi stok`,
      description:
        "Stok produk berbeda dengan total batch FIFO aktif.",
      action_path: "/health-check",
    });
  }

  if (zeroCostBatchCount > 0) {
    healthAlerts.push({
      code: "ACTIVE_BATCH_ZERO_HPP",
      severity: "CRITICAL",
      title: `${zeroCostBatchCount} batch aktif memiliki HPP nol`,
      description:
        "HPP nol dapat membuat laba dan rekomendasi harga tidak akurat.",
      action_path: "/health-check",
    });
  }

  if (debtSettlementMismatchCount > 0) {
    healthAlerts.push({
      code: "CASH_SETTLEMENT_AMOUNT_MISMATCH",
      severity: "CRITICAL",
      title: `${debtSettlementMismatchCount} pelunasan CASH tidak sinkron`,
      description:
        "Akumulasi pembayaran CASH berbeda dengan SALE_SETTLEMENT.",
      action_path: "/health-check",
    });
  }

  if (financeMismatchCount > 0) {
    healthAlerts.push({
      code: "FINANCIAL_LEDGER_MISMATCH",
      severity: "WARNING",
      title: `${financeMismatchCount} akun Finance perlu diperiksa`,
      description:
        "Saldo akun atau rantai balance_before/balance_after tidak sinkron.",
      action_path: "/health-check",
    });
  }

  if (cashSnapshotMismatchCount > 0) {
    healthAlerts.push({
      code: "CASH_EXPECTED_SNAPSHOT_MISMATCH",
      severity: "WARNING",
      title: `${cashSnapshotMismatchCount} sesi kas tertutup perlu sinkronisasi`,
      description:
        "Snapshot expected cash berbeda dari mutasi kas yang tersimpan.",
      action_path: "/health-check",
    });
  }

  const priceReview = await loadProductPriceReview(prisma);

  const activityCounts = importantActivities.reduce<Record<string, number>>(
    (result, activity) => {
      result[activity.action] = (result[activity.action] || 0) + 1;
      return result;
    },
    {},
  );

  const criticalHealthCount = healthAlerts.filter(
    (item) => item.severity === "CRITICAL",
  ).length;
  const warningHealthCount = healthAlerts.filter(
    (item) => item.severity === "WARNING",
  ).length;

  const attentionCount =
    debtPriorities.summary.immediate_count +
    supplierPriorities.summary.immediate_count +
    lowStockProducts.length +
    priceReview.products_needing_review +
    criticalHealthCount +
    warningHealthCount;

  return {
    generated_at: new Date().toISOString(),
    date: dateKey,
    timezone: "Asia/Jakarta",
    read_only: true,
    summary: {
      attention_count: attentionCount,
      recognized_sales_count: recognizedCount,
      revenue: roundMoney(recognizedRevenue),
      hpp: roundMoney(recognizedHpp),
      gross_profit: roundMoney(grossProfit),
      gross_margin_percentage:
        recognizedRevenue > 0
          ? Number(((grossProfit / recognizedRevenue) * 100).toFixed(2))
          : 0,
      unknown_hpp_count: unknownHppCount,
    },
    transactions: {
      direct_paid_count: directPaidCount,
      settled_debt_count: settledDebtCount,
      created_dp_count: createdDpCount,
      created_debt_count: createdDebtCount,
      new_debt_amount: roundMoney(newDebtAmount),
      return_count: returnsToday._count.id,
      return_amount: roundMoney(toNumber(returnsToday._sum.total_return)),
      exchange_count: exchangesToday._count.id,
      exchange_difference: roundMoney(
        toNumber(exchangesToday._sum.difference_amount),
      ),
    },
    liquidity: {
      cash_drawer: liveCash.balance,
      cash_in_today: liveCash.cash_in,
      cash_out_today: liveCash.cash_out,
      cash_session_id: currentCashSession?.id || null,
      cash_session_status: currentCashSession?.status || "NOT_OPENED",
      cash_session_date:
        currentCashSession?.session_date.toISOString().slice(0, 10) || null,
      cash_savings: accountBalance("CASH_SAVINGS"),
      business_bank: accountBalance("BUSINESS_BANK"),
      total_liquid_funds: roundMoney(
        liveCash.balance +
          accountBalance("CASH_SAVINGS") +
          accountBalance("BUSINESS_BANK"),
      ),
    },
    customer_debt: {
      ...debtPriorities.summary,
      immediate_amount: roundMoney(
        debtPriorities.summary.immediate_amount,
      ),
      top_items: topCustomerDebts,
    },
    supplier_debt: {
      ...supplierPriorities.summary,
      immediate_amount: roundMoney(
        supplierPriorities.summary.immediate_amount,
      ),
      due_next_7_days_amount: roundMoney(
        supplierPriorities.summary.due_next_7_days_amount,
      ),
      top_items: topSupplierDebts,
    },
    inventory: {
      low_stock_count: lowStockProducts.length,
      out_of_stock_count: lowStockProducts.filter(
        (product) => product.is_out_of_stock,
      ).length,
      top_low_stock: lowStockProducts.slice(0, 6),
      products_needing_price_review:
        priceReview.products_needing_review,
      units_needing_price_review: priceReview.units_needing_review,
    },
    health: {
      status:
        criticalHealthCount > 0
          ? "CRITICAL"
          : warningHealthCount > 0
            ? "WARNING"
            : "HEALTHY",
      critical_count: criticalHealthCount,
      warning_count: warningHealthCount,
      alerts: healthAlerts,
    },
    activities: {
      total_important: importantActivities.length,
      override_profit_guard_count:
        activityCounts.OVERRIDE_PROFIT_GUARD || 0,
      void_sale_count: activityCounts.VOID_SALE || 0,
      return_sale_count: activityCounts.RETURN_SALE || 0,
      exchange_sale_count: activityCounts.EXCHANGE_SALE || 0,
      items: importantActivities.map((activity) => ({
        id: activity.id,
        action: activity.action,
        description: activity.description,
        reference_type: activity.reference_type,
        reference_id: activity.reference_id,
        created_at: activity.created_at?.toISOString() || null,
        user_name:
          activity.users?.name ||
          activity.users?.username ||
          "Sistem",
      })),
    },
  };
}
