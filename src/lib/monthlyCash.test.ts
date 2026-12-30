import assert from "node:assert/strict";
import test from "node:test";
import { buildMonthlyCashSeries } from "./monthlyCash";

test("builds monthly end-of-month closing balance series from statement closing balances", () => {
  const accounts = [
    { id: 1, type: "savings", balance: 158189.47 },
    { id: 2, type: "savings", balance: 12863.69 },
    { id: 3, type: "cash", balance: 1500 },
  ];
  const cycles = [
    { accountId: 1, periodEnd: "2026-09-30", statementBalance: 120000 },
    { accountId: 1, periodEnd: "2026-11-30", statementBalance: 158189.47 },
    { accountId: 2, periodEnd: "2026-10-31", statementBalance: 10000 },
    { accountId: 2, periodEnd: "2026-12-10", statementBalance: 12863.69 },
  ];

  const series = buildMonthlyCashSeries(
    accounts,
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(series, [
    { ym: "2026-09", label: "Sep 2026", balance: 121500 },
    { ym: "2026-10", label: "Oct 2026", balance: 131500 },
    { ym: "2026-11", label: "Nov 2026", balance: 169689.47 },
    { ym: "2026-12", label: "Dec 2026", balance: 172553.16 },
  ]);

  // Excluding account 1 updates all monthly points to only include accounts 2 + 3.
  const onlySbiAndCash = buildMonthlyCashSeries(
    accounts.filter((a) => a.id !== 1),
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(onlySbiAndCash, [
    { ym: "2026-10", label: "Oct 2026", balance: 11500 },
    { ym: "2026-11", label: "Nov 2026", balance: 11500 },
    { ym: "2026-12", label: "Dec 2026", balance: 14363.69 },
  ]);

  // Fallback when no statements exist for selected accounts.
  const cashOnly = buildMonthlyCashSeries(
    [{ id: 3, type: "cash", balance: 1500 }],
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(cashOnly, [
    { ym: "2026-12", label: "Dec 2026", balance: 1500 },
  ]);
});
