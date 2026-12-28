import type { RequestHandler } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { verifyCronRequest } from "#lib/server/cronAuth.ts";
import { db } from "#lib/server/db.ts";
import { deletePdfPrefix } from "#lib/server/r2.ts";
import { gmailConnectionTable, userTable } from "#lib/server/schema.ts";
import { syncConnection } from "#lib/server/statementSync.ts";

const errorMessage = (e: unknown) => ({
  error: e instanceof Error ? e.message : String(e),
});

export const GET: RequestHandler = async ({ request, url }) => {
  const authError = verifyCronRequest(request);
  if (authError) return authError;

  // Uploads never confirmed, sparing the last hour's. A failure must not stop the sync.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  await deletePdfPrefix("tmp-statement-uploads/", undefined, hourAgo).catch(
    (e) => console.error("Error deleting temporary uploads:", e),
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
