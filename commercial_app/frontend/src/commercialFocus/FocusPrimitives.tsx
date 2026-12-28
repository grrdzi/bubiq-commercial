/**
 * Bubiq Commercial — M3D Focus UI primitives.
 * Pure presentational components. No network, storage, business state, or DB calls.
 * M3D is preview-only until explicit parity migration of operational modules.
 */
import type {
  ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes,
  ReactNode, SelectHTMLAttributes,
} from 'react';
import { AlertTriangle, ArrowUpRight, Inbox, LoaderCircle, X } from 'lucide-react';
import './focus-design-system.css';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  busy?: boolean;
  icon?: ReactNode;
};
export function FocusButton({ variant = 'secondary', busy = false, icon, children, className = '', disabled, ...rest }: ButtonProps) {
  return <button type="button" className={`bqfd-btn bqfd-btn-${variant} ${className}`} disabled={disabled || busy} aria-busy={busy} {...rest}>
    {busy ? <LoaderCircle size={15} className="bqfd-spin" aria-hidden="true" /> : icon}
    <span>{children}</span>
  </button>;
}

type PanelProps = HTMLAttributes<HTMLElement> & { title?: string; description?: string; action?: ReactNode; children: ReactNode; };
export function FocusPanel({ title, description, action, children, className = '', ...rest }: PanelProps) {
  return <section className={`bqfd-panel ${className}`} {...rest}>
    {(title || description || action) && <header className="bqfd-panel-head">
      <div>{title && <h3>{title}</h3>}{description && <p>{description}</p>}</div>
      {action && <div className="bqfd-panel-action">{action}</div>}
    </header>}
    {children}
  </section>;
}

type StatProps = { label: string; value: string; delta?: string; note?: string; icon?: ReactNode; tone?: 'teal' | 'blue' | 'amber' | 'neutral'; };
export function FocusStat({ label, value, delta, note, icon, tone = 'teal' }: StatProps) {
  return <article className={`bqfd-stat bqfd-stat-${tone}`}>
    <div className="bqfd-stat-top"><span>{label}</span>{icon && <span className="bqfd-stat-icon">{icon}</span>}</div>
    <div className="bqfd-stat-value">{value}</div>
    <div className="bqfd-stat-foot">{delta && <span className="bqfd-stat-delta">{delta}</span>}{note && <span>{note}</span>}</div>
  </article>;
}

type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';
export function FocusBadge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return <span className={`bqfd-badge bqfd-badge-${tone}`}>{children}</span>;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; };
export function FocusField({ label, hint, error, id, className = '', ...rest }: FieldProps) {
  return <label className="bqfd-field" htmlFor={id}>
    <span className="bqfd-field-label">{label}</span>
    <input id={id} className={`bqfd-input ${error ? 'bqfd-invalid' : ''} ${className}`} aria-invalid={Boolean(error)} {...rest}/>
    {(error || hint) && <span className={`bqfd-field-hint ${error ? 'bqfd-error' : ''}`}>{error || hint}</span>}
  </label>;
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string; options: ReadonlyArray<{ value: string; label: string }>;
};
export function FocusSelect({ label, options, id, ...rest }: SelectProps) {
  return <label className="bqfd-field" htmlFor={id}>
    <span className="bqfd-field-label">{label}</span>
    <select id={id} className="bqfd-input bqfd-select" {...rest}>
      {options.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

type Column<T> = { key: keyof T & string; label: string; align?: 'left' | 'right'; render?: (row:T)=>ReactNode };
export function FocusTable<T extends { id: string }>({ columns, rows, emptyTitle = 'Belum ada data', onSelect }: {
  columns: ReadonlyArray<Column<T>>; rows: ReadonlyArray<T>; emptyTitle?: string; onSelect?: (row:T)=>void;
}) {
  if (!rows.length) return <FocusEmpty title={emptyTitle} description="Coba sesuaikan pencarian atau filter."/>;
  return <div className="bqfd-table-scroll"><table className="bqfd-table">
    <thead><tr>{columns.map(c => <th scope="col" key={c.key} className={c.align==='right'?'bqfd-text-right':''}>{c.label}</th>)}{onSelect && <th scope="col"><span className="bqfd-sr-only">Detail</span></th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>
      {columns.map(c => <td key={c.key} className={c.align==='right'?'bqfd-text-right':''}>{c.render ? c.render(row) : String(row[c.key] ?? '')}</td>)}
      {onSelect && <td className="bqfd-text-right"><button type="button" className="bqfd-row-action" onClick={()=>onSelect(row)} aria-label={`Buka detail ${row.id}`}><ArrowUpRight size={16}/></button></td>}
    </tr>)}</tbody>
  </table></div>;
}

export function FocusEmpty({ title, description }: { title: string; description?: string }) {
  return <div className="bqfd-empty"><Inbox size={25} aria-hidden="true"/><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export function FocusModal({ title, description, open, onClose, children, footer }: {
  title: string; description?: string; open: boolean; onClose: ()=>void; children: ReactNode; footer?: ReactNode;
}) {
  if (!open) return null;
  return <div className="bqfd-modal-shade" onMouseDown={event => { if(event.target === event.currentTarget) onClose(); }}>
    <section className="bqfd-modal" role="dialog" aria-modal="true" aria-label={title}>
      <header className="bqfd-modal-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><button type="button" onClick={onClose} aria-label="Tutup dialog"><X size={18}/></button></header>
      <div className="bqfd-modal-body">{children}</div>
      {footer && <footer className="bqfd-modal-footer">{footer}</footer>}
    </section>
  </div>;
}

export function FocusNotice({ children, title = 'Perhatian' }: {children: ReactNode; title?:string }) {
  return <div className="bqfd-notice" role="note"><AlertTriangle size={17} aria-hidden="true"/><div><strong>{title}</strong><p>{children}</p></div></div>;
}
