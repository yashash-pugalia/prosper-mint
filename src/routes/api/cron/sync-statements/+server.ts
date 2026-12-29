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

const errorMessage = (e: unknown) => ({
  error: e instanceof Error ? e.message : String(e),
});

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
  for (const row of activeConnections) {
    const { statements, alerts } = await syncConnection({
      connection: row.connection,
      user: row.user,
      origin: url.origin,
    });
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

  return Response.json({
    syncedConnections: activeConnections.length,
    results,
  });
};
