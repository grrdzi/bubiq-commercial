import "./studio-sales.css";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import axios from "axios";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./sales-operations-focus.css";
import { useNavigate, useParams } from "react-router-dom";
import ExchangePrint from "../components/ExchangePrint";
import ReceiptPrint from "../components/ReceiptPrint";
import { getStoredCanonicalReceiptLines } from "../utils/commercialReceiptPresentation";
import api from "../api/api";
import { sendProtectedMutation } from "../utils/mutationIdempotency";
import SearchableSelect from "../components/ui/SearchableSelect";
import { useAuthStore } from "../store/authStore";
import SaleCorrectionAuditPanel from "../components/SaleCorrectionAuditPanel";

import {
  ArrowLeft,
  ArrowRight,
  Printer,
  RotateCcw,
  RefreshCw,
  Clock,
  PlusCircle,
  DollarSign,
  Ban,
  X,
} from "lucide-react";

/*
 * SaleDetailPage Electron print preview fix:
 * - Removes automatic window.print after setting receipt state.
 * - Shows a Bubiq preview modal first for normal and exchange receipts.
 * - Print CSS scopes printing to the receipt preview only.
 */

type SaleItem = {
  id: number;
  product_id?: number;
  product_unit_id?: number | null;
  qty: number | string;
  unit_price: number | string;
  discount?: number | string | null;
  total_price: number | string;
  converted_qty?: number | string | null;
  group_name?: string | null;
  return_items?: {
    id?: number;
    qty: number | string;
    total?: number | string;
  }[];
  products?: {
    name?: string | null;
    product_name?: string | null;
    sku?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
};

type SalePrintItem = {
  id: number;
  source_sale_item_id?: number | null;
  product_id?: number | null;
  product_unit_id?: number | null;
  name_snapshot: string;
  unit_name_snapshot?: string | null;
  qty: number | string;
  unit_price: number | string;
  total_price: number | string;
  item_type_snapshot?: string | null;
  show_qty?: boolean | null;
  sort_order?: number | null;
  source_type?: string | null;
  charge_mode?: "ACTUAL" | "DISPLAY_ONLY" | "PASS_THROUGH" | string | null;
  is_active?: boolean | null;
};

type CustomerPayment = {
  id: number;
  payment_amount: number | string;
  payment_date?: string | null;
  payment_method?: string | null;
  notes?: string | null;
  proof_image?: string | null;
};

type CustomerThrTransaction = {
  id: number;
  customer_id: number;
  sale_id: number;
  qty: number | string;
  amount: number | string;
  status?: string | null;
  transaction_type?: string | null;
  source_type?: string | null;
  source_id?: number | null;
  notes?: string | null;
  created_at?: string | null;
  earned_at?: string | null;
  customers?: {
    id?: number;
    customer_name?: string | null;
    phone?: string | null;
  } | null;
};

type ReturnItem = {
  id: number;
  qty: number | string;
  total: number | string;
};

type SaleReturn = {
  id: number;
  total_return: number | string;
  created_at?: string | null;
  return_items: ReturnItem[];
};

type ExchangeTransaction = {
  id: number;
  exchange_number: string;
  old_total: number | string;
  new_total: number | string;
  difference_amount: number | string;
  suggested_difference?: number | string | null;
  manual_difference?: number | string | null;
  pricing_mode?: string | null;
  settlement_type: string;
  payment_method?: string | null;
  refund_method?: string | null;
  previous_paid_amount?: number | string | null;
  previous_remaining_amount?: number | string | null;
  new_remaining_amount?: number | string | null;
  settlement_status?: string | null;
  paid_amount?: number | string | null;
  remaining_amount?: number | string | null;
  written_off_amount?: number | string | null;
  written_off_reason?: string | null;
  written_off_at?: string | null;
  previous_grand_total?: number | string | null;
  new_grand_total?: number | string | null;
  notes?: string | null;
  created_at?: string | null;

  exchange_return_items: {
    id: number;
    sale_item_id?: number | null;
    exchange_new_item_id?: number | null;
    product_id?: number;
    qty: number | string;
    unit_price: number | string;
    total: number | string;
    products?: {
      name?: string | null;
      sku?: string | null;
    } | null;
    product_units?: {
      unit_name?: string | null;
    } | null;
  }[];

  exchange_new_items: {
    id: number;
    product_id?: number;
    product_unit_id?: number | null;
    qty: number | string;
    unit_price: number | string;
    total: number | string;
    converted_qty?: number | string | null;
    products?: {
      name?: string | null;
      sku?: string | null;
    } | null;
    product_units?: {
      unit_name?: string | null;
    } | null;
  }[];
};

type SaleDetail = {
  id: number;
  invoice_number: string;
  customer_name?: string | null;
  payment_method?: string | null;
  payment_status: string;
  subtotal: number | string;
  discount?: number | string | null;
  grand_total: number | string;
  paid_amount: number | string;
  remaining_amount: number | string;
  change_amount?: number | string | null;
  due_date?: string | null;
  created_at?: string | null;
  sale_items: SaleItem[];
  sale_print_items?: SalePrintItem[];
  customer_payments: CustomerPayment[];
  customer_thr_transactions?: CustomerThrTransaction[];
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  returns?: SaleReturn[];
  transaction_type?: string | null;
  actual_payment_target?: number | string | null;
  pass_through_total?: number | string | null;
  product_thr_disabled?: boolean | null;
  product_thr_disable_reason?: string | null;
  financial_summary?: {
    originalRevenue: number;
    returnRevenue: number;
    exchangeAdjustment: number;
    finalRevenue: number;
    passThroughTotal?: number;
    finalBillableTotal?: number;

    originalHpp: number;
    returnHpp: number;
    exchangeHppAdjustment: number;
    finalHpp: number;
    manualHpp?: number;
    usesManualHpp?: boolean;
    hppIsUnknown?: boolean;

    grossProfit: number;
    thrExpense?: number;
    profitAfterThr?: number;
    totalPaid: number;
    remainingDebt: number;
    isPaid: boolean;
  };
  exchange_transactions?: ExchangeTransaction[];
  users?: {
    id?: number;
    name?: string | null;
    username?: string | null;
  } | null;
};

type ReceiptData = {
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
  total: number;
  subtotal: number;
  discount: number;
  paidAmount: number;
  changeAmount: number;
  paymentBreakdown?: {
    payment_method: string;
    amount: number;
  }[];
  transactionType?: string;
  remainingAmount?: number;
  paymentStatus?: string;
};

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

type CurrentSaleItem = {
  key: string;
  id: number;
  source_type: "SALE_ITEM" | "EXCHANGE_NEW_ITEM" | "PASS_THROUGH";
  source_id: number;
  product_id?: number;
  name: string;
  sku: string;
  unit_name: string;
  qty: number;
  unit_price: number;
  total: number;
  discount: number;
  original_qty: number;
  group_name: string | null;
  origin_label: string;
  show_qty?: boolean;
  is_pass_through?: boolean;
};

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = parseDateValue(value);
  if (!date) return "-";

  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatPrintDueDate(value?: string | null) {
  if (!value) return "";

  const rawValue = String(value || "").trim();
  const isoDateOnly = rawValue.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (isoDateOnly) {
    const [, year, month, day] = isoDateOnly;
    return `${day}/${month}/${year}`;
  }

  const date = parseDateValue(value);
  if (!date) return rawValue;

  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function parseDateValue(value?: string | null) {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return date;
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

function parseCurrencyInput(value: string | number | null | undefined) {
  return Number(String(value || "").replace(/\D/g, "")) || 0;
}

function formatCurrencyInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(value);
}

function isCashPaymentMethod(value?: string | null) {
  return String(value || "").trim().toUpperCase() === "CASH";
}

function getCancelDebtPaymentSummary(sale?: SaleDetail | null) {
  const positivePayments = (sale?.customer_payments || [])
    .map((payment) => ({
      amount: Number(payment.payment_amount || 0),
      method: String(payment.payment_method || "").trim().toUpperCase(),
    }))
    .filter((payment) => payment.amount > 0);

  const heldCash = positivePayments
    .filter((payment) => isCashPaymentMethod(payment.method))
    .reduce((sum, payment) => sum + payment.amount, 0);

  const nonCash = positivePayments
    .filter((payment) => !isCashPaymentMethod(payment.method))
    .reduce((sum, payment) => sum + payment.amount, 0);

  const totalPaid = positivePayments.reduce(
    (sum, payment) => sum + payment.amount,
    0,
  );

  return {
    heldCash,
    nonCash,
    totalPaid,
  };
}

function getTimelineTime(value?: string | null) {
  return parseDateValue(value)?.getTime() ?? Number.MAX_SAFE_INTEGER;
}

function getSaleTotalReturn(sale: SaleDetail) {
  return (
    sale.returns?.reduce(
      (sum, ret) => sum + Number(ret.total_return || 0),
      0,
    ) || 0
  );
}

function getSaleExchangeAdjustment(sale: SaleDetail) {
  return Number(sale.financial_summary?.exchangeAdjustment || 0);
}

function getSaleNetTotal(sale: SaleDetail) {
  return Number(sale.financial_summary?.finalRevenue ?? sale.grand_total ?? 0);
}

function getSaleBillableTotal(sale: SaleDetail) {
  return Number(
    sale.financial_summary?.finalBillableTotal ??
      getSaleNetTotal(sale) + Number(sale.pass_through_total || 0),
  );
}

function getFinalPaidAmount(sale: SaleDetail) {
  return Number(sale.financial_summary?.totalPaid ?? sale.paid_amount ?? 0);
}

function getFinalRemainingDebt(sale: SaleDetail) {
  return Number(
    sale.financial_summary?.remainingDebt ?? sale.remaining_amount ?? 0,
  );
}

function getFinalPaymentStatus(sale: SaleDetail) {
  const finalPaidAmount = getFinalPaidAmount(sale);
  const finalRemainingDebt = getFinalRemainingDebt(sale);

  if (
    sale.payment_status === "VOID" ||
    sale.payment_status === "CANCELLED" ||
    sale.payment_status === "RETURNED" ||
    sale.payment_status === "WRITTEN_OFF"
  ) {
    return sale.payment_status;
  }

  if (finalRemainingDebt <= 0) {
    return "PAID";
  }

  if (finalPaidAmount > 0) {
    return "PARTIAL";
  }

  return "DEBT";
}

function hasSaleProcessHistory(sale: SaleDetail) {
  return Boolean(
    Number(sale.returns?.length || 0) > 0 ||
      Number(sale.exchange_transactions?.length || 0) > 0,
  );
}

function getPositivePaymentBreakdown(sale: SaleDetail) {
  const grouped = new Map<string, number>();

  sale.customer_payments
    .filter((payment) => Number(payment.payment_amount || 0) > 0)
    .forEach((payment) => {
      const method = String(payment.payment_method || "BAYAR").trim() || "BAYAR";
      grouped.set(
        method,
        (grouped.get(method) || 0) + Number(payment.payment_amount || 0),
      );
    });

  return Array.from(grouped.entries()).map(([payment_method, amount]) => ({
    payment_method,
    amount,
  }));
}

function getFinalReceiptPaymentMethod(sale: SaleDetail) {
  const positivePayments = getPositivePaymentBreakdown(sale);

  if (hasSaleProcessHistory(sale)) {
    return positivePayments.length > 1 ? "BAYAR" : positivePayments[0]?.payment_method || sale.payment_method || "BAYAR";
  }

  if (positivePayments.length > 1) {
    return "BAYAR";
  }

  return positivePayments[0]?.payment_method || sale.payment_method || "BAYAR";
}

function getFinalReceiptPaymentBreakdown(sale: SaleDetail) {
  if (hasSaleProcessHistory(sale)) {
    // Untuk nota final setelah retur/exchange, jangan tampilkan histori bayar/refund.
    // Receipt cukup menampilkan satu baris bayar bersih.
    return [];
  }

  return addChangeToCashPaymentBreakdown(
    getPositivePaymentBreakdown(sale),
    Number(sale.change_amount || 0),
  );
}

function getReturnedQty(item: SaleItem) {
  return (item.return_items || []).reduce(
    (sum, ret) => sum + Number(ret.qty || 0),
    0,
  );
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

function formatSaleDetailItemName(item: CurrentSaleItem) {
  if (!shouldShowReceiptUnit(item.unit_name)) {
    return item.name;
  }

  return `${item.name} (${item.unit_name})`;
}

function formatSaleDetailQty(item: CurrentSaleItem) {
  if (item.show_qty === false) {
    return "1";
  }

  if (!shouldShowReceiptUnit(item.unit_name)) {
    return `${item.qty}`;
  }

  return `${item.qty} ${item.unit_name}`;
}

function isControlBoxName(value?: string | null) {
  return /control\s*box|controlbox|ctrl\s*box/i.test(String(value || ""));
}

function normalizePrintName(value: string) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function appendControlBoxToItemName(value: string) {
  const normalized = normalizePrintName(value);

  if (!normalized) return "Control Box";

  if (isControlBoxName(normalized)) {
    return normalized
      .split(/\s+\+\s+/)
      .map((segment) =>
        isControlBoxName(segment) ? "Control Box" : segment.trim(),
      )
      .filter(Boolean)
      .join(" + ");
  }

  return `${normalized} + Control Box`;
}

function shouldMergeFreeControlBox(item: CurrentSaleItem) {
  return (
    isControlBoxName(item.name) &&
    Number(item.total || 0) <= 0 &&
    Number(item.unit_price || 0) <= 0
  );
}

function getPrintableSaleItems(items: CurrentSaleItem[]) {
  const result: CurrentSaleItem[] = [];
  let pendingFreeControlBoxCount = 0;

  for (const item of items) {
    if (shouldMergeFreeControlBox(item)) {
      if (result.length > 0) {
        const previous = result[result.length - 1];

        if (!isControlBoxName(previous.name)) {
          result[result.length - 1] = {
            ...previous,
            name: appendControlBoxToItemName(previous.name),
          };

          continue;
        }
      }

      pendingFreeControlBoxCount += 1;
      continue;
    }

    const nextItem = { ...item };

    if (pendingFreeControlBoxCount > 0) {
      nextItem.name = appendControlBoxToItemName(nextItem.name);
      pendingFreeControlBoxCount = 0;
    }

    result.push(nextItem);
  }

  return result;
}


/*
 * Menyamakan total baris item pada nota final dengan financial_summary.finalRevenue.
 *
 * Kasus penting:
 * - Komponen gratis (mis. Control Box) diretur dengan nominal manual.
 * - Komponen tersebut memang hilang dari daftar item, tetapi refund manual harus
 *   mengurangi harga item utama pada nota final.
 *
 * Harga/HPP transaksi di database tidak diubah. Penyesuaian ini hanya untuk
 * representasi nota setelah retur/exchange agar jumlah baris = TOTAL final.
 */
function reconcilePrintableSaleItemsToFinalTotal(
  items: CurrentSaleItem[],
  targetTotal: number,
) {
  const result = items.map((item) => ({ ...item }));
  const normalizedTarget = Math.max(Number(targetTotal || 0), 0);

  if (result.length === 0) {
    return result;
  }

  const currentTotal = result.reduce(
    (sum, item) => sum + Number(item.total || 0),
    0,
  );

  let difference = normalizedTarget - currentTotal;

  if (Math.abs(difference) < 0.005) {
    return result;
  }

  const updateItemTotal = (index: number, nextTotal: number) => {
    const normalizedTotal = Math.max(Number(nextTotal || 0), 0);
    const qty = Number(result[index].qty || 0);

    result[index] = {
      ...result[index],
      total: normalizedTotal,
      unit_price: qty > 0 ? normalizedTotal / qty : normalizedTotal,
    };
  };

  /*
   * Bila final total lebih kecil, kurangi dari baris dengan nilai terbesar.
   * Ini membuat refund komponen Rp0 dialokasikan kembali ke barang utama
   * (contoh pompa) tanpa menghasilkan baris refund semu pada nota.
   */
  if (difference < 0) {
    let amountToReduce = Math.abs(difference);

    const indexesByLargestTotal = result
      .map((item, index) => ({
        index,
        total: Math.max(Number(item.total || 0), 0),
      }))
      .sort((first, second) => second.total - first.total);

    for (const candidate of indexesByLargestTotal) {
      if (amountToReduce <= 0.005) break;

      const currentItemTotal = Math.max(
        Number(result[candidate.index].total || 0),
        0,
      );
      const reduction = Math.min(currentItemTotal, amountToReduce);

      updateItemTotal(
        candidate.index,
        currentItemTotal - reduction,
      );

      amountToReduce -= reduction;
    }

    difference = normalizedTarget - result.reduce(
      (sum, item) => sum + Number(item.total || 0),
      0,
    );
  }

  /*
   * Selisih positif atau sisa pembulatan ditempatkan pada baris terbesar.
   * Dengan begitu jumlah seluruh baris selalu identik dengan TOTAL final.
   */
  if (Math.abs(difference) >= 0.005) {
    const targetIndex = result.reduce(
      (selectedIndex, item, index, allItems) =>
        Number(item.total || 0) >
        Number(allItems[selectedIndex]?.total || 0)
          ? index
          : selectedIndex,
      0,
    );

    updateItemTotal(
      targetIndex,
      Number(result[targetIndex].total || 0) + difference,
    );
  }

  return result;
}

function isCashReceiptPaymentMethod(value?: string | null) {
  return ["CASH", "TUNAI"].includes(
    String(value || "").trim().toUpperCase(),
  );
}

function addChangeToCashPaymentBreakdown(
  payments: {
    payment_method: string;
    amount: number;
  }[],
  changeAmount: number,
) {
  const change = Number(changeAmount || 0);

  if (change <= 0 || payments.length === 0) {
    return payments;
  }

  const cashIndex = [...payments]
    .map((payment, index) => ({
      index,
      isCash: isCashReceiptPaymentMethod(payment.payment_method),
    }))
    .reverse()
    .find((payment) => payment.isCash)?.index;

  if (cashIndex === undefined) {
    return payments;
  }

  return payments.map((payment, index) =>
    index === cashIndex
      ? {
          ...payment,
          amount: Number(payment.amount || 0) + change,
        }
      : payment,
  );
}

function getCurrentSaleItems(sale: SaleDetail): CurrentSaleItem[] {
  const exchanges = [...(sale.exchange_transactions || [])].sort((a, b) => {
    const aTime = new Date(a.created_at || 0).getTime();
    const bTime = new Date(b.created_at || 0).getTime();

    if (aTime !== bTime) return aTime - bTime;
    return a.id - b.id;
  });

  const allExchangeReturns = exchanges.flatMap(
    (exchange) => exchange.exchange_return_items || [],
  );

  const originalItems: CurrentSaleItem[] = (sale.sale_items || [])
    .map((item) => {
      const originalQty = Number(item.qty || 0);
      const returnedQty = getReturnedQty(item);
      const exchangedQty = allExchangeReturns
        .filter(
          (returnItem) => Number(returnItem.sale_item_id || 0) === item.id,
        )
        .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

      const remainingQty = Math.max(
        0,
        originalQty - returnedQty - exchangedQty,
      );

      const netUnitPrice =
        originalQty > 0
          ? Number(item.total_price || 0) / originalQty
          : Number(item.unit_price || 0);

      return {
        key: `SALE_ITEM:${item.id}`,
        id: item.id,
        source_type: "SALE_ITEM" as const,
        source_id: item.id,
        product_id: item.product_id,
        name: item.products?.name || item.products?.product_name || "-",
        sku: item.products?.sku || "-",
        unit_name: item.product_units?.unit_name || "Unit",
        qty: remainingQty,
        unit_price: netUnitPrice,
        total: remainingQty * netUnitPrice,
        discount: Number(item.discount || 0),
        original_qty: originalQty,
        group_name: item.group_name || null,
        origin_label: "Pembelian awal",
      };
    })
    .filter((item) => item.qty > 0);

  const replacementItems: CurrentSaleItem[] = exchanges.flatMap((exchange) =>
    (exchange.exchange_new_items || [])
      .map((item) => {
        const exchangedAgainQty = allExchangeReturns
          .filter(
            (returnItem) =>
              Number(returnItem.exchange_new_item_id || 0) === item.id,
          )
          .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

        const remainingQty = Math.max(
          0,
          Number(item.qty || 0) - exchangedAgainQty,
        );
        const unitPrice = Number(item.unit_price || 0);

        return {
          key: `EXCHANGE_NEW_ITEM:${item.id}`,
          id: item.id,
          source_type: "EXCHANGE_NEW_ITEM" as const,
          source_id: item.id,
          product_id: item.product_id,
          name: item.products?.name || "-",
          sku: item.products?.sku || "-",
          unit_name: item.product_units?.unit_name || "Unit",
          qty: remainingQty,
          unit_price: unitPrice,
          total: remainingQty * unitPrice,
          discount: 0,
          original_qty: Number(item.qty || 0),
          group_name: null,
          origin_label: exchange.exchange_number,
        };
      })
      .filter((item) => item.qty > 0),
  );

  return [...originalItems, ...replacementItems];
}

function getActivePassThroughItems(sale: SaleDetail): CurrentSaleItem[] {
  return (sale.sale_print_items || [])
    .filter(
      (item) =>
        item.is_active !== false &&
        String(item.charge_mode || "").toUpperCase() === "PASS_THROUGH",
    )
    .map((item) => {
      const showQty = item.show_qty !== false;
      const qty = showQty ? Math.max(Number(item.qty || 0), 0) : 1;
      const total = Math.max(Number(item.total_price || 0), 0);
      const unitPrice =
        qty > 0 ? total / qty : Math.max(Number(item.unit_price || 0), 0);

      return {
        key: `PASS_THROUGH:${item.id}`,
        id: item.id,
        source_type: "PASS_THROUGH" as const,
        source_id: item.id,
        product_id: item.product_id || undefined,
        name: item.name_snapshot || "Jasa Titipan",
        sku: "NON-OMZET",
        unit_name: item.unit_name_snapshot || "JASA",
        qty,
        unit_price: unitPrice,
        total,
        discount: 0,
        original_qty: qty,
        group_name: null,
        origin_label: "Jasa titipan · Non-Omzet",
        show_qty: showQty,
        is_pass_through: true,
      };
    });
}

function getSaleThrTransactions(sale: SaleDetail) {
  return [...(sale.customer_thr_transactions || [])].sort((first, second) => {
    const firstTime = getTimelineTime(first.created_at);
    const secondTime = getTimelineTime(second.created_at);

    if (firstTime !== secondTime) return firstTime - secondTime;

    return Number(first.id || 0) - Number(second.id || 0);
  });
}

function getThrStatusLabel(value?: string | null) {
  const normalized = String(value || "").toUpperCase();

  if (normalized === "EARNED") return "Masuk Saldo";
  if (normalized === "PENDING") return "Pending";
  if (normalized === "REVERSED") return "Ditarik";
  if (normalized === "CANCELLED") return "Dibatalkan";

  return normalized || "-";
}

function getThrStatusBadgeClass(value?: string | null) {
  const normalized = String(value || "").toUpperCase();

  if (normalized === "EARNED") {
    return "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300";
  }

  if (normalized === "PENDING") {
    return "border-amber-400/25 bg-amber-400/[0.08] text-amber-300";
  }

  if (normalized === "REVERSED" || normalized === "CANCELLED") {
    return "border-rose-400/25 bg-rose-400/[0.08] text-rose-300";
  }

  return "border-slate-700 bg-slate-900 text-[rgb(var(--btp-text-soft))]";
}

function getThrTypeLabel(value?: string | null) {
  const normalized = String(value || "").toUpperCase();

  if (normalized === "SALE_EARN") return "THR Produk";
  if (normalized === "PACKAGE_EARN") return "THR Paket";
  if (normalized === "RETURN_REVERSAL") return "Retur";
  if (normalized === "EXCHANGE_INCREASE") return "Tambahan Exchange";
  if (normalized === "EXCHANGE_REVERSAL") return "Pengurangan Exchange";
  if (normalized === "VOID_REVERSAL") return "Void";

  return normalized || "THR";
}

export default function SaleDetailPage() {
  const user = useAuthStore((state) => state.user);
  const isOwner = user?.role === "OWNER";

  const toast = useToast();
  const { confirm } = useConfirm();

  const { id } = useParams();
  const navigate = useNavigate();


  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [printExchange, setPrintExchange] =
    useState<ExchangeTransaction | null>(null);



  const [lastReceipt, setLastReceipt] = useState<ReceiptData | null>(null);
  const [storeSetting, setStoreSetting] = useState<StorePrintSetting>(
    DEFAULT_STORE_PRINT_SETTING,
  );

  const [printerProfile, setPrinterProfile] = useState<PrintProfile>(
    getLocalPrintProfile(),
  );
  const [voidLoading, setVoidLoading] = useState(false);

  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const [cancelDebtRefundCashAmount, setCancelDebtRefundCashAmount] =
    useState("");
  const [cancelDebtRefundTransferAmount, setCancelDebtRefundTransferAmount] =
    useState("");
  const [cancelDebtCashSource, setCancelDebtCashSource] =
    useState<"CASH_DRAWER" | "CASH_STORAGE">("CASH_STORAGE");
  const [cancelDebtHeldCashReleaseSource, setCancelDebtHeldCashReleaseSource] =
    useState<"CASH_DRAWER" | "CASH_STORAGE">("CASH_STORAGE");

  const [cancelDebtModalOpen, setCancelDebtModalOpen] = useState(false);

  const [cancelDebtReason, setCancelDebtReason] = useState("");

  const [cancelDebtLoading, setCancelDebtLoading] = useState(false);

  const [refundModalOpen, setRefundModalOpen] = useState(false);

  const [refundForm, setRefundForm] = useState({
    refund_method: "CASH",
    notes: "",
  });

  const [refundLoading, setRefundLoading] = useState(false);

  const [writeOffModalOpen, setWriteOffModalOpen] = useState(false);
  const [writeOffReason, setWriteOffReason] = useState("");
  const [writeOffLoading, setWriteOffLoading] = useState(false);
  const [thrCancelLoading, setThrCancelLoading] = useState(false);

  const [manualHppInput, setManualHppInput] = useState("");
  const [manualHppNote, setManualHppNote] = useState("");
  const [manualHppSaving, setManualHppSaving] = useState(false);

  const fetchSaleDetail = useCallback(async () => {
    try {
      const response = await api.get(`/sales/${id}`);
      setSale(response.data);
      setManualHppInput(
        formatCurrencyInput(Number(response.data?.manual_hpp_amount || 0)),
      );
      setManualHppNote(String(response.data?.manual_hpp_note || ""));
    } catch (error) {
      console.error("Gagal mengambil detail transaksi:", error);
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal mengambil detail transaksi"
        : "Gagal mengambil detail transaksi";

      toast.error("Gagal mengambil detail transaksi", message);
    }
  }, [id, toast]);

  const fetchStoreSetting = useCallback(async () => {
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
  }, []);

  const fetchDefaultPrinterProfile = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    const loadData = async () => {
      await Promise.all([
        fetchSaleDetail(),
        fetchStoreSetting(),
        fetchDefaultPrinterProfile(),
      ]);
    };

    void loadData();
  }, [fetchSaleDetail, fetchStoreSetting, fetchDefaultPrinterProfile]);

  const getStatusBadge = (status: string) => {
    const normalized = status?.toUpperCase();

    if (normalized === "PAID") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-400">
          Lunas
        </span>
      );
    }

    if (normalized === "PARTIAL") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-400">
          Sebagian
        </span>
      );
    }

    if (normalized === "DEBT") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-400">
          Hutang
        </span>
      );
    }

    if (normalized === "WRITTEN_OFF") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-fuchsia-500/30 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-semibold text-fuchsia-400">
          Kerugian Piutang
        </span>
      );
    }

    if (normalized === "PARTIAL_RETURN") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-orange-500/30 bg-orange-500/15 px-2.5 py-1 text-[11px] font-semibold text-orange-400">
          Retur Sebagian
        </span>
      );
    }

    if (normalized === "RETURNED") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-400">
          Returned
        </span>
      );
    }

    if (normalized === "VOID" || normalized === "CANCELLED") {
      return (
        <span className="inline-flex whitespace-nowrap rounded-full border border-slate-500/30 bg-slate-500/15 px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
          {normalized}
        </span>
      );
    }

    return (
      <span className="inline-flex whitespace-nowrap rounded-full border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
        {status || "-"}
      </span>
    );
  };

  const handlePrintNormal = () => {
    if (!sale) return;

    const finalRevenue = Number(
      sale.financial_summary?.finalRevenue ?? sale.grand_total ?? 0,
    );
    const finalBillableTotal = getSaleBillableTotal(sale);

    const finalPaid = Number(
      sale.financial_summary?.totalPaid ?? sale.paid_amount ?? 0,
    );

    const finalRemaining = Number(
      sale.financial_summary?.remainingDebt ?? sale.remaining_amount ?? 0,
    );

    setPrintExchange(null);

    const printStoreSetting = getCurrentPrintStoreSetting(storeSetting);

    const paymentBreakdown = getFinalReceiptPaymentBreakdown(sale);
    const printableRevenueItems =
      reconcilePrintableSaleItemsToFinalTotal(
        getPrintableSaleItems(getCurrentSaleItems(sale)),
        finalRevenue,
      );
    const passThroughItems = getActivePassThroughItems(sale);
    const printableReceiptItems = [
      ...printableRevenueItems,
      ...passThroughItems,
    ];
    // Only exact, current canonical snapshots preserve the saved OWNER order.
    // A final receipt after returns/exchanges must use the existing live reconciliation.
    const canonicalLines = !hasSaleProcessHistory(sale)
      ? getStoredCanonicalReceiptLines(sale.sale_print_items, sale.sale_items,
          sale.subtotal, sale.discount, finalRevenue)
      : null;
    const canonicalReceiptItems: ReceiptData["items"] | null = canonicalLines
      ? [
          ...canonicalLines.map((line) => ({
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
          })),
          ...passThroughItems.map((item) => ({
            id: item.id,
            name: formatSaleDetailItemName(item),
            qty: item.show_qty === false ? 1 : item.qty,
            price: item.unit_price,
            discount: item.discount,
            subtotal: item.total,
            group_name: item.group_name,
            show_qty: item.show_qty !== false,
            item_type: "SERVICE" as const,
          })),
        ]
      : null;

    setLastReceipt({
      storeName: printStoreSetting.store_name,
      storeAddress: printStoreSetting.store_address,
      storePhone: printStoreSetting.store_phone,
      storeLogoUrl: resolvePrintLogoUrl(printStoreSetting.store_logo_url),
      footer: printStoreSetting.invoice_footer,
      invoiceNumber: sale.invoice_number,
      date: formatDate(sale.created_at),
      dueDate: formatPrintDueDate(sale.due_date),
      cashierName: sale.users?.name || sale.users?.username || "-",
      customerName: sale.customer_name || "Umum",
      paymentMethod: getFinalReceiptPaymentMethod(sale),
      items: canonicalReceiptItems ?? printableReceiptItems.map((item) => ({
        id: item.id,
        name: formatSaleDetailItemName(item),
        qty: item.show_qty === false ? 1 : item.qty,
        price: item.unit_price,
        discount: item.discount,
        subtotal: item.total,
        group_name: item.group_name,
        show_qty: item.show_qty !== false,
        item_type: item.is_pass_through ? "SERVICE" : "PRODUCT",
      })),
      total: finalBillableTotal,
      paidAmount: finalPaid,
      remainingAmount: finalRemaining,
      subtotal: hasSaleProcessHistory(sale)
        ? printableReceiptItems.reduce((sum, item) => sum + item.total, 0)
        : Number(sale.subtotal || 0) + Number(sale.pass_through_total || 0),
      discount: hasSaleProcessHistory(sale)
        ? 0
        : Number(sale.discount || 0),
      changeAmount: Number(sale.change_amount || 0),
      paymentBreakdown,
      transactionType: sale.transaction_type || "PAID",

      paymentStatus: getFinalPaymentStatus(sale),
    });
  };

  const handlePrintExchange = () => {
    if (!sale) return;

    const latestExchange = sale.exchange_transactions?.[0];

    if (!latestExchange) return;

    setLastReceipt(null);
    setPrintExchange(latestExchange);
  };

  const handleSaveManualHpp = async () => {
    if (!sale) return;

    const amount = parseCurrencyInput(manualHppInput);

    if (amount < 0) {
      toast.warning("HPP manual tidak valid", "Nominal HPP tidak boleh minus.");
      return;
    }

    try {
      setManualHppSaving(true);

      const response = await api.patch(`/sales/${sale.id}/manual-hpp`, {
        manual_hpp_amount: amount,
        manual_hpp_note: manualHppNote.trim() || null,
      });

      setSale(response.data);
      setManualHppInput(
        formatCurrencyInput(Number(response.data?.manual_hpp_amount || 0)),
      );
      setManualHppNote(String(response.data?.manual_hpp_note || ""));

      toast.success(
        "HPP manual tersimpan",
        "Gross profit invoice lama sudah dihitung ulang.",
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menyimpan HPP manual"
        : "Gagal menyimpan HPP manual";

      toast.error("Gagal menyimpan HPP manual", message);
    } finally {
      setManualHppSaving(false);
    }
  };

  const handleVoidSale = async () => {
    if (!sale) return;

    if (!voidReason.trim()) {
      toast.warning(
        "Alasan void wajib diisi",
        "Masukkan alasan pembatalan transaksi.",
      );
      return;
    }

    try {
      const confirmed = await confirm({
        title: "Void transaksi ini?",
        message: "Transaksi akan dibatalkan, stok akan dikembalikan, dan histori tetap tersimpan.",
        confirmText: "Ya, void",
        cancelText: "Batal",
        variant: "danger",
      });

      if (!confirmed) return;

      setVoidLoading(true);

      await sendProtectedMutation(api, "POST", `/sales/${sale.id}/void`, {
        void_reason: voidReason.trim(),
      });

      toast.success(
        "Transaksi berhasil di-void",
        "Stok dan histori transaksi sudah diperbarui.",
      );

      setVoidModalOpen(false);
      setVoidReason("");

      await fetchSaleDetail();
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
            ).response?.data?.message || "Gagal void transaksi"
          : "Gagal void transaksi";

      toast.error("Gagal void transaksi", message);
    } finally {
      setVoidLoading(false);
    }
  };

  const handleWriteOffExchange = async () => {
    if (!openExchangeDebt) return;

    if (!writeOffReason.trim()) {
      toast.warning(
        "Alasan kerugian wajib diisi",
        "Jelaskan mengapa tambahan exchange tidak dapat ditagih.",
      );
      return;
    }

    const approved = await confirm({
      title: "Catat sebagai Kerugian Piutang?",
      message: `${formatRupiah(
        Number(
          openExchangeDebt.remaining_amount ||
            openExchangeDebt.difference_amount ||
            0,
        ),
      )} tidak akan dianggap sebagai pembayaran. Tambahan THR yang masih pending akan dibatalkan.`,
      confirmText: "Catat Kerugian",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!approved) return;

    try {
      setWriteOffLoading(true);

      await api.post(`/exchanges/${openExchangeDebt.id}/write-off`, {
        reason: writeOffReason.trim(),
      });

      toast.success(
        "Piutang exchange dicatat sebagai kerugian",
        "Invoice tidak lagi memiliki sisa tambahan exchange.",
      );

      setWriteOffModalOpen(false);
      setWriteOffReason("");
      await fetchSaleDetail();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal mencatat kerugian"
        : "Gagal mencatat kerugian";

      toast.error("Write-off gagal", message);
    } finally {
      setWriteOffLoading(false);
    }
  };

  const handleCancelPendingProductThr = async () => {
    if (!sale || !isOwner) return;

    const approved = await confirm({
      title: "Batalkan THR Produk?",
      message:
        "Customer, harga langganan, dan piutang tetap terhubung. Hanya THR produk yang masih pending pada invoice ini yang dibatalkan.",
      confirmText: "Batalkan THR",
      cancelText: "Kembali",
      variant: "danger",
    });

    if (!approved) return;

    try {
      setThrCancelLoading(true);
      await api.post(`/sales/${sale.id}/cancel-product-thr`, {
        reason: "Harga khusus customer; THR tidak diberikan",
      });
      toast.success(
        "THR produk dibatalkan",
        "Piutang dan customer transaksi tetap tidak berubah.",
      );
      await fetchSaleDetail();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal membatalkan THR produk"
        : "Gagal membatalkan THR produk";
      toast.error("Pembatalan THR gagal", message);
    } finally {
      setThrCancelLoading(false);
    }
  };

  const currentRevenueItems = sale ? getCurrentSaleItems(sale) : [];
  const currentPassThroughItems = sale ? getActivePassThroughItems(sale) : [];
  const currentSaleItems = [
    ...currentRevenueItems,
    ...currentPassThroughItems,
  ];

  const currentItemsTotal = currentSaleItems.reduce(
    (sum, item) => sum + item.total,
    0,
  );

  const latestExchange = sale?.exchange_transactions?.[0] || null;

  const openExchangeDebt = sale?.exchange_transactions?.find(
    (exchange) =>
      exchange.settlement_type === "ADDITIONAL_PAYMENT" &&
      ["UNPAID", "PARTIAL", "OVERDUE"].includes(
        exchange.settlement_status || "UNPAID",
      ) &&
      Number(exchange.previous_remaining_amount || 0) <= 0,
  ) || null;

  if (!sale) {
    return (
      <main className="studio-sales bqfo-sales bqfo-sales-detail sale-detail-shell w-full max-w-none space-y-3">
        <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[#0b1120] p-6 text-center text-sm font-bold text-[rgb(var(--btp-text-soft))] shadow-sm">
          Memuat detail transaksi...
        </div>
      </main>
    );
  }

  const canCancelDebtSale =
    ["DEBT", "PARTIAL"].includes(sale.payment_status || "") &&
    Number(sale.exchange_transactions?.length || 0) <= 0 &&
    Number(sale.returns?.length || 0) <= 0;


  const overpaidAmount = Math.max(
    getFinalPaidAmount(sale) - getSaleBillableTotal(sale),
    0,
  );

  const thrTransactions = getSaleThrTransactions(sale);
  const thrEarnedAmount = thrTransactions
    .filter((transaction) => String(transaction.status || "").toUpperCase() === "EARNED")
    .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const thrPendingAmount = thrTransactions
    .filter((transaction) => String(transaction.status || "").toUpperCase() === "PENDING")
    .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const thrPendingProductAmount = thrTransactions
    .filter(
      (transaction) =>
        String(transaction.status || "").toUpperCase() === "PENDING" &&
        String(transaction.transaction_type || "").toUpperCase() === "SALE_EARN",
    )
    .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const thrReversedAmount = Math.abs(
    thrTransactions
      .filter((transaction) =>
        ["REVERSED", "CANCELLED"].includes(
          String(transaction.status || "").toUpperCase(),
        ),
      )
      .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0),
  );


  const canProcessReturn =
    isOwner &&
    getFinalRemainingDebt(sale) <= 0 &&
    currentSaleItems.length > 0 &&
    !["VOID", "CANCELLED", "RETURNED"].includes(
      (sale.payment_status || "").toUpperCase(),
    );

  const cancelDebtPaymentSummary = getCancelDebtPaymentSummary(sale);

  const cancelDebtRefundCashValue = parseCurrencyInput(
    cancelDebtRefundCashAmount,
  );
  const cancelDebtRefundTransferValue = parseCurrencyInput(
    cancelDebtRefundTransferAmount,
  );
  const cancelDebtRefundTotal =
    cancelDebtRefundCashValue + cancelDebtRefundTransferValue;
  const cancelDebtHeldCashUsed = Math.min(
    cancelDebtPaymentSummary.heldCash,
    cancelDebtRefundCashValue,
  );
  const cancelDebtCashShortfall = Math.max(
    cancelDebtRefundCashValue - cancelDebtPaymentSummary.heldCash,
    0,
  );
  const cancelDebtHeldCashRemaining = Math.max(
    cancelDebtPaymentSummary.heldCash - cancelDebtHeldCashUsed,
    0,
  );
  const cancelDebtRefundIsValid =
    cancelDebtPaymentSummary.totalPaid <= 0 ||
    cancelDebtRefundTotal === cancelDebtPaymentSummary.totalPaid;

  const openCancelDebtModal = () => {
    const summary = getCancelDebtPaymentSummary(sale);

    setCancelDebtRefundCashAmount(formatCurrencyInput(summary.totalPaid));
    setCancelDebtRefundTransferAmount("");
    setCancelDebtCashSource("CASH_STORAGE");
    setCancelDebtHeldCashReleaseSource("CASH_STORAGE");
    setCancelDebtModalOpen(true);
  };

  const handleCancelDebtSale = async () => {
    if (!sale) return;

    if (
      cancelDebtPaymentSummary.totalPaid > 0 &&
      !cancelDebtRefundIsValid
    ) {
      toast.warning(
        "Total refund belum sesuai",
        `Total refund harus sama dengan ${formatRupiah(
          cancelDebtPaymentSummary.totalPaid,
        )}.`,
      );
      return;
    }

    const refunds = [];

    if (cancelDebtRefundCashValue > 0) {
      refunds.push({
        method: "CASH",
        amount: cancelDebtRefundCashValue,
        cash_source: cancelDebtCashSource,
      });
    }

    if (cancelDebtRefundTransferValue > 0) {
      refunds.push({
        method: "TRANSFER",
        amount: cancelDebtRefundTransferValue,
      });
    }

    try {
      setCancelDebtLoading(true);

      await api.post(`/sales/${sale.id}/cancel-debt`, {
        cancel_reason: cancelDebtReason || "Cancel invoice hutang",
        refunds,
        held_cash_release_source: cancelDebtHeldCashReleaseSource,
      });

      toast.success(
        "Invoice hutang dibatalkan",
        "Stok, batch, refund, dan uang titipan cash sudah diperbarui.",
      );

      setCancelDebtModalOpen(false);
      setCancelDebtReason("");
      setCancelDebtRefundCashAmount("");
      setCancelDebtRefundTransferAmount("");
      setCancelDebtCashSource("CASH_STORAGE");
      setCancelDebtHeldCashReleaseSource("CASH_STORAGE");

      await fetchSaleDetail();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal membatalkan invoice hutang"
        : "Gagal membatalkan invoice hutang";

      toast.error("Gagal membatalkan invoice hutang", message);
    } finally {
      setCancelDebtLoading(false);
    }
  };

  const finalStatus = getFinalPaymentStatus(sale);

  const closePrintPreview = () => {
    setLastReceipt(null);
    setPrintExchange(null);
  };

  const printCurrentPreview = () => {
    window.setTimeout(() => {
      void printBubiqReceiptInIsolatedFrame("sale", printerProfile);
    }, 120);
  };

  const getPrintPreviewTitle = () => printExchange ? "Preview Nota Tukar" : "Preview Struk";

  const saleCreatedTime = getTimelineTime(sale.created_at);

  const timelineEvents = [
    {
      id: "created",
      title: "Sale Created",
      detail: `Invoice dibuat oleh ${sale.users?.name || sale.users?.username || "-"}`,
      amount: Number(sale.grand_total || 0),
      date: sale.created_at,
      icon: PlusCircle,
      color: "text-[rgb(var(--btp-primary))]",
      bg: "bg-[rgb(var(--btp-primary-soft))]",
      border: "border-[rgb(var(--btp-primary-border))]",
      prefix: "+",
      sortGroup: 0,
      sortSequence: 0,
    },
    ...sale.customer_payments.map((payment, index) => {
      const paymentTime = getTimelineTime(payment.payment_date);

      return {
        id: `payment-${payment.id}`,
        title:
          Number(payment.payment_amount || 0) < 0
            ? "Refund Payment"
            : "Payment Received",
        detail: `${payment.payment_method || "-"}${payment.notes ? ` · ${payment.notes}` : ""}`,
        amount: Number(payment.payment_amount || 0),
        date: payment.payment_date,
        icon: DollarSign,
        color:
          Number(payment.payment_amount || 0) < 0
            ? "text-rose-400"
            : "text-emerald-400",
        bg:
          Number(payment.payment_amount || 0) < 0
            ? "bg-rose-500/10"
            : "bg-emerald-500/10",
        border:
          Number(payment.payment_amount || 0) < 0
            ? "border-rose-500/25"
            : "border-emerald-500/25",
        prefix: Number(payment.payment_amount || 0) < 0 ? "-" : "+",
        sortGroup:
          paymentTime <= saleCreatedTime ? 10 : 30,
        sortSequence: index,
      };
    }),
    ...(sale.returns || []).map((retur, index) => ({
      id: `return-${retur.id}`,
      title: "Return Processed",
      detail: `${retur.return_items.length} item retur`,
      amount: -Number(retur.total_return || 0),
      date: retur.created_at,
      icon: RotateCcw,
      color: "text-amber-400",
      bg: "bg-amber-500/10",
      border: "border-amber-500/25",
      prefix: "-",
      sortGroup: 20,
      sortSequence: index,
    })),
    ...(sale.exchange_transactions || []).map((exchange, index) => ({
      id: `exchange-${exchange.id}`,
      title: "Exchange Processed",
      detail: `${exchange.exchange_number} · ${exchange.pricing_mode || "SYSTEM"}`,
      amount: Number(
        exchange.manual_difference ?? exchange.difference_amount ?? 0,
      ),
      date: exchange.created_at,
      icon: RefreshCw,
      color: "text-[rgb(var(--btp-primary))]",
      bg: "bg-[rgb(var(--btp-primary-soft))]",
      border: "border-[rgb(var(--btp-primary-border))]",
      prefix:
        Number(exchange.manual_difference ?? exchange.difference_amount ?? 0) >=
        0
          ? "+"
          : "-",
      sortGroup: 25,
      sortSequence: index,
    })),
    ...(sale.payment_status === "VOID" || sale.payment_status === "CANCELLED"
      ? [
          {
            id: "void",
            title: "Transaction Cancelled",
            detail: sale.cancel_reason || "Transaksi dibatalkan",
            amount: 0,
            date: sale.cancelled_at,
            icon: Ban,
            color: "text-rose-400",
            bg: "bg-rose-500/10",
            border: "border-rose-500/25",
            prefix: "",
            sortGroup: 40,
            sortSequence: 0,
          },
        ]
      : []),
  ].sort((a, b) => {
    if (a.id === "created") return -1;
    if (b.id === "created") return 1;

    const aTime = getTimelineTime(a.date);
    const bTime = getTimelineTime(b.date);

    if (aTime !== bTime) return aTime - bTime;

    if (a.sortGroup !== b.sortGroup) {
      return a.sortGroup - b.sortGroup;
    }

    return a.sortSequence - b.sortSequence;
  });

  const handleRefundOverpayment = async () => {
    if (!sale) return;

    try {
      setRefundLoading(true);

      await api.post(`/sales/${sale.id}/refund-overpayment`, refundForm);

      toast.success(
        "Refund berhasil",
        "Kelebihan bayar customer sudah dikembalikan.",
      );

      setRefundModalOpen(false);
      setRefundForm({
        refund_method: "CASH",
        notes: "",
      });

      await fetchSaleDetail();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal refund"
        : "Gagal refund";

      toast.error("Gagal refund", message);
    } finally {
      setRefundLoading(false);
    }
  };

  return (
    <main className="studio-sales bqfo-sales bqfo-sales-detail sale-detail-shell w-full max-w-none space-y-3">
      <style>{`

        /*
         * Modal stacking fix above MainLayout topbar.
         * Header/topbar memakai z tinggi, jadi semua modal halaman harus
         * memakai z-index global di atasnya.
         */
        .sale-modal-overlay {
          position: fixed !important;
          inset: 0 !important;
          z-index: 2147483000 !important;
          isolation: isolate !important;
        }

        .sale-modal-overlay > * {
          position: relative;
          z-index: 1;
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
      <div className="live-sale-detail-header bqfo-sales-hero flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/sales")}
            aria-label="Kembali ke riwayat transaksi"
            className="cursor-pointer inline-flex size-9 items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-slate-800 hover:text-[rgb(var(--btp-text))]"
          >
            <ArrowLeft className="size-4" />
          </button>

          <div>
            <div className="flex items-center gap-2">
              <h1 className="number-display text-xl font-bold text-[rgb(var(--btp-text))]">
                {sale.invoice_number}
              </h1>

              {getStatusBadge(finalStatus)}
            </div>

            <p className="mt-0.5 text-sm text-[rgb(var(--btp-text-soft))]">
              {sale.customer_name || "Umum"} · {formatDate(sale.created_at)}
            </p>
          </div>
        </div>

        <div className="bqfo-sales-actions flex flex-wrap items-center gap-2 xl:justify-end">
          <button
            type="button"
            onClick={handlePrintNormal}
            disabled={sale.payment_status === "VOID"}
            className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs font-bold text-[rgb(var(--btp-text))] transition hover:border-slate-700 hover:bg-slate-900 disabled:opacity-40"
          >
            <Printer className="size-4" />
            Cetak nota
          </button>

          {latestExchange && (
            <button
              type="button"
              onClick={handlePrintExchange}
              disabled={sale.payment_status === "VOID"}
              className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs font-bold text-[rgb(var(--btp-primary))] transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-primary-soft))] disabled:opacity-40"
            >
              <RefreshCw className="size-4" />
              Cetak exchange
            </button>
          )}

          {(isOwner || (sale.payment_status !== "VOID" && sale.payment_status !== "CANCELLED")) && (
            <details className="studio-sale-actions-more">
              <summary>Tindakan nota <span aria-hidden="true">⌄</span></summary>
              <div className="studio-sale-actions-list">
          {isOwner && openExchangeDebt && (
            <button
              type="button"
              onClick={() => setWriteOffModalOpen(true)}
              className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.08] px-3 text-xs font-bold text-rose-300 transition hover:border-rose-400/40 hover:bg-rose-500/[0.13]"
            >
              <Ban className="size-4" />
              Catat Kerugian Exchange
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              onClick={() => navigate(`/sales/${sale.id}/exchange`)}
              disabled={sale.payment_status === "VOID"}
              className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs font-bold text-[rgb(var(--btp-text))] transition hover:border-slate-700 hover:bg-slate-900 disabled:opacity-40"
            >
              <RefreshCw className="size-4" />
              Tukar barang
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              onClick={() => navigate(`/sales/${sale.id}/return`)}
              disabled={!canProcessReturn}
              title={
                getFinalRemainingDebt(sale) > 0
                  ? "Invoice hutang tidak dapat diretur"
                  : currentSaleItems.length === 0
                    ? "Tidak ada barang aktif yang dapat diretur"
                    : undefined
              }
              className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 text-xs font-bold text-amber-300 transition hover:border-amber-400/40 hover:bg-amber-500/[0.13] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="size-4" />
              Retur barang
            </button>
          )}

          {sale.payment_status !== "VOID" &&
            sale.payment_status !== "CANCELLED" && (
              <button
                type="button"
                onClick={() => setVoidModalOpen(true)}
                disabled={voidLoading}
                className="cursor-pointer inline-flex h-9 items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-bold text-rose-400 transition hover:bg-rose-500/15 disabled:opacity-40"
              >
                <Ban className="size-4" />
                Batalkan nota (Void)
              </button>
            )}
              </div>
            </details>
          )}
        </div>
      </div>

      <section className="studio-sales-kpis studio-detail-kpis" aria-label="Ringkasan nota">
        <article className="studio-sales-kpi bubiq-card"><span>Total tagihan</span><strong className="bubiq-mono">{formatRupiah(getSaleBillableTotal(sale))}</strong></article>
        <article className="studio-sales-kpi bubiq-card"><span>Terbayar</span><strong className="bubiq-mono">{formatRupiah(getFinalPaidAmount(sale))}</strong></article>
        <article className="studio-sales-kpi bubiq-card"><span>Sisa tagihan</span><strong className="bubiq-mono">{formatRupiah(getFinalRemainingDebt(sale))}</strong></article>
      </section>
      <div className="bqfo-sales-detail-layout grid grid-cols-12 gap-3">
        <section className="bqfo-sales-items col-span-12 space-y-3 lg:col-span-7 xl:col-span-7">
          <div className="card-surface overflow-hidden rounded-xl">
            <div className="border-b border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[rgb(var(--btp-text))]">
                    Barang pada nota
                  </h2>
                  <p className="mt-0.5 text-[10px] text-[rgb(var(--btp-text-soft))]">
                    Barang dan jasa tagihan aktif setelah retur, exchange, dan penyesuaian piutang.
                  </p>
                </div>

                {sale.exchange_transactions?.length ? (
                  <span className="rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-2.5 py-1 text-[10px] font-bold text-[rgb(var(--btp-primary))]">
                    Final after exchange
                  </span>
                ) : null}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="bqfo-sales-current-table w-full table-fixed">
              <thead>
                <tr className="border-b border-slate-800">
                  <th className="w-[44%] px-3.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                    Product
                  </th>
                  <th className="w-[12%] px-2.5 py-2.5 text-center text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                    Qty
                  </th>
                  <th className="w-[20%] px-2.5 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                    Unit Price
                  </th>
                  <th className="w-[24%] px-3.5 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                    Total
                  </th>
                </tr>
              </thead>

              <tbody>
                {currentSaleItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-10 text-center text-sm text-[rgb(var(--btp-text-soft))]"
                    >
                      Tidak ada barang aktif pada transaksi ini.
                    </td>
                  </tr>
                ) : (
                  currentSaleItems.map((item) => (
                    <tr
                      key={item.key}
                      className="border-b border-slate-800/60 table-row-hover last:border-0"
                    >
                      <td className="px-4 py-2.5">
                        <p className="break-words text-xs font-semibold leading-5 text-[rgb(var(--btp-text))]">
                          {formatSaleDetailItemName(item)}
                        </p>

                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="number-display text-[10px] text-[rgb(var(--btp-text-soft))]">
                            {item.sku}
                          </span>

                          <span className="rounded-md border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                            {item.origin_label}
                          </span>
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5 text-center">
                        <span className="number-display text-sm text-[rgb(var(--btp-text))]">
                          {formatSaleDetailQty(item)}
                        </span>
                      </td>

                      <td className="px-3.5 py-2.5 text-right">
                        <span className="number-display text-sm text-[rgb(var(--btp-text-muted))]">
                          {formatRupiah(item.unit_price)}
                        </span>
                      </td>

                      <td className="px-4 py-2.5 text-right">
                        <span className="number-display break-words text-sm font-semibold leading-5 text-[rgb(var(--btp-text))]">
                          {formatRupiah(item.total)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot>
                <tr className="card-footer-surface border-t">
                  <td
                    colSpan={2}
                    className="px-3.5 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]"
                  >
                    Final Transaction Total
                  </td>

                  <td
                    colSpan={2}
                    className="number-display whitespace-nowrap px-3.5 py-2.5 text-right text-sm font-bold text-[rgb(var(--btp-primary))] xl:text-base"
                  >
                    {formatRupiah(getSaleNetTotal(sale))}
                  </td>
                </tr>
              </tfoot>
            </table>
            </div>

            {Math.abs(currentItemsTotal - getSaleBillableTotal(sale)) > 1 && (
              <div className="border-t border-amber-500/15 bg-amber-500/[0.04] px-4 py-2.5">
                <p className="text-[10px] leading-4 text-amber-300/75">
                  Jumlah line item aktif {formatRupiah(currentItemsTotal)}.
                  Total transaksi final tetap mengikuti ringkasan finansial
                  karena dapat mencakup penyesuaian retur atau exchange.
                </p>
              </div>
            )}
          </div>

          {!!sale.exchange_transactions?.length && (
            <div className="card-surface overflow-hidden rounded-xl">
              <div className="border-b border-slate-800 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <RefreshCw className="size-4 text-[rgb(var(--btp-primary))]" />
                  <div>
                    <h2 className="text-sm font-semibold text-[rgb(var(--btp-text))]">
                      Exchange History
                    </h2>
                    <p className="mt-0.5 text-[10px] text-[rgb(var(--btp-text-soft))]">
                      Riwayat barang lama dan barang pengganti pada setiap
                      proses.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3 p-4">
                {sale.exchange_transactions.map((exchange) => {
                  const finalDifference = Number(
                    exchange.manual_difference ??
                      exchange.difference_amount ??
                      0,
                  );

                  return (
                    <article
                      key={exchange.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/35 p-4"
                    >
                      <div className="flex flex-col gap-2 border-b border-slate-800/70 pb-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="number-display text-xs font-bold text-[rgb(var(--btp-primary))]">
                            {exchange.exchange_number}
                          </p>
                          <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                            {formatDate(exchange.created_at)}
                          </p>
                        </div>

                        <div className="text-left sm:text-right">
                          <p className="text-[9px] font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                            Selisih final
                          </p>
                          <p
                            className={`number-display mt-1 text-sm font-bold ${
                              finalDifference > 0
                                ? "text-amber-400"
                                : finalDifference < 0
                                  ? "text-rose-400"
                                  : "text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            {finalDifference > 0 ? "+" : ""}
                            {formatRupiah(finalDifference)}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)] md:items-stretch">
                        <div className="rounded-xl border border-amber-500/15 bg-amber-500/[0.04] p-3">
                          <p className="mb-2 text-[9px] font-bold uppercase tracking-wider text-amber-400/70">
                            Barang dikembalikan
                          </p>

                          <div className="space-y-2">
                            {exchange.exchange_return_items.map((item) => (
                              <div
                                key={item.id}
                                className="flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                    {item.products?.name || "-"}
                                  </p>
                                  <p className="number-display mt-0.5 text-[9px] text-[rgb(var(--btp-text-soft))]">
                                    {item.qty} × {formatRupiah(item.unit_price)}
                                  </p>
                                </div>

                                <p className="number-display shrink-0 text-[11px] font-bold text-amber-300">
                                  {formatRupiah(item.total)}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-center">
                          <div className="flex size-8 items-center justify-center rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                            <ArrowRight className="size-3.5" />
                          </div>
                        </div>

                        <div className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-3">
                          <p className="mb-2 text-[9px] font-bold uppercase tracking-wider text-[rgb(var(--btp-primary))]/70">
                            Barang pengganti
                          </p>

                          <div className="space-y-2">
                            {exchange.exchange_new_items.map((item) => (
                              <div
                                key={item.id}
                                className="flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                    {item.products?.name || "-"}
                                  </p>
                                  <p className="number-display mt-0.5 text-[9px] text-[rgb(var(--btp-text-soft))]">
                                    {item.qty}{" "}
                                    {item.product_units?.unit_name || "Unit"} ×{" "}
                                    {formatRupiah(item.unit_price)}
                                  </p>
                                </div>

                                <p className="number-display shrink-0 text-[11px] font-bold text-[rgb(var(--btp-primary))]">
                                  {formatRupiah(item.total)}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {exchange.notes && (
                        <p className="mt-3 rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-2 text-[10px] leading-4 text-[rgb(var(--btp-text-soft))]">
                          {exchange.notes}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bqfo-sales-payment-layout grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(230px,0.72fr)]">
            <div className="card-surface rounded-xl p-3.5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                Rincian pembayaran
              </p>

              <div className="space-y-2.5 text-sm">
                {(Number(sale.financial_summary?.returnRevenue || 0) > 0 ||
                  Math.abs(getSaleExchangeAdjustment(sale)) > 0) && (
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <span className="text-[rgb(var(--btp-text-soft))]">
                      Omzet Sebelum Retur / Exchange
                    </span>
                    <span className="number-display max-w-[55%] break-words text-right font-semibold leading-5 text-[rgb(var(--btp-text))]">
                      {formatRupiah(sale.grand_total)}
                    </span>
                  </div>
                )}

                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">
                    Final Revenue / Omzet
                  </span>
                  <span className="number-display max-w-[55%] break-words text-right font-semibold leading-5 text-[rgb(var(--btp-primary))]">
                    {formatRupiah(getSaleNetTotal(sale))}
                  </span>
                </div>

                {Number(sale.pass_through_total || 0) > 0 && (
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <span className="text-sky-300">Jasa Titipan / Non-Omzet</span>
                    <span className="number-display max-w-[55%] break-words text-right font-semibold leading-5 text-sky-300">
                      +{formatRupiah(sale.pass_through_total || 0)}
                    </span>
                  </div>
                )}

                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">
                    Total Tagihan Customer
                  </span>
                  <span className="number-display max-w-[55%] break-words text-right font-black leading-5 text-[rgb(var(--btp-text))]">
                    {formatRupiah(getSaleBillableTotal(sale))}
                  </span>
                </div>

                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">Amount Paid</span>
                  <span className="number-display font-semibold text-emerald-400">
                    {formatRupiah(getFinalPaidAmount(sale))}
                  </span>
                </div>

                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">Return Credit</span>
                  <span className="number-display font-semibold text-amber-400">
                    -
                    {formatRupiah(
                      sale.financial_summary?.returnRevenue ??
                        getSaleTotalReturn(sale),
                    )}
                  </span>
                </div>

                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">Exchange Diff.</span>
                  <span className="number-display font-semibold text-[rgb(var(--btp-primary))]">
                    {getSaleExchangeAdjustment(sale) >= 0 ? "+" : "-"}
                    {formatRupiah(Math.abs(getSaleExchangeAdjustment(sale)))}
                  </span>
                </div>

                <div className="flex justify-between border-t border-slate-800 pt-3">
                  <span className="text-[rgb(var(--btp-text-soft))]">Net Balance</span>
                  <span
                    className={`number-display font-bold ${
                      getFinalRemainingDebt(sale) > 0
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {formatRupiah(getFinalRemainingDebt(sale))}
                  </span>
                </div>

                {isOwner && (
                  <div className="space-y-2.5 border-t border-slate-800 pt-3">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <span className="text-[rgb(var(--btp-text-soft))]">
                        Final HPP
                      </span>
                      <span className="number-display max-w-[55%] break-words text-right font-semibold leading-5 text-amber-400">
                        {formatRupiah(sale.financial_summary?.finalHpp || 0)}
                      </span>
                    </div>

                    {(sale.sale_items || []).length === 0 && (
                      <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3">
                        <p className="text-[10px] font-black uppercase tracking-[0.11em] btp-warning-readable-text">
                          Piutang lama tanpa item
                        </p>
                        <p className="mt-1 text-[10px] leading-4 text-[rgb(var(--btp-text-soft))]">
                          Isi HPP manual agar gross profit tidak dianggap 100% dari omzet.
                        </p>

                        <label className="mt-3 block text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                          HPP Manual
                        </label>
                        <div className="mt-1 flex items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-2">
                          <span className="mr-2 text-xs font-black text-[rgb(var(--btp-text-soft))]">Rp</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={manualHppInput}
                            onChange={(event) =>
                              setManualHppInput(
                                formatCurrencyInput(parseCurrencyInput(event.target.value)),
                              )
                            }
                            placeholder="0"
                            className="w-full bg-transparent text-sm font-black text-[rgb(var(--btp-text))] outline-none"
                          />
                        </div>

                        <label className="mt-2 block text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                          Catatan
                        </label>
                        <textarea
                          value={manualHppNote}
                          onChange={(event) => setManualHppNote(event.target.value)}
                          placeholder="Contoh: HPP manual piutang lama import"
                          className="mt-1 min-h-[58px] w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-2 text-xs font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                        />

                        <button
                          type="button"
                          onClick={handleSaveManualHpp}
                          disabled={manualHppSaving}
                          className="mt-2 w-full rounded-xl bg-[rgb(var(--btp-primary))] px-3 py-2 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {manualHppSaving ? "Menyimpan..." : "Simpan HPP Manual"}
                        </button>

                        {sale.financial_summary?.hppIsUnknown && (
                          <p className="mt-2 text-[10px] font-semibold text-rose-400">
                            HPP belum diketahui. Gross profit invoice ini belum dihitung.
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <span className="text-[rgb(var(--btp-text-soft))]">
                        Gross Profit
                      </span>
                      <span
                        className={`number-display max-w-[55%] break-words text-right font-bold leading-5 ${
                          Number(sale.financial_summary?.grossProfit || 0) >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatRupiah(sale.financial_summary?.grossProfit || 0)}
                      </span>
                    </div>

                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <span className="text-[rgb(var(--btp-text-soft))]">
                        Beban THR
                      </span>
                      <span className="number-display max-w-[55%] break-words text-right font-semibold leading-5 text-amber-400">
                        -{formatRupiah(sale.financial_summary?.thrExpense || 0)}
                      </span>
                    </div>

                    <div className="flex min-w-0 items-start justify-between gap-3 border-t border-slate-800 pt-2.5">
                      <span className="font-bold text-[rgb(var(--btp-text))]">
                        Profit Setelah THR
                      </span>
                      <span
                        className={`number-display max-w-[55%] break-words text-right font-black leading-5 ${
                          Number(sale.financial_summary?.profitAfterThr || 0) >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatRupiah(sale.financial_summary?.profitAfterThr || 0)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {overpaidAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setRefundModalOpen(true)}
                  className="mt-5 w-full rounded-xl bg-rose-500 px-3.5 py-2.5 text-sm font-bold text-[rgb(var(--btp-text))] transition hover:bg-rose-600"
                >
                  Refund Customer {formatRupiah(overpaidAmount)}
                </button>
              )}

              {canCancelDebtSale && (
                <button
                  type="button"
                  onClick={openCancelDebtModal}
                  className="mt-3 w-full rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm font-bold text-rose-400 transition hover:bg-rose-500/15"
                >
                  Cancel Debt
                </button>
              )}
            </div>

            <div className="card-surface rounded-xl p-3.5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                Informasi pelanggan
              </p>

              <div className="space-y-2.5">
                <div>
                  <p className="text-xs text-[rgb(var(--btp-text-soft))]">Name</p>
                  <p className="mt-1 text-sm font-semibold text-[rgb(var(--btp-text))]">
                    {sale.customer_name || "Umum"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[rgb(var(--btp-text-soft))]">Payment Method</p>
                  <p className="mt-1 text-sm font-semibold text-[rgb(var(--btp-text))]">
                    {sale.payment_method || "-"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[rgb(var(--btp-text-soft))]">Outstanding Debt</p>
                  <p
                    className={`number-display mt-1 text-sm font-bold ${
                      getFinalRemainingDebt(sale) > 0
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {formatRupiah(getFinalRemainingDebt(sale))}
                  </p>
                </div>

                {sale.due_date && (
                  <div>
                    <p className="text-xs text-[rgb(var(--btp-text-soft))]">Due Date</p>
                    <p className="mt-1 text-sm font-semibold text-amber-400">
                      {formatDate(sale.due_date)}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card-surface rounded-xl p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                  Riwayat THR
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                  Ledger THR dari produk eligible, paket manual, split customer,
                  retur, exchange, dan void untuk invoice ini.
                </p>
              </div>

              <div className="grid w-full grid-cols-1 gap-2 text-left min-[420px]:grid-cols-3 sm:w-auto sm:min-w-[390px] sm:text-right">
                <div className="min-w-0 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.06] px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-emerald-300/80">
                    Earned
                  </p>
                  <p className="number-display mt-1 break-words text-sm font-black leading-tight text-emerald-300">
                    {formatRupiah(thrEarnedAmount)}
                  </p>
                </div>

                <div className="min-w-0 rounded-xl border border-amber-400/15 bg-amber-400/[0.06] px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-amber-300/80">
                    Pending
                  </p>
                  <p className="number-display mt-1 break-words text-sm font-black leading-tight text-amber-300">
                    {formatRupiah(thrPendingAmount)}
                  </p>
                </div>

                <div className="min-w-0 rounded-xl border border-rose-400/15 bg-rose-400/[0.06] px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-rose-300/80">
                    Dibatalkan / Ditarik
                  </p>
                  <p className="number-display mt-1 break-words text-sm font-black leading-tight text-rose-300">
                    {formatRupiah(thrReversedAmount)}
                  </p>
                </div>
              </div>
            </div>

            {sale.product_thr_disabled && (
              <div className="mt-3 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] px-3.5 py-3 text-xs font-semibold leading-5 text-rose-200/90">
                <span className="font-black">THR produk dibatalkan untuk transaksi ini.</span>
                {sale.product_thr_disable_reason ? ` ${sale.product_thr_disable_reason}` : ""}
              </div>
            )}

            {isOwner &&
              thrPendingProductAmount > 0 &&
              getFinalRemainingDebt(sale) > 0 && (
                <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-rose-400/20 bg-rose-400/[0.05] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-black text-rose-200">
                      {sale.product_thr_disabled
                        ? `Ledger THR pending ${formatRupiah(thrPendingProductAmount)} belum dibersihkan`
                        : `THR produk pending ${formatRupiah(thrPendingProductAmount)}`}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold leading-4 text-rose-200/70">
                      {sale.product_thr_disabled
                        ? "Transaksi sudah ditandai tanpa THR, tetapi ledger pending lama masih ada. Bersihkan agar status benar-benar sinkron."
                        : "Dapat dibatalkan tanpa mengubah customer maupun piutang invoice."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCancelPendingProductThr()}
                    disabled={thrCancelLoading}
                    className="h-10 shrink-0 cursor-pointer rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 text-xs font-black text-rose-200 transition hover:bg-rose-400/15 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {thrCancelLoading
                      ? "Memproses..."
                      : sale.product_thr_disabled
                        ? "Bersihkan THR Pending"
                        : "Batalkan THR Produk"}
                  </button>
                </div>
              )}

            {!sale.product_thr_disabled &&
              thrPendingAmount > 0 &&
              getFinalRemainingDebt(sale) > 0 && (
              <div className="mt-3 rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-3 text-xs font-semibold leading-5 text-amber-200/85">
                THR masih pending karena invoice belum lunas. Saat pelunasan,
                backend sudah bisa menerima <span className="font-black">thr_allocations</span> untuk membagi THR ke beberapa customer sebelum status menjadi saldo aktif.
              </div>
            )}

            {thrTransactions.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3.5 py-4 text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
                Belum ada THR untuk invoice ini.
              </div>
            ) : (
              <div className="mt-3 overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))]">
                <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(110px,max-content)] gap-3 border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.55)] px-3 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))] sm:grid">
                  <span>Penerima</span>
                  <span>Status</span>
                  <span className="text-right">Nominal</span>
                </div>

                <div className="divide-y divide-[rgb(var(--btp-border))]">
                  {thrTransactions.map((transaction) => (
                    <div
                      key={transaction.id}
                      className="grid min-w-0 grid-cols-1 gap-3 px-3 py-3 text-xs sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(110px,max-content)] sm:items-center sm:py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-black text-[rgb(var(--btp-text))]">
                          {transaction.customers?.customer_name || `Customer #${transaction.customer_id}`}
                        </p>
                        <p className="mt-0.5 break-words text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          {getThrTypeLabel(transaction.transaction_type)}
                          {transaction.notes ? ` · ${transaction.notes}` : ""}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <span
                          className={`inline-flex max-w-full whitespace-normal break-words rounded-full border px-2 py-1 text-[10px] font-black leading-tight ${getThrStatusBadgeClass(transaction.status)}`}
                        >
                          {getThrStatusLabel(transaction.status)}
                        </span>
                        <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {formatDate(transaction.earned_at || transaction.created_at)}
                        </p>
                      </div>

                      <p
                        className={`number-display min-w-0 break-words text-left text-sm font-black sm:text-right ${
                          Number(transaction.amount || 0) >= 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                        }`}
                      >
                        {formatRupiah(transaction.amount)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
        <section className="bqfo-sales-timeline col-span-12 lg:col-span-5 xl:col-span-5">
          <div className="card-surface rounded-xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="size-4 text-[rgb(var(--btp-text-soft))]" />
              <h2 className="text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
                Riwayat aktivitas nota
              </h2>
            </div>

            <div className="relative max-h-[420px] overflow-y-auto pr-1">
              <div className="absolute bottom-4 left-4 top-4 w-px bg-slate-800" />

              <div className="space-y-3">
                {timelineEvents.map((event, index) => {
                  const Icon = event.icon;
                  const amount = Math.abs(Number(event.amount || 0));

                  return (
                    <div
                      key={event.id}
                      className="relative flex gap-3 animate-[fadeIn_0.25s_ease_forwards]"
                      style={{ animationDelay: `${index * 30}ms` }}
                    >
                      <div
                        className={`z-10 flex size-8 shrink-0 items-center justify-center rounded-xl border ${event.bg} ${event.border}`}
                      >
                        <Icon className={`size-4 ${event.color}`} />
                      </div>

                      <div
                        className={`flex-1 rounded-xl border p-2.5 ${event.bg} ${event.border}`}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[rgb(var(--btp-text))]">
                              {event.title}
                            </p>
                            <p className="mt-1 text-[10px] leading-relaxed text-[rgb(var(--btp-text-muted))]">
                              {event.detail}
                            </p>
                          </div>

                          {amount > 0 && (
                            <span
                              className={`number-display max-w-[150px] shrink-0 break-words text-right text-sm font-bold leading-5 ${event.color} sm:max-w-[180px]`}
                            >
                              {event.prefix}
                              {formatRupiah(amount)}
                            </span>
                          )}
                        </div>

                        <p className="mt-2 text-[10px] text-[rgb(var(--btp-text-muted))]">
                          {formatDate(event.date)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

      {isOwner && Number(id) > 0 && <SaleCorrectionAuditPanel saleId={Number(id)} />}

      {writeOffModalOpen && openExchangeDebt && (
        <div className="forma-dialog-backdrop sale-modal-overlay fixed inset-0 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="bqfo-sales-dialog w-full max-w-xl overflow-hidden rounded-[28px] border border-rose-500/20 bg-[#0b1120] shadow-2xl">
            <div className="border-b border-[rgb(var(--btp-border))] p-4">
              <p className="text-xs font-black uppercase tracking-[0.14em] text-rose-300">
                Write-off Exchange
              </p>
              <h2 className="mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">
                Catat Tambahan sebagai Kerugian
              </h2>
              <p className="mt-2 text-sm leading-6 text-[rgb(var(--btp-text-muted))]">
                Exchange {openExchangeDebt.exchange_number} memiliki sisa {" "}
                <span className="font-black text-rose-300">
                  {formatRupiah(
                    Number(
                      openExchangeDebt.remaining_amount ||
                        openExchangeDebt.difference_amount ||
                        0,
                    ),
                  )}
                </span>.
                Nilai ini akan mengurangi laba sebagai kerugian piutang, bukan dianggap pembayaran.
              </p>
            </div>

            <div className="p-4">
              <label className="block">
                <span className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Alasan Kerugian
                </span>
                <textarea
                  rows={4}
                  value={writeOffReason}
                  onChange={(event) => setWriteOffReason(event.target.value)}
                  placeholder="Contoh: customer tidak dapat dihubungi dan tambahan exchange tidak tertagih."
                  className="mt-2 w-full resize-none rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3.5 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-rose-400/40"
                />
              </label>

              <div className="mt-5 rounded-2xl border border-amber-400/15 bg-amber-400/[0.05] p-4 text-xs leading-5 text-amber-200/80">
                Barang tetap berada pada customer. Piutang exchange ditutup, cash tidak bertambah, dan tambahan THR yang masih pending dibatalkan.
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-[rgb(var(--btp-border))] p-4">
              <button
                type="button"
                onClick={() => {
                  setWriteOffModalOpen(false);
                  setWriteOffReason("");
                }}
                disabled={writeOffLoading}
                className="cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={() => void handleWriteOffExchange()}
                disabled={writeOffLoading || !writeOffReason.trim()}
                className="cursor-pointer rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {writeOffLoading ? "Memproses..." : "Catat Kerugian"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancelDebtModalOpen && (
        <div className="forma-dialog-backdrop sale-modal-overlay fixed inset-0 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="bqfo-sales-dialog card-surface max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 shadow-2xl">
            <h2 className="text-2xl font-black text-[rgb(var(--btp-text))]">
              Cancel Invoice Hutang
            </h2>

            <p className="mt-2 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
              Invoice ini akan dibatalkan. Stok dan batch barang akan
              dikembalikan. Refund dicatat sesuai sumber uang yang benar-benar
              keluar saat cancel.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-3">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Total Sudah Dibayar
                </p>
                <p className="number-display mt-1 text-lg font-black text-[rgb(var(--btp-text))]">
                  {formatRupiah(cancelDebtPaymentSummary.totalPaid)}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-emerald-300/80">
                  Titipan Cash
                </p>
                <p className="number-display mt-1 text-lg font-black text-emerald-300">
                  {formatRupiah(cancelDebtPaymentSummary.heldCash)}
                </p>
              </div>

              <div className="rounded-xl border border-sky-400/20 bg-sky-400/[0.06] p-3">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-sky-300/80">
                  Non-Cash Diterima
                </p>
                <p className="number-display mt-1 text-lg font-black text-sky-300">
                  {formatRupiah(cancelDebtPaymentSummary.nonCash)}
                </p>
              </div>
            </div>

            <label className="mt-5 block text-sm font-bold text-[rgb(var(--btp-text-muted))]">
              Alasan Cancel
            </label>

            <textarea
              value={cancelDebtReason}
              onChange={(e) => setCancelDebtReason(e.target.value)}
              rows={3}
              className="mt-2 w-full resize-none rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-rose-400"
              placeholder="Contoh: customer batal ambil barang"
            />

            {cancelDebtPaymentSummary.totalPaid > 0 && (
              <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/[0.07] p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.14em] text-amber-300">
                      Refund Customer
                    </p>
                    <p className="mt-1 text-xs font-semibold leading-5 text-amber-200/80">
                      Isi nominal refund sesuai uang yang benar-benar diberikan
                      ke customer. Total refund wajib sama dengan total sudah
                      dibayar.
                    </p>
                  </div>

                  <span
                    className={`number-display rounded-xl border px-3 py-2 text-sm font-black ${
                      cancelDebtRefundIsValid
                        ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300"
                        : "border-rose-400/25 bg-rose-400/[0.08] text-rose-300"
                    }`}
                  >
                    {formatRupiah(cancelDebtRefundTotal)} / {formatRupiah(cancelDebtPaymentSummary.totalPaid)}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Refund Cash
                    </span>
                    <input
                      value={cancelDebtRefundCashAmount}
                      onChange={(event) =>
                        setCancelDebtRefundCashAmount(
                          formatCurrencyInput(parseCurrencyInput(event.target.value)),
                        )
                      }
                      inputMode="numeric"
                      className="mt-2 h-11 w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 text-sm font-black text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-amber-400"
                      placeholder="0"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Refund Transfer
                    </span>
                    <input
                      value={cancelDebtRefundTransferAmount}
                      onChange={(event) =>
                        setCancelDebtRefundTransferAmount(
                          formatCurrencyInput(parseCurrencyInput(event.target.value)),
                        )
                      }
                      inputMode="numeric"
                      className="mt-2 h-11 w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 text-sm font-black text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-sky-400"
                      placeholder="0"
                    />
                  </label>
                </div>

                {cancelDebtCashShortfall > 0 && (
                  <label className="mt-4 block">
                    <span className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Sumber Kekurangan Refund Cash
                    </span>
                    <div className="mt-2">
                      <SearchableSelect
                        value={cancelDebtCashSource}
                        onChange={(value) =>
                          setCancelDebtCashSource(
                            value as "CASH_DRAWER" | "CASH_STORAGE",
                          )
                        }
                        searchable={false}
                        ariaLabel="Sumber kekurangan refund cash"
                        options={[
                          { value: "CASH_STORAGE", label: "Kas Simpanan" },
                          { value: "CASH_DRAWER", label: "Kas Laci / Kas Harian" },
                        ]}
                      />
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-amber-200/80">
                      Titipan cash hanya menutup {formatRupiah(cancelDebtHeldCashUsed)}.
                      Kekurangan {formatRupiah(cancelDebtCashShortfall)} akan keluar dari sumber ini.
                    </p>
                  </label>
                )}

                {cancelDebtHeldCashRemaining > 0 && (
                  <label className="mt-4 block">
                    <span className="text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Sisa Titipan Cash Masuk Ke
                    </span>
                    <div className="mt-2">
                      <SearchableSelect
                        value={cancelDebtHeldCashReleaseSource}
                        onChange={(value) =>
                          setCancelDebtHeldCashReleaseSource(
                            value as "CASH_DRAWER" | "CASH_STORAGE",
                          )
                        }
                        searchable={false}
                        ariaLabel="Tujuan sisa titipan cash"
                        options={[
                          { value: "CASH_STORAGE", label: "Kas Simpanan" },
                          { value: "CASH_DRAWER", label: "Kas Laci / Kas Harian" },
                        ]}
                      />
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-emerald-200/80">
                      Sisa titipan cash {formatRupiah(cancelDebtHeldCashRemaining)}
                      tidak dipakai refund cash, jadi akan dilepas ke kas yang dipilih.
                    </p>
                  </label>
                )}

                <div className="mt-4 space-y-2 rounded-xl border border-white/[0.08] bg-slate-950/55 p-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  <div className="flex justify-between gap-3">
                    <span>Dipakai dari titipan cash</span>
                    <span className="number-display text-emerald-300">
                      {formatRupiah(cancelDebtHeldCashUsed)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Keluar dari kas tambahan</span>
                    <span className="number-display text-amber-300">
                      {formatRupiah(cancelDebtCashShortfall)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Keluar dari rekening</span>
                    <span className="number-display text-sky-300">
                      {formatRupiah(cancelDebtRefundTransferValue)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Sisa titipan cash dilepas</span>
                    <span className="number-display text-emerald-300">
                      {formatRupiah(cancelDebtHeldCashRemaining)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCancelDebtModalOpen(false)}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-slate-800"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleCancelDebtSale}
                disabled={
                  cancelDebtLoading ||
                  (cancelDebtPaymentSummary.totalPaid > 0 && !cancelDebtRefundIsValid)
                }
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cancelDebtLoading ? "Memproses..." : "Cancel Invoice"}
              </button>
            </div>
          </div>
        </div>
      )}

      {refundModalOpen && (
        <div className="forma-dialog-backdrop sale-modal-overlay fixed inset-0 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="bqfo-sales-dialog card-surface w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h2 className="text-2xl font-black text-[rgb(var(--btp-text))]">
              Refund Kelebihan Bayar
            </h2>

            <p className="mt-2 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
              Nominal refund:{" "}
              <span className="number-display font-bold text-rose-400">
                {formatRupiah(overpaidAmount)}
              </span>
            </p>

            <label className="mt-5 block text-sm font-bold text-[rgb(var(--btp-text-muted))]">
              Metode Refund
            </label>

            <div className="mt-2">
              <SearchableSelect
                value={refundForm.refund_method}
                onChange={(value) =>
                  setRefundForm((prev) => ({
                    ...prev,
                    refund_method: String(value),
                  }))
                }
                searchable={false}
                ariaLabel="Metode refund kelebihan bayar"
                options={[
                  { value: "CASH", label: "Cash", description: "Dikembalikan secara tunai" },
                  { value: "TRANSFER", label: "Transfer", description: "Dikembalikan melalui rekening usaha" },
                ]}
              />
            </div>

            <label className="mt-4 block text-sm font-bold text-[rgb(var(--btp-text-muted))]">
              Catatan
            </label>

            <textarea
              value={refundForm.notes}
              onChange={(e) =>
                setRefundForm((prev) => ({
                  ...prev,
                  notes: e.target.value,
                }))
              }
              rows={3}
              className="mt-2 w-full resize-none rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-rose-400"
              placeholder="Contoh: refund karena tukar barang lebih murah"
            />

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRefundModalOpen(false)}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-slate-800"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleRefundOverpayment}
                disabled={refundLoading}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {refundLoading ? "Memproses..." : "Refund"}
              </button>
            </div>
          </div>
        </div>
      )}

      {voidModalOpen && (
        <div className="forma-dialog-backdrop sale-modal-overlay fixed inset-0 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="bqfo-sales-dialog card-surface w-full max-w-lg rounded-2xl p-6 shadow-2xl">
            <div className="mb-5">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-rose-400">
                Void Transaction
              </p>

              <h2 className="mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">
                Alasan Void Transaksi
              </h2>

              <p className="mt-2 text-sm font-medium text-[rgb(var(--btp-text-muted))]">
                Masukkan alasan pembatalan transaksi. Setelah itu akan muncul
                konfirmasi.
              </p>
            </div>

            <textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              rows={4}
              placeholder="Contoh: salah input barang / salah metode pembayaran / transaksi batal..."
              className="w-full resize-none rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-rose-400"
            />

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setVoidModalOpen(false);
                  setVoidReason("");
                }}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-slate-800"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleVoidSale}
                disabled={voidLoading}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {voidLoading ? "Memproses..." : "Lanjut Void"}
              </button>
            </div>
          </div>
        </div>
      )}

      {(lastReceipt || printExchange) && (
        <div className="sale-print-preview-shell fixed inset-0 z-[2147483200] flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="sale-print-preview-card w-full max-w-[460px] rounded-[28px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4 shadow-[0_32px_90px_rgba(0,0,0,0.42)]">
            <div className="sale-print-preview-actions mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black text-[rgb(var(--btp-text))]">
                  {getPrintPreviewTitle()}
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  Periksa dulu isi nota. Setelah benar, klik Print Sekarang.
                </p>
              </div>

              <button
                type="button"
                onClick={closePrintPreview}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.78)] hover:text-[rgb(var(--btp-text))]"
                aria-label="Tutup preview print"
              >
                <X size={18} />
              </button>
            </div>

            <div
              className="sale-print-preview-paper mx-auto overflow-auto rounded-xl bg-white text-black shadow-[0_18px_40px_rgba(0,0,0,0.22)] print:rounded-none print:shadow-none"
              style={getPrintProfileCssVariables(printerProfile)}
            >
              {lastReceipt && (
                <ReceiptPrint
                  storeName={lastReceipt.storeName || ""}
                  storeAddress={lastReceipt.storeAddress || ""}
                  storePhone={lastReceipt.storePhone || ""}
                  storeLogoUrl={lastReceipt.storeLogoUrl || ""}
                  footer={lastReceipt.footer || ""}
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
                  paidAmount={lastReceipt.paidAmount}
                  changeAmount={lastReceipt.changeAmount}
                  transactionType={lastReceipt.transactionType}
                  paymentBreakdown={lastReceipt.paymentBreakdown}
                  remainingAmount={lastReceipt.remainingAmount}
                  paymentStatus={lastReceipt.paymentStatus}
                />
              )}

              {printExchange && sale && (
                <ExchangePrint
                  storeName={getCurrentPrintStoreSetting(storeSetting).store_name}
                  storeAddress={getCurrentPrintStoreSetting(storeSetting).store_address}
                  storePhone={getCurrentPrintStoreSetting(storeSetting).store_phone}
                  storeLogoUrl={resolvePrintLogoUrl(
                    getCurrentPrintStoreSetting(storeSetting).store_logo_url,
                  )}
                  exchangeNumber={printExchange.exchange_number}
                  invoiceNumber={sale.invoice_number}
                  date={formatDate(printExchange.created_at)}
                  customerName={sale.customer_name || "Umum"}
                  oldItems={printExchange.exchange_return_items.map((item) => ({
                    id: item.id,
                    name: item.products?.name || "-",
                    qty: item.qty,
                    unit: item.product_units?.unit_name || "",
                    unitPrice: item.unit_price,
                    total: item.total,
                  }))}
                  newItems={printExchange.exchange_new_items.map((item) => ({
                    id: item.id,
                    name: item.products?.name || "-",
                    qty: item.qty,
                    unit: item.product_units?.unit_name || "",
                    unitPrice: item.unit_price,
                    total: item.total,
                  }))}
                  oldTotal={printExchange.old_total}
                  newTotal={printExchange.new_total}
                  differenceAmount={printExchange.difference_amount}
                  settlementType={printExchange.settlement_type}
                  paymentMethod={printExchange.payment_method}
                  refundMethod={printExchange.refund_method}
                  notes={printExchange.notes}
                  previousPaidAmount={printExchange.previous_paid_amount}
                  previousRemainingAmount={printExchange.previous_remaining_amount}
                  newRemainingAmount={printExchange.new_remaining_amount}
                  paymentStatus={
                    Number(printExchange.new_remaining_amount || 0) <= 0
                      ? "PAID"
                      : Number(printExchange.previous_paid_amount || 0) > 0
                        ? "PARTIAL"
                        : "DEBT"
                  }
                  transactionType={sale.transaction_type}
                  paymentBreakdown={[]}
                />
              )}

            </div>

            <div className="sale-print-preview-actions mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={closePrintPreview}
                className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.44)] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.76)]"
              >
                Tutup
              </button>

              <button
                type="button"
                onClick={printCurrentPreview}
                className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] shadow-[0_14px_32px_rgb(var(--btp-primary-glow))] transition hover:opacity-95"
              >
                <Printer size={17} />
                Print Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}