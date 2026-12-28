import "./studio-debts.css";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleDollarSign,
  Coins,
  CreditCard,
  Edit3,
  Eye,
  MapPin,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";

import { FocusButton, FocusStat } from "../commercialFocus/FocusPrimitives";
import "./contacts-focus.css";
import api from "../api/api";
import CustomerThrPayoutModal from "../components/CustomerThrPayoutModal";
import { useConfirm } from "../components/ui/confirm-context";
import { useToast } from "../components/ui/toast-context";
import { useAuthStore } from "../store/authStore";

type Customer = {
  id: number;
  customer_name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  totalDebt?: number;
  unpaidInvoices?: number;
  totalTransaction?: number;
  thrBalance?: number;
  thrEligibleQty?: number;
  thrPending?: number;
  thrPendingQty?: number;
};

type ThrTransaction = {
  id: number;
  qty: number | string;
  amount: number | string;
  status: string;
  transaction_type?: string | null;
  notes?: string | null;
  created_at?: string | null;
  earned_at?: string | null;
  sales?: {
    id?: number;
    invoice_number?: string | null;
  } | null;
};

type CustomerDetail = Customer & {
  customer_thr_transactions: ThrTransaction[];
  thr_summary: {
    balance_amount: number;
    balance_qty: number;
    pending_amount: number;
    pending_qty: number;
    reversed_amount: number;
    reversed_qty: number;
  };
};

type CustomerFilter = "ALL" | "DEBT" | "THR" | "INACTIVE";
type SortValue = "NAME" | "DEBT" | "THR" | "TRANSACTION";
type DetailTab = "SUMMARY" | "THR";

type CustomerForm = {
  customer_name: string;
  phone: string;
  address: string;
  notes: string;
  is_active: boolean;
};

const ROWS_PER_PAGE = 10;

const FILTERS: { value: CustomerFilter; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "DEBT", label: "Memiliki Piutang" },
  { value: "THR", label: "Memiliki THR" },
  { value: "INACTIVE", label: "Nonaktif" },
];

const SORT_OPTIONS: {
  value: SortValue;
  label: string;
  note: string;
}[] = [
  { value: "NAME", label: "Nama A–Z", note: "Urutkan berdasarkan nama" },
  {
    value: "DEBT",
    label: "Piutang Terbesar",
    note: "Customer dengan piutang tertinggi",
  },
  {
    value: "THR",
    label: "Saldo THR Terbesar",
    note: "Customer dengan saldo THR tertinggi",
  },
  {
    value: "TRANSACTION",
    label: "Total Belanja Terbesar",
    note: "Akumulasi transaksi tertinggi",
  },
];

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  return new Date(value).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("") || "C";
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function getThrTypeLabel(type?: string | null) {
  const labels: Record<string, string> = {
    SALE_EARN: "THR Penjualan",
    RETURN_REVERSAL: "Penarikan karena Retur",
    EXCHANGE_INCREASE: "Tambahan dari Exchange",
    EXCHANGE_REVERSAL: "Penarikan karena Exchange",
    VOID_REVERSAL: "Penarikan karena Void",
  };

  return labels[String(type || "")] || type || "Transaksi THR";
}

function getThrStatusClass(status: string) {
  const value = status.toUpperCase();

  if (value === "EARNED") return "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text";
  if (value === "PENDING") return "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text";
  if (value === "REVERSED") return "bg-rose-500/10 master-danger-text";

  return "bg-slate-500/10 text-[rgb(var(--btp-text-muted))]";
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
      {required && <span className="ml-1 master-danger-text">*</span>}
    </span>
  );
}

function CustomerSkeleton() {
  return (
    <main className="customer-master-shell w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-24 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-[400px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
    </main>
  );
}

/*
 * CustomerPage master data theme cleanup v1:
 * - Master data surfaces, tables, search/filter, action buttons, forms, and modals use theme-aware classes.
 * - Light mode uses solid concrete-white surfaces, not transparent/dark hardcode.
 * - Page dropdowns stay below MainLayout dropdowns; modal overlays use global modal layer.
 */

/*
 * Customer action menu portal syntax fix v3:
 * - Removed extra JSX closing parenthesis after createPortal.
 *
 * Customer action menu portal fix v2:
 * Menu titik tiga dirender via createPortal ke document.body
 * agar tidak ke-clip oleh wrapper table overflow-x-auto.
 */
/*
 * CustomerPage sort dropdown customer debt style fix v19:
 * - Sort options dropdown follows CustomerDebtPage sort option design exactly.
 * - Business logic unchanged.
 *
 * CustomerPage sort dropdown solid fix v18:
 * - Sort options dropdown is fully opaque from Nama A-Z to the last option.
 * - Business logic unchanged.
 *
 * CustomerPage global dropdown opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function CustomerPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const user = useAuthStore((state) => state.user);
  const isStaff = user?.role === "STAFF";
  const [searchParams, setSearchParams] = useSearchParams();

  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [sortValue, setSortValue] = useState<SortValue>("NAME");
  const [sortOpen, setSortOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [actionMenuPosition, setActionMenuPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [formSaving, setFormSaving] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(
    null,
  );
  const [form, setForm] = useState<CustomerForm>({
    customer_name: "",
    phone: "",
    address: "",
    notes: "",
    is_active: true,
  });

  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(
    null,
  );
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("SUMMARY");
  const [thrPayoutCustomer, setThrPayoutCustomer] = useState<Customer | null>(
    null,
  );

  const activeFilter = useMemo<CustomerFilter>(() => {
    const tab = String(searchParams.get("tab") || "all").toUpperCase();

    if (isStaff) {
      if (tab === "DEBT") return "DEBT";
      return "ALL";
    }

    if (tab === "DEBT") return "DEBT";
    if (tab === "THR") return "THR";
    if (tab === "INACTIVE") return "INACTIVE";

    return "ALL";
  }, [isStaff, searchParams]);

  const fetchCustomers = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      setLoadError("");

      const response = await api.get("/customers");
      const data = Array.isArray(response.data)
        ? response.data
        : response.data.customers || response.data.data || [];

      setCustomers(data);
    } catch (error) {
      console.error("Gagal mengambil customer:", error);
      setLoadError(
        getApiMessage(
          error,
          "Data customer belum dapat dimuat. Periksa koneksi backend.",
        ),
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      try {
        const response = await api.get("/customers");
        const data = Array.isArray(response.data)
          ? response.data
          : response.data.customers || response.data.data || [];

        if (!cancelled) setCustomers(data);
      } catch (error) {
        console.error("Gagal mengambil customer:", error);

        if (!cancelled) {
          setLoadError(
            getApiMessage(
              error,
              "Data customer belum dapat dimuat. Periksa koneksi backend.",
            ),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;

      if (
        actionMenuRef.current &&
        !actionMenuRef.current.contains(target)
      ) {
        setOpenMenuId(null);
        setActionMenuPosition(null);
      }

      if (sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setSortOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      setOpenMenuId(null);
        setActionMenuPosition(null);
      setSortOpen(false);

      if (thrPayoutCustomer) {
        setThrPayoutCustomer(null);
      } else if (formOpen && !formSaving) {
        setFormOpen(false);
      } else if (detailCustomer) {
        setDetailCustomer(null);
        setDetail(null);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [detailCustomer, formOpen, formSaving, thrPayoutCustomer]);

  /*
   * Customer action portal closes on scroll/resize:
   * Menu aksi pakai fixed portal agar tidak ke-clip wrapper tabel.
   */
  useEffect(() => {
    if (openMenuId === null) return;

    const closeActionMenu = () => {
      setOpenMenuId(null);
      setActionMenuPosition(null);
    };

    window.addEventListener("resize", closeActionMenu);
    window.addEventListener("scroll", closeActionMenu, true);

    return () => {
      window.removeEventListener("resize", closeActionMenu);
      window.removeEventListener("scroll", closeActionMenu, true);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!formOpen && !detailCustomer && !thrPayoutCustomer) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [detailCustomer, formOpen, thrPayoutCustomer]);

  const totals = useMemo(() => {
    const active = customers.filter(
      (customer) => customer.is_active !== false,
    ).length;
    const debtCustomers = customers.filter(
      (customer) => Number(customer.totalDebt || 0) > 0,
    ).length;

    return {
      total: customers.length,
      active,
      debtCustomers,
      debt: customers.reduce(
        (sum, customer) => sum + Number(customer.totalDebt || 0),
        0,
      ),
      thr: customers.reduce(
        (sum, customer) => sum + Number(customer.thrBalance || 0),
        0,
      ),
    };
  }, [customers]);

  const effectiveSortValue = isStaff ? "NAME" : sortValue;

  const filteredCustomers = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const result = customers.filter((customer) => {
      const matchesSearch = [
        customer.customer_name,
        customer.phone,
        customer.address,
        customer.notes,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;

      if (activeFilter === "DEBT") {
        return Number(customer.totalDebt || 0) > 0;
      }

      if (activeFilter === "THR") {
        return (
          Number(customer.thrBalance || 0) > 0 ||
          Number(customer.thrPending || 0) > 0
        );
      }

      if (activeFilter === "INACTIVE") {
        return customer.is_active === false;
      }

      return true;
    });

    return [...result].sort((a, b) => {
      if (effectiveSortValue === "DEBT") {
        return Number(b.totalDebt || 0) - Number(a.totalDebt || 0);
      }

      if (effectiveSortValue === "THR") {
        return Number(b.thrBalance || 0) - Number(a.thrBalance || 0);
      }

      if (effectiveSortValue === "TRANSACTION") {
        return (
          Number(b.totalTransaction || 0) -
          Number(a.totalTransaction || 0)
        );
      }

      return a.customer_name.localeCompare(b.customer_name, "id");
    });
  }, [activeFilter, customers, effectiveSortValue, search]);

  const visibleFilters = useMemo(() => {
    if (isStaff) {
      return FILTERS.filter((filter) =>
        ["ALL", "DEBT"].includes(filter.value),
      );
    }

    return FILTERS;
  }, [isStaff]);

  const visibleSortOptions = useMemo(() => {
    if (isStaff) {
      return SORT_OPTIONS.filter((option) => option.value === "NAME");
    }

    return SORT_OPTIONS;
  }, [isStaff]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredCustomers.length / ROWS_PER_PAGE),
  );
  const safePage = Math.min(currentPage, totalPages);
  const visibleCustomers = useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filteredCustomers.slice(start, start + ROWS_PER_PAGE);
  }, [filteredCustomers, safePage]);

  const selectedSort =
    visibleSortOptions.find((option) => option.value === effectiveSortValue) ||
    visibleSortOptions[0] ||
    SORT_OPTIONS[0];

  const changeFilter = (filter: CustomerFilter) => {
    const next = new URLSearchParams(searchParams);

    if (filter === "ALL") next.delete("tab");
    else next.set("tab", filter.toLowerCase());

    setSearchParams(next);
    setCurrentPage(1);
  };

  const openAddModal = () => {
    setEditingCustomer(null);
    setForm({
      customer_name: "",
      phone: "",
      address: "",
      notes: "",
      is_active: true,
    });
    setFormOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    if (isStaff) {
      toast.warning(
        "Akses edit customer dibatasi",
        "Staff hanya dapat menambahkan customer baru dan melihat daftar customer.",
      );
      return;
    }

    setEditingCustomer(customer);
    setForm({
      customer_name: customer.customer_name || "",
      phone: customer.phone || "",
      address: customer.address || "",
      notes: customer.notes || "",
      is_active: customer.is_active !== false,
    });
    setOpenMenuId(null);
        setActionMenuPosition(null);
    setFormOpen(true);
  };

  const handleSubmit = async () => {
    if (isStaff && editingCustomer) {
      toast.warning(
        "Akses edit customer dibatasi",
        "Staff hanya dapat menambahkan customer baru.",
      );
      return;
    }

    if (!form.customer_name.trim()) {
      toast.warning(
        "Nama customer wajib diisi",
        "Lengkapi nama customer sebelum menyimpan.",
      );
      return;
    }

    try {
      setFormSaving(true);

      const payload = {
        customer_name: form.customer_name.trim(),
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };

      if (editingCustomer) {
        await api.put(`/customers/${editingCustomer.id}`, payload);
      } else {
        await api.post("/customers", payload);
      }

      toast.success(
        editingCustomer ? "Customer diperbarui" : "Customer ditambahkan",
        "Data customer berhasil disimpan.",
      );

      setFormOpen(false);
      await fetchCustomers(false);
    } catch (error) {
      toast.error(
        "Gagal menyimpan customer",
        getApiMessage(error, "Periksa kembali data customer."),
      );
    } finally {
      setFormSaving(false);
    }
  };

  const handleStatusChange = async (customer: Customer) => {
    const nextStatus = customer.is_active === false;

    const approved = await confirm({
      title: nextStatus
        ? "Aktifkan Customer?"
        : "Nonaktifkan Customer?",
      message: nextStatus
        ? `${customer.customer_name} akan kembali dapat dipilih pada transaksi.`
        : `${customer.customer_name} tidak dapat dipilih pada transaksi baru.`,
      confirmText: nextStatus ? "Aktifkan" : "Nonaktifkan",
      cancelText: "Batal",
      variant: nextStatus ? "info" : "warning",
    });

    if (!approved) return;

    try {
      await api.patch(`/customers/${customer.id}/status`, {
        is_active: nextStatus,
      });

      toast.success(
        nextStatus
          ? "Customer berhasil diaktifkan"
          : "Customer berhasil dinonaktifkan",
        "Status customer sudah diperbarui.",
      );

      setOpenMenuId(null);
        setActionMenuPosition(null);
      await fetchCustomers(false);
    } catch (error) {
      toast.error(
        "Gagal mengubah status",
        getApiMessage(
          error,
          "Status customer belum berhasil diperbarui.",
        ),
      );
    }
  };

  const handleDelete = async (customer: Customer) => {
    const approved = await confirm({
      title: "Hapus Customer?",
      message: `${customer.customer_name} hanya dapat dihapus jika belum pernah digunakan dalam transaksi.`,
      confirmText: "Hapus Permanen",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!approved) return;

    try {
      await api.delete(`/customers/${customer.id}`);
      toast.success("Customer dihapus", "Data customer berhasil dihapus.");
      setOpenMenuId(null);
        setActionMenuPosition(null);
      await fetchCustomers(false);
    } catch (error) {
      toast.error(
        "Customer tidak dapat dihapus",
        getApiMessage(
          error,
          "Gunakan status nonaktif jika customer pernah bertransaksi.",
        ),
      );
    }
  };

  const openThrPayout = (customer: Customer) => {
    if (isStaff) {
      toast.warning(
        "Akses THR dibatasi",
        "Staff tidak dapat memberikan THR customer.",
      );
      return;
    }

    const availableThr = Number(customer.thrBalance || 0);

    if (availableThr <= 0) {
      toast.warning(
        "Saldo THR kosong",
        `${customer.customer_name} belum memiliki saldo THR yang bisa diberikan.`,
      );
      return;
    }

    setOpenMenuId(null);
    setActionMenuPosition(null);
    setThrPayoutCustomer(customer);
  };

  const openDetail = async (
    customer: Customer,
    tab: DetailTab = "SUMMARY",
  ) => {
    if (isStaff) {
      toast.warning(
        "Akses detail customer dibatasi",
        "Staff hanya dapat melihat daftar customer dan jumlah nota piutang aktif.",
      );
      return;
    }

    try {
      setDetailCustomer(customer);
      setDetail(null);
      setDetailTab(tab);
      setDetailLoading(true);
      setOpenMenuId(null);
        setActionMenuPosition(null);

      const response = await api.get(`/customers/${customer.id}`);
      const rawSummary = response.data?.thr_summary || {};

      setDetail({
        ...customer,
        ...response.data,
        customer_thr_transactions: Array.isArray(
          response.data?.customer_thr_transactions,
        )
          ? response.data.customer_thr_transactions
          : [],
        thr_summary: {
          balance_amount: Number(
            rawSummary.balance_amount ??
              rawSummary.total_amount ??
              customer.thrBalance ??
              0,
          ),
          balance_qty: Number(
            rawSummary.balance_qty ??
              rawSummary.eligible_qty ??
              customer.thrEligibleQty ??
              0,
          ),
          pending_amount: Number(
            rawSummary.pending_amount ?? customer.thrPending ?? 0,
          ),
          pending_qty: Number(
            rawSummary.pending_qty ?? customer.thrPendingQty ?? 0,
          ),
          reversed_amount: Number(rawSummary.reversed_amount || 0),
          reversed_qty: Number(rawSummary.reversed_qty || 0),
        },
      });
    } catch (error) {
      toast.error(
        "Gagal memuat detail customer",
        getApiMessage(error, "Data detail customer belum dapat dibuka."),
      );
      setDetailCustomer(null);
    } finally {
      setDetailLoading(false);
    }
  };

  if (loading) return <CustomerSkeleton />;

  return (
    <main data-contact-role={isStaff ? "staff" : "owner"} className="studio-debts studio-customer-directory customer-page-enter bqf-contact-page bqf-contact-customers w-full max-w-none space-y-3 text-[rgb(var(--btp-text))]">
      <style>{`
        @keyframes customerPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes customerDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes customerModalEnter {
          from { opacity: 0; transform: translateY(7px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes customerDrawerEnter {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes customerBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .customer-page-enter { animation: customerPageEnter 220ms ease-out both; }
        .customer-dropdown-enter {
          transform-origin: top;
          animation: customerDropdownEnter 170ms ease-out both;
        }
        .customer-modal-enter { animation: customerModalEnter 210ms ease-out both; }
        .customer-drawer-enter { animation: customerDrawerEnter 230ms ease-out both; }
        .customer-backdrop-enter { animation: customerBackdropEnter 160ms ease-out both; }
        @media (prefers-reduced-motion: reduce) {
          .customer-page-enter,
          .customer-dropdown-enter,
          .customer-modal-enter,
          .customer-drawer-enter,
          .customer-backdrop-enter { animation: none; }
        }
      `}</style>

      <header className="bqf-contact-hero">
        <div className="bqf-contact-hero-copy">
          <h1>Pelanggan</h1>
          <p>{isStaff
              ? "Daftar customer untuk transaksi. Detail, piutang nominal, dan saldo THR hanya untuk owner."
              : "Kelola customer langganan, piutang, dan saldo THR."}</p>
        </div>
        <FocusButton variant="primary" icon={<UserPlus size={16} />} onClick={openAddModal}>
          Tambah Pelanggan
        </FocusButton>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold master-danger-text">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => void fetchCustomers()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      {!isStaff && (
        <section className="bqf-contact-stats" aria-label="Ringkasan pelanggan untuk Owner">
          <FocusStat label="Total pelanggan" value={loading || loadError ? "—" : totals.total.toString()} note={loading ? "Memuat…" : loadError ? "Data belum tersedia" : `${totals.active} customer aktif`} icon={<Users size={17} />} tone="neutral" />
          <FocusStat label="Pelanggan berpiutang" value={loading || loadError ? "—" : totals.debtCustomers.toString()} note="Customer dengan invoice aktif" icon={<CreditCard size={17} />} tone="amber" />
          <FocusStat label="Total piutang" value={loading || loadError ? "—" : formatRupiah(totals.debt)} note="Sisa piutang customer" icon={<CircleDollarSign size={17} />} tone="blue" />
          <FocusStat label="Saldo THR" value={loading || loadError ? "—" : formatRupiah(totals.thr)} note="THR bersih seluruh customer" icon={<Coins size={17} />} tone="teal" />
        </section>
      )}

      <section className="live6-contact-toolbar bqf-contact-toolbar space-y-4">
        <div className="forma-contact-actions flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search
              size={15}
              className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]"
            />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setCurrentPage(1);
              }}
              placeholder={isStaff ? "Cari nama customer..." : "Cari nama, telepon, alamat, atau catatan..."}
              aria-label="Cari pelanggan"
              className="bqf-contact-search h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent pl-8 pr-9 text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCurrentPage(1);
                }}
                className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text-muted))]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              {filteredCustomers.length} customer ditemukan
            </p>

            <div ref={sortMenuRef} className="relative">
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
                {selectedSort.label}
                <ChevronDown
                  size={13}
                  className={`transition-transform ${
                    sortOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {sortOpen && (
                <div className="supplier-debt-dropdown-enter customer-debt-sort-menu absolute right-0 z-50 mt-2 w-[285px] overflow-hidden supplier-debt-panel rounded-2xl border p-1.5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
                  {visibleSortOptions.map((option) => {
                    const active = option.value === sortValue;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setSortValue(option.value);
                          setSortOpen(false);
                          setCurrentPage(1);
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
                              ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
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
        <div className="forma-contact-filters flex gap-1 overflow-x-auto border-b border-[rgb(var(--btp-border))]">
          {visibleFilters.map((filter) => {
            const active = filter.value === activeFilter;

            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={active}
                onClick={() => changeFilter(filter.value)}
                className={`relative shrink-0 cursor-pointer px-3 py-3 text-[11px] font-black transition ${
                  active
                    ? "text-[rgb(var(--btp-primary))]"
                    : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                }`}
              >
                {filter.label}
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

      <section>
        {visibleCustomers.length === 0 ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] px-6 text-center">
            <Users size={22} className="text-[rgb(var(--btp-text-soft))]" />
            <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
              Customer tidak ditemukan
            </p>
            <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
              Ubah pencarian atau filter untuk menampilkan customer lain.
            </p>
          </div>
        ) : (
          <div className="bqf-contact-table overflow-x-auto border-y border-[rgb(var(--btp-border))]">
            <table className={`studio-contact-table w-full text-left ${isStaff ? "min-w-[760px]" : "min-w-[1040px]"}`}>
              <thead className="sticky top-0 z-10 master-table-head backdrop-blur">
                <tr className="border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                  <th className="px-3 py-3">Customer</th>
                  {isStaff ? (
                    <>
                      <th className="px-3 py-3">Kontak</th>
                      <th className="px-3 py-3 text-right">Nota Piutang Aktif</th>
                    </>
                  ) : (
                    <>
                      <th className="px-3 py-3">Kontak</th>
                      <th className="px-3 py-3 text-right">Piutang</th>
                      <th className="px-3 py-3 text-right">Saldo THR</th>
                      <th className="px-3 py-3 text-right">Total Belanja</th>
                      <th className="px-3 py-3 text-center">Status</th>
                      <th className="w-14 px-3 py-3 text-right">Aksi</th>
                    </>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-[rgb(var(--btp-border))]">
                {visibleCustomers.map((customer) => {
                  const hasDebt = Number(customer.totalDebt || 0) > 0;
                  const hasThr =
                    Number(customer.thrBalance || 0) > 0 ||
                    Number(customer.thrPending || 0) > 0;
                  const active = customer.is_active !== false;

                  return (
                    <tr
                      key={customer.id}
                      onClick={() => {
                        if (!isStaff) void openDetail(customer);
                      }}
                      className={`group transition duration-150 hover:bg-[rgb(var(--btp-surface-2)/0.58)] ${isStaff ? "cursor-default" : "cursor-pointer"}`}
                    >
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[11px] font-black text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                            {getInitials(customer.customer_name)}
                          </span>
                          <div className="min-w-0">
                            {isStaff ? (
                              <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">{customer.customer_name}</p>
                            ) : (
                              <button type="button" className="studio-contact-name" onClick={(event) => { event.stopPropagation(); void openDetail(customer); }}>{customer.customer_name}</button>
                            )}
                            {!isStaff && (
                              <p className="mt-1 max-w-[260px] truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {customer.notes || customer.address || "Tanpa catatan"}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {isStaff ? (
                        <>
                          <td className="px-3 py-3">
                            <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                              {customer.phone || "-"}
                            </p>
                            <p className="mt-1 max-w-[240px] truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {customer.address || "Alamat belum diisi"}
                            </p>
                          </td>

                          <td className="px-3 py-3 text-right">
                            <p className="number-display text-sm font-black text-[rgb(var(--btp-text))]">
                              {Number(customer.unpaidInvoices || 0)}
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              nota aktif
                            </p>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-3">
                            <p className="text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                              {customer.phone || "-"}
                            </p>
                            <p className="mt-1 max-w-[180px] truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {customer.address || "Alamat belum diisi"}
                            </p>
                          </td>

                          <td className="px-3 py-3 text-right">
                            <p
                              className={`number-display text-xs font-black ${
                                hasDebt ? "master-danger-text" : "text-[rgb(var(--btp-text-muted))]"
                              }`}
                            >
                              {hasDebt ? formatRupiah(customer.totalDebt) : "—"}
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {hasDebt
                                ? `${Number(
                                    customer.unpaidInvoices || 0,
                                  )} invoice aktif`
                                : "Tidak ada piutang"}
                            </p>
                          </td>

                          <td className="px-3 py-3 text-right">
                            <p
                              className={`number-display text-xs font-black ${
                                hasThr ? "btp-warning-readable-text" : "text-[rgb(var(--btp-text-muted))]"
                              }`}
                            >
                              {hasThr ? formatRupiah(customer.thrBalance) : "—"}
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {Number(customer.thrPending || 0) > 0
                                ? `Pending ${formatRupiah(customer.thrPending)}`
                                : `${Number(
                                    customer.thrEligibleQty || 0,
                                  )} unit eligible`}
                            </p>
                          </td>

                          <td className="px-3 py-3 text-right">
                            <p className="number-display text-xs font-black text-[rgb(var(--btp-text-muted))]">
                              {formatRupiah(customer.totalTransaction)}
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Akumulasi transaksi
                            </p>
                          </td>

                          <td className="px-3 py-3 text-center">
                            <span
                              className={`inline-flex rounded-lg px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] ${
                                active
                                  ? "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                                  : "bg-slate-500/10 text-[rgb(var(--btp-text-muted))]"
                              }`}
                            >
                              {active ? "Aktif" : "Nonaktif"}
                            </span>
                          </td>

                          <td
                            className="relative px-3 py-3 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <div className="relative inline-block">
                              <button
                                type="button"
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                  const nextOpen = openMenuId !== customer.id;

                                  if (!nextOpen) {
                                    setOpenMenuId(null);
                                    setActionMenuPosition(null);
                                    return;
                                  }

                                  const rect =
                                    event.currentTarget.getBoundingClientRect();
                                  const menuWidth = 224;
                                  const gap = 8;

                                  setActionMenuPosition({
                                    top: Math.min(
                                      window.innerHeight - 12,
                                      rect.bottom + gap,
                                    ),
                                    left: Math.min(
                                      window.innerWidth - menuWidth - 12,
                                      Math.max(12, rect.right - menuWidth),
                                    ),
                                  });
                                  setOpenMenuId(customer.id);
                                }}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <MoreHorizontal size={16} />
                              </button>

                              {openMenuId === customer.id &&
                                actionMenuPosition &&
                                typeof document !== "undefined" &&
                                createPortal(
                                <div
                                  ref={actionMenuRef}
                                  style={{
                                    top: actionMenuPosition.top,
                                    left: actionMenuPosition.left,
                                  }}
                                  onMouseDown={(event) => event.stopPropagation()}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setActionMenuPosition(null);
                                  }}
                                  className="studio-debts-portal customer-action-portal-menu customer-dropdown-enter fixed z-[300] w-56 overflow-hidden master-panel rounded-2xl border p-1.5 text-left shadow-[0_28px_80px_rgba(0,0,0,0.22)]"
                                >
                                  <button
                                    type="button"
                                    onClick={() => void openDetail(customer)}
                                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Eye size={14} className="text-[rgb(var(--btp-primary))]" />
                                    Lihat Detail
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(customer)}
                                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    <Edit3 size={14} className="text-[rgb(var(--btp-primary))]" />
                                    Edit Customer
                                  </button>
                                  {Number(customer.thrBalance || 0) > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openThrPayout(customer)}
                                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-warning-readable-soft))] hover:text-[rgb(var(--btp-text))]"
                                    >
                                      <Coins size={14} className="btp-warning-readable-text" />
                                      Berikan THR
                                    </button>
                                  )}
                                  {hasThr && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void openDetail(customer, "THR")
                                      }
                                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                                    >
                                      <Coins size={14} className="btp-warning-readable-text" />
                                      Riwayat THR
                                    </button>
                                  )}
                                  <div className="my-1 h-px bg-[rgb(var(--btp-surface-2)/0.58)]" />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleStatusChange(customer)
                                    }
                                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                                  >
                                    {active ? (
                                      <UserX size={14} className="btp-warning-readable-text" />
                                    ) : (
                                      <UserCheck
                                        size={14}
                                        className="btp-success-readable-text"
                                      />
                                    )}
                                    {active ? "Nonaktifkan" : "Aktifkan"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(customer)}
                                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold master-danger-text transition hover:bg-rose-500/10"
                                  >
                                    <Trash2 size={14} />
                                    Hapus Permanen
                                  </button>
                                </div>,
                                  document.body,
                                )}
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredCustomers.length > 0 && (
          <footer className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
              Menampilkan {(safePage - 1) * ROWS_PER_PAGE + 1}–
              {Math.min(safePage * ROWS_PER_PAGE, filteredCustomers.length)} dari{" "}
              {filteredCustomers.length} customer
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCurrentPage((current) => Math.max(1, current - 1))
                }
                disabled={safePage <= 1}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowLeft size={14} />
              </button>
              <span className="min-w-20 text-center text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCurrentPage((current) =>
                    Math.min(totalPages, current + 1),
                  )
                }
                disabled={safePage >= totalPages}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowRight size={14} />
              </button>
            </div>
          </footer>
        )}
      </section>

      {!isStaff && detailCustomer &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-debts-portal fixed inset-0 z-[300]">
            <button
              type="button"
              aria-label="Tutup detail customer"
              onClick={() => {
                setDetailCustomer(null);
                setDetail(null);
              }}
              className="customer-backdrop-enter absolute inset-0 cursor-default master-panel/38 backdrop-blur-[1px]"
            />

            <aside className="customer-drawer-enter absolute bottom-3 right-3 top-3 flex w-[calc(100%-1.5rem)] max-w-[540px] flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] master-modal-panel shadow-[-32px_0_100px_rgba(0,0,0,0.52)]">
              <header className="shrink-0 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-11 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-sm font-black text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/20">
                      {getInitials(detailCustomer.customer_name)}
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-black text-[rgb(var(--btp-text))]">
                        {detailCustomer.customer_name}
                      </h2>
                      <p className="mt-1 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        {detailCustomer.phone || "Nomor telepon belum diisi"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailCustomer(null);
                      setDetail(null);
                    }}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                  >
                    <X size={17} />
                  </button>
                </div>

                <div className="mt-4 flex border-b border-[rgb(var(--btp-border))]">
                  {(
                    [
                      ["SUMMARY", "Ringkasan"],
                      ["THR", "Riwayat THR"],
                    ] as const
                  ).map(([tab, label]) => {
                    const active = detailTab === tab;

                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setDetailTab(tab)}
                        className={`relative cursor-pointer px-3 py-2.5 text-[10px] font-black transition ${
                          active
                            ? "text-[rgb(var(--btp-primary))]"
                            : "text-[rgb(var(--btp-text-soft))] hover:text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {label}
                        <span
                          className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] transition ${
                            active
                              ? "scale-x-100 opacity-100"
                              : "scale-x-0 opacity-0"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                {detailLoading || !detail ? (
                  <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-[rgb(var(--btp-border))] border-t-cyan-400" />
                    <p className="mt-4 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                      Memuat detail customer...
                    </p>
                  </div>
                ) : detailTab === "SUMMARY" ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="border-b border-[rgb(var(--btp-warning-readable-border))] pb-4">
                        <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                          Saldo THR
                        </p>
                        <p className="number-display mt-2 text-xl font-black btp-warning-readable-text">
                          {formatRupiah(detail.thr_summary.balance_amount)}
                        </p>
                        <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {detail.thr_summary.balance_qty} unit eligible
                        </p>
                      </div>

                      <div className="border-b border-rose-400/20 pb-4">
                        <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                          Piutang Aktif
                        </p>
                        <p className="number-display mt-2 text-xl font-black master-danger-text">
                          {formatRupiah(detail.totalDebt)}
                        </p>
                        <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {Number(detail.unpaidInvoices || 0)} invoice aktif
                        </p>
                      </div>
                    </div>

                    <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                      <div className="flex items-start gap-3 py-3">
                        <Phone size={15} className="mt-0.5 text-[rgb(var(--btp-text-soft))]" />
                        <div>
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Telepon
                          </p>
                          <p className="mt-1 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                            {detail.phone || "-"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-3 py-3">
                        <MapPin size={15} className="mt-0.5 text-[rgb(var(--btp-text-soft))]" />
                        <div>
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Alamat
                          </p>
                          <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                            {detail.address || "-"}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-y border-[rgb(var(--btp-border))] py-3">
                      <div className="pr-3">
                        <p className="text-[8px] font-bold uppercase text-[rgb(var(--btp-text-soft))]">
                          THR Pending
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black text-[rgb(var(--btp-primary))]">
                          {formatRupiah(detail.thr_summary.pending_amount)}
                        </p>
                      </div>
                      <div className="px-3">
                        <p className="text-[8px] font-bold uppercase text-[rgb(var(--btp-text-soft))]">
                          THR Ditarik
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black master-danger-text">
                          {formatRupiah(detail.thr_summary.reversed_amount)}
                        </p>
                      </div>
                      <div className="pl-3">
                        <p className="text-[8px] font-bold uppercase text-[rgb(var(--btp-text-soft))]">
                          Total Belanja
                        </p>
                        <p className="number-display mt-1.5 text-xs font-black text-[rgb(var(--btp-text-muted))]">
                          {formatRupiah(detail.totalTransaction)}
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                        Catatan
                      </p>
                      <p className="mt-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                        {detail.notes || "Tidak ada catatan khusus."}
                      </p>
                    </div>
                  </div>
                ) : detail.customer_thr_transactions.length === 0 ? (
                  <div className="flex min-h-[320px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] text-center">
                    <Coins size={22} className="text-[rgb(var(--btp-text-soft))]" />
                    <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
                      Belum ada transaksi THR
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                    {detail.customer_thr_transactions.map((item) => {
                      const positive = Number(item.amount || 0) >= 0;

                      return (
                        <div
                          key={item.id}
                          className="flex items-start justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-[rgb(var(--btp-text))]">
                              {getThrTypeLabel(item.transaction_type)}
                            </p>
                            <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {item.sales?.invoice_number || "-"} ·{" "}
                              {formatDate(item.earned_at || item.created_at)}
                            </p>
                            {item.notes && (
                              <p className="mt-1 line-clamp-2 text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                                {item.notes}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 text-right">
                            <p
                              className={`number-display text-xs font-black ${
                                positive
                                  ? "btp-success-readable-text"
                                  : "master-danger-text"
                              }`}
                            >
                              {positive ? "+" : "-"}
                              {formatRupiah(
                                Math.abs(Number(item.amount || 0)),
                              )}
                            </p>
                            <span
                              className={`mt-1.5 inline-flex rounded-md px-2 py-0.5 text-[8px] font-black uppercase ${getThrStatusClass(
                                item.status,
                              )}`}
                            >
                              {item.status}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <footer className="shrink-0 border-t border-[rgb(var(--btp-border))] p-4">
                <button
                  type="button"
                  onClick={() => {
                    setDetailCustomer(null);
                    setDetail(null);
                    openEditModal(detailCustomer);
                  }}
                  className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[10px] font-black text-[rgb(var(--btp-text))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                >
                  <Edit3 size={13} />
                  Edit Customer
                </button>
              </footer>
            </aside>
          </div>,
          document.body,
        )}

      {formOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-debts-portal forma-dialog-backdrop fixed inset-0 z-[10010] grid place-items-center px-4 py-6">
            <button
              type="button"
              aria-label="Tutup form customer"
              onClick={() => {
                if (!formSaving) setFormOpen(false);
              }}
              className="customer-backdrop-enter absolute inset-0 cursor-default master-panel/42 backdrop-blur-[1px]"
            />

            <div className="live6-contact-editor customer-modal-enter relative z-10 flex max-h-[calc(100dvh-3rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] master-modal-panel shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    Data Customer
                  </p>
                  <h2 className="mt-1.5 text-base font-black text-[rgb(var(--btp-text))]">
                    {editingCustomer ? "Edit Customer" : "Tambah Customer"}
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    Isi data utama customer langganan.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!formSaving) setFormOpen(false);
                  }}
                  disabled={formSaving}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
                  <label>
                    <FieldLabel required>Nama Customer</FieldLabel>
                    <input
                      autoFocus
                      value={form.customer_name}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          customer_name: event.target.value,
                        }))
                      }
                      placeholder="Contoh: Andi Teknik"
                      className="h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent text-sm font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label>
                    <FieldLabel>Nomor Telepon (Opsional)</FieldLabel>
                    <input
                      value={form.phone}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          phone: event.target.value,
                        }))
                      }
                      placeholder="Opsional"
                      className="h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent text-sm font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label className="md:col-span-2">
                    <FieldLabel>Alamat</FieldLabel>
                    <textarea
                      rows={3}
                      value={form.address}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          address: event.target.value,
                        }))
                      }
                      placeholder="Alamat customer"
                      className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label className="md:col-span-2">
                    <FieldLabel>Catatan</FieldLabel>
                    <textarea
                      rows={3}
                      value={form.notes}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          notes: event.target.value,
                        }))
                      }
                      placeholder="Catatan khusus atau informasi tambahan"
                      className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  {editingCustomer && (
                    <div className="md:col-span-2">
                      <FieldLabel>Status Customer</FieldLabel>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            is_active: !current.is_active,
                          }))
                        }
                        className="flex w-full cursor-pointer items-center justify-between border-y border-[rgb(var(--btp-border))] py-3 text-left"
                      >
                        <div>
                          <p className="text-xs font-black text-[rgb(var(--btp-text-muted))]">
                            {form.is_active
                              ? "Customer Aktif"
                              : "Customer Nonaktif"}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {form.is_active
                              ? "Dapat dipilih pada transaksi baru."
                              : "Tidak dapat dipilih pada transaksi baru."}
                          </p>
                        </div>
                        <span
                          className={`relative h-6 w-11 rounded-full transition ${
                            form.is_active
                              ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                              : "bg-[rgb(var(--btp-surface-2)/0.70)]"
                          }`}
                        >
                          <span
                            className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                              form.is_active
                                ? "translate-x-6"
                                : "translate-x-1"
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  disabled={formSaving}
                  className="min-h-10 cursor-pointer master-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={formSaving}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {editingCustomer ? <Edit3 size={14} /> : <Plus size={14} />}
                  {formSaving
                    ? "Menyimpan..."
                    : editingCustomer
                    ? "Simpan Perubahan"
                    : "Tambah Customer"}
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}

      {!isStaff && thrPayoutCustomer && (
        <CustomerThrPayoutModal
          open={true}
          customer={thrPayoutCustomer}
          onClose={() => setThrPayoutCustomer(null)}
          onSuccess={async () => {
            const payoutCustomerId = thrPayoutCustomer.id;
            setThrPayoutCustomer(null);
            await fetchCustomers(false);

            if (detailCustomer && payoutCustomerId === detailCustomer.id) {
              setDetailCustomer(null);
              setDetail(null);
            }
          }}
        />
      )}
    </main>
  );
}