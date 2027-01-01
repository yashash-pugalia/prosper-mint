// Single registry of every institution (bank or card issuer) the app knows about.
// Keys are the `institution` strings stored in the DB, so never rename them.
// Order matters for `inferInstitution`: earlier entries win when several `match` the same text.

export type AccountKind = "savings" | "credit";

export interface PasswordContext {
  first4: string;
  ddmm: string;
  ddmmyy: string;
  ddmmyyyy: string;
  mobileLast5: string;
}
export type PasswordRule = (ctx: PasswordContext) => string[];

export interface KindConfig {
  /** Exact "From" address of statement emails. */
  statementSender?: string;
  /** Exact "From" address(es) of transaction alert emails. */
  txAlertSender?: string | string[];
  /** Parser exists but is not validated on real PDFs. */
  beta?: boolean;
  /** Statement PDF password candidates from the user's name, DOB and phone; null = never auto-unlock (nor guess from DOB). */
  pdfPassword?: PasswordRule | null;
  /** Shown when the password can't be derived. */
  pdfPasswordHint?: string;
}

export interface Institution {
  name: string;
  /** Short form for account cards and toasts; omit when `name` is already short. */
  shortName?: string;
  /** Uppercase substrings that identify this institution in a sender, subject or PDF text. */
  match: string[];
  /** Public path of the logo image; omit to show initials. */
  logo?: string;
  savings?: KindConfig;
  credit?: KindConfig;
}

const nameDobRule: PasswordRule = ({ first4, ddmm }) =>
  first4.length === 4 && ddmm
    ? [`${first4.toUpperCase()}${ddmm}`, `${first4.toLowerCase()}${ddmm}`]
    : [];
const nameDobYearRule: PasswordRule = (ctx) => [
  ...nameDobRule(ctx),
  ...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : []),
];

const iciciRule: PasswordRule = ({ first4, ddmm }) =>
  first4.length === 4 && ddmm
    ? [`${first4.toLowerCase()}${ddmm}`, `${first4.toUpperCase()}${ddmm}`]
    : [];
const dobYearRule: PasswordRule = ({ ddmmyyyy }) =>
  ddmmyyyy ? [ddmmyyyy] : [];
const idfcRule: PasswordRule = ({ ddmm, ddmmyyyy }) =>
  ddmm ? [ddmm, ddmmyyyy] : [];
const sbiRule: PasswordRule = (ctx) => [
  ...(ctx.mobileLast5 && ctx.ddmmyy ? [`${ctx.mobileLast5}${ctx.ddmmyy}`] : []),
  ...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : []),
  ...(ctx.first4.length === 4 && ctx.ddmm
    ? [`${ctx.first4.toUpperCase()}${ctx.ddmm}`]
    : []),
];

const REGISTRY = {
  "AMERICAN EXPRESS": {
    name: "American Express",
    match: ["AMERICAN EXPRESS", "AMEX"],
    logo: "/institution-logos/american-express.png",
    credit: { txAlertSender: "donotreply@communication.americanexpress.co.in" },
  },
  "HDFC BANK": {
    name: "HDFC Bank",
    match: ["HDFC"],
    logo: "/institution-logos/hdfc-bank.png",
    savings: {
      // TODO: not sure this is the correct sender for HDFC savings statements, verify against a real email
      statementSender: "hdfcbanksmartstatement@hdfcbank.bank.in",
      txAlertSender: "alerts@hdfcbank.bank.in",
      beta: true,
      pdfPassword: null,
    },
    credit: {
      statementSender: "Emailstatements.cards@hdfcbank.bank.in",
      txAlertSender: "alerts@hdfcbank.bank.in",
      pdfPassword: nameDobRule,
      pdfPasswordHint:
        "First 4 letters of your name + DDMM of your date of birth.",
    },
  },
  "ICICI BANK": {
    name: "ICICI Bank",
    match: ["ICICI"],
    logo: "/institution-logos/icici-bank.png",
    credit: {
      statementSender: "credit_cards@icici.bank.in",
      txAlertSender: "credit_cards@icici.bank.in",
      pdfPassword: iciciRule,
      pdfPasswordHint:
        "First 4 letters of your name in lowercase + DDMM of your date of birth.",
    },
  },
  "AXIS BANK": {
    name: "Axis Bank",
    match: ["AXIS"],
    logo: "/institution-logos/axis-bank.png",
    credit: {
      statementSender: "cc.statements@axis.bank.in",
      pdfPassword: nameDobYearRule,
      pdfPasswordHint:
        "First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.",
    },
  },
  "KOTAK MAHINDRA BANK": {
    name: "Kotak Mahindra Bank",
    shortName: "Kotak Bank",
    match: ["KOTAK"],
    logo: "/institution-logos/kotak-mahindra-bank.png",
    credit: {
      statementSender: "cardstatement@kotak.bank.in",
      pdfPassword: nameDobYearRule,
      pdfPasswordHint:
        "First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.",
    },
  },
  "IDFC FIRST BANK": {
    name: "IDFC FIRST Bank",
    match: ["IDFC"],
    logo: "/institution-logos/idfc-first-bank.png",
    credit: {
      statementSender: "statement@idfcfirst.bank.in",
      txAlertSender: "noreply@idfcfirstbank.com",
      pdfPassword: idfcRule,
      pdfPasswordHint: "Your date of birth as DDMM or DDMMYYYY.",
    },
  },
  "YES BANK": {
    name: "Yes Bank",
    match: ["YESBANK", "YES BANK"],
    logo: "/institution-logos/yes-bank.png",
    savings: {
      pdfPassword: nameDobYearRule,
      pdfPasswordHint:
        "First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.",
    },
    credit: {
      statementSender: "estatement@yes.bank.in", // TODO: not sure this is the correct sender for Yes Bank statements (an old r/CreditCardsIndia thread said estatement@yesbank.in; moved to bank.in by assumption), verify against a real email
      txAlertSender: "alerts@yes.bank.in",
      beta: true,
      pdfPassword: dobYearRule,
      pdfPasswordHint: "Your date of birth as DDMMYYYY.",
    },
  },
  "INDUSIND BANK": {
    name: "IndusInd Bank",
    match: ["INDUSIND"],
    logo: "/institution-logos/indusind-bank.png",
    credit: {
      statementSender: "creditcard.estatements@indusind.com",
      txAlertSender: "transactionalert@indusind.com",
      pdfPassword: nameDobRule,
      pdfPasswordHint:
        "First 4 letters of your name + DDMM of your date of birth.",
    },
  },
  "DCB BANK": {
    name: "DCB Bank",
    match: ["DCB"],
    logo: "/institution-logos/dcb-bank.png",
    savings: {
      statementSender: "bankstatement@dcb.bank.in",
      txAlertSender: "alerts@dcb.bank.in",
      pdfPasswordHint:
        "Your password is your Customer ID or 10-digit PAN in uppercase.",
    },
  },
  "STATE BANK OF INDIA": {
    name: "State Bank of India",
    shortName: "SBI Bank",
    match: ["SBI", "STATE BANK", "SBIN0", "YONO"],
    logo: "/institution-logos/state-bank-of-india.png",
    savings: {
      statementSender: "cbssbi.cas@alerts.sbi.bank.in",
      txAlertSender: [
        "donotreply.sbionline@alerts.sbi.co.in", // debit card purchases
        "cbsalerts.sbi@alerts.sbi.bank.in", // account credits and debits
      ],
      pdfPassword: sbiRule,
      pdfPasswordHint:
        "Last 5 digits of your registered mobile + DDMMYY of your date of birth, or DDMMYYYY.",
    },
    credit: {
      // TODO: not sure this is the correct sender for SBI Card statements (from an old r/CreditCardsIndia thread), verify against a real email
      statementSender: "Statements@sbicard.com",
      beta: true,
    },
  },
  "FEDERAL BANK": {
    name: "Federal Bank",
    match: ["FEDERAL"],
    logo: "/institution-logos/federal-bank.png",
    credit: {
      // TODO: not sure this is the correct sender for Federal statements (the thread says fedmail@federalbank.co.in; moved to the new bank.in domain by assumption), verify against a real email
      statementSender: "fedmail@federal.bank.in",
      beta: true,
    },
  },
  "AU SMALL FINANCE BANK": {
    name: "AU Small Finance Bank",
    match: ["AU SMALL FINANCE BANK"],
    logo: "/institution-logos/au-small-finance-bank.png",
    // TODO: enable once a statement parser exists, otherwise it shows in Add Account as "Unrecognized format". Sender is from a 2-year-old r/CreditCardsIndia thread, verify against a real email.
    // credit: { statementSender: 'estatements@info.aubank.in', beta: true }
  },
  "BANK OF BARODA": {
    name: "Bank of Baroda",
    match: ["BANK OF BARODA"],
    logo: "/institution-logos/bank-of-baroda.png",
  },
  "BANK OF INDIA": {
    name: "Bank of India",
    match: ["BANK OF INDIA"],
    logo: "/institution-logos/bank-of-india.png",
  },
  "BANK OF MAHARASHTRA": {
    name: "Bank of Maharashtra",
    match: ["BANK OF MAHARASHTRA"],
    logo: "/institution-logos/bank-of-maharashtra.png",
  },
  "CANARA BANK": {
    name: "Canara Bank",
    match: ["CANARA BANK"],
    logo: "/institution-logos/canara-bank.png",
  },
  HSBC: {
    name: "HSBC",
    match: ["HSBC"],
    logo: "/institution-logos/hsbc.png",
    // TODO: enable once a statement parser exists, otherwise it shows in Add Account as "Unrecognized format". Sender is from a 2-year-old r/CreditCardsIndia thread, verify against a real email.
    // credit: { statementSender: 'creditcardstatement@mail.hsbc.co.in', beta: true }
  },
  "IDBI BANK": {
    name: "IDBI Bank",
    match: ["IDBI BANK"],
    logo: "/institution-logos/idbi-bank.png",
  },
  "INDIAN OVERSEAS BANK": {
    name: "Indian Overseas Bank",
    match: ["INDIAN OVERSEAS BANK"],
    logo: "/institution-logos/indian-overseas-bank.png",
  },
  "KARNATAKA BANK": {
    name: "Karnataka Bank",
    match: ["KARNATAKA BANK"],
    logo: "/institution-logos/karnataka-bank.png",
  },
  "KARUR VYSYA BANK": {
    name: "Karur Vysya Bank",
    match: ["KARUR VYSYA BANK"],
    logo: "/institution-logos/karur-vysya-bank.png",
  },
  "PUNJAB AND SIND BANK": {
    name: "Punjab and Sind Bank",
    match: ["PUNJAB AND SIND BANK"],
    logo: "/institution-logos/punjab-and-sind-bank.png",
  },
  "PUNJAB NATIONAL BANK": {
    name: "Punjab National Bank",
    match: ["PUNJAB NATIONAL BANK"],
    logo: "/institution-logos/punjab-national-bank.png",
    // TODO: enable once a statement parser exists, otherwise it shows in Add Account as "Unrecognized format". Sender is from a 2-year-old r/CreditCardsIndia thread, verify against a real email.
    // credit: { statementSender: 'creditcard@punjabnationalbank.in', beta: true }
  },
  "RBL BANK": {
    name: "RBL Bank",
    match: ["RBL BANK"],
    logo: "/institution-logos/rbl-bank.png",
  },
  "SBM BANK": {
    name: "SBM Bank",
    match: ["SBM BANK"],
    logo: "/institution-logos/sbm-bank.png",
  },
  "SLICE SMALL FINANCE BANK": {
    name: "Slice Small Finance Bank",
    match: ["SLICE SMALL FINANCE BANK"],
    logo: "/institution-logos/slice-small-finance-bank.png",
  },
  "SOUTH INDIAN BANK": {
    name: "South Indian Bank",
    match: ["SOUTH INDIAN BANK"],
    logo: "/institution-logos/south-indian-bank.png",
  },
  "STANDARD CHARTERED": {
    name: "Standard Chartered",
    match: ["STANDARD CHARTERED"],
    logo: "/institution-logos/standard-chartered.png",
    // TODO: enable once a statement parser exists, otherwise it shows in Add Account as "Unrecognized format". Sender is from a 2-year-old r/CreditCardsIndia thread, verify against a real email.
    // credit: { statementSender: 'Global.E-Statement-IN@sc.com', beta: true }
  },
  "SURYODAY SMALL FINANCE BANK": {
    name: "Suryoday Small Finance Bank",
    match: ["SURYODAY SMALL FINANCE BANK"],
    logo: "/institution-logos/suryoday-small-finance-bank.png",
  },
  "UCO BANK": {
    name: "UCO Bank",
    match: ["UCO BANK"],
    logo: "/institution-logos/uco-bank.png",
  },
  "UNION BANK OF INDIA": {
    name: "Union Bank of India",
    match: ["UNION BANK OF INDIA"],
    logo: "/institution-logos/union-bank-of-india.png",
  },
} satisfies Record<string, Institution>;

export type InstitutionKey = keyof typeof REGISTRY;

export const INSTITUTIONS: Record<InstitutionKey, Institution> = REGISTRY;

export function getInstitution(key?: string | null): Institution | undefined {
  // DB strings may not be a known key, hence the optional result.
  return key
    ? INSTITUTIONS[key.toUpperCase().trim() as InstitutionKey]
    : undefined;
}

/** Finds the institution whose `match` text appears in a sender email/name or PDF text. */
export function inferInstitution(text: string): InstitutionKey | null {
  const upper = text.toUpperCase();
  for (const [key, inst] of Object.entries(INSTITUTIONS)) {
    if (inst.match.some((m) => upper.includes(m))) return key as InstitutionKey;
  }
  return null;
}

/** Exact sender address for an institution + account type, or undefined while unknown. */
export function senderFor<E extends "statementSender" | "txAlertSender">(
  institution: InstitutionKey,
  type: AccountKind,
  email: E,
): KindConfig[E] {
  return getInstitution(institution)?.[type]?.[email];
}

/** Password rule for an institution + type (type unknown = both types combined). undefined = no rule, null = never auto-unlock. */
export function passwordRuleFor(
  inst: Institution,
  type: AccountKind | null,
): PasswordRule | null | undefined {
  if (type) return inst[type]?.pdfPassword;
  const rules = [inst.savings?.pdfPassword, inst.credit?.pdfPassword];
  const fns = rules.filter((r): r is PasswordRule => typeof r === "function");
  if (fns.length) return (ctx) => fns.flatMap((fn) => fn(ctx));
  return rules.includes(null) ? null : undefined;
}

/** Gmail query for the statement PDFs of the given institutions (both account types). */
export function statementProviderQuery(
  ...institutions: InstitutionKey[]
): string {
  const senders = institutions.flatMap((i) =>
    (["savings", "credit"] as const).map((t) =>
      senderFor(i, t, "statementSender"),
    ),
  );
  return `from:(${senders.filter(Boolean).join(" OR ")}) has:attachment filename:pdf newer_than:90d`;
}

/** Add Account list (alphabetical): every institution with a statement sender, so a new entry shows up automatically. */
export const STATEMENT_PROVIDERS = Object.entries(INSTITUTIONS)
  .flatMap(([id, inst]) => {
    const kinds = (["savings", "credit"] as const).filter(
      (t) => inst[t]?.statementSender,
    );
    return kinds.length
      ? [
          {
            id,
            label: inst.name,
            supports: kinds as string[],
            beta: kinds.filter((t) => inst[t]?.beta) as string[],
            query: statementProviderQuery(id as InstitutionKey),
          },
        ]
      : [];
  })
  .sort((a, b) => a.label.localeCompare(b.label));

/** "All" option: every provider's senders, not a loose domain match that catches bounce notices. */
export const ALL_STATEMENTS_QUERY = statementProviderQuery(
  ...STATEMENT_PROVIDERS.map((p) => p.id as InstitutionKey),
);
