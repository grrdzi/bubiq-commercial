/**
 * M2B2-3A: Bubiq Commercial presentation-only receipt order.
 * The receipt carries no financially editable values. Product names/prices,
 * quantities, line discounts and totals are sourced from immutable sale lines.
 * NOT a pass-through or new-service creation API.
 */
import {
  assertCanonicalReceiptRows,
  CommercialSaleContractError,
  moneyToCents,
  type CanonicalCommercialQuote,
} from "./commercialSaleContract.service";

export type CanonicalReceiptItemSource = {
  id: string;
  sourceSaleItemId: number;
  productId: number;
  productUnitId: number | null;
  name: string;
  unitName: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  kind: "PRODUCT" | "SERVICE";
};

function fail(message: string): never {
  throw new CommercialSaleContractError(message);
}

/** Null means normal receipt, untouched. Empty array is not a valid order. */
export function validateCommercialReceiptOrder(input: {
  rawOrder: unknown;
  quote: CanonicalCommercialQuote;
  userRole?: string | null;
}): string[] | null {
  const raw = input.rawOrder;
  if (raw === undefined || raw === null) return null;
  if (String(input.userRole || "").trim().toUpperCase() !== "OWNER") {
    fail("Hanya OWNER yang boleh mengatur urutan nota.");
  }
  if (!Array.isArray(raw) || raw.length !== input.quote.lines.length ||
      raw.length < 1 || raw.length > 1000) {
    fail("Urutan nota wajib memuat semua baris transaksi tepat satu kali.");
  }
  // Strings only: objects containing alternative amounts/labels are rejected.
  if (!raw.every(x => typeof x === "string" && /^SALE_LINE_\d+$/.test(x))) {
    fail("Urutan nota hanya boleh berisi ID baris transaksi.");
  }
  const order = raw as string[];
  assertCanonicalReceiptRows(input.quote,
    order.map(sourceLineId => ({ sourceLineId })));
  return [...order];
}

/** Rebuilds snapshots from canonical sale lines; rejects any divergence. */
export function buildCommercialReceiptSnapshot(input: {
  quote: CanonicalCommercialQuote;
  orderedIds: string[];
  sourceLines: CanonicalReceiptItemSource[];
}): CanonicalReceiptItemSource[] {
  const { quote, orderedIds, sourceLines } = input;
  if (sourceLines.length !== quote.lines.length) {
    fail("Snapshot nota harus mewakili seluruh item transaksi.");
  }
  assertCanonicalReceiptRows(quote,
    orderedIds.map(sourceLineId => ({ sourceLineId })));
  const byId = new Map<string, CanonicalReceiptItemSource>();
  const canonicalById = new Map(quote.lines.map(line => [line.id, line]));
  for (const source of sourceLines) {
    if (byId.has(source.id)) fail("Item nota memiliki ID ganda.");
    const canonical = canonicalById.get(source.id);
    if (!canonical) fail("Item nota tidak terdaftar dalam transaksi.");
    if (canonical.kind === "PASS_THROUGH") fail("Titipan pihak ketiga belum memiliki ledger kewajiban yang aktif.");
    if (!Number.isInteger(source.sourceSaleItemId) || source.sourceSaleItemId <= 0 ||
        !Number.isInteger(source.productId) || source.productId <= 0 ||
        !source.name.trim() || source.name.length > 255 ||
        (source.unitName != null && source.unitName.length > 50)) {
      fail("Identitas sumber nota tidak valid.");
    }
    if (source.quantity !== canonical.quantity ||
        moneyToCents(source.unitPrice) !== moneyToCents(canonical.unitPrice) ||
        moneyToCents(source.total) !== moneyToCents(canonical.total)) {
      fail("Nominal/qty nota harus sama persis dengan transaksi.");
    }
    if ((canonical.kind === "STORE_SERVICE") !== (source.kind === "SERVICE")) {
      fail("Jenis jasa/produk nota tidak sesuai transaksi.");
    }
    byId.set(source.id, source);
  }
  return orderedIds.map(id => {
    const source = byId.get(id);
    if (!source) fail("Item nota hilang atau tidak dikenali.");
    return { ...source };
  });
}
