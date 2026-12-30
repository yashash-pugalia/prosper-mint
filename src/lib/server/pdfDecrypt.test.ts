import assert from "node:assert/strict";
import test from "node:test";
import { decryptPdfBytes } from "./pdfDecrypt";
import { extractPdfText } from "./pdfText";

function buildMinimalPdf(line?: string): Uint8Array {
  const stream = line ? `BT\n/F1 12 Tf\n72 720 Td\n(${line}) Tj\nET\n` : "";
  const header = "%PDF-1.4\n";
  const o1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const o2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const o3 = line
    ? "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
    : "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n";
  const o4 =
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";
  const o5 = `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`;
  const objs = line ? [o1, o2, o3, o4, o5] : [o1, o2, o3];
  const offsets: number[] = [];
  let cursor = header.length;
  for (const obj of objs) {
    offsets.push(cursor);
    cursor += obj.length;
  }
  const pad = (n: number) => String(n).padStart(10, "0");
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((off) => `${pad(off)} 00000 n \n`).join("");
  const trailer = `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`;
  return new TextEncoder().encode(header + objs.join("") + xref + trailer);
}

test("decryptPdfBytes and extractPdfText handle plain and AES-256 encrypted PDFs", async () => {
  const plain = buildMinimalPdf("HDFC Millennia Statement");
  const unchanged = await decryptPdfBytes(plain, ["12345160982"]);
  assert.equal(unchanged.decrypted, false);
  assert.equal(unchanged.bytes.byteLength, plain.byteLength);

  const plainExtracted = await extractPdfText(plain, []);
  assert.equal(plainExtracted.pageCount, 1);
  assert.equal(plainExtracted.matchedPassword, "");
  assert.match(plainExtracted.text, /HDFC Millennia Statement/);

  const { default: createQpdf } = await import("@neslinesli93/qpdf-wasm");
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const wasmPath = createRequire(
    import.meta.url || pathToFileURL(`${process.cwd()}/package.json`).href,
  ).resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm");
  const qpdf = (await createQpdf({
    locateFile: () => wasmPath,
  })) as unknown as {
    callMain: (args: string[]) => number;
    FS: {
      writeFile: (p: string, d: Uint8Array) => void;
      readFile: (p: string) => Uint8Array;
    };
  };
  qpdf.FS.writeFile("/test_plain.pdf", plain);
  assert.equal(
    qpdf.callMain([
      "--encrypt",
      "12345160982",
      "ownerpass",
      "256",
      "--",
      "/test_plain.pdf",
      "/test_enc.pdf",
    ]),
    0,
  );
  const encrypted = qpdf.FS.readFile("/test_enc.pdf").slice();
  assert.ok(Buffer.from(encrypted).includes("/Encrypt"));

  const extracted = await extractPdfText(encrypted, ["wrong", "12345160982"]);
  assert.equal(extracted.pageCount, 1);
  assert.equal(extracted.matchedPassword, "12345160982");
  assert.match(extracted.text, /HDFC Millennia Statement/);
  await assert.rejects(
    () => extractPdfText(encrypted, ["wrong"]),
    /PDF_PASSWORD_FAILED/,
  );

  const decrypted = await decryptPdfBytes(encrypted, ["wrong", "12345160982"]);
  assert.equal(decrypted.decrypted, true);
  assert.equal(Buffer.from(decrypted.bytes).includes("/Encrypt"), false);
  assert.ok(
    Buffer.from(decrypted.bytes).subarray(0, 5).toString("utf8") === "%PDF-",
  );
});
