import "./studio-final.css";
import StudioSectionNav from "../components/StudioSectionNav";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  PackageSearch,
  RefreshCw,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  WalletCards,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import api from "../api/api";
import "./owner-brief-focus.css";

type PriorityLevel =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "SETTLED";

type CustomerDebtItem = {
  sale_id: number;
  invoice_number: string;
  customer_name: string;
  remaining_amount: number;
  due_date: string | null;
  level: PriorityLevel;
  score: number;
  overdue_days: number;
  reasons: string[];
};

type SupplierDebtItem = {
  purchase_id: number;
  supplier_invoice: string | null;
  supplier_name: string;
  remaining_amount: number;
  due_date: string | null;
  level: PriorityLevel;
  score: number;
  overdue_days: number;
  reasons: string[];
};

type HealthAlert = {
  code: string;
  severity: "CRITICAL" | "WARNING";
  title: string;
  description: string;
  action_path: string;
};

type OwnerDailyBriefResponse = {
  generated_at: string;
  date: string;
  timezone: string;
  read_only: boolean;
  summary: {
    attention_count: number;
    recognized_sales_count: number;
    revenue: number;
    hpp: number;
    gross_profit: number;
    gross_margin_percentage: number;
    unknown_hpp_count: number;
  };
  transactions: {
    direct_paid_count: number;
    settled_debt_count: number;
    created_dp_count: number;
    created_debt_count: number;
    new_debt_amount: number;
    return_count: number;
    return_amount: number;
    exchange_count: number;
    exchange_difference: number;
  };
  liquidity: {
    cash_drawer: number;
    cash_in_today: number;
    cash_out_today: number;
    cash_session_id: number | null;
    cash_session_status: string;
    cash_session_date: string | null;
    cash_savings: number;
    business_bank: number;
    total_liquid_funds: number;
  };
  customer_debt: {
    immediate_count: number;
    immediate_amount: number;
    critical_count: number;
    high_count: number;
    overdue_count: number;
    no_payment_count: number;
    oldest_overdue_days: number;
    top_items: CustomerDebtItem[];
  };
  supplier_debt: {
    immediate_count: number;
    immediate_amount: number;
    critical_count: number;
    high_count: number;
    overdue_count: number;
    due_next_7_days_count: number;
    due_next_7_days_amount: number;
    oldest_overdue_days: number;
    top_items: SupplierDebtItem[];
  };
  inventory: {
    low_stock_count: number;
    out_of_stock_count: number;
    top_low_stock: Array<{
      product_id: number;
      sku: string;
      name: string;
      stock: number;
      min_stock: number;
      is_out_of_stock: boolean;
    }>;
    products_needing_price_review: number;
    units_needing_price_review: number;
  };
  health: {
    status: "HEALTHY" | "WARNING" | "CRITICAL";
    critical_count: number;
    warning_count: number;
    alerts: HealthAlert[];
  };
  activities: {
    total_important: number;
    override_profit_guard_count: number;
    void_sale_count: number;
    return_sale_count: number;
    exchange_sale_count: number;
    items: Array<{
      id: number;
      action: string;
      description: string | null;
      reference_type: string | null;
      reference_id: number | null;
      created_at: string | null;
      user_name: string;
    }>;
  };
};

const PRIORITY_PRESENTATION: Record<
  PriorityLevel,
  { label: string; className: string }
> = {
  CRITICAL: {
    label: "Kritis",
    className:
      "border-rose-500/25 bg-rose-500/[0.1] text-rose-500",
  },
  HIGH: {
    label: "Tinggi",
    className:
      "border-amber-500/25 bg-amber-500/[0.1] text-amber-500",
  },
  MEDIUM: {
    label: "Sedang",
    className:
      "border-sky-500/25 bg-sky-500/[0.1] text-sky-500",
  },
  LOW: {
    label: "Rendah",
    className:
      "border-slate-500/20 bg-slate-500/[0.08] text-[rgb(var(--btp-text-muted))]",
  },
  SETTLED: {
    label: "Selesai",
    className:
      "border-emerald-500/25 bg-emerald-500/[0.1] text-emerald-500",
  },
};

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatDate(value?: string | null) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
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

    if (response?.data?.message) return response.data.message;
  }

  return error instanceof Error
    ? error.message
    : "Gagal memuat Owner Daily Brief.";
}

function MetricCard({
  label,
  value,
  note,
  icon: Icon,
  tone = "primary",
}: {
  label: string;
  value: string;
  note: string;
  icon: typeof CircleDollarSign;
  tone?: "primary" | "success" | "warning" | "danger";
}) {
  const toneClass = {
    primary:
      "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
    success:
      "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-500",
    warning:
      "border-amber-500/20 bg-amber-500/[0.08] text-amber-500",
    danger:
      "border-rose-500/20 bg-rose-500/[0.08] text-rose-500",
  }[tone];

  return (
    <article className={`rounded-2xl border p-4 shadow-sm ${toneClass}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] opacity-80">
            {label}
          </p>
          <p className="number-display mt-2 truncate text-2xl font-black text-[rgb(var(--btp-text))]">
            {value}
          </p>
          <p className="mt-1 text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
            {note}
          </p>
        </div>

        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-current/15 bg-current/[0.06]">
          <Icon size={18} />
        </span>
      </div>
    </article>
  );
}

function SectionHeader({
  title,
  note,
  actionLabel,
  onAction,
}: {
  title: string;
  note: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
          {title}
        </h2>
        <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
          {note}
        </p>
      </div>

      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-xs font-black text-[rgb(var(--btp-text))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
        >
          {actionLabel}
          <ArrowRight size={14} />
        </button>
      ) : null}
    </div>
  );
}

function PriorityBadge({ level }: { level: PriorityLevel }) {
  const presentation = PRIORITY_PRESENTATION[level];

  return (
    <span
      className={`inline-flex rounded-full border px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] ${presentation.className}`}
    >
      {presentation.label}
    </span>
  );
}

export default function OwnerDailyBriefPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<OwnerDailyBriefResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const fetchBrief = useCallback(async (manual = false) => {
    try {
      if (manual) setRefreshing(true);
      else setLoading(true);

      setError("");
      const response = await api.get<OwnerDailyBriefResponse>(
        "/owner-daily-brief",
      );
      setData(response.data);
    } catch (requestError) {
      console.error("Owner Daily Brief gagal:", requestError);
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchBrief(false);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchBrief]);

  const statusPresentation = useMemo(() => {
    if (!data) {
      return {
        title: "Menyiapkan ringkasan owner",
        note: "Bubiq sedang menyatukan data operasional hari ini.",
        className:
          "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
        icon: Sparkles,
      };
    }

    if (data.health.status === "CRITICAL") {
      return {
        title: "Ada data kritis yang perlu diperiksa",
        note: `${data.health.critical_count} kelompok temuan kritis terdeteksi pada pemeriksaan ringkas.`,
        className:
          "border-rose-500/20 bg-rose-500/[0.08] text-rose-500",
        icon: AlertTriangle,
      };
    }

    if (data.summary.attention_count > 0) {
      return {
        title: `${data.summary.attention_count} perhatian operasional hari ini`,
        note: "Prioritas mencakup penagihan, hutang supplier, stok, harga, dan sinkronisasi data.",
        className:
          "border-amber-500/20 bg-amber-500/[0.08] text-amber-500",
        icon: Zap,
      };
    }

    return {
      title: "Operasional utama terpantau aman",
      note: "Tidak ada prioritas tinggi pada ringkasan yang tersedia.",
      className:
        "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-500",
      icon: CheckCircle2,
    };
  }, [data]);

  const StatusIcon = statusPresentation.icon;

  if (loading && !data) {
    return (
      <main className="studio-final bqfo-owner-brief flex min-h-[60vh] items-center justify-center p-6">
        <div className="text-center">
          <RefreshCw
            className="mx-auto animate-spin text-[rgb(var(--btp-primary))]"
            size={30}
          />
          <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text))]">
            Menyiapkan Owner Daily Brief...
          </p>
          <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
            Menggabungkan penjualan, kas, hutang, stok, dan health check.
          </p>
        </div>
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="studio-final bqfo-owner-brief p-6">
        <div className="rounded-3xl border border-rose-500/20 bg-rose-500/[0.08] p-6 text-center">
          <AlertTriangle className="mx-auto text-rose-500" size={30} />
          <h1 className="mt-3 text-lg font-black text-[rgb(var(--btp-text))]">
            Ringkasan harian belum bisa dimuat
          </h1>
          <p className="mt-2 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void fetchBrief(true)}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-sm font-black text-white"
          >
            <RefreshCw size={16} />
            Coba Lagi
          </button>
        </div>
      </main>
    );
  }

  if (!data) return null;

  return (
    <main className="studio-final live7-brief bqfo-owner-brief space-y-5 p-4 sm:p-5 xl:p-6">
      <StudioSectionNav group="insights" />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]">
              <CalendarDays size={13} />
              {formatDate(`${data.date}T00:00:00+07:00`)}
            </span>
            <span className="rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-text-muted))]">
              Hanya baca
            </span>
          </div>

          <h1 className="mt-3 text-2xl font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-3xl">
            Ringkasan harian
          </h1>
          <p className="mt-1 max-w-2xl text-sm font-semibold leading-6 text-[rgb(var(--btp-text-muted))]">
            Ringkasan keputusan harian dari penjualan, kas, piutang,
            hutang supplier, stok, harga, dan kesehatan data Bubiq.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchBrief(true)}
          disabled={refreshing}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-4 text-sm font-black text-[rgb(var(--btp-text))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            size={16}
            className={refreshing ? "animate-spin" : ""}
          />
          Perbarui
        </button>
      </header>

      {error ? (
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.08] px-4 py-3 text-xs font-bold text-amber-600">
          Data terakhir masih ditampilkan. Refresh terbaru gagal: {error}
        </div>
      ) : null}

      <section
        className={`rounded-3xl border p-5 shadow-sm ${statusPresentation.className}`}
      >
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-current/15 bg-current/[0.06]">
            <StatusIcon size={22} />
          </span>
          <div>
            <h2 className="text-lg font-black text-[rgb(var(--btp-text))]">
              {statusPresentation.title}
            </h2>
            <p className="mt-1 text-sm font-semibold leading-6 text-[rgb(var(--btp-text-muted))]">
              {statusPresentation.note}
            </p>
            <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.12em] opacity-75">
              Diperbarui {formatDateTime(data.generated_at)} WIB
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Penjualan Terealisasi"
          value={formatRupiah(data.summary.revenue)}
          note={`${data.summary.recognized_sales_count} transaksi diakui hari ini`}
          icon={ReceiptText}
        />
        <MetricCard
          label="Gross Profit"
          value={formatRupiah(data.summary.gross_profit)}
          note={`Margin ${formatNumber(data.summary.gross_margin_percentage)}%`}
          icon={TrendingUp}
          tone="success"
        />
        <MetricCard
          label="Kas Laci"
          value={formatRupiah(data.liquidity.cash_drawer)}
          note={`${data.liquidity.cash_session_status} · masuk ${formatRupiah(data.liquidity.cash_in_today)}`}
          icon={CircleDollarSign}
          tone="primary"
        />
        <MetricCard
          label="Perlu Perhatian"
          value={formatNumber(data.summary.attention_count)}
          note="Penagihan, hutang, stok, harga, dan health check"
          icon={AlertTriangle}
          tone={data.summary.attention_count > 0 ? "warning" : "success"}
        />
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Transaksi Hari Ini"
            note="Pengakuan omzet mengikuti tanggal pelunasan untuk transaksi piutang."
            actionLabel="Data Transaksi"
            onAction={() => navigate("/sales")}
          />

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Lunas Langsung", data.transactions.direct_paid_count],
              ["Piutang Dilunasi", data.transactions.settled_debt_count],
              ["DP Baru", data.transactions.created_dp_count],
              ["Piutang Baru", data.transactions.created_debt_count],
              ["Retur", data.transactions.return_count],
              ["Exchange", data.transactions.exchange_count],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-3"
              >
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-muted))]">
                  {label}
                </p>
                <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                  {value}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-amber-500/15 bg-amber-500/[0.06] p-3">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-amber-600">
                Piutang Baru
              </p>
              <p className="number-display mt-2 font-black text-[rgb(var(--btp-text))]">
                {formatRupiah(data.transactions.new_debt_amount)}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/15 bg-rose-500/[0.06] p-3">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-rose-500">
                Nilai Retur
              </p>
              <p className="number-display mt-2 font-black text-[rgb(var(--btp-text))]">
                {formatRupiah(data.transactions.return_amount)}
              </p>
            </div>
            <div className="rounded-2xl border border-sky-500/15 bg-sky-500/[0.06] p-3">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-sky-500">
                Selisih Exchange
              </p>
              <p className="number-display mt-2 font-black text-[rgb(var(--btp-text))]">
                {formatRupiah(data.transactions.exchange_difference)}
              </p>
            </div>
          </div>
        </article>

        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Likuiditas Usaha"
            note="Saldo tercatat, bukan rekomendasi untuk langsung dibelanjakan."
            actionLabel="Finance"
            onAction={() => navigate("/finance")}
          />

          <div className="mt-4 space-y-3">
            {([
              {
                label: "Kas Laci",
                amount: data.liquidity.cash_drawer,
                Icon: CircleDollarSign,
                path: "/cash",
              },
              {
                label: "Kas Simpanan",
                amount: data.liquidity.cash_savings,
                Icon: WalletCards,
                path: "/finance",
              },
              {
                label: "Rekening Usaha",
                amount: data.liquidity.business_bank,
                Icon: CreditCard,
                path: "/finance",
              },
            ] satisfies Array<{
              label: string;
              amount: number;
              Icon: LucideIcon;
              path: string;
            }>).map(({ label, amount, Icon, path }) => (
              <button
                key={label}
                type="button"
                onClick={() => navigate(path)}
                className="flex w-full items-center justify-between gap-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-3 text-left transition hover:border-[rgb(var(--btp-primary-border))]"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                    <Icon size={17} />
                  </span>
                  <span className="text-xs font-black text-[rgb(var(--btp-text))]">
                    {label}
                  </span>
                </span>
                <span className="number-display text-sm font-black text-[rgb(var(--btp-text))]">
                  {formatRupiah(amount)}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.06] p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-emerald-600">
              Total Dana Likuid
            </p>
            <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
              {formatRupiah(data.liquidity.total_liquid_funds)}
            </p>
          </div>
        </article>
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Prioritas Penagihan Customer"
            note={`${data.customer_debt.immediate_count} invoice kritis/tinggi · ${formatRupiah(data.customer_debt.immediate_amount)}`}
            actionLabel="Buka Piutang"
            onAction={() => navigate("/customer-debts")}
          />

          <div className="mt-4 space-y-3">
            {data.customer_debt.top_items.length === 0 ? (
              <div className="rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.06] p-4 text-sm font-bold text-emerald-600">
                Tidak ada piutang aktif yang perlu diprioritaskan.
              </div>
            ) : (
              data.customer_debt.top_items.map((item) => (
                <button
                  key={item.sale_id}
                  type="button"
                  onClick={() => navigate(`/sales/${item.sale_id}`)}
                  className="block w-full rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-4 text-left transition hover:border-[rgb(var(--btp-primary-border))]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                        {item.customer_name}
                      </p>
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                        {item.invoice_number}
                      </p>
                    </div>
                    <PriorityBadge level={item.level} />
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="number-display text-base font-black text-[rgb(var(--btp-text))]">
                        {formatRupiah(item.remaining_amount)}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        {item.reasons[0] ||
                          `Jatuh tempo ${formatDate(item.due_date)}`}
                      </p>
                    </div>
                    <ArrowRight
                      size={15}
                      className="shrink-0 text-[rgb(var(--btp-primary))]"
                    />
                  </div>
                </button>
              ))
            )}
          </div>
        </article>

        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Prioritas Hutang Supplier"
            note={`${data.supplier_debt.due_next_7_days_count} jatuh tempo ≤7 hari · ${formatRupiah(data.supplier_debt.due_next_7_days_amount)}`}
            actionLabel="Buka Hutang"
            onAction={() => navigate("/supplier-debts")}
          />

          <div className="mt-4 space-y-3">
            {data.supplier_debt.top_items.length === 0 ? (
              <div className="rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.06] p-4 text-sm font-bold text-emerald-600">
                Tidak ada hutang supplier aktif.
              </div>
            ) : (
              data.supplier_debt.top_items.map((item) => (
                <button
                  key={item.purchase_id}
                  type="button"
                  onClick={() => navigate(`/purchases/${item.purchase_id}`)}
                  className="block w-full rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-4 text-left transition hover:border-[rgb(var(--btp-primary-border))]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                        {item.supplier_name}
                      </p>
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                        {item.supplier_invoice || `Purchase #${item.purchase_id}`}
                      </p>
                    </div>
                    <PriorityBadge level={item.level} />
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="number-display text-base font-black text-[rgb(var(--btp-text))]">
                        {formatRupiah(item.remaining_amount)}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        {item.reasons[0] ||
                          `Jatuh tempo ${formatDate(item.due_date)}`}
                      </p>
                    </div>
                    <ArrowRight
                      size={15}
                      className="shrink-0 text-[rgb(var(--btp-primary))]"
                    />
                  </div>
                </button>
              ))
            )}
          </div>
        </article>
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Stok & Harga"
            note="Produk stok rendah dan harga yang perlu ditinjau."
            actionLabel="Produk & Stok"
            onAction={() => navigate("/products")}
          />

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-amber-500/15 bg-amber-500/[0.06] p-3">
              <Boxes size={17} className="text-amber-600" />
              <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                {data.inventory.low_stock_count}
              </p>
              <p className="mt-1 text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                Stok Rendah
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/15 bg-rose-500/[0.06] p-3">
              <PackageSearch size={17} className="text-rose-500" />
              <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                {data.inventory.out_of_stock_count}
              </p>
              <p className="mt-1 text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                Stok Habis
              </p>
            </div>
            <div className="rounded-2xl border border-sky-500/15 bg-sky-500/[0.06] p-3">
              <TrendingUp size={17} className="text-sky-500" />
              <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                {data.inventory.products_needing_price_review}
              </p>
              <p className="mt-1 text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                Review Harga
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {data.inventory.top_low_stock.slice(0, 5).map((product) => (
              <div
                key={product.product_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                    {product.name}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    {product.sku}
                  </p>
                </div>
                <p
                  className={`number-display shrink-0 text-xs font-black ${
                    product.is_out_of_stock
                      ? "text-rose-500"
                      : "text-amber-600"
                  }`}
                >
                  {formatNumber(product.stock)} / min {formatNumber(product.min_stock)}
                </p>
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
          <SectionHeader
            title="Bubiq Health Check Ringkas"
            note="Pemeriksaan read-only pada sinkronisasi utama."
            actionLabel="Health Check Lengkap"
            onAction={() => navigate("/health-check")}
          />

          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-4">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                data.health.status === "HEALTHY"
                  ? "bg-emerald-500/[0.1] text-emerald-500"
                  : data.health.status === "CRITICAL"
                    ? "bg-rose-500/[0.1] text-rose-500"
                    : "bg-amber-500/[0.1] text-amber-500"
              }`}
            >
              <ShieldCheck size={20} />
            </span>
            <div>
              <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                {data.health.status === "HEALTHY"
                  ? "Tidak ada temuan ringkas"
                  : `${data.health.critical_count} kritis · ${data.health.warning_count} peringatan`}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-muted))]">
                Pemeriksaan lengkap tetap tersedia pada halaman Health Check.
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {data.health.alerts.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/[0.06] px-3 py-3 text-xs font-bold text-emerald-600">
                Sinkronisasi utama terdeteksi sehat.
              </div>
            ) : (
              data.health.alerts.map((alert) => (
                <button
                  key={alert.code}
                  type="button"
                  onClick={() => navigate(alert.action_path)}
                  className="flex w-full items-start justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 py-3 text-left transition hover:border-[rgb(var(--btp-primary-border))]"
                >
                  <div>
                    <p
                      className={`text-xs font-black ${
                        alert.severity === "CRITICAL"
                          ? "text-rose-500"
                          : "text-amber-600"
                      }`}
                    >
                      {alert.title}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                      {alert.description}
                    </p>
                  </div>
                  <ArrowRight
                    size={14}
                    className="mt-0.5 shrink-0 text-[rgb(var(--btp-primary))]"
                  />
                </button>
              ))
            )}
          </div>
        </article>
      </section>

      <section className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-sm">
        <SectionHeader
          title="Aktivitas Penting Hari Ini"
          note={`${data.activities.total_important} aktivitas sensitif tercatat.`}
          actionLabel="Activity Logs"
          onAction={() => navigate("/activity-logs")}
        />

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [
              "Override Profit Guard",
              data.activities.override_profit_guard_count,
            ],
            ["Void Penjualan", data.activities.void_sale_count],
            ["Retur Penjualan", data.activities.return_sale_count],
            ["Exchange", data.activities.exchange_sale_count],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-3"
            >
              <p className="text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                {label}
              </p>
              <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                {value}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 divide-y divide-[rgb(var(--btp-border))] overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))]">
          {data.activities.items.length === 0 ? (
            <div className="p-4 text-center text-xs font-bold text-[rgb(var(--btp-text-muted))]">
              Belum ada aktivitas sensitif hari ini.
            </div>
          ) : (
            data.activities.items.slice(0, 8).map((activity) => (
              <div
                key={activity.id}
                className="flex items-start gap-3 px-4 py-3"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                  <Activity size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                      {activity.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-[10px] font-bold text-[rgb(var(--btp-text-muted))]">
                      {formatDateTime(activity.created_at)}
                    </p>
                  </div>
                  <p className="mt-1 text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                    {activity.description || "Tidak ada keterangan."}
                  </p>
                  <p className="mt-1 text-[10px] font-bold text-[rgb(var(--btp-primary))]">
                    Oleh {activity.user_name}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}