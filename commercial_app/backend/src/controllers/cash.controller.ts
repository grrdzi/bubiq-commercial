import { assertThirdPartyLedgerReferenceSafe, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from 'express';

import prisma from '../config/prisma';
import { createActivityLog } from '../utils/activityLog';
import {
  recordFinancialEntry,
} from '../services/financialLedger.service';
import {
  calculateSaleFinancialSummary,
} from '../services/saleFinancial.service';
import {
  assertCleanCommercialCommissionBoundary,
  isLegacyCommissionMarker,
  LegacyCommissionReconciliationRequired,
} from '../services/markupCommission.service';

type AuthRequest = Request & {
  user?: {
    id: number;
    role: string;
    name?: string;
  };
};

function getJakartaTodayDate() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const [year, month, day] = formatter
    .format(new Date())
    .split('-')
    .map(Number);

  return new Date(Date.UTC(year, month - 1, day));
}

function normalizeSessionDate(value?: unknown) {
  if (!value) {
    return getJakartaTodayDate();
  }

  const dateText = String(value).slice(0, 10);
  const [year, month, day] = dateText.split('-').map(Number);

  if (!year || !month || !day) {
    throw new Error('Invalid cash session date');
  }

  return new Date(Date.UTC(year, month - 1, day));
}

function isSameDate(first: Date, second: Date) {
  return first.getTime() === second.getTime();
}

const CASH_INFORMATION_ONLY_CATEGORIES = new Set([
  'THR_RESERVE',
  'THR_RELEASE',
]);

function isCashInformationOnlyEntry(entry: {
  category?: string | null;
}) {
  return CASH_INFORMATION_ONLY_CATEGORIES.has(
    String(entry.category || '').toUpperCase(),
  );
}

function calculateExpectedCash(
  openingCash: number,
  entries: Array<{
    entry_type: string;
    category?: string | null;
    amount: unknown;
    affect_cash: boolean;
  }>,
) {
  const effectiveEntries = entries.filter(
    (entry) => !isCashInformationOnlyEntry(entry),
  );

  const cashIn = effectiveEntries
    .filter(
      (entry) =>
        entry.entry_type === 'IN' &&
        entry.affect_cash !== false,
    )
    .reduce(
      (sum, entry) => sum + Number(entry.amount || 0),
      0,
    );

  const cashOut = effectiveEntries
    .filter(
      (entry) =>
        entry.entry_type === 'OUT' &&
        entry.affect_cash !== false,
    )
    .reduce(
      (sum, entry) => sum + Number(entry.amount || 0),
      0,
    );

  return {
    cashIn,
    cashOut,
    expectedCash: openingCash + cashIn - cashOut,
  };
}


type CashSessionReconciliationSource = {
  status: string;
  opening_cash: unknown;
  closing_cash?: unknown | null;
  expected_cash?: unknown | null;
  difference?: unknown | null;
  cash_entries: Array<{
    entry_type: string;
    category?: string | null;
    amount: unknown;
    affect_cash: boolean;
  }>;
};

function roundCashAmount(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function buildCashReconciliation(
  session: CashSessionReconciliationSource,
) {
  const openingCash = Number(session.opening_cash || 0);
  const { cashIn, cashOut, expectedCash } = calculateExpectedCash(
    openingCash,
    session.cash_entries,
  );

  const storedExpectedCash =
    session.expected_cash === null ||
    session.expected_cash === undefined
      ? null
      : Number(session.expected_cash || 0);

  const closingCash =
    session.closing_cash === null ||
    session.closing_cash === undefined
      ? null
      : Number(session.closing_cash || 0);

  const storedDifference =
    session.difference === null || session.difference === undefined
      ? null
      : Number(session.difference || 0);

  const liveExpectedCash = roundCashAmount(expectedCash);
  const liveDifference =
    closingCash === null
      ? null
      : roundCashAmount(closingCash - liveExpectedCash);

  const expectedMismatch =
    storedExpectedCash === null
      ? session.status === 'CLOSED'
      : Math.abs(
          roundCashAmount(liveExpectedCash - storedExpectedCash),
        ) >= 0.01;

  const differenceMismatch =
    session.status === 'CLOSED' &&
    liveDifference !== null &&
    (storedDifference === null ||
      Math.abs(
        roundCashAmount(liveDifference - storedDifference),
      ) >= 0.01);

  return {
    opening_cash: roundCashAmount(openingCash),
    cash_in: roundCashAmount(cashIn),
    cash_out: roundCashAmount(cashOut),
    live_expected_cash: liveExpectedCash,
    stored_expected_cash:
      storedExpectedCash === null
        ? null
        : roundCashAmount(storedExpectedCash),
    closing_cash:
      closingCash === null ? null : roundCashAmount(closingCash),
    live_difference: liveDifference,
    stored_difference:
      storedDifference === null
        ? null
        : roundCashAmount(storedDifference),
    expected_mismatch_amount:
      storedExpectedCash === null
        ? null
        : roundCashAmount(liveExpectedCash - storedExpectedCash),
    has_reconciliation_issue:
      session.status === 'CLOSED' &&
      (expectedMismatch || differenceMismatch),
  };
}

function getErrorStatus(error: unknown) {
  const message =
    error instanceof Error ? error.message : '';

  if (message.includes('not found')) {
    return 404;
  }

  if (
    message.includes('already') ||
    message.includes('Invalid') ||
    message.includes('must') ||
    message.includes('cannot') ||
    message.includes('only') ||
    message.includes('required')
  ) {
    return 400;
  }

  return 500;
}


function getCashSessionDayRange(sessionDate: Date | string) {
  // cash_sessions.session_date adalah DATE tanpa zona waktu. Prisma biasanya
  // membacanya sebagai pukul 00:00 UTC, sedangkan operasional toko memakai
  // Asia/Jakarta (UTC+7). Bentuk rentang UTC yang benar untuk satu tanggal
  // Jakarta agar THR pukul 00:00-06:59 WIB tidak masuk ke hari sebelumnya.
  const calendarDate = new Date(sessionDate);

  if (Number.isNaN(calendarDate.getTime())) {
    throw new Error('Tanggal sesi kas tidak valid');
  }

  const year = calendarDate.getUTCFullYear();
  const month = calendarDate.getUTCMonth();
  const day = calendarDate.getUTCDate();

  const jakartaUtcOffsetHours = 7;
  const startDate = new Date(
    Date.UTC(year, month, day, -jakartaUtcOffsetHours, 0, 0, 0),
  );
  const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);

  return {
    startDate,
    endDate,
  };
}


const STORE_SETTING_ID = 1;

function normalizeWhatsAppNumber(value: unknown) {
  const digits = String(value || '').replace(/\D/g, '');

  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;

  return digits;
}

function isValidWhatsAppNumber(value: string) {
  return /^62\d{8,13}$/.test(value);
}

function formatWhatsappRupiah(value: unknown) {
  const amount = roundCashAmount(Number(value || 0));

  return `Rp${new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(amount)}`;
}

function formatWhatsappDate(value: Date | string) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(value));
}

function formatWhatsappTime(value?: Date | string | null) {
  if (!value) return '-';

  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))} WIB`;
}

async function getNetThrAmountForCashSessionDate(
  tx: any,
  sessionDate: Date | string,
) {
  const { startDate, endDate } =
    getCashSessionDayRange(sessionDate);

  const rows =
    await tx.customer_thr_transactions.findMany({
      where: {
        OR: [
          {
            status: 'EARNED',
            earned_at: {
              gte: startDate,
              lt: endDate,
            },
          },
          {
            status: 'REVERSED',
            created_at: {
              gte: startDate,
              lt: endDate,
            },
          },
        ],
      },
      select: {
        status: true,
        amount: true,
      },
    });

  return roundCashAmount(
    rows.reduce((sum: number, row: any) => {
      const amount = Number(row.amount || 0);

      return row.status === 'REVERSED'
        ? sum - Math.abs(amount)
        : sum + amount;
    }, 0),
  );
}

function isFinancialSaleRecognizedInRange(
  sale: any,
  financial: any,
  startDate: Date,
  endDate: Date,
) {
  const paymentStatus = String(
    sale.payment_status || '',
  ).toUpperCase();

  if (
    paymentStatus === 'VOID' ||
    paymentStatus === 'CANCELLED' ||
    sale.cancelled_at
  ) {
    return false;
  }

  const remainingDebt = Number(financial?.remainingDebt);
  const isFinanciallyPaid =
    financial?.isPaid === true ||
    (Number.isFinite(remainingDebt) && remainingDebt <= 0);

  const isPaidStatus = [
    'PAID',
    'SETTLED',
  ].includes(paymentStatus);

  if (!isPaidStatus && !isFinanciallyPaid) {
    return false;
  }

  const recognitionDate = new Date(
    sale.settled_at || sale.created_at || 0,
  );

  if (Number.isNaN(recognitionDate.getTime())) {
    return false;
  }

  return (
    recognitionDate >= startDate &&
    recognitionDate < endDate
  );
}

async function buildCashClosingSnapshot(
  tx: any,
  args: {
    session: any;
    userId: number | null;
    userName?: string | null;
    ownerDeposit: number;
    physicalClosingCash: number;
    closingCash: number;
    cashDifference: number;
  },
) {
  const { startDate, endDate } =
    getCashSessionDayRange(args.session.session_date);

  const sales = await tx.sales.findMany({
    where: {
      payment_status: {
        notIn: ['VOID', 'CANCELLED'],
      },
      OR: [
        {
          created_at: {
            gte: startDate,
            lt: endDate,
          },
        },
        {
          settled_at: {
            gte: startDate,
            lt: endDate,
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

  let turnover = 0;
  let grossProfitBeforeThr = 0;

  for (const sale of sales) {
    const financial: any =
      calculateSaleFinancialSummary(sale as any);

    if (
      !isFinancialSaleRecognizedInRange(
        sale,
        financial,
        startDate,
        endDate,
      )
    ) {
      continue;
    }

    turnover += Number(financial.finalRevenue || 0);
    grossProfitBeforeThr += Number(
      financial.grossProfit || 0,
    );
  }

  const thrAmount =
    await getNetThrAmountForCashSessionDate(
      tx,
      args.session.session_date,
    );

  const dailyExpense = (
    args.session.cash_entries || []
  )
    .filter(
      (entry: any) =>
        entry.entry_type === 'OUT' &&
        entry.affect_profit === true,
    )
    .reduce(
      (sum: number, entry: any) =>
        sum + Number(entry.amount || 0),
      0,
    );

  const grossProfitAfterThr =
    grossProfitBeforeThr - thrAmount;
  const netProfit =
    grossProfitAfterThr - dailyExpense;

  const closer = args.userId
    ? await tx.users.findUnique({
        where: {
          id: args.userId,
        },
        select: {
          name: true,
        },
      })
    : null;

  return {
    turnover_snapshot: roundCashAmount(turnover),
    gross_profit_before_thr_snapshot: roundCashAmount(
      grossProfitBeforeThr,
    ),
    thr_amount_snapshot: roundCashAmount(thrAmount),
    gross_profit_after_thr_snapshot: roundCashAmount(
      grossProfitAfterThr,
    ),
    daily_expense_snapshot: roundCashAmount(
      dailyExpense,
    ),
    net_profit_snapshot: roundCashAmount(netProfit),
    owner_deposit_snapshot: roundCashAmount(
      args.ownerDeposit,
    ),
    physical_closing_cash_snapshot: roundCashAmount(
      args.physicalClosingCash,
    ),
    closing_cash_snapshot: roundCashAmount(
      args.closingCash,
    ),
    cash_difference_snapshot: roundCashAmount(
      args.cashDifference,
    ),
    cashier_name_snapshot:
      String(
        args.userName ||
          closer?.name ||
          'User',
      ).trim() || 'User',
    whatsapp_sent_at: null,
  };
}

function hasCompleteCashClosingSnapshot(session: any) {
  const requiredValues = [
    session.turnover_snapshot,
    session.gross_profit_before_thr_snapshot,
    session.thr_amount_snapshot,
    session.gross_profit_after_thr_snapshot,
    session.daily_expense_snapshot,
    session.net_profit_snapshot,
    session.owner_deposit_snapshot,
    session.closing_cash_snapshot,
    session.cash_difference_snapshot,
  ];

  return requiredValues.every(
    (value) => value !== null && value !== undefined,
  );
}

function buildCashSessionWhatsAppMessage(session: any) {
  if (!hasCompleteCashClosingSnapshot(session)) {
    throw new Error(
      'Snapshot tutup kas belum tersedia. Sesi lama tidak dihitung ulang agar data audit tetap aman.',
    );
  }

  return [
    '*BUBIQ — RINGKASAN TUTUP KAS*',
    '',
    `Tanggal     : ${formatWhatsappDate(session.session_date)}`,
    `Kasir       : ${session.cashier_name_snapshot || session.closer?.name || 'User'}`,
    `Waktu Tutup : ${formatWhatsappTime(session.closed_at)}`,
    '',
    '*HASIL PENJUALAN*',
    `Omzet                    : ${formatWhatsappRupiah(session.turnover_snapshot)}`,
    `Gross Profit sebelum THR : ${formatWhatsappRupiah(session.gross_profit_before_thr_snapshot)}`,
    `THR harus disisihkan     : ${formatWhatsappRupiah(session.thr_amount_snapshot)}`,
    `Gross Profit setelah THR : ${formatWhatsappRupiah(session.gross_profit_after_thr_snapshot)}`,
    `Pengeluaran harian       : ${formatWhatsappRupiah(session.daily_expense_snapshot)}`,
    `*Net Profit              : ${formatWhatsappRupiah(session.net_profit_snapshot)}*`,
    '',
    '*PENYELESAIAN KAS*',
    `Setor ke Kas Simpanan    : ${formatWhatsappRupiah(session.owner_deposit_snapshot)}`,
    `Sisa uang di Kas Laci    : ${formatWhatsappRupiah(session.closing_cash_snapshot)}`,
    `Selisih kas              : ${formatWhatsappRupiah(session.cash_difference_snapshot)}`,
    '',
    'Setor adalah uang yang diambil owner untuk disimpan sebagai Kas Simpanan.',
    'THR harus dipisahkan dari uang usaha sesuai nominal di atas.',
  ].join('\n');
}

async function getThrSummaryForCashSessionDate(
  sessionDate: Date | string,
) {
  const { startDate, endDate } =
    getCashSessionDayRange(sessionDate);

  const transactions =
    await prisma.customer_thr_transactions.findMany({
      where: {
        status: 'EARNED',
        amount: {
          gt: 0,
        },
        earned_at: {
          gte: startDate,
          lt: endDate,
        },
        OR: [
          {
            sale_id: null,
          },
          {
            sales: {
              is: {
                payment_status: {
                  notIn: ['VOID', 'CANCELLED', 'RETURNED'],
                },
                cancelled_at: null,
              },
            },
          },
        ],
      },
      include: {
        customers: {
          select: {
            id: true,
            customer_name: true,
            phone: true,
          },
        },
        sales: {
          select: {
            id: true,
            invoice_number: true,
            customer_name: true,
            payment_method: true,
            transaction_type: true,
            created_at: true,
            settled_at: true,
          },
        },
      },
      orderBy: [
        {
          earned_at: 'desc',
        },
        {
          id: 'desc',
        },
      ],
    });

  const totalAmount = transactions.reduce(
    (sum, transaction) =>
      sum + Number(transaction.amount || 0),
    0,
  );

  const totalQty = transactions.reduce(
    (sum, transaction) => sum + Number(transaction.qty || 0),
    0,
  );

  return {
    session_date: startDate,
    total_amount: totalAmount,
    total_qty: totalQty,
    total_transactions: transactions.length,
    items: transactions.map((transaction) => ({
      id: transaction.id,
      customer_id: transaction.customer_id,
      sale_id: transaction.sale_id,
      customer_name:
        transaction.customers?.customer_name ||
        transaction.sales?.customer_name ||
        'Customer',
      phone: transaction.customers?.phone || null,
      invoice_number:
        transaction.sales?.invoice_number || null,
      payment_method:
        transaction.sales?.payment_method || null,
      transaction_type:
        transaction.sales?.transaction_type || null,
      qty: Number(transaction.qty || 0),
      amount: Number(transaction.amount || 0),
      earned_at: transaction.earned_at,
      source_type: transaction.source_type,
      source_id: transaction.source_id,
      notes: transaction.notes,
    })),
  };
}

async function attachCashSessionDetails<
  T extends (
    CashSessionReconciliationSource & {
      session_date: Date | string;
    }
  ) | null,
>(session: T) {
  if (!session) return session;

  const thrSummary = await getThrSummaryForCashSessionDate(
    session.session_date,
  );

  return {
    ...session,
    cash_reconciliation: buildCashReconciliation(session),
    thr_summary: thrSummary,
  };
}

export const openCashSession = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const { session_date, opening_cash, notes } = req.body;

    const date = normalizeSessionDate(session_date);
    const openingCash = Number(opening_cash ?? 0);

    if (!Number.isFinite(openingCash) || openingCash < 0) {
      return res.status(400).json({
        message: 'Opening cash must be 0 or greater',
      });
    }

    const oldOpenSession =
      await prisma.cash_sessions.findFirst({
        where: {
          status: 'OPEN',
          session_date: {
            lt: date,
          },
        },
        orderBy: {
          session_date: 'asc',
        },
      });

    if (oldOpenSession) {
      return res.status(400).json({
        message:
          'Masih ada kas hari sebelumnya yang belum ditutup. Tutup kas lama terlebih dahulu.',
        old_session: oldOpenSession,
      });
    }

    const existingSession =
      await prisma.cash_sessions.findUnique({
        where: {
          session_date: date,
        },
      });

    if (existingSession) {
      return res.status(400).json({
        message:
          existingSession.status === 'CLOSED'
            ? 'Kas hari ini sudah pernah ditutup. Gunakan fitur Buka Kembali Kas.'
            : 'Kas hari ini sudah dibuka.',
        existing_session: existingSession,
      });
    }

    const session = await prisma.cash_sessions.create({
      data: {
        session_date: date,
        opening_cash: openingCash,
        opened_by: user?.id || null,
        notes: notes || null,
      },
      include: {
        cash_entries: true,
        opener: true,
        closer: true,
        reopener: true,
      },
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'OPEN_CASH',
      description: `Membuka kas harian dengan kas awal ${openingCash}`,
      reference_type: 'CASH_SESSION',
      reference_id: session.id,
    });

    return res.status(201).json(session);
  } catch (error) {
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to open cash session',
    });
  }
};

export const getOpeningCashRecommendation = async (
  _req: Request,
  res: Response,
) => {
  try {
    const today = getJakartaTodayDate();

    const previousSession =
      await prisma.cash_sessions.findFirst({
        where: {
          status: 'CLOSED',
          session_date: {
            lt: today,
          },
        },
        orderBy: {
          session_date: 'desc',
        },
        select: {
          id: true,
          session_date: true,
          carry_forward_cash: true,
          closing_cash: true,
          closed_at: true,
        },
      });

    if (!previousSession) {
      return res.json({
        amount: 0,
        source_session_id: null,
        source_session_date: null,
        closed_at: null,
      });
    }

    return res.json({
      amount: Number(
        previousSession.carry_forward_cash || 0,
      ),
      source_session_id: previousSession.id,
      source_session_date: previousSession.session_date,
      closed_at: previousSession.closed_at,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        'Failed to fetch opening cash recommendation',
    });
  }
};

export const getTodayCashSession = async (
  _req: Request,
  res: Response,
) => {
  try {
    const today = getJakartaTodayDate();

    const session = await prisma.cash_sessions.findUnique({
      where: {
        session_date: today,
      },
      include: {
        cash_entries: {
          orderBy: {
            created_at: 'desc',
          },
        },
        opener: true,
        closer: true,
        reopener: true,
      },
    });

    if (session) {
      return res.json(
        await attachCashSessionDetails(session),
      );
    }

    const oldOpenSession =
      await prisma.cash_sessions.findFirst({
        where: {
          status: 'OPEN',
          session_date: {
            lt: today,
          },
        },
        orderBy: {
          session_date: 'asc',
        },
        include: {
          cash_entries: {
            orderBy: {
              created_at: 'desc',
            },
          },
          opener: true,
          closer: true,
          reopener: true,
        },
      });

    if (oldOpenSession) {
      const sessionWithThr =
        await attachCashSessionDetails(oldOpenSession);

      return res.json({
        ...sessionWithThr,
        is_old_open_session: true,
        warning_message:
          'Kas hari sebelumnya belum ditutup. Tutup kas lama sebelum membuka kas hari ini.',
      });
    }

    return res.json(null);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: 'Failed to fetch today cash session',
    });
  }
};

export const getCashSessions = async (
  _req: Request,
  res: Response,
) => {
  try {
    const sessions = await prisma.cash_sessions.findMany({
      orderBy: {
        session_date: 'desc',
      },
      include: {
        cash_entries: true,
        opener: true,
        closer: true,
        reopener: true,
      },
    });

    const sessionsWithThr = await Promise.all(
      sessions.map((session) =>
        attachCashSessionDetails(session),
      ),
    );

    return res.json(sessionsWithThr);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: 'Failed to fetch cash sessions',
    });
  }
};

export const addCashEntry = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;

    const {
      cash_session_id,
      entry_type,
      category,
      amount,
      affect_profit,
      payment_method,
      description,
      reference_type,
      reference_id,
    } = req.body;

    if (isLegacyCommissionMarker(category) || isLegacyCommissionMarker(reference_type)) {
      return res.status(400).json({
        code: 'COMMERCIAL_MARKUP_NOT_SUPPORTED',
        message: 'Mutasi komisi markup tidak tersedia di Bubiq Commercial.',
      });
    }

    const session = await prisma.cash_sessions.findUnique({
      where: {
        id: Number(cash_session_id),
      },
    });

    if (!session) {
      return res.status(404).json({
        message: 'Cash session not found',
      });
    }

    if (session.status === 'CLOSED') {
      return res.status(400).json({
        message:
          'Kas sudah ditutup. Buka kembali kas hari ini sebelum menambah alur kas.',
      });
    }

    if (!['IN', 'OUT'].includes(entry_type)) {
      return res.status(400).json({
        message: 'Entry type must be IN or OUT',
      });
    }

    const entryAmount = Number(amount || 0);

    if (!Number.isFinite(entryAmount) || entryAmount <= 0) {
      return res.status(400).json({
        message: 'Amount must be greater than 0',
      });
    }

    const finalPaymentMethod =
      String(payment_method || 'CASH').toUpperCase();

    if (finalPaymentMethod !== 'CASH') {
      return res.status(400).json({
        message:
          'CashPage hanya untuk kas laci. Untuk TRANSFER/QRIS/DEBIT gunakan Keuangan Usaha/Rekening Usaha.',
      });
    }

    const entry = await prisma.$transaction(async (tx) => {
      await assertThirdPartyLedgerReferenceSafe(tx, { category, reference_type, reference_id });
      return tx.cash_entries.create({
        data: {
          cash_session_id: Number(cash_session_id),
          entry_type,
          category,
          amount: entryAmount,
          affect_profit: Boolean(affect_profit),
          description: description || null,
          reference_type: reference_type || null,
          reference_id: reference_id
            ? Number(reference_id)
            : null,
          created_by: user?.id || null,
          payment_method: finalPaymentMethod,
          affect_cash: finalPaymentMethod === 'CASH',
        },
      });
    });

    return res.status(201).json(entry);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to add cash entry',
    });
  }
};

export const moneyExchange = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;

    const {
      cash_session_id,
      direction,
      amount,
      counterparty_name,
      notes,
    } = req.body;

    const cashSessionId = Number(cash_session_id || 0);
    const exchangeAmount = Number(amount || 0);
    const exchangeDirection = String(direction || '').toUpperCase();

    if (!cashSessionId) {
      return res.status(400).json({
        message: 'Cash session wajib dipilih',
      });
    }

    if (
      !Number.isFinite(exchangeAmount) ||
      exchangeAmount <= 0
    ) {
      return res.status(400).json({
        message: 'Nominal tukar uang harus lebih dari 0',
      });
    }

    if (
      exchangeDirection !== 'CASH_IN_BANK_OUT' &&
      exchangeDirection !== 'BANK_IN_CASH_OUT'
    ) {
      return res.status(400).json({
        message: 'Jenis tukar uang tidak valid',
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.cash_sessions.findUnique({
        where: {
          id: cashSessionId,
        },
        include: {
          cash_entries: true,
        },
      });

      if (!session) {
        throw new Error('Cash session not found');
      }

      if (session.status === 'CLOSED') {
        throw new Error(
          'Kas sudah ditutup. Buka kembali kas hari ini sebelum tukar uang.',
        );
      }

      const openingCash = Number(session.opening_cash || 0);
      const { expectedCash } = calculateExpectedCash(
        openingCash,
        session.cash_entries,
      );

      if (
        exchangeDirection === 'BANK_IN_CASH_OUT' &&
        exchangeAmount > expectedCash
      ) {
        throw new Error(
          `Kas laci tidak cukup. Estimasi kas laci saat ini ${expectedCash}`,
        );
      }

      const counterpartyText = String(
        counterparty_name || '',
      ).trim();

      const noteText = String(notes || '').trim();

      const descriptionParts = [
        exchangeDirection === 'CASH_IN_BANK_OUT'
          ? 'Tukar uang: cash diterima, transfer keluar'
          : 'Tukar uang: transfer diterima, cash keluar',
        counterpartyText ? `Pihak: ${counterpartyText}` : null,
        noteText || null,
      ].filter(Boolean);

      const description = descriptionParts.join(' · ');

      const cashEntry = await tx.cash_entries.create({
        data: {
          cash_session_id: session.id,
          entry_type:
            exchangeDirection === 'CASH_IN_BANK_OUT'
              ? 'IN'
              : 'OUT',
          category:
            exchangeDirection === 'CASH_IN_BANK_OUT'
              ? 'MONEY_EXCHANGE_CASH_IN'
              : 'MONEY_EXCHANGE_CASH_OUT',
          amount: exchangeAmount,
          affect_profit: false,
          affect_cash: true,
          payment_method: 'CASH',
          description,
          reference_type: 'MONEY_EXCHANGE',
          reference_id: null,
          created_by: user?.id || null,
        },
      });

      await recordFinancialEntry(tx, {
        accountCode: 'BUSINESS_BANK',
        direction:
          exchangeDirection === 'CASH_IN_BANK_OUT'
            ? 'OUT'
            : 'IN',
        category: 'MONEY_EXCHANGE',
        amount: exchangeAmount,
        referenceType: 'CASH_ENTRY',
        referenceId: cashEntry.id,
        description:
          exchangeDirection === 'CASH_IN_BANK_OUT'
            ? `Tukar uang dari kas laci ke transfer keluar${counterpartyText ? ` untuk ${counterpartyText}` : ''}`
            : `Tukar uang transfer masuk menjadi cash keluar${counterpartyText ? ` dari ${counterpartyText}` : ''}`,
        createdBy: user?.id || null,
      });

      const updatedSession = await tx.cash_sessions.findUnique({
        where: {
          id: session.id,
        },
        include: {
          cash_entries: {
            orderBy: {
              created_at: 'desc',
            },
          },
          opener: true,
          closer: true,
          reopener: true,
        },
      });

      return {
        cash_entry: cashEntry,
        session: updatedSession,
      };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'MONEY_EXCHANGE',
      description:
        exchangeDirection === 'CASH_IN_BANK_OUT'
          ? `Tukar uang ${exchangeAmount}: cash masuk kas laci, transfer keluar rekening usaha`
          : `Tukar uang ${exchangeAmount}: transfer masuk rekening usaha, cash keluar kas laci`,
      reference_type: 'CASH_ENTRY',
      reference_id: result.cash_entry.id,
    });

    return res.status(201).json(result);
  } catch (error) {
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to process money exchange',
    });
  }
};

export const recalculateCashSession = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const id = Number(req.params.id);

    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({
        message: 'Cash session ID tidak valid',
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.cash_sessions.findUnique({
        where: {
          id,
        },
        include: {
          cash_entries: {
            orderBy: {
              created_at: 'desc',
            },
          },
          opener: true,
          closer: true,
          reopener: true,
        },
      });

      if (!session) {
        throw new Error('Cash session not found');
      }

      const reconciliation = buildCashReconciliation(session);
      const nextExpectedCash = reconciliation.live_expected_cash;
      const nextDifference =
        session.status === 'CLOSED'
          ? reconciliation.live_difference
          : null;

      // Hotfix Tahap 7E-Kas: keputusan Owner tidak boleh hilang ketika
      // nilai selisih hasil sinkronisasi tidak berubah.
      const reviewedStatuses = [
        'APPROVED_LOSS', 'APPROVED_GAIN', 'IGNORED',
      ];
      const wasReviewed = reviewedStatuses.includes(
        session.difference_status || '',
      );
      const differenceChanged =
        session.status === 'CLOSED' &&
        (nextDifference === null || session.difference === null ||
          Math.abs(roundCashAmount(
            Number(session.difference) - nextDifference,
          )) >= 0.01);

      // Jangan menghapus approval pembukuan secara diam-diam. Jika kas
      // berubah setelah keputusan Owner, perlu koreksi yang diaudit.
      if (wasReviewed && differenceChanged) {
        throw new Error(
          'cannot recalculate: selisih kas yang sudah diputuskan berubah. ' +
          'Periksa rekonsiliasi dan lakukan koreksi melalui alur Owner.',
        );
      }

      let nextDifferenceStatus = session.difference_status;
      if (session.status === 'CLOSED' && !wasReviewed) {
        nextDifferenceStatus =
          nextDifference === 0 ? 'BALANCED' : 'PENDING';
      }

      return tx.cash_sessions.update({
        where: {
          id: session.id,
        },
        data: {
          expected_cash: nextExpectedCash,
          difference: nextDifference,
          difference_status: nextDifferenceStatus,
          difference_note:
            session.status === 'CLOSED' && nextDifference !== 0 && !wasReviewed
              ? null
              : session.difference_note,
        },
        include: {
          cash_entries: {
            orderBy: {
              created_at: 'desc',
            },
          },
          opener: true,
          closer: true,
          reopener: true,
        },
      });
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'RECALCULATE_CASH_SESSION',
      description:
        `Menyinkronkan ulang kas harian ${result.session_date
          .toISOString()
          .slice(0, 10)}. Expected cash ${Number(
          result.expected_cash || 0,
        )}, selisih ${Number(result.difference || 0)}.`,
      reference_type: 'CASH_SESSION',
      reference_id: result.id,
    });

    return res.json(
      await attachCashSessionDetails(result),
    );
  } catch (error) {
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to recalculate cash session',
    });
  }
};

export const closeCashSession = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const id = Number(req.params.id);

    const {
      closing_cash,
      carry_forward_cash,
      thr_reserve_cash = 0,
      reserve_commission_ids = [],
      commission_reserve_cash = 0,
      notes,
    } = req.body;

    const finalClosingCash = Number(closing_cash ?? 0);
    const carryForwardCash = Number(
      carry_forward_cash ?? 0,
    );
    const thrReserveCash = Number(thr_reserve_cash ?? 0);

    if (
      !Number.isFinite(finalClosingCash) ||
      finalClosingCash < 0
    ) {
      return res.status(400).json({
        message: 'Closing cash must be 0 or greater',
      });
    }

    if (
      !Number.isFinite(carryForwardCash) ||
      carryForwardCash < 0
    ) {
      return res.status(400).json({
        message:
          'Carry forward cash must be 0 or greater',
      });
    }

    if (carryForwardCash > finalClosingCash) {
      return res.status(400).json({
        message:
          'Kas yang disisakan tidak boleh melebihi kas fisik akhir.',
      });
    }

    if (!Number.isFinite(thrReserveCash) || thrReserveCash < 0) {
      return res.status(400).json({
        message: 'Alokasi Kas THR harus 0 atau lebih.',
      });
    }

    // Older clients may send an empty array/zero only, never historical reserve instructions.
    if (!Array.isArray(reserve_commission_ids) || reserve_commission_ids.length !== 0 ||
        commission_reserve_cash !== 0) {
      throw new LegacyCommissionReconciliationRequired();
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const session =
          await tx.cash_sessions.findUnique({
            where: {
              id,
            },
            include: {
              cash_entries: true,
            },
          });

        if (!session) {
          throw new Error('Cash session not found');
        }

        if (session.status === 'CLOSED') {
          throw new Error(
            'Cash session already closed',
          );
        }

        await assertCleanCommercialCommissionBoundary(tx);

        const openingCash = Number(
          session.opening_cash || 0,
        );

        const { expectedCash } = calculateExpectedCash(
          openingCash,
          session.cash_entries,
        );

        const difference =
          finalClosingCash - expectedCash;

        // On the clean baseline, no markup reserve exists. All other allocation is unchanged.
        const cashWithdrawn = finalClosingCash - carryForwardCash;
        if (thrReserveCash > cashWithdrawn) {
          throw new Error(
            'Alokasi Kas THR tidak boleh melebihi total uang yang dipindahkan dari laci.',
          );
        }

        const cashStorageDeposit = cashWithdrawn - thrReserveCash;

        const closingSnapshot =
          await buildCashClosingSnapshot(tx, {
            session,
            userId: user?.id || null,
            userName: user?.name || null,
            ownerDeposit: cashStorageDeposit,
            physicalClosingCash: finalClosingCash,
            closingCash: carryForwardCash,
            cashDifference: difference,
          });

        if (cashStorageDeposit > 0) {
          await recordFinancialEntry(tx, {
            accountCode: 'CASH_STORAGE',
            direction: 'IN',
            category: 'CASH_SESSION_CLOSE',
            amount: cashStorageDeposit,
            referenceType: 'CASH_SESSION',
            referenceId: session.id,
            description: `Setoran Kas Simpanan dari tutup kas ${session.session_date.toISOString().slice(0, 10)}`,
            createdBy: user?.id || null,
          });
        }

        if (thrReserveCash > 0) {
          await recordFinancialEntry(tx, {
            accountCode: 'THR_CASH_RESERVE',
            direction: 'IN',
            category: 'THR_RESERVE_FUNDING',
            amount: thrReserveCash,
            referenceType: 'CASH_SESSION',
            referenceId: session.id,
            description: `Pemisahan uang fisik THR dari tutup kas ${session.session_date.toISOString().slice(0, 10)}`,
            createdBy: user?.id || null,
          });
        }

        return tx.cash_sessions.update({
          where: {
            id: session.id,
          },
          data: {
            closing_cash: finalClosingCash,
            expected_cash: expectedCash,
            difference,
            cash_withdrawn: cashWithdrawn,
            carry_forward_cash: carryForwardCash,
            difference_status:
              difference === 0
                ? 'BALANCED'
                : 'PENDING',
            difference_note: null,
            thr_reserve_cash: thrReserveCash,
            ...closingSnapshot,
            status: 'CLOSED',
            closed_by: user?.id || null,
            closed_at: new Date(),
            notes: notes || session.notes,
          },
          include: {
            cash_entries: {
              orderBy: {
                created_at: 'desc',
              },
            },
            opener: true,
            closer: true,
            reopener: true,
          },
        });
      },
    );

    await createActivityLog({
      user_id: user?.id || null,
      action: 'CLOSE_CASH',
      description:
        `Menutup kas harian. Kas fisik ${Number(
          result.closing_cash || 0,
        )}, disisakan ${Number(
          result.carry_forward_cash || 0,
        )}, dipindahkan dari laci ${Number(
          result.cash_withdrawn || 0,
        )}, masuk Kas Simpanan ${Math.max(
          Number(result.cash_withdrawn || 0) - Number(result.thr_reserve_cash || 0),
          0,
        )}, masuk Kas THR ${Number(
          result.thr_reserve_cash || 0,
        )}, selisih ${Number(
          result.difference || 0
        )}`,
      reference_type: 'CASH_SESSION',
      reference_id: result.id,
    });

    return res.json(result);
  } catch (error) {
    if (error instanceof LegacyCommissionReconciliationRequired) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to close cash session',
    });
  }
};

export const sendCashSessionWhatsAppSummary = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const user = req.user;

    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({
        message: 'Cash session ID tidak valid',
      });
    }

    const [session, setting] = await Promise.all([
      prisma.cash_sessions.findUnique({
        where: {
          id,
        },
        include: {
          closer: true,
        },
      }),
      prisma.store_settings.findUnique({
        where: {
          id: STORE_SETTING_ID,
        },
      }),
    ]);

    if (!session) {
      return res.status(404).json({
        message: 'Cash session not found',
      });
    }

    if (session.status !== 'CLOSED') {
      return res.status(400).json({
        message:
          'Ringkasan WhatsApp hanya dapat dikirim setelah kas ditutup.',
      });
    }

    if (!hasCompleteCashClosingSnapshot(session)) {
      return res.status(400).json({
        message:
          'Snapshot tutup kas belum tersedia. Sesi lama tidak dihitung ulang agar histori audit tidak berubah.',
      });
    }

    const ownerWhatsapp = normalizeWhatsAppNumber(
      setting?.owner_whatsapp || '',
    );

    if (!isValidWhatsAppNumber(ownerWhatsapp)) {
      return res.status(400).json({
        message:
          'Nomor WhatsApp Owner belum diatur. Isi melalui Settings > Receipt Store Info.',
      });
    }

    const message =
      buildCashSessionWhatsAppMessage(session);
    const whatsappUrl =
      `https://wa.me/${ownerWhatsapp}?text=${encodeURIComponent(message)}`;
    const openedAt = new Date();

    await prisma.cash_sessions.update({
      where: {
        id: session.id,
      },
      data: {
        whatsapp_sent_at: openedAt,
      },
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'OPEN_CASH_WHATSAPP_SUMMARY',
      description:
        `Membuka ringkasan WhatsApp tutup kas ${session.session_date
          .toISOString()
          .slice(0, 10)} untuk nomor ${ownerWhatsapp}.`,
      reference_type: 'CASH_SESSION',
      reference_id: session.id,
    });

    return res.json({
      whatsapp_url: whatsappUrl,
      whatsapp_number: ownerWhatsapp,
      message,
      whatsapp_sent_at: openedAt,
    });
  } catch (error) {
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Gagal menyiapkan ringkasan WhatsApp',
    });
  }
};

export const reopenCashSession = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const user = req.user;
    const reason = String(
      req.body?.reason || '',
    ).trim();

    if (reason.length < 5) {
      return res.status(400).json({
        message:
          'Alasan buka kembali kas wajib diisi minimal 5 karakter.',
      });
    }

    const today = getJakartaTodayDate();

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id
        FROM cash_sessions
        WHERE id = ${id}
        FOR UPDATE
      `;

      const session = await tx.cash_sessions.findUnique({
        where: {
          id,
        },
      });

      if (!session) {
        throw new Error('Cash session not found');
      }

      if (session.status !== 'CLOSED') {
        throw new Error('Cash session is already open');
      }

      if (!isSameDate(session.session_date, today)) {
        throw new Error(
          'Hanya kas pada tanggal hari ini yang dapat dibuka kembali.',
        );
      }

      await assertCleanCommercialCommissionBoundary(tx);

      const previousClosingCash = Number(
        session.closing_cash || 0,
      );
      const previousExpectedCash = Number(
        session.expected_cash || 0,
      );
      const previousDifference = Number(
        session.difference || 0,
      );
      const previousCarryForward = Number(
        session.carry_forward_cash || 0,
      );
      const previousCashWithdrawn = Number(
        session.cash_withdrawn || 0,
      );
      const previousThrReserveCash = Number(
        session.thr_reserve_cash || 0,
      );
      const previousCashStorageDeposit = Math.max(
        previousCashWithdrawn - previousThrReserveCash,
        0,
      );

      // Seluruh pembalikan penutupan berada dalam satu transaksi database.
      // Jika salah satu saldo tidak cukup, tidak ada akun yang berubah sebagian.
      if (previousCashStorageDeposit > 0) {
        await recordFinancialEntry(tx, {
          accountCode: 'CASH_STORAGE',
          direction: 'OUT',
          category: 'CASH_SESSION_REOPEN_REVERSAL',
          amount: previousCashStorageDeposit,
          referenceType: 'CASH_SESSION',
          referenceId: session.id,
          description:
            `Pembatalan setoran kas harian karena sesi dibuka kembali ${session.session_date.toISOString().slice(0, 10)}`,
          createdBy: user?.id || null,
          allowNegativeBalance: false,
        });
      }

      if (previousThrReserveCash > 0) {
        await recordFinancialEntry(tx, {
          accountCode: 'THR_CASH_RESERVE',
          direction: 'OUT',
          category: 'CASH_SESSION_REOPEN_REVERSAL',
          amount: previousThrReserveCash,
          referenceType: 'CASH_SESSION',
          referenceId: session.id,
          description:
            `Pembatalan pendanaan Kas THR karena sesi dibuka kembali ${session.session_date.toISOString().slice(0, 10)}`,
          createdBy: user?.id || null,
          allowNegativeBalance: false,
        });
      }

      const updatedSession = await tx.cash_sessions.update({
        where: {
          id: session.id,
        },
        data: {
          status: 'OPEN',
          closing_cash: null,
          expected_cash: null,
          difference: null,
          cash_withdrawn: 0,
          carry_forward_cash: 0,
          difference_status: 'PENDING',
          difference_note: null,
          closed_by: null,
          closed_at: null,
          thr_reserve_cash: 0,
          turnover_snapshot: null,
          gross_profit_before_thr_snapshot: null,
          thr_amount_snapshot: null,
          gross_profit_after_thr_snapshot: null,
          daily_expense_snapshot: null,
          net_profit_snapshot: null,
          owner_deposit_snapshot: null,
          physical_closing_cash_snapshot: null,
          closing_cash_snapshot: null,
          cash_difference_snapshot: null,
          cashier_name_snapshot: null,
          whatsapp_sent_at: null,
          reopen_count: {
            increment: 1,
          },
          last_reopened_at: new Date(),
          last_reopened_by: user?.id || null,
          last_reopen_reason: reason,
        },
        include: {
          cash_entries: {
            orderBy: {
              created_at: 'desc',
            },
          },
          opener: true,
          closer: true,
          reopener: true,
        },
      });

      return {
        updatedSession,
        previousClosingCash,
        previousExpectedCash,
        previousDifference,
        previousCarryForward,
        previousThrReserveCash,
      };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: 'REOPEN_CASH',
      description:
        `Membuka kembali kas hari ini. Alasan: ${reason}. ` +
        `Snapshot penutupan sebelumnya: fisik ${result.previousClosingCash}, ` +
        `sistem ${result.previousExpectedCash}, selisih ${result.previousDifference}, ` +
        `carry forward ${result.previousCarryForward}, Kas THR ${result.previousThrReserveCash}.`,
      reference_type: 'CASH_SESSION',
      reference_id: result.updatedSession.id,
    });

    return res.json(result.updatedSession);
  } catch (error) {
    if (error instanceof LegacyCommissionReconciliationRequired) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(getErrorStatus(error)).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to reopen cash session',
    });
  }
};

export const approveCashDifferenceAsLoss = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { note } = req.body;

    const session = await prisma.cash_sessions.findUnique({
      where: {
        id,
      },
    });

    if (!session) {
      return res.status(404).json({
        message: 'Cash session not found',
      });
    }

    if (session.status !== 'CLOSED') {
      return res.status(400).json({
        message:
          'Selisih hanya dapat diproses setelah kas ditutup.',
      });
    }

    const difference = Number(session.difference || 0);

    if (difference >= 0) {
      return res.status(400).json({
        message:
          'Hanya selisih kas minus yang dapat dicatat sebagai kerugian.',
      });
    }

    if (session.difference_status !== 'PENDING') {
      return res.status(400).json({
        message:
          'Cash difference has already been reviewed',
      });
    }

    const lossAmount = Math.abs(difference);

    const result = await prisma.$transaction(
      async (tx) => {
        const entry = await tx.cash_entries.create({
          data: {
            cash_session_id: session.id,
            entry_type: 'OUT',
            category: 'CASH_DIFFERENCE_LOSS',
            payment_method: 'CASH',
            amount: lossAmount,
            affect_profit: true,
            affect_cash: false,
            description:
              note ||
              `Selisih kas minus disetujui sebagai loss: ${lossAmount}`,
            created_by: req.user?.id || null,
          },
        });

        const updatedSession =
          await tx.cash_sessions.update({
            where: {
              id: session.id,
            },
            data: {
              difference_status: 'APPROVED_LOSS',
              difference_note: note || null,
            },
          });

        return {
          entry,
          session: updatedSession,
        };
      },
    );

    await createActivityLog({
      user_id: req.user?.id || null,
      action: 'APPROVE_CASH_DIFFERENCE_LOSS',
      description: `Selisih kas ${lossAmount} disetujui sebagai kerugian`,
      reference_type: 'CASH_SESSION',
      reference_id: session.id,
    });

    return res.json(result);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        'Failed to approve cash difference as loss',
    });
  }
};

export const approveCashDifferenceAsProfit = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { note } = req.body;

    const session = await prisma.cash_sessions.findUnique({
      where: {
        id,
      },
    });

    if (!session) {
      return res.status(404).json({
        message: 'Cash session not found',
      });
    }

    if (session.status !== 'CLOSED') {
      return res.status(400).json({
        message:
          'Selisih hanya dapat diproses setelah kas ditutup.',
      });
    }

    const difference = Number(session.difference || 0);

    if (difference <= 0) {
      return res.status(400).json({
        message:
          'Hanya selisih kas lebih yang dapat dicatat sebagai keuntungan.',
      });
    }

    if (session.difference_status !== 'PENDING') {
      return res.status(400).json({
        message:
          'Cash difference has already been reviewed',
      });
    }

    const gainAmount = difference;

    const result = await prisma.$transaction(
      async (tx) => {
        const entry = await tx.cash_entries.create({
          data: {
            cash_session_id: session.id,
            entry_type: 'IN',
            category: 'CASH_DIFFERENCE_GAIN',
            payment_method: 'CASH',
            amount: gainAmount,
            affect_profit: true,
            affect_cash: false,
            description:
              note ||
              `Selisih kas lebih disetujui sebagai keuntungan: ${gainAmount}`,
            created_by: req.user?.id || null,
          },
        });

        const updatedSession =
          await tx.cash_sessions.update({
            where: {
              id: session.id,
            },
            data: {
              difference_status: 'APPROVED_GAIN',
              difference_note: note || null,
            },
          });

        return {
          entry,
          session: updatedSession,
        };
      },
    );

    await createActivityLog({
      user_id: req.user?.id || null,
      action: 'APPROVE_CASH_DIFFERENCE_GAIN',
      description: `Selisih kas ${gainAmount} disetujui sebagai keuntungan`,
      reference_type: 'CASH_SESSION',
      reference_id: session.id,
    });

    return res.json(result);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        'Failed to approve cash difference as profit',
    });
  }
};

export const ignoreCashDifference = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { note } = req.body;

    const session = await prisma.cash_sessions.findUnique({
      where: {
        id,
      },
    });

    if (!session) {
      return res.status(404).json({
        message: 'Cash session not found',
      });
    }

    if (session.status !== 'CLOSED') {
      return res.status(400).json({
        message:
          'Selisih hanya dapat diproses setelah kas ditutup.',
      });
    }

    const difference = Number(session.difference || 0);

    if (difference > 0) {
      return res.status(400).json({
        message:
          'Selisih kas lebih tidak boleh diabaikan. Catat sebagai keuntungan selisih kas.',
      });
    }

    if (session.difference_status !== 'PENDING') {
      return res.status(400).json({
        message:
          'Cash difference has already been reviewed',
      });
    }

    const updatedSession =
      await prisma.cash_sessions.update({
        where: {
          id: session.id,
        },
        data: {
          difference_status: 'IGNORED',
          difference_note: note || null,
        },
      });

    await createActivityLog({
      user_id: req.user?.id || null,
      action: 'IGNORE_CASH_DIFFERENCE',
      description: `Selisih kas ${Number(
        session.difference || 0,
      )} diabaikan oleh owner`,
      reference_type: 'CASH_SESSION',
      reference_id: session.id,
    });

    return res.json(updatedSession);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        'Failed to ignore cash difference',
    });
  }
};
