import "./studio-debts.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Phone,
  MapPin,
  ReceiptText,
  Wallet,
  Gift,
  PackageCheck,
} from "lucide-react";
import api from "../api/api";
import "./customer-detail-focus.css";

type Sale = {
  id: number;
  invoice_number: string;
  created_at?: string | null;
  grand_total?: number | string | null;
  remaining_amount?: number | string | null;
  payment_status?: string | null;
  payment_method?: string | null;
};

type ThrTransaction = {
  id: number;
  qty: number | string;
  amount: number | string;
  status: string;
  created_at?: string | null;
  sales?: Sale | null;
};

type CustomerDetail = {
  id: number;
  customer_name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  is_active?: boolean;
  created_at?: string | null;
  sales: Sale[];
  customer_thr_transactions?: ThrTransaction[];
  thr_summary?: {
    total_amount: number;
    eligible_qty: number;
  };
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

  return new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function sortDirection(current: "asc" | "desc") {
  return current === "asc" ? "desc" : "asc";
}

/*
 * CustomerDetailPage master data theme cleanup v1:
 * - Master data surfaces, tables, search/filter, action buttons, forms, and modals use theme-aware classes.
 * - Light mode uses solid concrete-white surfaces, not transparent/dark hardcode.
 * - Page dropdowns stay below MainLayout dropdowns; modal overlays use global modal layer.
 */

export default function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [thrSearch, setThrSearch] = useState("");
  const [thrPage, setThrPage] = useState(1);
  const thrRowsPerPage = 5;

  const [thrSort, setThrSort] = useState<{
    key: "created_at" | "invoice";
    direction: "asc" | "desc";
  }>({
    key: "created_at",
    direction: "desc",
  });

  const [trxSearch, setTrxSearch] = useState("");
  const [trxPage, setTrxPage] = useState(1);
  const trxRowsPerPage = 5;

  const [trxSort, setTrxSort] = useState<{
  key: "invoice_number" | "created_at" | "payment_status" | "grand_total" | "remaining_amount";
    direction: "asc" | "desc";
  }>({
    key: "created_at",
    direction: "desc",
  });

  const [customer, setCustomer] =
    useState<CustomerDetail | null>(null);

  const [loading, setLoading] = useState(true);

  const fetchCustomerDetail = useCallback(async () => {
    try {
      setLoading(true);

      const response = await api.get(`/customers/${id}`);

      setCustomer(response.data);
    } catch (error) {
      console.error("Gagal mengambil detail customer:", error);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const loadCustomerDetail = async () => {
        await fetchCustomerDetail();
    };

    void loadCustomerDetail();
  }, [fetchCustomerDetail]);

  const activeDebtSales = useMemo(() => {
    if (!customer) return [];

    return customer.sales.filter(
      (sale) =>
        Number(sale.remaining_amount || 0) > 0 &&
        ["DEBT", "PARTIAL"].includes(sale.payment_status || "")
    );
  }, [customer]);

  const totalDebt = activeDebtSales.reduce(
    (sum, sale) => sum + Number(sale.remaining_amount || 0),
    0
  );

  const totalSales = customer?.sales.reduce(
    (sum, sale) => sum + Number(sale.grand_total || 0),
    0
  ) || 0;

  const handleThrSort = (key: "created_at" | "invoice") => {
    setThrSort((prev) => ({
        key,
        direction:
        prev.key === key ? sortDirection(prev.direction) : "asc",
    }));
    setThrPage(1);
    };

    const handleTrxSort = (
    key:
        | "invoice_number"
        | "created_at"
        | "payment_status"
        | "grand_total"
        | "remaining_amount"
    ) => {
    setTrxSort((prev) => ({
        key,
        direction:
        prev.key === key ? sortDirection(prev.direction) : "asc",
    }));
    setTrxPage(1);
    };

    const thrSortIcon = (key: "created_at" | "invoice") => {
    if (thrSort.key !== key) return "↕";
    return thrSort.direction === "asc" ? "↑" : "↓";
    };

    const trxSortIcon = (
    key:
        | "invoice_number"
        | "created_at"
        | "payment_status"
        | "grand_total"
        | "remaining_amount"
    ) => {
    if (trxSort.key !== key) return "↕";
    return trxSort.direction === "asc" ? "↑" : "↓";
    };

    const filteredThrTransactions = useMemo(() => {
    const keyword = thrSearch.toLowerCase();

    return [...(customer?.customer_thr_transactions || [])]
        .filter((thr) => {
        const invoice = thr.sales?.invoice_number || "";

        return (
            invoice.toLowerCase().includes(keyword) ||
            String(thr.amount || "").includes(keyword) ||
            String(thr.qty || "").includes(keyword)
        );
        })
        .sort((a, b) => {
        const direction = thrSort.direction === "asc" ? 1 : -1;

        if (thrSort.key === "invoice") {
            return (
            (a.sales?.invoice_number || "").localeCompare(
                b.sales?.invoice_number || ""
            ) * direction
            );
        }

        return (
            (new Date(a.created_at || "").getTime() -
            new Date(b.created_at || "").getTime()) *
            direction
        );
        });
    }, [customer, thrSearch, thrSort]);

    const totalThrPages = Math.ceil(
    filteredThrTransactions.length / thrRowsPerPage
    );

    const paginatedThrTransactions = filteredThrTransactions.slice(
    (thrPage - 1) * thrRowsPerPage,
    thrPage * thrRowsPerPage
    );

    const filteredSales = useMemo(() => {
    const keyword = trxSearch.toLowerCase();

    return [...(customer?.sales || [])]
        .filter((sale) => {
        return (
            (sale.invoice_number || "").toLowerCase().includes(keyword) ||
            (sale.payment_status || "").toLowerCase().includes(keyword) ||
            String(sale.grand_total || "").includes(keyword) ||
            String(sale.remaining_amount || "").includes(keyword)
        );
        })
        .sort((a, b) => {
        const direction = trxSort.direction === "asc" ? 1 : -1;

        if (trxSort.key === "invoice_number") {
            return (
            (a.invoice_number || "").localeCompare(b.invoice_number || "") *
            direction
            );
        }

        if (trxSort.key === "payment_status") {
            return (
            (a.payment_status || "").localeCompare(b.payment_status || "") *
            direction
            );
        }

        if (trxSort.key === "created_at") {
            return (
            (new Date(a.created_at || "").getTime() -
                new Date(b.created_at || "").getTime()) *
            direction
            );
        }

        return (
            (Number(a[trxSort.key] || 0) -
            Number(b[trxSort.key] || 0)) *
            direction
        );
        });
    }, [customer, trxSearch, trxSort]);

    const totalTrxPages = Math.ceil(
    filteredSales.length / trxRowsPerPage
    );

    const paginatedSales = filteredSales.slice(
    (trxPage - 1) * trxRowsPerPage,
    trxPage * trxRowsPerPage
    );

  

  if (loading) {
    return (
      <main className="bqfo-customer-detail w-full max-w-none text-[rgb(var(--btp-text))]">
        <div className="master-panel rounded-2xl border p-4 text-center font-bold text-[rgb(var(--btp-text-muted))] shadow-sm">
          Memuat detail customer...
        </div>
      </main>
    );
  }

  if (!customer) {
    return (
      <main className="bqfo-customer-detail p-4 lg:p-4">
        <div className="master-panel rounded-2xl border p-4 text-center font-bold text-[rgb(var(--btp-text-muted))] shadow-sm">
          Customer tidak ditemukan.
        </div>
      </main>
    );
  }

  return (
    <main className="studio-debts studio-customer-detail customer-detail-master-shell bqfo-customer-detail w-full max-w-none space-y-3">
      <section className="bqfo-detail-hero relative overflow-hidden rounded-2xl border p-4 text-[rgb(var(--btp-text))] lg:p-4">
        <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-[rgb(var(--btp-primary-soft))] blur-3xl" />

        <div className="relative z-10">
          <button
            type="button"
            onClick={() => navigate("/customers")}
            className="mb-3 flex items-center gap-2 master-soft-panel rounded-2xl border px-4 py-2 text-sm font-bold text-[rgb(var(--btp-text))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)]"
          >
            <ArrowLeft size={16} />
            Kembali
          </button>

          <h1 className="text-xl font-black tracking-tight lg:text-2xl">
            {customer.customer_name}
          </h1>

          <p className="mt-2 max-w-3xl text-xs font-medium text-[rgb(var(--btp-text-muted))]">
            Detail customer, piutang aktif, histori transaksi, dan dana THR yang terkumpul.
          </p>
        </div>
      </section>

      <section className="bqfo-detail-metrics grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="bqfo-detail-metric bqfo-detail-sales rounded-2xl border p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[rgb(var(--btp-primary))]">
                Total Belanja
              </p>
              <h2 className="mt-3 text-lg font-black text-[rgb(var(--btp-primary))]">
                {formatRupiah(totalSales)}
              </h2>
            </div>
            <ReceiptText className="text-[rgb(var(--btp-primary))]" />
          </div>
        </div>

        <div className="bqfo-detail-metric bqfo-detail-debt rounded-2xl border p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-rose-500">
                Piutang Aktif
              </p>
              <h2 className="mt-3 text-lg font-black text-rose-700">
                {formatRupiah(totalDebt)}
              </h2>
            </div>
            <Wallet className="text-rose-600" />
          </div>
        </div>

        <div className="bqfo-detail-metric bqfo-detail-thr rounded-2xl border p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-600">
                Dana THR
              </p>
              <h2 className="mt-3 text-lg font-black text-amber-700">
                {formatRupiah(customer.thr_summary?.total_amount || 0)}
              </h2>
            </div>
            <Gift className="text-amber-600" />
          </div>
        </div>

        <div className="bqfo-detail-metric bqfo-detail-eligible rounded-2xl border p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-600">
                Eligible Unit
              </p>
              <h2 className="mt-3 text-lg font-black text-emerald-700">
                {Number(customer.thr_summary?.eligible_qty || 0)} Unit
              </h2>
            </div>
            <PackageCheck className="text-emerald-600" />
          </div>
        </div>
      </section>

      <nav className="live6-customer-section-nav studio-debt-jumps" aria-label="Bagian profil pelanggan">
        <button type="button" onClick={() => document.getElementById("studio-customer-info")?.scrollIntoView({ block: "start" })}>Piutang & kontak</button>
        <button type="button" onClick={() => document.getElementById("studio-customer-thr")?.scrollIntoView({ block: "start" })}>Ledger THR</button>
        <button type="button" onClick={() => document.getElementById("studio-customer-history")?.scrollIntoView({ block: "start" })}>Riwayat transaksi</button>
      </nav>
      <section id="studio-customer-info" className="bqfo-detail-info grid gap-3 lg:grid-cols-2">
        <div className="master-panel rounded-2xl border p-4 shadow-sm">
            <h2>Nota Hutang Aktif</h2>

          <div className="bqfo-detail-invoice-list mt-5 max-h-[420px] overflow-y-auto overscroll-contain pr-2">
            {activeDebtSales.length === 0 ? (
              <div className="rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] p-4 text-center font-semibold text-[rgb(var(--btp-text-muted))]">
                Tidak ada piutang aktif.
              </div>
            ) : (
              activeDebtSales.map((sale) => (
                <button
                  key={sale.id}
                  type="button"
                  onClick={() => navigate(`/sales/${sale.id}`)}
                  className="bqfo-detail-invoice flex w-full items-center justify-between master-panel rounded-2xl border p-4 text-left transition"
                >
                  <div>
                    <p className="font-black text-[rgb(var(--btp-text))]">
                      {sale.invoice_number}
                    </p>
                    <p className="text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                      {formatDate(sale.created_at)}
                    </p>
                  </div>

                  <p className="font-black text-rose-600">
                    {formatRupiah(sale.remaining_amount)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
        <div className="master-panel rounded-2xl border p-4 shadow-sm">
          <h2 className="text-xl font-black text-[rgb(var(--btp-text))]">
            Informasi Customer
          </h2>

          <div className="mt-5 space-y-4">
            <div className="flex gap-3">
              <Phone className="mt-1 text-[rgb(var(--btp-primary))]" size={18} />
              <div>
                <p className="text-xs font-bold uppercase text-[rgb(var(--btp-text-muted))]">
                  Telepon
                </p>
                <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                  {customer.phone || "-"}
                </p>
              </div>
            </div>

            <div className="flex gap-3">
              <MapPin className="mt-1 text-[rgb(var(--btp-primary))]" size={18} />
              <div>
                <p className="text-xs font-bold uppercase text-[rgb(var(--btp-text-muted))]">
                  Alamat
                </p>
                <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                  {customer.address || "-"}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase text-[rgb(var(--btp-text-muted))]">
                Catatan
              </p>
              <p className="mt-1 font-semibold text-[rgb(var(--btp-text-soft))]">
                {customer.notes || "-"}
              </p>
            </div>
          </div>
        </div>

      </section>

      <section id="studio-customer-thr" className="bqfo-detail-history master-panel rounded-2xl border p-4 shadow-sm">
        <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
            <h2 className="text-xl font-black text-[rgb(var(--btp-text))]">
                Riwayat THR
            </h2>
            <p className="mt-1 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
                Maksimal 5 rows per halaman.
            </p>
            </div>

            <input
              value={thrSearch}
              onChange={(e) => {
                  setThrSearch(e.target.value);
                  setThrPage(1);
              }}
              placeholder="Cari invoice THR..."
              className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-sm font-bold outline-none focus:border-cyan-500 md:max-w-xs"
            />
        </div>

        <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
            <thead>
                <tr className="border-b border-slate-100 text-xs font-black uppercase text-[rgb(var(--btp-text-muted))]">
                <th
                    onClick={() => handleThrSort("created_at")}
                    className="cursor-pointer px-3 py-2.5 text-left"
                >
                    Tanggal {thrSortIcon("created_at")}
                </th>

                <th
                    onClick={() => handleThrSort("invoice")}
                    className="cursor-pointer px-3 py-2.5 text-left"
                >
                    Invoice {thrSortIcon("invoice")}
                </th>

                <th className="px-3 py-2.5 text-center">Qty</th>
                <th className="px-3 py-2.5 text-right">Dana THR</th>
                </tr>
            </thead>

            <tbody>
                {paginatedThrTransactions.length === 0 ? (
                <tr>
                    <td
                    colSpan={4}
                    className="px-4 py-8 text-center font-semibold text-[rgb(var(--btp-text-muted))]"
                    >
                    Belum ada dana THR.
                    </td>
                </tr>
                ) : (
                paginatedThrTransactions.map((thr) => (
                    <tr key={thr.id} className="border-b border-slate-50">
                    <td className="px-3 py-2.5 font-semibold text-[rgb(var(--btp-text-soft))]">
                        {formatDate(thr.created_at)}
                    </td>

                    <td className="px-3 py-2.5">
                        <button
                        type="button"
                        onClick={() =>
                            thr.sales?.id && navigate(`/sales/${thr.sales.id}`)
                        }
                        className="font-black text-[rgb(var(--btp-primary))] hover:underline"
                        >
                        {thr.sales?.invoice_number || "-"}
                        </button>
                    </td>

                    <td className="px-3 py-2.5 text-center font-black text-[rgb(var(--btp-text-soft))]">
                        {Number(thr.qty || 0)}
                    </td>

                    <td className="px-3 py-2.5 text-right font-black text-amber-700">
                        {formatRupiah(thr.amount)}
                    </td>
                    </tr>
                ))
                )}
            </tbody>
            </table>
        </div>

        {totalThrPages > 1 && (
            <div className="bqfo-detail-pagination mt-5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                Menampilkan {paginatedThrTransactions.length} dari{" "}
                {filteredThrTransactions.length} data THR
            </p>

            <div className="flex gap-2">
                <button
                disabled={thrPage === 1}
                onClick={() => setThrPage((p) => Math.max(p - 1, 1))}
                className="rounded-xl border px-4 py-2 text-xs font-black disabled:opacity-40"
                >
                Prev
                </button>

                <span className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-black">
                {thrPage} / {totalThrPages}
                </span>

                <button
                disabled={thrPage === totalThrPages}
                onClick={() => setThrPage((p) => Math.min(p + 1, totalThrPages))}
                className="rounded-xl border px-4 py-2 text-xs font-black disabled:opacity-40"
                >
                Next
                </button>
            </div>
            </div>
        )}
        </section>

      <section id="studio-customer-history" className="bqfo-detail-history master-panel rounded-2xl border p-4 shadow-sm">
        <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
            <h2 className="text-xl font-black text-[rgb(var(--btp-text))]">
                Riwayat Transaksi
            </h2>

            <p className="mt-1 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
                Maksimal 5 rows per halaman.
            </p>
            </div>

            <input
            value={trxSearch}
            onChange={(e) => {
                setTrxSearch(e.target.value);
                setTrxPage(1);
            }}
            placeholder="Cari invoice/status/nominal..."
            className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-sm font-bold outline-none focus:border-cyan-500 md:max-w-xs"
            />
        </div>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead>
                <tr className="border-b border-slate-100 text-xs font-black uppercase text-[rgb(var(--btp-text-muted))]">
                    <th
                    onClick={() => handleTrxSort("invoice_number")}
                    className="cursor-pointer px-3 py-2.5 text-left"
                    >
                    Invoice {trxSortIcon("invoice_number")}
                    </th>

                    <th
                    onClick={() => handleTrxSort("created_at")}
                    className="cursor-pointer px-3 py-2.5 text-left"
                    >
                    Tanggal {trxSortIcon("created_at")}
                    </th>

                    <th
                    onClick={() => handleTrxSort("payment_status")}
                    className="cursor-pointer px-3 py-2.5 text-left"
                    >
                    Status {trxSortIcon("payment_status")}
                    </th>

                    <th
                    onClick={() => handleTrxSort("grand_total")}
                    className="cursor-pointer px-3 py-2.5 text-right"
                    >
                    Total {trxSortIcon("grand_total")}
                    </th>

                    <th
                    onClick={() => handleTrxSort("remaining_amount")}
                    className="cursor-pointer px-3 py-2.5 text-right"
                    >
                    Sisa {trxSortIcon("remaining_amount")}
                    </th>
                </tr>
                </thead>

            <tbody>
              {paginatedSales.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center font-semibold text-[rgb(var(--btp-text-muted))]"
                  >
                    Belum ada transaksi.
                  </td>
                </tr>
              ) : (
                paginatedSales.map((sale) => (
                  <tr
                    key={sale.id}
                    className="border-b border-slate-50"
                  >
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/sales/${sale.id}`)}
                        className="font-black text-[rgb(var(--btp-primary))] hover:underline"
                      >
                        {sale.invoice_number}
                      </button>
                    </td>

                    <td className="px-3 py-2.5 font-semibold text-[rgb(var(--btp-text-soft))]">
                      {formatDate(sale.created_at)}
                    </td>

                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                        {sale.payment_status || "-"}
                      </span>
                    </td>

                    <td className="px-3 py-2.5 text-right font-black text-[rgb(var(--btp-text))]">
                      {formatRupiah(sale.grand_total)}
                    </td>

                    <td className="px-3 py-2.5 text-right font-black text-rose-600">
                      {formatRupiah(sale.remaining_amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalTrxPages > 1 && (
            <div className="bqfo-detail-pagination mt-5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                Menampilkan {paginatedSales.length} dari{" "}
                {filteredSales.length} transaksi
                </p>

                <div className="flex gap-2">
                <button
                    disabled={trxPage === 1}
                    onClick={() =>
                    setTrxPage((p) => Math.max(p - 1, 1))
                    }
                    className="rounded-xl border px-4 py-2 text-xs font-black disabled:opacity-40"
                >
                    Prev
                </button>

                <span className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-black">
                    {trxPage} / {totalTrxPages}
                </span>

                <button
                    disabled={trxPage === totalTrxPages}
                    onClick={() =>
                    setTrxPage((p) => Math.min(p + 1, totalTrxPages))
                    }
                    className="rounded-xl border px-4 py-2 text-xs font-black disabled:opacity-40"
                >
                    Next
                </button>
                </div>
            </div>
            )}
      </section>
    </main>
  );
}