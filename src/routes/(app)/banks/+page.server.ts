import { db } from '$lib/server/db';
import { accountTable } from '$lib/server/schema';
import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

export const actions = {
	add: async ({ request, locals }) => {
		const formData = await request.formData();

		const userId = locals.user?.id!;
		const institution = formData.get('institution')?.toString().toUpperCase();
		const accountNo = formData.get('accountNo')?.toString().toUpperCase();
		const swift = formData.get('swift')?.toString().toUpperCase();
		const ifsc = formData.get('ifsc')?.toString().toUpperCase();
		// current user as holder name in future

		if (!institution || !accountNo)
			return fail(400, { message: 'Institution and Account No are required' });

		try {
			await db.insert(accountTable).values({
				userId,
				type: 'savings',
				institution,
				accountNo,
				swift,
				ifsc
			});
			return { message: 'Account added successfully' };
		} catch (e) {
			return fail(500, { message: `Error adding Account: ${e}` });
		}
	},

	// yet to be tested
	update: async ({ request, locals }) => {
		const formData = await request.formData();

		const id = Number(formData.get('id'));
		const institution = formData.get('institution')?.toString().toUpperCase();
		const accountNo = formData.get('accountNo')?.toString().toUpperCase();
		const swift = formData.get('swift')?.toString().toUpperCase();
		const ifsc = formData.get('ifsc')?.toString().toUpperCase();

		try {
			await db
				.update(accountTable)
				.set({ institution, accountNo, swift, ifsc })
				.where(and(eq(accountTable.id, id), eq(accountTable.userId, locals.user?.id!)));
			return { message: 'Account details updated successfully' };
		} catch (e) {
			return fail(500, { message: `Error updating Account Details: ${e}` });
		}
	},

	delete: async ({ request, locals }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Account id is required.' });

		try {
			await db
				.delete(accountTable)
				.where(and(eq(accountTable.id, id), eq(accountTable.userId, locals.user?.id!)));

			return { message: 'Account deleted successfully' };
		} catch (e) {
			return fail(500, { message: `Error deleting Account: ${e}` });
		}
	}
};
