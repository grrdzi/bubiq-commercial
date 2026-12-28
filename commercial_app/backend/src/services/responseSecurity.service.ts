/**
 * Security boundary for responses accessible to STAFF.
 * Do not treat hiding columns in React as authorization.
 * Owner payloads retain business fields, but never password hashes.
 *
 * This filter deliberately processes *nested* relations such as product
 * classification components and sale/exchange batches.
 */
const ALWAYS_PRIVATE = new Set([
  "password", "password_hash", "refresh_token", "reset_token",
]);

const STAFF_PRIVATE = new Set([
  "cost_price", "main_cost_price", "display_cost_price",
  "active_batch_cost", "inventory_value", "default_cost_amount",
  "total_cost", "unit_cost", "purchase_cost", "supplier_cost",
  "manual_hpp_amount", "manual_hpp_note", "main_hpp",
  "component_hpp_per_unit", "final_hpp_per_unit", "min_hpp",
  "max_hpp", "fifo_next_hpp", "weighted_avg_hpp", "final_hpp",
  "original_hpp", "return_hpp", "exchange_hpp_adjustment",
  "final_gross_profit", "gross_profit", "profit_after_thr",
  "margin_percent", "margin_amount", "fifo_cost",
  "stock_batches", "component_stock_batches", "sale_item_batches",
  "return_item_batches", "exchange_new_item_batches",
  "exchange_return_item_batches", "stock_adjustment_batches",
  "quarantine_batch_allocations", "product_cost_references",
  "markup_commission", "manual_hpp", "uses_manual_hpp",
  "hpp_is_unknown", "thr_expense_total", "thr_expense",
  // camelCase names from calculateSaleFinancialSummary and component services
  "originalhpp", "returnhpp", "exchangehppadjustment", "finalhpp",
  "manualhpp", "usesmanualhpp", "hppisunknown", "grossprofit",
  "profitafterthr", "threxpense", "finalgrossprofit", "totalcost",
  "unitcost", "costprice", "defaultcostamount", "fifocost",
  "marginpercent", "marginamount", "inventoryvalue", "activebatchcost",
]);

function isStaffPrivateKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return STAFF_PRIVATE.has(normalized)
    || normalized.endsWith("_hpp")
    || normalized.startsWith("hpp_")
    || normalized.startsWith("profit_")
    || normalized.startsWith("gross_profit_");
}

/**
 * Prisma.Decimal and Date retain their own serialization. We only traverse
 * plain objects returned by Prisma/JavaScript and arrays of those objects.
 */
function sanitizeValue(value: unknown, staff: boolean): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, staff));
  }
  if (value === null || typeof value !== "object") return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const cleaned: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (ALWAYS_PRIVATE.has(key.toLowerCase())) continue;
    if (staff && isStaffPrivateKey(key)) continue;
    cleaned[key] = sanitizeValue(field, staff);
  }
  return cleaned;
}

export function sanitizePublicResponse<T>(payload: T): T {
  return sanitizeValue(payload, false) as T;
}

export function sanitizeStaffResponse<T>(payload: T): T {
  return sanitizeValue(payload, true) as T;
}

export function sanitizeResponseByRole<T>(payload: T, role: string | undefined): T {
  return role === "OWNER"
    ? sanitizePublicResponse(payload)
    : sanitizeStaffResponse(payload);
}
