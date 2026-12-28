import "./studio-inventory.css";
import StudioInventoryNav from "../components/StudioInventoryNav";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, RefreshCcw, Search } from "lucide-react";
import { FocusStat } from "../commercialFocus/FocusPrimitives";
import "./inventory-controls-focus.css";
import api from "../api/api";

type Policy = "AUTO" | "ROUTINE" | "ON_DEMAND" | "DISCONTINUED";
type Product = {
  id: number; sku: string; name: string; category: string;
  stock: number; min_stock: number; base_unit: string;
  policy: Policy; effective_policy: "ROUTINE" | "ON_DEMAND" | "DISCONTINUED";
  alert_enabled: boolean; min_alert_stock: number | null;
  automatic_sale_days_90: number; automatic_sale_weeks_90: number;
  effective_min: number; is_critical: boolean; outgoing_events_90_days: number;
  net_sold_90_days: number; suggestion: "PERTIMBANGKAN_RUTIN" | "TINJAU_RUTIN" | null;
};
type ApiData = { page: number; page_size: number; total: number; rows: Product[] };
const n = (v: unknown) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Number(v || 0));
const policyOptions: { value: Policy; label: string }[] = [
  { value: "AUTO", label: "Otomatis (disarankan)" },
  { value: "ROUTINE", label: "Selalu pantau" },
  { value: "ON_DEMAND", label: "Sesuai permintaan" },
  { value: "DISCONTINUED", label: "Tidak dipantau / tidak restock" },
];
export default function StockPolicyPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [policyFilter, setPolicyFilter] = useState("ALL");
  const [categoryId, setCategoryId] = useState("");
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [onlyAlerts, setOnlyAlerts] = useState(params.get("filter") === "alert");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ApiData | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [editPolicy, setEditPolicy] = useState<Policy>("AUTO");
  const [editAlert, setEditAlert] = useState(true);
  const [minInput, setMinInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    void api.get<Array<{ id: number; name: string }>>("/categories")
      .then((response) => { if (active) setCategories(response.data || []); })
      .catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search), 350);
    return () => window.clearTimeout(t);
  }, [search]);
  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true); setError("");
    try {
      const response = await api.get<ApiData>("/stock-policies", {
        params: { page, search: debounced, policy: policyFilter, category_id: categoryId || undefined, alert_only: onlyAlerts }, signal,
      });
      if (signal.aborted) return;
      setItems(response.data);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : "Gagal memuat produk.");
    } finally { if (!signal.aborted) setLoading(false); }
  }, [page, debounced, policyFilter, categoryId, onlyAlerts]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void load(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load, version]);
  const rows = useMemo(() => items?.rows || [], [items]);
  const selectedCount = selected.length;
  const allSelected = rows.length > 0 && rows.every((p) => selected.includes(p.id));
  function toggleAll() {
    if (allSelected) setSelected((prev) => prev.filter((id) => !rows.some((p) => p.id === id)));
    else setSelected((prev) => [...new Set([...prev, ...rows.map((p) => p.id)])].slice(0, 200));
  }
  function changeFilter(alert: boolean) {
    setOnlyAlerts(alert); setPage(1); setSelected([]);
    if (alert) setParams({ filter: "alert" }); else setParams({});
  }
  async function applyPolicy() {
    if (selectedCount === 0) { setError("Pilih minimal satu produk."); return; }
    const min = editPolicy === "AUTO" || minInput.trim() === "" ? null : Number(minInput);
    if (min !== null && (!/^\d{1,10}(\.\d{1,2})?$/.test(minInput.trim()) || !Number.isFinite(min))) {
      setError("Minimal stok harus angka positif dengan maksimal dua desimal."); return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await api.put<{ updated: number }>("/stock-policies/bulk", {
        ids: selected, policy: editPolicy, alert_enabled: editPolicy === "ROUTINE" && editAlert,
        min_alert_stock: min,
      });
      setNotice(`${data.updated} produk berhasil diperbarui.`);
      setSelected([]); setVersion((x) => x + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan kebijakan.");
    } finally { setSaving(false); }
  }
  return <main className="studio-inventory live-inventory-page bqfi-controls bqfi-stock-policy space-y-4 text-slate-100">
    <StudioInventoryNav />
    <header className="bqfi-hero rounded-2xl border border-white/10 bg-[#08111f] p-4">
      <h1 className="text-xl font-black">Kebijakan Stok & Notifikasi</h1>
      <p className="mt-2 text-sm text-slate-400">Bubiq memantau stok secara otomatis dari riwayat penjualan. Kamu tidak perlu memilih produk satu per satu. Override Owner tetap tersedia bila diperlukan. Tidak mengubah stok, HPP, FIFO, atau status jual.</p>
      <details className="studio-policy-explanation"><summary>Bagaimana pemantauan otomatis bekerja?</summary><p className="mt-2 text-xs">Produk otomatis dipantau jika ada penjualan pada ≥6 hari dan ≥4 minggu berbeda dalam 90 hari terakhir, serta terjual lagi dalam 30 hari terakhir. Produk dengan histori minim tetap senyap. Evaluasi diperbarui sekitar 5 menit sekali; notifikasi stok tetap digabung tanpa suara.</p></details>
    </header>
    <div className="bqfi-stat-grid" aria-label="Ringkasan produk pada halaman aktif">
      <FocusStat label="Produk di halaman" value={loading || error || !items ? "—" : n(rows.length)} note="Dari hasil filter saat ini" tone="teal" />
      <FocusStat label="Butuh restock di halaman" value={loading || error || !items ? "—" : n(rows.filter((product) => product.is_critical).length)} note="Indikator per halaman, bukan seluruh stok" tone="amber" />
      <FocusStat label="Dipilih untuk diatur" value={n(selectedCount)} note="Maksimal 200 produk per perubahan" tone="blue" />
    </div>
    <section className="bqfi-panel bqfi-policy-table rounded-2xl border border-white/10 bg-[#0a111d] p-3 space-y-3">
      <div className="live-policy-toolbar">
        <div className="live-policy-search flex flex-1 items-center gap-2 rounded-xl border border-white/10 px-3 py-2"><Search size={16}/>
          <input aria-label="Cari nama atau SKU produk" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); setSelected([]); }} placeholder="Cari SKU / nama produk..." className="w-full bg-transparent text-sm outline-none"/>
        </div>
        <select aria-label="Filter kategori produk" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); setSelected([]); }} className="cursor-pointer rounded-xl border border-white/10 bg-[#101c2a] px-3 py-2 text-sm">
          <option value="">Semua kategori</option>{categories.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
        <select aria-label="Filter kebijakan stok" value={policyFilter} onChange={(e) => { setPolicyFilter(e.target.value); setPage(1); setSelected([]); }} className="cursor-pointer rounded-xl border border-white/10 bg-[#101c2a] px-3 py-2 text-sm">
          <option value="ALL">Semua kebijakan</option>{policyOptions.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-xs"><input type="checkbox" checked={onlyAlerts} onChange={(e) => changeFilter(e.target.checked)}/> Perlu dicek</label>
        <button type="button" onClick={() => setVersion((x) => x + 1)} className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs"><RefreshCcw size={14}/> Refresh</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}
      {notice && <p role="status" className="flex items-center gap-2 text-xs text-emerald-300"><CheckCircle2 size={14}/>{notice}</p>}
      <section hidden={selectedCount === 0} className="bqfi-panel bqfi-policy-editor live-policy-editor rounded-2xl border border-white/10 bg-[#0a111d] p-4 space-y-3">
      <h2 className="font-bold">Atur kebijakan untuk pilihan ({selectedCount})</h2>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="space-y-1 text-xs">Kebijakan<select value={editPolicy} onChange={(e) => setEditPolicy(e.target.value as Policy)} className="block cursor-pointer rounded-lg border border-white/10 bg-[#101c2a] px-3 py-2">{policyOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        {editPolicy === "ROUTINE" && <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs"><input type="checkbox" checked={editAlert} onChange={(e) => setEditAlert(e.target.checked)}/> Aktifkan notifikasi</label>}
        {editPolicy !== "AUTO" && <label className="space-y-1 text-xs">Batas minimum (satuan dasar)<input type="number" min="0" step="0.01" value={minInput} onChange={(e) => setMinInput(e.target.value)} placeholder="Kosong = min stok produk" className="block w-48 rounded-lg border border-white/10 bg-[#101c2a] px-3 py-2"/></label>}
        <button type="button" onClick={() => void applyPolicy()} disabled={saving || selectedCount === 0} className="cursor-pointer rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">{saving ? "Menyimpan..." : "Simpan kebijakan"}</button>
      </div>
      <p className="text-xs text-slate-400">Tidak wajib memilih apa pun: semua produk tanpa pengaturan manual sudah memakai mode Otomatis. Pilih produk hanya bila ingin memaksa pantau, mematikan alert, atau mengembalikannya ke mode otomatis. Batas minimum kosong memakai min_stock produk.</p>
    </section>
      <p className="studio-policy-selection-hint">{selectedCount ? `${selectedCount} produk dipilih` : "Pilih produk untuk mengubah kebijakan secara manual."}</p>
      <label className="studio-policy-select-all"><input type="checkbox" checked={allSelected} onChange={toggleAll}/> Pilih semua pada halaman ini</label>
      <div className="bqfi-table-scroll overflow-x-auto"><table className="studio-policy-table w-full min-w-[980px] text-left text-xs" role="table" aria-label="Kebijakan stok per produk">
        <thead><tr className="border-b border-white/10 text-slate-400"><th className="px-2 py-3"><input type="checkbox" aria-label="Pilih semua pada halaman" checked={allSelected} onChange={toggleAll}/></th><th>Produk</th><th>Kategori</th><th>Stok</th><th>Minimal alert</th><th>Kebijakan</th><th>Riwayat 90 hari</th><th>Status</th></tr></thead>
        <tbody role="rowgroup">{rows.map((p) => <tr role="row" key={p.id} className="border-b border-white/5 align-top">
          <td role="cell" data-label="Pilih" className="px-2 py-3"><input type="checkbox" aria-label={`Pilih ${p.name}`} checked={selected.includes(p.id)} onChange={() => setSelected((prev) => prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id].slice(0, 200))}/></td>
          <td role="cell" data-label="Produk" className="py-3 pr-3"><div className="font-semibold">{p.name}</div><div className="text-slate-500">{p.sku}</div></td>
          <td role="cell" data-label="Kategori" className="py-3 pr-3">{p.category}</td><td role="cell" data-label="Stok" className="py-3 pr-3 whitespace-nowrap">{n(p.stock)} {p.base_unit}</td><td role="cell" data-label="Minimal alert" className="py-3 pr-3 whitespace-nowrap">{n(p.effective_min)} {p.base_unit}</td>
          <td role="cell" data-label="Kebijakan" className="py-3 pr-3">{p.policy === "AUTO" ? <><span className="text-cyan-300">Otomatis</span><div className="text-slate-400">{p.effective_policy === "ROUTINE" ? "Terpantau karena rutin terjual" : "Belum cukup pola penjualan"}</div></> : policyOptions.find((o) => o.value === p.policy)?.label || p.policy}{p.policy === "ROUTINE" && <div className="text-slate-400">{p.alert_enabled ? "Alert aktif" : "Alert mati"}</div>}</td>
          <td role="cell" data-label="Riwayat 90 hari" className="py-3 pr-3">{n(p.net_sold_90_days)} {p.base_unit} ({p.outgoing_events_90_days} mutasi){p.policy === "AUTO" && p.effective_policy === "ROUTINE" && <div className="mt-1 text-cyan-300">{p.automatic_sale_days_90} hari jual, {p.automatic_sale_weeks_90} minggu aktif</div>}{p.suggestion && <div className="mt-1 text-amber-300">{p.suggestion === "PERTIMBANGKAN_RUTIN" ? "Saran: jadikan rutin" : "Saran: tinjau kebijakan rutin"}</div>}</td>
          <td role="cell" data-label="Status" className="py-3">{p.is_critical ? <span className="inline-flex items-center gap-1 text-amber-300"><AlertTriangle size={13}/> Perlu restock</span> : <span className="text-slate-500">—</span>}</td>
        </tr>)}{!loading && !error && rows.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-slate-500">Tidak ada produk yang cocok.</td></tr>}</tbody>
      </table></div>
      <div className="flex items-center justify-between text-xs text-slate-400"><span>{loading ? "Memuat..." : error ? "Data belum tersedia" : `${n(items?.total || 0)} produk · ${selectedCount} dipilih`}</span>
        <div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); setSelected([]); }} className="cursor-pointer rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-40">Sebelumnya</button><span>Halaman {page}</span><button type="button" disabled={!items || page * items.page_size >= items.total} onClick={() => { setPage((p) => p + 1); setSelected([]); }} className="cursor-pointer rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-40">Berikutnya</button></div>
      </div>
    </section>
  </main>;
}
