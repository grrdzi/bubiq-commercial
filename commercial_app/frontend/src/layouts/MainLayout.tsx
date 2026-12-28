import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";

import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  ReceiptText,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Tags,
  Truck,
  UserCog,
  UserRoundCog,
  Users,
  WalletCards,
  X,
  Zap,
} from "lucide-react";

import {
  getStoredThemeSettings,
  resolveTheme,
  saveThemeSettings,
  type AccentColor,
  type AppearanceMode,
} from "../lib/theme";

import api from "../api/api";
import {
  loadNotificationSoundPreferences,
  saveNotificationSoundPreferences,
  playNotificationChime,
  unlockNotificationSound,
} from "../lib/notificationSound";
import {
  notificationGroup,
  notificationSnoozeKey,
  loadNotificationSnoozes,
  saveNotificationSnooze,
  type NotificationSnoozeMap,
} from "../lib/notificationCenter";
import NotificationSmartActions from "../components/NotificationSmartActions";
import { useAuthStore } from "../store/authStore";
import { FocusNavigation } from "../commercialFocus/FocusNavigation";
import "../commercialFocus/focus-nav-bridge.css";
import "./aurora-studio-shell.css";
import { useStudioPreferences } from "../lib/studioPreferences";

/*
 * MainLayout Electron logo path fix v47:
 * - Logo assets now resolve through import.meta.env.BASE_URL.
 * - Fixes Bubiq PNG logos not appearing when the app is opened from Electron file://.
 *
 * Sidebar navlink icon explicit active fix v46:
 * - Direct sidebar navlink icons now explicitly use primary color when their route is active.
 * - Fixes icons beside labels such as Transaksi staying gray while text is active.
 */

/*
 * Sidebar child icon scope fix v45:
 * - Removes invalid isActive reference outside NavLink callback.
 * - Child icons inherit active color via text-current from active parent class.
 */

/*
 * Sidebar active icon color fix v44:
 * - Active direct menu icon, active dropdown group icon, active child icon, and chevron now explicitly use primary color.
 * - Fixes light/dark mode where icon stayed too dark or too faint.
 */

/*
 * Sidebar active text contrast fix v43:
 * - Active dropdown group text/icon/chevron now uses forced primary text color for better light/dark visibility.
 * - Child active item text also uses forced primary text color.
 */

/*
 * Sidebar active group contrast fix v42:
 * - Active dropdown groups and child items use solid primary-soft surface, border, ring, shadow, and left active bar.
 * - Improves visibility in both light and dark mode.
 * - Routing, role access, notification, cash, and theme logic unchanged.
 */

/*
 * MainLayout notification sound badge refinement v25:
 * - Uses soft generated chime instead of requiring notification.mp3.
 * - Plays only for new HIGH/MEDIUM notifications with cooldown.
 * - Bell badge is smaller and does not cover the icon.
 *
 * MainLayout theme cleanup note:
 * Header/top bar, sidebar, and dropdown surfaces should use BTP theme tokens,
 * so light mode does not keep the old dark-only appearance.
 */


type NavItem = {
  label: string;
  path: string;
  icon: React.ElementType;
  ownerOnly?: boolean;
  description?: string;
};

type NavGroup = {
  id: string;
  label: string;
  icon: React.ElementType;
  defaultPath: string;
  ownerOnly?: boolean;
  children: NavItem[];
};

type NavigationEntry =
  | {
      type: "link";
      item: NavItem;
    }
  | {
      type: "group";
      group: NavGroup;
    };

type NotificationItem = {
  type: string;
  title: string;
  message: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  reference_type: string;
  reference_id: number;
  action_path?: string;
  action_label?: string;
  created_at?: string;
};


type CurrentUserProfile = {
  id: number;
  name: string;
  username: string;
  role: string;
  avatar_url?: string | null;
};

const API_ORIGIN = "http://127.0.0.1:3131";
const SYSTEM_NAME = "Bubiq";
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

const PUBLIC_ASSET_BASE_URL = import.meta.env.BASE_URL || "/";

function getPublicAssetUrl(path?: string | null) {
  if (!path) return "";

  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  return `${PUBLIC_ASSET_BASE_URL}${path.replace(/^\/+/, "")}`;
}

const SYSTEM_DEFAULT_LOGO = {
  full: {
    light: "/bubiq-logo-violet-light.png",
    dark: "/bubiq-logo-violet-dark.png",
  },
  icon: {
    light: "/bubiq-icon-light.png",
    dark: "/bubiq-icon-dark.png",
  },
} as const;

const SYSTEM_ACCENT_LOGOS: Partial<
  Record<
    AccentColor,
    {
      full?: Partial<Record<"light" | "dark", string>>;
      icon?: Partial<Record<"light" | "dark", string>>;
    }
  >
> = {
  aqua: {
    full: {
      light: "/bubiq-logo-aqua-light.png",
      dark: "/bubiq-logo-aqua-dark.png",
    },
    icon: {
      light: "/bubiq-icon-aqua-light.png",
      dark: "/bubiq-icon-aqua-dark.png",
    },
  },
  blue: {
    full: {
      light: "/bubiq-logo-blue-light.png",
      dark: "/bubiq-logo-blue-dark.png",
    },
    icon: {
      light: "/bubiq-icon-blue-light.png",
      dark: "/bubiq-icon-blue-dark.png",
    },
  },
  emerald: {
    full: {
      light: "/bubiq-logo-emerald-light.png",
      dark: "/bubiq-logo-emerald-dark.png",
    },
    icon: {
      light: "/bubiq-icon-emerald-light.png",
      dark: "/bubiq-icon-emerald-dark.png",
    },
  },
  violet: {
    full: {
      light: "/bubiq-logo-violet-light.png",
      dark: "/bubiq-logo-violet-dark.png",
    },
    icon: {
      light: "/bubiq-icon-violet-light.png",
      dark: "/bubiq-icon-violet-dark.png",
    },
  },
  amber: {
    full: {
      light: "/bubiq-logo-amber-light.png",
      dark: "/bubiq-logo-amber-dark.png",
    },
    icon: {
      light: "/bubiq-icon-amber-light.png",
      dark: "/bubiq-icon-amber-dark.png",
    },
  },
  rose: {
    full: {
      light: "/bubiq-logo-rose-light.png",
      dark: "/bubiq-logo-rose-dark.png",
    },
    icon: {
      light: "/bubiq-icon-rose-light.png",
      dark: "/bubiq-icon-rose-dark.png",
    },
  },
  slate: {
    full: {
      light: "/bubiq-logo-slate-light.png",
      dark: "/bubiq-logo-slate-dark.png",
    },
    icon: {
      light: "/bubiq-icon-slate-light.png",
      dark: "/bubiq-icon-slate-dark.png",
    },
  },
};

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

function getInitials(value?: string | null) {
  return (
    value
      ?.trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "U"
  );
}

function getSystemLogoUrl({
  collapsed,
  theme,
  accent,
}: {
  collapsed: boolean;
  theme: "light" | "dark";
  accent: AccentColor;
}) {
  const variant = collapsed ? "icon" : "full";
  const logoPath =
    SYSTEM_ACCENT_LOGOS[accent]?.[variant]?.[theme] ||
    SYSTEM_DEFAULT_LOGO[variant][theme];

  return getPublicAssetUrl(logoPath);
}

const PAGE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/owner-daily-brief": "Owner Daily Brief",
  "/pos": "POS Kasir",
  "/sales": "Data Transaksi",
  "/returns": "Retur Barang",
  "/returnexchangehistory": "Retur & Tukar",
  "/products": "Produk",
  "/product-classifications": "Klasifikasi & Reward",
  "/stock-movements": "Mutasi Stok",
  "/stock-policies": "Kebijakan Stok & Notifikasi",
  "/quarantine": "Stok Karantina",
  "/purchase": "Tambah Pembelian",
  "/purchases": "Pembelian",
  "/supplier-returns": "Retur Produk Supplier",
  "/stock-adjustments": "Stock Adjustment",
  "/suppliers": "Supplier",
  "/cash": "Kas Harian",
  "/payroll": "Karyawan & Penggajian",
  "/finance": "Keuangan Usaha",
  "/customer-debts": "Piutang Customer",
  "/supplier-debts": "Hutang Supplier",
  "/reports": "Laporan",
  "/periodic-sales": "Penjualan Periodik",
  "/ai-recommendations": "AI Recommendation",
  "/users": "User",
  "/activity-logs": "Activity Logs",
  "/health-check": "Bubiq Health Check",
  "/settings": "Pengaturan",
  "/customers": "Data Customer",
};

/*
 * MainLayout return exchange sidebar fix v1:
 * - Adds Retur & Tukar to OWNER sidebar navigation.
 * - Previously it existed in Quick Access and PAGE_TITLES only.
 */
const OWNER_NAVIGATION: NavigationEntry[] = [
  {
    type: "link",
    item: {
      label: "Dashboard",
      path: "/",
      icon: LayoutDashboard,
      ownerOnly: true,
    },
  },
  {
    type: "link",
    item: {
      label: "Owner Daily Brief",
      path: "/owner-daily-brief",
      icon: Zap,
      ownerOnly: true,
      description: "Ringkasan keputusan operasional harian",
    },
  },
  {
    type: "link",
    item: {
      label: "POS Kasir",
      path: "/pos",
      icon: ShoppingCart,
    },
  },
  {
    type: "link",
    item: {
      label: "Transaksi",
      path: "/sales",
      icon: ReceiptText,
    },
  },
  {
    type: "link",
    item: {
      label: "Retur & Tukar",
      path: "/returnexchangehistory",
      icon: RotateCcw,
      ownerOnly: true,
      description: "Riwayat retur dan tukar barang",
    },
  },
  {
    type: "group",
    group: {
      id: "master",
      label: "Data Master",
      icon: Users,
      defaultPath: "/customers",
      ownerOnly: true,
      children: [
        {
          label: "Customer",
          path: "/customers",
          icon: Users,
          ownerOnly: true,
          description: "Data dan ringkasan customer",
        },
        {
          label: "Supplier",
          path: "/suppliers",
          icon: Truck,
          ownerOnly: true,
          description: "Data dan ringkasan supplier",
        },
      ],
    },
  },
  {
    type: "group",
    group: {
      id: "inventory",
      label: "Barang & Stok",
      icon: Package,
      defaultPath: "/products",
      children: [
        {
          label: "Produk",
          path: "/products",
          icon: Package,
        },
        {
          label: "Kebijakan Stok & Notifikasi",
          path: "/stock-policies",
          icon: ShieldCheck,
          ownerOnly: true,
          description: "Pilih produk yang wajib tersedia dan atur notifikasi stok",
        },
        {
          label: "Klasifikasi & Reward",
          path: "/product-classifications",
          icon: Tags,
          ownerOnly: true,
          description: "Master klasifikasi, THR/reward, dan bulk assignment",
        },
        {
          label: "Pembelian",
          path: "/purchases",
          icon: ReceiptText,
          ownerOnly: true,
          description: "Arsip seluruh nota pembelian",
        },
        {
          label: "Retur Produk Supplier",
          path: "/supplier-returns",
          icon: RotateCcw,
          ownerOnly: true,
          description: "Buat retur barang ke supplier",
        },
        {
          label: "Stok Karantina",
          path: "/quarantine",
          icon: ShieldAlert,
          ownerOnly: true,
          description: "Barang bermasalah, pemeriksaan, dan retur supplier",
        },
        {
          label: "Mutasi Stok",
          path: "/stock-movements",
          icon: Boxes,
          ownerOnly: true,
        },
        {
          label: "Penjualan Periodik",
          path: "/periodic-sales",
          icon: BarChart3,
          ownerOnly: true,
          description: "Penjualan beberapa kategori dalam satu rentang waktu",
        },
        {
          label: "Stock Adjustment",
          path: "/stock-adjustments",
          icon: ClipboardList,
          ownerOnly: true,
        },
      ],
    },
  },
  {
    type: "group",
    group: {
      id: "finance",
      label: "Keuangan",
      icon: CircleDollarSign,
      defaultPath: "/cash",
      ownerOnly: true,
      children: [
        {
          label: "Kas Harian",
          path: "/cash",
          icon: CircleDollarSign,
          ownerOnly: true,
        },
        {
          label: "Karyawan & Penggajian",
          path: "/payroll",
          icon: UserRoundCog,
          ownerOnly: true,
          description: "Absensi, uang makan, kasbon, komisi, dan gaji",
        },
        {
          label: "Keuangan Usaha",
          path: "/finance",
          icon: WalletCards,
          ownerOnly: true,
          description: "Kas simpanan, rekening usaha, dan mutasi dana",
        },
        {
          label: "Piutang Customer",
          path: "/customer-debts",
          icon: CreditCard,
          ownerOnly: true,
        },
        {
          label: "Hutang Supplier",
          path: "/supplier-debts",
          icon: WalletCards,
          ownerOnly: true,
          description: "Nota supplier yang masih aktif",
        },
      ],
    },
  },
  {
    type: "group",
    group: {
      id: "analytics",
      label: "Laporan",
      icon: BarChart3,
      defaultPath: "/reports",
      ownerOnly: true,
      children: [
        {
          label: "Laporan",
          path: "/reports",
          icon: BarChart3,
          ownerOnly: true,
        },
        {
          label: "AI Recommendation",
          path: "/ai-recommendations",
          icon: Sparkles,
          ownerOnly: true,
        },
      ],
    },
  },
  {
    type: "group",
    group: {
      id: "system",
      label: "Pengaturan",
      icon: Settings,
      defaultPath: "/settings",
      ownerOnly: true,
      children: [
        {
          label: "Pengaturan",
          path: "/settings",
          icon: Settings,
          ownerOnly: true,
        },
        {
          label: "Manajemen User",
          path: "/users",
          icon: UserCog,
          ownerOnly: true,
        },
        {
          label: "Bubiq Health Check",
          path: "/health-check",
          icon: ShieldCheck,
          ownerOnly: true,
          description: "Periksa sinkronisasi data tanpa mengubah database",
        },
        {
          label: "Activity Logs",
          path: "/activity-logs",
          icon: Activity,
          ownerOnly: true,
        },
      ],
    },
  },
];

const STAFF_NAVIGATION: NavigationEntry[] = [
  {
    type: "link",
    item: {
      label: "POS Kasir",
      path: "/pos",
      icon: ShoppingCart,
    },
  },
  {
    type: "link",
    item: {
      label: "Transaksi",
      path: "/sales",
      icon: ReceiptText,
    },
  },
  {
    type: "link",
    item: {
      label: "Produk",
      path: "/products",
      icon: Package,
    },
  },
  {
    type: "link",
    item: {
      label: "Customer",
      path: "/customers",
      icon: Users,
    },
  },
];

const QUICK_ACCESS_ITEMS: NavItem[] = [
  {
    label: "Retur & Tukar",
    path: "/returnexchangehistory",
    icon: RotateCcw,
    ownerOnly: true,
    description: "Riwayat retur dan exchange",
  },
  {
    label: "Mutasi Stok",
    path: "/stock-movements",
    icon: Boxes,
    ownerOnly: true,
    description: "Pergerakan stok masuk dan keluar",
  },
  {
    label: "Supplier",
    path: "/suppliers",
    icon: Truck,
    ownerOnly: true,
    description: "Kelola data supplier",
  },
  {
    label: "Data Customer",
    path: "/customers",
    icon: Users,
    ownerOnly: true,
    description: "Customer, THR, dan riwayat",
  },
  {
    label: "Keuangan Usaha",
    path: "/finance",
    icon: WalletCards,
    ownerOnly: true,
    description: "Kas simpanan, rekening usaha, dan mutasi dana",
  },
  {
    label: "Piutang Customer",
    path: "/customer-debts",
    icon: CreditCard,
    ownerOnly: true,
    description: "Invoice dan pembayaran piutang",
  },
  {
    label: "Hutang Supplier",
    path: "/supplier-debts",
    icon: WalletCards,
    ownerOnly: true,
    description: "Nota supplier yang belum lunas",
  },
  {
    label: "Activity Logs",
    path: "/activity-logs",
    icon: Activity,
    ownerOnly: true,
    description: "Aktivitas pengguna dan sistem",
  },
  {
    label: "Manajemen User",
    path: "/users",
    icon: UserCog,
    ownerOnly: true,
    description: "Akun owner dan staff",
  },
];

function getPageTitle(pathname: string) {
  if (PAGE_TITLES[pathname]) {
    return PAGE_TITLES[pathname];
  }

  const matchedPath = Object.keys(PAGE_TITLES)
    .filter((path) => path !== "/" && pathname.startsWith(path))
    .sort((a, b) => b.length - a.length)[0];

  return matchedPath ? PAGE_TITLES[matchedPath] : "Dashboard";
}

function routeMatches(pathname: string, path: string) {
  if (path === "/") {
    return pathname === "/";
  }

  return pathname === path || pathname.startsWith(`${path}/`);
}

/*
 * MainLayout cash warning description contrast fix:
 * Deskripsi warning kas harian di notification dropdown tidak memakai
 * class amber opacity lama karena terlalu pudar di light mode.
 */
/*
 * MainLayout modal stacking note:
 * Topbar z-index dibuat wajar agar semua page modal/backdrop bisa menutup header.
 * Modal global memakai --btp-z-modal-overlay jauh di atas header.
 */
/*
 * MainLayout header dropdown layer fix:
 * Header/topbar dropdown harus berada di atas dropdown page biasa,
 * tapi tetap di bawah global modal overlay.
 */
export default function MainLayout() {
  const location = useLocation();
  const navigate = useNavigate();

  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const studioPreferences = useStudioPreferences();
  const [studioRailCollapsed, setStudioRailCollapsed] = useState(false);
  const [studioTabs, setStudioTabs] = useState<string[]>([]);

  // M3C opt-in navigation bridge. Legacy layout, alerts, timers, profiles,
  // cash warning, logout and every operational route remain mounted.
  const [focusNavigationEnabled, setFocusNavigationEnabled] = useState<boolean>(() => {
    try { return window.localStorage.getItem('bubiq-commercial-focus-nav-v1') === 'enabled'; }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem('bubiq-commercial-focus-nav-v1', focusNavigationEnabled ? 'enabled' : 'classic'); }
    catch { /* Storage may be unavailable; session mode still works. */ }
  }, [focusNavigationEnabled]);
  const switchFocusNavigation = () => setFocusNavigationEnabled((current) => !current);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [auroraMoreOpen, setAuroraMoreOpen] = useState(false);
  const auroraMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (auroraMoreRef.current && !auroraMoreRef.current.contains(event.target as Node)) setAuroraMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAuroraMoreOpen(false);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSidebarCollapsed(false);
        setMobileOpen(true);
        setAuroraMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onPointer); document.removeEventListener("keydown", onKey); };
  }, []);
  useEffect(() => { setAuroraMoreOpen(false); }, [location.pathname]);
  const [workspaceQuery, setWorkspaceQuery] = useState("");
  useEffect(() => { if (!mobileOpen) setWorkspaceQuery(""); }, [mobileOpen]);
  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    new Set(),
  );

  const [cashSessionStatus, setCashSessionStatus] =
    useState<string | null>(null);
  const [notifications, setNotifications] = useState<
    NotificationItem[]
  >([]);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [expandedNotificationGroups, setExpandedNotificationGroups] = useState<Set<string>>(new Set());
  const [notificationSnoozeRevision, setNotificationSnoozeRevision] = useState(0);
  const [notificationSoundPreferences, setNotificationSoundPreferences] = useState(
    loadNotificationSoundPreferences,
  );
  const [notificationSoundMessage, setNotificationSoundMessage] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceMode>(() => {
    return getStoredThemeSettings().appearance;
  });
  const [accentColor, setAccentColor] = useState<AccentColor>(() => {
    return getStoredThemeSettings().accent;
  });
  const [quickAccessOpen, setQuickAccessOpen] = useState(false);
  const [quickAccessQuery, setQuickAccessQuery] = useState("");

  const [currentUserProfile, setCurrentUserProfile] =
    useState<CurrentUserProfile | null>(null);

  const idleTimerRef = useRef<number | null>(null);
  const notificationRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const quickAccessRef = useRef<HTMLDivElement | null>(null);
  const quickAccessInputRef = useRef<HTMLInputElement | null>(null);
  const seenNotificationKeysRef = useRef<Set<string>>(new Set());
  const hasInitializedNotificationsRef = useRef(false);
  const notificationSoundLastPlayedAtRef = useRef(0);
  const notificationSoundPreferencesRef = useRef(notificationSoundPreferences);

  const currentPageTitle = getPageTitle(location.pathname);
  const isPosPage = routeMatches(location.pathname, "/pos");
  const systemName = SYSTEM_NAME;
  const currentUserName = currentUserProfile?.name || user?.name || "Admin";
  const currentUserRole = currentUserProfile?.role || user?.role || "";
  const currentUserAvatarUrl = getAssetUrl(currentUserProfile?.avatar_url);

  const navigation =
    user?.role === "OWNER" ? OWNER_NAVIGATION : STAFF_NAVIGATION;

  const canShowItem = useCallback(
    (item: { ownerOnly?: boolean }) =>
      !item.ownerOnly || user?.role === "OWNER",
    [user?.role],
  );

  const workspaceResults = navigation.flatMap((entry) =>
    entry.type === "link"
      ? [{ item: entry.item, group: "" }]
      : canShowItem(entry.group)
        ? entry.group.children.map((item) => ({ item, group: entry.group.label }))
        : [],
  ).filter(({ item, group }) => canShowItem(item) &&
    [item.label, group, item.description || "", item.path].join(" ").toLocaleLowerCase("id-ID")
      .includes(workspaceQuery.trim().toLocaleLowerCase("id-ID")));

  const visibleQuickAccessItems = useMemo(() => {
    const query = quickAccessQuery.trim().toLocaleLowerCase("id-ID");

    return QUICK_ACCESS_ITEMS.filter(canShowItem).filter((item) => {
      if (!query) return true;

      return [item.label, item.description || ""]
        .join(" ")
        .toLocaleLowerCase("id-ID")
        .includes(query);
    });
  }, [canShowItem, quickAccessQuery]);

  const sortedNotifications = useMemo(
    () => {
      const priorityOrder: Record<NotificationItem["priority"], number> = {
        HIGH: 0,
        MEDIUM: 1,
        LOW: 2,
      };

      return [...notifications].sort(
        (a, b) => priorityOrder[a.priority] - priorityOrder[b.priority],
      );
    },
    [notifications],
  );

  // Snooze adalah kenyamanan antarmuka lokal, bukan pelunasan/penghapusan utang.
  // Semua alert terus dihitung server; masa snooze maksimal satu hari dan
  // hanya boleh digunakan untuk prioritas non-kritis.
  const currentUserId = user?.id;
  // Tidak perlu memo untuk daftar kecil (maks. 20); dibaca ulang tiap polling.
  const snoozeMap: NotificationSnoozeMap = loadNotificationSnoozes(currentUserId);
  const visibleNotifications = sortedNotifications.filter((item) =>
    !(notificationSnoozeKey(item) in snoozeMap),
  );
  const groupedMap = new Map<string, { key: string; label: string; items: NotificationItem[] }>();
  for (const notification of visibleNotifications) {
    const group = notificationGroup(notification.type);
    if (!groupedMap.has(group.key)) groupedMap.set(group.key, { ...group, items: [] });
    groupedMap.get(group.key)!.items.push(notification);
  }
  const groupedNotifications = [...groupedMap.values()];
  void notificationSnoozeRevision;
  const handleSnoozeNotification = (item: NotificationItem) => {
    if (item.priority === "HIGH" || item.type.startsWith("CASH_")) return;
    saveNotificationSnooze(currentUserId, item, 24);
    setNotificationSnoozeRevision((value) => value + 1);
  };

  // Tahap 7F: LOW tetap ada di daftar, tetapi tidak menambah badge merah.
  const attentionNotificationsCount = visibleNotifications.filter(
    (item) => item.priority === "HIGH" || item.priority === "MEDIUM",
  ).length;

  const resolvedTheme = useMemo(
    () => resolveTheme(appearance),
    [appearance],
  );

  const systemLogoFrameClass = sidebarCollapsed
    ? "h-10 w-10 translate-y-[1px]"
    : "h-[42px] w-[176px] -translate-x-[8px] translate-y-[1px]";

  const systemLogoLayers = useMemo(() => {
    const accents: AccentColor[] = [
      "aqua",
      "blue",
      "emerald",
      "violet",
      "amber",
      "rose",
      "slate",
    ];
    const themes: Array<"light" | "dark"> = ["light", "dark"];
    const variant = sidebarCollapsed ? "icon" : "full";

    return accents.flatMap((accent) =>
      themes.map((theme) => ({
        key: `${variant}-${accent}-${theme}`,
        url: getSystemLogoUrl({
          collapsed: sidebarCollapsed,
          theme,
          accent,
        }),
        active: accent === accentColor && theme === resolvedTheme,
      })),
    );
  }, [accentColor, resolvedTheme, sidebarCollapsed]);

  useEffect(() => {
    const accents: AccentColor[] = [
      "aqua",
      "blue",
      "emerald",
      "violet",
      "amber",
      "rose",
      "slate",
    ];
    const themes: Array<"light" | "dark"> = ["light", "dark"];
    const collapsedOptions = [false, true];

    const uniqueUrls = new Set<string>();

    for (const collapsed of collapsedOptions) {
      for (const theme of themes) {
        for (const accent of accents) {
          uniqueUrls.add(
            getSystemLogoUrl({
              collapsed,
              theme,
              accent,
            }),
          );
        }
      }
    }

    uniqueUrls.forEach((url) => {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
    });
  }, []);

  const handleToggleAppearance = () => {
    const nextAppearance: AppearanceMode =
      resolvedTheme === "dark" ? "light" : "dark";

    setAppearance(nextAppearance);

    saveThemeSettings({
      appearance: nextAppearance,
    });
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


  const fetchCurrentUserProfile = useCallback(async () => {
    if (!user?.id) {
      setCurrentUserProfile(null);
      return;
    }

    try {
      const response = await api.get("/users/me");
      setCurrentUserProfile(response.data || null);
    } catch (error) {
      console.warn("Failed to fetch current user profile:", error);
      setCurrentUserProfile(null);
    }
  }, [user?.id]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void fetchCurrentUserProfile();
    }, 0);

    const handleUserProfileUpdated = () => {
      window.setTimeout(() => {
        void fetchCurrentUserProfile();
      }, 0);
    };

    window.addEventListener(
      "btp-user-profile-updated",
      handleUserProfileUpdated,
    );

    return () => {
      window.clearTimeout(initialTimer);
      window.removeEventListener(
        "btp-user-profile-updated",
        handleUserProfileUpdated,
      );
    };
  }, [fetchCurrentUserProfile]);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }

    idleTimerRef.current = window.setTimeout(() => {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }

      setNotificationOpen(false);
      setUserMenuOpen(false);
      setQuickAccessOpen(false);
      setQuickAccessQuery("");
      setMobileOpen(false);

      window.dispatchEvent(
        new CustomEvent("bubiq-session-inactive", {
          detail: {
            message:
              "Sesi berakhir karena tidak ada aktivitas. Silakan login kembali.",
          },
        }),
      );

      logout();
      navigate("/login", { replace: true });
    }, IDLE_TIMEOUT_MS);
  }, [logout, navigate]);

  useEffect(() => {
    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "click",
      "scroll",
      "wheel",
      "touchstart",
    ];

    const handleUserActivity = () => {
      resetIdleTimer();
    };

    events.forEach((event) => {
      window.addEventListener(event, handleUserActivity, {
        passive: true,
      });
    });

    resetIdleTimer();

    return () => {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }

      events.forEach((event) => {
        window.removeEventListener(event, handleUserActivity);
      });
    };
  }, [resetIdleTimer]);

  useEffect(() => {
    notificationSoundPreferencesRef.current = notificationSoundPreferences;
    saveNotificationSoundPreferences(notificationSoundPreferences);
  }, [notificationSoundPreferences]);

  // Unlock once after a genuine user gesture. Browsers do not allow reliable
  // background sound until the user interacts with the app at least once.
  useEffect(() => {
    if (!notificationSoundPreferences.enabled) return;
    let active = true;
    const handleGesture = () => {
      void unlockNotificationSound().then((ready) => {
        if (!active || !ready) return;
        window.removeEventListener("pointerdown", handleGesture);
        window.removeEventListener("keydown", handleGesture);
      });
    };
    window.addEventListener("pointerdown", handleGesture);
    window.addEventListener("keydown", handleGesture);
    return () => {
      active = false;
      window.removeEventListener("pointerdown", handleGesture);
      window.removeEventListener("keydown", handleGesture);
    };
  }, [notificationSoundPreferences.enabled]);

  const playNotificationSound = useCallback(
    (priority: NotificationItem["priority"]) => {
      const preferences = notificationSoundPreferencesRef.current;
      if (!preferences.enabled || preferences.volume === 0 || priority === "LOW") return;
      const nowMs = Date.now();
      // One chime for a batch of newly-arrived alerts; never replay an old alert.
      if (nowMs - notificationSoundLastPlayedAtRef.current < 1_500) return;
      notificationSoundLastPlayedAtRef.current = nowMs;
      void playNotificationChime(priority, preferences.volume).then((ready) => {
        if (!ready) {
          setNotificationSoundMessage(
            "Audio belum aktif. Klik 'Tes suara' untuk mengizinkan pemutaran.",
          );
        }
      });
    },
    [],
  );

  const fetchNotifications = useCallback(async () => {
    try {
      const [notificationResponse, cashResponse] = await Promise.all([
        api.get("/notifications"),
        api.get("/cash/today"),
      ]);

      setCashSessionStatus(cashResponse.data?.status || null);

      const nextNotifications: NotificationItem[] =
        notificationResponse.data.notifications || [];

      const nextKeys = nextNotifications.map(
        (item) =>
          `${item.type}-${item.reference_type}-${item.reference_id}-${item.priority}`,
      );

      if (!hasInitializedNotificationsRef.current) {
        seenNotificationKeysRef.current = new Set(nextKeys);
        hasInitializedNotificationsRef.current = true;
        setNotifications(nextNotifications);
        return;
      }

      const previousSeenKeys = seenNotificationKeysRef.current;
      const newNotifications = nextNotifications.filter(
        (_item, index) => !previousSeenKeys.has(nextKeys[index]),
      );

      const ignored = loadNotificationSnoozes(currentUserId);
      const candidates = newNotifications.filter((item) =>
        !(notificationSnoozeKey(item) in ignored),
      );
      const audibleNotification =
        candidates.find((item) => item.priority === "HIGH") ||
        candidates.find((item) => item.priority === "MEDIUM") ||
        null;

      if (audibleNotification) {
        playNotificationSound(audibleNotification.priority);
      }

      // Remember all keys seen during this app session. A previously seen alert
      // must not chime again if it temporarily drops out of the top-N list.
      nextKeys.forEach((key) => previousSeenKeys.add(key));
      seenNotificationKeysRef.current = previousSeenKeys;
      setNotifications(nextNotifications);
    } catch (error) {
      console.error("Failed to fetch notifications:", error);
    }
  }, [playNotificationSound, currentUserId]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void fetchNotifications();
    }, 0);

    const interval = window.setInterval(() => {
      void fetchNotifications();
    }, 30_000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;

      if (
        notificationRef.current &&
        !notificationRef.current.contains(target)
      ) {
        setNotificationOpen(false);
      }

      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(target)
      ) {
        setUserMenuOpen(false);
      }

      if (
        quickAccessRef.current &&
        !quickAccessRef.current.contains(target)
      ) {
        setQuickAccessOpen(false);
        setQuickAccessQuery("");
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationOpen(false);
        setUserMenuOpen(false);
        setQuickAccessOpen(false);
        setQuickAccessQuery("");
        setMobileOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleLogout = () => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }

    logout();
    navigate("/login", { replace: true });
  };

  const handleNavigate = (path: string) => {
    setAuroraMoreOpen(false);
    navigate(path);
    setMobileOpen(false);
    setNotificationOpen(false);
    setUserMenuOpen(false);
    setQuickAccessOpen(false);
    setQuickAccessQuery("");
  };

  const handleNotificationClick = (
    notification: NotificationItem,
  ) => {
    // Tahap 7G: direct drilldown ke kas CLOSED historis, bukan kas hari ini.
    if (notification.type === 'CASH_DIFFERENCE') {
      const sessionId = Number(notification.reference_id);
      handleNavigate(sessionId > 0 ? '/cash/review?sessionId=' + sessionId : '/cash/review');
      return;
    }
    if (notification.reference_type === "MARKUP_COMMISSION") {
      handleNavigate("/cash");
      return;
    }

    if (notification.action_path) {
      handleNavigate(notification.action_path);
      return;
    }

    if (notification.reference_type === "PRODUCT") {
      handleNavigate("/products");
      return;
    }

    if (notification.reference_type === "SALE") {
      handleNavigate(`/sales/${notification.reference_id}`);
      return;
    }

    if (notification.reference_type === "PURCHASE") {
      handleNavigate(`/purchases/${notification.reference_id}`);
      return;
    }

    if (notification.reference_type === "CUSTOMER_DEBT") {
      handleNavigate("/customer-debts");
      return;
    }

    if (notification.reference_type === "SUPPLIER_DEBT") {
      handleNavigate("/supplier-debts");
      return;
    }

    if (notification.reference_type === "SUPPLIER_RETURN") {
      handleNavigate(`/supplier-returns/${notification.reference_id}`);
      return;
    }

    if (notification.reference_type === "ACTIVITY_LOG") {
      handleNavigate("/activity-logs");
      return;
    }

    if (notification.reference_type === "CASH_SESSION") {
      handleNavigate("/cash");
    }
  };

  const toggleGroup = (group: NavGroup) => {
    if (sidebarCollapsed) {
      handleNavigate(group.defaultPath);
      return;
    }

    setExpandedGroups((current) => {
      const next = new Set(current);

      if (next.has(group.id)) {
        next.delete(group.id);
      } else {
        next.add(group.id);
      }

      return next;
    });
  };

  const isGroupActive = (group: NavGroup) =>
    group.children.some((item) =>
      routeMatches(location.pathname, item.path),
    );

  const renderDirectLink = (item: NavItem) => {
    if (!canShowItem(item)) return null;

    const Icon = item.icon;
    const active = routeMatches(location.pathname, item.path);

    return (
      <NavLink
        key={item.path}
        to={item.path}
        end={item.path === "/"}
        title={sidebarCollapsed ? item.label : undefined}
        onClick={() => setMobileOpen(false)}
        className={`forma-workspace-link group flex min-h-11 cursor-pointer items-center rounded-xl border text-sm font-bold transition-all duration-200 ${
          sidebarCollapsed
            ? "justify-center px-0"
            : "gap-3 px-3.5"
        } ${
          active
            ? "relative border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] !text-[rgb(var(--btp-primary))] shadow-[0_12px_28px_rgb(var(--btp-primary-glow))] ring-1 ring-[rgb(var(--btp-primary-border))] before:absolute before:bottom-2 before:left-0 before:top-2 before:w-1 before:rounded-r-full before:bg-[rgb(var(--btp-primary))]"
            : "border-transparent text-[rgb(var(--btp-text-muted))] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
        }`}
      >
        <Icon
          size={sidebarCollapsed ? 18 : 17}
          strokeWidth={active ? 2.6 : 2.1}
          className={`shrink-0 transition-colors ${
            active
              ? "!text-[rgb(var(--btp-primary))]"
              : "text-[rgb(var(--btp-text-soft))] group-hover:text-[rgb(var(--btp-text))]"
          }`}
        />

        {!sidebarCollapsed && (
          <span
            className={`min-w-0 flex-1 truncate transition-colors ${
              active
                ? "!text-[rgb(var(--btp-primary))]"
                : "text-current"
            }`}
          >
            {item.label}
          </span>
        )}
      </NavLink>
    );
  };

  const renderGroup = (group: NavGroup) => {
    if (!canShowItem(group)) return null;

    const Icon = group.icon;
    const active = isGroupActive(group);
    const open = active || expandedGroups.has(group.id);
    const visibleChildren = group.children.filter(canShowItem);

    if (visibleChildren.length === 0) return null;

    return (
      <div key={group.id} className="space-y-1">
        <button
          type="button"
          title={sidebarCollapsed ? group.label : undefined}
          onClick={() => toggleGroup(group)}
          aria-expanded={open}
          className={`forma-workspace-link group flex min-h-11 w-full cursor-pointer items-center rounded-xl border text-sm font-bold transition-all duration-200 ${
            sidebarCollapsed
              ? "justify-center px-0"
              : "gap-3 px-3.5"
          } ${
            active
              ? "relative border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] !text-[rgb(var(--btp-primary))] shadow-[0_12px_28px_rgb(var(--btp-primary-glow))] ring-1 ring-[rgb(var(--btp-primary-border))] before:absolute before:bottom-2 before:left-0 before:top-2 before:w-1 before:rounded-r-full before:bg-[rgb(var(--btp-primary))]"
              : "border-transparent text-[rgb(var(--btp-text-muted))] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
          }`}
        >
          <Icon
            size={sidebarCollapsed ? 18 : 17}
            strokeWidth={active ? 2.6 : 2.1}
            className={`shrink-0 transition-colors ${
              active
                ? "!text-[rgb(var(--btp-primary))]"
                : "text-[rgb(var(--btp-text-soft))] group-hover:text-[rgb(var(--btp-text))]"
            }`}
          />

          {!sidebarCollapsed && (
            <>
              <span className="min-w-0 flex-1 truncate text-left text-current">
                {group.label}
              </span>

              <ChevronDown
                size={15}
                className={`shrink-0 transition-all duration-200 ${
                  active || open
                    ? "rotate-180 text-[rgb(var(--btp-primary))]"
                    : "text-[rgb(var(--btp-text-soft))]"
                }`}
              />
            </>
          )}
        </button>

        {!sidebarCollapsed && open && (
          <div className="ml-4 space-y-1 border-l border-[rgb(var(--btp-border))] pl-3">
            {visibleChildren.map((item) => {
              const ChildIcon = item.icon;

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `forma-workspace-link group flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-xs font-bold transition ${
                      isActive
                        ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary-soft))] !text-[rgb(var(--btp-primary))] shadow-[inset_3px_0_0_rgb(var(--btp-primary))]"
                        : "border-transparent text-[rgb(var(--btp-text-soft))] hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
                    }`
                  }
                >
                  <ChildIcon
                    size={14}
                    strokeWidth={routeMatches(location.pathname, item.path) ? 2.6 : 2.1}
                    className={`shrink-0 transition-colors ${
                      routeMatches(location.pathname, item.path)
                        ? "!text-[rgb(var(--btp-primary))]"
                        : "text-[rgb(var(--btp-text-soft))] group-hover:text-[rgb(var(--btp-text))]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Aurora Desk: the uploaded prototype's default presentation, backed strictly by existing routes.
  const auroraPrimary = [
    {path: "/", label: "Beranda", icon: LayoutDashboard},
    {path: "/pos", label: "Kasir", icon: ShoppingCart},
    {path: "/products", label: "Barang", icon: Package},
    {path: "/purchases", label: "Pembelian", icon: ReceiptText},
    {path: "/finance", label: "Keuangan", icon: WalletCards},
  ].filter(({path}) => navigation.some(entry => entry.type === "link"
    ? entry.item.path === path && canShowItem(entry.item)
    : canShowItem(entry.group) && entry.group.children.some(child => child.path === path && canShowItem(child))));
  const auroraMoreGroups = [
    {title: "Utama & Relasi", paths: ["/owner-daily-brief", "/sales", "/returnexchangehistory", "/customers"]},
    {title: "Barang & Beli", paths: ["/stock-policies", "/product-classifications", "/suppliers", "/supplier-returns", "/quarantine", "/stock-movements", "/stock-adjustments"]},
    {title: "Keuangan & Sistem", paths: ["/cash", "/payroll", "/customer-debts", "/supplier-debts", "/reports", "/periodic-sales", "/ai-recommendations", "/settings", "/users", "/health-check", "/activity-logs"]},
  ].map(group => ({ ...group, items: group.paths.flatMap(path => {
    const found = navigation.flatMap(entry => entry.type === "link" ? [entry.item] : canShowItem(entry.group) ? entry.group.children : [])
      .find(item => item.path === path && canShowItem(item));
    return found ? [found] : [];
  }) })).filter(group => group.items.length > 0);
  const auroraActive = auroraPrimary.find(item => routeMatches(location.pathname, item.path));
  const studioAllowedItems = navigation.flatMap(entry => entry.type === "link"
    ? [entry.item] : canShowItem(entry.group) ? entry.group.children : []).filter(canShowItem);
  const studioRailGroups = [
    { title: "Utama", paths: ["/", "/owner-daily-brief", "/pos", "/sales", "/returnexchangehistory"] },
    { title: "Barang & Beli", paths: ["/products", "/product-classifications", "/stock-policies", "/purchases", "/suppliers", "/supplier-returns", "/quarantine", "/stock-movements", "/stock-adjustments"] },
    { title: "Keuangan & Relasi", paths: ["/customer-debts", "/supplier-debts", "/finance", "/cash", "/customers"] },
    { title: "Tim & Sistem", paths: ["/payroll", "/reports", "/periodic-sales", "/ai-recommendations", "/settings", "/users", "/health-check", "/activity-logs"] },
  ].map(group => ({ ...group, items: group.paths.flatMap(path => studioAllowedItems.filter(item => item.path === path)) }))
   .filter(group => group.items.length > 0);
  const studioRailItems = ["/", "/owner-daily-brief", "/pos", "/sales", "/products", "/purchases", "/customer-debts", "/finance", "/customers", "/payroll", "/reports", "/settings"]
    .flatMap(path => studioAllowedItems.filter(item => item.path === path));
  const studioActivePath = studioAllowedItems.filter(item => routeMatches(location.pathname, item.path))
    .sort((a,b) => b.path.length - a.path.length)[0]?.path;
  // Tabs are route shortcuts, not multiple mounted pages or a separate copy of transaction state.
  // Filter every render against the authenticated user's currently available navigation.
  const studioVisibleTabs = studioTabs.filter(path => studioAllowedItems.some(item => item.path === path));
  const studioInitialTabs = auroraPrimary.map(item => item.path);
  useEffect(() => {
    setStudioTabs(previous => {
      const valid = previous.length ? previous.filter(path => studioAllowedItems.some(item => item.path === path)) : studioInitialTabs;
      return studioActivePath && !valid.includes(studioActivePath) ? [...valid, studioActivePath] : valid;
    });
  }, [studioActivePath, user?.role]);

  const auroraOpenWorkspace = () => {
    setSidebarCollapsed(false); setMobileOpen(true); setAuroraMoreOpen(false);
    setQuickAccessOpen(false); setNotificationOpen(false); setUserMenuOpen(false);
  };

  const jakartaNow = new Date(
    new Date().toLocaleString("en-US", {
      timeZone: "Asia/Jakarta",
    }),
  );

  const shouldShowCashCloseWarning =
    cashSessionStatus === "OPEN" &&
    (jakartaNow.getHours() > 19 ||
      (jakartaNow.getHours() === 19 &&
        jakartaNow.getMinutes() >= 50));

  return (
    <div data-studio-accent={studioPreferences.palette} data-concept={studioPreferences.concept} className={`live7-shell forma-app aurora-app flex h-screen overflow-hidden bg-[rgb(var(--btp-bg-soft))] text-[rgb(var(--btp-text))] ${focusNavigationEnabled ? 'bqf-navigation-active' : ''}`}>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Tutup menu"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 cursor-pointer bg-black/60 backdrop-blur-sm"
        />
      )}

      <aside aria-label="Panel workspace"
        className={`forma-workspace-drawer fixed inset-y-0 left-0 z-50 border-r border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-bg))] text-[rgb(var(--btp-text))] shadow-[16px_0_50px_rgba(0,0,0,0.18)] transition-all duration-300 ${
          mobileOpen ? "translate-x-0 visible" : "-translate-x-full invisible"
        } ${sidebarCollapsed ? "w-[84px]" : "w-[420px] max-w-[calc(100vw-24px)]"}`}
      >
        <div className="flex h-full flex-col">
          <div className="flex h-[74px] shrink-0 items-center overflow-visible border-b border-[rgb(var(--btp-border))] px-4 py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((current) => !current)}
              className={`relative flex h-[52px] w-full cursor-pointer items-center justify-center overflow-visible rounded-2xl transition hover:bg-[rgb(var(--btp-surface-2)/0.50)] ${
                sidebarCollapsed ? "px-1" : "px-9"
              }`}
              aria-label={sidebarCollapsed ? "Perbesar sidebar" : "Perkecil sidebar"}
              title={sidebarCollapsed ? systemName : undefined}
            >
              <span
                className={`flex min-w-0 items-center justify-center overflow-visible ${
                  sidebarCollapsed ? "w-full" : "w-full"
                }`}
              >
                <span
                  className={`relative block shrink-0 overflow-visible transition-[width,height,transform] duration-300 ${systemLogoFrameClass}`}
                >
                  {systemLogoLayers.map((logo) => (
                    <img
                      key={logo.key}
                      src={logo.url}
                      alt={logo.active ? systemName : ""}
                      aria-hidden={logo.active ? undefined : "true"}
                      className={`pointer-events-none absolute inset-0 h-full w-full object-contain object-center transition-opacity duration-500 ease-out [backface-visibility:hidden] [transform:translateZ(0)] ${
                        logo.active ? "opacity-100" : "opacity-0"
                      }`}
                      draggable={false}
                    />
                  ))}
                </span>
              </span>

              {!sidebarCollapsed ? (
                <ChevronLeft
                  size={17}
                  className="absolute right-3 shrink-0 text-[rgb(var(--btp-text-soft))]"
                />
              ) : null}
            </button>

            <button
              type="button"
              aria-label="Tutup menu"
              onClick={() => setMobileOpen(false)}
              className="ml-2 flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-[rgb(var(--btp-text-soft))] transition hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
            >
              <X size={18} />
            </button>
          </div>

          {!sidebarCollapsed && (
            <div className="forma-workspace-heading">
              <h2>Workspace</h2>
              <label className="forma-workspace-search">
                <Search size={18} aria-hidden="true" />
                <input value={workspaceQuery} onChange={(event) => setWorkspaceQuery(event.target.value)}
                  placeholder="Cari menu atau pekerjaan..." aria-label="Cari menu workspace" />
                {workspaceQuery && <button type="button" onClick={() => setWorkspaceQuery("")} aria-label="Hapus pencarian"><X size={16} /></button>}
              </label>
            </div>
          )}
          <nav aria-label="Menu workspace" className="forma-workspace-nav min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
            {workspaceQuery.trim() && !sidebarCollapsed ? (
              <div className="space-y-1.5">
                {workspaceResults.length === 0 ? <p className="forma-workspace-empty">Menu tidak ditemukan.</p> :
                  workspaceResults.map(({ item, group }) => (
                    <div key={item.path}>
                      {group && <p className="forma-workspace-context">{group}</p>}
                      {renderDirectLink(item)}
                    </div>
                  ))}
              </div>
            ) : focusNavigationEnabled ? (
              <FocusNavigation role={user?.role === 'OWNER' ? 'OWNER' : 'STAFF'}
                currentPath={location.pathname} collapsed={sidebarCollapsed} onNavigate={handleNavigate} />
            ) : (
              <div className="space-y-1.5">
                {navigation.map((entry) => entry.type === "link" ? renderDirectLink(entry.item) : renderGroup(entry.group))}
              </div>
            )}
          </nav>
          <div className="forma-workspace-preference">
            <button type="button" aria-pressed={focusNavigationEnabled}
              onClick={switchFocusNavigation} title="Ubah pengelompokan menu"
              className="forma-workspace-mode">
              <Sparkles size={15} /> {!sidebarCollapsed && <span>{focusNavigationEnabled ? 'Pengelompokan Focus' : 'Pengelompokan klasik'}</span>}
              {!sidebarCollapsed && <span className="forma-workspace-switch-label">Ubah</span>}
            </button>
          </div>

          <div className="shrink-0 border-t border-[rgb(var(--btp-border))] p-2.5">
            <button
              type="button"
              onClick={() => handleNavigate("/cash")}
              title={sidebarCollapsed ? "Kas Harian" : undefined}
              className={`flex min-h-11 w-full cursor-pointer items-center rounded-xl border transition ${
                sidebarCollapsed
                  ? "justify-center"
                  : "gap-3 px-3.5 text-left"
              } ${
                cashSessionStatus === "OPEN"
                  ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-300"
                  : "border-[rgb(var(--btp-border))] bg-white/[0.025] text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2)/0.50)]"
              }`}
            >
              <CircleDollarSign size={17} className="shrink-0" />

              {!sidebarCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-black">
                    Kas Harian
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold">
                    {cashSessionStatus === "OPEN"
                      ? "Sesi sedang berjalan"
                      : "Belum dibuka"}
                  </span>
                </span>
              )}

              {!sidebarCollapsed && (
                <span
                  className={`h-2 w-2 rounded-full ${
                    cashSessionStatus === "OPEN"
                      ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]"
                      : "bg-rose-400"
                  }`}
                />
              )}
            </button>
          </div>
        </div>
      </aside>

      {studioPreferences.concept === "ledger" && (
        <aside className="studio-ledger-rail" data-collapsed={studioRailCollapsed} aria-label="Navigasi Velvet Flow">
          <div className="studio-ledger-brand">
            {!studioRailCollapsed && <button type="button" className="aurora-identity" onClick={() => handleNavigate(user?.role === "OWNER" ? "/" : "/pos")}><span className="studio-ledger-mark">b</span><strong>{systemName}</strong></button>}
            <button type="button" className="studio-rail-toggle" onClick={() => setStudioRailCollapsed(value => !value)} aria-label={studioRailCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"} title={studioRailCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}>{studioRailCollapsed ? <ChevronRight size={17}/> : <ChevronLeft size={17}/>}</button>
          </div>
          <nav className="studio-ledger-nav">
            {studioRailGroups.map(group => <section key={group.title}>
              {!studioRailCollapsed && <h2>{group.title}</h2>}
              {group.items.map(item => { const Icon = item.icon; return <button key={item.path} type="button" className="studio-ledger-link" aria-label={item.label} title={item.label} aria-current={studioActivePath === item.path ? "page" : undefined} onClick={() => handleNavigate(item.path)}><Icon size={16}/>{!studioRailCollapsed && <span>{item.label}</span>}</button>; })}
            </section>)}
            <button type="button" className="studio-ledger-link" onClick={auroraOpenWorkspace} aria-label="Cari semua modul" title="Cari semua modul"><Search size={16}/>{!studioRailCollapsed && <span>Cari semua modul</span>}</button>
          </nav>
          <div className="studio-ledger-profile">
            <span className="studio-rail-avatar">{currentUserAvatarUrl ? <img src={currentUserAvatarUrl} alt=""/> : getInitials(currentUserName)}</span>
            {!studioRailCollapsed && <span><strong>{currentUserName}</strong><small>{currentUserRole}</small></span>}
          </div>
        </aside>
      )}
      {studioPreferences.concept === "monolith" && (
        <aside className="studio-mono-rail" aria-label="Navigasi Studio Mono">
          <button type="button" className="studio-mono-mark" onClick={() => handleNavigate(user?.role === "OWNER" ? "/" : "/pos")} aria-label="Bubiq">b</button>
          {studioRailItems.map(item => { const Icon = item.icon; return <button key={item.path} type="button" className="studio-mono-link" title={item.label} aria-label={item.label} aria-current={studioActivePath === item.path ? "page" : undefined} onClick={() => handleNavigate(item.path)}><Icon size={17}/></button>; })}
          <button type="button" className="studio-mono-link" onClick={auroraOpenWorkspace} title="Semua modul" aria-label="Semua modul"><Menu size={17}/></button>
          <div className="studio-mono-end">
            <button type="button" className="studio-mono-link" onClick={handleToggleAppearance} title="Ganti tema" aria-label="Ganti tema">{resolvedTheme === "dark" ? <Sun size={16}/> : <Moon size={16}/>}</button>
            <span className="studio-rail-avatar">{currentUserAvatarUrl ? <img src={currentUserAvatarUrl} alt=""/> : getInitials(currentUserName)}</span>
          </div>
        </aside>
      )}
      <div
        className="studio-main-column flex min-w-0 flex-1 flex-col overflow-hidden @container"
      >
        <header className="aurora-header">
          <div className="aurora-brand">
            <button type="button" className="aurora-mobile-menu aurora-icon" onClick={auroraOpenWorkspace} aria-label="Buka menu"><Menu size={19}/></button>
            <button type="button" className="aurora-identity" onClick={() => handleNavigate(user?.role === "OWNER" ? "/" : "/pos")}>
              <span className="aurora-brandmark" aria-hidden="true">b</span>
              <span className="aurora-brand-desktop">{systemName}</span>
              <span className="aurora-brand-compact">{currentPageTitle}</span>
            </button>
          </div>
          <div ref={auroraMoreRef} className="aurora-desktop-dock">
            <nav className="aurora-dock" aria-label="Navigasi utama">
              {auroraPrimary.map(({path, label, icon: Icon}) => (
                <button key={path} type="button" className="aurora-dock-item" aria-current={auroraActive?.path === path ? "page" : undefined} onClick={() => handleNavigate(path)}>
                  <Icon size={15}/><span>{label}</span>
                </button>
              ))}
              <button type="button" className="aurora-dock-item" aria-current={!auroraActive ? "page" : undefined} aria-expanded={auroraMoreOpen} onClick={() => {
                setAuroraMoreOpen(current => !current); setNotificationOpen(false); setUserMenuOpen(false); setQuickAccessOpen(false);
              }}>
                <Boxes size={15}/><span>Lainnya</span><ChevronDown size={14}/>
              </button>
            </nav>
            {auroraMoreOpen && <div className="aurora-more bubiq-card">
              {auroraMoreGroups.map(group => <section key={group.title} className="aurora-more-group">
                <h2>{group.title}</h2>
                {group.items.map(item => {
                  const Icon = item.icon;
                  return <button type="button" key={item.path} className="aurora-more-link" aria-current={routeMatches(location.pathname, item.path) ? "page" : undefined} onClick={() => handleNavigate(item.path)}>
                    <Icon size={16}/><span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span>
                  </button>;
                })}
              </section>)}
              <button className="aurora-all-modules" type="button" onClick={auroraOpenWorkspace}><Search size={15}/> Cari semua modul</button>
            </div>}
          </div>
          {studioPreferences.concept === "ledger" && <button type="button" className="studio-ledger-search" onClick={auroraOpenWorkspace}><Search size={15}/><span>Cari menu...</span><kbd>Ctrl K</kbd></button>}
          {studioPreferences.concept === "monolith" && <nav className="studio-mono-tabs" aria-label="Tab workspace">
            {studioVisibleTabs.map(path => {
              const item = studioAllowedItems.find(entry => entry.path === path);
              if (!item) return null;
              const active = studioActivePath === path;
              return <div key={path} className="studio-mono-tab" data-active={active}>
                <button type="button" onClick={() => handleNavigate(path)} aria-current={active ? "page" : undefined}>{item.label}</button>
                {!active && <button type="button" className="studio-close-tab" aria-label={`Tutup tab ${item.label}`} onClick={() => setStudioTabs(previous => previous.filter(tab => tab !== path))}><X size={13}/></button>}
              </div>;
            })}
            <button type="button" className="studio-mono-command" onClick={auroraOpenWorkspace} aria-label="Cari menu"><Search size={15}/><span>Ctrl K</span></button>
          </nav>}
          <div className="aurora-utilities flex items-center gap-1.5 sm:gap-2">
            <button type="button" className="aurora-icon aurora-search" onClick={auroraOpenWorkspace} aria-label="Cari menu (Ctrl+K)" title="Cari menu (Ctrl+K)"><Search size={17}/></button>
            {user?.role === "OWNER" && (
              <div className="aurora-quick-access relative z-40" ref={quickAccessRef}>
                <button
                  type="button"
                  aria-label="Quick Access"
                  onClick={() => {
                    setQuickAccessOpen((current) => !current);
                    setNotificationOpen(false);
                    setUserMenuOpen(false);

                    window.setTimeout(() => {
                      quickAccessInputRef.current?.focus();
                    }, 20);
                  }}
                  className={`flex h-9 cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-black transition ${
                    quickAccessOpen
                      ? "border-[rgb(var(--btp-primary-border))] bg-[rgb(var(--btp-primary))]/[0.12] btp-accent-text"
                      : "border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.42)] text-[rgb(var(--btp-text-muted))] hover:bg-[rgb(var(--btp-surface-2)/0.66)] hover:text-[rgb(var(--btp-text))]"
                  }`}
                >
                  <Zap size={15} />
                  <span className="hidden md:inline">Quick Access</span>
                  <ChevronDown
                    size={13}
                    className={`hidden transition-transform md:block ${
                      quickAccessOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {quickAccessOpen && (
                  <div className="absolute right-0 top-full z-50 mt-3 w-[340px] overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-bg))] shadow-[0_28px_90px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.05]">
                    <div className="border-b border-[rgb(var(--btp-border))] p-3">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--btp-text-soft))]" />
                        <input
                          ref={quickAccessInputRef}
                          value={quickAccessQuery}
                          onChange={(event) =>
                            setQuickAccessQuery(event.target.value)
                          }
                          placeholder="Cari menu..."
                          className="h-10 w-full rounded-xl border border-[rgb(var(--btp-border))] bg-white/[0.035] pl-9 pr-3 text-xs font-bold text-[rgb(var(--btp-text))] outline-none placeholder:text-[rgb(var(--btp-text-soft))] focus:border-blue-400/35"
                        />
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto p-2">
                      {visibleQuickAccessItems.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                          Menu tidak ditemukan.
                        </div>
                      ) : (
                        visibleQuickAccessItems.map((item) => {
                          const Icon = item.icon;

                          return (
                            <button
                              key={item.path}
                              type="button"
                              onClick={() => handleNavigate(item.path)}
                              className="group flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-[rgb(var(--btp-surface-2)/0.58)]"
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--btp-primary))]/[0.10] btp-accent-text transition group-hover:bg-[rgb(var(--btp-primary))]/[0.16]">
                                <Icon size={16} />
                              </span>

                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-black text-[rgb(var(--btp-text))]">
                                  {item.label}
                                </span>
                                <span className="mt-1 block truncate text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                                  {item.description}
                                </span>
                              </span>

                              <ChevronRight
                                size={14}
                                className="mt-2 text-slate-700 transition group-hover:translate-x-0.5 group-hover:text-[rgb(var(--btp-text-muted))]"
                              />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {user?.role === "OWNER" && <button type="button" className="aurora-icon aurora-settings" onClick={() => handleNavigate("/settings")} aria-label="Pengaturan"><Settings size={16}/></button>}
            <button
              type="button"
              aria-label="Ganti tema"
              onClick={handleToggleAppearance}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-transparent text-[rgb(var(--btp-text-soft))] transition hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
            >
              {resolvedTheme === "dark" ? (
                <Sun size={16} />
              ) : (
                <Moon size={16} />
              )}
            </button>

            <div className="relative z-40" ref={notificationRef}>
              <button
                type="button"
                aria-label={
                  attentionNotificationsCount > 0
                    ? `Notifikasi, ${attentionNotificationsCount} perlu perhatian`
                    : "Notifikasi"
                }
                onClick={() => {
                  setNotificationOpen((current) => !current);
                  setQuickAccessOpen(false);
                  setUserMenuOpen(false);
                }}
                className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-transparent text-[rgb(var(--btp-text-soft))] transition hover:border-[rgb(var(--btp-border))] hover:bg-[rgb(var(--btp-surface-2)/0.58)] hover:text-[rgb(var(--btp-text))]"
              >
                <Bell size={16} />

                {attentionNotificationsCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full border-2 border-[rgb(var(--btp-bg))] bg-rose-500 px-[3px] text-[7px] font-black leading-none text-white shadow-[0_0_0_1px_rgba(244,63,94,0.18),0_6px_14px_rgba(244,63,94,0.28)]">
                    {attentionNotificationsCount > 99
                      ? "99+"
                      : attentionNotificationsCount}
                  </span>
                )}
              </button>

              {notificationOpen && (
                <div className="absolute right-0 top-full z-50 mt-3 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-bg))] shadow-[0_28px_90px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.05]">
                  <div className="flex items-center justify-between border-b border-[rgb(var(--btp-border))] px-4 py-3.5">
                    <div>
                      <h3 className="text-sm font-black text-[rgb(var(--btp-text))]">
                        Notifikasi
                      </h3>
                      <p className="mt-0.5 text-[10px] font-semibold text-[rgb(var(--btp-text-soft))]">
                        Alert operasional toko
                      </p>
                    </div>

                    <span className="rounded-lg bg-[rgb(var(--btp-surface-2)/0.58)] px-2 py-1 text-[10px] font-black text-[rgb(var(--btp-text-soft))]">
                      {attentionNotificationsCount} penting · {visibleNotifications.length} total
                    </span>
                  </div>

                  <div className="max-h-[420px] overflow-y-auto p-2">
                    {user?.role === "OWNER" && <NotificationSmartActions onNavigate={handleNavigate} />}
                    {visibleNotifications.length === 0 ? (
                      <div className="rounded-xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-surface-2)/0.38)] p-7 text-center text-xs font-semibold text-[rgb(var(--btp-text-soft))]">
                        Tidak ada notifikasi yang memerlukan perhatian saat ini.
                      </div>
                    ) : (
                      groupedNotifications.map((group) => {
                        const expanded = expandedNotificationGroups.has(group.key);
                        const shown = expanded ? group.items : group.items.slice(0, 1);
                        return (
                          <div key={group.key} className="mb-2 rounded-xl border border-[rgb(var(--btp-border)/0.75)] p-1">
                            <button
                              type="button"
                              onClick={() => setExpandedNotificationGroups((previous) => {
                                const next = new Set(previous);
                                if (next.has(group.key)) next.delete(group.key); else next.add(group.key);
                                return next;
                              })}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-black text-[rgb(var(--btp-text))] hover:bg-[rgb(var(--btp-surface-2)/0.5)]"
                            >
                              <span>{group.label} ({group.items.length})</span>
                              <span className="text-[10px] text-[rgb(var(--btp-text-soft))]">
                                {group.items.length > 1 ? (expanded ? "Ringkas ▲" : "Lihat semua ▼") : ""}
                              </span>
                            </button>
                            {shown.map((notification) => (
                              <div key={`${notification.type}-${notification.reference_type}-${notification.reference_id}`}
                                className="group mb-1 flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-[rgb(var(--btp-surface-2)/0.55)]">
                                <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${
                                  notification.priority === "HIGH" ? "bg-rose-400" : notification.priority === "MEDIUM" ? "bg-amber-400" : "bg-[rgb(var(--btp-primary))]"
                                }`} />
                                <button type="button" className="min-w-0 flex-1 cursor-pointer text-left"
                                  onClick={() => handleNotificationClick(notification)}>
                                  <span className="block text-xs font-bold text-[rgb(var(--btp-text))]">{notification.title}</span>
                                  <span className="mt-1 block text-[10px] leading-5 text-[rgb(var(--btp-text-soft))]">{notification.message}</span>
                                  <span className="mt-1 block text-[10px] font-bold text-[rgb(var(--btp-primary))]">
                                    {notification.action_label || "Buka detail"} ›
                                  </span>
                                </button>
                                {notification.priority !== "HIGH" && !notification.type.startsWith("CASH_") && (
                                  <button type="button" title="Ingatkan lagi besok (hanya di perangkat ini)"
                                    onClick={() => handleSnoozeNotification(notification)}
                                    className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[10px] text-[rgb(var(--btp-text-soft))] hover:bg-[rgb(var(--btp-surface-2))]">
                                    Besok
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="border-t border-[rgb(var(--btp-border))] px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[rgb(var(--btp-text))]">
                        <input
                          type="checkbox"
                          checked={notificationSoundPreferences.enabled}
                          onChange={(event) => {
                            setNotificationSoundPreferences((previous) => ({
                              ...previous,
                              enabled: event.target.checked,
                            }));
                            setNotificationSoundMessage("");
                          }}
                          className="accent-[rgb(var(--btp-primary))]"
                        />
                        Suara notifikasi
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const volume = Math.max(20, notificationSoundPreferences.volume);
                          void playNotificationChime("HIGH", volume).then((ready) => {
                            setNotificationSoundMessage(
                              ready
                                ? "Tes diputar. Jika tidak terdengar, periksa Volume Mixer Windows."
                                : "Pemutaran diblokir. Periksa izin suara dan coba lagi.",
                            );
                          });
                        }}
                        className="cursor-pointer rounded-lg border border-[rgb(var(--btp-border))] px-2 py-1 text-[11px] font-semibold text-[rgb(var(--btp-text))] hover:bg-[rgb(var(--btp-surface-2))]"
                      >
                        Tes suara
                      </button>
                    </div>
                    <label className="mt-2 flex items-center gap-3 text-[11px] text-[rgb(var(--btp-text-soft))]">
                      <span>Volume {notificationSoundPreferences.volume}%</span>
                      <input
                        aria-label="Volume suara notifikasi"
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        value={notificationSoundPreferences.volume}
                        disabled={!notificationSoundPreferences.enabled}
                        onChange={(event) => {
                          setNotificationSoundPreferences((previous) => ({
                            ...previous,
                            volume: Number(event.target.value),
                          }));
                        }}
                        className="min-w-0 flex-1 cursor-pointer accent-[rgb(var(--btp-primary))]"
                      />
                    </label>
                    {notificationSoundMessage && (
                      <p role="status" className="mt-1.5 text-[10px] text-[rgb(var(--btp-text-soft))]">
                        {notificationSoundMessage}
                      </p>
                    )}
                    <p className="mt-1 text-[10px] text-[rgb(var(--btp-text-soft))]">
                      Nada untuk alert baru prioritas tinggi/sedang, setelah aplikasi diinteraksi.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="relative z-40 ml-1" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen((current) => !current);
                  setNotificationOpen(false);
                  setQuickAccessOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-xl border-l border-[rgb(var(--btp-border))] py-1 pl-3 pr-1 transition hover:bg-white/[0.035]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[rgb(var(--btp-primary))]/[0.16] text-xs font-black btp-accent-text ring-1 ring-blue-400/15">
                  {currentUserAvatarUrl ? (
                    <img
                      src={currentUserAvatarUrl}
                      alt={currentUserName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    getInitials(currentUserName)
                  )}
                </span>

                <span className="hidden min-w-0 text-left lg:block">
                  <span className="block max-w-28 truncate text-xs font-black text-[rgb(var(--btp-text))]">
                    {currentUserName}
                  </span>
                  <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-[0.12em] text-cyan-500">
                    {currentUserRole}
                  </span>
                </span>

                <ChevronDown
                  size={13}
                  className={`hidden text-[rgb(var(--btp-text-soft))] transition-transform lg:block ${
                    userMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-3 w-60 overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] bg-[rgb(var(--btp-bg))] shadow-[0_28px_90px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.05]">
                  <div className="border-b border-[rgb(var(--btp-border))] px-4 py-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[rgb(var(--btp-primary))]/[0.16] text-sm font-black btp-accent-text">
                        {currentUserAvatarUrl ? (
                          <img
                            src={currentUserAvatarUrl}
                            alt={currentUserName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          getInitials(currentUserName)
                        )}
                      </span>

                      <span className="min-w-0">
                        <span className="block truncate text-sm font-black text-[rgb(var(--btp-text))]">
                          {currentUserName}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-cyan-500">
                          {currentUserRole}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="p-2">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-xs font-black text-rose-300 transition hover:bg-rose-500/[0.10] hover:text-rose-200"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/[0.10]">
                        <LogOut size={15} />
                      </span>
                      Logout
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>



        {shouldShowCashCloseWarning && (
          <button
            type="button"
            onClick={() => handleNavigate("/cash")}
            className="mx-4 mt-3 flex shrink-0 cursor-pointer items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-4 py-3 text-left transition hover:bg-amber-500/[0.12] lg:mx-6"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/[0.12] text-amber-300">
                <AlertTriangle size={16} />
              </span>

              <span className="min-w-0">
                <span className="block truncate text-xs font-black text-amber-200">
                  Kas hari ini masih terbuka
                </span>
                <span className="btp-cash-warning-description mt-0.5 block truncate text-[10px] font-extrabold">
                  Periksa kas fisik dan tutup sesi sebelum meninggalkan toko.
                </span>
              </span>
            </span>

            <ChevronRight size={16} className="shrink-0 text-amber-300" />
          </button>
        )}

        <main
          className={`btp-main-content min-h-0 flex-1 ${
            isPosPage
              ? "overflow-hidden p-0"
              : "overflow-y-auto p-4 lg:p-6"
          }`}
        >
          <Outlet />
        </main>
        <nav className="live7-bottom-nav aurora-bottom-nav" aria-label="Navigasi bawah">
          {auroraPrimary.filter(item => ["/", "/pos", "/products"].includes(item.path)).map(({path, label, icon: Icon}) => (
            <button key={path} type="button" className="aurora-bottom-item" aria-current={auroraActive?.path === path ? "page" : undefined} onClick={() => handleNavigate(path)}>
              <Icon size={18}/><span>{label}</span>
            </button>
          ))}
          <button type="button" className="aurora-bottom-item" aria-expanded={mobileOpen}
            aria-current={!auroraActive || !["/", "/pos", "/products"].includes(auroraActive.path) ? "page" : undefined}
            onClick={auroraOpenWorkspace}><Menu size={18}/><span>Menu</span></button>
        </nav>
      </div>
    </div>
  );
}
