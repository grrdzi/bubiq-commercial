import { NavLink } from "react-router-dom";
import { WalletCards, Banknote, ClipboardCheck } from "lucide-react";
import "./live-money.css";

const views = [
  { path: "/finance", label: "Akun & Mutasi", Icon: WalletCards },
  { path: "/cash", label: "Kas Harian", Icon: Banknote },
  { path: "/cash/review", label: "Review Sesi", Icon: ClipboardCheck },
] as const;

// Each target is already protected by its existing OWNER RoleRoute.
export default function LiveFinanceNav() {
  return <nav className="live-money-nav" aria-label="Keuangan & kas harian">
    {views.map(({ path, label, Icon }) => (
      <NavLink key={path} to={path} end>
        <Icon size={16} aria-hidden="true" />
        <span>{label}</span>
      </NavLink>
    ))}
  </nav>;
}
