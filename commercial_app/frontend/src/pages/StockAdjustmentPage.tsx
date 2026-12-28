import "./studio-inventory.css";
import StudioInventoryNav from "../components/StudioInventoryNav";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  AlertTriangle,
  Boxes,
  Check,
  ClipboardCheck,
  Equal,
  PackageSearch,
  Minus,
  Plus,
  Save,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';

import './inventory-operations-focus.css';
import api from '../api/api';
import { useToast } from '../components/ui/toast-context';
import { useConfirm } from '../components/ui/confirm-context';

type ProductUnit = {
  id?: number;
  unit_name: string;
  conversion_qty: string | number;
  selling_price?: string | number | null;
  customer_price?: string | number | null;
  is_sellable?: boolean;
};

type Product = {
  id: number;
  sku: string;
  name: string;
  base_unit: string;
  stock_display_unit?: string | null;
  stock: string | number;
  cost_price?: string | number | null;
  product_units?: ProductUnit[];
};

type RawProduct = Partial<Product> & {
  product_name?: string | null;
};

type AdjustmentDirection = 'IN' | 'OUT' | 'SAME';

type AdjustmentReason =
  | 'STOCK_LOSS'
  | 'DAMAGED'
  | 'INTERNAL_USE'
  | 'OWNER_USE'
  | 'OTHER_OUT'
  | 'STOCK_SURPLUS'
  | 'FOUND_STOCK'
  | 'OPENING_CORRECTION'
  | 'OTHER_IN';

type ReasonOption = {
  value: AdjustmentReason;
  label: string;
  note: string;
};

type AdjustmentPreview = {
  direction: AdjustmentDirection;
  system_stock: number;
  physical_stock: number;
  difference: number;
  total_cost: number;
  component_total_cost?: number;
  inventory_total_cost?: number;
  suggested_cost_price?: number;
  applied_cost_price?: number;
  batch_strategy?: string;
  available_batch_qty?: number;
  allocations: Array<{
    stock_batch_id: number;
    qty: number;
    cost_price: number;
    total_cost: number;
  }>;
  incoming_batches?: Array<{
    qty: number;
    cost_price: number;
    total_cost: number;
    notes?: string | null;
  }>;
  component_previews?: Array<{
    name: string;
    sku: string;
    base_unit: string;
    incoming_qty: number;
    cost_price: number;
    total_cost: number;
  }>;
};

type IncomingBatchRow = {
  id: string;
  qty: string;
  cost_price: string;
  notes: string;
};

const OUT_REASONS: ReasonOption[] = [
  {
    value: 'OPENING_CORRECTION',
    label: 'Koreksi Stok / Migrasi',
    note: 'Selisih kurang tidak dihitung sebagai kerugian persediaan.',
  },
  {
    value: 'STOCK_LOSS',
    label: 'Selisih / Hilang',
    note: 'Barang fisik kurang dan penyebabnya tidak diketahui.',
  },
  {
    value: 'DAMAGED',
    label: 'Barang Rusak',
    note: 'Barang tidak lagi layak dijual.',
  },
  {
    value: 'INTERNAL_USE',
    label: 'Pemakaian Toko',
    note: 'Dipakai untuk kebutuhan operasional toko.',
  },
  {
    value: 'OWNER_USE',
    label: 'Pemakaian Sendiri',
    note: 'Dipakai sendiri oleh owner dan dianggap kerugian persediaan.',
  },
  {
    value: 'OTHER_OUT',
    label: 'Lainnya',
    note: 'Pengeluaran stok lain di luar penjualan.',
  },
];

const IN_REASONS: ReasonOption[] = [
  {
    value: 'STOCK_SURPLUS',
    label: 'Stok Fisik Lebih',
    note: 'Jumlah fisik lebih tetapi sumbernya tidak ditemukan.',
  },
  {
    value: 'FOUND_STOCK',
    label: 'Barang Ditemukan',
    note: 'Barang lama ditemukan kembali di toko atau gudang.',
  },
  {
    value: 'OPENING_CORRECTION',
    label: 'Koreksi Stok Awal',
    note: 'Pembetulan angka awal saat mulai memakai sistem.',
  },
  {
    value: 'OTHER_IN',
    label: 'Lainnya',
    note: 'Penambahan stok lain yang bukan pembelian atau retur.',
  },
];

function getApiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message || fallback;
  }

  return fallback;
}

function formatStock(value: number) {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatRupiah(value: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function createIncomingBatchRow(qty = '', costPrice = ''): IncomingBatchRow {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    qty,
    cost_price: costPrice,
    notes: '',
  };
}

function parsePositiveNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}


function normalizeUnitName(value?: string | null) {
  return String(value || '')
    .trim()
    .toUpperCase();
}

function roundQuantity(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function formatInputQuantity(value: number) {
  const rounded = roundQuantity(value);

  if (!Number.isFinite(rounded)) return '';

  return String(rounded).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

function normalizeDecimalInput(value: string) {
  return value.replace(',', '.');
}

function getProductUnits(product?: Product | null) {
  if (!product) return [];

  const units = Array.isArray(product.product_units)
    ? product.product_units
    : [];

  const unitMap = new Map<string, ProductUnit>();

  for (const unit of units) {
    const unitName = normalizeUnitName(unit.unit_name);
    const conversionQty = Number(unit.conversion_qty || 0);

    if (!unitName || conversionQty <= 0) continue;

    unitMap.set(unitName, {
      ...unit,
      unit_name: unitName,
      conversion_qty: conversionQty,
      is_sellable: unit.is_sellable !== false,
    });
  }

  const baseUnit = normalizeUnitName(product.base_unit) || 'UNIT';

  if (!unitMap.has(baseUnit)) {
    unitMap.set(baseUnit, {
      unit_name: baseUnit,
      conversion_qty: 1,
      is_sellable: true,
    });
  }

  return Array.from(unitMap.values());
}

function getPrimaryStockUnitName(product?: Product | null) {
  if (!product) return 'UNIT';

  const baseUnit = normalizeUnitName(product.base_unit) || 'UNIT';
  const preferredUnit =
    normalizeUnitName(product.stock_display_unit) || baseUnit;
  const units = getProductUnits(product);

  return (
    units.find((unit) => normalizeUnitName(unit.unit_name) === preferredUnit)
      ?.unit_name ||
    units.find((unit) => normalizeUnitName(unit.unit_name) === baseUnit)
      ?.unit_name ||
    units[0]?.unit_name ||
    baseUnit
  );
}

function getUnitConversion(product: Product | null, unitName?: string | null) {
  if (!product) return 1;

  const targetUnit = normalizeUnitName(unitName) || getPrimaryStockUnitName(product);
  const baseUnit = normalizeUnitName(product.base_unit) || 'UNIT';
  const unit = getProductUnits(product).find(
    (item) => normalizeUnitName(item.unit_name) === targetUnit,
  );

  const conversion = Number(
    unit?.conversion_qty || (targetUnit === baseUnit ? 1 : 0),
  );

  return conversion > 0 ? conversion : 1;
}

function getAdjustmentUnitOptions(product?: Product | null) {
  if (!product) return [];

  const primaryUnit = getPrimaryStockUnitName(product);
  const baseUnit = normalizeUnitName(product.base_unit) || 'UNIT';
  const units = getProductUnits(product);

  return [...units].sort((first, second) => {
    const firstName = normalizeUnitName(first.unit_name);
    const secondName = normalizeUnitName(second.unit_name);

    if (firstName === primaryUnit) return -1;
    if (secondName === primaryUnit) return 1;
    if (firstName === baseUnit) return -1;
    if (secondName === baseUnit) return 1;

    return firstName.localeCompare(secondName, 'id');
  });
}

function getStockPresentation(product?: Product | null, baseQty?: number) {
  const unitName = getPrimaryStockUnitName(product);
  const conversion = getUnitConversion(product || null, unitName);
  const baseUnit = normalizeUnitName(product?.base_unit) || unitName;
  const stockBase = Number(baseQty ?? product?.stock ?? 0);
  const primaryQty = conversion > 0 ? stockBase / conversion : stockBase;
  const showBase = unitName !== baseUnit && conversion !== 1;

  return {
    primaryQty,
    primaryUnit: unitName,
    baseQty: stockBase,
    baseUnit,
    conversion,
    showBase,
  };
}

function formatStockUnit(qty: number, unitName: string) {
  return `${formatStock(qty)} ${unitName || 'UNIT'}`;
}

function StockAdjustmentSkeleton() {
  return (
    <main className="w-full max-w-none space-y-3 text-slate-100">
      <div className="h-12 animate-pulse rounded-xl bg-white/[0.025]" />
      <div className="h-20 animate-pulse border-y border-white/[0.06] bg-white/[0.015]" />
      <div className="grid gap-3 xl:grid-cols-[minmax(330px,0.95fr)_minmax(360px,1.05fr)]">
        <div className="h-[540px] animate-pulse rounded-2xl bg-white/[0.025]" />
        <div className="h-[540px] animate-pulse rounded-2xl bg-white/[0.025]" />
      </div>
    </main>
  );
}

/*
 * StockAdjustmentPage physical stock handler lint fix v2:
 * - handlePhysicalStockChange is now used by the physical stock input.
 * - Input remains integer-only and resets reason when adjustment direction changes.
 */
/*
 * StockAdjustment action button readability fix v4:
 * - Uses global solid dropdown/modal/readability fix.
 * - Business logic unchanged.
 */
export default function StockAdjustmentPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm } = useConfirm();

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [search, setSearch] = useState('');
  const [selectedProductId, setSelectedProductId] =
    useState('');
  const [adjustmentUnit, setAdjustmentUnit] = useState('');
  const [physicalStock, setPhysicalStock] = useState('');
  const [reason, setReason] =
    useState<AdjustmentReason | ''>('');
  const [surplusCostPrice, setSurplusCostPrice] =
    useState('');
  const [incomingBatches, setIncomingBatches] =
    useState<IncomingBatchRow[]>([]);
  const [notes, setNotes] = useState('');

  const [preview, setPreview] =
    useState<AdjustmentPreview | null>(null);
  const [previewLoading, setPreviewLoading] =
    useState(false);
  const [previewError, setPreviewError] = useState('');

  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');

      const response = await api.get('/products');
      const rawData: RawProduct[] = Array.isArray(response.data)
        ? response.data
        : response.data.products ||
          response.data.data ||
          [];

      setProducts(
        rawData
          .filter((item) => Number(item.id || 0) > 0)
          .map((item) => {
            const baseUnit = normalizeUnitName(item.base_unit) || 'UNIT';
            const rawUnits = Array.isArray(item.product_units)
              ? item.product_units
              : [];
            const productUnits = rawUnits
              .map((unit) => ({
                ...unit,
                unit_name: normalizeUnitName(unit.unit_name),
                conversion_qty: Number(unit.conversion_qty || 0),
                is_sellable: unit.is_sellable !== false,
              }))
              .filter(
                (unit) => unit.unit_name && Number(unit.conversion_qty || 0) > 0,
              );

            if (
              !productUnits.some(
                (unit) => normalizeUnitName(unit.unit_name) === baseUnit,
              )
            ) {
              productUnits.push({
                unit_name: baseUnit,
                conversion_qty: 1,
                is_sellable: true,
              });
            }

            return {
              id: Number(item.id),
              sku: item.sku || '-',
              name:
                item.name ||
                item.product_name ||
                'Produk tanpa nama',
              base_unit: baseUnit,
              stock_display_unit:
                normalizeUnitName(item.stock_display_unit) || baseUnit,
              stock: Number(item.stock || 0),
              cost_price: Number(item.cost_price || 0),
              product_units: productUnits,
            };
          }),
      );
    } catch (error) {
      console.error('Gagal mengambil produk:', error);
      const message = getApiMessage(
        error,
        'Data produk belum dapat dimuat.',
      );
      setLoadError(message);
      toast.error('Gagal mengambil produk', message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchProducts();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchProducts]);

  const selectedProduct = useMemo(
    () =>
      products.find(
        (product) =>
          product.id === Number(selectedProductId),
      ) || null,
    [products, selectedProductId],
  );

  const filteredProducts = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return products
      .filter((product) =>
        `${product.sku} ${product.name}`
          .toLowerCase()
          .includes(keyword),
      )
      .sort((a, b) =>
        a.name.localeCompare(b.name, 'id'),
      );
  }, [products, search]);

  const selectedProductUnitOptions = useMemo(
    () => getAdjustmentUnitOptions(selectedProduct),
    [selectedProduct],
  );

  const defaultStockPresentation = useMemo(
    () => getStockPresentation(selectedProduct),
    [selectedProduct],
  );

  const selectedAdjustmentUnit =
    adjustmentUnit || defaultStockPresentation.primaryUnit;
  const adjustmentConversion = getUnitConversion(
    selectedProduct,
    selectedAdjustmentUnit,
  );

  const currentStock = Number(selectedProduct?.stock || 0);
  const currentStockInAdjustmentUnit =
    adjustmentConversion > 0 ? currentStock / adjustmentConversion : currentStock;
  const hasPhysicalValue = physicalStock.trim() !== '';
  const finalPhysicalStockInAdjustmentUnit = hasPhysicalValue
    ? Number(normalizeDecimalInput(physicalStock))
    : 0;
  const finalPhysicalStock =
    selectedProduct &&
    hasPhysicalValue &&
    Number.isFinite(finalPhysicalStockInAdjustmentUnit)
      ? roundQuantity(finalPhysicalStockInAdjustmentUnit * adjustmentConversion)
      : 0;
  const finalPhysicalStockPresentation = useMemo(
    () => getStockPresentation(selectedProduct, finalPhysicalStock),
    [finalPhysicalStock, selectedProduct],
  );
  const difference =
    selectedProduct &&
    hasPhysicalValue &&
    Number.isFinite(finalPhysicalStock)
      ? roundQuantity(finalPhysicalStock - currentStock)
      : 0;
  const differenceInAdjustmentUnit =
    adjustmentConversion > 0 ? difference / adjustmentConversion : difference;

  const direction: AdjustmentDirection =
    difference > 0
      ? 'IN'
      : difference < 0
      ? 'OUT'
      : 'SAME';

  const reasonOptions =
    direction === 'OUT'
      ? OUT_REASONS
      : direction === 'IN'
      ? IN_REASONS
      : [];

  const incomingAdjustmentQty =
    direction === 'IN' ? Math.abs(difference) : 0;
  const incomingAdjustmentQtyInUnit =
    adjustmentConversion > 0
      ? incomingAdjustmentQty / adjustmentConversion
      : incomingAdjustmentQty;

  const isStockCorrectionOnly =
    direction === 'OUT' && reason === 'OPENING_CORRECTION';

  const adjustmentAffectsProfit =
    direction === 'OUT' && !isStockCorrectionOnly;

  const parsedIncomingBatches = useMemo(
    () =>
      incomingBatches
        .map((batch) => {
          const qtyInput = parsePositiveNumber(
            normalizeDecimalInput(batch.qty),
          );
          const costInput = parsePositiveNumber(
            normalizeDecimalInput(batch.cost_price),
          );
          const qty = roundQuantity(qtyInput * adjustmentConversion);
          const costPrice =
            adjustmentConversion > 0
              ? roundQuantity(costInput / adjustmentConversion)
              : costInput;

          return {
            qty,
            cost_price: costPrice,
            notes: batch.notes.trim() || null,
          };
        })
        .filter((batch) => batch.qty > 0 || batch.cost_price > 0),
    [adjustmentConversion, incomingBatches],
  );

  const incomingBatchQtyTotal = useMemo(
    () =>
      parsedIncomingBatches.reduce(
        (sum, batch) => sum + Number(batch.qty || 0),
        0,
      ),
    [parsedIncomingBatches],
  );

  const incomingBatchQtyInputTotal = useMemo(
    () =>
      incomingBatches.reduce(
        (sum, batch) =>
          sum + parsePositiveNumber(normalizeDecimalInput(batch.qty)),
        0,
      ),
    [incomingBatches],
  );

  const incomingBatchTotalCost = useMemo(
    () =>
      incomingBatches.reduce((sum, batch) => {
        const qty = parsePositiveNumber(normalizeDecimalInput(batch.qty));
        const costPrice = parsePositiveNumber(
          normalizeDecimalInput(batch.cost_price),
        );

        return sum + qty * costPrice;
      }, 0),
    [incomingBatches],
  );

  const incomingBatchQtyMatches =
    direction !== 'IN' ||
    Math.abs(incomingBatchQtyTotal - incomingAdjustmentQty) < 0.0001;

  const incomingBatchesJson = useMemo(
    () => JSON.stringify(parsedIncomingBatches),
    [parsedIncomingBatches],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (
        direction !== 'IN' ||
        !selectedProduct ||
        incomingAdjustmentQty <= 0
      ) {
        if (direction !== 'IN') {
          setIncomingBatches([]);
        }
        return;
      }

      const defaultCost =
        Number(surplusCostPrice || 0) > 0
          ? surplusCostPrice
          : Number(selectedProduct.cost_price || 0) > 0
          ? formatInputQuantity(
              Number(selectedProduct.cost_price || 0) * adjustmentConversion,
            )
          : '';

      setIncomingBatches((current) => {
        if (current.length === 0) {
          return [
            createIncomingBatchRow(
              formatInputQuantity(incomingAdjustmentQtyInUnit),
              defaultCost,
            ),
          ];
        }

        if (current.length === 1) {
          return [
            {
              ...current[0],
              qty: formatInputQuantity(incomingAdjustmentQtyInUnit),
              cost_price: current[0].cost_price || defaultCost,
            },
          ];
        }

        return current;
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    direction,
    adjustmentConversion,
    incomingAdjustmentQty,
    incomingAdjustmentQtyInUnit,
    selectedProduct,
    surplusCostPrice,
  ]);

  useEffect(() => {
    if (
      !selectedProduct ||
      !hasPhysicalValue ||
      !Number.isFinite(finalPhysicalStock) ||
      finalPhysicalStock < 0 ||
      difference === 0
    ) {
      const timer = window.setTimeout(() => {
        setPreview(null);
        setPreviewError('');
        setPreviewLoading(false);
      }, 0);

      return () => window.clearTimeout(timer);
    }

    let cancelled = false;

    const timer = window.setTimeout(async () => {
      try {
        setPreviewLoading(true);
        setPreviewError('');

        const response = await api.get(
          '/stock-adjustments/preview',
          {
            params: {
              product_id: selectedProduct.id,
              physical_stock: finalPhysicalStock,
              surplus_cost_price:
                direction === 'IN' && surplusCostPrice
                  ? Number(surplusCostPrice) / adjustmentConversion
                  : undefined,
              incoming_batches_json:
                direction === 'IN' ? incomingBatchesJson : undefined,
            },
          },
        );

        if (!cancelled) {
          setPreview(response.data);
        }
      } catch (error) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(
            getApiMessage(
              error,
              'Preview adjustment belum dapat dihitung.',
            ),
          );
        }
      } finally {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    difference,
    direction,
    adjustmentConversion,
    finalPhysicalStock,
    hasPhysicalValue,
    selectedProduct,
    surplusCostPrice,
    incomingBatchesJson,
  ]);

  const selectProduct = (product: Product) => {
    const defaultUnit = getPrimaryStockUnitName(product);
    const defaultConversion = getUnitConversion(product, defaultUnit);

    setSelectedProductId(String(product.id));
    setAdjustmentUnit(defaultUnit);
    setPhysicalStock(
      formatInputQuantity(Number(product.stock || 0) / defaultConversion),
    );
    const defaultCost =
      Number(product.cost_price || 0) > 0
        ? formatInputQuantity(Number(product.cost_price || 0) * defaultConversion)
        : '';

    setSurplusCostPrice(defaultCost);
    setIncomingBatches([]);
    setReason('');
    setNotes('');
    setPreview(null);
    setPreviewError('');
  };

  const handleAdjustmentUnitChange = (unitName: string) => {
    if (!selectedProduct) return;

    const nextUnit = normalizeUnitName(unitName);
    const nextConversion = getUnitConversion(selectedProduct, nextUnit);

    setAdjustmentUnit(nextUnit);
    setPhysicalStock(
      formatInputQuantity(Number(selectedProduct.stock || 0) / nextConversion),
    );
    setSurplusCostPrice(
      Number(selectedProduct.cost_price || 0) > 0
        ? formatInputQuantity(Number(selectedProduct.cost_price || 0) * nextConversion)
        : '',
    );
    setIncomingBatches([]);
    setReason('');
    setPreview(null);
    setPreviewError('');
  };

  const handlePhysicalStockChange = (rawValue: string) => {
    const normalizedValue = normalizeDecimalInput(rawValue);

    if (normalizedValue.trim() === '') {
      if (direction !== 'SAME') {
        setReason('');
      }

      setPhysicalStock('');
      return;
    }

    if (!/^\d*(?:\.\d{0,2})?$/.test(normalizedValue)) {
      return;
    }

    const parsedValue = Number(normalizedValue);

    if (!Number.isFinite(parsedValue) || parsedValue < 0) {
      return;
    }

    const nextDifference = selectedProduct
      ? roundQuantity(parsedValue * adjustmentConversion - currentStock)
      : 0;

    const nextDirection: AdjustmentDirection =
      nextDifference > 0
        ? 'IN'
        : nextDifference < 0
        ? 'OUT'
        : 'SAME';

    if (nextDirection !== direction) {
      setReason('');
    }

    setPhysicalStock(normalizedValue);
  };

  const resetForm = () => {
    setSelectedProductId('');
    setAdjustmentUnit('');
    setPhysicalStock('');
    setReason('');
    setSurplusCostPrice('');
    setIncomingBatches([]);
    setNotes('');
    setSearch('');
    setPreview(null);
    setPreviewError('');
  };

  const updateIncomingBatch = (
    id: string,
    field: 'qty' | 'cost_price' | 'notes',
    value: string,
  ) => {
    setIncomingBatches((current) =>
      current.map((batch) =>
        batch.id === id ? { ...batch, [field]: value } : batch,
      ),
    );
  };

  const addIncomingBatch = () => {
    const remainingQty = Math.max(
      incomingAdjustmentQtyInUnit - incomingBatchQtyInputTotal,
      0,
    );

    const defaultCost =
      incomingBatches[0]?.cost_price ||
      surplusCostPrice ||
      (Number(selectedProduct?.cost_price || 0) > 0
        ? formatInputQuantity(
            Number(selectedProduct?.cost_price || 0) * adjustmentConversion,
          )
        : '');

    setIncomingBatches((current) => [
      ...current,
      createIncomingBatchRow(
        remainingQty > 0 ? String(remainingQty) : '',
        defaultCost,
      ),
    ]);
  };

  const removeIncomingBatch = (id: string) => {
    setIncomingBatches((current) =>
      current.length <= 1
        ? current
        : current.filter((batch) => batch.id !== id),
    );
  };

  const handleSubmit = async () => {
    if (!selectedProduct) {
      toast.warning(
        'Produk belum dipilih',
        'Pilih produk yang ingin dikoreksi.',
      );
      return;
    }

    if (!hasPhysicalValue) {
      toast.warning(
        'Stok fisik wajib diisi',
        'Masukkan hasil pengecekan stok fisik.',
      );
      return;
    }

    if (
      !Number.isFinite(finalPhysicalStock) ||
      finalPhysicalStock < 0
    ) {
      toast.warning(
        'Stok fisik tidak valid',
        'Stok fisik tidak boleh negatif.',
      );
      return;
    }

    if (difference === 0) {
      toast.warning(
        'Tidak ada selisih stok',
        'Stok fisik sama dengan stok sistem.',
      );
      return;
    }

    if (!reason) {
      toast.warning(
        'Alasan wajib dipilih',
        'Pilih alasan stock adjustment terlebih dahulu.',
      );
      return;
    }

    if (direction === 'IN') {
      if (parsedIncomingBatches.length === 0) {
        toast.warning(
          'Rincian batch wajib diisi',
          'Isi minimal 1 batch untuk stok masuk.',
        );
        return;
      }

      const invalidBatch = parsedIncomingBatches.find(
        (batch) => batch.qty <= 0 || batch.cost_price <= 0,
      );

      if (invalidBatch) {
        toast.warning(
          'Rincian batch belum valid',
          'Setiap batch harus memiliki qty dan modal/HPP lebih dari nol.',
        );
        return;
      }

      if (!incomingBatchQtyMatches) {
        toast.warning(
          'Total qty batch belum sesuai',
          `Total rincian batch harus sama dengan selisih stok masuk ${formatStock(
            incomingAdjustmentQty,
          )} ${selectedProduct.base_unit}.`,
        );
        return;
      }
    }

    if (previewError || !preview) {
      toast.warning(
        'Preview belum valid',
        previewError ||
          'Tunggu sampai perhitungan batch selesai.',
      );
      return;
    }

    const impactText =
      direction === 'OUT'
        ? adjustmentAffectsProfit
          ? `Kerugian persediaan ${formatRupiah(
              preview.total_cost,
            )}`
          : `Koreksi stok/migrasi senilai ${formatRupiah(
              preview.total_cost,
            )} tanpa memotong laba`
        : `Batch surplus baru senilai ${formatRupiah(
            preview.total_cost,
          )}`;

    const confirmed = await confirm({
      title: 'Simpan Stock Adjustment?',
      message: `${selectedProduct.name}: ${formatStock(
        currentStockInAdjustmentUnit,
      )} menjadi ${formatStock(finalPhysicalStockInAdjustmentUnit)} ${
        selectedAdjustmentUnit
      }. Selisih ${
        difference > 0 ? '+' : ''
      }${formatStock(differenceInAdjustmentUnit)} ${
        selectedAdjustmentUnit
      }. ${impactText}.`,
      confirmText: 'Simpan Adjustment',
      cancelText: 'Batal',
      variant: 'warning',
    });

    if (!confirmed) return;

    try {
      setSaving(true);

      const response = await api.post('/stock-adjustments', {
        product_id: selectedProduct.id,
        physical_stock: finalPhysicalStock,
        reason,
        affect_profit: adjustmentAffectsProfit,
        surplus_cost_price:
          direction === 'IN' && parsedIncomingBatches.length === 1
            ? Number(parsedIncomingBatches[0].cost_price)
            : undefined,
        incoming_batches:
          direction === 'IN' ? parsedIncomingBatches : undefined,
        notes: notes.trim(),
      });

      toast.success(
        'Stock adjustment berhasil',
        direction === 'OUT'
          ? adjustmentAffectsProfit
            ? `Stok dan batch berkurang. Kerugian HPP ${formatRupiah(
                Number(response.data.total_cost || 0),
              )}.`
            : 'Stok dan batch berkurang sebagai koreksi/migrasi. Tidak masuk kerugian laba.'
          : `Stok bertambah dan batch surplus baru sudah dibuat senilai ${formatRupiah(
              Number(response.data.total_cost || 0),
            )}.`,
      );

      resetForm();
      await fetchProducts();
    } catch (error) {
      console.error('Gagal melakukan stock adjustment:', error);
      toast.error(
        'Gagal melakukan stock adjustment',
        getApiMessage(
          error,
          'Perubahan stok belum berhasil disimpan.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <StockAdjustmentSkeleton />;
  }

  return (
    <main className="studio-inventory live-inventory-page stock-adjustment-enter bqfo-adjustment w-full max-w-none space-y-3 text-slate-100">
      <style>{`
        @keyframes stockAdjustmentEnter {
          from { opacity: 0; transform: translateY(7px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .stock-adjustment-enter {
          animation: stockAdjustmentEnter 220ms ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .stock-adjustment-enter { animation: none; }
        }
      `}</style>

      <StudioInventoryNav />
      <header className="bqfo-adjustment-hero flex flex-col gap-3 border-b border-white/[0.08] pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-base font-black tracking-tight text-slate-100">
            Opname & koreksi stok
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-slate-500">
            Koreksi stok fisik, batch, dan pilih apakah selisih kurang masuk kerugian.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/stock-movements')}
          className="flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 text-[10px] font-black text-slate-300 transition hover:bg-white/[0.055]"
        >
          <Boxes size={14} />
          Riwayat Mutasi
        </button>
      </header>

      {loadError && (
        <div className="flex flex-col gap-3 border-b border-rose-500/20 bg-rose-500/[0.045] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-rose-200">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => void fetchProducts()}
            className="cursor-pointer text-xs font-black text-rose-100 underline decoration-rose-300/30 underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="bqfo-adjustment-metrics live-opname-metrics grid overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.012] sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-r xl:border-b-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/[0.07] text-cyan-300 ring-1 ring-cyan-400/15">
            <PackageSearch size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Produk
            </p>
            <p className="number-display mt-1 text-base font-black text-cyan-300">
              {products.length}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Produk aktif di sistem
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-b-0 xl:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.035] text-slate-500 ring-1 ring-white/[0.07]">
            <Boxes size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Stok Sistem
            </p>
            <p className="number-display mt-1 text-base font-black text-slate-100">
              {selectedProduct
                ? formatStockUnit(
                    defaultStockPresentation.primaryQty,
                    defaultStockPresentation.primaryUnit,
                  )
                : '-'}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              {selectedProduct && defaultStockPresentation.showBase
                ? `= ${formatStockUnit(
                    defaultStockPresentation.baseQty,
                    defaultStockPresentation.baseUnit,
                  )}`
                : 'Sebelum koreksi'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border-b border-white/[0.07] px-3 py-2.5 sm:border-b-0 sm:border-r">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/[0.07] text-amber-300 ring-1 ring-amber-400/15">
            <ClipboardCheck size={16} />
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Stok Fisik
            </p>
            <p className="number-display mt-1 text-base font-black text-amber-300">
              {selectedProduct && hasPhysicalValue
                ? formatStockUnit(
                    finalPhysicalStockPresentation.primaryQty,
                    finalPhysicalStockPresentation.primaryUnit,
                  )
                : '-'}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              {selectedProduct &&
              hasPhysicalValue &&
              finalPhysicalStockPresentation.showBase
                ? `= ${formatStockUnit(
                    finalPhysicalStockPresentation.baseQty,
                    finalPhysicalStockPresentation.baseUnit,
                  )}`
                : 'Hasil pengecekan'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 px-3 py-2.5">
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-xl ring-1 ${
              direction === 'IN'
                ? 'bg-emerald-500/[0.07] text-emerald-300 ring-emerald-400/15'
                : direction === 'OUT'
                ? 'bg-rose-500/[0.07] text-rose-300 ring-rose-400/15'
                : 'bg-white/[0.035] text-slate-500 ring-white/[0.07]'
            }`}
          >
            {direction === 'IN' ? (
              <TrendingUp size={16} />
            ) : direction === 'OUT' ? (
              <TrendingDown size={16} />
            ) : (
              <Equal size={16} />
            )}
          </span>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.11em] text-slate-600">
              Selisih
            </p>
            <p
              className={`number-display mt-1 text-base font-black ${
                direction === 'IN'
                  ? 'text-emerald-300'
                  : direction === 'OUT'
                  ? 'text-rose-300'
                  : 'text-slate-100'
              }`}
            >
              {selectedProduct && hasPhysicalValue
                ? `${difference > 0 ? '+' : ''}${formatStock(differenceInAdjustmentUnit)} ${selectedAdjustmentUnit}`
                : '-'}
            </p>
            <p className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Perubahan stok
            </p>
          </div>
        </div>
      </section>

      <div className="studio-adjustment-workspace live-opname-workspace grid min-h-0 gap-3 xl:grid-cols-[minmax(330px,0.92fr)_minmax(380px,1.08fr)]">
        <section className="bqfo-adjustment-selector min-h-0 overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.018]">
          <div className="border-b border-white/[0.08] p-3.5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-sm font-black text-slate-200">
                  Pilih Produk
                </h2>
                <p className="mt-1 text-[10px] font-semibold text-slate-600">
                  Kabel dan pipa dapat diinput dalam pecahan meter.
                </p>
              </div>
              <span className="text-[9px] font-black text-slate-700">
                {filteredProducts.length} hasil
              </span>
            </div>

            <div className="relative mt-3">
              <Search
                size={15}
                className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-slate-600"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari SKU / nama produk..."
                className="h-11 w-full border-b border-white/[0.10] bg-transparent pl-7 pr-9 text-xs font-bold text-slate-200 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-0 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/[0.05] hover:text-slate-300"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {selectedProduct && <div className="studio-adjustment-jump">
            <span>{selectedProduct.name}</span>
            <button type="button" onClick={() => {
              document.getElementById("studio-adjustment-editor")?.scrollIntoView({ block: "start" });
            }}>Lanjut koreksi →</button>
          </div>}
          <div className="max-h-[520px] overflow-y-auto overscroll-contain">
            {filteredProducts.length === 0 ? (
              <div className="flex min-h-[300px] flex-col items-center justify-center px-6 text-center">
                <PackageSearch size={22} className="text-slate-600" />
                <p className="mt-4 text-sm font-black text-slate-400">
                  Produk tidak ditemukan
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {filteredProducts.map((product) => {
                  const active =
                    selectedProductId === String(product.id);

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => selectProduct(product)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left transition ${
                        active
                          ? 'bg-cyan-400/[0.075]'
                          : 'hover:bg-white/[0.025]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p
                            className={`truncate text-xs font-black ${
                              active
                                ? 'text-cyan-200'
                                : 'text-slate-200'
                            }`}
                          >
                            {product.name}
                          </p>
                          {active && (
                            <Check size={13} className="text-cyan-300" />
                          )}
                        </div>
                        <p className="mt-1 truncate text-[9px] font-semibold text-slate-600">
                          {product.sku} · {formatStockUnit(
                            getStockPresentation(product).primaryQty,
                            getStockPresentation(product).primaryUnit,
                          )}{getStockPresentation(product).showBase
                            ? ` = ${formatStockUnit(
                                getStockPresentation(product).baseQty,
                                getStockPresentation(product).baseUnit,
                              )}`
                            : ''}
                        </p>
                      </div>

                      <p className="number-display shrink-0 text-xs font-black text-slate-300">
                        {formatStock(getStockPresentation(product).primaryQty)}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section id="studio-adjustment-editor" className="bqfo-adjustment-editor rounded-xl border border-white/[0.08] bg-[#0a0f19] p-4">
          <div className="border-b border-white/[0.08] pb-3">
            <h2 className="mt-1.5 text-base font-black text-slate-100">
              Koreksi Stok & Batch
            </h2>
            <p className="mt-1 text-[10px] font-semibold text-slate-600">
              Stok kurang mengurangi batch. Stok lebih membuat batch baru.
            </p>
          </div>

          {!selectedProduct ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center text-center">
              <PackageSearch size={24} className="text-slate-600" />
              <p className="mt-4 text-sm font-black text-slate-400">
                Belum ada produk dipilih
              </p>
            </div>
          ) : (
            <div className="space-y-3.5 pt-4">
              <div className="border-b border-white/[0.07] pb-3">
                <p className="text-[9px] font-black uppercase tracking-[0.10em] text-slate-700">
                  Produk Terpilih
                </p>
                <p className="mt-2 text-sm font-black text-slate-200">
                  {selectedProduct.name}
                </p>
                <p className="mt-1 text-[9px] font-semibold text-slate-600">
                  {selectedProduct.sku} · Default {defaultStockPresentation.primaryUnit}
                  {defaultStockPresentation.showBase
                    ? ` · Base ${defaultStockPresentation.baseUnit}`
                    : ''}
                </p>
              </div>

              {selectedProductUnitOptions.length > 1 && (
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                    Satuan Adjustment
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selectedProductUnitOptions.map((unit) => {
                      const unitName = normalizeUnitName(unit.unit_name);
                      const active = unitName === selectedAdjustmentUnit;
                      const conversion = Number(unit.conversion_qty || 1);

                      return (
                        <button
                          key={unitName}
                          type="button"
                          onClick={() => handleAdjustmentUnitChange(unitName)}
                          className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                            active
                              ? 'border-cyan-400/30 bg-cyan-400/[0.07]'
                              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]'
                          }`}
                        >
                          <span
                            className={`text-[10px] font-black ${
                              active ? 'text-cyan-300' : 'text-slate-300'
                            }`}
                          >
                            {unitName}
                          </span>
                          <span className="mt-1.5 block text-[8px] font-semibold leading-4 text-slate-600">
                            {conversion === 1
                              ? `1 ${unitName} = 1 ${selectedProduct.base_unit}`
                              : `1 ${unitName} = ${formatStock(conversion)} ${selectedProduct.base_unit}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                  Stok Fisik
                </span>
                <div className="flex h-12 items-center rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 transition focus-within:border-cyan-400/35">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="numeric"
                    value={physicalStock}
                    onChange={(event) =>
                      handlePhysicalStockChange(event.target.value)
                    }
                  />
                  <span className="ml-3 shrink-0 text-xs font-black text-slate-600">
                    {selectedAdjustmentUnit}
                  </span>
                </div>
              </label>

              {direction !== 'SAME' && (
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                    Alasan Adjustment
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {reasonOptions.map((option) => {
                      const active = reason === option.value;

                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setReason(option.value)}
                          className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                            active
                              ? direction === 'OUT'
                                ? 'border-rose-400/30 bg-rose-400/[0.07]'
                                : 'border-emerald-400/30 bg-emerald-400/[0.07]'
                              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]'
                          }`}
                        >
                          <span
                            className={`text-[10px] font-black ${
                              active
                                ? direction === 'OUT'
                                  ? 'text-rose-300'
                                  : 'text-emerald-300'
                                : 'text-slate-300'
                            }`}
                          >
                            {option.label}
                          </span>
                          <span className="mt-1.5 block text-[8px] font-semibold leading-4 text-slate-600">
                            {option.note}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {direction === 'IN' && (
                <div className="space-y-2.5">
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                        Rincian Batch Stok Masuk
                      </p>
                      <p className="mt-1 text-[9px] font-semibold text-slate-700">
                        Total qty harus sama dengan selisih +{formatStock(incomingAdjustmentQtyInUnit)} {selectedAdjustmentUnit}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={addIncomingBatch}
                      className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.06] px-2.5 text-[9px] font-black text-emerald-300 transition hover:bg-emerald-400/[0.10]"
                    >
                      <Plus size={12} />
                      Batch
                    </button>
                  </div>

                  <div className="space-y-2">
                    {incomingBatches.map((batch, index) => (
                      <div
                        key={batch.id}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.018] p-2.5"
                      >
                        <div className="mb-2 flex items-center justify-between gap-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.10em] text-slate-600">
                            Batch {index + 1}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeIncomingBatch(batch.id)}
                            disabled={incomingBatches.length <= 1}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Minus size={13} />
                          </button>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)]">
                          <label>
                            <span className="mb-1.5 block text-[8px] font-black uppercase text-slate-700">
                              Qty ({selectedAdjustmentUnit})
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={batch.qty}
                              onChange={(event) =>
                                updateIncomingBatch(
                                  batch.id,
                                  'qty',
                                  event.target.value,
                                )
                              }
                              className="number-display h-10 w-full border-b border-white/[0.10] bg-transparent text-xs font-black text-slate-200 outline-none focus:border-emerald-400/45"
                            />
                          </label>

                          <label>
                            <span className="mb-1.5 block text-[8px] font-black uppercase text-slate-700">
                              HPP / Modal per {selectedAdjustmentUnit}
                            </span>
                            <div className="flex h-10 items-center border-b border-white/[0.10] focus-within:border-emerald-400/45">
                              <span className="mr-2 text-[10px] font-black text-slate-600">
                                Rp
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={batch.cost_price}
                                onChange={(event) =>
                                  updateIncomingBatch(
                                    batch.id,
                                    'cost_price',
                                    event.target.value,
                                  )
                                }
                                className="number-display min-w-0 flex-1 bg-transparent text-xs font-black text-slate-200 outline-none"
                              />
                            </div>
                          </label>
                        </div>

                        <label className="mt-2 block">
                          <span className="mb-1.5 block text-[8px] font-black uppercase text-slate-700">
                            Catatan Batch
                          </span>
                          <input
                            value={batch.notes}
                            onChange={(event) =>
                              updateIncomingBatch(
                                batch.id,
                                'notes',
                                event.target.value,
                              )
                            }
                            placeholder="Opsional, contoh: stok gudang belakang"
                            className="h-9 w-full border-b border-white/[0.10] bg-transparent text-[10px] font-semibold text-slate-300 outline-none placeholder:text-slate-700 focus:border-emerald-400/45"
                          />
                        </label>
                      </div>
                    ))}
                  </div>

                  <div
                    className={`rounded-xl border px-3 py-2 text-[10px] font-semibold ${
                      incomingBatchQtyMatches
                        ? 'border-emerald-400/15 bg-emerald-400/[0.035] text-emerald-200'
                        : 'border-amber-400/15 bg-amber-400/[0.035] text-amber-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span>Total Qty Batch</span>
                      <span className="number-display font-black">
                        {formatStock(incomingBatchQtyInputTotal)} / {formatStock(incomingAdjustmentQtyInUnit)} {selectedAdjustmentUnit}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span>Total Nilai Masuk</span>
                      <span className="number-display font-black">
                        {formatRupiah(incomingBatchTotalCost)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div
                className={`relative min-h-[104px] rounded-xl border p-3 ${
                  direction === 'OUT'
                    ? 'border-rose-400/15 bg-rose-400/[0.035]'
                    : direction === 'IN'
                    ? 'border-emerald-400/15 bg-emerald-400/[0.035]'
                    : 'border-white/[0.08] bg-white/[0.02]'
                }`}
              >
                {previewError ? (
                  <div className="flex min-h-[82px] items-center gap-2">
                    <AlertTriangle
                      size={14}
                      className="shrink-0 text-rose-300"
                    />

                    <p className="text-[10px] font-semibold leading-5 text-rose-200">
                      {previewError}
                    </p>
                  </div>
                ) : preview ? (
                  <div
                    className={`space-y-3 transition-opacity duration-150 ${
                      previewLoading ? 'opacity-45' : 'opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-[10px] font-black text-slate-300">
                        {direction === 'OUT'
                          ? adjustmentAffectsProfit
                            ? 'Nilai Kerugian HPP'
                            : 'Nilai Koreksi Stok'
                          : 'Nilai Persediaan Masuk'}
                      </p>

                      <p
                        className={`number-display text-sm font-black ${
                          direction === 'OUT'
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {formatRupiah(preview.total_cost)}
                      </p>
                    </div>

                    {direction === 'OUT' && (
                      <>
                        <div className="flex items-center justify-between gap-4 text-[9px] font-semibold text-slate-600">
                          <span>Strategi batch</span>

                          <span className="font-black text-slate-400">
                            {preview.batch_strategy || 'FIFO'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-4 text-[9px] font-semibold text-slate-600">
                          <span>Batch yang terpotong</span>

                          <span className="font-black text-slate-400">
                            {preview.allocations.length} batch
                          </span>
                        </div>
                      </>
                    )}

                    {direction === 'IN' && (
                      <div className="space-y-1.5 text-[9px] font-semibold leading-4 text-slate-600">
                        <p>
                          Sistem akan membuat{' '}
                          <span className="font-black text-slate-300">
                            {preview.incoming_batches?.length || parsedIncomingBatches.length || 1} batch
                          </span>{' '}
                          adjustment baru sebanyak{' '}
                          <span className="font-black text-slate-300">
                            {formatStock(Math.abs(differenceInAdjustmentUnit))}{' '}
                            {selectedAdjustmentUnit}
                          </span>
                          .
                        </p>
                        {Number(preview.component_total_cost || 0) > 0 && (
                          <p>
                            Komponen otomatis ikut masuk senilai{' '}
                            <span className="font-black text-slate-300">
                              {formatRupiah(Number(preview.component_total_cost || 0))}
                            </span>
                            .
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex min-h-[82px] items-center">
                    <p className="text-[10px] font-semibold text-slate-600">
                      Ubah stok fisik untuk melihat dampak adjustment.
                    </p>
                  </div>
                )}

                {previewLoading && (
                  <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#0a0f19]/90 px-2.5 py-1.5 shadow-lg">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-300" />

                    <span className="text-[8px] font-black text-slate-400">
                      Memperbarui
                    </span>
                  </div>
                )}
              </div>

              <label className="block">
                <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.11em] text-slate-600">
                  Catatan
                </span>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Contoh: kabel dipakai 7,5 meter untuk toko, barang rusak, atau hasil stock opname"
                  className="w-full resize-none border-b border-white/[0.10] bg-transparent py-2 text-sm font-semibold leading-5 text-slate-300 outline-none transition placeholder:text-slate-700 focus:border-cyan-400/45"
                />
              </label>

              {direction === 'OUT' && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-400/15 bg-amber-400/[0.035] p-3">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-300" />
                  <p className="text-[10px] font-semibold leading-5 text-slate-600">
                    Jika memilih Koreksi Stok / Migrasi, batch tetap berkurang tetapi tidak masuk kerugian laba. Pilih Selisih / Hilang atau Barang Rusak jika memang ingin dicatat sebagai kerugian persediaan.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={saving || previewLoading}
                className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 text-xs font-black text-[rgb(var(--btp-primary-foreground))] transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save size={15} />
                {saving ? 'Menyimpan...' : 'Simpan Adjustment'}
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}