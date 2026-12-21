import { eq } from "drizzle-orm";
import { db } from "./db";
import { accountTable } from "./schema";

export interface NetWorthTotals {
  liquid: number;
  debt: number;
  totalAssets: number;
  netWorth: number;
}

export function calculateNetWorthBreakdown(
  accounts: {
    type: string;
    balance: number | null;
    includeInNetWorth: boolean;
    status: string;
  }[],
): NetWorthTotals {
  const activeAccounts = accounts.filter(
    (a) => a.includeInNetWorth && a.status !== "closed",
  );
  const liquid = activeAccounts
    .filter((a) => a.type !== "credit")
    .reduce((s, a) => s + (a.balance || 0), 0);

  const cardDebt = activeAccounts
    .filter((a) => a.type === "credit")
    .reduce((s, a) => s + Math.max(0, a.balance || 0), 0);

  const totalAssets = Math.round(liquid);
  const debt = Math.round(cardDebt);

  return {
    liquid: Math.round(liquid),
    debt,
    totalAssets,
    netWorth: totalAssets - debt,
  };
}

export async function getNetWorth(userId: number): Promise<NetWorthTotals> {
  const accounts = await db
    .select()
    .from(accountTable)
    .where(eq(accountTable.userId, userId));
  return calculateNetWorthBreakdown(accounts);
}
