import { Prisma } from '@prisma/client';

// The clean Commercial schema cannot prove or settle BTP markup obligations.
// Detect known legacy artifacts without interpreting any amounts or statuses.
export class LegacyCommissionReconciliationRequired extends Error {
  readonly code = 'COMMERCIAL_LEGACY_COMMISSION_RECONCILIATION_REQUIRED';
  readonly statusCode = 409;
  constructor() {
    super('Terdapat indikasi data komisi markup historis. Hentikan proses dan lakukan rekonsiliasi terpisah; saldo historis tidak boleh dihapus atau dianggap nol.');
    this.name = 'LegacyCommissionReconciliationRequired';
  }
}

export function isLegacyCommissionMarker(value: unknown): boolean {
  const normalized = String(value ?? '').trim().toUpperCase();
  return normalized === 'MARKUP' || normalized.startsWith('MARKUP_');
}

// Run within the same transaction, before cash/stock/ledger mutations.
// The absent commission-to-sale/session relationship prevents safe mapping.
// Even a paid/cancelled-looking ledger marker requires isolated review.
// Absence of these markers is NOT proof of a safe historical data import.
export async function assertCleanCommercialCommissionBoundary(tx: Prisma.TransactionClient): Promise<void> {
  const [schema] = await tx.$queryRaw<Array<{ legacy_present: boolean }>>(Prisma.sql`
    SELECT (
      to_regclass('public.markup_commissions') IS NOT NULL OR
      to_regclass('public.markup_commission_events') IS NOT NULL
    ) AS legacy_present
  `);
  if (!schema || schema.legacy_present) {
    throw new LegacyCommissionReconciliationRequired();
  }
  const cashMarker = await tx.cash_entries.findFirst({
    where: { OR: [
      { category: { startsWith: 'MARKUP_', mode: 'insensitive' } },
      { reference_type: { startsWith: 'MARKUP_', mode: 'insensitive' } },
    ] },
    select: { id: true },
  });
  if (cashMarker) throw new LegacyCommissionReconciliationRequired();

  const financialMarker = await tx.financial_entries.findFirst({
    where: { OR: [
      { category: { startsWith: 'MARKUP_', mode: 'insensitive' } },
      { reference_type: { startsWith: 'MARKUP_', mode: 'insensitive' } },
    ] },
    select: { id: true },
  });
  if (financialMarker) throw new LegacyCommissionReconciliationRequired();
}
