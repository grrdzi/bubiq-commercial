import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import api from "../api/api";
import SecurePaymentProofLink from "../components/SecurePaymentProofLink";

type PurchasePayment = {
  id: number;
  payment_amount: number | string;
  payment_date?: string | null;
  payment_method?: string | null;
  proof_image?: string | null;
  notes?: string | null;
};

type SupplierReturnCredit = {
  id: number;
  amount: number | string;
  supplier_returns?: {
    id: number;
    return_number?: string | null;
    status?: string | null;
    resolution_type?: string | null;
  } | null;
};

type Purchase = {
  id: number;
  invoice_number?: string | null;
  supplier_invoice?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  grand_total: number | string;
  paid_amount?: number | string | null;
  remaining_amount: number | string;
  payment_status: string;
  purchase_payments: PurchasePayment[];
  supplier_return_credits?: SupplierReturnCredit[];
};

type SupplierReturn = {
  id: number;
  return_number?: string | null;
  total_return: number | string;
  status: string;
  resolution_type?: string | null;
  created_at?: string | null;
  supplier_return_credits?: {
    id: number;
    amount: number | string;
    purchases?: {
      id: number;
      supplier_invoice?: string | null;
      invoice_number?: string | null;
    } | null;
  }[];
};

type SupplierDebtDetail = {
  supplier: {
    id: number;
    supplier_name: string;
    phone?: string | null;
    address?: string | null;
  };
  summary: {
    total_purchase: number;
    total_paid: number;
    total_remaining: number;
    total_supplier_return: number;
  };
  purchases: Purchase[];
  supplier_returns: SupplierReturn[];
};

function formatRupiah(value: number) {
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
    dateStyle: "medium",
  });
}

function getPurchaseInvoice(purchase: {
  supplier_invoice?: string | null;
  invoice_number?: string | null;
}) {
  return purchase.supplier_invoice || purchase.invoice_number || "-";
}

function getPaymentLabel(method?: string | null) {
  if (method === "SUPPLIER_RETURN_CREDIT") {
    return "Potong Nota Retur Supplier";
  }

  return method || "-";
}

export default function SupplierDebtDetailPage() {
  const { supplierId } = useParams();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<SupplierDebtDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadDetail = async () => {
        try {
        const response = await api.get(
            `/purchases/supplier-debt-detail/${supplierId}`
        );

        setDetail(response.data);
        } catch (error) {
        console.error(error);
        alert("Gagal mengambil detail hutang supplier");
        } finally {
        setLoading(false);
        }
    };

    void loadDetail();
    }, [supplierId]);

  const allPayments = useMemo(() => {
    if (!detail) return [];

    return detail.purchases.flatMap((purchase) =>
      purchase.purchase_payments.map((payment) => ({
        ...payment,
        purchase_id: purchase.id,
        purchase_invoice: getPurchaseInvoice(purchase),
      }))
    );
  }, [detail]);

  if (loading) {
    return (
      <main className="w-full max-w-none text-slate-100">
        <p className="font-semibold text-slate-500">Loading...</p>
      </main>
    );
  }

  if (!detail) {
    return (
      <main className="p-4">
        <p className="font-semibold text-rose-600">
          Detail supplier tidak ditemukan.
        </p>
      </main>
    );
  }

  return (
    <main className="w-full max-w-none space-y-3 text-slate-100">
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#08111f] p-4 text-white shadow-[0_22px_70px_rgba(0,0,0,0.24)]">
        <div className="absolute -right-24 -top-24 h-56 w-56 rounded-full bg-cyan-400/20 blur-3xl" />

        <div className="relative z-10 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <button
              type="button"
              onClick={() => navigate("/supplier-debts")}
              className="mb-4 text-sm font-bold text-cyan-300 hover:text-cyan-200"
            >
              ← Kembali ke Hutang Supplier
            </button>

            <div className="mb-4 flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/10 px-4 py-2 text-xs font-bold text-cyan-100">
              Supplier Financial Ledger
            </div>

            <h1 className="text-xl font-black tracking-tight lg:text-2xl">
              {detail.supplier.supplier_name}
            </h1>

            <p className="mt-2 max-w-3xl text-xs font-medium text-slate-300">
              Pantau invoice pembelian, histori pembayaran,
              retur supplier, dan seluruh aktivitas hutang supplier
              dalam satu halaman ledger.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate("/purchase")}
            className="rounded-xl bg-cyan-400 px-4 py-2.5 text-xs font-black text-slate-100 transition hover:bg-cyan-300"
          >
            + Input Pembelian
          </button>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">
            Total Pembelian
          </p>

          <h2 className="mt-3 text-lg font-black text-slate-100">
            {formatRupiah(detail.summary.total_purchase)}
          </h2>

          <p className="mt-1 text-xs font-semibold text-slate-500">
            seluruh invoice supplier
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 shadow-[0_18px_50px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-600">
            Total Terbayar
          </p>

          <h2 className="mt-3 text-lg font-black text-emerald-700">
            {formatRupiah(detail.summary.total_paid)}
          </h2>

          <p className="mt-1 text-xs font-semibold text-emerald-600">
            pembayaran supplier
          </p>
        </div>

        <div className="rounded-2xl border border-rose-100 bg-rose-50 p-4 shadow-[0_18px_50px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-rose-500">
            Sisa Hutang
          </p>

          <h2 className="mt-3 text-lg font-black text-rose-700">
            {formatRupiah(detail.summary.total_remaining)}
          </h2>

          <p className="mt-1 text-xs font-semibold text-rose-500">
            hutang aktif supplier
          </p>
        </div>

        <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 shadow-[0_18px_50px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-600">
            Retur Supplier
          </p>

          <h2 className="mt-3 text-lg font-black text-amber-700">
            {formatRupiah(detail.summary.total_supplier_return)}
          </h2>

          <p className="mt-1 text-xs font-semibold text-amber-600">
            total retur supplier
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_20px_70px_rgba(15,23,42,0.06)]">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-600">
          Supplier Profile
        </p>

        <h2 className="mt-2 text-base font-black tracking-tight text-slate-100">
          Informasi Supplier
        </h2>

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <div>
            <p className="text-sm text-slate-500">Nama Supplier</p>
            <p className="mt-1 font-bold text-slate-200">
              {detail.supplier.supplier_name}
            </p>
          </div>

          <div>
            <p className="text-sm text-slate-500">Telepon</p>
            <p className="mt-1 font-bold text-slate-200">
              {detail.supplier.phone || "-"}
            </p>
          </div>

          <div>
            <p className="text-sm text-slate-500">Alamat</p>
            <p className="mt-1 font-bold text-slate-200">
              {detail.supplier.address || "-"}
            </p>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
        <div className="absolute -right-20 -top-20 h-60 w-60 rounded-full bg-cyan-100/60 blur-3xl" />

        <div className="relative z-10 mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-600">
            Purchase Invoices
          </p>

          <h2 className="mt-2 text-base font-black tracking-tight text-slate-100">
            Nota Pembelian Supplier
          </h2>

          <p className="mt-1 text-sm font-medium text-slate-500">
            Semua invoice pembelian dari supplier ini beserta status pembayaran.
          </p>
        </div>

        <div className="relative z-10 overflow-x-auto">
          <table className="w-full min-w-[920px] border-separate border-spacing-y-1.5 text-xs">
            <thead>
              <tr className="text-xs font-black uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2.5 text-left">Invoice</th>
                <th className="px-3 py-2.5 text-left">Tanggal</th>
                <th className="px-3 py-2.5 text-left">Jatuh Tempo</th>
                <th className="px-3 py-2.5 text-right">Total</th>
                <th className="px-3 py-2.5 text-right">Terbayar</th>
                <th className="px-3 py-2.5 text-right">Sisa</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>

            <tbody>
              {detail.purchases.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="rounded-2xl bg-white/[0.025] px-4 py-10 text-center font-semibold text-slate-400"
                  >
                    Belum ada nota pembelian.
                  </td>
                </tr>
              ) : (
                detail.purchases.map((purchase) => (
                  <tr
                    key={purchase.id}
                    onClick={() => navigate(`/purchases/${purchase.id}`)}
                    className="group cursor-pointer transition-all duration-200"
                  >
                    <td className="rounded-l-xl border-y border-l border-slate-100 bg-white px-3 py-2.5 shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-black text-cyan-700">
                        {getPurchaseInvoice(purchase)}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Invoice Supplier
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-bold text-slate-700">
                        {formatDate(purchase.created_at)}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Tanggal
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-bold text-slate-700">
                        {formatDate(purchase.due_date)}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Jatuh Tempo
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 text-right shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-black text-slate-100">
                        {formatRupiah(Number(purchase.grand_total || 0))}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Total
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 text-right shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-black text-emerald-600">
                        {formatRupiah(Number(purchase.paid_amount || 0))}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Terbayar
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 text-right shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <div className="font-black text-rose-600">
                        {formatRupiah(Number(purchase.remaining_amount || 0))}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-400">
                        Sisa Hutang
                      </div>
                    </td>

                    <td className="border-y border-slate-100 bg-white px-3 py-2.5 text-center shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-black ${
                          purchase.payment_status === "PAID"
                            ? "bg-emerald-50 text-emerald-700"
                            : purchase.payment_status === "PARTIAL"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {purchase.payment_status}
                      </span>
                    </td>

                    <td className="rounded-r-xl border-y border-r border-slate-100 bg-white px-3 py-2.5 text-right shadow-sm group-hover:border-cyan-100 group-hover:bg-cyan-50/40">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/purchases/${purchase.id}`);
                        }}
                        className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-700"
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
        <div className="mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
            Payment Timeline
          </p>

          <h2 className="mt-2 text-base font-black tracking-tight text-slate-100">
            Riwayat Pembayaran / Potongan
          </h2>

          <p className="mt-1 text-sm font-medium text-slate-500">
            Termasuk pembayaran manual dan potong nota dari retur supplier.
          </p>
        </div>

        {allPayments.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.025] p-4 text-center font-semibold text-slate-400">
            Belum ada pembayaran.
          </div>
        ) : (
          <div className="space-y-4">
            {allPayments.map((payment, index) => {
              const isAutoCredit =
                payment.payment_method === "SUPPLIER_RETURN_CREDIT";

              return (
                <div
                  key={payment.id}
                  className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-sm"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="flex gap-3">
                      <div
                        className={`flex h-10 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black ${
                          isAutoCredit
                            ? "bg-amber-50 text-amber-700"
                            : "bg-cyan-50 text-cyan-700"
                        }`}
                      >
                        {index + 1}
                      </div>

                      <div>
                        <p className="text-sm font-black text-slate-100">
                          {getPaymentLabel(payment.payment_method)}
                        </p>

                        <p className="mt-1 text-xs font-semibold text-slate-400">
                          Invoice: {payment.purchase_invoice}
                        </p>

                        <p className="mt-1 text-xs font-semibold text-slate-400">
                          {formatDate(payment.payment_date)}
                        </p>

                        <p className="mt-3 text-sm font-medium text-slate-600">
                          {payment.notes || "Tidak ada catatan."}
                        </p>
                      </div>
                    </div>

                    <div className="text-left md:text-right">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Nominal
                      </p>

                      <p className="mt-1 text-xl font-black text-emerald-600">
                        {formatRupiah(Number(payment.payment_amount || 0))}
                      </p>

                      <div className="mt-3">
                        {isAutoCredit ? (
                          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                            Bukti tidak diperlukan
                          </span>
                        ) : payment.proof_image ? (
                          <SecurePaymentProofLink
                            proofPath={payment.proof_image}
                            className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-700 hover:bg-cyan-100"
                          >
                            Lihat Bukti
                          </SecurePaymentProofLink>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">
                            Belum ada bukti
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
        <div className="mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-600">
            Supplier Return Activity
          </p>

          <h2 className="mt-2 text-base font-black tracking-tight text-slate-100">
            Riwayat Retur Supplier
          </h2>

          <p className="mt-1 text-sm font-medium text-slate-500">
            Retur barang rusak/bermasalah, termasuk penyelesaian replacement atau potong nota.
          </p>
        </div>

        {detail.supplier_returns.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.025] p-4 text-center font-semibold text-slate-400">
            Belum ada retur supplier.
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {detail.supplier_returns.map((item) => {
              const creditedInvoices =
                item.supplier_return_credits &&
                item.supplier_return_credits.length > 0
                  ? item.supplier_return_credits
                      .map((credit) =>
                        credit.purchases
                          ? getPurchaseInvoice(credit.purchases)
                          : "-"
                      )
                      .join(", ")
                  : "-";

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-sm transition hover:border-amber-100 hover:bg-amber-50/30"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-700">
                          {item.resolution_type || "PENDING"}
                        </span>

                        <span
                          className={`rounded-full px-3 py-1 text-xs font-black ${
                            item.status === "RESOLVED"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>

                      <p className="text-lg font-black text-slate-100">
                        {item.return_number || `SR-${item.id}`}
                      </p>

                      <p className="mt-1 text-xs font-semibold text-slate-400">
                        {formatDate(item.created_at)}
                      </p>

                      <div className="mt-4 rounded-2xl bg-white/[0.025] p-4">
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                          Dipotong ke Nota
                        </p>

                        <p className="mt-1 text-sm font-black text-slate-700">
                          {creditedInvoices}
                        </p>
                      </div>
                    </div>

                    <div className="text-left md:text-right">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Total Retur
                      </p>

                      <p className="mt-1 text-base font-black text-rose-600">
                        {formatRupiah(Number(item.total_return || 0))}
                      </p>

                      <button
                        type="button"
                        onClick={() => navigate(`/supplier-returns/${item.id}`)}
                        className="mt-4 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-700"
                      >
                        Detail Retur
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}