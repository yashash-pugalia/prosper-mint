import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { loadAccounts } from "#lib/server/accounts.ts";
import { db } from "#lib/server/db.ts";
import {
  accountStatementTable,
  accountTable,
  transactionTable,
} from "#lib/server/schema.ts";

export const load = async ({ locals }) => {
  const userId = locals.user?.id;
  if (!userId) {
    return {
      accounts: [],
      transactions: [],
      cashflow: [],
      latestCardStatements: [],
      accountStatements: [],
    };
  }

  // Grouped in SQL so the payload stays small as transactions grow. Months are IST, like the rest of the app.
  const ym = sql<string>`to_char(${transactionTable.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`;
  const [accounts, transactions, cashflow, accountStatements] =
    await Promise.all([
      loadAccounts(userId),
      db
        .select({
          id: transactionTable.id,
          accountId: transactionTable.accountId,
          amount: transactionTable.amount,
          createdAt: transactionTable.createdAt,
          merchant: transactionTable.merchant,
          notes: transactionTable.notes,
          tag: transactionTable.tag,
          excludeFromCashflow: transactionTable.excludeFromCashflow,
        })
        .from(transactionTable)
        .where(eq(transactionTable.userId, userId))
        .orderBy(desc(transactionTable.createdAt))
        .limit(10),
      db
        .select({
          ym,
          tag: transactionTable.tag,
          excluded: transactionTable.excludeFromCashflow,
          inflow: sql<number>`coalesce(sum(case when ${transactionTable.amount} > 0 then ${transactionTable.amount} end), 0)::float8`,
          outflow: sql<number>`coalesce(sum(case when ${transactionTable.amount} < 0 then -${transactionTable.amount} end), 0)::float8`,
          outCount: sql<number>`count(*) filter (where ${transactionTable.amount} < 0)::int`,
        })
        .from(transactionTable)
        .where(eq(transactionTable.userId, userId))
        .groupBy(
          ym,
          transactionTable.tag,
          transactionTable.excludeFromCashflow,
        ),
      db
        .select({
          id: accountStatementTable.id,
          accountId: accountStatementTable.accountId,
          accountType: accountTable.type,
          accountStatus: accountTable.status,
          periodEnd: sql<string>`to_char(${accountStatementTable.periodEnd}, 'YYYY-MM-DD')`,
          closingBalance: accountStatementTable.closingBalance,
          totalAmountDue: accountStatementTable.totalAmountDue,
          dueDate: accountStatementTable.dueDate,
          paid: accountStatementTable.paid,
        })
        .from(accountStatementTable)
        .innerJoin(
          accountTable,
          eq(accountStatementTable.accountId, accountTable.id),
        )
        .where(
          and(
            eq(accountStatementTable.userId, userId),
            eq(accountTable.userId, userId),
            isNotNull(accountStatementTable.periodEnd),
          ),
        )
        .orderBy(
          asc(accountStatementTable.periodEnd),
          asc(accountStatementTable.id),
        ),
    ]);
  const latestByCard = new Map<number, (typeof accountStatements)[number]>();
  for (const statement of accountStatements) {
    if (
      statement.accountType === "credit" &&
      statement.accountStatus !== "closed"
    ) {
      latestByCard.set(statement.accountId, statement);
    }
  }
  const latestCardStatements = [...latestByCard.values()];

  return {
    accounts,
    transactions,
    cashflow,
    latestCardStatements,
    accountStatements,
  };
};
