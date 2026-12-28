import "./studio-final.css";
import LiveSettingsShell from "../components/LiveSettingsShell";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ImagePlus,
  Edit3,
  MoreHorizontal,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  UserRoundCheck,
  UserRoundX,
  Users,
  X,
} from "lucide-react";

import api from "../api/api";
import { useToast } from "../components/ui/toast-context";
import { useConfirm } from "../components/ui/confirm-context";
import "./users-focus.css";

type UserRole = "OWNER" | "STAFF";

type User = {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  is_active?: boolean;
  avatar_url?: string | null;
  created_at?: string;
};

type ApiUser = {
  id: number;
  name?: string | null;
  username?: string | null;
  role?: UserRole | null;
  is_active?: boolean | null;
  avatar_url?: string | null;
  created_at?: string;
};

type UserFilter =
  | "ALL"
  | "ACTIVE"
  | "INACTIVE"
  | "OWNER"
  | "STAFF";

type SortValue =
  | "NAME_ASC"
  | "NEWEST"
  | "ROLE"
  | "STATUS";

type UserForm = {
  name: string;
  username: string;
  password: string;
  role: UserRole;
};

const USERS_PER_PAGE = 10;
const API_ORIGIN = "http://127.0.0.1:3131";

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

const FILTER_OPTIONS: {
  value: UserFilter;
  label: string;
}[] = [
  { value: "ALL", label: "Semua" },
  { value: "ACTIVE", label: "Aktif" },
  { value: "INACTIVE", label: "Nonaktif" },
  { value: "OWNER", label: "Owner" },
  { value: "STAFF", label: "Staff" },
];

const SORT_OPTIONS: {
  value: SortValue;
  label: string;
  note: string;
}[] = [
  {
    value: "NAME_ASC",
    label: "Nama A–Z",
    note: "Urutkan berdasarkan nama user",
  },
  {
    value: "NEWEST",
    label: "User Terbaru",
    note: "Akun terbaru ditampilkan dahulu",
  },
  {
    value: "ROLE",
    label: "Berdasarkan Role",
    note: "Owner ditampilkan sebelum staff",
  },
  {
    value: "STATUS",
    label: "Berdasarkan Status",
    note: "User aktif ditampilkan dahulu",
  },
];

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function formatDate(value?: string) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getInitials(value: string) {
  return (
    value
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "US"
  );
}

function UserAvatar({ user, size = "sm" }: { user: User; size?: "sm" | "md" }) {
  const avatarUrl = getAssetUrl(user.avatar_url);
  const sizeClass = size === "md" ? "h-12 w-12 text-sm" : "h-8 w-8 text-[10px]";

  return (
    <span
      className={`${sizeClass} flex shrink-0 items-center justify-center overflow-hidden rounded-xl font-black ring-1 ${
        user.role === "OWNER"
          ? "bg-cyan-500/[0.08] text-cyan-300 ring-cyan-400/15"
          : "bg-blue-500/[0.08] text-blue-300 ring-blue-400/15"
      }`}
    >
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={user.name}
          className="h-full w-full object-cover"
        />
      ) : (
        getInitials(user.name)
      )}
    </span>
  );
}

function UserPageSkeleton() {
  return (
    <main className="studio-final bqfo-users user-management-shell w-full max-w-none space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-white/[0.025]" />
      <div className="h-20 animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
      <div className="h-12 animate-pulse rounded-xl bg-white/[0.025]" />
      <div className="h-[420px] animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
    </main>
  );
}

/*
 * UserPage section redesign v1:
 * - Layout uses cleaner section/card grouping.
 * - Light mode surfaces are solid and smooth.
 * - Business logic unchanged.
 */

/*
 * UserPage role access readability fix v12:
 * - Role Akses label and role cards are readable in light/dark mode.
 *
 * UserPage solid modal fix v11:
 * - Add/Edit user modal is fully opaque and centered.
 * - Modal panel, body, header, footer are solid in light/dark mode.
 *
 * UserPage global modal dropdown opacity fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function UserPage() {
  const toast = useToast();
  const { confirm } = useConfirm();

  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const sortRef = useRef<HTMLDivElement | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");
  const [filter, setFilter] =
    useState<UserFilter>("ALL");
  const [sortValue, setSortValue] =
    useState<SortValue>("NAME_ASC");
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [openMenuId, setOpenMenuId] =
    useState<number | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] =
    useState<User | null>(null);
  const [form, setForm] = useState<UserForm>({
    name: "",
    username: "",
    password: "",
    role: "STAFF",
  });
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const avatarPreview = useMemo(() => {
    if (!avatarFile) return "";

    return URL.createObjectURL(avatarFile);
  }, [avatarFile]);

  useEffect(() => {
    if (!avatarPreview) return;

    return () => {
      URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const response = await api.get("/users");

      const rawData: ApiUser[] = Array.isArray(response.data)
        ? response.data
        : response.data.users ||
          response.data.data ||
          [];

      const normalizedUsers: User[] = rawData.map((item) => ({
        id: item.id,
        name: item.name || "-",
        username: item.username || "-",
        role: item.role || "STAFF",
        is_active: item.is_active !== false,
        avatar_url: item.avatar_url || null,
        created_at: item.created_at,
      }));

      setUsers(normalizedUsers);
    } catch (error) {
      console.error("Gagal mengambil user:", error);
      const message = getApiMessage(
        error,
        "Data user belum dapat dimuat.",
      );
      setLoadError(message);
      toast.error("Gagal mengambil user", message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchUsers();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchUsers]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;

      if (
        actionMenuRef.current &&
        !actionMenuRef.current.contains(target)
      ) {
        setOpenMenuId(null);
      }

      if (
        sortRef.current &&
        !sortRef.current.contains(target)
      ) {
        setSortOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      setOpenMenuId(null);
      setSortOpen(false);

      if (!saving) {
        setIsModalOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick,
      );
      document.removeEventListener(
        "keydown",
        handleEscape,
      );
    };
  }, [saving]);

  useEffect(() => {
    if (!isModalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isModalOpen]);

  const filteredUsers = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const result = users.filter((user) => {
      const matchesSearch = [
        user.name,
        user.username,
        user.role,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);

      if (!matchesSearch) return false;

      if (filter === "ACTIVE") {
        return user.is_active !== false;
      }

      if (filter === "INACTIVE") {
        return user.is_active === false;
      }

      if (filter === "OWNER") {
        return user.role === "OWNER";
      }

      if (filter === "STAFF") {
        return user.role === "STAFF";
      }

      return true;
    });

    return [...result].sort((a, b) => {
      if (sortValue === "NEWEST") {
        return (
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
        );
      }

      if (sortValue === "ROLE") {
        const roleOrder: Record<UserRole, number> = {
          OWNER: 1,
          STAFF: 2,
        };

        return roleOrder[a.role] - roleOrder[b.role];
      }

      if (sortValue === "STATUS") {
        return Number(b.is_active !== false) -
          Number(a.is_active !== false);
      }

      return a.name.localeCompare(b.name, "id");
    });
  }, [filter, search, sortValue, users]);

  const summary = useMemo(
    () => ({
      total: users.length,
      owner: users.filter(
        (user) => user.role === "OWNER",
      ).length,
      staff: users.filter(
        (user) => user.role === "STAFF",
      ).length,
      active: users.filter(
        (user) => user.is_active !== false,
      ).length,
    }),
    [users],
  );

  const totalPages = Math.max(
    1,
    Math.ceil(filteredUsers.length / USERS_PER_PAGE),
  );
  const safePage = Math.min(page, totalPages);

  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * USERS_PER_PAGE;
    return filteredUsers.slice(
      start,
      start + USERS_PER_PAGE,
    );
  }, [filteredUsers, safePage]);

  const activeSort =
    SORT_OPTIONS.find(
      (option) => option.value === sortValue,
    ) || SORT_OPTIONS[0];

  const openAddModal = () => {
    setEditingUser(null);
    setForm({
      name: "",
      username: "",
      password: "",
      role: "STAFF",
    });
    setAvatarFile(null);
    setOpenMenuId(null);
    setIsModalOpen(true);
  };

  const openEditModal = (user: User) => {
    setEditingUser(user);
    setForm({
      name: user.name,
      username: user.username,
      password: "",
      role: user.role,
    });
    setAvatarFile(null);
    setOpenMenuId(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;

    setIsModalOpen(false);
    setEditingUser(null);
    setAvatarFile(null);
  };

  const uploadUserAvatar = async (userId: number) => {
    if (!avatarFile) return;

    const payload = new FormData();
    payload.append("avatar", avatarFile);

    await api.post(`/users/${userId}/avatar`, payload, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  };

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      toast.warning(
        "Nama wajib diisi",
        "Masukkan nama user terlebih dahulu.",
      );
      return;
    }

    if (!form.username.trim()) {
      toast.warning(
        "Username wajib diisi",
        "Masukkan username login terlebih dahulu.",
      );
      return;
    }

    if (!editingUser && !form.password.trim()) {
      toast.warning(
        "Password wajib diisi",
        "Password wajib diisi untuk user baru.",
      );
      return;
    }

    try {
      setSaving(true);

      const payload = {
        name: form.name.trim(),
        username: form.username.trim(),
        role: form.role,
        ...(form.password.trim()
          ? { password: form.password }
          : {}),
      };

      let savedUserId = editingUser?.id || 0;

      if (editingUser) {
        const response = await api.put(
          `/users/${editingUser.id}`,
          payload,
        );

        savedUserId = response.data?.id || editingUser.id;

        toast.success(
          "User berhasil diperbarui",
          "Data user sudah tersimpan.",
        );
      } else {
        const response = await api.post("/users", payload);

        savedUserId = response.data?.id || 0;

        toast.success(
          "User berhasil ditambahkan",
          "User baru sudah dapat digunakan untuk login.",
        );
      }

      if (avatarFile && savedUserId) {
        await uploadUserAvatar(savedUserId);
      }

      setAvatarFile(null);
      setIsModalOpen(false);
      setEditingUser(null);
      window.dispatchEvent(new Event("btp-user-profile-updated"));
      await fetchUsers();
    } catch (error) {
      console.error("Gagal menyimpan user:", error);
      toast.error(
        "Gagal menyimpan user",
        getApiMessage(
          error,
          "Data user belum berhasil disimpan.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (user: User) => {
    const nextStatus = user.is_active === false;

    const confirmed = await confirm({
      title: nextStatus
        ? "Aktifkan User?"
        : "Nonaktifkan User?",
      message: nextStatus
        ? `User "${user.name}" akan dapat login kembali.`
        : `User "${user.name}" tidak akan dapat login, tetapi histori aktivitas tetap tersimpan.`,
      confirmText: nextStatus
        ? "Aktifkan"
        : "Nonaktifkan",
      cancelText: "Batal",
      variant: nextStatus ? "info" : "warning",
    });

    if (!confirmed) return;

    try {
      await api.patch(`/users/${user.id}/status`, {
        is_active: nextStatus,
      });

      toast.success(
        nextStatus
          ? "User berhasil diaktifkan"
          : "User berhasil dinonaktifkan",
        "Status user sudah diperbarui.",
      );

      setOpenMenuId(null);
      await fetchUsers();
    } catch (error) {
      toast.error(
        "Gagal mengubah status user",
        getApiMessage(
          error,
          "Status user belum berhasil diperbarui.",
        ),
      );
    }
  };

  const handleDelete = async (user: User) => {
    const confirmed = await confirm({
      title: "Hapus User Permanen?",
      message: `User "${user.name}" hanya dapat dihapus jika belum memiliki histori transaksi atau activity log.`,
      confirmText: "Hapus Permanen",
      cancelText: "Batal",
      variant: "danger",
    });

    if (!confirmed) return;

    try {
      await api.delete(`/users/${user.id}`);

      toast.success(
        "User berhasil dihapus",
        "Data user salah input sudah dihapus permanen.",
      );

      setOpenMenuId(null);
      await fetchUsers();
    } catch (error) {
      toast.error(
        "Gagal menghapus user",
        getApiMessage(
          error,
          "User tidak dapat dihapus.",
        ),
      );
    }
  };

  if (loading) {
    return <UserPageSkeleton />;
  }

  return (
    <main className="studio-final bqfo-users user-management-shell user-page-enter w-full max-w-none space-y-3">
      <LiveSettingsShell section="USERS">
      <style>{`
        @keyframes userPageEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes userDropdownEnter {
          from { opacity: 0; transform: translateY(-4px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes userModalEnter {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes userBackdropEnter {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .user-page-enter {
          animation: userPageEnter 220ms ease-out both;
        }

        .user-dropdown-enter {
          transform-origin: top;
          animation: userDropdownEnter 170ms ease-out both;
        }

        .user-modal-enter {
          animation: userModalEnter 210ms ease-out both;
        }

        .user-backdrop-enter {
          animation: userBackdropEnter 160ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .user-page-enter,
          .user-dropdown-enter,
          .user-modal-enter,
          .user-backdrop-enter {
            animation: none;
          }
        }
      `}</style>

      <header className="bqfo-users-hero flex flex-col gap-3 border-b border-white/[0.08] pb-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-slate-100">
            Manajemen User
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-slate-500">
            Kelola akun owner dan staff yang dapat mengakses sistem.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bqfo-users-primary bg-cyan-400 px-4 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:-translate-y-0.5 hover:bg-cyan-300 hover:shadow-[0_0_26px_rgba(34,211,238,0.14)]"
        >
          <UserPlus size={15} />
          Tambah User
        </button>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void fetchUsers()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="bqfo-users-summary user-redesign-summary btp-redesign-summary grid gap-3 rounded-2xl border p-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-r xl:border-b-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.035] text-slate-500 ring-1 ring-white/[0.07]">
            <Users size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Total User
            </p>
            <p className="number-display mt-1 text-base font-black text-slate-100">
              {summary.total}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Seluruh akun terdaftar
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-b-0 xl:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/[0.07] text-cyan-300 ring-1 ring-cyan-400/15">
            <ShieldCheck size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Owner
            </p>
            <p className="number-display mt-1 text-base font-black text-cyan-300">
              {summary.owner}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Akses penuh sistem
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-b-0 sm:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/[0.07] text-blue-300 ring-1 ring-blue-400/15">
            <UserCog size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Staff
            </p>
            <p className="number-display mt-1 text-base font-black text-blue-300">
              {summary.staff}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Akses operasional
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 px-3 py-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/[0.07] text-emerald-300 ring-1 ring-emerald-400/15">
            <UserRoundCheck size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              User Aktif
            </p>
            <p className="number-display mt-1 text-base font-black text-emerald-300">
              {summary.active}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Dapat login ke sistem
            </p>
          </div>
        </div>
      </section>

      <section className="bqfo-users-board user-redesign-data-board btp-redesign-section space-y-4 rounded-2xl border p-4">
        <div className="bqfo-users-filters flex gap-1 overflow-x-auto border-b border-white/[0.08]">
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.value;

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setFilter(option.value);
                  setPage(1);
                }}
                aria-pressed={active}
                className={`bqfo-users-filter relative shrink-0 cursor-pointer px-3 py-3 text-[11px] font-black transition ${
                  active
                    ? "bqfo-users-filter-active text-cyan-300"
                    : "text-slate-600 hover:text-slate-300"
                }`}
              >
                {option.label}

                <span
                  className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-cyan-400 transition ${
                    active
                      ? "scale-x-100 opacity-100"
                      : "scale-x-0 opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="bqfo-users-toolbar flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search
              size={15}
              className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-slate-600"
            />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, username, atau role..."
              className="btp-redesign-input h-10 w-full rounded-xl border pl-8 pr-9 text-xs font-bold outline-none transition"
            />

            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/[0.05] hover:text-slate-300"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <p className="text-[10px] font-semibold text-slate-600">
              {filteredUsers.length} user ditemukan
            </p>

            <div ref={sortRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setSortOpen((current) => !current)
                }
                className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[10px] font-black transition ${
                  sortOpen
                    ? "border-cyan-400/30 bg-cyan-400/[0.055] text-cyan-300"
                    : "border-white/[0.08] bg-white/[0.025] text-slate-400 hover:border-white/[0.13] hover:text-slate-200"
                }`}
              >
                {activeSort.label}
                <ChevronDown
                  size={13}
                  className={`transition-transform ${
                    sortOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {sortOpen && (
                <div className="bqfo-users-dropdown bqfo-users-sort-menu user-dropdown-enter absolute right-0 z-[120] mt-2 w-[280px] overflow-hidden rounded-2xl border border-white/[0.10] bg-[#070b12] p-1.5 shadow-[0_28px_80px_rgba(0,0,0,0.68)]">
                  {SORT_OPTIONS.map((option) => {
                    const active =
                      sortValue === option.value;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setSortValue(option.value);
                          setSortOpen(false);
                          setPage(1);
                        }}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                          active
                            ? "bg-cyan-400/[0.10]"
                            : "hover:bg-white/[0.05]"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-black ${
                              active
                                ? "text-cyan-300"
                                : "text-slate-300"
                            }`}
                          >
                            {option.label}
                          </span>
                          <span className="mt-1 block text-[9px] font-semibold text-slate-600">
                            {option.note}
                          </span>
                        </span>

                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            active
                              ? "bg-cyan-400 text-[rgb(var(--btp-primary-foreground))]"
                              : "text-transparent"
                          }`}
                        >
                          <Check size={13} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {paginatedUsers.length === 0 ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center border-y border-white/[0.07] px-6 text-center">
          <Users size={22} className="text-slate-600" />
          <p className="mt-4 text-sm font-black text-slate-300">
            User tidak ditemukan
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-600">
            Tidak ada user yang sesuai dengan pencarian dan filter.
          </p>
        </div>
      ) : (
        <>
          <div className="bqfo-users-table-wrap hidden border-y border-white/[0.08] lg:block">
            <table className="bqfo-users-table w-full table-fixed text-left">
              <colgroup>
                <col className="w-[31%]" />
                <col className="w-[25%]" />
                <col className="w-[15%]" />
                <col className="w-[15%]" />
                <col className="w-[9%]" />
                <col className="w-[5%]" />
              </colgroup>

              <thead className="sticky top-0 z-10 bg-[#090d14]/95 backdrop-blur">
                <tr className="border-b border-white/[0.08] text-[9px] font-black uppercase tracking-[0.10em] text-slate-600">
                  <th className="px-3 py-3">User</th>
                  <th className="px-3 py-3">Username</th>
                  <th className="px-3 py-3 text-center">Role</th>
                  <th className="px-3 py-3 text-center">Status</th>
                  <th className="px-3 py-3">Dibuat</th>
                  <th className="px-2 py-3 text-right">Aksi</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-white/[0.06]">
                {paginatedUsers.map((user) => (
                  <tr
                    key={user.id}
                    className="group transition hover:bg-white/[0.025]"
                  >
                    <td className="px-3 py-3">
                      <div className="flex min-w-0 items-center gap-3">
<UserAvatar user={user} />

                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-slate-200 group-hover:text-white">
                            {user.name}
                          </p>
                          <p className="mt-1 truncate text-[9px] font-semibold text-slate-700">
                            ID user #{user.id}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <p className="truncate text-xs font-black text-slate-400">
                        @{user.username}
                      </p>
                    </td>

                    <td className="px-3 py-3 text-center">
                      <span
                        className={`inline-flex rounded-lg px-2.5 py-1 text-[8px] font-black uppercase ${
                          user.role === "OWNER"
                            ? "bg-cyan-500/10 text-cyan-300"
                            : "bg-blue-500/10 text-blue-300"
                        }`}
                      >
                        {user.role}
                      </span>
                    </td>

                    <td className="px-3 py-3 text-center">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[8px] font-black uppercase ${
                          user.is_active === false
                            ? "bg-rose-500/10 text-rose-300"
                            : "bg-emerald-500/10 text-emerald-300"
                        }`}
                      >
                        {user.is_active === false ? (
                          <UserRoundX size={10} />
                        ) : (
                          <UserRoundCheck size={10} />
                        )}
                        {user.is_active === false
                          ? "Nonaktif"
                          : "Aktif"}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <p className="truncate text-[10px] font-bold text-slate-600">
                        {formatDate(user.created_at)}
                      </p>
                    </td>

                    <td
                      className="relative px-2 py-3 text-right"
                      onClick={(event) =>
                        event.stopPropagation()
                      }
                    >
                      <div
                        ref={
                          openMenuId === user.id
                            ? actionMenuRef
                            : null
                        }
                        className="relative inline-block"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((current) =>
                              current === user.id
                                ? null
                                : user.id,
                            )
                          }
                          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/[0.06] hover:text-slate-200"
                        >
                          <MoreHorizontal size={16} />
                        </button>

                        {openMenuId === user.id && (
                          <div className="bqfo-users-dropdown user-dropdown-enter absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-white/[0.10] bg-[#070b12] p-1.5 text-left shadow-[0_28px_80px_rgba(0,0,0,0.68)]">
                            <button
                              type="button"
                              onClick={() =>
                                openEditModal(user)
                              }
                              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-300 transition hover:bg-white/[0.05] hover:text-white"
                            >
                              <Edit3
                                size={14}
                                className="text-blue-400"
                              />
                              Edit User
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleActive(user)
                              }
                              className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                                user.is_active === false
                                  ? "text-emerald-300 hover:bg-emerald-500/10"
                                  : "text-amber-300 hover:bg-amber-500/10"
                              }`}
                            >
                              {user.is_active === false ? (
                                <UserRoundCheck size={14} />
                              ) : (
                                <UserRoundX size={14} />
                              )}
                              {user.is_active === false
                                ? "Aktifkan User"
                                : "Nonaktifkan User"}
                            </button>

                            <div className="my-1 h-px bg-white/[0.07]" />

                            <button
                              type="button"
                              onClick={() =>
                                void handleDelete(user)
                              }
                              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-300 transition hover:bg-rose-500/10"
                            >
                              <Trash2 size={14} />
                              Hapus Permanen
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bqfo-users-cards divide-y divide-white/[0.07] border-y border-white/[0.08] lg:hidden">
            {paginatedUsers.map((user) => (
              <article key={user.id} className="bqfo-users-card space-y-3 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
<UserAvatar user={user} />

                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-100">
                        {user.name}
                      </p>
                      <p className="mt-1 truncate text-[10px] font-semibold text-slate-600">
                        @{user.username}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-lg px-2 py-1 text-[8px] font-black uppercase ${
                      user.is_active === false
                        ? "bg-rose-500/10 text-rose-300"
                        : "bg-emerald-500/10 text-emerald-300"
                    }`}
                  >
                    {user.is_active === false
                      ? "Nonaktif"
                      : "Aktif"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 text-[9px] font-semibold">
                  <span
                    className={
                      user.role === "OWNER"
                        ? "text-cyan-300"
                        : "text-blue-300"
                    }
                  >
                    {user.role}
                  </span>
                  <span className="text-slate-700">
                    Dibuat {formatDate(user.created_at)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(user)}
                    className="min-h-9 cursor-pointer rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-[9px] font-black text-slate-300"
                  >
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleToggleActive(user)
                    }
                    className={`min-h-9 cursor-pointer rounded-xl px-3 text-[9px] font-black ${
                      user.is_active === false
                        ? "bg-emerald-500/10 text-emerald-300"
                        : "bg-amber-500/10 text-amber-300"
                    }`}
                  >
                    {user.is_active === false
                      ? "Aktifkan"
                      : "Nonaktifkan"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(user)}
                    className="min-h-9 cursor-pointer rounded-xl bg-rose-500/10 px-3 text-[9px] font-black text-rose-300"
                  >
                    Hapus
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {filteredUsers.length > 0 && (
        <footer className="bqfo-users-pagination flex flex-col gap-3 border-b border-white/[0.08] py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] font-semibold text-slate-600">
            Menampilkan {(safePage - 1) * USERS_PER_PAGE + 1}–
            {Math.min(
              safePage * USERS_PER_PAGE,
              filteredUsers.length,
            )}{" "}
            dari {filteredUsers.length} user
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.max(1, current - 1),
                )
              }
              disabled={safePage <= 1}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowLeft size={14} />
            </button>

            <span className="min-w-20 text-center text-[10px] font-black text-slate-400">
              {safePage} / {totalPages}
            </span>

            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.min(totalPages, current + 1),
                )
              }
              disabled={safePage >= totalPages}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      )}

      {isModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="studio-final-portal forma-dialog-backdrop live-admin-drawer user-modal-shell user-solid-modal-shell btp-modal-overlay fixed inset-0 z-[2147483000] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Tutup form user"
              onClick={closeModal}
              className="user-backdrop-enter absolute inset-0 cursor-default bg-slate-950/75 backdrop-blur-[4px]"
            />

            <div className="bqfo-users-modal user-solid-modal-panel user-modal-enter relative z-10 my-auto flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[rgb(var(--btp-border))] shadow-[0_32px_100px_rgba(0,0,0,0.55)]">
              <header className="user-modal-header flex shrink-0 items-start justify-between gap-3 border-b border-[rgb(var(--btp-border))] px-4 py-3">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.13em] text-cyan-400">
                    Access Control
                  </p>
                  <h2 className="mt-1.5 text-base font-black text-white">
                    {editingUser
                      ? "Edit User"
                      : "Tambah User"}
                  </h2>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500">
                    Atur akun login dan batas akses sistem.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </header>

              <div className="user-modal-body min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                <div className="bqfo-users-avatar-card mb-5 flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.018] p-4">
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-cyan-500/[0.08] text-lg font-black text-cyan-300 ring-1 ring-cyan-400/15">
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="Preview avatar"
                        className="h-full w-full object-cover"
                      />
                    ) : editingUser?.avatar_url ? (
                      <img
                        src={getAssetUrl(editingUser.avatar_url)}
                        alt={editingUser.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImagePlus size={24} />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-slate-100">
                      Foto Profil
                    </p>
                    <p className="mt-1 text-[10px] font-semibold leading-4 text-slate-600">
                      Foto ini akan tampil di header, dropdown user, dan daftar user. Format JPG, PNG, atau WEBP.
                    </p>

                    <label className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-[10px] font-black text-slate-300 transition hover:bg-white/[0.05]">
                      <Camera size={13} />
                      Pilih Foto
                      <input
                        type="file"
                        accept="image/jpeg,image/jpg,image/png,image/webp"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          setAvatarFile(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="bqfo-users-form grid gap-x-5 gap-y-5 md:grid-cols-2">
                  <label className="md:col-span-2">
                    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                      Nama User
                    </span>
                    <input
                      autoFocus
                      value={form.name}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      placeholder="Contoh: Staff Kasir 1"
                      className="bqfo-users-field h-12 w-full border-b border-white/[0.10] bg-transparent text-sm font-bold text-slate-200 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
                    />
                  </label>

                  <label>
                    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                      Username
                    </span>
                    <input
                      value={form.username}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          username: event.target.value,
                        }))
                      }
                      placeholder="Contoh: staff01"
                      className="bqfo-users-field h-12 w-full border-b border-white/[0.10] bg-transparent text-sm font-bold text-slate-200 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
                    />
                  </label>

                  <label>
                    <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                      Password
                    </span>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          password: event.target.value,
                        }))
                      }
                      placeholder={
                        editingUser
                          ? "Kosongkan jika tidak diubah"
                          : "Password user baru"
                      }
                      className="bqfo-users-field h-12 w-full border-b border-white/[0.10] bg-transparent text-sm font-bold text-slate-200 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
                    />
                    {editingUser && (
                      <span className="mt-2 block text-[9px] font-semibold text-slate-700">
                        Password tetap sama jika dikosongkan.
                      </span>
                    )}
                  </label>

                  <div className="md:col-span-2">
                    <span className="user-role-access-label mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-[rgb(var(--btp-text-muted))]">
                      Role Akses
                    </span>

                    <div className="bqfo-users-role-grid grid grid-cols-2 gap-2">
                      {(["STAFF", "OWNER"] as const).map(
                        (role) => {
                          const active = form.role === role;

                          return (
                            <button
                              key={role}
                              type="button"
                              onClick={() =>
                                setForm((current) => ({
                                  ...current,
                                  role,
                                }))
                              }
                              className={`user-role-card cursor-pointer rounded-xl border p-3.5 text-left transition ${
                                active
                                  ? "border-cyan-400/30 bg-cyan-400/[0.07]"
                                  : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]"
                              }`}
                            >
                              <span
                                className={`user-role-card-title text-xs font-black ${
                                  active
                                    ? "text-[rgb(var(--btp-primary))]"
                                    : "text-[rgb(var(--btp-text))]"
                                }`}
                              >
                                {role}
                              </span>
                              <span className="user-role-card-desc mt-1.5 block text-[9px] font-semibold leading-4 text-[rgb(var(--btp-text-muted))]">
                                {role === "OWNER"
                                  ? "Akses penuh ke seluruh fitur dan laporan."
                                  : "Akses operasional sesuai pembatasan staff."}
                              </span>
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <footer className="user-modal-footer flex shrink-0 flex-col-reverse gap-2 border-t border-[rgb(var(--btp-border))] p-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="min-h-10 cursor-pointer rounded-xl border border-white/[0.08] bg-white/[0.025] px-5 text-xs font-black text-slate-400 transition hover:bg-white/[0.055] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Batal
                </button>

                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={saving}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bqfo-users-primary bg-cyan-400 px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <UserPlus size={14} />
                  {saving
                    ? "Menyimpan..."
                    : editingUser
                    ? "Simpan Perubahan"
                    : "Simpan User"}
                </button>
              </footer>
            </div>
          </div>,
          document.body,
        )}
      </LiveSettingsShell>
    </main>
  );
}