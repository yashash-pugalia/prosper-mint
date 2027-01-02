import { inferTransactionMeta } from "#lib/categories.ts";
import {
  type AccountKind,
  type InstitutionKey,
  inferInstitution,
} from "#lib/institutions.ts";

export interface ParsedTransaction {
  date: string; // ISO string
  description: string;
  merchant: string;
  amount: number; // negative = debit, positive = credit
  tag?: string | null;
  excludeFromCashflow?: boolean;
}

export interface ParsedAccountCandidate {
  type: "savings" | "credit";
  institution: InstitutionKey;
  accountNo: string; // last 4 digits for cards / masked accounts
  ifsc?: string | null;
  balance: number;
  creditLimit: number | null;
  productName: string | null;
  minimumDue: number | null;
  dueDate: string | null; // YYYY-MM-DD
  periodStart?: string | null; // YYYY-MM-DD
  periodEnd: string | null; // YYYY-MM-DD, the date the statement is for
  label: string;
  sourceSubject: string;
  transactions: ParsedTransaction[];
}

function hdfcSubjectProduct(subject: string): string | undefined {
  return (
    subject.match(/-\s*([A-Za-z0-9+&\- ]+?)\s+Credit Card/i)?.[1] ??
    subject.match(
      /^([A-Za-z0-9+&\- ]+?)\s+HDFC Bank Credit Card Statement\b/i,
    )?.[1]
  );
}

export function statementEmailLabel(
  institution: string | null,
  type: AccountKind | null,
  { subject, snippet }: { subject: string; snippet: string },
): string {
  const label =
    type === "credit"
      ? "Credit Card"
      : type === "savings"
        ? "Savings"
        : "Statement";
  // shortcut: only HDFC's known product subject formats, add others when real examples establish them.
  const product =
    type === "credit" && institution === "HDFC BANK"
      ? hdfcSubjectProduct(subject)
          ?.replace(/\bHDFC\s*Bank\b/gi, "")
          .trim()
      : undefined;
  const reference =
    type === "credit"
      ? "card"
      : type === "savings"
        ? "account"
        : "(?:card|account)";
  const suffixPattern = new RegExp(
    `\\b${reference}(?:\\s+(?:number|no\\.?))?\\s*(?:\\(?ending(?:\\s+(?:in|with))?\\s*[:#-]?\\s*[x*•]*|[:#-]?\\s*(?:\\d{0,12}[x*•]+|\\d{2,12}))([0-9]{4})(?![\\w*•])`,
    "gi",
  );
  const suffixes = new Set(
    [...`${subject}\n${snippet}`.matchAll(suffixPattern)].map(
      (match) => match[1],
    ),
  );
  const last4 = suffixes.size === 1 ? [...suffixes][0] : null;
  return [
    label,
    product && !/^(?:your|statement)$/i.test(product) && !/\d{5}/.test(product)
      ? product
      : null,
    last4 ? `••${last4}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

const MONTHS: Record<string, string> = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

function parseIndianNumber(raw: string): number {
  return Number(raw.replace(/,/g, "")) || 0;
}

function isValidYmd(yyyy: string, mm: string, dd: string): boolean {
  const y = Number(yyyy);
  const m = Number(mm);
  const d = Number(dd);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const FULL_MONTHS: Record<string, string> = {
  JANUARY: "01",
  FEBRUARY: "02",
  MARCH: "03",
  APRIL: "04",
  MAY: "05",
  JUNE: "06",
  JULY: "07",
  AUGUST: "08",
  SEPTEMBER: "09",
  OCTOBER: "10",
  NOVEMBER: "11",
  DECEMBER: "12",
};

function expandYear(rawYear: string): string {
  return rawYear.length === 2
    ? `${Number(rawYear) >= 70 ? "19" : "20"}${rawYear}`
    : rawYear;
}

/** Parses DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY, DD MMM YYYY, DD/MMM/YYYY, DD-MMM-YY, or Month D, YYYY into YYYY-MM-DD. */
export function parseStatementDate(raw?: string | null): string | null {
  if (!raw) return null;
  const numeric = raw.match(/\b(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})\b/);
  if (numeric) {
    const [, dd, mm, rawYear] = numeric;
    const yyyy = expandYear(rawYear);
    return isValidYmd(yyyy, mm, dd) ? `${yyyy}-${mm}-${dd}` : null;
  }
  const named = raw.match(
    /\b(\d{1,2})[\s\/\-]+([A-Za-z]{3})[a-z]*[\s,\/\-]+(\d{2,4})\b/,
  );
  if (named) {
    const dd = named[1].padStart(2, "0");
    const mm = MONTHS[named[2].toUpperCase()];
    const yyyy = expandYear(named[3]);
    if (mm && isValidYmd(yyyy, mm, dd)) return `${yyyy}-${mm}-${dd}`;
  }
  const monthFirst = raw.match(/\b([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\b/);
  if (monthFirst) {
    const mm =
      FULL_MONTHS[monthFirst[1].toUpperCase()] ??
      MONTHS[monthFirst[1].slice(0, 3).toUpperCase()];
    const dd = monthFirst[2].padStart(2, "0");
    if (mm && isValidYmd(monthFirst[3], mm, dd))
      return `${monthFirst[3]}-${mm}-${dd}`;
  }
  return null;
}

function buildTxn(
  date: string,
  rawDesc: string,
  amount: number,
): ParsedTransaction {
  const description = rawDesc.replace(/\s+/g, " ").trim();
  const merchant =
    description.replace(/\s*\(Ref#\s*[^)]+\)\s*$/i, "").trim() || description;
  const meta = inferTransactionMeta(description, amount);
  return {
    date,
    description,
    merchant,
    amount,
    tag: meta.tag,
    excludeFromCashflow: meta.excludeFromCashflow,
  };
}

/** Noon IST of a YYYY-MM-DD date as an ISO string (statements carry no time of day). */
function noonIst(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00+05:30`).toISOString();
}

/** Rows of "date description amount [Cr|Dr]" to transactions; groups 1-4 = date, description, amount, suffix, and a CR suffix is a credit. */
function crDrTransactions(
  text: string,
  regex: RegExp,
  cleanDesc: (desc: string) => string = (d) => d,
): ParsedTransaction[] {
  const results: ParsedTransaction[] = [];
  for (const m of text.matchAll(regex)) {
    const isoDate = parseStatementDate(m[1]);
    const absAmt = parseIndianNumber(m[3]);
    if (!isoDate || !absAmt) continue;
    const amount = m[4]?.toUpperCase() === "CR" ? absAmt : -absAmt;
    results.push(buildTxn(noonIst(isoDate), cleanDesc(m[2]), amount));
  }
  return results;
}

function parseHdfcTransactions(text: string): ParsedTransaction[] {
  const results: ParsedTransaction[] = [];
  const txnRegex =
    /(\d{2})\/(\d{2})\/(\d{4})\|\s*(\d{2}):(\d{2})\s+([\s\S]+?)\s+(\+\s+)?[C₹]\s*([\d,]+\.\d{2})\b/g;

  for (const match of text.matchAll(txnRegex)) {
    const [, dd, mm, yyyy, hh, min, rawDesc, plusSign, rawAmt] = match;
    const absAmount = parseIndianNumber(rawAmt);
    if (!absAmount || !isValidYmd(yyyy, mm, dd)) continue;
    const parsedDate = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:00+05:30`);
    if (Number.isNaN(parsedDate.getTime())) continue;
    const amount = plusSign ? absAmount : -absAmount;
    results.push(buildTxn(parsedDate.toISOString(), rawDesc, amount));
  }
  return results;
}

function extractAmountAfterLabel(text: string, pattern: RegExp): number | null {
  const match = text.match(pattern);
  if (!match?.[1]) return null;
  return parseIndianNumber(match[1]);
}

function extractDateAfterLabel(text: string, pattern: RegExp): string | null {
  const match = text.match(pattern);
  return parseStatementDate(match?.[1]);
}

/** Parses HDFC Credit Card e-statement PDF text into account details & transactions. */
export function parseHdfcCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const cardMatch =
    text.match(/Credit Card No\.[\s\S]{0,120}?\b\d{4,6}[X*]{4,10}(\d{4})\b/i) ??
    text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
  if (!cardMatch) return null;

  const accountNo = cardMatch[1];

  let creditLimit: number | null = null;
  const limitMatch = text.match(
    /TOTAL CREDIT LIMIT[\s\S]{0,120}?AVAILABLE CASH LIMIT\s+[C₹]?\s*([\d,]+(?:\.\d+)?)\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i,
  );
  if (limitMatch) {
    creditLimit = parseIndianNumber(limitMatch[1]);
  }

  const balance =
    extractAmountAfterLabel(
      text,
      /TOTAL AMOUNT DUE\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i,
    ) ?? 0;
  const minimumDue = extractAmountAfterLabel(
    text,
    /MINIMUM(?: AMOUNT)? DUE\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const dueDate = extractDateAfterLabel(
    text,
    /(?:PAYMENT )?DUE DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]{3},?\s+[0-9]{4})/i,
  );
  // Real PDFs list the "Statement Date" / "Billing Period" labels apart from their values: "01 Dec, 2026 \n 02 Nov, 2026 - 01 Dec, 2026".
  const hdfcDate = "\\d{1,2}\\s+[A-Za-z]{3},?\\s+\\d{4}";
  const hdfcPeriod = text.match(
    new RegExp(`(${hdfcDate})\\s+(${hdfcDate})\\s*[-–]\\s*(${hdfcDate})`),
  );
  const periodStart = parseStatementDate(hdfcPeriod?.[2]);
  const periodEnd =
    parseStatementDate(hdfcPeriod?.[1]) ??
    extractDateAfterLabel(
      text,
      /STATEMENT DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]{3}\s+[0-9]{4})/i,
    );

  const rawProductName =
    text.match(/([A-Za-z0-9+&\- ]+?)\s+Credit Card\s+Statement/i)?.[1] ??
    hdfcSubjectProduct(sourceSubject) ??
    text.match(/([A-Za-z0-9+& ]+?)\s+HDFC Bank\s+Credit Card/i)?.[1];
  const cleanedProductName = rawProductName
    ?.replace(/HDFC\s*Bank/gi, "")
    .replace(/^[\s\-–:]+|[\s\-–:]+$/g, "")
    .trim();
  const productName = cleanedProductName || "HDFC Card";
  const label = `${productName} Credit Card`.trim();

  return {
    type: "credit",
    institution: "HDFC BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label,
    sourceSubject,
    transactions: parseHdfcTransactions(text),
  };
}

/** Parses IndusInd Bank Credit Card e-statement PDF text. */
export function parseIndusIndCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const cardMatch = text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
  if (!cardMatch) return null;
  const accountNo = cardMatch[1];

  const limitMatch = text.match(
    /\b([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\b/,
  );
  const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;

  const periodMatch = text.match(
    /(\d{2}\/\d{2}\/\d{4})\s+To\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/i,
  );
  const periodStart = parseStatementDate(periodMatch?.[1]);
  const periodEnd = parseStatementDate(periodMatch?.[3] ?? periodMatch?.[2]);

  const stubMatch = text.match(
    /(\d{2}\/\d{2}\/\d{4})\s+([\d,]+\.\d{2})\s*\n\s*\d{4,6}[X*]{4,10}\d{4}/,
  );
  const dueDate = parseStatementDate(stubMatch?.[1]);
  const minimumDue = stubMatch ? parseIndianNumber(stubMatch[2]) : null;

  const duesBlock = text.match(
    /\b([\d,]+\.\d{2})\s+(DR|CR)\s*\n\s*([\d,]+\.\d{2})\s*\n\s*[\d,]+\.\d{2}\s*(?:DR|CR)?/i,
  );
  const balance = duesBlock
    ? duesBlock[2].toUpperCase() === "CR"
      ? 0
      : parseIndianNumber(duesBlock[1])
    : 0;

  const productNameMatch = text.match(
    /INDUSIND\s+BANK\s+([A-Za-z0-9 ]{2,25}?)\s+CREDIT\s+CARD\s+STATEMENT/i,
  );
  const productName = productNameMatch
    ? productNameMatch[1].trim()
    : "IndusInd Card";

  const txnRegex =
    /^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+\d+\s+([\d,]+\.\d{2})\s+(CR|DR)\b/gm;
  const transactions = crDrTransactions(text, txnRegex);

  return {
    type: "credit",
    institution: "INDUSIND BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses Axis Bank Credit Card e-statement PDF text. */
export function parseAxisCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const cardMatch = text.match(/\b\d{4,6}[*X]{4,10}(\d{4})\b/);
  if (!cardMatch) return null;
  const accountNo = cardMatch[1];

  const summaryMatch = text.match(
    /(\d{2}\/\d{2}\/\d{4})\s*-\s*\d{2}\/\d{2}\/\d{4}\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d,]+\.\d{2})(?:\s*(Dr|Cr))?\s+([\d,]+\.\d{2})/i,
  );
  const periodStart = parseStatementDate(summaryMatch?.[1]);
  const dueDate = parseStatementDate(summaryMatch?.[2]);
  const periodEnd = parseStatementDate(summaryMatch?.[3]);
  const balance = summaryMatch
    ? summaryMatch[5]?.toUpperCase() === "CR"
      ? 0
      : parseIndianNumber(summaryMatch[4])
    : 0;
  const minimumDue = summaryMatch ? parseIndianNumber(summaryMatch[6]) : null;

  const limitMatch = text.match(
    /\d{6}[*X]+\d{4}\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+[\d,]+\.\d{2}/,
  );
  const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;

  const productNameMatch =
    text.match(/([A-Za-z0-9 ]{3,30}?)\s+Credit Card Statement/i) ??
    sourceSubject.match(/Axis Bank\s+([A-Za-z0-9 ]{3,30}?)\s+Credit Card/i);
  const rawName = productNameMatch?.[1]?.trim();
  const productName =
    rawName && /[A-Za-z]/.test(rawName) ? rawName : "Axis Card";

  const txnSection =
    text
      .split(/Account Summary/i)[1]
      ?.split(/\*\*\*\*\s*End of Statement/i)[0] ?? text;
  const txnRegex =
    /^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s+(Dr|Cr)\b/gm;
  const transactions = crDrTransactions(txnSection, txnRegex);

  return {
    type: "credit",
    institution: "AXIS BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses IDFC FIRST Bank Credit Card e-statement PDF text. */
export function parseIdfcCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const cardMatch =
    text.match(/\(([A-Za-z0-9 ]+?)\s+[X*]+(\d{4})\)/i) ??
    text.match(/Card Number:\s*[X*]+\s*(\d{4})\b/i);
  const accountNo = cardMatch?.[2] ?? cardMatch?.[1];
  if (!accountNo || !/^\d{4}$/.test(accountNo)) return null;

  const productName =
    (cardMatch?.[2] ? cardMatch[1].trim() : null) ??
    sourceSubject
      .match(/Your\s+([A-Za-z0-9 ]+?)\s+Credit Card/i)?.[1]
      ?.trim() ??
    "IDFC FIRST Card";

  const dueMatch = text.match(
    /Payments\s*&\s*Refunds\s*\n\s*(\d{2}\/[A-Za-z]{3}\/\d{4})/i,
  );
  const dueDate = parseStatementDate(dueMatch?.[1]);

  const stmtDateMatch = text.match(
    /Statement Date:[\s\S]{0,80}?(\d{2}\/[A-Za-z]{3}\/\d{4})/i,
  );
  const periodStart = parseStatementDate(
    text.match(/Statement Period\s+(\d{2}\/[A-Za-z]{3}\/\d{4})\s*-/i)?.[1],
  );
  const periodEnd = parseStatementDate(stmtDateMatch?.[1]);

  const duesMatch = text.match(
    /(?:r|₹|INR|Rs\.?)\s*([\d,]+\.\d{2})(?:\s+(DR|CR))?\s*\n\s*Minimum Amount Due\s*\n\s*(?:r|₹|INR|Rs\.?)\s*([\d,]+\.\d{2})/i,
  );
  const balance = duesMatch
    ? duesMatch[2]?.toUpperCase() === "CR"
      ? 0
      : parseIndianNumber(duesMatch[1])
    : 0;
  const minimumDue = duesMatch ? parseIndianNumber(duesMatch[3]) : null;

  const limitMatch = text.match(
    /Credit Limit\s*\n\s*(?:r|₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;

  const txnSection = text.split(/Card Number:\s*[X*]+\s*\d{4}/i)[1] ?? "";
  const txnRegex =
    /\b(\d{2}\s+[A-Za-z]{3}\s+\d{2})\s+([\s\S]{3,160}?)\s+([\d,]+\.\d{2})\s+(DR|CR)\b/g;
  const transactions = crDrTransactions(txnSection, txnRegex, (d) =>
    d
      .replace(/\bConvert\b/gi, " ")
      .replace(/\b[A-Z]{3}\s+[\d,]+\.\d{2}\b/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );

  return {
    type: "credit",
    institution: "IDFC FIRST BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses Kotak Mahindra Bank Credit Card e-statement PDF text. */
export function parseKotakCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const cardMatch =
    text.match(/Credit Card\s+[X*]+(\d{4})\b/i) ??
    sourceSubject.match(/\b[X*]+(\d{4})\b/);
  if (!cardMatch) return null;
  const accountNo = cardMatch[1];

  const productNameMatch =
    text.match(
      /Monthly statement for your\s+([A-Za-z0-9 ]+?)\s+Credit Card/i,
    ) ?? sourceSubject.match(/Statement for\s+([A-Za-z0-9 ]+?)\s+Credit Card/i);
  const productName = productNameMatch?.[1]?.trim() || "Kotak Card";

  const creditLimit = extractAmountAfterLabel(
    text,
    /Credit limit\s+₹\s*([\d,]+\.\d{2})/i,
  );
  const periodEnd = extractDateAfterLabel(
    text,
    /Billing Date\s+(\d{2}-[A-Za-z]{3}-\d{4})/i,
  );
  const periodStart = extractDateAfterLabel(
    text,
    /Transactions Details from\s+(\d{2}-[A-Za-z]{3}-\d{4})\s+to/i,
  );
  const balance =
    extractAmountAfterLabel(
      text,
      /Total Amount Due\s*\(TAD\)\s+₹\s*([\d,]+\.\d{2})/i,
    ) ?? 0;
  const minimumDue = extractAmountAfterLabel(
    text,
    /Minimum Amount Due\s*\(MAD\)\s+₹\s*([\d,]+\.\d{2})/i,
  );
  const dueDate = extractDateAfterLabel(
    text,
    /Due Date\s+(\d{2}-[A-Za-z]{3}-\d{4})/i,
  );

  const txnSection =
    text.split(/Transactions Details from/i)[1]?.split(/Total Purchases/i)[0] ??
    "";
  const txnRegex =
    /^(\d{2}-[A-Za-z]{3}-\d{4})\s+(.+?)\s+([\d,]+\.\d{2})(?:\s+(Cr|Dr))?\s*$/gm;
  const transactions = crDrTransactions(txnSection, txnRegex);

  return {
    type: "credit",
    institution: "KOTAK MAHINDRA BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses ICICI Bank Credit Card e-statement PDF text. */
export function parseIciciCreditCardStatement(
  text: string,
  sourceSubject = "",
  filename = "",
): ParsedAccountCandidate | null {
  const cardMatch = text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
  if (!cardMatch) return null;
  const accountNo = cardMatch[1];

  // Some statements draw amounts as letters (H = 1 … P = 9, Q = 0).
  text = text.replace(/\b[H-Q]{1,3}(?:,[H-Q]{2,3})*\.[H-Q]{2}\b/g, (amount) =>
    amount.replace(/[H-Q]/g, (c) => String((c.charCodeAt(0) - 71) % 10)),
  );

  // Total and minimum due, each possibly printed twice and in either order.
  const summaryMatch = text.match(
    /((?:[`₹]\s*[\d,]+\.\d{2}\s+){2,4})SPENDS OVERVIEW\s*\n\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})\s*\n\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})/i,
  );
  const dues = summaryMatch?.[1]
    .match(/[\d,]+\.\d{2}/g)
    ?.map(parseIndianNumber);
  const balance = dues
    ? Math.max(...dues)
    : (extractAmountAfterLabel(
        text,
        /TOTAL AMOUNT DUE\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i,
      ) ?? 0);
  const minimumDue = dues
    ? Math.min(...dues)
    : extractAmountAfterLabel(
        text,
        /MINIMUM AMOUNT DUE\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i,
      );
  const periodEnd =
    parseStatementDate(summaryMatch?.[2]) ??
    extractDateAfterLabel(
      text,
      /STATEMENT DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[A-Za-z]+\s+\d{1,2},\s*\d{4})/i,
    );
  const dueDate =
    parseStatementDate(summaryMatch?.[3]) ??
    extractDateAfterLabel(
      text,
      /PAYMENT DUE DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[A-Za-z]+\s+\d{1,2},\s*\d{4})/i,
    );

  const periodStart = parseStatementDate(
    text.match(
      /Statement period\s*:\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})\s+to/i,
    )?.[1],
  );

  const limitMatch = text.match(
    /Credit Limit\s*\(Including cash\)\s+Available Credit\s*\(Including cash\)[\s\S]{0,80}?[`₹]\s*([\d,]+\.\d{2})\s+[`₹]\s*([\d,]+\.\d{2})/i,
  );
  const creditLimit = limitMatch
    ? parseIndianNumber(limitMatch[1])
    : extractAmountAfterLabel(
        text,
        /CREDIT LIMIT[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i,
      );

  const iciciTxnRegex =
    /^(\d{2}\/\d{2}\/\d{4})\s+\d+\s+(.+?)\s+\d+\s+([\d,]+\.\d{2})(?:\s+(CR|DR))?\s*$/gm;
  // Lettered statements repeat each row after a decoy with wrong amounts, so the last per SerNo wins.
  const rows = new Map(
    [...text.matchAll(/^\d{2}\/\d{2}\/\d{4}\s+(\d+)\s.*$/gm)].map((m) => [
      m[1],
      m[0],
    ]),
  );
  const transactions = crDrTransactions(
    [...rows.values()].join("\n"),
    iciciTxnRegex,
  );

  const filenameCardMatch = filename.match(
    /(?:Retail|Wealth|Corporate|Business)?[_\s-]*([A-Za-z][A-Za-z0-9 ]{2,24}?)(?:_NORM|_STMT)?\.pdf$/i,
  );
  const rawCardName =
    text.match(
      /(Coral|Rubyx|Sapphiro|Emeralde|Amazon Pay|Platinum|HPCL|Manchester|Adani|MakeMyTrip)\b/i,
    )?.[1] ??
    sourceSubject.match(
      /ICICI Bank\s+([A-Za-z0-9 ]{3,25}?)\s+Credit Card/i,
    )?.[1] ??
    filenameCardMatch?.[1]?.replace(/_/g, " ");
  const productName =
    rawCardName && /[A-Za-z]/.test(rawCardName)
      ? rawCardName.trim()
      : "ICICI Card";

  return {
    type: "credit",
    institution: "ICICI BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

function parseSbiSavingsTransactions(text: string): {
  transactions: ParsedTransaction[];
  lastBalance: number | null;
} {
  const results: ParsedTransaction[] = [];
  // SBI CBS account statements use DD-MM-YY dates and separate credit/debit columns.
  const cbsRowRegex =
    /^\s*(\d{2}[/-]\d{2}[/-]\d{2,4})\s+(.+?)\s+-\s+([\d,]+(?:\.\d{2})?)\s+([\d,]+(?:\.\d{2})?)\s+([\d,]+\.\d{2})\s*$/gm;
  let lastBalance: number | null = null;
  for (const match of text.matchAll(cbsRowRegex)) {
    const [, rawDate, rawDesc, creditRaw, debitRaw, balanceRaw] = match;
    const isoDate = parseStatementDate(rawDate);
    if (!isoDate) continue;
    const credit = parseIndianNumber(creditRaw);
    const debit = parseIndianNumber(debitRaw);
    if (!credit && !debit) continue;
    const date = noonIst(isoDate);
    const txn = buildTxn(date, rawDesc, credit ? credit : -debit);
    const upiMatch = txn.description.match(/UPI\/(?:DR|CR)\/\d+\/([^/]+)/i);
    if (upiMatch?.[1]) txn.merchant = upiMatch[1].trim();
    results.push(txn);
    lastBalance = parseIndianNumber(balanceRaw);
  }
  if (results.length > 0) return { transactions: results, lastBalance };

  // Matches SBI YONO rows:
  // 02/11/2026   02/11/2026   WDL TFR\n...\n-   720.00   -   78,934.45
  // 02/11/2026   02/11/2026   DEP TFR\n...\n-   -   2,852.51   81,786.96
  const sbiRowRegex =
    /(\d{2}\/\d{2}\/\d{4})\s+\d{2}\/\d{2}\/\d{4}\s+([\s\S]{3,350}?)\s+(?:-\s+([\d,]+\.\d{2})\s+-\s+|-\s+-\s+([\d,]+\.\d{2})\s+)([\d,]+\.\d{2})\b/g;

  lastBalance = null;
  for (const match of text.matchAll(sbiRowRegex)) {
    const [, rawDate, rawDesc, debitRaw, creditRaw, balRaw] = match;
    const isoDate = parseStatementDate(rawDate);
    if (!isoDate) continue;

    const absAmount = parseIndianNumber(debitRaw || creditRaw);
    if (!absAmount) continue;

    const amount = creditRaw ? absAmount : -absAmount;
    const date = noonIst(isoDate);
    const txn = buildTxn(date, rawDesc, amount);
    const upiMatch = txn.description.match(/UPI\/(?:DR|CR)\/\d+\/([^/\n]+)/i);
    if (upiMatch?.[1]) {
      txn.merchant = upiMatch[1].trim();
    }
    lastBalance = parseIndianNumber(balRaw);
    results.push(txn);
  }
  return { transactions: results, lastBalance };
}

function parseHdfcSavingsTransactions(
  text: string,
  openingBalance: number | null,
): {
  transactions: ParsedTransaction[];
  lastBalance: number | null;
} {
  const headerRe =
    /^\s*Date\s+Narration\s+Chq\.?\/?Ref\.?No\.?\s+Value\s*Dt\s+Withdrawal\s*Amt\.?\s+Deposit\s*Amt\.?\s+Closing\s*Balance\b/i;
  const stopRe =
    /^\s*(?:STATEMENT\s+SUMMARY|---\s*PAGE\s*---|Page\s+No\b|Generated\s+On:|HDFC\s+BANK\s+LIMITED|Contents\s+of\s+this\s+statement|\*Closing\s+balance)/i;
  const rowStartRe = /^\s*(\d{2}\/\d{2}\/\d{2,4})\s+(.*)$/;
  const metricRe =
    /(\d{2}\/\d{2}\/\d{2,4})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/;

  const results: ParsedTransaction[] = [];
  let prevBalance = openingBalance;
  let lastBalance: number | null = null;
  let inTable = false;
  let current: { txnDate: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const block = current;
    current = null;

    const metricIdx = block.lines.findIndex((l) => metricRe.test(l));
    if (metricIdx === -1) return;

    const metricMatch = block.lines[metricIdx].match(metricRe);
    if (!metricMatch) return;

    const [, , rawAmt, rawBal] = metricMatch;
    const isoDate = parseStatementDate(block.txnDate);
    const absAmount = parseIndianNumber(rawAmt);
    const closingBal = parseIndianNumber(rawBal);
    if (!isoDate || !absAmount) return;

    const beforeMetric = block.lines[metricIdx]
      .slice(0, metricMatch.index)
      .trimEnd()
      // Strip trailing Chq./Ref.No. token (must contain a digit or be "-") before Value Dt.
      .replace(/(?:^|\s{2,})(?:(?=[A-Za-z0-9]*\d)[A-Za-z0-9\-]{4,24}|-)$/, "")
      .trim();

    const descParts = [
      ...block.lines.slice(0, metricIdx),
      beforeMetric,
      ...block.lines.slice(metricIdx + 1),
    ].filter(Boolean);
    const rawDesc = descParts.join(" ");
    if (!rawDesc) return;

    let isCredit: boolean;
    if (prevBalance !== null) {
      const creditDiff = Math.abs(prevBalance + absAmount - closingBal);
      const debitDiff = Math.abs(prevBalance - absAmount - closingBal);
      if (creditDiff < 0.02 && debitDiff >= 0.02) {
        isCredit = true;
      } else if (debitDiff < 0.02 && creditDiff >= 0.02) {
        isCredit = false;
      } else {
        isCredit = closingBal > prevBalance;
      }
    } else {
      isCredit =
        /\b(?:CR|CREDIT|CRV|REV|BY\s+TRANSFER|SALARY|INTEREST|CASHBACK|REFUND|DEPOSIT)\b/i.test(
          rawDesc,
        );
    }

    prevBalance = closingBal;
    lastBalance = closingBal;

    const amount = isCredit ? absAmount : -absAmount;
    const date = noonIst(isoDate);
    results.push(buildTxn(date, rawDesc, amount));
  };

  for (const line of text.split(/\r?\n/)) {
    if (headerRe.test(line)) {
      flush();
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (stopRe.test(line)) {
      flush();
      inTable = false;
      continue;
    }
    const startMatch = line.match(rowStartRe);
    if (startMatch) {
      flush();
      current = { txnDate: startMatch[1], lines: [startMatch[2].trim()] };
    } else if (current && line.trim()) {
      current.lines.push(line.trim());
    }
  }
  flush();

  return { transactions: results, lastBalance };
}

/** Parses a State Bank of India savings account e-statement (YONO/CBS layouts). */
export function parseSbiSavingsStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo = (text.match(/\bP\s+SINGLE\s+([X*\d]{4,22})\s+OPEN\b/i) ??
    text.match(
      /:\s*CIF\s*Number[\s\S]{0,180}?:\s*Account\s*Number[\s\S]{0,200}?\b\d{8,14}\s+(\d{9,18})\b/i,
    ) ??
    text.match(
      /\b(\d{9,18})\s+(?:REGULAR\s+SB|SAVINGS|CURRENT|SB\s+CHQ)/i,
    ))?.[1];
  if (!accountNo) return null;

  const ifsc =
    (text.match(/IFSC\s*(?:Code)?\s*[:\-]?\s*([A-Z]{4}0[A-Z0-9]{6})\b/i) ??
      text.match(/\b([A-Z]{4}0[A-Z0-9]{6})\b/))?.[1] ?? null;

  const range = text.match(
    /Statement\s*From\s*:\s*([\d\/-]+)\s*to\s*([\d\/-]+)/i,
  );
  const periodStart =
    parseStatementDate(range?.[1]) ??
    extractDateAfterLabel(text, /Your\s+Opening\s+Balance\s+on\s+([\d/-]+)/i);
  const periodEnd =
    extractDateAfterLabel(text, /Date\s*of\s*Statement\s*:\s*([\d\/-]+)/i) ??
    extractDateAfterLabel(text, /As\s+on\s+([\d/-]+)/i) ??
    parseStatementDate(range?.[2]);

  const parsed = parseSbiSavingsTransactions(text);
  const balance =
    extractAmountAfterLabel(
      text,
      /Clear\s*Balance[\s\S]{0,220}?Account\s*open\s*Date\s*:\s*([\d,]+(?:\.\d{1,2})?)\s*(?:CR|DR)?/i,
    ) ??
    extractAmountAfterLabel(
      text,
      /Available\s*Balance\s*[:\-]?\s*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    ) ??
    parsed.lastBalance ??
    0;

  return {
    type: "savings",
    institution: "STATE BANK OF INDIA",
    accountNo,
    ifsc,
    balance,
    creditLimit: null,
    productName: null,
    minimumDue: null,
    dueDate: null,
    periodEnd,
    periodStart,
    label: "STATE BANK OF INDIA Savings Account",
    sourceSubject,
    transactions: parsed.transactions,
  };
}

/** Parses a DCB Bank consolidated savings account statement. */
export function parseDcbSavingsStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo = text.match(/Account Number\s+(\d{8,18})\s+-/i)?.[1];
  if (!accountNo) return null;

  const period = text.match(/Statement Period\s*:\s*([\d-]+)\s+To\s+([\d-]+)/i);
  const openingBalance = extractAmountAfterLabel(
    text,
    /^\s*Opening Balance\s+([\d,]+\.\d{2})/im,
  );

  const transactions: ParsedTransaction[] = [];
  let prev = openingBalance;
  let lastBalance: number | null = null;
  const rowRegex =
    /^\s*(\d{2}-\d{2}-\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/gm;
  for (const m of text.matchAll(rowRegex)) {
    const isoDate = parseStatementDate(m[1]);
    const absAmt = parseIndianNumber(m[3]);
    const bal = parseIndianNumber(m[4]);
    if (!isoDate || !absAmt) continue;
    // Withdrawal and deposit share one column in the text, so the balance change tells which it was.
    const isCredit = prev !== null ? bal > prev : false;
    prev = bal;
    lastBalance = bal;
    const date = noonIst(isoDate);
    transactions.push(buildTxn(date, m[2], isCredit ? absAmt : -absAmt));
  }

  return {
    type: "savings",
    institution: "DCB BANK",
    accountNo,
    ifsc: text.match(/IFSC\s*:\s*([A-Z]{4}0[A-Z0-9]{6})\b/i)?.[1] ?? null,
    balance:
      extractAmountAfterLabel(text, /Closing Balance\s+([\d,]+\.\d{2})/i) ??
      lastBalance ??
      0,
    creditLimit: null,
    productName: null,
    minimumDue: null,
    dueDate: null,
    periodEnd: parseStatementDate(period?.[2]),
    periodStart: parseStatementDate(period?.[1]),
    label: "DCB Savings Account",
    sourceSubject,
    transactions,
  };
}

/** Parses an HDFC Bank savings account NetBanking statement. */
export function parseHdfcSavingsStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo = text.match(/Account\s*No\s*:\s*(\d{6,18})\b/i)?.[1];
  if (!accountNo) return null;

  const period = text.match(
    /Statement\s+of\s+account\s+From\s*:\s*([\d\/-]+)\s+To\s*:\s*([\d\/-]+)/i,
  );
  const summary = text.match(
    /Opening\s*Balance\s+Dr\s*Count\s+Cr\s*Count\s+Debits\s+Credits\s+Closing\s*Bal(?:ance)?\s+([\d,]+\.\d{2})\s+\d+\s+\d+\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\s+([\d,]+\.\d{2})/i,
  );
  const parsed = parseHdfcSavingsTransactions(
    text,
    summary ? parseIndianNumber(summary[1]) : null,
  );

  return {
    type: "savings",
    institution: "HDFC BANK",
    accountNo,
    ifsc: text.match(/IFSC\s*:\s*([A-Z]{4}0[A-Z0-9]{6})\b/i)?.[1] ?? null,
    balance: summary
      ? parseIndianNumber(summary[2])
      : (parsed.lastBalance ?? 0),
    creditLimit: null,
    productName: null,
    minimumDue: null,
    dueDate: null,
    periodEnd: parseStatementDate(period?.[2]),
    periodStart: parseStatementDate(period?.[1]),
    label: "HDFC Savings Account",
    sourceSubject,
    transactions: parsed.transactions,
  };
}

const SBI_FEDERAL_DATE = String.raw`\d{2}[\/-]\d{2}[\/-]\d{4}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}`;

/** Parses SBI Card credit card e-statement PDF text. Card digits can be just the last 2 (suffix-matched to accounts). Layout/regexes adapted from burnrate (Apache-2.0). */
export function parseSbiCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo = text
    .slice(0, 2000)
    .match(/(?:[X*\d]{4}\s+){3}[X*]{0,2}(\d{2,4})\b/i)?.[1];
  if (!accountNo) return null;

  const amt = String.raw`(?:\([₹Rs.]+\))?[\s:]*(?:₹|Rs\.?)?\s*(-?[\d,]+\.\d{2})`;
  const balance = Math.max(
    0,
    extractAmountAfterLabel(
      text,
      new RegExp(String.raw`\*?Total\s+Amount\s+Due\s*${amt}`, "i"),
    ) ?? 0,
  );
  const minimumDue = extractAmountAfterLabel(
    text,
    new RegExp(String.raw`Minimum\s+Amount\s+Due\s*${amt}`, "i"),
  );
  const creditLimit = extractAmountAfterLabel(
    text,
    new RegExp(
      String.raw`(?<!Available\s)(?<!Cash\s)Credit\s+Limit\s*(?:\([₹Rs.]+\)\s*)?(?:\(Including\s+cash\)\s*)?[\s:]*([\d,]+\.\d{2})`,
      "i",
    ),
  );

  const d = String.raw`\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}`;
  const period = text.match(
    new RegExp(
      String.raw`Statement\s+Period\s*[:\s]+(${d})\s+to\s+(${d})`,
      "i",
    ),
  );
  const periodStart = parseStatementDate(period?.[1]);
  const periodEnd =
    parseStatementDate(period?.[2]) ??
    extractDateAfterLabel(
      text,
      new RegExp(String.raw`Statement\s+Date\s*[:\s]*(${d})`, "i"),
    );

  const variant = text
    .slice(0, 1500)
    .match(
      /SBI\s+(?:CARD\s+)?(PRIME|ELITE|PULSE|AURUM|CASHBACK|SIMPLYSAVE|SIMPLYCLICK|MILES|UNNATI|PLATINUM)/i,
    )?.[1];
  const productName = variant
    ? `SBI Card ${variant[0].toUpperCase()}${variant.slice(1).toLowerCase()}`
    : "SBI Card";

  const txnRegex =
    /^(\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})\s+(.+?)\s+([\d,]+\.\d{2})\s*(Cr|C|Dr|D)?\s*$/gim;
  // SBI Card prints a bare C/D; widen to CR/DR so the shared helper's strict CR check holds
  const transactions = crDrTransactions(
    text.replace(/(\.\d{2})[ \t]*([CD])[ \t]*$/gim, "$1 $2R"),
    txnRegex,
  );

  return {
    type: "credit",
    institution: "STATE BANK OF INDIA",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate: null,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses Federal Bank credit card e-statement PDF text (Celesta/Imperio/Signet; not Scapia). Layout/regexes adapted from burnrate (Apache-2.0). */
export function parseFederalCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo =
    text.match(
      /(?:Card\s+(?:No|Number)|Credit\s+Card)[.:\s]*\d{4,6}[Xx*]+(\d{4})\b/i,
    )?.[1] ?? text.match(/\b\d{4}[Xx*]{4,}(\d{4})\b/)?.[1];
  if (!accountNo) return null;

  const dueAmt = (label: string) =>
    extractAmountAfterLabel(
      text,
      new RegExp(String.raw`${label}[^\d\n]{0,40}?(-?[\d,]+\.\d{2})`, "i"),
    );
  const totalDue = text.match(
    /Total\s+(?:Payment|Amount)\s+Due[^\d\n]{0,40}?-?[\d,]+\.\d{2}\s*(Cr)?/i,
  );
  const balance = totalDue?.[1]
    ? 0
    : Math.max(0, dueAmt(String.raw`Total\s+(?:Payment|Amount)\s+Due`) ?? 0);
  const minimumDue = dueAmt(String.raw`Minimum\s+(?:Payment|Amount)\s+Due`);

  const limitAt = text.match(/(?<!Available\s)(?<!Cash\s)Credit\s+Limit/i);
  const limits = limitAt
    ? [
        ...text
          .slice(limitAt.index! + limitAt[0].length)
          .slice(0, 200)
          .matchAll(/([\d,]+\.\d{2})/g),
      ].map((m) => parseIndianNumber(m[1]))
    : [];
  const creditLimit = limits.length ? Math.max(...limits) : null;

  const period = text.match(
    new RegExp(
      String.raw`(?:Statement|Billing)\s+(?:Period|Cycle)[:\s]+(${SBI_FEDERAL_DATE})\s*(?:-|–|to)\s*(${SBI_FEDERAL_DATE})`,
      "i",
    ),
  );
  const periodStart = parseStatementDate(period?.[1]);
  const periodEnd =
    parseStatementDate(period?.[2]) ??
    extractDateAfterLabel(
      text,
      new RegExp(String.raw`Statement\s+Date[:\s]*(${SBI_FEDERAL_DATE})`, "i"),
    );

  const variant = text
    .slice(0, 1000)
    .match(
      /(Celesta|Imperio|Signet|Scapia|One\s*Card)\s+(?:Federal\s+)?(?:Bank\s+)?Credit\s+Card/i,
    )?.[1];
  const productName = variant ? variant.replace(/\s+/g, " ") : "Federal Card";

  const txnRegex =
    /^(\d{2}[\/-]\d{2}[\/-]\d{4}|\d{2}[\s-][A-Za-z]{3}[\s-]\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s*(Cr|Dr)?\s*$/gim;
  const transactions = crDrTransactions(text, txnRegex);

  return {
    type: "credit",
    institution: "FEDERAL BANK",
    accountNo,
    balance,
    creditLimit,
    productName,
    minimumDue,
    dueDate: null,
    periodEnd,
    periodStart,
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions,
  };
}

/** Parses Yes Bank credit card e-statement PDF text (layout from one real Niyo card statement; other variants unverified). */
export function parseYesCreditCardStatement(
  text: string,
  sourceSubject = "",
): ParsedAccountCandidate | null {
  const accountNo = text.match(/Card\s+Number\s+\d{4,6}[Xx*]+(\d{4})\b/i)?.[1];
  if (!accountNo) return null;

  // Amounts sit on the line after their label, as "Rs. 1,234.00 [Cr]".
  const amt = (label: string) => {
    const m = text.match(
      new RegExp(
        String.raw`${label}\s*:?\s*Rs\.?\s*(-?[\d,]+\.\d{2})\s*(Cr)?`,
        "i",
      ),
    );
    return m ? { value: parseIndianNumber(m[1]), credit: Boolean(m[2]) } : null;
  };
  const totalDue = amt(String.raw`Total\s+Amount\s+Due`);
  const balance =
    totalDue && !totalDue.credit ? Math.max(0, totalDue.value) : 0;

  const period = text.match(
    /Statement\s+Period\s*:?\s*(\d{2}\/\d{2}\/\d{4})\s+To\s+(\d{2}\/\d{2}\/\d{4})/i,
  );
  const periodEnd =
    parseStatementDate(period?.[2]) ??
    extractDateAfterLabel(
      text,
      /Statement\s+Date\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i,
    );

  // "YES BANK Niyo Credit Card" in the footer names the variant; fall back to the bank name.
  const variant = text.match(
    /YES\s+BANK\s+([A-Za-z][A-Za-z ]{1,20}?)\s+Credit\s+Card/i,
  )?.[1];
  const productName = variant ? `Yes ${variant.trim()}` : "Yes Bank";

  const txnRegex =
    /^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s+(Cr|Dr)\s*$/gim;

  return {
    type: "credit",
    institution: "YES BANK",
    accountNo,
    balance,
    creditLimit: amt(String.raw`(?<!Available\s)Credit\s+Limit`)?.value ?? null,
    productName,
    minimumDue: amt(String.raw`Minimum\s+Amount\s+Due`)?.value ?? null,
    dueDate: null,
    periodEnd,
    periodStart: parseStatementDate(period?.[1]),
    label: `${productName} Credit Card`.trim(),
    sourceSubject,
    transactions: crDrTransactions(text, txnRegex),
  };
}

/** Label-anchored due-date fallback for statements whose bank parser found none (labels from burnrate, Apache-2.0). */
function extractDueDateByLabel(text: string): string | null {
  const token =
    /\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{1,2}[\s\/-]+[A-Za-z]{3,9},?[\s\/-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}/;
  for (const label of [
    /Payment\s+Due\s+Date/gi,
    /(?:Payment\s+)?Due\s+Date/gi,
    /Pay(?:ment)?\s+by/gi,
    /Last\s+Date\s+for\s+Payment/gi,
  ]) {
    for (const m of text.slice(0, 22000).matchAll(label)) {
      // Same line, or the next one only when the value sits below its label ("Due Date: No Payment Due" must stay null).
      const [rest, next = ""] = text.slice(m.index + m[0].length).split("\n");
      const window = rest.trim() ? rest : next;
      if (/Statement\s+Period/i.test(window)) continue; // header row: first dates are the period
      const date = parseStatementDate(window.match(token)?.[0]);
      if (date) return date;
    }
  }
  return null;
}

type StatementParser = (
  text: string,
  subject: string,
  filename: string,
) => ParsedAccountCandidate | null;

// One parser per institution and account type; an institution missing here is not parsed yet.
const CREDIT_PARSERS: Partial<Record<InstitutionKey, StatementParser>> = {
  "HDFC BANK": parseHdfcCreditCardStatement,
  "INDUSIND BANK": parseIndusIndCreditCardStatement,
  "AXIS BANK": parseAxisCreditCardStatement,
  "IDFC FIRST BANK": parseIdfcCreditCardStatement,
  "KOTAK MAHINDRA BANK": parseKotakCreditCardStatement,
  "ICICI BANK": parseIciciCreditCardStatement,
  "STATE BANK OF INDIA": parseSbiCreditCardStatement,
  "FEDERAL BANK": parseFederalCreditCardStatement,
  "YES BANK": parseYesCreditCardStatement,
};
const SAVINGS_PARSERS: Partial<Record<InstitutionKey, StatementParser>> = {
  "STATE BANK OF INDIA": parseSbiSavingsStatement,
  "DCB BANK": parseDcbSavingsStatement,
  "HDFC BANK": parseHdfcSavingsStatement,
};

/** Dispatches statement PDF text to the parser for its bank and account type; unknown banks return null. */
export function parseStatementPdf(input: {
  text: string;
  from?: string;
  subject?: string;
  filename?: string;
}): ParsedAccountCandidate | null {
  const parsed = routeStatement(input);
  // Savings statements have no due date; the loose labels could match narration text.
  if (parsed?.type === "credit" && !parsed.dueDate)
    parsed.dueDate = extractDueDateByLabel(input.text);
  return parsed;
}

function routeStatement(input: {
  text: string;
  from?: string;
  subject?: string;
  filename?: string;
}): ParsedAccountCandidate | null {
  const institution =
    inferInstitution(input.from ?? "") ??
    inferInstitution(input.subject ?? "") ??
    inferInstitution(input.text.slice(0, 5000)) ??
    inferInstitution(input.text.slice(-3000));
  if (!institution) return null;

  const { text } = input;
  const subject = input.subject ?? "";
  const headerWindow = `${subject}\n${text.slice(0, 3000)}`;
  const isBankTable =
    /Withdrawal\s*Amt\.?\s+Deposit\s*Amt\.?\s+Closing\s*Balance|Account\s*Type\s*:\s*(?:SAVINGS|CURRENT)|Statement\s+of\s+account\s+From\s*:|\bSAVING\s+ACCOUNTS?\b|\bP\s+SINGLE\s+[X*\d]{4,22}\s+OPEN\b|Your\s+Opening\s+Balance\s+on\b/i.test(
      text.slice(0, 5000),
    );
  const isCreditCard =
    !isBankTable &&
    /credit\s*card|total\s*amount\s*due|minimum\s*amount\s*due|credit\s*limit/i.test(
      headerWindow,
    );

  const parsers = isCreditCard ? CREDIT_PARSERS : SAVINGS_PARSERS;
  return (
    parsers[institution as InstitutionKey]?.(
      text,
      subject,
      input.filename ?? "",
    ) ?? null
  );
}
