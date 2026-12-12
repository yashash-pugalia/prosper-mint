import { db } from '#lib/server/db.ts';
import { getNetWorth } from '#lib/server/netWorth.ts';
import { accountStatementTable, accountTable, transactionTable } from '#lib/server/schema.ts';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';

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
			latestCardStatements: [],
			accountStatements: []
		};
	}

	const [allTransactions, netWorth, accountStatements] = await Promise.all([
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.orderBy(desc(transactionTable.createdAt)),
		getNetWorth(userId),
		db
			.select({
				id: accountStatementTable.id,
				accountId: accountStatementTable.accountId,
				accountType: accountTable.type,
				accountStatus: accountTable.status,
				statementDate: sql<string>`to_char(${accountStatementTable.statementDate}, 'YYYY-MM-DD')`,
				closingBalance: accountStatementTable.closingBalance,
				totalAmountDue: accountStatementTable.totalAmountDue,
				dueDate: accountStatementTable.dueDate,
				paid: accountStatementTable.paid
			})
			.from(accountStatementTable)
			.innerJoin(accountTable, eq(accountStatementTable.accountId, accountTable.id))
			.where(
				and(
					eq(accountStatementTable.userId, userId),
					eq(accountTable.userId, userId),
					isNotNull(accountStatementTable.statementDate)
				)
			)
			.orderBy(
				asc(accountStatementTable.statementDate),
				asc(accountStatementTable.createdAt),
				asc(accountStatementTable.id)
			)
	]);
	const latestByCard = new Map<number, (typeof accountStatements)[number]>();
	for (const statement of accountStatements) {
		if (statement.accountType === 'credit' && statement.accountStatus !== 'closed') {
			latestByCard.set(statement.accountId, statement);
		}
	}
	const latestCardStatements = [...latestByCard.values()];

	return {
		allTransactions,
		netWorth,
		latestCardStatements,
		accountStatements
	};
};
