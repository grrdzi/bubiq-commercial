import { Request, Response } from "express";
import prisma from "../config/prisma";

export const getCategories = async (
  req: Request,
  res: Response
) => {
  try {
    const categories =
      await prisma.categories.findMany({
        orderBy: {
          name: "asc",
        },
      });

    res.json(categories);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to fetch categories",
    });
  }
};

export const createCategory = async (
  req: Request,
  res: Response
) => {
  try {
    const { name } = req.body;

    const cleanName = String(name || "").trim();

    if (!cleanName) {
      return res.status(400).json({
        message: "Nama kategori wajib diisi",
      });
    }

    const existing =
      await prisma.categories.findFirst({
        where: {
          name: {
            equals: cleanName,
            mode: "insensitive",
          },
        },
      });

    if (existing) {
      return res.status(400).json({
        message: "Kategori sudah ada",
      });
    }

    const category =
      await prisma.categories.create({
        data: {
          name: cleanName,
        },
      });

    res.status(201).json(category);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to create category",
    });
  }
};

export const deleteCategory = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "ID kategori tidak valid",
      });
    }

    const category = await prisma.categories.findUnique({
      where: { id },
      include: {
        products: {
          select: {
            id: true,
            name: true,
            sku: true,
            is_active: true,
          },
          orderBy: {
            name: "asc",
          },
          take: 8,
        },
        product_classifications: {
          select: {
            id: true,
            name: true,
            code: true,
            is_active: true,
          },
          orderBy: {
            name: "asc",
          },
          take: 8,
        },
        _count: {
          select: {
            products: true,
            product_classifications: true,
          },
        },
      },
    });

    if (!category) {
      return res.status(404).json({
        message: "Kategori tidak ditemukan",
      });
    }

    const productCount = Number(category._count.products || 0);
    const classificationCount = Number(
      category._count.product_classifications || 0,
    );

    if (productCount > 0 || classificationCount > 0) {
      const productNames = category.products
        .map((product) => `"${product.name}" (${product.sku})`)
        .join(", ");
      const classificationNames = category.product_classifications
        .map((classification) => `"${classification.name}"`)
        .join(", ");

      const usageParts = [
        productCount > 0
          ? `${productCount} produk${productNames ? `: ${productNames}` : ""}`
          : "",
        classificationCount > 0
          ? `${classificationCount} klasifikasi${
              classificationNames ? `: ${classificationNames}` : ""
            }`
          : "",
      ].filter(Boolean);

      return res.status(409).json({
        code: "CATEGORY_IN_USE",
        message:
          `Kategori "${category.name}" belum dapat dihapus karena masih dipakai oleh ` +
          `${usageParts.join(" dan ")}. Pindahkan atau hapus relasinya terlebih dahulu.`,
        category: {
          id: category.id,
          name: category.name,
        },
        usage: {
          product_count: productCount,
          classification_count: classificationCount,
          products: category.products,
          classifications: category.product_classifications,
        },
      });
    }

    await prisma.categories.delete({
      where: { id },
    });

    return res.json({
      message: `Kategori "${category.name}" berhasil dihapus.`,
      deleted_category: {
        id: category.id,
        name: category.name,
      },
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menghapus kategori",
    });
  }
};
