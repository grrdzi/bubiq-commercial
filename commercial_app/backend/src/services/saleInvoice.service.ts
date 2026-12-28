import { Prisma } from "@prisma/client";

const SYSTEM_DEFAULT_INVOICE_PREFIX = "INV";

export function normalizeInvoicePrefix(value: unknown) {
  if (typeof value !== "string") return SYSTEM_DEFAULT_INVOICE_PREFIX;

  const prefix = value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 20);

  return prefix || SYSTEM_DEFAULT_INVOICE_PREFIX;
}

export async function getSaleInvoicePrefix(
  tx: Prisma.TransactionClient,
) {
  const setting = await tx.store_settings.findUnique({
    where: {
      id: 1,
    },
    select: {
      invoice_prefix: true,
    },
  });

  return normalizeInvoicePrefix(setting?.invoice_prefix);
}
