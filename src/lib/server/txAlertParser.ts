import { inferTransactionMeta } from "#lib/categories.ts";
import { indiaDate } from "#lib/dates.ts";
import { type InstitutionKey, senderFor } from "#lib/institutions.ts";

export interface ParsedTxAlert {
  accountType: "savings" | "credit";
  institution: InstitutionKey;
  last4: string;
  amount: number; // negative = debit, positive = credit
  merchant: string;
  tag: string | null;
  excludeFromCashflow: boolean;
  date: Date;
  // The account balance the bank reports (savings only). Do not read a card's
  // "available limit" into this: cards of one bank often share a limit, so it
  // says nothing about what a single card owes.
  availableBalance: number | null;
}

interface AlertInput {
  subject: string;
  from: string;
  body: string;
  dateHeader?: string;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const num = (s: string) => Number(s.replace(/,/g, ""));

interface Day {
  d: string; // dd
  m: string; // mm
  y: string; // yy or yyyy
}

/** Turns a DMY regex match into a Day. */
const dayOf = (m: RegExpMatchArray | null): Day | null =>
  m && { d: m[1], m: m[2], y: m[3] };

/**
 * Day (dd-mm-yy(yy)) -> that day in IST at `time` (the alert's own time), else the email's arrival time
 * when it landed the same IST day, else noon. Falls back to the Date header when the date is missing.
 */
function alertDate(day: Day | null, dateHeader?: string, time?: string): Date {
  const header = new Date(dateHeader ?? "");
  const headerOk = !Number.isNaN(header.getTime());
  if (day) {
    const { d, m, y } = day;
    const year = y.length === 2 ? `20${y}` : y;
    const date = new Date(`${year}-${m}-${d}T${time ?? "12:00:00"}+05:30`);
    if (!Number.isNaN(date.getTime())) {
      return !time && headerOk && indiaDate(header) === indiaDate(date)
        ? header
        : date;
    }
  }
  return headerOk ? header : new Date();
}

function build(
  input: AlertInput,
  a: Pick<
    ParsedTxAlert,
    "accountType" | "institution" | "last4" | "merchant"
  > & {
    amount: number;
    date: Date;
  },
): ParsedTxAlert {
  const meta = inferTransactionMeta(`${a.merchant} ${input.subject}`, a.amount);
  return {
    ...a,
    tag: meta.tag,
    excludeFromCashflow: meta.excludeFromCashflow,
    availableBalance: null,
  };
}

/** Masked UPI ids come with a bank-chosen run of stars; collapse to two so they read the same everywhere. */
const maskVpa = (vpa: string) => vpa.replace(/^\*+/, "**");

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const AMT = String.raw`(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)`;
const DMY = /\b(\d{2})-(\d{2})-(\d{2,4})\b/;

/** HDFC savings: UPI debits and IMPS transfers out, from alerts@hdfcbank.bank.in. */
function parseHdfcSavingsTxAlert(input: AlertInput): ParsedTxAlert | null {
  const text = squash(input.body);
  const m = text.match(
    new RegExp(
      `${AMT}\\s+(?:is|has been) debited from your account ending\\s+[x*]*(\\d{4})`,
      "i",
    ),
  );
  if (!m) return null;
  const upi = text.match(/\bVPA\s+(\S+)/i);
  const imps = text.match(
    /credited to the account ending\s+[x*]*(\d{4}) via (\w+)/i,
  );
  const merchant =
    (upi && maskVpa(upi[1])) ??
    (imps ? `${imps[2]} to a/c ${imps[1]}` : input.subject.slice(0, 60));
  return build(input, {
    accountType: "savings",
    institution: "HDFC BANK",
    last4: m[2],
    amount: -num(m[1]),
    merchant,
    date: alertDate(
      dayOf(text.match(new RegExp(`\\bon\\s+${DMY.source}`))),
      input.dateHeader,
    ),
  });
}

/** HDFC credit card debits (UPI "Paid to" and card-swipe "towards X on 06 Dec, 2026" formats), from alerts@hdfcbank.bank.in. */
function parseHdfcCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const text = squash(input.body);
  const m = text.match(
    new RegExp(
      `${AMT}\\s+has been debited from your (?:RuPay |HDFC Bank )?Credit Card \\(?ending (\\d{4})\\)?`,
      "i",
    ),
  );
  if (!m) return null;
  const card = text.match(
    /\btowards (.{1,60}?) on (\d{1,2}) (\w{3}),? (\d{4})(?: at (\d{2}:\d{2}:\d{2}))?/i,
  );
  const month = card && MONTHS.indexOf(card[3].toLowerCase()) + 1;
  const cardTime = card?.[5];
  const cardDay: Day | null = month
    ? {
        d: card![2].padStart(2, "0"),
        m: String(month).padStart(2, "0"),
        y: card![4],
      }
    : null;
  return build(input, {
    accountType: "credit",
    institution: "HDFC BANK",
    last4: m[2],
    amount: -num(m[1]),
    merchant:
      card?.[1] ??
      maskVpa(
        text.match(/\bPaid to\s+(\S+)/i)?.[1] ?? input.subject.slice(0, 60),
      ),
    date: alertDate(
      cardDay ?? dayOf(text.match(new RegExp(`\\bDate:\\s*${DMY.source}`))),
      input.dateHeader,
      cardTime,
    ),
  });
}

/** HDFC credit card merchant refunds ("transaction reversal"), from alerts@hdfcbank.bank.in. */
function parseHdfcCreditRefundAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `transaction reversal of ${AMT} has been initiated to your HDFC Bank Credit Card ending (\\d{4}) From Merchant: (.+?) Date Time: (\\d{1,2}) (\\w{3}),? (\\d{4}) at (\\d{2}:\\d{2}:\\d{2})`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "HDFC BANK",
    last4: m[2],
    amount: num(m[1]),
    merchant: m[3],
    date: alertDate(monthDay(m[5], m[4], m[6]), input.dateHeader, m[7]),
  });
}

/** Amex "Your transaction update" card alerts, from donotreply@communication.americanexpress.co.in. */
function parseAmexCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const text = squash(input.body);
  const last4 = text.match(/Account ending:\s*(\d{4})/i)?.[1];
  const amount = text.match(/\bAmount:\s*INR\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
  const merchant = text.match(/\bMerchant:\s*(.+?)\s+Amount:/i)?.[1];
  if (!last4 || !amount || !merchant) return null;
  return build(input, {
    accountType: "credit",
    institution: "AMERICAN EXPRESS",
    last4,
    amount: -num(amount),
    merchant,
    date: alertDate(
      dayOf(text.match(new RegExp(`\\bDate:\\s*${DMY.source}`))),
      input.dateHeader,
    ),
  });
}

/** "06:26 PM" / "6:26:10 pm" / "18:37" -> "HH:MM:SS" (24h). */
function time24(t: string): string {
  const m = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?/i)!;
  let h = Number(m[1]) % 12;
  if (!m[4] ? Number(m[1]) >= 12 : /pm/i.test(m[4])) h += 12;
  return `${String(h).padStart(2, "0")}:${m[2]}:${m[3] ?? "00"}`;
}

/** "Dec"/"DEC" + day + year -> Day. */
const monthDay = (mon: string, d: string, y: string): Day => ({
  d: d.padStart(2, "0"),
  m: String(MONTHS.indexOf(mon.toLowerCase()) + 1).padStart(2, "0"),
  y,
});

const NUM = String.raw`([\d,]+(?:\.\d{1,2})?)`;

/** IDFC FIRST credit card debits, from noreply@idfcfirstbank.com. */
function parseIdfcCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `INR ${NUM} was spent using your IDFC FIRST Bank Credit Card ending X*(\\d{4}) at (.+?) on (\\d{1,2}) (\\w{3}) (\\d{4}) at (\\d{1,2}:\\d{2} [AP]M)`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "IDFC FIRST BANK",
    last4: m[2],
    amount: -num(m[1]),
    merchant: m[3],
    date: alertDate(monthDay(m[5], m[4], m[6]), input.dateHeader, time24(m[7])),
  });
}

/** IDFC FIRST credit card refunds ("Transaction reversal!"), from noreply@idfcfirstbank.com. The merchant is blank and the date is the original purchase, so it is dated by arrival. */
function parseIdfcReversalAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `Transaction of INR ${NUM} made at.*?has been refunded to your IDFC FIRST Bank Credit Card ending X*(\\d{4})`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "IDFC FIRST BANK",
    last4: m[2],
    amount: num(m[1]),
    merchant: "Refund",
    date: alertDate(null, input.dateHeader),
  });
}

/** Yes Bank credit card debits, from alerts@yes.bank.in. */
function parseYesCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `INR ${NUM} has been spent on your YES BANK Credit Card ending with (\\d{4}) at (.+?) on ${DMY.source} at (\\d{1,2}:\\d{2}:\\d{2} [ap]m)`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "YES BANK",
    last4: m[2],
    amount: -num(m[1]),
    merchant: m[3],
    date: alertDate(
      { d: m[4], m: m[5], y: m[6] },
      input.dateHeader,
      time24(m[7]),
    ),
  });
}

/** ICICI prints a 12-hour time with no AM/PM; pick the reading closest to (and not after) the email's arrival. */
function iciciTime(mon: string, d: string, y: string, t: string, header = "") {
  const day = monthDay(mon, d, y);
  const at = (time: string) =>
    new Date(`${y}-${day.m}-${day.d}T${time}+05:30`).getTime();
  const arrived = new Date(header).getTime();
  const pm = `${Number(t.slice(0, 2)) + 12}${t.slice(2)}`;
  return Number(t.slice(0, 2)) < 12 && at(pm) <= arrived ? pm : t;
}

/** ICICI credit card debits, from credit_cards@icici.bank.in (the statement sender, so most mail there is not an alert). */
function parseIciciCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `Credit Card X*(\\d{4}) has been used for a transaction of INR ${NUM} on (\\w{3}) (\\d{1,2}), (\\d{4}) at (\\d{2}:\\d{2}:\\d{2})\\. Info: (.+?)\\. The Available`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "ICICI BANK",
    last4: m[1],
    amount: -num(m[2]),
    merchant: m[7],
    date: alertDate(
      monthDay(m[3], m[4], m[5]),
      input.dateHeader,
      iciciTime(m[3], m[4], m[5], m[6], input.dateHeader),
    ),
  });
}

/** SBI debit card purchases (the alert has the card's last 4, not the account's, so it stays unmatched until debit cards can be linked to a savings account), from donotreply.sbionline@alerts.sbi.co.in. */
function parseSbiDebitCardTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `Terminal Owner Name (.+?) Terminal Id .*?Date (?:&amp;|&) Time (\\w{3}) (\\d{1,2}), (\\d{4}), (\\d{2}:\\d{2}) .*?Amount \\(INR\\) ${NUM} Last 4 Digit of Card X*(\\d{4})`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "savings",
    institution: "STATE BANK OF INDIA",
    last4: m[7],
    amount: -num(m[6]),
    merchant: m[1],
    date: alertDate(monthDay(m[2], m[3], m[4]), input.dateHeader, time24(m[5])),
  });
}

/** SBI savings account credits and debits ("CBSSBI ALERT"), from cbsalerts.sbi@alerts.sbi.bank.in. */
// shortcut: the debit wording is assumed (only a credit sample seen), fix it against a real debit alert.
function parseSbiAccountTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `Your A/C X*(\\d+) has (?:a )?(credit|debit) (?:for|by) (.+?) of Rs ${NUM} on (\\d{2})/(\\d{2})/(\\d{2})\\. Avl Bal Rs ${NUM}`,
      "i",
    ),
  );
  if (!m) return null;
  return {
    ...build(input, {
      accountType: "savings",
      institution: "STATE BANK OF INDIA",
      last4: m[1].slice(-4),
      amount: m[2].toLowerCase() === "debit" ? -num(m[4]) : num(m[4]),
      merchant: m[3],
      date: alertDate({ d: m[5], m: m[6], y: m[7] }, input.dateHeader),
    }),
    availableBalance: num(m[8]),
  };
}

const isFrom = (from: string, addresses: string | string[] = []) =>
  [addresses]
    .flat()
    .some(
      (a) =>
        from.trim() === a.toLowerCase() ||
        from.includes(`<${a.toLowerCase()}>`),
    );

/** IndusInd credit card debits, from transactionalert@indusind.com. */
function parseIndusIndCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `IndusInd Bank Credit Card ending (\\d{4}) for INR ${NUM} on ${DMY.source} (\\d{1,2}:\\d{2}:\\d{2} [ap]m) at (.+?) is Approved`,
      "i",
    ),
  );
  if (!m) return null;
  return build(input, {
    accountType: "credit",
    institution: "INDUSIND BANK",
    last4: m[1],
    amount: -num(m[2]),
    merchant: m[7],
    date: alertDate(
      { d: m[3], m: m[4], y: m[5] },
      input.dateHeader,
      time24(m[6]),
    ),
  });
}

/** DCB savings account credits and debits, from alerts@dcb.bank.in. */
// shortcut: the debit wording is assumed (only a credit sample seen), fix it against a real debit alert.
function parseDcbAccountTxAlert(input: AlertInput): ParsedTxAlert | null {
  const m = squash(input.body).match(
    new RegExp(
      `account number \\**(\\d{4}) is (credited|debited) (?:by|for|with) INR ${NUM} on ${DMY.source} (\\d{1,2}:\\d{2}:\\d{2} [ap]m) IST ?\\. Available Bal is INR ${NUM}`,
      "i",
    ),
  );
  if (!m) return null;
  return {
    ...build(input, {
      accountType: "savings",
      institution: "DCB BANK",
      last4: m[1],
      amount: m[2].toLowerCase() === "debited" ? -num(m[3]) : num(m[3]),
      merchant: "", // the alert names no counterparty
      date: alertDate(
        { d: m[4], m: m[5], y: m[6] },
        input.dateHeader,
        time24(m[7]),
      ),
    }),
    availableBalance: num(m[8]),
  };
}

/** Routes by exact sender address (from the institutions registry); a sender with no parser here yields null (not synced). */
export function parseTxAlertEmail(input: AlertInput): ParsedTxAlert | null {
  const from = input.from.toLowerCase();
  // If this chain gets edited: it could be a list of [InstitutionKey, AccountKind, parser] that the router loops over,
  // with IDFC, SBI and HDFC wrapped in one function each that tries both formats.
  if (isFrom(from, senderFor("HDFC BANK", "credit", "txAlertSender"))) {
    return /credit card/i.test(input.body)
      ? (parseHdfcCreditTxAlert(input) ?? parseHdfcCreditRefundAlert(input))
      : parseHdfcSavingsTxAlert(input);
  }
  if (isFrom(from, senderFor("AMERICAN EXPRESS", "credit", "txAlertSender"))) {
    return parseAmexCreditTxAlert(input);
  }
  if (isFrom(from, senderFor("IDFC FIRST BANK", "credit", "txAlertSender"))) {
    return parseIdfcCreditTxAlert(input) ?? parseIdfcReversalAlert(input);
  }
  if (isFrom(from, senderFor("YES BANK", "credit", "txAlertSender"))) {
    return parseYesCreditTxAlert(input);
  }
  if (isFrom(from, senderFor("ICICI BANK", "credit", "txAlertSender"))) {
    return parseIciciCreditTxAlert(input);
  }
  if (
    isFrom(from, senderFor("STATE BANK OF INDIA", "savings", "txAlertSender"))
  ) {
    return parseSbiDebitCardTxAlert(input) ?? parseSbiAccountTxAlert(input);
  }
  if (isFrom(from, senderFor("INDUSIND BANK", "credit", "txAlertSender"))) {
    return parseIndusIndCreditTxAlert(input);
  }
  if (isFrom(from, senderFor("DCB BANK", "savings", "txAlertSender"))) {
    return parseDcbAccountTxAlert(input);
  }
  return null;
}

function sameMerchant(a: string | null, b: string): boolean {
  const left = a?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    left.length >= 4 &&
    right.length >= 4 &&
    (left.includes(right) || right.includes(left))
  );
}

/** Whether a statement row is the same payment as an alert of that day and amount. */
export function samePayee(alert: string | null, statement: string): boolean {
  // Nothing to compare: no name, a UPI id, or IDFC's nameless refund.
  if (!alert || alert.includes("@") || alert === "Refund") return true;
  return sameMerchant(alert, statement);
}
