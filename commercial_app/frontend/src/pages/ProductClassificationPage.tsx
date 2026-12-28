import "./studio-inventory.css";
import StudioInventoryNav from "../components/StudioInventoryNav";
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Check,
  ChevronRight,
  Gift,
  Layers3,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tags,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import "./inventory-controls-focus.css";
import api from "../api/api";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";

type Category = {
  id: number;
  name: string;
};

type ClassificationUsage = {
  total: number;
  inherit: number;
  enabled: number;
  disabled: number;
};

type ProductClassification = {
  id: number;
  category_id?: number | null;
  code: string;
  name: string;
  description?: string | null;
  reward_enabled: boolean;
  reward_amount: string | number;
  is_active: boolean;
  categories?: Category | null;
  _count?: { products: number };
  usage?: ClassificationUsage;
};

type ProductOption = {
  id: number;
  sku: string;
  name: string;
  category_id?: number | null;
  classification_id?: number | null;
  reward_mode?: "INHERIT" | "ENABLED" | "DISABLED" | string | null;
  reward_amount_override?: string | number | null;
  is_active: boolean;
  categories?: Category | null;
  product_classification?: {
    id: number;
    name: string;
    code: string;
  } | null;
};

type ClassificationForm = {
  name: string;
  code: string;
  category_id: string;
  description: string;
  reward_enabled: boolean;
  reward_amount: number;
  is_active: boolean;
};

type UpdatePreview = {
  before: {
    reward_enabled: boolean;
    reward_amount: number;
    is_active: boolean;
  };
  after: {
    reward_enabled: boolean;
    reward_amount: number;
    is_active: boolean;
  };
  impact: {
    total_products: number;
    inherited_products: number;
    override_enabled_products: number;
    override_disabled_products: number;
    products_affected_by_reward_change: number;
    historical_transactions_changed: number;
  };
  notes: string[];
};

const EMPTY_FORM: ClassificationForm = {
  name: "",
  code: "",
  category_id: "",
  description: "",
  reward_enabled: false,
  reward_amount: 0,
  is_active: true,
};

function formatRupiah(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function normalizeCode(value: string) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function getErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

function getUsage(classification: ProductClassification): ClassificationUsage {
  return (
    classification.usage || {
      total: Number(classification._count?.products || 0),
      inherit: 0,
      enabled: 0,
      disabled: 0,
    }
  );
}

export default function ProductClassificationPage() {
  const toast = useToast();
  const { confirm } = useConfirm();

  const [classifications, setClassifications] = useState<ProductClassification[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [rewardFilter, setRewardFilter] = useState("ALL");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProductClassification | null>(null);
  const [form, setForm] = useState<ClassificationForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [preview, setPreview] = useState<UpdatePreview | null>(null);

  const [manageOpen, setManageOpen] = useState(false);
  const [manageClassification, setManageClassification] =
    useState<ProductClassification | null>(null);
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productScope, setProductScope] = useState("CURRENT");
  const [productCategoryFilter, setProductCategoryFilter] = useState("ALL");
  const [selectedProductIds, setSelectedProductIds] = useState<Set<number>>(new Set());
  const [bulkTargetId, setBulkTargetId] = useState("");
  const [bulkRewardMode, setBulkRewardMode] = useState<
    "INHERIT" | "ENABLED" | "DISABLED"
  >("INHERIT");
  const [bulkRewardAmount, setBulkRewardAmount] = useState(0);
  const [bulkSaving, setBulkSaving] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [classificationResponse, categoryResponse] = await Promise.all([
        api.get("/product-classifications", {
          params: { include_inactive: true },
        }),
        api.get("/categories"),
      ]);

      setClassifications(
        Array.isArray(classificationResponse.data)
          ? classificationResponse.data
          : [],
      );
      setCategories(Array.isArray(categoryResponse.data) ? categoryResponse.data : []);
      setLoadError("");
    } catch (error) {
      setLoadError(getErrorMessage(error, "Gagal memuat klasifikasi produk."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const categoryOptions = useMemo<SearchableSelectOption[]>(
    () => [
      {
        value: "",
        label: "Berlaku global",
        description: "Dapat dipilih oleh produk dari kategori mana pun",
      },
      ...categories.map((category) => ({
        value: String(category.id),
        label: category.name,
      })),
    ],
    [categories],
  );

  const categoryFilterOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: "ALL", label: "Semua kategori" },
      { value: "GLOBAL", label: "Klasifikasi global" },
      ...categories.map((category) => ({
        value: String(category.id),
        label: category.name,
      })),
    ],
    [categories],
  );

  const classificationOptions = useMemo<SearchableSelectOption[]>(
    () => [
      {
        value: "",
        label: "Tanpa klasifikasi",
        description: "Lepaskan klasifikasi dari produk terpilih",
      },
      ...classifications
        .filter((item) => item.is_active)
        .map((item) => ({
          value: String(item.id),
          label: item.name,
          description: item.categories?.name || "Global",
          searchText: `${item.code} ${item.categories?.name || "global"}`,
        })),
    ],
    [classifications],
  );

  const filteredClassifications = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("id-ID");

    return classifications.filter((classification) => {
      const matchesSearch =
        !keyword ||
        [
          classification.name,
          classification.code,
          classification.description || "",
          classification.categories?.name || "global",
        ]
          .join(" ")
          .toLocaleLowerCase("id-ID")
          .includes(keyword);

      const matchesCategory =
        categoryFilter === "ALL" ||
        (categoryFilter === "GLOBAL"
          ? !classification.category_id
          : String(classification.category_id || "") === categoryFilter);

      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE"
          ? classification.is_active
          : !classification.is_active);

      const matchesReward =
        rewardFilter === "ALL" ||
        (rewardFilter === "ENABLED"
          ? classification.reward_enabled && Number(classification.reward_amount) > 0
          : !classification.reward_enabled || Number(classification.reward_amount) <= 0);

      return matchesSearch && matchesCategory && matchesStatus && matchesReward;
    });
  }, [categoryFilter, classifications, rewardFilter, search, statusFilter]);

  const summary = useMemo(() => {
    return classifications.reduce(
      (result, classification) => {
        const usage = getUsage(classification);
        result.total += 1;
        if (classification.is_active) result.active += 1;
        if (classification.reward_enabled && Number(classification.reward_amount) > 0) {
          result.reward += 1;
        }
        result.products += usage.total;
        result.overrides += usage.enabled + usage.disabled;
        return result;
      },
      { total: 0, active: 0, reward: 0, products: 0, overrides: 0 },
    );
  }, [classifications]);

  const summaryCards: Array<{
    label: string;
    value: number;
    icon: LucideIcon;
  }> = [
    { label: "Total klasifikasi", value: summary.total, icon: Tags },
    { label: "Aktif", value: summary.active, icon: Check },
    { label: "Reward aktif", value: summary.reward, icon: Gift },
    { label: "Produk terhubung", value: summary.products, icon: Layers3 },
    { label: "Produk override", value: summary.overrides, icon: SlidersHorizontal },
  ];

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setPreview(null);
    setFormOpen(true);
  };

  const openEdit = (classification: ProductClassification) => {
    setEditing(classification);
    setForm({
      name: classification.name,
      code: classification.code,
      category_id: classification.category_id
        ? String(classification.category_id)
        : "",
      description: classification.description || "",
      reward_enabled: Boolean(classification.reward_enabled),
      reward_amount: Number(classification.reward_amount || 0),
      is_active: Boolean(classification.is_active),
    });
    setFormError("");
    setPreview(null);
    setFormOpen(true);
  };

  const updateForm = <K extends keyof ClassificationForm>(
    key: K,
    value: ClassificationForm[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
    setPreview(null);
    setFormError("");
  };

  const validateForm = () => {
    if (!form.name.trim()) return "Nama klasifikasi wajib diisi.";
    if (!normalizeCode(form.code || form.name)) return "Kode klasifikasi tidak valid.";
    if (form.reward_enabled && Number(form.reward_amount || 0) <= 0) {
      return "Nominal THR/reward wajib lebih dari 0.";
    }
    return "";
  };

  const handleSave = async () => {
    const validation = validateForm();
    if (validation) {
      setFormError(validation);
      return;
    }

    const payload = {
      name: form.name.trim(),
      code: normalizeCode(form.code || form.name),
      category_id: form.category_id ? Number(form.category_id) : null,
      description: form.description.trim() || null,
      reward_enabled: form.reward_enabled,
      reward_amount: form.reward_enabled ? Number(form.reward_amount || 0) : 0,
      is_active: form.is_active,
    };

    try {
      setSaving(true);
      setFormError("");

      if (editing && !preview) {
        const previewResponse = await api.post(
          `/product-classifications/${editing.id}/preview-update`,
          payload,
        );
        setPreview(previewResponse.data as UpdatePreview);
        return;
      }

      const response = editing
        ? await api.put(`/product-classifications/${editing.id}`, payload)
        : await api.post("/product-classifications", payload);

      const saved = response.data as ProductClassification;
      setClassifications((current) => {
        const remaining = current.filter((item) => item.id !== saved.id);
        return [...remaining, saved].sort((a, b) =>
          a.name.localeCompare(b.name, "id"),
        );
      });
      setFormOpen(false);
      setEditing(null);
      setPreview(null);
      toast.success(
        editing ? "Klasifikasi diperbarui" : "Klasifikasi ditambahkan",
        editing
          ? "Perubahan berlaku untuk transaksi baru. Transaksi lama tetap menggunakan snapshot."
          : `${saved.name} siap digunakan pada produk.`,
      );
      await loadData();
    } catch (error) {
      setFormError(getErrorMessage(error, "Gagal menyimpan klasifikasi."));
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (classification: ProductClassification) => {
    const nextActive = !classification.is_active;
    const accepted = await confirm({
      title: nextActive ? "Aktifkan klasifikasi?" : "Arsipkan klasifikasi?",
      message: nextActive
        ? `${classification.name} akan dapat dipilih kembali pada produk.`
        : "Klasifikasi tidak dapat dipilih untuk produk baru. Produk existing dan transaksi lama tidak berubah.",
      confirmText: nextActive ? "Aktifkan" : "Arsipkan",
      cancelText: "Batal",
      variant: nextActive ? "info" : "warning",
    });

    if (!accepted) return;

    try {
      await api.put(`/product-classifications/${classification.id}`, {
        is_active: nextActive,
      });
      toast.success(
        nextActive ? "Klasifikasi diaktifkan" : "Klasifikasi diarsipkan",
        classification.name,
      );
      await loadData();
    } catch (error) {
      toast.error("Gagal mengubah status", getErrorMessage(error, "Coba lagi."));
    }
  };

  const openProductManager = async (classification: ProductClassification) => {
    setManageClassification(classification);
    setManageOpen(true);
    setProductSearch("");
    setProductScope("CURRENT");
    setProductCategoryFilter("ALL");
    setSelectedProductIds(new Set());
    setBulkTargetId(String(classification.id));
    setBulkRewardMode("INHERIT");
    setBulkRewardAmount(0);

    try {
      setProductsLoading(true);
      const response = await api.get("/product-classifications/product-options", {
        params: { include_inactive: true },
      });
      setProductOptions(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      toast.error("Gagal memuat produk", getErrorMessage(error, "Coba lagi."));
      setProductOptions([]);
    } finally {
      setProductsLoading(false);
    }
  };

  const visibleProducts = useMemo(() => {
    const keyword = productSearch.trim().toLocaleLowerCase("id-ID");
    const currentId = manageClassification?.id || 0;

    return productOptions.filter((product) => {
      const matchesSearch =
        !keyword ||
        [product.name, product.sku, product.categories?.name || ""]
          .join(" ")
          .toLocaleLowerCase("id-ID")
          .includes(keyword);
      const matchesScope =
        productScope === "ALL" ||
        (productScope === "CURRENT"
          ? product.classification_id === currentId
          : productScope === "UNASSIGNED"
            ? !product.classification_id
            : product.classification_id !== currentId);
      const matchesCategory =
        productCategoryFilter === "ALL" ||
        String(product.category_id || "") === productCategoryFilter;
      return matchesSearch && matchesScope && matchesCategory;
    });
  }, [manageClassification?.id, productCategoryFilter, productOptions, productScope, productSearch]);

  const toggleProduct = (id: number) => {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectVisibleProducts = () => {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      visibleProducts.forEach((product) => next.add(product.id));
      return next;
    });
  };

  const handleBulkAssign = async () => {
    if (selectedProductIds.size === 0) {
      toast.warning("Belum ada produk", "Pilih minimal satu produk.");
      return;
    }

    if (bulkRewardMode === "ENABLED" && bulkRewardAmount <= 0) {
      toast.warning("Nominal belum valid", "Isi nominal reward khusus per item.");
      return;
    }

    const target = classifications.find((item) => String(item.id) === bulkTargetId);
    const accepted = await confirm({
      title: `Terapkan ke ${selectedProductIds.size} produk?`,
      message:
        `Klasifikasi: ${target?.name || "Tanpa klasifikasi"}. ` +
        `Aturan reward: ${
          bulkRewardMode === "INHERIT"
            ? "Ikuti klasifikasi"
            : bulkRewardMode === "DISABLED"
              ? "Tidak mendapatkan reward"
              : `Nominal khusus ${formatRupiah(bulkRewardAmount)}`
        }. Transaksi lama tidak berubah.`,
      confirmText: "Terapkan",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!accepted) return;

    try {
      setBulkSaving(true);
      await api.post("/product-classifications/bulk-assign", {
        product_ids: Array.from(selectedProductIds),
        classification_id: bulkTargetId ? Number(bulkTargetId) : null,
        reward_mode: bulkRewardMode,
        reward_amount_override:
          bulkRewardMode === "ENABLED" ? bulkRewardAmount : null,
      });

      toast.success(
        "Produk berhasil diperbarui",
        `${selectedProductIds.size} produk sudah menggunakan aturan baru.`,
      );
      setSelectedProductIds(new Set());
      const response = await api.get("/product-classifications/product-options", {
        params: { include_inactive: true },
      });
      setProductOptions(Array.isArray(response.data) ? response.data : []);
      await loadData();
    } catch (error) {
      toast.error("Gagal memperbarui produk", getErrorMessage(error, "Coba lagi."));
    } finally {
      setBulkSaving(false);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setCategoryFilter("ALL");
    setStatusFilter("ACTIVE");
    setRewardFilter("ALL");
  };

  return (
    <div className="studio-inventory live-inventory-page bqfi-controls bqfi-classification min-h-full bg-[rgb(var(--btp-page))] px-4 py-5 text-[rgb(var(--btp-text))] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1540px] space-y-5">
        <StudioInventoryNav />
        <section className="bqfi-hero relative overflow-hidden rounded-[30px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.97)] shadow-[0_24px_70px_rgba(0,0,0,0.08)]">
          <div className="flex flex-col gap-5 px-5 py-6 lg:flex-row lg:items-center lg:justify-between lg:px-7">
            <div className="flex min-w-0 items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))] shadow-[0_12px_28px_rgb(var(--btp-primary)/0.14)]">
                <Tags className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="mt-2 text-2xl font-black tracking-[-0.035em] sm:text-[32px]">Klasifikasi & Reward</h1>
                <p className="mt-2 max-w-3xl text-sm font-medium leading-6 text-[rgb(var(--btp-text-muted))]">
                  Kelola klasifikasi produk dan THR/reward dari satu tempat. Produk dapat mengikuti aturan klasifikasi atau memakai pengecualian khusus.
                </p>
                <p className="mt-2 text-xs">Perubahan reward berlaku untuk transaksi baru; histori lama tetap dipertahankan.</p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <button type="button" onClick={() => void loadData()} disabled={loading} className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))] disabled:cursor-wait disabled:opacity-60">
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                Muat Ulang
              </button>
              <button type="button" onClick={openCreate} className="studio-inventory-primary inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-white shadow-[0_12px_28px_rgb(var(--btp-primary)/0.25)] transition hover:-translate-y-0.5 hover:brightness-110">
                <Plus className="h-4 w-4" />
                Tambah Klasifikasi
              </button>
            </div>
          </div>

          <div className="bqfi-overview live-classification-stats grid border-t border-[rgb(var(--btp-border))] sm:grid-cols-2 xl:grid-cols-5">
            {summaryCards.map(({ label, value, icon: Icon }, index) => (
              <div key={label} className={`flex items-center gap-3 px-5 py-4 lg:px-6 ${index > 0 ? "border-t border-[rgb(var(--btp-border))] sm:border-l sm:border-t-0" : ""}`}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]"><Icon className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <span className="block text-xl font-black tracking-[-0.035em]">{value}</span>
                  <span className="block truncate text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">{label}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bqfi-filters rounded-[24px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.97)] p-4 shadow-[0_18px_48px_rgba(0,0,0,0.06)] sm:p-5">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-black">Daftar klasifikasi</h2>
              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">Menampilkan {filteredClassifications.length} dari {classifications.length} klasifikasi</p>
            </div>
            {(search.trim() || categoryFilter !== "ALL" || statusFilter !== "ACTIVE" || rewardFilter !== "ALL") && (
              <span className="self-start rounded-full bg-[rgb(var(--btp-primary-soft))] px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-[rgb(var(--btp-primary))] sm:self-auto">Filter aktif</span>
            )}
          </div>
          <div className="bqfi-filter-row live-classification-filters grid gap-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3 lg:grid-cols-[minmax(240px,1.4fr)_minmax(180px,0.8fr)_minmax(150px,0.65fr)_minmax(160px,0.7fr)_auto]">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama, kode, kategori..."
                className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] pl-10 pr-3 text-sm font-semibold outline-none transition focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary)/0.12)]"
              />
            </label>
            <SearchableSelect
              value={categoryFilter}
              onChange={(value) => setCategoryFilter(String(value))}
              options={categoryFilterOptions}
              placeholder="Semua kategori"
              ariaLabel="Filter kategori klasifikasi"
            />
            <SearchableSelect
              value={statusFilter}
              onChange={(value) => setStatusFilter(String(value))}
              searchable={false}
              options={[
                { value: "ALL", label: "Semua status" },
                { value: "ACTIVE", label: "Aktif" },
                { value: "ARCHIVED", label: "Diarsipkan" },
              ]}
              ariaLabel="Filter status klasifikasi"
            />
            <SearchableSelect
              value={rewardFilter}
              onChange={(value) => setRewardFilter(String(value))}
              searchable={false}
              options={[
                { value: "ALL", label: "Semua reward" },
                { value: "ENABLED", label: "Reward aktif" },
                { value: "DISABLED", label: "Tanpa reward" },
              ]}
              ariaLabel="Filter reward klasifikasi"
            />
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
            >
              <X className="h-4 w-4" />
              Reset
            </button>
          </div>
        </section>

        {loading ? (
          <div className="rounded-[24px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-10 text-center text-sm font-bold text-[rgb(var(--btp-text-muted))]">
            Memuat klasifikasi...
          </div>
        ) : loadError ? (
          <div className="rounded-[24px] border border-rose-400/25 bg-rose-500/[0.06] p-6 text-sm font-bold text-rose-300">
            {loadError}
          </div>
        ) : filteredClassifications.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-10 text-center">
            <Tags className="mx-auto h-8 w-8 text-[rgb(var(--btp-text-soft))]" />
            <p className="mt-3 text-sm font-black">Klasifikasi tidak ditemukan</p>
            <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
              Ubah filter atau tambahkan klasifikasi baru.
            </p>
          </div>
        ) : (
          <div className="live-classification-grid">
            {filteredClassifications.map((classification) => {
              const usage = getUsage(classification);
              const rewardActive =
                classification.reward_enabled && Number(classification.reward_amount) > 0;

              return (
                <article
                  key={classification.id}
                  className={`group relative overflow-hidden rounded-[24px] border bg-[rgb(var(--btp-surface)/0.97)] p-5 shadow-[0_18px_45px_rgba(0,0,0,0.055)] transition duration-200 hover:-translate-y-0.5 hover:border-[rgb(var(--btp-primary-border))] hover:shadow-[0_22px_58px_rgba(0,0,0,0.09)] ${
                    classification.is_active
                      ? "border-[rgb(var(--btp-border))]"
                      : "border-slate-500/20 opacity-75"
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-lg font-black tracking-[-0.025em]">
                          {classification.name}
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.1em] ${
                            classification.is_active
                              ? "bg-emerald-500/10 text-emerald-400"
                              : "bg-slate-500/10 text-slate-400"
                          }`}
                        >
                          {classification.is_active ? "Aktif" : "Diarsipkan"}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                        {classification.code}
                      </p>
                      <p className="mt-2 line-clamp-2 text-xs font-medium leading-5 text-[rgb(var(--btp-text-muted))]">
                        {classification.description || "Belum ada deskripsi klasifikasi."}
                      </p>
                    </div>

                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(classification)}
                        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] px-3 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:border-[rgb(var(--btp-primary-border))] hover:text-[rgb(var(--btp-primary))]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleArchive(classification)}
                        className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] px-3 text-[10px] font-black text-[rgb(var(--btp-text-muted))] transition hover:border-amber-400/30 hover:text-amber-400"
                      >
                        {classification.is_active ? "Arsipkan" : "Aktifkan"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.5)] p-3.5">
                      <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                        Kategori
                      </p>
                      <p className="mt-2 truncate text-xs font-black">
                        {classification.categories?.name || "Global"}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.5)] p-3.5">
                      <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                        THR / Reward
                      </p>
                      <p className={`mt-2 text-xs font-black ${rewardActive ? "text-amber-400" : "text-[rgb(var(--btp-text-muted))]"}`}>
                        {rewardActive ? `${formatRupiah(classification.reward_amount)} / item` : "Nonaktif"}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.5)] p-3.5">
                      <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">
                        Produk
                      </p>
                      <p className="mt-2 text-xs font-black">{usage.total} terhubung</p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 text-[10px] font-bold text-[rgb(var(--btp-text-muted))]">
                    <span className="rounded-full bg-[rgb(var(--btp-primary-soft))] px-2.5 py-1 text-[rgb(var(--btp-primary))]">
                      {usage.inherit} mengikuti klasifikasi
                    </span>
                    <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-amber-400">
                      {usage.enabled} nominal khusus
                    </span>
                    <span className="rounded-full bg-slate-500/10 px-2.5 py-1 text-slate-400">
                      {usage.disabled} reward dimatikan
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openProductManager(classification)}
                    className="mt-5 flex w-full cursor-pointer items-center justify-between rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.4)] px-4 py-3 text-left transition hover:border-[rgb(var(--btp-primary-border))] hover:bg-[rgb(var(--btp-primary-soft))]"
                  >
                    <span className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary-soft))] text-[rgb(var(--btp-primary))]">
                        <Users className="h-4 w-4" />
                      </span>
                      <span>
                        <span className="block text-xs font-black">Kelola produk klasifikasi</span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                          Cari, pilih banyak, pindahkan, atau ubah aturan reward.
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-[rgb(var(--btp-text-soft))]" />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {formOpen && (
        <div className="forma-dialog-backdrop live-classification-drawer fixed inset-0 z-[20000] flex items-center justify-center bg-black/72 p-3 backdrop-blur-md sm:p-5">
          <div className="studio-classification-editor max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-[28px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-[0_30px_100px_rgba(0,0,0,0.45)]">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.99)] px-5 py-4 backdrop-blur">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]">
                  {editing ? "Edit klasifikasi" : "Klasifikasi baru"}
                </p>
                <h2 className="mt-1 text-lg font-black">
                  {editing?.name || "Tambahkan klasifikasi produk"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup editor klasifikasi"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))] hover:text-[rgb(var(--btp-text))]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-5 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                    Nama klasifikasi
                  </span>
                  <input
                    value={form.name}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      setForm((current) => ({
                        ...current,
                        name: nextName,
                        code:
                          editing || current.code
                            ? current.code
                            : normalizeCode(nextName),
                      }));
                      setPreview(null);
                    }}
                    placeholder="Contoh: Satelit / Submersible"
                    className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-sm font-semibold outline-none focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary)/0.12)]"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                    Kode internal
                  </span>
                  <input
                    value={form.code}
                    onChange={(event) => updateForm("code", normalizeCode(event.target.value))}
                    placeholder="SATELIT"
                    className="h-11 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-sm font-semibold uppercase outline-none focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary)/0.12)]"
                  />
                </label>
              </div>

              <div>
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                  Kategori terkait
                </span>
                <SearchableSelect
                  value={form.category_id}
                  onChange={(value) => updateForm("category_id", String(value))}
                  options={categoryOptions}
                  clearable
                  placeholder="Berlaku global"
                  ariaLabel="Kategori klasifikasi"
                />
                <p className="mt-2 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                  Pilih global agar klasifikasi dapat digunakan lintas kategori.
                </p>
              </div>

              <label className="block">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-muted))]">
                  Deskripsi
                </span>
                <textarea
                  value={form.description}
                  onChange={(event) => updateForm("description", event.target.value)}
                  rows={3}
                  placeholder="Keterangan singkat agar klasifikasi mudah dipahami user."
                  className="w-full resize-none rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 py-3 text-sm font-semibold outline-none focus:border-[rgb(var(--btp-primary-border))] focus:ring-2 focus:ring-[rgb(var(--btp-primary)/0.12)]"
                />
              </label>

              <div className="rounded-2xl border border-amber-400/15 bg-amber-500/[0.045] p-4">
                <label className="flex cursor-pointer items-start justify-between gap-4">
                  <span>
                    <span className="block text-sm font-black">Aktifkan THR / Reward default</span>
                    <span className="mt-1 block text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                      Produk dengan mode “Ikuti klasifikasi” akan memakai nominal ini pada transaksi baru.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={form.reward_enabled}
                    onChange={(event) => updateForm("reward_enabled", event.target.checked)}
                    className="mt-0.5 h-5 w-5 cursor-pointer accent-[rgb(var(--btp-primary))]"
                  />
                </label>

                {form.reward_enabled && (
                  <label className="mt-4 block">
                    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.1em] text-amber-400">
                      Nominal per item
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={form.reward_amount || ""}
                      onChange={(event) =>
                        updateForm("reward_amount", Math.max(Number(event.target.value || 0), 0))
                      }
                      placeholder="20000"
                      className="h-11 w-full rounded-xl border border-amber-400/20 bg-[rgb(var(--btp-surface-2))] px-3 text-sm font-black outline-none focus:border-amber-400/50 focus:ring-2 focus:ring-amber-400/10"
                    />
                    <p className="mt-2 text-xs font-black text-amber-300">
                      {formatRupiah(form.reward_amount)} / item
                    </p>
                  </label>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-4">
                <span>
                  <span className="block text-sm font-black">Status klasifikasi aktif</span>
                  <span className="mt-1 block text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                    Nonaktifkan untuk mengarsipkan tanpa menghapus histori.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(event) => updateForm("is_active", event.target.checked)}
                  className="h-5 w-5 cursor-pointer accent-[rgb(var(--btp-primary))]"
                />
              </label>

              {preview && (
                <div className="rounded-2xl border border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                    Preview dampak
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.6)] p-3">
                      <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Reward</p>
                      <p className="mt-2 text-xs font-black">
                        {preview.before.reward_enabled
                          ? formatRupiah(preview.before.reward_amount)
                          : "Nonaktif"}
                        <span className="mx-2 text-[rgb(var(--btp-text-soft))]">→</span>
                        {preview.after.reward_enabled
                          ? formatRupiah(preview.after.reward_amount)
                          : "Nonaktif"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.6)] p-3">
                      <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Produk terdampak</p>
                      <p className="mt-2 text-xs font-black">
                        {preview.impact.products_affected_by_reward_change} produk mengikuti klasifikasi
                      </p>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-1.5 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                    {preview.notes.map((note) => (
                      <li key={note}>• {note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {formError && (
                <p className="rounded-xl border border-rose-400/20 bg-rose-500/[0.06] px-3 py-2.5 text-xs font-bold text-rose-300">
                  {formError}
                </p>
              )}
            </div>

            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.96)] px-5 py-4 backdrop-blur sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="h-10 cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] px-5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving
                  ? "Memproses..."
                  : editing && !preview
                    ? "Preview Perubahan"
                    : editing
                      ? "Konfirmasi & Simpan"
                      : "Simpan Klasifikasi"}
              </button>
            </div>
          </div>
        </div>
      )}

      {manageOpen && manageClassification && (
        <div className="forma-dialog-backdrop fixed inset-0 z-[20000] flex items-center justify-center bg-black/72 p-2 backdrop-blur-md sm:p-5">
          <div className="studio-classification-manager flex h-[min(920px,95vh)] w-full max-w-[1380px] flex-col overflow-hidden rounded-[28px] border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-[0_32px_110px_rgba(0,0,0,0.48)]">
            <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface)/0.99)] px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[rgb(var(--btp-primary))]">
                  Bulk assignment
                </p>
                <h2 className="mt-1 truncate text-lg font-black">
                  Kelola Produk · {manageClassification.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setManageOpen(false)}
                aria-label="Tutup pengelolaan produk"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[rgb(var(--btp-border))] text-[rgb(var(--btp-text-muted))]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="studio-classification-manager-layout grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_370px]">
              <div className="flex min-h-0 flex-col border-b border-[rgb(var(--btp-border))] lg:border-b-0 lg:border-r">
                <div className="space-y-3 border-b border-[rgb(var(--btp-border))] p-4 sm:p-5">
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                    <input
                      value={productSearch}
                      onChange={(event) => setProductSearch(event.target.value)}
                      placeholder="Cari nama produk, SKU, kategori..."
                      className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] pl-10 pr-3 text-xs font-semibold outline-none focus:border-[rgb(var(--btp-primary-border))]"
                    />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <SearchableSelect
                      value={productScope}
                      onChange={(value) => setProductScope(String(value))}
                      searchable={false}
                      options={[
                        { value: "CURRENT", label: "Klasifikasi ini" },
                        { value: "UNASSIGNED", label: "Belum diklasifikasikan" },
                        { value: "OTHER", label: "Klasifikasi lain" },
                        { value: "ALL", label: "Semua produk" },
                      ]}
                      ariaLabel="Cakupan produk"
                    />
                    <SearchableSelect
                      value={productCategoryFilter}
                      onChange={(value) => setProductCategoryFilter(String(value))}
                      options={[
                        { value: "ALL", label: "Semua kategori" },
                        ...categories.map((category) => ({
                          value: String(category.id),
                          label: category.name,
                        })),
                      ]}
                      ariaLabel="Filter kategori produk"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-[rgb(var(--btp-text-muted))]">
                    <span>{visibleProducts.length} produk tampil · {selectedProductIds.size} dipilih</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={selectVisibleProducts}
                        className="cursor-pointer text-[rgb(var(--btp-primary))] hover:underline"
                      >
                        Pilih semua tampil
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedProductIds(new Set())}
                        className="cursor-pointer text-[rgb(var(--btp-text-muted))] hover:underline"
                      >
                        Bersihkan
                      </button>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
                  {productsLoading ? (
                    <p className="py-10 text-center text-xs font-bold text-[rgb(var(--btp-text-muted))]">Memuat produk...</p>
                  ) : visibleProducts.length === 0 ? (
                    <p className="py-10 text-center text-xs font-bold text-[rgb(var(--btp-text-muted))]">Produk tidak ditemukan.</p>
                  ) : (
                    <div className="space-y-2">
                      {visibleProducts.map((product) => {
                        const selected = selectedProductIds.has(product.id);
                        return (
                          <button
                            key={product.id}
                            type="button"
                            onClick={() => toggleProduct(product.id)}
                            className={`flex w-full cursor-pointer items-start gap-3 rounded-2xl border p-3 text-left transition ${
                              selected
                                ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                                : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.4)] hover:border-[rgb(var(--btp-primary-border))]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                selected
                                  ? "border-[rgb(var(--btp-primary))] bg-[rgb(var(--btp-primary))] text-white"
                                  : "border-[rgb(var(--btp-border))]"
                              }`}
                            >
                              {selected && <Check className="h-3.5 w-3.5" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-black">{product.name}</span>
                              <span className="mt-1 block truncate text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                                {product.sku} · {product.categories?.name || "Tanpa kategori"}
                              </span>
                              <span className="mt-1 flex flex-wrap gap-1.5 text-[9px] font-bold">
                                <span className="rounded-full bg-[rgb(var(--btp-primary-soft))] px-2 py-0.5 text-[rgb(var(--btp-primary))]">
                                  {product.product_classification?.name || "Belum diklasifikasikan"}
                                </span>
                                <span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-slate-400">
                                  {product.reward_mode === "ENABLED"
                                    ? `Khusus ${formatRupiah(product.reward_amount_override)}`
                                    : product.reward_mode === "DISABLED"
                                      ? "Reward mati"
                                      : "Ikuti klasifikasi"}
                                </span>
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <aside className="overflow-y-auto p-4 sm:p-5">
                <div className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-primary))]">
                    Terapkan ke produk terpilih
                  </p>
                  <p className="mt-2 text-xs font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                    Satu tindakan akan mengubah klasifikasi dan aturan reward produk yang dipilih. Transaksi lama tidak berubah.
                  </p>

                  <div className="mt-4 space-y-4">
                    <div>
                      <p className="mb-2 text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Klasifikasi tujuan</p>
                      <SearchableSelect
                        value={bulkTargetId}
                        onChange={(value) => setBulkTargetId(String(value))}
                        options={classificationOptions}
                        clearable
                        placeholder="Tanpa klasifikasi"
                        ariaLabel="Klasifikasi tujuan bulk"
                      />
                    </div>

                    <div>
                      <p className="mb-2 text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Aturan reward produk</p>
                      <SearchableSelect
                        value={bulkRewardMode}
                        onChange={(value) =>
                          setBulkRewardMode(
                            String(value) as "INHERIT" | "ENABLED" | "DISABLED",
                          )
                        }
                        searchable={false}
                        options={[
                          {
                            value: "INHERIT",
                            label: "Ikuti klasifikasi",
                            description: "Gunakan reward default klasifikasi",
                          },
                          {
                            value: "ENABLED",
                            label: "Nominal khusus produk",
                            description: "Gunakan nominal yang sama untuk semua produk terpilih",
                          },
                          {
                            value: "DISABLED",
                            label: "Tidak mendapatkan reward",
                            description: "Matikan reward pada produk terpilih",
                          },
                        ]}
                        ariaLabel="Aturan reward bulk"
                      />
                    </div>

                    {bulkRewardMode === "ENABLED" && (
                      <label className="block">
                        <span className="mb-2 block text-[9px] font-black uppercase tracking-[0.1em] text-[rgb(var(--btp-text-soft))]">Nominal khusus per item</span>
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={bulkRewardAmount || ""}
                          onChange={(event) => setBulkRewardAmount(Math.max(Number(event.target.value || 0), 0))}
                          className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] px-3 text-xs font-black outline-none focus:border-[rgb(var(--btp-primary-border))]"
                        />
                        <p className="mt-2 text-[10px] font-black text-amber-400">{formatRupiah(bulkRewardAmount)} / item</p>
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleBulkAssign()}
                      disabled={bulkSaving || selectedProductIds.size === 0}
                      className="h-11 w-full cursor-pointer rounded-xl bg-[rgb(var(--btp-primary))] px-4 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {bulkSaving
                        ? "Memperbarui..."
                        : `Terapkan ke ${selectedProductIds.size} Produk`}
                    </button>
                  </div>
                </div>

                <div className="mt-4 rounded-2xl border border-amber-400/15 bg-amber-500/[0.04] p-4 text-[10px] font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                  <p className="font-black text-amber-400">Catatan keamanan</p>
                  <p className="mt-2">• Produk kategori berbeda tidak dapat dimasukkan ke klasifikasi yang dibatasi kategori.</p>
                  <p>• Perubahan reward hanya berlaku pada transaksi berikutnya.</p>
                  <p>• Snapshot reward transaksi lama tetap dipertahankan.</p>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
