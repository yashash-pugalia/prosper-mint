import assert from "node:assert/strict";
import test from "node:test";
import { inferTransactionMeta } from "./categories";

test("inferTransactionMeta classifies credit bill payments", () => {
  const meta = inferTransactionMeta("CRED CLUB PAYMENT", 15000);
  assert.equal(meta.tag, "Credit Bill");
  assert.equal(meta.excludeFromCashflow, true);
});
