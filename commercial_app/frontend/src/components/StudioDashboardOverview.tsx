import "./bubiq-live.css";
import { useStudioPreferences } from "../lib/studioPreferences";
import { ArrowUpRight, AlertCircle, ShoppingCart, Package, TrendingUp, Sparkles, RefreshCw } from "lucide-react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Summary = {
  sales_today: number; transactions_today: number; sales_trend?: number;
  gross_profit_today: number; net_profit_today: number;
  total_customer_debt?: number; total_supplier_debt?: number;
  expected_cash_today?: number; cash_session_status?: string;
  low_stock_products: number; out_of_stock_products: number; customer_debt_overdue?: number;
};
type ChartRow = { date: string; sales: number; gross_profit: number; expenses: number };
type Transaction = { id: number; invoice_number: string; customer: string; total: number; remaining_amount?: number; payment_method: string; created_at: string; payment_status?: string };
type Filter = {value: string; label: string};
type Props = {
  summary: Summary | null; charts: ChartRow[] | null; transactions: Transaction[] | null;
  period: string; chartPeriod: string; periods: Filter[]; chartPeriods: Filter[];
  onPeriod: (value: string) => void; onChartPeriod: (value: string) => void;
  onNavigate: (path: string) => void; onRefresh: () => void;
  isLoading: boolean; summaryError: boolean; chartError: boolean; transactionError: boolean;
  dateLabel: string;
};
const formatMoney = (value?: number | null) => value == null || !Number.isFinite(Number(value)) ? "—" : new Intl.NumberFormat("id-ID", {style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(value));
const formatCompact = (value?: number | null) => value == null || !Number.isFinite(Number(value)) ? "—" : new Intl.NumberFormat("id-ID", {maximumFractionDigits:2,notation:"compact",compactDisplay:"short"}).format(Number(value));
const formatCount = (value?: number | null) => value == null || !Number.isFinite(Number(value)) ? "—" : new Intl.NumberFormat("id-ID").format(Number(value));
function formatWhen(date: string) {
  const value = new Date(date);
  return Number.isFinite(value.getTime()) ? new Intl.DateTimeFormat("id-ID", {day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"}).format(value) : "—";
}
function chartLabel(date: string) {
  const value = new Date(date);
  return Number.isFinite(value.getTime()) ? new Intl.DateTimeFormat("id-ID", {day:"numeric",month:"short",timeZone:"Asia/Jakarta"}).format(value) : date;
}

export default function StudioDashboardOverview({summary, charts, transactions, period, chartPeriod, periods, chartPeriods, onPeriod, onChartPeriod,onNavigate,onRefresh,isLoading,summaryError,chartError,transactionError,dateLabel}: Props) {
  const { concept } = useStudioPreferences();
  const isDense = concept === "monolith";
  const isDesk = concept === "desk";
  const periodLabel = periods.find(p => p.value === period)?.label ?? period;
  const chartLabelText = chartPeriods.find(p => p.value === chartPeriod)?.label ?? chartPeriod;
  const status = summary?.cash_session_status;
  const alerts = summary ? [
    ...(Number(summary.low_stock_products) > 0 ? [{id:"low",title:"Stok menipis",detail:`${formatCount(summary.low_stock_products)} SKU perlu perhatian.`,path:"/products",cta:"Cek stok"}] : []),
    ...(Number(summary.out_of_stock_products) > 0 ? [{id:"out",title:"Stok habis",detail:`${formatCount(summary.out_of_stock_products)} SKU tidak tersedia.`,path:"/products",cta:"Lihat barang"}] : []),
    ...(Number(summary.customer_debt_overdue) > 0 ? [{id:"debt",title:"Piutang melewati jatuh tempo",detail:`${formatCount(summary.customer_debt_overdue)} invoice perlu ditinjau.`,path:"/customer-debts",cta:"Tinjau piutang"}] : []),
    ...(status && status !== "OPEN" ? [{id:"cash",title:"Status kas harian",detail:status === "CLOSED" ? "Sesi kas ditutup." : "Sesi kas belum dibuka.",path:"/cash",cta:"Kelola kas"}] : []),
  ] : [];
  return (
    <section className={`bubiq-live @container ${isDense ? "space-y-4" : "space-y-6"}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[12.5px] text-[var(--b-ink-muted)]">{dateLabel}</div>
          <h1 className="bubiq-display font-bold mt-0.5 text-2xl @2xl:text-[32px] leading-tight">{isDesk && period === "today" ? "Ringkasan hari ini" : "Performa Bisnis"}</h1>
          <div className="text-[12px] text-[var(--b-ink-muted)]">{periodLabel}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full @2xl:w-auto">
          <div className="bl-segment" aria-label="Periode ringkasan">
            {periods.map(p => <button type="button" key={p.value} aria-pressed={period === p.value} onClick={() => onPeriod(p.value)}>{p.label}</button>)}
          </div>
          <button type="button" className="bl-secondary" onClick={onRefresh} disabled={isLoading} aria-label="Perbarui dashboard"><RefreshCw size={16}/></button>
          <button type="button" className="bl-primary" onClick={() => onNavigate("/pos")}><ShoppingCart size={16}/>Buka Kasir</button>
        </div>
      </div>
      {summaryError && <p role="alert" className="bl-state">Ringkasan gagal dimuat. Pilih perbarui untuk mencoba kembali.</p>}
      {isLoading && !summaryError && <p role="status" className="bl-state">Memuat ringkasan periode {periodLabel}…</p>}
      <div className="grid grid-cols-1 @md:grid-cols-2 @4xl:grid-cols-4 gap-3.5 @xl:gap-4">
        <div className="bubiq-card bl-card p-4 @xl:p-5 @md:col-span-2 @4xl:col-span-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--b-ink-muted)]">
            <span>Omzet Penjualan</span>{summary?.sales_trend != null && <span className="inline-flex items-center gap-0.5 font-semibold" style={{color:Number(summary.sales_trend)<0?"var(--b-danger)":"var(--b-positive)"}}><TrendingUp size={13}/>{Number(summary.sales_trend)>0?"+":""}{summary.sales_trend}%</span>}
          </div>
          <div className="bubiq-display text-2xl @2xl:text-[26px] font-bold mt-2 tabular-nums break-words">{formatMoney(summary?.sales_today)}</div>
          <p className="text-[11.5px] mt-1.5 text-[var(--b-ink-muted)]">{formatCount(summary?.transactions_today)} transaksi · {periodLabel}</p>
        </div>
        <div className="bubiq-card bl-card p-4 @xl:p-5">
          <div className="text-[12px] text-[var(--b-ink-muted)]">Laba Kotor</div>
          <div className="bubiq-display text-2xl @2xl:text-[26px] font-bold mt-2 tabular-nums break-words">{formatMoney(summary?.gross_profit_today)}</div>
          <p className="text-[11.5px] mt-1.5 text-[var(--b-ink-muted)]">Bersih <b className="bubiq-mono">{formatMoney(summary?.net_profit_today)}</b></p>
        </div>
        <button type="button" className="bubiq-card bl-card p-4 @xl:p-5 text-left cursor-pointer" onClick={() => onNavigate("/customer-debts")}>
          <div className="text-[12px] text-[var(--b-ink-muted)]">Piutang Aktif</div>
          <div className="bubiq-display text-2xl @2xl:text-[26px] font-bold mt-2 tabular-nums break-words" style={{color:Number(summary?.total_customer_debt??0)>0?"var(--b-warning)":"var(--b-ink)"}}>{formatMoney(summary?.total_customer_debt)}</div>
          <p className="text-[11.5px] mt-1.5 text-[var(--b-ink-muted)]">Hutang <b className="bubiq-mono">{formatMoney(summary?.total_supplier_debt)}</b></p>
        </button>
        <button type="button" className="bubiq-card bl-card p-4 @xl:p-5 text-left cursor-pointer" onClick={() => onNavigate("/cash")}>
          <div className="text-[12px] text-[var(--b-ink-muted)]">Kas Laci · Sistem hari ini</div>
          <div className="bubiq-display text-2xl @2xl:text-[26px] font-bold mt-2 tabular-nums break-words">{formatMoney(summary?.expected_cash_today)}</div>
          <p className="text-[11.5px] mt-1.5 text-[var(--b-ink-muted)]">{formatCount(summary?.low_stock_products)} stok menipis · {status ?? "—"}</p>
        </button>
      </div>
      <div className="grid grid-cols-1 @4xl:grid-cols-12 gap-4 @xl:gap-5 items-stretch">
        <div className={`bubiq-card bl-card ${isDesk ? "@4xl:col-span-12" : "@4xl:col-span-8"} p-4 @xl:p-6 flex flex-col justify-between`}>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
            <div><h2 className="text-[13px] font-semibold">Grafik Omzet &amp; Laba Kotor</h2><p className="text-[12px] text-[var(--b-ink-muted)]">{chartLabelText}</p></div>
            <div className="bl-segment" aria-label="Periode grafik">{chartPeriods.map(p => <button type="button" key={p.value} aria-pressed={chartPeriod === p.value} onClick={() => onChartPeriod(p.value)}>{p.label}</button>)}</div>
          </div>
          <div className="flex items-center gap-4 text-[11.5px] text-[var(--b-ink-secondary)] mb-2"><span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[var(--b-accent)]"/>Omzet</span><span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[var(--b-ink-muted)] opacity-50"/>Laba Kotor</span></div>
          <div className="w-full h-52 min-w-0">
            {chartError ? <p role="alert" className="bl-state">Grafik gagal dimuat.</p> : charts === null ? <p role="status" className="bl-state">Memuat grafik…</p> : charts.length === 0 ? <p className="bl-state">Belum ada data grafik.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={charts} margin={{top:12,right:14,left:4,bottom:0}}>
                  <defs><linearGradient id="studioSalesFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--b-accent)" stopOpacity={0.24}/><stop offset="100%" stopColor="var(--b-accent)" stopOpacity={0}/></linearGradient></defs>
                  <XAxis dataKey="date" tickFormatter={chartLabel} tick={{fontSize:11,fill:"var(--b-ink-muted)"}} tickLine={false} axisLine={false} minTickGap={20}/>
                  <YAxis tickFormatter={formatCompact} width={54} tick={{fontSize:11,fill:"var(--b-ink-muted)"}} tickLine={false} axisLine={false}/>
                  <Tooltip labelFormatter={value => chartLabel(String(value))} formatter={value => formatMoney(Number(value))} contentStyle={{background:"var(--b-surface)",border:"1px solid var(--b-border)",borderRadius:"var(--b-radius)",color:"var(--b-ink)"}}/>
                  <Area type="monotone" dataKey="sales" name="Omzet" stroke="var(--b-accent)" strokeWidth={2.75} fill="url(#studioSalesFill)" isAnimationActive={false}/>
                  <Line type="monotone" dataKey="gross_profit" name="Laba Kotor" stroke="var(--b-ink-muted)" strokeOpacity={0.65} strokeWidth={2} dot={false} isAnimationActive={false}/>
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className={`bubiq-card bl-card ${isDesk ? "@4xl:col-span-12" : "@4xl:col-span-4"} p-4 @xl:p-6 flex flex-col justify-between gap-4`}>
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-[14px] font-semibold"><Sparkles size={16} color="var(--b-accent)"/>Perlu Perhatian</h2><button className="bl-link" type="button" onClick={() => onNavigate("/owner-daily-brief")}>Daily Brief <ArrowUpRight size={14}/></button></div>
            <div className="space-y-3">{summary === null ? <p className="bl-state">{summaryError?"Ringkasan tidak tersedia.":"Memuat prioritas…"}</p> : alerts.length === 0 ? <p className="bl-state">Tidak ada prioritas dari indikator ini.</p> : alerts.map(alert => (
              <div className="p-3.5 rounded-[var(--b-radius)] bg-[var(--b-surface-alt)] space-y-1.5" key={alert.id}><h3 className="flex gap-2 items-start text-[13px] font-semibold"><AlertCircle size={16} className="shrink-0 text-[var(--b-warning)]"/>{alert.title}</h3><p className="text-[12px] text-[var(--b-ink-secondary)]">{alert.detail}</p><button className="bl-link" type="button" onClick={() => onNavigate(alert.path)}>{alert.cta}<ArrowUpRight size={14}/></button></div>
            ))}</div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2"><button type="button" className="bl-secondary" onClick={() => onNavigate("/products")}><Package size={16}/>Cek Stok</button><button type="button" className="bl-secondary" onClick={() => onNavigate("/finance")}>Keuangan</button></div>
        </div>
      </div>
      <div className="bubiq-card bl-card overflow-hidden">
        <header className="px-5 py-4 flex items-center justify-between border-b border-[var(--b-border)]"><h2 className="text-[14px] font-semibold">Transaksi Terbaru</h2><button className="bl-link" type="button" onClick={() => onNavigate("/sales")}>Lihat semua <ArrowUpRight size={14}/></button></header>
        {transactionError ? <p role="alert" className="bl-state">Transaksi gagal dimuat.</p> : transactions === null ? <p role="status" className="bl-state">Memuat transaksi…</p> : transactions.length===0 ? <p className="bl-state">Belum ada transaksi pada periode ini.</p> : <div className="bl-table-scroll"><table className="bl-table"><thead><tr><th>Invoice</th><th>Waktu</th><th>Pelanggan</th><th>Metode</th><th className="text-right">Total</th><th className="text-right">Sisa</th><th>Status</th></tr></thead><tbody>
          {transactions.slice(0,10).map(transaction => <tr key={transaction.id}><td><button type="button" className="bl-link bubiq-mono" onClick={() => onNavigate(`/sales/${transaction.id}`)}>{transaction.invoice_number}</button></td><td className="bubiq-mono">{formatWhen(transaction.created_at)}</td><td>{transaction.customer || "Umum"}</td><td>{transaction.payment_method || "—"}</td><td className="text-right bubiq-mono">{formatMoney(transaction.total)}</td><td className="text-right bubiq-mono">{formatMoney(transaction.remaining_amount)}</td><td>{transaction.payment_status || (transaction.remaining_amount != null ? Number(transaction.remaining_amount)>0 ? "Belum lunas" : "Lunas" : "—")}</td></tr>)}
        </tbody></table></div>}
      </div>
    </section>
  );
}
