import { Request, Response } from 'express';

import prisma from '../config/prisma';

export const getStockMovements = async (
  req: Request,
  res: Response
) => {
  try {

    const data =
      await prisma.stock_movements.findMany({

        orderBy: {
          created_at: 'desc',
        },

        include: {
          products: true,
          users: true,
        },

      });

    res.json(data);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message:
        'Failed to fetch stock movements',
    });

  }
};

export const adjustStock = async (
  req: Request,
  res: Response
) => {
  try {
    const user = (req as any).user;

    const {
      product_id,
      new_stock,
      notes,
    } = req.body;

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.products.findUnique({
        where: {
          id: Number(product_id),
        },
      });

      if (!product) {
        throw new Error('Product not found');
      }

      const oldStock = Number(product.stock || 0);
      const newStock = Number(new_stock);

      const difference = newStock - oldStock;

      const updatedProduct = await tx.products.update({
        where: {
          id: product.id,
        },
        data: {
          stock: newStock,
        },
      });

      await tx.stock_movements.create({
        data: {
          product_id: product.id,
          user_id: user?.id || null,
          reference_type: 'ADJUSTMENT',
          reference_id: product.id,
          movement_type: difference >= 0 ? 'IN' : 'OUT',
          qty: Math.abs(difference),
          before_stock: oldStock,
          after_stock: newStock,
          notes:
            notes ||
            `Stock adjustment from ${oldStock} to ${newStock}`,
        },
      });

      return {
        product: updatedProduct,
        old_stock: oldStock,
        new_stock: newStock,
        difference,
      };
    });

    res.json(result);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to adjust stock',
    });
  }
};