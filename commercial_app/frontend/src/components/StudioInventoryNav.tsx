import { NavLink } from "react-router-dom";
import { Layers, Tag, ShieldCheck, ArrowLeftRight, ClipboardCheck } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import "./live-inventory.css";

const links = [
  { path: "/products", label: "Katalog & Batch", icon: Layers, ownerOnly: false },
  { path: "/product-classifications", label: "Klasifikasi & Reward", icon: Tag, ownerOnly: true },
  { path: "/stock-policies", label: "Kebijakan Stok", icon: ShieldCheck, ownerOnly: true },
  { path: "/stock-movements", label: "Mutasi Stok", icon: ArrowLeftRight, ownerOnly: true },
  { path: "/stock-adjustment", label: "Opname / Adjustment", icon: ClipboardCheck, ownerOnly: true },
] as const;
export default function StudioInventoryNav() {
  const role = useAuthStore(state => state.user?.role);
  if (role !== "OWNER" && role !== "STAFF") return null;
  return <nav className="studio-inventory-nav live-inventory-nav" aria-label="Navigasi inventori">
    {links.filter(link => !link.ownerOnly || role === "OWNER").map(({path,label,icon: Icon}) =>
      <NavLink key={path} to={path} end><Icon size={16} aria-hidden="true"/><span>{label}</span></NavLink>
    )}
  </nav>;
}
