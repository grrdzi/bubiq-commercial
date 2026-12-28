import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity, BookOpen, Clock, DatabaseBackup, Globe, Palette, Printer, ShieldCheck, Store, UserRound, Users, WalletCards } from "lucide-react";
import "./bubiq-live.css";
import "./live-settings.css";

const groups = [
  { title: "Toko & Profil", items: [
    { id: "STORE", label: "Identitas Nota", icon: Store, path: "/settings?section=STORE" },
    { id: "PROFILE", label: "Profil Saya", icon: UserRound, path: "/settings?section=PROFILE" },
    { id: "PRINTER", label: "Printer & Format Nota", icon: Printer, path: "/settings?section=PRINTER" },
  ] },
  { title: "Tampilan & Preferensi", items: [
    { id: "APPEARANCE", label: "Tampilan & Aksen", icon: Palette, path: "/settings?section=APPEARANCE" },
    { id: "REGIONAL", label: "Regional", icon: Globe, path: "/settings?section=REGIONAL" },
    { id: "SYSTEM_RULES", label: "Aturan Sistem", icon: BookOpen, path: "/settings?section=SYSTEM_RULES" },
  ] },
  { title: "Keamanan & Sistem", items: [
    { id: "SECURITY", label: "Keamanan & Akses", icon: ShieldCheck, path: "/settings?section=SECURITY" },
    { id: "USERS", label: "Manajemen User", icon: Users, path: "/users" },
    { id: "DATA", label: "Data & Backup", icon: DatabaseBackup, path: "/settings?section=DATA" },
    { id: "HEALTH", label: "Kesehatan Sistem", icon: Activity, path: "/health-check" },
    { id: "LOGS", label: "Log Aktivitas", icon: Clock, path: "/activity-logs" },
    { id: "PAYROLL", label: "Karyawan & Gaji", icon: WalletCards, path: "/payroll" },
  ] },
] as const;

// Mounted only beneath existing OWNER routes; navigation is not a permission grant.
export default function LiveSettingsShell({ section, children }: { section: string; children: ReactNode }) {
  return <div className="bubiq-live live-settings">
    <div className="live-settings-title">
      <h1 className="bubiq-display">Pengaturan, Tim &amp; Sistem</h1>
    </div>
    <div className="live-settings-layout">
      <nav className="live-settings-nav" aria-label="Bagian pengaturan">
        {groups.map(group => <div key={group.title} className="live-settings-group">
          <h2>{group.title}</h2>
          {group.items.map(item => {
            const Icon = item.icon;
            return <Link key={item.id} to={item.path} aria-current={item.id === section ? "page" : undefined}>
              <Icon size={17} aria-hidden="true" /><span>{item.label}</span>
            </Link>;
          })}
        </div>)}
      </nav>
      <div className="live-settings-body">{children}</div>
    </div>
  </div>;
}
