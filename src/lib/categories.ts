export const TAGS = [
  "Food & Drinks",
  "Groceries",
  "Shopping",
  "Transport",
  "Travel",
  "Bills & Utilities",
  "Subscription",
  "Entertainment",
  "Health",
  "Investment",
  "Credit Bill",
  "Self Transfer",
  "Salary",
  "Refund",
  "Cashback",
  "Others",
] as const;

export const CUSTOM_ASSET_CATEGORIES = [
  "EPF",
  "PPF",
  "NPS",
  "Property",
  "Gold",
  "Insurance",
  "Money Lent",
  "Other",
] as const;

export const CUSTOM_LIABILITY_CATEGORIES = [
  "Loan",
  "EMI",
  "Money Borrowed",
  "Other",
] as const;

const MERCHANT_RULES: {
  keywords: (string | RegExp)[];
  tag: string;
  merchant?: string;
  exclude?: boolean;
}[] = [
  {
    keywords: [
      "SWIGGY",
      "ZOMATO",
      "STARBUCKS",
      "MCDONALD",
      "DOMINO",
      "KFC",
      "CAFE",
      "BAKERY",
      "RESTAURANT",
      "CHAI",
    ],
    tag: "Food & Drinks",
  },
  {
    keywords: [
      "BLINKIT",
      "ZEPTO",
      "INSTAMART",
      "BIGBASKET",
      "DMART",
      "RELIANCE FRESH",
      "GROCERY",
    ],
    tag: "Groceries",
  },
  {
    keywords: [
      "AMAZON",
      "FLIPKART",
      "MYNTRA",
      "AJIO",
      "NYKAA",
      "MEESHO",
      "CROMA",
      "APPLE STORE",
    ],
    tag: "Shopping",
  },
  {
    keywords: [
      "UBER",
      "OLA",
      "RAPIDO",
      "METRO",
      "FASTAG",
      "PETROL",
      "HPCL",
      "BPCL",
      "IOCL",
      "SHELL",
    ],
    tag: "Transport",
  },
  {
    keywords: [
      "IRCTC",
      "INDIGO",
      "AIR INDIA",
      "VISTARA",
      "AKASA",
      "MAKEMYTRIP",
      "GOIBIBO",
      "EASEMYTRIP",
      "HOTEL",
      "AIRBNB",
    ],
    tag: "Travel",
  },
  {
    keywords: [
      "NETFLIX",
      "SPOTIFY",
      "YOUTUBE",
      "HOTSTAR",
      "PRIME VIDEO",
      "ICLOUD",
      "GOOGLE ONE",
      "OPENAI",
      "CLAUDE",
      "CHATGPT",
    ],
    tag: "Subscription",
  },
  {
    keywords: ["BOOKMYSHOW", "PVR", "INOX", "STEAM", "PLAYSTATION"],
    tag: "Entertainment",
  },
  {
    keywords: [
      "AIRTEL",
      "JIO",
      "VODAFONE",
      /\bVI\b/,
      "BESCOM",
      "ELECTRICITY",
      "WATER BILL",
      "GAS",
      "BROADBAND",
      "ACT FIBERNET",
    ],
    tag: "Bills & Utilities",
  },
  {
    keywords: [
      "APOLLO",
      "PHARMEASY",
      "1MG",
      "PRACTO",
      "HOSPITAL",
      "PHARMACY",
      "CLINIC",
      "CULT.FIT",
    ],
    tag: "Health",
  },
  {
    keywords: [
      "ZERODHA",
      "GROWW",
      "KUVERA",
      "COIN",
      "MUTUAL FUND",
      "SIP",
      "PPFAS",
      "NSE",
    ],
    tag: "Investment",
  },
  // Match CRED as a standalone word so CREDIT / CREDITED aren't misclassified as Credit Bill.
  {
    keywords: [
      "BPPY",
      "BBPS",
      /\bCRED\b/,
      "CREDIT CARD PAYMENT",
      "CARD PAYMENT",
      "CARD AUTOPAY",
      "CC AUTOPAY",
    ],
    tag: "Credit Bill",
    exclude: true,
  },
  {
    keywords: ["SELF TRANSFER", "OWN ACCOUNT"],
    tag: "Self Transfer",
    exclude: true,
  },
  { keywords: ["SALARY", "PAYROLL"], tag: "Salary" },
  { keywords: ["CASHBACK", "REWARD"], tag: "Cashback" },
  { keywords: ["REFUND", "REVERSAL"], tag: "Refund" },
];

/** Infers category tag, cleaner merchant name, and cashflow exclusion from raw transaction text. */
export function inferTransactionMeta(
  rawText: string,
  amount: number,
): {
  tag: string | null;
  merchant: string | null;
  excludeFromCashflow: boolean;
} {
  const upper = rawText.toUpperCase();

  for (const rule of MERCHANT_RULES) {
    if (
      rule.keywords.some((kw) =>
        typeof kw === "string" ? upper.includes(kw) : kw.test(upper),
      )
    ) {
      const isCreditBillPayment = rule.tag === "Credit Bill" && amount > 0;
      return {
        tag: isCreditBillPayment ? "Credit Bill" : rule.tag,
        merchant: rule.merchant ?? null,
        excludeFromCashflow: Boolean(rule.exclude),
      };
    }
  }

  return {
    tag: amount > 0 ? "Others" : null,
    merchant: null,
    excludeFromCashflow: false,
  };
}
