import { Prisma } from '@prisma/client';

export type FinancialAccountCode =
  | 'CASH_STORAGE'
  | 'BUSINESS_BANK'
  | 'THR_CASH_RESERVE';

export type CashSourceCode =
  | 'CASH_DRAWER'
  | 'CASH_STORAGE';

export type FinancialEntryDirection = 'IN' | 'OUT';

type RecordFinancialEntryArgs = {
  accountCode: FinancialAccountCode;
  direction: FinancialEntryDirection;
  category: string;
  amount: number;
  referenceType?: string | null;
  referenceId?: number | null;
  description?: string | null;
  createdBy?: number | null;
  transferGroup?: string | null;
  /**
   * Default true untuk mempertahankan kompatibilitas alur lama.
   * Finance Page mengirim false agar transfer/pengeluaran manual
   * tidak dapat membuat saldo akun menjadi minus.
   */
  allowNegativeBalance?: boolean;
};

function normalizeAmount(value: unknown) {
  const amount = Number(value || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal mutasi akun harus lebih besar dari 0');
  }

  return amount;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function recordFinancialEntry(
  tx: Prisma.TransactionClient,
  args: RecordFinancialEntryArgs,
) {
  const amount = normalizeAmount(args.amount);

  /*
   * Kunci row akun sampai transaksi selesai.
   * Tanpa FOR UPDATE, dua transaksi yang masuk bersamaan dapat membaca
   * balance_before yang sama dan memutus rantai ledger.
   */
  const lockedAccounts = await tx.$queryRaw<
    Array<{
      id: number;
      code: string;
      balance: Prisma.Decimal;
      is_active: boolean;
    }>
  >(Prisma.sql`
    SELECT id, code, balance, is_active
    FROM financial_accounts
    WHERE code = ${args.accountCode}
    FOR UPDATE
  `);

  const account = lockedAccounts[0];

  if (!account || account.is_active === false) {
    throw new Error(`Akun ${args.accountCode} tidak ditemukan atau tidak aktif`);
  }

  const balanceBefore = roundMoney(Number(account.balance || 0));
  const balanceAfter = roundMoney(
    args.direction === 'IN'
      ? balanceBefore + amount
      : balanceBefore - amount,
  );

  if (args.allowNegativeBalance === false && balanceAfter < 0) {
    const accountLabel =
      args.accountCode === 'CASH_STORAGE'
        ? 'Kas Simpanan'
        : args.accountCode === 'THR_CASH_RESERVE'
          ? 'Kas THR'
          : 'Rekening Usaha';

    throw new Error(
      `Saldo ${accountLabel} tidak cukup. Saldo tersedia ${balanceBefore}, kebutuhan ${amount}.`,
    );
  }

  await tx.financial_accounts.update({
    where: {
      id: account.id,
    },
    data: {
      balance: balanceAfter,
    },
  });

  return tx.financial_entries.create({
    data: {
      account_id: account.id,
      direction: args.direction,
      category: args.category,
      amount,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      transfer_group: args.transferGroup || null,
      reference_type: args.referenceType || null,
      reference_id: args.referenceId || null,
      description: args.description || null,
      created_by: args.createdBy || null,
    },
  });
}

export function isBusinessBankMethod(method?: string | null) {
  return ['TRANSFER', 'QRIS', 'DEBIT', 'BANK'].includes(
    String(method || '').toUpperCase(),
  );
}

export function isCashMethod(method?: string | null) {
  return String(method || '').toUpperCase() === 'CASH';
}

export function normalizeCashSource(
  source?: unknown,
  fallback: CashSourceCode = 'CASH_STORAGE',
): CashSourceCode {
  const value = String(source || '').toUpperCase();

  if (value === 'CASH_DRAWER' || value === 'KAS_LACI') {
    return 'CASH_DRAWER';
  }

  if (
    value === 'CASH_STORAGE' ||
    value === 'KAS_SIMPANAN' ||
    value === 'CASH_SAVINGS'
  ) {
    return 'CASH_STORAGE';
  }

  return fallback;
}

export function getCashSourceLabel(source?: unknown) {
  const normalized = normalizeCashSource(source);

  if (normalized === 'CASH_DRAWER') {
    return 'Kas Laci';
  }

  return 'Kas Simpanan';
}
