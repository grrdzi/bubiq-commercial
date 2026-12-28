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
  value: string;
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

export type BusinessRulesSnapshot = {
  version: string;
  generated_at?: string;
  general: {
    legacy_thr_amount_per_unit: number;
    profit_guard_min_margin_percent: number;
    price_review_customer_margin_percent: number;
    price_review_retail_margin_percent: number;
  };
  product_types: ProductTypeBusinessRule[];
};

export const FALLBACK_BUSINESS_RULES: BusinessRulesSnapshot = {
  version: "fallback-2026-07-13.2",
  general: {
    legacy_thr_amount_per_unit: 0,
    profit_guard_min_margin_percent: 20,
    price_review_customer_margin_percent: 15,
    price_review_retail_margin_percent: 20,
  },
  product_types: [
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
  ],
};

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeBusinessRulesSnapshot(
  value: unknown,
): BusinessRulesSnapshot {
  if (!value || typeof value !== "object") {
    return FALLBACK_BUSINESS_RULES;
  }

  const candidate = value as Partial<BusinessRulesSnapshot>;

  if (!Array.isArray(candidate.product_types) || !candidate.general) {
    return FALLBACK_BUSINESS_RULES;
  }

  return {
    version: String(candidate.version || FALLBACK_BUSINESS_RULES.version),
    generated_at: candidate.generated_at,
    general: {
      legacy_thr_amount_per_unit: toNumber(
        candidate.general.legacy_thr_amount_per_unit,
      ),
      profit_guard_min_margin_percent: toNumber(
        candidate.general.profit_guard_min_margin_percent,
      ),
      price_review_customer_margin_percent: toNumber(
        candidate.general.price_review_customer_margin_percent,
      ),
      price_review_retail_margin_percent: toNumber(
        candidate.general.price_review_retail_margin_percent,
      ),
    },
    product_types: candidate.product_types,
  };
}

export function normalizeProductType(value?: unknown) {
  const cleanValue = String(value || "").trim();

  if (!cleanValue) return "";

  return cleanValue
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function getProductTypeRule(
  value: unknown,
  snapshot: BusinessRulesSnapshot,
) {
  const normalized = normalizeProductType(value);

  return (
    snapshot.product_types.find(
      (rule) => normalizeProductType(rule.value) === normalized,
    ) || null
  );
}

export function getThrAmountPerUnit(
  value: unknown,
  snapshot: BusinessRulesSnapshot,
) {
  return Math.max(
    toNumber(getProductTypeRule(value, snapshot)?.thr_amount_per_unit),
    0,
  );
}

function calculateProfitAmount(cost: number, rule: ProfitAmountRule) {
  const fixed = Math.max(toNumber(rule.fixed), 0);
  const percentAmount =
    Math.max(toNumber(rule.percent), 0) > 0
      ? cost * (Math.max(toNumber(rule.percent), 0) / 100)
      : 0;
  const minimum = Math.max(toNumber(rule.minimum), 0);

  return Math.max(fixed, percentAmount, minimum);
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
  costPrice: number,
  productType: unknown,
  snapshot: BusinessRulesSnapshot,
) {
  const cost = Math.max(toNumber(costPrice), 0);

  if (cost <= 0) {
    return {
      registeredPrice: 0,
      generalPrice: 0,
    };
  }

  const productRule = getProductTypeRule(productType, snapshot);
  const tier = productRule?.price_review.tiers.find((candidate) => {
    const minCost = Math.max(toNumber(candidate.min_cost), 0);
    const maxCost = candidate.max_cost_inclusive;

    return (
      cost >= minCost &&
      (maxCost === undefined || cost <= maxCost)
    );
  });

  if (tier) {
    const registeredProfit = calculateProfitAmount(
      cost,
      tier.customer_profit,
    );
    const generalProfit = calculateProfitAmount(
      cost,
      tier.retail_profit,
    );
    const registeredPrice = roundUpRupiah(cost + registeredProfit);
    const generalPrice = roundUpRupiah(
      Math.max(cost + generalProfit, registeredPrice),
    );

    return {
      registeredPrice,
      generalPrice,
    };
  }

  const registeredPrice = roundUpRupiah(
    cost /
      (1 -
        snapshot.general.price_review_customer_margin_percent /
          100),
  );
  const generalPrice = roundUpRupiah(
    Math.max(
      cost /
        (1 -
          snapshot.general.price_review_retail_margin_percent /
            100),
      registeredPrice,
    ),
  );

  return {
    registeredPrice,
    generalPrice,
  };
}
