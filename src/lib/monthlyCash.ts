export interface MonthlyCashAccount {
  id: number;
  type: string;
  balance: number;
  status?: string;
}

export interface StatementClosingPoint {
  accountId: number;
  periodEnd: string | Date | null;
  statementBalance: number | null;
}

function toYmd(raw: string | Date | null): string | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, "0")}-${String(raw.getDate()).padStart(2, "0")}`;
  }
  return null;
}

export interface MonthlyCashPoint {
  ym: string;
  label: string;
  balance: number;
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatMonthLabel(ym: string): string {
  const [year, month] = ym.split("-");
  const name = MONTH_NAMES[Number(month) - 1];
  return name ? `${name} ${year}` : ym;
}

function listCalendarMonths(
  minYm: string,
  maxYm: string,
  maxMonths = 12,
): string[] {
  const [startY, startM] = minYm.split("-").map(Number);
  const [endY, endM] = maxYm.split("-").map(Number);
  if (!startY || !startM || !endY || !endM) return [maxYm];

  const months: string[] = [];
  let y = startY;
  let m = startM;
  while (y < endY || (y === endY && m <= endM)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return months.slice(-maxMonths);
}

/** Builds a monthly end-of-month closing balance series from statement records + current balances. */
export function buildMonthlyCashSeries(
  accounts: MonthlyCashAccount[],
  cycles: StatementClosingPoint[],
  now: Date = new Date(),
): MonthlyCashPoint[] {
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const included = accounts.filter(
    (a) => a.type !== "credit" && a.status !== "closed",
  );
  const currentTotal =
    Math.round(included.reduce((s, a) => s + (a.balance || 0), 0) * 100) / 100;

  if (included.length === 0) {
    return [{ ym: currentYm, label: formatMonthLabel(currentYm), balance: 0 }];
  }

  const includedIds = new Set(included.map((a) => a.id));
  const byAccount = new Map<
    number,
    { ym: string; date: string; statementBalance: number }[]
  >();
  let minYm: string | null = null;
  let maxStmtYm: string | null = null;

  for (const c of cycles) {
    if (!includedIds.has(c.accountId)) continue;
    const dateStr = toYmd(c.periodEnd);
    if (
      !dateStr ||
      c.statementBalance === null ||
      !Number.isFinite(c.statementBalance)
    )
      continue;
    const ym = dateStr.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;

    const list = byAccount.get(c.accountId) ?? [];
    list.push({ ym, date: dateStr, statementBalance: c.statementBalance });
    byAccount.set(c.accountId, list);

    if (!minYm || ym < minYm) minYm = ym;
    if (!maxStmtYm || ym > maxStmtYm) maxStmtYm = ym;
  }

  if (!minYm || !maxStmtYm) {
    return [
      {
        ym: currentYm,
        label: formatMonthLabel(currentYm),
        balance: currentTotal,
      },
    ];
  }

  for (const list of byAccount.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
  }

  const maxYm = maxStmtYm > currentYm ? maxStmtYm : currentYm;
  const months = listCalendarMonths(minYm, maxYm, 12);

  return months.map((ym) => {
    if (ym === currentYm) {
      return { ym, label: formatMonthLabel(ym), balance: currentTotal };
    }

    let sum = 0;
    for (const acc of included) {
      if (acc.type === "cash") {
        sum += acc.balance || 0;
        continue;
      }
      const stmts = byAccount.get(acc.id);
      if (!stmts?.length) continue;
      let latest: number | null = null;
      for (const s of stmts) {
        if (s.ym <= ym) latest = s.statementBalance;
        else break;
      }
      if (latest !== null) sum += latest;
    }
    return {
      ym,
      label: formatMonthLabel(ym),
      balance: Math.round(sum * 100) / 100,
    };
  });
}
