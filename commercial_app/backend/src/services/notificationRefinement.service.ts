import prisma from "../config/prisma";
import { Prisma } from "@prisma/client";

// Tahap 7E Restart: owner-only, read-only notification refinement.
// Existing cash/stock notifications are preserved. This service does NOT
// change sales, payments, stock, cash, Prisma schema, or audit records.
export type NotificationPriority = "HIGH" | "MEDIUM" | "LOW";
export type NotificationItem = {
  type: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  reference_type: string;
  reference_id: number;
  action_path?: string;
  action_label?: string;
  created_at?: Date | string | null;
};

function formatRupiah(value: unknown) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Number(value || 0));
}

function getJakartaDayRange(date = new Date()) {
  const text = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
  return {
    start: new Date(`${text}T00:00:00.000+07:00`),
    end: new Date(`${text}T23:59:59.999+07:00`),
  };
}

function pushNotification(list: NotificationItem[], item: NotificationItem) {
  list.push(item);
}

// The original notification controller is left untouched except for an
// import and a one-line call at the API response boundary.
// Remove only legacy alert TYPES that this service recomputes accurately.
const REPLACED_TYPES = new Set([
  "CASH_DIFFERENCE",
  "CUSTOMER_DEBT_OVERDUE", "CUSTOMER_DEBT_DUE_TODAY", "CUSTOMER_DEBT_DUE_SOON", "CUSTOMER_DEBT_OVERDUE_MORE",
  "SUPPLIER_DEBT_OVERDUE", "SUPPLIER_DEBT_DUE_TODAY", "SUPPLIER_DEBT_DUE_SOON", "SUPPLIER_DEBT_OVERDUE_MORE",
  "SUPPLIER_RETURN_PENDING", "SUPPLIER_RETURN_FOLLOWUP",
  "MARKUP_COMMISSION_READY", "STAFF_SALE_CREATED", "STAFF_SALES_DAILY_SUMMARY",
  "SALE_VOIDED", "SALE_VOIDED_SUMMARY",
]);

export async function refineOwnerNotifications(original: NotificationItem[]): Promise<NotificationItem[]> {
  const now = new Date();
  const { start, end } = getJakartaDayRange(now);
  const notifications = original.filter(item => !REPLACED_TYPES.has(item.type));

  // Hotfix Tahap 7E-Kas: hitung hanya sesi CLOSED dengan selisih
  // yang sungguh BELUM diputuskan. Sebagian sesi historis masih PENDING
  // akibat endpoint recalculate lama yang menghapus status keputusan.
  // Bukti approval valid hanya bila nominal, arah, dan waktunya cocok.
  // Bila nilai selisih berubah, notifikasi tetap muncul untuk ditinjau.
  type UnreviewedCashRow = {
    id: number;
    difference: Prisma.Decimal | null;
    closed_at: Date | null;
    created_at: Date | null;
    pending_count: bigint;
  };
  const pendingCashRows = await prisma.$queryRaw<UnreviewedCashRow[]>(Prisma.sql`
    SELECT cs."id", cs."difference", cs."closed_at", cs."created_at",
           COUNT(*) OVER ()::bigint AS pending_count
    FROM "cash_sessions" cs
    WHERE cs."status" = 'CLOSED'
      AND cs."difference" IS NOT NULL
      AND cs."difference" <> 0
      AND (cs."difference_status" IS NULL OR cs."difference_status" = 'PENDING')
      AND NOT EXISTS (
        SELECT 1 FROM "cash_entries" ce
        WHERE ce."cash_session_id" = cs."id"
          AND ce."affect_cash" = FALSE
          AND ce."amount" = ABS(cs."difference")
          AND ce."created_at" >= COALESCE(cs."closed_at", cs."created_at")
          AND (
            (cs."difference" < 0 AND ce."category" = 'CASH_DIFFERENCE_LOSS')
            OR (cs."difference" > 0 AND ce."category" = 'CASH_DIFFERENCE_GAIN')
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM "activity_logs" al
        WHERE al."reference_type" = 'CASH_SESSION'
          AND al."reference_id" = cs."id"
          AND al."action" = 'IGNORE_CASH_DIFFERENCE'
          AND al."created_at" >= COALESCE(cs."closed_at", cs."created_at")
          AND substring(
            al."description" from
              '^Selisih kas (-?[0-9]+([.][0-9]+)?) diabaikan oleh owner$'
          )::numeric = cs."difference"
      )
    ORDER BY cs."closed_at" DESC NULLS LAST, cs."id" DESC
    LIMIT 1
  `);
  const latest = pendingCashRows[0];
  const pendingCashCount = latest ? Number(latest.pending_count) : 0;
  if (pendingCashCount > 0) {
    pushNotification(notifications, {
      type: "CASH_DIFFERENCE",
      title: `${pendingCashCount} Selisih Kas Belum Ditinjau`,
      message: `Periksa dan putuskan penyelesaian selisih kas.${latest ? ` Terbaru: Rp${formatRupiah(latest.difference)} (sesi #${latest.id}).` : ""}`,
      priority: "MEDIUM",
      reference_type: "CASH_SESSION",
      reference_id: latest?.id || 0,
      action_path: "/cash",
      action_label: "Periksa selisih kas",
      created_at: latest?.closed_at || latest?.created_at,
    });
  }

  // Tahap 7E: piutang/hutang ditampilkan terarah; beberapa invoice terlama
  // tetap dapat dibuka langsung, sisanya satu ringkasan. Transaksi lunas,
  // void dan pembelian dibatalkan tidak dihitung.
  const customerOpen: Prisma.salesWhereInput = {
    remaining_amount: { gt: 0 },
    payment_status: { notIn: ["PAID", "RETURNED", "VOID", "CANCELLED"] },
  };
  const supplierOpen: Prisma.purchasesWhereInput = {
    remaining_amount: { gt: 0 },
    payment_status: { notIn: ["PAID", "LUNAS", "CANCELLED", "VOID"] },
  };
  const dueSoonEnd = new Date(start.getTime() + 3 * 86_400_000); // hari ini + 2 hari
  const customerOverdueWhere: Prisma.salesWhereInput = {
    ...customerOpen, due_date: { lt: start },
  };
  const supplierOverdueWhere: Prisma.purchasesWhereInput = {
    ...supplierOpen, due_date: { lt: start },
  };
  const customerSoonWhere: Prisma.salesWhereInput = {
    ...customerOpen, due_date: { gte: start, lt: dueSoonEnd },
  };
  const supplierSoonWhere: Prisma.purchasesWhereInput = {
    ...supplierOpen, due_date: { gte: start, lt: dueSoonEnd },
  };
  const [customerOverdueCount, customerOverdue, customerSoonCount,
    supplierOverdueCount, supplierOverdue, supplierSoonCount] = await Promise.all([
    prisma.sales.count({ where: customerOverdueWhere }),
    prisma.sales.findMany({ where: customerOverdueWhere, orderBy: { due_date: "asc" }, take: 2 }),
    prisma.sales.count({ where: customerSoonWhere }),
    prisma.purchases.count({ where: supplierOverdueWhere }),
    prisma.purchases.findMany({ where: supplierOverdueWhere, include: { suppliers: true }, orderBy: { due_date: "asc" }, take: 2 }),
    prisma.purchases.count({ where: supplierSoonWhere }),
  ]);

  customerOverdue.forEach((sale) => {
    pushNotification(notifications, {
      type: "CUSTOMER_DEBT_OVERDUE",
      title: `Piutang Lewat Tempo · ${sale.customer_name || "Customer"}`,
      message: `${sale.invoice_number}: sisa Rp${formatRupiah(sale.remaining_amount)}. Periksa pembayaran sebelum menagih.`,
      priority: "HIGH", reference_type: "CUSTOMER_DEBT", reference_id: sale.id,
      action_path: `/sales/${sale.id}`, action_label: "Periksa invoice",
      created_at: sale.due_date,
    });
  });
  if (customerOverdueCount > customerOverdue.length) {
    pushNotification(notifications, {
      type: "CUSTOMER_DEBT_OVERDUE_MORE",
      title: `${customerOverdueCount - customerOverdue.length} Piutang Lewat Tempo Lainnya`,
      message: "Lihat daftar piutang untuk memprioritaskan penagihan. Invoice paling lama ditampilkan terpisah.",
      priority: "MEDIUM", reference_type: "CUSTOMER_DEBT", reference_id: 0,
      action_path: "/customer-debts", action_label: "Lihat daftar piutang",
    });
  }
  if (customerSoonCount > 0) {
    pushNotification(notifications, {
      type: "CUSTOMER_DEBT_DUE_SOON",
      title: `${customerSoonCount} Piutang Mendekati Jatuh Tempo`,
      message: "Jatuh tempo dalam 3 hari kalender (termasuk hari ini). Periksa daftar sebelum mengirim pengingat.",
      priority: "LOW", reference_type: "CUSTOMER_DEBT", reference_id: 0,
      action_path: "/customer-debts", action_label: "Tinjau piutang",
    });
  }

  supplierOverdue.forEach((purchase) => {
    pushNotification(notifications, {
      type: "SUPPLIER_DEBT_OVERDUE",
      title: `Hutang Supplier Lewat Tempo · ${purchase.suppliers?.supplier_name || "Supplier"}`,
      message: `Nota ${purchase.supplier_invoice || `#${purchase.id}`}: sisa Rp${formatRupiah(purchase.remaining_amount)}. Periksa pembayaran.`,
      priority: "HIGH", reference_type: "SUPPLIER_DEBT", reference_id: purchase.id,
      action_path: `/purchases/${purchase.id}`, action_label: "Buka pembelian",
      created_at: purchase.due_date,
    });
  });
  if (supplierOverdueCount > supplierOverdue.length) {
    pushNotification(notifications, {
      type: "SUPPLIER_DEBT_OVERDUE_MORE",
      title: `${supplierOverdueCount - supplierOverdue.length} Hutang Supplier Lewat Tempo Lainnya`,
      message: "Tinjau daftar hutang supplier. Nota paling lama ditampilkan terpisah.",
      priority: "MEDIUM", reference_type: "SUPPLIER_DEBT", reference_id: 0,
      action_path: "/supplier-debts", action_label: "Lihat hutang supplier",
    });
  }
  if (supplierSoonCount > 0) {
    pushNotification(notifications, {
      type: "SUPPLIER_DEBT_DUE_SOON",
      title: `${supplierSoonCount} Hutang Supplier Segera Jatuh Tempo`,
      message: "Jatuh tempo dalam 3 hari kalender. Periksa jadwal pembayaran.",
      priority: "LOW", reference_type: "SUPPLIER_DEBT", reference_id: 0,
      action_path: "/supplier-debts", action_label: "Periksa jadwal pembayaran",
    });
  }

  // Retur yang baru dibuat tidak dianggap terlambat. Evaluasi setelah 3 hari;
  // umur >= 7 hari menjadi prioritas sedang, tetap hanya SATU ringkasan.
  const followupCutoff = new Date(now.getTime() - 3 * 86_400_000);
  const oldReturnWhere: Prisma.supplier_returnsWhereInput = {
    status: "PENDING", created_at: { lt: followupCutoff },
  };
  const [pendingReturnCount, oldestReturn] = await Promise.all([
    prisma.supplier_returns.count({ where: oldReturnWhere }),
    prisma.supplier_returns.findFirst({ where: oldReturnWhere, orderBy: { created_at: "asc" } }),
  ]);
  if (pendingReturnCount > 0 && oldestReturn) {
    const overdueWeek = !!oldestReturn.created_at &&
      oldestReturn.created_at.getTime() <= now.getTime() - 7 * 86_400_000;
    pushNotification(notifications, {
      type: "SUPPLIER_RETURN_FOLLOWUP",
      title: `${pendingReturnCount} Retur Supplier Perlu Follow-up`,
      message: `Retur tertua #${oldestReturn.id} masih PENDING lebih dari 3 hari. Periksa perkembangan retur.`,
      priority: overdueWeek ? "MEDIUM" : "LOW",
      reference_type: "SUPPLIER_RETURN", reference_id: oldestReturn.id,
      action_path: `/supplier-returns/${oldestReturn.id}`,
      action_label: "Lihat retur tertua",
      created_at: oldestReturn.created_at,
    });
  }

  // Aktivitas rutin Staff bukan alarm: satu ringkasan LOW per hari.
  const staffSaleWhere: Prisma.salesWhereInput = {
    created_at: { gte: start, lte: end },
    users: { role: "STAFF" },
    payment_status: { notIn: ["VOID", "CANCELLED"] },
  };
  const [staffSaleCount, latestStaffSale] = await Promise.all([
    prisma.sales.count({ where: staffSaleWhere }),
    prisma.sales.findFirst({
      where: staffSaleWhere, orderBy: { created_at: "desc" },
      include: { users: { select: { name: true } } },
    }),
  ]);
  if (staffSaleCount > 0 && latestStaffSale) {
    pushNotification(notifications, {
      type: "STAFF_SALES_DAILY_SUMMARY",
      title: `${staffSaleCount} Transaksi Staff Hari Ini`,
      message: `Terbaru: ${latestStaffSale.invoice_number}, oleh ${latestStaffSale.users?.name || "Staff"}.`,
      priority: "LOW", reference_type: "SALE", reference_id: latestStaffSale.id,
      action_path: `/sales/${latestStaffSale.id}`, action_label: "Buka transaksi terbaru",
      created_at: latestStaffSale.created_at,
    });
  }

  // Void lebih relevan sebagai aktivitas audit, cukup satu ringkasan.
  const voidWhere: Prisma.salesWhereInput = { cancelled_at: { gte: start, lte: end } };
  const [voidCount, latestVoid] = await Promise.all([
    prisma.sales.count({ where: voidWhere }),
    prisma.sales.findFirst({ where: voidWhere, orderBy: { cancelled_at: "desc" } }),
  ]);
  if (voidCount > 0 && latestVoid) {
    pushNotification(notifications, {
      type: "SALE_VOIDED_SUMMARY",
      title: `${voidCount} Invoice Dibatalkan Hari Ini`,
      message: `Terbaru: ${latestVoid.invoice_number}. Alasan: ${latestVoid.cancel_reason || "Belum ada alasan"}.`,
      priority: "MEDIUM", reference_type: "SALE", reference_id: latestVoid.id,
      action_path: `/sales/${latestVoid.id}`, action_label: "Tinjau pembatalan",
      created_at: latestVoid.cancelled_at,
    });
  }

  const order: Record<NotificationPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return notifications.sort((a,b) => {
    const p = order[a.priority] - order[b.priority];
    if (p !== 0) return p;
    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return bTime - aTime;
  }).slice(0,20);
}
