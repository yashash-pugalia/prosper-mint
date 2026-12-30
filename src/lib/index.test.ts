import assert from "node:assert/strict";
import test from "node:test";
import { isPaid } from "./index";

test("counts a card bill as paid when less than ₹1 is short", () => {
  const bill = { statementBalance: 415.8 };
  assert.equal(isPaid({ ...bill, amountPaid: 414.81 }), true);
  assert.equal(isPaid({ ...bill, amountPaid: 414.8 }), false);
});
