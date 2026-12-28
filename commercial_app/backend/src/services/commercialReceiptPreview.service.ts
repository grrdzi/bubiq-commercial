/**
 * Bubiq Commercial M2B2-3B2A — read-only canonical receipt preview.
 * Mirrors the sale-line expansion in createSale.service.ts for MAIN and
 * COMPONENT rows. No stock updates, HPP access, database writes or invoice
 * generation. Checkout still revalidates in createSaleWithBusinessRules.
 *
 * This is an additive preflight service, NOT YET connected to POSPage.
 * Receipt order persistence/fingerprint validation arrives with M2B2-3B2B.
 */
import { createHash } from "node:crypto";
import {
  computeCommercialQuote,
  CommercialSaleContractError,
  type CanonicalCommercialQuote,
} from "./commercialSaleContract.service";
import { assertNoLegacyMarkupPayload } from "./commercialInputPolicy.service";
import {
  resolveComponentBaseUnit,
  resolveComponentRulesForProduct,
  resolveSelectedComponentRules,
} from "./componentRule.service";

type ReceiptPreviewProduct = {
  id: number;
  name: string;
  is_active: boolean | null;
  item_type: string | null;
  track_stock: boolean | null;
};

type ReceiptPreviewUnit = {
  id: number;
  product_id: number;
  unit_name: string;
  conversion_qty: unknown;
};

export type ReadOnlyReceiptLine = {
  id: string;
  name: string;
  unitName: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  kind: "PRODUCT" | "SERVICE";
  sourceRole: "MAIN" | "COMPONENT";
  productId: number;
  productUnitId: number;
  parentLineId: string | null;
  componentPrintMode: string | null;
};

export type ReadOnlyReceiptQuote = {
  lines: ReadOnlyReceiptLine[];
  storeSubtotal: number;
  invoiceDiscount: number;
  billableTotal: number;
  /** Informational preflight fingerprint; commit validation is M2B2-3B2B. */
  quoteFingerprint: string;
};

function invalid(message: string): never {
  throw new CommercialSaleContractError(message);
}

function asPositiveId(value: unknown, label: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) invalid(`${label} tidak valid.`);
  return id;
}

function asFiniteMoney(value: unknown, label: string): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 9999999999.99) {
    invalid(`${label} tidak valid.`);
  }
  return n;
}

/**
 * Accepts a strictly read-only client interface for unit testing.
 * The production caller passes Prisma; only findUnique/findFirst/findMany
 * methods from existing component rules are used.
 */
export async function previewCommercialReceiptQuote(
  client: any,
  body: Record<string, unknown> | null | undefined,
): Promise<ReadOnlyReceiptQuote> {
  assertNoLegacyMarkupPayload(body);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    invalid("Payload preview nota harus berupa objek.");
  }
  if (body.print_items !== undefined && body.print_items !== null) {
    invalid("Format print_items lama tidak tersedia di Commercial.");
  }
  if (body.receipt_order !== undefined) {
    invalid("Urutan nota hanya boleh dikirim saat menyimpan transaksi, bukan saat preview.");
  }
  const items = body.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) {
    invalid("Preview membutuhkan 1–500 item Cart.");
  }

  type Prepared = {
    name: string;
    unitName: string | null;
    qty: number;
    unitPrice: number;
    discount: number;
    kind: "PRODUCT" | "SERVICE";
    sourceRole: "MAIN" | "COMPONENT";
    productId: number;
    productUnitId: number;
    parentLineId: string | null;
    componentPrintMode: string | null;
  };
  const expanded: Prepared[] = [];

  for (const [index, untrusted] of items.entries()) {
    if (!untrusted || typeof untrusted !== "object" || Array.isArray(untrusted)) {
      invalid(`Item ${index + 1} tidak valid.`);
    }
    const row = untrusted as Record<string, unknown>;
    const id = asPositiveId(row.product_id, `ID produk ${index + 1}`);
    const product = await client.products.findUnique({ where: { id } }) as ReceiptPreviewProduct | null;
    if (!product || product.is_active === false) {
      invalid(`Produk ${index + 1} tidak ditemukan atau nonaktif.`);
    }
    const service = String(product.item_type ?? "STOCK").toUpperCase() === "SERVICE" ||
      product.track_stock === false;
    const requestedUnit = String(row.unit_name ?? "").trim();
    const unit = await client.product_units.findFirst({
      where: { product_id: id, unit_name: requestedUnit, is_sellable: true },
    }) as ReceiptPreviewUnit | null;
    if (!unit) invalid(`Satuan produk ${product.name} tidak dapat dijual.`);

    // Match the current createSale.service.ts behavior, including service qty=1.
    const qty = service ? 1 : Number(row.qty ?? 0);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6 ||
        !Number.isFinite(Number(unit.conversion_qty)) || Number(unit.conversion_qty) <= 0) {
      invalid(`Qty atau konversi ${product.name} tidak valid.`);
    }
    const unitPrice = asFiniteMoney(row.unit_price, `Harga ${product.name}`);
    const discount = asFiniteMoney(row.discount, `Diskon ${product.name}`);
    const mainLineId = `SALE_LINE_${expanded.length}`;
    expanded.push({
      name: product.name,
      unitName: unit.unit_name,
      qty,
      unitPrice,
      discount,
      kind: service ? "SERVICE" : "PRODUCT",
      sourceRole: "MAIN",
      productId: id,
      productUnitId: unit.id,
      parentLineId: null,
      componentPrintMode: null,
    });

    // The same resolver/selection policy is used in createSale.service.ts.
    const componentRules = service ? [] : await resolveComponentRulesForProduct(client, id);
    const selected = resolveSelectedComponentRules({
      rules: componentRules,
      selections: row.component_selections,
      legacyIncludeComponent: row.include_component,
      legacyProductComponentId: row.product_component_id,
    });
    for (const component of selected) {
      const componentProduct = component.component_product;
      if (!componentProduct || componentProduct.is_active === false) {
        invalid(`Komponen untuk ${product.name} tidak aktif.`);
      }
      const componentUnit = resolveComponentBaseUnit(component);
      if (!componentUnit) invalid(`Satuan komponen untuk ${product.name} tidak tersedia.`);
      const componentQty = qty * Number(component.quantity || 1);
      if (!Number.isFinite(componentQty) || componentQty <= 0 || componentQty > 1e6 ||
          !Number.isFinite(Number(componentUnit.conversion_qty)) ||
          Number(componentUnit.conversion_qty) <= 0) {
        invalid(`Jumlah komponen ${componentProduct.name} tidak valid.`);
      }
      expanded.push({
        name: component.print_label || componentProduct.name,
        unitName: componentUnit.unit_name,
        qty: componentQty,
        unitPrice: asFiniteMoney(component.selected_unit_price, `Harga komponen ${componentProduct.name}`),
        discount: 0,
        kind: "PRODUCT",
        sourceRole: "COMPONENT",
        productId: asPositiveId(componentProduct.id, "ID komponen"),
        productUnitId: asPositiveId(componentUnit.id, "ID satuan komponen"),
        parentLineId: mainLineId,
        componentPrintMode: component.print_mode,
      });
    }
  }
  if (expanded.length > 1000) invalid("Preview nota maksimal 1000 baris transaksi.");

  const invoiceDiscount = asFiniteMoney(body.discount, "Diskon nota");
  const quote: CanonicalCommercialQuote = computeCommercialQuote({
    lines: expanded.map((row, index) => ({
      id: `SALE_LINE_${index}`,
      kind: row.kind === "SERVICE" ? "STORE_SERVICE" : "PRODUCT",
      description: `Product ${row.productId}`,
      quantity: row.qty,
      unitPrice: row.unitPrice,
      discount: row.discount,
    })),
    invoiceDiscount,
  });
  const lines: ReadOnlyReceiptLine[] = expanded.map((row, index) => ({
    id: `SALE_LINE_${index}`,
    name: row.name,
    unitName: row.unitName,
    quantity: quote.lines[index].quantity,
    unitPrice: quote.lines[index].unitPrice,
    total: quote.lines[index].total,
    kind: row.kind,
    sourceRole: row.sourceRole,
    productId: row.productId,
    productUnitId: row.productUnitId,
    parentLineId: row.parentLineId,
    componentPrintMode: row.componentPrintMode,
  }));
  // Sensitive cost/HPP fields are never read or emitted.
  const quoteFingerprint = createHash("sha256")
    .update(JSON.stringify({ lines, invoiceDiscount: quote.invoiceDiscount }))
    .digest("hex");
  return {
    lines,
    storeSubtotal: quote.storeSubtotal,
    invoiceDiscount: quote.invoiceDiscount,
    billableTotal: quote.billableTotal,
    quoteFingerprint,
  };
}
