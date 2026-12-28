import type { RequestHandler } from 'express';

// M4F: unsupported historical commission endpoints are deliberately fail-closed.
// The original controller is retained in audit/M4F/originals and the frozen BTP
// reference. This router is NOT registered in the Commercial server.
// If an integration accidentally registers it, preserve OWNER middleware and
// return explicit reconciliation-required, not an empty/zero balance or a write.
const historicalCommissionUnavailable: RequestHandler = (_req, res) => {
  res.status(409).json({
    code: 'COMMERCIAL_LEGACY_COMMISSION_RECONCILIATION_REQUIRED',
    message: 'API komisi markup lama tidak tersedia di Bubiq Commercial. Jika terdapat saldo historis, lakukan rekonsiliasi terpisah sebelum penyelesaian.',
  });
};

export const getMarkupCommissions = historicalCommissionUnavailable;
export const getMarkupCommissionSummary = historicalCommissionUnavailable;
export const getMarkupCommissionDetail = historicalCommissionUnavailable;
export const payMarkupCommission = historicalCommissionUnavailable;
export const cancelMarkupCommission = historicalCommissionUnavailable;
