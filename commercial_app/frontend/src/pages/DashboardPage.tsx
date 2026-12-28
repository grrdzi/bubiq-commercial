import StudioDashboardOverview from "../components/StudioDashboardOverview";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useNavigate } from 'react-router-dom';

import {
  Banknote,
  AlertTriangle,
  Wallet,
  TrendingUp,
  CircleDollarSign,
  Clock,
  ChevronDown,
  Check,
  ExternalLink,
  Coins,
} from 'lucide-react';

import {
  CartesianGrid,
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import api from '../api/api';
import './dashboard-focus.css';


/*
 * Dashboard recent transaction fixed-card scroll fix v18:
 * - Only Transaksi Terbaru gets internal scroll.
 * - Low Stock Alert and Hutang Jatuh Tempo remain normal.
 * - Transaction card height is fixed so it never grows when many rows exist.
 *
 * Dashboard number size fit fix v17:
 * - KPI/Hero metric nominal text is smaller to fit hundreds of millions/billions.
 * - Keeps KPI card compact and section spacing unchanged.
 *
 * Dashboard section breathing space fix v16:
 * - Sections no longer stick together after compact KPI update.
 * - Keeps KPI cards compact/rectangular.
 *
 * Dashboard KPI compact rectangle fix v15:
 * - Hero metric/KPI cards are less tall and more rectangular.
 * - Keeps light/dark layout stability.
 *
 * Dashboard theme layout stability fix v13:
 * - Prevents subtle text/section vertical shift when switching light/dark mode.
 * - Dashboard uses stable shell classes and consistent card/text metrics.
 * - Dark remains the default/fallback visual mode.
 *
 * Dashboard theme cleanup note:
 * - Accent only applies to primary/highlight UI.
 * - Semantic colors remain as-is: green profit, red danger, amber warning.
 * - Neutral surfaces are normalized by index.css btp-theme-card utilities.
 */


type DashboardCharts = {
  cashflow_summary: {
    income: number;
    expenses: number;
  };

  sales_last_7_days: {
    date: string;
    sales: number;
    gross_profit: number;
    expenses: number;
  }[];

  payment_method_distribution: {
    name: string;
    value: number;
  }[];
  
};

type DashboardActivity = {
  id: number;
  action: string;
  description: string;
  reference_type: string | null;
  reference_id: number | null;
  created_at: string;

  display_title?: string | null;
  display_summary?: string | null;
  amount?: number | null;
  route?: string | null;

  users?: {
    name?: string | null;
  } | null;
};

type DashboardTransaction = {
  id: number;
  invoice_number: string;
  customer: string;
  total: number;
  paid_amount?: number;
  remaining_amount?: number;
  payment_method: string;
  created_at: string;
  payment_status?: string;
};

type DashboardSummary = {
  transactions_today: number;
  sales_today: number;
  last_updated?: string;
  returns_today: number;
  return_amount_today: number;
  gross_profit_today: number;
  thr_expense_today?: number;
  profit_after_thr_today?: number;
  operational_expense_today: number;
  net_profit_today: number;
  products_sold_today: number;
  low_stock_products: number;
  out_of_stock_products: number;
  monthly_sales: number;
  customer_debt_trend?: number;

  sales_by_type?: {
    label: string;
    value: number;
    percent: number;
  }[];

  sales_trend?: number;
  gross_profit_trend?: number;
  profit_after_thr_trend?: number;
  gross_profit_margin?: number;
  expense_trend?: number;

  thrReserve?: {
    amount: number;
    qty: number;
  };

  cashThrReserve?: {
    amount: number;
    qty: number;
  };

  thr_unfunded_amount?: number;

  low_stock_items?: {
    id: number;
    name: string;
    sku: string | null;
    stock: number;
    min_stock: number;
  }[];

  debt_due_soon_items?: {
    id: number;
    invoice_number: string;
    customer_name: string;
    due_date: string | null;
    remaining_amount: number;
  }[];

  total_customer_debt?: number;
  active_debt_count?: number;
  total_supplier_debt?: number;
  active_supplier_debt_count?: number;

  cash_session_status?: string;
  opening_cash_today?: number;
  cash_sales_today?: number;
  customer_payment_cash_today?: number;
  non_operational_out_today?: number;
  expected_cash_today?: number;

  potential_sales_today?: number;
  potential_gross_profit_today?: number;
  potential_thr_expense_today?: number;
  potential_profit_after_thr_today?: number;
  monthly_potential_sales?: number;
  monthly_potential_gross_profit?: number;
  monthly_potential_thr_expense?: number;
  monthly_potential_profit_after_thr?: number;

  customer_debt_due_soon?: number;
  customer_debt_overdue?: number;
  void_sales_today?: number;

  total_cash_out_today?: number;

  monthly_gross_profit?: number;
  monthly_thr_expense?: number;
  monthly_profit_after_thr?: number;
  monthly_net_profit?: number;
  monthly_operational_expense?: number;
  monthly_stock_loss?: number;
};

function formatRupiah(value: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

const formatTrend = (value?: number) => {
  const trendValue = Number(value || 0);

  if (trendValue > 0) return `+${trendValue}%`;
  return `${trendValue}%`;
};

const getTrendStatus = (
  value?: number,
  reverse = false
): "up" | "down" | "neutral" | "bad-up" | "good-down" => {
  const trendValue = Number(value || 0);

  if (trendValue === 0) return "neutral";

  if (reverse) {
    return trendValue > 0 ? "bad-up" : "good-down";
  }

  return trendValue > 0 ? "up" : "down";
};

function HeroMetric({
  label,
  value,
  note,
  icon: Icon,
  tone = "blue",
  trend = "0%",
  trendStatus = "neutral",
  secondaryMetric,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ElementType;
  tone?: "blue" | "emerald" | "red" | "amber" | "rose";
  trend?: string;
  secondaryMetric?: string;
  trendStatus?: "up" | "down" | "neutral" | "bad-up" | "good-down";
}) {
  const toneClass = {
    blue: "btp-accent-card",
    emerald: "border-emerald-500/25 bg-emerald-500/[0.075] shadow-[0_0_32px_rgba(16,185,129,0.08)]",
    red: "border-red-500/25 bg-red-500/[0.075] shadow-[0_0_32px_rgba(239,68,68,0.08)]",
    amber: "border-amber-500/25 bg-amber-500/[0.075] shadow-[0_0_32px_rgba(245,158,11,0.08)]",
    rose: "border-rose-500/25 bg-rose-500/[0.075] shadow-[0_0_32px_rgba(244,63,94,0.08)]",
  };

  const valueClass = {
    blue: "btp-accent-text",
    emerald: "text-emerald-400",
    red: "text-red-400",
    amber: "text-amber-400",
    rose: "text-rose-400",
  };

  const trendClass = {
    up: "text-emerald-400",
    down: "text-red-400",
    neutral: "text-[rgb(var(--btp-text-soft))]",
    "bad-up": "text-red-400",
    "good-down": "text-emerald-400",
  };

  const trendIcon = {
    up: "↗",
    down: "↘",
    neutral: "→",
    "bad-up": "↗",
    "good-down": "↘",
  };

  return (
    <div
      className={`dashboard-metric-card dashboard-metric-card-compact rounded-2xl border p-4 ${toneClass[tone]}`}
    >
      <div className="dashboard-metric-header flex items-center justify-between">
        <p className="dashboard-card-label text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
          {label}
        </p>

        <div
          className={`dashboard-metric-icon flex h-9 w-9 items-center justify-center rounded-2xl ${
            tone === "blue"
              ? "btp-secondary-button"
              : tone === "emerald"
              ? "bg-emerald-500/10 text-emerald-400"
              : tone === "red"
              ? "bg-red-500/10 text-red-400"
              : tone === "amber"
              ? "bg-amber-500/10 text-amber-400"
              : "bg-rose-500/10 text-rose-400"
          }`}
        >
          <Icon size={18} />
        </div>
      </div>

      <p
        className={`dashboard-metric-value dashboard-metric-value-fit number-display mt-2.5 text-[19px] font-black tracking-tight ${valueClass[tone]}`}
      >
        {value}
      </p>

      <div className="dashboard-metric-footer mt-2 flex items-center justify-between gap-2 text-[11px] font-semibold">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <span
            className={`flex items-center gap-1 font-bold ${trendClass[trendStatus]}`}
          >
            {trendIcon[trendStatus]} {trend}
          </span>

          {!secondaryMetric && (
            <span className="dashboard-card-note text-[rgb(var(--btp-text-soft))]">
              {note}
            </span>
          )}
        </div>

        {secondaryMetric && (
          <span className="dashboard-card-note shrink-0 font-semibold text-[rgb(var(--btp-text-muted))]">
            {secondaryMetric}
          </span>
        )}
      </div>
    </div>
  );
}

const formatDashboardDate = () => {
  return new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

/*
 * Dashboard page dropdown layer fix:
 * Period/cash session dropdown tidak boleh memakai z modal.
 * Page dropdown harus di bawah MainLayout dropdown.
 */
export default function DashboardPage() {
  const navigate = useNavigate();

  const [loading, setLoading] =
    useState(true);

  const [rawSummary, setSummary] =
    useState<DashboardSummary | null>(
      null
    );

  const [rawCashflowCharts, setCashflowCharts] =
    useState<DashboardCharts | null>(
      null
    );

  const [chartAnimationKey, setChartAnimationKey] =
    useState(0);

  const [dashboardPeriod, setDashboardPeriod] =
    useState("today");

  const [salesChartPeriod, setSalesChartPeriod] =
    useState("7days");

  const [transactionPage] =
    useState(1);

  const rowsPerPage = 10;

  const [rawTransactions, setTransactions] =
    useState<DashboardTransaction[]>([]);

  const [activities, setActivities] =
    useState<DashboardActivity[]>([]);

  const hasLoadedDashboard = useRef(false);
  const summaryRequest = useRef(0);
  const chartRequest = useRef(0);
  const transactionsRequest = useRef(0);
  const [summaryPeriod, setSummaryPeriod] = useState<string | null>(null);
  const [chartDataPeriod, setChartDataPeriod] = useState<string | null>(null);
  const [transactionsPeriod, setTransactionsPeriod] = useState<string | null>(null);
  const [summaryFailurePeriod, setSummaryFailurePeriod] = useState<string | null>(null);
  const [chartFailurePeriod, setChartFailurePeriod] = useState<string | null>(null);
  const [transactionsFailurePeriod, setTransactionsFailurePeriod] = useState<string | null>(null);
  const summary = summaryPeriod === dashboardPeriod ? rawSummary : null;
  const cashflowCharts = chartDataPeriod === salesChartPeriod ? rawCashflowCharts : null;
  const transactions = transactionsPeriod === dashboardPeriod ? rawTransactions : [];


  const [periodDropdownOpen, setPeriodDropdownOpen] =
    useState(false);

  const periodOptions = [
    { value: "today", label: "Hari ini" },
    { value: "7days", label: "7 Hari Terakhir" },
    { value: "month", label: "Bulan Ini" },
    { value: "lastMonth", label: "Bulan Lalu" },
    { value: "3months", label: "3 Bulan Terakhir" },
    { value: "6months", label: "6 Bulan Terakhir" },
    { value: "1year", label: "1 Tahun" },
    { value: "ytd", label: "Tahun Berjalan" },
  ];

  const salesChartPeriodOptions = [
    { value: "7days", label: "7 Hari", shortLabel: "7H" },
    { value: "month", label: "Bulan Ini", shortLabel: "Bulan" },
    { value: "3months", label: "3 Bulan", shortLabel: "3B" },
    { value: "6months", label: "6 Bulan", shortLabel: "6B" },
    { value: "1year", label: "1 Tahun", shortLabel: "1T" },
  ];

  const activePeriodLabel =
    periodOptions.find((item) => item.value === dashboardPeriod)?.label ||
    "Today";

  const activeSalesChartPeriodLabel =
    salesChartPeriodOptions.find((item) => item.value === salesChartPeriod)
      ?.label || "7 Hari";

const fetchActivities = useCallback(async () => {
    try {
      const response = await api.get("/activity-logs?limit=20");
      setActivities(response.data || []);
    } catch (error) {
      console.error(error);
    }
  }, []);

  const fetchCashflowCharts = useCallback(async (period: string) => {
    const request = ++chartRequest.current;
    setChartFailurePeriod(null);
    setChartDataPeriod(null);
    try {
      const response = await api.get(`/dashboard/charts?period=${period}`);
      if (request !== chartRequest.current) return;
      setCashflowCharts(response.data);
      setChartDataPeriod(period);
      setChartAnimationKey((prev) => prev + 1);
    } catch (error) {
      if (request !== chartRequest.current) return;
      setChartFailurePeriod(period);
      console.error(error);
    }
  }, []);

  const fetchDashboard = useCallback(async (period: string) => {
    const request = ++summaryRequest.current;
    setSummaryPeriod(null);
    setSummaryFailurePeriod(null);
    if (!hasLoadedDashboard.current) setLoading(true);
    try {
      const response = await api.get(`/dashboard/summary?period=${period}`);
      if (request !== summaryRequest.current) return;
      setSummary(response.data);
      setSummaryPeriod(period);
      hasLoadedDashboard.current = true;
    } catch (error) {
      if (request !== summaryRequest.current) return;
      setSummaryFailurePeriod(period);
      console.error(error);
    } finally {
      if (request === summaryRequest.current) setLoading(false);
    }
  }, []);

  const fetchTransactions = useCallback(async (period: string) => {
    const request = ++transactionsRequest.current;
    setTransactionsPeriod(null);
    setTransactionsFailurePeriod(null);
    try {
      const response = await api.get(`/dashboard/transactions?period=${period}`);
      if (request !== transactionsRequest.current) return;
      setTransactions(response.data);
      setTransactionsPeriod(period);
    } catch (error) {
      if (request !== transactionsRequest.current) return;
      setTransactionsFailurePeriod(period);
      console.error(error);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const initializeDashboard = async () => {
        await Promise.all([fetchDashboard(dashboardPeriod), fetchTransactions(dashboardPeriod), fetchActivities()]);
      };

      void initializeDashboard();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    dashboardPeriod,
    fetchDashboard,
    fetchTransactions,
    fetchActivities,
  ]);
  
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchCashflowCharts(salesChartPeriod);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchCashflowCharts, salesChartPeriod]);

  const filteredTransactions = transactions;

  const paginatedTransactions = filteredTransactions.slice(
    (transactionPage - 1) * rowsPerPage,
    transactionPage * rowsPerPage
  );

  const getDueLabel = (dueDate: string | null) => {
    if (!dueDate) return "-";

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const due = new Date(dueDate);
    due.setHours(0, 0, 0, 0);

    const diffDays = Math.ceil(
      (due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (diffDays < 0) return "Overdue";
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Tomorrow";

    return `${diffDays} hari lagi`;
  };

const getRelativeTime = (
  dateString?: string
) => {
  if (!dateString) {
    return "baru saja";
  }

  const date = new Date(dateString);
  const now = new Date();

  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMinutes < 1) return "baru saja";
  if (diffMinutes < 60) return `${diffMinutes}m`;
  if (diffHours < 24) return `${diffHours}j`;
  return `${diffDays}h`;
};

const getActivityTitle = (activity: DashboardActivity) => {
  if (activity.display_title?.trim()) {
    return activity.display_title;
  }

  const action = activity.action || "";

  if (action.includes("CREATE_SALE")) return "Penjualan Baru";
  if (action.includes("PAY_CUSTOMER_DEBT")) return "Pembayaran Piutang";
  if (action.includes("CREATE_PURCHASE")) return "Pembelian Barang";
  if (action.includes("PAY_SUPPLIER_DEBT")) return "Pembayaran Nota Supplier";
  if (action.includes("RETURN")) return "Retur Barang";
  if (action.includes("EXCHANGE")) return "Tukar Barang";
  if (action.includes("STOCK")) return "Perubahan Stok";
  if (action.includes("VOID")) return "Void Transaksi";
  if (action.includes("CASH")) return "Aktivitas Kas";

  return activity.description || "Aktivitas";
};

const getActivitySummary = (
  activity: DashboardActivity
) => {
  return (
    activity.display_summary?.trim() ||
    activity.description?.trim() ||
    `${activity.users?.name || "System"} | ${getActivityTitle(
      activity
    )}`
  );
};

const getActivityDotClass = (
  action: string
) => {
  if (
    action.includes("VOID") ||
    action.includes("RETURN") ||
    action.includes("WRITE_OFF")
  ) {
    return "bg-rose-500 group-hover:shadow-[0_0_12px_rgba(244,63,94,0.9)]";
  }

  if (
    action.includes("PURCHASE") ||
    action.includes("SUPPLIER")
  ) {
    return "bg-violet-500 group-hover:shadow-[0_0_12px_rgba(139,92,246,0.9)]";
  }

  if (
    action.includes("CASH") ||
    action.includes("DEBT")
  ) {
    return "bg-amber-500 group-hover:shadow-[0_0_12px_rgba(245,158,11,0.9)]";
  }

  if (
    action.includes("SALE") ||
    action.includes("EXCHANGE")
  ) {
    return "bg-emerald-500 group-hover:shadow-[0_0_12px_rgba(16,185,129,0.9)]";
  }

  if (
    action.includes("PRODUCT") ||
    action.includes("STOCK")
  ) {
    return "bg-[rgb(var(--btp-primary))] group-hover:shadow-[0_0_12px_rgba(6,182,212,0.9)]";
  }

  return "bg-[rgb(var(--btp-primary))] group-hover:shadow-[0_0_12px_rgba(59,130,246,0.9)]";
};

const formatTooltipDate = (date: string) => {
  return new Date(date).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatChartDate = (value: string) => {
  const date = new Date(value);

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
  }).format(date);
};

const getYAxisTicks = (
  data: DashboardCharts["sales_last_7_days"]
) => {
  const maxValue = Math.max(
    ...data.flatMap((item) => [
      Number(item.sales || 0),
      Number(item.gross_profit || 0),
    ]),
    0
  );

  const step = 2000000;

  const maxTick =
    Math.ceil(maxValue / step) * step;

  const ticks = [];

  for (
    let value = 0;
    value <= maxTick;
    value += step
  ) {
    ticks.push(value);
  }

  return ticks;
};

const formatMillionTick = (value: number) => {
  if (value === 0) return "0";

  return `${value / 1000000}jt`;
};

/*
 * Dashboard chart tooltip light mode fix:
 * Tooltip Performa Penjualan tidak memakai hardcoded dark surface.
 * Gunakan class theme-aware agar light/dark mode konsisten.
 */

type ChartTooltipPayload = {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string;
  color?: string;
};

function SalesPerformanceTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ChartTooltipPayload[];
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const uniquePayload = payload.filter(
    (entry, index, self) =>
      self.findIndex((item) => item.dataKey === entry.dataKey) === index
  );

  return (
    <div className="dashboard-chart-tooltip min-w-[220px] rounded-2xl px-4 py-3">
      <p className="dashboard-chart-tooltip-title mb-2 text-xs font-black">
        {formatTooltipDate(String(label || ""))}
      </p>

      <div className="space-y-1.5">
        {uniquePayload.map((entry) => {
          const labelText =
            entry.dataKey === "sales"
              ? "Penjualan"
              : entry.dataKey === "gross_profit"
              ? "Laba Kotor"
              : String(entry.name || entry.dataKey || "-");

          return (
            <div
              key={String(entry.dataKey)}
              className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-xs"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor:
                    entry.dataKey === "sales"
                      ? "#3b82f6"
                      : "#22c55e",
                }}
              />

              <span className="dashboard-chart-tooltip-label">
                {labelText}
              </span>

              <span className="dashboard-chart-tooltip-value number-display font-black">
                {formatRupiah(Number(entry.value || 0))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

return (
  <main className="forma-dashboard dashboard-page-shell btp-page btp-page-scroll bqfo-dashboard space-y-3 overflow-visible">
    <StudioDashboardOverview
      summary={summaryPeriod === dashboardPeriod ? summary : null}
      charts={chartDataPeriod === salesChartPeriod ? cashflowCharts?.sales_last_7_days ?? [] : null}
      transactions={transactionsPeriod === dashboardPeriod ? transactions : null}
      period={dashboardPeriod}
      chartPeriod={salesChartPeriod}
      periods={periodOptions}
      chartPeriods={salesChartPeriodOptions}
      onPeriod={setDashboardPeriod}
      onChartPeriod={setSalesChartPeriod}
      onNavigate={navigate}
      onRefresh={() => { void Promise.all([fetchDashboard(dashboardPeriod), fetchTransactions(dashboardPeriod), fetchCashflowCharts(salesChartPeriod), fetchActivities()]); }}
      isLoading={loading || (summaryPeriod !== dashboardPeriod && summaryFailurePeriod !== dashboardPeriod)}
      summaryError={summaryFailurePeriod === dashboardPeriod}
      chartError={chartFailurePeriod === salesChartPeriod}
      transactionError={transactionsFailurePeriod === dashboardPeriod}
      dateLabel={formatDashboardDate()}
    />
    {summaryPeriod === dashboardPeriod && (
      <details className="studio-dashboard-detail">
        <summary>Detail kinerja, arus kas, stok, dan aktivitas</summary>
    <section className="forma-detail-section">
    <section className="dashboard-hero-header relative z-[10] flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <h2 className="dashboard-page-title text-xl font-bold tracking-tight text-[rgb(var(--btp-text))]">
          Detail kinerja
        </h2>

        <div className="dashboard-page-subtitle mt-1 flex items-center gap-2 text-sm text-[rgb(var(--btp-text-soft))]">
          <span>
            {formatDashboardDate()}
          </span>

          <span className="h-1 w-1 rounded-full bg-[rgb(var(--btp-text-soft))]" />

          <span>
            Diperbarui{" "}
            {getRelativeTime(
              summary?.last_updated
            )}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative z-[120]">
          <button
            type="button"
            onClick={() => setPeriodDropdownOpen((prev) => !prev)}
            className="
              cursor-pointer
              flex
              items-center
              gap-2
              rounded-xl
              border
              border-[rgb(var(--btp-border))]
              bg-[rgb(var(--btp-surface-2)/0.58)]
              px-3
              py-2
              text-xs
              font-semibold
              text-[rgb(var(--btp-text-muted))]
              transition
              hover:bg-[rgb(var(--btp-surface-2)/0.72)]
            "
          >
            <Clock size={14} className="btp-accent-text" />

            <span>{activePeriodLabel}</span>

            <ChevronDown
              size={14}
              className={`text-[rgb(var(--btp-text-soft))] transition ${
                periodDropdownOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {periodDropdownOpen && (
            <div
              className="
                dropdown-animate
                absolute
                right-0
                z-[300]
                mt-2
                w-44
                overflow-hidden
                rounded-xl
                border
                border-[rgb(var(--btp-border))]
                bg-[rgb(var(--btp-card))]
                p-1
                shadow-2xl
              "
            >
              {periodOptions.map((option) => {
                const active = option.value === dashboardPeriod;

                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setDashboardPeriod(option.value);
                      setPeriodDropdownOpen(false);
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                      active
                        ? "btp-active-nav"
                        : "text-[rgb(var(--btp-text-muted))] hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))]"
                    }`}
                  >
                    <span>{option.label}</span>

                    {active && <Check size={13} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate("/cash")}
          className="
            flex
            cursor-pointer
            items-center
            gap-2
            rounded-xl
            border
            border-[rgb(var(--btp-border))]
            bg-[rgb(var(--btp-surface-2)/0.58)]
            px-3
            py-2
            text-xs
            font-semibold
            text-[rgb(var(--btp-text-muted))]
            transition
            hover:bg-[rgb(var(--btp-surface-2)/0.72)]
          "
        >
          <Coins
            size={14}
            className={
              summary?.cash_session_status === "OPEN"
                ? "text-emerald-400"
                : "text-rose-400"
            }
          />

          <span>
            Kas harian
          </span>

          <span
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
              summary?.cash_session_status === "OPEN"
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-rose-500/15 text-rose-400"
            }`}
          >
            {summary?.cash_session_status || "NOT OPEN"}
          </span>
        </button>
      </div>
    </section>


      <div className="forma-metric-grid dashboard-metric-grid">
      <HeroMetric
        label="Profit Setelah THR"
        value={formatRupiah(Number(summary?.profit_after_thr_today || 0))}
        note={`Laba kotor ${formatRupiah(Number(summary?.gross_profit_today || 0))} · THR ${formatRupiah(Number(summary?.thr_expense_today || 0))}`}
        icon={TrendingUp}
        tone="emerald"
        trend={formatTrend(summary?.profit_after_thr_trend)}
        trendStatus={getTrendStatus(summary?.profit_after_thr_trend)}
      />

      <HeroMetric
        label="Pengeluaran"
        value={formatRupiah(Number(summary?.operational_expense_today || 0))}
        note="vs periode sebelumnya"
        icon={Wallet}
        tone="red"
        trend={formatTrend(summary?.expense_trend)}
        trendStatus={getTrendStatus(summary?.expense_trend, true)}
      />

      <HeroMetric
        label="Hutang Customer"
        value={formatRupiah(
          Number(summary?.total_customer_debt || 0)
        )}
        note={`${summary?.active_debt_count || 0} customer aktif`}
        icon={CircleDollarSign}
        tone="amber"
        trend={formatTrend(
          summary?.customer_debt_trend
        )}
        trendStatus={getTrendStatus(
          summary?.customer_debt_trend,
          true
        )}
      />

      <HeroMetric
        label="Saldo THR Customer"
        value={formatRupiah(Number(summary?.thrReserve?.amount || 0))}
        note={`Kas THR ${formatRupiah(Number(summary?.cashThrReserve?.amount || 0))} · Belum didanai ${formatRupiah(Number(summary?.thr_unfunded_amount || 0))}`}
        icon={Coins}
        tone="amber"
        trend="Saat ini"
        trendStatus="neutral"
      />
      </div>
    </section>

    <section className="dashboard-main-grid grid items-stretch gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(260px,0.42fr)_minmax(300px,0.55fr)]">
      <div className="dashboard-card-surface card-surface flex h-full min-h-[380px] min-w-0 flex-col rounded-xl p-4 sm:p-5">
        <div className="mb-4 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
              Performa Penjualan
            </h2>

            <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Grafik: {activeSalesChartPeriodLabel}
            </p>

            <div className="mt-3 flex items-center gap-4 text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-[rgb(var(--btp-text-muted))]">
                <span className="h-2 w-2 rounded-full bg-[rgb(var(--btp-primary))]" />
                Penjualan
              </span>

              <span className="flex items-center gap-1.5 text-[rgb(var(--btp-text-muted))]">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Laba Kotor
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] p-1">
            {salesChartPeriodOptions.map((option) => {
              const active = option.value === salesChartPeriod;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setSalesChartPeriod(option.value)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-[10px] font-black transition ${
                    active
                      ? "btp-active-nav"
                      : "text-[rgb(var(--btp-text-soft))] hover:bg-white/[0.06] hover:text-[rgb(var(--btp-text))]"
                  }`}
                  title={option.label}
                >
                  {option.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative min-h-[280px] w-full min-w-0 flex-1 sm:min-h-[320px] xl:min-h-[300px] 2xl:min-h-[360px]">
          {chartDataPeriod !== salesChartPeriod ? <p role="status">{chartFailurePeriod === salesChartPeriod ? "Grafik gagal dimuat." : "Memuat grafik…"}</p> : <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={cashflowCharts?.sales_last_7_days || []}
              margin={{ top: 20, right: 24, left: 0, bottom: 4 }}
            >
              <defs>
                <linearGradient id="salesAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.42} />
                  <stop offset="45%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.02} />
                </linearGradient>

                <linearGradient id="profitAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22c55e" stopOpacity={0.34} />
                  <stop offset="45%" stopColor="#22c55e" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="#22c55e" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148,163,184,0.10)"
              />

              <XAxis
                dataKey="date"
                tickFormatter={formatChartDate}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "#64748b" }}
                dy={8}
              />

              <YAxis
                width={52}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "#64748b" }}
                tickFormatter={(value) =>
                  formatMillionTick(Number(value))
                }
                ticks={getYAxisTicks(
                  cashflowCharts?.sales_last_7_days || []
                )}
              />

              <Tooltip
                cursor={{
                  stroke: "rgba(148,163,184,0.18)",
                  strokeWidth: 1,
                }}
                content={(props) => (
                  <SalesPerformanceTooltip
                    active={props.active}
                    payload={[...(props.payload || [])] as ChartTooltipPayload[]}
                    label={props.label}
                  />
                )}
              />
              <Area
                key={`sales-area-${chartAnimationKey}`}
                type="monotone"
                dataKey="sales"
                stroke="none"
                fill="url(#salesAreaFill)"
                fillOpacity={1}
                isAnimationActive
                animationBegin={0}
                animationDuration={950}
                animationEasing="ease-out"
                tooltipType="none"
                className="chart-flow-area"
              />

              <Area
                key={`profit-area-${chartAnimationKey}`}
                type="monotone"
                dataKey="gross_profit"
                stroke="none"
                fill="url(#profitAreaFill)"
                fillOpacity={1}
                isAnimationActive
                animationBegin={0}
                animationDuration={950}
                animationEasing="ease-out"
                tooltipType="none"
                className="chart-flow-area"
              />

              <Line
                key={`sales-line-${chartAnimationKey}`}
                type="monotone"
                dataKey="sales"
                stroke="rgb(var(--btp-primary))"
                strokeWidth={3}
                dot={false}
                activeDot={{
                  r: 5,
                  fill: "#3b82f6",
                  stroke: "#ffffff",
                  strokeWidth: 2,
                }}
                isAnimationActive
                animationBegin={0}
                animationDuration={950}
                animationEasing="ease-out"
              />

              <Line
                key={`profit-line-${chartAnimationKey}`}
                type="monotone"
                dataKey="gross_profit"
                stroke="#22c55e"
                strokeWidth={3}
                dot={false}
                activeDot={{
                  r: 5,
                  fill: "#22c55e",
                  stroke: "#ffffff",
                  strokeWidth: 2,
                }}
                isAnimationActive
                animationBegin={0}
                animationDuration={950}
                animationEasing="ease-out"
              />
            </ComposedChart>
          </ResponsiveContainer>}
        </div>
      </div>

      <div className="dashboard-card-surface card-surface h-full rounded-xl p-5">
        <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
          Penjualan by kategori
        </h2>

        <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
          Top 5 kategori dari keseluruhan penjualan
        </p>

        <div className="mt-5 space-y-4">
          {(summary?.sales_by_type || []).length === 0 ? (
            <div className="py-8 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Belum ada penjualan kategori.
            </div>
          ) : (
            (summary?.sales_by_type || []).slice(0, 5).map((item) => (
            <div key={item.label}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-[rgb(var(--btp-text-muted))]">
                  {item.label}
                </span>

                <span className="number-display font-bold text-[rgb(var(--btp-text-muted))]">
                  {item.percent}%
                </span>
              </div>

              <div className="h-3 overflow-hidden rounded-full bg-white/[0.05]">
                <div
                  className="
                    h-full
                    rounded-full
                    bg-gradient-to-r
                    from-blue-500
                    via-sky-500
                    to-cyan-400
                    transition-all
                    duration-1000
                    ease-out
                    origin-left
                    animate-[barGrow_900ms_ease-out_both]
                  "
                  style={{
                    width: `${item.percent}%`,
                    animationDelay: "120ms",
                  }}
                />
              </div>
            </div>
            ))
          )}
        </div>
      </div>

      <div className="dashboard-card-surface card-surface h-full rounded-xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
            Aktivitas Terbaru
          </h2>

          <button
            type="button"
            onClick={() => navigate("/activity-logs")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-white hover:shadow-[0_0_18px_rgba(255,255,255,0.08)]"
          >
            Lihat Semua
            <ExternalLink size={13} />
          </button>
        </div>

        <div className="space-y-4">
          {activities.length === 0 ? (
            <div className="py-8 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Belum ada aktivitas.
            </div>
          ) : (
            activities.slice(0, 5).map((activity) => (
              <button
                key={activity.id}
                type="button"
                onClick={() => {
                  if (activity.route) {
                    navigate(activity.route);
                    return;
                  }

                  if (
                    activity.reference_type === "SALE" &&
                    activity.reference_id
                  ) {
                    navigate(`/sales/${activity.reference_id}`);
                    return;
                  }

                  if (
                    activity.reference_type === "PURCHASE" &&
                    activity.reference_id
                  ) {
                    navigate(`/purchases/${activity.reference_id}`);
                    return;
                  }

                  navigate("/activity-logs");
                }}
                className="
                  group
                  flex
                  w-full
                  gap-3
                  rounded-xl
                  px-3
                  py-2.5
                  text-left
                  transition-all
                  duration-200
                  hover:bg-white/[0.04]
                  hover:shadow-[0_0_18px_rgba(255,255,255,0.05)]
                "
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full transition-all ${getActivityDotClass(
                    activity.action
                  )}`}
                />

                <div className="min-w-0 cursor-pointer flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="truncate text-xs font-bold text-[rgb(var(--btp-text-muted))] transition-colors group-hover:text-white">
                      {getActivityTitle(activity)}
                    </p>

                    <span className="shrink-0 text-[11px] text-[rgb(var(--btp-text-soft))] transition-colors group-hover:text-[rgb(var(--btp-text-muted))]">
                      {getRelativeTime(activity.created_at)}
                    </span>
                  </div>

                  <p
                    title={getActivitySummary(activity)}
                    className="mt-1 line-clamp-2 text-xs font-medium leading-5 text-[rgb(var(--btp-text-soft))] transition-colors group-hover:text-[rgb(var(--btp-text-muted))]"
                  >
                    {getActivitySummary(activity)}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </section>

    <section className="dashboard-bottom-grid grid items-start gap-3 xl:grid-cols-[minmax(260px,0.75fr)_minmax(0,0.95fr)_minmax(260px,0.55fr)]">
      <div className="dashboard-card-surface card-surface rounded-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-amber-400" />
            <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
              Low Stock Alert
            </h2>
          </div>

          <button
            type="button"
            onClick={() => navigate("/products")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-white hover:shadow-[0_0_18px_rgba(255,255,255,0.08)]"
          >
            Lihat Semua
            <ExternalLink size={13} />
          </button>
        </div>

        <div className="grid grid-cols-[1fr_90px] border-b border-white/10 px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">
          <span>Product</span>
          <span className="text-right">Stock</span>
        </div>

        <div className="divide-y divide-white/10">
          {(summary?.low_stock_items || []).length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Tidak ada stok menipis.
            </div>
          ) : (
            (summary?.low_stock_items || []).slice(0, 5).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate("/products")}
                className="grid cursor-pointer w-full grid-cols-[1fr_90px] items-center px-5 py-4 text-left transition hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[rgb(var(--btp-text))]">
                    {item.name}
                  </p>
                  <p className="mt-1 truncate text-xs text-[rgb(var(--btp-text-soft))]">
                    {item.sku || "-"}
                  </p>
                </div>

                <div className="text-right">
                  <p className="number-display text-sm font-bold text-red-400">
                    {Number(item.stock || 0)}
                  </p>
                  <p className="mt-1 text-[11px] text-[rgb(var(--btp-text-soft))]">
                    /Min Stock {Number(item.min_stock || 0)}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="dashboard-card-surface card-surface flex h-[450px] min-h-0 flex-col rounded-xl overflow-hidden">
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
            Transaksi Terbaru
          </h2>

          <button
            type="button"
            onClick={() => navigate("/sales")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-white hover:shadow-[0_0_18px_rgba(255,255,255,0.08)]"
          >
            Lihat Semua
            <ExternalLink size={13} />
          </button>
        </div>

        <div className="dashboard-recent-transaction-scroll min-h-0 flex-1 divide-y divide-white/10 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
          {transactionsPeriod !== dashboardPeriod ? (
            <p className="px-5 py-8" role="status">{transactionsFailurePeriod === dashboardPeriod ? "Transaksi gagal dimuat." : "Memuat transaksi…"}</p>
          ) : paginatedTransactions.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Belum ada transaksi terbaru.
            </div>
          ) : (
            paginatedTransactions.map((trx) => {
              const isPaid = Number(trx.remaining_amount || 0) <= 0;

              return (
                <button
                  key={trx.id}
                  type="button"
                  onClick={() => navigate(`/sales/${trx.id}`)}
                  className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left transition hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="number-display truncate text-sm font-black btp-accent-text">
                        {trx.invoice_number}
                      </p>

                      <span
                        className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-black ${
                          isPaid
                            ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                            : "border border-amber-500/40 bg-amber-500/10 text-amber-400"
                        }`}
                      >
                        {isPaid ? "Paid" : "Debt"}
                      </span>
                    </div>

                    <p className="mt-1 truncate text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                      {trx.customer || "Umum"} · {trx.payment_method || "CASH"}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="number-display text-sm font-black text-[rgb(var(--btp-text))]">
                      {formatRupiah(Number(trx.total || 0))}
                    </p>

                    {Number(trx.remaining_amount || 0) > 0 && (
                      <p className="number-display mt-1 text-[10px] font-bold text-amber-400">
                        Sisa {formatRupiah(Number(trx.remaining_amount || 0))}
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="dashboard-card-surface card-surface rounded-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">
            Hutang Jatuh Tempo Segera
          </h2>

          <button
            type="button"
            onClick={() => navigate("/customer-debts")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[rgb(var(--btp-text-muted))] transition hover:bg-white/[0.06] hover:text-white hover:shadow-[0_0_18px_rgba(255,255,255,0.08)]"
          >
            Lihat
            <ExternalLink size={13} />
          </button>
        </div>

        <div className="divide-y divide-white/10">
          {(summary?.debt_due_soon_items || []).length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[rgb(var(--btp-text-soft))]">
              Tidak ada nota jatuh tempo.
            </div>
          ) : (
            (summary?.debt_due_soon_items || []).slice(0, 5).map((item) => {
              const dueLabel = getDueLabel(item.due_date);

              const dueColor =
                dueLabel === "Overdue"
                  ? "text-red-400"
                  : dueLabel === "Today"
                  ? "text-red-400"
                  : dueLabel === "Tomorrow"
                  ? "text-amber-400"
                  : "text-[rgb(var(--btp-text-soft))]";

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/sales/${item.id}`)}
                  className="flex cursor-pointer w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[rgb(var(--btp-text))]">
                        {item.customer_name}
                      </p>

                      {(dueLabel === "Overdue" || dueLabel === "Today") && (
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                      )}
                    </div>

                    <p className={`mt-1 text-xs font-medium ${dueColor}`}>
                      {dueLabel}
                    </p>
                  </div>

                  <p className="number-display shrink-0 text-sm font-bold text-amber-400">
                    {formatRupiah(Number(item.remaining_amount || 0))}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
      </details>
    )}
  </main>
  );
}