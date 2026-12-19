import { db } from '#lib/server/db.js';
import { accountTable, transactionTable } from '#lib/server/schema.js';
import { desc, eq } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const userId = locals.user?.id;
	if (!userId) return { user: locals.user, accounts: [], transactions: [] };

	// Run in parallel: this layout load runs on every navigation, so sequential awaits add a full DB round-trip each time.
	const [accounts, transactions] = await Promise.all([
		db.select().from(accountTable).where(eq(accountTable.userId, userId)),
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.limit(10)
			.orderBy(desc(transactionTable.createdAt))
	]);

	return {
		user: locals.user,
		accounts: accounts.map(({ pdfPassword, ...rest }) => ({
			...rest,
			hasPdfPassword: Boolean(pdfPassword)
		})),
		transactions
	};
};
