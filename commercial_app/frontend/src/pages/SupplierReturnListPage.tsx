import "./studio-procurement.css";
import StudioProcurementNav from "../components/StudioProcurementNav";
import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  PlusCircle,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";

import { FocusStat } from "../commercialFocus/FocusPrimitives";
import "./procurement-focus.css";
import api from "../api/api";
import { useToast } from "../components/ui/toast-context";

type SupplierReturnStatus = "PENDING" | "RESOLVED" | "CANCELLED" | string;
type SupplierReturnFilter = "ALL" | "PENDING" | "RESOLVED" | "CANCELLED";

type SupplierReturn = {
  id: number;
  return_number: string | null;
  total_return: number | string;
  status: SupplierReturnStatus;
  resolution_type?: string | null;
  notes?: string | null;
  created_at?: string | null;
  suppliers?: {
    supplier_name?: string | null;
  } | null;
  supplier_return_items?: unknown[];
};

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

function getStatusBadge(status: SupplierReturnStatus) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "RESOLVED") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/[0.08] px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] text-emerald-300">
        <CheckCircle2 size={12} />
        Selesai
      </span>
    );
  }

  if (normalized === "CANCELLED") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-500/20 bg-slate-500/[0.08] px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-muted))]">
        <XCircle size={12} />
        Dibatalkan
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/20 bg-amber-400/[0.08] px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] text-amber-300">
      <Clock3 size={12} />
      Pending
    </span>
  );
}

function getStatusTone(status: SupplierReturnStatus) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "RESOLVED") {
    return "border-emerald-400/18 bg-emerald-400/[0.035]";
  }

  if (normalized === "CANCELLED") {
    return "border-slate-500/18 bg-white/[0.018] opacity-80";
  }

  return "border-amber-400/18 bg-amber-400/[0.035]";
}

/*
 * SupplierReturnList compact metric button fix v6:
 * - Status metric/filter section is more compact.
 * - Primary add button uses theme foreground so accent purple stays readable.
 *
 * SupplierReturnList compact filter/readability fix v3:
 * - Overview/filter strip is made compact.
 * - Text readability in light mode is handled by global solid UI CSS.
 *
 * SupplierReturnListPage redesign light v2:
 * - Layout dibuat lebih section-based dan tidak memakai sidebar filter tinggi.
 * - Summary/filter/list dibuat sebagai board yang lebih smooth.
 * - Business logic unchanged.
 */
export default function SupplierReturnListPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [returns, setReturns] = useState<SupplierReturn[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<SupplierReturnFilter>("ALL");

  const fetchReturns = useCallback(async () => {
    try {
      setLoading(true);

      const response = await api.get("/supplier-returns");

      setReturns(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal mengambil retur supplier"
        : "Gagal mengambil retur supplier";

      toast.error("Gagal mengambil retur supplier", message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchReturns();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchReturns]);

  const summary = useMemo(() => {
    const activeReturns = returns.filter(
      (item) => String(item.status || "").toUpperCase() !== "CANCELLED",
    );

    return {
      totalValue: activeReturns.reduce(
        (sum, item) => sum + Number(item.total_return || 0),
        0,
      ),
      pending: returns.filter(
        (item) => String(item.status || "").toUpperCase() === "PENDING",
      ).length,
      resolved: returns.filter(
        (item) => String(item.status || "").toUpperCase() === "RESOLVED",
      ).length,
      cancelled: returns.filter(
        (item) => String(item.status || "").toUpperCase() === "CANCELLED",
      ).length,
      totalItems: returns.reduce(
        (sum, item) => sum + Number(item.supplier_return_items?.length || 0),
        0,
      ),
    };
  }, [returns]);

  const filteredReturns = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return returns.filter((item) => {
      const normalizedStatus = String(item.status || "").toUpperCase();
      const matchesStatus =
        activeFilter === "ALL" || normalizedStatus === activeFilter;
      const matchesSearch =
        !keyword ||
        String(item.return_number || `SR-${item.id}`).toLowerCase().includes(keyword) ||
        String(item.suppliers?.supplier_name || "").toLowerCase().includes(keyword) ||
        String(item.notes || "").toLowerCase().includes(keyword) ||
        String(item.resolution_type || "").toLowerCase().includes(keyword);

      return matchesStatus && matchesSearch;
    });
  }, [activeFilter, returns, search]);

  const filters: { value: SupplierReturnFilter; label: string; count: number }[] = [
    { value: "ALL", label: "Semua", count: returns.length },
    { value: "PENDING", label: "Pending", count: summary.pending },
    { value: "RESOLVED", label: "Selesai", count: summary.resolved },
    { value: "CANCELLED", label: "Batal", count: summary.cancelled },
  ];

  return (
    <main className="studio-procurement supplier-return-list-redesign supplier-return-page-enter bqf-procurement bqf-supplier-return-list btp-page-workspace max-w-none">
      <style>{`
        @keyframes supplierReturnPageEnter {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes supplierReturnCardEnter {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .supplier-return-page-enter {
          animation: supplierReturnPageEnter 220ms ease-out both;
        }

        .supplier-return-card-enter {
          animation: supplierReturnCardEnter 200ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .supplier-return-page-enter,
          .supplier-return-card-enter {
            animation: none;
          }
        }
      `}</style>

      <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col gap-4">
        <StudioProcurementNav />
        <section className="supplier-return-list-hero bqfp-hero btp-redesign-header flex shrink-0 flex-col gap-3 rounded-2xl border p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-[9px] font-black text-[rgb(var(--btp-text-muted))]">
                {loading ? "Memuat…" : `${returns.length} retur tercatat`}
              </span>
            </div>

            <h1 className="mt-1 text-base font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-xl">
              Retur Supplier
            </h1>
            <p className="mt-0.5 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))] sm:text-xs">
              Pantau pending, resolve, dan detail retur barang ke supplier.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => void fetchReturns()}
              disabled={loading}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-[11px] font-black text-[rgb(var(--btp-text))] transition hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={13} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => navigate("/supplier-returns/create")}
              className="supplier-return-primary-action inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-3 text-[11px] font-black text-[rgb(var(--btp-primary-foreground))] transition hover:brightness-110"
            >
              <PlusCircle size={13} />
              Buat Retur
            </button>
          </div>
        </section>

        <div className="supplier-return-list-layout grid min-h-0 w-full min-w-0 flex-1 gap-4 overflow-visible">
          <section className="live6-return-overview supplier-return-list-overview supplier-return-list-overview-compact bqfp-overview btp-redesign-section grid gap-3 rounded-2xl border p-3 md:grid-cols-[1.05fr_1.6fr] xl:grid-cols-[1.05fr_1.6fr_0.95fr]">
            <div className="bqfp-overview-stat">
              <FocusStat
                label="Nilai Retur Aktif"
                value={loading ? "—" : formatRupiah(summary.totalValue)}
                note="Tidak termasuk retur dibatalkan"
                tone="amber"
              />
            </div>

            <div className="supplier-return-status-grid grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-pressed={activeFilter === "PENDING"}
                onClick={() => setActiveFilter("PENDING")}
                className={cn(
                  "supplier-return-status-mini rounded-xl border p-2 text-left transition hover:-translate-y-0.5",
                  activeFilter === "PENDING"
                    ? "border-amber-400/25 bg-amber-400/[0.08]"
                    : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.04]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Pending
                  </p>
                  <AlertTriangle size={13} className="text-amber-300" />
                </div>
                <p className="number-display mt-1 text-base font-black text-amber-300">
                  {summary.pending}
                </p>
              </button>

              <button
                type="button"
                aria-pressed={activeFilter === "RESOLVED"}
                onClick={() => setActiveFilter("RESOLVED")}
                className={cn(
                  "supplier-return-status-mini rounded-xl border p-2 text-left transition hover:-translate-y-0.5",
                  activeFilter === "RESOLVED"
                    ? "border-emerald-400/25 bg-emerald-400/[0.08]"
                    : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.04]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Selesai
                  </p>
                  <CheckCircle2 size={13} className="text-emerald-300" />
                </div>
                <p className="number-display mt-1 text-base font-black text-emerald-300">
                  {summary.resolved}
                </p>
              </button>

              <button
                type="button"
                aria-pressed={activeFilter === "CANCELLED"}
                onClick={() => setActiveFilter("CANCELLED")}
                className={cn(
                  "supplier-return-status-mini rounded-xl border p-2 text-left transition hover:-translate-y-0.5",
                  activeFilter === "CANCELLED"
                    ? "border-slate-400/20 bg-white/[0.06]"
                    : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.04]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Batal
                  </p>
                  <XCircle size={13} className="text-[rgb(var(--btp-text-muted))]" />
                </div>
                <p className="number-display mt-1 text-base font-black text-[rgb(var(--btp-text))]">
                  {summary.cancelled}
                </p>
              </button>
            </div>

            <div className="supplier-return-filter-card supplier-return-filter-card-compact rounded-2xl border">
              <div className="border-b border-white/[0.07] px-4 py-3">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-muted))]">
                  Filter Status
                </p>
              </div>

              <div className="grid gap-1.5 p-2">
                {filters.map((filter) => {
                  const active = activeFilter === filter.value;

                  return (
                    <button
                      key={filter.value}
                      type="button"
                      onClick={() => setActiveFilter(filter.value)}
                      className={cn(
                        "flex h-10 cursor-pointer items-center justify-between rounded-xl px-3 text-left text-[11px] font-black transition",
                        active
                          ? "bg-cyan-400/[0.10] text-cyan-200"
                          : "text-[rgb(var(--btp-text-muted))] hover:bg-white/[0.045] hover:text-[rgb(var(--btp-text))]",
                      )}
                    >
                      <span>{filter.label}</span>
                      <span
                        className={cn(
                          "rounded-lg px-1.5 py-0.5 text-[9px]",
                          active
                            ? "bg-cyan-400/15 text-cyan-100"
                            : "bg-white/[0.05] text-[rgb(var(--btp-text-soft))]",
                        )}
                      >
                        {filter.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="supplier-return-list-panel bqfp-panel btp-redesign-section flex min-h-0 flex-col overflow-hidden rounded-2xl border">
            <div className="shrink-0 border-b border-white/[0.07] px-4 py-3 sm:px-5">
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                    Daftar Retur
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {filteredReturns.length} data ditampilkan
                  </p>
                </div>

                <div className="relative w-full md:w-[340px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Cari nomor, supplier, catatan..."
                    aria-label="Cari retur supplier"
                    className="supplier-return-search-input bqfp-search btp-redesign-input h-10 w-full rounded-xl border !pl-11 pr-3 text-xs font-semibold outline-none transition"
                  />
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-3.5">
              {loading ? (
                <div className="grid gap-2.5">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div
                      key={index}
                      className="h-24 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.025]"
                    />
                  ))}
                </div>
              ) : filteredReturns.length === 0 ? (
                <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.02] px-5 py-10 text-center">
                  <RotateCcw size={26} className="text-[rgb(var(--btp-text-soft))]" />
                  <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
                    Tidak ada data yang cocok
                  </p>
                  <p className="mt-2 max-w-md text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Ubah filter atau pencarian. Retur baru bisa dibuat lewat tombol Buat Retur.
                  </p>
                </div>
              ) : (
                <div className="grid gap-2.5">
                  {filteredReturns.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(`/supplier-returns/${item.id}`)}
                      className={cn(
                        "supplier-return-list-row supplier-return-card-enter group grid cursor-pointer gap-3 rounded-2xl border px-3.5 py-3 text-left transition duration-200 md:grid-cols-[minmax(0,1fr)_auto] md:items-center",
                        getStatusTone(item.status),
                      )}
                      style={{ animationDelay: `${Math.min(index * 22, 140)}ms` }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {getStatusBadge(item.status)}

                          <span className="rounded-full border border-white/[0.07] bg-white/[0.035] px-2.5 py-1 text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                            {item.supplier_return_items?.length || 0} item
                          </span>

                          {item.resolution_type && (
                            <span className="rounded-full border border-blue-400/15 bg-blue-400/[0.07] px-2.5 py-1 text-[10px] font-black text-blue-300">
                              {item.resolution_type.replace(/_/g, " ")}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                          <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                            {item.return_number || `SR-${item.id}`}
                          </p>

                          <span className="hidden h-1 w-1 rounded-full bg-slate-700 sm:block" />

                          <p className="truncate text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                            {item.suppliers?.supplier_name || "Supplier tidak diketahui"}
                          </p>

                          <span className="hidden h-1 w-1 rounded-full bg-slate-700 sm:block" />

                          <p className="text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {formatDate(item.created_at)}
                          </p>
                        </div>

                        {item.notes && (
                          <p className="mt-1 line-clamp-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {item.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 md:justify-end">
                        <div className="md:text-right">
                          <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                            Total Retur
                          </p>
                          <p className="number-display mt-1 text-sm font-black text-rose-300">
                            {formatRupiah(item.total_return)}
                          </p>
                        </div>

                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035] text-[rgb(var(--btp-text-muted))] transition group-hover:border-cyan-400/20 group-hover:bg-cyan-400/[0.08] group-hover:text-cyan-300">
                          <ArrowRight size={15} />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}