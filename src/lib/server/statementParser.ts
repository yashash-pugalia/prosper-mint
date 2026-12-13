import { inferTransactionMeta } from '#lib/categories.ts';
import { inferInstitutionFromSender } from './pdfPasswords';

export interface ParsedTransaction {
	date: string; // ISO string
	description: string;
	merchant: string;
	amount: number; // negative = debit, positive = credit
	tag?: string | null;
	excludeFromCashflow?: boolean;
}

export interface ParsedAccountCandidate {
	type: 'savings' | 'credit';
	institution: string;
	accountNo: string; // last 4 digits for cards / masked accounts
	ifsc?: string | null;
	balance: number;
	creditLimit: number | null;
	availableLimit: number | null;
	productName: string | null;
	minimumDue: number | null;
	dueDate: string | null; // YYYY-MM-DD
	statementDate: string | null; // YYYY-MM-DD
	periodStart?: string | null; // YYYY-MM-DD (bank statements)
	label: string;
	sourceSubject: string;
	unsupported?: boolean;
	transactions: ParsedTransaction[];
}

const MONTHS: Record<string, string> = {
	JAN: '01',
	FEB: '02',
	MAR: '03',
	APR: '04',
	MAY: '05',
	JUN: '06',
	JUL: '07',
	AUG: '08',
	SEP: '09',
	OCT: '10',
	NOV: '11',
	DEC: '12'
};

function parseIndianNumber(raw: string): number {
	return Number(raw.replace(/,/g, '')) || 0;
}

function isValidYmd(yyyy: string, mm: string, dd: string): boolean {
	const y = Number(yyyy);
	const m = Number(mm);
	const d = Number(dd);
	if (m < 1 || m > 12 || d < 1 || d > 31) return false;
	const dt = new Date(Date.UTC(y, m - 1, d));
	return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const FULL_MONTHS: Record<string, string> = {
	JANUARY: '01',
	FEBRUARY: '02',
	MARCH: '03',
	APRIL: '04',
	MAY: '05',
	JUNE: '06',
	JULY: '07',
	AUGUST: '08',
	SEPTEMBER: '09',
	OCTOBER: '10',
	NOVEMBER: '11',
	DECEMBER: '12'
};

function expandYear(rawYear: string): string {
	return rawYear.length === 2 ? `${Number(rawYear) >= 70 ? '19' : '20'}${rawYear}` : rawYear;
}

/** Parses DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY, DD MMM YYYY, DD/MMM/YYYY, DD-MMM-YY, or Month D, YYYY into YYYY-MM-DD. */
export function parseStatementDate(raw?: string | null): string | null {
	if (!raw) return null;
	const numeric = raw.match(/\b(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})\b/);
	if (numeric) {
		const [, dd, mm, rawYear] = numeric;
		const yyyy = expandYear(rawYear);
		return isValidYmd(yyyy, mm, dd) ? `${yyyy}-${mm}-${dd}` : null;
	}
	const named = raw.match(/\b(\d{1,2})[\s\/\-]+([A-Za-z]{3})[a-z]*[\s,\/\-]+(\d{2,4})\b/);
	if (named) {
		const dd = named[1].padStart(2, '0');
		const mm = MONTHS[named[2].toUpperCase()];
		const yyyy = expandYear(named[3]);
		if (mm && isValidYmd(yyyy, mm, dd)) return `${yyyy}-${mm}-${dd}`;
	}
	const monthFirst = raw.match(/\b([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\b/);
	if (monthFirst) {
		const mm = FULL_MONTHS[monthFirst[1].toUpperCase()] ?? MONTHS[monthFirst[1].slice(0, 3).toUpperCase()];
		const dd = monthFirst[2].padStart(2, '0');
		if (mm && isValidYmd(monthFirst[3], mm, dd)) return `${monthFirst[3]}-${mm}-${dd}`;
	}
	return null;
}

function buildTxn(date: string, rawDesc: string, amount: number): ParsedTransaction {
	const description = rawDesc.replace(/\s+/g, ' ').trim();
	const merchant = description.replace(/\s*\(Ref#\s*[^)]+\)\s*$/i, '').trim() || description;
	const meta = inferTransactionMeta(description, amount);
	return {
		date,
		description,
		merchant,
		amount,
		tag: meta.tag,
		excludeFromCashflow: meta.excludeFromCashflow
	};
}

function parseHdfcTransactions(text: string): ParsedTransaction[] {
	const results: ParsedTransaction[] = [];
	const txnRegex =
		/(\d{2})\/(\d{2})\/(\d{4})\|\s*(\d{2}):(\d{2})\s+([\s\S]+?)\s+(\+\s+)?[C₹]\s*([\d,]+\.\d{2})\b/g;

	for (const match of text.matchAll(txnRegex)) {
		const [, dd, mm, yyyy, hh, min, rawDesc, plusSign, rawAmt] = match;
		const absAmount = parseIndianNumber(rawAmt);
		if (!absAmount || !isValidYmd(yyyy, mm, dd)) continue;
		const parsedDate = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:00+05:30`);
		if (Number.isNaN(parsedDate.getTime())) continue;
		const amount = plusSign ? absAmount : -absAmount;
		results.push(buildTxn(parsedDate.toISOString(), rawDesc, amount));
	}
	return results;
}

function parseGenericStatementTransactions(text: string): ParsedTransaction[] {
	const results: ParsedTransaction[] = [];
	// Matches DD/MM/YYYY or DD-MM-YYYY or DD MMM YYYY followed by description and amount + optional Cr/CR/+
	const txnRegex =
		/\b(\d{2}[\/\-]\d{2}[\/\-]\d{4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})\b\s+([^\n]{3,120}?)\s+(?:INR|Rs\.?|₹|C)?\s*([\d,]+\.\d{2})\s*(CR|Cr|DR|Dr|\+)?\b/g;

	for (const match of text.matchAll(txnRegex)) {
		const [, rawDate, rawDesc, rawAmt, indicator] = match;
		if (/TOTAL|LIMIT|MINIMUM|PAYMENT DUE|OPENING|CLOSING/i.test(rawDesc)) continue;
		const isoDate = parseStatementDate(rawDate);
		const absAmount = parseIndianNumber(rawAmt);
		if (!isoDate || !absAmount) continue;

		const isCredit = indicator?.toUpperCase() === 'CR' || indicator === '+';
		const amount = isCredit ? absAmount : -absAmount;
		const date = new Date(`${isoDate}T12:00:00+05:30`).toISOString();
		results.push(buildTxn(date, rawDesc, amount));
	}
	return results;
}

function extractAmountAfterLabel(text: string, pattern: RegExp): number | null {
	const match = text.match(pattern);
	if (!match?.[1]) return null;
	return parseIndianNumber(match[1]);
}

function extractDateAfterLabel(text: string, pattern: RegExp): string | null {
	const match = text.match(pattern);
	return parseStatementDate(match?.[1]);
}

/** Parses HDFC Credit Card e-statement PDF text into account details & transactions. */
export function parseHdfcCreditCardStatement(
	text: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch =
		text.match(/Credit Card No\.[\s\S]{0,120}?\b\d{4,6}[X*]{4,10}(\d{4})\b/i) ??
		text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
	if (!cardMatch) return null;

	const accountNo = cardMatch[1];

	let creditLimit: number | null = null;
	let availableLimit: number | null = null;
	const limitMatch = text.match(
		/TOTAL CREDIT LIMIT[\s\S]{0,120}?AVAILABLE CASH LIMIT\s+[C₹]?\s*([\d,]+(?:\.\d+)?)\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i
	);
	if (limitMatch) {
		creditLimit = parseIndianNumber(limitMatch[1]);
		availableLimit = parseIndianNumber(limitMatch[2]);
	}

	const balance =
		extractAmountAfterLabel(text, /TOTAL AMOUNT DUE\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i) ?? 0;
	const minimumDue = extractAmountAfterLabel(
		text,
		/MINIMUM(?: AMOUNT)? DUE\s+[C₹]?\s*([\d,]+(?:\.\d+)?)/i
	);
	const dueDate = extractDateAfterLabel(
		text,
		/(?:PAYMENT )?DUE DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]{3}\s+[0-9]{4})/i
	);
	const statementDate = extractDateAfterLabel(
		text,
		/STATEMENT DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]{3}\s+[0-9]{4})/i
	);

	const productNameMatch =
		text.match(/([A-Za-z0-9+&\- ]+?)\s+Credit Card\s+Statement/i) ??
		sourceSubject.match(/-\s*([A-Za-z0-9+&\- ]+?)\s+Credit Card/i) ??
		text.match(/([A-Za-z0-9+& ]+?)\s+HDFC Bank\s+Credit Card/i);
	const cleanedProductName = productNameMatch?.[1]
		?.replace(/HDFC\s*Bank/gi, '')
		.replace(/^[\s\-–:]+|[\s\-–:]+$/g, '')
		.trim();
	const productName = cleanedProductName || 'HDFC Card';
	const label = `${productName} Credit Card`.trim();

	return {
		type: 'credit',
		institution: 'HDFC BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label,
		sourceSubject,
		transactions: parseHdfcTransactions(text)
	};
}

/** Parses IndusInd Bank Credit Card e-statement PDF text. */
export function parseIndusIndCreditCardStatement(
	text: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch = text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
	if (!cardMatch) return null;
	const accountNo = cardMatch[1];

	const limitMatch = text.match(
		/\b([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\b/
	);
	const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;
	const availableLimit = limitMatch ? parseIndianNumber(limitMatch[2]) : null;

	const periodMatch = text.match(
		/\d{2}\/\d{2}\/\d{4}\s+To\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/i
	);
	const statementDate = parseStatementDate(periodMatch?.[2] ?? periodMatch?.[1]);

	const stubMatch = text.match(
		/(\d{2}\/\d{2}\/\d{4})\s+([\d,]+\.\d{2})\s*\n\s*\d{4,6}[X*]{4,10}\d{4}/
	);
	const dueDate = parseStatementDate(stubMatch?.[1]);
	const minimumDue = stubMatch ? parseIndianNumber(stubMatch[2]) : null;

	const duesBlock = text.match(
		/\b([\d,]+\.\d{2})\s+(DR|CR)\s*\n\s*([\d,]+\.\d{2})\s*\n\s*[\d,]+\.\d{2}\s*(?:DR|CR)?/i
	);
	const balance = duesBlock
		? duesBlock[2].toUpperCase() === 'CR'
			? 0
			: parseIndianNumber(duesBlock[1])
		: 0;

	const productNameMatch = text.match(/INDUSIND\s+BANK\s+([A-Za-z0-9 ]{2,25}?)\s+CREDIT\s+CARD\s+STATEMENT/i);
	const productName = productNameMatch ? productNameMatch[1].trim() : 'IndusInd Card';

	const transactions: ParsedTransaction[] = [];
	const txnRegex = /^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+\d+\s+([\d,]+\.\d{2})\s+(CR|DR)\b/gm;
	for (const m of text.matchAll(txnRegex)) {
		const isoDate = parseStatementDate(m[1]);
		const absAmt = parseIndianNumber(m[3]);
		if (!isoDate || !absAmt) continue;
		const amount = m[4].toUpperCase() === 'CR' ? absAmt : -absAmt;
		transactions.push(buildTxn(new Date(`${isoDate}T12:00:00+05:30`).toISOString(), m[2], amount));
	}

	return {
		type: 'credit',
		institution: 'INDUSIND BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions
	};
}

/** Parses Axis Bank Credit Card e-statement PDF text. */
export function parseAxisCreditCardStatement(
	text: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch = text.match(/\b\d{4,6}[*X]{4,10}(\d{4})\b/);
	if (!cardMatch) return null;
	const accountNo = cardMatch[1];

	const summaryMatch = text.match(
		/\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d,]+\.\d{2})\s*(Dr|Cr)\s+([\d,]+\.\d{2})\s*(Dr|Cr)/i
	);
	const dueDate = parseStatementDate(summaryMatch?.[1]);
	const statementDate = parseStatementDate(summaryMatch?.[2]);
	const balance = summaryMatch
		? summaryMatch[4].toUpperCase() === 'CR'
			? 0
			: parseIndianNumber(summaryMatch[3])
		: 0;
	const minimumDue = summaryMatch ? parseIndianNumber(summaryMatch[5]) : null;

	const limitMatch = text.match(
		/\d{6}[*X]+\d{4}\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+[\d,]+\.\d{2}/
	);
	const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;
	const availableLimit = limitMatch ? parseIndianNumber(limitMatch[2]) : null;

	const productNameMatch =
		text.match(/([A-Za-z0-9 ]{3,30}?)\s+Credit Card Statement/i) ??
		sourceSubject.match(/Axis Bank\s+([A-Za-z0-9 ]{3,30}?)\s+Credit Card/i);
	const rawName = productNameMatch?.[1]?.trim();
	const productName = rawName && /[A-Za-z]/.test(rawName) ? rawName : 'Axis Card';

	const transactions: ParsedTransaction[] = [];
	const txnSection = text.split(/Account Summary/i)[1]?.split(/\*\*\*\*\s*End of Statement/i)[0] ?? text;
	const txnRegex = /^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s+(Dr|Cr)\b/gm;
	for (const m of txnSection.matchAll(txnRegex)) {
		const isoDate = parseStatementDate(m[1]);
		const absAmt = parseIndianNumber(m[3]);
		if (!isoDate || !absAmt) continue;
		const amount = m[4].toUpperCase() === 'CR' ? absAmt : -absAmt;
		transactions.push(buildTxn(new Date(`${isoDate}T12:00:00+05:30`).toISOString(), m[2], amount));
	}

	return {
		type: 'credit',
		institution: 'AXIS BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions
	};
}

/** Parses IDFC FIRST Bank Credit Card e-statement PDF text. */
export function parseIdfcCreditCardStatement(
	text: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch =
		text.match(/\(([A-Za-z0-9 ]+?)\s+[X*]+(\d{4})\)/i) ??
		text.match(/Card Number:\s*[X*]+\s*(\d{4})\b/i);
	const accountNo = cardMatch?.[2] ?? cardMatch?.[1];
	if (!accountNo || !/^\d{4}$/.test(accountNo)) return null;

	const productName =
		(cardMatch?.[2] ? cardMatch[1].trim() : null) ??
		sourceSubject.match(/Your\s+([A-Za-z0-9 ]+?)\s+Credit Card/i)?.[1]?.trim() ??
		'IDFC FIRST Card';

	const dueMatch = text.match(/Payments\s*&\s*Refunds\s*\n\s*(\d{2}\/[A-Za-z]{3}\/\d{4})/i);
	const dueDate = parseStatementDate(dueMatch?.[1]);

	const stmtDateMatch = text.match(/Statement Date:[\s\S]{0,80}?(\d{2}\/[A-Za-z]{3}\/\d{4})/i);
	const statementDate = parseStatementDate(stmtDateMatch?.[1]);

	const duesMatch = text.match(
		/(?:r|₹|INR|Rs\.?)\s*([\d,]+\.\d{2})\s+(DR|CR)\s*\n\s*Minimum Amount Due\s*\n\s*(?:r|₹|INR|Rs\.?)\s*([\d,]+\.\d{2})\s+(DR|CR)/i
	);
	const balance = duesMatch
		? duesMatch[2].toUpperCase() === 'CR'
			? 0
			: parseIndianNumber(duesMatch[1])
		: 0;
	const minimumDue = duesMatch ? parseIndianNumber(duesMatch[3]) : null;

	const limitMatch = text.match(/Credit Limit\s*\n\s*(?:r|₹|INR|Rs\.?)?\s*([\d,]+(?:\.\d+)?)/i);
	const creditLimit = limitMatch ? parseIndianNumber(limitMatch[1]) : null;

	const transactions: ParsedTransaction[] = [];
	const txnSection = text.split(/Card Number:\s*[X*]+\s*\d{4}/i)[1] ?? '';
	const txnRegex = /\b(\d{2}\s+[A-Za-z]{3}\s+\d{2})\s+([\s\S]{3,160}?)\s+([\d,]+\.\d{2})\s+(DR|CR)\b/g;
	for (const m of txnSection.matchAll(txnRegex)) {
		const isoDate = parseStatementDate(m[1]);
		const absAmt = parseIndianNumber(m[3]);
		if (!isoDate || !absAmt) continue;
		const cleanedDesc = m[2]
			.replace(/\bConvert\b/gi, ' ')
			.replace(/\b[A-Z]{3}\s+[\d,]+\.\d{2}\b/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		const amount = m[4].toUpperCase() === 'CR' ? absAmt : -absAmt;
		transactions.push(buildTxn(new Date(`${isoDate}T12:00:00+05:30`).toISOString(), cleanedDesc, amount));
	}

	return {
		type: 'credit',
		institution: 'IDFC FIRST BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit: null,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions
	};
}

/** Parses Kotak Mahindra Bank Credit Card e-statement PDF text. */
export function parseKotakCreditCardStatement(
	text: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch =
		text.match(/Credit Card\s+[X*]+(\d{4})\b/i) ?? sourceSubject.match(/\b[X*]+(\d{4})\b/);
	if (!cardMatch) return null;
	const accountNo = cardMatch[1];

	const productNameMatch =
		text.match(/Monthly statement for your\s+([A-Za-z0-9 ]+?)\s+Credit Card/i) ??
		sourceSubject.match(/Statement for\s+([A-Za-z0-9 ]+?)\s+Credit Card/i);
	const productName = productNameMatch?.[1]?.trim() || 'Kotak Card';

	const creditLimit = extractAmountAfterLabel(text, /Credit limit\s+₹\s*([\d,]+\.\d{2})/i);
	const availableLimit = extractAmountAfterLabel(
		text,
		/Available Credit limit\s+₹\s*([\d,]+\.\d{2})/i
	);
	const statementDate = extractDateAfterLabel(text, /Billing Date\s+(\d{2}-[A-Za-z]{3}-\d{4})/i);
	const balance =
		extractAmountAfterLabel(text, /Total Amount Due\s*\(TAD\)\s+₹\s*([\d,]+\.\d{2})/i) ?? 0;
	const minimumDue = extractAmountAfterLabel(
		text,
		/Minimum Amount Due\s*\(MAD\)\s+₹\s*([\d,]+\.\d{2})/i
	);
	const dueDate = extractDateAfterLabel(text, /Due Date\s+(\d{2}-[A-Za-z]{3}-\d{4})/i);

	const transactions: ParsedTransaction[] = [];
	const txnSection = text.split(/Transactions Details from/i)[1]?.split(/Total Purchases/i)[0] ?? '';
	const txnRegex = /^(\d{2}-[A-Za-z]{3}-\d{4})\s+(.+?)\s+([\d,]+\.\d{2})(?:\s+(Cr|Dr))?\s*$/gm;
	for (const m of txnSection.matchAll(txnRegex)) {
		const isoDate = parseStatementDate(m[1]);
		const absAmt = parseIndianNumber(m[3]);
		if (!isoDate || !absAmt) continue;
		const amount = m[4]?.toUpperCase() === 'CR' ? absAmt : -absAmt;
		transactions.push(buildTxn(new Date(`${isoDate}T12:00:00+05:30`).toISOString(), m[2], amount));
	}

	return {
		type: 'credit',
		institution: 'KOTAK MAHINDRA BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions
	};
}

/** Parses ICICI Bank Credit Card e-statement PDF text. */
export function parseIciciCreditCardStatement(
	text: string,
	sourceSubject = '',
	filename = ''
): ParsedAccountCandidate | null {
	const cardMatch = text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/);
	if (!cardMatch) return null;
	const accountNo = cardMatch[1];

	const summaryMatch = text.match(
		/[`₹]\s*([\d,]+\.\d{2})\s*\n\s*[`₹]\s*([\d,]+\.\d{2})\s+SPENDS OVERVIEW\s*\n\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})\s*\n\s*([A-Za-z]+\s+\d{1,2},\s*\d{4})/i
	);
	const balance = summaryMatch
		? parseIndianNumber(summaryMatch[1])
		: extractAmountAfterLabel(
				text,
				/TOTAL AMOUNT DUE\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i
			) ?? 0;
	const minimumDue = summaryMatch
		? parseIndianNumber(summaryMatch[2])
		: extractAmountAfterLabel(
				text,
				/MINIMUM AMOUNT DUE\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i
			);
	const statementDate =
		parseStatementDate(summaryMatch?.[3]) ??
		extractDateAfterLabel(text, /STATEMENT DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[A-Za-z]+\s+\d{1,2},\s*\d{4})/i);
	const dueDate =
		parseStatementDate(summaryMatch?.[4]) ??
		extractDateAfterLabel(text, /PAYMENT DUE DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[A-Za-z]+\s+\d{1,2},\s*\d{4})/i);

	const limitMatch = text.match(
		/Credit Limit\s*\(Including cash\)\s+Available Credit\s*\(Including cash\)[\s\S]{0,80}?[`₹]\s*([\d,]+\.\d{2})\s+[`₹]\s*([\d,]+\.\d{2})/i
	);
	const creditLimit = limitMatch
		? parseIndianNumber(limitMatch[1])
		: extractAmountAfterLabel(text, /CREDIT LIMIT[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i);
	const availableLimit = limitMatch
		? parseIndianNumber(limitMatch[2])
		: extractAmountAfterLabel(text, /AVAILABLE CREDIT LIMIT[\s:]*(?:INR|Rs\.?|₹|`)?\s*([\d,]+(?:\.\d+)?)/i);

	const transactions: ParsedTransaction[] = [];
	const iciciTxnRegex = /^(\d{2}\/\d{2}\/\d{4})\s+\d+\s+(.+?)\s+\d+\s+([\d,]+\.\d{2})(?:\s+(CR|DR))?\s*$/gm;
	for (const m of text.matchAll(iciciTxnRegex)) {
		const isoDate = parseStatementDate(m[1]);
		const absAmt = parseIndianNumber(m[3]);
		if (!isoDate || !absAmt) continue;
		const amount = m[4]?.toUpperCase() === 'CR' ? absAmt : -absAmt;
		transactions.push(buildTxn(new Date(`${isoDate}T12:00:00+05:30`).toISOString(), m[2], amount));
	}

	const filenameCardMatch = filename.match(
		/(?:Retail|Wealth|Corporate|Business)?[_\s-]*([A-Za-z][A-Za-z0-9 ]{2,24}?)(?:_NORM|_STMT)?\.pdf$/i
	);
	const rawCardName =
		text.match(/(Coral|Rubyx|Sapphiro|Emeralde|Amazon Pay|Platinum|HPCL|Manchester|Adani|MakeMyTrip)\b/i)?.[1] ??
		sourceSubject.match(/ICICI Bank\s+([A-Za-z0-9 ]{3,25}?)\s+Credit Card/i)?.[1] ??
		filenameCardMatch?.[1]?.replace(/_/g, ' ');
	const productName = rawCardName && /[A-Za-z]/.test(rawCardName) ? rawCardName.trim() : 'ICICI Card';

	return {
		type: 'credit',
		institution: 'ICICI BANK',
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions: transactions.length > 0 ? transactions : parseGenericStatementTransactions(text)
	};
}

/** Parses non-HDFC Indian credit card e-statements (fallback). */
export function parseGenericCreditCardStatement(
	text: string,
	institution: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const cardMatch =
		text.match(/\b\d{4,6}[X*]{4,10}(\d{4})\b/) ??
		text.match(/(?:Card\s*(?:No|Number|ending)|Credit\s*Card|XX+)\s*[:\-]?\s*[X*]*(\d{4})\b/i) ??
		sourceSubject.match(/\b[X*]+(\d{4})\b/);
	if (!cardMatch) return null;

	const accountNo = cardMatch[1];
	const creditLimit = extractAmountAfterLabel(
		text,
		/(?:TOTAL )?CREDIT LIMIT[\s:]*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i
	);
	const availableLimit = extractAmountAfterLabel(
		text,
		/AVAILABLE CREDIT LIMIT[\s:]*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i
	);
	const balance =
		extractAmountAfterLabel(
			text,
			/(?:TOTAL AMOUNT DUE|TOTAL DUES?|CURRENT OUTSTANDING|TOTAL OUTSTANDING)\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i
		) ?? 0;
	const minimumDue = extractAmountAfterLabel(
		text,
		/(?:MINIMUM AMOUNT DUE|MINIMUM DUE|MIN\.?\s*(?:AMOUNT )?DUE|MAD)\s*(?:\((?:INR|Rs\.?|₹)\))?[\s:]*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i
	);
	const dueDate = extractDateAfterLabel(
		text,
		/(?:PAYMENT )?DUE DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[0-9]{1,2}[\s\-]+[A-Za-z]{3}[\s\-]+[0-9]{2,4})/i
	);
	const statementDate = extractDateAfterLabel(
		text,
		/STATEMENT DATE[\s:]*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[0-9]{1,2}[\s\-]+[A-Za-z]{3}[\s\-]+[0-9]{2,4})/i
	);

	const rawCardName = (
		text.match(/([A-Za-z0-9 ]{3,30}?)\s+Credit Card\s+Statement/i) ??
		sourceSubject.match(/([A-Za-z0-9 ]{3,30}?)\s+Credit Card/i)
	)?.[1]?.trim();
	const shortBank = institution.replace(/\s*BANK$/i, '').trim();
	const productName =
		rawCardName && /[A-Za-z]/.test(rawCardName) ? rawCardName : `${shortBank} Card`;

	return {
		type: 'credit',
		institution,
		accountNo,
		balance,
		creditLimit,
		availableLimit,
		productName,
		minimumDue,
		dueDate,
		statementDate,
		label: `${productName} Credit Card`.trim(),
		sourceSubject,
		transactions: parseGenericStatementTransactions(text)
	};
}

function parseSbiSavingsTransactions(text: string): {
	transactions: ParsedTransaction[];
	lastBalance: number | null;
} {
	const results: ParsedTransaction[] = [];
	// SBI CBS account statements use DD-MM-YY dates and separate credit/debit columns.
	const cbsRowRegex =
		/^\s*(\d{2}[/-]\d{2}[/-]\d{2,4})\s+(.+?)\s+-\s+([\d,]+(?:\.\d{2})?)\s+([\d,]+(?:\.\d{2})?)\s+([\d,]+\.\d{2})\s*$/gm;
	let lastBalance: number | null = null;
	for (const match of text.matchAll(cbsRowRegex)) {
		const [, rawDate, rawDesc, creditRaw, debitRaw, balanceRaw] = match;
		const isoDate = parseStatementDate(rawDate);
		if (!isoDate) continue;
		const credit = parseIndianNumber(creditRaw);
		const debit = parseIndianNumber(debitRaw);
		if (!credit && !debit) continue;
		const date = new Date(`${isoDate}T12:00:00+05:30`).toISOString();
		const txn = buildTxn(date, rawDesc, credit ? credit : -debit);
		const upiMatch = txn.description.match(/UPI\/(?:DR|CR)\/\d+\/([^/]+)/i);
		if (upiMatch?.[1]) txn.merchant = upiMatch[1].trim();
		results.push(txn);
		lastBalance = parseIndianNumber(balanceRaw);
	}
	if (results.length > 0) return { transactions: results, lastBalance };

	// Matches SBI YONO rows:
	// 02/11/2026   02/11/2026   WDL TFR\n...\n-   720.00   -   78,934.45
	// 02/11/2026   02/11/2026   DEP TFR\n...\n-   -   2,852.51   81,786.96
	const sbiRowRegex =
		/(\d{2}\/\d{2}\/\d{4})\s+\d{2}\/\d{2}\/\d{4}\s+([\s\S]{3,350}?)\s+(?:-\s+([\d,]+\.\d{2})\s+-\s+|-\s+-\s+([\d,]+\.\d{2})\s+)([\d,]+\.\d{2})\b/g;

	lastBalance = null;
	for (const match of text.matchAll(sbiRowRegex)) {
		const [, rawDate, rawDesc, debitRaw, creditRaw, balRaw] = match;
		const isoDate = parseStatementDate(rawDate);
		if (!isoDate) continue;

		const absAmount = parseIndianNumber(debitRaw || creditRaw);
		if (!absAmount) continue;

		const amount = creditRaw ? absAmount : -absAmount;
		const date = new Date(`${isoDate}T12:00:00+05:30`).toISOString();
		const txn = buildTxn(date, rawDesc, amount);
		const upiMatch = txn.description.match(/UPI\/(?:DR|CR)\/\d+\/([^/\n]+)/i);
		if (upiMatch?.[1]) {
			txn.merchant = upiMatch[1].trim();
		}
		lastBalance = parseIndianNumber(balRaw);
		results.push(txn);
	}
	return { transactions: results, lastBalance };
}

function parseHdfcSavingsTransactions(
	text: string,
	openingBalance: number | null
): {
	transactions: ParsedTransaction[];
	lastBalance: number | null;
} {
	const headerRe =
		/^\s*Date\s+Narration\s+Chq\.?\/?Ref\.?No\.?\s+Value\s*Dt\s+Withdrawal\s*Amt\.?\s+Deposit\s*Amt\.?\s+Closing\s*Balance\b/i;
	const stopRe =
		/^\s*(?:STATEMENT\s+SUMMARY|---\s*PAGE\s*---|Page\s+No\b|Generated\s+On:|HDFC\s+BANK\s+LIMITED|Contents\s+of\s+this\s+statement|\*Closing\s+balance)/i;
	const rowStartRe = /^\s*(\d{2}\/\d{2}\/\d{2,4})\s+(.*)$/;
	const metricRe = /(\d{2}\/\d{2}\/\d{2,4})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/;

	const results: ParsedTransaction[] = [];
	let prevBalance = openingBalance;
	let lastBalance: number | null = null;
	let inTable = false;
	let current: { txnDate: string; lines: string[] } | null = null;

	const flush = () => {
		if (!current) return;
		const block = current;
		current = null;

		const metricIdx = block.lines.findIndex((l) => metricRe.test(l));
		if (metricIdx === -1) return;

		const metricMatch = block.lines[metricIdx].match(metricRe);
		if (!metricMatch) return;

		const [, , rawAmt, rawBal] = metricMatch;
		const isoDate = parseStatementDate(block.txnDate);
		const absAmount = parseIndianNumber(rawAmt);
		const closingBal = parseIndianNumber(rawBal);
		if (!isoDate || !absAmount) return;

		const beforeMetric = block.lines[metricIdx]
			.slice(0, metricMatch.index)
			.trimEnd()
			// Strip trailing Chq./Ref.No. token (must contain a digit or be "-") before Value Dt.
			.replace(/(?:^|\s{2,})(?:(?=[A-Za-z0-9]*\d)[A-Za-z0-9\-]{4,24}|-)$/, '')
			.trim();

		const descParts = [
			...block.lines.slice(0, metricIdx),
			beforeMetric,
			...block.lines.slice(metricIdx + 1)
		].filter(Boolean);
		const rawDesc = descParts.join(' ');
		if (!rawDesc) return;

		let isCredit: boolean;
		if (prevBalance !== null) {
			const creditDiff = Math.abs(prevBalance + absAmount - closingBal);
			const debitDiff = Math.abs(prevBalance - absAmount - closingBal);
			if (creditDiff < 0.02 && debitDiff >= 0.02) {
				isCredit = true;
			} else if (debitDiff < 0.02 && creditDiff >= 0.02) {
				isCredit = false;
			} else {
				isCredit = closingBal > prevBalance;
			}
		} else {
			isCredit =
				/\b(?:CR|CREDIT|CRV|REV|BY\s+TRANSFER|SALARY|INTEREST|CASHBACK|REFUND|DEPOSIT)\b/i.test(
					rawDesc
				);
		}

		prevBalance = closingBal;
		lastBalance = closingBal;

		const amount = isCredit ? absAmount : -absAmount;
		const date = new Date(`${isoDate}T12:00:00+05:30`).toISOString();
		results.push(buildTxn(date, rawDesc, amount));
	};

	for (const line of text.split(/\r?\n/)) {
		if (headerRe.test(line)) {
			flush();
			inTable = true;
			continue;
		}
		if (!inTable) continue;
		if (stopRe.test(line)) {
			flush();
			inTable = false;
			continue;
		}
		const startMatch = line.match(rowStartRe);
		if (startMatch) {
			flush();
			current = { txnDate: startMatch[1], lines: [startMatch[2].trim()] };
		} else if (current && line.trim()) {
			current.lines.push(line.trim());
		}
	}
	flush();

	return { transactions: results, lastBalance };
}

function parseBankStatementTransactions(
	text: string,
	openingBalance: number | null = null
): {
	transactions: ParsedTransaction[];
	lastBalance: number | null;
} {
	const hdfcParsed = parseHdfcSavingsTransactions(text, openingBalance);
	if (hdfcParsed.transactions.length > 0) {
		return hdfcParsed;
	}

	const sbiParsed = parseSbiSavingsTransactions(text);
	if (sbiParsed.transactions.length > 0) {
		return sbiParsed;
	}

	const results: ParsedTransaction[] = [];
	const lineRegex =
		/\b(\d{2}[\/\-]\d{2}[\/\-]\d{4}|\d{1,2}[ \t\-]+[A-Za-z]{3}[ \t\-]+\d{4})\b[ \t]+([^\n]{3,220}?)[ \t]+(?:(CR|DR)[ \t]+)?(?:INR|Rs\.?|₹)?[ \t]*([\d,]+\.\d{2})(?:[ \t]+(CR|Cr|DR|Dr))?(?:[ \t]+(?:INR|Rs\.?|₹)?[ \t]*([\d,]+\.\d{2}))?\b/g;

	let prevBalance: number | null = null;
	let lastBalance: number | null = null;
	for (const match of text.matchAll(lineRegex)) {
		const [, rawDate, rawDesc, prefixDir, rawAmt, suffixDir, rawBal] = match;
		if (
			/TOTAL|LIMIT|MINIMUM|PAYMENT DUE|OPENING\s*BALANCE|CLOSING\s*BALANCE|CLEARED\s*BALANCE/i.test(
				rawDesc
			)
		) {
			if (/OPENING\s*BALANCE/i.test(rawDesc) && rawAmt) {
				prevBalance = parseIndianNumber(rawAmt);
			}
			continue;
		}
		const isoDate = parseStatementDate(rawDate);
		const absAmount = parseIndianNumber(rawAmt);
		if (!isoDate || !absAmount) continue;

		const dir = (suffixDir || prefixDir || '').toUpperCase();
		const runningBal = rawBal ? parseIndianNumber(rawBal) : null;
		let isCredit = dir === 'CR';
		if (!dir) {
			if (/\b(?:BY\s+TRANSFER|UPI\/CR|CREDIT|SALARY|INTEREST|CASHBACK|REFUND)\b/i.test(rawDesc)) {
				isCredit = true;
			} else if (/\b(?:TO\s+TRANSFER|UPI\/DR|DEBIT|WDL|WITHDRAWAL)\b/i.test(rawDesc)) {
				isCredit = false;
			} else if (runningBal !== null && prevBalance !== null) {
				isCredit = runningBal > prevBalance;
			}
		}
		if (runningBal !== null) {
			prevBalance = runningBal;
			lastBalance = runningBal;
		}

		const amount = isCredit ? absAmount : -absAmount;
		const date = new Date(`${isoDate}T12:00:00+05:30`).toISOString();
		results.push(buildTxn(date, rawDesc, amount));
	}
	return { transactions: results, lastBalance };
}

/** Parses Indian bank savings/current account e-statements. */
export function parseBankAccountStatement(
	text: string,
	institution: string,
	sourceSubject = ''
): ParsedAccountCandidate | null {
	const acctMatch =
		text.match(/\bP\s+SINGLE\s+([X*\d]{4,22})\s+OPEN\b/i) ??
		text.match(/(?:Account|A\/C|Acct)\s*(?:No\.?|Number)?\s*[:\-]?\s*([X*\d]{4,22})\b/i) ??
		text.match(
			/:\s*CIF\s*Number[\s\S]{0,180}?:\s*Account\s*Number[\s\S]{0,200}?\b\d{8,14}\s+(\d{9,18})\b/i
		) ??
		text.match(/\b(\d{9,18})\s+(?:REGULAR\s+SB|SAVINGS|CURRENT|SB\s+CHQ)/i) ??
		text.match(/[X*]{4,12}(\d{4})\b/);
	if (!acctMatch) return null;

	const rawAcct = acctMatch[1].trim();
	if (!/\d{4}$/.test(rawAcct)) return null;

	const ifscMatch =
		text.match(/IFSC\s*(?:Code)?\s*[:\-]?\s*([A-Z]{4}0[A-Z0-9]{6})\b/i) ??
		text.match(/\b([A-Z]{4}0[A-Z0-9]{6})\b/);
	const ifsc = ifscMatch?.[1] ?? null;

	const dateToken =
		'(?:\\d{2}[\\/\\-]\\d{2}[\\/\\-]\\d{2,4}|\\d{1,2}[\\s\\-]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\\s,\\-]+\\d{4})';
	const periodMatch = text.match(
		new RegExp(
			`(?:Statement\\s*Period|Statement\\s*(?:of\\s*account\\s*)?From|Account\\s*Statement\\s*from|Period|From)\\s*[:\\-]?\\s*(?:From\\s*[:\\-]?\\s*)?(${dateToken})\\s*(?:to\\s*[:\\-]?|[-–])\\s*(${dateToken})`,
			'i'
		)
	);
	const periodStart = periodMatch
		? parseStatementDate(periodMatch[1])
		: extractDateAfterLabel(text, /Your\s+Opening\s+Balance\s+on\s+([\d/-]+)/i);
	const statementDate =
		extractDateAfterLabel(
			text,
			/(?:Date\s*of\s*Statement|Statement\s*Date)\s*[:\-]?\s*([0-9]{2}[\/\-][0-9]{2}[\/\-][0-9]{2,4}|[0-9]{1,2}[\s\-]+[A-Za-z]{3}[\s,\-]+[0-9]{4})/i
		) ??
		extractDateAfterLabel(text, /As\s+on\s+([\d/-]+)/i) ??
		(periodMatch ? parseStatementDate(periodMatch[2]) : null);

	const hdfcSummaryMatch = text.match(
		/Opening\s*Balance\s+Dr\s*Count\s+Cr\s*Count\s+Debits\s+Credits\s+Closing\s*Bal(?:ance)?\s+([\d,]+\.\d{2})\s+\d+\s+\d+\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\s+([\d,]+\.\d{2})/i
	);
	const summaryOpeningBalance = hdfcSummaryMatch ? parseIndianNumber(hdfcSummaryMatch[1]) : null;
	const summaryClosingBalance = hdfcSummaryMatch ? parseIndianNumber(hdfcSummaryMatch[2]) : null;

	const parsedTxns = parseBankStatementTransactions(text, summaryOpeningBalance);
	const transactions =
		parsedTxns.transactions.length > 0
			? parsedTxns.transactions
			: parseGenericStatementTransactions(text);

	const headerBalance =
		summaryClosingBalance ??
		extractAmountAfterLabel(
			text,
			/Clear\s*Balance[\s\S]{0,220}?Account\s*open\s*Date\s*:\s*([\d,]+(?:\.\d{1,2})?)\s*(?:CR|DR)?/i
		) ??
		extractAmountAfterLabel(
			text,
			/Brought\s*Forward[\s\S]{0,120}?Closing\s*Balance\s+[\d,]+\.\d{2}(?:CR|DR)?\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\s+([\d,]+\.\d{2})(?:CR|DR)?/i
		) ??
		extractAmountAfterLabel(
			text,
			/(?:Closing|Cleared|Clear|Available|Net|Ending)\s*Balance\s*[:\-]?\s*(?:INR|Rs\.?|₹)?\s*\b([\d,]+(?:\.\d{1,2})?)\b(?![\/\-]\d)\s*(?:CR|DR)?/i
		) ??
		extractAmountAfterLabel(
			text,
			/Balance\s+as\s+on\s+[^\n:]{3,30}[:\-]?\s*(?:INR|Rs\.?|₹)?\s*\b([\d,]+(?:\.\d{1,2})?)\b(?![\/\-]\d)/i
		);
	const balance = headerBalance ?? parsedTxns.lastBalance ?? 0;

	const shortBank = institution.replace(/\s*BANK$/i, '').trim();

	return {
		type: 'savings',
		institution,
		accountNo: rawAcct,
		ifsc,
		balance,
		creditLimit: null,
		availableLimit: null,
		productName: null,
		minimumDue: null,
		dueDate: null,
		statementDate,
		periodStart,
		label: `${shortBank} Savings Account`,
		sourceSubject,
		transactions
	};
}

/** Dispatches statement PDF text to the matching bank or credit card parser. */
export function parseStatementPdf(input: {
	text: string;
	from?: string;
	subject?: string;
	filename?: string;
}): ParsedAccountCandidate | null {
	const institution =
		inferInstitutionFromSender(input.from ?? '') ??
		inferInstitutionFromSender(input.subject ?? '') ??
		inferInstitutionFromSender(input.text.slice(0, 5000)) ??
		inferInstitutionFromSender(input.text.slice(-3000));

	if (!institution) return null;

	const headerWindow = `${input.subject ?? ''}\n${input.text.slice(0, 3000)}`;
	const isBankTable =
		/Withdrawal\s*Amt\.?\s+Deposit\s*Amt\.?\s+Closing\s*Balance|Account\s*Type\s*:\s*(?:SAVINGS|CURRENT)|Statement\s+of\s+account\s+From\s*:|\bSAVING\s+ACCOUNTS?\b|\bP\s+SINGLE\s+[X*\d]{4,22}\s+OPEN\b|Your\s+Opening\s+Balance\s+on\b/i.test(
			input.text.slice(0, 5000)
		);
	const isCreditCard =
		!isBankTable &&
		/credit\s*card|total\s*amount\s*due|minimum\s*amount\s*due|credit\s*limit/i.test(headerWindow);
	if (isCreditCard) {
		switch (institution) {
			case 'HDFC BANK':
				return parseHdfcCreditCardStatement(input.text, input.subject ?? '');
			case 'INDUSIND BANK':
				return parseIndusIndCreditCardStatement(input.text, input.subject ?? '');
			case 'AXIS BANK':
				return parseAxisCreditCardStatement(input.text, input.subject ?? '');
			case 'IDFC FIRST BANK':
				return parseIdfcCreditCardStatement(input.text, input.subject ?? '');
			case 'KOTAK MAHINDRA BANK':
				return parseKotakCreditCardStatement(input.text, input.subject ?? '');
			case 'ICICI BANK':
				return parseIciciCreditCardStatement(input.text, input.subject ?? '', input.filename ?? '');
			default: {
				const generic = parseGenericCreditCardStatement(
					input.text,
					institution,
					input.subject ?? ''
				);
				return generic ? { ...generic, unsupported: true } : null;
			}
		}
	}

	const isBankStatement =
		/savings?\s*(?:accounts?|a\/c)|current\s*(?:account|a\/c)|statement\s*of\s*account|account\s*statement|account\s*summary|opening\s*balance|closing\s*balance|cleared\s*balance|available\s*balance|balance\s*as\s*on|txn\s*date[\s\S]{0,60}value\s*date/i.test(
			headerWindow
		);
	if (isBankStatement) {
		const parsed = parseBankAccountStatement(input.text, institution, input.subject ?? '');
		if (!parsed) return null;
		const supportedSavings = ['STATE BANK OF INDIA', 'DCB BANK', 'HDFC BANK'].includes(institution);
		return supportedSavings ? parsed : { ...parsed, unsupported: true };
	}

	return null;
}
