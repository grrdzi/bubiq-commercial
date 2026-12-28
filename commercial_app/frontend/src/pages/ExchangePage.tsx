import "./studio-sales.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Banknote,
  Box,
  CalendarDays,
  Check,
  CircleAlert,
  ClipboardList,
  CreditCard,
  Minus,
  PackageCheck,
  Plus,
  ReceiptText,
  Repeat2,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserRound,
  WalletCards,
} from "lucide-react";

import axios from "axios";

import api from "../api/api";
import { sendProtectedMutation } from "../utils/mutationIdempotency";
import SearchableSelect from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./sales-operations-focus.css";
import QuarantineDispositionFields, {
  getStockDestination,
  requiresCustomerComplaint,
  type ItemConditionCode,
  type ReturnReasonCode,
} from "../components/QuarantineDispositionFields";

type SaleItem = {
  id: number;
  product_id: number;
  qty: number | string;
  unit_price: number | string;
  total_price: number | string;
  group_name?: string | null;
  parent_sale_item_id?: number | null;
  product_component_id?: number | null;
  item_role?: string | null;
  return_items?: {
    id?: number;
    qty: number | string;
    total?: number | string;
  }[];
  products?: {
    name?: string | null;
    sku?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
};

type ExchangeReturnRecord = {
  id: number;
  sale_item_id?: number | null;
  exchange_new_item_id?: number | null;
  product_id: number;
  qty: number | string;
  unit_price: number | string;
  total: number | string;
  products?: {
    name?: string | null;
    sku?: string | null;
  } | null;
};

type ExchangeNewRecord = {
  id: number;
  product_id: number;
  product_unit_id?: number | null;
  qty: number | string;
  unit_price: number | string;
  total: number | string;
  converted_qty?: number | string | null;
  parent_exchange_new_item_id?: number | null;
  product_component_id?: number | null;
  item_role?: string | null;
  products?: {
    name?: string | null;
    sku?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
};

type ExchangeTransactionRecord = {
  id: number;
  exchange_number?: string | null;
  created_at?: string | null;
  exchange_return_items: ExchangeReturnRecord[];
  exchange_new_items: ExchangeNewRecord[];
};

type SaleDetail = {
  id: number;
  customer_id?: number | string | null;
  invoice_number: string;
  sale_date?: string | null;
  customer_name?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  transaction_type?: string | null;
  grand_total?: number | string | null;
  remaining_amount?: number | string | null;
  sale_items: SaleItem[];
  exchange_transactions?: ExchangeTransactionRecord[];
};

type ProductUnit = {
  id: number;
  unit_name: string;
  selling_price?: number | string | null;
  conversion_qty?: number | string | null;
  is_sellable?: boolean | null;
};

type ProductComponentRelation = {
  id?: number;
  quantity?: number | string | null;
  default_on_sale?: boolean | null;
  optional_on_sale?: boolean | null;
  is_active?: boolean | null;
  component_product?: {
    id: number;
    sku?: string | null;
    name?: string | null;
    stock?: number | string | null;
    product_units?: ProductUnit[];
  } | null;
};

type Product = {
  id: number;
  sku: string;
  name: string;
  stock: number | string;
  selling_price: number | string;
  base_unit?: string | null;
  stock_display_unit?: string | null;
  item_type?: "STOCK" | "SERVICE" | string | null;
  track_stock?: boolean | null;
  allow_custom_price?: boolean | null;
  product_units?: ProductUnit[];
  parent_components?: ProductComponentRelation[];
};

type ReturnSourceType = "SALE_ITEM" | "EXCHANGE_NEW_ITEM";
type CashSource = "CASH_DRAWER" | "CASH_STORAGE";

type ReturnItem = {
  source_type: ReturnSourceType;
  source_id: number;
  sale_item_id: number | null;
  exchange_new_item_id: number | null;
  qty: string;
  exchange_price: string;
};

type ComponentDisplayItem = {
  id: number;
  name: string;
  sku: string;
  qty: number;
  unit_name: string;
};

type CurrentExchangeItem = {
  key: string;
  source_type: ReturnSourceType;
  source_id: number;
  sale_item_id: number | null;
  exchange_new_item_id: number | null;
  product_id: number;
  qty: number;
  unit_price: number;
  total_price: number;
  origin_label: string;
  products?: {
    name?: string | null;
    sku?: string | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
  component_items?: ComponentDisplayItem[];
};

type NewItem = {
  product_id: string;
  unit_name: string;
  qty: string;

  /** Harga efektif per unit untuk tampilan dan snapshot transaksi. */
  unit_price: string;

  /**
   * Total final baris yang menjadi sumber kebenaran. Nilai ini diperlukan
   * ketika qty bonus membuat total tidak dapat dibagi rata ke harga/unit
   * dengan dua angka desimal, misalnya Rp50.000 / 29 meter.
   */
  line_total?: string;

  /** Harga jual awal dari master produk, hanya untuk referensi/audit UI. */
  listed_unit_price: string;
};

type DifferenceType = "NONE" | "ADD" | "REFUND";
type ExchangeSettlementMode = "ADD_TO_DEBT" | "PAY_NOW";

const PAYMENT_METHODS = ["CASH", "TRANSFER", "QRIS", "DEBIT"] as const;
const REFUND_METHODS = ["CASH", "TRANSFER"] as const;

const CASH_SOURCE_OPTIONS: {
  value: CashSource;
  label: string;
  icon: "cash" | "storage";
}[] = [
  {
    value: "CASH_DRAWER",
    label: "Kas Laci",
    icon: "cash",
  },
  {
    value: "CASH_STORAGE",
    label: "Kas Simpanan",
    icon: "storage",
  },
];

const CASH_SOURCE_LABEL: Record<CashSource, string> = {
  CASH_DRAWER: "Kas Laci Hari Ini",
  CASH_STORAGE: "Kas Simpanan",
};

function isServiceProduct(product?: Product | null) {
  return Boolean(
    product &&
      (String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
        product.track_stock === false),
  );
}

function normalizeUnitName(value?: string | null) {
  return String(value || "").trim().toUpperCase();
}

function getSellableProductUnits(product?: Product | null) {
  const units = product?.product_units || [];
  const sellable = units.filter((unit) => unit.is_sellable !== false);
  return sellable.length > 0 ? sellable : units;
}

function getPreferredProductUnit(product?: Product | null) {
  if (!product) return null;

  const units = getSellableProductUnits(product);
  const preferredName = normalizeUnitName(
    product.stock_display_unit || product.base_unit,
  );
  const baseName = normalizeUnitName(product.base_unit);

  return (
    units.find((unit) => normalizeUnitName(unit.unit_name) === preferredName) ||
    units.find((unit) => normalizeUnitName(unit.unit_name) === baseName) ||
    units[0] ||
    null
  );
}

function getProductUnitAvailableQty(
  product?: Product | null,
  unitName?: string | null,
) {
  if (!product) return 0;
  if (isServiceProduct(product)) return 1;

  const unit = getSellableProductUnits(product).find(
    (candidate) =>
      normalizeUnitName(candidate.unit_name) === normalizeUnitName(unitName),
  ) || getPreferredProductUnit(product);
  const conversionQty = Number(unit?.conversion_qty || 0);

  if (!Number.isFinite(conversionQty) || conversionQty <= 0) return 0;

  return Math.max(
    Math.floor(Number(product.stock || 0) / conversionQty + Number.EPSILON),
    0,
  );
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

/**
 * Memformat digit untuk input nominal tanpa simbol mata uang.
 * Contoh: "2000000" menjadi "2.000.000".
 */
function formatNominalInput(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!digits) return "";

  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Membersihkan input menjadi digit mentah dan menghapus nol di depan.
 * Nilai kosong tetap dibiarkan kosong agar Backspace dapat digunakan.
 */
function normalizeNominalInput(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!digits) return "";

  return digits.replace(/^0+(?=\d)/, "");
}

function formatDate(value?: string | null) {
  if (!value) return "Tanggal tidak tersedia";

  const parsedDate = new Date(value);

  if (Number.isNaN(parsedDate.getTime())) {
    return "Tanggal tidak tersedia";
  }

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsedDate);
}

function getReturnedQty(item: SaleItem) {
  return (item.return_items || []).reduce(
    (sum, returnedItem) => sum + Number(returnedItem.qty || 0),
    0,
  );
}

function getReturnedValue(item: SaleItem) {
  return (item.return_items || []).reduce(
    (sum, returnedItem) => sum + Number(returnedItem.total || 0),
    0,
  );
}

function getExchangeReturnedQtyForSaleItem(
  saleItemId: number,
  exchangeReturns: ExchangeReturnRecord[],
) {
  return exchangeReturns
    .filter((returnItem) => Number(returnItem.sale_item_id) === saleItemId)
    .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);
}

function getExchangeReturnedValueForSaleItem(
  saleItemId: number,
  exchangeReturns: ExchangeReturnRecord[],
) {
  return exchangeReturns
    .filter((returnItem) => Number(returnItem.sale_item_id) === saleItemId)
    .reduce((sum, returnItem) => sum + Number(returnItem.total || 0), 0);
}

function getSaleItemPackageKey(item: SaleItem) {
  const groupName = String(item.group_name || "").trim();

  return groupName ? `GROUP:${groupName}` : `ITEM:${item.id}`;
}

type SaleItemValueMeta = {
  item: SaleItem;
  packageKey: string;
  remainingQty: number;
  remainingAllocatedValue: number;
};

/**
 * Untuk paket/bundle, nilai item aktif harus mengikuti nilai invoice final
 * setelah retur manual. Contoh:
 * Paket Rp1.550.000 dibagi mesin Rp1.096.923 + kabel Rp453.077.
 * Kabel diretur dengan refund manual Rp400.000.
 * Nilai aktif mesin untuk exchange harus Rp1.150.000, bukan Rp1.096.923.
 */
function getEffectiveSaleItemExchangeValues(
  sale: SaleDetail,
  exchangeReturns: ExchangeReturnRecord[],
) {
  const metaItems: SaleItemValueMeta[] = sale.sale_items
    .map((item) => {
      const normalReturnedQty = getReturnedQty(item);
      const exchangedQty = getExchangeReturnedQtyForSaleItem(
        item.id,
        exchangeReturns,
      );

      const remainingQty = Math.max(
        0,
        Number(item.qty || 0) - normalReturnedQty - exchangedQty,
      );

      const returnedValue =
        getReturnedValue(item) +
        getExchangeReturnedValueForSaleItem(item.id, exchangeReturns);

      const remainingAllocatedValue = Math.max(
        0,
        Number(item.total_price || 0) - returnedValue,
      );

      return {
        item,
        packageKey: getSaleItemPackageKey(item),
        remainingQty,
        remainingAllocatedValue,
      };
    })
    .filter((meta) => meta.remainingQty > 0);

  const valueMap = new Map<
    number,
    {
      remainingTotal: number;
      unitPrice: number;
    }
  >();

  metaItems.forEach((meta) => {
    const isPackageGroup = meta.packageKey.startsWith("GROUP:");

    if (!isPackageGroup) {
      const unitPrice =
        meta.remainingQty > 0
          ? meta.remainingAllocatedValue / meta.remainingQty
          : 0;

      valueMap.set(meta.item.id, {
        remainingTotal: meta.remainingAllocatedValue,
        unitPrice,
      });

      return;
    }

    const groupSaleItems = sale.sale_items.filter(
      (item) => getSaleItemPackageKey(item) === meta.packageKey,
    );

    const groupActiveMetas = metaItems.filter(
      (item) => item.packageKey === meta.packageKey,
    );

    const groupOriginalValue = groupSaleItems.reduce(
      (sum, item) => sum + Number(item.total_price || 0),
      0,
    );

    const groupReturnedValue = groupSaleItems.reduce(
      (sum, item) =>
        sum +
        getReturnedValue(item) +
        getExchangeReturnedValueForSaleItem(item.id, exchangeReturns),
      0,
    );

    const groupActiveValue = Math.max(
      0,
      groupOriginalValue - groupReturnedValue,
    );

    const groupActiveAllocatedValue = groupActiveMetas.reduce(
      (sum, item) => sum + Number(item.remainingAllocatedValue || 0),
      0,
    );

    const activeItemCount = Math.max(groupActiveMetas.length, 1);

    groupActiveMetas.forEach((activeMeta) => {
      if (valueMap.has(activeMeta.item.id)) return;

      const activeShare =
        groupActiveAllocatedValue > 0
          ? activeMeta.remainingAllocatedValue / groupActiveAllocatedValue
          : 1 / activeItemCount;

      const remainingTotal = groupActiveValue * activeShare;
      const unitPrice =
        activeMeta.remainingQty > 0
          ? remainingTotal / activeMeta.remainingQty
          : 0;

      valueMap.set(activeMeta.item.id, {
        remainingTotal,
        unitPrice,
      });
    });
  });

  return valueMap;
}


function isComponentSaleItem(item: SaleItem) {
  return (
    String(item.item_role || "").toUpperCase() === "COMPONENT" ||
    Number(item.parent_sale_item_id || 0) > 0
  );
}

function isComponentExchangeNewItem(item: ExchangeNewRecord) {
  return (
    String(item.item_role || "").toUpperCase() === "COMPONENT" ||
    Number(item.parent_exchange_new_item_id || 0) > 0
  );
}

function getSaleItemRemainingQty(
  item: SaleItem,
  exchangeReturns: ExchangeReturnRecord[],
) {
  return Math.max(
    0,
    Number(item.qty || 0) -
      getReturnedQty(item) -
      getExchangeReturnedQtyForSaleItem(item.id, exchangeReturns),
  );
}

function getActiveSaleComponents(
  parentSaleItemId: number,
  saleItems: SaleItem[],
  exchangeReturns: ExchangeReturnRecord[],
): ComponentDisplayItem[] {
  return saleItems
    .filter(
      (item) =>
        isComponentSaleItem(item) &&
        Number(item.parent_sale_item_id || 0) === parentSaleItemId,
    )
    .map((item) => ({
      id: item.id,
      name: item.products?.name || "Komponen",
      sku: item.products?.sku || "-",
      qty: getSaleItemRemainingQty(item, exchangeReturns),
      unit_name: item.product_units?.unit_name || "Unit",
    }))
    .filter((item) => item.qty > 0);
}

function getExchangeNewRemainingQty(
  item: ExchangeNewRecord,
  exchangeReturns: ExchangeReturnRecord[],
) {
  const exchangedAgainQty = exchangeReturns
    .filter(
      (returnItem) => Number(returnItem.exchange_new_item_id) === item.id,
    )
    .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

  return Math.max(0, Number(item.qty || 0) - exchangedAgainQty);
}

function getActiveExchangeNewComponents(
  parentExchangeNewItemId: number,
  exchangeNewItems: ExchangeNewRecord[],
  exchangeReturns: ExchangeReturnRecord[],
): ComponentDisplayItem[] {
  return exchangeNewItems
    .filter(
      (item) =>
        isComponentExchangeNewItem(item) &&
        Number(item.parent_exchange_new_item_id || 0) === parentExchangeNewItemId,
    )
    .map((item) => ({
      id: item.id,
      name: item.products?.name || "Komponen",
      sku: item.products?.sku || "-",
      qty: getExchangeNewRemainingQty(item, exchangeReturns),
      unit_name: item.product_units?.unit_name || "Unit",
    }))
    .filter((item) => item.qty > 0);
}

function getExchangeItemDisplayName(item: CurrentExchangeItem) {
  const baseName = item.products?.name || "Produk tanpa nama";
  const componentNames = (item.component_items || [])
    .map((component) => component.name)
    .filter(Boolean);

  if (componentNames.length === 0) return baseName;

  return `${baseName} + ${componentNames.join(" + ")}`;
}

function getCurrentExchangeItems(sale: SaleDetail | null) {
  if (!sale) return [] as CurrentExchangeItem[];

  const exchanges = [...(sale.exchange_transactions || [])].sort((a, b) => {
    const aTime = new Date(a.created_at || 0).getTime();
    const bTime = new Date(b.created_at || 0).getTime();

    if (aTime !== bTime) return aTime - bTime;
    return a.id - b.id;
  });

  const allExchangeReturns = exchanges.flatMap(
    (exchange) => exchange.exchange_return_items || [],
  );

  const effectiveSaleItemValues = getEffectiveSaleItemExchangeValues(
    sale,
    allExchangeReturns,
  );

  const originalItems: CurrentExchangeItem[] = sale.sale_items
    .filter((item) => !isComponentSaleItem(item))
    .map((item) => {
      const remainingQty = getSaleItemRemainingQty(item, allExchangeReturns);

      const effectiveValue = effectiveSaleItemValues.get(item.id);
      const unitPrice =
        effectiveValue?.unitPrice ?? Number(item.unit_price || 0);
      const totalPrice =
        effectiveValue?.remainingTotal ?? remainingQty * unitPrice;

      return {
        key: `SALE_ITEM:${item.id}`,
        source_type: "SALE_ITEM" as const,
        source_id: item.id,
        sale_item_id: item.id,
        exchange_new_item_id: null,
        product_id: item.product_id,
        qty: remainingQty,
        unit_price: unitPrice,
        total_price: totalPrice,
        origin_label: "Pembelian awal",
        products: item.products,
        product_units: item.product_units,
        component_items: getActiveSaleComponents(
          item.id,
          sale.sale_items,
          allExchangeReturns,
        ),
      };
    })
    .filter((item) => item.qty > 0);

  const replacementItems: CurrentExchangeItem[] = exchanges.flatMap(
    (exchange) =>
      (exchange.exchange_new_items || [])
        .filter((item) => !isComponentExchangeNewItem(item))
        .map((item) => {
          const remainingQty = getExchangeNewRemainingQty(item, allExchangeReturns);

          return {
            key: `EXCHANGE_NEW_ITEM:${item.id}`,
            source_type: "EXCHANGE_NEW_ITEM" as const,
            source_id: item.id,
            sale_item_id: null,
            exchange_new_item_id: item.id,
            product_id: item.product_id,
            qty: remainingQty,
            unit_price: Number(item.unit_price || 0),
            total_price: remainingQty * Number(item.unit_price || 0),
            origin_label:
              exchange.exchange_number || `Exchange #${exchange.id}`,
            products: item.products,
            product_units: item.product_units,
            component_items: getActiveExchangeNewComponents(
              item.id,
              exchange.exchange_new_items || [],
              allExchangeReturns,
            ),
          };
        })
        .filter((item) => item.qty > 0),
  );

  return [...originalItems, ...replacementItems];
}

function getProductUnitPrice(product: Product, unitName: string) {
  const selectedUnit = product.product_units?.find(
    (unit) => unit.unit_name === unitName,
  );

  return Number(selectedUnit?.selling_price ?? product.selling_price ?? 0);
}

function getAutomaticProductComponents(product?: Product | null) {
  return (product?.parent_components || [])
    .filter(
      (relation) =>
        relation.is_active !== false &&
        relation.default_on_sale === true &&
        Boolean(relation.component_product),
    )
    .map((relation) => ({
      id: relation.component_product?.id || 0,
      name: relation.component_product?.name || "Komponen",
      sku: relation.component_product?.sku || "-",
      stock: Number(relation.component_product?.stock || 0),
      qty: Math.max(Number(relation.quantity || 1), 1),
      unit_name:
        relation.component_product?.product_units?.[0]?.unit_name || "PCS",
    }))
    .filter((component) => component.id > 0);
}

function getAutomaticComponentSummary(product?: Product | null) {
  const components = getAutomaticProductComponents(product);

  if (components.length === 0) return "";

  return components
    .map((component) =>
      component.qty > 1
        ? `${component.name} x${component.qty}`
        : component.name,
    )
    .join(" + " );
}

/*
 * ExchangePage light mode visual cleanup v2:
 * - Root shell fixed.
 * - Decorative glow removed.
 * - Dark/gradient sections replaced with solid theme surfaces.
 *
 * ExchangePage transaction theme shell v1:
 * - Adds exchange-page-shell root class for CSS-only light/dark cleanup.
 * - Business logic unchanged.
 */
export default function ExchangePage() {
  const { saleId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  const [newItems, setNewItems] = useState<NewItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  const [paymentMethod, setPaymentMethod] = useState("");
  const [refundMethod, setRefundMethod] = useState("");
  const [refundCashSource, setRefundCashSource] =
    useState<CashSource>("CASH_DRAWER");
  const [exchangeSettlementMode, setExchangeSettlementMode] =
    useState<ExchangeSettlementMode>("PAY_NOW");
  /**
   * null = nominal mengikuti referensi otomatis.
   * string = digit mentah yang diketik owner, tanpa pemisah ribuan.
   * String kosong dipertahankan agar input dapat dikosongkan dengan Backspace.
   */
  const [manualDifferenceInput, setManualDifferenceInput] = useState<
    string | null
  >(null);
  const [notes, setNotes] = useState("");
  const [returnReasonCode, setReturnReasonCode] =
    useState<ReturnReasonCode>("TUKAR_TIPE_UPGRADE");
  const [conditionCode, setConditionCode] =
    useState<ItemConditionCode>("SALEABLE");
  const [customerComplaint, setCustomerComplaint] = useState("");
  const [quarantineLocation, setQuarantineLocation] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        setPageLoading(true);
        setLoadError("");

        const [saleRes, productRes] = await Promise.all([
          api.get(`/sales/${saleId}`),
          api.get("/products"),
        ]);

        if (!active) return;

        setSale(saleRes.data);
        setProducts(Array.isArray(productRes.data) ? productRes.data : []);
      } catch (error) {
        console.error(error);

        if (!active) return;

        setLoadError("Data transaksi tukar barang gagal dimuat.");
      } finally {
        if (active) {
          setPageLoading(false);
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [saleId]);

  const availableSaleItems = useMemo(
    () => getCurrentExchangeItems(sale),
    [sale],
  );

  const filteredProducts = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();

    return products
      .filter((product) => {
        if (!keyword) return true;

        return (
          product.name.toLowerCase().includes(keyword) ||
          product.sku?.toLowerCase().includes(keyword)
        );
      })
      .slice(0, 6);
  }, [products, searchTerm]);

  const oldTotal = useMemo(() => {
    return returnItems.reduce((sum, item) => {
      return sum + Number(item.qty || 0) * Number(item.exchange_price || 0);
    }, 0);
  }, [returnItems]);

  const getNewItemLineTotal = (item: NewItem) => {
    const explicitLineTotal = String(item.line_total ?? "").trim();

    if (explicitLineTotal !== "") {
      return Number(explicitLineTotal || 0);
    }

    return Number(item.qty || 0) * Number(item.unit_price || 0);
  };

  const newTotal = useMemo(() => {
    return newItems.reduce(
      (sum, item) => sum + getNewItemLineTotal(item),
      0,
    );
  }, [newItems]);

  const listedNewTotal = useMemo(() => {
    return newItems.reduce(
      (sum, item) =>
        sum +
        Number(item.qty || 0) *
          Number(item.listed_unit_price || item.unit_price || 0),
      0,
    );
  }, [newItems]);

  /**
   * Selisih otomatis harus mengikuti harga FINAL item pengganti yang sedang
   * dipakai owner, bukan harga katalog/default. Dengan begitu perubahan
   * manual unit_price langsung mengubah tambah bayar/refund.
   *
   * listedNewTotal tetap dipakai hanya sebagai referensi harga normal untuk
   * menampilkan penyesuaian harga owner.
   */
  const suggestedDifference = newTotal - oldTotal;

  const suggestedDifferenceType: DifferenceType =
    returnItems.length === 0 || newItems.length === 0
      ? "NONE"
      : suggestedDifference > 0
        ? "ADD"
        : suggestedDifference < 0
          ? "REFUND"
          : "NONE";

  /**
   * Secara default nominal langsung mengikuti selisih otomatis. Owner dapat
   * menggantinya menjadi nol untuk memberikan sebagian qty sebagai bonus.
   */
  const differenceValue =
    manualDifferenceInput === null
      ? Math.abs(suggestedDifference)
      : Number(manualDifferenceInput || 0);

  const differenceInputValue =
    manualDifferenceInput === null
      ? formatNominalInput(String(Math.abs(suggestedDifference)))
      : formatNominalInput(manualDifferenceInput);

  const isUsingAutomaticDifference = manualDifferenceInput === null;
  const hasManualDifferenceValue =
    manualDifferenceInput === null || manualDifferenceInput.trim() !== "";

  const finalDifference =
    manualDifferenceInput === null
      ? suggestedDifference
      : suggestedDifferenceType === "ADD"
        ? Math.abs(differenceValue)
        : suggestedDifferenceType === "REFUND"
          ? -Math.abs(differenceValue)
          : 0;

  const differenceType: DifferenceType =
    finalDifference > 0
      ? "ADD"
      : finalDifference < 0
        ? "REFUND"
        : "NONE";

  const differenceInputDisabled =
    returnItems.length === 0 ||
    newItems.length === 0 ||
    suggestedDifferenceType === "NONE";

  const difference = finalDifference;

  /** Total barang pengganti yang harus tersimpan setelah keputusan owner. */
  const targetNewTotal = Math.max(oldTotal + finalDifference, 0);

  /** Diskon/penyesuaian owner dibanding harga jual normal produk. */
  const ownerPriceAdjustment = targetNewTotal - listedNewTotal;

  const replacementPriceApplied =
    newItems.length > 0 && Math.abs(newTotal - targetNewTotal) <= 0.01;

  const isDebtLikeSale =
    sale?.payment_status === "DEBT" ||
    sale?.payment_status === "PARTIAL" ||
    Number(sale?.remaining_amount || 0) > 0;

  const isRegisteredCustomer = Boolean(Number(sale?.customer_id || 0));

  const saleGrandTotal = useMemo(() => {
    const directGrandTotal = Number(sale?.grand_total || 0);

    if (directGrandTotal > 0) {
      return directGrandTotal;
    }

    return (sale?.sale_items || []).reduce(
      (sum, item) => sum + Number(item.total_price || 0),
      0,
    );
  }, [sale]);

  const validNewItems = useMemo(
    () => newItems.filter((item) => item.product_id && Number(item.qty) > 0),
    [newItems],
  );

  const differenceValueValid =
    hasManualDifferenceValue &&
    (differenceType === "NONE" || differenceValue > 0);

  const settlementValid =
    differenceType !== "ADD" ||
    (exchangeSettlementMode === "ADD_TO_DEBT"
      ? isRegisteredCustomer
      : Boolean(paymentMethod));

  const refundValid =
    differenceType !== "REFUND" || isDebtLikeSale || Boolean(refundMethod);
  const stockDestination = getStockDestination({
    reasonCode: returnReasonCode,
    conditionCode,
  });
  const complaintRequired = requiresCustomerComplaint({
    reasonCode: returnReasonCode,
    conditionCode,
  });

  const isReady =
    returnItems.length > 0 &&
    validNewItems.length > 0 &&
    differenceValueValid &&
    settlementValid &&
    refundValid &&
    replacementPriceApplied &&
    (!complaintRequired || Boolean(customerComplaint.trim()));

  const toggleReturnItem = (currentItem: CurrentExchangeItem) => {
    setReturnItems((currentItems) => {
      const exists = currentItems.some(
        (item) =>
          item.source_type === currentItem.source_type &&
          item.source_id === currentItem.source_id,
      );

      if (exists) {
        return currentItems.filter(
          (item) =>
            !(
              item.source_type === currentItem.source_type &&
              item.source_id === currentItem.source_id
            ),
        );
      }

      return [
        ...currentItems,
        {
          source_type: currentItem.source_type,
          source_id: currentItem.source_id,
          sale_item_id: currentItem.sale_item_id,
          exchange_new_item_id: currentItem.exchange_new_item_id,
          qty: String(currentItem.qty),
          exchange_price: String(currentItem.unit_price),
        },
      ];
    });
  };

  const updateReturnQty = (
    sourceType: ReturnSourceType,
    sourceId: number,
    qty: string,
  ) => {
    const currentItem = availableSaleItems.find(
      (item) => item.source_type === sourceType && item.source_id === sourceId,
    );
    const maximumQty = currentItem?.qty || 1;
    const normalizedQty = Math.min(maximumQty, Math.max(1, Number(qty || 1)));

    setReturnItems((currentItems) =>
      currentItems.map((item) =>
        item.source_type === sourceType && item.source_id === sourceId
          ? { ...item, qty: String(normalizedQty) }
          : item,
      ),
    );
  };

  const updateReturnExchangePrice = (
    sourceType: ReturnSourceType,
    sourceId: number,
    exchangePrice: string,
  ) => {
    setReturnItems((currentItems) =>
      currentItems.map((item) =>
        item.source_type === sourceType && item.source_id === sourceId
          ? {
              ...item,
              exchange_price: exchangePrice,
            }
          : item,
      ),
    );
  };

  const updateNewItem = (
    index: number,
    field: keyof NewItem,
    value: string,
  ) => {
    setNewItems((currentItems) =>
      currentItems.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        if (field === "product_id") {
          const product = products.find(
            (productItem) => productItem.id === Number(value),
          );

          const defaultUnit = getPreferredProductUnit(product);
          const defaultUnitName = defaultUnit?.unit_name || "Unit";
          const defaultPrice =
            defaultUnit?.selling_price || product?.selling_price || 0;

          return {
            ...item,
            product_id: value,
            unit_name: defaultUnitName,
            unit_price: String(defaultPrice),
            line_total: "",
            listed_unit_price: String(defaultPrice),
          };
        }

        return {
          ...item,
          [field]: value,
          ...(field === "qty" || field === "unit_price"
            ? { line_total: "" }
            : {}),
        };
      }),
    );
  };

  const updateNewItemUnit = (
    index: number,
    product: Product,
    unit: ProductUnit,
  ) => {
    setNewItems((currentItems) =>
      currentItems.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              unit_name: unit.unit_name,
              qty: String(
                Math.min(
                  Math.max(getProductUnitAvailableQty(product, unit.unit_name), 1),
                  Math.max(Number(item.qty || 1), 1),
                ),
              ),
              unit_price: String(
                unit.selling_price ?? product.selling_price ?? 0,
              ),
              line_total: "",
              listed_unit_price: String(
                unit.selling_price ?? product.selling_price ?? 0,
              ),
            }
          : item,
      ),
    );
  };

  const updateNewItemQty = (index: number, qty: number) => {
    const currentItem = newItems[index];
    const product = products.find(
      (productItem) => productItem.id === Number(currentItem?.product_id),
    );
    const maximumQty = Math.max(
      getProductUnitAvailableQty(product, currentItem?.unit_name),
      1,
    );

    updateNewItem(index, "qty", String(Math.min(maximumQty, Math.max(1, qty))));
  };

  const removeNewItem = (index: number) => {
    setNewItems((currentItems) =>
      currentItems.filter((_, itemIndex) => itemIndex !== index),
    );
  };

  const addReplacementProduct = (product: Product) => {
    setNewItems((currentItems) => {
      const existingIndex = currentItems.findIndex(
        (item) => Number(item.product_id) === product.id,
      );

      if (existingIndex >= 0) {
        return currentItems.map((item, itemIndex) => {
          if (itemIndex !== existingIndex) return item;

          return {
            ...item,
            qty: isServiceProduct(product)
              ? "1"
              : String(
                  Math.min(
                    Math.max(
                      getProductUnitAvailableQty(product, item.unit_name),
                      1,
                    ),
                    Number(item.qty || 0) + 1,
                  ),
                ),
            line_total: "",
          };
        });
      }

      const defaultUnit = getPreferredProductUnit(product);

      return [
        ...currentItems,
        {
          product_id: String(product.id),
          unit_name: defaultUnit?.unit_name || "Unit",
          qty: "1",
          unit_price: String(
            defaultUnit?.selling_price || product.selling_price || 0,
          ),
          line_total: "",
          listed_unit_price: String(
            defaultUnit?.selling_price || product.selling_price || 0,
          ),
        },
      ];
    });
  };

  const applyFinalDifferenceToReplacementPrices = () => {
    if (returnItems.length === 0) {
      toast.warning(
        "Barang lama belum dipilih",
        "Pilih barang yang ditukar terlebih dahulu.",
      );
      return;
    }

    if (newItems.length === 0) {
      toast.warning(
        "Barang pengganti belum dipilih",
        "Tambahkan barang pengganti terlebih dahulu.",
      );
      return;
    }

    if (targetNewTotal < 0) {
      toast.warning(
        "Nilai harga final tidak valid",
        "Refund tidak boleh melebihi nilai barang lama.",
      );
      return;
    }

    const allocationBase = newItems.reduce((sum, item) => {
      const qty = Math.max(1, Number(item.qty || 1));
      const listedUnitPrice = Number(
        item.listed_unit_price || item.unit_price || 0,
      );

      return sum + qty * listedUnitPrice;
    }, 0);

    if (allocationBase <= 0) {
      toast.warning(
        "Harga barang pengganti tidak valid",
        "Pastikan harga barang pengganti lebih dari nol.",
      );
      return;
    }

    // Hitung array baru terlebih dahulu, lalu set state satu kali.
    // Ini menghindari nilai menjadi 0 ketika updater dijalankan dua kali
    // oleh React Strict Mode pada environment development.
    let remainingTarget = targetNewTotal;

    const adjustedItems = newItems.map((item, index) => {
      const qty = Math.max(1, Number(item.qty || 1));
      const listedUnitPrice = Number(
        item.listed_unit_price || item.unit_price || 0,
      );
      const listedLineTotal = qty * listedUnitPrice;
      const isLastItem = index === newItems.length - 1;

      const allocatedLineTotal = isLastItem
        ? Math.max(remainingTarget, 0)
        : Math.max(
            Math.round(targetNewTotal * (listedLineTotal / allocationBase)),
            0,
          );

      remainingTarget = Math.max(remainingTarget - allocatedLineTotal, 0);

      const exactLineTotal =
        Math.round(allocatedLineTotal * 100) / 100;

      return {
        ...item,
        unit_price: String(
          Math.round((exactLineTotal / qty) * 100) / 100,
        ),
        line_total: String(exactLineTotal),
      };
    });

    setNewItems(adjustedItems);
  };

  const handleSubmit = async () => {
    if (returnItems.length === 0) {
      toast.warning("Barang lama belum dipilih", "Pilih barang yang ditukar.");
      return;
    }

    if (validNewItems.length === 0) {
      toast.warning("Barang pengganti belum dipilih", "Pilih barang baru.");
      return;
    }

    if (manualDifferenceInput !== null && manualDifferenceInput.trim() === "") {
      toast.warning(
        "Nominal selisih belum lengkap",
        "Isi 0 jika tidak ada tambah bayar atau refund.",
      );
      return;
    }

    if (differenceType !== "NONE" && differenceValue <= 0) {
      toast.warning(
        "Nominal selisih wajib diisi",
        differenceType === "ADD"
          ? "Masukkan nominal tambah bayar."
          : "Masukkan nominal refund.",
      );
      return;
    }

    if (
      difference > 0 &&
      exchangeSettlementMode === "ADD_TO_DEBT" &&
      !isRegisteredCustomer
    ) {
      toast.warning(
        "Customer umum wajib melunasi kekurangan",
        "Pilih Bayar sekarang dan masukkan metode pembayaran tambahan.",
      );
      return;
    }

    if (
      difference > 0 &&
      exchangeSettlementMode === "PAY_NOW" &&
      !paymentMethod
    ) {
      toast.warning(
        "Metode pembayaran wajib dipilih",
        "Customer perlu tambah bayar.",
      );
      return;
    }

    if (difference < 0 && !isDebtLikeSale && !refundMethod) {
      toast.warning(
        "Metode refund wajib dipilih",
        "Toko perlu mengembalikan uang.",
      );
      return;
    }

    if (complaintRequired && !customerComplaint.trim()) {
      toast.warning(
        "Keluhan customer wajib diisi",
        "Jelaskan masalah barang sebelum barang masuk stok karantina.",
      );
      return;
    }

    if (!replacementPriceApplied) {
      toast.warning(
        "Harga pengganti belum disesuaikan",
        "Klik Terapkan ke Harga Pengganti agar total item sama dengan selisih final owner.",
      );
      return;
    }

    const refundSourceLabel =
      difference < 0 && refundMethod === "CASH"
        ? ` Refund cash dari ${CASH_SOURCE_LABEL[refundCashSource]}.`
        : "";

    const confirmed = await confirm({
      title: "Simpan Tukar Barang?",
      message: `Harga final barang pengganti ${formatRupiah(
        targetNewTotal,
      )}, dengan selisih owner ${formatRupiah(Math.abs(finalDifference))}. Barang lama masuk ${stockDestination === "QUARANTINE" ? "Stok Karantina" : "Stok Jual"}.${refundSourceLabel}`,
      confirmText: "Simpan",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setLoading(true);

      await sendProtectedMutation(api, "POST", "/exchanges", {
        sale_id: Number(saleId),
        return_items: returnItems.map((item) => ({
          source_type: item.source_type,
          source_id: item.source_id,
          sale_item_id: item.sale_item_id,
          exchange_new_item_id: item.exchange_new_item_id,
          qty: Number(item.qty),
          exchange_price: Number(item.exchange_price || 0),
          stock_destination: stockDestination,
          return_reason_code: returnReasonCode,
          condition_code: conditionCode,
          customer_complaint: customerComplaint.trim() || null,
          location_note:
            stockDestination === "QUARANTINE"
              ? quarantineLocation.trim() || null
              : null,
          reason_note: notes.trim() || null,
        })),
        new_items: validNewItems.map((item) => ({
          product_id: Number(item.product_id),
          unit_name: item.unit_name,
          qty: Number(item.qty),
          unit_price: Number(item.unit_price),
          line_total: getNewItemLineTotal(item),
        })),
        payment_method:
          difference > 0 && exchangeSettlementMode === "PAY_NOW"
            ? paymentMethod
            : null,
        exchange_settlement_mode: exchangeSettlementMode,
        pricing_mode: "MANUAL",
        suggested_difference: suggestedDifference,
        manual_difference: finalDifference,
        refund_method: difference < 0 && !isDebtLikeSale ? refundMethod : null,
        cash_source:
          difference < 0 && !isDebtLikeSale && refundMethod === "CASH"
            ? refundCashSource
            : null,
        notes,
      });

      toast.success(
        "Tukar barang berhasil",
        stockDestination === "QUARANTINE"
          ? "Barang lama masuk karantina; barang pengganti dan kas sudah diperbarui."
          : "Barang lama kembali ke stok jual; barang pengganti dan kas sudah diperbarui.",
      );

      navigate(`/sales/${saleId}`);
    } catch (error: unknown) {
      console.error(error);

      const errorMessage = axios.isAxiosError<{
        message?: string;
        error?: string;
      }>(error)
        ? error.response?.data?.message ||
          error.response?.data?.error
        : error instanceof Error
          ? error.message
          : null;

      toast.error(
        "Gagal tukar barang",
        errorMessage || "Periksa data dan coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  };

  if (pageLoading) {
    return (
      <main className="exchange-page-shell relative min-h-[55vh]">
        <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-white/[0.07] bg-white/[0.025]">
          <div className="text-center">
            <div className="mx-auto flex h-10 w-12 animate-pulse items-center justify-center rounded-2xl bg-blue-500/10 text-blue-300">
              <Repeat2 className="h-5 w-5" />
            </div>
            <p className="mt-4 text-sm font-bold text-[rgb(var(--btp-text-muted))]">
              Memuat transaksi tukar barang...
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (!sale || loadError) {
    return (
      <main className="exchange-page-shell relative min-h-[70vh] p-4 lg:p-4">
        <div className="mx-auto flex min-h-[420px] max-w-[1560px] items-center justify-center rounded-2xl border border-red-400/15 bg-red-500/[0.04] px-6 text-center">
          <div>
            <CircleAlert className="mx-auto h-7 w-7 text-red-300" />
            <p className="mt-3 text-sm font-black text-red-200">
              {loadError || "Transaksi tidak ditemukan."}
            </p>
            <button
              type="button"
              onClick={() => navigate(`/sales/${saleId}`)}
              className="mt-5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.08] hover:text-[rgb(var(--btp-text))]"
            >
              Kembali ke detail transaksi
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="studio-sales bqfo-sales bqfo-sales-exchange exchange-page-shell relative w-full max-w-none space-y-3 overflow-visible">

      <div className="relative space-y-3">
        <header className="bqfo-sales-hero flex flex-col gap-3 border-b border-white/[0.07] pb-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/sales/${saleId}`)}
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/[0.035] text-[rgb(var(--btp-text-muted))] transition hover:border-white/20 hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-2xl">
                  Tukar Barang
                </h1>


              </div>

              <p className="text-sm font-medium text-[rgb(var(--btp-text-soft))]">
                Pilih barang dari nota lama dan tentukan barang penggantinya.
              </p>
            </div>
          </div>

          <div className="flex w-fit items-center gap-2 rounded-2xl border border-emerald-400/15 bg-emerald-500/[0.07] px-3 py-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/70">
                Akses transaksi
              </p>
              <p className="text-xs font-bold text-emerald-200">
                Owner verified
              </p>
            </div>
          </div>
        </header>

        <section className="exchange-solid-section overflow-hidden rounded-2xl border p-2 shadow-2xl shadow-black/10">
          <div className="live-sales-progress bqfo-sales-flow grid gap-2 md:grid-cols-3">
            <ProgressStep
              number="01"
              title="Barang Lama"
              subtitle="Pilih dari nota"
              active={returnItems.length === 0}
              done={returnItems.length > 0}
            />
            <ProgressStep
              number="02"
              title="Barang / Jasa Pengganti"
              subtitle="Tambahkan produk atau jasa baru"
              active={returnItems.length > 0 && newItems.length === 0}
              done={newItems.length > 0}
            />
            <ProgressStep
              number="03"
              title="Penyelesaian"
              subtitle="Atur selisih transaksi"
              active={returnItems.length > 0 && newItems.length > 0}
              done={false}
            />
          </div>
        </section>

        <section className="exchange-solid-section overflow-hidden rounded-2xl border p-4 shadow-2xl shadow-black/15 lg:p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded-2xl border border-blue-400/20 bg-blue-500/10 text-blue-300">
                <ReceiptText className="h-5 w-5" />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="number-display text-base font-black tracking-tight text-[rgb(var(--btp-text))]">
                    {sale.invoice_number}
                  </p>

                  <span className="rounded-full border border-emerald-400/15 bg-emerald-500/[0.08] px-2 py-1 text-[10px] font-extrabold text-emerald-300">
                    Transaksi ditemukan
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                  <span className="number-display inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {formatDate(sale.sale_date)}
                  </span>

                  <span className="inline-flex items-center gap-1.5">
                    <UserRound className="h-3.5 w-3.5" />
                    {sale.customer_name || "Umum"}
                  </span>

                  <span className="inline-flex items-center gap-1.5">
                    <WalletCards className="h-3.5 w-3.5" />
                    {sale.payment_method ||
                      sale.transaction_type ||
                      sale.payment_status ||
                      "-"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-black/10 px-4 py-3 xl:min-w-[260px]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Total nota lama
                </p>
                <p className="number-display mt-1 text-lg font-black tracking-tight text-[rgb(var(--btp-text))]">
                  {formatRupiah(saleGrandTotal)}
                </p>
              </div>

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.04] text-[rgb(var(--btp-text-muted))]">
                <Banknote className="h-5 w-5" />
              </div>
            </div>
          </div>
        </section>

        <div className="live-sales-form bqfo-sales-form-layout grid items-start gap-3">
          <div className="min-w-0 space-y-3">
            <section className="exchange-solid-section overflow-hidden rounded-2xl border shadow-2xl shadow-black/10">
              <div className="flex flex-col gap-3 border-b border-white/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between lg:p-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300">
                    <PackageCheck className="h-4 w-4" />
                  </div>

                  <div>
                    <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                      Barang Aktif Saat Ini
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                      Pilih barang terbaru yang saat ini dimiliki customer.
                    </p>
                  </div>
                </div>

                <div className="number-display inline-flex w-fit items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.035] px-3 py-1.5 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                  <span className="number-display text-[rgb(var(--btp-text))]">
                    {returnItems.length}
                  </span>
                  dari {availableSaleItems.length} barang aktif dipilih
                </div>
              </div>

              <div className="space-y-3 p-4 lg:p-4">
                {availableSaleItems.length === 0 ? (
                  <EmptyState
                    icon={<PackageCheck className="h-5 w-5" />}
                    title="Tidak ada item yang dapat ditukar"
                    description="Tidak ada barang aktif yang tersisa untuk diproses exchange."
                  />
                ) : (
                  availableSaleItems.map((item) => {
                    const selectedItem = returnItems.find(
                      (returnItem) =>
                        returnItem.source_type === item.source_type &&
                        returnItem.source_id === item.source_id,
                    );
                    const isSelected = Boolean(selectedItem);
                    const remainingQty = item.qty;

                    return (
                      <article
                        key={item.key}
                        className={`bqfo-sales-selection overflow-hidden rounded-2xl border transition-all duration-200 ${
                          isSelected
                            ? "border-blue-400/30 bg-blue-500/[0.055] shadow-[0_0_30px_rgba(59,130,246,0.08)]"
                            : "border-white/[0.07] bg-white/[0.022] hover:border-white/[0.14] hover:bg-white/[0.04]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleReturnItem(item)}
                          className="flex w-full cursor-pointer items-center gap-3 p-4 text-left sm:gap-3"
                        >
                          <div
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                              isSelected
                                ? "border-blue-500 bg-blue-500 text-[rgb(var(--btp-text))]"
                                : "border-white/20 bg-white/[0.03] text-transparent"
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </div>

                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035]">
                            <Box className="h-4 w-4 text-[rgb(var(--btp-text-soft))]" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <p className="truncate text-[12px] font-extrabold text-[rgb(var(--btp-text))] sm:text-[13px]">
                                {getExchangeItemDisplayName(item)}
                              </p>

                              <span className="rounded-md border border-white/[0.07] bg-white/[0.035] px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                {item.origin_label}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                              <span>{item.products?.sku || "Tanpa SKU"}</span>
                              <span className="h-1 w-1 rounded-full bg-slate-700" />
                              <span className="number-display">
                                Tersedia {remainingQty}{" "}
                                {item.product_units?.unit_name || "Unit"}
                              </span>
                              <span className="h-1 w-1 rounded-full bg-slate-700" />
                              <span className="number-display">
                                {formatRupiah(Number(item.unit_price || 0))}
                              </span>
                              {Number(item.component_items?.length || 0) > 0 && (
                                <>
                                  <span className="h-1 w-1 rounded-full bg-slate-700" />
                                  <span>
                                    Komponen otomatis: {item.component_items
                                      ?.map((component) => component.name)
                                      .join(" + ")}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="hidden text-right sm:block">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                              Nilai tersedia
                            </p>
                            <p className="number-display mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
                              {formatRupiah(Number(item.total_price || 0))}
                            </p>
                          </div>
                        </button>

                        {selectedItem && (
                          <div className="border-t border-blue-400/10 bg-black/10 p-4">
                            <div className="bqfo-sales-entry-fields grid gap-3 lg:grid-cols-[170px_minmax(0,1fr)_auto] lg:items-end">
                              <div>
                                <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                  Jumlah ditukar
                                </label>

                                <div className="flex h-11 items-center rounded-xl border border-white/[0.09] bg-white/[0.035] p-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateReturnQty(
                                        item.source_type,
                                        item.source_id,
                                        String(
                                          Number(selectedItem.qty || 1) - 1,
                                        ),
                                      )
                                    }
                                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>

                                  <span className="number-display flex-1 text-center text-sm font-black text-[rgb(var(--btp-text))]">
                                    {selectedItem.qty}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateReturnQty(
                                        item.source_type,
                                        item.source_id,
                                        String(
                                          Number(selectedItem.qty || 1) + 1,
                                        ),
                                      )
                                    }
                                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div>
                                <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                  Nilai tukar per item
                                </label>

                                <div className="relative">
                                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                                    Rp
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={selectedItem.exchange_price}
                                    onChange={(event) =>
                                      updateReturnExchangePrice(
                                        item.source_type,
                                        item.source_id,
                                        event.target.value,
                                      )
                                    }
                                    className="number-display h-11 w-full rounded-xl border border-white/[0.09] bg-white/[0.035] !pl-11 pr-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none transition focus:border-blue-400/40 focus:ring-4 focus:ring-blue-500/[0.06]"
                                  />
                                </div>
                              </div>

                              <div className="min-w-[150px] lg:text-right">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                  Subtotal tukar
                                </p>
                                <p className="number-display mt-1.5 text-sm font-black text-amber-300">
                                  {formatRupiah(
                                    Number(selectedItem.qty || 0) *
                                      Number(selectedItem.exchange_price || 0),
                                  )}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>

            <div className="flex items-center gap-3 px-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/10 to-white/10" />
              <div className="flex items-center gap-2 rounded-full border border-blue-400/15 bg-blue-500/[0.08] px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-blue-300">
                <Repeat2 className="h-3.5 w-3.5" />
                Diganti dengan
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
              <div className="h-px flex-1 bg-gradient-to-r from-white/10 via-white/10 to-transparent" />
            </div>

            <section className="exchange-solid-section overflow-hidden rounded-2xl border shadow-2xl shadow-black/10">
              <div className="border-b border-white/[0.07] p-4 lg:p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-300">
                      <ShoppingBag className="h-4 w-4" />
                    </div>

                    <div>
                      <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                        Barang / Jasa Pengganti
                      </h2>
                      <p className="mt-0.5 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                        Cari produk atau jasa yang akan diberikan. Komponen bawaan produk fisik tetap ikut otomatis sebagai Rp0.
                      </p>
                    </div>
                  </div>

                  <div className="relative w-full lg:max-w-[370px]">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                    <input
                      value={searchTerm}
                      onChange={(event) => setSearchTerm(event.target.value)}
                      placeholder="Cari nama produk atau SKU..."
                      className="h-11 w-full rounded-xl border border-white/[0.09] bg-white/[0.035] !pl-11 pr-4 text-sm font-medium text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-blue-400/40 focus:ring-4 focus:ring-blue-500/[0.06]"
                    />
                  </div>
                </div>

                <div className="bqfo-sales-product-grid mt-4 grid gap-2 md:grid-cols-2">
                  {filteredProducts.map((product) => {
                    const isAdded = newItems.some(
                      (item) => Number(item.product_id) === product.id,
                    );
                    const automaticComponentSummary =
                      getAutomaticComponentSummary(product);

                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => addReplacementProduct(product)}
                        disabled={!isServiceProduct(product) && Number(product.stock || 0) <= 0}
                        className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.022] p-3 text-left transition hover:-translate-y-0.5 hover:border-blue-400/20 hover:bg-blue-500/[0.045] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035]">
                          <Box className="h-4 w-4 text-[rgb(var(--btp-text-soft))] transition group-hover:text-blue-300" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-extrabold text-[rgb(var(--btp-text))]">
                            {product.name}
                          </p>
                          <p className="number-display mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                            {isServiceProduct(product)
                              ? "Jasa / Non-Stok"
                              : `Stok ${product.stock}`} ·{" "}
                            {formatRupiah(Number(product.selling_price || 0))}
                          </p>

                          {automaticComponentSummary && (
                            <p className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-cyan-400/20 bg-cyan-500/[0.08] px-2 py-1 text-[9px] font-black text-cyan-300">
                              <span className="truncate">
                                + {automaticComponentSummary} otomatis Rp0
                              </span>
                            </p>
                          )}
                        </div>

                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                            isAdded
                              ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-300"
                              : "border-white/[0.08] bg-white/[0.025] text-[rgb(var(--btp-text-soft))] group-hover:border-blue-400/20 group-hover:text-blue-300"
                          }`}
                        >
                          {isAdded ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 lg:p-4">
                {newItems.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBag className="h-5 w-5" />}
                    title="Belum ada item pengganti"
                    description="Gunakan kolom pencarian di atas untuk menambahkan produk atau jasa."
                  />
                ) : (
                  <div className="space-y-3">
                    {newItems.map((item, index) => {
                      const product = products.find(
                        (productItem) =>
                          productItem.id === Number(item.product_id),
                      );

                      if (!product) return null;

                      const automaticComponents =
                        getAutomaticProductComponents(product);

                      return (
                        <article
                          key={`${item.product_id}-${index}`}
                          className="bqfo-sales-replacement rounded-2xl border border-white/[0.07] bg-white/[0.022] p-4"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035]">
                              <Box className="h-4 w-4 text-cyan-300" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-extrabold text-[rgb(var(--btp-text))]">
                                {product.name}
                              </p>
                              <p className="number-display mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                                {product.sku || "Tanpa SKU"} ·{" "}
                                {isServiceProduct(product)
                                  ? "Jasa / Non-Stok"
                                  : `Stok ${product.stock} ${item.unit_name}`}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => removeNewItem(index)}
                              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-red-500/10 hover:text-red-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          {automaticComponents.length > 0 && (
                            <div className="mt-3 rounded-2xl border border-cyan-400/15 bg-cyan-500/[0.055] p-3">
                              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-cyan-300">
                                Komponen otomatis ikut diberikan Rp0
                              </p>
                              <div className="mt-2 space-y-1.5">
                                {automaticComponents.map((component) => (
                                  <div
                                    key={component.id}
                                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate text-[11px] font-extrabold text-[rgb(var(--btp-text))]">
                                        + {component.name}
                                      </p>
                                      <p className="number-display mt-0.5 text-[9px] font-medium text-[rgb(var(--btp-text-soft))]">
                                        {component.sku} · stok {component.stock} {component.unit_name}
                                      </p>
                                    </div>
                                    <p className="number-display shrink-0 text-[10px] font-black text-cyan-200">
                                      x{component.qty} · Rp0
                                    </p>
                                  </div>
                                ))}
                              </div>
                              <p className="mt-2 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                                Komponen ini otomatis dicatat sebagai stok/HPP, tetapi tidak ikut membagi harga jual.
                              </p>
                            </div>
                          )}

                          {product.product_units &&
                            product.product_units.length > 1 && (
                              <div className="mt-4">
                                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                  Pilih satuan
                                </p>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {product.product_units.map((unit) => (
                                    <button
                                      key={unit.id}
                                      type="button"
                                      onClick={() =>
                                        updateNewItemUnit(index, product, unit)
                                      }
                                      className={`rounded-2xl border px-4 py-3 text-left transition ${
                                        item.unit_name === unit.unit_name
                                          ? "border-blue-400/30 bg-blue-500/10"
                                          : "border-white/[0.08] bg-white/[0.025] hover:border-white/[0.15] hover:bg-white/[0.05]"
                                      }`}
                                    >
                                      <p className="text-sm font-bold text-[rgb(var(--btp-text))]">
                                        {unit.unit_name}
                                      </p>
                                      <div className="mt-1 flex items-center justify-between gap-3">
                                        <p className="number-display text-[10px] text-[rgb(var(--btp-text-soft))]">
                                          Konversi {unit.conversion_qty ?? "-"}
                                        </p>
                                        <p className="number-display text-xs font-black text-blue-300">
                                          {formatRupiah(
                                            getProductUnitPrice(
                                              product,
                                              unit.unit_name,
                                            ),
                                          )}
                                        </p>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                          <div className="bqfo-sales-entry-fields mt-4 grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)_auto] sm:items-end">
                            <div>
                              <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                Jumlah
                              </label>

                              <div className="flex h-11 items-center rounded-xl border border-white/[0.09] bg-white/[0.035] p-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateNewItemQty(
                                      index,
                                      Number(item.qty || 1) - 1,
                                    )
                                  }
                                  disabled={isServiceProduct(product)}
                                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>

                                <input
                                  type="number"
                                  min={1}
                                  max={isServiceProduct(product) ? 1 : Math.max(1, Number(product.stock || 1))}
                                  value={isServiceProduct(product) ? "1" : item.qty}
                                  disabled={isServiceProduct(product)}
                                  onChange={(event) =>
                                    updateNewItemQty(
                                      index,
                                      Number(event.target.value || 1),
                                    )
                                  }
                                  className="number-display h-9 min-w-0 flex-1 bg-transparent text-center text-sm font-black text-[rgb(var(--btp-text))] outline-none"
                                />

                                <button
                                  type="button"
                                  onClick={() =>
                                    updateNewItemQty(
                                      index,
                                      Number(item.qty || 1) + 1,
                                    )
                                  }
                                  disabled={isServiceProduct(product)}
                                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div>
                              <label className="mb-2 flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                <span>Harga pengganti</span>
                                {Math.abs(
                                  Number(item.unit_price || 0) -
                                    Number(
                                      item.listed_unit_price ||
                                        item.unit_price ||
                                        0,
                                    ),
                                ) >= 1 && (
                                  <span className="number-display normal-case tracking-normal text-[rgb(var(--btp-text-soft))] line-through">
                                    {formatRupiah(
                                      Number(
                                        item.listed_unit_price ||
                                          item.unit_price ||
                                          0,
                                      ),
                                    )}
                                  </span>
                                )}
                              </label>

                              <div className="relative">
                                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                                  Rp
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  value={item.unit_price}
                                  onChange={(event) =>
                                    updateNewItem(
                                      index,
                                      "unit_price",
                                      event.target.value,
                                    )
                                  }
                                  className="number-display h-11 w-full rounded-xl border border-white/[0.09] bg-white/[0.035] !pl-11 pr-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none transition focus:border-blue-400/40 focus:ring-4 focus:ring-blue-500/[0.06]"
                                />
                              </div>
                            </div>

                            <div className="min-w-[145px] sm:text-right">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                Subtotal
                              </p>
                              <p className="number-display mt-1.5 text-sm font-black text-[rgb(var(--btp-text))]">
                                {formatRupiah(getNewItemLineTotal(item))}
                              </p>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            <section className="exchange-solid-section rounded-2xl border p-4 shadow-2xl shadow-black/10 lg:p-4">
              <div className="mb-4 flex items-center gap-2.5">
                <ClipboardList className="h-4 w-4 text-[rgb(var(--btp-text-soft))]" />
                <div>
                  <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                    Catatan Transaksi
                  </h2>
                  <p className="mt-0.5 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                    Informasi tambahan untuk riwayat tukar barang.
                  </p>
                </div>
              </div>

              <QuarantineDispositionFields
                reasonCode={returnReasonCode}
                conditionCode={conditionCode}
                customerComplaint={customerComplaint}
                locationNote={quarantineLocation}
                onReasonCodeChange={setReturnReasonCode}
                onConditionCodeChange={setConditionCode}
                onCustomerComplaintChange={setCustomerComplaint}
                onLocationNoteChange={setQuarantineLocation}
              />

              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Tambahkan catatan apabila diperlukan..."
                rows={4}
                className="mt-4 w-full resize-none rounded-2xl border border-white/[0.09] bg-white/[0.03] px-4 py-3 text-sm font-medium leading-6 text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-blue-400/40 focus:ring-4 focus:ring-blue-500/[0.06]"
              />
            </section>
          </div>

          <aside className="live-sales-settlement bqfo-sales-summary" aria-label="Ringkasan penyelesaian">
            <section className="exchange-solid-section overflow-hidden rounded-2xl border shadow-[0_24px_80px_rgba(0,0,0,0.32)] backdrop-blur-xl">
              <div className="exchange-section-head border-b p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-blue-300" />
                      <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                        Ringkasan Penukaran
                      </h2>
                    </div>
                    <p className="mt-1.5 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                      Periksa nilai sebelum diproses.
                    </p>
                  </div>

                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04]">
                    <Repeat2 className="h-4 w-4 text-blue-300" />
                  </div>
                </div>
              </div>

              <div className="space-y-3 p-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                        Barang lama dipilih
                      </p>
                      <p className="number-display mt-0.5 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                        {returnItems.length} item
                      </p>
                    </div>
                    <p className="number-display text-sm font-black text-amber-300">
                      {formatRupiah(oldTotal)}
                    </p>
                  </div>

                  <div className="flex items-center justify-center">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.035]">
                      <ArrowRight className="h-3.5 w-3.5 rotate-90 text-[rgb(var(--btp-text-soft))]" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                        Barang pengganti
                      </p>
                      <p className="number-display mt-0.5 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                        {newItems.length} item
                      </p>
                    </div>
                    <p className="number-display text-sm font-black text-cyan-300">
                      {formatRupiah(newTotal)}
                    </p>
                  </div>
                </div>

                <div className="h-px bg-white/[0.07]" />

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                  <div className="flex items-start gap-3">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[rgb(var(--btp-text-soft))]" />
                    <div className="flex-1">
                      <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Referensi selisih otomatis
                      </p>
                      <p
                        className={`number-display mt-1.5 text-lg font-black ${
                          suggestedDifference > 0
                            ? "text-amber-300"
                            : suggestedDifference < 0
                              ? "text-emerald-300"
                              : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {suggestedDifference > 0 ? "+" : ""}
                        {formatRupiah(suggestedDifference)}
                      </p>
                      <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                        Jenis selisih dan nominal awal mengikuti perhitungan
                        ini. Owner tetap dapat mengubah nominal final.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Jenis selisih final
                  </label>

                  <div
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 ${
                      differenceType === "ADD"
                        ? "border-amber-400/20 bg-amber-500/[0.07]"
                        : differenceType === "REFUND"
                          ? "border-rose-400/20 bg-rose-500/[0.07]"
                          : "border-white/[0.08] bg-white/[0.025]"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                        {differenceType === "ADD"
                          ? "Customer tambah bayar"
                          : differenceType === "REFUND"
                            ? "Toko memberikan refund"
                            : "Tidak ada selisih"}
                      </p>
                      <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                        Mengikuti keputusan selisih final owner. Nilai nol berarti
                        tidak ada tambah bayar maupun refund.
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${
                        differenceType === "ADD"
                          ? "bg-amber-400/15 text-amber-300"
                          : differenceType === "REFUND"
                            ? "bg-rose-400/15 text-rose-300"
                            : "bg-white/[0.06] text-[rgb(var(--btp-text-soft))]"
                      }`}
                    >
                      {differenceType === "ADD"
                        ? "Tambah"
                        : differenceType === "REFUND"
                          ? "Refund"
                          : "Nol"}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="mb-2 flex items-center justify-between gap-3 text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    <span>Nominal selisih final</span>

                    <button
                      type="button"
                      disabled={
                        differenceInputDisabled || isUsingAutomaticDifference
                      }
                      onClick={() => setManualDifferenceInput(null)}
                      className="cursor-pointer normal-case tracking-normal text-blue-400 transition hover:text-blue-300 disabled:cursor-default disabled:text-[rgb(var(--btp-text-soft))]"
                    >
                      {isUsingAutomaticDifference
                        ? "Mengikuti otomatis"
                        : "Gunakan otomatis"}
                    </button>
                  </label>

                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                      Rp
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      disabled={differenceInputDisabled}
                      value={differenceInputValue}
                      placeholder="0"
                      onFocus={(event) => {
                        if (isUsingAutomaticDifference) {
                          event.currentTarget.select();
                          return;
                        }

                        if (differenceValue === 0) {
                          setManualDifferenceInput("");
                        }
                      }}
                      onChange={(event) =>
                        setManualDifferenceInput(
                          normalizeNominalInput(event.target.value),
                        )
                      }
                      className="number-display h-10 w-full rounded-2xl border border-blue-400/20 bg-blue-500/[0.055] pl-12 pr-4 text-xl font-black tracking-tight text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-blue-400/45 focus:ring-4 focus:ring-blue-500/[0.08] disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-white/[0.025] disabled:text-[rgb(var(--btp-text-soft))]"
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3 text-[10px] font-medium">
                    <span className="text-[rgb(var(--btp-text-soft))]">Selisih tercatat</span>
                    <span
                      className={`number-display font-black ${
                        difference > 0
                          ? "text-amber-300"
                          : difference < 0
                            ? "text-rose-300"
                            : "text-[rgb(var(--btp-text-soft))]"
                      }`}
                    >
                      {difference > 0 ? "+" : ""}
                      {formatRupiah(difference)}
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl border border-blue-400/15 bg-blue-500/[0.045] p-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                        Harga jual normal
                      </span>
                      <span className="number-display text-xs font-black text-[rgb(var(--btp-text-muted))]">
                        {formatRupiah(listedNewTotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                        Harga final exchange
                      </span>
                      <span className="number-display text-sm font-black text-blue-200">
                        {formatRupiah(targetNewTotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                        Penyesuaian harga owner
                      </span>
                      <span
                        className={`number-display text-xs font-black ${
                          ownerPriceAdjustment < 0
                            ? "text-emerald-300"
                            : ownerPriceAdjustment > 0
                              ? "text-amber-300"
                              : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {ownerPriceAdjustment > 0 ? "+" : ""}
                        {formatRupiah(ownerPriceAdjustment)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={
                      newItems.length === 0 ||
                      returnItems.length === 0 ||
                      replacementPriceApplied
                    }
                    onClick={applyFinalDifferenceToReplacementPrices}
                    className="mt-4 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-blue-400/20 bg-blue-500/10 px-3 text-xs font-black text-blue-200 transition hover:bg-blue-500/15 disabled:cursor-default disabled:border-emerald-400/15 disabled:bg-emerald-500/[0.07] disabled:text-emerald-300"
                  >
                    {replacementPriceApplied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Harga Pengganti Sudah Sesuai
                      </>
                    ) : (
                      <>
                        <Repeat2 className="h-3.5 w-3.5" />
                        Terapkan ke Harga Pengganti
                      </>
                    )}
                  </button>

                  <p className="mt-2 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                    Tombol ini mengubah harga item pengganti agar jumlah seluruh
                    item tepat sama dengan nilai barang lama ditambah atau
                    dikurangi selisih final owner.
                  </p>
                </div>

                {differenceType === "ADD" && (
                  <div>
                    <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Penyelesaian transaksi
                    </label>

                    <SearchableSelect
                      value={exchangeSettlementMode}
                      onChange={(nextValue) => {
                        const value = nextValue as ExchangeSettlementMode;
                        setExchangeSettlementMode(value);
                        if (value === "ADD_TO_DEBT") setPaymentMethod("");
                      }}
                      searchable={false}
                      ariaLabel="Penyelesaian transaksi exchange"
                      options={[
                        {
                          value: "ADD_TO_DEBT",
                          label: "Tambah ke piutang",
                          description: isRegisteredCustomer
                            ? "Selisih ditambahkan ke nota hutang customer"
                            : "Khusus customer langganan",
                          disabled: !isRegisteredCustomer,
                        },
                        {
                          value: "PAY_NOW",
                          label: "Bayar sekarang",
                          description: "Selesaikan selisih pada transaksi ini",
                        },
                      ]}
                    />
                  </div>
                )}

                {differenceType === "ADD" &&
                  exchangeSettlementMode === "PAY_NOW" && (
                    <PaymentMethodSelector
                      label="Metode tambah bayar"
                      methods={PAYMENT_METHODS}
                      selectedMethod={paymentMethod}
                      onSelect={setPaymentMethod}
                      activeClass="border-blue-400/30 bg-blue-500/10 text-blue-200"
                    />
                  )}

                {differenceType === "REFUND" && !isDebtLikeSale && (
                  <PaymentMethodSelector
                    label="Metode refund"
                    methods={REFUND_METHODS}
                    selectedMethod={refundMethod}
                    onSelect={setRefundMethod}
                    activeClass="border-rose-400/30 bg-rose-500/10 text-rose-200"
                  />
                )}

                {differenceType === "REFUND" &&
                  !isDebtLikeSale &&
                  refundMethod === "CASH" && (
                    <CashSourceSelector
                      selectedSource={refundCashSource}
                      onSelect={setRefundCashSource}
                    />
                  )}

                {differenceType === "REFUND" && isDebtLikeSale && (
                  <div className="flex items-start gap-3 rounded-2xl border border-amber-400/15 bg-amber-500/[0.055] p-4">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <p className="text-xs font-bold text-amber-200">
                        Refund mengurangi sisa piutang
                      </p>
                      <p className="mt-1 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                        Karena nota masih memiliki sisa pembayaran, metode
                        refund tunai tidak diperlukan.
                      </p>
                    </div>
                  </div>
                )}

                <div className="h-px bg-white/[0.07]" />

                <div className="space-y-2.5">
                  <ValidationRow
                    valid={returnItems.length > 0}
                    label="Barang lama telah dipilih"
                  />
                  <ValidationRow
                    valid={validNewItems.length > 0}
                    label="Barang pengganti telah dipilih"
                  />
                  <ValidationRow
                    valid={differenceValueValid}
                    label="Nominal selisih sudah sesuai"
                  />
                  <ValidationRow
                    valid={settlementValid && refundValid}
                    label="Penyelesaian pembayaran telah lengkap"
                  />
                  <ValidationRow
                    valid={replacementPriceApplied}
                    label="Harga item sudah sama dengan total final exchange"
                  />
                </div>

                <button
                  type="button"
                  disabled={loading || !isReady}
                  onClick={handleSubmit}
                  className="bqfo-sales-submit group flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-blue-500 px-5 text-sm font-black text-[rgb(var(--btp-text))] shadow-[0_12px_35px_rgba(59,130,246,0.25)] transition hover:-translate-y-0.5 hover:bg-blue-400 hover:shadow-[0_16px_42px_rgba(59,130,246,0.32)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                >
                  <Repeat2 className="h-4 w-4" />
                  {loading ? "Menyimpan..." : "Proses Tukar Barang"}
                  {!loading && (
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  )}
                </button>

                <div className="flex items-start gap-2 rounded-xl bg-white/[0.02] px-3 py-2.5">
                  <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <p className="text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                    Stok, HPP batch, riwayat exchange, kas, dan nilai transaksi
                    akan diperbarui setelah proses berhasil.
                  </p>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}

function ProgressStep({
  number,
  title,
  subtitle,
  active,
  done,
}: {
  number: string;
  title: string;
  subtitle: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 transition ${
        active
          ? "border-blue-400/20 bg-blue-500/[0.08]"
          : "border-transparent bg-transparent"
      }`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
          done
            ? "bg-emerald-500 text-[rgb(var(--btp-text))]"
            : active
              ? "bg-blue-500 text-[rgb(var(--btp-text))] shadow-lg shadow-blue-500/20"
              : "bg-white/[0.05] text-[rgb(var(--btp-text-soft))]"
        }`}
      >
        {done ? <Check className="h-4 w-4" /> : number}
      </div>

      <div>
        <p
          className={`text-sm font-extrabold ${
            active || done ? "text-[rgb(var(--btp-text))]" : "text-[rgb(var(--btp-text-soft))]"
          }`}
        >
          {title}
        </p>
        <p className="mt-0.5 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
          {subtitle}
        </p>
      </div>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-h-[190px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.09] bg-white/[0.015] px-6 text-center">
      <div className="mb-3 flex h-10 w-12 items-center justify-center rounded-2xl border border-white/[0.07] bg-white/[0.035] text-[rgb(var(--btp-text-soft))]">
        {icon}
      </div>
      <p className="text-sm font-extrabold text-[rgb(var(--btp-text-muted))]">{title}</p>
      <p className="mt-1 max-w-sm text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
        {description}
      </p>
    </div>
  );
}

function PaymentMethodSelector({
  label,
  methods,
  selectedMethod,
  onSelect,
  activeClass,
}: {
  label: string;
  methods: readonly string[];
  selectedMethod: string;
  onSelect: (method: string) => void;
  activeClass: string;
}) {
  return (
    <div>
      <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </label>

      <div className="grid grid-cols-2 gap-2">
        {methods.map((method) => (
          <button
            key={method}
            type="button"
            onClick={() => onSelect(method)}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[11px] font-black transition ${
              selectedMethod === method
                ? activeClass
                : "border-white/[0.08] bg-white/[0.025] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
            }`}
          >
            {method === "CASH" ? (
              <Banknote className="h-3.5 w-3.5" />
            ) : (
              <CreditCard className="h-3.5 w-3.5" />
            )}
            {method}
          </button>
        ))}
      </div>
    </div>
  );
}

function CashSourceSelector({
  selectedSource,
  onSelect,
}: {
  selectedSource: CashSource;
  onSelect: (source: CashSource) => void;
}) {
  return (
    <div>
      <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        Sumber Cash Refund
      </label>

      <div className="grid grid-cols-2 gap-2">
        {CASH_SOURCE_OPTIONS.map((source) => {
          const active = selectedSource === source.value;

          return (
            <button
              key={source.value}
              type="button"
              onClick={() => onSelect(source.value)}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[11px] font-black transition ${
                active
                  ? "border-cyan-400/30 bg-cyan-500/10 text-cyan-200"
                  : "border-white/[0.08] bg-white/[0.025] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
              }`}
            >
              {source.icon === "cash" ? (
                <Banknote className="h-3.5 w-3.5" />
              ) : (
                <WalletCards className="h-3.5 w-3.5" />
              )}
              {source.label}
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
        Kas Laci akan memengaruhi CashPage hari ini. Kas Simpanan akan
        mengurangi cash usaha di luar laci.
      </p>
    </div>
  );
}

function ValidationRow({ valid, label }: { valid: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          valid
            ? "bg-emerald-500/15 text-emerald-400"
            : "bg-white/[0.04] text-[rgb(var(--btp-text-soft))]"
        }`}
      >
        <Check className="h-3 w-3" />
      </div>

      <p
        className={`text-[11px] font-bold ${
          valid ? "text-[rgb(var(--btp-text-muted))]" : "text-[rgb(var(--btp-text-soft))]"
        }`}
      >
        {label}
      </p>
    </div>
  );
}