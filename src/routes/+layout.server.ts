import { db } from '#lib/server/db.js';
import { accountTable, transactionTable } from '#lib/server/schema.js';
import { desc, eq } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const accounts = locals.user?.id
		? (await db.select().from(accountTable).where(eq(accountTable.userId, locals.user.id))).map(
				({ pdfPassword, ...rest }) => ({
					...rest,
					hasPdfPassword: Boolean(pdfPassword)
				})
			)
		: [];

	return {
		user: locals.user,
		accounts,
		transactions: locals.user?.id
			? await db
					.select()
					.from(transactionTable)
					.where(eq(transactionTable.userId, locals.user.id))
					.limit(10)
					.orderBy(desc(transactionTable.createdAt))
			: []
	};
};
