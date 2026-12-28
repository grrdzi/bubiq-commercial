import { Request, Response } from "express";
import prisma from "../config/prisma";

/** Tahap 8A: append-only Owner audit, no mutation of sale, FIFO, cash or debt. */
const ACTIONS = {
  OPEN: "SALE_CORRECTION_OPEN",
  RESOLVE: "SALE_CORRECTION_RESOLVE",
  REOPEN: "SALE_CORRECTION_REOPEN",
} as const;
const VALID_CATEGORIES = new Set(["PRICE", "ITEM", "PAYMENT", "CUSTOMER", "OTHER"]);
type ActionName = keyof typeof ACTIONS;

function parseAuditDescription(value: string | null) {
  if (!value?.startsWith("BUBIQ_CORRECTION_V1|")) return null;
  try {
    const entry = JSON.parse(value.slice("BUBIQ_CORRECTION_V1|".length));
    if (typeof entry?.note !== "string" || typeof entry?.category !== "string") return null;
    return { category: entry.category as string, note: entry.note as string };
  } catch { return null; }
}

async function loadLogs(saleId: number) {
  const logs = await prisma.activity_logs.findMany({
    where: { reference_type: "SALE", reference_id: saleId, action: { in: Object.values(ACTIONS) } },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    take: 50,
    include: { users: { select: { id: true, name: true } } },
  });
  return logs.map((entry) => ({
    id: entry.id,
    action: entry.action,
    date: entry.created_at,
    actor: entry.users?.name ?? "Owner",
    ...parseAuditDescription(entry.description),
  }));
}

function parseSaleId(req: Request) {
  const saleId = Number(req.params.id);
  return Number.isSafeInteger(saleId) && saleId > 0 ? saleId : null;
}

export async function getSaleCorrectionAudit(req: Request, res: Response) {
  try {
    const saleId = parseSaleId(req);
    if (!saleId) return res.status(400).json({ message: "ID transaksi tidak valid" });
    const sale = await prisma.sales.findUnique({
      where: { id: saleId },
      select: { id: true, invoice_number: true, payment_status: true, cancelled_at: true },
    });
    if (!sale) return res.status(404).json({ message: "Transaksi tidak ditemukan" });
    const logs = await loadLogs(saleId);
    const latest = logs[0]?.action ?? null;
    return res.json({ sale, status: latest === ACTIONS.RESOLVE ? "RESOLVED" : latest ? "OPEN" : "NONE", logs });
  } catch (error) {
    console.error("Correction audit read failed", error);
    return res.status(500).json({ message: "Gagal mengambil audit koreksi" });
  }
}

export async function postSaleCorrectionAudit(req: Request, res: Response) {
  try {
    const saleId = parseSaleId(req);
    if (!saleId) return res.status(400).json({ message: "ID transaksi tidak valid" });
    const action = String(req.body?.action ?? "").trim().toUpperCase() as ActionName;
    const category = String(req.body?.category ?? "OTHER").trim().toUpperCase();
    const note = String(req.body?.note ?? "").trim();
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action) || !VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ message: "Jenis koreksi tidak valid" });
    }
    if (note.length < 10 || note.length > 500) {
      return res.status(400).json({ message: "Alasan harus 10–500 karakter" });
    }
    const sale = await prisma.sales.findUnique({ where: { id: saleId }, select: { id: true } });
    if (!sale) return res.status(404).json({ message: "Transaksi tidak ditemukan" });

    const latest = await prisma.activity_logs.findFirst({
      where: { reference_type: "SALE", reference_id: saleId, action: { in: Object.values(ACTIONS) } },
      orderBy: [{ created_at: "desc" }, { id: "desc" }], select: { action: true },
    });
    const isResolved = latest?.action === ACTIONS.RESOLVE;
    if ((action === "OPEN" && latest) || (action === "RESOLVE" && (!latest || isResolved)) ||
        (action === "REOPEN" && !isResolved)) {
      return res.status(409).json({ message: "Status audit sudah berubah. Muat ulang dahulu." });
    }
    // An audit note is not a cash/stock correction. Existing void, return, exchange and debt flows remain authoritative.
    await prisma.activity_logs.create({ data: {
      user_id: Number((req as any).user?.id) || null,
      action: ACTIONS[action], reference_type: "SALE", reference_id: saleId,
      description: "BUBIQ_CORRECTION_V1|" + JSON.stringify({ category, note }),
    } });
    return res.status(201).json({ message: "Catatan audit Owner tersimpan. Transaksi tidak diubah." });
  } catch (error) {
    console.error("Correction audit write failed", error);
    return res.status(500).json({ message: "Gagal menyimpan audit koreksi" });
  }
}
