import { and, desc, eq, sql } from "drizzle-orm";
import type { Tx } from "#lib/server/accounts.ts";
import { db } from "#lib/server/db.ts";
import {
  accountStatementTable,
  accountTable,
  transactionTable,
} from "#lib/server/schema.ts";

/** Sets a statement's `amountPaid` and moves what the card owes by the change. */
export async function setStatementPaid(
  tx: Tx,
  statementId: number,
  amountPaid: number,
) {
  const s = accountStatementTable;
  const [before] = await tx
    .select({ accountId: s.accountId, amountPaid: s.amountPaid })
    .from(s)
    .where(eq(s.id, statementId))
    .for("update");
  if (!before) return;
  await tx.update(s).set({ amountPaid }).where(eq(s.id, statementId));
  // Only the latest bill: it already carries whatever older ones left unpaid.
  const [latest] = await tx
    .select({ id: s.id })
    .from(s)
    .where(eq(s.accountId, before.accountId))
    .orderBy(sql`${desc(s.periodEnd)} nulls last`)
    .limit(1);
  if (latest.id !== statementId) return;
  await tx
    .update(accountTable)
    .set({
      balance: sql`${accountTable.balance} - ${amountPaid - before.amountPaid}::numeric`,
    })
    .where(
      sql`${accountTable.id} = ${before.accountId} and ${accountTable.type} = 'credit'`,
    );
}

// amountPaid follows the linked payment transactions (manual "mark paid" is the fallback).
export async function syncStatementPaid(ids: (number | null | undefined)[]) {
  for (const id of new Set(ids.filter((i): i is number => !!i))) {
    const [{ total }] = await db
      .select({
        total: sql<number>`coalesce(sum(abs(${transactionTable.amount})), 0)::float`,
      })
      .from(transactionTable)
      .innerJoin(
        accountStatementTable,
        eq(transactionTable.linkedStatementId, accountStatementTable.id),
      )
      // A payment dated on or before the statement's end is already in its balance.
      .where(
        and(
          eq(accountStatementTable.id, id),
          sql`(${transactionTable.createdAt} at time zone 'Asia/Kolkata')::date
            > coalesce(${accountStatementTable.periodEnd}, '-infinity')`,
        ),
      );
    await db.transaction((tx) => setStatementPaid(tx, id, total));
  }
}
