import { db } from './db';
import { accountTable, customEntryTable, investmentTable, netWorthSnapshotTable } from './schema';
import { asc, eq, sql } from 'drizzle-orm';

export interface NetWorthBreakdown {
	liquid: number;
	investments: number;
	customAssets: number;
	debt: number;
	totalAssets: number;
	netWorth: number;
	snapshots: {
		date: string;
		netWorth: number;
		liquid: number;
		investments: number;
		debt: number;
	}[];
}

export async function computeAndSnapshotNetWorth(
	userId: number,
	stockPrices: Map<string, number> = new Map()
): Promise<NetWorthBreakdown> {
	const [accounts, investments, customEntries] = await Promise.all([
		db.select().from(accountTable).where(eq(accountTable.userId, userId)),
		db.select().from(investmentTable).where(eq(investmentTable.userId, userId)),
		db.select().from(customEntryTable).where(eq(customEntryTable.userId, userId))
	]);

	const activeAccounts = accounts.filter((a) => a.includeInNetWorth && !a.isClosed);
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
	const netWorth = totalAssets - debt;

	const today = new Date().toISOString().slice(0, 10);
	await db
		.insert(netWorthSnapshotTable)
		.values({
			userId,
			date: today,
			liquid: Math.round(liquid),
			investments: Math.round(invTotal + customAssets),
			debt,
			netWorth
		})
		.onConflictDoUpdate({
			target: [netWorthSnapshotTable.userId, netWorthSnapshotTable.date],
			set: {
				liquid: Math.round(liquid),
				investments: Math.round(invTotal + customAssets),
				debt,
				netWorth
			}
		});

	const snapshots = await db
		.select({
			date: sql<string>`to_char(${netWorthSnapshotTable.date}, 'YYYY-MM-DD')`,
			netWorth: netWorthSnapshotTable.netWorth,
			liquid: netWorthSnapshotTable.liquid,
			investments: netWorthSnapshotTable.investments,
			debt: netWorthSnapshotTable.debt
		})
		.from(netWorthSnapshotTable)
		.where(eq(netWorthSnapshotTable.userId, userId))
		.orderBy(asc(netWorthSnapshotTable.date));

	return {
		liquid: Math.round(liquid),
		investments: Math.round(invTotal),
		customAssets: Math.round(customAssets),
		debt,
		totalAssets,
		netWorth,
		snapshots: snapshots.slice(-30)
	};
}
