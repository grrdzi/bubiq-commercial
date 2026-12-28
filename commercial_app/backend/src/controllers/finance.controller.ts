import { hasThirdPartyFinanceHistory, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";

import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import {
  recordFinancialEntry,
} from "../services/financialLedger.service";

const DEFAULT_FINANCIAL_ACCOUNTS = [
  {
    code: "CASH_STORAGE" as const,
    name: "Kas Simpanan",
    account_type: "CASH_STORAGE",
  },
  {
    code: "BUSINESS_BANK" as const,
    name: "Rekening Usaha",
    account_type: "BANK",
  },
  {
    code: "THR_CASH_RESERVE" as const,
    name: "Kas THR",
    account_type: "THR_RESERVE",
  },
];

type AuthRequest = Request & {
  user?: {
    id: number;
    role: string;
    name?: string;
  };
};

function normalizeAmount(value: unknown) {
  const amount = Number(value || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Nominal harus lebih besar dari 0");
  }

  return amount;
}

function makeTransferGroup() {
  return `TRF-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const FINANCE_ACCOUNT_CODES = [
  "CASH_STORAGE",
  "BUSINESS_BANK",
  "THR_CASH_RESERVE",
] as const;

function roundMoney(value: unknown) {
  const amount = Number(value || 0);
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function sameMoney(left: unknown, right: unknown) {
  return Math.abs(roundMoney(left) - roundMoney(right)) < 0.005;
}

function normalizeLimit(value: unknown, fallback: number, maximum: number) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.min(Math.floor(parsed), maximum);
}

type FinanceDateRange = {
  isFiltered: boolean;
  startDate: Date | null;
  endExclusive: Date | null;
  startDateText: string | null;
  endDateText: string | null;
};

function parseFinanceDateOnly(value: unknown, fieldLabel: string) {
  const text = String(value || "").trim();

  if (!text) return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);

  if (!match) {
    throw new Error(`${fieldLabel} harus berformat YYYY-MM-DD`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const calendarProbe = new Date(Date.UTC(year, month - 1, day));

  if (
    calendarProbe.getUTCFullYear() !== year ||
    calendarProbe.getUTCMonth() !== month - 1 ||
    calendarProbe.getUTCDate() !== day
  ) {
    throw new Error(`${fieldLabel} tidak valid`);
  }

  // Finance day boundaries follow WIB (Asia/Jakarta, UTC+7),
  // independent from the server's operating-system timezone.
  const date = new Date(Date.UTC(year, month - 1, day, -7, 0, 0, 0));

  return { text, date };
}

function getFinanceDateRange(query: Request["query"]): FinanceDateRange {
  const start = parseFinanceDateOnly(
    query.startDate ?? query.start_date,
    "Tanggal awal",
  );
  const end = parseFinanceDateOnly(
    query.endDate ?? query.end_date,
    "Tanggal akhir",
  );

  if (!start && !end) {
    return {
      isFiltered: false,
      startDate: null,
      endExclusive: null,
      startDateText: null,
      endDateText: null,
    };
  }

  if (!start || !end) {
    throw new Error("Tanggal awal dan tanggal akhir wajib diisi bersamaan");
  }

  if (start.date.getTime() > end.date.getTime()) {
    throw new Error("Tanggal awal tidak boleh melewati tanggal akhir");
  }

  const endExclusive = new Date(end.date.getTime() + 24 * 60 * 60 * 1000);

  return {
    isFiltered: true,
    startDate: start.date,
    endExclusive,
    startDateText: start.text,
    endDateText: end.text,
  };
}

function buildFinanceCreatedAtWhere(range: FinanceDateRange) {
  if (!range.isFiltered || !range.startDate || !range.endExclusive) {
    return {};
  }

  return {
    created_at: {
      gte: range.startDate,
      lt: range.endExclusive,
    },
  };
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function getCurrentWibDayRange(now = new Date()) {
  const wibNow = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const day = wibNow.getUTCDate();
  const startDate = new Date(Date.UTC(year, month, day, -7, 0, 0, 0));
  const endExclusive = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);

  return { startDate, endExclusive };
}

function getCurrentWibMonthRange(now = new Date()) {
  const wibNow = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const startDate = new Date(Date.UTC(year, month, 1, -7, 0, 0, 0));
  const endExclusive = new Date(Date.UTC(year, month + 1, 1, -7, 0, 0, 0));
  const monthLabel = new Date(Date.UTC(year, month, 1)).toLocaleDateString(
    "id-ID",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );

  return { startDate, endExclusive, monthLabel };
}

type ReconciliationAccount = {
  id: number;
  code: string;
  name: string;
  balance: unknown;
  is_active: boolean;
};

type ReconciliationEntry = {
  id: number;
  account_id: number;
  direction: string;
  category: string;
  amount: unknown;
  balance_before: unknown;
  balance_after: unknown;
};

function calculateFinanceReconciliation(
  accounts: ReconciliationAccount[],
  entries: ReconciliationEntry[],
  missingAccounts: string[],
) {
  const accountResults = accounts.map((account) => {
    const accountEntries = entries.filter(
      (entry) => entry.account_id === account.id,
    );

    const firstEntry = accountEntries[0];
    const openingBaseBalance = firstEntry
      ? firstEntry.category === "OPENING_BALANCE"
        ? 0
        : roundMoney(firstEntry.balance_before)
      : roundMoney(account.balance);

    let runningBalance = openingBaseBalance;
    let chainIssueCount = 0;

    for (const entry of accountEntries) {
      const expectedBefore = roundMoney(runningBalance);
      const expectedAfter = roundMoney(
        entry.direction === "IN"
          ? expectedBefore + Number(entry.amount || 0)
          : expectedBefore - Number(entry.amount || 0),
      );

      if (
        !sameMoney(entry.balance_before, expectedBefore) ||
        !sameMoney(entry.balance_after, expectedAfter)
      ) {
        chainIssueCount += 1;
      }

      runningBalance = expectedAfter;
    }

    const accountBalance = roundMoney(account.balance);
    const ledgerBalance = roundMoney(runningBalance);
    const difference = roundMoney(accountBalance - ledgerBalance);

    return {
      account_id: account.id,
      account_code: account.code,
      account_name: account.name,
      account_balance: accountBalance,
      ledger_balance: ledgerBalance,
      difference,
      opening_base_balance: openingBaseBalance,
      entry_count: accountEntries.length,
      chain_issue_count: chainIssueCount,
      is_reconciled:
        account.is_active !== false &&
        sameMoney(difference, 0) &&
        chainIssueCount === 0,
    };
  });

  const issueCount =
    missingAccounts.length +
    accountResults.reduce(
      (total, account) =>
        total +
        account.chain_issue_count +
        (sameMoney(account.difference, 0) ? 0 : 1),
      0,
    );

  return {
    is_reconciled:
      missingAccounts.length === 0 &&
      accountResults.every((account) => account.is_reconciled),
    issue_count: issueCount,
    checked_at: new Date().toISOString(),
    accounts: accountResults,
  };
}

export const getFinanceOverview = async (
  req: Request,
  res: Response,
) => {
  try {
    const dateRange = getFinanceDateRange(req.query);
    const limit = normalizeLimit(
      req.query.limit,
      dateRange.isFiltered ? 1000 : 120,
      2000,
    );

    const { startDate: todayStart, endExclusive: tomorrowStart } =
      getCurrentWibDayRange();

    const entryRangeWhere = buildFinanceCreatedAtWhere(dateRange);
    const periodCreatedAtWhere = dateRange.isFiltered
      ? entryRangeWhere
      : {
          created_at: {
            gte: todayStart,
            lt: tomorrowStart,
          },
        };

    const financeAccountWhere = {
      account: {
        code: {
          in: [...FINANCE_ACCOUNT_CODES],
        },
      },
    };

    const [
      accounts,
      entries,
      ledgerEntries,
      todayEntries,
      periodEntries,
      totalEntryCount,
      periodEntryCount,
    ] = await Promise.all([
      prisma.financial_accounts.findMany({
        where: {
          code: {
            in: [...FINANCE_ACCOUNT_CODES],
          },
        },
        orderBy: {
          code: "asc",
        },
      }),
      prisma.financial_entries.findMany({
        where: {
          ...financeAccountWhere,
          ...entryRangeWhere,
        },
        take: limit,
        orderBy: [
          {
            created_at: "desc",
          },
          {
            id: "desc",
          },
        ],
        include: {
          account: true,
          creator: {
            select: {
              id: true,
              name: true,
              username: true,
              role: true,
            },
          },
        },
      }),
      prisma.financial_entries.findMany({
        where: financeAccountWhere,
        orderBy: [
          {
            created_at: "asc",
          },
          {
            id: "asc",
          },
        ],
        select: {
          id: true,
          account_id: true,
          direction: true,
          category: true,
          amount: true,
          balance_before: true,
          balance_after: true,
        },
      }),
      prisma.financial_entries.findMany({
        where: {
          ...financeAccountWhere,
          created_at: {
            gte: todayStart,
            lt: tomorrowStart,
          },
        },
        select: {
          direction: true,
          category: true,
          amount: true,
        },
      }),
      prisma.financial_entries.findMany({
        where: {
          ...financeAccountWhere,
          ...periodCreatedAtWhere,
        },
        select: {
          direction: true,
          category: true,
          amount: true,
        },
      }),
      prisma.financial_entries.count({
        where: financeAccountWhere,
      }),
      prisma.financial_entries.count({
        where: {
          ...financeAccountWhere,
          ...periodCreatedAtWhere,
        },
      }),
    ]);

    const cashStorage = accounts.find(
      (account) => account.code === "CASH_STORAGE",
    );
    const businessBank = accounts.find(
      (account) => account.code === "BUSINESS_BANK",
    );
    const thrCashReserve = accounts.find(
      (account) => account.code === "THR_CASH_RESERVE",
    );

    const missingAccounts = DEFAULT_FINANCIAL_ACCOUNTS
      .filter(
        (defaultAccount) =>
          !accounts.some(
            (account) =>
              account.code === defaultAccount.code &&
              account.is_active !== false,
          ),
      )
      .map((account) => account.code);

    const isInitialized = missingAccounts.length === 0;

    const cashStorageBalance = roundMoney(cashStorage?.balance || 0);
    const businessBankBalance = roundMoney(businessBank?.balance || 0);
    const thrCashReserveBalance = roundMoney(thrCashReserve?.balance || 0);

    const summarizeEntries = (
      sourceEntries: Array<{
        direction: string;
        category: string;
        amount: unknown;
      }>,
    ) => {
      const externalEntries = sourceEntries.filter(
        (entry) => entry.category !== "ACCOUNT_TRANSFER",
      );

      const totalIn = externalEntries
        .filter((entry) => entry.direction === "IN")
        .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);

      const totalOut = externalEntries
        .filter((entry) => entry.direction === "OUT")
        .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);

      const internalTransfer = sourceEntries
        .filter(
          (entry) =>
            entry.category === "ACCOUNT_TRANSFER" &&
            entry.direction === "IN",
        )
        .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);

      return {
        totalIn: roundMoney(totalIn),
        totalOut: roundMoney(totalOut),
        net: roundMoney(totalIn - totalOut),
        internalTransfer: roundMoney(internalTransfer),
      };
    };

    const todaySummary = summarizeEntries(todayEntries);
    const periodSummary = summarizeEntries(periodEntries);

    const reconciliation = calculateFinanceReconciliation(
      accounts,
      ledgerEntries,
      missingAccounts,
    );

    return res.json({
      is_initialized: isInitialized,
      missing_accounts: missingAccounts,
      range: {
        is_filtered: dateRange.isFiltered,
        start_date: dateRange.startDateText,
        end_date: dateRange.endDateText,
        entry_count: periodEntryCount,
        returned_entry_count: entries.length,
        is_truncated: dateRange.isFiltered && periodEntryCount > entries.length,
      },
      summary: {
        cash_storage_balance: cashStorageBalance,
        business_bank_balance: businessBankBalance,
        thr_cash_reserve_balance: thrCashReserveBalance,
        total_business_fund: roundMoney(
          cashStorageBalance + businessBankBalance,
        ),
        total_fund_including_thr: roundMoney(
          cashStorageBalance + businessBankBalance + thrCashReserveBalance,
        ),
        today_in: todaySummary.totalIn,
        today_out: todaySummary.totalOut,
        today_net: todaySummary.net,
        today_internal_transfer: todaySummary.internalTransfer,
        today_entry_count: todayEntries.length,
        period_in: periodSummary.totalIn,
        period_out: periodSummary.totalOut,
        period_net: periodSummary.net,
        period_internal_transfer: periodSummary.internalTransfer,
        period_entry_count: periodEntryCount,
        total_entry_count: totalEntryCount,
      },
      reconciliation,
      accounts,
      recent_entries: entries,
    });
  } catch (error) {
    console.error(error);

    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil data keuangan usaha";
    const isDateValidationError =
      message.includes("Tanggal awal") ||
      message.includes("Tanggal akhir") ||
      message.includes("YYYY-MM-DD");

    return res.status(isDateValidationError ? 400 : 500).json({
      message:
        isDateValidationError
          ? message
          : "Gagal mengambil data keuangan usaha",
    });
  }
};


export const initializeFinanceAccounts = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;

    const result = await prisma.$transaction(async (tx) => {
      const accounts = [];

      for (const account of DEFAULT_FINANCIAL_ACCOUNTS) {
        const savedAccount = await tx.financial_accounts.upsert({
          where: {
            code: account.code,
          },
          update: {
            name: account.name,
            account_type: account.account_type,
            is_active: true,
            is_system: true,
          },
          create: {
            code: account.code,
            name: account.name,
            account_type: account.account_type,
            balance: 0,
            is_active: true,
            is_system: true,
          },
        });

        accounts.push(savedAccount);
      }

      return accounts;
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "INITIALIZE_FINANCE_ACCOUNTS",
      description: "Membuat akun awal Keuangan Usaha",
      reference_type: "FINANCE",
      reference_id: null,
    });

    return res.status(201).json({
      message: "Akun Keuangan Usaha berhasil dibuat",
      accounts: result,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membuat akun Keuangan Usaha",
    });
  }
};

export const getFinanceEntries = async (
  req: Request,
  res: Response,
) => {
  try {
    const accountCode = String(req.query.account_code || "").trim();
    const category = String(req.query.category || "").trim();
    const direction = String(req.query.direction || "").trim();
    const dateRange = getFinanceDateRange(req.query);
    const limit = normalizeLimit(
      req.query.limit,
      dateRange.isFiltered ? 1000 : 100,
      2000,
    );

    const entries = await prisma.financial_entries.findMany({
      where: {
        ...(direction && direction !== "ALL"
          ? {
              direction,
            }
          : {}),
        ...(category && category !== "ALL"
          ? {
              category,
            }
          : {}),
        ...(accountCode && accountCode !== "ALL"
          ? {
              account: {
                code: accountCode,
              },
            }
          : {}),
        ...buildFinanceCreatedAtWhere(dateRange),
      },
      take: limit,
      orderBy: [
        {
          created_at: "desc",
        },
        {
          id: "desc",
        },
      ],
      include: {
        account: true,
        creator: {
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
          },
        },
      },
    });

    return res.json(entries);
  } catch (error) {
    console.error(error);

    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil mutasi keuangan usaha";
    const isDateValidationError =
      message.includes("Tanggal awal") ||
      message.includes("Tanggal akhir") ||
      message.includes("YYYY-MM-DD");

    return res.status(isDateValidationError ? 400 : 500).json({
      message:
        isDateValidationError
          ? message
          : "Gagal mengambil mutasi keuangan usaha",
    });
  }
};


export const reconcileFinanceLedger = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;

    const result = await prisma.$transaction(async (tx) => {
      /*
       * Lock kedua akun dalam urutan ID yang stabil agar tidak bentrok
       * dengan mutasi lain yang sedang berjalan.
       */
      await tx.$queryRaw(
        Prisma.sql`
          SELECT id
          FROM financial_accounts
          WHERE code IN (${Prisma.join([...FINANCE_ACCOUNT_CODES])})
          ORDER BY id
          FOR UPDATE
        `,
      );

      const accounts = await tx.financial_accounts.findMany({
        where: {
          code: {
            in: [...FINANCE_ACCOUNT_CODES],
          },
          is_active: true,
        },
        orderBy: {
          id: "asc",
        },
      });

      const missingAccounts = FINANCE_ACCOUNT_CODES.filter(
        (code) => !accounts.some((account) => account.code === code),
      );

      if (missingAccounts.length > 0) {
        throw new Error(
          `Akun Keuangan Usaha belum lengkap: ${missingAccounts.join(", ")}`,
        );
      }

      // Under the already-held account locks, refuse rewriting any chain
      // containing actual or orphan titipan evidence. No partial repair.
      for (const account of accounts) {
        if (await hasThirdPartyFinanceHistory(tx, account.id)) throw new ThirdPartyCrossPathBlocked(
          "Rekonsiliasi akun dengan riwayat mutasi titipan memerlukan pemeriksaan terpisah.");
      }

      const accountResults = [];

      for (const account of accounts) {
        const entries = await tx.financial_entries.findMany({
          where: {
            account_id: account.id,
          },
          orderBy: [
            {
              created_at: "asc",
            },
            {
              id: "asc",
            },
          ],
        });

        const oldAccountBalance = roundMoney(account.balance);
        const firstEntry = entries[0];
        const openingBaseBalance = firstEntry
          ? firstEntry.category === "OPENING_BALANCE"
            ? 0
            : roundMoney(firstEntry.balance_before)
          : oldAccountBalance;

        let runningBalance = openingBaseBalance;
        let correctedEntryCount = 0;

        for (const entry of entries) {
          const expectedBefore = roundMoney(runningBalance);
          const expectedAfter = roundMoney(
            entry.direction === "IN"
              ? expectedBefore + Number(entry.amount || 0)
              : expectedBefore - Number(entry.amount || 0),
          );

          if (
            !sameMoney(entry.balance_before, expectedBefore) ||
            !sameMoney(entry.balance_after, expectedAfter)
          ) {
            await tx.financial_entries.update({
              where: {
                id: entry.id,
              },
              data: {
                balance_before: expectedBefore,
                balance_after: expectedAfter,
              },
            });

            correctedEntryCount += 1;
          }

          runningBalance = expectedAfter;
        }

        const newAccountBalance = roundMoney(runningBalance);

        if (!sameMoney(oldAccountBalance, newAccountBalance)) {
          await tx.financial_accounts.update({
            where: {
              id: account.id,
            },
            data: {
              balance: newAccountBalance,
            },
          });
        }

        accountResults.push({
          account_id: account.id,
          account_code: account.code,
          account_name: account.name,
          old_balance: oldAccountBalance,
          new_balance: newAccountBalance,
          balance_difference: roundMoney(
            newAccountBalance - oldAccountBalance,
          ),
          opening_base_balance: openingBaseBalance,
          entry_count: entries.length,
          corrected_entry_count: correctedEntryCount,
        });
      }

      return {
        accounts: accountResults,
        corrected_entry_count: accountResults.reduce(
          (total, account) => total + account.corrected_entry_count,
          0,
        ),
      };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "RECONCILE_FINANCE_LEDGER",
      description:
        `Rekonsiliasi Keuangan Usaha: ${result.corrected_entry_count} mutasi diperbaiki; ` +
        result.accounts
          .map(
            (account) =>
              `${account.account_code} ${account.old_balance} -> ${account.new_balance}`,
          )
          .join("; "),
      reference_type: "FINANCE",
      reference_id: null,
    });

    return res.json({
      message: "Ledger Keuangan Usaha berhasil disinkronkan",
      ...result,
    });
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error(error);

    return res.status(error instanceof Error ? 400 : 500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menyinkronkan ledger Keuangan Usaha",
    });
  }
};


export const transferBusinessFund = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const {
      from_account_code,
      to_account_code,
      amount,
      notes,
    } = req.body;

    const fromCode = String(from_account_code || "").toUpperCase();
    const toCode = String(to_account_code || "").toUpperCase();

    if (
      !FINANCE_ACCOUNT_CODES.includes(
        fromCode as (typeof FINANCE_ACCOUNT_CODES)[number],
      ) ||
      !FINANCE_ACCOUNT_CODES.includes(
        toCode as (typeof FINANCE_ACCOUNT_CODES)[number],
      )
    ) {
      return res.status(400).json({
        message: "Akun asal atau tujuan tidak valid",
      });
    }

    if (fromCode === toCode) {
      return res.status(400).json({
        message: "Akun asal dan tujuan tidak boleh sama",
      });
    }

    const cleanAmount = normalizeAmount(amount);
    const transferGroup = makeTransferGroup();

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`
          SELECT id
          FROM financial_accounts
          WHERE code IN (${Prisma.join([fromCode, toCode])})
          ORDER BY id
          FOR UPDATE
        `,
      );

      const outEntry = await recordFinancialEntry(tx, {
        accountCode: fromCode as
          | "CASH_STORAGE"
          | "BUSINESS_BANK"
          | "THR_CASH_RESERVE",
        direction: "OUT",
        category: "ACCOUNT_TRANSFER",
        amount: cleanAmount,
        referenceType: "ACCOUNT_TRANSFER",
        referenceId: null,
        description:
          notes ||
          `Transfer dana usaha dari ${fromCode} ke ${toCode}`,
        createdBy: user?.id || null,
        transferGroup,
        allowNegativeBalance: false,
      });

      const inEntry = await recordFinancialEntry(tx, {
        accountCode: toCode as
          | "CASH_STORAGE"
          | "BUSINESS_BANK"
          | "THR_CASH_RESERVE",
        direction: "IN",
        category: "ACCOUNT_TRANSFER",
        amount: cleanAmount,
        referenceType: "ACCOUNT_TRANSFER",
        referenceId: null,
        description:
          notes ||
          `Transfer dana usaha dari ${fromCode} ke ${toCode}`,
        createdBy: user?.id || null,
        transferGroup,
      });

      return {
        outEntry,
        inEntry,
      };
    });

    await createActivityLog({
      user_id: user?.id || null,
      action: "TRANSFER_BUSINESS_FUND",
      description: `Transfer dana usaha ${fromCode} ke ${toCode} sebesar ${cleanAmount}`,
      reference_type: "FINANCE",
      reference_id: null,
    });

    return res.status(201).json({
      message: "Transfer dana usaha berhasil",
      ...result,
    });
  } catch (error) {
    console.error(error);

    return res.status(error instanceof Error ? 400 : 500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal transfer dana usaha",
    });
  }
};


export const createFinanceOutflow = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const {
      account_code,
      category,
      amount,
      notes,
      allow_duplicate_owner_withdrawal,
    } = req.body;

    const accountCode = String(account_code || "").toUpperCase();

    if (!["CASH_STORAGE", "BUSINESS_BANK"].includes(accountCode)) {
      return res.status(400).json({
        message: "Sumber dana tidak valid",
      });
    }

    const cleanCategory = String(category || "OPERATIONAL_EXPENSE").toUpperCase();

    const allowedOutflowCategories = [
      "OPERATIONAL_EXPENSE",
      "OWNER_WITHDRAWAL",
      "NON_PROFIT_OUTFLOW",
    ];

    if (!allowedOutflowCategories.includes(cleanCategory)) {
      return res.status(400).json({
        message: "Kategori transaksi dana usaha tidak valid",
      });
    }

    const noteText = String(notes || "").trim();

    if (!noteText) {
      return res.status(400).json({
        message: "Catatan transaksi wajib diisi",
      });
    }

    const existingAccount = await prisma.financial_accounts.findUnique({
      where: {
        code: accountCode,
      },
    });

    if (!existingAccount || existingAccount.is_active === false) {
      return res.status(400).json({
        message:
          "Akun Keuangan Usaha belum dibuat. Klik tombol Buat Akun Keuangan Usaha terlebih dahulu.",
      });
    }

    const cleanAmount = normalizeAmount(amount);

    if (
      cleanCategory === "OWNER_WITHDRAWAL" &&
      allow_duplicate_owner_withdrawal !== true
    ) {
      const ownerMonth = getCurrentWibMonthRange();
      const existingOwnerWithdrawal = await prisma.financial_entries.aggregate({
        where: {
          direction: "OUT",
          category: "OWNER_WITHDRAWAL",
          created_at: {
            gte: ownerMonth.startDate,
            lt: ownerMonth.endExclusive,
          },
        },
        _count: {
          _all: true,
        },
        _sum: {
          amount: true,
        },
      });

      const existingCount = existingOwnerWithdrawal._count._all;
      const existingTotal = roundMoney(existingOwnerWithdrawal._sum.amount || 0);

      if (existingCount > 0) {
        return res.status(409).json({
          code: "OWNER_WITHDRAWAL_EXISTS",
          message:
            `${ownerMonth.monthLabel} sudah memiliki ${existingCount} pengambilan owner ` +
            `dengan total ${existingTotal}. Periksa histori sebelum menambah transaksi baru.`,
          month: ownerMonth.monthLabel,
          existing_count: existingCount,
          existing_total: existingTotal,
        });
      }
    }

    const entry = await prisma.$transaction(async (tx) => {
      return recordFinancialEntry(tx, {
        accountCode: accountCode as "CASH_STORAGE" | "BUSINESS_BANK",
        direction: "OUT",
        category: cleanCategory,
        amount: cleanAmount,
        referenceType: "FINANCE_OUTFLOW",
        referenceId: null,
        description: noteText,
        createdBy: user?.id || null,
        allowNegativeBalance: false,
      });
    });

    const activityAction =
      cleanCategory === "OWNER_WITHDRAWAL"
        ? "CREATE_OWNER_WITHDRAWAL"
        : cleanCategory === "NON_PROFIT_OUTFLOW"
          ? "CREATE_NON_PROFIT_OUTFLOW"
          : "CREATE_OPERATIONAL_EXPENSE";

    const activityDescription =
      cleanCategory === "OWNER_WITHDRAWAL"
        ? `Pengambilan owner dari ${accountCode} sebesar ${cleanAmount}`
        : cleanCategory === "NON_PROFIT_OUTFLOW"
          ? `Pengeluaran tidak potong profit dari ${accountCode} sebesar ${cleanAmount}`
          : `Pengeluaran operasional dari ${accountCode} sebesar ${cleanAmount}`;

    await createActivityLog({
      user_id: user?.id || null,
      action: activityAction,
      description: activityDescription,
      reference_type: "FINANCE_ENTRY",
      reference_id: entry.id,
    });

    return res.status(201).json({
      message:
        cleanCategory === "OWNER_WITHDRAWAL"
          ? "Pengambilan owner berhasil dicatat"
          : cleanCategory === "NON_PROFIT_OUTFLOW"
            ? "Pengeluaran tidak potong profit berhasil dicatat"
            : "Pengeluaran operasional berhasil dicatat",
      entry,
    });
  } catch (error) {
    console.error(error);

    return res.status(error instanceof Error ? 400 : 500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal mencatat transaksi dana usaha",
    });
  }
};


export const createFinanceAdjustment = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const user = req.user;
    const {
      account_code,
      direction,
      amount,
      category = "MANUAL_ADJUSTMENT",
      notes,
    } = req.body;

    const accountCode = String(account_code || "").toUpperCase();
    const cleanDirection = String(direction || "").toUpperCase();

    if (!["CASH_STORAGE", "BUSINESS_BANK"].includes(accountCode)) {
      return res.status(400).json({
        message: "Akun saldo tidak valid",
      });
    }

    if (!["IN", "OUT"].includes(cleanDirection)) {
      return res.status(400).json({
        message: "Arah koreksi harus IN atau OUT",
      });
    }

    const cleanCategory = String(category || "MANUAL_ADJUSTMENT").toUpperCase();

    if (!["OPENING_BALANCE", "MANUAL_ADJUSTMENT"].includes(cleanCategory)) {
      return res.status(400).json({
        message: "Kategori saldo tidak valid",
      });
    }

    const existingAccount = await prisma.financial_accounts.findUnique({
      where: {
        code: accountCode,
      },
    });

    if (!existingAccount || existingAccount.is_active === false) {
      return res.status(400).json({
        message:
          "Akun Keuangan Usaha belum dibuat. Klik tombol Buat Akun Keuangan Usaha terlebih dahulu.",
      });
    }

    const cleanAmount = normalizeAmount(amount);

    const entry = await prisma.$transaction(async (tx) => {
      return recordFinancialEntry(tx, {
        accountCode: accountCode as "CASH_STORAGE" | "BUSINESS_BANK",
        direction: cleanDirection as "IN" | "OUT",
        category: cleanCategory,
        amount: cleanAmount,
        referenceType: cleanCategory,
        referenceId: null,
        description:
          notes ||
          (cleanCategory === "OPENING_BALANCE"
            ? `Saldo awal ${accountCode}`
            : `Koreksi saldo ${accountCode}`),
        createdBy: user?.id || null,
        allowNegativeBalance: cleanDirection === "OUT" ? false : true,
      });
    });

    await createActivityLog({
      user_id: user?.id || null,
      action:
        cleanCategory === "OPENING_BALANCE"
          ? "CREATE_OPENING_BALANCE"
          : "CREATE_FINANCE_ADJUSTMENT",
      description: `${cleanDirection === "IN" ? "Menambah" : "Mengurangi"} saldo ${accountCode} sebesar ${cleanAmount}`,
      reference_type: "FINANCE_ENTRY",
      reference_id: entry.id,
    });

    return res.status(201).json({
      message:
        cleanCategory === "OPENING_BALANCE"
          ? "Saldo awal berhasil dicatat"
          : "Koreksi saldo berhasil dicatat",
      entry,
    });
  } catch (error) {
    console.error(error);

    return res.status(error instanceof Error ? 400 : 500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal mencatat saldo",
    });
  }
};
