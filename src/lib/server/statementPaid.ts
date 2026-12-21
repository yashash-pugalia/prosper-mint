import { eq, sql } from "drizzle-orm";
import { db } from "#lib/server/db.ts";
import { accountStatementTable, transactionTable } from "#lib/server/schema.ts";

// Statement paid state is derived from linked payment transactions (manual "mark paid" is the fallback).
export async function syncStatementPaid(ids: (number | null | undefined)[]) {
  for (const id of new Set(ids.filter((i): i is number => !!i))) {
    const [{ total }] = await db
      .select({
        total: sql<number>`coalesce(sum(abs(${transactionTable.amount})), 0)::float`,
      })
      .from(transactionTable)
      .where(eq(transactionTable.linkedStatementId, id));
    await db
      .update(accountStatementTable)
      .set({
        amountPaid: total,
        // ::float8 casts: a bare param would be inferred as integer and reject fractional totals.
        paid: sql`${total}::float8 > 0 and ${total}::float8 >= ${accountStatementTable.totalAmountDue} - 0.01`,
      })
      .where(eq(accountStatementTable.id, id));
  }
}
