import { Request, Response } from "express";
import { Prisma } from "@prisma/client";

import prisma from "../config/prisma";
import { assertThirdPartyLedgerReferenceSafe, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { recordFinancialEntry } from "../services/financialLedger.service";
import {
  calculateSaleFinancialSummary,
  isSaleRecognizedWithinRange,
} from "../services/saleFinancial.service";

type AuthRequest = Request & {
  user?: {
    id: number;
    role: string;
    username?: string;
  };
};

type MoneySource =
  | "CASH_DRAWER"
  | "CASH_STORAGE"
  | "BUSINESS_BANK"
  | "LEGACY_CASH_ENTRY"
  | "LEGACY_FINANCIAL_ENTRY"
  | "OPENING_BALANCE"
  | "PAYROLL";

function toNumber(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount : 0;
}

function roundMoney(value: unknown) {
  return Math.round((toNumber(value) + Number.EPSILON) * 100) / 100;
}

function parseDateOnly(value: unknown, label = "Tanggal") {
  const text = String(value || "").slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);

  if (!match) {
    throw new Error(`${label} tidak valid`);
  }

  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

  if (Number.isNaN(date.getTime())) {
    throw new Error(`${label} tidak valid`);
  }

  return date;
}

function getJakartaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return parseDateOnly(parts);
}

function getMonthRange(value?: unknown) {
  const text = String(value || "").trim();
  const match = /^(\d{4})-(\d{2})$/.exec(text);
  const today = getJakartaToday();
  const year = match ? Number(match[1]) : today.getUTCFullYear();
  const month = match ? Number(match[2]) : today.getUTCMonth() + 1;

  if (month < 1 || month > 12) {
    throw new Error("Periode bulan tidak valid");
  }

  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));
  const endExclusive = new Date(Date.UTC(year, month, 1));

  return {
    key: `${year}-${String(month).padStart(2, "0")}`,
    start,
    end,
    endExclusive,
  };
}

function dateTimeRangeFromDateOnly(start: Date, endExclusive: Date) {
  // DATE di database disimpan tanpa zona waktu. Untuk created_at timestamp,
  // gunakan batas WIB yang dikonversi ke UTC.
  const utcStart = new Date(start.getTime() - 7 * 60 * 60 * 1000);
  const utcEnd = new Date(endExclusive.getTime() - 7 * 60 * 60 * 1000);
  return { utcStart, utcEnd };
}

function normalizeSource(value: unknown): MoneySource {
  const source = String(value || "").toUpperCase() as MoneySource;
  const allowed: MoneySource[] = [
    "CASH_DRAWER",
    "CASH_STORAGE",
    "BUSINESS_BANK",
    "LEGACY_CASH_ENTRY",
    "LEGACY_FINANCIAL_ENTRY",
    "OPENING_BALANCE",
    "PAYROLL",
  ];

  if (!allowed.includes(source)) {
    throw new Error("Sumber dana tidak valid");
  }

  return source;
}

function normalizeMealEntitlement(value: unknown) {
  const entitlement = String(value || "NONE").toUpperCase();
  if (!["FULL", "HALF", "NONE", "CUSTOM"].includes(entitlement)) {
    throw new Error("Hak uang makan tidak valid");
  }
  return entitlement;
}

function normalizePaidLeaveMealDays(value: unknown) {
  const parsed = Math.floor(toNumber(value));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 31) {
    throw new Error("Jatah libur dengan uang makan harus antara 0 sampai 31 hari per bulan");
  }
  return parsed;
}

function normalizeAttendanceStatus(value: unknown) {
  const status = String(value || "ABSENT").toUpperCase();
  if (!["PRESENT", "HALF_DAY", "ABSENT", "LEAVE", "SICK"].includes(status)) {
    throw new Error("Status kehadiran tidak valid");
  }
  return status;
}

function normalizeAdvanceDeductionMode(value: unknown) {
  const mode = String(value || "MANUAL").toUpperCase();
  if (!["MANUAL", "FIXED_MONTHLY"].includes(mode)) {
    throw new Error("Metode cicilan kasbon tidak valid");
  }
  return mode;
}

async function getAdvanceBalance(
  client: Prisma.TransactionClient | typeof prisma,
  employeeId: number,
  until?: Date,
) {
  const rows = await (client as any).employee_advance_ledger.findMany({
    where: {
      employee_id: employeeId,
      ...(until
        ? {
            transaction_date: {
              lte: until,
            },
          }
        : {}),
    },
    select: {
      direction: true,
      amount: true,
    },
  });

  return roundMoney(
    rows.reduce(
      (sum, row) =>
        sum +
        (String(row.direction).toUpperCase() === "DEBIT"
          ? toNumber(row.amount)
          : -toNumber(row.amount)),
      0,
    ),
  );
}

async function getMealBalance(
  client: Prisma.TransactionClient | typeof prisma,
  employeeId: number,
  until?: Date,
) {
  const [attendance, payouts] = await Promise.all([
    (client as any).employee_attendances.aggregate({
      where: {
        employee_id: employeeId,
        ...(until
          ? {
              work_date: {
                lte: until,
              },
            }
          : {}),
      },
      _sum: {
        meal_amount: true,
      },
    }),
    (client as any).employee_meal_payouts.aggregate({
      where: {
        employee_id: employeeId,
        ...(until
          ? {
              payout_date: {
                lte: until,
              },
            }
          : {}),
      },
      _sum: {
        amount: true,
      },
    }),
  ]);

  return roundMoney(
    toNumber(attendance._sum.meal_amount) - toNumber(payouts._sum.amount),
  );
}

async function ensureOpenCashSession(
  tx: Prisma.TransactionClient,
  cashSessionId: number,
) {
  const session = await tx.cash_sessions.findUnique({
    where: { id: cashSessionId },
  });

  if (!session) {
    throw new Error("Sesi Kas Laci tidak ditemukan");
  }

  if (session.status !== "OPEN") {
    throw new Error("Sesi Kas Laci sudah ditutup");
  }

  return session;
}

async function validateLegacyCashAllocation(
  tx: Prisma.TransactionClient,
  entryId: number,
  amount: number,
) {
  const entry = await tx.cash_entries.findUnique({
    where: { id: entryId },
  });

  if (!entry) {
    throw new Error("Pengeluaran Kas Laci lama tidak ditemukan");
  }

  await assertThirdPartyLedgerReferenceSafe(tx, entry);
  // Lock and reload to ensure reclassification cannot silently change an already
  // validated reference while a sale or another payroll request is in flight.
  await tx.$queryRaw`SELECT id FROM cash_entries WHERE id = ${entryId} FOR UPDATE`;
  const latest = await tx.cash_entries.findUnique({ where: { id: entryId } });
  if (!latest || latest.category !== entry.category || latest.reference_type !== entry.reference_type ||
      latest.reference_id !== entry.reference_id || String(latest.amount) !== String(entry.amount)) {
    throw new Error("Mutasi Kas Laci berubah; muat ulang.");
  }

  const [mealAllocated, advanceAllocated] = await Promise.all([
    (tx as any).employee_meal_payouts.aggregate({
      where: { cash_entry_id: entryId },
      _sum: { amount: true },
    }),
    (tx as any).employee_advance_ledger.aggregate({
      where: { cash_entry_id: entryId },
      _sum: { amount: true },
    }),
  ]);

  const allocated =
    toNumber(mealAllocated._sum.amount) +
    toNumber(advanceAllocated._sum.amount);

  if (roundMoney(allocated + amount) > roundMoney(entry.amount)) {
    throw new Error(
      `Alokasi melebihi nominal Kas Laci. Tersedia ${roundMoney(
        toNumber(entry.amount) - allocated,
      )}.`,
    );
  }

  return entry;
}

async function validateLegacyFinancialAllocation(
  tx: Prisma.TransactionClient,
  entryId: number,
  amount: number,
) {
  const entry = await tx.financial_entries.findUnique({
    where: { id: entryId },
    include: { _count: { select: { third_party_liability_events: true } } },
  });

  if (!entry) {
    throw new Error("Mutasi Keuangan Usaha lama tidak ditemukan");
  }

  if (entry._count.third_party_liability_events > 0) throw new ThirdPartyCrossPathBlocked();
  await assertThirdPartyLedgerReferenceSafe(tx, entry);
  await tx.$queryRaw`SELECT id FROM financial_entries WHERE id = ${entryId} FOR UPDATE`;
  const latest = await tx.financial_entries.findUnique({ where: { id: entryId },
    include: { _count: { select: { third_party_liability_events: true } } } });
  if (!latest || latest._count.third_party_liability_events > 0 ||
      latest.category !== entry.category || latest.reference_type !== entry.reference_type ||
      latest.reference_id !== entry.reference_id || latest.account_id !== entry.account_id ||
      String(latest.amount) !== String(entry.amount)) {
    throw new ThirdPartyCrossPathBlocked("Mutasi keuangan berubah atau terkait ledger titipan; muat ulang.");
  }

  const [mealAllocated, advanceAllocated] = await Promise.all([
    (tx as any).employee_meal_payouts.aggregate({
      where: { financial_entry_id: entryId },
      _sum: { amount: true },
    }),
    (tx as any).employee_advance_ledger.aggregate({
      where: { financial_entry_id: entryId },
      _sum: { amount: true },
    }),
  ]);

  const allocated =
    toNumber(mealAllocated._sum.amount) +
    toNumber(advanceAllocated._sum.amount);

  if (roundMoney(allocated + amount) > roundMoney(entry.amount)) {
    throw new Error(
      `Alokasi melebihi nominal mutasi. Tersedia ${roundMoney(
        toNumber(entry.amount) - allocated,
      )}.`,
    );
  }

  return entry;
}

async function createCashEntryForEmployee(
  tx: Prisma.TransactionClient,
  args: {
    cashSessionId: number;
    entryType: "IN" | "OUT";
    category: string;
    amount: number;
    affectProfit: boolean;
    description: string;
    referenceType: string;
    referenceId?: number | null;
    createdBy?: number | null;
    affectCash?: boolean;
  },
) {
  await ensureOpenCashSession(tx, args.cashSessionId);

  return tx.cash_entries.create({
    data: {
      cash_session_id: args.cashSessionId,
      entry_type: args.entryType,
      category: args.category,
      amount: args.amount,
      affect_profit: args.affectProfit,
      affect_cash: args.affectCash !== false,
      payment_method: "CASH",
      description: args.description,
      reference_type: args.referenceType,
      reference_id: args.referenceId || null,
      created_by: args.createdBy || null,
    },
  });
}

async function calculateTurnover(start: Date, endExclusive: Date) {
  const { utcStart, utcEnd } = dateTimeRangeFromDateOnly(start, endExclusive);

  const sales = await prisma.sales.findMany({
    where: {
      payment_status: {
        notIn: ["VOID", "CANCELLED", "RETURNED"],
      },
      OR: [
        { created_at: { gte: utcStart, lt: utcEnd } },
        { settled_at: { gte: utcStart, lt: utcEnd } },
      ],
    },
    include: {
      customer_payments: true,
      returns: true,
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
    },
  });

  return roundMoney(
    sales.reduce((sum, sale) => {
      const financial = calculateSaleFinancialSummary(sale);
      return isSaleRecognizedWithinRange(sale, utcStart, new Date(utcEnd.getTime() - 1), financial)
        ? sum + financial.finalRevenue
        : sum;
    }, 0),
  );
}

function calculatePayrollAmounts(input: {
  baseSalary: number;
  mealDue: number;
  commissionBase: number;
  commissionAdjustment: number;
  advanceDeduction: number;
  otherBonus: number;
  otherDeduction: number;
}) {
  const commissionFinal = Math.max(
    roundMoney(input.commissionBase + input.commissionAdjustment),
    0,
  );
  // Uang makan sudah diakui sebagai biaya pada tanggal hak muncul dari absensi.
  // Payroll hanya membayar sisa kewajiban uang makan, jadi jangan membebankan
  // mealDue untuk kedua kalinya ke profit.
  const payrollExpense = Math.max(
    roundMoney(
      input.baseSalary +
        commissionFinal +
        input.otherBonus -
        input.otherDeduction,
    ),
    0,
  );
  const netPay = Math.max(
    roundMoney(payrollExpense + input.mealDue - input.advanceDeduction),
    0,
  );

  return {
    commissionFinal,
    payrollExpense,
    netPay,
  };
}

export const getPayrollDashboard = async (req: Request, res: Response) => {
  try {
    const month = getMonthRange(req.query.month);
    const employees = await (prisma as any).employees.findMany({
      orderBy: [{ is_active: "desc" }, { name: "asc" }],
      include: {
        attendances: {
          where: {
            work_date: {
              gte: month.start,
              lt: month.endExclusive,
            },
          },
          orderBy: { work_date: "asc" },
        },
        meal_payouts: {
          where: {
            payout_date: {
              gte: month.start,
              lt: month.endExclusive,
            },
          },
          orderBy: [{ payout_date: "desc" }, { id: "desc" }],
          include: {
            cash_entry: true,
            financial_entry: {
              include: { account: true },
            },
          },
        },
        advance_rows: {
          orderBy: [{ transaction_date: "desc" }, { id: "desc" }],
          take: 30,
          include: {
            cash_entry: true,
            financial_entry: {
              include: { account: true },
            },
          },
        },
        payroll_rows: {
          where: {
            period: {
              period_start: month.start,
            },
          },
          include: {
            period: true,
            payment_splits: { orderBy: { id: "asc" } },
          },
        },
      },
    });

    const rows = await Promise.all(
      employees.map(async (employee) => {
        const [mealBalance, advanceBalance] = await Promise.all([
          getMealBalance(prisma, employee.id),
          getAdvanceBalance(prisma, employee.id),
        ]);
        const monthMealEarned = roundMoney(
          employee.attendances.reduce(
            (sum, attendance) => sum + toNumber(attendance.meal_amount),
            0,
          ),
        );
        const monthMealPaid = roundMoney(
          employee.meal_payouts.reduce(
            (sum, payout) => sum + toNumber(payout.amount),
            0,
          ),
        );
        const presentDays = employee.attendances.reduce((sum, attendance) => {
          const status = attendance.attendance_status;
          return sum + (status === "PRESENT" ? 1 : status === "HALF_DAY" ? 0.5 : 0);
        }, 0);

        return {
          ...employee,
          summary: {
            present_days: presentDays,
            meal_earned_month: monthMealEarned,
            meal_paid_month: monthMealPaid,
            meal_balance: mealBalance,
            advance_balance: advanceBalance,
          },
          payroll: employee.payroll_rows[0] || null,
          payroll_rows: undefined,
        };
      }),
    );

    const turnover = await calculateTurnover(month.start, month.endExclusive);

    return res.json({
      month: month.key,
      period_start: month.start,
      period_end: month.end,
      turnover,
      employees: rows,
      summary: {
        active_employees: rows.filter((row) => row.is_active).length,
        meal_earned: roundMoney(
          rows.reduce((sum, row) => sum + row.summary.meal_earned_month, 0),
        ),
        meal_paid: roundMoney(
          rows.reduce((sum, row) => sum + row.summary.meal_paid_month, 0),
        ),
        meal_outstanding: roundMoney(
          rows.reduce((sum, row) => sum + Math.max(row.summary.meal_balance, 0), 0),
        ),
        advance_outstanding: roundMoney(
          rows.reduce((sum, row) => sum + Math.max(row.summary.advance_balance, 0), 0),
        ),
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal memuat penggajian",
    });
  }
};

export const createEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) throw new Error("Nama karyawan wajib diisi");

    const employeeCode = String(req.body.employee_code || "").trim() ||
      `EMP-${Date.now().toString().slice(-6)}`;
    const baseSalary = roundMoney(req.body.base_salary);
    const mealRate = roundMoney(req.body.meal_rate);
    const commissionRate = toNumber(req.body.commission_rate ?? 1) / 100;
    const mealPaymentMode = String(req.body.meal_payment_mode || "DAILY").toUpperCase();
    const advanceDeductionMode = normalizeAdvanceDeductionMode(
      req.body.advance_deduction_mode || "MANUAL",
    );
    const advanceMonthlyDeduction = Math.max(
      roundMoney(req.body.advance_monthly_deduction),
      0,
    );
    const paidLeaveMealDaysPerMonth = normalizePaidLeaveMealDays(
      req.body.paid_leave_meal_days_per_month ?? 0,
    );

    if (!["DAILY", "ACCUMULATED"].includes(mealPaymentMode)) {
      throw new Error("Metode uang makan tidak valid");
    }
    if (baseSalary < 0 || mealRate < 0 || commissionRate < 0) {
      throw new Error("Nominal karyawan tidak boleh negatif");
    }

    const employee = await (prisma as any).employees.create({
      data: {
        employee_code: employeeCode,
        name,
        base_salary: baseSalary,
        meal_rate: mealRate,
        meal_payment_mode: mealPaymentMode,
        paid_leave_meal_days_per_month: paidLeaveMealDaysPerMonth,
        commission_rate: commissionRate,
        advance_deduction_mode: advanceDeductionMode,
        advance_monthly_deduction: advanceMonthlyDeduction,
        start_date: parseDateOnly(req.body.start_date || getJakartaToday().toISOString()),
        is_active: req.body.is_active !== false,
        notes: String(req.body.notes || "").trim() || null,
        created_by: req.user?.id || null,
      },
    });

    await prisma.activity_logs.create({
      data: {
        user_id: req.user?.id || null,
        action: "CREATE_EMPLOYEE",
        description: `Menambahkan karyawan ${employee.name}`,
        reference_type: "EMPLOYEE",
        reference_id: employee.id,
      },
    });

    return res.status(201).json(employee);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal menambah karyawan",
    });
  }
};

export const updateEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) throw new Error("Karyawan tidak valid");

    const current = await (prisma as any).employees.findUnique({ where: { id } });
    if (!current) return res.status(404).json({ message: "Karyawan tidak ditemukan" });

    const mealPaymentMode = String(
      req.body.meal_payment_mode ?? current.meal_payment_mode,
    ).toUpperCase();
    if (!["DAILY", "ACCUMULATED"].includes(mealPaymentMode)) {
      throw new Error("Metode uang makan tidak valid");
    }
    const advanceDeductionMode = normalizeAdvanceDeductionMode(
      req.body.advance_deduction_mode ?? current.advance_deduction_mode ?? "MANUAL",
    );
    const paidLeaveMealDaysPerMonth = normalizePaidLeaveMealDays(
      req.body.paid_leave_meal_days_per_month ??
        current.paid_leave_meal_days_per_month ??
        0,
    );

    const employee = await (prisma as any).employees.update({
      where: { id },
      data: {
        name: req.body.name === undefined ? undefined : String(req.body.name).trim(),
        employee_code:
          req.body.employee_code === undefined
            ? undefined
            : String(req.body.employee_code).trim(),
        base_salary:
          req.body.base_salary === undefined
            ? undefined
            : roundMoney(req.body.base_salary),
        meal_rate:
          req.body.meal_rate === undefined ? undefined : roundMoney(req.body.meal_rate),
        meal_payment_mode: mealPaymentMode,
        paid_leave_meal_days_per_month: paidLeaveMealDaysPerMonth,
        commission_rate:
          req.body.commission_rate === undefined
            ? undefined
            : toNumber(req.body.commission_rate) / 100,
        advance_deduction_mode: advanceDeductionMode,
        advance_monthly_deduction:
          req.body.advance_monthly_deduction === undefined
            ? undefined
            : Math.max(roundMoney(req.body.advance_monthly_deduction), 0),
        start_date:
          req.body.start_date === undefined
            ? undefined
            : parseDateOnly(req.body.start_date),
        is_active:
          req.body.is_active === undefined ? undefined : Boolean(req.body.is_active),
        notes:
          req.body.notes === undefined
            ? undefined
            : String(req.body.notes || "").trim() || null,
      },
    });

    await prisma.activity_logs.create({
      data: {
        user_id: req.user?.id || null,
        action: "UPDATE_EMPLOYEE",
        description: `Memperbarui data karyawan ${employee.name}`,
        reference_type: "EMPLOYEE",
        reference_id: employee.id,
      },
    });

    return res.json(employee);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal memperbarui karyawan",
    });
  }
};

export const upsertAttendance = async (req: AuthRequest, res: Response) => {
  try {
    const employeeId = Number(req.body.employee_id);
    const workDate = parseDateOnly(req.body.work_date);
    const status = normalizeAttendanceStatus(req.body.attendance_status);
    const entitlement = normalizeMealEntitlement(req.body.meal_entitlement);

    const employee = await (prisma as any).employees.findUnique({ where: { id: employeeId } });
    if (!employee) throw new Error("Karyawan tidak ditemukan");

    const monthStart = new Date(Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth(), 1));
    const lockedPeriod = await (prisma as any).payroll_periods.findUnique({
      where: { period_start: monthStart },
    });
    if (lockedPeriod && ["FINALIZED", "PAID"].includes(lockedPeriod.status)) {
      throw new Error("Payroll bulan tersebut sudah dikunci");
    }

    const rate = roundMoney(employee.meal_rate);
    let mealAmount = 0;
    if (entitlement === "FULL") mealAmount = rate;
    if (entitlement === "HALF") mealAmount = roundMoney(rate / 2);
    if (entitlement === "CUSTOM") mealAmount = roundMoney(req.body.custom_meal_amount);
    if (entitlement === "NONE") mealAmount = 0;

    if (mealAmount < 0) throw new Error("Uang makan tidak boleh negatif");

    const paymentMode = String(employee.meal_payment_mode || "ACCUMULATED").toUpperCase();

    if (paymentMode === "DAILY") {
      const paidRows = await (prisma as any).employee_meal_payouts.findMany({
        where: {
          employee_id: employeeId,
          payout_date: workDate,
          employee_payroll_id: null,
        },
        select: { amount: true },
      });
      const alreadyPaid = roundMoney(
        paidRows.reduce(
          (sum: number, row: { amount: unknown }) => sum + toNumber(row.amount),
          0,
        ),
      );
      if (alreadyPaid > mealAmount + 0.005) {
        throw new Error(
          `Pembayaran uang makan harian tanggal ini (${alreadyPaid}) sudah lebih besar dari hak baru (${mealAmount}). Koreksi pembayaran dahulu sebelum menurunkan hak.`,
        );
      }
    } else {
      // Untuk metode DIKUMPULKAN, payout_date adalah tanggal uang diambil,
      // bukan tanggal hak uang makan berasal. Penarikan hari ini boleh lebih
      // besar dari hak hari ini selama saldo kumulatif tetap mencukupi.
      const existingAttendance = await (prisma as any).employee_attendances.findUnique({
        where: {
          employee_id_work_date: {
            employee_id: employeeId,
            work_date: workDate,
          },
        },
        select: { meal_amount: true },
      });
      const currentBalanceThroughDate = await getMealBalance(prisma, employeeId, workDate);
      const projectedBalance = roundMoney(
        currentBalanceThroughDate -
          toNumber(existingAttendance?.meal_amount) +
          mealAmount,
      );
      if (projectedBalance < -0.005) {
        throw new Error(
          `Perubahan absensi membuat saldo uang makan menjadi minus (${projectedBalance}). Periksa hak/pengambilan uang makan sebelumnya.`,
        );
      }
    }

    const attendance = await (prisma as any).employee_attendances.upsert({
      where: {
        employee_id_work_date: {
          employee_id: employeeId,
          work_date: workDate,
        },
      },
      create: {
        employee_id: employeeId,
        work_date: workDate,
        attendance_status: status,
        meal_entitlement: entitlement,
        meal_rate_snapshot: rate,
        meal_amount: mealAmount,
        notes: String(req.body.notes || "").trim() || null,
        created_by: req.user?.id || null,
      },
      update: {
        attendance_status: status,
        meal_entitlement: entitlement,
        meal_rate_snapshot: rate,
        meal_amount: mealAmount,
        notes: String(req.body.notes || "").trim() || null,
        created_by: req.user?.id || null,
      },
    });

    await prisma.activity_logs.create({
      data: {
        user_id: req.user?.id || null,
        action: "UPSERT_EMPLOYEE_ATTENDANCE",
        description: `${employee.name} · ${workDate.toISOString().slice(0, 10)} · ${status} · uang makan ${mealAmount}`,
        reference_type: "EMPLOYEE_ATTENDANCE",
        reference_id: attendance.id,
      },
    });

    return res.json(attendance);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal menyimpan kehadiran",
    });
  }
};


export const saveDailyAttendanceBatch = async (req: AuthRequest, res: Response) => {
  try {
    const workDate = parseDateOnly(req.body.work_date || getJakartaToday().toISOString());
    const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
    const cashSessionId = Number(req.body.cash_session_id || 0) || null;

    if (entries.length === 0) {
      throw new Error("Belum ada karyawan yang akan disimpan");
    }

    const monthStart = new Date(
      Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth(), 1),
    );
    const lockedPeriod = await (prisma as any).payroll_periods.findUnique({
      where: { period_start: monthStart },
    });
    if (lockedPeriod && ["FINALIZED", "PAID"].includes(lockedPeriod.status)) {
      throw new Error("Payroll bulan tersebut sudah dikunci");
    }

    const result = await prisma.$transaction(async (tx) => {
      const saved: Array<Record<string, unknown>> = [];

      for (const raw of entries) {
        const employeeId = Number(raw?.employee_id || 0);
        if (!employeeId) continue;

        const employee = await (tx as any).employees.findUnique({
          where: { id: employeeId },
        });
        if (!employee || employee.is_active === false) continue;
        if (employee.start_date && new Date(employee.start_date) > workDate) continue;

        const status = normalizeAttendanceStatus(raw?.attendance_status);
        const rate = roundMoney(employee.meal_rate);
        let entitlement = "NONE";

        if (status === "PRESENT") {
          entitlement = "FULL";
        } else if (status === "HALF_DAY") {
          entitlement = "HALF";
        } else if (status === "LEAVE") {
          const paidLeaveQuota = Math.max(
            Math.floor(toNumber(employee.paid_leave_meal_days_per_month)),
            0,
          );

          if (paidLeaveQuota > 0) {
            const leaveMonthStart = new Date(
              Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth(), 1),
            );
            const leaveMonthEnd = new Date(
              Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth() + 1, 1),
            );
            const paidLeaveUsed = await (tx as any).employee_attendances.count({
              where: {
                employee_id: employeeId,
                attendance_status: "LEAVE",
                meal_amount: { gt: 0 },
                work_date: {
                  gte: leaveMonthStart,
                  lt: leaveMonthEnd,
                  not: workDate,
                },
              },
            });

            if (paidLeaveUsed < paidLeaveQuota) {
              entitlement = "FULL";
            }
          }
        }

        const mealAmount =
          entitlement === "FULL"
            ? rate
            : entitlement === "HALF"
              ? roundMoney(rate / 2)
              : 0;

        const paymentMode = String(employee.meal_payment_mode || "ACCUMULATED").toUpperCase();
        let alreadyPaidToday = 0;

        if (paymentMode === "DAILY") {
          const payoutsToday = await (tx as any).employee_meal_payouts.findMany({
            where: {
              employee_id: employeeId,
              payout_date: workDate,
              employee_payroll_id: null,
            },
            select: { amount: true },
          });
          alreadyPaidToday = roundMoney(
            payoutsToday.reduce(
              (sum: number, row: { amount: unknown }) => sum + toNumber(row.amount),
              0,
            ),
          );

          if (alreadyPaidToday > mealAmount + 0.005) {
            throw new Error(
              `${employee.name}: pembayaran uang makan harian tanggal ini (${alreadyPaidToday}) sudah lebih besar dari hak baru (${mealAmount}). Koreksi melalui detail uang makan terlebih dahulu.`,
            );
          }
        } else {
          // Untuk metode DIKUMPULKAN, uang yang diambil pada suatu tanggal
          // berasal dari saldo kumulatif. Jangan bandingkan payout hari ini
          // dengan hak hari ini; validasi saldo kumulatif setelah perubahan.
          const existingAttendance = await (tx as any).employee_attendances.findUnique({
            where: {
              employee_id_work_date: {
                employee_id: employeeId,
                work_date: workDate,
              },
            },
            select: { meal_amount: true },
          });
          const currentBalanceThroughDate = await getMealBalance(tx, employeeId, workDate);
          const projectedBalance = roundMoney(
            currentBalanceThroughDate -
              toNumber(existingAttendance?.meal_amount) +
              mealAmount,
          );
          if (projectedBalance < -0.005) {
            throw new Error(
              `${employee.name}: perubahan absensi membuat saldo uang makan menjadi minus (${projectedBalance}). Periksa hak/pengambilan uang makan sebelumnya.`,
            );
          }
        }

        const attendance = await (tx as any).employee_attendances.upsert({
          where: {
            employee_id_work_date: {
              employee_id: employeeId,
              work_date: workDate,
            },
          },
          create: {
            employee_id: employeeId,
            work_date: workDate,
            attendance_status: status,
            meal_entitlement: entitlement,
            meal_rate_snapshot: rate,
            meal_amount: mealAmount,
            notes: String(raw?.notes || "").trim() || null,
            created_by: req.user?.id || null,
          },
          update: {
            attendance_status: status,
            meal_entitlement: entitlement,
            meal_rate_snapshot: rate,
            meal_amount: mealAmount,
            notes: String(raw?.notes || "").trim() || null,
            created_by: req.user?.id || null,
          },
        });

        let paidNow = 0;
        let payoutSource: string | null = null;
        const shouldPayDaily =
          String(employee.meal_payment_mode).toUpperCase() === "DAILY" &&
          mealAmount > 0 &&
          raw?.record_payment !== false;

        if (shouldPayDaily) {
          const remainingToday = Math.max(
            roundMoney(mealAmount - alreadyPaidToday),
            0,
          );

          if (remainingToday > 0) {
            const source = normalizeSource(raw?.source_type || "CASH_DRAWER");
            if (!["CASH_DRAWER", "CASH_STORAGE", "BUSINESS_BANK"].includes(source)) {
              throw new Error(
                `${employee.name}: sumber pembayaran absensi harian tidak valid`,
              );
            }

            let payoutCashSessionId: number | null = null;
            let cashEntryId: number | null = null;
            let financialAccountId: number | null = null;
            let financialEntryId: number | null = null;

            if (source === "CASH_DRAWER") {
              if (!cashSessionId) {
                throw new Error(
                  `${employee.name}: Kas Laci belum dibuka untuk pembayaran uang makan`,
                );
              }
              payoutCashSessionId = cashSessionId;
              const cashEntry = await createCashEntryForEmployee(tx, {
                cashSessionId,
                entryType: "OUT",
                category: "EMPLOYEE_MEAL_ALLOWANCE",
                amount: remainingToday,
                affectProfit: false,
                description: `Uang makan harian ${employee.name} · ${workDate.toISOString().slice(0, 10)}`,
                referenceType: "EMPLOYEE_MEAL_PAYOUT",
                createdBy: req.user?.id || null,
              });
              cashEntryId = cashEntry.id;
            } else {
              const accountCode =
                source === "CASH_STORAGE" ? "CASH_STORAGE" : "BUSINESS_BANK";
              const financialEntry = await recordFinancialEntry(tx, {
                accountCode,
                direction: "OUT",
                category: "EMPLOYEE_MEAL_ALLOWANCE",
                amount: remainingToday,
                referenceType: "EMPLOYEE_MEAL_PAYOUT",
                description: `Uang makan harian ${employee.name} · ${workDate.toISOString().slice(0, 10)}`,
                createdBy: req.user?.id || null,
                allowNegativeBalance: false,
              });
              financialEntryId = financialEntry.id;
              financialAccountId = financialEntry.account_id;
            }

            await (tx as any).employee_meal_payouts.create({
              data: {
                employee_id: employeeId,
                payout_date: workDate,
                amount: remainingToday,
                source_type: source,
                cash_session_id: payoutCashSessionId,
                cash_entry_id: cashEntryId,
                financial_account_id: financialAccountId,
                financial_entry_id: financialEntryId,
                is_legacy_link: false,
                notes: `AUTO_ABSENSI_HARIAN:${workDate.toISOString().slice(0, 10)}`,
                created_by: req.user?.id || null,
              },
            });

            paidNow = remainingToday;
            payoutSource = source;
          }
        }

        saved.push({
          employee_id: employeeId,
          employee_name: employee.name,
          attendance_id: attendance.id,
          attendance_status: status,
          meal_entitlement: entitlement,
          meal_amount: mealAmount,
          meal_payment_mode: employee.meal_payment_mode,
          already_paid_today: alreadyPaidToday,
          paid_now: paidNow,
          payout_source: payoutSource,
        });
      }

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: "SAVE_DAILY_EMPLOYEE_ATTENDANCE",
          description: `Absensi harian ${workDate.toISOString().slice(0, 10)} · ${saved.length} karyawan`,
          reference_type: "EMPLOYEE_ATTENDANCE_DAY",
          reference_id: null,
        },
      });

      return saved;
    });

    return res.json({
      work_date: workDate,
      count: result.length,
      rows: result,
    });
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message:
        error instanceof Error ? error.message : "Gagal menyimpan absensi harian",
    });
  }
};

export const createMealPayout = async (req: AuthRequest, res: Response) => {
  try {
    const employeeId = Number(req.body.employee_id);
    const amount = roundMoney(req.body.amount);
    const payoutDate = parseDateOnly(req.body.payout_date || getJakartaToday().toISOString());
    const source = normalizeSource(req.body.source_type);
    const reclassifyLegacy = Boolean(req.body.reclassify_legacy);

    if (!employeeId || amount <= 0) throw new Error("Nominal uang makan tidak valid");

    const result = await prisma.$transaction(async (tx) => {
      const employee = await (tx as any).employees.findUnique({ where: { id: employeeId } });
      if (!employee) throw new Error("Karyawan tidak ditemukan");

      const available = await getMealBalance(tx, employeeId, payoutDate);
      if (amount > available + 0.005) {
        throw new Error(`Saldo uang makan tidak cukup. Tersedia ${available}.`);
      }

      let cashSessionId: number | null = null;
      let cashEntryId: number | null = null;
      let financialAccountId: number | null = null;
      let financialEntryId: number | null = null;
      let legacyLink = false;

      if (source === "CASH_DRAWER") {
        cashSessionId = Number(req.body.cash_session_id);
        const entry = await createCashEntryForEmployee(tx, {
          cashSessionId,
          entryType: "OUT",
          category: "EMPLOYEE_MEAL_ALLOWANCE",
          amount,
          affectProfit: false,
          description: `Uang makan ${employee.name}`,
          referenceType: "EMPLOYEE_MEAL_PAYOUT",
          createdBy: req.user?.id || null,
        });
        cashEntryId = entry.id;
      } else if (source === "CASH_STORAGE" || source === "BUSINESS_BANK") {
        const entry = await recordFinancialEntry(tx, {
          accountCode: source,
          direction: "OUT",
          category: "EMPLOYEE_MEAL_ALLOWANCE",
          amount,
          referenceType: "EMPLOYEE_MEAL_PAYOUT",
          description: `Uang makan ${employee.name}`,
          createdBy: req.user?.id || null,
          allowNegativeBalance: false,
        });
        financialEntryId = entry.id;
        financialAccountId = entry.account_id;
      } else if (source === "LEGACY_CASH_ENTRY") {
        const entryId = Number(req.body.legacy_entry_id);
        const entry = await validateLegacyCashAllocation(tx, entryId, amount);
        if (entry.entry_type !== "OUT") {
          throw new Error("Uang makan harus ditautkan ke pengeluaran Kas Laci");
        }
        cashEntryId = entry.id;
        cashSessionId = entry.cash_session_id;
        legacyLink = true;
        if (reclassifyLegacy) {
          await tx.cash_entries.update({
            where: { id: entry.id },
            data: {
              category: "EMPLOYEE_MEAL_ALLOWANCE",
              affect_profit: false,
              reference_type: "EMPLOYEE_MEAL_LEGACY",
            },
          });
        }
      } else if (source === "LEGACY_FINANCIAL_ENTRY") {
        const entryId = Number(req.body.legacy_entry_id);
        const entry = await validateLegacyFinancialAllocation(tx, entryId, amount);
        if (entry.direction !== "OUT") {
          throw new Error("Uang makan harus ditautkan ke mutasi keluar");
        }
        financialEntryId = entry.id;
        financialAccountId = entry.account_id;
        legacyLink = true;
        if (reclassifyLegacy) {
          await tx.financial_entries.update({
            where: { id: entry.id },
            data: {
              category: "EMPLOYEE_MEAL_ALLOWANCE",
              reference_type: "EMPLOYEE_MEAL_LEGACY",
            },
          });
        }
      } else {
        throw new Error("Sumber uang makan tidak sesuai");
      }

      const payout = await (tx as any).employee_meal_payouts.create({
        data: {
          employee_id: employeeId,
          payout_date: payoutDate,
          amount,
          source_type: source,
          cash_session_id: cashSessionId,
          cash_entry_id: cashEntryId,
          financial_account_id: financialAccountId,
          financial_entry_id: financialEntryId,
          is_legacy_link: legacyLink,
          notes: String(req.body.notes || "").trim() || null,
          created_by: req.user?.id || null,
        },
      });

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: legacyLink ? "LINK_LEGACY_EMPLOYEE_MEAL" : "PAY_EMPLOYEE_MEAL",
          description: `${employee.name} · ${amount} · ${source}`,
          reference_type: "EMPLOYEE_MEAL_PAYOUT",
          reference_id: payout.id,
        },
      });

      return payout;
    });

    return res.status(201).json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }

    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal mencatat uang makan",
    });
  }
};

export const bulkLinkLegacyMealPayouts = async (req: AuthRequest, res: Response) => {
  try {
    const employeeId = Number(req.body.employee_id);
    const source = normalizeSource(req.body.source_type);
    const reclassifyLegacy = req.body.reclassify_legacy !== false;
    const rawAllocations = Array.isArray(req.body.allocations) ? req.body.allocations : [];

    if (!employeeId) throw new Error("Karyawan belum dipilih");
    if (!["LEGACY_CASH_ENTRY", "LEGACY_FINANCIAL_ENTRY"].includes(source)) {
      throw new Error("Backfill massal hanya untuk transaksi lama Kas Laci/Keuangan Usaha");
    }
    if (rawAllocations.length === 0) throw new Error("Belum ada transaksi lama yang dipilih");
    if (rawAllocations.length > 100) throw new Error("Maksimal 100 alokasi dalam satu proses");

    const allocations = rawAllocations
      .map((row: any) => ({
        payoutDate: parseDateOnly(row.payout_date),
        amount: roundMoney(row.amount),
        legacyEntryId: Number(row.legacy_entry_id),
      }))
      .sort((a: any, b: any) => a.payoutDate.getTime() - b.payoutDate.getTime());

    for (const row of allocations) {
      if (!row.legacyEntryId || row.amount <= 0) {
        throw new Error("Ada alokasi transaksi lama yang tidak valid");
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const employee = await (tx as any).employees.findUnique({ where: { id: employeeId } });
      if (!employee) throw new Error("Karyawan tidak ditemukan");

      const created: any[] = [];
      let total = 0;

      for (const row of allocations) {
        const availableMeal = await getMealBalance(tx, employeeId, row.payoutDate);
        if (row.amount > availableMeal + 0.005) {
          throw new Error(
            `Saldo uang makan ${row.payoutDate.toISOString().slice(0, 10)} tidak cukup. ` +
              `Tersedia ${availableMeal}, alokasi ${row.amount}.`,
          );
        }

        let cashSessionId: number | null = null;
        let cashEntryId: number | null = null;
        let financialAccountId: number | null = null;
        let financialEntryId: number | null = null;

        if (source === "LEGACY_CASH_ENTRY") {
          const entry = await validateLegacyCashAllocation(tx, row.legacyEntryId, row.amount);
          if (entry.entry_type !== "OUT") {
            throw new Error(`Kas Laci #${row.legacyEntryId} bukan transaksi keluar`);
          }
          cashEntryId = entry.id;
          cashSessionId = entry.cash_session_id;
          if (reclassifyLegacy) {
            await tx.cash_entries.update({
              where: { id: entry.id },
              data: {
                category: "EMPLOYEE_MEAL_ALLOWANCE",
                affect_profit: true,
                reference_type: "EMPLOYEE_MEAL_LEGACY",
              },
            });
          }
        } else {
          const entry = await validateLegacyFinancialAllocation(tx, row.legacyEntryId, row.amount);
          if (entry.direction !== "OUT") {
            throw new Error(`Mutasi Keuangan #${row.legacyEntryId} bukan transaksi keluar`);
          }
          financialEntryId = entry.id;
          financialAccountId = entry.account_id;
          if (reclassifyLegacy) {
            await tx.financial_entries.update({
              where: { id: entry.id },
              data: {
                category: "EMPLOYEE_MEAL_ALLOWANCE",
                reference_type: "EMPLOYEE_MEAL_LEGACY",
              },
            });
          }
        }

        const payout = await (tx as any).employee_meal_payouts.create({
          data: {
            employee_id: employeeId,
            payout_date: row.payoutDate,
            amount: row.amount,
            source_type: source,
            cash_session_id: cashSessionId,
            cash_entry_id: cashEntryId,
            financial_account_id: financialAccountId,
            financial_entry_id: financialEntryId,
            is_legacy_link: true,
            notes: String(req.body.notes || "Backfill uang makan lama").trim() || null,
            created_by: req.user?.id || null,
          },
        });

        created.push(payout);
        total = roundMoney(total + row.amount);
      }

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: "BULK_LINK_LEGACY_EMPLOYEE_MEAL",
          description: `${employee.name} · ${created.length} transaksi lama · total ${total}`,
          reference_type: "EMPLOYEE",
          reference_id: employee.id,
        },
      });

      return { count: created.length, total, payouts: created };
    });

    return res.status(201).json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }

    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal backfill uang makan massal",
    });
  }
};

export const createAdvanceTransaction = async (req: AuthRequest, res: Response) => {
  try {
    const employeeId = Number(req.body.employee_id);
    const transactionType = String(req.body.transaction_type || "ADVANCE").toUpperCase();
    const direction = String(req.body.direction || (transactionType === "REPAYMENT" ? "CREDIT" : "DEBIT")).toUpperCase();
    const amount = roundMoney(req.body.amount);
    const transactionDate = parseDateOnly(req.body.transaction_date || getJakartaToday().toISOString());
    const requestedSource = normalizeSource(
      req.body.source_type ||
        (transactionType === "OPENING" ? "OPENING_BALANCE" : "CASH_DRAWER"),
    );

    // Defensive fix untuk build frontend lama:
    // sebelumnya saat user pindah OPENING -> ADVANCE, OPENING_BALANCE bisa
    // tertinggal dan dikirim ke backend. ADVANCE/REPAYMENT bukan saldo awal,
    // jadi fallback aman adalah Kas Laci (cash_session_id tetap divalidasi OPEN).
    const source: MoneySource =
      requestedSource === "OPENING_BALANCE" &&
      (transactionType === "ADVANCE" || transactionType === "REPAYMENT")
        ? "CASH_DRAWER"
        : requestedSource;

    const reclassifyLegacy = Boolean(req.body.reclassify_legacy);

    if (!employeeId || amount <= 0) throw new Error("Nominal kasbon tidak valid");
    if (!["OPENING", "ADVANCE", "REPAYMENT", "ADJUSTMENT"].includes(transactionType)) {
      throw new Error("Jenis transaksi kasbon tidak valid");
    }
    if (!["DEBIT", "CREDIT"].includes(direction)) throw new Error("Arah kasbon tidak valid");

    const result = await prisma.$transaction(async (tx) => {
      const employee = await (tx as any).employees.findUnique({ where: { id: employeeId } });
      if (!employee) throw new Error("Karyawan tidak ditemukan");

      if (direction === "CREDIT") {
        const balance = await getAdvanceBalance(tx, employeeId, transactionDate);
        if (amount > balance + 0.005) {
          throw new Error(`Pembayaran melebihi saldo kasbon. Saldo ${balance}.`);
        }
      }

      let cashSessionId: number | null = null;
      let cashEntryId: number | null = null;
      let financialAccountId: number | null = null;
      let financialEntryId: number | null = null;
      let legacyLink = false;

      if (source === "OPENING_BALANCE") {
        if (transactionType !== "OPENING" && transactionType !== "ADJUSTMENT") {
          throw new Error("Saldo awal hanya untuk transaksi opening/adjustment");
        }
      } else if (source === "CASH_DRAWER") {
        cashSessionId = Number(req.body.cash_session_id);
        const entry = await createCashEntryForEmployee(tx, {
          cashSessionId,
          entryType: direction === "DEBIT" ? "OUT" : "IN",
          category: direction === "DEBIT" ? "EMPLOYEE_ADVANCE" : "EMPLOYEE_ADVANCE_REPAYMENT",
          amount,
          affectProfit: false,
          description:
            direction === "DEBIT"
              ? `Kasbon karyawan ${employee.name}`
              : `Pengembalian kasbon ${employee.name}`,
          referenceType: "EMPLOYEE_ADVANCE",
          createdBy: req.user?.id || null,
        });
        cashEntryId = entry.id;
      } else if (source === "CASH_STORAGE" || source === "BUSINESS_BANK") {
        const entry = await recordFinancialEntry(tx, {
          accountCode: source,
          direction: direction === "DEBIT" ? "OUT" : "IN",
          category: direction === "DEBIT" ? "EMPLOYEE_ADVANCE" : "EMPLOYEE_ADVANCE_REPAYMENT",
          amount,
          referenceType: "EMPLOYEE_ADVANCE",
          description:
            direction === "DEBIT"
              ? `Kasbon karyawan ${employee.name}`
              : `Pengembalian kasbon ${employee.name}`,
          createdBy: req.user?.id || null,
          allowNegativeBalance: false,
        });
        financialEntryId = entry.id;
        financialAccountId = entry.account_id;
      } else if (source === "LEGACY_CASH_ENTRY") {
        const entry = await validateLegacyCashAllocation(tx, Number(req.body.legacy_entry_id), amount);
        const expectedEntryType = direction === "DEBIT" ? "OUT" : "IN";
        if (entry.entry_type !== expectedEntryType) {
          throw new Error(`Transaksi kasbon ${direction === "DEBIT" ? "baru" : "dibayar"} harus ditautkan ke kas ${expectedEntryType}`);
        }
        cashEntryId = entry.id;
        cashSessionId = entry.cash_session_id;
        legacyLink = true;
        if (reclassifyLegacy) {
          await tx.cash_entries.update({
            where: { id: entry.id },
            data: {
              category: direction === "DEBIT" ? "EMPLOYEE_ADVANCE" : "EMPLOYEE_ADVANCE_REPAYMENT",
              affect_profit: false,
              reference_type: "EMPLOYEE_ADVANCE_LEGACY",
            },
          });
        }
      } else if (source === "LEGACY_FINANCIAL_ENTRY") {
        const entry = await validateLegacyFinancialAllocation(tx, Number(req.body.legacy_entry_id), amount);
        const expectedDirection = direction === "DEBIT" ? "OUT" : "IN";
        if (entry.direction !== expectedDirection) {
          throw new Error(`Transaksi kasbon harus ditautkan ke mutasi ${expectedDirection}`);
        }
        financialEntryId = entry.id;
        financialAccountId = entry.account_id;
        legacyLink = true;
        if (reclassifyLegacy) {
          await tx.financial_entries.update({
            where: { id: entry.id },
            data: {
              category: direction === "DEBIT" ? "EMPLOYEE_ADVANCE" : "EMPLOYEE_ADVANCE_REPAYMENT",
              reference_type: "EMPLOYEE_ADVANCE_LEGACY",
            },
          });
        }
      } else {
        throw new Error("Sumber kasbon tidak valid");
      }

      const row = await (tx as any).employee_advance_ledger.create({
        data: {
          employee_id: employeeId,
          transaction_date: transactionDate,
          transaction_type: transactionType,
          direction,
          amount,
          source_type: source,
          cash_session_id: cashSessionId,
          cash_entry_id: cashEntryId,
          financial_account_id: financialAccountId,
          financial_entry_id: financialEntryId,
          is_legacy_link: legacyLink,
          notes: String(req.body.notes || "").trim() || null,
          created_by: req.user?.id || null,
        },
      });

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: `${transactionType}_EMPLOYEE_ADVANCE`,
          description: `${employee.name} · ${direction} ${amount} · ${source}`,
          reference_type: "EMPLOYEE_ADVANCE",
          reference_id: row.id,
        },
      });

      return row;
    });

    return res.status(201).json(result);
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }

    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal mencatat kasbon",
    });
  }
};

export const getLegacyLinkCandidates = async (req: Request, res: Response) => {
  try {
    const source = String(req.query.source || "CASH").toUpperCase();
    const startDate = req.query.startDate ? parseDateOnly(req.query.startDate) : new Date(Date.UTC(2026, 7, 1));
    const endDate = req.query.endDate ? parseDateOnly(req.query.endDate) : getJakartaToday();
    const endExclusive = new Date(endDate.getTime() + 24 * 60 * 60 * 1000);
    const { utcStart, utcEnd } = dateTimeRangeFromDateOnly(startDate, endExclusive);

    if (source === "CASH") {
      const entries = await prisma.cash_entries.findMany({
        where: {
          created_at: { gte: utcStart, lt: utcEnd },
          entry_type: { in: ["OUT", "IN"] },
        },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 200,
        include: {
          cash_sessions: true,
        },
      });
      const ids = entries.map((entry) => entry.id);
      const [meal, advance] = await Promise.all([
        (prisma as any).employee_meal_payouts.groupBy({
          by: ["cash_entry_id"],
          where: { cash_entry_id: { in: ids } },
          _sum: { amount: true },
        }),
        (prisma as any).employee_advance_ledger.groupBy({
          by: ["cash_entry_id"],
          where: { cash_entry_id: { in: ids } },
          _sum: { amount: true },
        }),
      ]);
      const allocations = new Map<number, number>();
      [...meal, ...advance].forEach((row) => {
        if (row.cash_entry_id) {
          allocations.set(
            row.cash_entry_id,
            (allocations.get(row.cash_entry_id) || 0) + toNumber(row._sum.amount),
          );
        }
      });

      return res.json(
        entries.map((entry) => ({
          id: entry.id,
          source: "CASH",
          date: entry.created_at,
          direction: entry.entry_type,
          category: entry.category,
          amount: toNumber(entry.amount),
          allocated_amount: roundMoney(allocations.get(entry.id) || 0),
          available_amount: roundMoney(toNumber(entry.amount) - (allocations.get(entry.id) || 0)),
          description: entry.description,
          account_name: "Kas Laci",
          session_date: entry.cash_sessions.session_date,
        })),
      );
    }

    const entries = await prisma.financial_entries.findMany({
      where: {
        created_at: { gte: utcStart, lt: utcEnd },
      },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      take: 200,
      include: { account: true },
    });
    const ids = entries.map((entry) => entry.id);
    const [meal, advance] = await Promise.all([
      (prisma as any).employee_meal_payouts.groupBy({
        by: ["financial_entry_id"],
        where: { financial_entry_id: { in: ids } },
        _sum: { amount: true },
      }),
      (prisma as any).employee_advance_ledger.groupBy({
        by: ["financial_entry_id"],
        where: { financial_entry_id: { in: ids } },
        _sum: { amount: true },
      }),
    ]);
    const allocations = new Map<number, number>();
    [...meal, ...advance].forEach((row) => {
      if (row.financial_entry_id) {
        allocations.set(
          row.financial_entry_id,
          (allocations.get(row.financial_entry_id) || 0) + toNumber(row._sum.amount),
        );
      }
    });

    return res.json(
      entries.map((entry) => ({
        id: entry.id,
        source: "FINANCE",
        date: entry.created_at,
        direction: entry.direction,
        category: entry.category,
        amount: toNumber(entry.amount),
        allocated_amount: roundMoney(allocations.get(entry.id) || 0),
        available_amount: roundMoney(toNumber(entry.amount) - (allocations.get(entry.id) || 0)),
        description: entry.description,
        account_name: entry.account.name,
      })),
    );
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal memuat transaksi lama",
    });
  }
};

export const generatePayroll = async (req: AuthRequest, res: Response) => {
  try {
    const month = getMonthRange(req.body.month || req.query.month);
    const turnover = await calculateTurnover(month.start, month.endExclusive);

    const result = await prisma.$transaction(async (tx) => {
      let period = await (tx as any).payroll_periods.findUnique({
        where: { period_start: month.start },
      });

      if (period && ["FINALIZED", "PAID"].includes(period.status)) {
        throw new Error("Payroll bulan ini sudah dikunci");
      }

      period = period
        ? await (tx as any).payroll_periods.update({
            where: { id: period.id },
            data: {
              period_end: month.end,
              turnover_snapshot: turnover,
            },
          })
        : await (tx as any).payroll_periods.create({
            data: {
              period_start: month.start,
              period_end: month.end,
              turnover_snapshot: turnover,
              created_by: req.user?.id || null,
            },
          });

      const employees = await (tx as any).employees.findMany({
        where: {
          is_active: true,
          start_date: { lte: month.end },
        },
        orderBy: { name: "asc" },
      });

      for (const employee of employees) {
        const existing = await (tx as any).employee_payrolls.findUnique({
          where: {
            payroll_period_id_employee_id: {
              payroll_period_id: period.id,
              employee_id: employee.id,
            },
          },
        });

        const [attendances, payouts, advanceBalance] = await Promise.all([
          (tx as any).employee_attendances.findMany({
            where: {
              employee_id: employee.id,
              work_date: { gte: month.start, lt: month.endExclusive },
            },
          }),
          (tx as any).employee_meal_payouts.findMany({
            where: {
              employee_id: employee.id,
              payout_date: { gte: month.start, lt: month.endExclusive },
              employee_payroll_id: null,
            },
          }),
          getAdvanceBalance(tx, employee.id, month.end),
        ]);

        const mealEarned = roundMoney(
          attendances.reduce((sum, row) => sum + toNumber(row.meal_amount), 0),
        );
        const mealPaid = roundMoney(
          payouts.reduce((sum, row) => sum + toNumber(row.amount), 0),
        );
        const mealDue = Math.max(roundMoney(mealEarned - mealPaid), 0);
        const presentDays = attendances.reduce(
          (sum, row) =>
            sum +
            (row.attendance_status === "PRESENT"
              ? 1
              : row.attendance_status === "HALF_DAY"
                ? 0.5
                : 0),
          0,
        );
        // Payroll V1.2:
        // omzet toko hanya menjadi referensi Owner. Dasar omzet komisi
        // diisi manual per karyawan dan dipertahankan saat payroll di-refresh.
        const commissionTurnoverBase = Math.max(
          roundMoney(existing?.commission_turnover_base),
          0,
        );
        const commissionBase = roundMoney(
          commissionTurnoverBase * toNumber(employee.commission_rate),
        );
        const commissionAdjustment = toNumber(existing?.commission_adjustment);
        const configuredAdvanceDeduction =
          String(employee.advance_deduction_mode || "MANUAL").toUpperCase() ===
            "FIXED_MONTHLY"
            ? Math.max(toNumber(employee.advance_monthly_deduction), 0)
            : 0;
        const requestedAdvanceDeduction = existing
          ? Math.max(toNumber(existing.advance_deduction), 0)
          : configuredAdvanceDeduction;
        const advanceDeduction = Math.min(
          requestedAdvanceDeduction,
          Math.max(advanceBalance, 0),
        );
        const otherBonus = Math.max(toNumber(existing?.other_bonus), 0);
        const otherDeduction = Math.max(toNumber(existing?.other_deduction), 0);
        const amounts = calculatePayrollAmounts({
          baseSalary: toNumber(employee.base_salary),
          mealDue,
          commissionBase,
          commissionAdjustment,
          advanceDeduction,
          otherBonus,
          otherDeduction,
        });

        const data = {
          base_salary_snapshot: employee.base_salary,
          present_days: presentDays,
          meal_earned: mealEarned,
          meal_paid_before_payroll: mealPaid,
          meal_due: mealDue,
          commission_rate_snapshot: employee.commission_rate,
          commission_turnover_base: commissionTurnoverBase,
          commission_base: commissionBase,
          commission_adjustment: commissionAdjustment,
          commission_final: amounts.commissionFinal,
          advance_balance_before: advanceBalance,
          advance_deduction: advanceDeduction,
          other_bonus: otherBonus,
          other_deduction: otherDeduction,
          payroll_expense_amount: amounts.payrollExpense,
          net_pay: amounts.netPay,
          status: "DRAFT",
          created_by: req.user?.id || null,
        };

        if (existing) {
          await (tx as any).employee_payrolls.update({ where: { id: existing.id }, data });
        } else {
          await (tx as any).employee_payrolls.create({
            data: {
              payroll_period_id: period.id,
              employee_id: employee.id,
              ...data,
            },
          });
        }
      }

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: "GENERATE_PAYROLL",
          description: `Generate payroll ${month.key} · omzet aktual referensi ${turnover} · dasar komisi manual per karyawan`,
          reference_type: "PAYROLL_PERIOD",
          reference_id: period.id,
        },
      });

      return (tx as any).payroll_periods.findUnique({
        where: { id: period.id },
        include: {
          payrolls: {
            include: {
              employee: true,
              payment_splits: { orderBy: { id: "asc" } },
            },
            orderBy: { employee: { name: "asc" } },
          },
        },
      });
    });

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal membuat payroll",
    });
  }
};

export const updatePayrollRow = async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const row = await (prisma as any).employee_payrolls.findUnique({
      where: { id },
      include: { period: true, employee: true },
    });
    if (!row) return res.status(404).json({ message: "Payroll tidak ditemukan" });
    if (row.status !== "DRAFT" || row.period.status !== "DRAFT") {
      throw new Error("Payroll sudah dikunci");
    }

    const commissionTurnoverBase = Math.max(
      roundMoney(
        req.body.commission_turnover_base ?? row.commission_turnover_base,
      ),
      0,
    );
    const commissionBase = roundMoney(
      commissionTurnoverBase * toNumber(row.commission_rate_snapshot),
    );
    const commissionAdjustment = roundMoney(
      req.body.commission_adjustment ?? row.commission_adjustment,
    );
    const advanceDeduction = Math.max(
      roundMoney(req.body.advance_deduction ?? row.advance_deduction),
      0,
    );
    const otherBonus = Math.max(roundMoney(req.body.other_bonus ?? row.other_bonus), 0);
    const otherDeduction = Math.max(
      roundMoney(req.body.other_deduction ?? row.other_deduction),
      0,
    );

    if (advanceDeduction > toNumber(row.advance_balance_before) + 0.005) {
      throw new Error("Potongan kasbon melebihi saldo kasbon");
    }
    if (commissionAdjustment < 0 && !String(req.body.adjustment_reason || row.notes || "").trim()) {
      throw new Error("Alasan pengurangan komisi wajib diisi");
    }

    const amounts = calculatePayrollAmounts({
      baseSalary: toNumber(row.base_salary_snapshot),
      mealDue: toNumber(row.meal_due),
      commissionBase,
      commissionAdjustment,
      advanceDeduction,
      otherBonus,
      otherDeduction,
    });

    const updated = await (prisma as any).employee_payrolls.update({
      where: { id },
      data: {
        commission_turnover_base: commissionTurnoverBase,
        commission_base: commissionBase,
        commission_adjustment: commissionAdjustment,
        commission_final: amounts.commissionFinal,
        advance_deduction: advanceDeduction,
        other_bonus: otherBonus,
        other_deduction: otherDeduction,
        payroll_expense_amount: amounts.payrollExpense,
        net_pay: amounts.netPay,
        notes: String(req.body.adjustment_reason || req.body.notes || row.notes || "").trim() || null,
      },
      include: { employee: true },
    });

    await prisma.activity_logs.create({
      data: {
        user_id: req.user?.id || null,
        action: "UPDATE_PAYROLL_ADJUSTMENT",
        description: `${row.employee.name} · dasar omzet komisi ${commissionTurnoverBase} · komisi ${commissionBase} · penyesuaian ${commissionAdjustment} · potongan kasbon ${advanceDeduction}`,
        reference_type: "EMPLOYEE_PAYROLL",
        reference_id: row.id,
      },
    });

    return res.json(updated);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal memperbarui payroll",
    });
  }
};

export const finalizePayrollPeriod = async (req: AuthRequest, res: Response) => {
  try {
    const periodId = Number(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      const period = await (tx as any).payroll_periods.findUnique({
        where: { id: periodId },
        include: { payrolls: true },
      });
      if (!period) throw new Error("Periode payroll tidak ditemukan");
      if (period.status !== "DRAFT") throw new Error("Periode payroll sudah dikunci");
      if (!period.payrolls.length) throw new Error("Belum ada payroll karyawan");

      for (const row of period.payrolls) {
        const liveAdvance = await getAdvanceBalance(tx, row.employee_id, period.period_end);
        if (toNumber(row.advance_deduction) > liveAdvance + 0.005) {
          throw new Error("Potongan kasbon melebihi saldo saat finalisasi");
        }
      }

      await (tx as any).employee_payrolls.updateMany({
        where: { payroll_period_id: period.id },
        data: {
          status: "FINALIZED",
          finalized_by: req.user?.id || null,
          finalized_at: new Date(),
        },
      });
      const updated = await (tx as any).payroll_periods.update({
        where: { id: period.id },
        data: {
          status: "FINALIZED",
          finalized_by: req.user?.id || null,
          finalized_at: new Date(),
          notes: String(req.body.notes || "").trim() || period.notes,
        },
      });

      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: "FINALIZE_PAYROLL_PERIOD",
          description: `Finalisasi payroll ${period.period_start.toISOString().slice(0, 7)}`,
          reference_type: "PAYROLL_PERIOD",
          reference_id: period.id,
        },
      });
      return updated;
    });

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal finalisasi payroll",
    });
  }
};

export const payPayrollRow = async (req: AuthRequest, res: Response) => {
  try {
    const payrollId = Number(req.params.id);
    const paymentDate = parseDateOnly(req.body.payment_date || getJakartaToday().toISOString());

    const result = await prisma.$transaction(async (tx) => {
      const payroll = await (tx as any).employee_payrolls.findUnique({
        where: { id: payrollId },
        include: { employee: true, period: true },
      });
      if (!payroll) throw new Error("Payroll tidak ditemukan");
      if (payroll.status === "PAID") throw new Error("Payroll sudah dibayar");
      if (payroll.status !== "FINALIZED") throw new Error("Payroll belum difinalisasi");

      const netPay = roundMoney(toNumber(payroll.net_pay));
      const rawSplits = Array.isArray(req.body?.splits) ? req.body.splits : [];

      // Backward-compatible: request lama dengan source_type tetap dianggap 1 split penuh.
      const requestedSplits = rawSplits.length > 0
        ? rawSplits
        : netPay > 0
          ? [{ source_type: req.body.source_type, amount: netPay }]
          : [];

      const grouped = new Map<string, number>();
      for (const raw of requestedSplits) {
        const source = normalizeSource(raw?.source_type);
        const amount = roundMoney(raw?.amount);

        if (!["CASH_DRAWER", "CASH_STORAGE", "BUSINESS_BANK"].includes(source)) {
          throw new Error("Sumber pembayaran payroll tidak valid");
        }
        if (amount <= 0) continue;
        grouped.set(source, roundMoney((grouped.get(source) || 0) + amount));
      }

      const splits = Array.from(grouped.entries()).map(([source_type, amount]) => ({
        source_type,
        amount,
      }));
      const splitTotal = roundMoney(splits.reduce((sum, row) => sum + row.amount, 0));

      if (netPay > 0 && splits.length === 0) {
        throw new Error("Sumber pembayaran payroll wajib diisi");
      }
      if (Math.abs(splitTotal - netPay) > 0.01) {
        throw new Error(
          `Total split pembayaran ${splitTotal} harus sama dengan gaji bersih ${netPay}`,
        );
      }

      const cashSessionIdFromRequest = Number(req.body.cash_session_id || 0) || null;
      const createdSplits: Array<{
        source_type: string;
        amount: number;
        cash_session_id: number | null;
        cash_entry_id: number | null;
        financial_account_id: number | null;
        financial_entry_id: number | null;
      }> = [];

      for (const split of splits) {
        let cashSessionId: number | null = null;
        let cashEntryId: number | null = null;
        let financialAccountId: number | null = null;
        let financialEntryId: number | null = null;

        if (split.source_type === "CASH_DRAWER") {
          if (!cashSessionIdFromRequest) {
            throw new Error("Kas Laci harus dibuka untuk bagian pembayaran tunai");
          }
          cashSessionId = cashSessionIdFromRequest;
          const entry = await createCashEntryForEmployee(tx, {
            cashSessionId,
            entryType: "OUT",
            category: "EMPLOYEE_PAYROLL_PAYMENT",
            amount: split.amount,
            affectProfit: false,
            description: `Pembayaran gaji ${payroll.employee.name} · ${payroll.period.period_start.toISOString().slice(0, 7)} · split Kas Laci`,
            referenceType: "EMPLOYEE_PAYROLL",
            referenceId: payroll.id,
            createdBy: req.user?.id || null,
          });
          cashEntryId = entry.id;
        } else {
          const entry = await recordFinancialEntry(tx, {
            accountCode: split.source_type as "CASH_STORAGE" | "BUSINESS_BANK",
            direction: "OUT",
            category: "EMPLOYEE_PAYROLL_PAYMENT",
            amount: split.amount,
            referenceType: "EMPLOYEE_PAYROLL",
            referenceId: payroll.id,
            description: `Pembayaran gaji ${payroll.employee.name} · ${payroll.period.period_start.toISOString().slice(0, 7)} · split ${split.source_type}`,
            createdBy: req.user?.id || null,
            allowNegativeBalance: false,
          });
          financialEntryId = entry.id;
          financialAccountId = entry.account_id;
        }

        const splitRow = await (tx as any).employee_payroll_payment_splits.create({
          data: {
            employee_payroll_id: payroll.id,
            source_type: split.source_type,
            amount: split.amount,
            payment_date: paymentDate,
            cash_session_id: cashSessionId,
            cash_entry_id: cashEntryId,
            financial_account_id: financialAccountId,
            financial_entry_id: financialEntryId,
            created_by: req.user?.id || null,
          },
        });

        createdSplits.push({
          source_type: splitRow.source_type,
          amount: toNumber(splitRow.amount),
          cash_session_id: cashSessionId,
          cash_entry_id: cashEntryId,
          financial_account_id: financialAccountId,
          financial_entry_id: financialEntryId,
        });
      }

      const singleSplit = createdSplits.length === 1 ? createdSplits[0] : null;

      if (toNumber(payroll.meal_due) > 0) {
        await (tx as any).employee_meal_payouts.create({
          data: {
            employee_id: payroll.employee_id,
            payout_date: paymentDate,
            amount: payroll.meal_due,
            source_type: "PAYROLL",
            // Untuk split, audit sumber lengkap ada di employee_payroll_payment_splits.
            // Field legacy ini hanya diisi bila payroll dibayar dari satu sumber.
            cash_session_id: singleSplit?.cash_session_id || null,
            cash_entry_id: singleSplit?.cash_entry_id || null,
            financial_account_id: singleSplit?.financial_account_id || null,
            financial_entry_id: singleSplit?.financial_entry_id || null,
            employee_payroll_id: payroll.id,
            notes: "Pelunasan saldo uang makan bersama payroll; biaya sudah diakui saat absensi",
            created_by: req.user?.id || null,
          },
        });
      }

      if (toNumber(payroll.advance_deduction) > 0) {
        await (tx as any).employee_advance_ledger.create({
          data: {
            employee_id: payroll.employee_id,
            transaction_date: paymentDate,
            transaction_type: "PAYROLL_DEDUCTION",
            direction: "CREDIT",
            amount: payroll.advance_deduction,
            source_type: "PAYROLL",
            employee_payroll_id: payroll.id,
            notes: "Cicilan kasbon dari payroll; bukan pengurang profit",
            created_by: req.user?.id || null,
          },
        });
      }

      const updated = await (tx as any).employee_payrolls.update({
        where: { id: payroll.id },
        data: {
          status: "PAID",
          payment_source: createdSplits.length > 1 ? "SPLIT" : singleSplit?.source_type || null,
          cash_session_id: singleSplit?.cash_session_id || null,
          cash_entry_id: singleSplit?.cash_entry_id || null,
          financial_account_id: singleSplit?.financial_account_id || null,
          financial_entry_id: singleSplit?.financial_entry_id || null,
          paid_by: req.user?.id || null,
          paid_at: new Date(),
        },
        include: {
          employee: true,
          payment_splits: { orderBy: { id: "asc" } },
        },
      });

      const remaining = await (tx as any).employee_payrolls.count({
        where: {
          payroll_period_id: payroll.payroll_period_id,
          status: { not: "PAID" },
        },
      });
      await (tx as any).payroll_periods.update({
        where: { id: payroll.payroll_period_id },
        data: { status: remaining === 0 ? "PAID" : "PARTIALLY_PAID" },
      });

      const splitDescription = createdSplits
        .map((row) => `${row.source_type} ${row.amount}`)
        .join(" + ");
      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: "PAY_EMPLOYEE_PAYROLL",
          description: `${payroll.employee.name} · dibayar ${netPay} · ${splitDescription || "Rp0"}`,
          reference_type: "EMPLOYEE_PAYROLL",
          reference_id: payroll.id,
        },
      });

      return updated;
    });

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal membayar payroll",
    });
  }
};

export const getPayrollPeriod = async (req: Request, res: Response) => {
  try {
    const month = getMonthRange(req.query.month);
    const period = await (prisma as any).payroll_periods.findUnique({
      where: { period_start: month.start },
      include: {
        payrolls: {
          include: {
            employee: true,
            payment_splits: { orderBy: { id: "asc" } },
          },
          orderBy: {
            employee: { name: "asc" },
          },
        },
      },
    });
    return res.json(period);
  } catch (error) {
    console.error(error);
    return res.status(400).json({
      message: error instanceof Error ? error.message : "Gagal memuat payroll",
    });
  }
};
