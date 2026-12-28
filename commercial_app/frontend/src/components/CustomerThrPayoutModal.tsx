import "../pages/studio-debts.css";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import {
  Building2,
  CheckCircle2,
  Coins,
  Loader2,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";

import api from "../api/api";
import { useToast } from "./ui/toast-context";

type Customer = {
  id: number;
  customer_name: string;
  thrBalance?: number | string | null;
};

type FundingSource =
  | "THR_CASH_RESERVE"
  | "CASH_STORAGE"
  | "BUSINESS_BANK"
  | "CASH_DRAWER";

type CustomerThrPayoutModalProps = {
  open: boolean;
  customer: Customer | null;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
};

const FUNDING_OPTIONS: {
  value: FundingSource;
  label: string;
  description: string;
  icon: typeof WalletCards;
}[] = [
  {
    value: "THR_CASH_RESERVE",
    label: "Kas THR",
    description: "Default. Menggunakan uang fisik THR yang sudah disisihkan.",
    icon: Coins,
  },
  {
    value: "CASH_STORAGE",
    label: "Kas Simpanan",
    description: "Default. Uang THR keluar dari kas usaha yang disimpan.",
    icon: WalletCards,
  },
  {
    value: "BUSINESS_BANK",
    label: "Rekening Usaha",
    description: "Untuk THR yang diberikan via transfer/rekening.",
    icon: Building2,
  },
  {
    value: "CASH_DRAWER",
    label: "Kas Laci",
    description: "Gunakan hanya kalau uang benar-benar keluar dari laci hari ini.",
    icon: Wallet,
  },
];

function formatRupiah(value: number | string | null | undefined) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatMoneyInput(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

function parseMoneyInput(value: string) {
  return Number(String(value || "").replace(/[^\d]/g, "") || 0);
}

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

export default function CustomerThrPayoutModal({
  open,
  customer,
  onClose,
  onSuccess,
}: CustomerThrPayoutModalProps) {
  const toast = useToast();
  const [amountText, setAmountText] = useState("");
  const [notes, setNotes] = useState("");
  const [fundingSource, setFundingSource] =
    useState<FundingSource>("THR_CASH_RESERVE");
  const [submitting, setSubmitting] = useState(false);

  const balance = Number(customer?.thrBalance || 0);
  const amount = useMemo(() => parseMoneyInput(amountText), [amountText]);
  const invalidAmount = amount <= 0 || amount > balance;

  const selectedFunding = FUNDING_OPTIONS.find(
    (option) => option.value === fundingSource,
  );

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleSubmit = async () => {
    if (!customer) return;

    if (amount <= 0) {
      toast.warning(
        "Nominal THR wajib diisi",
        "Masukkan nominal THR yang ingin diberikan ke customer.",
      );
      return;
    }

    if (amount > balance) {
      toast.warning(
        "Nominal melebihi saldo",
        `Saldo THR ${customer.customer_name} hanya ${formatRupiah(balance)}.`,
      );
      return;
    }

    try {
      setSubmitting(true);

      await api.post(`/customer-thr/customers/${customer.id}/give`, {
        amount,
        fundingSource,
        funding_source: fundingSource,
        notes: notes.trim() || null,
      });

      toast.success(
        "THR berhasil diberikan",
        `${formatRupiah(amount)} diberikan ke ${customer.customer_name} dari ${selectedFunding?.label || "Kas THR"}.`,
      );

      setAmountText("");
      setNotes("");
      setFundingSource("THR_CASH_RESERVE");
      await onSuccess();
    } catch (error) {
      toast.error(
        "Gagal memberikan THR",
        getApiMessage(
          error,
          "Saldo THR belum berhasil dikurangi. Periksa koneksi backend.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!open || !customer || typeof document === "undefined") return null;

  return createPortal(
    <div className="studio-debts-portal studio-thr-payout forma-dialog-backdrop fixed inset-0 z-[10030] grid place-items-center px-4 py-6 text-[rgb(var(--btp-text))]">
      <button
        type="button"
        aria-label="Tutup modal berikan THR"
        onClick={handleClose}
        className="customer-backdrop-enter absolute inset-0 cursor-default master-panel/42 backdrop-blur-[1px]"
      />

      <div className="customer-modal-enter relative z-10 flex max-h-[calc(100dvh-3rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] master-modal-panel shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-warning-readable-soft))] btp-warning-readable-text ring-1 ring-yellow-400/15">
              <Coins size={18} />
            </span>
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-[0.13em] text-[rgb(var(--btp-primary))]">
                Berikan THR Customer
              </p>
              <h2 className="mt-1.5 truncate text-base font-black text-[rgb(var(--btp-text))]">
                {customer.customer_name}
              </h2>
              <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
                Saldo tersedia: {formatRupiah(balance)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X size={17} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                Nominal THR yang Diberikan
                <span className="ml-1 master-danger-text">*</span>
              </span>
              <div className="flex items-center gap-2 border-b border-[rgb(var(--btp-border))] focus-within:border-[rgb(var(--btp-primary-border))]">
                <span className="text-sm font-black text-[rgb(var(--btp-text-muted))]">
                  Rp
                </span>
                <input
                  autoFocus
                  inputMode="numeric"
                  value={amountText}
                  onChange={(event) => {
                    const nextAmount = parseMoneyInput(event.target.value);
                    setAmountText(formatMoneyInput(nextAmount));
                  }}
                  placeholder="0"
                  className="h-11 flex-1 bg-transparent text-right number-display text-lg font-black text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))]"
                />
              </div>
              {amount > balance && (
                <p className="mt-2 text-[10px] font-bold master-danger-text">
                  Nominal melebihi saldo THR customer.
                </p>
              )}
            </label>

            <button
              type="button"
              onClick={() => setAmountText(formatMoneyInput(balance))}
              disabled={submitting || balance <= 0}
              className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] px-4 text-xs font-black btp-warning-readable-text transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCircle2 size={15} />
              Gunakan seluruh saldo
            </button>

            <div>
              <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                Sumber Dana
              </span>
              <div className="studio-thr-funding grid gap-2 sm:grid-cols-2">
                {FUNDING_OPTIONS.map((option) => {
                  const active = fundingSource === option.value;
                  const Icon = option.icon;

                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFundingSource(option.value)}
                      disabled={submitting}
                      className={`min-h-[92px] cursor-pointer rounded-2xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        active
                          ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))]"
                          : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.58)] hover:border-[rgb(var(--btp-primary-border))]"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                          active
                            ? "bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))]"
                            : "bg-[rgb(var(--btp-surface-2)/0.58)] text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        <Icon size={15} />
                      </span>
                      <span
                        className={`mt-2 block text-xs font-black ${
                          active
                            ? "text-[rgb(var(--btp-primary))]"
                            : "text-[rgb(var(--btp-text-muted))]"
                        }`}
                      >
                        {option.label}
                      </span>
                      <span className="mt-1 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-soft))]">
                        {option.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-soft))]">
                Catatan
              </span>
              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Contoh: THR diberikan langsung ke customer"
                className="w-full resize-none border-b border-[rgb(var(--btp-border))] bg-transparent py-2 text-sm font-semibold leading-5 text-[rgb(var(--btp-text-muted))] outline-none transition placeholder:text-[rgb(var(--btp-text-soft))] focus:border-[rgb(var(--btp-primary-border))]"
              />
            </label>
          </div>
          <div className="live6-thr-preview mt-4 rounded-2xl border border-[rgb(var(--btp-warning-readable-border))] bg-[rgb(var(--btp-warning-readable-soft))] px-4 py-3">
            <p className="text-[10px] font-black uppercase tracking-[0.10em] btp-warning-readable-text">
              Saldo THR Setelah Diberikan
            </p>
            <p className="number-display mt-2 text-xl font-black text-[rgb(var(--btp-text))]">
              {formatRupiah(Math.max(balance - amount, 0))}
            </p>
            <p className="mt-1 text-[10px] font-semibold text-[rgb(var(--btp-text-muted))]">
              Transaksi ini mengurangi saldo THR customer, total THR reserve, dan mencatat uang keluar sesuai sumber dana yang dipilih.
            </p>
          </div>
        </div>

        <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            className="min-h-10 cursor-pointer master-soft-panel rounded-xl border px-5 text-xs font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || invalidAmount}
            className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[rgb(var(--btp-primary))] text-[rgb(var(--btp-primary-foreground))] px-5 text-xs font-black transition hover:bg-[rgb(var(--btp-primary))] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Coins size={14} />
            )}
            {submitting ? "Menyimpan..." : "Berikan THR"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
