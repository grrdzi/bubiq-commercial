import "./studio-sales.css";
import StudioTransactionNav from "../components/StudioTransactionNav";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Banknote,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  CreditCard,
  FileClock,
  PackageCheck,
  Plus,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  WalletCards,
  X,
} from "lucide-react";

import api from "../api/api";
import "./sales-operations-focus.css";

type HistoryType = "ALL" | "RETURN" | "EXCHANGE";
type EntryType = Exclude<HistoryType, "ALL">;

type HistoryItemLine = {
  id: number | string;
  name: string;
  sku?: string | null;
  qty: number;
  unit?: string | null;
  unitPrice: number;
  total: number;
};

type HistoryEntry = {
  id: string;
  type: EntryType;
  sourceId: number;
  saleId: number | null;
  transactionNumber: string;
  invoiceNumber: string;
  customerName: string;
  createdAt: string;
  amount: number;
  signedAmount: number;
  method: string;
  note: string;
  oldItems: HistoryItemLine[];
  newItems: HistoryItemLine[];
};

type ApiProduct = {
  name?: string | null;
  product_name?: string | null;
  sku?: string | null;
};

type ApiUnit = {
  unit_name?: string | null;
};

type ApiReturnItem = {
  id?: number;
  qty?: number | string | null;
  total?: number | string | null;
  sale_items?: {
    unit_price?: number | string | null;
    total_price?: number | string | null;
    qty?: number | string | null;
    products?: ApiProduct | null;
    product_units?: ApiUnit | null;
  } | null;
};

type ApiReturnRecord = {
  id: number;
  sale_id?: number | null;
  total_return?: number | string | null;
  notes?: string | null;
  created_at?: string | null;
  return_items?: ApiReturnItem[];
  sales?: {
    id?: number | null;
    invoice_number?: string | null;
    customer_name?: string | null;
    customers?: {
      customer_name?: string | null;
      name?: string | null;
    } | null;
  } | null;
};

type ApiExchangeItem = {
  id?: number;
  qty?: number | string | null;
  unit_price?: number | string | null;
  total?: number | string | null;
  products?: ApiProduct | null;
  product_units?: ApiUnit | null;
  sale_items?: {
    products?: ApiProduct | null;
    product_units?: ApiUnit | null;
    unit_price?: number | string | null;
  } | null;
};

type ApiExchangeRecord = {
  id: number;
  exchange_number?: string | null;
  difference_amount?: number | string | null;
  manual_difference?: number | string | null;
  settlement_type?: string | null;
  payment_method?: string | null;
  refund_method?: string | null;
  notes?: string | null;
  created_at?: string | null;
  exchange_return_items?: ApiExchangeItem[];
  exchange_new_items?: ApiExchangeItem[];
};

type ApiSale = {
  id: number;
  invoice_number?: string | null;
  customer_name?: string | null;
  created_at?: string | null;
  customers?: {
    customer_name?: string | null;
    name?: string | null;
  } | null;
  exchange_transactions?: ApiExchangeRecord[];
};

type ApiLegacyExchangeRecord = {
  id: number;
  exchange_number?: string | null;
  replacement_sale_id?: number | null;
  trade_in_credit?: number | string | null;
  replacement_total?: number | string | null;
  difference_amount?: number | string | null;
  payment_method?: string | null;
  refund_method?: string | null;
  notes?: string | null;
  created_at?: string | null;
  customer?: {
    customer_name?: string | null;
  } | null;
  return_items?: Array<{
    id?: number;
    product_name?: string | null;
    qty?: number | string | null;
    original_price?: number | string | null;
    credit_amount?: number | string | null;
    product?: ApiProduct | null;
  }>;
  replacement_sale?: {
    id?: number | null;
    invoice_number?: string | null;
    customer_name?: string | null;
    created_at?: string | null;
    sale_items?: Array<{
      id?: number;
      qty?: number | string | null;
      unit_price?: number | string | null;
      total_price?: number | string | null;
      products?: ApiProduct | null;
      product_units?: ApiUnit | null;
    }>;
  } | null;
};

function numberValue(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toDateInputValue(value?: string | null) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function productName(
  products?: ApiProduct | null,
  fallbackProducts?: ApiProduct | null,
) {
  return (
    products?.name ||
    products?.product_name ||
    fallbackProducts?.name ||
    fallbackProducts?.product_name ||
    "Produk"
  );
}

function normalizeReturnItems(items?: ApiReturnItem[]) {
  return (items || []).map((item, index) => {
    const qty = numberValue(item.qty);
    const sourceQty = numberValue(item.sale_items?.qty);
    const sourceTotal = numberValue(item.sale_items?.total_price);
    const fallbackUnitPrice =
      sourceQty > 0
        ? sourceTotal / sourceQty
        : numberValue(item.sale_items?.unit_price);
    const total = numberValue(item.total);
    const unitPrice = qty > 0 && total > 0 ? total / qty : fallbackUnitPrice;

    return {
      id: item.id ?? `return-item-${index}`,
      name: productName(item.sale_items?.products),
      sku: item.sale_items?.products?.sku || null,
      qty,
      unit: item.sale_items?.product_units?.unit_name || null,
      unitPrice,
      total: total || qty * unitPrice,
    } satisfies HistoryItemLine;
  });
}

function normalizeExchangeItems(items?: ApiExchangeItem[]) {
  return (items || []).map((item, index) => {
    const qty = numberValue(item.qty);
    const unitPrice = numberValue(
      item.unit_price ?? item.sale_items?.unit_price,
    );
    const total = numberValue(item.total) || qty * unitPrice;
    const products = item.products || item.sale_items?.products;

    return {
      id: item.id ?? `exchange-item-${index}`,
      name: productName(products),
      sku: products?.sku || null,
      qty,
      unit:
        item.product_units?.unit_name ||
        item.sale_items?.product_units?.unit_name ||
        null,
      unitPrice,
      total,
    } satisfies HistoryItemLine;
  });
}

function extractArray<T>(responseData: unknown, keys: string[]): T[] {
  if (Array.isArray(responseData)) {
    return responseData as T[];
  }

  if (!responseData || typeof responseData !== "object") {
    return [];
  }

  const objectData = responseData as Record<string, unknown>;

  for (const key of keys) {
    if (Array.isArray(objectData[key])) {
      return objectData[key] as T[];
    }
  }

  return [];
}

function normalizeReturns(responseData: unknown): HistoryEntry[] {
  const records = extractArray<ApiReturnRecord>(responseData, [
    "returns",
    "data",
    "result",
  ]);

  return records.map((record) => {
    const saleId = numberValue(record.sale_id ?? record.sales?.id);
    const amount = Math.abs(numberValue(record.total_return));

    return {
      id: `return-${record.id}`,
      type: "RETURN",
      sourceId: record.id,
      saleId: saleId > 0 ? saleId : null,
      transactionNumber: `RET-${String(record.id).padStart(5, "0")}`,
      invoiceNumber:
        record.sales?.invoice_number || `INV-${saleId || record.id}`,
      customerName:
        record.sales?.customer_name ||
        record.sales?.customers?.customer_name ||
        record.sales?.customers?.name ||
        "Umum",
      createdAt: record.created_at || "",
      amount,
      signedAmount: -amount,
      method: "REFUND",
      note: record.notes || "-",
      oldItems: normalizeReturnItems(record.return_items),
      newItems: [],
    };
  });
}

function normalizeExchanges(responseData: unknown): HistoryEntry[] {
  const sales = extractArray<ApiSale>(responseData, [
    "sales",
    "data",
    "result",
  ]);

  return sales.flatMap((sale) =>
    (sale.exchange_transactions || []).map((exchange) => {
      const difference = numberValue(
        exchange.manual_difference ?? exchange.difference_amount,
      );

      return {
        id: `exchange-${exchange.id}`,
        type: "EXCHANGE",
        sourceId: exchange.id,
        saleId: sale.id,
        transactionNumber:
          exchange.exchange_number ||
          `EXC-${String(exchange.id).padStart(5, "0")}`,
        invoiceNumber: sale.invoice_number || `INV-${sale.id}`,
        customerName:
          sale.customer_name ||
          sale.customers?.customer_name ||
          sale.customers?.name ||
          "Umum",
        createdAt: exchange.created_at || sale.created_at || "",
        amount: Math.abs(difference),
        signedAmount: difference,
        method:
          difference < 0
            ? exchange.refund_method || "REFUND"
            : exchange.payment_method || exchange.settlement_type || "-",
        note: exchange.notes || "-",
        oldItems: normalizeExchangeItems(exchange.exchange_return_items),
        newItems: normalizeExchangeItems(exchange.exchange_new_items),
      } satisfies HistoryEntry;
    }),
  );
}


function normalizeLegacyExchanges(responseData: unknown): HistoryEntry[] {
  const records = extractArray<ApiLegacyExchangeRecord>(responseData, [
    "legacy_exchanges",
    "data",
    "result",
  ]);

  return records.map((record) => {
    const difference = numberValue(record.difference_amount);
    const saleId = numberValue(
      record.replacement_sale_id ?? record.replacement_sale?.id,
    );

    return {
      id: `legacy-exchange-${record.id}`,
      type: "EXCHANGE",
      sourceId: record.id,
      saleId: saleId > 0 ? saleId : null,
      transactionNumber:
        record.exchange_number ||
        `LEX-${String(record.id).padStart(5, "0")}`,
      invoiceNumber:
        record.replacement_sale?.invoice_number ||
        `LEGACY-${record.id}`,
      customerName:
        record.customer?.customer_name ||
        record.replacement_sale?.customer_name ||
        "Umum",
      createdAt:
        record.created_at ||
        record.replacement_sale?.created_at ||
        "",
      amount: Math.abs(difference),
      signedAmount: difference,
      method:
        difference < 0
          ? record.refund_method || "REFUND"
          : record.payment_method || "EVEN",
      note: record.notes || "Exchange pembelian sebelum Bubiq",
      oldItems: (record.return_items || []).map((item, index) => ({
        id: item.id ?? `legacy-old-${index}`,
        name:
          item.product_name ||
          productName(item.product) ||
          "Barang lama",
        sku: item.product?.sku || null,
        qty: numberValue(item.qty),
        unit: "UNIT",
        unitPrice:
          numberValue(item.credit_amount) /
          Math.max(numberValue(item.qty), 1),
        total: numberValue(item.credit_amount),
      })),
      newItems: (record.replacement_sale?.sale_items || []).map(
        (item, index) => ({
          id: item.id ?? `legacy-new-${index}`,
          name: productName(item.products),
          sku: item.products?.sku || null,
          qty: numberValue(item.qty),
          unit: item.product_units?.unit_name || null,
          unitPrice: numberValue(item.unit_price),
          total:
            numberValue(item.total_price) ||
            numberValue(item.qty) * numberValue(item.unit_price),
        }),
      ),
    } satisfies HistoryEntry;
  });
}

function requestErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "response" in error) {
    const response = (
      error as {
        response?: { data?: { message?: string }; status?: number };
      }
    ).response;

    return response?.data?.message || `HTTP ${response?.status || "error"}`;
  }

  return error instanceof Error ? error.message : "Unknown error";
}

async function fetchHistoryData() {
  const [returnResult, saleResult, legacyResult] = await Promise.allSettled([
    api.get("/returns"),
    api.get("/sales"),
    api.get("/exchanges/legacy"),
  ]);

  const returns =
    returnResult.status === "fulfilled"
      ? normalizeReturns(returnResult.value.data)
      : [];

  const exchanges =
    saleResult.status === "fulfilled"
      ? normalizeExchanges(saleResult.value.data)
      : [];

  const legacyExchanges =
    legacyResult.status === "fulfilled"
      ? normalizeLegacyExchanges(legacyResult.value.data)
      : [];

  const messages: string[] = [];

  if (returnResult.status === "rejected") {
    messages.push(`Retur: ${requestErrorMessage(returnResult.reason)}`);
  }

  if (saleResult.status === "rejected") {
    messages.push(`Exchange: ${requestErrorMessage(saleResult.reason)}`);
  }

  if (legacyResult.status === "rejected") {
    messages.push(
      `Legacy Exchange: ${requestErrorMessage(legacyResult.reason)}`,
    );
  }

  return {
    entries: [...returns, ...exchanges, ...legacyExchanges].sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime(),
    ),
    error: messages.join(" · "),
  };
}

/*
 * ReturnExchangePage compact summary board v3:
 * - Header and metric cards are unified, but compact.
 * - Metric card height/padding is reduced.
 * - Business logic unchanged.
 *
 * ReturnExchangePage visual smoothing v2:
 * - Decorative fixed glow removed.
 * - Header, metrics, filters, list, and detail sections use softer solid surfaces.
 * - Business logic unchanged.
 *
 * ReturnExchangePage transaction theme shell v1:
 * - Adds return-exchange-shell root class for CSS-only light/dark cleanup.
 * - Business logic unchanged.
 */
export default function ReturnExchangePage() {
  const navigate = useNavigate();

  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [activeType, setActiveType] = useState<HistoryType>("ALL");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetchHistoryData()
      .then((result) => {
        if (!active) return;

        setEntries(result.entries);
        setError(result.error);
      })
      .catch((requestError) => {
        if (!active) return;

        console.error("Gagal memuat riwayat retur dan exchange:", requestError);
        setEntries([]);
        setError("Riwayat retur dan exchange tidak dapat dimuat.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  const filteredEntries = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return entries.filter((entry) => {
      if (activeType !== "ALL" && entry.type !== activeType) {
        return false;
      }

      const entryDate = toDateInputValue(entry.createdAt);

      if (startDate && (!entryDate || entryDate < startDate)) {
        return false;
      }

      if (endDate && (!entryDate || entryDate > endDate)) {
        return false;
      }

      if (!keyword) return true;

      const searchableText = [
        entry.transactionNumber,
        entry.invoiceNumber,
        entry.customerName,
        entry.method,
        entry.note,
        ...entry.oldItems.map((item) => `${item.name} ${item.sku || ""}`),
        ...entry.newItems.map((item) => `${item.name} ${item.sku || ""}`),
      ]
        .join(" ")
        .toLowerCase();

      return searchableText.includes(keyword);
    });
  }, [activeType, endDate, entries, search, startDate]);

  const summary = useMemo(() => {
    const returns = entries.filter((entry) => entry.type === "RETURN");
    const exchanges = entries.filter((entry) => entry.type === "EXCHANGE");

    return {
      total: entries.length,
      returns: returns.length,
      returnValue: returns.reduce((sum, entry) => sum + entry.amount, 0),
      exchanges: exchanges.length,
      exchangeValue: exchanges.reduce(
        (sum, entry) => sum + Math.abs(entry.signedAmount),
        0,
      ),
    };
  }, [entries]);

  const hasActiveFilter = Boolean(
    search || startDate || endDate || activeType !== "ALL",
  );

  const refreshHistory = () => {
    setLoading(true);
    setError("");
    setReloadKey((current) => current + 1);
  };

  const clearFilters = () => {
    setActiveType("ALL");
    setSearch("");
    setStartDate("");
    setEndDate("");
  };

  return (
    <main className="studio-sales bqfo-sales bqfo-sales-history return-exchange-shell return-exchange-page relative w-full max-w-none space-y-3">
      <StudioTransactionNav />
      <style>{`
        @keyframes rehPageIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes rehRowIn {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .return-exchange-page {
          animation: rehPageIn 280ms cubic-bezier(.22, 1, .36, 1) both;
        }
        .return-exchange-row {
          animation: rehRowIn 220ms ease-out both;
        }
        @media (prefers-reduced-motion: reduce) {
          .return-exchange-page,
          .return-exchange-row {
            animation: none !important;
          }
        }
      `}</style>

      <section className="live-sales-history-overview">
        <div className="bqfo-sales-hero return-exchange-summary-header flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <h1 className="text-[1.65rem] font-black leading-tight tracking-tight text-[rgb(var(--btp-text))] lg:text-[1.9rem]">
              Riwayat Retur & Exchange
            </h1>


          </div>

          <p className="max-w-2xl text-[13px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
            Riwayat pengembalian barang dan penukaran produk dari transaksi
            penjualan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/exchanges/legacy")}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-violet-600 px-3.5 text-xs font-black text-white transition hover:bg-violet-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Exchange Tanpa Riwayat
          </button>



          <button
            type="button"
            onClick={refreshHistory}
            disabled={loading}
            className="return-exchange-refresh-button inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Muat Ulang
          </button>
        </div>
        </div>

        <div className="live-sales-metric-strip return-exchange-summary-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
          label="Total Aktivitas"
          value={String(summary.total)}
          caption="Retur & Exchange"
          icon={<FileClock className="h-5 w-5   " />}
          tone="blue"
        />
        <MetricCard
          label="Total Retur"
          value={String(summary.returns)}
          caption={formatRupiah(summary.returnValue)}
          icon={<RotateCcw className="h-5 w-5" />}
          tone="amber"
        />
        <MetricCard
          label="Total Exchange"
          value={String(summary.exchanges)}
          caption="Transaksi"
          icon={<Repeat2 className="h-5 w-5" />}
          tone="cyan"
        />
        <MetricCard
          label="Selisih Exchange"
          value={formatRupiah(summary.exchangeValue)}
          caption="Nilai Absolut"
          icon={<WalletCards className="h-5 w-5" />}
          tone="violet"
        />
        </div>
      </section>

      {error && (
        <section className="relative flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-4 py-3">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p className="text-xs font-medium leading-5 text-amber-200/80">
            {error}
          </p>
        </section>
      )}

      <section className="return-exchange-panel relative overflow-hidden rounded-2xl border">
        <div className="return-exchange-filter-bar border-b p-3.5 lg:p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="return-exchange-tabs grid grid-cols-3 rounded-xl border p-1 xl:w-[330px]">
              {(
                [
                  ["ALL", "Semua", FileClock],
                  ["RETURN", "Retur", RotateCcw],
                  ["EXCHANGE", "Exchange", Repeat2],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setActiveType(value)}
                  aria-pressed={activeType === value}
                  className={`flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[11px] font-black transition ${
                    activeType === value
                      ? "return-exchange-tab-active shadow-lg"
                      : "return-exchange-tab-idle"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            <div className="bqfo-sales-filter-fields flex flex-col gap-2.5 md:flex-row">
              <div className="relative min-w-0 md:w-[280px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Cari retur dan exchange"
                  placeholder="Cari invoice, pelanggan, produk..."
                  className="return-exchange-input h-10 w-full rounded-xl border pl-9 pr-3 text-xs font-semibold outline-none transition"
                />
              </div>

              <div className="bqfo-sales-date-range flex items-center gap-2">
                <DateInput value={startDate} onChange={setStartDate} />
                <span className="text-xs font-bold text-[rgb(var(--btp-text-soft))]">—</span>
                <DateInput value={endDate} onChange={setEndDate} />
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="return-exchange-reset-button flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold transition"
                >
                  <X className="h-3.5 w-3.5" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="return-exchange-count-row flex items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Menampilkan
            <span className="number-display font-black text-[rgb(var(--btp-text))]">
              {filteredEntries.length}
            </span>
            aktivitas
          </div>
        </div>

        <div className="return-exchange-list-head hidden grid-cols-[minmax(0,1.4fr)_minmax(0,.95fr)_150px_155px_36px] gap-3 border-b px-4 py-2.5 text-[9px] font-black uppercase tracking-[0.13em] lg:grid">
          <span>Aktivitas</span>
          <span>Invoice / Customer</span>
          <span>Waktu</span>
          <span className="text-right">Nilai</span>
          <span />
        </div>

        {loading ? (
          <HistoryLoading />
        ) : filteredEntries.length === 0 ? (
          <HistoryEmpty hasFilter={hasActiveFilter} />
        ) : (
          <div className="return-exchange-list divide-y">
            {filteredEntries.map((entry, index) => {
              const expanded = expandedId === entry.id;

              return (
                <article
                  key={entry.id}
                  className="return-exchange-row transition-colors"
                  style={{
                    animationDelay: `${Math.min(index, 10) * 18}ms`,
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedId((current) =>
                        current === entry.id ? null : entry.id,
                      )
                    }
                    className="bqfo-sales-history-row grid w-full cursor-pointer gap-2.5 px-4 py-3 text-left lg:grid-cols-[minmax(0,1.4fr)_minmax(0,.95fr)_150px_155px_36px] lg:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          entry.type === "RETURN"
                            ? "border-amber-400/15 bg-amber-500/[0.08] text-amber-300"
                            : "border-cyan-400/15 bg-cyan-500/[0.08] text-cyan-300"
                        }`}
                      >
                        {entry.type === "RETURN" ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <Repeat2 className="h-3.5 w-3.5" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="number-display truncate text-xs font-black text-[rgb(var(--btp-text))]">
                            {entry.transactionNumber}
                          </p>
                          <TypeBadge type={entry.type} />
                        </div>
                        <p className="mt-0.5 truncate text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                          {statusLabel(entry)}
                        </p>
                      </div>
                    </div>

                    <div className="min-w-0 pl-[42px] lg:pl-0">
                      <p className="number-display truncate text-[11px] font-bold text-blue-300/80">
                        {entry.invoiceNumber}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[rgb(var(--btp-text-muted))]">
                        {entry.customerName}
                      </p>
                    </div>

                    <div className="pl-[42px] lg:pl-0">
                      <p className="number-display text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        {formatDate(entry.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 pl-[42px] lg:block lg:pl-0 lg:text-right">
                      <MethodLabel method={entry.method} />
                      <p
                        className={`number-display text-xs font-black ${
                          entry.type === "RETURN"
                            ? "text-amber-300"
                            : entry.signedAmount > 0
                              ? "text-emerald-300"
                              : entry.signedAmount < 0
                                ? "text-rose-300"
                                : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {entry.type === "EXCHANGE" && entry.signedAmount > 0
                          ? "+"
                          : entry.type === "RETURN" || entry.signedAmount < 0
                            ? "-"
                            : ""}
                        {formatRupiah(entry.amount)}
                      </p>
                    </div>

                    <div className="hidden justify-end lg:flex">
                      <ChevronDown
                        className={`h-4 w-4 text-[rgb(var(--btp-text-soft))] transition-transform duration-200 ${
                          expanded ? "rotate-180 text-blue-300" : ""
                        }`}
                      />
                    </div>
                  </button>

                  <div
                    className={`grid overflow-hidden transition-[grid-template-rows,opacity,transform] duration-200 ease-out ${
                      expanded
                        ? "grid-rows-[1fr] translate-y-0 opacity-100"
                        : "pointer-events-none grid-rows-[0fr] -translate-y-1 opacity-0"
                    }`}
                    aria-hidden={!expanded}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <HistoryDetail
                        entry={entry}
                        onOpenSale={() => {
                          if (entry.saleId) {
                            navigate(`/sales/${entry.saleId}`);
                          }
                        }}
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

function DateInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="return-exchange-input number-display h-10 w-[145px] rounded-xl border pl-9 pr-2 text-[11px] font-bold outline-none"
      />
    </div>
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
  tone: "blue" | "amber" | "cyan" | "violet";
}) {
  const toneClass = {
    blue: "border-blue-400/15 bg-blue-500/[0.055] text-blue-300",
    amber: "border-amber-400/15 bg-amber-500/[0.055] text-amber-300",
    cyan: "border-cyan-400/15 bg-cyan-500/[0.055] text-cyan-300",
    violet: "border-violet-400/15 bg-violet-500/[0.055] text-violet-300",
  }[tone];

  return (
    <div className="return-exchange-metric-card rounded-2xl border p-4 transition">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">
            {label}
          </p>
          <p className="number-display mt-2 truncate text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
            {value}
          </p>
          <p className="number-display mt-0.5 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {caption}
          </p>
        </div>

        <div
          className={`return-exchange-metric-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${toneClass}`}
        >
          {icon}
        </div>
      </div>
    </div>
  );
}

function TypeBadge({ type }: { type: EntryType }) {
  return (
    <span
      className={`inline-flex rounded-full border px-1.5 py-0.5 text-[8px] font-black uppercase tracking-[0.1em] ${
        type === "RETURN"
          ? "border-amber-400/20 bg-amber-500/10 text-amber-300"
          : "border-cyan-400/20 bg-cyan-500/10 text-cyan-300"
      }`}
    >
      {type === "RETURN" ? "Retur" : "Exchange"}
    </span>
  );
}

function MethodLabel({ method }: { method: string }) {
  return (
    <div className="mb-0.5 flex items-center gap-1.5 lg:justify-end">
      {method === "CASH" ? (
        <Banknote className="h-3 w-3 text-emerald-400" />
      ) : (
        <CreditCard className="h-3 w-3 text-[rgb(var(--btp-text-soft))]" />
      )}
      <span className="text-[9px] font-bold uppercase tracking-wide text-[rgb(var(--btp-text-soft))]">
        {method}
      </span>
    </div>
  );
}

function statusLabel(entry: HistoryEntry) {
  if (entry.type === "RETURN") return "Refund customer";
  if (entry.signedAmount > 0) return "Customer tambah bayar";
  if (entry.signedAmount < 0) return "Toko refund customer";
  return "Tanpa selisih";
}

function HistoryDetail({
  entry,
  onOpenSale,
}: {
  entry: HistoryEntry;
  onOpenSale: () => void;
}) {
  return (
    <div className="return-exchange-detail border-t px-3.5 py-3">
      <div className="bqfo-sales-history-detail grid gap-3 xl:grid-cols-[minmax(0,1fr)_240px]">
        {entry.type === "EXCHANGE" ? (
          <div className="bqfo-sales-history-compare grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_32px_minmax(0,1fr)] lg:items-start">
            <ItemGroup
              title="Barang Dikembalikan"
              items={entry.oldItems}
              tone="amber"
            />

            <div className="hidden h-full items-center justify-center lg:flex">
              <ArrowRight className="h-3.5 w-3.5 text-[rgb(var(--btp-text-soft))]" />
            </div>

            <ItemGroup
              title="Barang Pengganti"
              items={entry.newItems}
              tone="cyan"
            />
          </div>
        ) : (
          <ItemGroup
            title="Barang Diretur"
            items={entry.oldItems}
            tone="amber"
          />
        )}

        <div className="return-exchange-info-card rounded-xl border p-3.5">
          <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-text-soft))]">
            Informasi
          </p>

          <div className="mt-3 space-y-2.5">
            <DetailRow label="Metode" value={entry.method} />
            <DetailRow label="Status" value={statusLabel(entry)} />
            <DetailRow label="Catatan" value={entry.note} />
          </div>

          <button
            type="button"
            onClick={onOpenSale}
            disabled={!entry.saleId}
            className="mt-4 flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-blue-400/20 bg-blue-500/[0.08] text-[11px] font-black text-blue-200 transition hover:border-blue-400/35 hover:bg-blue-500/[0.13] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Buka Detail Transaksi
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function ItemGroup({
  title,
  items,
  tone,
}: {
  title: string;
  items: HistoryItemLine[];
  tone: "amber" | "cyan";
}) {
  return (
    <div className="return-exchange-item-card overflow-hidden rounded-xl border">
      <div className="return-exchange-item-head flex items-center gap-2 border-b px-3 py-2.5">
        <PackageCheck
          className={`h-3.5 w-3.5 ${
            tone === "amber" ? "text-amber-300" : "text-cyan-300"
          }`}
        />
        <p className="text-[11px] font-black text-[rgb(var(--btp-text))]">{title}</p>
        <span className="return-exchange-item-count number-display ml-auto rounded-full px-1.5 py-0.5 text-[8px] font-black">
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="px-3 py-4 text-center text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
          Detail item belum dikirim oleh API.
        </p>
      ) : (
        <div className="return-exchange-item-list divide-y">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-[11px] font-bold text-[rgb(var(--btp-text))]">
                  {item.name}
                </p>
                <p className="number-display mt-0.5 text-[9px] font-medium text-[rgb(var(--btp-text-soft))]">
                  {item.qty} {item.unit || "unit"} ×{" "}
                  {formatRupiah(item.unitPrice)}
                </p>
              </div>

              <p className="number-display shrink-0 text-[11px] font-black text-[rgb(var(--btp-text))]">
                {formatRupiah(item.total)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[8px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className="mt-0.5 break-words text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
        {value || "-"}
      </p>
    </div>
  );
}

function HistoryLoading() {
  return (
    <div className="return-exchange-list divide-y">
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="grid animate-pulse gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,.95fr)_150px_155px_36px]"
        >
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-white/[0.045]" />
            <div className="space-y-1.5">
              <div className="h-2.5 w-32 rounded bg-white/[0.05]" />
              <div className="h-2 w-20 rounded bg-white/[0.035]" />
            </div>
          </div>
          <div className="h-2.5 w-28 rounded bg-white/[0.04]" />
          <div className="h-2.5 w-24 rounded bg-white/[0.04]" />
          <div className="h-2.5 w-24 rounded bg-white/[0.04] lg:ml-auto" />
        </div>
      ))}
    </div>
  );
}

function HistoryEmpty({ hasFilter }: { hasFilter: boolean }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center px-6 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.025] text-[rgb(var(--btp-text-soft))]">
        <FileClock className="h-5 w-5" />
      </div>

      <p className="text-sm font-black text-[rgb(var(--btp-text-muted))]">
        {hasFilter
          ? "Tidak ada riwayat yang sesuai filter"
          : "Belum ada riwayat retur atau exchange"}
      </p>

      <p className="mt-1.5 max-w-sm text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
        Riwayat muncul setelah transaksi retur atau exchange berhasil diproses.
      </p>
    </div>
  );
}