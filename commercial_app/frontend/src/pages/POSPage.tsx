import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Search,
  Plus,
  Minus,
  Check,
  Trash2,
  Printer,
  User,
  X,
  Banknote,
  CreditCard,
  SmartphoneNfcIcon,
  QrCode,
  Calendar,
  Box,
  Info,
  ChevronDown,
  ReceiptText,
  UserPlus,
  DollarSign,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { id } from "date-fns/locale";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";

import SearchableSelect from "../components/ui/SearchableSelect";
import CommercialReceiptOrderModal from "../components/CommercialReceiptOrderModal";
import {
  canonicalReceiptSignature,
  getStoredCanonicalReceiptLines,
  isCanonicalReceiptDraftCurrent,
  type CanonicalReceiptLine,
  type CanonicalReceiptDraft,
} from "../utils/commercialReceiptPresentation";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./pos-focus.css";
import "./studio-pos.css";
import QuarantineDispositionFields, {
  getStockDestination,
  requiresCustomerComplaint,
  type ItemConditionCode,
  type ReturnReasonCode,
} from "../components/QuarantineDispositionFields";
import api from '../api/api';
import {
  getOrCreateSaleRequestKey,
  clearSaleRequestKey,
} from "../utils/saleIdempotency";
import ReceiptPrint from '../components/ReceiptPrint';
import { useAuthStore } from '../store/authStore';

/*
 * POSPage Electron print preview fix v21:
 * - Reconfirmed: no automatic print. Preview modal is the print preview for Electron.
 *
 * POSPage Electron print preview fix v20:
 * - Receipt no longer auto-calls window.print after transaction.
 * - A visible preview modal is shown first, then user clicks Print Sekarang.
 * - Print CSS scopes printing to the receipt preview area.
 *
 * POSPage compact category chips fix v19:
 * - Category filter chips are smaller and remain horizontally scrollable.
 * - New categories appear automatically when they have active sellable products.
 *
 * POSPage product name readability fix v18:
 * - Product card names wrap naturally instead of being cut with line-clamp.
 * - Cards can grow vertically without adding horizontal scroll.
 * - Full product name is also available through the title tooltip.
 *
 * POSPage product card price size fix v17:
 * - Product card selling price is smaller so long prices stay neat.
 * - POS sale/cart logic unchanged.
 *
 * POSPage manual theme cleanup v1:
 * - Main POS panes/cards now use theme-aware surfaces.
 * - Primary actions/selected states use current accent color.
 * - Business semantic colors stay green/red/amber.
 *
 * POSPage theme cleanup note:
 * - Keep cashier/business logic unchanged.
 * - Neutral surfaces follow Industrial White Light / Dark Premium.
 * - Accent is only for primary actions, active selection, focus, and highlight.
 * - Semantic status colors remain meaningful.
 */


type StorePrintSetting = {
  store_name: string;
  store_address: string;
  store_phone: string;
  store_logo_url: string;
  invoice_footer: string;
};

const DEFAULT_STORE_PRINT_SETTING: StorePrintSetting = {
  store_name: "",
  store_address: "",
  store_phone: "",
  store_logo_url: "",
  invoice_footer: "",
};

function normalizePrintStoreSetting(
  value?: Partial<StorePrintSetting> | null,
): StorePrintSetting {
  return {
    store_name: String(value?.store_name || "").trim(),
    store_address: String(value?.store_address || "").trim(),
    store_phone: String(value?.store_phone || "").trim(),
    store_logo_url: String(
      value?.store_logo_url ||
        (value as { store_logo?: string | null })?.store_logo ||
        (value as { logo_url?: string | null })?.logo_url ||
        (value as { logo?: string | null })?.logo ||
        "",
    ).trim(),
    invoice_footer: String(value?.invoice_footer || "").trim(),
  };
}

function getLocalPrintStoreSetting() {
  if (typeof window === "undefined") {
    return DEFAULT_STORE_PRINT_SETTING;
  }

  try {
    const saved = window.localStorage.getItem("receipt_settings");
    if (!saved) return DEFAULT_STORE_PRINT_SETTING;

    return normalizePrintStoreSetting(JSON.parse(saved));
  } catch {
    return DEFAULT_STORE_PRINT_SETTING;
  }
}

function getCurrentPrintStoreSetting(
  storeSetting: StorePrintSetting,
): StorePrintSetting {
  const localSetting = getLocalPrintStoreSetting();

  return normalizePrintStoreSetting({
    store_name: localSetting.store_name || storeSetting.store_name,
    store_address: localSetting.store_address || storeSetting.store_address,
    store_phone: localSetting.store_phone || storeSetting.store_phone,
    store_logo_url:
      localSetting.store_logo_url || storeSetting.store_logo_url,
    invoice_footer:
      localSetting.invoice_footer || storeSetting.invoice_footer,
  });
}



type PrintProfile = {
  id?: number;
  name?: string;
  printer_type?: string;
  paper_width_mm?: number | string | null;
  paper_height_mm?: number | string | null;
  template?: string;
  show_logo?: boolean;
  logo_mode?: string;
  logo_size?: string;
  font_family?: string;
  font_size_pt?: number | string | null;
  line_height?: number | string | null;
  margin_top_mm?: number | string | null;
  margin_right_mm?: number | string | null;
  margin_bottom_mm?: number | string | null;
  margin_left_mm?: number | string | null;
};

const DEFAULT_PRINT_PROFILE: PrintProfile = {
  name: "Epson TM-U220IIB 76mm",
  printer_type: "NCR_DOT_MATRIX",
  paper_width_mm: 76,
  paper_height_mm: 80,
  template: "NCR_COMPACT",
  show_logo: true,
  logo_mode: "IMAGE_MONOCHROME",
  logo_size: "LARGE",
  font_family: "MONOSPACE",
  font_size_pt: 8.7,
  line_height: 1.12,
  margin_top_mm: 1.5,
  margin_right_mm: 7,
  margin_bottom_mm: 10,
  margin_left_mm: 7,
};

function normalizePrintProfile(value?: Partial<PrintProfile> | null): PrintProfile {
  return {
    ...DEFAULT_PRINT_PROFILE,
    ...(value || {}),
    paper_width_mm: Number(value?.paper_width_mm || DEFAULT_PRINT_PROFILE.paper_width_mm),
    paper_height_mm:
      value?.paper_height_mm === null || value?.paper_height_mm === undefined || value?.paper_height_mm === ""
        ? null
        : Number(value?.paper_height_mm || DEFAULT_PRINT_PROFILE.paper_height_mm),
    show_logo: value?.show_logo !== false,
    font_size_pt: Number(value?.font_size_pt || DEFAULT_PRINT_PROFILE.font_size_pt),
    line_height: Number(value?.line_height || DEFAULT_PRINT_PROFILE.line_height),
    margin_top_mm: Number(value?.margin_top_mm ?? DEFAULT_PRINT_PROFILE.margin_top_mm),
    margin_right_mm: Number(value?.margin_right_mm ?? DEFAULT_PRINT_PROFILE.margin_right_mm),
    margin_bottom_mm: Number(value?.margin_bottom_mm ?? DEFAULT_PRINT_PROFILE.margin_bottom_mm),
    margin_left_mm: Number(value?.margin_left_mm ?? DEFAULT_PRINT_PROFILE.margin_left_mm),
  };
}

function getLocalPrintProfile() {
  if (typeof window === "undefined") return DEFAULT_PRINT_PROFILE;

  try {
    const saved = window.localStorage.getItem("default_printer_profile");
    if (!saved) return DEFAULT_PRINT_PROFILE;
    return normalizePrintProfile(JSON.parse(saved));
  } catch {
    return DEFAULT_PRINT_PROFILE;
  }
}

function getPrintProfileCssVariables(profile: PrintProfile): CSSProperties {
  const normalized = normalizePrintProfile(profile);
  const paperWidth = Math.max(Number(normalized.paper_width_mm || 76), 48);
  const marginLeft = Math.max(Number(normalized.margin_left_mm ?? 0), 0);
  const marginRight = Math.max(Number(normalized.margin_right_mm ?? 0), 0);
  const marginTop = Math.max(Number(normalized.margin_top_mm ?? 0), 0);
  const marginBottom = Math.max(Number(normalized.margin_bottom_mm ?? 0), 0);
  const contentWidth = Math.max(paperWidth - marginLeft - marginRight, 42);
  const logoSize =
    normalized.logo_size === "LARGE"
      ? 19
      : normalized.logo_size === "MEDIUM"
        ? 15
        : 12;

  return {
    "--ncr-profile-paper-width": `${paperWidth}mm`,
    "--ncr-profile-content-width": `${contentWidth}mm`,
    "--ncr-profile-margin-top": `${marginTop}mm`,
    "--ncr-profile-margin-right": `${marginRight}mm`,
    "--ncr-profile-margin-bottom": `${marginBottom}mm`,
    "--ncr-profile-margin-left": `${marginLeft}mm`,
    "--ncr-profile-font-size": `${Number(normalized.font_size_pt || 8.7)}pt`,
    "--ncr-profile-line-height": String(Number(normalized.line_height || 1.12)),
    "--ncr-profile-logo-size": `${logoSize}mm`,
  } as CSSProperties;
}
function getApiAssetBaseUrl() {
  const apiBaseUrl = String(api.defaults.baseURL || "").trim();

  if (!apiBaseUrl) return "";

  return apiBaseUrl
    .replace(/\/api\/?$/i, "")
    .replace(/\/+$/, "");
}

function resolvePrintLogoUrl(value?: string | null) {
  const logoUrl = String(value || "").trim();

  if (!logoUrl) return "";

  if (/^(data:|blob:|https?:\/\/|file:\/\/)/i.test(logoUrl)) {
    return logoUrl;
  }

  const baseUrl = getApiAssetBaseUrl();

  if (!baseUrl) return logoUrl;

  if (logoUrl.startsWith("/")) {
    return `${baseUrl}${logoUrl}`;
  }

  return `${baseUrl}/${logoUrl.replace(/^\/+/, "")}`;
}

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
  is_active: boolean;
  component_product?: Product | null;
};

/*
 * POSPage modal overlay topbar fix:
 * Modal/backdrop seperti pilih satuan konversi harus berada di atas
 * MainLayout topbar/header, jadi gunakan btp-modal-overlay + z-[2147483000].
 */

type Product = {
  id: number;
  sku: string;
  name: string;
  item_type?: "STOCK" | "SERVICE" | string | null;
  track_stock?: boolean | null;
  allow_custom_price?: boolean | null;
  stock: string | number;
  selling_price: string | number;
  pump_type?: string | null;
  customer_price?: string | number | null;
  category_id?: number | null;
  categories?: {
    id: number;
    name: string;
  } | null;
  retail_price?: string | number | null;
  cost_price?: string | number;
  active_batch_cost?: number | null;
  base_unit: string;
  stock_display_unit?: string | null;
  product_units: ProductUnit[];
  parent_components?: ProductComponentRelation[];
  is_thr_eligible?: boolean;
  thr_amount_per_unit?: string | number | null;
  reward_source?: string | null;
  is_active?: boolean;
};

type Customer = {
  id: number;
  customer_name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  totalDebt?: number;
  unpaidInvoices?: number;
};

type CartItem = {
  product_id: number;
  name: string;
  unit_name: string;
  qty: number;
  unit_price: number;
  discount: number;
  is_markup?: boolean;
  markup_amount?: number;
  group_name?: string | null;
  package_price?: number | null;
  package_is_markup?: boolean;
  package_markup_amount?: number;
  allocated_package_price?: number | null;

  include_component?: boolean;
  product_component_id?: number | null;
  component_product_id?: number | null;
  component_name?: string | null;
  component_quantity?: number;
  component_stock?: number;
  component_optional_on_sale?: boolean;
  item_type?: "STOCK" | "SERVICE";
  track_stock?: boolean;
  allow_custom_price?: boolean;
  price_source?: "BASE" | "CUSTOMER" | "HISTORY" | "MANUAL";
};

type CustomerSpecificPrice = {
  product_id: number;
  product_unit_id: number;
  unit_name: string;
  unit_price: number;
};

type CustomerRecentPrice = {
  product_id: number;
  product_unit_id: number;
  unit_name: string;
  unit_price: number;
  sale_date: string | null;
  invoice_number: string;
};

type CustomerPriceQuote = {
  cart_index: number;
  has_saved_price: boolean;
  has_historical_price?: boolean;
  cost_status: "NO_PROFILE" | "STOCK_UNAVAILABLE" | "NO_REFERENCE" | "CHANGED" | "SAME";
  cost_changed: boolean;
  price_below_hpp: boolean;
  previous_hpp?: number | null;
  current_hpp?: number | null;
  saved_unit_price?: number | null;
};

type LastReceipt = {
  storeName?: string;
  storeAddress?: string;
  storePhone?: string;
  storeLogoUrl?: string;
  footer?: string;
  invoiceNumber: string;
  date: string;
  dueDate?: string | null;
  cashierName: string;
  customerName: string;
  paymentMethod: string;
  items: {
    id: number;
    name: string;
    qty: number;
    price: number;
    discount?: number;
    subtotal: number;
    group_name?: string | null;
    show_qty?: boolean;
    item_type?: "PRODUCT" | "SERVICE" | "MANUAL";
  }[];
  transactionType?: string;
  total: number;
  subtotal: number;
  discount: number;
  paidAmount: number;
  changeAmount: number;
  paymentBreakdown?: {
    payment_method: string;
    amount: number;
  }[];
  remainingAmount?: number;
  paymentStatus?: string;
};

type PrintableSaleItem = {
  id?: number | string | null;
  product_id?: number | string | null;
  product_unit_id?: number | string | null;
  qty?: number | string | null;
  unit_price?: number | string | null;
  discount?: number | string | null;
  total_price?: number | string | null;
  group_name?: string | null;
  item_role?: string | null;
  name?: string | null;
  unit_name?: string | null;
  products?: {
    name?: string | null;
    product_name?: string | null;
  } | null;
  product?: {
    name?: string | null;
    product_name?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
};

type PrintableSalePayment = {
  id?: number | string | null;
  payment_method?: string | null;
  payment_amount?: number | string | null;
};

type PrintableSalePrintItem = {
  id?: number | string | null;
  source_sale_item_id?: number | string | null;
  source_type?: string | null;
  product_id?: number | string | null;
  product_unit_id?: number | string | null;
  name_snapshot?: string | null;
  unit_name_snapshot?: string | null;
  qty?: number | string | null;
  unit_price?: number | string | null;
  total_price?: number | string | null;
  item_type_snapshot?: string | null;
  show_qty?: boolean | null;
  charge_mode?: "ACTUAL" | "DISPLAY_ONLY" | "PASS_THROUGH" | string | null;
  is_active?: boolean | null;
  sort_order?: number | string | null;
};

type PrintableSale = {
  id?: number | string | null;
  invoice_number?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  customer_name?: string | null;
  payment_method?: string | null;
  transaction_type?: string | null;
  payment_status?: string | null;
  subtotal?: number | string | null;
  discount?: number | string | null;
  grand_total?: number | string | null;
  pass_through_total?: number | string | null;
  paid_amount?: number | string | null;
  change_amount?: number | string | null;
  remaining_amount?: number | string | null;
  sale_items?: PrintableSaleItem[];
  sale_print_items?: PrintableSalePrintItem[];
  customer_payments?: PrintableSalePayment[];
  users?: {
    name?: string | null;
    username?: string | null;
  } | null;
  customers?: {
    customer_name?: string | null;
  } | null;
};

type ThrPayloadAllocation = {
  customer_id: number;
  amount: number;
  notes?: string | null;
};

type ThrPackagePayloadEntry = {
  label: string;
  amount: number;
  allocations: ThrPayloadAllocation[];
  notes?: string | null;
};

type ProfitGuardLine = {
  product_id: number;
  product_name: string;
  status: "SAFE" | "REVIEW" | "LOSS";
  rule_label: string;
  revenue?: number;
  fifo_cost?: number;
  profit?: number;
  margin_percent?: number;
  minimum_profit?: number;
  shortfall?: number;
};

type ProfitGuardResult = {
  status: "SAFE" | "REVIEW" | "BLOCKED";
  requires_owner_approval: boolean;
  total_revenue?: number;
  total_fifo_cost?: number;
  total_profit?: number;
  margin_percent?: number;
  minimum_profit?: number;
  total_shortfall?: number;
  lines?: ProfitGuardLine[];
  violating_items?: Array<{
    product_id: number;
    product_name: string;
    rule_label: string;
    status: "REVIEW" | "LOSS";
  }>;
};

type PendingSalePayload = {
  customer_id: number | null;
  due_date: string | null | undefined;
  customer_name: string;
  payment_mode: "PAID" | "SPLIT" | "DP" | "DEBT";
  payments: {
    payment_method: string;
    amount: number;
  }[];
  payment_method: string;
  paid_amount: number;
  thr_product_funding_source: ThrFundingSource;
  discount: number;
  items: {
    product_id: number;
    unit_name: string;
    qty: number;
    unit_price: number;
    discount: number;
    group_name: string | null;
    include_component: boolean;
    product_component_id: number | null;
  }[];
  thr_product_allocations?: ThrPayloadAllocation[];
  disable_product_thr?: boolean;
  product_thr_disable_reason?: string | null;
  thr_package_entries?: ThrPackagePayloadEntry[];
  receipt_order?: string[];
  receipt_quote_fingerprint?: string;
  profit_guard_override?: boolean;
};

type CommercialReceiptQuoteResponse = {
  lines: CanonicalReceiptLine[];
  quoteFingerprint: string;
  storeSubtotal: number;
  invoiceDiscount: number;
  billableTotal: number;
};

type CommercialReceiptSelection = {
  draft: CanonicalReceiptDraft;
  cartSignature: string;
  quoteFingerprint: string;
  lines: CanonicalReceiptLine[];
};

type ThrFundingSource = "STORE_PROFIT";

type PaymentType = "PAID" | "SPLIT" | "DP" | "DEBT";

type SplitPayments = {
  CASH: number;
  TRANSFER: number;
  QRIS: number;
  DEBIT: number;
};

type ThrProductAllocationDraft = {
  id: string;
  customer_id: number | null;
  customer_name: string;
  amount: number;
  notes?: string;
};

type ThrPackageAllocationDraft = {
  id: string;
  customer_id: number | null;
  customer_name: string;
  amount: number;
  notes?: string;
};

type ThrPackageDraft = {
  id: string;
  label: string;
  amount: number;
  notes: string;
  allocations: ThrPackageAllocationDraft[];
};

type HeldCartSnapshot = {
  id: string;
  label: string;
  createdAt: string;
  customerMode: "UMUM" | "LANGGANAN";
  selectedCustomerId: number | null;
  customerName: string;
  cart: CartItem[];
  invoiceDiscount: number;
  paymentMethod: string;
  paidAmount: number;
  paymentType: PaymentType;
  splitPayments: SplitPayments;
  // Legacy persisted hold fields are read only to refuse unsupported drafts.
  markupPaymentMode?: string;
  thrProductFundingSource?: string;
  dueDate: string | null;
  thrProductAllocations?: ThrProductAllocationDraft[];
  productThrDisabled?: boolean;
  productThrDisableReason?: string;
  thrPackageEntries?: ThrPackageDraft[];
  customPrintEnabled?: boolean;
  customPrintItems?: unknown[];
};

type CustomerPriceHistoryItem = {
  id: number;
  invoice_number: string;
  date: string | null;
  qty: number;
  unit_name: string;
  unit_price: number;
  total_price: number;
  discount: number;
};

type PriceHistoryModalState = {
  productId: number;
  productName: string;
  unitName: string;
  customerId: number | null;
  customerName: string;
  cartIndex: number;
};

type QuickCustomerForm = {
  customer_name: string;
  phone: string;
  address: string;
  notes: string;
};

type DebtSaleItem = {
  id: number;
  product_id: number;
  product_unit_id?: number | null;
  qty: number | string;
  unit_price: number | string;
  discount?: number | string | null;
  total_price: number | string;
  converted_qty?: number | string | null;
  item_role?: string | null;
  parent_sale_item_id?: number | null;
  products?: {
    id?: number;
    name?: string | null;
    sku?: string | null;
  } | null;
  product_units?: {
    id?: number;
    unit_name?: string | null;
    conversion_qty?: number | string | null;
  } | null;
};

type DebtAdjustmentItem = {
  id: number;
  direction?: string | null;
  qty: number | string;
  total_amount: number | string;
  products?: {
    name?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
};

type DebtAdjustment = {
  id: number;
  adjustment_type?: string | null;
  total_amount: number | string;
  notes?: string | null;
  created_at?: string | null;
  users?: {
    name?: string | null;
    username?: string | null;
  } | null;
  sale_debt_adjustment_items?: DebtAdjustmentItem[];
};

type ActiveDebtSale = {
  id: number;
  invoice_number?: string | null;
  customer_name?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  grand_total: number | string;
  paid_amount: number | string;
  remaining_amount: number | string;
  pass_through_total?: number | string | null;
  actual_payment_target?: number | string | null;
  payment_status?: string | null;
  transaction_type?: string | null;
  sale_items: DebtSaleItem[];
  sale_print_items?: PrintableSalePrintItem[];
  sale_debt_adjustments?: DebtAdjustment[];
};

type ThirdPartyReview = {
  sale_id: number;
  state: "NO_LIABILITY" | "STRUCTURE_OK" | "REVIEW_REQUIRED";
  issues: string[];
  obligations: {
    id: number; payee_name: string; service_name: string;
    balance: { billed: string; customerOutstanding: string; heldForThirdParty: string; remitted: string };
  }[];
};

function formatTitipanReviewAmount(value: string) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(value));
}

type DebtManagerAction = "NONE" | "ADD" | "RETURN" | "PASS_THROUGH";

type DebtAddItemForm = {
  productId: string;
  unitName: string;
  qty: string;
  unitPrice: string;
  discount: string;
  notes: string;
  includeComponent: boolean;
  productComponentId: string;
};

type DebtPackageDraftItem = {
  productId: number;
  productName: string;
  unitName: string;
  qty: number;
  unitPrice: number;
  discount: number;
  includeComponent: boolean;
  productComponentId: number | null;
  componentName?: string | null;
};

type DebtReturnItemForm = {
  saleItemId: string;
  qty: string;
  notes: string;
  returnReasonCode: ReturnReasonCode;
  conditionCode: ItemConditionCode;
  customerComplaint: string;
  locationNote: string;
};

type DebtPassThroughForm = {
  name: string;
  amount: number;
  notes: string;
};

const HELD_CARTS_STORAGE_KEY = "bubiq_pos_held_carts";

function cloneCartItems(items: CartItem[]) {
  return items.map((item) => ({ ...item }));
}

function getStoredHeldCarts(): HeldCartSnapshot[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(HELD_CARTS_STORAGE_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter((item): item is HeldCartSnapshot => {
      return Boolean(
        item &&
          typeof item.id === "string" &&
          Array.isArray(item.cart) &&
          item.cart.length > 0,
      );
    });
  } catch {
    return [];
  }
}

function saveStoredHeldCarts(items: HeldCartSnapshot[]) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(
      HELD_CARTS_STORAGE_KEY,
      JSON.stringify(items),
    );
  } catch {
    // Abaikan kegagalan storage agar POS tetap bisa dipakai.
  }
}

function createHeldCartId() {
  return `HOLD-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createThrDraftId() {
  return `THR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getHeldCartTotal(cartSnapshot: CartItem[], invoiceDiscount = 0) {
  const grouped = Object.values(
    cartSnapshot.reduce((acc, item, index) => {
      const key = item.group_name || `single-${index}`;

      if (!acc[key]) {
        acc[key] = {
          groupName: item.group_name || null,
          items: [],
          displayPrice:
            item.package_price && item.package_price > 0
              ? item.package_price
              : item.qty * item.unit_price - item.discount,
        };
      }

      acc[key].items.push(item);
      return acc;
    }, {} as Record<
      string,
      {
        groupName: string | null;
        items: CartItem[];
        displayPrice: number;
      }
    >),
  );

  const subtotal = grouped.reduce((sum, group) => {
    const isPackage = Boolean(group.groupName);
    const packageQty = isPackage
      ? Math.min(...group.items.map((item) => Number(item.qty || 1)))
      : 1;

    return sum + group.displayPrice * packageQty;
  }, 0);

  return Math.max(subtotal - Number(invoiceDiscount || 0), 0);
}


function isServiceProduct(product?: Product | null) {
  return Boolean(
    product &&
      (String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
        product.track_stock === false),
  );
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}


function formatShortDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatShortDateTime(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getApiErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { data?: { message?: string } } }).response;
    return response?.data?.message || fallback;
  }

  if (error instanceof Error) return error.message || fallback;

  return fallback;
}

function getDebtSaleActiveItems(sale?: ActiveDebtSale | null) {
  return (sale?.sale_items || []).filter((item) => {
    const role = String(item.item_role || "MAIN").toUpperCase();

    return role !== "COMPONENT" && Number(item.qty || 0) > 0;
  });
}

function getDebtSaleItemName(item: DebtSaleItem) {
  return item.products?.name || `Produk #${item.product_id}`;
}

function getDebtSaleItemUnit(item: DebtSaleItem) {
  return item.product_units?.unit_name || "PCS";
}

function getDebtAdjustmentTypeLabel(value?: string | null) {
  const normalized = String(value || "").toUpperCase();

  if (normalized === "ADD_ITEM") return "Tambah Item";
  if (normalized === "RETURN_ITEM") return "Batalkan Item";
  if (normalized === "EXCHANGE_ITEM") return "Tukar Item";
  if (normalized === "ADD_PASS_THROUGH") return "Tambah Jasa Titipan";
  if (normalized === "UPDATE_PASS_THROUGH") return "Ubah Jasa Titipan";
  if (normalized === "CANCEL_PASS_THROUGH") return "Batalkan Jasa Titipan";
  if (normalized === "CONVERT_TO_PASS_THROUGH") return "Ubah ke Jasa Titipan";

  return normalized || "Penyesuaian";
}

function getDebtLineTotal(item: DebtSaleItem) {
  return Number(item.total_price || 0);
}

function createDefaultDebtAddItemForm(): DebtAddItemForm {
  return {
    productId: "",
    unitName: "",
    qty: "1",
    unitPrice: "0",
    discount: "0",
    notes: "",
    includeComponent: false,
    productComponentId: "",
  };
}

function createDefaultDebtReturnItemForm(): DebtReturnItemForm {
  return {
    saleItemId: "",
    qty: "1",
    notes: "",
    returnReasonCode: "LAINNYA",
    conditionCode: "SALEABLE",
    customerComplaint: "",
    locationNote: "",
  };
}


function formatPrintDueDate(value?: Date | null) {
  if (!value) return '';

  return value.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatNumberInput(value: number) {
  if (!value) return '';

  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(value);
}

function parseNumberInput(value: string) {
  return Number(value.replace(/\D/g, '')) || 0;
}

function normalizeIntegerQtyInput(value: string) {
  return value
    .replace(",", ".")
    .split(".")[0]
    .replace(/\D/g, "");
}

function parseIntegerQtyInput(value: string) {
  return Math.max(Number(normalizeIntegerQtyInput(value) || 0), 0);
}

function capitalize(text: string) {
  return (
    text.charAt(0).toUpperCase() +
    text.slice(1).toLowerCase()
  );
}

function toNumber(value: string | number | null | undefined) {
  return Number(value || 0);
}

function normalizeReceiptPaymentMethod(value?: string | null) {
  const method = String(value || "").trim().toUpperCase();

  return method || "BAYAR";
}

function isControlBoxText(value?: string | null) {
  return /control\s*box|controlbox|ctrl\s*box/i.test(String(value || ""));
}

function isHeadTankText(value?: string | null) {
  return /\b(head|kepala)\b.*\b(tabung|filter)\b|\b(tabung|filter)\b.*\b(head|kepala)\b/i.test(
    String(value || ""),
  );
}

function getIncludedComponentShortLabel(value?: string | null) {
  if (isControlBoxText(value)) return "Control Box";
  if (isHeadTankText(value)) return "Head";
  return "";
}

function getReceiptComponentLabel(value?: string | null) {
  return getIncludedComponentShortLabel(value) || String(value || "Komponen").replace(/\s+/g, " ").trim();
}

function injectControlBoxIntoText(
  value: string,
  shouldInject: boolean,
  componentName?: string | null,
) {
  const normalized = String(value || "").replace(/\s+/g, " ").trim();
  const componentLabel = getReceiptComponentLabel(componentName || "Control Box");

  if (!shouldInject || !normalized) {
    return normalized;
  }

  const parts = normalized
    .split(/\s+\+\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.some((part) => getReceiptComponentLabel(part) === componentLabel)) {
    return parts
      .map((part) => getIncludedComponentShortLabel(part) || part)
      .join(" + ");
  }

  if (parts.length <= 1) {
    return `${normalized} + ${componentLabel}`;
  }

  return [parts[0], componentLabel, ...parts.slice(1)].join(" + ");
}

function getPackageReceiptName(
  groupName: string | null | undefined,
  packageItems: CartItem[],
) {
  const packageName = String(groupName || "Paket").trim() || "Paket";

  return packageItems.reduce((currentName, item) => {
    const componentName = item.component_name || item.name;
    const shouldInject =
      Boolean(item.include_component) ||
      Boolean(getIncludedComponentShortLabel(componentName));

    return injectControlBoxIntoText(currentName, shouldInject, componentName);
  }, packageName);
}


function shouldShowReceiptUnit(unitName?: string | null) {
  const normalized = String(unitName || "")
    .trim()
    .toUpperCase();

  return [
    "METER",
    "METERS",
    "MTR",
    "M",
    "ROLL",
    "ROL",
    "BATANG",
  ].includes(normalized);
}

function getReceiptItemName(item: CartItem) {
  const baseName = item.include_component && item.component_name
    ? injectControlBoxIntoText(item.name, true, item.component_name)
    : item.name;

  if (!shouldShowReceiptUnit(item.unit_name)) {
    return baseName;
  }

  return `${baseName} (${item.unit_name})`;
}

function formatQuantity(value: number) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}


function getBubiqReceiptPrintHtml(receiptHtml: string, profile?: PrintProfile) {
  const normalized = normalizePrintProfile(profile || DEFAULT_PRINT_PROFILE);
  const paperWidth = Math.max(Number(normalized.paper_width_mm || 76), 48);
  const marginLeft = Math.max(Number(normalized.margin_left_mm ?? 0), 0);
  const marginRight = Math.max(Number(normalized.margin_right_mm ?? 0), 0);
  const marginTop = Math.max(Number(normalized.margin_top_mm ?? 0), 0);
  const marginBottom = Math.max(Number(normalized.margin_bottom_mm ?? 0), 0);
  const contentWidth = Math.max(paperWidth - marginLeft - marginRight, 42);
  const fontSize = Math.max(Number(normalized.font_size_pt || 8.7), 6.5);
  const lineHeight = Math.max(Number(normalized.line_height || 1.12), 1);
  const logoSize =
    normalized.logo_size === "LARGE"
      ? 19
      : normalized.logo_size === "MEDIUM"
        ? 15
        : 12;
  // Header, info toko, invoice/tanggal, dan footer sekarang ikut membesar
  // mengikuti font_size_pt dari Printer Profile.
  const storeNameFont = Math.max(fontSize + 2.2, 10.4).toFixed(2);
  const titleFont = Math.max(fontSize + 1.8, 9.8).toFixed(2);
  const infoFont = Math.max(fontSize + 0.35, 8.2).toFixed(2);
  const bodyFont = Math.max(fontSize + 0.2, 8.1).toFixed(2);
  const itemFont = Math.max(fontSize + 0.25, 8.1).toFixed(2);
  const footerFont = Math.max(fontSize + 0.15, 8.0).toFixed(2);
  const totalFont = Math.max(fontSize + 1.35, 9.2).toFixed(2);

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Bubiq Print</title>
    <style>
      /* FINAL EPSON TM-U220IIB PRINT ONLY
         Nilai ukuran mengikuti Profil Printer default dari Setting Page.
         Ubah lebar kertas, margin, font, line-height, dan logo dari Setting Page,
         bukan dari kode ini lagi. */
      @page { size: ${paperWidth}mm auto; margin: 0; }

      html,
      body {
        width: ${paperWidth}mm !important;
        min-width: ${paperWidth}mm !important;
        max-width: ${paperWidth}mm !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        overflow: visible !important;
      }

      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }

      .bubiq-print-page {
        width: ${paperWidth}mm !important;
        min-width: ${paperWidth}mm !important;
        max-width: ${paperWidth}mm !important;
        box-sizing: border-box !important;
        margin: 0 !important;
        padding: ${marginTop}mm 0 ${marginBottom}mm 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        overflow: visible !important;
        break-after: page;
        page-break-after: always;
      }

      .bubiq-print-page:last-child {
        break-after: auto;
        page-break-after: auto;
      }

      .ncr-receipt {
        display: block !important;
        width: ${contentWidth}mm !important;
        min-width: ${contentWidth}mm !important;
        max-width: ${contentWidth}mm !important;
        box-sizing: border-box !important;
        margin: 0 ${marginRight}mm 0 ${marginLeft}mm !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
        font-size: ${fontSize}pt !important;
        line-height: ${lineHeight} !important;
        font-weight: 800 !important;
        letter-spacing: 0.04px !important;
        font-variant-numeric: tabular-nums !important;
        overflow: visible !important;
      }

      .ncr-receipt *,
      .ncr-receipt *::before,
      .ncr-receipt *::after {
        box-sizing: border-box !important;
        color: #000000 !important;
        background: transparent !important;
        box-shadow: none !important;
        text-shadow: none !important;
      }

      .hidden,
      [hidden] {
        display: block !important;
        visibility: visible !important;
      }

      .ncr-center {
        text-align: center !important;
      }

      .ncr-store-logo {
        display: block !important;
        width: ${logoSize}mm !important;
        max-width: ${logoSize}mm !important;
        height: auto !important;
        margin: 0 auto 0.7mm auto !important;
        object-fit: contain !important;
        filter: grayscale(1) contrast(1.8) !important;
      }

      .ncr-store-name {
        margin: 0 !important;
        padding: 0 !important;
        font-size: ${storeNameFont}pt !important;
        line-height: 1.03 !important;
        font-weight: 800 !important;
        text-align: center !important;
        text-transform: uppercase !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
      }

      .ncr-title {
        margin: 0 !important;
        padding: 0 !important;
        font-size: ${titleFont}pt !important;
        line-height: 1.05 !important;
        font-weight: 800 !important;
        text-align: center !important;
      }

      .ncr-store-info {
        margin-top: 0.35mm !important;
        font-size: ${infoFont}pt !important;
        font-weight: 800 !important;
        line-height: ${lineHeight} !important;
        text-align: center !important;
      }

      .ncr-meta,
      .ncr-items,
      .ncr-summary,
      .ncr-signature {
        font-size: ${bodyFont}pt !important;
        font-weight: 700 !important;
        line-height: ${lineHeight} !important;
      }

      .ncr-footer {
        margin-top: 1mm !important;
        padding-bottom: 0 !important;
        text-align: center !important;
        font-size: ${footerFont}pt !important;
        font-weight: 800 !important;
        line-height: ${lineHeight} !important;
      }

      .ncr-store-info p,
      .ncr-meta p,
      .ncr-footer p,
      .ncr-signature p {
        margin: 0 !important;
        padding: 0 !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
      }

      .ncr-rule {
        display: block !important;
        width: 100% !important;
        height: 0 !important;
        min-height: 0 !important;
        margin: 0.75mm 0 !important;
        padding: 0 !important;
        overflow: hidden !important;
        border-top: 1px dashed #000000 !important;
        color: transparent !important;
        font-size: 0 !important;
        line-height: 0 !important;
        white-space: nowrap !important;
      }

      .ncr-meta-line {
        display: block !important;
        margin: 0 !important;
        padding: 0 !important;
        line-height: ${lineHeight} !important;
        white-space: normal !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
      }

      .ncr-meta-row,
      .ncr-item-detail,
      .ncr-summary-row {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) max-content !important;
        column-gap: 1.2mm !important;
        align-items: start !important;
        margin: 0 !important;
        padding: 0 !important;
        line-height: ${lineHeight} !important;
      }

      .ncr-meta-row span:first-child,
      .ncr-item-detail span:first-child,
      .ncr-summary-row span:first-child,
      .ncr-summary-row strong:first-child {
        min-width: 0 !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
      }

      .ncr-meta-row span:last-child,
      .ncr-item-detail span:last-child,
      .ncr-item-detail strong,
      .ncr-summary-row span:last-child,
      .ncr-summary-row strong:last-child {
        white-space: nowrap !important;
        text-align: right !important;
      }

      .ncr-item {
        margin: 0 0 0.75mm 0 !important;
        padding: 0 !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }

      .ncr-item-name {
        margin: 0 !important;
        padding: 0 !important;
        font-size: ${itemFont}pt !important;
        font-weight: 800 !important;
        line-height: ${lineHeight} !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
      }

      .ncr-grand-total {
        margin: 0.45mm 0 !important;
        font-size: ${totalFont}pt !important;
        font-weight: 800 !important;
        line-height: ${lineHeight} !important;
      }

      .ncr-debt,
      .ncr-status {
        font-weight: 800 !important;
      }
    </style>
  </head>
  <body>${receiptHtml}</body>
</html>`;
}
function waitForPrintImages(doc: Document) {
  const images = Array.from(doc.images || []);

  if (images.length === 0) {
    return Promise.resolve();
  }

  return Promise.all(
    images.map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }

          const done = () => resolve();
          image.addEventListener("load", done, { once: true });
          image.addEventListener("error", done, { once: true });
          window.setTimeout(done, 800);
        }),
    ),
  ).then(() => undefined);
}

async function printBubiqReceiptInIsolatedFrame(scopeClass: string, profile?: PrintProfile) {
  const container = document.querySelector(`.${scopeClass}-print-preview-paper`);
  const receipts = Array.from(container?.querySelectorAll(".ncr-receipt") || []);

  if (receipts.length === 0) {
    window.print();
    return;
  }

  const receiptHtml = receipts
    .map((receipt) => {
      const clonedReceipt = receipt.cloneNode(true) as HTMLElement;
      clonedReceipt.removeAttribute("style");
      return `<div class="bubiq-print-page">${clonedReceipt.outerHTML}</div>`;
    })
    .join("");

  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "Bubiq receipt print");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "1px";
  iframe.style.height = "1px";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  document.body.appendChild(iframe);

  const printWindow = iframe.contentWindow;
  const printDocument = iframe.contentDocument || printWindow?.document;

  if (!printWindow || !printDocument) {
    iframe.remove();
    window.print();
    return;
  }

  printDocument.open();
  printDocument.write(getBubiqReceiptPrintHtml(receiptHtml, profile));
  printDocument.close();

  await waitForPrintImages(printDocument);

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 500);
  };

  printWindow.addEventListener("afterprint", cleanup, { once: true });

  window.setTimeout(() => {
    printWindow.focus();
    printWindow.print();
    window.setTimeout(cleanup, 5000);
  }, 80);
}

function getSellableUnits(product: Product) {
  const preferredName = String(
    product.stock_display_unit || product.base_unit || "",
  ).toUpperCase();

  return (product.product_units || [])
    .filter((unit) => unit.is_sellable !== false)
    .sort((first, second) => {
      const firstName = String(first.unit_name || "").toUpperCase();
      const secondName = String(second.unit_name || "").toUpperCase();

      if (firstName === preferredName && secondName !== preferredName) {
        return -1;
      }

      if (secondName === preferredName && firstName !== preferredName) {
        return 1;
      }

      return 0;
    });
}

function getPreferredUnit(product: Product) {
  const sellableUnits = getSellableUnits(product);
  const preferredName = String(
    product.stock_display_unit || product.base_unit || "",
  ).toUpperCase();

  return (
    sellableUnits.find(
      (unit) => String(unit.unit_name || "").toUpperCase() === preferredName,
    ) ||
    sellableUnits.find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() ===
        String(product.base_unit || "").toUpperCase(),
    ) ||
    sellableUnits[0] ||
    null
  );
}

function getProductUnitPrice(
  product: Product,
  unit: ProductUnit,
  customerMode: "UMUM" | "LANGGANAN",
) {
  const unitGeneralPrice = toNumber(unit.selling_price);
  const unitCustomerPrice = toNumber(unit.customer_price);

  const fallbackGeneralPrice =
    toNumber(product.retail_price) > 0
      ? toNumber(product.retail_price)
      : toNumber(product.selling_price);

  const generalPrice =
    unitGeneralPrice > 0 ? unitGeneralPrice : fallbackGeneralPrice;

  if (customerMode === "LANGGANAN") {
    if (unitCustomerPrice > 0) {
      return unitCustomerPrice;
    }

    const fallbackCustomerPrice = toNumber(product.customer_price);
    return fallbackCustomerPrice > 0
      ? fallbackCustomerPrice
      : generalPrice;
  }

  return generalPrice;
}

function getPrimaryComponent(product?: Product | null) {
  if (!product) return null;

  return (
    (product.parent_components || []).find(
      (relation) =>
        relation.is_active !== false && Boolean(relation.component_product),
    ) || null
  );
}

function formatProductStock(product: Product) {
  if (isServiceProduct(product)) {
    return "Jasa / Non-Stok";
  }

  const stock = Number(product.stock || 0);
  const baseUnit = String(product.base_unit || "").toUpperCase();
  const preferredUnitName = String(
    product.stock_display_unit || baseUnit,
  ).toUpperCase();

  const preferredUnit =
    (product.product_units || []).find(
      (unit) =>
        String(unit.unit_name || "").toUpperCase() === preferredUnitName,
    ) ||
    (product.product_units || []).find(
      (unit) => String(unit.unit_name || "").toUpperCase() === baseUnit,
    );

  const preferredConversion = Number(
    preferredUnit?.conversion_qty || 1,
  );

  const primaryQty =
    preferredConversion > 0 ? stock / preferredConversion : stock;

  const secondaryUnit = (product.product_units || []).find(
    (unit) =>
      String(unit.unit_name || "").toUpperCase() !== preferredUnitName &&
      Number(unit.conversion_qty || 0) > 0,
  );

  if (!secondaryUnit) {
    return `${formatQuantity(primaryQty)} ${capitalize(
      preferredUnitName || baseUnit,
    )}`;
  }

  const secondaryQty =
    stock / Number(secondaryUnit.conversion_qty || 1);

  return `${formatQuantity(primaryQty)} ${capitalize(
    preferredUnitName || baseUnit,
  )} / ${formatQuantity(secondaryQty)} ${capitalize(
    String(secondaryUnit.unit_name || ""),
  )}`;
}

function getProductUnitAvailableQty(product: Product | null, unit?: ProductUnit | null) {
  if (!product || !unit) return 0;
  if (isServiceProduct(product)) return 1;

  const stock = Math.max(Number(product.stock || 0), 0);
  const conversionQty = Number(unit.conversion_qty || 0);

  if (!Number.isFinite(conversionQty) || conversionQty <= 0) return 0;

  return Math.floor((stock / conversionQty) + Number.EPSILON);
}

function formatProductUnitAvailability(product: Product | null, unit?: ProductUnit | null) {
  if (!product || !unit) return "-";
  if (isServiceProduct(product)) return "Jasa / Non-Stok";

  const unitName = String(unit.unit_name || product.base_unit || "").toUpperCase();
  const baseUnit = String(product.base_unit || unitName).toUpperCase();
  const conversionQty = Number(unit.conversion_qty || 0);
  const availableQty = getProductUnitAvailableQty(product, unit);
  const baseStock = Math.max(Number(product.stock || 0), 0);

  if (unitName === baseUnit || conversionQty === 1) {
    return `${formatQuantity(availableQty)} ${capitalize(unitName)}`;
  }

  return `${formatQuantity(availableQty)} ${capitalize(unitName)} · setara ${formatQuantity(baseStock)} ${capitalize(baseUnit)}`;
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

function smartTextMatches(haystackParts: unknown[], keyword: string) {
  const tokens = getProductSearchTokens(keyword);

  if (tokens.length === 0) return true;

  const haystack = normalizeProductSearchText(haystackParts.join(" "));
  const compactHaystack = haystack.replace(/[^a-z0-9]+/g, "");

  return tokens.every((token) => {
    const compactToken = token.replace(/[^a-z0-9]+/g, "");

    return (
      haystack.includes(token) ||
      (compactToken.length > 0 && compactHaystack.includes(compactToken))
    );
  });
}

function productMatchesSmartSearch(product: Product, keyword: string) {
  return smartTextMatches(
    [
      product.sku,
      product.name,
      product.categories?.name,
      product.pump_type,
      product.base_unit,
      product.stock_display_unit,
      ...(product.product_units || []).flatMap((unit) => [
        unit.unit_name,
        unit.selling_price,
        unit.customer_price,
      ]),
    ],
    keyword,
  );
}

export default function POSPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const user = useAuthStore((state) => state.user);
  const isOwner = user?.role === "OWNER";

  const [products, setProducts] = useState<Product[]>([]);

  const [customers, setCustomers] =
    useState<Customer[]>([]);

  const [customerMode, setCustomerMode] =
    useState<'UMUM' | 'LANGGANAN'>(
      'UMUM'
    );
  

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [studioPosPanel, setStudioPosPanel] = useState<"catalog" | "cart">("catalog");
  const formaSearchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const handleSlash = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || document.querySelector(".btp-modal-overlay")) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT","TEXTAREA","SELECT"].includes(event.target.tagName))) return;
      event.preventDefault(); setStudioPosPanel("catalog");
      window.requestAnimationFrame(() => formaSearchRef.current?.focus());
    };
    window.addEventListener("keydown",handleSlash); return () => window.removeEventListener("keydown",handleSlash);
  },[]);
  const [profitGuardResult, setProfitGuardResult] =
    useState<ProfitGuardResult | null>(null);
  const [profitGuardChecking, setProfitGuardChecking] = useState(false);

  const [
    selectedCustomerId,
    setSelectedCustomerId,
  ] = useState<number | null>(
    null
  );

  const [editingPriceIndex, setEditingPriceIndex] = useState<number | null>(null);

  // M2B2-3B2B: canonical receipt order is presentation-only. Never use
  // source_cart_index or editable print_items as financial data.
  const [commercialReceiptContext, setCommercialReceiptContext] =
    useState<{ quote: CommercialReceiptQuoteResponse; cartSignature: string } | null>(null);
  const [commercialReceiptSelection, setCommercialReceiptSelection] =
    useState<CommercialReceiptSelection | null>(null);
  const [commercialReceiptLoading, setCommercialReceiptLoading] = useState(false);
  const [commercialReceiptOpen, setCommercialReceiptOpen] = useState(false);

  const [bundleOpen, setBundleOpen] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerPriceState, setCustomerPriceState] = useState<{
    customerId: number;
    prices: CustomerSpecificPrice[];
    recentPrices: CustomerRecentPrice[];
    loadError?: boolean;
  } | null>(null);
  const [customerPriceRetry, setCustomerPriceRetry] = useState(0);
  const [priceQuoteResponse, setPriceQuoteResponse] = useState<{
    key: string;
    quotes: CustomerPriceQuote[];
  } | null>(null);
  const [customerPriceSaving, setCustomerPriceSaving] = useState(false);
  const quoteRequestKey = JSON.stringify([
    customerMode,
    selectedCustomerId,
    cart.map((item, index) => [index, item.product_id, item.unit_name, item.qty, item.unit_price, item.price_source, item.group_name]),
  ]);
  const visibleHppQuotes =
    customerMode === "LANGGANAN" && selectedCustomerId && priceQuoteResponse?.key === quoteRequestKey
      ? priceQuoteResponse.quotes
      : [];
  const getSavedCustomerPrice = (productId: number, unitId: number) =>
    customerMode === "LANGGANAN" && customerPriceState?.customerId === selectedCustomerId
      ? customerPriceState.prices.find((price) => price.product_id === productId && price.product_unit_id === unitId)
      : undefined;
  const getRecentCustomerPrice = (productId: number, unitId: number) =>
    customerMode === "LANGGANAN" && customerPriceState?.customerId === selectedCustomerId
      ? customerPriceState.recentPrices.find((price) => price.product_id === productId && price.product_unit_id === unitId)
      : undefined;
  const cartScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingCartScrollKeyRef = useRef<string | null>(null);
  const [cartQtyDraft, setCartQtyDraft] = useState<Record<number, string>>({});
  const [printingReceipt, setPrintingReceipt] = useState(false);
  // Tahap 10B-1: ref sinkron untuk mencegah dua POST sales saat klik cepat.
  const saleSubmissionInFlightRef = useRef(false);
  // Outcome may be unknown after a timeout. Never discard the pending
  // preview or its persisted UUID until a successful replay confirms it.
  const saleOutcomeUncertainRef = useRef(false);
  const [heldCarts, setHeldCarts] = useState<HeldCartSnapshot[]>(() =>
    getStoredHeldCarts(),
  );
  const [heldCartPanelOpen, setHeldCartPanelOpen] = useState(false);
  const moreMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreMenuPosition, setMoreMenuPosition] = useState({
    bottom: 112,
    right: 24,
  });
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [quickCustomerSaving, setQuickCustomerSaving] = useState(false);
  const [quickCustomerForm, setQuickCustomerForm] =
    useState<QuickCustomerForm>({
      customer_name: "",
      phone: "",
      address: "",
      notes: "",
    });
  const [priceHistoryModal, setPriceHistoryModal] =
    useState<PriceHistoryModalState | null>(null);
  const [priceHistoryLoading, setPriceHistoryLoading] = useState(false);
  const [priceHistoryItems, setPriceHistoryItems] =
    useState<CustomerPriceHistoryItem[]>([]);
  const [reprintLoading, setReprintLoading] = useState(false);
  const [activeDebtOpen, setActiveDebtOpen] = useState(false);
  const [activeDebtLoading, setActiveDebtLoading] = useState(false);
  const [activeDebtSales, setActiveDebtSales] = useState<ActiveDebtSale[]>([]);
  const [selectedDebtSale, setSelectedDebtSale] =
    useState<ActiveDebtSale | null>(null);
  const [thirdPartyReview, setThirdPartyReview] = useState<{
    sale: ActiveDebtSale; data: ThirdPartyReview | null; error: boolean;
  } | null>(null);
  const [thirdPartyReviewRefresh, setThirdPartyReviewRefresh] = useState(0);
  useEffect(() => {
    setThirdPartyReview(null);
    if (!isOwner || !activeDebtOpen || !selectedDebtSale) return;
    const sale = selectedDebtSale;
    let current = true;
    api.get<ThirdPartyReview>(`/sales/${sale.id}/third-party-review`)
      .then(({ data }) => {
        if (!current) return;
        if (!data || data.sale_id !== sale.id || !Array.isArray(data.issues) || !Array.isArray(data.obligations) || !["NO_LIABILITY", "STRUCTURE_OK", "REVIEW_REQUIRED"].includes(data.state)) {
          setThirdPartyReview({ sale, data: null, error: true });
        } else {
          setThirdPartyReview({ sale, data, error: false });
        }
      })
      .catch(() => {
        if (current) setThirdPartyReview({ sale, data: null, error: true });
      });
    return () => { current = false; };
  }, [activeDebtOpen, isOwner, selectedDebtSale, thirdPartyReviewRefresh]);
  const visibleThirdPartyReview = isOwner && activeDebtOpen && thirdPartyReview?.sale === selectedDebtSale
    ? thirdPartyReview : null;
  const [debtManagerAction, setDebtManagerAction] =
    useState<DebtManagerAction>("NONE");
  const [debtAddItemForm, setDebtAddItemForm] = useState<DebtAddItemForm>(
    createDefaultDebtAddItemForm(),
  );
  const [debtReturnItemForm, setDebtReturnItemForm] =
    useState<DebtReturnItemForm>(createDefaultDebtReturnItemForm());
  const [debtPassThroughForm, setDebtPassThroughForm] =
    useState<DebtPassThroughForm>({
      name: "Jasa Ongkos Kirim",
      amount: 0,
      notes: "",
    });
  const [debtProductSearch, setDebtProductSearch] = useState("");
  const [debtReturnItemSearch, setDebtReturnItemSearch] = useState("");
  const [debtPackageDraftItems, setDebtPackageDraftItems] = useState<DebtPackageDraftItem[]>([]);
  const [debtPackagePrice, setDebtPackagePrice] = useState(0);
  const [debtAdjustmentSaving, setDebtAdjustmentSaving] = useState(false);

  const [packagePrice, setPackagePrice] = useState(0);
  const [selectedPackageIndexes, setSelectedPackageIndexes] =
    useState<number[]>([]);

  const [search, setSearch] = useState('');

  const [selectedCategory, setSelectedCategory] = useState("ALL");

  const [paymentMethod, setPaymentMethod] = useState("");
  const [paidAmount, setPaidAmount] = useState(0);

  const [paymentType, setPaymentType] = useState<PaymentType>("PAID");

  const [splitPayments, setSplitPayments] = useState<SplitPayments>({
    CASH: 0,
    TRANSFER: 0,
    QRIS: 0,
    DEBIT: 0,
  });

  const [thrProductAllocations, setThrProductAllocations] =
    useState<ThrProductAllocationDraft[]>([]);

  const [productThrDisabled, setProductThrDisabled] = useState(false);
  const [productThrDisableReason, setProductThrDisableReason] = useState(
    "Harga khusus customer; THR tidak diberikan",
  );

  const [thrPackageEntries, setThrPackageEntries] =
    useState<ThrPackageDraft[]>([]);

  const [thrProductSplitOpen, setThrProductSplitOpen] = useState(false);
  const [thrPackageModalOpen, setThrPackageModalOpen] = useState(false);

  const paymentMethods = [
    {
      key: "CASH",
      label: "Cash",
      icon: Banknote,
    },
    {
      key: "DEBIT",
      label: "Debit",
      icon: CreditCard,
    },
    {
      key: "TRANSFER",
      label: "Transfer",
      icon: SmartphoneNfcIcon,
    },
    {
      key: "QRIS",
      label: "QRIS",
      icon: QrCode,
    },
  ];

  const [invoiceDiscount, setInvoiceDiscount] = useState(0);
  const commercialReceiptCartSignature = JSON.stringify([cart, invoiceDiscount]);
  const commercialReceiptCartSignatureRef = useRef(commercialReceiptCartSignature);
  commercialReceiptCartSignatureRef.current = commercialReceiptCartSignature;
  const commercialReceiptStale = !!commercialReceiptSelection &&
    commercialReceiptSelection.cartSignature !== commercialReceiptCartSignature;
  const activeCommercialReceiptSelection = commercialReceiptSelection &&
    !commercialReceiptStale &&
    isCanonicalReceiptDraftCurrent(commercialReceiptSelection.draft, commercialReceiptSelection.lines)
      ? commercialReceiptSelection : null;
  const hasLegacyMarkupInCart = cart.some((item) =>
    Boolean(item.is_markup || item.package_is_markup) ||
    Number(item.markup_amount || 0) !== 0 ||
    Number(item.package_markup_amount || 0) !== 0,
  );
  const [dueDate, setDueDate] = useState<Date | null>(null);

  const [customerName, setCustomerName] = useState('Umum');
  const [loading, setLoading] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<LastReceipt | null>(null);


  const [pendingSalePayload, setPendingSalePayload] =
    useState<PendingSalePayload | null>(null);

  const [storeSetting, setStoreSetting] = useState<StorePrintSetting>(
    getLocalPrintStoreSetting(),
  );

  const [printerProfile, setPrinterProfile] = useState<PrintProfile>(
    getLocalPrintProfile(),
  );

  const [selectedUnitProduct, setSelectedUnitProduct] =
    useState<Product | null>(null);

  const fetchProducts = async () => {
    const response = await api.get("/products");

    const activeProducts = response.data.filter((product: Product) => {
      const hasSellableUnit = getSellableUnits(product).length > 0;

      return product.is_active !== false && hasSellableUnit;
    });

    setProducts(activeProducts);
  };

  const fetchCustomers = async () => {
    const response =
      await api.get('/customers');

    const activeCustomers = response.data.filter(
      (customer: Customer & { is_active?: boolean }) =>
        customer.is_active !== false
    );

    setCustomers(activeCustomers);
  };

  const fetchStoreSetting = async () => {
    try {
      const response = await api.get("/settings");

      const payload =
        response.data?.setting ||
        response.data?.settings ||
        response.data?.store_settings ||
        response.data;

      const nextSetting = normalizePrintStoreSetting(payload);

      setStoreSetting(nextSetting);

      window.localStorage.setItem(
        "receipt_settings",
        JSON.stringify(nextSetting),
      );
    } catch (error) {
      console.error("Gagal mengambil store settings untuk print:", error);
      setStoreSetting(getLocalPrintStoreSetting());
    }
  };

  const fetchDefaultPrinterProfile = async () => {
    try {
      const response = await api.get("/printer-profiles/default");
      const nextProfile = normalizePrintProfile(
        response.data?.profile || response.data,
      );

      setPrinterProfile(nextProfile);
      window.localStorage.setItem(
        "default_printer_profile",
        JSON.stringify(nextProfile),
      );
    } catch (error) {
      console.error("Gagal mengambil profil printer default:", error);
      setPrinterProfile(getLocalPrintProfile());
    }
  };

  useEffect(() => {
    const loadData = async () => {
      await Promise.all([
        fetchProducts(),
        fetchCustomers(),
        fetchStoreSetting(),
        fetchDefaultPrinterProfile(),
      ]);
    };

    void loadData();
  }, []);

  // Load Owner-approved prices first, then last eligible normal-sale prices as fallback.
  useEffect(() => {
    if (customerMode !== "LANGGANAN" || !selectedCustomerId) return;
    let active = true;
    const customerId = selectedCustomerId;
    void api.get("/sales/customer-prices", { params: { customer_id: customerId } })
      .then(({ data }) => {
        if (!active) return;
        if (!Array.isArray(data?.prices) || !Array.isArray(data?.recent_prices)) {
          throw new Error("Backend belum mendukung harga otomatis dari riwayat. Restart backend Tahap 4B.");
        }
        const prices: CustomerSpecificPrice[] = data.prices;
        const recentPrices: CustomerRecentPrice[] = data.recent_prices;
        setCustomerPriceState({ customerId, prices, recentPrices, loadError: false });
        setCart((previous) => previous.map((item) => {
          if (item.group_name || item.price_source === "MANUAL") return item;
          const product = products.find((candidate) => candidate.id === item.product_id);
          const unit = product?.product_units.find((candidate) =>
            candidate.unit_name.toUpperCase() === item.unit_name.toUpperCase());
          if (!product || !unit) return item;
          const approved = prices.find((price) => price.product_id === product.id && price.product_unit_id === unit.id);
          const recent = recentPrices.find((price) => price.product_id === product.id && price.product_unit_id === unit.id);
          return {
            ...item,
            unit_price: approved ? Number(approved.unit_price) : recent ? Number(recent.unit_price) : getProductUnitPrice(product, unit, "LANGGANAN"),
            price_source: approved ? "CUSTOMER" : recent ? "HISTORY" : "BASE",
          };
        }));
      })
      .catch((error) => {
        if (active) {
          console.error("Gagal mengambil harga khusus customer:", error);
          setCustomerPriceState({ customerId, prices: [], recentPrices: [], loadError: true });
          toast.warning("Harga langganan belum tersedia", "Tidak dapat mengambil harga khusus/terakhir. Checkout diblokir sampai data berhasil dimuat.");
        }
      });
    return () => { active = false; };
  }, [customerMode, selectedCustomerId, products, toast, customerPriceRetry]);

  // Price is never adjusted automatically for FIFO changes; only show warnings.
  useEffect(() => {
    if (customerMode !== "LANGGANAN" || !selectedCustomerId || cart.length === 0) return;
    let active = true;
    const key = quoteRequestKey;
    const timer = window.setTimeout(() => {
      void api.post("/sales/customer-prices/quote", {
        customer_id: selectedCustomerId,
        items: cart.flatMap((item, index) =>
          item.group_name || item.item_type === "SERVICE"
            ? []
            : [{ cart_index: index, product_id: item.product_id, unit_name: item.unit_name, qty: item.qty,
                unit_price: item.unit_price, price_source: item.price_source || "BASE" }]),
      }).then(({ data }) => {
        if (active) setPriceQuoteResponse({ key, quotes: Array.isArray(data?.quotes) ? data.quotes : [] });
      }).catch((error) => {
        if (active) console.error("Gagal memeriksa perubahan HPP customer:", error);
      });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [customerMode, selectedCustomerId, cart, quoteRequestKey]);

  useEffect(() => {
    saveStoredHeldCarts(heldCarts);
  }, [heldCarts]);

  useEffect(() => {
    const targetKey = pendingCartScrollKeyRef.current;

    if (!targetKey) return;

    pendingCartScrollKeyRef.current = null;

    window.requestAnimationFrame(() => {
      const target = cartScrollRef.current?.querySelector(
        `[data-cart-scroll-key="${targetKey}"]`,
      ) as HTMLElement | null;

      target?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }, [cart]);

  useEffect(() => {
    if (!moreMenuOpen) return;

    const closeMoreMenu = () => setMoreMenuOpen(false);

    window.addEventListener("resize", closeMoreMenu);
    window.addEventListener("scroll", closeMoreMenu, true);

    return () => {
      window.removeEventListener("resize", closeMoreMenu);
      window.removeEventListener("scroll", closeMoreMenu, true);
    };
  }, [moreMenuOpen]);

  const getProductCategoryName = (product: Product) => {
    return product.categories?.name || "Tanpa Kategori";
  };

  const productCategories = [
    "ALL",
    ...Array.from(
      new Set(
        products
          .map((product) => getProductCategoryName(product))
          .filter((category) => category && category !== "Tanpa Kategori")
      )
    ),
  ];

  const filteredProducts = products.filter((product) => {
    const matchesSearch = productMatchesSmartSearch(product, search);

    const categoryName = getProductCategoryName(product);

    const matchesCategory =
      selectedCategory === "ALL" || categoryName === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  const selectedCustomer =
    customers.find(
      (customer) =>
        customer.id ===
        selectedCustomerId
    );

  const getCustomerNameById = (customerId: number | null) =>
    customers.find((customer) => customer.id === customerId)?.customer_name || "";

  const getProductById = (productId: number) =>
    products.find((product) => Number(product.id) === Number(productId));

  const getEligibleProductThrTotal = (cartSnapshot: CartItem[] = cart) =>
    cartSnapshot.reduce((sum, item) => {
      const product = getProductById(item.product_id);
      const amountPerUnit = Math.max(
        Number(product?.thr_amount_per_unit || 0),
        0,
      );

      if (!product?.is_thr_eligible || amountPerUnit <= 0) return sum;

      return sum + Math.round(Number(item.qty || 0) * amountPerUnit);
    }, 0);

  const productThrTotal = getEligibleProductThrTotal(cart);

  const getThrProductAllocationTotal = () =>
    thrProductAllocations.reduce(
      (sum, allocation) => sum + Math.round(Number(allocation.amount || 0)),
      0,
    );

  const normalizeThrProductAllocationsForPayload = (): ThrPayloadAllocation[] =>
    thrProductAllocations
      .map((allocation) => ({
        customer_id: Number(allocation.customer_id || 0),
        amount: Math.round(Number(allocation.amount || 0)),
        notes: String(allocation.notes || "").trim() || null,
      }))
      .filter((allocation) => allocation.customer_id > 0 && allocation.amount > 0);

  const resetThrProductSplitToMainCustomer = () => {
    if (productThrTotal <= 0) {
      toast.warning(
        "Tidak ada THR produk",
        "Keranjang belum memiliki item yang eligible THR.",
      );
      return;
    }

    if (customerMode !== "LANGGANAN" || !selectedCustomerId || !selectedCustomer) {
      toast.warning(
        "Pilih customer langganan",
        "Split THR produk wajib memakai customer terdaftar.",
      );
      return;
    }

    setProductThrDisabled(false);
    setThrProductAllocations([
      {
        id: createThrDraftId(),
        customer_id: selectedCustomer.id,
        customer_name: selectedCustomer.customer_name,
        amount: productThrTotal,
        notes: "",
      },
    ]);
  };

  const openThrProductSplitModal = () => {
    setMoreMenuOpen(false);

    if (productThrTotal <= 0) {
      toast.warning(
        "Tidak ada THR produk",
        "Keranjang belum memiliki item yang eligible THR.",
      );
      return;
    }

    if (customerMode !== "LANGGANAN" || !selectedCustomerId || !selectedCustomer) {
      toast.warning(
        "Pilih customer langganan",
        "Split THR produk wajib memakai customer terdaftar.",
      );
      return;
    }

    if (!productThrDisabled && thrProductAllocations.length === 0) {
      setThrProductAllocations([
        {
          id: createThrDraftId(),
          customer_id: selectedCustomer.id,
          customer_name: selectedCustomer.customer_name,
          amount: productThrTotal,
          notes: "",
        },
      ]);
    }

    setThrProductSplitOpen(true);
  };

  const openThrPackageModal = () => {
    setMoreMenuOpen(false);
    setThrPackageModalOpen(true);
  };

  const addThrProductAllocation = () => {
    setProductThrDisabled(false);
    setThrProductAllocations((current) => [
      ...current,
      {
        id: createThrDraftId(),
        customer_id: null,
        customer_name: "",
        amount: 0,
        notes: "",
      },
    ]);
  };

  const updateThrProductAllocation = (
    allocationId: string,
    patch: Partial<ThrProductAllocationDraft>,
  ) => {
    setThrProductAllocations((current) =>
      current.map((allocation) => {
        if (allocation.id !== allocationId) return allocation;

        const nextCustomerId =
          patch.customer_id === undefined
            ? allocation.customer_id
            : patch.customer_id;

        return {
          ...allocation,
          ...patch,
          customer_id: nextCustomerId,
          customer_name:
            patch.customer_name !== undefined
              ? patch.customer_name
              : getCustomerNameById(nextCustomerId) || allocation.customer_name,
          amount:
            patch.amount === undefined
              ? allocation.amount
              : Math.max(Math.round(Number(patch.amount || 0)), 0),
        };
      }),
    );
  };

  const removeThrProductAllocation = (allocationId: string) => {
    setThrProductAllocations((current) => {
      const next = current.filter((allocation) => allocation.id !== allocationId);

      if (next.length === 0) {
        if (!isOwner) {
          toast.warning(
            "Penerima THR wajib ada",
            "Hanya OWNER yang dapat membatalkan seluruh THR produk.",
          );
          return current;
        }

        setProductThrDisabled(true);
        toast.info(
          "THR produk dibatalkan",
          "Customer dan piutang tetap terhubung, tetapi transaksi ini tidak memberikan THR produk.",
        );
      }

      return next;
    });
  };

  const cancelProductThrForTransaction = () => {
    if (!isOwner) {
      toast.warning(
        "Khusus OWNER",
        "Hanya OWNER yang dapat membatalkan THR produk.",
      );
      return;
    }

    setProductThrDisabled(true);
    setThrProductAllocations([]);
  };

  const normalizeThrPackageEntriesForPayload = (): ThrPackagePayloadEntry[] =>
    thrPackageEntries
      .map((entry) => ({
        label: String(entry.label || "THR Paket").trim() || "THR Paket",
        amount: Math.round(Number(entry.amount || 0)),
        notes: String(entry.notes || "").trim() || null,
        allocations: entry.allocations
          .map((allocation) => ({
            customer_id: Number(allocation.customer_id || 0),
            amount: Math.round(Number(allocation.amount || 0)),
            notes: String(allocation.notes || "").trim() || null,
          }))
          .filter((allocation) => allocation.customer_id > 0 && allocation.amount > 0),
      }))
      .filter((entry) => entry.amount > 0 && entry.allocations.length > 0);

  const getThrPackageAllocationTotal = (entry: ThrPackageDraft) =>
    entry.allocations.reduce(
      (sum, allocation) => sum + Math.round(Number(allocation.amount || 0)),
      0,
    );

  const addThrPackageEntry = () => {
    if (customerMode !== "LANGGANAN" || !selectedCustomerId || !selectedCustomer) {
      toast.warning(
        "Pilih customer langganan",
        "THR paket harus diberikan ke customer terdaftar.",
      );
      return;
    }

    const nextAmount = 20000;

    setThrPackageEntries((current) => [
      ...current,
      {
        id: createThrDraftId(),
        label: "Paket Filter 1054",
        amount: nextAmount,
        notes: "",
        allocations: [
          {
            id: createThrDraftId(),
            customer_id: selectedCustomer.id,
            customer_name: selectedCustomer.customer_name,
            amount: nextAmount,
            notes: "",
          },
        ],
      },
    ]);
  };

  const updateThrPackageEntry = (
    entryId: string,
    patch: Partial<Omit<ThrPackageDraft, "id" | "allocations">>,
  ) => {
    setThrPackageEntries((current) =>
      current.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              ...patch,
              amount:
                patch.amount === undefined
                  ? entry.amount
                  : Math.max(Math.round(Number(patch.amount || 0)), 0),
            }
          : entry,
      ),
    );
  };

  const removeThrPackageEntry = (entryId: string) => {
    setThrPackageEntries((current) =>
      current.filter((entry) => entry.id !== entryId),
    );
  };

  const addThrPackageAllocation = (entryId: string) => {
    setThrPackageEntries((current) =>
      current.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              allocations: [
                ...entry.allocations,
                {
                  id: createThrDraftId(),
                  customer_id: null,
                  customer_name: "",
                  amount: 0,
                  notes: "",
                },
              ],
            }
          : entry,
      ),
    );
  };

  const updateThrPackageAllocation = (
    entryId: string,
    allocationId: string,
    patch: Partial<ThrPackageAllocationDraft>,
  ) => {
    setThrPackageEntries((current) =>
      current.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              allocations: entry.allocations.map((allocation) => {
                if (allocation.id !== allocationId) return allocation;

                const nextCustomerId =
                  patch.customer_id === undefined
                    ? allocation.customer_id
                    : patch.customer_id;

                return {
                  ...allocation,
                  ...patch,
                  customer_id: nextCustomerId,
                  customer_name:
                    patch.customer_name !== undefined
                      ? patch.customer_name
                      : getCustomerNameById(nextCustomerId) || allocation.customer_name,
                  amount:
                    patch.amount === undefined
                      ? allocation.amount
                      : Math.max(Math.round(Number(patch.amount || 0)), 0),
                };
              }),
            }
          : entry,
      ),
    );
  };

  const removeThrPackageAllocation = (entryId: string, allocationId: string) => {
    setThrPackageEntries((current) =>
      current.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              allocations: entry.allocations.filter(
                (allocation) => allocation.id !== allocationId,
              ),
            }
          : entry,
      ),
    );
  };

  const thrPackageTotal = thrPackageEntries.reduce(
    (sum, entry) => sum + Math.round(Number(entry.amount || 0)),
    0,
  );

  const saveCurrentCustomerPrice = async () => {
    if (!isOwner || !priceHistoryModal?.customerId || priceHistoryModal.customerId !== selectedCustomerId) return;
    const item = cart[priceHistoryModal.cartIndex];
    const product = products.find((p) => p.id === item?.product_id);
    const unit = product?.product_units.find((u) => u.unit_name.toUpperCase() === item?.unit_name.toUpperCase());
    if (!item || !unit || item.group_name || Number(item.unit_price) <= 0) return;
    try {
      setCustomerPriceSaving(true);
      const response = await api.put("/sales/customer-prices", {
        customer_id: selectedCustomerId,
        product_id: item.product_id,
        product_unit_id: unit.id,
        unit_price: item.unit_price,
      });
      const saved: CustomerSpecificPrice = {
        product_id: item.product_id, product_unit_id: unit.id,
        unit_name: unit.unit_name,
        unit_price: Number(response.data?.price?.unit_price ?? item.unit_price),
      };
      setCustomerPriceState((current) => ({
        customerId: selectedCustomerId!,
        prices: [...(current?.customerId === selectedCustomerId ? current.prices : [])
          .filter((p) => p.product_unit_id !== unit.id), saved],
        recentPrices: current?.customerId === selectedCustomerId ? current.recentPrices : [],
        loadError: current?.customerId === selectedCustomerId ? current.loadError : true,
      }));
      setCart((current) => current.map((line, index) => index === priceHistoryModal.cartIndex
        ? { ...line, price_source: "CUSTOMER", unit_price: saved.unit_price }
        : line));
      toast.success("Harga khusus tersimpan", "Harga ini digunakan otomatis ketika langganan dipilih kembali.");
    } catch (error) {
      toast.error("Gagal menyimpan harga khusus", getApiErrorMessage(error, "Periksa koneksi backend."));
    } finally {
      setCustomerPriceSaving(false);
    }
  };

  const removeCurrentCustomerPrice = async () => {
    if (!isOwner || !priceHistoryModal?.customerId || priceHistoryModal.customerId !== selectedCustomerId) return;
    const item = cart[priceHistoryModal.cartIndex];
    const product = products.find((p) => p.id === item?.product_id);
    const unit = product?.product_units.find((u) => u.unit_name.toUpperCase() === item?.unit_name.toUpperCase());
    if (!item || !unit || !product) return;
    try {
      setCustomerPriceSaving(true);
      await api.delete("/sales/customer-prices", {
        data: { customer_id: selectedCustomerId, product_unit_id: unit.id },
      });
      setCustomerPriceState((current) => ({
        customerId: selectedCustomerId!,
        prices: (current?.customerId === selectedCustomerId ? current.prices : []).filter((p) => p.product_unit_id !== unit.id),
        recentPrices: current?.customerId === selectedCustomerId ? current.recentPrices : [],
        loadError: current?.customerId === selectedCustomerId ? current.loadError : true,
      }));
      const recent = getRecentCustomerPrice(product.id, unit.id);
      setCart((current) => current.map((line, index) => index === priceHistoryModal.cartIndex
        ? { ...line, unit_price: recent ? Number(recent.unit_price) : getProductUnitPrice(product, unit, "LANGGANAN"),
            price_source: recent ? "HISTORY" : "BASE" }
        : line));
      toast.success("Harga khusus dihapus", "Produk kembali memakai harga langganan standar.");
    } catch (error) {
      toast.error("Gagal menghapus harga khusus", getApiErrorMessage(error, "Periksa koneksi backend."));
    } finally {
      setCustomerPriceSaving(false);
    }
  };

  const updateCartPricesByCustomerMode = (
    nextCustomerMode: "UMUM" | "LANGGANAN"
  ) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.group_name || item.price_source === "MANUAL") return item;

        const product = products.find(
          (product) => product.id === item.product_id
        );

        if (!product) return item;

        const unit = product.product_units.find(
          (unit) =>
            String(unit.unit_name || "").toUpperCase() ===
            String(item.unit_name || "").toUpperCase()
        );

        if (!unit) return item;

        return {
          ...item,
          unit_price: getProductUnitPrice(
            product,
            unit,
            nextCustomerMode
          ),
          price_source: "BASE",
        };
      })
    );
  };

  const commitProductToCart = (
    product: Product,
    unit: ProductUnit,
    includeComponent: boolean,
    relation: ProductComponentRelation | null,
  ) => {
    const serviceProduct = isServiceProduct(product);
    const effectiveRelation = serviceProduct ? null : relation;
    const effectiveIncludeComponent = serviceProduct
      ? false
      : includeComponent;
    const componentProduct =
      effectiveRelation?.component_product || null;
    const componentQuantity = Number(effectiveRelation?.quantity || 1);
    const requiredComponentQty = componentQuantity;

    if (
      effectiveIncludeComponent &&
      componentProduct &&
      Number(componentProduct.stock || 0) < requiredComponentQty
    ) {
      toast.warning(
        "Stok komponen tidak cukup",
        `${componentProduct.name} tidak tersedia untuk transaksi ini.`,
      );
      return;
    }

    const approvedCustomerPrice = getSavedCustomerPrice(product.id, unit.id);
    const lastCustomerPrice = getRecentCustomerPrice(product.id, unit.id);
    const unitPrice = approvedCustomerPrice
      ? Number(approvedCustomerPrice.unit_price)
      : lastCustomerPrice ? Number(lastCustomerPrice.unit_price) : getProductUnitPrice(product, unit, customerMode);

    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          item.product_id === product.id &&
          item.unit_name === unit.unit_name &&
          Boolean(item.include_component) === effectiveIncludeComponent &&
          !item.group_name
      );

      if (existingIndex >= 0) {
        pendingCartScrollKeyRef.current = `cart-${existingIndex}`;

        if (serviceProduct) {
          if (product.allow_custom_price !== false) {
            window.setTimeout(() => {
              setEditingPriceIndex(existingIndex);
            }, 0);
          }

          return prev;
        }

        const nextQty = Number(prev[existingIndex].qty || 0) + 1;

        if (
          effectiveIncludeComponent &&
          componentProduct &&
          Number(componentProduct.stock || 0) <
            nextQty * componentQuantity
        ) {
          toast.warning(
            "Stok komponen tidak cukup",
            `Stok ${componentProduct.name} hanya ${formatQuantity(
              Number(componentProduct.stock || 0),
            )} PCS.`,
          );

          return prev;
        }

        return prev.map((item, index) =>
          index === existingIndex
            ? {
                ...item,
                qty: nextQty,
              }
            : item
        );
      }

      const newIndex = prev.length;
      pendingCartScrollKeyRef.current = `cart-${newIndex}`;

      if (serviceProduct && product.allow_custom_price !== false) {
        window.setTimeout(() => {
          setEditingPriceIndex(newIndex);
        }, 0);
      }

      return [
        ...prev,
        {
          product_id: product.id,
          name: product.name,
          unit_name: serviceProduct ? "LAYANAN" : unit.unit_name,
          qty: 1,
          unit_price: unitPrice,
          price_source: approvedCustomerPrice ? "CUSTOMER" : lastCustomerPrice ? "HISTORY" : "BASE",
          discount: 0,
          include_component: effectiveIncludeComponent,
          product_component_id: effectiveRelation?.id || null,
          component_product_id: componentProduct?.id || null,
          component_name: componentProduct?.name || null,
          component_quantity: componentQuantity,
          component_stock: Number(componentProduct?.stock || 0),
          component_optional_on_sale:
            effectiveRelation?.optional_on_sale !== false,
          item_type: serviceProduct ? "SERVICE" : "STOCK",
          track_stock: !serviceProduct,
          allow_custom_price:
            serviceProduct && product.allow_custom_price !== false,
        },
      ];
    });
  };

  const addProductWithUnit = (product: Product, unit: ProductUnit) => {
    if (isServiceProduct(product)) {
      commitProductToCart(product, unit, false, null);
      return;
    }

    const relation = getPrimaryComponent(product);

    if (!relation) {
      commitProductToCart(product, unit, false, null);
      return;
    }

    const componentProduct = relation.component_product || null;
    const componentQty = Number(relation.quantity || 1);

    const defaultIncludeComponent =
      relation.optional_on_sale === false
        ? Boolean(relation.default_on_sale)
        : true;

    const hasEnoughComponentStock =
      !componentProduct ||
      Number(componentProduct.stock || 0) >= componentQty;

    if (defaultIncludeComponent && !hasEnoughComponentStock) {
      commitProductToCart(product, unit, false, relation);

      toast.warning(
        "Ditambahkan tanpa komponen",
        `Stok ${componentProduct?.name || "komponen"} tidak mencukupi. Pilihan di keranjang otomatis menjadi Tanpa Komponen.`,
      );
      return;
    }

    commitProductToCart(
      product,
      unit,
      defaultIncludeComponent,
      relation,
    );
  };

  const addToCart = (product: Product) => {
    const sellableUnits = getSellableUnits(product);

    if (sellableUnits.length === 0) {
      toast.warning(
        "Satuan tidak tersedia",
        `${product.name} belum memiliki satuan yang dapat dijual.`,
      );
      return;
    }

    if (sellableUnits.length === 1) {
      addProductWithUnit(product, sellableUnits[0]);
      return;
    }

    setSelectedUnitProduct(product);
  };


  const updateCartItem = (
    index: number,
    field: keyof CartItem,
    value: string | number
  ) => {
    setCart((prev) =>
      prev.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]:
                field === 'name' || field === 'unit_name'
                  ? value
                  : Number(value),
              ...(field === "unit_price" ? { price_source: "MANUAL" as const } : {}),
            }
          : item
      )
    );
  };

  const removeCartItem = (index: number) => {
    setCart((prev) =>
      prev.filter((_, itemIndex) => itemIndex !== index)
    );
    setCartQtyDraft({});
  };

  const clearCartQtyDraft = (index: number) => {
    setCartQtyDraft((current) => {
      if (!(index in current)) return current;

      const next = { ...current };
      delete next[index];
      return next;
    });
  };

  const setCartItemQty = (index: number, nextQtyValue: number) => {
    const item = cart[index];

    if (!item) return;

    const nextQty = Math.max(Math.floor(Number(nextQtyValue || 0)), 0);

    if (nextQty <= 0) {
      removeCartItem(index);
      return;
    }

    if (
      item.include_component &&
      item.component_product_id &&
      Number(item.component_stock || 0) <
        nextQty * Number(item.component_quantity || 1)
    ) {
      toast.warning(
        "Stok komponen tidak cukup",
        `Stok ${item.component_name || "komponen"} hanya ${formatQuantity(
          Number(item.component_stock || 0),
        )} PCS.`,
      );

      clearCartQtyDraft(index);
      return;
    }

    pendingCartScrollKeyRef.current = `cart-${index}`;
    updateCartItem(index, "qty", nextQty);
    clearCartQtyDraft(index);
  };

  const commitCartQtyDraft = (index: number) => {
    const rawValue = cartQtyDraft[index];

    if (rawValue === undefined) return;

    setCartItemQty(index, parseIntegerQtyInput(rawValue));
  };

  const buildSalePayload = (
    cartSnapshot: CartItem[],
    paymentBreakdown: {
      payment_method: string;
      amount: number;
    }[],
  ): PendingSalePayload => ({
    customer_id:
      customerMode === "LANGGANAN"
        ? selectedCustomerId
        : null,

    due_date:
      paymentType === "DEBT" || paymentType === "DP"
        ? dueDate?.toISOString().split("T")[0]
        : null,

    customer_name:
      customerName.trim()
        ? customerName.trim()
        : selectedCustomer?.customer_name || "Umum",

    payment_mode: paymentType,
    payments: paymentBreakdown,
    payment_method:
      paymentType === "SPLIT"
        ? "SPLIT"
        : paymentType === "DEBT"
        ? "DEBT"
        : paymentMethod,

    paid_amount:
      paymentType === "DEBT"
        ? 0
        : paymentType === "SPLIT"
        ? splitTotal
        : paidAmount,

    thr_product_funding_source: "STORE_PROFIT",
    discount: invoiceDiscount,
    items: cartSnapshot.map((item) => {
      const isPackageItem = !!item.group_name;

      return {
        product_id: item.product_id,
        unit_name: item.unit_name,
        qty: item.qty,

        unit_price: isPackageItem
          ? Number(item.allocated_package_price || 0)
          : item.unit_price,
        discount: isPackageItem ? 0 : item.discount,

        group_name: item.group_name || null,

        include_component: Boolean(item.include_component),
        product_component_id:
          item.include_component && item.product_component_id
            ? Number(item.product_component_id)
            : null,
      };
    }),
    thr_product_allocations: productThrDisabled
      ? []
      : normalizeThrProductAllocationsForPayload(),
    disable_product_thr: productThrDisabled && productThrTotal > 0,
    product_thr_disable_reason:
      productThrDisabled && productThrTotal > 0
        ? productThrDisableReason.trim() || "THR produk dibatalkan oleh OWNER"
        : null,
    thr_package_entries: normalizeThrPackageEntriesForPayload(),
    receipt_order: activeCommercialReceiptSelection
      ? [...activeCommercialReceiptSelection.draft.orderedIds] : undefined,
    receipt_quote_fingerprint: activeCommercialReceiptSelection
      ? activeCommercialReceiptSelection.quoteFingerprint : undefined,
  });

  const openCommercialReceiptEditor = async () => {
    if (!isOwner) return;
    if (cart.length === 0) {
      toast.warning("Keranjang kosong", "Tambahkan produk sebelum mengatur nota.");
      return;
    }
    if (hasLegacyMarkupInCart) {
      toast.warning("Format lama tidak didukung", "Hapus item dengan format lama yang tidak kompatibel sebelum mengatur nota Commercial.");
      return;
    }
    const sourceSignature = commercialReceiptCartSignature;
    // Reuse the same item builder used by submitSale, then send ONLY
    // the contract fields accepted by the read-only receipt quote API.
    const sourcePayload = buildSalePayload([...cart], []);
    try {
      setCommercialReceiptLoading(true);
      const response = await api.post<CommercialReceiptQuoteResponse>(
        "/sales/receipt-quote", {
          items: sourcePayload.items,
          discount: sourcePayload.discount,
        },
      );
      if (commercialReceiptCartSignatureRef.current !== sourceSignature) {
        toast.warning("Keranjang berubah", "Preview nota dibatalkan. Buka kembali setelah Cart selesai diubah.");
        return;
      }
      const quote = response.data;
      if (!quote || !Array.isArray(quote.lines) ||
          typeof quote.quoteFingerprint !== "string" ||
          !/^[a-f0-9]{64}$/.test(quote.quoteFingerprint)) {
        throw new Error("Hasil preview nota tidak valid.");
      }
      canonicalReceiptSignature(quote.lines);
      setCommercialReceiptContext({ quote, cartSignature: sourceSignature });
      setCommercialReceiptOpen(true);
    } catch (error) {
      toast.error("Preview nota gagal", getApiErrorMessage(error, "Gagal mengambil baris nota canonical."));
    } finally {
      setCommercialReceiptLoading(false);
    }
  };

  const buildReceiptPreviewData = (
    cartSnapshot: CartItem[],
    savedSale?: {
      invoice_number?: string;
      customer_name?: string | null;
      users?: {
        name?: string | null;
        username?: string | null;
      } | null;
      customers?: {
        customer_name?: string | null;
      } | null;
    } | null,
  ) => {
    const receiptPaymentBreakdown =
      paymentType === "SPLIT"
        ? Object.entries(splitPayments)
            .map(([method, amount]) => ({
              payment_method: method,
              amount: Number(amount || 0),
            }))
            .filter((payment) => payment.amount > 0)
        : paymentType === "DP"
        ? [
            {
              payment_method: paymentMethod,
              amount: paidAmount,
            },
          ]
        : [];

    const receiptPaidAmount =
      paymentType === "DEBT"
        ? 0
        : paymentType === "SPLIT"
        ? splitTotal
        : paidAmount;

    const receiptRemainingAmount =
      paymentType === "DEBT"
        ? actualPaymentTarget
        : paymentType === "DP"
        ? actualPaymentTarget - paidAmount
        : 0;

    const receiptPaymentStatus =
      paymentType === "DEBT"
        ? "DEBT"
        : paymentType === "DP"
        ? "PARTIAL"
        : "PAID";

    const currentPrintStoreSetting =
      getCurrentPrintStoreSetting(storeSetting);

    const normalReceiptData: LastReceipt = {
      storeName: currentPrintStoreSetting.store_name,
      storeAddress: currentPrintStoreSetting.store_address,
      storePhone: currentPrintStoreSetting.store_phone,
      storeLogoUrl: resolvePrintLogoUrl(currentPrintStoreSetting.store_logo_url),
      footer: currentPrintStoreSetting.invoice_footer,

      invoiceNumber:
        savedSale?.invoice_number || "INV-PREVIEW",

      date: new Date().toLocaleString("id-ID"),

      dueDate:
        paymentType === "DP" || paymentType === "DEBT"
          ? formatPrintDueDate(dueDate)
          : "",

      cashierName:
        savedSale?.users?.name ||
        savedSale?.users?.username ||
        user?.name ||
        user?.username ||
        "-",

      customerName:
        customerName.trim()
          ? customerName.trim()
          : savedSale?.customer_name ||
            selectedCustomer?.customer_name ||
            "Umum",

      paymentMethod:
        paymentType === "SPLIT"
          ? "SPLIT"
          : paymentType === "DEBT"
          ? "HUTANG"
          : paymentType === "DP"
          ? "DP"
          : normalizeReceiptPaymentMethod(paymentMethod),

      transactionType: paymentType,

      items: Object.values(
        cartSnapshot.reduce((acc, item, index) => {
          const key = item.group_name || `single-${index}`;

          if (!acc[key]) {
            const isPackage = !!item.group_name;

            const packageItems = isPackage
              ? cartSnapshot.filter(
                  (cartItem) => cartItem.group_name === item.group_name,
                )
              : [];

            const packageQty = isPackage
              ? Math.min(
                  ...packageItems.map((cartItem) =>
                    Number(cartItem.qty || 1),
                  ),
                )
              : 1;

            acc[key] = {
              id: item.product_id,

              name: isPackage
                ? getPackageReceiptName(item.group_name, packageItems)
                : getReceiptItemName(item),

              qty: isPackage ? packageQty : item.qty,

              price: isPackage
                ? Number(item.package_price || 0)
                : item.unit_price,

              subtotal: isPackage
                ? Number(item.package_price || 0) * packageQty
                : item.qty * item.unit_price - item.discount,

              group_name: isPackage
                ? getPackageReceiptName(item.group_name, packageItems)
                : null,
            };
          }

          return acc;
        }, {} as Record<
          string,
          {
            id: number;
            name: string;
            qty: number;
            price: number;
            subtotal: number;
            group_name?: string | null;
          }
        >),
      ),

      subtotal: subtotalBeforeDiscount,
      discount: invoiceDiscount,
      total: total,

      paidAmount: receiptPaidAmount,

      changeAmount:
        paymentType === "PAID"
          ? Math.max(paidAmount - actualPaymentTarget, 0)
          : 0,

      paymentBreakdown: receiptPaymentBreakdown,
      remainingAmount: receiptRemainingAmount,
      paymentStatus: receiptPaymentStatus,
    };

    return { normalReceiptData };
  };

  const getCartStockWarnings = (cartSnapshot = cart) => {
    const requirements = new Map<
      number,
      {
        productName: string;
        required: number;
        available: number;
      }
    >();

    const addRequirement = (
      productId: number,
      productName: string,
      required: number,
      available: number,
    ) => {
      if (!Number.isFinite(required) || required <= 0) return;

      const current = requirements.get(productId);

      requirements.set(productId, {
        productName,
        required: Number(current?.required || 0) + required,
        available: Number(current?.available ?? available ?? 0),
      });
    };

    for (const item of cartSnapshot) {
      const product = products.find((candidate) => candidate.id === item.product_id);

      if (isServiceProduct(product) || item.track_stock === false) {
        continue;
      }

      const unit = product?.product_units.find(
        (productUnit) =>
          String(productUnit.unit_name || "").toUpperCase() ===
          String(item.unit_name || "").toUpperCase(),
      );

      if (!product || !unit) {
        addRequirement(
          item.product_id,
          item.name,
          Number(item.qty || 0),
          0,
        );
      } else {
        addRequirement(
          product.id,
          product.name,
          Number(item.qty || 0) * Number(unit.conversion_qty || 1),
          Number(product.stock || 0),
        );
      }

      if (item.include_component && item.component_product_id) {
        const componentProduct = products.find(
          (candidate) => candidate.id === item.component_product_id,
        );

        addRequirement(
          item.component_product_id,
          item.component_name || componentProduct?.name || "Komponen",
          Number(item.qty || 0) * Number(item.component_quantity || 1),
          Number(componentProduct?.stock ?? item.component_stock ?? 0),
        );
      }
    }

    return Array.from(requirements.values()).filter(
      (requirement) => requirement.required > requirement.available,
    );
  };

  const showStockWarnings = (warnings: ReturnType<typeof getCartStockWarnings>) => {
    if (warnings.length === 0) return;

    const firstWarning = warnings[0];

    toast.warning(
      "Stok tidak cukup",
      `${firstWarning.productName}: butuh ${formatQuantity(
        firstWarning.required,
      )}, tersedia ${formatQuantity(firstWarning.available)}.`,
    );
  };

  const fetchActiveDebtSales = async (
    customerId: number,
    preferredSaleId?: number,
  ) => {
    try {
      setActiveDebtLoading(true);

      const response = await api.get("/sales/active-debts", {
        params: {
          customer_id: customerId,
        },
      });

      const sales: ActiveDebtSale[] = Array.isArray(response.data?.sales)
        ? response.data.sales
        : [];

      setActiveDebtSales(sales);

      const nextSelectedSale = preferredSaleId
        ? sales.find((sale) => sale.id === preferredSaleId) || null
        : selectedDebtSale
        ? sales.find((sale) => sale.id === selectedDebtSale.id) || null
        : sales[0] || null;

      setSelectedDebtSale(nextSelectedSale);

      if (!nextSelectedSale) {
        resetDebtManagerForms();
      }

      return sales;
    } catch (error) {
      toast.error(
        "Gagal mengambil piutang aktif",
        getApiErrorMessage(error, "Piutang aktif belum bisa dimuat."),
      );
      return [];
    } finally {
      setActiveDebtLoading(false);
    }
  };

  const handleOpenActiveDebts = async () => {
    if (!selectedCustomerId || !selectedCustomer) {
      toast.warning(
        "Customer belum dipilih",
        "Pilih customer langganan terlebih dahulu.",
      );
      return;
    }

    setActiveDebtOpen(true);
    resetDebtManagerForms();
    await fetchActiveDebtSales(selectedCustomerId);
  };

  const handleDebtAddProductChange = (productIdValue: string) => {
    const product =
      products.find((item) => item.id === Number(productIdValue || 0)) || null;
    const unit = product ? getSellableUnits(product)[0] : null;
    const componentRelation = getPrimaryComponent(product);

    setDebtProductSearch(product?.name || "");

    setDebtAddItemForm({
      ...createDefaultDebtAddItemForm(),
      productId: productIdValue,
      unitName: unit?.unit_name || "",
      unitPrice: product && unit
        ? String(getProductUnitPrice(product, unit, "LANGGANAN"))
        : "0",
      includeComponent: Boolean(componentRelation?.default_on_sale),
      productComponentId: componentRelation?.id
        ? String(componentRelation.id)
        : "",
    });
  };

  const handleDebtAddUnitChange = (unitName: string) => {
    const unit = selectedDebtAddUnits.find(
      (item) => String(item.unit_name || "") === unitName,
    );

    setDebtAddItemForm((current) => ({
      ...current,
      unitName,
      unitPrice: selectedDebtAddProduct && unit
        ? String(getProductUnitPrice(selectedDebtAddProduct, unit, "LANGGANAN"))
        : current.unitPrice,
    }));
  };

  const getPreparedDebtAddItem = () => {
    const productId = Number(debtAddItemForm.productId || 0);
    const product = products.find((item) => item.id === productId) || null;
    const unit = selectedDebtAddUnits.find(
      (item) => String(item.unit_name || "") === debtAddItemForm.unitName,
    );
    const serviceProduct = isServiceProduct(product);
    const qty = serviceProduct ? 1 : parseIntegerQtyInput(debtAddItemForm.qty);
    const unitPrice = Number(debtAddItemForm.unitPrice || 0);
    const discount = Number(debtAddItemForm.discount || 0);
    const componentRelation = product && !serviceProduct ? getPrimaryComponent(product) : null;
    const includeComponent = Boolean(debtAddItemForm.includeComponent && componentRelation);
    const componentProduct = componentRelation?.component_product || null;
    const componentQty = qty * Number(componentRelation?.quantity || 1);

    if (!product || !unit) {
      toast.warning("Produk belum lengkap", "Pilih produk dan satuan terlebih dahulu.");
      return null;
    }

    if (qty <= 0) {
      toast.warning("Qty tidak valid", "Qty tambahan harus lebih dari 0.");
      return null;
    }

    const availableQty = getProductUnitAvailableQty(product, unit);

    if (!serviceProduct && qty > availableQty) {
      toast.warning(
        "Stok tidak cukup",
        `Stok tersedia hanya ${formatQuantity(availableQty)} ${unit.unit_name}.`,
      );
      return null;
    }

    if (
      includeComponent &&
      componentProduct &&
      Number(componentProduct.stock || 0) < componentQty
    ) {
      toast.warning(
        "Stok komponen tidak cukup",
        `Stok ${componentProduct.name} hanya ${formatQuantity(Number(componentProduct.stock || 0))} PCS.`,
      );
      return null;
    }

    if (unitPrice < 0 || discount < 0 || qty * unitPrice - discount < 0) {
      toast.warning("Nominal tidak valid", "Periksa harga dan diskon item tambahan.");
      return null;
    }

    return {
      product,
      unit,
      qty,
      unitPrice,
      discount,
      includeComponent,
      componentRelation,
      componentProduct,
    };
  };

  const handleAddDebtItemToPackageDraft = () => {
    const prepared = getPreparedDebtAddItem();

    if (!prepared) return;

    setDebtPackageDraftItems((current) => [
      ...current,
      {
        productId: prepared.product.id,
        productName: prepared.product.name,
        unitName: prepared.unit.unit_name,
        qty: prepared.qty,
        unitPrice: prepared.unitPrice,
        discount: prepared.discount,
        includeComponent: prepared.includeComponent,
        productComponentId: prepared.componentRelation?.id || null,
        componentName: prepared.componentProduct?.name || null,
      },
    ]);

    setDebtAddItemForm(createDefaultDebtAddItemForm());
    setDebtProductSearch("");

    toast.success(
      "Item masuk draft paket",
      "Tambahkan item lain atau simpan sebagai paket tambahan.",
    );
  };

  const handleRemoveDebtPackageDraftItem = (indexToRemove: number) => {
    setDebtPackageDraftItems((current) =>
      current.filter((_, index) => index !== indexToRemove),
    );
  };

  const handleSubmitDebtPackageDraft = async () => {
    if (!selectedDebtSale) {
      toast.warning("Nota belum dipilih", "Pilih nota hutang aktif terlebih dahulu.");
      return;
    }

    if (debtPackageDraftItems.length < 2) {
      toast.warning(
        "Item paket belum lengkap",
        "Minimal 2 item diperlukan untuk membuat paket tambahan.",
      );
      return;
    }

    const packagePriceValue = Number(debtPackagePrice || 0);
    const packageQty = Math.min(
      ...debtPackageDraftItems.map((item) =>
        Math.max(Number(item.qty || 0), 0),
      ),
    );

    if (!Number.isFinite(packageQty) || packageQty <= 0) {
      toast.warning(
        "Qty paket tidak valid",
        "Qty setiap item paket harus lebih dari 0.",
      );
      return;
    }

    const normalPackageUnitTotal =
      packageQty > 0
        ? debtPackageDraftNormalTotal / packageQty
        : debtPackageDraftNormalTotal;

    if (
      packagePriceValue <= 0 ||
      packagePriceValue > normalPackageUnitTotal
    ) {
      toast.warning(
        "Harga paket tidak valid",
        "Harga paket adalah harga per paket dan tidak boleh melebihi total normal per paket.",
      );
      return;
    }

    try {
      setDebtAdjustmentSaving(true);

      const totalPackagePrice = packagePriceValue * packageQty;
      let allocatedTotal = 0;

      const payloadItems = debtPackageDraftItems.map((item, index) => {
        const itemTotal = item.qty * item.unitPrice - item.discount;
        const allocatedTotalPrice =
          index === debtPackageDraftItems.length - 1
            ? totalPackagePrice - allocatedTotal
            : Math.round((itemTotal / debtPackageDraftNormalTotal) * totalPackagePrice);

        if (index !== debtPackageDraftItems.length - 1) {
          allocatedTotal += allocatedTotalPrice;
        }

        const allocatedUnitPrice =
          item.qty > 0 ? allocatedTotalPrice / item.qty : 0;

        return {
          product_id: item.productId,
          unit_name: item.unitName,
          qty: item.qty,
          unit_price: allocatedUnitPrice,
          discount: 0,
          group_name: debtPackageDraftName || "Paket Tambahan",
          include_component: item.includeComponent,
          product_component_id: item.productComponentId,
        };
      });

      const response = await api.post(
        `/sales/${selectedDebtSale.id}/debt-adjustments/add-items`,
        {
          notes: debtAddItemForm.notes.trim() || "Paket tambahan hutang",
          items: payloadItems,
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);
      setDebtManagerAction("NONE");
      setDebtAddItemForm(createDefaultDebtAddItemForm());
      setDebtProductSearch("");
      setDebtPackageDraftItems([]);
      setDebtPackagePrice(0);

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      await Promise.all([fetchProducts(), fetchCustomers()]);

      toast.success("Paket ditambahkan", "Stok dan sisa piutang sudah diperbarui.");
    } catch (error) {
      toast.error(
        "Gagal tambah paket",
        getApiErrorMessage(error, "Paket belum berhasil ditambahkan ke hutang aktif."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleSubmitDebtAddItem = async () => {
    if (!selectedDebtSale) {
      toast.warning("Nota belum dipilih", "Pilih nota hutang aktif terlebih dahulu.");
      return;
    }

    const prepared = getPreparedDebtAddItem();

    if (!prepared) return;

    try {
      setDebtAdjustmentSaving(true);

      const response = await api.post(
        `/sales/${selectedDebtSale.id}/debt-adjustments/add-items`,
        {
          notes: debtAddItemForm.notes.trim() || null,
          items: [
            {
              product_id: prepared.product.id,
              unit_name: prepared.unit.unit_name,
              qty: prepared.qty,
              unit_price: prepared.unitPrice,
              discount: prepared.discount,
              include_component: prepared.includeComponent,
              product_component_id: prepared.componentRelation?.id || null,
            },
          ],
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);
      setDebtManagerAction("NONE");
      setDebtAddItemForm(createDefaultDebtAddItemForm());
      setDebtProductSearch("");

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      await Promise.all([fetchProducts(), fetchCustomers()]);

      toast.success("Item ditambahkan", "Stok dan sisa piutang sudah diperbarui.");
    } catch (error) {
      toast.error(
        "Gagal tambah item",
        getApiErrorMessage(error, "Item belum berhasil ditambahkan ke hutang aktif."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleSubmitDebtReturnItem = async () => {
    if (!selectedDebtSale) {
      toast.warning("Nota belum dipilih", "Pilih nota hutang aktif terlebih dahulu.");
      return;
    }

    if (!selectedDebtReturnItem) {
      toast.warning("Item belum dipilih", "Pilih item yang ingin dikurangi atau dibatalkan.");
      return;
    }

    const qty = parseIntegerQtyInput(debtReturnItemForm.qty);
    const maxQty = Number(selectedDebtReturnItem.qty || 0);

    if (qty <= 0) {
      toast.warning("Qty tidak valid", "Qty pembatalan harus lebih dari 0.");
      return;
    }

    if (qty > maxQty) {
      toast.warning(
        "Qty melebihi item aktif",
        `Qty maksimal yang bisa dibatalkan adalah ${maxQty}.`,
      );
      return;
    }

    const stockDestination = getStockDestination({
      reasonCode: debtReturnItemForm.returnReasonCode,
      conditionCode: debtReturnItemForm.conditionCode,
    });
    const complaintRequired = requiresCustomerComplaint({
      reasonCode: debtReturnItemForm.returnReasonCode,
      conditionCode: debtReturnItemForm.conditionCode,
    });

    if (complaintRequired && !debtReturnItemForm.customerComplaint.trim()) {
      toast.warning(
        "Keluhan customer wajib diisi",
        "Jelaskan masalah barang sebelum barang masuk stok karantina.",
      );
      return;
    }

    try {
      setDebtAdjustmentSaving(true);

      const response = await api.post(
        `/sales/${selectedDebtSale.id}/debt-adjustments/return-items`,
        {
          notes: debtReturnItemForm.notes.trim() || null,
          items: [
            {
              sale_item_id: selectedDebtReturnItem.id,
              qty,
              notes: debtReturnItemForm.notes.trim() || null,
              stock_destination: stockDestination,
              return_reason_code: debtReturnItemForm.returnReasonCode,
              condition_code: debtReturnItemForm.conditionCode,
              customer_complaint:
                debtReturnItemForm.customerComplaint.trim() || null,
              location_note:
                stockDestination === "QUARANTINE"
                  ? debtReturnItemForm.locationNote.trim() || null
                  : null,
            },
          ],
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);
      setDebtManagerAction("NONE");
      setDebtReturnItemForm(createDefaultDebtReturnItemForm());
      setDebtReturnItemSearch("");

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      await Promise.all([fetchProducts(), fetchCustomers()]);

      toast.success(
        "Item dikurangi",
        stockDestination === "QUARANTINE"
          ? "Barang masuk stok karantina dan sisa piutang sudah diperbarui."
          : "Barang kembali ke stok jual dan sisa piutang sudah diperbarui.",
      );
    } catch (error) {
      toast.error(
        "Gagal kurangi item",
        getApiErrorMessage(error, "Item belum berhasil dikurangi dari hutang aktif."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleSubmitDebtPassThrough = async () => {
    if (!selectedDebtSale) {
      toast.warning("Nota belum dipilih", "Pilih nota hutang aktif terlebih dahulu.");
      return;
    }

    const name = debtPassThroughForm.name.trim();
    const amount = Number(debtPassThroughForm.amount || 0);

    if (!name || amount <= 0) {
      toast.warning(
        "Jasa titipan belum valid",
        "Isi nama dan nominal jasa titipan lebih dari 0.",
      );
      return;
    }

    try {
      setDebtAdjustmentSaving(true);
      const response = await api.post(
        `/sales/${selectedDebtSale.id}/debt-adjustments/pass-through-services`,
        {
          name,
          amount,
          notes: debtPassThroughForm.notes.trim() || null,
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);
      setDebtManagerAction("NONE");
      setDebtPassThroughForm({
        name: "Jasa Ongkos Kirim",
        amount: 0,
        notes: "",
      });

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      toast.success(
        "Jasa titipan ditambahkan",
        "Tagihan bertambah, tetapi omzet dan profit toko tidak berubah.",
      );
    } catch (error) {
      toast.error(
        "Gagal tambah jasa titipan",
        getApiErrorMessage(error, "Jasa titipan belum berhasil ditambahkan."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleConvertDebtItemToPassThrough = async (item: DebtSaleItem) => {
    if (!selectedDebtSale) return;

    const itemName = getDebtSaleItemName(item);
    const lineTotal = getDebtLineTotal(item);
    const confirmed = await confirm({
      title: "Ubah menjadi jasa titipan?",
      message:
        `${itemName} senilai ${formatRupiah(lineTotal)} akan dikeluarkan dari omzet. ` +
        "Jika item sebelumnya memakai stok, stok dan batch akan dikembalikan. " +
        "Total tagihan, DP, dan sisa piutang tidak berubah.",
      confirmText: "Ubah ke Jasa Titipan",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setDebtAdjustmentSaving(true);
      const response = await api.post(
        `/sales/${selectedDebtSale.id}/debt-adjustments/convert-item-to-pass-through`,
        {
          sale_item_id: item.id,
          name: itemName,
          notes: "Konversi item lama menjadi jasa titipan/non-omzet",
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      await fetchProducts();

      toast.success(
        "Item dikonversi",
        "Total tagihan tetap, tetapi nominal tersebut tidak lagi masuk omzet toko.",
      );
    } catch (error) {
      toast.error(
        "Gagal konversi item",
        getApiErrorMessage(error, "Item belum berhasil diubah menjadi jasa titipan."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleCancelDebtPassThrough = async (item: PrintableSalePrintItem) => {
    if (!selectedDebtSale || !item.id) return;

    const amount = Number(item.total_price || 0);
    const confirmed = await confirm({
      title: "Batalkan jasa titipan?",
      message:
        `${item.name_snapshot || "Jasa titipan"} sebesar ${formatRupiah(amount)} akan dikurangi dari tagihan. ` +
        "Pembatalan ditolak jika menimbulkan kelebihan bayar yang belum direfund.",
      confirmText: "Batalkan Jasa",
      cancelText: "Kembali",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      setDebtAdjustmentSaving(true);
      const response = await api.patch(
        `/sales/${selectedDebtSale.id}/debt-adjustments/pass-through-services/${item.id}`,
        {
          cancel: true,
          notes: "Jasa titipan dibatalkan dari Kelola Piutang Aktif",
        },
      );

      const updatedSale: ActiveDebtSale = response.data;
      setSelectedDebtSale(updatedSale);

      if (selectedCustomerId) {
        await fetchActiveDebtSales(selectedCustomerId, updatedSale.id);
      }

      toast.success(
        "Jasa titipan dibatalkan",
        "Tagihan sudah disesuaikan tanpa mengubah omzet toko.",
      );
    } catch (error) {
      toast.error(
        "Gagal batalkan jasa",
        getApiErrorMessage(error, "Jasa titipan belum berhasil dibatalkan."),
      );
    } finally {
      setDebtAdjustmentSaving(false);
    }
  };

  const handleOpenCheckout = () => {
    if (cart.length === 0 || loading) return;
    if (hasLegacyMarkupInCart) {
      toast.warning("Format nota lama tidak didukung", "Periksa Cart. Nominal cetak harus sama dengan transaksi Commercial.");
      return;
    }
    if (commercialReceiptStale) {
      toast.warning("Urutan nota sudah kedaluwarsa", "Cart berubah. Buka Atur Nota Cetak untuk meninjau ulang, atau nonaktifkan urutan khusus.");
      return;
    }

    const warnings = getCartStockWarnings();

    if (warnings.length > 0) {
      showStockWarnings(warnings);
      return;
    }

    setCheckoutOpen(true);
  };

  const buildReceiptDataFromSavedSale = (
    sale: PrintableSale,
  ): LastReceipt => {
    const currentPrintStoreSetting = getCurrentPrintStoreSetting(storeSetting);
    const mainSaleItems = (sale.sale_items || []).filter((item: PrintableSaleItem) => {
      const role = String(item.item_role || "MAIN").toUpperCase();
      const qty = Number(item.qty || 0);
      const total = Number(item.total_price || 0);

      return role !== "COMPONENT" && (qty > 0 || total > 0);
    });

    const fallbackReceiptItems = Object.values(
      mainSaleItems.reduce<Record<string, LastReceipt["items"][number]>>((acc, item, index) => {
        const groupName = item.group_name || null;
        const key = groupName || `single-${index}`;
        const qty = Number(item.qty || 0);
        const baseTotal = Number(item.total_price || 0);
        const printedTotal = baseTotal;

        if (!acc[key]) {
          const productName =
            item.products?.name ||
            item.products?.product_name ||
            item.product?.name ||
            item.name ||
            "Produk";
          const unitName = item.product_units?.unit_name || item.unit_name || "";
          const displayName = groupName
            ? String(groupName)
            : shouldShowReceiptUnit(unitName)
            ? `${productName} (${unitName})`
            : productName;

          acc[key] = {
            id: Number(item.product_id || item.id || index),
            name: displayName,
            qty,
            price: qty > 0 ? printedTotal / qty : Number(item.unit_price || 0),
            discount: Number(item.discount || 0),
            subtotal: printedTotal,
            group_name: groupName,
          };
        } else {
          acc[key].subtotal += printedTotal;
          acc[key].price = acc[key].qty > 0 ? acc[key].subtotal / acc[key].qty : acc[key].subtotal;
        }

        return acc;
      }, {}),
    ) as LastReceipt["items"];

    const customPrintReceiptItems: LastReceipt["items"] =
      (sale.sale_print_items || []).map((item, index) => ({
        id: Number(item.product_id || item.id || index + 1),
        name:
          item.show_qty !== false && shouldShowReceiptUnit(item.unit_name_snapshot)
            ? `${item.name_snapshot || "Produk"} (${item.unit_name_snapshot})`
            : item.name_snapshot || "Produk",
        qty: item.show_qty === false ? 1 : Number(item.qty || 0),
        price: Number(item.unit_price || 0),
        subtotal: Number(item.total_price || 0),
        group_name: null,
        show_qty: item.show_qty !== false,
        item_type:
          String(item.item_type_snapshot || "PRODUCT").toUpperCase() === "SERVICE"
            ? "SERVICE"
            : String(item.item_type_snapshot || "PRODUCT").toUpperCase() === "MANUAL"
              ? "MANUAL"
              : "PRODUCT",
      }));
    const passThroughReceiptItems = customPrintReceiptItems.filter(
      (_, index) =>
        sale.sale_print_items?.[index]?.is_active !== false &&
        String(sale.sale_print_items?.[index]?.charge_mode || "").toUpperCase() ===
        "PASS_THROUGH",
    );

    const canonicalLines = getStoredCanonicalReceiptLines(
      sale.sale_print_items, sale.sale_items, sale.subtotal, sale.discount, sale.grand_total,
    );
    const receiptItems: LastReceipt["items"] = canonicalLines
      ? [...canonicalLines.map((line) => ({
          id: line.id,
          name: line.unitName && shouldShowReceiptUnit(line.unitName)
            ? `${line.name} (${line.unitName})` : line.name,
          qty: line.quantity,
          price: line.unitPrice,
          subtotal: line.total,
          discount: line.discount,
          group_name: null,
          show_qty: line.kind !== "SERVICE",
          item_type: line.kind,
        })), ...passThroughReceiptItems]
      : [...fallbackReceiptItems, ...passThroughReceiptItems];

    const paymentBreakdown = (sale.customer_payments || [])
      .map((payment: PrintableSalePayment) => ({
        payment_method: String(payment.payment_method || "").trim(),
        amount: Number(payment.payment_amount || 0),
      }))
      .filter((payment: { payment_method: string; amount: number }) => payment.payment_method && payment.amount > 0);

    const fallbackPaymentMethod = String(sale.payment_method || sale.transaction_type || "BAYAR").toUpperCase();
    const paymentTotal = paymentBreakdown.reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0,
    );
    const paidAmount =
      paymentTotal > 0 ? paymentTotal : Number(sale.paid_amount || 0);
    const passThroughTotal = Math.max(Number(sale.pass_through_total || 0), 0);
    const billableTotal = Number(sale.grand_total || 0) + passThroughTotal;
    const remainingAmount = Math.max(billableTotal - paidAmount, 0);

    return {
      storeName: currentPrintStoreSetting.store_name,
      storeAddress: currentPrintStoreSetting.store_address,
      storePhone: currentPrintStoreSetting.store_phone,
      storeLogoUrl: resolvePrintLogoUrl(currentPrintStoreSetting.store_logo_url),
      footer: currentPrintStoreSetting.invoice_footer,
      invoiceNumber: sale.invoice_number || "-",
      date: sale.created_at
        ? new Date(sale.created_at).toLocaleString("id-ID")
        : new Date().toLocaleString("id-ID"),
      dueDate: sale.due_date ? formatShortDate(sale.due_date) : "",
      cashierName:
        sale.users?.name ||
        sale.users?.username ||
        user?.name ||
        user?.username ||
        "-",
      customerName: sale.customer_name || sale.customers?.customer_name || "Umum",
      paymentMethod:
        fallbackPaymentMethod === "DEBT"
          ? "HUTANG"
          : fallbackPaymentMethod,
      items: receiptItems,
      transactionType: sale.transaction_type || sale.payment_status || "PAID",
      subtotal: Number(sale.subtotal || 0) + passThroughTotal,
      discount: Number(sale.discount || 0),
      total: billableTotal,
      paidAmount,
      changeAmount: Number(sale.change_amount || 0),
      paymentBreakdown,
      remainingAmount,
      paymentStatus:
        remainingAmount <= 0
          ? "PAID"
          : paidAmount > 0
            ? "PARTIAL"
            : "DEBT",
    };
  };

  const handleReprintLastSale = async () => {
    try {
      setReprintLoading(true);
      setMoreMenuOpen(false);

      const response = await api.get("/sales/latest-printable");
      const sale = response.data?.sale || response.data;

      if (!sale?.id) {
        toast.warning("Nota terakhir tidak ditemukan", "Belum ada transaksi yang bisa dicetak ulang.");
        return;
      }

      // Reprint actual transaction values, never the old alternate markup receipt.
      const receiptData = buildReceiptDataFromSavedSale(sale);

      setPendingSalePayload(null);
      setLastReceipt(receiptData);

      toast.success("Nota terakhir siap", "Periksa preview lalu klik Print Sekarang.");
    } catch (error) {
      toast.error(
        "Gagal mengambil nota terakhir",
        getApiErrorMessage(error, "Nota terakhir belum bisa diambil."),
      );
    } finally {
      setReprintLoading(false);
    }
  };

  const handleQuickAddCustomer = async () => {
    const customerNameValue = quickCustomerForm.customer_name.trim();

    if (!customerNameValue) {
      toast.warning("Nama customer wajib diisi", "Isi nama customer terlebih dahulu.");
      return;
    }

    try {
      setQuickCustomerSaving(true);

      const response = await api.post("/customers", {
        customer_name: customerNameValue,
        phone: quickCustomerForm.phone.trim() || null,
        address: quickCustomerForm.address.trim() || null,
        notes: quickCustomerForm.notes.trim() || null,
      });

      const createdCustomer: Customer = response.data;

      setCustomers((current) => [createdCustomer, ...current]);
      setSelectedCustomerId(createdCustomer.id);
      setCustomerMode("LANGGANAN");
      setCustomerName(createdCustomer.customer_name);
      setQuickCustomerOpen(false);
      setQuickCustomerForm({
        customer_name: "",
        phone: "",
        address: "",
        notes: "",
      });
      updateCartPricesByCustomerMode("LANGGANAN");

      toast.success("Customer ditambahkan", `${createdCustomer.customer_name} langsung dipilih di POS.`);
    } catch (error) {
      toast.error(
        "Gagal tambah customer",
        getApiErrorMessage(error, "Customer belum berhasil ditambahkan."),
      );
    } finally {
      setQuickCustomerSaving(false);
    }
  };

  const openPriceHistory = async (item: CartItem, cartIndex: number) => {
    const customerForHistory =
      customerMode === "LANGGANAN" && selectedCustomerId
        ? selectedCustomer || null
        : null;

    setPriceHistoryModal({
      productId: item.product_id,
      productName: item.name,
      unitName: item.unit_name,
      cartIndex,
      customerId: customerForHistory?.id || null,
      customerName: customerForHistory?.customer_name || customerName || "Customer",
    });
    setPriceHistoryItems([]);

    if (!customerForHistory?.id) {
      return;
    }

    try {
      setPriceHistoryLoading(true);

      const response = await api.get("/sales/customer-price-history", {
        params: {
          customer_id: customerForHistory.id,
          product_id: item.product_id,
          limit: 5,
        },
      });

      setPriceHistoryItems(response.data?.history || []);
    } catch (error) {
      toast.error(
        "Gagal mengambil riwayat harga",
        getApiErrorMessage(error, "Riwayat harga belum bisa dimuat."),
      );
    } finally {
      setPriceHistoryLoading(false);
    }
  };

  const validateSaleBeforePreview = () => {
    if (hasLegacyMarkupInCart) {
      toast.warning("Format nota lama tidak didukung", "Gunakan Atur Nota Cetak Commercial; nominal nota mengikuti transaksi sebenarnya.");
      return false;
    }
    if (commercialReceiptStale) {
      toast.warning("Urutan nota kedaluwarsa", "Cart berubah setelah nota diatur. Buka kembali Atur Nota Cetak.");
      return false;
    }
    if (cart.length === 0) {
      toast.warning(
        "Keranjang masih kosong",
        "Tambahkan produk terlebih dahulu.",
      );
      return false;
    }

    const invalidServicePrice = cart.find(
      (item) =>
        item.item_type === "SERVICE" &&
        Number(item.unit_price || 0) <= 0,
    );

    if (invalidServicePrice) {
      toast.warning(
        "Nominal jasa belum diisi",
        `Klik harga ${invalidServicePrice.name} lalu isi nominalnya.`,
      );
      return false;
    }

    if (customerMode === "LANGGANAN" && !selectedCustomerId) {
      toast.warning(
        "Customer belum dipilih",
        "Pilih customer langganan terlebih dahulu.",
      );
      return false;
    }

    if (customerMode === "LANGGANAN" && selectedCustomerId &&
      (customerPriceState?.customerId !== selectedCustomerId || customerPriceState.loadError)) {
      toast.warning("Harga langganan belum siap", "Muat ulang harga customer sebelum melanjutkan transaksi.");
      return false;
    }

    if (paymentType === "PAID" && paidAmount < actualPaymentTarget) {
      toast.warning(
        "Nominal kurang",
        "Nominal dibayar kurang dari uang masuk aktual.",
      );
      return false;
    }

    if ((paymentType === "PAID" || paymentType === "DP") && !paymentMethod) {
      toast.warning(
        "Metode pembayaran belum dipilih",
        "Pilih metode pembayaran terlebih dahulu.",
      );
      return false;
    }

    if (paymentType === "SPLIT" && splitTotal !== actualPaymentTarget) {
      toast.warning(
        "Split payment tidak sesuai",
        "Total split payment harus sama dengan uang masuk aktual.",
      );
      return false;
    }

    if (paymentType === "DP") {
      if (customerMode !== "LANGGANAN" || !selectedCustomerId) {
        toast.warning(
          "Customer wajib dipilih",
          "DP wajib menggunakan customer langganan.",
        );
        return false;
      }

      if (paidAmount <= 0 || paidAmount >= actualPaymentTarget) {
        toast.warning(
          "DP tidak valid",
          "Nominal DP harus lebih dari 0 dan lebih kecil dari total aktual.",
        );
        return false;
      }
    }

    if (paymentType === "DEBT") {
      if (customerMode !== "LANGGANAN" || !selectedCustomerId) {
        toast.warning(
          "Customer wajib dipilih",
          "Hutang wajib menggunakan customer langganan.",
        );
        return false;
      }
    }

    if (paymentMethod === "DEBT" && customerMode !== "LANGGANAN") {
      toast.warning(
        "Customer belum sesuai",
        "Piutang wajib menggunakan customer langganan.",
      );
      return false;
    }

    if ((paymentType === "DEBT" || paymentType === "DP") && !dueDate) {
      toast.warning(
        "Jatuh tempo wajib diisi",
        "Pilih tanggal jatuh tempo untuk transaksi piutang.",
      );
      return false;
    }

    const invalidDiscount = cart.some((item) => {
      const gross = Number(item.qty || 0) * Number(item.unit_price || 0);

      return Number(item.discount || 0) > gross;
    });

    if (invalidDiscount) {
      toast.warning(
        "Diskon tidak valid",
        "Diskon tidak boleh lebih besar dari subtotal item.",
      );
      return false;
    }

    if (!productThrDisabled && thrProductAllocations.length > 0) {
      const productThrAmount = Math.round(productThrTotal);
      const allocationTotal = getThrProductAllocationTotal();
      const hasInvalidRecipient = thrProductAllocations.some(
        (allocation) => !Number(allocation.customer_id || 0),
      );

      if (productThrAmount <= 0) {
        toast.warning(
          "Tidak ada THR produk eligible",
          "Split THR produk hanya dipakai untuk membagi THR dari item yang sudah eligible.",
        );
        return false;
      }

      if (hasInvalidRecipient) {
        toast.warning(
          "Penerima split THR belum lengkap",
          "Setiap baris split THR produk wajib memiliki customer penerima.",
        );
        return false;
      }

      if (allocationTotal !== productThrAmount) {
        toast.warning(
          "Split THR produk belum sesuai",
          `Total split THR produk harus sama dengan ${formatRupiah(productThrAmount)}.`,
        );
        return false;
      }
    }

    for (const thrEntry of thrPackageEntries) {
      const entryAmount = Math.round(Number(thrEntry.amount || 0));
      const allocationTotal = getThrPackageAllocationTotal(thrEntry);
      const hasInvalidRecipient = thrEntry.allocations.some(
        (allocation) => !Number(allocation.customer_id || 0),
      );

      if (entryAmount <= 0) {
        toast.warning(
          "Nominal THR paket belum valid",
          "Nominal THR paket harus lebih dari 0.",
        );
        return false;
      }

      if (thrEntry.allocations.length === 0 || hasInvalidRecipient) {
        toast.warning(
          "Penerima THR belum lengkap",
          "Setiap THR paket wajib memiliki customer penerima.",
        );
        return false;
      }

      if (allocationTotal !== entryAmount) {
        toast.warning(
          "Pembagian THR paket belum sesuai",
          `Total pembagian ${thrEntry.label || "THR Paket"} harus sama dengan ${formatRupiah(entryAmount)}.`,
        );
        return false;
      }
    }

    const stockWarnings = getCartStockWarnings();

    if (stockWarnings.length > 0) {
      showStockWarnings(stockWarnings);
      return false;
    }

    const componentRequirements = new Map<
      number,
      { name: string; required: number; available: number }
    >();

    for (const item of cart) {
      if (!item.include_component || !item.component_product_id || !item.component_name) {
        continue;
      }

      const current = componentRequirements.get(item.component_product_id);

      const required =
        Number(item.qty || 0) * Number(item.component_quantity || 1);

      componentRequirements.set(item.component_product_id, {
        name: item.component_name,
        required: Number(current?.required || 0) + required,
        available: Number(current?.available ?? item.component_stock ?? 0),
      });
    }

    const insufficientComponent = Array.from(
      componentRequirements.values(),
    ).find((component) => component.required > component.available);

    if (insufficientComponent) {
      toast.warning(
        "Stok komponen tidak cukup",
        `${insufficientComponent.name} membutuhkan ${formatQuantity(
          insufficientComponent.required,
        )} PCS, stok tersedia ${formatQuantity(
          insufficientComponent.available,
        )} PCS.`,
      );
      return false;
    }

    return true;
  };

  const submitSale = async () => {
    if (saleOutcomeUncertainRef.current) {
      toast.warning(
        "Status nota sebelumnya belum pasti",
        "Ulangi Simpan & Print dari preview yang sama, atau periksa histori transaksi terlebih dahulu.",
      );
      return;
    }
    if (!validateSaleBeforePreview()) {
      return;
    }

    const cartSnapshot = [...cart];
    const receiptCartSignatureAtStart = commercialReceiptCartSignature;

    const paymentBreakdown =
      paymentType === "SPLIT"
        ? Object.entries(splitPayments)
            .map(([method, amount]) => ({
              payment_method: method,
              amount: Number(amount || 0),
            }))
            .filter((payment) => payment.amount > 0)
        : paymentType === "DP"
        ? [
            {
              payment_method: paymentMethod,
              amount: paidAmount,
            },
          ]
        : [];

    const salePayload = buildSalePayload(cartSnapshot, paymentBreakdown);

    try {
      setProfitGuardChecking(true);
      setProfitGuardResult(null);

      const stockTrackedItems = salePayload.items.filter((item) => {
        const product = products.find(
          (candidate) => candidate.id === item.product_id,
        );

        return !isServiceProduct(product);
      });

      if (stockTrackedItems.length > 0) {
        await api.post("/sales/validate-stock", {
          items: stockTrackedItems,
        });
      }

      const guardResponse = await api.post("/sales/profit-guard", {
        items: salePayload.items,
        discount: salePayload.discount,
      });

      const guardResult = guardResponse.data as ProfitGuardResult;
      setProfitGuardResult(guardResult);

      if (guardResult.requires_owner_approval) {
        const violatingItems =
          guardResult.lines?.filter((line) => line.status !== "SAFE") ||
          guardResult.violating_items ||
          [];
        const firstViolation = violatingItems[0];

        if (!isOwner) {
          toast.error(
            "Perlu persetujuan OWNER",
            firstViolation
              ? `${firstViolation.product_name}: ${firstViolation.rule_label}.`
              : "Margin transaksi berada di bawah batas Profit Guard.",
          );
          return;
        }

        const totalProfit = Number(guardResult.total_profit || 0);
        const marginPercent = Number(guardResult.margin_percent || 0);
        const totalShortfall = Number(guardResult.total_shortfall || 0);
        const isLoss = guardResult.status === "BLOCKED" || totalProfit < 0;

        const approved = await confirm({
          title: isLoss
            ? "Transaksi Berpotensi Rugi"
            : "Margin di Bawah Batas",
          message: `${
            firstViolation
              ? `${firstViolation.product_name}: ${firstViolation.rule_label}. `
              : ""
          }Estimasi laba ${formatRupiah(totalProfit)} (${marginPercent.toFixed(1)}%). Kekurangan dari batas ${formatRupiah(totalShortfall)}. Lanjutkan sebagai OWNER?`,
          confirmText: "Setujui & Lanjutkan",
          cancelText: "Periksa Harga",
          variant: isLoss ? "danger" : "warning",
        });

        if (!approved) {
          return;
        }

        salePayload.profit_guard_override = true;
      }
    } catch (error) {
      toast.error(
        "Profit Guard gagal memeriksa",
        getApiErrorMessage(
          error,
          "Stok atau margin transaksi tidak dapat diverifikasi.",
        ),
      );
      return;
    } finally {
      setProfitGuardChecking(false);
    }

    if (commercialReceiptCartSignatureRef.current !== receiptCartSignatureAtStart) {
      toast.warning("Keranjang berubah", "Pemeriksaan transaksi selesai, tetapi Cart sudah berubah. Ulangi checkout.");
      return;
    }
    const { normalReceiptData } =
      buildReceiptPreviewData(cartSnapshot, null);
    if (activeCommercialReceiptSelection) {
      const byId = new Map(activeCommercialReceiptSelection.lines.map((line) => [line.id, line]));
      const ordered = activeCommercialReceiptSelection.draft.orderedIds.map((id) => byId.get(id));
      if (ordered.some((line) => !line)) {
        toast.error("Draft nota tidak cocok", "Ada baris nota yang tidak lagi tersedia.");
        return;
      }
      normalReceiptData.items = ordered.map((line, index) => {
        const source = line!;
        return {
          id: index + 1,
          name: source.unitName && shouldShowReceiptUnit(source.unitName)
            ? `${source.name} (${source.unitName})` : source.name,
          qty: source.quantity,
          price: source.unitPrice,
          subtotal: source.total,
          discount: Math.max(0, source.quantity * source.unitPrice - source.total),
          group_name: null,
          show_qty: source.kind !== "SERVICE",
          item_type: source.kind,
        };
      });
      normalReceiptData.subtotal = activeCommercialReceiptSelection.lines.reduce((sum, line) => sum + line.total, 0);
      normalReceiptData.discount = invoiceDiscount;
    }

    setPendingSalePayload(salePayload);

    setLastReceipt(normalReceiptData);

    setCheckoutOpen(false);

    toast.success(
      "Preview struk siap",
      "Transaksi belum disimpan. Klik Simpan & Print Sekarang jika nota sudah benar.",
    );
  };

  const resetCheckoutAfterSavedSale = () => {
    setCheckoutOpen(false);
    setCart([]);
    setPaidAmount(0);
    setInvoiceDiscount(0);
    setPaymentMethod("");
    setPaymentType("PAID");
    setSplitPayments({
      CASH: 0,
      TRANSFER: 0,
      QRIS: 0,
      DEBIT: 0,
    });
    setCommercialReceiptSelection(null);
    setCommercialReceiptContext(null);
    setCommercialReceiptOpen(false);
    setThrProductAllocations([]);
    setThrPackageEntries([]);
    setDueDate(null);
    setCustomerName("Umum");
    setProfitGuardResult(null);
    void fetchProducts();
  };

  const processPendingSaleAndPrint = async () => {
    if (!pendingSalePayload) {
      window.setTimeout(() => {
        void printBubiqReceiptInIsolatedFrame("pos", printerProfile);
      }, 120);
      return;
    }

    if (saleSubmissionInFlightRef.current) return;
    saleSubmissionInFlightRef.current = true;

    let requestSent = false;
    try {
      setLoading(true);

      // Local storage stores ONLY the hash + UUID, never customer/cart data.
      // A retry with unchanged payload must reuse this UUID after timeout.
      const attempt = await getOrCreateSaleRequestKey(pendingSalePayload, user?.id);
      requestSent = true;
      const response = await api.post("/sales", pendingSalePayload, {
        headers: { "Idempotency-Key": attempt.key },
      });
      // Only a confirmed HTTP success removes this key.
      clearSaleRequestKey(attempt);
      saleOutcomeUncertainRef.current = false;
      const savedSale = response.data;

      setLastReceipt((current) => {
        if (!current) return null;

        return {
          ...current,
          invoiceNumber: savedSale?.invoice_number || current.invoiceNumber,
          cashierName:
            savedSale?.users?.name ||
            savedSale?.users?.username ||
            current.cashierName,
          customerName:
            savedSale?.customer_name || current.customerName,
          date: new Date().toLocaleString("id-ID"),
        };
      });

      setPendingSalePayload(null);
      resetCheckoutAfterSavedSale();

      toast.success(
        "Transaksi berhasil disimpan",
        "Struk siap dicetak.",
      );

      window.setTimeout(() => {
        void printBubiqReceiptInIsolatedFrame("pos", printerProfile);
      }, 260);
    } catch (error: unknown) {
      console.error(error);

      const message =
        error && typeof error === "object" && "response" in error
          ? (
              error as {
                response?: {
                  data?: {
                    message?: string;
                  };
                };
              }
            ).response?.data?.message || "Transaksi gagal"
          : "Transaksi gagal";

      const httpStatus =
        error && typeof error === "object" && "response" in error
          ? (error as { response?: { status?: number } }).response?.status
          : undefined;
      if (requestSent && (!httpStatus || httpStatus >= 500 || httpStatus === 408)) {
        saleOutcomeUncertainRef.current = true;
      }

      toast.error(
        "Status transaksi perlu diperiksa",
        saleOutcomeUncertainRef.current
          ? `${message}. Jangan buat ulang nota. Klik Simpan & Print pada preview yang sama untuk retry aman, atau periksa histori transaksi.`
          : message,
      );
    } finally {
      saleSubmissionInFlightRef.current = false;
      setLoading(false);
    }
  };

  const autoPackageName = selectedPackageIndexes
  .map((index) => cart[index]?.name)
  .filter(Boolean)
  .join(' + ');

  const groupedCart = Object.values(
    cart.reduce((acc, item, index) => {
      const key =
        item.group_name ||
        `single-${index}`;

      if (!acc[key]) {
        acc[key] = {
          group_name:
            item.group_name || null,

          items: [],

          displayPrice:
            item.package_price &&
            item.package_price > 0
              ? item.package_price
              : item.qty *
                  item.unit_price -
                item.discount,
        };
      }

      acc[key].items.push({
        ...item,
        cartIndex: index,
      });

      return acc;
    }, {} as Record<
      string,
      {
        group_name: string | null;
        items: (CartItem & {
          cartIndex: number;
        })[];
        displayPrice: number;
      }
    >)
  );

  const subtotalBeforeDiscount = groupedCart.reduce((sum, group) => {
    const isPackage = !!group.group_name;

    const packageQty = isPackage
      ? Math.min(
          ...group.items.map((item) =>
            Number(item.qty || 1)
          )
        )
      : 1;

    const groupTotal = isPackage
      ? group.displayPrice * packageQty
      : group.displayPrice;

    return sum + groupTotal;
  }, 0);

  const total = Math.max(
    subtotalBeforeDiscount - invoiceDiscount,
    0
  );

  // The checkout target is the actual cart total after invoice discount.
  // Stored historical pass-through rows remain available in saved/debt receipts.
  const actualPaymentTarget = total;
  const actualPaymentTargetLabel = "Harga Normal";

  const paidChangeAmount =
    paymentType === "PAID"
      ? Math.max(Number(paidAmount || 0) - actualPaymentTarget, 0)
      : 0;

  const splitTotal = Object.values(splitPayments).reduce(
    (sum, value) => sum + Number(value || 0),
    0
  );

  const isPaymentInsufficient =
    paymentType === "PAID"
      ? paidAmount < actualPaymentTarget
      : paymentType === "SPLIT"
      ? splitTotal !== actualPaymentTarget
      : paymentType === "DP"
      ? paidAmount <= 0 || paidAmount >= actualPaymentTarget
      : false;

  const canProcessSale =
    cart.length > 0 && !loading && !isPaymentInsufficient;

  const selectedDebtAddProduct =
    products.find((product) => product.id === Number(debtAddItemForm.productId || 0)) || null;
  const selectedDebtAddUnits = selectedDebtAddProduct
    ? getSellableUnits(selectedDebtAddProduct)
    : [];
  const selectedDebtAddUnit =
    selectedDebtAddUnits.find(
      (unit) => String(unit.unit_name || "") === debtAddItemForm.unitName,
    ) || null;
  const selectedDebtAddAvailabilityLabel =
    selectedDebtAddProduct && selectedDebtAddUnit
      ? formatProductUnitAvailability(selectedDebtAddProduct, selectedDebtAddUnit)
      : "-";
  const selectedDebtAddComponent = selectedDebtAddProduct
    ? getPrimaryComponent(selectedDebtAddProduct)
    : null;
  const selectedDebtAddComponentProduct =
    selectedDebtAddComponent?.component_product || null;
  const selectedDebtAddIncludesComponent =
    Boolean(debtAddItemForm.includeComponent && selectedDebtAddComponent);
  const debtPackageDraftName =
    debtPackageDraftItems.map((item) => item.productName).filter(Boolean).join(" + ");
  const debtPackageDraftNormalTotal = debtPackageDraftItems.reduce(
    (sum, item) => sum + item.qty * item.unitPrice - item.discount,
    0,
  );
  const selectedDebtReturnItem =
    getDebtSaleActiveItems(selectedDebtSale).find(
      (item) => item.id === Number(debtReturnItemForm.saleItemId || 0),
    ) || null;

  const filteredDebtAddProducts = products
    .filter(
      (product) =>
        getSellableUnits(product).length > 0 &&
        productMatchesSmartSearch(product, debtProductSearch),
    )
    .slice(0, 60);

  const filteredDebtReturnItems = getDebtSaleActiveItems(selectedDebtSale)
    .filter((item) =>
      smartTextMatches(
        [
          getDebtSaleItemName(item),
          getDebtSaleItemUnit(item),
          item.products?.sku,
        ],
        debtReturnItemSearch,
      ),
    )
    .slice(0, 60);

  const resetDebtManagerForms = () => {
    setDebtManagerAction("NONE");
    setDebtAddItemForm(createDefaultDebtAddItemForm());
    setDebtReturnItemForm(createDefaultDebtReturnItemForm());
    setDebtPassThroughForm({
      name: "Jasa Ongkos Kirim",
      amount: 0,
      notes: "",
    });
    setDebtProductSearch("");
    setDebtReturnItemSearch("");
    setDebtPackageDraftItems([]);
    setDebtPackagePrice(0);
  };

  const resetActiveCartInput = () => {
    setCheckoutOpen(false);
    setCart([]);
    setCartQtyDraft({});
    setSelectedPackageIndexes([]);
    setPackagePrice(0);
    setEditingPriceIndex(null);
    setBundleOpen(false);
    setInvoiceDiscount(0);
    setPaymentMethod("");
    setPaidAmount(0);
    setPaymentType("PAID");
    setSplitPayments({
      CASH: 0,
      TRANSFER: 0,
      QRIS: 0,
      DEBIT: 0,
    });
    setCommercialReceiptSelection(null);
    setCommercialReceiptContext(null);
    setCommercialReceiptOpen(false);
    setThrProductAllocations([]);
    setThrPackageEntries([]);
    setDueDate(null);
    setCustomerMode("UMUM");
    setSelectedCustomerId(null);
    setCustomerName("Umum");
    setLastReceipt(null);
    setPendingSalePayload(null);
  };

  function updateMoreMenuPosition() {
    const rect = moreMenuButtonRef.current?.getBoundingClientRect();

    if (!rect || typeof window === "undefined") return;

    setMoreMenuPosition({
      bottom: Math.max(window.innerHeight - rect.top + 12, 16),
      right: Math.max(window.innerWidth - rect.right, 16),
    });
  }

  const handleHoldCart = async () => {
    if (hasLegacyMarkupInCart) {
      toast.warning("Keranjang lama tidak didukung", "Hapus item dengan format lama yang tidak kompatibel sebelum menyimpan keranjang.");
      return;
    }
    if (cart.length === 0) {
      toast.warning(
        "Keranjang masih kosong",
        "Tambahkan item terlebih dahulu sebelum hold.",
      );
      return;
    }

    const customerLabel =
      customerMode === "LANGGANAN"
        ? selectedCustomer?.customer_name || "Customer"
        : customerName.trim() || "Umum";

    const firstItemName = cart[0]?.name || "Item";
    const label = `${customerLabel} · ${firstItemName}${
      cart.length > 1 ? ` +${cart.length - 1}` : ""
    }`;

    const snapshot: HeldCartSnapshot = {
      id: createHeldCartId(),
      label,
      createdAt: new Date().toISOString(),
      customerMode,
      selectedCustomerId,
      customerName,
      cart: cloneCartItems(cart),
      invoiceDiscount,
      paymentMethod,
      paidAmount,
      paymentType,
      splitPayments: { ...splitPayments },
      dueDate: dueDate ? dueDate.toISOString() : null,
      thrProductAllocations,
      productThrDisabled,
      productThrDisableReason,
      thrPackageEntries,
    };

    setHeldCarts((current) => [snapshot, ...current].slice(0, 20));
    resetActiveCartInput();
    setHeldCartPanelOpen(true);

    toast.success(
      "Keranjang di-hold",
      "Transaksi sementara disimpan. Kamu bisa melayani customer lain dulu.",
    );
  };

  const restoreHeldCart = (snapshot: HeldCartSnapshot) => {
    setCheckoutOpen(false);
    setCart(cloneCartItems(snapshot.cart));
    setSelectedPackageIndexes([]);
    setPackagePrice(0);
    setEditingPriceIndex(null);
    setBundleOpen(false);
    setInvoiceDiscount(Number(snapshot.invoiceDiscount || 0));
    setPaymentMethod(snapshot.paymentMethod || "");
    setPaidAmount(Number(snapshot.paidAmount || 0));
    setPaymentType(snapshot.paymentType || "PAID");
    setSplitPayments({
      CASH: Number(snapshot.splitPayments?.CASH || 0),
      TRANSFER: Number(snapshot.splitPayments?.TRANSFER || 0),
      QRIS: Number(snapshot.splitPayments?.QRIS || 0),
      DEBIT: Number(snapshot.splitPayments?.DEBIT || 0),
    });
    setProductThrDisabled(Boolean(snapshot.productThrDisabled));
    setProductThrDisableReason(
      snapshot.productThrDisableReason || "Harga khusus customer; THR tidak diberikan",
    );
    setCommercialReceiptSelection(null);
    setCommercialReceiptContext(null);
    setCommercialReceiptOpen(false);
    setThrProductAllocations(snapshot.thrProductAllocations || []);
    setThrPackageEntries(snapshot.thrPackageEntries || []);
    setDueDate(snapshot.dueDate ? new Date(snapshot.dueDate) : null);
    setCustomerMode(snapshot.customerMode || "UMUM");
    setSelectedCustomerId(snapshot.selectedCustomerId || null);
    setCustomerName(snapshot.customerName || "Umum");
    setLastReceipt(null);
    setPendingSalePayload(null);
  };

  const handleResumeHeldCart = async (snapshot: HeldCartSnapshot) => {
    // Refuse legacy markup drafts before replacing the active cart or deleting
    // the held snapshot. Ordinary held carts retain their original flow.
    const hasLegacyMarkupSnapshot =
      !Array.isArray(snapshot.cart) ||
      snapshot.cart.some((item) =>
        !item ||
        Boolean(item.is_markup || item.package_is_markup) ||
        Number(item.markup_amount || 0) !== 0 ||
        Number(item.package_markup_amount || 0) !== 0,
      ) ||
      (snapshot.markupPaymentMode != null &&
        String(snapshot.markupPaymentMode).trim().toUpperCase() !== "PRINT_ONLY") ||
      (snapshot.thrProductFundingSource != null &&
        String(snapshot.thrProductFundingSource).trim().toUpperCase() !== "STORE_PROFIT") ||
      Boolean(snapshot.customPrintEnabled) ||
      (snapshot.customPrintItems != null &&
        (!Array.isArray(snapshot.customPrintItems) || snapshot.customPrintItems.length > 0));
    if (hasLegacyMarkupSnapshot) {
      toast.warning(
        "Keranjang hold lama tidak didukung",
        "Draft tetap tersimpan dan keranjang aktif tidak berubah. Buat keranjang Commercial baru tanpa format transaksi atau nota khusus lama.",
      );
      return;
    }

    if (cart.length > 0) {
      const confirmed = await confirm({
        title: "Ganti keranjang aktif?",
        message:
          "Keranjang yang sedang aktif akan diganti dengan keranjang hold yang dipilih.",
        confirmText: "Ganti",
        cancelText: "Batal",
        variant: "warning",
      });

      if (!confirmed) return;
    }

    restoreHeldCart(snapshot);
    setHeldCarts((current) =>
      current.filter((item) => item.id !== snapshot.id),
    );
    setHeldCartPanelOpen(false);

    toast.success(
      "Keranjang dilanjutkan",
      "Item hold sudah dikembalikan ke POS.",
    );
  };

  const handleDeleteHeldCart = async (snapshot: HeldCartSnapshot) => {
    const confirmed = await confirm({
      title: "Hapus hold cart?",
      message: `Keranjang ${snapshot.label} akan dihapus dari daftar hold.`,
      confirmText: "Hapus",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    setHeldCarts((current) =>
      current.filter((item) => item.id !== snapshot.id),
    );

    toast.success("Hold cart dihapus", "Keranjang hold sudah dibuang.");
  };

  const closeReceiptPreview = () => {
    if (loading || printingReceipt) return;
    if (pendingSalePayload && saleOutcomeUncertainRef.current) {
      toast.warning(
        "Status transaksi belum pasti",
        "Preview tidak boleh ditutup sebelum retry berhasil. Periksa histori jika terjadi gangguan berulang.",
      );
      return;
    }

    setLastReceipt(null);
    setPendingSalePayload(null);
  };

  const printReceiptPreview = () => {
    if (loading || printingReceipt) return;

    setPrintingReceipt(true);

    void processPendingSaleAndPrint().finally(() => {
      window.setTimeout(() => {
        setPrintingReceipt(false);
      }, 1200);
    });
  };

  return (
    <div className="studio-pos forma-pos bqfo-pos pos-no-outer-scroll pos-page-shell flex h-full min-h-0 overflow-hidden" data-mobile-panel={studioPosPanel}>
      <style>{`
        .pos-no-outer-scroll {
          height: 100%;
          max-height: 100%;
        }

        .pos-no-outer-scroll > * {
          min-height: 0;
        }

        .pos-no-outer-scroll .pos-scroll-area {
          min-height: 0;
          overscroll-behavior: contain;
        }

        .pos-category-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgb(var(--btp-border)) transparent;
        }

        .pos-category-scroll::-webkit-scrollbar {
          height: 4px;
        }

        .pos-category-scroll::-webkit-scrollbar-track {
          background: transparent;
        }

        .pos-category-scroll::-webkit-scrollbar-thumb {
          border-radius: 999px;
          background: rgb(var(--btp-border));
        }



        /* Bubiq print preview: single source from Printer Profile variables. */
        .pos-print-preview-card,
        .sale-print-preview-card {
          display: flex;
          max-height: calc(100dvh - 2rem);
          flex-direction: column;
          overflow: hidden;
        }

        .pos-print-preview-paper,
        .sale-print-preview-paper {
          width: var(--ncr-profile-paper-width, 76mm) !important;
          min-width: var(--ncr-profile-paper-width, 76mm) !important;
          max-width: var(--ncr-profile-paper-width, 76mm) !important;
          box-sizing: border-box !important;
          padding: var(--ncr-profile-margin-top, 2mm) 0 var(--ncr-profile-margin-bottom, 10mm) 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
          overflow: auto !important;
        }

        .pos-print-preview-paper > .hidden,
        .sale-print-preview-paper > .hidden,
        .pos-print-preview-paper > .receipt-print.hidden,
        .sale-print-preview-paper > .receipt-print.hidden,
        .pos-print-preview-paper > [hidden],
        .sale-print-preview-paper > [hidden] {
          display: block !important;
        }

        .pos-print-preview-paper .receipt-print,
        .sale-print-preview-paper .receipt-print {
          display: block !important;
          width: var(--ncr-profile-content-width, 62mm) !important;
          min-width: var(--ncr-profile-content-width, 62mm) !important;
          max-width: var(--ncr-profile-content-width, 62mm) !important;
          margin: 0 !important;
          margin-left: var(--ncr-profile-margin-left, 7mm) !important;
          margin-right: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
          overflow: visible !important;
        }

        .pos-print-preview-paper .ncr-receipt,
        .sale-print-preview-paper .ncr-receipt {
          box-sizing: border-box !important;
          width: var(--ncr-profile-content-width, 62mm) !important;
          min-width: var(--ncr-profile-content-width, 62mm) !important;
          max-width: var(--ncr-profile-content-width, 62mm) !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
          font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
          font-size: var(--ncr-profile-font-size, 8.7pt) !important;
          line-height: var(--ncr-profile-line-height, 1.15) !important;
          font-weight: 700 !important;
          font-variant-numeric: tabular-nums !important;
          letter-spacing: 0.04px !important;
          overflow: visible !important;
        }

        .pos-print-preview-paper .ncr-receipt *,
        .sale-print-preview-paper .ncr-receipt * {
          color: #000000 !important;
          box-sizing: border-box !important;
          box-shadow: none !important;
          text-shadow: none !important;
        }

        .pos-print-preview-paper .ncr-center,
        .sale-print-preview-paper .ncr-center {
          text-align: center !important;
        }

        .pos-print-preview-paper .ncr-store-logo,
        .sale-print-preview-paper .ncr-store-logo {
          width: var(--ncr-profile-logo-size, 7mm) !important;
          max-width: var(--ncr-profile-logo-size, 7mm) !important;
          height: auto !important;
          display: block !important;
          margin: 0 auto 0.8mm !important;
          object-fit: contain !important;
          filter: grayscale(1) contrast(1.45) !important;
        }

        .pos-print-preview-paper .ncr-store-name,
        .sale-print-preview-paper .ncr-store-name {
          margin: 0 !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 2.2pt), 10.4pt) !important;
          line-height: 1.05 !important;
          font-weight: 800 !important;
          text-align: center !important;
        }

        .pos-print-preview-paper .ncr-title,
        .sale-print-preview-paper .ncr-title {
          margin: 0 !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 1.8pt), 9.8pt) !important;
          line-height: 1.12 !important;
          font-weight: 800 !important;
          text-align: center !important;
        }

        .pos-print-preview-paper .ncr-store-info,
        .sale-print-preview-paper .ncr-store-info,
        .pos-print-preview-paper .ncr-meta,
        .sale-print-preview-paper .ncr-meta,
        .pos-print-preview-paper .ncr-items,
        .sale-print-preview-paper .ncr-items,
        .pos-print-preview-paper .ncr-summary,
        .sale-print-preview-paper .ncr-summary,
        .pos-print-preview-paper .ncr-footer,
        .sale-print-preview-paper .ncr-footer {
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 0.2pt), 8.1pt) !important;
          line-height: 1.12 !important;
        }

        .pos-print-preview-paper .ncr-store-info p,
        .sale-print-preview-paper .ncr-store-info p,
        .pos-print-preview-paper .ncr-meta p,
        .sale-print-preview-paper .ncr-meta p,
        .pos-print-preview-paper .ncr-footer p,
        .sale-print-preview-paper .ncr-footer p {
          margin: 0 !important;
          overflow-wrap: anywhere !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-rule,
        .sale-print-preview-paper .ncr-rule {
          height: 1px !important;
          margin: 1mm 0 !important;
          overflow: hidden !important;
          border-top: 1px dashed #000000 !important;
          color: transparent !important;
          font-size: 0 !important;
          line-height: 0 !important;
        }

        .pos-print-preview-paper .ncr-meta-row,
        .sale-print-preview-paper .ncr-meta-row,
        .pos-print-preview-paper .ncr-item-detail,
        .sale-print-preview-paper .ncr-item-detail,
        .pos-print-preview-paper .ncr-summary-row,
        .sale-print-preview-paper .ncr-summary-row {
          display: grid !important;
          grid-template-columns: minmax(0, 1fr) max-content !important;
          column-gap: 1.5mm !important;
          align-items: start !important;
          line-height: 1.12 !important;
          margin: 0 !important;
        }

        .pos-print-preview-paper .ncr-meta-row span:first-child,
        .sale-print-preview-paper .ncr-meta-row span:first-child,
        .pos-print-preview-paper .ncr-item-detail span:first-child,
        .sale-print-preview-paper .ncr-item-detail span:first-child,
        .pos-print-preview-paper .ncr-summary-row span:first-child,
        .sale-print-preview-paper .ncr-summary-row span:first-child,
        .pos-print-preview-paper .ncr-summary-row strong:first-child,
        .sale-print-preview-paper .ncr-summary-row strong:first-child {
          min-width: 0 !important;
          overflow-wrap: anywhere !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-meta-row span:last-child,
        .sale-print-preview-paper .ncr-meta-row span:last-child,
        .pos-print-preview-paper .ncr-item-detail span:last-child,
        .sale-print-preview-paper .ncr-item-detail span:last-child,
        .pos-print-preview-paper .ncr-summary-row span:last-child,
        .sale-print-preview-paper .ncr-summary-row span:last-child,
        .pos-print-preview-paper .ncr-summary-row strong:last-child,
        .sale-print-preview-paper .ncr-summary-row strong:last-child {
          white-space: nowrap !important;
          text-align: right !important;
        }

        .pos-print-preview-paper .ncr-item,
        .sale-print-preview-paper .ncr-item {
          margin: 0 0 0.7mm !important;
        }

        .pos-print-preview-paper .ncr-item-name,
        .sale-print-preview-paper .ncr-item-name {
          margin: 0 !important;
          font-size: 0.95em !important;
          line-height: 1.12 !important;
          font-weight: 800 !important;
          overflow-wrap: anywhere !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-grand-total,
        .sale-print-preview-paper .ncr-grand-total {
          font-size: 1.08em !important;
          line-height: 1.12 !important;
          font-weight: 800 !important;
          margin: 0.5mm 0 !important;
        }

        .pos-print-preview-paper .ncr-footer,
        .sale-print-preview-paper .ncr-footer {
          margin-top: 1.2mm !important;
          padding-bottom: 0 !important;
          text-align: center !important;
        }

        @media print {
          @page { size: 76mm auto; margin: 0; }

          html,
          body {
            width: auto !important;
            min-width: 0 !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
          }

          body * {
            visibility: hidden !important;
          }

          .pos-print-preview-shell,
          .sale-print-preview-shell,
          .pos-print-preview-paper,
          .sale-print-preview-paper,
          .pos-print-preview-paper *,
          .sale-print-preview-paper * {
            visibility: visible !important;
          }

          .pos-print-preview-shell,
          .sale-print-preview-shell {
            position: static !important;
            display: block !important;
            inset: auto !important;
            width: auto !important;
            min-height: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            background: #ffffff !important;
            backdrop-filter: none !important;
            overflow: visible !important;
          }

          .pos-print-preview-card,
          .sale-print-preview-card {
            display: block !important;
            width: auto !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            background: #ffffff !important;
            box-shadow: none !important;
            overflow: visible !important;
          }

          .pos-print-preview-actions,
          .sale-print-preview-actions {
            display: none !important;
          }

          .pos-print-preview-paper,
          .sale-print-preview-paper {
            width: var(--ncr-profile-paper-width, 76mm) !important;
            min-width: var(--ncr-profile-paper-width, 76mm) !important;
            max-width: var(--ncr-profile-paper-width, 76mm) !important;
            box-sizing: border-box !important;
            margin: 0 !important;
            padding: var(--ncr-profile-margin-top, 2mm) 0 var(--ncr-profile-margin-bottom, 10mm) 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
          }
        }



        /* =========================================================
           BUBIQ FINAL PRINT REBUILD - TM-U220 76mm
           Tujuan: hasil akhir print stabil, center, jelas, tidak crop.
           Jangan gabungkan dengan rule printer-profile lama.
           ========================================================= */
        :root {
          --bubiq-final-paper-width: var(--ncr-profile-paper-width, 76mm);
          --bubiq-final-content-width: var(--ncr-profile-content-width, 62mm);
          --bubiq-final-top-gap: var(--ncr-profile-margin-top, 1.5mm);
          --bubiq-final-bottom-gap: var(--ncr-profile-margin-bottom, 10mm);
          --bubiq-final-logo-size: var(--ncr-profile-logo-size, 19mm);
          --bubiq-final-font-size: var(--ncr-profile-font-size, 8.15pt);
          --bubiq-final-line-height: var(--ncr-profile-line-height, 1.12);
        }

        .pos-print-preview-paper,
        .sale-print-preview-paper {
          display: block !important;
          width: var(--bubiq-final-paper-width) !important;
          min-width: var(--bubiq-final-paper-width) !important;
          max-width: var(--bubiq-final-paper-width) !important;
          box-sizing: border-box !important;
          padding: var(--bubiq-final-top-gap) 0 var(--bubiq-final-bottom-gap) 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
          overflow-x: hidden !important;
          overflow-y: auto !important;
          background: #ffffff !important;
          color: #000000 !important;
        }

        .pos-print-preview-paper > .hidden,
        .sale-print-preview-paper > .hidden,
        .pos-print-preview-paper > .receipt-print.hidden,
        .sale-print-preview-paper > .receipt-print.hidden,
        .pos-print-preview-paper .receipt-print,
        .sale-print-preview-paper .receipt-print {
          display: block !important;
          visibility: visible !important;
          width: var(--bubiq-final-content-width) !important;
          min-width: var(--bubiq-final-content-width) !important;
          max-width: var(--bubiq-final-content-width) !important;
          box-sizing: border-box !important;
          margin: 0 !important;
          margin-left: var(--ncr-profile-margin-left, 7mm) !important;
          margin-right: 0 !important;
          padding: 0 !important;
          overflow: visible !important;
          background: #ffffff !important;
          color: #000000 !important;
        }

        .pos-print-preview-paper .ncr-receipt,
        .sale-print-preview-paper .ncr-receipt {
          display: block !important;
          width: var(--bubiq-final-content-width) !important;
          min-width: var(--bubiq-final-content-width) !important;
          max-width: var(--bubiq-final-content-width) !important;
          box-sizing: border-box !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: visible !important;
          background: #ffffff !important;
          color: #000000 !important;
          font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
          font-size: var(--bubiq-final-font-size) !important;
          line-height: var(--bubiq-final-line-height) !important;
          font-weight: 700 !important;
          letter-spacing: 0.04px !important;
          font-variant-numeric: tabular-nums !important;
        }

        .pos-print-preview-paper .ncr-receipt *,
        .sale-print-preview-paper .ncr-receipt * {
          box-sizing: border-box !important;
          color: #000000 !important;
          background: transparent !important;
          box-shadow: none !important;
          text-shadow: none !important;
        }

        .pos-print-preview-paper .ncr-center,
        .sale-print-preview-paper .ncr-center {
          text-align: center !important;
        }

        .pos-print-preview-paper .ncr-store-logo,
        .sale-print-preview-paper .ncr-store-logo {
          display: block !important;
          width: var(--bubiq-final-logo-size) !important;
          max-width: var(--bubiq-final-logo-size) !important;
          height: auto !important;
          max-height: var(--bubiq-final-logo-size) !important;
          object-fit: contain !important;
          margin: 0 auto 1mm !important;
          filter: grayscale(1) contrast(1.8) !important;
        }

        .pos-print-preview-paper .ncr-store-name,
        .sale-print-preview-paper .ncr-store-name {
          margin: 0 !important;
          text-align: center !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 2.2pt), 10.4pt) !important;
          font-weight: 800 !important;
          line-height: 1.06 !important;
          text-transform: uppercase !important;
          overflow-wrap: break-word !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-title,
        .sale-print-preview-paper .ncr-title {
          margin: 0 !important;
          text-align: center !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 1.8pt), 9.8pt) !important;
          font-weight: 800 !important;
          line-height: 1.12 !important;
        }

        .pos-print-preview-paper .ncr-store-info,
        .sale-print-preview-paper .ncr-store-info {
          margin-top: 0.6mm !important;
          text-align: center !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 0.35pt), 8.2pt) !important;
          font-weight: 800 !important;
          line-height: 1.12 !important;
        }

        .pos-print-preview-paper .ncr-store-info p,
        .sale-print-preview-paper .ncr-store-info p,
        .pos-print-preview-paper .ncr-meta p,
        .sale-print-preview-paper .ncr-meta p,
        .pos-print-preview-paper .ncr-footer p,
        .sale-print-preview-paper .ncr-footer p {
          margin: 0 !important;
          padding: 0 !important;
          overflow-wrap: break-word !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-rule,
        .sale-print-preview-paper .ncr-rule {
          display: block !important;
          width: 100% !important;
          height: 1px !important;
          min-height: 1px !important;
          margin: 1mm 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          border-top: 1px dashed #000000 !important;
          color: transparent !important;
          font-size: 0 !important;
          line-height: 0 !important;
          white-space: nowrap !important;
        }

        .pos-print-preview-paper .ncr-meta,
        .sale-print-preview-paper .ncr-meta,
        .pos-print-preview-paper .ncr-items,
        .sale-print-preview-paper .ncr-items,
        .pos-print-preview-paper .ncr-summary,
        .sale-print-preview-paper .ncr-summary,
        .pos-print-preview-paper .ncr-footer,
        .sale-print-preview-paper .ncr-footer {
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 0.2pt), 8.1pt) !important;
          font-weight: 750 !important;
          line-height: 1.14 !important;
        }

        .pos-print-preview-paper .ncr-meta-row,
        .sale-print-preview-paper .ncr-meta-row,
        .pos-print-preview-paper .ncr-item-detail,
        .sale-print-preview-paper .ncr-item-detail,
        .pos-print-preview-paper .ncr-summary-row,
        .sale-print-preview-paper .ncr-summary-row {
          display: grid !important;
          grid-template-columns: minmax(0, 1fr) max-content !important;
          column-gap: 1.2mm !important;
          align-items: start !important;
          margin: 0 !important;
          padding: 0 !important;
          line-height: 1.14 !important;
        }

        .pos-print-preview-paper .ncr-meta-row span:first-child,
        .sale-print-preview-paper .ncr-meta-row span:first-child,
        .pos-print-preview-paper .ncr-item-detail span:first-child,
        .sale-print-preview-paper .ncr-item-detail span:first-child,
        .pos-print-preview-paper .ncr-summary-row span:first-child,
        .sale-print-preview-paper .ncr-summary-row span:first-child,
        .pos-print-preview-paper .ncr-summary-row strong:first-child,
        .sale-print-preview-paper .ncr-summary-row strong:first-child {
          min-width: 0 !important;
          overflow-wrap: break-word !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-meta-row span:last-child,
        .sale-print-preview-paper .ncr-meta-row span:last-child,
        .pos-print-preview-paper .ncr-item-detail span:last-child,
        .sale-print-preview-paper .ncr-item-detail span:last-child,
        .pos-print-preview-paper .ncr-summary-row span:last-child,
        .sale-print-preview-paper .ncr-summary-row span:last-child,
        .pos-print-preview-paper .ncr-summary-row strong:last-child,
        .sale-print-preview-paper .ncr-summary-row strong:last-child {
          white-space: nowrap !important;
          text-align: right !important;
        }

        .pos-print-preview-paper .ncr-item,
        .sale-print-preview-paper .ncr-item {
          margin: 0 0 0.8mm !important;
          padding: 0 !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }

        .pos-print-preview-paper .ncr-item-name,
        .sale-print-preview-paper .ncr-item-name {
          margin: 0 !important;
          padding: 0 !important;
          font-size: 8.5pt !important;
          font-weight: 800 !important;
          line-height: 1.12 !important;
          overflow-wrap: break-word !important;
          word-break: normal !important;
        }

        .pos-print-preview-paper .ncr-grand-total,
        .sale-print-preview-paper .ncr-grand-total {
          margin: 0.6mm 0 !important;
          font-size: max(calc(var(--ncr-profile-font-size, 8.7pt) + 1.8pt), 9.8pt) !important;
          font-weight: 800 !important;
          line-height: 1.15 !important;
        }

        .pos-print-preview-paper .ncr-footer,
        .sale-print-preview-paper .ncr-footer {
          margin-top: 1.2mm !important;
          padding-bottom: 0 !important;
          text-align: center !important;
          font-size: 8.35pt !important;
          line-height: 1.15 !important;
        }

        /* Preview modal only:
           konten cukup diberi margin di wrapper .receipt-print.
           Jangan beri margin kiri lagi ke .ncr-receipt, karena itu membuat isi nota
           terdorong ke kanan dan terpotong di modal preview. */
        @media screen {
          .pos-print-preview-paper,
          .sale-print-preview-paper {
            display: block !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
          }

          .pos-print-preview-paper .receipt-print,
          .sale-print-preview-paper .receipt-print {
            margin-left: var(--ncr-profile-margin-left, 7mm) !important;
            margin-right: var(--ncr-profile-margin-right, 7mm) !important;
          }

          .pos-print-preview-paper .ncr-receipt,
          .sale-print-preview-paper .ncr-receipt {
            margin-left: 0 !important;
            margin-right: 0 !important;
          }
        }


        /* =========================================================
           PREVIEW MODAL ONLY - CENTER SAFE / NO RIGHT CROP
           Ini hanya tampilan modal POS/SaleDetail. Hasil print fisik tetap
           pakai isolated iframe dan CSS getBubiqReceiptPrintHtml.
           ========================================================= */
        @media screen {
          .pos-print-preview-paper,
          .sale-print-preview-paper {
            --bubiq-preview-paper-width: var(--ncr-profile-paper-width, 76mm);
            --bubiq-preview-content-width: min(var(--ncr-profile-content-width, 62mm), 60mm);
            display: block !important;
            width: var(--bubiq-preview-paper-width) !important;
            min-width: 0 !important;
            max-width: min(var(--bubiq-preview-paper-width), calc(100vw - 4rem)) !important;
            box-sizing: border-box !important;
            margin-inline: auto !important;
            padding: max(var(--ncr-profile-margin-top, 1.5mm), 1.5mm) 0 max(var(--ncr-profile-margin-bottom, 10mm), 8mm) 0 !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            background: #ffffff !important;
            color: #000000 !important;
          }

          .pos-print-preview-paper > .hidden,
          .sale-print-preview-paper > .hidden,
          .pos-print-preview-paper > .receipt-print.hidden,
          .sale-print-preview-paper > .receipt-print.hidden,
          .pos-print-preview-paper .receipt-print,
          .sale-print-preview-paper .receipt-print {
            display: block !important;
            visibility: visible !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
            color: #000000 !important;
          }

          .pos-print-preview-paper .ncr-receipt,
          .sale-print-preview-paper .ncr-receipt {
            display: block !important;
            width: var(--bubiq-preview-content-width) !important;
            min-width: 0 !important;
            max-width: calc(100% - 14mm) !important;
            box-sizing: border-box !important;
            margin-left: auto !important;
            margin-right: auto !important;
            padding: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
            color: #000000 !important;
          }

          .pos-print-preview-paper .ncr-rule,
          .sale-print-preview-paper .ncr-rule,
          .pos-print-preview-paper .ncr-meta-row,
          .sale-print-preview-paper .ncr-meta-row,
          .pos-print-preview-paper .ncr-item-detail,
          .sale-print-preview-paper .ncr-item-detail,
          .pos-print-preview-paper .ncr-summary-row,
          .sale-print-preview-paper .ncr-summary-row {
            width: 100% !important;
            max-width: 100% !important;
          }
        }

        @media print {
          @page { size: 76mm auto; margin: 0; }

          html,
          body,
          #root {
            width: var(--bubiq-final-paper-width) !important;
            min-width: var(--bubiq-final-paper-width) !important;
            max-width: var(--bubiq-final-paper-width) !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
          }

          body * { visibility: hidden !important; }

          .pos-print-preview-shell,
          .sale-print-preview-shell,
          .pos-print-preview-card,
          .sale-print-preview-card,
          .pos-print-preview-paper,
          .sale-print-preview-paper,
          .pos-print-preview-paper *,
          .sale-print-preview-paper * {
            visibility: visible !important;
          }

          .pos-print-preview-shell,
          .sale-print-preview-shell,
          .pos-print-preview-card,
          .sale-print-preview-card {
            position: static !important;
            inset: auto !important;
            display: block !important;
            width: var(--bubiq-final-paper-width) !important;
            min-width: var(--bubiq-final-paper-width) !important;
            max-width: var(--bubiq-final-paper-width) !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            background: #ffffff !important;
            transform: none !important;
            overflow: visible !important;
            backdrop-filter: none !important;
          }

          .pos-print-preview-actions,
          .sale-print-preview-actions,
          .pos-print-preview-card > div:first-child,
          .sale-print-preview-card > div:first-child {
            display: none !important;
            visibility: hidden !important;
          }

          .pos-print-preview-paper,
          .sale-print-preview-paper {
            position: static !important;
            inset: auto !important;
            display: block !important;
            width: var(--bubiq-final-paper-width) !important;
            min-width: var(--bubiq-final-paper-width) !important;
            max-width: var(--bubiq-final-paper-width) !important;
            margin: 0 !important;
            padding: var(--bubiq-final-top-gap) 0 var(--bubiq-final-bottom-gap) 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: visible !important;
            transform: none !important;
          }

          .pos-print-preview-paper .receipt-print,
          .sale-print-preview-paper .receipt-print,
          .pos-print-preview-paper .receipt-print.hidden,
          .sale-print-preview-paper .receipt-print.hidden,
          .receipt-print.hidden,
          .receipt-print {
            position: static !important;
            inset: auto !important;
            display: block !important;
            visibility: visible !important;
            width: var(--bubiq-final-content-width) !important;
            min-width: var(--bubiq-final-content-width) !important;
            max-width: var(--bubiq-final-content-width) !important;
            margin: 0 !important;
            margin-left: var(--ncr-profile-margin-left, 7mm) !important;
            margin-right: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: visible !important;
            transform: none !important;
          }
        }

      `}</style>
      <section className="forma-pos-intro">
        <div><h1 className="bubiq-display">Kasir</h1><p>Penjualan baru</p></div>
        <div className="studio-pos-mobile-switch" role="group" aria-label="Panel kasir">
          <button type="button" aria-pressed={studioPosPanel === "catalog"} onClick={() => setStudioPosPanel("catalog")}>Barang</button>
          <button type="button" aria-pressed={studioPosPanel === "cart"} onClick={() => setStudioPosPanel("cart")}>Keranjang ({cart.length}) <span>{formatRupiah(actualPaymentTarget)}</span></button>
        </div>
        <span className="forma-search-shortcut"><kbd>/</kbd> cari barang</span>
      </section>
      <div className="bqfo-pos-catalog pos-pane flex min-h-0 w-[45%] flex-col overflow-hidden border-r">
        <div className="bqfo-pos-pane-head shrink-0 space-y-3 border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.72)] p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />

            <input
              ref={formaSearchRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] pos-control-surface pl-10 pr-4 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
              aria-label="Cari barang"
              placeholder="Cari nama, SKU, kategori, tipe pompa, atau satuan..."
            />
          </div>

          <div className="forma-catalog-label"><h2>Temukan produk <small>· {filteredProducts.length} produk</small></h2>
          <div className="pos-category-scroll -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {productCategories.map((category) => {
              const active = selectedCategory === category;

              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setSelectedCategory(category)}
                  aria-pressed={active}
                  className={`shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-bold leading-none transition ${
                    active
                      ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                      : "bg-[rgb(var(--btp-surface-2)/0.60)] text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.88)] hover:text-[rgb(var(--btp-text))]"
                  }`}
                >
                  {category === "ALL" ? "Semua" : category}
                </button>
              );
            })}
          </div>
          </div>
        </div>

        <div className="pos-scroll-area min-h-0 flex-1 overflow-y-auto p-4">
          <div className="bqfo-pos-product-grid grid grid-cols-3 items-stretch gap-2.5">
            {filteredProducts.map((product) => {
              const serviceProduct = isServiceProduct(product);
              const isOutOfStock =
                !serviceProduct && Number(product.stock || 0) <= 0;
              const preferredUnit = getPreferredUnit(product);
              const price = preferredUnit
                ? getProductUnitPrice(product, preferredUnit, customerMode)
                : 0;
              const cartQty = cart
                .filter((item) => item.product_id === product.id && !item.group_name)
                .reduce((sum, item) => sum + Number(item.qty || 0), 0);
                
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => {
                    if (isOutOfStock) {
                      toast.warning(
                        "Stock Habis",
                        `${product.name} tidak bisa ditambahkan ke keranjang.`
                      );
                      return;
                    }

                    addToCart(product);
                  }}
                  disabled={isOutOfStock}
                  data-in-cart={cartQty > 0}
                  className={`pos-product-card group relative flex min-h-[178px] cursor-pointer flex-col overflow-hidden rounded-2xl border p-3 text-left transition-all duration-200 ${
                    isOutOfStock
                      ? "cursor-not-allowed border-[rgb(var(--btp-border))] pos-control-surface opacity-40"
                      : cartQty > 0
                      ? `
                          border-[rgb(var(--btp-primary-border))]
                          pos-active-surface
                          shadow-[0_12px_28px_rgb(var(--btp-primary-glow))]
                          hover:-translate-y-1
                          hover:shadow-[0_16px_34px_rgb(var(--btp-primary-glow))]
                        `
                      : `
                          border-[rgb(var(--btp-border))]
                          pos-control-surface
                          hover:-translate-y-1
                          hover:border-[rgb(var(--btp-primary-border))]
                          hover:pos-active-surface
                          hover:shadow-[0_16px_34px_rgb(24_31_42_/_0.10)]
                        `
                  }`}
                >
                  <div className="studio-product-meta"><span className="bubiq-mono">{product.sku}</span><span>{getProductCategoryName(product)}</span></div>
                  <p
                    title={product.name}
                    className="bqfo-pos-product-name min-h-[54px] whitespace-normal break-words text-[13px] font-semibold leading-[1.3] text-[rgb(var(--btp-text-muted))]"
                  >
                    {product.name}
                  </p>

                  <p className="pos-product-price number-display mt-auto flex min-h-[22px] items-end pt-3 text-[13px] font-bold leading-none btp-accent-text">
                    {formatRupiah(price)}
                    {preferredUnit && (
                      <span className="pos-product-price-unit ml-1 shrink-0 text-[8px] font-bold uppercase text-[rgb(var(--btp-text-soft))]">
                        / {preferredUnit.unit_name}
                      </span>
                    )}
                  </p>

                  <div className="bqfo-pos-stock-row mt-2 flex min-h-[24px] items-center gap-2">
                    <span
                      className={`min-w-0 flex-1 whitespace-normal break-words text-[10px] ${
                        serviceProduct
                          ? "text-emerald-400"
                          : Number(product.stock || 0) <= 5
                            ? "text-rose-400"
                            : "text-[rgb(var(--btp-text-soft))]"
                      }`}
                    >
                      {serviceProduct
                        ? "Jasa / Non-Stok"
                        : formatProductStock(product)}
                    </span>

                    <div className="ml-auto flex items-center gap-1">
                      {cartQty > 0 && (
                        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[rgb(var(--btp-primary))] px-1.5 text-sm font-medium text-[rgb(var(--btp-text))]">
                          {cartQty}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="forma-add-icon" aria-hidden="true"><Plus size={18}/></span>
                </button>
              );
            })}
          </div>

          {filteredProducts.length === 0 && (
            <div className="py-16 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Produk tidak ditemukan
            </div>
          )}
        </div>
      </div>

      <div className="bqfo-pos-cart pos-pane flex min-h-0 w-[32%] flex-col overflow-hidden border-r">
      <div className="bqfo-pos-pane-head flex shrink-0 items-center justify-between border-b border-[rgb(var(--btp-border))] px-6 py-4">
        <div><h2>Keranjang ({cart.length})</h2><span className="forma-cart-label">{customerMode === "LANGGANAN" ? "Harga langganan" : "Harga umum"}</span></div>

        <div className="flex items-center gap-2">
          {heldCarts.length > 0 && (
            <button
              type="button"
              onClick={() => setHeldCartPanelOpen((current) => !current)}
              className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[10px] font-black transition ${
                heldCartPanelOpen
                  ? "border-amber-400/35 bg-amber-400/15 text-amber-300 shadow-[0_0_22px_rgba(251,191,36,0.10)]"
                  : "border-amber-400/18 bg-amber-400/[0.07] text-amber-300 hover:bg-amber-400/[0.12]"
              }`}
            >
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-300 px-1 text-[9px] font-black text-slate-950">
                {heldCarts.length}
              </span>
              Hold Cart
            </button>
          )}


          {cart.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                const confirmed = await confirm({
                  title: "Kosongkan keranjang?",
                  message:
                    "Semua item yang ada di keranjang akan dihapus dan tidak dapat dikembalikan.",
                  confirmText: "Kosongkan",
                  cancelText: "Batal",
                  variant: "danger",
                });

                if (!confirmed) return;

                setCart([]);
                setCartQtyDraft({});
                setSelectedPackageIndexes([]);
                setPackagePrice(0);
              }}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-rose-400/15 bg-rose-400/[0.06] text-rose-400 transition hover:bg-rose-400/[0.12] hover:text-rose-300"
              aria-label="Kosongkan keranjang"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      <div ref={cartScrollRef} className="live7-cart-scroll pos-scroll-area min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
      <details className="forma-cart-customer"><summary>{customerName.trim() && customerName !== "Umum" ? customerName : "Pelanggan umum"}</summary>
          <div>
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--btp-text-soft))]">
              Customer
            </p>

            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />

              <input
                value={customerName === "Umum" ? "" : customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                }}
                className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] pos-control-surface pl-10 pr-10 text-sm font-medium text-[rgb(var(--btp-text-muted))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))] disabled:opacity-70"
                placeholder="Nama customer (opsional)"
              />

              {(selectedCustomerId || (customerName.trim() && customerName !== "Umum")) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(null);
                    setCustomerName("");
                    setCustomerMode("UMUM");

                    if (paymentType === "DP" || paymentType === "DEBT") {
                      setPaymentType("PAID");
                      setPaymentMethod("");
                    }

                    updateCartPricesByCustomerMode("UMUM");
                  }}
                  className="absolute cursor-pointer right-3 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))] transition hover:text-rose-400"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="mt-3 flex min-w-0 items-start gap-2">
              <div className="min-w-0 flex-1">
                <SearchableSelect
                  value={selectedCustomerId || ""}
                  onChange={(value) => {
                    const nextCustomerId = Number(value || 0) || null;
                    const customer = customers.find((item) => item.id === nextCustomerId) || null;

                    if (!customer) {
                      setSelectedCustomerId(null);
                      setCustomerMode("UMUM");
                      setCustomerName("");
                      updateCartPricesByCustomerMode("UMUM");
                      return;
                    }

                    setSelectedCustomerId(customer.id);
                    setCustomerMode("LANGGANAN");
                    setCustomerName(customer.customer_name);
                    updateCartPricesByCustomerMode("LANGGANAN");
                  }}
                  placeholder="Pilih customer langganan"
                  searchPlaceholder="Cari nama atau telepon..."
                  clearable
                  ariaLabel="Pilih customer langganan POS"
                  options={customers.map((customer) => ({
                    value: customer.id,
                    label: customer.customer_name,
                    description: customer.phone || "Customer terdaftar",
                    searchText: [customer.phone, customer.address].filter(Boolean).join(" "),
                  }))}
                  triggerClassName="min-h-11 py-2 text-xs"
                />
              </div>

              <button
                type="button"
                onClick={() => setQuickCustomerOpen(true)}
                className="flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 text-[10px] font-black btp-accent-text transition hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                title="Tambah customer baru"
              >
                <UserPlus size={14} />
                Baru
              </button>
            </div>
          </div>

</details>
      <div className="studio-pos-price-status">            {customerMode === "LANGGANAN" && selectedCustomerId &&
              (customerPriceState?.customerId !== selectedCustomerId || customerPriceState.loadError) && (
              <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2 text-[11px] text-amber-400">
                {customerPriceState?.customerId === selectedCustomerId && customerPriceState.loadError
                  ? "Harga langganan gagal dimuat; transaksi belum dapat dilanjutkan."
                  : "Memuat harga langganan..."}
                {customerPriceState?.customerId === selectedCustomerId && customerPriceState.loadError && (
                  <button type="button" className="ml-2 cursor-pointer font-bold underline"
                    onClick={() => setCustomerPriceRetry((value) => value + 1)}>
                    Coba lagi
                  </button>
                )}
              </div>
            )}
</div>
      <div className="studio-pos-debt-status">
          {selectedCustomer && Number(selectedCustomer.totalDebt || 0) > 0 && (
            <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.08] px-3 py-2.5">
              <div className="flex items-start gap-2">
                <Info size={15} className="mt-0.5 shrink-0 text-amber-300" />
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-amber-300">
                    Piutang Customer Aktif
                  </p>
                  <p className="mt-1 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                    {selectedCustomer.customer_name} masih punya piutang {formatRupiah(Number(selectedCustomer.totalDebt || 0))}
                    {Number(selectedCustomer.unpaidInvoices || 0) > 0
                      ? ` dari ${selectedCustomer.unpaidInvoices} nota aktif.`
                      : "."}
                  </p>

                  <button
                    type="button"
                    onClick={() => void handleOpenActiveDebts()}
                    disabled={activeDebtLoading}
                    className="mt-3 flex h-9 w-full cursor-pointer items-center justify-center rounded-xl border border-amber-300/25 bg-amber-300/[0.10] px-3 text-[11px] font-black text-amber-300 transition hover:bg-amber-300/[0.16] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {activeDebtLoading ? "Memuat piutang..." : "Kelola Piutang Aktif"}
                  </button>
                </div>
              </div>
            </div>
          )}
      </div>
      {heldCartPanelOpen && (
        <div className="bqfo-pos-held-panel shrink-0 border-b border-amber-400/15 bg-gradient-to-b from-amber-500/[0.09] to-[rgb(var(--btp-surface))/0.40] px-4 py-3 shadow-[inset_0_-1px_0_rgba(251,191,36,0.05)]">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl bg-amber-300 text-slate-950 shadow-[0_12px_30px_rgba(251,191,36,0.18)]">
                  <Box size={15} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-[0.13em] text-amber-300">
                    Antrian Hold Cart
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                    Lanjutkan keranjang yang sempat ditahan saat toko ramai.
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setHeldCartPanelOpen(false)}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-text))]"
              aria-label="Tutup hold cart"
            >
              <X size={14} />
            </button>
          </div>

          {heldCarts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-amber-400/20 bg-[rgb(var(--btp-surface)/0.55)] px-3 py-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
              Belum ada keranjang yang di-hold.
            </div>
          ) : (
            <div className="bqfo-pos-held-list max-h-[min(420px,44dvh)] space-y-2 overflow-y-auto pr-1">
              {heldCarts.map((item, index) => {
                const previewItems = item.cart.slice(0, 3);
                const remainingItems = Math.max(item.cart.length - previewItems.length, 0);

                return (
                  <div
                    key={item.id}
                    className="group rounded-2xl border border-amber-400/15 bg-[rgb(var(--btp-surface)/0.78)] p-3 shadow-[0_14px_34px_rgba(0,0,0,0.12)] transition hover:border-amber-400/28 hover:bg-[rgb(var(--btp-surface))]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 gap-2.5">
                        <span className="mt-0.5 flex h-7 min-w-7 items-center justify-center rounded-xl bg-amber-400/[0.13] text-[10px] font-black text-amber-300 ring-1 ring-amber-300/15">
                          #{index + 1}
                        </span>

                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                            {item.label}
                          </p>
                          <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {item.cart.length} item · {item.customerMode === "LANGGANAN" ? "Langganan" : "Umum"} · {new Date(item.createdAt).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                      </div>

                      <span className="number-display shrink-0 rounded-xl bg-amber-300/[0.10] px-2.5 py-1 text-xs font-black text-amber-300 ring-1 ring-amber-300/15">
                        {formatRupiah(getHeldCartTotal(item.cart, item.invoiceDiscount))}
                      </span>
                    </div>

                    <div className="mt-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-3 py-2">
                      <div className="space-y-1">
                        {previewItems.map((cartItem, itemIndex) => (
                          <div
                            key={`${item.id}-${itemIndex}-${cartItem.product_id}`}
                            className="flex items-start justify-between gap-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]"
                          >
                            <span className="min-w-0 truncate">
                              {cartItem.name}
                            </span>
                            <span className="number-display shrink-0 text-[rgb(var(--btp-text-muted))]">
                              {formatQuantity(Number(cartItem.qty || 0))} {cartItem.unit_name}
                            </span>
                          </div>
                        ))}

                        {remainingItems > 0 && (
                          <p className="text-[10px] font-black text-amber-300">
                            +{remainingItems} item lainnya
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                      <button
                        type="button"
                        onClick={() => void handleResumeHeldCart(item)}
                        className="flex min-h-9 cursor-pointer items-center justify-center rounded-xl bg-amber-300 px-3 text-[11px] font-black text-slate-950 transition hover:bg-amber-200"
                      >
                        Lanjutkan Cart
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteHeldCart(item)}
                        className="flex min-h-9 w-11 cursor-pointer items-center justify-center rounded-xl border border-rose-400/20 bg-rose-400/[0.08] text-rose-300 transition hover:bg-rose-400/[0.14]"
                        aria-label="Hapus hold cart"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {commercialReceiptStale && (
        <div className="mx-4 mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          <p className="font-black">Urutan nota perlu ditinjau ulang</p>
          <p className="mt-1 text-[11px] font-semibold leading-4">
            Data Cart sudah berubah. Urutan nota sebelumnya tidak akan dikirim ke backend.
          </p>
          <button
            type="button"
            onClick={() => void openCommercialReceiptEditor()}
            className="mt-2 cursor-pointer rounded-lg border border-amber-300/45 px-3 py-1.5 text-[11px] font-black hover:bg-amber-300/15"
          >
            Tinjau Atur Nota Cetak
          </button>
        </div>
      )}
        {cart.length === 0 ? (
          <div className="summary-animate flex min-h-[160px] flex-col items-center justify-center space-y-3 py-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-muted">
              <Box className="size-9 text-muted-foreground" />
              
            </div>

            <div>
              <p className="text-xl font-bold text-foreground">
                Keranjang kosong
              </p>
              <p className="mt-1 text-[rgb(var(--btp-text-soft))] text-sm text-muted-foreground">
                Pilih barang dari katalog
              </p>
            </div>
          </div>
        ) : (
          groupedCart.map((group, groupIndex) => {
            const isPackage = !!group.group_name;

            const packageQty = isPackage
              ? Math.min(
                  ...group.items.map((item) => Number(item.qty || 1))
                )
              : 1;

            const packageTotal = isPackage
              ? group.displayPrice * packageQty
              : group.displayPrice;

            const mainItem = group.items[0];

            return (
              <div
                key={groupIndex}
                data-cart-scroll-key={`cart-${mainItem.cartIndex}`}
                className="pos-cart-item group summary-animate rounded-xl border p-3 transition-all duration-150 hover:border-[rgb(var(--btp-primary-border))]"
              >
                <div className="flex items-start gap-3">
                  {!isPackage && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedPackageIndexes.includes(mainItem.cartIndex)) {
                          setSelectedPackageIndexes((prev) =>
                            prev.filter((itemIndex) => itemIndex !== mainItem.cartIndex)
                          );
                        } else {
                          setSelectedPackageIndexes((prev) => [
                            ...prev,
                            mainItem.cartIndex,
                          ]);
                        }
                      }}
                      className={`mt-0.5 cursor-pointer flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        selectedPackageIndexes.includes(mainItem.cartIndex)
                          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] shadow-[0_8px_22px_rgb(var(--btp-primary-glow))]"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] text-transparent hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-primary-soft))]"
                      }`}
                    >
                      <Check size={13} strokeWidth={3} />
                    </button>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="bqfo-pos-cart-name line-clamp-2 text-sm font-semibold leading-tight text-[rgb(var(--btp-text-muted))]">
                          {group.group_name || mainItem.name}
                        </p>

                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[rgb(var(--btp-text-soft))]">
                          {isPackage
                            ? `${group.items.length} Item Paket`
                            : mainItem.item_type === "SERVICE"
                              ? "Jasa / Non-Stok"
                              : mainItem.unit_name}
                        </p>
                        {!isPackage && (() => {
                          const quote = visibleHppQuotes.find((row) => row.cart_index === mainItem.cartIndex);
                          return quote?.price_below_hpp ? (
                            <p className="mt-1 text-[10px] font-bold text-rose-400">⚠ Harga khusus berada di bawah/tepat HPP FIFO. Periksa sebelum jual.</p>
                          ) : quote?.cost_changed ? (
                            <p className="mt-1 text-[10px] font-bold text-amber-400" title="Harga jual tidak berubah otomatis; modal batch FIFO berubah sejak harga disimpan.">
                              ⚠ HPP FIFO berubah — periksa harga
                              {isOwner && quote.previous_hpp != null && quote.current_hpp != null
                                ? ` (${formatRupiah(quote.previous_hpp)} → ${formatRupiah(quote.current_hpp)})`
                                : ""}
                            </p>
                          ) : (quote?.has_saved_price || quote?.has_historical_price) && quote.cost_status === "STOCK_UNAVAILABLE" ? (
                            <p className="mt-1 text-[10px] font-bold text-amber-400">⚠ HPP belum bisa dihitung dari stok FIFO tersedia</p>
                          ) : null;
                        })()}
                        {!isPackage && mainItem.price_source === "CUSTOMER" && (
                          <p className="mt-0.5 text-[10px] font-semibold text-sky-400">Harga khusus disetujui Owner</p>
                        )}
                        {!isPackage && mainItem.price_source === "HISTORY" && (
                          <p className="mt-0.5 text-[10px] font-semibold text-cyan-400">Harga transaksi terakhir customer</p>
                        )}
                      </div>

                      <div className="mt-0.5 flex shrink-0 items-center gap-2">
                        {!isPackage && mainItem.item_type !== "SERVICE" && (
                          <button
                            type="button"
                            onClick={() => void openPriceHistory(mainItem, mainItem.cartIndex)}
                            className="flex h-5 w-5 cursor-pointer items-center justify-center text-[rgb(var(--btp-text-soft))] transition hover:text-[rgb(var(--btp-primary))]"
                            title="Riwayat harga customer"
                            aria-label="Lihat riwayat harga customer"
                          >
                            <Info size={15} strokeWidth={2.3} />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (group.group_name) {
                              const indexesToRemove = group.items.map((item) => item.cartIndex);

                              setCart((prev) =>
                                prev.filter((_, index) => !indexesToRemove.includes(index))
                              );

                              setSelectedPackageIndexes([]);
                              return;
                            }

                            removeCartItem(mainItem.cartIndex);
                          }}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center text-[rgb(var(--btp-text-soft))] transition hover:text-rose-400"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {isPackage && (
                      <div className="mt-2 space-y-1">
                        {group.items.map((subItem) => (
                          <p
                            key={`${subItem.product_id}-${subItem.cartIndex}`}
                            className="truncate text-[10px] text-[rgb(var(--btp-text-soft))]"
                          >
                            • {subItem.name}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="bqfo-pos-cart-qty-price mt-3 flex items-center justify-between gap-3">
                      {!isPackage && mainItem.item_type !== "SERVICE" ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCartItemQty(
                                mainItem.cartIndex,
                                Number(mainItem.qty || 0) - 1,
                              )
                            }
                            className="flex cursor-pointer h-7 w-7 items-center justify-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.88)] hover:text-[rgb(var(--btp-text))]"
                          >
                            <Minus size={12} />
                          </button>

                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              cartQtyDraft[mainItem.cartIndex] ??
                              String(Math.max(Math.floor(Number(mainItem.qty || 0)), 0))
                            }
                            onFocus={(event) => {
                              event.currentTarget.select();
                            }}
                            onChange={(event) => {
                              const nextValue = normalizeIntegerQtyInput(
                                event.target.value,
                              );

                              setCartQtyDraft((current) => ({
                                ...current,
                                [mainItem.cartIndex]: nextValue,
                              }));
                            }}
                            onBlur={() => commitCartQtyDraft(mainItem.cartIndex)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.currentTarget.blur();
                              }

                              if (event.key === "Escape") {
                                clearCartQtyDraft(mainItem.cartIndex);
                                event.currentTarget.blur();
                              }
                            }}
                            aria-label={`Qty ${mainItem.name}`}
                            className="number-display h-7 w-12 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-1 text-center text-sm font-black text-[rgb(var(--btp-text-muted))] outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:bg-[rgb(var(--btp-primary-soft))] focus:text-[rgb(var(--btp-primary))]"
                          />

                          <button
                            type="button"
                            onClick={() =>
                              setCartItemQty(
                                mainItem.cartIndex,
                                Number(mainItem.qty || 0) + 1,
                              )
                            }
                            className="flex cursor-pointer h-7 w-7 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] btp-accent-text transition hover:bg-[rgb(var(--btp-primary-soft))]"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      ) : mainItem.item_type === "SERVICE" ? (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-2.5 py-1.5">
                          <Sparkles size={12} className="text-emerald-400" />
                          <span className="text-[10px] font-black text-emerald-400">
                            Jasa · Qty 1
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-2 py-1 text-[10px] font-bold btp-accent-text">
                            Paket
                          </span>


                        </div>
                      )}

                      {!isPackage && editingPriceIndex === mainItem.cartIndex ? (
                        <input
                          autoFocus
                          type="text"
                          inputMode="numeric"
                          value={formatNumberInput(mainItem.unit_price)}
                          onChange={(e) =>
                            updateCartItem(
                              mainItem.cartIndex,
                              "unit_price",
                              parseNumberInput(e.target.value)
                            )
                          }
                          onBlur={() => setEditingPriceIndex(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === "Escape") {
                              setEditingPriceIndex(null);
                            }
                          }}
                          className="h-7 w-28 rounded-lg border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-surface))] px-2 text-right text-xs font-bold text-[rgb(var(--btp-text))] outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isPackage) {
                              setEditingPriceIndex(mainItem.cartIndex);
                            }
                          }}
                          className="number-display cursor-pointer text-sm font-bold btp-accent-text transition hover:text-[rgb(var(--btp-primary))]"
                        >
                          {formatRupiah(packageTotal)}
                        </button>
                      )}
                    </div>

                    {!isPackage && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const isFree =
                                Number(mainItem.discount || 0) >=
                                Number(mainItem.qty || 0) * Number(mainItem.unit_price || 0);

                              updateCartItem(
                                mainItem.cartIndex,
                                "discount",
                                isFree
                                  ? 0
                                  : Number(mainItem.qty || 0) * Number(mainItem.unit_price || 0)
                              );
                            }}
                            className={`rounded-xl cursor-pointer border px-2 py-1 text-[10px] font-semibold transition ${
                              Number(mainItem.discount || 0) >=
                              Number(mainItem.qty || 0) * Number(mainItem.unit_price || 0)
                                ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                                : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text))]"
                            }`}
                          >
                            Free
                          </button>


                        </div>

                        {mainItem.product_component_id && (
                          <div
                            className={`ml-auto inline-flex items-center rounded-md border border-[rgb(var(--btp-border))] bg-black/20 p-0.5 ${
                              mainItem.component_optional_on_sale
                                ? ""
                                : "opacity-70"
                            }`}
                            title={
                              mainItem.component_name ||
                              "Konfigurasi komponen"
                            }
                          >
                            <button
                              type="button"
                              disabled={
                                !mainItem.component_optional_on_sale ||
                                Boolean(mainItem.include_component)
                              }
                              onClick={() => {
                                if (
                                  Number(mainItem.component_stock || 0) <
                                  Number(mainItem.qty || 0) *
                                    Number(mainItem.component_quantity || 1)
                                ) {
                                  toast.warning(
                                    "Stok komponen tidak cukup",
                                    `${
                                      mainItem.component_name ||
                                      "Komponen"
                                    } tidak tersedia untuk jumlah ini.`,
                                  );
                                  return;
                                }

                                setCart((current) =>
                                  current.map((cartItem, cartIndex) =>
                                    cartIndex === mainItem.cartIndex
                                      ? {
                                          ...cartItem,
                                          include_component: true,
                                        }
                                      : cartItem,
                                  ),
                                );
                              }}
                              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[9px] font-black transition ${
                                mainItem.include_component
                                  ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] shadow-[0_0_10px_rgba(34,211,238,0.16)]"
                                  : "text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.60)] hover:text-[rgb(var(--btp-text-muted))]"
                              } disabled:cursor-default`}
                            >
                              <Box size={10} />
                              Dengan Komponen
                            </button>

                            <button
                              type="button"
                              disabled={
                                !mainItem.component_optional_on_sale ||
                                !mainItem.include_component
                              }
                              onClick={() => {
                                setCart((current) =>
                                  current.map((cartItem, cartIndex) =>
                                    cartIndex === mainItem.cartIndex
                                      ? {
                                          ...cartItem,
                                          include_component: false,
                                        }
                                      : cartItem,
                                  ),
                                );
                              }}
                              className={`rounded px-2 py-1 text-[9px] font-black transition ${
                                !mainItem.include_component
                                  ? "bg-[rgb(var(--btp-surface-2)/0.65)] text-[rgb(var(--btp-text-muted))]"
                                  : "text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.60)] hover:text-[rgb(var(--btp-text-muted))]"
                              } disabled:cursor-default`}
                            >
                              Tanpa Komponen
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  </div>
                </div>
            );
          })
        )}

        {selectedPackageIndexes.length >= 2 && (
          <div className="rounded-xl pos-accent-panel p-3">
            <button
              type="button"
              onClick={() => setBundleOpen((prev) => !prev)}
              className="flex cursor-pointer w-full items-center justify-between text-left"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider btp-accent-text">
                  Buat Paket
                </p>

                <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                  {selectedPackageIndexes.length} item dipilih
                </p>
              </div>

              <span className="text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                {bundleOpen ? "Tutup" : "Buat Paket"}
              </span>
            </button>

            {bundleOpen && (
              <div className="mt-3">
                <input
                  value={autoPackageName}
                  disabled
                  placeholder="Centang item untuk membuat nama paket"
                  className="h-8 w-full rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-medium text-[rgb(var(--btp-text-soft))]"
                />

                <input
                  type="text"
                  inputMode="numeric"
                  value={formatNumberInput(packagePrice)}
                  onChange={(e) =>
                    setPackagePrice(parseNumberInput(e.target.value))
                  }
                  placeholder="Harga paket"
                  className="mt-2 h-8 w-full rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text-muted))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                />

                <button
                  type="button"
                  onClick={() => {
                    const autoPackageName =
                      selectedPackageIndexes
                        .map((index) => cart[index]?.name)
                        .filter(Boolean)
                        .join(" + ");

                    if (selectedPackageIndexes.length < 2) {
                      toast.warning(
                        "Pilih minimal 2 item",
                        "Centang minimal 2 barang untuk membuat paket."
                      );
                      return;
                    }

                    const selectedItems = selectedPackageIndexes
                      .map((index) => ({
                        index,
                        item: cart[index],
                      }))
                      .filter((data) => data.item);

                    const packageQty = Math.min(
                      ...selectedItems.map((data) =>
                        Math.max(Number(data.item.qty || 0), 0),
                      ),
                    );

                    if (!Number.isFinite(packageQty) || packageQty <= 0) {
                      toast.warning(
                        "Qty paket tidak valid",
                        "Qty setiap item paket harus lebih dari 0.",
                      );
                      return;
                    }

                    const normalTotal = selectedItems.reduce(
                      (sum, data) =>
                        sum +
                        Number(data.item.qty || 0) *
                          Number(data.item.unit_price || 0) -
                        Number(data.item.discount || 0),
                      0
                    );

                    const normalPackageUnitTotal =
                      packageQty > 0 ? normalTotal / packageQty : normalTotal;

                    if (packagePrice <= 0 || packagePrice > normalPackageUnitTotal) {
                      toast.warning(
                        "Harga paket tidak valid",
                        "Harga paket adalah harga per paket dan tidak boleh melebihi total normal per paket.",
                      );
                      return;
                    }

                    const totalPackagePrice = packagePrice * packageQty;

                    let allocatedTotal = 0;

                    const allocations = selectedItems.map((data, allocationIndex) => {
                      const itemTotal =
                        Number(data.item.qty || 0) *
                          Number(data.item.unit_price || 0) -
                        Number(data.item.discount || 0);

                      const allocatedPackageTotal =
                        allocationIndex === selectedItems.length - 1
                          ? totalPackagePrice - allocatedTotal
                          : Math.round((itemTotal / normalTotal) * totalPackagePrice);

                      if (allocationIndex !== selectedItems.length - 1) {
                        allocatedTotal += allocatedPackageTotal;
                      }

                      const allocatedUnitPrice =
                        Number(data.item.qty || 0) > 0
                          ? allocatedPackageTotal / Number(data.item.qty || 1)
                          : 0;

                      return {
                        index: data.index,
                        allocatedUnitPrice,
                      };
                    });

                    setCart((prev) =>
                      prev.map((item, index) => {
                        if (!selectedPackageIndexes.includes(index)) {
                          return item;
                        }

                        const allocation = allocations.find(
                          (data) => data.index === index
                        );

                        return {
                          ...item,
                          group_name: autoPackageName,
                          package_price: packagePrice,
                          allocated_package_price:
                            allocation?.allocatedUnitPrice || item.unit_price,
                          discount: 0,
                        };
                      })
                    );

                    setPackagePrice(0);
                    setSelectedPackageIndexes([]);
                    setBundleOpen(false);
                  }}
                  className="mt-2 cursor-pointer h-8 w-full rounded-lg btp-action-primary text-xs font-bold transition hover:opacity-95"
                >
                  Terapkan Paket
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {cart.length > 0 ? (
        <div className="bqfo-pos-cart-total summary-animate shrink-0 border-t border-[rgb(var(--btp-border))] px-5 py-3">
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-[rgb(var(--btp-text-soft))]">Subtotal</span>

              <span className="number-display font-semibold text-[rgb(var(--btp-text-muted))]">
                {formatRupiah(subtotalBeforeDiscount)}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm text-[rgb(var(--btp-text-soft))]">
                Diskon Nota
              </span>

              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                  Rp
                </span>

                <input
                  type="text"
                  inputMode="numeric"
                  value={formatNumberInput(invoiceDiscount)}
                  onChange={(e) =>
                    setInvoiceDiscount(parseNumberInput(e.target.value))
                  }
                  className="
                    h-8
                    w-32
                    rounded-lg
                    border
                    border-[rgb(var(--btp-border))]
                    bg-[rgb(var(--btp-surface))]
                    pl-8
                    pr-2
                    text-right
                    text-xs
                    font-bold
                    text-rose-400
                    outline-none
                    focus:border-[rgb(var(--btp-primary-border))]
                  "
                  placeholder="0"
                />
              </div>
            </div>

            <div className="flex justify-between border-t border-[rgb(var(--btp-border))] pt-3">
              <span className="text-base font-bold text-[rgb(var(--btp-text-muted))]">
                Total
              </span>

              <span className="number-display text-lg font-black btp-accent-text">
                {formatRupiah(actualPaymentTarget)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="bqfo-pos-cart-total forma-empty-total"><div><span>Subtotal</span><strong>Rp0</strong></div><div><span>Diskon</span><strong>Rp0</strong></div><div><span>Total tagihan</span><strong>Rp0</strong></div></div>
      )}
      <div className="forma-cart-actions">
        <button type="button" className="forma-pay-main" onClick={handleOpenCheckout} disabled={cart.length === 0 || loading}>Proses pembayaran <span aria-hidden="true">→</span></button>
        <div className="studio-cart-utilities grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void handleHoldCart()}
            disabled={cart.length === 0 || loading}
            className="flex h-12 cursor-pointer items-center justify-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.22)] px-4 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-surface-2)/0.50)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Tahan nota
          </button>

          <div>
            <button
              ref={moreMenuButtonRef}
              aria-expanded={moreMenuOpen}
              type="button"
              onClick={() => {
                updateMoreMenuPosition();
                setMoreMenuOpen((current) => !current);
              }}
              className="flex h-12 w-full cursor-pointer items-center justify-center gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.22)] px-4 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-surface-2)/0.50)] hover:text-[rgb(var(--btp-text))]"
            >
              <ChevronDown size={18} strokeWidth={2.8} />
              Opsi nota
            </button>

            {moreMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Tutup menu cepat"
                  className="fixed inset-0 z-[2147482500] cursor-default bg-transparent"
                  onClick={() => setMoreMenuOpen(false)}
                />

                <div
                  className="bqfo-pos-more-menu fixed z-[2147482600] w-[20.5rem] max-w-[calc(100vw-2rem)] overflow-visible rounded-[22px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.98)] p-2 text-left shadow-[0_24px_80px_rgba(0,0,0,0.48)] backdrop-blur-xl"
                  style={{
                    bottom: `${moreMenuPosition.bottom}px`,
                    right: `${moreMenuPosition.right}px`,
                  }}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 px-2 py-1.5">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                        Menu Cepat
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        Aksi tambahan kasir
                      </p>
                    </div>

                    {heldCarts.length > 0 && (
                      <span className="shrink-0 rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-1 text-[10px] font-black text-amber-300">
                        {heldCarts.length} Hold
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => void handleReprintLastSale()}
                      disabled={reprintLoading}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgb(var(--btp-primary-border)/0.28)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] btp-accent-text ring-1 ring-[rgb(var(--btp-primary-border)/0.28)] transition group-hover:scale-105">
                        <ReceiptText size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                          {reprintLoading ? "Mengambil nota..." : "Cetak Ulang Nota Terakhir"}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Preview transaksi terakhir
                        </span>
                      </span>
                    </button>

                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void openCommercialReceiptEditor();
                        }}
                        disabled={cart.length === 0 || commercialReceiptLoading}
                        className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgba(245,158,11,0.25)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/10 text-amber-300 ring-1 ring-amber-400/20 transition group-hover:scale-105">
                          <ReceiptText size={17} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                            Atur Nota Cetak
                            {activeCommercialReceiptSelection && (
                              <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-black text-amber-300">
                                Aktif
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Atur urutan, tanpa mengubah harga atau item
                          </span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setQuickCustomerOpen(true);
                      }}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgba(16,185,129,0.22)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300 ring-1 ring-emerald-400/20 transition group-hover:scale-105">
                        <UserPlus size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                          Tambah Customer Cepat
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Buat customer tanpa pindah halaman
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={openThrProductSplitModal}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgba(139,92,246,0.22)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-400/10 text-violet-300 ring-1 ring-violet-400/20 transition group-hover:scale-105">
                        <User size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                          Atur THR Produk
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Bagi {formatRupiah(productThrTotal)} dari item eligible
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={openThrPackageModal}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgba(59,130,246,0.22)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-400/10 text-sky-300 ring-1 ring-sky-400/20 transition group-hover:scale-105">
                        <DollarSign size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                          THR Paket Manual
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Tambahkan THR paket khusus
                        </span>
                      </span>
                    </button>

                    {heldCarts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setHeldCartPanelOpen((current) => !current);
                        }}
                        className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:shadow-[inset_0_0_0_1px_rgba(251,191,36,0.22)]"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/10 text-amber-300 ring-1 ring-amber-400/20 transition group-hover:scale-105">
                          <Box size={17} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block whitespace-nowrap text-[13px] font-black text-[rgb(var(--btp-text-muted))] transition group-hover:text-[rgb(var(--btp-text))]">
                            Lihat Hold Cart
                          </span>
                          <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {heldCarts.length} keranjang sedang ditahan
                          </span>
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="absolute -bottom-1.5 right-8 h-3 w-3 rotate-45 border-b border-r border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))]" />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>

    {commercialReceiptOpen && commercialReceiptContext && isOwner && (
      <CommercialReceiptOrderModal
        key={commercialReceiptContext.quote.quoteFingerprint}
        lines={commercialReceiptContext.quote.lines}
        initialOrder={
          activeCommercialReceiptSelection &&
          activeCommercialReceiptSelection.quoteFingerprint === commercialReceiptContext.quote.quoteFingerprint
            ? [...activeCommercialReceiptSelection.draft.orderedIds] : null
        }
        onSave={(draft) => {
          if (commercialReceiptContext.cartSignature !== commercialReceiptCartSignatureRef.current ||
              !isCanonicalReceiptDraftCurrent(draft, commercialReceiptContext.quote.lines)) {
            toast.warning("Cart berubah", "Draft nota tidak bisa disimpan. Muat ulang preview.");
            setCommercialReceiptOpen(false);
            return;
          }
          setCommercialReceiptSelection({
            draft,
            cartSignature: commercialReceiptContext.cartSignature,
            quoteFingerprint: commercialReceiptContext.quote.quoteFingerprint,
            lines: commercialReceiptContext.quote.lines,
          });
          setCommercialReceiptOpen(false);
          toast.success("Urutan nota disimpan", "Nota menggunakan harga, jumlah, dan item transaksi sebenarnya.");
        }}
        onClose={() => setCommercialReceiptOpen(false)}
        onReset={() => {
          setCommercialReceiptSelection(null);
          setCommercialReceiptOpen(false);
          toast.success("Urutan nota dinonaktifkan", "Nota kembali mengikuti urutan transaksi asli.");
        }}
      />
    )}

      {checkoutOpen && (
        <div
            className="btp-modal-overlay fixed inset-0 z-[2147483000] flex justify-end bg-black/50 backdrop-blur-sm"
            onClick={() => setCheckoutOpen(false)}
          >
            <div
              role="dialog" aria-modal="true" aria-labelledby="live7-payment-heading"
              className="live7-checkout forma-checkout-drawer bqfo-pos-checkout pos-drawer h-full w-[380px] border-l shadow-2xl animate-slide-in"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-6 py-5">
              <div>
                <h2 id="live7-payment-heading" className="text-xl font-bold text-[rgb(var(--btp-text))]">
                  Pembayaran
                </h2>
                <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
                  Proses pembayaran transaksi
                </p>
              </div>

              <button
                type="button"
                aria-label="Tutup pembayaran"
                onClick={() => setCheckoutOpen(false)}
                className="flex cursor-pointer h-9 w-9 items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.52)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bqfo-pos-checkout-body h-[calc(100%-88px)] overflow-y-auto px-6 py-5">
              <div className="rounded-2xl pos-accent-panel p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] btp-accent-text">
                  Total tagihan
                </p>

                <p className="number-display mt-2 text-3xl font-black tracking-[-0.04em] text-[rgb(var(--btp-text-muted))]">
                  {formatRupiah(actualPaymentTarget)}
                </p>

                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  {cart.length} item · {selectedCustomer?.customer_name || customerName || "Umum"}
                </p>

              </div>

              <div className="studio-payment-type-section mt-5">
          <div>
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--btp-text-soft))]">
              Jenis pembayaran
            </p>

            <div className="bqfo-pos-pay-types grid grid-cols-2 gap-2.5">
              {[
                { key: "PAID", label: "Lunas", icon: "✓" },
                { key: "SPLIT", label: "Split", icon: "⇄" },
                { key: "DP", label: "DP", icon: "◐" },
                { key: "DEBT", label: "Hutang", icon: "!" },
              ].map((type) => {
                const customerRequired = type.key === "DP" || type.key === "DEBT";
                const disabled = customerRequired && !selectedCustomerId;
                const active = paymentType === type.key;

                return (
                  <button
                    key={type.key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => {
                      if (disabled) {
                        toast.warning(
                          "Pilih customer langganan",
                          "DP dan Hutang hanya bisa untuk customer langganan."
                        );
                        return;
                      }

                      const nextType = type.key as "PAID" | "SPLIT" | "DP" | "DEBT";

                      setPaymentType(nextType);

                      if (nextType === "DEBT") {
                        setPaidAmount(0);
                        setPaymentMethod("");
                      }

                      if (nextType === "PAID") {
                        setPaymentMethod("");
                        setSplitPayments({
                          CASH: 0,
                          TRANSFER: 0,
                          QRIS: 0,
                          DEBIT: 0,
                        });
                      }

                      if (nextType === "SPLIT") {
                        setPaymentMethod("SPLIT");
                        setPaidAmount(0);
                      }

                      if (nextType === "DP") {
                        setPaymentMethod("");
                        setSplitPayments({
                          CASH: 0,
                          TRANSFER: 0,
                          QRIS: 0,
                          DEBIT: 0,
                        });
                      }
                    }}
                    className={`flex h-[62px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border px-2 text-xs font-semibold transition ${
                      disabled
                        ? "cursor-not-allowed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] text-[rgb(var(--btp-text-soft))]"
                        : active
                        ? "btp-action-soft shadow-[0_12px_26px_rgb(var(--btp-primary-glow))]"
                        : "border-[rgb(var(--btp-border))] pos-control-surface text-[rgb(var(--btp-text-soft))] hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-text-muted))]"
                    }`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-current/30 text-xs">
                      {type.icon}
                    </span>

                    <span>{type.label}</span>
                  </button>
                );
              })}
            </div>
            {!selectedCustomerId && <p className="studio-payment-caption mt-2">DP dan hutang memerlukan pelanggan terdaftar.</p>}
          </div>
              </div>

              {paymentType === "PAID" && (
                <div className="mt-5 space-y-5">
                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Metode Pembayaran
                    </p>

                    <div className="grid grid-cols-2 gap-3">
                      {paymentMethods.map((method) => {
                        const Icon = method.icon;

                        return (
                          <button
                            key={method.key}
                            type="button"
                            onClick={() => setPaymentMethod(method.key)}
                            className={`flex cursor-pointer h-20 flex-col items-center justify-center gap-2 rounded-2xl border transition ${
                              paymentMethod === method.key
                                ? "btp-action-soft"
                                : "border-[rgb(var(--btp-border))] pos-control-surface text-[rgb(var(--btp-text-soft))] hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            <Icon size={18} />

                            <span className="text-xs font-medium">
                              {method.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!paymentMethod && (
                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                      <p className="text-xs font-medium text-amber-400">
                        Pilih metode pembayaran terlebih dahulu
                      </p>
                    </div>
                  )}

                  <div>
                    <div className="mb-3 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                          Uang Diterima
                        </p>
                        <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          Target: {formatRupiah(actualPaymentTarget)} ({actualPaymentTargetLabel})
                        </p>
                      </div>

                    </div>

                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                        Rp
                      </span>

                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatNumberInput(paidAmount)}
                        onChange={(e) => setPaidAmount(parseNumberInput(e.target.value))}
                        className="number-display h-12 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] pl-9 pr-3 text-right text-lg font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                        placeholder="0"
                      />
                    </div>

                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {[
                        { label: "Pas", value: actualPaymentTarget },
                        { label: "+5 rb", value: actualPaymentTarget + 5000 },
                        { label: "+10 rb", value: actualPaymentTarget + 10000 },
                        { label: "+50 rb", value: actualPaymentTarget + 50000 },
                      ].map((option) => (
                        <button
                          key={option.label}
                          type="button"
                          onClick={() => setPaidAmount(option.value)}
                          className="h-8 cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-text-muted))]"
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl pos-soft-panel p-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Target Aktual</span>
                      <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(actualPaymentTarget)}
                      </span>
                    </div>

                    <div className="mt-2 flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Uang Diterima</span>
                      <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(paidAmount)}
                      </span>
                    </div>

                    <div className="mt-3 flex justify-between border-t border-[rgb(var(--btp-border))] pt-3 text-sm">
                      <span className="font-bold text-[rgb(var(--btp-text-muted))]">Kembali Aktual</span>
                      <span className="number-display font-black text-emerald-400">
                        {formatRupiah(paidChangeAmount)}
                      </span>
                    </div>

                  </div>
                </div>
              )}

              {paymentType === "DP" && (
                <div className="mt-5 space-y-5">

                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Metode Pembayaran
                    </p>

                    <div className="grid grid-cols-2 gap-3">
                      {paymentMethods.map((method) => {
                        const Icon = method.icon;

                        return (
                          <button
                            key={method.key}
                            type="button"
                            onClick={() => setPaymentMethod(method.key)}
                            className={`flex h-20 flex-col items-center justify-center gap-2 rounded-2xl border transition ${
                              paymentMethod === method.key
                                ? "btp-action-soft"
                                : "border-[rgb(var(--btp-border))] pos-control-surface text-[rgb(var(--btp-text-soft))] hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            <Icon size={18} />

                            <span className="text-xs font-medium">
                              {method.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {!paymentMethod && (
                      <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                        <p className="text-xs font-medium text-amber-400">
                          Pilih metode pembayaran terlebih dahulu
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Nominal DP
                    </p>

                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                        Rp
                      </span>

                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatNumberInput(paidAmount)}
                        onChange={(e) =>
                          setPaidAmount(parseNumberInput(e.target.value))
                        }
                        className="h-12 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] pl-9 pr-3 text-right text-lg font-black text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                        placeholder="0"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Jatuh Tempo
                    </p>

                    <div className="relative">
                      <DatePicker
                        locale={id}
                        selected={dueDate}
                        onChange={(date: Date | null) => {
                          setDueDate(date);
                        }}
                        dateFormat="dd MMMM yyyy"
                        placeholderText="Pilih tanggal jatuh tempo"
                        minDate={new Date()}
                        wrapperClassName="w-full"
                        className="
                          h-11
                          w-full
                          rounded-xl
                          border
                          border-[rgb(var(--btp-border))]
                          bg-[rgb(var(--btp-surface))]
                          pl-3
                          pr-10
                          text-sm
                          font-semibold
                          text-[rgb(var(--btp-text-muted))]
                          outline-none
                          placeholder:text-[rgb(var(--btp-text-soft))]
                          focus:border-[rgb(var(--btp-primary-border))]
                        "
                      />

                      <Calendar
                        size={16}
                        className="
                          pointer-events-none
                          absolute
                          right-3
                          top-1/2
                          -translate-y-1/2
                          btp-accent-text
                        "
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl pos-soft-panel p-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Total</span>

                      <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(actualPaymentTarget)}
                      </span>
                    </div>

                    <div className="mt-2 flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">DP</span>

                      <span className="number-display font-bold btp-accent-text">
                        {formatRupiah(paidAmount)}
                      </span>
                    </div>

                    <div className="mt-3 flex justify-between border-t border-[rgb(var(--btp-border))] pt-3">
                      <span className="font-bold text-[rgb(var(--btp-text-muted))]">
                        Sisa
                      </span>

                      <span className="number-display font-black text-amber-400">
                        {formatRupiah(
                          Math.max(actualPaymentTarget - paidAmount, 0)
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {paymentType === "DEBT" && (
                <div className="mt-5 space-y-5">
                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Jatuh Tempo
                    </p>

                    <div className="relative">
                      <DatePicker
                        locale={id}
                        selected={dueDate}
                        onChange={(date: Date | null) => {
                          setDueDate(date);
                        }}
                        dateFormat="dd MMMM yyyy"
                        placeholderText="Pilih tanggal jatuh tempo"
                        minDate={new Date()}
                        wrapperClassName="w-full"
                        className="
                          h-11
                          w-full
                          rounded-xl
                          border
                          border-[rgb(var(--btp-border))]
                          bg-[rgb(var(--btp-surface))]
                          pl-3
                          pr-10
                          text-sm
                          font-semibold
                          text-[rgb(var(--btp-text-muted))]
                          outline-none
                          placeholder:text-[rgb(var(--btp-text-soft))]
                          focus:border-[rgb(var(--btp-primary-border))]
                        "
                      />

                      <Calendar
                        size={16}
                        className="
                          pointer-events-none
                          absolute
                          right-3
                          top-1/2
                          -translate-y-1/2
                          btp-accent-text
                        "
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl pos-soft-panel p-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Target Split Aktual</span>
                      <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(actualPaymentTarget)}
                      </span>
                    </div>

                    <div className="mt-3 flex justify-between border-t border-[rgb(var(--btp-border))] pt-3">
                      <span className="font-bold text-[rgb(var(--btp-text-muted))]">Total Piutang</span>
                      <span className="number-display font-black text-amber-400">
                        {formatRupiah(actualPaymentTarget)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {paymentType === "SPLIT" && (
                <div className="mt-5 space-y-5">
                  <div>
                    <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                      Split Payment
                    </p>

                    <div className="rounded-2xl pos-soft-panel p-3">
                      <div className="space-y-2">
                        {paymentMethods.map((method) => {
                          const Icon = method.icon;
                          const value = splitPayments[method.key as keyof typeof splitPayments];

                          return (
                            <div key={method.key} className="flex items-center gap-3">
                              <div className="flex h-8 w-8 items-center justify-center rounded-xl pos-control-surface btp-accent-text">
                                <Icon size={15} />
                              </div>

                              <span className="w-20 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
                                {method.label}
                              </span>

                              <div className="relative flex-1">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                                  Rp
                                </span>

                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={formatNumberInput(value)}
                                  onChange={(e) =>
                                    setSplitPayments((prev) => ({
                                      ...prev,
                                      [method.key]: parseNumberInput(e.target.value),
                                    }))
                                  }
                                  className="h-9 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] pl-9 pr-3 text-right text-sm font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                                  placeholder="0"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl pos-soft-panel p-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Grand Total</span>
                      <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(actualPaymentTarget)}
                      </span>
                    </div>

                    <div className="mt-2 flex justify-between text-sm">
                      <span className="text-[rgb(var(--btp-text-soft))]">Total Split</span>
                      <span
                        className={`number-display font-bold ${
                          splitTotal === actualPaymentTarget
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatRupiah(splitTotal)}
                      </span>
                    </div>

                    <div className="mt-3 flex justify-between border-t border-[rgb(var(--btp-border))] pt-3">
                      <span className="font-bold text-[rgb(var(--btp-text-muted))]">Selisih</span>
                      <span
                        className={`number-display font-black ${
                          splitTotal === actualPaymentTarget
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }`}
                      >
                        {formatRupiah(Math.abs(actualPaymentTarget - splitTotal))}
                      </span>
                    </div>
                  </div>

                  {splitTotal !== actualPaymentTarget && (
                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                      <p className="text-xs font-medium text-amber-400">
                        Total split harus sama dengan uang masuk aktual.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {profitGuardResult && (
                <div
                  className={`mt-5 rounded-2xl border p-4 ${
                    profitGuardResult.status === "SAFE"
                      ? "border-emerald-500/20 bg-emerald-500/[0.08]"
                      : profitGuardResult.status === "BLOCKED"
                      ? "border-rose-500/25 bg-rose-500/[0.10]"
                      : "border-amber-500/25 bg-amber-500/[0.10]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        profitGuardResult.status === "SAFE"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : profitGuardResult.status === "BLOCKED"
                          ? "bg-rose-500/15 text-rose-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {profitGuardResult.status === "SAFE" ? (
                        <ShieldCheck size={18} />
                      ) : (
                        <ShieldAlert size={18} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-black ${
                          profitGuardResult.status === "SAFE"
                            ? "text-emerald-400"
                            : profitGuardResult.status === "BLOCKED"
                            ? "text-rose-400"
                            : "text-amber-400"
                        }`}
                      >
                        {profitGuardResult.status === "SAFE"
                          ? "Profit Guard Aman"
                          : profitGuardResult.status === "BLOCKED"
                          ? "Transaksi Berpotensi Rugi"
                          : "Margin Perlu Persetujuan"}
                      </p>

                      {isOwner &&
                      profitGuardResult.total_profit !== undefined ? (
                        <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                          Estimasi laba {formatRupiah(Number(profitGuardResult.total_profit || 0))}
                          {" · "}
                          margin {Number(profitGuardResult.margin_percent || 0).toFixed(1)}%
                          {profitGuardResult.total_shortfall
                            ? ` · kurang ${formatRupiah(Number(profitGuardResult.total_shortfall || 0))}`
                            : ""}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                          {profitGuardResult.requires_owner_approval
                            ? "Harga atau diskon berada di bawah batas. Minta OWNER memeriksa transaksi."
                            : "Harga transaksi memenuhi batas margin toko."}
                        </p>
                      )}

                      {(profitGuardResult.lines || profitGuardResult.violating_items || [])
                        .filter((line) => line.status !== "SAFE")
                        .slice(0, 3)
                        .map((line) => (
                          <p
                            key={`${line.product_id}-${line.rule_label}`}
                            className="mt-1 truncate text-[11px] font-bold text-[rgb(var(--btp-text-soft))]"
                            title={`${line.product_name}: ${line.rule_label}`}
                          >
                            {line.product_name}: {line.rule_label}
                          </p>
                        ))}
                    </div>
                  </div>
                </div>
              )}

            </div>
            <footer className="live7-checkout-footer">
              <button
                type="button"
                onClick={() => void submitSale()}
                disabled={!canProcessSale || profitGuardChecking}
                className="flex min-h-12 w-full items-center justify-center rounded-2xl btp-action-primary text-sm font-bold shadow-[0_12px_28px_rgb(var(--btp-primary-glow))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {profitGuardChecking
                  ? "Memeriksa Margin..."
                  : loading
                  ? "Menyiapkan..."
                  : "Preview Struk"}
              </button>
            </footer>
          </div>
        </div>
      )}

      {lastReceipt && (
        <div className="pos-print-preview-shell fixed inset-0 z-[2147483200] flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="pos-print-preview-card w-full max-w-[440px] rounded-[28px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4 shadow-[0_32px_90px_rgba(0,0,0,0.42)]">
            <div className="pos-print-preview-actions mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black text-[rgb(var(--btp-text))]">
                  Preview Struk
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  Periksa dulu isi struk. Transaksi belum disimpan sebelum klik Simpan & Print.
                </p>
              </div>

              <button
                type="button"
                onClick={closeReceiptPreview}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.78)] hover:text-[rgb(var(--btp-text))]"
                aria-label="Tutup preview struk"
              >
                <X size={18} />
              </button>
            </div>

            <div
              className="pos-print-preview-paper mx-auto overflow-auto rounded-xl bg-white text-black shadow-[0_18px_40px_rgba(0,0,0,0.22)] print:rounded-none print:shadow-none"
              style={getPrintProfileCssVariables(printerProfile)}
            >
              {lastReceipt && (
                <ReceiptPrint
                  storeName={lastReceipt.storeName}
                  storeAddress={lastReceipt.storeAddress}
                  storePhone={lastReceipt.storePhone}
                  storeLogoUrl={lastReceipt.storeLogoUrl}
                  footer={lastReceipt.footer}
                  invoiceNumber={lastReceipt.invoiceNumber}
                  date={lastReceipt.date}
                  dueDate={lastReceipt.dueDate}
                  cashierName={lastReceipt.cashierName}
                  customerName={lastReceipt.customerName}
                  paymentMethod={lastReceipt.paymentMethod}
                  items={lastReceipt.items}
                  total={lastReceipt.total}
                  subtotal={lastReceipt.subtotal}
                  discount={lastReceipt.discount}
                  paymentBreakdown={lastReceipt.paymentBreakdown}
                  transactionType={lastReceipt.transactionType}
                  remainingAmount={lastReceipt.remainingAmount}
                  paymentStatus={lastReceipt.paymentStatus}
                  paidAmount={lastReceipt.paidAmount}
                  changeAmount={lastReceipt.changeAmount}
                />
              )}

            </div>

            <div className="pos-print-preview-actions mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={closeReceiptPreview}
                className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.76)]"
              >
                Tutup
              </button>

              <button
                type="button"
                onClick={printReceiptPreview}
                disabled={loading || printingReceipt}
                className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] shadow-[0_14px_32px_rgb(var(--btp-primary-glow))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Printer size={17} />
                {loading
                  ? "Menyimpan..."
                  : printingReceipt
                  ? "Mengirim Print..."
                  : pendingSalePayload
                  ? "Simpan & Print"
                  : "Print Sekarang"}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeDebtOpen && isOwner && (
        <div className="forma-dialog-backdrop btp-modal-overlay modal-animate fixed inset-0 z-[2147483000] flex items-stretch justify-center overflow-hidden bg-black/65 p-3 backdrop-blur-sm">
          <div className="flex max-h-[calc(100dvh-24px)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                  Kelola Piutang Aktif
                </p>
                <h3 className="mt-1 truncate text-lg font-black text-[rgb(var(--btp-text))]">
                  {selectedCustomer?.customer_name || "Customer"}
                </h3>
                <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                  Tambah item, kurangi qty, atau batalkan item dari nota hutang yang belum lunas.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveDebtOpen(false);
                  resetDebtManagerForms();
                }}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.62)] text-[rgb(var(--btp-text-soft))] transition hover:text-rose-400"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bqfo-pos-debt-layout grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[320px_1fr]">
              <div className="flex min-h-0 flex-col border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.28)] p-4 lg:border-b-0 lg:border-r">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Nota Aktif
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      if (selectedCustomerId) {
                        void fetchActiveDebtSales(selectedCustomerId, selectedDebtSale?.id);
                      }
                    }}
                    disabled={activeDebtLoading}
                    className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-2 py-1 text-[10px] font-black text-[rgb(var(--btp-text-soft))] transition hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Refresh
                  </button>
                </div>

                <div className="min-h-[180px] flex-1 space-y-2 overflow-y-auto pr-1">
                  {activeDebtLoading && activeDebtSales.length === 0 ? (
                    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                      Memuat piutang aktif...
                    </div>
                  ) : activeDebtSales.length === 0 ? (
                    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                      Tidak ada nota hutang aktif.
                    </div>
                  ) : (
                    activeDebtSales.map((sale) => {
                      const active = selectedDebtSale?.id === sale.id;

                      return (
                        <button
                          key={sale.id}
                          type="button"
                          onClick={() => {
                            setSelectedDebtSale(sale);
                            resetDebtManagerForms();
                          }}
                          className={`w-full cursor-pointer rounded-2xl border p-3 text-left transition ${
                            active
                              ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                              : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] hover:border-[rgb(var(--btp-primary-border))]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                                {sale.invoice_number || `Nota #${sale.id}`}
                              </p>
                              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {getDebtSaleActiveItems(sale).length} item · {formatShortDate(sale.created_at)}
                              </p>
                            </div>

                            <span className="number-display shrink-0 rounded-xl bg-amber-300/[0.10] px-2 py-1 text-[10px] font-black text-amber-300 ring-1 ring-amber-300/20">
                              {formatRupiah(Number(sale.remaining_amount || 0))}
                            </span>
                          </div>

                          {sale.due_date && (
                            <p className="mt-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Jatuh tempo: {formatShortDate(sale.due_date)}
                            </p>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
                {!selectedDebtSale ? (
                  <div className="flex min-h-[420px] items-center justify-center rounded-3xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.28)] p-6 text-center">
                    <div>
                      <Box className="mx-auto text-[rgb(var(--btp-text-soft))]" size={34} />
                      <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
                        Pilih nota hutang aktif
                      </p>
                      <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                        Pilih salah satu nota di kiri untuk menambah atau mengurangi item.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
                            Nota Hutang
                          </p>
                          <h4 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">
                            {selectedDebtSale.invoice_number || `Nota #${selectedDebtSale.id}`}
                          </h4>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-right sm:grid-cols-3">
                          <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 py-2">
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Total Tagihan</p>
                            <p className="number-display mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
                              {formatRupiah(Number(selectedDebtSale.grand_total || 0) + Number(selectedDebtSale.pass_through_total || 0))}
                            </p>
                          </div>
                          <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 py-2">
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Dibayar</p>
                            <p className="number-display mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
                              {formatRupiah(Number(selectedDebtSale.paid_amount || 0))}
                            </p>
                          </div>
                          <div className="rounded-2xl border border-amber-300/20 bg-amber-300/[0.08] px-3 py-2">
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-amber-300">Sisa</p>
                            <p className="number-display mt-1 text-xs font-black text-amber-300">
                              {formatRupiah(Number(selectedDebtSale.remaining_amount || 0))}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDebtManagerAction("ADD");
                            setDebtAddItemForm(createDefaultDebtAddItemForm());
                            setDebtProductSearch("");
                            setDebtPackageDraftItems([]);
                            setDebtPackagePrice(0);
                          }}
                          className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 text-xs font-black btp-accent-text transition hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                        >
                          <Plus size={14} />
                          Tambah Item
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDebtManagerAction("RETURN");
                            setDebtReturnItemForm(createDefaultDebtReturnItemForm());
                          }}
                          className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300/25 bg-amber-300/[0.10] px-3 text-xs font-black text-amber-300 transition hover:bg-amber-300/[0.16]"
                        >
                          <Minus size={14} />
                          Kurangi / Batalkan Item
                        </button>


                        <button
                          type="button"
                          disabled
                          title="Integrasi ledger jasa titipan belum selesai"
                          onClick={() => {
                            setDebtManagerAction("PASS_THROUGH");
                            setDebtPassThroughForm({
                              name: "Jasa Ongkos Kirim",
                              amount: 0,
                              notes: "",
                            });
                          }}
                          className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/[0.10] px-3 text-xs font-black text-sky-300 transition hover:bg-sky-300/[0.16] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ReceiptText size={14} />
                          Tambah Jasa Titipan
                        </button>
                      </div>
                    </div>

                    {debtManagerAction === "PASS_THROUGH" && (
                      <div className="rounded-3xl border border-sky-300/25 bg-sky-300/[0.08] p-4">
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-black text-sky-300">Tambah Jasa Titipan / Non-Omzet</p>
                            <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                              Ikut total nota, pembayaran, dan piutang; tidak masuk omzet atau profit toko.
                            </p>
                          </div>
                          <button type="button" onClick={resetDebtManagerForms} className="cursor-pointer text-[rgb(var(--btp-text-soft))] hover:text-rose-400">
                            <X size={15} />
                          </button>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Nama Jasa</span>
                            <input
                              value={debtPassThroughForm.name}
                              onChange={(event) => setDebtPassThroughForm((current) => ({ ...current, name: event.target.value }))}
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-sky-300/50"
                              placeholder="Jasa Ongkos Kirim"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Nominal</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={formatNumberInput(debtPassThroughForm.amount)}
                              onChange={(event) => setDebtPassThroughForm((current) => ({ ...current, amount: parseNumberInput(event.target.value) }))}
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-sky-300/50"
                              placeholder="100.000"
                            />
                          </label>
                          <label className="block md:col-span-2">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Catatan</span>
                            <input
                              value={debtPassThroughForm.notes}
                              onChange={(event) => setDebtPassThroughForm((current) => ({ ...current, notes: event.target.value }))}
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-sky-300/50"
                              placeholder="Contoh: ongkir titipan langganan"
                            />
                          </label>
                        </div>

                        <div className="mt-3 flex justify-end">
                          <button
                            type="button"
                            onClick={() => void handleSubmitDebtPassThrough()}
                            disabled={debtAdjustmentSaving}
                            className="h-10 cursor-pointer rounded-xl bg-sky-300 px-4 text-xs font-black text-slate-950 transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {debtAdjustmentSaving ? "Menyimpan..." : "Simpan Jasa Titipan"}
                          </button>
                        </div>
                      </div>
                    )}

                    {debtManagerAction === "ADD" && (
                      <div className="rounded-3xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-black btp-accent-text">Tambah Item Hutang</p>
                            <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                              Produk stok akan mengurangi stok. Jasa/non-stok hanya menambah nilai piutang.
                            </p>
                          </div>
                          <button type="button" onClick={resetDebtManagerForms} className="cursor-pointer text-[rgb(var(--btp-text-soft))] hover:text-rose-400">
                            <X size={15} />
                          </button>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="block md:col-span-2">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Produk</span>

                            <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-2">
                              <div className="flex h-10 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 focus-within:border-[rgb(var(--btp-primary-border))]">
                                <Search size={14} className="shrink-0 text-[rgb(var(--btp-text-soft))]" />
                                <input
                                  value={debtProductSearch}
                                  onChange={(event) => {
                                    setDebtProductSearch(event.target.value);
                                    setDebtAddItemForm((current) => ({
                                      ...current,
                                      productId: "",
                                      unitName: "",
                                      unitPrice: "0",
                                    }));
                                  }}
                                  className="h-full min-w-0 flex-1 bg-transparent text-xs font-bold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                                  placeholder="Cari produk / SKU..."
                                />
                              </div>

                              <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
                                {filteredDebtAddProducts.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-[rgb(var(--btp-border))] p-3 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                                    Produk tidak ditemukan.
                                  </div>
                                ) : (
                                  filteredDebtAddProducts.map((product) => {
                                    const active = Number(debtAddItemForm.productId || 0) === product.id;
                                    const preferredUnit = getPreferredUnit(product);
                                    const displayPrice = preferredUnit
                                      ? getProductUnitPrice(product, preferredUnit, "LANGGANAN")
                                      : 0;

                                    return (
                                      <button
                                        key={product.id}
                                        type="button"
                                        onClick={() => handleDebtAddProductChange(String(product.id))}
                                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                                          active
                                            ? "bg-[rgb(var(--btp-primary-soft))] btp-accent-text ring-1 ring-[rgb(var(--btp-primary-border))]"
                                            : "hover:bg-[rgb(var(--btp-surface-2)/0.62)] text-[rgb(var(--btp-text-muted))]"
                                        }`}
                                      >
                                        <span className="min-w-0">
                                          <span className="block truncate text-xs font-black">
                                            {product.name}
                                          </span>
                                          <span className="mt-0.5 block truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                            {product.sku || "-"} · {isServiceProduct(product) ? "Jasa / Non-Stok" : `Stok ${formatProductStock(product)}`}
                                          </span>
                                        </span>

                                        <span className="number-display shrink-0 text-[10px] font-black">
                                          {formatRupiah(displayPrice)}
                                        </span>
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          </div>

                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Satuan</span>
                            <SearchableSelect
                              value={debtAddItemForm.unitName}
                              onChange={(value) => handleDebtAddUnitChange(String(value))}
                              placeholder="Pilih satuan"
                              searchable={selectedDebtAddUnits.length > 7}
                              ariaLabel="Satuan item piutang"
                              options={selectedDebtAddUnits.map((unit) => ({
                                value: unit.unit_name,
                                label: unit.unit_name,
                                description: isServiceProduct(selectedDebtAddProduct)
                                  ? "Jasa tanpa stok"
                                  : `Tersedia ${formatQuantity(
                                      getProductUnitAvailableQty(selectedDebtAddProduct, unit),
                                    )} ${unit.unit_name}`,
                              }))}
                              triggerClassName="min-h-10 py-2 text-xs"
                            />
                            <p className="mt-1.5 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                              Tersedia: <span className="number-display btp-accent-text">{selectedDebtAddAvailabilityLabel}</span>
                            </p>
                          </label>

                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Qty</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={isServiceProduct(selectedDebtAddProduct) ? "1" : debtAddItemForm.qty}
                              disabled={isServiceProduct(selectedDebtAddProduct)}
                              onChange={(event) => setDebtAddItemForm((current) => ({ ...current, qty: normalizeIntegerQtyInput(event.target.value) }))}
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))] disabled:cursor-not-allowed disabled:opacity-70"
                            />
                            {isServiceProduct(selectedDebtAddProduct) ? (
                              <p className="mt-1.5 text-[10px] font-semibold btp-accent-text">
                                Jasa otomatis dihitung 1 layanan.
                              </p>
                            ) : selectedDebtAddUnit ? (
                              <p className="mt-1.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                Maks: <span className="number-display">{formatQuantity(getProductUnitAvailableQty(selectedDebtAddProduct, selectedDebtAddUnit))}</span> {selectedDebtAddUnit.unit_name}
                              </p>
                            ) : null}
                          </label>

                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Harga</span>
                            <input type="number" min="0" value={debtAddItemForm.unitPrice} onChange={(event) => setDebtAddItemForm((current) => ({ ...current, unitPrice: event.target.value }))} className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]" />
                          </label>

                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Diskon</span>
                            <input type="number" min="0" value={debtAddItemForm.discount} onChange={(event) => setDebtAddItemForm((current) => ({ ...current, discount: event.target.value }))} className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]" />
                          </label>

                          {selectedDebtAddComponent && (
                            <div className="md:col-span-2 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-3">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                                    Opsi Komponen
                                  </p>
                                  <p className="mt-1 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                                    {selectedDebtAddComponentProduct?.name || "Komponen"}
                                  </p>
                                  <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                    Stok box: {formatQuantity(Number(selectedDebtAddComponentProduct?.stock || 0))} PCS
                                  </p>
                                </div>

                                <div className="flex rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDebtAddItemForm((current) => ({
                                        ...current,
                                        includeComponent: true,
                                        productComponentId: selectedDebtAddComponent.id
                                          ? String(selectedDebtAddComponent.id)
                                          : "",
                                      }))
                                    }
                                    className={`h-8 cursor-pointer rounded-lg px-3 text-[11px] font-black transition ${
                                      selectedDebtAddIncludesComponent
                                        ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                                        : "text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-text))]"
                                    }`}
                                  >
                                    Dengan Komponen
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDebtAddItemForm((current) => ({
                                        ...current,
                                        includeComponent: false,
                                        productComponentId: "",
                                      }))
                                    }
                                    className={`h-8 cursor-pointer rounded-lg px-3 text-[11px] font-black transition ${
                                      !selectedDebtAddIncludesComponent
                                        ? "bg-[rgb(var(--btp-surface))] text-[rgb(var(--btp-text))]"
                                        : "text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-text))]"
                                    }`}
                                  >
                                    Tanpa Komponen
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          <label className="block md:col-span-2">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Catatan</span>
                            <input value={debtAddItemForm.notes} onChange={(event) => setDebtAddItemForm((current) => ({ ...current, notes: event.target.value }))} className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]" placeholder="Opsional" />
                          </label>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                            Tambahan piutang: <span className="number-display font-black btp-accent-text">{formatRupiah(Math.max((isServiceProduct(selectedDebtAddProduct) ? 1 : parseIntegerQtyInput(debtAddItemForm.qty)) * Number(debtAddItemForm.unitPrice || 0) - Number(debtAddItemForm.discount || 0), 0))}</span>
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {!isServiceProduct(selectedDebtAddProduct) && (
                              <button
                                type="button"
                                onClick={handleAddDebtItemToPackageDraft}
                                disabled={debtAdjustmentSaving}
                                className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-4 text-xs font-black btp-accent-text transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                + Masukkan ke Paket
                              </button>
                            )}
                            <button type="button" onClick={() => void handleSubmitDebtAddItem()} disabled={debtAdjustmentSaving} className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
                              {debtAdjustmentSaving ? "Menyimpan..." : "Simpan Tambahan"}
                            </button>
                          </div>
                        </div>

                        {debtPackageDraftItems.length > 0 && (
                          <div className="mt-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-xs font-black btp-accent-text">
                                  Draft Paket Tambahan
                                </p>
                                <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                  {debtPackageDraftItems.length} item · normal {formatRupiah(debtPackageDraftNormalTotal)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setDebtPackageDraftItems([]);
                                  setDebtPackagePrice(0);
                                }}
                                className="cursor-pointer text-[10px] font-black text-[rgb(var(--btp-text-soft))] hover:text-rose-400"
                              >
                                Kosongkan
                              </button>
                            </div>

                            <div className="mt-3 space-y-2">
                              {debtPackageDraftItems.map((item, index) => (
                                <div
                                  key={`${item.productId}-${item.unitName}-${index}`}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-black text-[rgb(var(--btp-text-muted))]">
                                      {item.productName}
                                    </p>
                                    <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                      {item.qty} {item.unitName}
                                      {item.includeComponent && item.componentName
                                        ? ` · + ${item.componentName}`
                                        : ""}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveDebtPackageDraftItem(index)}
                                    className="shrink-0 cursor-pointer text-[rgb(var(--btp-text-soft))] hover:text-rose-400"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              ))}
                            </div>

                            <input
                              type="text"
                              inputMode="numeric"
                              value={formatNumberInput(debtPackagePrice)}
                              onChange={(event) =>
                                setDebtPackagePrice(parseNumberInput(event.target.value))
                              }
                              placeholder="Harga paket tambahan"
                              className="mt-3 h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                            />

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                              <p className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                                Nama paket: <span className="font-black text-[rgb(var(--btp-text-muted))]">{debtPackageDraftName || "Paket Tambahan"}</span>
                              </p>
                              <button
                                type="button"
                                onClick={() => void handleSubmitDebtPackageDraft()}
                                disabled={debtAdjustmentSaving}
                                className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {debtAdjustmentSaving ? "Menyimpan..." : "Simpan Paket"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {debtManagerAction === "RETURN" && (
                      <div className="rounded-3xl border border-amber-300/20 bg-amber-300/[0.08] p-4">
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-black text-amber-300">Kurangi / Batalkan Item</p>
                            <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Barang baik kembali ke stok jual; barang bermasalah masuk karantina. Sisa piutang tetap berkurang.</p>
                          </div>
                          <button type="button" onClick={resetDebtManagerForms} className="cursor-pointer text-[rgb(var(--btp-text-soft))] hover:text-rose-400"><X size={15} /></button>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="block md:col-span-2">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Item</span>

                            <div className="rounded-2xl border border-amber-300/20 bg-[rgb(var(--btp-surface))] p-2">
                              <div className="flex h-10 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] px-3 focus-within:border-amber-300/50">
                                <Search size={14} className="shrink-0 text-[rgb(var(--btp-text-soft))]" />
                                <input
                                  value={debtReturnItemSearch}
                                  onChange={(event) => {
                                    setDebtReturnItemSearch(event.target.value);
                                    setDebtReturnItemForm((current) => ({
                                      ...current,
                                      saleItemId: "",
                                    }));
                                  }}
                                  className="h-full min-w-0 flex-1 bg-transparent text-xs font-bold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                                  placeholder="Cari item di nota..."
                                />
                              </div>

                              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                                {filteredDebtReturnItems.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-amber-300/20 p-3 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                                    Item tidak ditemukan.
                                  </div>
                                ) : (
                                  filteredDebtReturnItems.map((item) => {
                                    const active = Number(debtReturnItemForm.saleItemId || 0) === item.id;

                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => {
                                          setDebtReturnItemForm((current) => ({
                                            ...current,
                                            saleItemId: String(item.id),
                                            qty: current.qty || "1",
                                          }));
                                          setDebtReturnItemSearch(getDebtSaleItemName(item));
                                        }}
                                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                                          active
                                            ? "bg-amber-300/[0.13] text-amber-300 ring-1 ring-amber-300/35"
                                            : "hover:bg-[rgb(var(--btp-surface-2)/0.62)] text-[rgb(var(--btp-text-muted))]"
                                        }`}
                                      >
                                        <span className="min-w-0">
                                          <span className="block truncate text-xs font-black">
                                            {getDebtSaleItemName(item)}
                                          </span>
                                          <span className="mt-0.5 block truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                            Aktif {Number(item.qty || 0)} {getDebtSaleItemUnit(item)}
                                          </span>
                                        </span>

                                        <span className="number-display shrink-0 text-[10px] font-black">
                                          {formatRupiah(getDebtLineTotal(item))}
                                        </span>
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          </div>

                          <label className="block">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Qty Dikurangi</span>
                            <input type="text" inputMode="numeric" pattern="[0-9]*" value={debtReturnItemForm.qty} onChange={(event) => setDebtReturnItemForm((current) => ({ ...current, qty: normalizeIntegerQtyInput(event.target.value) }))} className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-amber-300/50" />
                          </label>

                          <label className="block md:col-span-2">
                            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">Catatan</span>
                            <input value={debtReturnItemForm.notes} onChange={(event) => setDebtReturnItemForm((current) => ({ ...current, notes: event.target.value }))} className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-amber-300/50" placeholder="Contoh: tidak jadi dipakai / barang kembali" />
                          </label>

                          <div className="md:col-span-2">
                            <QuarantineDispositionFields
                              compact
                              reasonCode={debtReturnItemForm.returnReasonCode}
                              conditionCode={debtReturnItemForm.conditionCode}
                              customerComplaint={debtReturnItemForm.customerComplaint}
                              locationNote={debtReturnItemForm.locationNote}
                              onReasonCodeChange={(value) =>
                                setDebtReturnItemForm((current) => ({
                                  ...current,
                                  returnReasonCode: value,
                                }))
                              }
                              onConditionCodeChange={(value) =>
                                setDebtReturnItemForm((current) => ({
                                  ...current,
                                  conditionCode: value,
                                }))
                              }
                              onCustomerComplaintChange={(value) =>
                                setDebtReturnItemForm((current) => ({
                                  ...current,
                                  customerComplaint: value,
                                }))
                              }
                              onLocationNoteChange={(value) =>
                                setDebtReturnItemForm((current) => ({
                                  ...current,
                                  locationNote: value,
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Item aktif: {selectedDebtReturnItem ? `${Number(selectedDebtReturnItem.qty || 0)} ${getDebtSaleItemUnit(selectedDebtReturnItem)}` : "-"}</p>
                          <button type="button" onClick={() => void handleSubmitDebtReturnItem()} disabled={debtAdjustmentSaving} className="h-10 cursor-pointer rounded-xl border border-amber-300/25 bg-amber-300 px-4 text-xs font-black text-slate-950 transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">{debtAdjustmentSaving ? "Menyimpan..." : "Simpan Pembatalan"}</button>
                        </div>
                      </div>
                    )}

                    <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4">
                      <p className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Item Aktif</p>
                      <div className="space-y-2">
                        {getDebtSaleActiveItems(selectedDebtSale).length === 0 ? (
                          <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] p-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Tidak ada item aktif di nota ini.</div>
                        ) : (
                          getDebtSaleActiveItems(selectedDebtSale).map((item) => (
                            <div key={item.id} className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] px-3 py-2.5">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0"><p className="line-clamp-2 text-sm font-black text-[rgb(var(--btp-text))]">{getDebtSaleItemName(item)}</p><p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[rgb(var(--btp-text-soft))]">{Number(item.qty || 0)} {getDebtSaleItemUnit(item)} · {formatRupiah(Number(item.unit_price || 0))}</p></div>
                                <div className="flex shrink-0 flex-col items-end gap-2">
                                  <p className="number-display text-sm font-black text-[rgb(var(--btp-text-muted))]">{formatRupiah(getDebtLineTotal(item))}</p>
                                  <button
                                    type="button"
                                    disabled
                                    title="Integrasi ledger jasa titipan belum selesai"
                                    onClick={() => void handleConvertDebtItemToPassThrough(item)}
                                    className="cursor-pointer rounded-lg border border-sky-300/25 bg-sky-300/[0.10] px-2 py-1 text-[9px] font-black text-sky-300 transition hover:bg-sky-300/[0.18] disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    Ubah ke Jasa Titipan
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="rounded-3xl border border-sky-300/20 bg-sky-300/[0.05] p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <p className="text-xs font-black uppercase tracking-[0.12em] text-sky-300">Jasa Titipan Aktif</p>
                        <p className="number-display text-xs font-black text-sky-300">
                          {formatRupiah(Number(selectedDebtSale.pass_through_total || 0))}
                        </p>
                      </div>
                      {isOwner && (
                        <div className="mb-3 rounded-2xl border border-sky-300/20 bg-[rgb(var(--btp-surface)/0.75)] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black text-[rgb(var(--btp-text))]">Pemeriksaan Ledger Titipan</p>
                            <button type="button" onClick={() => {
                              setThirdPartyReview(null);
                              setThirdPartyReviewRefresh(current => current + 1);
                            }} className="cursor-pointer rounded-lg border border-sky-300/25 px-2 py-1 text-xs font-bold text-sky-300">Muat ulang</button>
                          </div>
                          <div aria-live="polite" className="mt-2 space-y-2 text-xs text-[rgb(var(--btp-text-soft))]">
                            {!visibleThirdPartyReview ? <p>Memuat pemeriksaan…</p> :
                              visibleThirdPartyReview.error || !visibleThirdPartyReview.data ? (
                                <p className="text-amber-300">Pemeriksaan belum tersedia. Saldo titipan belum dapat dipastikan.</p>
                              ) : visibleThirdPartyReview.data.state === "REVIEW_REQUIRED" ? (
                                <>
                                  <p className="font-bold text-amber-300">Perlu rekonsiliasi; saldo ledger tidak ditampilkan.</p>
                                  <ul className="list-disc space-y-1 pl-4">
                                    {visibleThirdPartyReview.data.issues.map(issue => <li key={issue}>{issue}</li>)}
                                  </ul>
                                </>
                              ) : visibleThirdPartyReview.data.state === "NO_LIABILITY" ? (
                                <p>Tidak ada titipan yang tercatat pada nota ini.</p>
                              ) : (
                                <>
                                  <p className="font-bold text-sky-300">Struktur dan total pro-rata sesuai</p>
                                  {visibleThirdPartyReview.data.obligations.map(row => (
                                    <div key={row.id} className="rounded-xl border border-[rgb(var(--btp-border))] p-2">
                                      <p className="break-words font-bold text-[rgb(var(--btp-text))]">{row.service_name} · {row.payee_name}</p>
                                      <dl className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                                        <div><dt className="inline">Tagihan: </dt><dd className="inline font-bold">{formatTitipanReviewAmount(row.balance.billed)}</dd></div>
                                        <div><dt className="inline">Belum dibayar: </dt><dd className="inline font-bold">{formatTitipanReviewAmount(row.balance.customerOutstanding)}</dd></div>
                                        <div><dt className="inline">Dana tercatat ditahan: </dt><dd className="inline font-bold">{formatTitipanReviewAmount(row.balance.heldForThirdParty)}</dd></div>
                                        <div><dt className="inline">Sudah diserahkan: </dt><dd className="inline font-bold">{formatTitipanReviewAmount(row.balance.remitted)}</dd></div>
                                      </dl>
                                    </div>
                                  ))}
                                  <p>Pemeriksaan total pro-rata berdasarkan tagihan saat ini; belum membuktikan distribusi historis per penerima atau ketersediaan kas. Bukan izin pencairan.</p>
                                </>
                              )}
                          </div>
                        </div>
                      )}
                      <p className="mb-3 text-xs font-semibold text-amber-300">Tambah, ubah, dan batalkan titipan belum tersedia sampai integrasi ledger selesai.</p>
                      {(selectedDebtSale.sale_print_items || []).filter((item) => item.is_active !== false && String(item.charge_mode || "").toUpperCase() === "PASS_THROUGH").length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-sky-300/20 p-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Tidak ada baris jasa titipan aktif pada nota ini.</p>
                      ) : (
                        <div className="space-y-2">
                          {(selectedDebtSale.sale_print_items || [])
                            .filter((item) => item.is_active !== false && String(item.charge_mode || "").toUpperCase() === "PASS_THROUGH")
                            .map((item) => (
                              <div key={String(item.id)} className="flex items-center justify-between gap-3 rounded-2xl border border-sky-300/15 bg-[rgb(var(--btp-surface)/0.75)] px-3 py-2.5">
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">{item.name_snapshot || "Jasa Titipan"}</p>
                                  <p className="mt-0.5 text-[10px] font-semibold text-sky-300">Tidak masuk omzet/profit</p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <p className="number-display text-xs font-black text-sky-300">{formatRupiah(Number(item.total_price || 0))}</p>
                                  <button
                                    type="button"
                                    disabled
                                    title="Integrasi ledger jasa titipan belum selesai"
                                    onClick={() => void handleCancelDebtPassThrough(item)}
                                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-400/25 bg-rose-400/10 text-rose-300 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                                    aria-label="Batalkan jasa titipan"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4">
                      <p className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Riwayat Penyesuaian Terakhir</p>
                      {(!selectedDebtSale.sale_debt_adjustments || selectedDebtSale.sale_debt_adjustments.length === 0) ? (
                        <p className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] p-4 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">Belum ada penyesuaian untuk nota ini.</p>
                      ) : (
                        <div className="space-y-2">
                          {selectedDebtSale.sale_debt_adjustments.slice(0, 5).map((adjustment) => (
                            <div key={adjustment.id} className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] px-3 py-2.5">
                              <div className="flex items-start justify-between gap-3">
                                <div><p className="text-xs font-black text-[rgb(var(--btp-text))]">{getDebtAdjustmentTypeLabel(adjustment.adjustment_type)}</p><p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">{formatShortDateTime(adjustment.created_at)}{adjustment.users?.name || adjustment.users?.username ? ` · ${adjustment.users?.name || adjustment.users?.username}` : ""}</p></div>
                                <p className={`number-display text-xs font-black ${Number(adjustment.total_amount || 0) < 0 ? "text-amber-300" : "btp-accent-text"}`}>{formatRupiah(Number(adjustment.total_amount || 0))}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {priceHistoryModal && (
        <div className="forma-dialog-backdrop btp-modal-overlay modal-animate fixed inset-0 z-[2147483100] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
          <div className="bqfo-pos-small-dialog w-full max-w-md overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.14em] btp-accent-text">
                  Riwayat Harga Customer
                </p>
                <h3 className="mt-1 line-clamp-2 text-base font-black text-[rgb(var(--btp-text))]">
                  {priceHistoryModal.productName}
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  {priceHistoryModal.customerId
                    ? priceHistoryModal.customerName
                    : "Pilih customer langganan untuk melihat riwayat harga."}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPriceHistoryModal(null);
                  setPriceHistoryItems([]);
                }}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-5">
              {isOwner && Boolean(priceHistoryModal.customerId) && priceHistoryModal.customerId === selectedCustomerId && (() => {
                const cartItem = cart[priceHistoryModal.cartIndex];
                const unit = products.find((p) => p.id === cartItem?.product_id)?.product_units.find((u) => u.unit_name.toUpperCase() === cartItem?.unit_name.toUpperCase());
                const saved = unit && customerPriceState?.customerId === selectedCustomerId
                  ? customerPriceState.prices.find((p) => p.product_unit_id === unit.id)
                  : undefined;
                return cartItem && unit && !cartItem.group_name ? (
                  <div className="mb-4 rounded-xl border border-sky-500/20 bg-sky-500/[0.06] p-3">
                    <p className="text-xs font-bold text-[rgb(var(--btp-text))]">Harga khusus yang disetujui</p>
                    <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
                      Harga saat ini di keranjang: <strong>{formatRupiah(cartItem.unit_price)}</strong> / {cartItem.unit_name}
                    </p>
                    <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
                      {saved ? `Harga tersimpan: ${formatRupiah(saved.unit_price)}` : "Belum ada harga khusus yang disimpan untuk customer ini."}
                    </p>
                    <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                      {!saved && customerPriceState?.recentPrices.find((p) => p.product_unit_id === unit.id)
                        ? `Harga normal terakhir: ${formatRupiah(customerPriceState.recentPrices.find((p) => p.product_unit_id === unit.id)!.unit_price)}. `
                        : ""}
                      Harga dari histori otomatis dipakai sebagai fallback. Harga permanen tetap hanya disimpan oleh Owner.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" disabled={customerPriceSaving} onClick={() => void saveCurrentCustomerPrice()}
                        className="cursor-pointer rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                        Simpan harga cart untuk langganan
                      </button>
                      {saved && <button type="button" disabled={customerPriceSaving} onClick={() => void removeCurrentCustomerPrice()}
                        className="cursor-pointer rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-400 disabled:opacity-50">
                        Hapus harga khusus
                      </button>}
                    </div>
                    <p className="mt-2 text-[10px] text-[rgb(var(--btp-text-soft))]">Perubahan HPP utama berdasarkan FIFO adalah estimasi; komponen, diskon dan batas margin tetap diperiksa oleh Profit Guard saat checkout.</p>
                  </div>
                ) : null;
              })()}
              {!priceHistoryModal.customerId ? (
                <div className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-4 py-8 text-center">
                  <Info className="mx-auto text-[rgb(var(--btp-text-soft))]" size={26} />
                  <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
                    Customer belum dipilih
                  </p>
                  <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Riwayat harga hanya muncul untuk customer langganan yang dipilih di POS.
                  </p>
                </div>
              ) : priceHistoryLoading ? (
                <div className="py-10 text-center text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                  Memuat riwayat harga...
                </div>
              ) : priceHistoryItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-4 py-8 text-center">
                  <Info className="mx-auto text-[rgb(var(--btp-text-soft))]" size={26} />
                  <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
                    Belum pernah dibeli
                  </p>
                  <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Customer ini belum pernah membeli produk tersebut.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {priceHistoryItems.map((history) => (
                    <div
                      key={history.id}
                      className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                            {history.invoice_number}
                          </p>
                          <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {formatShortDateTime(history.date)} · {formatQuantity(history.qty)} {history.unit_name}
                          </p>
                        </div>
                        <p className="number-display shrink-0 text-sm font-black btp-accent-text">
                          {formatRupiah(history.unit_price)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {quickCustomerOpen && (
        <div className="forma-dialog-backdrop btp-modal-overlay modal-animate fixed inset-0 z-[2147483100] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
          <div className="bqfo-pos-small-dialog w-full max-w-lg overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.14em] btp-accent-text">
                  Quick Add Customer
                </p>
                <h3 className="mt-1 text-base font-black text-[rgb(var(--btp-text))]">
                  Tambah Customer Langganan
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  No. HP/Telp opsional. Setelah disimpan, customer langsung dipilih di POS.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="grid gap-3 p-5">
              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nama Customer <span className="text-rose-400">*</span>
                </p>
                <input
                  value={quickCustomerForm.customer_name}
                  onChange={(event) =>
                    setQuickCustomerForm((current) => ({
                      ...current,
                      customer_name: event.target.value,
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] px-3 text-sm font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                  placeholder="Nama customer"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    No. HP/Telp Opsional
                  </p>
                  <input
                    value={quickCustomerForm.phone}
                    onChange={(event) =>
                      setQuickCustomerForm((current) => ({
                        ...current,
                        phone: event.target.value,
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] px-3 text-sm font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                    placeholder="Opsional"
                  />
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Alamat Opsional
                  </p>
                  <input
                    value={quickCustomerForm.address}
                    onChange={(event) =>
                      setQuickCustomerForm((current) => ({
                        ...current,
                        address: event.target.value,
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] px-3 text-sm font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                    placeholder="Opsional"
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Catatan Opsional
                </p>
                <textarea
                  value={quickCustomerForm.notes}
                  onChange={(event) =>
                    setQuickCustomerForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  rows={3}
                  className="w-full resize-none rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.52)] px-3 py-2.5 text-sm font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                  placeholder="Opsional"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[rgb(var(--btp-border))] p-5">
              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleQuickAddCustomer()}
                disabled={quickCustomerSaving}
                className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <UserPlus size={16} />
                {quickCustomerSaving ? "Menyimpan..." : "Simpan Customer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {thrProductSplitOpen && (
        <div
          className="btp-modal-overlay fixed modal-animate inset-0 z-[2147483000] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
          onClick={() => setThrProductSplitOpen(false)}
        >
          <div
            className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] btp-accent-text">
                  Atur THR Produk Eligible
                </p>
                <h3 className="mt-1 text-base font-black text-[rgb(var(--btp-text))]">
                  Atur penerima atau batalkan THR produk
                </h3>
                <p className="mt-1 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  Customer dan piutang tetap terhubung. OWNER dapat membagi penerima atau membatalkan THR produk khusus transaksi ini.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setThrProductSplitOpen(false)}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="overflow-y-auto p-5">
              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] p-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    THR Produk
                  </p>
                  <p className="mt-1 text-base font-black btp-accent-text">
                    {formatRupiah(productThrTotal)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] p-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Sudah Dibagi
                  </p>
                  <p className="mt-1 text-base font-black text-[rgb(var(--btp-text))]">
                    {formatRupiah(getThrProductAllocationTotal())}
                  </p>
                </div>

                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] p-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Status
                  </p>
                  <p
                    className={`mt-1 text-sm font-black ${
                      productThrDisabled
                        ? "text-rose-300"
                        : getThrProductAllocationTotal() === productThrTotal
                          ? "text-emerald-300"
                          : "text-amber-300"
                    }`}
                  >
                    {productThrDisabled
                      ? "Dibatalkan"
                      : getThrProductAllocationTotal() === productThrTotal
                        ? "Sesuai"
                        : "Belum Sesuai"}
                  </p>
                </div>
              </div>

              <div className="mb-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-black text-[rgb(var(--btp-text))]">Status THR Produk</p>
                    <p className="mt-1 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                      Pembatalan THR tidak mengubah customer, harga langganan, atau piutang.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={resetThrProductSplitToMainCustomer}
                      className={`rounded-xl border px-3 py-2 text-xs font-black transition ${
                        !productThrDisabled
                          ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                          : "border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))]"
                      }`}
                    >
                      Berikan THR
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={cancelProductThrForTransaction}
                        className={`rounded-xl border px-3 py-2 text-xs font-black transition ${
                          productThrDisabled
                            ? "border-rose-400/30 bg-rose-400/10 text-rose-300"
                            : "border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] hover:border-rose-400/30 hover:text-rose-300"
                        }`}
                      >
                        Tidak Berikan THR
                      </button>
                    )}
                  </div>
                </div>
                {productThrDisabled && (
                  <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3">
                    <p className="text-xs font-black text-rose-300">THR produk dibatalkan untuk transaksi ini</p>
                    <input
                      value={productThrDisableReason}
                      onChange={(event) => setProductThrDisableReason(event.target.value)}
                      maxLength={500}
                      className="mt-2 h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.92)] px-3 text-xs font-semibold text-[rgb(var(--btp-text))] outline-none transition focus:border-rose-400/40 focus:ring-2 focus:ring-rose-400/10"
                      placeholder="Alasan pembatalan THR"
                    />
                  </div>
                )}
              </div>

              {!productThrDisabled && (
                <div className="mb-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Sumber THR Produk
                  </p>
                  <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">Biaya Toko</p>
                  <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                    Mengurangi profit setelah THR.
                  </p>
                </div>
              )}

              {!productThrDisabled && (
              <div className="space-y-2">
                {thrProductAllocations.map((allocation) => (
                  <div
                    key={allocation.id}
                    className="grid grid-cols-[1fr_130px_38px] gap-2"
                  >
                    <SearchableSelect
                      value={allocation.customer_id || ""}
                      onChange={(value) => {
                        const nextCustomerId = Number(value || 0) || null;
                        updateThrProductAllocation(allocation.id, {
                          customer_id: nextCustomerId,
                          customer_name: getCustomerNameById(nextCustomerId),
                        });
                      }}
                      placeholder="Pilih customer"
                      searchPlaceholder="Cari nama atau telepon..."
                      ariaLabel="Penerima THR produk"
                      options={customers.map((customer) => ({
                        value: customer.id,
                        label: customer.customer_name,
                        description: customer.phone || "Customer terdaftar",
                        searchText: customer.phone || "",
                      }))}
                      triggerClassName="min-h-10 py-2 text-xs"
                    />

                    <input
                      value={formatNumberInput(allocation.amount)}
                      onChange={(e) =>
                        updateThrProductAllocation(allocation.id, {
                          amount: parseNumberInput(e.target.value),
                        })
                      }
                      className="h-10 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.92)] px-3 text-right text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary))]/20"
                      placeholder="0"
                    />

                    <button
                      type="button"
                      onClick={() => removeThrProductAllocation(allocation.id)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:border-rose-300/30 hover:text-rose-300"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
              )}

              {!productThrDisabled && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={addThrProductAllocation}
                  className="rounded-xl border border-[rgb(var(--btp-border))] px-3 py-2 text-xs font-black text-[rgb(var(--btp-text-soft))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
                >
                  + Tambah Penerima
                </button>

                <button
                  type="button"
                  onClick={resetThrProductSplitToMainCustomer}
                  className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-2 text-xs font-black btp-accent-text transition hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                >
                  Reset ke Customer Utama
                </button>
              </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[rgb(var(--btp-border))] p-5">
              <button
                type="button"
                onClick={() => setThrProductSplitOpen(false)}
                className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)]"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => setThrProductSplitOpen(false)}
                className="h-11 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95"
              >
                Simpan Pengaturan
              </button>
            </div>
          </div>
        </div>
      )}

      {thrPackageModalOpen && (
        <div
          className="btp-modal-overlay fixed modal-animate inset-0 z-[2147483000] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
          onClick={() => setThrPackageModalOpen(false)}
        >
          <div
            className="flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] btp-accent-text">
                  THR Paket Manual
                </p>
                <h3 className="mt-1 text-base font-black text-[rgb(var(--btp-text))]">
                  Tambah THR dari paket non-eligible
                </h3>
                <p className="mt-1 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  Gunakan untuk paket item yang tidak punya THR produk, misalnya paket filter 1054 + media.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setThrPackageModalOpen(false)}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="overflow-y-auto p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.54)] p-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Total THR Paket
                  </p>
                  <p className="mt-1 text-lg font-black btp-accent-text">
                    {formatRupiah(thrPackageTotal)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={addThrPackageEntry}
                  className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-2 text-xs font-black btp-accent-text transition hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                >
                  + Tambah THR Paket
                </button>
              </div>

              {thrPackageEntries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] p-6 text-center">
                  <p className="text-sm font-black text-[rgb(var(--btp-text-muted))]">
                    Belum ada THR paket manual.
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                    Klik “Tambah THR Paket” untuk memberi THR dari paket non-eligible.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {thrPackageEntries.map((entry) => {
                    const allocationTotal = getThrPackageAllocationTotal(entry);
                    const isBalanced = allocationTotal === Math.round(Number(entry.amount || 0));

                    return (
                      <div
                        key={entry.id}
                        className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.40)] p-3"
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1 space-y-2">
                            <input
                              value={entry.label}
                              onChange={(e) =>
                                updateThrPackageEntry(entry.id, {
                                  label: e.target.value,
                                })
                              }
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.92)] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary))]/20"
                              placeholder="Nama paket, contoh: Paket Filter 1054"
                            />

                            <input
                              value={formatNumberInput(entry.amount)}
                              onChange={(e) =>
                                updateThrPackageEntry(entry.id, {
                                  amount: parseNumberInput(e.target.value),
                                })
                              }
                              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.92)] px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary))]/20"
                              placeholder="Nominal THR"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => removeThrPackageEntry(entry.id)}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/25 bg-rose-400/[0.08] text-rose-300 transition hover:bg-rose-400/[0.14]"
                            title="Hapus THR paket"
                          >
                            <X size={14} />
                          </button>
                        </div>

                        <div className="mt-3 space-y-2">
                          {entry.allocations.map((allocation) => (
                            <div
                              key={allocation.id}
                              className="grid grid-cols-[1fr_130px_38px] gap-2"
                            >
                              <SearchableSelect
                                value={allocation.customer_id || ""}
                                onChange={(value) => {
                                  const nextCustomerId = Number(value || 0) || null;
                                  updateThrPackageAllocation(entry.id, allocation.id, {
                                    customer_id: nextCustomerId,
                                    customer_name: getCustomerNameById(nextCustomerId),
                                  });
                                }}
                                placeholder="Pilih customer"
                                searchPlaceholder="Cari nama atau telepon..."
                                ariaLabel="Penerima THR paket"
                                options={customers.map((customer) => ({
                                  value: customer.id,
                                  label: customer.customer_name,
                                  description: customer.phone || "Customer terdaftar",
                                  searchText: customer.phone || "",
                                }))}
                                triggerClassName="min-h-10 py-2 text-xs"
                              />

                              <input
                                value={formatNumberInput(allocation.amount)}
                                onChange={(e) =>
                                  updateThrPackageAllocation(entry.id, allocation.id, {
                                    amount: parseNumberInput(e.target.value),
                                  })
                                }
                                className="h-10 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.92)] px-3 text-right text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary))]/20"
                                placeholder="0"
                              />

                              <button
                                type="button"
                                onClick={() => removeThrPackageAllocation(entry.id, allocation.id)}
                                disabled={entry.allocations.length <= 1}
                                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:border-rose-300/30 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => addThrPackageAllocation(entry.id)}
                            className="rounded-xl border border-[rgb(var(--btp-border))] px-3 py-2 text-xs font-black text-[rgb(var(--btp-text-soft))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
                          >
                            + Penerima
                          </button>

                          <p
                            className={`text-xs font-black ${
                              isBalanced ? "text-emerald-300" : "text-amber-300"
                            }`}
                          >
                            Split {formatRupiah(allocationTotal)} / {formatRupiah(Number(entry.amount || 0))}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[rgb(var(--btp-border))] p-5">
              <button
                type="button"
                onClick={() => setThrPackageModalOpen(false)}
                className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.62)]"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => setThrPackageModalOpen(false)}
                className="h-11 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95"
              >
                Simpan THR Paket
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedUnitProduct && (
        <div
          className="btp-modal-overlay fixed modal-animate inset-0 z-[2147483000] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
          onClick={() => setSelectedUnitProduct(null)}
        >
          <div
            className="bqfo-pos-small-dialog w-full max-w-md overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--btp-text-soft))]">
                  Pilih Satuan
                </p>

                <h3 className="mt-1 line-clamp-2 text-base font-bold leading-tight text-[rgb(var(--btp-text))]">
                  {selectedUnitProduct.name}
                </h3>
                <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                  Satuan default mengikuti satuan tampilan yang disimpan di Product Page.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedUnitProduct(null)}
                className="flex cursor-pointer h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.52)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 p-5">
              {getSellableUnits(selectedUnitProduct).map((unit) => (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => {
                    addProductWithUnit(selectedUnitProduct, unit);
                    setSelectedUnitProduct(null);
                  }}
                  className="
                    group
                    flex
                    w-full
                    cursor-pointer
                    items-center
                    justify-between
                    gap-3
                    rounded-2xl
                    border
                    border-[rgb(var(--btp-border))]
                    bg-[rgb(var(--btp-surface-2)/0.42)]
                    px-4
                    py-3
                    text-left
                    transition
                    hover:-translate-y-0.5
                    hover:border-[rgb(var(--btp-primary-border))]
                    hover:bg-[rgb(var(--btp-primary-soft))]
                    hover:shadow-[0_0_24px_rgba(59,130,246,0.10)]
                  "
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[rgb(var(--btp-text))]">
                        {unit.unit_name}
                      </p>
                      {getPreferredUnit(selectedUnitProduct)?.id === unit.id && (
                        <span className="rounded-md border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wide btp-accent-text">
                          Default
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                      1 {unit.unit_name} = {formatQuantity(Number(unit.conversion_qty || 0))}{" "}
                      {String(selectedUnitProduct.base_unit || "").toUpperCase()}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="number-display text-sm font-black btp-accent-text">
                      {formatRupiah(
                        getProductUnitPrice(
                          selectedUnitProduct,
                          unit,
                          customerMode,
                        ),
                      )}
                    </p>

                    <p className="mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))] group-hover:text-[rgb(var(--btp-text-soft))]">
                      Pilih
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}