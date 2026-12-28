import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, ArrowUpRight, Command, Menu, Search, Settings2, X } from 'lucide-react';
import { focusGroups, focusRoutes, resolveFocusGroup, searchFocusRoutes, visibleFocusRoutes, type FocusRole } from './focusRegistry';
import './focus-shell.css';

type Props = {
  role: FocusRole;
  currentPath: string;
  storeName: string;
  userName?: string;
  children: ReactNode;
  onNavigate: (path: string) => void;
};

/**
 * UI shell only; no business endpoints, auth decisions or database writes.
 * Not yet mounted in App.tsx. Existing features stay on existing routes.
 */
export function FocusShell({role,currentPath,storeName,userName,children,onNavigate}:Props) {
  const [searchOpen,setSearchOpen] = useState(false);
  const [filter,setFilter] = useState('');
  const [sidebarOpen,setSidebarOpen] = useState(false);
  const currentGroup = resolveFocusGroup(currentPath);
  const navigable = useMemo(()=>visibleFocusRoutes(role),[role]);
  const activeGroup = focusGroups.find(g=>g.id===currentGroup);
  const results = useMemo(()=>searchFocusRoutes(filter,role),[filter,role]);
  const pageTitle = focusRoutes.find(r=>r.path===currentPath)?.label || activeGroup?.label || 'Workspace';
  const navigate=(path:string)=>{onNavigate(path);setSearchOpen(false);setSidebarOpen(false);setFilter('');};
  useEffect(()=>{
    function shortcuts(e:KeyboardEvent){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault();setSearchOpen(v=>!v);
      }
      if(e.key==='Escape'){setSearchOpen(false);setSidebarOpen(false);}
    }
    document.addEventListener('keydown',shortcuts);
    return ()=>document.removeEventListener('keydown',shortcuts);
  },[]);
  return <div className="bqf-app">
    <div className="bqf-texture" aria-hidden="true"/>
    <aside className={'bqf-side '+(sidebarOpen?'bqf-open':'')}>
      <div className="bqf-brand"><span className="bqf-brand-mark">B</span><div><strong>BUBIQ</strong><small>RETAIL WORKSPACE</small></div></div>
      <div className="bqf-workspace-label">WORKSPACE <span>01</span></div>
      <nav aria-label="Navigasi aplikasi" className="bqf-nav">
        {focusGroups.filter(g=>navigable.some(r=>r.group===g.id)).map(g=><button key={g.id} type="button" className={'bqf-nav-item '+(currentGroup===g.id?'bqf-active':'')} onClick={()=>navigate(g.route)}>
          <span aria-hidden="true" className="bqf-nav-symbol">{g.id==='overview'?'◈':g.id==='pos'?'▤':g.id==='transactions'?'≡':g.id==='inventory'?'⬡':g.id==='purchasing'?'↗':g.id==='people'?'♙':g.id==='finance'?'◉':g.id==='insights'?'▥':'⚙'}</span>
          <span>{g.label}</span>{currentGroup===g.id&&<span className="bqf-nav-dot"/>}
        </button>)}
      </nav>
      <div className="bqf-subnav" aria-label="Halaman dalam workspace">
        <div className="bqf-subnav-heading">HALAMAN · {activeGroup?.label || 'WORKSPACE'}</div>
        {navigable.filter(r => r.group === currentGroup && !r.path.includes(':')).map(r =>
          <button type="button" key={r.path} className={'bqf-subnav-link '+(r.path === currentPath?'bqf-subnav-current':'')} onClick={()=>navigate(r.path)} title={r.label}>
            <span>{r.label}</span>{r.path === currentPath && <span className="bqf-subnav-current-dot"/>}
          </button>
        )}
      </div>
      <div className="bqf-side-bottom"><div className="bqf-device-indicator"><Activity size={14}/> Sistem Commercial <span>STAGED</span></div><small>Interface foundation · M3A</small></div>
    </aside>
    {sidebarOpen&&<button type="button" className="bqf-side-backdrop" onClick={()=>setSidebarOpen(false)} aria-label="Tutup navigasi"/>}
    <main className="bqf-main">
      <header className="bqf-topbar">
        <div className="bqf-top-left"><button type="button" aria-label="Buka navigasi" className="bqf-mobile-toggle" onClick={()=>setSidebarOpen(s=>!s)}><Menu size={20}/></button>
          <span className="bqf-trail">Workspace</span><span className="bqf-trail-sep">/</span><strong>{pageTitle}</strong></div>
        <div className="bqf-top-right"><button type="button" className="bqf-command" onClick={()=>setSearchOpen(true)}><Search size={15}/><span>Cari halaman, aksi...</span><kbd>Ctrl K</kbd></button>
          <span className="bqf-account"><span className="bqf-account-dot"/> {userName||role}</span></div>
      </header>
      <section className="bqf-content">
        <div className="bqf-heading"><div><div className="bqf-eyebrow">{role==='OWNER'?'OWNER WORKSPACE':'STAFF WORKSPACE'} / {activeGroup?.label.toLocaleUpperCase('id-ID')}</div><h1>{pageTitle}</h1><p>{storeName} <span className="bqf-heading-divider">·</span> Operasional toko</p></div><span className="bqf-mode">FOCUS DESIGN SYSTEM</span></div>
        <div className="bqf-slot">{children}</div>
      </section>
    </main>
    {searchOpen&&<div className="bqf-search-backdrop" role="presentation" onMouseDown={(e)=>{if(e.target===e.currentTarget)setSearchOpen(false);}}>
      <section className="bqf-search-panel" role="dialog" aria-modal="true" aria-label="Cari halaman">
        <div className="bqf-search-field"><Search size={21}/><input autoFocus value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Cari fitur atau halaman…" aria-label="Cari fitur atau halaman"/><button type="button" aria-label="Tutup pencarian" onClick={()=>setSearchOpen(false)}><X size={18}/></button></div>
        <div className="bqf-search-results">{results.length?results.map(r=><button type="button" key={r.path} onClick={()=>navigate(r.path)}><span>{r.label}</span><span className="bqf-search-route">{r.path}<ArrowUpRight size={14}/></span></button>):<div className="bqf-empty">Tidak ada halaman yang cocok.</div>}</div>
        <footer><Command size={14}/> Pilih halaman dengan klik · Tekan Esc untuk tutup</footer>
      </section></div>}
    <nav className="bqf-mobile-bottom" aria-label="Navigasi cepat">
      {focusGroups.filter(g=>g.id==='pos'||g.id==='transactions'||g.id==='inventory'||g.id==='finance').filter(g=>navigable.some(r=>r.group===g.id)).slice(0,4).map(g=><button type="button" key={g.id} className={currentGroup===g.id?'bqf-bottom-active':''} onClick={()=>navigate(g.route)}>{g.id==='pos'?'▤':g.id==='transactions'?'≡':g.id==='inventory'?'⬡':'◉'}<small>{g.label.split(' ')[0]}</small></button>)}
      <button type="button" onClick={()=>setSidebarOpen(true)}><Settings2 size={21}/><small>Menu</small></button>
    </nav>
  </div>;
}
