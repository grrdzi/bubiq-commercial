import "./studio-procurement.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  useNavigate,
  useParams,
} from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  CircleDollarSign,
  Edit3,
  FileImage,
  PackageOpen,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  Undo2,
  Wallet,
  X,
} from "lucide-react";

import { FocusStat } from "../commercialFocus/FocusPrimitives";
import "./procurement-focus.css";
import api from "../api/api";
import SecurePaymentProofLink from "../components/SecurePaymentProofLink";
import { useConfirm } from "../components/ui/confirm-context";
import { useToast } from "../components/ui/toast-context";

type PurchaseItem = {
  id: number;
  qty: number | string;
  cost_price: number | string;
  total_price: number | string;
  invoice_unit_cost?: number | string | null;
  invoice_total?: number | string | null;
  purchase_unit_name?: string | null;
  products?: {
    name?: string | null;
    product_name?: string | null;
    sku?: string | null;
    base_unit?: string | null;
  } | null;
};

type PurchasePayment = {
  id: number;
  payment_amount: number | string;
  payment_date?: string | null;
  payment_method?: string | null;
  proof_image?: string | null;
  notes?: string | null;
};

type PurchaseDetail = {
  id: number;
  supplier_invoice?: string | null;
  subtotal: number | string;
  tax_mode?: string | null;
  tax_base_amount?: number | string | null;
  tax_rate?: number | string | null;
  tax_amount?: number | string | null;
  rounding_adjustment?: number | string | null;
  tax_cost_mode?: string | null;
  grand_total: number | string;
  paid_amount?: number | string | null;
  remaining_amount: number | string;
  payment_status: string;
  due_date?: string | null;
  notes?: string | null;
  created_at?: string | null;
  suppliers?: {
    id?: number | null;
    supplier_name?: string | null;
    phone?: string | null;
    address?: string | null;
  } | null;
  purchase_items: PurchaseItem[];
  purchase_payments: PurchasePayment[];
};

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

function getTaxModeLabel(value?: string | null) {
  const mode = String(value || "NONE").toUpperCase();
  if (mode === "EXCLUSIVE") return "PPN ditambahkan";
  if (mode === "INCLUSIVE") return "Harga sudah termasuk PPN";
  if (mode === "MANUAL") return "PPN manual sesuai nota";
  return "Tanpa PPN";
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

function getStatusLabel(status: string) {
  if (status === "PAID") return "Lunas";
  if (status === "PARTIAL") return "Sebagian";
  if (status === "VOID") return "Void";
  return "Belum Lunas";
}

function getStatusClass(status: string) {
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

/*
 * PurchaseDetailPage manual theme cleanup v1:
 * - Purchase module surfaces, forms, tables, status badges, dropdowns, and modals use theme-aware classes.
 * - Supplier purchase/payment states stay readable in light mode.
 * - Page dropdowns stay below MainLayout dropdowns; modals use global modal layer.
 */

export default function PurchaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const [purchase, setPurchase] =
    useState<PurchaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidLoading, setVoidLoading] = useState(false);

  const fetchPurchaseDetail = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await api.get(`/purchases/${id}`);
      setPurchase(response.data);
    } catch (error) {
      console.error("Gagal mengambil detail pembelian:", error);
      setLoadError(
        getApiMessage(
          error,
          "Detail pembelian belum dapat dimuat.",
        ),
      );
      toast.error(
        "Gagal mengambil detail pembelian",
        getApiMessage(
          error,
          "Detail pembelian belum dapat dimuat.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchPurchaseDetail();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchPurchaseDetail]);

  useEffect(() => {
    if (!voidOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !voidLoading) {
        setVoidOpen(false);
      }
    };

    document.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [voidLoading, voidOpen]);

  const paymentSummary = useMemo(() => {
    if (!purchase) {
      return {
        total: 0,
        paid: 0,
        remaining: 0,
      };
    }

    return {
      total: Number(purchase.grand_total || 0),
      paid: Number(purchase.paid_amount || 0),
      remaining: Number(purchase.remaining_amount || 0),
    };
  }, [purchase]);

  const handleVoidPurchase = async () => {
    if (!purchase) return;

    if (!voidReason.trim()) {
      toast.warning(
        "Alasan wajib diisi",
        "Masukkan alasan pembatalan pembelian.",
      );
      return;
    }

    const approved = await confirm({
      title: "Batalkan Pembelian?",
      message:
        "Stok batch pembelian dan hutang supplier akan disesuaikan jika transaksi memenuhi syarat pembatalan.",
      confirmText: "Void Pembelian",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!approved) return;

    try {
      setVoidLoading(true);

      await api.patch(`/purchases/${purchase.id}/void`, {
        reason: voidReason.trim(),
      });

      toast.success(
        "Pembelian berhasil dibatalkan",
        "Stok dan hutang supplier sudah diperbarui.",
      );

      setVoidOpen(false);
      setVoidReason("");
      await fetchPurchaseDetail();
    } catch (error) {
      toast.error(
        "Gagal membatalkan pembelian",
        getApiMessage(
          error,
          "Pembelian belum berhasil dibatalkan.",
        ),
      );
    } finally {
      setVoidLoading(false);
    }
  };

  if (loading) {
    return (
      <main className="purchase-detail-shell w-full max-w-none space-y-3">
        <div className="h-12 animate-pulse rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
        <div className="h-24 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
        <div className="h-[300px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      </main>
    );
  }

  if (!purchase) {
    return (
      <main className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-center">
        <ShieldAlert size={24} className="report-danger-text" />
        <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
          Detail pembelian tidak ditemukan
        </p>
        <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
          {loadError || "Data pembelian tidak tersedia."}
        </p>
        <button
          type="button"
          onClick={() => navigate("/purchases")}
          className="mt-5 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-4 py-2.5 text-xs font-black text-[rgb(var(--btp-primary-foreground))]"
        >
          Kembali ke Pembelian
        </button>
      </main>
    );
  }

  const isVoid = purchase.payment_status === "VOID";
  const hasDebt = paymentSummary.remaining > 0 && !isVoid;

  return (
    <main className="studio-procurement purchase-detail-shell purchase-detail-enter bqf-procurement bqf-purchase-detail w-full max-w-none space-y-3">
      <style>{`
        @keyframes purchaseDetailEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes purchaseDetailModalEnter {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .purchase-detail-enter {
          animation: purchaseDetailEnter 220ms ease-out both;
        }

        .purchase-detail-modal-enter {
          animation: purchaseDetailModalEnter 190ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .purchase-detail-enter,
          .purchase-detail-modal-enter {
            animation: none;
          }
        }
      `}</style>

      <header className="bqfp-hero flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] pb-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate("/purchases")}
            className="mb-3 flex cursor-pointer items-center gap-2 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:text-[rgb(var(--btp-primary))]"
          >
            <ArrowLeft size={13} />
            Kembali ke Pembelian
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="max-w-full break-words text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
              {purchase.supplier_invoice || "-"}
            </h1>

            <span
              className={`rounded-lg px-2.5 py-1 text-[8px] font-black uppercase tracking-[0.06em] ${getStatusClass(
                purchase.payment_status,
              )}`}
            >
              {getStatusLabel(purchase.payment_status)}
            </span>
          </div>

          <p className="mt-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
            Detail item, nilai invoice, pembayaran, dan audit pembelian.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {hasDebt && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/supplier-debts?purchaseId=${purchase.id}`,
                )
              }
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-4 text-[10px] font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
            >
              <CircleDollarSign size={13} />
              Kelola Pembayaran
            </button>
          )}

          {!isVoid && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/supplier-returns/create?purchaseId=${purchase.id}`,
                )
              }
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] px-4 text-[10px] font-black btp-warning-readable-text transition hover:bg-amber-400/[0.07]"
            >
              <Undo2 size={13} />
              Retur Supplier
            </button>
          )}

          {(hasDebt || !isVoid) && (
            <details className="live6-purchase-actions">
              <summary>Koreksi nota <span aria-hidden="true">⌄</span></summary>
              <div className="live6-purchase-action-list">
          {hasDebt && (
            <button
              type="button"
              onClick={() =>
                navigate(`/purchases/${purchase.id}/edit`)
              }
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 purchase-soft-panel rounded-xl border px-4 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
            >
              <Edit3 size={13} />
              Edit
            </button>
          )}

          {!isVoid && (
            <button
              type="button"
              onClick={() => setVoidOpen(true)}
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/15 bg-rose-400/[0.035] px-4 text-[10px] font-black report-danger-text transition hover:bg-rose-400/[0.07]"
            >
              <RotateCcw size={13} />
              Void
            </button>
          )}
              </div>
            </details>
          )}
        </div>
      </header>

      <section className="live6-purchase-meta bqfp-meta-grid grid border-y border-[rgb(var(--btp-border))] sm:grid-cols-2 xl:grid-cols-5">
        <div className="border-b border-[rgb(var(--btp-border))] px-2.5 py-2.5 sm:border-r xl:border-b-0">
          <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
            Supplier
          </p>
          <p className="mt-1.5 truncate text-xs font-black text-[rgb(var(--btp-text))]">
            {purchase.suppliers?.supplier_name || "-"}
          </p>
        </div>

        <div className="border-b border-[rgb(var(--btp-border))] px-2.5 py-2.5 sm:border-b-0 xl:border-r">
          <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
            Nota Supplier
          </p>
          <p className="mt-1.5 truncate text-xs font-black text-[rgb(var(--btp-text-muted))]">
            {purchase.supplier_invoice || "-"}
          </p>
        </div>

        <div className="border-b border-[rgb(var(--btp-border))] px-2.5 py-2.5 sm:border-r xl:border-b-0">
          <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
            Tanggal Pembelian
          </p>
          <p className="mt-1.5 truncate text-xs font-black text-[rgb(var(--btp-text-muted))]">
            {formatDate(purchase.created_at)}
          </p>
        </div>

        <div className="border-b border-[rgb(var(--btp-border))] px-2.5 py-2.5 sm:border-b-0 xl:border-r">
          <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
            Jatuh Tempo
          </p>
          <p className="mt-1.5 truncate text-xs font-black btp-warning-readable-text">
            {formatDate(purchase.due_date)}
          </p>
        </div>

        <div className="px-2.5 py-2.5">
          <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
            Jumlah Item
          </p>
          <p className="number-display mt-1.5 text-xs font-black text-[rgb(var(--btp-primary))]">
            {purchase.purchase_items.length}
          </p>
        </div>
      </section>

      <section className="bqfp-financial-stats" aria-label="Ringkasan nilai pembelian">
        <FocusStat label="Total Invoice" value={formatRupiah(paymentSummary.total)} note="Nilai nota supplier" tone="teal" />
        <FocusStat label="Sudah Dibayar" value={formatRupiah(paymentSummary.paid)} note="Pembayaran tercatat" tone="blue" />
        <FocusStat label="Sisa Hutang" value={formatRupiah(paymentSummary.remaining)} note={isVoid ? "Nota telah di-void" : "Saldo yang belum dibayar"} tone={paymentSummary.remaining > 0 ? "amber" : "neutral"} />
      </section>

      <section className="bqfp-section bqfp-items-section">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
              Item Pembelian
            </h2>
            <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Barang yang masuk dari nota supplier ini.
            </p>
          </div>

          <PackageOpen size={17} className="text-[rgb(var(--btp-text-soft))]" />
        </div>

        {purchase.purchase_items.length === 0 ? (
          <div className="border-y border-[rgb(var(--btp-border))] py-12 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Tidak ada item pembelian.
          </div>
        ) : (
          <>
            <div className="bqfp-table-wrap hidden border-y border-[rgb(var(--btp-border))] md:block">
              <table className="w-full table-fixed text-left">
                <colgroup>
                  <col className="w-[38%]" />
                  <col className="w-[17%]" />
                  <col className="w-[12%]" />
                  <col className="w-[17%]" />
                  <col className="w-[16%]" />
                </colgroup>

                <thead>
                  <tr className="border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                    <th className="px-2.5 py-2.5">Produk</th>
                    <th className="px-2.5 py-2.5">SKU</th>
                    <th className="px-2.5 py-2.5 text-center">Qty</th>
                    <th className="px-2.5 py-2.5 text-right">HPP / Unit</th>
                    <th className="px-2.5 py-2.5 text-right">Total HPP</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-white/[0.06]">
                  {purchase.purchase_items.map((item) => (
                    <tr
                      key={item.id}
                      className="transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    >
                      <td className="px-2.5 py-2.5">
                        <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {item.products?.name ||
                            item.products?.product_name ||
                            "-"}
                        </p>
                        <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {item.purchase_unit_name ||
                            item.products?.base_unit ||
                            "Unit"}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <p className="truncate text-xs font-bold text-[rgb(var(--btp-primary))]">
                          {item.products?.sku || "-"}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5 text-center">
                        <span className="number-display inline-flex rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-2.5 py-1 text-[9px] font-black text-[rgb(var(--btp-text-muted))]">
                          {Number(item.qty || 0)}
                        </span>
                      </td>

                      <td className="px-2.5 py-2.5 text-right">
                        <p className="number-display truncate text-xs font-black text-[rgb(var(--btp-text-muted))]">
                          {formatRupiah(item.cost_price)}
                        </p>
                        {item.invoice_unit_cost != null &&
                          Math.abs(Number(item.invoice_unit_cost) - Number(item.cost_price)) > 0.004 && (
                            <p className="mt-1 truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Nota {formatRupiah(item.invoice_unit_cost)}
                            </p>
                          )}
                      </td>

                      <td className="px-2.5 py-2.5 text-right">
                        <p className="number-display truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {formatRupiah(item.total_price)}
                        </p>
                        {item.invoice_total != null &&
                          Math.abs(Number(item.invoice_total) - Number(item.total_price)) > 0.004 && (
                            <p className="mt-1 truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Nota {formatRupiah(item.invoice_total)}
                            </p>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))] md:hidden">
              {purchase.purchase_items.map((item) => (
                <article key={item.id} className="py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                        {item.products?.name ||
                          item.products?.product_name ||
                          "-"}
                      </p>
                      <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {item.products?.sku || "-"} ·{" "}
                        {Number(item.qty || 0)}{" "}
                        {item.purchase_unit_name ||
                          item.products?.base_unit ||
                          "unit"}
                      </p>
                    </div>

                    <p className="number-display shrink-0 text-xs font-black text-[rgb(var(--btp-text))]">
                      {formatRupiah(item.total_price)}
                    </p>
                  </div>

                  <p className="number-display mt-2 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    Modal {formatRupiah(item.cost_price)}
                  </p>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="bqfp-section bqfp-tax-section border-y border-[rgb(var(--btp-border))] py-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
              Rincian PPN Supplier
            </h2>
            <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {getTaxModeLabel(purchase.tax_mode)}
            </p>
          </div>
          <ReceiptText size={17} className="text-[rgb(var(--btp-primary))]" />
        </div>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
          {[
            ["Subtotal Item", purchase.subtotal],
            ["DPP", Number(purchase.tax_base_amount || 0) > 0 ? purchase.tax_base_amount : purchase.subtotal],
            [
              `PPN${Number(purchase.tax_rate || 0) > 0 ? ` (${Number(purchase.tax_rate || 0)}%)` : ""}`,
              purchase.tax_amount || 0,
            ],
            ["Pembulatan", purchase.rounding_adjustment || 0],
            ["Total Nota", purchase.grand_total],
            [
              "Perlakuan HPP",
              String(purchase.tax_cost_mode || "EXCLUDE_FROM_HPP").toUpperCase() ===
              "CAPITALIZE_TO_HPP"
                ? "Masuk HPP"
                : "Terpisah",
            ],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 py-3"
            >
              <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                {label}
              </p>
              <p className="number-display mt-2 text-xs font-black text-[rgb(var(--btp-text))]">
                {typeof value === "string" ? value : formatRupiah(value)}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="bqfp-section bqfp-payments-section">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
              History Pembayaran
            </h2>
            <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Read-only untuk audit satu nota pembelian.
            </p>
          </div>

          <Wallet size={17} className="text-[rgb(var(--btp-text-soft))]" />
        </div>

        {purchase.purchase_payments.length === 0 ? (
          <div className="border-y border-[rgb(var(--btp-border))] py-12 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Belum ada pembayaran.
          </div>
        ) : (
          <div className="bqfp-payment-history divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
            {purchase.purchase_payments.map(
              (payment, index) => {
                const returnCredit =
                  payment.payment_method ===
                  "SUPPLIER_RETURN_CREDIT";

                return (
                  <div
                    key={payment.id}
                    className="grid gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                  >
                    <span
                      className={`number-display flex h-8 w-8 items-center justify-center rounded-xl text-[10px] font-black ring-1 ${
                        returnCredit
                          ? "bg-amber-500/[0.08] btp-warning-readable-text ring-amber-400/15"
                          : "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-cyan-400/15"
                      }`}
                    >
                      {index + 1}
                    </span>

                    <div className="min-w-0">
                      <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                        {returnCredit
                          ? "Potong Nota Retur Supplier"
                          : payment.payment_method || "-"}
                      </p>
                      <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {formatDate(payment.payment_date)}
                      </p>
                      <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                        {payment.notes || "Tanpa catatan"}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="number-display text-sm font-black btp-success-readable-text">
                        +{formatRupiah(
                          payment.payment_amount,
                        )}
                      </p>

                      {returnCredit ? (
                        <span className="mt-2 inline-block text-[8px] font-black btp-warning-readable-text">
                          CREDIT RETUR
                        </span>
                      ) : payment.proof_image ? (
                        <SecurePaymentProofLink
                          proofPath={payment.proof_image}
                          className="mt-2 inline-flex items-center gap-1.5 text-[9px] font-black text-[rgb(var(--btp-primary))] transition hover:text-[rgb(var(--btp-primary))]"
                        >
                          <FileImage size={12} />
                          Lihat Bukti
                        </SecurePaymentProofLink>
                      ) : (
                        <span className="mt-2 inline-block text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                          Tanpa bukti
                        </span>
                      )}
                    </div>
                  </div>
                );
              },
            )}
          </div>
        )}
      </section>

      {purchase.notes && (
        <section className="border-y border-[rgb(var(--btp-border))] py-4">
          <div className="flex items-start gap-3">
            <ReceiptText
              size={15}
              className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
            />
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                Catatan Pembelian
              </p>
              <p className="mt-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                {purchase.notes}
              </p>
            </div>
          </div>
        </section>
      )}

      {voidOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-procurement-portal forma-dialog-backdrop fixed inset-0 z-[300] grid place-items-center px-4 py-6">
            <button
              type="button"
              aria-label="Tutup modal void pembelian"
              onClick={() => {
                if (!voidLoading) setVoidOpen(false);
              }}
              className="purchase-modal-backdrop absolute inset-0 cursor-default backdrop-blur-[1px]"
            />

            <div className="purchase-modal-panel bqfp-void-modal purchase-detail-modal-enter relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border shadow-[0_32px_100px_rgba(0,0,0,0.25)]">
              <header className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] report-danger-text">
                    Void Purchase
                  </p>
                  <h2 className="mt-1.5 text-lg font-black text-[rgb(var(--btp-text))]">
                    Batalkan Pembelian
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    Hanya dapat dilakukan jika batch dan pembayaran memenuhi syarat.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!voidLoading) setVoidOpen(false);
                  }}
                  disabled={voidLoading}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="p-4">
                <label>
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                    Alasan Pembatalan
                  </span>

                  <textarea
                    autoFocus
                    rows={4}
                    value={voidReason}
                    onChange={(event) =>
                      setVoidReason(event.target.value)
                    }
                    placeholder="Contoh: salah input nota, qty, atau modal"
                    className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-rose-400/45"
                  />
                </label>
              </div>

              <footer className="flex justify-end gap-2 border-t border-[rgb(var(--btp-border))] p-4">
                <button
                  type="button"
                  onClick={() => setVoidOpen(false)}
                  disabled={voidLoading}
                  className="min-h-10 cursor-pointer purchase-soft-panel rounded-xl border px-4 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] disabled:opacity-40"
                >
                  Batal
                </button>

                <button
                  type="button"
                  onClick={() => void handleVoidPurchase()}
                  disabled={voidLoading}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 text-[10px] font-black text-[rgb(var(--btp-text))] transition hover:bg-rose-400 disabled:opacity-40"
                >
                  <RotateCcw size={13} />
                  {voidLoading
                    ? "Memproses..."
                    : "Void Pembelian"}
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}
    </main>
  );
}