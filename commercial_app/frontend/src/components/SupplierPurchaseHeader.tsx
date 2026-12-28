import { useLocation, useNavigate } from "react-router-dom";
import {
  ClipboardList,
  FileText,
  AlertTriangle,
  PlusCircle,
} from "lucide-react";

export default function SupplierPurchaseHeader() {
  const navigate = useNavigate();
  const location = useLocation();

  const tabs = [
    {
      label: "Input Pembelian",
      path: "/purchase",
      icon: PlusCircle,
    },
    {
      label: "Daftar Pembelian",
      path: "/purchases",
      icon: FileText,
    },
    {
      label: "Hutang Supplier",
      path: "/supplier-debts",
      icon: AlertTriangle,
    },
  ];

  return (
    <section className="relative overflow-hidden rounded-[34px] bg-slate-950 p-6 text-white shadow-[0_24px_80px_rgba(15,23,42,0.22)] lg:p-8">
      <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl" />

      <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-4 flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/10 px-4 py-2 text-xs font-bold text-cyan-100">
            <ClipboardList size={14} />
            Supplier Purchase Center
          </div>

          <h1 className="text-3xl font-black tracking-tight lg:text-4xl">
            Pembelian Supplier
          </h1>

          <p className="mt-2 max-w-2xl text-sm font-medium text-slate-300">
            Kelola input pembelian, daftar invoice, pembayaran hutang, dan
            histori supplier dalam satu modul.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = location.pathname === tab.path;

            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => navigate(tab.path)}
                className={`rounded-2xl px-4 py-3 text-sm font-black transition ${
                  active
                    ? "bg-cyan-400 text-slate-950"
                    : "border border-white/10 bg-white/10 text-white hover:bg-white/15"
                }`}
              >
                <Icon size={16} className="mb-1" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}