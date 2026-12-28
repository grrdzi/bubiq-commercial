import "./studio-final.css";
import LiveSettingsShell from "../components/LiveSettingsShell";
import { useSearchParams } from "react-router-dom";
import StudioAppearancePanel from "../components/StudioAppearancePanel";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
} from "react";
import {
  Camera,
  Check,
  Copy,
  DatabaseBackup,
  ImagePlus,
  MapPin,
  MonitorCog,
  PackageCheck,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserRound,
  WalletCards,
} from "lucide-react";

import {
  ACCENT_OPTIONS,
  APPEARANCE_OPTIONS,
  applyThemeSettings,
  getStoredThemeSettings,
  saveThemeSettings,
  type AccentColor,
  type AppearanceMode,
} from "../lib/theme";

import api from "../api/api";
import SearchableSelect from "../components/ui/SearchableSelect";
import "./settings-focus.css";

const API_ORIGIN = "http://127.0.0.1:3131";
const API_URL = `${API_ORIGIN}/api`;

type StoreSetting = {
  store_name: string;
  store_address: string;
  store_phone: string;
  owner_whatsapp: string;
  store_email: string;
  store_logo_url: string;
  invoice_prefix: string;
  invoice_footer: string;
};

type PrinterType = "NCR_DOT_MATRIX" | "THERMAL" | "PDF_A4";

type PrinterTemplate =
  | "NCR_COMPACT"
  | "THERMAL_58_COMPACT"
  | "THERMAL_80_STANDARD"
  | "PDF_A4_CORPORATE";

type LogoMode = "TEXT_ONLY" | "IMAGE" | "IMAGE_MONOCHROME";

type LogoSize = "SMALL" | "MEDIUM" | "LARGE";

type PrinterProfile = {
  id: number;
  name: string;
  printer_type: PrinterType;
  paper_width_mm: number | string;
  paper_height_mm?: number | string | null;
  template: PrinterTemplate;
  show_logo: boolean;
  logo_mode: LogoMode;
  logo_size: LogoSize;
  font_family: string;
  font_size_pt: number | string;
  line_height: number | string;
  margin_top_mm: number | string;
  margin_right_mm: number | string;
  margin_bottom_mm: number | string;
  margin_left_mm: number | string;
  auto_cut: boolean;
  copies: number | string;
  is_default: boolean;
  is_active: boolean;
};

type PrinterProfileForm = Omit<
  PrinterProfile,
  "id" | "is_default" | "is_active"
>;


type UserProfileSetting = {
  id: number;
  name: string;
  username: string;
  role: string;
  avatar_url?: string | null;
};

type ProfileForm = {
  name: string;
  username: string;
  current_password: string;
  new_password: string;
  confirm_password: string;
};

const DEFAULT_PROFILE_FORM: ProfileForm = {
  name: "",
  username: "",
  current_password: "",
  new_password: "",
  confirm_password: "",
};

type FutureSetting = {
  title: string;
  description: string;
  icon: ElementType;
};

type SettingSectionId =
  | "STORE"
  | "PROFILE"
  | "PRINTER"
  | "SECURITY"
  | "DATA"
  | "APPEARANCE"
  | "REGIONAL"
  | "SYSTEM_RULES";

type SettingSectionItem = {
  id: SettingSectionId;
  label: string;
  description: string;
  icon: ElementType;
};


type SettingToastVariant = "success" | "error" | "warning" | "info";

type SettingToast = {
  id: number;
  variant: SettingToastVariant;
  title: string;
  message?: string;
};


const DEFAULT_SETTING: StoreSetting = {
  store_name: "",
  store_address: "",
  store_phone: "",
  owner_whatsapp: "",
  store_email: "",
  store_logo_url: "",
  invoice_prefix: "",
  invoice_footer: "",
};

const SYSTEM_INVOICE_PREFIX = "INV";
const SYSTEM_INVOICE_FOOTER = "Terima kasih atas pembelian Anda.";

function toPrinterNumber(value: number | string | null | undefined, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getPrinterProfileMetrics(profile: PrinterProfileForm | PrinterProfile) {
  const paperWidth = Math.max(toPrinterNumber(profile.paper_width_mm, 76), 48);
  const marginTop = Math.max(toPrinterNumber(profile.margin_top_mm, 0), 0);
  const marginRight = Math.max(toPrinterNumber(profile.margin_right_mm, 0), 0);
  const marginBottom = Math.max(toPrinterNumber(profile.margin_bottom_mm, 0), 0);
  const marginLeft = Math.max(toPrinterNumber(profile.margin_left_mm, 0), 0);
  const contentWidth = Math.max(paperWidth - marginLeft - marginRight, 42);
  const fontSize = Math.max(toPrinterNumber(profile.font_size_pt, 8.7), 6.5);
  const lineHeight = Math.max(toPrinterNumber(profile.line_height, 1.12), 1);
  const logoSize =
    profile.logo_size === "LARGE"
      ? 19
      : profile.logo_size === "MEDIUM"
      ? 15
      : 12;

  return {
    paperWidth,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    contentWidth,
    fontSize,
    lineHeight,
    logoSize,
  };
}

function applyEpsonTmU220Preset(current: PrinterProfileForm): PrinterProfileForm {
  return {
    ...current,
    name: current.name?.trim() || DEFAULT_PRINTER_FORM.name,
    printer_type: "NCR_DOT_MATRIX",
    paper_width_mm: 76,
    paper_height_mm: 80,
    template: "NCR_COMPACT",
    show_logo: true,
    logo_mode: "IMAGE_MONOCHROME",
    logo_size: "LARGE",
    font_family: "MONOSPACE",
    font_size_pt: 8.7,
    line_height: 1.12,
    margin_top_mm: 1.5,
    margin_right_mm: 7,
    margin_bottom_mm: 10,
    margin_left_mm: 7,
    auto_cut: true,
    copies: 1,
  };
}

function MetricHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1 text-[10px] font-semibold leading-4 text-slate-600">
      {children}
    </p>
  );
}

function normalizeReceiptSetting(value?: Partial<StoreSetting> | null): StoreSetting {
  return {
    store_name: String(value?.store_name || "").trim(),
    store_address: String(value?.store_address || "").trim(),
    store_phone: String(value?.store_phone || "").trim(),
    owner_whatsapp: String(value?.owner_whatsapp || "").trim(),
    store_email: String(value?.store_email || "").trim(),
    store_logo_url: String(value?.store_logo_url || "").trim(),
    invoice_prefix: String(value?.invoice_prefix || "").trim(),
    invoice_footer: String(value?.invoice_footer || "").trim(),
  };
}

const DEFAULT_APPEARANCE: AppearanceMode = "dark";
const DEFAULT_ACCENT: AccentColor = "violet";

function getInitialThemeSettings() {
  const stored = getStoredThemeSettings();

  if (typeof window === "undefined") {
    return {
      appearance: DEFAULT_APPEARANCE,
      accent: DEFAULT_ACCENT,
    };
  }

  const hasSavedTheme = Object.keys(window.localStorage).some((key) => {
    const normalizedKey = key.toLowerCase();

    return (
      normalizedKey.includes("theme") ||
      normalizedKey.includes("appearance") ||
      normalizedKey.includes("accent")
    );
  });

  if (!hasSavedTheme) {
    return {
      appearance: DEFAULT_APPEARANCE,
      accent: DEFAULT_ACCENT,
    };
  }

  return {
    appearance: stored.appearance || DEFAULT_APPEARANCE,
    accent: stored.accent || DEFAULT_ACCENT,
  };
}

function getAccentLabel(option: (typeof ACCENT_OPTIONS)[number]) {
  if (option.value === "aqua") return "Aqua";

  return option.label
    .replace(/\s*BTP\s*/gi, " ")
    .replace(/\s*default\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function getAccentDescription(option: (typeof ACCENT_OPTIONS)[number]) {
  return option.description
    .replace(/default\s*BTP|BTP\s*default|Bintang Teknik Pompa/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}


const DEFAULT_PRINTER_FORM: PrinterProfileForm = {
  name: "Epson TM-U220IIB 76mm",
  printer_type: "NCR_DOT_MATRIX",
  paper_width_mm: 76,
  paper_height_mm: 80,
  template: "NCR_COMPACT",
  show_logo: true,
  logo_mode: "IMAGE_MONOCHROME",
  logo_size: "LARGE",
  font_family: "MONOSPACE",
  font_size_pt: 8.7,
  line_height: 1.12,
  margin_top_mm: 1.5,
  margin_right_mm: 7,
  margin_bottom_mm: 10,
  margin_left_mm: 7,
  auto_cut: true,
  copies: 1,
};

function toPrinterForm(profile: PrinterProfile): PrinterProfileForm {
  return {
    name: profile.name,
    printer_type: profile.printer_type,
    paper_width_mm: profile.paper_width_mm,
    paper_height_mm: profile.paper_height_mm || "",
    template: profile.template,
    show_logo: profile.show_logo,
    logo_mode: profile.logo_mode,
    logo_size: profile.logo_size,
    font_family: profile.font_family,
    font_size_pt: profile.font_size_pt,
    line_height: profile.line_height,
    margin_top_mm: profile.margin_top_mm,
    margin_right_mm: profile.margin_right_mm,
    margin_bottom_mm: profile.margin_bottom_mm,
    margin_left_mm: profile.margin_left_mm,
    auto_cut: profile.auto_cut,
    copies: profile.copies,
  };
}

function formatPrinterType(value: PrinterType) {
  if (value === "NCR_DOT_MATRIX") return "NCR Dot Matrix";
  if (value === "THERMAL") return "Thermal";
  return "PDF / A4";
}

const SETTING_SECTIONS: SettingSectionItem[] = [
  {
    id: "STORE",
    label: "Identitas Nota",
    description: "Identitas toko khusus untuk nota dan printer",
    icon: Store,
  },
  {
    id: "PROFILE",
    label: "Profil Saya",
    description: "Foto profil, nama user, dan password",
    icon: UserRound,
  },
  {
    id: "PRINTER",
    label: "Printer & Format Nota",
    description: "NCR, thermal 58mm, thermal 80mm",
    icon: Printer,
  },
  {
    id: "SECURITY",
    label: "Keamanan & Akses",
    description: "Akses staff dan keamanan sistem",
    icon: ShieldCheck,
  },
  {
    id: "DATA",
    label: "Data & Backup",
    description: "Backup database dan export data",
    icon: DatabaseBackup,
  },
  {
    id: "APPEARANCE",
    label: "Tampilan & Aksen",
    description: "Tema, tampilan, dan mode compact",
    icon: PackageCheck,
  },
  {
    id: "REGIONAL",
    label: "Regional",
    description: "Format tanggal, mata uang, dan zona waktu",
    icon: MapPin,
  },
  {
    id: "SYSTEM_RULES",
    label: "Aturan Sistem",
    description: "Produk, penjualan, THR, dan paket",
    icon: MonitorCog,
  },
];

const FUTURE_SETTINGS: FutureSetting[] = [
  {
    title: "Printer Profile",
    description:
      "Tahap berikutnya: NCR dot matrix, thermal 58mm, thermal 80mm, dan assignment per dokumen.",
    icon: Printer,
  },
  {
    title: "Kas & Pembayaran",
    description:
      "Metode pembayaran aktif, wajib buka kas harian, dan aturan kas laci untuk CASH.",
    icon: WalletCards,
  },
  {
    title: "Transaksi Staff",
    description:
      "Batas izin staff seperti void, diskon, reprint, diskon, dan akses transaksi tertentu.",
    icon: ShieldCheck,
  },
  {
    title: "Stok & Produk",
    description:
      "Default low stock, satuan produk, kategori, dan aturan stok kabel/pipa/tambang.",
    icon: PackageCheck,
  },
];

function getAssetUrl(path?: string | null) {
  if (!path) return "";

  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  // Backward compatibility untuk avatar lama yang sempat tersimpan sebagai
  // path absolut Windows, misalnya /C:/Users/.../uploads/user-avatars/file.png.
  const normalizedPath = path.replace(/\\/g, "/");
  const uploadsIndex = normalizedPath.toLowerCase().lastIndexOf("/uploads/");
  const publicPath = uploadsIndex >= 0
    ? normalizedPath.slice(uploadsIndex)
    : normalizedPath;

  return `${API_ORIGIN}${publicPath.startsWith("/") ? publicPath : `/${publicPath}`}`;
}

function formatMoney(value: number | string | undefined | null) {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function NcrRule({ isNcr }: { isNcr: boolean }) {
  return (
    <div
      style={{
        width: "100%",
        height: isNcr ? "2.4mm" : "2mm",
        margin: isNcr ? "0.6mm 0" : "0.8mm 0",
        borderTop: isNcr ? "1px dashed #000000" : "1px solid #000000",
      }}
      aria-hidden="true"
    />
  );
}

function NcrMetaRow({
  left,
  right,
}: {
  left: string;
  right: string;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto",
        columnGap: "2mm",
      }}
    >
      <span>{left}</span>
      <span style={{ whiteSpace: "nowrap", textAlign: "right" }}>
        {right}
      </span>
    </div>
  );
}

function NcrSummaryRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto",
        columnGap: "2mm",
        margin: strong ? "0.5mm 0" : 0,
        fontSize: strong ? "10pt" : "8.2pt",
        fontWeight: strong ? 700 : 600,
        lineHeight: strong ? 1.2 : 1.25,
      }}
    >
      {strong ? <strong>{label}</strong> : <span>{label}</span>}
      {strong ? (
        <strong style={{ whiteSpace: "nowrap", textAlign: "right" }}>
          {value}
        </strong>
      ) : (
        <span style={{ whiteSpace: "nowrap", textAlign: "right" }}>
          {value}
        </span>
      )}
    </div>
  );
}

function DynamicReceiptPreview({
  setting,
  profile,
  previousProfile,
}: {
  setting: StoreSetting;
  profile: PrinterProfileForm;
  previousProfile?: PrinterProfile | null;
}) {
  const metrics = getPrinterProfileMetrics(profile);
  const previousMetrics = previousProfile
    ? getPrinterProfileMetrics(previousProfile)
    : null;
  const paperWidth = `${metrics.paperWidth}mm`;
  const contentWidth = `${metrics.contentWidth}mm`;
  const isNcr = profile.printer_type === "NCR_DOT_MATRIX";
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);

  useEffect(() => {
    const node = previewViewportRef.current;
    if (!node) return;

    const paperWidthPx = (metrics.paperWidth * 96) / 25.4;

    const updateScale = () => {
      const availableWidth = Math.max(node.clientWidth - 8, 1);
      const nextScale = Math.min(1, availableWidth / paperWidthPx);
      setPreviewScale(Number(nextScale.toFixed(3)));
    };

    updateScale();

    const resizeObserver = new ResizeObserver(updateScale);
    resizeObserver.observe(node);

    return () => resizeObserver.disconnect();
  }, [metrics.paperWidth]);
  const fontFamily =
    profile.font_family === "MONOSPACE"
      ? '"Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace'
      : 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const storeNameFontSize = Math.max(metrics.fontSize + 2.2, 10.4);
  const storeInfoFontSize = Math.max(metrics.fontSize + 0.35, 8.2);
  const metaFontSize = Math.max(metrics.fontSize + 0.2, 8.1);
  const footerFontSize = Math.max(metrics.fontSize + 0.15, 8.0);

  const showImageLogo =
    profile.show_logo &&
    profile.logo_mode !== "TEXT_ONLY" &&
    setting.store_logo_url;

  const logoSize = `${metrics.logoSize}mm`;
  const previewStoreName = setting.store_name.trim();
  const previewStoreAddress = setting.store_address.trim();
  const previewStorePhone = setting.store_phone.trim();
  const previewInvoicePrefix =
    setting.invoice_prefix.trim() || SYSTEM_INVOICE_PREFIX;
  const previewInvoiceFooter =
    setting.invoice_footer.trim() || SYSTEM_INVOICE_FOOTER;

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#050913] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.13em] text-slate-600">
            Live Preview
          </p>
          <p className="mt-1 text-xs font-bold text-slate-300">
            {profile.name || "Printer Profile"}
          </p>
        </div>

        <div className="text-right">
          <span className="rounded-full border border-cyan-300/15 bg-cyan-400/[0.07] px-3 py-1 text-[10px] font-black text-cyan-300">
            Kertas {paperWidth}
          </span>
          <p className="mt-2 text-[10px] font-bold text-slate-500">
            Isi {contentWidth} · margin kiri/kanan {metrics.marginLeft}mm/{metrics.marginRight}mm
          </p>
        </div>
      </div>

      <div
        ref={previewViewportRef}
        className="overflow-x-hidden overflow-y-auto rounded-xl bg-slate-950 p-4"
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            minWidth: 0,
            width: "100%",
          }}
        >
          <div
            style={{
              width: `calc(${paperWidth} * ${previewScale})`,
              minWidth: `calc(${paperWidth} * ${previewScale})`,
              minHeight: `calc(95mm * ${previewScale})`,
              position: "relative",
            }}
          >
            <div
              style={{
                width: paperWidth,
                minWidth: paperWidth,
                background: "#ffffff",
                color: "#000000",
                boxShadow: "0 22px 60px rgba(0,0,0,0.28)",
                transform: `scale(${previewScale})`,
                transformOrigin: "top left",
              }}
            >
              <div
                style={{
                  boxSizing: "border-box",
                  width: paperWidth,
                  minHeight: "95mm",
                  position: "relative",
                  padding: 0,
                  overflow: "hidden",
                }}
              >
            {previousMetrics ? (
              <div
                title="Bayangan pengaturan sebelum diedit"
                style={{
                  position: "absolute",
                  zIndex: 0,
                  left: `${previousMetrics.marginLeft}mm`,
                  top: `${previousMetrics.marginTop}mm`,
                  width: `${previousMetrics.contentWidth}mm`,
                  height: `calc(100% - ${previousMetrics.marginTop + previousMetrics.marginBottom}mm)`,
                  minHeight: "50mm",
                  border: "1px dashed rgba(14, 165, 233, 0.5)",
                  background: "rgba(14, 165, 233, 0.08)",
                  pointerEvents: "none",
                }}
              />
            ) : null}

            <div
              style={{
                boxSizing: "border-box",
                position: "relative",
                zIndex: 1,
                width: contentWidth,
                margin: `${metrics.marginTop}mm ${metrics.marginRight}mm ${metrics.marginBottom}mm ${metrics.marginLeft}mm`,
                padding: 0,
                fontFamily,
                fontSize: `${metrics.fontSize}pt`,
                lineHeight: metrics.lineHeight,
                fontWeight: isNcr ? 700 : 500,
                fontVariantNumeric: "tabular-nums",
                letterSpacing: "0.03px",
              }}
            >
            <header style={{ textAlign: "center" }}>
              {showImageLogo ? (
                <img
                  src={getAssetUrl(setting.store_logo_url)}
                  alt="Logo toko"
                  style={{
                    width: logoSize,
                    height: logoSize,
                    objectFit: "contain",
                    display: "block",
                    margin: "0 auto 1.5mm",
                    filter:
                      profile.logo_mode === "IMAGE_MONOCHROME"
                        ? "grayscale(1) contrast(1.8)"
                        : undefined,
                  }}
                />
              ) : null}

              {previewStoreName ? (
                <h1
                  style={{
                    margin: 0,
                    fontSize: `${storeNameFontSize.toFixed(2)}pt`,
                    fontWeight: 800,
                    lineHeight: 1.05,
                    textTransform: "uppercase",
                    overflowWrap: "anywhere",
                  }}
                >
                  {previewStoreName}
                </h1>
              ) : null}

              {previewStoreAddress ? (
                <p
                  style={{
                    margin: previewStoreName ? "0.8mm 0 0" : 0,
                    fontSize: `${storeInfoFontSize.toFixed(2)}pt`,
                    lineHeight: 1.15,
                    overflowWrap: "anywhere",
                  }}
                >
                  {previewStoreAddress}
                </p>
              ) : null}

              {previewStorePhone ? (
                <p
                  style={{
                    margin: previewStoreName || previewStoreAddress ? "0.5mm 0 0" : 0,
                    fontSize: `${storeInfoFontSize.toFixed(2)}pt`,
                    lineHeight: 1.15,
                    overflowWrap: "anywhere",
                  }}
                >
                  {previewStorePhone}
                </p>
              ) : null}
            </header>

            <NcrRule isNcr={isNcr} />

            <section style={{ fontSize: `${metaFontSize.toFixed(2)}pt`, fontWeight: 700 }}>
              <NcrMetaRow left={`${previewInvoicePrefix}/2026/05/20/0001`} right="19 Jun 2026" />
              <NcrMetaRow left="CUST: Umum" right="KSR: User" />
            </section>

            <NcrRule isNcr={isNcr} />

            <section>
              <article style={{ marginBottom: "1.1mm" }}>
                <p
                  style={{
                    margin: 0,
                    fontWeight: 800,
                    overflowWrap: "anywhere",
                    lineHeight: 1.12,
                  }}
                >
                  Produk A
                </p>
                <NcrMetaRow left={`1 x ${formatMoney(650000)}`} right={formatMoney(650000)} />
              </article>

              <article style={{ marginBottom: "1.1mm" }}>
                <p
                  style={{
                    margin: 0,
                    fontWeight: 800,
                    overflowWrap: "anywhere",
                    lineHeight: 1.12,
                  }}
                >
                  Produk B
                </p>
                <NcrMetaRow left={`2 x ${formatMoney(35000)}`} right={formatMoney(70000)} />
              </article>
            </section>

            <NcrRule isNcr={isNcr} />

            <section>
              <NcrSummaryRow label="Subtotal" value={formatMoney(720000)} />
              <NcrSummaryRow label="Diskon nota" value={`-${formatMoney(20000)}`} />
              <NcrSummaryRow label="TOTAL" value={`Rp${formatMoney(700000)}`} strong />
              <NcrSummaryRow label="CASH" value={formatMoney(700000)} />
            </section>

            <NcrRule isNcr={isNcr} />

            <footer
              style={{
                textAlign: "center",
                fontSize: `${footerFontSize.toFixed(2)}pt`,
                fontWeight: 700,
                lineHeight: 1.15,
              }}
            >
              <p style={{ margin: 0, whiteSpace: "pre-line" }}>
                {previewInvoiceFooter}
              </p>
            </footer>
            </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-3 text-[10px] font-semibold leading-5 text-slate-600">
        Area biru transparan adalah bayangan ukuran sebelum diedit. Preview ini membantu melihat
        efek perubahan margin, lebar isi, font, dan logo sebelum disimpan.
      </p>
    </div>
  );
}

function FutureSettingCard({ item }: { item: FutureSetting }) {
  const Icon = item.icon;

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/[0.08] text-cyan-300 ring-1 ring-cyan-300/15">
          <Icon size={16} />
        </span>

        <div>
          <h3 className="text-xs font-black text-slate-100">
            {item.title}
          </h3>
          <p className="mt-1.5 text-[11px] font-semibold leading-5 text-slate-600">
            {item.description}
          </p>
        </div>
      </div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
      {children}
    </label>
  );
}

export default function SettingPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [form, setForm] = useState<StoreSetting>(DEFAULT_SETTING);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [profile, setProfile] = useState<UserProfileSetting | null>(null);
  const [profileForm, setProfileForm] =
    useState<ProfileForm>(DEFAULT_PROFILE_FORM);
  const [profileAvatarFile, setProfileAvatarFile] =
    useState<File | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [printerProfiles, setPrinterProfiles] = useState<PrinterProfile[]>([]);
  const [printerLoading, setPrinterLoading] = useState(true);
  const [printerSaving, setPrinterSaving] = useState(false);
  const [selectedPrinterId, setSelectedPrinterId] = useState<number | null>(null);
  const [printerForm, setPrinterForm] =
    useState<PrinterProfileForm>(DEFAULT_PRINTER_FORM);
  const [searchParams] = useSearchParams();
  const requestedSection = searchParams.get("section");
  const activeSection: SettingSectionId = SETTING_SECTIONS.find(item => item.id === requestedSection)?.id ?? "STORE";
  const initialThemeSettings = useMemo(() => getInitialThemeSettings(), []);

  const [appearance, setAppearance] = useState<AppearanceMode>(() => {
    return initialThemeSettings.appearance;
  });
  const [accentColor, setAccentColor] = useState<AccentColor>(() => {
    return initialThemeSettings.accent;
  });

  const token = localStorage.getItem("token");
  const [pageToast, setPageToast] = useState<SettingToast | null>(null);

  const showPageToast = useCallback(
    (variant: SettingToastVariant, title: string, message?: string) => {
      setPageToast({
        id: Date.now(),
        variant,
        title,
        message,
      });
    },
    [],
  );

  const getErrorMessage = useCallback((error: unknown, fallback: string) => {
    return error instanceof Error ? error.message : fallback;
  }, []);

  useEffect(() => {
    if (!pageToast) return;

    const timer = window.setTimeout(() => {
      setPageToast(null);
    }, 3400);

    return () => window.clearTimeout(timer);
  }, [pageToast]);


  const logoPreview = useMemo(() => {
    if (!logoFile) return "";

    return URL.createObjectURL(logoFile);
  }, [logoFile]);

  const displayLogoUrl = useMemo(() => {
    if (logoPreview) return logoPreview;
    return getAssetUrl(form.store_logo_url);
  }, [form.store_logo_url, logoPreview]);

  useEffect(() => {
    if (!logoPreview) return;

    return () => {
      URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  const profileAvatarPreview = useMemo(() => {
    if (!profileAvatarFile) return "";

    return URL.createObjectURL(profileAvatarFile);
  }, [profileAvatarFile]);

  const displayProfileAvatarUrl = useMemo(() => {
    if (profileAvatarPreview) return profileAvatarPreview;
    return getAssetUrl(profile?.avatar_url);
  }, [profile?.avatar_url, profileAvatarPreview]);

  useEffect(() => {
    if (!profileAvatarPreview) return;

    return () => {
      URL.revokeObjectURL(profileAvatarPreview);
    };
  }, [profileAvatarPreview]);

  const saveLocalSetting = useCallback((setting: StoreSetting) => {
    const previousSetting = localStorage.getItem("receipt_settings");
    const parsedSetting = previousSetting
      ? JSON.parse(previousSetting)
      : {};

    const normalizedSetting = normalizeReceiptSetting(setting);

    localStorage.setItem(
      "receipt_settings",
      JSON.stringify({
        ...parsedSetting,
        ...normalizedSetting,
      }),
    );
  }, []);

  const selectedPrinterProfile = useMemo(
    () =>
      printerProfiles.find((profile) => profile.id === selectedPrinterId) ||
      null,
    [printerProfiles, selectedPrinterId],
  );

  const appearanceOptions = useMemo(
    () =>
      [...APPEARANCE_OPTIONS].sort((a, b) => {
        if (a.value === DEFAULT_APPEARANCE) return -1;
        if (b.value === DEFAULT_APPEARANCE) return 1;
        return 0;
      }),
    [],
  );

  const accentOptions = useMemo(
    () =>
      [...ACCENT_OPTIONS].sort((a, b) => {
        if (a.value === DEFAULT_ACCENT) return -1;
        if (b.value === DEFAULT_ACCENT) return 1;
        return 0;
      }),
    [],
  );

  const fetchPrinterProfiles = useCallback(async () => {
    try {
      setPrinterLoading(true);

      const response = await api.get("/printer-profiles");
      const profiles: PrinterProfile[] = response.data?.profiles || [];

      setPrinterProfiles(profiles);

      const defaultProfile =
        profiles.find((profile) => profile.is_default) ||
        profiles[0] ||
        null;

      if (defaultProfile) {
        setSelectedPrinterId(defaultProfile.id);
        setPrinterForm(toPrinterForm(defaultProfile));
      } else {
        setPrinterForm(DEFAULT_PRINTER_FORM);
      }
    } catch (error) {
      console.error("Gagal mengambil profil printer:", error);
      setPrinterProfiles([]);
      setPrinterForm(DEFAULT_PRINTER_FORM);
    } finally {
      setPrinterLoading(false);
    }
  }, []);

  const handleSelectPrinterProfile = (profile: PrinterProfile) => {
    setSelectedPrinterId(profile.id);
    setPrinterForm(toPrinterForm(profile));
  };

  const handleSavePrinterProfile = async () => {
    try {
      setPrinterSaving(true);

      const payload = {
        ...printerForm,
        paper_width_mm: Number(printerForm.paper_width_mm || 76),
        paper_height_mm:
          printerForm.paper_height_mm === "" ||
          printerForm.paper_height_mm === null ||
          printerForm.paper_height_mm === undefined
            ? null
            : Number(printerForm.paper_height_mm),
        font_size_pt: Number(printerForm.font_size_pt || 8.7),
        line_height: Number(printerForm.line_height || 1.15),
        margin_top_mm: Number(printerForm.margin_top_mm || 0),
        margin_right_mm: Number(printerForm.margin_right_mm || 0),
        margin_bottom_mm: Number(printerForm.margin_bottom_mm || 0),
        margin_left_mm: Number(printerForm.margin_left_mm || 0),
        copies: Number(printerForm.copies || 1),
      };

      if (selectedPrinterProfile) {
        await api.put(`/printer-profiles/${selectedPrinterProfile.id}`, payload);
        showPageToast("success", "Profil printer tersimpan", "Profil printer berhasil diperbarui.");
      } else {
        await api.post("/printer-profiles", payload);
        showPageToast("success", "Profil printer tersimpan", "Profil printer baru berhasil dibuat.");
      }

      await fetchPrinterProfiles();
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal menyimpan", "Profil printer gagal disimpan.");
    } finally {
      setPrinterSaving(false);
    }
  };

  const handleSetDefaultPrinterProfile = async () => {
    if (!selectedPrinterProfile) return;

    try {
      setPrinterSaving(true);
      await api.patch(`/printer-profiles/${selectedPrinterProfile.id}/default`);
      await fetchPrinterProfiles();
      showPageToast("success", "Default printer diubah", "Profil printer default berhasil diubah.");
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal mengubah default", "Profil printer default gagal diubah.");
    } finally {
      setPrinterSaving(false);
    }
  };

  const handleDeletePrinterProfile = async () => {
    if (!selectedPrinterProfile) return;

    if (selectedPrinterProfile.is_default) {
      showPageToast("warning", "Profil default tidak bisa dinonaktifkan", "Jadikan profil lain sebagai default terlebih dahulu.");
      return;
    }

    const confirmed = window.confirm(
      `Nonaktifkan profil printer "${selectedPrinterProfile.name}"?`,
    );

    if (!confirmed) return;

    try {
      setPrinterSaving(true);
      await api.delete(`/printer-profiles/${selectedPrinterProfile.id}`);
      await fetchPrinterProfiles();
      showPageToast("success", "Profil printer dinonaktifkan", "Profil printer berhasil dinonaktifkan.");
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal menonaktifkan", "Profil printer gagal dinonaktifkan.");
    } finally {
      setPrinterSaving(false);
    }
  };

  const handleAppearanceChange = (nextAppearance: AppearanceMode) => {
    const nextSettings = saveThemeSettings({
      appearance: nextAppearance,
    });

    if (!nextSettings) return;

    setAppearance(nextSettings.appearance);
    setAccentColor(nextSettings.accent);
  };

  const handleAccentChange = (nextAccent: AccentColor) => {
    const nextSettings = saveThemeSettings({
      accent: nextAccent,
    });

    if (!nextSettings) return;

    setAppearance(nextSettings.appearance);
    setAccentColor(nextSettings.accent);
  };

  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const customEvent = event as CustomEvent<{
        appearance: AppearanceMode;
        accent: AccentColor;
      }>;

      const nextSettings = customEvent.detail || getStoredThemeSettings();

      setAppearance(nextSettings.appearance);
      setAccentColor(nextSettings.accent);
    };

    window.addEventListener("btp-theme-change", handleThemeChange);

    return () => {
      window.removeEventListener("btp-theme-change", handleThemeChange);
    };
  }, []);

  const fetchSetting = useCallback(async () => {
    try {
      setLoading(true);

      const res = await fetch(`${API_URL}/settings`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        throw new Error("Gagal mengambil pengaturan dari server");
      }

      const data = await res.json();

      const nextSetting = normalizeReceiptSetting(data);

      setForm(nextSetting);
      saveLocalSetting(nextSetting);
    } catch (error) {
      console.error("Gagal mengambil pengaturan:", error);

      try {
        const saved = localStorage.getItem("receipt_settings");
        const parsed = saved ? JSON.parse(saved) : {};

        setForm(normalizeReceiptSetting(parsed));
      } catch {
        setForm(DEFAULT_SETTING);
      }
    } finally {
      setLoading(false);
    }
  }, [saveLocalSetting, token]);

  const fetchProfile = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/users/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error("Gagal mengambil profil user");
      }

      const data = await response.json();
      const nextProfile: UserProfileSetting = {
        id: data.id,
        name: data.name || "",
        username: data.username || "",
        role: data.role || "STAFF",
        avatar_url: data.avatar_url || null,
      };

      setProfile(nextProfile);
      setProfileForm({
        ...DEFAULT_PROFILE_FORM,
        name: nextProfile.name,
        username: nextProfile.username,
      });
    } catch (error) {
      console.error("Gagal mengambil profil user:", error);
    }
  }, [token]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchSetting();
      void fetchProfile();
      void fetchPrinterProfiles();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchPrinterProfiles, fetchProfile, fetchSetting]);

  const handleUploadLogo = async () => {
    if (!logoFile) return form.store_logo_url;

    const payload = new FormData();
    payload.append("logo", logoFile);

    setUploadingLogo(true);

    try {
      const response = await fetch(`${API_URL}/settings/logo`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: payload,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.message || "Gagal upload logo nota/printer");
      }

      setLogoFile(null);
      return data.store_logo_url || form.store_logo_url;
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSubmit = async () => {
    try {
      setSaving(true);

      const nextLogoUrl = await handleUploadLogo();
      const payload = normalizeReceiptSetting({
        ...form,
        store_logo_url: nextLogoUrl,
      });

      const response = await fetch(`${API_URL}/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.message || "Gagal menyimpan pengaturan");
      }

      const savedSetting = data?.setting
        ? normalizeReceiptSetting({
            ...payload,
            ...data.setting,
          })
        : payload;

      setForm(savedSetting);
      saveLocalSetting(savedSetting);

      showPageToast("success", "Pengaturan nota tersimpan", "Identitas nota dan printer berhasil disimpan.");
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal menyimpan pengaturan", getErrorMessage(error, "Gagal menyimpan pengaturan identitas nota/printer"));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      const response = await fetch(`${API_URL}/settings/logo`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.message || "Gagal menghapus logo nota/printer");
      }

      const nextSetting = {
        ...form,
        store_logo_url: "",
      };

      setLogoFile(null);
      setForm(nextSetting);
      saveLocalSetting(nextSetting);
      showPageToast("success", "Logo dihapus", "Logo nota/printer berhasil dihapus.");
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal menghapus logo", getErrorMessage(error, "Gagal menghapus logo nota/printer"));
    }
  };

  const handleUploadProfileAvatar = async () => {
    if (!profileAvatarFile) return profile?.avatar_url || "";

    const payload = new FormData();
    payload.append("avatar", profileAvatarFile);

    const response = await fetch(`${API_URL}/users/me/avatar`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: payload,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data?.message || "Gagal upload foto profil");
    }

    setProfileAvatarFile(null);
    return data?.avatar_url || data?.user?.avatar_url || "";
  };

  const handleSaveProfile = async () => {
    if (!profileForm.name.trim()) {
      showPageToast("warning", "Nama user wajib diisi", "Isi nama user terlebih dahulu.");
      return;
    }

    if (!profileForm.username.trim()) {
      showPageToast("warning", "Username wajib diisi", "Isi username terlebih dahulu.");
      return;
    }

    if (profileForm.new_password &&
      profileForm.new_password !== profileForm.confirm_password
    ) {
      showPageToast("warning", "Password tidak sama", "Konfirmasi password baru harus sama.");
      return;
    }

    try {
      setSavingProfile(true);

      const response = await fetch(`${API_URL}/users/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: profileForm.name.trim(),
          username: profileForm.username.trim(),
          current_password: profileForm.current_password,
          new_password: profileForm.new_password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.message || "Gagal menyimpan profil user");
      }

      const nextAvatarUrl = await handleUploadProfileAvatar();
      const nextProfile: UserProfileSetting = {
        id: data?.user?.id || profile?.id || 0,
        name: data?.user?.name || profileForm.name.trim(),
        username: data?.user?.username || profileForm.username.trim(),
        role: data?.user?.role || profile?.role || "STAFF",
        avatar_url:
          nextAvatarUrl || data?.user?.avatar_url || profile?.avatar_url || null,
      };

      setProfile(nextProfile);
      setProfileForm({
        ...DEFAULT_PROFILE_FORM,
        name: nextProfile.name,
        username: nextProfile.username,
      });
      window.dispatchEvent(new Event("btp-user-profile-updated"));

      showPageToast("success", "Profil user tersimpan", "Profil user berhasil disimpan.");
    } catch (error) {
      console.error(error);
      showPageToast("error", "Gagal menyimpan profil", getErrorMessage(error, "Gagal menyimpan profil user"));
    } finally {
      setSavingProfile(false);
    }
  };

  // Tahap 0B: database-only is retained for compatibility; full backup includes uploads.
  const handleBackupDownload = async (kind: "database" | "full") => {
    if (backupDownloading) return;
    setBackupDownloading(true);
    const full = kind === "full";
    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("Silakan login kembali sebelum membuat backup.");
      const endpoint = full ? "full/download" : "download";
      const response = await fetch(`${API_URL}/backups/${endpoint}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        const details = await response.json().catch(() => null);
        throw new Error(details?.message || `Backup gagal (HTTP ${response.status}).`);
      }

      const blob = await response.blob();
      const signature = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
      const isPgDump = [80, 71, 68, 77, 80].every((byte, index) => signature[index] === byte);
      const isGzip = signature[0] === 0x1f && signature[1] === 0x8b;
      if (blob.size < 200 || (full ? !isGzip : !isPgDump)) {
        throw new Error(full
          ? "Paket backup lengkap kosong atau bukan format tar.gz."
          : "File database tidak lengkap atau bukan arsip PostgreSQL.");
      }

      const disposition = response.headers.get("Content-Disposition") || "";
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const plainName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
      let fileName = full
        ? `bubiq-full-${new Date().toISOString().slice(0, 10)}.tar.gz`
        : `bubiq-${new Date().toISOString().slice(0, 10)}.backup`;
      if (encodedName) {
        try { fileName = decodeURIComponent(encodedName); } catch { /* fallback */ }
      } else if (plainName) {
        fileName = plainName;
      }
      fileName = fileName.replace(/[\\/]/g, "_");
      const extension = full ? ".tar.gz" : ".backup";
      if (!fileName.toLowerCase().endsWith(extension)) fileName += extension;

      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 60_000);
      showPageToast(
        "success",
        "Backup disiapkan",
        full
          ? `${fileName} siap diunduh. Periksa file dan lakukan uji restore terpisah.`
          : `${fileName} siap diunduh. File ini hanya mencakup database.`,
      );
    } catch (error) {
      console.error(error);
      showPageToast("error", "Backup gagal", getErrorMessage(error, "Gagal membuat backup"));
    } finally {
      setBackupDownloading(false);
    }
  };
  const handleBackupDatabase = () => void handleBackupDownload("database");
  const handleBackupFull = () => void handleBackupDownload("full");

  useEffect(() => {
    applyThemeSettings({
      appearance,
      accent: accentColor,
    });
  }, [accentColor, appearance]);

  if (loading) {
    return (
      <main className="studio-final bqfo-settings w-full max-w-none text-slate-100">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-6 text-center text-sm font-semibold text-slate-500">
          Loading pengaturan...
        </div>
      </main>
    );
  }

  const activeSectionData =
    SETTING_SECTIONS.find((item) => item.id === activeSection) ||
    SETTING_SECTIONS[0];


  return (
    <main className="studio-final bqfo-settings setting-page-enter w-full max-w-none space-y-3 text-slate-100">
      <LiveSettingsShell section={activeSection}>
      {pageToast && (
        <div
          key={pageToast.id}
          className={`fixed right-5 top-5 z-[2147483200] w-[min(360px,calc(100vw-2rem))] rounded-2xl border px-4 py-3 text-sm shadow-[0_22px_70px_rgba(0,0,0,0.34)] backdrop-blur-xl ${
            pageToast.variant === "success"
              ? "border-emerald-300/20 bg-emerald-950/92 text-emerald-50"
              : pageToast.variant === "error"
              ? "border-rose-300/20 bg-rose-950/92 text-rose-50"
              : pageToast.variant === "warning"
              ? "border-amber-300/25 bg-amber-950/92 text-amber-50"
              : "border-cyan-300/20 bg-slate-950/92 text-slate-50"
          }`}
          role="status"
        >
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
                pageToast.variant === "success"
                  ? "bg-emerald-400/15 text-emerald-300"
                  : pageToast.variant === "error"
                  ? "bg-rose-400/15 text-rose-300"
                  : pageToast.variant === "warning"
                  ? "bg-amber-400/15 text-amber-300"
                  : "bg-cyan-400/15 text-cyan-300"
              }`}
            >
              <Check size={15} />
            </span>

            <div className="min-w-0 flex-1">
              <p className="font-black leading-5">{pageToast.title}</p>
              {pageToast.message && (
                <p className="mt-1 text-xs font-semibold leading-5 opacity-80">
                  {pageToast.message}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPageToast(null)}
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl text-white/55 transition hover:bg-white/10 hover:text-white"
              aria-label="Tutup notifikasi"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes settingPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes settingPanelEnter {
          from { opacity: 0; transform: translateY(6px) scale(.995); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .setting-page-enter {
          animation: settingPageEnter 220ms ease-out both;
        }

        .setting-panel-enter {
          animation: settingPanelEnter 180ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .setting-page-enter,
          .setting-panel-enter {
            animation: none;
          }
        }
      `}</style>

      <div className="live-settings-section-head">
        <div>
          <h2 className="bubiq-display">{activeSectionData.label}</h2>
          <p>{activeSectionData.description}</p>
        </div>
      </div>

          {activeSection === "STORE" && (
            <section className="setting-panel-enter bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-100">
                    Identitas Nota / Printer
                  </h3>
                  <p className="mt-1 text-[11px] font-semibold text-slate-600">
                    Digunakan untuk header nota, preview print, dan kebutuhan printer. Tidak mengubah logo/nama Bubiq di MainLayout.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={saving || uploadingLogo}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bqfo-settings-primary bg-cyan-400 px-3 text-[11px] font-black text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Save size={15} />
                  {saving || uploadingLogo ? "Menyimpan..." : "Simpan Nota"}
                </button>
              </div>

              <div className="bqfo-settings-identity grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3">
                  <FieldLabel>Logo Nota / Printer</FieldLabel>

                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070b12]">
                    {displayLogoUrl ? (
                      <img
                        src={displayLogoUrl}
                        alt="Logo toko"
                        className="h-full w-full object-contain p-4"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-slate-600">
                        <ImagePlus size={30} />
                        <span className="mt-2 text-[10px] font-bold">
                          Belum ada logo
                        </span>
                      </div>
                    )}
                  </div>

                  <label className="mt-3 flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-xs font-black text-slate-300 transition hover:bg-white/[0.05]">
                    <Upload size={14} />
                    Pilih Logo
                    <input
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0] || null;
                        setLogoFile(file);
                      }}
                    />
                  </label>

                  {(form.store_logo_url || logoFile) && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveLogo()}
                      className="mt-2 flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/15 bg-rose-400/[0.07] px-3 text-xs font-black text-rose-300 transition hover:bg-rose-400/[0.12]"
                    >
                      <Trash2 size={14} />
                      Hapus Logo
                    </button>
                  )}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <FieldLabel>Nama Toko di Nota</FieldLabel>
                    <input
                      value={form.store_name}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          store_name: event.target.value,
                        }))
                      }
                      placeholder="Masukkan nama toko"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Prefix Invoice</FieldLabel>
                    <input
                      value={form.invoice_prefix}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          invoice_prefix: event.target.value,
                        }))
                      }
                      placeholder="INV"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                    <p className="mt-1.5 text-[10px] font-semibold text-slate-600">
                    </p>
                  </div>

                  <div>
                    <FieldLabel>Kontak</FieldLabel>
                    <input
                      value={form.store_phone}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          store_phone: event.target.value,
                        }))
                      }
                      placeholder="WA/Telp 08xxxxxxxxx"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Nomor WhatsApp Owner</FieldLabel>
                    <input
                      value={form.owner_whatsapp}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          owner_whatsapp: event.target.value,
                        }))
                      }
                      inputMode="tel"
                      placeholder="0817-7000-5531"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                    <p className="mt-1.5 text-[10px] font-semibold leading-4 text-slate-600">
                      Dipakai untuk ringkasan Tutup Kas. Sistem menyimpan format internasional, misalnya 6281770005531.
                    </p>
                  </div>

                  <div>
                    <FieldLabel>Email</FieldLabel>
                    <input
                      value={form.store_email}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          store_email: event.target.value,
                        }))
                      }
                      placeholder="opsional"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <FieldLabel>Alamat Toko</FieldLabel>
                    <textarea
                      value={form.store_address}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          store_address: event.target.value,
                        }))
                      }
                      rows={3}
                      placeholder="Masukkan alamat toko (opsional)"
                      className="w-full resize-none rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <FieldLabel>Footer Nota</FieldLabel>
                    <textarea
                      value={form.invoice_footer}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          invoice_footer: event.target.value,
                        }))
                      }
                      rows={3}
                      placeholder="Terima kasih atas pembelian Anda."
                      className="w-full resize-none rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeSection === "PROFILE" && (
            <section className="setting-panel-enter bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-100">
                    Profil User Login
                  </h3>
                  <p className="mt-1 text-[11px] font-semibold text-slate-600">
                    Foto ini akan tampil di header aplikasi dan menu user.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveProfile()}
                  disabled={savingProfile}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bqfo-settings-primary bg-cyan-400 px-4 text-xs font-black text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Save size={15} />
                  {savingProfile ? "Menyimpan..." : "Simpan Profil"}
                </button>
              </div>

              <div className="bqfo-settings-identity grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3">
                  <FieldLabel>Foto Profil</FieldLabel>

                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070b12]">
                    {displayProfileAvatarUrl ? (
                      <img
                        src={displayProfileAvatarUrl}
                        alt="Foto profil"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-slate-600">
                        <Camera size={30} />
                        <span className="mt-2 text-[10px] font-bold">
                          Belum ada foto
                        </span>
                      </div>
                    )}
                  </div>

                  <label className="mt-3 flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-xs font-black text-slate-300 transition hover:bg-white/[0.05]">
                    <Upload size={14} />
                    Pilih Foto
                    <input
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0] || null;
                        setProfileAvatarFile(file);
                      }}
                    />
                  </label>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <FieldLabel>Nama User</FieldLabel>
                    <input
                      value={profileForm.name}
                      onChange={(event) =>
                        setProfileForm((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Username</FieldLabel>
                    <input
                      value={profileForm.username}
                      onChange={(event) =>
                        setProfileForm((current) => ({
                          ...current,
                          username: event.target.value,
                        }))
                      }
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Password Saat Ini</FieldLabel>
                    <input
                      type="password"
                      value={profileForm.current_password}
                      onChange={(event) =>
                        setProfileForm((current) => ({
                          ...current,
                          current_password: event.target.value,
                        }))
                      }
                      placeholder="wajib jika ganti password"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Password Baru</FieldLabel>
                    <input
                      type="password"
                      value={profileForm.new_password}
                      onChange={(event) =>
                        setProfileForm((current) => ({
                          ...current,
                          new_password: event.target.value,
                        }))
                      }
                      placeholder="kosongkan jika tidak diubah"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Konfirmasi Password Baru</FieldLabel>
                    <input
                      type="password"
                      value={profileForm.confirm_password}
                      onChange={(event) =>
                        setProfileForm((current) => ({
                          ...current,
                          confirm_password: event.target.value,
                        }))
                      }
                      placeholder="ulangi password baru"
                      className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                  </div>

                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.018] p-4">
                    <p className="text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                      Role Aktif
                    </p>
                    <p className="mt-2 text-lg font-black text-cyan-300">
                      {profile?.role || "-"}
                    </p>
                    <p className="mt-1 text-[10px] font-semibold text-slate-600">
                      Role hanya dapat diubah lewat Manajemen User.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeSection === "PRINTER" && (
            <section className="bqfo-settings-printer setting-panel-enter grid gap-3 2xl:grid-cols-[280px_minmax(0,1fr)_minmax(320px,0.75fr)]">
              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-3 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                <div className="mb-3 flex items-center gap-3 px-1">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-400/[0.10] text-blue-300 ring-1 ring-blue-300/15">
                    <MonitorCog size={16} />
                  </span>
                  <div>
                    <h3 className="text-sm font-black text-slate-100">
                      Profile Printer
                    </h3>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-600">
                      NCR, thermal 58mm, thermal 80mm.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {printerLoading ? (
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs font-semibold text-slate-600">
                      Loading profil printer...
                    </div>
                  ) : (
                    printerProfiles.map((item) => {
                      const active = selectedPrinterId === item.id;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectPrinterProfile(item)}
                          className={`w-full cursor-pointer rounded-xl border p-3 text-left transition ${
                            active
                              ? "border-cyan-400/30 bg-cyan-400/[0.075]"
                              : "border-white/[0.07] bg-white/[0.018] hover:bg-white/[0.04]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-black text-slate-100">
                                {item.name}
                              </span>
                              <span className="mt-1 block text-[10px] font-semibold text-slate-600">
                                {formatPrinterType(item.printer_type)} · {Number(item.paper_width_mm)}mm
                              </span>
                            </span>

                            {item.is_default && (
                              <span className="rounded-full bg-emerald-400/[0.10] px-2 py-1 text-[8px] font-black uppercase text-emerald-300">
                                Default
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

              </div>

              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-100">
                      Detail Profil Printer
                    </h3>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-600">
                      Atur layout kertas dan mode logo untuk hasil print.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrinterForm((current) =>
                          applyEpsonTmU220Preset(current),
                        );
                      }}
                      className="flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-violet-300/15 bg-violet-400/[0.08] px-3 text-[10px] font-black text-violet-200 transition hover:bg-violet-400/[0.13]"
                    >
                      <Printer size={13} />
                      Preset TM-U220IIB
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPrinterId(null);
                        setPrinterForm(DEFAULT_PRINTER_FORM);
                      }}
                      className="flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-[10px] font-black text-slate-300 transition hover:bg-white/[0.05]"
                    >
                      <Copy size={13} />
                      Baru
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <FieldLabel>Nama Profil</FieldLabel>
                    <input
                      value={printerForm.name}
                      onChange={(event) =>
                        setPrinterForm((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Jenis Printer</FieldLabel>
                    <SearchableSelect
                      value={printerForm.printer_type}
                      onChange={(value) =>
                        setPrinterForm((current) => ({
                          ...current,
                          printer_type: value as PrinterType,
                        }))
                      }
                      searchable={false}
                      ariaLabel="Jenis printer"
                      options={[
                        { value: "NCR_DOT_MATRIX", label: "NCR Dot Matrix" },
                        { value: "THERMAL", label: "Thermal" },
                        { value: "PDF_A4", label: "PDF / A4" },
                      ]}
                      triggerClassName="min-h-10 py-2"
                    />
                  </div>

                  <div>
                    <FieldLabel>Template</FieldLabel>
                    <SearchableSelect
                      value={printerForm.template}
                      onChange={(value) =>
                        setPrinterForm((current) => ({
                          ...current,
                          template: value as PrinterTemplate,
                        }))
                      }
                      searchable={false}
                      ariaLabel="Template printer"
                      options={[
                        { value: "NCR_COMPACT", label: "NCR Compact" },
                        { value: "THERMAL_58_COMPACT", label: "Thermal 58 Compact" },
                        { value: "THERMAL_80_STANDARD", label: "Thermal 80 Standard" },
                        { value: "PDF_A4_CORPORATE", label: "PDF A4 Corporate" },
                      ]}
                      triggerClassName="min-h-10 py-2"
                    />
                  </div>

                  <div>
                    <FieldLabel>Lebar Kertas Driver (mm)</FieldLabel>
                    <input
                      type="number"
                      value={printerForm.paper_width_mm}
                      onChange={(event) =>
                        setPrinterForm((current) => ({
                          ...current,
                          paper_width_mm: event.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Tinggi Kertas (opsional)</FieldLabel>
                    <input
                      type="number"
                      value={printerForm.paper_height_mm || ""}
                      onChange={(event) =>
                        setPrinterForm((current) => ({
                          ...current,
                          paper_height_mm: event.target.value,
                        }))
                      }
                      placeholder="Auto"
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-700 focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Font Size</FieldLabel>
                    <input
                      type="number"
                      step="0.1"
                      value={printerForm.font_size_pt}
                      onChange={(event) =>
                        setPrinterForm((current) => ({
                          ...current,
                          font_size_pt: event.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Line Height</FieldLabel>
                    <input
                      type="number"
                      step="0.05"
                      value={printerForm.line_height}
                      onChange={(event) =>
                        setPrinterForm((current) => ({
                          ...current,
                          line_height: event.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                    />
                  </div>

                  <div>
                    <FieldLabel>Mode Logo</FieldLabel>
                    <SearchableSelect
                      value={printerForm.logo_mode}
                      onChange={(value) =>
                        setPrinterForm((current) => ({
                          ...current,
                          logo_mode: value as LogoMode,
                          show_logo: value !== "TEXT_ONLY",
                        }))
                      }
                      searchable={false}
                      ariaLabel="Mode logo printer"
                      options={[
                        { value: "TEXT_ONLY", label: "Teks Saja" },
                        { value: "IMAGE", label: "Logo Gambar" },
                        { value: "IMAGE_MONOCHROME", label: "Logo Hitam Putih" },
                      ]}
                      triggerClassName="min-h-10 py-2"
                    />
                  </div>

                  <div>
                    <FieldLabel>Ukuran Logo</FieldLabel>
                    <SearchableSelect
                      value={printerForm.logo_size}
                      onChange={(value) =>
                        setPrinterForm((current) => ({
                          ...current,
                          logo_size: value as LogoSize,
                        }))
                      }
                      searchable={false}
                      ariaLabel="Ukuran logo printer"
                      options={[
                        { value: "SMALL", label: "Kecil" },
                        { value: "MEDIUM", label: "Sedang" },
                        { value: "LARGE", label: "Besar" },
                      ]}
                      triggerClassName="min-h-10 py-2"
                    />
                  </div>

                  <div className="md:col-span-2 rounded-2xl border border-cyan-300/10 bg-cyan-400/[0.045] p-3">
                    <p className="text-[11px] font-black uppercase tracking-[0.12em] text-cyan-300">
                      Ukuran aktif nota Epson
                    </p>
                    <div className="mt-2 grid gap-2 text-[11px] font-semibold text-slate-300 md:grid-cols-3">
                      <span>Lebar kertas: {getPrinterProfileMetrics(printerForm).paperWidth}mm</span>
                      <span>Lebar isi: {getPrinterProfileMetrics(printerForm).contentWidth}mm</span>
                      <span>Kiri/Kanan: {getPrinterProfileMetrics(printerForm).marginLeft}mm / {getPrinterProfileMetrics(printerForm).marginRight}mm</span>
                    </div>
                    <p className="mt-2 text-[10px] font-semibold leading-4 text-slate-500">
                      Lebar isi dihitung otomatis: lebar kertas dikurangi margin kiri dan kanan. Kalau teks kanan/kiri kepotong, besarkan margin kiri/kanan. Kalau teks terlalu sempit, kecilkan margin kiri/kanan.
                    </p>
                  </div>

                  <div className="md:col-span-2 grid gap-3 md:grid-cols-4">
                    {[
                      ["Atas", "margin_top_mm", "Ruang sebelum logo. Untuk TM-U220 biasanya 0mm karena printer sudah punya jarak fisik dari cutter ke head."],
                      ["Kanan", "margin_right_mm", "Ruang kosong kanan kertas. Besarkan jika angka kanan kepotong."],
                      ["Bawah", "margin_bottom_mm", "Ruang setelah footer. Ini berbeda dari feed 8mm di driver."],
                      ["Kiri", "margin_left_mm", "Ruang kosong kiri kertas. Besarkan jika huruf awal seperti NO/TGL/CASH kepotong."],
                    ].map(([label, key, hint]) => (
                      <div key={key}>
                        <FieldLabel>Margin {label}</FieldLabel>
                        <input
                          type="number"
                          step="0.5"
                          value={
                            printerForm[
                              key as keyof PrinterProfileForm
                            ] as string | number
                          }
                          onChange={(event) =>
                            setPrinterForm((current) => ({
                              ...current,
                              [key]: event.target.value,
                            }))
                          }
                          className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-sm font-semibold text-slate-100 outline-none focus:border-cyan-400/40"
                        />
                        <MetricHint>{hint}</MetricHint>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2 border-t border-white/[0.08] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSetDefaultPrinterProfile}
                      disabled={
                        !selectedPrinterProfile ||
                        selectedPrinterProfile.is_default ||
                        printerSaving
                      }
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.07] px-3 text-xs font-black text-emerald-300 transition hover:bg-emerald-400/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Check size={14} />
                      Jadikan Default
                    </button>

                    <button
                      type="button"
                      onClick={handleDeletePrinterProfile}
                      disabled={
                        !selectedPrinterProfile ||
                        selectedPrinterProfile.is_default ||
                        printerSaving
                      }
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/15 bg-rose-400/[0.07] px-3 text-xs font-black text-rose-300 transition hover:bg-rose-400/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RotateCcw size={14} />
                      Nonaktifkan
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleSavePrinterProfile}
                    disabled={printerSaving}
                    className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bqfo-settings-primary bg-cyan-400 px-4 text-xs font-black text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save size={14} />
                    {printerSaving ? "Menyimpan..." : "Simpan Profil Printer"}
                  </button>
                </div>
              </div>

              <DynamicReceiptPreview setting={form} profile={printerForm} previousProfile={selectedPrinterProfile} />
            </section>
          )}

          {activeSection === "DATA" && (
            <section className="setting-panel-enter bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
              <div className="mb-5">
                <h3 className="text-sm font-black text-slate-100">
                  Data & Backup
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-slate-600">
                  Backup lengkap (.tar.gz) memuat PostgreSQL dan seluruh folder lampiran yang ditemukan. Backup database saja (.backup) tetap tersedia.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleBackupFull}
                  disabled={backupDownloading}
                  className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bqfo-settings-primary bg-cyan-400 px-5 text-sm font-black text-slate-950 transition hover:bg-cyan-300 disabled:cursor-wait disabled:opacity-50"
                >
                  <DatabaseBackup size={17} />
                  {backupDownloading ? "Membuat backup..." : "Download Full Backup (.tar.gz)"}
                </button>
                <button
                  type="button"
                  onClick={handleBackupDatabase}
                  disabled={backupDownloading}
                  className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.04] px-5 text-sm font-bold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-wait disabled:opacity-50"
                >
                  Database saja (.backup)
                </button>
              </div>
              <p className="mt-3 text-[11px] leading-5 text-slate-500">
                Backup otomatis bisa diaktifkan melalui konfigurasi backend setelah uji restore berhasil. 
                File backup berisi data sensitif: simpan di lokasi terenkripsi dan jangan dikirim sembarangan.
              </p>
            </section>
          )}

          {activeSection === "SECURITY" && (
            <section className="setting-panel-enter space-y-3">
              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                <h3 className="text-sm font-black text-slate-100">
                  Security & Access
                </h3>
                <p className="mt-1 text-[11px] font-semibold text-slate-600">
                  Bagian ini disiapkan untuk aturan akses staff, session timeout, dan keamanan transaksi.
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {FUTURE_SETTINGS.map((item) => (
                  <FutureSettingCard key={item.title} item={item} />
                ))}
              </div>
            </section>
          )}

          {activeSection === "APPEARANCE" && (
            <section className="setting-panel-enter space-y-4">
              <StudioAppearancePanel />
              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)] btp-theme-card">
                <div className="mb-5">
                  <h3 className="text-sm font-black text-slate-100">
                    Appearance Mode
                  </h3>
                  <p className="mt-1 text-[11px] font-semibold text-slate-600">
                    Pilih mode tampilan aplikasi. System akan mengikuti tema dari device.
                  </p>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  {appearanceOptions.map((option) => {
                    const active = appearance === option.value;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleAppearanceChange(option.value)}
                        className={`cursor-pointer rounded-2xl border p-4 text-left transition ${
                          active
                            ? "btp-active-nav border-cyan-400/30 bg-cyan-400/[0.08]"
                            : "border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.05]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-black text-slate-100">
                            {option.label}
                          </span>

                          {active && (
                            <span className="rounded-full px-2 py-1 text-[9px] font-black uppercase btp-badge-accent">
                              Active
                            </span>
                          )}
                        </div>

                        <p className="mt-2 text-xs font-semibold leading-5 text-slate-500">
                          {option.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <details className="live-settings-advanced">
                <summary>Preferensi aksen komponen lama</summary>
              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)] btp-theme-card">
                <div className="mb-5">
                  <h3 className="text-sm font-black text-slate-100">
                    Aksen halaman yang belum dimigrasikan
                  </h3>
                  <p className="mt-1 text-[11px] font-semibold text-slate-600">
                    Accent mempengaruhi tombol utama, active menu, focus input, badge, dan highlight UI.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {accentOptions.map((option) => {
                    const active = accentColor === option.value;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleAccentChange(option.value)}
                        className={`group cursor-pointer rounded-2xl border p-4 text-left transition ${
                          active
                            ? "btp-active-nav border-cyan-400/30 bg-cyan-400/[0.08]"
                            : "border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.05]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-3">
                            <span
                              className="h-8 w-8 rounded-xl border border-white/10"
                              style={{
                                background:
                                  option.value === "aqua"
                                    ? "linear-gradient(135deg,#22d3ee,#0ea5e9)"
                                    : option.value === "blue"
                                    ? "linear-gradient(135deg,#60a5fa,#2563eb)"
                                    : option.value === "emerald"
                                    ? "linear-gradient(135deg,#34d399,#059669)"
                                    : option.value === "violet"
                                    ? "linear-gradient(135deg,#a78bfa,#7c3aed)"
                                    : option.value === "amber"
                                    ? "linear-gradient(135deg,#fbbf24,#d97706)"
                                    : option.value === "rose"
                                    ? "linear-gradient(135deg,#fb7185,#e11d48)"
                                    : "linear-gradient(135deg,#cbd5e1,#475569)",
                              }}
                            />

                            <span>
                              <span className="block text-sm font-black text-slate-100">
                                {getAccentLabel(option)}
                              </span>
                              <span className="mt-0.5 block text-[10px] font-semibold text-slate-600">
                                {option.value}
                              </span>
                            </span>
                          </span>

                          {active && (
                            <span className="rounded-full px-2 py-1 text-[9px] font-black uppercase btp-badge-accent">
                              Active
                            </span>
                          )}
                        </div>

                        <p className="mt-3 text-xs font-semibold leading-5 text-slate-500">
                          {getAccentDescription(option)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 btp-accent-card">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] btp-accent-text">
                      Preview Theme Token
                    </p>
                    <h3 className="mt-1 text-lg font-black text-slate-100">
                      {appearance.toUpperCase()} + {accentColor.toUpperCase()}
                    </h3>
                    <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
                      Ini adalah pondasi awal. Setelah ini, halaman lain akan kita refactor bertahap agar mengikuti token theme.
                    </p>
                  </div>

                  <div className="grid w-full max-w-[320px] grid-cols-2 gap-2 lg:w-auto">
                    <button
                      type="button"
                      className="min-h-10 cursor-pointer whitespace-nowrap rounded-xl px-4 text-xs font-black btp-primary-button"
                    >
                      Primary
                    </button>
                    <button
                      type="button"
                      className="min-h-10 cursor-pointer whitespace-nowrap rounded-xl px-4 text-xs font-black btp-secondary-button"
                    >
                      Secondary
                    </button>
                  </div>
                </div>
              </div>
              </details>
            </section>
          )}

          {activeSection === "REGIONAL" && (
            <section className="setting-panel-enter bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
              <h3 className="text-sm font-black text-slate-100">
                Regional
              </h3>
              <p className="mt-1 text-[11px] font-semibold text-slate-600">
                Nanti bisa dipakai untuk format rupiah, tanggal Indonesia, dan zona waktu Asia/Jakarta.
              </p>
            </section>
          )}

          {activeSection === "SYSTEM_RULES" && (
            <section className="setting-panel-enter space-y-4">
              <div className="overflow-hidden rounded-3xl border border-cyan-400/15 bg-[#0a111d] shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                <div className="border-b border-white/[0.08] bg-gradient-to-r from-cyan-400/[0.10] via-blue-500/[0.08] to-violet-500/[0.10] p-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-cyan-400/20 bg-cyan-400/[0.08] px-3 py-1 text-[9px] font-black uppercase tracking-[0.13em] text-cyan-300">
                          Preview Tampilan
                        </span>
                        <span className="rounded-full border border-amber-400/20 bg-amber-400/[0.08] px-3 py-1 text-[9px] font-black uppercase tracking-[0.13em] text-amber-300">
                          Belum aktif ke sistem
                        </span>
                      </div>

                      <h3 className="mt-3 text-lg font-black tracking-tight text-slate-100">
                        Aturan Sistem
                      </h3>
                      <p className="mt-1.5 max-w-3xl text-xs font-semibold leading-5 text-slate-500">
                        Satu pusat untuk mengatur cara Bubiq memperlakukan produk dan transaksi:
                        klasifikasi, kategori, unit, control box, THR, paket, nota, dan report.
                        Untuk tahap ini hanya tampilan agar alurnya bisa kamu nilai dulu.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        disabled
                        className="flex min-h-10 cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-xs font-black text-slate-600"
                      >
                        Draft Rule
                      </button>
                      <button
                        type="button"
                        disabled
                        className="flex min-h-10 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-cyan-400/40 px-3 text-xs font-black text-slate-900 opacity-60"
                      >
                        <Save size={14} />
                        Simpan Nanti
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4">
                  {[
                    ["Klasifikasi", "8 jenis", "Menentukan perilaku produk"],
                    ["Rule THR", "2 aktif", "Untuk langganan/tukang"],
                    ["Konversi Unit", "3 rule", "Kabel, pipa, tambang"],
                    ["Rule Paket", "Preview", "Paket & report produk"],
                  ].map(([label, value, note]) => (
                    <div
                      key={label}
                      className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4"
                    >
                      <p className="text-[10px] font-black uppercase tracking-[0.13em] text-slate-600">
                        {label}
                      </p>
                      <p className="mt-2 text-2xl font-black tracking-tight text-slate-100">
                        {value}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-slate-600">
                        {note}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.75fr)]">
                <div className="space-y-4">
                  <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="text-sm font-black text-slate-100">
                          1. Produk, Kategori & Klasifikasi
                        </h3>
                        <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-600">
                          Kategori hanya untuk grup tampilan. Klasifikasi yang menentukan aturan sistem.
                        </p>
                      </div>

                      <span className="rounded-full border border-blue-400/15 bg-blue-400/[0.08] px-3 py-1 text-[9px] font-black uppercase text-blue-300">
                        Dasar Rule
                      </span>
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
                      <table className="w-full min-w-[720px]">
                        <thead className="bg-white/[0.025]">
                          <tr>
                            <th className="px-4 py-3 text-left text-[10px] font-black uppercase tracking-[0.12em] text-slate-600">
                              Kategori
                            </th>
                            <th className="px-4 py-3 text-left text-[10px] font-black uppercase tracking-[0.12em] text-slate-600">
                              Klasifikasi Default
                            </th>
                            <th className="px-4 py-3 text-left text-[10px] font-black uppercase tracking-[0.12em] text-slate-600">
                              Efek ke Sistem
                            </th>
                            <th className="px-4 py-3 text-left text-[10px] font-black uppercase tracking-[0.12em] text-slate-600">
                              Override Produk
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.08]">
                          {[
                            ["Pompa Satelit", "Pompa Satelit / Submersible", "THR, Control Box, HPP gabung", "Boleh"],
                            ["Sparepart Pompa Air", "Sparepart Pompa", "Barang biasa, tanpa THR", "Boleh"],
                            ["Control Box", "Control Box", "Bisa komponen bawaan / jual terpisah", "Boleh"],
                            ["Kabel", "Kabel", "Unit Roll / Meter", "Boleh"],
                            ["Pipa", "Pipa", "Unit Batang / Meter", "Boleh"],
                          ].map(([category, classification, effect, override]) => (
                            <tr key={category}>
                              <td className="px-4 py-3 text-xs font-black text-slate-100">
                                {category}
                              </td>
                              <td className="px-4 py-3">
                                <span className="rounded-full border border-cyan-400/15 bg-cyan-400/[0.07] px-2.5 py-1 text-[10px] font-black text-cyan-300">
                                  {classification}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-[11px] font-semibold text-slate-500">
                                {effect}
                              </td>
                              <td className="px-4 py-3 text-[11px] font-black text-emerald-300">
                                {override}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="grid gap-4 xl:grid-cols-2">
                    <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                      <h3 className="text-sm font-black text-slate-100">
                        2. Unit & Konversi
                      </h3>
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-600">
                        Menentukan field stok dan pilihan unit jual di POS.
                      </p>

                      <div className="mt-4 space-y-2">
                        {[
                          ["Kabel", "Roll → Meter", "Isi meter custom per produk"],
                          ["Pipa", "Batang → Meter", "1 batang = 4 meter"],
                          ["Tambang", "Roll → Meter", "Isi meter custom per produk"],
                          ["Barang Umum", "PCS", "Tanpa konversi"],
                        ].map(([name, unit, note]) => (
                          <div
                            key={name}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3"
                          >
                            <div>
                              <p className="text-xs font-black text-slate-100">
                                {name}
                              </p>
                              <p className="mt-1 text-[10px] font-semibold text-slate-600">
                                {note}
                              </p>
                            </div>
                            <span className="whitespace-nowrap rounded-full border border-violet-400/15 bg-violet-400/[0.08] px-2.5 py-1 text-[10px] font-black text-violet-300">
                              {unit}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                      <h3 className="text-sm font-black text-slate-100">
                        3. Pompa & Control Box
                      </h3>
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-600">
                        Mengatur Control Box bawaan agar nota dan report tidak salah.
                      </p>

                      <div className="mt-4 space-y-2">
                        {[
                          ["Pompa Satelit bisa punya Control Box", "Aktif"],
                          ["Control Box bawaan tidak tampil terpisah di nota", "Aktif"],
                          ["HPP Control Box digabung ke HPP pompa", "Aktif"],
                          ["Control Box tampil sendiri jika dijual terpisah", "Aktif"],
                        ].map(([rule, status]) => (
                          <div
                            key={rule}
                            className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3"
                          >
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-emerald-400/[0.12] text-[10px] font-black text-emerald-300 ring-1 ring-emerald-300/15">
                              ✓
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-black text-slate-100">
                                {rule}
                              </p>
                              <p className="mt-1 text-[10px] font-semibold text-slate-600">
                                Status preview: {status}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 xl:grid-cols-2">
                    <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                      <h3 className="text-sm font-black text-slate-100">
                        4. THR / Komisi Tukang
                      </h3>
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-600">
                        Mengganti hardcoded THR menjadi rule yang bisa diatur owner.
                      </p>

                      <div className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3">
                        <p className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-600">
                          Berlaku untuk
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <span className="rounded-full border border-emerald-400/15 bg-emerald-400/[0.08] px-3 py-1 text-[10px] font-black text-emerald-300">
                            Customer Langganan
                          </span>
                          <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1 text-[10px] font-black text-slate-500">
                            Customer Umum: tidak
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 space-y-2">
                        {[
                          ["Pompa Satelit / Submersible", "Rp10.000 / item"],
                          ["Motor Satelit", "Rp10.000 / item"],
                          ["Sparepart Pompa", "Tidak aktif"],
                        ].map(([name, amount]) => (
                          <div
                            key={name}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3"
                          >
                            <span className="text-xs font-black text-slate-100">
                              {name}
                            </span>
                            <span className="whitespace-nowrap text-[11px] font-black text-cyan-300">
                              {amount}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                      <h3 className="text-sm font-black text-slate-100">
                        5. Paket & Report
                      </h3>
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-600">
                        Preview hubungan paket dengan report produk.
                      </p>

                      <div className="mt-4 space-y-2">
                        {[
                          ["Harga paket boleh beda dari total satuan", "Paket"],
                          ["Revenue paket boleh dialokasi ke item", "Report"],
                          ["Desimal boleh tampil untuk real profit item", "Report"],
                          ["Komisi tukang tidak mengurangi profit", "Komisi"],
                        ].map(([rule, scope]) => (
                          <div
                            key={rule}
                            className="flex items-start justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-3"
                          >
                            <p className="text-xs font-black leading-5 text-slate-100">
                              {rule}
                            </p>
                            <span className="whitespace-nowrap rounded-full border border-amber-400/15 bg-amber-400/[0.08] px-2.5 py-1 text-[10px] font-black text-amber-300">
                              {scope}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <aside className="space-y-4">
                  <div className="rounded-3xl border border-cyan-400/15 bg-gradient-to-b from-cyan-400/[0.10] to-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                    <h3 className="text-sm font-black text-slate-100">
                      Preview Hasil Aturan
                    </h3>
                    <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-500">
                      Simulasi agar kamu tahu produk ini nanti diperlakukan seperti apa.
                    </p>

                    <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#070b12]/70 p-3">
                      <FieldLabel>Produk Contoh</FieldLabel>
                      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] px-3 py-3 text-sm font-black text-slate-100">
                        Satelit JunHe 0.5 HP
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      {[
                        ["Klasifikasi", "Pompa Satelit"],
                        ["Kategori", "Pompa Satelit"],
                        ["THR", "Rp10.000 / item"],
                        ["Control Box", "Aktif, digabung"],
                        ["Unit", "PCS"],
                        ["Nota", "Pompa + Control Box"],
                        ["Report", "HPP digabung ke pompa"],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3"
                        >
                          <span className="text-[11px] font-bold text-slate-600">
                            {label}
                          </span>
                          <strong className="text-right text-[11px] font-black text-slate-100">
                            {value}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bqfo-settings-card rounded-3xl border border-white/[0.08] bg-[#0a111d] p-4 shadow-[0_18px_55px_rgba(0,0,0,0.18)]">
                    <h3 className="text-sm font-black text-slate-100">
                      Alur Kerja
                    </h3>

                    <div className="mt-4 space-y-3">
                      {[
                        ["1", "Owner atur rule di Settings"],
                        ["2", "Kategori punya klasifikasi default"],
                        ["3", "Produk otomatis mengikuti klasifikasi"],
                        ["4", "POS, print, report membaca rule yang sama"],
                      ].map(([number, description]) => (
                        <div key={number} className="flex items-start gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-cyan-400/[0.08] text-[11px] font-black text-cyan-300 ring-1 ring-cyan-300/15">
                            {number}
                          </span>
                          <p className="pt-1 text-xs font-semibold leading-5 text-slate-500">
                            {description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-3xl border border-amber-400/15 bg-amber-400/[0.06] p-4">
                    <h3 className="text-sm font-black text-amber-300">
                      Catatan Preview
                    </h3>
                    <p className="mt-2 text-[11px] font-semibold leading-5 text-amber-100/70">
                      Tombol dan data di bagian ini belum tersambung ke database.
                      Tujuannya hanya untuk melihat apakah susunan aturan ini mudah dipahami sebelum kita ubah schema/backend.
                    </p>
                  </div>
                </aside>
              </div>
            </section>
          )}
      </LiveSettingsShell>
    </main>
  );
}
