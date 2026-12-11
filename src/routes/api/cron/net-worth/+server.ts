import { verifyCronRequest } from '#lib/server/cronAuth.ts';
import { snapshotAllUsersNetWorth } from '#lib/server/netWorth.ts';
import { buildStockPricesMap, getNseData } from '#lib/server/nse.ts';
import type { RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler = async ({ request }) => {
	const authError = verifyCronRequest(request);
	if (authError) return authError;

	const nseData = await getNseData();
	const stockPrices = buildStockPricesMap(nseData);
	const result = await snapshotAllUsersNetWorth(stockPrices);

	return Response.json(result);
};
