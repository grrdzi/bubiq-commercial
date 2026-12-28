import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, ClipboardCopy, RefreshCw, Sparkles } from "lucide-react";
import api from "../api/api";

type DebtItem = {
  sale_id?: number;
  purchase_id?: number;
  invoice_number?: string;
  supplier_invoice?: string | null;
  customer_name?: string;
  supplier_name?: string;
  remaining_amount: number;
  due_date: string | null;
  level: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "SETTLED";
  score: number;
  overdue_days: number;
};
type Brief = {
  customer_debt: { top_items: DebtItem[] };
  supplier_debt: { top_items: DebtItem[] };
  health: { alerts: Array<{ code: string; severity: "CRITICAL" | "WARNING"; title: string; description: string; action_path: string }> };
};
type Task = {
  key: string;
  title: string;
  detail: string;
  nextStep: string;
  path: string;
  priority: number;
  label: string;
  invoice?: string;
  amount?: number;
  kind: "collect" | "pay" | "audit";
};
const rupiah = (value: number) => `Rp${new Intl.NumberFormat("id-ID",{maximumFractionDigits:0}).format(Number(value)||0)}`;
const levelPoints: Record<DebtItem["level"],number> = {CRITICAL:500,HIGH:400,MEDIUM:250,LOW:100,SETTLED:0};
const formatDate = (value:string|null) => {
  if (!value) return "tanpa tanggal tempo";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "tanggal tempo belum valid" : new Intl.DateTimeFormat("id-ID",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Jakarta"}).format(date);
};
function buildTasks(brief: Brief): Task[] {
  const tasks:Task[]=[];
  for (const alert of brief.health?.alerts ?? []) {
    // Kesehatan data bisa menghambat transaksi dan laporan; selalu tinjau terlebih dulu.
    if (alert.severity !== "CRITICAL") continue;
    tasks.push({key:`health:${alert.code}`,title:alert.title,detail:alert.description,
      nextStep:"Periksa data yang bermasalah sebelum melakukan koreksi.",
      path:alert.action_path || "/health-check",priority:600,label:"Data kritis",kind:"audit"});
  }
  for (const item of brief.customer_debt?.top_items ?? []) {
    if (Number(item.remaining_amount)<=0 || item.level==="SETTLED") continue;
    const overdue=item.overdue_days>0;
    const invoice=item.invoice_number || `#${item.sale_id||"?"}`;
    tasks.push({key:`collect:${item.sale_id}`,kind:"collect",title:`Tagih ${item.customer_name || "customer"}`,
      detail:`${invoice} · Sisa ${rupiah(item.remaining_amount)} · ${overdue?`${item.overdue_days} hari lewat tempo`:`Tempo ${formatDate(item.due_date)}`}`,
      nextStep:"Periksa pembayaran terakhir, lalu konfirmasi rencana pelunasan.",
      path:item.sale_id ? `/sales/${item.sale_id}` : "/customer-debts",priority:levelPoints[item.level]+Math.max(0,Math.min(60,item.score||0)),
      label:overdue?"Penagihan":"Cek jatuh tempo",invoice,amount:Number(item.remaining_amount)});
  }
  for (const item of brief.supplier_debt?.top_items ?? []) {
    if (Number(item.remaining_amount)<=0 || item.level==="SETTLED") continue;
    const overdue=item.overdue_days>0;
    const invoice=item.supplier_invoice || `#${item.purchase_id||"?"}`;
    tasks.push({key:`pay:${item.purchase_id}`,kind:"pay",title:`Jadwalkan pembayaran ${item.supplier_name || "supplier"}`,
      detail:`Nota ${invoice} · Sisa ${rupiah(item.remaining_amount)} · ${overdue?`${item.overdue_days} hari lewat tempo`:`Tempo ${formatDate(item.due_date)}`}`,
      nextStep:"Periksa pembayaran sebelumnya dan saldo rekening usaha sebelum membayar.",
      path:item.purchase_id ? `/purchases/${item.purchase_id}` : "/supplier-debts",priority:levelPoints[item.level]+Math.max(0,Math.min(60,item.score||0)),
      label:overdue?"Hutang lewat tempo":"Cek jadwal bayar",invoice,amount:Number(item.remaining_amount)});
  }
  return tasks.sort((a,b)=>b.priority-a.priority).slice(0,3);
}
function copyReminder(task: Task): string {
  return `Halo, izin mengingatkan tagihan ${task.invoice} dengan sisa ${rupiah(task.amount||0)}. Mohon bantu konfirmasi apakah sudah dibayar atau kapan rencana pembayarannya. Terima kasih.`;
}
async function copyText(text:string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; }
    catch { /* use existing local copy fallback if Clipboard API is restricted */ }
  }
  const textarea=document.createElement("textarea");
  textarea.value=text;
  textarea.style.position="fixed";textarea.style.opacity="0";
  document.body.appendChild(textarea);textarea.select();
  const copied=document.execCommand("copy");textarea.remove();
  if (!copied) throw new Error("Clipboard tidak tersedia");
}

// Tahap 7F: data berasal dari Owner Daily Brief yang sudah ada.
// Tidak menulis saldo, status hutang, stok, maupun mengirim pesan otomatis.
export default function NotificationSmartActions({ onNavigate }: { onNavigate:(path:string)=>void }) {
  const [data,setData]=useState<Brief|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [copyStatus,setCopyStatus]=useState("");
  const fetchData=useCallback(async(manual=false)=>{
    if (manual) setLoading(true);
    try {
      const response=await api.get<Brief>("/owner-daily-brief");
      setData(response.data);
      setError("");
    } catch {
      setError("Prioritas belum dapat dimuat. Buka Owner Daily Brief untuk memeriksa kondisi operasional.");
    } finally { setLoading(false); }
  },[]);
  useEffect(()=>{
    // Defer request to avoid synchronous state updates during mount.
    const timer=window.setTimeout(()=>{ void fetchData(); },0);
    return ()=>window.clearTimeout(timer);
  },[fetchData]);
  const tasks=useMemo(()=>data?buildTasks(data):[],[data]);
  return <section className="border-b border-[rgb(var(--btp-border))] px-3 py-3" aria-label="Prioritas tindakan owner">
    <div className="flex items-center justify-between gap-2 pb-2">
      <span className="flex items-center gap-1.5 text-[11px] font-black text-[rgb(var(--btp-text))]"><Sparkles size={14}/> 3 Tindakan Prioritas</span>
      <button type="button" onClick={()=>void fetchData(true)} disabled={loading} title="Perbarui prioritas" className="cursor-pointer rounded-md p-1 text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2))] disabled:opacity-40"><RefreshCw size={14} className={loading?"animate-spin":""}/></button>
    </div>
    {error&&<p className="mb-2 text-[10px] text-amber-600">{error}</p>}
    {loading&&!data?<p className="text-[10px] text-[rgb(var(--btp-text-soft))]">Menghitung prioritas dari data toko...</p>:
      tasks.length===0?<p className="rounded-lg bg-[rgb(var(--btp-surface-2)/0.4)] px-2 py-3 text-[11px] text-[rgb(var(--btp-text-soft))]">Belum ada prioritas kritis dari piutang, hutang, dan kesehatan data. Periksa daftar notifikasi lain di bawah.</p>:
      <div className="space-y-1.5">{tasks.map((task,index)=><article key={task.key} className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.28)] p-2.5">
        <div className="flex items-start gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[rgb(var(--btp-primary-soft))] text-[10px] font-black text-[rgb(var(--btp-primary))]">{index+1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-black leading-4 text-[rgb(var(--btp-text))]">{task.title}</p>
            <p className="mt-1 text-[10px] leading-4 text-[rgb(var(--btp-text-muted))]">{task.detail}</p>
            <p className="mt-1 text-[10px] leading-4 text-[rgb(var(--btp-text-soft))]"><AlertTriangle size={11} className="mr-1 inline"/>{task.nextStep}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" onClick={()=>onNavigate(task.path)} className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-[rgb(var(--btp-primary))]">Buka data <ArrowRight size={12}/></button>
              {task.kind==="collect"&&<button type="button" title="Salin pesan, tidak mengirim otomatis" onClick={()=>{
                void copyText(copyReminder(task)).then(()=>setCopyStatus(`Teks penagihan ${task.invoice} disalin. Periksa sebelum dikirim.`)).catch(()=>setCopyStatus("Gagal menyalin. Coba lagi."));
              }} className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-[rgb(var(--btp-text-soft))]"><ClipboardCopy size={12}/> Salin pengingat</button>}
            </div>
          </div>
        </div>
      </article>)}</div>}
    {copyStatus&&<p role="status" className="mt-2 text-[10px] text-[rgb(var(--btp-primary))]">{copyStatus}</p>}
    <button type="button" onClick={()=>onNavigate("/owner-daily-brief")} className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-[rgb(var(--btp-primary))]">Lihat analisis lengkap Owner Daily Brief <ArrowRight size={12}/></button>
    <p className="mt-1 text-[9px] leading-4 text-[rgb(var(--btp-text-soft))]">Saran berbasis data yang tercatat. Tidak ada pembayaran, penagihan, atau koreksi otomatis.</p>
  </section>;
}
