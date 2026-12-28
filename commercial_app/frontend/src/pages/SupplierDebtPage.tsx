import "./studio-debts.css";
import StudioDebtNav from "../components/StudioDebtNav";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  CreditCard,
  Eye,
  FileImage,
  History,
  MoreHorizontal,
  ReceiptText,
  Search,
  Truck,
  Upload,
  Wallet,
  X,
} from "lucide-react";

import api from "../api/api";
import "./supplier-debt-focus.css";
import { getPaymentIdempotencyKey, clearPaymentIdempotencyKey } from "../utils/paymentIdempotency";
import { useRememberedListState } from "../hooks/useRememberedListState";
import SecurePaymentProofLink from "../components/SecurePaymentProofLink";
import { useToast } from "../components/ui/toast-context";

/*
 * SupplierDebtPage manual theme cleanup v1:
 * - Supplier debt cards, filters, table, status badges, and modal use theme-aware surfaces.
 * - Due/overdue/warning colors use readable semantic tones in light mode.
 * - Page dropdowns stay below MainLayout dropdowns.
 */

type SupplierDebtStatus = "UNPAID" | "PARTIAL" | "PAID";
type PaymentPriorityLevel =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "SETTLED";
type DebtFilter =
  | "ALL"
  | "PRIORITY"
  | "UNPAID"
  | "PARTIAL"
  | "OVERDUE";
type SortValue =
  | "PRIORITY_DESC"
  | "DUE_ASC"
  | "SUPPLIER_ASC"
  | "TOTAL_DESC"
  | "REMAINING_DESC";
type PaymentMethod =
  | "CASH"
  | "TRANSFER"
  | "QRIS"
  | "DEBIT"
  | "LEGACY_RETURN_CREDIT";
type CashSource = "CASH_DRAWER" | "CASH_STORAGE";


type SupplierPaymentPriority = {
  level: PaymentPriorityLevel;
  score: number;
  due_state:
    | "OVERDUE"
    | "DUE_TODAY"
    | "DUE_SOON"
    | "UPCOMING"
    | "NO_DUE_DATE"
    | "SETTLED";
  overdue_days: number;
  age_days: number;
  days_until_due: number | null;
  days_since_last_payment: number | null;
  last_payment_at: string | null;
  has_payment_history: boolean;
  unpaid_ratio: number;
  supplier_active_debt: number;
  supplier_active_invoice_count: number;
  supplier_historical_late_count: number;
  reasons: string[];
};

type SupplierPaymentPrioritySummary = {
  immediate_count: number;
  immediate_amount: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  overdue_count: number;
  due_next_7_days_count: number;
  due_next_7_days_amount: number;
  no_payment_count: number;
  oldest_overdue_days: number;
};

type SupplierDebtLiquidity = {
  cash_drawer: number;
  cash_storage: number;
  business_bank: number;
  total_recorded_funds: number;
  due_next_7_days_amount: number;
  immediate_amount: number;
  coverage_ratio: number;
  funding_gap: number;
  active_cash_session_id: number | null;
  active_cash_session_date: string | null;
};

type SupplierPaymentHistory = {
  id: number;
  payment_amount: number;
  payment_date?: string | null;
  payment_method?: string | null;
  notes?: string | null;
  proof_image?: string | null;
};

type SupplierDebt = {
  id: number;
  supplier_id: number;
  supplier_name: string;
  supplier_invoice: string;
  purchase_date: string;
  due_date?: string | null;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: SupplierDebtStatus;
  payment_history: SupplierPaymentHistory[];
  payment_priority: SupplierPaymentPriority;
};

type RawPurchase = {
  id: number;
  supplier_id?: number | null;
  supplier_name?: string | null;
  supplier_invoice?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  grand_total?: number | string | null;
  total_amount?: number | string | null;
  paid_amount?: number | string | null;
  remaining_amount?: number | string | null;
  payment_status?: string | null;
  suppliers?: {
    id?: number | null;
    supplier_name?: string | null;
  } | null;
  payment_priority?: SupplierPaymentPriority | null;
  purchase_payments?: {
    id: number;
    payment_amount?: number | string | null;
    payment_date?: string | null;
    payment_method?: string | null;
    notes?: string | null;
    proof_image?: string | null;
  }[];
};

type DropdownOption<T extends string> = {
  value: T;
  label: string;
  note: string;
};

const ROWS_PER_PAGE = 10;

const FILTER_OPTIONS: {
  value: DebtFilter;
  label: string;
}[] = [
  { value: "ALL", label: "Semua" },
  { value: "PRIORITY", label: "Perlu Dibayar" },
  { value: "UNPAID", label: "Belum Lunas" },
  { value: "PARTIAL", label: "Sebagian" },
  { value: "OVERDUE", label: "Terlambat" },
];

const SORT_OPTIONS: DropdownOption<SortValue>[] = [
  {
    value: "PRIORITY_DESC",
    label: "Prioritas Pembayaran",
    note: "Risiko tertinggi dan jatuh tempo terdekat",
  },
  {
    value: "DUE_ASC",
    label: "Jatuh Tempo Terdekat",
    note: "Nota yang perlu dibayar lebih dahulu",
  },
  {
    value: "SUPPLIER_ASC",
    label: "Nama Supplier A–Z",
    note: "Urutkan berdasarkan supplier",
  },
  {
    value: "TOTAL_DESC",
    label: "Nilai Nota Terbesar",
    note: "Total invoice pembelian terbesar",
  },
  {
    value: "REMAINING_DESC",
    label: "Sisa Hutang Terbesar",
    note: "Outstanding supplier terbesar",
  },
];

const PAYMENT_METHOD_OPTIONS: DropdownOption<PaymentMethod>[] = [
  {
    value: "CASH",
    label: "Cash",
    note: "Pembayaran tunai kepada supplier",
  },
  {
    value: "TRANSFER",
    label: "Transfer",
    note: "Transfer rekening supplier",
  },
  {
    value: "QRIS",
    label: "QRIS",
    note: "Pembayaran digital QRIS",
  },
  {
    value: "DEBIT",
    label: "Debit / EDC",
    note: "Pembayaran melalui kartu",
  },
  {
    value: "LEGACY_RETURN_CREDIT",
    label: "Potongan Retur Legacy",
    note: "Kurangi hutang tanpa arus kas dan tanpa perubahan stok",
  },
];

const CASH_SOURCE_OPTIONS: DropdownOption<CashSource>[] = [
  {
    value: "CASH_DRAWER",
    label: "Kas Laci Hari Ini",
    note: "Mengurangi kas harian dan expected cash",
  },
  {
    value: "CASH_STORAGE",
    label: "Kas Simpanan",
    note: "Mengurangi uang cash usaha di luar laci",
  },
];

function roundMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function formatRupiah(value: number | string | null | undefined) {
  const amount = Number(value || 0);
  const hasDecimals = Math.abs(amount - Math.round(amount)) > 0.0001;

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatNumberInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits:
      Math.abs(value - Math.round(value)) > 0.0001 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function parseNumberInput(value: string) {
  const cleaned = String(value || "")
    .replace(/[^\d,.-]/g, "")
    .trim();

  if (!cleaned) return 0;

  const negative = cleaned.startsWith("-");
  const unsigned = cleaned.replace(/-/g, "");
  let normalized: string;

  if (unsigned.includes(",")) {
    normalized = unsigned.replace(/\./g, "").replace(/,/g, ".");
  } else {
    const dots = unsigned.match(/\./g)?.length || 0;
    const decimalPart = unsigned.split(".").at(-1) || "";
    normalized = dots === 1 && decimalPart.length <= 2
      ? unsigned
      : unsigned.replace(/\./g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return roundMoney(negative ? -parsed : parsed);
}

function getLocalDateTimeInputValue(date = new Date()) {
  const localDate = new Date(
    date.getTime() - date.getTimezoneOffset() * 60_000,
  );

  return localDate.toISOString().slice(0, 16);
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getPaymentProgress(debt: SupplierDebt) {
  if (!debt.total_amount) return 0;

  const settledAmount = Math.max(
    Number(debt.total_amount) - Number(debt.remaining_amount),
    0,
  );

  return Math.min(
    100,
    Math.round((settledAmount / Number(debt.total_amount)) * 100),
  );
}

function isDebtOverdue(debt: SupplierDebt) {
  if (!debt.due_date || debt.status === "PAID") return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(debt.due_date);
  due.setHours(0, 0, 0, 0);

  return due.getTime() < today.getTime();
}

function getDueLabel(debt: SupplierDebt) {
  if (!debt.due_date) return "Tanpa jatuh tempo";
  if (debt.status === "PAID") return "Selesai";
  if (isDebtOverdue(debt)) return "Terlambat";

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(debt.due_date);
  due.setHours(0, 0, 0, 0);

  const days = Math.ceil(
    (due.getTime() - today.getTime()) / 86_400_000,
  );

  if (days === 0) return "Hari ini";
  if (days === 1) return "Besok";

  return `${days} hari lagi`;
}

function getStatusLabel(status: SupplierDebtStatus) {
  if (status === "PAID") return "Lunas";
  if (status === "PARTIAL") return "Sebagian";
  return "Belum Lunas";
}

function getStatusClass(status: SupplierDebtStatus) {
  if (status === "PAID") {
    return "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
  }

  if (status === "PARTIAL") {
    return "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text";
  }

  return "bg-rose-500/10 text-rose-300";
}


function getPriorityLabel(level: PaymentPriorityLevel) {
  if (level === "CRITICAL") return "Kritis";
  if (level === "HIGH") return "Tinggi";
  if (level === "MEDIUM") return "Sedang";
  if (level === "SETTLED") return "Selesai";
  return "Rendah";
}

function getPriorityClass(level: PaymentPriorityLevel) {
  if (level === "CRITICAL") {
    return "bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/20";
  }

  if (level === "HIGH") {
    return "bg-orange-500/15 text-orange-300 ring-1 ring-orange-400/20";
  }

  if (level === "MEDIUM") {
    return "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text ring-1 ring-amber-400/15";
  }

  if (level === "SETTLED") {
    return "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
  }

  return "bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-soft))] ring-1 ring-[rgb(var(--btp-border))]";
}

const EMPTY_PRIORITY_SUMMARY: SupplierPaymentPrioritySummary = {
  immediate_count: 0,
  immediate_amount: 0,
  critical_count: 0,
  high_count: 0,
  medium_count: 0,
  low_count: 0,
  overdue_count: 0,
  due_next_7_days_count: 0,
  due_next_7_days_amount: 0,
  no_payment_count: 0,
  oldest_overdue_days: 0,
};

const EMPTY_LIQUIDITY: SupplierDebtLiquidity = {
  cash_drawer: 0,
  cash_storage: 0,
  business_bank: 0,
  total_recorded_funds: 0,
  due_next_7_days_amount: 0,
  immediate_amount: 0,
  coverage_ratio: 1,
  funding_gap: 0,
  active_cash_session_id: null,
  active_cash_session_date: null,
};

function getFallbackPriority(debt: {
  due_date?: string | null;
  remaining_amount: number;
}): SupplierPaymentPriority {
  const overdue = debt.due_date
    ? Math.max(
        Math.floor(
          (new Date().setHours(0, 0, 0, 0) -
            new Date(debt.due_date).setHours(0, 0, 0, 0)) /
            86_400_000,
        ),
        0,
      )
    : 0;

  return {
    level: overdue > 0 ? "HIGH" : "LOW",
    score: overdue > 0 ? 45 : 0,
    due_state: overdue > 0 ? "OVERDUE" : "UPCOMING",
    overdue_days: overdue,
    age_days: 0,
    days_until_due: null,
    days_since_last_payment: null,
    last_payment_at: null,
    has_payment_history: false,
    unpaid_ratio: 1,
    supplier_active_debt: debt.remaining_amount,
    supplier_active_invoice_count: 1,
    supplier_historical_late_count: 0,
    reasons: overdue > 0 ? [`Terlambat ${overdue} hari`] : [],
  };
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function FieldLabel({
  children,
  required = false,
}: {
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
      {children}
      {required && <span className="ml-1 text-rose-400">*</span>}
    </span>
  );
}

function ReviewRow({
  label,
  value,
  accent = "default",
}: {
  label: string;
  value: ReactNode;
  accent?: "default" | "success" | "warning";
}) {
  const valueClass =
    accent === "success"
      ? "btp-success-readable-text"
      : accent === "warning"
      ? "btp-warning-readable-text"
      : "text-[rgb(var(--btp-text-muted))]";

  return (
    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-4">
      <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className={`mt-2 break-words text-sm font-black ${valueClass}`}>
        {value || "-"}
      </p>
    </div>
  );
}

function CustomDropdown<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const selected =
    options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        ref.current &&
        !ref.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
          open
            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
        }`}
      >
        <span className="min-w-0">
          <span className="block truncate text-xs font-black text-[rgb(var(--btp-text))]">
            {selected.label}
          </span>
          <span className="mt-1 block truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {selected.note}
          </span>
        </span>

        <ChevronDown
          size={14}
          className={`shrink-0 text-[rgb(var(--btp-text-soft))] transition-transform ${
            open ? "rotate-180 text-[rgb(var(--btp-primary))]" : ""
          }`}
        />
      </button>

      {open && (
        <div className="supplier-debt-dropdown-enter absolute left-0 right-0 z-[120] mt-2 overflow-hidden supplier-debt-panel rounded-2xl border p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
          {options.map((option) => {
            const active = option.value === value;

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? "bg-[rgb(var(--btp-primary-soft))]"
                    : "hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-xs font-black ${
                      active ? "text-[rgb(var(--btp-primary))]" : "text-[rgb(var(--btp-text-muted))]"
                    }`}
                  >
                    {option.label}
                  </span>
                  <span className="mt-1 block text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {option.note}
                  </span>
                </span>

                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                    active
                      ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] text-[rgb(var(--btp-primary-foreground))]"
                      : "text-transparent"
                  }`}
                >
                  <Check size={13} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SupplierDebtSkeleton() {
  return (
    <main className="supplier-debt-shell w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-20 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-[420px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
    </main>
  );
}

/*
 * SupplierDebtPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

/*
 * SupplierDebt solid centered modal fix v9:
 * - History/payment modals are fully opaque and centered.
 * - Backdrop is stronger so page content does not bleed through.
 *
 * SupplierDebt global modal dropdown opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function SupplierDebtPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const sortRef = useRef<HTMLDivElement | null>(null);

  const [debts, setDebts] = useState<SupplierDebt[]>([]);
  const [prioritySummary, setPrioritySummary] =
    useState<SupplierPaymentPrioritySummary>(EMPTY_PRIORITY_SUMMARY);
  const [liquidity, setLiquidity] =
    useState<SupplierDebtLiquidity>(EMPTY_LIQUIDITY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [search, setSearch] = useRememberedListState("supplier-debts:search", "");
  const [statusFilter, setStatusFilter] =
    useRememberedListState<DebtFilter>("supplier-debts:status", "ALL");
  const [sortValue, setSortValue] =
    useRememberedListState<SortValue>("supplier-debts:sort", "PRIORITY_DESC");
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useRememberedListState("supplier-debts:page", 1);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  const [historyDebt, setHistoryDebt] =
    useState<SupplierDebt | null>(null);

  const [selectedDebt, setSelectedDebt] =
    useState<SupplierDebt | null>(null);
  const [paymentStep, setPaymentStep] =
    useState<"FORM" | "REVIEW">("FORM");
  const [paymentSaving, setPaymentSaving] = useState(false);
  // Tahap 10B-1: blokir klik ganda secara sinkron sebelum React render.
  const paymentSubmitInFlightRef = useRef(false);

  const [paymentForm, setPaymentForm] = useState({
    payment_amount: 0,
    payment_date: getLocalDateTimeInputValue(),
    payment_method: "TRANSFER" as PaymentMethod,
    cash_source: "CASH_STORAGE" as CashSource,
    notes: "",
    proof_image: null as File | null,
  });

  const fetchDebts = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await api.get("/purchases/debt/priority");

      const rawData: RawPurchase[] = Array.isArray(response.data)
        ? response.data
        : response.data.purchases ||
          response.data.data ||
          [];

      setPrioritySummary(
        response.data?.payment_priority_summary ||
          EMPTY_PRIORITY_SUMMARY,
      );
      setLiquidity(response.data?.liquidity || EMPTY_LIQUIDITY);

      const normalizedDebts: SupplierDebt[] = rawData.map((item) => {
        const paidAmount = Number(item.paid_amount || 0);
        const remainingAmount = Number(item.remaining_amount || 0);

        return {
          id: item.id,
          supplier_id: Number(
            item.supplier_id || item.suppliers?.id || 0,
          ),
          supplier_name:
            item.supplier_name ||
            item.suppliers?.supplier_name ||
            "-",
          supplier_invoice:
            item.supplier_invoice || "-",
          purchase_date: item.created_at
            ? new Date(item.created_at).toISOString().slice(0, 10)
            : "-",
          due_date: item.due_date
            ? new Date(item.due_date).toISOString().slice(0, 10)
            : null,
          total_amount: Number(
            item.grand_total || item.total_amount || 0,
          ),
          paid_amount: paidAmount,
          remaining_amount: remainingAmount,
          status:
            item.payment_status === "PAID" ||
            remainingAmount <= 0
              ? "PAID"
              : item.payment_status === "PARTIAL" ||
                paidAmount > 0
              ? "PARTIAL"
              : "UNPAID",
          payment_history: (item.purchase_payments || []).map(
            (payment) => ({
              id: payment.id,
              payment_amount: Number(
                payment.payment_amount || 0,
              ),
              payment_date: payment.payment_date || null,
              payment_method: payment.payment_method || null,
              notes: payment.notes || null,
              proof_image: payment.proof_image || null,
            }),
          ),
          payment_priority:
            item.payment_priority ||
            getFallbackPriority({
              due_date: item.due_date || null,
              remaining_amount: remainingAmount,
            }),
        };
      });

      setDebts(normalizedDebts);
    } catch (error) {
      console.error("Gagal mengambil hutang supplier:", error);
      setLoadError(
        getApiMessage(
          error,
          "Data hutang supplier belum dapat dimuat.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchDebts();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchDebts]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;

      if (
        actionMenuRef.current &&
        !actionMenuRef.current.contains(target)
      ) {
        setOpenMenuId(null);
      }

      if (sortRef.current && !sortRef.current.contains(target)) {
        setSortOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      setOpenMenuId(null);
      setSortOpen(false);

      if (!paymentSaving) {
        setHistoryDebt(null);
        setSelectedDebt(null);
        setPaymentStep("FORM");
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [paymentSaving]);

  useEffect(() => {
    if (!historyDebt && !selectedDebt) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [historyDebt, selectedDebt]);

  const supplierIdFilter = Number(
    searchParams.get("supplierId") || 0,
  );
  const purchaseIdFilter = Number(
    searchParams.get("purchaseId") || 0,
  );

  const activeDebts = useMemo(
    () =>
      debts.filter(
        (debt) =>
          debt.status !== "PAID" &&
          Number(debt.remaining_amount || 0) > 0,
      ),
    [debts],
  );

  const filteredDebts = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const filtered = activeDebts.filter((debt) => {
      const matchesSearch = [
        debt.supplier_name,
        debt.supplier_invoice,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;

      if (
        supplierIdFilter > 0 &&
        debt.supplier_id !== supplierIdFilter
      ) {
        return false;
      }

      if (
        purchaseIdFilter > 0 &&
        debt.id !== purchaseIdFilter
      ) {
        return false;
      }

      if (statusFilter === "OVERDUE") {
        return isDebtOverdue(debt);
      }

      if (statusFilter === "PRIORITY") {
        return (
          debt.payment_priority.level === "CRITICAL" ||
          debt.payment_priority.level === "HIGH"
        );
      }

      if (statusFilter === "ALL") return true;

      return debt.status === statusFilter;
    });

    return [...filtered].sort((a, b) => {
      if (sortValue === "PRIORITY_DESC") {
        const scoreDifference =
          b.payment_priority.score - a.payment_priority.score;

        if (scoreDifference !== 0) return scoreDifference;

        return (
          new Date(a.due_date || "9999-12-31").getTime() -
          new Date(b.due_date || "9999-12-31").getTime()
        );
      }

      if (sortValue === "SUPPLIER_ASC") {
        return a.supplier_name.localeCompare(
          b.supplier_name,
          "id",
        );
      }

      if (sortValue === "TOTAL_DESC") {
        return b.total_amount - a.total_amount;
      }

      if (sortValue === "REMAINING_DESC") {
        return b.remaining_amount - a.remaining_amount;
      }

      return (
        new Date(a.due_date || "9999-12-31").getTime() -
        new Date(b.due_date || "9999-12-31").getTime()
      );
    });
  }, [
    activeDebts,
    purchaseIdFilter,
    search,
    sortValue,
    statusFilter,
    supplierIdFilter,
  ]);

  const totals = useMemo(() => {
    return {
      debt: activeDebts.reduce(
        (sum, debt) =>
          sum + Number(debt.remaining_amount || 0),
        0,
      ),
      active: activeDebts.length,
      partial: activeDebts.filter(
        (debt) => debt.status === "PARTIAL",
      ).length,
      overdue: activeDebts.filter(isDebtOverdue).length,
    };
  }, [activeDebts]);

  const filteredSupplierName =
    supplierIdFilter > 0
      ? activeDebts.find(
          (debt) => debt.supplier_id === supplierIdFilter,
        )?.supplier_name || null
      : null;

  const filteredPurchase =
    purchaseIdFilter > 0
      ? activeDebts.find((debt) => debt.id === purchaseIdFilter) ||
        null
      : null;

  const clearContextFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("supplierId");
    next.delete("purchaseId");
    setSearchParams(next);
    setPage(1);
  };

  const totalPages = Math.max(
    1,
    Math.ceil(filteredDebts.length / ROWS_PER_PAGE),
  );
  const safePage = Math.min(page, totalPages);

  const visibleDebts = useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filteredDebts.slice(start, start + ROWS_PER_PAGE);
  }, [filteredDebts, safePage]);

  const activeSort =
    SORT_OPTIONS.find((option) => option.value === sortValue) ||
    SORT_OPTIONS[0];

  const openPaymentModal = (
    debt: SupplierDebt,
    isFullPayment = false,
  ) => {
    setSelectedDebt(debt);
    setPaymentStep("FORM");
    setOpenMenuId(null);
    setPaymentForm({
      payment_amount: isFullPayment ? debt.remaining_amount : 0,
      payment_date: getLocalDateTimeInputValue(),
      payment_method: "TRANSFER",
      cash_source: "CASH_STORAGE",
      notes: "",
      proof_image: null,
    });
  };

  const closePaymentModal = () => {
    if (paymentSaving) return;

    setSelectedDebt(null);
    setPaymentStep("FORM");
  };

  const validatePaymentForm = () => {
    if (!selectedDebt) return false;

    if (paymentForm.payment_amount <= 0) {
      toast.warning(
        "Nominal pembayaran tidak valid",
        "Masukkan nominal lebih dari nol.",
      );
      return false;
    }

    if (
      paymentForm.payment_amount >
      Number(selectedDebt.remaining_amount)
    ) {
      toast.warning(
        "Pembayaran melebihi sisa hutang",
        "Nominal pembayaran terlalu besar.",
      );
      return false;
    }

    if (
      paymentForm.payment_method === "LEGACY_RETURN_CREDIT" &&
      !paymentForm.notes.trim()
    ) {
      toast.warning(
        "Catatan potongan wajib diisi",
        "Tuliskan alasan, nomor referensi, atau informasi retur legacy dari supplier.",
      );
      return false;
    }
    return true;
  };

  const goToPaymentReview = () => {
    if (!validatePaymentForm()) return;

    setPaymentStep("REVIEW");
  };

  const handleSubmitPayment = async () => {
    if (!selectedDebt || paymentSubmitInFlightRef.current) return;
    if (!validatePaymentForm()) return;
    paymentSubmitInFlightRef.current = true;

    const debtToPay = selectedDebt;
    const paymentSnapshot = { ...paymentForm };

    try {
      setPaymentSaving(true);

      const formData = new FormData();
      formData.append(
        "payment_amount",
        String(paymentSnapshot.payment_amount),
      );
      formData.append("payment_date", paymentSnapshot.payment_date);
      formData.append(
        "payment_method",
        paymentSnapshot.payment_method,
      );

      if (paymentSnapshot.payment_method === "CASH") {
        formData.append("cash_source", paymentSnapshot.cash_source);
      }

      formData.append("notes", paymentSnapshot.notes);

      if (paymentSnapshot.proof_image) {
        formData.append(
          "proof_image",
          paymentSnapshot.proof_image,
        );
      }

      const idempotencyKey = getPaymentIdempotencyKey("supplier", debtToPay.id, formData);
      await api.post(
        `/purchases/${debtToPay.id}/pay`,
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
            "Idempotency-Key": idempotencyKey,
          },
        },
      );
      clearPaymentIdempotencyKey("supplier", debtToPay.id);

      toast.success(
        "Pembayaran supplier berhasil",
        "Hutang supplier sudah diperbarui.",
      );

      setSelectedDebt(null);
      setPaymentStep("FORM");
      try {
        await fetchDebts();
      } catch (refreshError) {
        console.error("Pembayaran berhasil tetapi refresh daftar gagal:", refreshError);
        toast.warning("Pembayaran berhasil", "Daftar belum terbarui. Muat ulang halaman untuk melihat saldo terbaru.");
      }
    } catch (error) {
      console.error("Gagal menyimpan pembayaran supplier:", error);
      toast.error(
        "Gagal menyimpan pembayaran supplier",
        getApiMessage(
          error,
          "Pembayaran supplier belum berhasil disimpan.",
        ),
      );
    } finally {
      paymentSubmitInFlightRef.current = false;
      setPaymentSaving(false);
    }
  };

  if (loading) {
    return <SupplierDebtSkeleton />;
  }

  return (
    <main className="studio-debts studio-debt-workspace supplier-debt-redesign supplier-debt-shell supplier-debt-page-enter bqfo-supplier-debt w-full max-w-none space-y-3">
      <style>{`
        @keyframes supplierDebtPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes supplierDebtDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes supplierDebtModalEnter {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes supplierDebtBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .supplier-debt-page-enter {
          animation: supplierDebtPageEnter 220ms ease-out both;
        }

        .supplier-debt-dropdown-enter {
          transform-origin: top;
          animation: supplierDebtDropdownEnter 170ms ease-out both;
        }

        .supplier-debt-modal-enter {
          animation: supplierDebtModalEnter 210ms ease-out both;
        }

        .supplier-debt-backdrop-enter {
          animation: supplierDebtBackdropEnter 160ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .supplier-debt-page-enter,
          .supplier-debt-dropdown-enter,
          .supplier-debt-modal-enter,
          .supplier-debt-backdrop-enter {
            animation: none;
          }
        }
      `}</style>

      <StudioDebtNav />
      <header className="studio-debt-heading flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] pb-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
            Hutang Supplier
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Prioritaskan pembayaran berdasarkan jatuh tempo, nominal, riwayat cicilan, dan saldo sumber dana tercatat.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => navigate("/suppliers")}
            className="flex min-h-10 cursor-pointer items-center justify-center gap-2 supplier-debt-soft-panel rounded-xl border px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:-translate-y-0.5 hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
          >
            <Truck size={15} />
            Data Supplier
          </button>

          <button
            type="button"
            onClick={() => navigate("/purchases")}
            className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:-translate-y-0.5 hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
          >
            <ReceiptText size={15} />
            Daftar Pembelian
          </button>
        </div>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchDebts()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      {(supplierIdFilter > 0 || purchaseIdFilter > 0) && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-primary))]">
              Filter Konteks Aktif
            </p>
            <p className="mt-1 truncate text-xs font-black text-[rgb(var(--btp-text))]">
              {filteredPurchase
                ? `Nota ${filteredPurchase.supplier_invoice} · ${filteredPurchase.supplier_name}`
                : filteredSupplierName
                ? `Supplier ${filteredSupplierName}`
                : "Data yang diminta tidak lagi memiliki hutang aktif"}
            </p>
            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Halaman ini hanya menampilkan nota yang masih mempunyai sisa hutang.
            </p>
          </div>

          <button
            type="button"
            onClick={clearContextFilter}
            className="shrink-0 cursor-pointer supplier-debt-soft-panel rounded-xl border px-3 py-2 text-[9px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
          >
            Hapus Filter
          </button>
        </div>
      )}

      <section className="supplier-debt-summary btp-redesign-summary grid gap-3 rounded-2xl border p-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 border-b border-[rgb(var(--btp-border))] px-1 py-3 sm:border-r xl:border-b-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/[0.07] text-rose-300 ring-1 ring-rose-400/15">
            <CircleDollarSign size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Total Hutang Aktif
            </p>
            <p className="number-display mt-1 text-lg font-black text-rose-300">
              {loading || loadError ? "—" : formatRupiah(totals.debt)}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Sisa kewajiban supplier
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-[rgb(var(--btp-border))] px-1 py-3 sm:border-b-0 xl:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
            <ReceiptText size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Nota Aktif
            </p>
            <p className="number-display mt-1 text-lg font-black text-[rgb(var(--btp-primary))]">
              {loading || loadError ? "—" : totals.active}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Belum selesai dibayar
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-[rgb(var(--btp-border))] px-1 py-3 sm:border-b-0 sm:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/[0.07] btp-warning-readable-text ring-1 ring-amber-400/15">
            <Wallet size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Dibayar Sebagian
            </p>
            <p className="number-display mt-1 text-lg font-black btp-warning-readable-text">
              {loading || loadError ? "—" : totals.partial}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Nota memiliki cicilan
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 px-1 py-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-500/[0.07] text-orange-300 ring-1 ring-orange-400/15">
            <Clock3 size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Terlambat
            </p>
            <p className="number-display mt-1 text-lg font-black text-orange-300">
              {loading || loadError ? "—" : totals.overdue}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Melewati jatuh tempo
            </p>
          </div>
        </div>
      </section>

      <section className="studio-debt-priority grid gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.74)] p-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-rose-400/15 bg-rose-500/[0.045] p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-rose-300">
              Perlu Segera Dibayar
            </p>
            <Clock3 size={15} className="text-rose-300" />
          </div>
          <p className="number-display mt-2 text-lg font-black text-rose-300">
            {loading || loadError ? "—" : formatRupiah(prioritySummary.immediate_amount)}
          </p>
          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {loading || loadError ? "—" : prioritySummary.immediate_count} nota · {loading || loadError ? "—" : prioritySummary.critical_count} kritis · {loading || loadError ? "—" : prioritySummary.high_count} tinggi
          </p>
        </div>

        <div className="rounded-xl border border-amber-400/15 bg-amber-500/[0.045] p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[9px] font-black uppercase tracking-[0.11em] btp-warning-readable-text">
              Jatuh Tempo ≤ 7 Hari
            </p>
            <CalendarDays size={15} className="btp-warning-readable-text" />
          </div>
          <p className="number-display mt-2 text-lg font-black btp-warning-readable-text">
            {loading || loadError ? "—" : formatRupiah(prioritySummary.due_next_7_days_amount)}
          </p>
          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {loading || loadError ? "—" : prioritySummary.due_next_7_days_count} nota · terlama {loading || loadError ? "—" : prioritySummary.oldest_overdue_days} hari
          </p>
        </div>

        <div className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-primary))]">
              Dana Usaha Tercatat
            </p>
            <Banknote size={15} className="text-[rgb(var(--btp-primary))]" />
          </div>
          <p className="number-display mt-2 text-lg font-black text-[rgb(var(--btp-primary))]">
            {loading || loadError ? "—" : formatRupiah(liquidity.total_recorded_funds)}
          </p>
          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            Cakupan 7 hari {loading || loadError ? "—" : Math.round(liquidity.coverage_ratio * 100)}%
          </p>
        </div>

        <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] p-3">
          <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
            Sumber Dana
          </p>
          <div className="mt-2 space-y-1.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            <div className="flex items-center justify-between gap-3">
              <span>Kas Laci</span>
              <strong className="number-display text-[rgb(var(--btp-text-muted))]">{loading || loadError ? "—" : formatRupiah(liquidity.cash_drawer)}</strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Kas Simpanan</span>
              <strong className="number-display text-[rgb(var(--btp-text-muted))]">{loading || loadError ? "—" : formatRupiah(liquidity.cash_storage)}</strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Rekening Usaha</span>
              <strong className="number-display text-[rgb(var(--btp-text-muted))]">{loading || loadError ? "—" : formatRupiah(liquidity.business_bank)}</strong>
            </div>
          </div>
          {liquidity.funding_gap > 0 && (
            <p className="mt-2 text-[9px] font-black text-rose-300">
              Gap 7 hari {loading || loadError ? "—" : formatRupiah(liquidity.funding_gap)}
            </p>
          )}
        </div>
      </section>

      <section className="live6-search-first supplier-debt-data-board btp-redesign-section space-y-4 rounded-2xl border p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search
              size={15}
              className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]"
            />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Cari supplier atau nomor nota..."
              className="btp-redesign-input h-10 w-full rounded-xl border pl-8 pr-9 text-xs font-bold outline-none transition"
            />

            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text-muted))]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {filteredDebts.length} nota ditemukan
            </p>

            <div ref={sortRef} className="relative">
              <button
                type="button"
                aria-expanded={sortOpen}
                onClick={() => setSortOpen((current) => !current)}
                className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[10px] font-black transition ${
                  sortOpen
                    ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"
                    : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))] hover:border-[rgb(var(--btp-border))] hover:text-[rgb(var(--btp-text))]"
                }`}
              >
                <ArrowDown size={13} />
                {activeSort.label}
                <ChevronDown
                  size={13}
                  className={`transition-transform ${
                    sortOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {sortOpen && (
                <div className="supplier-debt-dropdown-enter absolute right-0 z-50 mt-2 w-[285px] overflow-hidden supplier-debt-panel rounded-2xl border p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
                  {SORT_OPTIONS.map((option) => {
                    const active = sortValue === option.value;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setSortValue(option.value);
                          setSortOpen(false);
                          setPage(1);
                        }}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                          active
                            ? "bg-[rgb(var(--btp-primary-soft))]"
                            : "hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-black ${
                              active
                                ? "text-[rgb(var(--btp-primary))]"
                                : "text-[rgb(var(--btp-text-muted))]"
                            }`}
                          >
                            {option.label}
                          </span>
                          <span className="mt-1 block text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {option.note}
                          </span>
                        </span>

                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            active
                              ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] text-[rgb(var(--btp-primary-foreground))]"
                              : "text-transparent"
                          }`}
                        >
                          <Check size={13} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="live6-status-filters flex gap-1 overflow-x-auto border-b border-[rgb(var(--btp-border))]">
          {FILTER_OPTIONS.map((option) => {
            const active = option.value === statusFilter;

            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter(option.value);
                  setPage(1);
                }}
                className={`relative shrink-0 cursor-pointer px-2.5 py-2.5 text-[11px] font-black transition ${
                  active
                    ? "text-[rgb(var(--btp-primary))]"
                    : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                }`}
              >
                {option.label}

                <span
                  className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] transition-all duration-200 ${
                    active
                      ? "scale-x-100 opacity-100"
                      : "scale-x-0 opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>

      {visibleDebts.length === 0 ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] px-6 text-center">
          <CheckCircle2 size={22} className="btp-success-readable-text/70" />
          <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
            Hutang supplier tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Tidak ada nota yang sesuai dengan pencarian dan filter.
          </p>
        </div>
      ) : (
        <>
          <div className="studio-debt-table hidden border-y border-[rgb(var(--btp-border))] lg:block">
            <table className="w-full table-fixed text-left">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[12%]" />
                <col className="w-[12%]" />
                <col className="w-[14%]" />
                <col className="w-[15%]" />
                <col className="w-[11%]" />
                <col className="w-[8%]" />
                <col className="w-[10%]" />
              </colgroup>

              <thead className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur">
                <tr className="border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  <th className="px-2.5 py-2.5">Supplier</th>
                  <th className="px-2.5 py-2.5">Nota</th>
                  <th className="px-2.5 py-2.5">Jatuh Tempo</th>
                  <th className="px-2.5 py-2.5">Prioritas</th>
                  <th className="px-2.5 py-2.5">Pembayaran</th>
                  <th className="px-2.5 py-2.5 text-right">Sisa</th>
                  <th className="px-2.5 py-2.5 text-center">Status</th>
                  <th className="px-2 py-3 text-right">Aksi</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-white/[0.06]">
                {visibleDebts.map((debt) => {
                  const progress = getPaymentProgress(debt);
                  const overdue = isDebtOverdue(debt);
                  const dueLabel = getDueLabel(debt);

                  return (
                    <tr
                      key={debt.id}
                      className="group transition duration-150 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    >
                      <td className="px-2.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                            <Truck size={15} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-[rgb(var(--btp-text))] group-hover:text-[rgb(var(--btp-text))]">
                              {debt.supplier_name}
                            </p>
                            <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Pembelian {formatDate(debt.purchase_date)}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/purchases/${debt.id}`)
                          }
                          className="min-w-0 cursor-pointer text-left"
                        >
                          <p className="truncate text-xs font-black text-[rgb(var(--btp-primary))] transition hover:text-[rgb(var(--btp-primary))]">
                            {debt.supplier_invoice}
                          </p>
                        </button>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <p
                          className={`truncate text-xs font-black ${
                            overdue
                              ? "text-rose-300"
                              : dueLabel === "Hari ini" ||
                                dueLabel === "Besok"
                              ? "btp-warning-readable-text"
                              : "text-[rgb(var(--btp-text-muted))]"
                          }`}
                        >
                          {dueLabel}
                        </p>
                        <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {formatDate(debt.due_date)}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <span
                          className={`inline-flex rounded-lg px-2 py-1 text-[8px] font-black uppercase tracking-[0.06em] ${getPriorityClass(
                            debt.payment_priority.level,
                          )}`}
                        >
                          {getPriorityLabel(debt.payment_priority.level)} · {debt.payment_priority.score}
                        </span>
                        <p
                          className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]"
                          title={debt.payment_priority.reasons.join(" · ")}
                        >
                          {debt.payment_priority.reasons[0] || "Belum mendesak"}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <div className="min-w-0">
                          <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
                            <p className="min-w-0 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {formatRupiah(debt.paid_amount)} dari{" "}
                              {formatRupiah(debt.total_amount)}
                            </p>
                            <span className="number-display shrink-0 text-[9px] font-black text-[rgb(var(--btp-text-muted))]">
                              {progress}%
                            </span>
                          </div>

                          <div className="h-1.5 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                            <div
                              className={`h-full rounded-full ${
                                debt.status === "PAID"
                                  ? "bg-emerald-400"
                                  : debt.status === "PARTIAL"
                                  ? "bg-amber-400"
                                  : "bg-rose-400"
                              }`}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 text-right">
                        <p className="number-display truncate text-xs font-black text-rose-300">
                          {formatRupiah(debt.remaining_amount)}
                        </p>
                      </td>

                      <td className="px-2.5 py-2.5 text-center">
                        <span
                          className={`inline-flex max-w-full truncate rounded-lg px-2 py-1 text-[8px] font-black uppercase tracking-[0.06em] ${getStatusClass(
                            debt.status,
                          )}`}
                        >
                          {getStatusLabel(debt.status)}
                        </span>
                      </td>

                      <td
                        className="relative px-2 py-3 text-right"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div
                          ref={
                            openMenuId === debt.id
                              ? actionMenuRef
                              : null
                          }
                          className="studio-debt-actions relative inline-flex"
                        >
                          {debt.status !== "PAID" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPaymentModal(debt, false)
                                    }
                                    className="studio-debt-pay"
                                  >
                                    <Wallet
                                      size={14}
                                      className="studio-debt-pay-icon"
                                    />
                                    Bayar
                                  </button>
                          )}
                          <button
                            type="button"
                            aria-label="Aksi tagihan lainnya"
                            aria-expanded={openMenuId === debt.id}
                            onClick={() =>
                              setOpenMenuId((current) =>
                                current === debt.id
                                  ? null
                                  : debt.id,
                              )
                            }
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                          >
                            <MoreHorizontal size={16} aria-hidden="true" />
                          </button>

                          {openMenuId === debt.id && (
                            <div className="supplier-debt-dropdown-enter absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden supplier-debt-panel rounded-2xl border p-1.5 text-left shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryDebt(debt);
                                  setOpenMenuId(null);
                                }}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <History
                                  size={14}
                                  className="text-[rgb(var(--btp-primary))]"
                                />
                                History Pembayaran
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  navigate(`/purchases/${debt.id}`);
                                }}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <Eye
                                  size={14}
                                  className="text-[rgb(var(--btp-primary))]"
                                />
                                Detail Pembelian
                              </button>

                              {debt.status !== "PAID" && (
                                <>
                                  <div className="my-1 h-px bg-[rgb(var(--btp-surface-2)/0.58)]" />



                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPaymentModal(debt, true)
                                    }
                                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold btp-success-readable-text transition hover:bg-[rgb(var(--btp-success-readable-soft))]"
                                  >
                                    <CheckCircle2 size={14} />
                                    Bayar Lunas
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="studio-debt-cards divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))] lg:hidden">
            {visibleDebts.map((debt) => {
              const progress = getPaymentProgress(debt);
              const overdue = isDebtOverdue(debt);
              const dueLabel = getDueLabel(debt);

              return (
                <article key={debt.id} className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                        {debt.supplier_name}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/purchases/${debt.id}`)
                        }
                        className="mt-1 cursor-pointer text-[10px] font-black text-[rgb(var(--btp-primary))]"
                      >
                        {debt.supplier_invoice}
                      </button>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span
                        className={`rounded-lg px-2 py-1 text-[8px] font-black uppercase ${getPriorityClass(
                          debt.payment_priority.level,
                        )}`}
                      >
                        {getPriorityLabel(debt.payment_priority.level)} · {debt.payment_priority.score}
                      </span>
                      <span
                        className={`rounded-lg px-2 py-1 text-[8px] font-black uppercase ${getStatusClass(
                          debt.status,
                        )}`}
                      >
                        {getStatusLabel(debt.status)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-[10px]">
                    <div>
                      <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                        Jatuh Tempo
                      </p>
                      <p
                        className={`mt-1 font-black ${
                          overdue
                            ? "text-rose-300"
                            : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {dueLabel}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                        Sisa Hutang
                      </p>
                      <p className="number-display mt-1 font-black text-rose-300">
                        {formatRupiah(debt.remaining_amount)}
                      </p>
                    </div>
                  </div>

                  {debt.payment_priority.reasons.length > 0 && (
                    <p className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-3 py-2 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                      {debt.payment_priority.reasons.join(" · ")}
                    </p>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-3 text-[9px]">
                      <span className="truncate font-semibold text-[rgb(var(--btp-text-soft))]">
                        {formatRupiah(debt.paid_amount)} dari{" "}
                        {formatRupiah(debt.total_amount)}
                      </span>
                      <span className="number-display shrink-0 font-black text-[rgb(var(--btp-text-muted))]">
                        {progress}%
                      </span>
                    </div>

                    <div className="h-1.5 overflow-hidden rounded-full bg-[rgb(var(--btp-surface-2)/0.58)]">
                      <div
                        className={`h-full rounded-full ${
                          debt.status === "PAID"
                            ? "bg-emerald-400"
                            : debt.status === "PARTIAL"
                            ? "bg-amber-400"
                            : "bg-rose-400"
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setHistoryDebt(debt)}
                      className="min-h-9 cursor-pointer supplier-debt-soft-panel rounded-xl border px-3 text-[9px] font-black text-[rgb(var(--btp-text-muted))]"
                    >
                      History
                    </button>

                    {debt.status !== "PAID" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openPaymentModal(debt, false)
                          }
                          className="min-h-9 cursor-pointer supplier-debt-soft-panel rounded-xl border px-3 text-[9px] font-black text-[rgb(var(--btp-text-muted))]"
                        >
                          Bayar
                        </button>

                        <button
                          type="button"
                          onClick={() => openPaymentModal(debt, true)}
                          className="min-h-9 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-3 text-[9px] font-black text-[rgb(var(--btp-primary-foreground))]"
                        >
                          Lunas
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {filteredDebts.length > 0 && (
        <footer className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
            Menampilkan {(safePage - 1) * ROWS_PER_PAGE + 1}–
            {Math.min(
              safePage * ROWS_PER_PAGE,
              filteredDebts.length,
            )}{" "}
            dari {filteredDebts.length} nota
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
              }
              disabled={safePage <= 1}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowLeft size={14} />
            </button>

            <span className="min-w-20 text-center text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
              {safePage} / {totalPages}
            </span>

            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.min(totalPages, current + 1),
                )
              }
              disabled={safePage >= totalPages}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      )}

      {historyDebt &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-debts-portal forma-dialog-backdrop supplier-debt-modal-shell supplier-debt-solid-modal-shell btp-modal-overlay fixed inset-0 z-[2147483000] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Tutup history pembayaran"
              onClick={() => setHistoryDebt(null)}
              className="supplier-debt-backdrop-enter absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-[4px]"
            />

            <div className="supplier-debt-solid-modal-panel supplier-debt-history-modal-panel supplier-debt-modal-enter relative z-10 my-auto flex max-h-[min(720px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    History Pembayaran Supplier
                  </p>
                  <h2 className="mt-1.5 text-lg font-black text-[rgb(var(--btp-text))]">
                    {historyDebt.supplier_name}
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {historyDebt.supplier_invoice} ·{" "}
                    {historyDebt.payment_history.length} pembayaran
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setHistoryDebt(null)}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mb-5 grid grid-cols-3 divide-x divide-white/[0.07] border-y border-[rgb(var(--btp-border))] py-3">
                  <div className="pr-3">
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Total
                    </p>
                    <p className="number-display mt-1.5 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                      {formatRupiah(historyDebt.total_amount)}
                    </p>
                  </div>

                  <div className="px-3">
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Dibayar
                    </p>
                    <p className="number-display mt-1.5 text-xs font-black btp-success-readable-text">
                      {formatRupiah(historyDebt.paid_amount)}
                    </p>
                  </div>

                  <div className="pl-3">
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Sisa
                    </p>
                    <p className="number-display mt-1.5 text-xs font-black text-rose-300">
                      {formatRupiah(historyDebt.remaining_amount)}
                    </p>
                  </div>
                </div>

                {historyDebt.payment_history.length === 0 ? (
                  <div className="flex min-h-[300px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] text-center">
                    <History size={21} className="text-[rgb(var(--btp-text-soft))]" />
                    <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
                      Belum ada history pembayaran
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                    {historyDebt.payment_history.map(
                      (payment, index) => {
                        const legacyReturnCredit =
                          payment.payment_method === "LEGACY_RETURN_CREDIT";

                        const returnCredit =
                          legacyReturnCredit ||
                          payment.payment_method === "SUPPLIER_RETURN_CREDIT";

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
                                  ? legacyReturnCredit
                                    ? "Potongan Retur Legacy"
                                    : "Potong Nota Retur Supplier"
                                  : payment.payment_method || "-"}
                              </p>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {formatDateTime(
                                  payment.payment_date,
                                )}
                              </p>
                              <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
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
                                  {legacyReturnCredit ? "RETUR LEGACY" : "CREDIT RETUR"}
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
              </div>

              <footer className="flex shrink-0 justify-end border-t border-[rgb(var(--btp-border))] p-4">
                <button
                  type="button"
                  onClick={() => setHistoryDebt(null)}
                  className="min-h-10 cursor-pointer rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] px-5 text-[10px] font-black text-[rgb(var(--btp-text))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                >
                  Tutup
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}

      {selectedDebt &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-debts-portal forma-dialog-backdrop supplier-debt-modal-shell supplier-debt-solid-modal-shell btp-modal-overlay fixed inset-0 z-[2147483000] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Tutup form pembayaran"
              onClick={closePaymentModal}
              className="supplier-debt-backdrop-enter absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-[4px]"
            />

            <div className="supplier-debt-solid-modal-panel supplier-debt-payment-modal-panel live6-debt-payment supplier-debt-modal-enter relative z-10 my-auto flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    Supplier Payment
                  </p>
                  <h2 className="mt-1.5 text-lg font-black text-[rgb(var(--btp-text))]">
                    Pembayaran Hutang Supplier
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {selectedDebt.supplier_name} ·{" "}
                    {selectedDebt.supplier_invoice}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closePaymentModal}
                  disabled={paymentSaving}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="studio-payment-progress" aria-label="Tahap pembayaran">
                <span aria-current={paymentStep === "FORM" ? "step" : undefined}>Isi pembayaran</span>
                <span aria-hidden="true">→</span>
                <span aria-current={paymentStep === "REVIEW" ? "step" : undefined}>Review & konfirmasi</span>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {paymentStep === "FORM" ? (
                  <div className="space-y-5">
                    <div className="studio-payment-amounts grid grid-cols-3 divide-x divide-white/[0.07] border-y border-[rgb(var(--btp-border))] py-3">
                      <div className="pr-3">
                        <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                          Total Nota
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                          {formatRupiah(selectedDebt.total_amount)}
                        </p>
                      </div>

                      <div className="px-3">
                        <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                          Sudah Dibayar
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black btp-success-readable-text">
                          {formatRupiah(selectedDebt.paid_amount)}
                        </p>
                      </div>

                      <div className="pl-3">
                        <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                          Sisa Hutang
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black text-rose-300">
                          {formatRupiah(selectedDebt.remaining_amount)}
                        </p>
                      </div>
                    </div>

                    <div className="studio-payment-fields grid gap-x-5 gap-y-4 md:grid-cols-2">
                      <label>
                        <FieldLabel required>
                          {paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                            ? "Nominal Potongan Retur"
                            : "Nominal Pembayaran"}
                        </FieldLabel>
                        <div className="flex h-[54px] items-center supplier-debt-soft-panel rounded-xl border px-3.5 transition focus-within:border-[rgb(var(--btp-primary-border))]">
                          <span className="mr-2.5 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                            Rp
                          </span>
                          <input
                            autoFocus
                            type="text"
                            inputMode="numeric"
                            value={formatNumberInput(
                              paymentForm.payment_amount,
                            )}
                            onChange={(event) =>
                              setPaymentForm((current) => ({
                                ...current,
                                payment_amount: parseNumberInput(
                                  event.target.value,
                                ),
                              }))
                            }
                            placeholder="0"
                            className="number-display w-full bg-transparent text-xl font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                          />
                        </div>
                      </label>

                      <label>
                        <FieldLabel required>Tanggal dan Jam</FieldLabel>
                        <div className="relative">
                          <CalendarDays
                            size={14}
                            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]"
                          />
                          <input
                            type="datetime-local"
                            value={paymentForm.payment_date}
                            onChange={(event) =>
                              setPaymentForm((current) => ({
                                ...current,
                                payment_date: event.target.value,
                              }))
                            }
                            className="h-[54px] w-full supplier-debt-soft-panel rounded-xl border pl-10 pr-3 text-xs font-bold text-[rgb(var(--btp-text-muted))] outline-none transition focus:border-[rgb(var(--btp-primary-border))]"
                          />
                        </div>
                      </label>

                      <div>
                        <FieldLabel required>Metode Pembayaran</FieldLabel>
                        <CustomDropdown
                          value={paymentForm.payment_method}
                          options={PAYMENT_METHOD_OPTIONS}
                          onChange={(value) =>
                            setPaymentForm((current) => ({
                              ...current,
                              payment_method: value,
                            }))
                          }
                        />
                      </div>

                      {paymentForm.payment_method === "CASH" && (
                        <div>
                          <FieldLabel required>Sumber Cash</FieldLabel>
                          <CustomDropdown
                            value={paymentForm.cash_source}
                            options={CASH_SOURCE_OPTIONS}
                            onChange={(value) =>
                              setPaymentForm((current) => ({
                                ...current,
                                cash_source: value,
                              }))
                            }
                          />
                        </div>
                      )}

                      <label>
                        <FieldLabel>
                          {paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                            ? "Bukti / Nota Potongan"
                            : "Bukti Pembayaran"}
                        </FieldLabel>
                        <span className="flex min-h-[54px] cursor-pointer items-center gap-3 rounded-xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3.5 transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-primary-soft))]">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-soft))]">
                            <Upload size={14} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                              {paymentForm.proof_image?.name ||
                                "Pilih gambar bukti"}
                            </span>
                            <span className="mt-0.5 block text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              JPG, PNG, atau WEBP
                            </span>
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(event) =>
                              setPaymentForm((current) => ({
                                ...current,
                                proof_image:
                                  event.target.files?.[0] || null,
                              }))
                            }
                            className="hidden"
                          />
                        </span>
                      </label>

                      <label className="md:col-span-2">
                        <FieldLabel>Catatan</FieldLabel>
                        <textarea
                          rows={3}
                          value={paymentForm.notes}
                          onChange={(event) =>
                            setPaymentForm((current) => ({
                              ...current,
                              notes: event.target.value,
                            }))
                          }
                          placeholder={
                            paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                              ? "Contoh: Potongan retur barang dari nota sebelum Bubiq. Nomor referensi supplier..."
                              : "Catatan pembayaran supplier..."
                          }
                          className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                        />
                      </label>
                    </div>

                    {paymentForm.payment_amount > 0 && (
                      <div className="flex items-start gap-3 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-3.5">
                        <Banknote
                          size={15}
                          className="mt-0.5 shrink-0 text-[rgb(var(--btp-primary))]"
                        />
                        <p className="text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                          {paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                            ? "Potongan ini tidak mengurangi kas dan tidak mengubah stok. Sisa hutang menjadi "
                            : "Setelah pembayaran ini, sisa hutang menjadi "}
                          <span className="number-display font-black text-[rgb(var(--btp-primary))]">
                            {formatRupiah(
                              Number(selectedDebt.remaining_amount) -
                                paymentForm.payment_amount,
                            )}
                          </span>
                          .
                          <span className="number-display font-black text-[rgb(var(--btp-primary))]">
                            {formatRupiah(
                              Number(selectedDebt.remaining_amount) -
                                paymentForm.payment_amount,
                            )}
                          </span>
                          .
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                      <div className="flex items-start gap-3">
                        <Banknote
                          size={18}
                          className="mt-0.5 shrink-0 text-[rgb(var(--btp-primary))]"
                        />
                        <div>
                          <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                            Review pembayaran sebelum disimpan
                          </p>
                          <p className="mt-1 text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                            {paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                              ? "Hanya sisa hutang supplier yang berkurang. Kas, rekening, stok, omzet, dan profit tidak berubah."
                              : "Setelah disimpan, hutang supplier dan sumber dana akan langsung diperbarui."}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <ReviewRow
                        label="Nota Supplier"
                        value={selectedDebt.supplier_invoice}
                      />
                      <ReviewRow
                        label="Supplier"
                        value={selectedDebt.supplier_name}
                      />
                      <ReviewRow
                        label={
                          paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                            ? "Nominal Potongan"
                            : "Nominal Bayar"
                        }
                        value={formatRupiah(paymentForm.payment_amount)}
                        accent="success"
                      />
                      <ReviewRow
                        label="Sisa Setelah Bayar"
                        value={formatRupiah(
                          Number(selectedDebt.remaining_amount) -
                            paymentForm.payment_amount,
                        )}
                        accent={
                          Number(selectedDebt.remaining_amount) -
                            paymentForm.payment_amount >
                          0
                            ? "warning"
                            : "success"
                        }
                      />
                      <ReviewRow
                        label="Metode"
                        value={paymentForm.payment_method}
                      />
                      <ReviewRow
                        label="Sumber Dana"
                        value={
                          paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                            ? "Tidak ada arus kas"
                            : paymentForm.payment_method === "CASH"
                              ? CASH_SOURCE_OPTIONS.find(
                                  (option) =>
                                    option.value === paymentForm.cash_source,
                                )?.label || paymentForm.cash_source
                              : "Rekening Usaha"
                        }
                      />
                      <ReviewRow
                        label="Tanggal"
                        value={formatDateTime(paymentForm.payment_date)}
                      />
                      <ReviewRow
                        label="Bukti"
                        value={paymentForm.proof_image?.name || "Tanpa bukti"}
                      />
                    </div>

                    {paymentForm.notes.trim() && (
                      <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-4">
                        <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                          Catatan
                        </p>
                        <p className="mt-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                          {paymentForm.notes}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-4 sm:flex-row sm:justify-end">
                {paymentStep === "REVIEW" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPaymentStep("FORM")}
                      disabled={paymentSaving}
                      className="min-h-10 cursor-pointer supplier-debt-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Kembali Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSubmitPayment()}
                      disabled={paymentSaving}
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <CreditCard size={14} />
                      {paymentSaving
                        ? "Menyimpan..."
                        : paymentForm.payment_method === "LEGACY_RETURN_CREDIT"
                          ? "Simpan Potongan Retur"
                          : "Simpan Pembayaran"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={closePaymentModal}
                      disabled={paymentSaving}
                      className="min-h-10 cursor-pointer supplier-debt-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Batal
                    </button>

                    <button
                      type="button"
                      onClick={goToPaymentReview}
                      disabled={paymentSaving}
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowRight size={14} />
                      Lanjut Review
                    </button>
                  </>
                )}
              </footer>
            </div>
          </div>,
          document.body,
        )}
    </main>
  );
}