import "./studio-inventory.css";
import StudioInventoryNav from "../components/StudioInventoryNav";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ElementType,
} from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardList,
  History,
  Package,
  RefreshCcw,
  Search,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";

import { FocusButton, FocusStat } from "../commercialFocus/FocusPrimitives";
import "./stock-movement-focus.css";
import api from "../api/api";

type StockMovement = {
  id: number;
  product_id: number;
  product_name: string;
  type: "IN" | "OUT" | "ADJUSTMENT";
  source: string;
  qty: number;
  before_stock?: number | null;
  after_stock?: number | null;
  note?: string | null;
  created_by?: string | null;
  created_at: string;
};

type StockMovementApiResponse = {
  id: number;
  product_id?: number | null;
  product_name?: string | null;
  movement_type?: string | null;
  reference_type?: string | null;
  qty?: number | string | null;
  before_stock?: number | string | null;
  after_stock?: number | string | null;
  notes?: string | null;
  note?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  products?: (ProductLookupItem & {
    name?: string | null;
    product_name?: string | null;
  }) | null;
  users?: {
    name?: string | null;
  } | null;
};

type ProductUnitApiResponse = {
  unit_name?: string | null;
  conversion_qty?: number | string | null;
};

type ProductLookupItem = {
  id: number;
  base_unit?: string | null;
  stock_display_unit?: string | null;
  product_units?: ProductUnitApiResponse[] | null;
};

type StockMovementPagedResult = {
  data: StockMovementApiResponse[];
  pagination: {
    page: number;
    pageSize: number;
    totalPages: number;
    total: number;
  };
  summary: {
    total: number;
    incoming: number;
    outgoing: number;
    adjustments: number;
  };
};

type MovementTypeFilter = "ALL" | "IN" | "OUT" | "ADJUSTMENT";

type FilterOption<T extends string> = {
  value: T;
  label: string;
  note?: string;
};

const ROWS_PER_PAGE = 14;

const TYPE_OPTIONS: FilterOption<MovementTypeFilter>[] = [
  { value: "ALL", label: "Semua Tipe", note: "Tampilkan seluruh mutasi" },
  { value: "IN", label: "Barang Masuk", note: "Stok bertambah" },
  { value: "OUT", label: "Barang Keluar", note: "Stok berkurang" },
  {
    value: "ADJUSTMENT",
    label: "Adjustment",
    note: "Penyesuaian stok manual",
  },
];

const SOURCE_OPTIONS: FilterOption<string>[] = [
  { value: "ALL", label: "Semua Sumber", note: "Seluruh aktivitas stok" },
  { value: "PURCHASE", label: "Pembelian" },
  { value: "PURCHASE_VOID", label: "Void Pembelian" },
  { value: "PURCHASE_EDIT", label: "Edit Pembelian" },
  {
    value: "PURCHASE_EDIT_REVERSE",
    label: "Reverse Edit Pembelian",
  },
  { value: "SALE", label: "Penjualan" },
  { value: "SALE_VOID", label: "Void Penjualan" },
  { value: "RETURN", label: "Retur Customer" },
  { value: "EXCHANGE", label: "Tukar Barang" },
  { value: "SUPPLIER_RETURN", label: "Retur Supplier" },
  {
    value: "SUPPLIER_RETURN_CANCEL",
    label: "Cancel Retur Supplier",
  },
  {
    value: "SUPPLIER_RETURN_REPLACEMENT",
    label: "Retur Dikembalikan",
  },
  { value: "STOCK_ADJUSTMENT", label: "Stock Adjustment" },
  { value: "ADJUSTMENT", label: "Adjustment" },
  { value: "MANUAL", label: "Manual" },
];

function formatDate(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeUnitName(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

function formatStockNumber(value: number) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function getStockQuantityLines(
  value: number | null | undefined,
  product?: ProductLookupItem,
) {
  const qty = Number(value || 0);
  const baseUnit = normalizeUnitName(product?.base_unit) || "PCS";
  const preferredUnitName =
    normalizeUnitName(product?.stock_display_unit) || baseUnit;

  const units = (product?.product_units || [])
    .map((unit) => ({
      unit_name: normalizeUnitName(unit.unit_name),
      conversion_qty: Number(unit.conversion_qty || 0),
    }))
    .filter((unit) => unit.unit_name && unit.conversion_qty > 0);

  if (units.length <= 1) {
    return [
      {
        qty,
        unit: baseUnit,
      },
    ];
  }

  const preferredUnit =
    units.find((unit) => unit.unit_name === preferredUnitName) ||
    units.find((unit) => unit.unit_name === baseUnit) ||
    units[0];

  const alternateUnit =
    units.find((unit) => unit.unit_name !== preferredUnit.unit_name) || null;

  const lines = [
    {
      qty: qty / preferredUnit.conversion_qty,
      unit: preferredUnit.unit_name,
    },
  ];

  if (alternateUnit) {
    lines.push({
      qty: qty / alternateUnit.conversion_qty,
      unit: alternateUnit.unit_name,
    });
  }

  return lines;
}

function QuantityDisplay({
  value,
  product,
  toneClass = "text-slate-200",
  sign = "",
}: {
  value: number | null | undefined;
  product?: ProductLookupItem;
  toneClass?: string;
  sign?: "" | "+" | "-";
}) {
  if (value == null) {
    return (
      <p className="number-display text-xs font-black text-slate-400">
        —
      </p>
    );
  }

  const lines = getStockQuantityLines(value, product);

  return (
    <div className="text-right">
      {lines.map((line, index) => (
        <p
          key={`${line.unit}-${index}`}
          className={
            index === 0
              ? `number-display text-xs font-black ${toneClass}`
              : "number-display mt-0.5 text-[9px] font-bold text-slate-600"
          }
        >
          {sign}
          {formatStockNumber(line.qty)} {line.unit}
        </p>
      ))}
    </div>
  );
}

function getSourceLabel(source: string) {
  const labels: Record<string, string> = {
    PURCHASE: "Pembelian",
    PURCHASE_VOID: "Void Pembelian",
    PURCHASE_EDIT: "Edit Pembelian",
    PURCHASE_EDIT_REVERSE: "Reverse Edit Pembelian",
    SALE: "Penjualan",
    SALE_VOID: "Void Penjualan",
    RETURN: "Retur Customer",
    EXCHANGE: "Tukar Barang",
    SUPPLIER_RETURN: "Retur Supplier",
    SUPPLIER_RETURN_CANCEL: "Cancel Retur Supplier",
    SUPPLIER_RETURN_REPLACEMENT: "Retur Dikembalikan",
    STOCK_ADJUSTMENT: "Stock Adjustment",
    ADJUSTMENT: "Adjustment",
    MANUAL: "Manual",
  };

  return labels[source] || source;
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function MovementIcon({
  type,
  size = 15,
}: {
  type: StockMovement["type"];
  size?: number;
}) {
  if (type === "IN") {
    return <ArrowDownLeft size={size} />;
  }

  if (type === "OUT") {
    return <ArrowUpRight size={size} />;
  }

  return <RefreshCcw size={size} />;
}

function FilterDropdown<T extends string>({
  value,
  options,
  onChange,
  icon: Icon,
}: {
  value: T;
  options: FilterOption<T>[];
  onChange: (value: T) => void;
  icon: ElementType;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const selected =
    options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        ref.current &&
        !ref.current.contains(event.target as Node)
      ) {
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
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-10 min-w-[150px] cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 text-left transition ${
          open
            ? "border-cyan-400/30 bg-cyan-400/[0.055]"
            : "border-white/[0.08] bg-white/[0.025] hover:border-white/[0.13] hover:bg-white/[0.04]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon
            size={14}
            className={open ? "text-cyan-300" : "text-slate-600"}
          />
          <span className="min-w-0">
            <span
              className={`block truncate text-[10px] font-black ${
                open ? "text-cyan-300" : "text-slate-300"
              }`}
            >
              {selected.label}
            </span>
            {selected.note && (
              <span className="mt-0.5 block truncate text-[8px] font-semibold text-slate-700">
                {selected.note}
              </span>
            )}
          </span>
        </span>

        <ChevronDown
          size={13}
          className={`shrink-0 text-slate-600 transition-transform ${
            open ? "rotate-180 text-cyan-300" : ""
          }`}
        />
      </button>

      {open && (
        <div className="stock-dropdown-enter absolute right-0 z-[120] mt-2 w-[260px] overflow-hidden rounded-2xl border border-white/[0.10] bg-[#070b12] p-1.5 shadow-[0_28px_80px_rgba(0,0,0,0.68)]">
          <div className="max-h-72 overflow-y-auto overscroll-contain">
            {options.map((option) => {
              const active = option.value === value;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-cyan-400/[0.10]"
                      : "hover:bg-white/[0.05]"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-xs font-black ${
                        active ? "text-cyan-300" : "text-slate-300"
                      }`}
                    >
                      {option.label}
                    </span>
                    {option.note && (
                      <span className="mt-1 block text-[9px] font-semibold text-slate-600">
                        {option.note}
                      </span>
                    )}
                  </span>

                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                      active
                        ? "bg-cyan-400 text-slate-950"
                        : "text-transparent"
                    }`}
                  >
                    <Check size={13} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function StockPageSkeleton() {
  return (
    <main className="w-full max-w-none space-y-3 text-slate-100">
      <div className="h-12 animate-pulse rounded-2xl bg-white/[0.025]" />
      <div className="h-20 animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
      <div className="h-12 animate-pulse rounded-xl bg-white/[0.025]" />
      <div className="h-[420px] animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
    </main>
  );
}

/*
 * StockMovementPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

/*
 * StockMovement button contrast fix v6:
 * - Stock Adjustment action button uses theme foreground so accent purple stays readable.
 *
 * StockMovement global filter opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function StockMovementPage() {
  const navigate = useNavigate();

  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [productLookup, setProductLookup] = useState<Record<number, ProductLookupItem>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const fetchedOnce = useRef(false);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] =
    useState<MovementTypeFilter>("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: ROWS_PER_PAGE,
    totalPages: 1,
    total: 0,
  });
  const [totals, setTotals] = useState({
    total: 0,
    incoming: 0,
    outgoing: 0,
    adjustments: 0,
  });

  // Debounce mencegah request pada setiap ketukan keyboard.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const fetchMovements = useCallback(async (signal?: AbortSignal) => {
    try {
      if (!fetchedOnce.current) setLoading(true);
      else setRefreshing(true);
      setLoadError("");

      const response = await api.get<StockMovementPagedResult>(
        "/stocks/movements/paged",
        {
          params: {
            page,
            page_size: ROWS_PER_PAGE,
            search: debouncedSearch,
            type: typeFilter,
            source: sourceFilter,
          },
          signal,
        },
      );
      if (signal?.aborted) return;

      const rawData = response.data.data || [];
      const productMap: Record<number, ProductLookupItem> = {};
      for (const movement of rawData) {
        const product = movement.products;
        const productId = Number(movement.product_id || 0);
        if (!product || !productId) continue;
        productMap[productId] = {
          id: productId,
          base_unit: product.base_unit || null,
          stock_display_unit: product.stock_display_unit || null,
          product_units: product.product_units || [],
        };
      }

      const normalized: StockMovement[] = rawData.map((item) => ({
        id: item.id,
        product_id: item.product_id || 0,
        product_name:
          item.product_name ||
          item.products?.name ||
          item.products?.product_name ||
          "-",
        type:
          item.movement_type === "IN"
            ? "IN"
            : item.movement_type === "OUT"
            ? "OUT"
            : "ADJUSTMENT",
        source: item.reference_type || "MANUAL",
        qty: Number(item.qty || 0),
        before_stock:
          item.before_stock == null ? null : Number(item.before_stock),
        after_stock:
          item.after_stock == null ? null : Number(item.after_stock),
        note: item.notes || item.note || null,
        created_by: item.users?.name || item.created_by || null,
        created_at: item.created_at || new Date().toISOString(),
      }));

      setProductLookup(productMap);
      setMovements(normalized);
      setPagination(response.data.pagination);
      setTotals(response.data.summary);
      fetchedOnce.current = true;
    } catch (error) {
      if (signal?.aborted || axios.isCancel(error)) return;
      console.error("Gagal mengambil mutasi stok:", error);
      setLoadError(getApiMessage(error, "Gagal mengambil mutasi stok."));
      // Jangan tampilkan data lama di bawah filter baru saat request gagal.
      setMovements([]);
      setProductLookup({});
      setPagination({ page: 1, pageSize: ROWS_PER_PAGE, totalPages: 1, total: 0 });
      setTotals({ total: 0, incoming: 0, outgoing: 0, adjustments: 0 });
      fetchedOnce.current = true;
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [page, debouncedSearch, typeFilter, sourceFilter]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchMovements(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchMovements]);

  const totalPages = pagination.totalPages;
  const safePage = pagination.page;
  const visibleMovements = movements;

  if (loading) {
    return <StockPageSkeleton />;
  }

  return (
    <main className="studio-inventory live-inventory-page stock-movement-redesign bqf-stock-movements stock-page-enter w-full max-w-none space-y-3">
      <style>{`
        @keyframes stockPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes stockDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .stock-page-enter {
          animation: stockPageEnter 220ms ease-out both;
        }

        .stock-dropdown-enter {
          transform-origin: top;
          animation: stockDropdownEnter 170ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .stock-page-enter,
          .stock-dropdown-enter {
            animation: none;
          }
        }
      `}</style>

      <StudioInventoryNav />
      <header className="bqf-stock-header">
        <div className="bqf-stock-header-copy">
          <h1>Mutasi stok</h1>
          <p>Riwayat perpindahan stok, penjualan, retur, pembelian, dan penyesuaian dalam satu tampilan.</p>
        </div>
        <FocusButton
          variant="primary"
          icon={<SlidersHorizontal size={15} />}
          onClick={() => navigate("/stock-adjustment")}
        >
          Koreksi stok
        </FocusButton>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchMovements()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="bqf-stock-summary live-movement-metrics" aria-label="Ringkasan mutasi sesuai filter aktif">
        <FocusStat label="Total mutasi" value={loading || loadError ? "—" : totals.total.toLocaleString("id-ID")} icon={<History size={17} />} note="Jumlah kejadian sesuai filter" tone="neutral" />
        <FocusStat label="Barang masuk" value={loading || loadError ? "—" : totals.incoming.toLocaleString("id-ID")} icon={<ArrowDownLeft size={17} />} note="Jumlah kejadian, bukan total kuantitas" tone="teal" />
        <FocusStat label="Barang keluar" value={loading || loadError ? "—" : totals.outgoing.toLocaleString("id-ID")} icon={<ArrowUpRight size={17} />} note="Jumlah kejadian, berbagai satuan" tone="blue" />
        <FocusStat label="Adjustment" value={loading || loadError ? "—" : totals.adjustments.toLocaleString("id-ID")} icon={<RefreshCcw size={17} />} note="Riwayat penyesuaian" tone="amber" />
      </section>

      <section className="stock-redesign-filter bqf-stock-filterbar btp-redesign-section flex flex-col gap-3 rounded-2xl border p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-md">
          <Search
            size={15}
            className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-slate-600"
          />
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Cari produk, sumber, pengguna atau catatan..."
            aria-label="Cari mutasi stok"
            className="btp-redesign-input h-11 w-full rounded-xl border pl-8 pr-9 text-xs font-bold outline-none transition"
          />

          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
              className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/[0.05] hover:text-slate-300"
              aria-label="Hapus pencarian mutasi stok"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <FilterDropdown
            value={typeFilter}
            options={TYPE_OPTIONS}
            icon={ClipboardList}
            onChange={(value) => {
              setTypeFilter(value);
              setPage(1);
            }}
          />

          <FilterDropdown
            value={sourceFilter}
            options={SOURCE_OPTIONS}
            icon={Package}
            onChange={(value) => {
              setSourceFilter(value);
              setPage(1);
            }}
          />
        </div>
      </section>

      {refreshing && (
        <p className="text-[10px] font-semibold text-cyan-300" role="status">
          Memperbarui hasil mutasi...
        </p>
      )}

      {visibleMovements.length === 0 ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center border-y border-white/[0.07] px-6 text-center">
          <Package size={22} className="text-slate-600" />
          <p className="mt-4 text-sm font-black text-slate-300">
            Mutasi stok tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-600">
            Ubah pencarian atau filter untuk melihat aktivitas lain.
          </p>
        </div>
      ) : (
        <div className="stock-redesign-table bqf-stock-table btp-redesign-table-wrap overflow-x-auto rounded-2xl border">
          <table className="studio-movement-table w-full min-w-[1120px] text-left" role="table" aria-label="Riwayat mutasi stok">
            <thead className="bqf-stock-table-head btp-redesign-table-head sticky top-0 z-10 backdrop-blur">
              <tr className="border-b border-white/[0.08] text-[9px] font-black uppercase tracking-[0.10em] text-slate-600">
                <th className="px-2.5 py-2.5">Tanggal</th>
                <th className="px-2.5 py-2.5">Produk</th>
                <th className="px-2.5 py-2.5 text-center">Tipe</th>
                <th className="px-2.5 py-2.5">Sumber</th>
                <th className="px-2.5 py-2.5 text-right">Qty</th>
                <th className="px-2.5 py-2.5 text-right">Sebelum</th>
                <th className="px-2.5 py-2.5 text-right">Sesudah</th>
                <th className="px-2.5 py-2.5">User</th>
                <th className="px-2.5 py-2.5">Catatan</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-white/[0.06]">
              {visibleMovements.map((item) => {
                const typeClass =
                  item.type === "IN"
                    ? "bg-emerald-500/[0.07] text-emerald-300 ring-emerald-400/15"
                    : item.type === "OUT"
                    ? "bg-rose-500/[0.07] text-rose-300 ring-rose-400/15"
                    : "bg-amber-500/[0.07] text-amber-300 ring-amber-400/15";

                const qtyClass =
                  item.type === "IN"
                    ? "text-emerald-300"
                    : item.type === "OUT"
                    ? "text-rose-300"
                    : "text-amber-300";

                return (
                  <tr
                    role="row"
                    key={item.id}
                    className="group transition duration-150 hover:bg-white/[0.025]"
                  >
                    <td role="cell" data-label="Tanggal" className="px-2.5 py-2.5">
                      <p className="whitespace-nowrap text-[10px] font-bold text-slate-500">
                        {formatDate(item.created_at)}
                      </p>
                    </td>

                    <td role="cell" data-label="Produk" className="px-2.5 py-2.5">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/[0.07] text-cyan-300 ring-1 ring-cyan-400/15">
                          <Package size={15} />
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[220px] truncate text-xs font-black text-slate-200 group-hover:text-white">
                            {item.product_name}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-slate-700">
                            Product ID #{item.product_id}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td role="cell" data-label="Tipe" className="px-2.5 py-2.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[9px] font-black ring-1 ${typeClass}`}
                      >
                        <MovementIcon type={item.type} size={12} />
                        {item.type === "IN"
                          ? "Masuk"
                          : item.type === "OUT"
                          ? "Keluar"
                          : "Adjustment"}
                      </span>
                    </td>

                    <td role="cell" data-label="Sumber" className="px-2.5 py-2.5">
                      <span className="inline-flex rounded-lg bg-blue-500/[0.07] px-2.5 py-1 text-[9px] font-black text-blue-300">
                        {getSourceLabel(item.source)}
                      </span>
                    </td>

                    <td role="cell" data-label="Qty" className="px-2.5 py-2.5 text-right">
                      <QuantityDisplay
                        value={item.qty}
                        product={productLookup[item.product_id]}
                        toneClass={qtyClass}
                        sign={
                          item.type === "IN"
                            ? "+"
                            : item.type === "OUT"
                            ? "-"
                            : ""
                        }
                      />
                    </td>

                    <td role="cell" data-label="Sebelum" className="px-2.5 py-2.5 text-right">
                      <QuantityDisplay
                        value={item.before_stock}
                        product={productLookup[item.product_id]}
                        toneClass="text-slate-400"
                      />
                    </td>

                    <td role="cell" data-label="Sesudah" className="px-2.5 py-2.5 text-right">
                      <QuantityDisplay
                        value={item.after_stock}
                        product={productLookup[item.product_id]}
                        toneClass="text-slate-200"
                      />
                    </td>

                    <td role="cell" data-label="User" className="px-2.5 py-2.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
                        <UserRound size={13} className="text-slate-700" />
                        {item.created_by || "-"}
                      </div>
                    </td>

                    <td role="cell" data-label="Catatan" className="px-2.5 py-2.5">
                      <p className="max-w-[260px] line-clamp-2 text-[10px] font-semibold leading-4 text-slate-600">
                        {item.note || "-"}
                      </p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totals.total > 0 && (
        <footer className="bqf-stock-pagination flex flex-col gap-3 border-b border-white/[0.08] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-slate-600">
            Menampilkan {(safePage - 1) * ROWS_PER_PAGE + 1}–
            {Math.min(
              safePage * ROWS_PER_PAGE,
              pagination.total,
            )}{" "}
            dari {pagination.total} mutasi
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
              }
              disabled={safePage <= 1}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowLeft size={14} />
            </button>

            <span className="min-w-20 text-center text-[10px] font-black text-slate-400">
              {safePage} / {totalPages}
            </span>

            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.min(totalPages, current + 1),
                )
              }
              disabled={safePage >= totalPages}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      )}
    </main>
  );
}