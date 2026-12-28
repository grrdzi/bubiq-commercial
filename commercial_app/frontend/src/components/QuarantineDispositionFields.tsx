import { CircleAlert, ShieldAlert, Warehouse } from "lucide-react";

export type ReturnReasonCode =
  | "BARANG_BERMASALAH"
  | "SALAH_BARANG_UKURAN"
  | "TUKAR_TIPE_UPGRADE"
  | "CUSTOMER_BERUBAH_PILIHAN"
  | "LAINNYA";

export type ItemConditionCode =
  | "SALEABLE"
  | "UNINSPECTED"
  | "PROBLEMATIC"
  | "HEAVY_DAMAGE"
  | "DAMAGED_PACKAGING"
  | "MISSING_COMPONENT";

export function getStockDestination(args: {
  reasonCode: ReturnReasonCode;
  conditionCode: ItemConditionCode;
}) {
  return args.reasonCode === "BARANG_BERMASALAH" ||
    args.conditionCode !== "SALEABLE"
    ? "QUARANTINE"
    : "SELLABLE";
}

export function requiresCustomerComplaint(args: {
  reasonCode: ReturnReasonCode;
  conditionCode: ItemConditionCode;
}) {
  return (
    args.reasonCode === "BARANG_BERMASALAH" ||
    ["PROBLEMATIC", "HEAVY_DAMAGE", "MISSING_COMPONENT"].includes(
      args.conditionCode,
    )
  );
}

type Props = {
  reasonCode: ReturnReasonCode;
  conditionCode: ItemConditionCode;
  customerComplaint: string;
  locationNote: string;
  onReasonCodeChange: (value: ReturnReasonCode) => void;
  onConditionCodeChange: (value: ItemConditionCode) => void;
  onCustomerComplaintChange: (value: string) => void;
  onLocationNoteChange: (value: string) => void;
  compact?: boolean;
};

const inputClass =
  "w-full rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-strong))] px-3 py-2.5 text-sm font-semibold text-[rgb(var(--btp-text))] outline-none transition focus:border-[rgb(var(--btp-primary))]";

export default function QuarantineDispositionFields({
  reasonCode,
  conditionCode,
  customerComplaint,
  locationNote,
  onReasonCodeChange,
  onConditionCodeChange,
  onCustomerComplaintChange,
  onLocationNoteChange,
  compact = false,
}: Props) {
  const destination = getStockDestination({ reasonCode, conditionCode });
  const complaintRequired = requiresCustomerComplaint({
    reasonCode,
    conditionCode,
  });

  return (
    <div className={`space-y-3 ${compact ? "" : "rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface))] p-4"}`}>
      <div className="flex items-start gap-3">
        {destination === "QUARANTINE" ? (
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
        ) : (
          <Warehouse className="mt-0.5 size-4 shrink-0 text-emerald-400" />
        )}
        <div>
          <p className="text-xs font-black text-[rgb(var(--btp-text))]">
            Tujuan barang: {destination === "QUARANTINE" ? "Stok Karantina" : "Stok Jual"}
          </p>
          <p className="mt-1 text-[11px] font-medium leading-4 text-[rgb(var(--btp-text-soft))]">
            {destination === "QUARANTINE"
              ? "Barang tidak menambah stok tersedia di POS dan dapat diretur langsung ke supplier."
              : "Barang dinyatakan baik dan akan kembali menjadi stok yang dapat dijual."}
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
            Alasan barang kembali
          </span>
          <select
            value={reasonCode}
            onChange={(event) =>
              onReasonCodeChange(event.target.value as ReturnReasonCode)
            }
            className={inputClass}
          >
            <option value="BARANG_BERMASALAH">Barang bermasalah</option>
            <option value="SALAH_BARANG_UKURAN">Salah barang / ukuran</option>
            <option value="TUKAR_TIPE_UPGRADE">Tukar tipe / upgrade</option>
            <option value="CUSTOMER_BERUBAH_PILIHAN">Customer berubah pilihan</option>
            <option value="LAINNYA">Lainnya</option>
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
            Kondisi barang
          </span>
          <select
            value={conditionCode}
            onChange={(event) =>
              onConditionCodeChange(event.target.value as ItemConditionCode)
            }
            className={inputClass}
          >
            <option value="UNINSPECTED">Belum diperiksa</option>
            <option value="PROBLEMATIC">Barang bermasalah</option>
            <option value="SALEABLE">Baik dan dapat dijual</option>
            <option value="HEAVY_DAMAGE">Rusak berat</option>
            <option value="DAMAGED_PACKAGING">Kemasan rusak</option>
            <option value="MISSING_COMPONENT">Kurang komponen</option>
          </select>
        </label>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
          Keluhan customer {complaintRequired ? "*" : ""}
        </span>
        <textarea
          value={customerComplaint}
          onChange={(event) => onCustomerComplaintChange(event.target.value)}
          rows={2}
          placeholder="Contoh: pompa tidak kuat mengangkat air, suara kasar, atau mati setelah beberapa menit"
          className={`${inputClass} resize-none`}
        />
      </label>

      {destination === "QUARANTINE" && (
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.12em] text-[rgb(var(--btp-text-soft))]">
            Lokasi fisik karantina
          </span>
          <input
            value={locationNote}
            onChange={(event) => onLocationNoteChange(event.target.value)}
            placeholder="Contoh: Rak Karantina A / belakang gudang"
            className={inputClass}
          />
        </label>
      )}

      {complaintRequired && !customerComplaint.trim() && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2.5 text-amber-200">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <p className="text-[11px] font-semibold leading-4">
            Keluhan customer wajib diisi untuk barang bermasalah.
          </p>
        </div>
      )}
    </div>
  );
}
