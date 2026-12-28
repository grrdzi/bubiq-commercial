/**
 * Bubiq Commercial M2B2-3B1: presentation-only receipt drafts.
 * NO data persistence, stock changes, payment calculations, or markup fields.
 * The source lines MUST be canonical lines obtained from a server-verified
 * sale quote. Never build an API receipt_order from raw cart indexes: the
 * backend may expand a cart item into several component sale lines.
 */
export type CanonicalReceiptLine = Readonly<{
  id: string;
  name: string;
  unitName?: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  kind: "PRODUCT" | "SERVICE";
  sourceRole?: "MAIN" | "COMPONENT";
}>;

export type CanonicalReceiptDraft = Readonly<{
  orderedIds: readonly string[];
  sourceSignature: string;
}>;

export class ReceiptPresentationError extends Error {
  readonly code = "RECEIPT_PRESENTATION_INVALID";
  constructor(message: string) {
    super(message);
    this.name = "ReceiptPresentationError";
  }
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ReceiptPresentationError(message);
}

export function assertCanonicalSource(lines: readonly CanonicalReceiptLine[]): void {
  ensure(Array.isArray(lines) && lines.length > 0 && lines.length <= 1000,
    "Baris nota canonical wajib tersedia (1–1000 baris).");
  const seen = new Set<string>();
  for (const line of lines) {
    ensure(!!line && typeof line === "object", "Baris nota tidak valid.");
    ensure(typeof line.id === "string" && /^SALE_LINE_\d+$/.test(line.id),
      "ID item belum berasal dari transaksi canonical.");
    ensure(!seen.has(line.id), "ID item nota duplikat.");
    seen.add(line.id);
    ensure(typeof line.name === "string" && line.name.trim().length > 0 && line.name.length <= 255,
      "Nama item tidak valid.");
    ensure(Number.isFinite(line.quantity) && line.quantity > 0,
      "Jumlah item tidak valid.");
    ensure(Number.isFinite(line.unitPrice) && line.unitPrice >= 0 &&
      Number.isFinite(line.total) && line.total >= 0,
      "Nominal item tidak valid.");
    ensure(line.kind === "PRODUCT" || line.kind === "SERVICE",
      "Jenis item tidak dikenal.");
  }
}

/** Matches the *entire* canonical source, including Qty and financial changes. */
export function canonicalReceiptSignature(lines: readonly CanonicalReceiptLine[]): string {
  assertCanonicalSource(lines);
  return JSON.stringify(lines.map((line) => [
    line.id, line.name, line.unitName ?? null,
    line.quantity, line.unitPrice, line.total, line.kind,
    line.sourceRole ?? "MAIN",
  ]));
}

export function normalizeCanonicalReceiptOrder(
  lines: readonly CanonicalReceiptLine[],
  requested?: readonly string[] | null,
): string[] {
  assertCanonicalSource(lines);
  const source = lines.map((line) => line.id);
  if (requested === undefined || requested === null) return source;
  ensure(Array.isArray(requested) && requested.length === source.length,
    "Semua item transaksi wajib dicetak tepat satu kali.");
  const legal = new Set(source);
  const seen = new Set<string>();
  for (const id of requested) {
    ensure(typeof id === "string" && legal.has(id), "Item asing ditemukan di draft nota.");
    ensure(!seen.has(id), "Draft nota mengandung baris duplikat.");
    seen.add(id);
  }
  return [...requested];
}

export function buildCanonicalReceiptDraft(
  lines: readonly CanonicalReceiptLine[],
  order: readonly string[],
): CanonicalReceiptDraft {
  return {
    orderedIds: normalizeCanonicalReceiptOrder(lines, order),
    sourceSignature: canonicalReceiptSignature(lines),
  };
}

export function isCanonicalReceiptDraftCurrent(
  draft: CanonicalReceiptDraft | null | undefined,
  lines: readonly CanonicalReceiptLine[],
): boolean {
  if (!draft) return false;
  try {
    if (draft.sourceSignature !== canonicalReceiptSignature(lines)) return false;
    normalizeCanonicalReceiptOrder(lines, draft.orderedIds);
    return true;
  } catch {
    return false;
  }
}

export function getCanonicalReceiptDisplayLines(
  lines: readonly CanonicalReceiptLine[],
  order: readonly string[] | null | undefined,
): CanonicalReceiptLine[] {
  const ids = normalizeCanonicalReceiptOrder(lines, order);
  const byId = new Map(lines.map((line) => [line.id, line]));
  return ids.map((id) => {
    const source = byId.get(id);
    if (!source) throw new ReceiptPresentationError("Baris nota tidak ditemukan.");
    return { ...source }; // clone for view; amounts never editable in draft
  });
}

/** Pure reorder function: no mutation of the input and no monetary fields. */
export function moveCanonicalReceiptLine(
  lines: readonly CanonicalReceiptLine[],
  order: readonly string[],
  id: string,
  direction: -1 | 1,
): string[] {
  const next = normalizeCanonicalReceiptOrder(lines, order);
  const current = next.indexOf(id);
  ensure(current !== -1, "Item nota tidak ditemukan.");
  const target = current + direction;
  if (target < 0 || target >= next.length) return next;
  [next[current], next[target]] = [next[target], next[current]];
  return next;
}

/** Persisted Commercial snapshots are an order, never an alternate price list.
 * Match every active CANONICAL/ACTUAL row exactly once to its current sale item.
 * Legacy display-only rows, unknown rows, stale or incomplete snapshots fall
 * back to the ordinary actual receipt. No monetary values are mutated here.
 */
type StoredReceiptNumber = number | string | null | undefined;
type StoredReceiptSaleItem = {
  id?: StoredReceiptNumber;
  product_id?: StoredReceiptNumber;
  product_unit_id?: StoredReceiptNumber;
  qty?: StoredReceiptNumber;
  unit_price?: StoredReceiptNumber;
  total_price?: StoredReceiptNumber;
};
type StoredReceiptSnapshot = {
  id?: StoredReceiptNumber;
  source_sale_item_id?: StoredReceiptNumber;
  product_id?: StoredReceiptNumber;
  product_unit_id?: StoredReceiptNumber;
  qty?: StoredReceiptNumber;
  unit_price?: StoredReceiptNumber;
  total_price?: StoredReceiptNumber;
  name_snapshot?: string | null;
  unit_name_snapshot?: string | null;
  item_type_snapshot?: string | null;
  source_type?: string | null;
  charge_mode?: string | null;
  is_active?: boolean | null;
  sort_order?: StoredReceiptNumber;
};
type StoredCanonicalReceiptLine = {
  id: number;
  name: string;
  unitName?: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  discount: number;
  kind: "PRODUCT" | "SERVICE";
};

function storedNonNegative(value: StoredReceiptNumber): number | null {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function storedPositiveId(value: StoredReceiptNumber): number | null {
  const n = storedNonNegative(value);
  return n !== null && Number.isSafeInteger(n) && n > 0 ? n : null;
}
function sameStoredMoney(a: number, b: number): boolean {
  return Math.round(a * 100) === Math.round(b * 100);
}

export function getStoredCanonicalReceiptLines(
  snapshots: readonly StoredReceiptSnapshot[] | null | undefined,
  items: readonly StoredReceiptSaleItem[] | null | undefined,
  subtotal: StoredReceiptNumber,
  invoiceDiscount: StoredReceiptNumber,
  revenue: StoredReceiptNumber,
): StoredCanonicalReceiptLine[] | null {
  if (!Array.isArray(snapshots) || !Array.isArray(items) || !items.length) return null;
  if (snapshots.some(row => !row) || items.some(item => !item)) return null;
  // Only active, explicitly canonical rows may drive the saved receipt order.
  // Genuine pass-through rows are handled by the existing separate normal path.
  const rows = (snapshots as readonly StoredReceiptSnapshot[]).filter(row =>
    row.is_active === true && row.charge_mode !== "PASS_THROUGH");
  if (rows.some(row => row.source_type !== "CANONICAL" || row.charge_mode !== "ACTUAL")) return null;
  const byId = new Map<number, StoredReceiptSaleItem>();
  const allIds = new Set<number>();
  for (const item of items as readonly StoredReceiptSaleItem[]) {
    const id = storedPositiveId(item.id);
    const qty = storedNonNegative(item.qty);
    const total = storedNonNegative(item.total_price);
    if (id === null || allIds.has(id) || qty === null || total === null) return null;
    allIds.add(id);
    // Fully converted/returned source rows remain in history with zero qty
    // and value. Only live rows can match an active canonical snapshot.
    if (qty === 0 && total === 0) continue;
    if (qty <= 0) return null;
    byId.set(id, item);
  }
  if (rows.length !== byId.size) return null;
  const seen = new Set<number>();
  const orders = new Set<number>();
  const result: { order: number; line: StoredCanonicalReceiptLine }[] = [];
  for (const row of rows) {
    const sourceId = storedPositiveId(row.source_sale_item_id);
    const order = storedNonNegative(row.sort_order);
    if (sourceId === null || seen.has(sourceId) || order === null ||
      !Number.isSafeInteger(order) || orders.has(order)) return null;
    const item = byId.get(sourceId);
    if (!item || storedPositiveId(row.product_id) === null ||
      storedPositiveId(row.product_id) !== storedPositiveId(item.product_id)) return null;
    const rowUnit = row.product_unit_id == null ? null : storedPositiveId(row.product_unit_id);
    const itemUnit = item.product_unit_id == null ? null : storedPositiveId(item.product_unit_id);
    if ((row.product_unit_id != null && rowUnit === null) ||
      (item.product_unit_id != null && itemUnit === null) || rowUnit !== itemUnit) return null;
    const qty = storedNonNegative(row.qty);
    const price = storedNonNegative(row.unit_price);
    const total = storedNonNegative(row.total_price);
    const itemQty = storedNonNegative(item.qty);
    const itemPrice = storedNonNegative(item.unit_price);
    const itemTotal = storedNonNegative(item.total_price);
    if (qty === null || qty <= 0 || price === null || total === null ||
      itemQty === null || qty !== itemQty || itemPrice === null || itemTotal === null ||
      !sameStoredMoney(price, itemPrice) || !sameStoredMoney(total, itemTotal) ||
      !row.name_snapshot || !row.name_snapshot.trim() ||
      (row.item_type_snapshot !== "PRODUCT" && row.item_type_snapshot !== "SERVICE")) return null;
    seen.add(sourceId);
    orders.add(order);
    result.push({ order, line: {
      id: sourceId, name: row.name_snapshot, unitName: row.unit_name_snapshot,
      quantity: qty, unitPrice: itemPrice, total: itemTotal,
      discount: Math.max(0, qty * itemPrice - itemTotal), kind: row.item_type_snapshot,
    }});
  }
  const sum = result.reduce((value, row) => value + row.line.total, 0);
  const actualSubtotal = storedNonNegative(subtotal);
  const actualDiscount = storedNonNegative(invoiceDiscount ?? 0);
  const actualRevenue = storedNonNegative(revenue);
  if (actualSubtotal === null || actualDiscount === null || actualRevenue === null ||
    !sameStoredMoney(sum, actualSubtotal) ||
    !sameStoredMoney(sum - actualDiscount, actualRevenue)) return null;
  return result.sort((a, b) => a.order - b.order).map(row => row.line);
}
