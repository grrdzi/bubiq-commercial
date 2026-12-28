import "./studio-final.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import axios from "axios";
import LiveFinanceNav from "../components/LiveFinanceNav";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Check,
  ChevronDown,
  CircleDollarSign,
  History,
  LockKeyhole,
  MessageCircle,
  UnlockKeyhole,
  Minus,
  Plus,
  ReceiptText,
  RotateCcw,
  Save,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";

import api from "../api/api";
import "./cash-focus.css";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";

/*
 * CashPage light warning contrast fix:
 * - Warning kas harian descriptions use readable amber-brown in light mode.
 * - Low opacity warning helper text is replaced with explicit readable classes.
 */

/*
 * CashPage manual theme cleanup v1:
 * - Cash panels, cards, dropdowns, forms, and modals use theme-aware surfaces.
 * - Warning kas harian uses readable semantic amber-brown in light mode.
 * - Accent is only for primary action, selected state, focus, and active UI.
 * - Semantic IN/OUT/profit/danger colors stay meaningful.
 */

type CashEntry = {
  id: number;
  entry_type: "IN" | "OUT";
  category: string;
  amount: number | string;
  affect_profit: boolean;
  description?: string | null;
  created_at?: string | null;
  payment_method?: string | null;
  affect_cash?: boolean;
};

type CashReconciliation = {
  opening_cash: number | string;
  cash_in: number | string;
  cash_out: number | string;
  live_expected_cash: number | string;
  stored_expected_cash?: number | string | null;
  closing_cash?: number | string | null;
  live_difference?: number | string | null;
  stored_difference?: number | string | null;
  expected_mismatch_amount?: number | string | null;
  has_reconciliation_issue: boolean;
};

type CashSession = {
  id: number;
  session_date: string;
  opening_cash: number | string;
  closing_cash?: number | string | null;
  expected_cash?: number | string | null;
  difference?: number | string | null;
  difference_status?:
    | "PENDING"
    | "BALANCED"
    | "APPROVED_LOSS"
    | "IGNORED"
    | string
    | null;
  difference_note?: string | null;
  status: "OPEN" | "CLOSED" | string;
  notes?: string | null;
  cash_withdrawn?: number | string | null;
  carry_forward_cash?: number | string | null;
  thr_reserve_cash?: number | string | null;
  reopen_count?: number;
  last_reopened_at?: string | null;
  last_reopened_by?: number | null;
  last_reopen_reason?: string | null;
  closed_at?: string | null;
  turnover_snapshot?: number | string | null;
  gross_profit_before_thr_snapshot?: number | string | null;
  thr_amount_snapshot?: number | string | null;
  gross_profit_after_thr_snapshot?: number | string | null;
  daily_expense_snapshot?: number | string | null;
  net_profit_snapshot?: number | string | null;
  owner_deposit_snapshot?: number | string | null;
  physical_closing_cash_snapshot?: number | string | null;
  closing_cash_snapshot?: number | string | null;
  cash_difference_snapshot?: number | string | null;
  cashier_name_snapshot?: string | null;
  whatsapp_sent_at?: string | null;
  cash_entries: CashEntry[];
  is_old_open_session?: boolean;
  warning_message?: string | null;
  thr_summary?: CashThrSummary | null;
  cash_reconciliation?: CashReconciliation | null;
};

type OpeningRecommendation = {
  amount: number;
  source_session_id: number | null;
  source_session_date: string | null;
  closed_at: string | null;
};

type CashThrItem = {
  id: number;
  customer_id: number;
  sale_id?: number | null;
  customer_name?: string | null;
  phone?: string | null;
  invoice_number?: string | null;
  payment_method?: string | null;
  transaction_type?: string | null;
  qty: number | string;
  amount: number | string;
  earned_at?: string | null;
  source_type?: string | null;
  source_id?: number | null;
  notes?: string | null;
};

type CashThrSummary = {
  session_date?: string | null;
  total_amount: number | string;
  total_qty: number | string;
  total_transactions: number;
  items: CashThrItem[];
};

type ThrFundingSummary = {
  earned_amount: number | string;
  pending_amount: number | string;
  total_thr_reserve: number | string;
  cash_reserve_amount: number | string;
  unfunded_amount: number | string;
  overfunded_amount: number | string;
  funding_coverage_percent: number | string;
};

type EntryFilter = "ALL" | "IN" | "OUT";
type SubmitAction =
  | "OPEN"
  | "ENTRY"
  | "CLOSE"
  | "APPROVE"
  | "IGNORE"
  | "REOPEN"
  | "MONEY_EXCHANGE"
  | "RECALCULATE"
  | null;

const ENTRY_CATEGORIES = [
  {
    value: "OPERATIONAL_EXPENSE",
    label: "Pengeluaran dari Kas Laci",
    description: "Uang keluar langsung dari laci kas harian",
  },
  {
    value: "OTHER",
    label: "Lainnya",
    description: "Koreksi/manual khusus kas laci",
  },
];

const PAYMENT_METHODS = [
  {
    value: "CASH",
    label: "Cash Laci",
    description: "Hanya uang fisik yang keluar/masuk laci kas harian",
  },
];

type CashDropdownOption = {
  value: string;
  label: string;
  description?: string;
};

function CashDropdown({
  value,
  options,
  placeholder,
  onChange,
}: {
  value: string;
  options: CashDropdownOption[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find(
    (option) => option.value === value,
  );

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick,
      );
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={dropdownRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition duration-200 ${
          open
            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] shadow-[0_12px_28px_rgb(var(--btp-primary-glow))]"
            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.56)]"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-xs font-black ${
              selectedOption
                ? "text-[rgb(var(--btp-text))]"
                : "text-[rgb(var(--btp-text-soft))]"
            }`}
          >
            {selectedOption?.label || placeholder}
          </span>

          {selectedOption?.description && (
            <span className="mt-0.5 block truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {selectedOption.description}
            </span>
          )}
        </span>

        <ChevronDown
          size={15}
          className={`shrink-0 text-[rgb(var(--btp-text-soft))] transition-transform duration-200 ${
            open ? "rotate-180 text-[rgb(var(--btp-primary))]" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="cash-reopen-enter absolute left-0 right-0 top-full z-[80] mt-2 overflow-hidden rounded-xl border border-[rgb(var(--btp-border))] cash-panel-surface p-1.5 shadow-[0_18px_48px_rgb(24_31_42_/_0.10)] ring-1 ring-white/[0.04]"
        >
          <div className="max-h-60 overflow-y-auto">
            {options.map((option) => {
              const active = option.value === value;

              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition duration-150 ${
                    active
                      ? "bg-[rgb(var(--btp-primary-soft))]"
                      : "hover:bg-[rgb(var(--btp-surface-2)/0.56)]"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-xs font-black ${
                        active
                          ? "text-[rgb(var(--btp-primary))]"
                          : "text-[rgb(var(--btp-text-muted))] group-hover:text-[rgb(var(--btp-text))]"
                      }`}
                    >
                      {option.label}
                    </span>

                    {option.description && (
                      <span className="mt-0.5 block truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {option.description}
                      </span>
                    )}
                  </span>

                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition ${
                      active
                        ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                        : "bg-[rgb(var(--btp-surface-2)/0.56)] text-transparent group-hover:text-[rgb(var(--btp-text-soft))]"
                    }`}
                  >
                    <Check size={13} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatNumberInput(value: number) {
  if (!value) return "";

  return new Intl.NumberFormat("id-ID").format(value);
}

function parseNumberInput(value: string) {
  return Number(value.replace(/\D/g, ""));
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

function formatDate(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function getCategoryLabel(category: string) {
  const labels: Record<string, string> = {
    SALES: "Penjualan",
    EXCHANGE_ADD: "Tambahan Exchange",
    CUSTOMER_PAYMENT: "Pembayaran Customer",
    SALE_SETTLEMENT: "Pelunasan Transaksi",
    OPERATIONAL_EXPENSE: "Pengeluaran Operasional",
    TRANSFER: "Setor / Pindah Kas",
    OTHER: "Lainnya",
    CUSTOMER_THR_PAYOUT: "Berikan THR Customer",
    BAD_DEBT_EXPENSE: "Kerugian Piutang",
    CASH_DIFFERENCE_LOSS: "Kerugian Selisih Kas",
    CASH_DIFFERENCE_GAIN: "Keuntungan Selisih Kas",
    MARKUP_COMMISSION_PAYMENT: "Pembayaran Komisi Markup",
    MARKUP_COMMISSION_RESERVE_RELEASE: "Reserve Komisi Dilepas",
  };

  return labels[category] || category.replace(/_/g, " ");
}


function getPaymentMethodLabel(method?: string | null) {
  const normalized = String(method || "").toUpperCase();

  const labels: Record<string, string> = {
    CASH: "Cash",
    TRANSFER: "Transfer",
    QRIS: "QRIS",
    DEBIT: "Debit",
    DEBT: "Hutang",
    DP: "DP",
    SPLIT: "Split",
  };

  return labels[normalized] || normalized || "-";
}

function getDifferenceStatusLabel(status?: string | null) {
  const normalized = String(status || "").toUpperCase();

  const labels: Record<string, string> = {
    PENDING: "Menunggu Review",
    BALANCED: "Seimbang",
    APPROVED_LOSS: "Dicatat sebagai Kerugian",
    APPROVED_GAIN: "Dicatat sebagai Keuntungan",
    IGNORED: "Diabaikan",
  };

  return labels[normalized] || normalized || "-";
}

function SectionTitle({
  icon: Icon,
  title,
  note,
  action,
}: {
  icon: ElementType;
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
          <Icon size={15} />
        </span>

        <div className="min-w-0">
          <h2 className="truncate text-sm font-black text-[rgb(var(--btp-text))]">
            {title}
          </h2>

          {note && (
            <p className="mt-1 text-[11px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
              {note}
            </p>
          )}
        </div>
      </div>

      {action}
    </div>
  );
}

function LoadingState() {
  return (
    <main className="studio-final cash-page-shell bqfo-cash cash-responsive-local btp-page btp-page-scroll space-y-3 live-money-page">
      <LiveFinanceNav />
      <style>{`
        .cash-responsive-local .cash-panel-scroll {
          min-height: 0;
        }

        @media (min-width: 1280px) and (max-height: 900px) {
          .cash-responsive-local .cash-compact-card {
            padding: 0.75rem;
          }
        }
      `}</style>
      <div className="h-24 animate-pulse rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)]" />

      <section className="grid gap-3 xl:grid-cols-[minmax(280px,0.82fr)_minmax(360px,1.08fr)_minmax(260px,0.62fr)]">
        <div className="h-[470px] animate-pulse rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)]" />
        <div className="h-[470px] animate-pulse rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)]" />
        <div className="h-[390px] animate-pulse rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)]" />
      </section>
    </main>
  );
}

/*
 * CashPage cash system readability fix v24:
 * - Kas Sistem card in close cash modal now uses readable accent-aware classes.
 * - Prevents primary-on-primary text when accent color changes.
 *
 * CashPage visibility fix v2:
 * - Tutup Kas button uses a dedicated visible close button style.
 * - Cash modals are opaque, not transparent.
 * - Kas Sistem text/amount uses readable system classes.
 */
export default function CashPage() {
  const toast = useToast();
  const { confirm } = useConfirm();

  const [session, setSession] = useState<CashSession | null>(null);
  const [cashSessions, setCashSessions] = useState<CashSession[]>([]);
  const [whatsappLoadingSessionId, setWhatsappLoadingSessionId] =
    useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState<SubmitAction>(null);

  const [openingCash, setOpeningCash] = useState(0);
  const [openingRecommendation, setOpeningRecommendation] =
    useState<OpeningRecommendation | null>(null);
  const [closingCash, setClosingCash] = useState(0);
  const [ownerWithdrawCash, setOwnerWithdrawCash] = useState(0);
  const [thrReserveCash, setThrReserveCash] = useState(0);
  const [thrFundingSummary, setThrFundingSummary] =
    useState<ThrFundingSummary | null>(null);
  const [closeDrawerOpen, setCloseDrawerOpen] = useState(false);
  const [reopenPanelOpen, setReopenPanelOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [entryFilter, setEntryFilter] = useState<EntryFilter>("ALL");

  const [entryForm, setEntryForm] = useState({
    entry_type: "OUT" as "IN" | "OUT",
    category: "OPERATIONAL_EXPENSE",
    amount: 0,
    affect_profit: true,
    payment_method: "CASH",
    description: "",
  });

  const [moneyExchangeOpen, setMoneyExchangeOpen] = useState(false);
  const [moneyExchangeForm, setMoneyExchangeForm] = useState({
    direction: "CASH_IN_BANK_OUT" as
      | "CASH_IN_BANK_OUT"
      | "BANK_IN_CASH_OUT",
    amount: 0,
    counterparty_name: "",
    notes: "",
  });

  const fetchThrFundingSummary = useCallback(async () => {
    try {
      const response = await api.get("/customer-thr/summary");
      setThrFundingSummary((response.data || null) as ThrFundingSummary | null);
    } catch (error) {
      console.error("Gagal mengambil ringkasan pendanaan THR:", error);
      setThrFundingSummary(null);
    }
  }, []);

  const fetchCashSessions = useCallback(async () => {
    try {
      const response = await api.get("/cash");
      const rows = Array.isArray(response.data)
        ? (response.data as CashSession[])
        : [];

      setCashSessions(rows.slice(0, 12));
    } catch (error) {
      console.error("Gagal mengambil histori sesi kas:", error);
      setCashSessions([]);
    }
  }, []);

  const fetchTodaySession = useCallback(async () => {
    try {
      setLoadError("");

      const response = await api.get("/cash/today");
      const nextSession = (response.data || null) as CashSession | null;

      setSession(nextSession);

      if (nextSession) {
        setOpeningRecommendation(null);
        setClosingCash(
          nextSession.status === "CLOSED"
            ? Number(nextSession.closing_cash || 0)
            : 0,
        );
        setOwnerWithdrawCash(
          nextSession.status === "CLOSED"
            ? Number(nextSession.cash_withdrawn || 0)
            : 0,
        );
        setThrReserveCash(
          nextSession.status === "CLOSED"
            ? Number(nextSession.thr_reserve_cash || 0)
            : 0,
        );
        await Promise.all([
          fetchThrFundingSummary(),
          fetchCashSessions(),
        ]);
        return;
      }

      setClosingCash(0);
      setOwnerWithdrawCash(0);
      setThrReserveCash(0);

      const recommendationResponse = await api.get(
        "/cash/opening-recommendation",
      );

      const recommendation =
        recommendationResponse.data as OpeningRecommendation;

      setOpeningRecommendation(recommendation);
      setOpeningCash(Number(recommendation?.amount || 0));
      await Promise.all([
        fetchThrFundingSummary(),
        fetchCashSessions(),
      ]);
    } catch (error) {
      console.error("Gagal mengambil kas hari ini:", error);
      setLoadError(
        "Kas harian belum dapat dimuat. Periksa koneksi backend lalu coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    fetchCashSessions,
    fetchThrFundingSummary,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchTodaySession();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchTodaySession]);

  useEffect(() => {
    if (!closeDrawerOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && submitting !== "CLOSE") {
        setCloseDrawerOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeDrawerOpen, submitting]);

  useEffect(() => {
    if (!moneyExchangeOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && submitting !== "MONEY_EXCHANGE") {
        setMoneyExchangeOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moneyExchangeOpen, submitting]);

  const summary = useMemo(() => {
    const allEntries = session?.cash_entries || [];
    const entries = allEntries.filter(
      (entry) =>
        entry.category !== "THR_RESERVE" &&
        entry.category !== "THR_RELEASE",
    );
    const opening = Number(session?.opening_cash || 0);

    const cashIn = entries
      .filter(
        (entry) =>
          entry.entry_type === "IN" &&
          entry.affect_cash !== false,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const cashOut = entries
      .filter(
        (entry) =>
          entry.entry_type === "OUT" &&
          entry.affect_cash !== false,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const operationalExpense = entries
      .filter(
        (entry) =>
          entry.entry_type === "OUT" &&
          entry.affect_profit &&
          entry.category !== "BAD_DEBT_EXPENSE",
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const nonOperationalOut = entries
      .filter(
        (entry) =>
          entry.entry_type === "OUT" &&
          !entry.affect_profit &&
          entry.category !== "THR_RESERVE" &&
          entry.affect_cash !== false,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const thrReserved = allEntries
      .filter(
        (entry) =>
          entry.entry_type === "OUT" &&
          entry.category === "THR_RESERVE" &&
          entry.affect_cash !== false,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const thrReleased = allEntries
      .filter(
        (entry) =>
          entry.entry_type === "IN" &&
          entry.category === "THR_RELEASE" &&
          entry.affect_cash !== false,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    const badDebtExpense = entries
      .filter(
        (entry) =>
          entry.entry_type === "OUT" &&
          entry.category === "BAD_DEBT_EXPENSE" &&
          entry.affect_profit,
      )
      .reduce(
        (sum, entry) => sum + Number(entry.amount || 0),
        0,
      );

    return {
      opening,
      cashIn,
      cashOut,
      operationalExpense,
      nonOperationalOut,
      thrReserved,
      thrReleased,
      thrReserveNet: thrReserved - thrReleased,
      badDebtExpense,
      expectedCash: opening + cashIn - cashOut,
    };
  }, [session]);

  const thrSummary = session?.thr_summary || null;
  const thrItems = thrSummary?.items || [];
  const totalThrEarned = Number(thrSummary?.total_amount || 0);
  const totalThrTransactions = Number(
    thrSummary?.total_transactions || 0,
  );
  const visibleThrItems = thrItems.slice(0, 5);
  const hiddenThrCount = Math.max(
    totalThrTransactions - visibleThrItems.length,
    0,
  );

  const filteredEntries = useMemo(() => {
    const entries = (session?.cash_entries || []).filter(
      (entry) =>
        entry.category !== "THR_RESERVE" &&
        entry.category !== "THR_RELEASE",
    );

    if (entryFilter === "ALL") return entries;

    return entries.filter(
      (entry) => entry.entry_type === entryFilter,
    );
  }, [entryFilter, session]);

  const closingDifference =
    closingCash - summary.expectedCash;

  const sessionDifference = Number(session?.difference || 0);
  const cashReconciliation = session?.cash_reconciliation || null;
  const hasCashReconciliationIssue = Boolean(
    cashReconciliation?.has_reconciliation_issue,
  );
  const reconciliationMismatchAmount = Number(
    cashReconciliation?.expected_mismatch_amount || 0,
  );
  const hasCashSurplus = sessionDifference > 0;
  const calculatedCarryForwardCash =
    closingCash - ownerWithdrawCash;

  const safeCarryForwardCash = Math.max(
    calculatedCarryForwardCash,
    0,
  );

  const cashWithdrawn = ownerWithdrawCash;
  const cashStorageDeposit = Math.max(
    cashWithdrawn - thrReserveCash,
    0,
  );
  const thrAllocationInvalid =
    thrReserveCash < 0 || thrReserveCash > cashWithdrawn;
  const currentThrCashReserve = Number(
    thrFundingSummary?.cash_reserve_amount || 0,
  );
  const currentThrUnfunded = Number(
    thrFundingSummary?.unfunded_amount || 0,
  );

  const handleOpenSession = async () => {
    if (openingCash <= 0) {
      toast.warning(
        "Kas awal wajib diisi",
        "Masukkan nominal uang fisik yang tersedia di laci.",
      );
      return;
    }

    try {
      setSubmitting("OPEN");

      await api.post("/cash/open", {
        opening_cash: openingCash,
      });

      toast.success(
        "Kas berhasil dibuka",
        "Kas harian siap digunakan.",
      );

      setOpeningCash(0);
      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal membuka kas"
        : "Gagal membuka kas";

      toast.error("Gagal membuka kas", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleAddEntry = async () => {
    if (!session || session.status === "CLOSED") return;

    if (entryForm.amount <= 0) {
      toast.warning(
        "Nominal tidak valid",
        "Nominal harus lebih dari nol.",
      );
      return;
    }

    if (!entryForm.description.trim()) {
      toast.warning(
        "Keterangan diperlukan",
        "Tuliskan tujuan kas masuk atau kas keluar.",
      );
      return;
    }

    try {
      setSubmitting("ENTRY");

      await api.post("/cash/entries", {
        cash_session_id: session.id,
        entry_type: entryForm.entry_type,
        category: entryForm.category,
        payment_method: entryForm.payment_method,
        amount: entryForm.amount,
        affect_profit: entryForm.affect_profit,
        description: entryForm.description.trim(),
      });

      toast.success(
        "Alur kas tersimpan",
        "Kas harian dan riwayat sudah diperbarui.",
      );

      setEntryForm({
        entry_type: "OUT",
        category: "OPERATIONAL_EXPENSE",
        payment_method: "CASH",
        amount: 0,
        affect_profit: true,
        description: "",
      });

      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal menambah alur kas"
        : "Gagal menambah alur kas";

      toast.error("Gagal menyimpan alur kas", message);
    } finally {
      setSubmitting(null);
    }
  };

  const resetMoneyExchangeForm = () => {
    setMoneyExchangeForm({
      direction: "CASH_IN_BANK_OUT",
      amount: 0,
      counterparty_name: "",
      notes: "",
    });
  };

  const handleMoneyExchange = async () => {
    if (!session || !sessionOpen) {
      toast.warning(
        "Kas belum aktif",
        "Buka kas harian terlebih dahulu sebelum tukar uang.",
      );
      return;
    }

    if (moneyExchangeForm.amount <= 0) {
      toast.warning(
        "Nominal belum valid",
        "Nominal tukar uang harus lebih dari nol.",
      );
      return;
    }

    const directionLabel =
      moneyExchangeForm.direction === "CASH_IN_BANK_OUT"
        ? "cash masuk ke kas laci dan transfer keluar dari rekening usaha"
        : "transfer masuk ke rekening usaha dan cash keluar dari kas laci";

    // Tutup modal tukar uang lebih dulu supaya modal konfirmasi tidak tertutup layer modal ini.
    setMoneyExchangeOpen(false);

    const confirmed = await confirm({
      title: "Proses Tukar Uang?",
      message: `${formatRupiah(moneyExchangeForm.amount)} akan dicatat sebagai ${directionLabel}.`,
      confirmText: "Proses Tukar",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) {
      setMoneyExchangeOpen(true);
      return;
    }

    try {
      setSubmitting("MONEY_EXCHANGE");

      const response = await api.post("/cash/money-exchange", {
        cash_session_id: session.id,
        direction: moneyExchangeForm.direction,
        amount: moneyExchangeForm.amount,
        counterparty_name: moneyExchangeForm.counterparty_name.trim() || null,
        notes: moneyExchangeForm.notes.trim() || null,
      });

      toast.success(
        "Tukar uang berhasil",
        "Kas laci dan rekening usaha sudah diperbarui.",
      );

      setSession((response.data?.session || null) as CashSession | null);
      setMoneyExchangeOpen(false);
      resetMoneyExchangeForm();
      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal memproses tukar uang"
        : "Gagal memproses tukar uang";

      toast.error("Gagal memproses tukar uang", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleRecalculateCashSession = async () => {
    if (!session) return;

    try {
      setSubmitting("RECALCULATE");

      const response = await api.post(
        `/cash/${session.id}/recalculate`,
      );

      setSession((response.data || null) as CashSession | null);

      toast.success(
        "Kas berhasil disinkronkan",
        "Expected cash dan selisih sudah dihitung ulang dari seluruh cash entry.",
      );
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal menyinkronkan kas"
        : "Gagal menyinkronkan kas";

      toast.error("Sinkronisasi gagal", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleCloseSession = async () => {
    if (!session) return;

    if (closingCash <= 0) {
      toast.warning(
        "Kas fisik belum diisi",
        "Masukkan total uang fisik di laci sebelum menutup kas.",
      );
      return;
    }

    if (ownerWithdrawCash < 0) {
      toast.warning(
        "Nominal diambil owner tidak valid",
        "Nominal yang diambil owner tidak boleh kurang dari nol.",
      );
      return;
    }

    if (calculatedCarryForwardCash < 0) {
      toast.warning(
        "Nominal dipindahkan terlalu besar",
        "Uang yang dipindahkan dari laci tidak boleh melebihi kas fisik akhir.",
      );
      return;
    }

    if (thrAllocationInvalid) {
      toast.warning(
        "Alokasi Kas THR tidak valid",
        "Kas THR tidak boleh melebihi total uang yang dipindahkan dari laci.",
      );
      return;
    }

    try {
      setSubmitting("CLOSE");

      await api.post(`/cash/${session.id}/close`, {
        closing_cash: closingCash,
        carry_forward_cash: safeCarryForwardCash,
        thr_reserve_cash: thrReserveCash,
      });

      toast.success(
        "Kas berhasil ditutup",
        "Sesi kas hari ini sudah selesai.",
      );

      setCloseDrawerOpen(false);
      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Gagal menutup kas"
        : "Gagal menutup kas";

      toast.error("Gagal menutup kas", message);
    } finally {
      setSubmitting(null);
    }
  };


  const handleSendWhatsAppSummary = async (
    targetSession: CashSession,
  ) => {
    if (
      targetSession.status !== "CLOSED" ||
      targetSession.turnover_snapshot === null ||
      targetSession.turnover_snapshot === undefined
    ) {
      toast.warning(
        "Snapshot belum tersedia",
        "Sesi lama tidak dihitung ulang agar histori tutup kas tetap dapat diaudit.",
      );
      return;
    }

    const popup = window.open(
      "about:blank",
      "_blank",
    );

    if (popup) {
      popup.opener = null;
    }

    try {
      setWhatsappLoadingSessionId(targetSession.id);

      const response = await api.post(
        `/cash/${targetSession.id}/whatsapp-summary`,
      );

      const whatsappUrl = String(
        response.data?.whatsapp_url || "",
      );

      const target = new URL(whatsappUrl);
      const keys = Array.from(target.searchParams.keys());
      if (target.origin !== "https://wa.me" || target.username || target.password ||
          target.hash || !/^\/62\d{8,13}$/.test(target.pathname) ||
          keys.length !== 1 || keys[0] !== "text" || !target.searchParams.get("text")) {
        throw new Error("Link WhatsApp tidak valid.");
      }

      if (popup) {
        popup.location.replace(whatsappUrl);
      } else {
        window.open(
          whatsappUrl,
          "_blank",
          "noopener,noreferrer",
        );
      }

      toast.success(
        targetSession.whatsapp_sent_at
          ? "Ringkasan WhatsApp dibuka ulang"
          : "Ringkasan WhatsApp siap dikirim",
        "Periksa pesan lalu tekan Kirim di WhatsApp.",
      );

      await fetchTodaySession();
    } catch (error) {
      popup?.close();

      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal menyiapkan ringkasan WhatsApp"
        : error instanceof Error
        ? error.message
        : "Gagal menyiapkan ringkasan WhatsApp";

      toast.error("WhatsApp tidak dapat dibuka", message);
    } finally {
      setWhatsappLoadingSessionId(null);
    }
  };




  const handleReopenSession = async () => {
    if (!session) return;

    const finalReason = reopenReason.trim();

    if (finalReason.length < 5) {
      toast.warning(
        "Alasan wajib diisi",
        "Tuliskan alasan buka kembali kas minimal 5 karakter.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Buka Kembali Kas Hari Ini?",
      message:
        "Sesi yang sama akan kembali OPEN. Setelah transaksi selesai, kas harus dihitung dan ditutup kembali.",
      confirmText: "Buka Kembali",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setSubmitting("REOPEN");

      await api.post(`/cash/${session.id}/reopen`, {
        reason: finalReason,
      });

      toast.success(
        "Kas dibuka kembali",
        "Transaksi malam dapat diproses. Tutup kembali kas setelah selesai.",
      );

      setReopenReason("");
      setReopenPanelOpen(false);
      setClosingCash(0);
      setOwnerWithdrawCash(0);
      setThrReserveCash(0);

      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal membuka kembali kas"
        : "Gagal membuka kembali kas";

      toast.error("Gagal membuka kembali kas", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleApproveLoss = async () => {
    if (!session) return;

    const difference = Number(session.difference || 0);

    if (difference >= 0) {
      toast.warning(
        "Selisih bukan kerugian",
        "Hanya selisih kas minus yang dapat dicatat sebagai kerugian.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Catat Selisih sebagai Kerugian?",
      message: `Selisih ${formatRupiah(
        session.difference,
      )} akan dicatat sebagai kerugian kas.`,
      confirmText: "Catat Kerugian",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      setSubmitting("APPROVE");

      await api.post(`/cash/${session.id}/approve-loss`, {
        note: "Disetujui owner sebagai kerugian selisih kas",
      });

      toast.success(
        "Selisih dicatat sebagai kerugian",
        "Review selisih kas sudah selesai.",
      );

      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal mencatat kerugian"
        : "Gagal mencatat kerugian";

      toast.error("Gagal memproses selisih", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleApproveGain = async () => {
    if (!session) return;

    const difference = Number(session.difference || 0);

    if (difference <= 0) {
      toast.warning(
        "Selisih bukan keuntungan",
        "Hanya selisih kas lebih yang dapat dicatat sebagai keuntungan.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Catat Selisih sebagai Keuntungan?",
      message: `Selisih lebih ${formatRupiah(
        difference,
      )} akan dicatat sebagai keuntungan selisih kas.`,
      confirmText: "Catat Keuntungan",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setSubmitting("APPROVE");

      await api.post(`/cash/${session.id}/approve-profit`, {
        note: "Disetujui owner sebagai keuntungan selisih kas",
      });

      toast.success(
        "Selisih dicatat sebagai keuntungan",
        "Review selisih kas sudah selesai.",
      );

      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal mencatat keuntungan"
        : "Gagal mencatat keuntungan";

      toast.error("Gagal memproses selisih", message);
    } finally {
      setSubmitting(null);
    }
  };

  const handleIgnoreDifference = async () => {
    if (!session) return;

    const confirmed = await confirm({
      title: "Abaikan Selisih Kas?",
      message: `Selisih ${formatRupiah(
        session.difference,
      )} tidak akan masuk pengeluaran.`,
      confirmText: "Abaikan Selisih",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setSubmitting("IGNORE");

      await api.post(`/cash/${session.id}/ignore-difference`, {
        note: "Selisih kas diabaikan oleh owner",
      });

      toast.success(
        "Selisih kas diabaikan",
        "Selisih tidak dimasukkan sebagai pengeluaran.",
      );

      await fetchTodaySession();
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ||
          "Gagal mengabaikan selisih"
        : "Gagal mengabaikan selisih";

      toast.error("Gagal memproses selisih", message);
    } finally {
      setSubmitting(null);
    }
  };

  const openCloseCashDrawer = () => {
    if (!session) return;

    const nextClosingCash = summary.expectedCash;
    const recommendedCarryForward = Number(session.opening_cash || 0);

    setClosingCash(nextClosingCash);
    const nextCashWithdrawn = Math.max(
      nextClosingCash - recommendedCarryForward,
      0,
    );

    setOwnerWithdrawCash(nextCashWithdrawn);
    setThrReserveCash(
      Math.min(
        Math.max(Number(thrFundingSummary?.unfunded_amount || 0), 0),
        nextCashWithdrawn,
      ),
    );
    setCloseDrawerOpen(true);
  };

  if (loading) {
    return <LoadingState />;
  }

  if (!session) {
    const recommendationAmount = Number(
      openingRecommendation?.amount || 0,
    );
    const openingDifference = openingCash - recommendationAmount;
    const hasRecommendation = Boolean(
      openingRecommendation?.source_session_id,
    );
  
    

    return (
      <main className="studio-final cash-page-shell bqfo-cash cash-page-enter btp-page btp-page-scroll space-y-3 live-money-page">
      <LiveFinanceNav />
        <style>{`
          @keyframes cashPageEnter {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }

          @keyframes cashOpeningPanelEnter {
            from { opacity: 0; transform: translateY(6px); }
            to { opacity: 1; transform: translateY(0); }
          }

          .cash-page-enter {
            animation: cashPageEnter 220ms ease-out both;
          }

          .cash-opening-panel-enter {
            animation: cashOpeningPanelEnter 240ms ease-out both;
          }

          @media (prefers-reduced-motion: reduce) {
            .cash-page-enter,
            .cash-opening-panel-enter {
              animation: none;
            }
          }
        `}</style>

        <section className="cash-opening-panel-enter relative h-full overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] cash-panel-surface shadow-[0_18px_48px_rgb(24_31_42_/_0.10)]">
          <div className="pointer-events-none absolute -left-24 -top-28 h-72 w-72 rounded-full bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]/[0.07] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]/[0.055] blur-3xl" />

          <header className="relative flex h-[76px] items-center justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-5 sm:px-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-black tracking-tight text-[rgb(var(--btp-text))]">
                  Kas Harian
                </h1>

                <span className="rounded-lg bg-[rgb(var(--btp-warning-readable-soft))] px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.10em] btp-warning-readable-text">
                  Belum dibuka
                </span>
              </div>

              <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                {formatDate(new Date().toISOString())}
              </p>
            </div>

            <div className="hidden items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-2.5 sm:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/[0.08] btp-warning-readable-text ring-1 ring-amber-400/15">
                <LockKeyhole size={15} />
              </span>

              <div>
                <p className="text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
                  Status Operasional
                </p>
                <p className="mt-0.5 text-[11px] font-black text-[rgb(var(--btp-text))]">
                  Transaksi cash belum dimulai
                </p>
              </div>
            </div>
          </header>

          <div className="live-cash-opening-body relative grid min-h-0">
            <div className="flex min-h-0 flex-col justify-center border-b border-[rgb(var(--btp-border))] p-4 sm:p-6 xl:border-b-0 xl:border-r">
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-primary))]">
                <ShieldCheck size={12} />
                Persiapan operasional
              </div>

              <h2 className="mt-4 max-w-xl text-2xl font-black leading-tight tracking-[-0.03em] text-[rgb(var(--btp-text))] 2xl:text-3xl">
                Mulai hari dengan saldo kas yang terkontrol.
              </h2>

              <p className="mt-3 max-w-xl text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                Hitung uang fisik, cocokkan dengan sisa kas sebelumnya,
                lalu buka sesi sebelum transaksi pertama.
              </p>

              <div className="mt-5 grid gap-2.5">
                {[
                  {
                    number: "01",
                    title: "Hitung uang fisik",
                    note: "Pastikan nominal sesuai isi laci.",
                  },
                  {
                    number: "02",
                    title: "Cocokkan carry forward",
                    note: "Periksa sisa kas dari sesi sebelumnya.",
                  },
                  {
                    number: "03",
                    title: "Buka sesi",
                    note: "Seluruh alur kas memakai saldo ini.",
                  },
                ].map((step) => (
                  <div
                    key={step.number}
                    className="group flex items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-3 transition duration-200 hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.56)]"
                  >
                    <span className="number-display flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--btp-surface-2)/0.56)] text-[9px] font-black text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
                      {step.number}
                    </span>

                    <div className="min-w-0">
                      <p className="text-[11px] font-black text-[rgb(var(--btp-text))]">
                        {step.title}
                      </p>
                      <p className="mt-0.5 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {step.note}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-5 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] p-3.5">
                {hasRecommendation ? (
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]/[0.09] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/20">
                      <RotateCcw size={15} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Sisa kas sebelumnya
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <p className="number-display text-lg font-black text-[rgb(var(--btp-primary))]">
                          {formatRupiah(recommendationAmount)}
                        </p>
                        <p className="text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          dari {formatDate(
                            openingRecommendation?.source_session_date,
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-soft))] ring-1 ring-white/[0.07]">
                      <Wallet size={15} />
                    </span>

                    <div>
                      <p className="text-[11px] font-black text-[rgb(var(--btp-text-muted))]">
                        Tidak ada carry forward
                      </p>
                      <p className="mt-0.5 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        Isi berdasarkan uang fisik di laci.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex min-h-0 items-center p-4 sm:p-6">
              <div className="mx-auto w-full max-w-xl">
                {loadError && (
                  <div className="mb-4 flex items-start gap-3 rounded-xl border border-rose-500/20 bg-rose-500/[0.06] p-3.5">
                    <AlertTriangle
                      size={15}
                      className="mt-0.5 shrink-0 text-rose-300"
                    />

                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold leading-4 text-rose-200">
                        {loadError}
                      </p>

                      <button
                        type="button"
                        onClick={() => void fetchTodaySession()}
                        className="mt-1.5 cursor-pointer text-[10px] font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
                      >
                        Coba lagi
                      </button>
                    </div>
                  </div>
                )}

                <div className="mb-5">
                  <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]">
                    Konfirmasi kas awal
                  </p>
                  <h3 className="mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                    Berapa uang fisik di laci?
                  </h3>
                  <p className="mt-1.5 text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Masukkan hasil hitung aktual sebelum membuka sesi.
                  </p>
                </div>

                <label className="mb-2 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Kas Awal Hari Ini
                </label>

                <div className="flex items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 py-3.5 transition duration-200 focus-within:border-[rgb(var(--btp-primary-border))] focus-within:bg-[rgb(var(--btp-surface-2)/0.56)] focus-within:shadow-[0_12px_28px_rgb(var(--btp-primary-glow))]">
                  <span className="mr-3 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                    Rp
                  </span>

                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={formatNumberInput(openingCash)}
                    onChange={(event) =>
                      setOpeningCash(
                        parseNumberInput(event.target.value),
                      )
                    }
                    placeholder="0"
                    className="w-full bg-transparent text-3xl font-black tracking-tight text-[rgb(var(--btp-text))] outline-none placeholder:text-slate-800"
                  />
                </div>

                {hasRecommendation ? (
                  <div
                    className={`mt-3.5 rounded-xl border p-3.5 transition duration-200 ${
                      openingDifference === 0
                        ? "border-emerald-500/18 bg-emerald-500/[0.05]"
                        : "border-amber-500/18 bg-amber-500/[0.05]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${
                            openingDifference === 0
                              ? "bg-emerald-500/[0.09] btp-success-readable-text ring-emerald-400/20"
                              : "bg-amber-500/[0.09] btp-warning-readable-text ring-amber-400/20"
                          }`}
                        >
                          {openingDifference === 0 ? (
                            <CheckCircle2 size={15} />
                          ) : (
                            <AlertTriangle size={15} />
                          )}
                        </span>

                        <div className="min-w-0">
                          <p
                            className={`truncate text-[11px] font-black ${
                              openingDifference === 0
                                ? "btp-success-readable-text"
                                : "btp-warning-readable-text"
                            }`}
                          >
                            {openingDifference === 0
                              ? "Sesuai sisa kas sebelumnya"
                              : `Selisih ${formatRupiah(
                                  Math.abs(openingDifference),
                                )}`}
                          </p>
                          <p className="mt-0.5 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Rekomendasi {formatRupiah(
                              recommendationAmount,
                            )}
                          </p>
                        </div>
                      </div>

                      {openingDifference !== 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpeningCash(recommendationAmount)
                          }
                          className="shrink-0 cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3 py-2 text-[9px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] hover:text-[rgb(var(--btp-text))]"
                        >
                          Gunakan
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3.5 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-3 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                    Kas awal adalah modal kembalian dan tidak dihitung
                    sebagai omzet.
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleOpenSession}
                  disabled={
                    openingCash <= 0 || submitting === "OPEN"
                  }
                  className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 py-3.5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition duration-200 hover:-translate-y-0.5 hover:opacity-95 hover:shadow-[0_12px_28px_rgb(var(--btp-primary-glow))] disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-40"
                >
                  <UnlockKeyhole size={15} />
                  {submitting === "OPEN"
                    ? "Membuka sesi kas..."
                    : "Konfirmasi & Buka Kas"}
                </button>

                <div className="mt-3 flex items-start gap-2 px-1 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  <ShieldCheck
                    size={13}
                    className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
                  />
                  Penjualan cash dan alur kas hari ini akan memakai
                  saldo awal tersebut.
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    );
  }
  const sessionOpen = session.status === "OPEN";
  const oldSessionWarning = session.is_old_open_session;

  return (
    <main className="studio-final cash-page-shell bqfo-cash cash-page-enter btp-page btp-page-scroll space-y-3 live-money-page">
      <LiveFinanceNav />
      <style>{`
        @keyframes cashPageEnter {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes cashCardEnter {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes cashReopenEnter {
          from { opacity: 0; transform: translateY(-4px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes cashCloseModalEnter {
          from { opacity: 0; transform: translateY(10px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes cashBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .cash-page-enter {
          animation: cashPageEnter 220ms ease-out both;
        }

        .cash-card-enter {
          animation: cashCardEnter 200ms ease-out both;
        }

        .cash-reopen-enter {
          animation: cashReopenEnter 180ms ease-out both;
        }

        .cash-close-modal-enter {
          animation: cashCloseModalEnter 220ms ease-out both;
        }

        .cash-backdrop-enter {
          animation: cashBackdropEnter 170ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .cash-page-enter,
          .cash-card-enter,
          .cash-reopen-enter,
          .cash-close-modal-enter,
          .cash-backdrop-enter {
            animation: none;
          }
        }
      `}</style>

      <header className="live-money-heading forma-cash-heading flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
              Kas Harian
            </h1>

            <span
              className={`rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.10em] ${
                sessionOpen
                  ? "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                  : "bg-slate-500/10 text-[rgb(var(--btp-text-muted))]"
              }`}
            >
              {session.status}
            </span>

            {oldSessionWarning && (
              <span className="rounded-lg bg-[rgb(var(--btp-warning-readable-soft))] px-2.5 py-1 text-[10px] font-black btp-warning-readable-text">
                Sesi hari sebelumnya
              </span>
            )}
          </div>

          <p className="mt-1.5 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            {formatDate(session.session_date)}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {sessionOpen ? (
            <button
              type="button"
              onClick={openCloseCashDrawer}
              className="cash-close-session-button flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-xs font-black transition duration-200 hover:-translate-y-0.5"
            >
              <LockKeyhole size={15} />
              Tutup Kas
            </button>
          ) : !oldSessionWarning ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void handleSendWhatsAppSummary(session)
                }
                disabled={
                  whatsappLoadingSessionId === session.id ||
                  session.turnover_snapshot === null ||
                  session.turnover_snapshot === undefined
                }
                title={
                  session.turnover_snapshot === null ||
                  session.turnover_snapshot === undefined
                    ? "Snapshot tidak tersedia untuk sesi lama"
                    : undefined
                }
                className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.08] px-4 text-xs font-black btp-success-readable-text transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-400/[0.12] disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-45"
              >
                <MessageCircle size={15} />
                {whatsappLoadingSessionId === session.id
                  ? "Membuka..."
                  : session.whatsapp_sent_at
                  ? "Kirim Ulang WhatsApp"
                  : "Kirim ke WhatsApp"}
              </button>

              <button
                type="button"
                onClick={() => setReopenPanelOpen(true)}
                className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-4 text-xs font-black text-[rgb(var(--btp-primary))] transition duration-200 hover:-translate-y-0.5 hover:bg-[rgb(var(--btp-primary-soft))]"
              >
                <UnlockKeyhole size={15} />
                Buka Kembali
              </button>
            </>
          ) : null}
        </div>
      </header>

      {oldSessionWarning && (
        <section className="flex items-start gap-3 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] px-4 py-3">
          <AlertTriangle
            size={17}
            className="mt-0.5 shrink-0 btp-warning-readable-text"
          />

          <p className="text-xs font-semibold leading-5 btp-warning-readable-text">
            {session.warning_message ||
              "Kas hari sebelumnya belum ditutup. Selesaikan sesi ini sebelum membuka kas hari ini."}
          </p>
        </section>
      )}

      {loadError && (
        <section className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/20 bg-rose-500/[0.06] px-4 py-3">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchTodaySession()}
            className="shrink-0 cursor-pointer rounded-xl border border-rose-300/15 bg-rose-300/[0.06] px-3 py-2 text-xs font-black text-rose-100 transition hover:bg-rose-300/[0.10]"
          >
            Coba lagi
          </button>
        </section>
      )}



      {hasCashReconciliationIssue && cashReconciliation && (
        <section className="flex flex-col gap-3 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle
              size={17}
              className="mt-0.5 shrink-0 btp-warning-readable-text"
            />

            <div className="min-w-0">
              <p className="text-xs font-black btp-warning-readable-text">
                Ringkasan kas perlu disinkronkan
              </p>
              <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                Expected tersimpan {formatRupiah(cashReconciliation.stored_expected_cash)},
                sedangkan hasil seluruh entry {formatRupiah(cashReconciliation.live_expected_cash)}.
                Selisih rekonsiliasi {formatRupiah(reconciliationMismatchAmount)}.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleRecalculateCashSession()}
            disabled={submitting === "RECALCULATE"}
            className="flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.08] px-3.5 text-[10px] font-black btp-warning-readable-text transition hover:bg-amber-500/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw size={14} />
            {submitting === "RECALCULATE"
              ? "Menyinkronkan..."
              : "Sinkronkan Kas"}
          </button>
        </section>
      )}

      {!sessionOpen && !oldSessionWarning && (
        <div className="cash-card-enter border-b border-[rgb(var(--btp-border))] pb-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]/[0.09] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/20">
                <CheckCircle2 size={16} />
              </span>

              <div className="min-w-0">
                <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Kas sudah ditutup
                </p>
                <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  {formatDateTime(session.closed_at)} · dibuka kembali{" "}
                  {Number(session.reopen_count || 0)}x
                </p>
              </div>
            </div>

            <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-3 lg:max-w-3xl">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  Kas Fisik
                </p>
                <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
                  {formatRupiah(session.closing_cash)}
                </p>
              </div>

              <div className="border-l border-[rgb(var(--btp-border))] pl-4">
                <p className="text-[9px] font-bold uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  Diambil Owner
                </p>
                <p className="number-display mt-1 text-sm font-black text-[rgb(var(--btp-text))]">
                  {formatRupiah(session.cash_withdrawn)}
                </p>
              </div>

              <div className="border-l border-[rgb(var(--btp-border))] pl-4">
                <p className="text-[9px] font-bold uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  Sisa Besok
                </p>
                <p className="number-display mt-1 text-sm font-black btp-warning-readable-text">
                  {formatRupiah(session.carry_forward_cash)}
                </p>
              </div>
            </div>
          </div>

          {session.turnover_snapshot !== null &&
            session.turnover_snapshot !== undefined && (
              <div className="mt-4 grid gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: "Omzet",
                    value: session.turnover_snapshot,
                    tone: "text-[rgb(var(--btp-text))]",
                  },
                  {
                    label: "Gross Profit sebelum THR",
                    value:
                      session.gross_profit_before_thr_snapshot,
                    tone: "btp-success-readable-text",
                  },
                  {
                    label: "THR Sesi",
                    value: session.thr_amount_snapshot,
                    tone: "btp-warning-readable-text",
                  },
                  {
                    label: "Gross Profit setelah THR",
                    value:
                      session.gross_profit_after_thr_snapshot,
                    tone: "btp-success-readable-text",
                  },
                  {
                    label: "Pengeluaran Harian",
                    value: session.daily_expense_snapshot,
                    tone: "text-rose-300",
                  },
                  {
                    label: "Net Profit",
                    value: session.net_profit_snapshot,
                    tone: "text-[rgb(var(--btp-primary))]",
                  },
                  {
                    label: "Setor Kas Simpanan",
                    value: session.owner_deposit_snapshot,
                    tone: "text-[rgb(var(--btp-text))]",
                  },
                  {
                    label: "Sisa Kas Laci",
                    value: session.closing_cash_snapshot,
                    tone: "btp-warning-readable-text",
                  },
                ].map((item) => (
                  <div key={item.label}>
                    <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                      {item.label}
                    </p>
                    <p
                      className={`number-display mt-1 text-sm font-black ${item.tone}`}
                    >
                      {formatRupiah(item.value)}
                    </p>
                  </div>
                ))}
              </div>
            )}

          {reopenPanelOpen && (
            <div className="cash-reopen-enter mt-4 border-t border-[rgb(var(--btp-border))] pt-4">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-end">
                <div>
                  <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Alasan Buka Kembali
                  </label>
                  <textarea
                    rows={2}
                    value={reopenReason}
                    onChange={(event) =>
                      setReopenReason(event.target.value)
                    }
                    placeholder="Contoh: ada customer datang setelah kas ditutup"
                    className="w-full resize-none rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-3 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setReopenPanelOpen(false);
                    setReopenReason("");
                  }}
                  className="min-h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] hover:text-[rgb(var(--btp-text))]"
                >
                  Batal
                </button>

                <button
                  type="button"
                  onClick={handleReopenSession}
                  disabled={submitting === "REOPEN"}
                  className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <UnlockKeyhole size={15} />
                  {submitting === "REOPEN"
                    ? "Membuka..."
                    : "Konfirmasi Buka Kembali"}
                </button>
              </div>

              {session.last_reopen_reason && (
                <p className="mt-3 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  Alasan terakhir: {session.last_reopen_reason}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="studio-cash-grid">
        <aside className="studio-cash-summary min-w-0">
          <div className="mb-5 flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
              <Wallet size={15} />
            </span>

            <div>
              <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                Ringkasan Kas
              </h2>
              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                Posisi kas pada sesi berjalan.
              </p>
            </div>
          </div>

          <div className="cash-system-block border-b pb-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="cash-system-label text-[9px] font-black uppercase tracking-[0.12em]">
                  Kas Sistem Saat Ini
                </p>
                <p className="cash-system-amount number-display mt-2 break-words text-3xl font-black tracking-tight">
                  {formatRupiah(summary.expectedCash)}
                </p>
              </div>

              <CircleDollarSign
                size={20}
                className="cash-system-icon shrink-0"
              />
            </div>

            <p className="cash-system-description mt-2 text-[9px] font-bold">
              Kas awal + masuk − keluar.
            </p>
          </div>

          <div className="divide-y divide-[rgb(var(--btp-border))]">
            {[
              {
                label: "Kas Awal",
                value: summary.opening,
                tone: "text-[rgb(var(--btp-text-muted))]",
              },
              {
                label: "Kas Masuk",
                value: summary.cashIn,
                tone: "btp-success-readable-text",
              },
              {
                label: "Kas Keluar",
                value: summary.cashOut,
                tone: "text-rose-300",
              },
              {
                label: "Expense",
                value: summary.operationalExpense,
                tone: "text-rose-300",
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-3 py-3"
              >
                <p className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                  {item.label}
                </p>
                <p
                  className={`number-display text-xs font-black ${item.tone}`}
                >
                  {formatRupiah(item.value)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-2xl border border-amber-400/20 bg-amber-400/[0.045] p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase tracking-[0.12em] btp-warning-readable-text">
                  Info THR Customer
                </p>
                <p className="number-display mt-1 text-lg font-black btp-warning-readable-text">
                  {formatRupiah(totalThrEarned)}
                </p>
              </div>

              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/[0.10] btp-warning-readable-text ring-1 ring-amber-400/20">
                <ReceiptText size={15} />
              </span>
            </div>

            <p className="mt-2 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
              THR yang didapat hari ini dari semua metode bayar. Ini hanya informasi dan tidak mengurangi kas laci.
            </p>

            {visibleThrItems.length > 0 ? (
              <div className="mt-3 divide-y divide-amber-400/15 overflow-hidden rounded-xl border border-amber-400/15 bg-[rgb(var(--btp-surface-2)/0.40)]">
                {visibleThrItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                        {item.customer_name || "Customer"}
                      </p>
                      <p className="mt-0.5 truncate text-[8px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {item.invoice_number || "Tanpa invoice"} · {getPaymentMethodLabel(item.payment_method)}
                      </p>
                    </div>

                    <p className="number-display shrink-0 text-[10px] font-black btp-warning-readable-text">
                      {formatRupiah(item.amount)}
                    </p>
                  </div>
                ))}

                {hiddenThrCount > 0 && (
                  <div className="px-3 py-2 text-[9px] font-bold text-[rgb(var(--btp-text-soft))]">
                    +{hiddenThrCount} transaksi THR lainnya
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.40)] px-3 py-2.5">
                <p className="text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  Belum ada customer yang mendapat THR pada sesi ini.
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 border-t border-[rgb(var(--btp-border))] pt-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                Total Entry
              </p>
              <p className="number-display text-xs font-black text-[rgb(var(--btp-text-muted))]">
                {session.cash_entries.length}
              </p>
            </div>

          </div>
        </aside>
        <div className="studio-cash-editor min-w-0">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
                <ReceiptText size={15} />
              </span>

              <div>
                <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Tambah Alur Kas
                </h2>
                <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  Catat kas manual di luar penjualan.
                </p>
              </div>
            </div>

            <span
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[9px] font-black ${
                sessionOpen
                  ? "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                  : "bg-slate-500/10 text-[rgb(var(--btp-text-soft))]"
              }`}
            >
              {sessionOpen ? "Aktif" : "Terkunci"}
            </span>
          </div>

          {sessionOpen ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setMoneyExchangeOpen(true)}
                className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-2.5 text-left transition hover:brightness-110"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]">
                  <ArrowDownLeft size={16} />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                    Tukar Uang
                  </span>
                  <span className="mt-0.5 block text-[9px] font-semibold leading-3 text-[rgb(var(--btp-text-soft))]">
                    Cash laci ↔ rekening usaha, tanpa pengaruh profit.
                  </span>
                </span>

                <span className="rounded-lg border border-[rgb(var(--btp-primary-border))] px-2 py-1 text-[9px] font-black text-[rgb(var(--btp-primary))]">
                  Buka
                </span>
              </button>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Tipe Alur
                </label>

                <div className="grid grid-cols-2 border-b border-[rgb(var(--btp-border))]">
                  <button
                    type="button"
                    onClick={() =>
                      setEntryForm((current) => ({
                        ...current,
                        entry_type: "IN",
                        category:
                          current.category ===
                          "OPERATIONAL_EXPENSE"
                            ? "OTHER"
                            : current.category,
                        affect_profit: false,
                      }))
                    }
                    className={`flex cursor-pointer items-center justify-center gap-2 border-b-2 px-3 py-2 text-xs font-black transition duration-200 ${
                      entryForm.entry_type === "IN"
                        ? "border-emerald-400 btp-success-readable-text"
                        : "border-transparent text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                    }`}
                  >
                    <Plus size={14} />
                    Kas Masuk
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setEntryForm((current) => ({
                        ...current,
                        entry_type: "OUT",
                        category: "OPERATIONAL_EXPENSE",
                        affect_profit: true,
                      }))
                    }
                    className={`flex cursor-pointer items-center justify-center gap-2 border-b-2 px-3 py-2 text-xs font-black transition duration-200 ${
                      entryForm.entry_type === "OUT"
                        ? "border-rose-400 text-rose-300"
                        : "border-transparent text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                    }`}
                  >
                    <Minus size={14} />
                    Kas Keluar
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Kategori
                </label>

                <CashDropdown
                  value={entryForm.category}
                  placeholder="Pilih kategori"
                  options={ENTRY_CATEGORIES.filter((category) =>
                    entryForm.entry_type === "IN"
                      ? category.value === "OTHER"
                      : true,
                  )}
                  onChange={(category) => {
                    setEntryForm((current) => ({
                      ...current,
                      category,
                      affect_profit:
                        category === "OPERATIONAL_EXPENSE",
                    }));
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Metode
                </label>

                <CashDropdown
                  value={entryForm.payment_method}
                  placeholder="Pilih metode"
                  options={PAYMENT_METHODS}
                  onChange={(paymentMethod) => {
                    setEntryForm((current) => ({
                      ...current,
                      payment_method: paymentMethod,
                    }));
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nominal
                </label>

                <div className="flex items-center border-b border-[rgb(var(--btp-border))] py-1.5 transition focus-within:border-[rgb(var(--btp-primary-border))]">
                  <span className="mr-2.5 text-xs font-black text-[rgb(var(--btp-text-soft))]">
                    Rp
                  </span>

                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatNumberInput(entryForm.amount)}
                    onChange={(event) =>
                      setEntryForm((current) => ({
                        ...current,
                        amount: parseNumberInput(
                          event.target.value,
                        ),
                      }))
                    }
                    placeholder="0"
                    className="w-full bg-transparent text-lg font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Keterangan
                </label>

                <textarea
                  rows={1}
                  value={entryForm.description}
                  onChange={(event) =>
                    setEntryForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="Contoh: uang makan karyawan"
                  className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-1.5 text-xs font-semibold leading-4 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </div>

              <p className="text-[9px] font-semibold leading-3 text-[rgb(var(--btp-text-soft))]">
                {entryForm.affect_profit
                  ? "Mengurangi profit dan kas fisik."
                  : entryForm.payment_method === "CASH"
                  ? "Mengubah kas fisik tanpa mengurangi profit."
                  : "Metode noncash tidak mengubah saldo laci."}
              </p>

              <button
                type="button"
                onClick={handleAddEntry}
                disabled={submitting === "ENTRY"}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 py-2.5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition duration-200 hover:-translate-y-0.5 hover:opacity-95 hover:shadow-[0_12px_28px_rgb(var(--btp-primary-glow))] disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-45"
              >
                <Save size={15} />
                {submitting === "ENTRY"
                  ? "Menyimpan..."
                  : "Simpan Alur Kas"}
              </button>
            </div>
          ) : (
            <div className="flex min-h-[290px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] text-center">
              <LockKeyhole size={20} className="text-[rgb(var(--btp-text-soft))]" />
              <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
                Kas sudah ditutup
              </p>
              <p className="mt-2 max-w-xs text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                Buka kembali sesi untuk menambah alur kas.
              </p>
            </div>
          )}
        </div>

        <div className="studio-cash-history min-w-0">
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-surface-2)/0.56)] text-[rgb(var(--btp-text-muted))] ring-1 ring-white/[0.07]">
                <History size={15} />
              </span>

              <div>
                <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Riwayat Hari Ini
                </h2>
                <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  {session.cash_entries.length} pencatatan kas.
                </p>
              </div>
            </div>

            <div className="flex border-b border-[rgb(var(--btp-border))]">
              {(
                [
                  ["ALL", "Semua"],
                  ["IN", "Masuk"],
                  ["OUT", "Keluar"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setEntryFilter(value)} aria-pressed={entryFilter === value}
                  className={`cursor-pointer border-b-2 px-2.5 py-1.5 text-[9px] font-black transition ${
                    entryFilter === value
                      ? "border-cyan-400 text-[rgb(var(--btp-primary))]"
                      : "border-transparent text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="flex min-h-[290px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] text-center">
              <ReceiptText size={20} className="text-[rgb(var(--btp-text-soft))]" />
              <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
                Belum ada alur kas
              </p>
              <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                Riwayat akan tampil otomatis.
              </p>
            </div>
          ) : (
            <div className="max-h-[430px] overflow-y-auto border-y border-[rgb(var(--btp-border))] py-2">
              {filteredEntries.map((entry) => {
                const cashIn = entry.entry_type === "IN";
                const affectsCash = entry.affect_cash !== false;

                return (
                  <div
                    key={entry.id}
                    className="group grid gap-3 rounded-xl px-3 py-3.5 transition duration-200 hover:bg-[rgb(var(--btp-surface-2)/0.56)] sm:grid-cols-[44px_minmax(0,1fr)_max-content] sm:items-center"
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-visible rounded-xl ring-1 ${
                        cashIn
                          ? "bg-emerald-500/[0.085] btp-success-readable-text ring-emerald-400/18"
                          : "bg-rose-500/[0.085] text-rose-300 ring-rose-400/18"
                      }`}
                    >
                      {cashIn ? (
                        <ArrowDownLeft size={17} strokeWidth={2.25} />
                      ) : (
                        <ArrowUpRight size={17} strokeWidth={2.25} />
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                          {getCategoryLabel(entry.category)}
                        </p>

                        <span
                          className={`shrink-0 text-[8px] font-black ${
                            entry.affect_profit
                              ? "btp-warning-readable-text"
                              : "text-[rgb(var(--btp-text-soft))]"
                          }`}
                        >
                          {entry.affect_profit
                            ? "Potong profit"
                            : "Non-profit"}
                        </span>

                        {!affectsCash && (
                          <span className="shrink-0 text-[8px] font-black text-[rgb(var(--btp-primary))]">
                            Noncash
                          </span>
                        )}
                      </div>

                      <p className="mt-1 line-clamp-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        {entry.description || "Tanpa keterangan"}
                      </p>

                      <p className="mt-1.5 text-[8px] font-bold text-[rgb(var(--btp-text-soft))]">
                        {formatDateTime(entry.created_at)} ·{" "}
                        {entry.payment_method || "CASH"}
                      </p>
                    </div>

                    <p
                      className={`number-display self-center whitespace-nowrap text-right text-sm font-black ${
                        cashIn
                          ? "btp-success-readable-text"
                          : "text-rose-300"
                      }`}
                    >
                      {cashIn ? "+" : "-"}
                      {formatRupiah(entry.amount)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>

      {cashSessions.length > 0 && (
        <section className="cash-card-enter rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.28)] p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                Histori Tutup Kas
              </h2>
              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                Snapshot final tidak dihitung ulang. Ringkasan dapat dikirim ulang ke WhatsApp Owner.
              </p>
            </div>
            <History
              size={17}
              className="shrink-0 text-[rgb(var(--btp-text-soft))]"
            />
          </div>

          <div className="divide-y divide-[rgb(var(--btp-border))]">
            {cashSessions.slice(0, 7).map((historySession) => {
              const snapshotReady =
                historySession.status === "CLOSED" &&
                historySession.turnover_snapshot !== null &&
                historySession.turnover_snapshot !== undefined;
              const isSending =
                whatsappLoadingSessionId === historySession.id;

              return (
                <div
                  key={historySession.id}
                  className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(110px,0.45fr))_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                      {formatDate(historySession.session_date)}
                    </p>
                    <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                      {historySession.cashier_name_snapshot ||
                        "Kasir belum tersimpan"}{" "}
                      · {historySession.status}
                      {historySession.whatsapp_sent_at
                        ? ` · WA ${formatDateTime(
                            historySession.whatsapp_sent_at,
                          )}`
                        : ""}
                    </p>
                  </div>

                  <div>
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Omzet
                    </p>
                    <p className="number-display mt-1 text-[11px] font-black text-[rgb(var(--btp-text-muted))]">
                      {snapshotReady
                        ? formatRupiah(
                            historySession.turnover_snapshot,
                          )
                        : "-"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Net Profit
                    </p>
                    <p className="number-display mt-1 text-[11px] font-black btp-success-readable-text">
                      {snapshotReady
                        ? formatRupiah(
                            historySession.net_profit_snapshot,
                          )
                        : "-"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[8px] font-bold uppercase tracking-[0.08em] text-[rgb(var(--btp-text-soft))]">
                      Setor
                    </p>
                    <p className="number-display mt-1 text-[11px] font-black text-[rgb(var(--btp-primary))]">
                      {snapshotReady
                        ? formatRupiah(
                            historySession.owner_deposit_snapshot,
                          )
                        : "-"}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void handleSendWhatsAppSummary(
                        historySession,
                      )
                    }
                    disabled={!snapshotReady || isSending}
                    title={
                      snapshotReady
                        ? undefined
                        : "Snapshot tidak tersedia untuk sesi lama"
                    }
                    className="flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.07] px-3 text-[9px] font-black btp-success-readable-text transition hover:bg-emerald-400/[0.11] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <MessageCircle size={13} />
                    {isSending
                      ? "Membuka..."
                      : historySession.whatsapp_sent_at
                      ? "Kirim Ulang"
                      : "Kirim WA"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {sessionOpen &&
        moneyExchangeOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-final-portal forma-dialog-backdrop fixed inset-0 z-[10030] grid place-items-center px-4 py-6 sm:px-6">
            <button
              type="button"
              aria-label="Tutup tukar uang"
              onClick={() => {
                if (submitting === "MONEY_EXCHANGE") return;
                setMoneyExchangeOpen(false);
              }}
              className="cash-backdrop-enter cash-modal-backdrop absolute inset-0 cursor-default backdrop-blur-[3px]"
            />

            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="money-exchange-title"
              className="cash-close-modal-enter cash-modal-shell relative z-10 w-full max-w-xl overflow-hidden rounded-3xl border"
            >
              <header className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div className="min-w-0">
                  <h2
                    id="money-exchange-title"
                    className="text-sm font-black text-[rgb(var(--btp-text))]"
                  >
                    Tukar Uang
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                    Catat cash laci dan rekening usaha tanpa memengaruhi profit.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setMoneyExchangeOpen(false)}
                  disabled={submitting === "MONEY_EXCHANGE"}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="space-y-4 p-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      setMoneyExchangeForm((current) => ({
                        ...current,
                        direction: "CASH_IN_BANK_OUT",
                      }))
                    }
                    className={`group cursor-pointer rounded-2xl border p-3 text-left transition ${
                      moneyExchangeForm.direction === "CASH_IN_BANK_OUT"
                        ? "border-emerald-400/35 bg-emerald-400/[0.09]"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                    }`}
                  >
                    <span className="flex items-start gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-400/[0.12] btp-success-readable-text ring-1 ring-emerald-400/20">
                        <ArrowDownLeft size={16} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                          Cash Masuk
                        </span>
                        <span className="mt-1 block text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          Kas laci bertambah, rekening usaha berkurang.
                        </span>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setMoneyExchangeForm((current) => ({
                        ...current,
                        direction: "BANK_IN_CASH_OUT",
                      }))
                    }
                    className={`group cursor-pointer rounded-2xl border p-3 text-left transition ${
                      moneyExchangeForm.direction === "BANK_IN_CASH_OUT"
                        ? "border-rose-400/35 bg-rose-400/[0.09]"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] hover:bg-[rgb(var(--btp-surface-2)/0.72)]"
                    }`}
                  >
                    <span className="flex items-start gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-400/[0.12] text-rose-300 ring-1 ring-rose-400/20">
                        <ArrowUpRight size={16} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-black text-[rgb(var(--btp-text))]">
                          Cash Keluar
                        </span>
                        <span className="mt-1 block text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                          Rekening usaha bertambah, kas laci berkurang.
                        </span>
                      </span>
                    </span>
                  </button>
                </div>

                <label className="block">
                  <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Nominal
                  </span>
                  <div className="flex items-center rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 py-3 transition focus-within:border-[rgb(var(--btp-primary-border))]">
                    <span className="mr-3 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                      Rp
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatNumberInput(moneyExchangeForm.amount)}
                      onChange={(event) =>
                        setMoneyExchangeForm((current) => ({
                          ...current,
                          amount: parseNumberInput(event.target.value),
                        }))
                      }
                      placeholder="0"
                      autoFocus
                      className="w-full bg-transparent text-2xl font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                    />
                  </div>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Pihak / Nama
                    </span>
                    <input
                      value={moneyExchangeForm.counterparty_name}
                      onChange={(event) =>
                        setMoneyExchangeForm((current) => ({
                          ...current,
                          counterparty_name: event.target.value,
                        }))
                      }
                      placeholder="Contoh: BCA / Pak A"
                      className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      Catatan
                    </span>
                    <input
                      value={moneyExchangeForm.notes}
                      onChange={(event) =>
                        setMoneyExchangeForm((current) => ({
                          ...current,
                          notes: event.target.value,
                        }))
                      }
                      placeholder="Opsional"
                      className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3 text-xs font-semibold text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>
                </div>

                <div className="rounded-2xl border border-amber-400/15 bg-amber-400/[0.055] px-3 py-2.5 text-[10px] font-semibold leading-4 text-amber-100/90">
                  {moneyExchangeForm.direction === "CASH_IN_BANK_OUT"
                    ? "Contoh: toko menerima uang cash dari orang lain, lalu toko transfer ke orang tersebut. Profit tidak berubah."
                    : "Contoh: orang lain transfer ke toko, lalu toko memberikan uang cash dari laci. Profit tidak berubah."}
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setMoneyExchangeOpen(false)}
                    disabled={submitting === "MONEY_EXCHANGE"}
                    className="min-h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.72)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Batal
                  </button>

                  <button
                    type="button"
                    onClick={handleMoneyExchange}
                    disabled={
                      submitting === "MONEY_EXCHANGE" ||
                      moneyExchangeForm.amount <= 0
                    }
                    className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Save size={15} />
                    {submitting === "MONEY_EXCHANGE"
                      ? "Memproses..."
                      : "Simpan Tukar Uang"}
                  </button>
                </div>
              </div>
            </section>
          </div>,
          document.body,
        )}

      {sessionOpen &&
        closeDrawerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-final-portal forma-dialog-backdrop fixed inset-0 z-[10000] grid place-items-center px-4 py-6 sm:px-6">
          <button
            type="button"
            aria-label="Tutup dialog penutupan kas"
            onClick={() => {
              if (submitting === "CLOSE") return;
              setCloseDrawerOpen(false);
            }}
            className="cash-backdrop-enter absolute inset-0 cursor-default cash-panel-surface/35 backdrop-blur-[1px]"
          />

          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cash-close-title"
            className="cash-close-modal-enter cash-modal-shell relative z-10 flex max-h-[min(780px,calc(100dvh-3rem))] w-full max-w-[920px] flex-col overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] cash-panel-surface shadow-[0_18px_48px_rgb(24_31_42_/_0.10)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]/[0.10] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/20">
                  <ShieldCheck size={18} />
                </span>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="cash-close-title"
                      className="text-sm font-black text-[rgb(var(--btp-text))] sm:text-base"
                    >
                      Tutup Kas Hari Ini
                    </h2>
                    <span className="rounded-md bg-[rgb(var(--btp-success-readable-soft))] px-2 py-1 text-[8px] font-black uppercase tracking-[0.10em] btp-success-readable-text">
                      Sesi Open
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    Cocokkan uang fisik, tentukan sisa besok, lalu konfirmasi.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setCloseDrawerOpen(false)}
                disabled={submitting === "CLOSE"}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <X size={17} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-4">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
                <aside className="space-y-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] p-4">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-text-soft))]">
                      Ringkasan Sesi
                    </p>
                    <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                      Pergerakan kas sebelum penutupan.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {[
                      {
                        label: "Kas Awal",
                        value: summary.opening,
                        tone: "text-[rgb(var(--btp-text))]",
                      },
                      {
                        label: "Kas Masuk",
                        value: summary.cashIn,
                        tone: "btp-success-readable-text",
                      },
                      {
                        label: "Kas Keluar",
                        value: summary.cashOut,
                        tone: "text-rose-300",
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-3"
                      >
                        <span className="text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                          {item.label}
                        </span>
                        <span
                          className={`number-display text-xs font-black ${item.tone}`}
                        >
                          {formatRupiah(item.value)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="cash-system-total-card rounded-xl border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="cash-system-total-label text-[9px] font-black uppercase tracking-[0.12em]">
                          Kas Sistem
                        </p>
                        <p className="cash-system-total-value number-display mt-1.5 text-xl font-black">
                          {formatRupiah(summary.expectedCash)}
                        </p>
                      </div>
                      <CircleDollarSign
                        size={22}
                        className="cash-system-total-icon"
                      />
                    </div>
                    <p className="cash-system-total-note mt-2 text-[9px] font-semibold">
                      Nominal yang seharusnya tersedia di laci.
                    </p>
                  </div>
                </aside>

                <div className="space-y-4 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] p-4 sm:p-4">
                  <div className="grid gap-3 lg:grid-cols-3">
                    <div>
                      <label className="mb-2 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Kas Fisik Akhir
                      </label>

                      <div className="flex items-center rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 py-3.5 transition focus-within:border-[rgb(var(--btp-primary-border))] focus-within:bg-[rgb(var(--btp-surface-2)/0.56)]">
                        <span className="mr-3 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                          Rp
                        </span>
                        <input
                          autoFocus
                          type="text"
                          inputMode="numeric"
                          value={formatNumberInput(closingCash)}
                          onChange={(event) =>
                            setClosingCash(
                              parseNumberInput(event.target.value),
                            )
                          }
                          placeholder="0"
                          className="w-full min-w-0 bg-transparent text-xl font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-2 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Dipindahkan dari Laci
                      </label>

                      <div className="flex items-center rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-4 py-3.5 transition focus-within:border-[rgb(var(--btp-primary-border))] focus-within:shadow-[0_12px_28px_rgb(var(--btp-primary-glow))]">
                        <span className="mr-3 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                          Rp
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberInput(ownerWithdrawCash)}
                          onChange={(event) =>
                            setOwnerWithdrawCash(
                              parseNumberInput(event.target.value),
                            )
                          }
                          placeholder="0"
                          className="w-full min-w-0 bg-transparent text-xl font-black text-[rgb(var(--btp-primary))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                        />
                      </div>
                      <p className="mt-2 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Total uang yang keluar dari laci. Nilai ini akan dibagi ke Kas Simpanan dan Kas THR.
                      </p>
                    </div>

                    <div>
                      <label className="mb-2 block text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                        Alokasi Kas THR
                      </label>

                      <div className="flex items-center rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.055] px-4 py-3.5 transition focus-within:border-amber-400/50">
                        <span className="mr-3 text-sm font-black text-[rgb(var(--btp-text-soft))]">
                          Rp
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberInput(thrReserveCash)}
                          onChange={(event) =>
                            setThrReserveCash(
                              parseNumberInput(event.target.value),
                            )
                          }
                          placeholder="0"
                          className="w-full min-w-0 bg-transparent text-xl font-black btp-warning-readable-text outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                        />
                      </div>
                      <p className="mt-2 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Belum didanai {formatRupiah(currentThrUnfunded)} · Kas THR saat ini {formatRupiah(currentThrCashReserve)}.
                      </p>
                    </div>
                  </div>



                  <div className="grid gap-3 lg:grid-cols-4">
                    <div
                      className={`rounded-xl border p-4 ${
                        closingDifference === 0
                          ? "border-[rgb(var(--btp-success-readable-border))] bg-emerald-500/[0.055]"
                          : closingDifference > 0
                          ? "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.055]"
                          : "border-rose-500/20 bg-rose-500/[0.055]"
                      }`}
                    >
                      <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Selisih Kas
                      </p>
                      <p
                        className={`number-display mt-2 break-words text-lg font-black ${
                          closingDifference === 0
                            ? "btp-success-readable-text"
                            : closingDifference > 0
                            ? "btp-warning-readable-text"
                            : "text-rose-300"
                        }`}
                      >
                        {formatRupiah(closingDifference)}
                      </p>
                      <p className="mt-1.5 text-[8px] font-bold leading-4 text-[rgb(var(--btp-text-soft))]">
                        {closingDifference === 0
                          ? "Kas seimbang"
                          : closingDifference > 0
                          ? "Kas fisik lebih"
                          : "Kas fisik kurang"}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                      <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Masuk Kas Simpanan
                      </p>
                      <p className="number-display mt-2 break-words text-lg font-black text-[rgb(var(--btp-primary))]">
                        {formatRupiah(cashStorageDeposit)}
                      </p>
                      <p className="mt-1.5 text-[8px] font-bold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Dipindahkan dari laci setelah alokasi Kas THR.
                      </p>
                    </div>

                    <div className={`rounded-xl border p-4 ${thrAllocationInvalid ? "border-rose-500/20 bg-rose-500/[0.055]" : "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.045]"}`}>
                      <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Masuk Kas THR
                      </p>
                      <p className={`number-display mt-2 break-words text-lg font-black ${thrAllocationInvalid ? "text-rose-300" : "btp-warning-readable-text"}`}>
                        {formatRupiah(thrReserveCash)}
                      </p>
                      <p className="mt-1.5 text-[8px] font-bold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Transfer internal. Tidak memotong profit lagi.
                      </p>
                    </div>

                    <div
                      className={`rounded-xl border p-4 ${
                        calculatedCarryForwardCash < 0
                          ? "border-rose-500/20 bg-rose-500/[0.055]"
                          : "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.045]"
                      }`}
                    >
                      <p className="text-[8px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Sisa Besok
                      </p>
                      <p
                        className={`number-display mt-2 break-words text-lg font-black ${
                          calculatedCarryForwardCash < 0
                            ? "text-rose-300"
                            : "btp-warning-readable-text"
                        }`}
                      >
                        {formatRupiah(calculatedCarryForwardCash)}
                      </p>
                      <p className="mt-1.5 text-[8px] font-bold leading-4 text-[rgb(var(--btp-text-soft))]">
                        Kas fisik − dipindahkan dari laci.
                      </p>
                    </div>
                  </div>

                  {(calculatedCarryForwardCash < 0 || thrAllocationInvalid) && (
                    <div className="flex items-start gap-3 rounded-xl border border-rose-500/20 bg-rose-500/[0.055] p-3.5">
                      <AlertTriangle
                        size={15}
                        className="mt-0.5 shrink-0 text-rose-300"
                      />
                      <p className="text-[10px] font-semibold leading-4 text-rose-200">
                        {thrAllocationInvalid
                          ? "Alokasi Kas THR tidak boleh melebihi total uang yang dipindahkan dari laci."
                          : "Uang yang dipindahkan dari laci tidak boleh melebihi kas fisik akhir."}
                      </p>
                    </div>
                  )}

                  <div className="flex items-start gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-3.5 py-3">
                    <ShieldCheck
                      size={14}
                      className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
                    />
                    <p className="text-[9px] font-semibold leading-3 text-[rgb(var(--btp-text-soft))]">
                      Setelah ditutup, transaksi baru memerlukan buka
                      kembali sesi kas oleh owner.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] cash-panel-surface/95 px-4 py-3.5 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="hidden text-[9px] font-semibold text-[rgb(var(--btp-text-soft))] sm:block">
                Pastikan uang fisik sudah dihitung sebelum konfirmasi.
              </p>

              <div className="flex gap-2 sm:min-w-[330px]">
                <button
                  type="button"
                  onClick={() => setCloseDrawerOpen(false)}
                  disabled={submitting === "CLOSE"}
                  className="min-h-11 flex-1 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 text-[11px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Batal
                </button>

                <button
                  type="button"
                  onClick={handleCloseSession}
                  disabled={
                    closingCash <= 0 ||
                    calculatedCarryForwardCash < 0 ||
                    thrAllocationInvalid ||
                    submitting === "CLOSE"
                  }
                  className="cash-close-session-button flex min-h-11 flex-[1.45] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-[11px] font-black transition disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <LockKeyhole size={14} />
                  {submitting === "CLOSE"
                    ? "Menutup Kas..."
                    : "Konfirmasi Tutup Kas"}
                </button>
              </div>
            </footer>
          </section>
          </div>,
          document.body,
        )}
      {!sessionOpen &&
        sessionDifference !== 0 &&
        session.difference_status === "PENDING" && (
          <section
            className={`overflow-hidden rounded-xl border ${
              hasCashSurplus
                ? "border-emerald-500/20 bg-emerald-500/[0.045]"
                : "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.045]"
            }`}
          >
            <SectionTitle
              icon={hasCashSurplus ? ArrowUpRight : AlertTriangle}
              title={
                hasCashSurplus
                  ? "Selisih Lebih Kas"
                  : "Selisih Minus Kas"
              }
              note={
                hasCashSurplus
                  ? "Kas fisik lebih besar dari kas sistem. Catat sebagai keuntungan selisih kas."
                  : "Kas fisik lebih kecil dari kas sistem. Owner perlu memilih penyelesaiannya."
              }
            />

            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nilai Selisih
                </p>

                <p
                  className={`number-display mt-2 text-2xl font-black ${
                    hasCashSurplus
                      ? "btp-success-readable-text"
                      : "btp-warning-readable-text"
                  }`}
                >
                  {formatRupiah(session.difference)}
                </p>

                {hasCashSurplus && (
                  <p className="mt-1 text-[10px] font-semibold btp-success-readable-text">
                    Selisih lebih bukan kerugian dan tidak perlu diabaikan.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {hasCashSurplus ? (
                  <button
                    type="button"
                    onClick={handleApproveGain}
                    disabled={submitting === "APPROVE"}
                    className="flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-xs font-black text-white transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUpRight size={14} />
                    Catat sebagai Keuntungan
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleIgnoreDifference}
                      disabled={submitting === "IGNORE"}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 py-3 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.56)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RotateCcw size={14} />
                      Abaikan Selisih
                    </button>

                    <button
                      type="button"
                      onClick={handleApproveLoss}
                      disabled={submitting === "APPROVE"}
                      className="flex cursor-pointer items-center gap-2 rounded-xl bg-rose-500 px-4 py-3 text-xs font-black text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <AlertTriangle size={14} />
                      Catat sebagai Kerugian
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        )}

      {!sessionOpen &&
        session.difference_status &&
        session.difference_status !== "PENDING" && (
          <section className="flex items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.56)] px-4 py-3">
            <CheckCircle2
              size={17}
              className="shrink-0 btp-success-readable-text"
            />

            <div>
              <p className="text-xs font-black text-[rgb(var(--btp-text-muted))]">
                Sesi kas telah selesai
              </p>
              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                Status selisih: {getDifferenceStatusLabel(session.difference_status)}
                {session.difference_note
                  ? ` · ${session.difference_note}`
                  : ""}
              </p>
            </div>
          </section>
        )}
    </main>
  );
}