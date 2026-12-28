export type ProductTypeValue =
  | "SUMUR_DANGKAL"
  | "SEMI_JET"
  | "JET_PUMP"
  | "SATELIT"
  | "MOTOR_SATELIT";

export type ProfitAmountRule = {
  fixed?: number;
  percent?: number;
  minimum?: number;
};

export type PriceTierRule = {
  min_cost?: number;
  max_cost_inclusive?: number;
  customer_profit: ProfitAmountRule;
  retail_profit: ProfitAmountRule;
};

export type ProductTypeBusinessRule = {
  value: ProductTypeValue;
  label: string;
  description: string;
  thr_amount_per_unit: number;
  profit_guard: {
    type: "MIN_PROFIT_PER_UNIT";
    amount: number;
    min_unit_revenue?: number;
  } | null;
  price_review: {
    strategy: "PROFIT_TIERS";
    tiers: PriceTierRule[];
  };
};

export const BUSINESS_RULES_VERSION = "2026-07-13.2";

export const GENERAL_BUSINESS_RULES = {
  legacy_thr_amount_per_unit: 0,
  profit_guard_min_margin_percent: 20,
  price_review_customer_margin_percent: 15,
  price_review_retail_margin_percent: 20,
} as const;

export const PRODUCT_TYPE_RULES: readonly ProductTypeBusinessRule[] = [
  {
    value: "SUMUR_DANGKAL",
    label: "Sumur Dangkal",
    description: "Pompa rumah tangga untuk sumur dangkal",
    thr_amount_per_unit: 0,
    profit_guard: {
      type: "MIN_PROFIT_PER_UNIT",
      amount: 200_000,
      min_unit_revenue: 1_000_000,
    },
    price_review: {
      strategy: "PROFIT_TIERS",
      tiers: [
        {
          max_cost_inclusive: 600_000,
          customer_profit: { fixed: 75_000 },
          retail_profit: { fixed: 100_000 },
        },
        {
          min_cost: 600_000.01,
          customer_profit: { fixed: 100_000 },
          retail_profit: { fixed: 150_000 },
        },
      ],
    },
  },
  {
    value: "SEMI_JET",
    label: "Semi Jet",
    description: "Pompa semi jet",
    thr_amount_per_unit: 0,
    profit_guard: {
      type: "MIN_PROFIT_PER_UNIT",
      amount: 200_000,
      min_unit_revenue: 1_000_000,
    },
    price_review: {
      strategy: "PROFIT_TIERS",
      tiers: [
        {
          max_cost_inclusive: 999_999.99,
          customer_profit: { fixed: 75_000 },
          retail_profit: { fixed: 150_000 },
        },
        {
          min_cost: 1_000_000,
          max_cost_inclusive: 1_999_999.99,
          customer_profit: { fixed: 175_000 },
          retail_profit: { fixed: 350_000 },
        },
        {
          min_cost: 2_000_000,
          customer_profit: { percent: 15, minimum: 300_000 },
          retail_profit: { percent: 25 },
        },
      ],
    },
  },
  {
    value: "JET_PUMP",
    label: "Jet Pump",
    description: "Pompa jet pump",
    thr_amount_per_unit: 0,
    profit_guard: {
      type: "MIN_PROFIT_PER_UNIT",
      amount: 200_000,
      min_unit_revenue: 1_000_000,
    },
    price_review: {
      strategy: "PROFIT_TIERS",
      tiers: [
        {
          max_cost_inclusive: 999_999.99,
          customer_profit: { fixed: 75_000 },
          retail_profit: { fixed: 150_000 },
        },
        {
          min_cost: 1_000_000,
          max_cost_inclusive: 1_999_999.99,
          customer_profit: { fixed: 175_000 },
          retail_profit: { fixed: 350_000 },
        },
        {
          min_cost: 2_000_000,
          customer_profit: { percent: 15, minimum: 300_000 },
          retail_profit: { percent: 25 },
        },
      ],
    },
  },
  {
    value: "SATELIT",
    label: "Satelit / Submersible",
    description: "Klasifikasi teknis pompa; reward diatur dari database",
    thr_amount_per_unit: 0,
    profit_guard: {
      type: "MIN_PROFIT_PER_UNIT",
      amount: 250_000,
    },
    price_review: {
      strategy: "PROFIT_TIERS",
      tiers: [
        {
          max_cost_inclusive: 1_999_999.99,
          customer_profit: { fixed: 200_000 },
          retail_profit: { fixed: 350_000 },
        },
        {
          min_cost: 2_000_000,
          max_cost_inclusive: 2_999_999.99,
          customer_profit: { fixed: 325_000 },
          retail_profit: { fixed: 600_000 },
        },
        {
          min_cost: 3_000_000,
          max_cost_inclusive: 4_999_999.99,
          customer_profit: { fixed: 500_000 },
          retail_profit: { fixed: 850_000 },
        },
        {
          min_cost: 5_000_000,
          customer_profit: { percent: 12, minimum: 600_000 },
          retail_profit: { percent: 20, minimum: 1_000_000 },
        },
      ],
    },
  },
  {
    value: "MOTOR_SATELIT",
    label: "Motor Satelit / Submersible",
    description: "Klasifikasi teknis pompa; reward diatur dari database",
    thr_amount_per_unit: 0,
    profit_guard: {
      type: "MIN_PROFIT_PER_UNIT",
      amount: 250_000,
    },
    price_review: {
      strategy: "PROFIT_TIERS",
      tiers: [
        {
          max_cost_inclusive: 1_999_999.99,
          customer_profit: { fixed: 200_000 },
          retail_profit: { fixed: 350_000 },
        },
        {
          min_cost: 2_000_000,
          max_cost_inclusive: 2_999_999.99,
          customer_profit: { fixed: 325_000 },
          retail_profit: { fixed: 600_000 },
        },
        {
          min_cost: 3_000_000,
          max_cost_inclusive: 4_999_999.99,
          customer_profit: { fixed: 500_000 },
          retail_profit: { fixed: 850_000 },
        },
        {
          min_cost: 5_000_000,
          customer_profit: { percent: 12, minimum: 600_000 },
          retail_profit: { percent: 20, minimum: 1_000_000 },
        },
      ],
    },
  },
];

export function normalizeProductType(
  value?: unknown,
): string | null {
  const cleanValue = String(value || "").trim();

  if (!cleanValue) return null;

  return cleanValue
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function getProductTypeRule(
  value?: unknown,
): ProductTypeBusinessRule | null {
  const normalized = normalizeProductType(value);

  if (!normalized) return null;

  return (
    PRODUCT_TYPE_RULES.find((rule) => rule.value === normalized) ||
    null
  );
}

export function formatProductTypeLabel(
  value?: unknown,
): string {
  const normalized = normalizeProductType(value);

  if (!normalized) return "Tanpa klasifikasi";

  const rule = getProductTypeRule(normalized);
  if (rule) return rule.label;

  return normalized
    .split("_")
    .filter(Boolean)
    .map(
      (part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1).toLowerCase(),
    )
    .join(" ");
}

export function getThrAmountPerUnit(value?: unknown): number {
  return getProductTypeRule(value)?.thr_amount_per_unit || 0;
}

export function isAutomaticThrProduct(value?: unknown): boolean {
  return getThrAmountPerUnit(value) > 0;
}

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function calculateProfitAmount(
  cost: number,
  rule: ProfitAmountRule,
) {
  const fixed = Math.max(toNumber(rule.fixed), 0);
  const percentAmount =
    Math.max(toNumber(rule.percent), 0) > 0
      ? cost * (Math.max(toNumber(rule.percent), 0) / 100)
      : 0;
  const minimum = Math.max(toNumber(rule.minimum), 0);

  return Math.max(fixed, percentAmount, minimum);
}

export function getProfitGuardMinimum(args: {
  productType?: unknown;
  qty: number;
  revenue: number;
}) {
  const qty = Math.max(toNumber(args.qty), 0);
  const revenue = Math.max(toNumber(args.revenue), 0);
  const unitRevenue = qty > 0 ? revenue / qty : 0;
  const productRule = getProductTypeRule(args.productType);
  const guardRule = productRule?.profit_guard;

  if (
    guardRule &&
    unitRevenue >= Math.max(toNumber(guardRule.min_unit_revenue), 0)
  ) {
    return {
      minimumProfit: guardRule.amount * qty,
      ruleCode:
        productRule?.value === "SATELIT" ||
        productRule?.value === "MOTOR_SATELIT"
          ? ("SATELIT_MIN_PROFIT" as const)
          : ("PUMP_MIN_PROFIT" as const),
      ruleLabel:
        productRule?.value === "SATELIT" ||
        productRule?.value === "MOTOR_SATELIT"
          ? `Satelit minimal laba Rp${guardRule.amount.toLocaleString("id-ID")} per unit`
          : `Pompa ≥ Rp${Math.max(
              toNumber(guardRule.min_unit_revenue),
              0,
            ).toLocaleString("id-ID")} minimal laba Rp${guardRule.amount.toLocaleString("id-ID")} per unit`,
    };
  }

  return {
    minimumProfit:
      revenue *
      (GENERAL_BUSINESS_RULES.profit_guard_min_margin_percent / 100),
    ruleCode: "MIN_MARGIN_20" as const,
    ruleLabel: `Barang umum minimal margin ${GENERAL_BUSINESS_RULES.profit_guard_min_margin_percent}%`,
  };
}

function roundUpRupiah(value: number) {
  const amount = Math.max(toNumber(value), 0);
  const step =
    amount >= 1_000_000
      ? 10_000
      : amount >= 100_000
        ? 5_000
        : 1_000;

  return Math.ceil(amount / step) * step;
}

export function getSuggestedProductPrices(
  costPerUnit: number,
  productType?: unknown,
) {
  const cost = Math.max(toNumber(costPerUnit), 0);

  if (cost <= 0) {
    return {
      customerPrice: 0,
      sellingPrice: 0,
    };
  }

  const productRule = getProductTypeRule(productType);
  const tiers = productRule?.price_review.tiers || [];
  const tier = tiers.find((candidate) => {
    const minCost = Math.max(toNumber(candidate.min_cost), 0);
    const maxCost = candidate.max_cost_inclusive;

    return (
      cost >= minCost &&
      (maxCost === undefined || cost <= maxCost)
    );
  });

  if (tier) {
    const customerProfit = calculateProfitAmount(
      cost,
      tier.customer_profit,
    );
    const retailProfit = calculateProfitAmount(
      cost,
      tier.retail_profit,
    );

    const customerPrice = roundUpRupiah(cost + customerProfit);
    const sellingPrice = roundUpRupiah(
      Math.max(cost + retailProfit, customerPrice),
    );

    return {
      customerPrice,
      sellingPrice,
    };
  }

  const customerPrice = roundUpRupiah(
    cost /
      (1 -
        GENERAL_BUSINESS_RULES.price_review_customer_margin_percent /
          100),
  );
  const sellingPrice = roundUpRupiah(
    Math.max(
      cost /
        (1 -
          GENERAL_BUSINESS_RULES.price_review_retail_margin_percent /
            100),
      customerPrice,
    ),
  );

  return {
    customerPrice,
    sellingPrice,
  };
}

export function getBusinessRulesSnapshot() {
  return {
    version: BUSINESS_RULES_VERSION,
    generated_at: new Date().toISOString(),
    general: GENERAL_BUSINESS_RULES,
    product_types: PRODUCT_TYPE_RULES,
  };
}
