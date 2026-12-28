import type { Prisma, PrismaClient } from "@prisma/client";

export type SetHppBatchAllocation = {
  stock_batch_id: number;
  product_id: number;
  qty: number;
  cost_price: number;
  total_cost: number;
};

type DbClient = PrismaClient | Prisma.TransactionClient;

function toNumber(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Memisahkan provenance stok fisik dari HPP set.
 *
 * - stock_batch_id / qty pada physicalAllocations TIDAK diubah.
 * - Untuk product_components.included_on_purchase=true, cost snapshot mengikuti
 *   component batch yang terikat ke MAIN purchase batch.
 * - Component batch tetap boleh qty_remaining=0; HPP historis pembelian tetap sah.
 * - Jika linkage pembelian tidak lengkap/ambigu, fungsi fail-safe dengan
 *   mengembalikan HPP fisik apa adanya daripada mengarang modal.
 */
export async function applyIncludedComponentSetHpp(
  client: DbClient,
  args: {
    physicalAllocations: SetHppBatchAllocation[];
    mainBatchAllocations: SetHppBatchAllocation[];
    productComponentId: number | null | undefined;
    componentProductId: number;
    componentConvertedQty: number;
  },
): Promise<SetHppBatchAllocation[]> {
  const relationId = Math.trunc(toNumber(args.productComponentId));
  const componentProductId = Math.trunc(toNumber(args.componentProductId));
  const componentConvertedQty = toNumber(args.componentConvertedQty);

  if (
    relationId <= 0 ||
    componentProductId <= 0 ||
    componentConvertedQty <= 0 ||
    args.physicalAllocations.length === 0 ||
    args.mainBatchAllocations.length === 0
  ) {
    return args.physicalAllocations;
  }

  const relation = await client.product_components.findUnique({
    where: { id: relationId },
    select: {
      id: true,
      component_product_id: true,
      included_on_purchase: true,
    },
  });

  if (
    !relation ||
    relation.included_on_purchase !== true ||
    Number(relation.component_product_id) !== componentProductId
  ) {
    return args.physicalAllocations;
  }

  const mainBatchIds = Array.from(
    new Set(
      args.mainBatchAllocations
        .map((allocation) => Math.trunc(toNumber(allocation.stock_batch_id)))
        .filter((id) => id > 0),
    ),
  );

  if (mainBatchIds.length === 0) {
    return args.physicalAllocations;
  }

  const [mainBatches, linkedComponentBatches] = await Promise.all([
    client.stock_batches.findMany({
      where: { id: { in: mainBatchIds } },
      select: {
        id: true,
        qty_in: true,
        purchase_id: true,
      },
    }),
    client.stock_batches.findMany({
      where: {
        parent_stock_batch_id: { in: mainBatchIds },
        product_component_id: relationId,
        product_id: componentProductId,
        item_role: "COMPONENT",
      },
      select: {
        id: true,
        parent_stock_batch_id: true,
        purchase_id: true,
        qty_in: true,
        cost_price: true,
        created_at: true,
      },
      orderBy: [{ created_at: "asc" }, { id: "asc" }],
    }),
  ]);

  const mainById = new Map(
    mainBatches.map((batch) => [
      Number(batch.id),
      {
        qtyIn: toNumber(batch.qty_in),
        purchaseId: batch.purchase_id == null ? null : Number(batch.purchase_id),
      },
    ]),
  );

  const linkedByParent = new Map<number, typeof linkedComponentBatches>();

  for (const batch of linkedComponentBatches) {
    const parentId = Math.trunc(toNumber(batch.parent_stock_batch_id));
    if (parentId <= 0) continue;
    const rows = linkedByParent.get(parentId) || [];
    rows.push(batch);
    linkedByParent.set(parentId, rows);
  }

  let expectedComponentTotalCost = 0;

  for (const mainAllocation of args.mainBatchAllocations) {
    const mainBatchId = Math.trunc(toNumber(mainAllocation.stock_batch_id));
    const soldMainQty = toNumber(mainAllocation.qty);
    const main = mainById.get(mainBatchId);

    if (!main || main.qtyIn <= 0 || soldMainQty <= 0) {
      return args.physicalAllocations;
    }

    const allLinkedRows = linkedByParent.get(mainBatchId) || [];

    // Untuk MAIN dari purchase, utamakan component batch dari purchase yang sama.
    // Ini mencegah stock-adjustment child yang dibuat belakangan mengubah modal
    // purchase set yang sudah terbentuk.
    const purchaseLinkedRows =
      main.purchaseId == null
        ? allLinkedRows
        : allLinkedRows.filter(
            (row) =>
              row.purchase_id != null &&
              Number(row.purchase_id) === main.purchaseId,
          );

    if (purchaseLinkedRows.length === 0) {
      return args.physicalAllocations;
    }

    const linkedTotalCost = purchaseLinkedRows.reduce(
      (sum, row) =>
        sum + toNumber(row.qty_in) * Math.max(toNumber(row.cost_price), 0),
      0,
    );

    if (linkedTotalCost <= 0) {
      return args.physicalAllocations;
    }

    const componentCostPerMainBaseUnit = linkedTotalCost / main.qtyIn;
    expectedComponentTotalCost += soldMainQty * componentCostPerMainBaseUnit;
  }

  if (expectedComponentTotalCost <= 0) {
    return args.physicalAllocations;
  }

  const expectedComponentUnitCost =
    expectedComponentTotalCost / componentConvertedQty;

  if (!Number.isFinite(expectedComponentUnitCost) || expectedComponentUnitCost <= 0) {
    return args.physicalAllocations;
  }

  return args.physicalAllocations.map((allocation) => ({
    ...allocation,
    cost_price: roundMoney(expectedComponentUnitCost),
    total_cost: roundMoney(toNumber(allocation.qty) * expectedComponentUnitCost),
  }));
}
