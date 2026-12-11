export interface StocksResponse {
	data: {
		previousClose: number;
		symbol: string;
		chart365dPath: string;
		meta: { companyName: string };
	}[];
}

let cachedStocks: { at: number; data: StocksResponse } | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000;

export const getNseData = async (): Promise<StocksResponse> => {
	if (cachedStocks && Date.now() - cachedStocks.at < CACHE_TTL_MS) {
		return cachedStocks.data;
	}

	const userAgent =
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
	const quotesUrl = 'https://www.nseindia.com/get-quotes/equity?symbol=TCS';
	const apiUrl = 'https://www.nseindia.com/api/equity-stockIndices?index=NIFTY%20TOTAL%20MARKET';

	try {
		const quotesRes = await fetch(quotesUrl, {
			signal: AbortSignal.timeout(4000),
			headers: {
				'User-Agent': userAgent,
				Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
				Referer: 'https://www.nseindia.com/'
			}
		});

		const setCookie = quotesRes.headers.get('set-cookie');
		const cookie = setCookie
			? setCookie
					.split(',')
					.map((c) => c.split(';')[0])
					.join('; ')
			: '';

		const apiRes = await fetch(apiUrl, {
			signal: AbortSignal.timeout(4000),
			headers: {
				'User-Agent': userAgent,
				Accept: 'application/json',
				Referer: 'https://www.nseindia.com/',
				Cookie: cookie
			}
		});

		if (!apiRes.ok) throw new Error('NSE API error: ' + apiRes.status);
		const res: StocksResponse = await apiRes.json();
		cachedStocks = { at: Date.now(), data: res };
		return res;
	} catch (error) {
		console.error('NSE fetch skipped:', error);
		return cachedStocks?.data ?? { data: [] };
	}
};

export function buildStockPricesMap(res: StocksResponse): Map<string, number> {
	return new Map(
		res.data
			.filter((s) => s.symbol !== 'NIFTY TOTAL MARKET')
			.map((s) => [s.symbol, s.previousClose])
	);
}
