import { db } from '$lib/server/db.js';
import { accountTable, transactionTable } from '$lib/server/schema.js';
import { desc, eq } from 'drizzle-orm';

export const load = async ({ locals }) => ({
	user: locals.user,
	accounts: await db.select().from(accountTable).where(eq(accountTable.userId, locals.user?.id!)),
	transactions: await db
		.select()
		.from(transactionTable)
		.where(eq(transactionTable.userId, locals.user?.id!))
		.limit(10)
		.orderBy(desc(transactionTable.createdAt))
});
