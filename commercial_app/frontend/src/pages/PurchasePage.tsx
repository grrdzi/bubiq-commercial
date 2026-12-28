import "./studio-procurement.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import axios from "axios";
import {
  Box,
  CalendarDays,
  CircleDollarSign,
  CreditCard,
  FileText,
  Gift,
  PackagePlus,
  Plus,
  ReceiptText,
  Save,
  Trash2,
  Truck,
  WalletCards,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";

import api from "../api/api";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./procurement-operations-focus.css";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";

type Supplier = {
  id: number;
  supplier_name: string;
};

type ProductUnit = {
  id: number;
  unit_name: string;
  conversion_qty: number | string;
  selling_price?: number | string | null;
  customer_price?: number | string | null;
  is_sellable?: boolean;
};

type ProductComponentRelation = {
  id: number;
  component_product_id: number;
  quantity: number | string;
  included_on_purchase: boolean;
  default_on_sale: boolean;
  optional_on_sale: boolean;
  default_cost_amount?: number | string | null;
  is_active: boolean;
  component_product?: {
    id: number;
    sku?: string | null;
    name: string;
    stock?: number | string | null;
    is_active?: boolean | null;
  } | null;
};

type Product = {
  id: number;
  name: string;
  product_name?: string;
  sku?: string | null;
  stock: number;
  cost_price: number;
  selling_price: number;
  retail_price?: number | string | null;
  customer_price?: number | string | null;
  base_unit?: string | null;
  stock_display_unit?: string | null;
  display_cost_price?: number | string | null;
  pump_type?: string | null;
  is_active?: boolean | null;
  categories?: {
    name?: string | null;
  } | null;
  product_units: ProductUnit[];
  parent_components: ProductComponentRelation[];
};

type FinanceAccount = {
  id: number;
  code: string;
  name?: string | null;
  account_type?: string | null;
  balance?: number | string | null;
  is_active?: boolean | null;
};

type FinanceOverview = {
  is_initialized?: boolean;
  missing_accounts?: string[];
  summary?: {
    cash_storage_balance?: number | string | null;
    business_bank_balance?: number | string | null;
    total_business_fund?: number | string | null;
  };
  accounts?: FinanceAccount[];
};

type CashSessionStatus = {
  id?: number;
  status?: string | null;
  opening_cash?: number | string | null;
  cash_balance?: number | string | null;
  expected_cash?: number | string | null;
};

type PurchasePaymentMethod = "" | "CASH" | "TRANSFER";
type PurchaseCashSource = "CASH_STORAGE" | "CASH_DRAWER";
type PurchaseTaxMode = "NONE" | "EXCLUSIVE" | "INCLUSIVE" | "MANUAL";
type PurchaseTaxCostMode = "EXCLUDE_FROM_HPP" | "CAPITALIZE_TO_HPP";

type PurchaseTaxSummary = {
  taxBaseAmount: number;
  taxAmount: number;
  grandTotal: number;
  inventoryCostTotal: number;
};

type PurchaseUnitPriceInput = {
  product_unit_id: number;
  unit_name: string;
  conversion_qty: number;
  selling_price: number;
  customer_price: number;
  is_sellable: boolean;
};

type RawProduct = Omit<
  Product,
  | "name"
  | "stock"
  | "cost_price"
  | "selling_price"
  | "product_units"
  | "parent_components"
> & {
  name?: string | null;
  product_name?: string | null;
  stock?: number | string | null;
  cost_price?: number | string | null;
  selling_price?: number | string | null;
  retail_price?: number | string | null;
  customer_price?: number | string | null;
  product_units?: ProductUnit[] | null;
  parent_components?: ProductComponentRelation[] | null;
};

type PurchaseItem = {
  row_id: string;
  product_id: number | "";
  product_name: string;
  qty: number;
  purchase_unit_name: string;
  purchase_conversion_qty: number;

  // Modal sesuai satuan pembelian. Contoh: Rp14.500 / BTG.
  // Batch stok tetap disimpan dalam satuan dasar, misalnya METER.
  cost_price: number;

  // Harga awal supplier sebelum diskon bertingkat.
  gross_cost_price: number;
  discount_steps: string[];

  // Harga baru hanya diterapkan jika toggle ini aktif.
  update_selling_prices: boolean;
  unit_prices: PurchaseUnitPriceInput[];

  include_component: boolean;
  product_component_id: number | null;
  component_received_qty: number;
  component_cost_amount: number;
  component_qty_manual: boolean;

  bonus_mode: "NONE" | "SAME" | "DIFFERENT";
  bonus_qty: number;
  bonus_product_id: number | "";
  bonus_unit_cost: number;
  bonus_include_component: boolean;
  bonus_product_component_id: number | null;
  bonus_component_received_qty: number;
  bonus_component_cost_amount: number;
  bonus_component_qty_manual: boolean;
};

type PurchaseEditItem = {
  id: number;
  product_id: number;
  qty: number | string;
  cost_price: number | string;
  total_price: number | string;
  invoice_unit_cost?: number | string | null;
  invoice_total?: number | string | null;
  item_role?: string | null;
  parent_purchase_item_id?: number | null;
  product_component_id?: number | null;
  products?: {
    name?: string | null;
    product_name?: string | null;
    selling_price?: number | string | null;
    retail_price?: number | string | null;
    customer_price?: number | string | null;
    product_units?: ProductUnit[] | null;
  } | null;
  component_purchase_items?: PurchaseEditItem[];
};

function createRowId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyItem(): PurchaseItem {
  return {
    row_id: createRowId(),
    product_id: "",
    product_name: "",
    qty: 1,
    purchase_unit_name: "",
    purchase_conversion_qty: 1,
    cost_price: 0,
    gross_cost_price: 0,
    discount_steps: [],
    update_selling_prices: false,
    unit_prices: [],
    include_component: false,
    product_component_id: null,
    component_received_qty: 0,
    component_cost_amount: 0,
    component_qty_manual: false,
    bonus_mode: "NONE",
    bonus_qty: 0,
    bonus_product_id: "",
    bonus_unit_cost: 0,
    bonus_include_component: false,
    bonus_product_component_id: null,
    bonus_component_received_qty: 0,
    bonus_component_cost_amount: 0,
    bonus_component_qty_manual: false,
  };
}

function roundPurchaseMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function roundPurchaseQty(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function formatRupiah(value: number | string | null | undefined) {
  const amount = Number(value || 0);
  const hasDecimals = Math.abs(amount - Math.round(amount)) > 0.0001;

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatNumber(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatNumberInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits:
      Math.abs(value - Math.round(value)) > 0.0001 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function parseNumberInput(value: string) {
  const cleaned = String(value || "")
    .replace(/[^\d,.-]/g, "")
    .trim();

  if (!cleaned) return 0;

  const negative = cleaned.startsWith("-");
  const unsigned = cleaned.replace(/-/g, "");
  let normalized: string;

  if (unsigned.includes(",")) {
    normalized = unsigned.replace(/\./g, "").replace(/,/g, ".");
  } else {
    const dots = unsigned.match(/\./g)?.length || 0;
    const decimalPart = unsigned.split(".").at(-1) || "";

    normalized = dots === 1 && decimalPart.length <= 2
      ? unsigned
      : unsigned.replace(/\./g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;

  return roundPurchaseMoney(negative ? -parsed : parsed);
}

function calculatePurchaseTaxSummary(args: {
  subtotal: number;
  mode: PurchaseTaxMode;
  rate: number;
  manualBaseAmount: number;
  manualTaxAmount: number;
  roundingAdjustment: number;
  costMode: PurchaseTaxCostMode;
}): PurchaseTaxSummary {
  const subtotal = roundPurchaseMoney(args.subtotal);
  const rate = Math.max(Number(args.rate || 0), 0);
  const roundingAdjustment = roundPurchaseMoney(args.roundingAdjustment);

  let taxBaseAmount = subtotal;
  let taxAmount = 0;
  let grandTotal = subtotal + roundingAdjustment;

  if (args.mode === "EXCLUSIVE") {
    taxBaseAmount = subtotal;
    taxAmount = roundPurchaseMoney((taxBaseAmount * rate) / 100);
    grandTotal = subtotal + taxAmount + roundingAdjustment;
  }

  if (args.mode === "INCLUSIVE") {
    taxBaseAmount = rate > 0
      ? roundPurchaseMoney(subtotal / (1 + rate / 100))
      : subtotal;
    taxAmount = roundPurchaseMoney(subtotal - taxBaseAmount);
    grandTotal = subtotal + roundingAdjustment;
  }

  if (args.mode === "MANUAL") {
    taxBaseAmount = roundPurchaseMoney(
      args.manualBaseAmount > 0 ? args.manualBaseAmount : subtotal,
    );
    taxAmount = roundPurchaseMoney(Math.max(args.manualTaxAmount, 0));
    grandTotal = subtotal + taxAmount + roundingAdjustment;
  }

  grandTotal = roundPurchaseMoney(grandTotal);

  let inventoryCostTotal = subtotal;

  if (args.costMode === "CAPITALIZE_TO_HPP") {
    inventoryCostTotal = args.mode === "INCLUSIVE"
      ? subtotal + roundingAdjustment
      : subtotal + taxAmount + roundingAdjustment;
  } else if (args.mode === "INCLUSIVE") {
    inventoryCostTotal = subtotal - taxAmount;
  }

  return {
    taxBaseAmount: roundPurchaseMoney(taxBaseAmount),
    taxAmount: roundPurchaseMoney(taxAmount),
    grandTotal,
    inventoryCostTotal: roundPurchaseMoney(inventoryCostTotal),
  };
}

function normalizePercentInput(value: unknown) {
  const rawValue = String(value ?? "")
    .replace(/\./g, ",")
    .replace(/[^0-9,]/g, "");

  if (!rawValue) return "";

  const commaIndex = rawValue.indexOf(",");
  const integerSource = commaIndex >= 0 ? rawValue.slice(0, commaIndex) : rawValue;
  const decimalSource =
    commaIndex >= 0
      ? rawValue.slice(commaIndex + 1).replace(/,/g, "").slice(0, 2)
      : "";

  const cleanInteger = integerSource.replace(/^0+(?=\d)/, "") || "0";
  const normalized = commaIndex >= 0 ? `${cleanInteger},${decimalSource}` : cleanInteger;
  const parsed = Number(normalized.replace(",", "."));

  if (!Number.isFinite(parsed)) return "";
  if (parsed > 100) return "100";

  return normalized;
}

function parseDiscountPercent(value: unknown) {
  const normalized = String(value ?? "")
    .replace(",", ".")
    .replace(/[^0-9.]/g, "");
  const parsed = Number(normalized);

  if (!Number.isFinite(parsed)) return 0;
  return Math.min(Math.max(parsed, 0), 100);
}

function normalizeDiscountSteps(steps: (string | number)[] | undefined) {
  return (Array.isArray(steps) ? steps : [])
    .slice(0, 4)
    .map((step) => normalizePercentInput(step));
}

function calculateDiscountedCost(
  grossCost: number,
  discountSteps: (string | number)[] | undefined,
) {
  let current = Math.max(Number(grossCost || 0), 0);
  const breakdown: { index: number; percent: number; before: number; after: number }[] = [];

  normalizeDiscountSteps(discountSteps).forEach((step, index) => {
    const percent = parseDiscountPercent(step);

    if (percent <= 0) {
      breakdown.push({ index, percent, before: current, after: current });
      return;
    }

    const before = current;
    const after = roundPurchaseMoney(before - (before * percent) / 100);

    breakdown.push({ index, percent, before, after });
    current = Math.max(after, 0);
  });

  return {
    finalCost: Math.max(roundPurchaseMoney(current), 0),
    breakdown,
  };
}

function normalizeProduct(raw: RawProduct): Product {
  return {
    ...raw,
    id: raw.id,
    name: raw.name || raw.product_name || "-",
    product_name: raw.product_name || raw.name || "-",
    stock: Number(raw.stock || 0),
    cost_price: Number(raw.cost_price || 0),
    selling_price: Number(raw.selling_price || 0),
    retail_price: Number(raw.retail_price || raw.selling_price || 0),
    customer_price: Number(raw.customer_price || 0),
    product_units: Array.isArray(raw.product_units) ? raw.product_units : [],
    parent_components: Array.isArray(raw.parent_components)
      ? raw.parent_components.filter((relation) => relation.is_active !== false)
      : [],
  };
}

function normalizeUnitName(value: string | null | undefined) {
  return String(value || "").trim().toUpperCase();
}

function getPurchaseUnit(product?: Product | null) {
  if (!product) return null;

  const preferredUnitName = normalizeUnitName(
    product.stock_display_unit || product.base_unit,
  );

  return (
    product.product_units.find(
      (unit) => normalizeUnitName(unit.unit_name) === preferredUnitName,
    ) ||
    product.product_units.find(
      (unit) =>
        normalizeUnitName(unit.unit_name) ===
        normalizeUnitName(product.base_unit),
    ) ||
    product.product_units[0] ||
    null
  );
}

function getPurchaseUnitName(product?: Product | null) {
  return (
    normalizeUnitName(getPurchaseUnit(product)?.unit_name) ||
    normalizeUnitName(product?.stock_display_unit) ||
    normalizeUnitName(product?.base_unit) ||
    "UNIT"
  );
}

function getPurchaseConversion(product?: Product | null) {
  const conversion = Number(getPurchaseUnit(product)?.conversion_qty || 1);
  return conversion > 0 ? conversion : 1;
}

function getProductCostPerPurchaseUnit(product?: Product | null) {
  if (!product) return 0;

  const baseCost = Number(product.cost_price || 0);
  return baseCost * getPurchaseConversion(product);
}

function getProductStockDisplay(product?: Product | null) {
  if (!product) return "-";

  const baseStock = Number(product.stock || 0);
  const conversion = getPurchaseConversion(product);
  const unitName = getPurchaseUnitName(product);
  const baseUnit = normalizeUnitName(product.base_unit) || unitName;

  if (conversion <= 1 || unitName === baseUnit) {
    return `${formatNumber(baseStock)} ${baseUnit}`;
  }

  return `${formatNumber(baseStock / conversion)} ${unitName} / ${formatNumber(
    baseStock,
  )} ${baseUnit}`;
}

function getPrimaryComponent(product?: Product | null) {
  if (!product) return null;

  return (
    product.parent_components.find(
      (relation) =>
        relation.is_active !== false && relation.included_on_purchase,
    ) ||
    product.parent_components.find(
      (relation) => relation.is_active !== false,
    ) ||
    null
  );
}

function getSelectedComponent(
  product?: Product | null,
  relationId?: number | null,
) {
  if (!product) return null;

  const activeRelations = (product.parent_components || []).filter(
    (relation) => relation.is_active !== false,
  );

  return (
    activeRelations.find((relation) => relation.id === Number(relationId || 0)) ||
    getPrimaryComponent(product)
  );
}

function getInitialUnitPrices(
  product?: Product | null,
): PurchaseUnitPriceInput[] {
  if (!product) return [];

  const fallbackSellingPrice = Number(
    product.retail_price || product.selling_price || 0,
  );
  const fallbackCustomerPrice = Number(product.customer_price || 0);

  return product.product_units
    .filter((unit) => unit.is_sellable !== false)
    .map((unit) => ({
      product_unit_id: unit.id,
      unit_name: normalizeUnitName(unit.unit_name),
      conversion_qty: Number(unit.conversion_qty || 1),
      selling_price: Number(unit.selling_price || fallbackSellingPrice || 0),
      customer_price: Number(
        unit.customer_price || fallbackCustomerPrice || 0,
      ),
      is_sellable: unit.is_sellable !== false,
    }))
    .sort((a, b) => {
      const displayUnit = normalizeUnitName(
        product.stock_display_unit || product.base_unit,
      );

      if (a.unit_name === displayUnit) return -1;
      if (b.unit_name === displayUnit) return 1;
      return a.unit_name.localeCompare(b.unit_name);
    });
}

function getComponentTotal(item: PurchaseItem) {
  if (!item.include_component) return 0;

  return (
    Number(item.component_received_qty || 0) *
    Number(item.component_cost_amount || 0)
  );
}

function getInvoiceLineTotal(item: PurchaseItem) {
  return Number(item.qty || 0) * Number(item.cost_price || 0);
}

function getSameBonusQty(item: PurchaseItem) {
  return item.bonus_mode === "SAME" ? Number(item.bonus_qty || 0) : 0;
}

function getMainReceivedQty(item: PurchaseItem) {
  return Number(item.qty || 0) + getSameBonusQty(item);
}

function getDifferentBonusReceivedQty(item: PurchaseItem) {
  return item.bonus_mode === "DIFFERENT" ? Number(item.bonus_qty || 0) : 0;
}

function getDifferentBonusSplitQty(item: PurchaseItem) {
  return Number(item.qty || 0) + getDifferentBonusReceivedQty(item);
}

function getBonusComponentTotal(item: PurchaseItem) {
  if (item.bonus_mode !== "DIFFERENT" || !item.bonus_include_component) {
    return 0;
  }

  return (
    Number(item.bonus_component_received_qty || 0) *
    Number(item.bonus_component_cost_amount || 0)
  );
}

function getDifferentBonusDistributableProductTotal(item: PurchaseItem) {
  if (item.bonus_mode !== "DIFFERENT") return 0;

  return (
    getInvoiceLineTotal(item) -
    getComponentTotal(item) -
    getBonusComponentTotal(item)
  );
}

function getDifferentBonusAutoUnitCost(item: PurchaseItem) {
  if (item.bonus_mode !== "DIFFERENT") return 0;

  const splitQty = getDifferentBonusSplitQty(item);
  if (splitQty <= 0) return 0;

  return Math.max(
    Math.round(getDifferentBonusDistributableProductTotal(item) / splitQty),
    0,
  );
}

function getDifferentBonusProductTotal(item: PurchaseItem) {
  if (item.bonus_mode !== "DIFFERENT") return 0;

  return getDifferentBonusAutoUnitCost(item) * Number(item.bonus_qty || 0);
}

function getDifferentBonusTotal(item: PurchaseItem) {
  return getDifferentBonusProductTotal(item) + getBonusComponentTotal(item);
}

function getMainProductTotal(item: PurchaseItem) {
  if (item.bonus_mode === "DIFFERENT") {
    return getDifferentBonusAutoUnitCost(item) * Number(item.qty || 0);
  }

  return getInvoiceLineTotal(item) - getComponentTotal(item);
}

function getMainUnitCost(item: PurchaseItem) {
  if (item.bonus_mode === "DIFFERENT") {
    return getDifferentBonusAutoUnitCost(item);
  }

  const qty = getMainReceivedQty(item);
  if (qty <= 0) return 0;
  return Math.max(Math.round(getMainProductTotal(item) / qty), 0);
}

function getMainBaseUnitCost(item: PurchaseItem) {
  const conversion = Number(item.purchase_conversion_qty || 1);
  if (conversion <= 0) return getMainUnitCost(item);
  return Math.max(Math.round(getMainUnitCost(item) / conversion), 0);
}

function getPricingHppForUnit(
  item: PurchaseItem,
  unitConversionQty: number,
) {
  const receivedMainQty = getMainReceivedQty(item);
  const receivedBaseQty =
    receivedMainQty * Number(item.purchase_conversion_qty || 1);

  if (receivedBaseQty <= 0) return 0;

  // HPP set produk utama = modal body produk utama + component utamanya.
  // Bonus produk berbeda tidak lagi dipotong manual, tetapi dibagi otomatis
  // seperti bonus produk sama: nilai invoice dibagi total unit diterima.
  const mainSetInventoryValue = getMainProductTotal(item) + getComponentTotal(item);
  const hppPerBaseUnit = mainSetInventoryValue / receivedBaseQty;

  return Math.max(
    Math.round(hppPerBaseUnit * Number(unitConversionQty || 1)),
    0,
  );
}

function getBonusDescription(item: PurchaseItem, products: Product[]) {
  if (item.bonus_mode === "SAME") {
    return `${formatNumber(item.bonus_qty)} unit produk yang sama`;
  }

  if (item.bonus_mode === "DIFFERENT") {
    const product = products.find(
      (candidate) => candidate.id === Number(item.bonus_product_id),
    );
    const componentText = item.bonus_include_component
      ? ` + ${formatNumber(item.bonus_component_received_qty)} component`
      : "";

    return `${formatNumber(item.bonus_qty)} unit ${product?.name || "produk lain"}${componentText}`;
  }

  return "Tanpa bonus";
}

function financeAccountIsReady(
  overview: FinanceOverview | null,
  accountCode: "CASH_STORAGE" | "BUSINESS_BANK",
) {
  if (!overview || overview.is_initialized === false) return false;

  const missingAccounts = overview.missing_accounts || [];
  if (missingAccounts.includes(accountCode)) return false;

  return (overview.accounts || []).some(
    (account) =>
      account.code === accountCode && account.is_active !== false,
  );
}

function cashSessionIsOpen(session: CashSessionStatus | null) {
  return String(session?.status || "").toUpperCase() === "OPEN";
}

function getPurchasePaymentSourceLabel(
  paymentMethod: PurchasePaymentMethod,
  cashSource: PurchaseCashSource,
) {
  if (paymentMethod === "TRANSFER") return "Rekening Usaha";
  if (paymentMethod === "CASH" && cashSource === "CASH_DRAWER") {
    return "Kas Laci / Kas Harian";
  }
  if (paymentMethod === "CASH") return "Kas Simpanan";

  return "Belum dipilih";
}

function getPurchasePaymentAccountCode(
  paymentMethod: PurchasePaymentMethod,
  cashSource: PurchaseCashSource,
) {
  if (paymentMethod === "TRANSFER") return "BUSINESS_BANK";
  if (paymentMethod === "CASH") return cashSource;

  return null;
}

/*
 * PurchasePage manual theme cleanup v1:
 * - Purchase module surfaces, forms, tables, status badges, dropdowns, and modals use theme-aware classes.
 * - Supplier purchase/payment states stay readable in light mode.
 * - Page dropdowns stay below MainLayout dropdowns; modals use global modal layer.
 */

export default function PurchasePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();
  const { id } = useParams();
  const isEditMode = Boolean(id);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [items, setItems] = useState<PurchaseItem[]>([createEmptyItem()]);
  const [activeItemRowId, setActiveItemRowId] = useState<string | null>(null);
  const [purchaseType, setPurchaseType] = useState<"CREDIT" | "CASH">("CREDIT");
  const [purchasePaymentMethod, setPurchasePaymentMethod] =
    useState<PurchasePaymentMethod>("");
  const [cashSource, setCashSource] =
    useState<PurchaseCashSource>("CASH_STORAGE");
  const [, setFinanceOverview] =
    useState<FinanceOverview | null>(null);
  const [, setCashSession] =
    useState<CashSessionStatus | null>(null);
  const [paidAmount, setPaidAmount] = useState(0);
  const [taxMode, setTaxMode] = useState<PurchaseTaxMode>("NONE");
  const [taxRate, setTaxRate] = useState(11);
  const [manualTaxBaseAmount, setManualTaxBaseAmount] = useState(0);
  const [manualTaxAmount, setManualTaxAmount] = useState(0);
  const [roundingAdjustment, setRoundingAdjustment] = useState(0);
  const [taxCostMode, setTaxCostMode] =
    useState<PurchaseTaxCostMode>("EXCLUDE_FROM_HPP");
  const [supplierId, setSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceMode, setInvoiceMode] = useState<"MANUAL" | "AUTO">("MANUAL");
  const [invoicePreviewResponse, setInvoicePreviewResponse] = useState<{
    key: string;
    data: { code: string; preview: string } | null;
  } | null>(null);

  const [invoiceDuplicateResponse, setInvoiceDuplicateResponse] = useState<{
    key: string;
    data: {
      supplierId: string;
      invoice: string;
      purchaseId: number;
    } | null;
  } | null>(null);
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Preview tidak mengunci nomor. Nomor sebenarnya baru dialokasikan di transaksi server.
  
  // Hasil API hanya berlaku untuk supplier, tanggal,
  // dan nomor nota yang sedang dipilih.
  const invoicePreviewKey = JSON.stringify([
    supplierId,
    purchaseDate,
  ]);

  const invoicePreview =
    !isEditMode &&
    invoiceMode === "AUTO" &&
    supplierId &&
    invoicePreviewResponse?.key === invoicePreviewKey
      ? invoicePreviewResponse.data
      : null;

  const invoiceDuplicateKey = JSON.stringify([
    supplierId,
    invoiceNumber.trim().toLowerCase(),
    isEditMode ? id : null,
  ]);

  const invoiceDuplicate =
    invoiceMode === "MANUAL" &&
    supplierId &&
    invoiceNumber.trim() &&
    invoiceDuplicateResponse?.key === invoiceDuplicateKey
      ? invoiceDuplicateResponse.data
      : null;

  // Preview nomor otomatis.
  // Nomor final tetap dibuat oleh backend saat pembelian disimpan.
  useEffect(() => {
    if (isEditMode || invoiceMode !== "AUTO" || !supplierId) {
      return;
    }

    let alive = true;

    const requestKey = JSON.stringify([
      supplierId,
      purchaseDate,
    ]);

    api
      .get("/purchases/invoice-preview", {
        params: {
          supplier_id: supplierId,
          purchase_date: purchaseDate,
        },
      })
      .then(({ data }) => {
        if (alive) {
          setInvoicePreviewResponse({
            key: requestKey,
            data,
          });
        }
      })
      .catch(() => {
        if (alive) {
          setInvoicePreviewResponse({
            key: requestKey,
            data: null,
          });
        }
      });

    return () => {
      alive = false;
    };
  }, [isEditMode, invoiceMode, supplierId, purchaseDate]);

  // Pemeriksaan duplikasi nomor manual.
  useEffect(() => {
    if (
      invoiceMode !== "MANUAL" ||
      !supplierId ||
      !invoiceNumber.trim()
    ) {
      return;
    }

    let alive = true;

    const requestKey = JSON.stringify([
      supplierId,
      invoiceNumber.trim().toLowerCase(),
      isEditMode ? id : null,
    ]);

    const timer = setTimeout(() => {
      api
        .get("/purchases/invoice-check", {
          params: {
            supplier_id: supplierId,
            supplier_invoice: invoiceNumber.trim(),
            ...(isEditMode
              ? { exclude_purchase_id: id }
              : {}),
          },
        })
        .then(({ data }) => {
          if (!alive) return;

          const duplicate =
            data?.exists && data?.existing_purchase?.id
              ? {
                  supplierId,
                  invoice: invoiceNumber.trim(),
                  purchaseId: Number(
                    data.existing_purchase.id
                  ),
                }
              : null;

          setInvoiceDuplicateResponse({
            key: requestKey,
            data: duplicate,
          });
        })
        .catch(() => {
          if (alive) {
            setInvoiceDuplicateResponse({
              key: requestKey,
              data: null,
            });
          }
        });
    }, 400);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [
    invoiceMode,
    supplierId,
    invoiceNumber,
    isEditMode,
    id,
  ]);

  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.is_active !== false),
    [products],
  );

  const supplierOptions = useMemo<SearchableSelectOption[]>(
    () =>
      suppliers.map((supplier) => ({
        value: supplier.id,
        label: supplier.supplier_name,
        searchText: supplier.supplier_name,
      })),
    [suppliers],
  );

  const productOptions = useMemo<SearchableSelectOption[]>(
    () =>
      activeProducts.map((product) => ({
        value: product.id,
        label: `${
          product.pump_type === "CONTROL_BOX" ? "[BOX] " : ""
        }${product.sku || "-"} - ${product.name}`,
        description: `Stok ${getProductStockDisplay(product)}${
          product.categories?.name
            ? ` · ${product.categories.name}`
            : ""
        }`,
        searchText: `${product.sku || ""} ${product.name} ${
          product.categories?.name || ""
        }`,
      })),
    [activeProducts],
  );

  const fetchSuppliers = async () => {
    const response = await api.get("/suppliers");
    const data = Array.isArray(response.data) ? response.data : [];
    const activeSuppliers = data.filter(
      (supplier: Supplier & { is_active?: boolean }) =>
        supplier.is_active !== false,
    );

    setSuppliers(activeSuppliers);
    return activeSuppliers;
  };

  const fetchProducts = async () => {
    const response = await api.get("/products");
    const rawData = Array.isArray(response.data)
      ? response.data
      : response.data.products || response.data.data || [];
    const normalized = (rawData as RawProduct[]).map(normalizeProduct);

    setProducts(normalized);
    return normalized;
  };

  const fetchPaymentReadiness = useCallback(async () => {
    let nextFinanceOverview: FinanceOverview | null = null;
    let nextCashSession: CashSessionStatus | null = null;

    const [financeResult, cashResult] = await Promise.allSettled([
      api.get("/finance/overview"),
      api.get("/cash/today"),
    ]);

    if (financeResult.status === "fulfilled") {
      nextFinanceOverview = financeResult.value.data || null;
      setFinanceOverview(nextFinanceOverview);
    } else {
      setFinanceOverview(null);
    }

    if (cashResult.status === "fulfilled") {
      nextCashSession = cashResult.value.data || null;
      setCashSession(nextCashSession);
    } else {
      setCashSession(null);
    }

    return {
      financeOverview: nextFinanceOverview,
      cashSession: nextCashSession,
    };
  }, []);

  const fetchPurchaseForEdit = useCallback(
    async (loadedProducts: Product[]) => {
      if (!id) return;

      const response = await api.get(`/purchases/${id}`);
      const purchase = response.data;
      const loadedProductMap = new Map(
        loadedProducts.map((product) => [product.id, product]),
      );

      setSupplierId(String(purchase.supplier_id || ""));
      setInvoiceNumber(purchase.supplier_invoice || "");
      setInvoiceMode(purchase.invoice_origin === "AUTO" ? "AUTO" : "MANUAL");
      setPurchaseDate(
        purchase.created_at
          ? new Date(purchase.created_at).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10),
      );
      setDueDate(
        purchase.due_date
          ? new Date(purchase.due_date).toISOString().slice(0, 10)
          : "",
      );
      setNote(purchase.notes || "");
      setPaidAmount(Number(purchase.paid_amount || 0));
      setTaxMode(
        ["EXCLUSIVE", "INCLUSIVE", "MANUAL"].includes(
          String(purchase.tax_mode || "").toUpperCase(),
        )
          ? String(purchase.tax_mode).toUpperCase() as PurchaseTaxMode
          : "NONE",
      );
      setTaxRate(Number(purchase.tax_rate || 0));
      setManualTaxBaseAmount(Number(purchase.tax_base_amount || 0));
      setManualTaxAmount(Number(purchase.tax_amount || 0));
      setRoundingAdjustment(Number(purchase.rounding_adjustment || 0));
      setTaxCostMode(
        String(purchase.tax_cost_mode || "").toUpperCase() ===
          "CAPITALIZE_TO_HPP"
          ? "CAPITALIZE_TO_HPP"
          : "EXCLUDE_FROM_HPP",
      );
      setPurchaseType(
        Number(purchase.remaining_amount || 0) <= 0 ? "CASH" : "CREDIT",
      );

      const allPurchaseItems = Array.isArray(purchase.purchase_items)
        ? (purchase.purchase_items as PurchaseEditItem[])
        : [];
      const mainItems = allPurchaseItems.filter(
        (item) =>
          String(item.item_role || "MAIN").toUpperCase() !== "COMPONENT" &&
          !item.parent_purchase_item_id,
      );

      const mappedItems = mainItems.map((item) => {
        const children = Array.isArray(item.component_purchase_items)
          ? item.component_purchase_items
          : allPurchaseItems.filter(
              (candidate) => candidate.parent_purchase_item_id === item.id,
            );
        const componentItem = children.find(
          (child) =>
            String(child.item_role || "").toUpperCase() === "COMPONENT",
        );
        const bonusItem = children.find(
          (child) => String(child.item_role || "").toUpperCase() === "BONUS",
        );
        const bonusComponentItem = bonusItem
          ? allPurchaseItems.find(
              (child) =>
                child.parent_purchase_item_id === bonusItem.id &&
                String(child.item_role || "").toUpperCase() === "COMPONENT",
            ) || null
          : null;
        const qty = Number(item.qty || 0);
        const mainTotal = Number(item.total_price || 0);
        const componentTotal = Number(componentItem?.total_price || 0);
        const bonusTotal = Number(bonusItem?.total_price || 0);
        const bonusComponentTotal = Number(
          bonusComponentItem?.total_price || 0,
        );
        const reconstructedInventoryUnitCost =
          qty > 0
            ? (mainTotal + componentTotal + bonusTotal + bonusComponentTotal) /
              qty
            : 0;
        const invoiceUnitCost = Number(
          item.invoice_unit_cost ?? reconstructedInventoryUnitCost,
        );
        const product =
          loadedProductMap.get(item.product_id) ||
          normalizeProduct({
            id: item.product_id,
            name: item.products?.name || item.products?.product_name || "-",
            product_name:
              item.products?.product_name || item.products?.name || "-",
            stock: 0,
            cost_price: item.cost_price,
            selling_price: item.products?.selling_price || 0,
            product_units: item.products?.product_units || [],
            parent_components: [],
          });

        return {
          row_id: createRowId(),
          product_id: item.product_id,
          product_name: product.name,
          qty,
          purchase_unit_name: getPurchaseUnitName(product),
          purchase_conversion_qty: getPurchaseConversion(product),
          cost_price: invoiceUnitCost,
          gross_cost_price: invoiceUnitCost,
          discount_steps: [],
          update_selling_prices: false,
          unit_prices: getInitialUnitPrices(product),
          include_component: Boolean(componentItem),
          product_component_id: componentItem?.product_component_id || null,
          component_received_qty: Number(componentItem?.qty || 0),
          component_cost_amount: Number(componentItem?.cost_price || 0),
          component_qty_manual: Boolean(componentItem),
          bonus_mode: bonusItem
            ? bonusItem.product_id === item.product_id
              ? "SAME"
              : "DIFFERENT"
            : "NONE",
          bonus_qty: Number(bonusItem?.qty || 0),
          bonus_product_id:
            bonusItem && bonusItem.product_id !== item.product_id
              ? bonusItem.product_id
              : "",
          bonus_unit_cost:
            bonusItem && bonusItem.product_id !== item.product_id
              ? Number(bonusItem.cost_price || 0)
              : 0,
          bonus_include_component: Boolean(bonusComponentItem),
          bonus_product_component_id:
            bonusComponentItem?.product_component_id || null,
          bonus_component_received_qty: Number(bonusComponentItem?.qty || 0),
          bonus_component_cost_amount: Number(
            bonusComponentItem?.cost_price || 0,
          ),
          bonus_component_qty_manual: Boolean(bonusComponentItem),
        } satisfies PurchaseItem;
      });

      setItems(mappedItems.length > 0 ? mappedItems : [createEmptyItem()]);
    },
    [id],
  );

  useEffect(() => {
    let active = true;

    const loadData = async () => {
      try {
        setLoading(true);
        const [, loadedProducts] = await Promise.all([
          fetchSuppliers(),
          fetchProducts(),
          fetchPaymentReadiness(),
        ]);

        if (!active) return;
        if (isEditMode) await fetchPurchaseForEdit(loadedProducts);
      } catch (error) {
        console.error("Gagal memuat form pembelian:", error);
        if (!active) return;
        toast.error(
          "Gagal memuat pembelian",
          "Data supplier, produk, atau nota pembelian belum dapat diambil.",
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadData();

    return () => {
      active = false;
    };
  }, [fetchPaymentReadiness, fetchPurchaseForEdit, isEditMode, toast]);

  const totalPurchase = useMemo(
    () => items.reduce((sum, item) => sum + getInvoiceLineTotal(item), 0),
    [items],
  );

  const totalComponentValue = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum + getComponentTotal(item) + getBonusComponentTotal(item),
        0,
      ),
    [items],
  );

  const componentQtyTotal = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum +
          (item.include_component
            ? Number(item.component_received_qty || 0)
            : 0) +
          (item.bonus_include_component
            ? Number(item.bonus_component_received_qty || 0)
            : 0),
        0,
      ),
    [items],
  );

  const bonusQtyTotal = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum + (item.bonus_mode !== "NONE" ? Number(item.bonus_qty || 0) : 0),
        0,
      ),
    [items],
  );

  const differentBonusValue = useMemo(
    () => items.reduce((sum, item) => sum + getDifferentBonusTotal(item), 0),
    [items],
  );

  const taxSummary = useMemo(
    () =>
      calculatePurchaseTaxSummary({
        subtotal: totalPurchase,
        mode: taxMode,
        rate: taxRate,
        manualBaseAmount: manualTaxBaseAmount,
        manualTaxAmount,
        roundingAdjustment,
        costMode: taxCostMode,
      }),
    [
      manualTaxAmount,
      manualTaxBaseAmount,
      roundingAdjustment,
      taxCostMode,
      taxMode,
      taxRate,
      totalPurchase,
    ],
  );

  const totalInvoice = taxSummary.grandTotal;
  const finalPaidAmount = purchaseType === "CASH" ? totalInvoice : paidAmount;
  const remainingPurchaseAmount = Math.max(
    roundPurchaseMoney(totalInvoice - finalPaidAmount),
    0,
  );
  const paymentRequired = finalPaidAmount > 0;
  const selectedPaymentAccountCode = getPurchasePaymentAccountCode(
    purchasePaymentMethod,
    cashSource,
  );
  const selectedPaymentSourceLabel = getPurchasePaymentSourceLabel(
    purchasePaymentMethod,
    cashSource,
  );

  const setItem = (
    index: number,
    updater: (current: PurchaseItem) => PurchaseItem,
  ) => {
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? updater(item) : item,
      ),
    );
  };

  const selectProduct = (index: number, productId: number | "") => {
    const product = productId ? productMap.get(Number(productId)) : null;

    setItem(index, (current) => {
      if (!product) return createEmptyItem();

      const relation = getPrimaryComponent(product);
      const includeComponent = Boolean(relation?.included_on_purchase);
      const quantityPerProduct = Number(relation?.quantity || 1);
      const componentQty = includeComponent
        ? Number(current.qty || 1) * quantityPerProduct
        : 0;
      const componentCost = Number(relation?.default_cost_amount || 0);
      const purchaseUnitName = getPurchaseUnitName(product);
      const purchaseConversionQty = getPurchaseConversion(product);
      const mainCostPerPurchaseUnit =
        getProductCostPerPurchaseUnit(product);
      const allocationPerMain =
        Number(current.qty || 1) > 0
          ? (componentQty * componentCost) / Number(current.qty || 1)
          : 0;
      const defaultSetCost = mainCostPerPurchaseUnit + allocationPerMain;

      return {
        ...current,
        product_id: product.id,
        product_name: product.name,
        purchase_unit_name: purchaseUnitName,
        purchase_conversion_qty: purchaseConversionQty,
        cost_price: defaultSetCost,
        gross_cost_price: defaultSetCost,
        discount_steps: [],
        update_selling_prices: false,
        unit_prices: getInitialUnitPrices(product),
        include_component: includeComponent,
        product_component_id: relation?.id || null,
        component_received_qty: componentQty,
        component_cost_amount: componentCost,
        component_qty_manual: false,
        bonus_mode: "NONE",
        bonus_qty: 0,
        bonus_product_id: "",
        bonus_unit_cost: 0,
        bonus_include_component: false,
        bonus_product_component_id: null,
        bonus_component_received_qty: 0,
        bonus_component_cost_amount: 0,
        bonus_component_qty_manual: false,
      };
    });
  };

  const updateQty = (index: number, value: string) => {
    setItem(index, (current) => {
      const product = current.product_id
        ? productMap.get(Number(current.product_id))
        : null;
      const relation = getSelectedComponent(product, current.product_component_id);

      const parsedQty =
        value.trim() === ""
          ? 0
          : Math.max(roundPurchaseQty(Number(value)), 0);

      const nextQty = Number.isFinite(parsedQty) ? parsedQty : 0;

      const receivedMainQty =
        nextQty +
        (current.bonus_mode === "SAME"
          ? Number(current.bonus_qty || 0)
          : 0);

      return {
        ...current,
        qty: nextQty,
        component_received_qty:
          current.include_component && !current.component_qty_manual
            ? receivedMainQty * Number(relation?.quantity || 1)
            : current.component_received_qty,
      };
    });
  };

  const toggleComponent = (index: number, enabled: boolean) => {
    setItem(index, (current) => {
      const product = current.product_id
        ? productMap.get(Number(current.product_id))
        : null;
      const relation = getSelectedComponent(product, current.product_component_id);

      if (!relation) return current;

      const qty = Number(current.qty || 0);
      const receivedMainQty = getMainReceivedQty(current);
      const componentQty = enabled
        ? receivedMainQty * Number(relation.quantity || 1)
        : 0;
      const componentCost = Number(
        current.component_cost_amount || relation.default_cost_amount || 0,
      );
      const baseProductCost = Number(product?.cost_price || 0);
      const allocationPerMain =
        qty > 0 ? (componentQty * componentCost) / qty : 0;
      const defaultSetCost = baseProductCost + allocationPerMain;
      const currentNearDefault =
        Math.abs(Number(current.cost_price || 0) - baseProductCost) < 1 ||
        Math.abs(Number(current.cost_price || 0) - defaultSetCost) < 1;

      return {
        ...current,
        include_component: enabled,
        product_component_id: relation.id,
        component_received_qty: componentQty,
        component_cost_amount: componentCost,
        component_qty_manual: false,
        cost_price: currentNearDefault
          ? enabled
            ? defaultSetCost
            : baseProductCost
          : current.cost_price,
        gross_cost_price: currentNearDefault
          ? enabled
            ? defaultSetCost
            : baseProductCost
          : current.gross_cost_price || current.cost_price,
        discount_steps: currentNearDefault ? [] : current.discount_steps,
      };
    });
  };

  const updateGrossCostPrice = (index: number, value: number) => {
    setItem(index, (current) => {
      const discountSteps = normalizeDiscountSteps(current.discount_steps);
      const { finalCost } = calculateDiscountedCost(value, discountSteps);

      return {
        ...current,
        gross_cost_price: value,
        discount_steps: discountSteps,
        cost_price: finalCost,
      };
    });
  };

  const addDiscountStep = (index: number) => {
    setItem(index, (current) => {
      const currentSteps = normalizeDiscountSteps(current.discount_steps);
      if (currentSteps.length >= 4) return current;

      const discountSteps = [...currentSteps, ""];
      const grossCost = Number(current.gross_cost_price || current.cost_price || 0);
      const { finalCost } = calculateDiscountedCost(grossCost, discountSteps);

      return {
        ...current,
        gross_cost_price: grossCost,
        discount_steps: discountSteps,
        cost_price: finalCost,
      };
    });
  };

  const updateDiscountStep = (
    index: number,
    discountIndex: number,
    value: string,
  ) => {
    setItem(index, (current) => {
      const discountSteps = normalizeDiscountSteps(current.discount_steps);
      discountSteps[discountIndex] = normalizePercentInput(value);

      const grossCost = Number(current.gross_cost_price || current.cost_price || 0);
      const { finalCost } = calculateDiscountedCost(grossCost, discountSteps);

      return {
        ...current,
        gross_cost_price: grossCost,
        discount_steps: discountSteps,
        cost_price: finalCost,
      };
    });
  };

  const removeDiscountStep = (index: number, discountIndex: number) => {
    setItem(index, (current) => {
      const discountSteps = normalizeDiscountSteps(current.discount_steps).filter(
        (_, itemIndex) => itemIndex !== discountIndex,
      );
      const grossCost = Number(current.gross_cost_price || current.cost_price || 0);
      const { finalCost } = calculateDiscountedCost(grossCost, discountSteps);

      return {
        ...current,
        gross_cost_price: grossCost,
        discount_steps: discountSteps,
        cost_price: finalCost,
      };
    });
  };

  const setBonusMode = (index: number, mode: "NONE" | "SAME" | "DIFFERENT") => {
    setItem(index, (current) => {
      const product = current.product_id
        ? productMap.get(Number(current.product_id))
        : null;
      const relation = getSelectedComponent(product, current.product_component_id);
      const nextBonusQty = mode === "NONE" ? 0 : Math.max(current.bonus_qty, 1);
      const nextReceivedQty =
        Number(current.qty || 0) + (mode === "SAME" ? nextBonusQty : 0);

      const bonusProduct =
        mode === "DIFFERENT" && current.bonus_product_id
          ? productMap.get(Number(current.bonus_product_id))
          : null;
      const bonusRelation = getPrimaryComponent(bonusProduct);
      const includeBonusComponent =
        mode === "DIFFERENT" &&
        Boolean(current.bonus_include_component && bonusRelation);

      return {
        ...current,
        bonus_mode: mode,
        bonus_qty: nextBonusQty,
        bonus_product_id: mode === "DIFFERENT" ? current.bonus_product_id : "",
        bonus_unit_cost: mode === "DIFFERENT" ? current.bonus_unit_cost : 0,
        bonus_include_component: includeBonusComponent,
        bonus_product_component_id: includeBonusComponent
          ? bonusRelation?.id || null
          : null,
        bonus_component_received_qty: includeBonusComponent
          ? nextBonusQty * Number(bonusRelation?.quantity || 1)
          : 0,
        bonus_component_cost_amount: includeBonusComponent
          ? Number(
              current.bonus_component_cost_amount ||
                bonusRelation?.default_cost_amount ||
                0,
            )
          : 0,
        bonus_component_qty_manual:
          mode === "DIFFERENT" ? current.bonus_component_qty_manual : false,
        component_received_qty:
          current.include_component && !current.component_qty_manual
            ? nextReceivedQty * Number(relation?.quantity || 1)
            : current.component_received_qty,
      };
    });
  };

  const updateBonusQty = (index: number, qty: number) => {
    setItem(index, (current) => {
      const product = current.product_id
        ? productMap.get(Number(current.product_id))
        : null;
      const relation = getSelectedComponent(product, current.product_component_id);
      const nextQty = Math.max(roundPurchaseQty(qty), 0);
      const nextReceivedQty =
        Number(current.qty || 0) +
        (current.bonus_mode === "SAME" ? nextQty : 0);

      const bonusProduct = current.bonus_product_id
        ? productMap.get(Number(current.bonus_product_id))
        : null;
      const bonusRelation = getPrimaryComponent(bonusProduct);

      return {
        ...current,
        bonus_qty: nextQty,
        bonus_component_received_qty:
          current.bonus_mode === "DIFFERENT" &&
          current.bonus_include_component &&
          !current.bonus_component_qty_manual
            ? nextQty * Number(bonusRelation?.quantity || 1)
            : current.bonus_component_received_qty,
        component_received_qty:
          current.include_component && !current.component_qty_manual
            ? nextReceivedQty * Number(relation?.quantity || 1)
            : current.component_received_qty,
      };
    });
  };

  const addItemRow = () => {
    const newItem = createEmptyItem();
    setItems((current) => [...current, newItem]);
    setActiveItemRowId(newItem.row_id);
  };

  const removeItemRow = (index: number) => {
    setItems((current) => {
      const removedItem = current[index];

      if (current.length === 1) {
        const emptyItem = createEmptyItem();
        setActiveItemRowId(null);
        return [emptyItem];
      }

      const nextItems = current.filter((_, itemIndex) => itemIndex !== index);

      if (removedItem?.row_id === activeItemRowId) {
        setActiveItemRowId(nextItems[index]?.row_id || nextItems[index - 1]?.row_id || null);
      }

      return nextItems;
    });
  };

  const handleSubmit = async () => {
    const validItems = items.filter((item) => item.product_id);

    if (!supplierId) {
      toast.warning(
        "Supplier belum dipilih",
        "Setiap pembelian harus terhubung ke supplier.",
      );
      return;
    }

    if ((invoiceMode === "MANUAL" || isEditMode) && !invoiceNumber.trim()) {
      toast.warning("No nota wajib diisi", "Masukkan nomor nota atau surat jalan supplier.");
      return;
    }
    if (invoiceMode === "MANUAL" && invoiceDuplicate &&
        invoiceDuplicate.supplierId === supplierId &&
        invoiceDuplicate.invoice.toLowerCase() === invoiceNumber.trim().toLowerCase()) {
      toast.warning("No nota sudah digunakan", `Nomor ini ada di pembelian #${invoiceDuplicate.purchaseId}.`);
      return;
    }

    if (validItems.length === 0) {
      toast.warning("Item pembelian kosong", "Minimal masukkan satu barang.");
      return;
    }

    for (const item of validItems) {
      if (Number(item.qty || 0) <= 0) {
        toast.warning(
          "Qty belum valid",
          `${item.product_name}: qty wajib lebih dari nol.`,
        );
        return;
      }

      if (Number(item.cost_price || 0) <= 0) {
        toast.warning(
          "Modal belum valid",
          `${item.product_name}: modal dari invoice wajib lebih dari nol.`,
        );
        return;
      }

      if (item.bonus_mode !== "NONE") {
        if (Number(item.bonus_qty || 0) <= 0) {
          toast.warning(
            "Qty bonus belum valid",
            `${item.product_name}: qty bonus wajib lebih dari nol.`,
          );
          return;
        }

        if (item.bonus_mode === "DIFFERENT") {
          if (!item.bonus_product_id) {
            toast.warning(
              "Produk bonus belum dipilih",
              `${item.product_name}: pilih produk yang diberikan sebagai bonus.`,
            );
            return;
          }

          if (Number(item.bonus_product_id) === Number(item.product_id)) {
            toast.warning(
              "Jenis bonus tidak sesuai",
              `${item.product_name}: gunakan pilihan Produk sama.`,
            );
            return;
          }

          if (item.bonus_include_component) {
            if (!item.bonus_product_component_id) {
              toast.warning(
                "Component bonus tidak ditemukan",
                `${item.product_name}: produk bonus belum mempunyai relasi component aktif.`,
              );
              return;
            }

            if (Number(item.bonus_component_received_qty || 0) <= 0) {
              toast.warning(
                "Jumlah komponen bonus belum valid",
                `${item.product_name}: jumlah komponen bonus diterima wajib lebih dari nol.`,
              );
              return;
            }

            if (Number(item.bonus_component_cost_amount || 0) <= 0) {
              toast.warning(
                "Modal komponen bonus belum valid",
                `${item.product_name}: alokasi modal komponen bonus wajib lebih dari nol.`,
              );
              return;
            }
          }
        }
      }

      if (getMainProductTotal(item) <= 0) {
        toast.warning(
          "Alokasi modal terlalu besar",
          `${item.product_name}: alokasi komponen dan bonus tidak boleh menghabiskan seluruh nilai pembelian.`,
        );
        return;
      }

      if (item.include_component) {
        if (!item.product_component_id) {
          toast.warning(
            "Relasi komponen tidak ditemukan",
            `${item.product_name} belum mempunyai relasi komponen aktif.`,
          );
          return;
        }

        if (Number(item.component_received_qty || 0) <= 0) {
          toast.warning(
            "Jumlah komponen belum valid",
            `${item.product_name}: jumlah komponen diterima wajib lebih dari nol.`,
          );
          return;
        }

        if (Number(item.component_cost_amount || 0) <= 0) {
          toast.warning(
            "Alokasi modal box belum valid",
            `${item.product_name}: alokasi modal per komponen wajib lebih dari nol.`,
          );
          return;
        }

        if (getMainProductTotal(item) <= 0) {
          toast.warning(
            "Alokasi modal terlalu besar",
            `${item.product_name}: nilai komponen tidak boleh menghabiskan seluruh nilai pembelian.`,
          );
          return;
        }
      }
    }

    if (taxMode !== "NONE" && taxMode !== "MANUAL" && taxRate <= 0) {
      toast.warning(
        "Tarif PPN belum valid",
        "Masukkan tarif PPN lebih dari nol atau pilih mode Manual Nota.",
      );
      return;
    }

    if (taxMode === "MANUAL" && manualTaxAmount < 0) {
      toast.warning(
        "Nominal PPN belum valid",
        "Nominal PPN manual tidak boleh negatif.",
      );
      return;
    }

    if (totalInvoice < 0) {
      toast.warning(
        "Total nota tidak valid",
        "Periksa PPN dan penyesuaian pembulatan nota supplier.",
      );
      return;
    }

    if (purchaseType === "CREDIT" && !dueDate) {
      toast.warning(
        "Jatuh tempo belum dipilih",
        "Tetapkan jatuh tempo untuk pembelian tempo.",
      );
      return;
    }

    if (paidAmount > totalInvoice) {
      toast.warning(
        "Pembayaran melebihi total pembelian",
        "Nominal dibayar tidak boleh lebih besar dari total pembelian.",
      );
      return;
    }

    if (finalPaidAmount > 0) {
      const readiness = await fetchPaymentReadiness();
      const latestFinanceOverview = readiness.financeOverview;
      const latestCashSession = readiness.cashSession;

      if (!purchasePaymentMethod) {
        toast.warning(
          "Metode pembayaran belum dipilih",
          "Pilih Cash atau Transfer untuk pembayaran pembelian supplier.",
        );
        return;
      }

      if (purchasePaymentMethod === "TRANSFER") {
        if (!financeAccountIsReady(latestFinanceOverview, "BUSINESS_BANK")) {
          toast.warning(
            "Rekening bank belum diset",
            "Buka halaman Keuangan Usaha, buat akun Rekening Usaha, lalu isi atau koreksi saldo awalnya.",
          );
          return;
        }
      }

      if (purchasePaymentMethod === "CASH") {
        if (cashSource === "CASH_STORAGE") {
          if (!financeAccountIsReady(latestFinanceOverview, "CASH_STORAGE")) {
            toast.warning(
              "Kas Simpanan belum diset",
              "Buka halaman Keuangan Usaha, buat akun Kas Simpanan, lalu isi atau koreksi saldo awalnya.",
            );
            return;
          }
        }

        if (cashSource === "CASH_DRAWER") {
          if (!cashSessionIsOpen(latestCashSession)) {
            toast.warning(
              "Kas harian belum dibuka",
              "Buka Kas Harian terlebih dahulu jika pembayaran supplier memakai Kas Laci.",
            );
            return;
          }
        }
      }
    }

    if (!note.trim()) {
      toast.warning(
        "Catatan wajib diisi",
        "Masukkan catatan untuk nota supplier.",
      );
      return;
    }

    const confirmed = await confirm({
      title: isEditMode ? "Update Pembelian?" : "Simpan Pembelian?",
      message: (invoiceMode === "AUTO" && !isEditMode
        ? `Nomor nota akan dibuat otomatis oleh sistem (${invoicePreview?.preview || "nomor final saat disimpan"}).\n`
        : `Nomor nota: ${invoiceNumber.trim()}\n`) + (
        purchaseType === "CASH"
          ? `Total nota ${formatRupiah(totalInvoice)} akan dicatat dan langsung dianggap lunas melalui ${selectedPaymentSourceLabel}.`
          : finalPaidAmount > 0
            ? `Total nota ${formatRupiah(totalInvoice)} akan dicatat. Dibayar awal ${formatRupiah(finalPaidAmount)} melalui ${selectedPaymentSourceLabel}. Sisa hutang ${formatRupiah(remainingPurchaseAmount)}.`
            : `Total nota ${formatRupiah(totalInvoice)} akan dicatat. Sisa hutang ${formatRupiah(remainingPurchaseAmount)}.`),
      confirmText: isEditMode ? "Update" : "Simpan",
      cancelText: "Batal",
      variant: "info",
    });

    if (!confirmed) return;

    try {
      setSaving(true);

      const payload = {
        supplier_id: Number(supplierId),
        supplier_invoice: invoiceMode === "AUTO" && !isEditMode ? null : invoiceNumber.trim(),
        invoice_mode: invoiceMode,
        purchase_date: purchaseDate,
        due_date: purchaseType === "CREDIT" ? dueDate || null : null,
        notes: note.trim(),
        paid_amount: finalPaidAmount,
        payment_method:
          finalPaidAmount > 0 ? purchasePaymentMethod : null,
        cash_source:
          finalPaidAmount > 0 && purchasePaymentMethod === "CASH"
            ? cashSource
            : null,
        payment_account_code:
          finalPaidAmount > 0 ? selectedPaymentAccountCode : null,
        tax_mode: taxMode,
        tax_rate: taxMode === "NONE" ? 0 : Number(taxRate || 0),
        tax_base_amount: taxSummary.taxBaseAmount,
        tax_amount: taxSummary.taxAmount,
        rounding_adjustment: roundingAdjustment,
        tax_cost_mode: taxCostMode,
        items: validItems.map((item) => ({
          product_id: Number(item.product_id),
          qty: Number(item.qty),
          purchase_unit_name: item.purchase_unit_name,
          purchase_conversion_qty: Number(
            item.purchase_conversion_qty || 1,
          ),
          cost_price: Number(item.cost_price),
          update_selling_prices: item.update_selling_prices,
          unit_prices: item.update_selling_prices
            ? item.unit_prices.map((unit) => ({
                product_unit_id: unit.product_unit_id,
                unit_name: unit.unit_name,
                selling_price: Number(unit.selling_price || 0),
                customer_price: Number(unit.customer_price || 0),
              }))
            : [],
          include_component: item.include_component,
          product_component_id: item.product_component_id,
          component_received_qty: item.include_component
            ? Number(item.component_received_qty)
            : 0,
          component_cost_amount: item.include_component
            ? Number(item.component_cost_amount)
            : 0,
          bonus_mode: item.bonus_mode,
          bonus_qty: item.bonus_mode !== "NONE" ? Number(item.bonus_qty) : 0,
          bonus_product_id:
            item.bonus_mode === "DIFFERENT"
              ? Number(item.bonus_product_id)
              : null,
          bonus_unit_name:
            item.bonus_mode === "DIFFERENT"
              ? getPurchaseUnitName(
                  productMap.get(Number(item.bonus_product_id)),
                )
              : item.purchase_unit_name,
          bonus_unit_cost:
            item.bonus_mode === "DIFFERENT"
              ? getDifferentBonusAutoUnitCost(item)
              : 0,
          bonus_include_component:
            item.bonus_mode === "DIFFERENT" && item.bonus_include_component,
          bonus_product_component_id:
            item.bonus_mode === "DIFFERENT" && item.bonus_include_component
              ? item.bonus_product_component_id
              : null,
          bonus_component_received_qty:
            item.bonus_mode === "DIFFERENT" && item.bonus_include_component
              ? Number(item.bonus_component_received_qty)
              : 0,
          bonus_component_cost_amount:
            item.bonus_mode === "DIFFERENT" && item.bonus_include_component
              ? Number(item.bonus_component_cost_amount)
              : 0,
        })),
      };

      const response = isEditMode
        ? await api.put(`/purchases/${id}`, payload)
        : await api.post("/purchases", payload);

      const savedPurchaseId = Number(
        response.data?.id ||
          response.data?.purchase?.id ||
          id ||
          0,
      );

      toast.success(
        isEditMode
          ? "Pembelian berhasil diperbarui"
          : "Pembelian berhasil disimpan",
        "Stok, batch, dan harga jual yang dipilih sudah diperbarui.",
      );

      await fetchProducts();

      if (savedPurchaseId > 0) {
        navigate(`/purchases/${savedPurchaseId}`);
      } else {
        navigate("/purchases");
      }
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menyimpan pembelian"
        : "Gagal menyimpan pembelian";

      toast.error("Gagal menyimpan pembelian", message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="flex min-h-[360px] items-center justify-center text-[rgb(var(--btp-text))]">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[rgb(var(--btp-primary-border))] border-t-cyan-300" />
          <p className="mt-4 text-sm font-bold text-[rgb(var(--btp-text-muted))]">
            Memuat pembelian...
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="studio-procurement bqfo-proc bqfo-proc-purchase purchase-module-shell purchase-page w-full max-w-none space-y-3">
      <header className="bqfo-proc-hero flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] pb-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-primary))]/70">
            <PackagePlus className="h-4 w-4" />
            Pembelian Supplier
          </div>

          <h1 className="mt-1.5 text-2xl font-black text-[rgb(var(--btp-text))]">
            {isEditMode ? "Edit Pembelian" : "Tambah Pembelian"}
          </h1>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-[rgb(var(--btp-text-muted))]">
            Catat nota supplier, masukkan stok ke batch, dan pisahkan modal
            komponen ketika ikut diterima.
          </p>
        </div>

      </header>

      <div className="live6-purchase-layout bqfo-proc-purchase-layout grid items-start gap-4">
        <div className="bqfo-proc-purchase-editor min-w-0 space-y-8">
          <section className="bqfo-proc-purchase-note border-b border-[rgb(var(--btp-border))] pb-7">
            <SectionTitle
              icon={<ReceiptText className="h-4 w-4" />}
              title="Informasi Nota"
              description="Data utama dari nota atau surat jalan supplier."
            />

            <div className="studio-proc-type-field"><span>Jenis pembelian</span>
        <div className="studio-proc-payment-type inline-flex w-full purchase-soft-panel rounded-xl border p-1 lg:w-auto">
          <button
            type="button"
            aria-pressed={purchaseType === "CREDIT"}
            onClick={() => setPurchaseType("CREDIT")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-black transition lg:flex-none ${
              purchaseType === "CREDIT"
                ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] text-[rgb(var(--btp-primary-foreground))]"
                : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text-muted))]"
            }`}
          >
            <CreditCard className="h-4 w-4" />
            Tempo
          </button>

          <button
            type="button"
            aria-pressed={purchaseType === "CASH"}
            onClick={() => {
              setPurchaseType("CASH");
              setPaidAmount(0);
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-black transition lg:flex-none ${
              purchaseType === "CASH"
                ? "bg-emerald-400 text-[rgb(var(--btp-primary-foreground))]"
                : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text-muted))]"
            }`}
          >
            <CircleDollarSign className="h-4 w-4" />
            Tunai
          </button>
        </div>
            </div>
            <div className="bqfo-proc-note-fields mt-5 grid gap-x-4 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
              <Field label="Supplier" icon={<Truck className="h-3.5 w-3.5" />}>
                <SearchableSelect
                  value={supplierId}
                  options={supplierOptions}
                  onChange={(value) =>
                    setSupplierId(value === "" ? "" : String(value))
                  }
                  placeholder="Pilih supplier"
                  searchPlaceholder="Cari nama supplier..."
                  emptyMessage="Supplier tidak ditemukan"
                  maxMenuHeightClassName="max-h-56"
                />
              </Field>

              <Field
                label="No. Nota"
                icon={<FileText className="h-3.5 w-3.5" />}
              >
                {!isEditMode && (
                  <div className="mb-1.5 flex gap-1 rounded-lg border border-[rgb(var(--btp-border))] p-0.5">
                    <button type="button" onClick={() => setInvoiceMode("MANUAL")}
                      className={`flex-1 rounded-md px-2 py-1 text-[10px] font-bold ${invoiceMode === "MANUAL" ? "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-muted))]"}`}>
                      Manual
                    </button>
                    <button type="button" onClick={() => setInvoiceMode("AUTO")}
                      className={`flex-1 rounded-md px-2 py-1 text-[10px] font-bold ${invoiceMode === "AUTO" ? "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-muted))]"}`}>
                      Otomatis
                    </button>
                  </div>
                )}
                <input
                  value={invoiceMode === "AUTO" && !isEditMode ? invoicePreview?.preview || "Dibuat saat disimpan" : invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  readOnly={invoiceMode === "AUTO"}
                  placeholder="Contoh: SJ-001"
                  className="input-dark"
                />
                {invoiceMode === "AUTO" && !isEditMode && (
                  <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-muted))]">
                    {supplierId ? "Nomor final unik untuk supplier ini dibuat saat disimpan." : "Pilih supplier untuk melihat nomor otomatis."}
                  </p>
                )}
                {invoiceMode === "AUTO" && isEditMode && (
                  <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-muted))]">Nomor otomatis tidak dapat diganti saat edit.</p>
                )}
                {invoiceMode === "MANUAL" && invoiceDuplicate &&
                  invoiceDuplicate.supplierId === supplierId &&
                  invoiceDuplicate.invoice.toLowerCase() === invoiceNumber.trim().toLowerCase() && (
                    <p className="mt-1 text-[10px] font-semibold text-amber-500">
                      Nomor sudah dipakai pada pembelian #{invoiceDuplicate.purchaseId}.
                    </p>
                  )}
              </Field>

              <Field
                label="Tanggal Beli"
                icon={<CalendarDays className="h-3.5 w-3.5" />}
              >
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => setPurchaseDate(event.target.value)}
                  className="input-dark"
                />
              </Field>

              <Field
                label="Jatuh Tempo"
                icon={<CalendarDays className="h-3.5 w-3.5" />}
              >
                <input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  disabled={purchaseType === "CASH"}
                  className="input-dark disabled:cursor-not-allowed disabled:opacity-35"
                />
              </Field>
            </div>

            <div className="mt-4">
              <Field
                label="Catatan"
                icon={<FileText className="h-3.5 w-3.5" />}
              >
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={2}
                  placeholder="Contoh: pembelian stok mingguan, barang diterima lengkap..."
                  className="input-dark resize-none"
                />
              </Field>
            </div>
          </section>

          <section className="bqfo-proc-purchase-items">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <SectionTitle
                icon={<WalletCards className="h-4 w-4" />}
                title="Barang Masuk"
                description="Pilih barang dan jumlah. Buka detail untuk diskon, bonus, komponen, dan harga jual."
              />

            </div>

            <div className="purchase-item-table mt-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.22)]">
              <div className="purchase-item-table-scroll overflow-visible">
                <div className="w-full min-w-0">
                  <div className="bqfo-proc-item-head grid grid-cols-[minmax(190px,1fr)_70px_116px_86px_116px_82px] gap-2 border-b border-[rgb(var(--btp-border))] px-3 py-2 text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    <div>Produk</div>
                    <div className="text-right">Qty</div>
                    <div className="text-right">Harga Awal</div>
                    <div className="text-center">Disc</div>
                    <div className="text-right">Modal Final</div>
                    <div className="text-right">Aksi</div>
                  </div>

                  <div className="divide-y divide-[rgb(var(--btp-border))]">
                    {items.map((item, index) => {
                      const selectedProduct = item.product_id
                        ? productMap.get(Number(item.product_id))
                        : null;
                      const activeComponentRelations = (selectedProduct?.parent_components || []).filter(
                        (candidate) => candidate.is_active !== false,
                      );
                      const relation = getSelectedComponent(
                        selectedProduct,
                        item.product_component_id,
                      );
                      const hasComponent = Boolean(relation);
                      const componentTotal = getComponentTotal(item);
                      const mainUnitCost = getMainUnitCost(item);
                      const allocationInvalid =
                        item.include_component && getMainProductTotal(item) <= 0;
                      const selectedBonusProduct = item.bonus_product_id
                        ? productMap.get(Number(item.bonus_product_id))
                        : null;
                      const selectedBonusRelation = getPrimaryComponent(
                        selectedBonusProduct,
                      );
                      const selectedBonusComponentProduct =
                        selectedBonusRelation?.component_product || null;
                      const receivedMainQty = getMainReceivedQty(item);
                      const purchaseUnitName =
                        item.purchase_unit_name ||
                        getPurchaseUnitName(selectedProduct);
                      const baseUnitName =
                        normalizeUnitName(selectedProduct?.base_unit) ||
                        purchaseUnitName;
                      const purchaseConversion =
                        Number(item.purchase_conversion_qty || 1);
                      const mainBaseUnitCost = getMainBaseUnitCost(item);
                      const discountSteps = normalizeDiscountSteps(item.discount_steps);
                      const grossCostPrice = Number(
                        item.gross_cost_price || item.cost_price || 0,
                      );
                      const discountCalculation = calculateDiscountedCost(
                        grossCostPrice,
                        discountSteps,
                      );
                      const detailOpen = activeItemRowId === item.row_id;

                      return (
                        <div key={item.row_id} className="bg-transparent">
                          <div
                            className={`bqfo-proc-item-row grid grid-cols-[minmax(190px,1fr)_70px_116px_86px_116px_82px] gap-2 px-3 py-3 transition ${
                              detailOpen
                                ? "bg-[rgb(var(--btp-primary-soft))]"
                                : "hover:bg-[rgb(var(--btp-surface-2)/0.42)]"
                            }`}
                          >
                            <div className="min-w-0" data-field="Produk">
                              <SearchableSelect
                                value={item.product_id}
                                options={productOptions}
                                onChange={(value) => {
                                  selectProduct(
                                    index,
                                    value === "" ? "" : Number(value),
                                  );
                                  setActiveItemRowId(item.row_id);
                                }}
                                placeholder="Pilih produk"
                                searchPlaceholder="Cari nama, SKU, atau kategori..."
                                emptyMessage="Produk tidak ditemukan"
                                menuClassName="sm:min-w-[640px] lg:min-w-[760px]"
                                maxMenuHeightClassName="max-h-64"
                              />

                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-0.5 text-[9px] font-black text-[rgb(var(--btp-text-soft))]">
                                  #{index + 1}
                                </span>

                                {selectedProduct && (
                                  <>
                                    <span className="rounded-full border border-emerald-400/15 bg-emerald-400/[0.055] px-2 py-0.5 text-[9px] font-black text-emerald-300">
                                      Total {formatRupiah(getInvoiceLineTotal(item))}
                                    </span>

                                    <span className="rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-0.5 text-[9px] font-black text-[rgb(var(--btp-text-soft))]">
                                      Stok {getProductStockDisplay(selectedProduct)}
                                    </span>

                                    {purchaseConversion > 1 &&
                                      purchaseUnitName !== baseUnitName && (
                                        <span className="rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-2 py-0.5 text-[9px] font-black text-[rgb(var(--btp-primary))]">
                                          1 {purchaseUnitName} = {formatNumber(purchaseConversion)} {baseUnitName}
                                        </span>
                                      )}

                                    {hasComponent && relation?.component_product && (
                                      <span className="rounded-full border border-cyan-400/20 bg-cyan-400/[0.08] px-2 py-0.5 text-[9px] font-black text-cyan-300">
                                        Box
                                      </span>
                                    )}

                                    {item.bonus_mode !== "NONE" && (
                                      <span className="rounded-full border border-amber-400/20 bg-amber-400/[0.08] px-2 py-0.5 text-[9px] font-black text-amber-300">
                                        Bonus
                                      </span>
                                    )}

                                    {item.update_selling_prices && (
                                      <span className="rounded-full border border-rose-400/20 bg-rose-400/[0.08] px-2 py-0.5 text-[9px] font-black text-rose-300">
                                        Update harga
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            <div data-field="Qty">
                              <input
                                aria-label={`Jumlah barang ${index + 1}`}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={item.qty === 0 ? "" : item.qty}
                                onFocus={(event) => {
                                  event.currentTarget.select();
                                }}
                                onChange={(event) => {
                                  updateQty(index, event.target.value);
                                }}
                                placeholder="0"
                                className="input-dark min-h-9 px-2 text-right text-xs"
                              />
                              <p className="mt-1 text-right text-[9px] font-black text-[rgb(var(--btp-text-soft))]">
                                {purchaseUnitName}
                              </p>
                            </div>

                            <div data-field="Harga awal">
                              <MoneyInput
                                value={grossCostPrice}
                                onChange={(value) =>
                                  updateGrossCostPrice(index, value)
                                }
                              />
                              <p className="mt-1 text-right text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {hasComponent ? "harga set" : "harga supplier"}
                              </p>
                            </div>

                            <div className="text-center" data-field="Diskon">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!detailOpen) setActiveItemRowId(item.row_id);
                                  addDiscountStep(index);
                                }}
                                disabled={discountSteps.length >= 4}
                                className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-2 text-[9px] font-black text-[rgb(var(--btp-primary))] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {discountSteps.length > 0
                                  ? discountSteps.filter(Boolean).join(" + ") + "%"
                                  : "+ Disc"}
                              </button>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {discountSteps.length > 0
                                  ? `${discountSteps.length} tahap`
                                  : "tanpa disc"}
                              </p>
                            </div>

                            <div className="text-right" data-field="Modal final">
                              <p className="number-display rounded-xl border border-emerald-400/15 bg-emerald-400/[0.055] px-2 py-2.5 text-xs font-black text-emerald-300">
                                {formatRupiah(item.cost_price)}
                              </p>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                / {purchaseUnitName}
                              </p>
                            </div>

                            <div className="flex items-start justify-end gap-1.5" data-field="Aksi">
                              <button
                                type="button"
                                aria-expanded={detailOpen}
                                onClick={() =>
                                  setActiveItemRowId(detailOpen ? null : item.row_id)
                                }
                                className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-2.5 text-[9px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2))] hover:text-[rgb(var(--btp-text))]"
                              >
                                {detailOpen ? "Tutup" : "Detail"}
                              </button>

                              <button
                                type="button"
                                onClick={() => removeItemRow(index)}
                                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl report-danger-text transition hover:bg-rose-500/[0.08]"
                                aria-label="Hapus item"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          {selectedProduct && detailOpen && (
                            <div className="border-t border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card)/0.28)] px-3 py-4">
                              <div className="grid gap-3 xl:grid-cols-2">
                                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3">
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                      <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-muted))]">
                                        Diskon Modal Supplier
                                      </p>
                                      <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                        Diskon dihitung berurutan.
                                      </p>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => addDiscountStep(index)}
                                      disabled={discountSteps.length >= 4}
                                      className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 text-[10px] font-black text-[rgb(var(--btp-primary))] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      + Tambah Disc
                                    </button>
                                  </div>

                                  {discountSteps.length > 0 ? (
                                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                      {discountSteps.map((discount, discountIndex) => (
                                        <div
                                          key={`${item.row_id}-discount-${discountIndex}`}
                                          className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-1)/0.52)] p-2"
                                        >
                                          <div className="mb-1.5 flex items-center justify-between gap-2">
                                            <span className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-muted))]">
                                              Disc {discountIndex + 1}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                removeDiscountStep(index, discountIndex)
                                              }
                                              className="cursor-pointer rounded-lg px-1.5 py-1 text-[9px] font-black report-danger-text transition hover:bg-rose-500/[0.08]"
                                            >
                                              Hapus
                                            </button>
                                          </div>

                                          <div className="relative">
                                            <input
                                              type="text"
                                              inputMode="decimal"
                                              value={discount || ""}
                                              onChange={(event) =>
                                                updateDiscountStep(
                                                  index,
                                                  discountIndex,
                                                  event.target.value,
                                                )
                                              }
                                              placeholder="0"
                                              className="input-dark purchase-discount-percent-input text-right"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                                              %
                                            </span>
                                          </div>

                                          {discountCalculation.breakdown[discountIndex] && (
                                            <p className="mt-1.5 text-[9px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                              {formatRupiah(
                                                discountCalculation.breakdown[discountIndex].before,
                                              )}{" "}
                                              →{" "}
                                              {formatRupiah(
                                                discountCalculation.breakdown[discountIndex].after,
                                              )}
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="mt-3 rounded-xl border border-dashed border-[rgb(var(--btp-border))] px-3 py-2 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                      Tanpa diskon. Harga awal langsung menjadi modal final.
                                    </p>
                                  )}

                                  <div className="mt-3 flex flex-col gap-2 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.055] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                      <p className="text-[9px] font-black uppercase tracking-[0.12em] text-emerald-300">
                                        Modal Final / {purchaseUnitName}
                                      </p>
                                      <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                        Nilai ini masuk ke stok, HPP, dan hutang supplier.
                                      </p>
                                    </div>
                                    <div className="text-left sm:text-right">
                                      <p className="number-display text-sm font-black text-emerald-300">
                                        {formatRupiah(item.cost_price)}
                                      </p>
                                      <p className="mt-0.5 text-[10px] font-bold text-[rgb(var(--btp-text-muted))]">
                                        Total: {formatRupiah(getInvoiceLineTotal(item))}
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3">
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <Box className="h-4 w-4 shrink-0 text-[rgb(var(--btp-primary))]" />
                                      <div className="min-w-0">
                                        <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                                          {hasComponent && relation?.component_product
                                            ? relation.component_product.name
                                            : "Komponen Produk"}
                                        </p>
                                        <p className="text-[10px] text-[rgb(var(--btp-text-muted))]">
                                          Stok dan HPP komponen dipisahkan dari produk utama.
                                        </p>
                                      </div>
                                    </div>

                                    {hasComponent && (
                                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                                        <input
                                          type="checkbox"
                                          checked={item.include_component}
                                          onChange={(event) =>
                                            toggleComponent(index, event.target.checked)
                                          }
                                          className="h-4 w-4 rounded border-[rgb(var(--btp-border))] bg-transparent accent-[rgb(var(--btp-primary))]"
                                        />
                                        Ikut diterima
                                      </label>
                                    )}
                                  </div>

                                  {!hasComponent && (
                                    <p className="mt-3 rounded-xl border border-dashed border-[rgb(var(--btp-border))] px-3 py-2 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                      Produk ini tidak memiliki relasi komponen pembelian.
                                    </p>
                                  )}

                                  {hasComponent && item.include_component && (
                                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                      {activeComponentRelations.length > 1 && (
                                        <div className="sm:col-span-2">
                                          <Field label="Pilih Komponen">
                                            <SearchableSelect
                                              value={item.product_component_id || ""}
                                              onChange={(value) => {
                                                const nextRelation = activeComponentRelations.find(
                                                  (candidate) => candidate.id === Number(value),
                                                ) || null;

                                                setItem(index, (current) => {
                                                  if (!nextRelation) return current;

                                                  const receivedMainQty = getMainReceivedQty(current);
                                                  const nextComponentQty = receivedMainQty * Number(nextRelation.quantity || 1);
                                                  const nextComponentCost = Number(nextRelation.default_cost_amount || 0);

                                                  return {
                                                    ...current,
                                                    product_component_id: nextRelation.id,
                                                    component_received_qty: current.component_qty_manual
                                                      ? current.component_received_qty
                                                      : nextComponentQty,
                                                    component_cost_amount: nextComponentCost > 0
                                                      ? nextComponentCost
                                                      : current.component_cost_amount,
                                                  };
                                                });
                                              }}
                                              placeholder="Pilih komponen"
                                              searchPlaceholder="Cari komponen..."
                                              ariaLabel="Komponen pembelian"
                                              options={activeComponentRelations.map((candidate) => ({
                                                value: candidate.id,
                                                label: candidate.component_product?.name || `Komponen #${candidate.id}`,
                                                description: `Qty default ${Number(candidate.quantity || 1)}`,
                                              }))}
                                            />
                                          </Field>
                                        </div>
                                      )}

                                      <Field label="Qty Komponen">
                                        <input
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={item.component_received_qty}
                                          onChange={(event) =>
                                            setItem(index, (current) => ({
                                              ...current,
                                              component_received_qty: Number(
                                                event.target.value,
                                              ),
                                              component_qty_manual: true,
                                            }))
                                          }
                                          className="input-dark"
                                        />
                                      </Field>

                                      <Field label="Modal / Komponen">
                                        <MoneyInput
                                          value={item.component_cost_amount}
                                          onChange={(value) =>
                                            setItem(index, (current) => ({
                                              ...current,
                                              component_cost_amount: value,
                                            }))
                                          }
                                        />
                                      </Field>

                                      <CompactValue
                                        label="Total Modal Komponen"
                                        value={formatRupiah(componentTotal)}
                                        tone="cyan"
                                      />

                                      <CompactValue
                                        label={`Modal Produk / ${purchaseUnitName}`}
                                        value={formatRupiah(mainUnitCost)}
                                        tone={allocationInvalid ? "rose" : "violet"}
                                      />
                                    </div>
                                  )}

                                  {item.include_component &&
                                    purchaseConversion > 1 &&
                                    purchaseUnitName !== baseUnitName && (
                                      <p className="mt-2 text-[10px] font-bold text-[rgb(var(--btp-text-muted))]">
                                        HPP internal: {formatRupiah(mainBaseUnitCost)} /{" "}
                                        {baseUnitName}
                                      </p>
                                    )}

                                  {allocationInvalid && (
                                    <p className="mt-2 text-xs font-bold report-danger-text">
                                      Alokasi modal box terlalu besar dibanding nilai item.
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="mt-3 grid gap-3 xl:grid-cols-2">
                                <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.055] p-3">
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex items-center gap-2.5">
                                      <Gift className="h-4 w-4 btp-warning-readable-text" />
                                      <div>
                                        <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                          Bonus Supplier
                                        </p>
                                        <p className="text-[10px] text-[rgb(var(--btp-text-muted))]">
                                          Total invoice tetap berdasarkan qty dibayar.
                                        </p>
                                      </div>
                                    </div>

                                    <div className="inline-flex rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-1">
                                      {(
                                        [
                                          ["NONE", "Tidak ada"],
                                          ["SAME", "Sama"],
                                          ["DIFFERENT", "Lain"],
                                        ] as const
                                      ).map(([value, label]) => (
                                        <button
                                          key={value}
                                          type="button"
                                          onClick={() => setBonusMode(index, value)}
                                          className={`rounded-md px-2.5 py-1.5 text-[10px] font-black transition ${
                                            item.bonus_mode === value
                                              ? "bg-amber-400 text-[rgb(var(--btp-primary-foreground))]"
                                              : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                                          }`}
                                        >
                                          {label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {item.bonus_mode !== "NONE" && (
                                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                      {item.bonus_mode === "DIFFERENT" && (
                                        <div className="sm:col-span-2">
                                          <Field label="Produk Bonus">
                                            <SearchableSelect
                                              value={item.bonus_product_id}
                                              options={productOptions.filter(
                                                (option) =>
                                                  Number(option.value) !==
                                                  Number(item.product_id),
                                              )}
                                              onChange={(value) =>
                                                setItem(index, (current) => {
                                                  const product =
                                                    value === ""
                                                      ? null
                                                      : productMap.get(Number(value));

                                                  const bonusRelation =
                                                    getPrimaryComponent(product);
                                                  const includeBonusComponent = Boolean(
                                                    bonusRelation?.included_on_purchase,
                                                  );
                                                  const bonusQty = Number(
                                                    current.bonus_qty || 1,
                                                  );

                                                  return {
                                                    ...current,
                                                    bonus_product_id:
                                                      value === ""
                                                        ? ""
                                                        : Number(value),
                                                    bonus_unit_cost: 0,
                                                    bonus_include_component:
                                                      includeBonusComponent,
                                                    bonus_product_component_id:
                                                      includeBonusComponent
                                                        ? bonusRelation?.id || null
                                                        : null,
                                                    bonus_component_received_qty:
                                                      includeBonusComponent
                                                        ? bonusQty *
                                                          Number(
                                                            bonusRelation?.quantity || 1,
                                                          )
                                                        : 0,
                                                    bonus_component_cost_amount:
                                                      includeBonusComponent
                                                        ? Number(
                                                            bonusRelation?.default_cost_amount ||
                                                              0,
                                                          )
                                                        : 0,
                                                    bonus_component_qty_manual: false,
                                                  };
                                                })
                                              }
                                              placeholder="Pilih produk bonus"
                                              searchPlaceholder="Cari produk bonus..."
                                              emptyMessage="Produk bonus tidak ditemukan"
                                              menuClassName="sm:min-w-[640px] lg:min-w-[760px]"
                                              maxMenuHeightClassName="max-h-56"
                                            />
                                          </Field>
                                        </div>
                                      )}

                                      <Field
                                        label={`Qty Bonus (${
                                          item.bonus_mode === "DIFFERENT"
                                            ? getPurchaseUnitName(selectedBonusProduct)
                                            : purchaseUnitName
                                        })`}
                                      >
                                        <input
                                          type="number"
                                          min="0.01"
                                          step="0.01"
                                          inputMode="decimal"
                                          value={item.bonus_qty}
                                          onChange={(event) =>
                                            updateBonusQty(
                                              index,
                                              Number(event.target.value),
                                            )
                                          }
                                          className="input-dark"
                                        />
                                      </Field>

                                      {item.bonus_mode === "DIFFERENT" && (
                                        <Field
                                          label={`HPP Otomatis / ${getPurchaseUnitName(
                                            selectedBonusProduct,
                                          )}`}
                                        >
                                          <input
                                            value={formatRupiah(
                                              getDifferentBonusAutoUnitCost(item),
                                            )}
                                            readOnly
                                            className="input-dark"
                                          />
                                        </Field>
                                      )}

                                      {item.bonus_mode === "SAME" && (
                                        <>
                                          <CompactValue
                                            label="Total Diterima"
                                            value={`${formatNumber(receivedMainQty)} ${purchaseUnitName}`}
                                            tone="cyan"
                                          />
                                          <CompactValue
                                            label={`HPP Efektif / ${purchaseUnitName}`}
                                            value={formatRupiah(getMainUnitCost(item))}
                                            tone="violet"
                                          />
                                        </>
                                      )}

                                      {item.bonus_mode === "DIFFERENT" && (
                                        <>
                                          <CompactValue
                                            label="Total HPP Bonus"
                                            value={formatRupiah(
                                              getDifferentBonusTotal(item),
                                            )}
                                            tone="cyan"
                                          />
                                          <CompactValue
                                            label={`HPP Produk / ${purchaseUnitName}`}
                                            value={formatRupiah(getMainUnitCost(item))}
                                            tone={
                                              getMainProductTotal(item) > 0
                                                ? "violet"
                                                : "rose"
                                            }
                                          />
                                        </>
                                      )}

                                      {item.bonus_mode === "DIFFERENT" &&
                                        selectedBonusRelation && (
                                          <div className="sm:col-span-2 rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-3">
                                            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                              <div className="min-w-0">
                                                <p className="text-xs font-black btp-warning-readable-text">
                                                  Komponen bonus mengikuti produk bonus
                                                </p>
                                                <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                                                  {selectedBonusComponentProduct?.name ||
                                                    "Komponen bonus"} berasal dari relasi produk bonus.
                                                </p>
                                              </div>

                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setItem(index, (current) => {
                                                    const enabled =
                                                      !current.bonus_include_component;
                                                    const qty = Number(
                                                      current.bonus_qty || 0,
                                                    );

                                                    return {
                                                      ...current,
                                                      bonus_include_component: enabled,
                                                      bonus_product_component_id: enabled
                                                        ? selectedBonusRelation.id
                                                        : null,
                                                      bonus_component_received_qty: enabled
                                                        ? qty *
                                                          Number(
                                                            selectedBonusRelation.quantity ||
                                                              1,
                                                          )
                                                        : 0,
                                                      bonus_component_cost_amount: enabled
                                                        ? Number(
                                                            current.bonus_component_cost_amount ||
                                                              selectedBonusRelation.default_cost_amount ||
                                                              0,
                                                          )
                                                        : 0,
                                                      bonus_component_qty_manual: false,
                                                    };
                                                  })
                                                }
                                                className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded-xl px-3 text-[10px] font-black transition ${
                                                  item.bonus_include_component
                                                    ? "bg-amber-400 text-[rgb(var(--btp-primary-foreground))]"
                                                    : "border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))]"
                                                }`}
                                              >
                                                {item.bonus_include_component
                                                  ? "Component Aktif"
                                                  : "Aktifkan Component"}
                                              </button>
                                            </div>

                                            {item.bonus_include_component && (
                                              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                                                <Field label="Component Bonus">
                                                  <input
                                                    value={
                                                      selectedBonusComponentProduct?.name ||
                                                      "Komponen bonus"
                                                    }
                                                    readOnly
                                                    className="input-dark"
                                                  />
                                                </Field>

                                                <Field label="Qty Component">
                                                  <input
                                                    type="number"
                                                    min="1"
                                                    step="1"
                                                    value={
                                                      item.bonus_component_received_qty
                                                    }
                                                    onChange={(event) =>
                                                      setItem(index, (current) => ({
                                                        ...current,
                                                        bonus_component_received_qty:
                                                          Number(event.target.value),
                                                        bonus_component_qty_manual: true,
                                                      }))
                                                    }
                                                    className="input-dark"
                                                  />
                                                </Field>

                                                <Field label="Modal / Component">
                                                  <MoneyInput
                                                    value={
                                                      item.bonus_component_cost_amount
                                                    }
                                                    onChange={(value) =>
                                                      setItem(index, (current) => ({
                                                        ...current,
                                                        bonus_component_cost_amount:
                                                          value,
                                                      }))
                                                    }
                                                  />
                                                </Field>
                                              </div>
                                            )}
                                          </div>
                                        )}
                                    </div>
                                  )}

                                  {item.bonus_mode !== "NONE" && (
                                    <p className="mt-2 text-[10px] font-bold btp-warning-readable-text/70">
                                      {getBonusDescription(item, products)}
                                      {selectedBonusProduct
                                        ? ` · Modal referensi produk ${formatRupiah(
                                            getProductCostPerPurchaseUnit(
                                              selectedBonusProduct,
                                            ),
                                          )} / ${getPurchaseUnitName(
                                            selectedBonusProduct,
                                          )}`
                                        : ""}
                                    </p>
                                  )}
                                </div>

                                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={item.update_selling_prices}
                                    onClick={() =>
                                      setItem(index, (current) => ({
                                        ...current,
                                        update_selling_prices:
                                          !current.update_selling_prices,
                                      }))
                                    }
                                    className={`group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all duration-200 ${
                                      item.update_selling_prices
                                        ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] shadow-[0_0_20px_rgba(34,211,238,0.05)]"
                                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                                    }`}
                                  >
                                    <span className="min-w-0">
                                      <span
                                        className={`block text-xs font-black transition-colors ${
                                          item.update_selling_prices
                                            ? "text-[rgb(var(--btp-primary))]"
                                            : "text-[rgb(var(--btp-text-muted))]"
                                        }`}
                                      >
                                        Perbarui harga jual
                                      </span>

                                      <span className="mt-1 block text-[10px] leading-5 text-[rgb(var(--btp-text-muted))]">
                                        Aktifkan jika modal supplier berubah.
                                      </span>
                                    </span>

                                    <span className="flex shrink-0 items-center gap-2.5">
                                      <span
                                        className={`text-[9px] font-black uppercase tracking-[0.12em] transition-colors ${
                                          item.update_selling_prices
                                            ? "text-[rgb(var(--btp-primary))]"
                                            : "text-[rgb(var(--btp-text-soft))]"
                                        }`}
                                      >
                                        {item.update_selling_prices
                                          ? "Aktif"
                                          : "Nonaktif"}
                                      </span>

                                      <span
                                        className={`relative h-7 w-12 rounded-full border transition-all duration-200 ${
                                          item.update_selling_prices
                                            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                                            : "border-[rgb(var(--btp-border))] bg-slate-800"
                                        }`}
                                      >
                                        <span
                                          className={`absolute top-1 h-5 w-5 rounded-full shadow-md transition-all duration-200 ${
                                            item.update_selling_prices
                                              ? "left-6 bg-slate-950"
                                              : "left-1 bg-slate-400"
                                          }`}
                                        />
                                      </span>
                                    </span>
                                  </button>

                                  {item.update_selling_prices && (
                                    <div className="mt-3 space-y-3">
                                      {item.unit_prices.length === 0 ? (
                                        <p className="text-xs font-bold btp-warning-readable-text">
                                          Produk ini belum memiliki satuan jual aktif.
                                        </p>
                                      ) : (
                                        item.unit_prices.map((unitPrice) => {
                                          const unitHpp = getPricingHppForUnit(
                                            item,
                                            unitPrice.conversion_qty,
                                          );
                                          const generalMargin =
                                            Number(unitPrice.selling_price || 0) -
                                            unitHpp;
                                          const customerSellingPrice =
                                            Number(unitPrice.customer_price || 0) > 0
                                              ? Number(unitPrice.customer_price)
                                              : Number(unitPrice.selling_price || 0);
                                          const customerMargin =
                                            customerSellingPrice - unitHpp;

                                          return (
                                            <div
                                              key={unitPrice.product_unit_id}
                                              className="grid gap-3 border-l-2 border-[rgb(var(--btp-border))] pl-3 md:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)]"
                                            >
                                              <div className="py-1">
                                                <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                                  {unitPrice.unit_name}
                                                </p>
                                                <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-muted))]">
                                                  HPP {formatRupiah(unitHpp)}
                                                </p>
                                              </div>

                                              <Field label="Harga Konsumen">
                                                <MoneyInput
                                                  value={unitPrice.selling_price}
                                                  onChange={(value) =>
                                                    setItem(index, (current) => ({
                                                      ...current,
                                                      unit_prices: current.unit_prices.map(
                                                        (unit) =>
                                                          unit.product_unit_id ===
                                                          unitPrice.product_unit_id
                                                            ? {
                                                                ...unit,
                                                                selling_price: value,
                                                              }
                                                            : unit,
                                                      ),
                                                    }))
                                                  }
                                                />
                                                <p
                                                  className={`mt-1 text-[10px] font-bold ${
                                                    generalMargin >= 0
                                                      ? "btp-success-readable-text/70"
                                                      : "report-danger-text"
                                                  }`}
                                                >
                                                  Margin {formatRupiah(generalMargin)}
                                                </p>
                                              </Field>

                                              <Field label="Harga Langganan">
                                                <MoneyInput
                                                  value={unitPrice.customer_price}
                                                  onChange={(value) =>
                                                    setItem(index, (current) => ({
                                                      ...current,
                                                      unit_prices: current.unit_prices.map(
                                                        (unit) =>
                                                          unit.product_unit_id ===
                                                          unitPrice.product_unit_id
                                                            ? {
                                                                ...unit,
                                                                customer_price: value,
                                                              }
                                                            : unit,
                                                      ),
                                                    }))
                                                  }
                                                />
                                                <p
                                                  className={`mt-1 text-[10px] font-bold ${
                                                    customerMargin >= 0
                                                      ? "text-[rgb(var(--btp-primary))]/70"
                                                      : "report-danger-text"
                                                  }`}
                                                >
                                                  {Number(unitPrice.customer_price || 0) > 0
                                                    ? `Margin ${formatRupiah(customerMargin)}`
                                                    : "0 = ikut harga konsumen"}
                                                </p>
                                              </Field>
                                            </div>
                                          );
                                        })
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
            <div className="studio-proc-add-row">
              <button type="button" className="studio-proc-summary-link" onClick={() => document.getElementById("studio-purchase-summary")?.scrollIntoView({ block: "start" })}>Ke ringkasan pembayaran</button>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3.5 py-2.5 text-xs font-black text-[rgb(var(--btp-primary))] transition hover:bg-[rgb(var(--btp-primary-soft))]"
              >
                <Plus className="h-4 w-4" />
                Tambah Item
              </button>
            </div>
          </section>

        </div>

        <aside id="studio-purchase-summary" aria-label="Ringkasan pembayaran pembelian" className="live6-purchase-summary bqfo-proc-purchase-summary min-w-0 border-t border-[rgb(var(--btp-border))] pt-6 xl:sticky xl:top-3.5 xl:border-l xl:border-t-0 xl:pl-7 xl:pt-0">
          <SectionTitle
            icon={<ReceiptText className="h-4 w-4" />}
            title="Ringkasan"
            description={`${
              items.filter((item) => item.product_id).length
            } item utama`}
          />

          <div className="mt-6 border-b border-[rgb(var(--btp-border))] pb-3">
            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
              Total Nota Supplier
            </p>
            <p className="number-display mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">
              {formatRupiah(totalInvoice)}
            </p>
          </div>

          <details className="live6-purchase-breakdown" open>
            <summary>Rincian komponen &amp; bonus <span aria-hidden="true">⌄</span></summary>
          <div className="space-y-3 border-b border-[rgb(var(--btp-border))] py-5">
            <SummaryRow
              label="Modal komponen"
              value={formatRupiah(totalComponentValue)}
              accent="cyan"
            />
            <SummaryRow
              label="Komponen masuk"
              value={`${formatNumber(componentQtyTotal)} PCS`}
            />
            <SummaryRow
              label="Unit bonus masuk"
              value={`${formatNumber(bonusQtyTotal)} UNIT`}
            />
            <SummaryRow
              label="Alokasi bonus lain"
              value={formatRupiah(differentBonusValue)}
            />
          </div>
          </details>

          <div className="border-b border-[rgb(var(--btp-border))] py-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  PPN Supplier
                </p>
                <p className="mt-1 text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  Sesuaikan dengan angka yang tertulis pada nota supplier.
                </p>
              </div>
              <ReceiptText className="h-4 w-4 text-[rgb(var(--btp-primary))]" />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {([
                ["NONE", "Tanpa PPN"],
                ["EXCLUSIVE", "PPN Ditambah"],
                ["INCLUSIVE", "Sudah Termasuk"],
                ["MANUAL", "Manual Nota"],
              ] as Array<[PurchaseTaxMode, string]>).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTaxMode(value)}
                  className={`rounded-xl border px-2.5 py-2 text-[10px] font-black transition ${
                    taxMode === value
                      ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"
                      : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {taxMode !== "NONE" && (
              <div className="mt-4 space-y-3">
                {taxMode !== "MANUAL" && (
                  <div>
                    <label className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                      Tarif PPN (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={taxRate}
                      onChange={(event) => setTaxRate(Number(event.target.value || 0))}
                      className="input-dark mt-2"
                    />
                  </div>
                )}

                {taxMode === "MANUAL" && (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                    <div>
                      <label className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        DPP Sesuai Nota
                      </label>
                      <div className="mt-2">
                        <MoneyInput
                          value={manualTaxBaseAmount}
                          onChange={setManualTaxBaseAmount}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Nominal PPN
                      </label>
                      <div className="mt-2">
                        <MoneyInput
                          value={manualTaxAmount}
                          onChange={setManualTaxAmount}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                    Penyesuaian Pembulatan
                  </label>
                  <div className="mt-2">
                    <MoneyInput
                      value={roundingAdjustment}
                      onChange={setRoundingAdjustment}
                    />
                  </div>
                  <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    Boleh negatif atau positif agar total sama persis dengan nota.
                  </p>
                </div>

                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                    Perlakuan PPN ke HPP
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() => setTaxCostMode("EXCLUDE_FROM_HPP")}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        taxCostMode === "EXCLUDE_FROM_HPP"
                          ? "border-emerald-400/30 bg-emerald-500/[0.10]"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]"
                      }`}
                    >
                      <span className="block text-[10px] font-black text-[rgb(var(--btp-text))]">
                        Pisahkan dari HPP
                      </span>
                      <span className="mt-1 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Batch memakai nilai barang tanpa PPN.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaxCostMode("CAPITALIZE_TO_HPP")}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        taxCostMode === "CAPITALIZE_TO_HPP"
                          ? "border-amber-400/30 bg-amber-500/[0.10]"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]"
                      }`}
                    >
                      <span className="block text-[10px] font-black text-[rgb(var(--btp-text))]">
                        Masukkan ke HPP
                      </span>
                      <span className="mt-1 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        PPN dialokasikan proporsional ke batch persediaan.
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 space-y-2.5 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-3">
              <SummaryRow label="Subtotal item" value={formatRupiah(totalPurchase)} />
              <SummaryRow label="DPP" value={formatRupiah(taxSummary.taxBaseAmount)} />
              <SummaryRow
                label={`PPN${taxMode !== "NONE" && taxMode !== "MANUAL" ? ` (${formatNumber(taxRate)}%)` : ""}`}
                value={formatRupiah(taxSummary.taxAmount)}
                accent="cyan"
              />
              <SummaryRow
                label="Pembulatan"
                value={formatRupiah(roundingAdjustment)}
              />
              <SummaryRow
                label="Nilai masuk HPP"
                value={formatRupiah(taxSummary.inventoryCostTotal)}
              />
            </div>
          </div>

          <div className="border-b border-[rgb(var(--btp-border))] py-5">
            <label className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
              <CircleDollarSign className="h-3.5 w-3.5" />
              Dibayar Sekarang
            </label>

            <div className="purchase-money-input mt-3 flex items-center rounded-xl border px-3 py-2 transition focus-within:border-[rgb(var(--btp-primary-border))] focus-within:ring-2 focus-within:ring-[rgb(var(--btp-primary-soft))]">
              <span className="mr-2 text-sm font-black text-[rgb(var(--btp-text-soft))]">Rp</span>
              <input
                type="text"
                inputMode="numeric"
                disabled={purchaseType === "CASH"}
                value={formatNumberInput(finalPaidAmount)}
                onChange={(event) =>
                  setPaidAmount(parseNumberInput(event.target.value))
                }
                className="min-w-0 flex-1 bg-transparent text-right text-xl font-black text-[rgb(var(--btp-text))] outline-none disabled:opacity-60"
                placeholder="0"
              />
            </div>

            {paymentRequired && (
              <div className="mt-4 space-y-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Metode Pembayaran
                  </p>

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPurchasePaymentMethod("CASH")}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                        purchasePaymentMethod === "CASH"
                          ? "border-emerald-400/30 bg-emerald-500/[0.12] btp-success-readable-text"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                      }`}
                    >
                      Cash
                    </button>

                    <button
                      type="button"
                      onClick={() => setPurchasePaymentMethod("TRANSFER")}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                        purchasePaymentMethod === "TRANSFER"
                          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                      }`}
                    >
                      Transfer
                    </button>
                  </div>
                </div>

                {purchasePaymentMethod === "CASH" && (
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Sumber Cash
                    </p>

                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCashSource("CASH_STORAGE")}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          cashSource === "CASH_STORAGE"
                            ? "border-emerald-400/30 bg-emerald-500/[0.12]"
                            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:bg-[rgb(var(--btp-surface-2)/0.70)]"
                        }`}
                      >
                        <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                          Kas Simpanan
                        </span>
                        <span className="mt-1 block text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Default pembelian
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCashSource("CASH_DRAWER")}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          cashSource === "CASH_DRAWER"
                            ? "border-amber-400/30 bg-amber-500/[0.12]"
                            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:bg-[rgb(var(--btp-surface-2)/0.70)]"
                        }`}
                      >
                        <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                          Kas Laci
                        </span>
                        <span className="mt-1 block text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Wajib kas harian open
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {purchasePaymentMethod === "TRANSFER" && (
                  <div className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-2.5">
                    <p className="text-[10px] font-bold leading-5 text-[rgb(var(--btp-primary))]">
                      Pembayaran akan dicatat dari Rekening Usaha.
                    </p>
                  </div>
                )}

                <p className="text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  Sumber terpilih: {selectedPaymentSourceLabel}
                </p>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-3 text-xs font-bold">
              <span className="text-[rgb(var(--btp-text-muted))]">Sisa Hutang</span>
              <span
                className={
                  remainingPurchaseAmount > 0
                    ? "report-danger-text"
                    : "btp-success-readable-text"
                }
              >
                {formatRupiah(remainingPurchaseAmount)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 py-3 text-sm font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving
              ? "Menyimpan..."
              : isEditMode
                ? "Update Pembelian"
                : "Simpan Pembelian"}
          </button>

          <p className="mt-3 text-center text-[10px] leading-5 text-[rgb(var(--btp-text-soft))]">
            Produk utama, bonus, dan komponen masuk ke batch terpisah. HPP
            bonus dibulatkan ke rupiah tanpa mengubah total invoice.
          </p>
        </aside>
      </div>

      <style>{`
        .purchase-page button:not(:disabled),
        .purchase-page [role="button"]:not([aria-disabled="true"]),
        .purchase-page label:has(input[type="checkbox"]) {
          cursor: pointer;
        }

        .purchase-page button:disabled,
        .purchase-page [aria-disabled="true"] {
          cursor: not-allowed;
        }

        .input-dark {
          width: 100%;
          min-height: 46px;
          border-radius: 0.75rem;
          border: 1px solid rgb(var(--btp-border));
          background:
            linear-gradient(180deg, rgb(var(--btp-card) / 0.92), rgb(var(--btp-surface-2) / 0.72));
          padding: 0.7rem 0.85rem;
          color: rgb(var(--btp-text));
          font-size: 0.8125rem;
          font-weight: 700;
          outline: none;
          transition: border-color 160ms ease, background 160ms ease, box-shadow 160ms ease;
        }

        :root[data-theme="light"] .purchase-page .input-dark {
          background:
            linear-gradient(180deg, rgb(255 255 255 / 0.92), rgb(235 240 245 / 0.94));
          color: rgb(15 23 42);
          box-shadow: 0 1px 0 rgb(255 255 255 / 0.58) inset;
        }

        .purchase-page .purchase-discount-percent-input {
          padding-right: 3.25rem !important;
          text-align: right;
        }

        .purchase-page .purchase-item-table,
        .purchase-page .purchase-item-table-scroll {
          overflow-y: visible !important;
        }

        .purchase-page .purchase-item-table .input-dark,
        .purchase-page .purchase-item-table .purchase-money-input {
          min-height: 2.5rem;
        }

        .input-dark:focus {
          border-color: rgb(var(--btp-primary-border));
          background: rgb(var(--btp-primary-soft));
          box-shadow: 0 0 0 3px rgb(var(--btp-primary-soft));
        }

        .input-dark::placeholder {
          color: rgb(var(--btp-text-soft));
        }

        .input-dark option {
          background: rgb(var(--btp-card));
          color: rgb(var(--btp-text));
        }

        :root[data-theme="light"] .purchase-page .input-dark option {
          background: rgb(255 255 255);
          color: rgb(15 23 42);
        }
      `}</style>
    </main>
  );
}

function SectionTitle({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
        {icon}
      </div>
      <div className="min-w-0">
        <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">{title}</h2>
        <p className="truncate text-xs text-[rgb(var(--btp-text-muted))]">{description}</p>
      </div>
    </div>
  );
}

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.09em] text-[rgb(var(--btp-text-soft))]">
        {icon}
        {label}
      </span>
      {children}
    </label>
  );
}

/*
 * Purchase input opacity fix v2:
 * Money inputs and inline .input-dark use solid theme-aware surfaces.
 */
function MoneyInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="purchase-money-input flex min-h-[46px] items-center rounded-xl border px-3 transition focus-within:border-[rgb(var(--btp-primary-border))] focus-within:ring-2 focus-within:ring-[rgb(var(--btp-primary-soft))]">
      <span className="mr-2 text-xs font-black text-[rgb(var(--btp-text-soft))]">Rp</span>
      <input
        type="text"
        inputMode="numeric"
        value={formatNumberInput(Number(value || 0))}
        onChange={(event) => onChange(parseNumberInput(event.target.value))}
        className="min-w-0 flex-1 bg-transparent text-right text-sm font-black text-[rgb(var(--btp-text))] outline-none"
        placeholder="0"
      />
    </div>
  );
}

function CompactValue({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "cyan" | "violet" | "rose";
}) {
  const toneClass =
    tone === "cyan"
      ? "text-[rgb(var(--btp-primary))]"
      : tone === "violet"
        ? "btp-customer-price-text"
        : "report-danger-text";

  return (
    <div className="rounded-xl border border-[rgb(var(--btp-border))] purchase-soft-panel px-3 py-2.5">
      <p className="text-[9px] font-black uppercase tracking-[0.09em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className={`number-display mt-1 text-sm font-black ${toneClass}`}>
        {value}
      </p>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "cyan";
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-[rgb(var(--btp-text-muted))]">{label}</span>
      <span
        className={`number-display text-right font-black ${
          accent === "cyan" ? "text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-muted))]"
        }`}
      >
        {value}
      </span>
    </div>
  );
}