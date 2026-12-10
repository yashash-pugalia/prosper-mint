import { detectRecurringTransactions } from '$lib/recurring';
import { db } from '$lib/server/db';
import { computeAndSnapshotNetWorth } from '$lib/server/netWorth';
import { creditCardCycleTable, transactionTable } from '$lib/server/schema';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const userId = locals.user?.id;
	if (!userId) {
		return {
			allTransactions: [],
			netWorth: {
				liquid: 0,
				investments: 0,
				customAssets: 0,
				debt: 0,
				totalAssets: 0,
				netWorth: 0,
				snapshots: []
			},
			unpaidCycles: [],
			statementCycles: [],
			recurring: []
		};
	}

	const [allTransactions, netWorth, unpaidCycles, statementCycles] = await Promise.all([
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.orderBy(desc(transactionTable.createdAt)),
		computeAndSnapshotNetWorth(userId),
		db
			.select()
			.from(creditCardCycleTable)
			.where(and(eq(creditCardCycleTable.userId, userId), eq(creditCardCycleTable.paid, false)))
			.orderBy(desc(creditCardCycleTable.dueDate)),
		db
			.select({
				accountId: creditCardCycleTable.accountId,
				statementDate: sql<string>`to_char(${creditCardCycleTable.statementDate}, 'YYYY-MM-DD')`,
				closingBalance: creditCardCycleTable.closingBalance
			})
			.from(creditCardCycleTable)
			.where(
				and(
					eq(creditCardCycleTable.userId, userId),
					isNotNull(creditCardCycleTable.statementDate),
					isNotNull(creditCardCycleTable.closingBalance)
				)
			)
			.orderBy(asc(creditCardCycleTable.statementDate), asc(creditCardCycleTable.createdAt))
	]);

	return {
		allTransactions,
		netWorth,
		unpaidCycles,
		statementCycles,
		recurring: detectRecurringTransactions(allTransactions).slice(0, 6)
	};
};
