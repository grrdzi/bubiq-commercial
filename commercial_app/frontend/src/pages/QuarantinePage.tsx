import "./studio-sales.css";
import StudioTransactionNav from "../components/StudioTransactionNav";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import axios from "axios";
import {
  ClipboardCheck,
  History,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Truck,
  Warehouse,
  X,
} from "lucide-react";

import api from "../api/api";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./quarantine-legacy-focus.css";

type Supplier = {
  id: number;
  supplier_name: string;
  phone?: string | null;
};

type Product = {
  id: number;
  name: string;
  sku?: string | null;
  stock?: number | string | null;
  cost_price?: number | string | null;
  base_unit?: string | null;
  stock_display_unit?: string | null;
  item_type?: string | null;
  track_stock?: boolean | null;
  is_active?: boolean | null;
};

type QuarantineMovement = {
  id: number;
  movement_type: string;
  qty: number | string;
  from_status?: string | null;
  to_status?: string | null;
  notes?: string | null;
  created_at?: string | null;
};

type SupplierReturnLink = {
  id: number;
  qty: number | string;
  supplier_return_batches?: Array<{
    id: number;
    total_cost?: number | string | null;
  }>;
  supplier_returns?: {
    id: number;
    return_number?: string | null;
    status?: string | null;
    resolution_type?: string | null;
    suppliers?: Supplier | null;
  } | null;
};

type QuarantineItem = {
  id: number;
  product_id: number;
  supplier_id?: number | null;
  source_type: string;
  source_id?: number | null;
  source_invoice_snapshot?: string | null;
  customer_name_snapshot?: string | null;
  product_name_snapshot: string;
  unit_name_snapshot?: string | null;
  source_qty: number | string;
  qty: number | string;
  remaining_qty: number | string;
  in_store_qty?: number | string;
  pending_supplier_qty?: number | string;
  active_qty?: number | string;
  reason_code: string;
  reason_note?: string | null;
  condition_code: string;
  customer_complaint?: string | null;
  location_note?: string | null;
  physical_location?: string | null;
  entry_mode?: string | null;
  stock_treatment?: string | null;
  source_reference_status?: string | null;
  supplier_sent_at?: string | null;
  external_return_reference?: string | null;
  proposed_return_value?: number | string | null;
  status: string;
  cost_price_snapshot: number | string;
  total_cost_snapshot: number | string;
  active_cost?: number | string;
  inspection_note?: string | null;
  inspected_at?: string | null;
  created_at?: string | null;
  products?: {
    name?: string | null;
    sku?: string | null;
    base_unit?: string | null;
    stock?: number | string | null;
  } | null;
  suppliers?: Supplier | null;
  movements?: QuarantineMovement[];
  supplier_return_items?: SupplierReturnLink[];
};

type QuarantineResponse = {
  items: QuarantineItem[];
  summary: {
    total_items: number;
    active_items: number;
    total_qty: number;
    total_cost: number;
    in_store_items?: number;
    at_supplier_items?: number;
    resolved_items?: number;
  };
};

type LegacyExchangeCandidate = {
  candidate_type: "EXCHANGE";
  id: number;
  exchange_id: number;
  exchange_number?: string | null;
  exchange_date?: string | null;
  sale_id?: number | null;
  invoice_number?: string | null;
  customer_id?: number | null;
  customer_name?: string | null;
  product_id: number;
  product_name: string;
  sku?: string | null;
  unit_name?: string | null;
  qty: number;
  cost_price: number;
  total_cost: number;
  current_sellable_stock: number;
  historical_batch_qty: number;
  purchase_reference_available: boolean;
};

type ActionMode = "INSPECT" | "RELEASE" | "SUPPLIER_RETURN" | "WRITE_OFF";

type ActionState = {
  mode: ActionMode;
  item: QuarantineItem;
  qty: string;
  notes: string;
  inspectionResult: "SALEABLE" | "NEEDS_REPAIR" | "SUPPLIER_RETURN";
  supplierId: string;
};

type BulkReturnLineState = {
  selected: boolean;
  qty: string;
  reason: string;
};


type ManualForm = {
  productId: string;
  qty: string;
  physicalLocation: "IN_STORE" | "AT_SUPPLIER";
  stockTreatment: "MOVE_FROM_SELLABLE" | "NO_STOCK_CHANGE";
  conditionCode: "UNINSPECTED" | "NEEDS_REPAIR" | "UNSELLABLE";
  complaint: string;
  reasonNote: string;
  locationNote: string;
  supplierId: string;
  costPrice: string;
  sourceInvoice: string;
  customerName: string;
  supplierSentAt: string;
  externalReference: string;
  proposedReturnValue: string;
};

type ImportForm = {
  candidateId: string;
  stockTreatment:
    | "MOVE_FROM_SELLABLE"
    | "NO_STOCK_CHANGE"
    | "ITEM_NOT_PRESENT";
  physicalLocation: "IN_STORE" | "AT_SUPPLIER" | "RESOLVED";
  complaint: string;
  locationNote: string;
  supplierId: string;
  supplierSentAt: string;
  externalReference: string;
};

const EMPTY_SUMMARY: QuarantineResponse["summary"] = {
  total_items: 0,
  active_items: 0,
  total_qty: 0,
  total_cost: 0,
  in_store_items: 0,
  at_supplier_items: 0,
  resolved_items: 0,
};

function todayInput() {
  const date = new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function emptyManualForm(): ManualForm {
  return {
    productId: "",
    qty: "1",
    physicalLocation: "IN_STORE",
    stockTreatment: "NO_STOCK_CHANGE",
    conditionCode: "UNINSPECTED",
    complaint: "",
    reasonNote: "",
    locationNote: "",
    supplierId: "",
    costPrice: "",
    sourceInvoice: "",
    customerName: "",
    supplierSentAt: todayInput(),
    externalReference: "",
    proposedReturnValue: "",
  };
}

function emptyImportForm(): ImportForm {
  return {
    candidateId: "",
    stockTreatment: "NO_STOCK_CHANGE",
    physicalLocation: "IN_STORE",
    complaint: "",
    locationNote: "",
    supplierId: "",
    supplierSentAt: todayInput(),
    externalReference: "",
  };
}

function numberValue(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatQty(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(numberValue(value));
}

function formatRupiah(value: unknown) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(numberValue(value));
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function apiMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || "Permintaan gagal diproses";
  }
  return error instanceof Error ? error.message : "Permintaan gagal diproses";
}

function labelize(value?: string | null) {
  return String(value || "-")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusClass(status: string) {
  if (
    [
      "READY_FOR_RESALE",
      "RELEASED_TO_STOCK",
      "REPLACED_BY_SUPPLIER",
      "CREDITED_BY_SUPPLIER",
    ].includes(status)
  ) {
    return "border-emerald-400/25 bg-emerald-500/10 text-emerald-300";
  }
  if (["WRITTEN_OFF", "HISTORICAL_NOT_PRESENT"].includes(status)) {
    return "border-rose-400/25 bg-rose-500/10 text-rose-300";
  }
  if (status.includes("SUPPLIER")) {
    return "border-violet-400/25 bg-violet-500/10 text-violet-300";
  }
  if (status === "NEEDS_REPAIR") {
    return "border-sky-400/25 bg-sky-500/10 text-sky-300";
  }
  return "border-amber-400/25 bg-amber-500/10 text-amber-300";
}

function locationLabel(value?: string | null) {
  if (value === "IN_STORE") return "Ada di toko";
  if (value === "AT_SUPPLIER") return "Di supplier";
  if (value === "MIXED") return "Sebagian toko / supplier";
  if (value === "RESOLVED") return "Selesai";
  return labelize(value || "IN_STORE");
}

function defaultAction(item: QuarantineItem, mode: ActionMode): ActionState {
  return {
    mode,
    item,
    qty: String(numberValue(item.remaining_qty)),
    notes: "",
    inspectionResult: "SALEABLE",
    supplierId: String(item.supplier_id || ""),
  };
}

function ChoiceButton({
  active,
  title,
  description,
  onClick,
  danger = false,
}: {
  active: boolean;
  title: string;
  description: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer rounded-2xl border p-3 text-left transition ${
        active
          ? danger
            ? "border-rose-400/40 bg-rose-500/10"
            : "border-amber-400/40 bg-amber-500/10"
          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.4)] hover:bg-[rgb(var(--btp-surface-2))]"
      }`}
    >
      <p
        className={`text-xs font-black ${
          active
            ? danger
              ? "text-rose-300"
              : "text-amber-300"
            : "text-[rgb(var(--btp-text))]"
        }`}
      >
        {title}
      </p>
      <p className="mt-1 text-[10px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
        {description}
      </p>
    </button>
  );
}

export default function QuarantinePage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [items, setItems] = useState<QuarantineItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [summary, setSummary] =
    useState<QuarantineResponse["summary"]>(EMPTY_SUMMARY);
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [locationFilter, setLocationFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [action, setAction] = useState<ActionState | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [bulkReturnOpen, setBulkReturnOpen] = useState(false);
  const [bulkSupplierId, setBulkSupplierId] = useState("");
  const [bulkReturnNotes, setBulkReturnNotes] = useState("");
  const [bulkReturnLines, setBulkReturnLines] = useState<
    Record<number, BulkReturnLineState>
  >({});

  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState<ManualForm>(emptyManualForm);

  const [importOpen, setImportOpen] = useState(false);
  const [importSearch, setImportSearch] = useState("");
  const [importLoading, setImportLoading] = useState(false);
  const [candidates, setCandidates] = useState<LegacyExchangeCandidate[]>([]);
  const [importForm, setImportForm] = useState<ImportForm>(emptyImportForm);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [quarantineResponse, supplierResponse, productResponse] =
        await Promise.all([
          api.get<QuarantineResponse>("/quarantine", {
            params: {
              status: statusFilter,
              location: locationFilter,
              search: search.trim() || undefined,
            },
          }),
          api.get<Supplier[]>("/suppliers"),
          api.get<Product[]>("/products"),
        ]);

      setItems(
        Array.isArray(quarantineResponse.data?.items)
          ? quarantineResponse.data.items
          : [],
      );
      setSummary(quarantineResponse.data?.summary || EMPTY_SUMMARY);
      setSuppliers(
        Array.isArray(supplierResponse.data) ? supplierResponse.data : [],
      );
      setProducts(
        Array.isArray(productResponse.data) ? productResponse.data : [],
      );
    } catch (error) {
      toast.error("Gagal memuat stok karantina", apiMessage(error));
    } finally {
      setLoading(false);
    }
  }, [locationFilter, search, statusFilter, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(), 180);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const loadCandidates = useCallback(async () => {
    try {
      setImportLoading(true);
      const response = await api.get<{ candidates: LegacyExchangeCandidate[] }>(
        "/quarantine/legacy-exchange-candidates",
        { params: { search: importSearch.trim() || undefined } },
      );
      setCandidates(
        Array.isArray(response.data?.candidates)
          ? response.data.candidates
          : [],
      );
    } catch (error) {
      toast.error("Riwayat exchange gagal dimuat", apiMessage(error));
    } finally {
      setImportLoading(false);
    }
  }, [importSearch, toast]);

  useEffect(() => {
    if (!importOpen) return;
    const timer = window.setTimeout(() => void loadCandidates(), 200);
    return () => window.clearTimeout(timer);
  }, [importOpen, loadCandidates]);

  const productOptions = useMemo<SearchableSelectOption[]>(
    () =>
      products
        .filter(
          (product) =>
            product.is_active !== false &&
            String(product.item_type || "STOCK").toUpperCase() !== "SERVICE" &&
            product.track_stock !== false,
        )
        .sort((a, b) => a.name.localeCompare(b.name, "id-ID"))
        .map((product) => ({
          value: product.id,
          label: product.name,
          description: `${product.sku || "Tanpa SKU"} · Stok ${formatQty(product.stock)} ${product.stock_display_unit || product.base_unit || "unit"}`,
          searchText: `${product.name} ${product.sku || ""}`,
        })),
    [products],
  );

  const supplierOptions = useMemo<SearchableSelectOption[]>(
    () =>
      suppliers.map((supplier) => ({
        value: supplier.id,
        label: supplier.supplier_name,
        description: supplier.phone || "Supplier",
        searchText: `${supplier.supplier_name} ${supplier.phone || ""}`,
      })),
    [suppliers],
  );

  const selectedManualProduct = useMemo(
    () =>
      products.find(
        (product) => product.id === Number(manualForm.productId || 0),
      ) || null,
    [manualForm.productId, products],
  );

  const selectedCandidate = useMemo(
    () =>
      candidates.find(
        (candidate) => candidate.id === Number(importForm.candidateId || 0),
      ) || null,
    [candidates, importForm.candidateId],
  );


  const hasPendingSupplierReturn = useCallback(
    (item: QuarantineItem) =>
      Boolean(
        item.supplier_return_items?.some(
          (link) =>
            String(link.supplier_returns?.status || "").toUpperCase() ===
            "PENDING",
        ),
      ),
    [],
  );

  const bulkEligibleItems = useMemo(() => {
    const supplierId = Number(bulkSupplierId || 0);
    return items.filter((item) => {
      if (numberValue(item.remaining_qty) <= 0) return false;
      if (hasPendingSupplierReturn(item)) return false;
      const itemSupplierId = Number(item.supplier_id || 0);
      if (supplierId > 0 && itemSupplierId > 0 && itemSupplierId !== supplierId) {
        return false;
      }
      return true;
    });
  }, [bulkSupplierId, hasPendingSupplierReturn, items]);

  const openBulkSupplierReturn = () => {
    const initial: Record<number, BulkReturnLineState> = {};
    for (const item of items) {
      if (numberValue(item.remaining_qty) <= 0 || hasPendingSupplierReturn(item)) {
        continue;
      }
      initial[item.id] = {
        selected: false,
        qty: String(numberValue(item.remaining_qty)),
        reason:
          item.customer_complaint || item.reason_note || "Barang bermasalah",
      };
    }
    setBulkSupplierId("");
    setBulkReturnNotes("");
    setBulkReturnLines(initial);
    setBulkReturnOpen(true);
  };

  const submitBulkSupplierReturn = async () => {
    const supplierId = Number(bulkSupplierId || 0);
    if (!supplierId) {
      toast.warning("Supplier wajib dipilih", "Pilih supplier tujuan retur.");
      return;
    }

    const selected = bulkEligibleItems
      .filter((item) => bulkReturnLines[item.id]?.selected)
      .map((item) => ({
        item,
        line: bulkReturnLines[item.id],
      }));

    if (selected.length === 0) {
      toast.warning(
        "Belum ada item dipilih",
        "Centang minimal satu item karantina untuk diretur.",
      );
      return;
    }

    for (const { item, line } of selected) {
      const qty = numberValue(line?.qty);
      if (qty <= 0 || qty > numberValue(item.remaining_qty) + 0.0001) {
        toast.warning(
          "Qty tidak valid",
          `${item.product_name_snapshot}: maksimal ${formatQty(item.remaining_qty)}.`,
        );
        return;
      }
      if (!String(line?.reason || "").trim()) {
        toast.warning(
          "Alasan retur wajib diisi",
          `Isi alasan untuk ${item.product_name_snapshot}.`,
        );
        return;
      }
    }

    const supplier = suppliers.find((row) => row.id === supplierId);
    const confirmed = await confirm({
      title: "Buat satu retur supplier gabungan?",
      message: `${selected.length} item akan masuk ke 1 transaksi retur untuk ${supplier?.supplier_name || "supplier yang dipilih"}.`,
      confirmText: "Buat Retur",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      const response = await api.post("/quarantine/bulk-supplier-return", {
        supplier_id: supplierId,
        notes: bulkReturnNotes.trim() || null,
        items: selected.map(({ item, line }) => ({
          quarantine_item_id: item.id,
          qty: numberValue(line.qty),
          reason: line.reason.trim(),
        })),
      });

      toast.success(
        "Retur supplier gabungan dibuat",
        `${response.data?.return_number || "Retur supplier"} · ${selected.length} item dalam 1 transaksi.`,
      );
      setBulkReturnOpen(false);
      await loadData();
    } catch (error) {
      toast.error("Retur gabungan gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const submitAction = async () => {
    if (!action) return;

    const qty = numberValue(action.qty);
    if (action.mode !== "INSPECT" && qty <= 0) {
      toast.warning("Qty tidak valid", "Qty harus lebih dari 0.");
      return;
    }
    if (action.mode === "INSPECT" && !action.notes.trim()) {
      toast.warning(
        "Catatan pemeriksaan wajib",
        "Masukkan hasil pemeriksaan barang.",
      );
      return;
    }
    if (action.mode === "SUPPLIER_RETURN" && !Number(action.supplierId)) {
      toast.warning("Supplier wajib dipilih", "Pilih supplier tujuan retur.");
      return;
    }
    if (action.mode === "WRITE_OFF" && !action.notes.trim()) {
      toast.warning(
        "Alasan wajib diisi",
        "Jelaskan alasan barang dinyatakan rusak.",
      );
      return;
    }

    const confirmed = await confirm({
      title:
        action.mode === "INSPECT"
          ? "Simpan pemeriksaan?"
          : "Proses stok karantina?",
      message: `${action.item.product_name_snapshot} · ${action.mode.replace(/_/g, " ")}`,
      confirmText: "Proses",
      cancelText: "Batal",
      variant: action.mode === "WRITE_OFF" ? "danger" : "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      if (action.mode === "INSPECT") {
        await api.post(`/quarantine/${action.item.id}/inspect`, {
          result: action.inspectionResult,
          inspection_note: action.notes.trim(),
        });
      } else if (action.mode === "RELEASE") {
        await api.post(`/quarantine/${action.item.id}/release-to-stock`, {
          qty,
          notes: action.notes.trim() || null,
        });
      } else if (action.mode === "SUPPLIER_RETURN") {
        await api.post(`/quarantine/${action.item.id}/supplier-return`, {
          qty,
          supplier_id: Number(action.supplierId),
          reason:
            action.notes.trim() ||
            action.item.customer_complaint ||
            "Barang bermasalah",
          notes: `Dari ${action.item.source_invoice_snapshot || `karantina #${action.item.id}`}`,
        });
      } else {
        await api.post(`/quarantine/${action.item.id}/write-off`, {
          qty,
          reason: action.notes.trim(),
        });
      }

      toast.success(
        "Stok karantina diperbarui",
        "Perubahan dan riwayat audit sudah disimpan.",
      );
      setAction(null);
      await loadData();
    } catch (error) {
      toast.error("Proses gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const openManual = () => {
    setManualForm(emptyManualForm());
    setManualOpen(true);
  };

  const submitManual = async () => {
    const qty = numberValue(manualForm.qty);
    if (!Number(manualForm.productId)) {
      toast.warning("Produk belum dipilih", "Pilih produk fisik yang dicatat.");
      return;
    }
    if (qty <= 0) {
      toast.warning("Qty tidak valid", "Qty harus lebih dari 0.");
      return;
    }
    if (!manualForm.complaint.trim()) {
      toast.warning(
        "Keluhan wajib diisi",
        "Tuliskan kerusakan, kondisi, atau alasan barang dikarantina.",
      );
      return;
    }
    if (
      manualForm.physicalLocation === "AT_SUPPLIER" &&
      !Number(manualForm.supplierId)
    ) {
      toast.warning(
        "Supplier belum dipilih",
        "Pilih supplier tempat barang berada.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Tambah barang karantina manual?",
      message:
        manualForm.stockTreatment === "MOVE_FROM_SELLABLE"
          ? "Stok jual dan batch FIFO akan dikurangi lalu dipindahkan ke karantina."
          : "Stok jual tidak akan diubah. Cocok untuk barang lama yang belum pernah tercatat sebagai stok jual.",
      confirmText: "Tambah",
      cancelText: "Batal",
      variant: "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      await api.post("/quarantine/manual", {
        product_id: Number(manualForm.productId),
        qty,
        physical_location: manualForm.physicalLocation,
        stock_treatment: manualForm.stockTreatment,
        condition_code: manualForm.conditionCode,
        reason_code: "BARANG_BERMASALAH",
        customer_complaint: manualForm.complaint.trim(),
        reason_note: manualForm.reasonNote.trim() || null,
        location_note: manualForm.locationNote.trim() || null,
        supplier_id: Number(manualForm.supplierId) || null,
        cost_price:
          manualForm.costPrice === ""
            ? null
            : numberValue(manualForm.costPrice),
        source_invoice: manualForm.sourceInvoice.trim() || null,
        customer_name: manualForm.customerName.trim() || null,
        supplier_sent_at:
          manualForm.physicalLocation === "AT_SUPPLIER"
            ? manualForm.supplierSentAt || null
            : null,
        external_return_reference:
          manualForm.externalReference.trim() || null,
        proposed_return_value:
          manualForm.proposedReturnValue === ""
            ? null
            : numberValue(manualForm.proposedReturnValue),
      });

      toast.success(
        "Barang karantina ditambahkan",
        manualForm.physicalLocation === "AT_SUPPLIER"
          ? "Barang dicatat di supplier dan retur supplier PENDING dibuat."
          : "Barang dicatat di lokasi toko tanpa membuat transaksi palsu.",
      );
      setManualOpen(false);
      await loadData();
    } catch (error) {
      toast.error("Tambah manual gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const openImport = () => {
    setImportSearch("");
    setCandidates([]);
    setImportForm(emptyImportForm());
    setImportOpen(true);
  };

  const submitImport = async () => {
    if (!selectedCandidate) {
      toast.warning(
        "Item exchange belum dipilih",
        "Pilih satu barang dari riwayat exchange.",
      );
      return;
    }
    if (
      importForm.stockTreatment !== "ITEM_NOT_PRESENT" &&
      !importForm.complaint.trim()
    ) {
      toast.warning(
        "Keluhan wajib diisi",
        "Tuliskan kondisi fisik barang hasil exchange.",
      );
      return;
    }
    if (
      importForm.stockTreatment !== "ITEM_NOT_PRESENT" &&
      importForm.physicalLocation === "AT_SUPPLIER" &&
      !Number(importForm.supplierId)
    ) {
      toast.warning(
        "Supplier belum dipilih",
        "Pilih supplier tempat barang berada.",
      );
      return;
    }

    const confirmed = await confirm({
      title: "Import riwayat exchange?",
      message:
        importForm.stockTreatment === "MOVE_FROM_SELLABLE"
          ? "Stok jual saat ini akan dikurangi sesuai FIFO dan dipindahkan ke karantina."
          : importForm.stockTreatment === "ITEM_NOT_PRESENT"
            ? "Item hanya ditandai sudah tidak ada dan tidak mengubah stok."
            : "Item masuk karantina tanpa mengubah stok jual.",
      confirmText: "Import",
      cancelText: "Batal",
      variant:
        importForm.stockTreatment === "ITEM_NOT_PRESENT"
          ? "danger"
          : "warning",
    });
    if (!confirmed) return;

    try {
      setSaving(true);
      await api.post("/quarantine/import-legacy-exchange", {
        candidate_id: selectedCandidate.id,
        stock_treatment: importForm.stockTreatment,
        physical_location:
          importForm.stockTreatment === "ITEM_NOT_PRESENT"
            ? "RESOLVED"
            : importForm.physicalLocation,
        customer_complaint:
          importForm.complaint.trim() ||
          "Barang sudah tidak ada saat pemeriksaan historis",
        location_note: importForm.locationNote.trim() || null,
        supplier_id: Number(importForm.supplierId) || null,
        supplier_sent_at:
          importForm.physicalLocation === "AT_SUPPLIER"
            ? importForm.supplierSentAt || null
            : null,
        external_return_reference:
          importForm.externalReference.trim() || null,
      });

      toast.success(
        "Riwayat exchange diproses",
        "Item tidak akan muncul lagi sebagai kandidat duplikat.",
      );
      setImportOpen(false);
      await loadData();
    } catch (error) {
      toast.error("Import gagal", apiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="studio-sales bqfo-ql bqfo-ql-quarantine w-full max-w-none space-y-4">
      <StudioTransactionNav />
      <section className="live-sales-quarantine-overview">
        <div className="bqfo-ql-hero flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-amber-400" />
              <h1 className="text-xl font-black text-[rgb(var(--btp-text))]">
                Stok Karantina
              </h1>
            </div>
            <p className="mt-2 max-w-3xl text-sm font-semibold text-[rgb(var(--btp-text-soft))]">
              Barang bermasalah dipisahkan dari stok jual. Data lama dapat
              dimasukkan manual tanpa membuat exchange, invoice, atau pembelian
              palsu.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openManual}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-black text-slate-950"
            >
              <Plus className="size-4" /> Tambah Barang Manual
            </button>
            <details className="studio-sale-actions-more live-sales-secondary">
              <summary>Tindakan lain <span aria-hidden="true">⌄</span></summary>
              <div className="studio-sale-actions-list">
            <button
              type="button"
              onClick={openImport}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 text-xs font-black text-violet-300"
            >
              <History className="size-4" /> Dari Riwayat Exchange
            </button>
            <button
              type="button"
              onClick={openBulkSupplierReturn}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 text-xs font-black text-violet-300"
            >
              <RotateCcw className="size-4" /> Retur Beberapa Item
            </button>
              </div>
            </details>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-4 text-xs font-black text-[rgb(var(--btp-text-muted))] disabled:opacity-50"
            >
              <RefreshCw
                className={`size-4 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        <div className="live-sales-metric-strip bqfo-ql-metrics grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[
            ["Item ditampilkan", summary.total_items],
            ["Ada di toko", summary.in_store_items || 0],
            ["Di supplier", summary.at_supplier_items || 0],
            ["Qty aktif", formatQty(summary.total_qty)],
            ["Nilai HPP aktif", formatRupiah(summary.total_cost)],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-4"
            >
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                {label}
              </p>
              <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
                {value}
              </p>
            </div>
          ))}
        </div>

        <div className="live-sales-search-panel bqfo-ql-filters mt-4 grid gap-3 lg:grid-cols-[1fr_200px_200px]">
          <div className="flex h-11 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.5)] px-3">
            <Search className="size-4 text-[rgb(var(--btp-text-soft))]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Cari stok karantina"
              placeholder="Cari produk, invoice, customer, keluhan, atau lokasi..."
              className="h-full min-w-0 flex-1 bg-transparent text-sm font-semibold text-[rgb(var(--btp-text))] outline-none"
            />
          </div>
          <select
            value={locationFilter}
            onChange={(event) => setLocationFilter(event.target.value)}
            className="h-11 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-sm font-bold text-[rgb(var(--btp-text))] outline-none"
          >
            <option value="ALL">Semua lokasi</option>
            <option value="IN_STORE">Ada di toko</option>
            <option value="AT_SUPPLIER">Di supplier</option>
            <option value="RESOLVED">Selesai</option>
          </select>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-11 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-3 text-sm font-bold text-[rgb(var(--btp-text))] outline-none"
          >
            <option value="ACTIVE">Status aktif</option>
            <option value="ALL">Semua status</option>
            <option value="WAITING_INSPECTION">Menunggu pemeriksaan</option>
            <option value="READY_FOR_RESALE">Layak masuk stok</option>
            <option value="NEEDS_REPAIR">Perlu perbaikan</option>
            <option value="SUPPLIER_RETURN_PENDING">Di supplier</option>
            <option value="RELEASED_TO_STOCK">Sudah ke stok jual</option>
            <option value="CREDITED_BY_SUPPLIER">Potong nota supplier</option>
            <option value="REPLACED_BY_SUPPLIER">Diganti supplier</option>
            <option value="WRITTEN_OFF">Rusak / write-off</option>
            <option value="HISTORICAL_NOT_PRESENT">
              Historis — barang tidak ada
            </option>
          </select>
        </div>
      </section>

      <section className="space-y-3">
        {loading && items.length === 0 ? (
          <div className="rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-10 text-center text-sm font-bold text-[rgb(var(--btp-text-soft))]">
            Memuat stok karantina...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-10 text-center">
            <PackageCheck className="mx-auto size-8 text-emerald-400" />
            <p className="mt-3 text-sm font-black text-[rgb(var(--btp-text))]">
              Tidak ada barang karantina pada filter ini
            </p>
          </div>
        ) : (
          items.map((item) => {
            const inStoreQty = numberValue(item.remaining_qty);
            const supplierQty = numberValue(item.pending_supplier_qty);
            const activeQty = numberValue(
              item.active_qty ?? inStoreQty + supplierQty,
            );
            const expanded = expandedId === item.id;
            const pendingSupplierReturn = item.supplier_return_items?.some(
              (link) =>
                String(link.supplier_returns?.status || "").toUpperCase() ===
                "PENDING",
            );

            return (
              <article
                key={item.id}
                className="bqfo-ql-inventory-card overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] shadow-lg"
              >
                <div className="p-4 lg:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-black text-[rgb(var(--btp-text))]">
                          {item.product_name_snapshot}
                        </h2>
                        <span
                          className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${statusClass(item.status)}`}
                        >
                          {labelize(item.status)}
                        </span>
                        <span className="rounded-full border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] px-2.5 py-1 text-[10px] font-black text-[rgb(var(--btp-text-muted))]">
                          {locationLabel(item.physical_location)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                        {item.source_invoice_snapshot ||
                          `Sumber #${item.source_id || "-"}`} {" · "}
                        {item.customer_name_snapshot || "Customer / tidak diketahui"} {" · "}
                        {labelize(item.entry_mode || item.source_type)}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="number-display text-xl font-black text-amber-300">
                        {formatQty(activeQty)} {" "}
                        {item.unit_name_snapshot ||
                          item.products?.base_unit ||
                          "unit"}
                      </p>
                      <p className="mt-1 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                        Toko {formatQty(inStoreQty)} · Supplier {formatQty(supplierQty)}
                      </p>
                      <p className="mt-1 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                        HPP aktif {formatRupiah(item.active_cost)}
                      </p>
                    </div>
                  </div>

                  <div className="bqfo-ql-info-grid mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                    <Info label="Alasan" value={labelize(item.reason_code)} />
                    <Info
                      label="Kondisi"
                      value={labelize(item.condition_code)}
                    />
                    <Info
                      label="Supplier"
                      value={
                        item.suppliers?.supplier_name || "Belum ditentukan"
                      }
                    />
                    <Info
                      label="Lokasi fisik"
                      value={item.location_note || locationLabel(item.physical_location)}
                    />
                    <Info
                      label="Perlakuan stok awal"
                      value={labelize(item.stock_treatment)}
                    />
                  </div>

                  <div className="mt-3 rounded-2xl border border-amber-400/15 bg-amber-500/[0.06] p-3">
                    <p className="text-[10px] font-black uppercase tracking-[0.12em] text-amber-300">
                      Keluhan / Catatan
                    </p>
                    <p className="mt-1.5 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))]">
                      {item.customer_complaint ||
                        item.reason_note ||
                        "Tidak ada catatan"}
                    </p>
                    {(item.external_return_reference || item.supplier_sent_at) && (
                      <p className="mt-2 text-[10px] font-bold text-violet-300">
                        Dikirim {formatDate(item.supplier_sent_at)}
                        {item.external_return_reference
                          ? ` · Ref. ${item.external_return_reference}`
                          : ""}
                      </p>
                    )}
                  </div>

                  <div className="bqfo-ql-actions mt-4 flex flex-wrap gap-2">
                    {inStoreQty > 0 && !pendingSupplierReturn && (
                      <button
                        type="button"
                        onClick={() =>
                          setAction(defaultAction(item, "INSPECT"))
                        }
                        className="action-button border-sky-400/25 bg-sky-500/10 text-sky-300"
                      >
                        <ClipboardCheck className="size-4" /> Periksa
                      </button>
                    )}
                    {inStoreQty > 0 &&
                      item.status === "READY_FOR_RESALE" &&
                      !pendingSupplierReturn && (
                        <button
                          type="button"
                          onClick={() =>
                            setAction(defaultAction(item, "RELEASE"))
                          }
                          className="action-button border-emerald-400/25 bg-emerald-500/10 text-emerald-300"
                        >
                          <Warehouse className="size-4" /> Ke Stok Jual
                        </button>
                      )}
                    {inStoreQty > 0 && !pendingSupplierReturn && (
                      <button
                        type="button"
                        onClick={() =>
                          setAction(defaultAction(item, "SUPPLIER_RETURN"))
                        }
                        className="action-button border-violet-400/25 bg-violet-500/10 text-violet-300"
                      >
                        <RotateCcw className="size-4" /> Retur Supplier
                      </button>
                    )}
                    {inStoreQty > 0 && !pendingSupplierReturn && (
                      <button
                        type="button"
                        onClick={() =>
                          setAction(defaultAction(item, "WRITE_OFF"))
                        }
                        className="action-button border-rose-400/25 bg-rose-500/10 text-rose-300"
                      >
                        <Trash2 className="size-4" /> Nyatakan Rusak
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : item.id)}
                      className="action-button border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] text-[rgb(var(--btp-text-muted))]"
                    >
                      {expanded ? "Tutup Riwayat" : "Lihat Riwayat"}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.35)] p-4">
                    <div className="bqfo-ql-movement-grid grid gap-4 lg:grid-cols-2">
                      <div>
                        <p className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                          Riwayat Karantina
                        </p>
                        <div className="space-y-2">
                          {(item.movements || []).map((movement) => (
                            <div
                              key={movement.id}
                              className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-3"
                            >
                              <div className="flex justify-between gap-3">
                                <p className="text-xs font-black text-[rgb(var(--btp-text))]">
                                  {labelize(movement.movement_type)}
                                </p>
                                <p className="number-display text-xs font-black text-[rgb(var(--btp-text-muted))]">
                                  {formatQty(movement.qty)}
                                </p>
                              </div>
                              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                {formatDate(movement.created_at)} · {" "}
                                {movement.notes || "-"}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
                          Retur Supplier
                        </p>
                        <div className="space-y-2">
                          {(item.supplier_return_items || []).length === 0 ? (
                            <p className="rounded-xl border border-dashed border-[rgb(var(--btp-border))] p-3 text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                              Belum pernah diretur ke supplier.
                            </p>
                          ) : (
                            item.supplier_return_items?.map((link) => (
                              <div
                                key={link.id}
                                className="rounded-xl border border-violet-400/15 bg-violet-500/[0.05] p-3"
                              >
                                <p className="text-xs font-black text-violet-300">
                                  {link.supplier_returns?.return_number ||
                                    `Retur #${link.supplier_returns?.id || "-"}`}
                                </p>
                                <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                  {link.supplier_returns?.suppliers
                                    ?.supplier_name || "Supplier"} {" · Qty "}
                                  {formatQty(link.qty)} · {" "}
                                  {labelize(link.supplier_returns?.status)}
                                </p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      {bulkReturnOpen && (
        <ModalShell
          title="Retur Beberapa Item ke Supplier"
          eyebrow="Satu transaksi retur supplier"
          onClose={() => !saving && setBulkReturnOpen(false)}
          maxWidth="max-w-5xl"
        >
          <div className="bqfo-ql-field-grid mt-5 grid gap-4 lg:grid-cols-2">
            <Field label="Supplier tujuan">
              <SearchableSelect
                value={bulkSupplierId}
                options={supplierOptions}
                onChange={(value) => {
                  const nextSupplierId = String(value || "");
                  setBulkSupplierId(nextSupplierId);
                  const supplierId = Number(nextSupplierId || 0);
                  setBulkReturnLines((current) => {
                    const next = { ...current };
                    for (const item of items) {
                      const itemSupplierId = Number(item.supplier_id || 0);
                      if (
                        supplierId > 0 &&
                        itemSupplierId > 0 &&
                        itemSupplierId !== supplierId &&
                        next[item.id]
                      ) {
                        next[item.id] = { ...next[item.id], selected: false };
                      }
                    }
                    return next;
                  });
                }}
                placeholder="Pilih supplier untuk seluruh item"
                searchPlaceholder="Cari supplier..."
              />
            </Field>
            <Field label="Catatan retur (opsional)">
              <input
                value={bulkReturnNotes}
                onChange={(event) => setBulkReturnNotes(event.target.value)}
                className="field-input"
                placeholder="Contoh: retur gabungan barang customer"
              />
            </Field>
          </div>

          <div className="mt-5 rounded-2xl border border-violet-400/20 bg-violet-500/[0.06] p-3 text-xs font-semibold text-violet-200">
            Semua item yang dicentang akan dibuat sebagai <b>1 nomor retur supplier</b>.
            Item yang sudah memiliki supplier berbeda otomatis tidak ditampilkan setelah supplier dipilih.
          </div>

          <div className="mt-4 max-h-[52vh] space-y-2 overflow-y-auto pr-1">
            {bulkEligibleItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] p-5 text-center text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                Tidak ada item karantina yang dapat diretur untuk supplier ini.
              </p>
            ) : (
              bulkEligibleItems.map((item) => {
                const line = bulkReturnLines[item.id] || {
                  selected: false,
                  qty: String(numberValue(item.remaining_qty)),
                  reason: item.customer_complaint || "Barang bermasalah",
                };
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 ${
                      line.selected
                        ? "border-violet-400/40 bg-violet-500/10"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.35)]"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={line.selected}
                        onChange={(event) =>
                          setBulkReturnLines((current) => ({
                            ...current,
                            [item.id]: {
                              ...line,
                              selected: event.target.checked,
                            },
                          }))
                        }
                        className="mt-1 size-4 cursor-pointer accent-violet-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                              {item.product_name_snapshot}
                            </p>
                            <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                              {item.source_invoice_snapshot || `Karantina #${item.id}`} · {item.suppliers?.supplier_name || "Supplier belum ditentukan"}
                            </p>
                          </div>
                          <p className="number-display text-xs font-black text-violet-300">
                            Tersedia {formatQty(item.remaining_qty)} {item.unit_name_snapshot || "unit"}
                          </p>
                        </div>

                        {line.selected && (
                          <div className="mt-3 grid gap-3 md:grid-cols-[160px_1fr]">
                            <Field label="Qty retur">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                max={numberValue(item.remaining_qty)}
                                value={line.qty}
                                onChange={(event) =>
                                  setBulkReturnLines((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...line,
                                      qty: event.target.value,
                                    },
                                  }))
                                }
                                className="field-input"
                              />
                            </Field>
                            <Field label="Alasan retur">
                              <input
                                value={line.reason}
                                onChange={(event) =>
                                  setBulkReturnLines((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...line,
                                      reason: event.target.value,
                                    },
                                  }))
                                }
                                className="field-input"
                                placeholder="Alasan retur item ini"
                              />
                            </Field>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <ModalActions
            saving={saving}
            onCancel={() => setBulkReturnOpen(false)}
            onSubmit={() => void submitBulkSupplierReturn()}
            submitText="Buat 1 Retur Supplier"
            disabled={
              !Number(bulkSupplierId) ||
              !bulkEligibleItems.some(
                (item) => bulkReturnLines[item.id]?.selected,
              )
            }
          />
        </ModalShell>
      )}

      {action && (
        <ModalShell
          title={action.item.product_name_snapshot}
          eyebrow={labelize(action.mode)}
          onClose={() => setAction(null)}
          maxWidth="max-w-xl"
        >
          <p className="text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
            Tersedia {formatQty(action.item.remaining_qty)} {" "}
            {action.item.unit_name_snapshot || "unit"}
          </p>
          <div className="mt-5 space-y-4">
            {action.mode === "INSPECT" ? (
              <Field label="Hasil pemeriksaan">
                <select
                  value={action.inspectionResult}
                  onChange={(event) =>
                    setAction({
                      ...action,
                      inspectionResult: event.target
                        .value as ActionState["inspectionResult"],
                    })
                  }
                  className="field-input"
                >
                  <option value="SALEABLE">Layak dijual</option>
                  <option value="NEEDS_REPAIR">Perlu perbaikan</option>
                  <option value="SUPPLIER_RETURN">
                    Tidak layak — retur supplier
                  </option>
                </select>
              </Field>
            ) : (
              <Field label="Qty diproses">
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={numberValue(action.item.remaining_qty)}
                  value={action.qty}
                  onChange={(event) =>
                    setAction({ ...action, qty: event.target.value })
                  }
                  className="field-input"
                />
              </Field>
            )}

            {action.mode === "SUPPLIER_RETURN" && (
              <Field label="Supplier tujuan">
                <SearchableSelect
                  value={action.supplierId}
                  options={supplierOptions}
                  onChange={(value) =>
                    setAction({ ...action, supplierId: String(value || "") })
                  }
                  placeholder="Pilih supplier"
                  searchPlaceholder="Cari supplier..."
                />
              </Field>
            )}

            <Field
              label={
                action.mode === "INSPECT"
                  ? "Catatan pemeriksaan"
                  : action.mode === "WRITE_OFF"
                    ? "Alasan rusak"
                    : "Catatan / alasan"
              }
            >
              <textarea
                rows={3}
                value={action.notes}
                onChange={(event) =>
                  setAction({ ...action, notes: event.target.value })
                }
                className="field-input resize-none"
                placeholder="Masukkan catatan..."
              />
            </Field>
          </div>

          <ModalActions
            saving={saving}
            onCancel={() => setAction(null)}
            onSubmit={() => void submitAction()}
            submitText="Proses"
          />
        </ModalShell>
      )}

      {manualOpen && (
        <ModalShell
          title="Tambah Barang Karantina Manual"
          eyebrow="Data lama / di luar transaksi"
          onClose={() => !saving && setManualOpen(false)}
          maxWidth="max-w-4xl"
        >
          <div className="bqfo-ql-field-grid mt-5 grid gap-4 lg:grid-cols-2">
            <Field label="Produk">
              <SearchableSelect
                value={manualForm.productId}
                options={productOptions}
                onChange={(value) => {
                  const product = products.find(
                    (row) => row.id === Number(value || 0),
                  );
                  setManualForm((current) => ({
                    ...current,
                    productId: String(value || ""),
                    costPrice:
                      current.costPrice ||
                      (product ? String(numberValue(product.cost_price)) : ""),
                  }));
                }}
                placeholder="Cari produk"
                searchPlaceholder="Cari nama atau SKU..."
              />
            </Field>
            <Field label="Qty">
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={manualForm.qty}
                onChange={(event) =>
                  setManualForm({ ...manualForm, qty: event.target.value })
                }
                className="field-input"
              />
            </Field>
          </div>

          {selectedManualProduct && (
            <div className="mt-3 rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.45)] p-3 text-xs font-bold text-[rgb(var(--btp-text-muted))]">
              Stok sistem: {formatQty(selectedManualProduct.stock)} {" "}
              {selectedManualProduct.stock_display_unit ||
                selectedManualProduct.base_unit ||
                "unit"} {" · HPP referensi "}
              {formatRupiah(selectedManualProduct.cost_price)}
            </div>
          )}

          <div className="mt-5">
            <p className="field-label">Apakah barang sudah tercatat di stok jual?</p>
            <div className="bqfo-ql-field-grid grid gap-3 md:grid-cols-2">
              <ChoiceButton
                active={manualForm.stockTreatment === "MOVE_FROM_SELLABLE"}
                title="Sudah masuk stok jual"
                description="Stok produk dan batch FIFO dikurangi. Secara fisik hanya berpindah dari stok jual ke karantina."
                onClick={() =>
                  setManualForm({
                    ...manualForm,
                    stockTreatment: "MOVE_FROM_SELLABLE",
                  })
                }
              />
              <ChoiceButton
                active={manualForm.stockTreatment === "NO_STOCK_CHANGE"}
                title="Belum pernah masuk stok jual"
                description="Stok jual tidak berubah. Dipakai untuk stok lama, void, atau barang yang belum pernah tercatat di Bubiq."
                onClick={() =>
                  setManualForm({
                    ...manualForm,
                    stockTreatment: "NO_STOCK_CHANGE",
                  })
                }
              />
            </div>
          </div>

          <div className="mt-5">
            <p className="field-label">Barang saat ini berada di mana?</p>
            <div className="bqfo-ql-field-grid grid gap-3 md:grid-cols-2">
              <ChoiceButton
                active={manualForm.physicalLocation === "IN_STORE"}
                title="Masih berada di toko"
                description="Qty tersedia untuk diperiksa, diperbaiki, diretur supplier, atau dikembalikan ke stok jual."
                onClick={() =>
                  setManualForm({
                    ...manualForm,
                    physicalLocation: "IN_STORE",
                  })
                }
              />
              <ChoiceButton
                active={manualForm.physicalLocation === "AT_SUPPLIER"}
                title="Sudah berada di supplier"
                description="Sistem langsung membuat retur supplier PENDING dan mencatat qty sebagai berada di supplier."
                onClick={() =>
                  setManualForm({
                    ...manualForm,
                    physicalLocation: "AT_SUPPLIER",
                  })
                }
              />
            </div>
          </div>

          <div className="bqfo-ql-field-grid mt-5 grid gap-4 lg:grid-cols-2">
            <Field label="Kondisi awal">
              <select
                value={manualForm.conditionCode}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    conditionCode: event.target
                      .value as ManualForm["conditionCode"],
                  })
                }
                className="field-input"
              >
                <option value="UNINSPECTED">Belum diperiksa</option>
                <option value="NEEDS_REPAIR">Perlu perbaikan</option>
                <option value="UNSELLABLE">Tidak layak / retur supplier</option>
              </select>
            </Field>
            <Field label="HPP manual per unit">
              <input
                type="number"
                min="0"
                step="1"
                value={manualForm.costPrice}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    costPrice: event.target.value,
                  })
                }
                className="field-input"
                placeholder="Kosongkan untuk HPP produk"
              />
              {manualForm.stockTreatment === "MOVE_FROM_SELLABLE" && (
                <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                  HPP akan mengikuti batch FIFO aktual; angka manual diabaikan.
                </p>
              )}
            </Field>
          </div>

          <div className="bqfo-ql-field-grid mt-4 grid gap-4 lg:grid-cols-2">
            <Field label="Keluhan / kondisi barang">
              <textarea
                rows={4}
                value={manualForm.complaint}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    complaint: event.target.value,
                  })
                }
                className="field-input resize-none"
                placeholder="Contoh: tenaga lemah, gulungan terbakar, belum diperiksa..."
              />
            </Field>
            <Field label="Catatan tambahan">
              <textarea
                rows={4}
                value={manualForm.reasonNote}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    reasonNote: event.target.value,
                  })
                }
                className="field-input resize-none"
                placeholder="Sumber barang, kronologi, atau catatan owner..."
              />
            </Field>
          </div>

          <div className="bqfo-ql-field-grid mt-4 grid gap-4 lg:grid-cols-3">
            <Field label="Lokasi fisik detail">
              <input
                value={manualForm.locationNote}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    locationNote: event.target.value,
                  })
                }
                className="field-input"
                placeholder="Rak servis / gudang belakang"
              />
            </Field>
            <Field label="Invoice/customer asal (opsional)">
              <input
                value={manualForm.sourceInvoice}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    sourceInvoice: event.target.value,
                  })
                }
                className="field-input"
                placeholder="INV lama / nota manual"
              />
            </Field>
            <Field label="Nama customer (opsional)">
              <input
                value={manualForm.customerName}
                onChange={(event) =>
                  setManualForm({
                    ...manualForm,
                    customerName: event.target.value,
                  })
                }
                className="field-input"
                placeholder="Nama customer bila diketahui"
              />
            </Field>
          </div>

          {manualForm.physicalLocation === "AT_SUPPLIER" && (
            <div className="mt-5 rounded-2xl border border-violet-400/20 bg-violet-500/[0.06] p-4">
              <div className="flex items-center gap-2 text-violet-300">
                <Truck className="size-4" />
                <p className="text-xs font-black uppercase tracking-[0.12em]">
                  Data barang di supplier
                </p>
              </div>
              <div className="bqfo-ql-field-grid mt-4 grid gap-4 lg:grid-cols-2">
                <Field label="Supplier">
                  <SearchableSelect
                    value={manualForm.supplierId}
                    options={supplierOptions}
                    onChange={(value) =>
                      setManualForm({
                        ...manualForm,
                        supplierId: String(value || ""),
                      })
                    }
                    placeholder="Pilih supplier"
                    searchPlaceholder="Cari supplier..."
                  />
                </Field>
                <Field label="Tanggal dikirim">
                  <input
                    type="date"
                    value={manualForm.supplierSentAt}
                    onChange={(event) =>
                      setManualForm({
                        ...manualForm,
                        supplierSentAt: event.target.value,
                      })
                    }
                    className="field-input"
                  />
                </Field>
                <Field label="Nomor surat / referensi eksternal">
                  <input
                    value={manualForm.externalReference}
                    onChange={(event) =>
                      setManualForm({
                        ...manualForm,
                        externalReference: event.target.value,
                      })
                    }
                    className="field-input"
                    placeholder="Opsional"
                  />
                </Field>
                <Field label="Nilai retur diajukan">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={manualForm.proposedReturnValue}
                    onChange={(event) =>
                      setManualForm({
                        ...manualForm,
                        proposedReturnValue: event.target.value,
                      })
                    }
                    className="field-input"
                    placeholder="Opsional"
                  />
                </Field>
              </div>
            </div>
          )}

          <ModalActions
            saving={saving}
            onCancel={() => setManualOpen(false)}
            onSubmit={() => void submitManual()}
            submitText="Tambah ke Karantina"
          />
        </ModalShell>
      )}

      {importOpen && (
        <ModalShell
          title="Tambah dari Riwayat Exchange"
          eyebrow="Koreksi data historis per item"
          onClose={() => !saving && setImportOpen(false)}
          maxWidth="max-w-5xl"
        >
          <div className="mt-4 flex h-11 items-center gap-2 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.5)] px-3">
            <Search className="size-4 text-[rgb(var(--btp-text-soft))]" />
            <input
              value={importSearch}
              onChange={(event) => setImportSearch(event.target.value)}
              placeholder="Cari nomor exchange, invoice, customer, produk, atau SKU..."
              className="h-full min-w-0 flex-1 bg-transparent text-sm font-semibold text-[rgb(var(--btp-text))] outline-none"
            />
          </div>

          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
            {importLoading ? (
              <p className="rounded-2xl border border-[rgb(var(--btp-border))] p-5 text-center text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                Memuat riwayat exchange...
              </p>
            ) : candidates.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[rgb(var(--btp-border))] p-5 text-center text-xs font-bold text-[rgb(var(--btp-text-soft))]">
                Tidak ada kandidat. Item yang sudah diimpor tidak ditampilkan lagi.
              </p>
            ) : (
              candidates.map((candidate) => {
                const active =
                  Number(importForm.candidateId) === candidate.id;
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() =>
                      setImportForm((current) => ({
                        ...current,
                        candidateId: String(candidate.id),
                        complaint: current.complaint || "Barang bermasalah",
                      }))
                    }
                    className={`w-full cursor-pointer rounded-2xl border p-3 text-left transition ${
                      active
                        ? "border-violet-400/40 bg-violet-500/10"
                        : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.35)] hover:bg-[rgb(var(--btp-surface-2))]"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-black text-[rgb(var(--btp-text))]">
                          {candidate.product_name}
                        </p>
                        <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                          {candidate.exchange_number ||
                            `Exchange #${candidate.exchange_id}`} {" · "}
                          {candidate.invoice_number || "Invoice tidak diketahui"} {" · "}
                          {candidate.customer_name || "Customer tidak diketahui"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="number-display text-sm font-black text-violet-300">
                          {formatQty(candidate.qty)} {candidate.unit_name || "unit"}
                        </p>
                        <p className="mt-1 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]">
                          HPP {formatRupiah(candidate.total_cost)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-[9px] font-black uppercase tracking-[0.08em]">
                      <span className="rounded-full border border-[rgb(var(--btp-border))] px-2 py-1 text-[rgb(var(--btp-text-muted))]">
                        Stok kini {formatQty(candidate.current_sellable_stock)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-1 ${
                          candidate.purchase_reference_available
                            ? "border-emerald-400/25 text-emerald-300"
                            : "border-amber-400/25 text-amber-300"
                        }`}
                      >
                        {candidate.purchase_reference_available
                          ? "Ada referensi pembelian"
                          : "Tanpa referensi pembelian"}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {selectedCandidate && (
            <div className="mt-5 space-y-5 border-t border-[rgb(var(--btp-border))] pt-5">
              <div>
                <p className="field-label">Hasil pemeriksaan stok lama</p>
                <div className="grid gap-3 lg:grid-cols-3">
                  <ChoiceButton
                    active={
                      importForm.stockTreatment === "MOVE_FROM_SELLABLE"
                    }
                    title="Sudah masuk stok jual"
                    description="Kurangi stok jual saat ini dengan FIFO, lalu pindahkan ke karantina."
                    onClick={() =>
                      setImportForm({
                        ...importForm,
                        stockTreatment: "MOVE_FROM_SELLABLE",
                        physicalLocation:
                          importForm.physicalLocation === "RESOLVED"
                            ? "IN_STORE"
                            : importForm.physicalLocation,
                      })
                    }
                  />
                  <ChoiceButton
                    active={importForm.stockTreatment === "NO_STOCK_CHANGE"}
                    title="Belum masuk stok jual"
                    description="Masukkan ke karantina tanpa mengubah stok jual Bubiq."
                    onClick={() =>
                      setImportForm({
                        ...importForm,
                        stockTreatment: "NO_STOCK_CHANGE",
                        physicalLocation:
                          importForm.physicalLocation === "RESOLVED"
                            ? "IN_STORE"
                            : importForm.physicalLocation,
                      })
                    }
                  />
                  <ChoiceButton
                    active={importForm.stockTreatment === "ITEM_NOT_PRESENT"}
                    title="Barang sudah tidak ada"
                    description="Tidak masuk karantina aktif dan tidak mengubah stok; hanya simpan hasil audit historis."
                    danger
                    onClick={() =>
                      setImportForm({
                        ...importForm,
                        stockTreatment: "ITEM_NOT_PRESENT",
                        physicalLocation: "RESOLVED",
                      })
                    }
                  />
                </div>
              </div>

              {importForm.stockTreatment !== "ITEM_NOT_PRESENT" && (
                <div>
                  <p className="field-label">Lokasi fisik sekarang</p>
                  <div className="bqfo-ql-field-grid grid gap-3 md:grid-cols-2">
                    <ChoiceButton
                      active={importForm.physicalLocation === "IN_STORE"}
                      title="Masih di toko"
                      description="Barang tersedia untuk pemeriksaan dan tindak lanjut."
                      onClick={() =>
                        setImportForm({
                          ...importForm,
                          physicalLocation: "IN_STORE",
                        })
                      }
                    />
                    <ChoiceButton
                      active={importForm.physicalLocation === "AT_SUPPLIER"}
                      title="Sudah di supplier"
                      description="Buat retur supplier PENDING tanpa mewajibkan invoice pembelian lama."
                      onClick={() =>
                        setImportForm({
                          ...importForm,
                          physicalLocation: "AT_SUPPLIER",
                        })
                      }
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                <Field
                  label={
                    importForm.stockTreatment === "ITEM_NOT_PRESENT"
                      ? "Catatan hasil pemeriksaan"
                      : "Keluhan / kondisi barang"
                  }
                >
                  <textarea
                    rows={3}
                    value={importForm.complaint}
                    onChange={(event) =>
                      setImportForm({
                        ...importForm,
                        complaint: event.target.value,
                      })
                    }
                    className="field-input resize-none"
                    placeholder="Jelaskan kondisi aktual..."
                  />
                </Field>
                <Field label="Lokasi / catatan fisik">
                  <textarea
                    rows={3}
                    value={importForm.locationNote}
                    onChange={(event) =>
                      setImportForm({
                        ...importForm,
                        locationNote: event.target.value,
                      })
                    }
                    className="field-input resize-none"
                    placeholder="Rak, gudang, sudah dikirim, atau informasi lain..."
                  />
                </Field>
              </div>

              {importForm.physicalLocation === "AT_SUPPLIER" &&
                importForm.stockTreatment !== "ITEM_NOT_PRESENT" && (
                  <div className="grid gap-4 rounded-2xl border border-violet-400/20 bg-violet-500/[0.06] p-4 lg:grid-cols-3">
                    <Field label="Supplier">
                      <SearchableSelect
                        value={importForm.supplierId}
                        options={supplierOptions}
                        onChange={(value) =>
                          setImportForm({
                            ...importForm,
                            supplierId: String(value || ""),
                          })
                        }
                        placeholder="Pilih supplier"
                        searchPlaceholder="Cari supplier..."
                      />
                    </Field>
                    <Field label="Tanggal dikirim">
                      <input
                        type="date"
                        value={importForm.supplierSentAt}
                        onChange={(event) =>
                          setImportForm({
                            ...importForm,
                            supplierSentAt: event.target.value,
                          })
                        }
                        className="field-input"
                      />
                    </Field>
                    <Field label="Referensi eksternal">
                      <input
                        value={importForm.externalReference}
                        onChange={(event) =>
                          setImportForm({
                            ...importForm,
                            externalReference: event.target.value,
                          })
                        }
                        className="field-input"
                        placeholder="Nomor surat / nota"
                      />
                    </Field>
                  </div>
                )}
            </div>
          )}

          <ModalActions
            saving={saving}
            onCancel={() => setImportOpen(false)}
            onSubmit={() => void submitImport()}
            submitText="Proses Riwayat"
            disabled={!selectedCandidate}
          />
        </ModalShell>
      )}

      <style>{`
        .action-button { display:flex; height:2.5rem; cursor:pointer; align-items:center; gap:.5rem; border-width:1px; border-radius:.75rem; padding:0 .8rem; font-size:.75rem; font-weight:900; transition:opacity .2s; }
        .action-button:hover { opacity:.82; }
        .field-label { margin-bottom:.4rem; display:block; font-size:.65rem; font-weight:900; text-transform:uppercase; letter-spacing:.12em; color:rgb(var(--btp-text-soft)); }
        .field-input { width:100%; border:1px solid rgb(var(--btp-border)); border-radius:.8rem; background:rgb(var(--btp-surface-2)); padding:.7rem .8rem; font-size:.85rem; font-weight:700; color:rgb(var(--btp-text)); outline:none; }
      `}</style>
    </main>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-3">
      <p className="text-[9px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </p>
      <p className="mt-1.5 text-xs font-black text-[rgb(var(--btp-text-muted))]">
        {value}
      </p>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function ModalShell({
  title,
  eyebrow,
  onClose,
  maxWidth,
  children,
}: {
  title: string;
  eyebrow: string;
  onClose: () => void;
  maxWidth: string;
  children: ReactNode;
}) {
  return (
    <div className="forma-dialog-backdrop fixed inset-0 z-[2147483000] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm">
      <div
        className={`bqfo-ql-dialog my-auto w-full ${maxWidth} max-h-[94vh] overflow-y-auto rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-5 shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-300">
              {eyebrow}
            </p>
            <h3 className="mt-1 text-lg font-black text-[rgb(var(--btp-text))]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-[rgb(var(--btp-text-soft))] hover:text-rose-400"
          >
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ModalActions({
  saving,
  onCancel,
  onSubmit,
  submitText,
  disabled = false,
}: {
  saving: boolean;
  onCancel: () => void;
  onSubmit: () => void;
  submitText: string;
  disabled?: boolean;
}) {
  return (
    <div className="bqfo-ql-dialog-actions mt-6 grid grid-cols-2 gap-3">
      <button
        type="button"
        onClick={onCancel}
        disabled={saving}
        className="h-11 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] text-sm font-black text-[rgb(var(--btp-text-muted))] disabled:opacity-50"
      >
        Batal
      </button>
      <button
        type="button"
        onClick={onSubmit}
        disabled={saving || disabled}
        className="h-11 cursor-pointer rounded-xl bg-amber-400 text-sm font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? "Memproses..." : submitText}
      </button>
    </div>
  );
}
