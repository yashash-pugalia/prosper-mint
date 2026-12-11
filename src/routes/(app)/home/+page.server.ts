import { db } from '#lib/server/db.ts';
import { getNetWorth } from '#lib/server/netWorth.ts';
import { listSavedRecurring, recurringActions } from '#lib/server/recurring.ts';
import { creditCardCycleTable, transactionTable } from '#lib/server/schema.ts';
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

	const [allTransactions, netWorth, unpaidCycles, statementCycles, recurring] = await Promise.all([
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.orderBy(desc(transactionTable.createdAt)),
		getNetWorth(userId),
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
			.orderBy(asc(creditCardCycleTable.statementDate), asc(creditCardCycleTable.createdAt)),
		listSavedRecurring(userId)
	]);

	return {
		allTransactions,
		netWorth,
		unpaidCycles,
		statementCycles,
		recurring
	};
};

export const actions = { ...recurringActions };
