import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import {
  AlertTriangle,
  ArrowRight,
  BadgeDollarSign,
  Check,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";

import api from "../api/api";
import { useConfirm } from "./ui/confirm-context";
import { useToast } from "./ui/toast-context";

type PriceReviewUnit = {
  product_unit_id: number;
  unit_name: string;
  conversion_qty: number;
  cost_per_unit: number;
  current_selling_price: number;
  current_customer_price: number;
  customer_follows_retail: boolean;
  suggested_selling_price: number;
  suggested_customer_price: number;
  selling_price_gap: number;
  customer_price_gap: number;
  needs_selling_update: boolean;
  needs_customer_update: boolean;
};

type PriceReviewItem = {
  product_id: number;
  sku: string;
  name: string;
  category_name: string | null;
  pump_type: string | null;
  reference_cost_base: number;
  reference_source: "ACTIVE_BATCH_HIGHEST_HPP" | "PRODUCT_COST_FALLBACK";
  reference_batch_id: number | null;
  reference_purchase_id: number | null;
  reference_supplier_invoice: string | null;
  reference_purchase_date: string | null;
  active_batch_count: number;
  maximum_price_gap: number;
  units: PriceReviewUnit[];
};

type PriceReviewSnapshot = {
  generated_at: string;
  review_method: "HIGHEST_ACTIVE_HPP";
  total_products_reviewed: number;
  products_needing_review: number;
  units_needing_review: number;
  total_retail_gap: number;
  total_customer_gap: number;
  items: PriceReviewItem[];
};

type ProductPriceReviewPanelProps = {
  onPricesApplied?: () => void | Promise<void>;
};

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return (
      error.response?.data?.message ||
      error.message ||
      "Review harga belum dapat diproses."
    );
  }

  return error instanceof Error
    ? error.message
    : "Review harga belum dapat diproses.";
}

export default function ProductPriceReviewPanel({
  onPricesApplied,
}: ProductPriceReviewPanelProps) {
  const toast = useToast();
  const { confirm } = useConfirm();

  const [snapshot, setSnapshot] = useState<PriceReviewSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [applyingProductId, setApplyingProductId] = useState<number | null>(
    null,
  );

  const loadReview = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      setError("");

      const response = await api.get("/products/price-review");
      setSnapshot(response.data as PriceReviewSnapshot);
    } catch (requestError) {
      console.error("Gagal memuat review harga:", requestError);
      setError(getErrorMessage(requestError));
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;

    api
      .get("/products/price-review")
      .then((response) => {
        if (!active) return;
        setSnapshot(response.data as PriceReviewSnapshot);
        setError("");
      })
      .catch((requestError) => {
        console.error("Gagal memuat review harga:", requestError);
        if (!active) return;
        setError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const applyRecommendation = async (item: PriceReviewItem) => {
    const approved = await confirm({
      title: "Terapkan saran harga?",
      message: `${item.name} akan diperbarui berdasarkan HPP aktif tertinggi ${formatRupiah(item.reference_cost_base)}. Harga tidak akan diturunkan dan perubahan dicatat di Activity Logs.`,
      confirmText: "Terapkan Harga",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!approved) return;

    try {
      setApplyingProductId(item.product_id);

      await api.patch(`/products/${item.product_id}/price-review`, {
        expected_reference_cost: item.reference_cost_base,
        unit_prices: item.units.map((unit) => ({
          product_unit_id: unit.product_unit_id,
          suggested_selling_price: unit.suggested_selling_price,
          suggested_customer_price: unit.suggested_customer_price,
        })),
      });

      toast.success(
        "Harga berhasil diperbarui",
        `${item.name} sudah mengikuti saran HPP terbaru.`,
      );

      await loadReview(false);
      await onPricesApplied?.();
    } catch (requestError) {
      const message = getErrorMessage(requestError);
      toast.error("Gagal memperbarui harga", message);

      if (axios.isAxiosError(requestError) && requestError.response?.status === 409) {
        await loadReview(false);
      }
    } finally {
      setApplyingProductId(null);
    }
  };

  const needsReview = Number(snapshot?.products_needing_review || 0);
  const isHealthy = !loading && !error && needsReview === 0;

  return (
    <>
      <section className="live-inventory-review" data-state={error ? "error" : isHealthy ? "healthy" : loading ? "loading" : "warning"}>
        <div className="live-inventory-review-copy">
          {loading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : isHealthy ? <Check className="h-5 w-5 shrink-0 btp-success-readable-text" /> : <BadgeDollarSign className="h-5 w-5 shrink-0 text-amber-500" />}
          <div className="min-w-0">
            <h2>{loading ? "Memeriksa harga terhadap HPP terbaru..." : error ? "Review harga belum tersedia" : isHealthy ? "Harga jual aman terhadap HPP aktif" : `${needsReview} produk · ${snapshot?.units_needing_review || 0} satuan perlu review harga`}</h2>
            <p>{error ? error : "Acuan HPP aktif tertinggi. Harga tidak diubah otomatis."}</p>
          </div>
        </div>
        <div className="live-inventory-review-buttons">
          <button type="button" onClick={() => void loadReview()} disabled={loading} className="live-review-secondary">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Periksa Ulang
          </button>
          {!error && needsReview > 0 && <button type="button" onClick={() => setOpen(true)} className="live-review-primary">
            <Sparkles className="h-4 w-4" /> Tinjau Harga
          </button>}
        </div>
      </section>

      {open &&
        createPortal(
          <div className="studio-inventory-portal forma-dialog-backdrop live-price-drawer fixed inset-0 z-[180] flex items-center justify-center p-3 sm:p-6">
            <button
              type="button"
              aria-label="Tutup review harga"
              className="absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-sm"
              onClick={() => {
                if (applyingProductId === null) setOpen(false);
              }}
            />

            <div className="studio-price-review-dialog relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] p-5">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                    <BadgeDollarSign className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-black text-[rgb(var(--btp-text))]">
                      Auto Price Update Review
                    </h2>
                    <p className="mt-1 text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))]">
                      Saran memakai HPP aktif tertinggi. Sistem hanya menaikkan harga yang berada di bawah batas; tidak ada perubahan otomatis.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={applyingProductId !== null}
                  className="btp-btn-muted flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>

              <div className="grid gap-3 border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-4 sm:grid-cols-3">
                <SummaryBox
                  label="Produk Perlu Review"
                  value={String(snapshot?.products_needing_review || 0)}
                />
                <SummaryBox
                  label="Satuan Terdampak"
                  value={String(snapshot?.units_needing_review || 0)}
                />
                <SummaryBox
                  label="Akumulasi Gap Harga Umum"
                  value={formatRupiah(snapshot?.total_retail_gap || 0)}
                />
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
                {(snapshot?.items || []).map((item) => (
                  <article
                    key={item.product_id}
                    className="overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.40)]"
                  >
                    <div className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] p-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                            {item.name}
                          </h3>
                          <span className="rounded-md bg-[rgb(var(--btp-surface-3)/0.75)] px-2 py-1 text-[9px] font-black text-[rgb(var(--btp-text-soft))]">
                            {item.sku}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                          HPP referensi {formatRupiah(item.reference_cost_base)} · {item.active_batch_count} batch aktif
                          {item.reference_supplier_invoice
                            ? ` · Nota ${item.reference_supplier_invoice}`
                            : ""}
                          {item.reference_purchase_date
                            ? ` · ${formatDate(item.reference_purchase_date)}`
                            : ""}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void applyRecommendation(item)}
                        disabled={applyingProductId !== null}
                        className="btp-action-primary inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {applyingProductId === item.product_id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        Terapkan Saran
                      </button>
                    </div>

                    <div className="grid gap-3 p-4 xl:grid-cols-2">
                      {item.units.map((unit) => (
                        <div
                          key={unit.product_unit_id}
                          className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.72)] p-3"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                Satuan {unit.unit_name}
                              </p>
                              <p className="mt-0.5 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                                HPP per satuan {formatRupiah(unit.cost_per_unit)}
                              </p>
                            </div>
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                          </div>

                          <PriceChangeRow
                            label="Konsumen Umum"
                            current={unit.current_selling_price}
                            suggested={unit.suggested_selling_price}
                            active={unit.needs_selling_update}
                          />

                          {unit.customer_follows_retail ? (
                            <p className="mt-2 rounded-lg bg-[rgb(var(--btp-surface-3)/0.55)] px-3 py-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Harga langganan mengikuti harga umum (nilai tersimpan 0).
                            </p>
                          ) : (
                            <PriceChangeRow
                              label="Langganan / Tukang"
                              current={unit.current_customer_price}
                              suggested={unit.suggested_customer_price}
                              active={unit.needs_customer_update}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.65)] px-3 py-2.5">
      <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
        {value}
      </p>
    </div>
  );
}

function PriceChangeRow({
  label,
  current,
  suggested,
  active,
}: {
  label: string;
  current: number;
  suggested: number;
  active: boolean;
}) {
  return (
    <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
      <div className="min-w-0 rounded-lg bg-[rgb(var(--btp-surface-3)/0.50)] px-3 py-2">
        <p className="text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
          {label} Sekarang
        </p>
        <p className="number-display mt-1 truncate text-xs font-black text-[rgb(var(--btp-text))]">
          {formatRupiah(current)}
        </p>
      </div>

      <ArrowRight className="h-4 w-4 text-[rgb(var(--btp-text-soft))]" />

      <div
        className={`min-w-0 rounded-lg px-3 py-2 ${
          active
            ? "border border-amber-400/20 bg-amber-500/10"
            : "bg-[rgb(var(--btp-surface-3)/0.50)]"
        }`}
      >
        <p className="text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
          Saran
        </p>
        <p
          className={`number-display mt-1 truncate text-xs font-black ${
            active ? "text-amber-300" : "text-[rgb(var(--btp-text))]"
          }`}
        >
          {formatRupiah(suggested)}
        </p>
      </div>
    </div>
  );
}
