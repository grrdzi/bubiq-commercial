type ReceiptItem = {
  id?: number;
  name: string;
  qty: number;
  price: number;
  discount?: number;
  subtotal: number;
  group_name?: string | null;
};

type PaymentBreakdownItem = {
  payment_method: string;
  amount: number;
};

type ReceiptPrintProps = {
  storeName?: string;
  storeAddress?: string;
  storePhone?: string;
  storeLogoUrl?: string;
  invoiceNumber: string;
  date: string;
  dueDate?: string | null;
  cashierName?: string | null;
  customerName?: string | null;
  paymentMethod?: string | null;
  items: ReceiptItem[];
  total: number;
  subtotal?: number;
  discount?: number;
  paidAmount?: number;
  changeAmount?: number;
  footer?: string;
  paymentBreakdown?: PaymentBreakdownItem[];
  remainingAmount?: number;
  paymentStatus?: string;
  transactionType?: string | null;
};

type GroupedReceiptItem = {
  key: string;
  name: string;
  qty: number;
  price: number;
  discount: number;
  subtotal: number;
  groupName: string | null;
  itemCount: number;
  childNames: string[];
};

function formatMoney(value: number | string | undefined | null) {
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

function formatDueDate(value: string | undefined | null) {
  const rawValue = normalizePrintText(String(value || ''));

  if (!rawValue) return '';

  const isoDateOnly = rawValue.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (isoDateOnly) {
    const [, year, month, day] = isoDateOnly;
    return `${day}/${month}/${year}`;
  }

  return rawValue;
}

function getSavedFooter(fallback: string) {
  // Store settings dari backend/props adalah sumber utama.
  // Jangan hidupkan kembali footer lama dari localStorage saat settings kosong.
  return normalizePrintText(fallback || '');
}

function normalizePrintText(value: string) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePaymentMethod(value: string | undefined | null) {
  const method = normalizePrintText(value || '');

  return method || 'BAYAR';
}

function compactPaymentBreakdown(payments: PaymentBreakdownItem[]) {
  const grouped = new Map<string, number>();

  payments
    .filter((payment) => Number(payment.amount || 0) > 0)
    .forEach((payment) => {
      const method = normalizePaymentMethod(payment.payment_method);
      grouped.set(method, (grouped.get(method) || 0) + Number(payment.amount || 0));
    });

  return Array.from(grouped.entries()).map(([payment_method, amount]) => ({
    payment_method,
    amount,
  }));
}

function getNegativePaymentTotal(payments: PaymentBreakdownItem[]) {
  return payments
    .filter((payment) => Number(payment.amount || 0) < 0)
    .reduce((sum, payment) => sum + Math.abs(Number(payment.amount || 0)), 0);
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

function simplifyControlBoxForPackage(value: string) {
  const normalized = normalizePrintText(value);

  return normalized
    .split(/\s+\+\s+/)
    .map((segment) => getIncludedComponentShortLabel(segment) || segment.trim())
    .filter(Boolean)
    .join(' + ');
}

function isPumpSetWithControlBoxName(value: string) {
  const normalized = normalizePrintText(value);

  if (!isIncludedComponentName(normalized)) {
    return false;
  }

  const segments = normalized
    .split(/\s+\+\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  return (
    segments.length > 1 &&
    segments.some((segment) => isIncludedComponentName(segment)) &&
    segments.some((segment) => !isIncludedComponentName(segment))
  );
}

function formatStandaloneControlBoxName(value: string) {
  const normalized = normalizePrintText(value)
    .replace(/\bcontrolbox\b/gi, 'Control Box')
    .replace(/\bctrl\s*box\b/gi, 'Control Box')
    .replace(/\bcontrol\s*box\b/gi, 'Control Box')
    .replace(/\bSatelit\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:"|”|″|inch|in)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hpMatch = normalized.match(/\b\d+(?:[.,]\d+)?\s*HP\b/i);

  if (!hpMatch || hpMatch.index === undefined) {
    return normalized;
  }

  const brand = normalized
    .slice(0, hpMatch.index)
    .replace(/control\s*box/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return normalizePrintText(
    ['Control Box', brand, hpMatch[0].toUpperCase()]
      .filter(Boolean)
      .join(' '),
  );
}

function formatStandaloneHeadTankName(value: string) {
  return normalizePrintText(value)
    .replace(/\bkepala\s+tabung\b/gi, 'Head Tabung')
    .replace(/\btabung\s+head\b/gi, 'Head Tabung')
    .replace(/\bhead\s+filter\b/gi, 'Head Filter')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatStandaloneIncludedComponentName(value: string) {
  if (isControlBoxName(value)) return formatStandaloneControlBoxName(value);
  if (isHeadTankName(value)) return formatStandaloneHeadTankName(value);
  return normalizePrintText(value);
}

function packageHasControlBox(item: GroupedReceiptItem) {
  return item.childNames.some((childName) => isControlBoxName(childName));
}

function injectControlBoxIntoPackageName(
  value: string,
  shouldInject: boolean,
  componentName?: string | null,
) {
  const normalized = normalizePrintText(value);
  const componentLabel = getIncludedComponentShortLabel(componentName) || 'Control Box';

  if (!shouldInject || !normalized) {
    return normalized;
  }

  const segments = normalized
    .split(/\s+\+\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.some((segment) => getIncludedComponentShortLabel(segment) === componentLabel)) {
    return simplifyControlBoxForPackage(normalized);
  }

  if (segments.length <= 1) {
    return `${normalized} + ${componentLabel}`;
  }

  return simplifyControlBoxForPackage([
    segments[0],
    componentLabel,
    ...segments.slice(1),
  ].join(' + '));
}

function formatReceiptItemName(item: GroupedReceiptItem) {
  if (item.groupName) {
    const packageName = injectControlBoxIntoPackageName(
      item.name,
      packageHasControlBox(item),
    );

    return `${simplifyControlBoxForPackage(packageName)}`;
  }

  if (isPumpSetWithControlBoxName(item.name)) {
    return simplifyControlBoxForPackage(item.name);
  }

  if (isIncludedComponentName(item.name)) {
    return formatStandaloneIncludedComponentName(item.name);
  }

  return normalizePrintText(item.name);
}

function isFreeIncludedControlBox(item: ReceiptItem) {
  return (
    isIncludedComponentName(item.name) &&
    Number(item.price || 0) <= 0 &&
    Number(item.subtotal || 0) <= 0
  );
}

function mergeIncludedControlBoxItems(items: ReceiptItem[]) {
  const mergedItems: ReceiptItem[] = [];

  for (const item of items) {
    if (item.group_name?.trim()) {
      mergedItems.push(item);
      continue;
    }

    const isIncludedComponent = isFreeIncludedControlBox(item);

    if (isIncludedComponent && mergedItems.length > 0) {
      const previousItem = mergedItems[mergedItems.length - 1];

      if (!isIncludedComponentName(previousItem.name)) {
        mergedItems[mergedItems.length - 1] = {
          ...previousItem,
          name: injectControlBoxIntoPackageName(previousItem.name, true, item.name),
        };

        continue;
      }
    }

    mergedItems.push(item);
  }

  return mergedItems;
}


function NcrRule() {
  return <div className="ncr-rule" aria-hidden="true" />;
}

function NcrMetaSingleLine({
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
     {value || '-'}
    </p>
  );
}

function NcrMetaTwoColumn({
  left,
  right,
}: {
  left: string;
  right: string;
}) {
  return (
    <div
      className="ncr-meta-row"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        columnGap: '2mm',
        alignItems: 'start',
        lineHeight: 1.2,
        margin: '0 0 1mm',
      }}
    >
      <span style={{ minWidth: 0, wordBreak: 'break-word' }}>{left}</span>
      <span style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{right}</span>
    </div>
  );
}


function NcrSignature({
  label,
}: {
  label: string;
}) {
  return (
    <section
      className="ncr-signature"
      style={{
        display: 'flex',
        justifyContent: 'center',
        textAlign: 'center',
        marginTop: '3mm',
        marginBottom: '2mm',
      }}
    >
      <div
        className="ncr-signature-block"
        style={{
          width: '38mm',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div
          className="ncr-signature-space"
          style={{
            width: '100%',
            height: '12mm',
          }}
        />
        <div
          className="ncr-signature-line"
          style={{
            width: '100%',
            borderBottom: '1px solid currentColor',
            height: 0,
          }}
        />
        <p
          className="ncr-signature-label"
          style={{
            margin: '1.8mm 0 0',
            lineHeight: 1.15,
            textAlign: 'center',
            whiteSpace: 'normal',
          }}
        >
          {label}
        </p>
      </div>
    </section>
  );
}

export default function ReceiptPrint({
  storeName = '',
  storeAddress = '',
  storePhone = '',
  storeLogoUrl = '',
  invoiceNumber,
  date,
  dueDate = '',
  cashierName = '-',
  customerName = 'Umum',
  paymentMethod = '-',
  items,
  total,
  subtotal = total,
  discount = 0,
  paidAmount = 0,
  changeAmount = 0,
  footer = '',
  paymentBreakdown = [],
  remainingAmount = 0,
  transactionType = 'PAID',
}: ReceiptPrintProps) {
  const finalFooter = getSavedFooter(footer);
  const cleanStoreName = normalizePrintText(storeName || '');
  const cleanStoreAddress = normalizePrintText(storeAddress || '');
  const cleanStorePhone = normalizePrintText(storePhone || '');
  const cleanStoreLogoUrl = normalizePrintText(storeLogoUrl || '');
  const hasStoreHeader = Boolean(
    cleanStoreLogoUrl || cleanStoreName || cleanStoreAddress || cleanStorePhone,
  );
  const hasFooter = Boolean(finalFooter);

  const groupedItems = Object.values(
    mergeIncludedControlBoxItems(items).reduce<Record<string, GroupedReceiptItem>>(
      (result, item, index) => {
        const groupName = item.group_name?.trim() || null;

        const key = groupName
          ? `package-${groupName}`
          : `item-${item.id ?? index}-${index}`;

        if (!result[key]) {
          result[key] = {
            key,
            name: groupName ? groupName : item.name,
            qty: groupName ? 1 : Number(item.qty || 0),
            price: groupName ? 0 : Number(item.price || 0),
            discount: 0,
            subtotal: 0,
            groupName,
            itemCount: 0,
            childNames: [],
          };
        }

        if (groupName && isIncludedComponentName(item.name)) {
          result[key].name = injectControlBoxIntoPackageName(
            result[key].name,
            true,
            item.name,
          );
        }

        result[key].subtotal += Number(item.subtotal || 0);
        result[key].discount += Number(item.discount || 0);
        result[key].itemCount += 1;
        result[key].childNames.push(item.name);

        return result;
      },
      {},
    ),
  );

  const displayPayment =
    transactionType === 'DP'
      ? 'DP'
      : transactionType === 'SPLIT'
        ? 'BAYAR'
        : transactionType === 'DEBT'
          ? 'HUTANG'
          : paymentMethod || 'BAYAR';

  const compactPayments = compactPaymentBreakdown(paymentBreakdown);
  const negativePaymentTotal = getNegativePaymentTotal(paymentBreakdown);
  const inferredChange = Math.max(
    Number(changeAmount || 0),
    negativePaymentTotal,
  );
  const rawPaidAmount = Number(paidAmount || 0);
  const paymentTotalFromBreakdown = compactPayments.reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0,
  );
  const fallbackPaidAmount =
    inferredChange > 0 && rawPaidAmount <= Number(total || 0)
      ? rawPaidAmount + inferredChange
      : rawPaidAmount;
  const finalPaymentRows =
    compactPayments.length > 0
      ? compactPayments
      : fallbackPaidAmount > 0
        ? [
            {
              payment_method: normalizePaymentMethod(displayPayment),
              amount: fallbackPaidAmount,
            },
          ]
        : [];
  const finalPaidAmount =
    paymentTotalFromBreakdown > 0
      ? paymentTotalFromBreakdown
      : fallbackPaidAmount;
  const isSplitPayment = finalPaymentRows.length > 1;

  const hasInvoiceDiscount = Number(discount || 0) > 0;
  const shouldShowSubtotal =
    hasInvoiceDiscount || Number(subtotal || 0) !== Number(total || 0);

  const hasChange = inferredChange > 0;
  const hasRemaining = Number(remainingAmount || 0) > 0;

  const finalDueDate = formatDueDate(dueDate);
  const normalizedTransactionType = normalizePrintText(transactionType || '')
    .toUpperCase();
  const debtReceiptTypeText =
    normalizedTransactionType === 'DP'
      ? 'DP'
      : normalizedTransactionType === 'DEBT' || normalizedTransactionType === 'HUTANG'
        ? 'HUTANG'
        : normalizePaymentMethod(displayPayment);

  return (
    <div className="receipt-print hidden">
      <div
        className="ncr-receipt"
        style={{
          boxSizing: 'border-box',
          paddingTop: '0mm',
          paddingBottom: '10mm',
        }}
      >
        {hasStoreHeader && (
          <>
            <header className="ncr-center">
              {cleanStoreLogoUrl && (
                <img
                  className="ncr-store-logo"
                  src={cleanStoreLogoUrl}
                  alt=""
                  style={{
                    display: 'block',
                    width: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 19mm))',
                    maxWidth: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 19mm))',
                    maxHeight: 'var(--ncr-profile-logo-size, var(--bubiq-final-logo-size, 19mm))',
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
            </header>

            <NcrRule />
          </>
        )}

        <section className="ncr-meta">
          <NcrMetaSingleLine label="NO" value={invoiceNumber} />
          <NcrMetaSingleLine label="TGL" value={date} />

          <NcrMetaTwoColumn
            left={`CUST: ${customerName || 'Umum'}`}
            right={`KSR: ${cashierName || '-'}`}
          />

        </section>

        <NcrRule />

        <section className="ncr-items">
          {groupedItems.map((item) => (
            <article key={item.key} className="ncr-item">
              <p className="ncr-item-name">
                {formatReceiptItemName(item)}
              </p>

              {item.groupName ? (
                <div className="ncr-item-detail">
                  <span>
                    1 paket
                    {item.itemCount > 1 ? ` (${item.itemCount} item)` : ''}
                  </span>
                  <strong>{formatMoney(item.subtotal)}</strong>
                </div>
              ) : (
                  <div className="ncr-item-detail">
                    <span>
                      {formatQty(item.qty)} x {formatMoney(item.price)}
                    </span>
                    <strong>{formatMoney(item.subtotal)}</strong>
                  </div>
                )}

                {!item.groupName && item.discount > 0 && (
                  <div className="ncr-item-detail ncr-item-discount">
                    <span>Diskon item</span>
                    <span>-{formatMoney(item.discount)}</span>
                  </div>
                )}
              </article>
            ))}
        </section>

        <NcrRule />

        <section className="ncr-summary">
          {shouldShowSubtotal && (
            <div className="ncr-summary-row">
              <span>Subtotal</span>
              <span>{formatMoney(subtotal)}</span>
            </div>
          )}

          {hasInvoiceDiscount && (
            <div className="ncr-summary-row">
              <span>Diskon nota</span>
              <span>-{formatMoney(discount)}</span>
            </div>
          )}

          <div className="ncr-summary-row ncr-grand-total">
            <strong>TOTAL</strong>
            <strong>Rp{formatMoney(total)}</strong>
          </div>

          {finalPaymentRows.map((payment, index) => (
            <div
              key={`${payment.payment_method}-${index}`}
              className="ncr-summary-row"
            >
              <span className="ncr-summary-label">
                {payment.payment_method}
              </span>
              <span>{formatMoney(payment.amount)}</span>
            </div>
          ))}

          {isSplitPayment && (
            <div className="ncr-summary-row">
              <span>Total bayar</span>
              <strong>{formatMoney(finalPaidAmount)}</strong>
            </div>
          )}

          {hasChange && (
            <div className="ncr-summary-row">
              <span>Kembali</span>
              <span>{formatMoney(inferredChange)}</span>
            </div>
          )}

          {hasRemaining && (
            <>
              <div className="ncr-summary-row ncr-debt">
                <strong>Sisa hutang</strong>
                <strong>Rp{formatMoney(remainingAmount)}</strong>
              </div>
              <NcrRule />
              <div className="ncr-summary-row ncr-debt-status">
                <strong>{debtReceiptTypeText}</strong>
                <span>{finalDueDate ? `JATUH TEMPO : ${finalDueDate}` : ''}</span>
              </div>
            </>
          )}
        </section>

        {hasRemaining && (
          <>
            <NcrRule />

            <NcrSignature label="Tanda Tangan" />
          </>
        )}

        {hasFooter && (
          <>
            <NcrRule />

            <footer className="ncr-footer">
              <p>{finalFooter}</p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
