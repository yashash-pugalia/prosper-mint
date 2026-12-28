import * as dotenv from "dotenv";
import { createHash, createHmac } from "node:crypto";

dotenv.config();

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName)
    return null;
  return { accountId, accessKeyId, secretAccessKey, bucketName };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(params[k])}`)
    .join("&");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string): Buffer {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, "auto");
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

function buildCanonicalUri(bucketName: string, key: string): string {
  const encodedKey = key.split("/").map(encodeRfc3986).join("/");
  return `/${encodeRfc3986(bucketName)}/${encodedKey}`;
}

function signR2Request(opts: {
  method: "GET" | "POST" | "PUT";
  key: string;
  query?: Record<string, string>;
  payloadHash: string;
  contentType?: string;
  copySource?: string;
  config: R2Config;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const host = `${opts.config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = buildCanonicalUri(opts.config.bucketName, opts.key);
  const { amzDate, dateStamp } = formatAmzDate(opts.now ?? new Date());
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const headersToSign: Record<string, string> = {
    host,
    "x-amz-content-sha256": opts.payloadHash,
    "x-amz-date": amzDate,
  };
  if (opts.contentType) {
    headersToSign["content-type"] = opts.contentType;
  }
  if (opts.copySource) {
    headersToSign["x-amz-copy-source"] = opts.copySource;
  }

  const sortedNames = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedNames
    .map((k) => `${k}:${headersToSign[k]}\n`)
    .join("");
  const signedHeaders = sortedNames.join(";");

  const query = canonicalQuery(opts.query ?? {});

  const canonicalRequest = [
    opts.method,
    canonicalUri,
    query,
    canonicalHeaders,
    signedHeaders,
    opts.payloadHash,
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = deriveSigningKey(opts.config.secretAccessKey, dateStamp);
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");

  const headers: Record<string, string> = {
    "x-amz-content-sha256": opts.payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${opts.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (opts.contentType) {
    headers["content-type"] = opts.contentType;
  }
  if (opts.copySource) {
    headers["x-amz-copy-source"] = opts.copySource;
  }

  return {
    url: `https://${host}${canonicalUri}${query && `?${query}`}`,
    headers,
  };
}

/** Builds a deterministic private R2 object key for a statement PDF. */
export function buildStatementStorageKey(opts: {
  userId: number;
  accountId: number | string;
  periodEnd?: string | null;
  uniquePart: string;
}): string {
  const safeDate =
    opts.periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(opts.periodEnd)
      ? opts.periodEnd
      : "undated";
  const safeUnique =
    opts.uniquePart.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "stmt";
  return `statements/user-${opts.userId}/account-${opts.accountId}/${safeDate}_${safeUnique}.pdf`;
}

/** Uploads a statement PDF to Cloudflare R2. */
export async function putPdfObject(
  key: string,
  bytes: Uint8Array,
  config = getR2Config(),
): Promise<void> {
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const { url, headers } = signR2Request({
    method: "PUT",
    key,
    payloadHash: sha256Hex(bytes),
    contentType: "application/pdf",
    config,
  });
  const res = await fetch(url, {
    method: "PUT",
    headers,
    body: Buffer.from(bytes),
  });
  if (!res.ok) {
    throw new Error(`R2 upload failed (${res.status}): ${await res.text()}`);
  }
}

/** Deletes every object under `prefix` (only those last changed before `modifiedBefore`, if given). */
export async function deletePdfPrefix(
  prefix: string,
  config = getR2Config(),
  modifiedBefore?: Date,
): Promise<void> {
  if (!config) return;
  // A list returns at most 1000 keys, so follow the continuation token.
  let token: string | undefined;
  do {
    const { url, headers } = signR2Request({
      method: "GET",
      key: "",
      query: {
        "list-type": "2",
        prefix,
        ...(token && { "continuation-token": token }),
      },
      payloadHash: sha256Hex(""),
      config,
    });
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw new Error(`R2 list failed (${res.status}): ${await res.text()}`);
    }
    const list = await res.text();
    // Our keys only use characters that XML leaves unescaped.
    const keys = [...list.matchAll(/<Contents>.*?<\/Contents>/gs)]
      .filter(
        ([object]) =>
          !modifiedBefore ||
          new Date(object.match(/<LastModified>([^<]+)/)![1]) < modifiedBefore,
      )
      .map(([object]) => object.match(/<Key>([^<]+)/)![1]);
    await deletePdfObjects(keys, config);
    token = list.match(/<NextContinuationToken>([^<]+)/)?.[1];
  } while (token);
}

/** Copies an object within the bucket, without downloading it. */
export async function copyPdfObject(
  fromKey: string,
  toKey: string,
  config = getR2Config(),
): Promise<void> {
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const { url, headers } = signR2Request({
    method: "PUT",
    key: toKey,
    copySource: buildCanonicalUri(config.bucketName, fromKey),
    payloadHash: sha256Hex(""),
    config,
  });
  const res = await fetch(url, { method: "PUT", headers });
  // Like bulk delete, a copy can fail inside a 200 response.
  const result = await res.text();
  if (!res.ok || result.includes("<Error>")) {
    throw new Error(`R2 copy failed (${res.status}): ${result}`);
  }
}

/** Deletes statement PDFs, up to 1000 per S3 DeleteObjects request (missing keys are fine). */
export async function deletePdfObjects(
  keys: string[],
  config = getR2Config(),
): Promise<void> {
  if (!config || !keys.length) return;
  if (keys.length > 1000) {
    await deletePdfObjects(keys.slice(1000), config);
    keys = keys.slice(0, 1000);
  }
  const objects = keys.map((key) => `<Object><Key>${key}</Key></Object>`);
  const body = `<Delete><Quiet>true</Quiet>${objects.join("")}</Delete>`;
  const { url, headers } = signR2Request({
    method: "POST",
    key: "",
    query: { delete: "" },
    payloadHash: sha256Hex(body),
    config,
  });
  const res = await fetch(url, {
    method: "POST",
    headers: {
      ...headers,
      "content-md5": createHash("md5").update(body).digest("base64"),
    },
    body,
  });
  // A 200 can still report keys that were not deleted.
  const result = await res.text();
  if (!res.ok || result.includes("<Error>")) {
    throw new Error(`R2 bulk delete failed (${res.status}): ${result}`);
  }
}

/** Creates a short-lived SigV4 presigned GET URL for inline PDF viewing in the browser. */
export function createPresignedPdfUrl(
  key: string,
  filename: string,
  expiresSeconds = 60,
  config = getR2Config(),
  now = new Date(),
): string {
  if (!config) throw new Error("Cloudflare R2 is not configured.");
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = buildCanonicalUri(config.bucketName, key);
  const { amzDate, dateStamp } = formatAmzDate(now);
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const safeFilename = filename.replace(/["\r\n]/g, "") || "statement.pdf";

  const queryParams: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host",
    "response-content-disposition": `inline; filename="${safeFilename}"`,
    "response-content-type": "application/pdf",
  };

  const canonicalQueryString = canonicalQuery(queryParams);

  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQueryString,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp);
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}
