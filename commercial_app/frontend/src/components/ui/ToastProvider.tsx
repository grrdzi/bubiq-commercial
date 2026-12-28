import {
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ToastContext,
  type ToastContextType,
  type ToastType,
} from "./toast-context";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";

type Toast = {
  id: number;
  type: ToastType;
  title: string;
  message?: string;
};

const TOAST_DURATION = 4200;
const MAX_TOASTS = 4;

/*
 * Modern Toast Light/Dark v4:
 * - Toast stack is rendered through createPortal(document.body) without setState in useEffect.
 * - Toast z-index is above modal/backdrop layers.
 * - Warning/info colors adapt to light/dark mode.
 * - Toast API remains unchanged.
 */

const toastConfig: Record<
  ToastType,
  {
    icon: typeof CheckCircle2;
    label: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    label: "Success",
  },
  error: {
    icon: AlertCircle,
    label: "Error",
  },
  warning: {
    icon: AlertTriangle,
    label: "Warning",
  },
  info: {
    icon: Info,
    label: "Info",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback(
    (type: ToastType, title: string, message?: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);

      setToasts((prev) => {
        const next = [
          { id, type, title, message },
          ...prev,
        ];

        return next.slice(0, MAX_TOASTS);
      });

      window.setTimeout(() => {
        removeToast(id);
      }, TOAST_DURATION);
    },
    [removeToast],
  );

  const value: ToastContextType = useMemo(
    () => ({
      success: (title, message) => addToast("success", title, message),
      error: (title, message) => addToast("error", title, message),
      warning: (title, message) => addToast("warning", title, message),
      info: (title, message) => addToast("info", title, message),
    }),
    [addToast],
  );

  const toastLayer = (
    <>
      <style>{`
        @keyframes btpToastEnter {
          from {
            opacity: 0;
            transform: translateY(8px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        @keyframes btpToastProgress {
          from { width: 100%; }
          to { width: 0%; }
        }

        .btp-toast-enter {
          animation: btpToastEnter 220ms cubic-bezier(.2,.8,.2,1) both;
        }

        .btp-toast-progress {
          animation: btpToastProgress ${TOAST_DURATION}ms linear both;
        }

        .btp-toast-stack {
          pointer-events: none;
          position: fixed;
          inset-inline: 0.75rem;
          bottom: 1rem;
          z-index: 2147483647;
          display: flex;
          flex-direction: column-reverse;
          gap: 0.75rem;
          isolation: isolate;
        }

        @media (min-width: 640px) {
          .btp-toast-stack {
            left: auto;
            right: 1.5rem;
            top: 1.5rem;
            bottom: auto;
            width: 390px;
            flex-direction: column;
          }
        }

        .btp-toast-card {
          pointer-events: auto;
          position: relative;
          overflow: hidden;
          border-radius: 1rem;
          border: 1px solid;
          padding: 1rem 2.75rem 1rem 1rem;
          color: rgb(var(--btp-text));
          background: rgb(var(--btp-card));
          box-shadow:
            0 1px 0 rgb(255 255 255 / 0.08) inset,
            0 24px 70px rgb(0 0 0 / 0.28);
        }

        .btp-toast-content {
          display: flex;
          align-items: flex-start;
          gap: 0.75rem;
        }

        .btp-toast-icon {
          margin-top: 0.125rem;
          display: flex;
          height: 2.25rem;
          width: 2.25rem;
          flex-shrink: 0;
          align-items: center;
          justify-content: center;
          border-radius: 0.75rem;
          box-shadow: 0 1px 0 rgb(255 255 255 / 0.08) inset;
        }

        .btp-toast-body {
          min-width: 0;
          flex: 1;
        }

        .btp-toast-label {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          opacity: 0.72;
        }

        .btp-toast-title {
          margin-top: 0.25rem;
          font-size: 14px;
          font-weight: 900;
          line-height: 1.35;
          letter-spacing: -0.01em;
        }

        .btp-toast-message {
          margin-top: 0.375rem;
          font-size: 12px;
          font-weight: 650;
          line-height: 1.55;
          opacity: 0.86;
        }

        .btp-toast-close {
          position: absolute;
          right: 0.75rem;
          top: 0.75rem;
          display: flex;
          height: 1.75rem;
          width: 1.75rem;
          cursor: pointer;
          align-items: center;
          justify-content: center;
          border-radius: 0.625rem;
          color: currentColor;
          opacity: 0.56;
          transition:
            opacity 160ms ease,
            background-color 160ms ease,
            transform 160ms ease;
        }

        .btp-toast-close:hover {
          background: rgb(255 255 255 / 0.10);
          opacity: 1;
          transform: translateY(-1px);
        }

        .btp-toast-progress-track {
          position: absolute;
          inset-inline: 0;
          bottom: 0;
          height: 3px;
          background: rgb(255 255 255 / 0.10);
        }

        .btp-toast-progress {
          height: 100%;
        }

        /* DARK MODE */
        :root:not([data-theme="light"]) .btp-toast-success,
        :root[data-theme="dark"] .btp-toast-success {
          border-color: rgb(52 211 153 / 0.24);
          background:
            linear-gradient(135deg, rgb(6 78 59 / 0.98), rgb(5 46 39 / 0.98));
          color: rgb(236 253 245);
        }

        :root:not([data-theme="light"]) .btp-toast-error,
        :root[data-theme="dark"] .btp-toast-error {
          border-color: rgb(251 113 133 / 0.26);
          background:
            linear-gradient(135deg, rgb(127 29 29 / 0.98), rgb(76 5 25 / 0.98));
          color: rgb(255 241 242);
        }

        :root:not([data-theme="light"]) .btp-toast-warning,
        :root[data-theme="dark"] .btp-toast-warning {
          border-color: rgb(245 158 11 / 0.30);
          background:
            linear-gradient(135deg, rgb(92 49 10 / 0.98), rgb(69 26 3 / 0.98));
          color: rgb(255 251 235);
        }

        :root:not([data-theme="light"]) .btp-toast-info,
        :root[data-theme="dark"] .btp-toast-info {
          border-color: rgb(var(--btp-primary-border) / 0.82);
          background:
            linear-gradient(135deg, rgb(15 23 42 / 0.98), rgb(var(--btp-primary-soft) / 0.98));
          color: rgb(var(--btp-text));
        }

        :root:not([data-theme="light"]) .btp-toast-success .btp-toast-icon,
        :root[data-theme="dark"] .btp-toast-success .btp-toast-icon {
          background: rgb(52 211 153 / 0.14);
          color: rgb(167 243 208);
          box-shadow: 0 0 28px rgb(52 211 153 / 0.14);
        }

        :root:not([data-theme="light"]) .btp-toast-error .btp-toast-icon,
        :root[data-theme="dark"] .btp-toast-error .btp-toast-icon {
          background: rgb(251 113 133 / 0.14);
          color: rgb(254 205 211);
          box-shadow: 0 0 28px rgb(251 113 133 / 0.14);
        }

        :root:not([data-theme="light"]) .btp-toast-warning .btp-toast-icon,
        :root[data-theme="dark"] .btp-toast-warning .btp-toast-icon {
          background: rgb(251 191 36 / 0.16);
          color: rgb(254 240 138);
          box-shadow: 0 0 28px rgb(245 158 11 / 0.14);
        }

        :root:not([data-theme="light"]) .btp-toast-info .btp-toast-icon,
        :root[data-theme="dark"] .btp-toast-info .btp-toast-icon {
          background: rgb(var(--btp-primary-soft) / 1);
          color: rgb(var(--btp-primary));
          box-shadow: 0 0 28px rgb(var(--btp-primary-glow));
        }

        /* LIGHT MODE */
        :root[data-theme="light"] .btp-toast-card {
          box-shadow:
            0 1px 0 rgb(255 255 255 / 0.88) inset,
            0 18px 48px rgb(15 23 42 / 0.18);
        }

        :root[data-theme="light"] .btp-toast-success {
          border-color: rgb(16 185 129 / 0.30);
          background:
            linear-gradient(135deg, rgb(236 253 245 / 1), rgb(209 250 229 / 1));
          color: rgb(6 95 70);
        }

        :root[data-theme="light"] .btp-toast-error {
          border-color: rgb(244 63 94 / 0.28);
          background:
            linear-gradient(135deg, rgb(255 241 242 / 1), rgb(255 228 230 / 1));
          color: rgb(159 18 57);
        }

        :root[data-theme="light"] .btp-toast-warning {
          border-color: rgb(217 119 6 / 0.34);
          background:
            linear-gradient(135deg, rgb(255 251 235 / 1), rgb(254 243 199 / 1));
          color: rgb(120 53 15);
        }

        :root[data-theme="light"] .btp-toast-info {
          border-color: rgb(var(--btp-primary-border));
          background:
            linear-gradient(135deg, rgb(255 255 255 / 1), rgb(var(--btp-primary-soft) / 1));
          color: rgb(15 23 42);
        }

        :root[data-theme="light"] .btp-toast-success .btp-toast-icon {
          background: rgb(16 185 129 / 0.14);
          color: rgb(4 120 87);
        }

        :root[data-theme="light"] .btp-toast-error .btp-toast-icon {
          background: rgb(244 63 94 / 0.12);
          color: rgb(190 18 60);
        }

        :root[data-theme="light"] .btp-toast-warning .btp-toast-icon {
          background: rgb(245 158 11 / 0.18);
          color: rgb(146 64 14);
        }

        :root[data-theme="light"] .btp-toast-info .btp-toast-icon {
          background: rgb(var(--btp-primary-soft) / 1);
          color: rgb(var(--btp-primary));
        }

        :root[data-theme="light"] .btp-toast-info .btp-toast-label,
        :root[data-theme="light"] .btp-toast-info .btp-toast-message {
          color: rgb(51 65 85);
        }

        .btp-toast-success .btp-toast-progress {
          background: rgb(52 211 153);
        }

        .btp-toast-error .btp-toast-progress {
          background: rgb(251 113 133);
        }

        .btp-toast-warning .btp-toast-progress {
          background: rgb(245 158 11);
        }

        .btp-toast-info .btp-toast-progress {
          background: rgb(var(--btp-primary));
        }

        @media (prefers-reduced-motion: reduce) {
          .btp-toast-enter,
          .btp-toast-progress {
            animation: none;
          }
        }
      `}</style>

      <div className="btp-toast-stack">
        {toasts.map((toast) => {
          const config = toastConfig[toast.type];
          const Icon = config.icon;

          return (
            <div
              key={toast.id}
              role="status"
              aria-live={toast.type === "error" ? "assertive" : "polite"}
              className={`btp-toast-enter btp-toast-card btp-toast-${toast.type}`}
            >
              <div className="btp-toast-content">
                <div className="btp-toast-icon">
                  <Icon size={18} />
                </div>

                <div className="btp-toast-body">
                  <p className="btp-toast-label">
                    {config.label}
                  </p>

                  <p className="btp-toast-title">
                    {toast.title}
                  </p>

                  {toast.message && (
                    <p className="btp-toast-message">
                      {toast.message}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => removeToast(toast.id)}
                className="btp-toast-close"
              >
                <X size={14} />
              </button>

              <div className="btp-toast-progress-track">
                <div className="btp-toast-progress" />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {typeof document !== "undefined" &&
        createPortal(toastLayer, document.body)}
    </ToastContext.Provider>
  );
}
