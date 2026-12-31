import { fail, redirect } from "@sveltejs/kit";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { loadAccounts } from "#lib/server/accounts.ts";
import { lucia } from "#lib/server/auth.ts";
import { db } from "#lib/server/db.ts";
import { findGmailConnection, revokeGmailAccess } from "#lib/server/gmail.ts";
import { deletePdfPrefix } from "#lib/server/r2.ts";
import {
  accountTable,
  gmailConnectionTable,
  transactionTable,
  userTable,
} from "#lib/server/schema.ts";
import { syncConnection } from "#lib/server/statementSync.ts";

export const load = async ({ locals }) => {
  const userId = locals.user?.id;
  if (!userId) {
    return {
      accounts: [],
      gmailConnections: [],
      txnStats: { total: 0, tagged: 0, withMerchant: 0 },
    };
  }

  const [accounts, gmailConnections, [txnStats]] = await Promise.all([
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
      .select({
        total: count(),
        tagged: sql<number>`count(*) filter (where ${transactionTable.tag} is not null and ${transactionTable.tag} <> '')::int`,
        withMerchant: sql<number>`count(*) filter (where ${transactionTable.merchant} is not null and ${transactionTable.merchant} <> '')::int`,
      })
      .from(transactionTable)
      .where(eq(transactionTable.userId, userId)),
  ]);

  return {
    accounts,
    gmailConnections,
    txnStats: txnStats ?? { total: 0, tagged: 0, withMerchant: 0 },
  };
};

export const actions = {
  update: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const name = formData.get("name")?.toString().trim();
    const dobRaw = formData.get("dob")?.toString().trim() || null;
    const phoneRaw = formData.get("phone")?.toString().trim() || null;

    if (!name) return fail(400, { message: "Name is required." });
    if (dobRaw) {
      const parsedDob = /^\d{4}-\d{2}-\d{2}$/.test(dobRaw)
        ? new Date(`${dobRaw}T00:00:00Z`)
        : null;
      if (
        !parsedDob ||
        Number.isNaN(parsedDob.getTime()) ||
        parsedDob.toISOString().slice(0, 10) !== dobRaw
      ) {
        return fail(400, { message: "Invalid DOB format." });
      }
    }
    if (phoneRaw && !/^\d{10}$/.test(phoneRaw)) {
      return fail(400, {
        message: "Enter a 10-digit mobile number (digits only).",
      });
    }

    try {
      await db
        .update(userTable)
        .set({ name, dob: dobRaw, phone: phoneRaw })
        .where(eq(userTable.id, userId));
      return { message: "Profile updated" };
    } catch (e) {
      console.error("Error updating profile:", e);
      return fail(500, { message: "Failed to update profile." });
    }
  },
  disconnectGmail: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const connectionId = Number(formData.get("connectionId"));
    if (!connectionId)
      return fail(400, { message: "Gmail connection ID is required." });

    try {
      const removed = await db
        .delete(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.id, connectionId),
            eq(gmailConnectionTable.userId, userId),
          ),
        )
        .returning();
      await revokeGmailAccess(removed);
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
      if (alertsRes.failedToLoad)
        parts.push(`${alertsRes.failedToLoad} alert email(s) failed to load`);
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

  deleteAccount: async ({ locals, cookies }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    try {
      const connections = await db
        .select()
        .from(gmailConnectionTable)
        .where(eq(gmailConnectionTable.userId, userId));

      // Files go first: if this fails the account is still there to retry from.
      await Promise.all([
        deletePdfPrefix(`statements/user-${userId}/`),
        deletePdfPrefix(`tmp-statements/user-${userId}/`),
      ]);

      // Every row keyed by user id cascades; the nightly cron clears leftover login codes.
      await db.delete(userTable).where(eq(userTable.id, userId));

      await revokeGmailAccess(connections);
    } catch (e) {
      console.error("Error deleting account:", e);
      return fail(500, { message: "Failed to delete your account." });
    }

    const sessionCookie = lucia.createBlankSessionCookie();
    cookies.set(sessionCookie.name, sessionCookie.value, {
      path: ".",
      ...sessionCookie.attributes,
    });
    redirect(303, "/");
  },
};
