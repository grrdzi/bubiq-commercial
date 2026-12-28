import "./studio-final.css";
import LiveSettingsShell from "../components/LiveSettingsShell";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import axios from "axios";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Boxes,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  PackageOpen,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingCart,
  UserRound,
  Wallet,
  X,
} from "lucide-react";

import { FocusButton, FocusStat } from "../commercialFocus/FocusPrimitives";
import "./activity-focus.css";
import api from "../api/api";
import { useToast } from "../components/ui/toast-context";

type ActivityLog = {
  id: number;
  action: string;
  description: string | null;
  display_title?: string | null;
  display_summary?: string | null;
  amount?: number | null;
  route?: string | null;
  created_at: string;
  users?: {
    name?: string | null;
    username?: string | null;
    role?: string | null;
  } | null;
};

type ActivityFilter =
  | "ALL"
  | "SALES"
  | "CASH"
  | "INVENTORY"
  | "FINANCE"
  | "SYSTEM";

const LOGS_PER_PAGE = 12;

const FILTER_OPTIONS: {
  value: ActivityFilter;
  label: string;
}[] = [
  { value: "ALL", label: "Semua" },
  { value: "SALES", label: "Transaksi" },
  { value: "CASH", label: "Kas" },
  { value: "INVENTORY", label: "Barang" },
  { value: "FINANCE", label: "Keuangan" },
  { value: "SYSTEM", label: "Sistem" },
];

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getActionCategory(action: string): ActivityFilter {
  const normalized = action.toUpperCase();

  if (
    normalized.includes("SALE") ||
    normalized.includes("RETURN_SALE") ||
    normalized.includes("EXCHANGE")
  ) {
    return "SALES";
  }

  if (
    normalized.includes("CASH") ||
    normalized === "MONEY_EXCHANGE"
  ) {
    return "CASH";
  }

  if (
    normalized.includes("PRODUCT") ||
    normalized.includes("PURCHASE") ||
    normalized.includes("SUPPLIER_RETURN") ||
    normalized.includes("STOCK")
  ) {
    return "INVENTORY";
  }

  if (
    normalized.includes("DEBT") ||
    normalized.includes("PAYMENT") ||
    normalized.includes("EXPENSE") ||
    normalized.includes("FINANCE") ||
    normalized.includes("FUND") ||
    normalized.includes("OWNER") ||
    normalized.includes("OUTFLOW") ||
    normalized.includes("BALANCE")
  ) {
    return "FINANCE";
  }

  return "SYSTEM";
}

function getActionMeta(action: string) {
  switch (action) {
    case "CREATE_SALE":
      return {
        label: "Penjualan",
        className:
          "bg-emerald-500/10 text-emerald-300 ring-emerald-400/15",
        icon: ShoppingCart,
      };

    case "VOID_SALE":
      return {
        label: "Void Penjualan",
        className:
          "bg-rose-500/10 text-rose-300 ring-rose-400/15",
        icon: ReceiptText,
      };

    case "RETURN_SALE":
      return {
        label: "Retur Penjualan",
        className:
          "bg-rose-500/10 text-rose-300 ring-rose-400/15",
        icon: ReceiptText,
      };

    case "EXCHANGE_SALE":
      return {
        label: "Tukar Barang",
        className:
          "bg-amber-500/10 text-amber-300 ring-amber-400/15",
        icon: ReceiptText,
      };

    case "OPEN_CASH":
      return {
        label: "Buka Kas",
        className:
          "bg-cyan-500/10 text-cyan-300 ring-cyan-400/15",
        icon: Wallet,
      };

    case "CLOSE_CASH":
      return {
        label: "Tutup Kas",
        className:
          "bg-amber-500/10 text-amber-300 ring-amber-400/15",
        icon: Wallet,
      };

    case "CREATE_PRODUCT":
      return {
        label: "Produk Baru",
        className:
          "bg-violet-500/10 text-violet-300 ring-violet-400/15",
        icon: PackageOpen,
      };

    case "UPDATE_PRODUCT":
      return {
        label: "Update Produk",
        className:
          "bg-blue-500/10 text-blue-300 ring-blue-400/15",
        icon: PackageOpen,
      };

    case "CREATE_PURCHASE":
      return {
        label: "Pembelian",
        className:
          "bg-indigo-500/10 text-indigo-300 ring-indigo-400/15",
        icon: Boxes,
      };

    case "SUPPLIER_RETURN":
      return {
        label: "Retur Supplier",
        className:
          "bg-orange-500/10 text-orange-300 ring-orange-400/15",
        icon: Boxes,
      };

    case "STOCK_ADJUSTMENT":
      return {
        label: "Stock Adjustment",
        className:
          "bg-rose-500/10 text-rose-300 ring-rose-400/15",
        icon: Boxes,
      };

    case "REPRINT_RECEIPT":
      return {
        label: "Cetak Ulang",
        className:
          "bg-slate-500/10 text-slate-400 ring-slate-400/15",
        icon: ReceiptText,
      };

    case "PAY_CUSTOMER_DEBT":
      return {
        label: "Bayar Piutang",
        className:
          "bg-cyan-500/10 text-cyan-300 ring-cyan-400/15",
        icon: CircleDollarSign,
      };

    case "PAY_SUPPLIER_DEBT":
      return {
        label: "Bayar Supplier",
        className:
          "bg-violet-500/10 text-violet-300 ring-violet-400/15",
        icon: Banknote,
      };

    case "INITIALIZE_FINANCE_ACCOUNTS":
      return {
        label: "Setup Dana Usaha",
        className:
          "bg-cyan-500/10 text-cyan-300 ring-cyan-400/15",
        icon: Banknote,
      };

    case "CREATE_OPENING_BALANCE":
      return {
        label: "Saldo Awal",
        className:
          "bg-emerald-500/10 text-emerald-300 ring-emerald-400/15",
        icon: CircleDollarSign,
      };

    case "CREATE_FINANCE_ADJUSTMENT":
      return {
        label: "Koreksi Saldo",
        className:
          "bg-blue-500/10 text-blue-300 ring-blue-400/15",
        icon: CircleDollarSign,
      };

    case "TRANSFER_BUSINESS_FUND":
      return {
        label: "Transfer Dana",
        className:
          "bg-violet-500/10 text-violet-300 ring-violet-400/15",
        icon: Banknote,
      };

    case "CREATE_OPERATIONAL_EXPENSE":
      return {
        label: "Biaya Operasional",
        className:
          "bg-rose-500/10 text-rose-300 ring-rose-400/15",
        icon: CircleDollarSign,
      };

    case "CREATE_OWNER_WITHDRAWAL":
      return {
        label: "Ambil Owner",
        className:
          "bg-amber-500/10 text-amber-300 ring-amber-400/15",
        icon: Wallet,
      };

    case "CREATE_NON_PROFIT_OUTFLOW":
      return {
        label: "Non-Profit Outflow",
        className:
          "bg-sky-500/10 text-sky-300 ring-sky-400/15",
        icon: CircleDollarSign,
      };

    case "MONEY_EXCHANGE":
      return {
        label: "Tukar Uang",
        className:
          "bg-cyan-500/10 text-cyan-300 ring-cyan-400/15",
        icon: Wallet,
      };

    default:
      return {
        label: action.replaceAll("_", " "),
        className:
          "bg-slate-500/10 text-slate-400 ring-slate-400/15",
        icon: Activity,
      };
  }
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function ActivityLogSkeleton() {
  return (
    <main className="studio-final activity-log-shell bqf-activity-page w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-white/[0.025]" />
      <div className="h-20 animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
      <div className="h-12 animate-pulse rounded-xl bg-white/[0.025]" />
      <div className="h-[420px] animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
    </main>
  );
}

/*
 * ActivityLogPage safe theme shell v1:
 * - Adds activity-log-shell root class for CSS-only light/dark cleanup.
 * - Business logic unchanged.
 */
/*
 * ActivityLogPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

/*
 * ActivityLog global readability fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function ActivityLogPage() {
  const toast = useToast();

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [search, setSearch] = useState("");
  const [filter, setFilter] =
    useState<ActivityFilter>("ALL");
  const [page, setPage] = useState(1);

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await api.get("/activity-logs");
      const rawData: ActivityLog[] = Array.isArray(response.data)
        ? response.data
        : response.data.logs ||
          response.data.data ||
          [];

      setLogs(
        rawData.sort(
          (a, b) =>
            new Date(b.created_at).getTime() -
            new Date(a.created_at).getTime(),
        ),
      );
    } catch (error) {
      console.error("Gagal mengambil activity logs:", error);
      const message = getApiMessage(
        error,
        "Activity log belum dapat dimuat.",
      );
      setLoadError(message);
      toast.error("Gagal mengambil activity logs", message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLogs();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchLogs]);

  const filteredLogs = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return logs.filter((log) => {
      const matchesSearch = [
        log.action,
        log.description,
        log.users?.name,
        log.users?.username,
        log.users?.role,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;
      if (filter === "ALL") return true;

      return getActionCategory(log.action) === filter;
    });
  }, [filter, logs, search]);

  const summary = useMemo(() => {
    const today = new Date().toDateString();

    return {
      total: logs.length,
      today: logs.filter(
        (log) =>
          new Date(log.created_at).toDateString() === today,
      ).length,
      transaction: logs.filter(
        (log) => getActionCategory(log.action) === "SALES",
      ).length,
      critical: logs.filter((log) =>
        [
          "VOID_SALE",
          "RETURN_SALE",
          "EXCHANGE_SALE",
          "STOCK_ADJUSTMENT",
          "SUPPLIER_RETURN",
          "CREATE_OPERATIONAL_EXPENSE",
          "CREATE_OWNER_WITHDRAWAL",
          "CREATE_NON_PROFIT_OUTFLOW",
          "CREATE_FINANCE_ADJUSTMENT",
        ].includes(log.action),
      ).length,
    };
  }, [logs]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredLogs.length / LOGS_PER_PAGE),
  );
  const safePage = Math.min(page, totalPages);

  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * LOGS_PER_PAGE;
    return filteredLogs.slice(start, start + LOGS_PER_PAGE);
  }, [filteredLogs, safePage]);

  if (loading) {
    return <ActivityLogSkeleton />;
  }

  return (
    <main className="studio-final activity-log-shell bqf-activity-page activity-log-enter w-full max-w-none space-y-3">
      <LiveSettingsShell section="LOGS">
      <style>{`
        @keyframes activityLogEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .activity-log-enter {
          animation: activityLogEnter 220ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .activity-log-enter {
            animation: none;
          }
        }
      `}</style>

      <header className="bqf-audit-header">
        <div className="bqf-audit-title-block">
          <div className="bqf-audit-overline"><span aria-hidden="true" /> SYSTEM / AUDIT TRAIL</div>
          <h1>Aktivitas sistem</h1>
          <p>Jejak aktivitas pengguna dan perubahan penting yang tercatat di Bubiq.</p>
        </div>
        <FocusButton variant="secondary" icon={<Activity size={15} />} onClick={() => void fetchLogs()}>
          Muat ulang log
        </FocusButton>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchLogs()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="bqf-audit-stat-grid bqfd-stat-grid" aria-label="Ringkasan aktivitas sistem">
        <FocusStat label="Total aktivitas" value={summary.total.toLocaleString("id-ID")} note="Seluruh log tercatat" icon={<Activity size={17} />} />
        <FocusStat label="Hari ini" value={summary.today.toLocaleString("id-ID")} note="Aktivitas terbaru" icon={<Clock3 size={17} />} tone="blue" />
        <FocusStat label="Transaksi" value={summary.transaction.toLocaleString("id-ID")} note="Penjualan, retur, exchange" icon={<ShoppingCart size={17} />} tone="teal" />
        <FocusStat label="Perlu perhatian" value={summary.critical.toLocaleString("id-ID")} note="Void, retur, adjustment" icon={<ShieldCheck size={17} />} tone="amber" />
      </section>

      <section className="activity-redesign-data-board bqf-audit-toolbar btp-redesign-section space-y-4 rounded-2xl border p-4">
        <div className="bqf-audit-tabs flex gap-1 overflow-x-auto border-b border-white/[0.08]">
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.value;

            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(option.value);
                  setPage(1);
                }}
                className={`bqf-audit-filter relative shrink-0 cursor-pointer px-2.5 py-2.5 text-[11px] font-black transition ${
                  active
                    ? "text-cyan-300"
                    : "text-slate-600 hover:text-slate-300"
                }`}
              >
                {option.label}

                <span
                  className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-cyan-400 transition ${
                    active
                      ? "scale-x-100 opacity-100"
                      : "scale-x-0 opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="bqf-audit-search relative w-full sm:max-w-md">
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
              placeholder="Cari aktivitas, pengguna atau deskripsi..."
              aria-label="Cari aktivitas sistem"
              className="bqf-audit-search-input h-11 w-full border-b border-white/[0.10] bg-transparent pl-8 pr-9 text-xs font-bold text-slate-200 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
            />

            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                aria-label="Bersihkan pencarian"
                className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/[0.05] hover:text-slate-300"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <p className="bqf-audit-results-count text-[10px] font-semibold text-slate-600">
            {filteredLogs.length} log ditemukan
          </p>
        </div>
      </section>

      {paginatedLogs.length === 0 ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center border-y border-white/[0.07] px-6 text-center">
          <CheckCircle2
            size={22}
            className="text-emerald-400/70"
          />
          <p className="mt-4 text-sm font-black text-slate-300">
            Activity log tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-600">
            Tidak ada aktivitas yang sesuai dengan filter.
          </p>
        </div>
      ) : (
        <>
          <div className="bqf-audit-table-wrap hidden border-y border-white/[0.08] lg:block">
            <table className="activity-log-table w-full table-fixed text-left">
              <colgroup>
                <col className="w-[17%]" />
                <col className="w-[45%]" />
                <col className="w-[23%]" />
                <col className="w-[15%]" />
              </colgroup>

              <thead className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur">
                <tr className="border-b border-white/[0.08] text-[9px] font-black uppercase tracking-[0.10em] text-slate-600">
                  <th className="px-2.5 py-2.5">Waktu</th>
                  <th className="px-2.5 py-2.5">Aktivitas</th>
                  <th className="px-2.5 py-2.5">User</th>
                  <th className="px-2.5 py-2.5 text-center">Role</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-white/[0.06]">
                {paginatedLogs.map((log) => {
                  const meta = getActionMeta(log.action);
                  const Icon = meta.icon;

                  return (
                    <tr
                      key={log.id}
                      className="group transition hover:bg-white/[0.025]"
                    >
                      <td className="px-2.5 py-2.5">
                        <p className="text-xs font-black text-slate-300">
                          {formatDate(log.created_at)}
                        </p>
                        <p className="mt-1 text-[9px] font-semibold text-slate-700">
                          {new Date(
                            log.created_at,
                          ).toLocaleTimeString("id-ID", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 ${meta.className}`}
                          >
                            <Icon size={15} />
                          </span>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-lg px-2 py-1 text-[8px] font-black uppercase ring-1 ${meta.className}`}
                              >
                                {meta.label}
                              </span>
                              <span className="text-[8px] font-black uppercase text-slate-700">
                                {log.display_title || log.action.replaceAll("_", " ")}
                              </span>
                            </div>

                            <p className="mt-2 line-clamp-2 text-xs font-semibold leading-5 text-slate-400">
                              {log.display_summary || log.description || "-"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-slate-500 ring-1 ring-white/[0.07]">
                            <UserRound size={14} />
                          </span>

                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-slate-300">
                              {log.users?.name ||
                                log.users?.username ||
                                "System"}
                            </p>
                            <p className="mt-1 truncate text-[9px] font-semibold text-slate-700">
                              {log.users?.username
                                ? `@${log.users.username}`
                                : "Aktivitas sistem"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 text-center">
                        <span
                          className={`inline-flex rounded-lg px-2.5 py-1 text-[8px] font-black uppercase ${
                            log.users?.role === "OWNER"
                              ? "bg-cyan-500/10 text-cyan-300"
                              : log.users?.role === "STAFF"
                              ? "bg-blue-500/10 text-blue-300"
                              : "bg-white/[0.04] text-slate-500"
                          }`}
                        >
                          {log.users?.role || "SYSTEM"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bqf-audit-mobile-list divide-y divide-white/[0.07] border-y border-white/[0.08] lg:hidden">
            {paginatedLogs.map((log) => {
              const meta = getActionMeta(log.action);
              const Icon = meta.icon;

              return (
                <article key={log.id} className="py-4">
                  <div className="flex items-start gap-3">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 ${meta.className}`}
                    >
                      <Icon size={15} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-lg px-2 py-1 text-[8px] font-black uppercase ring-1 ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[8px] font-black uppercase text-slate-700">
                          {log.users?.role || "SYSTEM"}
                        </span>
                      </div>

                      <p className="mt-2 text-xs font-semibold leading-5 text-slate-400">
                        {log.description || "-"}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[9px] font-semibold text-slate-700">
                        <span>
                          {log.users?.name ||
                            log.users?.username ||
                            "System"}
                        </span>
                        <span>
                          {formatDateTime(log.created_at)}
                        </span>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {filteredLogs.length > 0 && (
        <footer className="bqf-audit-pagination flex flex-col gap-3 border-b border-white/[0.08] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-slate-600">
            Menampilkan {(safePage - 1) * LOGS_PER_PAGE + 1}–
            {Math.min(
              safePage * LOGS_PER_PAGE,
              filteredLogs.length,
            )}{" "}
            dari {filteredLogs.length} log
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
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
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
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      )}
      </LiveSettingsShell>
    </main>
  );
}
