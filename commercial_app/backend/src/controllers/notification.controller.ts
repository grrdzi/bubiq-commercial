import { Request, Response } from "express";

import prisma from "../config/prisma";
import { refineOwnerNotifications } from "../services/notificationRefinement.service";
import { Prisma } from "@prisma/client";
import { getAutoRoutineEvidence } from "../services/stockPolicyAuto.service";

type AuthRequest = Request & {
  user?: {
    id?: number;
    role?: string;
    username?: string;
  };
};

type NotificationPriority = "HIGH" | "MEDIUM" | "LOW";

type NotificationItem = {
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
  const numberValue = Number(value || 0);

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(numberValue);
}

function getJakartaDateText(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getJakartaDayRange(date = new Date()) {
  const dateText = getJakartaDateText(date);

  return {
    start: new Date(`${dateText}T00:00:00.000+07:00`),
    end: new Date(`${dateText}T23:59:59.999+07:00`),
  };
}

function getJakartaHourMinute(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(
    parts.find((part) => part.type === "minute")?.value || 0,
  );

  return {
    hour,
    minute,
  };
}

function pushNotification(
  notifications: NotificationItem[],
  item: NotificationItem,
) {
  notifications.push(item);
}

async function buildOwnerNotifications() {
  const notifications: NotificationItem[] = [];
  const now = new Date();
  const { start, end } = getJakartaDayRange(now);
  const { hour, minute } = getJakartaHourMinute(now);

  const todayCashSession = await prisma.cash_sessions.findFirst({
    where: {
      session_date: {
        gte: start,
        lte: end,
      },
    },
    orderBy: {
      id: "desc",
    },
  });

  if (!todayCashSession) {
    pushNotification(notifications, {
      type: "CASH_NOT_OPENED",
      title: "Kas Harian Belum Dibuka",
      message:
        "Buka sesi kas sebelum transaksi CASH dimulai agar kas laci tercatat rapi.",
      priority: "HIGH",
      reference_type: "CASH_SESSION",
      reference_id: 0,
      action_path: "/cash",
      created_at: now,
    });
  }

  if (
    todayCashSession?.status === "OPEN" &&
    (hour > 19 || (hour === 19 && minute >= 50))
  ) {
    pushNotification(notifications, {
      type: "CASH_NOT_CLOSED",
      title: "Kas Harian Belum Ditutup",
      message:
        "Sesi kas hari ini masih terbuka. Periksa kas fisik dan tutup sesi sebelum toko selesai.",
      priority: "HIGH",
      reference_type: "CASH_SESSION",
      reference_id: todayCashSession.id,
      action_path: "/cash",
      created_at: now,
    });
  }

  const cashDifferences = await prisma.cash_sessions.findMany({
    where: {
      status: "CLOSED",
      difference: {
        not: 0,
      },
      OR: [
        {
          difference_status: null,
        },
        {
          difference_status: {
            notIn: ["RESOLVED", "APPROVED"],
          },
        },
      ],
    },
    orderBy: {
      closed_at: "desc",
    },
    take: 3,
  });

  cashDifferences.forEach((session) => {
    pushNotification(notifications, {
      type: "CASH_DIFFERENCE",
      title: "Selisih Kas Terdeteksi",
      message: `Sesi kas memiliki selisih Rp${formatRupiah(
        session.difference,
      )}. Perlu dicek dan diberi catatan penyelesaian.`,
      priority: "HIGH",
      reference_type: "CASH_SESSION",
      reference_id: session.id,
      action_path: "/cash",
      created_at: session.closed_at || session.created_at,
    });
  });

  // Tahap 7D: tanpa konfigurasi manual, pola jual rutin dipantau otomatis.
  // Override Owner pada product_stock_policies SELALU menang atas analisis.
  // Notifikasi stok tetap satu ringkasan LOW (tanpa suara).
  const automatic = await getAutoRoutineEvidence();
  const automaticIds = [...automatic.keys()];
  const autoMatch = automaticIds.length
    ? Prisma.sql`p."id" IN (${Prisma.join(automaticIds)})` : Prisma.sql`FALSE`;
  type StockAlert = {
    id: number; name: string; stock: Prisma.Decimal | null;
    base_unit: string; total_count: bigint; empty_count: bigint;
  };
  const stockAlerts = await prisma.$queryRaw<StockAlert[]>(Prisma.sql`
    SELECT p."id", p."name", p."stock", p."base_unit",
           COUNT(*) OVER ()::bigint AS total_count,
           SUM(CASE WHEN COALESCE(p."stock",0) <= 0 THEN 1 ELSE 0 END) OVER ()::bigint AS empty_count
    FROM "products" p
    LEFT JOIN "product_stock_policies" sp ON sp."product_id" = p."id"
    WHERE p."is_active" = TRUE AND p."track_stock" = TRUE AND p."item_type" = 'STOCK'
      AND ((sp."policy" = 'ROUTINE' AND sp."alert_enabled" = TRUE)
        OR (sp."product_id" IS NULL AND ${autoMatch}))
      AND COALESCE(p."stock",0) <= GREATEST(COALESCE(sp."min_alert_stock",p."min_stock",0),0)
    ORDER BY p."name" ASC, p."id" ASC LIMIT 3`);
  if (stockAlerts.length > 0) {
    const total = Number(stockAlerts[0].total_count);
    const empty = Number(stockAlerts[0].empty_count);
    const examples = stockAlerts.map((p) => p.name).join(", ");
    pushNotification(notifications, {
      type: "STOCK_RESTOCK_SUMMARY",
      title: `${total} Produk Rutin Perlu Dicek`,
      message: `${empty} habis, ${total - empty} menipis. Contoh: ${examples}. (Deteksi otomatis + kebijakan Owner)`,
      priority: "LOW",
      reference_type: "STOCK_POLICY",
      reference_id: 0,
      action_path: "/stock-policies?filter=alert",
      action_label: "Lihat produk yang perlu dicek",
      created_at: now,
    });
  }

  const overdueCustomerDebts = await prisma.sales.findMany({
    where: {
      remaining_amount: {
        gt: 0,
      },
      due_date: {
        lt: start,
      },
      payment_status: {
        notIn: ["PAID", "RETURNED", "VOID", "CANCELLED"],
      },
    },
    orderBy: {
      due_date: "asc",
    },
    take: 5,
  });

  overdueCustomerDebts.forEach((sale) => {
    pushNotification(notifications, {
      type: "CUSTOMER_DEBT_OVERDUE",
      title: `Piutang lewat tempo · ${sale.customer_name || "Customer"}`,
      message: `${sale.invoice_number}: sisa Rp${formatRupiah(sale.remaining_amount)}. Buka invoice untuk menagih atau memeriksa pembayaran.`,
      priority: "HIGH",
      reference_type: "CUSTOMER_DEBT",
      reference_id: sale.id,
      action_path: `/sales/${sale.id}`,
      action_label: "Buka invoice",
      created_at: sale.due_date,
    });
  });

  const dueTodayCustomerDebts = await prisma.sales.findMany({
    where: {
      remaining_amount: {
        gt: 0,
      },
      due_date: {
        gte: start,
        lte: end,
      },
      payment_status: {
        notIn: ["PAID", "RETURNED", "VOID", "CANCELLED"],
      },
    },
    orderBy: {
      due_date: "asc",
    },
    take: 5,
  });

  dueTodayCustomerDebts.forEach((sale) => {
    pushNotification(notifications, {
      type: "CUSTOMER_DEBT_DUE_TODAY",
      title: `Piutang jatuh tempo · ${sale.customer_name || "Customer"}`,
      message: `${sale.invoice_number}: sisa Rp${formatRupiah(sale.remaining_amount)}. Periksa invoice sebelum menghubungi customer.`,
      priority: "MEDIUM",
      reference_type: "CUSTOMER_DEBT",
      reference_id: sale.id,
      action_path: `/sales/${sale.id}`,
      action_label: "Buka invoice",
      created_at: sale.due_date,
    });
  });

  const overdueSupplierDebts = await prisma.purchases.findMany({
    where: {
      remaining_amount: {
        gt: 0,
      },
      due_date: {
        lt: start,
      },
      payment_status: {
        notIn: ["PAID", "LUNAS", "CANCELLED", "VOID"],
      },
    },
    include: {
      suppliers: true,
    },
    orderBy: {
      due_date: "asc",
    },
    take: 5,
  });

  overdueSupplierDebts.forEach((purchase) => {
    pushNotification(notifications, {
      type: "SUPPLIER_DEBT_OVERDUE",
      title: `Hutang supplier lewat tempo · ${purchase.suppliers?.supplier_name || "Supplier"}`,
      message: `Nota ${purchase.supplier_invoice || `#${purchase.id}`}: sisa Rp${formatRupiah(purchase.remaining_amount)}. Buka pembelian untuk memeriksa pembayaran.`,
      priority: "HIGH",
      reference_type: "SUPPLIER_DEBT",
      reference_id: purchase.id,
      action_path: `/purchases/${purchase.id}`,
      action_label: "Buka pembelian",
      created_at: purchase.due_date,
    });
  });

  const dueTodaySupplierDebts = await prisma.purchases.findMany({
    where: {
      remaining_amount: {
        gt: 0,
      },
      due_date: {
        gte: start,
        lte: end,
      },
      payment_status: {
        notIn: ["PAID", "LUNAS", "CANCELLED", "VOID"],
      },
    },
    orderBy: {
      due_date: "asc",
    },
    take: 5,
  });

  dueTodaySupplierDebts.forEach((purchase) => {
    pushNotification(notifications, {
      type: "SUPPLIER_DEBT_DUE_TODAY",
      title: "Hutang supplier jatuh tempo",
      message: `Nota ${purchase.supplier_invoice || `#${purchase.id}`}: sisa Rp${formatRupiah(purchase.remaining_amount)}.`,
      priority: "MEDIUM",
      reference_type: "SUPPLIER_DEBT",
      reference_id: purchase.id,
      action_path: `/purchases/${purchase.id}`,
      action_label: "Buka pembelian",
      created_at: purchase.due_date,
    });
  });

  const pendingSupplierReturns = await prisma.supplier_returns.findMany({
    where: {
      status: "PENDING",
    },
    orderBy: {
      created_at: "desc",
    },
    take: 5,
  });

  pendingSupplierReturns.forEach((retur) => {
    pushNotification(notifications, {
      type: "SUPPLIER_RETURN_PENDING",
      title: "Retur supplier belum selesai",
      message: `Retur #${retur.id} masih pending. Buka untuk follow-up penyelesaiannya.`,
      priority: "MEDIUM",
      reference_type: "SUPPLIER_RETURN",
      reference_id: retur.id,
      action_path: `/supplier-returns/${retur.id}`,
      action_label: "Buka retur",
      created_at: retur.created_at,
    });
  });

  const latestStaffSales = await prisma.sales.findMany({
    where: {
      created_at: {
        gte: start,
        lte: end,
      },
      users: {
        role: "STAFF",
      },
      payment_status: {
        notIn: ["VOID", "CANCELLED"],
      },
    },
    include: {
      users: true,
    },
    orderBy: {
      created_at: "desc",
    },
    take: 5,
  });

  latestStaffSales.forEach((sale) => {
    pushNotification(notifications, {
      type: "STAFF_SALE_CREATED",
      title: "Transaksi Baru oleh Staff",
      message: `${sale.invoice_number} - Rp${formatRupiah(
        sale.grand_total,
      )} oleh ${sale.users?.name || "Staff"}.`,
      priority: "MEDIUM",
      reference_type: "SALE",
      reference_id: sale.id,
      action_path: `/sales/${sale.id}`,
      created_at: sale.created_at,
    });
  });

  const voidedSales = await prisma.sales.findMany({
    where: {
      cancelled_at: {
        gte: start,
        lte: end,
      },
    },
    include: {
      users: true,
    },
    orderBy: {
      cancelled_at: "desc",
    },
    take: 5,
  });

  voidedSales.forEach((sale) => {
    pushNotification(notifications, {
      type: "SALE_VOIDED",
      title: "Invoice Divoid",
      message: `${sale.invoice_number} dibatalkan. Alasan: ${
        sale.cancel_reason || "Tidak ada alasan"
      }.`,
      priority: "HIGH",
      reference_type: "SALE",
      reference_id: sale.id,
      action_path: `/sales/${sale.id}`,
      created_at: sale.cancelled_at,
    });
  });

  return notifications
    .sort((a, b) => {
      const priorityOrder: Record<NotificationPriority, number> = {
        HIGH: 0,
        MEDIUM: 1,
        LOW: 2,
      };

      const priorityDiff =
        priorityOrder[a.priority] - priorityOrder[b.priority];

      if (priorityDiff !== 0) return priorityDiff;

      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;

      return dateB - dateA;
    })
    .slice(0, 20);
}

async function buildStaffNotifications() {
  const notifications: NotificationItem[] = [];
  const now = new Date();
  const { start, end } = getJakartaDayRange(now);

  const todayCashSession = await prisma.cash_sessions.findFirst({
    where: {
      session_date: {
        gte: start,
        lte: end,
      },
    },
    orderBy: {
      id: "desc",
    },
  });

  if (!todayCashSession) {
    pushNotification(notifications, {
      type: "CASH_NOT_OPENED",
      title: "Kas Harian Belum Dibuka",
      message:
        "Kas harian belum dibuka. Hubungi owner sebelum transaksi CASH dimulai.",
      priority: "HIGH",
      reference_type: "CASH_SESSION",
      reference_id: 0,
      action_path: "/pos",
      created_at: now,
    });
  }

  return notifications;
}

export const getNotifications = async (req: AuthRequest, res: Response) => {
  try {
    const role = req.user?.role || "";

    const notifications =
      role === "OWNER"
        ? await buildOwnerNotifications()
        : await buildStaffNotifications();

    res.json({
      notifications: role === "OWNER" ? await refineOwnerNotifications(notifications) : notifications,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch notifications",
    });
  }
};
