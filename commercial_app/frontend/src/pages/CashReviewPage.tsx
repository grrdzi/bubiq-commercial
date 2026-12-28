import "./studio-final.css";
import LiveFinanceNav from "../components/LiveFinanceNav";
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ClipboardCheck, RefreshCcw, ShieldAlert } from "lucide-react";
import api from "../api/api";
import "./cash-review-focus.css";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";

type ReviewState = "PENDING" | "RECORDED_NEEDS_AUDIT" | "RESOLVED" | "BALANCED" | "OPEN";
type Session = {
  id: number; session_date: string; closed_at: string | null;
  status: string; difference: number | string | null;
  difference_status: string | null; difference_note: string | null;
  opening_cash: number | string; expected_cash: number | string | null;
  closing_cash: number | string | null;
  cash_difference_snapshot?: number | string | null;
  review_state: ReviewState; evidence_count?: number;
};
type Evidence = { id: number; category?: string; action?: string; description: string | null; amount?: string | number; created_at: string | null };
type Detail = { session: Session; review_state: ReviewState; entries: Evidence[]; logs: Evidence[]; hasEvidence: boolean };
type Decision = "LOSS" | "GAIN" | "IGNORE";
const rupiah = (n: unknown) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n || 0));
const dateLabel = (n: string | null) => n ? new Date(n).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "-";
const stateLabel: Record<ReviewState, string> = {
  PENDING: "Belum diputuskan", RECORDED_NEEDS_AUDIT: "Ada bukti lama — perlu audit", RESOLVED: "Sudah diselesaikan", BALANCED: "Seimbang", OPEN: "Belum ditutup",
};
const statusLabel = (state: ReviewState) => stateLabel[state];

export default function CashReviewPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedId = Number(searchParams.get("sessionId") || 0);
  const selectedId = Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : null;
  const [items, setItems] = useState<Session[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [working, setWorking] = useState(false);
  const [capped, setCapped] = useState(false);

  const refreshList = useCallback(async () => {
    const response = await api.get<{ items: Session[]; capped: boolean }>("/cash/review");
    const rows = response.data?.items || [];
    setItems(rows);
    setCapped(Boolean(response.data?.capped));
    return rows;
  }, []);

  const refreshDetail = useCallback(async (id: number) => {
    setLoadingDetail(true);
    try {
      const response = await api.get<Detail>(`/cash/review/${id}`);
      setDetail(response.data);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError("");
      try {
        await refreshList();
      } catch (err) {
        if (active) setError(axios.isAxiosError(err) ? String(err.response?.data?.message || "Gagal memuat sesi kas.") : "Gagal memuat sesi kas.");
      } finally { if (active) setLoading(false); }
    };
    void run();
    return () => { active = false; };
  }, [refreshList]);

  useEffect(() => {
    if (!selectedId) { return; }
    let active = true;
    const run = async () => {
      setDetail(null);
      setNote("");
      try { await refreshDetail(selectedId); }
      catch (err) { if (active) toast.error("Tidak dapat membuka sesi", axios.isAxiosError(err) ? String(err.response?.data?.message || "Periksa koneksi backend.") : "Periksa koneksi backend."); }
    };
    void run();
    return () => { active = false; };
  }, [selectedId, refreshDetail, toast]);

  const selectSession = (id: number) => setSearchParams({ sessionId: String(id) });
  const saveDecision = async (decision: Decision) => {
    if (!selectedId || !detail || detail.review_state !== "PENDING" || working) return;
    if (note.trim().length < 5) { toast.warning("Catatan diperlukan", "Tuliskan alasan keputusan minimal 5 karakter."); return; }
    const title = decision === "LOSS" ? "Catat kerugian kas?" : decision === "GAIN" ? "Catat keuntungan kas?" : "Abaikan selisih kas?";
    const proceed = await confirm({
      title,
      message: `Sesi #${selectedId} (${dateLabel(detail.session.session_date)}) · Selisih ${rupiah(detail.session.difference)}. Bubiq akan menyimpan keputusan dan catatan audit. Pastikan sebelumnya belum dibukukan.`,
      confirmText: "Simpan Keputusan", cancelText: "Batal", variant: decision === "LOSS" ? "danger" : "warning",
    });
    if (!proceed) return;
    setWorking(true);
    try {
      await api.post(`/cash/review/${selectedId}/decision`, { decision, note: note.trim() });
      await Promise.all([refreshList(), refreshDetail(selectedId)]);
      setNote("");
      toast.success("Keputusan tersimpan", "Riwayat dan bukti keputusan kas sudah tercatat.");
    } catch (err) {
      toast.error("Keputusan tidak disimpan", axios.isAxiosError(err) ? String(err.response?.data?.message || "Periksa data sesi kas.") : "Periksa data sesi kas.");
      await refreshDetail(selectedId).catch(() => undefined);
    } finally { setWorking(false); }
  };
  const pending = items.filter(x => x.review_state === "PENDING");
  const needsAudit = items.filter(x => x.review_state === "RECORDED_NEEDS_AUDIT");
  const session = detail?.session;
  const state = detail?.review_state;
  const difference = Number(session?.difference || 0);
  const amountsMatch = session && session.expected_cash !== null && session.closing_cash !== null && Math.abs(Number(session.closing_cash) - Number(session.expected_cash) - difference) < 0.01;

  return (
    <main className="studio-final btp-page btp-page-scroll bqfo-cash-review live-money-page space-y-4 p-4 text-[rgb(var(--btp-text))]">
      <LiveFinanceNav />
      <header className="live-money-heading">
        <div>
          <h1 className="text-xl font-black">Pemeriksaan Selisih Kas</h1>
          <p className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">Periksa sesi yang ditutup pada hari sebelumnya tanpa mengubah sesi kas hari ini.</p>
        </div>
        <button type="button" onClick={() => { void refreshList(); if(selectedId) void refreshDetail(selectedId); }} className="flex cursor-pointer items-center gap-2 rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2 text-sm"><RefreshCcw size={14}/> Perbarui</button>
      </header>
      {error && <div className="rounded-xl border border-rose-500/40 p-3 text-sm text-rose-500">{error}</div>}
      <div className="live-review-metrics">
        <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] p-4"><p className="text-xs text-[rgb(var(--btp-text-soft))]">Menunggu keputusan Owner</p><p className="mt-1 text-2xl font-black">{loading || error ? "—" : pending.length}</p></div>
        <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.36)] p-4"><p className="text-xs text-[rgb(var(--btp-text-soft))]">Memiliki bukti lama, perlu audit</p><p className="mt-1 text-2xl font-black">{loading || error ? "—" : needsAudit.length}</p></div>
      </div>
      {capped && <p className="text-xs text-amber-500">Daftar menampilkan maksimal 100 sesi terbaru. Gunakan tautan notifikasi untuk memeriksa sesi tertentu.</p>}
      <div className="studio-review-grid">
        <section className="rounded-xl border border-[rgb(var(--btp-border))] p-3">
          <h2 className="mb-3 font-bold">Sesi yang perlu ditinjau</h2>
          {!loading && items.length === 0 && <p className="text-sm text-[rgb(var(--btp-text-soft))]">Tidak ada sesi tertunda pada daftar ini. Jika notifikasi masih terlihat, muat ulang lonceng setelah backend direstart.</p>}
          <div className="space-y-2">
            {items.map(item => <button key={item.id} type="button" onClick={() => selectSession(item.id)} aria-pressed={selectedId === item.id} className={`w-full cursor-pointer rounded-lg border p-3 text-left transition ${selectedId === item.id ? "border-[rgb(var(--btp-primary))]" : "border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.45)]"}`}>
              <div className="flex items-center justify-between gap-2"><b className="text-sm">{dateLabel(item.session_date)} · #{item.id}</b><span className="text-xs">{item.review_state === "PENDING" ? "Perlu keputusan" : "Perlu audit"}</span></div>
              <div className="mt-1 text-sm font-bold">{rupiah(item.difference)}</div>
            </button>)}
          </div>
        </section>
        <section className="rounded-xl border border-[rgb(var(--btp-border))] p-4">
          {!selectedId ? <div className="space-y-2 text-sm text-[rgb(var(--btp-text-soft))]"><ClipboardCheck size={20}/><p>Pilih sesi pada daftar, atau klik notifikasi selisih kas untuk membukanya langsung.</p></div> : loadingDetail ? <p className="text-sm">Memuat detail sesi…</p> : !session || !state ? <p className="text-sm">Detail sesi belum tersedia.</p> : <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black">Kas #{session.id} · {dateLabel(session.session_date)}</h2><span className="rounded-lg border border-[rgb(var(--btp-border))] px-2 py-1 text-xs font-bold">{statusLabel(state)}</span></div>
            <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-[rgb(var(--btp-text-soft))]">Kas sistem saat tutup</dt><dd className="mt-1 font-bold">{rupiah(session.expected_cash)}</dd></div><div><dt className="text-xs text-[rgb(var(--btp-text-soft))]">Kas fisik saat tutup</dt><dd className="mt-1 font-bold">{rupiah(session.closing_cash)}</dd></div><div><dt className="text-xs text-[rgb(var(--btp-text-soft))]">Selisih tersimpan</dt><dd className="mt-1 font-bold">{rupiah(session.difference)}</dd></div><div><dt className="text-xs text-[rgb(var(--btp-text-soft))]">Status sistem</dt><dd className="mt-1 font-bold">{session.difference_status || "Belum ditentukan"}</dd></div></dl>
            {session.difference_note && <p className="rounded-lg bg-[rgb(var(--btp-surface-2)/0.55)] p-3 text-xs">Catatan sebelumnya: {session.difference_note}</p>}
            {state === "RECORDED_NEEDS_AUDIT" && <div className="flex gap-2 rounded-lg border border-amber-500/40 p-3 text-sm"><ShieldAlert className="shrink-0 text-amber-500" size={20}/><p>Bubiq menemukan bukti keputusan/pembukuan lama, tetapi status sesi masih tertunda. Jangan catat ulang: audit status dan bukti terlebih dahulu. Aksi finansial dinonaktifkan.</p></div>}
            {state === "RESOLVED" && <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 p-3 text-sm"><CheckCircle2 size={18} className="text-emerald-500"/>Sesi ini sudah memiliki keputusan. Tidak perlu dibukukan ulang.</div>}
            {(detail?.entries.length || detail?.logs.length) ? <div className="rounded-lg border border-[rgb(var(--btp-border))] p-3"><h3 className="text-sm font-bold">Bukti keputusan yang tersimpan</h3><div className="mt-2 space-y-2">{[...(detail?.entries || []), ...(detail?.logs || [])].map(entry => <div key={`${entry.action || entry.category}-${entry.id}`} className="text-xs text-[rgb(var(--btp-text-soft))]">{entry.category || entry.action}: {entry.description || (entry.amount ? rupiah(entry.amount) : "- ")} · {dateLabel(entry.created_at)}</div>)}</div></div> : null}
            {state === "PENDING" && !amountsMatch && <div className="rounded-lg border border-amber-500/40 p-3 text-sm text-amber-500">Nilai kas sistem, kas fisik, dan selisih tidak konsisten. Butuh audit sebelum pembukuan; tombol keputusan dinonaktifkan.</div>}
            {state === "PENDING" && amountsMatch && <div className="rounded-lg border border-amber-500/40 p-3"><div className="flex items-center gap-2 text-sm font-bold"><AlertTriangle size={17} className="text-amber-500"/> Keputusan Owner diperlukan</div><p className="mt-2 text-xs text-[rgb(var(--btp-text-soft))]">Pastikan selisih ini belum diselesaikan sebelumnya di laporan keuangan.</p><label className="mt-3 block text-xs font-bold">Alasan keputusan (wajib)</label><textarea rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="Contoh: Telah dihitung ulang, uang fisik kurang ..." className="mt-1 w-full rounded-lg border border-[rgb(var(--btp-border))] bg-transparent p-2 text-sm" />
              <div className="mt-3 flex flex-wrap gap-2">{difference < 0 ? <><button type="button" disabled={working || note.trim().length < 5} onClick={() => void saveDecision("LOSS")} className="cursor-pointer rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Catat kerugian</button><button type="button" disabled={working || note.trim().length < 5} onClick={() => void saveDecision("IGNORE")} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2 text-xs font-bold disabled:opacity-40">Abaikan dengan alasan</button></> : <button type="button" disabled={working || note.trim().length < 5} onClick={() => void saveDecision("GAIN")} className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Catat keuntungan</button>}</div>
            </div>}
          </div>}
        </section>
      </div>
    </main>
  );
}
