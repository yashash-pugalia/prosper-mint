import { db } from '#lib/server/db.ts';
import { userTable } from '#lib/server/schema.ts';
import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

export const actions = {
	update: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const name = formData.get('name')?.toString().trim();
		const dobRaw = formData.get('dob')?.toString().trim() || null;
		const phoneRaw = formData.get('phone')?.toString().trim() || null;
		const customerIdRaw = formData.get('customerId')?.toString().trim() || null;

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
				.set({ name, dob: dobRaw, phone: phoneRaw, customerId: customerIdRaw })
				.where(eq(userTable.id, userId));
			return { message: 'Profile updated' };
		} catch (e) {
			console.error('Error updating profile:', e);
			return fail(500, { message: 'Failed to update profile.' });
		}
	}
};
