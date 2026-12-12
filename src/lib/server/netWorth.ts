import { db } from './db';
import {
	accountTable,
	customEntryTable,
	investmentTable,
	netWorthSnapshotTable,
	userTable
} from './schema';
import { asc, eq, sql } from 'drizzle-orm';

export interface NetWorthTotals {
	liquid: number;
	investments: number;
	customAssets: number;
	debt: number;
	totalAssets: number;
	netWorth: number;
}

export interface NetWorthBreakdown extends NetWorthTotals {
	snapshots: {
		date: string;
		netWorth: number;
		liquid: number;
		investments: number;
		debt: number;
	}[];
}

export function calculateNetWorthBreakdown(
	accounts: {
		type: string;
		balance: number | null;
		includeInNetWorth: boolean;
		status: string;
	}[],
	investments: { type: string; name: string; quantity: number; amount: number }[],
	customEntries: { kind: string; amount: number | null }[],
	stockPrices: Map<string, number> = new Map()
): NetWorthTotals {
	const activeAccounts = accounts.filter((a) => a.includeInNetWorth && a.status !== 'closed');
	const liquid = activeAccounts
		.filter((a) => a.type !== 'credit')
		.reduce((s, a) => s + (a.balance || 0), 0);

	const cardDebt = activeAccounts
		.filter((a) => a.type === 'credit')
		.reduce((s, a) => s + Math.max(0, a.balance || 0), 0);

	const invTotal = investments.reduce((sum, inv) => {
		if (inv.type === 'stocks') {
			const price = stockPrices.get(inv.name) ?? inv.amount;
			return sum + inv.quantity * price;
		}
		if (inv.type === 'mf') {
			return sum + inv.quantity * inv.amount;
		}
		// fd
		return sum + inv.amount;
	}, 0);

	const customAssets = customEntries
		.filter((e) => e.kind === 'asset')
		.reduce((s, e) => s + (e.amount || 0), 0);

	const customLiabilities = customEntries
		.filter((e) => e.kind === 'liability')
		.reduce((s, e) => s + (e.amount || 0), 0);

	const totalAssets = Math.round(liquid + invTotal + customAssets);
	const debt = Math.round(cardDebt + customLiabilities);

	return {
		liquid: Math.round(liquid),
		investments: Math.round(invTotal),
		customAssets: Math.round(customAssets),
		debt,
		totalAssets,
		netWorth: totalAssets - debt
	};
}

export async function getNetWorth(
	userId: number,
	stockPrices: Map<string, number> = new Map()
): Promise<NetWorthBreakdown> {
	const [accounts, investments, customEntries, snapshots] = await Promise.all([
		db.select().from(accountTable).where(eq(accountTable.userId, userId)),
		db.select().from(investmentTable).where(eq(investmentTable.userId, userId)),
		db.select().from(customEntryTable).where(eq(customEntryTable.userId, userId)),
		db
			.select({
				date: sql<string>`to_char(${netWorthSnapshotTable.date}, 'YYYY-MM-DD')`,
				netWorth: netWorthSnapshotTable.netWorth,
				liquid: netWorthSnapshotTable.liquid,
				investments: netWorthSnapshotTable.investments,
				debt: netWorthSnapshotTable.debt
			})
			.from(netWorthSnapshotTable)
			.where(eq(netWorthSnapshotTable.userId, userId))
			.orderBy(asc(netWorthSnapshotTable.date))
	]);

	return {
		...calculateNetWorthBreakdown(accounts, investments, customEntries, stockPrices),
		snapshots: snapshots.slice(-30)
	};
}

function groupByUserId<T extends { userId: number }>(rows: T[]): Map<number, T[]> {
	const grouped = new Map<number, T[]>();
	for (const row of rows) {
		const list = grouped.get(row.userId);
		if (list) list.push(row);
		else grouped.set(row.userId, [row]);
	}
	return grouped;
}

export async function snapshotAllUsersNetWorth(
	stockPrices: Map<string, number> = new Map(),
	date = new Date().toISOString().slice(0, 10)
): Promise<{ snapshotted: number; date: string }> {
	const [users, accounts, investments, customEntries] = await Promise.all([
		db.select({ id: userTable.id }).from(userTable),
		db.select().from(accountTable),
		db.select().from(investmentTable),
		db.select().from(customEntryTable)
	]);

	if (users.length === 0) return { snapshotted: 0, date };

	const accountsByUser = groupByUserId(accounts);
	const investmentsByUser = groupByUserId(investments);
	const customByUser = groupByUserId(customEntries);

	const rows = users.map(({ id: userId }) => {
		const breakdown = calculateNetWorthBreakdown(
			accountsByUser.get(userId) ?? [],
			investmentsByUser.get(userId) ?? [],
			customByUser.get(userId) ?? [],
			stockPrices
		);
		return {
			userId,
			date,
			liquid: breakdown.liquid,
			investments: breakdown.investments + breakdown.customAssets,
			debt: breakdown.debt,
			netWorth: breakdown.netWorth
		};
	});

	await db
		.insert(netWorthSnapshotTable)
		.values(rows)
		.onConflictDoUpdate({
			target: [netWorthSnapshotTable.userId, netWorthSnapshotTable.date],
			set: {
				liquid: sql`excluded."liquid"`,
				investments: sql`excluded."investments"`,
				debt: sql`excluded."debt"`,
				netWorth: sql`excluded."netWorth"`
			}
		});

	return { snapshotted: rows.length, date };
}
