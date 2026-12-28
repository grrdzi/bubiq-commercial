import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import api from "../api/api";

type AuditEntry = {
  id: number;
  action: string;
  date: string | null;
  actor: string;
  category?: string;
  note?: string;
};
type AuditResponse = { status: "NONE" | "OPEN" | "RESOLVED"; logs: AuditEntry[] };

const categoryOptions = [
  ["PRICE", "Harga jual / diskon"],
  ["ITEM", "Jumlah atau produk"],
  ["PAYMENT", "Pembayaran / piutang"],
  ["CUSTOMER", "Identitas customer"],
  ["OTHER", "Lainnya"],
] as const;

export default function SaleCorrectionAuditPanel({ saleId }: { saleId: number }) {
  const navigate = useNavigate();
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [category, setCategory] = useState("PRICE");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const reload = useCallback(async () => {
    const response = await api.get<AuditResponse>(`/sales/${saleId}/correction-audit`);
    setData(response.data);
  }, [saleId]);

  useEffect(() => {
    let active = true;
    api.get<AuditResponse>(`/sales/${saleId}/correction-audit`)
      .then((response) => { if (active) setData(response.data); })
      .catch(() => { if (active) setError("Riwayat audit tidak dapat dimuat."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [saleId]);

  const save = async (action: "OPEN" | "RESOLVE" | "REOPEN") => {
    if (note.trim().length < 10) { setError("Tuliskan alasan minimal 10 karakter."); return; }
    setSaving(true); setError(""); setMessage("");
    try {
      await api.post(`/sales/${saleId}/correction-audit`, { action, category, note: note.trim() });
      await reload();
      setNote("");
      setMessage("Jejak audit Owner tersimpan. Tidak ada nominal/stok yang diubah.");
    } catch (err) {
      const msg = axios.isAxiosError(err) ? err.response?.data?.message : null;
      setError(String(msg || "Gagal menyimpan audit. Coba lagi."));
    } finally { setSaving(false); }
  };

  return (
    <section className="rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4 space-y-3" id="bubiq-owner-correction-audit">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[rgb(var(--btp-text))]">Koreksi & Audit Owner</h2>
          <p className="text-xs text-[rgb(var(--btp-text-muted))]">Catat masalah invoice dan tindak lanjut. Semua keputusan tersimpan dalam log.</p>
        </div>
        <span className="rounded-full border border-[rgb(var(--btp-border))] px-3 py-1 text-xs font-semibold text-[rgb(var(--btp-text))]">
          {loading ? "Memuat" : data?.status === "RESOLVED" ? "Selesai" : data?.status === "OPEN" ? "Perlu ditinjau" : "Belum ada audit"}
        </span>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        <button type="button" onClick={() => navigate(`/sales/${saleId}/return`)} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2">Retur melalui alur resmi</button>
        <button type="button" onClick={() => navigate(`/sales/${saleId}/exchange`)} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2">Exchange melalui alur resmi</button>
      </div>
      <p className="text-xs text-amber-500">Catatan audit tidak mengubah invoice, FIFO, piutang atau kas. Jalankan koreksi aktual melalui fitur resmi Bubiq; periksa hasilnya sebelum menandai selesai.</p>
      {!loading && !error && (
        <div className="grid gap-2 sm:grid-cols-[200px_minmax(0,1fr)]">
          <select aria-label="Jenis masalah" value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-2 text-xs text-[rgb(var(--btp-text))]">
            {categoryOptions.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
          </select>
          <textarea aria-label="Catatan koreksi" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalah, alasan, dan tindakan yang sudah/akan dilakukan (min. 10 karakter)" className="w-full rounded-lg border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-2 text-xs text-[rgb(var(--btp-text))]" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {data?.status === "NONE" && <button disabled={saving || loading} onClick={() => void save("OPEN")} className="cursor-pointer rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Catat masalah koreksi</button>}
        {data?.status === "OPEN" && <button disabled={saving} onClick={() => void save("RESOLVE")} className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Tandai selesai dengan catatan</button>}
        {data?.status === "RESOLVED" && <button disabled={saving} onClick={() => void save("REOPEN")} className="cursor-pointer rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Buka kembali pemeriksaan</button>}
        <button type="button" onClick={() => { setError(""); setLoading(true); void reload().catch(() => setError("Gagal memuat audit")).finally(() => setLoading(false)); }} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2 text-xs">Refresh audit</button>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {message && <p role="status" className="text-xs text-emerald-400">{message}</p>}
      {!!data?.logs.length && <div className="space-y-2 border-t border-[rgb(var(--btp-border))] pt-3">
        <h3 className="text-xs font-semibold text-[rgb(var(--btp-text))]">Riwayat keputusan</h3>
        {data.logs.map((entry) => <div key={entry.id} className="rounded-lg bg-[rgb(var(--btp-surface-2))] p-2 text-xs text-[rgb(var(--btp-text))]">
          <span className="font-bold">{entry.action.replace("SALE_CORRECTION_", "")}</span> · {entry.actor} · {entry.date ? new Date(entry.date).toLocaleString("id-ID") : "-"}<p className="mt-1 whitespace-pre-wrap break-words">{entry.note || "-"}</p>
        </div>)}
      </div>}
    </section>
  );
}
