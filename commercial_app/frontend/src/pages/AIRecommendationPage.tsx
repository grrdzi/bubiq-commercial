import "../components/bubiq-live.css";
import StudioSectionNav from "../components/StudioSectionNav";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Boxes, CircleDollarSign, RefreshCw, TrendingDown, TrendingUp, ShieldAlert, Info, ArrowRight, X } from "lucide-react";
import api from "../api/api";
import axios from "axios";
import { Link } from "react-router-dom";

type RecommendationItem = {
  product_id: number; sku: string; name: string; category: string;
  base_unit: string; stock: number; min_stock: number;
  selling_price: number | null; margin_percent: number | null;
  sold_qty_30_days: number; sold_qty_90_days: number;
  stock_coverage_days: number | null; days_since_last_sold: number | null;
  suggested_restock_qty: number; suggested_pack_qty: number | null;
  suggested_pack_unit: string | null; pack_conversion: number | null;
  outgoing_events_90_days: number; suggested_price?: number;
  cost_price?: number; consumption_cost_90?: number; inventory_cost_proxy?: number;
  abc?: "A" | "B" | "C" | "?"; xyz?: "X" | "Y" | "Z" | "?";
  recommendation: string;
};
type IntelligenceAction = RecommendationItem & {
  action: "REVIEW_RESTOCK" | "VERIFY_DEMAND" | "REVIEW_IDLE_STOCK";
  priority: number;
  reason: string;
  data_quality: "MODERATE" | "LIMITED";
  estimated_cost: number | null;
};
type IntelligenceBoard = {
  version: string;
  calculated_at: string;
  summary: {
    actions_total: number; restock_review: number; verify_demand: number;
    idle_stock_review: number; indicative_restock_cost: number;
    cost_estimate_incomplete: boolean;
  };
  top_actions: IntelligenceAction[];
  action_lists?: Record<IntelligenceAction["action"], IntelligenceAction[]>;
  notes: string[];
};
type ResponseData = {
  intelligence?: IntelligenceBoard;
  summary: { restock_recommendation_count: number; fast_moving_count: number;
    slow_moving_count: number; dead_stock_count: number; pricing_opportunity_count: number };
  assumptions: { supplier_lead_days: number; safety_days: number; target_days: number };
  restockRecommendation: RecommendationItem[]; fastMoving: RecommendationItem[];
  slowMoving: RecommendationItem[]; deadStock: RecommendationItem[];
  pricingOpportunity: RecommendationItem[];
};
const number = (value: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value);
const rupiah = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);

function Summary({ label, value, Icon }: { label: string; value: number; Icon: typeof Boxes }) {
  return <div className="bubiq-card bl-card p-3.5"><div className="flex items-center gap-2 text-[11.5px] text-[var(--b-ink-muted)]"><Icon size={15}/>{label}</div><div className="bubiq-mono text-2xl font-bold mt-1">{number(value)}</div></div>;
}

function ActionBoard({ board }: { board: IntelligenceBoard }) {
  const [selected, setSelected] = useState<IntelligenceAction | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState<"ALL" | IntelligenceAction["action"]>("ALL");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const selectedActions = filter === "ALL" ? board.top_actions : (board.action_lists?.[filter] || []);
  const categories = [...new Set(selectedActions.map(a => a.category))].sort();
  const matching = selectedActions.filter(a => !category || a.category === category);
  const totalPages = Math.max(1, Math.ceil(matching.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleActions = matching.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const statuses: Record<IntelligenceAction["action"], { label: string; color: string }> = {
    REVIEW_RESTOCK: { label: "Tinjau Restock", color: "var(--b-danger)" },
    VERIFY_DEMAND: { label: "Verifikasi Permintaan", color: "var(--b-warning)" },
    REVIEW_IDLE_STOCK: { label: "Evaluasi Stok Diam", color: "var(--b-ink-secondary)" },
  };
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (selected && !el.open) el.showModal();
    if (!selected && el.open) el.close();
    return () => {if(el.open) el.close();};
  }, [selected]);
  function choose(value: typeof filter) {setFilter(value);setCategory("");setPage(1);setSelected(null);}
  const qty = (item: IntelligenceAction) => number(item.stock)+" "+item.base_unit;
  const cover = (item: IntelligenceAction) => item.stock_coverage_days === null ? "Belum terukur" : number(item.stock_coverage_days)+" hari";
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="bubiq-display text-xl font-bold">Perlu perhatian</h2><p className="text-[12px] text-[var(--b-ink-muted)]">Data: {new Date(board.calculated_at).toLocaleString("id-ID")} · keputusan tetap oleh Owner</p></div>
      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--b-warning)]"><ShieldAlert size={15}/>Review manual</span>
    </div>
    <div className="grid grid-cols-2 @4xl:grid-cols-4 gap-3">
      {([
        ["REVIEW_RESTOCK","Tinjau restock",board.summary.restock_review],
        ["VERIFY_DEMAND","Verifikasi permintaan",board.summary.verify_demand],
        ["REVIEW_IDLE_STOCK","Evaluasi stok diam",board.summary.idle_stock_review],
      ] as const).map(([value,label,count]) => <button type="button" key={value} className="bubiq-card bl-card p-3.5 text-left cursor-pointer" aria-pressed={filter===value} onClick={()=>choose(value)}><div className="text-[11px] text-[var(--b-ink-muted)]">{label}</div><div className="bubiq-mono text-2xl font-bold mt-1" style={{color:statuses[value].color}}>{number(count)}</div></button>)}
      <div className="bubiq-card bl-card p-3.5"><div className="text-[11px] text-[var(--b-ink-muted)]">Indikasi biaya restock</div><div className="bubiq-mono text-xl font-bold mt-1 break-words">{rupiah(board.summary.indicative_restock_cost)}</div>{board.summary.cost_estimate_incomplete && <p className="text-[11px] text-[var(--b-warning)]">Sebagian HPP belum tersedia.</p>}</div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <div className="bl-segment" aria-label="Jenis rekomendasi">{(["ALL","REVIEW_RESTOCK","VERIFY_DEMAND","REVIEW_IDLE_STOCK"] as const).map(value=><button type="button" key={value} aria-pressed={filter===value} onClick={()=>choose(value)}>{value==="ALL"?"Prioritas utama":statuses[value].label}</button>)}</div>
      <select className="bl-input" aria-label="Kategori produk" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">Semua kategori</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select>
    </div>
    <p className="text-[12px] text-[var(--b-ink-muted)]">{filter==="ALL"?"Maksimal 10 tindakan prioritas. Gunakan kategori tindakan untuk melihat daftar lengkap.":`Menampilkan ${visibleActions.length} dari ${matching.length} kandidat.`}</p>
    {filter!=="ALL" && !board.action_lists && <p role="alert" className="bl-state">Daftar lengkap belum tersedia pada versi backend ini.</p>}
    {visibleActions.length===0 ? <div className="bubiq-card bl-card bl-state">Tidak ada rekomendasi sesuai filter ini. Belum tentu seluruh stok aman; periksa kelengkapan histori.</div> :
      <div className="grid grid-cols-1 @2xl:grid-cols-2 @4xl:grid-cols-3 gap-4">{visibleActions.map(item=>
        <article key={item.product_id} className="bubiq-card bl-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold"><span style={{color:statuses[item.action].color}}>{statuses[item.action].label}</span><span className="bubiq-mono text-[var(--b-ink-muted)]">Prioritas {number(item.priority)}</span></div>
            <div><h3 className="bubiq-display text-[16px] font-bold leading-snug">{item.name}</h3><p className="text-[11px] text-[var(--b-ink-muted)]">{item.sku} · {item.category} · {item.abc||"?"}{item.xyz||"?"}</p></div>
            <p className="text-[12.5px] leading-relaxed text-[var(--b-ink-secondary)]">{item.reason}</p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="p-3 rounded-[var(--b-radius)] bg-[var(--b-surface-alt)]"><div className="text-[10.5px] text-[var(--b-ink-muted)]">Stok saat ini</div><strong className="bubiq-mono text-[12.5px]">{qty(item)}</strong></div>
              <div className="p-3 rounded-[var(--b-radius)] bg-[var(--b-surface-alt)]"><div className="text-[10.5px] text-[var(--b-ink-muted)]">Perkiraan cukup</div><strong className="bubiq-mono text-[12.5px]">{cover(item)}</strong></div>
            </div>
            {item.action==="REVIEW_RESTOCK" && <p className="text-[12px] font-semibold">Hitungan awal: {number(item.suggested_restock_qty)} {item.base_unit}</p>}
            {item.data_quality==="LIMITED" && <p className="text-[11px] text-[var(--b-warning)]">Kualitas data terbatas — verifikasi sebelum bertindak.</p>}
          </div>
          <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-[var(--b-border)]"><button type="button" onClick={()=>setSelected(item)} className="bl-link"><Info size={14}/>Lihat Info</button><Link to="/stock-policies" className="bl-link">Kebijakan stok <ArrowRight size={14}/></Link></div>
        </article>
      )}</div>}
    {totalPages>1 && <div className="flex items-center justify-between gap-2 text-[12px]"><button type="button" className="bl-secondary" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Sebelumnya</button><span>{currentPage} / {totalPages}</span><button type="button" className="bl-secondary" disabled={currentPage>=totalPages} onClick={()=>setPage(currentPage+1)}>Berikutnya</button></div>}
    <details className="bubiq-card bl-card p-4 text-[12px]"><summary className="cursor-pointer font-semibold">Batasan &amp; metode perhitungan</summary><ul className="mt-2 list-disc pl-5 space-y-1 text-[var(--b-ink-muted)]">{board.notes.map(note=><li key={note}>{note}</li>)}</ul></details>
    <dialog className="bl-drawer" ref={dialog} aria-labelledby="bl-advice-title" onCancel={e=>{e.preventDefault();setSelected(null);}} onClick={e=>{if(e.target===e.currentTarget)setSelected(null);}}>
      {selected && <div className="h-full flex flex-col">
        <header className="px-5 py-4 border-b border-[var(--b-border)] flex items-start justify-between gap-3"><div><p className="bubiq-mono text-[11px] text-[var(--b-ink-muted)]">{selected.sku} · {selected.category}</p><h3 id="bl-advice-title" className="bubiq-display text-lg font-bold">{selected.name}</h3></div><button type="button" className="bl-secondary" aria-label="Tutup panel" onClick={()=>setSelected(null)}><X size={17}/></button></header>
        <div className="flex-1 overflow-auto px-5 py-5 space-y-4 text-[13px]">
          <h4 className="font-bold" style={{color:statuses[selected.action].color}}>{statuses[selected.action].label}</h4><p>{selected.reason}</p>
          <dl className="space-y-3 p-4 rounded-[var(--b-radius)] bg-[var(--b-surface-alt)]">
            {[
              ["Stok",qty(selected)],["Ketahanan stok",cover(selected)],["Keluar bersih 30 hari",number(selected.sold_qty_30_days)+" "+selected.base_unit],["Keluar bersih 90 hari",number(selected.sold_qty_90_days)+" "+selected.base_unit],["Kualitas data",selected.data_quality==="MODERATE"?"Sedang":"Terbatas"],["Klasifikasi ABC / XYZ",(selected.abc||"?")+" / "+(selected.xyz||"?")]
            ].map(([label,value])=><div key={label} className="flex justify-between gap-3"><dt className="text-[var(--b-ink-muted)]">{label}</dt><dd className="bubiq-mono font-semibold text-right">{value}</dd></div>)}
          </dl>
          {selected.action==="REVIEW_RESTOCK" ? <p>Indikasi biaya: {selected.estimated_cost===null?"Belum tersedia":rupiah(selected.estimated_cost)}. Periksa PO berjalan, stok teralokasi, MOQ dan supplier sebelum membeli.</p>:<p>Belum ada jumlah pembelian yang disetujui. Periksa histori dan kondisi produk.</p>}
          <p className="text-[12px] text-[var(--b-ink-muted)]">ABC = perkiraan nilai konsumsi 90 hari (bukan HPP FIFO). XYZ = variasi penjualan per 30 hari (indikatif).</p>
        </div>
        <footer className="px-5 py-4 flex justify-end gap-2 border-t border-[var(--b-border)]"><button type="button" className="bl-secondary" onClick={()=>setSelected(null)}>Tutup</button><Link className="bl-primary" to="/stock-policies" onClick={()=>setSelected(null)}>Kebijakan stok</Link></footer>
      </div>}
    </dialog>
  </section>;
}

function Table({ title, items, kind }: { title: string; items: RecommendationItem[]; kind: "restock" | "fast" | "slow" | "dead" | "price" }) {
  return <details className="bubiq-card bl-card p-4">
    <summary className="cursor-pointer font-semibold text-[14px]">{title} <span className="text-[12px] font-normal text-[var(--b-ink-muted)]">· {items.length} ditampilkan (maks. 30)</span></summary>
    <div className="bl-table-scroll mt-3"><table className="bl-table">
      <thead><tr className="text-[var(--b-ink-muted)]">
        <th className="px-2 py-3">Produk</th><th className="px-2 py-3">Kategori</th>
        <th className="px-2 py-3 text-right">Stok</th>
        <th className="px-2 py-3 text-right">Net 30 hari</th>
        <th className="px-2 py-3 text-right">Net 90 hari</th>
        <th className="px-2 py-3 text-right">Ketahanan</th>
        <th className="px-2 py-3">Catatan</th>
      </tr></thead><tbody>
        {items.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-[var(--b-ink-muted)]">Tidak ada produk yang memenuhi kriteria.</td></tr>}
        {items.map((item) => <tr key={item.product_id} className="align-top">
          <td className="px-2 py-3"><div className="font-bold text-[var(--b-ink)]">{item.name}</div><div className="mt-1 text-[10px] text-[var(--b-ink-muted)]">{item.sku}</div></td>
          <td className="px-2 py-3">{item.category}</td>
          <td className="px-2 py-3 text-right whitespace-nowrap">{number(item.stock)} {item.base_unit}</td>
          <td className="px-2 py-3 text-right whitespace-nowrap">{number(item.sold_qty_30_days)} {item.base_unit}</td>
          <td className="px-2 py-3 text-right whitespace-nowrap">{number(item.sold_qty_90_days)} {item.base_unit}</td>
          <td className="px-2 py-3 text-right whitespace-nowrap">{item.stock_coverage_days === null ? "Belum terukur" : `${number(item.stock_coverage_days)} hari`}</td>
          <td className="max-w-[280px] px-2 py-3">
            <div>{item.recommendation}</div>
            {kind === "restock" && item.suggested_restock_qty > 0 && <div className="mt-1 font-bold text-[var(--b-accent)]">
              Saran tambahan: {number(item.suggested_restock_qty)} {item.base_unit}
              {item.suggested_pack_qty !== null && item.suggested_pack_unit && <div className="text-xs text-[var(--b-ink-muted)]">Alternatif pembelian: {number(item.suggested_pack_qty)} {item.suggested_pack_unit} × {number(item.pack_conversion || 0)} {item.base_unit}</div>}
            </div>}
            {kind === "price" && item.suggested_price !== undefined && <div className="mt-1 font-bold text-[var(--b-warning)]">Harga referensi satuan dasar: {rupiah(item.suggested_price)} / {item.base_unit}<div className="font-medium text-[var(--b-ink-muted)]">Harga sekarang: {item.selling_price === null ? "—" : rupiah(item.selling_price)} · Margin referensi: {item.margin_percent?.toFixed(1)}%</div></div>}
          </td>
        </tr>)}
      </tbody></table></div>
  </details>;
}

export default function AIRecommendationPage() {
  const [data, setData] = useState<ResponseData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const response = await api.get<ResponseData>("/ai-recommendations", { timeout: 30000 });
      if (!response.data?.assumptions || !response.data?.summary) throw new Error("Versi API rekomendasi belum sesuai. Restart backend.");
      setData(response.data);
    } catch (caught) {
      setData(null);
      if (axios.isAxiosError(caught)) {
        const status = caught.response?.status;
        const body: unknown = caught.response?.data;
        const code = body && typeof body === "object" && "error_code" in body &&
          typeof body.error_code === "string" ? body.error_code : "";
        if (status === 401 || status === 403) {
          setError(`Akses ditolak (HTTP ${status}). Silakan cek sesi login dan izin OWNER.`);
        } else if (status === 500) {
          setError(`Perhitungan rekomendasi gagal di backend (HTTP 500${code ? `, kode ${code}` : ""}). Periksa backend.log untuk penyebab sebenarnya.`);
        } else if (caught.code === "ECONNABORTED" || caught.code === "ETIMEDOUT") {
          setError("Permintaan rekomendasi melewati 30 detik. Periksa performa query atau koneksi database.");
        } else if (!caught.response) {
          setError("Tidak dapat menghubungi backend. Periksa koneksi database / server dan coba Refresh.");
        } else {
          setError(`Gagal memuat rekomendasi (HTTP ${status || "?"}).`);
        }
      } else {
        setError(caught instanceof Error ? caught.message : "Gagal memuat rekomendasi.");
      }
      console.error("AI Recommendation gagal:", caught instanceof Error ? caught.message : "Unknown error");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void fetchData(); }, 0); return () => window.clearTimeout(timer); }, [fetchData]);
  return <main className="bubiq-live @container space-y-5 p-4 sm:p-6">
      <StudioSectionNav group="insights" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="bubiq-display text-2xl @2xl:text-[30px] font-bold">Inventory Advisor</h1><p className="text-[12.5px] text-[var(--b-ink-muted)] mt-1">Ringkasan pergerakan stok yang dapat ditinjau sebelum mengambil keputusan.</p></div>
        <div className="flex flex-wrap gap-2"><Link to="/stock-policies" className="bl-secondary">Kebijakan stok</Link><button type="button" disabled={loading} onClick={()=>void fetchData()} className="bl-primary"><RefreshCw size={15}/>Perbarui</button></div>
      </div>
      <div className="bubiq-card bl-card p-4 text-[12px] text-[var(--b-ink-secondary)]"><strong className="block mb-1">Produk toko · metode saat ini</strong>Analisis memakai respons backend yang sudah tersedia. Profil perilaku baru, ADS saat stok tersedia, ROP, MOQ dan sisa potongan belum diaktifkan pada data nyata.</div>
      {loading && <p role="status" className="bl-state">Menghitung rekomendasi...</p>}
      {!loading && error && <p role="alert" className="bl-state">{error}</p>}
      {!loading && data && <>
      {data.intelligence ? <ActionBoard board={data.intelligence}/> : <p className="bl-state">Ringkasan tindakan prioritas belum tersedia pada versi backend ini.</p>}
      <h2 className="bubiq-display text-lg font-bold">Analisis persediaan · rincian</h2>
      <section className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-5 gap-3">
        <Summary label="Restock" value={data.summary.restock_recommendation_count} Icon={Boxes} />
        <Summary label="Fast Moving" value={data.summary.fast_moving_count} Icon={TrendingUp} />
        <Summary label="Slow Moving" value={data.summary.slow_moving_count} Icon={TrendingDown} />
        <Summary label="Dead Stock" value={data.summary.dead_stock_count} Icon={AlertTriangle} />
        <Summary label="Peluang Harga" value={data.summary.pricing_opportunity_count} Icon={CircleDollarSign} />
      </section>
      <p className="text-[12px] text-[var(--b-ink-muted)]">Penjualan bersih 30/90 hari termasuk retur, void dan exchange. Asumsi saat ini: {data.assumptions.supplier_lead_days} hari pengiriman + {data.assumptions.safety_days} hari cadangan. Jumlah dalam satuan dasar; periksa supplier dan FIFO sebelum bertindak.</p>
      <Table title="Prioritas Restock" items={data.restockRecommendation} kind="restock" />
      <Table title="Produk Sering Terjual" items={data.fastMoving} kind="fast" />
      <Table title="Produk Lambat" items={data.slowMoving} kind="slow" />
      <Table title="Belum Ada Penjualan dalam 90 Hari" items={data.deadStock} kind="dead" />
      <Table title="Peluang Evaluasi Harga (Satuan Dasar)" items={data.pricingOpportunity} kind="price" />
    </>}
  </main>;
}
