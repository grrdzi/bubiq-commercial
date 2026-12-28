import { Wallet, Truck } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
export default function StudioDebtNav() {
  const role = useAuthStore(state => state.user?.role);
  if (role !== "OWNER") return null;
  return <nav className="studio-debt-nav" aria-label="Hutang dan piutang">
    <NavLink to="/customer-debts" end><Wallet size={16} aria-hidden="true" /> Piutang pelanggan</NavLink>
    <NavLink to="/supplier-debts" end><Truck size={16} aria-hidden="true" /> Hutang supplier</NavLink>
  </nav>;
}
