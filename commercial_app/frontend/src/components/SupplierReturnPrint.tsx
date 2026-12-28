import type { CSSProperties } from 'react';

type SupplierReturnPrintItem = {
  id?: number;
  name: string;
  qty: number;
  unit?: string | null;
  reason?: string | null;
};

type SupplierReturnPrintProps = {
  storeName?: string;
  storeAddress?: string;
  storePhone?: string;
  storeLogoUrl?: string;
  showLogo?: boolean;
  logoSizeMm?: number | string;
  returnNumber: string;
  date: string;
  supplierName?: string | null;
  items: SupplierReturnPrintItem[];
  notes?: string | null;
};

const DOT_MATRIX_FONT_FAMILY = '"Lucida Console", Consolas, "Courier New", "Liberation Mono", ui-monospace, monospace';

function normalizePrintText(value: string | undefined | null) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatQty(value: number | string | undefined | null) {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}


function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatQtyLine(qty: number, unit: string) {
  const qtyText = formatQty(qty);
  const unitText = normalizePrintText(unit || 'UNIT');

  if (!unitText || unitText === '-') {
    return qtyText;
  }

  const startsWithQty = new RegExp(`^${escapeRegExp(qtyText)}(\\s|$)`, 'i').test(unitText);

  if (startsWithQty) {
    return unitText;
  }

  return `${qtyText} ${unitText}`;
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

export default function SupplierReturnPrint({
  storeName = '',
  storeAddress = '',
  storePhone = '',
  storeLogoUrl = '',
  showLogo = true,
  logoSizeMm = 19,
  returnNumber,
  date,
  supplierName = '-',
  items,
  notes,
}: SupplierReturnPrintProps) {
  const cleanStoreName = normalizePrintText(storeName);
  const cleanStoreAddress = normalizePrintText(storeAddress);
  const cleanStorePhone = normalizePrintText(storePhone);
  const cleanStoreLogoUrl = showLogo ? normalizePrintText(storeLogoUrl) : '';
  const normalizedLogoSize =
    typeof logoSizeMm === 'number'
      ? `${logoSizeMm}mm`
      : normalizePrintText(logoSizeMm) || '19mm';
  const cleanSupplierName = normalizePrintText(supplierName || '-');
  const cleanNotes = normalizePrintText(notes || '');
  const hasStoreHeader = Boolean(
    cleanStoreLogoUrl || cleanStoreName || cleanStoreAddress || cleanStorePhone,
  );

  return (
    <div className="receipt-print hidden">
      <div
        className="ncr-receipt"
        style={{
          boxSizing: 'border-box',
          paddingTop: '0mm',
          paddingBottom: '10mm',
          fontFamily: DOT_MATRIX_FONT_FAMILY,
          fontWeight: 700,
          letterSpacing: '0.04px',
          '--ncr-profile-logo-size': normalizedLogoSize,
          '--bubiq-final-logo-size': normalizedLogoSize,
        } as CSSProperties}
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

        <header className="ncr-center">
          <h2 className="ncr-title">TANDA TERIMA RETUR</h2>
        </header>

        <NcrRule />

        <section className="ncr-meta">
          <NcrMetaLine label="NO" value={returnNumber} />
          <NcrMetaLine label="TGL" value={date} />
          <NcrMetaLine label="KEPADA" value={cleanSupplierName} />
        </section>

        <NcrRule />

        <section className="ncr-items">
          {items.map((item, index) => {
            const cleanItemName = normalizePrintText(item.name);
            const cleanUnit = normalizePrintText(item.unit || 'UNIT');
            const cleanReason = normalizePrintText(item.reason || '');

            return (
              <article
                key={item.id ?? `${item.name}-${index}`}
                className="ncr-item"
              >
                <p className="ncr-item-name">
                  {index + 1}. {cleanItemName || '-'}
                </p>

                <div className="ncr-item-detail">
                  <span>
                    Qty: {formatQtyLine(item.qty, cleanUnit)}
                  </span>
                  <span />
                </div>

                {cleanReason && (
                  <div className="ncr-item-detail ncr-item-discount">
                    <span>Alasan</span>
                    <span>{cleanReason}</span>
                  </div>
                )}
              </article>
            );
          })}
        </section>

        {cleanNotes && (
          <>
            <NcrRule />
            <section className="ncr-meta">
              <p>CATATAN: {cleanNotes}</p>
            </section>
          </>
        )}

        <NcrRule />

        <NcrSignature label="Penerima" />
      </div>
    </div>
  );
}
