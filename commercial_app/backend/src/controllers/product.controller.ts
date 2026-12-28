import { hasThirdPartyProductHistory, ThirdPartyCrossPathBlocked } from "../services/commercialThirdPartyLifecycle.service";
import { Request, Response } from "express";
import { sanitizeStaffResponse } from "../services/responseSecurity.service";
import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { createActivityLog } from "../utils/activityLog";
import {
  formatProductTypeLabel,
  normalizeProductType,
} from "../utils/productRules";
import {
  normalizeProductRewardMode,
  normalizeRewardAmount,
  resolveProductReward,
} from "../services/productReward.service";
import {
  calculateInventoryValueFromBatches,
  loadInventoryValuationSnapshot,
} from "../services/inventoryValuation.service";
import {
  loadProductPriceReview,
  type ProductPriceReviewUnit,
} from "../services/priceReview.service";
import {
  mergeLoadedComponentRules,
  normalizeComponentPriceMode,
  normalizeComponentPrintMode,
  normalizeComponentSaleMode,
} from "../services/componentRule.service";

function isOwner(req: Request) {
  return (req as any).user?.role === "OWNER";
}

type ExistingProductName = {
  id: number;
  name: string;
  sku: string;
  is_active: boolean | null;
};

function normalizeProductNameKey(value: unknown) {
  return String(value || "").trim().toLocaleLowerCase("id-ID");
}

async function findExistingProductByName(
  client: Prisma.TransactionClient | typeof prisma,
  name: string,
  excludeProductId?: number,
): Promise<ExistingProductName | null> {
  const normalizedName = normalizeProductNameKey(name);

  if (!normalizedName) return null;

  // Jumlah produk toko masih cukup kecil dan pencarian ini hanya berjalan
  // ketika create/update. Normalisasi di aplikasi memastikan perbedaan huruf
  // besar/kecil dan spasi luar tidak dapat membuat produk duplikat.
  const products = await client.products.findMany({
    where:
      excludeProductId && excludeProductId > 0
        ? { NOT: { id: excludeProductId } }
        : undefined,
    select: {
      id: true,
      name: true,
      sku: true,
      is_active: true,
    },
    orderBy: [
      { is_active: "desc" },
      { id: "asc" },
    ],
  });

  return (
    products.find(
      (product) => normalizeProductNameKey(product.name) === normalizedName,
    ) || null
  );
}

function productNameConflictResponse(existing: ExistingProductName) {
  const statusLabel = existing.is_active === false ? " · nonaktif" : "";

  return {
    code: "PRODUCT_NAME_EXISTS",
    message: `Nama produk sudah terdaftar sebagai "${existing.name}" (SKU: ${existing.sku}${statusLabel}). Gunakan produk tersebut atau ubah nama produk baru.`,
    existing_product: {
      id: existing.id,
      name: existing.name,
      sku: existing.sku,
      is_active: existing.is_active !== false,
    },
  };
}


type ProductClassificationRecord = {
  id: number;
  category_id: number | null;
  code: string;
  name: string;
  reward_enabled: boolean;
  reward_amount: Prisma.Decimal | number | string;
};

async function getRequestedProductClassification(
  client: Prisma.TransactionClient | typeof prisma,
  args: {
    classificationId?: unknown;
    categoryId?: unknown;
    legacyPumpType?: unknown;
  },
): Promise<ProductClassificationRecord | null> {
  const requestedId = Number(args.classificationId || 0);
  const categoryId = Number(args.categoryId || 0);
  const legacyCode = normalizeProductType(args.legacyPumpType);

  const classification = requestedId > 0
    ? await client.product_classifications.findUnique({
        where: { id: requestedId },
        select: {
          id: true,
          category_id: true,
          code: true,
          name: true,
          reward_enabled: true,
          reward_amount: true,
        },
      })
    : legacyCode
      ? await client.product_classifications.findUnique({
          where: { code: legacyCode },
          select: {
            id: true,
            category_id: true,
            code: true,
            name: true,
            reward_enabled: true,
            reward_amount: true,
          },
        })
      : null;

  if (requestedId > 0 && !classification) {
    throw new Error("Klasifikasi produk tidak ditemukan");
  }

  if (
    classification?.category_id &&
    categoryId > 0 &&
    classification.category_id !== categoryId
  ) {
    throw new Error(
      "Klasifikasi ini terhubung ke kategori lain. Pilih klasifikasi yang sesuai kategori produk.",
    );
  }

  return classification;
}

function buildProductRewardPayload(args: {
  rewardMode?: unknown;
  rewardAmountOverride?: unknown;
  classification: ProductClassificationRecord | null;
}) {
  const rewardMode = normalizeProductRewardMode(args.rewardMode);
  const rewardAmountOverride =
    rewardMode === "ENABLED"
      ? normalizeRewardAmount(args.rewardAmountOverride)
      : null;

  if (rewardMode === "ENABLED" && !rewardAmountOverride) {
    throw new Error(
      "Nominal THR/reward produk wajib lebih dari 0 ketika override produk diaktifkan",
    );
  }

  const reward = resolveProductReward({
    reward_mode: rewardMode,
    reward_amount_override: rewardAmountOverride,
    product_classification: args.classification,
    is_thr_eligible: false,
  });

  return {
    rewardMode,
    rewardAmountOverride,
    reward,
  };
}

function formatProductWithReward<T extends {
  pump_type?: string | null;
  reward_mode?: string | null;
  reward_amount_override?: Prisma.Decimal | number | string | null;
  is_thr_eligible?: boolean | null;
  product_classification?: {
    name?: string | null;
    reward_enabled?: boolean | null;
    reward_amount?: Prisma.Decimal | number | string | null;
  } | null;
}>(product: T) {
  const pumpType = normalizeProductType(product.pump_type);
  const reward = resolveProductReward(product);

  return {
    ...product,
    pump_type: pumpType,
    product_type_label:
      product.product_classification?.name ||
      formatProductTypeLabel(pumpType),
    thr_amount_per_unit: reward.amount_per_unit,
    reward_source: reward.source,
    reward_mode: reward.mode,
    is_thr_eligible: reward.eligible,
  };
}

function toNonNegativeNumber(value: unknown) {
  return Math.max(Number(value || 0), 0);
}

function toBoolean(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

type ProductItemType = "STOCK" | "SERVICE";
type ProductProfile = "UNIT" | "MEASURED" | "PACKAGED" | "SERVICE";
type ProductMeasurementType = "LENGTH" | "WEIGHT" | "VOLUME" | "TIME";

function normalizeProductItemType(value: unknown): ProductItemType {
  return String(value || "STOCK").trim().toUpperCase() === "SERVICE"
    ? "SERVICE"
    : "STOCK";
}

function normalizeProductProfile(
  value: unknown,
  itemType: ProductItemType,
): ProductProfile {
  if (itemType === "SERVICE") return "SERVICE";

  const normalized = String(value || "UNIT").trim().toUpperCase();

  if (normalized === "MEASURED" || normalized === "PACKAGED") {
    return normalized;
  }

  return "UNIT";
}

function normalizeMeasurementType(
  value: unknown,
  profile: ProductProfile,
): ProductMeasurementType | null {
  if (profile !== "MEASURED") return null;

  const normalized = String(value || "LENGTH").trim().toUpperCase();

  if (
    normalized === "WEIGHT" ||
    normalized === "VOLUME" ||
    normalized === "TIME"
  ) {
    return normalized;
  }

  return "LENGTH";
}

function roundStockQty(value: unknown) {
  const numberValue = Number(value || 0);

  if (!Number.isFinite(numberValue)) return 0;

  return Math.round(numberValue * 100) / 100;
}

function roundRupiah(value: unknown) {
  const numberValue = Number(value || 0);

  if (!Number.isFinite(numberValue)) return 0;

  return Math.round(numberValue);
}

type NormalizedProductUnit = {
  unit_name: string;
  conversion_qty: number;
  selling_price: number;
  customer_price: number;
  is_sellable: boolean;
};

type NormalizedProductComponent = {
  component_product_id: number;
  quantity: number;
  included_on_purchase: boolean;
  default_on_sale: boolean;
  optional_on_sale: boolean;
  sale_mode: "REQUIRED" | "DEFAULT_SELECTED" | "OPTIONAL" | "INACTIVE";
  price_mode: "INCLUDED" | "ADD_COMPONENT_PRICE" | "CUSTOM_PRICE";
  print_mode: "APPEND_TO_PARENT" | "SEPARATE_LINE" | "HIDDEN";
  print_label: string | null;
  sort_order: number;
  default_cost_amount: number;
  is_active: boolean;
};


type NormalizedAutoControlBox = {
  enabled: boolean;
  component_product_id: number | null;
  name: string;
  brand: string;
  power: string;
  phase: string;
  model: string;
  quantity: number;
  included_on_purchase: boolean;
  default_on_sale: boolean;
  optional_on_sale: boolean;
  default_cost_amount: number;
  selling_price: number;
  customer_price: number;
  is_sellable: boolean;
};

function normalizeAutoControlBox(
  value: unknown,
): NormalizedAutoControlBox | null {
  if (value === undefined) return null;

  const raw = (value || {}) as {
    enabled?: unknown;
    component_product_id?: unknown;
    name?: unknown;
    brand?: unknown;
    power?: unknown;
    phase?: unknown;
    model?: unknown;
    quantity?: unknown;
    included_on_purchase?: unknown;
    default_on_sale?: unknown;
    optional_on_sale?: unknown;
    default_cost_amount?: unknown;
    selling_price?: unknown;
    customer_price?: unknown;
    is_sellable?: unknown;
  };

  const componentProductId = Number(raw.component_product_id || 0);

  return {
    enabled: toBoolean(raw.enabled, false),
    component_product_id:
      Number.isInteger(componentProductId) && componentProductId > 0
        ? componentProductId
        : null,
    name: String(raw.name || "").trim(),
    brand: String(raw.brand || "").trim(),
    power: String(raw.power || "").trim(),
    phase: String(raw.phase || "").trim(),
    model: String(raw.model || "").trim(),
    quantity: Math.max(Number(raw.quantity || 1), 0),
    included_on_purchase: toBoolean(raw.included_on_purchase, false),
    default_on_sale: toBoolean(raw.default_on_sale, false),
    optional_on_sale: toBoolean(raw.optional_on_sale, true),
    default_cost_amount: Math.max(Number(raw.default_cost_amount || 0), 0),
    selling_price: Math.max(Number(raw.selling_price || 0), 0),
    customer_price: Math.max(Number(raw.customer_price || 0), 0),
    is_sellable: toBoolean(raw.is_sellable, true),
  };
}

function normalizeUnits(
  units: unknown,
  baseUnit: string,
  sellingPrice: number,
  customerPrice: number,
): NormalizedProductUnit[] {
  const source = Array.isArray(units) ? units : [];
  const normalizedBaseUnit = String(baseUnit || "").trim().toUpperCase();

  const unitMap = new Map<string, NormalizedProductUnit>();

  for (const rawUnit of source) {
    const unit = rawUnit as {
      unit_name?: unknown;
      conversion_qty?: unknown;
      selling_price?: unknown;
      customer_price?: unknown;
      is_sellable?: unknown;
    };

    const unitName = String(unit.unit_name || "").trim().toUpperCase();
    const conversionQty = Number(unit.conversion_qty || 0);
    const isSellable = toBoolean(unit.is_sellable, true);
    const unitSellingPrice = Math.max(Number(unit.selling_price || 0), 0);
    const unitCustomerPrice = Math.max(Number(unit.customer_price || 0), 0);

    if (!unitName || conversionQty <= 0) continue;

    unitMap.set(unitName, {
      unit_name: unitName,
      conversion_qty: conversionQty,
      selling_price: unitSellingPrice,
      customer_price: unitCustomerPrice,
      is_sellable: isSellable,
    });
  }

  if (normalizedBaseUnit && !unitMap.has(normalizedBaseUnit)) {
    unitMap.set(normalizedBaseUnit, {
      unit_name: normalizedBaseUnit,
      conversion_qty: 1,
      selling_price: Math.max(sellingPrice, 0),
      customer_price: Math.max(customerPrice, 0),
      is_sellable: true,
    });
  }

  if (unitMap.size === 0 && normalizedBaseUnit) {
    unitMap.set(normalizedBaseUnit, {
      unit_name: normalizedBaseUnit,
      conversion_qty: 1,
      selling_price: Math.max(sellingPrice, 0),
      customer_price: Math.max(customerPrice, 0),
      is_sellable: true,
    });
  }

  return Array.from(unitMap.values());
}

function normalizeComponents(components: unknown): NormalizedProductComponent[] {
  const source = Array.isArray(components) ? components : [];
  const componentMap = new Map<number, NormalizedProductComponent>();

  for (const rawComponent of source) {
    const component = rawComponent as {
      component_product_id?: unknown;
      quantity?: unknown;
      included_on_purchase?: unknown;
      default_on_sale?: unknown;
      optional_on_sale?: unknown;
      sale_mode?: unknown;
      price_mode?: unknown;
      print_mode?: unknown;
      print_label?: unknown;
      sort_order?: unknown;
      default_cost_amount?: unknown;
      is_active?: unknown;
    };

    const componentProductId = Number(component.component_product_id || 0);
    const quantity = Number(component.quantity || 0);

    if (!Number.isInteger(componentProductId) || componentProductId <= 0) {
      continue;
    }

    if (quantity <= 0) continue;

    componentMap.set(componentProductId, {
      component_product_id: componentProductId,
      quantity,
      included_on_purchase: toBoolean(
        component.included_on_purchase,
        false,
      ),
      default_on_sale: toBoolean(component.default_on_sale, false),
      optional_on_sale: toBoolean(component.optional_on_sale, true),
      sale_mode: normalizeComponentSaleMode({
        saleMode: component.sale_mode,
        defaultOnSale: component.default_on_sale,
        optionalOnSale: component.optional_on_sale,
      }),
      price_mode: normalizeComponentPriceMode(component.price_mode),
      print_mode: normalizeComponentPrintMode(component.print_mode),
      print_label: String(component.print_label || "").trim() || null,
      sort_order: Math.trunc(Number(component.sort_order || 0)),
      default_cost_amount: Math.max(
        Number(component.default_cost_amount || 0),
        0,
      ),
      is_active: toBoolean(component.is_active, true),
    });
  }

  return Array.from(componentMap.values());
}

async function syncProductUnits(
  tx: Prisma.TransactionClient,
  productId: number,
  units: NormalizedProductUnit[],
) {
  const existingUnits = await tx.product_units.findMany({
    where: { product_id: productId },
  });

  const incomingUnitNames = new Set(units.map((unit) => unit.unit_name));

  for (const existingUnit of existingUnits) {
    if (!incomingUnitNames.has(existingUnit.unit_name.toUpperCase())) {
      await tx.product_units.update({
        where: { id: existingUnit.id },
        data: { is_sellable: false },
      });
    }
  }

  for (const unit of units) {
    const existingUnit = existingUnits.find(
      (item) => item.unit_name.toUpperCase() === unit.unit_name,
    );

    if (existingUnit) {
      await tx.product_units.update({
        where: { id: existingUnit.id },
        data: {
          conversion_qty: unit.conversion_qty,
          selling_price: unit.selling_price,
          customer_price: unit.customer_price,
          is_sellable: unit.is_sellable,
        },
      });
      continue;
    }

    await tx.product_units.create({
      data: {
        product_id: productId,
        unit_name: unit.unit_name,
        conversion_qty: unit.conversion_qty,
        selling_price: unit.selling_price,
        customer_price: unit.customer_price,
        is_sellable: unit.is_sellable,
      },
    });
  }
}

async function syncProductComponents(
  tx: Prisma.TransactionClient,
  parentProductId: number,
  components: NormalizedProductComponent[],
) {
  const existingComponents = await tx.product_components.findMany({
    where: { parent_product_id: parentProductId },
  });

  const incomingIds = new Set(
    components.map((component) => component.component_product_id),
  );

  for (const existingComponent of existingComponents) {
    if (!incomingIds.has(existingComponent.component_product_id)) {
      await (tx.product_components as any).update({
        where: { id: existingComponent.id },
        data: { is_active: false },
      });
    }
  }

  for (const component of components) {
    const existingComponent = existingComponents.find(
      (item) =>
        item.component_product_id === component.component_product_id,
    );

    if (existingComponent) {
      await (tx.product_components as any).update({
        where: { id: existingComponent.id },
        data: {
          quantity: component.quantity,
          included_on_purchase: component.included_on_purchase,
          default_on_sale: component.default_on_sale,
          optional_on_sale: component.optional_on_sale,
          sale_mode: component.sale_mode,
          price_mode: component.price_mode,
          print_mode: component.print_mode,
          print_label: component.print_label,
          sort_order: component.sort_order,
          default_cost_amount: component.default_cost_amount,
          is_active: component.is_active,
        },
      });
      continue;
    }

    await (tx.product_components as any).create({
      data: {
        parent_product_id: parentProductId,
        component_product_id: component.component_product_id,
        quantity: component.quantity,
        included_on_purchase: component.included_on_purchase,
        default_on_sale: component.default_on_sale,
        optional_on_sale: component.optional_on_sale,
        sale_mode: component.sale_mode,
        price_mode: component.price_mode,
        print_mode: component.print_mode,
        print_label: component.print_label,
        sort_order: component.sort_order,
        default_cost_amount: component.default_cost_amount,
        is_active: component.is_active,
      },
    });
  }
}

function normalizeControlBoxKeyPart(value: unknown) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/,/g, ".")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function buildControlBoxComponentKey(config: NormalizedAutoControlBox) {
  const brand = normalizeControlBoxKeyPart(config.brand);
  const power = normalizeControlBoxKeyPart(config.power);
  const phase = normalizeControlBoxKeyPart(config.phase);
  const model = normalizeControlBoxKeyPart(config.model) || "STANDARD";

  if (!brand || !power || !phase) return "";

  return `CB:${brand}:${power}:${phase}:${model}`.slice(0, 180);
}

function buildControlBoxDisplayName(
  config: NormalizedAutoControlBox,
  parentName: string,
) {
  const brand = String(config.brand || "").trim();
  const power = String(config.power || "").trim();

  // Nama control box baru dibuat ringkas dan reusable.
  // Contoh: Control Box Junhe 0.5 HP
  // Jangan memakai nama pompa parent, karena banyak tipe pompa bisa memakai box yang sama.
  const identity = [brand, power].filter(Boolean);

  return identity.length > 0
    ? `Control Box ${identity.join(" ")}`
    : config.name.trim() || `Control Box ${String(parentName || "").trim()}`;
}

async function generateUniqueControlBoxSku(
  tx: Prisma.TransactionClient,
  componentKey: string,
  parentSku: string,
) {
  const keyParts = String(componentKey || "").split(":");
  const brand = keyParts[1] || "";
  const power = keyParts[2] || "";
  const phase = keyParts[3] || "";

  // SKU control box baru dibuat pendek dan reusable.
  // Contoh: CB-JUNHE-0.5-HP-1-PHASE
  // Model sengaja tidak dimasukkan ke SKU agar tidak terlalu panjang.
  const keySku = ["CB", brand, power, phase]
    .filter(Boolean)
    .join("-");

  const fallbackSku = `${String(parentSku || "PRODUCT").trim().toUpperCase()}-CB`;
  const base = String(keySku || fallbackSku)
    .replace(/[^A-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);

  let candidate = base || `CONTROL-BOX-${Date.now()}`;
  let counter = 2;

  while (await tx.products.findUnique({ where: { sku: candidate } })) {
    candidate = `${base}-${counter}`.slice(0, 100);
    counter += 1;
  }

  return candidate;
}

function validateAutoControlBox(config: NormalizedAutoControlBox | null) {
  if (!config || !config.enabled) return null;

  const usesExistingComponent = Boolean(config.component_product_id);

  if (!usesExistingComponent) {
    if (!config.brand.trim()) {
      return "Merk control box wajib diisi";
    }

    if (!config.power.trim()) {
      return "Daya / HP control box wajib diisi";
    }

    if (!config.phase.trim()) {
      return "Phase control box wajib dipilih";
    }

    if (config.is_sellable && config.selling_price <= 0) {
      return "Harga jual control box wajib diisi jika control box dapat dijual terpisah";
    }

    if (
      config.is_sellable &&
      config.default_cost_amount > 0 &&
      config.selling_price < config.default_cost_amount
    ) {
      return "Harga umum control box tidak boleh lebih kecil dari alokasi modalnya";
    }

    if (
      config.is_sellable &&
      config.customer_price > 0 &&
      config.default_cost_amount > 0 &&
      config.customer_price < config.default_cost_amount
    ) {
      return "Harga langganan control box tidak boleh lebih kecil dari alokasi modalnya";
    }
  }

  if (config.quantity <= 0) {
    return "Jumlah control box per produk wajib lebih dari nol";
  }

  if (config.included_on_purchase && config.default_cost_amount <= 0) {
    return "Alokasi modal control box wajib lebih dari nol jika box termasuk dari supplier";
  }

  return null;
}

async function syncAutoControlBox(
  tx: Prisma.TransactionClient,
  args: {
    parentProductId: number;
    parentCategoryId: number | null;
    parentSku: string;
    parentName: string;
    config: NormalizedAutoControlBox;
  },
) {
  const {
    parentProductId,
    parentCategoryId,
    parentSku,
    parentName,
    config,
  } = args;

  const existingRelations = await tx.product_components.findMany({
    where: { parent_product_id: parentProductId },
    include: { component_product: true },
    orderBy: { id: "asc" },
  });

  const activeRelation =
    existingRelations.find((relation) => relation.is_active) ||
    existingRelations[0] ||
    null;

  if (!config.enabled) {
    await tx.product_components.updateMany({
      where: { parent_product_id: parentProductId, is_active: true },
      data: { is_active: false },
    });
    return null;
  }

  if (config.component_product_id) {
    if (config.component_product_id === parentProductId) {
      throw new Error("Produk tidak boleh memakai dirinya sendiri sebagai control box");
    }

    const existingComponentProduct = await tx.products.findUnique({
      where: { id: config.component_product_id },
      include: {
        product_units: true,
      },
    });

    if (!existingComponentProduct) {
      throw new Error("Control box existing tidak ditemukan");
    }

    if (existingComponentProduct.is_active === false) {
      throw new Error(`${existingComponentProduct.name} sedang nonaktif`);
    }

    const componentProductId = existingComponentProduct.id;

    await tx.product_components.updateMany({
      where: {
        parent_product_id: parentProductId,
        NOT: { component_product_id: componentProductId },
        is_active: true,
      },
      data: { is_active: false },
    });

    const relation = existingRelations.find(
      (item) => item.component_product_id === componentProductId,
    );

    if (relation) {
      await tx.product_components.update({
        where: { id: relation.id },
        data: {
          quantity: config.quantity,
          included_on_purchase: config.included_on_purchase,
          default_on_sale: config.default_on_sale,
          optional_on_sale: config.optional_on_sale,
          default_cost_amount: config.default_cost_amount,
          is_active: true,
        },
      });
    } else {
      await tx.product_components.create({
        data: {
          parent_product_id: parentProductId,
          component_product_id: componentProductId,
          quantity: config.quantity,
          included_on_purchase: config.included_on_purchase,
          default_on_sale: config.default_on_sale,
          optional_on_sale: config.optional_on_sale,
          default_cost_amount: config.default_cost_amount,
          is_active: true,
        },
      });
    }

    return componentProductId;
  }

  const componentKey = buildControlBoxComponentKey(config);

  if (!componentKey) {
    throw new Error(
      "Identitas control box belum lengkap. Isi merk, daya / HP, dan phase.",
    );
  }

  const componentName = buildControlBoxDisplayName(config, parentName);

  const componentCategory = await tx.categories.findFirst({
    where: {
      name: {
        equals: "Sparepart Pompa Air",
        mode: "insensitive",
      },
    },
    select: { id: true },
  });

  const preferredComponentId =
    config.component_product_id || activeRelation?.component_product_id || null;

  let componentProduct = await tx.products.findUnique({
    where: { component_key: componentKey },
  });

  // Menjaga kompatibilitas dengan record control box lama yang dibuat sebelum
  // component_key tersedia. Record lama dipakai jika memang relasi saat ini
  // menunjuk ke sana dan belum memiliki identitas unik.
  if (!componentProduct && preferredComponentId) {
    const preferredProduct = await tx.products.findUnique({
      where: { id: preferredComponentId },
    });

    if (
      preferredProduct &&
      (!preferredProduct.component_key ||
        preferredProduct.component_key === componentKey)
    ) {
      componentProduct = await tx.products.update({
        where: { id: preferredProduct.id },
        data: { component_key: componentKey },
      });
    }
  }

  // Fallback untuk data lama: bila nama persis sama dan belum mempunyai key,
  // gunakan record tersebut daripada membuat control box ganda.
  if (!componentProduct) {
    const legacyProduct = await tx.products.findFirst({
      where: {
        pump_type: "CONTROL_BOX",
        component_key: null,
        name: {
          equals: componentName,
          mode: "insensitive",
        },
      },
      orderBy: { id: "asc" },
    });

    if (legacyProduct) {
      componentProduct = await tx.products.update({
        where: { id: legacyProduct.id },
        data: { component_key: componentKey },
      });
    }
  }

  if (componentProduct) {
    componentProduct = await tx.products.update({
      where: { id: componentProduct.id },
      data: {
        component_key: componentKey,
        name: componentName,
        category_id:
          componentProduct.category_id ||
          componentCategory?.id ||
          parentCategoryId ||
          null,
        base_unit: "PCS",
        stock_display_unit: "PCS",
        cost_price:
          config.default_cost_amount > 0
            ? config.default_cost_amount
            : componentProduct.cost_price,
        selling_price:
          config.selling_price > 0
            ? config.selling_price
            : componentProduct.selling_price,
        customer_price:
          config.customer_price > 0
            ? config.customer_price
            : componentProduct.customer_price,
        retail_price:
          config.selling_price > 0
            ? config.selling_price
            : componentProduct.retail_price,
        pump_type: "CONTROL_BOX",
        is_thr_eligible: false,
        is_active: true,
      },
    });
  } else {
    const sku = await generateUniqueControlBoxSku(
      tx,
      componentKey,
      parentSku,
    );

    componentProduct = await tx.products.create({
      data: {
        category_id: componentCategory?.id || parentCategoryId || null,
        sku,
        name: componentName,
        component_key: componentKey,
        base_unit: "PCS",
        stock_display_unit: "PCS",
        stock: 0,
        cost_price: config.default_cost_amount,
        selling_price: config.selling_price,
        customer_price: config.customer_price,
        retail_price: config.selling_price,
        min_stock: 0,
        pump_type: "CONTROL_BOX",
        is_thr_eligible: false,
        is_active: true,
      },
    });
  }

  const componentProductId = componentProduct.id;

  await syncProductUnits(tx, componentProductId, [
    {
      unit_name: "PCS",
      conversion_qty: 1,
      selling_price:
        config.selling_price > 0
          ? config.selling_price
          : Number(componentProduct.selling_price || 0),
      customer_price:
        config.customer_price > 0
          ? config.customer_price
          : Number(componentProduct.customer_price || 0),
      is_sellable: config.is_sellable,
    },
  ]);

  await tx.product_components.updateMany({
    where: {
      parent_product_id: parentProductId,
      NOT: { component_product_id: componentProductId },
      is_active: true,
    },
    data: { is_active: false },
  });

  const relation = existingRelations.find(
    (item) => item.component_product_id === componentProductId,
  );

  if (relation) {
    await tx.product_components.update({
      where: { id: relation.id },
      data: {
        quantity: config.quantity,
        included_on_purchase: config.included_on_purchase,
        default_on_sale: config.default_on_sale,
        optional_on_sale: config.optional_on_sale,
        default_cost_amount: config.default_cost_amount,
        is_active: true,
      },
    });
  } else {
    await (tx.product_components as any).create({
      data: {
        parent_product_id: parentProductId,
        component_product_id: componentProductId,
        quantity: config.quantity,
        included_on_purchase: config.included_on_purchase,
        default_on_sale: config.default_on_sale,
        optional_on_sale: config.optional_on_sale,
        default_cost_amount: config.default_cost_amount,
        is_active: true,
      },
    });
  }

  return componentProductId;
}

type ManualStockComponentMode = "OPENING_STOCK" | "MANUAL_STOCK_IN";

async function createManualStockBatchWithComponents(
  tx: Prisma.TransactionClient,
  args: {
    productId: number;
    productName: string;
    qty: number;
    costPrice: number;
    userId: number | null;
    referenceType: ManualStockComponentMode;
    referenceId: number;
    beforeStock: number;
    afterStock: number;
    notes: string;
  },
) {
  const qty = roundStockQty(args.qty);

  if (qty <= 0) return null;

  const mainBatch = await tx.stock_batches.create({
    data: {
      product_id: args.productId,
      supplier_id: null,
      purchase_id: null,
      purchase_item_id: null,
      parent_stock_batch_id: null,
      product_component_id: null,
      item_role: "MAIN",
      qty_in: qty,
      qty_remaining: qty,
      cost_price: roundRupiah(args.costPrice),
    },
  });

  await tx.stock_movements.create({
    data: {
      product_id: args.productId,
      user_id: args.userId,
      reference_type: args.referenceType,
      reference_id: args.referenceId,
      movement_type: "IN",
      qty,
      before_stock: roundStockQty(args.beforeStock),
      after_stock: roundStockQty(args.afterStock),
      notes: args.notes,
    },
  });

  const activeIncludedComponents = await tx.product_components.findMany({
    where: {
      parent_product_id: args.productId,
      is_active: true,
      included_on_purchase: true,
    },
    include: {
      component_product: {
        select: {
          id: true,
          name: true,
          stock: true,
          cost_price: true,
        },
      },
    },
    orderBy: { id: "asc" },
  });

  for (const relation of activeIncludedComponents) {
    const componentQty = roundStockQty(qty * Number(relation.quantity || 0));

    if (componentQty <= 0) continue;

    const componentCost = roundRupiah(
      Number(relation.default_cost_amount || 0) > 0
        ? relation.default_cost_amount
        : relation.component_product.cost_price,
    );
    const componentBeforeStock = roundStockQty(relation.component_product.stock);
    const componentAfterStock = roundStockQty(
      componentBeforeStock + componentQty,
    );

    await tx.products.update({
      where: { id: relation.component_product_id },
      data: {
        stock: componentAfterStock,
      },
    });

    await tx.stock_batches.create({
      data: {
        product_id: relation.component_product_id,
        supplier_id: null,
        purchase_id: null,
        purchase_item_id: null,
        parent_stock_batch_id: mainBatch.id,
        product_component_id: relation.id,
        item_role: "COMPONENT",
        qty_in: componentQty,
        qty_remaining: componentQty,
        cost_price: componentCost,
      },
    });

    await tx.stock_movements.create({
      data: {
        product_id: relation.component_product_id,
        user_id: args.userId,
        reference_type: args.referenceType,
        reference_id: args.referenceId,
        movement_type: "IN",
        qty: componentQty,
        before_stock: componentBeforeStock,
        after_stock: componentAfterStock,
        notes: `Komponen ${relation.component_product.name} otomatis masuk dari ${args.productName} · ${args.notes}`,
      },
    });
  }

  return mainBatch;
}

const productInclude: any = {
  categories: true,
  product_classification: {
    include: {
      component_rules: {
        where: { is_active: true },
        include: {
          component_product: {
            include: {
              categories: true,
              product_units: true,
            },
          },
        },
        orderBy: [{ sort_order: "asc" }, { id: "asc" }],
      },
    },
  },
  product_units: true,
  parent_components: {
    where: { is_active: true },
    include: {
      component_product: {
        include: {
          categories: true,
          product_units: true,
        },
      },
    },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
  },
  stock_batches: {
    where: {
      qty_remaining: { gt: 0 },
    },
    include: {
      component_stock_batches: true,
    },
    orderBy: {
      created_at: "asc" as const,
    },
  },
};

type StockBatchLike = {
  id: number;
  product_id: number;
  purchase_id?: number | null;
  purchase_item_id?: number | null;
  parent_stock_batch_id?: number | null;
  product_component_id?: number | null;
  item_role?: string | null;
  qty_in?: Prisma.Decimal | number | string | null;
  qty_remaining?: Prisma.Decimal | number | string | null;
  cost_price?: Prisma.Decimal | number | string | null;
  created_at?: Date | string | null;
  component_stock_batches?: StockBatchLike[];
};

function normalizeBatchRole(value?: string | null) {
  return String(value || "MAIN").trim().toUpperCase();
}

function isActiveBatch(batch: StockBatchLike) {
  return Number(batch.qty_remaining || 0) > 0;
}

function getComponentBatches(batch: StockBatchLike) {
  /*
   * HPP sebuah MAIN batch harus mempertahankan modal komponen asalnya
   * walaupun qty_remaining component batch sudah 0.
   *
   * qty_remaining menentukan ketersediaan stok fisik, bukan apakah modal
   * komponen masih menjadi bagian dari historical/set HPP MAIN batch.
   *
   * Contoh:
   * MAIN batch 875 POM-0148  : Rp809.790,51
   * COMPONENT batch 876     : Rp123.210,00 (qty_remaining bisa 0)
   * Final HPP MAIN batch     : tetap Rp933.000,51
   */
  return (batch.component_stock_batches || []).filter(
    (componentBatch) =>
      normalizeBatchRole(componentBatch.item_role) === "COMPONENT",
  );
}

function getComponentCostPerUnit(batch: StockBatchLike) {
  const qtyIn = Number(batch.qty_in || 0);

  if (qtyIn <= 0) return 0;

  // Gunakan qty_in, bukan qty_remaining.
  // Ini adalah alokasi modal historis komponen per unit MAIN batch.
  const componentTotal = getComponentBatches(batch).reduce(
    (sum, componentBatch) =>
      sum +
      Number(componentBatch.qty_in || 0) *
        Number(componentBatch.cost_price || 0),
    0,
  );

  return componentTotal / qtyIn;
}

function getFinalBatchCostPerUnit(batch: StockBatchLike) {
  return Number(batch.cost_price || 0) + getComponentCostPerUnit(batch);
}

function getReferenceBatchByHighestHpp(batches: StockBatchLike[]) {
  return batches.reduce<StockBatchLike | null>((highestBatch, batch) => {
    if (!highestBatch) return batch;

    return getFinalBatchCostPerUnit(batch) >
      getFinalBatchCostPerUnit(highestBatch)
      ? batch
      : highestBatch;
  }, null);
}

function sanitizeComponentsForStaff<T extends { parent_components?: any[] }>(
  product: T,
) {
  return {
    ...product,
    parent_components: (product.parent_components || []).map((relation) => {
      const {
        default_cost_amount: _defaultCostAmount,
        component_product: componentProduct,
        ...safeRelation
      } = relation;

      if (!componentProduct) return safeRelation;

      const {
        cost_price: _costPrice,
        inventory_value: _inventoryValue,
        stock_batches: _stockBatches,
        ...safeComponentProduct
      } = componentProduct;

      return {
        ...safeRelation,
        component_product: safeComponentProduct,
      };
    }),
  };
}

async function validateProductRelations({
  productId,
  components,
}: {
  productId?: number;
  components: NormalizedProductComponent[];
}) {
  if (productId && components.some((item) => item.component_product_id === productId)) {
    return "Produk tidak boleh menjadi komponen untuk dirinya sendiri";
  }

  const includedWithoutCost = components.find(
    (item) => item.included_on_purchase && item.default_cost_amount <= 0,
  );

  if (includedWithoutCost) {
    return "Alokasi modal komponen wajib lebih dari nol jika komponen termasuk dari supplier";
  }

  const componentIds = components.map((item) => item.component_product_id);

  if (componentIds.length === 0) return null;

  const componentProducts = await prisma.products.findMany({
    where: { id: { in: componentIds } },
    select: { id: true, name: true, is_active: true },
  });

  if (componentProducts.length !== componentIds.length) {
    return "Salah satu produk komponen tidak ditemukan";
  }

  const inactiveComponent = componentProducts.find(
    (product) => product.is_active === false,
  );

  if (inactiveComponent) {
    return `Produk komponen ${inactiveComponent.name} sedang nonaktif`;
  }

  return null;
}

function validateUnitPrices({
  units,
  costPrice,
}: {
  units: NormalizedProductUnit[];
  costPrice: number;
}) {
  if (!units.some((unit) => unit.is_sellable)) {
    return "Minimal satu satuan produk harus dapat dijual";
  }

  const sellableWithoutPrice = units.find(
    (unit) => unit.is_sellable && unit.selling_price <= 0,
  );

  if (sellableWithoutPrice) {
    return `Harga umum ${sellableWithoutPrice.unit_name} wajib diisi karena satuan dapat dijual`;
  }

  const invalidGeneralUnit = units.find(
    (unit) =>
      unit.is_sellable &&
      unit.selling_price < costPrice * unit.conversion_qty,
  );

  if (invalidGeneralUnit) {
    return `Harga umum ${invalidGeneralUnit.unit_name} tidak boleh lebih kecil dari modal satuannya`;
  }

  const invalidCustomerUnit = units.find(
    (unit) =>
      unit.is_sellable &&
      unit.customer_price > 0 &&
      unit.customer_price < costPrice * unit.conversion_qty,
  );

  if (invalidCustomerUnit) {
    return `Harga langganan ${invalidCustomerUnit.unit_name} tidak boleh lebih kecil dari modal satuannya`;
  }

  return null;
}


function normalizeSkuPrefixText(value: unknown) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildCategorySkuPrefix(categoryName?: string | null) {
  const normalized = normalizeSkuPrefixText(categoryName);
  const words = normalized.split(" ").filter(Boolean);
  const firstWord = words[0] || "PRODUCT";
  const compact = firstWord.replace(/[^A-Z0-9]/g, "");

  return (compact.slice(0, 3) || "PRD").padEnd(3, "X");
}

function parseNumberedSku(value?: string | null) {
  const normalized = String(value || "").trim().toUpperCase();
  const match = normalized.match(/^([A-Z0-9][A-Z0-9-]*?)-(\d+)$/);

  if (!match) return null;

  return {
    prefix: match[1],
    number: Number(match[2] || 0),
    padding: match[2].length,
  };
}

function getDominantSkuSeries(skus: string[]) {
  const series = new Map<
    string,
    {
      prefix: string;
      count: number;
      maxNumber: number;
      padding: number;
    }
  >();

  skus.forEach((sku) => {
    const parsed = parseNumberedSku(sku);

    if (!parsed || !Number.isFinite(parsed.number)) return;

    const existing = series.get(parsed.prefix) || {
      prefix: parsed.prefix,
      count: 0,
      maxNumber: 0,
      padding: 4,
    };

    existing.count += 1;
    existing.maxNumber = Math.max(existing.maxNumber, parsed.number);
    existing.padding = Math.max(existing.padding, parsed.padding, 4);

    series.set(parsed.prefix, existing);
  });

  return Array.from(series.values()).sort((first, second) => {
    if (second.count !== first.count) return second.count - first.count;
    if (second.maxNumber !== first.maxNumber) return second.maxNumber - first.maxNumber;
    return first.prefix.localeCompare(second.prefix, "id");
  })[0] || null;
}

type ProductSkuClient = Pick<
  Prisma.TransactionClient,
  "categories" | "products"
>;

async function getNextCategorySku(
  client: ProductSkuClient,
  categoryIdValue: unknown,
) {
  const categoryId = Number(categoryIdValue || 0);
  const category = Number.isInteger(categoryId) && categoryId > 0
    ? await client.categories.findUnique({
        where: { id: categoryId },
        select: { id: true, name: true },
      })
    : null;

  const categoryProducts = category
    ? await client.products.findMany({
        where: { category_id: category.id },
        select: { sku: true },
      })
    : [];

  const dominantSeries = getDominantSkuSeries(
    categoryProducts.map((product) => product.sku),
  );

  const prefix = dominantSeries?.prefix || buildCategorySkuPrefix(category?.name);
  const padding = Math.max(dominantSeries?.padding || 4, 4);
  let nextNumber = Math.max(dominantSeries?.maxNumber || 0, 0) + 1;
  let sku = `${prefix}-${String(nextNumber).padStart(padding, "0")}`;

  while (await client.products.findUnique({ where: { sku } })) {
    nextNumber += 1;
    sku = `${prefix}-${String(nextNumber).padStart(padding, "0")}`;
  }

  return {
    sku,
    prefix,
    next_number: nextNumber,
    padding,
    category_id: category?.id || null,
    category_name: category?.name || null,
  };
}

export const getNextProductSku = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const result = await getNextCategorySku(prisma, req.query.category_id);

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to generate product SKU",
    });
  }
};


/**
 * BUBIQ_HPP_LAST_PURCHASE_DISPLAY_V1
 * Last valid purchased HPP for product DISPLAY only, including depleted batches.
 * Never changes stock, historical FIFO, invoice cost, or financial accounting.
 */
type LatestPurchasedHpp = {
  product_id: number;
  cost_price: Prisma.Decimal | number;
  component_cost: Prisma.Decimal | number;
};

async function getLatestPurchasedHppMap(productIds: number[]) {
  const found = new Map<number, { main: number; components: number }>();
  if (!productIds.length) return found;

  const rows = await prisma.$queryRaw<LatestPurchasedHpp[]>(Prisma.sql`
    SELECT picked.product_id,
           picked.cost_price,
           COALESCE(components.component_cost, 0) AS component_cost
    FROM (
      SELECT DISTINCT ON (b.product_id)
             b.id, b.product_id, b.cost_price, b.qty_in
      FROM stock_batches AS b
      INNER JOIN purchases AS p ON p.id = b.purchase_id
      WHERE b.product_id IN (${Prisma.join(productIds)})
        AND UPPER(COALESCE(b.item_role, 'MAIN')) = 'MAIN'
        AND p.payment_status <> 'VOID'
      ORDER BY b.product_id,
               p.created_at DESC NULLS LAST,
               p.id DESC, b.id DESC
    ) AS picked
    LEFT JOIN LATERAL (
      SELECT SUM(cb.qty_in * cb.cost_price)
             / NULLIF(picked.qty_in, 0) AS component_cost
      FROM stock_batches AS cb
      WHERE cb.parent_stock_batch_id = picked.id
        AND UPPER(COALESCE(cb.item_role, 'MAIN')) = 'COMPONENT'
    ) AS components ON TRUE
  `);

  for (const row of rows) {
    found.set(Number(row.product_id), {
      main: Number(row.cost_price || 0),
      components: Number(row.component_cost || 0),
    });
  }
  return found;
}

export const getProducts = async (req: Request, res: Response) => {
  try {
    const products = (await prisma.products.findMany({
      orderBy: { created_at: "desc" },
      include: productInclude,
    } as any)) as any[];

    const owner = isOwner(req);
    const latestPurchasedHpp = owner
      ? await getLatestPurchasedHppMap(products.map((p) => Number(p.id)))
      : new Map<number, { main: number; components: number }>();

    const formattedProducts = products.map((product) => {
      const activeBatches = product.stock_batches.filter(isActiveBatch);
      const referenceBatch = getReferenceBatchByHighestHpp(activeBatches);
      const purchasedHpp = latestPurchasedHpp.get(Number(product.id));
      const activeCostPrice = purchasedHpp
        ? purchasedHpp.main
        : referenceBatch
          ? Number(referenceBatch.cost_price || 0)
          : Number(product.cost_price || 0);

      const defaultComponentCost = product.parent_components
        .filter((relation) => relation.included_on_purchase)
        .reduce(
          (sum, relation) =>
            sum +
            Number(relation.default_cost_amount || 0) *
              Number(relation.quantity || 1),
          0,
        );

      const activeComponentCost = purchasedHpp
        ? purchasedHpp.components
        : referenceBatch
          ? getComponentCostPerUnit(referenceBatch)
          : defaultComponentCost;

      const displayCostPrice = activeCostPrice + activeComponentCost;
      const activeBatchCount = activeBatches.length;

      // Product Value resmi hanya berasal dari batch FIFO aktif.
      // Stok tanpa batch tidak dimasukkan diam-diam; kasus tersebut ditampilkan
      // oleh endpoint rekonsiliasi agar Product Page dan Report selalu sama.
      const inventoryValue =
        calculateInventoryValueFromBatches(activeBatches);

      const commonProduct = {
        ...formatProductWithReward(product),
        resolved_component_rules: mergeLoadedComponentRules({
          productId: product.id,
          productRules: product.parent_components || [],
          classificationRules:
            product.product_classification?.component_rules || [],
        }),
      };

      if (owner) {
        return {
          ...commonProduct,
          cost_price: activeCostPrice,
          main_cost_price: activeCostPrice,
          display_cost_price: displayCostPrice,
          active_batch_cost: referenceBatch
            ? Number(referenceBatch.cost_price || 0)
            : null,
          hpp_reference_source: purchasedHpp
            ? "LATEST_PURCHASE"
            : referenceBatch
              ? "ACTIVE_BATCH"
              : "PRODUCT_MANUAL",
          active_batch_count: activeBatchCount,
          inventory_value: inventoryValue,
          stock_batch_qty: activeBatches.reduce(
            (sum, batch) => sum + Number(batch.qty_remaining || 0),
            0,
          ),
        };
      }

      const {
        cost_price: _costPrice,
        stock_batches: _stockBatches,
        ...safeProduct
      } = commonProduct;

      return sanitizeStaffResponse(sanitizeComponentsForStaff(safeProduct));
    });

    res.json(formattedProducts);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch products" });
  }
};

export const getInventoryValuationSummary = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({
        message: "Only owner can view inventory valuation",
      });
    }

    const snapshot = await loadInventoryValuationSnapshot(prisma);

    res.setHeader("Cache-Control", "no-store");
    return res.json(snapshot);
  } catch (error) {
    console.error("Failed to calculate inventory valuation:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to calculate inventory valuation",
    });
  }
};


export const getProductPriceReview = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({
        message: "Only owner can review product prices",
      });
    }

    const snapshot = await loadProductPriceReview(prisma);

    res.setHeader("Cache-Control", "no-store");
    return res.json(snapshot);
  } catch (error) {
    console.error("Failed to load product price review:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal memuat review harga jual",
    });
  }
};

export const applyProductPriceReview = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({
        message: "Only owner can update product prices",
      });
    }

    const productId = Number(req.params.id);

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const expectedReferenceCost = Number(
      req.body?.expected_reference_cost || 0,
    );
    const requestedUnitPrices = Array.isArray(req.body?.unit_prices)
      ? (req.body.unit_prices as Array<Partial<ProductPriceReviewUnit>>)
      : [];

    if (requestedUnitPrices.length === 0) {
      return res.status(400).json({
        message: "Tidak ada usulan harga yang dipilih",
      });
    }

    const reviewBefore = await loadProductPriceReview(prisma, { productId });
    const reviewItem = reviewBefore.items.find(
      (item) => item.product_id === productId,
    );

    if (!reviewItem) {
      return res.status(409).json({
        message:
          "Produk ini tidak lagi memerlukan review harga. Muat ulang halaman produk.",
        code: "PRICE_REVIEW_NO_LONGER_REQUIRED",
      });
    }

    if (
      expectedReferenceCost > 0 &&
      Math.abs(reviewItem.reference_cost_base - expectedReferenceCost) > 0.01
    ) {
      return res.status(409).json({
        message:
          "HPP referensi berubah setelah review dibuka. Muat ulang review harga sebelum menerapkan perubahan.",
        code: "PRICE_REVIEW_STALE",
        current_reference_cost: reviewItem.reference_cost_base,
      });
    }

    const allowedUnits = new Map(
      reviewItem.units.map((unit) => [unit.product_unit_id, unit]),
    );

    const normalizedUpdates = requestedUnitPrices.map((requested) => {
      const unitId = Number(requested.product_unit_id || 0);
      const reviewUnit = allowedUnits.get(unitId);

      if (!reviewUnit) {
        throw new Error(
          `Satuan harga dengan ID ${unitId || "-"} tidak tersedia pada review ini`,
        );
      }

      const sellingPrice = Math.round(
        Number(
          requested.suggested_selling_price ??
            reviewUnit.suggested_selling_price,
        ),
      );
      const customerPrice = reviewUnit.customer_follows_retail
        ? 0
        : Math.round(
            Number(
              requested.suggested_customer_price ??
                reviewUnit.suggested_customer_price,
            ),
          );

      if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
        throw new Error(
          `Harga konsumen ${reviewUnit.unit_name} tidak valid`,
        );
      }

      if (!Number.isFinite(customerPrice) || customerPrice < 0) {
        throw new Error(
          `Harga langganan ${reviewUnit.unit_name} tidak valid`,
        );
      }

      if (customerPrice > sellingPrice) {
        throw new Error(
          `Harga langganan ${reviewUnit.unit_name} tidak boleh lebih tinggi dari harga umum`,
        );
      }

      return {
        unitId,
        unitName: reviewUnit.unit_name,
        oldSellingPrice: reviewUnit.current_selling_price,
        oldCustomerPrice: reviewUnit.customer_follows_retail
          ? 0
          : reviewUnit.current_customer_price,
        sellingPrice,
        customerPrice,
      };
    });

    const updatedProduct = await prisma.$transaction(async (tx) => {
      const product = await tx.products.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          base_unit: true,
          stock_display_unit: true,
          product_units: { select: { id: true, unit_name: true } },
        },
      });

      if (!product) throw new Error("Produk tidak ditemukan");

      const ownedUnitIds = new Set(
        product.product_units.map((unit) => unit.id),
      );

      for (const update of normalizedUpdates) {
        if (!ownedUnitIds.has(update.unitId)) {
          throw new Error(
            `Satuan ${update.unitName} bukan milik produk ${product.name}`,
          );
        }

        await tx.product_units.update({
          where: { id: update.unitId },
          data: {
            selling_price: update.sellingPrice,
            customer_price: update.customerPrice,
          },
        });
      }

      const preferredUnitName = String(
        product.stock_display_unit || product.base_unit || "",
      )
        .trim()
        .toUpperCase();
      const preferredUpdate =
        normalizedUpdates.find(
          (update) => update.unitName.toUpperCase() === preferredUnitName,
        ) || normalizedUpdates[0];

      if (preferredUpdate) {
        await tx.products.update({
          where: { id: productId },
          data: {
            selling_price: preferredUpdate.sellingPrice,
            retail_price: preferredUpdate.sellingPrice,
            customer_price: preferredUpdate.customerPrice,
          },
        });
      }

      return tx.products.findUnique({
        where: { id: productId },
        include: productInclude,
      });
    });

    const changeDescription = normalizedUpdates
      .map(
        (update) =>
          `${update.unitName}: umum ${update.oldSellingPrice} → ${update.sellingPrice}` +
          (update.customerPrice > 0
            ? `, langganan ${update.oldCustomerPrice} → ${update.customerPrice}`
            : ", langganan mengikuti harga umum"),
      )
      .join(" | ");

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "APPLY_PRICE_REVIEW",
      description: `Menerapkan review harga ${updatedProduct?.name || productId}. HPP referensi ${reviewItem.reference_cost_base}. ${changeDescription}`,
      reference_type: "PRODUCT",
      reference_id: productId,
    });

    const reviewAfter = await loadProductPriceReview(prisma, { productId });

    return res.json({
      message: "Harga jual berhasil diperbarui",
      product: updatedProduct,
      remaining_review: reviewAfter.items[0] || null,
    });
  } catch (error) {
    console.error("Failed to apply product price review:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal menerapkan review harga jual",
    });
  }
};

export const getProductDetail = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const product = (await prisma.products.findUnique({
      where: { id },
      include: {
        ...productInclude,
        stock_movements: {
          orderBy: { created_at: "desc" },
          take: 20,
        },
        child_components: {
          where: { is_active: true },
          include: {
            parent_product: {
              select: {
                id: true,
                sku: true,
                name: true,
                pump_type: true,
                is_active: true,
              },
            },
          },
        },
      },
    } as any)) as any;

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    const activeBatches = product.stock_batches.filter(isActiveBatch);
    const detailReferenceBatch = getReferenceBatchByHighestHpp(activeBatches);
    const purchasedHpp = isOwner(req)
      ? (await getLatestPurchasedHppMap([id])).get(id)
      : undefined;
    const detailMainCost = purchasedHpp
      ? purchasedHpp.main
      : detailReferenceBatch
        ? Number(detailReferenceBatch.cost_price || 0)
        : Number(product.cost_price || 0);

    const detailDefaultComponentCost = product.parent_components
      .filter((relation) => relation.included_on_purchase)
      .reduce(
        (sum, relation) =>
          sum +
          Number(relation.default_cost_amount || 0) *
            Number(relation.quantity || 1),
        0,
      );

    const detailComponentCost = purchasedHpp
      ? purchasedHpp.components
      : detailReferenceBatch
        ? getComponentCostPerUnit(detailReferenceBatch)
        : detailDefaultComponentCost;

    const formattedProduct = {
      ...formatProductWithReward(product),
      resolved_component_rules: mergeLoadedComponentRules({
        productId: product.id,
        productRules: product.parent_components || [],
        classificationRules:
          product.product_classification?.component_rules || [],
      }),
      active_batch_count: activeBatches.length,
      main_cost_price: detailMainCost,
      display_cost_price: detailMainCost + detailComponentCost,
      inventory_value: calculateInventoryValueFromBatches(activeBatches),
    };

    if (!isOwner(req)) {
      const {
        cost_price: _costPrice,
        stock_batches: _stockBatches,
        inventory_value: _InventoryValue,
        main_cost_price: _mainCostPrice,
        display_cost_price: _displayCostPrice,
        ...safeProduct
      } = formattedProduct;

      return res.json(sanitizeStaffResponse(sanitizeComponentsForStaff(safeProduct)));
    }

    res.json(formattedProduct);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch product detail" });
  }
};

export const getProductBatches = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can view HPP batches" });
    }

    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const product = await prisma.products.findUnique({
      where: { id },
      include: {
        categories: true,
        product_units: true,
      },
    });

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    const stockBatches = await prisma.stock_batches.findMany({
      where: {
        product_id: id,
        qty_remaining: { gt: 0 },
      },
      include: {
        component_stock_batches: true,
      },
      orderBy: [
        { created_at: "asc" },
        { id: "asc" },
      ],
    });

    const purchaseIds = Array.from(
      new Set(
        stockBatches
          .map((batch) => Number(batch.purchase_id || 0))
          .filter((purchaseId) => purchaseId > 0),
      ),
    );

    const purchases = purchaseIds.length
      ? await prisma.purchases.findMany({
          where: { id: { in: purchaseIds } },
          select: {
            id: true,
            supplier_invoice: true,
            created_at: true,
          },
        })
      : [];

    const purchaseMap = new Map(purchases.map((purchase) => [purchase.id, purchase]));

    const batches = stockBatches.map((batch) => {
      const componentBatches = getComponentBatches(batch).map((componentBatch) => ({
        stock_batch_id: componentBatch.id,
        product_id: componentBatch.product_id,
        product_component_id: componentBatch.product_component_id,
        qty_in: Number(componentBatch.qty_in || 0),
        qty_remaining: Number(componentBatch.qty_remaining || 0),
        cost_price: Number(componentBatch.cost_price || 0),
        total_cost:
          Number(componentBatch.qty_remaining || 0) *
          Number(componentBatch.cost_price || 0),
      }));

      const mainHpp = Number(batch.cost_price || 0);
      const componentHppPerUnit = getComponentCostPerUnit(batch);
      const finalHppPerUnit = mainHpp + componentHppPerUnit;
      const qtyRemaining = Number(batch.qty_remaining || 0);
      const purchase = batch.purchase_id
        ? purchaseMap.get(Number(batch.purchase_id))
        : null;

      return {
        stock_batch_id: batch.id,
        purchase_id: batch.purchase_id,
        purchase_item_id: batch.purchase_item_id,
        supplier_invoice: purchase?.supplier_invoice || "-",
        purchase_date: purchase?.created_at || batch.created_at,
        item_role: normalizeBatchRole(batch.item_role),
        qty_in: Number(batch.qty_in || 0),
        qty_remaining: qtyRemaining,
        main_hpp: mainHpp,
        component_hpp_per_unit: componentHppPerUnit,
        final_hpp_per_unit: finalHppPerUnit,
        // Nilai sisa batch = nilai fisik produk ini saja.
        // final_hpp_per_unit tetap dikirim sebagai informasi/acuan jual set,
        // tetapi tidak dipakai untuk Product Value agar komponen tidak double.
        inventory_value: qtyRemaining * mainHpp,
        parent_stock_batch_id: batch.parent_stock_batch_id,
        product_component_id: batch.product_component_id,
        components: componentBatches,
        created_at: batch.created_at,
      };
    });

    const activeBatchCount = batches.length;
    const totalStock = batches.reduce(
      (sum, batch) => sum + Number(batch.qty_remaining || 0),
      0,
    );
    const inventoryValue = batches.reduce(
      (sum, batch) => sum + Number(batch.inventory_value || 0),
      0,
    );

    const hppValues = batches.map((batch) => Number(batch.final_hpp_per_unit || 0));
    const minHpp = hppValues.length ? Math.min(...hppValues) : 0;
    const maxHpp = hppValues.length ? Math.max(...hppValues) : 0;
    const fifoNextHpp = batches[0]?.final_hpp_per_unit || 0;
    const weightedAvgHpp = totalStock > 0 ? inventoryValue / totalStock : 0;

    res.json({
      product: {
        id: product.id,
        sku: product.sku,
        name: product.name,
        base_unit: product.base_unit,
        stock_display_unit: product.stock_display_unit,
        category_name: product.categories?.name || null,
        stock: Number(product.stock || 0),
      },
      summary: {
        total_stock: totalStock,
        active_batch_count: activeBatchCount,
        min_hpp: minHpp,
        max_hpp: maxHpp,
        fifo_next_hpp: fifoNextHpp,
        weighted_avg_hpp: weightedAvgHpp,
        inventory_value: inventoryValue,
      },
      batches,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch product batches" });
  }
};

export const createProduct = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const {
      category_id,
      sku,
      name,
      item_type,
      track_stock,
      allow_custom_price,
      product_profile,
      measurement_type,
      base_unit,
      stock_display_unit,
      stock,
      cost_price,
      selling_price,
      min_stock,
      pump_type,
      classification_id,
      reward_mode,
      reward_amount_override,
      customer_price,
      units,
      components,
      control_box,
      opening_stock_enabled,
      sku_auto,
    } = req.body;

    const autoGenerateSku = toBoolean(sku_auto, !String(sku || "").trim());
    let cleanSku = String(sku || "").trim();
    const cleanName = String(name || "").trim();
    const normalizedItemType = normalizeProductItemType(item_type);
    const normalizedProductProfile = normalizeProductProfile(
      product_profile,
      normalizedItemType,
    );
    const normalizedMeasurementType = normalizeMeasurementType(
      measurement_type,
      normalizedProductProfile,
    );
    const isServiceProduct = normalizedItemType === "SERVICE";
    const shouldTrackStock = isServiceProduct
      ? false
      : toBoolean(track_stock, true);
    const allowCustomPrice = isServiceProduct
      ? toBoolean(allow_custom_price, true)
      : false;
    const cleanBaseUnit = isServiceProduct
      ? "LAYANAN"
      : String(base_unit || "").trim().toUpperCase();
    const cleanStockDisplayUnit = isServiceProduct
      ? "LAYANAN"
      : String(stock_display_unit || cleanBaseUnit)
          .trim()
          .toUpperCase();
    const normalizedPumpType = normalizeProductType(pump_type);

    const openingStockEnabled = isServiceProduct
      ? false
      : toBoolean(opening_stock_enabled, false);
    const requestedStockValue = isServiceProduct ? 0 : Number(stock || 0);
    const stockValue = openingStockEnabled ? requestedStockValue : 0;
    const minStockValue = isServiceProduct ? 0 : Number(min_stock || 0);
    const costPrice = isServiceProduct ? 0 : Number(cost_price || 0);
    const requestedGeneralPrice = Number(selling_price || 0);
    const requestedCustomerPrice = Math.max(Number(customer_price || 0), 0);

    if (!cleanName)
      return res.status(400).json({ message: "Nama produk wajib diisi" });

    const existingProductName = await findExistingProductByName(
      prisma,
      cleanName,
    );

    if (existingProductName) {
      return res
        .status(409)
        .json(productNameConflictResponse(existingProductName));
    }

    if (!cleanBaseUnit)
      return res.status(400).json({ message: "Satuan dasar wajib diisi" });
    if (requestedStockValue < 0)
      return res.status(400).json({ message: "Stok tidak boleh minus" });
    if (minStockValue < 0)
      return res.status(400).json({ message: "Minimum stok tidak boleh minus" });
    if (!isServiceProduct && costPrice <= 0)
      return res.status(400).json({ message: "Harga modal wajib diisi" });


    const normalizedProductUnits = isServiceProduct
      ? [
          {
            unit_name: "LAYANAN",
            conversion_qty: 1,
            selling_price: Math.max(requestedGeneralPrice, 0),
            customer_price: Math.max(requestedCustomerPrice, 0),
            is_sellable: true,
          },
        ]
      : normalizeUnits(
          units,
          cleanBaseUnit,
          requestedGeneralPrice,
          requestedCustomerPrice,
        );

    const baseUnitRecord = normalizedProductUnits.find(
      (unit) => unit.unit_name === cleanBaseUnit,
    );
    const firstSellableUnit = normalizedProductUnits.find(
      (unit) => unit.is_sellable,
    );

    const generalPrice =
      requestedGeneralPrice > 0
        ? requestedGeneralPrice
        : baseUnitRecord?.selling_price && baseUnitRecord.selling_price > 0
          ? baseUnitRecord.selling_price
          : firstSellableUnit
            ? firstSellableUnit.selling_price / firstSellableUnit.conversion_qty
            : 0;

    const registeredCustomerPrice =
      requestedCustomerPrice > 0
        ? requestedCustomerPrice
        : baseUnitRecord?.customer_price && baseUnitRecord.customer_price > 0
          ? baseUnitRecord.customer_price
          : 0;

    if (generalPrice <= 0 && !(isServiceProduct && allowCustomPrice)) {
      return res.status(400).json({
        message: isServiceProduct
          ? "Isi harga default jasa atau aktifkan harga yang dapat diubah di POS"
          : "Harga konsumen umum wajib tersedia pada minimal satu satuan",
      });
    }

    if (
      cleanStockDisplayUnit &&
      !normalizedProductUnits.some(
        (unit) => unit.unit_name === cleanStockDisplayUnit,
      )
    ) {
      return res.status(400).json({
        message: "Satuan tampilan stok tidak tersedia pada daftar satuan produk",
      });
    }

    const unitError = isServiceProduct
      ? null
      : validateUnitPrices({
          units: normalizedProductUnits,
          costPrice,
        });

    if (unitError) return res.status(400).json({ message: unitError });

    const normalizedAutoControlBox = isServiceProduct
      ? null
      : normalizeAutoControlBox(control_box);
    const autoControlBoxError = validateAutoControlBox(
      normalizedAutoControlBox,
    );

    if (autoControlBoxError) {
      return res.status(400).json({ message: autoControlBoxError });
    }

    const normalizedComponents = isServiceProduct
      ? []
      : normalizeComponents(components);

    if (normalizedAutoControlBox === null) {
      const componentError = await validateProductRelations({
        components: normalizedComponents,
      });

      if (componentError) {
        return res.status(400).json({ message: componentError });
      }
    }

    const product = await prisma.$transaction(async (tx) => {
      if (autoGenerateSku || !cleanSku) {
        cleanSku = (await getNextCategorySku(tx, category_id)).sku;
      }

      if (!cleanSku) {
        throw new Error("SKU wajib diisi");
      }

      const existingSku = await tx.products.findUnique({
        where: { sku: cleanSku },
      });

      if (existingSku) {
        throw new Error("Kode Barang / SKU sudah terdaftar");
      }

      const classification = isServiceProduct
        ? null
        : await getRequestedProductClassification(tx, {
            classificationId: classification_id,
            categoryId: category_id,
            legacyPumpType: normalizedPumpType,
          });
      const rewardPayload = isServiceProduct
        ? {
            rewardMode: "DISABLED",
            rewardAmountOverride: null,
            reward: {
              eligible: false,
              amount_per_unit: 0,
              source: "NONE",
              mode: "DISABLED",
            },
          }
        : buildProductRewardPayload({
            rewardMode: reward_mode,
            rewardAmountOverride: reward_amount_override,
            classification,
          });
      const effectivePumpType = isServiceProduct
        ? null
        : classification?.code || normalizedPumpType;

      const createdProduct = await tx.products.create({
        data: {
          category_id: category_id ? Number(category_id) : null,
          sku: cleanSku,
          name: cleanName,
          item_type: normalizedItemType,
          track_stock: shouldTrackStock,
          allow_custom_price: allowCustomPrice,
          product_profile: normalizedProductProfile,
          measurement_type: normalizedMeasurementType,
          base_unit: cleanBaseUnit,
          stock_display_unit: cleanStockDisplayUnit || cleanBaseUnit,
          stock: stockValue,
          cost_price: costPrice,
          selling_price: generalPrice,
          customer_price: registeredCustomerPrice,
          retail_price: generalPrice,
          min_stock: minStockValue,
          classification_id: classification?.id || null,
          pump_type: effectivePumpType,
          reward_mode: rewardPayload.rewardMode,
          reward_amount_override: rewardPayload.rewardAmountOverride,
          is_thr_eligible: rewardPayload.reward.eligible,
        },
      });

      await syncProductUnits(tx, createdProduct.id, normalizedProductUnits);

      if (normalizedAutoControlBox !== null) {
        await syncAutoControlBox(tx, {
          parentProductId: createdProduct.id,
          parentCategoryId: category_id ? Number(category_id) : null,
          parentSku: cleanSku,
          parentName: cleanName,
          config: normalizedAutoControlBox,
        });
      } else {
        await syncProductComponents(
          tx,
          createdProduct.id,
          normalizedComponents,
        );
      }

      if (openingStockEnabled && stockValue > 0) {
        await createManualStockBatchWithComponents(tx, {
          productId: createdProduct.id,
          productName: cleanName,
          qty: stockValue,
          costPrice,
          userId: (req as any).user?.id || null,
          referenceType: "OPENING_STOCK",
          referenceId: createdProduct.id,
          beforeStock: 0,
          afterStock: stockValue,
          notes: `Stok awal produk ${cleanName}`,
        });
      }

      return tx.products.findUnique({
        where: { id: createdProduct.id },
        include: productInclude,
      });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "CREATE_PRODUCT",
      description: `Membuat produk ${product?.name}`,
      reference_type: "PRODUCT",
      reference_id: product?.id || null,
    });

    res.status(201).json(
      product ? formatProductWithReward(product) : product,
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to create product",
    });
  }
};

export const convertProductToPackaged = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const baseUnit = String(req.body.base_unit || "").trim().toUpperCase();
    const packageUnit = String(req.body.package_unit || "").trim().toUpperCase();
    const conversionQty = Number(req.body.conversion_qty || 0);
    const allowHistoryMigration = toBoolean(
      req.body.allow_history_migration,
      false,
    );
    const baseSellingPrice = Math.max(Number(req.body.base_selling_price || 0), 0);
    const baseCustomerPrice = Math.max(Number(req.body.base_customer_price || 0), 0);
    const packageSellingPrice = Math.max(
      Number(req.body.package_selling_price || 0),
      0,
    );
    const packageCustomerPrice = Math.max(
      Number(req.body.package_customer_price || 0),
      0,
    );
    const requestedStockDisplayUnit = String(
      req.body.stock_display_unit || packageUnit,
    )
      .trim()
      .toUpperCase();

    if (!baseUnit || !packageUnit || baseUnit === packageUnit) {
      return res.status(400).json({
        message:
          "Satuan eceran dan satuan kemasan wajib diisi serta harus berbeda.",
      });
    }

    if (
      !Number.isFinite(conversionQty) ||
      !Number.isInteger(conversionQty) ||
      conversionQty <= 1
    ) {
      return res.status(400).json({
        message: "Isi per kemasan wajib berupa bilangan bulat lebih dari 1.",
      });
    }

    if (baseSellingPrice <= 0 || packageSellingPrice <= 0) {
      return res.status(400).json({
        message: "Harga jual eceran dan harga jual kemasan wajib lebih dari 0.",
      });
    }

    if (![baseUnit, packageUnit].includes(requestedStockDisplayUnit)) {
      return res.status(400).json({
        message: "Satuan tampilan stok harus memakai satuan eceran atau kemasan.",
      });
    }

    const product = await (prisma.products as any).findUnique({
      where: { id },
      include: {
        product_units: true,
        stock_batches: true,
      },
    });

    if (!product) {
      return res.status(404).json({ message: "Produk tidak ditemukan" });
    }

    const itemType = normalizeProductItemType(product.item_type);
    const currentProfile = normalizeProductProfile(
      product.product_profile,
      itemType,
    );
    const currentBaseUnit = String(product.base_unit || "")
      .trim()
      .toUpperCase();

    if (itemType !== "STOCK" || product.track_stock === false) {
      return res.status(409).json({
        code: "PRODUCT_CONVERSION_NOT_STOCK",
        message: "Hanya produk stok yang dapat dikonversi ke Kemasan & Eceran.",
      });
    }

    if (currentProfile !== "UNIT") {
      return res.status(409).json({
        code: "PRODUCT_CONVERSION_PROFILE_INVALID",
        message:
          "Konversi khusus ini hanya berlaku dari Per Item ke Kemasan & Eceran.",
      });
    }

    if (packageUnit !== currentBaseUnit) {
      return res.status(409).json({
        code: "PRODUCT_CONVERSION_PACKAGE_UNIT_MISMATCH",
        message: `Satuan kemasan harus sama dengan satuan lama produk, yaitu ${currentBaseUnit}.`,
      });
    }

    const [
      saleUsage,
      debtAdjustmentUsage,
      exchangeReturnUsage,
      exchangeNewUsage,
      supplierReturnUsage,
      legacyExchangeUsage,
      printUsage,
      purchaseUsage,
      componentUsage,
      classificationComponentUsage,
    ] = await Promise.all([
      prisma.sale_items.count({ where: { product_id: id } }),
      prisma.sale_debt_adjustment_items.count({ where: { product_id: id } }),
      prisma.exchange_return_items.count({ where: { product_id: id } }),
      prisma.exchange_new_items.count({ where: { product_id: id } }),
      prisma.supplier_return_items.count({ where: { product_id: id } }),
      (prisma as any).legacy_exchange_return_items.count({
        where: { product_id: id },
      }),
      prisma.sale_print_items.count({ where: { product_id: id } }),
      prisma.purchase_items.count({ where: { product_id: id } }),
      prisma.product_components.count({
        where: {
          OR: [{ parent_product_id: id }, { component_product_id: id }],
          is_active: true,
        },
      }),
      (prisma as any).product_classification_components.count({
        where: { component_product_id: id, is_active: true },
      }),
    ]);

    const historicalUsage = {
      sales: saleUsage,
      debt_adjustments: debtAdjustmentUsage,
      exchange_returns: exchangeReturnUsage,
      exchange_new_items: exchangeNewUsage,
      supplier_returns: supplierReturnUsage,
      legacy_exchanges: legacyExchangeUsage,
      print_items: printUsage,
      purchases: purchaseUsage,
    };
    const componentRelations = componentUsage + classificationComponentUsage;
    const hasHistoricalUsage = Object.values(historicalUsage).some(
      (value) => value > 0,
    );

    // Relasi komponen aktif tidak boleh dimigrasikan otomatis. Quantity pada rule
    // komponen mempunyai arti berbeda dari qty transaksi biasa dan perlu review khusus.
    if (componentRelations > 0) {
      return res.status(409).json({
        code: "PRODUCT_CONVERSION_ACTIVE_COMPONENT",
        message:
          "Produk masih dipakai sebagai produk utama/komponen aktif. Nonaktifkan atau ubah rule komponen terlebih dahulu sebelum konversi satuan.",
        usage: {
          ...historicalUsage,
          component_relations: componentRelations,
        },
      });
    }

    if (hasHistoricalUsage && !allowHistoryMigration) {
      return res.status(409).json({
        code: "PRODUCT_CONVERSION_HISTORY_CONFIRMATION_REQUIRED",
        message:
          "Produk memiliki histori. Centang konfirmasi migrasi histori agar Bubiq menormalisasi qty dasar dan HPP tanpa mengubah total transaksi, pembayaran, tanggal, atau invoice lama.",
        usage: historicalUsage,
      });
    }

    const factor = new Prisma.Decimal(conversionQty);
    const oldStock = new Prisma.Decimal(product.stock || 0);
    const oldMinimumStock = new Prisma.Decimal(product.min_stock || 0);
    const oldCostPrice = new Prisma.Decimal(product.cost_price || 0);
    const newStock = oldStock.mul(factor);
    const newMinimumStock = oldMinimumStock.mul(factor);
    const newCostPrice = oldCostPrice.div(factor);
    const userId = (req as any).user?.id || null;

    const convertedProduct = await prisma.$transaction(async (tx) => {
      // M4L: lock all historical sale rows in the same order before touching
      // product/batch history. Titipan conversion evidence must stay intact.
      const relatedSales = await tx.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT s.id FROM sales s
        WHERE EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.product_id = ${id})
           OR EXISTS (SELECT 1 FROM sale_print_items p WHERE p.sale_id = s.id AND p.product_id = ${id})
        ORDER BY s.id FOR UPDATE OF s
      `);
      const lockedSales = new Set(relatedSales.map(row => row.id));
      if (await hasThirdPartyProductHistory(tx, id)) throw new ThirdPartyCrossPathBlocked(
        "Konversi satuan produk dengan histori dana titipan memerlukan rekonsiliasi FIFO terpisah.");
      await tx.$queryRaw(Prisma.sql`SELECT id FROM products WHERE id = ${id} FOR UPDATE`);
      const [
        stockMovements,
        stockAdjustments,
        costReferences,
        purchaseItems,
        saleItems,
        saleDebtAdjustmentItems,
        exchangeNewItems,
        salePrintItems,
        supplierReturnItems,
        saleItemBatches,
        returnItemBatches,
        supplierReturnBatches,
        exchangeReturnItemBatches,
        exchangeNewItemBatches,
      ] = await Promise.all([
        tx.stock_movements.findMany({ where: { product_id: id } }),
        tx.stock_adjustments.findMany({
          where: { product_id: id },
          include: { batches: true },
        }),
        tx.product_cost_references.findMany({ where: { product_id: id } }),
        (tx.purchase_items as any).findMany({ where: { product_id: id } }),
        tx.sale_items.findMany({ where: { product_id: id } }),
        tx.sale_debt_adjustment_items.findMany({ where: { product_id: id } }),
        tx.exchange_new_items.findMany({ where: { product_id: id } }),
        tx.sale_print_items.findMany({ where: { product_id: id } }),
        tx.supplier_return_items.findMany({ where: { product_id: id } }),
        tx.sale_item_batches.findMany({ where: { product_id: id } }),
        tx.return_item_batches.findMany({ where: { product_id: id } }),
        tx.supplier_return_batches.findMany({ where: { product_id: id } }),
        tx.exchange_return_item_batches.findMany({ where: { product_id: id } }),
        tx.exchange_new_item_batches.findMany({ where: { product_id: id } }),
      ]);

      // Abort if a new related sale appeared since the sale locks were taken.
      // Do not acquire a new sale lock after the product lock.
      if ([...saleItems, ...salePrintItems].some(item => !lockedSales.has(item.sale_id))) {
        throw new ThirdPartyCrossPathBlocked("Histori produk berubah saat konversi; muat ulang dan coba lagi.");
      }

      // Semua stock batch—termasuk batch yang sudah habis—dinormalisasi supaya
      // retur transaksi lama tetap kembali ke batch dan HPP yang sama.
      for (const batch of product.stock_batches) {
        await tx.stock_batches.update({
          where: { id: batch.id },
          data: {
            qty_in: new Prisma.Decimal(batch.qty_in).mul(factor),
            qty_remaining: new Prisma.Decimal(batch.qty_remaining).mul(factor),
            cost_price: new Prisma.Decimal(batch.cost_price).div(factor),
          },
        });
      }

      for (const movement of stockMovements) {
        await tx.stock_movements.update({
          where: { id: movement.id },
          data: {
            qty: new Prisma.Decimal(movement.qty).mul(factor),
            before_stock:
              movement.before_stock === null
                ? null
                : new Prisma.Decimal(movement.before_stock).mul(factor),
            after_stock:
              movement.after_stock === null
                ? null
                : new Prisma.Decimal(movement.after_stock).mul(factor),
            notes: `${movement.notes || ""}${movement.notes ? " | " : ""}Normalisasi ${currentBaseUnit} ke ${baseUnit}; 1 ${packageUnit} = ${conversionQty} ${baseUnit}.`,
          },
        });
      }

      for (const adjustment of stockAdjustments) {
        await tx.stock_adjustments.update({
          where: { id: adjustment.id },
          data: {
            system_stock: new Prisma.Decimal(adjustment.system_stock).mul(factor),
            physical_stock: new Prisma.Decimal(adjustment.physical_stock).mul(factor),
            difference: new Prisma.Decimal(adjustment.difference).mul(factor),
            notes: `${adjustment.notes || ""}${adjustment.notes ? " | " : ""}Normalisasi satuan ${currentBaseUnit} ke ${baseUnit}.`,
          },
        });

        for (const adjustmentBatch of adjustment.batches) {
          await tx.stock_adjustment_batches.update({
            where: { id: adjustmentBatch.id },
            data: {
              qty: new Prisma.Decimal(adjustmentBatch.qty).mul(factor),
              cost_price: new Prisma.Decimal(adjustmentBatch.cost_price).div(factor),
            },
          });
        }
      }

      for (const reference of costReferences) {
        await tx.product_cost_references.update({
          where: { id: reference.id },
          data: {
            cost_amount: new Prisma.Decimal(reference.cost_amount).div(factor),
            notes: `${reference.notes || ""}${reference.notes ? " | " : ""}Dinormalisasi dari harga per ${packageUnit} ke harga per ${baseUnit}.`,
          },
        });
      }

      // Purchase tidak mempunyai snapshot unit. Karena base unit berubah ke PCS,
      // qty dan unit cost dinormalisasi, sedangkan total invoice tetap persis sama.
      for (const item of purchaseItems) {
        await (tx.purchase_items as any).update({
          where: { id: item.id },
          data: {
            qty: new Prisma.Decimal(item.qty).mul(factor),
            cost_price: new Prisma.Decimal(item.cost_price).div(factor),
            invoice_unit_cost:
              item.invoice_unit_cost === null
                ? null
                : new Prisma.Decimal(item.invoice_unit_cost).div(factor),
          },
        });
      }

      // Qty pada baris penjualan/exchange tetap dalam unit transaksi lama (PAK),
      // sedangkan converted_qty mengikuti base unit baru (PCS).
      for (const item of saleItems) {
        await tx.sale_items.update({
          where: { id: item.id },
          data: {
            converted_qty: new Prisma.Decimal(item.converted_qty).mul(factor),
          },
        });
      }

      for (const item of saleDebtAdjustmentItems) {
        await tx.sale_debt_adjustment_items.update({
          where: { id: item.id },
          data: {
            converted_qty: new Prisma.Decimal(item.converted_qty).mul(factor),
          },
        });
      }

      for (const item of exchangeNewItems) {
        await tx.exchange_new_items.update({
          where: { id: item.id },
          data: {
            converted_qty: new Prisma.Decimal(item.converted_qty).mul(factor),
          },
        });
      }

      // Supplier return juga tidak mempunyai unit snapshot sehingga qty-nya
      // dinormalisasi ke base unit baru; total rupiah tidak disentuh.
      for (const item of supplierReturnItems) {
        await tx.supplier_return_items.update({
          where: { id: item.id },
          data: {
            qty: new Prisma.Decimal(item.qty).mul(factor),
          },
        });
      }

      const scaleBatchAllocation = async (
        model:
          | typeof tx.sale_item_batches
          | typeof tx.return_item_batches
          | typeof tx.supplier_return_batches
          | typeof tx.exchange_return_item_batches
          | typeof tx.exchange_new_item_batches,
        row: { id: number; qty: Prisma.Decimal; cost_price: Prisma.Decimal },
      ) => {
        await (model as any).update({
          where: { id: row.id },
          data: {
            qty: new Prisma.Decimal(row.qty).mul(factor),
            cost_price: new Prisma.Decimal(row.cost_price).div(factor),
          },
        });
      };

      for (const row of saleItemBatches) {
        await scaleBatchAllocation(tx.sale_item_batches, row);
      }
      for (const row of returnItemBatches) {
        await scaleBatchAllocation(tx.return_item_batches, row);
      }
      for (const row of supplierReturnBatches) {
        await scaleBatchAllocation(tx.supplier_return_batches, row);
      }
      for (const row of exchangeReturnItemBatches) {
        await scaleBatchAllocation(tx.exchange_return_item_batches, row);
      }
      for (const row of exchangeNewItemBatches) {
        await scaleBatchAllocation(tx.exchange_new_item_batches, row);
      }

      await (tx.products as any).update({
        where: { id },
        data: {
          product_profile: "PACKAGED",
          measurement_type: null,
          base_unit: baseUnit,
          stock_display_unit: requestedStockDisplayUnit,
          stock: newStock,
          min_stock: newMinimumStock,
          cost_price: newCostPrice,
          selling_price: baseSellingPrice,
          retail_price: baseSellingPrice,
          customer_price: baseCustomerPrice,
        },
      });

      await syncProductUnits(tx, id, [
        {
          unit_name: baseUnit,
          conversion_qty: 1,
          selling_price: baseSellingPrice,
          customer_price: baseCustomerPrice,
          is_sellable: true,
        },
        {
          unit_name: packageUnit,
          conversion_qty: conversionQty,
          selling_price: packageSellingPrice,
          customer_price: packageCustomerPrice,
          is_sellable: true,
        },
      ]);

      const packageUnitRecord = await tx.product_units.findFirst({
        where: {
          product_id: id,
          unit_name: packageUnit,
        },
        orderBy: { id: "asc" },
      });

      if (!packageUnitRecord) {
        throw new Error(`Unit kemasan ${packageUnit} gagal dibuat/ditemukan.`);
      }

      // Record historis UNIT lama kadang belum menyimpan product_unit_id.
      // Tetapkan ke PAK agar invoice lama tetap tampil sebagai 1 PAK, bukan 1 PCS.
      await tx.sale_items.updateMany({
        where: { product_id: id, product_unit_id: null },
        data: { product_unit_id: packageUnitRecord.id },
      });
      await tx.sale_debt_adjustment_items.updateMany({
        where: { product_id: id, product_unit_id: null },
        data: { product_unit_id: packageUnitRecord.id },
      });
      await tx.exchange_new_items.updateMany({
        where: { product_id: id, product_unit_id: null },
        data: { product_unit_id: packageUnitRecord.id },
      });
      await tx.sale_print_items.updateMany({
        where: { product_id: id, product_unit_id: null },
        data: { product_unit_id: packageUnitRecord.id },
      });

      await tx.stock_movements.create({
        data: {
          product_id: id,
          user_id: userId,
          reference_type: "PRODUCT_UNIT_CONVERSION",
          reference_id: id,
          movement_type: "CONVERSION",
          qty: 0,
          before_stock: newStock,
          after_stock: newStock,
          notes:
            `Konversi cara jual pada produk yang sama: ${oldStock.toString()} ${packageUnit} ` +
            `menjadi ${newStock.toString()} ${baseUnit}; 1 ${packageUnit} = ${conversionQty} ${baseUnit}. ` +
            `Total transaksi dan nilai inventory tidak diubah.`,
        },
      });

      return tx.products.findUnique({
        where: { id },
        include: productInclude,
      });
    });

    await createActivityLog({
      user_id: userId,
      action: "CONVERT_PRODUCT_TO_PACKAGED_WITH_HISTORY",
      description:
        `Konversi in-place ${product.name} dari Per Item (${oldStock.toString()} ${packageUnit}) ` +
        `menjadi Kemasan & Eceran (${newStock.toString()} ${baseUnit}); ` +
        `1 ${packageUnit} = ${conversionQty} ${baseUnit}. ` +
        `Histori qty dasar/HPP dinormalisasi; total transaksi, invoice, pembayaran, dan tanggal tetap.`,
      reference_type: "PRODUCT",
      reference_id: id,
    });

    return res.json({
      message:
        `${product.name} berhasil dikonversi pada produk yang sama. ` +
        `Stok sekarang ${newStock.toString()} ${baseUnit} atau ${oldStock.toString()} ${packageUnit}.`,
      product: convertedProduct
        ? formatProductWithReward(convertedProduct)
        : convertedProduct,
      conversion: {
        old_profile: currentProfile,
        new_profile: "PACKAGED",
        old_stock: oldStock.toString(),
        old_unit: packageUnit,
        new_stock: newStock.toString(),
        new_base_unit: baseUnit,
        conversion_qty: conversionQty,
        historical_usage: historicalUsage,
        inventory_value_before: oldStock.mul(oldCostPrice).toString(),
        inventory_value_after: newStock.mul(newCostPrice).toString(),
      },
    });
  } catch (error) {
    if (error instanceof ThirdPartyCrossPathBlocked) {
      return res.status(409).json({ code: error.code, message: error.message });
    }
    console.error("Failed to convert product to packaged:", error);

    return res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Gagal mengonversi produk ke Kemasan & Eceran",
    });
  }
};

export const updateProduct = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const {
      category_id,
      sku,
      name,
      item_type,
      track_stock,
      allow_custom_price,
      product_profile,
      measurement_type,
      base_unit,
      stock_display_unit,
      stock,
      cost_price,
      selling_price,
      min_stock,
      pump_type,
      classification_id,
      reward_mode,
      reward_amount_override,
      customer_price,
      is_active,
      units,
      components,
      control_box,
    } = req.body;

    const cleanSku = String(sku || "").trim();
    const cleanName = String(name || "").trim();
    const requestedItemType = normalizeProductItemType(item_type);
    const normalizedPumpType = normalizeProductType(pump_type);

    const existingProduct = await prisma.products.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        stock: true,
        category_id: true,
        classification_id: true,
        reward_mode: true,
        reward_amount_override: true,
        pump_type: true,
        item_type: true,
        track_stock: true,
        allow_custom_price: true,
        product_profile: true,
        measurement_type: true,
      },
    });

    if (!existingProduct) {
      return res.status(404).json({ message: "Produk tidak ditemukan" });
    }

    const existingItemType = normalizeProductItemType(
      existingProduct.item_type,
    );
    const normalizedItemType =
      item_type === undefined ? existingItemType : requestedItemType;

    if (normalizedItemType !== existingItemType) {
      return res.status(409).json({
        code: "PRODUCT_ITEM_TYPE_LOCKED",
        message:
          "Jenis item tidak dapat diubah setelah produk dibuat agar stok, batch, dan histori transaksi tetap aman. Buat item baru dengan jenis yang benar.",
      });
    }

    const existingProductProfile = normalizeProductProfile(
      existingProduct.product_profile,
      existingItemType,
    );
    const normalizedProductProfile = normalizeProductProfile(
      product_profile === undefined
        ? existingProductProfile
        : product_profile,
      normalizedItemType,
    );
    const existingMeasurementType = normalizeMeasurementType(
      existingProduct.measurement_type,
      existingProductProfile,
    );
    const normalizedMeasurementType = normalizeMeasurementType(
      measurement_type === undefined
        ? existingMeasurementType
        : measurement_type,
      normalizedProductProfile,
    );

    if (normalizedProductProfile !== existingProductProfile) {
      return res.status(409).json({
        code: "PRODUCT_PROFILE_LOCKED",
        message:
          "Cara jual produk tidak dapat diubah setelah produk dibuat agar stok, satuan, dan histori tetap aman. Buat produk baru atau gunakan proses migrasi khusus.",
      });
    }

    if (
      existingProductProfile === "MEASURED" &&
      normalizedMeasurementType !== existingMeasurementType
    ) {
      return res.status(409).json({
        code: "PRODUCT_MEASUREMENT_LOCKED",
        message:
          "Jenis ukuran produk tidak dapat diubah setelah produk dibuat agar nilai stok lama tidak berubah arti.",
      });
    }

    const isServiceProduct = normalizedItemType === "SERVICE";
    const shouldTrackStock = isServiceProduct
      ? false
      : toBoolean(track_stock, existingProduct.track_stock !== false);
    const allowCustomPrice = isServiceProduct
      ? toBoolean(
          allow_custom_price,
          existingProduct.allow_custom_price !== false,
        )
      : false;
    const cleanBaseUnit = isServiceProduct
      ? "LAYANAN"
      : String(base_unit || "").trim().toUpperCase();
    const cleanStockDisplayUnit = isServiceProduct
      ? "LAYANAN"
      : String(stock_display_unit || cleanBaseUnit)
          .trim()
          .toUpperCase();

    const stockValue = isServiceProduct ? 0 : Number(stock || 0);
    const minStockValue = isServiceProduct ? 0 : Number(min_stock || 0);
    const costPrice = isServiceProduct ? 0 : Number(cost_price || 0);
    const requestedGeneralPrice = Number(selling_price || 0);
    const requestedCustomerPrice = Math.max(Number(customer_price || 0), 0);

    if (!cleanSku) return res.status(400).json({ message: "SKU wajib diisi" });
    if (!cleanName)
      return res.status(400).json({ message: "Nama produk wajib diisi" });

    const existingProductName = await findExistingProductByName(
      prisma,
      cleanName,
      id,
    );

    if (existingProductName) {
      return res
        .status(409)
        .json(productNameConflictResponse(existingProductName));
    }

    if (!cleanBaseUnit)
      return res.status(400).json({ message: "Satuan dasar wajib diisi" });
    if (stockValue < 0)
      return res.status(400).json({ message: "Stok tidak boleh minus" });
    if (minStockValue < 0)
      return res.status(400).json({ message: "Minimum stok tidak boleh minus" });
    if (!isServiceProduct && costPrice <= 0)
      return res.status(400).json({ message: "Harga modal wajib diisi" });

    const existingSku = await prisma.products.findFirst({
      where: {
        sku: cleanSku,
        NOT: { id },
      },
    });

    if (existingSku) {
      return res.status(400).json({
        message: "Kode Barang / SKU sudah terdaftar",
      });
    }

    const normalizedProductUnits = isServiceProduct
      ? [
          {
            unit_name: "LAYANAN",
            conversion_qty: 1,
            selling_price: Math.max(requestedGeneralPrice, 0),
            customer_price: Math.max(requestedCustomerPrice, 0),
            is_sellable: true,
          },
        ]
      : normalizeUnits(
          units,
          cleanBaseUnit,
          requestedGeneralPrice,
          requestedCustomerPrice,
        );

    const baseUnitRecord = normalizedProductUnits.find(
      (unit) => unit.unit_name === cleanBaseUnit,
    );
    const firstSellableUnit = normalizedProductUnits.find(
      (unit) => unit.is_sellable,
    );

    const generalPrice =
      requestedGeneralPrice > 0
        ? requestedGeneralPrice
        : baseUnitRecord?.selling_price && baseUnitRecord.selling_price > 0
          ? baseUnitRecord.selling_price
          : firstSellableUnit
            ? firstSellableUnit.selling_price / firstSellableUnit.conversion_qty
            : 0;

    const registeredCustomerPrice =
      requestedCustomerPrice > 0
        ? requestedCustomerPrice
        : baseUnitRecord?.customer_price && baseUnitRecord.customer_price > 0
          ? baseUnitRecord.customer_price
          : 0;

    if (generalPrice <= 0 && !(isServiceProduct && allowCustomPrice)) {
      return res.status(400).json({
        message: isServiceProduct
          ? "Isi harga default jasa atau aktifkan harga yang dapat diubah di POS"
          : "Harga konsumen umum wajib tersedia pada minimal satu satuan",
      });
    }

    if (
      cleanStockDisplayUnit &&
      !normalizedProductUnits.some(
        (unit) => unit.unit_name === cleanStockDisplayUnit,
      )
    ) {
      return res.status(400).json({
        message: "Satuan tampilan stok tidak tersedia pada daftar satuan produk",
      });
    }

    const unitError = isServiceProduct
      ? null
      : validateUnitPrices({
          units: normalizedProductUnits,
          costPrice,
        });

    if (unitError) return res.status(400).json({ message: unitError });

    const normalizedAutoControlBox = isServiceProduct
      ? null
      : normalizeAutoControlBox(control_box);
    const autoControlBoxError = validateAutoControlBox(
      normalizedAutoControlBox,
    );

    if (autoControlBoxError) {
      return res.status(400).json({ message: autoControlBoxError });
    }

    const normalizedComponents = isServiceProduct
      ? []
      : normalizeComponents(components);

    if (normalizedAutoControlBox === null) {
      const componentError = await validateProductRelations({
        productId: id,
        components: normalizedComponents,
      });

      if (componentError) {
        return res.status(400).json({ message: componentError });
      }
    }

    const currentStock = roundStockQty(existingProduct.stock);
    const stockIncrease = roundStockQty(stockValue - currentStock);

    const product = await prisma.$transaction(async (tx) => {
      const classification = isServiceProduct
        ? null
        : await getRequestedProductClassification(tx, {
            classificationId:
              classification_id === undefined
                ? existingProduct.classification_id
                : classification_id,
            categoryId: category_id,
            legacyPumpType:
              classification_id === undefined &&
              !existingProduct.classification_id
                ? normalizedPumpType || existingProduct.pump_type
                : normalizedPumpType,
          });
      const rewardPayload = isServiceProduct
        ? {
            rewardMode: "DISABLED",
            rewardAmountOverride: null,
            reward: {
              eligible: false,
              amount_per_unit: 0,
              source: "NONE",
              mode: "DISABLED",
            },
          }
        : buildProductRewardPayload({
            rewardMode:
              reward_mode === undefined
                ? existingProduct.reward_mode
                : reward_mode,
            rewardAmountOverride:
              reward_amount_override === undefined
                ? existingProduct.reward_amount_override
                : reward_amount_override,
            classification,
          });
      const effectivePumpType = isServiceProduct
        ? null
        : classification?.code || normalizedPumpType;

      await tx.products.update({
        where: { id },
        data: {
          category_id: category_id ? Number(category_id) : null,
          sku: cleanSku,
          name: cleanName,
          item_type: normalizedItemType,
          track_stock: shouldTrackStock,
          allow_custom_price: allowCustomPrice,
          product_profile: normalizedProductProfile,
          measurement_type: normalizedMeasurementType,
          base_unit: cleanBaseUnit,
          stock_display_unit: cleanStockDisplayUnit || cleanBaseUnit,
          stock: stockValue,
          cost_price: costPrice,
          selling_price: generalPrice,
          customer_price: registeredCustomerPrice,
          retail_price: generalPrice,
          classification_id: classification?.id || null,
          pump_type: effectivePumpType,
          reward_mode: rewardPayload.rewardMode,
          reward_amount_override: rewardPayload.rewardAmountOverride,
          is_thr_eligible: rewardPayload.reward.eligible,
          min_stock: minStockValue,
          ...(typeof is_active === "boolean" ? { is_active } : {}),
        },
      });

      await syncProductUnits(tx, id, normalizedProductUnits);

      if (normalizedAutoControlBox !== null) {
        await syncAutoControlBox(tx, {
          parentProductId: id,
          parentCategoryId: category_id ? Number(category_id) : null,
          parentSku: cleanSku,
          parentName: cleanName,
          config: normalizedAutoControlBox,
        });
      } else {
        await syncProductComponents(tx, id, normalizedComponents);
      }

      if (!isServiceProduct && stockIncrease > 0) {
        await createManualStockBatchWithComponents(tx, {
          productId: id,
          productName: cleanName,
          qty: stockIncrease,
          costPrice,
          userId: (req as any).user?.id || null,
          referenceType: "MANUAL_STOCK_IN",
          referenceId: id,
          beforeStock: currentStock,
          afterStock: stockValue,
          notes: `Tambah stok manual produk ${cleanName}`,
        });
      }

      return tx.products.findUnique({
        where: { id },
        include: productInclude,
      });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "UPDATE_PRODUCT",
      description: `Update produk ${product?.name}`,
      reference_type: "PRODUCT",
      reference_id: id,
    });

    res.json(product ? formatProductWithReward(product) : product);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to update product",
    });
  }
};

export const deleteProduct = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID produk tidak valid" });
    }

    const product = await prisma.products.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        sku: true,
        stock: true,
      },
    });

    if (!product) {
      return res.status(404).json({ message: "Produk tidak ditemukan" });
    }

    const [
      usedAsComponent,
      usedAsClassificationComponent,
      saleUsage,
      purchaseUsage,
      returnBatchUsage,
      supplierReturnItemUsage,
      supplierReturnBatchUsage,
      debtAdjustmentUsage,
      exchangeReturnUsage,
      exchangeReturnBatchUsage,
      exchangeNewUsage,
      exchangeNewBatchUsage,
      stockAdjustmentUsage,
      printSnapshotUsage,
    ] = await Promise.all([
      prisma.product_components.findFirst({
        where: { component_product_id: id },
        include: {
          parent_product: {
            select: { name: true },
          },
        },
      }),
      prisma.$queryRaw<
        Array<{ id: number; classification_name: string }>
      >(Prisma.sql`
        SELECT
          pcc.id,
          pc.name AS classification_name
        FROM product_classification_components pcc
        JOIN product_classifications pc
          ON pc.id = pcc.classification_id
        WHERE pcc.component_product_id = ${id}
        LIMIT 1
      `).then((rows) => rows[0] || null),
      prisma.sale_items.count({ where: { product_id: id } }),
      prisma.purchase_items.count({ where: { product_id: id } }),
      prisma.return_item_batches.count({ where: { product_id: id } }),
      prisma.supplier_return_items.count({ where: { product_id: id } }),
      prisma.supplier_return_batches.count({ where: { product_id: id } }),
      prisma.sale_debt_adjustment_items.count({ where: { product_id: id } }),
      prisma.exchange_return_items.count({ where: { product_id: id } }),
      prisma.exchange_return_item_batches.count({ where: { product_id: id } }),
      prisma.exchange_new_items.count({ where: { product_id: id } }),
      prisma.exchange_new_item_batches.count({ where: { product_id: id } }),
      prisma.stock_adjustments.count({ where: { product_id: id } }),
      prisma.sale_print_items.count({ where: { product_id: id } }),
    ]);

    if (usedAsComponent) {
      return res.status(400).json({
        code: "PRODUCT_IS_COMPONENT",
        message: `Produk masih dipakai sebagai komponen "${usedAsComponent.parent_product.name}". Lepaskan relasi komponennya terlebih dahulu.`,
      });
    }

    if (usedAsClassificationComponent) {
      return res.status(400).json({
        code: "PRODUCT_IS_CLASSIFICATION_COMPONENT",
        message: `Produk masih dipakai oleh aturan komponen klasifikasi "${usedAsClassificationComponent.classification_name}". Lepaskan rule tersebut terlebih dahulu.`,
      });
    }

    const businessUsageCount =
      saleUsage +
      purchaseUsage +
      returnBatchUsage +
      supplierReturnItemUsage +
      supplierReturnBatchUsage +
      debtAdjustmentUsage +
      exchangeReturnUsage +
      exchangeReturnBatchUsage +
      exchangeNewUsage +
      exchangeNewBatchUsage +
      stockAdjustmentUsage +
      printSnapshotUsage;

    if (businessUsageCount > 0) {
      return res.status(400).json({
        code: "PRODUCT_HAS_BUSINESS_HISTORY",
        message:
          "Produk tidak bisa dihapus karena sudah digunakan pada penjualan, pembelian, retur, exchange, penyesuaian stok, atau dokumen transaksi. Gunakan Nonaktifkan agar histori tetap aman.",
      });
    }

    const directBatches = await prisma.stock_batches.findMany({
      where: { product_id: id },
      select: {
        id: true,
        qty_in: true,
        qty_remaining: true,
        supplier_id: true,
        purchase_id: true,
        purchase_item_id: true,
      },
      orderBy: { id: "asc" },
    });

    if (
      directBatches.some(
        (batch) =>
          batch.supplier_id !== null ||
          batch.purchase_id !== null ||
          batch.purchase_item_id !== null,
      )
    ) {
      return res.status(400).json({
        code: "PRODUCT_HAS_PURCHASE_BATCH",
        message:
          "Produk memiliki batch yang berasal dari pembelian supplier sehingga tidak boleh dihapus. Gunakan Nonaktifkan.",
      });
    }

    const directBatchIds = directBatches.map((batch) => batch.id);
    const componentBatches = directBatchIds.length
      ? await prisma.stock_batches.findMany({
          where: {
            parent_stock_batch_id: { in: directBatchIds },
          },
          select: {
            id: true,
            product_id: true,
            qty_in: true,
            qty_remaining: true,
          },
          orderBy: { id: "asc" },
        })
      : [];

    const allBatchIds = [
      ...directBatchIds,
      ...componentBatches.map((batch) => batch.id),
    ];

    if (allBatchIds.length > 0) {
      const [
        saleBatchUsage,
        returnUsage,
        supplierReturnUsage,
        exchangeReturnBatchUsageCount,
        exchangeNewBatchUsageCount,
        adjustmentBatchUsage,
        nestedComponentBatch,
      ] = await Promise.all([
        prisma.sale_item_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.return_item_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.supplier_return_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.exchange_return_item_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.exchange_new_item_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.stock_adjustment_batches.count({
          where: { stock_batch_id: { in: allBatchIds } },
        }),
        prisma.stock_batches.findFirst({
          where: {
            parent_stock_batch_id: {
              in: componentBatches.map((batch) => batch.id),
            },
          },
          select: { id: true },
        }),
      ]);

      if (
        saleBatchUsage +
          returnUsage +
          supplierReturnUsage +
          exchangeReturnBatchUsageCount +
          exchangeNewBatchUsageCount +
          adjustmentBatchUsage >
          0 ||
        nestedComponentBatch
      ) {
        return res.status(400).json({
          code: "PRODUCT_BATCH_ALREADY_USED",
          message:
            "Batch produk sudah pernah dipakai atau disesuaikan sehingga produk tidak boleh dihapus. Gunakan Nonaktifkan.",
        });
      }
    }

    const hasChangedBatchQty = [...directBatches, ...componentBatches].some(
      (batch) =>
        Math.abs(Number(batch.qty_in || 0) - Number(batch.qty_remaining || 0)) >
        0.000001,
    );

    if (hasChangedBatchQty) {
      return res.status(400).json({
        code: "PRODUCT_BATCH_QTY_CHANGED",
        message:
          "Jumlah sisa batch sudah berubah sehingga penghapusan permanen dibatalkan untuk menjaga stok. Gunakan Nonaktifkan.",
      });
    }

    const productMovements = await prisma.stock_movements.findMany({
      where: { product_id: id },
      select: {
        id: true,
        reference_type: true,
        reference_id: true,
      },
    });

    const removableReferenceTypes = new Set([
      "OPENING_STOCK",
      "MANUAL_STOCK_IN",
    ]);

    const hasNonRemovableMovement = productMovements.some(
      (movement) =>
        !removableReferenceTypes.has(
          String(movement.reference_type || "").toUpperCase(),
        ) || movement.reference_id !== id,
    );

    if (hasNonRemovableMovement) {
      return res.status(400).json({
        code: "PRODUCT_HAS_STOCK_HISTORY",
        message:
          "Produk memiliki mutasi stok selain stok awal/tambah stok otomatis. Gunakan Nonaktifkan agar histori tidak rusak.",
      });
    }

    const componentRollbackByProduct = new Map<number, number>();

    for (const batch of componentBatches) {
      componentRollbackByProduct.set(
        batch.product_id,
        (componentRollbackByProduct.get(batch.product_id) || 0) +
          Number(batch.qty_remaining || 0),
      );
    }

    await prisma.$transaction(async (tx) => {
      for (const [componentProductId, rollbackQty] of componentRollbackByProduct) {
        const componentProduct = await tx.products.findUnique({
          where: { id: componentProductId },
          select: { id: true, name: true, stock: true },
        });

        if (!componentProduct) {
          throw new Error(
            `Produk komponen ID ${componentProductId} tidak ditemukan`,
          );
        }

        const currentStock = Number(componentProduct.stock || 0);

        if (currentStock + 0.000001 < rollbackQty) {
          throw new Error(
            `Stok komponen "${componentProduct.name}" lebih kecil dari stok yang harus dikembalikan. Penghapusan dibatalkan.`,
          );
        }

        await tx.products.update({
          where: { id: componentProductId },
          data: {
            stock: Math.max(currentStock - rollbackQty, 0),
          },
        });
      }

      if (componentRollbackByProduct.size > 0) {
        await tx.stock_movements.deleteMany({
          where: {
            product_id: {
              in: [...componentRollbackByProduct.keys()],
            },
            reference_type: {
              in: ["OPENING_STOCK", "MANUAL_STOCK_IN"],
            },
            reference_id: id,
          },
        });
      }

      await tx.stock_movements.deleteMany({
        where: { product_id: id },
      });

      if (componentBatches.length > 0) {
        await tx.stock_batches.deleteMany({
          where: {
            id: { in: componentBatches.map((batch) => batch.id) },
          },
        });
      }

      if (directBatchIds.length > 0) {
        await tx.stock_batches.deleteMany({
          where: { id: { in: directBatchIds } },
        });
      }

      // Relasi parent dapat dihapus karena transaksi belum pernah memakai
      // produk ini. Produk yang dipakai sebagai component sudah ditolak di atas.
      await tx.product_components.deleteMany({
        where: { parent_product_id: id },
      });

      await tx.products.delete({ where: { id } });
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: "DELETE_UNUSED_PRODUCT",
      description: `Menghapus permanen produk salah input ${product.name} (${product.sku}) beserta batch stok awal yang belum pernah dipakai`,
      reference_type: "PRODUCT",
      reference_id: id,
    });

    res.json({
      message: `Produk "${product.name}" berhasil dihapus permanen. Batch stok awal yang belum pernah dipakai juga dibersihkan.`,
      deleted_product: {
        id: product.id,
        name: product.name,
        sku: product.sku,
      },
      deleted_batches: directBatches.length + componentBatches.length,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to delete product",
    });
  }
};

export const updateProductStatus = async (req: Request, res: Response) => {
  try {
    if (!isOwner(req)) {
      return res.status(403).json({ message: "Only owner can manage products" });
    }

    const id = Number(req.params.id);
    const { is_active } = req.body;

    if (typeof is_active !== "boolean") {
      return res.status(400).json({ message: "Status produk tidak valid" });
    }

    if (!is_active) {
      const activeParentRelation = await prisma.product_components.findFirst({
        where: {
          component_product_id: id,
          is_active: true,
        },
        include: {
          parent_product: {
            select: { name: true },
          },
        },
      });

      if (activeParentRelation) {
        return res.status(400).json({
          message: `Produk masih dipakai sebagai komponen ${activeParentRelation.parent_product.name}. Lepaskan relasinya sebelum menonaktifkan produk.`,
        });
      }
    }

    const product = await prisma.products.update({
      where: { id },
      data: { is_active },
    });

    await createActivityLog({
      user_id: (req as any).user?.id || null,
      action: is_active ? "ACTIVATE_PRODUCT" : "DEACTIVATE_PRODUCT",
      description: `${is_active ? "Mengaktifkan" : "Menonaktifkan"} produk ${product.name}`,
      reference_type: "PRODUCT",
      reference_id: product.id,
    });

    res.json(product);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Failed to update product status",
    });
  }
};
