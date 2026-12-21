import type { RequestHandler } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";
import { db } from "#lib/server/db.ts";
import { createPresignedPdfUrl, isR2Configured } from "#lib/server/r2.ts";
import { accountStatementTable } from "#lib/server/schema.ts";

export const GET: RequestHandler = async ({ locals, params, url }) => {
  const userId = locals.user?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const cycleId = Number(params.cycleId);
  if (!Number.isInteger(cycleId) || cycleId <= 0) {
    return new Response("Invalid cycle ID", { status: 400 });
  }

  const [cycle] = await db
    .select()
    .from(accountStatementTable)
    .where(
      and(
        eq(accountStatementTable.id, cycleId),
        eq(accountStatementTable.userId, userId),
      ),
    );

  if (!cycle) {
    return new Response("Statement not found", { status: 404 });
  }
  if (!cycle.storageKey) {
    return new Response("Statement PDF is not stored", { status: 404 });
  }
  if (!isR2Configured()) {
    return new Response("PDF storage is not configured", { status: 503 });
  }

  const signedUrl = createPresignedPdfUrl(
    cycle.storageKey,
    cycle.filename || "statement.pdf",
    60,
  );
  return url.searchParams.get("format") === "json"
    ? Response.json({ url: signedUrl })
    : Response.redirect(signedUrl, 302);
};
