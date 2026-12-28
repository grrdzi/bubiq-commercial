import "./studio-sales.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  Banknote,
  Box,
  CalendarDays,
  CircleAlert,
  PackageCheck,
  Plus,
  Repeat2,
  Save,
  ShieldCheck,
  Trash2,
  UserRound,
  Warehouse,
} from "lucide-react";

import api from "../api/api";
import SearchableSelect, {
  type SearchableSelectOption,
} from "../components/ui/SearchableSelect";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./quarantine-legacy-focus.css";

type Customer = {
  id: number;
  customer_name: string;
  phone?: string | null;
  address?: string | null;
};

type ProductUnit = {
  id: number;
  unit_name: string;
  conversion_qty?: number | string | null;
  selling_price?: number | string | null;
  is_sellable?: boolean | null;
};

type Product = {
  id: number;
  sku: string;
  name: string;
  stock: number | string;
  selling_price: number | string;
  base_unit?: string | null;
  is_active?: boolean | null;
  item_type?: string | null;
  track_stock?: boolean | null;
  product_units?: ProductUnit[];
};

type LegacyReturnItem = {
  row_id: string;
  product_id: string;
  product_name: string;
  qty: string;
  original_price: string;
  credit_amount: string;
  carrying_value: string;
  condition_note: string;
};

type ReplacementItem = {
  row_id: string;
  product_id: string;
  unit_name: string;
  qty: string;
  unit_price: string;
};

type CashSource = "CASH_DRAWER" | "CASH_STORAGE";

function rowId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function money(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function normalizeMoneyInput(value: string) {
  return value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
}

function displayMoneyInput(value: string) {
  const digits = normalizeMoneyInput(value);
  return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
}

function emptyReturnItem(): LegacyReturnItem {
  return {
    row_id: rowId(),
    product_id: "",
    product_name: "",
    qty: "1",
    original_price: "",
    credit_amount: "",
    carrying_value: "",
    condition_note: "",
  };
}

export default function LegacyExchangePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);

  const [customerId, setCustomerId] = useState<string>("");
  const [customerName, setCustomerName] = useState("");
  const [legacyPurchaseDate, setLegacyPurchaseDate] = useState("");
  const [legacyReference, setLegacyReference] = useState("");
  const [returnItems, setReturnItems] = useState<LegacyReturnItem[]>([
    emptyReturnItem(),
  ]);
  const [newItems, setNewItems] = useState<ReplacementItem[]>([]);
  const [selectedNewProductId, setSelectedNewProductId] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [refundMethod, setRefundMethod] = useState("CASH");
  const [cashSource, setCashSource] = useState<CashSource>("CASH_STORAGE");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let active = true;

    Promise.all([api.get("/customers"), api.get("/products")])
      .then(([customerResponse, productResponse]) => {
        if (!active) return;
        setCustomers(
          Array.isArray(customerResponse.data) ? customerResponse.data : [],
        );
        setProducts(
          Array.isArray(productResponse.data) ? productResponse.data : [],
        );
      })
      .catch((error) => {
        console.error(error);
        toast.error(
          "Data gagal dimuat",
          "Customer atau produk tidak dapat dimuat.",
        );
      })
      .finally(() => {
        if (active) setLoadingData(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  const customerOptions = useMemo<SearchableSelectOption[]>(
    () =>
      customers.map((customer) => ({
        value: customer.id,
        label: customer.customer_name,
        description: customer.phone || customer.address || "Customer",
        searchText: `${customer.customer_name} ${customer.phone || ""} ${
          customer.address || ""
        }`,
      })),
    [customers],
  );

  const productOptions = useMemo<SearchableSelectOption[]>(
    () =>
      products
        .filter((product) => product.is_active !== false)
        .map((product) => ({
          value: product.id,
          label: product.name,
          description: `${product.sku || "-"} · Stok ${Number(
            product.stock || 0,
          ).toLocaleString("id-ID")}`,
          searchText: `${product.name} ${product.sku || ""}`,
        })),
    [products],
  );

  const tradeInCredit = useMemo(
    () =>
      returnItems.reduce(
        (sum, item) => sum + money(item.credit_amount),
        0,
      ),
    [returnItems],
  );

  const replacementTotal = useMemo(
    () =>
      newItems.reduce(
        (sum, item) => sum + money(item.qty) * money(item.unit_price),
        0,
      ),
    [newItems],
  );

  const difference = replacementTotal - tradeInCredit;

  const updateReturnItem = (
    rowIdValue: string,
    patch: Partial<LegacyReturnItem>,
  ) => {
    setReturnItems((items) =>
      items.map((item) =>
        item.row_id === rowIdValue ? { ...item, ...patch } : item,
      ),
    );
  };

  const selectOldProduct = (rowIdValue: string, value: string | number | "") => {
    const product = products.find((item) => item.id === Number(value));

    updateReturnItem(rowIdValue, {
      product_id: value ? String(value) : "",
      product_name: product?.name || "",
    });
  };

  const addReplacementProduct = () => {
    const product = products.find(
      (item) => item.id === Number(selectedNewProductId),
    );

    if (!product) {
      toast.warning("Produk belum dipilih", "Pilih barang pengganti dahulu.");
      return;
    }

    const defaultUnit =
      product.product_units?.find(
        (unit) =>
          unit.is_sellable !== false &&
          String(unit.unit_name).toUpperCase() ===
            String(product.base_unit || "").toUpperCase(),
      ) || product.product_units?.find((unit) => unit.is_sellable !== false);

    if (!defaultUnit) {
      toast.error("Satuan tidak tersedia", "Produk tidak memiliki satuan jual.");
      return;
    }

    setNewItems((items) => [
      ...items,
      {
        row_id: rowId(),
        product_id: String(product.id),
        unit_name: defaultUnit.unit_name,
        qty: "1",
        unit_price: String(
          Number(defaultUnit.selling_price || product.selling_price || 0),
        ),
      },
    ]);
    setSelectedNewProductId("");
  };

  const updateNewItem = (
    rowIdValue: string,
    patch: Partial<ReplacementItem>,
  ) => {
    setNewItems((items) =>
      items.map((item) =>
        item.row_id === rowIdValue ? { ...item, ...patch } : item,
      ),
    );
  };

  const handleSubmit = async () => {
    const validOldItems = returnItems.filter(
      (item) =>
        item.product_name.trim() &&
        money(item.qty) > 0 &&
        money(item.credit_amount) > 0,
    );
    const validNewItems = newItems.filter(
      (item) =>
        Number(item.product_id) > 0 &&
        money(item.qty) > 0 &&
        money(item.unit_price) >= 0,
    );

    if (!customerId && !customerName.trim()) {
      toast.warning(
        "Customer belum diisi",
        "Pilih customer atau isi nama customer manual.",
      );
      return;
    }

    if (validOldItems.length !== returnItems.length) {
      toast.warning(
        "Data barang lama belum lengkap",
        "Nama, qty, dan nilai kredit wajib diisi.",
      );
      return;
    }

    if (validNewItems.length === 0) {
      toast.warning(
        "Barang pengganti belum dipilih",
        "Tambahkan minimal satu produk pengganti.",
      );
      return;
    }

    if (difference > 0 && !paymentMethod) {
      toast.warning("Metode pembayaran belum dipilih", "Isi metode tambah bayar.");
      return;
    }

    if (difference < 0 && !refundMethod) {
      toast.warning("Metode refund belum dipilih", "Isi metode refund.");
      return;
    }

    const confirmed = await confirm({
      title: "Simpan Legacy Exchange?",
      message: `Barang pengganti ${formatRupiah(
        replacementTotal,
      )}, kredit barang lama ${formatRupiah(
        tradeInCredit,
      )}, selisih ${formatRupiah(Math.abs(difference))}. Barang lama masuk karantina dan tidak menambah stok jual.`,
      confirmText: "Simpan Exchange",
      cancelText: "Batal",
      variant: "warning",
    });

    if (!confirmed) return;

    try {
      setSaving(true);
      const response = await api.post("/exchanges/legacy", {
        customer_id: customerId ? Number(customerId) : null,
        customer_name: customerName.trim() || null,
        legacy_purchase_date: legacyPurchaseDate || null,
        legacy_invoice_reference: legacyReference.trim() || null,
        return_items: validOldItems.map((item) => ({
          product_id: item.product_id ? Number(item.product_id) : null,
          product_name: item.product_name.trim(),
          qty: money(item.qty),
          original_price: money(item.original_price),
          credit_amount: money(item.credit_amount),
          carrying_value:
            item.carrying_value.trim() === ""
              ? money(item.credit_amount)
              : money(item.carrying_value),
          condition_note: item.condition_note.trim() || null,
        })),
        new_items: validNewItems.map((item) => ({
          product_id: Number(item.product_id),
          unit_name: item.unit_name,
          qty: money(item.qty),
          unit_price: money(item.unit_price),
        })),
        payment_method: difference > 0 ? paymentMethod : null,
        refund_method: difference < 0 ? refundMethod : null,
        cash_source:
          (difference > 0 && paymentMethod === "CASH") ||
          (difference < 0 && refundMethod === "CASH")
            ? cashSource
            : null,
        notes: notes.trim() || null,
      });

      const saleId = Number(response.data?.replacement_sale_id || 0);
      toast.success(
        "Legacy Exchange tersimpan",
        "Stok barang pengganti, pembayaran, dan karantina sudah dicatat.",
      );

      navigate(saleId > 0 ? `/sales/${saleId}` : "/returnexchangehistory");
    } catch (error: unknown) {
      console.error(error);
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : error instanceof Error
          ? error.message
          : null;
      toast.error("Legacy Exchange gagal", message || "Periksa data dan coba lagi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="studio-sales bqfo-ql bqfo-ql-legacy-exchange exchange-page-shell relative w-full max-w-none space-y-4">
      <header className="bqfo-ql-hero flex flex-col gap-3 border-b border-white/[0.08] pb-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/returnexchangehistory")}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] transition hover:bg-white/[0.08]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Repeat2 className="h-5 w-5 text-violet-300" />
              <h1 className="text-2xl font-black text-[rgb(var(--btp-text))]">
                Exchange Tanpa Riwayat
              </h1>
            </div>
            <p className="mt-1 text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
              Untuk pembelian sebelum Bubiq atau nota lama yang tidak tersedia.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-4 py-2.5 text-xs font-semibold text-amber-200">
          Barang lama otomatis masuk Karantina, bukan stok jual.
        </div>
      </header>

      {loadingData ? (
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center text-sm font-bold text-[rgb(var(--btp-text-muted))]">
          Memuat customer dan produk...
        </section>
      ) : (
        <>
          <section className="exchange-solid-section rounded-2xl border p-4 lg:p-5">
            <div className="mb-4 flex items-center gap-2">
              <UserRound className="h-4 w-4 text-blue-300" />
              <h2 className="font-black">Sumber Pembelian Lama</h2>
            </div>
            <div className="bqfo-ql-field-grid grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
              <Field label="Customer Terdaftar">
                <SearchableSelect
                  value={customerId}
                  options={customerOptions}
                  onChange={(value) => {
                    setCustomerId(value ? String(value) : "");
                    const customer = customers.find(
                      (item) => item.id === Number(value),
                    );
                    if (customer) setCustomerName(customer.customer_name);
                  }}
                  placeholder="Pilih customer"
                  clearable
                  startIcon={<UserRound className="h-4 w-4" />}
                />
              </Field>
              <Field label="Nama Manual">
                <input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  placeholder="Nama langganan"
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                />
              </Field>
              <Field label="Tanggal Pembelian Lama">
                <div className="relative">
                  <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="date"
                    value={legacyPurchaseDate}
                    onChange={(event) => setLegacyPurchaseDate(event.target.value)}
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] pl-10 pr-3 text-sm outline-none"
                  />
                </div>
              </Field>
              <Field label="Nomor Nota Lama (Opsional)">
                <input
                  value={legacyReference}
                  onChange={(event) => setLegacyReference(event.target.value)}
                  placeholder="Nota manual / referensi"
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                />
              </Field>
            </div>
          </section>

          <section className="exchange-solid-section rounded-2xl border p-4 lg:p-5">
            <div className="bqfo-ql-section-title mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Warehouse className="h-4 w-4 text-amber-300" />
                <div>
                  <h2 className="font-black">Barang Lama Diterima</h2>
                  <p className="text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                    Nilai kredit adalah alat pembayaran trade-in. Carrying value default sama dengan nilai kredit.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReturnItems((items) => [...items, emptyReturnItem()])}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-bold hover:bg-white/[0.06]"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Barang
              </button>
            </div>

            <div className="space-y-3">
              {returnItems.map((item, index) => (
                <div key={item.row_id} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                  <div className="bqfo-ql-old-row grid gap-3 xl:grid-cols-[1.15fr_1.4fr_.55fr_.85fr_.85fr_.85fr_40px]">
                    <Field label="Referensi Produk (Opsional)">
                      <SearchableSelect
                        value={item.product_id}
                        options={productOptions}
                        onChange={(value) => selectOldProduct(item.row_id, value)}
                        placeholder="Cari produk lama"
                        clearable
                      />
                    </Field>
                    <Field label="Nama Barang Lama">
                      <input
                        value={item.product_name}
                        onChange={(event) => updateReturnItem(item.row_id, { product_name: event.target.value })}
                        placeholder="Contoh: Dabevo Semi Jet 100"
                        className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                      />
                    </Field>
                    <Field label="Qty">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={item.qty}
                        onChange={(event) => updateReturnItem(item.row_id, { qty: event.target.value })}
                        className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                      />
                    </Field>
                    <MoneyField label="Harga Jual Lama ke Customer" value={item.original_price} onChange={(value) => updateReturnItem(item.row_id, { original_price: value })} />
                    <MoneyField label="Nilai Tukar untuk Customer" value={item.credit_amount} onChange={(value) => updateReturnItem(item.row_id, { credit_amount: value, carrying_value: item.carrying_value || value })} />
                    <MoneyField label="Nilai Barang Kembali" value={item.carrying_value} onChange={(value) => updateReturnItem(item.row_id, { carrying_value: value })} />
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={returnItems.length === 1}
                        onClick={() => setReturnItems((items) => items.filter((row) => row.row_id !== item.row_id))}
                        className="flex h-11 w-10 cursor-pointer items-center justify-center rounded-xl border border-rose-400/20 text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
                        aria-label={`Hapus barang lama ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={item.condition_note}
                    onChange={(event) => updateReturnItem(item.row_id, { condition_note: event.target.value })}
                    placeholder="Kondisi/keluhan barang, contoh: kurang bertenaga dan perlu pemeriksaan"
                    rows={2}
                    className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5 text-sm outline-none"
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="exchange-solid-section rounded-2xl border p-4 lg:p-5">
            <div className="mb-4 flex items-center gap-2">
              <PackageCheck className="h-4 w-4 text-emerald-300" />
              <div>
                <h2 className="font-black">Barang Pengganti</h2>
                <p className="text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                  Stok dan FIFO HPP berkurang saat transaksi disimpan.
                </p>
              </div>
            </div>

            <div className="mb-4 flex flex-col gap-2 md:flex-row">
              <div className="min-w-0 flex-1">
                <SearchableSelect
                  value={selectedNewProductId}
                  options={productOptions}
                  onChange={(value) => setSelectedNewProductId(value ? String(value) : "")}
                  placeholder="Cari barang pengganti"
                  startIcon={<Box className="h-4 w-4" />}
                />
              </div>
              <button
                type="button"
                onClick={addReplacementProduct}
                className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-black text-white hover:bg-violet-500"
              >
                <Plus className="h-4 w-4" />
                Tambahkan
              </button>
            </div>

            {newItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm font-semibold text-[rgb(var(--btp-text-muted))]">
                Belum ada barang pengganti.
              </div>
            ) : (
              <div className="space-y-3">
                {newItems.map((item) => {
                  const product = products.find((row) => row.id === Number(item.product_id));
                  const sellableUnits = (product?.product_units || []).filter((unit) => unit.is_sellable !== false);
                  const selectedUnit = sellableUnits.find((unit) => unit.unit_name === item.unit_name);
                  const availableQty = selectedUnit
                    ? Number(product?.stock || 0) / Number(selectedUnit.conversion_qty || 1)
                    : Number(product?.stock || 0);

                  return (
                    <div key={item.row_id} className="bqfo-ql-new-row grid gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 md:grid-cols-[minmax(0,1.6fr)_170px_130px_180px_150px_40px]">
                      <div>
                        <p className="text-sm font-black">{product?.name || "Produk"}</p>
                        <p className="mt-1 text-xs font-semibold text-[rgb(var(--btp-text-muted))]">
                          {product?.sku || "-"} · Tersedia {availableQty.toLocaleString("id-ID")} {item.unit_name}
                        </p>
                      </div>
                      <Field label="Satuan">
                        <select
                          value={item.unit_name}
                          onChange={(event) => {
                            const unit = sellableUnits.find((row) => row.unit_name === event.target.value);
                            updateNewItem(item.row_id, {
                              unit_name: event.target.value,
                              unit_price: String(Number(unit?.selling_price || product?.selling_price || 0)),
                            });
                          }}
                          className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                        >
                          {sellableUnits.map((unit) => <option key={unit.id} value={unit.unit_name}>{unit.unit_name}</option>)}
                        </select>
                      </Field>
                      <Field label="Qty">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={item.qty}
                          onChange={(event) => updateNewItem(item.row_id, { qty: event.target.value })}
                          className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none"
                        />
                      </Field>
                      <MoneyField label="Harga Jual" value={item.unit_price} onChange={(value) => updateNewItem(item.row_id, { unit_price: value })} />
                      <div className="flex flex-col justify-end">
                        <span className="mb-1 text-[10px] font-black uppercase tracking-wider text-[rgb(var(--btp-text-soft))]">Subtotal</span>
                        <div className="flex h-11 items-center rounded-xl border border-white/10 bg-white/[0.025] px-3 text-sm font-black">
                          {formatRupiah(money(item.qty) * money(item.unit_price))}
                        </div>
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => setNewItems((items) => items.filter((row) => row.row_id !== item.row_id))}
                          className="flex h-11 w-10 cursor-pointer items-center justify-center rounded-xl border border-rose-400/20 text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="live-sales-legacy-settlement bqfo-ql-settlement grid gap-4">
            <div className="exchange-solid-section rounded-2xl border p-4 lg:p-5">
              <div className="mb-4 flex items-center gap-2">
                <Banknote className="h-4 w-4 text-cyan-300" />
                <h2 className="font-black">Penyelesaian</h2>
              </div>

              {difference > 0 && (
                <div className="bqfo-ql-field-grid grid gap-3 md:grid-cols-2">
                  <Field label="Metode Tambah Bayar">
                    <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none">
                      <option value="CASH">CASH</option>
                      <option value="TRANSFER">TRANSFER</option>
                      <option value="QRIS">QRIS</option>
                      <option value="DEBIT">DEBIT</option>
                    </select>
                  </Field>
                  {paymentMethod === "CASH" && (
                    <Field label="Uang Masuk Ke">
                      <select value={cashSource} onChange={(event) => setCashSource(event.target.value as CashSource)} className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none">
                        <option value="CASH_STORAGE">Kas Simpanan</option>
                        <option value="CASH_DRAWER">Kas Laci</option>
                      </select>
                    </Field>
                  )}
                </div>
              )}

              {difference < 0 && (
                <div className="bqfo-ql-field-grid grid gap-3 md:grid-cols-2">
                  <Field label="Metode Refund">
                    <select value={refundMethod} onChange={(event) => setRefundMethod(event.target.value)} className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none">
                      <option value="CASH">CASH</option>
                      <option value="TRANSFER">TRANSFER</option>
                    </select>
                  </Field>
                  {refundMethod === "CASH" && (
                    <Field label="Refund Dari">
                      <select value={cashSource} onChange={(event) => setCashSource(event.target.value as CashSource)} className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 text-sm outline-none">
                        <option value="CASH_STORAGE">Kas Simpanan</option>
                        <option value="CASH_DRAWER">Kas Laci</option>
                      </select>
                    </Field>
                  )}
                </div>
              )}

              {difference === 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-sm font-bold text-emerald-200">
                  <ShieldCheck className="h-4 w-4" />
                  Nilai barang lama dan barang pengganti sama. Tidak ada mutasi uang.
                </div>
              )}

              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                placeholder="Catatan exchange..."
                className="mt-4 w-full resize-none rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5 text-sm outline-none"
              />
            </div>

            <div className="exchange-solid-section rounded-2xl border p-4 lg:p-5">
              <h2 className="mb-4 font-black">Ringkasan</h2>
              <SummaryRow label="Barang Pengganti" value={replacementTotal} />
              <SummaryRow label="Kredit Barang Lama" value={-tradeInCredit} />
              <div className="my-3 border-t border-white/10" />
              <SummaryRow
                label={difference >= 0 ? "Tambah Bayar" : "Refund Customer"}
                value={Math.abs(difference)}
                strong
              />
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3 text-xs font-semibold leading-5 text-amber-200/90">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                THR produk dinonaktifkan secara default karena pembelian asal terjadi sebelum Bubiq. Barang lama tidak menambah stok sampai selesai diperiksa.
              </div>
          <div className="live-sales-legacy-submit mt-5">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="bqfo-ql-primary inline-flex w-full min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 text-sm font-black text-white shadow-lg shadow-violet-950/30 hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Repeat2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Menyimpan..." : "Simpan Legacy Exchange"}
            </button>
          </div>
            </div>
          </section>

        </>
      )}
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
        {label}
      </span>
      {children}
    </label>
  );
}

function MoneyField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">Rp</span>
        <input
          inputMode="numeric"
          value={displayMoneyInput(value)}
          onChange={(event) => onChange(normalizeMoneyInput(event.target.value))}
          className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] pl-9 pr-3 text-sm font-bold outline-none"
        />
      </div>
    </Field>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 py-1.5 ${strong ? "text-base" : "text-sm"}`}>
      <span className="font-semibold text-[rgb(var(--btp-text-muted))]">{label}</span>
      <span className={`number-display ${strong ? "font-black text-violet-200" : "font-bold"}`}>
        {value < 0 ? `-${formatRupiah(Math.abs(value))}` : formatRupiah(value)}
      </span>
    </div>
  );
}