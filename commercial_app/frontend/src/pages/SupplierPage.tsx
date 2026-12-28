import "./studio-procurement.css";
import StudioProcurementNav from "../components/StudioProcurementNav";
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
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleDollarSign,
  Edit3,
  Eye,
  History,
  MapPin,
  PackageOpen,
  ReceiptText,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Store,
  Trash2,
  Undo2,
  Truck,
  UserCheck,
  UserX,
  X,
} from "lucide-react";

import { FocusButton, FocusStat } from "../commercialFocus/FocusPrimitives";
import "./contacts-focus.css";
import api from "../api/api";
import { useConfirm } from "../components/ui/confirm-context";
import { useToast } from "../components/ui/toast-context";

type Supplier = {
  id: number;
  supplier_name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  totalDebt?: number;
  unpaidInvoices?: number;
  is_active?: boolean;
  created_at?: string | null;
};

type SupplierPurchase = {
  id: number;
  supplier_id: number;
  supplier_invoice: string;
  created_at?: string | null;
  due_date?: string | null;
  grand_total: number;
  paid_amount: number;
  remaining_amount: number;
  payment_status: string;
};

type SupplierReturn = {
  id: number;
  supplier_id: number;
  return_number: string;
  total_return: number;
  resolution_type?: string | null;
  status: string;
  notes?: string | null;
  created_at?: string | null;
  item_count: number;
};

type SupplierFilter = "ALL" | "ACTIVE" | "DEBT" | "INACTIVE";
type SortValue =
  | "NAME_ASC"
  | "NAME_DESC"
  | "DEBT_DESC"
  | "INVOICE_DESC";

type SupplierForm = {
  supplier_name: string;
  phone: string;
  address: string;
  notes: string;
};

type DropdownOption<T extends string> = {
  value: T;
  label: string;
  note?: string;
};

const ROWS_PER_PAGE = 10;

const FILTER_OPTIONS: DropdownOption<SupplierFilter>[] = [
  { value: "ALL", label: "Semua" },
  { value: "ACTIVE", label: "Aktif" },
  { value: "DEBT", label: "Memiliki Hutang" },
  { value: "INACTIVE", label: "Nonaktif" },
];

const SORT_OPTIONS: DropdownOption<SortValue>[] = [
  {
    value: "NAME_ASC",
    label: "Nama A–Z",
    note: "Urutkan supplier berdasarkan nama",
  },
  {
    value: "NAME_DESC",
    label: "Nama Z–A",
    note: "Urutkan nama secara terbalik",
  },
  {
    value: "DEBT_DESC",
    label: "Hutang Terbesar",
    note: "Supplier dengan hutang terbesar",
  },
  {
    value: "INVOICE_DESC",
    label: "Nota Terbanyak",
    note: "Supplier dengan nota belum lunas terbanyak",
  },
];

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function getInitials(value: string) {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("") || "SP";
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
      {required && <span className="ml-1 master-danger-text">*</span>}
    </span>
  );
}

function SupplierPageSkeleton() {
  return (
    <main className="supplier-master-shell w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-20 animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)]" />
      <div className="h-[410px] animate-pulse border-y border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)]" />
    </main>
  );
}

/*
 * SupplierPage master data theme cleanup v1:
 * - Master data surfaces, tables, search/filter, action buttons, forms, and modals use theme-aware classes.
 * - Light mode uses solid concrete-white surfaces, not transparent/dark hardcode.
 * - Page dropdowns stay below MainLayout dropdowns; modal overlays use global modal layer.
 */

/*
 * Supplier action menu portal syntax fix v3:
 * - Removed extra JSX closing parenthesis after createPortal.
 *
 * Supplier action menu portal fix v2:
 * Menu titik tiga dirender via createPortal ke document.body
 * agar tidak ke-clip oleh wrapper table overflow-x-auto.
 */
/*
 * SupplierPage sort dropdown customer debt style fix v19:
 * - Sort options dropdown follows CustomerDebtPage sort option design exactly.
 * - Business logic unchanged.
 *
 * SupplierPage sort dropdown solid fix v18:
 * - Sort options dropdown is fully opaque from Nama A-Z to the last option.
 * - Business logic unchanged.
 *
 * SupplierPage global dropdown opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function SupplierPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const menuRef = useRef<HTMLDivElement | null>(null);
  const sortRef = useRef<HTMLDivElement | null>(null);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SupplierFilter>("ALL");
  const [sortValue, setSortValue] = useState<SortValue>("NAME_ASC");
  const [sortOpen, setSortOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [actionMenuPosition, setActionMenuPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingSupplier, setEditingSupplier] =
    useState<Supplier | null>(null);
  const [form, setForm] = useState<SupplierForm>({
    supplier_name: "",
    phone: "",
    address: "",
    notes: "",
  });

  const [detailSupplier, setDetailSupplier] =
    useState<Supplier | null>(null);
  const [detailPurchases, setDetailPurchases] = useState<
    SupplierPurchase[]
  >([]);
  const [detailReturns, setDetailReturns] = useState<
    SupplierReturn[]
  >([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchSuppliers = useCallback(async (showLoading = true) => {
    try {
      if (showLoading) {
        setLoading(true);
      }

      setLoadError("");

      const response = await api.get("/suppliers");
      const data = Array.isArray(response.data)
        ? response.data
        : response.data.suppliers || response.data.data || [];

      setSuppliers(data);
    } catch (error) {
      console.error("Gagal mengambil supplier:", error);
      setLoadError(
        getApiMessage(
          error,
          "Data supplier belum dapat dimuat. Periksa koneksi backend.",
        ),
      );
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchSuppliers();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchSuppliers]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;

      if (menuRef.current && !menuRef.current.contains(target)) {
        setOpenMenuId(null);
        setActionMenuPosition(null);
      }

      if (sortRef.current && !sortRef.current.contains(target)) {
        setSortOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      setOpenMenuId(null);
      setActionMenuPosition(null);
      setSortOpen(false);

      if (modalOpen && !saving) {
        setModalOpen(false);
      } else if (detailSupplier) {
        setDetailSupplier(null);
        setDetailPurchases([]);
        setDetailReturns([]);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [detailSupplier, modalOpen, saving]);

  /*
   * Supplier action portal closes on scroll/resize:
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
    if (!modalOpen && !detailSupplier) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [detailSupplier, modalOpen]);

  const totals = useMemo(() => {
    const active = suppliers.filter(
      (supplier) => supplier.is_active !== false,
    ).length;

    const debtSuppliers = suppliers.filter(
      (supplier) => Number(supplier.totalDebt || 0) > 0,
    ).length;

    const debt = suppliers.reduce(
      (sum, supplier) => sum + Number(supplier.totalDebt || 0),
      0,
    );

    const invoices = suppliers.reduce(
      (sum, supplier) => sum + Number(supplier.unpaidInvoices || 0),
      0,
    );

    return {
      total: suppliers.length,
      active,
      debtSuppliers,
      debt,
      invoices,
    };
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const filtered = suppliers.filter((supplier) => {
      const matchesSearch = [
        supplier.supplier_name,
        supplier.phone,
        supplier.address,
        supplier.notes,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;

      if (filter === "ACTIVE") {
        return supplier.is_active !== false;
      }

      if (filter === "DEBT") {
        return Number(supplier.totalDebt || 0) > 0;
      }

      if (filter === "INACTIVE") {
        return supplier.is_active === false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortValue === "NAME_DESC") {
        return b.supplier_name.localeCompare(a.supplier_name, "id");
      }

      if (sortValue === "DEBT_DESC") {
        return Number(b.totalDebt || 0) - Number(a.totalDebt || 0);
      }

      if (sortValue === "INVOICE_DESC") {
        return (
          Number(b.unpaidInvoices || 0) -
          Number(a.unpaidInvoices || 0)
        );
      }

      return a.supplier_name.localeCompare(b.supplier_name, "id");
    });
  }, [filter, search, sortValue, suppliers]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredSuppliers.length / ROWS_PER_PAGE),
  );
  const safePage = Math.min(page, totalPages);

  const visibleSuppliers = useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filteredSuppliers.slice(start, start + ROWS_PER_PAGE);
  }, [filteredSuppliers, safePage]);

  const activeSort =
    SORT_OPTIONS.find((option) => option.value === sortValue) ||
    SORT_OPTIONS[0];

  const openSupplierDetail = async (
    supplier: Supplier,
  ) => {
    try {
      setDetailSupplier(supplier);
      setDetailPurchases([]);
      setDetailReturns([]);
      setDetailLoading(true);
      setOpenMenuId(null);

      const [supplierResponse, purchaseResponse, returnResponse] =
        await Promise.all([
          api.get(`/suppliers/${supplier.id}`),
          api.get("/purchases"),
          api.get("/supplier-returns"),
        ]);

      const purchaseRaw = Array.isArray(purchaseResponse.data)
        ? purchaseResponse.data
        : purchaseResponse.data.purchases ||
          purchaseResponse.data.data ||
          [];

      const normalizedPurchases: SupplierPurchase[] = purchaseRaw
        .map(
          (item: {
            id: number;
            supplier_id?: number | null;
            supplier_invoice?: string | null;
            invoice_number?: string | null;
            created_at?: string | null;
            due_date?: string | null;
            grand_total?: number | string | null;
            paid_amount?: number | string | null;
            remaining_amount?: number | string | null;
            payment_status?: string | null;
            suppliers?: { id?: number | null } | null;
          }) => ({
            id: item.id,
            supplier_id: Number(
              item.supplier_id || item.suppliers?.id || 0,
            ),
            supplier_invoice:
              item.supplier_invoice ||
              item.invoice_number ||
              "-",
            created_at: item.created_at || null,
            due_date: item.due_date || null,
            grand_total: Number(item.grand_total || 0),
            paid_amount: Number(item.paid_amount || 0),
            remaining_amount: Number(item.remaining_amount || 0),
            payment_status: item.payment_status || "UNPAID",
          }),
        )
        .filter(
          (purchase: SupplierPurchase) =>
            purchase.supplier_id === supplier.id,
        )
        .sort(
          (a: SupplierPurchase, b: SupplierPurchase) =>
            new Date(b.created_at || 0).getTime() -
            new Date(a.created_at || 0).getTime(),
        );

      const returnRaw = Array.isArray(returnResponse.data)
        ? returnResponse.data
        : returnResponse.data.returns ||
          returnResponse.data.data ||
          [];

      const normalizedReturns: SupplierReturn[] = returnRaw
        .map(
          (item: {
            id: number;
            supplier_id?: number | null;
            return_number?: string | null;
            total_return?: number | string | null;
            resolution_type?: string | null;
            status?: string | null;
            notes?: string | null;
            created_at?: string | null;
            suppliers?: { id?: number | null } | null;
            supplier_return_items?: unknown[];
          }) => ({
            id: item.id,
            supplier_id: Number(
              item.supplier_id || item.suppliers?.id || 0,
            ),
            return_number: item.return_number || "-",
            total_return: Number(item.total_return || 0),
            resolution_type: item.resolution_type || null,
            status: item.status || "PENDING",
            notes: item.notes || null,
            created_at: item.created_at || null,
            item_count: Array.isArray(item.supplier_return_items)
              ? item.supplier_return_items.length
              : 0,
          }),
        )
        .filter(
          (supplierReturn: SupplierReturn) =>
            supplierReturn.supplier_id === supplier.id,
        )
        .sort(
          (a: SupplierReturn, b: SupplierReturn) =>
            new Date(b.created_at || 0).getTime() -
            new Date(a.created_at || 0).getTime(),
        );

      setDetailSupplier({
        ...supplier,
        ...supplierResponse.data,
      });
      setDetailPurchases(normalizedPurchases);
      setDetailReturns(normalizedReturns);
    } catch (error) {
      console.error("Gagal memuat detail supplier:", error);
      toast.error(
        "Gagal memuat detail supplier",
        getApiMessage(
          error,
          "Detail supplier belum dapat dibuka.",
        ),
      );
      setDetailSupplier(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const openAddModal = () => {
    setEditingSupplier(null);
    setForm({
      supplier_name: "",
      phone: "",
      address: "",
      notes: "",
    });
    setModalOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setForm({
      supplier_name: supplier.supplier_name || "",
      phone: supplier.phone || "",
      address: supplier.address || "",
      notes: supplier.notes || "",
    });
    setOpenMenuId(null);
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    if (!form.supplier_name.trim()) {
      toast.warning(
        "Nama supplier wajib diisi",
        "Lengkapi nama supplier sebelum menyimpan.",
      );
      return;
    }

    if (!form.phone.trim()) {
      toast.warning(
        "Nomor telepon wajib diisi",
        "Masukkan nomor telepon supplier.",
      );
      return;
    }

    if (!form.address.trim()) {
      toast.warning(
        "Alamat supplier wajib diisi",
        "Masukkan alamat supplier.",
      );
      return;
    }

    if (!form.notes.trim()) {
      toast.warning(
        "Catatan wajib diisi",
        "Masukkan catatan singkat supplier.",
      );
      return;
    }

    try {
      setSaving(true);

      const payload = {
        supplier_name: form.supplier_name.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        notes: form.notes.trim(),
      };

      if (editingSupplier) {
        await api.put(`/suppliers/${editingSupplier.id}`, payload);
      } else {
        await api.post("/suppliers", payload);
      }

      toast.success(
        editingSupplier
          ? "Supplier berhasil diperbarui"
          : "Supplier berhasil ditambahkan",
        "Data supplier sudah tersimpan.",
      );

      setModalOpen(false);
      await fetchSuppliers(false);
    } catch (error) {
      console.error("Gagal menyimpan supplier:", error);
      toast.error(
        "Gagal menyimpan supplier",
        getApiMessage(error, "Data supplier belum berhasil disimpan."),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (supplier: Supplier) => {
    const nextStatus = supplier.is_active === false;

    const approved = await confirm({
      title: nextStatus
        ? "Aktifkan Supplier?"
        : "Nonaktifkan Supplier?",
      message: nextStatus
        ? `${supplier.supplier_name} akan dapat dipilih kembali pada pembelian.`
        : `${supplier.supplier_name} tidak dapat dipilih untuk pembelian baru, tetapi histori tetap aman.`,
      confirmText: nextStatus ? "Aktifkan" : "Nonaktifkan",
      cancelText: "Batal",
      variant: nextStatus ? "info" : "warning",
    });

    if (!approved) return;

    try {
      await api.patch(`/suppliers/${supplier.id}/status`, {
        is_active: nextStatus,
      });

      toast.success(
        nextStatus
          ? "Supplier berhasil diaktifkan"
          : "Supplier berhasil dinonaktifkan",
        "Status supplier sudah diperbarui.",
      );

      setOpenMenuId(null);
      await fetchSuppliers(false);
    } catch (error) {
      toast.error(
        "Gagal mengubah status supplier",
        getApiMessage(
          error,
          "Status supplier belum berhasil diperbarui.",
        ),
      );
    }
  };

  const handlePermanentDelete = async (supplier: Supplier) => {
    const approved = await confirm({
      title: "Hapus Supplier Permanen?",
      message: `${supplier.supplier_name} hanya dapat dihapus jika belum pernah digunakan pada pembelian.`,
      confirmText: "Hapus Permanen",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!approved) return;

    try {
      await api.delete(`/suppliers/${supplier.id}`);

      toast.success(
        "Supplier berhasil dihapus",
        "Data supplier salah input sudah dihapus permanen.",
      );

      setOpenMenuId(null);
      await fetchSuppliers(false);
    } catch (error) {
      toast.error(
        "Supplier tidak dapat dihapus",
        getApiMessage(
          error,
          "Nonaktifkan supplier jika sudah pernah digunakan.",
        ),
      );
    }
  };

  if (loading) {
    return <SupplierPageSkeleton />;
  }

  return (
    <main className="studio-procurement supplier-page-enter bqf-contact-page bqf-contact-suppliers w-full max-w-none space-y-3 text-[rgb(var(--btp-text))]">
      <style>{`
        @keyframes supplierPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes supplierDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes supplierModalEnter {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes supplierBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes supplierDetailDrawerEnter {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }

        .supplier-page-enter {
          animation: supplierPageEnter 220ms ease-out both;
        }

        .supplier-dropdown-enter {
          transform-origin: top;
          animation: supplierDropdownEnter 170ms ease-out both;
        }

        .supplier-modal-enter {
          animation: supplierModalEnter 210ms ease-out both;
        }

        .supplier-backdrop-enter {
          animation: supplierBackdropEnter 160ms ease-out both;
        }

        .supplier-detail-drawer-enter {
          animation: supplierDetailDrawerEnter 230ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .supplier-page-enter,
          .supplier-dropdown-enter,
          .supplier-modal-enter,
          .supplier-backdrop-enter,
          .supplier-detail-drawer-enter {
            animation: none;
          }
        }
      `}</style>

      <StudioProcurementNav />
      <header className="bqf-contact-hero">
        <div className="bqf-contact-hero-copy">
          <h1>Supplier</h1>
          <p>Kelola supplier, kontak pembelian, dan ringkasan hutang.</p>
        </div>
        <FocusButton variant="primary" icon={<Plus size={16} />} onClick={openAddModal}>
          Tambah Supplier
        </FocusButton>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold master-danger-text">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchSuppliers()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="bqf-contact-stats" aria-label="Ringkasan supplier">
        <FocusStat label="Total supplier" value={loading || loadError ? "—" : String(totals.total)} note={loading ? "Memuat…" : loadError ? "Data belum tersedia" : `${totals.active} supplier aktif`} icon={<Truck size={17} />} tone="neutral" />
        <FocusStat label="Total hutang" value={loading || loadError ? "—" : formatRupiah(totals.debt)} note={loading ? "Memuat…" : loadError ? "Data belum tersedia" : `${totals.debtSuppliers} supplier berhutang`} icon={<CircleDollarSign size={17} />} tone="amber" />
        <FocusStat label="Nota belum lunas" value={loading || loadError ? "—" : String(totals.invoices)} note="Invoice supplier aktif" icon={<Store size={17} />} tone="blue" />
        <FocusStat label="Nonaktif" value={loading || loadError ? "—" : String(totals.total - totals.active)} note="Tidak tampil pada pembelian" icon={<UserX size={17} />} tone="teal" />
      </section>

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
                setPage(1);
              }}
              placeholder="Cari nama, telepon, alamat, atau catatan..."
              aria-label="Cari supplier"
              className="bqf-contact-search h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent pl-8 pr-9 text-xs font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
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
              {filteredSuppliers.length} supplier ditemukan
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
          {FILTER_OPTIONS.map((option) => {
            const active = option.value === filter;

            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(option.value);
                  setPage(1);
                }}
                className={`relative shrink-0 cursor-pointer px-3 py-3 text-[11px] font-black transition ${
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

      {visibleSuppliers.length === 0 ? (
        <div className="flex min-h-[320px] flex-col items-center justify-center border-y border-[rgb(var(--btp-border))] px-6 text-center">
          <Truck size={22} className="text-[rgb(var(--btp-text-soft))]" />
          <p className="mt-4 text-sm font-black text-[rgb(var(--btp-text-muted))]">
            Supplier tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Ubah pencarian atau filter untuk menampilkan supplier lain.
          </p>
        </div>
      ) : (
        <div className="bqf-contact-table overflow-x-auto border-y border-[rgb(var(--btp-border))]">
          <table className="w-full min-w-[1020px] text-left">
            <thead className="sticky top-0 z-10 master-table-head backdrop-blur">
              <tr className="border-b border-[rgb(var(--btp-border))] text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                <th className="px-3 py-3">Supplier</th>
                <th className="px-3 py-3">Kontak</th>
                <th className="px-3 py-3">Alamat</th>
                <th className="px-3 py-3 text-right">Hutang</th>
                <th className="px-3 py-3 text-center">Nota</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="w-14 px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[rgb(var(--btp-border))]">
              {visibleSuppliers.map((supplier) => {
                const active = supplier.is_active !== false;
                const hasDebt = Number(supplier.totalDebt || 0) > 0;

                return (
                  <tr
                    key={supplier.id}
                    onClick={() =>
                      void openSupplierDetail(supplier)
                    }
                    className="group cursor-pointer transition duration-150 hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                  >
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[10px] font-black text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/15">
                          {getInitials(supplier.supplier_name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-[rgb(var(--btp-text))] group-hover:text-[rgb(var(--btp-text))]">
                            {supplier.supplier_name}
                          </p>
                          <p className="mt-1 max-w-[260px] truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {supplier.notes || "Tanpa catatan"}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                        <Phone size={13} className="text-[rgb(var(--btp-text-soft))]" />
                        {supplier.phone || "-"}
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <p className="max-w-[250px] line-clamp-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                        {supplier.address || "-"}
                      </p>
                    </td>

                    <td className="px-3 py-3 text-right">
                      <p
                        className={`number-display text-xs font-black ${
                          hasDebt ? "master-danger-text" : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {hasDebt
                          ? formatRupiah(supplier.totalDebt)
                          : "—"}
                      </p>
                      <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        {hasDebt ? "Outstanding" : "Tidak ada hutang"}
                      </p>
                    </td>

                    <td className="px-3 py-3 text-center">
                      <span
                        className={`inline-flex rounded-lg px-2.5 py-1 text-[9px] font-black ${
                          Number(supplier.unpaidInvoices || 0) > 0
                            ? "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text"
                            : "bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-soft))]"
                        }`}
                      >
                        {Number(supplier.unpaidInvoices || 0)} nota
                      </span>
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
                            const nextOpen = openMenuId !== supplier.id;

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
                            setOpenMenuId(supplier.id);
                          }}
                          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                        >
                          <MoreHorizontal size={16} />
                        </button>

                        {openMenuId === supplier.id &&
                          actionMenuPosition &&
                          typeof document !== "undefined" &&
                          createPortal(
                            <div
                              ref={menuRef}
                              style={{
                                top: actionMenuPosition.top,
                                left: actionMenuPosition.left,
                              }}
                              onMouseDown={(event) => event.stopPropagation()}
                              onClick={() => {
                                setOpenMenuId(null);
                                setActionMenuPosition(null);
                              }}
                              className="studio-procurement-portal supplier-action-portal-menu supplier-dropdown-enter fixed z-[300] w-56 overflow-hidden master-panel rounded-2xl border p-1.5 text-left shadow-[0_28px_80px_rgba(0,0,0,0.22)]"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void openSupplierDetail(supplier)
                                }
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <Eye size={14} className="text-[rgb(var(--btp-primary))]" />
                                Lihat Detail
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditModal(supplier)}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                <Edit3 size={14} className="text-[rgb(var(--btp-primary))]" />
                                Edit Supplier
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleStatus(supplier)}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                              >
                                {active ? (
                                  <UserX
                                    size={14}
                                    className="btp-warning-readable-text"
                                  />
                                ) : (
                                  <UserCheck
                                    size={14}
                                    className="btp-success-readable-text"
                                  />
                                )}
                                {active ? "Nonaktifkan" : "Aktifkan"}
                              </button>

                              <div className="my-1 h-px bg-[rgb(var(--btp-surface-2)/0.58)]" />

                              <button
                                type="button"
                                onClick={() =>
                                  void handlePermanentDelete(supplier)
                                }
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filteredSuppliers.length > 0 && (
        <footer className="flex flex-col gap-3 border-b border-[rgb(var(--btp-border))] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
            Menampilkan {(safePage - 1) * ROWS_PER_PAGE + 1}–
            {Math.min(
              safePage * ROWS_PER_PAGE,
              filteredSuppliers.length,
            )}{" "}
            dari {filteredSuppliers.length} supplier
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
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
                setPage((current) =>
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

      {detailSupplier &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-procurement-portal fixed inset-0 z-[9995]">
            <button
              type="button"
              aria-label="Tutup detail supplier"
              onClick={() => {
                setDetailSupplier(null);
                setDetailPurchases([]);
                setDetailReturns([]);
              }}
              className="supplier-backdrop-enter absolute inset-0 cursor-default master-panel/38 backdrop-blur-[1px]"
            />

            <aside className="supplier-detail-drawer-enter absolute bottom-3 right-3 top-3 flex w-[calc(100%-1.5rem)] max-w-[590px] flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] master-modal-panel shadow-[-32px_0_100px_rgba(0,0,0,0.52)]">
              <header className="shrink-0 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-11 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-sm font-black text-[rgb(var(--btp-primary))] ring-1 ring-cyan-400/20">
                      {getInitials(detailSupplier.supplier_name)}
                    </span>

                    <div className="min-w-0">
                      <h2 className="truncate text-base font-black text-[rgb(var(--btp-text))]">
                        {detailSupplier.supplier_name}
                      </h2>
                      <p className="mt-1 truncate text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                        Ringkasan hubungan pembelian dengan supplier
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDetailSupplier(null);
                      setDetailPurchases([]);
                      setDetailReturns([]);
                    }}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                  >
                    <X size={17} />
                  </button>
                </div>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                {detailLoading ? (
                  <div className="flex min-h-[380px] flex-col items-center justify-center">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-[rgb(var(--btp-border))] border-t-cyan-400" />
                    <p className="mt-4 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                      Memuat detail supplier...
                    </p>
                  </div>
                ) : (() => {
                  const totalPurchase = detailPurchases.reduce(
                    (sum, purchase) => sum + purchase.grand_total,
                    0,
                  );

                  const totalDebt = detailPurchases.reduce(
                    (sum, purchase) => sum + purchase.remaining_amount,
                    0,
                  );

                  const activeInvoices = detailPurchases.filter(
                    (purchase) => purchase.remaining_amount > 0,
                  ).length;

                  const totalReturn = detailReturns.reduce(
                    (sum, supplierReturn) =>
                      sum + supplierReturn.total_return,
                    0,
                  );

                  const recentPurchases = detailPurchases.slice(0, 3);
                  const recentReturns = detailReturns.slice(0, 3);

                  return (
                    <div className="space-y-3">
                      <section className="grid grid-cols-2 gap-x-4 gap-y-5">
                        <div className="border-b border-[rgb(var(--btp-primary-border))] pb-4">
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Total Pembelian
                          </p>
                          <p className="number-display mt-2 text-base font-black text-[rgb(var(--btp-primary))]">
                            {formatRupiah(totalPurchase)}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {detailPurchases.length} invoice
                          </p>
                        </div>

                        <div className="border-b border-rose-400/20 pb-4">
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Hutang Aktif
                          </p>
                          <p className="number-display mt-2 text-base font-black master-danger-text">
                            {formatRupiah(totalDebt)}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {activeInvoices} nota belum lunas
                          </p>
                        </div>

                        <div className="border-b border-[rgb(var(--btp-warning-readable-border))] pb-4">
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Total Retur
                          </p>
                          <p className="number-display mt-2 text-base font-black btp-warning-readable-text">
                            {formatRupiah(totalReturn)}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            {detailReturns.length} transaksi retur
                          </p>
                        </div>

                        <div className="border-b border-[rgb(var(--btp-border))] pb-4">
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                            Status Supplier
                          </p>
                          <p
                            className={`mt-2 text-sm font-black ${
                              detailSupplier.is_active === false
                                ? "text-[rgb(var(--btp-text-muted))]"
                                : "btp-success-readable-text"
                            }`}
                          >
                            {detailSupplier.is_active === false
                              ? "NONAKTIF"
                              : "AKTIF"}
                          </p>
                          <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Terdaftar {formatDate(detailSupplier.created_at)}
                          </p>
                        </div>
                      </section>

                      <section className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                        <div className="flex items-start gap-3 py-3">
                          <Phone
                            size={15}
                            className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
                          />
                          <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                              Telepon
                            </p>
                            <p className="mt-1 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
                              {detailSupplier.phone || "-"}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-start gap-3 py-3">
                          <MapPin
                            size={15}
                            className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
                          />
                          <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                              Alamat
                            </p>
                            <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                              {detailSupplier.address || "-"}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-start gap-3 py-3">
                          <ReceiptText
                            size={15}
                            className="mt-0.5 shrink-0 text-[rgb(var(--btp-text-soft))]"
                          />
                          <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.10em] text-[rgb(var(--btp-text-soft))]">
                              Catatan
                            </p>
                            <p className="mt-1 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                              {detailSupplier.notes || "-"}
                            </p>
                          </div>
                        </div>
                      </section>

                      <section>
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-black text-[rgb(var(--btp-text-muted))]">
                              Pembelian Terakhir
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Preview maksimal 3 invoice terbaru.
                            </p>
                          </div>

                          <PackageOpen
                            size={15}
                            className="text-[rgb(var(--btp-text-soft))]"
                          />
                        </div>

                        {recentPurchases.length === 0 ? (
                          <div className="border-y border-[rgb(var(--btp-border))] py-6 text-center text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Belum ada pembelian.
                          </div>
                        ) : (
                          <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                            {recentPurchases.map((purchase) => (
                              <button
                                key={purchase.id}
                                type="button"
                                onClick={() => {
                                  setDetailSupplier(null);
                                  navigate(`/purchases/${purchase.id}`);
                                }}
                                className="flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-black text-[rgb(var(--btp-primary))]">
                                    {purchase.supplier_invoice}
                                  </p>
                                  <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                    {formatDate(purchase.created_at)}
                                  </p>
                                </div>

                                <div className="shrink-0 text-right">
                                  <p className="number-display text-xs font-black text-[rgb(var(--btp-text))]">
                                    {formatRupiah(purchase.grand_total)}
                                  </p>
                                  <p
                                    className={`mt-1 text-[8px] font-black uppercase ${
                                      purchase.remaining_amount > 0
                                        ? "master-danger-text"
                                        : "btp-success-readable-text"
                                    }`}
                                  >
                                    {purchase.remaining_amount > 0
                                      ? `Sisa ${formatRupiah(
                                          purchase.remaining_amount,
                                        )}`
                                      : "Lunas"}
                                  </p>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>

                      <section>
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-black text-[rgb(var(--btp-text-muted))]">
                              Retur Terakhir
                            </p>
                            <p className="mt-1 text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              Preview maksimal 3 retur terbaru.
                            </p>
                          </div>

                          <Undo2 size={15} className="text-[rgb(var(--btp-text-soft))]" />
                        </div>

                        {recentReturns.length === 0 ? (
                          <div className="border-y border-[rgb(var(--btp-border))] py-6 text-center text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                            Belum ada retur supplier.
                          </div>
                        ) : (
                          <div className="divide-y divide-white/[0.07] border-y border-[rgb(var(--btp-border))]">
                            {recentReturns.map((supplierReturn) => (
                              <div
                                key={supplierReturn.id}
                                className="flex items-start justify-between gap-3 py-3"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-black btp-warning-readable-text">
                                    {supplierReturn.return_number}
                                  </p>
                                  <p className="mt-1 truncate text-[9px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                    {formatDate(
                                      supplierReturn.created_at,
                                    )}{" "}
                                    · {supplierReturn.item_count} item
                                  </p>
                                </div>

                                <div className="shrink-0 text-right">
                                  <p className="number-display text-xs font-black text-[rgb(var(--btp-text))]">
                                    {formatRupiah(
                                      supplierReturn.total_return,
                                    )}
                                  </p>
                                  <span
                                    className={`mt-1.5 inline-flex rounded-md px-2 py-0.5 text-[8px] font-black uppercase ${
                                      supplierReturn.status === "RESOLVED"
                                        ? "bg-[rgb(var(--btp-success-readable-soft))] btp-success-readable-text"
                                        : supplierReturn.status ===
                                          "CANCELLED"
                                        ? "bg-rose-500/10 master-danger-text"
                                        : "bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text"
                                    }`}
                                  >
                                    {supplierReturn.status}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      <section className="grid gap-2 sm:grid-cols-3">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailSupplier(null);
                            navigate(
                              `/purchases?supplierId=${detailSupplier.id}`,
                            );
                          }}
                          className="flex min-h-10 cursor-pointer items-center justify-center gap-2 master-soft-panel rounded-xl border px-3 text-[9px] font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                        >
                          <History size={13} />
                          Semua Pembelian
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDetailSupplier(null);
                            navigate(
                              `/supplier-debts?supplierId=${detailSupplier.id}`,
                            );
                          }}
                          className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/15 bg-rose-400/[0.035] px-3 text-[9px] font-black master-danger-text transition hover:bg-rose-400/[0.07]"
                        >
                          <CircleDollarSign size={13} />
                          Hutang Aktif
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDetailSupplier(null);
                            navigate(
                              `/supplier-returns/create?supplierId=${detailSupplier.id}`,
                            );
                          }}
                          className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] px-3 text-[9px] font-black btp-warning-readable-text transition hover:bg-amber-400/[0.07]"
                        >
                          <Undo2 size={13} />
                          Buat Retur
                        </button>
                      </section>
                    </div>
                  );
                })()}
              </div>

              <footer className="shrink-0 border-t border-[rgb(var(--btp-border))] p-4">
                <button
                  type="button"
                  onClick={() => {
                    const supplier = detailSupplier;
                    setDetailSupplier(null);
                    openEditModal(supplier);
                  }}
                  className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-surface-2)/0.58)] text-[10px] font-black text-[rgb(var(--btp-text))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                >
                  <Edit3 size={13} />
                  Edit Supplier
                </button>
              </footer>
            </aside>
          </div>,
          document.body,
        )}

      {modalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-procurement-portal forma-dialog-backdrop fixed inset-0 z-[300] grid place-items-center px-4 py-6">
            <button
              type="button"
              aria-label="Tutup form supplier"
              onClick={() => {
                if (!saving) setModalOpen(false);
              }}
              className="supplier-backdrop-enter absolute inset-0 cursor-default master-panel/42 backdrop-blur-[1px]"
            />

            <div className="live6-contact-editor supplier-modal-enter relative z-10 flex max-h-[calc(100dvh-3rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] master-modal-panel shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    Data Supplier
                  </p>
                  <h2 className="mt-1.5 text-base font-black text-[rgb(var(--btp-text))]">
                    {editingSupplier
                      ? "Edit Supplier"
                      : "Tambah Supplier"}
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    Simpan informasi supplier dan kontak pembelian.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!saving) setModalOpen(false);
                  }}
                  disabled={saving}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
                  <label className="md:col-span-2">
                    <FieldLabel required>Nama Supplier</FieldLabel>
                    <input
                      autoFocus
                      value={form.supplier_name}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          supplier_name: event.target.value,
                        }))
                      }
                      placeholder="Contoh: PT Sumber Pompa"
                      className="h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent text-sm font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label>
                    <FieldLabel required>Nomor Telepon</FieldLabel>
                    <input
                      value={form.phone}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          phone: event.target.value,
                        }))
                      }
                      placeholder="08xxxxxxxxxx"
                      className="h-10 w-full border-b border-[rgb(var(--btp-border))] bg-transparent text-sm font-bold text-[rgb(var(--btp-text))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <div>
                    <FieldLabel>Status</FieldLabel>
                    <div className="flex h-10 items-center border-b border-[rgb(var(--btp-border))] text-xs font-black btp-success-readable-text">
                      {editingSupplier &&
                      editingSupplier.is_active === false
                        ? "NONAKTIF"
                        : "AKTIF"}
                    </div>
                  </div>

                  <label className="md:col-span-2">
                    <FieldLabel required>Alamat</FieldLabel>
                    <textarea
                      rows={3}
                      value={form.address}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          address: event.target.value,
                        }))
                      }
                      placeholder="Alamat supplier"
                      className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>

                  <label className="md:col-span-2">
                    <FieldLabel required>Catatan</FieldLabel>
                    <textarea
                      rows={3}
                      value={form.notes}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          notes: event.target.value,
                        }))
                      }
                      placeholder="Merek utama, sales supplier, tempo, atau catatan lain"
                      className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>
                </div>
              </div>

              <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="min-h-10 cursor-pointer master-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Batal
                </button>

                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={saving}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {editingSupplier ? (
                    <Edit3 size={14} />
                  ) : (
                    <Plus size={14} />
                  )}
                  {saving
                    ? "Menyimpan..."
                    : editingSupplier
                    ? "Simpan Perubahan"
                    : "Tambah Supplier"}
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}
    </main>
  );
}