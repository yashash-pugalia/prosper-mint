import assert from "node:assert/strict";
import test from "node:test";
import { verifyCronRequest } from "./cronAuth";

test("verifyCronRequest enforces CRON_SECRET bearer auth", () => {
  const prev = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    const unconfigured = verifyCronRequest(
      new Request("https://example.com/api/cron/test"),
    );
    assert.equal(unconfigured?.status, 500);

    process.env.CRON_SECRET = "super-secret";
    const missing = verifyCronRequest(
      new Request("https://example.com/api/cron/test"),
    );
    assert.equal(missing?.status, 401);

    const wrong = verifyCronRequest(
      new Request("https://example.com/api/cron/test", {
        headers: { authorization: "Bearer wrong" },
      }),
    );
    assert.equal(wrong?.status, 401);

    const valid = verifyCronRequest(
      new Request("https://example.com/api/cron/test", {
        headers: { authorization: "Bearer super-secret" },
      }),
    );
    assert.equal(valid, null);
  } finally {
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  }
});
