import {
	detectRecurringTransactions,
	filterNewRecurringCandidates,
	normalizeRecurringMerchant,
	type DiscoveredRecurring
} from '#lib/recurring.ts';
import { db } from '#lib/server/db.ts';
import { recurringExpenseTable, transactionTable } from '#lib/server/schema.ts';
import { fail, type Actions } from '@sveltejs/kit';
import { and, asc, eq, sql } from 'drizzle-orm';

export function listSavedRecurring(userId: number) {
	return db
		.select()
		.from(recurringExpenseTable)
		.where(eq(recurringExpenseTable.userId, userId))
		.orderBy(asc(recurringExpenseTable.nextDueDate), asc(recurringExpenseTable.id));
}

export async function discoverNewRecurring(userId: number): Promise<DiscoveredRecurring[]> {
	const [txns, existing] = await Promise.all([
		db
			.select({
				amount: transactionTable.amount,
				merchant: transactionTable.merchant,
				createdAt: transactionTable.createdAt,
				tag: transactionTable.tag,
				excludeFromCashflow: transactionTable.excludeFromCashflow
			})
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId)),
		db
			.select({ merchant: recurringExpenseTable.merchant })
			.from(recurringExpenseTable)
			.where(eq(recurringExpenseTable.userId, userId))
	]);

	const candidates = filterNewRecurringCandidates(
		detectRecurringTransactions(txns),
		existing.map((e) => e.merchant)
	);

	return candidates.map((c) => ({
		merchant: c.merchant,
		amount: c.amount,
		cadence: c.cadence,
		nextDueDate: c.nextDueDate.toISOString().slice(0, 10),
		count: c.count,
		tag: c.tag
	}));
}

export const recurringActions: Actions = {
	discoverRecurring: async ({ locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized.' });

		const discovered = await discoverNewRecurring(userId);
		return { discovered };
	},

	addRecurring: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized.' });

		const formData = await request.formData();
		const merchant = formData.get('merchant')?.toString().trim();
		const amount = Number(formData.get('amount'));
		const cadence = formData.get('cadence')?.toString() === 'Periodic' ? 'Periodic' : 'Monthly';
		const nextDueDate = formData.get('nextDueDate')?.toString().trim();
		const tag = formData.get('tag')?.toString().trim() || null;

		if (!merchant) return fail(400, { message: 'Merchant is required.' });
		if (!Number.isFinite(amount) || amount <= 0) {
			return fail(400, { message: 'Valid amount is required.' });
		}
		if (!nextDueDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) {
			return fail(400, { message: 'Valid due date is required.' });
		}

		const normalized = normalizeRecurringMerchant(merchant);
		const [existing] = await db
			.select({ id: recurringExpenseTable.id })
			.from(recurringExpenseTable)
			.where(
				and(
					eq(recurringExpenseTable.userId, userId),
					sql`upper(trim(${recurringExpenseTable.merchant})) = ${normalized}`
				)
			);

		if (existing) {
			return fail(400, { message: `"${merchant}" is already in recurring expenses.` });
		}

		await db.insert(recurringExpenseTable).values({
			userId,
			merchant,
			amount,
			cadence,
			nextDueDate,
			tag
		});

		return { message: `Added "${merchant}" to recurring expenses.` };
	},

	deleteRecurring: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized.' });

		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!Number.isInteger(id) || id <= 0) {
			return fail(400, { message: 'Recurring expense ID is required.' });
		}

		await db
			.delete(recurringExpenseTable)
			.where(and(eq(recurringExpenseTable.id, id), eq(recurringExpenseTable.userId, userId)));

		return { message: 'Removed recurring expense.' };
	}
};
