import "./studio-final.css";
import LiveFinanceNav from "../components/LiveFinanceNav";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  AlertTriangle,
  Banknote,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  History,
  RefreshCcw,
  Search,
  ShieldCheck,
  TrendingDown,
  WalletCards,
  X,
} from "lucide-react";

import api from "../api/api";
import "./finance-focus.css";

type FinancialAccount = {
  id: number;
  code: string;
  name: string;
  account_type: string;
  balance: number | string;
  is_active: boolean;
};

type FinancialEntry = {
  id: number;
  account_id: number;
  direction: "IN" | "OUT" | string;
  category: string;
  amount: number | string;
  balance_before: number | string;
  balance_after: number | string;
  transfer_group?: string | null;
  reference_type?: string | null;
  reference_id?: number | null;
  description?: string | null;
  created_at?: string | null;
  account?: FinancialAccount | null;
  creator?: {
    id: number;
    name?: string | null;
    username?: string | null;
    role?: string | null;
  } | null;
};

type FinanceReconciliationAccount = {
  account_id: number;
  account_code: string;
  account_name: string;
  account_balance: number;
  ledger_balance: number;
  difference: number;
  entry_count: number;
  chain_issue_count: number;
  is_reconciled: boolean;
};

type FinanceOverview = {
  is_initialized?: boolean;
  missing_accounts?: string[];
  range?: {
    is_filtered: boolean;
    start_date?: string | null;
    end_date?: string | null;
    entry_count?: number;
    returned_entry_count?: number;
    is_truncated?: boolean;
  };
  summary: {
    cash_storage_balance: number;
    business_bank_balance: number;
    thr_cash_reserve_balance: number;
    total_business_fund: number;
    total_fund_including_thr: number;
    today_in?: number;
    today_out?: number;
    today_net?: number;
    today_internal_transfer?: number;
    today_entry_count?: number;
    period_in?: number;
    period_out?: number;
    period_net?: number;
    period_internal_transfer?: number;
    period_entry_count?: number;
    total_entry_count?: number;
  };
  reconciliation?: {
    is_reconciled: boolean;
    issue_count: number;
    checked_at: string;
    accounts: FinanceReconciliationAccount[];
  };
  accounts: FinancialAccount[];
  recent_entries: FinancialEntry[];
};

/*
 * FinancePage manual theme cleanup v1:
 * - Finance account cards, summary panels, forms, history table, dropdowns, and modals use theme-aware surfaces.
 * - Account colors stay semantic but readable in light mode.
 * - Page dropdowns stay below MainLayout dropdowns; modals use global modal layer.
 */

type AccountFilter =
  | "ALL"
  | "CASH_STORAGE"
  | "BUSINESS_BANK"
  | "THR_CASH_RESERVE";
type DirectionFilter = "ALL" | "IN" | "OUT";
type TransferAccountCode = Exclude<AccountFilter, "ALL">;

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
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

function formatDateOnlyLabel(value?: string | null) {
  if (!value) return "-";

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatFinanceRangeLabel(startDate?: string | null, endDate?: string | null) {
  if (!startDate || !endDate) return "Hari Ini";

  return `${formatDateOnlyLabel(startDate)} - ${formatDateOnlyLabel(endDate)}`;
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCurrentMonthDateRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);

  return {
    startDate: toDateInputValue(start),
    endDate: toDateInputValue(now),
  };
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

function getCategoryLabel(category: string) {
  const labels: Record<string, string> = {
    OPENING_BALANCE: "Saldo Awal",
    MANUAL_ADJUSTMENT: "Koreksi Saldo",
    SALE: "Penjualan",
    SALE_PAYMENT: "Pembayaran Penjualan",
    CUSTOMER_DEBT_PAYMENT: "Pembayaran Piutang",
    PURCHASE_PAYMENT: "Bayar Supplier",
    SUPPLIER_DEBT_PAYMENT: "Bayar Supplier",
    RETURN_REFUND: "Refund Retur",
    EXCHANGE_ADD: "Tukar Tambah",
    EXCHANGE_REFUND: "Refund Exchange",
    CASH_CLOSE_DEPOSIT: "Setoran Kas Harian",
    ACCOUNT_TRANSFER: "Transfer Dana",
    MARKUP_COMMISSION_PAYMENT: "Komisi Tukang",
    OPERATIONAL_EXPENSE: "Pengeluaran Operasional",
    OWNER_WITHDRAWAL: "Pengambilan Owner",
    NON_PROFIT_OUTFLOW: "Pengeluaran Non-Profit",
    CUSTOMER_THR_PAYOUT: "Berikan THR Customer",
    THIRD_PARTY_REMITTANCE: "Penyerahan Dana Titipan",
    THIRD_PARTY_REFUND: "Refund Dana Titipan",
  };

  return labels[category] || category.replace(/_/g, " ");
}

function getAccountLabel(code?: string | null) {
  if (code === "CASH_STORAGE") return "Kas Simpanan";
  if (code === "BUSINESS_BANK") return "Rekening Usaha";
  if (code === "THR_CASH_RESERVE") return "Kas THR";

  return code || "-";
}

function getAccountIcon(code?: string | null) {
  if (code === "CASH_STORAGE") return WalletCards;
  if (code === "BUSINESS_BANK") return Building2;
  if (code === "THR_CASH_RESERVE") return Banknote;

  return CircleDollarSign;
}

function getEntryTone(entry: FinancialEntry) {
  if (entry.direction === "IN") {
    return {
      iconClass: "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text ring-emerald-400/15",
      amountClass: "btp-success-readable-text",
      sign: "+",
      label: "Masuk",
    };
  }

  return {
    iconClass: "bg-rose-500/10 text-rose-300 ring-rose-400/15",
    amountClass: "text-rose-300",
    sign: "-",
    label: "Keluar",
  };
}

function getApiErrorMessage(error: unknown, fallback: string) {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error
  ) {
    const response = (error as {
      response?: {
        data?: {
          message?: unknown;
        };
      };
    }).response;

    const message = response?.data?.message;

    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  return fallback;
}

function FilterPill({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 cursor-pointer rounded-xl border px-3 text-xs font-black transition ${
        active
          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] shadow-[0_0_22px_rgba(34,211,238,0.06)]"
          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text-muted))]"
      }`}
    >
      {children}
    </button>
  );
}

type FinanceDropdownOption = {
  value: string;
  label: string;
  description?: string;
};

function FinanceDropdown({
  value,
  options,
  placeholder,
  onChange,
}: {
  value: string;
  options: FinanceDropdownOption[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((option) => option.value === value);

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
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={dropdownRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-2xl border px-2.5 py-2.5 text-left transition ${
          open
            ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] shadow-[0_12px_28px_rgb(var(--btp-primary-glow))]"
            : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:border-[rgb(var(--btp-primary-border))]"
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
            <span className="mt-1 block truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {selectedOption.description}
            </span>
          )}
        </span>

        <ChevronDown
          size={15}
          className={`shrink-0 text-[rgb(var(--btp-text-soft))] transition-transform ${
            open ? "rotate-180 text-[rgb(var(--btp-primary))]" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-[100010] mt-2 overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] finance-panel-surface p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.35)] ring-1 ring-white/[0.04]"
        >
          <div className="max-h-56 overflow-y-auto">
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
                  className={`group flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-[rgb(var(--btp-primary-soft))]"
                      : "hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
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
                      <span className="mt-1 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        {option.description}
                      </span>
                    )}
                  </span>

                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition ${
                      active
                        ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                        : "bg-[rgb(var(--btp-surface-2)/0.58)] text-transparent group-hover:text-[rgb(var(--btp-text-soft))]"
                    }`}
                  >
                    <CheckCircle2 size={13} />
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

function AccountCard({
  title,
  value,
  note,
  icon: Icon,
  active,
  onClick,
}: {
  title: string;
  value: string;
  note: string;
  icon: React.ElementType;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={onClick ? Boolean(active) : undefined}
      className={`live-money-account group relative min-h-[132px] overflow-hidden rounded-3xl border p-4 text-left transition duration-300 ${
        active
          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] shadow-[0_0_35px_rgba(34,211,238,0.08)]"
          : "border-[rgb(var(--btp-border))] finance-panel-surface hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
      }`}
    >

      <div className="relative z-10 flex h-full flex-col justify-between gap-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-text-soft))]">
              {title}
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text))]0">
              {note}
            </p>
          </div>

          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-primary))] ring-1 ring-white/[0.08]">
            <Icon size={18} />
          </span>
        </div>

        <h2 className="break-words text-xl font-black tracking-tight text-[rgb(var(--btp-text))]">
          {value}
        </h2>
      </div>
    </button>
  );
}

function EmptyState() {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center rounded-3xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 ring-1 ring-white/[0.07]">
        <History size={20} />
      </span>

      <h3 className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
        Belum ada mutasi
      </h3>
      <p className="mt-1 max-w-sm text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
        Mutasi Kas Simpanan dan Rekening Usaha akan tampil di sini setelah ada
        setoran kas, pembayaran supplier, refund, komisi, atau transfer dana.
      </p>
    </div>
  );
}

export default function FinancePage() {
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [initializing, setInitializing] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  const [accountFilter, setAccountFilter] =
    useState<AccountFilter>("ALL");
  const [directionFilter, setDirectionFilter] =
    useState<DirectionFilter>("ALL");
  const [search, setSearch] = useState("");
  const [dateRangeDraft, setDateRangeDraft] = useState({
    start_date: "",
    end_date: "",
  });
  const [appliedDateRange, setAppliedDateRange] = useState({
    start_date: "",
    end_date: "",
  });

  const [transferOpen, setTransferOpen] = useState(false);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [outflowOpen, setOutflowOpen] = useState(false);
  const [transferSaving, setTransferSaving] = useState(false);
  const [adjustmentSaving, setAdjustmentSaving] = useState(false);
  const [outflowSaving, setOutflowSaving] = useState(false);
  const [transferForm, setTransferForm] = useState({
    from_account_code: "CASH_STORAGE" as TransferAccountCode,
    to_account_code: "BUSINESS_BANK" as TransferAccountCode,
    amount: 0,
    notes: "",
  });

  const [adjustmentForm, setAdjustmentForm] = useState({
    account_code: "CASH_STORAGE" as "CASH_STORAGE" | "BUSINESS_BANK",
    direction: "IN" as "IN" | "OUT",
    category: "OPENING_BALANCE" as "OPENING_BALANCE" | "MANUAL_ADJUSTMENT",
    amount: 0,
    notes: "",
  });

  const [outflowForm, setOutflowForm] = useState({
    account_code: "BUSINESS_BANK" as "CASH_STORAGE" | "BUSINESS_BANK",
    category: "OPERATIONAL_EXPENSE" as
      | "OPERATIONAL_EXPENSE"
      | "OWNER_WITHDRAWAL"
      | "NON_PROFIT_OUTFLOW",
    amount: 0,
    notes: "",
  });

  const fetchOverview = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const hasDateRange =
        Boolean(appliedDateRange.start_date) &&
        Boolean(appliedDateRange.end_date);
      const response = await api.get("/finance/overview", {
        params: hasDateRange
          ? {
              startDate: appliedDateRange.start_date,
              endDate: appliedDateRange.end_date,
              limit: 2000,
            }
          : undefined,
      });
      setOverview(response.data);
    } catch (error) {
      console.error("Gagal mengambil data keuangan usaha:", error);
      setLoadError(
        getApiErrorMessage(error, "Data Keuangan Usaha belum dapat dimuat."),
      );
    } finally {
      setLoading(false);
    }
  }, [appliedDateRange.end_date, appliedDateRange.start_date]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchOverview();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchOverview]);

  const entries = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return (overview?.recent_entries || []).filter((entry) => {
      const accountMatch =
        accountFilter === "ALL" ||
        entry.account?.code === accountFilter;

      const directionMatch =
        directionFilter === "ALL" ||
        entry.direction === directionFilter;

      const searchText = [
        entry.category,
        entry.description,
        entry.reference_type,
        entry.account?.name,
        entry.account?.code,
      ]
        .join(" ")
        .toLowerCase();

      return (
        accountMatch &&
        directionMatch &&
        (!keyword || searchText.includes(keyword))
      );
    });
  }, [accountFilter, directionFilter, overview, search]);

  const todayIn = Number(overview?.summary.today_in || 0);
  const todayOut = Number(overview?.summary.today_out || 0);
  const todayInternalTransfer = Number(
    overview?.summary.today_internal_transfer || 0,
  );
  const isDateRangeActive = Boolean(
    appliedDateRange.start_date && appliedDateRange.end_date,
  );
  const displayedIn = isDateRangeActive
    ? Number(overview?.summary.period_in || 0)
    : todayIn;
  const displayedOut = isDateRangeActive
    ? Number(overview?.summary.period_out || 0)
    : todayOut;
  const displayedInternalTransfer = isDateRangeActive
    ? Number(overview?.summary.period_internal_transfer || 0)
    : todayInternalTransfer;
  const displayedEntryCount = isDateRangeActive
    ? Number(overview?.summary.period_entry_count || 0)
    : Number(overview?.summary.today_entry_count || 0);
  const displayedPeriodLabel = isDateRangeActive
    ? formatFinanceRangeLabel(
        appliedDateRange.start_date,
        appliedDateRange.end_date,
      )
    : "Hari Ini";
  const ownerAuditActive =
    directionFilter === "OUT" && search.trim().toLowerCase() === "owner";
  const ownerAuditTotal = ownerAuditActive
    ? entries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0)
    : 0;

  const handleApplyDateRange = () => {
    if (!dateRangeDraft.start_date || !dateRangeDraft.end_date) {
      alert("Tanggal awal dan tanggal akhir wajib diisi");
      return;
    }

    if (dateRangeDraft.start_date > dateRangeDraft.end_date) {
      alert("Tanggal awal tidak boleh melewati tanggal akhir");
      return;
    }

    setAppliedDateRange({ ...dateRangeDraft });
  };

  const handleResetDateRange = () => {
    setDateRangeDraft({ start_date: "", end_date: "" });
    setAppliedDateRange({ start_date: "", end_date: "" });
  };


  const handleInitializeFinance = async () => {
    try {
      setInitializing(true);

      await api.post("/finance/initialize");
      await fetchOverview();
    } catch (error) {
      console.error("Gagal membuat akun Keuangan Usaha:", error);
      alert(getApiErrorMessage(error, "Gagal membuat akun Keuangan Usaha"));
    } finally {
      setInitializing(false);
    }
  };

  const handleReconcileFinance = async () => {
    const confirmed = window.confirm(
      "Sinkronkan saldo Rekening Usaha dan Kas Simpanan dari seluruh ledger? Proses ini tidak membuat transaksi baru.",
    );

    if (!confirmed) return;

    try {
      setReconciling(true);

      const response = await api.post("/finance/reconcile");
      await fetchOverview();

      alert(
        response.data?.message ||
          "Ledger Keuangan Usaha berhasil disinkronkan",
      );
    } catch (error) {
      console.error("Gagal menyinkronkan ledger keuangan:", error);
      alert(
        getApiErrorMessage(
          error,
          "Gagal menyinkronkan ledger Keuangan Usaha",
        ),
      );
    } finally {
      setReconciling(false);
    }
  };

  const handleTransfer = async () => {
    if (transferForm.amount <= 0) {
      alert("Nominal transfer dana wajib lebih dari 0");
      return;
    }

    if (transferForm.from_account_code === transferForm.to_account_code) {
      alert("Akun asal dan tujuan tidak boleh sama");
      return;
    }

    try {
      setTransferSaving(true);

      await api.post("/finance/transfer", {
        ...transferForm,
        notes: transferForm.notes.trim(),
      });

      setTransferOpen(false);
      setTransferForm({
        from_account_code: "CASH_STORAGE",
        to_account_code: "BUSINESS_BANK",
        amount: 0,
        notes: "",
      });

      await fetchOverview();
    } catch (error) {
      console.error("Gagal transfer dana usaha:", error);
      alert(getApiErrorMessage(error, "Gagal transfer dana usaha"));
    } finally {
      setTransferSaving(false);
    }
  };


  const handleOutflow = async () => {
    if (outflowForm.amount <= 0) {
      alert("Nominal transaksi wajib lebih dari 0");
      return;
    }

    if (!outflowForm.notes.trim()) {
      alert("Catatan wajib diisi agar histori jelas");
      return;
    }

    try {
      setOutflowSaving(true);
      let allowDuplicateOwnerWithdrawal = false;

      if (outflowForm.category === "OWNER_WITHDRAWAL") {
        const currentMonth = getCurrentMonthDateRange();
        const existingResponse = await api.get<FinancialEntry[]>(
          "/finance/entries",
          {
            params: {
              category: "OWNER_WITHDRAWAL",
              startDate: currentMonth.startDate,
              endDate: currentMonth.endDate,
              limit: 100,
            },
          },
        );
        const existingEntries = existingResponse.data || [];

        if (existingEntries.length > 0) {
          const existingTotal = existingEntries.reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0,
          );
          const confirmed = window.confirm(
            `Bulan ini sudah ada ${existingEntries.length} pengambilan owner dengan total ${formatRupiah(existingTotal)}. ` +
              "Simpan pengambilan owner baru juga? Pilih Cancel jika Anda sedang mengecek kemungkinan data double.",
          );

          if (!confirmed) return;
          allowDuplicateOwnerWithdrawal = true;
        }
      }

      await api.post("/finance/outflow", {
        ...outflowForm,
        notes: outflowForm.notes.trim(),
        allow_duplicate_owner_withdrawal: allowDuplicateOwnerWithdrawal,
      });

      setOutflowOpen(false);
      setOutflowForm({
        account_code: "BUSINESS_BANK",
        category: "OPERATIONAL_EXPENSE",
        amount: 0,
        notes: "",
      });

      await fetchOverview();
    } catch (error) {
      console.error("Gagal mencatat transaksi dana usaha:", error);
      alert(getApiErrorMessage(error, "Gagal mencatat transaksi dana usaha"));
    } finally {
      setOutflowSaving(false);
    }
  };


  const handleAdjustment = async () => {
    if (adjustmentForm.amount <= 0) {
      alert("Nominal saldo wajib lebih dari 0");
      return;
    }

    try {
      setAdjustmentSaving(true);

      await api.post("/finance/adjustment", {
        ...adjustmentForm,
        notes: adjustmentForm.notes.trim(),
      });

      setAdjustmentOpen(false);
      setAdjustmentForm({
        account_code: "CASH_STORAGE",
        direction: "IN",
        category: "OPENING_BALANCE",
        amount: 0,
        notes: "",
      });

      await fetchOverview();
    } catch (error) {
      console.error("Gagal mencatat saldo:", error);
      alert(getApiErrorMessage(error, "Gagal mencatat saldo"));
    } finally {
      setAdjustmentSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="studio-final finance-page-shell bqfo-finance w-full max-w-none space-y-3 live-money-page">
      <LiveFinanceNav />
        <div className="h-32 animate-pulse rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="h-32 animate-pulse rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
          <div className="h-32 animate-pulse rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
          <div className="h-32 animate-pulse rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
        </div>
        <div className="h-[430px] animate-pulse rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="w-full max-w-none text-[rgb(var(--btp-text))] live-money-page">
      <LiveFinanceNav />
        <div className="rounded-3xl border border-rose-400/20 bg-rose-500/[0.08] p-5 text-sm font-bold text-rose-200">
          {loadError}
        </div>
      </main>
    );
  }


  if (overview && overview.is_initialized === false) {
    return (
      <main className="w-full max-w-none text-[rgb(var(--btp-text))] live-money-page">
      <LiveFinanceNav />
        <section className="relative min-h-[calc(100vh-8rem)] overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] finance-panel-surface p-5 shadow-[0_24px_80px_rgba(0,0,0,0.22)]">
          <div className="absolute -right-32 -top-32 h-80 w-80 rounded-full bg-[rgb(var(--btp-primary-soft))] blur-3xl" />
          <div className="absolute -bottom-32 left-20 h-72 w-72 rounded-full bg-[rgb(var(--btp-primary-soft))] blur-3xl" />

          <div className="relative z-10 flex min-h-[calc(100vh-10.5rem)] items-center justify-center">
            <div className="w-full max-w-2xl text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] ring-1 ring-cyan-300/20">
                <CircleDollarSign size={28} />
              </div>

              <div className="mx-auto mt-5 flex w-fit items-center gap-2 rounded-full border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-[rgb(var(--btp-primary))]">
                Setup Keuangan Usaha
              </div>

              <h1 className="mt-4 text-2xl font-black tracking-tight text-[rgb(var(--btp-text))] sm:text-3xl">
                Buat akun keuangan usaha dulu
              </h1>

              <p className="mx-auto mt-3 max-w-xl text-sm font-semibold leading-6 text-[rgb(var(--btp-text))]0">
                Karena database masih kosong, sistem perlu membuat dua akun
                utama sebelum halaman Keuangan Usaha bisa dipakai.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-4 text-left">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-primary))] ring-1 ring-white/[0.08]">
                    <WalletCards size={18} />
                  </span>
                  <h2 className="mt-4 text-sm font-black text-[rgb(var(--btp-text))]">
                    Kas Simpanan
                  </h2>
                  <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Cash usaha di luar laci harian. Contoh: uang yang owner
                    simpan setelah tutup kas.
                  </p>
                </div>

                <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] p-4 text-left">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-primary))] ring-1 ring-white/[0.08]">
                    <Building2 size={18} />
                  </span>
                  <h2 className="mt-4 text-sm font-black text-[rgb(var(--btp-text))]">
                    Rekening Usaha
                  </h2>
                  <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                    Saldo rekening untuk transfer, QRIS, debit/EDC, dan
                    pembayaran non-cash.
                  </p>
                </div>
              </div>

              <div className="mx-auto mt-5 max-w-xl rounded-3xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.055] p-4 text-left">
                <p className="text-xs font-semibold leading-5 btp-warning-readable-text/65">
                  Setelah akun dibuat, isi saldo awal melalui tombol
                  <span className="font-black btp-warning-readable-text"> Isi / Koreksi Saldo</span>.
                  Saldo awal bukan omzet dan tidak dihitung sebagai laba.
                </p>
              </div>

              <button
                type="button"
                onClick={handleInitializeFinance}
                disabled={initializing}
                className="mt-6 inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-6 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 size={16} />
                {initializing
                  ? "Membuat akun..."
                  : "Buat Akun Keuangan Usaha"}
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="studio-final finance-page-shell bqfo-finance w-full max-w-none space-y-3 live-money-page">
      <LiveFinanceNav />
      <header className="live-money-heading">
        <div>
          <h1 className="bubiq-display">Keuangan &amp; Kas Harian</h1>
          <p>Kas Simpanan, Rekening Usaha, dan cadangan THR. Pilih akun untuk memfilter mutasi.</p>
        </div>
      </header>

      <section className="live-money-accounts" aria-label="Saldo akun">
        <AccountCard
          title="Kas Simpanan"
          value={formatRupiah(
            overview?.summary.cash_storage_balance || 0,
          )}
          note="Cash usaha di luar laci"
          icon={WalletCards}
          active={accountFilter === "CASH_STORAGE"}
          onClick={() =>
            setAccountFilter((current) =>
              current === "CASH_STORAGE" ? "ALL" : "CASH_STORAGE",
            )
          }
        />

        <AccountCard
          title="Rekening Usaha"
          value={formatRupiah(
            overview?.summary.business_bank_balance || 0,
          )}
          note="QRIS, transfer, debit/EDC"
          icon={Building2}
          active={accountFilter === "BUSINESS_BANK"}
          onClick={() =>
            setAccountFilter((current) =>
              current === "BUSINESS_BANK" ? "ALL" : "BUSINESS_BANK",
            )
          }
        />


        <AccountCard
          title="Kas THR"
          value={formatRupiah(
            overview?.summary.thr_cash_reserve_balance || 0,
          )}
          note="Uang fisik THR yang sudah disisihkan"
          icon={Banknote}
          active={accountFilter === "THR_CASH_RESERVE"}
          onClick={() =>
            setAccountFilter((current) =>
              current === "THR_CASH_RESERVE" ? "ALL" : "THR_CASH_RESERVE",
            )
          }
        />

        <AccountCard
          title="Total Dana Usaha"
          value={formatRupiah(
            overview?.summary.total_business_fund || 0,
          )}
          note="Dana tersedia, tidak termasuk Kas THR"
          icon={CircleDollarSign}
          active={accountFilter === "ALL"}
          onClick={() => setAccountFilter("ALL")}
        />
      </section>

      {overview?.reconciliation && (
        <section
          className={`rounded-3xl border p-4 shadow-[0_18px_60px_rgba(0,0,0,0.14)] ${
            overview.reconciliation.is_reconciled
              ? "border-[rgb(var(--btp-success-readable-border))] bg-emerald-500/[0.055]"
              : "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.065]"
          }`}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  overview.reconciliation.is_reconciled
                    ? "bg-emerald-500/[0.12] btp-success-readable-text"
                    : "bg-amber-400/[0.12] btp-warning-readable-text"
                }`}
              >
                {overview.reconciliation.is_reconciled ? (
                  <ShieldCheck size={18} />
                ) : (
                  <AlertTriangle size={18} />
                )}
              </span>

              <div className="min-w-0">
                <h2
                  className={`text-sm font-black ${
                    overview.reconciliation.is_reconciled
                      ? "btp-success-readable-text"
                      : "btp-warning-readable-text"
                  }`}
                >
                  {overview.reconciliation.is_reconciled
                    ? "Ledger Keuangan Sinkron"
                    : "Ledger Keuangan Perlu Disinkronkan"}
                </h2>

                <p className="mt-1 text-[11px] font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                  {overview.reconciliation.is_reconciled
                    ? "Saldo akun sesuai dengan seluruh riwayat mutasi dan rantai saldo tidak terputus."
                    : `Ditemukan ${overview.reconciliation.issue_count} ketidaksesuaian antara saldo akun dan riwayat mutasi.`}
                </p>

                {!overview.reconciliation.is_reconciled && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {overview.reconciliation.accounts.map((account) => (
                      <span
                        key={account.account_id}
                        className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] px-3 py-2 text-[10px] font-bold text-[rgb(var(--btp-text-muted))]"
                      >
                        {getAccountLabel(account.account_code)} · Selisih {formatRupiah(account.difference)} · Rantai {account.chain_issue_count}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {!overview.reconciliation.is_reconciled && (
              <button
                type="button"
                onClick={() => void handleReconcileFinance()}
                disabled={reconciling}
                className="flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-amber-400 px-4 text-xs font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCcw
                  size={15}
                  className={reconciling ? "animate-spin" : ""}
                />
                {reconciling ? "Menyinkronkan..." : "Sinkronkan Ledger"}
              </button>
            )}
          </div>
        </section>
      )}

      <dl className="live-money-metrics" aria-label="Ringkasan mutasi">
        <div className="live-money-metric">
          <dt>{isDateRangeActive ? "Masuk periode" : "Masuk hari ini"}</dt>
          <dd className="btp-success-readable-text">{formatRupiah(displayedIn)}</dd>
        </div>
        <div className="live-money-metric">
          <dt>{isDateRangeActive ? "Keluar periode" : "Keluar hari ini"}</dt>
          <dd>{formatRupiah(displayedOut)}</dd>
        </div>
        <div className="live-money-metric">
          <dt>Transfer internal</dt><dd>{formatRupiah(displayedInternalTransfer)}</dd>
        </div>
        <div className="live-money-metric">
          <dt>Total mutasi</dt><dd>{overview?.summary.total_entry_count || 0}</dd>
        </div>
      </dl>

      <div className="live-money-toolbar" aria-label="Tindakan dana usaha">
        <button type="button" className="live-money-primary" onClick={() => setTransferOpen(true)}>
          <ArrowLeftRight size={16} /> Transfer Dana Usaha
        </button>
        <button type="button" className="live-money-secondary" onClick={() => setOutflowOpen(true)}>
          <TrendingDown size={16} /> Pengeluaran / Ambil Owner
        </button>
        <button type="button" className="live-money-secondary" onClick={() => setAdjustmentOpen(true)}>
          <CircleDollarSign size={16} /> Isi / Koreksi Saldo
        </button>
      </div>
      <p className="text-xs text-[rgb(var(--btp-text-soft))]">Transfer internal bukan pengeluaran. Kas laci dikelola terpisah di Kas Harian.</p>
      <section className="studio-finance-grid">
        <div className="studio-finance-ledger min-w-0 overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] finance-panel-surface shadow-[0_20px_70px_rgba(0,0,0,0.18)]">
          <div className="border-b border-[rgb(var(--btp-border))] p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 ring-1 ring-white/[0.07]">
                  <History size={17} />
                </span>

                <div>
                  <h2 className="text-sm font-black text-[rgb(var(--btp-text))]">
                    Ledger Dana Usaha
                  </h2>
                  <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                    Mutasi Kas Simpanan dan Rekening Usaha.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Cari mutasi..."
                    className="h-10 w-full finance-soft-panel rounded-xl border pl-9 pr-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))] sm:w-64"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void fetchOverview()}
                  className="flex h-10 cursor-pointer items-center justify-center gap-2 finance-soft-panel rounded-xl border px-3 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                >
                  <RefreshCcw size={15} />
                  Refresh
                </button>
              </div>
            </div>

            <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.40)] p-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
                <div className="grid flex-1 gap-2 sm:grid-cols-2 xl:max-w-2xl">
                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      <CalendarDays size={12} />
                      Dari Tanggal
                    </span>
                    <input
                      type="date"
                      value={dateRangeDraft.start_date}
                      max={dateRangeDraft.end_date || undefined}
                      onChange={(event) =>
                        setDateRangeDraft((current) => ({
                          ...current,
                          start_date: event.target.value,
                        }))
                      }
                      className="h-10 w-full finance-soft-panel rounded-xl border px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                      <CalendarDays size={12} />
                      Sampai Tanggal
                    </span>
                    <input
                      type="date"
                      value={dateRangeDraft.end_date}
                      min={dateRangeDraft.start_date || undefined}
                      onChange={(event) =>
                        setDateRangeDraft((current) => ({
                          ...current,
                          end_date: event.target.value,
                        }))
                      }
                      className="h-10 w-full finance-soft-panel rounded-xl border px-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyDateRange}
                    className="flex h-10 cursor-pointer items-center justify-center rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:opacity-90"
                  >
                    Terapkan Range
                  </button>

                  <button
                    type="button"
                    onClick={handleResetDateRange}
                    disabled={!isDateRangeActive && !dateRangeDraft.start_date && !dateRangeDraft.end_date}
                    className="flex h-10 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] px-3 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                <span>
                  {isDateRangeActive
                    ? `Periode aktif: ${displayedPeriodLabel}`
                    : "Tanpa range: ledger menampilkan mutasi terbaru, ringkasan memakai hari ini."}
                </span>
                <span className="font-black text-[rgb(var(--btp-text-muted))]">
                  {isDateRangeActive
                    ? `${displayedEntryCount} mutasi dalam periode`
                    : `${overview?.summary.total_entry_count || 0} total mutasi`}
                </span>
              </div>

              {overview?.range?.is_truncated && (
                <div className="mt-2 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] px-3 py-2 text-[10px] font-bold btp-warning-readable-text">
                  Periode ini memiliki {overview.range.entry_count || 0} mutasi.
                  Yang ditampilkan dibatasi {overview.range.returned_entry_count || 0} baris agar halaman tetap ringan.
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <FilterPill
                active={directionFilter === "ALL"}
                onClick={() => setDirectionFilter("ALL")}
              >
                Semua
              </FilterPill>
              <FilterPill
                active={directionFilter === "IN"}
                onClick={() => setDirectionFilter("IN")}
              >
                Masuk
              </FilterPill>
              <FilterPill
                active={directionFilter === "OUT"}
                onClick={() => setDirectionFilter("OUT")}
              >
                Keluar
              </FilterPill>
              <FilterPill
                active={accountFilter === "CASH_STORAGE"}
                onClick={() =>
                  setAccountFilter((current) =>
                    current === "CASH_STORAGE" ? "ALL" : "CASH_STORAGE",
                  )
                }
              >
                Kas Simpanan
              </FilterPill>
              <FilterPill
                active={accountFilter === "BUSINESS_BANK"}
                onClick={() =>
                  setAccountFilter((current) =>
                    current === "BUSINESS_BANK" ? "ALL" : "BUSINESS_BANK",
                  )
                }
              >
                Rekening
              </FilterPill>
              <FilterPill
                active={accountFilter === "THR_CASH_RESERVE"}
                onClick={() =>
                  setAccountFilter((current) =>
                    current === "THR_CASH_RESERVE" ? "ALL" : "THR_CASH_RESERVE",
                  )
                }
              >
                Kas THR
              </FilterPill>
              <FilterPill
                active={ownerAuditActive}
                onClick={() => {
                  if (ownerAuditActive) {
                    setDirectionFilter("ALL");
                    setSearch("");
                    return;
                  }

                  const currentMonth = getCurrentMonthDateRange();
                  setDateRangeDraft({
                    start_date: currentMonth.startDate,
                    end_date: currentMonth.endDate,
                  });
                  setAppliedDateRange({
                    start_date: currentMonth.startDate,
                    end_date: currentMonth.endDate,
                  });
                  setAccountFilter("ALL");
                  setDirectionFilter("OUT");
                  setSearch("owner");
                }}
              >
                Cek Pengambilan Owner
              </FilterPill>
            </div>

            {ownerAuditActive && (
              <div
                className={`mt-3 rounded-2xl border px-3 py-2.5 text-[11px] font-bold ${
                  entries.length > 1
                    ? "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] btp-warning-readable-text"
                    : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.40)] text-[rgb(var(--btp-text-muted))]"
                }`}
              >
                Ditemukan <strong>{entries.length}</strong> pengambilan owner pada {displayedPeriodLabel}
                {entries.length > 0 ? ` dengan total ${formatRupiah(ownerAuditTotal)}` : ""}.
                {entries.length > 1
                  ? " Ada lebih dari satu transaksi; periksa tanggal, nominal, dan catatan sebelum menambah data baru."
                  : ""}
              </div>
            )}
          </div>

          <div className="max-h-[580px] overflow-y-auto p-3">
            {entries.length === 0 ? (
              <EmptyState />
            ) : (
              <div className="space-y-2">
                {entries.map((entry) => {
                  const tone = getEntryTone(entry);
                  const DirectionIcon =
                    entry.direction === "IN"
                      ? ArrowDownLeft
                      : ArrowUpRight;
                  const AccountIcon = getAccountIcon(entry.account?.code);

                  return (
                    <article
                      key={entry.id}
                      className="group finance-soft-panel rounded-2xl border p-3 transition hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ring-1 ${tone.iconClass}`}
                          >
                            <DirectionIcon size={17} />
                          </span>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                                {getCategoryLabel(entry.category)}
                              </h3>

                              <span className="rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-1 text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text))]0">
                                {tone.label}
                              </span>
                            </div>

                            <p className="mt-1 line-clamp-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-soft))]">
                              {entry.description || "-"}
                            </p>

                            <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                              <span className="inline-flex items-center gap-1 rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-1">
                                <AccountIcon size={12} />
                                {getAccountLabel(entry.account?.code)}
                              </span>

                              <span className="inline-flex items-center gap-1 rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-1">
                                <CalendarDays size={12} />
                                {formatDateTime(entry.created_at)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="lg:text-right">
                          <p className={`text-base font-black ${tone.amountClass}`}>
                            {tone.sign}
                            {formatRupiah(entry.amount)}
                          </p>
                          <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Saldo akhir {formatRupiah(entry.balance_after)}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>

      </section>


      {outflowOpen && (
        <div className="studio-final-portal forma-dialog-backdrop live-money-drawer fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] finance-panel-surface shadow-[0_30px_100px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-4 py-3.5">
              <div>
                <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Transaksi Dana Usaha
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  Untuk bensin, BPJS, wifi, listrik, biaya operasional, atau pengambilan owner.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setOutflowOpen(false)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text))]0 transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="space-y-4 p-4">
              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Sumber Dana
                </span>
                <FinanceDropdown
                  value={outflowForm.account_code}
                  placeholder="Pilih sumber dana"
                  options={[
                    {
                      value: "BUSINESS_BANK",
                      label: "Rekening Usaha / Debit",
                      description:
                        "Untuk debit, transfer, QRIS, BPJS, wifi, bensin dari rekening",
                    },
                    {
                      value: "CASH_STORAGE",
                      label: "Kas Simpanan",
                      description: "Cash usaha di luar laci harian",
                    },
                  ]}
                  onChange={(accountCode) =>
                    setOutflowForm((current) => ({
                      ...current,
                      account_code: accountCode as
                        | "CASH_STORAGE"
                        | "BUSINESS_BANK",
                    }))
                  }
                />
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Kategori
                </span>
                <FinanceDropdown
                  value={outflowForm.category}
                  placeholder="Pilih kategori transaksi"
                  options={[
                    {
                      value: "OPERATIONAL_EXPENSE",
                      label: "Biaya Operasional Usaha",
                      description:
                        "Bensin, BPJS, wifi, listrik, parkir, dan biaya toko",
                    },
                    {
                      value: "OWNER_WITHDRAWAL",
                      label: "Pengambilan Owner Bulanan",
                      description:
                        "Ambil uang owner dan mengurangi sisa profit usaha",
                    },
                    {
                      value: "NON_PROFIT_OUTFLOW",
                      label: "Pengeluaran Tidak Potong Profit",
                      description:
                        "Dana keluar khusus, saldo berkurang tapi profit tidak dipotong",
                    },
                  ]}
                  onChange={(category) =>
                    setOutflowForm((current) => ({
                      ...current,
                      category: category as
                        | "OPERATIONAL_EXPENSE"
                        | "OWNER_WITHDRAWAL"
                        | "NON_PROFIT_OUTFLOW",
                    }))
                  }
                />
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nominal
                </span>
                <input
                  value={formatNumberInput(outflowForm.amount)}
                  onChange={(event) =>
                    setOutflowForm((current) => ({
                      ...current,
                      amount: parseNumberInput(event.target.value),
                    }))
                  }
                  placeholder="0"
                  className="h-12 w-full finance-soft-panel rounded-2xl border px-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Catatan
                </span>
                <textarea
                  value={outflowForm.notes}
                  onChange={(event) =>
                    setOutflowForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder={
                    outflowForm.category === "NON_PROFIT_OUTFLOW"
                      ? "Contoh: dana keluar khusus yang tidak memotong profit"
                      : outflowForm.category === "OPERATIONAL_EXPENSE"
                        ? "Contoh: isi bensin, BPJS, wifi, listrik, parkir, dll"
                        : "Contoh: pengambilan owner bulan ini"
                  }
                  className="w-full resize-none finance-soft-panel rounded-2xl border px-3 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <div
                className={`rounded-2xl border p-3 text-[11px] font-semibold leading-5 ${
                  outflowForm.category === "NON_PROFIT_OUTFLOW"
                    ? "border-sky-400/25 bg-sky-500/10 text-sky-100"
                    : outflowForm.category === "OPERATIONAL_EXPENSE"
                      ? "border-rose-400/20 bg-rose-500/[0.08] text-rose-300"
                      : "border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] btp-warning-readable-text/70"
                }`}
              >
                {outflowForm.category === "NON_PROFIT_OUTFLOW"
                  ? "Kategori ini hanya mengurangi saldo dana usaha dan tidak memotong profit. Gunakan hanya untuk kasus khusus."
                  : outflowForm.category === "OPERATIONAL_EXPENSE"
                    ? "Biaya operasional mengurangi dana usaha dan memotong profit usaha."
                    : "Pengambilan owner mengurangi dana usaha, masuk ke Rincian Pengeluaran laporan, dan mengurangi Net Profit. Sebelum disimpan, sistem juga mengecek apakah bulan ini sudah ada pengambilan owner agar risiko double lebih kecil."}
              </div>

              <button
                type="button"
                onClick={handleOutflow}
                disabled={outflowSaving}
                className="flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl bg-rose-500 text-xs font-black text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {outflowSaving ? "Menyimpan..." : "Simpan Transaksi"}
              </button>
            </div>
          </div>
        </div>
      )}

      {adjustmentOpen && (
        <div className="studio-final-portal forma-dialog-backdrop live-money-drawer fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] finance-panel-surface shadow-[0_30px_100px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-4 py-3.5">
              <div>
                <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Isi / Koreksi Saldo
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  Untuk saldo awal usaha atau penyesuaian saldo nyata.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setAdjustmentOpen(false)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text))]0 transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="space-y-4 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Akun
                  </span>
                  <FinanceDropdown
                    value={adjustmentForm.account_code}
                    placeholder="Pilih akun"
                    options={[
                    {
                      value: "CASH_STORAGE",
                      label: "Kas Simpanan",
                      description: "Cash usaha di luar laci harian",
                    },
                    {
                      value: "BUSINESS_BANK",
                      label: "Rekening Usaha",
                      description: "Saldo rekening/bank usaha",
                    },
                  ]}
                    onChange={(accountCode) =>
                      setAdjustmentForm((current) => ({
                        ...current,
                        account_code: accountCode as
                          | "CASH_STORAGE"
                          | "BUSINESS_BANK",
                      }))
                    }
                  />
                </label>

                <label className="block min-w-0">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Jenis
                  </span>
                  <FinanceDropdown
                    value={adjustmentForm.category}
                    placeholder="Pilih jenis koreksi"
                    options={[
                      {
                        value: "OPENING_BALANCE",
                        label: "Saldo Awal",
                        description: "Input saldo awal saat mulai pakai sistem",
                      },
                      {
                        value: "MANUAL_ADJUSTMENT",
                        label: "Koreksi Saldo",
                        description: "Penyesuaian setelah cek saldo nyata",
                      },
                    ]}
                    onChange={(category) =>
                      setAdjustmentForm((current) => ({
                        ...current,
                        category: category as
                          | "OPENING_BALANCE"
                          | "MANUAL_ADJUSTMENT",
                      }))
                    }
                  />
                </label>
              </div>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Arah Saldo
                </span>

                <div className="mb-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setAdjustmentForm((current) => ({
                        ...current,
                        direction: "IN",
                      }))
                    }
                    className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl border text-xs font-black transition ${
                      adjustmentForm.direction === "IN"
                        ? "border-emerald-400/25 bg-emerald-500/[0.12] btp-success-readable-text"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    }`}
                  >
                    <ArrowDownLeft size={15} />
                    Tambah
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setAdjustmentForm((current) => ({
                        ...current,
                        direction: "OUT",
                      }))
                    }
                    className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl border text-xs font-black transition ${
                      adjustmentForm.direction === "OUT"
                        ? "border-rose-400/25 bg-rose-500/[0.12] text-rose-200"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                    }`}
                  >
                    <ArrowUpRight size={15} />
                    Kurangi
                  </button>
                </div>
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nominal
                </span>
                <input
                  value={formatNumberInput(adjustmentForm.amount)}
                  onChange={(event) =>
                    setAdjustmentForm((current) => ({
                      ...current,
                      amount: parseNumberInput(event.target.value),
                    }))
                  }
                  placeholder="0"
                  className="h-12 w-full finance-soft-panel rounded-2xl border px-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Catatan
                </span>
                <textarea
                  value={adjustmentForm.notes}
                  onChange={(event) =>
                    setAdjustmentForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder={
                    adjustmentForm.category === "OPENING_BALANCE"
                      ? "Contoh: saldo awal saat mulai pakai sistem"
                      : "Contoh: koreksi setelah cek saldo fisik/rekening"
                  }
                  className="w-full resize-none finance-soft-panel rounded-2xl border px-3 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <div className="rounded-2xl border border-[rgb(var(--btp-warning-readable-border))] bg-amber-500/[0.06] p-3 text-[11px] font-semibold leading-5 btp-warning-readable-text/60">
                Saldo awal dan koreksi saldo tidak masuk omzet dan tidak
                dihitung sebagai laba. Ini hanya menyesuaikan posisi uang usaha.
              </div>

              <button
                type="button"
                onClick={handleAdjustment}
                disabled={adjustmentSaving}
                className="flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl bg-emerald-400 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {adjustmentSaving ? "Menyimpan..." : "Simpan Saldo"}
              </button>
            </div>
          </div>
        </div>
      )}

      {transferOpen && (
        <div className="studio-final-portal forma-dialog-backdrop live-money-drawer fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] finance-panel-surface shadow-[0_30px_100px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-4 py-3.5">
              <div>
                <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                  Transfer Dana Usaha
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  Pindahkan dana, bukan mencatat pengeluaran.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text))]0 transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={17} />
              </button>
            </div>

            <div className="space-y-4 p-4">
              <div className="grid gap-y-3 sm:grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] sm:items-end sm:gap-x-4">
                <label className="block min-w-0">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Dari
                  </span>
                  <FinanceDropdown
                    value={transferForm.from_account_code}
                    placeholder="Pilih sumber dana"
                    options={[
                    {
                      value: "CASH_STORAGE",
                      label: "Kas Simpanan",
                      description: "Cash usaha di luar laci harian",
                    },
                    {
                      value: "BUSINESS_BANK",
                      label: "Rekening Usaha",
                      description: "Saldo rekening/bank usaha",
                    },
                    {
                      value: "THR_CASH_RESERVE",
                      label: "Kas THR",
                      description: "Uang fisik yang khusus disisihkan untuk THR",
                    },
                  ]}
                    onChange={(accountCode) => {
                      const value = accountCode as TransferAccountCode;

                      setTransferForm((current) => ({
                        ...current,
                        from_account_code: value,
                        to_account_code:
                          current.to_account_code === value
                            ? value === "CASH_STORAGE"
                              ? "THR_CASH_RESERVE"
                              : "CASH_STORAGE"
                            : current.to_account_code,
                      }));
                    }}
                  />
                </label>

                <span className="hidden h-11 w-11 shrink-0 items-center justify-center justify-self-center rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text))]0 sm:flex">
                  <ChevronDown size={16} className="-rotate-90" />
                </span>

                <label className="block min-w-0">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                    Ke
                  </span>
                  <FinanceDropdown
                    value={transferForm.to_account_code}
                    placeholder="Pilih tujuan dana"
                    options={[
                    {
                      value: "CASH_STORAGE",
                      label: "Kas Simpanan",
                      description: "Cash usaha di luar laci harian",
                    },
                    {
                      value: "BUSINESS_BANK",
                      label: "Rekening Usaha",
                      description: "Saldo rekening/bank usaha",
                    },
                    {
                      value: "THR_CASH_RESERVE",
                      label: "Kas THR",
                      description: "Uang fisik yang khusus disisihkan untuk THR",
                    },
                  ]}
                    onChange={(accountCode) =>
                      setTransferForm((current) => ({
                        ...current,
                        to_account_code: accountCode as TransferAccountCode,
                      }))
                    }
                  />
                </label>
              </div>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Nominal
                </span>
                <input
                  value={formatNumberInput(transferForm.amount)}
                  onChange={(event) =>
                    setTransferForm((current) => ({
                      ...current,
                      amount: parseNumberInput(event.target.value),
                    }))
                  }
                  placeholder="0"
                  className="h-12 w-full finance-soft-panel rounded-2xl border px-3 text-sm font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <label className="block min-w-0">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                  Catatan
                </span>
                <textarea
                  value={transferForm.notes}
                  onChange={(event) =>
                    setTransferForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder="Contoh: setor cash simpanan ke rekening BCA"
                  className="w-full resize-none finance-soft-panel rounded-2xl border px-3 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                />
              </label>

              <button
                type="button"
                onClick={handleTransfer}
                disabled={transferSaving}
                className="flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {transferSaving ? "Menyimpan..." : "Simpan Transfer Dana"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}