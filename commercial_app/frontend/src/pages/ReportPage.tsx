import "./studio-final.css";
import StudioSectionNav from "../components/StudioSectionNav";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import api from "../api/api";
import "./report-focus.css";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building2,
  CircleDollarSign,
  Coins,
  Download,
  Package,
  RefreshCcw,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  WalletCards,
} from "lucide-react";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";


import { DayPicker } from "react-day-picker";
import type { DateRange } from "react-day-picker";
import "react-day-picker/dist/style.css";

type ActiveTab = "Revenue" | "Products" | "Position" | "Expenses";
type ProductSort = "profit" | "revenue" | "qty";

type TrendRow = {
  date: string;
  label: string;
  revenue: number;
  gross_profit: number;
  thr_expense: number;
  profit_after_thr: number;
  expense: number;
  net_profit: number;
};

type ReportTrendTooltipPayload = {
  dataKey?: string | number;
  value?: number | string | null;
  name?: string | number;
  color?: string;
  payload?: TrendRow;
};

type ProductPerformanceRow = {
  product_id: number;
  product_name: string;
  sku: string;
  qty: number;
  revenue: number;
  hpp: number;
  gross_profit: number;
  average_price: number;
  margin_percent: number;
};

type ExpenseBreakdownRow = {
  category: string;
  label: string;
  amount: number;
};

type ExpenseDetailRow = {
  id: number;
  source: string;
  source_label?: string | null;
  date: string;
  category: string;
  category_label: string;
  description: string;
  amount: number;
  payment_method: string;
  reference_type?: string | null;
  reference_id?: number | null;
  product_name?: string | null;
  product_sku?: string | null;
  qty?: number | null;
  unit?: string | null;
  notes?: string | null;
};

type BusinessOverviewResponse = {
  period: string;
  range: {
    start_date: string;
    end_date: string;
  };
  summary: {
    transaction_count: number;
    revenue_paid: number;
    revenue_all: number;
    hpp_paid: number;
    hpp_all: number;
    gross_profit: number;
    gross_profit_all: number;
    thr_expense: number;
    thr_expense_all: number;
    profit_after_thr: number;
    profit_after_thr_all: number;
    expense: number;
    net_profit: number;
    average_transaction: number;
    is_profit_positive: boolean;
  };
  comparison?: {
    previous_range: {
      start_date: string;
      end_date: string;
    };
    current: {
      revenue_paid: number;
      gross_profit: number;
      thr_expense: number;
      profit_after_thr: number;
      net_profit: number;
    };
    previous: {
      revenue_paid: number;
      gross_profit: number;
      thr_expense: number;
      profit_after_thr: number;
      net_profit: number;
    };
    revenue_percent: number | null;
    gross_profit_percent: number | null;
    profit_after_thr_percent: number | null;
    net_profit_percent: number | null;
  };
  position_as_of?: string;
  business_position: {
    cash_drawer: number;
    cash_storage: number;
    business_bank: number;
    stock_value: number;
    customer_debt: number;
    supplier_debt: number;
    net_business_value: number;
    is_business_value_positive: boolean;
  };
  trends: TrendRow[];
  expense_breakdown: ExpenseBreakdownRow[];
  product_performance: {
    top_by_profit: ProductPerformanceRow[];
    top_by_revenue: ProductPerformanceRow[];
    top_by_qty: ProductPerformanceRow[];
  };
  recent_expenses: ExpenseDetailRow[];
  expense_count?: number;
  expense_details?: ExpenseDetailRow[];
};

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY?: number;
  };
};


const periodOptions = [
  { label: "Bulan Ini", value: "monthly" },
  { label: "3M", value: "3months" },
  { label: "6M", value: "6months" },
  { label: "1Y", value: "1year" },
  { label: "YTD", value: "ytd" },
  { label: "Tahunan", value: "calendar_year" },
];

const tabs: ActiveTab[] = [
  "Revenue",
  "Products",
  "Position",
  "Expenses",
];

const seriesColors = {
  revenue: "hsl(217 91% 50%)",
  hpp: "hsl(348 83% 50%)",
  profit: "hsl(156 72% 34%)",
  expense: "hsl(38 95% 55%)",
  net: "hsl(199 89% 48%)",
  cash: "hsl(217 91% 60%)",
  stock: "hsl(142 71% 45%)",
  debt: "hsl(38 95% 55%)",
};

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}
function formatRupiahFlexible(value: number | string | null | undefined) {
  const number = Number(value || 0);
  const hasDecimal = Math.abs(number - Math.round(number)) > 0.0001;

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: hasDecimal ? 2 : 0,
  }).format(number);
}

function formatCompact(value: number | string | null | undefined) {
  const number = Number(value || 0);

  if (Math.abs(number) >= 1_000_000_000) {
    return `${(number / 1_000_000_000).toFixed(1)} M`;
  }

  if (Math.abs(number) >= 1_000_000) {
    return `${(number / 1_000_000).toFixed(1)} jt`;
  }

  if (Math.abs(number) >= 1_000) {
    return `${(number / 1_000).toFixed(0)} rb`;
  }

  return String(Math.round(number));
}

function calculateChangePercent(
  currentValue: number | string | null | undefined,
  previousValue: number | string | null | undefined,
) {
  const current = Number(currentValue || 0);
  const previous = Number(previousValue || 0);

  if (!Number.isFinite(current) || !Number.isFinite(previous)) {
    return null;
  }

  if (Math.abs(previous) < 1) {
    return null;
  }

  const percent = ((current - previous) / Math.abs(previous)) * 100;

  if (!Number.isFinite(percent)) {
    return null;
  }

  return Math.max(-999, Math.min(999, percent));
}

function formatPercent(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "";
  }

  return `${Math.abs(value).toLocaleString("id-ID", {
    maximumFractionDigits: 1,
  })}%`;
}

function formatDate(value: string | Date) {
  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateParam(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getPeriodLabel(
  period: string,
  dateRange?: DateRange,
  selectedYear?: number,
) {
  if (period === "calendar_year") {
    const year = selectedYear ?? new Date().getFullYear();
    return `Tahun ${year}${year === new Date().getFullYear() ? " (berjalan)" : ""}`;
  }
  if (period === "custom" && dateRange?.from && dateRange?.to) {
    return `${formatDate(dateRange.from)} - ${formatDate(dateRange.to)}`;
  }

  return (
    periodOptions.find((item) => item.value === period)?.label ||
    period
  );
}

function cardClass(extra = "") {
  return `report-panel rounded-xl border shadow-[0_18px_55px_rgba(0,0,0,0.18)] ${extra}`;
}

function KpiCard({
  label,
  value,
  changePercent,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  changePercent?: number | null;
  icon: ElementType;
  color: string;
}) {
  const hasChange =
    changePercent !== undefined &&
    changePercent !== null &&
    !Number.isNaN(changePercent);
  const positive = Number(changePercent || 0) >= 0;
  const ArrowIcon = positive ? ArrowUpRight : ArrowDownRight;

  return (
    <div
      className={`${cardClass(
        "p-4",
      )} bqfo-report-kpi group flex items-center gap-3 overflow-hidden transition duration-300 hover:-translate-y-0.5 hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]`}
    >
      <div
        className="flex size-10 shrink-0 items-center justify-center rounded-xl transition duration-300 group-hover:scale-105"
        style={{
          background: `${color.replace(")", " / 0.12)")}`,
        }}
      >
        <Icon
          className="size-4"
          style={{
            color,
          }}
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="bqfo-report-kpi-label text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
            {label}
          </p>

          {hasChange && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black shadow-[0_8px_24px_rgba(0,0,0,0.18)] ${
                positive
                  ? "border-[rgb(var(--btp-success-readable-border))] bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                  : "border-rose-400/15 bg-rose-400/[0.08] report-danger-text"
              }`}
            >
              <ArrowIcon className="size-3" />
              {formatPercent(changePercent)}
            </span>
          )}
        </div>

        <span className="bqfo-report-kpi-value mt-1 block text-lg font-black tracking-tight text-[rgb(var(--btp-text))]">
          {value}
        </span>
      </div>
    </div>
  );
}

function CardHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
          {title}
        </h2>

        {subtitle && (
          <p className="mt-0.5 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            {subtitle}
          </p>
        )}
      </div>

      {right}
    </div>
  );
}

function LegendItem({
  color,
  label,
}: {
  color: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className="size-2 rounded-full"
        style={{ background: color }}
      />
      <span className="text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
        {label}
      </span>
    </div>
  );
}

function ReportVisualStyles() {
  return (
    <style>
      {`
        @keyframes btpChartRise {
          from { transform: scaleY(0); opacity: 0.25; }
          to { transform: scaleY(1); opacity: 1; }
        }

        @keyframes btpStrokeDraw {
          from { stroke-dashoffset: 220; opacity: 0.2; }
          to { stroke-dashoffset: 0; opacity: 1; }
        }

        @keyframes btpFadeUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes btpDonutIn {
          from { stroke-dashoffset: 365; opacity: 0; }
          to { opacity: 1; }
        }

        .btp-chart-rise {
          animation: btpChartRise 720ms cubic-bezier(.2,.8,.2,1) both;
          transform-origin: bottom;
        }

        .btp-stroke-draw {
          animation: btpStrokeDraw 900ms cubic-bezier(.2,.8,.2,1) both;
        }

        .btp-fade-up {
          animation: btpFadeUp 520ms cubic-bezier(.2,.8,.2,1) both;
        }

        .btp-donut-in {
          animation: btpDonutIn 850ms cubic-bezier(.2,.8,.2,1) both;
        }

        .report-date-picker {
          --rdp-accent-color: rgb(var(--btp-primary));
          --rdp-background-color: rgb(var(--btp-primary-soft));
          --rdp-accent-background-color: rgb(var(--btp-primary-soft));
          color: rgb(var(--btp-text));
        }

        .report-date-picker .rdp,
        .report-date-picker.rdp {
          margin: 0;
          color: rgb(var(--btp-text));
        }

        .report-date-picker .rdp-months {
          gap: 1rem;
        }

        .report-date-picker .rdp-month_caption,
        .report-date-picker .rdp-caption_label,
        .report-date-picker .rdp-nav_button {
          color: rgb(var(--btp-text));
        }

        .report-date-picker .rdp-weekday,
        .report-date-picker .rdp-head_cell {
          color: rgb(var(--btp-text-soft));
          font-size: 0.72rem;
          font-weight: 900;
        }

        .report-date-picker .rdp-day,
        .report-date-picker .rdp-day_button,
        .report-date-picker .rdp-button {
          color: rgb(var(--btp-text));
          font-weight: 800;
        }

        .report-date-picker .rdp-day_button,
        .report-date-picker .rdp-button {
          border-radius: 9999px;
        }

        .report-date-picker .rdp-day:hover,
        .report-date-picker .rdp-day_button:hover,
        .report-date-picker .rdp-button:hover {
          background: rgb(var(--btp-surface-2) / 0.70);
          color: rgb(var(--btp-text));
        }

        .report-date-picker .rdp-day_outside,
        .report-date-picker .rdp-outside,
        .report-date-picker .rdp-day_disabled,
        .report-date-picker .rdp-disabled {
          color: rgb(var(--btp-text-soft) / 0.38);
          opacity: 1;
        }

        .report-date-picker .rdp-day_selected,
        .report-date-picker .rdp-selected .rdp-day_button,
        .report-date-picker .rdp-selected .rdp-button,
        .report-date-picker .rdp-range_start .rdp-day_button,
        .report-date-picker .rdp-range_end .rdp-day_button,
        .report-date-picker .rdp-day_range_start,
        .report-date-picker .rdp-day_range_end {
          background: rgb(var(--btp-primary)) !important;
          color: rgb(var(--btp-primary-foreground)) !important;
          font-weight: 950;
        }

        .report-date-picker .rdp-range_middle,
        .report-date-picker .rdp-day_range_middle {
          background: rgb(var(--btp-primary) / 0.18) !important;
          color: rgb(var(--btp-text)) !important;
          font-weight: 900;
        }

        .report-date-picker .rdp-range_middle .rdp-day_button,
        .report-date-picker .rdp-day_range_middle .rdp-button,
        .report-date-picker .rdp-day_range_middle .rdp-day_button {
          background: transparent !important;
          color: rgb(var(--btp-text)) !important;
        }

        .report-date-picker .rdp-today:not(.rdp-selected) .rdp-day_button,
        .report-date-picker .rdp-day_today:not(.rdp-day_selected) {
          color: rgb(var(--btp-primary)) !important;
          box-shadow: inset 0 0 0 1px rgb(var(--btp-primary-border));
        }

        .report-date-picker .rdp-day_range_middle.rdp-day_outside,
        .report-date-picker .rdp-range_middle.rdp-outside {
          background: rgb(var(--btp-primary) / 0.10) !important;
          color: rgb(var(--btp-text-soft)) !important;
        }

        .report-date-picker-compact {
          --rdp-day-width: 2rem;
          --rdp-day-height: 2rem;
          --rdp-day_button-width: 1.95rem;
          --rdp-day_button-height: 1.95rem;
          --rdp-cell-size: 2rem;
          font-size: 0.8rem;
        }

        .report-date-picker-compact .rdp-months {
          width: max-content;
          max-width: 100%;
          justify-content: flex-start;
          gap: 0.7rem;
        }

        .report-date-picker-compact .rdp-month {
          width: max-content;
          min-width: 14.35rem;
        }

        .report-date-picker-compact .rdp-month_caption,
        .report-date-picker-compact .rdp-caption {
          min-height: 2rem;
          padding: 0.15rem 0.25rem 0.35rem;
        }

        .report-date-picker-compact .rdp-caption_label {
          font-size: 0.88rem;
          font-weight: 950;
        }

        .report-date-picker-compact .rdp-nav_button {
          width: 1.8rem;
          height: 1.8rem;
          border-radius: 0.75rem;
          background: rgb(var(--btp-surface-2) / 0.72);
        }

        .report-date-picker-compact .rdp-weekday,
        .report-date-picker-compact .rdp-head_cell {
          height: 1.65rem;
          font-size: 0.66rem;
        }

        .report-date-picker-compact .rdp-day,
        .report-date-picker-compact .rdp-day_button,
        .report-date-picker-compact .rdp-button {
          width: 2rem;
          height: 2rem;
          min-width: 2rem;
          min-height: 2rem;
          font-size: 0.78rem;
        }

        @media (max-width: 640px) {
          .report-date-picker-compact .rdp-months {
            flex-direction: column;
            align-items: center;
          }
        }
      `}
    </style>
  );
}

/*
 * ReportPage tooltip and position readability fix v2:
 * - Custom chart hover tooltips use report-hover-tooltip.
 * - Invalid text color class removed.
 * - Position section danger/muted text is readable in light mode.
 */
function GroupedBarChart({
  rows,
}: {
  rows: TrendRow[];
}) {
  const [hoveredRow, setHoveredRow] = useState<TrendRow | null>(null);
  const chartRows = rows.slice(-8);
  const maxValue = Math.max(
    ...chartRows.flatMap((row) => [
      Number(row.revenue || 0),
      Number(row.revenue || 0) - Number(row.gross_profit || 0),
      Number(row.gross_profit || 0),
    ]),
    1,
  );

  if (chartRows.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-[rgb(var(--btp-border))] text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
        Belum ada data grafik.
      </div>
    );
  }

  return (
    <div className="report-chart-surface relative h-[370px] overflow-hidden rounded-2xl px-4 pb-8 pt-10">
      <div className="pointer-events-none absolute inset-x-4 top-10 h-[205px]">
        {[0, 1, 2, 3].map((line) => (
          <div
            key={line}
            className="absolute left-0 right-0 border-t border-[rgb(var(--btp-border))]"
            style={{ top: `${line * 33.33}%` }}
          />
        ))}
      </div>

      {hoveredRow && (
        <div className="report-hover-tooltip btp-fade-up pointer-events-none absolute right-4 top-4 z-20 min-w-[210px] rounded-2xl p-3">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]">
            {hoveredRow.label}
          </p>
          <div className="mt-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-[rgb(var(--btp-text-muted))]">Revenue</span>
              <span className="font-black text-[rgb(var(--btp-text))]">
                {formatRupiah(hoveredRow.revenue)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-[rgb(var(--btp-text-muted))]">HPP</span>
              <span className="font-black report-danger-text">
                {formatRupiah(
                  Number(hoveredRow.revenue || 0) -
                    Number(hoveredRow.gross_profit || 0),
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-[rgb(var(--btp-text-muted))]">Profit</span>
              <span className="font-black btp-success-readable-text">
                {formatRupiah(hoveredRow.gross_profit)}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="relative z-10 flex h-full items-end gap-2 sm:gap-3">
        {chartRows.map((row, rowIndex) => {
          const revenueValue = Number(row.revenue || 0);
          const hppValue = Math.max(
            revenueValue - Number(row.gross_profit || 0),
            0,
          );
          const profitValue = Number(row.gross_profit || 0);
          const revenueHeight = Math.max(4, (revenueValue / maxValue) * 100);
          const hppHeight = Math.max(4, (hppValue / maxValue) * 100);
          const profitHeight = Math.max(4, (profitValue / maxValue) * 100);
          const isActive = hoveredRow?.date === row.date;

          return (
            <div
              key={row.date}
              onMouseEnter={() => setHoveredRow(row)}
              onMouseLeave={() => setHoveredRow(null)}
              className="group flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-end gap-2"
            >
              <div className="flex h-[205px] w-full items-end justify-center gap-1.5 sm:gap-2">
                {[
                  {
                    value: revenueHeight,
                    color: "var(--report-revenue-bar-gradient)",
                  },
                  {
                    value: hppHeight,
                    color: "var(--report-hpp-bar-gradient)",
                  },
                  {
                    value: profitHeight,
                    color: "var(--report-profit-bar-gradient)",
                  },
                ].map((bar, index) => {
                  const barClass =
                    index === 0
                      ? "report-revenue-bar"
                      : index === 1
                      ? "report-hpp-bar"
                      : "report-profit-bar";

                  return (
                    <div
                      key={`${row.date}-${index}`}
                      className={`btp-chart-rise ${barClass} w-2.5 rounded-t-lg transition duration-300 sm:w-3.5 ${
                        isActive
                          ? "opacity-100 brightness-110"
                          : "opacity-90 group-hover:opacity-100"
                      }`}
                      style={{
                        height: `${bar.value}%`,
                        background: bar.color,
                        animationDelay: `${rowIndex * 70 + index * 45}ms`,
                      }}
                    />
                  );
                })}
              </div>

              <span
                className={`max-w-full truncate text-[10px] font-bold transition ${
                  isActive ? "text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-soft))] group-hover:text-[rgb(var(--btp-text-muted))]"
                }`}
              >
                {row.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NetProfitTrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ReportTrendTooltipPayload[];
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0]?.payload;
  const netProfit = Number(point?.net_profit ?? payload[0]?.value ?? 0);
  const positive = netProfit >= 0;

  return (
    <div className="dashboard-chart-tooltip min-w-[220px] rounded-2xl px-4 py-3">
      <p className="dashboard-chart-tooltip-title mb-2 text-xs font-black">
        {point?.label || label}
      </p>

      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-4">
          <span className="dashboard-chart-tooltip-label">
            Net Profit
          </span>
          <span
            className={`number-display font-black ${
              positive ? "btp-success-readable-text" : "report-danger-text"
            }`}
          >
            {formatRupiah(netProfit)}
          </span>
        </div>

        {point && (
          <>
            <div className="flex items-center justify-between gap-4">
              <span className="dashboard-chart-tooltip-label">
                Revenue
              </span>
              <span className="dashboard-chart-tooltip-value number-display font-black">
                {formatRupiah(point.revenue)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="dashboard-chart-tooltip-label">
                Expense
              </span>
              <span className="number-display font-black report-danger-text">
                {formatRupiah(point.expense)}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/*
 * ReportPage net profit chart redesign v3:
 * Dibuat mengikuti gaya Sales Performance Dashboard:
 * ResponsiveContainer + ComposedChart + Area + Line + custom tooltip.
 */
function NetProfitArea({
  rows,
}: {
  rows: TrendRow[];
}) {
  const chartRows = rows.slice(-10);

  if (chartRows.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-[rgb(var(--btp-border))] text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
        Belum ada data laba bersih.
      </div>
    );
  }

  const hasNegative = chartRows.some((row) => Number(row.net_profit || 0) < 0);

  return (
    <div className="report-netprofit-chart report-chart-surface relative min-h-[280px] overflow-hidden rounded-2xl px-3 pb-3 pt-5 sm:min-h-[320px] sm:px-4">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={chartRows}
          margin={{ top: 18, right: 24, left: 0, bottom: 8 }}
        >
          <defs>
            <linearGradient id="reportNetProfitAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.32} />
              <stop offset="45%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.14} />
              <stop offset="100%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.02} />
            </linearGradient>

            <linearGradient id="reportNetProfitLine" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgb(var(--btp-primary))" stopOpacity={0.96} />
              <stop offset="100%" stopColor="rgb(var(--btp-success-readable))" stopOpacity={0.96} />
            </linearGradient>
          </defs>

          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="rgba(148,163,184,0.14)"
          />

          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748b", fontWeight: 700 }}
            dy={8}
            interval="preserveStartEnd"
          />

          <YAxis
            width={56}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748b", fontWeight: 700 }}
            tickFormatter={(value) => formatCompact(Number(value))}
          />

          {hasNegative && (
            <ReferenceLine
              y={0}
              stroke="rgba(148,163,184,0.28)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}

          <Tooltip
            cursor={{
              stroke: "rgba(148,163,184,0.22)",
              strokeWidth: 1,
            }}
            content={(props) => (
              <NetProfitTrendTooltip
                active={props.active}
                payload={[...(props.payload || [])] as ReportTrendTooltipPayload[]}
                label={props.label}
              />
            )}
          />

          <Area
            type="monotone"
            dataKey="net_profit"
            stroke="none"
            fill="url(#reportNetProfitAreaFill)"
            fillOpacity={1}
            isAnimationActive
            animationBegin={0}
            animationDuration={950}
            animationEasing="ease-out"
            tooltipType="none"
            className="chart-flow-area"
          />

          <Line
            type="monotone"
            dataKey="net_profit"
            name="Net Profit"
            stroke="url(#reportNetProfitLine)"
            strokeWidth={3}
            dot={false}
            activeDot={{
              r: 5,
              fill: "rgb(var(--btp-primary))",
              stroke: "#ffffff",
              strokeWidth: 2,
            }}
            isAnimationActive
            animationBegin={0}
            animationDuration={950}
            animationEasing="ease-out"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function DonutChart({
  items,
}: {
  items: {
    label: string;
    value: number;
    color: string;
  }[];
}) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const total =
    items.reduce((sum, item) => sum + Math.max(0, item.value), 0) || 1;

  const segments = items.map((item, index) => {
    const dash =
      (Math.max(0, item.value) / total) * circumference;

    const dashOffset = items
      .slice(0, index)
      .reduce((sum, previousItem) => {
        return (
          sum +
          (Math.max(0, previousItem.value) / total) *
            circumference
        );
      }, 0);

    return {
      ...item,
      dash,
      dashOffset,
      percentage: (Math.max(0, item.value) / total) * 100,
    };
  });

  const activeSegment =
    segments.find((item) => item.label === hoveredLabel) || null;

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex h-44 w-full items-center justify-center">
        <svg
          viewBox="0 0 160 160"
          className="h-44 w-44 -rotate-90 overflow-visible"
        >
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="transparent"
            className="report-donut-base-ring"
            strokeWidth="18"
          />

          {segments.map((item, index) => {
            const active = hoveredLabel === item.label;
            return (
              <circle
                key={item.label}
                cx="80"
                cy="80"
                r={radius}
                fill="transparent"
                stroke={item.color}
                strokeWidth={active ? 22 : 18}
                strokeLinecap="round"
                strokeDasharray={`${item.dash} ${circumference - item.dash}`}
                strokeDashoffset={-item.dashOffset}
                className="btp-donut-in cursor-pointer transition-all duration-300"
                style={{
                  filter: active
                    ? "drop-shadow(0 0 14px rgba(34,211,238,0.26))"
                    : "none",
                  animationDelay: `${index * 90}ms`,
                }}
                onMouseEnter={() => setHoveredLabel(item.label)}
                onMouseLeave={() => setHoveredLabel(null)}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-text-soft))]">
            {activeSegment ? activeSegment.label : "Total"}
          </p>
          <p className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">
            {formatCompact(activeSegment ? activeSegment.value : total)}
          </p>
          <p className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
            {activeSegment
              ? `${activeSegment.percentage.toLocaleString("id-ID", {
                  maximumFractionDigits: 1,
                })}%`
              : "komposisi"}
          </p>
        </div>
      </div>

      <div className="mt-2 w-full space-y-2">
        {segments.map((item) => {
          const active = hoveredLabel === item.label;
          return (
            <button
              key={item.label}
              type="button"
              onMouseEnter={() => setHoveredLabel(item.label)}
              onMouseLeave={() => setHoveredLabel(null)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2 py-1.5 transition ${
                active ? "bg-[rgb(var(--btp-surface-2)/0.58)]" : "hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    background: item.color,
                  }}
                />
                <span className="truncate text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  {item.label}
                </span>
              </div>

              <div className="text-right">
                <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                  {formatCompact(item.value)}
                </span>
                <span className="block text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
                  {item.percentage.toLocaleString("id-ID", {
                    maximumFractionDigits: 1,
                  })}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProductTable({
  rows,
  sortMode,
}: {
  rows: ProductPerformanceRow[];
  sortMode: ProductSort;
}) {
  const maxRevenue = Math.max(
    ...rows.map((row) => Number(row.revenue || 0)),
    1,
  );

  if (rows.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-[rgb(var(--btp-border))] text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
        Belum ada performa produk pada periode ini.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-[rgb(var(--btp-border))]">
      <table className="w-full min-w-[980px]">
        <thead>
          <tr className="border-b border-[rgb(var(--btp-border))]">
            {[
              "Produk",
              "Terjual",
              "Revenue",
              "HPP",
              "Profit",
              "Margin",
              "Performance",
            ].map((heading, index) => (
              <th
                key={heading}
                className={`px-4 py-3 text-[10px] font-black uppercase tracking-wider text-[rgb(var(--btp-text-soft))] ${
                  index === 0 ? "text-left" : "text-right"
                }`}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((product) => {
            const performance =
              (Number(product.revenue || 0) / maxRevenue) * 100;

            return (
              <tr
                key={`${product.product_id}-${sortMode}`}
                className="border-b border-[rgb(var(--btp-border))] transition last:border-0 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
              >
                <td className="px-4 py-3">
                  <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                    {product.product_name}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {product.sku}
                  </p>
                </td>

                <td className="px-4 py-3 text-right">
                  <span className="text-sm font-black text-[rgb(var(--btp-text))]">
                    {product.qty.toFixed(0)}
                  </span>
                </td>

                <td className="px-4 py-3 text-right">
                  <span className="whitespace-nowrap text-sm font-black text-[rgb(var(--btp-text))]">
                    {formatRupiahFlexible(product.revenue)}
                  </span>
                </td>

                <td className="px-4 py-3 text-right">
                  <span className="whitespace-nowrap text-sm font-black report-danger-text">
                    {formatRupiahFlexible(product.hpp)}
                  </span>
                </td>

                <td className="px-4 py-3 text-right">
                  <span
                    className={`whitespace-nowrap text-sm font-black ${
                      Number(product.gross_profit || 0) >= 0
                        ? "btp-success-readable-text"
                        : "report-danger-text"
                    }`}
                  >
                    {formatRupiahFlexible(product.gross_profit)}
                  </span>
                </td>

                <td className="px-4 py-3 text-right">
                  <span
                    className={`text-xs font-black ${
                      product.margin_percent >= 20
                        ? "btp-success-readable-text"
                        : product.margin_percent >= 10
                        ? "btp-warning-readable-text"
                        : "report-danger-text"
                    }`}
                  >
                    {product.margin_percent.toFixed(1)}%
                  </span>
                </td>

                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <div className="relative h-1.5 w-24 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                      <div
                        className="h-full rounded-full shadow-[0_0_14px_rgba(34,211,238,0.22)] transition-all duration-700"
                        style={{
                          width: `${Math.max(4, performance)}%`,
                          background:
                            "linear-gradient(90deg, rgba(34,211,238,0.95), rgba(59,130,246,0.95), rgba(52,211,153,0.92))",
                        }}
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-white/0 via-white/[0.16] to-white/0 opacity-40" />
                    </div>
                    <span className="w-9 text-right text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                      {performance.toFixed(0)}%
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SmallStat({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: ElementType;
  tone: "cyan" | "emerald" | "rose" | "amber";
}) {
  const colorClass = {
    cyan: "text-[rgb(var(--btp-primary))] bg-[rgb(var(--btp-primary-soft))]",
    emerald: "btp-success-readable-text bg-emerald-400/[0.10]",
    rose: "report-danger-text bg-rose-400/[0.10]",
    amber: "btp-warning-readable-text bg-amber-400/[0.10]",
  }[tone];

  return (
    <div className="report-soft-panel rounded-xl border p-3">
      <div className="flex items-center gap-2">
        <span
          className={`flex size-8 items-center justify-center rounded-lg ${colorClass}`}
        >
          <Icon size={15} />
        </span>

        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
            {label}
          </p>
          <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
            {value}
          </p>
        </div>
      </div>
    </div>
  );
}

/*
 * ReportPage current-month period fix v27:
 * - Default report period opens at Bulan Ini / monthly.
 * - Monthly range starts on day 1 and resets automatically when the month changes.
 * - Period options order stays unchanged.
 *
 * ReportPage manual theme cleanup v1:
 * - Report cards, charts, filters, tables, tabs, PDF/export surfaces use theme-aware classes.
 * - Chart tooltip and Recharts defaults follow light/dark mode.
 * - Page dropdowns stay below MainLayout dropdowns; modal overlays follow global layer.
 */

/*
 * ReportPage revenue hpp profit light contrast fix v10:
 * - Revenue vs HPP vs Profit bar colors use CSS variables.
 * - Light mode uses stronger, clearer gradients.
 * - Business logic unchanged.
 *
 * ReportPage light chart contrast fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function ReportPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("Revenue");
  const [selectedPeriod, setSelectedPeriod] = useState("monthly");
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [dateRange, setDateRange] = useState<DateRange | undefined>();
  const [tempDateRange, setTempDateRange] =
    useState<DateRange | undefined>();
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [productSort, setProductSort] =
    useState<ProductSort>("profit");
  const [loading, setLoading] = useState(true);
  const [report, setReport] =
    useState<BusinessOverviewResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [expenseDetailsCache, setExpenseDetailsCache] = useState<{
    query: string;
    rows: ExpenseDetailRow[];
  } | null>(null);
  const [expenseDetailLoading, setExpenseDetailLoading] = useState(false);
  const [expenseDetailError, setExpenseDetailError] = useState("");
  const [visibleExpenseCount, setVisibleExpenseCount] = useState(40);

  const isCustom = selectedPeriod === "custom";

  const reportQuery = selectedPeriod === "calendar_year"
    ? `period=calendar_year&year=${selectedYear}`
    : isCustom && dateRange?.from && dateRange?.to
      ? `startDate=${formatDateParam(dateRange.from)}&endDate=${formatDateParam(dateRange.to)}`
      : `period=${selectedPeriod}`;

  const fetchReport = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage("");
      setExpenseDetailsCache(null);
      setExpenseDetailError("");
      setVisibleExpenseCount(40);

      const response = await api.get(
        `/reports/business-overview?${reportQuery}`,
      );

      setReport(response.data);
    } catch (error) {
      console.error("Gagal mengambil laporan:", error);
      setErrorMessage("Laporan belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, [reportQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchReport();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchReport]);

  // Histori pengeluaran hanya diminta ketika tab dibuka atau PDF diekspor.
  const expenseDetails = expenseDetailsCache?.query === reportQuery
    ? expenseDetailsCache.rows : null;

  const loadExpenseDetails = useCallback(async (): Promise<ExpenseDetailRow[]> => {
    if (expenseDetailsCache?.query === reportQuery) return expenseDetailsCache.rows;
    setExpenseDetailLoading(true);
    setExpenseDetailError("");
    try {
      const response = await api.get<BusinessOverviewResponse>(
        `/reports/business-overview?${reportQuery}&includeExpenseDetails=1`,
      );
      if (!Array.isArray(response.data.expense_details)) {
        throw new Error("Rincian pengeluaran tidak tersedia pada backend");
      }
      const rows = response.data.expense_details;
      setExpenseDetailsCache({ query: reportQuery, rows });
      return rows;
    } catch (error) {
      console.error("Gagal mengambil rincian pengeluaran", error);
      setExpenseDetailError("Rincian pengeluaran gagal dimuat. Silakan coba lagi.");
      throw error;
    } finally {
      setExpenseDetailLoading(false);
    }
  }, [expenseDetailsCache, reportQuery]);

  useEffect(() => {
    if (activeTab !== "Expenses" || !report || expenseDetails || expenseDetailLoading || expenseDetailError) return;
    // Jalankan fetch asinkron, bukan setState sinkron di effect React.
    void Promise.resolve().then(() => loadExpenseDetails()).catch(() => undefined);
  }, [activeTab, report, expenseDetails, expenseDetailLoading, expenseDetailError, loadExpenseDetails]);

  const periodLabel = getPeriodLabel(
    selectedPeriod,
    dateRange,
    selectedYear,
  );

  const trendChange = useMemo(() => {
    if (report?.comparison) {
      return {
        revenue: report.comparison.revenue_percent,
        grossProfit: report.comparison.gross_profit_percent,
        profitAfterThr: report.comparison.profit_after_thr_percent,
        netProfit: report.comparison.net_profit_percent,
      };
    }

    const rows = (report?.trends || []).filter(
      (row) =>
        Number(row.revenue || 0) !== 0 ||
        Number(row.gross_profit || 0) !== 0 ||
        Number(row.profit_after_thr || 0) !== 0 ||
        Number(row.net_profit || 0) !== 0 ||
        Number(row.expense || 0) !== 0,
    );

    if (rows.length < 2) {
      return {
        revenue: null,
        grossProfit: null,
        profitAfterThr: null,
        netProfit: null,
      };
    }

    const middleIndex = Math.floor(rows.length / 2);
    const previousRows = rows.slice(0, middleIndex);
    const currentRows = rows.slice(middleIndex);

    const sumRows = (
      sourceRows: TrendRow[],
      key: "revenue" | "gross_profit" | "profit_after_thr" | "net_profit",
    ) =>
      sourceRows.reduce(
        (sum, row) => sum + Number(row[key] || 0),
        0,
      );

    return {
      revenue: calculateChangePercent(
        sumRows(currentRows, "revenue"),
        sumRows(previousRows, "revenue"),
      ),
      grossProfit: calculateChangePercent(
        sumRows(currentRows, "gross_profit"),
        sumRows(previousRows, "gross_profit"),
      ),
      profitAfterThr: calculateChangePercent(
        sumRows(currentRows, "profit_after_thr"),
        sumRows(previousRows, "profit_after_thr"),
      ),
      netProfit: calculateChangePercent(
        sumRows(currentRows, "net_profit"),
        sumRows(previousRows, "net_profit"),
      ),
    };
  }, [report]);

  const selectedProducts = useMemo(() => {
    if (!report) return [];

    if (productSort === "revenue") {
      return report.product_performance.top_by_revenue;
    }

    if (productSort === "qty") {
      return report.product_performance.top_by_qty;
    }

    return report.product_performance.top_by_profit;
  }, [productSort, report]);

  const businessComposition = report
    ? [
        {
          label: "Kas",
          value:
            Number(report.business_position.cash_drawer || 0) +
            Number(report.business_position.cash_storage || 0),
          color: "hsl(217 91% 60%)",
        },
        {
          label: "Rekening",
          value: Number(report.business_position.business_bank || 0),
          color: "hsl(199 89% 48%)",
        },
        {
          label: "Stok",
          value: Number(report.business_position.stock_value || 0),
          color: "hsl(142 71% 45%)",
        },
        {
          label: "Piutang",
          value: Number(report.business_position.customer_debt || 0),
          color: "hsl(38 95% 55%)",
        },
      ]
    : [];

  const positionAssets = report
    ? [
        {
          label: "Kas Laci",
          value: Number(report.business_position.cash_drawer || 0),
          icon: Banknote,
          gradient:
            "linear-gradient(90deg, rgba(34,211,238,0.95), rgba(59,130,246,0.86))",
          iconClass: "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
        },
        {
          label: "Kas Simpanan",
          value: Number(report.business_position.cash_storage || 0),
          icon: WalletCards,
          gradient:
            "linear-gradient(90deg, rgba(59,130,246,0.95), rgba(99,102,241,0.86))",
          iconClass: "bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]",
        },
        {
          label: "Rekening Usaha",
          value: Number(report.business_position.business_bank || 0),
          icon: Building2,
          gradient:
            "linear-gradient(90deg, rgba(14,165,233,0.95), rgba(34,211,238,0.86))",
          iconClass: "bg-sky-400/[0.10] text-sky-300",
        },
        {
          label: "Nilai Stok",
          value: Number(report.business_position.stock_value || 0),
          icon: Package,
          gradient:
            "linear-gradient(90deg, rgba(16,185,129,0.95), rgba(52,211,153,0.78))",
          iconClass: "bg-emerald-400/[0.10] btp-success-readable-text",
        },
        {
          label: "Piutang Customer",
          value: Number(report.business_position.customer_debt || 0),
          icon: ArrowUpRight,
          gradient:
            "linear-gradient(90deg, rgba(251,191,36,0.95), rgba(245,158,11,0.80))",
          iconClass: "bg-amber-400/[0.10] btp-warning-readable-text",
        },
      ]
    : [];

  const cashPositionItems = report
    ? [
        {
          label: "Kas Laci",
          value: Number(report.business_position.cash_drawer || 0),
          caption: "Uang fisik di laci",
          icon: Banknote,
          tone: "cyan" as const,
        },
        {
          label: "Kas Simpanan",
          value: Number(report.business_position.cash_storage || 0),
          caption: "Dana usaha tersimpan",
          icon: WalletCards,
          tone: "emerald" as const,
        },
        {
          label: "Rekening Usaha",
          value: Number(report.business_position.business_bank || 0),
          caption: "Saldo bank / QRIS / transfer",
          icon: Building2,
          tone: "amber" as const,
        },
      ]
    : [];

  const totalPositionAssets = positionAssets.reduce(
    (sum, item) => sum + Math.max(Number(item.value || 0), 0),
    0,
  );
  const supplierDebtValue = Math.max(
    Number(report?.business_position.supplier_debt || 0),
    0,
  );
  const netBusinessValue = Number(
    report?.business_position.net_business_value || 0,
  );
  const assetDebtCoverage =
    supplierDebtValue > 0
      ? Math.min((totalPositionAssets / supplierDebtValue) * 100, 100)
      : 100;
  const liabilityRatio =
    totalPositionAssets > 0
      ? Math.min((supplierDebtValue / totalPositionAssets) * 100, 100)
      : 0;

  const handleExportPdf = async () => {
    if (!report) return;

    // PDF harus lengkap; jangan diam-diam mengekspor 12 baris ringkasan.
    let pdfExpenseDetails: ExpenseDetailRow[];
    try {
      pdfExpenseDetails = expenseDetails || await loadExpenseDetails();
    } catch {
      setExpenseDetailError("Ekspor PDF dibatalkan karena rincian pengeluaran gagal dimuat.");
      return;
    }
    const reportExpenses = pdfExpenseDetails;

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
    });

    doc.setProperties({
      title: `Bubiq Business Report - ${periodLabel}`,
      subject: "Professional Business Report",
      author: "Bubiq POS",
      creator: "Bubiq POS",
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 14;

    type PdfColor = [number, number, number];

    const colors = {
      ink: [15, 23, 42] as PdfColor,
      ink2: [30, 41, 59] as PdfColor,
      muted: [100, 116, 139] as PdfColor,
      softText: [148, 163, 184] as PdfColor,
      line: [226, 232, 240] as PdfColor,
      page: [248, 250, 252] as PdfColor,
      white: [255, 255, 255] as PdfColor,
      violet: [124, 58, 237] as PdfColor,
      violetDark: [88, 28, 135] as PdfColor,
      violetSoft: [245, 243, 255] as PdfColor,
      blue: [37, 99, 235] as PdfColor,
      blueSoft: [239, 246, 255] as PdfColor,
      cyan: [8, 145, 178] as PdfColor,
      cyanSoft: [236, 254, 255] as PdfColor,
      emerald: [5, 150, 105] as PdfColor,
      emeraldSoft: [236, 253, 245] as PdfColor,
      amber: [217, 119, 6] as PdfColor,
      amberSoft: [255, 251, 235] as PdfColor,
      rose: [225, 29, 72] as PdfColor,
      roseSoft: [255, 241, 242] as PdfColor,
    };

    const setFill = (color: PdfColor) => {
      doc.setFillColor(color[0], color[1], color[2]);
    };

    const setDraw = (color: PdfColor) => {
      doc.setDrawColor(color[0], color[1], color[2]);
    };

    const setText = (color: PdfColor) => {
      doc.setTextColor(color[0], color[1], color[2]);
    };

    const money = (value: number | string | null | undefined) =>
      formatRupiah(value).replace(/\u00A0/g, " ");

    const numberText = (value: number | string | null | undefined) =>
      Number(value || 0).toLocaleString("id-ID", {
        maximumFractionDigits: 0,
      });

    const signedPercent = (value: number | null | undefined) => {
      if (value === null || value === undefined || Number.isNaN(value)) {
        return "Belum ada pembanding";
      }

      const prefix = value > 0 ? "+" : value < 0 ? "-" : "";
      return `${prefix}${Math.abs(value).toLocaleString("id-ID", {
        maximumFractionDigits: 1,
      })}% vs periode sebelumnya`;
    };

    const fitText = (
      value: string,
      x: number,
      y: number,
      maxWidth: number,
      options?: {
        maxFontSize?: number;
        minFontSize?: number;
        align?: "left" | "center" | "right";
      },
    ) => {
      const maxFontSize = options?.maxFontSize ?? 11;
      const minFontSize = options?.minFontSize ?? 6.8;
      let fontSize = maxFontSize;

      doc.setFontSize(fontSize);

      while (doc.getTextWidth(value) > maxWidth && fontSize > minFontSize) {
        fontSize -= 0.25;
        doc.setFontSize(fontSize);
      }

      doc.text(value, x, y, {
        align: options?.align || "left",
      });
    };

    const drawBackground = () => {
      setFill(colors.page);
      doc.rect(0, 0, pageWidth, pageHeight, "F");

      setFill(colors.violetSoft);
      doc.circle(pageWidth - 18, 12, 38, "F");

      setFill(colors.cyanSoft);
      doc.circle(5, pageHeight - 5, 30, "F");
    };

    const drawTopBar = (title: string, subtitle: string) => {
      setFill(colors.ink);
      doc.roundedRect(margin, 10, pageWidth - margin * 2, 22, 4, 4, "F");

      setFill(colors.violet);
      doc.roundedRect(margin + 5, 15, 12, 12, 3, 3, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      setText(colors.white);
      doc.text("B", margin + 11, 23, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12.5);
      setText(colors.white);
      doc.text(title, margin + 22, 19.2);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      setText(colors.line);
      doc.text(subtitle, margin + 22, 25);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      setText(colors.softText);
      doc.text(`Periode: ${periodLabel}`, pageWidth - margin - 6, 19.2, {
        align: "right",
      });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.text(
        `Dicetak: ${new Date().toLocaleString("id-ID")}`,
        pageWidth - margin - 6,
        25,
        { align: "right" },
      );
    };

    const drawSectionTitle = (
      title: string,
      subtitle: string,
      x: number,
      y: number,
    ) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      setText(colors.ink);
      doc.text(title, x, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.3);
      setText(colors.muted);
      doc.text(subtitle, x, y + 4.3);
    };

    const drawPanel = (
      x: number,
      y: number,
      w: number,
      h: number,
      fill: PdfColor = colors.white,
    ) => {
      setFill(fill);
      setDraw(colors.line);
      doc.setLineWidth(0.22);
      doc.roundedRect(x, y, w, h, 4, 4, "FD");
    };

    const drawMetricCard = ({
      x,
      y,
      w,
      h,
      label,
      value,
      note,
      accent,
      soft,
      status,
    }: {
      x: number;
      y: number;
      w: number;
      h: number;
      label: string;
      value: string;
      note?: string;
      accent: PdfColor;
      soft: PdfColor;
      status?: "positive" | "negative" | "neutral";
    }) => {
      drawPanel(x, y, w, h);

      setFill(soft);
      doc.roundedRect(x + 4, y + 4, 11, 11, 3, 3, "F");

      setFill(accent);
      doc.circle(x + 9.5, y + 9.5, 2.4, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.7);
      setText(colors.muted);
      doc.text(label.toUpperCase(), x + 18, y + 8.5);

      doc.setFont("helvetica", "bold");
      setText(colors.ink);
      fitText(value, x + 4, y + 23, w - 8, {
        maxFontSize: 12.4,
        minFontSize: 7,
      });

      setDraw(colors.line);
      doc.setLineWidth(0.15);
      doc.line(x + 4, y + h - 10, x + w - 4, y + h - 10);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);

      if (status === "positive") {
        setText(colors.emerald);
      } else if (status === "negative") {
        setText(colors.rose);
      } else {
        setText(colors.muted);
      }

      doc.text(note || "Ringkasan periode aktif", x + 4, y + h - 4.2);
    };

    const drawFlowCard = (
      x: number,
      y: number,
      w: number,
      label: string,
      value: string,
      accent: PdfColor,
      soft: PdfColor,
    ) => {
      drawPanel(x, y, w, 25);

      setFill(soft);
      doc.roundedRect(x + 3.5, y + 3.5, w - 7, 6.5, 2, 2, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      setText(accent);
      doc.text(label.toUpperCase(), x + 5, y + 8.2);

      doc.setFont("helvetica", "bold");
      setText(colors.ink);
      fitText(value, x + 5, y + 19.5, w - 10, {
        maxFontSize: 9.8,
        minFontSize: 6.3,
      });
    };

    const drawProgressRow = ({
      x,
      y,
      w,
      label,
      value,
      percent,
      color,
    }: {
      x: number;
      y: number;
      w: number;
      label: string;
      value: string;
      percent: number;
      color: PdfColor;
    }) => {
      const safePercent = Math.max(0, Math.min(100, percent));

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.4);
      setText(colors.ink);
      doc.text(label, x, y);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      setText(colors.ink2);
      doc.text(value, x + w, y, { align: "right" });

      setFill(colors.line);
      doc.roundedRect(x, y + 3.5, w, 3.2, 1.6, 1.6, "F");

      setFill(color);
      doc.roundedRect(
        x,
        y + 3.5,
        Math.max(2.5, (w * safePercent) / 100),
        3.2,
        1.6,
        1.6,
        "F",
      );
    };

    const addContentPage = (title: string, subtitle: string) => {
      doc.addPage("a4", "landscape");
      drawBackground();
      drawTopBar(title, subtitle);
    };

    const comparison = report.comparison;

    drawBackground();

    setFill(colors.ink);
    doc.rect(0, 0, pageWidth, 60, "F");

    setFill(colors.violetDark);
    doc.triangle(pageWidth - 82, 0, pageWidth, 0, pageWidth, 60, "F");

    setFill(colors.violet);
    doc.roundedRect(margin, 17, 18, 18, 5, 5, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    setText(colors.white);
    doc.text("B", margin + 9, 28.3, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    setText(colors.softText);
    doc.text("BUBIQ POS • BINTANG TEKNIK POMPA", margin + 25, 18.5);

    doc.setFontSize(22);
    setText(colors.white);
    doc.text("Professional Business Report", margin + 25, 31);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    setText(colors.line);
    doc.text(
      `Laporan periode ${periodLabel} (posisi usaha: saldo terkini)`,
      margin + 25,
      39.5,
    );

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    setText(colors.white);
    doc.text("REPORT PERIOD", pageWidth - margin, 20, { align: "right" });

    doc.setFontSize(16);
    doc.text(periodLabel, pageWidth - margin, 31.5, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    setText(colors.line);
    doc.text(
      new Date().toLocaleString("id-ID"),
      pageWidth - margin,
      39.5,
      { align: "right" },
    );

    drawSectionTitle(
      "Executive Summary",
      "Ringkasan performa utama yang mudah dibaca owner.",
      margin,
      74,
    );

    const metricY = 84;
    const metricGap = 5;
    const metricW = (pageWidth - margin * 2 - metricGap * 3) / 4;

    drawMetricCard({
      x: margin,
      y: metricY,
      w: metricW,
      h: 35,
      label: "Revenue Paid",
      value: money(report.summary.revenue_paid),
      note: signedPercent(comparison?.revenue_percent),
      accent: colors.blue,
      soft: colors.blueSoft,
      status:
        (comparison?.revenue_percent || 0) >= 0 ? "positive" : "negative",
    });

    drawMetricCard({
      x: margin + (metricW + metricGap),
      y: metricY,
      w: metricW,
      h: 35,
      label: "Profit After THR",
      value: money(report.summary.profit_after_thr),
      note: signedPercent(comparison?.profit_after_thr_percent),
      accent: colors.emerald,
      soft: colors.emeraldSoft,
      status:
        (comparison?.profit_after_thr_percent || 0) >= 0
          ? "positive"
          : "negative",
    });

    drawMetricCard({
      x: margin + (metricW + metricGap) * 2,
      y: metricY,
      w: metricW,
      h: 35,
      label: "Net Profit",
      value: money(report.summary.net_profit),
      note: Number(report.summary.net_profit || 0) >= 0 ? "Usaha profit" : "Usaha rugi",
      accent:
        Number(report.summary.net_profit || 0) >= 0
          ? colors.emerald
          : colors.rose,
      soft:
        Number(report.summary.net_profit || 0) >= 0
          ? colors.emeraldSoft
          : colors.roseSoft,
      status:
        Number(report.summary.net_profit || 0) >= 0
          ? "positive"
          : "negative",
    });

    drawMetricCard({
      x: margin + (metricW + metricGap) * 3,
      y: metricY,
      w: metricW,
      h: 35,
      label: "Business Value",
      value: money(report.business_position.net_business_value),
      note: "Aset dikurangi hutang supplier",
      accent: colors.violet,
      soft: colors.violetSoft,
      status:
        Number(report.business_position.net_business_value || 0) >= 0
          ? "positive"
          : "negative",
    });

    drawSectionTitle(
      "Profit Bridge",
      "Alur sederhana dari omzet sampai laba bersih.",
      margin,
      135,
    );

    const bridgeY = 146;
    const bridgeGap = 5;
    const bridgeW = (pageWidth - margin * 2 - bridgeGap * 6) / 7;

    const bridgeItems = [
      {
        label: "Revenue",
        value: report.summary.revenue_paid,
        accent: colors.blue,
        soft: colors.blueSoft,
      },
      {
        label: "HPP",
        value: report.summary.hpp_paid,
        accent: colors.rose,
        soft: colors.roseSoft,
      },
      {
        label: "Gross Profit",
        value: report.summary.gross_profit,
        accent: colors.emerald,
        soft: colors.emeraldSoft,
      },
      {
        label: "THR",
        value: report.summary.thr_expense,
        accent: colors.amber,
        soft: colors.amberSoft,
      },
      {
        label: "After THR",
        value: report.summary.profit_after_thr,
        accent: colors.emerald,
        soft: colors.emeraldSoft,
      },
      {
        label: "Expense",
        value: report.summary.expense,
        accent: colors.amber,
        soft: colors.amberSoft,
      },
      {
        label: "Net Profit",
        value: report.summary.net_profit,
        accent:
          Number(report.summary.net_profit || 0) >= 0
            ? colors.emerald
            : colors.rose,
        soft:
          Number(report.summary.net_profit || 0) >= 0
            ? colors.emeraldSoft
            : colors.roseSoft,
      },
    ];

    bridgeItems.forEach((item, index) => {
      const x = margin + index * (bridgeW + bridgeGap);

      drawFlowCard(
        x,
        bridgeY,
        bridgeW,
        item.label,
        money(item.value),
        item.accent,
        item.soft,
      );

      if (index < bridgeItems.length - 1) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        setText(colors.muted);
        doc.text("→", x + bridgeW + bridgeGap / 2, bridgeY + 15.5, {
          align: "center",
        });
      }
    });

    drawPanel(margin, 181, pageWidth - margin * 2, 15);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    setText(colors.violet);
    doc.text("QUICK SNAPSHOT", margin + 5, 190.3);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    setText(colors.ink2);
    doc.text(
      `Jumlah transaksi: ${numberText(report.summary.transaction_count)}  •  Rata-rata transaksi: ${money(
        report.summary.average_transaction,
      )}  •  Revenue all: ${money(report.summary.revenue_all)}  •  HPP all: ${money(
        report.summary.hpp_all,
      )}`,
      margin + 40,
      190.3,
    );

    addContentPage(
      "Business Position",
      "Saldo saat ekspor; BUKAN snapshot akhir tahun atau periode historis.",
    );

    const totalAssets =
      Number(report.business_position.cash_drawer || 0) +
      Number(report.business_position.cash_storage || 0) +
      Number(report.business_position.business_bank || 0) +
      Number(report.business_position.stock_value || 0) +
      Number(report.business_position.customer_debt || 0);

    const supplierDebt = Math.max(
      Number(report.business_position.supplier_debt || 0),
      0,
    );

    const liabilityRatioPdf =
      totalAssets > 0 ? Math.min((supplierDebt / totalAssets) * 100, 100) : 0;

    const coverageRatioPdf =
      supplierDebt > 0 ? Math.min((totalAssets / supplierDebt) * 100, 100) : 100;

    drawSectionTitle(
      "Assets Composition",
      "Saldo terkini pada saat laporan dibuat, bukan akhir periode.",
      margin,
      46,
    );

    const assetPanelX = margin;
    const assetPanelY = 57;
    const assetPanelW = pageWidth * 0.54;
    const assetPanelH = 82;

    drawPanel(assetPanelX, assetPanelY, assetPanelW, assetPanelH);

    const assetRows = [
      {
        label: "Kas Laci",
        value: Number(report.business_position.cash_drawer || 0),
        color: colors.blue,
      },
      {
        label: "Kas Simpanan",
        value: Number(report.business_position.cash_storage || 0),
        color: colors.violet,
      },
      {
        label: "Rekening Usaha",
        value: Number(report.business_position.business_bank || 0),
        color: colors.cyan,
      },
      {
        label: "Nilai Stok",
        value: Number(report.business_position.stock_value || 0),
        color: colors.emerald,
      },
      {
        label: "Piutang Customer",
        value: Number(report.business_position.customer_debt || 0),
        color: colors.amber,
      },
    ];

    assetRows.forEach((row, index) => {
      drawProgressRow({
        x: assetPanelX + 7,
        y: assetPanelY + 16 + index * 12.5,
        w: assetPanelW - 14,
        label: row.label,
        value: money(row.value),
        percent: totalAssets > 0 ? (row.value / totalAssets) * 100 : 0,
        color: row.color,
      });
    });

    const rightPanelX = assetPanelX + assetPanelW + 8;
    const rightPanelW = pageWidth - margin - rightPanelX;

    drawPanel(rightPanelX, 57, rightPanelW, 82);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    setText(colors.muted);
    doc.text("NET BUSINESS VALUE", rightPanelX + 7, 69);

    doc.setFont("helvetica", "bold");
    setText(
      Number(report.business_position.net_business_value || 0) >= 0
        ? colors.emerald
        : colors.rose,
    );
    fitText(
      money(report.business_position.net_business_value),
      rightPanelX + 7,
      84,
      rightPanelW - 14,
      {
        maxFontSize: 16,
        minFontSize: 8.2,
      },
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    setText(colors.muted);
    doc.text(
      "Nilai usaha = total aset usaha dikurangi hutang supplier.",
      rightPanelX + 7,
      94,
    );

    drawProgressRow({
      x: rightPanelX + 7,
      y: 112,
      w: rightPanelW - 14,
      label: "Rasio hutang supplier",
      value: `${liabilityRatioPdf.toLocaleString("id-ID", {
        maximumFractionDigits: 0,
      })}% dari aset`,
      percent: liabilityRatioPdf,
      color: colors.rose,
    });

    drawProgressRow({
      x: rightPanelX + 7,
      y: 128,
      w: rightPanelW - 14,
      label: "Asset coverage",
      value: `${coverageRatioPdf.toLocaleString("id-ID", {
        maximumFractionDigits: 0,
      })}%`,
      percent: coverageRatioPdf,
      color: colors.emerald,
    });

    drawSectionTitle(
      "Detailed Business Position",
      "Angka lengkap untuk kas, rekening, stok, piutang, dan kewajiban.",
      margin,
      158,
    );

    autoTable(doc, {
      startY: 168,
      head: [["Kategori", "Nilai", "Keterangan"]],
      body: [
        ["Kas Laci", money(report.business_position.cash_drawer), "Uang fisik harian di laci"],
        ["Kas Simpanan", money(report.business_position.cash_storage), "Dana cash usaha di luar laci"],
        ["Rekening Usaha", money(report.business_position.business_bank), "Bank / QRIS / transfer"],
        ["Nilai Stok", money(report.business_position.stock_value), "Estimasi nilai modal stok"],
        ["Piutang Customer", money(report.business_position.customer_debt), "Tagihan customer belum tertagih"],
        ["Hutang Supplier", `-${money(supplierDebt)}`, "Kewajiban pembelian supplier"],
        ["Net Business Value", money(report.business_position.net_business_value), "Total aset dikurangi hutang supplier"],
      ],
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 2.6,
        lineColor: colors.line,
        lineWidth: 0.15,
        textColor: colors.ink2,
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: colors.ink,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [250, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 55 },
        1: { halign: "right", fontStyle: "bold", cellWidth: 52 },
        2: { cellWidth: pageWidth - margin * 2 - 107 },
      },
    });

    addContentPage(
      "Trend & Product Performance",
      "Performa omzet, HPP, profit, expense, dan produk terlaris.",
    );

    drawSectionTitle(
      "Trend Overview",
      "Perbandingan angka lengkap per periode.",
      margin,
      46,
    );

    autoTable(doc, {
      startY: 56,
      head: [["Period", "Revenue", "HPP", "Gross", "THR", "After THR", "Expense", "Net"]],
      body: report.trends.slice(-12).map((row) => {
        const revenueValue = Number(row.revenue || 0);
        const grossProfitValue = Number(row.gross_profit || 0);
        const hppValue = Math.max(revenueValue - grossProfitValue, 0);

        return [
          row.label,
          money(revenueValue),
          money(hppValue),
          money(grossProfitValue),
          money(row.thr_expense),
          money(row.profit_after_thr),
          money(row.expense),
          money(row.net_profit),
        ];
      }),
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.4,
        cellPadding: 2.3,
        lineColor: colors.line,
        lineWidth: 0.14,
        textColor: colors.ink2,
      },
      headStyles: {
        fillColor: colors.ink,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [250, 250, 252],
      },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right", textColor: colors.rose },
        3: { halign: "right", textColor: colors.emerald, fontStyle: "bold" },
        4: { halign: "right", textColor: colors.amber },
        5: { halign: "right", textColor: colors.emerald, fontStyle: "bold" },
        6: { halign: "right", textColor: colors.amber },
        7: { halign: "right", fontStyle: "bold" },
      },
    });

    const trendEndY =
      ((doc as JsPdfWithAutoTable).lastAutoTable?.finalY || 118) + 13;

    drawSectionTitle(
      "Top Product Performance",
      "Produk dengan kontribusi profit tertinggi.",
      margin,
      trendEndY,
    );

    autoTable(doc, {
      startY: trendEndY + 10,
      head: [["#", "Product", "SKU", "Qty", "Revenue", "HPP", "Profit", "Margin"]],
      body: report.product_performance.top_by_profit
        .slice(0, 12)
        .map((item, index) => [
          `${index + 1}`,
          item.product_name,
          item.sku,
          numberText(item.qty),
          money(item.revenue),
          money(item.hpp),
          money(item.gross_profit),
          `${Number(item.margin_percent || 0).toLocaleString("id-ID", {
            maximumFractionDigits: 1,
          })}%`,
        ]),
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7,
        cellPadding: 2.1,
        lineColor: colors.line,
        lineWidth: 0.14,
        textColor: colors.ink2,
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: colors.violetDark,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [250, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 73 },
        2: { cellWidth: 28 },
        3: { halign: "right", cellWidth: 16 },
        4: { halign: "right", cellWidth: 32 },
        5: { halign: "right", cellWidth: 32 },
        6: { halign: "right", fontStyle: "bold", textColor: colors.emerald, cellWidth: 32 },
        7: { halign: "right", cellWidth: 18 },
      },
    });

    addContentPage(
      "Expense Analysis",
      "Breakdown pengeluaran dan daftar expense terbaru.",
    );

    drawSectionTitle(
      "Expense Breakdown",
      "Komposisi pengeluaran berdasarkan kategori.",
      margin,
      46,
    );

    autoTable(doc, {
      startY: 56,
      head: [["Category", "Amount"]],
      body:
        report.expense_breakdown.length > 0
          ? report.expense_breakdown.map((expense) => [
              expense.label,
              money(expense.amount),
            ])
          : [["Tidak ada pengeluaran", money(0)]],
      theme: "grid",
      tableWidth: 128,
      margin: { left: margin },
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 2.8,
        lineColor: colors.line,
        lineWidth: 0.14,
        textColor: colors.ink2,
      },
      headStyles: {
        fillColor: colors.rose,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [255, 247, 247],
      },
      columnStyles: {
        1: { halign: "right", fontStyle: "bold", textColor: colors.rose },
      },
    });

    drawSectionTitle(
      "Latest Expenses",
      "Ringkasan pengeluaran terbaru selama periode aktif.",
      margin + 138,
      46,
    );

    autoTable(doc, {
      startY: 56,
      head: [["Description", "Category", "Source", "Amount"]],
      body:
        reportExpenses.length > 0
          ? reportExpenses.slice(0, 12).map((expense) => [
              expense.description,
              expense.category_label,
              expense.source_label || expense.payment_method || expense.source,
              money(expense.amount),
            ])
          : [["Tidak ada pengeluaran", "-", "-", money(0)]],
      theme: "grid",
      tableWidth: pageWidth - margin * 2 - 138,
      margin: { left: margin + 138 },
      styles: {
        font: "helvetica",
        fontSize: 7.2,
        cellPadding: 2.3,
        lineColor: colors.line,
        lineWidth: 0.14,
        textColor: colors.ink2,
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: colors.amber,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [255, 251, 235],
      },
      columnStyles: {
        0: { cellWidth: 64 },
        1: { cellWidth: 34 },
        2: { cellWidth: 28 },
        3: { halign: "right", fontStyle: "bold", textColor: colors.rose },
      },
    });

    addContentPage(
      "Detailed Expense Ledger",
      "Rincian lengkap seluruh pengeluaran tunai, rekening, dan pemakaian persediaan pada periode aktif.",
    );

    drawSectionTitle(
      "All Expense Details",
      "Pemakaian barang toko ditampilkan sebagai expense non-tunai berdasarkan HPP FIFO.",
      margin,
      46,
    );

    autoTable(doc, {
      startY: 56,
      head: [["Date", "Source", "Category", "Description / Item Detail", "Method", "Amount"]],
      body:
        reportExpenses.length > 0
          ? reportExpenses.map((expense) => [
              formatDate(expense.date),
              expense.source_label || expense.source,
              expense.category_label,
              expense.description,
              expense.payment_method,
              money(expense.amount),
            ])
          : [["-", "-", "-", "Tidak ada pengeluaran", "-", money(0)]],
      theme: "grid",
      margin: {
        left: margin,
        right: margin,
        bottom: 18,
      },
      styles: {
        font: "helvetica",
        fontSize: 7,
        cellPadding: 2.2,
        lineColor: colors.line,
        lineWidth: 0.14,
        textColor: colors.ink2,
        overflow: "linebreak",
        valign: "middle",
      },
      headStyles: {
        fillColor: colors.ink,
        textColor: colors.white,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 32 },
        2: { cellWidth: 36 },
        3: { cellWidth: 105 },
        4: { cellWidth: 27 },
        5: { cellWidth: 38, halign: "right", fontStyle: "bold", textColor: colors.rose },
      },
      didDrawPage: (data) => {
        if (data.pageNumber <= 1) return;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        setText(colors.ink);
        doc.text("Detailed Expense Ledger - Continued", margin, 14);
      },
    });

    const totalPages = doc.getNumberOfPages();

    for (let page = 1; page <= totalPages; page += 1) {
      doc.setPage(page);

      setDraw(colors.line);
      doc.setLineWidth(0.18);
      doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      setText(colors.muted);
      doc.text(
        "Bubiq POS • Bintang Teknik Pompa • Internal Owner Report",
        margin,
        pageHeight - 7,
      );

      doc.text(`Page ${page} of ${totalPages}`, pageWidth - margin, pageHeight - 7, {
        align: "right",
      });
    }

    doc.save(`bubiq-business-report-${periodLabel.replace(/[^\w-]+/g, "-")}.pdf`);
  };

  if (loading) {
    return (
      <main className="studio-final live7-report report-page-shell bqfo-report w-full max-w-[1500px] space-y-5">
        <div className="h-20 animate-pulse report-soft-panel rounded-xl border" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="h-20 animate-pulse report-soft-panel rounded-xl border" />
          <div className="h-20 animate-pulse report-soft-panel rounded-xl border" />
          <div className="h-20 animate-pulse report-soft-panel rounded-xl border" />
          <div className="h-20 animate-pulse report-soft-panel rounded-xl border" />
        </div>
        <div className="h-[360px] animate-pulse report-soft-panel rounded-xl border" />
      </main>
    );
  }

  if (!report || errorMessage) {
    return (
      <main className="studio-final live7-report report-page-shell bqfo-report w-full max-w-[1500px]">
        <div className="rounded-xl border border-rose-400/20 bg-rose-500/[0.08] p-5 text-sm font-bold text-rose-200">
          {errorMessage || "Laporan belum dapat dimuat."}
        </div>
      </main>
    );
  }

  return (
    <main className="studio-final live7-report report-page-shell bqfo-report w-full max-w-[1500px] space-y-5">
      <ReportVisualStyles />
      <StudioSectionNav group="insights" />
      <section className="bqfo-report-hero flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
            Analitik & Laporan
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
            Performa bisnis · {periodLabel}
          </p>
        </div>

        <div className="bqfo-report-controls flex flex-wrap items-center gap-2">
          <div className="bqfo-report-periods flex flex-wrap gap-1 rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] p-0.5">
            {periodOptions.map((period) => (
              <button
                key={period.value}
                type="button"
                onClick={() => setSelectedPeriod(period.value)}
                aria-pressed={selectedPeriod === period.value}
                className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-black transition ${
                  selectedPeriod === period.value
                    ? "report-panel-surface text-[rgb(var(--btp-text))] shadow-sm"
                    : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                }`}
              >
                {period.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setSelectedPeriod("custom");
                setTempDateRange(dateRange);
                setShowDatePicker((current) => !current);
              }}
              aria-pressed={selectedPeriod === "custom"}
              className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-black transition ${
                selectedPeriod === "custom"
                  ? "report-panel-surface text-[rgb(var(--btp-text))] shadow-sm"
                  : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
              }`}
            >
              Custom
            </button>
          </div>

          {selectedPeriod === "calendar_year" && (
            <select
              aria-label="Pilih tahun laporan"
              value={selectedYear}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              className="h-9 cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-bold text-[rgb(var(--btp-text))]"
            >
              {Array.from(
                { length: Math.max(1, new Date().getFullYear() - 2019) },
                (_, index) => new Date().getFullYear() - index,
              ).map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          )}

          <div className="bqfo-report-date-anchor relative">
            {showDatePicker && (
              <div className="bqfo-report-date-popover absolute right-0 top-[115%] z-[120] max-h-[calc(100dvh-120px)] w-fit max-w-[calc(100vw-32px)] overflow-y-auto rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-3 text-[rgb(var(--btp-text))] shadow-[0_24px_90px_rgba(0,0,0,0.72)]">
                <DayPicker
                  mode="range"
                  selected={tempDateRange}
                  onSelect={setTempDateRange}
                  numberOfMonths={2}
                  className="report-date-picker report-date-picker-compact text-[rgb(var(--btp-text))]"
                />

                <div className="mt-3 flex justify-end gap-2 border-t border-[rgb(var(--btp-border))] pt-3">
                  <button
                    type="button"
                    onClick={() => setShowDatePicker(false)}
                    className="h-9 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] px-3.5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                  >
                    Batal
                  </button>

                  <button
                    type="button"
                    disabled={!tempDateRange?.from || !tempDateRange?.to}
                    onClick={() => {
                      setDateRange(tempDateRange);
                      setSelectedPeriod("custom");
                      setShowDatePicker(false);
                    }}
                    className="h-9 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] px-3.5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Terapkan
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void fetchReport()}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
          >
            <RefreshCcw size={14} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 text-xs font-black text-[rgb(var(--btp-text))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
          >
            <Download size={14} />
            Export
          </button>
        </div>
      </section>

      {selectedPeriod === "calendar_year" && (
        <p className="rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] px-3 py-2 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
          Laporan laba/rugi mengikuti tahun yang dipilih. Posisi kas, rekening, stok,
          dan piutang/hutang pada dashboard tetap saldo terkini, bukan saldo pada akhir tahun tersebut.
        </p>
      )}

      <section className="bqfo-report-kpis grid gap-3">
        <KpiCard
          label={`Total Revenue (${periodLabel})`}
          value={formatRupiah(report.summary.revenue_paid)}
          changePercent={trendChange.revenue}
          icon={CircleDollarSign}
          color={seriesColors.revenue}
        />

        <KpiCard
          label={`Gross Profit (${periodLabel})`}
          value={formatRupiah(report.summary.gross_profit)}
          changePercent={trendChange.grossProfit}
          icon={TrendingUp}
          color={seriesColors.profit}
        />

        <KpiCard
          label="Beban THR"
          value={formatRupiah(report.summary.thr_expense)}
          icon={Coins}
          color="hsl(38 92% 50%)"
        />

        <KpiCard
          label="Profit Setelah THR"
          value={formatRupiah(report.summary.profit_after_thr)}
          changePercent={trendChange.profitAfterThr}
          icon={TrendingUp}
          color={
            Number(report.summary.profit_after_thr || 0) >= 0
              ? seriesColors.profit
              : "hsl(0 84% 62%)"
          }
        />

        <KpiCard
          label="Net Profit"
          value={formatRupiah(report.summary.net_profit)}
          changePercent={trendChange.netProfit}
          icon={report.summary.is_profit_positive ? TrendingUp : TrendingDown}
          color={
            report.summary.is_profit_positive
              ? seriesColors.profit
              : "hsl(0 84% 62%)"
          }
        />

        <KpiCard
          label="Business Value"
          value={formatRupiah(report.business_position.net_business_value)}
          icon={WalletCards}
          color={seriesColors.net}
        />
      </section>

      <section className="bqfo-report-tabs flex w-fit flex-wrap gap-1 rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] p-0.5">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-black transition ${
              activeTab === tab
                ? "report-panel-surface text-[rgb(var(--btp-text))] shadow-sm"
                : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
            }`}
          >
            {tab}
          </button>
        ))}
      </section>

      {activeTab === "Revenue" && (
        <section className="grid animate-fade-in grid-cols-12 gap-4">
          <div className={`${cardClass("col-span-12 p-5 xl:col-span-8")}`}>
            <CardHeader
              title="Revenue vs HPP vs Profit"
              subtitle="Breakdown berdasarkan periode"
              right={
                <div className="hidden items-center gap-3 md:flex">
                  <LegendItem color={seriesColors.revenue} label="Revenue" />
                  <LegendItem color="hsl(0 84% 62%)" label="HPP" />
                  <LegendItem color={seriesColors.profit} label="Profit" />
                </div>
              }
            />

            <GroupedBarChart rows={report.trends} />
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-4")}`}>
            <CardHeader
              title="Business Composition"
              subtitle="Aset usaha saat ini"
            />

            <DonutChart items={businessComposition} />

            <div className="mt-4 rounded-xl border border-rose-400/15 bg-rose-500/[0.06] p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold report-danger-muted-text">
                  Hutang Supplier
                </span>
                <span className="text-sm font-black report-danger-text">
                  -{formatRupiah(report.business_position.supplier_debt)}
                </span>
              </div>
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-7")}`}>
            <CardHeader
              title="Net Profit Trend"
              subtitle="Area + line chart seperti Sales Performance Dashboard"
            />

            <NetProfitArea rows={report.trends} />
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-5")}`}>
            <CardHeader
              title="Period Snapshot"
              subtitle="Ringkasan cepat periode ini"
            />

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
              <SmallStat
                label="Average Transaction"
                value={formatRupiah(report.summary.average_transaction)}
                icon={CircleDollarSign}
                tone="cyan"
              />
              <SmallStat
                label="Total Expense"
                value={formatRupiah(report.summary.expense)}
                icon={TrendingDown}
                tone="rose"
              />
              <SmallStat
                label="Transaction Count"
                value={`${report.summary.transaction_count} trx`}
                icon={TrendingUp}
                tone="emerald"
              />
            </div>
          </div>
        </section>
      )}

      {activeTab === "Products" && (
        <section className={`${cardClass("animate-fade-in overflow-hidden")}`}>
          <div className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                Product Performance
              </h2>
              <p className="mt-0.5 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                Ranking barang berdasarkan profit, revenue, atau qty.
              </p>
            </div>

            <div className="flex gap-1 rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] p-0.5">
              {[
                { value: "profit", label: "Profit" },
                { value: "revenue", label: "Revenue" },
                { value: "qty", label: "Qty" },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() =>
                    setProductSort(item.value as ProductSort)
                  }
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-black transition ${
                    productSort === item.value
                      ? "report-panel-surface text-[rgb(var(--btp-text))] shadow-sm"
                      : "text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <ProductTable rows={selectedProducts} sortMode={productSort} />
        </section>
      )}

      {activeTab === "Position" && (
        <section className="grid animate-fade-in grid-cols-12 gap-4">
          <div className="col-span-12 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] p-3 text-xs font-semibold text-[rgb(var(--btp-text))]">
            Posisi kas, rekening, stok, piutang, dan hutang adalah kondisi saat laporan dibuka
            {report.position_as_of ? ` (${formatDate(report.position_as_of)})` : ""};
            bukan saldo historis pada akhir periode {periodLabel}.
          </div>
          <div
            className={`${cardClass(
              "relative col-span-12 overflow-hidden p-5 xl:col-span-5",
            )}`}
          >
            <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[rgb(var(--btp-primary-soft))] blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-4 h-64 w-64 rounded-full bg-[rgb(var(--btp-success-readable-soft))] blur-3xl" />

            <div className="relative z-10">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-primary))]">
                    Business Position
                  </p>
                  <h2 className="mt-2 text-sm font-black text-[rgb(var(--btp-text))]">
                    Nilai Bersih Usaha
                  </h2>
                </div>

                <span
                  className={`rounded-full border px-3 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${
                    report.business_position.is_business_value_positive
                      ? "border-[rgb(var(--btp-success-readable-border))] bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                      : "border-rose-400/15 bg-rose-400/[0.08] report-danger-text"
                  }`}
                >
                  {report.business_position.is_business_value_positive
                    ? "Positive"
                    : "Negative"}
                </span>
              </div>

              <div className="mt-5 rounded-3xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-5 shadow-[0_18px_70px_rgba(8,145,178,0.08)]">
                <p className="text-xs font-semibold text-[rgb(var(--btp-primary))]/70">
                  Total posisi setelah hutang supplier
                </p>

                <h3
                  className={`mt-2 text-3xl font-black tracking-tight ${
                    netBusinessValue >= 0
                      ? "btp-success-readable-text"
                      : "report-danger-text"
                  }`}
                >
                  {formatRupiah(netBusinessValue)}
                </h3>

                <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                  <div className="report-panel rounded-2xl border/70 p-3">
                    <p className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                      Aset
                    </p>
                    <p className="mt-1 text-xs font-black text-[rgb(var(--btp-text))]">
                      {formatCompact(totalPositionAssets)}
                    </p>
                  </div>

                  <div className="flex items-center justify-center text-xs font-black text-[rgb(var(--btp-text-soft))]">
                    -
                  </div>

                  <div className="rounded-2xl border border-rose-400/15 bg-rose-500/[0.06] p-3">
                    <p className="text-[10px] font-bold report-danger-muted-text">
                      Hutang
                    </p>
                    <p className="mt-1 text-xs font-black report-danger-text">
                      {formatCompact(supplierDebtValue)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 report-soft-panel rounded-2xl border p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                    Asset Coverage
                  </span>
                  <span className="text-xs font-black text-[rgb(var(--btp-primary))]">
                    {assetDebtCoverage.toLocaleString("id-ID", {
                      maximumFractionDigits: 0,
                    })}
                    %
                  </span>
                </div>

                <div className="h-2.5 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                  <div
                    className="h-full rounded-full shadow-[0_0_18px_rgba(34,211,238,0.18)] transition-all duration-700"
                    style={{
                      width: `${Math.max(4, assetDebtCoverage)}%`,
                      background:
                        "linear-gradient(90deg, rgba(34,211,238,0.95), rgba(52,211,153,0.9))",
                    }}
                  />
                </div>

                <p className="mt-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  Perbandingan aset terhadap hutang supplier.
                </p>
              </div>
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-7")}`}>
            <CardHeader
              title="Asset Allocation"
              subtitle="Distribusi kas, rekening, stok, dan piutang"
              right={
                <span className="rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-1 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                  {formatRupiah(totalPositionAssets)}
                </span>
              }
            />

            <div className="space-y-3">
              {positionAssets.map((item, index) => {
                const Icon = item.icon;
                const percent =
                  totalPositionAssets > 0
                    ? (Number(item.value || 0) / totalPositionAssets) * 100
                    : 0;

                return (
                  <div
                    key={item.label}
                    className="group report-soft-panel rounded-2xl border p-3 transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-surface-2)/0.82)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex size-10 shrink-0 items-center justify-center rounded-2xl ${item.iconClass}`}
                        >
                          <Icon size={17} />
                        </span>

                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                            {item.label}
                          </p>
                          <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {percent.toLocaleString("id-ID", {
                              maximumFractionDigits: 1,
                            })}
                            % dari total aset
                          </p>
                        </div>
                      </div>

                      <p className="shrink-0 text-sm font-black text-[rgb(var(--btp-text))]">
                        {formatRupiah(item.value)}
                      </p>
                    </div>

                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                      <div
                        className="h-full rounded-full shadow-[0_0_18px_rgba(34,211,238,0.14)] transition-all duration-700"
                        style={{
                          width: `${Math.max(3, percent)}%`,
                          background: item.gradient,
                          transitionDelay: `${index * 80}ms`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-4")}`}>
            <CardHeader
              title="Cash & Bank"
              subtitle="Likuiditas yang bisa dipakai"
            />

            <div className="grid gap-3">
              {cashPositionItems.map((item) => (
                <SmallStat
                  key={item.label}
                  label={item.label}
                  value={formatRupiah(item.value)}
                  icon={item.icon}
                  tone={item.tone}
                />
              ))}
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-4")}`}>
            <CardHeader
              title="Inventory & Receivable"
              subtitle="Aset yang belum berbentuk kas"
            />

            <div className="grid gap-3">
              <SmallStat
                label="Nilai Stok"
                value={formatRupiah(report.business_position.stock_value)}
                icon={Package}
                tone="emerald"
              />

              <SmallStat
                label="Piutang Customer"
                value={formatRupiah(report.business_position.customer_debt)}
                icon={ArrowUpRight}
                tone="amber"
              />
            </div>

            <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] p-3">
              <p className="text-[10px] font-black uppercase tracking-[0.14em] btp-warning-readable-text">
                Catatan
              </p>
              <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                Piutang customer menambah posisi usaha, tetapi belum menjadi
                kas sampai dibayar.
              </p>
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-4")}`}>
            <CardHeader
              title="Liability Watch"
              subtitle="Pantauan hutang supplier"
            />

            <div className="rounded-3xl border border-rose-400/15 bg-rose-500/[0.065] p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="flex size-11 items-center justify-center rounded-2xl bg-rose-400/[0.10] report-danger-text">
                  <RotateCcw size={18} />
                </span>

                <span className="rounded-full border border-rose-400/15 bg-rose-500/[0.08] px-2.5 py-1 text-[10px] font-black report-danger-text">
                  {liabilityRatio.toLocaleString("id-ID", {
                    maximumFractionDigits: 0,
                  })}
                  % aset
                </span>
              </div>

              <p className="mt-4 text-xs font-semibold report-danger-muted-text">
                Hutang Supplier
              </p>

              <h3 className="mt-1 text-2xl font-black report-danger-text">
                -{formatRupiah(supplierDebtValue)}
              </h3>

              <div className="mt-4 h-2 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-400 to-orange-300 transition-all duration-700"
                  style={{ width: `${Math.max(3, liabilityRatio)}%` }}
                />
              </div>

              <p className="mt-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                Semakin kecil rasio ini, semakin ringan beban hutang terhadap
                aset usaha.
              </p>
            </div>
          </div>
        </section>
      )}

      {activeTab === "Expenses" && (
        <section className="grid animate-fade-in grid-cols-12 gap-4">
          <div className={`${cardClass("col-span-12 p-5 xl:col-span-6")}`}>
            <CardHeader
              title="Expense Breakdown"
              subtitle="Pengeluaran berdasarkan kategori"
            />

            <div className="space-y-3">
              {report.expense_breakdown.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[rgb(var(--btp-border))] p-8 text-center text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
                  Tidak ada pengeluaran.
                </div>
              ) : (
                report.expense_breakdown.map((expense) => {
                  const max = Math.max(
                    ...report.expense_breakdown.map((item) => item.amount),
                    1,
                  );

                  return (
                    <div key={expense.category}>
                      <div className="mb-1.5 flex items-center justify-between gap-3">
                        <p className="truncate text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                          {expense.label}
                        </p>
                        <p className="text-xs font-black report-danger-text">
                          {formatRupiah(expense.amount)}
                        </p>
                      </div>

                      <div className="h-2 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                        <div
                          className="h-full rounded-full bg-rose-400/80"
                          style={{
                            width: `${Math.max(5, (expense.amount / max) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className={`${cardClass("col-span-12 p-5 xl:col-span-6")}`}>
            <CardHeader
              title="Rincian Pengeluaran"
              subtitle="Tunai, rekening, dan pemakaian persediaan non-tunai"
            />

            <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
              {(expenseDetails || report.recent_expenses).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[rgb(var(--btp-border))] p-8 text-center text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
                  Tidak ada pengeluaran pada periode ini.
                </div>
              ) : (
                (expenseDetails || report.recent_expenses).slice(0, visibleExpenseCount).map((expense) => (
                  <div
                    key={`${expense.source}-${expense.id}`}
                    className="flex items-start justify-between gap-3 report-soft-panel rounded-xl border p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                        {expense.description}
                      </p>
                      <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {formatDate(expense.date)} • {expense.category_label}
                      </p>
                      <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {expense.source_label || expense.source} • {expense.payment_method}
                      </p>
                    </div>

                    <p className="shrink-0 text-sm font-black report-danger-text">
                      -{formatRupiah(expense.amount)}
                    </p>
                  </div>
                ))
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                <span>
                  Menampilkan {Math.min(visibleExpenseCount, (expenseDetails || report.recent_expenses).length)}
                  {` dari ${report.expense_count ?? (expenseDetails || report.recent_expenses).length} pengeluaran`}
                </span>
                {expenseDetailLoading && <span>Memuat rincian...</span>}
                {expenseDetailError && (
                  <button type="button" className="cursor-pointer text-rose-500 underline" onClick={() => { void loadExpenseDetails().catch(() => undefined); }}>
                    {expenseDetailError} Coba lagi
                  </button>
                )}
                {expenseDetails && visibleExpenseCount < expenseDetails.length && (
                  <button type="button" className="cursor-pointer text-sky-500 underline" onClick={() => setVisibleExpenseCount((value) => value + 40)}>
                    Tampilkan 40 berikutnya
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}