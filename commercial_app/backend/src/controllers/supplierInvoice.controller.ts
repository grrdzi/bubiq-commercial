import { Request, Response } from "express";
import prisma from "../config/prisma";
import {
  lookupSupplierInvoice,
  normalizeSupplierInvoice,
  previewAutoSupplierInvoice,
  yearForInvoice,
} from "../services/supplierInvoice.service";

export async function getSupplierInvoicePreview(req: Request, res: Response) {
  try {
    const supplierId = Number(req.query.supplier_id);
    if (!Number.isSafeInteger(supplierId) || supplierId <= 0) {
      return res.status(400).json({ message: "Pilih supplier terlebih dahulu" });
    }
    const year = yearForInvoice(req.query.purchase_date);
    const result = await prisma.$transaction((tx) => previewAutoSupplierInvoice(tx, supplierId, year));
    return res.json({ ...result, year, advisory: "Nomor final diberikan ketika pembelian berhasil disimpan" });
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : "Preview nota gagal" });
  }
}

export async function checkSupplierInvoice(req: Request, res: Response) {
  try {
    const supplierId = Number(req.query.supplier_id);
    const excludeId = req.query.exclude_purchase_id == null ? undefined : Number(req.query.exclude_purchase_id);
    if (!Number.isSafeInteger(supplierId) || supplierId <= 0 ||
      (excludeId !== undefined && (!Number.isSafeInteger(excludeId) || excludeId <= 0))) {
      return res.status(400).json({ message: "Supplier atau ID pembelian tidak valid" });
    }
    const invoice = normalizeSupplierInvoice(req.query.supplier_invoice);
    const existing = await prisma.$transaction((tx) => lookupSupplierInvoice(tx, supplierId, invoice, excludeId));
    return res.json({ exists: !!existing, existing_purchase: existing });
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : "Pengecekan nota gagal" });
  }
}
