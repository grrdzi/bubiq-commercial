import { BarChart3, CalendarDays, ClipboardList, PackageSearch, Settings, Users, Wallet, History, ShieldCheck } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuthStore } from "../store/authStore";

const sections = {
  insights: [["/reports", "Laporan", BarChart3], ["/periodic-sales", "Penjualan periodik", CalendarDays], ["/owner-daily-brief", "Ringkasan harian", ClipboardList], ["/ai-recommendations", "Rekomendasi stok", PackageSearch]],
  admin: [["/settings", "Pengaturan", Settings], ["/users", "Akun pengguna", Users], ["/payroll", "Karyawan", Wallet], ["/activity-logs", "Audit", History], ["/health-check", "Kesehatan sistem", ShieldCheck]],
} as const;
export default function StudioSectionNav({ group }: { group: keyof typeof sections }) {
  const role = useAuthStore(state => state.user?.role);
  if (role !== "OWNER") return null;
  return <nav className="studio-section-nav" aria-label={group === "insights" ? "Laporan dan analisis" : "Administrasi"}>
    {sections[group].map(([path, label, Icon]) => <NavLink key={path} to={path} end><Icon size={16} aria-hidden="true" /><span>{label}</span></NavLink>)}
  </nav>;
}
