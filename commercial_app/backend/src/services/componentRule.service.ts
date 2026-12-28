import type { Prisma } from "@prisma/client";

export type ComponentSaleMode =
  | "REQUIRED"
  | "DEFAULT_SELECTED"
  | "OPTIONAL"
  | "INACTIVE";

export type ComponentPriceMode =
  | "INCLUDED"
  | "ADD_COMPONENT_PRICE"
  | "CUSTOM_PRICE";

export type ComponentPrintMode =
  | "APPEND_TO_PARENT"
  | "SEPARATE_LINE"
  | "HIDDEN";

export type ResolvedComponentRule = {
  source_type: "PRODUCT" | "CLASSIFICATION";
  product_component_id: number | null;
  classification_component_rule_id: number | null;
  parent_product_id: number;
  component_product_id: number;
  quantity: number;
  included_on_purchase: boolean;
  sale_mode: ComponentSaleMode;
  price_mode: ComponentPriceMode;
  print_mode: ComponentPrintMode;
  print_label: string | null;
  default_cost_amount: number;
  sort_order: number;
  is_active: boolean;
  component_product: {
    id: number;
    sku?: string | null;
    name: string;
    base_unit?: string | null;
    stock?: unknown;
    is_active?: boolean | null;
    selling_price?: unknown;
    customer_price?: unknown;
    product_units?: Array<{
      id: number;
      unit_name: string;
      conversion_qty: unknown;
      selling_price?: unknown;
      customer_price?: unknown;
      is_sellable?: boolean | null;
    }>;
  };
};

export type ComponentSelectionInput = {
  product_component_id?: unknown;
  classification_component_rule_id?: unknown;
  component_product_id?: unknown;
  included?: unknown;
  unit_price?: unknown;
};

export type ResolvedSelectedComponent = ResolvedComponentRule & {
  selected_unit_price: number;
};

function normalizeText(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

function toBoolean(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (value === true || value === 1 || value === "1" || value === "true") {
    return true;
  }
  if (value === false || value === 0 || value === "0" || value === "false") {
    return false;
  }
  return fallback;
}

function toNumber(value: unknown, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

export function normalizeComponentSaleMode(args: {
  saleMode?: unknown;
  defaultOnSale?: unknown;
  optionalOnSale?: unknown;
}): ComponentSaleMode {
  const requested = normalizeText(args.saleMode);

  if (
    requested === "REQUIRED" ||
    requested === "DEFAULT_SELECTED" ||
    requested === "OPTIONAL" ||
    requested === "INACTIVE"
  ) {
    return requested;
  }

  const defaultOnSale = toBoolean(args.defaultOnSale, false);
  const optionalOnSale = toBoolean(args.optionalOnSale, true);

  if (!optionalOnSale && defaultOnSale) return "REQUIRED";
  if (optionalOnSale && defaultOnSale) return "DEFAULT_SELECTED";
  if (optionalOnSale && !defaultOnSale) return "OPTIONAL";
  return "INACTIVE";
}

export function normalizeComponentPriceMode(
  value: unknown,
): ComponentPriceMode {
  const normalized = normalizeText(value);

  if (
    normalized === "ADD_COMPONENT_PRICE" ||
    normalized === "CUSTOM_PRICE"
  ) {
    return normalized;
  }

  return "INCLUDED";
}

export function normalizeComponentPrintMode(
  value: unknown,
): ComponentPrintMode {
  const normalized = normalizeText(value);

  if (normalized === "SEPARATE_LINE" || normalized === "HIDDEN") {
    return normalized;
  }

  return "APPEND_TO_PARENT";
}

function normalizeProductRule(parentProductId: number, row: any): ResolvedComponentRule {
  return {
    source_type: "PRODUCT",
    product_component_id: Number(row.id),
    classification_component_rule_id: null,
    parent_product_id: parentProductId,
    component_product_id: Number(row.component_product_id),
    quantity: Math.max(toNumber(row.quantity, 1), 0),
    included_on_purchase: toBoolean(row.included_on_purchase, false),
    sale_mode: normalizeComponentSaleMode({
      saleMode: row.sale_mode,
      defaultOnSale: row.default_on_sale,
      optionalOnSale: row.optional_on_sale,
    }),
    price_mode: normalizeComponentPriceMode(row.price_mode),
    print_mode: normalizeComponentPrintMode(row.print_mode),
    print_label: String(row.print_label || "").trim() || null,
    default_cost_amount: Math.max(toNumber(row.default_cost_amount), 0),
    sort_order: Math.trunc(toNumber(row.sort_order)),
    is_active: row.is_active !== false,
    component_product: row.component_product,
  };
}

function normalizeClassificationRule(
  parentProductId: number,
  row: any,
): ResolvedComponentRule {
  return {
    source_type: "CLASSIFICATION",
    product_component_id: null,
    classification_component_rule_id: Number(row.id),
    parent_product_id: parentProductId,
    component_product_id: Number(row.component_product_id),
    quantity: Math.max(toNumber(row.quantity, 1), 0),
    included_on_purchase: toBoolean(row.included_on_purchase, false),
    sale_mode: normalizeComponentSaleMode({ saleMode: row.sale_mode }),
    price_mode: normalizeComponentPriceMode(row.price_mode),
    print_mode: normalizeComponentPrintMode(row.print_mode),
    print_label: String(row.print_label || "").trim() || null,
    default_cost_amount: Math.max(toNumber(row.default_cost_amount), 0),
    sort_order: Math.trunc(toNumber(row.sort_order)),
    is_active: row.is_active !== false,
    component_product: row.component_product,
  };
}

export function mergeLoadedComponentRules(args: {
  productId: number;
  productRules?: any[] | null;
  classificationRules?: any[] | null;
}): ResolvedComponentRule[] {
  const productRules = (args.productRules || [])
    .map((row: any) => normalizeProductRule(args.productId, row))
    .filter(
      (rule: ResolvedComponentRule) =>
        rule.is_active &&
        rule.quantity > 0 &&
        rule.component_product &&
        rule.component_product.is_active !== false,
    );

  const classificationRules = (args.classificationRules || [])
    .map((row: any) => normalizeClassificationRule(args.productId, row))
    .filter(
      (rule: ResolvedComponentRule) =>
        rule.is_active &&
        rule.quantity > 0 &&
        rule.component_product &&
        rule.component_product.is_active !== false,
    );

  const productComponentIds = new Set(
    productRules.map((rule) => rule.component_product_id),
  );

  return [
    ...classificationRules.filter(
      (rule) => !productComponentIds.has(rule.component_product_id),
    ),
    ...productRules,
  ].sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    if (a.source_type !== b.source_type) {
      return a.source_type === "CLASSIFICATION" ? -1 : 1;
    }
    return (
      a.component_product.name.localeCompare(
        b.component_product.name,
        "id",
      ) || a.component_product_id - b.component_product_id
    );
  });
}

export async function resolveComponentRulesForProduct(
  client: Prisma.TransactionClient | any,
  productId: number,
): Promise<ResolvedComponentRule[]> {
  const db = client as any;
  const product = await db.products.findUnique({
    where: { id: productId },
    select: {
      id: true,
      classification_id: true,
      parent_components: {
        where: { is_active: true },
        include: {
          component_product: {
            include: { product_units: true },
          },
        },
        orderBy: [{ sort_order: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!product) {
    throw new Error("Produk tidak ditemukan");
  }

  let classificationRows: any[] = [];

  if (
    Number(product.classification_id || 0) > 0 &&
    db.product_classification_components
  ) {
    classificationRows = await db.product_classification_components.findMany({
      where: {
        classification_id: Number(product.classification_id),
        is_active: true,
      },
      include: {
        component_product: {
          include: { product_units: true },
        },
      },
      orderBy: [{ sort_order: "asc" }, { id: "asc" }],
    });
  }

  return mergeLoadedComponentRules({
    productId: product.id,
    productRules: product.parent_components || [],
    classificationRules: classificationRows,
  });
}

function selectionMatchesRule(
  selection: ComponentSelectionInput,
  rule: ResolvedComponentRule,
) {
  const productRelationId = Number(selection.product_component_id || 0);
  const classificationRuleId = Number(
    selection.classification_component_rule_id || 0,
  );
  const componentProductId = Number(selection.component_product_id || 0);

  if (
    productRelationId > 0 &&
    productRelationId === Number(rule.product_component_id || 0)
  ) {
    return true;
  }

  if (
    classificationRuleId > 0 &&
    classificationRuleId ===
      Number(rule.classification_component_rule_id || 0)
  ) {
    return true;
  }

  return (
    componentProductId > 0 &&
    componentProductId === rule.component_product_id
  );
}

export function isComponentIncludedByDefault(rule: ResolvedComponentRule) {
  return (
    rule.sale_mode === "REQUIRED" ||
    rule.sale_mode === "DEFAULT_SELECTED"
  );
}

export function resolveSelectedComponentRules(args: {
  rules: ResolvedComponentRule[];
  selections?: unknown;
  legacyIncludeComponent?: unknown;
  legacyProductComponentId?: unknown;
}): ResolvedSelectedComponent[] {
  const rawSelections = Array.isArray(args.selections)
    ? (args.selections as ComponentSelectionInput[])
    : [];
  const legacyRelationId = Number(args.legacyProductComponentId || 0);
  const hasLegacySignal =
    args.legacyIncludeComponent !== undefined || legacyRelationId > 0;

  return args.rules
    .filter((rule) => rule.sale_mode !== "INACTIVE")
    .map((rule) => {
      const explicitSelection = rawSelections.find((selection) =>
        selectionMatchesRule(selection, rule),
      );

      let included = isComponentIncludedByDefault(rule);
      let unitPrice = 0;

      if (explicitSelection) {
        included = toBoolean(explicitSelection.included, included);
        unitPrice = Math.max(toNumber(explicitSelection.unit_price), 0);
      } else if (
        hasLegacySignal &&
        rule.source_type === "PRODUCT" &&
        (legacyRelationId <= 0 ||
          legacyRelationId === Number(rule.product_component_id || 0))
      ) {
        included = toBoolean(args.legacyIncludeComponent, included);
      }

      if (rule.sale_mode === "REQUIRED") {
        included = true;
      }

      if (!included) return null;

      const selectedUnitPrice =
        rule.price_mode === "INCLUDED"
          ? 0
          : rule.price_mode === "CUSTOM_PRICE"
            ? unitPrice
            : Math.max(
                toNumber(rule.component_product.selling_price),
                0,
              );

      return {
        ...rule,
        selected_unit_price: selectedUnitPrice,
      } satisfies ResolvedSelectedComponent;
    })
    .filter(Boolean) as ResolvedSelectedComponent[];
}

export function resolveComponentBaseUnit(rule: ResolvedComponentRule) {
  const product = rule.component_product;

  // Komponen internal tetap membutuhkan satuan untuk perhitungan stok/HPP,
  // meskipun unit tersebut tidak boleh dijual terpisah di POS.
  const units = product.product_units || [];

  const baseUnit = normalizeText(product.base_unit);

  return (
    units.find((unit) => normalizeText(unit.unit_name) === baseUnit) ||
    units.find((unit) => normalizeText(unit.unit_name) === "PCS") ||
    units[0] ||
    null
  );
}
