import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStatementStorageKey,
  createPresignedPdfUrl,
  deletePdfPrefix,
  sha256Hex,
} from "./r2";

test("builds deterministic R2 keys and SigV4 presigned URLs", () => {
  const key = buildStatementStorageKey({
    userId: 7,
    accountId: 12,
    periodEnd: "2026-11-30",
    uniquePart: "msg_abc/123",
  });
  assert.equal(key, "statements/user-7/account-12/2026-11-30_msg_abc123.pdf");
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );

  const url = createPresignedPdfUrl(
    key,
    'hdfc "nov".pdf',
    60,
    {
      accountId: "acc123",
      accessKeyId: "key123",
      secretAccessKey: "secret123",
      bucketName: "prosper-mint",
    },
    new Date("2026-12-01T00:00:00.000Z"),
  );
  const parsed = new URL(url);
  assert.equal(parsed.host, "acc123.r2.cloudflarestorage.com");
  assert.equal(
    parsed.pathname,
    "/prosper-mint/statements/user-7/account-12/2026-11-30_msg_abc123.pdf",
  );
  assert.equal(parsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
  assert.equal(
    parsed.searchParams.get("X-Amz-Credential"),
    "key123/20261201/auto/s3/aws4_request",
  );
  assert.equal(parsed.searchParams.get("X-Amz-Expires"), "60");
  assert.equal(
    parsed.searchParams.get("response-content-disposition"),
    'inline; filename="hdfc nov.pdf"',
  );
  assert.match(
    parsed.searchParams.get("X-Amz-Signature") ?? "",
    /^[a-f0-9]{64}$/,
  );
});

test("bulk deletes R2 objects under a prefix, page by page and by age", async (t) => {
  const object = (key: string, day: number) =>
    `<Contents><Key>${key}</Key><LastModified>2026-01-0${day}T00:00:00.000Z</LastModified></Contents>`;
  const pages = [
    object("tmp/old.pdf", 1) +
      object("tmp/new.pdf", 3) +
      "<NextContinuationToken>next=</NextContinuationToken>",
    object("tmp/older.pdf", 1),
  ];
  let listed = 0;
  let deleteResult = "<DeleteResult/>";
  const deleted: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      deleted.push(...String(init.body).match(/tmp\/\w+\.pdf/g)!);
      return new Response(deleteResult);
    }
    const token = new URL(url).searchParams.get("continuation-token");
    assert.equal(token, listed % 2 ? "next=" : null);
    return new Response(pages[listed++ % 2]);
  });
  const config = {
    accountId: "a",
    accessKeyId: "k",
    secretAccessKey: "s",
    bucketName: "b",
  };

  await deletePdfPrefix("tmp/", config, new Date("2026-01-02"));
  assert.deepEqual(deleted, ["tmp/old.pdf", "tmp/older.pdf"]);

  deleted.length = 0;
  await deletePdfPrefix("tmp/", config);
  assert.deepEqual(deleted, ["tmp/old.pdf", "tmp/new.pdf", "tmp/older.pdf"]);

  deleteResult = "<DeleteResult><Error></Error></DeleteResult>";
  await assert.rejects(deletePdfPrefix("tmp/", config), /bulk delete/);
});
