import { fail } from "@sveltejs/kit";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { addDays, isValidIsoDate } from "#lib/dates.ts";
import {
  ALL_STATEMENTS_QUERY,
  getInstitution,
  inferInstitution,
} from "#lib/institutions.ts";
import { loadAccounts } from "#lib/server/accounts.ts";
import { decryptSecret, encryptSecret } from "#lib/server/crypto.ts";
import { db } from "#lib/server/db.ts";
import {
  extractPdfText,
  fetchPdfAttachment,
  getValidAccessToken,
  searchGmailMessages,
  withGmailToken,
} from "#lib/server/gmail.ts";
import { decryptPdfBytes } from "#lib/server/pdfDecrypt.ts";
import {
  getCandidatePdfPasswords,
  getPdfPasswordHint,
  getSavedAccountPdfPasswords,
  inferAccountTypeFromHeader,
} from "#lib/server/pdfPasswords.ts";
import {
  buildStatementStorageKey,
  deletePdfObject,
  isR2Configured,
  putPdfObject,
  sha256Hex,
} from "#lib/server/r2.ts";
import {
  accountStatementTable,
  accountTable,
  gmailConnectionTable,
  transactionTable,
  userTable,
} from "#lib/server/schema.ts";
import { syncStatementPaid } from "#lib/server/statementPaid.ts";
import {
  type ParsedAccountCandidate,
  parseStatementPdf,
} from "#lib/server/statementParser.ts";
import {
  findOrCreateStatementAccount,
  persistStatementRecordAndPdf,
  syncConnection,
} from "#lib/server/statementSync.ts";

type DiscoveredStatementFields = {
  gmailMessageId?: string;
  gmailConnectionId?: number;
  filename?: string;
  stagedStorageKey?: string | null;
  sha256?: string | null;
};

type DiscoveredCandidate = ParsedAccountCandidate &
  DiscoveredStatementFields & {
    alreadyAdded: boolean;
    usedCustomPassword?: boolean;
    extraStatements?: (ParsedAccountCandidate & DiscoveredStatementFields)[];
  };

async function findGmailConnection(userId: number, connectionId: number) {
  const [connection] = connectionId
    ? await db
        .select()
        .from(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.id, connectionId),
            eq(gmailConnectionTable.userId, userId),
          ),
        )
    : await db
        .select()
        .from(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.userId, userId),
            eq(gmailConnectionTable.status, "active"),
          ),
        );
  return connection ?? null;
}

async function resolveUnlockProfile(
  formData: FormData,
  user: { id: number; dob?: string | null; phone?: string | null },
): Promise<{ dob: string | null; phone: string | null }> {
  const dobInput = formData.get("dob")?.toString().trim() || null;
  const phoneInput = formData.get("phone")?.toString().trim() || null;

  const patch: Partial<typeof userTable.$inferInsert> = {};
  let dob = user.dob ?? null;
  if (dobInput && isValidIsoDate(dobInput) && dobInput !== dob) {
    patch.dob = dobInput;
    dob = dobInput;
  }
  let phone = user.phone ?? null;
  if (phoneInput && /^\d{10}$/.test(phoneInput) && phoneInput !== phone) {
    patch.phone = phoneInput;
    phone = phoneInput;
  }
  if (Object.keys(patch).length > 0) {
    await db.update(userTable).set(patch).where(eq(userTable.id, user.id));
  }
  return { dob, phone };
}

export const load = async ({ locals }) => {
  const userId = locals.user?.id;
  if (!userId)
    return {
      accounts: [],
      gmailConnections: [],
      accountTransactions: [],
      cardCycles: [],
      unbilled: {} as Record<number, number>,
      hasAccounts: false,
    };

  // Rank each account's transactions newest first in one pass, so the page can keep just the latest few.
  const ranked = db
    .select({
      id: transactionTable.id,
      accountId: transactionTable.accountId,
      amount: transactionTable.amount,
      createdAt: transactionTable.createdAt,
      merchant: transactionTable.merchant,
      notes: transactionTable.notes,
      tag: transactionTable.tag,
      excludeFromCashflow: transactionTable.excludeFromCashflow,
      linkedStatementId: transactionTable.linkedStatementId,
      rank: sql<number>`row_number() over (partition by ${transactionTable.accountId} order by ${transactionTable.createdAt} desc)`.as(
        "rank",
      ),
    })
    .from(transactionTable)
    .where(eq(transactionTable.userId, userId))
    .as("ranked");

  const latestEnd = db
    .select({
      accountId: accountStatementTable.accountId,
      end: sql<string | null>`max(${accountStatementTable.periodEnd})`.as(
        "end",
      ),
    })
    .from(accountStatementTable)
    .where(eq(accountStatementTable.userId, userId))
    .groupBy(accountStatementTable.accountId)
    .as("latest_end");

  // One parallel batch: statements filter on accounts through a subquery instead of waiting for the account ids first.
  const [
    accounts,
    gmailConnections,
    hasStatementAccounts,
    accountTransactions,
    cardCycles,
    unbilledRows,
  ] = await Promise.all([
    loadAccounts(userId),
    db
      .select({
        id: gmailConnectionTable.id,
        email: gmailConnectionTable.email,
        status: gmailConnectionTable.status,
        lastSyncedAt: gmailConnectionTable.lastSyncedAt,
      })
      .from(gmailConnectionTable)
      .where(eq(gmailConnectionTable.userId, userId)),
    db
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(
        and(
          eq(accountTable.userId, userId),
          inArray(accountTable.type, ["savings", "credit"]),
        ),
      )
      .limit(1),
    // Not the whole history: the latest 5 per account (the list), 'Credit Bill' and linked rows
    // (payment matching).
    db
      .select({
        id: ranked.id,
        accountId: ranked.accountId,
        amount: ranked.amount,
        createdAt: ranked.createdAt,
        merchant: ranked.merchant,
        notes: ranked.notes,
        tag: ranked.tag,
        excludeFromCashflow: ranked.excludeFromCashflow,
        linkedStatementId: ranked.linkedStatementId,
      })
      .from(ranked)
      .where(
        or(
          lte(ranked.rank, 5),
          eq(ranked.tag, "Credit Bill"),
          isNotNull(ranked.linkedStatementId),
        ),
      )
      .orderBy(desc(ranked.createdAt)),
    db
      .select()
      .from(accountStatementTable)
      .where(
        and(
          eq(accountStatementTable.userId, userId),
          inArray(
            accountStatementTable.accountId,
            db
              .select({ id: accountTable.id })
              .from(accountTable)
              .where(
                and(
                  eq(accountTable.userId, userId),
                  inArray(accountTable.type, ["savings", "credit"]),
                ),
              ),
          ),
        ),
      )
      .orderBy(
        desc(accountStatementTable.periodEnd),
        desc(accountStatementTable.id),
      ),
    // Spend since each account's latest statement ended; 'Credit Bill' rows are payments, which the cycle's paid state already covers.
    db
      .select({
        accountId: transactionTable.accountId,
        spent: sql<number>`coalesce(sum(-${transactionTable.amount}), 0)::float`,
      })
      .from(transactionTable)
      .leftJoin(latestEnd, eq(latestEnd.accountId, transactionTable.accountId))
      .where(
        and(
          eq(transactionTable.userId, userId),
          sql`${transactionTable.tag} is distinct from 'Credit Bill'`,
          or(
            isNull(latestEnd.end),
            gte(
              transactionTable.createdAt,
              sql`((${latestEnd.end}::date + 1)::timestamp at time zone 'Asia/Kolkata')`,
            ),
          ),
        ),
      )
      .groupBy(transactionTable.accountId),
  ]);

  // shortcut: assumes no missing statements in between, so a gap widens the range; parse it from the PDF if that matters.
  const prevEnd = new Map<number, string>();
  for (const c of [...cardCycles].reverse()) {
    const prev = prevEnd.get(c.accountId);
    if (!c.periodStart && c.periodEnd && prev && prev < c.periodEnd)
      c.periodStart = addDays(prev, 1);
    if (c.periodEnd) prevEnd.set(c.accountId, c.periodEnd);
  }

  return {
    accounts,
    gmailConnections,
    accountTransactions,
    cardCycles,
    unbilled: Object.fromEntries(
      unbilledRows.map((r) => [r.accountId, r.spent]),
    ) as Record<number, number>,
    hasAccounts: hasStatementAccounts.length > 0,
  };
};

export const actions = {
  delete: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const id = Number(formData.get("id"));
    if (!id) return fail(400, { message: "Account id is required." });

    try {
      const storedRows = isR2Configured()
        ? await db
            .select({ storageKey: accountStatementTable.storageKey })
            .from(accountStatementTable)
            .where(
              and(
                eq(accountStatementTable.accountId, id),
                eq(accountStatementTable.userId, userId),
              ),
            )
        : [];

      await db
        .delete(accountTable)
        .where(and(eq(accountTable.id, id), eq(accountTable.userId, userId)));

      if (storedRows.length > 0) {
        await Promise.allSettled(
          storedRows
            .map((r) => r.storageKey)
            .filter((k): k is string => Boolean(k))
            .map((k) => deletePdfObject(k)),
        );
      }
      return { message: "Account deleted successfully" };
    } catch (e) {
      return fail(500, { message: `Error deleting Account: ${e}` });
    }
  },

  addCash: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const name = formData.get("name")?.toString().trim() || "Cash on Hand";
    const balance = Number(formData.get("balance") ?? 0) || 0;
    const accountNo =
      formData.get("accountNo")?.toString().trim() ||
      name.slice(0, 4).toUpperCase();

    await db.insert(accountTable).values({
      userId,
      type: "cash",
      institution: "CASH",
      productName: name,
      accountNo,
      balance,
      includeInNetWorth: true,
    });

    return { message: `${name} added.` };
  },

  updateAccountMeta: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const id = Number(formData.get("id"));
    if (!id) return fail(400, { message: "Account id is required." });

    const patch: Partial<typeof accountTable.$inferInsert> = {};
    if (formData.has("productName")) {
      patch.productName =
        formData.get("productName")?.toString().trim() || null;
    }
    if (formData.has("swift")) {
      patch.swift = formData.get("swift")?.toString().trim() || null;
    }
    if (formData.has("balance")) {
      const bal = Number(formData.get("balance"));
      if (!Number.isNaN(bal)) patch.balance = bal;
    }
    if (formData.has("includeInNetWorth")) {
      patch.includeInNetWorth = formData.get("includeInNetWorth") === "true";
    }
    if (formData.has("status")) {
      patch.status = formData.get("status") === "closed" ? "closed" : "active";
    }
    if (formData.get("clearPdfPassword") === "true") {
      patch.pdfPassword = null;
    } else {
      const pdfPwd = formData.get("pdfPassword")?.toString().trim();
      if (pdfPwd) patch.pdfPassword = encryptSecret(pdfPwd);
    }

    if (Object.keys(patch).length === 0) return { message: "No changes." };

    await db
      .update(accountTable)
      .set(patch)
      .where(and(eq(accountTable.id, id), eq(accountTable.userId, userId)));

    return { message: "Account updated." };
  },

  toggleCyclePaid: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const cycleId = Number(formData.get("cycleId"));
    const paid = formData.get("paid") === "true";
    if (!cycleId) return fail(400, { message: "Cycle id is required." });

    const [cycle] = await db
      .select()
      .from(accountStatementTable)
      .where(
        and(
          eq(accountStatementTable.id, cycleId),
          eq(accountStatementTable.userId, userId),
        ),
      );
    if (!cycle) return fail(404, { message: "Cycle not found." });

    await db
      .update(accountStatementTable)
      .set({
        paid,
        amountPaid: paid ? cycle.totalAmountDue : 0,
      })
      .where(
        and(
          eq(accountStatementTable.id, cycleId),
          eq(accountStatementTable.userId, userId),
        ),
      );

    return {
      message: paid ? "Marked cycle as paid." : "Marked cycle as unpaid.",
    };
  },

  linkStatementPayment: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const cycleId = Number(formData.get("cycleId"));
    const transactionId = Number(formData.get("transactionId"));
    const link = formData.get("link") === "true";
    if (!cycleId || !transactionId)
      return fail(400, { message: "Cycle and transaction required." });

    const [cycle] = await db
      .select({ id: accountStatementTable.id })
      .from(accountStatementTable)
      .where(
        and(
          eq(accountStatementTable.id, cycleId),
          eq(accountStatementTable.userId, userId),
        ),
      );
    if (!cycle) return fail(404, { message: "Cycle not found." });

    // Only a debit from a savings account, tagged 'Credit Bill', can pay a card cycle.
    if (link) {
      const [payment] = await db
        .select({ id: transactionTable.id })
        .from(transactionTable)
        .innerJoin(
          accountTable,
          eq(accountTable.id, transactionTable.accountId),
        )
        .where(
          and(
            eq(transactionTable.id, transactionId),
            eq(transactionTable.userId, userId),
            eq(transactionTable.tag, "Credit Bill"),
            lt(transactionTable.amount, 0),
            eq(accountTable.type, "savings"),
          ),
        );
      if (!payment)
        return fail(400, {
          message:
            "Only a Credit Bill debit from a savings account can be linked.",
        });
    }

    const [txn] = await db
      .update(transactionTable)
      .set(
        link
          ? { linkedStatementId: cycleId, excludeFromCashflow: true }
          : { linkedStatementId: null },
      )
      .where(
        and(
          eq(transactionTable.id, transactionId),
          eq(transactionTable.userId, userId),
          // Never steal a payment linked to another statement or unlink one from it.
          link
            ? or(
                isNull(transactionTable.linkedStatementId),
                eq(transactionTable.linkedStatementId, cycleId),
              )
            : eq(transactionTable.linkedStatementId, cycleId),
        ),
      )
      .returning({ id: transactionTable.id });
    if (!txn) {
      return fail(409, {
        message:
          "Transaction not found or already linked to another statement.",
      });
    }

    await syncStatementPaid([cycleId]);
    return { message: link ? "Payment linked." : "Payment unlinked." };
  },

  disconnectGmail: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const connectionId = Number(formData.get("connectionId"));
    if (!connectionId)
      return fail(400, { message: "Gmail connection ID is required." });

    try {
      await db
        .delete(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.id, connectionId),
            eq(gmailConnectionTable.userId, userId),
          ),
        );
      return { message: "Gmail disconnected" };
    } catch (e) {
      return fail(500, { message: `Error disconnecting Gmail: ${e}` });
    }
  },

  sync: async ({ request, locals, url }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });
    const [addedAccount] = await db
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(
        and(
          eq(accountTable.userId, userId),
          inArray(accountTable.type, ["savings", "credit"]),
        ),
      )
      .limit(1);
    if (!addedAccount) return { message: "Please add an account first." };

    const formData = await request.formData();
    const connection = await findGmailConnection(
      userId,
      Number(formData.get("connectionId")),
    );
    if (!connection)
      return fail(404, { message: "No active Gmail connection found." });

    const { statements, alerts } = await syncConnection({
      connection,
      user: {
        id: userId,
        name: locals.user?.name ?? null,
        dob: locals.user?.dob ?? null,
        phone: locals.user?.phone ?? null,
      },
      origin: url.origin,
    });
    const stmtsRes =
      statements.status === "fulfilled" ? statements.value : null;
    const stmtsErr =
      statements.status === "rejected" ? statements.reason : null;
    const alertsRes = alerts.status === "fulfilled" ? alerts.value : null;
    const alertsErr = alerts.status === "rejected" ? alerts.reason : null;

    if (stmtsErr && alertsErr) {
      return fail(500, {
        message: `Sync failed: ${alertsErr}; ${stmtsErr}`,
      });
    }

    const parts: string[] = [];
    if (alertsRes) {
      parts.push(`${alertsRes.insertedCount} alert txn(s)`);
      if (alertsRes.unmatched)
        parts.push(
          `${alertsRes.unmatched} alerts skipped for unadded accounts`,
        );
    } else if (alertsErr) {
      parts.push(`alerts failed (${alertsErr})`);
    }

    if (stmtsRes) {
      parts.push(`${stmtsRes.saved} statement PDF(s)`);
      if (stmtsRes.backfilled) parts.push(`${stmtsRes.backfilled} backfilled`);
      if (stmtsRes.importedTxns)
        parts.push(`${stmtsRes.importedTxns} statement txn(s)`);
      if (stmtsRes.locked) parts.push(`${stmtsRes.locked} password-locked`);
      if (stmtsRes.unmatched)
        parts.push(
          `${stmtsRes.unmatched} statements skipped for unadded accounts`,
        );
    } else if (stmtsErr) {
      parts.push(`statements failed (${stmtsErr})`);
    }

    return { message: `Synced: ${parts.join(", ")}.` };
  },

  uploadPdf: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const file = formData.get("pdf");
    const customPassword = formData.get("customPassword")?.toString() || null;

    if (!(file instanceof File) || file.size === 0) {
      return fail(400, { message: "Please select a PDF file." });
    }

    const { dob: effectiveDob, phone: effectivePhone } =
      await resolveUnlockProfile(formData, {
        id: userId,
        dob: locals.user?.dob,
        phone: locals.user?.phone,
      });

    try {
      const existingAccounts = await db
        .select()
        .from(accountTable)
        .where(eq(accountTable.userId, userId));
      const accountType = inferAccountTypeFromHeader(file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const passwords = getCandidatePdfPasswords({
        name: locals.user?.name,
        dob: effectiveDob,
        phone: effectivePhone,
        accountType,
        customPassword,
        customPasswords: getSavedAccountPdfPasswords(
          existingAccounts,
          null,
          accountType,
        ),
      });
      const { text, matchedPassword } = await extractPdfText(bytes, passwords);
      const parsed = parseStatementPdf({
        text,
        subject: file.name,
        filename: file.name,
      });

      if (!parsed) {
        return fail(400, {
          message: `Unsupported statement format in ${file.name}.`,
        });
      }

      const sha256 = sha256Hex(bytes);
      let uploadBytes: Uint8Array = bytes;
      let stagedStorageKey: string | null = null;
      if (isR2Configured()) {
        ({ bytes: uploadBytes } = await decryptPdfBytes(
          bytes,
          matchedPassword,
        ));
        stagedStorageKey = buildStatementStorageKey({
          userId,
          accountId: "uploads",
          periodEnd: parsed.periodEnd,
          uniquePart: sha256.slice(0, 16),
        });
        await putPdfObject(stagedStorageKey, uploadBytes);
      }

      const alreadyAdded = existingAccounts.some(
        (a) =>
          a.type === parsed.type &&
          a.institution === parsed.institution &&
          a.accountNo.slice(-4) === parsed.accountNo.slice(-4),
      );

      return {
        discovery: {
          connectionId: 0,
          connectionEmail: `Upload: ${file.name}`,
          query: file.name,
          emailCount: 1,
          needsDobOrPassword: false,
          accounts: [
            {
              ...parsed,
              alreadyAdded,
              usedCustomPassword: Boolean(
                customPassword?.trim() &&
                matchedPassword === customPassword.trim(),
              ),
              filename: file.name,
              stagedStorageKey,
              sha256,
            },
          ] as DiscoveredCandidate[],
          lockedSubjects: [] as string[],
          lockedItems: [] as {
            id: string;
            subject: string;
            institution: string | null;
          }[],
          errors: [] as string[],
        },
      };
    } catch (e) {
      if (e instanceof Error && e.message === "PDF_PASSWORD_FAILED") {
        return fail(400, {
          message:
            "Could not unlock PDF. Check your Profile DOB / mobile or enter the PDF password.",
        });
      }
      return fail(500, { message: `Error parsing PDF: ${e}` });
    }
  },

  discoverAccounts: async ({ request, locals, url }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const query =
      formData.get("query")?.toString().trim() || ALL_STATEMENTS_QUERY;
    const customPassword = formData.get("customPassword")?.toString() || null;
    let perEmailPasswords: Record<string, string> = {};
    try {
      perEmailPasswords = JSON.parse(
        formData.get("passwords")?.toString() || "{}",
      );
    } catch {
      // ignore malformed map
    }
    const hasPerEmailPasswords = Object.values(perEmailPasswords).some((v) =>
      v?.trim(),
    );

    const connection = await findGmailConnection(
      userId,
      Number(formData.get("connectionId")),
    );

    if (!connection)
      return fail(404, { message: "No active Gmail connection found." });

    const { dob: effectiveDob, phone: effectivePhone } =
      await resolveUnlockProfile(formData, {
        id: userId,
        dob: locals.user?.dob,
        phone: locals.user?.phone,
      });

    try {
      let accessToken = "";
      const [emails, existingAccounts] = await Promise.all([
        withGmailToken(connection, url.origin, (token) => {
          accessToken = token;
          return searchGmailMessages(token, query, 15);
        }),
        db.select().from(accountTable).where(eq(accountTable.userId, userId)),
      ]);

      const hasSavedPasswords = existingAccounts.some((a) =>
        Boolean(a.pdfPassword),
      );
      if (
        !effectiveDob &&
        !customPassword &&
        !hasPerEmailPasswords &&
        !hasSavedPasswords
      ) {
        return {
          discovery: {
            connectionId: connection.id,
            connectionEmail: connection.email,
            query,
            emailCount: emails.length,
            needsDobOrPassword: emails.length > 0,
            accounts: [] as DiscoveredCandidate[],
            lockedSubjects: emails.map((e) => e.subject),
            lockedItems: emails.map((e) => ({
              id: e.id,
              subject: e.subject,
              institution: inferInstitution(e.from),
            })),
            lockedHints: [] as string[],
            errors: [] as string[],
          },
        };
      }

      const discoveredMap = new Map<string, DiscoveredCandidate>();
      const lockedSubjects: string[] = [];
      const lockedItems: {
        id: string;
        subject: string;
        institution: string | null;
      }[] = [];
      const lockedHints = new Set<string>();
      const errors: string[] = [];

      const scanEmail = async (email: (typeof emails)[number]) => {
        try {
          const { filename, bytes } = await fetchPdfAttachment(
            accessToken,
            email.id,
          );
          const institution = inferInstitution(email.from);
          const accountType = inferAccountTypeFromHeader(
            `${email.from} ${email.subject} ${filename}`,
          );
          const emailPassword =
            perEmailPasswords[email.id]?.trim() || customPassword;
          const passwords = getCandidatePdfPasswords({
            name: locals.user?.name,
            dob: effectiveDob,
            phone: effectivePhone,
            institution,
            accountType,
            customPassword: emailPassword,
            customPasswords: getSavedAccountPdfPasswords(
              existingAccounts,
              institution,
              accountType,
            ),
          });
          const { text, matchedPassword } = await extractPdfText(
            bytes,
            passwords,
          );
          const parsed = parseStatementPdf({
            text,
            from: email.from,
            subject: email.subject,
            filename,
          });
          if (!parsed)
            return { error: `Unrecognized format: ${email.subject}` };

          return {
            candidate: {
              ...parsed,
              alreadyAdded: existingAccounts.some(
                (a) =>
                  a.type === parsed.type &&
                  a.institution === parsed.institution &&
                  a.accountNo.slice(-4) === parsed.accountNo.slice(-4),
              ),
              usedCustomPassword: Boolean(
                emailPassword?.trim() &&
                matchedPassword === emailPassword.trim(),
              ),
              gmailMessageId: email.id,
              gmailConnectionId: connection.id,
              filename,
            },
          };
        } catch (err) {
          if (err instanceof Error && err.message === "PDF_PASSWORD_FAILED") {
            const institution = inferInstitution(email.from);
            return {
              locked: email.subject,
              lockedId: email.id,
              lockedInstitution: institution,
              hint: getPdfPasswordHint(
                institution,
                inferAccountTypeFromHeader(`${email.from} ${email.subject}`),
              ),
            };
          } else {
            const msg = err instanceof Error ? err.message : String(err);
            console.error("discoverAccounts error:", email.subject, err);
            return { error: `${email.subject}: ${msg}` };
          }
        }
      };

      // Keep the scan bounded while avoiding a slow serial download/decrypt loop.
      for (let i = 0; i < emails.length; i += 3) {
        const results = await Promise.all(
          emails.slice(i, i + 3).map(scanEmail),
        );
        for (const result of results) {
          if (result.locked) {
            lockedSubjects.push(result.locked);
            lockedItems.push({
              id: result.lockedId,
              subject: result.locked,
              institution: result.lockedInstitution,
            });
          }
          if (result.hint) lockedHints.add(result.hint);
          if (result.error) errors.push(result.error);
          if (!result.candidate) continue;
          const candidate = result.candidate;
          const key = `${candidate.type}:${candidate.institution}:${candidate.accountNo}`;
          const existingCandidate = discoveredMap.get(key);
          if (existingCandidate) {
            existingCandidate.extraStatements ??= [];
            existingCandidate.extraStatements.push(candidate);
            if (candidate.usedCustomPassword)
              existingCandidate.usedCustomPassword = true;
          } else {
            discoveredMap.set(key, { ...candidate, extraStatements: [] });
          }
        }
      }

      return {
        discovery: {
          connectionId: connection.id,
          connectionEmail: connection.email,
          query,
          emailCount: emails.length,
          needsDobOrPassword:
            discoveredMap.size === 0 && lockedSubjects.length > 0,
          accounts: [...discoveredMap.values()],
          lockedSubjects,
          lockedItems,
          lockedHints: [...lockedHints],
          errors,
        },
      };
    } catch (e) {
      return fail(500, { message: `Error discovering accounts: ${e}` });
    }
  },

  confirmAccounts: async ({ request, locals, url }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const raw = formData.get("accounts");
    const customPassword = formData.get("customPassword")?.toString() || null;
    if (typeof raw !== "string") {
      return fail(400, { message: "No accounts selected." });
    }

    let selected: DiscoveredCandidate[];
    try {
      selected = JSON.parse(raw);
    } catch {
      return fail(400, { message: "Invalid accounts payload." });
    }

    if (!Array.isArray(selected) || selected.length !== 1) {
      return fail(400, { message: "Review and add one account at a time." });
    }

    const existing = await db
      .select()
      .from(accountTable)
      .where(eq(accountTable.userId, userId));
    const tokenCache = new Map<number, string>();
    const r2Enabled = isR2Configured();

    let added = 0;
    let importedTxns = 0;
    let savedPdfs = 0;

    for (const item of selected) {
      const accountPdfPassword =
        item.usedCustomPassword && customPassword?.trim()
          ? customPassword.trim()
          : null;
      const { account, created } = await findOrCreateStatementAccount({
        userId,
        item,
        existingAccounts: existing,
        pdfPassword: accountPdfPassword,
      });
      if (created) added++;

      const statements = [item, ...(item.extraStatements ?? [])];
      for (const stmt of statements) {
        // Only trust staged R2 keys created under the authenticated user's upload prefix.
        const stagedStorageKey =
          typeof stmt.stagedStorageKey === "string" &&
          stmt.stagedStorageKey.startsWith(`statements/${userId}/uploads/`) &&
          !stmt.stagedStorageKey.includes("..")
            ? stmt.stagedStorageKey
            : null;
        let pdfBytes: Uint8Array | null = null;
        let rawSha256: string | null = null;
        if (
          r2Enabled &&
          stmt.gmailMessageId &&
          stmt.gmailConnectionId &&
          !stagedStorageKey
        ) {
          const [existingRow] = await db
            .select({ storageKey: accountStatementTable.storageKey })
            .from(accountStatementTable)
            .where(
              and(
                eq(accountStatementTable.accountId, account.id),
                eq(accountStatementTable.gmailMessageId, stmt.gmailMessageId),
              ),
            );
          if (!existingRow?.storageKey) {
            let accessToken = tokenCache.get(stmt.gmailConnectionId);
            if (!accessToken) {
              const [conn] = await db
                .select()
                .from(gmailConnectionTable)
                .where(
                  and(
                    eq(gmailConnectionTable.id, stmt.gmailConnectionId),
                    eq(gmailConnectionTable.userId, userId),
                  ),
                );
              if (conn) {
                accessToken = await getValidAccessToken(conn, url.origin);
                tokenCache.set(conn.id, accessToken);
              }
            }
            if (accessToken) {
              try {
                const att = await fetchPdfAttachment(
                  accessToken,
                  stmt.gmailMessageId,
                );
                rawSha256 = sha256Hex(att.bytes);
                const passwords = getCandidatePdfPasswords({
                  name: locals.user?.name,
                  dob: locals.user?.dob,
                  phone: locals.user?.phone,
                  institution: stmt.institution,
                  accountType: stmt.type,
                  customPassword:
                    decryptSecret(account.pdfPassword) ?? customPassword,
                });
                ({ bytes: pdfBytes } = await decryptPdfBytes(
                  att.bytes,
                  passwords,
                ));
              } catch (err) {
                console.error(
                  "Failed to fetch statement PDF for R2:",
                  stmt.gmailMessageId,
                  err,
                );
              }
            }
          }
        }

        const saved = await persistStatementRecordAndPdf({
          userId,
          accountId: account.id,
          parsed: stmt,
          source: stmt.gmailMessageId ? "email" : "upload",
          gmailConnectionId: stmt.gmailConnectionId ?? null,
          gmailMessageId: stmt.gmailMessageId ?? null,
          filename: stmt.filename ?? null,
          pdfBytes,
          stagedStorageKey,
          sha256: rawSha256 ?? stmt.sha256 ?? null,
        });
        if (saved.savedPdf || saved.backfilled) savedPdfs++;
        importedTxns += saved.importedTxns;
      }
    }

    // One account per call, so name it: "ICICI Coral credit card" (the bank is skipped when the product name already starts with it).
    const inst = getInstitution(selected[0].institution);
    const bank =
      inst?.shortName ??
      (inst?.name ?? selected[0].institution).replace(/\s+Bank$/i, "");
    const product = selected[0].productName ?? "";
    const kind =
      selected[0].type === "credit" ? "credit card" : "savings account";
    const name = [
      product.toLowerCase().startsWith(bank.toLowerCase()) ? "" : bank,
      product,
      kind,
    ]
      .filter(Boolean)
      .join(" ");
    const plural = (n: number, word: string) =>
      `${n} ${word}${n === 1 ? "" : "s"}`;
    return {
      message: `${added ? "Added" : "Updated"} ${name}${savedPdfs ? `, saved ${plural(savedPdfs, "statement")}` : ""}, imported ${plural(importedTxns, "transaction")}.`,
      confirmedAccount: {
        type: selected[0].type,
        institution: selected[0].institution,
        accountNo: selected[0].accountNo,
      },
    };
  },
};
