type ExchangePrintItem = {
  id: number;
  name: string;
  qty: number | string;
  unit?: string | null;
  unitPrice: number | string;
  total: number | string;
};

type PaymentBreakdownItem = {
  payment_method: string;
  amount: number;
};

type ExchangePrintProps = {
  storeName?: string;
  storeAddress?: string;
  storePhone?: string;
  storeLogoUrl?: string;
  exchangeNumber: string;
  invoiceNumber: string;
  date: string;
  customerName?: string | null;
  oldItems: ExchangePrintItem[];
  newItems: ExchangePrintItem[];
  oldTotal: number | string;
  newTotal: number | string;
  differenceAmount: number | string;
  settlementType: string;
  paymentMethod?: string | null;
  refundMethod?: string | null;
  notes?: string | null;
  previousPaidAmount?: number | string | undefined | null;
  previousRemainingAmount?: number | string | undefined | null;
  newRemainingAmount?: number | string | undefined | null;
  paymentStatus?: string | null;
  transactionType?: string | null;
  paymentBreakdown?: PaymentBreakdownItem[];
};

type SettlementKind = 'CUSTOMER_PAYS' | 'STORE_REFUNDS' | 'EVEN';

function formatMoney(
  value: number | string | undefined | null,
) {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function formatQty(value: number | string) {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function normalizePrintText(value: string | undefined | null) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isControlBoxName(value: string | undefined | null) {
  return /control\s*box|controlbox|ctrl\s*box/i.test(String(value || ''));
}

function isHeadTankName(value: string | undefined | null) {
  return /\b(head|kepala)\b.*\b(tabung|filter)\b|\b(tabung|filter)\b.*\b(head|kepala)\b/i.test(
    String(value || ''),
  );
}

function getIncludedComponentShortLabel(value: string | undefined | null) {
  if (isControlBoxName(value)) return 'Control Box';
  if (isHeadTankName(value)) return 'Head';
  return '';
}

function isIncludedComponentName(value: string | undefined | null) {
  return Boolean(getIncludedComponentShortLabel(value));
}

function formatStandaloneHeadTankName(value: string) {
  return normalizePrintText(value)
    .replace(/\bkepala\s+tabung\b/gi, 'Head Tabung')
    .replace(/\btabung\s+head\b/gi, 'Head Tabung')
    .replace(/\bhead\s+filter\b/gi, 'Head Filter')
    .replace(/\s+/g, ' ')
    .trim();
}

function simplifyIncludedComponents(value: string) {
  return normalizePrintText(value)
    .split(/\s+\+\s+/)
    .map((segment) => getIncludedComponentShortLabel(segment) || segment.trim())
    .filter(Boolean)
    .join(' + ');
}

function appendControlBoxToName(value: string, componentName?: string | null) {
  const normalized = normalizePrintText(value);
  const componentLabel = getIncludedComponentShortLabel(componentName) || 'Control Box';

  if (!normalized) return componentLabel;

  const segments = normalized
    .split(/\s+\+\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.some((segment) => getIncludedComponentShortLabel(segment) === componentLabel)) {
    return simplifyIncludedComponents(normalized);
  }

  if (isIncludedComponentName(normalized)) {
    return simplifyIncludedComponents(normalized);
  }

  return simplifyIncludedComponents(`${normalized} + ${componentLabel}`);
}

function isFreeIncludedControlBox(item: ExchangePrintItem) {
  return (
    isIncludedComponentName(item.name) &&
    Number(item.unitPrice || 0) <= 0 &&
    Number(item.total || 0) <= 0
  );
}

function formatStandaloneIncludedComponentName(value: string) {
  if (isControlBoxName(value)) return simplifyIncludedComponents(value) || 'Control Box';
  if (isHeadTankName(value)) return formatStandaloneHeadTankName(value);
  return normalizePrintText(value);
}

function mergeIncludedControlBoxItems(items: ExchangePrintItem[]) {
  const result: ExchangePrintItem[] = [];
  let pendingComponentCount = 0;
  let pendingComponentName = 'Komponen';

  for (const item of items) {
    if (isFreeIncludedControlBox(item)) {
      pendingComponentName = normalizePrintText(item.name) || pendingComponentName;

      if (result.length > 0) {
        const previous = result[result.length - 1];

        if (!isIncludedComponentName(previous.name) || previous.total !== item.total) {
          result[result.length - 1] = {
            ...previous,
            name: appendControlBoxToName(previous.name, item.name),
          };

          continue;
        }
      }

      pendingComponentCount += 1;
      continue;
    }

    const nextItem = { ...item };

    if (pendingComponentCount > 0) {
      nextItem.name = appendControlBoxToName(nextItem.name, pendingComponentName);
      pendingComponentCount = 0;
    } else if (isIncludedComponentName(nextItem.name)) {
      nextItem.name = formatStandaloneIncludedComponentName(nextItem.name);
    }

    result.push(nextItem);
  }

  if (pendingComponentCount > 0 && result.length === 0) {
    result.push({
      id: 0,
      name: formatStandaloneIncludedComponentName(pendingComponentName),
      qty: pendingComponentCount,
      unit: 'PCS',
      unitPrice: 0,
      total: 0,
    });
  }

  return result;
}


function NcrRule() {
  return <div className="ncr-rule" aria-hidden="true" />;
}

function NcrMetaLine({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <p
      className="ncr-meta-line"
      style={{
        display: 'block',
        margin: '0 0 0.7mm',
        lineHeight: 1.2,
        whiteSpace: 'normal',
        wordBreak: 'break-word',
      }}
    >
      {label}: {value || '-'}
    </p>
  );
}

function resolveSettlementKind(
  settlementType: string,
  differenceAmount: number,
): SettlementKind {
  const normalized = settlementType
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (
    normalized.includes('REFUND') ||
    normalized.includes('STORE_PAYS') ||
    normalized.includes('RETURN_TO_CUSTOMER') ||
    normalized.includes('CUSTOMER_RECEIVES')
  ) {
    return 'STORE_REFUNDS';
  }

  if (
    normalized.includes('CUSTOMER_PAYS') ||
    normalized.includes('ADDITIONAL_PAYMENT') ||
    normalized.includes('PAY_DIFFERENCE') ||
    normalized.includes('ADD_PAYMENT')
  ) {
    return 'CUSTOMER_PAYS';
  }

  if (
    normalized.includes('EVEN') ||
    normalized.includes('NONE') ||
    normalized.includes('NO_DIFFERENCE') ||
    differenceAmount === 0
  ) {
    return 'EVEN';
  }

  return differenceAmount < 0
    ? 'STORE_REFUNDS'
    : 'CUSTOMER_PAYS';
}

export default function ExchangePrint({
  storeName = '',
  storeAddress = '',
  storePhone = '',
  storeLogoUrl = '',
  exchangeNumber,
  invoiceNumber,
  date,
  customerName = 'Umum',
  oldItems,
  newItems,
  oldTotal,
  newTotal,
  differenceAmount,
  settlementType,
  notes,
  newRemainingAmount,
  paymentStatus = '',
  transactionType = '',
}: ExchangePrintProps) {
  const cleanStoreName = normalizePrintText(storeName);
  const cleanStoreAddress = normalizePrintText(storeAddress);
  const cleanStorePhone = normalizePrintText(storePhone);
  const cleanStoreLogoUrl = normalizePrintText(storeLogoUrl);
  const hasStoreHeader = Boolean(
    cleanStoreLogoUrl || cleanStoreName || cleanStoreAddress || cleanStorePhone,
  );

  const oldTotalPrint = Number(oldTotal || 0);
  const newTotalPrint = Number(newTotal || 0);

  const printableOldItems = mergeIncludedControlBoxItems(oldItems);
  const printableNewItems = mergeIncludedControlBoxItems(newItems);

  // differenceAmount adalah selisih manual resmi dari transaksi exchange.
  // Jangan menghitung ulang dari oldTotal dan newTotal.
  const manualDifference = Number(differenceAmount || 0);
  const differencePrint = Math.abs(manualDifference);
  const settlementKind = resolveSettlementKind(
    settlementType,
    manualDifference,
  );

  const remainingNow = Number(newRemainingAmount || 0);
  const hasRemaining = remainingNow > 0;
  const totalPaidPrint = hasRemaining
    ? Math.max(newTotalPrint - remainingNow, 0)
    : newTotalPrint;

  const settlementLabel =
    settlementKind === 'CUSTOMER_PAYS'
      ? 'TAMBAH BAYAR'
      : settlementKind === 'STORE_REFUNDS'
        ? 'DIKEMBALIKAN'
        : 'SELISIH';

  const normalizedStatus = String(paymentStatus || '')
    .trim()
    .toUpperCase();

  const statusText = hasRemaining
    ? normalizedStatus === 'DEBT' ||
      transactionType === 'DEBT'
      ? 'HUTANG'
      : 'BELUM LUNAS'
    : settlementKind === 'STORE_REFUNDS'
      ? 'REFUND SELESAI'
      : 'LUNAS';

  return (
    <div className="receipt-print hidden">
      <div
        className="ncr-receipt"
        style={{
          boxSizing: 'border-box',
          paddingTop: '0mm',
          paddingBottom: '0mm',
        }}
      >
        <header className="ncr-center">
          {hasStoreHeader && (
            <>
              {cleanStoreLogoUrl && (
                <img
                  className="ncr-store-logo"
                  src={cleanStoreLogoUrl}
                  alt=""
                  style={{
                    display: 'block',
                    width: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 26mm))',
                    maxWidth: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 26mm))',
                    maxHeight: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 26mm))',
                    height: 'auto',
                    margin: '0 auto 1mm',
                  }}
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                />
              )}

              {cleanStoreName && (
                <h1 className="ncr-store-name">{cleanStoreName}</h1>
              )}

              {(cleanStoreAddress || cleanStorePhone) && (
                <div className="ncr-store-info">
                  {cleanStoreAddress && <p>{cleanStoreAddress}</p>}
                  {cleanStorePhone && <p>{cleanStorePhone}</p>}
                </div>
              )}
            </>
          )}

          <h2 className="ncr-title">NOTA TUKAR BARANG</h2>
        </header>

        <NcrRule />

        <section className="ncr-meta">
          <NcrMetaLine label="NO" value={exchangeNumber} />
          <NcrMetaLine label="TGL" value={date} />
          <p>REF : {invoiceNumber}</p>
          <p>CUST: {customerName || 'Umum'}</p>
        </section>

        <NcrRule />

        <section className="ncr-items">
          <p className="ncr-item-name">BARANG DIKEMBALIKAN</p>

          {printableOldItems.map((item, index) => (
            <article
              key={`old-${item.id}-${index}`}
              className="ncr-item"
            >
              <p className="ncr-item-name">{item.name}</p>
              <div className="ncr-item-detail">
                <span>
                  {formatQty(item.qty)}
                  {item.unit ? ` ${item.unit}` : ''} x{' '}
                  {formatMoney(item.unitPrice)}
                </span>
                <strong>{formatMoney(item.total)}</strong>
              </div>
            </article>
          ))}
        </section>

        <NcrRule />

        <section className="ncr-items">
          <p className="ncr-item-name">BARANG PENGGANTI</p>

          {printableNewItems.map((item, index) => (
            <article
              key={`new-${item.id}-${index}`}
              className="ncr-item"
            >
              <p className="ncr-item-name">{item.name}</p>
              <div className="ncr-item-detail">
                <span>
                  {formatQty(item.qty)}
                  {item.unit ? ` ${item.unit}` : ''} x{' '}
                  {formatMoney(item.unitPrice)}
                </span>
                <strong>{formatMoney(item.total)}</strong>
              </div>
            </article>
          ))}
        </section>

        <NcrRule />

        <section className="ncr-summary">
          <div className="ncr-summary-row">
            <span>Nilai barang lama</span>
            <span>{formatMoney(oldTotalPrint)}</span>
          </div>

          <div className="ncr-summary-row">
            <span>Nilai barang baru</span>
            <span>{formatMoney(newTotalPrint)}</span>
          </div>

          <div className="ncr-summary-row ncr-grand-total">
            <strong>{settlementLabel}</strong>
            <strong>Rp{formatMoney(differencePrint)}</strong>
          </div>

          <div className="ncr-summary-row">
            <span>Total dibayar</span>
            <strong>{formatMoney(totalPaidPrint)}</strong>
          </div>

          {hasRemaining && (
            <div className="ncr-summary-row ncr-debt">
              <strong>Sisa sekarang</strong>
              <strong>Rp{formatMoney(remainingNow)}</strong>
            </div>
          )}

          {hasRemaining && (
            <div className="ncr-status">{statusText}</div>
          )}
        </section>

        {notes?.trim() && (
          <>
            <NcrRule />
            <section className="ncr-meta">
              <p>CATATAN: {notes.trim()}</p>
            </section>
          </>
        )}

        <NcrRule />

        <footer className="ncr-footer">
          <p>Barang telah ditukar sesuai kesepakatan.</p>
        </footer>
      </div>
    </div>
  );
}
