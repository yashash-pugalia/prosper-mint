import assert from "node:assert/strict";
import test from "node:test";
import { calculateNetWorthBreakdown } from "./netWorth";

test("calculateNetWorthBreakdown computes liquid assets and card debt", () => {
  const breakdown = calculateNetWorthBreakdown([
    {
      type: "savings",
      balance: 50000,
      includeInNetWorth: true,
      status: "active",
    },
    {
      type: "savings",
      balance: 99999,
      includeInNetWorth: false,
      status: "active",
    },
    { type: "cash", balance: 2000, includeInNetWorth: true, status: "closed" },
    { type: "cash", balance: 1500, includeInNetWorth: true, status: "active" },
    {
      type: "credit",
      balance: 12000,
      includeInNetWorth: true,
      status: "active",
    },
    {
      type: "credit",
      balance: -500,
      includeInNetWorth: true,
      status: "active",
    },
  ]);

  assert.deepEqual(breakdown, {
    liquid: 51500,
    debt: 12000,
    totalAssets: 51500,
    netWorth: 39500,
  });
});
