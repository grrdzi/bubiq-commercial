// Tahap 7E: presentasi notif yang ringkas, tanpa mengubah status bisnis.
type NotificationIdentity = { type: string; reference_type: string; reference_id: number };
export type NotificationSnoozeMap = Record<string, number>;
const rootKey = (userId?: number | string | null) => `bubiq-notification-snooze-7e-${userId ?? "unknown"}`;
export const notificationSnoozeKey = (item: NotificationIdentity) =>
  `${item.type}:${item.reference_type}:${item.reference_id}`;

export function loadNotificationSnoozes(userId?: number | string | null): NotificationSnoozeMap {
  try {
    const raw = window.localStorage.getItem(rootKey(userId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) =>
      typeof value === "number" && Number.isFinite(value) && value > Date.now(),
    ));
  } catch { return {}; }
}
export function saveNotificationSnooze(
  userId: number | string | null | undefined,
  item: NotificationIdentity,
  hours = 24,
) {
  try {
    const current = loadNotificationSnoozes(userId);
    current[notificationSnoozeKey(item)] = Date.now() + Math.max(1, Math.min(24, hours)) * 3_600_000;
    window.localStorage.setItem(rootKey(userId), JSON.stringify(current));
  } catch { /* localStorage disabled: no persistence, no business data modified */ }
}

export function notificationGroup(type: string) {
  if (type.startsWith("CASH_")) return { key: "cash", label: "Kas & Selisih" };
  if (type.startsWith("CUSTOMER_DEBT")) return { key: "receivable", label: "Piutang Customer" };
  if (type.startsWith("SUPPLIER_DEBT")) return { key: "payable", label: "Hutang Supplier" };
  if (type.startsWith("SUPPLIER_RETURN")) return { key: "returns", label: "Retur Supplier" };
  if (type.startsWith("MARKUP_COMMISSION")) return { key: "commission", label: "Komisi Markup" };
  if (type.startsWith("STOCK_")) return { key: "stock", label: "Stok" };
  if (type.startsWith("STAFF_") || type.startsWith("SALE_VOID")) return { key: "activity", label: "Aktivitas Transaksi" };
  return { key: type, label: "Lainnya" };
}
