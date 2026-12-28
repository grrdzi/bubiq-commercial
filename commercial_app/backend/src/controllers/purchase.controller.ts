import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import {
  PaymentIdempotencyError,
  identifyPaymentRequest,
  reservePaymentRequest,
  completePaymentRequest,
} from "../services/paymentIdempotency.service";
import { createActivityLog } from "../utils/activityLog";

import fs from "fs";
import path from "path";

import prisma from "../config/prisma";
import {
  assertSupplierInvoiceAvailable,
  isSupplierInvoiceDuplicateDatabaseError,
  normalizeSupplierInvoice,
  parseSupplierInvoiceMode,
  prepareNewSupplierInvoice,
} from "../services/supplierInvoice.service";
import {
  isBusinessBankMethod,
  normalizeCashSource,
  recordFinancialEntry,
} from "../services/financialLedger.service";
import {
  buildSupplierPaymentPriorities,
} from "../services/supplierPaymentPriority.service";

function getJakartaTodayDate() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const [year, month, day] = formatter
    .format(new Date())
    .split("-")
    .map(Number);

  return new Date(Date.UTC(year, month - 1, day));
}

async function getActiveCashSession(tx: Prisma.TransactionClient) {
  const today = getJakartaTodayDate();

  return tx.cash_sessions.findFirst({
    where: {
      status: "OPEN",
      session_date: today,
    },
  });
}


type PreparedUnitPriceUpdate = {
  product_unit_id: number;
  unit_name: string;
  selling_price: number;
  customer_price: number;
};

type PreparedPurchaseLine = {
  product_id: number;
  product_name: string;
  purchase_unit_name: string;
  purchase_conversion_qty: number;
  paid_qty: number;
  paid_base_qty: number;
  invoice_unit_cost: number;
  invoice_total: number;
  main_paid_total: number;
  main_paid_unit_cost: number;
  update_selling_prices: boolean;
  unit_prices: PreparedUnitPriceUpdate[];
  preferred_price_unit_name: string;
  component: null | {
    relation_id: number;
    product_id: number;
    product_name: string;
    qty: number;
    unit_cost: number;
    total: number;
  };
  bonus: null | {
    mode: "SAME" | "DIFFERENT";
    product_id: number;
    product_name: string;
    purchase_unit_name: string;
    purchase_conversion_qty: number;
    qty: number;
    base_qty: number;
    unit_cost: number;
    total: number;
  };
  bonus_component: null | {
    relation_id: number;
    product_id: number;
    product_name: string;
    qty: number;
    unit_cost: number;
    total: number;
  };
};

function toBoolean(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

function roundMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

type PurchaseTaxMode = "NONE" | "EXCLUSIVE" | "INCLUSIVE" | "MANUAL";
type PurchaseTaxCostMode = "EXCLUDE_FROM_HPP" | "CAPITALIZE_TO_HPP";

type PurchaseTaxCalculation = {
  mode: PurchaseTaxMode;
  costMode: PurchaseTaxCostMode;
  subtotal: number;
  taxBaseAmount: number;
  taxRate: number;
  taxAmount: number;
  roundingAdjustment: number;
  grandTotal: number;
  inventoryCostTotal: number;
};

function normalizePurchaseTaxMode(value: unknown): PurchaseTaxMode {
  const normalized = String(value || "NONE").trim().toUpperCase();

  if (["EXCLUSIVE", "INCLUSIVE", "MANUAL"].includes(normalized)) {
    return normalized as PurchaseTaxMode;
  }

  return "NONE";
}

function normalizePurchaseTaxCostMode(value: unknown): PurchaseTaxCostMode {
  return String(value || "EXCLUDE_FROM_HPP").trim().toUpperCase() ===
    "CAPITALIZE_TO_HPP"
    ? "CAPITALIZE_TO_HPP"
    : "EXCLUDE_FROM_HPP";
}

function calculatePurchaseTax(args: {
  subtotal: number;
  taxMode?: unknown;
  taxRate?: unknown;
  taxBaseAmount?: unknown;
  taxAmount?: unknown;
  roundingAdjustment?: unknown;
  taxCostMode?: unknown;
}): PurchaseTaxCalculation {
  const subtotal = roundMoney(args.subtotal);
  const mode = normalizePurchaseTaxMode(args.taxMode);
  const costMode = normalizePurchaseTaxCostMode(args.taxCostMode);
  const requestedRate = Number(args.taxRate || 0);
  const taxRate = mode === "NONE" ? 0 : roundMoney(requestedRate);
  const roundingAdjustment = roundMoney(Number(args.roundingAdjustment || 0));

  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    throw new Error("Subtotal pembelian harus lebih dari nol");
  }

  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw new Error("Tarif PPN harus berada di antara 0 sampai 100 persen");
  }

  if (!Number.isFinite(roundingAdjustment)) {
    throw new Error("Penyesuaian pembulatan nota supplier tidak valid");
  }

  let taxBaseAmount = subtotal;
  let taxAmount = 0;
  let grandTotal = subtotal + roundingAdjustment;

  if (mode === "EXCLUSIVE") {
    taxBaseAmount = subtotal;
    taxAmount = roundMoney((taxBaseAmount * taxRate) / 100);
    grandTotal = subtotal + taxAmount + roundingAdjustment;
  }

  if (mode === "INCLUSIVE") {
    if (taxRate <= 0) {
      throw new Error("Tarif PPN wajib lebih dari nol untuk harga termasuk PPN");
    }

    taxBaseAmount = roundMoney(subtotal / (1 + taxRate / 100));
    taxAmount = roundMoney(subtotal - taxBaseAmount);
    grandTotal = subtotal + roundingAdjustment;
  }

  if (mode === "MANUAL") {
    const requestedBase = Number(args.taxBaseAmount || 0);
    const requestedTax = Number(args.taxAmount || 0);

    taxBaseAmount = roundMoney(requestedBase > 0 ? requestedBase : subtotal);
    taxAmount = roundMoney(requestedTax);

    if (!Number.isFinite(taxBaseAmount) || taxBaseAmount < 0) {
      throw new Error("DPP manual tidak valid");
    }

    if (!Number.isFinite(taxAmount) || taxAmount < 0) {
      throw new Error("Nominal PPN manual tidak valid");
    }

    grandTotal = subtotal + taxAmount + roundingAdjustment;
  }

  grandTotal = roundMoney(grandTotal);

  if (grandTotal < 0) {
    throw new Error("Total nota supplier tidak boleh negatif");
  }

  let inventoryCostTotal = subtotal;

  if (costMode === "CAPITALIZE_TO_HPP") {
    inventoryCostTotal =
      mode === "INCLUSIVE"
        ? subtotal + roundingAdjustment
        : subtotal + taxAmount + roundingAdjustment;
  } else if (mode === "INCLUSIVE") {
    inventoryCostTotal = subtotal - taxAmount;
  }

  inventoryCostTotal = roundMoney(inventoryCostTotal);

  if (inventoryCostTotal <= 0) {
    throw new Error("Nilai persediaan setelah perlakuan PPN harus lebih dari nol");
  }

  return {
    mode,
    costMode,
    subtotal,
    taxBaseAmount,
    taxRate,
    taxAmount,
    roundingAdjustment,
    grandTotal,
    inventoryCostTotal,
  };
}

function allocateMoneyByWeights(total: number, weights: number[]) {
  const totalCents = Math.round(roundMoney(total) * 100);
  const positiveWeights = weights.map((weight) => Math.max(Number(weight || 0), 0));
  const totalWeight = positiveWeights.reduce((sum, weight) => sum + weight, 0);

  if (weights.length === 0) return [];
  if (totalWeight <= 0) {
    return weights.map((_, index) => (index === weights.length - 1 ? totalCents / 100 : 0));
  }

  let remainingCents = totalCents;

  return positiveWeights.map((weight, index) => {
    if (index === positiveWeights.length - 1) {
      return remainingCents / 100;
    }

    const shareCents = Math.round((totalCents * weight) / totalWeight);
    remainingCents -= shareCents;
    return shareCents / 100;
  });
}

function rebalancePurchaseLinesForInventory(
  sourceLines: PreparedPurchaseLine[],
  inventoryCostTotal: number,
): PreparedPurchaseLine[] {
  const lines = sourceLines.map((line) => ({
    ...line,
    component: line.component ? { ...line.component } : null,
    bonus: line.bonus ? { ...line.bonus } : null,
    bonus_component: line.bonus_component ? { ...line.bonus_component } : null,
    unit_prices: line.unit_prices.map((unit) => ({ ...unit })),
  }));

  const currentTotal = roundMoney(
    lines.reduce((sum, line) => sum + line.invoice_total, 0),
  );

  if (Math.abs(currentTotal - inventoryCostTotal) < 0.005) {
    return lines;
  }

  const lineTotals = allocateMoneyByWeights(
    inventoryCostTotal,
    lines.map((line) => line.invoice_total),
  );

  lines.forEach((line, lineIndex) => {
    const parts = [
      { key: "MAIN" as const, total: line.main_paid_total },
      ...(line.bonus ? [{ key: "BONUS" as const, total: line.bonus.total }] : []),
      ...(line.component
        ? [{ key: "COMPONENT" as const, total: line.component.total }]
        : []),
      ...(line.bonus_component
        ? [{ key: "BONUS_COMPONENT" as const, total: line.bonus_component.total }]
        : []),
    ];

    const allocatedParts = allocateMoneyByWeights(
      lineTotals[lineIndex],
      parts.map((part) => part.total),
    );

    parts.forEach((part, partIndex) => {
      const allocatedTotal = roundMoney(allocatedParts[partIndex]);

      if (part.key === "MAIN") {
        line.main_paid_total = allocatedTotal;
        line.main_paid_unit_cost = roundMoney(allocatedTotal / line.paid_qty);
      }

      if (part.key === "BONUS" && line.bonus) {
        line.bonus.total = allocatedTotal;
        line.bonus.unit_cost = roundMoney(allocatedTotal / line.bonus.qty);
      }

      if (part.key === "COMPONENT" && line.component) {
        line.component.total = allocatedTotal;
        line.component.unit_cost = roundMoney(allocatedTotal / line.component.qty);
      }

      if (part.key === "BONUS_COMPONENT" && line.bonus_component) {
        line.bonus_component.total = allocatedTotal;
        line.bonus_component.unit_cost = roundMoney(
          allocatedTotal / line.bonus_component.qty,
        );
      }
    });
  });

  return lines;
}

function roundRupiah(value: number) {
  return Math.round(Number(value || 0));
}

function formatStockQty(value: number) {
  const rounded = roundMoney(Number(value || 0));
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded).replace(/\.?0+$/, "");
}

function compactInvoice(value: unknown) {
  return String(value || "-").trim() || "-";
}

function sanitizeFileSegment(value: unknown, fallback = "NA") {
  const cleaned = String(value || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return cleaned || fallback;
}

function formatDateForFile(value: unknown) {
  const date = value ? new Date(String(value)) : new Date();

  if (Number.isNaN(date.getTime())) {
    return "tanpa-tanggal";
  }

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getSafeImageExtension(file: Express.Multer.File) {
  const originalExtension = path
    .extname(file.originalname || "")
    .toLowerCase();

  if ([".jpg", ".jpeg", ".png", ".webp"].includes(originalExtension)) {
    return originalExtension === ".jpeg" ? ".jpg" : originalExtension;
  }

  if (file.mimetype === "image/png") return ".png";
  if (file.mimetype === "image/webp") return ".webp";

  return ".jpg";
}

function getUniqueFilePath(folderPath: string, baseName: string, extension: string) {
  let counter = 0;

  while (true) {
    const suffix = counter === 0 ? "" : `-${counter + 1}`;
    const filePath = path.join(folderPath, `${baseName}${suffix}${extension}`);

    if (!fs.existsSync(filePath)) {
      return filePath;
    }

    counter += 1;
  }
}

function renameSupplierPaymentProofFile(
  file: Express.Multer.File,
  args: {
    supplierName: string;
    supplierInvoice: string;
    invoiceDate: Date | string | null | undefined;
    paymentMethod: string;
    nominalNota: number;
  },
) {
  const folderPath = path.dirname(file.path);
  const extension = getSafeImageExtension(file);

  const baseName = [
    sanitizeFileSegment(args.supplierName, "Supplier"),
    sanitizeFileSegment(args.supplierInvoice, "Invoice"),
    sanitizeFileSegment(formatDateForFile(args.invoiceDate), "Tanggal"),
    sanitizeFileSegment(args.paymentMethod, "Bayar"),
    sanitizeFileSegment(roundRupiah(args.nominalNota), "0"),
  ].join("-");

  const finalPath = getUniqueFilePath(folderPath, baseName, extension);

  fs.renameSync(file.path, finalPath);

  file.path = finalPath;
  file.filename = path.basename(finalPath);

  return `/uploads/payment-proofs/${path.basename(finalPath)}`;
}

function cleanupUploadedFile(file?: Express.Multer.File) {
  if (!file?.path) return;

  try {
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  } catch {
    // ignore cleanup error
  }
}

type CostChunk = {
  qty: number;
  unit_cost: number;
};

type CreatedStockBatch = CostChunk & {
  id: number;
};

/**
 * Membagi nilai modal bulat ke beberapa unit tanpa menyisakan selisih.
 * Contoh Rp11.500.000 / 11 unit menjadi:
 * 6 unit @ Rp1.045.455 dan 5 unit @ Rp1.045.454.
 */
function allocatePurchaseCostChunks(total: number, qty: number): CostChunk[] {
  const cleanTotal = roundMoney(total);
  const cleanQty = Number(qty || 0);

  if (!Number.isInteger(cleanQty) || cleanQty <= 0) {
    return [{ qty: cleanQty, unit_cost: roundMoney(cleanTotal / cleanQty) }];
  }

  const totalCents = Math.round(cleanTotal * 100);
  const baseCostCents = Math.floor(totalCents / cleanQty);
  const higherCostQty = totalCents - baseCostCents * cleanQty;
  const chunks: CostChunk[] = [];

  if (higherCostQty > 0) {
    chunks.push({ qty: higherCostQty, unit_cost: (baseCostCents + 1) / 100 });
  }

  const baseCostQty = cleanQty - higherCostQty;
  if (baseCostQty > 0) {
    chunks.push({ qty: baseCostQty, unit_cost: baseCostCents / 100 });
  }

  return chunks;
}
function parsePurchaseDate(value: unknown) {
  if (!value) return null;

  const parsed = new Date(`${String(value)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Tanggal pembelian tidak valid");
  }

  return parsed;
}

const purchaseDetailInclude = {
  suppliers: true,
  purchase_items: {
    orderBy: { id: "asc" as const },
    include: {
      products: {
        include: {
          product_units: true,
        },
      },
      product_component: {
        include: {
          parent_product: true,
          component_product: true,
        },
      },
      component_purchase_items: {
        orderBy: { id: "asc" as const },
        include: {
          products: {
            include: {
              product_units: true,
            },
          },
          product_component: {
            include: {
              parent_product: true,
              component_product: true,
            },
          },
        },
      },
    },
  },
  purchase_payments: {
    orderBy: { payment_date: "desc" as const },
  },
  stock_batches: {
    orderBy: { id: "asc" as const },
  },
} satisfies Prisma.purchasesInclude;

function normalizeUnitName(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

function resolvePurchaseUnit(
  product: {
    name: string;
    base_unit: string;
    stock_display_unit: string | null;
    product_units: {
      id: number;
      unit_name: string;
      conversion_qty: Prisma.Decimal;
    }[];
  },
  requestedUnitName: unknown,
) {
  const preferredUnitName =
    normalizeUnitName(requestedUnitName) ||
    normalizeUnitName(product.stock_display_unit) ||
    normalizeUnitName(product.base_unit);

  const productUnit =
    product.product_units.find(
      (unit) => normalizeUnitName(unit.unit_name) === preferredUnitName,
    ) ||
    product.product_units.find(
      (unit) =>
        normalizeUnitName(unit.unit_name) ===
        normalizeUnitName(product.base_unit),
    );

  if (!productUnit) {
    throw new Error(
      `Satuan pembelian ${preferredUnitName || "-"} untuk ${product.name} tidak ditemukan`,
    );
  }

  const conversionQty = Number(productUnit.conversion_qty || 0);

  if (!Number.isFinite(conversionQty) || conversionQty <= 0) {
    throw new Error(
      `Konversi satuan ${productUnit.unit_name} untuk ${product.name} tidak valid`,
    );
  }

  return {
    id: productUnit.id,
    unit_name: normalizeUnitName(productUnit.unit_name),
    conversion_qty: conversionQty,
  };
}

async function preparePurchaseLines(
  tx: Prisma.TransactionClient,
  rawItems: unknown[],
): Promise<PreparedPurchaseLine[]> {
  const lines: PreparedPurchaseLine[] = [];

  for (const rawItem of rawItems) {
    const item = (rawItem || {}) as Record<string, unknown>;
    const productId = Number(item.product_id || 0);

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new Error("Produk pembelian tidak valid");
    }

    const product = await tx.products.findUnique({
      where: { id: productId },
      include: {
        product_units: true,
        parent_components: {
          where: { is_active: true },
          orderBy: { id: "asc" },
          include: {
            component_product: true,
          },
        },
      },
    });

    if (!product) throw new Error("Product not found");
    if (product.is_active === false) {
      throw new Error(`Produk ${product.name} sedang nonaktif`);
    }

    const paidQty = Number(item.qty || 0);
    const purchaseUnit = resolvePurchaseUnit(
      product,
      item.purchase_unit_name,
    );
    const paidBaseQty = paidQty * purchaseUnit.conversion_qty;
    const invoiceUnitCost = Number(item.cost_price || 0);
    const updateSellingPrices = toBoolean(
      item.update_selling_prices,
      false,
    );

    const rawUnitPrices = Array.isArray(item.unit_prices)
      ? item.unit_prices
      : [];

    const unitPrices: PreparedUnitPriceUpdate[] = [];

    if (updateSellingPrices) {
      if (rawUnitPrices.length === 0) {
        throw new Error(
          `Harga jual baru ${product.name} belum diisi`,
        );
      }

      const productUnitMap = new Map(
        product.product_units.map((unit) => [unit.id, unit]),
      );

      for (const rawPrice of rawUnitPrices) {
        const price = (rawPrice || {}) as Record<string, unknown>;
        const productUnitId = Number(price.product_unit_id || 0);
        const productUnit = productUnitMap.get(productUnitId);

        if (!productUnit) {
          throw new Error(
            `Satuan harga jual ${product.name} tidak valid`,
          );
        }

        const newSellingPrice = Number(price.selling_price || 0);
        const newCustomerPrice = Number(price.customer_price || 0);

        if (!Number.isFinite(newSellingPrice) || newSellingPrice <= 0) {
          throw new Error(
            `Harga konsumen ${product.name} / ${productUnit.unit_name} wajib lebih dari nol`,
          );
        }

        if (
          !Number.isFinite(newCustomerPrice) ||
          newCustomerPrice < 0
        ) {
          throw new Error(
            `Harga langganan ${product.name} / ${productUnit.unit_name} tidak valid`,
          );
        }

        unitPrices.push({
          product_unit_id: productUnit.id,
          unit_name: normalizeUnitName(productUnit.unit_name),
          selling_price: roundRupiah(newSellingPrice),
          customer_price: roundRupiah(newCustomerPrice),
        });
      }
    }

    if (!Number.isFinite(paidQty) || paidQty <= 0) {
      throw new Error(`Qty dibayar ${product.name} wajib lebih dari nol`);
    }
    if (!Number.isFinite(paidBaseQty) || paidBaseQty <= 0) {
      throw new Error(
        `Hasil konversi qty ${product.name} ke ${product.base_unit} tidak valid`,
      );
    }
    if (!Number.isFinite(invoiceUnitCost) || invoiceUnitCost <= 0) {
      throw new Error(`Harga invoice ${product.name} wajib lebih dari nol`);
    }

    const bonusModeRaw = String(item.bonus_mode || "NONE").toUpperCase();
    const bonusMode = ["SAME", "DIFFERENT"].includes(bonusModeRaw)
      ? (bonusModeRaw as "SAME" | "DIFFERENT")
      : null;
    const bonusQty = bonusMode ? Number(item.bonus_qty || 0) : 0;

    if (bonusMode) {
      if (!Number.isInteger(paidQty) || !Number.isInteger(bonusQty)) {
        throw new Error(
          `Qty pembelian dan bonus ${product.name} harus berupa unit bulat`,
        );
      }
      if (bonusQty <= 0) {
        throw new Error(`Qty bonus ${product.name} wajib lebih dari nol`);
      }
    }

    const requestedRelationId = Number(item.product_component_id || 0);
    const relation =
      requestedRelationId > 0
        ? product.parent_components.find(
            (entry) => entry.id === requestedRelationId,
          )
        : product.parent_components.find(
            (entry) => entry.included_on_purchase,
          ) ||
          product.parent_components[0] ||
          null;

    const includeComponent = toBoolean(item.include_component, false);
    const invoiceTotal = roundMoney(paidQty * invoiceUnitCost);

    let component: PreparedPurchaseLine["component"] = null;
    let componentTotal = 0;

    if (includeComponent) {
      if (!relation) {
        throw new Error(
          `${product.name} tidak memiliki konfigurasi komponen aktif`,
        );
      }
      if (
        !relation.component_product ||
        relation.component_product.is_active === false
      ) {
        throw new Error(
          `Komponen untuk ${product.name} tidak ditemukan atau sedang nonaktif`,
        );
      }

      const defaultReceivedQty =
        (paidQty + (bonusMode === "SAME" ? bonusQty : 0)) *
        Number(relation.quantity || 1);
      const componentQty = Number(
        item.component_received_qty ?? defaultReceivedQty,
      );
      const componentUnitCost = roundMoney(
        Number(item.component_cost_amount ?? relation.default_cost_amount ?? 0),
      );

      if (!Number.isFinite(componentQty) || componentQty <= 0) {
        throw new Error(
          `Jumlah komponen yang diterima untuk ${product.name} wajib lebih dari nol`,
        );
      }
      if (!Number.isFinite(componentUnitCost) || componentUnitCost <= 0) {
        throw new Error(
          `Alokasi modal komponen untuk ${product.name} wajib lebih dari nol`,
        );
      }

      componentTotal = roundMoney(componentQty * componentUnitCost);
      component = {
        relation_id: relation.id,
        product_id: relation.component_product_id,
        product_name: relation.component_product.name,
        qty: componentQty,
        unit_cost: componentUnitCost,
        total: componentTotal,
      };
    }

    let bonus: PreparedPurchaseLine["bonus"] = null;
    let bonusComponent: PreparedPurchaseLine["bonus_component"] = null;
    let bonusProductForDifferent:
      | {
          id: number;
          name: string;
          product_units: {
            id: number;
            unit_name: string;
            conversion_qty: Prisma.Decimal;
          }[];
        }
      | null = null;
    let bonusPurchaseUnit:
      | {
          id: number;
          unit_name: string;
          conversion_qty: number;
        }
      | null = null;
    let bonusBaseQty = 0;
    let bonusProductTotal = 0;

    if (bonusMode === "DIFFERENT") {
      const bonusProductId = Number(item.bonus_product_id || 0);

      if (!Number.isInteger(bonusProductId) || bonusProductId <= 0) {
        throw new Error(`Produk bonus untuk ${product.name} wajib dipilih`);
      }
      if (bonusProductId === product.id) {
        throw new Error(
          `Gunakan pilihan bonus produk yang sama untuk ${product.name}`,
        );
      }

      const bonusProduct = await tx.products.findUnique({
        where: { id: bonusProductId },
        include: {
          product_units: true,
          parent_components: {
            where: { is_active: true },
            orderBy: { id: "asc" },
            include: {
              component_product: true,
            },
          },
        },
      });

      if (!bonusProduct || bonusProduct.is_active === false) {
        throw new Error(
          `Produk bonus untuk ${product.name} tidak ditemukan atau nonaktif`,
        );
      }

      bonusPurchaseUnit = resolvePurchaseUnit(
        bonusProduct,
        item.bonus_unit_name,
      );
      bonusBaseQty = bonusQty * bonusPurchaseUnit.conversion_qty;

      const bonusIncludeComponent = toBoolean(
        item.bonus_include_component,
        false,
      );
      const requestedBonusRelationId = Number(
        item.bonus_product_component_id || 0,
      );
      const bonusRelation =
        requestedBonusRelationId > 0
          ? bonusProduct.parent_components.find(
              (entry) => entry.id === requestedBonusRelationId,
            )
          : bonusProduct.parent_components.find(
              (entry) => entry.included_on_purchase,
            ) ||
            bonusProduct.parent_components[0] ||
            null;

      if (bonusIncludeComponent) {
        if (!bonusRelation) {
          throw new Error(
            `${bonusProduct.name} sebagai produk bonus tidak memiliki konfigurasi component aktif`,
          );
        }
        if (
          !bonusRelation.component_product ||
          bonusRelation.component_product.is_active === false
        ) {
          throw new Error(
            `Component untuk bonus ${bonusProduct.name} tidak ditemukan atau sedang nonaktif`,
          );
        }

        const defaultBonusComponentQty =
          bonusQty * Number(bonusRelation.quantity || 1);
        const bonusComponentQty = Number(
          item.bonus_component_received_qty ?? defaultBonusComponentQty,
        );
        const bonusComponentUnitCost = roundMoney(
          Number(
            item.bonus_component_cost_amount ??
              bonusRelation.default_cost_amount ??
              0,
          ),
        );

        if (
          !Number.isFinite(bonusComponentQty) ||
          bonusComponentQty <= 0
        ) {
          throw new Error(
            `Jumlah component bonus untuk ${bonusProduct.name} wajib lebih dari nol`,
          );
        }
        if (
          !Number.isFinite(bonusComponentUnitCost) ||
          bonusComponentUnitCost <= 0
        ) {
          throw new Error(
            `Alokasi modal component bonus untuk ${bonusProduct.name} wajib lebih dari nol`,
          );
        }

        const bonusComponentTotal = roundMoney(
          bonusComponentQty * bonusComponentUnitCost,
        );

        bonusComponent = {
          relation_id: bonusRelation.id,
          product_id: bonusRelation.component_product_id,
          product_name: bonusRelation.component_product.name,
          qty: bonusComponentQty,
          unit_cost: bonusComponentUnitCost,
          total: bonusComponentTotal,
        };
      }

      bonusProductForDifferent = bonusProduct;
    }

    const bonusComponentTotal = bonusComponent?.total || 0;
    const distributableProductTotal = roundMoney(
      invoiceTotal - componentTotal - bonusComponentTotal,
    );

    if (distributableProductTotal <= 0) {
      throw new Error(
        `Alokasi komponen dan bonus ${product.name} tidak boleh menghabiskan seluruh nilai pembelian`,
      );
    }

    let mainPaidTotal = distributableProductTotal;

    if (bonusMode === "SAME") {
      const receivedQty = paidQty + bonusQty;
      mainPaidTotal = roundMoney(
        (distributableProductTotal * paidQty) / receivedQty,
      );
      const sameBonusTotal = distributableProductTotal - mainPaidTotal;

      bonus = {
        mode: "SAME",
        product_id: product.id,
        product_name: product.name,
        purchase_unit_name: purchaseUnit.unit_name,
        purchase_conversion_qty: purchaseUnit.conversion_qty,
        qty: bonusQty,
        base_qty: bonusQty * purchaseUnit.conversion_qty,
        unit_cost: roundMoney(sameBonusTotal / bonusQty),
        total: sameBonusTotal,
      };
    }

    if (bonusMode === "DIFFERENT") {
      if (!bonusProductForDifferent || !bonusPurchaseUnit) {
        throw new Error(`Produk bonus untuk ${product.name} tidak valid`);
      }

      const receivedQty = paidQty + bonusQty;
      mainPaidTotal = roundMoney(
        (distributableProductTotal * paidQty) / receivedQty,
      );
      bonusProductTotal = distributableProductTotal - mainPaidTotal;

      bonus = {
        mode: "DIFFERENT",
        product_id: bonusProductForDifferent.id,
        product_name: bonusProductForDifferent.name,
        purchase_unit_name: bonusPurchaseUnit.unit_name,
        purchase_conversion_qty: bonusPurchaseUnit.conversion_qty,
        qty: bonusQty,
        base_qty: bonusBaseQty,
        unit_cost: roundMoney(bonusProductTotal / bonusQty),
        total: bonusProductTotal,
      };
    }

    lines.push({
      product_id: product.id,
      product_name: product.name,
      purchase_unit_name: purchaseUnit.unit_name,
      purchase_conversion_qty: purchaseUnit.conversion_qty,
      paid_qty: paidQty,
      paid_base_qty: paidBaseQty,
      invoice_unit_cost: invoiceUnitCost,
      invoice_total: invoiceTotal,
      main_paid_total: mainPaidTotal,
      main_paid_unit_cost: roundMoney(mainPaidTotal / paidQty),
      update_selling_prices: updateSellingPrices,
      unit_prices: unitPrices,
      preferred_price_unit_name: normalizeUnitName(
        product.stock_display_unit || product.base_unit,
      ),
      component,
      bonus,
      bonus_component: bonusComponent,
    });
  }

  return lines;
}

async function receiveProductStock(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    qty: number;
    userId: number | null;
    purchaseId: number;
    referenceType: string;
    notes: string;
  },
) {
  const product = await tx.products.findUnique({
    where: { id: args.productId },
    select: { stock: true },
  });

  if (!product) throw new Error("Product not found");

  const beforeStock = Number(product.stock || 0);
  const afterStock = beforeStock + args.qty;

  await tx.products.update({
    where: { id: args.productId },
    data: {
      stock: { increment: args.qty },
    },
  });

  await tx.stock_movements.create({
    data: {
      product_id: args.productId,
      user_id: args.userId,
      reference_type: args.referenceType,
      reference_id: args.purchaseId,
      movement_type: "IN",
      qty: args.qty,
      before_stock: beforeStock,
      after_stock: afterStock,
      notes: args.notes,
    },
  });
}

async function applyProductSellingPriceUpdates(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    preferredUnitName: string;
    unitPrices: PreparedUnitPriceUpdate[];
  },
) {
  if (args.unitPrices.length === 0) return;

  for (const unitPrice of args.unitPrices) {
    await tx.product_units.update({
      where: {
        id: unitPrice.product_unit_id,
      },
      data: {
        selling_price: unitPrice.selling_price,
        customer_price: unitPrice.customer_price,
      },
    });
  }

  const preferredPrice =
    args.unitPrices.find(
      (unit) =>
        normalizeUnitName(unit.unit_name) ===
        normalizeUnitName(args.preferredUnitName),
    ) ||
    args.unitPrices[0];

  if (!preferredPrice) return;

  await tx.products.update({
    where: {
      id: args.productId,
    },
    data: {
      selling_price: preferredPrice.selling_price,
      retail_price: preferredPrice.selling_price,
      customer_price: preferredPrice.customer_price,
    },
  });
}

async function receivePurchaseLines(
  tx: Prisma.TransactionClient,
  args: {
    purchaseId: number;
    supplierId: number;
    userId: number | null;
    supplierInvoice: string;
    referenceType: "PURCHASE" | "PURCHASE_EDIT";
    lines: PreparedPurchaseLine[];
  },
) {
  const createBatches = async (batchArgs: {
    productId: number;
    purchaseItemId: number;
    parentStockBatchId?: number | null;
    productComponentId?: number | null;
    itemRole: "MAIN" | "BONUS" | "COMPONENT";
    qty: number;
    total: number;
  }): Promise<CreatedStockBatch[]> => {
    const chunks = allocatePurchaseCostChunks(batchArgs.total, batchArgs.qty);
    const createdBatches: CreatedStockBatch[] = [];

    for (const chunk of chunks) {
      const batch = await tx.stock_batches.create({
        data: {
          product_id: batchArgs.productId,
          supplier_id: args.supplierId,
          purchase_id: args.purchaseId,
          purchase_item_id: batchArgs.purchaseItemId,
          parent_stock_batch_id: batchArgs.parentStockBatchId || null,
          product_component_id: batchArgs.productComponentId || null,
          item_role: batchArgs.itemRole,
          qty_in: chunk.qty,
          qty_remaining: chunk.qty,
          cost_price: chunk.unit_cost,
        },
      });

      createdBatches.push({
        id: batch.id,
        qty: chunk.qty,
        unit_cost: chunk.unit_cost,
      });
    }

    return createdBatches;
  };

  const createComponentBatchesForParents = async (batchArgs: {
    productId: number;
    purchaseItemId: number;
    productComponentId: number;
    itemRole: "COMPONENT";
    parentBatches: CreatedStockBatch[];
    qty: number;
    unitCost: number;
  }) => {
    const totalParentQty = batchArgs.parentBatches.reduce(
      (sum, batch) => sum + Number(batch.qty || 0),
      0,
    );

    if (totalParentQty <= 0) {
      throw new Error("Batch produk utama untuk komponen tidak valid");
    }

    let remainingQty = roundMoney(batchArgs.qty);
    let remainingTotal = roundMoney(batchArgs.qty * batchArgs.unitCost);

    for (const [index, parentBatch] of batchArgs.parentBatches.entries()) {
      const isLast = index === batchArgs.parentBatches.length - 1;
      const componentQty = isLast
        ? remainingQty
        : roundMoney(
            (batchArgs.qty * Number(parentBatch.qty || 0)) / totalParentQty,
          );
      const componentTotal = isLast
        ? remainingTotal
        : roundMoney(componentQty * batchArgs.unitCost);

      if (componentQty <= 0) continue;

      await tx.stock_batches.create({
        data: {
          product_id: batchArgs.productId,
          supplier_id: args.supplierId,
          purchase_id: args.purchaseId,
          purchase_item_id: batchArgs.purchaseItemId,
          parent_stock_batch_id: parentBatch.id,
          product_component_id: batchArgs.productComponentId,
          item_role: batchArgs.itemRole,
          qty_in: componentQty,
          qty_remaining: componentQty,
          cost_price: roundMoney(componentTotal / componentQty),
        },
      });

      remainingQty = roundMoney(remainingQty - componentQty);
      remainingTotal = roundMoney(remainingTotal - componentTotal);
    }
  };

  for (const line of args.lines) {
    const mainPurchaseItem = await tx.purchase_items.create({
      data: {
        purchase_id: args.purchaseId,
        product_id: line.product_id,
        qty: line.paid_qty,
        cost_price: line.main_paid_unit_cost,
        total_price: line.main_paid_total,
        invoice_unit_cost: line.invoice_unit_cost,
        invoice_total: line.invoice_total,
        item_role: "MAIN",
      } as unknown as Prisma.purchase_itemsUncheckedCreateInput,
    });

    // Simpan histori HPP pembelian sebagai acuan supplier terbaru.
    // Ini tidak mengubah HPP batch atau harga jual secara otomatis.
    await tx.product_cost_references.create({
      data: {
        product_id: line.product_id,
        supplier_id: args.supplierId,
        cost_amount: line.main_paid_unit_cost,
        source: "PURCHASE",
        effective_date: new Date(),
        notes: `${args.referenceType === "PURCHASE_EDIT" ? "Edit pembelian" : "Pembelian"} ${compactInvoice(args.supplierInvoice)}`,
        created_by: args.userId,
      },
    });

    await receiveProductStock(tx, {
      productId: line.product_id,
      qty: line.paid_base_qty,
      userId: args.userId,
      purchaseId: args.purchaseId,
      referenceType: args.referenceType,
      notes: `${args.referenceType === "PURCHASE_EDIT" ? "Edit beli" : "Beli"} ${compactInvoice(args.supplierInvoice)} · ${formatStockQty(line.paid_qty)} ${line.purchase_unit_name}`,
    });

    if (line.update_selling_prices) {
      await applyProductSellingPriceUpdates(tx, {
        productId: line.product_id,
        preferredUnitName: line.preferred_price_unit_name,
        unitPrices: line.unit_prices,
      });
    }

    const mainBatches = await createBatches({
      productId: line.product_id,
      purchaseItemId: mainPurchaseItem.id,
      itemRole: "MAIN",
      qty: line.paid_base_qty,
      total: line.main_paid_total,
    });
    const parentMainBatchId = mainBatches[0]?.id || null;
    let sameProductBonusBatches: CreatedStockBatch[] = [];

    if (line.bonus) {
      const bonusPurchaseItem = await tx.purchase_items.create({
        data: {
          purchase_id: args.purchaseId,
          product_id: line.bonus.product_id,
          qty: line.bonus.qty,
          cost_price: line.bonus.unit_cost,
          total_price: line.bonus.total,
          parent_purchase_item_id: mainPurchaseItem.id,
          item_role: "BONUS",
        },
      });

      await receiveProductStock(tx, {
        productId: line.bonus.product_id,
        qty: line.bonus.base_qty,
        userId: args.userId,
        purchaseId: args.purchaseId,
        referenceType: args.referenceType,
        notes: `Bonus ${compactInvoice(args.supplierInvoice)} · ${formatStockQty(line.bonus.qty)} ${line.bonus.purchase_unit_name}`,
      });

      const bonusBatches = await createBatches({
        productId: line.bonus.product_id,
        purchaseItemId: bonusPurchaseItem.id,
        /*
         * Bonus bukan component dari batch utama.
         * Jangan isi parent_stock_batch_id untuk BONUS, karena ProductPage/backend
         * memakai parent_stock_batch_id untuk mencari component batch.
         * Jika BONUS diparentkan ke MAIN, HPP MAIN bisa ikut menghitung bonus.
         */
        parentStockBatchId: null,
        itemRole: "BONUS",
        qty: line.bonus.base_qty,
        total: line.bonus.total,
      });

      if (
        line.bonus.mode === "SAME" &&
        line.bonus.product_id === line.product_id
      ) {
        sameProductBonusBatches = bonusBatches;
      }

      if (line.bonus_component) {
        const bonusComponentPurchaseItem = await tx.purchase_items.create({
          data: {
            purchase_id: args.purchaseId,
            product_id: line.bonus_component.product_id,
            qty: line.bonus_component.qty,
            cost_price: line.bonus_component.unit_cost,
            total_price: line.bonus_component.total,
            parent_purchase_item_id: bonusPurchaseItem.id,
            product_component_id: line.bonus_component.relation_id,
            item_role: "COMPONENT",
          },
        });

        await receiveProductStock(tx, {
          productId: line.bonus_component.product_id,
          qty: line.bonus_component.qty,
          userId: args.userId,
          purchaseId: args.purchaseId,
          referenceType: args.referenceType,
          notes: `Komponen bonus ${compactInvoice(args.supplierInvoice)} · ${formatStockQty(line.bonus_component.qty)}`,
        });

        await createComponentBatchesForParents({
          productId: line.bonus_component.product_id,
          purchaseItemId: bonusComponentPurchaseItem.id,
          productComponentId: line.bonus_component.relation_id,
          itemRole: "COMPONENT",
          parentBatches: bonusBatches,
          qty: line.bonus_component.qty,
          unitCost: line.bonus_component.unit_cost,
        });
      }
    }

    if (!line.component) continue;

    const componentPurchaseItem = await tx.purchase_items.create({
      data: {
        purchase_id: args.purchaseId,
        product_id: line.component.product_id,
        qty: line.component.qty,
        cost_price: line.component.unit_cost,
        total_price: line.component.total,
        parent_purchase_item_id: mainPurchaseItem.id,
        product_component_id: line.component.relation_id,
        item_role: "COMPONENT",
      },
    });

    await receiveProductStock(tx, {
      productId: line.component.product_id,
      qty: line.component.qty,
      userId: args.userId,
      purchaseId: args.purchaseId,
      referenceType: args.referenceType,
      notes: `Komponen ${compactInvoice(args.supplierInvoice)} · ${formatStockQty(line.component.qty)}`,
    });

    const componentParentBatches = [
      ...mainBatches,
      ...sameProductBonusBatches,
    ];

    await createComponentBatchesForParents({
      productId: line.component.product_id,
      purchaseItemId: componentPurchaseItem.id,
      productComponentId: line.component.relation_id,
      itemRole: "COMPONENT",
      parentBatches: componentParentBatches,
      qty: line.component.qty,
      unitCost: line.component.unit_cost,
    });
  }
}


async function recordInitialPurchasePayment(
  tx: Prisma.TransactionClient,
  args: {
    purchaseId: number;
    supplierInvoice: string;
    amount: number;
    paymentMethod: unknown;
    cashSource: unknown;
    notes?: string | null;
    userId: number | null;
  },
) {
  const paymentAmount = roundMoney(Number(args.amount || 0));

  if (paymentAmount <= 0) return;

  const method = String(args.paymentMethod || "").trim().toUpperCase();

  if (!method) {
    throw new Error(
      "Metode pembayaran pembelian wajib dipilih: CASH atau TRANSFER",
    );
  }

  if (method !== "CASH" && !isBusinessBankMethod(method)) {
    throw new Error(
      "Metode pembayaran pembelian tidak valid. Gunakan CASH atau TRANSFER",
    );
  }

  const paymentRecord = await tx.purchase_payments.create({
    data: {
      purchase_id: args.purchaseId,
      payment_amount: paymentAmount,
      payment_method: method,
      created_by: args.userId,
      notes: args.notes || "Initial Payment",
    },
  });

  if (method === "CASH") {
    const sourceCode = normalizeCashSource(args.cashSource, "CASH_STORAGE");

    if (sourceCode === "CASH_DRAWER") {
      const activeCashSession = await getActiveCashSession(tx);

      if (!activeCashSession) {
        throw new Error("Kas harian belum dibuka");
      }

      await tx.cash_entries.create({
        data: {
          cash_session_id: activeCashSession.id,
          entry_type: "OUT",
          category: "SUPPLIER_DEBT_PAYMENT",
          amount: paymentAmount,
          affect_profit: false,
          affect_cash: true,
          payment_method: "CASH",
          description:
            args.notes ||
            `Pembayaran awal pembelian supplier ${args.supplierInvoice} dari kas laci`,
          reference_type: "PURCHASE_PAYMENT",
          reference_id: paymentRecord.id,
          created_by: args.userId,
        },
      });

      return;
    }

    await recordFinancialEntry(tx, {
      accountCode: "CASH_STORAGE",
      direction: "OUT",
      category: "SUPPLIER_DEBT_PAYMENT",
      amount: paymentAmount,
      referenceType: "PURCHASE_PAYMENT",
      referenceId: paymentRecord.id,
      description:
        args.notes ||
        `Pembayaran awal pembelian supplier ${args.supplierInvoice} dari kas simpanan`,
      createdBy: args.userId,
    });

    return;
  }

  if (isBusinessBankMethod(method)) {
    await recordFinancialEntry(tx, {
      accountCode: "BUSINESS_BANK",
      direction: "OUT",
      category: "SUPPLIER_DEBT_PAYMENT",
      amount: paymentAmount,
      referenceType: "PURCHASE_PAYMENT",
      referenceId: paymentRecord.id,
      description:
        args.notes ||
        `Pembayaran awal pembelian supplier ${args.supplierInvoice} via ${method}`,
      createdBy: args.userId,
    });
  }
}

export const createPurchase = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const {
      supplier_id,
      supplier_invoice,
      invoice_mode,
      purchase_date,
      terms_days,
      due_date,
      notes,
      paid_amount,
      payment_method,
      cash_source,
      tax_mode,
      tax_rate,
      tax_base_amount,
      tax_amount,
      rounding_adjustment,
      tax_cost_mode,
      items,
    } = req.body;

    const result = await prisma.$transaction(async (tx) => {
      if (!supplier_id) {
        throw new Error("Supplier is required");
      }

      if (!Array.isArray(items) || items.length === 0) {
        throw new Error("Purchase items are required");
      }

      const supplierId = Number(supplier_id);
      if (!Number.isSafeInteger(supplierId) || supplierId <= 0) {
        throw new Error("Supplier tidak valid");
      }
      const invoiceMode = parseSupplierInvoiceMode(invoice_mode);

      const cleanSupplierInvoice = await prepareNewSupplierInvoice(tx, {
        supplierId,
        mode: invoiceMode,
        manualInvoice: supplier_invoice,
        purchaseDate: purchase_date,
      });
      const preparedLines = await preparePurchaseLines(tx, items);
      const subtotal = roundMoney(
        preparedLines.reduce((sum, line) => sum + line.invoice_total, 0),
      );
      const tax = calculatePurchaseTax({
        subtotal,
        taxMode: tax_mode,
        taxRate: tax_rate,
        taxBaseAmount: tax_base_amount,
        taxAmount: tax_amount,
        roundingAdjustment: rounding_adjustment,
        taxCostMode: tax_cost_mode,
      });
      const lines = rebalancePurchaseLinesForInventory(
        preparedLines,
        tax.inventoryCostTotal,
      );
      const grandTotal = tax.grandTotal;
      const paid = Math.max(Number(paid_amount || 0), 0);
      const finalPaid = Math.min(paid, grandTotal);
      const remainingAmount = roundMoney(grandTotal - finalPaid);

      let paymentStatus = "UNPAID";
      if (finalPaid >= grandTotal) paymentStatus = "PAID";
      else if (finalPaid > 0) paymentStatus = "PARTIAL";

      let finalDueDate: Date | null = null;
      if (due_date) {
        finalDueDate = new Date(due_date);
      } else if (terms_days) {
        finalDueDate = new Date();
        finalDueDate.setDate(finalDueDate.getDate() + Number(terms_days));
      }

      const parsedPurchaseDate = parsePurchaseDate(purchase_date);

      const purchase = await tx.purchases.create({
        data: {
          supplier_id: supplierId,
          supplier_invoice: cleanSupplierInvoice,
          invoice_origin: invoiceMode,
          subtotal,
          tax_mode: tax.mode,
          tax_base_amount: tax.taxBaseAmount,
          tax_rate: tax.taxRate,
          tax_amount: tax.taxAmount,
          rounding_adjustment: tax.roundingAdjustment,
          tax_cost_mode: tax.costMode,
          grand_total: grandTotal,
          paid_amount: finalPaid,
          remaining_amount: remainingAmount,
          payment_status: paymentStatus,
          terms_days: terms_days ? Number(terms_days) : null,
          due_date: finalDueDate,
          notes: notes || null,
          ...(parsedPurchaseDate ? { created_at: parsedPurchaseDate } : {}),
        } as unknown as Prisma.purchasesUncheckedCreateInput,
      });

      await receivePurchaseLines(tx, {
        purchaseId: purchase.id,
        supplierId,
        userId: user?.id || null,
        supplierInvoice: cleanSupplierInvoice,
        referenceType: "PURCHASE",
        lines,
      });

      await recordInitialPurchasePayment(tx, {
        purchaseId: purchase.id,
        supplierInvoice: cleanSupplierInvoice,
        amount: finalPaid,
        paymentMethod: payment_method,
        cashSource: cash_source,
        notes: "Initial Payment",
        userId: user?.id || null,
      });

      await createActivityLog({
        user_id: user?.id || null,
        action: "CREATE_PURCHASE",
        description: `Membuat pembelian supplier invoice ${cleanSupplierInvoice}`,
        reference_type: "PURCHASE",
        reference_id: purchase.id,
      });

      return tx.purchases.findUnique({
        where: { id: purchase.id },
        include: purchaseDetailInclude,
      });
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    if (isSupplierInvoiceDuplicateDatabaseError(error)) {
      return res.status(409).json({ message: error instanceof Error ? error.message : "Nomor nota supplier sudah digunakan" });
    }
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to create purchase",
    });
  }
};

export const getPurchases = async (req: Request, res: Response) => {
  try {
    const purchases = await prisma.purchases.findMany({
      where: {
        payment_status: { not: "VOID" },
      },
      orderBy: { created_at: "desc" },
      include: {
        suppliers: true,
        purchase_items: {
          orderBy: { id: "asc" },
          include: {
            products: true,
            product_component: {
              include: {
                parent_product: true,
                component_product: true,
              },
            },
          },
        },
        purchase_payments: {
          orderBy: { payment_date: "desc" },
        },
      },
    });

    res.json(purchases);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch purchases" });
  }
};

export const getPurchaseDetail = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const purchase = await prisma.purchases.findUnique({
      where: { id },
      include: purchaseDetailInclude,
    });

    if (!purchase) {
      return res.status(404).json({ message: "Purchase not found" });
    }

    res.json(purchase);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch purchase detail" });
  }
};

export const payPurchase = async (req: Request, res: Response) => {
  const originalProofPath = (req.file as Express.Multer.File | undefined)?.path;
  try {
    const user = (req as any).user;
    const purchaseId = Number(req.params.id);

    const {
      payment_amount,
      payment_date,
      payment_method,
      cash_source,
      notes,
    } = req.body;

    const method = String(payment_method || "")
      .trim()
      .toUpperCase();

    const isLegacyReturnCredit =
      method === "LEGACY_RETURN_CREDIT";

    if (
      ![
        "CASH",
        "TRANSFER",
        "QRIS",
        "DEBIT",
        "BANK",
        "LEGACY_RETURN_CREDIT",
      ].includes(method)
    ) {
      return res.status(400).json({
        message: "Metode penyelesaian hutang supplier tidak valid",
      });
    }

    if (
      isLegacyReturnCredit &&
      !String(notes || "").trim()
    ) {
      return res.status(400).json({
        message:
          "Catatan potongan retur legacy wajib diisi agar koreksi hutang dapat diaudit",
      });
    }

    const requestedAmount = Number(payment_amount || 0);

    if (
      !Number.isFinite(requestedAmount) ||
      requestedAmount <= 0
    ) {
      return res.status(400).json({
        message: isLegacyReturnCredit
          ? "Nominal potongan retur harus lebih besar dari 0"
          : "Nominal pembayaran harus lebih besar dari 0",
      });
    }

    const file = req.file as Express.Multer.File | undefined;
    const paymentIdentity = identifyPaymentRequest(req, "SUPPLIER_DEBT_PAYMENT", purchaseId);
    let isReplay = false;

    const result = await prisma.$transaction(async (tx) => {
      const reservation = await reservePaymentRequest(tx, paymentIdentity);
      if (reservation.replayed) {
        isReplay = true;
        return reservation.saved;
      }

      // Tahap 10A: kunci satu nota supplier sebelum cek sisa hutang.
      // Pembayaran paralel pada nota yang sama menjadi berurutan.
      const lockedPurchaseRows = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM purchases WHERE id = ${purchaseId} FOR UPDATE
      `;
      if (lockedPurchaseRows.length !== 1) {
        throw new Error("Purchase not found");
      }

      const purchase = await tx.purchases.findUnique({
        where: {
          id: purchaseId,
        },
        include: {
          suppliers: true,
        },
      });

      if (!purchase) {
        throw new Error("Purchase not found");
      }

      if (purchase.payment_status === "VOID") {
        throw new Error(
          "Nota pembelian yang sudah VOID tidak dapat diselesaikan",
        );
      }

      const currentRemaining = roundMoney(
        Number(purchase.remaining_amount || 0),
      );

      if (
        purchase.payment_status === "PAID" ||
        currentRemaining <= 0
      ) {
        throw new Error("Purchase already paid");
      }

      const settlementAmount = roundMoney(requestedAmount);

      if (settlementAmount > currentRemaining) {
        throw new Error(
          isLegacyReturnCredit
            ? "Nominal potongan retur melebihi sisa hutang supplier"
            : "Nominal pembayaran melebihi sisa hutang supplier",
        );
      }

      const currentPaid = roundMoney(
        Number(purchase.paid_amount || 0),
      );

      /*
       * Pembayaran uang menambah paid_amount.
       * Retur legacy hanya mengurangi remaining_amount karena
       * tidak ada uang yang benar-benar keluar.
       */
      const finalPaidAmount = isLegacyReturnCredit
        ? currentPaid
        : roundMoney(currentPaid + settlementAmount);

      /*
       * Wajib memakai currentRemaining, bukan grand_total - paid_amount.
       * Dengan cara ini, potongan retur yang pernah diberikan tidak
       * muncul kembali ketika ada pembayaran uang berikutnya.
       */
      const remainingAmount = roundMoney(
        currentRemaining - settlementAmount,
      );

      const paymentStatus =
        remainingAmount <= 0 ? "PAID" : "PARTIAL";

      const proofImagePath = file
        ? renameSupplierPaymentProofFile(file, {
            supplierName:
              purchase.suppliers?.supplier_name || "Supplier",
            supplierInvoice:
              purchase.supplier_invoice ||
              `PURCHASE-${purchase.id}`,
            invoiceDate: purchase.created_at,
            paymentMethod: method,
            nominalNota: settlementAmount,
          })
        : null;

      await tx.purchases.update({
        where: {
          id: purchase.id,
        },
        data: {
          paid_amount: finalPaidAmount,
          remaining_amount: remainingAmount,
          payment_status: paymentStatus,
        },
      });

      const historyNotes = isLegacyReturnCredit
        ? [
            "Potongan retur supplier legacy",
            String(notes || "").trim(),
          ]
            .filter(Boolean)
            .join(" — ")
        : String(notes || "").trim() ||
          "Supplier payment";

      const paymentRecord =
        await tx.purchase_payments.create({
          data: {
            purchase_id: purchase.id,
            payment_amount: settlementAmount,
            payment_date: payment_date
              ? new Date(payment_date)
              : new Date(),
            payment_method: method,
            proof_image: proofImagePath,
            created_by: user?.id || null,
            notes: historyNotes,
          },
        });

      /*
       * Potongan retur legacy tidak menciptakan cash entry maupun
       * financial entry karena tidak ada uang yang keluar.
       */
      if (!isLegacyReturnCredit && method === "CASH") {
        const sourceCode = normalizeCashSource(
          cash_source,
          "CASH_STORAGE",
        );

        if (sourceCode === "CASH_DRAWER") {
          const activeCashSession =
            await getActiveCashSession(tx);

          if (!activeCashSession) {
            throw new Error("Kas harian belum dibuka");
          }

          await tx.cash_entries.create({
            data: {
              cash_session_id: activeCashSession.id,
              entry_type: "OUT",
              category: "SUPPLIER_DEBT_PAYMENT",
              amount: settlementAmount,
              affect_profit: false,
              affect_cash: true,
              payment_method: "CASH",
              description:
                String(notes || "").trim() ||
                `Bayar hutang supplier ${purchase.supplier_invoice} dari kas laci`,
              reference_type: "PURCHASE_PAYMENT",
              reference_id: paymentRecord.id,
              created_by: user?.id || null,
            },
          });
        } else {
          await recordFinancialEntry(tx, {
            accountCode: "CASH_STORAGE",
            direction: "OUT",
            category: "SUPPLIER_DEBT_PAYMENT",
            amount: settlementAmount,
            referenceType: "PURCHASE_PAYMENT",
            referenceId: paymentRecord.id,
            description:
              String(notes || "").trim() ||
              `Bayar hutang supplier ${purchase.supplier_invoice} dari kas simpanan`,
            createdBy: user?.id || null,
          });
        }
      }

      if (
        !isLegacyReturnCredit &&
        isBusinessBankMethod(method)
      ) {
        await recordFinancialEntry(tx, {
          accountCode: "BUSINESS_BANK",
          direction: "OUT",
          category: "SUPPLIER_DEBT_PAYMENT",
          amount: settlementAmount,
          referenceType: "PURCHASE_PAYMENT",
          referenceId: paymentRecord.id,
          description:
            String(notes || "").trim() ||
            `Bayar hutang supplier ${purchase.supplier_invoice} via ${method}`,
          createdBy: user?.id || null,
        });
      }

      const updatedPurchase =
        await tx.purchases.findUnique({
          where: {
            id: purchase.id,
          },
          include: {
            suppliers: true,
            purchase_items: {
              include: {
                products: true,
              },
            },
            purchase_payments: {
              orderBy: {
                payment_date: "desc",
              },
            },
          },
        });

      await createActivityLog({
        user_id: user?.id || null,
        action: isLegacyReturnCredit
          ? "APPLY_LEGACY_SUPPLIER_RETURN_CREDIT"
          : "PAY_SUPPLIER_DEBT",
        description: isLegacyReturnCredit
          ? `Potongan retur legacy ${purchase.supplier_invoice} sebesar ${settlementAmount}`
          : `Pembayaran hutang supplier ${purchase.supplier_invoice}`,
        reference_type: "PURCHASE",
        reference_id: purchase.id,
      });

      await completePaymentRequest(tx, paymentIdentity, updatedPurchase);
      return updatedPurchase;
    }, { timeout: 30000, maxWait: 10000 });

    if (isReplay) {
      cleanupUploadedFile(file);
      res.setHeader("Idempotency-Replayed", "true");
    }
    res.json(result);
  } catch (error) {
    // Preserve renamed proof if COMMIT succeeded but response was lost.
    const failedProof = req.file as Express.Multer.File | undefined;
    if (!failedProof || failedProof.path === originalProofPath) {
      cleanupUploadedFile(failedProof);
    } else {
      console.error("Payment state uncertain: renamed proof retained for audit", failedProof.filename);
    }

    console.error(error);

    res.status(error instanceof PaymentIdempotencyError ? error.httpStatus : 500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to settle supplier debt",
    });
  }
};

export const voidPurchase = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const id = Number(req.params.id);

    const { reason } = req.body;

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        message: "Alasan pembatalan wajib diisi",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchases.findUnique({
        where: { id },
        include: {
          purchase_payments: true,
          supplier_return_credits: true,
          stock_batches: true,
          purchase_items: true,
        },
      });

      if (!purchase) {
        throw new Error("Purchase not found");
      }

      if (purchase.payment_status === "VOID") {
        throw new Error("Purchase already voided");
      }

      if (Number(purchase.remaining_amount || 0) <= 0) {
        throw new Error("Purchase yang sudah lunas tidak dapat dibatalkan");
      }

      if (purchase.supplier_return_credits.length > 0) {
        throw new Error(
          "Purchase tidak bisa dibatalkan karena sudah memiliki potongan retur supplier",
        );
      }

      const purchaseBatchIds = purchase.stock_batches.map((batch) => batch.id);
      const purchaseItemIds = purchase.purchase_items.map((item) => item.id);

      const usedBySupplierReturn = await tx.supplier_return_batches.findFirst({
        where: {
          supplier_return_items: {
            supplier_returns: {
              status: {
                not: "CANCELLED",
              },
            },
          },
          OR: [
            ...(purchaseBatchIds.length > 0
              ? [{ stock_batch_id: { in: purchaseBatchIds } }]
              : []),
            ...(purchaseItemIds.length > 0
              ? [{ purchase_item_id: { in: purchaseItemIds } }]
              : []),
          ],
        },
        include: {
          supplier_return_items: {
            include: {
              supplier_returns: true,
            },
          },
        },
      });

      if (usedBySupplierReturn) {
        throw new Error(
          "Purchase tidak bisa dibatalkan karena masih memiliki retur supplier aktif",
        );
      }

      const nonInitialPayments = purchase.purchase_payments.filter(
        (payment) => payment.notes !== "Initial Payment",
      );

      if (nonInitialPayments.length > 0) {
        throw new Error(
          "Purchase tidak bisa dibatalkan karena sudah ada pembayaran lanjutan",
        );
      }

      for (const batch of purchase.stock_batches) {
        const qtyIn = Number(batch.qty_in || 0);
        const qtyRemaining = Number(batch.qty_remaining || 0);

        if (qtyRemaining !== qtyIn) {
          throw new Error(
            "Purchase tidak bisa dibatalkan karena sebagian stok batch sudah terjual / digunakan",
          );
        }
      }

      for (const batch of purchase.stock_batches) {
        const qty = Number(batch.qty_remaining || 0);

        const product = await tx.products.findUnique({
          where: {
            id: batch.product_id,
          },
        });

        if (!product) {
          throw new Error("Product not found");
        }

        const beforeStock = Number(product.stock || 0);
        const afterStock = beforeStock - qty;

        if (afterStock < 0) {
          throw new Error(
            "Stok produk tidak cukup untuk membatalkan pembelian",
          );
        }

        await tx.products.update({
          where: {
            id: batch.product_id,
          },
          data: {
            stock: afterStock,
          },
        });

        await tx.stock_movements.create({
          data: {
            product_id: batch.product_id,
            user_id: user?.id || null,
            reference_type: "PURCHASE_VOID",
            reference_id: purchase.id,
            movement_type: "OUT",
            qty,
            before_stock: beforeStock,
            after_stock: afterStock,
            notes: `Void beli ${compactInvoice(purchase.supplier_invoice)} · ${reason}`,
          },
        });

        await tx.stock_batches.update({
          where: {
            id: batch.id,
          },
          data: {
            qty_remaining: 0,
          },
        });
      }

      await tx.purchase_payments.deleteMany({
        where: {
          purchase_id: purchase.id,
        },
      });

      const updatedPurchase = await tx.purchases.update({
        where: {
          id: purchase.id,
        },
        data: {
          paid_amount: 0,
          remaining_amount: 0,
          payment_status: "VOID",
          notes: `${purchase.notes || ""}\nVOID: ${reason}`.trim(),
        },
        include: {
          suppliers: true,
          purchase_items: {
            include: {
              products: true,
            },
          },
          purchase_payments: true,
          stock_batches: true,
        },
      });

      await createActivityLog({
        user_id: user?.id || null,
        action: "VOID_PURCHASE",
        description: `Membatalkan pembelian ${
          purchase.supplier_invoice
        }. Alasan: ${reason}`,
        reference_type: "PURCHASE",
        reference_id: purchase.id,
      });

      return updatedPurchase;
    });

    res.json(result);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to void purchase",
    });
  }
};


export const getSupplierPaymentPriority = async (
  _req: Request,
  res: Response,
) => {
  try {
    const [purchases, financialAccounts, activeCashSession] =
      await Promise.all([
        prisma.purchases.findMany({
          where: {
            payment_status: { not: "VOID" },
          },
          orderBy: { created_at: "desc" },
          include: {
            suppliers: true,
            purchase_payments: {
              orderBy: { payment_date: "desc" },
            },
          },
        }),
        prisma.financial_accounts.findMany({
          where: {
            code: { in: ["CASH_STORAGE", "BUSINESS_BANK"] },
          },
          select: {
            code: true,
            balance: true,
          },
        }),
        prisma.cash_sessions.findFirst({
          where: { status: "OPEN" },
          orderBy: [
            { session_date: "desc" },
            { id: "desc" },
          ],
          include: {
            cash_entries: true,
          },
        }),
      ]);

    const priorityResult = buildSupplierPaymentPriorities(
      purchases.map((purchase) => ({
        purchase_id: purchase.id,
        supplier_id: purchase.supplier_id,
        created_at: purchase.created_at,
        due_date: purchase.due_date,
        total_amount: Number(purchase.grand_total || 0),
        paid_amount: Number(purchase.paid_amount || 0),
        remaining_amount: Number(purchase.remaining_amount || 0),
        purchase_payments: purchase.purchase_payments,
      })),
    );

    const accountBalance = new Map(
      financialAccounts.map((account) => [
        account.code,
        Math.max(Number(account.balance || 0), 0),
      ]),
    );

    const cashDrawerBalance = activeCashSession
      ? Number(activeCashSession.opening_cash || 0) +
        activeCashSession.cash_entries.reduce((total, entry) => {
          if (entry.affect_cash === false) return total;

          const category = String(entry.category || "").toUpperCase();
          if (["THR_RESERVE", "THR_RELEASE"].includes(category)) {
            return total;
          }

          const amount = Number(entry.amount || 0);
          return entry.entry_type === "OUT"
            ? total - amount
            : entry.entry_type === "IN"
              ? total + amount
              : total;
        }, 0)
      : 0;

    const liquidity = {
      cash_drawer: Math.max(cashDrawerBalance, 0),
      cash_storage: accountBalance.get("CASH_STORAGE") || 0,
      business_bank: accountBalance.get("BUSINESS_BANK") || 0,
      total_recorded_funds: 0,
      due_next_7_days_amount:
        priorityResult.summary.due_next_7_days_amount,
      immediate_amount: priorityResult.summary.immediate_amount,
      coverage_ratio: 0,
      funding_gap: 0,
      active_cash_session_id: activeCashSession?.id || null,
      active_cash_session_date: activeCashSession?.session_date || null,
    };

    liquidity.total_recorded_funds =
      liquidity.cash_drawer +
      liquidity.cash_storage +
      liquidity.business_bank;

    const targetAmount = liquidity.due_next_7_days_amount;
    liquidity.coverage_ratio =
      targetAmount > 0
        ? liquidity.total_recorded_funds / targetAmount
        : 1;
    liquidity.funding_gap = Math.max(
      targetAmount - liquidity.total_recorded_funds,
      0,
    );

    const activePurchases = purchases
      .filter((purchase) => Number(purchase.remaining_amount || 0) > 0)
      .map((purchase) => ({
        ...purchase,
        payment_priority:
          priorityResult.byPurchaseId.get(purchase.id) || null,
      }));

    res.setHeader("Cache-Control", "no-store");
    return res.json({
      generated_at: new Date().toISOString(),
      purchases: activePurchases,
      payment_priority_summary: priorityResult.summary,
      liquidity,
      note:
        "Saldo sumber dana hanya informasi read-only. Sistem tidak memindahkan atau membayar hutang secara otomatis.",
    });
  } catch (error) {
    console.error("Failed to build supplier payment priority:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menghitung prioritas pembayaran supplier",
    });
  }
};

export const getPurchaseDebtSummary = async (req: Request, res: Response) => {
  try {
    const today = new Date();

    /*
      7 hari ke depan
    */
    const next7Days = new Date();

    next7Days.setDate(next7Days.getDate() + 7);

    /*
      TOTAL HUTANG AKTIF
    */
    const activeDebt = await prisma.purchases.aggregate({
      _sum: {
        remaining_amount: true,
      },

      where: {
        remaining_amount: {
          gt: 0,
        },
        payment_status: {
          not: "VOID",
        },
      },
    });

    /*
      JATUH TEMPO 7 HARI
    */
    const dueSoon = await prisma.purchases.findMany({
      where: {
        remaining_amount: {
          gt: 0,
        },
        payment_status: {
          not: "VOID",
        },
        due_date: {
          gte: today,
          lte: next7Days,
        },
      },

      include: {
        suppliers: true,
      },

      orderBy: {
        due_date: "asc",
      },
    });

    /*
      SUDAH LEWAT JATUH TEMPO
    */
    const overdue = await prisma.purchases.findMany({
      where: {
        remaining_amount: {
          gt: 0,
        },
        payment_status: {
          not: "VOID",
        },
        due_date: {
          lt: today,
        },
      },
      include: {
        suppliers: true,
      },
      orderBy: {
        due_date: "asc",
      },
    });

    res.json({
      total_active_debt: activeDebt._sum.remaining_amount || 0,

      due_soon_count: dueSoon.length,

      overdue_count: overdue.length,

      due_soon: dueSoon,

      overdue: overdue,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch debt summary",
    });
  }
};

export const getSupplierDebtDetail = async (req: Request, res: Response) => {
  try {
    const supplierId = Number(req.params.supplierId);

    const supplier = await prisma.suppliers.findUnique({
      where: {
        id: supplierId,
      },
      include: {
        purchases: {
          where: {
            payment_status: {
              not: "VOID",
            },
          },
          orderBy: {
            created_at: "desc",
          },
          include: {
            purchase_payments: {
              orderBy: {
                payment_date: "desc",
              },
            },
            supplier_return_credits: {
              include: {
                supplier_returns: true,
              },
            },
          },
        },
        supplier_returns: {
          orderBy: {
            created_at: "desc",
          },
          include: {
            supplier_return_items: {
              include: {
                products: true,
              },
            },
            supplier_return_credits: {
              include: {
                purchases: true,
              },
            },
          },
        },
      },
    });

    if (!supplier) {
      return res.status(404).json({
        message: "Supplier not found",
      });
    }

    const totalPurchase = supplier.purchases.reduce(
      (sum, purchase) => sum + Number(purchase.grand_total || 0),
      0,
    );

    const totalPaid = supplier.purchases.reduce(
      (sum, purchase) => sum + Number(purchase.paid_amount || 0),
      0,
    );

    const totalRemaining = supplier.purchases.reduce(
      (sum, purchase) => sum + Number(purchase.remaining_amount || 0),
      0,
    );

    const totalSupplierReturn = supplier.supplier_returns
      .filter((item) => item.status !== "CANCELLED")
      .reduce((sum, item) => sum + Number(item.total_return || 0), 0);

    res.json({
      supplier: {
        id: supplier.id,
        supplier_name: supplier.supplier_name,
        phone: supplier.phone,
        address: supplier.address,
      },
      summary: {
        total_purchase: totalPurchase,
        total_paid: totalPaid,
        total_remaining: totalRemaining,
        total_supplier_return: totalSupplierReturn,
      },
      purchases: supplier.purchases,
      supplier_returns: supplier.supplier_returns,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch supplier debt detail",
    });
  }
};

export const updatePurchase = async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const id = Number(req.params.id);
    const {
      supplier_id,
      supplier_invoice,
      invoice_mode,
      purchase_date,
      terms_days,
      due_date,
      notes,
      paid_amount,
      payment_method,
      cash_source,
      tax_mode,
      tax_rate,
      tax_base_amount,
      tax_amount,
      rounding_adjustment,
      tax_cost_mode,
      items,
    } = req.body;

    const result = await prisma.$transaction(async (tx) => {
      if (!supplier_id) throw new Error("Supplier is required");
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error("Purchase items are required");
      }

      const purchase = await tx.purchases.findUnique({
        where: { id },
        include: {
          purchase_payments: true,
          supplier_return_credits: true,
          stock_batches: true,
          purchase_items: true,
        },
      });

      if (!purchase) throw new Error("Purchase not found");
      const supplierId = Number(supplier_id);
      if (!Number.isSafeInteger(supplierId) || supplierId <= 0) throw new Error("Supplier tidak valid");
      const requestedMode = parseSupplierInvoiceMode(invoice_mode);
      const wasAuto = (purchase as typeof purchase & { invoice_origin?: string }).invoice_origin === "AUTO";
      const cleanSupplierInvoice = wasAuto
        ? normalizeSupplierInvoice(purchase.supplier_invoice)
        : normalizeSupplierInvoice(supplier_invoice);
      if (wasAuto) {
        // Nomor otomatis adalah identitas stabil: tak bisa dialihkan ke supplier lain.
        if (supplierId !== purchase.supplier_id ||
            (supplier_invoice && String(supplier_invoice).trim() !== cleanSupplierInvoice)) {
          throw new Error("Nomor otomatis tidak dapat diganti atau dipindahkan ke supplier lain");
        }
      } else if (requestedMode !== "MANUAL") {
        throw new Error("Nomor nota lama tidak bisa diubah menjadi AUTO saat edit");
      }
      // Cek duplikat SEBELUM menghapus ulang batch / pembayaran pembelian.
      const invoiceKeyUnchanged = supplierId === purchase.supplier_id &&
        String(purchase.supplier_invoice || "").trim().toLowerCase() === cleanSupplierInvoice.toLowerCase();
      if (!invoiceKeyUnchanged) {
        await assertSupplierInvoiceAvailable(tx, supplierId, cleanSupplierInvoice, purchase.id);
      }
      if (purchase.payment_status === "VOID") {
        throw new Error("Purchase VOID tidak bisa diedit");
      }
      if (Number(purchase.remaining_amount || 0) <= 0) {
        throw new Error("Purchase yang sudah lunas tidak dapat diedit");
      }

      const nonInitialPayments = purchase.purchase_payments.filter(
        (payment) => payment.notes !== "Initial Payment",
      );
      if (nonInitialPayments.length > 0) {
        throw new Error(
          "Purchase tidak bisa diedit karena sudah ada pembayaran lanjutan",
        );
      }
      if (purchase.supplier_return_credits.length > 0) {
        throw new Error(
          "Purchase tidak bisa diedit karena sudah memiliki potongan retur supplier",
        );
      }

      const purchaseBatchIds = purchase.stock_batches.map((batch) => batch.id);
      const purchaseItemIds = purchase.purchase_items.map((item) => item.id);
      const usedBySupplierReturn =
        purchaseBatchIds.length > 0 || purchaseItemIds.length > 0
          ? await tx.supplier_return_batches.findFirst({
              where: {
                supplier_return_items: {
                  supplier_returns: {
                    status: {
                      not: "CANCELLED",
                    },
                  },
                },
                OR: [
                  ...(purchaseBatchIds.length > 0
                    ? [{ stock_batch_id: { in: purchaseBatchIds } }]
                    : []),
                  ...(purchaseItemIds.length > 0
                    ? [{ purchase_item_id: { in: purchaseItemIds } }]
                    : []),
                ],
              },
            })
          : null;

      if (usedBySupplierReturn) {
        throw new Error(
          "Purchase tidak bisa diedit karena masih memiliki retur supplier aktif",
        );
      }

      for (const batch of purchase.stock_batches) {
        if (Number(batch.qty_remaining || 0) !== Number(batch.qty_in || 0)) {
          throw new Error(
            "Purchase tidak bisa diedit karena sebagian stok batch sudah terjual / digunakan",
          );
        }
      }

      const preparedLines = await preparePurchaseLines(tx, items);

      for (const batch of purchase.stock_batches) {
        const qty = Number(batch.qty_in || 0);
        const product = await tx.products.findUnique({
          where: { id: batch.product_id },
        });

        if (!product) throw new Error("Product not found");

        const beforeStock = Number(product.stock || 0);
        const afterStock = beforeStock - qty;
        if (afterStock < 0) {
          throw new Error("Stok produk tidak cukup untuk mengedit pembelian");
        }

        await tx.products.update({
          where: { id: batch.product_id },
          data: { stock: afterStock },
        });

        await tx.stock_movements.create({
          data: {
            product_id: batch.product_id,
            user_id: user?.id || null,
            reference_type: "PURCHASE_EDIT_REVERSE",
            reference_id: purchase.id,
            movement_type: "OUT",
            qty,
            before_stock: beforeStock,
            after_stock: afterStock,
            notes: `Reset stok edit ${compactInvoice(purchase.supplier_invoice)}`,
          },
        });
      }

      await tx.stock_batches.deleteMany({
        where: { purchase_id: purchase.id },
      });
      await tx.purchase_items.deleteMany({
        where: { purchase_id: purchase.id },
      });
      await tx.purchase_payments.deleteMany({
        where: { purchase_id: purchase.id },
      });

      const subtotal = roundMoney(
        preparedLines.reduce((sum, line) => sum + line.invoice_total, 0),
      );
      const tax = calculatePurchaseTax({
        subtotal,
        taxMode: tax_mode,
        taxRate: tax_rate,
        taxBaseAmount: tax_base_amount,
        taxAmount: tax_amount,
        roundingAdjustment: rounding_adjustment,
        taxCostMode: tax_cost_mode,
      });
      const lines = rebalancePurchaseLinesForInventory(
        preparedLines,
        tax.inventoryCostTotal,
      );
      const grandTotal = tax.grandTotal;
      const paid = Math.max(Number(paid_amount || 0), 0);
      const finalPaid = Math.min(paid, grandTotal);
      const remainingAmount = roundMoney(grandTotal - finalPaid);

      let paymentStatus = "UNPAID";
      if (finalPaid >= grandTotal) paymentStatus = "PAID";
      else if (finalPaid > 0) paymentStatus = "PARTIAL";

      let finalDueDate: Date | null = null;
      if (due_date) {
        finalDueDate = new Date(due_date);
      } else if (terms_days) {
        finalDueDate = new Date();
        finalDueDate.setDate(finalDueDate.getDate() + Number(terms_days));
      }

      const parsedPurchaseDate = parsePurchaseDate(purchase_date);

      await tx.purchases.update({
        where: { id: purchase.id },
        data: {
          supplier_id: supplierId,
          supplier_invoice: cleanSupplierInvoice,
          subtotal,
          tax_mode: tax.mode,
          tax_base_amount: tax.taxBaseAmount,
          tax_rate: tax.taxRate,
          tax_amount: tax.taxAmount,
          rounding_adjustment: tax.roundingAdjustment,
          tax_cost_mode: tax.costMode,
          grand_total: grandTotal,
          paid_amount: finalPaid,
          remaining_amount: remainingAmount,
          payment_status: paymentStatus,
          terms_days: terms_days ? Number(terms_days) : null,
          due_date: finalDueDate,
          notes: notes || null,
          ...(parsedPurchaseDate ? { created_at: parsedPurchaseDate } : {}),
        } as unknown as Prisma.purchasesUncheckedUpdateInput,
      });

      await receivePurchaseLines(tx, {
        purchaseId: purchase.id,
        supplierId,
        userId: user?.id || null,
        supplierInvoice: cleanSupplierInvoice,
        referenceType: "PURCHASE_EDIT",
        lines,
      });

      await recordInitialPurchasePayment(tx, {
        purchaseId: purchase.id,
        supplierInvoice: cleanSupplierInvoice,
        amount: finalPaid,
        paymentMethod: payment_method,
        cashSource: cash_source,
        notes: "Initial Payment",
        userId: user?.id || null,
      });

      await createActivityLog({
        user_id: user?.id || null,
        action: "UPDATE_PURCHASE",
        description: `Mengedit pembelian supplier invoice ${cleanSupplierInvoice}`,
        reference_type: "PURCHASE",
        reference_id: purchase.id,
      });

      return tx.purchases.findUnique({
        where: { id: purchase.id },
        include: purchaseDetailInclude,
      });
    });

    res.json(result);
  } catch (error) {
    console.error(error);
    if (isSupplierInvoiceDuplicateDatabaseError(error)) {
      return res.status(409).json({ message: error instanceof Error ? error.message : "Nomor nota supplier sudah digunakan" });
    }
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to update purchase",
    });
  }
};
