import "./studio-sales.css";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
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
  RotateCcw,
  ShieldCheck,
  UserRound,
  WalletCards,
} from "lucide-react";

import api from "../api/api";
import { sendProtectedMutation } from "../utils/mutationIdempotency";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./sales-operations-focus.css";
import QuarantineDispositionFields, {
  getStockDestination,
  requiresCustomerComplaint,
  type ItemConditionCode,
  type ReturnReasonCode,
} from "../components/QuarantineDispositionFields";

type RefundMethod = "CASH" | "TRANSFER";
type CashSource = "CASH_DRAWER" | "CASH_STORAGE";
type ReturnSourceType = "SALE_ITEM" | "EXCHANGE_NEW_ITEM";

type StockBatchOption = {
  id: number;
  stock_batch_id: number;
  qty: number | string;
  cost_price: number | string;
};

type SaleItem = {
  id: number;
  product_id?: number;
  group_name?: string | null;
  qty: number | string;
  unit_price?: number | string | null;
  total_price?: number | string | null;
  products?: {
    name?: string | null;
    product_name?: string | null;
    sku?: string | null;
    item_type?: "STOCK" | "SERVICE" | string | null;
    track_stock?: boolean | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
  return_items?: {
    id?: number;
    qty: number | string;
    total?: number | string | null;
  }[];
  sale_item_batches?: StockBatchOption[];
};

type ReturnRecordItem = {
  id?: number;
  sale_item_id?: number | null;
  exchange_new_item_id?: number | null;
  qty: number | string;
  total?: number | string | null;
};

type SaleReturnRecord = {
  id: number;
  total_return: number | string;
  reason?: string | null;
  notes?: string | null;
  refund_method?: string | null;
  created_at?: string | null;
  return_items: ReturnRecordItem[];
};

type ExchangeReturnRecord = {
  id: number;
  sale_item_id?: number | null;
  exchange_new_item_id?: number | null;
  product_id?: number;
  qty: number | string;
  unit_price: number | string;
  total: number | string;
};

type ExchangeNewRecord = {
  id: number;
  product_id?: number;
  qty: number | string;
  unit_price: number | string;
  total: number | string;
  products?: {
    name?: string | null;
    sku?: string | null;
    item_type?: "STOCK" | "SERVICE" | string | null;
    track_stock?: boolean | null;
  } | null;
  product_units?: {
    unit_name?: string | null;
  } | null;
  exchange_new_item_batches?: StockBatchOption[];
};

type ExchangeTransaction = {
  id: number;
  exchange_number?: string | null;
  created_at?: string | null;
  exchange_return_items: ExchangeReturnRecord[];
  exchange_new_items: ExchangeNewRecord[];
};

type SaleDetail = {
  id: number;
  invoice_number: string;
  customer_name?: string | null;
  payment_method?: string | null;
  payment_status: string;
  transaction_type?: string | null;
  created_at?: string | null;
  sale_date?: string | null;
  grand_total: number | string;
  paid_amount?: number | string | null;
  remaining_amount?: number | string | null;
  sale_items: SaleItem[];
  returns?: SaleReturnRecord[];
  exchange_transactions?: ExchangeTransaction[];
  financial_summary?: {
    finalRevenue?: number;
    totalPaid?: number;
    remainingDebt?: number;
    returnRevenue?: number;
  };
};

type CurrentReturnItem = {
  key: string;
  source_type: ReturnSourceType;
  source_id: number;
  sale_item_id: number | null;
  exchange_new_item_id: number | null;
  product_id?: number;
  name: string;
  sku: string;
  unit_name: string;
  qty: number;
  unit_price: number;
  total: number;
  origin_label: string;
  stock_batches: StockBatchOption[];
  is_service: boolean;
};

type SelectedReturnItem = {
  key: string;
  source_type: ReturnSourceType;
  source_id: number;
  sale_item_id: number | null;
  exchange_new_item_id: number | null;
  qty: number;
  manual_amount: string;
};

const CASH_SOURCE_LABEL: Record<CashSource, string> = {
  CASH_DRAWER: "Kas Laci Hari Ini",
  CASH_STORAGE: "Kas Simpanan",
};

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumberInput(value: string | number) {
  const digits = String(value ?? "").replace(/\D/g, "");

  if (!digits) return "";

  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function normalizeNumberInput(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!digits) return "";

  return digits.replace(/^0+(?=\d)/, "");
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getFinalRemainingDebt(sale: SaleDetail | null) {
  if (!sale) return 0;

  return Number(
    sale.financial_summary?.remainingDebt ?? sale.remaining_amount ?? 0,
  );
}

function getFinalRevenue(sale: SaleDetail | null) {
  if (!sale) return 0;

  return Number(sale.financial_summary?.finalRevenue ?? sale.grand_total ?? 0);
}

function getCurrentReturnItems(sale: SaleDetail | null): CurrentReturnItem[] {
  if (!sale) return [];

  const exchanges = [...(sale.exchange_transactions || [])].sort((a, b) => {
    const aTime = new Date(a.created_at || 0).getTime();
    const bTime = new Date(b.created_at || 0).getTime();

    if (aTime !== bTime) return aTime - bTime;
    return a.id - b.id;
  });

  const allExchangeReturns = exchanges.flatMap(
    (exchange) => exchange.exchange_return_items || [],
  );

  const allNormalReturns =
    sale.returns?.flatMap((returnRecord) => returnRecord.return_items || []) ||
    [];

  const originalItems: CurrentReturnItem[] = (sale.sale_items || [])
    .map((item) => {
      const originalQty = Number(item.qty || 0);

      const returnedQty = item.return_items?.length
        ? item.return_items.reduce(
            (sum, returnItem) => sum + Number(returnItem.qty || 0),
            0,
          )
        : allNormalReturns
            .filter(
              (returnItem) => Number(returnItem.sale_item_id || 0) === item.id,
            )
            .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

      const exchangedQty = allExchangeReturns
        .filter(
          (returnItem) => Number(returnItem.sale_item_id || 0) === item.id,
        )
        .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

      const remainingQty = Math.max(
        0,
        originalQty - returnedQty - exchangedQty,
      );

      const netUnitPrice =
        originalQty > 0
          ? Number(item.total_price || 0) / originalQty
          : Number(item.unit_price || 0);

      return {
        key: `SALE_ITEM:${item.id}`,
        source_type: "SALE_ITEM" as const,
        source_id: item.id,
        sale_item_id: item.id,
        exchange_new_item_id: null,
        product_id: item.product_id,
        name: item.products?.name || item.products?.product_name || "-",
        sku: item.products?.sku || "-",
        unit_name: item.product_units?.unit_name || "Unit",
        qty: remainingQty,
        unit_price: netUnitPrice,
        total: remainingQty * netUnitPrice,
        origin_label: "Pembelian awal",
        stock_batches: item.sale_item_batches || [],
        is_service:
          String(item.products?.item_type || "STOCK").toUpperCase() === "SERVICE" ||
          item.products?.track_stock === false,
      };
    })
    .filter((item) => item.qty > 0);

  const replacementItems: CurrentReturnItem[] = exchanges.flatMap((exchange) =>
    (exchange.exchange_new_items || [])
      .map((item) => {
        const exchangedAgainQty = allExchangeReturns
          .filter(
            (returnItem) =>
              Number(returnItem.exchange_new_item_id || 0) === item.id,
          )
          .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

        const returnedQty = allNormalReturns
          .filter(
            (returnItem) =>
              Number(returnItem.exchange_new_item_id || 0) === item.id,
          )
          .reduce((sum, returnItem) => sum + Number(returnItem.qty || 0), 0);

        const remainingQty = Math.max(
          0,
          Number(item.qty || 0) - exchangedAgainQty - returnedQty,
        );
        const unitPrice = Number(item.unit_price || 0);

        return {
          key: `EXCHANGE_NEW_ITEM:${item.id}`,
          source_type: "EXCHANGE_NEW_ITEM" as const,
          source_id: item.id,
          sale_item_id: null,
          exchange_new_item_id: item.id,
          product_id: item.product_id,
          name: item.products?.name || "-",
          sku: item.products?.sku || "-",
          unit_name: item.product_units?.unit_name || "Unit",
          qty: remainingQty,
          unit_price: unitPrice,
          total: remainingQty * unitPrice,
          origin_label: exchange.exchange_number || `Exchange #${exchange.id}`,
          stock_batches: item.exchange_new_item_batches || [],
          is_service:
            String(item.products?.item_type || "STOCK").toUpperCase() === "SERVICE" ||
            item.products?.track_stock === false,
        };
      })
      .filter((item) => item.qty > 0),
  );

  return [...originalItems, ...replacementItems];
}

/*
 * ReturnPage light mode visual cleanup v2:
 * - Root shell fixed.
 * - Decorative glow removed.
 * - Dark/gradient sections replaced with solid theme surfaces.
 *
 * ReturnPage transaction theme shell v1:
 * - Adds return-page-shell root class for CSS-only light/dark cleanup.
 * - Business logic unchanged.
 */
export default function ReturnPage() {
  const params = useParams<{ saleId?: string; id?: string }>();
  const routeSaleId = params.saleId || params.id || "";
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [selectedItems, setSelectedItems] = useState<SelectedReturnItem[]>([]);
  const [refundMethod, setRefundMethod] = useState<RefundMethod>("CASH");
  const [refundCashSource, setRefundCashSource] =
    useState<CashSource>("CASH_DRAWER");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [returnReasonCode, setReturnReasonCode] =
    useState<ReturnReasonCode>("LAINNYA");
  const [conditionCode, setConditionCode] =
    useState<ItemConditionCode>("SALEABLE");
  const [customerComplaint, setCustomerComplaint] = useState("");
  const [quarantineLocation, setQuarantineLocation] = useState("");
  const [saleLoading, setSaleLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    if (!routeSaleId) {
      return () => {
        active = false;
      };
    }

    api
      .get(`/sales/${routeSaleId}`)
      .then((response) => {
        if (!active) return;
        setSale(response.data);
      })
      .catch((error) => {
        if (!active) return;

        console.error("Gagal mengambil detail transaksi:", error);
        setSale(null);
        toast.error(
          "Gagal mengambil detail transaksi",
          "Data invoice tidak dapat dimuat.",
        );
      })
      .finally(() => {
        if (!active) return;
        setSaleLoading(false);
      });

    return () => {
      active = false;
    };
  }, [routeSaleId, toast]);

  const currentItems = useMemo(() => getCurrentReturnItems(sale), [sale]);

  const selectedRows = useMemo(
    () =>
      selectedItems
        .map((selectedItem) => {
          const currentItem = currentItems.find(
            (item) => item.key === selectedItem.key,
          );

          return currentItem
            ? {
                selectedItem,
                currentItem,
              }
            : null;
        })
        .filter(Boolean) as {
        selectedItem: SelectedReturnItem;
        currentItem: CurrentReturnItem;
      }[],
    [currentItems, selectedItems],
  );

  const refundAmount = useMemo(
    () =>
      selectedRows.reduce((sum, row) => {
        const manualAmount = Number(row.selectedItem.manual_amount || 0);
        const calculatedAmount =
          row.selectedItem.qty * row.currentItem.unit_price;

        return sum + (manualAmount > 0 ? manualAmount : calculatedAmount);
      }, 0),
    [selectedRows],
  );

  const automaticRefundAmount = useMemo(
    () =>
      selectedRows.reduce(
        (sum, row) => sum + row.selectedItem.qty * row.currentItem.unit_price,
        0,
      ),
    [selectedRows],
  );

  const refundAdjustment = refundAmount - automaticRefundAmount;
  const remainingDebt = getFinalRemainingDebt(sale);
  const normalizedStatus = sale?.payment_status?.toUpperCase() || "";

  const canProcessReturn = Boolean(
    sale &&
    remainingDebt <= 0 &&
    !["VOID", "CANCELLED", "RETURNED"].includes(normalizedStatus) &&
    currentItems.length > 0,
  );

  const isFullReturn = Boolean(
    currentItems.length > 0 &&
    selectedItems.length === currentItems.length &&
    selectedRows.every(
      ({ selectedItem, currentItem }) => selectedItem.qty === currentItem.qty,
    ),
  );

  const projectedStatus = isFullReturn ? "RETURNED" : "PARTIAL_RETURN";
  const stockDestination = getStockDestination({
    reasonCode: returnReasonCode,
    conditionCode,
  });
  const complaintRequired = requiresCustomerComplaint({
    reasonCode: returnReasonCode,
    conditionCode,
  });


  const isReady = Boolean(
    canProcessReturn &&
    selectedItems.length > 0 &&
    refundAmount > 0 &&
    reason.trim() &&
    (!complaintRequired || customerComplaint.trim()),
  );

  const toggleItem = (item: CurrentReturnItem) => {
    if (!canProcessReturn) return;

    setSelectedItems((current) => {
      const exists = current.some((selected) => selected.key === item.key);

      if (exists) {
        return current.filter((selected) => selected.key !== item.key);
      }

      return [
        ...current,
        {
          key: item.key,
          source_type: item.source_type,
          source_id: item.source_id,
          sale_item_id: item.sale_item_id,
          exchange_new_item_id: item.exchange_new_item_id,
          qty: 1,
          manual_amount: "",
        },
      ];
    });
  };

  const updateSelectedItem = (
    key: string,
    updates: Partial<SelectedReturnItem>,
  ) => {
    setSelectedItems((current) =>
      current.map((item) =>
        item.key === key
          ? {
              ...item,
              ...updates,
            }
          : item,
      ),
    );
  };

  const selectAllItems = () => {
    if (!canProcessReturn) return;

    setSelectedItems(
      currentItems.map((item) => ({
        key: item.key,
        source_type: item.source_type,
        source_id: item.source_id,
        sale_item_id: item.sale_item_id,
        exchange_new_item_id: item.exchange_new_item_id,
        qty: item.qty,
        manual_amount: "",
      })),
    );
  };

  const handleSubmit = async () => {
    if (!sale || !isReady) return;

    const refundSourceLabel =
      refundMethod === "CASH"
        ? ` dari ${CASH_SOURCE_LABEL[refundCashSource]}`
        : "";

    const confirmed = await confirm({
      title: "Proses retur barang?",
      message: `Refund ${formatRupiah(refundAmount)} melalui ${refundMethod}${refundSourceLabel}. Barang akan masuk ${stockDestination === "QUARANTINE" ? "Stok Karantina" : "Stok Jual"}.`,
      confirmText: "Proses Retur",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setSubmitting(true);

      await sendProtectedMutation(api, "POST", `/sales/${sale.id}/return`, {
        reason: reason.trim(),
        notes: notes.trim() || null,
        refund_method: refundMethod,
        cash_source: refundMethod === "CASH" ? refundCashSource : null,
        total_return: refundAmount,
        return_mode: isFullReturn ? "FULL" : "ITEM",
        items: selectedRows.map(({ selectedItem, currentItem }) => ({
          source_type: selectedItem.source_type,
          source_id: selectedItem.source_id,
          sale_item_id: selectedItem.sale_item_id,
          exchange_new_item_id: selectedItem.exchange_new_item_id,
          return_qty: selectedItem.qty,
          is_full_return: selectedItem.qty === currentItem.qty,
          manual_return_amount:
            Number(selectedItem.manual_amount || 0) || undefined,
          stock_destination: stockDestination,
          return_reason_code: returnReasonCode,
          condition_code: conditionCode,
          customer_complaint: customerComplaint.trim() || null,
          location_note:
            stockDestination === "QUARANTINE"
              ? quarantineLocation.trim() || null
              : null,
          reason_note: reason.trim(),
        })),
      });

      toast.success(
        "Retur berhasil diproses",
        stockDestination === "QUARANTINE"
          ? "Barang bermasalah masuk stok karantina dan tidak tersedia di POS."
          : "Barang baik kembali ke stok jual; refund dan transaksi telah diperbarui.",
      );

      navigate(`/sales/${sale.id}`);
    } catch (error: unknown) {
      console.error("Gagal memproses retur:", error);

      const message =
        error && typeof error === "object" && "response" in error
          ? (
              error as {
                response?: {
                  data?: {
                    message?: string;
                  };
                };
              }
            ).response?.data?.message || "Gagal memproses retur"
          : "Gagal memproses retur";

      toast.error("Gagal memproses retur", message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!routeSaleId) {
    return (
      <main className="return-page-shell w-full max-w-none">
        <div className="rounded-2xl border border-red-400/20 bg-red-500/[0.06] p-4 text-center">
          <p className="text-sm font-black text-red-200">
            ID transaksi tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-medium text-red-300/60">
            Buka proses retur melalui halaman detail transaksi.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="studio-sales bqfo-sales bqfo-sales-return return-page-shell relative w-full max-w-none space-y-3">

      <header className="bqfo-sales-hero relative flex flex-col gap-3 border-b border-white/[0.07] pb-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() =>
              sale ? navigate(`/sales/${sale.id}`) : navigate("/sales")
            }
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/[0.035] text-[rgb(var(--btp-text-muted))] transition hover:border-white/20 hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
          >
            <ArrowLeft className="size-5" />
          </button>

          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-2xl">
                Retur Barang
              </h1>


            </div>

            <p className="text-sm font-medium text-[rgb(var(--btp-text-soft))]">
              Batalkan barang atau jasa aktif, catat refund, dan pulihkan stok hanya untuk produk fisik.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-emerald-400/15 bg-emerald-500/[0.07] px-3 py-2.5">
          <ShieldCheck className="size-4 text-emerald-400" />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/70">
              Akses transaksi
            </p>
            <p className="text-xs font-bold text-emerald-200">Owner verified</p>
          </div>
        </div>
      </header>

      {saleLoading ? (
        <section className="return-solid-section rounded-2xl border p-10 text-center text-sm font-bold text-[rgb(var(--btp-text-soft))]">
          Memuat detail transaksi...
        </section>
      ) : !sale ? (
        <section className="rounded-2xl border border-dashed border-white/[0.09] bg-white/[0.015] p-12 text-center">
          <ReceiptText className="mx-auto size-7 text-[rgb(var(--btp-text-soft))]" />
          <p className="mt-3 text-sm font-extrabold text-[rgb(var(--btp-text-muted))]">
            Detail transaksi tidak ditemukan
          </p>
          <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
            Kembali ke detail transaksi lalu buka proses retur kembali.
          </p>
        </section>
      ) : (
        <>
          {!canProcessReturn && (
            <section className="rounded-2xl border border-red-400/20 bg-red-500/[0.065] p-4">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-400">
                  <CircleAlert className="size-5" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-red-200">
                    Transaksi tidak dapat diretur
                  </h2>
                  <p className="mt-1 text-xs font-medium leading-5 text-red-300/60">
                    {remainingDebt > 0
                      ? "Invoice masih memiliki sisa hutang. Selesaikan pembayaran sebelum memproses retur."
                      : currentItems.length === 0
                        ? "Tidak ada barang aktif yang masih dapat diretur."
                        : "Status transaksi tidak memungkinkan proses retur."}
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="return-solid-section overflow-hidden rounded-2xl border p-4 shadow-2xl shadow-black/15 lg:p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-amber-400/20 bg-amber-500/10 text-amber-300">
                  <ReceiptText className="size-5" />
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="number-display font-mono text-base font-black tracking-tight text-[rgb(var(--btp-text))]">
                      {sale.invoice_number}
                    </p>
                    <span className="rounded-full border border-emerald-400/15 bg-emerald-500/[0.08] px-2 py-1 text-[10px] font-extrabold text-emerald-300">
                      Barang aktif terbaru
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="size-3.5" />
                      {formatDate(sale.created_at || sale.sale_date)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound className="size-3.5" />
                      {sale.customer_name || "Umum"}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <WalletCards className="size-3.5" />
                      {sale.payment_method || "-"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bqfo-sales-invoice-metrics grid gap-3 sm:grid-cols-3 xl:min-w-[540px]">
                <Metric
                  label="Total Final"
                  value={formatRupiah(getFinalRevenue(sale))}
                />
                <Metric
                  label="Barang Aktif"
                  value={`${currentItems.length} item`}
                />
                <Metric
                  label="Sisa Hutang"
                  value={formatRupiah(remainingDebt)}
                  danger={remainingDebt > 0}
                />
              </div>
            </div>
          </section>

          <div className="live-sales-form bqfo-sales-form-layout grid items-start gap-3">
            <div className="min-w-0 space-y-3">
              <section className="return-solid-section rounded-2xl border shadow-2xl shadow-black/10">
                <div className="flex flex-col gap-3 border-b border-white/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between lg:p-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300">
                      <PackageCheck className="size-4" />
                    </div>
                    <div>
                      <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                        Barang Aktif Saat Ini
                      </h2>
                      <p className="mt-0.5 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                        Barang lama yang sudah ditukar tidak ditampilkan
                        kembali.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="number-display rounded-full border border-white/[0.08] bg-white/[0.035] px-3 py-1.5 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                      <span className="text-[rgb(var(--btp-text))]">{selectedItems.length}</span>{" "}
                      dari {currentItems.length} dipilih
                    </span>
                    <button
                      type="button"
                      onClick={
                        isFullReturn
                          ? () => setSelectedItems([])
                          : selectAllItems
                      }
                      disabled={!canProcessReturn}
                      className="cursor-pointer rounded-full border border-amber-400/15 bg-amber-500/[0.06] px-3 py-1.5 text-[10px] font-black text-amber-300 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isFullReturn ? "Batalkan semua" : "Pilih semua"}
                    </button>
                  </div>
                </div>

                <div className="space-y-3 p-4 lg:p-4">
                  {currentItems.map((item) => {
                    const selectedItem = selectedItems.find(
                      (selected) => selected.key === item.key,
                    );
                    const isSelected = Boolean(selectedItem);
                    const itemRefund = selectedItem
                      ? Number(selectedItem.manual_amount || 0) ||
                        selectedItem.qty * item.unit_price
                      : 0;

                    return (
                      <article
                        key={item.key}
                        className={`bqfo-sales-selection overflow-hidden rounded-2xl border transition-all duration-200 ${
                          isSelected
                            ? "border-amber-400/30 bg-amber-500/[0.045] shadow-[0_0_30px_rgba(245,158,11,0.07)]"
                            : "border-white/[0.07] bg-white/[0.022] hover:border-white/[0.14] hover:bg-white/[0.035]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleItem(item)}
                          disabled={!canProcessReturn}
                          className="flex w-full cursor-pointer items-center gap-3 p-4 text-left disabled:cursor-not-allowed sm:gap-3"
                        >
                          <div
                            className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition ${
                              isSelected
                                ? "border-amber-500 bg-amber-500 text-[rgb(var(--btp-text))]"
                                : "border-white/20 bg-white/[0.03] text-transparent"
                            }`}
                          >
                            <Check className="size-3.5" />
                          </div>

                          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035]">
                            <Box className="size-4 text-[rgb(var(--btp-text-soft))]" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-[13px] font-extrabold text-[rgb(var(--btp-text))]">
                                {item.name}
                              </p>
                              <span className="rounded-md border border-white/[0.06] bg-white/[0.02] px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                {item.origin_label}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                              <span>{item.sku}</span>
                              <span className="size-1 rounded-full bg-slate-700" />
                              <span className="number-display">
                                {item.is_service
                                  ? "Jasa / Non-Stok"
                                  : `Tersedia ${item.qty} ${item.unit_name}`}
                              </span>
                              <span className="size-1 rounded-full bg-slate-700" />
                              <span className="number-display">
                                {formatRupiah(item.unit_price)}
                              </span>
                            </div>
                          </div>

                          <div className="hidden text-right sm:block">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                              Nilai tersedia
                            </p>
                            <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
                              {formatRupiah(item.total)}
                            </p>
                          </div>
                        </button>

                        {selectedItem && (
                          <div className="border-t border-amber-400/10 bg-black/10 p-4">
                            <div className="bqfo-sales-entry-fields grid gap-3 lg:grid-cols-[160px_minmax(0,1fr)]">
                              <div>
                                <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                  {item.is_service ? "Batalkan jasa" : "Jumlah diretur"}
                                </label>
                                <div className="flex h-11 items-center rounded-xl border border-white/[0.09] bg-white/[0.035] p-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSelectedItem(item.key, {
                                        qty: Math.max(1, selectedItem.qty - 1),
                                        manual_amount: "",
                                      })
                                    }
                                    className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Minus className="size-3.5" />
                                  </button>
                                  <span className="number-display flex-1 text-center text-sm font-black text-[rgb(var(--btp-text))]">
                                    {selectedItem.qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSelectedItem(item.key, {
                                        qty: Math.min(
                                          item.qty,
                                          selectedItem.qty + 1,
                                        ),
                                        manual_amount: "",
                                      })
                                    }
                                    className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.07] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Plus className="size-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div>
                                <label className="mb-2 flex items-center justify-between text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                                  <span>Nilai refund item</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSelectedItem(item.key, {
                                        manual_amount: "",
                                      })
                                    }
                                    className="cursor-pointer normal-case tracking-normal text-amber-400 transition hover:text-amber-300"
                                  >
                                    Gunakan otomatis
                                  </button>
                                </label>
                                <div className="relative">
                                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                                    Rp
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={
                                      selectedItem.manual_amount
                                        ? formatNumberInput(
                                            selectedItem.manual_amount,
                                          )
                                        : formatNumberInput(
                                            selectedItem.qty * item.unit_price,
                                          )
                                    }
                                    onFocus={(event) =>
                                      event.currentTarget.select()
                                    }
                                    onChange={(event) =>
                                      updateSelectedItem(item.key, {
                                        manual_amount: normalizeNumberInput(
                                          event.target.value,
                                        ),
                                      })
                                    }
                                    className="number-display h-11 w-full rounded-xl border border-white/[0.09] bg-white/[0.035] pl-10 pr-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none transition focus:border-amber-400/40 focus:ring-4 focus:ring-amber-500/[0.05]"
                                  />
                                </div>
                              </div>
                            </div>


                            {!item.is_service && item.stock_batches.length > 1 && (
                              <div className="mt-4 rounded-xl border border-amber-400/15 bg-amber-500/[0.055] px-3.5 py-3">
                                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-amber-300">
                                  Batch modal otomatis
                                </p>
                                <p className="mt-1.5 text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                                  Item ini berasal dari beberapa batch. Sistem akan mengembalikan stok ke batch yang dulu dipakai saat penjualan, berdasarkan histori FIFO di sale item batches.
                                </p>
                              </div>
                            )}


                            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                              <div>
                                <p className="text-[9px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
                                  Refund item
                                </p>
                                <p className="number-display mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                                  {selectedItem.qty} ×{" "}
                                  {formatRupiah(item.unit_price)}
                                </p>
                              </div>
                              <p className="number-display text-sm font-black text-amber-300">
                                {formatRupiah(itemRefund)}
                              </p>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>

              <section className="return-solid-section rounded-2xl border p-4 shadow-2xl shadow-black/10 lg:p-4">
                <div className="mb-4 flex items-center gap-2.5">
                  <ClipboardList className="size-4 text-[rgb(var(--btp-text-soft))]" />
                  <div>
                    <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                      Alasan dan Catatan Retur
                    </h2>
                    <p className="mt-0.5 text-[11px] font-medium text-[rgb(var(--btp-text-soft))]">
                      Alasan wajib diisi untuk histori dan audit transaksi.
                    </p>
                  </div>
                </div>

                <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Alasan retur
                </label>
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Contoh: barang tidak digunakan, salah tipe, atau barang rusak..."
                  rows={3}
                  className="w-full resize-none rounded-2xl border border-white/[0.09] bg-white/[0.03] px-4 py-3 text-sm font-medium leading-6 text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-amber-400/40 focus:ring-4 focus:ring-amber-500/[0.05]"
                />

                <div className="mt-4">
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
                </div>

                <label className="mb-2 mt-4 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Catatan tambahan
                </label>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Opsional..."
                  rows={3}
                  className="w-full resize-none rounded-2xl border border-white/[0.09] bg-white/[0.03] px-4 py-3 text-sm font-medium leading-6 text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-amber-400/40 focus:ring-4 focus:ring-amber-500/[0.05]"
                />
              </section>
            </div>

            <aside className="live-sales-settlement bqfo-sales-summary" aria-label="Ringkasan penyelesaian">
              <section className="return-solid-section overflow-hidden rounded-2xl border shadow-[0_24px_80px_rgba(0,0,0,0.32)] backdrop-blur-xl">
                <div className="return-section-head border-b p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Banknote className="size-4 text-amber-300" />
                        <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                          Ringkasan Refund
                        </h2>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-[rgb(var(--btp-text-soft))]">
                        Refund mengikuti item dan nominal final owner.
                      </p>
                    </div>
                    <div className="flex size-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.035]">
                      <RotateCcw className="size-4 text-amber-300" />
                    </div>
                  </div>
                </div>

                <div className="space-y-3 p-4">
                  <div className="rounded-2xl border border-amber-400/15 bg-amber-500/[0.055] p-4">
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-300/60">
                      Total uang dikembalikan
                    </p>
                    <p className="number-display mt-2 text-3xl font-black tracking-tight text-[rgb(var(--btp-text))]">
                      {formatRupiah(refundAmount)}
                    </p>
                    {refundAdjustment !== 0 && (
                      <p className="number-display mt-2 text-[10px] font-bold text-cyan-300">
                        Penyesuaian owner {refundAdjustment > 0 ? "+" : ""}
                        {formatRupiah(refundAdjustment)}
                      </p>
                    )}
                  </div>

                  <div className="space-y-3">
                    <SummaryRow
                      label="Item dipilih"
                      value={`${selectedItems.length} item`}
                    />
                    <SummaryRow
                      label="Refund otomatis"
                      value={formatRupiah(automaticRefundAmount)}
                    />
                    <SummaryRow
                      label="Refund final"
                      value={formatRupiah(refundAmount)}
                      highlight
                    />
                  </div>

                  <div className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-blue-300" />
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Status setelah retur
                      </p>
                      <p className="mt-1.5 text-sm font-black text-amber-300">
                        {isFullReturn ? "Retur Seluruhnya" : "Retur Sebagian"}
                      </p>
                      <p className="number-display mt-1 text-[10px] font-medium text-[rgb(var(--btp-text-soft))]">
                        {projectedStatus}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Metode refund
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRefundMethod("CASH")}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-black transition ${
                          refundMethod === "CASH"
                            ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                            : "border-white/[0.08] bg-white/[0.02] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        <Banknote className="size-4" />
                        Cash
                      </button>
                      <button
                        type="button"
                        onClick={() => setRefundMethod("TRANSFER")}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-black transition ${
                          refundMethod === "TRANSFER"
                            ? "border-blue-400/30 bg-blue-500/10 text-blue-200"
                            : "border-white/[0.08] bg-white/[0.02] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        <CreditCard className="size-4" />
                        Transfer
                      </button>
                    </div>
                    <p className="mt-2 text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                      Cash mengurangi sumber uang yang dipilih. Transfer dicatat
                      sebagai arus keluar Rekening Usaha.
                    </p>

                    {refundMethod === "CASH" && (
                      <div className="mt-3 grid gap-2">
                        <label className="block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                          Sumber Cash Refund
                        </label>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setRefundCashSource("CASH_DRAWER")}
                            className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[11px] font-black transition ${
                              refundCashSource === "CASH_DRAWER"
                                ? "border-cyan-400/30 bg-cyan-500/10 text-cyan-200"
                                : "border-white/[0.08] bg-white/[0.02] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            <Banknote className="size-3.5" />
                            Kas Laci
                          </button>

                          <button
                            type="button"
                            onClick={() => setRefundCashSource("CASH_STORAGE")}
                            className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-[11px] font-black transition ${
                              refundCashSource === "CASH_STORAGE"
                                ? "border-cyan-400/30 bg-cyan-500/10 text-cyan-200"
                                : "border-white/[0.08] bg-white/[0.02] text-[rgb(var(--btp-text-soft))] hover:border-white/[0.15] hover:text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            <WalletCards className="size-3.5" />
                            Kas Simpanan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="h-px bg-white/[0.07]" />

                  <div className="space-y-2.5">
                    <ValidationRow
                      valid={canProcessReturn}
                      label="Invoice memenuhi syarat retur"
                    />
                    <ValidationRow
                      valid={selectedItems.length > 0}
                      label="Minimal satu barang telah dipilih"
                    />
                    <ValidationRow
                      valid={Boolean(reason.trim())}
                      label="Alasan retur telah diisi"
                    />
                    <ValidationRow
                      valid={!complaintRequired || Boolean(customerComplaint.trim())}
                      label={
                        stockDestination === "QUARANTINE"
                          ? "Keluhan barang bermasalah telah diisi"
                          : "Barang dinyatakan layak dijual"
                      }
                    />
                  </div>

                  <button
                    type="button"
                    disabled={!isReady || submitting}
                    onClick={handleSubmit}
                    className="bqfo-sales-submit flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-amber-500 px-5 text-sm font-black text-[#251500] shadow-[0_12px_35px_rgba(245,158,11,0.22)] transition hover:-translate-y-0.5 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  >
                    <RotateCcw className="size-4" />
                    {submitting ? "Memproses..." : "Proses Retur & Refund"}
                  </button>

                  <div className="flex items-start gap-2 rounded-xl bg-white/[0.02] px-3 py-2.5">
                    <BadgeCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
                    <p className="text-[10px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
                      Barang baik kembali ke batch asal. Barang bermasalah hanya
                      masuk stok karantina dan tidak menambah stok tersedia di POS.
                    </p>
                  </div>
                </div>
              </section>
            </aside>
          </div>
        </>
      )}
    </main>
  );
}

function Metric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/10 px-4 py-3">
      <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p
        className={`number-display mt-1 text-sm font-black ${
          danger ? "text-red-300" : "text-[rgb(var(--btp-text))]"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs font-medium text-[rgb(var(--btp-text-soft))]">{label}</p>
      <p
        className={`number-display text-xs font-black ${
          highlight ? "text-amber-300" : "text-[rgb(var(--btp-text-muted))]"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function ValidationRow({ valid, label }: { valid: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
          valid
            ? "bg-emerald-500/15 text-emerald-400"
            : "bg-white/[0.035] text-[rgb(var(--btp-text-soft))]"
        }`}
      >
        <Check className="size-3" />
      </div>
      <p
        className={`text-[11px] font-bold ${valid ? "text-[rgb(var(--btp-text-muted))]" : "text-[rgb(var(--btp-text-soft))]"}`}
      >
        {label}
      </p>
    </div>
  );
}