import { Request, Response } from "express";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import { loadProductPriceReview } from "../services/priceReview.service";

function isOwner(req: Request) {
  return (req as any).user?.role === "OWNER";
}

function parseProductId(value: unknown) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export const getProductCostReferenceOverview = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can view cost references" });
    }

    const snapshot = await loadProductPriceReview(prisma);
    res.setHeader("Cache-Control", "no-store");

    return res.json({
      generated_at: snapshot.generated_at,
      total_products: snapshot.reference_items.length,
      items: snapshot.reference_items,
    });
  } catch (error) {
    console.error("Failed to load product cost references:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat HPP acuan produk",
    });
  }
};

export const getProductCostReferenceHistory = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can view cost references" });
    }

    const productId = parseProductId(req.params.id);
    if (!productId) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const product = await prisma.products.findUnique({
      where: { id: productId },
      select: { id: true, sku: true, name: true },
    });

    if (!product) {
      return res.status(404).json({ message: "Produk tidak ditemukan" });
    }

    const history = await prisma.product_cost_references.findMany({
      where: { product_id: productId },
      orderBy: [{ effective_date: "desc" }, { id: "desc" }],
      include: {
        suppliers: { select: { id: true, supplier_name: true } },
        users: { select: { id: true, name: true } },
      },
    });

    res.setHeader("Cache-Control", "no-store");
    return res.json({ product, history });
  } catch (error) {
    console.error("Failed to load cost reference history:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat riwayat HPP acuan",
    });
  }
};

export const createProductCostReference = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can update cost references" });
    }

    const productId = parseProductId(req.params.id);
    if (!productId) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const costAmount = Number(req.body?.cost_amount || 0);
    const supplierIdRaw = req.body?.supplier_id;
    const supplierId =
      supplierIdRaw === null || supplierIdRaw === undefined || supplierIdRaw === ""
        ? null
        : Number(supplierIdRaw);
    const source = String(
      req.body?.source || "MANUAL_SUPPLIER_UPDATE",
    )
      .trim()
      .toUpperCase();
    const notes = String(req.body?.notes || "").trim() || null;
    const effectiveDate = req.body?.effective_date
      ? new Date(req.body.effective_date)
      : new Date();

    if (!Number.isFinite(costAmount) || costAmount <= 0) {
      return res.status(400).json({
        message: "HPP supplier harus lebih besar dari Rp0",
      });
    }

    if (supplierId !== null && (!Number.isInteger(supplierId) || supplierId <= 0)) {
      return res.status(400).json({ message: "Supplier tidak valid" });
    }

    if (Number.isNaN(effectiveDate.getTime())) {
      return res.status(400).json({ message: "Tanggal berlaku tidak valid" });
    }

    const allowedSources = new Set([
      "MANUAL_SUPPLIER_UPDATE",
      "PRICE_LIST_IMPORT",
      "PURCHASE",
    ]);

    if (!allowedSources.has(source)) {
      return res.status(400).json({ message: "Sumber HPP acuan tidak valid" });
    }

    const product = await prisma.products.findUnique({
      where: { id: productId },
      select: { id: true, sku: true, name: true },
    });

    if (!product) {
      return res.status(404).json({ message: "Produk tidak ditemukan" });
    }

    if (supplierId !== null) {
      const supplier = await prisma.suppliers.findUnique({
        where: { id: supplierId },
        select: { id: true, is_active: true },
      });

      if (!supplier) {
        return res.status(404).json({ message: "Supplier tidak ditemukan" });
      }
    }

    const created = await prisma.product_cost_references.create({
      data: {
        product_id: productId,
        supplier_id: supplierId,
        cost_amount: costAmount,
        source,
        effective_date: effectiveDate,
        notes,
        created_by: (req as any).user?.id || null,
      },
      include: {
        suppliers: { select: { id: true, supplier_name: true } },
      },
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "UPDATE_PRODUCT_COST_REFERENCE",
      description: `Memperbarui HPP acuan ${product.name} (${product.sku}) menjadi ${costAmount}. Sumber ${source}${created.suppliers?.supplier_name ? `, supplier ${created.suppliers.supplier_name}` : ""}.`,
      reference_type: "PRODUCT",
      reference_id: productId,
    });

    const snapshot = await loadProductPriceReview(prisma, { productId });

    return res.status(201).json({
      message: "HPP acuan berhasil disimpan",
      reference: created,
      pricing_reference: snapshot.reference_items[0] || null,
      price_review: snapshot.items[0] || null,
    });
  } catch (error) {
    console.error("Failed to create product cost reference:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menyimpan HPP acuan produk",
    });
  }
};
