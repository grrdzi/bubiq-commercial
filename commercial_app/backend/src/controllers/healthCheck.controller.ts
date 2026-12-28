import { Request, Response } from "express";

import prisma from "../config/prisma";
import { calculateSaleFinancialSummary } from "../services/saleFinancial.service";

type HealthSeverity = "CRITICAL" | "WARNING" | "INFO";
type HealthArea = "INVENTORY" | "SALES" | "CASH" | "FINANCE" | "DEBT" | "REWARD";

type HealthIssue = {
  code: string;
  severity: HealthSeverity;
  area: HealthArea;
  title: string;
  description: string;
  entity_type: string;
  entity_id?: number;
  reference?: string;
  expected?: number;
  actual?: number;
  difference?: number;
  action_path?: string;
  metadata?: Record<string, unknown>;
};

const MONEY_TOLERANCE = 0.01;
const QTY_TOLERANCE = 0.0001;
const MAX_ISSUES = 750;

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rounded(value: number, digits = 2) {
  const multiplier = 10 ** digits;
  return Math.round((value + Number.EPSILON) * multiplier) / multiplier;
}

function nearlyEqual(a: number, b: number, tolerance = MONEY_TOLERANCE) {
  return Math.abs(a - b) <= tolerance;
}

function addIssue(issues: HealthIssue[], issue: HealthIssue) {
  if (issues.length >= MAX_ISSUES) return;
  issues.push(issue);
}

function expectedBalanceAfter(
  balanceBefore: number,
  direction: string,
  amount: number,
) {
  return direction.toUpperCase() === "OUT"
    ? balanceBefore - amount
    : balanceBefore + amount;
}

export const getHealthCheck = async (
  _req: Request,
  res: Response,
) => {
  const startedAt = Date.now();

  try {
    const issues: HealthIssue[] = [];

    const [
      products,
      zeroCostBatches,
      saleItems,
      cashSessions,
      financialAccounts,
      debtSales,
      debtStateSales,
      unresolvedRewardSnapshots,
      unresolvedExchangeRewardSnapshots,
    ] = await Promise.all([
      prisma.products.findMany({
        where: {
          is_active: {
            not: false,
          },
          track_stock: true,
        },
        select: {
          id: true,
          sku: true,
          name: true,
          stock: true,
          stock_batches: {
            select: {
              qty_remaining: true,
            },
          },
        },
        orderBy: {
          name: "asc",
        },
      }),

      prisma.stock_batches.findMany({
        where: {
          qty_remaining: {
            gt: 0,
          },
          cost_price: {
            lte: 0,
          },
          products: {
            track_stock: true,
          },
        },
        select: {
          id: true,
          product_id: true,
          qty_remaining: true,
          cost_price: true,
          products: {
            select: {
              sku: true,
              name: true,
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      }),

      prisma.sale_items.findMany({
        where: {
          sales: {
            payment_status: {
              not: "CANCELLED",
            },
          },
          products: {
            track_stock: true,
          },
        },
        select: {
          id: true,
          sale_id: true,
          converted_qty: true,
          item_role: true,
          products: {
            select: {
              id: true,
              sku: true,
              name: true,
            },
          },
          sales: {
            select: {
              invoice_number: true,
              payment_status: true,
              transaction_type: true,
            },
          },
          sale_item_batches: {
            select: {
              qty: true,
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      }),

      prisma.cash_sessions.findMany({
        select: {
          id: true,
          session_date: true,
          status: true,
          opening_cash: true,
          expected_cash: true,
          closing_cash: true,
          difference: true,
          cash_entries: {
            select: {
              entry_type: true,
              category: true,
              amount: true,
              affect_cash: true,
            },
          },
        },
        orderBy: {
          session_date: "desc",
        },
      }),

      prisma.financial_accounts.findMany({
        where: {
          is_active: true,
        },
        select: {
          id: true,
          code: true,
          name: true,
          balance: true,
          entries: {
            select: {
              id: true,
              direction: true,
              amount: true,
              balance_before: true,
              balance_after: true,
              category: true,
              reference_type: true,
              reference_id: true,
              created_at: true,
            },
            orderBy: [
              {
                created_at: "asc",
              },
              {
                id: "asc",
              },
            ],
          },
        },
        orderBy: {
          id: "asc",
        },
      }),

      prisma.sales.findMany({
        where: {
          transaction_type: {
            in: ["DP", "DEBT", "OPENING_CUSTOMER_DEBT"],
          },
          payment_status: "PAID",
          cancelled_at: null,
        },
        select: {
          id: true,
          invoice_number: true,
          transaction_type: true,
          grand_total: true,
          customer_payments: {
            select: {
              payment_amount: true,
              payment_method: true,
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      }),

      prisma.sales.findMany({
        where: {
          cancelled_at: null,
          payment_status: {
            in: ["PAID", "PARTIAL", "DEBT"],
          },
        },
        select: {
          id: true,
          invoice_number: true,
          grand_total: true,
          paid_amount: true,
          remaining_amount: true,
          payment_status: true,
          transaction_type: true,
          returns: {
            select: {
              total_return: true,
            },
          },
          exchange_transactions: {
            select: {
              settlement_type: true,
              difference_amount: true,
              manual_difference: true,
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      }),

      prisma.sale_items.findMany({
        where: {
          reward_source: "LEGACY_UNRESOLVED",
          sales: {
            payment_status: { not: "CANCELLED" },
          },
        },
        select: {
          id: true,
          sale_id: true,
          qty: true,
          products: { select: { sku: true, name: true } },
          sales: { select: { invoice_number: true } },
        },
        orderBy: { id: "asc" },
      }),

      prisma.exchange_new_items.findMany({
        where: {
          reward_source: "LEGACY_UNRESOLVED",
        },
        select: {
          id: true,
          exchange_id: true,
          qty: true,
          products: { select: { sku: true, name: true } },
          exchange_transactions: {
            select: {
              exchange_number: true,
              sale_id: true,
            },
          },
        },
        orderBy: { id: "asc" },
      }),
    ]);

    // ============================================================
    // INVENTORY
    // ============================================================
    for (const product of products) {
      const productStock = toNumber(product.stock);
      const batchStock = product.stock_batches.reduce(
        (sum, batch) => sum + toNumber(batch.qty_remaining),
        0,
      );
      const difference = rounded(productStock - batchStock, 6);

      if (productStock > QTY_TOLERANCE && batchStock <= QTY_TOLERANCE) {
        addIssue(issues, {
          code: "STOCK_WITHOUT_ACTIVE_BATCH",
          severity: "CRITICAL",
          area: "INVENTORY",
          title: "Produk memiliki stok tanpa batch aktif",
          description: `${product.name} memiliki stok ${rounded(productStock, 6)}, tetapi total qty_remaining batch adalah 0. FIFO dan HPP dapat menjadi tidak akurat.`,
          entity_type: "PRODUCT",
          entity_id: product.id,
          reference: product.sku,
          expected: productStock,
          actual: batchStock,
          difference,
          action_path: "/products",
        });
        continue;
      }

      if (!nearlyEqual(productStock, batchStock, QTY_TOLERANCE)) {
        addIssue(issues, {
          code: "PRODUCT_BATCH_STOCK_MISMATCH",
          severity: "CRITICAL",
          area: "INVENTORY",
          title: "Stok produk berbeda dengan total batch",
          description: `${product.name}: products.stock ${rounded(productStock, 6)}, sedangkan total batch ${rounded(batchStock, 6)}.`,
          entity_type: "PRODUCT",
          entity_id: product.id,
          reference: product.sku,
          expected: batchStock,
          actual: productStock,
          difference,
          action_path: "/stock-adjustments",
        });
      }
    }

    for (const batch of zeroCostBatches) {
      addIssue(issues, {
        code: "ACTIVE_BATCH_ZERO_HPP",
        severity: "CRITICAL",
        area: "INVENTORY",
        title: "Batch aktif memiliki HPP nol",
        description: `${batch.products.name} memiliki batch #${batch.id} dengan sisa stok ${rounded(toNumber(batch.qty_remaining), 6)} dan HPP ${rounded(toNumber(batch.cost_price), 2)}.`,
        entity_type: "STOCK_BATCH",
        entity_id: batch.id,
        reference: batch.products.sku,
        expected: 0.01,
        actual: toNumber(batch.cost_price),
        action_path: "/products",
        metadata: {
          product_id: batch.product_id,
          qty_remaining: toNumber(batch.qty_remaining),
        },
      });
    }

    for (const item of saleItems) {
      const convertedQty = toNumber(item.converted_qty);
      const allocatedQty = item.sale_item_batches.reduce(
        (sum, batch) => sum + toNumber(batch.qty),
        0,
      );

      if (!nearlyEqual(convertedQty, allocatedQty, QTY_TOLERANCE)) {
        addIssue(issues, {
          code: "SALE_ITEM_BATCH_MISMATCH",
          severity: "CRITICAL",
          area: "SALES",
          title: "Alokasi FIFO item penjualan tidak lengkap",
          description: `${item.sales.invoice_number} · ${item.products.name}: qty terkonversi ${rounded(convertedQty, 6)}, alokasi batch ${rounded(allocatedQty, 6)}.`,
          entity_type: "SALE_ITEM",
          entity_id: item.id,
          reference: item.sales.invoice_number,
          expected: convertedQty,
          actual: allocatedQty,
          difference: rounded(convertedQty - allocatedQty, 6),
          action_path: `/sales/${item.sale_id}`,
          metadata: {
            product_id: item.products.id,
            sku: item.products.sku,
            item_role: item.item_role,
            payment_status: item.sales.payment_status,
            transaction_type: item.sales.transaction_type,
          },
        });
      }
    }

    // ============================================================
    // CASH
    // ============================================================
    for (const session of cashSessions) {
      /*
       * Untuk sesi OPEN, Cash Page menampilkan expected cash secara live dari
       * cash_entries. Kolom cash_sessions.expected_cash adalah snapshot dan
       * tidak wajib berubah setiap ada entry baru. Karena itu Health Check
       * hanya merekonsiliasi snapshot expected_cash untuk sesi CLOSED.
       */
      if (String(session.status || "").toUpperCase() !== "CLOSED") {
        continue;
      }

      const entryNet = session.cash_entries.reduce((sum, entry) => {
        if (entry.affect_cash === false) return sum;

        const normalizedCategory = String(entry.category || "")
          .trim()
          .toUpperCase();

        if (["THR_RESERVE", "THR_RELEASE"].includes(normalizedCategory)) {
          return sum;
        }

        const amount = toNumber(entry.amount);
        const entryType = String(entry.entry_type || "")
          .trim()
          .toUpperCase();

        return entryType === "OUT" ? sum - amount : sum + amount;
      }, 0);

      const recalculatedExpected = rounded(
        toNumber(session.opening_cash) + entryNet,
        2,
      );
      const storedExpected = toNumber(session.expected_cash);

      if (!nearlyEqual(recalculatedExpected, storedExpected)) {
        const dateLabel = new Date(session.session_date).toLocaleDateString(
          "id-ID",
        );

        addIssue(issues, {
          code: "CASH_SESSION_EXPECTED_MISMATCH",
          severity: "WARNING",
          area: "CASH",
          title: "Snapshot expected cash sesi tertutup perlu disinkronkan",
          description: `Sesi kas tertutup ${dateLabel}: expected tersimpan ${storedExpected}, hasil hitung ulang dari cash entries ${recalculatedExpected}.`,
          entity_type: "CASH_SESSION",
          entity_id: session.id,
          reference: dateLabel,
          expected: recalculatedExpected,
          actual: storedExpected,
          difference: rounded(storedExpected - recalculatedExpected, 2),
          action_path: "/cash",
          metadata: {
            status: session.status,
            closing_cash:
              session.closing_cash === null
                ? null
                : toNumber(session.closing_cash),
            stored_difference:
              session.difference === null
                ? null
                : toNumber(session.difference),
          },
        });
      }
    }

    // ============================================================
    // FINANCE LEDGER
    // ============================================================
    for (const account of financialAccounts) {
      let previousBalanceAfter: number | null = null;

      for (const entry of account.entries) {
        const balanceBefore = toNumber(entry.balance_before);
        const balanceAfter = toNumber(entry.balance_after);
        const amount = toNumber(entry.amount);
        const calculatedAfter = rounded(
          expectedBalanceAfter(balanceBefore, entry.direction, amount),
          2,
        );

        if (!nearlyEqual(calculatedAfter, balanceAfter)) {
          addIssue(issues, {
            code: "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH",
            severity: "CRITICAL",
            area: "FINANCE",
            title: "Perhitungan saldo mutasi keuangan tidak cocok",
            description: `${account.name} entry #${entry.id}: balance_after tidak sesuai direction dan amount.`,
            entity_type: "FINANCIAL_ENTRY",
            entity_id: entry.id,
            reference: account.code,
            expected: calculatedAfter,
            actual: balanceAfter,
            difference: rounded(balanceAfter - calculatedAfter, 2),
            action_path: "/finance",
            metadata: {
              category: entry.category,
              direction: entry.direction,
              amount,
              reference_type: entry.reference_type,
              reference_id: entry.reference_id,
            },
          });
        }

        if (
          previousBalanceAfter !== null &&
          !nearlyEqual(balanceBefore, previousBalanceAfter)
        ) {
          addIssue(issues, {
            code: "FINANCIAL_LEDGER_CHAIN_BROKEN",
            severity: "CRITICAL",
            area: "FINANCE",
            title: "Rantai saldo ledger terputus",
            description: `${account.name} entry #${entry.id}: balance_before tidak sama dengan balance_after entry sebelumnya.`,
            entity_type: "FINANCIAL_ENTRY",
            entity_id: entry.id,
            reference: account.code,
            expected: previousBalanceAfter,
            actual: balanceBefore,
            difference: rounded(balanceBefore - previousBalanceAfter, 2),
            action_path: "/finance",
          });
        }

        previousBalanceAfter = balanceAfter;
      }

      const accountBalance = toNumber(account.balance);
      const ledgerBalance =
        account.entries.length > 0
          ? toNumber(account.entries[account.entries.length - 1].balance_after)
          : accountBalance;

      if (!nearlyEqual(accountBalance, ledgerBalance)) {
        addIssue(issues, {
          code: "FINANCIAL_ACCOUNT_BALANCE_MISMATCH",
          severity: "CRITICAL",
          area: "FINANCE",
          title: "Saldo akun berbeda dengan ledger terakhir",
          description: `${account.name}: saldo akun ${accountBalance}, sedangkan saldo akhir ledger ${ledgerBalance}.`,
          entity_type: "FINANCIAL_ACCOUNT",
          entity_id: account.id,
          reference: account.code,
          expected: ledgerBalance,
          actual: accountBalance,
          difference: rounded(accountBalance - ledgerBalance, 2),
          action_path: "/finance",
        });
      }
    }

    // ============================================================
    // OWNER WITHDRAWAL REVIEW
    // ============================================================
    // Pengambilan owner adalah transaksi manual. Ledger dapat tetap seimbang
    // walaupun user tanpa sengaja mencatat transaksi yang sama dua kali.
    // Karena kebijakan toko menyebutnya "pengambilan owner bulanan", lebih dari
    // satu entry dalam bulan yang sama ditandai sebagai WARNING untuk review
    // manual. Sistem TIDAK menghapus atau mengubah data secara otomatis.
    const ownerWithdrawalByMonth = new Map<
      string,
      Array<{
        id: number;
        account_code: string;
        account_name: string;
        amount: number;
        created_at: Date | null;
      }>
    >();

    for (const account of financialAccounts) {
      for (const entry of account.entries) {
        if (
          String(entry.category || "").trim().toUpperCase() !==
          "OWNER_WITHDRAWAL"
        ) {
          continue;
        }

        const createdAt = entry.created_at ? new Date(entry.created_at) : null;

        if (!createdAt || Number.isNaN(createdAt.getTime())) continue;

        const wibDate = new Date(createdAt.getTime() + 7 * 60 * 60 * 1000);
        const monthKey = `${wibDate.getUTCFullYear()}-${String(
          wibDate.getUTCMonth() + 1,
        ).padStart(2, "0")}`;
        const rows = ownerWithdrawalByMonth.get(monthKey) || [];

        rows.push({
          id: entry.id,
          account_code: account.code,
          account_name: account.name,
          amount: toNumber(entry.amount),
          created_at: createdAt,
        });
        ownerWithdrawalByMonth.set(monthKey, rows);
      }
    }

    for (const [monthKey, rows] of ownerWithdrawalByMonth.entries()) {
      if (rows.length <= 1) continue;

      const sortedRows = [...rows].sort(
        (a, b) =>
          (a.created_at?.getTime() || 0) - (b.created_at?.getTime() || 0) ||
          a.id - b.id,
      );
      const latest = sortedRows[sortedRows.length - 1];
      const totalAmount = sortedRows.reduce(
        (sum, row) => sum + row.amount,
        0,
      );
      const [yearText, monthText] = monthKey.split("-");
      const monthLabel = new Date(
        Date.UTC(Number(yearText), Number(monthText) - 1, 1),
      ).toLocaleDateString("id-ID", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });

      addIssue(issues, {
        code: "OWNER_WITHDRAWAL_MULTIPLE_IN_MONTH",
        severity: "WARNING",
        area: "FINANCE",
        title: "Lebih dari satu pengambilan owner dalam satu bulan",
        description:
          `${monthLabel}: ditemukan ${sortedRows.length} entry pengambilan owner ` +
          `dengan total ${rounded(totalAmount, 2)}. Ini belum tentu duplikat, ` +
          "tetapi perlu diperiksa manual sebelum menambah transaksi baru.",
        entity_type: "FINANCIAL_ENTRY",
        entity_id: latest.id,
        reference: monthKey,
        action_path: "/finance",
        metadata: {
          month: monthKey,
          entry_count: sortedRows.length,
          total_amount: rounded(totalAmount, 2),
          entries: sortedRows.map((row) => ({
            id: row.id,
            account_code: row.account_code,
            account_name: row.account_name,
            amount: rounded(row.amount, 2),
            created_at: row.created_at?.toISOString() || null,
          })),
        },
      });
    }

    // ============================================================
    // CUSTOMER DEBT CASH SETTLEMENT
    // ============================================================
    const debtSaleIds = debtSales.map((sale) => sale.id);
    const settlementEntries = debtSaleIds.length
      ? await prisma.cash_entries.findMany({
          where: {
            reference_type: "SALE_SETTLEMENT",
            reference_id: {
              in: debtSaleIds,
            },
          },
          select: {
            reference_id: true,
            amount: true,
          },
        })
      : [];

    const settlementBySale = new Map<number, number>();
    for (const entry of settlementEntries) {
      if (!entry.reference_id) continue;
      settlementBySale.set(
        entry.reference_id,
        (settlementBySale.get(entry.reference_id) || 0) +
          toNumber(entry.amount),
      );
    }

    for (const sale of debtSales) {
      const expectedCashSettlement = sale.customer_payments.reduce(
        (sum, payment) => {
          const method = String(payment.payment_method || "")
            .trim()
            .toUpperCase();
          const amount = toNumber(payment.payment_amount);

          return method === "CASH" && amount > 0 ? sum + amount : sum;
        },
        0,
      );
      const actualSettlement = settlementBySale.get(sale.id) || 0;

      if (
        expectedCashSettlement > MONEY_TOLERANCE &&
        !nearlyEqual(expectedCashSettlement, actualSettlement)
      ) {
        addIssue(issues, {
          code: "CUSTOMER_DEBT_CASH_SETTLEMENT_MISMATCH",
          severity: "CRITICAL",
          area: "DEBT",
          title: "Pelunasan CASH piutang tidak masuk penuh ke Kas Harian",
          description: `${sale.invoice_number}: total pembayaran CASH ${expectedCashSettlement}, SALE_SETTLEMENT ${actualSettlement}.`,
          entity_type: "SALE",
          entity_id: sale.id,
          reference: sale.invoice_number,
          expected: rounded(expectedCashSettlement, 2),
          actual: rounded(actualSettlement, 2),
          difference: rounded(actualSettlement - expectedCashSettlement, 2),
          action_path: `/sales/${sale.id}`,
          metadata: {
            transaction_type: sale.transaction_type,
            grand_total: toNumber(sale.grand_total),
          },
        });
      }
    }

    // ============================================================
    // DEBT STATUS
    // ============================================================
    for (const sale of debtStateSales) {
      /*
       * sales.grand_total adalah total transaksi awal. Retur dan exchange
       * dapat mengubah nilai transaksi akhirnya, sehingga validasi piutang
       * harus memakai finalRevenue yang sama dengan Dashboard/Report/Sale
       * Detail, bukan grand_total mentah.
       */
      const financial = calculateSaleFinancialSummary(sale);
      const originalTotal = toNumber(sale.grand_total);
      const total = financial.finalBillableTotal;
      const paid = toNumber(sale.paid_amount);
      const remaining = toNumber(sale.remaining_amount);
      const status = String(sale.payment_status || "").toUpperCase();
      const amountMismatch = !nearlyEqual(total, paid + remaining);
      const statusMismatch =
        (status === "PAID" && remaining > MONEY_TOLERANCE) ||
        (["PARTIAL", "DEBT"].includes(status) &&
          remaining <= MONEY_TOLERANCE);

      if (amountMismatch || statusMismatch) {
        addIssue(issues, {
          code: "SALE_DEBT_STATUS_MISMATCH",
          severity: "WARNING",
          area: "DEBT",
          title: "Status atau nominal piutang tidak sinkron",
          description: `${sale.invoice_number}: total final ${total}, dibayar ${paid}, sisa ${remaining}, status ${status}.`,
          entity_type: "SALE",
          entity_id: sale.id,
          reference: sale.invoice_number,
          expected: rounded(total, 2),
          actual: rounded(paid + remaining, 2),
          difference: rounded(paid + remaining - total, 2),
          action_path: `/sales/${sale.id}`,
          metadata: {
            payment_status: status,
            transaction_type: sale.transaction_type,
            amount_mismatch: amountMismatch,
            status_mismatch: statusMismatch,
            original_total: rounded(originalTotal, 2),
            return_revenue: rounded(financial.returnRevenue, 2),
            exchange_adjustment: rounded(
              financial.exchangeAdjustment,
              2,
            ),
            final_revenue: rounded(financial.finalRevenue, 2),
            pass_through_total: rounded(financial.passThroughTotal, 2),
            final_billable_total: rounded(financial.finalBillableTotal, 2),
          },
        });
      }
    }

    const severityRank: Record<HealthSeverity, number> = {
      CRITICAL: 0,
      WARNING: 1,
      INFO: 2,
    };

    // ============================================================
    // REWARD SNAPSHOT
    // ============================================================
    for (const item of unresolvedRewardSnapshots) {
      addIssue(issues, {
        code: "LEGACY_REWARD_SNAPSHOT_UNRESOLVED",
        severity: "WARNING",
        area: "REWARD",
        title: "Snapshot reward transaksi lama belum dapat dibuktikan",
        description:
          `${item.products.name} pada invoice ${item.sales.invoice_number} memiliki ledger reward lama yang ambigu. ` +
          "Bubiq tidak menebak nominalnya agar saldo customer tetap aman. Review item ini sebelum retur atau exchange.",
        entity_type: "SALE_ITEM",
        entity_id: item.id,
        reference: item.sales.invoice_number,
        action_path: `/sales/${item.sale_id}`,
        metadata: {
          product_sku: item.products.sku,
          product_name: item.products.name,
          qty: toNumber(item.qty),
        },
      });
    }

    for (const item of unresolvedExchangeRewardSnapshots) {
      addIssue(issues, {
        code: "LEGACY_EXCHANGE_REWARD_SNAPSHOT_UNRESOLVED",
        severity: "WARNING",
        area: "REWARD",
        title: "Snapshot reward exchange lama belum dapat dibuktikan",
        description:
          `${item.products.name} pada exchange ${item.exchange_transactions.exchange_number} belum memiliki snapshot reward historis yang pasti. ` +
          "Bubiq tidak mengubah ledger lama dan menandai item ini untuk review manual.",
        entity_type: "EXCHANGE_NEW_ITEM",
        entity_id: item.id,
        reference: item.exchange_transactions.exchange_number,
        action_path: "/returnexchangehistory",
        metadata: {
          exchange_id: item.exchange_id,
          sale_id: item.exchange_transactions.sale_id,
          product_sku: item.products.sku,
          product_name: item.products.name,
          qty: toNumber(item.qty),
        },
      });
    }

    issues.sort((a, b) => {
      return (
        severityRank[a.severity] - severityRank[b.severity] ||
        a.area.localeCompare(b.area) ||
        a.code.localeCompare(b.code) ||
        (a.entity_id || 0) - (b.entity_id || 0)
      );
    });

    const summary = issues.reduce(
      (result, issue) => {
        result.total += 1;
        result.by_severity[issue.severity] += 1;
        result.by_area[issue.area] += 1;
        return result;
      },
      {
        total: 0,
        by_severity: {
          CRITICAL: 0,
          WARNING: 0,
          INFO: 0,
        } as Record<HealthSeverity, number>,
        by_area: {
          INVENTORY: 0,
          SALES: 0,
          CASH: 0,
          FINANCE: 0,
          DEBT: 0,
          REWARD: 0,
        } as Record<HealthArea, number>,
      },
    );

    return res.json({
      status:
        summary.by_severity.CRITICAL > 0
          ? "CRITICAL"
          : summary.by_severity.WARNING > 0
            ? "WARNING"
            : "HEALTHY",
      generated_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
      read_only: true,
      truncated: issues.length >= MAX_ISSUES,
      summary,
      checks: {
        products_checked: products.length,
        zero_cost_batches_checked: zeroCostBatches.length,
        sale_items_checked: saleItems.length,
        cash_sessions_checked: cashSessions.length,
        financial_accounts_checked: financialAccounts.length,
        paid_debt_sales_checked: debtSales.length,
        debt_state_sales_checked: debtStateSales.length,
        unresolved_reward_snapshots_checked: unresolvedRewardSnapshots.length,
        unresolved_exchange_reward_snapshots_checked:
          unresolvedExchangeRewardSnapshots.length,
      },
      issues,
    });
  } catch (error) {
    console.error("Health Check gagal:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menjalankan Bubiq Health Check",
    });
  }
};
