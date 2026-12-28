/**
 * M3C Focus Navigation Bridge. Navigation only: existing App.tsx guards and
 * MainLayout remain authoritative. No network, finance or DB calls here.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight, BarChart3, Boxes, ChevronDown, CircleHelp,
  LayoutDashboard, PackageSearch, ReceiptText, Settings2,
  ShoppingBag, Truck, Users, WalletCards,
} from 'lucide-react';
import { focusGroups, resolveFocusGroup, visibleFocusRoutes, type FocusRole } from './focusRegistry';

type Props = {
  role: FocusRole;
  currentPath: string;
  collapsed: boolean;
  onNavigate: (path: string) => void;
};

const icons = {
  overview: LayoutDashboard,
  pos: ShoppingBag,
  transactions: ReceiptText,
  inventory: Boxes,
  purchasing: Truck,
  people: Users,
  finance: WalletCards,
  insights: BarChart3,
  system: Settings2,
} as const;

export function FocusNavigation({ role, currentPath, collapsed, onNavigate }: Props) {
  const activeGroup = resolveFocusGroup(currentPath);
  const [expandedGroup, setExpandedGroup] = useState<string>(activeGroup);
  const available = useMemo(() => visibleFocusRoutes(role), [role]);
  useEffect(() => setExpandedGroup(activeGroup), [activeGroup]);

  return (
    <div className={`bqf-focus-nav ${collapsed ? 'bqf-focus-nav-condensed' : ''}`}>
      {!collapsed && (
        <div className="bqf-focus-nav-intro">
          <span className="bqf-focus-nav-eyebrow">BUBIQ / WORKSPACE</span>
          <strong>Make every action count.</strong>
          <small>Navigasi terpadu · semua modul tetap tersedia</small>
        </div>
      )}
      <div className="bqf-focus-nav-groups">
        {focusGroups.filter((group) => available.some((r) => r.group === group.id)).map((group) => {
          const Icon = icons[group.id as keyof typeof icons] ?? CircleHelp;
          const routes = available.filter((r) => r.group === group.id && !r.path.includes(':'));
          const isCurrent = activeGroup === group.id;
          const isExpanded = expandedGroup === group.id && !collapsed;
          return (
            <section className="bqf-focus-nav-group" key={group.id}>
              <button
                type="button"
                title={collapsed ? group.label : undefined}
                className={`bqf-focus-nav-group-button ${isCurrent ? 'bqf-current' : ''}`}
                aria-expanded={isExpanded}
                onClick={() => {
                  if (collapsed) { onNavigate(group.route); return; }
                  setExpandedGroup((previous) => previous === group.id ? '' : group.id);
                }}
              >
                <Icon size={18} aria-hidden="true" />
                {!collapsed && <><span>{group.label}</span><ChevronDown size={14} className={isExpanded ? 'bqf-chevron-open' : ''} aria-hidden="true" /></>}
              </button>
              {isExpanded && (
                <div className="bqf-focus-nav-children">
                  {routes.map((route) => (
                    <button
                      type="button"
                      key={route.path}
                      className={`bqf-focus-nav-route ${route.path === currentPath ? 'bqf-route-current' : ''}`}
                      onClick={() => onNavigate(route.path)}
                      aria-current={route.path === currentPath ? 'page' : undefined}
                    >
                      <span>{route.label}</span>
                      {route.path === currentPath ? <span className="bqf-focus-nav-active-dot" aria-hidden="true" /> : <ArrowUpRight size={12} aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {!collapsed && (
        <div className="bqf-focus-nav-info">
          <PackageSearch size={14} />
          <span>Menu tidak mengubah izin akun atau alur transaksi.</span>
        </div>
      )}
    </div>
  );
}
