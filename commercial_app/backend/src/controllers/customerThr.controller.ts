import { Request, Response } from "express";
import prisma from "../config/prisma";
import {
  getCustomerThrBalance,
  getCustomerThrLedger,
  getGlobalThrSummary,
  giveCustomerThr,
  toThrErrorMessage,
} from "../services/customerThrPayout.service";

function getAuthUserId(req: Request) {
  const user = (req as any).user || {};
  return Number(user.id || user.user_id || user.userId || 0) || null;
}

export async function getThrSummary(_req: Request, res: Response) {
  try {
    const summary = await prisma.$transaction(async (tx) => {
      return getGlobalThrSummary(tx);
    });

    return res.json(summary);
  } catch (error) {
    console.error("getThrSummary error:", error);
    return res.status(500).json({ message: toThrErrorMessage(error) });
  }
}

export async function getCustomerThrSummaryController(req: Request, res: Response) {
  try {
    const customerId = Number(req.params.customerId || 0);

    if (!customerId) {
      return res.status(400).json({ message: "Customer tidak valid" });
    }

    const summary = await prisma.$transaction(async (tx) => {
      return getCustomerThrBalance(tx, customerId);
    });

    return res.json(summary);
  } catch (error) {
    console.error("getCustomerThrSummaryController error:", error);
    return res.status(400).json({ message: toThrErrorMessage(error) });
  }
}

export async function getCustomerThrLedgerController(req: Request, res: Response) {
  try {
    const customerId = Number(req.params.customerId || 0);

    if (!customerId) {
      return res.status(400).json({ message: "Customer tidak valid" });
    }

    const ledger = await prisma.$transaction(async (tx) => {
      return getCustomerThrLedger(tx, customerId);
    });

    return res.json(ledger);
  } catch (error) {
    console.error("getCustomerThrLedgerController error:", error);
    return res.status(400).json({ message: toThrErrorMessage(error) });
  }
}

export async function giveCustomerThrController(req: Request, res: Response) {
  try {
    const customerId = Number(req.params.customerId || 0);
    const amount = Number(req.body?.amount || 0);
    const notes = req.body?.notes ? String(req.body.notes) : null;
    const fundingSource =
      req.body?.funding_source ||
      req.body?.fund_source ||
      req.body?.source ||
      req.body?.payment_source ||
      "THR_CASH_RESERVE";
    const userId = getAuthUserId(req);

    if (!customerId) {
      return res.status(400).json({ message: "Customer tidak valid" });
    }

    const result = await prisma.$transaction(async (tx) => {
      return giveCustomerThr(tx, {
        customerId,
        amount,
        notes,
        userId,
        fundingSource,
      });
    });

    return res.json({
      message: "THR berhasil diberikan",
      ...result,
    });
  } catch (error) {
    console.error("giveCustomerThrController error:", error);
    return res.status(400).json({ message: toThrErrorMessage(error) });
  }
}
