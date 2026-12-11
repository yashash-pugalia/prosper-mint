export interface RecurringCandidate {
	merchant: string;
	amount: number;
	cadence: 'Monthly' | 'Periodic';
	lastDate: Date;
	nextDueDate: Date;
	count: number;
	tag: string | null;
}

export interface DiscoveredRecurring {
	merchant: string;
	amount: number;
	cadence: 'Monthly' | 'Periodic';
	nextDueDate: string; // YYYY-MM-DD
	count: number;
	tag: string | null;
}

export function normalizeRecurringMerchant(merchant: string): string {
	return merchant.trim().toUpperCase();
}

export function filterNewRecurringCandidates(
	candidates: RecurringCandidate[],
	existingMerchants: string[]
): RecurringCandidate[] {
	const saved = new Set(existingMerchants.map(normalizeRecurringMerchant).filter(Boolean));
	return candidates.filter((c) => !saved.has(normalizeRecurringMerchant(c.merchant)));
}

export function formatRecurringShortDate(isoDate: string): string {
	const d = new Date(`${isoDate}T00:00:00`);
	if (Number.isNaN(d.getTime())) return isoDate;
	return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function detectRecurringTransactions<
	T extends {
		amount: number;
		merchant: string | null;
		createdAt: Date;
		tag: string | null;
		excludeFromCashflow?: boolean;
	}
>(transactions: T[]): RecurringCandidate[] {
	const byMerchant = new Map<string, T[]>();

	for (const t of transactions) {
		if (t.amount >= 0 || t.excludeFromCashflow || !t.merchant?.trim()) continue;
		const key = t.merchant.trim().toUpperCase();
		const arr = byMerchant.get(key) ?? [];
		arr.push(t);
		byMerchant.set(key, arr);
	}

	const results: RecurringCandidate[] = [];

	for (const [, items] of byMerchant) {
		if (items.length < 2) continue;
		const sorted = [...items].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
		const intervals: number[] = [];
		for (let i = 1; i < sorted.length; i++) {
			const days = (sorted[i].createdAt.getTime() - sorted[i - 1].createdAt.getTime()) / 86_400_000;
			if (days >= 1) intervals.push(days);
		}
		if (intervals.length === 0) continue;

		const avgDays = intervals.reduce((a, b) => a + b, 0) / intervals.length;
		const isMonthly = avgDays >= 20 && avgDays <= 40;
		const sameAmount = sorted.every(
			(t) =>
				Math.abs(Math.abs(t.amount) - Math.abs(sorted[0].amount)) <=
				Math.abs(sorted[0].amount) * 0.15
		);
		if (!isMonthly && !sameAmount) continue;

		const last = sorted[sorted.length - 1];
		const stepDays = isMonthly ? 30 : Math.round(avgDays);
		const nextDueDate = new Date(last.createdAt.getTime() + stepDays * 86_400_000);

		results.push({
			merchant: last.merchant!.trim(),
			amount: Math.abs(last.amount),
			cadence: isMonthly ? 'Monthly' : 'Periodic',
			lastDate: last.createdAt,
			nextDueDate,
			count: sorted.length,
			tag: last.tag
		});
	}

	return results.sort((a, b) => a.nextDueDate.getTime() - b.nextDueDate.getTime());
}
