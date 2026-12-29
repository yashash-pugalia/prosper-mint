import type { RequestHandler } from "@sveltejs/kit";
import { eq, lt } from "drizzle-orm";
import { lucia } from "#lib/server/auth.ts";
import { verifyCronRequest } from "#lib/server/cronAuth.ts";
import { db } from "#lib/server/db.ts";
import { deletePdfPrefix } from "#lib/server/r2.ts";
import {
  emailOtpTable,
  gmailConnectionTable,
  userTable,
} from "#lib/server/schema.ts";
import { syncConnection } from "#lib/server/statementSync.ts";
import { syncFailures } from "#lib/server/syncFailures.ts";

const errorMessage = (e: unknown) => ({
  error: e instanceof Error ? e.message : String(e),
});

// Daily: clears expired sessions, login codes and temporary uploads, then syncs Gmail.
export const GET: RequestHandler = async ({ request, url }) => {
  const authError = verifyCronRequest(request);
  if (authError) return authError;

  // Before the sync, so a slow or failed sync can't skip the cleanup. No cleanup failure stops the sync.
  await lucia
    .deleteExpiredSessions()
    .catch((e) => console.error("Error deleting expired sessions:", e));
  await db
    .delete(emailOtpTable)
    .where(lt(emailOtpTable.expiresAt, new Date()))
    .catch((e) => console.error("Error deleting expired login codes:", e));
  // Uploads never confirmed, sparing the last hour's.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  await deletePdfPrefix("tmp-statements/", undefined, hourAgo).catch((e) =>
    console.error("Error deleting temporary uploads:", e),
  );

  const activeConnections = await db
    .select({
      connection: gmailConnectionTable,
      user: {
        id: userTable.id,
        name: userTable.name,
        dob: userTable.dob,
        phone: userTable.phone,
      },
    })
    .from(gmailConnectionTable)
    .innerJoin(userTable, eq(gmailConnectionTable.userId, userTable.id))
    .where(eq(gmailConnectionTable.status, "active"));

  const results = [];
  let failedCount = 0;
  for (const row of activeConnections) {
    const { statements, alerts } = await syncConnection({
      connection: row.connection,
      user: row.user,
      origin: url.origin,
    });
    const failures = syncFailures(statements, alerts);
    for (const failure of failures) {
      console.error(`Sync failed, connection ${row.connection.id}: ${failure}`);
    }
    if (failures.length) failedCount++;
    else if (
      statements.status === "fulfilled" &&
      alerts.status === "fulfilled"
    ) {
      console.log(
        `Synced connection ${row.connection.id}: ${alerts.value.insertedCount} alert txn(s), ${statements.value.saved} statement PDF(s), ${statements.value.importedTxns} statement txn(s)`,
      );
    }
    results.push({
      connectionId: row.connection.id,
      statements:
        statements.status === "fulfilled"
          ? statements.value
          : errorMessage(statements.reason),
      alerts:
        alerts.status === "fulfilled"
          ? alerts.value
          : errorMessage(alerts.reason),
    });
  }

  console.log(
    `Cron done: ${activeConnections.length} active connection(s), ${failedCount} failed`,
  );
  return Response.json(
    { syncedConnections: activeConnections.length, results },
    { status: failedCount ? 500 : 200 },
  );
};
