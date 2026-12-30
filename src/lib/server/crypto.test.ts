import assert from "node:assert/strict";
import test from "node:test";
import { decryptSecret, encryptSecret } from "./crypto";
import { getSavedAccountPdfPasswords } from "./pdfPasswords";

test("encryptSecret and decryptSecret roundtrip AES-256-GCM and reject plaintext", () => {
  const prev = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  try {
    const enc = encryptSecret("ABCDE1234F");
    assert.ok(enc.startsWith("enc:v1:"));
    assert.notEqual(enc, "ABCDE1234F");
    assert.equal(decryptSecret(enc), "ABCDE1234F");
    assert.throws(
      () => decryptSecret("legacy_plain"),
      /Invalid encrypted secret format/,
    );
    assert.deepEqual(
      getSavedAccountPdfPasswords(
        [{ institution: "DCB BANK", type: "savings", pdfPassword: enc }],
        "DCB BANK",
        "savings",
      ),
      ["ABCDE1234F"],
    );
  } finally {
    if (prev === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = prev;
  }
});
