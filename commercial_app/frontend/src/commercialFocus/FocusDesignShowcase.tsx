/**
 * Interactive design-system preview; uses demo-only local component state.
 * There are NO calls to sales, stock, finance, backend, or PostgreSQL.
 */
import { useMemo, useState } from 'react';
import { Activity, ArrowRight, Box, CalendarClock, CreditCard, Package, Plus, Search, ShoppingCart, Wallet } from 'lucide-react';
import { FocusBadge, FocusButton, FocusField, FocusModal, FocusNotice, FocusPanel, FocusSelect, FocusStat, FocusTable } from './FocusPrimitives';

type DemoProduct = { id: string; name: string; sku: string; stock: number; unit: string; price: number; status: 'Aktif' | 'Rendah' | 'Habis' };
const demoProducts: DemoProduct[] = [
  { id: 'PR-001', name:'Lampu LED 12W', sku:'LED-12-WW', stock:46, unit:'PCS', price:35000, status:'Aktif' },
  { id: 'PR-002', name:'Kabel NYM 2 × 1,5', sku:'NYM-215', stock:8, unit:'M', price:10000, status:'Rendah' },
  { id: 'PR-003', name:'Stop Kontak 3 Lubang', sku:'SK-03', stock:0, unit:'PCS', price:28000, status:'Habis' },
  { id: 'PR-004', name:'Fitting Lampu E27', sku:'FIT-E27', stock:124, unit:'PCS', price:6500, status:'Aktif' },
  { id: 'PR-005', name:'Pipa PVC 3/4', sku:'PVC-075', stock:38, unit:'BATANG', price:32000, status:'Aktif' },
];
const rupiah = (value:number) => 'Rp' + value.toLocaleString('id-ID');

export function FocusDesignShowcase() {
  const [tab, setTab] = useState<'overview'|'inventory'>('overview');
  const [search,setSearch] = useState('');
  const [status,setStatus] = useState('all');
  const [selected,setSelected] = useState<DemoProduct | null>(null);
  const [feedback,setFeedback] = useState('');
  const filtered = useMemo(() => demoProducts.filter(p =>
    (status === 'all' || (status === 'low' ? p.stock < 10 : p.status === status)) &&
    `${p.name} ${p.sku}`.toLocaleLowerCase('id-ID').includes(search.toLocaleLowerCase('id-ID')),
  ), [search,status]);
  return <section className="bqfd-showcase" aria-label="Komponen Focus Design System">
    <div className="bqfd-showcase-title">
      <div><span className="bqfd-overline">M3D / COMPONENT LIBRARY</span><h2>Built for the way retail works.</h2><p>Sistem komponen konsisten untuk setiap modul Bubiq. Berikut contoh dengan data simulasi—bukan data toko sungguhan.</p></div>
      <FocusBadge tone="info">DESIGN PREVIEW</FocusBadge>
    </div>
    <div className="bqfd-tabs" role="tablist" aria-label="Pratinjau workspace">
      <button type="button" role="tab" aria-selected={tab==='overview'} className={tab==='overview'?'bqfd-selected':''} onClick={()=>setTab('overview')}>Overview</button>
      <button type="button" role="tab" aria-selected={tab==='inventory'} className={tab==='inventory'?'bqfd-selected':''} onClick={()=>setTab('inventory')}>Produk & Stok</button>
    </div>
    {tab==='overview' ? <div className="bqfd-tab-view" role="tabpanel">
      <div className="bqfd-stat-grid">
        <FocusStat label="Total transaksi" value="42" delta="+6 dibanding kemarin" note="Demo" icon={<ShoppingCart size={19}/>} />
        <FocusStat label="Penjualan" value="Rp8,45 jt" delta="Hari ini" note="Demo" icon={<Wallet size={19}/>} tone="blue" />
        <FocusStat label="Stok perlu dicek" value="08" delta="Perlu perhatian" note="Demo" icon={<Package size={19}/>} tone="amber" />
        <FocusStat label="Transaksi tertunda" value="03" delta="Belum selesai" note="Demo" icon={<CalendarClock size={19}/>} tone="neutral" />
      </div>
      <div className="bqfd-overview-grid">
        <FocusPanel title="Performance snapshot" description="Visualisasi layout dan hierarki data, bukan laporan nyata." action={<FocusBadge tone="neutral">7 hari</FocusBadge>}>
          <div className="bqfd-chart" aria-label="Grafik dekoratif contoh, bukan data penjualan">
            {[28,48,37,69,51,82,64].map((height,index) => <div key={index} className="bqfd-bar-track"><span className="bqfd-bar" style={{height:`${height}%`}}/><small>{['S','S','R','K','J','S','M'][index]}</small></div>)}
          </div>
          <div className="bqfd-chart-foot"><span><Activity size={14}/> Contoh analitik</span><span>Angka ilustratif</span></div>
        </FocusPanel>
        <FocusPanel title="Quick actions" description="Aksi per modul dapat dikonfigurasi sesuai peran.">
          <div className="bqfd-quick-actions">
            {[{icon:<ShoppingCart size={18}/>,label:'Transaksi Baru'},{icon:<Package size={18}/>,label:'Kelola Stok'},{icon:<CreditCard size={18}/>,label:'Lihat Piutang'}].map((a,i) =>
              <button key={i} type="button" onClick={()=>setFeedback(`Contoh aksi: ${a.label}. Belum terhubung ke sistem.`)}>{a.icon}<span>{a.label}</span><ArrowRight size={15}/></button>)}
          </div>
          {feedback && <p className="bqfd-demo-feedback" role="status">{feedback}</p>}
        </FocusPanel>
      </div>
    </div> : <div className="bqfd-tab-view" role="tabpanel">
      <FocusPanel title="Inventory workspace" description="Contoh tabel, filter, pencarian, status, dan detail produk." action={<FocusButton variant="primary" icon={<Plus size={15}/>} onClick={()=>setFeedback('Tambah produk adalah contoh UI; belum tersambung ke database.')}>Tambah produk</FocusButton>}>
        <div className="bqfd-toolbar">
          <div className="bqfd-search"><Search size={17}/><FocusField label="Cari produk" id="bqfd-demo-search" placeholder="Nama / SKU…" value={search} onChange={event=>setSearch(event.target.value)} /></div>
          <FocusSelect label="Status stok" id="bqfd-demo-status" value={status} onChange={event=>setStatus(event.target.value)} options={[{value:'all',label:'Semua status'},{value:'low',label:'Stok ≤ 9'},{value:'Aktif',label:'Aktif'},{value:'Habis',label:'Habis'}]} />
        </div>
        <FocusTable<DemoProduct> rows={filtered} onSelect={setSelected} columns={[
          {key:'name',label:'Produk',render:p=><div className="bqfd-product-cell"><span className="bqfd-product-icon"><Box size={16}/></span><div><strong>{p.name}</strong><small>{p.sku}</small></div></div>},
          {key:'stock',label:'Stok',render:p=><span>{p.stock} {p.unit}</span>},
          {key:'price',label:'Harga',align:'right',render:p=><span className="bqfd-money">{rupiah(p.price)}</span>},
          {key:'status',label:'Status',render:p=><FocusBadge tone={p.status==='Aktif'?'success':p.status==='Rendah'?'warning':'danger'}>{p.status}</FocusBadge>},
        ]}/>
        {feedback && <p className="bqfd-demo-feedback" role="status">{feedback}</p>}
      </FocusPanel>
    </div>}
    <div className="bqfd-showcase-foot">
      <FocusNotice title="Preview tanpa transaksi">Semua angka dan tombol hanya untuk evaluasi desain. Alur POS, piutang, FIFO, retur, dan Finance yang asli belum diganti oleh komponen ini.</FocusNotice>
      <div className="bqfd-token-chips"><span><i style={{background:'#0c1519'}}/> Base</span><span><i style={{background:'#192a2e'}}/> Surface</span><span><i style={{background:'#56dbc3'}}/> Teal</span><span><i style={{background:'#5f9eee'}}/> Accent</span></div>
    </div>
    <FocusModal open={selected !== null} onClose={()=>setSelected(null)} title="Detail produk (demo)" description="Komponen modal yang akan digunakan ulang pada halaman sebenarnya." footer={<FocusButton variant="primary" onClick={()=>setSelected(null)}>Tutup preview</FocusButton>}>
      {selected && <div className="bqfd-modal-details"><p><span>Nama produk</span><strong>{selected.name}</strong></p><p><span>SKU</span><strong>{selected.sku}</strong></p><p><span>Stok</span><strong>{selected.stock} {selected.unit}</strong></p><p><span>Harga jual</span><strong>{rupiah(selected.price)}</strong></p></div>}
    </FocusModal>
  </section>;
}
