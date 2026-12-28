import { Prisma } from "@prisma/client";

export function getJakartaTodayDate() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const [year, month, day] = formatter
    .format(new Date())
    .split("-")
    .map(Number);

  return new Date(Date.UTC(year, month - 1, day));
}

export function getJakartaTodayRange() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const [year, month, day] = formatter
    .format(new Date())
    .split("-")
    .map(Number);

  const startDate = new Date(Date.UTC(year, month - 1, day));
  const endDate = new Date(Date.UTC(year, month - 1, day + 1));

  return { startDate, endDate };
}

export async function getActiveCashSession(
  tx: Prisma.TransactionClient,
) {
  const today = getJakartaTodayDate();

  return tx.cash_sessions.findFirst({
    where: {
      status: "OPEN",
      session_date: today,
    },
  });
}
