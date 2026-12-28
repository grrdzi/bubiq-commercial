import { Request, Response } from "express";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import { normalizeProductType } from "../config/businessRules";
import {
  normalizeProductRewardMode,
  normalizeRewardAmount,
  resolveProductReward,
  type ProductRewardMode,
} from "../services/productReward.service";

function isOwner(req: Request) {
  return String((req as any).user?.role || "").toUpperCase() === "OWNER";
}

function toBoolean(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === 1) return true;
  if (value === "false" || value === "0" || value === 0) return false;
  return fallback;
}

function toRewardAmount(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? Math.max(amount, 0) : 0;
}

function parsePositiveIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];

  return Array.from(
    new Set(
      value
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0),
    ),
  );
}

type ClassificationUsage = {
  total: number;
  inherit: number;
  enabled: number;
  disabled: number;
};

async function getClassificationUsageMap(classificationIds: number[]) {
  const usageMap = new Map<number, ClassificationUsage>();

  classificationIds.forEach((id) => {
    usageMap.set(id, { total: 0, inherit: 0, enabled: 0, disabled: 0 });
  });

  if (classificationIds.length === 0) return usageMap;

  const grouped = await prisma.products.groupBy({
    by: ["classification_id", "reward_mode"],
    where: {
      classification_id: { in: classificationIds },
    },
    _count: { _all: true },
  });

  grouped.forEach((row) => {
    const classificationId = Number(row.classification_id || 0);
    if (!classificationId) return;

    const usage = usageMap.get(classificationId) || {
      total: 0,
      inherit: 0,
      enabled: 0,
      disabled: 0,
    };
    const count = Number(row._count._all || 0);
    const mode = normalizeProductRewardMode(row.reward_mode);

    usage.total += count;
    if (mode === "ENABLED") usage.enabled += count;
    else if (mode === "DISABLED") usage.disabled += count;
    else usage.inherit += count;

    usageMap.set(classificationId, usage);
  });

  return usageMap;
}

async function loadClassificationWithUsage(id: number) {
  const classification = await prisma.product_classifications.findUnique({
    where: { id },
    include: {
      categories: { select: { id: true, name: true } },
      _count: { select: { products: true } },
    },
  });

  if (!classification) return null;

  const usageMap = await getClassificationUsageMap([id]);
  const usage = usageMap.get(id) || {
    total: Number(classification._count.products || 0),
    inherit: 0,
    enabled: 0,
    disabled: 0,
  };

  return {
    ...classification,
    usage,
  };
}

export const getProductClassifications = async (
  req: Request,
  res: Response,
) => {
  try {
    const categoryId = Number(req.query.category_id || 0);
    const includeInactive = String(req.query.include_inactive || "false") === "true";

    const classifications = await prisma.product_classifications.findMany({
      where: {
        ...(includeInactive ? {} : { is_active: true }),
        ...(Number.isInteger(categoryId) && categoryId > 0
          ? {
              OR: [{ category_id: categoryId }, { category_id: null }],
            }
          : {}),
      },
      include: {
        categories: {
          select: { id: true, name: true },
        },
        _count: {
          select: { products: true },
        },
      },
      orderBy: [{ is_active: "desc" }, { category_id: "asc" }, { name: "asc" }],
    });

    const usageMap = await getClassificationUsageMap(
      classifications.map((classification) => classification.id),
    );

    res.setHeader("Cache-Control", "no-store");
    return res.json(
      classifications.map((classification) => ({
        ...classification,
        usage:
          usageMap.get(classification.id) || {
            total: Number(classification._count.products || 0),
            inherit: 0,
            enabled: 0,
            disabled: 0,
          },
      })),
    );
  } catch (error) {
    console.error("Failed to fetch product classifications:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat klasifikasi produk",
    });
  }
};

export const getClassificationProducts = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const search = String(req.query.search || "").trim();
    const rewardMode = String(req.query.reward_mode || "ALL").toUpperCase();
    const includeInactive = String(req.query.include_inactive || "true") === "true";

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID klasifikasi tidak valid" });
    }

    const classification = await prisma.product_classifications.findUnique({
      where: { id },
      select: { id: true, name: true },
    });

    if (!classification) {
      return res.status(404).json({ message: "Klasifikasi tidak ditemukan" });
    }

    const products = await prisma.products.findMany({
      where: {
        classification_id: id,
        ...(includeInactive ? {} : { is_active: true }),
        ...(rewardMode !== "ALL"
          ? { reward_mode: normalizeProductRewardMode(rewardMode) }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { sku: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        sku: true,
        name: true,
        category_id: true,
        reward_mode: true,
        reward_amount_override: true,
        is_active: true,
        categories: { select: { id: true, name: true } },
      },
      orderBy: [{ is_active: "desc" }, { name: "asc" }],
      take: 1000,
    });

    res.setHeader("Cache-Control", "no-store");
    return res.json({ classification, products });
  } catch (error) {
    console.error("Failed to fetch classification products:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat produk klasifikasi",
    });
  }
};

export const getClassificationProductOptions = async (
  req: Request,
  res: Response,
) => {
  try {
    const search = String(req.query.search || "").trim();
    const categoryId = Number(req.query.category_id || 0);
    const includeInactive = String(req.query.include_inactive || "false") === "true";

    const products = await prisma.products.findMany({
      where: {
        ...(includeInactive ? {} : { is_active: true }),
        ...(Number.isInteger(categoryId) && categoryId > 0
          ? { category_id: categoryId }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { sku: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        sku: true,
        name: true,
        category_id: true,
        classification_id: true,
        reward_mode: true,
        reward_amount_override: true,
        is_active: true,
        categories: { select: { id: true, name: true } },
        product_classification: {
          select: { id: true, name: true, code: true },
        },
      },
      orderBy: [{ is_active: "desc" }, { name: "asc" }],
      take: 1000,
    });

    res.setHeader("Cache-Control", "no-store");
    return res.json(products);
  } catch (error) {
    console.error("Failed to fetch classification product options:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat pilihan produk",
    });
  }
};

export const previewProductClassificationUpdate = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID klasifikasi tidak valid" });
    }

    const current = await loadClassificationWithUsage(id);
    if (!current) {
      return res.status(404).json({ message: "Klasifikasi tidak ditemukan" });
    }

    const rewardEnabled = toBoolean(
      req.body?.reward_enabled,
      current.reward_enabled,
    );
    const rewardAmount = rewardEnabled
      ? toRewardAmount(req.body?.reward_amount ?? current.reward_amount)
      : 0;
    const nextActive =
      typeof req.body?.is_active === "boolean"
        ? req.body.is_active
        : current.is_active;

    return res.json({
      classification_id: id,
      name: current.name,
      before: {
        reward_enabled: current.reward_enabled,
        reward_amount: Number(current.reward_amount || 0),
        is_active: current.is_active,
      },
      after: {
        reward_enabled: rewardEnabled,
        reward_amount: rewardAmount,
        is_active: nextActive,
      },
      impact: {
        total_products: current.usage.total,
        inherited_products: current.usage.inherit,
        override_enabled_products: current.usage.enabled,
        override_disabled_products: current.usage.disabled,
        products_affected_by_reward_change: current.usage.inherit,
        historical_transactions_changed: 0,
      },
      notes: [
        "Perubahan reward hanya memengaruhi transaksi baru.",
        "Transaksi lama tetap memakai snapshot reward saat transaksi dibuat.",
        "Produk dengan nominal khusus atau reward dinonaktifkan tidak ikut berubah.",
        "Mengarsipkan klasifikasi mencegah pemilihan baru, tetapi produk existing tetap terhubung.",
      ],
    });
  } catch (error) {
    console.error("Failed to preview product classification update:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membuat preview perubahan klasifikasi",
    });
  }
};

export const createProductClassification = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage classifications" });
    }

    const name = String(req.body?.name || "").trim();
    const code = normalizeProductType(req.body?.code || name);
    const categoryId = Number(req.body?.category_id || 0);
    const rewardEnabled = toBoolean(req.body?.reward_enabled, false);
    const rewardAmount = rewardEnabled
      ? toRewardAmount(req.body?.reward_amount)
      : 0;

    if (!name) {
      return res.status(400).json({ message: "Nama klasifikasi wajib diisi" });
    }

    if (!code) {
      return res.status(400).json({ message: "Kode klasifikasi tidak valid" });
    }

    if (rewardEnabled && rewardAmount <= 0) {
      return res.status(400).json({
        message: "Nominal reward/THR wajib lebih dari 0 ketika reward diaktifkan",
      });
    }

    if (categoryId > 0) {
      const category = await prisma.categories.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });

      if (!category) {
        return res.status(400).json({ message: "Kategori tidak ditemukan" });
      }
    }

    const existing = await prisma.product_classifications.findFirst({
      where: {
        OR: [
          { code },
          {
            name: {
              equals: name,
              mode: "insensitive",
            },
          },
        ],
      },
    });

    if (existing) {
      return res.status(400).json({ message: "Klasifikasi sudah ada" });
    }

    const classification = await prisma.product_classifications.create({
      data: {
        category_id: categoryId > 0 ? categoryId : null,
        code,
        name,
        description: String(req.body?.description || "").trim() || null,
        reward_enabled: rewardEnabled,
        reward_amount: rewardAmount,
        is_active: toBoolean(req.body?.is_active, true),
      },
      include: {
        categories: { select: { id: true, name: true } },
        _count: { select: { products: true } },
      },
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "CREATE_PRODUCT_CLASSIFICATION",
      description:
        `Membuat klasifikasi ${classification.name}` +
        (classification.reward_enabled
          ? ` dengan reward ${Number(classification.reward_amount)}`
          : " tanpa reward"),
      reference_type: "PRODUCT_CLASSIFICATION",
      reference_id: classification.id,
    });

    return res.status(201).json({
      ...classification,
      usage: { total: 0, inherit: 0, enabled: 0, disabled: 0 },
    });
  } catch (error) {
    console.error("Failed to create product classification:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal membuat klasifikasi produk",
    });
  }
};

export const updateProductClassification = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage classifications" });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID klasifikasi tidak valid" });
    }

    const current = await prisma.product_classifications.findUnique({
      where: { id },
    });

    if (!current) {
      return res.status(404).json({ message: "Klasifikasi tidak ditemukan" });
    }

    const name = String(req.body?.name ?? current.name).trim();
    const code = normalizeProductType(req.body?.code ?? current.code);
    const categoryIdRaw = req.body?.category_id;
    const categoryId =
      categoryIdRaw === null || categoryIdRaw === ""
        ? null
        : Number(categoryIdRaw ?? current.category_id);
    const rewardEnabled = toBoolean(
      req.body?.reward_enabled,
      current.reward_enabled,
    );
    const rewardAmount = rewardEnabled
      ? toRewardAmount(req.body?.reward_amount ?? current.reward_amount)
      : 0;

    if (!name || !code) {
      return res.status(400).json({ message: "Nama dan kode klasifikasi wajib valid" });
    }

    if (rewardEnabled && rewardAmount <= 0) {
      return res.status(400).json({
        message: "Nominal reward/THR wajib lebih dari 0 ketika reward diaktifkan",
      });
    }

    if (typeof categoryId === "number" && categoryId > 0) {
      const [category, mismatchedProduct] = await Promise.all([
        prisma.categories.findUnique({
          where: { id: categoryId },
          select: { id: true },
        }),
        prisma.products.findFirst({
          where: {
            classification_id: id,
            OR: [{ category_id: null }, { category_id: { not: categoryId } }],
          },
          select: { id: true, name: true },
        }),
      ]);

      if (!category) {
        return res.status(400).json({ message: "Kategori tidak ditemukan" });
      }

      if (mismatchedProduct) {
        return res.status(400).json({
          message:
            `Klasifikasi masih digunakan produk ${mismatchedProduct.name} pada kategori lain. ` +
            "Pindahkan produk tersebut terlebih dahulu atau biarkan klasifikasi berlaku global.",
        });
      }
    }

    const duplicate = await prisma.product_classifications.findFirst({
      where: {
        id: { not: id },
        OR: [{ code }, { name: { equals: name, mode: "insensitive" } }],
      },
      select: { id: true },
    });

    if (duplicate) {
      return res.status(400).json({ message: "Nama atau kode klasifikasi sudah digunakan" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const classification = await tx.product_classifications.update({
        where: { id },
        data: {
          category_id:
            typeof categoryId === "number" && categoryId > 0 ? categoryId : null,
          code,
          name,
          description:
            String(req.body?.description ?? current.description ?? "").trim() || null,
          reward_enabled: rewardEnabled,
          reward_amount: rewardAmount,
          ...(typeof req.body?.is_active === "boolean"
            ? { is_active: req.body.is_active }
            : {}),
        },
      });

      await tx.products.updateMany({
        where: { classification_id: id },
        data: { pump_type: code },
      });

      await tx.products.updateMany({
        where: { classification_id: id, reward_mode: "INHERIT" },
        data: { is_thr_eligible: rewardEnabled && rewardAmount > 0 },
      });

      await tx.products.updateMany({
        where: { classification_id: id, reward_mode: "DISABLED" },
        data: { is_thr_eligible: false },
      });

      await tx.products.updateMany({
        where: {
          classification_id: id,
          reward_mode: "ENABLED",
          reward_amount_override: { gt: 0 },
        },
        data: { is_thr_eligible: true },
      });

      return tx.product_classifications.findUniqueOrThrow({
        where: { id: classification.id },
        include: {
          categories: { select: { id: true, name: true } },
          _count: { select: { products: true } },
        },
      });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "UPDATE_PRODUCT_CLASSIFICATION",
      description:
        `Memperbarui klasifikasi ${updated.name}` +
        (updated.reward_enabled
          ? ` · reward ${Number(updated.reward_amount)}`
          : " · reward nonaktif"),
      reference_type: "PRODUCT_CLASSIFICATION",
      reference_id: updated.id,
    });

    return res.json(await loadClassificationWithUsage(updated.id));
  } catch (error) {
    console.error("Failed to update product classification:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memperbarui klasifikasi produk",
    });
  }
};

export const bulkAssignProductClassification = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage classifications" });
    }

    const productIds = parsePositiveIds(req.body?.product_ids);
    const classificationIdRaw = req.body?.classification_id;
    const classificationId =
      classificationIdRaw === null || classificationIdRaw === ""
        ? null
        : Number(classificationIdRaw);
    const rewardMode = normalizeProductRewardMode(
      req.body?.reward_mode || "INHERIT",
    );
    const rewardAmountOverride =
      rewardMode === "ENABLED"
        ? normalizeRewardAmount(req.body?.reward_amount_override)
        : null;

    if (productIds.length === 0) {
      return res.status(400).json({ message: "Pilih minimal satu produk" });
    }

    if (
      classificationId !== null &&
      (!Number.isInteger(classificationId) || classificationId <= 0)
    ) {
      return res.status(400).json({ message: "Klasifikasi tujuan tidak valid" });
    }

    if (rewardMode === "ENABLED" && !rewardAmountOverride) {
      return res.status(400).json({
        message: "Nominal reward khusus wajib lebih dari 0",
      });
    }

    const [products, classification] = await Promise.all([
      prisma.products.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true,
          name: true,
          category_id: true,
        },
      }),
      classificationId
        ? prisma.product_classifications.findUnique({
            where: { id: classificationId },
            select: {
              id: true,
              code: true,
              name: true,
              category_id: true,
              reward_enabled: true,
              reward_amount: true,
              is_active: true,
            },
          })
        : Promise.resolve(null),
    ]);

    if (products.length !== productIds.length) {
      return res.status(400).json({
        message: "Sebagian produk tidak ditemukan. Muat ulang daftar produk.",
      });
    }

    if (classificationId && !classification) {
      return res.status(404).json({ message: "Klasifikasi tujuan tidak ditemukan" });
    }

    if (classification && !classification.is_active) {
      return res.status(400).json({
        message: "Klasifikasi tujuan sedang diarsipkan. Aktifkan terlebih dahulu.",
      });
    }

    if (classification?.category_id) {
      const mismatch = products.find(
        (product) => product.category_id !== classification.category_id,
      );

      if (mismatch) {
        return res.status(400).json({
          message:
            `Produk ${mismatch.name} berada pada kategori berbeda. ` +
            "Pilih klasifikasi global atau klasifikasi yang sesuai kategori.",
        });
      }
    }

    const snapshot = resolveProductReward({
      reward_mode: rewardMode,
      reward_amount_override: rewardAmountOverride,
      product_classification: classification,
      is_thr_eligible: false,
    });

    await prisma.$transaction(async (tx) => {
      await tx.products.updateMany({
        where: { id: { in: productIds } },
        data: {
          classification_id: classification?.id || null,
          pump_type: classification?.code || null,
          reward_mode: rewardMode,
          reward_amount_override:
            rewardMode === "ENABLED" ? rewardAmountOverride : null,
          is_thr_eligible: snapshot.eligible,
        },
      });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "BULK_ASSIGN_PRODUCT_CLASSIFICATION",
      description:
        `Menetapkan ${productIds.length} produk ke ` +
        `${classification?.name || "tanpa klasifikasi"} · mode reward ${rewardMode}`,
      reference_type: "PRODUCT_CLASSIFICATION",
      reference_id: classification?.id || null,
    });

    return res.json({
      updated_count: productIds.length,
      classification,
      reward_mode: rewardMode,
      reward_amount_override: rewardAmountOverride,
    });
  } catch (error) {
    console.error("Failed to bulk assign product classification:", error);
    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menetapkan klasifikasi produk",
    });
  }
};
