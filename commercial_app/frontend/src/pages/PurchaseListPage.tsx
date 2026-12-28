import "./studio-procurement.css";
import StudioProcurementNav from "../components/StudioProcurementNav";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import axios from "axios";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock3,
  MoreHorizontal,
  PackagePlus,
  ReceiptText,
  Search,
  Truck,
  Wallet,
  X,
} from "lucide-react";

import { FocusButton, FocusStat } from "../commercialFocus/FocusPrimitives";
import "./transactions-focus.css";
import api from "../api/api";
import { useRememberedListState } from "../hooks/useRememberedListState";

type PurchaseStatus =
  | "UNPAID"
  | "PARTIAL"
  | "PAID"
  | "VOID"
  | string;

type Purchase = {
  id: number;
  supplier_id: number;
  supplier_name: string;
  supplier_invoice?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  grand_total: number;
  paid_amount: number;
  remaining_amount: number;
  payment_status: PurchaseStatus;
};

type PagedPurchaseResponse = {
  purchases: Purchase[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  supplier_filter_name: string | null;
  totals: {
    invoices: number;
    purchases: number;
    debt: number;
    overdue: number;
  };
};

type StatusFilter =
  | "ALL"
  | "UNPAID"
  | "PARTIAL"
  | "PAID"
  | "VOID";

const ROWS_PER_PAGE = 12;

const FILTER_OPTIONS: {
  value: StatusFilter;
  label: string;
}[] = [
  { value: "ALL", label: "Semua" },
  { value: "UNPAID", label: "Belum Lunas" },
  { value: "PARTIAL", label: "Sebagian" },
  { value: "PAID", label: "Lunas" },
  { value: "VOID", label: "Void" },
];

function formatRupiah(
  value: number | string | null | undefined,
) {
  const amount = Number(value || 0);
  const hasDecimals = Math.abs(amount - Math.round(amount)) > 0.0001;

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}
function formatDate(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isOverdue(purchase: Purchase) {
  if (
    !purchase.due_date ||
    ["PAID", "VOID"].includes(purchase.payment_status)
  ) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(purchase.due_date);
  due.setHours(0, 0, 0, 0);

  return due.getTime() < today.getTime();
}

function getStatusLabel(status: PurchaseStatus) {
  if (status === "PAID") return "Lunas";
  if (status === "PARTIAL") return "Sebagian";
  if (status === "VOID") return "Void";
  return "Belum Lunas";
}

function getStatusClass(status: PurchaseStatus) {
  if (status === "PAID") {
    return "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
  }

  if (status === "PARTIAL") {
    return "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text";
  }

  if (status === "VOID") {
    return "bg-slate-500/10 text-[rgb(var(--btp-text-muted))]";
  }

  return "bg-rose-500/10 report-danger-text";
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function PurchaseListSkeleton() {
  return (
    <main className="purchase-list-shell w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-20 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-[420px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
    </main>
  );
}

/*
 * PurchaseListPage manual theme cleanup v1:
 * - Purchase module surfaces, forms, tables, status badges, dropdowns, and modals use theme-aware classes.
 * - Supplier purchase/payment states stay readable in light mode.
 * - Page dropdowns stay below MainLayout dropdowns; modals use global modal layer.
 */

/*
 * PurchaseListPage table alignment fix v2:
 * Header th dan body td dibuat konsisten padding/alignment.
 * Kolom Aksi memakai inline-flex/ml-auto supaya benar-benar rata kanan.
 */
/*
 * PurchaseListPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

export default function PurchaseListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useRememberedListState("purchases:search", "");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useRememberedListState<StatusFilter>("purchases:status", "ALL");
  const [page, setPage] = useRememberedListState("purchases:page", 1);
  const [refreshCount, setRefreshCount] = useState(0);

  const [responseState, setResponseState] = useState<{
    key: string;
    supplierId: number;
    data: PagedPurchaseResponse;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);

  const supplierIdFilter = Number(
    searchParams.get("supplierId") || 0,
  );

  // Debounce tidak membuat seluruh halaman ter-unmount saat mengetik.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const requestKey = useMemo(() => JSON.stringify([
    supplierIdFilter, statusFilter, debouncedSearch, page, refreshCount,
  ]), [supplierIdFilter, statusFilter, debouncedSearch, page, refreshCount]);

  useEffect(() => {
    const controller = new AbortController();

    void api.get<PagedPurchaseResponse>("/purchases/paged", {
      signal: controller.signal,
      params: {
        page,
        page_size: ROWS_PER_PAGE,
        search: debouncedSearch,
        status: statusFilter,
        ...(supplierIdFilter > 0 ? { supplier_id: supplierIdFilter } : {}),
      },
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const normalized: PagedPurchaseResponse = {
        ...data,
        purchases: data.purchases.map((purchase) => ({
          ...purchase,
          grand_total: Number(purchase.grand_total || 0),
          paid_amount: Number(purchase.paid_amount || 0),
          remaining_amount: Number(purchase.remaining_amount || 0),
        })),
        totals: {
          ...data.totals,
          purchases: Number(data.totals.purchases || 0),
          debt: Number(data.totals.debt || 0),
        },
      };
      setResponseState({ key: requestKey, supplierId: supplierIdFilter, data: normalized });
      setErrorState(null);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || axios.isCancel(error)) return;
      setErrorState({
        key: requestKey,
        message: getApiMessage(error, "Data pembelian belum dapat dimuat."),
      });
    });

    return () => controller.abort();
  }, [requestKey, page, debouncedSearch, statusFilter, supplierIdFilter]);

  const currentData = search === debouncedSearch && responseState?.key === requestKey
    ? responseState.data
    : null;
  const loadError = search === debouncedSearch && errorState?.key === requestKey
    ? errorState.message
    : "";
  const loading = currentData === null && !loadError;
  // Pertahankan ringkasan terakhir saat hanya berpindah page/filter,
  // tetapi data baris lama tidak ditampilkan sebagai hasil filter baru.
  const totals = currentData?.totals ??
    (responseState?.supplierId === supplierIdFilter ? responseState.data.totals : null) ?? {
    invoices: 0,
    purchases: 0,
    debt: 0,
    overdue: 0,
  };
  const supplierFilterName = currentData?.supplier_filter_name
    ?? (responseState?.supplierId === supplierIdFilter
      ? responseState.data.supplier_filter_name : null);
  const visiblePurchases = currentData?.purchases ?? [];
  const totalFiltered = currentData?.total ?? 0;
  const totalPages = currentData?.total_pages ?? 1;
  const safePage = currentData?.page ?? page;

  const fetchPurchases = () => setRefreshCount((n) => n + 1);

  const clearSupplierFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("supplierId");
    setSearchParams(next);
    setPage(1);
  };

  if (loading && responseState === null) {
    return <PurchaseListSkeleton />;
  }

  return (
    <main className="studio-procurement purchase-list-shell purchase-list-enter bqf-transactions bqf-purchases-page w-full max-w-none space-y-3">
      <style>{`
        @keyframes purchaseListEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .purchase-list-enter {
          animation: purchaseListEnter 220ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .purchase-list-enter {
            animation: none;
          }
        }
      `}</style>

      <StudioProcurementNav />
      <header className="purchase-redesign-header bqf-transaction-hero btp-redesign-header flex flex-col gap-3 rounded-2xl border p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
            Pembelian
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
            Arsip seluruh nota pembelian supplier.
          </p>
        </div>

        <FocusButton variant="primary" icon={<PackagePlus size={15} />} onClick={() => navigate("/purchase")}>
          Tambah Pembelian
        </FocusButton>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold report-danger-text">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchPurchases()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      {supplierIdFilter > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-primary))]">
              Filter Supplier Aktif
            </p>
            <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
              {supplierFilterName ||
                "Supplier tidak ditemukan"}
            </p>
          </div>

          <button
            type="button"
            onClick={clearSupplierFilter}
            className="cursor-pointer purchase-soft-panel rounded-xl border px-3 py-2 text-[9px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
          >
            Hapus Filter
          </button>
        </div>
      )}

      <section className="purchase-redesign-summary bqf-transaction-stats" aria-label="Ringkasan pembelian supplier">
        <FocusStat label="Total Invoice" value={loading || loadError ? "—" : String(totals.invoices)} note="Tidak termasuk VOID" tone="neutral" icon={<ReceiptText size={17} />} />
        <FocusStat label="Total Pembelian" value={loading || loadError ? "—" : formatRupiah(totals.purchases)} note="Transaksi non-VOID" tone="teal" icon={<Wallet size={17} />} />
        <FocusStat label="Sisa Hutang" value={loading || loadError ? "—" : formatRupiah(totals.debt)} note="Dikelola di Hutang Supplier" tone="amber" icon={<AlertTriangle size={17} />} />
        <FocusStat label="Jatuh Tempo Lewat" value={loading || loadError ? "—" : String(totals.overdue)} note="Invoice melewati tanggal jatuh tempo" tone="blue" icon={<Clock3 size={17} />} />
      </section>

      <section className="live6-search-first purchase-redesign-filter bqf-transaction-filter-panel btp-redesign-section space-y-4 rounded-2xl border p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search
              size={15}
              className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]"
            />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Cari supplier atau nota supplier..."
              aria-label="Cari pembelian supplier"
              className="btp-redesign-input bqf-transaction-search h-10 w-full rounded-xl border pl-8 pr-9 text-xs font-bold outline-none transition"
            />

            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text-muted))]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {loading ? "Memuat..." : totalFiltered} pembelian ditemukan
          </p>
        </div>

        <div className="live6-status-filters flex gap-1 overflow-x-auto border-b border-[rgb(var(--btp-border))]">
          {FILTER_OPTIONS.map((option) => {
            const active = option.value === statusFilter;

            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter(option.value);
                  setPage(1);
                }}
                className={`relative shrink-0 cursor-pointer px-2.5 py-2.5 text-[11px] font-black transition ${
                  active
                    ? "text-[rgb(var(--btp-primary))]"
                    : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                }`}
              >
                {option.label}

                <span
                  className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] transition ${
                    active
                      ? "scale-x-100 opacity-100"
                      : "scale-x-0 opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>

      {loading ? (
        <div className="flex min-h-[220px] items-center justify-center border-y border-[rgb(var(--btp-border))] text-xs text-[rgb(var(--btp-text-muted))]">
          Memuat daftar pembelian...
        </div>
      ) : visiblePurchases.length === 0 ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] px-6 text-center">
          <ReceiptText size={22} className="text-[rgb(var(--btp-text-soft))]" />
          <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
            Pembelian tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Ubah pencarian atau filter untuk melihat invoice lain.
          </p>
        </div>
      ) : (
        <>
          <div className="purchase-redesign-table bqf-transaction-list btp-redesign-table-wrap hidden overflow-hidden rounded-2xl border lg:block">
            <table className="purchase-list-table bqf-transaction-table w-full table-fixed text-left">
              <colgroup>
                <col className="w-[22%]" />
                <col className="w-[18%]" />
                <col className="w-[14%]" />
                <col className="w-[16%]" />
                <col className="w-[14%]" />
                <col className="w-[11%]" />
                <col className="w-[5%]" />
              </colgroup>

              <thead className="sticky top-0 z-10 purchase-table-head backdrop-blur">
                <tr className="purchase-list-table-head-row border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  <th className="purchase-list-th px-3 py-3 text-left">Supplier</th>
                  <th className="purchase-list-th px-3 py-3 text-left">Nota Supplier</th>
                  <th className="purchase-list-th px-3 py-3 text-left">Tanggal</th>
                  <th className="purchase-list-th px-3 py-3 text-right">Total</th>
                  <th className="purchase-list-th px-3 py-3 text-right">Sisa</th>
                  <th className="purchase-list-th px-3 py-3 text-center">Status</th>
                  <th className="purchase-list-th px-3 py-3 text-right">Aksi</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[rgb(var(--btp-border))]">
                {visiblePurchases.map((purchase) => {
                  const overdue = isOverdue(purchase);

                  return (
                    <tr
                      key={purchase.id}
                      onClick={() =>
                        navigate(`/purchases/${purchase.id}`)
                      }
                      className="group cursor-pointer transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    >
                      <td className="purchase-list-td px-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                            <Truck size={15} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-[rgb(var(--btp-text))] group-hover:text-[rgb(var(--btp-text))]">
                              {purchase.supplier_name}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="purchase-list-td px-3 py-3">
                        <p className="truncate text-xs font-black text-[rgb(var(--btp-primary))]">
                          {purchase.supplier_invoice || "-"}
                        </p>
                      </td>

                      <td className="purchase-list-td px-3 py-3">
                        <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                          {formatDate(purchase.created_at)}
                        </p>
                        <p
                          className={`mt-1 truncate text-[9px] font-semibold ${
                            overdue
                              ? "report-danger-text"
                              : "text-[rgb(var(--btp-text-soft))]"
                          }`}
                        >
                          {purchase.due_date
                            ? `Jatuh tempo ${formatDate(
                                purchase.due_date,
                              )}`
                            : "Tanpa jatuh tempo"}
                        </p>
                      </td>

                      <td className="purchase-list-td px-3 py-3 text-right">
                        <p className="number-display truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {formatRupiah(purchase.grand_total)}
                        </p>
                      </td>

                      <td className="purchase-list-td px-3 py-3 text-right">
                        <p
                          className={`number-display truncate text-xs font-black ${
                            purchase.remaining_amount > 0
                              ? "report-danger-text"
                              : "btp-success-readable-text"
                          }`}
                        >
                          {formatRupiah(
                            purchase.remaining_amount,
                          )}
                        </p>
                      </td>

                      <td className="purchase-list-td px-3 py-3 text-center">
                        <span
                          className={`inline-flex rounded-lg px-2.5 py-1 text-[8px] font-black uppercase ${getStatusClass(
                            purchase.payment_status,
                          )}`}
                        >
                          {getStatusLabel(
                            purchase.payment_status,
                          )}
                        </span>
                      </td>

                      <td
                        className="purchase-list-td purchase-list-action-cell px-3 py-3 text-right"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/purchases/${purchase.id}`,
                            )
                          }
                          className="ml-auto inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))] lg:hidden">
            {visiblePurchases.map((purchase) => (
              <button
                key={purchase.id}
                type="button"
                onClick={() =>
                  navigate(`/purchases/${purchase.id}`)
                }
                className="block w-full cursor-pointer space-y-3 py-4 text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                      {purchase.supplier_name}
                    </p>
                    <p className="mt-1 truncate text-[10px] font-black text-[rgb(var(--btp-primary))]">
                      {purchase.supplier_invoice || "-"}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-lg px-2 py-1 text-[8px] font-black uppercase ${getStatusClass(
                      purchase.payment_status,
                    )}`}
                  >
                    {getStatusLabel(
                      purchase.payment_status,
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-[10px]">
                  <div>
                    <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                      Total
                    </p>
                    <p className="number-display mt-1 font-black text-[rgb(var(--btp-text-muted))]">
                      {formatRupiah(purchase.grand_total)}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                      Sisa
                    </p>
                    <p className="number-display mt-1 font-black report-danger-text">
                      {formatRupiah(
                        purchase.remaining_amount,
                      )}
                    </p>
                  </div>
                </div>

                <p className="text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  {formatDate(purchase.created_at)}
                  {purchase.due_date
                    ? ` · jatuh tempo ${formatDate(
                        purchase.due_date,
                      )}`
                    : ""}
                </p>
              </button>
            ))}
          </div>
        </>
      )}

      {totalFiltered > 0 && !loading && (
        <footer className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
            Menampilkan {(safePage - 1) * ROWS_PER_PAGE + 1}–
            {Math.min(
              safePage * ROWS_PER_PAGE,
              totalFiltered,
            )}{" "}
            dari {totalFiltered} pembelian
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.max(1, current - 1),
                )
              }
              disabled={safePage <= 1}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowLeft size={14} />
            </button>

            <span className="min-w-20 text-center text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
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
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      )}
    </main>
  );
}