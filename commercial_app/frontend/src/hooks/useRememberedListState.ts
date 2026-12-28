import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useAuthStore } from "../store/authStore";

/**
 * Menyimpan filter navigasi list selama tab aplikasi terbuka.
 * Simpan hanya filter UI (BUKAN data transaksi, token, atau HPP).
 * Efek hanya menulis ke sessionStorage; tidak melakukan setState dalam useEffect.
 */
// TTL dihitung saat meninggalkan halaman daftar, bukan selama halaman digunakan.
// Nilai default dikembalikan pada kunjungan pertama setelah 5 menit ditinggalkan.
const LIST_FILTER_TTL_MS = 5 * 60 * 1000;

export function useRememberedListState<T>(
  field: string,
  initialValue: T,
  deserialize?: (storedValue: unknown) => T,
): [T, Dispatch<SetStateAction<T>>] {
  // Pisahkan filter antar Owner/Staff; jangan simpan data transaksi di storage.
  const userId = useAuthStore((state) => state.user?.id ?? "guest");
  const keyPrefix = `bubiq:list-filters:v1:user-${userId}:`;
  const group = field.split(":", 1)[0];
  const storageKey = `${keyPrefix}${field}`;
  const groupPrefix = `${keyPrefix}${group}:`;
  const leftAtKey = `${keyPrefix}__left_at__:${group}`;

  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initialValue;
    try {
      const storage = window.sessionStorage;
      const departedAtRaw = storage.getItem(leftAtKey);
      if (departedAtRaw !== null) {
        const departedAt = Number(departedAtRaw);
        const elapsed = Date.now() - departedAt;
        const expired = !Number.isFinite(departedAt) || elapsed < 0 || elapsed >= LIST_FILTER_TTL_MS;
        if (expired) {
          // Hanya hapus filter halaman terkait, bukan penyimpanan transaksi atau auth.
          for (let index = storage.length - 1; index >= 0; index -= 1) {
            const key = storage.key(index);
            if (key?.startsWith(groupPrefix)) storage.removeItem(key);
          }
          storage.removeItem(leftAtKey);
        }
      }

      const raw = storage.getItem(storageKey);
      if (raw === null) return initialValue;
      const parsed: unknown = JSON.parse(raw);
      if (deserialize) return deserialize(parsed);
      if (typeof parsed !== typeof initialValue || parsed === null) return initialValue;
      return parsed as T;
    } catch {
      return initialValue;
    }
  });

  // Tandai waktu meninggalkan halaman hanya saat komponen dilepas.
  // Ketika halaman aktif, timer kedaluwarsa tidak berjalan.
  useEffect(() => {
    try { window.sessionStorage.removeItem(leftAtKey); } catch { /* storage disabled */ }
    return () => {
      try { window.sessionStorage.setItem(leftAtKey, String(Date.now())); }
      catch { /* storage disabled */ }
    };
  }, [leftAtKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // Storage penuh/diblokir tidak boleh menghalangi transaksi.
    }
  }, [storageKey, value]);

  return [value, setValue];
}

export function deserializeSalesDateRange(value: unknown): [Date | null, Date | null] {
  if (!Array.isArray(value) || value.length !== 2) return [null, null];
  const toDate = (v: unknown): Date | null => {
    if (typeof v !== "string") return null;
    const date = new Date(v);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  return [toDate(value[0]), toDate(value[1])];
}
