import "./studio-procurement.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  PackageSearch,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";

import api from "../api/api";
import { sendProtectedMutation } from "../utils/mutationIdempotency";
import SupplierReturnPrint from "../components/SupplierReturnPrint";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./procurement-operations-focus.css";

type Supplier = {
  id: number;
  supplier_name: string;
};

type ProductUnit = {
  id: number;
  unit_name: string;
  conversion_qty: number | string;
};

type Product = {
  id: number;
  name: string;
  sku: string;
  stock: number | string;
  base_unit?: string | null;
  product_units?: ProductUnit[];
};

type StockBatch = {
  id: number;
  product_id: number;
  supplier_id?: number | null;
  purchase_id?: number | null;
  purchase_item_id?: number | null;
  qty_remaining: number | string;
  cost_price: number | string;
  products?: Product;
  purchases?: {
    supplier_invoice?: string | null;
    invoice_number?: string | null;
  } | null;
};

type ReturnItem = {
  product_id: string;
  stock_batch_id: string;
  qty: string;
  reason: string;
};

type PrintedSupplierReturnItem = {
  id: number;
  qty: number | string;
  reason?: string | null;
  products?: {
    name?: string | null;
    base_unit?: string | null;
    product_units?: ProductUnit[];
  } | null;
};

type PrintedSupplierReturn = {
  id: number;
  return_number?: string | null;
  created_at: string;
  notes?: string | null;
  suppliers?: {
    supplier_name?: string | null;
  } | null;
  supplier_return_items: PrintedSupplierReturnItem[];
};

type SearchableOption = {
  value: string;
  label: string;
  description?: string;
  meta?: string;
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

function formatQuantity(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function parseNumberInput(value: string) {
  const cleaned = value.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");

  if (parts.length <= 1) return cleaned;

  return `${parts[0]}.${parts.slice(1).join("")}`;
}

function getReturnUnitText(item: PrintedSupplierReturnItem) {
  const qty = Number(item.qty || 0);
  const baseUnit = item.products?.base_unit || "-";

  const rollUnit = item.products?.product_units?.find(
    (unit) => unit.unit_name.toLowerCase() === "roll",
  );

  if (!rollUnit) return `${formatQuantity(qty)} ${baseUnit}`;

  const conversionQty = Number(rollUnit.conversion_qty || 0);

  if (conversionQty <= 0) return `${formatQuantity(qty)} ${baseUnit}`;

  const rollQty = qty / conversionQty;

  if (!Number.isInteger(rollQty)) return `${formatQuantity(qty)} ${baseUnit}`;

  return `${formatQuantity(qty)} ${baseUnit} | ${formatQuantity(rollQty)} roll`;
}

function SearchableSelect({
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  value: string;
  options: SearchableOption[];
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((option) => option.value === value);

  const filteredOptions = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    if (!keyword) return options;

    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(keyword) ||
        String(option.description || "").toLowerCase().includes(keyword) ||
        String(option.meta || "").toLowerCase().includes(keyword),
    );
  }, [options, query]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={rootRef} className="relative overflow-visible">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => !current);
          setQuery("");
        }}
        className={cn(
          "flex min-h-10 w-full cursor-pointer items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition duration-200",
          open
            ? "border-cyan-400/35 bg-cyan-400/[0.055] shadow-[0_0_18px_rgba(34,211,238,0.05)]"
            : "border-[rgb(var(--btp-border))] bg-white/[0.025] hover:border-white/[0.14] hover:bg-white/[0.04]",
          disabled && "cursor-not-allowed opacity-45",
        )}
      >
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block line-clamp-2 whitespace-normal break-words text-[11px] font-black leading-snug",
              selected ? "text-slate-200" : "text-slate-600",
            )}
          >
            {selected?.label || placeholder}
          </span>
          {selected?.description && (
            <span className="mt-0.5 block line-clamp-2 whitespace-normal break-words text-[9px] font-semibold leading-snug text-slate-600">
              {selected.description}
            </span>
          )}
        </span>

        <ChevronDown
          size={14}
          className={cn(
            "shrink-0 text-slate-500 transition-transform duration-200",
            open && "rotate-180 text-cyan-300",
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[9999] mt-1.5 w-full min-w-full max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[rgb(var(--btp-border))] bg-[#070b12] p-1.5 shadow-[0_28px_80px_rgba(0,0,0,0.68)] ring-1 ring-white/[0.04] sm:w-[560px] lg:w-[680px]">
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-600" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari..."
              className="h-9 w-full rounded-lg border border-[rgb(var(--btp-border))] bg-white/[0.025] pl-8 pr-3 text-[11px] font-semibold text-slate-200 outline-none placeholder:text-slate-700 focus:border-cyan-400/30"
            />
          </div>

          <div className="max-h-72 overflow-y-auto overscroll-contain pr-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] font-semibold text-slate-600">
                Tidak ada data.
              </div>
            ) : (
              filteredOptions.map((option) => {
                const active = option.value === value;

                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={cn(
                      "group flex w-full cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2.5 text-left transition duration-150",
                      active ? "bg-cyan-400/[0.10]" : "hover:bg-white/[0.05]",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block whitespace-normal break-words text-[11px] font-black leading-snug",
                          active
                            ? "text-cyan-300"
                            : "text-slate-300 group-hover:text-white",
                        )}
                      >
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="mt-0.5 block whitespace-normal break-words text-[9px] font-semibold leading-snug text-slate-600">
                          {option.description}
                        </span>
                      )}
                    </span>

                    {option.meta && (
                      <span className="mt-0.5 shrink-0 rounded-md bg-white/[0.04] px-1.5 py-1 text-[8px] font-black text-slate-500">
                        {option.meta}
                      </span>
                    )}

                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition",
                        active
                          ? "bg-cyan-400 text-slate-950"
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
 * SupplierReturnCreate print font note:
 * Tanda terima retur supplier memakai SupplierReturnPrint + index.css global NCR print style.
 * Font stack dot matrix disamakan ke Lucida Console agar hasil 3-ply lebih terbaca.
 */
/*
 * SupplierReturnCreate dropdown visibility fix v3:
 * - Dropdown product/batch menus are forced above sections through CSS.
 * - Faint text is handled by global solid UI CSS.
 *
 * SupplierReturnCreatePage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

export default function SupplierReturnCreatePage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const navigate = useNavigate();

  const [printData, setPrintData] = useState<PrintedSupplierReturn | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [storeSetting, setStoreSetting] = useState<StorePrintSetting>(
    getLocalPrintStoreSetting(),
  );
  const [printerProfile, setPrinterProfile] = useState<PrintProfile>(
    getLocalPrintProfile(),
  );
  const [loading, setLoading] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [items, setItems] = useState<ReturnItem[]>([
    { product_id: "", stock_batch_id: "", qty: "", reason: "" },
  ]);

  const fetchInitialData = useCallback(async () => {
    try {
      const supplierRes = await api.get("/suppliers");
      const supplierData = Array.isArray(supplierRes.data)
        ? supplierRes.data
        : [];

      setSuppliers(
        supplierData.filter(
          (supplier: Supplier & { is_active?: boolean }) =>
            supplier.is_active !== false,
        ),
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal mengambil supplier"
        : "Gagal mengambil supplier";

      toast.error("Gagal mengambil supplier", message);
    }
  }, [toast]);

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
        fetchInitialData(),
        fetchStoreSetting(),
        fetchDefaultPrinterProfile(),
      ]);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchInitialData, fetchStoreSetting, fetchDefaultPrinterProfile]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const fetchSupplierBatches = async () => {
        try {
          if (!supplierId) {
            setBatches([]);
            return;
          }

          setBatchLoading(true);

          const response = await api.get(
            `/supplier-returns/available-batches/${supplierId}`,
          );

          setBatches(Array.isArray(response.data) ? response.data : []);
        } catch (error) {
          const message = axios.isAxiosError(error)
            ? error.response?.data?.message || "Gagal mengambil batch supplier"
            : "Gagal mengambil batch supplier";

          toast.error("Gagal mengambil batch supplier", message);
        } finally {
          setBatchLoading(false);
        }
      };

      void fetchSupplierBatches();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [supplierId, toast]);

  const filteredBatches = useMemo(() => {
    return batches.filter((batch) => {
      const hasStock = Number(batch.qty_remaining || 0) > 0;

      if (!supplierId) return hasStock;

      return hasStock && Number(batch.supplier_id) === Number(supplierId);
    });
  }, [batches, supplierId]);

  const availableProducts = useMemo<Product[]>(() => {
    const uniqueProducts = new Map<number, Product>();

    for (const batch of filteredBatches) {
      if (batch.products) uniqueProducts.set(batch.products.id, batch.products);
    }

    return Array.from(uniqueProducts.values()).sort((first, second) =>
      first.name.localeCompare(second.name),
    );
  }, [filteredBatches]);

  const supplierOptions = useMemo<SearchableOption[]>(
    () =>
      suppliers.map((supplier) => ({
        value: String(supplier.id),
        label: supplier.supplier_name,
      })),
    [suppliers],
  );

  const productOptions = useMemo<SearchableOption[]>(
    () =>
      availableProducts.map((product) => ({
        value: String(product.id),
        label: product.name,
        description: product.sku,
        meta: `${formatQuantity(product.stock)} ${product.base_unit || "unit"}`,
      })),
    [availableProducts],
  );

  const getBatchesForProduct = useCallback(
    (productId: string) => {
      if (!productId) return [];

      return filteredBatches.filter(
        (batch) => Number(batch.product_id) === Number(productId),
      );
    },
    [filteredBatches],
  );

  const getSelectedBatch = useCallback(
    (stockBatchId: string) =>
      batches.find((batch) => Number(batch.id) === Number(stockBatchId)),
    [batches],
  );

  const totalReturn = useMemo(() => {
    return items.reduce((sum, item) => {
      const batch = getSelectedBatch(item.stock_batch_id);
      const qty = Number(item.qty || 0);
      const costPrice = Number(batch?.cost_price || 0);

      return sum + qty * costPrice;
    }, 0);
  }, [getSelectedBatch, items]);

  const validItemsCount = useMemo(
    () =>
      items.filter(
        (item) =>
          Number(item.product_id || 0) > 0 &&
          Number(item.stock_batch_id || 0) > 0 &&
          Number(item.qty || 0) > 0,
      ).length,
    [items],
  );

  const selectedSupplierName =
    suppliers.find((supplier) => String(supplier.id) === supplierId)
      ?.supplier_name || "Belum dipilih";

  const updateItem = (index: number, field: keyof ReturnItem, value: string) => {
    setItems((prev) =>
      prev.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        if (field === "product_id") {
          return {
            ...item,
            product_id: value,
            stock_batch_id: "",
            qty: "",
          };
        }

        if (field === "stock_batch_id") {
          return {
            ...item,
            stock_batch_id: value,
            qty: "",
          };
        }

        return { ...item, [field]: value };
      }),
    );
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      { product_id: "", stock_batch_id: "", qty: "", reason: "" },
    ]);
  };

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
  };

  const resetForm = () => {
    setSupplierId("");
    setNotes("");
    setBatches([]);
    setItems([{ product_id: "", stock_batch_id: "", qty: "", reason: "" }]);
  };

  const handleSubmit = async () => {
    if (!supplierId) {
      toast.warning("Supplier wajib dipilih", "Pilih supplier retur terlebih dahulu.");
      return;
    }

    const payloadItems = items.map((item) => ({
      product_id: Number(item.product_id),
      stock_batch_id: Number(item.stock_batch_id),
      qty: Number(item.qty),
      reason: item.reason.trim() || null,
    }));

    for (const item of payloadItems) {
      if (!item.product_id || !item.stock_batch_id || item.qty <= 0) {
        toast.warning(
          "Data item retur belum lengkap",
          "Lengkapi produk, batch asal, dan qty retur.",
        );
        return;
      }

      const batch = getSelectedBatch(String(item.stock_batch_id));

      if (batch && item.qty > Number(batch.qty_remaining || 0)) {
        toast.warning(
          "Qty melebihi stok batch",
          `Qty retur tidak boleh melebihi sisa batch ${formatQuantity(
            batch.qty_remaining,
          )}.`,
        );
        return;
      }
    }

    const confirmed = await confirm({
      title: "Buat Retur Supplier?",
      message: `Retur senilai ${formatRupiah(
        totalReturn,
      )} akan mengurangi stok batch asal.`,
      confirmText: "Buat Retur",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setLoading(true);

      const response = await sendProtectedMutation(api, "POST", "/supplier-returns", {
        supplier_id: Number(supplierId),
        notes: notes.trim() || null,
        items: payloadItems,
      });

      setPrintData(response.data);

      window.setTimeout(() => {
        window.print();
      }, 300);

      toast.success(
        "Retur supplier berhasil dibuat",
        "Stok batch sudah dikurangi dan retur masuk ke daftar pending.",
      );

      resetForm();
      await fetchInitialData();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal membuat retur supplier"
        : "Gagal membuat retur supplier";

      toast.error("Gagal membuat retur supplier", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <main className="studio-procurement bqfo-proc bqfo-proc-return-create supplier-return-compact supplier-return-redesign supplier-return-create-fix btp-page btp-page-scroll overflow-visible">
        <style>{`
          @keyframes supplierReturnCompactEnter {
            from { opacity: 0; transform: translateY(6px); }
            to { opacity: 1; transform: translateY(0); }
          }

          .supplier-return-compact {
            animation: supplierReturnCompactEnter 200ms ease-out both;
          }

          .supplier-return-workspace {
            height: auto;
            min-height: 0;
            overflow: visible;
            align-items: start;
          }

          .supplier-return-editor-section,
          .supplier-return-item-card,
          .supplier-return-control-strip {
            overflow: visible !important;
          }

          .supplier-return-items-area {
            overflow: visible !important;
          }

          .supplier-return-empty-state {
            min-height: 220px;
          }

          @media (max-width: 1279px) {
            .supplier-return-workspace {
              grid-template-columns: 1fr;
            }
          }

          @media (prefers-reduced-motion: reduce) {
            .supplier-return-compact {
              animation: none;
            }
          }
        `}</style>

        <header className="supplier-return-header-card btp-redesign-header mb-3 flex flex-col gap-3 rounded-2xl border p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/supplier-returns")}
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.035] text-slate-400 transition hover:bg-white/[0.06] hover:text-cyan-200"
            >
              <ArrowLeft size={15} />
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-lg font-black tracking-tight text-slate-100">
                  Buat Retur Supplier
                </h1>

                <span className="rounded-lg border border-cyan-400/15 bg-cyan-400/[0.06] px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-cyan-300">
                  Supplier Return
                </span>
              </div>

              <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500">
                Pilih supplier, batch asal, dan qty retur. Alasan per item opsional karena bisa memakai catatan umum.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.025] px-3 py-2">
              <p className="text-[8px] font-black uppercase tracking-[0.12em] text-slate-600">
                Supplier
              </p>
              <p className="mt-0.5 max-w-[170px] truncate text-[11px] font-black text-slate-200">
                {selectedSupplierName}
              </p>
            </div>

            <div className="rounded-xl border border-rose-400/18 bg-rose-400/[0.055] px-3 py-2">
              <p className="text-[8px] font-black uppercase tracking-[0.12em] text-rose-300">
                Total
              </p>
              <p className="number-display mt-0.5 text-[12px] font-black text-slate-100">
                {formatRupiah(totalReturn)}
              </p>
            </div>
          </div>
        </header>

        <div className="live6-return-layout supplier-return-workspace supplier-return-layout grid min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <section className="supplier-return-editor-section btp-redesign-section flex min-h-0 flex-col overflow-visible rounded-2xl border">
            <div className="supplier-return-control-strip grid gap-3 border-b p-3 lg:grid-cols-[minmax(230px,0.85fr)_minmax(260px,1fr)_auto] lg:items-end">
              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                  Supplier
                </label>
                <SearchableSelect
                  value={supplierId}
                  options={supplierOptions}
                  placeholder="Pilih supplier"
                  onChange={(value) => {
                    setSupplierId(value);
                    setItems([
                      { product_id: "", stock_batch_id: "", qty: "", reason: "" },
                    ]);
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                  Catatan Umum
                </label>
                <input
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Contoh: barang rusak / salah kirim"
                  className="btp-redesign-input h-10 w-full rounded-xl border px-3 text-[11px] font-semibold outline-none transition"
                />
              </div>

              <button
                type="button"
                onClick={addItem}
                disabled={!supplierId || batchLoading}
                className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.08] px-3 text-[10px] font-black text-cyan-200 transition hover:bg-cyan-400/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={14} />
                Tambah Item
              </button>
            </div>

            {!supplierId ? (
              <div className="supplier-return-empty-state flex flex-col items-center justify-center p-4 text-center">
                <PackageSearch size={26} className="text-slate-700" />
                <p className="mt-3 text-sm font-black text-slate-400">
                  Pilih supplier dahulu
                </p>
                <p className="mt-1.5 max-w-md text-[11px] font-semibold leading-5 text-slate-600">
                  Setelah supplier dipilih, produk dan batch yang masih tersedia akan tampil di form retur.
                </p>
              </div>
            ) : batchLoading ? (
              <div className="grid gap-2 overflow-visible p-3">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-28 animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.025]"
                  />
                ))}
              </div>
            ) : (
              <div className="supplier-return-items-area min-h-0 space-y-2 overflow-visible p-3">
                {items.map((item, index) => {
                  const productBatches = getBatchesForProduct(item.product_id);
                  const selectedBatch = getSelectedBatch(item.stock_batch_id);
                  const batchOptions: SearchableOption[] = productBatches.map(
                    (batch) => ({
                      value: String(batch.id),
                      label: `Batch #${batch.id}`,
                      description: `Nota ${
                        batch.purchases?.supplier_invoice ||
                        batch.purchases?.invoice_number ||
                        "-"
                      }`,
                      meta: `${formatQuantity(batch.qty_remaining)} · ${formatRupiah(
                        batch.cost_price,
                      )}`,
                    }),
                  );
                  const qty = Number(item.qty || 0);
                  const maxQty = Number(selectedBatch?.qty_remaining || 0);
                  const itemTotal = qty * Number(selectedBatch?.cost_price || 0);
                  const qtyOverLimit = selectedBatch && qty > maxQty;

                  return (
                    <div
                      key={index}
                      className={cn(
                        "supplier-return-item-card rounded-xl border p-3 transition",
                        qtyOverLimit
                          ? "border-rose-400/35"
                          : "border-[rgb(var(--btp-border))] hover:border-white/[0.11]",
                      )}
                    >
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-200">
                            Item #{index + 1}
                          </p>
                          <p className="mt-0.5 truncate text-[9px] font-semibold text-slate-600">
                            {selectedBatch
                              ? `Modal ${formatRupiah(selectedBatch.cost_price)} · sisa ${formatQuantity(selectedBatch.qty_remaining)}`
                              : "Pilih produk dan batch asal."}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="number-display rounded-lg border border-rose-400/15 bg-rose-400/[0.055] px-2.5 py-1.5 text-[10px] font-black text-rose-200">
                            {formatRupiah(itemTotal)}
                          </span>

                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeItem(index)}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-400/20 bg-rose-400/[0.07] text-rose-300 transition hover:bg-rose-400/[0.12]"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="bqfo-proc-return-fields grid gap-2 xl:grid-cols-[minmax(190px,1.05fr)_minmax(185px,0.95fr)_96px_minmax(160px,0.85fr)] 2xl:grid-cols-[minmax(230px,1.2fr)_minmax(210px,1fr)_100px_minmax(180px,0.9fr)]">
                        <div>
                          <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                            Produk
                          </label>
                          <SearchableSelect
                            value={item.product_id}
                            options={productOptions}
                            placeholder="Pilih produk"
                            onChange={(value) => updateItem(index, "product_id", value)}
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                            Batch
                          </label>
                          <SearchableSelect
                            value={item.stock_batch_id}
                            options={batchOptions}
                            placeholder={item.product_id ? "Pilih batch" : "Pilih produk dulu"}
                            disabled={!item.product_id}
                            onChange={(value) =>
                              updateItem(index, "stock_batch_id", value)
                            }
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                            Qty
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.qty}
                            onChange={(event) =>
                              updateItem(
                                index,
                                "qty",
                                parseNumberInput(event.target.value),
                              )
                            }
                            placeholder="0"
                            className={cn(
                              "btp-redesign-input h-10 w-full rounded-xl border px-3 text-[11px] font-black outline-none transition",
                              qtyOverLimit
                                ? "border-rose-400/40"
                                : "border-[rgb(var(--btp-border))]",
                            )}
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">
                            Alasan Opsional
                          </label>
                          <input
                            value={item.reason}
                            onChange={(event) =>
                              updateItem(index, "reason", event.target.value)
                            }
                            placeholder="Opsional: rusak/cacat/salah kirim"
                            className="btp-redesign-input h-10 w-full rounded-xl border px-3 text-[11px] font-semibold outline-none transition"
                          />
                        </div>
                      </div>

                      {qtyOverLimit && (
                        <p className="mt-2 text-[10px] font-semibold text-rose-300">
                          Qty retur melebihi sisa batch {formatQuantity(maxQty)}.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <button type="button" className="studio-proc-summary-link" onClick={() => document.getElementById("studio-supplier-return-summary")?.scrollIntoView({ block: "start" })}>Ke ringkasan retur</button>
          <aside id="studio-supplier-return-summary" aria-label="Ringkasan retur supplier" className="live6-return-summary supplier-return-summary-column flex min-h-0 flex-col gap-3">
            <section className="supplier-return-summary-card btp-redesign-section rounded-2xl border p-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-slate-400 ring-1 ring-white/[0.07]">
                  <RotateCcw size={14} />
                </span>
                <div>
                  <p className="text-xs font-black text-slate-100">Ringkasan</p>
                  <p className="mt-0.5 text-[9px] font-semibold text-slate-600">
                    Cek sebelum simpan.
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-rose-400/18 bg-rose-400/[0.055] p-3">
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-rose-300">
                  Total Nilai Retur
                </p>
                <p className="number-display mt-1.5 text-xl font-black text-slate-100">
                  {formatRupiah(totalReturn)}
                </p>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.025] p-2.5">
                  <p className="text-[8px] font-black uppercase tracking-[0.12em] text-slate-600">
                    Item
                  </p>
                  <p className="mt-1 text-base font-black text-slate-100">
                    {items.length}
                  </p>
                </div>
                <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.025] p-2.5">
                  <p className="text-[8px] font-black uppercase tracking-[0.12em] text-slate-600">
                    Valid
                  </p>
                  <p className="mt-1 text-base font-black text-cyan-300">
                    {validItemsCount}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-2">
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={
                    loading ||
                    !supplierId ||
                    validItemsCount !== items.length ||
                    totalReturn <= 0
                  }
                  className="bqfo-proc-primary inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 text-[11px] font-black text-slate-950 transition hover:-translate-y-0.5 hover:bg-cyan-300 hover:shadow-[0_0_24px_rgba(34,211,238,0.14)] disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-40"
                >
                  <Save size={14} />
                  {loading ? "Menyimpan..." : "Simpan Retur"}
                </button>

                <button
                  type="button"
                  onClick={resetForm}
                  disabled={loading}
                  className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.035] px-4 text-[11px] font-black text-slate-300 transition hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={13} />
                  Reset
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-amber-400/15 bg-amber-400/[0.045] p-3 text-[10px] font-semibold leading-4 text-amber-100/90">
              Retur supplier langsung mengurangi stok batch asal. Alasan per item opsional; pakai catatan umum jika semua item memiliki alasan yang sama. Penyelesaian seperti potong nota, replacement, atau refund tetap sebaiknya dilakukan dari halaman detail retur.
            </section>

            <section className="rounded-2xl border border-[rgb(var(--btp-border))] bg-white/[0.025] p-3">
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-slate-400 ring-1 ring-white/[0.07]">
                  <Printer size={14} />
                </span>
                <div>
                  <p className="text-xs font-black text-slate-200">Cetak otomatis</p>
                  <p className="mt-1 text-[10px] font-semibold leading-4 text-slate-600">
                    Surat retur supplier akan dicetak setelah data berhasil dibuat.
                  </p>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </main>

      {printData && (
        <div
          className="supplier-return-print-paper"
          style={getPrintProfileCssVariables(printerProfile)}
        >
          <SupplierReturnPrint
            storeName={storeSetting.store_name}
          storeAddress={storeSetting.store_address}
          storePhone={storeSetting.store_phone}
          storeLogoUrl={resolvePrintLogoUrl(storeSetting.store_logo_url)}
          showLogo={printerProfile.show_logo !== false}
          logoSizeMm={getProfileLogoSizeMm(printerProfile)}
          returnNumber={printData.return_number || `SR-${printData.id}`}
          date={new Date(printData.created_at).toLocaleString("id-ID", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          supplierName={printData.suppliers?.supplier_name || "-"}
          notes={printData.notes || null}
            items={printData.supplier_return_items.map((item) => ({
              id: item.id,
              name: item.products?.name || "-",
              qty: Number(item.qty || 0),
              unit: getReturnUnitText(item),
              reason: item.reason || null,
            }))}
          />
        </div>
      )}
    </>
  );
}