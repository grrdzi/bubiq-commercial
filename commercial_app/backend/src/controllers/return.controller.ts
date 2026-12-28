import { Request, Response } from "express";
import prisma from "../config/prisma";

export const getReturns = async (
  _req: Request,
  res: Response,
) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const returns = await prisma.returns.findMany({
      include: {
        sales: {
          include: {
            customers: true,
          },
        },

        return_items: {
          include: {
            sale_items: {
              include: {
                products: true,
                product_units: true,
              },
            },

            return_item_batches: true,
          },
        },
      },

      orderBy: {
        created_at: "desc",
      },
    });

    res.json(returns);
  } catch (error) {
    console.error("Failed to fetch returns:", error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch returns",
    });
  }
};

export const createReturn = async (
  _req: Request,
  res: Response,
) => {
  return res.status(410).json({
    message:
      "Endpoint retur lama sudah dinonaktifkan. Proses retur melalui halaman detail penjualan agar stok, refund, kas, finance, dan riwayat transaksi tetap sinkron.",
    code: "LEGACY_RETURN_ENDPOINT_DISABLED",
    replacement_endpoint: "POST /api/sales/:id/return",
  });
};
