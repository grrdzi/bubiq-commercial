import "../pages/studio-final.css";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, LockKeyhole, ReceiptText, X } from "lucide-react";
import {
  buildCanonicalReceiptDraft,
  getCanonicalReceiptDisplayLines,
  moveCanonicalReceiptLine,
  normalizeCanonicalReceiptOrder,
  type CanonicalReceiptDraft,
  type CanonicalReceiptLine,
} from "../utils/commercialReceiptPresentation";

/**
 * M2B2-3B1: reusable read-only receipt-order editor.
 * IMPORTANT: staged but NOT wired to POSPage / sale POST yet.
 * Props.lines must eventually come from a backend-confirmed complete sale-line
 * quote (including bundle/component expansions), not raw cart positions.
 */
type Props = {
  lines: CanonicalReceiptLine[];
  initialOrder?: string[] | null;
  onSave: (draft: CanonicalReceiptDraft) => void;
  onClose: () => void;
  onReset?: () => void;
};

const rupiah = (value: number) => new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", maximumFractionDigits: 2,
}).format(value);

export default function CommercialReceiptOrderModal({
  lines, initialOrder, onSave, onClose, onReset,
}: Props) {
  // A new mount starts from the current canonical source; parent must key by
  // quote/version when a new quote arrives.
  const [order, setOrder] = useState(() => normalizeCanonicalReceiptOrder(lines, initialOrder));
  const display = useMemo(() => getCanonicalReceiptDisplayLines(lines, order), [lines, order]);
  const hasMoved = order.some((id, index) => id !== lines[index]?.id);

  function save() {
    // This throws on stale/missing/duplicate IDs. No modified name, price,
    // quantity, invoice total, or payment metadata is returned to the caller.
    onSave(buildCanonicalReceiptDraft(lines, order));
  }

  return (
    <div className="studio-final-portal forma-dialog-backdrop fixed inset-0 z-[2147483000] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm"
      role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="bubiq-canonical-receipt-title"
        className="live7-receipt-order studio-receipt-order w-full max-w-xl overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] text-[rgb(var(--btp-text))] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] p-5">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-teal-500">
              <ReceiptText size={15} /> BUBIQ COMMERCIAL
            </div>
            <h2 id="bubiq-canonical-receipt-title" className="text-lg font-black">Atur urutan nota</h2>
            <p className="mt-1 text-xs leading-5 text-[rgb(var(--btp-text-soft))]">
              Urutkan baris transaksi dengan panah. Nama, jumlah, harga, dan nominal tetap mengikuti transaksi asli.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup pengaturan nota"
            className="cursor-pointer rounded-xl p-2 hover:bg-[rgb(var(--btp-surface-2))]">
            <X size={18} />
          </button>
        </header>
        <div className="live7-receipt-lines min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {display.map((line, index) => (
            <div key={line.id} className="live7-receipt-line flex items-center gap-3 rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2))] p-3">
              <span className="w-6 shrink-0 text-center text-xs font-bold text-[rgb(var(--btp-text-soft))]">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="break-words text-sm font-semibold" title={line.name}>{line.name}</div>
                <div className="mt-1 text-xs text-[rgb(var(--btp-text-soft))]">
                  {line.kind === "SERVICE" ? "Jasa toko" : line.unitName || "Barang"} · {line.quantity} × {rupiah(line.unitPrice)}
                </div>
              </div>
              <div className="shrink-0 text-right text-sm font-semibold">{rupiah(line.total)}</div>
              <div className="flex shrink-0 flex-col gap-1">
                <button type="button" disabled={index === 0} aria-label={`Pindahkan ${line.name} ke atas`}
                  onClick={() => setOrder((current) => moveCanonicalReceiptLine(lines, current, line.id, -1))}
                  className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] p-1.5 hover:bg-[rgb(var(--btp-surface))] disabled:cursor-not-allowed disabled:opacity-30"><ArrowUp size={15}/></button>
                <button type="button" disabled={index === display.length - 1} aria-label={`Pindahkan ${line.name} ke bawah`}
                  onClick={() => setOrder((current) => moveCanonicalReceiptLine(lines, current, line.id, 1))}
                  className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] p-1.5 hover:bg-[rgb(var(--btp-surface))] disabled:cursor-not-allowed disabled:opacity-30"><ArrowDown size={15}/></button>
              </div>
            </div>
          ))}
        </div>
        <footer className="space-y-3 border-t border-[rgb(var(--btp-border))] p-4">
          <p className="flex items-start gap-2 text-xs leading-5 text-[rgb(var(--btp-text-soft))]">
            <LockKeyhole size={15} className="mt-0.5 shrink-0 text-teal-500"/>
            Pengaturan nota tidak membuat produk, jasa, piutang, diskon, maupun pembayaran baru.
            Tambah jasa sebenarnya melalui transaksi POS.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {onReset && <button type="button" onClick={onReset} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2 text-xs font-semibold">Nonaktifkan urutan</button>}
            <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-3 py-2 text-xs font-semibold">Batal</button>
            <button type="button" disabled={!hasMoved} onClick={save}
              className="cursor-pointer rounded-lg bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">
              Simpan urutan nota
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
