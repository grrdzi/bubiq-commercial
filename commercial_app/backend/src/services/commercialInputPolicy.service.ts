/**
 * Commercial-only boundary: reject legacy receipt markup fields at sale ingress.
 * No database, payment or stock side effects. This is not the entire cleanup:
 * custom print rows and other backend modules will be reviewed in M2B2+.
 */
export class CommercialLegacyMarkupError extends Error {
  readonly code = "COMMERCIAL_MARKUP_NOT_SUPPORTED";
  readonly statusCode = 400;

  constructor(field: string) {
    super(`Fitur markup tidak tersedia di Bubiq Commercial (field: ${field}).`);
    this.name = "CommercialLegacyMarkupError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  // Multipart form parsers can provide null-prototype records.
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const BLOCKED_VALUES = new Set(["MARKUP_RECEIVED"]);

/** Reject even zero-value legacy markup keys: the Commercial API contract
 * must be markup-free. Never silently discard economic request fields.
 */
export function assertNoLegacyMarkupPayload(input: unknown): void {
  const visit = (value: unknown, location: string, depth: number): void => {
    if (depth > 20) {
      throw new Error("Payload transaksi terlalu dalam.");
    }
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        visit(value[index], `${location}[${index}]`, depth + 1);
      }
      return;
    }
    if (!isPlainObject(value)) {
      if (typeof value === "string" && BLOCKED_VALUES.has(value.trim().toUpperCase())) {
        throw new CommercialLegacyMarkupError(location);
      }
      return;
    }

    for (const [key, child] of Object.entries(value)) {
      const next = location ? `${location}.${key}` : key;
      if (key.toLowerCase().includes("markup")) {
        throw new CommercialLegacyMarkupError(next);
      }
      visit(child, next, depth + 1);
    }
  };
  visit(input, "body", 0);
}
