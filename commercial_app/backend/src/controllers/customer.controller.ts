import { Request, Response } from "express";
import prisma from "../config/prisma";

const POSTED_THR_STATUSES = ["EARNED", "REVERSED"];

export const getCustomers = async (
  req: Request,
  res: Response,
) => {
  try {
    // Staff hanya diizinkan melihat direktori customer, bukan keuangan/THR.
    // Query pendek juga menghindari memuat seluruh histori penjualan untuk Staff.
    if ((req as any).user?.role !== "OWNER") {
      const staffCustomers = await prisma.customers.findMany({
        select: {
          id: true,
          customer_name: true,
          phone: true,
          address: true,
          notes: true,
          is_active: true,
          created_at: true,
        },
        orderBy: { created_at: "desc" },
      });
      return res.json(staffCustomers);
    }
    const [customers, debtSales, allSales, postedThr, pendingThr] =
      await Promise.all([
        prisma.customers.findMany({
          orderBy: {
            created_at: "desc",
          },
        }),
        prisma.sales.findMany({
          where: {
            remaining_amount: {
              gt: 0,
            },
            payment_status: {
              in: ["DEBT", "PARTIAL"],
            },
          },
        }),
        prisma.sales.findMany(),
        prisma.customer_thr_transactions.groupBy({
          by: ["customer_id"],
          where: {
            status: {
              in: POSTED_THR_STATUSES,
            },
          },
          _sum: {
            amount: true,
            qty: true,
          },
        }),
        prisma.customer_thr_transactions.groupBy({
          by: ["customer_id"],
          where: {
            status: "PENDING",
          },
          _sum: {
            amount: true,
            qty: true,
          },
        }),
      ]);

    const postedThrMap = new Map(
      postedThr.map((item) => [
        item.customer_id,
        {
          amount: Math.max(Number(item._sum.amount || 0), 0),
          qty: Math.max(Number(item._sum.qty || 0), 0),
        },
      ]),
    );

    const pendingThrMap = new Map(
      pendingThr.map((item) => [
        item.customer_id,
        {
          amount: Math.max(Number(item._sum.amount || 0), 0),
          qty: Math.max(Number(item._sum.qty || 0), 0),
        },
      ]),
    );

    const mappedCustomers = customers.map((customer) => {
      const relatedDebtSales = debtSales.filter((sale) => {
        if (sale.customer_id) {
          return sale.customer_id === customer.id;
        }

        return (
          (sale.customer_name || "").toLowerCase().trim() ===
          customer.customer_name.toLowerCase().trim()
        );
      });

      const relatedSales = allSales.filter((sale) => {
        if (sale.customer_id) {
          return sale.customer_id === customer.id;
        }

        return (
          (sale.customer_name || "").toLowerCase().trim() ===
          customer.customer_name.toLowerCase().trim()
        );
      });

      const totalTransaction = relatedSales.reduce(
        (sum, sale) => sum + Number(sale.grand_total || 0),
        0,
      );

      const totalDebt = relatedDebtSales.reduce(
        (sum, sale) => sum + Number(sale.remaining_amount || 0),
        0,
      );

      const thr = postedThrMap.get(customer.id) || {
        amount: 0,
        qty: 0,
      };
      const pending = pendingThrMap.get(customer.id) || {
        amount: 0,
        qty: 0,
      };

      return {
        id: customer.id,
        customer_name: customer.customer_name,
        phone: customer.phone,
        address: customer.address,
        notes: customer.notes,
        is_active: customer.is_active,
        created_at: customer.created_at,
        totalDebt,
        unpaidInvoices: relatedDebtSales.length,
        totalTransaction,
        thrBalance: thr.amount,
        thrEligibleQty: thr.qty,
        thrPending: pending.amount,
        thrPendingQty: pending.qty,
      };
    });

    return res.json(mappedCustomers);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to fetch customers",
    });
  }
};

export const getCustomerDetail = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    if ((req as any).user?.role !== "OWNER") {
      const customer = await prisma.customers.findUnique({
        where: { id },
        select: {
          id: true,
          customer_name: true,
          phone: true,
          address: true,
          notes: true,
          is_active: true,
          created_at: true,
        },
      });
      return customer
        ? res.json(customer)
        : res.status(404).json({ message: "Customer not found" });
    }

    const customer = await prisma.customers.findUnique({
      where: {
        id,
      },
      include: {
        sales: {
          orderBy: {
            created_at: "desc",
          },
        },
        customer_thr_transactions: {
          where: {
            status: {
              not: "CANCELLED",
            },
          },
          orderBy: [
            {
              earned_at: "desc",
            },
            {
              created_at: "desc",
            },
          ],
          include: {
            sales: true,
          },
        },
      },
    });

    if (!customer) {
      return res.status(404).json({
        message: "Customer not found",
      });
    }

    const postedTransactions = customer.customer_thr_transactions.filter(
      (item) => POSTED_THR_STATUSES.includes(item.status),
    );
    const pendingTransactions = customer.customer_thr_transactions.filter(
      (item) => item.status === "PENDING",
    );
    const reversedTransactions = customer.customer_thr_transactions.filter(
      (item) => item.status === "REVERSED",
    );

    const balanceAmount = Math.max(
      postedTransactions.reduce(
        (sum, item) => sum + Number(item.amount || 0),
        0,
      ),
      0,
    );
    const balanceQty = Math.max(
      postedTransactions.reduce(
        (sum, item) => sum + Number(item.qty || 0),
        0,
      ),
      0,
    );

    return res.json({
      ...customer,
      thr_summary: {
        balance_amount: balanceAmount,
        balance_qty: balanceQty,
        pending_amount: pendingTransactions.reduce(
          (sum, item) => sum + Number(item.amount || 0),
          0,
        ),
        pending_qty: pendingTransactions.reduce(
          (sum, item) => sum + Number(item.qty || 0),
          0,
        ),
        reversed_amount: Math.abs(
          reversedTransactions.reduce(
            (sum, item) => sum + Number(item.amount || 0),
            0,
          ),
        ),
        reversed_qty: Math.abs(
          reversedTransactions.reduce(
            (sum, item) => sum + Number(item.qty || 0),
            0,
          ),
        ),
      },
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to fetch customer detail",
    });
  }
};

export const createCustomer = async (
  req: Request,
  res: Response,
) => {
  try {
    const customerName = String(req.body?.customer_name || "").trim();
    const phone = String(req.body?.phone || "").trim() || null;
    const address = String(req.body?.address || "").trim() || null;
    const notes = String(req.body?.notes || "").trim() || null;

    if (!customerName) {
      return res.status(400).json({
        message: "Nama customer wajib diisi",
      });
    }

    const existingCustomer = await prisma.customers.findFirst({
      where: {
        customer_name: {
          equals: customerName,
          mode: "insensitive",
        },
      },
    });

    if (existingCustomer) {
      return res.status(400).json({
        message: "Nama customer sudah terdaftar",
      });
    }

    const customer = await prisma.customers.create({
      data: {
        customer_name: customerName,
        phone,
        address,
        notes,
      },
    });

    return res.status(201).json(customer);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to create customer",
    });
  }
};

export const updateCustomer = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { customer_name, phone, address, notes, is_active } = req.body;

    const existingCustomer = await prisma.customers.findFirst({
      where: {
        customer_name: {
          equals: customer_name,
          mode: "insensitive",
        },
        NOT: {
          id,
        },
      },
    });

    if (existingCustomer) {
      return res.status(400).json({
        message: "Nama customer sudah terdaftar",
      });
    }

    const customer = await prisma.customers.update({
      where: {
        id,
      },
      data: {
        customer_name,
        phone,
        address,
        notes,
        is_active,
      },
    });

    return res.json(customer);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to update customer",
    });
  }
};

export const deactivateCustomer = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    const customer = await prisma.customers.update({
      where: {
        id,
      },
      data: {
        is_active: false,
      },
    });

    return res.json(customer);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to deactivate customer",
    });
  }
};

export const updateCustomerStatus = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { is_active } = req.body;

    if (is_active === false) {
      const activeDebt = await prisma.sales.findFirst({
        where: {
          customer_id: id,
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            in: ["DEBT", "PARTIAL"],
          },
        },
      });

      if (activeDebt) {
        return res.status(400).json({
          message:
            "Customer tidak bisa dinonaktifkan karena masih memiliki piutang aktif",
        });
      }
    }

    const customer = await prisma.customers.update({
      where: { id },
      data: {
        is_active: Boolean(is_active),
      },
    });

    return res.json(customer);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to update customer status",
    });
  }
};

export const deleteCustomer = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    const usedInSale = await prisma.sales.findFirst({
      where: {
        customer_id: id,
      },
    });

    if (usedInSale) {
      return res.status(400).json({
        message:
          "Customer tidak bisa dihapus karena sudah pernah digunakan di transaksi. Gunakan Nonaktifkan.",
      });
    }

    await prisma.customers.delete({
      where: {
        id,
      },
    });

    return res.json({
      message: "Customer berhasil dihapus permanen",
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to delete customer",
    });
  }
};
