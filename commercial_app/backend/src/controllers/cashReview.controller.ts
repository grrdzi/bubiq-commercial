import { Request, Response } from 'express';
import prisma from '../config/prisma';
import type { Prisma } from '@prisma/client';

type ReviewState = 'PENDING' | 'RECORDED_NEEDS_AUDIT' | 'RESOLVED' | 'BALANCED' | 'OPEN';

const DECISION_CATEGORIES = ['CASH_DIFFERENCE_LOSS', 'CASH_DIFFERENCE_GAIN'];
const DECISION_LOG_ACTIONS = ['IGNORE_CASH_DIFFERENCE', 'APPROVE_CASH_DIFFERENCE_LOSS', 'APPROVE_CASH_DIFFERENCE_GAIN'];

class ReviewError extends Error {
  constructor(public code: number, message: string) { super(message); }
}

function getReviewState(session: {
  status: string;
  difference: unknown;
  difference_status: string | null;
}, hasDecisionEvidence: boolean): ReviewState {
  if (session.status !== 'CLOSED') return 'OPEN';
  const diff = Number(session.difference || 0);
  if (diff === 0) return 'BALANCED';
  if (session.difference_status !== 'PENDING' && session.difference_status !== null) return 'RESOLVED';
  return hasDecisionEvidence ? 'RECORDED_NEEDS_AUDIT' : 'PENDING';
}

async function getDecisionEvidence(id: number, tx: typeof prisma | Prisma.TransactionClient = prisma) {
  // These records must be checked even if their amounts do not match the current
  // session difference: historical recalculate bugs may have reset PENDING.
  const [entries, logs] = await Promise.all([
    tx.cash_entries.findMany({
      where: { cash_session_id: id, category: { in: DECISION_CATEGORIES } },
      orderBy: { id: 'desc' }, take: 30,
      select: { id: true, category: true, amount: true, description: true, created_at: true },
    }),
    tx.activity_logs.findMany({
      where: { reference_type: 'CASH_SESSION', reference_id: id, action: { in: DECISION_LOG_ACTIONS } },
      orderBy: { id: 'desc' }, take: 30,
      select: { id: true, action: true, description: true, created_at: true, user_id: true },
    }),
  ]);
  return { entries, logs, hasEvidence: entries.length > 0 || logs.length > 0 };
}

export const listCashDifferenceReviews = async (_req: Request, res: Response) => {
  try {
    const sessions = await prisma.cash_sessions.findMany({
      where: {
        status: 'CLOSED',
        difference: { not: 0 },
        OR: [{ difference_status: 'PENDING' }, { difference_status: null }],
      },
      orderBy: [{ closed_at: 'desc' }, { id: 'desc' }],
      take: 100,
      select: {
        id: true, session_date: true, closed_at: true, status: true,
        difference: true, difference_status: true, difference_note: true,
        opening_cash: true, expected_cash: true, closing_cash: true,
      },
    });
    const ids = sessions.map(s => s.id);
    const [entryRows, logRows] = ids.length ? await Promise.all([
      prisma.cash_entries.findMany({
        where: { cash_session_id: { in: ids }, category: { in: DECISION_CATEGORIES } },
        select: { cash_session_id: true },
      }),
      prisma.activity_logs.findMany({
        where: { reference_type: 'CASH_SESSION', reference_id: { in: ids }, action: { in: DECISION_LOG_ACTIONS } },
        select: { reference_id: true },
      }),
    ]) : [[], []];
    const evidenceCount = new Map<number, number>();
    for (const entry of entryRows) evidenceCount.set(entry.cash_session_id, (evidenceCount.get(entry.cash_session_id) || 0) + 1);
    for (const log of logRows) if (log.reference_id !== null) evidenceCount.set(log.reference_id, (evidenceCount.get(log.reference_id) || 0) + 1);
    const rows = sessions.map(session => {
      const count = evidenceCount.get(session.id) || 0;
      return {
        ...session,
        review_state: getReviewState(session, count > 0),
        evidence_count: count,
      };
    });
    res.json({ items: rows, pending_count: rows.filter(r => r.review_state === 'PENDING').length, capped: rows.length === 100 });
  } catch (error) {
    console.error('Cash review list failed', error);
    res.status(500).json({ message: 'Gagal memuat pemeriksaan kas.' });
  }
};

export const getCashDifferenceReview = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: 'ID sesi kas tidak valid.' });
    const session = await prisma.cash_sessions.findUnique({
      where: { id },
      select: {
        id: true, session_date: true, closed_at: true, status: true,
        difference: true, difference_status: true, difference_note: true,
        opening_cash: true, expected_cash: true, closing_cash: true,
        cash_difference_snapshot: true,
      },
    });
    if (!session) return res.status(404).json({ message: 'Sesi kas tidak ditemukan.' });
    const evidence = await getDecisionEvidence(id);
    return res.json({
      session,
      ...evidence,
      review_state: getReviewState(session, evidence.hasEvidence),
    });
  } catch (error) {
    console.error('Cash review detail failed', error);
    return res.status(500).json({ message: 'Gagal memuat detail pemeriksaan kas.' });
  }
};

export const decideCashDifferenceReview = async (req: Request & { user?: { id: number } }, res: Response) => {
  const id = Number(req.params.id);
  const decision = String(req.body?.decision || '').toUpperCase();
  const note = String(req.body?.note || '').trim();
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: 'ID sesi kas tidak valid.' });
  if (!['LOSS', 'GAIN', 'IGNORE'].includes(decision)) return res.status(400).json({ message: 'Keputusan tidak valid.' });
  if (note.length < 5 || note.length > 500) return res.status(400).json({ message: 'Tuliskan alasan keputusan (5–500 karakter).' });
  try {
    const result = await prisma.$transaction(async tx => {
      // Lock cash session row to serialize concurrent reviews. Never create a
      // second financial entry if any previous decision evidence exists.
      const locked = await tx.$queryRaw<Array<{
        id: number; status: string; difference: unknown; difference_status: string | null; expected_cash: unknown; closing_cash: unknown;
      }>>`SELECT "id", "status", "difference", "difference_status", "expected_cash", "closing_cash" FROM "cash_sessions" WHERE "id" = ${id} FOR UPDATE`;
      const session = locked[0];
      if (!session) throw new ReviewError(404, 'Sesi kas tidak ditemukan.');
      if (session.status !== 'CLOSED') throw new ReviewError(409, 'Sesi kas belum ditutup.');
      const difference = Number(session.difference || 0);
      if (!Number.isFinite(difference) || difference === 0) throw new ReviewError(409, 'Tidak ada selisih yang perlu diputuskan.');
      const expected = Number(session.expected_cash);
      const closing = Number(session.closing_cash);
      if (session.expected_cash === null || session.closing_cash === null ||
          !Number.isFinite(expected) || !Number.isFinite(closing) ||
          Math.abs((closing - expected) - difference) >= 0.01) {
        throw new ReviewError(409, 'Nominal sesi kas tidak konsisten dengan selisih tersimpan. Perlu audit terlebih dahulu; tidak dibukukan otomatis.');
      }
      if (session.difference_status !== 'PENDING' && session.difference_status !== null) {
        throw new ReviewError(409, 'Selisih sudah memiliki keputusan. Muat ulang halaman.');
      }
      const evidence = await getDecisionEvidence(id, tx);
      if (evidence.hasEvidence) {
        throw new ReviewError(409, 'Sudah ditemukan bukti penyelesaian sebelumnya. Jangan membukukan ulang; perlu rekonsiliasi audit.');
      }
      if (difference < 0 && decision === 'GAIN') throw new ReviewError(400, 'Selisih minus tidak boleh dicatat sebagai keuntungan.');
      if (difference > 0 && decision !== 'GAIN') throw new ReviewError(400, 'Selisih lebih hanya dapat dicatat sebagai keuntungan.');

      const nextStatus = decision === 'LOSS' ? 'APPROVED_LOSS' : decision === 'GAIN' ? 'APPROVED_GAIN' : 'IGNORED';
      if (decision !== 'IGNORE') {
        await tx.cash_entries.create({
          data: {
            cash_session_id: id, entry_type: decision === 'LOSS' ? 'OUT' : 'IN',
            category: decision === 'LOSS' ? 'CASH_DIFFERENCE_LOSS' : 'CASH_DIFFERENCE_GAIN',
            amount: Math.abs(difference), payment_method: 'CASH',
            affect_profit: true, affect_cash: false, description: note,
            created_by: req.user?.id || null,
          },
        });
      }
      await tx.cash_sessions.update({ where: { id }, data: { difference_status: nextStatus, difference_note: note } });
      await tx.activity_logs.create({
        data: {
          user_id: req.user?.id || null,
          action: decision === 'LOSS' ? 'APPROVE_CASH_DIFFERENCE_LOSS' : decision === 'GAIN' ? 'APPROVE_CASH_DIFFERENCE_GAIN' : 'IGNORE_CASH_DIFFERENCE',
          description: decision === 'IGNORE' ? `Selisih kas ${difference} diabaikan oleh owner` : `Selisih kas ${Math.abs(difference)} disetujui sebagai ${decision === 'LOSS' ? 'kerugian' : 'keuntungan'} · ${note}`,
          reference_type: 'CASH_SESSION', reference_id: id,
        },
      });
      return { id, status: nextStatus };
    });
    return res.json(result);
  } catch (error) {
    if (error instanceof ReviewError) return res.status(error.code).json({ message: error.message });
    console.error('Cash review decision failed', error);
    return res.status(500).json({ message: 'Gagal menyimpan keputusan. Tidak ada perubahan parsial yang disimpan.' });
  }
};
