import { ReceiptText, Truck, Undo2, Wallet } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
const links = [
  { path: "/purchases", label: "Pembelian", icon: ReceiptText },
  { path: "/suppliers", label: "Supplier", icon: Truck },
  { path: "/supplier-returns", label: "Retur supplier", icon: Undo2 },
  { path: "/supplier-debts", label: "Hutang supplier", icon: Wallet },
] as const;
export default function StudioProcurementNav() {
  const role = useAuthStore(state => state.user?.role);
  if (role !== "OWNER") return null;
  return <nav className="studio-procurement-nav" aria-label="Navigasi pengadaan">
    {links.map(({path,label,icon: Icon}) => <NavLink key={path} to={path} end><Icon size={16} aria-hidden="true" /><span>{label}</span></NavLink>)}
  </nav>;
}
