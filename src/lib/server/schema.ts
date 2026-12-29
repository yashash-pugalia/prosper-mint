import {
  boolean,
  date,
  integer,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// numeric = exact; mode 'number' keeps JS callers unchanged (aggregate in SQL, don't accumulate floats in code)
const money = (name: string) =>
  numeric(name, { precision: 18, scale: 2, mode: "number" });

export const userTable = pgTable("userTable", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  email: text("email").unique(),
  name: text("name"),
  dob: date("dob", { mode: "string" }),
  phone: text("phone"),
});
export const sessionTable = pgTable("sessionTable", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  userId: integer("userId")
    .notNull()
    .references(() => userTable.id, { onDelete: "cascade" }),
});
export const oauthAccountTable = pgTable(
  "oauthAccountTable",
  {
    providerId: text("providerId").notNull(),
    providerUserId: text("providerUserId").notNull(),
    userId: integer("userId")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.providerId, table.providerUserId] }),
  }),
);

export const accountTable = pgTable("accountTable", {
  id: serial("id").primaryKey(),
  type: text("type")
    .$type<"savings" | "credit" | "cash">()
    .default("savings")
    .notNull(),
  accountNo: text("accountNo").notNull(),
  balance: money("balance").default(0).notNull(),
  ifsc: text("ifsc"),
  institution: text("institution").notNull(),
  swift: text("swift"),
  userId: integer("userId")
    .notNull()
    .references(() => userTable.id, { onDelete: "cascade" }),
  creditLimit: money("creditLimit"),
  productName: text("productName"),
  includeInNetWorth: boolean("includeInNetWorth").default(true).notNull(),
  status: text("status")
    .$type<"active" | "closed">()
    .default("active")
    .notNull(),
  pdfPassword: text("pdfPassword"),
  lastSyncedAt: timestamp("lastSyncedAt", { withTimezone: true }),
});

export const transactionTable = pgTable(
  "transactionTable",
  {
    id: serial("id").primaryKey(),
    amount: money("amount").notNull(),
    accountId: integer("accountId")
      .references(() => accountTable.id, { onDelete: "cascade" })
      .notNull(),
    userId: integer("userId")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    merchant: text("merchant"),
    notes: text("notes"),
    tag: text("tag"),
    source: text("source")
      .$type<"manual" | "email" | "upload">()
      .default("manual")
      .notNull(),
    gmailMessageId: text("gmailMessageId"),
    gmailConnectionId: integer("gmailConnectionId").references(
      () => gmailConnectionTable.id,
      {
        onDelete: "set null",
      },
    ),
    excludeFromCashflow: boolean("excludeFromCashflow")
      .default(false)
      .notNull(),
    linkedStatementId: integer("linkedStatementId").references(
      () => accountStatementTable.id,
      {
        onDelete: "set null",
      },
    ),
  },
  // Per user: a Gmail moved to another user can be imported there again.
  (table) => ({
    userMessageIdx: uniqueIndex("transaction_user_msg_idx").on(
      table.userId,
      table.gmailMessageId,
    ),
  }),
);

export const accountStatementTable = pgTable(
  "accountStatementTable",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    accountId: integer("accountId")
      .notNull()
      .references(() => accountTable.id, { onDelete: "cascade" }),
    periodStart: date("periodStart", { mode: "string" }),
    periodEnd: date("periodEnd", { mode: "string" }),
    dueDate: date("dueDate", { mode: "string" }),
    minimumAmountDue: money("minimumAmountDue"),
    // Savings: closing balance. Credit: total amount due.
    statementBalance: money("statementBalance"),
    amountPaid: money("amountPaid").default(0).notNull(),
    source: text("source")
      .$type<"email" | "upload">()
      .default("email")
      .notNull(),
    gmailConnectionId: integer("gmailConnectionId").references(
      () => gmailConnectionTable.id,
      {
        onDelete: "set null",
      },
    ),
    gmailMessageId: text("gmailMessageId"),
    filename: text("filename"),
    storageKey: text("storageKey"),
    sha256: text("sha256"),
  },
  (table) => ({
    accountMessageIdx: uniqueIndex("account_statement_msg_idx").on(
      table.accountId,
      table.gmailMessageId,
    ),
    accountShaIdx: uniqueIndex("account_statement_sha_idx").on(
      table.accountId,
      table.sha256,
    ),
  }),
);

export const gmailConnectionTable = pgTable(
  "gmailConnectionTable",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    tokenExpiresAt: timestamp("tokenExpiresAt", { withTimezone: true }),
    lastSyncedAt: timestamp("lastSyncedAt", { withTimezone: true }),
    status: text("status")
      .$type<"active" | "error">()
      .default("active")
      .notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    emailIdx: uniqueIndex("gmail_connection_email_idx").on(table.email),
  }),
);

export const emailOtpTable = pgTable("emailOtpTable", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  codeHash: text("codeHash").notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
});
