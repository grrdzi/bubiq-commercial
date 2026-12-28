import "./studio-final.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  BarChart3,
  Boxes,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  LockKeyhole,
  PackageCheck,
  ReceiptText,
  Store,
  UserPlus,
  WalletCards,
  X,
} from "lucide-react";
import "./auth-focus.css";

type SetupStatus = {
  needs_setup: boolean;
  has_owner: boolean;
};

type FeatureStep = {
  eyebrow: string;
  title: string;
  description: string;
  visual: "transaction" | "fifo" | "debt" | "cash";
};

const API_URL = "http://127.0.0.1:3131/api";
const INTRO_STORAGE_KEY = "btp_setup_intro_seen";
const SETUP_LOGO_URL = "/bubiq-logo-dark.png";

const FEATURE_STEPS: FeatureStep[] = [
  {
    eyebrow: "POS / Transaksi",
    title: "Transaksi lebih cepat",
    description: "Kasir modern untuk penjualan yang rapi dan praktis.",
    visual: "transaction",
  },
  {
    eyebrow: "Inventory FIFO",
    title: "Stok & FIFO lebih rapi",
    description: "Kelola persediaan dan modal batch tanpa ribet.",
    visual: "fifo",
  },
  {
    eyebrow: "Piutang & Supplier",
    title: "Piutang lebih terpantau",
    description: "Pantau tagihan customer dan supplier dalam satu tempat.",
    visual: "debt",
  },
  {
    eyebrow: "Kas & Laporan",
    title: "Kas bisnis lebih terkontrol",
    description: "Pantau kas, bank, dan laporan dari satu dashboard.",
    visual: "cash",
  },
];

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function isSetupPreview() {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("preview") === "1";
}

function markIntroSeen() {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(INTRO_STORAGE_KEY, "true");
}

function SetupOwnerMotionStyles() {
  return (
    <style>
      {`
        @keyframes bubiqFadeUp {
          from { opacity: 0; transform: translate3d(0, 14px, 0); filter: blur(8px); }
          to { opacity: 1; transform: translate3d(0, 0, 0); filter: blur(0); }
        }

        @keyframes bubiqSlideIn {
          from { opacity: 0; transform: translate3d(0, 18px, 0) scale(.985); filter: blur(10px); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
        }

        @keyframes bubiqVisualIn {
          from { opacity: 0; transform: translate3d(0, 20px, 0) scale(.972); filter: blur(10px); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
        }

        @keyframes bubiqSwipeNext {
          from { opacity: 0; transform: translate3d(56px, 0, 0) scale(.985); filter: blur(12px); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
        }

        @keyframes bubiqSwipeBack {
          from { opacity: 0; transform: translate3d(-56px, 0, 0) scale(.985); filter: blur(12px); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
        }

        @keyframes bubiqSoftPop {
          from { opacity: 0; transform: translate3d(0, 10px, 0) scale(.965); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }

        @keyframes bubiqFloat {
          0%,100% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, -8px, 0); }
        }

        @keyframes bubiqPulse {
          0%,100% { opacity: .32; transform: scale(1); }
          50% { opacity: .68; transform: scale(1.04); }
        }

        @keyframes bubiqGlowDrift {
          0%,100% { opacity: .28; transform: translate3d(0,0,0) scale(1); }
          50% { opacity: .55; transform: translate3d(10px,-8px,0) scale(1.03); }
        }

        @keyframes bubiqGridMove {
          from { background-position: 0 0; }
          to { background-position: 56px 56px; }
        }

        .bubiq-fade-up { animation: bubiqFadeUp .7s cubic-bezier(.16,1,.3,1) both; will-change: transform, opacity, filter; }
        .bubiq-slide-in { animation: bubiqSlideIn .78s cubic-bezier(.16,1,.3,1) both; will-change: transform, opacity, filter; }
        .bubiq-visual-in { animation: bubiqVisualIn .86s cubic-bezier(.16,1,.3,1) .08s both; will-change: transform, opacity, filter; }
        .bubiq-swipe-next { animation: bubiqSwipeNext .66s cubic-bezier(.22,1,.36,1) both; will-change: transform, opacity, filter; }
        .bubiq-swipe-back { animation: bubiqSwipeBack .66s cubic-bezier(.22,1,.36,1) both; will-change: transform, opacity, filter; }
        .bubiq-soft-pop { animation: bubiqSoftPop .62s cubic-bezier(.16,1,.3,1) both; will-change: transform, opacity; }
        .bubiq-stagger > * { animation: bubiqSoftPop .58s cubic-bezier(.16,1,.3,1) both; }
        .bubiq-float { animation: bubiqFloat 8.5s ease-in-out infinite; }
        .bubiq-pulse { animation: bubiqPulse 7s ease-in-out infinite; }
        .bubiq-glow-drift { animation: bubiqGlowDrift 10s ease-in-out infinite; }
        .bubiq-grid {
          background-image:
            linear-gradient(rgba(255,255,255,.038) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,.038) 1px, transparent 1px);
          background-size: 56px 56px;
          animation: bubiqGridMove 34s linear infinite;
          mask-image: radial-gradient(circle at center, black, transparent 78%);
        }

        .bubiq-page-track {
          transition: transform .82s cubic-bezier(.22,1,.36,1);
          will-change: transform;
        }

        @media (prefers-reduced-motion: reduce) {
          .bubiq-fade-up, .bubiq-slide-in, .bubiq-visual-in, .bubiq-swipe-next, .bubiq-swipe-back, .bubiq-soft-pop, .bubiq-stagger > *, .bubiq-float, .bubiq-pulse, .bubiq-glow-drift, .bubiq-grid {
            animation: none !important;
            transition: none !important;
          }
        }
      `}
    </style>
  );
}

function BubiqLogo({ compact = false }: { compact?: boolean }) {
  return (
    <img
      src={SETUP_LOGO_URL}
      alt="Bubiq"
      className={`block object-contain object-left drop-shadow-[0_18px_36px_rgba(139,92,246,0.18)] ${
        compact
          ? "h-11 w-[168px] sm:h-12 sm:w-[184px]"
          : "h-16 w-[248px] sm:h-20 sm:w-[320px]"
      }`}
      draggable={false}
    />
  );
}

function FullscreenBackground() {
  return (
    <>
      <div className="bqfo-auth-background pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_18%_16%,rgba(139,92,246,0.22),transparent_28%),radial-gradient(circle_at_82%_80%,rgba(59,130,246,0.18),transparent_32%),radial-gradient(circle_at_50%_55%,rgba(124,58,237,0.16),transparent_44%),linear-gradient(135deg,#0f131d_0%,#070a12_48%,#0d1020_100%)]" />
      <div className="pointer-events-none fixed inset-0 bubiq-grid opacity-55" />
      <div className="bubiq-glow-drift pointer-events-none fixed left-[8%] top-[18%] h-72 w-72 rounded-full bg-violet-500/16 blur-3xl" />
      <div className="bubiq-glow-drift pointer-events-none fixed right-[8%] top-[18%] h-72 w-72 rounded-full bg-blue-500/14 blur-3xl" />
      <div className="bubiq-float pointer-events-none fixed bottom-[5%] left-[45%] h-80 w-80 rounded-full bg-purple-500/14 blur-3xl" />
      <span className="bubiq-float pointer-events-none fixed left-[18%] top-[24%] h-3.5 w-3.5 rounded-full bg-violet-500 shadow-[0_0_24px_rgba(139,92,246,0.72)]" />
      <span className="bubiq-pulse pointer-events-none fixed left-[25%] top-[17%] h-1.5 w-1.5 rounded-full bg-violet-300" />
      <span className="bubiq-pulse pointer-events-none fixed right-[18%] top-[36%] h-2 w-2 rounded-full bg-violet-400" />
      <span className="bubiq-float pointer-events-none fixed right-[22%] top-[45%] h-3 w-3 rounded-full bg-violet-700/70" />
    </>
  );
}

function AppHeader({ onClose }: { onClose?: () => void }) {
  return (
    <header className="relative z-20 flex h-20 shrink-0 items-center justify-between gap-4 px-5 pt-5 sm:px-8 lg:px-12 xl:px-16">
      <div className="flex min-w-0 items-center">
        <BubiqLogo compact />
      </div>

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 cursor-pointer items-center justify-center gap-2 px-4 rounded-full border border-white/[0.08] bg-white/[0.06] text-white/85 transition hover:bg-white/[0.11] hover:text-white"
          aria-label="Langsung ke formulir setup"
        >
          <span className="text-xs font-bold">Langsung ke setup</span><X size={16} />
        </button>
      )}
    </header>
  );
}

function MiniTile({
  icon: Icon,
  title,
  subtitle,
  tone,
  className = "",
}: {
  icon: ElementType;
  title: string;
  subtitle?: string;
  tone: "violet" | "green" | "yellow" | "blue";
  className?: string;
}) {
  const toneMap = {
    violet: "bg-violet-500/15 text-violet-300 shadow-[0_0_24px_rgba(139,92,246,0.16)]",
    green: "bg-emerald-500/15 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.14)]",
    yellow: "bg-amber-500/15 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.14)]",
    blue: "bg-sky-500/15 text-sky-300 shadow-[0_0_24px_rgba(14,165,233,0.14)]",
  };

  return (
    <div className={`rounded-[24px] border border-white/[0.06] bg-white/[0.055] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition duration-500 hover:-translate-y-0.5 hover:bg-white/[0.075] ${className}`}>
      <span className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl ${toneMap[tone]}`}>
        <Icon size={22} strokeWidth={2.2} />
      </span>
      <p className="text-[15px] font-black tracking-[-0.02em] text-white">{title}</p>
      {subtitle ? <p className="mt-1.5 text-[12px] font-semibold text-slate-400">{subtitle}</p> : null}
      <div className="mt-4 space-y-2">
        <div className="h-1.5 w-28 rounded-full bg-white/[0.10]" />
        <div className="h-1.5 w-20 rounded-full bg-white/[0.08]" />
      </div>
    </div>
  );
}

function GlassPanel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`bqfo-auth-panel relative overflow-hidden rounded-[34px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.075),rgba(255,255,255,0.035))] shadow-[0_32px_110px_rgba(0,0,0,0.34)] backdrop-blur-xl ${className}`}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_45%_105%,rgba(124,58,237,0.26),transparent_38%)]" />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function WelcomeVisual() {
  return (
    <GlassPanel className="w-full max-w-[620px] p-5 lg:p-6">
      <div className="absolute -bottom-10 left-1/2 h-20 w-64 -translate-x-1/2 rounded-full bg-violet-600/35 blur-3xl" />
      <div className="bqfo-auth-welcome-grid grid grid-cols-[68px_1fr] gap-5">
        <div className="rounded-[26px] border border-white/[0.05] bg-black/16 p-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500 text-white shadow-[0_0_28px_rgba(139,92,246,0.55)]" />
          <div className="mt-8 space-y-7 text-slate-600">
            <Store size={24} />
            <BarChart3 size={24} />
            <WalletCards size={24} />
            <PackageCheck size={24} />
          </div>
        </div>

        <div className="bubiq-stagger grid grid-cols-2 gap-4">
          <MiniTile icon={ReceiptText} title="POS / Transaksi" tone="violet" />
          <MiniTile icon={Boxes} title="Stok FIFO" tone="green" />
          <MiniTile icon={WalletCards} title="Piutang" tone="yellow" />
          <MiniTile icon={BarChart3} title="Laporan / Kas" tone="blue" />
        </div>
      </div>
    </GlassPanel>
  );
}

function TransactionVisual() {
  return (
    <GlassPanel className="w-full max-w-[640px] p-6 lg:p-8">
      <div className="mb-8 flex items-start justify-between gap-5">
        <div>
          <p className="text-sm font-semibold text-slate-300">Total</p>
          <p className="mt-1 text-[38px] font-black tracking-[-0.04em] text-white">Rp 0</p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-2xl bg-white/[0.065] px-5 py-3 text-sm font-black text-white">
          Keranjang
          <span className="grid h-7 w-7 place-items-center rounded-full bg-violet-500 text-xs">0</span>
        </div>
      </div>

      <div className="bubiq-stagger grid gap-4 sm:grid-cols-3">
        <MiniTile icon={WalletCards} title="Checkout" subtitle="Mulai penjualan" tone="violet" />
        <MiniTile icon={CreditCard} title="Pembayaran" subtitle="Terima pembayaran" tone="green" />
        <MiniTile icon={FileText} title="Struk" subtitle="Cetak atau kirim" tone="yellow" />
      </div>
    </GlassPanel>
  );
}

function FifoVisual() {
  return (
    <GlassPanel className="w-full max-w-[640px] p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap gap-2">
        <span className="rounded-full bg-violet-500/25 px-4 py-2 text-xs font-black text-violet-100">FIFO</span>
        <span className="rounded-full bg-white/[0.065] px-4 py-2 text-xs font-black text-slate-200">
          Stok real-time <span className="ml-1 text-emerald-300">●</span>
        </span>
      </div>

      <div className="space-y-4">
        <div className="rounded-[26px] border border-white/[0.055] bg-white/[0.055] p-5">
          <div className="flex items-center gap-5">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
              <Boxes size={25} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-4">
                <p className="text-lg font-black text-white">Batch lama</p>
                <p className="rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] font-bold text-slate-300">Keluar lebih dulu</p>
              </div>
              <p className="mt-1 text-xs font-semibold text-slate-400">Masuk lebih dulu</p>
              <div className="mt-4 h-2 w-36 rounded-full bg-gradient-to-r from-violet-500 to-violet-300" />
            </div>
            <CheckCircle2 size={26} className="text-violet-300" />
          </div>
        </div>

        <div className="mx-auto flex h-10 w-10 items-center justify-center text-violet-300">
          <ArrowRight size={24} className="rotate-90" />
        </div>

        <div className="rounded-[26px] border border-white/[0.045] bg-white/[0.04] p-5 opacity-85">
          <div className="flex items-center gap-5">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300">
              <Boxes size={25} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-4">
                <p className="text-lg font-black text-white">Batch baru</p>
                <p className="rounded-full bg-white/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-400">Keluar kemudian</p>
              </div>
              <p className="mt-1 text-xs font-semibold text-slate-500">Masuk belakangan</p>
              <div className="mt-4 h-2 w-24 rounded-full bg-white/[0.10]" />
            </div>
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}

function BillList({
  title,
  icon: Icon,
  items,
}: {
  title: string;
  icon: ElementType;
  items: readonly (readonly [string, string, string, string, "green" | "yellow" | "red"] )[];
}) {
  const toneMap = {
    green: "bg-emerald-500/18 text-emerald-200 ring-1 ring-emerald-300/10",
    yellow: "bg-amber-500/18 text-amber-200 ring-1 ring-amber-300/10",
    red: "bg-rose-500/20 text-rose-200 ring-1 ring-rose-300/10",
  };

  return (
    <div className="h-full rounded-[24px] border border-white/[0.055] bg-white/[0.042] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/16 text-violet-300">
          <Icon size={17} />
        </span>
        <p className="truncate text-[15px] font-black text-white">{title}</p>
      </div>

      <div className="bubiq-stagger space-y-2.5">
        {items.map(([name, code, status, amount, tone], index) => (
          <div
            key={code}
            className="rounded-[17px] border border-white/[0.035] bg-white/[0.045] px-3.5 py-2.5 transition duration-500 hover:bg-white/[0.065]"
            style={{ animationDelay: `${index * 70}ms` }}
          >
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-[13px] font-black leading-5 text-white">{name}</p>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9.5px] font-black ${toneMap[tone]}`}>{status}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-[10.5px] font-semibold leading-4 text-slate-400">
              <span>{code}</span>
              <span className="text-slate-300">{amount}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DebtVisual() {
  const customers = [
    ["Customer A", "INV-0012", "Lunas", "Rp 3.250.000", "green"],
    ["Customer B", "INV-0013", "Sebagian", "Rp 1.750.000", "yellow"],
    ["Customer C", "INV-0014", "Jatuh tempo", "Rp 2.100.000", "red"],
  ] as const;

  const suppliers = [
    ["Supplier A", "BILL-0031", "Lunas", "Rp 2.500.000", "green"],
    ["Supplier B", "BILL-0032", "Sebagian", "Rp 1.200.000", "yellow"],
    ["Supplier C", "BILL-0033", "Jatuh tempo", "Rp 950.000", "red"],
  ] as const;

  return (
    <GlassPanel className="w-full max-w-[780px] p-4 lg:p-5">
      <div className="grid items-start gap-4 md:grid-cols-2">
        <BillList title="Tagihan customer" icon={WalletCards} items={customers} />
        <BillList title="Tagihan supplier" icon={Store} items={suppliers} />
      </div>
    </GlassPanel>
  );
}

function CashVisual() {
  const rows = [
    { icon: WalletCards, label: "Kas Harian", amount: "Rp 12.450.000", sub: "Hari ini", tone: "violet" as const },
    { icon: Store, label: "Bank", amount: "Rp 35.780.000", sub: "Saldo tersedia", tone: "blue" as const },
    { icon: FileText, label: "Laporan", amount: "Rp 48.230.000", sub: "Total pendapatan", tone: "green" as const },
  ];

  const toneMap = {
    violet: "bg-violet-500/16 text-violet-300",
    blue: "bg-sky-500/16 text-sky-300",
    green: "bg-emerald-500/16 text-emerald-300",
  };

  const barMap = {
    violet: "from-violet-500 to-violet-300",
    blue: "from-sky-500 to-sky-300",
    green: "from-emerald-500 to-emerald-300",
  };

  return (
    <GlassPanel className="w-full max-w-[620px] p-6 lg:p-8">
      <div className="space-y-4">
        {rows.map((row, rowIndex) => {
          const Icon = row.icon;
          return (
            <div key={row.label} className="bqfo-auth-cash-row grid grid-cols-[60px_1fr_108px] items-center gap-5 rounded-[24px] border border-white/[0.045] bg-white/[0.045] p-5">
              <span className={`flex h-14 w-14 items-center justify-center rounded-2xl ${toneMap[row.tone]}`}>
                <Icon size={23} />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-300">{row.label}</p>
                <p className="text-2xl font-black tracking-[-0.03em] text-white">{row.amount}</p>
                <p className="text-xs font-semibold text-slate-500">{row.sub}</p>
              </div>
              <div className="flex h-14 items-end justify-end gap-2">
                {[34, 48, 26, 56, 42].map((height, index) => (
                  <span
                    key={`${row.label}-${height}-${index}`}
                    className={`w-2 rounded-full bg-gradient-to-t ${barMap[row.tone]}`}
                    style={{ height: `${Math.max(16, height - rowIndex * 4)}%` }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </GlassPanel>
  );
}

function StepVisual({ visual }: { visual: FeatureStep["visual"] }) {
  if (visual === "transaction") return <TransactionVisual />;
  if (visual === "fifo") return <FifoVisual />;
  if (visual === "debt") return <DebtVisual />;
  return <CashVisual />;
}

function ProgressDots({ activeIndex, total }: { activeIndex: number; total: number }) {
  return (
    <div className="flex gap-2">
      {Array.from({ length: total }).map((_, index) => (
        <span
          key={index}
          className={`bqfo-auth-dot h-2 rounded-full transition-all duration-300 ${index === activeIndex ? "w-8 bg-violet-500 shadow-[0_0_18px_rgba(139,92,246,0.72)]" : "w-2 bg-white/[0.16]"}`}
        />
      ))}
    </div>
  );
}

function SlideFrame({ children }: { children: ReactNode }) {
  return (
    <div className="bqfo-auth-slide relative z-10 mx-auto grid min-h-[calc(100vh-5.25rem)] w-full max-w-[1240px] items-center px-5 py-5 sm:px-8 lg:px-10 xl:px-14">
      {children}
    </div>
  );
}

function OnboardingCarousel({
  currentPage,
  pages,
}: {
  currentPage: number;
  pages: ReactNode[];
}) {
  return (
    <div className="relative z-10 overflow-hidden">
      <div
        className="bubiq-page-track flex"
        style={{ transform: `translate3d(-${currentPage * 100}%, 0, 0)` }}
      >
        {pages.map((page, index) => (
          <section
            key={index}
            aria-hidden={currentPage !== index} inert={currentPage !== index}
            className={`w-full shrink-0 ${currentPage === index ? "pointer-events-auto" : "pointer-events-none"}`}
          >
            {page}
          </section>
        ))}
      </div>
    </div>
  );
}

function WelcomeSlide({ onStart }: { onStart: () => void }) {
  return (
    <SlideFrame>
      <div className="bqfo-auth-slide-grid bubiq-slide-in grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr] xl:gap-16">
        <div className="max-w-[610px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-500/[0.10] px-4 py-2 text-[11px] font-black uppercase tracking-[0.18em] text-violet-200">
            <span className="h-2 w-2 rounded-full bg-violet-400 shadow-[0_0_18px_rgba(139,92,246,0.8)]" />
            Let&apos;s get started
          </div>

          <h1 className="mt-7 text-[44px] font-black leading-[1.03] tracking-[-0.055em] text-white sm:text-[58px] xl:text-[72px]">
            Satu aplikasi untuk operasional toko
          </h1>

          <p className="mt-6 max-w-[600px] text-[17px] font-semibold leading-8 text-slate-300 sm:text-[19px]">
            Bubiq membantu transaksi POS, stok FIFO, piutang, kas, dan laporan bisnis dalam satu sistem.
          </p>

          <button
            type="button"
            onClick={onStart}
            className="mt-9 flex h-[62px] w-full max-w-[360px] cursor-pointer items-center justify-center gap-2 rounded-2xl bqfo-auth-primary bg-gradient-to-r from-violet-600 via-indigo-500 to-violet-500 text-[16px] font-black text-white shadow-[0_22px_54px_rgba(124,58,237,0.30)] transition hover:scale-[1.012] hover:shadow-[0_24px_60px_rgba(124,58,237,0.38)] active:scale-[0.99]"
          >
            Let&apos;s get started
            <ArrowRight size={19} />
          </button>
        </div>

        <div className="justify-self-center lg:justify-self-end">
          <WelcomeVisual />
        </div>
      </div>
    </SlideFrame>
  );
}

function FeatureSlide({
  step,
  activeIndex,
  onBack,
  onNext,
}: {
  step: FeatureStep;
  activeIndex: number;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <SlideFrame>
      <div className="bqfo-auth-slide-grid bubiq-slide-in grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.82fr)] xl:gap-12">
        <div className="bubiq-visual-in order-2 justify-self-center lg:order-1 lg:justify-self-start">
          <StepVisual visual={step.visual} />
        </div>

        <div className="bubiq-fade-up order-1 max-w-[520px] lg:order-2">
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-violet-300/90">{step.eyebrow}</p>
          <h2 className="mt-5 text-[38px] font-black leading-[1.04] tracking-[-0.055em] text-white sm:text-[50px] xl:text-[58px]">
            {step.title}
          </h2>
          <p className="mt-5 max-w-[460px] text-[16px] font-semibold leading-8 text-slate-300 sm:text-[17px]">
            {step.description}
          </p>

          <div className="mt-7">
            <ProgressDots activeIndex={activeIndex} total={FEATURE_STEPS.length} />
          </div>

          <div className="mt-8 grid w-full max-w-[360px] grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onBack}
              className="flex h-[54px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.065] text-[15px] font-black text-white transition duration-300 hover:bg-white/[0.10] active:scale-[0.99]"
            >
              <ArrowLeft size={18} />
              Back
            </button>
            <button
              type="button"
              onClick={onNext}
              className="flex h-[54px] cursor-pointer items-center justify-center gap-2 rounded-2xl bqfo-auth-primary bg-gradient-to-r from-violet-600 via-indigo-500 to-violet-500 text-[15px] font-black text-white shadow-[0_18px_44px_rgba(124,58,237,0.28)] transition duration-300 hover:scale-[1.012] hover:shadow-[0_22px_54px_rgba(124,58,237,0.36)] active:scale-[0.99]"
            >
              Next
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

function PasswordField({
  label,
  value,
  placeholder,
  visible,
  onToggle,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  visible: boolean;
  onToggle: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-left">
      <span className="mb-2 block text-[11px] font-black uppercase tracking-[0.14em] text-slate-400">
        {label}
      </span>
      <div className="bqfo-auth-field flex h-[52px] items-center rounded-2xl border border-white/[0.08] bg-white/[0.055] px-4 transition focus-within:border-violet-400/45 focus-within:bg-white/[0.08]">
        <input
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm font-bold text-white outline-none placeholder:text-slate-500"
        />
        <button
          type="button"
          onClick={onToggle}
          className="ml-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
          aria-label={visible ? "Sembunyikan password" : "Tampilkan password"}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </label>
  );
}

function OwnerFormSlide({
  form,
  message,
  saving,
  setupPreview,
  passwordVisible,
  confirmPasswordVisible,
  onBack,
  onSubmit,
  onChangeForm,
  onTogglePassword,
  onToggleConfirmPassword,
}: {
  form: {
    name: string;
    username: string;
    password: string;
    confirm_password: string;
  };
  message: string;
  saving: boolean;
  setupPreview: boolean;
  passwordVisible: boolean;
  confirmPasswordVisible: boolean;
  onBack: () => void;
  onSubmit: () => void;
  onChangeForm: (patch: Partial<typeof form>) => void;
  onTogglePassword: () => void;
  onToggleConfirmPassword: () => void;
}) {
  return (
    <SlideFrame>
      <div className="bqfo-auth-slide-grid bubiq-slide-in grid items-center gap-10 lg:grid-cols-[0.92fr_1.08fr] xl:gap-16">
        <div className="max-w-[560px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-500/[0.10] px-4 py-2 text-[11px] font-black uppercase tracking-[0.18em] text-violet-200">
            <LockKeyhole size={13} />
            Final setup
          </div>

          <h1 className="mt-7 text-[42px] font-black leading-[1.04] tracking-[-0.055em] text-white sm:text-[56px] xl:text-[64px]">
            Buat akun OWNER pertama
          </h1>
          <p className="mt-5 max-w-[460px] text-[16px] font-semibold leading-8 text-slate-300 sm:text-[17px]">
            Akun ini dipakai untuk mengakses seluruh fitur utama Bubiq.
          </p>

          <div className="mt-8 grid max-w-[520px] gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {[
              { icon: UserPlus, label: "Owner" },
              { icon: Boxes, label: "Stok" },
              { icon: WalletCards, label: "Kas" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="rounded-[22px] border border-white/[0.07] bg-white/[0.055] p-4">
                  <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
                    <Icon size={18} />
                  </span>
                  <p className="text-sm font-black text-white">{item.label}</p>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onBack}
            className="mt-8 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
          >
            <ArrowLeft size={17} />
            Kembali ke onboarding
          </button>
        </div>

        <GlassPanel className="w-full max-w-[520px] justify-self-center p-5 lg:justify-self-end lg:p-6">
          {setupPreview && (
            <div className="mb-4 rounded-2xl border border-violet-400/20 bg-violet-500/[0.10] px-4 py-3 text-xs font-bold leading-6 text-violet-100">
              Preview mode aktif. Form bisa dicek tanpa menyimpan data owner.
            </div>
          )}

          <div className="mb-6 flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
              <UserPlus size={24} />
            </span>
            <div>
              <p className="text-xl font-black text-white">Owner account</p>
              <p className="text-sm font-semibold text-slate-400">Isi data awal sistem</p>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block text-left">
              <span className="mb-2 block text-[11px] font-black uppercase tracking-[0.14em] text-slate-400">Nama Owner</span>
              <input
                value={form.name}
                onChange={(event) => onChangeForm({ name: event.target.value })}
                placeholder="Masukkan nama Anda"
                className="bqfo-auth-field h-[52px] w-full rounded-2xl border border-white/[0.08] bg-white/[0.055] px-4 text-sm font-bold text-white outline-none transition placeholder:text-slate-500 focus:border-violet-400/45 focus:bg-white/[0.08]"
              />
            </label>

            <label className="block text-left">
              <span className="mb-2 block text-[11px] font-black uppercase tracking-[0.14em] text-slate-400">Username</span>
              <input
                value={form.username}
                onChange={(event) => onChangeForm({ username: event.target.value })}
                placeholder="Masukkan username Anda"
                className="bqfo-auth-field h-[52px] w-full rounded-2xl border border-white/[0.08] bg-white/[0.055] px-4 text-sm font-bold text-white outline-none transition placeholder:text-slate-500 focus:border-violet-400/45 focus:bg-white/[0.08]"
              />
            </label>

            <PasswordField
              label="Password"
              value={form.password}
              placeholder="Minimal 6 karakter"
              visible={passwordVisible}
              onToggle={onTogglePassword}
              onChange={(value) => onChangeForm({ password: value })}
            />

            <PasswordField
              label="Konfirmasi Password"
              value={form.confirm_password}
              placeholder="Ulangi password"
              visible={confirmPasswordVisible}
              onToggle={onToggleConfirmPassword}
              onChange={(value) => onChangeForm({ confirm_password: value })}
            />

            {message && (
              <div className="rounded-2xl border border-amber-300/18 bg-amber-300/[0.08] px-4 py-3 text-left text-sm font-bold leading-6 text-amber-100">
                {message}
              </div>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={onSubmit}
              className="flex h-[56px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bqfo-auth-primary bg-gradient-to-r from-violet-600 via-indigo-500 to-violet-500 text-sm font-black text-white shadow-[0_18px_44px_rgba(124,58,237,0.28)] transition hover:scale-[1.012] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Membuat akun..." : "Buat Akun OWNER"}
              <ArrowRight size={18} />
            </button>
          </div>
        </GlassPanel>
      </div>
    </SlideFrame>
  );
}

function StatusPanel({
  title,
  description,
  mode,
  action,
}: {
  title: string;
  description: string;
  mode: "loading" | "success" | "error";
  action?: () => void;
}) {
  return (
    <SlideFrame>
      <div className="bubiq-fade-up mx-auto max-w-[560px] text-center">
        <div className={`mx-auto flex h-[76px] w-[76px] items-center justify-center rounded-3xl ${mode === "success" ? "bg-emerald-500/14 text-emerald-300" : mode === "error" ? "bg-amber-500/14 text-amber-300" : "bg-violet-500/14 text-violet-300"}`}>
          {mode === "loading" ? (
            <Store size={32} className="animate-pulse" />
          ) : mode === "error" ? (
            <AlertTriangle size={34} />
          ) : (
            <CheckCircle2 size={34} />
          )}
        </div>
        <h1 className="mt-8 text-[42px] font-black leading-tight tracking-[-0.055em] text-white">{title}</h1>
        <p className="mt-4 text-[17px] font-semibold leading-8 text-slate-300">{description}</p>
        {action && (
          <button
            type="button"
            onClick={action}
            className="mx-auto mt-9 flex h-[58px] w-full max-w-[360px] cursor-pointer items-center justify-center gap-2 rounded-2xl bqfo-auth-primary bg-gradient-to-r from-violet-600 via-indigo-500 to-violet-500 text-sm font-black text-white shadow-[0_18px_44px_rgba(124,58,237,0.28)] transition hover:scale-[1.012] active:scale-[0.99]"
          >
            Lanjut ke Login
            <ArrowRight size={18} />
          </button>
        )}
      </div>
    </SlideFrame>
  );
}

export default function SetupOwnerPage() {
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [setupError, setSetupError] = useState("");
  const [success, setSuccess] = useState(false);

  const setupPreview = useMemo(() => isSetupPreview(), []);
  const formPage = FEATURE_STEPS.length + 1;

  const [currentPage, setCurrentPage] = useState<number>(0);

  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [form, setForm] = useState({
    name: "",
    username: "",
    password: "",
    confirm_password: "",
  });

  const checkSetupStatus = useCallback(async () => {
    try {
      setChecking(true);

      const response = await axios.get<SetupStatus>(
        `${API_URL}/auth/setup-status`
      );

      const nextNeedsSetup = response.data.needs_setup;
      setSetupError("");
      setNeedsSetup(nextNeedsSetup);

      if (!nextNeedsSetup && !setupPreview) {
        window.location.hash = "#/login";
        window.location.reload();
        return;
      }

      setMessage("");
    } catch (error) {
      console.error(error);
      const fallbackMessage = "Belum bisa mengecek status setup. Pastikan backend berjalan.";
      setSetupError(fallbackMessage);
      setMessage(fallbackMessage);
    } finally {
      setChecking(false);
    }
  }, [setupPreview]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkSetupStatus();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [checkSetupStatus]);

  const goNext = () => {
    setCurrentPage((current) => {
      const next = Math.min(formPage, current + 1);
      if (next === formPage) markIntroSeen();
      return next;
    });
  };

  const goBack = () => {
    setCurrentPage((current) => Math.max(0, current - 1));
  };

  const skipToForm = () => {
    markIntroSeen();
    setCurrentPage(formPage);
  };

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      setMessage("Nama owner wajib diisi.");
      return;
    }

    if (!form.username.trim()) {
      setMessage("Username owner wajib diisi.");
      return;
    }

    if (form.password.length < 6) {
      setMessage("Password minimal 6 karakter.");
      return;
    }

    if (form.password !== form.confirm_password) {
      setMessage("Konfirmasi password tidak sama.");
      return;
    }

    if (setupPreview) {
      setMessage("Mode preview aktif. Form berhasil dicek, tetapi data tidak akan disimpan.");
      return;
    }

    try {
      setSaving(true);
      setMessage("");

      await axios.post(`${API_URL}/auth/setup-owner`, {
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password,
        confirm_password: form.confirm_password,
      });

      markIntroSeen();
      setSuccess(true);
      setNeedsSetup(false);
      setMessage("Akun owner pertama berhasil dibuat. Mengarahkan ke halaman login...");
      window.location.hash = "#/login";
      window.location.reload();
    } catch (error) {
      console.error(error);
      setMessage(getApiMessage(error, "Gagal membuat akun owner pertama."));
    } finally {
      setSaving(false);
    }
  };

  const goToLogin = () => {
    window.location.hash = "#/login";
    window.location.reload();
  };

  const canSetup = needsSetup || setupPreview;
  const showSetupError = !checking && Boolean(setupError);
  const showSetupDone = !setupError && (success || (!needsSetup && !setupPreview));
  const showOnboarding = !checking && !setupError && canSetup && !success;

  return (
    <main className="studio-final-auth live7-onboarding bqfo-auth bqfo-auth-setup relative min-h-screen overflow-hidden bg-[#070a12] text-white">
      <SetupOwnerMotionStyles />
      <FullscreenBackground />

      <AppHeader onClose={showOnboarding ? skipToForm : undefined} />

      {checking ? (
        <StatusPanel
          mode="loading"
          title="Mengecek setup"
          description="Sebentar, Bubiq sedang mengecek apakah akun owner pertama sudah dibuat."
        />
      ) : showSetupError ? (
        <StatusPanel
          mode="error"
          title="Backend belum terhubung"
          description={setupError}
        />
      ) : showSetupDone ? (
        <StatusPanel
          mode="success"
          title="Setup owner sudah selesai"
          description={message || "Silakan login menggunakan akun owner."}
          action={goToLogin}
        />
      ) : showOnboarding ? (
        <OnboardingCarousel
          currentPage={currentPage}
          pages={[
            <WelcomeSlide key="welcome" onStart={goNext} />,
            ...FEATURE_STEPS.map((step, index) => (
              <FeatureSlide
                key={`feature-${step.visual}`}
                step={step}
                activeIndex={index}
                onBack={goBack}
                onNext={goNext}
              />
            )),
            <OwnerFormSlide
              key="owner-form"
              form={form}
              message={message}
              saving={saving}
              setupPreview={setupPreview}
              passwordVisible={passwordVisible}
              confirmPasswordVisible={confirmPasswordVisible}
              onBack={goBack}
              onSubmit={() => void handleSubmit()}
              onChangeForm={(patch) => setForm((current) => ({ ...current, ...patch }))}
              onTogglePassword={() => setPasswordVisible((current) => !current)}
              onToggleConfirmPassword={() => setConfirmPasswordVisible((current) => !current)}
            />,
          ]}
        />
      ) : null}
    </main>
  );
}
