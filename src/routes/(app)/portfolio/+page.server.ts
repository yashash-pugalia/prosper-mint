import { db } from '#lib/server/db.ts';
import { getNetWorth } from '#lib/server/netWorth.ts';
import { buildStockPricesMap, getNseData } from '#lib/server/nse.ts';
import { customEntryTable, investmentTable } from '#lib/server/schema.ts';
import { fail } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';

export const load = async ({ locals }) => {
	const userId = locals.user?.id!;
	const res = await getNseData();
	const allStocks = res.data
		.filter((s) => s.symbol !== 'NIFTY TOTAL MARKET')
		.map((s) => ({
			prevClose: s.previousClose,
			symbol: s.symbol,
			companyName: s.meta.companyName,
			chart365dPath: s.chart365dPath
		}));

	const stockPrices = buildStockPricesMap(res);

	const [rawInvestments, customEntries, netWorth] = await Promise.all([
		db.select().from(investmentTable).where(eq(investmentTable.userId, userId)),
		db
			.select()
			.from(customEntryTable)
			.where(eq(customEntryTable.userId, userId))
			.orderBy(desc(customEntryTable.createdAt)),
		getNetWorth(userId, stockPrices)
	]);

	const investments = rawInvestments.map((e) => {
		const stock = allStocks.find((s) => s.symbol === e.name);
		if (e.type === 'stocks') {
			return {
				...e,
				companyName: stock?.companyName || e.name,
				prevClose: stock?.prevClose || e.amount,
				chart365dPath: stock?.chart365dPath || ''
			};
		}
		if (e.type === 'mf') {
			return {
				...e,
				companyName: e.name,
				prevClose: e.amount,
				chart365dPath: ''
			};
		}
		// FD compound/simple estimate using stored interestRate (default 7%)
		const rate = e.interestRate ?? 7;
		const maturityAmount = e.amount + (e.amount * rate * e.quantity) / 100;
		return {
			...e,
			companyName: e.name,
			prevClose: maturityAmount,
			chart365dPath: ''
		};
	});

	return { investments, allStocks, customEntries, netWorth };
};

function isValidDateOrNull(raw: string | null): boolean {
	if (!raw) return true;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
	const d = new Date(`${raw}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw;
}

export const actions = {
	add: async ({ request, locals }) => {
		const formData = await request.formData();

		const userId = locals.user?.id!;
		const name = formData.get('name')?.toString().trim();
		const amount = parseFloat(formData.get('amount')?.toString() || '0');
		const type = formData.get('type')?.toString() ?? 'stocks';
		if (type !== 'stocks' && type !== 'mf' && type !== 'fd')
			return fail(400, { message: 'Invalid investment type' });
		const quantity = Number(formData.get('quantity')?.toString() || '1');
		const institution = formData.get('institution')?.toString().trim() || null;
		const rateRaw = formData.get('interestRate')?.toString();
		const interestRate = rateRaw ? parseFloat(rateRaw) : null;
		const maturityDate = formData.get('maturityDate')?.toString().trim() || null;

		if (
			!name ||
			!userId ||
			!Number.isFinite(amount) ||
			amount <= 0 ||
			!Number.isFinite(quantity) ||
			quantity <= 0 ||
			(type !== 'mf' && !Number.isInteger(quantity))
		)
			return fail(400, { message: 'Valid name, positive amount, and quantity are required' });
		if (!isValidDateOrNull(maturityDate)) return fail(400, { message: 'Invalid maturity date.' });

		try {
			await db.insert(investmentTable).values({
				amount,
				userId,
				name,
				type,
				quantity,
				institution,
				interestRate,
				maturityDate
			});
			return { message: 'Investment added successfully' };
		} catch (e) {
			return fail(500, { message: `Error adding to portfolio: ${e}` });
		}
	},

	renewFd: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'FD id is required.' });

		const [fd] = await db
			.select()
			.from(investmentTable)
			.where(and(eq(investmentTable.id, id), eq(investmentTable.userId, userId)));
		if (!fd || fd.type !== 'fd') return fail(404, { message: 'FD not found.' });

		const rate = fd.interestRate ?? 7;
		const maturedAmount = Math.round(fd.amount + (fd.amount * rate * fd.quantity) / 100);
		const nextMaturity = fd.maturityDate ? new Date(fd.maturityDate) : new Date();
		nextMaturity.setFullYear(nextMaturity.getFullYear() + Math.max(1, fd.quantity));

		await db
			.update(investmentTable)
			.set({
				amount: maturedAmount,
				maturityDate: nextMaturity.toISOString().slice(0, 10)
			})
			.where(and(eq(investmentTable.id, id), eq(investmentTable.userId, userId)));

		return {
			message: `Renewed FD for ${fd.quantity} year(s) at ₹${maturedAmount.toLocaleString('en-IN')}.`
		};
	},

	delete: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Investment id is required.' });

		try {
			await db
				.delete(investmentTable)
				.where(and(eq(investmentTable.id, id), eq(investmentTable.userId, userId)));
			return { message: 'Removed from portfolio' };
		} catch (e) {
			return fail(500, { message: `Error deleting portfolio: ${e}` });
		}
	},

	addCustomEntry: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const kind = formData.get('kind')?.toString() === 'liability' ? 'liability' : 'asset';
		const category = formData.get('category')?.toString().trim() || 'Other';
		const name = formData.get('name')?.toString().trim();
		const amount = parseFloat(formData.get('amount')?.toString() || '0');
		const institution = formData.get('institution')?.toString().trim() || null;
		const renewalDate = formData.get('renewalDate')?.toString().trim() || null;
		const notes = formData.get('notes')?.toString().trim() || null;

		if (!name || !Number.isFinite(amount) || amount < 0) {
			return fail(400, { message: 'Valid name and non-negative amount are required.' });
		}
		if (!isValidDateOrNull(renewalDate)) {
			return fail(400, { message: 'Invalid renewal date.' });
		}

		await db.insert(customEntryTable).values({
			userId,
			kind,
			category,
			name,
			amount,
			institution,
			renewalDate,
			notes
		});

		return { message: `Added ${category}: ${name}` };
	},

	updateCustomEntry: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		const amount = parseFloat(formData.get('amount')?.toString() || '0');
		const name = formData.get('name')?.toString().trim();
		if (!id || !name || Number.isNaN(amount)) {
			return fail(400, { message: 'Invalid entry update.' });
		}

		await db
			.update(customEntryTable)
			.set({ name, amount })
			.where(and(eq(customEntryTable.id, id), eq(customEntryTable.userId, userId)));

		return { message: 'Entry updated.' };
	},

	deleteCustomEntry: async ({ request, locals }) => {
		const userId = locals.user?.id!;
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Entry id is required.' });

		await db
			.delete(customEntryTable)
			.where(and(eq(customEntryTable.id, id), eq(customEntryTable.userId, userId)));
		return { message: 'Entry deleted.' };
	}
};
