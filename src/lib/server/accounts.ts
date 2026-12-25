import { type SQLWrapper, and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "#lib/server/db.ts";
import {
  accountStatementTable,
  accountTable,
  transactionTable,
} from "#lib/server/schema.ts";

/** The user's accounts for pages; the PDF password never leaves the server, only whether one is saved. */
export async function loadAccounts(userId: number) {
  const rows = await db
    .select()
    .from(accountTable)
    .where(eq(accountTable.userId, userId))
    .orderBy(
      asc(sql`lower(${accountTable.institution})`),
      asc(sql`lower(coalesce(${accountTable.productName}, ''))`),
      asc(accountTable.accountNo),
    );
  return rows.map(({ pdfPassword, ...rest }) => ({
    ...rest,
    hasPdfPassword: Boolean(pdfPassword),
  }));
}

export type Tx = Pick<typeof db, "select" | "update">;

// balance = money held (savings, cash) or money owed (credit). It is the last
// balance plus or minus each change, never a re-sum of history. A new statement
// (or a savings alert's reported balance) replaces it.

const isCredit = sql`${accountTable.type} = 'credit'`;
// Spending lowers savings but raises what a card owes.
const sign = sql`(case when ${isCredit} then -1 else 1 end)`;
const day = (column: SQLWrapper) =>
  sql`(${column} at time zone 'Asia/Kolkata')::date`;

/** Applies added (1) or removed (-1) transaction rows to their account balances. */
export async function moveBalance(
  tx: Tx,
  rows: Pick<
    typeof transactionTable.$inferSelect,
    "accountId" | "amount" | "createdAt" | "tag"
  >[],
  direction: 1 | -1,
) {
  const s = accountStatementTable;
  for (const row of rows) {
    await tx
      .update(accountTable)
      .set({
        balance: sql`${accountTable.balance} + ${sign} * ${direction * row.amount}::numeric`,
      })
      .where(
        and(
          eq(accountTable.id, row.accountId),
          // Card bill payments count through the statement's `amountPaid`.
          row.tag === "Credit Bill"
            ? ne(accountTable.type, "credit")
            : undefined,
          // The latest statement already includes rows dated up to its end.
          sql`not exists (
            select 1 from ${s}
            where ${s.accountId} = ${row.accountId}
              and ${s.statementBalance} is not null
              and ${s.periodEnd} >= ${day(sql`${row.createdAt.toISOString()}::timestamptz`)}
          )`,
        ),
      );
  }
}

/** For a new latest statement: its balance (less payments, for cards) plus the rows dated after it. */
export const resetToStatement = (tx: Tx, accountId: number) => {
  const s = accountStatementTable;
  const t = transactionTable;
  return tx
    .update(accountTable)
    .set({
      balance: sql`coalesce((
        select ${s.statementBalance}
          - (case when ${isCredit} then ${s.amountPaid} else 0 end)
          + ${sign} * coalesce((
            select sum(${t.amount}) from ${t}
            where ${t.accountId} = ${s.accountId}
              and ${day(t.createdAt)} > ${s.periodEnd}
              and not (${isCredit} and ${t.tag} is not distinct from 'Credit Bill')
          ), 0)
        from ${s}
        where ${s.accountId} = ${accountId}
          and ${s.statementBalance} is not null and ${s.periodEnd} is not null
        order by ${s.periodEnd} desc limit 1
      ), ${accountTable.balance})`,
    })
    .where(eq(accountTable.id, accountId));
};
