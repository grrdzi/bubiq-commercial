import "./studio-procurement.css";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import axios from "axios";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  CreditCard,
  PackageCheck,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from "lucide-react";

import api from "../api/api";
import { sendProtectedMutation } from "../utils/mutationIdempotency";
import SupplierReturnPrint from "../components/SupplierReturnPrint";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./procurement-operations-focus.css";

type SupplierPurchase = {
  id: number;
  supplier_id?: number | string | null;
  supplierId?: number | string | null;
  supplier_invoice?: string | null;
  invoice_number?: string | null;
  remaining_amount?: number | string | null;
  suppliers?: {
    id?: number | string | null;
    supplier_name?: string | null;
  } | null;
  supplier?: {
    id?: number | string | null;
    supplier_name?: string | null;
  } | null;
};

type SupplierReturnDetail = {
  id: number;
  return_number: string | null;
  total_return: number | string;
  status: string;
  notes?: string | null;
  created_at?: string | null;
  suppliers?: {
    id: number;
    supplier_name?: string | null;
  } | null;
  supplier_return_items: {
    id: number;
    qty: number | string;
    total: number | string;
    reason?: string | null;
    products?: {
      sku?: string | null;
      name?: string | null;
      base_unit?: string | null;
      product_units?: {
        id: number;
        unit_name: string;
        conversion_qty: number | string;
      }[];
    } | null;
    supplier_return_batches: {
      id: number;
      stock_batch_id: number;
      qty: number | string;
      cost_price: number | string;
      total_cost: number | string;
    }[];
    supplier_return_credits?: {
      id: number;
      amount: number | string;
      purchases?: {
        id: number;
        supplier_invoice?: string | null;
        invoice_number?: string | null;
      } | null;
    }[];
  }[];
};

type StorePrintSetting = {
  store_name: string;
  store_address: string;
  store_phone: string;
  store_logo_url: string;
};

type StoreSettingPayload = Partial<StorePrintSetting> & {
  storeLogoUrl?: string | null;
  logo_url?: string | null;
  store_logo?: string | null;
  logo?: string | null;
  image_url?: string | null;
  store_image_url?: string | null;
};

const DEFAULT_STORE_PRINT_SETTING: StorePrintSetting = {
  store_name: "",
  store_address: "",
  store_phone: "",
  store_logo_url: "",
};

function getRawStoreLogoUrl(value?: StoreSettingPayload | null) {
  return String(
    value?.store_logo_url ||
      value?.storeLogoUrl ||
      value?.logo_url ||
      value?.store_logo ||
      value?.store_image_url ||
      value?.image_url ||
      value?.logo ||
      "",
  ).trim();
}

function normalizePrintStoreSetting(
  value?: StoreSettingPayload | null,
): StorePrintSetting {
  return {
    store_name: String(value?.store_name || "").trim(),
    store_address: String(value?.store_address || "").trim(),
    store_phone: String(value?.store_phone || "").trim(),
    store_logo_url: getRawStoreLogoUrl(value),
  };
}

function getApiAssetBaseUrl() {
  const apiBaseUrl = String(
    api.defaults.baseURL || "http://127.0.0.1:3131/api",
  ).trim();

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


type PrintProfile = {
  id?: number;
  name?: string;
  printer_type?: string;
  paper_width_mm?: number | string | null;
  paper_height_mm?: number | string | null;
  template?: string;
  show_logo?: boolean | null;
  logo_mode?: string | null;
  logo_size?: string | null;
  font_family?: string | null;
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
  font_size_pt: 8.15,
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
      value?.paper_height_mm === null ||
      value?.paper_height_mm === undefined ||
      value?.paper_height_mm === ""
        ? null
        : Number(value?.paper_height_mm || DEFAULT_PRINT_PROFILE.paper_height_mm),
    show_logo: value?.show_logo !== false,
    logo_size: String(value?.logo_size || DEFAULT_PRINT_PROFILE.logo_size || "LARGE")
      .trim()
      .toUpperCase(),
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
  const marginLeft = Math.max(Number(normalized.margin_left_mm ?? 7), 0);
  const marginRight = Math.max(Number(normalized.margin_right_mm ?? 7), 0);
  const marginTop = Math.max(Number(normalized.margin_top_mm ?? 1.5), 0);
  const marginBottom = Math.max(Number(normalized.margin_bottom_mm ?? 10), 0);
  const contentWidth = Math.max(paperWidth - marginLeft - marginRight, 42);
  const fontSize = Math.max(Number(normalized.font_size_pt || 8.15), 6.5);
  const lineHeight = Math.max(Number(normalized.line_height || 1.12), 1);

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
    "--ncr-profile-font-size": `${fontSize}pt`,
    "--ncr-profile-line-height": String(lineHeight),
    "--ncr-profile-logo-size": `${logoSize}mm`,
  } as CSSProperties;
}

function getProfileLogoSizeMm(profile: PrintProfile) {
  const normalized = normalizePrintProfile(profile);

  if (normalized.logo_size === "LARGE") return 19;
  if (normalized.logo_size === "MEDIUM") return 15;

  return 12;
}


function waitForPrintFrameImages(doc: Document) {
  const images = Array.from(doc.images);

  return Promise.all(
    images.map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }

          const finish = () => resolve();
          image.addEventListener("load", finish, { once: true });
          image.addEventListener("error", finish, { once: true });
        }),
    ),
  );
}

async function printSupplierReturnIsolated(
  sourceElement: HTMLElement,
  profile: PrintProfile,
) {
  const normalized = normalizePrintProfile(profile);
  const paperWidth = Math.max(Number(normalized.paper_width_mm || 76), 48);
  const marginLeft = Math.max(Number(normalized.margin_left_mm ?? 7), 0);
  const marginRight = Math.max(Number(normalized.margin_right_mm ?? 7), 0);
  const marginTop = Math.max(Number(normalized.margin_top_mm ?? 1.5), 0);
  const marginBottom = Math.max(Number(normalized.margin_bottom_mm ?? 10), 0);
  const contentWidth = Math.max(paperWidth - marginLeft - marginRight, 42);
  const fontSize = Math.max(Number(normalized.font_size_pt || 8.15), 6.5);
  const lineHeight = Math.max(Number(normalized.line_height || 1.12), 1);
  const logoSize = getProfileLogoSizeMm(normalized);

  const frame = document.createElement("iframe");
  frame.setAttribute("title", "Cetak retur supplier");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.left = "-10000px";
  frame.style.top = "0";
  frame.style.width = "420px";
  frame.style.height = "900px";
  frame.style.border = "0";
  frame.style.opacity = "0";
  frame.style.pointerEvents = "none";

  document.body.appendChild(frame);

  const printWindow = frame.contentWindow;
  const printDocument = frame.contentDocument;

  if (!printWindow || !printDocument) {
    frame.remove();
    throw new Error("Dokumen cetak supplier return tidak dapat dibuat.");
  }

  const cleanup = () => {
    window.setTimeout(() => {
      if (frame.isConnected) frame.remove();
    }, 250);
  };

  printDocument.open();
  printDocument.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <base href="${document.baseURI}" />
    <title>Cetak Retur Supplier</title>
    <style>
      @page {
        size: ${paperWidth}mm auto;
        margin: 0;
      }

      html,
      body {
        width: ${paperWidth}mm;
        min-width: ${paperWidth}mm;
        margin: 0;
        padding: 0;
        overflow: visible;
        background: #ffffff;
        color: #000000;
      }

      body {
        box-sizing: border-box;
        padding-top: ${marginTop}mm;
        padding-bottom: ${marginBottom}mm;
        font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      *,
      *::before,
      *::after {
        box-sizing: border-box;
        color: #000000 !important;
        text-shadow: none !important;
        box-shadow: none !important;
      }

      .hidden,
      .receipt-print,
      .receipt-print.hidden {
        display: block !important;
        visibility: visible !important;
      }

      .receipt-print {
        position: static !important;
        width: ${contentWidth}mm !important;
        min-width: ${contentWidth}mm !important;
        max-width: ${contentWidth}mm !important;
        margin: 0 !important;
        margin-left: ${marginLeft}mm !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #ffffff !important;
      }

      .ncr-receipt {
        display: block !important;
        position: static !important;
        width: ${contentWidth}mm !important;
        min-width: ${contentWidth}mm !important;
        max-width: ${contentWidth}mm !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
        font-size: ${fontSize}pt !important;
        font-weight: 700 !important;
        line-height: ${lineHeight} !important;
        letter-spacing: 0.04px !important;
        font-variant-numeric: tabular-nums !important;
      }

      .ncr-center {
        text-align: center !important;
      }

      .ncr-store-logo {
        display: block !important;
        width: ${logoSize}mm !important;
        max-width: ${logoSize}mm !important;
        max-height: ${logoSize}mm !important;
        height: auto !important;
        margin: 0 auto 1mm !important;
        object-fit: contain !important;
        filter: grayscale(1) contrast(1.65) !important;
      }

      .ncr-store-name {
        margin: 0 !important;
        font-size: 11pt !important;
        font-weight: 800 !important;
        line-height: 1.05 !important;
        text-transform: uppercase !important;
      }

      .ncr-title {
        margin: 0.6mm 0 0 !important;
        font-size: 9pt !important;
        font-weight: 800 !important;
        line-height: 1.05 !important;
        letter-spacing: 0.3px !important;
        text-transform: uppercase !important;
      }

      .ncr-store-info {
        margin-top: 0.7mm !important;
        font-size: 7.6pt !important;
        font-weight: 700 !important;
        line-height: 1.15 !important;
      }

      .ncr-store-info p,
      .ncr-meta p,
      .ncr-footer p {
        margin: 0 !important;
      }

      .ncr-rule {
        display: block !important;
        width: 100% !important;
        height: 0 !important;
        min-height: 0 !important;
        margin: 0.75mm 0 !important;
        padding: 0 !important;
        border: 0 !important;
        border-top: 1px dashed #000000 !important;
        overflow: hidden !important;
        background: transparent !important;
      }

      .ncr-rule::before,
      .ncr-rule::after {
        content: none !important;
        display: none !important;
      }

      .ncr-meta {
        font-size: 8pt !important;
        font-weight: 700 !important;
        line-height: 1.2 !important;
      }

      .ncr-items {
        width: 100% !important;
      }

      .ncr-item {
        margin-bottom: 1.1mm !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }

      .ncr-item:last-child {
        margin-bottom: 0 !important;
      }

      .ncr-item-name {
        margin: 0 !important;
        font-size: 8.6pt !important;
        font-weight: 800 !important;
        line-height: 1.12 !important;
        overflow-wrap: anywhere !important;
      }

      .ncr-item-detail {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) auto !important;
        column-gap: 2mm !important;
        padding-left: 1.5mm !important;
        font-size: 8pt !important;
        font-weight: 700 !important;
        line-height: 1.16 !important;
      }

      .ncr-item-detail span:last-child {
        text-align: right !important;
        white-space: normal !important;
        overflow-wrap: anywhere !important;
      }

      .ncr-signature {
        display: flex !important;
        justify-content: center !important;
        align-items: center !important;
        margin-top: 3mm !important;
        margin-bottom: 2mm !important;
        text-align: center !important;
      }

      .ncr-signature-block {
        width: 34mm !important;
        max-width: 100% !important;
      }

      .ncr-signature-space {
        height: 8mm !important;
      }

      .ncr-signature-line {
        border-bottom: 1px solid #000000 !important;
      }

      .ncr-signature-label,
      .ncr-signature p {
        margin-bottom: 0 !important;
      }
    </style>
  </head>
  <body>${sourceElement.innerHTML}</body>
</html>`);
  printDocument.close();

  await new Promise<void>((resolve) => window.setTimeout(resolve, 120));

  if (printDocument.fonts?.ready) {
    await printDocument.fonts.ready.catch(() => undefined);
  }

  await Promise.race([
    waitForPrintFrameImages(printDocument),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
  ]);

  printWindow.addEventListener("afterprint", cleanup, { once: true });
  printWindow.focus();
  printWindow.print();

  window.setTimeout(cleanup, 30_000);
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

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumberInput(value: string | number | null | undefined) {
  const numberValue = Number(value || 0);

  if (!numberValue) return "";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(numberValue);
}

function parseNumberInput(value: string) {
  return String(value || "").replace(/\D/g, "");
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getReturnUnitText(
  item: SupplierReturnDetail["supplier_return_items"][number],
) {
  const qty = Number(item.qty || 0);
  const baseUnit = item.products?.base_unit || "-";

  const rollUnit = item.products?.product_units?.find(
    (unit) => unit.unit_name.toLowerCase() === "roll",
  );

  if (!rollUnit) return `${qty} ${baseUnit}`;

  const conversionQty = Number(rollUnit.conversion_qty || 0);

  if (conversionQty <= 0) return `${qty} ${baseUnit}`;

  const rollQty = qty / conversionQty;

  if (!Number.isInteger(rollQty)) return `${qty} ${baseUnit}`;

  return `${qty} ${baseUnit} | ${rollQty} roll`;
}

function getStatusMeta(status: string) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "RESOLVED") {
    return {
      label: "Selesai",
      icon: CheckCircle2,
      badgeClass:
        "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-300",
      panelClass:
        "border-emerald-400/18 bg-emerald-400/[0.055] text-emerald-300",
    };
  }

  if (normalized === "CANCELLED") {
    return {
      label: "Dibatalkan",
      icon: XCircle,
      badgeClass:
        "border-slate-500/20 bg-slate-500/[0.08] text-[rgb(var(--btp-text-muted))]",
      panelClass:
        "border-slate-400/12 bg-white/[0.035] text-[rgb(var(--btp-text-muted))]",
    };
  }

  return {
    label: "Pending",
    icon: Clock3,
    badgeClass:
      "border-amber-400/20 bg-amber-400/[0.08] text-amber-300",
    panelClass:
      "border-amber-400/18 bg-amber-400/[0.055] text-amber-300",
  };
}

function StatusBadge({ status }: { status: string }) {
  const meta = getStatusMeta(status);
  const Icon = meta.icon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em]",
        meta.badgeClass,
      )}
    >
      <Icon size={12} />
      {meta.label}
    </span>
  );
}

function InfoTile({
  label,
  value,
  note,
  tone = "slate",
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "slate" | "cyan" | "rose" | "amber" | "emerald";
}) {
  const toneClass = {
    slate: "border-white/[0.07] bg-white/[0.025]",
    cyan: "border-cyan-400/15 bg-cyan-400/[0.045]",
    rose: "border-rose-400/15 bg-rose-400/[0.045]",
    amber: "border-amber-400/15 bg-amber-400/[0.045]",
    emerald: "border-emerald-400/15 bg-emerald-400/[0.045]",
  };

  return (
    <div className={cn("supplier-return-info-tile rounded-2xl border px-3.5 py-3", toneClass[tone])}>
      <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className="number-display mt-1.5 truncate text-sm font-black text-[rgb(var(--btp-text))]">
        {value}
      </p>
      {note && (
        <p className="mt-0.5 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
          {note}
        </p>
      )}
    </div>
  );
}


function getPurchaseLabel(purchase?: SupplierPurchase | null) {
  if (!purchase) return "";

  return (
    purchase.supplier_invoice ||
    purchase.invoice_number ||
    `Purchase #${purchase.id}`
  );
}

function getPurchaseSupplierId(purchase: SupplierPurchase) {
  return Number(
    purchase.supplier_id ??
      purchase.supplierId ??
      purchase.suppliers?.id ??
      purchase.supplier?.id ??
      0,
  );
}

function PurchaseDropupSelect({
  value,
  purchases,
  placeholder,
  onChange,
}: {
  value: string;
  purchases: SupplierPurchase[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = purchases.find(
    (purchase) => Number(purchase.id) === Number(value),
  );

  const filteredPurchases = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    if (!keyword) return purchases;

    return purchases.filter((purchase) => {
      const label = getPurchaseLabel(purchase).toLowerCase();
      const supplierName = String(
        purchase.suppliers?.supplier_name ||
          purchase.supplier?.supplier_name ||
          "",
      ).toLowerCase();
      const remaining = formatRupiah(purchase.remaining_amount).toLowerCase();

      return (
        label.includes(keyword) ||
        supplierName.includes(keyword) ||
        remaining.includes(keyword)
      );
    });
  }, [purchases, query]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={rootRef} className="relative overflow-visible">
      <button
        type="button"
        onClick={() => {
          setOpen((current) => !current);
          setQuery("");
        }}
        className={cn(
          "flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition",
          open
            ? "border-amber-400/40 bg-amber-400/[0.09] shadow-[0_0_24px_rgba(251,191,36,0.08)]"
            : "border-amber-400/18 bg-amber-400/[0.045] hover:border-amber-400/30 hover:bg-amber-400/[0.07]",
        )}
      >
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[11px] font-black",
              selected ? "text-amber-100" : "text-[rgb(var(--btp-text-soft))]",
            )}
          >
            {selected ? getPurchaseLabel(selected) : placeholder}
          </span>
          <span className="mt-0.5 block truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {selected
              ? `Sisa ${formatRupiah(selected.remaining_amount)}`
              : `${purchases.length} nota dari supplier ini`}
          </span>
        </span>

        <ChevronDown
          size={14}
          className={cn(
            "shrink-0 text-amber-300 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 right-0 z-[2147482500] mb-2 overflow-hidden rounded-2xl border border-amber-400/20 bg-[#070b12] p-2 shadow-[0_28px_90px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.05]">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-600" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari invoice supplier..."
              className="h-9 w-full rounded-xl border border-white/[0.07] bg-white/[0.035] pl-8 pr-3 text-[11px] font-semibold text-slate-100 outline-none placeholder:text-slate-600 focus:border-amber-400/35"
            />
          </div>

          <div className="max-h-56 overflow-y-auto overscroll-contain pr-1">
            {filteredPurchases.length === 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-4 text-center text-[11px] font-semibold text-slate-500">
                Tidak ada nota supplier yang cocok.
              </div>
            ) : (
              filteredPurchases.map((purchase) => {
                const active = Number(purchase.id) === Number(value);

                return (
                  <button
                    key={purchase.id}
                    type="button"
                    onClick={() => {
                      onChange(String(purchase.id));
                      setOpen(false);
                      setQuery("");
                    }}
                    className={cn(
                      "group flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left transition",
                      active
                        ? "bg-amber-400/[0.12] text-amber-200"
                        : "text-slate-300 hover:bg-white/[0.055] hover:text-white",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-black">
                        {getPurchaseLabel(purchase)}
                      </span>
                      <span className="mt-0.5 block truncate text-[9px] font-semibold text-slate-500">
                        Sisa hutang {formatRupiah(purchase.remaining_amount)}
                      </span>
                    </span>

                    <span className="number-display shrink-0 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2 py-1 text-[9px] font-black text-amber-300">
                      {formatRupiah(purchase.remaining_amount)}
                    </span>

                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition",
                        active
                          ? "bg-amber-400 text-slate-950"
                          : "bg-white/[0.035] text-transparent group-hover:text-slate-600",
                      )}
                    >
                      <Check size={12} />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/*
 * SupplierReturnDetailPage redesign light v2:
 * - Header, item detail, and settlement panel use smooth section/card grouping.
 * - Modal and form controls are light-mode friendly.
 * - Business logic unchanged.
 */
export default function SupplierReturnDetailPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { id } = useParams();
  const navigate = useNavigate();

  const [resolutionMode, setResolutionMode] = useState<"REPLACEMENT" | "CREDIT">(
    "REPLACEMENT",
  );

  const [detail, setDetail] = useState<SupplierReturnDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastPrint, setLastPrint] = useState<SupplierReturnDetail | null>(null);
  const printPaperRef = useRef<HTMLDivElement | null>(null);
  const [storeSetting, setStoreSetting] = useState<StorePrintSetting>(
    getLocalPrintStoreSetting(),
  );
  const [printerProfile, setPrinterProfile] = useState<PrintProfile>(
    getLocalPrintProfile(),
  );
  const [supplierPurchases, setSupplierPurchases] = useState<SupplierPurchase[]>(
    [],
  );

  const [selectedPurchaseId, setSelectedPurchaseId] = useState("");
  const [creditAmount, setCreditAmount] = useState("");
  const [actionLoading, setActionLoading] = useState<
    "REPLACEMENT" | "CREDIT" | "REFRESH" | null
  >(null);

  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelLoading, setCancelLoading] = useState(false);

  const fetchDetail = useCallback(async () => {
    try {
      setActionLoading((current) => current || "REFRESH");

      const response = await api.get(`/supplier-returns/${id}`);
      setDetail(response.data);
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal mengambil detail retur supplier"
        : "Gagal mengambil detail retur supplier";

      toast.error("Gagal mengambil detail retur supplier", message);
    } finally {
      setLoading(false);
      setActionLoading(null);
    }
  }, [id, toast]);

  const fetchStoreSetting = useCallback(async () => {
    try {
      const response = await api.get("/settings");

      const payload =
        response.data?.setting ||
        response.data?.settings ||
        response.data?.store_settings ||
        response.data?.data ||
        response.data;

      const localSetting = getLocalPrintStoreSetting();
      const apiSetting = normalizePrintStoreSetting(payload);
      const nextSetting = normalizePrintStoreSetting({
        ...localSetting,
        ...apiSetting,
        store_logo_url: apiSetting.store_logo_url || localSetting.store_logo_url,
      });

      setStoreSetting(nextSetting);

      window.localStorage.setItem(
        "receipt_settings",
        JSON.stringify(nextSetting),
      );
    } catch {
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
    } catch {
      setPrinterProfile(getLocalPrintProfile());
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([
        fetchDetail(),
        fetchStoreSetting(),
        fetchDefaultPrinterProfile(),
      ]);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchDetail, fetchStoreSetting, fetchDefaultPrinterProfile]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loadPurchases = async () => {
        try {
          if (!detail?.suppliers?.id) {
            setSupplierPurchases([]);
            return;
          }

          const response = await api.get(
            `/purchases?supplier_id=${detail.suppliers.id}&supplierId=${detail.suppliers.id}`,
          );

          const rawPurchases = Array.isArray(response.data)
            ? response.data
            : response.data?.purchases || response.data?.data || [];

          const supplierId = Number(detail.suppliers.id);
          const filteredPurchases = rawPurchases.filter(
            (purchase: SupplierPurchase) => {
              const purchaseSupplierId = getPurchaseSupplierId(purchase);

              if (!purchaseSupplierId) return true;

              return purchaseSupplierId === supplierId;
            },
          );

          setSupplierPurchases(filteredPurchases);
        } catch (error) {
          console.error(error);
        }
      };

      void loadPurchases();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [detail?.suppliers?.id]);

  const summary = useMemo(() => {
    const items = detail?.supplier_return_items || [];

    const totalQty = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
    const totalBatches = items.reduce(
      (sum, item) => sum + Number(item.supplier_return_batches?.length || 0),
      0,
    );

    const credits = items.flatMap((item) => item.supplier_return_credits || []);
    const creditTotal = credits.reduce(
      (sum, credit) => sum + Number(credit.amount || 0),
      0,
    );

    return {
      totalItems: items.length,
      totalQty,
      totalBatches,
      credits,
      creditTotal,
    };
  }, [detail]);

  if (loading && !detail) {
    return (
      <main className="supplier-return-detail-redesign flex h-full min-h-[420px] items-center justify-center px-4 py-4">
        <div className="supplier-return-detail-panel rounded-2xl border px-3.5 py-3 text-center">
          <RotateCcw className="mx-auto animate-spin text-cyan-300" size={22} />
          <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
            Memuat detail retur supplier...
          </p>
          <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Mengambil data item, batch, dan status penyelesaian.
          </p>
        </div>
      </main>
    );
  }

  if (!detail) {
    return (
      <main className="supplier-return-detail-redesign flex h-full min-h-[420px] items-center justify-center px-4 py-4">
        <div className="rounded-2xl border border-rose-400/18 bg-rose-400/[0.055] px-3.5 py-3 text-center">
          <AlertTriangle className="mx-auto text-rose-300" size={24} />
          <p className="mt-3 text-sm font-black text-rose-100">
            Detail retur tidak ditemukan.
          </p>
          <button
            type="button"
            onClick={() => navigate("/supplier-returns")}
            className="mt-4 h-10 cursor-pointer rounded-xl bg-slate-100 px-4 text-xs font-black text-slate-950 transition hover:bg-white"
          >
            Kembali ke daftar
          </button>
        </div>
      </main>
    );
  }

  const statusMeta = getStatusMeta(detail.status);
  const isPending = String(detail.status || "").toUpperCase() === "PENDING";
  const isResolved = String(detail.status || "").toUpperCase() === "RESOLVED";
  const isCancelled = String(detail.status || "").toUpperCase() === "CANCELLED";

  const selectedPurchase = supplierPurchases.find(
    (purchase) => Number(purchase.id) === Number(selectedPurchaseId),
  );

  const maxCreditAmount = Math.min(
    Number(detail.total_return || 0),
    Number(selectedPurchase?.remaining_amount || 0),
  );

  const handlePrintReturn = () => {
    setLastPrint(detail);
  };

  const closePrintPreview = () => {
    setLastPrint(null);
  };

  const handlePrintNow = async () => {
    const sourceElement = printPaperRef.current;

    if (!sourceElement) {
      toast.error(
        "Dokumen cetak belum siap",
        "Tutup preview, buka kembali, lalu coba print sekali lagi.",
      );
      return;
    }

    try {
      await printSupplierReturnIsolated(sourceElement, printerProfile);
    } catch (error) {
      toast.error(
        "Gagal menyiapkan cetak retur supplier",
        error instanceof Error ? error.message : "Dokumen cetak tidak dapat dibuat.",
      );
    }
  };

  const handleRefresh = async () => {
    await fetchDetail();
  };

  const handleResolveReplacement = async () => {
    const confirmed = await confirm({
      title: "Selesaikan retur sebagai barang diganti?",
      message: "Stok barang pengganti akan dikembalikan ke batch asal.",
      confirmText: "Proses Replacement",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setActionLoading("REPLACEMENT");

      await sendProtectedMutation(api, "POST", `/supplier-returns/${detail.id}/resolve-replacement`);
      await fetchDetail();

      toast.success(
        "Retur supplier berhasil diselesaikan",
        "Barang pengganti sudah masuk kembali ke stok.",
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menyelesaikan replacement supplier"
        : "Gagal menyelesaikan replacement supplier";

      toast.error("Gagal menyelesaikan replacement", message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleResolveCredit = async () => {
    if (!selectedPurchaseId) {
      toast.warning(
        "Invoice supplier belum dipilih",
        "Pilih invoice yang akan dipotong.",
      );
      return;
    }

    if (Number(creditAmount) <= 0) {
      toast.warning(
        "Nominal potongan tidak valid",
        "Masukkan nominal lebih dari 0.",
      );
      return;
    }

    if (Number(creditAmount) > maxCreditAmount) {
      toast.warning(
        "Nominal potongan terlalu besar",
        `Maksimal potongan adalah ${formatRupiah(maxCreditAmount)}.`,
      );
      return;
    }

    const confirmed = await confirm({
      title: "Potong nota supplier?",
      message: `Retur sebesar ${formatRupiah(
        creditAmount,
      )} akan mengurangi hutang supplier.`,
      confirmText: "Potong Nota",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setActionLoading("CREDIT");

      await sendProtectedMutation(api, "POST", `/supplier-returns/${detail.id}/resolve-credit`, {
        purchase_id: Number(selectedPurchaseId),
        amount: Number(creditAmount),
      });

      setSelectedPurchaseId("");
      setCreditAmount("");

      await fetchDetail();

      toast.success(
        "Potong nota supplier berhasil",
        "Hutang supplier sudah dikurangi.",
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal memotong nota supplier"
        : "Gagal memotong nota supplier";

      toast.error("Gagal memotong nota supplier", message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancelReturn = async () => {
    if (!cancelReason.trim()) {
      toast.warning(
        "Alasan wajib diisi",
        "Masukkan alasan pembatalan retur supplier.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Batalkan retur supplier?",
      message:
        "Stok dan batch asal retur akan dikembalikan. Tindakan ini hanya bisa dilakukan jika retur masih PENDING.",
      confirmText: "Batalkan Retur",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      setCancelLoading(true);

      await sendProtectedMutation(api, "PATCH", `/supplier-returns/${detail.id}/cancel`, {
        reason: cancelReason.trim(),
      });

      toast.success(
        "Retur supplier berhasil dibatalkan",
        "Stok dan batch asal retur sudah dikembalikan.",
      );

      setIsCancelModalOpen(false);
      setCancelReason("");

      await fetchDetail();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal membatalkan retur supplier"
        : "Gagal membatalkan retur supplier";

      toast.error("Gagal membatalkan retur supplier", message);
    } finally {
      setCancelLoading(false);
    }
  };

  return (
    <>
      <main className="studio-procurement bqfo-proc bqfo-proc-return-detail supplier-return-detail-redesign supplier-detail-page-enter btp-page-workspace">
        <style>{`
          @keyframes supplierDetailPageEnter {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }

          @keyframes supplierDetailCardEnter {
            from { opacity: 0; transform: translateY(6px); }
            to { opacity: 1; transform: translateY(0); }
          }

          .supplier-detail-page-enter {
            animation: supplierDetailPageEnter 220ms ease-out both;
          }

          .supplier-detail-card-enter {
            animation: supplierDetailCardEnter 200ms ease-out both;
          }

                  /*
                   * Bubiq NCR print preview unified fix:
                   * - Preview modal memakai layout 76mm yang sama dengan hasil print.
                   * - Berlaku untuk receipt biasa, markup, DP, debt, exchange, dan supplier return.
                   * - Root print component yang hidden tetap dipaksa visible hanya di area preview.
                   */
                  .supplier-return-print-preview-card {
                    display: flex;
                    max-height: calc(100dvh - 2rem);
                    flex-direction: column;
                    overflow: hidden;
                  }
          
                  .supplier-return-print-preview-paper {
                    display: block !important;
                    width: 76mm !important;
                    min-width: 76mm !important;
                    max-width: calc(100vw - 2rem) !important;
                    max-height: min(72dvh, 760px) !important;
                    overflow: auto !important;
                    margin-inline: auto !important;
                    padding: 0 !important;
                    border-radius: 2px !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.22) !important;
                  }
          
                  .supplier-return-print-preview-paper > .hidden,
                  .supplier-return-print-preview-paper > .receipt-print.hidden,
                  .supplier-return-print-preview-paper > .print-receipt.hidden,
                  .supplier-return-print-preview-paper > .markup-receipt.hidden,
                  .supplier-return-print-preview-paper > .receipt-paper.hidden,
                  .supplier-return-print-preview-paper > [hidden],
                  .supplier-return-print-preview-paper > .supplier-return-print.hidden,
                  .supplier-return-print-preview-paper > .supplier-return-receipt.hidden,
                  .supplier-return-print-preview-paper > .supplier-return-print-paper.hidden {
                    display: block !important;
                  }
          
                  .supplier-return-print-preview-paper [hidden] {
                    display: block !important;
                  }
          
                  .supplier-return-print-preview-paper .receipt-print,
                  .supplier-return-print-preview-paper .print-receipt,
                  .supplier-return-print-preview-paper .markup-receipt,
                  .supplier-return-print-preview-paper .receipt-paper,
                  .supplier-return-print-preview-paper .supplier-return-print,
                  .supplier-return-print-preview-paper .supplier-return-receipt,
                  .supplier-return-print-preview-paper .supplier-return-print-paper {
                    display: block !important;
                    position: static !important;
                    width: 76mm !important;
                    min-width: 76mm !important;
                    max-width: 76mm !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    visibility: visible !important;
                    opacity: 1 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    box-shadow: none !important;
                  }
          
                  .supplier-return-print-preview-paper .receipt-print,
                  .supplier-return-print-preview-paper .print-receipt,
                  .supplier-return-print-preview-paper .markup-receipt,
                  .supplier-return-print-preview-paper .receipt-paper,
                  .supplier-return-print-preview-paper .supplier-return-print,
                  .supplier-return-print-preview-paper .supplier-return-receipt,
                  .supplier-return-print-preview-paper .supplier-return-print-paper * {
                    visibility: visible !important;
                    opacity: 1 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-receipt {
                    display: block !important;
                    box-sizing: border-box !important;
                    width: 63mm !important;
                    margin: 0 auto !important;
                    padding: 2mm 0 3mm !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
                    font-size: 8.7pt !important;
                    font-weight: 700 !important;
                    line-height: 1.15 !important;
                    letter-spacing: 0.04px !important;
                    font-variant-numeric: tabular-nums !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-receipt,
                  .supplier-return-print-preview-paper .ncr-receipt * {
                    box-sizing: border-box !important;
                    color: #000000 !important;
                    background: transparent !important;
                    box-shadow: none !important;
                    text-shadow: none !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-center {
                    text-align: center !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-store-name {
                    margin: 0 !important;
                    font-size: 11pt !important;
                    font-weight: 700 !important;
                    line-height: 1.05 !important;
                    text-transform: uppercase !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-title {
                    margin: 0.6mm 0 0 !important;
                    font-size: 9pt !important;
                    font-weight: 700 !important;
                    line-height: 1.05 !important;
                    letter-spacing: 0.3px !important;
                    text-transform: uppercase !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-store-info {
                    margin-top: 0.7mm !important;
                    font-size: 7.6pt !important;
                    font-weight: 600 !important;
                    line-height: 1.15 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-store-info p,
                  .supplier-return-print-preview-paper .ncr-meta p,
                  .supplier-return-print-preview-paper .ncr-footer p {
                    margin: 0 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-rule {
                    width: 100% !important;
                    height: 2.8mm !important;
                    margin: 0.5mm 0 !important;
                    overflow: hidden !important;
                    white-space: nowrap !important;
                    font-size: 7.7pt !important;
                    font-weight: 400 !important;
                    line-height: 2.8mm !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-meta {
                    font-size: 8pt !important;
                    font-weight: 600 !important;
                    line-height: 1.2 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-meta-row,
                  .supplier-return-print-preview-paper .ncr-item-detail,
                  .supplier-return-print-preview-paper .ncr-summary-row {
                    display: grid !important;
                    grid-template-columns: minmax(0, 1fr) auto !important;
                    column-gap: 2mm !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-meta-row span:last-child,
                  .supplier-return-print-preview-paper .ncr-item-detail span:last-child,
                  .supplier-return-print-preview-paper .ncr-summary-row span:last-child,
                  .supplier-return-print-preview-paper .ncr-summary-row strong:last-child {
                    white-space: nowrap !important;
                    text-align: right !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-items {
                    width: 100% !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-item {
                    margin-bottom: 1.1mm !important;
                    break-inside: avoid !important;
                    page-break-inside: avoid !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-item:last-child {
                    margin-bottom: 0 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-item-name {
                    margin: 0 !important;
                    font-size: 8.6pt !important;
                    font-weight: 700 !important;
                    line-height: 1.12 !important;
                    overflow-wrap: anywhere !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-item-detail {
                    padding-left: 1.5mm !important;
                    font-size: 8pt !important;
                    font-weight: 600 !important;
                    line-height: 1.15 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-item-discount {
                    font-size: 7.6pt !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-summary {
                    font-size: 8.2pt !important;
                    font-weight: 600 !important;
                    line-height: 1.25 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-grand-total {
                    margin: 0.5mm 0 !important;
                    font-size: 10pt !important;
                    font-weight: 700 !important;
                    line-height: 1.2 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-status {
                    margin-top: 0.8mm !important;
                    text-align: center !important;
                    font-size: 9.5pt !important;
                    font-weight: 700 !important;
                    letter-spacing: 0.8px !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-debt {
                    margin-top: 0.7mm !important;
                    font-size: 8.5pt !important;
                    font-weight: 700 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-signature {
                    height: 15mm !important;
                    margin-top: 1mm !important;
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: space-between !important;
                    text-align: center !important;
                    font-size: 7.8pt !important;
                    font-weight: 600 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-signature p {
                    margin: 0 !important;
                  }
          
                  .supplier-return-print-preview-paper .ncr-footer {
                    text-align: center !important;
                    font-size: 7.8pt !important;
                    font-weight: 600 !important;
                    line-height: 1.15 !important;
                  }
          
          
                  .supplier-return-print-preview-paper .supplier-return-print,
                  .supplier-return-print-preview-paper .supplier-return-receipt,
                  .supplier-return-print-preview-paper .supplier-return-print-paper {
                    box-sizing: border-box !important;
                    width: 76mm !important;
                    min-width: 76mm !important;
                    max-width: 76mm !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
                    font-variant-numeric: tabular-nums !important;
                    letter-spacing: 0.04px !important;
                  }
          
                  .supplier-return-print-preview-paper .supplier-return-print *,
                  .supplier-return-print-preview-paper .supplier-return-receipt *,
                  .supplier-return-print-preview-paper .supplier-return-print-paper * {
                    color: #000000 !important;
                    text-shadow: none !important;
                  }
          
                  @media print {
                    @page {
                      size: 76mm auto;
                      margin: 0;
                    }
          
                    html,
                    body {
                      width: 76mm !important;
                      margin: 0 !important;
                      padding: 0 !important;
                      background: #ffffff !important;
                    }
          
                    body * {
                      visibility: hidden !important;
                    }
          
                    .supplier-return-print-preview-paper,
                    .supplier-return-print-preview-paper * {
                      visibility: visible !important;
                    }
          
                    .supplier-return-print-preview-shell {
                      position: static !important;
                      inset: auto !important;
                      display: block !important;
                      overflow: visible !important;
                      background: transparent !important;
                      padding: 0 !important;
                      backdrop-filter: none !important;
                    }
          
                    .supplier-return-print-preview-card {
                      display: block !important;
                      width: 76mm !important;
                      max-width: none !important;
                      max-height: none !important;
                      overflow: visible !important;
                      border: 0 !important;
                      border-radius: 0 !important;
                      background: transparent !important;
                      box-shadow: none !important;
                      padding: 0 !important;
                    }
          
                    .supplier-return-print-preview-actions {
                      display: none !important;
                    }
          
                    .supplier-return-print-preview-paper {
                      position: absolute !important;
                      left: 0 !important;
                      top: 0 !important;
                      display: block !important;
                      width: 76mm !important;
                      min-width: 76mm !important;
                      max-width: 76mm !important;
                      max-height: none !important;
                      overflow: visible !important;
                      margin: 0 !important;
                      padding: 0 !important;
                      border: 0 !important;
                      border-radius: 0 !important;
                      background: #ffffff !important;
                      color: #000000 !important;
                      box-shadow: none !important;
                    }
          
                    .supplier-return-print-preview-paper .receipt-print,
                  .supplier-return-print-preview-paper .print-receipt,
                  .supplier-return-print-preview-paper .markup-receipt,
                  .supplier-return-print-preview-paper .receipt-paper,
                  .supplier-return-print-preview-paper .supplier-return-print,
                  .supplier-return-print-preview-paper .supplier-return-receipt,
                  .supplier-return-print-preview-paper .supplier-return-print-paper {
                      position: absolute !important;
                      left: 0 !important;
                      top: 0 !important;
                      width: 76mm !important;
                      min-width: 76mm !important;
                      max-width: 76mm !important;
                      margin: 0 !important;
                      padding: 0 !important;
                      background: #ffffff !important;
                      color: #000000 !important;
                    }
          
                    .supplier-return-print-preview-paper .ncr-receipt {
                      display: block !important;
                      background: #ffffff !important;
                      color: #000000 !important;
                    }
                  }



                  /* Final supplier return preview override: follow Printer Profile variables. */
                  .supplier-return-print-preview-paper {
                    width: var(--ncr-profile-paper-width, 76mm) !important;
                    min-width: var(--ncr-profile-paper-width, 76mm) !important;
                    max-width: var(--ncr-profile-paper-width, 76mm) !important;
                    box-sizing: border-box !important;
                    padding-top: var(--ncr-profile-margin-top, 1.5mm) !important;
                    padding-right: 0 !important;
                    padding-bottom: var(--ncr-profile-margin-bottom, 10mm) !important;
                    padding-left: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                  }

                  .supplier-return-print-preview-paper .receipt-print,
                  .supplier-return-print-preview-paper .receipt-print.hidden {
                    display: block !important;
                    visibility: visible !important;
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

                  .supplier-return-print-preview-paper .ncr-receipt {
                    display: block !important;
                    width: var(--ncr-profile-content-width, 62mm) !important;
                    min-width: var(--ncr-profile-content-width, 62mm) !important;
                    max-width: var(--ncr-profile-content-width, 62mm) !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    font-family: "Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace !important;
                    font-size: var(--ncr-profile-font-size, 8.15pt) !important;
                    line-height: var(--ncr-profile-line-height, 1.12) !important;
                    font-weight: 700 !important;
                    letter-spacing: 0.04px !important;
                    font-variant-numeric: tabular-nums !important;
                    overflow: visible !important;
                  }

                  .supplier-return-print-preview-paper .ncr-store-logo {
                    width: var(--ncr-profile-logo-size, 19mm) !important;
                    max-width: var(--ncr-profile-logo-size, 19mm) !important;
                    max-height: var(--ncr-profile-logo-size, 19mm) !important;
                    height: auto !important;
                    object-fit: contain !important;
                  }

                  @media print {
                    .supplier-return-print-preview-card,
                    .supplier-return-print-preview-paper {
                      width: var(--ncr-profile-paper-width, 76mm) !important;
                      min-width: var(--ncr-profile-paper-width, 76mm) !important;
                      max-width: var(--ncr-profile-paper-width, 76mm) !important;
                    }

                    .supplier-return-print-preview-paper {
                      position: static !important;
                      padding-top: var(--ncr-profile-margin-top, 1.5mm) !important;
                      padding-right: 0 !important;
                      padding-bottom: var(--ncr-profile-margin-bottom, 10mm) !important;
                      padding-left: 0 !important;
                    }

                    .supplier-return-print-preview-paper .receipt-print,
                    .supplier-return-print-preview-paper .receipt-print.hidden {
                      position: static !important;
                      width: var(--ncr-profile-content-width, 62mm) !important;
                      min-width: var(--ncr-profile-content-width, 62mm) !important;
                      max-width: var(--ncr-profile-content-width, 62mm) !important;
                      margin: 0 !important;
                      margin-left: var(--ncr-profile-margin-left, 7mm) !important;
                      margin-right: 0 !important;
                      padding: 0 !important;
                    }

                    .supplier-return-print-preview-paper .ncr-receipt {
                      width: var(--ncr-profile-content-width, 62mm) !important;
                      min-width: var(--ncr-profile-content-width, 62mm) !important;
                      max-width: var(--ncr-profile-content-width, 62mm) !important;
                      font-size: var(--ncr-profile-font-size, 8.15pt) !important;
                      line-height: var(--ncr-profile-line-height, 1.12) !important;
                    }
                  }

          @media (prefers-reduced-motion: reduce) {
            .supplier-detail-page-enter,
            .supplier-detail-card-enter {
              animation: none;
            }
          }
        `}</style>

        <div className="bqfo-proc-detail-workspace flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
          <section className="supplier-return-detail-hero btp-redesign-header supplier-detail-card-enter shrink-0 rounded-2xl border px-4 py-3 sm:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate("/supplier-returns")}
                    className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))]"
                  >
                    <ArrowLeft size={13} />
                    Kembali
                  </button>

                  <StatusBadge status={detail.status} />

                  <span className="rounded-full border border-white/[0.07] bg-white/[0.035] px-2.5 py-1 text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                    {summary.totalItems} item · {summary.totalBatches} batch
                  </span>
                </div>

                <div className="mt-2 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-end sm:gap-3">
                  <h1 className="break-words text-xl font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-2xl">
                    {detail.return_number || `SR-${detail.id}`}
                  </h1>

                  <p className="text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    {detail.suppliers?.supplier_name || "Supplier tidak diketahui"} ·{" "}
                    {formatDate(detail.created_at)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={actionLoading === "REFRESH"}
                  className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-[11px] font-black text-[rgb(var(--btp-text))] transition hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw
                    size={14}
                    className={actionLoading === "REFRESH" ? "animate-spin" : ""}
                  />
                  Refresh
                </button>

                <button
                  type="button"
                  onClick={handlePrintReturn}
                  className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.08] px-3 text-[11px] font-black text-cyan-200 transition hover:bg-cyan-400/[0.12]"
                >
                  <Printer size={14} />
                  Print Ulang
                </button>

                {isPending && (
                  <button
                    type="button"
                    onClick={() => setIsCancelModalOpen(true)}
                    className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-3 text-[11px] font-black text-rose-200 transition hover:bg-rose-400/[0.12]"
                  >
                    <Ban size={14} />
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>

          <div className="live6-return-detail-layout supplier-return-detail-layout grid min-h-0 flex-1 gap-4 overflow-visible xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_390px]">
            <section className="supplier-return-detail-main btp-redesign-section min-h-0 overflow-y-auto overscroll-contain rounded-2xl border">
              <div className="bqfo-proc-detail-metrics grid gap-2 border-b border-white/[0.07] p-3 sm:grid-cols-2 xl:grid-cols-4">
                <InfoTile
                  label="Total Retur"
                  value={formatRupiah(detail.total_return)}
                  note="Nilai barang dikembalikan"
                  tone="rose"
                />
                <InfoTile
                  label="Supplier"
                  value={detail.suppliers?.supplier_name || "-"}
                  note="Tujuan retur"
                  tone="cyan"
                />
                <InfoTile
                  label="Qty Retur"
                  value={String(summary.totalQty)}
                  note={`${summary.totalBatches} batch asal`}
                  tone="amber"
                />
                <InfoTile
                  label="Status"
                  value={statusMeta.label}
                  note={
                    isPending
                      ? "Menunggu penyelesaian"
                      : isResolved
                        ? "Retur sudah selesai"
                        : "Retur dibatalkan"
                  }
                  tone={isPending ? "amber" : isResolved ? "emerald" : "slate"}
                />
              </div>

              <div className="border-b border-white/[0.07] px-4 py-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
                    <ReceiptText size={15} />
                  </span>

                  <div className="min-w-0">
                    <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                      Item Retur
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                      Barang, batch asal, modal, total biaya retur, dan alasan retur.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-2.5 p-3 sm:p-4">
                {detail.supplier_return_items.map((item, itemIndex) => (
                  <div
                    key={item.id}
                    className="supplier-return-detail-item supplier-detail-card-enter overflow-hidden rounded-2xl border"
                    style={{
                      animationDelay: `${Math.min(itemIndex * 28, 180)}ms`,
                    }}
                  >
                    <div className="flex flex-col gap-3 border-b border-white/[0.06] px-3.5 py-3 md:flex-row md:items-start md:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                          {item.products?.name || "-"}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          <span>{item.products?.sku || "Tanpa SKU"}</span>
                          <span>·</span>
                          <span>{getReturnUnitText(item)}</span>
                        </div>
                        {item.reason && (
                          <p className="mt-2 line-clamp-2 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                            Alasan: {item.reason}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 md:text-right">
                        <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                          Total Item
                        </p>
                        <p className="number-display mt-1 text-sm font-black text-rose-300">
                          {formatRupiah(item.total)}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-2 p-3">
                      {item.supplier_return_batches.map((batch) => (
                        <div
                          key={batch.id}
                          className="supplier-return-batch-row grid gap-2 rounded-xl border px-3 py-2.5 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center"
                        >
                          <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                              Batch
                            </p>
                            <p className="mt-0.5 text-xs font-black text-[rgb(var(--btp-text))]">
                              #{batch.stock_batch_id}
                            </p>
                          </div>

                          <div className="sm:text-right">
                            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                              Qty
                            </p>
                            <p className="mt-0.5 text-xs font-black text-amber-300">
                              {Number(batch.qty || 0)}
                            </p>
                          </div>

                          <div className="sm:text-right">
                            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                              Modal
                            </p>
                            <p className="number-display mt-0.5 text-xs font-black text-[rgb(var(--btp-text))]">
                              {formatRupiah(batch.cost_price)}
                            </p>
                          </div>

                          <div className="sm:text-right">
                            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                              Total
                            </p>
                            <p className="number-display mt-0.5 text-xs font-black text-rose-300">
                              {formatRupiah(batch.total_cost)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <aside aria-label="Penyelesaian retur" className="live6-return-summary supplier-return-detail-aside btp-redesign-section min-h-0 overflow-visible rounded-2xl border">
              <div className="border-b border-white/[0.07] px-4 py-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
                    <ShieldCheck size={15} />
                  </span>

                  <div className="min-w-0">
                    <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                      Penyelesaian
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                      Pilih cara penyelesaian retur supplier.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3 p-3.5">
                <div className={cn("rounded-2xl border p-3.5", statusMeta.panelClass)}>
                  <div className="flex items-start gap-3">
                    <statusMeta.icon size={17} className="mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                        Status {statusMeta.label}
                      </p>
                      <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                        {isPending
                          ? "Retur masih menunggu keputusan supplier."
                          : isResolved
                            ? "Retur sudah diselesaikan dan tidak perlu tindakan tambahan."
                            : "Retur dibatalkan dan stok sudah dikembalikan."}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="supplier-return-action-card rounded-2xl border p-3.5">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Catatan
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                    {detail.notes || "Tidak ada catatan khusus."}
                  </p>
                </div>

                {summary.credits.length > 0 && (
                  <div className="rounded-2xl border border-amber-400/15 bg-amber-400/[0.045] p-3.5">
                    <p className="text-[9px] font-black uppercase tracking-[0.12em] text-amber-300">
                      Potong Nota Tercatat
                    </p>
                    <p className="number-display mt-1.5 text-sm font-black text-amber-200">
                      {formatRupiah(summary.creditTotal)}
                    </p>
                    <div className="mt-3 space-y-2">
                      {summary.credits.map((credit) => (
                        <div
                          key={credit.id}
                          className="supplier-return-action-subcard rounded-xl border px-3 py-2"
                        >
                          <p className="truncate text-[11px] font-black text-[rgb(var(--btp-text))]">
                            {credit.purchases?.supplier_invoice ||
                              credit.purchases?.invoice_number ||
                              `Purchase #${credit.purchases?.id || "-"}`}
                          </p>
                          <p className="number-display mt-0.5 text-[11px] font-black text-amber-300">
                            {formatRupiah(credit.amount)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isPending && (
                  <div className="supplier-return-action-card rounded-2xl border p-3.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setResolutionMode("REPLACEMENT")}
                        className={cn(
                          "cursor-pointer rounded-xl border px-3 py-3 text-left transition",
                          resolutionMode === "REPLACEMENT"
                            ? "border-emerald-400/25 bg-emerald-400/[0.09]"
                            : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.045]",
                        )}
                      >
                        <PackageCheck
                          size={15}
                          className={
                            resolutionMode === "REPLACEMENT"
                              ? "text-emerald-300"
                              : "text-[rgb(var(--btp-text-muted))]"
                          }
                        />
                        <p className="mt-2 text-[11px] font-black text-[rgb(var(--btp-text))]">
                          Barang Diganti
                        </p>
                        <p className="mt-1 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          Stok masuk kembali.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setResolutionMode("CREDIT")}
                        className={cn(
                          "cursor-pointer rounded-xl border px-3 py-3 text-left transition",
                          resolutionMode === "CREDIT"
                            ? "border-amber-400/25 bg-amber-400/[0.09]"
                            : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.045]",
                        )}
                      >
                        <CreditCard
                          size={15}
                          className={
                            resolutionMode === "CREDIT"
                              ? "text-amber-300"
                              : "text-[rgb(var(--btp-text-muted))]"
                          }
                        />
                        <p className="mt-2 text-[11px] font-black text-[rgb(var(--btp-text))]">
                          Potong Nota
                        </p>
                        <p className="mt-1 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          Kurangi hutang supplier.
                        </p>
                      </button>
                    </div>

                    {resolutionMode === "REPLACEMENT" && (
                      <div className="mt-3 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.045] p-3.5">
                        <div className="flex items-start gap-3">
                          <Truck size={16} className="mt-0.5 shrink-0 text-emerald-300" />
                          <div>
                            <p className="text-xs font-black text-emerald-100">
                              Supplier mengganti barang
                            </p>
                            <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                              Sistem akan mengembalikan stok ke batch asal.
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleResolveReplacement}
                          disabled={actionLoading === "REPLACEMENT"}
                          className="mt-3 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-400 px-3 text-[11px] font-black text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Check size={14} />
                          {actionLoading === "REPLACEMENT"
                            ? "Memproses..."
                            : "Selesaikan Replacement"}
                        </button>
                      </div>
                    )}

                    {resolutionMode === "CREDIT" && (
                      <div className="mt-3 rounded-2xl border border-amber-400/15 bg-amber-400/[0.045] p-3.5">
                        <p className="text-xs font-black text-amber-100">
                          Potong nota supplier
                        </p>
                        <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                          Nilai retur akan mengurangi sisa hutang invoice supplier.
                        </p>

                        <div className="mt-3 space-y-2.5">
                          <div>
                            <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                              Invoice Supplier
                            </label>
                            <PurchaseDropupSelect
                              value={selectedPurchaseId}
                              purchases={supplierPurchases}
                              placeholder="Pilih invoice supplier"
                              onChange={(value) => {
                                setSelectedPurchaseId(value);
                                setCreditAmount("");
                              }}
                            />
                          </div>

                          <div>
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <label className="block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                Nominal Potongan
                              </label>

                              {selectedPurchase && (
                                <button
                                  type="button"
                                  onClick={() => setCreditAmount(String(maxCreditAmount))}
                                  className="cursor-pointer text-[9px] font-black text-amber-300 hover:text-amber-200"
                                >
                                  Maks {formatRupiah(maxCreditAmount)}
                                </button>
                              )}
                            </div>

                            <div className="supplier-return-money-field flex h-10 items-center rounded-xl border px-3">
                              <span className="mr-2 text-[11px] font-black text-[rgb(var(--btp-text-soft))]">
                                Rp
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatNumberInput(creditAmount)}
                                onChange={(event) =>
                                  setCreditAmount(parseNumberInput(event.target.value))
                                }
                                placeholder="0"
                                className="w-full bg-transparent text-[12px] font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={handleResolveCredit}
                            disabled={actionLoading === "CREDIT"}
                            className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-400 px-3 text-[11px] font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <CreditCard size={14} />
                            {actionLoading === "CREDIT"
                              ? "Memproses..."
                              : "Potong Nota Supplier"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {isCancelled && (
                  <div className="supplier-return-action-card rounded-2xl border p-3.5">
                    <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                      Retur ini sudah dibatalkan
                    </p>
                    <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                      Stok dan batch asal sudah dikembalikan, sehingga retur ini tidak lagi memengaruhi nilai retur supplier.
                    </p>
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </main>

      {isCancelModalOpen && (
        <div className="studio-procurement-portal forma-dialog-backdrop btp-modal-overlay supplier-return-modal-backdrop fixed inset-0 z-[2147483000] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bqfo-proc-cancel-dialog supplier-return-modal-panel w-full max-w-lg rounded-2xl border p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-black text-[rgb(var(--btp-text))]">
                  Batalkan Retur Supplier
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                  Retur akan dibatalkan dan stok dikembalikan ke batch asal.
                  Hanya retur PENDING yang bisa dibatalkan.
                </p>
              </div>

              <button
                type="button"
                disabled={cancelLoading}
                onClick={() => {
                  setIsCancelModalOpen(false);
                  setCancelReason("");
                }}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.035] text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <X size={15} />
              </button>
            </div>

            <div className="mt-4">
              <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                Alasan Pembatalan
              </label>

              <textarea
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                rows={4}
                placeholder="Contoh: Salah input item / qty retur"
                className="supplier-return-form-control w-full resize-none rounded-xl border px-3.5 py-3 text-xs font-semibold leading-5 outline-none transition"
              />
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={cancelLoading}
                onClick={() => {
                  setIsCancelModalOpen(false);
                  setCancelReason("");
                }}
                className="h-10 cursor-pointer rounded-xl border border-white/[0.08] bg-white/[0.035] px-4 text-xs font-black text-[rgb(var(--btp-text))] transition hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Batal
              </button>

              <button
                type="button"
                disabled={cancelLoading}
                onClick={handleCancelReturn}
                className="h-10 cursor-pointer rounded-xl bg-rose-500 px-4 text-xs font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {cancelLoading ? "Memproses..." : "Cancel Return"}
              </button>
            </div>
          </div>
        </div>
      )}

      {lastPrint && (
        <div className="supplier-return-print-preview-shell fixed inset-0 z-[2147483000] flex items-center justify-center bg-slate-950/72 p-4 backdrop-blur-sm">
          <div className="supplier-return-print-preview-card w-full max-w-[460px] rounded-[28px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-bg))] p-4 shadow-[0_28px_90px_rgba(0,0,0,0.55)]">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-base font-black text-[rgb(var(--btp-text))]">
                  Preview Tanda Terima Retur
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  Periksa dulu isi tanda terima retur supplier. Setelah benar, klik Print Sekarang.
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
              ref={printPaperRef}
              className="supplier-return-print-preview-paper mx-auto overflow-auto rounded-xl bg-white text-black shadow-[0_18px_40px_rgba(0,0,0,0.22)] print:rounded-none print:shadow-none"
              style={getPrintProfileCssVariables(printerProfile)}
            >
              <SupplierReturnPrint
                storeName={storeSetting.store_name}
                storeAddress={storeSetting.store_address}
                storePhone={storeSetting.store_phone}
                storeLogoUrl={resolvePrintLogoUrl(storeSetting.store_logo_url)}
                showLogo={printerProfile.show_logo !== false}
                logoSizeMm={getProfileLogoSizeMm(printerProfile)}
                returnNumber={lastPrint.return_number || `SR-${lastPrint.id}`}
                date={formatDate(lastPrint.created_at)}
                supplierName={lastPrint.suppliers?.supplier_name || "-"}
                notes={lastPrint.notes || null}
                items={lastPrint.supplier_return_items.map((item) => ({
                  id: item.id,
                  name: item.products?.name || "-",
                  qty: Number(item.qty || 0),
                  unit: getReturnUnitText(item),
                  reason: item.reason || null,
                }))}
              />
            </div>

            <div className="supplier-return-print-preview-actions mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={closePrintPreview}
                className="flex h-10 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] text-sm font-semibold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.68)] hover:text-[rgb(var(--btp-text))]"
              >
                Tutup
              </button>

              <button
                type="button"
                onClick={handlePrintNow}
                className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-sm font-black text-[rgb(var(--btp-primary-foreground))] shadow-[0_14px_30px_rgb(var(--btp-primary-glow))] transition hover:brightness-105"
              >
                <Printer size={16} />
                Print Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}