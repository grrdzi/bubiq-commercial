import "./studio-final.css";
import LiveSettingsShell from "../components/LiveSettingsShell";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Eye,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  Gift,
  RefreshCw,
  Loader2,
  LockKeyhole,
  ReceiptText,
  Search,
  ShieldCheck,
  WalletCards,
  Wrench,
  X,
  XCircle,
} from "lucide-react";

import api from "../api/api";
import SearchableSelect from "../components/ui/SearchableSelect";
import { useConfirm } from "../components/ui/confirm-context";
import { useToast } from "../components/ui/toast-context";
import "./health-check-focus.css";

type HealthSeverity = "CRITICAL" | "WARNING" | "INFO";
type HealthArea = "INVENTORY" | "SALES" | "CASH" | "FINANCE" | "DEBT" | "REWARD";
type HealthStatus = "HEALTHY" | "WARNING" | "CRITICAL";

type HealthIssue = {
  code: string;
  severity: HealthSeverity;
  area: HealthArea;
  title: string;
  description: string;
  entity_type: string;
  entity_id?: number;
  reference?: string;
  expected?: number;
  actual?: number;
  difference?: number;
  action_path?: string;
  metadata?: Record<string, unknown>;
};

type RepairValueType = "MONEY" | "NUMBER" | "TEXT" | "DATE";

type HealthRepairPreview = {
  supported: boolean;
  repairable: boolean;
  code: string;
  entity_id: number;
  title: string;
  message: string;
  warning: string;
  fingerprint: string | null;
  changes: Array<{
    key: string;
    label: string;
    before: number | string | null;
    after: number | string | null;
    value_type: RepairValueType;
  }>;
  metadata: Record<string, unknown>;
};

const AUTO_REPAIRABLE_CODES = new Set([
  "CASH_SESSION_EXPECTED_MISMATCH",
  "FINANCIAL_ENTRY_ARITHMETIC_MISMATCH",
  "FINANCIAL_LEDGER_CHAIN_BROKEN",
  "FINANCIAL_ACCOUNT_BALANCE_MISMATCH",
  "CUSTOMER_DEBT_CASH_SETTLEMENT_MISMATCH",
]);

type HealthCheckResponse = {
  status: HealthStatus;
  generated_at: string;
  duration_ms: number;
  read_only: boolean;
  truncated: boolean;
  summary: {
    total: number;
    by_severity: Record<HealthSeverity, number>;
    by_area: Record<HealthArea, number>;
  };
  checks: {
    products_checked: number;
    zero_cost_batches_checked: number;
    sale_items_checked: number;
    cash_sessions_checked: number;
    financial_accounts_checked: number;
    paid_debt_sales_checked: number;
    debt_state_sales_checked: number;
  };
  issues: HealthIssue[];
};

const AREA_LABEL: Record<HealthArea, string> = {
  INVENTORY: "Stok & FIFO",
  SALES: "Penjualan",
  CASH: "Kas Harian",
  FINANCE: "Keuangan",
  DEBT: "Piutang",
  REWARD: "Reward / THR",
};

const AREA_ICON: Record<HealthArea, typeof Boxes> = {
  INVENTORY: Boxes,
  SALES: ReceiptText,
  CASH: CircleDollarSign,
  FINANCE: WalletCards,
  DEBT: CreditCard,
  REWARD: Gift,
};

function formatRupiah(value?: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatQty(value?: number) {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  }).format(Number(value || 0));
}

function formatIssueValue(issue: HealthIssue, value?: number) {
  if (value === undefined || value === null) return "—";

  if (issue.area === "INVENTORY" || issue.area === "SALES") {
    return formatQty(value);
  }

  return formatRupiah(value);
}

function formatRepairValue(
  value: number | string | null,
  valueType: RepairValueType,
) {
  if (value === null || value === undefined || value === "") return "—";

  if (valueType === "MONEY") {
    return formatRupiah(Number(value));
  }

  if (valueType === "NUMBER") {
    return new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 6,
    }).format(Number(value));
  }

  return String(value);
}

function getIssueKey(issue: HealthIssue) {
  return `${issue.code}-${issue.entity_type}-${issue.entity_id || 0}`;
}

function getErrorMessage(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error
  ) {
    const response = (error as {
      response?: { data?: { message?: string } };
    }).response;

    if (response?.data?.message) {
      return response.data.message;
    }
  }

  return error instanceof Error
    ? error.message
    : "Gagal menjalankan Bubiq Health Check.";
}

function SummaryCard({
  label,
  value,
  note,
  tone,
  icon: Icon,
}: {
  label: string;
  value: number;
  note: string;
  tone: "success" | "danger" | "warning" | "primary";
  icon: typeof ShieldCheck;
}) {
  const toneClass = {
    success:
      "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-500",
    danger: "border-rose-500/20 bg-rose-500/[0.08] text-rose-500",
    warning: "border-amber-500/20 bg-amber-500/[0.08] text-amber-500",
    primary:
      "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
  }[tone];

  return (
    <div
      className={`bqfo-health-kpi rounded-2xl border p-4 shadow-sm ${toneClass}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.14em] opacity-80">
            {label}
          </p>
          <p className="number-display mt-2 text-2xl font-black text-[rgb(var(--btp-text))]">
            {value}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
            {note}
          </p>
        </div>

        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-current/15 bg-current/[0.06]">
          <Icon size={18} />
        </span>
      </div>
    </div>
  );
}

export default function HealthCheckPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();
  const [data, setData] = useState<HealthCheckResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [areaFilter, setAreaFilter] = useState<"ALL" | HealthArea>("ALL");
  const [severityFilter, setSeverityFilter] = useState<
    "ALL" | HealthSeverity
  >("ALL");
  const [repairPreview, setRepairPreview] =
    useState<HealthRepairPreview | null>(null);
  const [previewingIssueKey, setPreviewingIssueKey] = useState("");
  const [repairing, setRepairing] = useState(false);

  const fetchHealthCheck = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get<HealthCheckResponse>("/health-check");
      setData(response.data);
    } catch (requestError) {
      console.error("Health Check gagal:", requestError);
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  const openRepairPreview = useCallback(
    async (issue: HealthIssue) => {
      if (!issue.entity_id) {
        toast.warning(
          "Preview tidak tersedia",
          "Temuan ini tidak mempunyai entity ID yang valid.",
        );
        return;
      }

      const key = getIssueKey(issue);

      try {
        setPreviewingIssueKey(key);

        const response = await api.post<HealthRepairPreview>(
          "/health-check/repair/preview",
          {
            code: issue.code,
            entity_id: issue.entity_id,
          },
        );

        setRepairPreview(response.data);
      } catch (requestError) {
        console.error("Preview repair gagal:", requestError);
        toast.error("Preview gagal", getErrorMessage(requestError));
      } finally {
        setPreviewingIssueKey("");
      }
    },
    [toast],
  );

  const runRepair = useCallback(async () => {
    if (
      !repairPreview?.repairable ||
      !repairPreview.fingerprint ||
      repairing
    ) {
      return;
    }

    const approved = await confirm({
      title: "Jalankan perbaikan data?",
      message:
        `${repairPreview.title}. ${repairPreview.warning} ` +
        "Aksi ini akan dicatat di Activity Logs.",
      confirmText: "Ya, perbaiki",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!approved) return;

    try {
      setRepairing(true);

      const response = await api.post<{ message?: string }>(
        "/health-check/repair/execute",
        {
          code: repairPreview.code,
          entity_id: repairPreview.entity_id,
          fingerprint: repairPreview.fingerprint,
        },
      );

      toast.success(
        "Perbaikan selesai",
        response.data.message ||
          "Data berhasil diperbaiki dan dicatat di Activity Logs.",
      );
      setRepairPreview(null);
      await fetchHealthCheck();
    } catch (requestError) {
      console.error("Health repair gagal:", requestError);
      toast.error("Perbaikan gagal", getErrorMessage(requestError));
    } finally {
      setRepairing(false);
    }
  }, [confirm, fetchHealthCheck, repairPreview, repairing, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchHealthCheck();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchHealthCheck]);

  const filteredIssues = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    return (data?.issues || []).filter((issue) => {
      if (areaFilter !== "ALL" && issue.area !== areaFilter) {
        return false;
      }

      if (
        severityFilter !== "ALL" &&
        issue.severity !== severityFilter
      ) {
        return false;
      }

      if (!normalizedSearch) return true;

      return [
        issue.code,
        issue.title,
        issue.description,
        issue.reference,
        issue.entity_type,
      ]
        .filter(Boolean)
        .some((value) =>
          String(value).toLowerCase().includes(normalizedSearch),
        );
    });
  }, [areaFilter, data?.issues, search, severityFilter]);

  const statusPresentation = useMemo(() => {
    if (data?.status === "CRITICAL") {
      return {
        icon: XCircle,
        title: "Ditemukan masalah kritis",
        note: "Gunakan preview repair hanya pada temuan yang memiliki tombol perbaikan.",
        className:
          "border-rose-500/20 bg-rose-500/[0.08] text-rose-500",
      };
    }

    if (data?.status === "WARNING") {
      return {
        icon: AlertTriangle,
        title: "Ada data yang perlu diperiksa",
        note: "Belum ada masalah kritis, tetapi ada status atau nominal yang perlu ditinjau.",
        className:
          "border-amber-500/20 bg-amber-500/[0.08] text-amber-500",
      };
    }

    return {
      icon: CheckCircle2,
      title: "Data utama terdeteksi sehat",
      note: "Tidak ditemukan ketidaksinkronan pada pemeriksaan yang tersedia.",
      className:
        "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-500",
    };
  }, [data?.status]);

  const StatusIcon = statusPresentation.icon;

  return (
    <main className="studio-final bqfo-health w-full max-w-none space-y-4 text-[rgb(var(--btp-text))]">
      <LiveSettingsShell section="HEALTH">
      <section className="bqfo-health-hero rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
              <ShieldCheck size={21} />
            </span>

            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.15em] text-[rgb(var(--btp-primary))]">
                Pemeriksaan + repair terkontrol
              </p>
              <h1 className="mt-1 text-xl font-black sm:text-2xl">
                Bubiq Health Check
              </h1>
              <p className="mt-1 max-w-3xl text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                Memeriksa konsistensi stok FIFO, alokasi HPP penjualan,
                Cash Page, ledger Finance, dan pelunasan piutang. Halaman ini
                tidak mengubah database saat pemeriksaan. Repair hanya berjalan setelah preview dan persetujuan OWNER.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchHealthCheck()}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            {loading ? "Memeriksa..." : "Jalankan Ulang"}
          </button>
        </div>
      </section>

      {error ? (
        <section className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.08] p-4 text-rose-500">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-black">Health Check gagal dijalankan</p>
              <p className="mt-1 text-xs font-semibold leading-5 opacity-90">
                {error}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {data ? (
        <>
          <section
            className={`bqfo-health-status rounded-2xl border p-4 ${statusPresentation.className}`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <StatusIcon size={20} className="mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-black">
                    {statusPresentation.title}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                    {statusPresentation.note}
                  </p>
                </div>
              </div>

              <div className="text-left text-[10px] font-bold text-[rgb(var(--btp-text-muted))] sm:text-right">
                <p>
                  Diperiksa: {new Date(data.generated_at).toLocaleString("id-ID")}
                </p>
                <p className="mt-0.5">
                  Durasi {data.duration_ms} ms · {data.read_only ? "Read-only" : "Write mode"}
                </p>
              </div>
            </div>
          </section>

          <section className="bqfo-health-kpis grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Total Temuan"
              value={data.summary.total}
              note="Seluruh area pemeriksaan"
              tone="primary"
              icon={ShieldCheck}
            />
            <SummaryCard
              label="Kritis"
              value={data.summary.by_severity.CRITICAL}
              note="Perlu diprioritaskan"
              tone="danger"
              icon={XCircle}
            />
            <SummaryCard
              label="Peringatan"
              value={data.summary.by_severity.WARNING}
              note="Perlu ditinjau"
              tone="warning"
              icon={AlertTriangle}
            />
            <SummaryCard
              label="Status Sehat"
              value={data.summary.total === 0 ? 1 : 0}
              note={data.summary.total === 0 ? "Semua check lulus" : "Masih ada temuan"}
              tone="success"
              icon={CheckCircle2}
            />
          </section>

          <section className="bqfo-health-areas rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] p-4 shadow-sm">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {(Object.keys(AREA_LABEL) as HealthArea[]).map((area) => {
                const Icon = AREA_ICON[area];
                const count = data.summary.by_area[area];
                const active = areaFilter === area;

                return (
                  <button
                    key={area}
                    type="button"
                    onClick={() =>
                      setAreaFilter((current) =>
                        current === area ? "ALL" : area,
                      )
                    }
                    className={`bqfo-health-area flex min-h-16 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] hover:bg-[rgb(var(--btp-surface-2))]"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        active
                          ? "text-[rgb(var(--btp-primary))]"
                          : "text-[rgb(var(--btp-text-muted))]"
                      }`}
                    >
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-black">
                        {AREA_LABEL[area]}
                      </span>
                      <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        {count} temuan
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="bqfo-health-issues rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] shadow-sm">
            <div className="bqfo-health-toolbar flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] p-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-sm font-black">Daftar Temuan</h2>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                  Menampilkan {filteredIssues.length} dari {data.summary.total} temuan.
                </p>
              </div>

              <div className="bqfo-health-filters flex flex-col gap-2 sm:flex-row">
                <label className="relative block min-w-0 sm:w-64">
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]"
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Cari invoice, SKU, kode..."
                    className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] pl-9 pr-3 text-xs font-semibold outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary-glow))]"
                  />
                </label>

                <div className="min-w-0 sm:w-52">
                  <SearchableSelect
                    value={severityFilter}
                    onChange={(value) =>
                      setSeverityFilter(value as "ALL" | HealthSeverity)
                    }
                    searchable={false}
                    ariaLabel="Filter tingkat temuan"
                    options={[
                      { value: "ALL", label: "Semua tingkat" },
                      { value: "CRITICAL", label: "Kritis" },
                      { value: "WARNING", label: "Peringatan" },
                      { value: "INFO", label: "Info" },
                    ]}
                    triggerClassName="min-h-10 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            {filteredIssues.length === 0 ? (
              <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
                <CheckCircle2 size={34} className="text-emerald-500" />
                <p className="mt-3 text-sm font-black">
                  Tidak ada temuan pada filter ini
                </p>
                <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  Ubah pencarian atau filter area untuk melihat hasil lainnya.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[rgb(var(--btp-border))]">
                {filteredIssues.map((issue, index) => {
                  const Icon = AREA_ICON[issue.area];
                  const isCritical = issue.severity === "CRITICAL";

                  return (
                    <article
                      key={`${issue.code}-${issue.entity_type}-${issue.entity_id || index}`}
                      className="bqfo-health-issue p-4 transition hover:bg-[rgb(var(--btp-surface))]"
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                              isCritical
                                ? "border-rose-500/20 bg-rose-500/[0.08] text-rose-500"
                                : "border-amber-500/20 bg-amber-500/[0.08] text-amber-500"
                            }`}
                          >
                            <Icon size={16} />
                          </span>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-1 text-[9px] font-black uppercase tracking-[0.1em] ${
                                  isCritical
                                    ? "bg-rose-500/10 text-rose-500"
                                    : "bg-amber-500/10 text-amber-500"
                                }`}
                              >
                                {isCritical ? "Kritis" : "Peringatan"}
                              </span>
                              <span className="rounded-full bg-[rgb(var(--btp-surface-2))] px-2 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-text-muted))]">
                                {AREA_LABEL[issue.area]}
                              </span>
                              <span className="text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
                                {issue.code}
                              </span>
                            </div>

                            <h3 className="mt-2 text-sm font-black">
                              {issue.title}
                            </h3>
                            <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                              {issue.description}
                            </p>

                            <div className="bqfo-health-issue-values mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[10px] font-bold">
                              <span className="text-[rgb(var(--btp-text-muted))]">
                                Referensi: {issue.reference || "—"}
                              </span>
                              {issue.expected !== undefined ? (
                                <span>
                                  Seharusnya: {formatIssueValue(issue, issue.expected)}
                                </span>
                              ) : null}
                              {issue.actual !== undefined ? (
                                <span>
                                  Saat ini: {formatIssueValue(issue, issue.actual)}
                                </span>
                              ) : null}
                              {issue.difference !== undefined ? (
                                <span
                                  className={
                                    Math.abs(issue.difference) > 0
                                      ? "text-rose-500"
                                      : "text-emerald-500"
                                  }
                                >
                                  Selisih: {formatIssueValue(issue, issue.difference)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="bqfo-health-actions flex shrink-0 flex-wrap items-center gap-2">
                          {AUTO_REPAIRABLE_CODES.has(issue.code) &&
                          issue.entity_id ? (
                            <button
                              type="button"
                              onClick={() => void openRepairPreview(issue)}
                              disabled={
                                previewingIssueKey === getIssueKey(issue)
                              }
                              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 text-[10px] font-black text-amber-600 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 dark:text-amber-400"
                            >
                              {previewingIssueKey === getIssueKey(issue) ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <Eye size={14} />
                              )}
                              Preview Perbaikan
                            </button>
                          ) : null}

                          {issue.action_path ? (
                            <button
                              type="button"
                              onClick={() => navigate(issue.action_path || "/")}
                              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 text-[10px] font-black text-[rgb(var(--btp-primary))] transition hover:brightness-105"
                            >
                              Buka Data
                              <ChevronRight size={14} />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {data.truncated ? (
            <section className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.08] p-4 text-xs font-semibold text-amber-500">
              Jumlah temuan mencapai batas tampilan. Selesaikan temuan yang ada,
              lalu jalankan ulang Health Check.
            </section>
          ) : null}
        </>
      ) : loading ? (
        <section className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] p-8 text-center">
          <RefreshCw
            size={30}
            className="animate-spin text-[rgb(var(--btp-primary))]"
          />
          <p className="mt-4 text-sm font-black">Memeriksa kesehatan data...</p>
          <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
            Proses pemeriksaan hanya membaca database. Tidak ada repair yang berjalan otomatis.
          </p>
        </section>
      ) : null}
      {repairPreview && typeof document !== "undefined"
        ? createPortal(
            <div className="studio-final-portal forma-dialog-backdrop live-admin-drawer fixed inset-0 z-[10080] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
              <div className="bqfo-health-repair max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] shadow-2xl">
                <div className="flex items-start justify-between gap-4 border-b border-[rgb(var(--btp-border))] p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-500/[0.08] text-amber-500">
                      <Wrench size={19} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-500">
                        Preview repair
                      </p>
                      <h2 className="mt-1 text-lg font-black">
                        {repairPreview.title}
                      </h2>
                      <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                        {repairPreview.message}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => !repairing && setRepairPreview(null)}
                    disabled={repairing}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2))] disabled:opacity-50"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-4 p-5">
                  <section className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.07] p-4 text-amber-700 dark:text-amber-300">
                    <div className="flex items-start gap-3">
                      <LockKeyhole size={17} className="mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-black">Proteksi perbaikan</p>
                        <p className="mt-1 text-[11px] font-semibold leading-5">
                          {repairPreview.warning}
                        </p>
                      </div>
                    </div>
                  </section>

                  <section className="bqfo-health-change-table overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))]">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(110px,0.7fr)_minmax(110px,0.7fr)] gap-3 border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-4 py-3 text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                      <span>Perubahan</span>
                      <span>Sebelum</span>
                      <span>Sesudah</span>
                    </div>

                    {repairPreview.changes.length > 0 ? (
                      <div className="divide-y divide-[rgb(var(--btp-border))]">
                        {repairPreview.changes.map((change) => (
                          <div
                            key={change.key}
                            className="grid grid-cols-[minmax(0,1fr)_minmax(110px,0.7fr)_minmax(110px,0.7fr)] gap-3 px-4 py-3 text-[11px] font-bold"
                          >
                            <span className="text-[rgb(var(--btp-text-muted))]">
                              {change.label}
                            </span>
                            <span className="break-words">
                              {formatRepairValue(
                                change.before,
                                change.value_type,
                              )}
                            </span>
                            <span className="break-words text-[rgb(var(--btp-primary))]">
                              {formatRepairValue(
                                change.after,
                                change.value_type,
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="px-4 py-6 text-center text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                        Tidak ada perubahan otomatis yang aman untuk ditampilkan.
                      </p>
                    )}
                  </section>

                  {!repairPreview.repairable ? (
                    <section className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.08] p-4 text-xs font-semibold leading-5 text-rose-500">
                      Perbaikan otomatis diblokir. Tutup preview dan gunakan
                      tombol Buka Data untuk pemeriksaan manual.
                    </section>
                  ) : null}
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-5 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setRepairPreview(null)}
                    disabled={repairing}
                    className="h-10 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-4 text-xs font-black transition hover:bg-[rgb(var(--btp-surface-2))] disabled:opacity-50"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    onClick={() => void runRepair()}
                    disabled={
                      !repairPreview.repairable ||
                      !repairPreview.fingerprint ||
                      repairing
                    }
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {repairing ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Wrench size={15} />
                    )}
                    {repairing ? "Memperbaiki..." : "Jalankan Perbaikan"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      </LiveSettingsShell>
    </main>
  );
}
