import { Prisma } from "@prisma/client";

export type SupplierInvoiceMode = "MANUAL" | "AUTO";

export class SupplierInvoiceConflict extends Error {
  readonly status = 409;
  constructor(readonly purchaseId: number | null) {
    super(purchaseId
      ? `Nomor nota sudah dipakai pada pembelian #${purchaseId} untuk supplier ini. Buka nota lama atau gunakan nomor lain.`
      : "Nomor nota supplier sudah digunakan. Periksa riwayat pembelian.");
    this.name = "SupplierInvoiceConflict";
  }
}

export function parseSupplierInvoiceMode(value: unknown): SupplierInvoiceMode {
  if (value == null || value === "") return "MANUAL"; // kompatibilitas API lama
  if (value === "AUTO" || value === "MANUAL") return value;
  throw new Error("Jenis nomor nota tidak dikenal (MANUAL / AUTO)");
}

function supplierCompanyCode(name: string): string {
  const words = String(name).normalize("NFKD").toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/)
    .filter((word) => word.length > 0);
  const stopwords = new Set(["PT", "CV", "UD", "PD", "TOKO", "TB", "TBK", "CO", "LTD"]);
  const useful = words.filter((word) => !stopwords.has(word));
  const relevant = useful.length ? useful : words;
  const initials = relevant.slice(0, 4).map((word) => word[0]).join("");
  return (initials.length >= 2 ? initials : (relevant[0] || "SUP").slice(0, 4)).slice(0, 4) || "SUP";
}

export function makeSupplierInvoiceCode(name: string, supplierId: number): string {
  // S + supplier ID membuat kode stabil & unik, sekalipun dua nama supplier berinisial sama.
  return `${supplierCompanyCode(name)}-S${String(supplierId).padStart(4, "0")}`;
}

export function yearForInvoice(purchaseDate: unknown): number {
  if (purchaseDate == null || purchaseDate === "") {
    return Number(new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta", year: "numeric",
    }).format(new Date()));
  }
  const str = String(purchaseDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new Error("Tanggal pembelian harus berformat YYYY-MM-DD");
  }
  const date = new Date(`${str}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== str) {
    throw new Error("Tanggal pembelian tidak valid");
  }
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2200) throw new Error("Tahun pembelian tidak valid");
  return year;
}

export function normalizeSupplierInvoice(value: unknown): string {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new Error("Nomor nota supplier wajib diisi");
  if (normalized.length > 100) throw new Error("Nomor nota supplier maksimal 100 karakter");
  return normalized;
}

async function existingInvoice(
  tx: Prisma.TransactionClient, supplierId: number, invoice: string, excludeId?: number,
) {
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM purchases
    WHERE supplier_id = ${supplierId}
      AND LOWER(BTRIM(supplier_invoice)) = LOWER(BTRIM(${invoice}))
      AND id <> ${excludeId ?? -1}
    ORDER BY id ASC LIMIT 1
  `;
  return rows[0]?.id ?? null;
}

async function lockSupplier(tx: Prisma.TransactionClient, supplierId: number) {
  // Row lock mencegah dua transaksi memberikan nomor yang sama secara bersamaan.
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM suppliers WHERE id = ${supplierId} FOR UPDATE
  `;
  if (!rows.length) throw new Error("Supplier tidak ditemukan");
}

export async function assertSupplierInvoiceAvailable(
  tx: Prisma.TransactionClient, supplierId: number, invoice: string, excludeId?: number,
) {
  await lockSupplier(tx, supplierId);
  const existing = await existingInvoice(tx, supplierId, invoice, excludeId);
  if (existing !== null) throw new SupplierInvoiceConflict(existing);
}

export async function reserveAutoSupplierInvoice(
  tx: Prisma.TransactionClient, supplierId: number, year: number,
): Promise<string> {
  await lockSupplier(tx, supplierId);
  const suppliers = await tx.$queryRaw<Array<{ supplier_name: string; invoice_code: string | null }>>`
    SELECT supplier_name, invoice_code FROM suppliers WHERE id = ${supplierId}
  `;
  const supplier = suppliers[0];
  if (!supplier) throw new Error("Supplier tidak ditemukan");

  let code = supplier.invoice_code;
  if (!code) {
    code = makeSupplierInvoiceCode(supplier.supplier_name, supplierId);
    await tx.$executeRaw`UPDATE suppliers SET invoice_code = ${code} WHERE id = ${supplierId} AND invoice_code IS NULL`;
  }

  // Counter diserialisasi oleh kunci baris supplier dan upsert atomik.
  for (let tries = 0; tries < 100; tries++) {
    const counters = await tx.$queryRaw<Array<{ last_number: number }>>`
      INSERT INTO supplier_invoice_counters (supplier_id, fiscal_year, last_number)
      VALUES (${supplierId}, ${year}, 1)
      ON CONFLICT (supplier_id, fiscal_year)
      DO UPDATE SET last_number = supplier_invoice_counters.last_number + 1
      RETURNING last_number
    `;
    const invoice = `${code}-${year}-${String(counters[0].last_number).padStart(4, "0")}`;
    if (invoice.length > 100) throw new Error("Nomor otomatis terlalu panjang");
    if (!await existingInvoice(tx, supplierId, invoice)) return invoice;
  }
  throw new Error("Nomor nota otomatis tidak dapat dialokasikan; periksa riwayat nomor supplier");
}

export async function prepareNewSupplierInvoice(
  tx: Prisma.TransactionClient,
  args: { supplierId: number; mode: SupplierInvoiceMode; manualInvoice: unknown; purchaseDate: unknown },
): Promise<string> {
  if (args.mode === "AUTO") {
    return reserveAutoSupplierInvoice(tx, args.supplierId, yearForInvoice(args.purchaseDate));
  }
  const invoice = normalizeSupplierInvoice(args.manualInvoice);
  await assertSupplierInvoiceAvailable(tx, args.supplierId, invoice);
  return invoice;
}

export function isSupplierInvoiceDuplicateDatabaseError(error: unknown): boolean {
  if (error instanceof SupplierInvoiceConflict) return true;
  const err = error as { message?: string; code?: string } | null;
  return Boolean(err && (
    err.message?.includes("SUPPLIER_INVOICE_DUPLICATE") ||
    err.message?.includes("bubiq_supplier_invoice_guard")
  ));
}

export async function previewAutoSupplierInvoice(
  tx: Prisma.TransactionClient, supplierId: number, year: number,
) {
  const suppliers = await tx.$queryRaw<Array<{ supplier_name: string; invoice_code: string | null }>>`
    SELECT supplier_name, invoice_code FROM suppliers WHERE id = ${supplierId}
  `;
  const supplier = suppliers[0];
  if (!supplier) throw new Error("Supplier tidak ditemukan");
  const code = supplier.invoice_code || makeSupplierInvoiceCode(supplier.supplier_name, supplierId);
  const counters = await tx.$queryRaw<Array<{ last_number: number }>>`
    SELECT last_number FROM supplier_invoice_counters
    WHERE supplier_id = ${supplierId} AND fiscal_year = ${year}
  `;
  const number = (counters[0]?.last_number ?? 0) + 1;
  return { code, preview: `${code}-${year}-${String(number).padStart(4, "0")}` };
}

export async function lookupSupplierInvoice(
  tx: Prisma.TransactionClient, supplierId: number, invoice: string, excludeId?: number,
) {
  const id = await existingInvoice(tx, supplierId, invoice, excludeId);
  if (id == null) return null;
  return tx.purchases.findUnique({
    where: { id }, select: { id: true, supplier_invoice: true, created_at: true, payment_status: true },
  });
}
