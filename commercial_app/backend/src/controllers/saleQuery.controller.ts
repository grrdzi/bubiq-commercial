import { Request, Response } from "express";
import { sanitizeResponseByRole } from "../services/responseSecurity.service";
import prisma from "../config/prisma";
import { calculateSaleFinancialSummary } from "../services/saleFinancial.service";
import { getJakartaTodayRange } from "../services/saleTime.service";

export const getPrintServices = async (
  _req: Request,
  res: Response,
) => {
  try {
    const services = await prisma.print_services.findMany({
      where: { is_active: true },
      orderBy: [
        { sort_order: "asc" },
        { name: "asc" },
      ],
    });

    return res.json({
      services: services.map((service) => ({
        id: service.id,
        code: service.code,
        name: service.name,
        default_price: Number(service.default_price || 0),
      })),
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Gagal mengambil katalog jasa nota",
    });
  }
};

export const getCustomerProductPriceHistory = async (
  req: Request,
  res: Response,
) => {
  try {
    const customerId = Number(req.query.customer_id || 0);
    const productId = Number(req.query.product_id || 0);
    const limit = Math.min(Math.max(Number(req.query.limit || 5), 1), 10);

    if (!customerId || !productId) {
      return res.status(400).json({
        message: "customer_id dan product_id wajib diisi",
      });
    }

    const items = await prisma.sale_items.findMany({
      where: {
        product_id: productId,
        item_role: {
          not: "COMPONENT",
        },
        sales: {
          customer_id: customerId,
          cancelled_at: null,
          payment_status: {
            notIn: ["VOID", "CANCELLED"],
          },
        },
      },
      include: {
        product_units: true,
        sales: {
          select: {
            id: true,
            invoice_number: true,
            created_at: true,
          },
        },
      },
      orderBy: {
        sales: {
          created_at: "desc",
        },
      },
      take: limit,
    });

    return res.json({
      history: items.map((item) => ({
        id: item.id,
        sale_id: item.sale_id,
        invoice_number: item.sales?.invoice_number || "-",
        date: item.sales?.created_at || null,
        qty: Number(item.qty || 0),
        unit_name: item.product_units?.unit_name || "",
        unit_price: Number(item.unit_price || 0),
        discount: Number(item.discount || 0),
        total_price: Number(item.total_price || 0),
      })),
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Gagal mengambil riwayat harga customer",
    });
  }
};

export const getLatestPrintableSale = async (
  req: Request,
  res: Response,
) => {
  try {
    const user = (req as any).user;
    const { startDate, endDate } = getJakartaTodayRange();

    const sale = await prisma.sales.findFirst({
      where: {
        cancelled_at: null,
        payment_status: {
          notIn: ["VOID", "CANCELLED"],
        },
        ...(user?.role === "OWNER"
          ? {}
          : {
              user_id: user?.id,
              created_at: {
                gte: startDate,
                lt: endDate,
              },
            }),
      },
      orderBy: {
        created_at: "desc",
      },
      include: {
        users: true,
        customers: true,
        customer_payments: {
          orderBy: {
            payment_date: "desc",
          },
        },
        sale_items: {
          include: {
            products: true,
            product_units: true,
            sale_item_batches: true,
          },
        },
        sale_print_items: {
          where: { is_active: true },
          orderBy: {
            sort_order: "asc",
          },
        },
      },
    });

    if (!sale) {
      return res.status(404).json({
        message: "Nota terakhir tidak ditemukan",
      });
    }

    return res.json(sanitizeResponseByRole({ sale }, user?.role));
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Gagal mengambil nota terakhir",
    });
  }
};

export const validateSaleStock = async (
  req: Request,
  res: Response,
) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (items.length === 0) {
      return res.status(400).json({
        message: "Item transaksi wajib diisi",
      });
    }

    const requirements = new Map<number, number>();

    for (const rawItem of items) {
      const productId = Number(rawItem.product_id || 0);
      const qty = Number(rawItem.qty || 0);

      if (!productId || qty <= 0) {
        return res.status(400).json({
          message: "Item transaksi tidak valid",
        });
      }

      const product = await prisma.products.findUnique({
        where: { id: productId },
        include: {
          product_units: true,
        },
      });

      if (!product || product.is_active === false) {
        return res.status(400).json({
          message: "Produk tidak ditemukan atau sudah nonaktif",
        });
      }

      const unit = product.product_units.find(
        (productUnit) =>
          String(productUnit.unit_name || "").toUpperCase() ===
          String(rawItem.unit_name || "").toUpperCase() &&
          productUnit.is_sellable !== false,
      );

      if (!unit) {
        return res.status(400).json({
          message: `Satuan ${String(rawItem.unit_name || "")} untuk ${product.name} tidak dapat dijual`,
        });
      }

      const convertedQty = qty * Number(unit.conversion_qty || 1);
      requirements.set(product.id, Number(requirements.get(product.id) || 0) + convertedQty);

      if (rawItem.include_component && rawItem.product_component_id) {
        const relation = await prisma.product_components.findFirst({
          where: {
            id: Number(rawItem.product_component_id),
            parent_product_id: product.id,
            is_active: true,
          },
          include: {
            component_product: true,
          },
        });

        if (!relation || !relation.component_product) {
          return res.status(400).json({
            message: `Konfigurasi control box untuk ${product.name} tidak ditemukan`,
          });
        }

        const componentQty = qty * Number(relation.quantity || 1);
        requirements.set(
          relation.component_product_id,
          Number(requirements.get(relation.component_product_id) || 0) + componentQty,
        );
      }
    }

    const warnings: Array<{
      product_id: number;
      product_name: string;
      required: number;
      available: number;
    }> = [];

    for (const [productId, required] of requirements.entries()) {
      const product = await prisma.products.findUnique({
        where: { id: productId },
      });

      const available = Number(product?.stock || 0);

      if (!product || available < required) {
        warnings.push({
          product_id: productId,
          product_name: product?.name || "Produk",
          required,
          available,
        });
      }
    }

    if (warnings.length > 0) {
      const firstWarning = warnings[0];

      return res.status(400).json({
        message: `${firstWarning.product_name} stok tidak cukup. Butuh ${firstWarning.required}, tersedia ${firstWarning.available}.`,
        warnings,
      });
    }

    return res.json({ ok: true, warnings: [] });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal validasi stok transaksi",
    });
  }
};

export const getSales = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const { startDate, endDate } = getJakartaTodayRange();

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const sales = await prisma.sales.findMany({
      where:
        user?.role === "OWNER"
          ? {}
          : {
              user_id: user?.id,
              created_at: {
                gte: startDate,
                lt: endDate,
              },
            },

      orderBy: {
        created_at: "desc",
      },

      include: {
        users: true,
        customers: true,

        returns: {
          include: {
            return_items: true,
          },
        },

        exchange_transactions: {
          include: {
            exchange_return_items: {
              include: {
                exchange_return_item_batches: true,
                sale_items: {
                  include: {
                    sale_item_batches: true,
                  },
                },
              },
            },
            exchange_new_items: {
              include: {
                exchange_new_item_batches: true,
              },
            },
          },
        },

        customer_payments: {
          orderBy: {
            payment_date: "desc",
          },
        },

        sale_items: {
          include: {
            products: true,
            product_units: true,
            sale_item_batches: true,
            return_items: {
              include: {
                return_item_batches: true,
              },
            },
          },
        },
        sale_print_items: {
          where: { is_active: true },
          orderBy: {
            sort_order: "asc",
          },
        },
      },
    });

    const mappedSales = sales.map((sale) => {
      const financial =
        calculateSaleFinancialSummary(sale);

      const finalPaymentStatus =
        financial.remainingDebt > 0
          ? financial.totalPaid > 0
            ? "PARTIAL"
            : "DEBT"
          : sale.payment_status;

      return {
        ...sale,
        financial_summary: financial,
        final_total: financial.finalRevenue,
        final_paid_amount: financial.totalPaid,
        final_remaining_amount: financial.remainingDebt,
        final_gross_profit: financial.grossProfit,
        final_payment_status: finalPaymentStatus,
      };
    });

    res.json(sanitizeResponseByRole(mappedSales, user?.role));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch sales",
    });
  }
};

export const getSaleDetail = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);

    const sale = await prisma.sales.findUnique({
      where: {
        id,
      },
      include: {
        users: true,
        customers: true,

        customer_payments: {
          orderBy: {
            payment_date: 'desc',
          },
        },

        customer_thr_transactions: {
          orderBy: {
            created_at: 'asc',
          },
          include: {
            customers: {
              select: {
                id: true,
                customer_name: true,
                phone: true,
              },
            },
          },
        },

        sale_debt_adjustments: {
          orderBy: {
            created_at: "desc",
          },
          include: {
            users: true,
            sale_debt_adjustment_items: {
              include: {
                products: true,
                product_units: true,
                sale_items: {
                  include: {
                    products: true,
                    product_units: true,
                  },
                },
              },
            },
          },
        },

        sale_items: {
          include: {
            products: true,
            product_units: true,
            sale_item_batches: true,
            return_items: {
              include: {
                return_item_batches: true,
              },
            },
          },
        },

        sale_print_items: {
          where: { is_active: true },
          orderBy: {
            sort_order: "asc",
          },
        },

        returns: {
          include: {
            return_items: true,
          },
        },

        exchange_transactions: {
          orderBy: {
            created_at: "desc",
          },
          include: {
            exchange_return_items: {
              include: {
                products: true,
                sale_items: {
                  include: {
                    sale_item_batches: true,
                    product_units: true,
                  },
                },
                exchange_return_item_batches: true,
              },
            },
            exchange_new_items: {
              include: {
                products: true,
                product_units: true,
                exchange_new_item_batches: true,
              },
            },
          },
        },
      },
    });

    if (!sale) {
      return res.status(404).json({
        message: 'Sale not found',
      });
    }

    const user = (req as any).user;

    if (user?.role !== 'OWNER') {
      if (sale.user_id !== user?.id) {
        return res.status(403).json({
          message: 'Staff hanya boleh melihat transaksi miliknya sendiri',
        });
      }

      if (!sale.created_at) {
        return res.status(400).json({
          message: 'Tanggal transaksi tidak ditemukan',
        });
      }

      const { startDate, endDate } = getJakartaTodayRange();

      const saleDate = new Date(sale.created_at);

      if (saleDate < startDate || saleDate >= endDate) {
        return res.status(403).json({
          message: 'Staff hanya boleh melihat transaksi hari ini',
        });
      }
    }

    const financial =
      calculateSaleFinancialSummary(sale);

    res.json(sanitizeResponseByRole({
      ...sale,
      financial_summary: financial,
    }, user?.role));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch sale detail',
    });
  }
};
