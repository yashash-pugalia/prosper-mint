import { and, eq, gte, inArray, like, lte, max } from "drizzle-orm";
import { addDays, indiaDate, indiaDayStart } from "#lib/dates.ts";
import { inferInstitution } from "#lib/institutions.ts";
import {
  type AccountKind,
  type InstitutionKey,
  senderFor,
} from "#lib/institutions.ts";
import { moveBalance, resetToStatement } from "./accounts";
import { encryptSecret } from "./crypto";
import { db } from "./db";
import {
  extractPdfText,
  fetchPdfAttachment,
  fetchTxAlertEmails,
  searchGmailMessages,
  withGmailToken,
} from "./gmail";
import { decryptPdfBytes } from "./pdfDecrypt";
import {
  getCandidatePdfPasswords,
  getSavedAccountPdfPasswords,
  inferAccountTypeFromHeader,
} from "./pdfPasswords";
import {
  buildStatementStorageKey,
  copyPdfObject,
  deletePdfObjects,
  isR2Configured,
  putPdfObject,
  sha256Hex,
} from "./r2";
import {
  accountStatementTable,
  accountTable,
  gmailConnectionTable,
  transactionTable,
  userTable,
} from "./schema";
import {
  type ParsedAccountCandidate,
  parseStatementPdf,
} from "./statementParser";
import { describeError } from "./syncFailures";

export const DEFAULT_STATEMENT_QUERY =
  "from:(bank.in) has:attachment filename:pdf newer_than:90d";

/** Exact sender addresses for the accounts' bank + type (savings/credit); unknown ones are skipped. */
export function senderAddresses(
  accounts: AccountRow[],
  kind: "statement" | "txAlert",
): string[] {
  return [
    ...new Set(
      accounts.flatMap(
        (a) =>
          senderFor(
            a.institution as InstitutionKey,
            a.type as AccountKind,
            kind === "statement" ? "statementSender" : "txAlertSender",
          ) ?? [],
      ),
    ),
  ];
}

function statementQuery(accounts: AccountRow[], fallback: string): string {
  const senders = senderAddresses(accounts, "statement");
  if (!senders.length) return "";
  const suffix = fallback.replace(/^from:\([^)]+\)\s*/, "");
  return `from:(${senders.join(" OR ")}) ${suffix}`;
}

type AccountRow = typeof accountTable.$inferSelect;

function sameMerchant(a: string | null, b: string): boolean {
  const left = a?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    left.length >= 4 &&
    right.length >= 4 &&
    (left.includes(right) || right.includes(left))
  );
}

function findMatchingStatementAccount(
  item: ParsedAccountCandidate,
  accounts: AccountRow[],
): AccountRow | undefined {
  return accounts.find(
    (account) =>
      account.type === item.type &&
      account.institution === item.institution.toUpperCase() &&
      // SBI Card shows only the last 2 digits, so match by suffix
      account.accountNo.endsWith(item.accountNo.slice(-4)),
  );
}

/** Latest statement periodEnd per account, derived from stored statements. */
export async function latestStatementEnds(
  accountIds: number[],
): Promise<Map<number, string>> {
  if (!accountIds.length) return new Map();
  const rows = await db
    .select({
      accountId: accountStatementTable.accountId,
      end: max(accountStatementTable.periodEnd),
    })
    .from(accountStatementTable)
    .where(inArray(accountStatementTable.accountId, accountIds))
    .groupBy(accountStatementTable.accountId);
  return new Map(
    rows.flatMap((r) => (r.end ? [[r.accountId, r.end] as const] : [])),
  );
}

function isNewerStatement(
  incomingDate: string | null | undefined,
  existingDate: string | null | undefined,
): boolean {
  if (!existingDate) return true;
  if (!incomingDate) return false;
  return incomingDate >= existingDate;
}

/** Finds a matching account for a parsed statement or creates a new one; the balance moves when the statement is saved. */
export async function findOrCreateStatementAccount(opts: {
  userId: number;
  item: ParsedAccountCandidate;
  existingAccounts: AccountRow[];
  pdfPassword?: string | null;
}): Promise<{ account: AccountRow; created: boolean }> {
  const trimmedPdfPassword = opts.pdfPassword?.trim() || null;
  const encryptedPdfPassword = trimmedPdfPassword
    ? encryptSecret(trimmedPdfPassword)
    : null;
  const institution = opts.item.institution.toUpperCase();
  const match = findMatchingStatementAccount(opts.item, opts.existingAccounts);

  if (match) {
    const latestEnd = (await latestStatementEnds([match.id])).get(match.id);
    const shouldUpdateBalance = isNewerStatement(
      opts.item.periodEnd,
      latestEnd,
    );
    const [updated] = await db
      .update(accountTable)
      .set({
        ...(shouldUpdateBalance
          ? {
              creditLimit: opts.item.creditLimit ?? match.creditLimit,
            }
          : {}),
        productName: match.productName ?? opts.item.productName,
        ifsc: opts.item.ifsc ?? match.ifsc,
        ...(encryptedPdfPassword ? { pdfPassword: encryptedPdfPassword } : {}),
        lastSyncedAt: new Date(),
      })
      .where(
        and(
          eq(accountTable.id, match.id),
          eq(accountTable.userId, opts.userId),
        ),
      )
      .returning();
    Object.assign(match, updated);
    return { account: updated, created: false };
  }

  const [created] = await db
    .insert(accountTable)
    .values({
      userId: opts.userId,
      type: opts.item.type === "credit" ? "credit" : "savings",
      institution,
      accountNo: opts.item.accountNo,
      ifsc: opts.item.ifsc ?? null,
      balance: opts.item.balance ?? 0,
      creditLimit: opts.item.creditLimit ?? null,
      productName: opts.item.productName ?? null,
      pdfPassword: encryptedPdfPassword,
      lastSyncedAt: new Date(),
    })
    .returning();
  opts.existingAccounts.push(created);
  return { account: created, created: true };
}

/** Saves statement metadata, uploads PDF bytes to R2 (when configured), and imports transactions. */
export async function persistStatementRecordAndPdf(opts: {
  userId: number;
  accountId: number;
  parsed: ParsedAccountCandidate;
  source: "email" | "upload";
  gmailConnectionId?: number | null;
  gmailMessageId?: string | null;
  filename?: string | null;
  pdfBytes?: Uint8Array | null;
  stagedStorageKey?: string | null;
  sha256?: string | null;
}): Promise<{ savedPdf: boolean; importedTxns: number; backfilled: boolean }> {
  const sha256 =
    opts.sha256 ?? (opts.pdfBytes ? sha256Hex(opts.pdfBytes) : null);

  const [existingByMsg] = opts.gmailMessageId
    ? await db
        .select()
        .from(accountStatementTable)
        .where(
          and(
            eq(accountStatementTable.accountId, opts.accountId),
            eq(accountStatementTable.gmailMessageId, opts.gmailMessageId),
          ),
        )
    : [];

  const [existingBySha] =
    !existingByMsg && sha256
      ? await db
          .select()
          .from(accountStatementTable)
          .where(
            and(
              eq(accountStatementTable.accountId, opts.accountId),
              eq(accountStatementTable.sha256, sha256),
            ),
          )
      : [];

  const existing = existingByMsg ?? existingBySha ?? null;
  let storageKey = existing?.storageKey ?? null;
  let savedPdf = false;
  let backfilled = false;

  const hasPdf = opts.stagedStorageKey || (opts.pdfBytes && isR2Configured());
  if (!storageKey && hasPdf) {
    storageKey = buildStatementStorageKey({
      userId: opts.userId,
      accountId: opts.accountId,
      periodEnd: opts.parsed.periodEnd,
      uniquePart:
        opts.gmailMessageId || sha256?.slice(0, 12) || String(Date.now()),
    });
    // Temporary uploads get deleted, so a confirmed one is copied out.
    if (opts.stagedStorageKey)
      await copyPdfObject(opts.stagedStorageKey, storageKey);
    else await putPdfObject(storageKey, opts.pdfBytes!);
    savedPdf = true;
    if (existing) backfilled = true;
  }

  // Only a statement not seen before that ends later than every saved one replaces the balance.
  const previousEnd = (await latestStatementEnds([opts.accountId])).get(
    opts.accountId,
  );
  const isNewLatest =
    !existing &&
    !!opts.parsed.periodEnd &&
    (!previousEnd || opts.parsed.periodEnd > previousEnd);

  let importedTxns = 0;
  // One transaction: a half-saved statement would be skipped by the next sync.
  await db.transaction(async (tx) => {
    if (existing) {
      if (
        (storageKey && !existing.storageKey) ||
        (sha256 && !existing.sha256)
      ) {
        await tx
          .update(accountStatementTable)
          .set({
            storageKey: existing.storageKey ?? storageKey,
            sha256:
              existing.sha256 ?? (existingBySha ? existing.sha256 : sha256),
            filename: existing.filename ?? opts.filename ?? null,
          })
          .where(eq(accountStatementTable.id, existing.id));
      }
    } else {
      await tx.insert(accountStatementTable).values({
        userId: opts.userId,
        accountId: opts.accountId,
        periodEnd: opts.parsed.periodEnd ?? null,
        periodStart: opts.parsed.periodStart ?? null,
        dueDate: opts.parsed.dueDate ?? null,
        minimumAmountDue: opts.parsed.minimumDue ?? null,
        statementBalance:
          opts.parsed.balance ?? (opts.parsed.type === "credit" ? 0 : null),
        source: opts.source,
        gmailConnectionId: opts.gmailConnectionId ?? null,
        gmailMessageId: opts.gmailMessageId ?? null,
        filename: opts.filename ?? null,
        storageKey,
        sha256,
      });
    }

    const txnPrefix =
      opts.gmailMessageId ?? (sha256 ? `upload:${sha256}` : null);
    if (opts.parsed.transactions?.length && txnPrefix) {
      const transactionDates = opts.parsed.transactions
        .map((txn) => indiaDate(new Date(txn.date)))
        .sort();
      const minDate = transactionDates[0];
      const maxDate = transactionDates[transactionDates.length - 1];
      const alerts = await tx
        .select({
          id: transactionTable.id,
          amount: transactionTable.amount,
          createdAt: transactionTable.createdAt,
          merchant: transactionTable.merchant,
        })
        .from(transactionTable)
        .where(
          and(
            eq(transactionTable.accountId, opts.accountId),
            like(transactionTable.gmailMessageId, "alert:%"),
            gte(transactionTable.createdAt, indiaDayStart(minDate)),
            lte(
              transactionTable.createdAt,
              new Date(indiaDayStart(maxDate).getTime() + 86_400_000 - 1),
            ),
          ),
        );
      const rows: (typeof transactionTable.$inferInsert)[] = [];
      const alertUpdates: Promise<unknown>[] = [];
      for (const [idx, t] of opts.parsed.transactions.entries()) {
        const alertIndex = alerts.findIndex(
          (alert) =>
            indiaDate(alert.createdAt) === indiaDate(new Date(t.date)) &&
            Math.round(alert.amount * 100) === Math.round(t.amount * 100) &&
            // An alert with no counterparty matches on day and amount alone.
            (!alert.merchant || sameMerchant(alert.merchant, t.merchant)),
        );
        if (alertIndex >= 0) {
          const [alert] = alerts.splice(alertIndex, 1);
          alertUpdates.push(
            tx
              .update(transactionTable)
              .set({
                amount: t.amount,
                createdAt: new Date(t.date),
                merchant: t.merchant,
              })
              .where(eq(transactionTable.id, alert.id)),
          );
          continue;
        }
        rows.push({
          amount: t.amount,
          accountId: opts.accountId,
          userId: opts.userId,
          createdAt: new Date(t.date),
          merchant: t.merchant,
          tag: t.tag ?? null,
          excludeFromCashflow: Boolean(t.excludeFromCashflow),
          source: opts.source,
          gmailConnectionId: opts.gmailConnectionId ?? null,
          gmailMessageId: `${txnPrefix}:${idx}`,
        });
      }
      await Promise.all(alertUpdates);
      if (rows.length) {
        const inserted = await tx
          .insert(transactionTable)
          .values(rows)
          .onConflictDoNothing({
            target: [transactionTable.userId, transactionTable.gmailMessageId],
          })
          .returning();
        importedTxns = inserted.length;
        if (!isNewLatest) await moveBalance(tx, inserted, 1);
      }
    }

    if (isNewLatest) await resetToStatement(tx, opts.accountId);
  });

  // Only after the save, so a failed confirm can be retried. The cron catches a failed delete.
  if (opts.stagedStorageKey) {
    await deletePdfObjects([opts.stagedStorageKey]).catch((e) =>
      console.error("Error deleting temporary upload:", e),
    );
  }

  return { savedPdf, importedTxns, backfilled };
}

/** Syncs recent bank & credit card statement PDFs from Gmail to R2 and Postgres. */
export async function syncStatementsForConnection(opts: {
  connection: typeof gmailConnectionTable.$inferSelect;
  user: Pick<typeof userTable.$inferSelect, "id" | "name" | "dob" | "phone">;
  origin: string;
  query?: string;
  maxEmails?: number;
}): Promise<{
  scanned: number;
  saved: number;
  backfilled: number;
  importedTxns: number;
  locked: number;
  unmatched: number;
  errors: string[];
}> {
  const existingAccounts = await db
    .select()
    .from(accountTable)
    .where(
      and(
        eq(accountTable.userId, opts.user.id),
        inArray(accountTable.type, ["savings", "credit"]),
      ),
    );
  if (!existingAccounts.length) {
    return {
      scanned: 0,
      saved: 0,
      backfilled: 0,
      importedTxns: 0,
      locked: 0,
      unmatched: 0,
      errors: [],
    };
  }
  const query = statementQuery(
    existingAccounts,
    opts.query ?? DEFAULT_STATEMENT_QUERY,
  );
  if (!query) {
    return {
      scanned: 0,
      saved: 0,
      backfilled: 0,
      importedTxns: 0,
      locked: 0,
      unmatched: 0,
      errors: [],
    };
  }
  let accessToken = "";
  const emails = await withGmailToken(opts.connection, opts.origin, (token) => {
    accessToken = token;
    return searchGmailMessages(token, query, opts.maxEmails ?? 15);
  });
  if (emails.length === 0) {
    return {
      scanned: 0,
      saved: 0,
      backfilled: 0,
      importedTxns: 0,
      locked: 0,
      unmatched: 0,
      errors: [],
    };
  }

  const existingCycles = await db
    .select({
      gmailMessageId: accountStatementTable.gmailMessageId,
      storageKey: accountStatementTable.storageKey,
    })
    .from(accountStatementTable)
    .where(
      and(
        eq(accountStatementTable.userId, opts.user.id),
        inArray(
          accountStatementTable.gmailMessageId,
          emails.map((e) => e.id),
        ),
      ),
    );

  const r2Enabled = isR2Configured();
  const doneIds = new Set(
    existingCycles
      .filter((c) => c.gmailMessageId && (!r2Enabled || Boolean(c.storageKey)))
      .map((c) => c.gmailMessageId as string),
  );

  let saved = 0;
  let backfilled = 0;
  let importedTxns = 0;
  let locked = 0;
  let unmatched = 0;
  const errors: string[] = [];

  const pending = emails.filter((e) => !doneIds.has(e.id));
  for (const email of pending) {
    try {
      const { filename, bytes } = await fetchPdfAttachment(
        accessToken,
        email.id,
      );
      const institution = inferInstitution(email.from);
      const accountType = inferAccountTypeFromHeader(
        `${email.from} ${email.subject} ${filename}`,
      );
      const passwords = getCandidatePdfPasswords({
        name: opts.user.name,
        dob: opts.user.dob,
        phone: opts.user.phone,
        institution,
        accountType,
        customPasswords: getSavedAccountPdfPasswords(
          existingAccounts,
          institution,
          accountType,
        ),
      });
      const { text, matchedPassword } = await extractPdfText(bytes, passwords);
      const parsed = parseStatementPdf({
        text,
        from: email.from,
        subject: email.subject,
        filename,
      });
      if (!parsed) {
        console.warn(
          `Statement email ${email.id} not recognised, from ${email.from}`,
        );
        continue;
      }
      if (!findMatchingStatementAccount(parsed, existingAccounts)) {
        unmatched++;
        continue;
      }

      const { account } = await findOrCreateStatementAccount({
        userId: opts.user.id,
        item: parsed,
        existingAccounts,
      });
      const { bytes: cleanBytes } = r2Enabled
        ? await decryptPdfBytes(bytes, matchedPassword)
        : { bytes };
      const res = await persistStatementRecordAndPdf({
        userId: opts.user.id,
        accountId: account.id,
        parsed,
        source: "email",
        gmailConnectionId: opts.connection.id,
        gmailMessageId: email.id,
        filename,
        pdfBytes: cleanBytes,
        sha256: sha256Hex(bytes),
      });
      if (res.backfilled) backfilled++;
      else if (
        res.savedPdf ||
        !existingCycles.some((c) => c.gmailMessageId === email.id)
      )
        saved++;
      importedTxns += res.importedTxns;
    } catch (err) {
      if (err instanceof Error && err.message === "PDF_PASSWORD_FAILED") {
        locked++;
      } else {
        // Reaches the logs, so no subject either.
        errors.push(`Statement email ${email.id}: ${describeError(err)}`);
      }
    }
  }

  return {
    scanned: emails.length,
    saved,
    backfilled,
    importedTxns,
    locked,
    unmatched,
    errors,
  };
}

function alertCycleStart(
  lastStatementEnd: string | undefined,
  today: string,
): string {
  return lastStatementEnd
    ? addDays(lastStatementEnd, 1)
    : `${today.slice(0, 7)}-01`;
}

/** Imports recent bank transaction alert emails as transactions (since each account's last statement). */
export async function syncTxAlertsForConnection(opts: {
  connection: typeof gmailConnectionTable.$inferSelect;
  userId: number;
  origin: string;
}): Promise<{
  insertedCount: number;
  unmatched: number;
  failedToLoad: number;
}> {
  const existingAccounts = await db
    .select()
    .from(accountTable)
    .where(eq(accountTable.userId, opts.userId));
  const today = indiaDate(new Date());
  const activeAccounts = existingAccounts.filter(
    (account) => account.status === "active" && account.type !== "cash",
  );
  if (!activeAccounts.length)
    return { insertedCount: 0, unmatched: 0, failedToLoad: 0 };
  const senders = senderAddresses(activeAccounts, "txAlert");
  if (!senders.length)
    return { insertedCount: 0, unmatched: 0, failedToLoad: 0 };
  const statementEnds = await latestStatementEnds(
    activeAccounts.map((a) => a.id),
  );
  const cycleStarts = activeAccounts.map((a) =>
    alertCycleStart(statementEnds.get(a.id), today),
  );
  const firstSearchDate = cycleStarts.length
    ? addDays(cycleStarts.sort()[0], -1).replaceAll("-", "/")
    : `${today.slice(0, 4)}/${today.slice(5, 7)}/01`;
  const { alerts, failedToLoad } = await withGmailToken(
    opts.connection,
    opts.origin,
    (token) =>
      fetchTxAlertEmails(
        token,
        `from:(${senders.join(" OR ")}) after:${firstSearchDate} -filename:pdf`,
      ),
  );

  let unmatched = 0;
  const pending: {
    alert: (typeof alerts)[number]["alert"];
    account: (typeof activeAccounts)[number];
    row: typeof transactionTable.$inferInsert;
  }[] = [];

  for (const { messageId, alert } of alerts.sort(
    (a, b) => a.receivedAt.getTime() - b.receivedAt.getTime(),
  )) {
    const transactionDate = indiaDate(alert.date);
    const account = activeAccounts.find(
      (a) =>
        a.type === alert.accountType &&
        a.institution === alert.institution &&
        a.accountNo.slice(-4) === alert.last4,
    );

    if (!account) {
      unmatched++;
      continue;
    }
    if (
      transactionDate < alertCycleStart(statementEnds.get(account.id), today) ||
      transactionDate > today
    )
      continue;
    pending.push({
      alert,
      account,
      row: {
        userId: opts.userId,
        accountId: account.id,
        amount: alert.amount,
        createdAt: alert.date,
        merchant: alert.merchant,
        tag: alert.tag,
        excludeFromCashflow: alert.excludeFromCashflow,
        source: "email",
        gmailConnectionId: opts.connection.id,
        gmailMessageId: `alert:${messageId}`,
      },
    });
  }

  // One batched insert instead of a round-trip per alert; ON CONFLICT still skips alerts imported before.
  const insertedCount = await db.transaction(async (tx) => {
    if (!pending.length) return 0;
    const inserted = await tx
      .insert(transactionTable)
      .values(pending.map((p) => p.row))
      .onConflictDoNothing({
        target: [transactionTable.userId, transactionTable.gmailMessageId],
      })
      .returning();
    await moveBalance(tx, inserted, 1);
    const insertedKeys = new Set(inserted.map((r) => r.gmailMessageId));
    for (const id of new Set(inserted.map((r) => r.accountId))) {
      await tx
        .update(accountTable)
        .set({ lastSyncedAt: new Date() })
        .where(eq(accountTable.id, id));
      // The bank's own figure beats the calculated one; alerts are in time order, so the latest wins.
      // Savings only: never do this for cards, their "available limit" is often shared across cards.
      const reported = pending.findLast(
        (p) =>
          p.account.id === id &&
          insertedKeys.has(p.row.gmailMessageId!) &&
          p.alert.availableBalance !== null,
      )?.alert.availableBalance;
      if (reported != null)
        await tx
          .update(accountTable)
          .set({ balance: reported })
          .where(eq(accountTable.id, id));
    }
    return inserted.length;
  });

  await db
    .update(gmailConnectionTable)
    .set({ lastSyncedAt: new Date() })
    .where(eq(gmailConnectionTable.id, opts.connection.id));

  return { insertedCount, unmatched, failedToLoad };
}

/** One Gmail sync for a connection (statements, then alerts); the Sync button and the nightly cron both use this. */
export async function syncConnection(opts: {
  connection: typeof gmailConnectionTable.$inferSelect;
  user: Pick<typeof userTable.$inferSelect, "id" | "name" | "dob" | "phone">;
  origin: string;
}) {
  const settle = <T>(p: Promise<T>) => Promise.allSettled([p]).then(([r]) => r);
  // Sequential on purpose: statement import can create accounts and fix alert rows the alert sync then reads.
  const statements = await settle(
    syncStatementsForConnection({ ...opts, maxEmails: 15 }),
  );
  const alerts = await settle(
    syncTxAlertsForConnection({
      connection: opts.connection,
      userId: opts.user.id,
      origin: opts.origin,
    }),
  );
  return { statements, alerts };
}
