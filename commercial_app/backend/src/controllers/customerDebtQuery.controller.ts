import { Request, Response } from "express";
import prisma from "../config/prisma";
import {
  calculateSaleFinancialSummary,
} from "../services/saleFinancial.service";
import {
  buildDebtCollectionPriorities,
} from "../services/debtCollectionPriority.service";
import {
  isHeldCashDebtTransactionType,
} from "../services/customerDebtPayment.service";

export const getCustomerDebtSummary = async (
  req: Request,
  res: Response
) => {
  try {
    const today = new Date();

    const next7Days = new Date();
    next7Days.setDate(next7Days.getDate() + 7);

    const debtSales = await prisma.sales.findMany({
      where: {
        customer_id:{
          not: null,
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
            products: true,
            product_units: true,
            sale_item_batches: true,
            return_items: {
              include: {
                return_item_batches: true,
              },
            },
          },
        },
      },
      orderBy: {
        created_at: "desc",
      },
    });

    const debtItems = debtSales
      .filter((sale) => sale.customer_id)
      .map((sale) => {
        const financial = calculateSaleFinancialSummary(sale);
        const dbRemaining = Number(sale.remaining_amount || 0);
        const hasFinancialAdjustment =
          (sale.returns || []).length > 0 ||
          (sale.exchange_transactions || []).length > 0;

        // Jika sudah ada return/exchange, ledger transaksi adalah source of truth
        // untuk saldo piutang. Snapshot sales.remaining_amount pada data lama bisa
        // tertinggal setelah DEBT_REDUCTION dan tidak boleh mengalahkan hasil
        // perhitungan ledger. Untuk invoice tanpa adjustment, fallback lama tetap
        // dipertahankan agar opening/legacy debt yang masih bergantung pada
        // snapshot database tidak berubah perilakunya.
        return {
          sale,
          financial: {
            ...financial,
            remainingDebt: hasFinancialAdjustment
              ? financial.remainingDebt
              : Math.max(financial.remainingDebt, dbRemaining),
          },
        };
      });

    const debtRelevantItems = debtItems.filter((item) => {
      const transactionType = String(
        item.sale.transaction_type || ""
      ).toUpperCase();

      const hasOpenDebt = item.financial.remainingDebt > 0;
      const wasDebtSale =
        isHeldCashDebtTransactionType(transactionType);

      const hasExchangeDebtHistory = (
        item.sale.exchange_transactions || []
      ).some(
        (exchange) =>
          exchange.settlement_type === "ADDITIONAL_PAYMENT" &&
          exchange.exchange_settlement_mode === "ADD_TO_DEBT"
      );

      return hasOpenDebt || wasDebtSale || hasExchangeDebtHistory;
    });

    const activeDebtItems = debtRelevantItems.filter(
      (item) => item.financial.remainingDebt > 0
    );
    
    const totalCustomerDebt = activeDebtItems.reduce(
      (sum, item) => sum + item.financial.remainingDebt,
      0
    );

    const dueSoon = activeDebtItems
      .filter((item) => {
        const dueDate = item.sale.due_date;

        if (!dueDate) return false;

        return dueDate >= today && dueDate <= next7Days;
      })
      .map((item) => ({
        ...item.sale,
        remaining_amount: item.financial.remainingDebt,
      }));

    const overdue = activeDebtItems
      .filter((item) => {
        const dueDate = item.sale.due_date;

        if (!dueDate) return false;

        return dueDate < today;
      })
      .map((item) => ({
        ...item.sale,
        remaining_amount: item.financial.remainingDebt,
      }));

    const priorityResult = buildDebtCollectionPriorities(
      debtRelevantItems.map((item) => ({
        sale_id: item.sale.id,
        customer_id: item.sale.customer_id,
        created_at: item.sale.created_at,
        due_date: item.sale.due_date,
        settled_at: item.sale.settled_at,
        final_revenue: item.financial.finalRevenue,
        total_paid: item.financial.totalPaid,
        remaining_debt: item.financial.remainingDebt,
        customer_payments: item.sale.customer_payments,
      })),
      today,
    );

    const mapDebtItem = (item: (typeof debtRelevantItems)[number]) => ({
      ...item.sale,

      grand_total: item.financial.finalRevenue,
      paid_amount: item.financial.totalPaid,
      remaining_amount: item.financial.remainingDebt,

      payment_status:
        item.financial.remainingDebt > 0
          ? item.financial.totalPaid > 0
            ? "PARTIAL"
            : "DEBT"
          : "PAID",

      financial_summary: item.financial,
      collection_priority:
        priorityResult.bySaleId.get(item.sale.id) || null,
    });

    const activeDebtList = activeDebtItems.map(mapDebtItem);
    const allDebtList = debtRelevantItems.map(mapDebtItem);

    res.json({
      total_customer_debt:
        totalCustomerDebt,

      active_debt_count:
        activeDebtItems.length,

      due_soon_count:
        dueSoon.length,

      overdue_count:
        overdue.length,

      collection_priority_summary:
        priorityResult.summary,

      due_soon:
        dueSoon,

      overdue:
        overdue,

      active_debts:
        activeDebtList,

      all_debts:
        allDebtList,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch customer debt summary',
    });
  }
};


export const getActiveCustomerDebtSales = async (
  req: Request,
  res: Response,
) => {
  try {
    const customerId = Number(req.query.customer_id || 0);

    if (!Number.isInteger(customerId) || customerId <= 0) {
      return res.status(400).json({
        message: "customer_id wajib diisi",
      });
    }

    const sales = await prisma.sales.findMany({
      where: {
        customer_id: customerId,
        cancelled_at: null,
        remaining_amount: {
          gt: 0,
        },
        OR: [
          {
            payment_status: {
              in: ["DEBT", "PARTIAL"],
            },
          },
          {
            transaction_type: {
              in: ["DEBT", "DP", "OPENING_CUSTOMER_DEBT"],
            },
          },
        ],
      },
      orderBy: [
        {
          due_date: "asc",
        },
        {
          created_at: "desc",
        },
      ],
      include: {
        sale_print_items: {
          where: { is_active: true },
          orderBy: { sort_order: "asc" },
        },
        sale_items: {
          include: {
            products: true,
            product_units: true,
          },
        },
        sale_debt_adjustments: {
          orderBy: {
            created_at: "desc",
          },
          take: 5,
          include: {
            sale_debt_adjustment_items: {
              include: {
                products: true,
                product_units: true,
              },
            },
          },
        },
      },
    });

    return res.json({ sales });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Gagal mengambil hutang aktif customer",
    });
  }
};

export const getSaleDebtAdjustments = async (
  req: Request,
  res: Response,
) => {
  try {
    const saleId = Number(req.params.id || 0);

    if (!Number.isInteger(saleId) || saleId <= 0) {
      return res.status(400).json({
        message: "ID nota tidak valid",
      });
    }

    const adjustments = await prisma.sale_debt_adjustments.findMany({
      where: {
        sale_id: saleId,
      },
      orderBy: {
        created_at: "desc",
      },
      include: {
        users: true,
        sale_debt_adjustment_items: {
          include: {
            products: true,
            product_units: true,
            sale_items: {
              include: {
                products: true,
                product_units: true,
              },
            },
          },
        },
      },
    });

    return res.json({ adjustments });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Gagal mengambil riwayat penyesuaian hutang",
    });
  }
};

