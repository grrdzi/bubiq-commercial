/**
 * Bubiq Commercial M2B3C1 — pure, offline, read-only ledger arithmetic.
 * NOT called by routes, sales, debt, or finance. NO database operations.
 * Cents are parsed as bigint to avoid floating-point rounding.
 * This module does not decide the legal/accrual recognition policy; that
 * policy must be agreed before allocating real payments and paying partners.
 */

export type ThirdPartyEventType = "ASSESS" | "REDUCE" | "ALLOCATE" | "REMIT" | "REFUND";
export type ThirdPartyMoney = string | number;
export type ThirdPartyEvent = {
  event_type: ThirdPartyEventType;
  amount: ThirdPartyMoney;
};

const MAX_CENTS = 99999999999999n; // Decimal(14,2) upper bound, exact in cents

export function parseThirdPartyCents(amount: ThirdPartyMoney): bigint {
  if (typeof amount !== "string" && typeof amount !== "number") {
    throw new Error("Nominal wajib berupa string atau number");
  }
  if (typeof amount === "number" && !Number.isFinite(amount)) {
    throw new Error("Nominal tidak valid");
  }
  const input = String(amount).trim();
  if (!/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.test(input)) {
    throw new Error("Nominal harus positif, maksimal dua desimal, tanpa notasi eksponen");
  }
  const [whole, fraction = ""] = input.split(".");
  const cents = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (cents > MAX_CENTS) throw new Error("Nominal melebihi batas aman");
  return cents;
}

export function formatThirdPartyCents(cents: bigint): string {
  if (cents < 0n) throw new Error("Saldo ledger tidak boleh negatif");
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export type ThirdPartyLedgerBalance = {
  assessed: string;
  reduced: string;
  billed: string;
  allocated: string;
  remitted: string;
  refunded: string;
  netCollected: string;
  customerOutstanding: string;
  heldForThirdParty: string;
};

export function calculateThirdPartyLiability(events: readonly ThirdPartyEvent[]): ThirdPartyLedgerBalance {
  let assessed = 0n, reduced = 0n, allocated = 0n, remitted = 0n, refunded = 0n;
  let assessedEvents = 0;
  for (const event of events) {
    const amount = parseThirdPartyCents(event.amount);
    if (amount <= 0n) throw new Error("Setiap event wajib bernilai lebih dari nol");
    switch (event.event_type) {
      case "ASSESS":
        if (assessedEvents > 0 || reduced !== 0n || allocated !== 0n) {
          throw new Error("Penetapan tagihan hanya boleh sekali dan paling awal");
        }
        assessed += amount;
        assessedEvents++;
        break;
      case "REDUCE":
        if (assessedEvents === 0 || assessed - reduced - amount < allocated - refunded) {
          throw new Error("Pengurangan tagihan melewati piutang yang belum dibayar");
        }
        reduced += amount;
        break;
      case "ALLOCATE":
        if (assessedEvents === 0 || allocated - refunded + amount > assessed - reduced) {
          throw new Error("Alokasi pembayaran melampaui tagihan pihak ketiga");
        }
        allocated += amount;
        break;
      case "REMIT":
        if (amount > allocated - refunded - remitted) {
          throw new Error("Penyerahan uang melebihi dana pihak ketiga yang tersedia");
        }
        remitted += amount;
        break;
      case "REFUND":
        if (amount > allocated - refunded - remitted) {
          throw new Error("Refund melebihi dana yang belum diserahkan");
        }
        refunded += amount;
        break;
      default:
        throw new Error("Jenis event ledger tidak dikenali");
    }
  }
  const billed = assessed - reduced;
  const netCollected = allocated - refunded;
  const customerOutstanding = billed - netCollected;
  const heldForThirdParty = netCollected - remitted;
  if ([billed, netCollected, customerOutstanding, heldForThirdParty].some((x) => x < 0n)) {
    throw new Error("Saldo ledger tidak konsisten");
  }
  return {
    assessed: formatThirdPartyCents(assessed), reduced: formatThirdPartyCents(reduced),
    billed: formatThirdPartyCents(billed), allocated: formatThirdPartyCents(allocated),
    remitted: formatThirdPartyCents(remitted), refunded: formatThirdPartyCents(refunded),
    netCollected: formatThirdPartyCents(netCollected),
    customerOutstanding: formatThirdPartyCents(customerOutstanding),
    heldForThirdParty: formatThirdPartyCents(heldForThirdParty),
  };
}
