import "../components/bubiq-live.css";
import StudioSectionNav from "../components/StudioSectionNav";
import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CalendarDays, Check, RotateCcw, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../api/api';
import { useRememberedListState } from '../hooks/useRememberedListState';

interface Category { id: number; name: string }
interface Row {
  product_id: number; sku: string; name: string; category: string;
  base_unit: string; current_stock: number;
  sold_qty: number; exchange_out_qty: number; returned_qty: number;
  exchange_in_qty: number; net_out_qty: number; events: number;
}
interface Result {
  categories: Category[]; rows: Row[]; page: number; page_size: number;
  total_products: number; total_pages: number; total_events: number;
  quantity_summary_by_unit: {unit: string; sold: number; returned: number; net: number}[];
}
type Filters = { startDate: string; endDate: string; categories: number[]; search: string; page: number };
const fmt = (value: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function period(days: number) {
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - days + 1);
  return { startDate: dayKey(start), endDate: dayKey(today) };
}
const initial: Filters = { ...period(7), categories: [], search: '', page: 1 };
function safeFilters(value: unknown): Filters {
  if (!value || typeof value !== 'object') return initial;
  const object = value as Partial<Filters>;
  return {
    startDate: typeof object.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(object.startDate) ? object.startDate : initial.startDate,
    endDate: typeof object.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(object.endDate) ? object.endDate : initial.endDate,
    categories: Array.isArray(object.categories) ? object.categories.filter((v) => Number.isSafeInteger(v) && v > 0).slice(0, 100) : [],
    search: typeof object.search === 'string' ? object.search.slice(0, 100) : '',
    page: Number.isSafeInteger(object.page) && Number(object.page) > 0 ? Number(object.page) : 1,
  };
}
export default function PeriodicSalesPage() {
  const [filters, setFilters] = useRememberedListState<Filters>('periodic-product-sales', initial, safeFilters);
  const [data, setData] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(filters.search), 350);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  const key = `${filters.startDate}|${filters.endDate}|${filters.categories.join(',')}|${debouncedSearch}|${filters.page}`;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError('');
      void api.get<Result>('/reports/periodic-product-sales', {
        params: { start_date: filters.startDate, end_date: filters.endDate,
          category_ids: filters.categories.join(','), search: debouncedSearch,
          page: filters.page, page_size: 25 },
        signal: controller.signal,
      }).then((result) => {
        if (controller.signal.aborted) return;
        setData(result.data);
        setLoadedKey(key);
        if (result.data.page !== filters.page) setFilters((previous) => ({ ...previous, page: result.data.page }));
      }).catch((cause: unknown) => {
        if (controller.signal.aborted || axios.isCancel(cause)) return;
        setLoadedKey(key);
        setData(null);
        setError(axios.isAxiosError(cause) ? String(cause.response?.data?.message || cause.message) : 'Gagal memuat laporan periodik.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 50);
    return () => { window.clearTimeout(timer); controller.abort(); };
    // `key` captures normalized request parameters, cancel stale requests whenever a filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const selectedNames = useMemo(() => data?.categories.filter((c) => filters.categories.includes(c.id)).map((c) => c.name) || [], [data?.categories, filters.categories]);
  const changeFilter = (value: Partial<Filters>) => setFilters((old) => ({ ...old, ...value, page: 1 }));
  const setPeriod = (days: number) => changeFilter(period(days));
  const toggleCategory = (id: number) => changeFilter({ categories: filters.categories.includes(id) ? filters.categories.filter((x) => x !== id) : [...filters.categories, id] });
  const selectionText = selectedNames.length ? selectedNames.join(', ') : 'Semua kategori';

  const current = loadedKey === key && !loading && !error && debouncedSearch === filters.search ? data : null;
  const isPending = loading || loadedKey !== key || debouncedSearch !== filters.search;
  const summaryUnits = current?.quantity_summary_by_unit ?? [];
  const reset = () => setFilters({ ...period(7), categories: [], search: '', page: 1 });
  const days = Math.round((Date.parse(filters.endDate) - Date.parse(filters.startDate)) / 86400000) + 1;
  return (
    <div className="bubiq-live @container space-y-5 p-4 sm:p-6">
      <StudioSectionNav group="insights" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="bubiq-display text-2xl @2xl:text-[30px] font-bold">Penjualan Periodik</h1><p className="text-[12.5px] text-[var(--b-ink-muted)] mt-1">Telusuri pergerakan penjualan setiap produk menurut periode dan kategori.</p></div>
      </div>
      <div className="bubiq-card bl-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-[11.5px] text-[var(--b-ink-muted)]">Dari tanggal<input type="date" className="bl-input bubiq-mono block mt-1" value={filters.startDate} onChange={e => changeFilter({startDate:e.target.value})}/></label>
            <label className="text-[11.5px] text-[var(--b-ink-muted)]">Sampai tanggal<input type="date" className="bl-input bubiq-mono block mt-1" value={filters.endDate} onChange={e => changeFilter({endDate:e.target.value})}/></label>
            <label className="text-[11.5px] text-[var(--b-ink-muted)] min-w-[160px] flex-auto">Cari produk / SKU<span className="flex items-center gap-2 mt-1 bl-input"><Search size={15}/><input className="min-w-0 w-full bg-transparent outline-none" placeholder="Nama produk atau SKU" value={filters.search} onChange={e => changeFilter({search:e.target.value})}/></span></label>
          </div>
          <button type="button" className="bl-secondary" onClick={reset}><RotateCcw size={14}/>Reset Filter</button>
        </div>
        <div className="flex flex-wrap items-center gap-2"><CalendarDays size={15}/>{([7,14,30,90] as const).map(n => <button type="button" key={n} className="bl-chip" onClick={() => setPeriod(n)}>{n} hari terakhir</button>)}</div>
        <div className="border-t border-[var(--b-border)] pt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11.5px] text-[var(--b-ink-muted)]">Kategori:</span>
          <button type="button" className="bl-chip" onClick={() => setCategoryMenuOpen(v => !v)} aria-expanded={categoryMenuOpen}>{selectionText}</button>
          <button type="button" className="bl-chip" onClick={() => changeFilter({categories:[]})} aria-pressed={filters.categories.length===0}>Semua</button>
          {categoryMenuOpen && (data?.categories ?? []).map(c => <button type="button" key={c.id} className="bl-chip" aria-pressed={filters.categories.includes(c.id)} onClick={() => toggleCategory(c.id)}>{filters.categories.includes(c.id) && <Check size={12} className="inline mr-1"/>}{c.name}</button>)}
          <span className="text-[11.5px] text-[var(--b-ink-muted)]">{filters.categories.length} pilihan · digabung</span>
        </div>
      </div>
      <div className="grid grid-cols-1 @lg:grid-cols-2 @4xl:grid-cols-4 gap-4">
        <div className="bubiq-card bl-card p-4"><p className="text-[11.5px] text-[var(--b-ink-muted)]">Rentang analisis</p><strong className="bubiq-display text-2xl block mt-1">{Number.isFinite(days)&&days>0?days+" hari":"—"}</strong></div>
        <div className="bubiq-card bl-card p-4"><p className="text-[11.5px] text-[var(--b-ink-muted)]">Produk dengan aktivitas</p><strong className="bubiq-mono text-2xl block mt-1">{current?fmt(current.total_products)+" SKU":"—"}</strong></div>
        <div className="bubiq-card bl-card p-4"><p className="text-[11.5px] text-[var(--b-ink-muted)]">Kejadian mutasi</p><strong className="bubiq-mono text-2xl block mt-1">{current?fmt(current.total_events):"—"}</strong></div>
        <div className="bubiq-card bl-card p-4"><p className="text-[11.5px] text-[var(--b-ink-muted)]">Satuan dasar terdata</p><strong className="bubiq-mono text-2xl block mt-1">{current?fmt(summaryUnits.length):"—"}</strong></div>
      </div>
      {!!summaryUnits.length && <details className="bubiq-card bl-card p-4"><summary className="cursor-pointer font-semibold text-[13px]">Ringkasan volume berdasarkan satuan dasar</summary><div className="bl-table-scroll mt-3"><table className="bl-table"><thead><tr><th>Satuan</th><th className="text-right">Terjual + keluar tukar</th><th className="text-right">Retur/void + masuk tukar</th><th className="text-right">Keluar bersih</th></tr></thead><tbody>{summaryUnits.map(u => <tr key={u.unit}><td>{u.unit}</td><td className="text-right">{fmt(u.sold)}</td><td className="text-right">{fmt(u.returned)}</td><td className="text-right">{fmt(u.net)}</td></tr>)}</tbody></table></div></details>}
      <div className="bubiq-card bl-card overflow-hidden">
        <header className="px-5 py-4 border-b border-[var(--b-border)] flex flex-wrap justify-between gap-2"><h2 className="text-[14px] font-semibold">Rincian produk</h2><span className="text-[12px] text-[var(--b-ink-muted)]">Urutan volume keluar dari server · satuan tidak digabung</span></header>
        {isPending ? <p role="status" className="bl-state">Memuat laporan periodik…</p> : error ? <p role="alert" className="bl-state">{error}</p> : !current ? <p className="bl-state">Data belum tersedia.</p> : current.rows.length===0 ? <div className="bl-state"><p>Tidak ada penjualan pada filter ini.</p><button type="button" className="bl-link mt-2" onClick={reset}>Reset filter</button></div> : <>
        <div className="bl-table-scroll"><table className="bl-table"><thead><tr>
          <th>Produk / SKU</th><th>Kategori</th><th className="text-right">Terjual</th><th className="text-right">Keluar Tukar</th><th className="text-right">Retur / Void</th><th className="text-right">Masuk Tukar</th><th className="text-right">Keluar Bersih</th><th className="text-right">Stok Saat Ini</th>
        </tr></thead><tbody>{current.rows.map(row => <tr key={row.product_id}><td><div className="font-semibold">{row.name}</div><div className="bubiq-mono text-[11px] text-[var(--b-ink-muted)]">{row.sku}</div></td><td>{row.category}</td>{[row.sold_qty,row.exchange_out_qty,row.returned_qty,row.exchange_in_qty,row.net_out_qty,row.current_stock].map((v,i) => <td key={i} className={`text-right bubiq-mono ${i===4?"font-bold":""}`}>{fmt(v)} {row.base_unit}</td>)}</tr>)}</tbody></table></div>
        <div className="px-5 py-3 border-t border-[var(--b-border)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--b-ink-muted)]">
          <span>Halaman {current.page} dari {current.total_pages} · {fmt(current.total_products)} produk</span><div className="flex items-center gap-2"><button type="button" aria-label="Halaman sebelumnya" className="bl-secondary" disabled={filters.page<=1} onClick={() => setFilters(old=>({...old,page:old.page-1}))}><ChevronLeft size={16}/></button><span className="bubiq-mono">{current.page} / {current.total_pages}</span><button type="button" aria-label="Halaman berikutnya" className="bl-secondary" disabled={filters.page>=current.total_pages} onClick={() => setFilters(old=>({...old,page:old.page+1}))}><ChevronRight size={16}/></button></div>
        </div></>}
      </div>
      <p className="text-xs text-[var(--b-ink-muted)]">Kuantitas dalam satuan dasar (kabel dan pipa dapat tampil dalam METER). Retur, void dan pertukaran dipisah; stok saat ini bukan stok akhir periode. Ini bukan laporan omzet keuangan, dan tidak memasukkan jasa non-stok.</p>
    </div>
  );
}
