import "./studio-sales.css";
import StudioTransactionNav from "../components/StudioTransactionNav";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  CircleAlert,
  ClipboardCheck,
  Hammer,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";

import api from "../api/api";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import "./quarantine-legacy-focus.css";

type QuarantineStatus =
  | "QUARANTINE"
  | "REPAIR"
  | "READY_FOR_RESALE"
  | "SUPPLIER_RETURN"
  | "WRITTEN_OFF"
  | "RESOLVED";

type ResolutionAction = Exclude<QuarantineStatus, "QUARANTINE" | "RESOLVED">;

type Supplier = {
  id: number;
  supplier_name: string;
  phone?: string | null;
};

type QuarantineItem = {
  id: number;
  legacy_exchange_id: number;
  product_id?: number | null;
  product_name: string;
  qty: number | string;
  original_price: number | string;
  credit_amount: number | string;
  carrying_value: number | string;
  recovery_value?: number | string | null;
  condition_note?: string | null;
  inventory_status: QuarantineStatus;
  resolution_note?: string | null;
  resolution_reference_type?: string | null;
  resolution_reference_id?: number | null;
  resolved_at?: string | null;
  created_at?: string | null;
  product?: {
    id: number;
    name: string;
    sku?: string | null;
    stock?: number | string | null;
  } | null;
  legacy_exchange?: {
    exchange_number?: string | null;
    created_at?: string | null;
    customer?: {
      customer_name?: string | null;
    } | null;
    replacement_sale?: {
      id?: number | null;
      invoice_number?: string | null;
      customer_name?: string | null;
    } | null;
  } | null;
  supplier_return?: {
    id: number;
    return_number?: string | null;
    resolution_type?: string | null;
    suppliers?: {
      supplier_name?: string | null;
    } | null;
  } | null;
};

type QuarantineResponse = {
  items?: QuarantineItem[];
};

type StatusFilter = "ACTIVE" | "ALL" | QuarantineStatus;

type ResolutionForm = {
  action: ResolutionAction;
  recovery_value: string;
  resolution_note: string;
  supplier_id: string;
  supplier_resolution: "CREDIT_NOTE" | "REPLACEMENT";
};

const ACTIVE_STATUSES: QuarantineStatus[] = ["QUARANTINE", "REPAIR"];

function numberValue(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRupiah(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(numberValue(value));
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

function normalizeMoneyInput(value: string) {
  return value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
}

function displayMoneyInput(value: string) {
  const digits = normalizeMoneyInput(value);
  return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function apiMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || "Permintaan gagal diproses";
  }
  return error instanceof Error ? error.message : "Permintaan gagal diproses";
}

function statusLabel(status: QuarantineStatus) {
  return {
    QUARANTINE: "Karantina",
    REPAIR: "Dalam Perbaikan",
    READY_FOR_RESALE: "Masuk Stok Jual",
    SUPPLIER_RETURN: "Retur Supplier",
    WRITTEN_OFF: "Write-off",
    RESOLVED: "Selesai",
  }[status];
}

function statusClass(status: QuarantineStatus) {
  return {
    QUARANTINE: "border-amber-400/25 bg-amber-500/10 text-amber-200",
    REPAIR: "border-sky-400/25 bg-sky-500/10 text-sky-200",
    READY_FOR_RESALE:
      "border-emerald-400/25 bg-emerald-500/10 text-emerald-200",
    SUPPLIER_RETURN:
      "border-violet-400/25 bg-violet-500/10 text-violet-200",
    WRITTEN_OFF: "border-rose-400/25 bg-rose-500/10 text-rose-200",
    RESOLVED: "border-slate-400/25 bg-slate-500/10 text-slate-200",
  }[status];
}

function actionLabel(action: ResolutionAction) {
  return {
    SUPPLIER_RETURN: "Retur ke Supplier",
    REPAIR: "Masuk Perbaikan",
    READY_FOR_RESALE: "Masuk Stok Jual",
    WRITTEN_OFF: "Write-off",
  }[action];
}

function emptyResolution(item: QuarantineItem, action: ResolutionAction): ResolutionForm {
  return {
    action,
    recovery_value: String(
      action === "WRITTEN_OFF" ? 0 : numberValue(item.carrying_value),
    ),
    resolution_note: "",
    supplier_id: "",
    supplier_resolution: "CREDIT_NOTE",
  };
}

export default function LegacyQuarantinePage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [items, setItems] = useState<QuarantineItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
  const [selectedItem, setSelectedItem] = useState<QuarantineItem | null>(null);
  const [resolution, setResolution] = useState<ResolutionForm | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [quarantineResponse, supplierResponse] = await Promise.all([
        api.get<QuarantineResponse>("/exchanges/legacy/quarantine", {
          params: { status: "ALL" },
        }),
        api.get("/suppliers"),
      ]);

      setItems(
        Array.isArray(quarantineResponse.data?.items)
          ? quarantineResponse.data.items
          : [],
      );
      setSuppliers(
        Array.isArray(supplierResponse.data) ? supplierResponse.data : [],
      );
    } catch (requestError) {
      console.error(requestError);
      setError(apiMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadData]);

  const supplierOptions = useMemo<SearchableSelectOption[]>(
    () =>
      suppliers.map((supplier) => ({
        value: supplier.id,
        label: supplier.supplier_name,
        description: supplier.phone || "Supplier",
        searchText: `${supplier.supplier_name} ${supplier.phone || ""}`,
      })),
    [suppliers],
  );

  const filteredItems = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return items.filter((item) => {
      const status = String(item.inventory_status || "QUARANTINE") as QuarantineStatus;

      if (statusFilter === "ACTIVE" && !ACTIVE_STATUSES.includes(status)) {
        return false;
      }

      if (statusFilter !== "ALL" && statusFilter !== "ACTIVE" && status !== statusFilter) {
        return false;
      }

      if (!keyword) return true;

      return [
        item.product_name,
        item.product?.sku || "",
        item.legacy_exchange?.exchange_number || "",
        item.legacy_exchange?.customer?.customer_name || "",
        item.legacy_exchange?.replacement_sale?.invoice_number || "",
        item.condition_note || "",
        item.resolution_note || "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });
  }, [items, search, statusFilter]);

  const summary = useMemo(() => {
    const active = items.filter((item) =>
      ACTIVE_STATUSES.includes(item.inventory_status),
    );

    return {
      total: items.length,
      active: active.length,
      carrying: active.reduce(
        (sum, item) => sum + numberValue(item.carrying_value),
        0,
      ),
      supplierReturn: items.filter(
        (item) => item.inventory_status === "SUPPLIER_RETURN",
      ).length,
    };
  }, [items]);

  const openResolution = (item: QuarantineItem, action: ResolutionAction) => {
    setSelectedItem(item);
    setResolution(emptyResolution(item, action));
  };

  const closeResolution = () => {
    if (saving) return;
    setSelectedItem(null);
    setResolution(null);
  };

  const submitResolution = async () => {
    if (!selectedItem || !resolution) return;

    if (resolution.action === "SUPPLIER_RETURN" && !resolution.supplier_id) {
      toast.warning("Supplier belum dipilih", "Pilih supplier penerima retur.");
      return;
    }

    if (
      resolution.action === "WRITTEN_OFF" &&
      !resolution.resolution_note.trim()
    ) {
      toast.warning("Alasan wajib diisi", "Tuliskan alasan barang di-write-off.");
      return;
    }

    setSaving(true);

    try {
      const response = await api.post(
        `/exchanges/legacy/quarantine/${selectedItem.id}/resolve`,
        {
          action: resolution.action,
          recovery_value: numberValue(resolution.recovery_value),
          resolution_note: resolution.resolution_note.trim() || null,
          supplier_id:
            resolution.action === "SUPPLIER_RETURN"
              ? Number(resolution.supplier_id)
              : null,
          supplier_resolution:
            resolution.action === "SUPPLIER_RETURN"
              ? resolution.supplier_resolution
              : null,
        },
      );

      toast.success(
        "Karantina diperbarui",
        response.data?.message || "Status barang berhasil diperbarui.",
      );
      setSelectedItem(null);
      setResolution(null);
      await loadData();
    } catch (requestError) {
      console.error(requestError);
      toast.error("Penyelesaian gagal", apiMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="studio-sales bqfo-ql bqfo-ql-legacy-quarantine relative w-full max-w-none space-y-4">
      <StudioTransactionNav />
      <section className="live-sales-history-overview">
        <div className="bqfo-ql-hero flex flex-col gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate("/returnexchangehistory")}
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] px-3 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2))]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Riwayat
              </button>
              <h1 className="text-2xl font-black text-[rgb(var(--btp-text))]">
                Stok Karantina
              </h1>
              <span className="inline-flex rounded-full border border-amber-400/20 bg-amber-500/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.14em] text-amber-200">
                Legacy Exchange
              </span>
            </div>
            <p className="mt-2 max-w-3xl text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
              Barang lama yang diterima dari Exchange Tanpa Riwayat tidak masuk stok
              jual sebelum diselesaikan di halaman ini.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/quarantine")}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-400 px-3.5 text-xs font-black text-slate-950 transition hover:brightness-105"
            >
              <Warehouse className="h-3.5 w-3.5" />
              Tambah Barang Manual
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] px-3.5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2))] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Muat Ulang
            </button>
          </div>
        </div>

        <div className="live-sales-metric-strip bqfo-ql-metrics grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard label="Semua Barang" value={String(summary.total)} icon={<Warehouse className="h-5 w-5" />} />
          <SummaryCard label="Masih Aktif" value={String(summary.active)} icon={<ShieldAlert className="h-5 w-5" />} />
          <SummaryCard label="Nilai Aktif" value={formatRupiah(summary.carrying)} icon={<ClipboardCheck className="h-5 w-5" />} />
          <SummaryCard label="Retur Supplier" value={String(summary.supplierReturn)} icon={<RotateCcw className="h-5 w-5" />} />
        </div>
      </section>

      {error && (
        <section className="flex items-start gap-3 rounded-xl border border-rose-400/20 bg-rose-500/[0.07] px-4 py-3 text-rose-200">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="text-xs font-semibold leading-5">{error}</p>
        </section>
      )}

      <section className="bqfo-ql-panel overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.88)]">
        <div className="bqfo-ql-legacy-filters flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap gap-1 rounded-xl border border-[rgb(var(--btp-border))] p-1">
            {(
              [
                ["ACTIVE", "Aktif"],
                ["QUARANTINE", "Karantina"],
                ["REPAIR", "Perbaikan"],
                ["SUPPLIER_RETURN", "Retur Supplier"],
                ["READY_FOR_RESALE", "Stok Jual"],
                ["WRITTEN_OFF", "Write-off"],
                ["ALL", "Semua"],
              ] as Array<[StatusFilter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`h-8 cursor-pointer rounded-lg px-3 text-[10px] font-black transition ${
                  statusFilter === value
                    ? "bg-[rgb(var(--btp-primary))] text-white shadow"
                    : "text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2))]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full xl:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari produk, customer, nomor exchange..."
              className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.55)] pl-9 pr-3 text-xs font-semibold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary))]"
            />
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-xl bg-white/[0.035]" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
            <PackageCheck className="h-10 w-10 text-[rgb(var(--btp-text-soft))]" />
            <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text-muted))]">
              Tidak ada barang pada filter ini
            </p>
            <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
              Barang lama dari Legacy Exchange akan muncul otomatis.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[rgb(var(--btp-border))]">
            {filteredItems.map((item) => {
              const active = ACTIVE_STATUSES.includes(item.inventory_status);
              return (
                <article key={item.id} className="p-4 transition hover:bg-white/[0.015]">
                  <div className="bqfo-ql-legacy-row grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,.8fr)_minmax(0,.9fr)_auto] xl:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                          {item.product_name}
                        </h2>
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.1em] ${statusClass(item.inventory_status)}`}>
                          {statusLabel(item.inventory_status)}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {item.legacy_exchange?.exchange_number || `Legacy #${item.legacy_exchange_id}`} · {item.legacy_exchange?.customer?.customer_name || item.legacy_exchange?.replacement_sale?.customer_name || "Customer Umum"}
                      </p>
                      <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                        Qty {numberValue(item.qty).toLocaleString("id-ID")} · {item.condition_note || "Tanpa catatan kondisi"}
                      </p>
                    </div>

                    <div>
                      <p className="text-[8px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Nilai Customer</p>
                      <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">{formatRupiah(item.credit_amount)}</p>
                      <p className="mt-0.5 text-[9px] text-[rgb(var(--btp-text-soft))]">Harga jual lama {formatRupiah(item.original_price)}</p>
                    </div>

                    <div>
                      <p className="text-[8px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Nilai Barang Kembali</p>
                      <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">{formatRupiah(item.recovery_value ?? item.carrying_value)}</p>
                      <p className="mt-0.5 text-[9px] text-[rgb(var(--btp-text-soft))]">Masuk {formatDate(item.created_at)}</p>
                    </div>

                    {active ? (
                      <div className="bqfo-ql-actions flex flex-wrap gap-2 xl:max-w-[285px] xl:justify-end">
                        <ActionButton label="Retur Supplier" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => openResolution(item, "SUPPLIER_RETURN")} />
                        <ActionButton label="Perbaikan" icon={<Hammer className="h-3.5 w-3.5" />} onClick={() => openResolution(item, "REPAIR")} />
                        <ActionButton label="Stok Jual" icon={<Warehouse className="h-3.5 w-3.5" />} onClick={() => openResolution(item, "READY_FOR_RESALE")} />
                        <ActionButton label="Write-off" danger icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => openResolution(item, "WRITTEN_OFF")} />
                      </div>
                    ) : (
                      <div className="xl:text-right">
                        <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">Diselesaikan</p>
                        <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">{formatDate(item.resolved_at)}</p>
                        {item.supplier_return?.return_number && (
                          <p className="mt-1 text-[9px] text-violet-300">{item.supplier_return.return_number} · {item.supplier_return.suppliers?.supplier_name || "Supplier"}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {!active && item.resolution_note && (
                    <div className="mt-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.4)] px-3 py-2 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                      {item.resolution_note}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {selectedItem && resolution && (
        <div className="forma-dialog-backdrop bqfo-ql-legacy-overlay fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="bqfo-ql-dialog w-full max-w-xl overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] px-5 py-4">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-soft))]">Penyelesaian Karantina</p>
                <h2 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">{actionLabel(resolution.action)}</h2>
                <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">{selectedItem.product_name}</p>
              </div>
              <button type="button" onClick={closeResolution} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2))] hover:text-[rgb(var(--btp-text))]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="bqfo-ql-metrics grid gap-3 sm:grid-cols-3">
                <MiniMetric label="Kredit Customer" value={formatRupiah(selectedItem.credit_amount)} />
                <MiniMetric label="Nilai Awal" value={formatRupiah(selectedItem.carrying_value)} />
                <MiniMetric label="Qty" value={String(numberValue(selectedItem.qty))} />
              </div>

              {resolution.action === "SUPPLIER_RETURN" && (
                <>
                  <FieldLabel label="Supplier">
                    <SearchableSelect
                      value={resolution.supplier_id}
                      options={supplierOptions}
                      onChange={(value) => setResolution((current) => current ? { ...current, supplier_id: String(value || "") } : current)}
                      placeholder="Pilih supplier penerima retur"
                      searchPlaceholder="Cari supplier..."
                      searchable
                      clearable
                    />
                  </FieldLabel>

                  <FieldLabel label="Hasil dari Supplier">
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        ["CREDIT_NOTE", "Kredit/Potong Hutang"],
                        ["REPLACEMENT", "Unit Pengganti"],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setResolution((current) => current ? { ...current, supplier_resolution: value } : current)}
                          className={`h-10 cursor-pointer rounded-xl border text-[10px] font-black transition ${resolution.supplier_resolution === value ? "border-violet-400/40 bg-violet-500/12 text-violet-200" : "border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2))]"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </FieldLabel>
                </>
              )}

              {resolution.action !== "REPAIR" && (
                <FieldLabel label={resolution.action === "WRITTEN_OFF" ? "Nilai Pemulihan" : "Nilai yang Dipulihkan"}>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-[rgb(var(--btp-text-soft))]">Rp</span>
                    <input
                      value={displayMoneyInput(resolution.recovery_value)}
                      onChange={(event) => setResolution((current) => current ? { ...current, recovery_value: normalizeMoneyInput(event.target.value) } : current)}
                      disabled={resolution.action === "WRITTEN_OFF"}
                      className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.55)] pl-9 pr-3 text-right text-xs font-black text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary))] disabled:opacity-60"
                    />
                  </div>
                </FieldLabel>
              )}

              <FieldLabel label={resolution.action === "WRITTEN_OFF" ? "Alasan Write-off" : "Catatan Penyelesaian"}>
                <textarea
                  value={resolution.resolution_note}
                  onChange={(event) => setResolution((current) => current ? { ...current, resolution_note: event.target.value } : current)}
                  rows={3}
                  placeholder={resolution.action === "SUPPLIER_RETURN" ? "Contoh: Supplier menerima retur penuh sesuai HPP." : "Tambahkan catatan kondisi atau hasil penyelesaian."}
                  className="w-full resize-none rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.55)] px-3 py-2.5 text-xs font-semibold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary))]"
                />
              </FieldLabel>

              {resolution.action === "SUPPLIER_RETURN" && resolution.supplier_resolution === "REPLACEMENT" && (
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.07] px-3 py-2.5 text-[10px] font-semibold leading-5 text-emerald-200/85">
                  Unit pengganti dari supplier akan otomatis masuk stok produk lama dengan HPP sesuai nilai pemulihan.
                </div>
              )}

              {resolution.action === "READY_FOR_RESALE" && (
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.07] px-3 py-2.5 text-[10px] font-semibold leading-5 text-amber-200/85">
                  Barang lama akan keluar dari karantina dan langsung menambah stok jual serta batch FIFO.
                </div>
              )}
            </div>

            <div className="bqfo-ql-dialog-footer flex justify-end gap-2 border-t border-[rgb(var(--btp-border))] px-5 py-4">
              <button type="button" onClick={closeResolution} disabled={saving} className="h-9 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2))] disabled:opacity-50">
                Batal
              </button>
              <button type="button" onClick={() => void submitResolution()} disabled={saving} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
                {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                Simpan Penyelesaian
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function SummaryCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">{label}</p>
          <p className="mt-2 text-xl font-black text-[rgb(var(--btp-text))]">{value}</p>
        </div>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/15 bg-violet-500/[0.07] text-violet-300">{icon}</div>
      </div>
    </div>
  );
}

function ActionButton({ label, icon, onClick, danger = false }: { label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-black transition ${danger ? "border-rose-400/20 bg-rose-500/[0.07] text-rose-200 hover:bg-rose-500/[0.12]" : "border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2))]"}`}
    >
      {icon}
      {label}
    </button>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 py-2.5">
      <p className="text-[8px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">{label}</p>
      <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">{value}</p>
    </div>
  );
}

function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">{label}</span>
      {children}
    </label>
  );
}
