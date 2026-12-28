import { useState, type ReactNode } from "react";
import {
  ConfirmContext,
  type ConfirmOptions,
  type ConfirmVariant,
} from "./confirm-context";
import {
  AlertTriangle,
  Info,
  ShieldAlert,
  X,
} from "lucide-react";

type ConfirmState = ConfirmOptions & {
  open: boolean;
  resolve?: (value: boolean) => void;
};

const variantConfig: Record<
  ConfirmVariant,
  {
    icon: typeof AlertTriangle;
    eyebrow: string;
    iconWrap: string;
    confirmButton: string;
    defaultConfirmText: string;
  }
> = {
  danger: {
    icon: ShieldAlert,
    eyebrow: "Aksi Berisiko",
    iconWrap:
      "border-rose-500/25 bg-rose-500/12 text-rose-400 shadow-[0_0_32px_rgba(244,63,94,0.16)]",
    confirmButton:
      "bg-rose-500 text-white hover:bg-rose-400 focus-visible:ring-rose-400/40",
    defaultConfirmText: "Ya, lanjutkan",
  },
  warning: {
    icon: AlertTriangle,
    eyebrow: "Perlu Konfirmasi",
    iconWrap:
      "border-amber-500/25 bg-amber-500/12 text-amber-400 shadow-[0_0_32px_rgba(245,158,11,0.16)]",
    confirmButton:
      "bg-amber-400 text-slate-950 hover:bg-amber-300 focus-visible:ring-amber-400/40",
    defaultConfirmText: "Lanjutkan",
  },
  info: {
    icon: Info,
    eyebrow: "Konfirmasi",
    iconWrap:
      "border-cyan-500/25 bg-cyan-500/12 text-cyan-400 shadow-[0_0_32px_rgba(34,211,238,0.16)]",
    confirmButton:
      "bg-cyan-400 text-slate-950 hover:bg-cyan-300 focus-visible:ring-cyan-400/40",
    defaultConfirmText: "OK",
  },
};

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    open: false,
    title: "",
    variant: "danger",
  });

  const confirm = (options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({
        ...options,
        variant: options.variant || "danger",
        open: true,
        resolve,
      });
    });
  };

  const close = (result: boolean) => {
    confirmState.resolve?.(result);

    setConfirmState({
      open: false,
      title: "",
      variant: "danger",
    });
  };

  const variant = confirmState.variant || "danger";
  const config = variantConfig[variant];
  const Icon = config.icon;

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}

      {confirmState.open && (
        <div className="forma-dialog-backdrop fixed inset-0 z-[2147483600] flex items-center justify-center bg-slate-950/75 px-4 py-6 backdrop-blur-[5px]">
          <style>{`
            @keyframes btpConfirmOverlayEnter {
              from { opacity: 0; }
              to { opacity: 1; }
            }

            @keyframes btpConfirmPanelEnter {
              from {
                opacity: 0;
                transform: translateY(10px) scale(0.97);
              }
              to {
                opacity: 1;
                transform: translateY(0) scale(1);
              }
            }

            .btp-confirm-overlay-enter {
              animation: btpConfirmOverlayEnter 160ms ease-out both;
            }

            .btp-confirm-panel-enter {
              animation: btpConfirmPanelEnter 190ms cubic-bezier(.2,.8,.2,1) both;
            }

            @media (prefers-reduced-motion: reduce) {
              .btp-confirm-overlay-enter,
              .btp-confirm-panel-enter {
                animation: none;
              }
            }
          `}</style>

          <button
            type="button"
            aria-label="Tutup konfirmasi"
            onClick={() => close(false)}
            className="btp-confirm-overlay-enter absolute inset-0 cursor-default"
          />

          <div role="alertdialog" aria-modal="true" aria-label={confirmState.title} className="forma-confirm forma-dialog-surface btp-confirm-panel-enter relative z-10 w-full max-w-[420px] overflow-hidden rounded-3xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] text-[rgb(var(--btp-text))] shadow-[0_34px_110px_rgba(0,0,0,0.55)]">
            <div className="relative p-5 sm:p-6">
              <button
                type="button"
                onClick={() => close(false)}
                aria-label="Tutup"
                className="absolute right-4 top-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)] hover:text-[rgb(var(--btp-text))]"
              >
                <X size={16} />
              </button>

              <div
                className={`flex h-11 w-11 items-center justify-center rounded-2xl border ${config.iconWrap}`}
              >
                <Icon size={24} />
              </div>

              <div className="mt-4 text-left">
                <p className="text-[10px] font-bold tracking-[0.04em] text-[rgb(var(--btp-text-soft))]">
                  {config.eyebrow}
                </p>

                <h3 className="mt-2 text-lg font-black tracking-[-0.03em] text-[rgb(var(--btp-text))]">
                  {confirmState.title}
                </h3>

                {confirmState.message && (
                  <p className="mt-2 text-sm font-semibold leading-relaxed text-[rgb(var(--btp-text-muted))]">
                    {confirmState.message}
                  </p>
                )}
              </div>
            </div>

            <div className="forma-confirm-actions grid grid-cols-2 gap-2 border-t border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.48)] p-4">
              <button
                type="button"
                onClick={() => close(false)}
                autoFocus
                className="h-10 cursor-pointer rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-card))] text-sm font-black text-[rgb(var(--btp-text-muted))] transition hover:bg-[rgb(var(--btp-surface-2)/0.70)] hover:text-[rgb(var(--btp-text))] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgb(var(--btp-primary)/0.18)]"
              >
                {confirmState.cancelText || "Batal"}
              </button>

              <button
                type="button"
                onClick={() => close(true)}
                className={`h-10 cursor-pointer rounded-xl text-sm font-black shadow-[0_14px_32px_rgba(0,0,0,0.18)] transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 ${config.confirmButton}`}
              >
                {confirmState.confirmText || config.defaultConfirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
