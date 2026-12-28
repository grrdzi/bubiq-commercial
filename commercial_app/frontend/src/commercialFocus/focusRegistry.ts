/**
 * Bubiq Focus V4 — M3A route map, STAGED ONLY.
 * This does not replace App.tsx, MainLayout or any existing feature.
 * All existing non-markup operational routes remain discoverable.
 * Route access in App.tsx/backend remains authoritative; this is UI only.
 */
export type FocusRole = 'OWNER' | 'STAFF';
export type FocusRoute = {
  path: string;
  label: string;
  group: string;
  ownerOnly?: boolean;
  searchable?: boolean;
};
export type FocusGroup = { id: string; label: string; icon: string; route: string };

export const focusGroups: readonly FocusGroup[] = [
  {id:'overview',label:'Overview',icon:'layout-dashboard',route:'/'},
  {id:'pos',label:'Kasir',icon:'shopping-bag',route:'/pos'},
  {id:'transactions',label:'Transaksi',icon:'receipt-text',route:'/sales'},
  {id:'inventory',label:'Produk & Stok',icon:'boxes',route:'/products'},
  {id:'purchasing',label:'Pembelian',icon:'truck',route:'/purchases'},
  {id:'people',label:'Pelanggan & Supplier',icon:'users',route:'/customers'},
  {id:'finance',label:'Keuangan',icon:'wallet-cards',route:'/finance'},
  {id:'insights',label:'Laporan',icon:'chart-no-axes-combined',route:'/reports'},
  {id:'system',label:'Sistem',icon:'settings-2',route:'/settings'},
];

export const focusRoutes: readonly FocusRoute[] = [
  {path:'/',label:'Dashboard Owner',group:'overview',ownerOnly:true},
  {path:'/owner-daily-brief',label:'Owner Daily Brief',group:'overview',ownerOnly:true},
  {path:'/pos',label:'POS Kasir',group:'pos'},
  {path:'/sales',label:'Riwayat Transaksi',group:'transactions'},
  {path:'/sales/:id',label:'Detail Transaksi',group:'transactions'},
  {path:'/sales/:saleId/return',label:'Proses Retur',group:'transactions',ownerOnly:true},
  {path:'/sales/:saleId/exchange',label:'Proses Exchange',group:'transactions',ownerOnly:true},
  {path:'/returnexchangehistory',label:'Retur & Tukar',group:'transactions',ownerOnly:true},
  {path:'/exchanges/legacy',label:'Exchange Lama',group:'transactions',ownerOnly:true},
  {path:'/exchanges/legacy/quarantine',label:'Karantina Exchange',group:'transactions',ownerOnly:true},
  {path:'/products',label:'Master Produk',group:'inventory'},
  {path:'/product-classifications',label:'Klasifikasi Produk',group:'inventory',ownerOnly:true},
  {path:'/stock-movements',label:'Mutasi Stok',group:'inventory',ownerOnly:true},
  {path:'/stock-policies',label:'Kebijakan Stok',group:'inventory',ownerOnly:true},
  {path:'/stock-adjustment',label:'Penyesuaian Stok',group:'inventory',ownerOnly:true},
  {path:'/stock-adjustments',label:'Riwayat Adjustment',group:'inventory',ownerOnly:true},
  {path:'/quarantine',label:'Karantina Stok',group:'inventory',ownerOnly:true},
  {path:'/purchase',label:'Tambah Pembelian',group:'purchasing',ownerOnly:true},
  {path:'/purchases',label:'Riwayat Pembelian',group:'purchasing',ownerOnly:true},
  {path:'/purchases/:id',label:'Detail Pembelian',group:'purchasing',ownerOnly:true},
  {path:'/purchases/:id/edit',label:'Edit Pembelian',group:'purchasing',ownerOnly:true},
  {path:'/supplier-returns',label:'Retur Supplier',group:'purchasing',ownerOnly:true},
  {path:'/supplier-returns/create',label:'Buat Retur Supplier',group:'purchasing',ownerOnly:true},
  {path:'/supplier-returns/:id',label:'Detail Retur Supplier',group:'purchasing',ownerOnly:true},
  {path:'/customers',label:'Pelanggan',group:'people'},
  {path:'/customers/:id',label:'Detail Pelanggan',group:'people',ownerOnly:true},
  {path:'/suppliers',label:'Supplier',group:'people',ownerOnly:true},
  {path:'/customer-debts',label:'Piutang Pelanggan',group:'finance',ownerOnly:true},
  {path:'/supplier-debts',label:'Hutang Supplier',group:'finance',ownerOnly:true},
  {path:'/cash',label:'Kas Harian',group:'finance',ownerOnly:true},
  {path:'/cash/review',label:'Review Kas',group:'finance',ownerOnly:true},
  {path:'/finance',label:'Keuangan Usaha',group:'finance',ownerOnly:true},
  {path:'/payroll',label:'Payroll & Insentif',group:'finance',ownerOnly:true},
  {path:'/reports',label:'Laporan',group:'insights',ownerOnly:true},
  {path:'/periodic-sales',label:'Penjualan Berkala',group:'insights',ownerOnly:true},
  {path:'/ai-recommendations',label:'Intelligence',group:'insights',ownerOnly:true},
  {path:'/settings',label:'Pengaturan',group:'system',ownerOnly:true},
  {path:'/users',label:'Manajemen Pengguna',group:'system',ownerOnly:true},
  {path:'/activity-logs',label:'Activity Logs',group:'system',ownerOnly:true},
  {path:'/health-check',label:'Health Check',group:'system',ownerOnly:true},
];

export function visibleFocusRoutes(role: FocusRole): FocusRoute[] {
  return focusRoutes.filter(r => role === 'OWNER' || !r.ownerOnly);
}
export function resolveFocusGroup(path: string): string {
  const match = focusRoutes.find(r => r.path === path)
    || focusRoutes.find(r => {
      const pattern = r.path.replace(/:[^/]+/g,'[^/]+');
      return new RegExp(`^${pattern}$`).test(path);
    });
  return match?.group || 'pos';
}
export function searchFocusRoutes(query: string, role: FocusRole): FocusRoute[] {
  const normalized = query.trim().toLocaleLowerCase('id-ID');
  return visibleFocusRoutes(role)
    .filter(r => !r.path.includes(':') && r.searchable !== false)
    .filter(r => !normalized || (`${r.label} ${r.path}`).toLocaleLowerCase('id-ID').includes(normalized))
    .slice(0, 25);
}
