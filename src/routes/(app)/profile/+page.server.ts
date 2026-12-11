import { db } from '#lib/server/db.ts';
import {
	gmailConnectionTable,
	investmentTable,
	transactionGroupTable,
	transactionTable,
	userTable
} from '#lib/server/schema.ts';
import { fail } from '@sveltejs/kit';
import { count, eq, sql } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const userId = locals.user?.id;
	if (!userId) {
		return {
			investmentCount: 0,
			groupCount: 0,
			gmailConnections: [],
			txnStats: { total: 0, tagged: 0, withMerchant: 0 }
		};
	}

	const [[inv], [grp], gmailConnections, [txnStats]] = await Promise.all([
		db.select({ count: count() }).from(investmentTable).where(eq(investmentTable.userId, userId)),
		db
			.select({ count: count() })
			.from(transactionGroupTable)
			.where(eq(transactionGroupTable.userId, userId)),
		db
			.select({
				id: gmailConnectionTable.id,
				email: gmailConnectionTable.email,
				status: gmailConnectionTable.status
			})
			.from(gmailConnectionTable)
			.where(eq(gmailConnectionTable.userId, userId)),
		db
			.select({
				total: count(),
				tagged: sql<number>`count(*) filter (where ${transactionTable.tag} is not null and ${transactionTable.tag} <> '')::int`,
				withMerchant: sql<number>`count(*) filter (where ${transactionTable.merchant} is not null and ${transactionTable.merchant} <> '')::int`
			})
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
	]);

	return {
		investmentCount: inv?.count ?? 0,
		groupCount: grp?.count ?? 0,
		gmailConnections,
		txnStats: txnStats ?? { total: 0, tagged: 0, withMerchant: 0 }
	};
};

export const actions = {
	update: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const name = formData.get('name')?.toString().trim();
		const dobRaw = formData.get('dob')?.toString().trim() || null;
		const phoneRaw = formData.get('phone')?.toString().trim() || null;

		if (!name) return fail(400, { message: 'Name is required.' });
		if (dobRaw) {
			const parsedDob = /^\d{4}-\d{2}-\d{2}$/.test(dobRaw) ? new Date(`${dobRaw}T00:00:00Z`) : null;
			if (
				!parsedDob ||
				Number.isNaN(parsedDob.getTime()) ||
				parsedDob.toISOString().slice(0, 10) !== dobRaw
			) {
				return fail(400, { message: 'Invalid DOB format.' });
			}
		}
		if (phoneRaw && phoneRaw.replace(/\D/g, '').length < 5) {
			return fail(400, { message: 'Enter at least the last 5 digits of your mobile number.' });
		}

		try {
			await db
				.update(userTable)
				.set({ name, dob: dobRaw, phone: phoneRaw })
				.where(eq(userTable.id, userId));
			return { message: 'Profile updated' };
		} catch (e) {
			console.error('Error updating profile:', e);
			return fail(500, { message: 'Failed to update profile.' });
		}
	}
};
