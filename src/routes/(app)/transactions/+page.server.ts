import { inferTransactionMeta } from '#lib/categories.ts';
import { detectRecurringTransactions } from '#lib/recurring.ts';
import { db } from '#lib/server/db.ts';
import { accountTable, transactionGroupTable, transactionTable } from '#lib/server/schema.ts';
import { fail } from '@sveltejs/kit';
import { and, asc, desc, eq, gte, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';

export const load = async ({ locals, url }) => {
	const userId = locals.user?.id!;
	const sortBy = url.searchParams.get('sortBy') || 'desc'; // desc | asc | amount_desc | amount_asc
	const filterTransactionType = url.searchParams.get('filterTransactionType') || 'all';
	const accountId = Number(url.searchParams.get('accountId')) || 0;
	const timeRange = url.searchParams.get('timeRange') || 'all'; // all | this_month | last_month | last_30
	const tag = url.searchParams.get('tag') || '';
	const groupId = Number(url.searchParams.get('groupId')) || 0;
	const untagged = url.searchParams.get('untagged') === '1';
	const noMerchant = url.searchParams.get('noMerchant') === '1';

	const now = new Date();
	const dateConditions: ReturnType<typeof gte>[] = [];
	if (timeRange === 'this_month') {
		dateConditions.push(
			gte(transactionTable.createdAt, new Date(now.getFullYear(), now.getMonth(), 1))
		);
	} else if (timeRange === 'last_month') {
		dateConditions.push(
			gte(transactionTable.createdAt, new Date(now.getFullYear(), now.getMonth() - 1, 1)),
			lte(
				transactionTable.createdAt,
				new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)
			)
		);
	} else if (timeRange === 'last_30') {
		dateConditions.push(gte(transactionTable.createdAt, new Date(Date.now() - 30 * 86_400_000)));
	}

	const orderByClause =
		sortBy === 'asc'
			? asc(transactionTable.createdAt)
			: sortBy === 'amount_desc'
				? desc(sql`ABS(${transactionTable.amount})`)
				: sortBy === 'amount_asc'
					? asc(sql`ABS(${transactionTable.amount})`)
					: desc(transactionTable.createdAt);

	const [transactions, groups, allUserTxns, allCounts, creditAccounts] = await Promise.all([
		db.query.transactionTable.findMany({
			where: and(
				eq(transactionTable.userId, userId),
				filterTransactionType === 'income'
					? gt(transactionTable.amount, 0)
					: filterTransactionType === 'expense'
						? lt(transactionTable.amount, 0)
						: undefined,
				accountId ? eq(transactionTable.accountId, accountId) : undefined,
				tag ? eq(transactionTable.tag, tag) : undefined,
				groupId ? eq(transactionTable.groupId, groupId) : undefined,
				untagged ? or(isNull(transactionTable.tag), eq(transactionTable.tag, '')) : undefined,
				noMerchant
					? or(isNull(transactionTable.merchant), eq(transactionTable.merchant, ''))
					: undefined,
				...dateConditions
			),
			orderBy: orderByClause
		}),
		db
			.select()
			.from(transactionGroupTable)
			.where(eq(transactionGroupTable.userId, userId))
			.orderBy(desc(transactionGroupTable.createdAt)),
		db
			.select({
				amount: transactionTable.amount,
				merchant: transactionTable.merchant,
				createdAt: transactionTable.createdAt,
				tag: transactionTable.tag,
				groupId: transactionTable.groupId,
				excludeFromCashflow: transactionTable.excludeFromCashflow
			})
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId)),
		db
			.select({
				untaggedCount: sql<number>`count(*) filter (where ${transactionTable.tag} is null or ${transactionTable.tag} = '')::int`,
				noMerchantCount: sql<number>`count(*) filter (where ${transactionTable.merchant} is null or ${transactionTable.merchant} = '')::int`
			})
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId)),
		db
			.select({
				id: accountTable.id,
				institution: accountTable.institution,
				accountNo: accountTable.accountNo,
				cardName: accountTable.cardName,
				nickname: accountTable.nickname
			})
			.from(accountTable)
			.where(and(eq(accountTable.userId, userId), eq(accountTable.type, 'credit')))
	]);

	const groupSummaries = groups.map((g) => {
		const txns = allUserTxns.filter((t) => t.groupId === g.id);
		const inflow = txns.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
		const outflow = txns.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
		return { ...g, count: txns.length, inflow, outflow, netSpend: outflow - inflow };
	});

	return {
		transactions,
		creditAccounts,
		groups: groupSummaries,
		recurring: detectRecurringTransactions(allUserTxns),
		untaggedCount: allCounts[0]?.untaggedCount ?? 0,
		noMerchantCount: allCounts[0]?.noMerchantCount ?? 0
	};
};

export const actions = {
	add: async ({ request, locals }) => {
		const formData = await request.formData();

		const userId = locals.user?.id!;
		const rawAmount = Number(formData.get('amount'));
		const kind = formData.get('kind')?.toString(); // 'expense' | 'income' | undefined
		const requestedAccountId = Number(formData.get('accountId')) || 0;
		const merchantInput = formData.get('merchant')?.toString().trim() || null;
		const tagInput = formData.get('tag')?.toString().trim() || null;
		const notesInput = formData.get('notes')?.toString().trim() || null;
		const dateInput = formData.get('date')?.toString().trim() || null;

		const allAccounts = await db.select().from(accountTable).where(eq(accountTable.userId, userId));
		if (!allAccounts.length) return fail(400, { message: 'Please add an account first' });

		const accountId = allAccounts.find((a) => a.id === requestedAccountId)?.id ?? allAccounts[0].id;

		if (!rawAmount || Number.isNaN(rawAmount)) return fail(400, { message: 'Amount is required' });
		const amount =
			kind === 'expense'
				? -Math.abs(rawAmount)
				: kind === 'income'
					? Math.abs(rawAmount)
					: rawAmount;

		const meta = inferTransactionMeta(`${merchantInput ?? ''} ${notesInput ?? ''}`, amount);
		const tag = tagInput || meta.tag;
		const parsedDate = dateInput ? new Date(dateInput) : new Date();
		const createdAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

		try {
			await db.insert(transactionTable).values({
				amount,
				merchant: merchantInput,
				tag,
				notes: notesInput,
				excludeFromCashflow: meta.excludeFromCashflow,
				accountId,
				userId,
				createdAt,
				source: 'manual'
			});
			return { message: 'Transaction added successfully' };
		} catch (e) {
			return fail(500, { message: `Error adding Transaction: ${e}` });
		}
	},

	update: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();

		const id = Number(formData.get('id'));
		const accountId = Number(formData.get('accountId'));
		const merchant = formData.get('merchant')?.toString();
		const notes = formData.get('notes')?.toString();
		const tag = formData.get('tag')?.toString() || null;
		const groupRaw = Number(formData.get('groupId'));
		const groupId = Number.isInteger(groupRaw) && groupRaw > 0 ? groupRaw : null;
		const linkedRaw = formData.get('linkedAccountId')?.toString() || '';
		const linkedAccountId = linkedRaw ? Number(linkedRaw) : null;
		const excludeFromCashflow =
			formData.get('excludeFromCashflow') === 'on' || linkedAccountId !== null;

		if (!id) return fail(400, { message: 'Transaction ID is required.' });
		if (!Number.isInteger(accountId) || accountId <= 0) {
			return fail(400, { message: 'Valid account ID is required.' });
		}

		const [ownedAccount] = await db
			.select({ id: accountTable.id })
			.from(accountTable)
			.where(and(eq(accountTable.id, accountId), eq(accountTable.userId, userId)));
		if (!ownedAccount) return fail(400, { message: 'Account not found.' });
		if (linkedRaw && (!Number.isInteger(linkedAccountId) || linkedAccountId! <= 0)) {
			return fail(400, { message: 'Invalid linked credit card.' });
		}
		if (linkedAccountId) {
			const [linkedAccount] = await db
				.select({ id: accountTable.id })
				.from(accountTable)
				.where(
					and(
						eq(accountTable.id, linkedAccountId),
						eq(accountTable.userId, userId),
						eq(accountTable.type, 'credit')
					)
				);
			if (!linkedAccount) return fail(400, { message: 'Linked credit card not found.' });
		}

		if (groupId !== null) {
			const [ownedGroup] = await db
				.select({ id: transactionGroupTable.id })
				.from(transactionGroupTable)
				.where(
					and(eq(transactionGroupTable.id, groupId), eq(transactionGroupTable.userId, userId))
				);
			if (!ownedGroup) return fail(400, { message: 'Group not found.' });
		}

		try {
			await db
				.update(transactionTable)
				.set({ accountId, merchant, notes, tag, groupId, linkedAccountId, excludeFromCashflow })
				.where(and(eq(transactionTable.id, id), eq(transactionTable.userId, userId)));
			return { message: 'Transaction details updated successfully' };
		} catch (e) {
			console.error('Error updating transaction:', e);
			return fail(500, { message: 'Error updating transaction details.' });
		}
	},

	delete: async ({ request, locals }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Transaction ID is required.' });

		try {
			await db
				.delete(transactionTable)
				.where(and(eq(transactionTable.id, id), eq(transactionTable.userId, locals.user?.id!)));
			return { message: 'Transaction deleted successfully' };
		} catch (e) {
			return fail(500, { message: `Error deleting Transaction: ${e}` });
		}
	},

	bulkUpdate: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		let ids: number[] = [];
		try {
			ids = JSON.parse(formData.get('ids')?.toString() || '[]')
				.map(Number)
				.filter(Boolean);
		} catch {
			return fail(400, { message: 'Invalid selection.' });
		}
		if (!ids.length) return fail(400, { message: 'Select at least one transaction.' });

		const actionType = formData.get('actionType')?.toString();
		const value = formData.get('value')?.toString() ?? '';

		const patch: Partial<typeof transactionTable.$inferInsert> = {};
		if (actionType === 'tag') patch.tag = value || null;
		else if (actionType === 'removeTag') patch.tag = null;
		else if (actionType === 'merchant') patch.merchant = value || null;
		else if (actionType === 'removeMerchant') patch.merchant = null;
		else if (actionType === 'group') {
			const gid = Number(value);
			if (Number.isInteger(gid) && gid > 0) {
				const [ownedGroup] = await db
					.select({ id: transactionGroupTable.id })
					.from(transactionGroupTable)
					.where(and(eq(transactionGroupTable.id, gid), eq(transactionGroupTable.userId, userId)));
				if (!ownedGroup) return fail(400, { message: 'Group not found.' });
				patch.groupId = gid;
			} else {
				patch.groupId = null;
			}
		} else if (actionType === 'removeGroup') patch.groupId = null;
		else if (actionType === 'exclude') patch.excludeFromCashflow = true;
		else if (actionType === 'include') patch.excludeFromCashflow = false;
		else return fail(400, { message: 'Unknown bulk action.' });

		await db
			.update(transactionTable)
			.set(patch)
			.where(and(eq(transactionTable.userId, userId), inArray(transactionTable.id, ids)));

		return { message: `Updated ${ids.length} transaction(s).` };
	},

	bulkDelete: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		let ids: number[] = [];
		try {
			ids = JSON.parse(formData.get('ids')?.toString() || '[]')
				.map(Number)
				.filter(Boolean);
		} catch {
			return fail(400, { message: 'Invalid selection.' });
		}
		if (!ids.length) return fail(400, { message: 'Select at least one transaction.' });

		await db
			.delete(transactionTable)
			.where(and(eq(transactionTable.userId, userId), inArray(transactionTable.id, ids)));
		return { message: `Deleted ${ids.length} transaction(s).` };
	},

	autoTag: async ({ locals }) => {
		const userId = locals.user?.id!;
		const untagged = await db
			.select()
			.from(transactionTable)
			.where(
				and(
					eq(transactionTable.userId, userId),
					or(isNull(transactionTable.tag), eq(transactionTable.tag, ''))
				)
			);

		let tagged = 0;
		for (const t of untagged) {
			const meta = inferTransactionMeta(`${t.merchant ?? ''} ${t.notes ?? ''}`, t.amount);
			if (meta.tag) {
				await db
					.update(transactionTable)
					.set({ tag: meta.tag, excludeFromCashflow: meta.excludeFromCashflow })
					.where(and(eq(transactionTable.id, t.id), eq(transactionTable.userId, userId)));
				tagged++;
			}
		}
		return { message: `Auto-tagged ${tagged} transaction(s).` };
	},

	split: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		const splitAbs = Math.abs(Number(formData.get('splitAmount')));
		const splitTag = formData.get('splitTag')?.toString() || null;
		const splitNotes = formData.get('splitNotes')?.toString().trim() || null;

		const [txn] = await db
			.select()
			.from(transactionTable)
			.where(and(eq(transactionTable.id, id), eq(transactionTable.userId, userId)));

		if (!txn) return fail(404, { message: 'Transaction not found.' });
		const origAbs = Math.abs(txn.amount);
		if (!splitAbs || splitAbs <= 0 || splitAbs >= origAbs) {
			return fail(400, { message: `Split amount must be between ₹1 and ₹${origAbs - 0.01}.` });
		}

		const sign = txn.amount < 0 ? -1 : 1;
		const remaining = Number((sign * (origAbs - splitAbs)).toFixed(2));
		const splitAmount = Number((sign * splitAbs).toFixed(2));
		if (splitAmount === 0 || remaining === 0) {
			return fail(400, { message: 'Both split parts must be at least ₹0.01.' });
		}

		await db.transaction(async (tx) => {
			await tx
				.update(transactionTable)
				.set({ amount: remaining })
				.where(and(eq(transactionTable.id, txn.id), eq(transactionTable.userId, userId)));

			await tx.insert(transactionTable).values({
				userId,
				accountId: txn.accountId,
				amount: splitAmount,
				createdAt: txn.createdAt,
				merchant: txn.merchant,
				notes: splitNotes || `${txn.notes ?? txn.merchant ?? 'Transaction'} (Split)`,
				tag: splitTag ?? txn.tag,
				groupId: txn.groupId,
				excludeFromCashflow: txn.excludeFromCashflow,
				source: txn.source,
				parentTransactionId: txn.parentTransactionId ?? txn.id
			});
		});

		return { message: 'Transaction split successfully.' };
	},

	mergeSplit: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));

		const [txn] = await db
			.select()
			.from(transactionTable)
			.where(and(eq(transactionTable.id, id), eq(transactionTable.userId, userId)));
		if (!txn) return fail(404, { message: 'Transaction not found.' });

		const rootId = txn.parentTransactionId ?? txn.id;
		const family = await db
			.select()
			.from(transactionTable)
			.where(
				and(
					eq(transactionTable.userId, userId),
					or(eq(transactionTable.id, rootId), eq(transactionTable.parentTransactionId, rootId))
				)
			);

		if (family.length < 2) return fail(400, { message: 'No split parts found to merge.' });

		const total = Number(family.reduce((s, r) => s + r.amount, 0).toFixed(2));
		await db.transaction(async (tx) => {
			await tx
				.update(transactionTable)
				.set({ amount: total })
				.where(and(eq(transactionTable.id, rootId), eq(transactionTable.userId, userId)));

			await tx
				.delete(transactionTable)
				.where(
					and(eq(transactionTable.userId, userId), eq(transactionTable.parentTransactionId, rootId))
				);
		});

		return { message: `Merged ${family.length} split parts back together.` };
	},

	createGroup: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const name = formData.get('name')?.toString().trim();
		const kind = formData.get('kind')?.toString() === 'refund' ? 'refund' : 'group';
		if (!name) return fail(400, { message: 'Group name is required.' });

		await db.insert(transactionGroupTable).values({ userId, name, kind });
		return { message: `Created ${kind === 'refund' ? 'refund group' : 'group'} "${name}".` };
	},

	deleteGroup: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Group id is required.' });

		await db
			.delete(transactionGroupTable)
			.where(and(eq(transactionGroupTable.id, id), eq(transactionGroupTable.userId, userId)));
		return { message: 'Group deleted.' };
	},

	import: async ({ request, locals }) => {
		try {
			const formData = await request.formData();
			const transactionsRaw = formData.get('transactions');
			if (typeof transactionsRaw !== 'string') {
				return { status: 400, body: { message: 'Invalid transactions data.' } };
			}
			const transactions = JSON.parse(transactionsRaw);
			if (!Array.isArray(transactions) || transactions.length === 0) {
				return { status: 400, body: { message: 'No transactions provided.' } };
			}

			const userId = locals.user?.id!;
			const userAccounts = await db
				.select({ id: accountTable.id })
				.from(accountTable)
				.where(eq(accountTable.userId, userId));
			const ownedAccountIds = new Set(userAccounts.map((a) => a.id));
			if (transactions.some((t) => !ownedAccountIds.has(Number(t.accountId)))) {
				return fail(400, { message: 'One or more transactions reference an invalid account.' });
			}

			await db.insert(transactionTable).values(
				transactions.map((t) => {
					const meta = inferTransactionMeta(t.notes ?? '', Number(t.amount) || 0);
					return {
						amount: t.amount,
						accountId: Number(t.accountId),
						userId,
						createdAt: parseDMY(t.date),
						notes: t.notes,
						tag: meta.tag,
						excludeFromCashflow: meta.excludeFromCashflow,
						source: 'csv' as const
					};
				})
			);
			return { message: `Imported ${transactions.length} transactions successfully.` };
		} catch (e) {
			return fail(500, { message: `Error importing transactions: ${e}` });
		}
	}
};

function parseDMY(dmy: string) {
	const [day, month, year] = dmy.split('/');
	return new Date(`20${year}-${month}-${day}`);
}
