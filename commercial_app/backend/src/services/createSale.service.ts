import type { Prisma } from "@prisma/client";
import { assertNoLegacyMarkupPayload } from "./commercialInputPolicy.service";
import {
  reservePaymentRequest,
  completePaymentRequest,
  type PaymentRequestIdentity,
} from "./paymentIdempotency.service";
import prisma from "../config/prisma";
import {
  createInitialSaleThr,
  createManualPackageSaleThr,
  syncThrCashReserveForSale,
} from "./thr.service";
import {
  isBusinessBankMethod,
  recordFinancialEntry,
} from "./financialLedger.service";
import {
  evaluatePreparedSaleProfitGuard,
  ProfitGuardError,
} from "./profitGuard.service";
import { getActiveCashSession } from "./saleTime.service";
import {
  getMoneyReceivedBreakdown,
  getSystemCustomerPaymentBreakdown,
  sumPaymentMethod,
} from "./salePaymentCalculation.service";
import { getSaleInvoicePrefix } from "./saleInvoice.service";
import {
  computeCommercialQuote,
  CommercialSaleContractError,
} from "./commercialSaleContract.service";
import {
  validateCommercialReceiptOrder,
  buildCommercialReceiptSnapshot,
} from "./commercialReceiptOrder.service";
import { previewCommercialReceiptQuote } from "./commercialReceiptPreview.service";
import { resolveProductReward } from "./productReward.service";
import {
  deductSaleStock,
  type PreparedSaleItem,
} from "./saleStockDeduction.service";
import { applyIncludedComponentSetHpp } from "./saleComponentSetHpp.service";
import {
  resolveComponentBaseUnit,
  resolveComponentRulesForProduct,
  resolveSelectedComponentRules,
} from "./componentRule.service";

export type CreateSaleUser = {
  id?: number | null;
  role?: string | null;
};

export type CreateSaleBusinessInput = {
  user?: CreateSaleUser | null;
  body?: Record<string, any> | null;
  idempotency?: PaymentRequestIdentity;
};

function normalizePrintText(value: unknown, maxLength: number) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function roundSaleMoney(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export async function createSaleWithBusinessRules(
  args: CreateSaleBusinessInput,
) {
  // M2B1: reject unsupported markup data before any transaction/stock mutation.
  assertNoLegacyMarkupPayload(args.body);
  // Transitional gate: legacy receipt editing is not canonical yet (M2B2-3).
  // Reject before stock/database work. Pass-through needs a ledger (M2B3).
  const legacyPrintDraft = args.body?.print_items;
  if (legacyPrintDraft != null &&
      (!Array.isArray(legacyPrintDraft) || legacyPrintDraft.length > 0)) {
    throw new CommercialSaleContractError(
      "Atur Nota Cetak sementara dikunci pada tahap pembersihan Commercial; sinkronisasi nota dijadwalkan pada M2B2-3.",
    );
  }
  const user = args.user;
  const requestedReceiptOrder = args.body?.receipt_order;
  const rawReceiptFingerprint = args.body?.receipt_quote_fingerprint;
  if (requestedReceiptOrder !== undefined && requestedReceiptOrder !== null) {
    if (typeof rawReceiptFingerprint !== "string" ||
        !/^[a-f0-9]{64}$/.test(rawReceiptFingerprint)) {
      throw new CommercialSaleContractError(
        "Urutan nota memerlukan fingerprint preview yang valid.",
      );
    }
  } else if (rawReceiptFingerprint !== undefined && rawReceiptFingerprint !== null) {
    throw new CommercialSaleContractError("Fingerprint nota tanpa urutan tidak valid.");
  }

  const {
    customer_id,
    customer_name,
    payment_method,
    payment_mode = "NORMAL",
    payments = [],
    paid_amount,
    terms_days,
    due_date,
    discount,
    items,
    thr_product_funding_source,
    thr_product_allocations = [],
    disable_product_thr = false,
    product_thr_disable_reason = null,
    thr_package_entries = [],
    profit_guard_override = false,
  } = args.body || {};

  let profitGuardOverrideResult:
    | Awaited<ReturnType<typeof evaluatePreparedSaleProfitGuard>>
    | null = null;

  let replayed = false;

  const result = await prisma.$transaction(async (tx) => {
    if (args.idempotency) {
      // Must be before invoice generation, stock deduction, payment, and THR.
      // Unique (scope, request_key) serializes concurrent requests.
      const reservation = await reservePaymentRequest(tx, args.idempotency);
      if (reservation.replayed) {
        replayed = true;
        return reservation.saved as any;
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("Item transaksi wajib diisi");
    }

    // Never trust a quote merely because the front-end says it is current.
    // Rebuild it from this transaction's product/unit/component rules.
    // A stale quote fails and the transaction rolls back (including the
    // idempotency reservation). No financial data is read from receipt rows.
    if (requestedReceiptOrder !== undefined && requestedReceiptOrder !== null) {
      const currentQuote = await previewCommercialReceiptQuote(tx, {
        items,
        discount,
      });
      if (currentQuote.quoteFingerprint !== rawReceiptFingerprint) {
        throw new CommercialSaleContractError(
          "Cart/komponen berubah setelah preview nota. Buka kembali Atur Nota Cetak.",
        );
      }
    }

    const productThrDisabled = disable_product_thr === true;
    const productThrDisableReason = normalizePrintText(
      product_thr_disable_reason,
      500,
    );

    if (productThrDisabled && String(user?.role || "").toUpperCase() !== "OWNER") {
      throw new Error("Hanya OWNER yang dapat membatalkan THR produk");
    }

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const startOfYear = new Date(year, 0, 1, 0, 0, 0);
    const endOfYear = new Date(year + 1, 0, 1, 0, 0, 0);

    const totalSalesThisYear = await tx.sales.count({
      where: {
        created_at: {
          gte: startOfYear,
          lt: endOfYear,
        },
      },
    });

    const runningNumber = String(totalSalesThisYear + 1).padStart(4, "0");
    const invoicePrefix = await getSaleInvoicePrefix(tx);
    const invoice_number =
      `${invoicePrefix}/${year}/${month}/${day}/${runningNumber}`;

    let subtotal = 0;
    const saleItemsData: PreparedSaleItem[] = [];

    for (const rawItem of items) {
      const productId = Number(rawItem.product_id);
      const product = await tx.products.findUnique({
        where: { id: productId },
        include: {
          product_classification: {
            select: {
              reward_enabled: true,
              reward_amount: true,
            },
          },
        },
      });

      if (!product || product.is_active === false) {
        throw new Error("Product not found");
      }

      const isServiceProduct =
        String(product.item_type || "STOCK").toUpperCase() === "SERVICE" ||
        product.track_stock === false;
      const productReward = isServiceProduct
        ? {
            eligible: false,
            amount_per_unit: 0,
            source: "NONE",
            mode: "DISABLED",
          }
        : resolveProductReward(product);

      const productUnit = await tx.product_units.findFirst({
        where: {
          product_id: product.id,
          unit_name: String(rawItem.unit_name || "").trim(),
          is_sellable: true,
        },
      });

      if (!productUnit) {
        throw new Error(
          `Satuan ${String(rawItem.unit_name || "")} untuk ${product.name} tidak dapat dijual`,
        );
      }

      const qty = isServiceProduct ? 1 : Number(rawItem.qty || 0);
      const conversionQty = isServiceProduct
        ? 1
        : Number(productUnit.conversion_qty || 0);

      if (qty <= 0 || conversionQty <= 0) {
        throw new Error(`Qty ${product.name} tidak valid`);
      }

      const convertedQty = qty * conversionQty;
      const unitPrice = Number(rawItem.unit_price || 0);
      const itemDiscount = Number(rawItem.discount || 0);
      const totalPrice = roundSaleMoney(qty * unitPrice - itemDiscount);

      if (unitPrice < 0 || itemDiscount < 0 || totalPrice < 0) {
        throw new Error(`Harga atau diskon ${product.name} tidak valid`);
      }

      const mainBatchAllocations = await deductSaleStock(tx, {
        productId: product.id,
        convertedQty,
        userId: user?.id || null,
        invoiceNumber: invoice_number,
      });

      const mainSourceIndex = saleItemsData.length;

      saleItemsData.push({
        product_id: product.id,
        product_unit_id: productUnit.id,
        qty,
        unit_price: unitPrice,
        discount: itemDiscount,
        total_price: totalPrice,
        converted_qty: convertedQty,
        group_name: rawItem.group_name || null,
        batch_allocations: mainBatchAllocations,
        item_role: "MAIN",
        parent_source_index: null,
        product_component_id: null,
        classification_component_rule_id: null,
        component_sale_mode_snapshot: null,
        component_price_mode_snapshot: null,
        component_print_mode_snapshot: null,
        component_name_snapshot: null,
        reward_amount_per_unit: productReward.amount_per_unit,
        reward_source: productReward.source,
        item_type: isServiceProduct ? "SERVICE" : "STOCK",
        track_stock: !isServiceProduct,
      });

      subtotal += totalPrice;

      const componentRules = isServiceProduct
        ? []
        : await resolveComponentRulesForProduct(
            tx,
            product.id,
          );
      const selectedComponents = resolveSelectedComponentRules({
        rules: componentRules,
        selections: rawItem.component_selections,
        legacyIncludeComponent: rawItem.include_component,
        legacyProductComponentId: rawItem.product_component_id,
      });

      for (const selectedComponent of selectedComponents) {
        const componentProduct = selectedComponent.component_product;

        if (!componentProduct || componentProduct.is_active === false) {
          throw new Error(
            `Komponen untuk ${product.name} tidak ditemukan atau sedang nonaktif`,
          );
        }

        const componentUnit = resolveComponentBaseUnit(selectedComponent);

        if (!componentUnit) {
          throw new Error(
            `Satuan komponen ${componentProduct.name} tidak ditemukan`,
          );
        }

        const componentQty =
          qty * Number(selectedComponent.quantity || 1);
        const componentConvertedQty =
          componentQty * Number(componentUnit.conversion_qty || 1);
        const componentUnitPrice = Number(
          selectedComponent.selected_unit_price || 0,
        );
        const componentTotalPrice = roundSaleMoney(
          componentQty * componentUnitPrice,
        );

        const physicalComponentBatchAllocations = await deductSaleStock(tx, {
          productId: componentProduct.id,
          convertedQty: componentConvertedQty,
          userId: user?.id || null,
          invoiceNumber: invoice_number,
        });

        const componentBatchAllocations =
          selectedComponent.included_on_purchase &&
          selectedComponent.product_component_id
            ? await applyIncludedComponentSetHpp(tx, {
                physicalAllocations: physicalComponentBatchAllocations,
                mainBatchAllocations,
                productComponentId: selectedComponent.product_component_id,
                componentProductId: componentProduct.id,
                componentConvertedQty,
              })
            : physicalComponentBatchAllocations;

        saleItemsData.push({
          product_id: componentProduct.id,
          product_unit_id: componentUnit.id,
          qty: componentQty,
          unit_price: componentUnitPrice,
          discount: 0,
          total_price: componentTotalPrice,
          converted_qty: componentConvertedQty,
          group_name: rawItem.group_name || null,
          batch_allocations: componentBatchAllocations,
          item_role: "COMPONENT",
          parent_source_index: mainSourceIndex,
          product_component_id:
            selectedComponent.product_component_id,
          classification_component_rule_id:
            selectedComponent.classification_component_rule_id,
          component_sale_mode_snapshot: selectedComponent.sale_mode,
          component_price_mode_snapshot: selectedComponent.price_mode,
          component_print_mode_snapshot: selectedComponent.print_mode,
          component_name_snapshot:
            selectedComponent.print_label || componentProduct.name,
          reward_amount_per_unit: 0,
          reward_source: "NONE",
          item_type: "STOCK",
          track_stock: true,
        });

        subtotal += componentTotalPrice;
      }
    }

    // M2B2-2: canonical turnover comes from actual stock/service sale items.
    // Printed rows never determine the sale amount. Package components stay
    // separate because stock/HPP attribution relies on their individual rows.
    const invoiceDiscount = Number(discount || 0);
    const canonicalQuote = computeCommercialQuote({
      lines: saleItemsData.map((item, index) => ({
        id: `SALE_LINE_${index}`,
        kind: item.item_type === "SERVICE" ? "STORE_SERVICE" : "PRODUCT",
        description: `Product ${item.product_id}`,
        quantity: item.qty,
        unitPrice: item.unit_price,
        discount: item.discount,
      })),
      invoiceDiscount,
    });
    // Refuse internal discrepancies instead of inventing a correction.
    // This assertion also guards a future discount/component refactor.
    const sameMoney = (a: number, b: number) =>
      Math.abs(roundSaleMoney(a) - roundSaleMoney(b)) < 0.005;
    for (let index = 0; index < saleItemsData.length; index += 1) {
      if (!sameMoney(saleItemsData[index].total_price, canonicalQuote.lines[index].total)) {
        throw new CommercialSaleContractError(
          `Total item ${index + 1} tidak konsisten dengan perhitungan transaksi.`,
        );
      }
    }
    if (!sameMoney(subtotal, canonicalQuote.storeSubtotal)) {
      throw new CommercialSaleContractError("Subtotal tidak konsisten.");
    }
    subtotal = canonicalQuote.storeSubtotal;
    const grand_total = canonicalQuote.storeRevenue;
    // No pass-through may be created using receipt-only rows. Liability ledger
    // integration (M2B3) is required before accepting genuine pass-through.
    const passThroughTotal = 0;
    // Only a complete reordering of the exact canonical sale lines is permitted;
    // all amounts and product identities come from the sale itself.
    const receiptOrder = validateCommercialReceiptOrder({
      rawOrder: args.body?.receipt_order,
      quote: canonicalQuote,
      userRole: user?.role,
    });
    // Printed figures never raise the invoice payment target.
    const actualPaymentTarget = roundSaleMoney(grand_total + passThroughTotal);

    const profitGuardResult = await evaluatePreparedSaleProfitGuard(
      tx,
      saleItemsData,
      invoiceDiscount,
    );

    if (profitGuardResult.requires_owner_approval) {
      const isOwner =
        String(user?.role || "").trim().toUpperCase() === "OWNER";
      const ownerOverride =
        isOwner && profit_guard_override === true;

      if (!ownerOverride) {
        throw new ProfitGuardError(profitGuardResult);
      }

      profitGuardOverrideResult = profitGuardResult;
    }

    // Commercial funds product THR solely from store profit.
    // Product reward snapshots, per-sale suppression, package allocations
    // and cash reserve are still processed in the existing THR services.
    const normalizedThrProductFundingSource = "STORE_PROFIT" as const;

    const paymentBreakdown = Array.isArray(payments)
      ? payments
          .map((payment) => ({
            payment_method: payment.payment_method,
            amount: Number(payment.amount || 0),
          }))
          .filter(
            (payment) =>
              payment.payment_method &&
              payment.amount > 0
          )
      : [];

    const breakdownTotal = paymentBreakdown.reduce(
      (sum: number, payment) =>
        sum + Number(payment.amount || 0),
      0
    );

    const paid =
      payment_mode === "SPLIT" ||
      payment_mode === "DP"
        ? breakdownTotal
        : payment_mode === "DEBT"
        ? 0
        : Number(paid_amount || 0);

    const finalPaid =
      paid > actualPaymentTarget ? actualPaymentTarget : paid;

    const actualRemainingAmount = Math.max(
      actualPaymentTarget - finalPaid,
      0,
    );

    // Amount due includes genuine pass-through, which is not store revenue.
    const billableSystemTotal = actualPaymentTarget;
    const systemPaidAmount = Math.min(finalPaid, billableSystemTotal);

    const remaining_amount = Math.max(
      billableSystemTotal - systemPaidAmount,
      0,
    );

    if (payment_mode === "SPLIT") {
      if (paymentBreakdown.length < 2) {
        throw new Error("Split payment minimal harus 2 metode pembayaran");
      }

      if (breakdownTotal !== actualPaymentTarget) {
        throw new Error(
          `Total split payment harus sama dengan uang masuk aktual ${actualPaymentTarget}`,
        );
      }
    }

    if (payment_mode === "DP") {
      if (!customer_id) {
        throw new Error("DP wajib menggunakan customer terdaftar");
      }

      if (breakdownTotal <= 0) {
        throw new Error("Nominal DP wajib lebih dari 0");
      }

      if (breakdownTotal >= actualPaymentTarget) {
        throw new Error("DP harus lebih kecil dari total tagihan aktual");
      }
    }

    if (payment_mode === "DEBT" && !customer_id) {
      throw new Error("Hutang wajib menggunakan customer terdaftar");
    }

    let payment_status = "PAID";

    if (actualRemainingAmount > 0 && finalPaid > 0) {
      payment_status = "PARTIAL";
    }

    if (actualRemainingAmount > 0 && finalPaid === 0) {
      payment_status = "DEBT";
    }

    let finalDueDate: Date | null = null;

    if (due_date) {
      finalDueDate = new Date(due_date);
    } else if (terms_days && actualRemainingAmount > 0) {
      finalDueDate = new Date();
      finalDueDate.setDate(
        finalDueDate.getDate() + Number(terms_days)
      );
    }

    const change_amount =
      payment_status === "PAID"
        ? Math.max(Number(paid || 0) - actualPaymentTarget, 0)
        : 0;

    const moneyReceivedBreakdown = getMoneyReceivedBreakdown({
      paymentMode: payment_mode,
      paymentMethod: payment_method,
      paymentBreakdown,
      finalPaid,
    });

    const saleHeader = await (tx.sales as any).create({
      data: {
        invoice_number,
        user_id: user?.id || null,
        customer_id: customer_id || null,
        customer_name,
        payment_method:
          payment_mode === "SPLIT"
            ? "SPLIT"
            : payment_mode === "DEBT"
            ? null
            : payment_method,
        transaction_type:
          payment_mode === "SPLIT"
            ? "SPLIT"
            : payment_mode === "DP"
            ? "DP"
            : payment_mode === "DEBT"
            ? "DEBT"
            : "PAID",
        payment_status,
        settled_at:
          actualRemainingAmount <= 0
            ? new Date()
            : null,
        subtotal,
        product_thr_disabled: productThrDisabled,
        product_thr_disable_reason:
          productThrDisabled
            ? productThrDisableReason || "THR produk dibatalkan oleh OWNER"
            : null,
        actual_payment_target: actualPaymentTarget,
        pass_through_total: passThroughTotal,
        discount: invoiceDiscount,
        grand_total,
        paid_amount: systemPaidAmount,
        remaining_amount,
        change_amount,
        terms_days: terms_days ? Number(terms_days) : null,
        due_date: finalDueDate,
      },
    });

    const createdSaleItemIds: number[] = [];

    for (
      let sourceIndex = 0;
      sourceIndex < saleItemsData.length;
      sourceIndex++
    ) {
      const sourceItem = saleItemsData[sourceIndex];
      const parentSaleItemId =
        sourceItem.parent_source_index !== null
          ? createdSaleItemIds[sourceItem.parent_source_index] || null
          : null;

      const createdSaleItem = await (tx.sale_items as any).create({
        data: {
          sale_id: saleHeader.id,
          product_id: sourceItem.product_id,
          product_unit_id: sourceItem.product_unit_id,
          qty: sourceItem.qty,
          unit_price: sourceItem.unit_price,
          discount: sourceItem.discount,
          total_price: sourceItem.total_price,
          converted_qty: sourceItem.converted_qty,
          group_name: sourceItem.group_name,
          parent_sale_item_id: parentSaleItemId,
          product_component_id: sourceItem.product_component_id,
          classification_component_rule_id:
            sourceItem.classification_component_rule_id,
          component_sale_mode_snapshot:
            sourceItem.component_sale_mode_snapshot,
          component_price_mode_snapshot:
            sourceItem.component_price_mode_snapshot,
          component_print_mode_snapshot:
            sourceItem.component_print_mode_snapshot,
          component_name_snapshot:
            sourceItem.component_name_snapshot,
          item_role: sourceItem.item_role,
          reward_amount_per_unit: sourceItem.reward_amount_per_unit,
          reward_source: sourceItem.reward_source,
        },
      });

      createdSaleItemIds[sourceIndex] = createdSaleItem.id;

      for (const allocation of sourceItem.batch_allocations) {
        await tx.sale_item_batches.create({
          data: {
            sale_item_id: createdSaleItem.id,
            stock_batch_id: allocation.stock_batch_id,
            product_id: allocation.product_id,
            qty: allocation.qty,
            cost_price: allocation.cost_price,
            total_cost: allocation.total_cost,
          },
        });
      }
    }

    if (receiptOrder !== null) {
      // Materialize a lossless canonical print snapshot only when the OWNER
      // requested a different presentation order. No extra items are sold here.
      const productIds = Array.from(new Set(saleItemsData.map(item => item.product_id)));
      const unitIds = Array.from(new Set(saleItemsData
        .map(item => item.product_unit_id)
        .filter((id): id is number => id !== null && id !== undefined)));
      const [receiptProducts, receiptUnits] = await Promise.all([
        tx.products.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true },
        }),
        tx.product_units.findMany({
          where: { id: { in: unitIds } },
          select: { id: true, product_id: true, unit_name: true },
        }),
      ]);
      const nameByProduct = new Map(receiptProducts.map(p => [p.id, p.name]));
      const unitById = new Map(receiptUnits.map(u => [u.id, u]));
      const immutableLines = saleItemsData.map((item, index) => {
        const name = nameByProduct.get(item.product_id);
        if (!name) throw new CommercialSaleContractError(
          `Produk untuk baris nota ${index + 1} tidak ditemukan.`);
        const unit = item.product_unit_id == null
          ? null : unitById.get(item.product_unit_id);
        if (item.product_unit_id != null &&
            (!unit || unit.product_id !== item.product_id)) {
          throw new CommercialSaleContractError(
            `Satuan pada baris nota ${index + 1} tidak sesuai produk.`);
        }
        return {
          id: `SALE_LINE_${index}`,
          sourceSaleItemId: createdSaleItemIds[index],
          productId: item.product_id,
          productUnitId: item.product_unit_id,
          name: item.item_role === "COMPONENT" && item.component_name_snapshot
            ? item.component_name_snapshot : name,
          unitName: unit?.unit_name ?? null,
          quantity: item.qty,
          unitPrice: item.unit_price,
          total: item.total_price,
          kind: item.item_type === "SERVICE" ? "SERVICE" as const : "PRODUCT" as const,
        };
      });
      const receiptSnapshot = buildCommercialReceiptSnapshot({
        quote: canonicalQuote,
        orderedIds: receiptOrder,
        sourceLines: immutableLines,
      });
      for (const [index, row] of receiptSnapshot.entries()) {
        await tx.sale_print_items.create({
          data: {
            sale_id: saleHeader.id,
            source_sale_item_id: row.sourceSaleItemId,
            product_id: row.productId,
            product_unit_id: row.productUnitId,
            name_snapshot: row.name,
            unit_name_snapshot: row.unitName,
            qty: row.quantity,
            unit_price: row.unitPrice,
            total_price: row.total,
            item_type_snapshot: row.kind,
            show_qty: row.kind !== "SERVICE",
            sort_order: index,
            source_type: "CANONICAL",
            charge_mode: "ACTUAL",
            is_active: true,
          },
        });
      }
    }

    await createInitialSaleThr(tx, {
      saleId: saleHeader.id,
      customerId: saleHeader.customer_id,
      items: saleItemsData
        .filter((item) => item.item_role !== "COMPONENT")
        .map((item) => ({
          qty: item.qty,
          reward_amount_per_unit: item.reward_amount_per_unit,
          reward_source: item.reward_source,
        })),
      paid: actualRemainingAmount <= 0,
      allocations: Array.isArray(thr_product_allocations)
        ? thr_product_allocations
        : [],
      fundingSource: normalizedThrProductFundingSource,
      disabled: productThrDisabled,
    });

    await createManualPackageSaleThr(tx, {
      saleId: saleHeader.id,
      entries: Array.isArray(thr_package_entries)
        ? thr_package_entries
        : [],
      paid: actualRemainingAmount <= 0,
    });

    const systemCustomerPaymentBreakdown =
      getSystemCustomerPaymentBreakdown({
        paymentMode: payment_mode,
        paymentMethod: payment_method,
        paymentBreakdown,
        systemPaidAmount,
      });

    for (const payment of systemCustomerPaymentBreakdown) {
      await tx.customer_payments.create({
        data: {
          sale_id: saleHeader.id,
          payment_amount: payment.amount,
          payment_method: payment.payment_method,
          notes:
            payment_mode === "DP"
              ? "Initial DP payment"
              : payment_mode === "SPLIT"
              ? "Split payment"
              : "Initial customer payment",
        },
      });
    }

    const cashPaidAmount =
      payment_status === "PAID"
        ? sumPaymentMethod(moneyReceivedBreakdown, "CASH")
        : 0;

    if (cashPaidAmount > 0) {
      const activeCashSession =
        await getActiveCashSession(tx);

      if (!activeCashSession) {
        throw new Error(
          "Cash session is not opened for today"
        );
      }

      await tx.cash_entries.create({
        data: {
          cash_session_id: activeCashSession.id,
          entry_type: "IN",
          category: "SALES",
          amount: cashPaidAmount,
          affect_profit: false,
          affect_cash: true,
          payment_method: "CASH",
          description: `Cash sale ${invoice_number}`,
          reference_type: "SALE",
          reference_id: saleHeader.id,
          created_by: user?.id || null,
        },
      });
    }

    // TRANSFER / QRIS / DEBIT adalah uang yang sudah benar-benar masuk
    // ke rekening usaha saat pembayaran diterima, walaupun invoice masih DP
    // atau PARTIAL. Hanya pembayaran CASH pada transaksi hutang/DP yang
    // ditahan sampai invoice lunas dan kemudian dilepas ke kas laci.
    for (const payment of moneyReceivedBreakdown) {
      if (!isBusinessBankMethod(payment.payment_method)) {
        continue;
      }

      await recordFinancialEntry(tx, {
        accountCode: "BUSINESS_BANK",
        direction: "IN",
        category: "SALE_RECEIPT",
        amount: Number(payment.amount || 0),
        referenceType: "SALE",
        referenceId: saleHeader.id,
        description:
          payment_mode === "DP"
            ? `DP awal ${payment.payment_method} invoice ${invoice_number}`
            : `Pembayaran ${payment.payment_method} invoice ${invoice_number}`,
        createdBy: user?.id || null,
      });
    }

    if (payment_status === "PAID") {
      await syncThrCashReserveForSale(tx, {
        saleId: saleHeader.id,
        userId: user?.id || null,
        description: `Pemisahan THR transaksi ${invoice_number}`,
      });
    }

    const sale = await tx.sales.findUnique({
      where: { id: saleHeader.id },
      include: {
        sale_items: {
          include: {
            products: true,
            product_units: true,
            sale_item_batches: true,
          },
        },
        sale_print_items: {
          orderBy: {
            sort_order: "asc",
          },
        },
        customers: true,
        customer_payments: true,
        users: true,
      },
    });

    if (!sale) {
      throw new Error("Sale not found after creation");
    }

    if (args.idempotency) {
      // Commit sale + stock FIFO + ledger + replay response atomically.
      await completePaymentRequest(tx, args.idempotency, sale);
    }
    return sale;
  }, { timeout: 60000, maxWait: 10000 });

  return {
    sale: result,
    profitGuardOverrideResult,
    replayed,
  };
}
