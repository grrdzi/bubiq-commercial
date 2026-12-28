import { Request, Response } from "express";

import prisma from "../config/prisma";

type EnrichedActivity = {
  display_title: string;
  display_summary: string;
  amount: number | null;
  route: string | null;
};

type SaleActivityRecord = {
  id: number;
  invoice_number: string;
  customer_name: string | null;
  grand_total: unknown;
  paid_amount: unknown;
  remaining_amount: unknown;
  payment_status: string | null;
};

type PurchaseActivityRecord = {
  id: number;
  supplier_invoice: string | null;
  grand_total: unknown;
  paid_amount: unknown;
  remaining_amount: unknown;
  payment_status: string;
  suppliers: {
    supplier_name: string;
  };
};

type CashSessionActivityRecord = {
  id: number;
  opening_cash: unknown;
  closing_cash: unknown;
  expected_cash: unknown;
  difference: unknown;
  carry_forward_cash: unknown;
  cash_withdrawn: unknown;
  status: string;
};

type ProductActivityRecord = {
  id: number;
  sku: string;
  name: string;
  stock: unknown;
  base_unit: string;
};

type ReturnActivityRecord = {
  id: number;
  total_return: unknown;
  sales: {
    id: number;
    invoice_number: string;
    customer_name: string | null;
  };
};

type ExchangeActivityRecord = {
  id: number;
  exchange_number: string;
  difference_amount: unknown;
  manual_difference: unknown;
  settlement_type: string;
  written_off_amount: unknown;
  sales: {
    id: number;
    invoice_number: string;
  };
  customers: {
    customer_name: string;
  } | null;
};

type SupplierReturnActivityRecord = {
  id: number;
  return_number: string | null;
  total_return: unknown;
  status: string;
  suppliers: {
    supplier_name: string;
  };
};

type CustomerPaymentActivityRecord = {
  id: number;
  sale_id: number;
  payment_amount: unknown;
  payment_date: Date | null;
  created_by: number | null;
};

type PurchasePaymentActivityRecord = {
  id: number;
  purchase_id: number;
  payment_amount: unknown;
  payment_date: Date | null;
  created_by: number | null;
};

type AdjustmentMovementActivityRecord = {
  id: number;
  product_id: number;
  before_stock: unknown;
  after_stock: unknown;
  qty: unknown;
  movement_type: string;
  created_at: Date | null;
};

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatRupiah(value: unknown) {
  const amount = Math.abs(toNumber(value));

  return `Rp${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(amount)}`;
}

function formatSignedRupiah(value: unknown) {
  const amount = toNumber(value);

  if (amount > 0) {
    return `+${formatRupiah(amount)}`;
  }

  if (amount < 0) {
    return `-${formatRupiah(amount)}`;
  }

  return formatRupiah(0);
}

function joinSegments(
  ...segments: Array<string | null | undefined | false>
) {
  return segments
    .map((segment) => String(segment || "").trim())
    .filter(Boolean)
    .join(" | ");
}

function uniqueIds(values: Array<number | null | undefined>) {
  return [
    ...new Set(
      values.filter(
        (value): value is number =>
          Number.isInteger(value) && Number(value) > 0,
      ),
    ),
  ];
}

function getUserName(log: {
  users?: {
    name?: string | null;
    username?: string | null;
  } | null;
}) {
  return (
    log.users?.name?.trim() ||
    log.users?.username?.trim() ||
    "System"
  );
}

function getDefaultTitle(action: string) {
  const titles: Record<string, string> = {
    CREATE_SALE: "Penjualan Baru",
    PAY_CUSTOMER_DEBT: "Pembayaran Piutang",
    VOID_SALE: "Void Penjualan",
    CANCEL_DEBT_SALE: "Pembatalan Invoice Hutang",
    RETURN_SALE: "Retur Penjualan",
    EXCHANGE_SALE: "Tukar Barang",
    WRITE_OFF_EXCHANGE_DEBT: "Penghapusan Piutang Exchange",

    CREATE_PURCHASE: "Pembelian Barang",
    UPDATE_PURCHASE: "Perubahan Pembelian",
    PAY_SUPPLIER_DEBT: "Pembayaran Hutang Supplier",
    VOID_PURCHASE: "Pembatalan Pembelian",
    SUPPLIER_RETURN: "Retur Supplier",

    OPEN_CASH: "Buka Kas",
    CLOSE_CASH: "Tutup Kas",
    REOPEN_CASH: "Buka Kembali Kas",
    APPROVE_CASH_DIFFERENCE_LOSS:
      "Selisih Kas Menjadi Kerugian",
    IGNORE_CASH_DIFFERENCE: "Selisih Kas Diabaikan",

    CREATE_PRODUCT: "Produk Baru",
    UPDATE_PRODUCT: "Perubahan Produk",
    STOCK_ADJUSTMENT: "Stock Adjustment",
    REPRINT_RECEIPT: "Cetak Ulang Nota",

    INITIALIZE_FINANCE_ACCOUNTS: "Setup Akun Dana Usaha",
    CREATE_OPENING_BALANCE: "Saldo Awal Dana Usaha",
    CREATE_FINANCE_ADJUSTMENT: "Koreksi Saldo Dana Usaha",
    TRANSFER_BUSINESS_FUND: "Transfer Dana Usaha",
    CREATE_OPERATIONAL_EXPENSE: "Biaya Operasional",
    CREATE_OWNER_WITHDRAWAL: "Pengambilan Owner",
    CREATE_NON_PROFIT_OUTFLOW:
      "Pengeluaran Tidak Potong Profit",
    MONEY_EXCHANGE: "Tukar Uang",
  };

  return (
    titles[action] ||
    action
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (character: string) =>
        character.toUpperCase(),
      )
  );
}

function findClosestByDate<
  T extends {
    payment_date?: Date | null;
    created_at?: Date | null;
  },
>(items: T[], activityDate?: Date | null) {
  if (items.length === 0) return null;
  if (!activityDate) return items[0];

  const activityTime = activityDate.getTime();

  return [...items].sort((a, b) => {
    const aDate = a.payment_date || a.created_at;
    const bDate = b.payment_date || b.created_at;

    const aDifference = aDate
      ? Math.abs(aDate.getTime() - activityTime)
      : Number.MAX_SAFE_INTEGER;

    const bDifference = bDate
      ? Math.abs(bDate.getTime() - activityTime)
      : Number.MAX_SAFE_INTEGER;

    return aDifference - bDifference;
  })[0];
}

export const getActivityLogs = async (
  req: Request,
  res: Response,
) => {
  try {
    const requestedLimit = Number(req.query.limit || 100);
    const limit = Math.min(
      Math.max(
        Number.isFinite(requestedLimit)
          ? Math.trunc(requestedLimit)
          : 100,
        1,
      ),
      200,
    );

    const logs = await prisma.activity_logs.findMany({
      orderBy: {
        created_at: "desc",
      },
      take: limit,
      include: {
        users: {
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
          },
        },
      },
    });

    const saleIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "SALE" ||
            [
              "CREATE_SALE",
              "PAY_CUSTOMER_DEBT",
              "VOID_SALE",
              "CANCEL_DEBT_SALE",
              "REPRINT_RECEIPT",
            ].includes(log.action),
        )
        .map((log) => log.reference_id),
    );

    const purchaseIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "PURCHASE" ||
            [
              "CREATE_PURCHASE",
              "UPDATE_PURCHASE",
              "PAY_SUPPLIER_DEBT",
              "VOID_PURCHASE",
            ].includes(log.action),
        )
        .map((log) => log.reference_id),
    );

    const cashSessionIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "CASH_SESSION" ||
            [
              "OPEN_CASH",
              "CLOSE_CASH",
              "REOPEN_CASH",
              "APPROVE_CASH_DIFFERENCE_LOSS",
              "IGNORE_CASH_DIFFERENCE",
            ].includes(log.action),
        )
        .map((log) => log.reference_id),
    );

    const productIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "PRODUCT" ||
            [
              "CREATE_PRODUCT",
              "UPDATE_PRODUCT",
              "STOCK_ADJUSTMENT",
            ].includes(log.action),
        )
        .map((log) => log.reference_id),
    );

    const returnIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "RETURN" ||
            log.action === "RETURN_SALE",
        )
        .map((log) => log.reference_id),
    );

    const exchangeIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "EXCHANGE" ||
            [
              "EXCHANGE_SALE",
              "WRITE_OFF_EXCHANGE_DEBT",
            ].includes(log.action),
        )
        .map((log) => log.reference_id),
    );

    const supplierReturnIds = uniqueIds(
      logs
        .filter(
          (log) =>
            log.reference_type === "SUPPLIER_RETURN" ||
            log.action === "SUPPLIER_RETURN",
        )
        .map((log) => log.reference_id),
    );

    const [
      sales,
      purchases,
      cashSessions,
      products,
      returns,
      exchanges,
      supplierReturns,
      customerPayments,
      purchasePayments,
      adjustmentMovements,
    ] = (await Promise.all([
      saleIds.length
        ? prisma.sales.findMany({
            where: {
              id: {
                in: saleIds,
              },
            },
            select: {
              id: true,
              invoice_number: true,
              customer_name: true,
              grand_total: true,
              paid_amount: true,
              remaining_amount: true,
              payment_status: true,
            },
          })
        : Promise.resolve([]),

      purchaseIds.length
        ? prisma.purchases.findMany({
            where: {
              id: {
                in: purchaseIds,
              },
            },
            select: {
              id: true,
              supplier_invoice: true,
              grand_total: true,
              paid_amount: true,
              remaining_amount: true,
              payment_status: true,
              suppliers: {
                select: {
                  supplier_name: true,
                },
              },
            },
          })
        : Promise.resolve([]),

      cashSessionIds.length
        ? prisma.cash_sessions.findMany({
            where: {
              id: {
                in: cashSessionIds,
              },
            },
            select: {
              id: true,
              opening_cash: true,
              closing_cash: true,
              expected_cash: true,
              difference: true,
              carry_forward_cash: true,
              cash_withdrawn: true,
              status: true,
            },
          })
        : Promise.resolve([]),

      productIds.length
        ? prisma.products.findMany({
            where: {
              id: {
                in: productIds,
              },
            },
            select: {
              id: true,
              sku: true,
              name: true,
              stock: true,
              base_unit: true,
            },
          })
        : Promise.resolve([]),

      returnIds.length
        ? prisma.returns.findMany({
            where: {
              id: {
                in: returnIds,
              },
            },
            select: {
              id: true,
              total_return: true,
              sales: {
                select: {
                  id: true,
                  invoice_number: true,
                  customer_name: true,
                },
              },
            },
          })
        : Promise.resolve([]),

      exchangeIds.length
        ? prisma.exchange_transactions.findMany({
            where: {
              id: {
                in: exchangeIds,
              },
            },
            select: {
              id: true,
              exchange_number: true,
              difference_amount: true,
              manual_difference: true,
              settlement_type: true,
              written_off_amount: true,
              sales: {
                select: {
                  id: true,
                  invoice_number: true,
                },
              },
              customers: {
                select: {
                  customer_name: true,
                },
              },
            },
          })
        : Promise.resolve([]),

      supplierReturnIds.length
        ? prisma.supplier_returns.findMany({
            where: {
              id: {
                in: supplierReturnIds,
              },
            },
            select: {
              id: true,
              return_number: true,
              total_return: true,
              status: true,
              suppliers: {
                select: {
                  supplier_name: true,
                },
              },
            },
          })
        : Promise.resolve([]),

      saleIds.length
        ? prisma.customer_payments.findMany({
            where: {
              sale_id: {
                in: saleIds,
              },
            },
            select: {
              id: true,
              sale_id: true,
              payment_amount: true,
              payment_date: true,
              created_by: true,
            },
            orderBy: {
              payment_date: "desc",
            },
          })
        : Promise.resolve([]),

      purchaseIds.length
        ? prisma.purchase_payments.findMany({
            where: {
              purchase_id: {
                in: purchaseIds,
              },
            },
            select: {
              id: true,
              purchase_id: true,
              payment_amount: true,
              payment_date: true,
              created_by: true,
            },
            orderBy: {
              payment_date: "desc",
            },
          })
        : Promise.resolve([]),

      productIds.length
        ? prisma.stock_movements.findMany({
            where: {
              product_id: {
                in: productIds,
              },
              reference_type: "STOCK_ADJUSTMENT",
            },
            select: {
              id: true,
              product_id: true,
              before_stock: true,
              after_stock: true,
              qty: true,
              movement_type: true,
              created_at: true,
            },
            orderBy: {
              created_at: "desc",
            },
          })
        : Promise.resolve([]),
    ])) as [
      SaleActivityRecord[],
      PurchaseActivityRecord[],
      CashSessionActivityRecord[],
      ProductActivityRecord[],
      ReturnActivityRecord[],
      ExchangeActivityRecord[],
      SupplierReturnActivityRecord[],
      CustomerPaymentActivityRecord[],
      PurchasePaymentActivityRecord[],
      AdjustmentMovementActivityRecord[],
    ];

    const salesById = new Map(
      sales.map((sale) => [sale.id, sale]),
    );

    const purchasesById = new Map(
      purchases.map((purchase) => [
        purchase.id,
        purchase,
      ]),
    );

    const cashSessionsById = new Map(
      cashSessions.map((session) => [
        session.id,
        session,
      ]),
    );

    const productsById = new Map(
      products.map((product) => [
        product.id,
        product,
      ]),
    );

    const returnsById = new Map(
      returns.map((saleReturn) => [
        saleReturn.id,
        saleReturn,
      ]),
    );

    const exchangesById = new Map(
      exchanges.map((exchange) => [
        exchange.id,
        exchange,
      ]),
    );

    const supplierReturnsById = new Map(
      supplierReturns.map((supplierReturn) => [
        supplierReturn.id,
        supplierReturn,
      ]),
    );

    const customerPaymentsBySaleId = new Map<
      number,
      CustomerPaymentActivityRecord[]
    >();

    for (const payment of customerPayments) {
      const current =
        customerPaymentsBySaleId.get(payment.sale_id) || [];

      current.push(payment);
      customerPaymentsBySaleId.set(
        payment.sale_id,
        current,
      );
    }

    const purchasePaymentsByPurchaseId = new Map<
      number,
      PurchasePaymentActivityRecord[]
    >();

    for (const payment of purchasePayments) {
      const current =
        purchasePaymentsByPurchaseId.get(
          payment.purchase_id,
        ) || [];

      current.push(payment);
      purchasePaymentsByPurchaseId.set(
        payment.purchase_id,
        current,
      );
    }

    const adjustmentMovementsByProductId = new Map<
      number,
      AdjustmentMovementActivityRecord[]
    >();

    for (const movement of adjustmentMovements) {
      const current =
        adjustmentMovementsByProductId.get(
          movement.product_id,
        ) || [];

      current.push(movement);
      adjustmentMovementsByProductId.set(
        movement.product_id,
        current,
      );
    }

    const enrichedLogs = logs.map((log) => {
      const userName = getUserName(log);
      const action = log.action || "";
      const referenceId = Number(log.reference_id || 0);

      let enriched: EnrichedActivity = {
        display_title: getDefaultTitle(action),
        display_summary:
          log.description?.trim() ||
          joinSegments(userName, getDefaultTitle(action)),
        amount: null,
        route: null,
      };

      if (
        [
          "CREATE_SALE",
          "PAY_CUSTOMER_DEBT",
          "VOID_SALE",
          "CANCEL_DEBT_SALE",
          "REPRINT_RECEIPT",
        ].includes(action)
      ) {
        const sale = salesById.get(referenceId);

        if (sale) {
          const invoice = sale.invoice_number || `#${sale.id}`;
          const total = toNumber(sale.grand_total);

          if (action === "CREATE_SALE") {
            enriched = {
              display_title: "Penjualan Baru",
              display_summary: joinSegments(
                invoice,
                userName,
                formatRupiah(total),
              ),
              amount: total,
              route: `/sales/${sale.id}`,
            };
          }

          if (action === "PAY_CUSTOMER_DEBT") {
            const payment = findClosestByDate(
              customerPaymentsBySaleId.get(sale.id) || [],
              log.created_at,
            );

            const paymentAmount = payment
              ? toNumber(payment.payment_amount)
              : 0;

            enriched = {
              display_title: "Pembayaran Piutang",
              display_summary: joinSegments(
                invoice,
                userName,
                paymentAmount > 0
                  ? `Bayar ${formatRupiah(paymentAmount)}`
                  : "Pembayaran Dicatat",
              ),
              amount: paymentAmount || null,
              route: `/sales/${sale.id}`,
            };
          }

          if (action === "VOID_SALE") {
            enriched = {
              display_title: "Void Penjualan",
              display_summary: joinSegments(
                invoice,
                userName,
                `Void ${formatRupiah(total)}`,
              ),
              amount: total,
              route: `/sales/${sale.id}`,
            };
          }

          if (action === "CANCEL_DEBT_SALE") {
            enriched = {
              display_title: "Pembatalan Invoice Hutang",
              display_summary: joinSegments(
                invoice,
                userName,
                `Batalkan ${formatRupiah(total)}`,
              ),
              amount: total,
              route: `/sales/${sale.id}`,
            };
          }

          if (action === "REPRINT_RECEIPT") {
            enriched = {
              display_title: "Cetak Ulang Nota",
              display_summary: joinSegments(
                invoice,
                userName,
                formatRupiah(total),
              ),
              amount: total,
              route: `/sales/${sale.id}`,
            };
          }
        }
      }

      if (action === "RETURN_SALE") {
        const saleReturn = returnsById.get(referenceId);

        if (saleReturn) {
          const amount = toNumber(saleReturn.total_return);

          enriched = {
            display_title: "Retur Penjualan",
            display_summary: joinSegments(
              saleReturn.sales?.invoice_number ||
                `Retur #${saleReturn.id}`,
              userName,
              `Retur ${formatRupiah(amount)}`,
            ),
            amount,
            route: saleReturn.sales?.id
              ? `/sales/${saleReturn.sales.id}`
              : "/returnexchangehistory",
          };
        }
      }

      if (
        ["EXCHANGE_SALE", "WRITE_OFF_EXCHANGE_DEBT"].includes(
          action,
        )
      ) {
        const exchange = exchangesById.get(referenceId);

        if (exchange) {
          const difference = toNumber(
            exchange.manual_difference ??
              exchange.difference_amount,
          );

          const settlementLabel =
            exchange.settlement_type === "ADDITIONAL_PAYMENT"
              ? `Tambah ${formatRupiah(difference)}`
              : exchange.settlement_type === "REFUND"
                ? `Refund ${formatRupiah(difference)}`
                : "Tanpa Selisih";

          const writtenOff = toNumber(
            exchange.written_off_amount,
          );

          enriched = {
            display_title:
              action === "WRITE_OFF_EXCHANGE_DEBT"
                ? "Penghapusan Piutang Exchange"
                : "Tukar Barang",
            display_summary: joinSegments(
              exchange.exchange_number ||
                `Exchange #${exchange.id}`,
              userName,
              exchange.sales?.invoice_number,
              action === "WRITE_OFF_EXCHANGE_DEBT"
                ? `Hapus Piutang ${formatRupiah(writtenOff)}`
                : settlementLabel,
            ),
            amount:
              action === "WRITE_OFF_EXCHANGE_DEBT"
                ? writtenOff
                : Math.abs(difference),
            route: exchange.sales?.id
              ? `/sales/${exchange.sales.id}`
              : "/returnexchangehistory",
          };
        }
      }

      if (
        [
          "CREATE_PURCHASE",
          "UPDATE_PURCHASE",
          "PAY_SUPPLIER_DEBT",
          "VOID_PURCHASE",
        ].includes(action)
      ) {
        const purchase = purchasesById.get(referenceId);

        if (purchase) {
          const supplierInvoice =
            purchase.supplier_invoice || `#${purchase.id}`;

          const supplierName =
            purchase.suppliers?.supplier_name || "Supplier";

          const total = toNumber(purchase.grand_total);

          if (action === "CREATE_PURCHASE") {
            enriched = {
              display_title: "Pembelian Barang",
              display_summary: joinSegments(
                supplierInvoice,
                userName,
                supplierName,
                formatRupiah(total),
              ),
              amount: total,
              route: `/purchases/${purchase.id}`,
            };
          }

          if (action === "UPDATE_PURCHASE") {
            enriched = {
              display_title: "Perubahan Pembelian",
              display_summary: joinSegments(
                supplierInvoice,
                userName,
                supplierName,
                `Total ${formatRupiah(total)}`,
              ),
              amount: total,
              route: `/purchases/${purchase.id}`,
            };
          }

          if (action === "PAY_SUPPLIER_DEBT") {
            const payment = findClosestByDate(
              purchasePaymentsByPurchaseId.get(
                purchase.id,
              ) || [],
              log.created_at,
            );

            const paymentAmount = payment
              ? toNumber(payment.payment_amount)
              : 0;

            enriched = {
              display_title: "Pembayaran Hutang Supplier",
              display_summary: joinSegments(
                supplierInvoice,
                userName,
                supplierName,
                paymentAmount > 0
                  ? `Bayar ${formatRupiah(paymentAmount)}`
                  : "Pembayaran Dicatat",
              ),
              amount: paymentAmount || null,
              route: `/purchases/${purchase.id}`,
            };
          }

          if (action === "VOID_PURCHASE") {
            enriched = {
              display_title: "Pembatalan Pembelian",
              display_summary: joinSegments(
                supplierInvoice,
                userName,
                supplierName,
                `Void ${formatRupiah(total)}`,
              ),
              amount: total,
              route: `/purchases/${purchase.id}`,
            };
          }
        }
      }

      if (action === "SUPPLIER_RETURN") {
        const supplierReturn =
          supplierReturnsById.get(referenceId);

        if (supplierReturn) {
          const amount = toNumber(
            supplierReturn.total_return,
          );

          enriched = {
            display_title: "Retur Supplier",
            display_summary: joinSegments(
              supplierReturn.return_number ||
                `Retur #${supplierReturn.id}`,
              userName,
              supplierReturn.suppliers?.supplier_name ||
                "Supplier",
              formatRupiah(amount),
            ),
            amount,
            route: "/supplier-returns",
          };
        }
      }

      if (
        [
          "OPEN_CASH",
          "CLOSE_CASH",
          "REOPEN_CASH",
          "APPROVE_CASH_DIFFERENCE_LOSS",
          "IGNORE_CASH_DIFFERENCE",
        ].includes(action)
      ) {
        const session = cashSessionsById.get(referenceId);

        if (session) {
          const openingCash = toNumber(
            session.opening_cash,
          );
          const closingCash = toNumber(
            session.closing_cash,
          );
          const expectedCash = toNumber(
            session.expected_cash,
          );
          const difference = toNumber(
            session.difference,
          );

          if (action === "OPEN_CASH") {
            enriched = {
              display_title: "Buka Kas",
              display_summary: joinSegments(
                userName,
                "Membuka Kas",
                formatRupiah(openingCash),
              ),
              amount: openingCash,
              route: "/cash",
            };
          }

          if (action === "CLOSE_CASH") {
            enriched = {
              display_title: "Tutup Kas",
              display_summary: joinSegments(
                userName,
                "Menutup Kas",
                formatRupiah(closingCash),
                difference !== 0
                  ? `Selisih ${formatSignedRupiah(
                      difference,
                    )}`
                  : "Kas Sesuai",
              ),
              amount: closingCash,
              route: "/cash",
            };
          }

          if (action === "REOPEN_CASH") {
            enriched = {
              display_title: "Buka Kembali Kas",
              display_summary: joinSegments(
                userName,
                "Membuka Kembali Kas",
                `Kas Sistem ${formatRupiah(expectedCash)}`,
              ),
              amount: expectedCash,
              route: "/cash",
            };
          }

          if (
            action ===
            "APPROVE_CASH_DIFFERENCE_LOSS"
          ) {
            enriched = {
              display_title:
                "Selisih Kas Menjadi Kerugian",
              display_summary: joinSegments(
                userName,
                "Menyetujui Selisih Kas",
                `Kerugian ${formatRupiah(difference)}`,
              ),
              amount: Math.abs(difference),
              route: "/cash",
            };
          }

          if (action === "IGNORE_CASH_DIFFERENCE") {
            enriched = {
              display_title: "Selisih Kas Diabaikan",
              display_summary: joinSegments(
                userName,
                "Mengabaikan Selisih Kas",
                formatSignedRupiah(difference),
              ),
              amount: Math.abs(difference),
              route: "/cash",
            };
          }
        }
      }

      if (
        [
          "CREATE_PRODUCT",
          "UPDATE_PRODUCT",
          "STOCK_ADJUSTMENT",
        ].includes(action)
      ) {
        const product = productsById.get(referenceId);

        if (product) {
          if (action === "CREATE_PRODUCT") {
            enriched = {
              display_title: "Produk Baru",
              display_summary: joinSegments(
                product.sku,
                userName,
                "Membuat Produk",
                product.name,
              ),
              amount: null,
              route: "/products",
            };
          }

          if (action === "UPDATE_PRODUCT") {
            enriched = {
              display_title: "Perubahan Produk",
              display_summary: joinSegments(
                product.sku,
                userName,
                "Memperbarui Produk",
                product.name,
              ),
              amount: null,
              route: "/products",
            };
          }

          if (action === "STOCK_ADJUSTMENT") {
            const movement = findClosestByDate(
              adjustmentMovementsByProductId.get(
                product.id,
              ) || [],
              log.created_at,
            );

            const beforeStock = movement
              ? toNumber(movement.before_stock)
              : null;

            const afterStock = movement
              ? toNumber(movement.after_stock)
              : toNumber(product.stock);

            const stockDescription =
              beforeStock !== null
                ? `Stok ${formatNumber(
                    beforeStock,
                  )} → ${formatNumber(afterStock)} ${
                    product.base_unit
                  }`
                : `Stok ${formatNumber(afterStock)} ${
                    product.base_unit
                  }`;

            enriched = {
              display_title: "Stock Adjustment",
              display_summary: joinSegments(
                product.sku,
                userName,
                product.name,
                stockDescription,
              ),
              amount: null,
              route: "/stock-movements",
            };
          }
        }
      }

      if (
        [
          "INITIALIZE_FINANCE_ACCOUNTS",
          "CREATE_OPENING_BALANCE",
          "CREATE_FINANCE_ADJUSTMENT",
          "TRANSFER_BUSINESS_FUND",
          "CREATE_OPERATIONAL_EXPENSE",
          "CREATE_OWNER_WITHDRAWAL",
          "CREATE_NON_PROFIT_OUTFLOW",
          "MONEY_EXCHANGE",
        ].includes(action)
      ) {
        const defaultTitle = getDefaultTitle(action);

        enriched = {
          display_title: defaultTitle,
          display_summary:
            log.description?.trim() ||
            joinSegments(userName, defaultTitle),
          amount: null,
          route:
            action === "MONEY_EXCHANGE"
              ? "/cash"
              : "/finance",
        };
      }

      return {
        ...log,
        ...enriched,
      };
    });

    res.json(enrichedLogs);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch activity logs",
    });
  }
};
