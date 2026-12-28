import { Request, Response } from "express";
import prisma from "../config/prisma";
import {
  calculateSaleFinancialSummary,
} from "../services/saleFinancial.service";

export const getBusinessHealth = async (
  req: Request,
  res: Response
) => {
  try {
    const [
      sales,
      expenseEntries,
      products,
    ] = await Promise.all([
      prisma.sales.findMany({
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
      }),

      prisma.cash_entries.findMany({
        where: {
          entry_type: "OUT",
          affect_profit: true,
        },
      }),

      prisma.products.findMany({
        where: {
          is_active: true,
          track_stock: true,
        },
      }),

      prisma.sales.findMany({
        where: {
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            in: ["DEBT", "PARTIAL"],
          },
        },
      }),
    ]);

    let totalRevenue = 0;
    let totalGrossProfit = 0;
    let potentialRevenue = 0;
    let potentialGrossProfit = 0;
    let totalDebt = 0;

    for (const sale of sales) {
      const financial =
        calculateSaleFinancialSummary(sale);

      if (financial.remainingDebt <= 0) {
        totalRevenue += financial.finalRevenue;
        totalGrossProfit += financial.grossProfit;
      } else {
        potentialRevenue += financial.finalRevenue;
        potentialGrossProfit += financial.grossProfit;
        totalDebt += financial.remainingDebt;
      }
    }

    const totalExpense = expenseEntries.reduce(
      (sum: number, entry) =>
        sum + Number(entry.amount || 0),
      0
    );

    const netProfit =
      totalGrossProfit - totalExpense;

    const grossMargin =
      totalRevenue > 0
        ? (totalGrossProfit / totalRevenue) * 100
        : 0;

    const netMargin =
      totalRevenue > 0
        ? (netProfit / totalRevenue) * 100
        : 0;

    let profitabilityScore = 0;

    if (grossMargin >= 20) {
      profitabilityScore = 95;
    } else if (grossMargin >= 15) {
      profitabilityScore = 85;
    } else if (grossMargin >= 10) {
      profitabilityScore = 70;
    } else {
      profitabilityScore = 50;
    }

    const debtRatio =
      totalRevenue > 0
        ? (totalDebt / totalRevenue) * 100
        : 0;

    let cashflowScore = 0;

    if (debtRatio <= 5) {
      cashflowScore = 95;
    } else if (debtRatio <= 10) {
      cashflowScore = 85;
    } else if (debtRatio <= 15) {
      cashflowScore = 75;
    } else {
      cashflowScore = 60;
    }

    const lowStockCount = products.filter(
      (product) =>
        Number(product.stock || 0) > 0 &&
        Number(product.stock || 0) <=
          Number(product.min_stock || 0)
    ).length;

    const outOfStockCount = products.filter(
      (product) =>
        Number(product.stock || 0) <= 0
    ).length;

    const inventoryScore =
      outOfStockCount <= 5 && lowStockCount <= 10
        ? 90
        : outOfStockCount <= 10 && lowStockCount <= 20
        ? 80
        : 65;

    const customerScore =
      debtRatio <= 10 ? 90 : 75;

    const healthScore = Math.round(
      (
        profitabilityScore +
        cashflowScore +
        inventoryScore +
        customerScore
      ) / 4
    );

    const insights: string[] = [];

    if (grossMargin >= 20) {
      insights.push("Margin kotor bisnis masih sehat.");
    } else if (grossMargin >= 15) {
      insights.push("Margin kotor cukup baik, tetapi masih bisa dioptimalkan.");
    } else {
      insights.push("Margin kotor rendah, evaluasi harga jual dan modal barang.");
    }

    if (netMargin < 5) {
      insights.push("Margin bersih rendah, evaluasi pengeluaran operasional.");
    }

    if (debtRatio > 10) {
      insights.push("Piutang pelanggan mulai tinggi dan perlu dipantau.");
    }

    if (lowStockCount > 10) {
      insights.push(`${lowStockCount} produk stoknya mulai menipis.`);
    }

    if (outOfStockCount > 0) {
      insights.push(`${outOfStockCount} produk sedang kosong stok.`);
    }

    if (insights.length === 0) {
      insights.push("Kondisi bisnis saat ini terlihat stabil.");
    }

    res.json({
      healthScore,
      profitabilityScore,
      cashflowScore,
      inventoryScore,
      customerScore,

      metrics: {
        totalRevenue,
        totalGrossProfit,
        potentialRevenue,
        potentialGrossProfit,
        totalExpense,
        netProfit,
        totalDebt,
        grossMargin,
        netMargin,
        debtRatio,
        lowStockCount,
        outOfStockCount,
      },

      insights,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to generate business health",
    });
  }
};