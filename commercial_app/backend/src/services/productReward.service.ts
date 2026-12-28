import { Prisma } from "@prisma/client";

export const PRODUCT_REWARD_MODES = [
  "INHERIT",
  "ENABLED",
  "DISABLED",
] as const;

export type ProductRewardMode = (typeof PRODUCT_REWARD_MODES)[number];

export type ProductRewardSource =
  | "PRODUCT_OVERRIDE"
  | "CLASSIFICATION"
  | "DISABLED"
  | "NONE";

export type ProductRewardSnapshot = {
  mode: ProductRewardMode;
  amount_per_unit: number;
  eligible: boolean;
  source: ProductRewardSource;
};

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeProductRewardMode(
  value?: unknown,
): ProductRewardMode {
  const normalized = String(value || "INHERIT")
    .trim()
    .toUpperCase();

  return PRODUCT_REWARD_MODES.includes(
    normalized as ProductRewardMode,
  )
    ? (normalized as ProductRewardMode)
    : "INHERIT";
}

export function normalizeRewardAmount(value?: unknown) {
  return Math.max(toNumber(value), 0);
}

export function resolveProductReward(product: {
  reward_mode?: string | null;
  reward_amount_override?: Prisma.Decimal | number | string | null;
  product_classification?: {
    reward_enabled?: boolean | null;
    reward_amount?: Prisma.Decimal | number | string | null;
  } | null;
  // Legacy fallback hanya digunakan bila migration belum dijalankan sempurna.
  is_thr_eligible?: boolean | null;
}): ProductRewardSnapshot {
  const hasExplicitRewardMode =
    typeof product.reward_mode === "string" &&
    product.reward_mode.trim().length > 0;
  const mode = normalizeProductRewardMode(product.reward_mode);

  if (mode === "DISABLED") {
    return {
      mode,
      amount_per_unit: 0,
      eligible: false,
      source: "DISABLED",
    };
  }

  if (mode === "ENABLED") {
    const amount = normalizeRewardAmount(
      product.reward_amount_override,
    );

    return {
      mode,
      amount_per_unit: amount,
      eligible: amount > 0,
      source: amount > 0 ? "PRODUCT_OVERRIDE" : "NONE",
    };
  }

  const classificationAmount = product.product_classification
    ?.reward_enabled
    ? normalizeRewardAmount(
        product.product_classification.reward_amount,
      )
    : 0;

  if (classificationAmount > 0) {
    return {
      mode,
      amount_per_unit: classificationAmount,
      eligible: true,
      source: "CLASSIFICATION",
    };
  }

  // Fallback hanya untuk object legacy yang benar-benar belum mempunyai field
  // reward_mode. Setelah migration, classification/override adalah source of truth.
  if (!hasExplicitRewardMode && product.is_thr_eligible) {
    return {
      mode,
      amount_per_unit: 10_000,
      eligible: true,
      source: "PRODUCT_OVERRIDE",
    };
  }

  return {
    mode,
    amount_per_unit: 0,
    eligible: false,
    source: "NONE",
  };
}

export function buildLegacyRewardFields(snapshot: ProductRewardSnapshot) {
  return {
    is_thr_eligible: snapshot.eligible,
  };
}
