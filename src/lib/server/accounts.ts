import { eq } from "drizzle-orm";
import { db } from "#lib/server/db.ts";
import { accountTable } from "#lib/server/schema.ts";

/** The user's accounts for pages; the PDF password never leaves the server, only whether one is saved. */
export async function loadAccounts(userId: number) {
  const rows = await db
    .select()
    .from(accountTable)
    .where(eq(accountTable.userId, userId));
  return rows.map(({ pdfPassword, ...rest }) => ({
    ...rest,
    hasPdfPassword: Boolean(pdfPassword),
  }));
}
