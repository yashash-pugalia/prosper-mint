import { DrizzleQueryError } from "drizzle-orm";
import assert from "node:assert/strict";
import test from "node:test";
import { syncFailures } from "./syncFailures";

test("syncFailures fails a run without logging row values", () => {
  const ok = { status: "fulfilled" as const, value: { errors: [] } };
  const loaded = { status: "fulfilled" as const, value: { failedToLoad: 0 } };
  assert.deepEqual(syncFailures(ok, loaded), []);
  assert.deepEqual(
    syncFailures(ok, { status: "fulfilled", value: { failedToLoad: 2 } }),
    ["2 alert email(s) failed to load"],
  );
  const dbError = Object.assign(new Error("null value in column"), {
    code: "23502",
    detail: "Failing row contains (SECRET)",
  });
  assert.deepEqual(
    syncFailures(
      { status: "rejected", reason: new Error("Gmail down") },
      {
        status: "rejected",
        reason: new DrizzleQueryError("insert", ["SECRET"], dbError),
      },
    ),
    ["Gmail down", "null value in column (23502)"],
  );
});
