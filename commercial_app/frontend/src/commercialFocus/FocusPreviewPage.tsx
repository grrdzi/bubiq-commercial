/**
 * M3B - Isolated design showroom route; not an operational page.
 * This page never calls sale, finance, inventory, or other mutation APIs.
 * Clicking a page navigates to the existing App.tsx route/MainLayout, preserving features.
 */
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Layers3, LockKeyhole, MousePointer2, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { FocusShell } from './FocusShell';
import { focusGroups, visibleFocusRoutes, type FocusRole } from './focusRegistry';
import { FocusDesignShowcase } from './FocusDesignShowcase';

export default function FocusPreviewPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const role: FocusRole = user?.role === 'OWNER' ? 'OWNER' : 'STAFF';
  const available = visibleFocusRoutes(role);
  const currentPath = role === 'OWNER' ? '/' : '/pos';
  const storeName = 'Bubiq Commercial · Design preview';

  return (
    <FocusShell
      role={role}
      currentPath={currentPath}
      storeName={storeName}
      userName={user?.name || role}
      onNavigate={(path) => navigate(path)}
    >
      <section className="bqf-preview-hero" aria-label="Pratinjau desain Bubiq Focus">
        <div className="bqf-preview-glow" aria-hidden="true" />
        <div className="bqf-preview-copy">
          <span className="bqf-preview-kicker">BUBIQ FOCUS · M3B DESIGN SHOWROOM</span>
          <h2>One workspace.<br/><em>Every capability.</em></h2>
          <p>Menata ulang pengalaman Bubiq tanpa mengurangi kemampuan lama. Seluruh transaksi tetap memakai layout lama sampai audit dan integrasi dinyatakan aman.</p>
          <span className="bqf-preview-chip"><LockKeyhole size={13} /> Read-only preview · Bukan aplikasi operasional</span>
        </div>
        <div className="bqf-preview-art" aria-hidden="true"><div/><div/><div/></div>
      </section>

      <FocusDesignShowcase />

      <div className="bqf-preview-section-head">
        <div><span>WORKSPACE DIRECTORY</span><h3>Seluruh modul, satu sistem.</h3></div>
        <small>{available.filter(r => !r.path.includes(':')).length} halaman navigasi tersedia untuk {role}</small>
      </div>
      <div className="bqf-preview-grid">
        {focusGroups.filter(g => available.some(r => r.group === g.id)).map((group, index) => {
          const routes = available.filter(r => r.group === group.id && !r.path.includes(':'));
          return <article className="bqf-preview-card" key={group.id}>
            <div className="bqf-preview-card-top"><span className="bqf-preview-card-number">{String(index + 1).padStart(2, '0')}</span><Layers3 size={16}/></div>
            <h4>{group.label}</h4>
            <p>{routes.length} halaman tersedia</p>
            <div className="bqf-preview-card-links">
              {routes.slice(0, 4).map(r => <button type="button" key={r.path} onClick={() => navigate(r.path)}>{r.label}<ArrowRight size={12}/></button>)}
              {routes.length > 4 && <span>+{routes.length - 4} halaman lainnya melalui navigasi dan Ctrl+K</span>}
            </div>
          </article>;
        })}
      </div>

      <section className="bqf-preview-footer">
        <div><CheckCircle2 size={18}/><span>Route operasional lama tetap tersedia</span></div>
        <div><ShieldCheck size={18}/><span>Hak akses Owner / Staff tetap divalidasi oleh App.tsx dan backend</span></div>
        <div><MousePointer2 size={18}/><span>Klik modul untuk membuka halaman Bubiq yang sudah ada</span></div>
      </section>
    </FocusShell>
  );
}
