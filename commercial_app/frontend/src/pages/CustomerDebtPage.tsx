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
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  AlertTriangle,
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
  ShieldAlert,
  Upload,
  UserRound,
  Wallet,
  X,
} from "lucide-react";

import api from "../api/api";
import "./customer-debt-focus.css";
import { getPaymentIdempotencyKey, clearPaymentIdempotencyKey } from "../utils/paymentIdempotency";
import { useRememberedListState } from "../hooks/useRememberedListState";
import SecurePaymentProofLink from "../components/SecurePaymentProofLink";
import { useToast } from "../components/ui/toast-context";

/*
 * CustomerDebtPage manual theme cleanup v1:
 * - Debt cards, filters, table, status badges, and modal use theme-aware surfaces.
 * - Due/overdue/warning colors use readable semantic tones in light mode.
 * - Page dropdowns stay below MainLayout dropdowns.
 */

type CustomerDebtStatus = "UNPAID" | "PARTIAL" | "PAID";
type DebtPriorityLevel =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "SETTLED";

type DebtCollectionPriority = {
  level: DebtPriorityLevel;
  score: number;
  due_state: string;
  overdue_days: number;
  age_days: number;
  days_until_due: number | null;
  days_since_last_payment: number | null;
  last_payment_at: string | null;
  has_payment_history: boolean;
  unpaid_ratio: number;
  customer_active_debt: number;
  customer_active_invoice_count: number;
  customer_historical_late_count: number;
  reasons: string[];
};

type DebtPrioritySummary = {
  immediate_count: number;
  immediate_amount: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  overdue_count: number;
  no_payment_count: number;
  oldest_overdue_days: number;
};

type DebtFilter =
  | "ALL"
  | "UNPAID"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE"
  | "PRIORITY";

type RawSale = {
  id: number;
  customer_id?: number | null;
  customer_name?: string | null;
  customers?: {
    id?: number;
    customer_name?: string | null;
    phone?: string | null;
  } | null;
  invoice_number?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  grand_total?: number | string | null;
  total_amount?: number | string | null;
  paid_amount?: number | string | null;

  manual_hpp_amount?: number | string | null;
  manual_hpp_note?: string | null;
  is_legacy_debt?: boolean | null;

  item_count?: number | string | null;
  sale_items?: unknown[];
  _count?: {
    sale_items?: number | null;
  };

  financial_summary?: {
    finalRevenue: number;
    totalPaid: number;
    remainingDebt: number;
  };
  remaining_amount?: number | string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  markup_total?: number | string | null;
  markup_payment_mode?: string | null;
  markup_received_amount?: number | string | null;
  collection_priority?: DebtCollectionPriority | null;
  customer_payments?: {
    id: number;
    payment_amount?: number | string | null;
    payment_date?: string | null;
    payment_method?: string | null;
    notes?: string | null;
    proof_image?: string | null;
  }[];
};

type CustomerPaymentHistory = {
  id: number;
  payment_amount: number;
  payment_date?: string | null;
  payment_method?: string | null;
  notes?: string | null;
  proof_image?: string | null;
};

type CustomerDebt = {
  id: number;
  customer_id?: number | null;
  customer_name: string;
  customer_phone?: string | null;
  invoice_number: string;
  sale_date: string;
  due_date?: string | null;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: CustomerDebtStatus;
  has_legacy_markup: boolean;
  manual_hpp_amount: number;
  manual_hpp_note?: string | null;
  is_legacy_debt: boolean;
  item_count: number;
  collection_priority: DebtCollectionPriority;
  payment_history: CustomerPaymentHistory[];
};

type SortValue =
  | "PRIORITY_DESC"
  | "DUE_ASC"
  | "CUSTOMER_ASC"
  | "TOTAL_DESC"
  | "REMAINING_DESC";

type PaymentMethod = "CASH" | "TRANSFER" | "QRIS" | "DEBIT";
type PaymentMethodSelection = PaymentMethod | "";

type PaymentMethodOption = {
  value: PaymentMethod;
  label: string;
  note: string;
};

const ROWS_PER_PAGE = 10;

const FILTER_OPTIONS: {
  value: DebtFilter;
  label: string;
}[] = [
  { value: "ALL", label: "Semua" },
  { value: "PRIORITY", label: "Perlu Ditagih" },
  { value: "UNPAID", label: "Belum Lunas" },
  { value: "PARTIAL", label: "Sebagian" },
  { value: "OVERDUE", label: "Terlambat" },
  { value: "PAID", label: "Lunas" },
];

const CUSTOMER_DEBT_SORT_OPTIONS: {
  value: SortValue;
  label: string;
  note: string;
}[] = [
  {
    value: "PRIORITY_DESC",
    label: "Prioritas Penagihan",
    note: "Risiko tertinggi dan nominal terbesar lebih dahulu",
  },
  {
    value: "DUE_ASC",
    label: "Jatuh Tempo Terdekat",
    note: "Invoice yang perlu ditagih lebih dahulu",
  },
  {
    value: "CUSTOMER_ASC",
    label: "Nama Customer A–Z",
    note: "Urutkan berdasarkan nama customer",
  },
  {
    value: "TOTAL_DESC",
    label: "Nilai Invoice Terbesar",
    note: "Total invoice terbesar",
  },
  {
    value: "REMAINING_DESC",
    label: "Sisa Piutang Terbesar",
    note: "Outstanding customer terbesar",
  },
];

const PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = [
  {
    value: "CASH",
    label: "Cash",
    note: "Pembayaran tunai customer",
  },
  {
    value: "TRANSFER",
    label: "Transfer",
    note: "Transfer ke rekening toko",
  },
  {
    value: "QRIS",
    label: "QRIS",
    note: "Pembayaran digital melalui QRIS",
  },
  {
    value: "DEBIT",
    label: "Debit / EDC",
    note: "Pembayaran menggunakan kartu",
  },
];

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumberInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(value);
}

function parseNumberInput(value: string) {
  return Number(value.replace(/\D/g, "")) || 0;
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

function getPaymentProgress(debt: CustomerDebt) {
  if (!debt.total_amount) return 0;

  return Math.min(
    100,
    Math.round((debt.paid_amount / debt.total_amount) * 100),
  );
}

function isOverdueDebt(debt: CustomerDebt) {
  if (!debt.due_date || debt.status === "PAID") return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(debt.due_date);
  due.setHours(0, 0, 0, 0);

  return due.getTime() < today.getTime();
}

function getDueLabel(debt: CustomerDebt) {
  if (!debt.due_date) return "Tanpa jatuh tempo";
  if (debt.status === "PAID") return "Selesai";
  if (isOverdueDebt(debt)) return "Terlambat";

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(debt.due_date);
  due.setHours(0, 0, 0, 0);

  const diffDays = Math.ceil(
    (due.getTime() - today.getTime()) / 86_400_000,
  );

  if (diffDays === 0) return "Hari ini";
  if (diffDays === 1) return "Besok";

  return `${diffDays} hari lagi`;
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function getStatusClass(status: CustomerDebtStatus) {
  if (status === "PAID") {
    return "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
  }

  if (status === "PARTIAL") {
    return "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text";
  }

  return "bg-rose-500/10 text-rose-300";
}

function getStatusLabel(status: CustomerDebtStatus) {
  if (status === "PAID") return "Lunas";
  if (status === "PARTIAL") return "Sebagian";
  return "Belum Lunas";
}

function getPriorityLabel(level: DebtPriorityLevel) {
  if (level === "CRITICAL") return "Kritis";
  if (level === "HIGH") return "Tinggi";
  if (level === "MEDIUM") return "Sedang";
  if (level === "LOW") return "Rendah";
  return "Selesai";
}

function getPriorityClass(level: DebtPriorityLevel) {
  if (level === "CRITICAL") {
    return "border-rose-400/25 bg-rose-500/10 text-rose-300";
  }

  if (level === "HIGH") {
    return "border-orange-400/25 bg-orange-500/10 text-orange-300";
  }

  if (level === "MEDIUM") {
    return "border-amber-400/25 bg-amber-500/10 btp-warning-readable-text";
  }

  if (level === "LOW") {
    return "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))]";
  }

  return "border-emerald-400/20 bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
}

const EMPTY_PRIORITY_SUMMARY: DebtPrioritySummary = {
  immediate_count: 0,
  immediate_amount: 0,
  critical_count: 0,
  high_count: 0,
  medium_count: 0,
  low_count: 0,
  overdue_count: 0,
  no_payment_count: 0,
  oldest_overdue_days: 0,
};

function createFallbackPriority(
  remainingAmount: number,
  status: CustomerDebtStatus,
): DebtCollectionPriority {
  return {
    level: status === "PAID" ? "SETTLED" : "LOW",
    score: 0,
    due_state: status === "PAID" ? "SETTLED" : "UPCOMING",
    overdue_days: 0,
    age_days: 0,
    days_until_due: null,
    days_since_last_payment: null,
    last_payment_at: null,
    has_payment_history: status !== "UNPAID",
    unpaid_ratio: remainingAmount > 0 ? 1 : 0,
    customer_active_debt: remainingAmount,
    customer_active_invoice_count: remainingAmount > 0 ? 1 : 0,
    customer_historical_late_count: 0,
    reasons: [],
  };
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

function PaymentMethodDropdown({
  value,
  onChange,
}: {
  value: PaymentMethodSelection;
  onChange: (value: PaymentMethod) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const selected =
    PAYMENT_METHOD_OPTIONS.find((option) => option.value === value) || null;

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
        className={`flex min-h-[54px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
          open
            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
        }`}
      >
        <span className="min-w-0">
          <span
            className={`block truncate text-xs font-black ${
              selected
                ? "text-[rgb(var(--btp-text))]"
                : "text-[rgb(var(--btp-text-soft))]"
            }`}
          >
            {selected?.label || "Pilih metode pembayaran"}
          </span>
          <span className="mt-1 block truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
            {selected?.note || "Tentukan sumber penerimaan dengan benar"}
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
        <div className="debt-dropdown-enter absolute left-0 right-0 z-[120] mt-2 overflow-hidden customer-debt-panel rounded-2xl border p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
          {PAYMENT_METHOD_OPTIONS.map((option) => {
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


function DebtPageSkeleton() {
  return (
    <main className="customer-debt-shell bqfo-customer-debt w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-20 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-[420px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
    </main>
  );
}

/*
 * CustomerDebtPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

/*
 * CustomerDebt solid centered modal fix v9:
 * - History/payment modals are fully opaque and centered.
 * - Backdrop is stronger so page content does not bleed through.
 *
 * CustomerDebt modal center fix v8:
 * - History/payment modals are centered with flex viewport shell.
 * - Modal panel max-height is stable and scrolls internally.
 *
 * CustomerDebt supplier-style sort dropdown fix v7:
 * - Sort dropdown position and design now follows SupplierDebtPage.
 * - Uses sortRef/sortOpen/activeSort inline in filter toolbar.
 *
 * CustomerDebt sort + solid modal fix v6:
 * - Adds sort dropdown like SupplierDebtPage.
 * - History/payment modals use solid panels.
 *
 * CustomerDebt global modal dropdown opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function CustomerDebtPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const sortRef = useRef<HTMLDivElement | null>(null);

  const [debts, setDebts] = useState<CustomerDebt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [prioritySummary, setPrioritySummary] =
    useState<DebtPrioritySummary>(EMPTY_PRIORITY_SUMMARY);
  const [search, setSearch] = useRememberedListState("customer-debts:search", "");
  const [statusFilter, setStatusFilter] =
    useRememberedListState<DebtFilter>("customer-debts:status", "ALL");
  const [sortValue, setSortValue] =
    useRememberedListState<SortValue>("customer-debts:sort", "PRIORITY_DESC");
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useRememberedListState("customer-debts:page", 1);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  const [historyDebt, setHistoryDebt] =
    useState<CustomerDebt | null>(null);

  const [selectedDebt, setSelectedDebt] =
    useState<CustomerDebt | null>(null);
  const [paymentStep, setPaymentStep] =
    useState<"FORM" | "REVIEW">("FORM");
  const [paymentSaving, setPaymentSaving] = useState(false);
  // Tahap 10B-1: blokir klik ganda secara sinkron sebelum React render.
  const paymentSubmitInFlightRef = useRef(false);

  const [paymentForm, setPaymentForm] = useState({
    payment_amount: 0,
    payment_date: getLocalDateTimeInputValue(),
    payment_method: "" as PaymentMethodSelection,
    notes: "",
    proof_image: null as File | null,
  });

  const fetchDebts = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await api.get(
        "/sales/customer-debt-summary",
      );

      const rawData =
        response.data.all_debts ||
        response.data.active_debts ||
        [];

      const normalizedDebts: CustomerDebt[] = (
        rawData as RawSale[]
      ).map((item) => {
        const remainingAmount = Number(
          item.financial_summary?.remainingDebt ??
            item.remaining_amount ??
            0,
        );

        const paidAmount = Number(
          item.financial_summary?.totalPaid ??
            item.paid_amount ??
            0,
        );

        // Historical metadata is informational only; never a payment target.
        const hasLegacyMarkup =
          Number(item.markup_total || 0) !== 0 ||
          Number(item.markup_received_amount || 0) !== 0 ||
          String(item.markup_payment_mode || "").trim().toUpperCase() === "MARKUP_RECEIVED";
        const normalTotal = Number(
          item.financial_summary?.finalRevenue ??
            item.grand_total ??
            item.total_amount ??
            0,
        );

        return {
          id: item.id,
          customer_id:
            item.customer_id || item.customers?.id || null,
          customer_name:
            item.customer_name ||
            item.customers?.customer_name ||
            "Umum",
          customer_phone: item.customers?.phone || null,
          invoice_number: item.invoice_number || "-",
          sale_date: item.created_at
            ? new Date(item.created_at).toISOString().slice(0, 10)
            : "-",
          due_date: item.due_date
            ? new Date(item.due_date).toISOString().slice(0, 10)
            : null,
          total_amount: normalTotal,
          paid_amount: paidAmount,
          remaining_amount: remainingAmount,

          manual_hpp_amount: Number(item.manual_hpp_amount || 0),
          is_legacy_debt: Boolean(item.is_legacy_debt),
          item_count: Number(
            item.item_count ??
              item._count?.sale_items ??
              item.sale_items?.length ??
              0,
          ),
          collection_priority:
            item.collection_priority ||
            createFallbackPriority(
              remainingAmount,
              remainingAmount <= 0
                ? "PAID"
                : paidAmount > 0
                ? "PARTIAL"
                : "UNPAID",
            ),

          has_legacy_markup: hasLegacyMarkup,
          status:
            remainingAmount <= 0
              ? "PAID"
              : paidAmount > 0
              ? "PARTIAL"
              : "UNPAID",
          payment_history: (item.customer_payments || []).map(
            (payment) => ({
              id: payment.id,
              payment_amount: Number(payment.payment_amount || 0),
              payment_date: payment.payment_date || null,
              payment_method: payment.payment_method || null,
              notes: payment.notes || null,
              proof_image: payment.proof_image || null,
            }),
          ),
        };
      });

      setDebts(normalizedDebts);
      setPrioritySummary(
        response.data.collection_priority_summary ||
          EMPTY_PRIORITY_SUMMARY,
      );
    } catch (error) {
      console.error("Gagal mengambil piutang customer:", error);
      setLoadError(
        getApiMessage(
          error,
          "Data piutang customer belum dapat dimuat.",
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
      if (
        actionMenuRef.current &&
        !actionMenuRef.current.contains(event.target as Node)
      ) {
        setOpenMenuId(null);
      }

      if (
        sortRef.current &&
        !sortRef.current.contains(event.target as Node)
      ) {
        setSortOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      setOpenMenuId(null);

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

  const filteredDebts = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const result = debts.filter((debt) => {
      const matchesSearch = [
        debt.customer_name,
        debt.customer_phone,
        debt.invoice_number,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;

      if (statusFilter === "OVERDUE") {
        return isOverdueDebt(debt);
      }

      if (statusFilter === "PRIORITY") {
        return (
          debt.collection_priority.level === "CRITICAL" ||
          debt.collection_priority.level === "HIGH"
        );
      }

      if (statusFilter === "ALL") return true;

      return debt.status === statusFilter;
    });

    return [...result].sort((a, b) => {
      if (sortValue === "PRIORITY_DESC") {
        const scoreDifference =
          b.collection_priority.score - a.collection_priority.score;

        if (scoreDifference !== 0) return scoreDifference;

        const overdueDifference =
          b.collection_priority.overdue_days -
          a.collection_priority.overdue_days;

        if (overdueDifference !== 0) return overdueDifference;

        return b.remaining_amount - a.remaining_amount;
      }

      if (sortValue === "CUSTOMER_ASC") {
        return a.customer_name.localeCompare(b.customer_name, "id");
      }

      if (sortValue === "TOTAL_DESC") {
        return Number(b.total_amount || 0) - Number(a.total_amount || 0);
      }

      if (sortValue === "REMAINING_DESC") {
        return Number(b.remaining_amount || 0) - Number(a.remaining_amount || 0);
      }

      const aTime = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;

      return aTime - bTime;
    });
  }, [debts, search, sortValue, statusFilter]);

  const totals = useMemo(() => {
    return {
      debt: debts.reduce(
        (sum, debt) => sum + Number(debt.remaining_amount || 0),
        0,
      ),
      active: debts.filter((debt) => debt.status !== "PAID")
        .length,
      partial: debts.filter((debt) => debt.status === "PARTIAL")
        .length,
      overdue: debts.filter(isOverdueDebt).length,
    };
  }, [debts]);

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
    CUSTOMER_DEBT_SORT_OPTIONS.find((option) => option.value === sortValue) ||
    CUSTOMER_DEBT_SORT_OPTIONS[0];

  const openPaymentModal = (
    debt: CustomerDebt,
    isFullPayment = false,
  ) => {
    setSelectedDebt(debt);
    setPaymentStep("FORM");
    setOpenMenuId(null);
    setPaymentForm({
      payment_amount: isFullPayment ? debt.remaining_amount : 0,
      payment_date: getLocalDateTimeInputValue(),
      payment_method: "",
      notes: "",
      proof_image: null,
    });
  };

  const closePaymentModal = () => {
    if (paymentSaving) return;

    setSelectedDebt(null);
    setPaymentStep("FORM");
  };

  const getSelectedDebtPaymentLimit = () => {
    if (!selectedDebt) return 0;

    return selectedDebt.remaining_amount;
  };

  const getSelectedDebtNormalRemainingAfterPayment = () => {
    if (!selectedDebt) return 0;

    const normalPortion = Math.min(
      Number(paymentForm.payment_amount || 0),
      Number(selectedDebt.remaining_amount || 0),
    );

    return Math.max(
      Number(selectedDebt.remaining_amount || 0) - normalPortion,
      0,
    );
  };


  const getSelectedDebtTargetRemainingAfterPayment = () => {
    if (!selectedDebt) return 0;

    return Math.max(
      Number(getSelectedDebtPaymentLimit() || 0) -
        Number(paymentForm.payment_amount || 0),
      0,
    );
  };

  const isPaymentCompletingSelectedDebt = () =>
    Boolean(selectedDebt) &&
    getSelectedDebtTargetRemainingAfterPayment() <= 0 &&
    Number(paymentForm.payment_amount || 0) > 0;

  const getPaymentMethodExplanation = () => {
    if (!paymentForm.payment_method) {
      return "Pilih metode sesuai uang yang benar-benar diterima.";
    }

    if (paymentForm.payment_method !== "CASH") {
      return "Transfer, QRIS, dan Debit langsung masuk Rekening Usaha.";
    }

    if (isPaymentCompletingSelectedDebt()) {
      return "Invoice menjadi lunas. Seluruh akumulasi CASH yang tertahan akan masuk Kas Laci Hari Ini.";
    }

    return "Pembayaran CASH disimpan sebagai uang titipan dan belum masuk Kas Laci sampai invoice lunas.";
  };

  const getPaymentDestinationLabel = () => {
    if (!paymentForm.payment_method) return "Belum dipilih";

    if (paymentForm.payment_method !== "CASH") {
      return "Rekening Usaha";
    }

    return isPaymentCompletingSelectedDebt()
      ? "Kas Laci · seluruh CASH tertahan dilepas"
      : "Ditahan · masuk saat invoice lunas";
  };

  const applyNormalDebtPayment = () => {
    if (!selectedDebt) return;

    setPaymentForm((current) => ({
      ...current,
      payment_amount: selectedDebt.remaining_amount,
    }));
  };

  const validatePaymentForm = () => {
    if (!selectedDebt) return false;

    if (!paymentForm.payment_method) {
      toast.warning(
        "Metode pembayaran belum dipilih",
        "Pilih Cash, Transfer, QRIS, atau Debit sesuai pembayaran customer.",
      );
      return false;
    }

    if (paymentForm.payment_amount <= 0) {
      toast.warning(
        "Nominal pembayaran tidak valid",
        "Masukkan nominal lebih dari nol.",
      );
      return false;
    }

    const paymentLimit = getSelectedDebtPaymentLimit();

    if (paymentForm.payment_amount > Number(paymentLimit || 0)) {
      toast.warning(
        "Pembayaran melebihi batas",
        "Nominal pembayaran melebihi sisa piutang sistem.",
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
      formData.append("notes", paymentSnapshot.notes);

      if (paymentSnapshot.proof_image) {
        formData.append(
          "proof_image",
          paymentSnapshot.proof_image,
        );
      }

      const idempotencyKey = getPaymentIdempotencyKey("customer", debtToPay.id, formData);
      await api.post(`/sales/${debtToPay.id}/pay`, formData, {
        headers: {
          "Content-Type": "multipart/form-data",
          "Idempotency-Key": idempotencyKey,
        },
      });
      clearPaymentIdempotencyKey("customer", debtToPay.id);

      const paymentCompletesDebt =
        paymentSnapshot.payment_amount >=
        debtToPay.remaining_amount;

      const successDescription =
        paymentSnapshot.payment_method === "CASH"
          ? paymentCompletesDebt
            ? "Piutang lunas dan seluruh akumulasi CASH masuk Kas Laci Hari Ini."
            : "Pembayaran CASH tersimpan sebagai uang titipan sampai invoice lunas."
          : "Piutang dan saldo Rekening Usaha sudah diperbarui.";

      toast.success(
        "Pembayaran customer berhasil",
        successDescription,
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
      console.error("Gagal menyimpan pembayaran:", error);
      toast.error(
        "Gagal menyimpan pembayaran",
        getApiMessage(error, "Pembayaran belum berhasil disimpan."),
      );
    } finally {
      paymentSubmitInFlightRef.current = false;
      setPaymentSaving(false);
    }
  };

  if (loading) {
    return <DebtPageSkeleton />;
  }

  return (
    <main className="studio-debts studio-debt-workspace customer-debt-redesign customer-debt-shell debt-page-enter bqfo-customer-debt w-full max-w-none space-y-3">
      <style>{`
        @keyframes debtPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes debtDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes debtModalEnter {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes debtBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .debt-page-enter {
          animation: debtPageEnter 220ms ease-out both;
        }

        .debt-dropdown-enter {
          transform-origin: top;
          animation: debtDropdownEnter 170ms ease-out both;
        }

        .debt-modal-enter {
          animation: debtModalEnter 210ms ease-out both;
        }

        .debt-backdrop-enter {
          animation: debtBackdropEnter 160ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .debt-page-enter,
          .debt-dropdown-enter,
          .debt-modal-enter,
          .debt-backdrop-enter {
            animation: none;
          }
        }
      `}</style>

      <StudioDebtNav />
      <header className="studio-debt-heading flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] pb-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
            Piutang Customer
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Pantau invoice tempo, cicilan, dan status pelunasan.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/customers")}
          className="flex min-h-10 cursor-pointer items-center justify-center gap-2 customer-debt-soft-panel rounded-xl border px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:-translate-y-0.5 hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
        >
          <UserRound size={15} />
          Data Customer
        </button>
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

      <section className="customer-debt-summary btp-redesign-summary grid gap-3 rounded-2xl border p-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 border-b border-[rgb(var(--btp-border))] px-1 py-3 sm:border-r xl:border-b-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/[0.07] text-rose-300 ring-1 ring-rose-400/15">
            <CircleDollarSign size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Total Piutang Aktif
            </p>
            <p className="number-display mt-1 text-lg font-black text-rose-300">
              {loading || loadError ? "—" : formatRupiah(totals.debt)}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Sisa tagihan customer
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-[rgb(var(--btp-border))] px-1 py-3 sm:border-b-0 xl:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
            <ReceiptText size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
              Invoice Aktif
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
              Invoice memiliki cicilan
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

      <section className="studio-debt-priority overflow-hidden rounded-2xl border border-orange-400/20 bg-orange-500/[0.045]">
        <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-300 ring-1 ring-orange-400/20">
              <ShieldAlert size={19} />
            </span>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Prioritas Penagihan
                </h2>
                <span className="rounded-lg border border-rose-400/20 bg-rose-500/10 px-2 py-1 text-[8px] font-black uppercase tracking-[0.08em] text-rose-300">
                  {loading || loadError ? "—" : prioritySummary.immediate_count} perlu segera ditagih
                </span>
              </div>

              <p className="mt-1.5 max-w-3xl text-[10px] font-semibold leading-relaxed text-[rgb(var(--btp-text-soft))]">
                Prioritas dihitung dari keterlambatan, sisa piutang, aktivitas pembayaran,
                dan total invoice aktif customer. Ini hanya rekomendasi dan tidak mengubah data.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("PRIORITY");
              setSortValue("PRIORITY_DESC");
              setPage(1);
            }}
            className="flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-orange-400/20 bg-orange-500/10 px-3 text-[10px] font-black text-orange-300 transition hover:bg-orange-500/15"
          >
            <AlertTriangle size={14} />
            Tampilkan Prioritas
          </button>
        </div>

        <div className="grid border-t border-orange-400/10 sm:grid-cols-2 xl:grid-cols-4">
          <div className="border-b border-orange-400/10 px-4 py-3 sm:border-r xl:border-b-0">
            <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
              Nominal Mendesak
            </p>
            <p className="number-display mt-1 text-sm font-black text-rose-300">
              {loading || loadError ? "—" : formatRupiah(prioritySummary.immediate_amount)}
            </p>
          </div>

          <div className="border-b border-orange-400/10 px-4 py-3 xl:border-b-0 xl:border-r">
            <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
              Kritis / Tinggi
            </p>
            <p className="number-display mt-1 text-sm font-black text-orange-300">
              {loading || loadError ? "—" : prioritySummary.critical_count} / {loading || loadError ? "—" : prioritySummary.high_count}
            </p>
          </div>

          <div className="border-b border-orange-400/10 px-4 py-3 sm:border-b-0 sm:border-r">
            <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
              Belum Pernah Bayar
            </p>
            <p className="number-display mt-1 text-sm font-black btp-warning-readable-text">
              {loading || loadError ? "—" : prioritySummary.no_payment_count} invoice
            </p>
          </div>

          <div className="px-4 py-3">
            <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
              Terlambat Terlama
            </p>
            <p className="number-display mt-1 text-sm font-black text-rose-300">
              {loading || loadError ? "—" : prioritySummary.oldest_overdue_days} hari
            </p>
          </div>
        </div>
      </section>

      <section className="live6-search-first customer-debt-data-board btp-redesign-section space-y-4 rounded-2xl border p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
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
              placeholder="Cari customer, invoice, atau telepon..."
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

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {filteredDebts.length} invoice ditemukan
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
                <div className="supplier-debt-dropdown-enter customer-debt-sort-menu absolute right-0 z-50 mt-2 w-[285px] overflow-hidden supplier-debt-panel rounded-2xl border p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
                  {CUSTOMER_DEBT_SORT_OPTIONS.map((option) => {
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
                    active ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0"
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
            Piutang tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Tidak ada invoice yang sesuai dengan pencarian dan filter.
          </p>
        </div>
      ) : (
        <>
          <div className="studio-debt-table hidden border-y border-[rgb(var(--btp-border))] lg:block">
            <table className="w-full table-fixed text-left">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[12%]" />
                <col className="w-[11%]" />
                <col className="w-[12%]" />
                <col className="w-[16%]" />
                <col className="w-[12%]" />
                <col className="w-[9%]" />
                <col className="w-[10%]" />
              </colgroup>

              <thead className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur">
                <tr className="border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  <th className="px-2.5 py-2.5">Customer</th>
                  <th className="px-2.5 py-2.5">Invoice</th>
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
                  const overdue = isOverdueDebt(debt);
                  const dueLabel = getDueLabel(debt);

                  return (
                    <tr
                      key={debt.id}
                      className="group transition duration-150 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    >
                      <td className="px-2.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                            <UserRound size={15} />
                          </span>

                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-[rgb(var(--btp-text))] group-hover:text-[rgb(var(--btp-text))]">
                              {debt.customer_name}
                            </p>
                            <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {debt.customer_phone || "Tanpa telepon"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/sales/${debt.id}`)}
                          className="min-w-0 cursor-pointer text-left"
                        >
                          <p className="truncate text-xs font-black text-[rgb(var(--btp-primary))] transition hover:text-[rgb(var(--btp-primary))]">
                            {debt.invoice_number}
                          </p>
                          <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {formatDate(debt.sale_date)}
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
                        <div className="min-w-0">
                          <span
                            className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-[8px] font-black uppercase tracking-[0.06em] ${getPriorityClass(
                              debt.collection_priority.level,
                            )}`}
                          >
                            {getPriorityLabel(debt.collection_priority.level)}
                            <span className="number-display opacity-70">
                              {debt.collection_priority.score}
                            </span>
                          </span>

                          <p
                            title={debt.collection_priority.reasons.join(" · ")}
                            className="mt-1.5 truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]"
                          >
                            {debt.collection_priority.reasons[0] ||
                              "Risiko penagihan normal"}
                          </p>
                        </div>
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
                              className={`h-full rounded-full transition-all duration-500 ${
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
                                current === debt.id ? null : debt.id,
                              )
                            }
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                          >
                            <MoreHorizontal size={16} aria-hidden="true" />
                          </button>

                          {openMenuId === debt.id && (
                            <div className="debt-dropdown-enter absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden customer-debt-panel rounded-2xl border p-1.5 text-left shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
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
                                  navigate(`/sales/${debt.id}`);
                                }}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <Eye
                                  size={14}
                                  className="text-[rgb(var(--btp-primary))]"
                                />
                                Detail Transaksi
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
              const overdue = isOverdueDebt(debt);
              const dueLabel = getDueLabel(debt);

              return (
                <article key={debt.id} className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
                        {debt.customer_name}
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(`/sales/${debt.id}`)}
                        className="mt-1 cursor-pointer text-[10px] font-black text-[rgb(var(--btp-primary))]"
                      >
                        {debt.invoice_number}
                      </button>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span
                        className={`rounded-lg border px-2 py-1 text-[8px] font-black uppercase ${getPriorityClass(
                          debt.collection_priority.level,
                        )}`}
                      >
                        {getPriorityLabel(debt.collection_priority.level)} · {debt.collection_priority.score}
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
                          overdue ? "text-rose-300" : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {dueLabel}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-bold text-[rgb(var(--btp-text-soft))]">
                        Sisa Piutang
                      </p>
                      <p className="number-display mt-1 font-black text-rose-300">
                        {formatRupiah(debt.remaining_amount)}
                      </p>
                    </div>
                  </div>

                  {debt.collection_priority.reasons.length > 0 && (
                    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] px-3 py-2">
                      <p className="text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {debt.collection_priority.reasons.join(" · ")}
                      </p>
                    </div>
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
                      className="min-h-9 cursor-pointer customer-debt-soft-panel rounded-xl border px-3 text-[9px] font-black text-[rgb(var(--btp-text-muted))]"
                    >
                      History
                    </button>

                    {debt.status !== "PAID" && (
                      <>
                        <button
                          type="button"
                          onClick={() => openPaymentModal(debt, false)}
                          className="min-h-9 cursor-pointer customer-debt-soft-panel rounded-xl border px-3 text-[9px] font-black text-[rgb(var(--btp-text-muted))]"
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
            dari {filteredDebts.length} invoice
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
          <div className="studio-debts-portal forma-dialog-backdrop customer-debt-modal-shell customer-debt-solid-modal-shell btp-modal-overlay customer-debt-modal-backdrop fixed inset-0 z-[2147483000] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Tutup history pembayaran"
              onClick={() => setHistoryDebt(null)}
              className="debt-backdrop-enter absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-[4px]"
            />

            <div className="customer-debt-modal-panel bqfo-customer-debt-dialog customer-debt-solid-modal-panel customer-debt-history-modal-panel debt-modal-enter relative z-10 my-auto flex max-h-[min(720px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    History Cicilan
                  </p>
                  <h2 className="mt-1.5 text-lg font-black text-[rgb(var(--btp-text))]">
                    {historyDebt.customer_name}
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {historyDebt.invoice_number} ·{" "}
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
                        const negative =
                          Number(payment.payment_amount || 0) < 0;

                        return (
                          <div
                            key={payment.id}
                            className="grid gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                          >
                            <span className="number-display flex h-8 w-8 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[10px] font-black text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                              {index + 1}
                            </span>

                            <div className="min-w-0">
                              <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                {payment.payment_method || "-"}
                              </p>
                              <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {formatDateTime(payment.payment_date)}
                              </p>
                              <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                                {payment.notes || "Tanpa catatan"}
                              </p>
                            </div>

                            <div className="text-right">
                              <p
                                className={`number-display text-sm font-black ${
                                  negative
                                    ? "text-rose-300"
                                    : "btp-success-readable-text"
                                }`}
                              >
                                {negative ? "-" : "+"}
                                {formatRupiah(
                                  Math.abs(
                                    Number(
                                      payment.payment_amount || 0,
                                    ),
                                  ),
                                )}
                              </p>

                              {payment.proof_image ? (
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
          <div className="studio-debts-portal forma-dialog-backdrop customer-debt-modal-shell customer-debt-solid-modal-shell btp-modal-overlay customer-debt-modal-backdrop fixed inset-0 z-[2147483000] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Tutup form pembayaran"
              onClick={closePaymentModal}
              className="debt-backdrop-enter absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-[4px]"
            />

            <div className="customer-debt-modal-panel bqfo-customer-debt-dialog customer-debt-solid-modal-panel customer-debt-payment-modal-panel live6-debt-payment debt-modal-enter relative z-10 my-auto flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    Customer Payment
                  </p>
                  <h2 className="mt-1.5 text-lg font-black text-[rgb(var(--btp-text))]">
                    Pembayaran Piutang
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    {selectedDebt.customer_name} ·{" "}
                    {selectedDebt.invoice_number}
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
                          Total Invoice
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
                          Sisa Piutang
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black text-rose-300">
                          {formatRupiah(selectedDebt.remaining_amount)}
                        </p>
                      </div>
                    </div>

                    {selectedDebt.has_legacy_markup && (
                      <div className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4">
                        <p className="text-xs font-black text-amber-300">Metadata nota lama</p>
                        <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                          Pembayaran Commercial mengikuti sisa piutang sistem. Jika ada selisih dengan nota lama, periksa riwayat transaksi sebelum melanjutkan.
                        </p>
                        <button
                          type="button"
                          onClick={applyNormalDebtPayment}
                          className="mt-3 cursor-pointer rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-2 text-xs font-black text-[rgb(var(--btp-text))]"
                        >
                          Isi sisa piutang {formatRupiah(selectedDebt.remaining_amount)}
                        </button>
                      </div>
                    )}

                    <div className="studio-payment-fields grid gap-x-5 gap-y-4 md:grid-cols-2">
                      <label>
                        <FieldLabel required>Nominal Pembayaran</FieldLabel>
                        <div className="flex h-[54px] items-center customer-debt-soft-panel rounded-xl border px-3.5 transition focus-within:border-[rgb(var(--btp-primary-border))]">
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
                            className="h-[54px] w-full customer-debt-soft-panel rounded-xl border pl-10 pr-3 text-xs font-bold text-[rgb(var(--btp-text-muted))] outline-none transition focus:border-[rgb(var(--btp-primary-border))]"
                          />
                        </div>
                      </label>

                      <div>
                        <FieldLabel required>Metode Pembayaran</FieldLabel>
                        <PaymentMethodDropdown
                          value={paymentForm.payment_method}
                          onChange={(value) =>
                            setPaymentForm((current) => ({
                              ...current,
                              payment_method: value,
                            }))
                          }
                        />

                        <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          {getPaymentMethodExplanation()}
                        </p>
                      </div>

                      <label>
                        <FieldLabel>Bukti Pembayaran</FieldLabel>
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
                          placeholder="Catatan pembayaran..."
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
                          Setelah pembayaran ini, sisa piutang menjadi{" "}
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
                            Setelah disimpan, piutang customer dan sumber dana akan langsung diperbarui.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <ReviewRow
                        label="Invoice"
                        value={selectedDebt.invoice_number}
                      />
                      <ReviewRow
                        label="Customer"
                        value={selectedDebt.customer_name}
                      />
                      <ReviewRow
                        label="Nominal Bayar"
                        value={formatRupiah(paymentForm.payment_amount)}
                        accent="success"
                      />
                      <ReviewRow
                        label="Sisa Setelah Bayar"
                        value={formatRupiah(
                          getSelectedDebtNormalRemainingAfterPayment(),
                        )}
                        accent={
                          getSelectedDebtNormalRemainingAfterPayment() > 0
                            ? "warning"
                            : "success"
                        }
                      />
                      <ReviewRow
                        label="Metode"
                        value={paymentForm.payment_method || "Belum dipilih"}
                      />
                      <ReviewRow
                        label="Pencatatan Dana"
                        value={getPaymentDestinationLabel()}
                        accent={
                          paymentForm.payment_method === "CASH" &&
                          !isPaymentCompletingSelectedDebt()
                            ? "warning"
                            : "success"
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
                      className="min-h-10 cursor-pointer customer-debt-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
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
                        : "Simpan Pembayaran"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={closePaymentModal}
                      disabled={paymentSaving}
                      className="min-h-10 cursor-pointer customer-debt-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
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