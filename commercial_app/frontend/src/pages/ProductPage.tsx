import "./studio-inventory.css";
import StudioInventoryNav from "../components/StudioInventoryNav";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import axios from "axios";
import {
  AlertTriangle,
  Barcode,
  Check,
  ChevronDown,
  CircleDollarSign,
  Layers3,
  Package,
  Pencil,
  Plus,
  Power,
  Ruler,
  Search,
  Sparkles,
  Tag,
  Trash2,
  WalletCards,
  X,
} from "lucide-react";

import "./inventory-operations-focus.css";
import api from "../api/api";
import { useRememberedListState } from "../hooks/useRememberedListState";
import SearchableSelect from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import { useAuthStore } from "../store/authStore";
import ProductPriceReviewPanel from "../components/ProductPriceReviewPanel";
import {
  FALLBACK_BUSINESS_RULES,
  getSuggestedProductPrices,
  normalizeBusinessRulesSnapshot,
  type BusinessRulesSnapshot,
} from "../services/businessRules";

/*
 * ProductPage in-place UNIT to PACKAGED history migration v30:
 * - Existing product ID is retained even when sales/purchases already exist.
 * - Owner confirmation is required before historical base qty/HPP normalization.
 * - Transaction totals, invoice amounts, payments, dates, and sale-unit snapshots remain unchanged.
 *
 * ProductPage safe UNIT to PACKAGED conversion v29:
 * - Owner can convert a wrongly-created package-as-item product into package + retail.
 * - Conversion uses a dedicated endpoint; normal profile editing remains locked.
 * - Stock, manual batches, HPP, stock movements, adjustments, and cost references are normalized atomically.
 */

/*
 * ProductPage physical stock value fix v28:
 * - Product Value card remains based on backend inventory_value.
 * - Backend inventory_value is now physical active batch value only:
 *   qty_remaining * cost_price, without set/component double counting.
 * - display_cost_price stays as pricing reference for set/modal + component.
 *
 * ProductPage stable separator fix v27:
 * - Removes tbody divide borders entirely because sorting can briefly repaint them as currentColor.
 * - Uses a stable inset box-shadow separator per row instead.
 * - Sort header active/click background is kept transparent to avoid table-line flash.
 */

/*
 * ProductPage divider flicker fix v26:
 * - Main/drawer table separators now use theme border tokens instead of white alpha.
 * - Row/header transitions are limited to colors to avoid divider repaint flashes.
 * - Clickable table buttons remove default focus outline flicker.
 */

/*
 * ProductPage sortable table + name wrap fix v25:
 * - Every main table header can sort ascending/descending.
 * - Product name, category, stock, modal, selling price, customer price, and status are sortable.
 * - Long product names wrap naturally and do not force horizontal table scrolling.
 */

/*
 * ProductPage product-name readability fix v24:
 * - Product names in the main table now wrap naturally instead of being truncated.
 * - The table wrapper hides horizontal overflow so no sideways scrollbar appears.
 * - Long names increase row height instead of widening the table.
 */

/*
 * ProductPage horizontal scroll fix v23:
 * - Removes unwanted page-level horizontal scrollbar caused by decorative glow overflow.
 * - Table horizontal scroll remains internal only if truly needed.
 *
 * ProductPage modal dropdown toggle clarity fix v22:
 * - Product modal SmartSelect dropdowns are clearer and opaque.
 * - Pipe sale toggle OFF state is visibly clickable, not disabled-looking.
 *
 * ProductPage modal blur topbar minimal fix v21:
 * - Only raises modal backdrop layer above MainLayout topbar.
 * - Does not change modal panel design, form layout, or colors.
 *
 * ProductPage manual theme cleanup v1:
 * - Main inventory surfaces now use theme-aware industrial panels.
 * - Inputs, modal, dropdown, product cards, and primary actions follow light/dark tokens.
 * - Accent is used only for primary action/active/focus.
 * - Semantic colors remain green/red/amber/rose.
 */

/*
 * Harga Langganan display rule:
 * Jika harga langganan/tukang kosong atau 0, UI tetap menampilkan nominal
 * yang sama dengan harga jual umum, bukan teks fallback.
 */

/*
 * ProductPage secondary unit price readability fix:
 * Baris harga kedua seperti Rp 450.000 / ROLL tidak boleh terlalu transparan
 * di light mode. Gunakan class khusus agar tetap jelas.
 */

type Category = {
  id: number;
  name: string;
};

type ProductClassification = {
  id: number;
  category_id?: number | null;
  code: string;
  name: string;
  description?: string | null;
  reward_enabled: boolean;
  reward_amount: string | number;
  is_active: boolean;
  categories?: { id: number; name: string } | null;
  _count?: { products: number };
};

type ProductUnit = {
  id: number;
  unit_name: string;
  conversion_qty: string | number;
  selling_price: string | number;
  customer_price?: string | number | null;
  is_sellable?: boolean;
};

type ProductComponentRelation = {
  id: number;
  component_product_id: number;
  quantity: string | number;
  included_on_purchase: boolean;
  default_on_sale: boolean;
  optional_on_sale: boolean;
  default_cost_amount?: string | number | null;
  is_active: boolean;
  component_product?: Product | null;
};

type ProductProfile = "UNIT" | "MEASURED" | "PACKAGED" | "SERVICE";
type MeasurementType = "LENGTH" | "WEIGHT" | "VOLUME" | "TIME";

type Product = {
  id: number;
  category_id?: number | null;
  sku: string;
  name: string;
  item_type?: "STOCK" | "SERVICE" | string | null;
  track_stock?: boolean | null;
  allow_custom_price?: boolean | null;
  product_profile?: ProductProfile | string | null;
  measurement_type?: MeasurementType | string | null;
  component_key?: string | null;
  base_unit: string;
  stock_display_unit?: string | null;
  stock: string | number;
  cost_price?: string | number;
  main_cost_price?: string | number | null;
  display_cost_price?: string | number | null;
  hpp_reference_source?: string | null;
  active_batch_count?: string | number | null;
  stock_batches?: unknown[];
  selling_price: string | number;
  min_stock: string | number;
  pump_type?: string | null;
  classification_id?: number | null;
  product_classification?: ProductClassification | null;
  product_type_label?: string | null;
  reward_mode?: "INHERIT" | "ENABLED" | "DISABLED" | string | null;
  reward_amount_override?: string | number | null;
  reward_source?: string | null;
  customer_price?: string | number | null;
  inventory_value?: string | number | null;
  thr_amount_per_unit?: string | number | null;
  is_active: boolean;
  categories?: {
    id?: number;
    name: string;
  } | null;
  product_units: ProductUnit[];
  parent_components?: ProductComponentRelation[];
};

type ProductBatchDetailRow = {
  stock_batch_id: number;
  purchase_id?: number | null;
  purchase_item_id?: number | null;
  supplier_invoice?: string | null;
  purchase_date?: string | Date | null;
  item_role?: string | null;
  qty_in: string | number;
  qty_remaining: string | number;
  main_hpp: string | number;
  component_hpp_per_unit: string | number;
  final_hpp_per_unit: string | number;
  inventory_value: string | number;
  parent_stock_batch_id?: number | null;
  product_component_id?: number | null;
  components?: {
    stock_batch_id: number;
    product_id: number;
    product_component_id?: number | null;
    qty_in: string | number;
    qty_remaining: string | number;
    cost_price: string | number;
    total_cost: string | number;
  }[];
  created_at?: string | Date | null;
};

type ProductBatchDrawerData = {
  product: {
    id: number;
    sku: string;
    name: string;
    base_unit: string;
    stock_display_unit?: string | null;
    category_name?: string | null;
    stock: string | number;
  };
  summary: {
    total_stock: string | number;
    active_batch_count: string | number;
    min_hpp: string | number;
    max_hpp: string | number;
    fifo_next_hpp: string | number;
    weighted_avg_hpp: string | number;
    inventory_value: string | number;
  };
  batches: ProductBatchDetailRow[];
};

type InventoryValuationSummary = {
  generated_at: string;
  valuation_method: "ACTIVE_FIFO_BATCHES";
  total_fifo_value: number;
  estimated_missing_batch_value: number;
  active_product_count: number;
  reconciled_product_count: number;
  mismatch_product_count: number;
  missing_batch_product_count: number;
  excess_batch_product_count: number;
  is_reconciled: boolean;
  issues: Array<{
    product_id: number;
    sku: string;
    name: string;
    product_stock: number;
    active_batch_stock: number;
    stock_difference: number;
    missing_batch_qty: number;
    excess_batch_qty: number;
    fifo_value: number;
    estimated_missing_value: number;
    issue_type: "MISSING_BATCH" | "BATCH_QTY_MISMATCH";
  }>;
};

type ProductForm = {
  category_id: string;
  sku: string;
  name: string;
  item_type: "STOCK" | "SERVICE";
  track_stock: boolean;
  allow_custom_price: boolean;
  product_profile: ProductProfile;
  measurement_type: MeasurementType;
  package_unit: string;
  base_unit: string;
  stock: number;
  stock_input_unit: string;
  opening_stock_enabled: boolean;
  cost_price: number;
  selling_price: number;
  min_stock: number;
  classification_id: string;
  pump_type: string;
  reward_mode: "INHERIT" | "ENABLED" | "DISABLED";
  reward_amount_override: number;
  customer_price: number;

  // Jumlah meter dalam satu roll.
  roll_conversion_qty: number;

  // Jumlah roll dari total stok meter.
  roll_count: number;

  // Harga satuan linear disimpan terpisah dan tidak dihitung otomatis.
  meter_selling_price: number;
  meter_customer_price: number;
  alternate_selling_price: number;
  alternate_customer_price: number;

  // Khusus pipa: stok tetap disimpan dalam meter, tetapi satuan meter
  // hanya muncul di POS saat toggle ini aktif.
  pipe_meter_sellable: boolean;

  // Konfigurasi control box internal untuk pompa/motor satelit.
  // Record produk control box dibuat otomatis oleh backend saat produk utama disimpan.
  has_control_box: boolean;
  control_box_component_product_id: string;
  control_box_name: string;
  control_box_brand: string;
  control_box_power: string;
  control_box_phase: string;
  control_box_model: string;
  control_box_quantity: number;
  control_box_included_on_purchase: boolean;
  control_box_default_on_sale: boolean;
  control_box_optional_on_sale: boolean;
  control_box_default_cost: number;
  control_box_sellable_separately: boolean;
  control_box_selling_price: number;
  control_box_customer_price: number;
};

type ProductPackagingConversionForm = {
  base_unit: string;
  package_unit: string;
  conversion_qty: number;
  base_selling_price: number;
  base_customer_price: number;
  package_selling_price: number;
  package_customer_price: number;
  stock_display_unit: string;
};

const EMPTY_PACKAGING_CONVERSION_FORM: ProductPackagingConversionForm = {
  base_unit: "PCS",
  package_unit: "PAK",
  conversion_qty: 100,
  base_selling_price: 0,
  base_customer_price: 0,
  package_selling_price: 0,
  package_customer_price: 0,
  stock_display_unit: "PAK",
};

type SelectOption = {
  value: string;
  label: string;
  description?: string;
};

type ProductFormStep = "INFO" | "STOCK" | "PRICE";

type ProductSortKey =
  | "name"
  | "category"
  | "stock"
  | "cost"
  | "selling"
  | "customer"
  | "status";

type ProductSortDirection = "asc" | "desc";

type ProductSortState = {
  key: ProductSortKey;
  direction: ProductSortDirection;
};

const PRODUCT_TABLE_PAGE_SIZE = 10;


const EMPTY_FORM: ProductForm = {
  category_id: "",
  sku: "",
  name: "",
  item_type: "STOCK",
  track_stock: true,
  allow_custom_price: false,
  product_profile: "UNIT",
  measurement_type: "LENGTH",
  package_unit: "DUS",
  base_unit: "PCS",
  stock: 0,
  stock_input_unit: "PCS",
  opening_stock_enabled: false,
  cost_price: 0,
  selling_price: 0,
  min_stock: 0,
  classification_id: "",
  pump_type: "",
  reward_mode: "INHERIT",
  reward_amount_override: 0,
  customer_price: 0,
  roll_conversion_qty: 0,
  roll_count: 0,
  meter_selling_price: 0,
  meter_customer_price: 0,
  alternate_selling_price: 0,
  alternate_customer_price: 0,
  pipe_meter_sellable: false,
  has_control_box: false,
  control_box_component_product_id: "",
  control_box_name: "",
  control_box_brand: "",
  control_box_power: "",
  control_box_phase: "",
  control_box_model: "",
  control_box_quantity: 1,
  control_box_included_on_purchase: false,
  control_box_default_on_sale: false,
  control_box_optional_on_sale: true,
  control_box_default_cost: 0,
  control_box_sellable_separately: true,
  control_box_selling_price: 0,
  control_box_customer_price: 0,
};

function isServiceProduct(product?: Product | null) {
  return Boolean(
    product &&
      (String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
        product.track_stock === false),
  );
}

function normalizeCategoryName(value?: string | null) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isFilterCategoryName(value?: string | null) {
  return normalizeCategoryName(value).includes("filter");
}

const DEFAULT_PRODUCT_TYPES: SelectOption[] =
  FALLBACK_BUSINESS_RULES.product_types.map((rule) => ({
    value: rule.value,
    label: rule.label,
    description: rule.description,
  }));

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumber(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function compareText(first: string, second: string) {
  return first.localeCompare(second, "id", {
    sensitivity: "base",
    numeric: true,
    ignorePunctuation: true,
  });
}

function getProductSortValue(product: Product, sortKey: ProductSortKey) {
  if (sortKey === "name") {
    return String(product.name || "").trim();
  }

  if (sortKey === "category") {
    return String(product.categories?.name || "").trim();
  }

  if (sortKey === "stock") {
    return Number(product.stock || 0);
  }

  if (sortKey === "cost") {
    const unitPresentation = getProductUnitPresentation(product);
    return getDisplayCostPrice(product) * unitPresentation.primaryConversion;
  }

  if (sortKey === "selling") {
    const unitPresentation = getProductUnitPresentation(product);
    return Number(
      unitPresentation.primaryUnit?.selling_price ?? product.selling_price ?? 0,
    );
  }

  if (sortKey === "customer") {
    const unitPresentation = getProductUnitPresentation(product);
    const customerPrice = Number(
      unitPresentation.primaryUnit?.customer_price ??
        product.customer_price ??
        0,
    );
    const sellingPrice = Number(
      unitPresentation.primaryUnit?.selling_price ?? product.selling_price ?? 0,
    );

    return customerPrice > 0 ? customerPrice : sellingPrice;
  }

  if (sortKey === "status") {
    return product.is_active === false ? 1 : 0;
  }

  return "";
}

function sortProducts(source: Product[], sortState: ProductSortState) {
  return [...source].sort((first, second) => {
    const firstValue = getProductSortValue(first, sortState.key);
    const secondValue = getProductSortValue(second, sortState.key);

    const primaryCompare =
      typeof firstValue === "number" || typeof secondValue === "number"
        ? Number(firstValue || 0) - Number(secondValue || 0)
        : compareText(String(firstValue || ""), String(secondValue || ""));

    const nameCompare =
      primaryCompare === 0
        ? compareText(String(first.name || ""), String(second.name || ""))
        : primaryCompare;

    const finalCompare =
      nameCompare === 0
        ? compareText(String(first.sku || ""), String(second.sku || ""))
        : nameCompare;

    return sortState.direction === "asc" ? finalCompare : finalCompare * -1;
  });
}

function sortProductsAtoZ(source: Product[]) {
  return sortProducts(source, { key: "name", direction: "asc" });
}


function formatDateShort(value?: string | Date | null) {
  if (!value) return "-";

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function getActiveBatchCount(product: Product) {
  return Number(
    product.active_batch_count ??
      (Array.isArray(product.stock_batches) ? product.stock_batches.length : 0),
  );
}

function formatBatchRole(value?: string | null) {
  const role = String(value || "MAIN").toUpperCase();

  if (role === "BONUS") return "Bonus";
  if (role === "COMPONENT") return "Component";

  return "Main";
}

function formatNumberInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(value);
}

function parseNumberInput(value: string) {
  return Number(value.replace(/\D/g, "")) || 0;
}

function roundDecimal(value: number, precision = 2) {
  const factor = 10 ** precision;
  return Math.round((Number(value || 0) + Number.EPSILON) * factor) / factor;
}

type DualUnitConfig = {
  baseUnit: string;
  alternateUnit: string;
  fixedConversion: number | null;
  manualConversion: boolean;
};

const MEASUREMENT_UNIT_CONFIG: Record<MeasurementType, DualUnitConfig> = {
  LENGTH: {
    baseUnit: "METER",
    alternateUnit: "CM",
    fixedConversion: 0.01,
    manualConversion: false,
  },
  WEIGHT: {
    baseUnit: "GRAM",
    alternateUnit: "KG",
    fixedConversion: 1000,
    manualConversion: false,
  },
  VOLUME: {
    baseUnit: "ML",
    alternateUnit: "LITER",
    fixedConversion: 1000,
    manualConversion: false,
  },
  TIME: {
    baseUnit: "MENIT",
    alternateUnit: "JAM",
    fixedConversion: 60,
    manualConversion: false,
  },
};

function normalizeProductProfileValue(
  value?: string | null,
): ProductProfile | null {
  const normalized = String(value || "").trim().toUpperCase();

  if (
    normalized === "UNIT" ||
    normalized === "MEASURED" ||
    normalized === "PACKAGED" ||
    normalized === "SERVICE"
  ) {
    return normalized;
  }

  return null;
}

function normalizeMeasurementTypeValue(
  value?: string | null,
): MeasurementType {
  const normalized = String(value || "LENGTH").trim().toUpperCase();

  if (
    normalized === "WEIGHT" ||
    normalized === "VOLUME" ||
    normalized === "TIME"
  ) {
    return normalized;
  }

  return "LENGTH";
}

function inferProductProfile(product?: Product | null): ProductProfile {
  if (isServiceProduct(product)) return "SERVICE";

  const stored = normalizeProductProfileValue(product?.product_profile);
  if (stored) return stored;

  const activeUnits = (product?.product_units || []).filter(
    (unit) => unit.is_sellable !== false,
  );

  if (
    activeUnits.some((unit) => {
      const conversion = Number(unit.conversion_qty || 0);
      return conversion > 0 && conversion < 1;
    })
  ) {
    return "MEASURED";
  }

  return activeUnits.length > 1 ? "PACKAGED" : "UNIT";
}

function inferMeasurementType(product?: Product | null): MeasurementType {
  const stored = String(product?.measurement_type || "")
    .trim()
    .toUpperCase();

  if (stored) return normalizeMeasurementTypeValue(stored);

  const unitNames = new Set(
    (product?.product_units || []).map((unit) =>
      String(unit.unit_name || "").trim().toUpperCase(),
    ),
  );

  if (unitNames.has("GRAM") || unitNames.has("KG")) return "WEIGHT";
  if (unitNames.has("ML") || unitNames.has("LITER")) return "VOLUME";
  if (unitNames.has("MENIT") || unitNames.has("JAM")) return "TIME";

  return "LENGTH";
}

function getFormDualUnitConfig(form: ProductForm): DualUnitConfig | null {
  if (form.product_profile === "MEASURED") {
    return MEASUREMENT_UNIT_CONFIG[form.measurement_type];
  }

  if (form.product_profile === "PACKAGED") {
    const baseUnit = String(form.base_unit || "PCS").trim().toUpperCase();
    const alternateUnit = String(form.package_unit || "DUS")
      .trim()
      .toUpperCase();

    if (!baseUnit || !alternateUnit || baseUnit === alternateUnit) return null;

    return {
      baseUnit,
      alternateUnit,
      fixedConversion: null,
      manualConversion: true,
    };
  }

  return null;
}

function getProductDualUnitConfig(product: Product): DualUnitConfig | null {
  const profile = inferProductProfile(product);

  if (profile === "MEASURED") {
    return MEASUREMENT_UNIT_CONFIG[inferMeasurementType(product)];
  }

  if (profile !== "PACKAGED") return null;

  const baseUnit = String(product.base_unit || "PCS").trim().toUpperCase();
  const alternate = (product.product_units || []).find(
    (unit) =>
      unit.is_sellable !== false &&
      String(unit.unit_name || "").trim().toUpperCase() !== baseUnit,
  );

  if (!alternate) return null;

  return {
    baseUnit,
    alternateUnit: String(alternate.unit_name || "").trim().toUpperCase(),
    fixedConversion: null,
    manualConversion: true,
  };
}

function getProductUnit(product: Product, unitName: string) {
  return product.product_units?.find(
    (unit) =>
      String(unit.unit_name || "").toUpperCase() === unitName.toUpperCase(),
  );
}

function getDisplayCostPrice(product: Product) {
  // BUBIQ_HPP_LAST_PURCHASE_FRONTEND_V1
  // Last purchase HPP includes historical component allocation already.
  // Never add the current default component cost a second time.
  if (product.hpp_reference_source === "LATEST_PURCHASE") {
    return Number(product.display_cost_price || 0);
  }
  const backendDisplayCost = Number(product.display_cost_price || 0);
  const mainCost = Number(
    product.main_cost_price ?? product.cost_price ?? 0,
  );

  const componentCost = (product.parent_components || [])
    .filter(
      (relation) =>
        relation.is_active !== false && relation.included_on_purchase,
    )
    .reduce(
      (sum, relation) =>
        sum +
        Number(relation.default_cost_amount || 0) *
          Number(relation.quantity || 1),
      0,
    );

  const fallbackDisplayCost = mainCost + componentCost;

  /*
   * Defensive component-HPP fallback:
   * Beberapa data legacy/API lama mengirim display_cost_price = HPP MAIN saja
   * walaupun produk memiliki komponen included_on_purchase dengan modal > 0.
   *
   * Jika backend sudah mengirim HPP gabungan (> main), tetap percaya backend
   * karena batch component aktual bisa berbeda dari default component cost.
   * Tetapi jika display_cost_price <= main, frontend melengkapi modal component.
   */
  if (backendDisplayCost > mainCost + 0.01) {
    return backendDisplayCost;
  }

  if (componentCost > 0) {
    return fallbackDisplayCost;
  }

  if (backendDisplayCost > 0) {
    return backendDisplayCost;
  }

  return mainCost;
}

function isLikelyControlBoxProduct(product: Product) {
  const name = String(product.name || "").toLowerCase();
  const categoryName = String(product.categories?.name || "").toLowerCase();
  const productType = normalizeProductType(product.pump_type);
  const componentKey = String(product.component_key || "").toUpperCase();

  return (
    productType === "CONTROL_BOX" ||
    componentKey.startsWith("CB:") ||
    name.includes("control box") ||
    name.includes("controlbox") ||
    (name.includes("box") && categoryName.includes("sparepart"))
  );
}

function getProductStockPresentation(product: Product) {
  const stock = Number(product.stock || 0);
  const baseUnit = String(product.base_unit || "").toUpperCase();
  const preferredUnit = String(
    product.stock_display_unit || baseUnit,
  ).toUpperCase();

  const preferredUnitData = getProductUnit(product, preferredUnit);
  const preferredConversion = Number(
    preferredUnitData?.conversion_qty || (preferredUnit === baseUnit ? 1 : 0),
  );

  const primaryQty =
    preferredConversion > 0 ? stock / preferredConversion : stock;

  const secondaryUnitData = (product.product_units || []).find(
    (unit) =>
      String(unit.unit_name || "").toUpperCase() !== preferredUnit &&
      Number(unit.conversion_qty || 0) > 0,
  );

  const secondaryUnit = String(
    secondaryUnitData?.unit_name || "",
  ).toUpperCase();
  const secondaryConversion = Number(secondaryUnitData?.conversion_qty || 0);
  const secondaryQty =
    secondaryConversion > 0 ? stock / secondaryConversion : 0;

  return {
    primaryQty,
    primaryUnit: preferredUnit || baseUnit || "-",
    secondaryQty,
    secondaryUnit,
    primaryConversion: preferredConversion || 1,
  };
}

function getProductUnitPresentation(product: Product) {
  const baseUnit = String(product.base_unit || "").toUpperCase();
  const preferredUnitName = String(
    product.stock_display_unit || baseUnit,
  ).toUpperCase();

  const units = (product.product_units || []).filter(
    (unit) => Number(unit.conversion_qty || 0) > 0,
  );

  const primaryUnit =
    units.find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() === preferredUnitName,
    ) ||
    units.find(
      (unit) => String(unit.unit_name || "").toUpperCase() === baseUnit,
    ) ||
    units[0] ||
    null;

  const primaryUnitName = String(
    primaryUnit?.unit_name || preferredUnitName || baseUnit || "-",
  ).toUpperCase();

  const primaryConversion = Number(
    primaryUnit?.conversion_qty || (primaryUnitName === baseUnit ? 1 : 0),
  );

  const secondaryUnit =
    units.find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() !== primaryUnitName,
    ) || null;

  return {
    primaryUnit,
    primaryUnitName,
    primaryConversion: primaryConversion > 0 ? primaryConversion : 1,
    secondaryUnit,
    secondaryUnitName: String(
      secondaryUnit?.unit_name || "",
    ).toUpperCase(),
    secondaryConversion: Number(secondaryUnit?.conversion_qty || 0),
  };
}

type BatchUnitPresentation = {
  primaryUnitName: string;
  baseUnitName: string;
  primaryConversion: number;
};

function getBatchUnitPresentation(
  product: Product,
  data?: ProductBatchDrawerData | null,
): BatchUnitPresentation {
  const baseUnitName = String(
    data?.product.base_unit || product.base_unit || "UNIT",
  ).toUpperCase();

  const preferredUnitName = String(
    data?.product.stock_display_unit || product.stock_display_unit || baseUnitName,
  ).toUpperCase();

  const units = (product.product_units || []).filter(
    (unit) => Number(unit.conversion_qty || 0) > 0,
  );

  const preferredUnit =
    units.find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() === preferredUnitName,
    ) ||
    units.find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() === baseUnitName,
    ) ||
    null;

  const primaryUnitName = String(
    preferredUnit?.unit_name || preferredUnitName || baseUnitName,
  ).toUpperCase();

  const conversion = Number(
    preferredUnit?.conversion_qty || (primaryUnitName === baseUnitName ? 1 : 1),
  );

  return {
    primaryUnitName,
    baseUnitName,
    primaryConversion: conversion > 0 ? conversion : 1,
  };
}

function getBatchPrimaryQty(value: unknown, presentation: BatchUnitPresentation) {
  const qty = Number(value || 0);
  const conversion = Math.max(Number(presentation.primaryConversion || 1), 1);

  return qty / conversion;
}

function getBatchPrimaryCost(value: unknown, presentation: BatchUnitPresentation) {
  return Number(value || 0) * Math.max(Number(presentation.primaryConversion || 1), 1);
}

function shouldShowBaseBatchUnit(presentation: BatchUnitPresentation) {
  return (
    presentation.primaryUnitName !== presentation.baseUnitName &&
    Math.max(Number(presentation.primaryConversion || 1), 1) !== 1
  );
}

function BatchQtyDisplay({
  value,
  presentation,
}: {
  value: unknown;
  presentation: BatchUnitPresentation;
}) {
  const showBase = shouldShowBaseBatchUnit(presentation);

  return (
    <div className="flex flex-col items-end leading-tight">
      <span>
        {formatNumber(getBatchPrimaryQty(value, presentation))} {presentation.primaryUnitName}
      </span>
      {showBase && (
        <span className="mt-0.5 text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
          = {formatNumber(value as number | string)} {presentation.baseUnitName}
        </span>
      )}
    </div>
  );
}

function BatchHppDisplay({
  value,
  presentation,
  primaryClassName = "text-[rgb(var(--btp-text-muted))]",
}: {
  value: unknown;
  presentation: BatchUnitPresentation;
  primaryClassName?: string;
}) {
  const showBase = shouldShowBaseBatchUnit(presentation);

  return (
    <div className="flex flex-col items-end leading-tight">
      <span className={primaryClassName}>
        {formatRupiah(getBatchPrimaryCost(value, presentation))}
        <span className="ml-1 text-[9px] font-black uppercase text-[rgb(var(--btp-text-soft))]">
          / {presentation.primaryUnitName}
        </span>
      </span>
      {showBase && (
        <span className="mt-0.5 text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
          {formatRupiah(value as number | string)} / {presentation.baseUnitName}
        </span>
      )}
    </div>
  );
}

function normalizeProductType(value?: string | null) {
  const cleanValue = String(value || "").trim();

  if (!cleanValue) return "";

  return cleanValue
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeControlBoxKeyPart(value: unknown) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/,/g, ".")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function buildControlBoxComponentKey({
  brand,
  power,
  phase,
  model,
}: {
  brand: string;
  power: string;
  phase: string;
  model: string;
}) {
  const normalizedBrand = normalizeControlBoxKeyPart(brand);
  const normalizedPower = normalizeControlBoxKeyPart(power);
  const normalizedPhase = normalizeControlBoxKeyPart(phase);
  const normalizedModel = normalizeControlBoxKeyPart(model) || "STANDARD";

  if (!normalizedBrand || !normalizedPower || !normalizedPhase) return "";

  return `CB:${normalizedBrand}:${normalizedPower}:${normalizedPhase}:${normalizedModel}`;
}

function parseControlBoxComponentKey(value?: string | null) {
  const parts = String(value || "").split(":");

  if (parts.length < 5 || parts[0] !== "CB") {
    return { brand: "", power: "", phase: "", model: "" };
  }

  const humanize = (part: string) => part.replace(/-/g, " ").trim();
  const phasePart = parts[3];

  return {
    brand: humanize(parts[1]),
    power: humanize(parts[2]),
    phase:
      phasePart === "1-PHASE"
        ? "1_PHASE"
        : phasePart === "3-PHASE"
          ? "3_PHASE"
          : humanize(phasePart),
    model: parts.slice(4).join(":") === "STANDARD"
      ? ""
      : humanize(parts.slice(4).join(":")),
  };
}

function formatProductTypeLabel(value?: string | null) {
  const normalized = normalizeProductType(value);

  if (!normalized) return "Tanpa klasifikasi";

  const defaultType = DEFAULT_PRODUCT_TYPES.find(
    (option) => option.value === normalized,
  );

  if (defaultType) return defaultType.label;

  return normalized
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}


function normalizeProductSearchText(value: unknown) {
  let text = String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[“”″"]/g, " inch ")
    .replace(/½/g, " 0.5 ")
    .replace(/\b1\s*\/\s*2\b/g, " 0.5 ")
    .replace(/\b(inci|inch|in)\b/g, " inch ")
    .replace(/([a-z])[-_/]+([a-z])/g, "$1 $2")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/\bsan\s+ei\b/g, "san ei sanei")
    .replace(/\s+/g, " ")
    .trim();

  if (text.includes("0.5")) {
    text = `${text} 05`;
  }

  return text;
}

function getProductSearchTokens(value: string) {
  return normalizeProductSearchText(value)
    .split(" ")
    .map((token) => token.trim())
    .filter(Boolean);
}

function productMatchesSmartSearch(product: Product, keyword: string) {
  const tokens = getProductSearchTokens(keyword);

  if (tokens.length === 0) return true;

  const haystack = normalizeProductSearchText([
    product.sku,
    product.name,
    product.categories?.name,
    product.product_type_label,
    formatProductTypeLabel(product.pump_type),
    product.base_unit,
    product.stock_display_unit,
    ...(product.product_units || []).flatMap((unit) => [
      unit.unit_name,
      unit.selling_price,
      unit.customer_price,
    ]),
  ].join(" "));

  const compactHaystack = haystack.replace(/[^a-z0-9]+/g, "");

  return tokens.every((token) => {
    const compactToken = token.replace(/[^a-z0-9]+/g, "");

    return (
      haystack.includes(token) ||
      (compactToken.length > 0 && compactHaystack.includes(compactToken))
    );
  });
}



export default function ProductPage() {
  const [notificationParams, setNotificationParams] = useSearchParams();
  const focusProductText = notificationParams.get("focusProductId") || "";
  const notificationProductId = /^[1-9]\d*$/.test(focusProductText)
    ? Number(focusProductText)
    : 0;
  const toast = useToast();
  const { confirm } = useConfirm();

  const user = useAuthStore((state) => state.user);
  const isOwner = user?.role === "OWNER";

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [classifications, setClassifications] = useState<ProductClassification[]>([]);
  const [businessRules, setBusinessRules] =
    useState<BusinessRulesSnapshot>(FALLBACK_BUSINESS_RULES);
  const [loading, setLoading] = useState(true);
  const [studioCatalogError, setStudioCatalogError] = useState(false);
  const [valuationSummary, setValuationSummary] =
    useState<InventoryValuationSummary | null>(null);
  const [valuationLoading, setValuationLoading] = useState(isOwner);
  const [valuationError, setValuationError] = useState("");

  const [search, setSearch] = useRememberedListState("products:search", "");
  const [categoryFilter, setCategoryFilter] = useRememberedListState<string>("products:category", "ALL");
  const [classificationFilter, setClassificationFilter] = useRememberedListState<string>("products:classification", "ALL");
  const [stockFilter, setStockFilter] = useRememberedListState<"ALL" | "LOW" | "OUT">("products:stock", "ALL");
  const [rewardFilter, setRewardFilter] = useRememberedListState<
    "ALL" | "ACTIVE" | "OVERRIDE" | "NONE"
  >("products:reward", "ALL");
  const [statusFilter, setStatusFilter] = useRememberedListState<
    "ALL" | "ACTIVE" | "INACTIVE"
  >("products:status", "ALL");
  const [productSort, setProductSort] = useRememberedListState<ProductSortState>("products:sort", {
    key: "name",
    direction: "asc",
  });
  const [productPage, setProductPage] = useRememberedListState("products:page", 1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const modalCloseTimerRef = useRef<number | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [packagingConversionProduct, setPackagingConversionProduct] =
    useState<Product | null>(null);
  const [packagingConversionForm, setPackagingConversionForm] =
    useState<ProductPackagingConversionForm>(EMPTY_PACKAGING_CONVERSION_FORM);
  const [packagingConversionError, setPackagingConversionError] = useState("");
  const [packagingConversionConfirmed, setPackagingConversionConfirmed] =
    useState(false);
  const [packagingConversionSaving, setPackagingConversionSaving] = useState(false);
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [skuGenerating, setSkuGenerating] = useState(false);
  const skuRequestRef = useRef(0);
  const [formStep, setFormStep] = useState<ProductFormStep>("INFO");

  const [quickCreateType, setQuickCreateType] = useState<
    "CATEGORY" | "CLASSIFICATION" | null
  >(null);
  const [quickCreateName, setQuickCreateName] = useState("");
  const [quickCreateError, setQuickCreateError] = useState("");
  const [quickCreateRewardEnabled, setQuickCreateRewardEnabled] = useState(false);
  const [quickCreateRewardAmount, setQuickCreateRewardAmount] = useState(0);
  const [quickEditClassificationId, setQuickEditClassificationId] = useState<number | null>(null);
  const [quickCreating, setQuickCreating] = useState(false);

  const [batchDrawerOpen, setBatchDrawerOpen] = useState(false);
  const [batchDrawerVisible, setBatchDrawerVisible] = useState(false);
  const [batchDrawerProduct, setBatchDrawerProduct] = useState<Product | null>(null);
  const [batchDrawerData, setBatchDrawerData] = useState<ProductBatchDrawerData | null>(null);
  const [batchDrawerLoading, setBatchDrawerLoading] = useState(false);
  const [batchDrawerError, setBatchDrawerError] = useState("");
  const batchDrawerCloseTimerRef = useRef<number | null>(null);


  const refreshInventoryValuation = async () => {
    if (!isOwner) return;

    try {
      setValuationLoading(true);
      setValuationError("");

      const response = await api.get("/products/valuation-summary");

      setValuationSummary(response.data as InventoryValuationSummary);
    } catch (error) {
      console.error("Gagal memuat rekonsiliasi nilai stok:", error);
      setValuationError(
        axios.isAxiosError(error)
          ? error.response?.data?.message ||
              "Rekonsiliasi nilai stok belum dapat dimuat."
          : "Rekonsiliasi nilai stok belum dapat dimuat.",
      );
    } finally {
      setValuationLoading(false);
    }
  };

  const refreshProducts = async () => {
    const response = await api.get("/products");
    setProducts(
      sortProductsAtoZ(Array.isArray(response.data) ? response.data : []),
    );

    if (isOwner) {
      await refreshInventoryValuation();
    }
  };

  useEffect(() => {
    let active = true;

    Promise.all([
      api.get("/products"),
      api.get("/categories"),
      api.get("/product-classifications"),
      api
        .get("/business-rules")
        .catch(() => ({ data: FALLBACK_BUSINESS_RULES })),
    ])
      .then(([
        productResponse,
        categoryResponse,
        classificationResponse,
        businessRulesResponse,
      ]) => {
        if (!active) return;

        setStudioCatalogError(false);
        setProducts(
          sortProductsAtoZ(
            Array.isArray(productResponse.data) ? productResponse.data : [],
          ),
        );
        setCategories(
          Array.isArray(categoryResponse.data) ? categoryResponse.data : [],
        );
        setClassifications(
          Array.isArray(classificationResponse.data)
            ? classificationResponse.data
            : [],
        );
        setBusinessRules(
          normalizeBusinessRulesSnapshot(businessRulesResponse.data),
        );
      })
      .catch((error) => {
        console.error("Gagal memuat halaman produk:", error);

        if (!active) return;

        setStudioCatalogError(true);
        toast.error(
          "Gagal memuat produk",
          "Data produk atau kategori belum dapat diambil.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  useEffect(() => {
    if (!isOwner) return;

    let active = true;

    api
      .get("/products/valuation-summary")
      .then((response) => {
        if (!active) return;
        setValuationSummary(response.data as InventoryValuationSummary);
        setValuationError("");
      })
      .catch((error) => {
        console.error("Gagal memuat rekonsiliasi nilai stok:", error);

        if (!active) return;

        setValuationError(
          axios.isAxiosError(error)
            ? error.response?.data?.message ||
                "Rekonsiliasi nilai stok belum dapat dimuat."
            : "Rekonsiliasi nilai stok belum dapat dimuat.",
        );
      })
      .finally(() => {
        if (active) setValuationLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOwner]);

  useEffect(() => {
    return () => {
      if (modalCloseTimerRef.current !== null) {
        window.clearTimeout(modalCloseTimerRef.current);
      }

      if (batchDrawerCloseTimerRef.current !== null) {
        window.clearTimeout(batchDrawerCloseTimerRef.current);
      }
    };
  }, []);

  const selectedCategory = useMemo(
    () =>
      categories.find((category) => category.id === Number(form.category_id)) ||
      null,
    [categories, form.category_id],
  );

  const isServiceForm = form.product_profile === "SERVICE";

  const linearUnitConfig = isServiceForm
    ? null
    : getFormDualUnitConfig(form);

  const allowedUnits = isServiceForm
    ? ["LAYANAN"]
    : linearUnitConfig
      ? [linearUnitConfig.baseUnit, linearUnitConfig.alternateUnit]
      : [];

  // Nama variabel legacy dipertahankan agar perubahan aman dan terbatas:
  // isRollCategory = profil kemasan dengan konversi manual.
  // isPipeCategory = profil kemasan yang boleh menonaktifkan satuan eceran.
  const isRollCategory =
    form.product_profile === "PACKAGED" &&
    Boolean(linearUnitConfig?.manualConversion);

  const isPipeCategory = form.product_profile === "PACKAGED";
  const hasLinearConversion = Boolean(linearUnitConfig);

  const selectedStockInputUnit =
    form.stock_input_unit || linearUnitConfig?.baseUnit || form.base_unit;

  const isMeterInput =
    isRollCategory && selectedStockInputUnit === linearUnitConfig?.baseUnit;

  const rollCount = Number(form.roll_count || 0);
  const manualRollConversionQty = Number(form.roll_conversion_qty || 0);
  const inferredRollConversionQty =
    isMeterInput && rollCount > 0 && Number(form.stock || 0) > 0
      ? roundDecimal(Number(form.stock || 0) / rollCount, 6)
      : 0;

  const conversionQty = linearUnitConfig
    ? (linearUnitConfig.fixedConversion ??
      (manualRollConversionQty > 0
        ? manualRollConversionQty
        : inferredRollConversionQty))
    : 1;

  const selectedInputMultiplier =
    linearUnitConfig &&
    selectedStockInputUnit === linearUnitConfig.alternateUnit
      ? conversionQty
      : 1;

  const isPumpCategory = selectedCategory?.name === "Pompa Air";

  // Klasifikasi dinamis tersedia untuk semua kategori tenant.
  const supportsClassification =
    !isServiceForm && Boolean(selectedCategory);

  const normalizedCurrentProductType = normalizeProductType(form.pump_type);
  const supportsControlBox =
    normalizedCurrentProductType === "SATELIT" ||
    normalizedCurrentProductType === "MOTOR_SATELIT";

  const supportsProductComponent =
    !isServiceForm &&
    (supportsControlBox || isFilterCategoryName(selectedCategory?.name));

  const controlBoxComponentKey = useMemo(
    () =>
      buildControlBoxComponentKey({
        brand: form.control_box_brand,
        power: form.control_box_power,
        phase: form.control_box_phase,
        model: form.control_box_model,
      }),
    [
      form.control_box_brand,
      form.control_box_model,
      form.control_box_phase,
      form.control_box_power,
    ],
  );

  const matchedControlBoxProduct = useMemo(
    () =>
      controlBoxComponentKey
        ? products.find(
            (product) => product.component_key === controlBoxComponentKey,
          ) || null
        : null,
    [controlBoxComponentKey, products],
  );

  const selectedExistingControlBoxProduct = useMemo(
    () =>
      products.find(
        (product) =>
          product.id === Number(form.control_box_component_product_id),
      ) || null,
    [form.control_box_component_product_id, products],
  );

  const selectedControlBoxProduct = useMemo(
    () => matchedControlBoxProduct || selectedExistingControlBoxProduct || null,
    [matchedControlBoxProduct, selectedExistingControlBoxProduct],
  );

  const hasSelectedExistingControlBox = Boolean(
    selectedExistingControlBoxProduct,
  );

  const generatedControlBoxDisplayName = useMemo(() => {
    const identity = [
      form.control_box_brand.trim(),
      form.control_box_power.trim(),
    ].filter(Boolean);

    return identity.length > 0 ? `Control Box ${identity.join(" ")}` : "";
  }, [form.control_box_brand, form.control_box_power]);

  const generatedControlBoxSku = useMemo(() => {
    const identity = [
      "CB",
      normalizeControlBoxKeyPart(form.control_box_brand),
      normalizeControlBoxKeyPart(form.control_box_power),
      normalizeControlBoxKeyPart(form.control_box_phase),
    ].filter(Boolean);

    return identity.length > 1 ? identity.join("-") : "";
  }, [form.control_box_brand, form.control_box_power, form.control_box_phase]);

  const controlBoxProductOptions = useMemo<SelectOption[]>(() => {
    const currentProductId = editingProduct?.id || 0;

    return products
      .filter((product) => product.is_active !== false)
      .filter((product) => product.id !== currentProductId)
      .filter((product) =>
        supportsControlBox ? isLikelyControlBoxProduct(product) : true,
      )
      .sort((first, second) =>
        first.name.localeCompare(second.name, "id"),
      )
      .map((product) => ({
        value: String(product.id),
        label: product.name,
        description: `${product.sku || "-"} · ${
          product.categories?.name || "Tanpa kategori"
        } · Stok ${formatNumber(product.stock)} ${product.base_unit || "PCS"}`,
      }));
  }, [editingProduct?.id, products, supportsControlBox]);

  const categoryOptions = useMemo<SelectOption[]>(
    () =>
      categories.map((category) => ({
        value: String(category.id),
        label: category.name,
      })),
    [categories],
  );

  const selectedClassification = useMemo(
    () =>
      classifications.find(
        (classification) =>
          classification.id === Number(form.classification_id || 0),
      ) || null,
    [classifications, form.classification_id],
  );

  const classificationOptions = useMemo<SelectOption[]>(() => {
    const selectedCategoryId = Number(form.category_id || 0);

    return classifications
      .filter((classification) => classification.is_active !== false)
      .filter(
        (classification) =>
          !classification.category_id ||
          !selectedCategoryId ||
          classification.category_id === selectedCategoryId,
      )
      .sort((first, second) =>
        first.name.localeCompare(second.name, "id"),
      )
      .map((classification) => ({
        value: String(classification.id),
        label: classification.name,
        description: classification.reward_enabled
          ? `THR/reward ${formatRupiah(classification.reward_amount)} per item`
          : classification.description || "Tanpa reward default",
      }));
  }, [classifications, form.category_id]);

  const displayProducts = useMemo(() => products, [products]);

  const inventoryMetrics = useMemo(() => {
    const activeProducts = displayProducts.filter(
      (product) => product.is_active !== false,
    );

    return activeProducts.reduce(
      (summary, product) => {
        const stock = Math.max(Number(product.stock || 0), 0);
        const minStock = Math.max(Number(product.min_stock || 0), 0);
        const serviceProduct = isServiceProduct(product);
        const fallbackValue =
          stock * Math.max(Number(product.cost_price || 0), 0);

        summary.totalProducts += 1;

        if (!serviceProduct) {
          summary.productValue += Number(
            product.inventory_value ?? fallbackValue,
          );

          if (stock <= 0) {
            summary.outOfStock += 1;
          } else if (stock <= minStock) {
            summary.lowStock += 1;
          }
        }

        return summary;
      },
      {
        totalProducts: 0,
        lowStock: 0,
        outOfStock: 0,
        productValue: 0,
      },
    );
  }, [displayProducts]);

  const canonicalProductValue = valuationSummary
    ? Number(valuationSummary.total_fifo_value || 0)
    : inventoryMetrics.productValue;

  const categoryFilterOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<number, number>();
    displayProducts.forEach((product) => {
      const categoryId = Number(product.category_id || product.categories?.id || 0);
      if (categoryId > 0) counts.set(categoryId, (counts.get(categoryId) || 0) + 1);
    });

    return [
      {
        value: "ALL",
        label: "Semua Kategori",
        description: `${displayProducts.length} produk`,
      },
      ...categories
        .slice()
        .sort((first, second) => first.name.localeCompare(second.name, "id"))
        .map((category) => ({
          value: String(category.id),
          label: category.name,
          description: `${counts.get(category.id) || 0} produk`,
        })),
    ];
  }, [categories, displayProducts]);

  const classificationFilterOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<number, number>();
    displayProducts.forEach((product) => {
      const classificationId = Number(
        product.classification_id || product.product_classification?.id || 0,
      );
      if (classificationId > 0) {
        counts.set(classificationId, (counts.get(classificationId) || 0) + 1);
      }
    });

    const withoutClassification = displayProducts.filter(
      (product) =>
        !Number(product.classification_id || product.product_classification?.id || 0),
    ).length;

    return [
      {
        value: "ALL",
        label: "Semua Klasifikasi",
        description: `${displayProducts.length} produk`,
      },
      ...classifications
        .slice()
        .sort((first, second) => first.name.localeCompare(second.name, "id"))
        .map((classification) => ({
          value: String(classification.id),
          label: classification.name,
          description: `${counts.get(classification.id) || 0} produk`,
        })),
      {
        value: "NONE",
        label: "Tanpa Klasifikasi",
        description: `${withoutClassification} produk`,
      },
    ];
  }, [classifications, displayProducts]);

  const rewardFilterOptions = useMemo<SelectOption[]>(() => {
    const activeCount = displayProducts.filter(
      (product) => Number(product.thr_amount_per_unit || 0) > 0,
    ).length;
    const overrideCount = displayProducts.filter(
      (product) => product.reward_mode === "ENABLED",
    ).length;
    const noneCount = displayProducts.length - activeCount;

    return [
      { value: "ALL", label: "Semua Reward", description: `${displayProducts.length} produk` },
      { value: "ACTIVE", label: "Reward Aktif", description: `${activeCount} produk` },
      { value: "OVERRIDE", label: "Nominal Khusus", description: `${overrideCount} produk` },
      { value: "NONE", label: "Tanpa Reward", description: `${noneCount} produk` },
    ];
  }, [displayProducts]);

  const stockFilterOptions = useMemo<SelectOption[]>(() => {
    const lowCount = displayProducts.filter((product) => {
      if (isServiceProduct(product)) return false;

      const stock = Number(product.stock || 0);
      const minStock = Number(product.min_stock || 0);
      return stock > 0 && stock <= minStock;
    }).length;
    const outCount = displayProducts.filter(
      (product) =>
        !isServiceProduct(product) && Number(product.stock || 0) <= 0,
    ).length;

    return [
      {
        value: "ALL",
        label: "Semua Stok",
        description: `${displayProducts.length} produk`,
      },
      {
        value: "LOW",
        label: "Stok Menipis",
        description: `${lowCount} produk`,
      },
      {
        value: "OUT",
        label: "Stok Habis",
        description: `${outCount} produk`,
      },
    ];
  }, [displayProducts]);

  const statusFilterOptions = useMemo<SelectOption[]>(() => {
    const activeCount = displayProducts.filter(
      (product) => product.is_active !== false,
    ).length;
    const inactiveCount = displayProducts.length - activeCount;

    return [
      {
        value: "ALL",
        label: "Semua Status",
        description: `${displayProducts.length} produk`,
      },
      {
        value: "ACTIVE",
        label: "Aktif",
        description: `${activeCount} produk`,
      },
      {
        value: "INACTIVE",
        label: "Nonaktif",
        description: `${inactiveCount} produk`,
      },
    ];
  }, [displayProducts]);

  const filteredProducts = useMemo(() => {
    // Fokus notifikasi hanya mengubah daftar yang terlihat, bukan filter tersimpan.
    if (notificationProductId > 0) {
      return displayProducts.filter((product) => product.id === notificationProductId);
    }
    const keyword = search.trim();

    const filtered = displayProducts.filter((product) => {
      const stock = Number(product.stock || 0);
      const minStock = Number(product.min_stock || 0);

      const productCategoryId = String(
        product.category_id || product.categories?.id || "",
      );
      const productClassificationId = String(
        product.classification_id || product.product_classification?.id || "",
      );
      const effectiveReward = Number(product.thr_amount_per_unit || 0);

      const matchesCategory =
        categoryFilter === "ALL" || productCategoryId === categoryFilter;
      const matchesClassification =
        classificationFilter === "ALL"
          ? true
          : classificationFilter === "NONE"
            ? !productClassificationId
            : productClassificationId === classificationFilter;
      const matchesStatus =
        statusFilter === "ALL"
          ? true
          : statusFilter === "ACTIVE"
            ? product.is_active !== false
            : product.is_active === false;
      const matchesReward =
        rewardFilter === "ALL"
          ? true
          : rewardFilter === "ACTIVE"
            ? effectiveReward > 0
            : rewardFilter === "OVERRIDE"
              ? product.reward_mode === "ENABLED"
              : effectiveReward <= 0;

      const matchesSearch = productMatchesSmartSearch(product, keyword);

      const matchesStock =
        stockFilter === "ALL"
          ? true
          : isServiceProduct(product)
            ? false
            : stockFilter === "LOW"
              ? stock > 0 && stock <= minStock
              : stock <= 0;

      return (
        matchesCategory &&
        matchesClassification &&
        matchesStatus &&
        matchesReward &&
        matchesSearch &&
        matchesStock
      );
    });

    return sortProducts(filtered, productSort);
  }, [
    categoryFilter,
    classificationFilter,
    displayProducts,
    notificationProductId,
    productSort,
    rewardFilter,
    search,
    statusFilter,
    stockFilter,
  ]);

  const totalProductPages = Math.max(
    1,
    Math.ceil(filteredProducts.length / PRODUCT_TABLE_PAGE_SIZE),
  );
  const safeProductPage = Math.min(productPage, totalProductPages);
  const firstPaginatedProductNumber =
    filteredProducts.length === 0
      ? 0
      : (safeProductPage - 1) * PRODUCT_TABLE_PAGE_SIZE + 1;
  const lastPaginatedProductNumber = Math.min(
    safeProductPage * PRODUCT_TABLE_PAGE_SIZE,
    filteredProducts.length,
  );

  const paginatedProducts = useMemo(() => {
    const startIndex = (safeProductPage - 1) * PRODUCT_TABLE_PAGE_SIZE;

    return filteredProducts.slice(
      startIndex,
      startIndex + PRODUCT_TABLE_PAGE_SIZE,
    );
  }, [filteredProducts, safeProductPage]);

  const productPaginationPages = useMemo(() => {
    const pages = new Set<number>([1, totalProductPages]);

    for (let page = safeProductPage - 1; page <= safeProductPage + 1; page += 1) {
      if (page >= 1 && page <= totalProductPages) {
        pages.add(page);
      }
    }

    return Array.from(pages).sort((a, b) => a - b);
  }, [safeProductPage, totalProductPages]);

  const hasValidInputMultiplier = selectedInputMultiplier > 0;

  // Produk linear selalu disimpan dalam METER. Satuan input hanya mengatur
  // cara owner mengisi dan urutan tampilan stok.
  const canonicalStock = hasLinearConversion
    ? hasValidInputMultiplier
      ? roundDecimal(Number(form.stock || 0) * selectedInputMultiplier, 6)
      : 0
    : Number(form.stock || 0);

  const canonicalMinStock = hasLinearConversion
    ? hasValidInputMultiplier
      ? roundDecimal(Number(form.min_stock || 0) * selectedInputMultiplier, 6)
      : 0
    : Number(form.min_stock || 0);

  const canonicalCostPrice = hasLinearConversion
    ? hasValidInputMultiplier
      ? roundDecimal(Number(form.cost_price || 0) / selectedInputMultiplier, 6)
      : 0
    : Number(form.cost_price || 0);

  const controlBoxAllocatedCost =
    supportsProductComponent &&
    form.has_control_box &&
    form.control_box_included_on_purchase
      ? Number(form.control_box_default_cost || 0) *
        Number(form.control_box_quantity || 1)
      : 0;

  const mainProductCostPrice = hasLinearConversion
    ? canonicalCostPrice
    : Math.max(Number(form.cost_price || 0) - controlBoxAllocatedCost, 0);

  const meterGeneralPrice = hasLinearConversion
    ? Number(form.meter_selling_price || 0)
    : Number(form.selling_price || 0);

  const meterCustomerPrice = hasLinearConversion
    ? Number(form.meter_customer_price || 0)
    : Number(form.customer_price || 0);

  const alternateGeneralPrice = hasLinearConversion
    ? Number(form.alternate_selling_price || 0)
    : 0;

  const alternateCustomerPrice = hasLinearConversion
    ? Number(form.alternate_customer_price || 0)
    : 0;

  const alternateGeneralEquivalentBasePrice =
    hasLinearConversion && conversionQty > 0
      ? alternateGeneralPrice / conversionQty
      : 0;
  const alternateCustomerEquivalentBasePrice =
    hasLinearConversion && conversionQty > 0
      ? alternateCustomerPrice / conversionQty
      : 0;
  const alternateGeneralPremiumPercent =
    meterGeneralPrice > 0 && alternateGeneralEquivalentBasePrice > 0
      ? ((alternateGeneralEquivalentBasePrice / meterGeneralPrice) - 1) * 100
      : null;
  const alternateCustomerPremiumPercent =
    meterCustomerPrice > 0 && alternateCustomerEquivalentBasePrice > 0
      ? ((alternateCustomerEquivalentBasePrice / meterCustomerPrice) - 1) * 100
      : null;
  const measuredPremiumLabel =
    form.measurement_type === "LENGTH" ? "premium potong" : "premium eceran";

  const recommendedPrice = getSuggestedProductPrices(
    mainProductCostPrice,
    form.pump_type,
    businessRules,
  );

  const generalProfit =
    Number(form.selling_price || 0) - mainProductCostPrice;
  const registeredProfit =
    Number(form.customer_price || 0) - mainProductCostPrice;

  const meterGeneralProfit = meterGeneralPrice - canonicalCostPrice;
  const meterCustomerProfit = meterCustomerPrice - canonicalCostPrice;
  const alternateUnitCost = canonicalCostPrice * conversionQty;
  const alternateGeneralProfit = alternateGeneralPrice - alternateUnitCost;
  const alternateCustomerProfit = alternateCustomerPrice - alternateUnitCost;

  const automaticThrAmount =
    form.reward_mode === "DISABLED"
      ? 0
      : form.reward_mode === "ENABLED"
        ? Math.max(Number(form.reward_amount_override || 0), 0)
        : selectedClassification?.reward_enabled
          ? Math.max(Number(selectedClassification.reward_amount || 0), 0)
          : 0;

  const createModeStockEnabled = isServiceForm
    ? false
    : editingProduct
      ? true
      : form.opening_stock_enabled;

  const submitStock = createModeStockEnabled
    ? hasLinearConversion
      ? canonicalStock
      : Number(form.stock)
    : 0;

  const priceUnitLabel = selectedStockInputUnit || form.base_unit || "SATUAN";

  const openBatchDrawer = async (product: Product) => {
    if (!isOwner) return;

    if (batchDrawerCloseTimerRef.current !== null) {
      window.clearTimeout(batchDrawerCloseTimerRef.current);
      batchDrawerCloseTimerRef.current = null;
    }

    setBatchDrawerProduct(product);
    setBatchDrawerData(null);
    setBatchDrawerError("");
    setBatchDrawerLoading(true);
    setBatchDrawerOpen(true);
    setBatchDrawerVisible(false);

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setBatchDrawerVisible(true);
      });
    });

    try {
      const response = await api.get<ProductBatchDrawerData>(
        `/products/${product.id}/batches`,
      );

      setBatchDrawerData(response.data);
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal memuat detail batch produk"
        : "Gagal memuat detail batch produk";

      setBatchDrawerError(message);
    } finally {
      setBatchDrawerLoading(false);
    }
  };

  const closeBatchDrawer = () => {
    setBatchDrawerVisible(false);

    batchDrawerCloseTimerRef.current = window.setTimeout(() => {
      setBatchDrawerOpen(false);
      setBatchDrawerProduct(null);
      setBatchDrawerData(null);
      setBatchDrawerError("");
      setBatchDrawerLoading(false);
      batchDrawerCloseTimerRef.current = null;
    }, 220);
  };


  const applyGeneratedSku = async (categoryId: string) => {
    if (editingProduct) return;

    const cleanCategoryId = String(categoryId || "").trim();
    const requestId = skuRequestRef.current + 1;
    skuRequestRef.current = requestId;

    if (!cleanCategoryId) {
      setForm((current) => ({ ...current, sku: "" }));
      setSkuGenerating(false);
      return;
    }

    try {
      setSkuGenerating(true);

      const response = await api.get("/products/next-sku", {
        params: { category_id: cleanCategoryId },
      });

      if (skuRequestRef.current !== requestId) return;

      const nextSku = String(response.data?.sku || "").trim();

      setForm((current) => ({
        ...current,
        sku: nextSku,
      }));
    } catch (error) {
      console.error("Gagal membuat SKU otomatis:", error);

      if (skuRequestRef.current !== requestId) return;

      setForm((current) => ({ ...current, sku: "" }));
      toast.warning(
        "SKU otomatis gagal dibuat",
        "Pilih ulang kategori atau coba simpan lagi. Backend tetap akan membuat SKU saat produk disimpan.",
      );
    } finally {
      if (skuRequestRef.current === requestId) {
        setSkuGenerating(false);
      }
    }
  };

  const showModal = () => {
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }

    setIsModalOpen(true);
    setModalVisible(false);

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setModalVisible(true);
      });
    });
  };

  const openAddModal = () => {
    setEditingProduct(null);
    skuRequestRef.current += 1;
    setSkuGenerating(false);
    setForm(EMPTY_FORM);
    setFormError("");
    setFormStep("INFO");
    showModal();
  };

  const openEditModal = (product: Product) => {
    const productProfile = inferProductProfile(product);
    const measurementType = inferMeasurementType(product);
    const config = getProductDualUnitConfig(product);

    const meterUnit = config
      ? product.product_units?.find(
          (unit) => unit.unit_name.toUpperCase() === config.baseUnit,
        )
      : undefined;

    const alternateUnit = config
      ? product.product_units?.find(
          (unit) => unit.unit_name.toUpperCase() === config.alternateUnit,
        )
      : undefined;

    const storedBaseUnit = String(product.base_unit || "")
      .trim()
      .toUpperCase();

    const storedDisplayUnit = String(
      product.stock_display_unit || storedBaseUnit,
    )
      .trim()
      .toUpperCase();

    const editInputUnit = config
      ? [config.baseUnit, config.alternateUnit].includes(storedDisplayUnit)
        ? storedDisplayUnit
        : config.baseUnit
      : storedDisplayUnit || storedBaseUnit || "PCS";

    const isLegacyAlternateBase = Boolean(
      config && storedBaseUnit === config.alternateUnit,
    );

    const meterConversion = Number(meterUnit?.conversion_qty || 0);
    const alternateConversion = Number(alternateUnit?.conversion_qty || 0);

    const existingConversion = config
      ? (config.fixedConversion ??
        (isLegacyAlternateBase
          ? meterConversion > 0
            ? roundDecimal(1 / meterConversion, 6)
            : 0
          : alternateConversion))
      : 1;

    const storedStockValue = Number(product.stock || 0);
    const storedMinStockValue = Number(product.min_stock || 0);
    const storedCostValue = Number(product.cost_price || 0);

    // Produk lama mungkin masih menyimpan stok dengan satuan kemasan sebagai base.
    // Saat dibuka, nilainya dinormalisasi ke satuan dasar tanpa mengubah tampilan input.
    const canonicalStockValue = isLegacyAlternateBase
      ? storedStockValue * existingConversion
      : storedStockValue;
    const canonicalMinStockValue = isLegacyAlternateBase
      ? storedMinStockValue * existingConversion
      : storedMinStockValue;
    const canonicalCostValue = isLegacyAlternateBase
      ? existingConversion > 0
        ? storedCostValue / existingConversion
        : storedCostValue
      : storedCostValue;

    const displayMultiplier =
      config && editInputUnit === config.alternateUnit ? existingConversion : 1;

    const displayedStock =
      displayMultiplier > 0
        ? roundDecimal(canonicalStockValue / displayMultiplier, 6)
        : canonicalStockValue;

    const displayedMinStock =
      displayMultiplier > 0
        ? roundDecimal(canonicalMinStockValue / displayMultiplier, 6)
        : canonicalMinStockValue;

    const displayedCost = roundDecimal(
      canonicalCostValue * displayMultiplier,
      2,
    );

    const existingRollCount =
      config?.manualConversion &&
      editInputUnit === config.baseUnit &&
      existingConversion > 0
        ? roundDecimal(canonicalStockValue / existingConversion, 6)
        : 0;

    const activeComponent = (product.parent_components || []).find(
      (component) => component.is_active !== false,
    );
    const parsedControlBoxIdentity = parseControlBoxComponentKey(
      activeComponent?.component_product?.component_key,
    );

    setEditingProduct(product);
    skuRequestRef.current += 1;
    setSkuGenerating(false);
    setFormError("");
    setFormStep("INFO");
    setForm({
      category_id: product.category_id ? String(product.category_id) : "",
      sku: product.sku || "",
      name: product.name || "",
      item_type:
        String(product.item_type || "STOCK").toUpperCase() === "SERVICE"
          ? "SERVICE"
          : "STOCK",
      track_stock:
        String(product.item_type || "STOCK").toUpperCase() === "SERVICE"
          ? false
          : product.track_stock !== false,
      allow_custom_price:
        String(product.item_type || "STOCK").toUpperCase() === "SERVICE"
          ? product.allow_custom_price !== false
          : false,
      product_profile: productProfile,
      measurement_type: measurementType,
      package_unit: config?.alternateUnit || "DUS",
      base_unit:
        String(product.item_type || "STOCK").toUpperCase() === "SERVICE"
          ? "LAYANAN"
          : config?.baseUnit || storedBaseUnit || editInputUnit,
      stock_input_unit: editInputUnit,
      opening_stock_enabled: false,
      stock: displayedStock,
      cost_price:
        !config && activeComponent?.included_on_purchase
          ? getDisplayCostPrice(product)
          : displayedCost,
      selling_price: Number(product.selling_price || 0),
      min_stock: displayedMinStock,
      classification_id: product.classification_id
        ? String(product.classification_id)
        : product.product_classification?.id
          ? String(product.product_classification.id)
          : "",
      pump_type: normalizeProductType(
        product.product_classification?.code || product.pump_type,
      ),
      reward_mode:
        product.reward_mode === "ENABLED" ||
        product.reward_mode === "DISABLED"
          ? product.reward_mode
          : "INHERIT",
      reward_amount_override: Number(product.reward_amount_override || 0),
      customer_price: Number(product.customer_price || 0),
      roll_conversion_qty: existingConversion,
      roll_count: existingRollCount,
      meter_selling_price: Number(
        meterUnit?.selling_price ?? product.selling_price ?? 0,
      ),
      meter_customer_price: Number(
        meterUnit?.customer_price ?? product.customer_price ?? 0,
      ),
      alternate_selling_price: Number(alternateUnit?.selling_price || 0),
      alternate_customer_price: Number(alternateUnit?.customer_price || 0),
      pipe_meter_sellable:
        productProfile === "PACKAGED" ? meterUnit?.is_sellable !== false : true,
      has_control_box: Boolean(activeComponent),
      control_box_component_product_id: activeComponent
        ? String(activeComponent.component_product_id)
        : "",
      control_box_name:
        activeComponent?.component_product?.name ||
        (product.name ? `Control Box ${product.name}` : ""),
      control_box_brand: parsedControlBoxIdentity.brand,
      control_box_power: parsedControlBoxIdentity.power,
      control_box_phase: parsedControlBoxIdentity.phase,
      control_box_model: parsedControlBoxIdentity.model,
      control_box_quantity: Number(activeComponent?.quantity || 1),
      control_box_included_on_purchase: Boolean(
        activeComponent?.included_on_purchase,
      ),
      control_box_default_on_sale: Boolean(activeComponent?.default_on_sale),
      control_box_optional_on_sale:
        activeComponent?.optional_on_sale !== false,
      control_box_default_cost: Number(
        activeComponent?.default_cost_amount || 0,
      ),
      control_box_sellable_separately:
        activeComponent?.component_product?.product_units?.some(
          (unit) => unit.is_sellable !== false,
        ) ?? true,
      control_box_selling_price: Number(
        activeComponent?.component_product?.selling_price || 0,
      ),
      control_box_customer_price: Number(
        activeComponent?.component_product?.customer_price || 0,
      ),
    });
    showModal();
  };

  const closeModal = () => {
    setModalVisible(false);

    modalCloseTimerRef.current = window.setTimeout(() => {
      setIsModalOpen(false);
      setEditingProduct(null);
      setSkuGenerating(false);
      setFormError("");
      setFormStep("INFO");
      setQuickCreateType(null);
      setQuickCreateName("");
      setQuickCreateRewardEnabled(false);
      setQuickCreateRewardAmount(0);
      modalCloseTimerRef.current = null;
    }, 180);
  };

  const openPackagingConversion = (product: Product) => {
    const currentProfile = inferProductProfile(product);
    const currentItemType = String(product.item_type || "STOCK").toUpperCase();

    if (currentProfile !== "UNIT" || currentItemType !== "STOCK") {
      toast.warning(
        "Konversi tidak tersedia",
        "Konversi khusus ini hanya berlaku untuk produk stok Per Item yang sebenarnya mewakili satu kemasan.",
      );
      return;
    }

    const currentBaseUnit = String(product.base_unit || "PAK")
      .trim()
      .toUpperCase();
    const packageUnit = currentBaseUnit || "PAK";
    const packagePriceUnit = (product.product_units || []).find(
      (unit) =>
        String(unit.unit_name || "").trim().toUpperCase() === packageUnit,
    );

    setPackagingConversionProduct(product);
    setPackagingConversionError("");
    setPackagingConversionConfirmed(false);
    setPackagingConversionForm({
      base_unit: packageUnit === "PCS" ? "ITEM" : "PCS",
      package_unit: packageUnit,
      conversion_qty: 100,
      base_selling_price: 0,
      base_customer_price: 0,
      package_selling_price: Number(
        packagePriceUnit?.selling_price ?? product.selling_price ?? 0,
      ),
      package_customer_price: Number(
        packagePriceUnit?.customer_price ?? product.customer_price ?? 0,
      ),
      stock_display_unit: packageUnit,
    });
  };

  const closePackagingConversion = () => {
    if (packagingConversionSaving) return;

    setPackagingConversionProduct(null);
    setPackagingConversionError("");
    setPackagingConversionConfirmed(false);
    setPackagingConversionForm(EMPTY_PACKAGING_CONVERSION_FORM);
  };

  const handlePackagingConversion = async () => {
    if (!packagingConversionProduct) return;

    const baseUnit = packagingConversionForm.base_unit.trim().toUpperCase();
    const packageUnit = packagingConversionForm.package_unit.trim().toUpperCase();
    const conversionQty = Number(packagingConversionForm.conversion_qty || 0);

    if (!baseUnit || !packageUnit || baseUnit === packageUnit) {
      setPackagingConversionError(
        "Satuan eceran dan satuan kemasan wajib diisi serta harus berbeda.",
      );
      return;
    }

    if (conversionQty <= 1) {
      setPackagingConversionError(
        "Isi jumlah eceran dalam satu kemasan. Nilainya harus lebih dari 1.",
      );
      return;
    }

    if (Number(packagingConversionForm.base_selling_price || 0) <= 0) {
      setPackagingConversionError("Harga jual eceran wajib lebih dari nol.");
      return;
    }

    if (Number(packagingConversionForm.package_selling_price || 0) <= 0) {
      setPackagingConversionError("Harga jual satu kemasan wajib lebih dari nol.");
      return;
    }

    if (!packagingConversionConfirmed) {
      setPackagingConversionError(
        "Centang konfirmasi migrasi histori sebelum menjalankan konversi.",
      );
      return;
    }

    try {
      setPackagingConversionSaving(true);
      setPackagingConversionError("");

      const response = await api.post(
        `/products/${packagingConversionProduct.id}/convert-to-packaged`,
        {
          base_unit: baseUnit,
          package_unit: packageUnit,
          conversion_qty: conversionQty,
          base_selling_price: packagingConversionForm.base_selling_price,
          base_customer_price: packagingConversionForm.base_customer_price,
          package_selling_price: packagingConversionForm.package_selling_price,
          package_customer_price: packagingConversionForm.package_customer_price,
          stock_display_unit: packagingConversionForm.stock_display_unit,
          allow_history_migration: packagingConversionConfirmed,
        },
      );

      setPackagingConversionProduct(null);
      setPackagingConversionForm(EMPTY_PACKAGING_CONVERSION_FORM);
      setPackagingConversionError("");
      setPackagingConversionConfirmed(false);
      closeModal();
      await refreshProducts();

      toast.success(
        "Cara jual berhasil dikonversi",
        response.data?.message ||
          `${packagingConversionProduct.name} sekarang dapat dijual per eceran maupun kemasan.`,
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Konversi cara jual gagal."
        : "Konversi cara jual gagal.";

      setPackagingConversionError(message);
    } finally {
      setPackagingConversionSaving(false);
    }
  };

  const handleProductProfileChange = (nextProfile: ProductProfile) => {
    if (editingProduct) {
      toast.warning(
        "Cara jual dikunci",
        "Cara jual tidak dapat diubah setelah produk dibuat agar stok, satuan, dan histori tetap aman.",
      );
      return;
    }

    setForm((current) => {
      if (nextProfile === "SERVICE") {
        return {
          ...current,
          product_profile: "SERVICE",
          item_type: "SERVICE",
          track_stock: false,
          allow_custom_price: true,
          measurement_type: "LENGTH",
          package_unit: "LAYANAN",
          base_unit: "LAYANAN",
          stock_input_unit: "LAYANAN",
          opening_stock_enabled: false,
          stock: 0,
          min_stock: 0,
          cost_price: 0,
          classification_id: "",
          pump_type: "",
          reward_mode: "DISABLED",
          reward_amount_override: 0,
          roll_conversion_qty: 0,
          roll_count: 0,
          meter_selling_price: 0,
          meter_customer_price: 0,
          alternate_selling_price: 0,
          alternate_customer_price: 0,
          pipe_meter_sellable: false,
          has_control_box: false,
          control_box_component_product_id: "",
          control_box_name: "",
          control_box_brand: "",
          control_box_power: "",
          control_box_phase: "",
          control_box_model: "",
          control_box_quantity: 1,
          control_box_included_on_purchase: false,
          control_box_default_on_sale: false,
          control_box_optional_on_sale: true,
          control_box_default_cost: 0,
          control_box_sellable_separately: false,
          control_box_selling_price: 0,
          control_box_customer_price: 0,
        };
      }

      if (nextProfile === "MEASURED") {
        const measurementType = current.measurement_type || "LENGTH";
        const config = MEASUREMENT_UNIT_CONFIG[measurementType];

        return {
          ...current,
          product_profile: "MEASURED",
          item_type: "STOCK",
          track_stock: true,
          allow_custom_price: false,
          base_unit: config.baseUnit,
          package_unit: config.alternateUnit,
          stock_input_unit: config.baseUnit,
          roll_conversion_qty: config.fixedConversion || 0,
          roll_count: 0,
          pipe_meter_sellable: true,
          reward_mode:
            current.reward_mode === "DISABLED" ? "INHERIT" : current.reward_mode,
        };
      }

      if (nextProfile === "PACKAGED") {
        const baseUnit =
          current.base_unit && current.base_unit !== "LAYANAN"
            ? current.base_unit
            : "PCS";
        const packageUnit =
          current.package_unit && current.package_unit !== "LAYANAN"
            ? current.package_unit
            : "DUS";

        return {
          ...current,
          product_profile: "PACKAGED",
          item_type: "STOCK",
          track_stock: true,
          allow_custom_price: false,
          base_unit: baseUnit,
          package_unit: packageUnit,
          stock_input_unit: baseUnit,
          roll_conversion_qty:
            Number(current.roll_conversion_qty || 0) > 0
              ? current.roll_conversion_qty
              : 1,
          roll_count: 0,
          pipe_meter_sellable: true,
          reward_mode:
            current.reward_mode === "DISABLED" ? "INHERIT" : current.reward_mode,
        };
      }

      const baseUnit =
        current.base_unit && current.base_unit !== "LAYANAN"
          ? current.base_unit
          : "PCS";

      return {
        ...current,
        product_profile: "UNIT",
        item_type: "STOCK",
        track_stock: true,
        allow_custom_price: false,
        base_unit: baseUnit,
        package_unit: "DUS",
        stock_input_unit: baseUnit,
        roll_conversion_qty: 0,
        roll_count: 0,
        meter_selling_price: 0,
        meter_customer_price: 0,
        alternate_selling_price: 0,
        alternate_customer_price: 0,
        pipe_meter_sellable: false,
        reward_mode:
          current.reward_mode === "DISABLED" ? "INHERIT" : current.reward_mode,
      };
    });

    setFormError("");
  };

  const handleMeasurementTypeChange = (value: string) => {
    if (editingProduct) return;

    const measurementType = normalizeMeasurementTypeValue(value);
    const config = MEASUREMENT_UNIT_CONFIG[measurementType];

    setForm((current) => ({
      ...current,
      product_profile: "MEASURED",
      item_type: "STOCK",
      measurement_type: measurementType,
      base_unit: config.baseUnit,
      package_unit: config.alternateUnit,
      stock_input_unit: config.baseUnit,
      roll_conversion_qty: config.fixedConversion || 0,
      roll_count: 0,
      pipe_meter_sellable: true,
    }));
  };

  const handleDeleteSelectedCategory = async () => {
    if (!selectedCategory) return;

    const confirmed = await confirm({
      title: "Hapus Kategori?",
      message:
        `Kategori "${selectedCategory.name}" hanya dapat dihapus jika belum dipakai oleh produk atau klasifikasi. Data transaksi tidak akan diubah.`,
      confirmText: "Hapus Kategori",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      await api.delete(`/categories/${selectedCategory.id}`);

      setCategories((current) =>
        current.filter((category) => category.id !== selectedCategory.id),
      );

      setForm((current) => ({
        ...current,
        category_id: "",
        sku: editingProduct ? current.sku : "",
        classification_id: "",
        pump_type: "",
      }));

      toast.success(
        "Kategori berhasil dihapus",
        `"${selectedCategory.name}" sudah dihapus dari master kategori.`,
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Kategori tidak dapat dihapus."
        : "Kategori tidak dapat dihapus.";

      toast.error("Gagal menghapus kategori", message);
    }
  };

  const handleCategoryChange = (categoryId: string) => {
    setForm((current) => ({
      ...current,
      category_id: categoryId,
      sku: editingProduct ? current.sku : "",
      classification_id: (() => {
        const currentClassification = classifications.find(
          (item) => item.id === Number(current.classification_id || 0),
        );

        if (!currentClassification) return "";
        if (!currentClassification.category_id) return current.classification_id;
        return currentClassification.category_id === Number(categoryId)
          ? current.classification_id
          : "";
      })(),
      pump_type: (() => {
        const currentClassification = classifications.find(
          (item) => item.id === Number(current.classification_id || 0),
        );

        if (!currentClassification) return "";
        if (!currentClassification.category_id) return currentClassification.code;
        return currentClassification.category_id === Number(categoryId)
          ? currentClassification.code
          : "";
      })(),
    }));

    if (!editingProduct) {
      void applyGeneratedSku(categoryId);
    }
  };

  const handleClassificationChange = (
    value: string,
    providedClassification?: ProductClassification,
  ) => {
    const classification = providedClassification || classifications.find(
      (item) => item.id === Number(value || 0),
    );
    const normalizedValue = normalizeProductType(classification?.code);
    const nextSupportsControlBox =
      normalizedValue === "SATELIT" || normalizedValue === "MOTOR_SATELIT";

    setForm((current) => {
      const baseUpdate = {
        ...current,
        classification_id: classification ? String(classification.id) : "",
        pump_type: normalizedValue,
      };

      if (!nextSupportsControlBox) {
        return {
          ...baseUpdate,
          has_control_box: false,
          control_box_component_product_id: "",
          control_box_quantity: 1,
          control_box_included_on_purchase: false,
          control_box_default_on_sale: false,
          control_box_optional_on_sale: true,
          control_box_default_cost: 0,
          control_box_name: "",
          control_box_brand: "",
          control_box_power: "",
          control_box_phase: "",
          control_box_model: "",
          control_box_sellable_separately: true,
          control_box_selling_price: 0,
          control_box_customer_price: 0,
        };
      }

      const wasSupported =
        normalizeProductType(current.pump_type) === "SATELIT" ||
        normalizeProductType(current.pump_type) === "MOTOR_SATELIT";

      if (wasSupported) return baseUpdate;

      const isCompletePump = normalizedValue === "SATELIT";

      return {
        ...baseUpdate,
        has_control_box: false,
        control_box_component_product_id: "",
        control_box_quantity: 1,
        control_box_included_on_purchase: isCompletePump,
        control_box_default_on_sale: isCompletePump,
        control_box_optional_on_sale: true,
        control_box_default_cost: isCompletePump ? 100_000 : 0,
        control_box_name: "",
        control_box_brand: "",
        control_box_power: "",
        control_box_phase: "",
        control_box_model: "",
        control_box_sellable_separately: true,
        control_box_selling_price: 0,
        control_box_customer_price: 0,
      };
    });
  };

  const handleStockInputUnitChange = (nextUnit: string) => {
    if (!linearUnitConfig) {
      setForm((current) => ({
        ...current,
        stock_input_unit: nextUnit,
        base_unit: nextUnit,
      }));
      return;
    }

    const currentMultiplier =
      selectedStockInputUnit === linearUnitConfig.alternateUnit
        ? conversionQty
        : 1;

    const nextMultiplier =
      nextUnit === linearUnitConfig.alternateUnit ? conversionQty : 1;

    if (currentMultiplier <= 0 || nextMultiplier <= 0) {
      setForm((current) => ({
        ...current,
        stock_input_unit: nextUnit,
        base_unit: linearUnitConfig.baseUnit,
      }));
      return;
    }

    setForm((current) => {
      const stockInMeter = Number(current.stock || 0) * currentMultiplier;
      const minStockInMeter =
        Number(current.min_stock || 0) * currentMultiplier;
      const costPerMeter = Number(current.cost_price || 0) / currentMultiplier;

      const nextStock = roundDecimal(stockInMeter / nextMultiplier, 6);

      return {
        ...current,
        base_unit: linearUnitConfig.baseUnit,
        stock_input_unit: nextUnit,
        stock: nextStock,
        min_stock: roundDecimal(minStockInMeter / nextMultiplier, 6),
        cost_price: roundDecimal(costPerMeter * nextMultiplier, 2),
        roll_conversion_qty:
          linearUnitConfig.alternateUnit === "ROLL"
            ? conversionQty
            : current.roll_conversion_qty,
        roll_count:
          linearUnitConfig.alternateUnit === "ROLL" &&
          nextUnit === linearUnitConfig.baseUnit &&
          conversionQty > 0
            ? roundDecimal(stockInMeter / conversionQty, 6)
            : current.roll_count,
      };
    });
  };

  const openQuickCreate = (type: "CATEGORY" | "CLASSIFICATION") => {
    setQuickEditClassificationId(null);
    setQuickCreateName("");
    setQuickCreateError("");
    setQuickCreateRewardEnabled(false);
    setQuickCreateRewardAmount(0);
    setQuickCreateType(type);
    setFormError("");
  };

  const openSelectedClassificationEditor = () => {
    if (!selectedClassification) {
      toast.warning(
        "Pilih klasifikasi",
        "Pilih klasifikasi yang ingin diedit terlebih dahulu.",
      );
      return;
    }

    setQuickEditClassificationId(selectedClassification.id);
    setQuickCreateName(selectedClassification.name);
    setQuickCreateError("");
    setQuickCreateRewardEnabled(Boolean(selectedClassification.reward_enabled));
    setQuickCreateRewardAmount(Number(selectedClassification.reward_amount || 0));
    setQuickCreateType("CLASSIFICATION");
    setFormError("");
  };

  const handleQuickCreate = async () => {
    const cleanName = quickCreateName.trim();

    if (!cleanName) {
      setQuickCreateError(
        quickCreateType === "CATEGORY"
          ? "Nama kategori wajib diisi."
          : "Nama klasifikasi wajib diisi.",
      );
      return;
    }

    if (quickCreateType === "CLASSIFICATION") {
      if (!form.category_id) {
        setQuickCreateError("Pilih kategori produk terlebih dahulu.");
        return;
      }

      if (quickCreateRewardEnabled && quickCreateRewardAmount <= 0) {
        setQuickCreateError(
          "Nominal THR/reward wajib lebih dari 0 ketika diaktifkan.",
        );
        return;
      }

      try {
        setQuickCreating(true);
        const payload = {
          category_id: Number(form.category_id),
          name: cleanName,
          reward_enabled: quickCreateRewardEnabled,
          reward_amount: quickCreateRewardEnabled
            ? Number(quickCreateRewardAmount)
            : 0,
        };
        const response = quickEditClassificationId
          ? await api.put(
              `/product-classifications/${quickEditClassificationId}`,
              payload,
            )
          : await api.post("/product-classifications", payload);

        const saved = response.data as ProductClassification;
        setClassifications((current) => {
          const withoutSaved = current.filter((item) => item.id !== saved.id);
          return [...withoutSaved, saved].sort((first, second) =>
            first.name.localeCompare(second.name, "id"),
          );
        });
        handleClassificationChange(String(saved.id), saved);

        if (!editingProduct && !quickEditClassificationId) {
          void applyGeneratedSku(String(form.category_id || ""));
        }

        const wasEditing = Boolean(quickEditClassificationId);
        setQuickCreateType(null);
        setQuickEditClassificationId(null);
        setQuickCreateName("");
        setQuickCreateError("");
        setQuickCreateRewardEnabled(false);
        setQuickCreateRewardAmount(0);

        toast.success(
          wasEditing ? "Klasifikasi diperbarui" : "Klasifikasi ditambahkan",
          `${saved.name} dipilih untuk produk ini.`,
        );
      } catch (error) {
        setQuickCreateError(
          axios.isAxiosError(error)
            ? error.response?.data?.message || "Gagal membuat klasifikasi."
            : "Gagal membuat klasifikasi.",
        );
      } finally {
        setQuickCreating(false);
      }
      return;
    }

    try {
      setQuickCreating(true);

      const response = await api.post("/categories", {
        name: cleanName,
      });

      const createdCategory = response.data as Category;

      setCategories((current) =>
        [...current, createdCategory].sort((a, b) =>
          a.name.localeCompare(b.name, "id"),
        ),
      );

      setForm((current) => ({
        ...current,
        category_id: String(createdCategory.id),
        sku: editingProduct ? current.sku : "",
      }));

      if (!editingProduct) {
        void applyGeneratedSku(String(createdCategory.id));
      }

      setQuickCreateType(null);
      setQuickCreateName("");
      setQuickCreateError("");

      toast.success(
        "Kategori berhasil ditambahkan",
        "Kategori baru langsung dipilih pada form produk.",
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menambahkan kategori"
        : "Gagal menambahkan kategori";

      setQuickCreateError(message);
    } finally {
      setQuickCreating(false);
    }
  };

  const handleSubmit = async () => {
    if (!form.category_id) {
      setFormError("Kategori produk wajib dipilih.");
      return;
    }

    if (!form.base_unit.trim()) {
      setFormError("Satuan dasar wajib dipilih atau diisi.");
      return;
    }

    if (editingProduct && !form.sku.trim()) {
      setFormError("SKU wajib diisi.");
      return;
    }

    if (!form.name.trim()) {
      setFormError("Nama produk wajib diisi.");
      return;
    }

    const normalizedProductName = form.name
      .trim()
      .toLocaleLowerCase("id-ID");
    const duplicateProduct = products.find(
      (product) =>
        product.id !== editingProduct?.id &&
        product.name.trim().toLocaleLowerCase("id-ID") ===
          normalizedProductName,
    );

    if (duplicateProduct) {
      const duplicateMessage =
        `Nama produk sudah terdaftar sebagai "${duplicateProduct.name}" ` +
        `(SKU: ${duplicateProduct.sku}${
          duplicateProduct.is_active === false ? " · nonaktif" : ""
        }). Gunakan produk tersebut atau ubah nama produk baru.`;

      setFormError(duplicateMessage);
      toast.warning("Nama produk sudah terdaftar", duplicateMessage);
      return;
    }

    if (!isServiceForm && Number(form.stock) < 0) {
      setFormError("Stok tidak boleh minus.");
      return;
    }

    if (!isServiceForm && Number(form.min_stock) < 0) {
      setFormError("Minimum stok tidak boleh minus.");
      return;
    }

    if (
      form.product_profile === "PACKAGED" &&
      (!form.base_unit.trim() ||
        !form.package_unit.trim() ||
        form.base_unit.trim().toUpperCase() ===
          form.package_unit.trim().toUpperCase())
    ) {
      setFormError(
        "Satuan eceran dan satuan kemasan wajib diisi serta harus berbeda.",
      );
      return;
    }

    if (hasLinearConversion && !selectedStockInputUnit) {
      setFormError("Satuan input stok wajib dipilih.");
      return;
    }

    if (
      isRollCategory &&
      manualRollConversionQty <= 0 &&
      inferredRollConversionQty <= 0
    ) {
      setFormError(
        `Isi konversi kemasan. Contoh: 1 ${linearUnitConfig?.alternateUnit || "kemasan"} berisi berapa ${linearUnitConfig?.baseUnit || "satuan dasar"}.`,
      );
      return;
    }

    if (hasLinearConversion && conversionQty <= 0) {
      setFormError(
        isRollCategory
          ? "Konversi kemasan belum valid. Isi jumlah satuan dasar dalam satu kemasan."
          : "Konversi satuan belum valid.",
      );
      return;
    }

    if (hasLinearConversion && selectedInputMultiplier <= 0) {
      setFormError("Konversi satuan input belum valid.");
      return;
    }

    if (
      !isServiceForm &&
      isOwner &&
      Number(hasLinearConversion ? canonicalCostPrice : form.cost_price) <= 0
    ) {
      setFormError("Harga modal wajib diisi dan harus lebih dari nol.");
      return;
    }

    const meterUnitIsSellable = !isPipeCategory || form.pipe_meter_sellable;

    if (hasLinearConversion) {
      if (meterUnitIsSellable && meterGeneralPrice <= 0) {
        setFormError(`Harga konsumen umum per ${linearUnitConfig?.baseUnit || "satuan dasar"} wajib diisi.`);
        return;
      }

      if (alternateGeneralPrice <= 0) {
        setFormError(
          `Harga konsumen umum per ${linearUnitConfig?.alternateUnit || "satuan"} wajib diisi.`,
        );
        return;
      }

      if (
        isOwner &&
        meterUnitIsSellable &&
        meterGeneralPrice < canonicalCostPrice
      ) {
        setFormError(
          `Harga konsumen umum per ${linearUnitConfig?.baseUnit || "satuan dasar"} tidak boleh lebih kecil dari modalnya.`,
        );
        return;
      }

      if (isOwner && alternateGeneralPrice < alternateUnitCost) {
        setFormError(
          `Harga konsumen umum per ${linearUnitConfig?.alternateUnit || "satuan"} tidak boleh lebih kecil dari modal satuannya.`,
        );
        return;
      }

      if (
        isOwner &&
        meterUnitIsSellable &&
        meterCustomerPrice > 0 &&
        meterCustomerPrice < canonicalCostPrice
      ) {
        setFormError(
          `Harga langganan per ${linearUnitConfig?.baseUnit || "satuan dasar"} tidak boleh lebih kecil dari modalnya.`,
        );
        return;
      }

      if (
        isOwner &&
        alternateCustomerPrice > 0 &&
        alternateCustomerPrice < alternateUnitCost
      ) {
        setFormError(
          `Harga langganan per ${linearUnitConfig?.alternateUnit || "satuan"} tidak boleh lebih kecil dari modal satuannya.`,
        );
        return;
      }
    } else {
      if (
        Number(form.selling_price) <= 0 &&
        !(isServiceForm && form.allow_custom_price)
      ) {
        setFormError(
          isServiceForm
            ? "Isi harga default jasa atau aktifkan harga yang dapat diubah di POS."
            : "Harga konsumen umum wajib diisi.",
        );
        return;
      }

      if (
        !isServiceForm &&
        isOwner &&
        Number(form.selling_price) < mainProductCostPrice
      ) {
        setFormError(
          "Harga konsumen umum tidak boleh lebih kecil dari harga modal.",
        );
        return;
      }

      if (
        !isServiceForm &&
        isOwner &&
        Number(form.customer_price) > 0 &&
        Number(form.customer_price) < mainProductCostPrice
      ) {
        setFormError(
          "Harga langganan/tukang tidak boleh lebih kecil dari harga modal.",
        );
        return;
      }
    }

    if (supportsProductComponent && form.has_control_box) {
      if (!hasSelectedExistingControlBox && !supportsControlBox) {
        if (!form.control_box_name.trim()) {
          setFormError("Nama komponen wajib diisi, misalnya Head Tabung 1054.");
          return;
        }
      }

      if (!hasSelectedExistingControlBox && supportsControlBox) {
        if (!form.control_box_brand.trim()) {
          setFormError("Merk control box wajib diisi.");
          return;
        }

        if (!form.control_box_power.trim()) {
          setFormError("Daya / HP control box wajib diisi.");
          return;
        }

        if (!form.control_box_phase.trim()) {
          setFormError("Phase control box wajib dipilih.");
          return;
        }
      }

      if (Number(form.control_box_quantity || 0) <= 0) {
        setFormError("Jumlah komponen per produk wajib lebih dari nol.");
        return;
      }

      if (
        form.control_box_included_on_purchase &&
        Number(form.control_box_default_cost || 0) <= 0
      ) {
        setFormError(
          "Alokasi modal komponen wajib diisi karena komponen termasuk dari supplier.",
        );
        return;
      }

      if (
        form.control_box_included_on_purchase &&
        mainProductCostPrice <= 0
      ) {
        setFormError(
          "Modal total produk harus lebih besar dari alokasi modal komponen.",
        );
        return;
      }

      if (!hasSelectedExistingControlBox && form.control_box_sellable_separately) {
        if (Number(form.control_box_selling_price || 0) <= 0) {
          setFormError(
            supportsControlBox
              ? "Harga umum control box wajib diisi karena dapat dijual terpisah."
              : "Harga umum komponen wajib diisi karena dapat dijual terpisah.",
          );
          return;
        }

        if (
          isOwner &&
          Number(form.control_box_selling_price || 0) <
            Number(form.control_box_default_cost || 0)
        ) {
          setFormError(
            supportsControlBox
              ? "Harga umum control box tidak boleh lebih kecil dari alokasi modalnya."
              : "Harga umum komponen tidak boleh lebih kecil dari alokasi modalnya.",
          );
          return;
        }

        if (
          isOwner &&
          Number(form.control_box_customer_price || 0) > 0 &&
          Number(form.control_box_customer_price || 0) <
            Number(form.control_box_default_cost || 0)
        ) {
          setFormError(
            supportsControlBox
              ? "Harga langganan control box tidak boleh lebih kecil dari alokasi modalnya."
              : "Harga langganan komponen tidak boleh lebih kecil dari alokasi modalnya.",
          );
          return;
        }
      }
    }

    const selectedBaseUnit = isServiceForm
      ? "LAYANAN"
      : hasLinearConversion
        ? linearUnitConfig?.baseUnit || "PCS"
        : form.base_unit.trim().toUpperCase();

    const selectedDisplayUnit = isServiceForm
      ? "LAYANAN"
      : hasLinearConversion
        ? selectedStockInputUnit
        : selectedBaseUnit;

    const units = isServiceForm
      ? [
          {
            unit_name: "LAYANAN",
            conversion_qty: 1,
            selling_price: Number(form.selling_price || 0),
            customer_price: Number(form.customer_price || 0),
            is_sellable: true,
          },
        ]
      : linearUnitConfig
        ? [
          {
            unit_name: linearUnitConfig.baseUnit,
            conversion_qty: 1,
            selling_price: meterUnitIsSellable ? meterGeneralPrice : 0,
            customer_price: meterUnitIsSellable ? meterCustomerPrice : 0,
            is_sellable: meterUnitIsSellable,
          },
          {
            unit_name: linearUnitConfig.alternateUnit,
            conversion_qty: roundDecimal(conversionQty, 6),
            selling_price: alternateGeneralPrice,
            customer_price: alternateCustomerPrice,
            is_sellable: true,
          },
        ]
      : [
          {
            unit_name: selectedBaseUnit,
            conversion_qty: 1,
            selling_price: Number(form.selling_price),
            customer_price: Number(form.customer_price || 0),
            is_sellable: true,
          },
        ];

    const controlBoxPayload = {
      enabled: supportsProductComponent && form.has_control_box,
      component_type: supportsControlBox ? "CONTROL_BOX" : "GENERIC",
      component_product_id:
        Number(form.control_box_component_product_id || 0) ||
        matchedControlBoxProduct?.id ||
        null,
      name: supportsControlBox ? "" : form.control_box_name.trim(),
      brand: form.control_box_brand.trim(),
      power: form.control_box_power.trim(),
      phase: form.control_box_phase.trim(),
      model: form.control_box_model.trim(),
      quantity: Number(form.control_box_quantity || 1),
      included_on_purchase: form.control_box_included_on_purchase,
      default_on_sale: form.control_box_default_on_sale,
      optional_on_sale: form.control_box_optional_on_sale,
      default_cost_amount: Number(form.control_box_default_cost || 0),
      selling_price: Number(form.control_box_selling_price || 0),
      customer_price: Number(form.control_box_customer_price || 0),
      is_sellable: form.control_box_sellable_separately,
    };

    const fallbackLinearGeneralPrice =
      hasLinearConversion && conversionQty > 0
        ? alternateGeneralPrice / conversionQty
        : meterGeneralPrice;
    const fallbackLinearCustomerPrice =
      hasLinearConversion && conversionQty > 0 && alternateCustomerPrice > 0
        ? alternateCustomerPrice / conversionQty
        : 0;

    const payload = {
      category_id: Number(form.category_id),
      sku: form.sku.trim(),
      sku_auto: !editingProduct,
      name: form.name.trim(),
      item_type: form.item_type,
      track_stock: form.item_type === "STOCK",
      allow_custom_price:
        form.item_type === "SERVICE" && form.allow_custom_price,
      product_profile: form.product_profile,
      measurement_type:
        form.product_profile === "MEASURED"
          ? form.measurement_type
          : null,
      base_unit: selectedBaseUnit,
      stock_display_unit: selectedDisplayUnit,

      // Produk jasa selalu non-stok dan tidak membuat batch.
      stock: isServiceForm ? 0 : submitStock,
      opening_stock_enabled:
        !isServiceForm && !editingProduct && form.opening_stock_enabled,
      min_stock: isServiceForm
        ? 0
        : hasLinearConversion
          ? canonicalMinStock
          : Number(form.min_stock),
      cost_price: isServiceForm
        ? 0
        : hasLinearConversion
          ? canonicalCostPrice
          : mainProductCostPrice,
      selling_price: hasLinearConversion
        ? meterUnitIsSellable
          ? meterGeneralPrice
          : fallbackLinearGeneralPrice
        : Number(form.selling_price),
      customer_price: hasLinearConversion
        ? meterUnitIsSellable
          ? meterCustomerPrice
          : fallbackLinearCustomerPrice
        : Number(form.customer_price || 0),

      classification_id:
        !isServiceForm && form.classification_id
          ? Number(form.classification_id)
          : null,
      pump_type:
        isServiceForm
          ? null
          : normalizeProductType(form.pump_type) || null,
      reward_mode: isServiceForm ? "DISABLED" : form.reward_mode,
      reward_amount_override:
        !isServiceForm && form.reward_mode === "ENABLED"
          ? Number(form.reward_amount_override || 0)
          : null,
      units,
      components: [],
      control_box: controlBoxPayload,
    };

    try {
      setSaving(true);
      setFormError("");

      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, payload);
        toast.success(
          "Produk berhasil diperbarui",
          "Stok, harga per satuan, dan konversi sudah disimpan.",
        );
      } else {
        await api.post("/products", payload);
        toast.success(
          "Produk berhasil ditambahkan",
          "Produk baru sudah masuk ke inventory.",
        );
      }

      await refreshProducts();
      closeModal();
    } catch (error) {
      console.error("Gagal menyimpan produk:", error);

      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menyimpan produk"
        : "Gagal menyimpan produk";
      const errorCode = axios.isAxiosError(error)
        ? error.response?.data?.code
        : null;

      setFormError(message);

      if (errorCode === "PRODUCT_NAME_EXISTS") {
        toast.warning("Nama produk sudah terdaftar", message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product: Product) => {
    const nextStatus = product.is_active === false;

    const confirmed = await confirm({
      title: nextStatus ? "Aktifkan Produk?" : "Nonaktifkan Produk?",
      message: nextStatus
        ? `Produk "${product.name}" akan muncul kembali di POS.`
        : `Produk "${product.name}" tidak akan muncul di POS, tetapi histori transaksi tetap aman.`,
      confirmText: nextStatus ? "Aktifkan" : "Nonaktifkan",
      cancelText: "Batal",
      variant: nextStatus ? "info" : "warning",
    });

    if (!confirmed) return;

    try {
      await api.patch(`/products/${product.id}/status`, {
        is_active: nextStatus,
      });

      toast.success(
        nextStatus
          ? "Produk berhasil diaktifkan"
          : "Produk berhasil dinonaktifkan",
        "Status produk sudah diperbarui.",
      );

      await refreshProducts();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Status produk belum berhasil diperbarui."
        : "Status produk belum berhasil diperbarui.";

      toast.error("Gagal mengubah status produk", message);
    }
  };

  const handleDelete = async (product: Product) => {
    const confirmed = await confirm({
      title: "Delete Produk Permanen?",
      message: `Produk "${product.name}" akan dihapus permanen. Jika produk hanya memiliki batch stok awal/tambah stok yang belum pernah dipakai, batch tersebut ikut dibersihkan. Produk yang sudah dipakai transaksi tetap akan ditolak.`,
      confirmText: "Delete",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      await api.delete(`/products/${product.id}`);
      toast.success(
        "Produk berhasil dihapus",
        "Data produk salah input sudah dihapus permanen.",
      );
      await refreshProducts();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Produk tidak bisa dihapus."
        : "Produk tidak bisa dihapus.";

      toast.error("Gagal delete produk", message);
    }
  };

  const handleProductSort = (key: ProductSortKey) => {
    setProductPage(1);
    setProductSort((current) => {
      if (current.key === key) {
        return {
          key,
          direction: current.direction === "asc" ? "desc" : "asc",
        };
      }

      return { key, direction: "asc" };
    });
  };

  const inputClass =
    "btp-product-input";
  const numberInputClass = `number-display ${inputClass}`;
  const disabledInputClass =
    "btp-product-input-disabled";

  const formStepOrder: ProductFormStep[] = ["INFO", "STOCK", "PRICE"];
  const currentFormStepIndex = formStepOrder.indexOf(formStep);

  const goToPreviousFormStep = () => {
    if (currentFormStepIndex <= 0) return;
    setFormError("");
    setFormStep(formStepOrder[currentFormStepIndex - 1]);
  };

  const goToNextFormStep = () => {
    if (currentFormStepIndex >= formStepOrder.length - 1) return;
    setFormError("");
    setFormStep(formStepOrder[currentFormStepIndex + 1]);
  };

  return (
    <main className="studio-inventory live-inventory-page forma-inventory product-page-shell bqfo-product relative w-full max-w-none space-y-3">
      <StudioInventoryNav />
      <header className="studio-inventory-heading">
        <div>
          <h1>Inventori &amp; Produk</h1>
          <p>Kelola katalog, harga jual, satuan dan persediaan toko.</p>
        </div>
        {isOwner && <button type="button" onClick={openAddModal} className="studio-inventory-primary">
          <Plus className="h-4 w-4" /> Tambah produk
        </button>}
      </header>

      <section
        className={`studio-inventory-metrics live-inventory-metrics bqfo-product-stats grid gap-3 sm:grid-cols-2 ${
          isOwner ? "xl:grid-cols-4" : "xl:grid-cols-3"
        }`}
      >
        <MetricCard
          label="Produk Aktif"
          value={loading || studioCatalogError ? "—" : formatNumber(inventoryMetrics.totalProducts)}
          caption={loading ? "Memuat produk" : studioCatalogError ? "Data belum tersedia" : "Produk aktif"}
          icon={<Package className="h-4 w-4" />}
          tone="blue"
        />

        <MetricCard
          label="Jumlah Kategori"
          value={loading || studioCatalogError ? "—" : formatNumber(categories.length)}
          caption={loading ? "Memuat kategori" : studioCatalogError ? "Data belum tersedia" : "Kategori produk"}
          icon={<Tag className="h-4 w-4" />}
          tone="violet"
        />

        <MetricCard
          label="Perlu Perhatian"
          value={loading || studioCatalogError ? "—" : formatNumber(inventoryMetrics.lowStock + inventoryMetrics.outOfStock)}
          caption={loading ? "Memuat persediaan" : studioCatalogError ? "Data belum tersedia" : `${inventoryMetrics.lowStock} menipis · ${inventoryMetrics.outOfStock} habis`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="amber"
        />

        {isOwner && (
          <MetricCard
            label="Nilai persediaan"
            value={valuationLoading || valuationError || !valuationSummary ? "—" : formatRupiah(canonicalProductValue)}
            caption={valuationLoading ? "Memeriksa FIFO" : valuationError || !valuationSummary ? "Nilai resmi belum tersedia" : "FIFO batch aktif"}
            icon={<WalletCards className="h-4 w-4" />}
            tone="emerald"
          />
        )}
      </section>

      {isOwner && (
        <ProductPriceReviewPanel onPricesApplied={refreshProducts} />
      )}

      <div className="studio-inventory-grid">
      <section className="product-list-panel bqfo-product-list relative overflow-visible rounded-2xl">
        <h2 className="forma-inventory-table-title">Ringkasan produk</h2>
        <div className="bqfo-product-filters flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] p-4">
          <div className="forma-inventory-actions live-catalog-filters">
          <div className="live-inventory-search flex w-full min-w-0 items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.50)] px-4 py-3 transition focus-within:border-[rgb(var(--btp-primary-border))] focus-within:bg-[rgb(var(--btp-primary-soft))]">
            <Search className="h-4 w-4 shrink-0 text-[rgb(var(--btp-text-soft))]" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setProductPage(1);
              }}
              className="w-full bg-transparent text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
              placeholder="Cari SKU, nama produk, atau kategori..."
              aria-label="Cari produk"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(""); setProductPage(1); }}
                aria-label="Hapus pencarian produk"
                title="Hapus pencarian"
                className="shrink-0 rounded-lg p-1 text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text))]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="live-inventory-category">
            <SearchableSelect
              value={categoryFilter}
              onChange={(value) => {
                setCategoryFilter(String(value));
                setProductPage(1);
              }}
              options={categoryFilterOptions}
              placeholder="Semua kategori"
              searchPlaceholder="Cari kategori..."
              ariaLabel="Filter kategori produk"
              triggerClassName="min-h-[42px] py-2 text-xs"
            />

          </div>
          </div>
          {notificationProductId > 0 && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-[rgb(var(--btp-text))]">
              <span>Fokus dari notifikasi: produk #{notificationProductId}. Filter pencarian sebelumnya tetap tersimpan.</span>
              <button
                type="button"
                className="cursor-pointer rounded-lg px-2 py-1 font-black text-amber-600 hover:bg-amber-400/10"
                onClick={() => {
                  const next = new URLSearchParams(notificationParams);
                  next.delete("focusProductId");
                  setNotificationParams(next, { replace: true });
                }}
              >
                Kembali ke filter sebelumnya
              </button>
            </div>
          )}

          <div className="studio-stock-pills" aria-label="Kondisi stok">
            {stockFilterOptions.map(option => <button key={String(option.value)} type="button"
              aria-pressed={stockFilter === option.value} title={option.description}
              onClick={() => { setStockFilter(option.value as "ALL" | "LOW" | "OUT"); setProductPage(1); }}>
              {option.label}
            </button>)}
          </div>
          <div className="studio-product-mobile-sort">
            <label>Urutkan
              <select aria-label="Urutkan produk" value={productSort.key} onChange={event => handleProductSort(event.target.value as ProductSortKey)}>
                <option value="name">Nama</option><option value="category">Kategori</option>
                <option value="stock">Stok</option>{isOwner && <option value="cost">Harga modal</option>}
                <option value="selling">Harga konsumen</option><option value="customer">Harga langganan</option>
                <option value="status">Status</option>
              </select>
            </label>
            <button type="button" onClick={() => handleProductSort(productSort.key)} aria-label="Balik arah urutan">{productSort.direction === "asc" ? "Naik ↑" : "Turun ↓"}</button>
          </div>
          <details className="forma-inventory-filter-details live-inventory-advanced">
            <summary>
              Filter lanjutan
              <span>{[categoryFilter, classificationFilter, stockFilter, rewardFilter, statusFilter].filter((value) => value !== "ALL").length} aktif</span>
            </summary>
          <div className="live-filter-grid grid w-full min-w-0 gap-2">
            <SearchableSelect
              value={classificationFilter}
              onChange={(value) => {
                setClassificationFilter(String(value));
                setProductPage(1);
              }}
              options={classificationFilterOptions}
              placeholder="Semua klasifikasi"
              searchPlaceholder="Cari klasifikasi..."
              ariaLabel="Filter klasifikasi produk"
              triggerClassName="min-h-[42px] py-2 text-xs"
            />

            <SearchableSelect
              value={rewardFilter}
              onChange={(value) => {
                setRewardFilter(value as "ALL" | "ACTIVE" | "OVERRIDE" | "NONE");
                setProductPage(1);
              }}
              options={rewardFilterOptions}
              searchable={false}
              ariaLabel="Filter reward produk"
              triggerClassName="min-h-[42px] py-2 text-xs"
            />

            <div className="flex min-w-0 gap-2">
              <div className="min-w-0 flex-1">
                <SearchableSelect
                  value={statusFilter}
                  onChange={(value) => {
                    setStatusFilter(value as "ALL" | "ACTIVE" | "INACTIVE");
                    setProductPage(1);
                  }}
                  options={statusFilterOptions}
                  searchable={false}
                  ariaLabel="Filter status produk"
                  triggerClassName="min-h-[42px] py-2 text-xs"
                />
              </div>

              {(categoryFilter !== "ALL" ||
                classificationFilter !== "ALL" ||
                stockFilter !== "ALL" ||
                rewardFilter !== "ALL" ||
                statusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter("ALL");
                    setClassificationFilter("ALL");
                    setStockFilter("ALL");
                    setRewardFilter("ALL");
                    setStatusFilter("ALL");
                    setProductPage(1);
                  }}
                  className="inline-flex h-[42px] w-[42px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
                  title="Reset semua filter"
                  aria-label="Reset semua filter produk"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          </details>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
            Memuat data produk...
          </div>
        ) : (
          <div className="forma-inventory-table-scroll overflow-x-auto p-3">
            {studioCatalogError && <p role="alert" className="studio-inventory-warning">Katalog belum berhasil dimuat. Data terakhir mungkin tidak lengkap.</p>}
            <table className="studio-product-table w-full table-fixed text-left text-sm" aria-label="Daftar produk" role="table">
              <thead role="rowgroup">
                <tr role="row" className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  <th role="columnheader"
                    className={
                      isOwner ? "w-[22%] px-3 py-3" : "w-[28%] px-3 py-3"
                    }
                  >
                    <SortHeader
                      label="Produk"
                      sortKey="name"
                      activeSort={productSort}
                      onSort={handleProductSort}
                    />
                  </th>
                  <th role="columnheader"
                    className={
                      isOwner ? "w-[10%] px-3 py-3" : "w-[15%] px-3 py-3"
                    }
                  >
                    <SortHeader
                      label="Kategori"
                      sortKey="category"
                      activeSort={productSort}
                      onSort={handleProductSort}
                    />
                  </th>
                  <th role="columnheader"
                    className={
                      isOwner ? "w-[12%] px-3 py-3" : "w-[14%] px-3 py-3"
                    }
                  >
                    <SortHeader
                      label="Stok"
                      sortKey="stock"
                      activeSort={productSort}
                      onSort={handleProductSort}
                    />
                  </th>
                  {isOwner && (
                    <th role="columnheader" className="w-[11%] px-3 py-3 text-right">
                      <SortHeader
                        label="Modal"
                        sortKey="cost"
                        activeSort={productSort}
                        onSort={handleProductSort}
                        align="right"
                      />
                    </th>
                  )}
                  <th role="columnheader"
                    className={
                      isOwner
                        ? "w-[12%] px-3 py-3 text-right"
                        : "w-[16%] px-3 py-3 text-right"
                    }
                  >
                    <SortHeader
                      label="Konsumen"
                      sortKey="selling"
                      activeSort={productSort}
                      onSort={handleProductSort}
                      align="right"
                    />
                  </th>
                  <th role="columnheader" className={isOwner ? "w-[13%] px-3 py-3 text-right" : "w-[16%] px-3 py-3 text-right"}>
                    <SortHeader
                      label="Langganan"
                      sortKey="customer"
                      activeSort={productSort}
                      onSort={handleProductSort}
                      align="right"
                    />
                  </th>
                  <th role="columnheader"
                    className={
                      isOwner
                        ? "w-[7%] px-3 py-3 text-center"
                        : "w-[11%] px-3 py-3 text-center"
                    }
                  >
                    <SortHeader
                      label="Status"
                      sortKey="status"
                      activeSort={productSort}
                      onSort={handleProductSort}
                      align="center"
                    />
                  </th>
                  {isOwner && (
                    <th role="columnheader" className="w-[13%] px-3 py-3 text-right">Aksi</th>
                  )}
                </tr>
              </thead>

              <tbody className="" role="rowgroup">
                {paginatedProducts.map((product) => {
                  const stock = Number(product.stock || 0);
                  const minStock = Number(product.min_stock || 0);
                  const serviceProduct = isServiceProduct(product);
                  const isOutOfStock = !serviceProduct && stock <= 0;
                  const isLowStock =
                    !serviceProduct && stock > 0 && stock <= minStock;
                  const thrAmount = Number(
                    product.thr_amount_per_unit || 0,
                  );
                  const stockPresentation =
                    getProductStockPresentation(product);
                  const unitPresentation =
                    getProductUnitPresentation(product);
                  const preferredPriceUnit = unitPresentation.primaryUnit;
                  const secondaryPriceUnit = unitPresentation.secondaryUnit;
                  const hasMultipleUnits = Boolean(
                    preferredPriceUnit && secondaryPriceUnit,
                  );
                  const baseDisplayCost = getDisplayCostPrice(product);
                  const activeBatchCount = getActiveBatchCount(product);
                  const preferredDisplayCost =
                    baseDisplayCost * unitPresentation.primaryConversion;
                  const secondaryDisplayCost =
                    baseDisplayCost * unitPresentation.secondaryConversion;

                  return (
                    <tr
                      role="row"
                      key={product.id}
                      onClick={() => {
                        if (isOwner && !serviceProduct) openBatchDrawer(product);
                      }}
                      className={`group select-none shadow-[inset_0_-1px_0_rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.46)] ${
                        isOwner && !serviceProduct ? "cursor-pointer" : ""
                      } ${product.is_active === false ? "opacity-55" : ""}`}
                    >
                      <td role="cell" className="studio-product-name px-3 py-3 align-top">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                            {serviceProduct ? (
                              <Sparkles className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Package className="h-4 w-4" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-col items-start gap-1.5">
                              <button
                                type="button"
                                disabled={!isOwner || serviceProduct}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (isOwner && !serviceProduct) {
                                    openBatchDrawer(product);
                                  }
                                }}
                                className={`block max-w-full whitespace-normal break-words text-left text-xs font-black leading-snug transition-colors focus:outline-none ${
                                  isOwner
                                    ? "cursor-pointer text-[rgb(var(--btp-text))] hover:text-[rgb(var(--btp-primary))]"
                                    : "cursor-default text-[rgb(var(--btp-text))]"
                                }`}
                              >
                                {product.name}
                              </button>

                              {serviceProduct && (
                                <span className="inline-flex rounded-md border border-emerald-400/20 bg-emerald-500/[0.08] px-1.5 py-0.5 text-[8px] font-black text-emerald-400">
                                  JASA
                                </span>
                              )}

                              {thrAmount > 0 && (
                                <span className="number-display inline-flex rounded-md border border-amber-400/15 bg-amber-500/[0.08] px-1.5 py-0.5 text-[8px] font-black text-amber-300">
                                  THR {formatNumber(thrAmount / 1_000)}K
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9px] font-semibold leading-snug text-[rgb(var(--btp-text-soft))]">
                              <span className="number-display">
                                {product.sku}
                              </span>
                              {product.pump_type && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {product.product_type_label ||
                                      formatProductTypeLabel(product.pump_type)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td role="cell" data-label="Kategori" className="px-3 py-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                        {product.categories?.name || "-"}
                      </td>

                      <td role="cell" data-label="Stok" className="px-3 py-3">
                        {serviceProduct ? (
                          <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.07] px-3 py-2">
                            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                            <div>
                              <p className="text-[10px] font-black text-emerald-400">
                                Non-Stok
                              </p>
                              <p className="mt-0.5 text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                Tidak memakai batch
                              </p>
                            </div>
                          </div>
                        ) : (
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                isOutOfStock
                                  ? "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.45)]"
                                  : isLowStock
                                    ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.4)]"
                                    : "bg-emerald-400"
                              }`}
                            />

                            <span
                              className={`number-display whitespace-nowrap text-sm font-black ${
                                isOutOfStock
                                  ? "text-rose-300"
                                  : isLowStock
                                    ? "text-amber-300"
                                    : "text-[rgb(var(--btp-text))]"
                              }`}
                            >
                              {formatNumber(stockPresentation.primaryQty)}
                            </span>

                            <span className="inline-flex shrink-0 items-center rounded-md border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-[rgb(var(--btp-text-soft))]">
                              {stockPresentation.primaryUnit}
                            </span>
                          </div>

                          <div className="flex min-h-4 items-center gap-1.5 pl-4">
                            {stockPresentation.secondaryUnit ? (
                              <span className="number-display truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {formatNumber(stockPresentation.secondaryQty)}{" "}
                                {stockPresentation.secondaryUnit}
                                <span className="mx-1 text-[rgb(var(--btp-text-soft))]">·</span>
                                {isOutOfStock
                                  ? "Stok habis"
                                  : isLowStock
                                    ? `Min. ${formatNumber(
                                        minStock /
                                          stockPresentation.primaryConversion,
                                      )}`
                                    : "Stok aman"}
                              </span>
                            ) : isOutOfStock ? (
                              <span className="text-[9px] font-bold text-rose-400/80">
                                Stok habis
                              </span>
                            ) : isLowStock ? (
                              <>
                                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400/80" />
                                <span className="number-display whitespace-nowrap text-[9px] font-bold text-amber-400/80">
                                  Min. {formatNumber(minStock)}
                                </span>
                              </>
                            ) : (
                              <span className="text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                Stok aman
                              </span>
                            )}
                          </div>
                        </div>
                        )}
                      </td>

                      {isOwner && (
                        <td role="cell" data-label="Harga modal" className="px-3 py-3 text-right">
                          <div className="space-y-1">
                            <p className="number-display whitespace-nowrap text-[11px] font-black text-[rgb(var(--btp-text-muted))]">
                              {serviceProduct
                                ? "-"
                                : formatRupiah(preferredDisplayCost)}
                              {!serviceProduct && (
                                <span className="ml-1 text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                                  / {unitPresentation.primaryUnitName}
                                </span>
                              )}
                            </p>
                            {hasMultipleUnits &&
                              unitPresentation.secondaryConversion > 0 && (
                                <p className="number-display btp-cost-secondary whitespace-nowrap text-[10px] font-black">
                                  {formatRupiah(secondaryDisplayCost)}
                                  <span className="ml-1 text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                                    / {unitPresentation.secondaryUnitName}
                                  </span>
                                </p>
                              )}
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                openBatchDrawer(product);
                              }}
                              className="ml-auto inline-flex cursor-pointer items-center justify-end rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-primary))] transition hover:-translate-y-0.5 hover:bg-[rgb(var(--btp-primary-soft)/0.92)]"
                            >
                              {formatNumber(activeBatchCount)} batch aktif
                            </button>
                          </div>
                        </td>
                      )}

                      <td role="cell" data-label="Konsumen" className="px-3 py-3 text-right">
                        {preferredPriceUnit ? (
                          <div className="space-y-1">
                            <p className="number-display whitespace-nowrap text-[11px] font-black text-[rgb(var(--btp-primary))]">
                              {formatRupiah(preferredPriceUnit.selling_price)}
                              <span className="ml-1 text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                                / {unitPresentation.primaryUnitName}
                              </span>
                            </p>
                            {secondaryPriceUnit && (
                              <p className="number-display whitespace-nowrap text-[10px] font-bold btp-price-secondary">
                                {formatRupiah(secondaryPriceUnit.selling_price)}
                                <span className="ml-1 text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                                  / {unitPresentation.secondaryUnitName}
                                </span>
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="number-display text-xs font-black text-[rgb(var(--btp-primary))]">
                            {formatRupiah(product.selling_price)}
                          </p>
                        )}
                      </td>

                      <td role="cell" data-label="Langganan" className="px-3 py-3 text-right">
                        {preferredPriceUnit ? (
                          <div className="space-y-1">
                            <p className="number-display whitespace-nowrap text-[10px] font-black text-violet-200">
                              {Number(preferredPriceUnit.customer_price || 0) > 0
                                ? formatRupiah(preferredPriceUnit.customer_price)
                                : formatRupiah(preferredPriceUnit.selling_price)}
                              <span className="btp-customer-price-unit-label ml-1 text-[8px] font-black">
                                / {unitPresentation.primaryUnitName}
                              </span>
                            </p>
                            {secondaryPriceUnit && (
                              <p className="number-display btp-customer-price-secondary whitespace-nowrap text-[10px] font-black">
                                {Number(secondaryPriceUnit.customer_price || 0) > 0
                                  ? formatRupiah(secondaryPriceUnit.customer_price)
                                  : formatRupiah(secondaryPriceUnit.selling_price)}
                                <span className="btp-customer-price-unit-label ml-1 text-[8px] font-black">
                                  / {unitPresentation.secondaryUnitName}
                                </span>
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="number-display text-xs font-black text-violet-200">
                            {Number(product.customer_price || 0) > 0
                              ? formatRupiah(product.customer_price)
                              : formatRupiah(product.selling_price)}
                          </p>
                        )}
                      </td>

                      <td role="cell" data-label="Status" className="px-3 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full border px-2 py-1 text-[9px] font-black ${
                            product.is_active === false
                              ? "border-rose-400/15 bg-rose-500/[0.07] text-rose-300"
                              : "border-emerald-400/15 bg-emerald-500/[0.07] btp-success-readable-text"
                          }`}
                        >
                          {product.is_active === false ? "Nonaktif" : "Aktif"}
                        </span>
                      </td>

                      {isOwner && (
                        <td role="cell"
                          className="studio-product-actions px-3 py-3"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <div className="studio-product-row-actions">
                            <button type="button" onClick={() => openEditModal(product)} className="studio-product-edit" aria-label={`Edit ${product.name}`}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <details className="studio-product-more">
                              <summary aria-label={`Opsi ${product.name}`}>Lainnya</summary>
                              <div>
                                <button type="button" onClick={() => handleToggleStatus(product)}>
                                  <Power className="h-3.5 w-3.5" /> {product.is_active === false ? "Aktifkan" : "Nonaktifkan"}
                                </button>
                                <button type="button" onClick={() => handleDelete(product)} className="studio-product-danger">
                                  <Trash2 className="h-3.5 w-3.5" /> Hapus
                                </button>
                              </div>
                            </details>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {filteredProducts.length > 0 && (
              <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.34)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                  Menampilkan{' '}
                  <span className="number-display font-black text-[rgb(var(--btp-text))]">
                    {formatNumber(firstPaginatedProductNumber)}-{formatNumber(lastPaginatedProductNumber)}
                  </span>{' '}
                  dari{' '}
                  <span className="number-display font-black text-[rgb(var(--btp-text))]">
                    {formatNumber(filteredProducts.length)}
                  </span>{' '}
                  produk hasil filter. Maksimal {PRODUCT_TABLE_PAGE_SIZE} data per halaman.
                </p>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setProductPage(1)}
                    disabled={safeProductPage <= 1}
                    className="inline-flex h-8 cursor-pointer items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[rgb(var(--btp-text-soft))]"
                  >
                    Awal
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setProductPage((current) => Math.max(1, current - 1))
                    }
                    disabled={safeProductPage <= 1}
                    className="inline-flex h-8 cursor-pointer items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[rgb(var(--btp-text-soft))]"
                  >
                    Sebelumnya
                  </button>

                  {productPaginationPages.map((page, index) => {
                    const previousPage = productPaginationPages[index - 1];
                    const showGap = previousPage && page - previousPage > 1;
                    const active = page === safeProductPage;

                    return (
                      <div key={page} className="flex items-center gap-1.5">
                        {showGap && (
                          <span className="px-1 text-[10px] font-black text-[rgb(var(--btp-text-soft))]">
                            ...
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setProductPage(page)}
                          className={`number-display inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-xl border px-2 text-[10px] font-black transition ${
                            active
                              ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                              : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-primary))]"
                          }`}
                        >
                          {page}
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() =>
                      setProductPage((current) =>
                        Math.min(totalProductPages, current + 1),
                      )
                    }
                    disabled={safeProductPage >= totalProductPages}
                    className="inline-flex h-8 cursor-pointer items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[rgb(var(--btp-text-soft))]"
                  >
                    Berikutnya
                  </button>

                  <button
                    type="button"
                    onClick={() => setProductPage(totalProductPages)}
                    disabled={safeProductPage >= totalProductPages}
                    className="inline-flex h-8 cursor-pointer items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[rgb(var(--btp-text-soft))]"
                  >
                    Akhir
                  </button>
                </div>
              </div>
            )}

            {!studioCatalogError && filteredProducts.length === 0 && (
              <div className="py-14 text-center">
                <Package className="mx-auto h-7 w-7 text-[rgb(var(--btp-text-soft))]" />
                <p className="mt-3 text-sm font-bold text-[rgb(var(--btp-text-soft))]">
                  Produk tidak ditemukan
                </p>
                <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
                  Coba ubah pencarian atau filter yang digunakan.
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      </div>
      {isOwner && (
        <section
          className={`relative overflow-hidden rounded-2xl border p-4 ${
            valuationError
              ? "border-rose-400/20 bg-rose-500/[0.06]"
              : valuationSummary?.is_reconciled
                ? "border-emerald-400/20 bg-emerald-500/[0.06]"
                : "border-amber-400/20 bg-amber-500/[0.06]"
          }`}
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  valuationError
                    ? "border-rose-400/20 bg-rose-500/10 text-rose-300"
                    : valuationSummary?.is_reconciled
                      ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-400/20 bg-amber-500/10 text-amber-300"
                }`}
              >
                {valuationSummary?.is_reconciled && !valuationError ? (
                  <Check className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>

              <div className="min-w-0">
                <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  {valuationLoading
                    ? "Memeriksa nilai persediaan..."
                    : valuationError
                      ? "Rekonsiliasi nilai persediaan belum tersedia"
                      : valuationSummary?.is_reconciled
                        ? "Nilai persediaan tersinkron"
                        : `${formatNumber(valuationSummary?.mismatch_product_count || 0)} produk perlu rekonsiliasi batch`}
                </h2>

                <p className="mt-1 text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
                  {valuationError
                    ? valuationError
                    : valuationSummary?.is_reconciled
                      ? "Product Value dan Business Composition memakai sumber yang sama: qty sisa × HPP dari batch FIFO aktif."
                      : "Nilai resmi hanya menghitung batch FIFO aktif. Stok yang belum mempunyai batch tidak dimasukkan diam-diam agar laporan tidak berbeda."}
                </p>
              </div>
            </div>

            {!valuationLoading && valuationSummary && !valuationError && (
              <div className="grid shrink-0 grid-cols-2 gap-2 text-right sm:flex sm:items-center">
                <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Nilai FIFO Resmi
                  </p>
                  <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
                    {formatRupiah(valuationSummary.total_fifo_value)}
                  </p>
                </div>

                <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Estimasi Belum Berbatch
                  </p>
                  <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
                    {formatRupiah(
                      valuationSummary.estimated_missing_batch_value,
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      )}



      {isModalOpen && (
        <div
          className={`studio-product-drawer-backdrop forma-dialog-backdrop product-modal-overlay fixed inset-0 z-[2147483000] flex items-center justify-end p-0 backdrop-blur-md transition-all duration-200 motion-reduce:transition-none ${
            modalVisible
              ? "bg-[rgb(15_23_42_/_0.48)] opacity-100"
              : "bg-[rgb(15_23_42_/_0)] opacity-0"
          }`}
        >
          <div
            className={`studio-product-editor forma-product-editor forma-dialog-surface product-modal-shell flex h-full w-full max-w-[1060px] flex-col overflow-hidden rounded-[26px] border transition-all duration-200 ease-out motion-reduce:transition-none ${
              modalVisible
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-3 scale-[0.985] opacity-0"
            }`}
          >
            <header className="product-modal-strip border-b">
              <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-6">
                <div className="min-w-0 forma-editor-title">
                  <h2>{editingProduct ? "Edit produk" : "Produk baru"}</h2>
                  {editingProduct && <p>{editingProduct.name}</p>}
                </div>

                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Tutup editor produk"
                  disabled={saving}
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.46)] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="forma-editor-tabs studio-product-steps" aria-label="Bagian editor produk">
                {([
                  { key: "INFO", label: "Identitas & jenis" },
                  { key: "STOCK", label: "Stok & satuan" },
                  { key: "PRICE", label: "Harga & reward" },
                ] as const).map((step) => (
                  <button key={step.key} type="button" aria-pressed={formStep === step.key}
                    onClick={() => { setFormError(""); setFormStep(step.key); }}
                    disabled={saving}>{step.label}</button>
                ))}
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">

              <div className="studio-product-editor-layout grid min-h-full items-stretch xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="min-w-0 p-4 sm:p-4">
                  {formStep === "INFO" && (
                    <FormSection
                      icon={<Barcode className="h-4 w-4" />}
                      title="Informasi Produk"
                      description="Identitas dan cara jual produk. Kategori tetap untuk pengelompokan, bukan penentu perilaku stok."
                    >
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="md:col-span-2">
                          <FieldLabel>Cara Produk Dijual</FieldLabel>
                          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                            {[
                              {
                                value: "UNIT" as ProductProfile,
                                label: "Per Item",
                                description: "PCS, unit, set, botol, atau barang satuan biasa.",
                              },
                              {
                                value: "MEASURED" as ProductProfile,
                                label: "Ukuran / Curah",
                                description: "Panjang, berat, volume, atau waktu dengan satuan kecil.",
                              },
                              {
                                value: "PACKAGED" as ProductProfile,
                                label: "Kemasan & Eceran",
                                description: "Dus ke pcs, roll ke meter, batang ke meter, dan sejenisnya.",
                              },
                              {
                                value: "SERVICE" as ProductProfile,
                                label: "Jasa / Non-Stok",
                                description: "Ongkos kirim, instalasi, servis, atau jasa lain.",
                              },
                            ].map((profile) => {
                              const active = form.product_profile === profile.value;

                              return (
                                <button
                                  key={profile.value}
                                  type="button"
                                  disabled={Boolean(editingProduct)}
                                  onClick={() =>
                                    handleProductProfileChange(profile.value)
                                  }
                                  className={`cursor-pointer rounded-xl border px-3.5 py-3 text-left transition ${
                                    active
                                      ? profile.value === "SERVICE"
                                        ? "border-emerald-400/35 bg-emerald-500/[0.08]"
                                        : "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                                      : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] hover:border-[rgb(var(--btp-primary-border))]"
                                  } ${
                                    editingProduct
                                      ? "cursor-not-allowed opacity-70"
                                      : ""
                                  }`}
                                >
                                  <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                    {profile.label}
                                  </p>
                                  <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                    {profile.description}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {form.product_profile === "MEASURED" && (
                            <div className="mt-3 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-3">
                              <FieldLabel>Jenis Ukuran</FieldLabel>
                              <SmartSelect
                                value={form.measurement_type}
                                placeholder="Pilih jenis ukuran"
                                options={[
                                  {
                                    value: "LENGTH",
                                    label: "Panjang",
                                    description: "Meter dan centimeter",
                                  },
                                  {
                                    value: "WEIGHT",
                                    label: "Berat",
                                    description: "Gram dan kilogram",
                                  },
                                  {
                                    value: "VOLUME",
                                    label: "Volume",
                                    description: "Mililiter dan liter",
                                  },
                                  {
                                    value: "TIME",
                                    label: "Waktu",
                                    description: "Menit dan jam",
                                  },
                                ]}
                                onChange={handleMeasurementTypeChange}
                              />
                              <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                                Bubiq membuat satuan dan konversinya otomatis. Kategori tidak menentukan cara hitung produk.
                              </p>
                            </div>
                          )}

                          {editingProduct && (
                            <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3">
                              <p className="text-[10px] font-semibold leading-4 text-amber-400">
                                Cara jual biasa tetap dikunci untuk menjaga stok dan histori.
                              </p>

                              {inferProductProfile(editingProduct) === "UNIT" &&
                                String(editingProduct.item_type || "STOCK").toUpperCase() === "STOCK" && (
                                  <button
                                    type="button"
                                    onClick={() => openPackagingConversion(editingProduct)}
                                    className="mt-2 inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 text-[10px] font-black text-[rgb(var(--btp-primary))] transition hover:-translate-y-0.5"
                                  >
                                    <Package className="h-3.5 w-3.5" />
                                    Konversi ke Kemasan & Eceran
                                  </button>
                                )}
                            </div>
                          )}
                        </div>

                        <div>
                          <FieldLabel>Kategori Produk</FieldLabel>
                          <div className="flex items-stretch gap-2">
                            <div className="min-w-0 flex-1">
                              <SmartSelect
                                value={form.category_id}
                                placeholder="Pilih kategori"
                                options={categoryOptions}
                                onChange={handleCategoryChange}
                                onAdd={() => openQuickCreate("CATEGORY")}
                                addLabel="Tambah kategori"
                              />
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleDeleteSelectedCategory()}
                              disabled={!selectedCategory}
                              title={
                                selectedCategory
                                  ? `Hapus kategori ${selectedCategory.name}`
                                  : "Pilih kategori terlebih dahulu"
                              }
                              className="flex w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-rose-400/20 bg-rose-500/[0.06] text-rose-400 transition hover:bg-rose-500/[0.14] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                            Kategori hanya dapat dihapus jika belum dipakai produk atau klasifikasi.
                          </p>
                        </div>

                        <div>
                          <FieldLabel>SKU / Kode Barang</FieldLabel>
                          <input
                            value={
                              skuGenerating && !form.sku
                                ? "Membuat SKU otomatis..."
                                : form.sku
                            }
                            readOnly={!editingProduct}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                sku: event.target.value,
                              }))
                            }
                            placeholder={
                              editingProduct
                                ? "Contoh: SMZ-PS-128"
                                : form.category_id
                                  ? "SKU otomatis dibuat dari kategori"
                                  : "Pilih kategori dulu"
                            }
                            className={`${inputClass} ${
                              !editingProduct
                                ? "cursor-not-allowed bg-[rgb(var(--btp-surface-2)/0.52)] text-[rgb(var(--btp-text-muted))]"
                                : ""
                            }`}
                          />
                          <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                            {editingProduct
                              ? "SKU lama tetap bisa dipertahankan saat edit."
                              : skuGenerating
                                ? "Sedang membaca nomor SKU terakhir dari kategori ini."
                                : form.sku
                                  ? "SKU otomatis berdasarkan kategori dan nomor terakhir yang sudah ada."
                                  : "Pilih kategori agar SKU otomatis muncul."}
                          </p>
                        </div>

                        <div className="md:col-span-2">
                          <FieldLabel>Nama Produk</FieldLabel>
                          <input
                            value={form.name}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                name: event.target.value,
                              }))
                            }
                            placeholder="Contoh: Pompa Air Shimizu PS-128"
                            className={inputClass}
                          />
                        </div>

                        {supportsClassification && (
                          <div className="md:col-span-2 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-4">
                            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
                              <div>
                                <FieldLabel>Klasifikasi Produk</FieldLabel>
                                <div className="flex items-center gap-2">
                                  <div className="min-w-0 flex-1">
                                    <SmartSelect
                                      value={form.classification_id}
                                      placeholder="Pilih klasifikasi produk"
                                      options={classificationOptions}
                                      onChange={handleClassificationChange}
                                      onAdd={() => openQuickCreate("CLASSIFICATION")}
                                      addLabel="Tambah klasifikasi"
                                      allowClear
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={openSelectedClassificationEditor}
                                    disabled={!selectedClassification}
                                    title="Edit klasifikasi dan reward default"
                                    className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-35"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                </div>
                                <p className="mt-2 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                  Klasifikasi dikelola dari database dan dapat digunakan untuk semua jenis toko.
                                </p>
                              </div>

                              <div>
                                <FieldLabel>Aturan THR / Reward Produk</FieldLabel>
                                <SearchableSelect
                                  value={form.reward_mode}
                                  onChange={(nextValue) =>
                                    setForm((current) => ({
                                      ...current,
                                      reward_mode: nextValue as ProductForm["reward_mode"],
                                      reward_amount_override:
                                        nextValue === "ENABLED"
                                          ? current.reward_amount_override
                                          : 0,
                                    }))
                                  }
                                  searchable={false}
                                  ariaLabel="Aturan THR atau reward produk"
                                  options={[
                                    {
                                      value: "INHERIT",
                                      label: "Ikuti klasifikasi",
                                      description: "Nominal mengikuti klasifikasi produk",
                                    },
                                    {
                                      value: "ENABLED",
                                      label: "Nominal khusus produk",
                                      description: "Gunakan nominal berbeda untuk produk ini",
                                    },
                                    {
                                      value: "DISABLED",
                                      label: "Tidak mendapatkan reward",
                                      description: "Matikan reward hanya untuk produk ini",
                                    },
                                  ]}
                                />

                                {form.reward_mode === "ENABLED" && (
                                  <div className="mt-3">
                                    <FieldLabel>Nominal per Item</FieldLabel>
                                    <CurrencyInput
                                      value={form.reward_amount_override}
                                      onChange={(value: number) =>
                                        setForm((current) => ({
                                          ...current,
                                          reward_amount_override: value,
                                        }))
                                      }
                                      placeholder="Contoh: 10000"
                                      className={inputClass}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="mt-4 rounded-xl border border-amber-400/10 bg-amber-500/[0.035] px-3 py-2.5">
                              <p className="text-[9px] font-black uppercase tracking-[0.11em] text-amber-300/60">
                                THR / Reward Efektif
                              </p>
                              <p className="mt-1 text-[11px] font-black text-amber-100">
                                {automaticThrAmount > 0
                                  ? `${formatRupiah(automaticThrAmount)} / item`
                                  : "Tidak ada reward"}
                              </p>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {form.reward_mode === "ENABLED"
                                  ? "Override khusus produk"
                                  : form.reward_mode === "DISABLED"
                                    ? "Dinonaktifkan khusus produk"
                                    : selectedClassification?.reward_enabled
                                      ? `Mengikuti klasifikasi ${selectedClassification.name}`
                                      : "Mengikuti klasifikasi tanpa reward"}
                              </p>
                            </div>
                          </div>
                        )}


                        {supportsProductComponent && (
                          <div className="md:col-span-2 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex min-w-0 items-start gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                                  <Package className="h-4 w-4" />
                                </div>
                                <div>
                                  <p className="text-xs font-black text-[rgb(var(--btp-primary))]">
                                    Kelengkapan Komponen Produk
                                  </p>
                                  <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                    Hubungkan komponen bawaan seperti control box, head/kepala tabung, atau aksesori lain. Stok, batch, retur, exchange, dan retur supplier akan diproses sebagai barang fisik terpisah.
                                  </p>
                                </div>
                              </div>

                              <div className="grid shrink-0 grid-cols-2 rounded-xl border border-[rgb(var(--btp-border))] bg-black/10 p-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForm((current) => ({
                                      ...current,
                                      has_control_box: false,
                                    }))
                                  }
                                  className={`h-8 cursor-pointer rounded-lg px-3 text-[10px] font-black transition ${
                                    !form.has_control_box
                                      ? "bg-[rgb(var(--btp-surface-2)/0.80)] text-[rgb(var(--btp-text))]"
                                      : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                                  }`}
                                >
                                  Tidak Ada
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForm((current) => ({
                                      ...current,
                                      has_control_box: true,
                                      control_box_name: current.control_box_name.trim(),
                                      control_box_quantity:
                                        current.control_box_quantity > 0
                                          ? current.control_box_quantity
                                          : 1,
                                      control_box_default_cost:
                                        current.control_box_default_cost > 0
                                          ? current.control_box_default_cost
                                          : supportsControlBox
                                            ? 100_000
                                            : 0,
                                    }))
                                  }
                                  className={`h-8 cursor-pointer rounded-lg px-3 text-[10px] font-black transition ${
                                    form.has_control_box
                                      ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                                      : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                                  }`}
                                >
                                  Pakai Komponen
                                </button>
                              </div>
                            </div>

                            {form.has_control_box && (
                              <div className="mt-4 space-y-4 border-t border-[rgb(var(--btp-border))] pt-4">
                                <div className="rounded-xl border border-emerald-400/12 bg-emerald-500/[0.035] px-3.5 py-3">
                                  <p className="text-[10px] font-black btp-success-readable-text">
                                    Komponen bisa memakai produk existing
                                  </p>
                                  <p className="mt-1 text-[10px] font-medium leading-4 btp-success-readable-text/55">
                                    Pilih komponen existing jika sudah ada, atau kosongkan lalu isi komponen baru di bawah. Untuk pompa satelit, sistem tetap bisa membuat Control Box otomatis.
                                  </p>
                                </div>

                                <div>
                                  <FieldLabel>Pakai Existing Komponen</FieldLabel>
                                  <SmartSelect
                                    value={form.control_box_component_product_id}
                                    options={controlBoxProductOptions}
                                    placeholder="Pilih komponen yang sudah ada"
                                    allowClear
                                    onChange={(value) =>
                                      setForm((current) => {
                                        const product =
                                          value === ""
                                            ? null
                                            : products.find(
                                                (item) =>
                                                  item.id === Number(value),
                                              ) || null;

                                        if (!product) {
                                          return {
                                            ...current,
                                            control_box_component_product_id: "",
                                          };
                                        }

                                        const hasSellableUnit =
                                          product.product_units?.some(
                                            (unit) => unit.is_sellable !== false,
                                          ) ?? true;

                                        return {
                                          ...current,
                                          control_box_component_product_id:
                                            String(product.id),
                                          control_box_name: product.name,
                                          control_box_brand: "",
                                          control_box_power: "",
                                          control_box_phase: "",
                                          control_box_model: "",
                                          control_box_default_cost:
                                            current.control_box_default_cost > 0
                                              ? current.control_box_default_cost
                                              : getDisplayCostPrice(product),
                                          control_box_selling_price: Number(
                                            product.selling_price || 0,
                                          ),
                                          control_box_customer_price: Number(
                                            product.customer_price || 0,
                                          ),
                                          control_box_sellable_separately:
                                            hasSellableUnit,
                                        };
                                      })
                                    }
                                  />
                                  <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                                    Contoh: beberapa pompa satelit bisa memakai satu produk Control Box 0.5 HP yang sama. Beberapa tabung filter juga bisa memakai satu produk Head Tabung 1054 yang sama.
                                  </p>
                                </div>

                                {!supportsControlBox && !hasSelectedExistingControlBox && (
                                  <div className="space-y-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3.5 py-3">
                                    <div>
                                      <FieldLabel>Nama Komponen Baru</FieldLabel>
                                      <input
                                        value={form.control_box_name}
                                        onChange={(event) =>
                                          setForm((current) => ({
                                            ...current,
                                            control_box_name: event.target.value,
                                          }))
                                        }
                                        placeholder="Contoh: Head Tabung 1054"
                                        className={inputClass}
                                      />
                                      <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                                        Kosongkan pilihan existing di atas jika ingin sistem membuat produk komponen baru otomatis. Komponen baru akan menjadi produk biasa dengan satuan PCS dan bisa dijual terpisah jika toggle di bawah aktif.
                                      </p>
                                    </div>
                                  </div>
                                )}

                                {supportsControlBox && !hasSelectedExistingControlBox && (
                                  <>
                                    <div className="grid gap-3 sm:grid-cols-2">
                                      <div>
                                        <FieldLabel>Merk Control Box</FieldLabel>
                                        <input
                                          value={form.control_box_brand}
                                          onChange={(event) =>
                                            setForm((current) => ({
                                              ...current,
                                              control_box_brand: event.target.value,
                                            }))
                                          }
                                          placeholder="Contoh: Junhe"
                                          className={inputClass}
                                        />
                                      </div>

                                      <div>
                                        <FieldLabel>Daya / HP</FieldLabel>
                                        <input
                                          value={form.control_box_power}
                                          onChange={(event) =>
                                            setForm((current) => ({
                                              ...current,
                                              control_box_power: event.target.value,
                                            }))
                                          }
                                          placeholder="Contoh: 0.5 HP"
                                          className={inputClass}
                                        />
                                      </div>

                                      <div>
                                        <FieldLabel>Phase</FieldLabel>
                                        <SearchableSelect
                                          value={form.control_box_phase}
                                          onChange={(nextValue) =>
                                            setForm((current) => ({
                                              ...current,
                                              control_box_phase: String(nextValue),
                                            }))
                                          }
                                          placeholder="Pilih phase"
                                          searchable={false}
                                          clearable
                                          ariaLabel="Phase control box"
                                          options={[
                                            { value: "1_PHASE", label: "1 Phase" },
                                            { value: "3_PHASE", label: "3 Phase" },
                                          ]}
                                        />
                                      </div>

                                      <div>
                                        <FieldLabel>Model / Kode Box</FieldLabel>
                                        <input
                                          value={form.control_box_model}
                                          onChange={(event) =>
                                            setForm((current) => ({
                                              ...current,
                                              control_box_model: event.target.value,
                                            }))
                                          }
                                          placeholder="Opsional, isi jika ada perbedaan model"
                                          className={inputClass}
                                        />
                                      </div>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-2">
                                      <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3.5 py-3">
                                        <FieldLabel>Nama Control Box Otomatis</FieldLabel>
                                        <p className="mt-1 truncate text-xs font-black text-[rgb(var(--btp-text))]">
                                          {generatedControlBoxDisplayName || "Control Box [Merk] [Daya]"}
                                        </p>
                                      </div>
                                      <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3.5 py-3">
                                        <FieldLabel>SKU Control Box Otomatis</FieldLabel>
                                        <p className="mt-1 truncate text-xs font-black text-[rgb(var(--btp-text))]">
                                          {generatedControlBoxSku || "CB-[MERK]-[DAYA]-[PHASE]"}
                                        </p>
                                      </div>
                                      <p className="sm:col-span-2 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                        Control box baru tidak lagi memakai nama pompa sebagai nama/SKU. Model tetap disimpan sebagai identitas internal bila memang berbeda, tetapi SKU dibuat ringkas.
                                      </p>
                                    </div>
                                  </>
                                )}

                                {supportsControlBox && controlBoxComponentKey && (
                                  <div className={`rounded-xl border px-3.5 py-3 ${
                                    matchedControlBoxProduct
                                      ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                                      : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)]"
                                  }`}>
                                    <p className={`text-[10px] font-black ${
                                      matchedControlBoxProduct
                                        ? "text-[rgb(var(--btp-primary))]"
                                        : "text-[rgb(var(--btp-text-muted))]"
                                    }`}>
                                      {matchedControlBoxProduct
                                        ? "Control box yang sama sudah ditemukan"
                                        : "Control box baru akan dibuat"}
                                    </p>
                                    <p className="number-display mt-1 break-all text-[9px] font-bold tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                                      {controlBoxComponentKey}
                                    </p>
                                    {matchedControlBoxProduct && (
                                      <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-primary))]/55">
                                        Menggunakan {matchedControlBoxProduct.name} · stok {formatNumber(matchedControlBoxProduct.stock)} PCS
                                      </p>
                                    )}
                                  </div>
                                )}

                                <div className="grid gap-3 lg:grid-cols-3">
                                  <SettingChoice
                                    label="Dari supplier"
                                    description="Apakah komponen ikut saat produk dibeli dari supplier?"
                                    active={form.control_box_included_on_purchase}
                                    activeText="Termasuk"
                                    inactiveText="Tidak termasuk"
                                    onToggle={() =>
                                      setForm((current) => {
                                        const nextIncluded =
                                          !current.control_box_included_on_purchase;
                                        return {
                                          ...current,
                                          control_box_included_on_purchase:
                                            nextIncluded,
                                          control_box_default_cost:
                                            nextIncluded &&
                                            current.control_box_default_cost <= 0
                                              ? supportsControlBox
                                                ? 100_000
                                                : 0
                                              : current.control_box_default_cost,
                                        };
                                      })
                                    }
                                  />
                                  <SettingChoice
                                    label="Default penjualan"
                                    description="Pilihan awal saat produk masuk POS."
                                    active={form.control_box_default_on_sale}
                                    activeText="Dengan komponen"
                                    inactiveText="Tanpa komponen"
                                    onToggle={() =>
                                      setForm((current) => ({
                                        ...current,
                                        control_box_default_on_sale:
                                          !current.control_box_default_on_sale,
                                      }))
                                    }
                                  />
                                  <SettingChoice
                                    label="Pilihan di POS"
                                    description="Kasir boleh mengganti dengan/tanpa komponen."
                                    active={form.control_box_optional_on_sale}
                                    activeText="Boleh diubah"
                                    inactiveText="Ikuti default"
                                    onToggle={() =>
                                      setForm((current) => ({
                                        ...current,
                                        control_box_optional_on_sale:
                                          !current.control_box_optional_on_sale,
                                      }))
                                    }
                                  />
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <FieldLabel>Jumlah Komponen per Produk</FieldLabel>
                                    <input
                                      type="number"
                                      min={0.01}
                                      step="any"
                                      value={form.control_box_quantity || ""}
                                      onChange={(event) =>
                                        setForm((current) => ({
                                          ...current,
                                          control_box_quantity: Number(
                                            event.target.value || 0,
                                          ),
                                        }))
                                      }
                                      className={numberInputClass}
                                      placeholder="1"
                                    />
                                  </div>

                                  {isOwner && (
                                    <div>
                                      <FieldLabel>
                                        Alokasi Modal Komponen
                                      </FieldLabel>
                                      <CurrencyInput
                                        value={form.control_box_default_cost}
                                        onChange={(value) =>
                                          setForm((current) => ({
                                            ...current,
                                            control_box_default_cost: value,
                                          }))
                                        }
                                        placeholder="100.000"
                                        className={numberInputClass}
                                      />
                                      <p className="mt-2 text-[10px] font-semibold leading-4 text-amber-300/60">
                                        Modal produk utama disimpan sebesar modal total dikurangi alokasi komponen.
                                      </p>
                                    </div>
                                  )}
                                </div>

                                <SettingChoice
                                  label="Dapat dijual terpisah"
                                  description="Aktifkan agar komponen muncul sebagai barang tersendiri di POS."
                                  active={form.control_box_sellable_separately}
                                  activeText="Bisa dijual"
                                  inactiveText="Komponen saja"
                                  onToggle={() =>
                                    setForm((current) => ({
                                      ...current,
                                      control_box_sellable_separately:
                                        !current.control_box_sellable_separately,
                                    }))
                                  }
                                />

                                {form.control_box_sellable_separately && (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <div>
                                      <FieldLabel>{supportsControlBox ? "Harga Umum Control Box" : "Harga Umum Komponen"}</FieldLabel>
                                      <CurrencyInput
                                        value={form.control_box_selling_price}
                                        onChange={(value) =>
                                          setForm((current) => ({
                                            ...current,
                                            control_box_selling_price: value,
                                          }))
                                        }
                                        placeholder="0"
                                        className={numberInputClass}
                                      />
                                    </div>
                                    <div>
                                      <FieldLabel>{supportsControlBox ? "Harga Langganan Control Box" : "Harga Langganan Komponen"}</FieldLabel>
                                      <CurrencyInput
                                        value={form.control_box_customer_price}
                                        onChange={(value) =>
                                          setForm((current) => ({
                                            ...current,
                                            control_box_customer_price: value,
                                          }))
                                        }
                                        placeholder="0 = sama dengan umum"
                                        className={numberInputClass}
                                      />
                                    </div>
                                  </div>
                                )}

                                {selectedControlBoxProduct && (
                                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.46)] px-3.5 py-3">
                                    <div className="min-w-0">
                                      <p className="truncate text-[11px] font-black text-[rgb(var(--btp-text))]">
                                        {hasSelectedExistingControlBox
                                          ? "Existing komponen"
                                          : "Record komponen"}: {selectedControlBoxProduct.name}
                                      </p>
                                      <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                                        {selectedControlBoxProduct.sku} · Stok {formatNumber(selectedControlBoxProduct.stock)} PCS
                                      </p>
                                    </div>
                                    <Check className="h-4 w-4 shrink-0 btp-success-readable-text" />
                                  </div>
                                )}
                              </div>
                            )}

                          </div>
                        )}
                      </div>
                    </FormSection>
                  )}

                  {formStep === "STOCK" && (
                    <FormSection
                      icon={<Ruler className="h-4 w-4" />}
                      title="Stok & Satuan"
                      description={
                        hasLinearConversion
                          ? `Pilih satuan input. Stok tetap disimpan dalam ${linearUnitConfig?.baseUnit || "satuan dasar"}.`
                          : "Stok disimpan sesuai satuan dasar produk."
                      }
                    >
                      {isServiceForm && (
                        <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.07] p-4">
                          <div className="flex items-start gap-3">
                            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                            <div>
                              <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                                Jasa / Non-Stok
                              </p>
                              <p className="mt-1 text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
                                Item ini tidak meminta stok awal, minimum stok, batch FIFO, atau harga modal. Satuan otomatis LAYANAN dan qty di POS tetap 1.
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {!isServiceForm && (
                        <>
                      {!editingProduct && (
                        <div className="mb-4 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="text-xs font-black text-[rgb(var(--btp-primary))]">
                                Stok awal / barang existing
                              </p>
                              <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                Aktifkan hanya untuk barang yang sudah ada sebelum sistem dipakai. Jika produk baru nanti masuk lewat purchase, biarkan OFF agar tidak membuat batch palsu.
                              </p>
                            </div>

                            <button
                              type="button"
                              title={form.opening_stock_enabled ? "Nonaktifkan stok awal" : "Aktifkan stok awal"}
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  opening_stock_enabled:
                                    !current.opening_stock_enabled,
                                  stock: current.opening_stock_enabled
                                    ? 0
                                    : current.stock,
                                }))
                              }
                              className={`inline-flex h-10 shrink-0 cursor-pointer items-center rounded-xl px-4 text-xs font-black transition ${
                                form.opening_stock_enabled
                                  ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] hover:bg-[rgb(var(--btp-primary))]"
                                  : "border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2)/0.66)] hover:text-[rgb(var(--btp-primary))]"
                              }`}
                            >
                              {form.opening_stock_enabled
                                ? "Stok Awal Aktif"
                                : "Tanpa Stok Awal"}
                            </button>
                          </div>
                        </div>
                      )}

                      {form.product_profile === "PACKAGED" && (
                        <div className="mb-4 grid gap-3 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4 sm:grid-cols-2">
                          <div>
                            <FieldLabel>Satuan Eceran / Dasar</FieldLabel>
                            <input
                              value={form.base_unit}
                              onChange={(event) => {
                                const value = event.target.value.toUpperCase();
                                setForm((current) => ({
                                  ...current,
                                  base_unit: value,
                                  stock_input_unit:
                                    current.stock_input_unit === current.base_unit
                                      ? value
                                      : current.stock_input_unit,
                                }));
                              }}
                              placeholder="Contoh: PCS atau METER"
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <FieldLabel>Satuan Kemasan</FieldLabel>
                            <input
                              value={form.package_unit}
                              onChange={(event) => {
                                const value = event.target.value.toUpperCase();
                                setForm((current) => ({
                                  ...current,
                                  package_unit: value,
                                  stock_input_unit:
                                    current.stock_input_unit === current.package_unit
                                      ? value
                                      : current.stock_input_unit,
                                }));
                              }}
                              placeholder="Contoh: DUS, ROLL, BTG"
                              className={inputClass}
                            />
                          </div>
                          <p className="text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))] sm:col-span-2">
                            Contoh: 1 DUS = 24 PCS, 1 ROLL = 50 METER, atau 1 BTG = 4 METER. Nama kategori bebas.
                          </p>
                        </div>
                      )}

                      <div className="grid gap-3 md:grid-cols-3">
                        <div>
                          <FieldLabel>
                            {hasLinearConversion
                              ? "Satuan Input"
                              : "Satuan Dasar"}
                          </FieldLabel>

                          {allowedUnits.length === 0 ? (
                            <input
                              value={form.base_unit}
                              onChange={(event) => {
                                const value = event.target.value.toUpperCase();
                                setForm((current) => ({
                                  ...current,
                                  base_unit: value,
                                  stock_input_unit: value,
                                }));
                              }}
                              placeholder="Contoh: PCS"
                              className={inputClass}
                            />
                          ) : hasLinearConversion && linearUnitConfig ? (
                            <SmartSelect
                              value={selectedStockInputUnit}
                              placeholder="Pilih satuan input"
                              options={[
                                {
                                  value: linearUnitConfig.baseUnit,
                                  label: linearUnitConfig.baseUnit,
                                  description: `Input stok dalam ${linearUnitConfig.baseUnit}`,
                                },
                                {
                                  value: linearUnitConfig.alternateUnit,
                                  label: linearUnitConfig.alternateUnit,
                                  description: `Input stok dalam ${linearUnitConfig.alternateUnit}`,
                                },
                              ]}
                              onChange={handleStockInputUnitChange}
                            />
                          ) : allowedUnits.length === 1 ? (
                            <input
                              value={allowedUnits[0]}
                              disabled
                              className={disabledInputClass}
                            />
                          ) : (
                            <SmartSelect
                              value={form.stock_input_unit || form.base_unit}
                              placeholder="Pilih satuan"
                              options={allowedUnits.map((unit) => ({
                                value: unit,
                                label: unit,
                              }))}
                              onChange={(value) =>
                                setForm((current) => ({
                                  ...current,
                                  base_unit: value,
                                  stock_input_unit: value,
                                }))
                              }
                            />
                          )}
                        </div>

                        <div>
                          <FieldLabel>
                            Jumlah Stok ({priceUnitLabel})
                          </FieldLabel>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={createModeStockEnabled ? form.stock || "" : ""}
                            disabled={!createModeStockEnabled}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                stock: Number(event.target.value || 0),
                              }))
                            }
                            placeholder={
                              createModeStockEnabled
                                ? "0"
                                : "Masuk dari purchase"
                            }
                            className={
                              createModeStockEnabled
                                ? numberInputClass
                                : disabledInputClass
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel>
                            Minimum Stok ({priceUnitLabel})
                          </FieldLabel>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={form.min_stock || ""}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                min_stock: Number(event.target.value || 0),
                              }))
                            }
                            placeholder="0"
                            className={numberInputClass}
                          />
                        </div>
                      </div>

                      {isRollCategory && (
                        <div className="mt-4 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                          <div
                            className={`grid gap-3 md:items-end ${
                              selectedStockInputUnit === linearUnitConfig?.baseUnit
                                ? "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_220px]"
                                : "md:grid-cols-[minmax(0,1fr)_220px]"
                            }`}
                          >
                            <div>
                              <FieldLabel>Isi 1 {linearUnitConfig?.alternateUnit}</FieldLabel>
                              <input
                                type="number"
                                min={1}
                                step="any"
                                value={form.roll_conversion_qty || ""}
                                onChange={(event) => {
                                  const value = Number(event.target.value || 0);
                                  setForm((current) => ({
                                    ...current,
                                    roll_conversion_qty: value,
                                  }));
                                }}
                                placeholder="Contoh: 220"
                                className={numberInputClass}
                              />
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                Isi berapa {linearUnitConfig?.baseUnit} dalam 1 {linearUnitConfig?.alternateUnit}.
                              </p>
                            </div>

                            {selectedStockInputUnit === linearUnitConfig?.baseUnit && (
                              <div>
                                <FieldLabel>Jumlah {linearUnitConfig?.alternateUnit} Stok Awal</FieldLabel>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={form.roll_count || ""}
                                  onChange={(event) => {
                                    const value = Number(event.target.value || 0);
                                    setForm((current) => ({
                                      ...current,
                                      roll_count: value,
                                    }));
                                  }}
                                  placeholder="Opsional, contoh: 1"
                                  className={numberInputClass}
                                />
                                <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                  Opsional sebagai bantuan hitung stok awal.
                                </p>
                              </div>
                            )}

                            <div className="product-soft-panel rounded-xl px-3 py-3">
                              <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                                Hasil Konversi
                              </p>
                              <p className="number-display mt-1 text-xs font-black text-[rgb(var(--btp-primary))]">
                                1 {linearUnitConfig?.alternateUnit} = {formatNumber(conversionQty)} {linearUnitConfig?.baseUnit}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {form.product_profile === "MEASURED" && linearUnitConfig && (
                        <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3.5 py-3">
                          <Ruler className="mt-0.5 h-4 w-4 shrink-0 text-[rgb(var(--btp-primary))]" />
                          <div>
                            <p className="text-xs font-black text-[rgb(var(--btp-primary))]">
                              Konversi otomatis: 1 {linearUnitConfig.alternateUnit} = {formatNumber(conversionQty)} {linearUnitConfig.baseUnit}
                            </p>
                            <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                              Kasir dapat memilih kedua satuan tanpa membuat produk atau aturan konversi tambahan.
                            </p>
                          </div>
                        </div>
                      )}

                      {isPipeCategory && (
                        <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                Penjualan satuan eceran
                              </p>
                              <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                Aktifkan jika {linearUnitConfig?.baseUnit} boleh dipilih di POS. Nonaktifkan bila produk hanya dijual per {linearUnitConfig?.alternateUnit}.
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  pipe_meter_sellable:
                                    !current.pipe_meter_sellable,
                                  meter_selling_price:
                                    current.pipe_meter_sellable
                                      ? 0
                                      : current.meter_selling_price,
                                  meter_customer_price:
                                    current.pipe_meter_sellable
                                      ? 0
                                      : current.meter_customer_price,
                                }))
                              }
                              className={`product-pipe-sale-toggle inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-[11px] font-black transition ${
                                form.pipe_meter_sellable
                                  ? "product-pipe-sale-toggle-on border-emerald-400/35 bg-emerald-500/10 btp-success-readable-text"
                                  : "product-pipe-sale-toggle-off border-amber-400/45 bg-amber-500/10 btp-warning-readable-text hover:border-amber-400/65 hover:bg-amber-500/15"
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  form.pipe_meter_sellable
                                    ? "bg-emerald-400"
                                    : "bg-amber-400"
                                }`}
                              />
                              {form.pipe_meter_sellable
                                ? `Bisa dijual / ${linearUnitConfig?.baseUnit || "ECERAN"}`
                                : `Hanya dijual / ${linearUnitConfig?.alternateUnit || "KEMASAN"}`}
                            </button>
                          </div>
                        </div>
                      )}

                      {hasLinearConversion && conversionQty > 0 && (
                        <div className="mt-4 grid gap-2 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3 sm:grid-cols-3">
                          <div className="min-w-0 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3 py-2.5">
                            <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                              Stok tersimpan
                            </p>
                            <p className="number-display mt-1 whitespace-nowrap text-xs font-black text-[rgb(var(--btp-primary))]">
                              {formatNumber(canonicalStock)} {linearUnitConfig?.baseUnit || ""}
                            </p>
                          </div>

                          <div className="min-w-0 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3 py-2.5">
                            <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                              Setara
                            </p>
                            <p className="number-display mt-1 whitespace-nowrap text-xs font-black text-[rgb(var(--btp-text))]">
                              {formatNumber(
                                conversionQty > 0
                                  ? canonicalStock / conversionQty
                                  : 0,
                              )} {linearUnitConfig?.alternateUnit || ""}
                            </p>
                          </div>

                          <div className="min-w-0 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] px-3 py-2.5">
                            <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                              Modal / {linearUnitConfig?.baseUnit || "SATUAN"}
                            </p>
                            <p className="number-display mt-1 whitespace-nowrap text-xs font-black text-violet-200">
                              {formatRupiah(canonicalCostPrice)}
                            </p>
                          </div>
                        </div>
                      )}
                        </>
                      )}
                    </FormSection>
                  )}

                  {formStep === "PRICE" && (
                    <div className="space-y-4">
                      <FormSection
                        icon={<CircleDollarSign className="h-4 w-4" />}
                        title="Harga Produk"
                        description={
                          hasLinearConversion
                            ? form.product_profile === "MEASURED"
                              ? "Harga setiap satuan berdiri sendiri. Konversi hanya mengatur stok, bukan menyamakan harga jual."
                              : "Harga eceran dan kemasan dapat berbeda sesuai kebijakan toko."
                            : "Atur harga customer umum dan harga langganan."
                        }
                      >
                        {hasLinearConversion && linearUnitConfig ? (
                          <div className="space-y-4">
                            {isOwner && (
                              <div className="max-w-sm">
                                <PriceField
                                  label={`Harga Modal per ${priceUnitLabel}`}
                                  value={form.cost_price}
                                  onChange={(value) =>
                                    setForm((current) => ({
                                      ...current,
                                      cost_price: value,
                                    }))
                                  }
                                  helper={`Disimpan sebagai ${formatRupiah(canonicalCostPrice)} per ${linearUnitConfig.baseUnit}.`}
                                  inputClass={numberInputClass}
                                />
                              </div>
                            )}

                            <div className="grid gap-3 lg:grid-cols-2">
                              {isPipeCategory && !form.pipe_meter_sellable ? (
                                <div className="flex min-h-[178px] items-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-4">
                                  <div className="flex items-start gap-3">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.62)] text-[rgb(var(--btp-text-soft))]">
                                      <Ruler className="h-4 w-4" />
                                    </div>
                                    <div>
                                      <p className="text-xs font-black text-[rgb(var(--btp-text-muted))]">
                                        {linearUnitConfig.baseUnit} hanya untuk penyimpanan stok
                                      </p>
                                      <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                        Harga eceran tidak wajib dan satuan {linearUnitConfig.baseUnit} tidak muncul di POS. Aktifkan dari tahap Stok & Satuan bila satuan dasar boleh dijual.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                                  <div className="mb-3 flex items-center justify-between gap-3">
                                    <div>
                                      <p className="text-xs font-black text-[rgb(var(--btp-primary))]">
                                        Harga {linearUnitConfig.baseUnit}
                                      </p>
                                      <p className="mt-0.5 text-[9px] font-medium text-[rgb(var(--btp-text-soft))]">
                                        Harga jual per {linearUnitConfig.baseUnit.toLowerCase()}.
                                      </p>
                                    </div>
                                    <span className="rounded-lg bg-[rgb(var(--btp-primary-soft))] px-2 py-1 text-[9px] font-black text-[rgb(var(--btp-primary))]">
                                      {linearUnitConfig.baseUnit}
                                    </span>
                                  </div>
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <PriceField
                                      label="Konsumen Umum"
                                      value={form.meter_selling_price}
                                      onChange={(value) =>
                                        setForm((current) => ({
                                          ...current,
                                          meter_selling_price: value,
                                        }))
                                      }
                                      helper={
                                        isOwner && form.meter_selling_price > 0
                                          ? `Profit ${formatRupiah(meterGeneralProfit)} · tidak mengubah harga ${linearUnitConfig.alternateUnit}`
                                          : form.product_profile === "MEASURED"
                                            ? `Tarif utama per ${linearUnitConfig.baseUnit}; harga ${linearUnitConfig.alternateUnit} diatur terpisah.`
                                            : `Harga umum per ${linearUnitConfig.baseUnit}.`
                                      }
                                      inputClass={numberInputClass}
                                      tone="cyan"
                                    />
                                    {isOwner && (
                                      <PriceField
                                        label="Langganan / Tukang"
                                        value={form.meter_customer_price}
                                        onChange={(value) =>
                                          setForm((current) => ({
                                            ...current,
                                            meter_customer_price: value,
                                          }))
                                        }
                                        helper={
                                          form.meter_customer_price > 0
                                            ? `Profit ${formatRupiah(meterCustomerProfit)}`
                                            : "0 = sama dengan harga umum"
                                        }
                                        inputClass={numberInputClass}
                                        tone="violet"
                                      />
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="rounded-2xl border border-violet-400/12 bg-violet-500/[0.025] p-4">
                                <div className="mb-3 flex items-center justify-between gap-3">
                                  <div>
                                    <p className="text-xs font-black text-violet-100">
                                      Harga {linearUnitConfig.alternateUnit}
                                    </p>
                                    <p className="mt-0.5 text-[9px] font-medium text-[rgb(var(--btp-text-soft))]">
                                      Harga jual per{" "}
                                      {linearUnitConfig.alternateUnit.toLowerCase()}
                                      .
                                    </p>
                                  </div>
                                  <span className="rounded-lg bg-violet-500/10 px-2 py-1 text-[9px] font-black text-violet-300">
                                    {linearUnitConfig.alternateUnit}
                                  </span>
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <PriceField
                                    label="Konsumen Umum"
                                    value={form.alternate_selling_price}
                                    onChange={(value) =>
                                      setForm((current) => ({
                                        ...current,
                                        alternate_selling_price: value,
                                      }))
                                    }
                                    helper={
                                      form.product_profile === "MEASURED" &&
                                      form.alternate_selling_price > 0 &&
                                      alternateGeneralEquivalentBasePrice > 0
                                        ? `Profit ${formatRupiah(alternateGeneralProfit)} · setara ${formatRupiah(alternateGeneralEquivalentBasePrice)} / ${linearUnitConfig.baseUnit}${
                                            alternateGeneralPremiumPercent !== null &&
                                            alternateGeneralPremiumPercent > 0
                                              ? ` · ${measuredPremiumLabel} ${formatNumber(alternateGeneralPremiumPercent)}%`
                                              : ""
                                          }`
                                        : "Tarif eceran independen; boleh lebih mahal daripada harga satuan dasar."
                                    }
                                    inputClass={numberInputClass}
                                    tone="cyan"
                                  />
                                  {isOwner && (
                                    <PriceField
                                      label="Langganan / Tukang"
                                      value={form.alternate_customer_price}
                                      onChange={(value) =>
                                        setForm((current) => ({
                                          ...current,
                                          alternate_customer_price: value,
                                        }))
                                      }
                                      helper={
                                        form.alternate_customer_price > 0 &&
                                        alternateCustomerEquivalentBasePrice > 0
                                          ? `Profit ${formatRupiah(alternateCustomerProfit)} · setara ${formatRupiah(alternateCustomerEquivalentBasePrice)} / ${linearUnitConfig.baseUnit}${
                                              alternateCustomerPremiumPercent !== null &&
                                              alternateCustomerPremiumPercent > 0
                                                ? ` · ${measuredPremiumLabel} ${formatNumber(alternateCustomerPremiumPercent)}%`
                                                : ""
                                            }`
                                          : "0 = sama dengan harga umum satuan ini"
                                      }
                                      inputClass={numberInputClass}
                                      tone="violet"
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="grid gap-3 md:grid-cols-3">
                            {isOwner && !isServiceForm && (
                              <PriceField
                                label={
                                  supportsControlBox &&
                                  form.has_control_box &&
                                  form.control_box_included_on_purchase
                                    ? "Harga Modal Set (Produk + Box)"
                                    : `Harga Modal per ${priceUnitLabel}`
                                }
                                value={form.cost_price}
                                onChange={(value) =>
                                  setForm((current) => ({
                                    ...current,
                                    cost_price: value,
                                  }))
                                }
                                helper={
                                  supportsControlBox &&
                                  form.has_control_box &&
                                  form.control_box_included_on_purchase
                                    ? `Tersimpan: produk utama ${formatRupiah(mainProductCostPrice)} + box ${formatRupiah(controlBoxAllocatedCost)}`
                                    : "Dasar perhitungan margin dan nilai stok."
                                }
                                inputClass={numberInputClass}
                              />
                            )}
                            <PriceField
                              label={
                                isServiceForm
                                  ? "Harga Default Jasa"
                                  : `Harga Konsumen Umum per ${priceUnitLabel}`
                              }
                              value={form.selling_price}
                              onChange={(value) =>
                                setForm((current) => ({
                                  ...current,
                                  selling_price: value,
                                }))
                              }
                              helper={
                                isServiceForm
                                  ? form.allow_custom_price
                                    ? "Boleh 0. Nominal dapat diisi langsung di POS."
                                    : "Harga tetap yang digunakan di POS."
                                  : isOwner && form.selling_price > 0
                                    ? `Profit ${formatRupiah(generalProfit)}`
                                    : "Harga normal untuk customer umum."
                              }
                              inputClass={numberInputClass}
                              tone="cyan"
                            />
                            {isOwner && !isServiceForm && (
                              <PriceField
                                label={`Harga Langganan per ${priceUnitLabel}`}
                                value={form.customer_price}
                                onChange={(value) =>
                                  setForm((current) => ({
                                    ...current,
                                    customer_price: value,
                                  }))
                                }
                                helper={
                                  form.customer_price > 0
                                    ? `Profit ${formatRupiah(registeredProfit)}`
                                    : "0 = sama dengan harga umum"
                                }
                                inputClass={numberInputClass}
                                tone="violet"
                              />
                            )}
                          </div>
                        )}

                        {isServiceForm && (
                          <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4">
                            <label className="flex cursor-pointer items-center justify-between gap-4">
                              <div>
                                <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                  Harga dapat diubah di POS
                                </p>
                                <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                  Cocok untuk ongkos kirim yang nominalnya berbeda setiap transaksi. Qty tetap 1.
                                </p>
                              </div>
                              <input
                                type="checkbox"
                                checked={form.allow_custom_price}
                                onChange={(event) =>
                                  setForm((current) => ({
                                    ...current,
                                    allow_custom_price: event.target.checked,
                                  }))
                                }
                                className="h-4 w-4 cursor-pointer accent-emerald-500"
                              />
                            </label>
                          </div>
                        )}

                        {isPumpCategory &&
                          form.pump_type &&
                          form.cost_price > 0 &&
                          (recommendedPrice.generalPrice > 0 ||
                            recommendedPrice.registeredPrice > 0) && (
                            <div className="mt-4 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                              <div className="flex items-start gap-3">
                                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[rgb(var(--btp-primary))]" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-black text-[rgb(var(--btp-primary))]">
                                    Smart Pricing Recommendation
                                  </p>
                                  <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                                    Gunakan sebagai referensi, bukan harga
                                    wajib.
                                  </p>
                                </div>
                              </div>
                              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <RecommendationCard
                                  label="Langganan / Tukang"
                                  value={recommendedPrice.registeredPrice}
                                  tone="violet"
                                  onApply={() =>
                                    setForm((current) => ({
                                      ...current,
                                      customer_price:
                                        recommendedPrice.registeredPrice,
                                    }))
                                  }
                                />
                                <RecommendationCard
                                  label="Konsumen Umum"
                                  value={recommendedPrice.generalPrice}
                                  tone="emerald"
                                  onApply={() =>
                                    setForm((current) => ({
                                      ...current,
                                      selling_price:
                                        recommendedPrice.generalPrice,
                                    }))
                                  }
                                />
                              </div>
                            </div>
                          )}
                      </FormSection>

                      {supportsClassification && (form.classification_id || form.reward_mode === "ENABLED") && (
                        <div
                          className={`flex items-start gap-3 rounded-2xl border p-4 ${
                            automaticThrAmount > 0
                              ? "border-amber-400/15 bg-amber-500/[0.045]"
                              : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)]"
                          }`}
                        >
                          <Sparkles
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              automaticThrAmount > 0
                                ? "text-amber-300"
                                : "text-[rgb(var(--btp-text-soft))]"
                            }`}
                          />
                          <div>
                            <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                              {automaticThrAmount > 0
                                ? "THR / reward aktif"
                                : "Tidak ada THR / reward"}
                            </p>
                            <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                              {automaticThrAmount > 0
                                ? `${selectedClassification?.name || "Produk ini"} memberikan THR/reward ${formatRupiah(automaticThrAmount)} per item untuk customer terdaftar.`
                                : "Produk ini tidak menambah saldo THR/reward customer."}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <aside className="product-modal-side min-h-full min-w-0 border-t p-4 sm:p-4 xl:border-l xl:border-t-0">
                  <details open className="live-product-summary xl:sticky xl:top-4">
                    <summary>Ringkasan produk</summary>

                    <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.46)] p-4">
                      <div className="flex items-start gap-3 border-b border-[rgb(var(--btp-border))] pb-4">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                          <Package className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                            {form.name.trim() || "Produk baru"}
                          </p>
                          <p className="number-display mt-1 truncate text-[9px] font-bold uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                            {form.sku.trim() || "SKU belum diisi"}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-3">
                        <PreviewRow
                          label="Kategori"
                          value={selectedCategory?.name || "-"}
                        />
                        <PreviewRow
                          label="Stok input"
                          value={`${formatNumber(form.stock)} ${priceUnitLabel}`}
                          number
                        />
                        {hasLinearConversion && (
                          <PreviewRow
                            label="Stok tersimpan"
                            value={`${formatNumber(canonicalStock)} METER`}
                            number
                            highlight="cyan"
                          />
                        )}
                        {isOwner && (
                          <>
                            <PreviewRow
                              label={
                                supportsControlBox &&
                                form.has_control_box &&
                                form.control_box_included_on_purchase
                                  ? "HPP / Modal Set"
                                  : `Modal / ${priceUnitLabel}`
                              }
                              value={formatRupiah(form.cost_price)}
                              number
                            />
                            {hasLinearConversion &&
                              priceUnitLabel !==
                                String(linearUnitConfig?.baseUnit || "METER") && (
                                <PreviewRow
                                  label={`HPP dasar / ${
                                    linearUnitConfig?.baseUnit || "METER"
                                  }`}
                                  value={formatRupiah(canonicalCostPrice)}
                                  number
                                  highlight="violet"
                                />
                              )}
                          </>
                        )}
                        <PreviewRow
                          label="Harga umum"
                          value={formatRupiah(
                            hasLinearConversion
                              ? isPipeCategory && !form.pipe_meter_sellable
                                ? alternateGeneralPrice
                                : meterGeneralPrice
                              : form.selling_price,
                          )}
                          number
                          highlight="cyan"
                        />
                        {supportsControlBox && form.has_control_box && (
                          <PreviewRow
                            label="Control box"
                            value={
                              selectedControlBoxProduct?.name ||
                              generatedControlBoxDisplayName ||
                              "Komponen otomatis"
                            }
                            highlight="amber"
                          />
                        )}
                        {isOwner && (
                          <PreviewRow
                            label="Harga langganan"
                            value={
                              Number(
                                hasLinearConversion
                                  ? isPipeCategory && !form.pipe_meter_sellable
                                    ? alternateCustomerPrice
                                    : meterCustomerPrice
                                  : form.customer_price,
                              ) > 0
                                ? formatRupiah(
                                    hasLinearConversion
                                      ? isPipeCategory &&
                                        !form.pipe_meter_sellable
                                        ? alternateCustomerPrice
                                        : meterCustomerPrice
                                      : form.customer_price,
                                  )
                                : formatRupiah(
                                    hasLinearConversion
                                      ? isPipeCategory &&
                                        !form.pipe_meter_sellable
                                        ? alternateGeneralPrice
                                        : meterGeneralPrice
                                      : form.selling_price,
                                  )
                            }
                            number
                            highlight="violet"
                          />
                        )}
                      </div>
                    </div>

                    {isOwner && (
                      <div className="mt-3 rounded-2xl btp-success-readable-card p-4">
                        <p className="text-[9px] font-black uppercase tracking-[0.12em] btp-success-readable-muted">
                          Estimasi Nilai Stok
                        </p>
                        <p className="number-display mt-1.5 text-base font-black btp-success-readable-text">
                          {formatRupiah(
                            hasLinearConversion
                              ? Math.max(canonicalStock, 0) *
                                  Math.max(canonicalCostPrice, 0)
                              : Math.max(form.stock, 0) *
                                  Math.max(form.cost_price, 0),
                          )}
                        </p>
                      </div>
                    )}
                  </details>
                </aside>
              </div>
            </div>

            {formError && (
              <div role="alert" className="forma-editor-error mx-4 my-2 rounded-xl border px-4 py-3 text-xs font-bold sm:mx-6">
                {formError}
              </div>
            )}
            <footer className="forma-editor-footer product-modal-strip flex items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
              <button type="button" onClick={closeModal} disabled={saving} className="forma-editor-secondary">Batal</button>
              <div className="flex flex-wrap justify-end gap-2">
                {currentFormStepIndex > 0 && <button type="button" onClick={goToPreviousFormStep} disabled={saving} className="forma-editor-secondary">Kembali</button>}
                {currentFormStepIndex < formStepOrder.length - 1 && <button type="button" onClick={goToNextFormStep} disabled={saving} className="forma-editor-secondary">Lanjut →</button>}
                <button type="button" onClick={handleSubmit} disabled={saving} className="forma-editor-save">
                  {saving ? "Menyimpan..." : editingProduct ? "Simpan perubahan" : "Simpan produk"}
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}


      {packagingConversionProduct &&
        createPortal(
          <div className="studio-inventory-portal forma-dialog-backdrop fixed inset-0 z-[2147483200] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-[0_30px_120px_rgba(0,0,0,0.62)]">
              <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
                <div className="min-w-0">
                  <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                    Konversi ke Kemasan & Eceran
                  </p>
                  <p className="mt-1 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {packagingConversionProduct.name} · stok saat ini {formatNumber(packagingConversionProduct.stock)} {packagingConversionProduct.base_unit}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closePackagingConversion}
                  disabled={packagingConversionSaving}
                  className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)] hover:text-[rgb(var(--btp-text))] disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[72dvh] overflow-y-auto p-5">
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3 text-[10px] font-semibold leading-4 text-amber-300">
                  Konversi tetap memakai produk dan SKU yang sama. Histori penjualan lama tetap tampil dalam unit kemasan, sedangkan qty dasar, batch, dan HPP dinormalisasi ke satuan eceran. Total transaksi, invoice, pembayaran, dan tanggal lama tidak diubah. Produk yang masih menjadi komponen aktif tetap akan ditolak.
                </div>

                {packagingConversionError && (
                  <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-500/[0.07] px-3 py-2.5 text-[10px] font-bold text-rose-300">
                    {packagingConversionError}
                  </div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel>Satuan Eceran Baru</FieldLabel>
                    <input
                      value={packagingConversionForm.base_unit}
                      onChange={(event) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          base_unit: event.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="PCS"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <FieldLabel>Satuan Kemasan Lama</FieldLabel>
                    <input
                      value={packagingConversionForm.package_unit}
                      readOnly
                      className={`${inputClass} cursor-not-allowed opacity-75`}
                    />
                  </div>

                  <div>
                    <FieldLabel>Isi per Kemasan</FieldLabel>
                    <input
                      type="number"
                      min="2"
                      step="1"
                      value={packagingConversionForm.conversion_qty || ""}
                      onChange={(event) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          conversion_qty: Number(event.target.value || 0),
                        }))
                      }
                      placeholder="100"
                      className={numberInputClass}
                    />
                    <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                      Contoh: 1 {packagingConversionForm.package_unit || "PAK"} = 100 {packagingConversionForm.base_unit || "PCS"}.
                    </p>
                  </div>

                  <div>
                    <FieldLabel>Tampilan Stok Utama</FieldLabel>
                    <select
                      value={packagingConversionForm.stock_display_unit}
                      onChange={(event) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          stock_display_unit: event.target.value,
                        }))
                      }
                      className={inputClass}
                    >
                      <option value={packagingConversionForm.package_unit}>
                        {packagingConversionForm.package_unit || "PAK"}
                      </option>
                      <option value={packagingConversionForm.base_unit}>
                        {packagingConversionForm.base_unit || "PCS"}
                      </option>
                    </select>
                  </div>
                </div>

                <div className="mt-5 grid gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel>Harga Jual Eceran</FieldLabel>
                    <CurrencyInput
                      value={packagingConversionForm.base_selling_price}
                      onChange={(value) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          base_selling_price: value,
                        }))
                      }
                      placeholder="Harga per PCS"
                      className={numberInputClass}
                    />
                  </div>

                  <div>
                    <FieldLabel>Harga Langganan Eceran</FieldLabel>
                    <CurrencyInput
                      value={packagingConversionForm.base_customer_price}
                      onChange={(value) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          base_customer_price: value,
                        }))
                      }
                      placeholder="0 = mengikuti umum"
                      className={numberInputClass}
                    />
                  </div>

                  <div>
                    <FieldLabel>Harga Jual per Kemasan</FieldLabel>
                    <CurrencyInput
                      value={packagingConversionForm.package_selling_price}
                      onChange={(value) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          package_selling_price: value,
                        }))
                      }
                      placeholder="Harga per PAK"
                      className={numberInputClass}
                    />
                  </div>

                  <div>
                    <FieldLabel>Harga Langganan per Kemasan</FieldLabel>
                    <CurrencyInput
                      value={packagingConversionForm.package_customer_price}
                      onChange={(value) =>
                        setPackagingConversionForm((current) => ({
                          ...current,
                          package_customer_price: value,
                        }))
                      }
                      placeholder="0 = mengikuti umum"
                      className={numberInputClass}
                    />
                  </div>
                </div>

                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.055] p-3.5">
                  <input
                    type="checkbox"
                    checked={packagingConversionConfirmed}
                    onChange={(event) => {
                      setPackagingConversionConfirmed(event.target.checked);
                      if (event.target.checked) setPackagingConversionError("");
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--btp-primary))]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-black text-amber-300">
                      Saya memahami dan setuju migrasi histori pada produk yang sama
                    </span>
                    <span className="mt-1 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                      Qty/HPP dasar pada purchase, batch, alokasi penjualan, retur, exchange, dan stock movement akan dikonversi. Nominal total dan pembayaran tidak berubah.
                    </span>
                  </span>
                </label>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3">
                    <p className="text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">Stok Lama</p>
                    <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
                      {formatNumber(packagingConversionProduct.stock)} {packagingConversionProduct.base_unit}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-3">
                    <p className="text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">Stok Baru</p>
                    <p className="mt-1 text-xs font-black text-[rgb(var(--btp-primary))]">
                      {formatNumber(
                        Number(packagingConversionProduct.stock || 0) *
                          Number(packagingConversionForm.conversion_qty || 0),
                      )} {packagingConversionForm.base_unit || "PCS"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3">
                    <p className="text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">Nilai Stok</p>
                    <p className="mt-1 text-xs font-black text-emerald-300">Tetap</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[rgb(var(--btp-border))] px-5 py-4">
                <button
                  type="button"
                  onClick={closePackagingConversion}
                  disabled={packagingConversionSaving}
                  className="btp-btn btp-btn-muted"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handlePackagingConversion()}
                  disabled={
                    packagingConversionSaving || !packagingConversionConfirmed
                  }
                  className="btp-btn btp-btn-primary"
                >
                  <Package className="h-4 w-4" />
                  {packagingConversionSaving
                    ? "Mengonversi..."
                    : "Konversi Produk & Histori"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}


      {batchDrawerOpen && batchDrawerProduct && (
        <ProductBatchDrawer
          open={batchDrawerVisible}
          product={batchDrawerProduct}
          data={batchDrawerData}
          loading={batchDrawerLoading}
          error={batchDrawerError}
          onClose={closeBatchDrawer}
        />
      )}

      {quickCreateType && (
        <QuickCreateDialog
          type={quickCreateType}
          editingClassification={Boolean(quickEditClassificationId)}
          value={quickCreateName}
          loading={quickCreating}
          error={quickCreateError}
          onChange={(value) => {
            setQuickCreateName(value);
            if (quickCreateError) setQuickCreateError("");
          }}
          onClose={() => {
            if (quickCreating) return;
            setQuickCreateType(null);
            setQuickEditClassificationId(null);
            setQuickCreateName("");
            setQuickCreateError("");
            setQuickCreateRewardEnabled(false);
            setQuickCreateRewardAmount(0);
            setFormError("");
          }}
          categoryName={selectedCategory?.name || ""}
          rewardEnabled={quickCreateRewardEnabled}
          rewardAmount={quickCreateRewardAmount}
          onRewardEnabledChange={setQuickCreateRewardEnabled}
          onRewardAmountChange={setQuickCreateRewardAmount}
          onSubmit={handleQuickCreate}
        />
      )}
    </main>
  );
}

function ProductBatchDrawer({
  open,
  product,
  data,
  loading,
  error,
  onClose,
}: {
  open: boolean;
  product: Product;
  data: ProductBatchDrawerData | null;
  loading: boolean;
  error: string;
  onClose: () => void;
}) {
  if (typeof document === "undefined") return null;

  const summary = data?.summary;
  const batches = data?.batches || [];
  const batchPresentation = getBatchUnitPresentation(product, data);
  const displayUnit = batchPresentation.primaryUnitName;
  const hppAcuan = getBatchPrimaryCost(summary?.max_hpp || 0, batchPresentation);
  const fifoNextHpp = getBatchPrimaryCost(summary?.fifo_next_hpp || 0, batchPresentation);
  const totalStockDisplay = getBatchPrimaryQty(
    summary?.total_stock || 0,
    batchPresentation,
  );
  const showBaseUnit = shouldShowBaseBatchUnit(batchPresentation);

  return createPortal(
    <div className="studio-inventory-portal fixed inset-0 z-[2147483050] overflow-hidden">
      <button
        type="button"
        aria-label="Tutup detail batch"
        onClick={onClose}
        className={`absolute inset-0 cursor-default bg-slate-950/65 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      <aside
        className={`product-modal-shell absolute inset-y-0 right-0 flex w-full max-w-[920px] flex-col overflow-hidden border-l shadow-[-28px_0_80px_rgb(0_0_0_/_0.32)] transition-all duration-300 ease-out motion-reduce:transition-none ${
          open ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"
        }`}
      >
        <header className="border-b border-[rgb(var(--btp-border))] px-4 py-4 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                <Layers3 className="h-5 w-5" />
              </div>

              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-primary))]/75">
                  Detail Batch HPP
                </p>
                <h2 className="mt-1 truncate text-base font-black text-[rgb(var(--btp-text))] sm:text-xl">
                  {data?.product.name || product.name}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                  <span className="number-display">{data?.product.sku || product.sku}</span>
                  <span>·</span>
                  <span>{data?.product.category_name || product.categories?.name || "Tanpa kategori"}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.50)] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.74)] hover:text-[rgb(var(--btp-primary))]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                <Layers3 className="h-5 w-5 animate-pulse" />
              </div>
              <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
                Memuat detail batch...
              </p>
              <p className="mt-1 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                Mengambil HPP FIFO, komponen, dan nilai stok fisik aktif.
              </p>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[0.07] p-4 text-sm font-bold text-rose-200">
              {error}
            </div>
          ) : (
            <div className="space-y-4">
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <BatchSummaryCard
                  label="Batch Aktif"
                  value={formatNumber(summary?.active_batch_count || 0)}
                  caption="qty sisa lebih dari 0"
                />
                <BatchSummaryCard
                  label="HPP Acuan"
                  value={formatRupiah(hppAcuan)}
                  caption={`tertinggi per ${displayUnit}`}
                  number
                />
                <BatchSummaryCard
                  label="FIFO Berikutnya"
                  value={formatRupiah(fifoNextHpp)}
                  caption={`estimasi per ${displayUnit}`}
                  number
                />
                <BatchSummaryCard
                  label="Nilai Stok"
                  value={formatRupiah(summary?.inventory_value || 0)}
                  caption={
                    showBaseUnit
                      ? `${formatNumber(totalStockDisplay)} ${displayUnit} · = ${formatNumber(summary?.total_stock || 0)} ${batchPresentation.baseUnitName}`
                      : `${formatNumber(totalStockDisplay)} ${displayUnit}`
                  }
                  number
                />
              </section>

              <section className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.34)] p-3">
                <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                      Batch aktif produk
                    </h3>
                    <p className="mt-1 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                      Batch habis tidak dihitung. Nilai stok fisik memakai HPP produk; HPP final tetap acuan jual set.
                    </p>
                  </div>
                  <div className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-primary))]">
                    Range {formatRupiah(getBatchPrimaryCost(summary?.min_hpp || 0, batchPresentation))} - {formatRupiah(hppAcuan)} / {displayUnit}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead>
                      <tr className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        <th className="px-3 py-2">Batch</th>
                        <th className="px-3 py-2">Tanggal</th>
                        <th className="px-3 py-2">Invoice</th>
                        <th className="px-3 py-2 text-right">Qty Awal</th>
                        <th className="px-3 py-2 text-right">Qty Sisa</th>
                        <th className="px-3 py-2 text-right">HPP Produk</th>
                        <th className="px-3 py-2 text-right">Komponen</th>
                        <th className="px-3 py-2 text-right">Final HPP/{displayUnit}</th>
                        <th className="px-3 py-2 text-right">Nilai Sisa</th>
                      </tr>
                    </thead>
                    <tbody className="">
                      {batches.map((batch) => (
                        <tr
                          key={batch.stock_batch_id}
                          className="transition hover:bg-[rgb(var(--btp-surface-2)/0.46)]"
                        >
                          <td className="px-3 py-2">
                            <div className="flex flex-col">
                              <span className="number-display text-xs font-black text-[rgb(var(--btp-text))]">
                                #{batch.stock_batch_id}
                              </span>
                              <span className="mt-0.5 text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-primary))]">
                                {formatBatchRole(batch.item_role)}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-[11px] font-bold text-[rgb(var(--btp-text-muted))]">
                            {formatDateShort(batch.purchase_date || batch.created_at)}
                          </td>
                          <td className="px-3 py-2">
                            <span className="number-display rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-2 py-1 text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                              {batch.supplier_invoice || "-"}
                            </span>
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black text-[rgb(var(--btp-text-muted))]">
                            <BatchQtyDisplay
                              value={batch.qty_in}
                              presentation={batchPresentation}
                            />
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black text-[rgb(var(--btp-text))]">
                            <BatchQtyDisplay
                              value={batch.qty_remaining}
                              presentation={batchPresentation}
                            />
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black">
                            <BatchHppDisplay
                              value={batch.main_hpp}
                              presentation={batchPresentation}
                            />
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black">
                            <BatchHppDisplay
                              value={batch.component_hpp_per_unit}
                              presentation={batchPresentation}
                            />
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black">
                            <BatchHppDisplay
                              value={batch.final_hpp_per_unit}
                              presentation={batchPresentation}
                              primaryClassName="text-[rgb(var(--btp-primary))]"
                            />
                          </td>
                          <td className="number-display px-3 py-2 text-right font-black text-[rgb(var(--btp-text))]">
                            {formatRupiah(batch.inventory_value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {batches.length === 0 && (
                  <div className="py-10 text-center text-sm font-bold text-[rgb(var(--btp-text-soft))]">
                    Tidak ada batch aktif untuk produk ini.
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function BatchSummaryCard({
  label,
  value,
  caption,
  number = false,
}: {
  label: string;
  value: string;
  caption: string;
  number?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3">
      <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p
        className={`mt-2 truncate text-lg font-black text-[rgb(var(--btp-text))] ${
          number ? "number-display" : ""
        }`}
      >
        {value}
      </p>
      <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
        {caption}
      </p>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  activeSort,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey: ProductSortKey;
  activeSort: ProductSortState;
  onSort: (key: ProductSortKey) => void;
  align?: "left" | "center" | "right";
}) {
  const isActive = activeSort.key === sortKey;
  const arrow = isActive
    ? activeSort.direction === "asc"
      ? "↑"
      : "↓"
    : "↕";

  const alignClass =
    align === "right"
      ? "justify-end text-right"
      : align === "center"
        ? "justify-center text-center"
        : "justify-start text-left";

  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`inline-flex w-full cursor-pointer select-none items-center gap-1.5 rounded-lg px-1.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] transition-colors hover:text-[rgb(var(--btp-primary))] focus:outline-none active:bg-transparent ${alignClass} ${
        isActive
          ? "text-[rgb(var(--btp-primary))]"
          : "text-[rgb(var(--btp-text-soft))]"
      }`}
      title={`Urutkan berdasarkan ${label}`}
    >
      <span>{label}</span>
      <span className="number-display text-[9px] leading-none opacity-75">
        {arrow}
      </span>
    </button>
  );
}

function MetricCard({
  label,
  value,
  caption,
  icon,
  tone,
}: {
  label: string;
  value: string;
  caption: string;
  icon: ReactNode;
  tone: "blue" | "violet" | "amber" | "emerald";
}) {
  const toneClasses = {
    blue: "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
    violet: "btp-customer-price-chip",
    amber: "btp-warning-readable-chip",
    emerald: "btp-success-readable-chip",
  };

  return (
    <div className="product-summary-card rounded-2xl p-4 transition">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
            {label}
          </p>
          <p className="number-display mt-2 truncate text-2xl font-black text-[rgb(var(--btp-text))]">
            {value}
          </p>
          <p className="mt-1 truncate text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
            {caption}
          </p>
        </div>

        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${toneClasses[tone]}`}
        >
          {icon}
        </div>
      </div>
    </div>
  );
}

function SmartSelect({
  value,
  options,
  placeholder,
  onChange,
  onAdd,
  addLabel,
  allowClear = false,
}: {
  value: string;
  options: SelectOption[];
  placeholder: string;
  onChange: (value: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  allowClear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, []);

  const selected = options.find((option) => option.value === value);

  return (
    <div ref={rootRef} className="product-smart-select relative">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className={`product-smart-select-trigger flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 text-left transition ${
            open
              ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] ring-4 ring-cyan-500/[0.06]"
              : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.62)]"
          }`}
        >
          <span
            className={`truncate text-sm font-semibold ${
              selected ? "text-[rgb(var(--btp-text))]" : "text-[rgb(var(--btp-text-soft))]"
            }`}
          >
            {selected?.label || placeholder}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[rgb(var(--btp-text-soft))] transition-transform duration-200 ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {onAdd && (
          <button
            type="button"
            title={addLabel}
            onClick={() => {
              setOpen(false);
              onAdd();
            }}
            className="flex h-10 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-primary-soft))]"
          >
            <Plus className="h-4 w-4" />
          </button>
        )}
      </div>

      <div
        className={`product-smart-select-menu absolute left-0 right-0 top-[calc(100%+8px)] z-[120] origin-top overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] product-soft-panel shadow-[0_18px_48px_rgb(24_31_42_/_0.10)] transition duration-200 ${
          open
            ? "visible translate-y-0 scale-100 opacity-100"
            : "invisible -translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        <div className="max-h-52 overflow-y-auto overscroll-contain p-1.5">
          {allowClear && (
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="product-smart-select-clear flex w-full cursor-pointer items-center rounded-xl px-3 py-2.5 text-left text-xs font-bold text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)] hover:text-[rgb(var(--btp-text-muted))]"
            >
              Tanpa klasifikasi
            </button>
          )}

          {options.length === 0 ? (
            <p className="px-3 py-5 text-center text-xs font-medium text-[rgb(var(--btp-text-soft))]">
              Belum ada pilihan.
            </p>
          ) : (
            options.map((option) => {
              const active = option.value === value;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`product-smart-select-option flex w-full cursor-pointer items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"
                      : "text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2)/0.62)]"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-black">
                      {option.label}
                    </span>
                    {option.description && (
                      <span className="mt-0.5 block text-[9px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                        {option.description}
                      </span>
                    )}
                  </span>

                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      active
                        ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                        : "border border-[rgb(var(--btp-border))] text-transparent"
                    }`}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                </button>
              );
            })
          )}
        </div>

        {onAdd && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onAdd();
            }}
            className="product-smart-select-add flex w-full cursor-pointer items-center gap-2 border-t border-[rgb(var(--btp-border))] px-4 py-3 text-xs font-black text-[rgb(var(--btp-primary))] transition hover:bg-[rgb(var(--btp-primary-soft))]"
          >
            <Plus className="h-3.5 w-3.5" />
            {addLabel || "Tambah pilihan"}
          </button>
        )}
      </div>
    </div>
  );
}

function FormSection({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-4 sm:p-4">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-soft))]">
          {icon}
        </div>
        <div>
          <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">{title}</h3>
          <p className="mt-0.5 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
            {description}
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
      {children}
    </label>
  );
}

function CurrencyInput({
  value,
  onChange,
  className,
  placeholder,
}: {
  value: number;
  onChange: (value: number) => void;
  className: string;
  placeholder: string;
}) {
  return (
    <input
      type="text"
      inputMode="numeric"
      value={formatNumberInput(value)}
      onChange={(event) => onChange(parseNumberInput(event.target.value))}
      placeholder={placeholder}
      className={className}
    />
  );
}

function PriceField({
  label,
  value,
  onChange,
  helper,
  inputClass,
  tone = "default",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  helper: string;
  inputClass: string;
  tone?: "default" | "cyan" | "violet";
}) {
  const helperClass =
    tone === "cyan"
      ? "text-[rgb(var(--btp-primary))]/70"
      : tone === "violet"
        ? "btp-customer-price-helper font-black"
        : "text-[rgb(var(--btp-text-soft))]";

  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <CurrencyInput
        value={value}
        onChange={onChange}
        placeholder="0"
        className={inputClass}
      />
      <p className={`mt-2 text-[10px] font-semibold leading-4 ${helperClass}`}>
        {helper}
      </p>
    </div>
  );
}

function RecommendationCard({
  label,
  value,
  tone,
  onApply,
}: {
  label: string;
  value: number;
  tone: "violet" | "emerald";
  onApply: () => void;
}) {
  const toneClasses =
    tone === "violet"
      ? "btp-customer-price-card"
      : "btp-success-readable-card";

  return (
    <div className={`rounded-xl border p-3.5 ${toneClasses}`}>
      <p className="text-[10px] font-bold uppercase tracking-wider opacity-60">
        {label}
      </p>
      <p className="number-display mt-1.5 text-lg font-black">
        {formatRupiah(value)}
      </p>
      <button
        type="button"
        onClick={onApply}
        className="mt-2.5 cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-2 text-[10px] font-black transition hover:bg-[rgb(var(--btp-surface-2)/0.76)]"
      >
        Gunakan Harga
      </button>
    </div>
  );
}

function SettingChoice({
  label,
  description,
  active,
  activeText,
  inactiveText,
  onToggle,
}: {
  label: string;
  description: string;
  active: boolean;
  activeText: string;
  inactiveText: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`cursor-pointer rounded-xl border p-3 text-left transition ${
        active
          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
            {label}
          </p>
          <p className="mt-1 text-[9px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
            {description}
          </p>
        </div>
        <span
          className={`mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ${
            active ? "bg-[rgb(var(--btp-primary))]" : "bg-[rgb(var(--btp-surface-2))]"
          }`}
        />
      </div>
      <p
        className={`mt-2 text-[11px] font-black ${
          active ? "text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-soft))]"
        }`}
      >
        {active ? activeText : inactiveText}
      </p>
    </button>
  );
}

function PreviewRow({
  label,
  value,
  number = false,
  highlight,
}: {
  label: string;
  value: string;
  number?: boolean;
  highlight?: "cyan" | "violet" | "amber";
}) {
  const highlightClass =
    highlight === "cyan"
      ? "text-[rgb(var(--btp-primary))]"
      : highlight === "violet"
        ? "btp-customer-price-text"
        : highlight === "amber"
          ? "btp-warning-readable-text"
          : "text-[rgb(var(--btp-text-muted))]";

  return (
    <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-start gap-3">
      <span className="min-w-0 text-[11px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
        {label}
      </span>
      <span
        className={`min-w-0 break-words text-right text-[11px] font-black leading-4 ${
          number ? "number-display" : ""
        } ${highlightClass}`}
      >
        {value}
      </span>
    </div>
  );
}

function QuickCreateDialog({
  type,
  editingClassification,
  value,
  loading,
  error,
  categoryName,
  rewardEnabled,
  rewardAmount,
  onChange,
  onRewardEnabledChange,
  onRewardAmountChange,
  onClose,
  onSubmit,
}: {
  type: "CATEGORY" | "CLASSIFICATION";
  editingClassification: boolean;
  value: string;
  loading: boolean;
  error: string;
  categoryName: string;
  rewardEnabled: boolean;
  rewardAmount: number;
  onChange: (value: string) => void;
  onRewardEnabledChange: (value: boolean) => void;
  onRewardAmountChange: (value: number) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const isCategory = type === "CATEGORY";

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="studio-inventory-portal forma-dialog-backdrop fixed inset-0 z-[2147483600] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="product-modal-shell w-full max-w-md overflow-hidden rounded-2xl border">
        <div className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]/70">
              Quick Create
            </p>
            <h3 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">
              {isCategory
                ? "Tambah Kategori"
                : editingClassification
                  ? "Edit Klasifikasi"
                  : "Tambah Klasifikasi"}
            </h3>
            <p className="mt-1 text-[11px] font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
              {isCategory
                ? "Kategori disimpan ke master kategori dan langsung dipilih."
                : `${editingClassification ? "Perubahan klasifikasi" : "Klasifikasi"} disimpan ke database${categoryName ? ` untuk kategori ${categoryName}` : ""}. Atur reward default yang akan diwarisi produk.`}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.76)] hover:text-[rgb(var(--btp-primary))]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-400/20 bg-rose-500/[0.07] px-3.5 py-3 text-xs font-bold text-rose-200">
              {error}
            </div>
          )}

          <FieldLabel>
            {isCategory ? "Nama Kategori" : "Nama Klasifikasi"}
          </FieldLabel>
          <input
            autoFocus
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && isCategory) onSubmit();
            }}
            placeholder={
              isCategory ? "Contoh: Motor Listrik" : "Contoh: Dinamo Pompa"
            }
            className="w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] px-4 py-3 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))] focus:ring-4 focus:ring-[rgb(var(--btp-primary-soft))]"
          />

          {!isCategory && (
            <div className="mt-4 space-y-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3.5">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                    THR / Reward Default
                  </p>
                  <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                    Semua produk yang mengikuti klasifikasi ini akan mewarisi reward.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={rewardEnabled}
                  onChange={(event) =>
                    onRewardEnabledChange(event.target.checked)
                  }
                  className="h-4 w-4 cursor-pointer accent-[rgb(var(--btp-primary))]"
                />
              </label>

              {rewardEnabled && (
                <div>
                  <FieldLabel>Nominal per Item</FieldLabel>
                  <CurrencyInput
                    value={rewardAmount}
                    onChange={onRewardAmountChange}
                    placeholder="Contoh: 10000"
                    className="w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] px-4 py-3 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))] focus:ring-4 focus:ring-[rgb(var(--btp-primary-soft))]"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[rgb(var(--btp-border))] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.50)] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={loading}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {loading
              ? "Menyimpan..."
              : editingClassification
                ? "Simpan Perubahan"
                : "Tambahkan"}
          </button>
        </div>
      </div>
    </div>, 
    document.body,
  );
}