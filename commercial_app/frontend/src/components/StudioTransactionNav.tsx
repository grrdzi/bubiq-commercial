import { ReceiptText, ArrowLeftRight, ShieldAlert, Archive } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuthStore } from "../store/authStore";

/** Existing OWNER routes only. Navigation does not fetch or combine transaction data. */
const links = [
  { path: "/sales", label: "Riwayat nota", icon: ReceiptText },
  { path: "/returnexchangehistory", label: "Retur & exchange", icon: ArrowLeftRight },
  { path: "/quarantine", label: "Karantina", icon: ShieldAlert },
  { path: "/exchanges/legacy/quarantine", label: "Karantina legacy", icon: Archive },
] as const;

export default function StudioTransactionNav() {
  const role = useAuthStore(state => state.user?.role);
  if (role !== "OWNER") return null;
  return (
    <nav className="studio-transaction-nav" aria-label="Navigasi transaksi">
      {links.map(({path,label,icon: Icon}) => <NavLink key={path} to={path} end><Icon size={16} aria-hidden="true" /><span>{label}</span></NavLink>)}
    </nav>
  );
}
