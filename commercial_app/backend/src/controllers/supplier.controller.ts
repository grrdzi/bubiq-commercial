import { Request, Response } from 'express';

import prisma from '../config/prisma';

/*
|--------------------------------------------------------------------------
| GET ALL SUPPLIERS
|--------------------------------------------------------------------------
*/
export const getSuppliers = async (
  req: Request,
  res: Response
) => {
  try {
    const suppliers = await prisma.suppliers.findMany({
      orderBy: {
        created_at: 'desc',
      },
      include: {
        purchases: {
          where: {
            remaining_amount: {
              gt: 0,
            },
            payment_status: {
              in: ['UNPAID', 'PARTIAL'],
            },
          },
        },
      },
    });

    const mappedSuppliers = suppliers.map((supplier) => {
      const totalDebt = supplier.purchases.reduce(
        (sum, purchase) =>
          sum + Number(purchase.remaining_amount || 0),
        0
      );

      return {
        id: supplier.id,
        supplier_name: supplier.supplier_name,
        phone: supplier.phone,
        address: supplier.address,
        notes: supplier.notes,
        is_active: supplier.is_active,
        created_at: supplier.created_at,

        totalDebt,
        unpaidInvoices: supplier.purchases.length,
      };
    });

    res.json(mappedSuppliers);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch suppliers',
    });
  }
};

/*
|--------------------------------------------------------------------------
| GET SUPPLIER DETAIL
|--------------------------------------------------------------------------
*/
export const getSupplierDetail = async (
  req: Request,
  res: Response
) => {

  try {

    const id =
      Number(req.params.id);

    const supplier =
      await prisma.suppliers.findUnique({

        where: {
          id,
        },

      });

    if (!supplier) {

      return res.status(404).json({
        message: 'Supplier not found',
      });

    }

    res.json(supplier);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: 'Failed to fetch supplier',
    });

  }

};

/*
|--------------------------------------------------------------------------
| CREATE SUPPLIER
|--------------------------------------------------------------------------
*/
export const createSupplier = async (
  req: Request,
  res: Response
) => {

  try {

    const {
      supplier_name,
      phone,
      address,
      notes,
    } = req.body;

    const existingSupplier = await prisma.suppliers.findFirst({
      where: {
        supplier_name: {
          equals: supplier_name,
          mode: 'insensitive',
        },
      },
    });

    if (existingSupplier) {
      return res.status(400).json({
        message: 'Nama supplier sudah terdaftar',
      });
    }

    const supplier =
      await prisma.suppliers.create({

        data: {

          supplier_name,

          phone,

          address,

          notes,

        },

      });

    res.status(201).json(supplier);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: 'Failed to create supplier',
    });

  }

};

/*
|--------------------------------------------------------------------------
| UPDATE SUPPLIER
|--------------------------------------------------------------------------
*/
export const updateSupplier = async (
  req: Request,
  res: Response
) => {

  try {

    const id =
      Number(req.params.id);

    const {
      supplier_name,
      phone,
      address,
      notes,
      is_active,
    } = req.body;

    const existingSupplier = await prisma.suppliers.findFirst({
      where: {
        supplier_name: {
          equals: supplier_name,
          mode: 'insensitive',
        },
        NOT: {
          id,
        },
      },
    });

    if (existingSupplier) {
      return res.status(400).json({
        message: 'Nama supplier sudah terdaftar',
      });
    }

    const supplier =
      await prisma.suppliers.update({

        where: {
          id,
        },

        data: {

          supplier_name,

          phone,

          address,

          notes,

          is_active,

        },

      });

    res.json(supplier);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: 'Failed to update supplier',
    });

  }

};

/*
|--------------------------------------------------------------------------
| DELETE / NONACTIVE SUPPLIER
|--------------------------------------------------------------------------
*/
export const deleteSupplier = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);

    const usedInPurchase = await prisma.purchases.findFirst({
      where: {
        supplier_id: id,
      },
    });

    if (usedInPurchase) {
      return res.status(400).json({
        message:
          "Supplier tidak bisa dihapus karena sudah pernah digunakan di pembelian. Gunakan Nonaktifkan.",
      });
    }

    await prisma.suppliers.delete({
      where: {
        id,
      },
    });

    res.json({
      message: "Supplier berhasil dihapus permanen",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to delete supplier",
    });
  }
};

export const updateSupplierStatus = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);
    const { is_active } = req.body;

    if (is_active === false) {
      const activeDebt = await prisma.purchases.findFirst({
        where: {
          supplier_id: id,
          remaining_amount: {
            gt: 0,
          },
          payment_status: {
            in: ["UNPAID", "PARTIAL"],
          },
        },
      });

      if (activeDebt) {
        return res.status(400).json({
          message:
            "Supplier tidak bisa dinonaktifkan karena masih memiliki hutang aktif",
        });
      }
    }

    const supplier = await prisma.suppliers.update({
      where: { id },
      data: {
        is_active: Boolean(is_active),
      },
    });

    res.json(supplier);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to update supplier status",
    });
  }
};
