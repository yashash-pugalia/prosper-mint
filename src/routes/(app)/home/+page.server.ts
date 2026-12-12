import { db } from '#lib/server/db.ts';
import { getNetWorth } from '#lib/server/netWorth.ts';
import { accountStatementTable, accountTable, transactionTable } from '#lib/server/schema.ts';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const userId = locals.user?.id;
	if (!userId) {
		return {
			allTransactions: [],
			netWorth: {
				liquid: 0,
				debt: 0,
				totalAssets: 0,
				netWorth: 0
			},
			unpaidCycles: [],
			accountStatements: []
		};
	}

	const [allTransactions, netWorth, unpaidCycles, accountStatements] = await Promise.all([
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.orderBy(desc(transactionTable.createdAt)),
		getNetWorth(userId),
		db
			.select()
			.from(accountStatementTable)
			.where(
				and(
					eq(accountStatementTable.userId, userId),
					eq(accountStatementTable.paid, false),
					inArray(
						accountStatementTable.accountId,
						db
							.select({ id: accountTable.id })
							.from(accountTable)
							.where(and(eq(accountTable.userId, userId), eq(accountTable.type, 'credit')))
					)
				)
			)
			.orderBy(desc(accountStatementTable.dueDate)),
		db
			.select({
				accountId: accountStatementTable.accountId,
				statementDate: sql<string>`to_char(${accountStatementTable.statementDate}, 'YYYY-MM-DD')`,
				closingBalance: accountStatementTable.closingBalance,
				totalAmountDue: accountStatementTable.totalAmountDue
			})
			.from(accountStatementTable)
			.where(
				and(
					eq(accountStatementTable.userId, userId),
					isNotNull(accountStatementTable.statementDate)
				)
			)
			.orderBy(asc(accountStatementTable.statementDate), asc(accountStatementTable.createdAt))
	]);

	return {
		allTransactions,
		netWorth,
		unpaidCycles,
		accountStatements
	};
};
