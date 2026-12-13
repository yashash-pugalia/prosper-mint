import { inferTransactionMeta } from '#lib/categories.ts';
import { inferInstitutionFromSender } from './pdfPasswords';

export interface ParsedEmailAlert {
	accountType: 'savings' | 'credit';
	institution: string;
	last4: string;
	amount: number; // negative = debit, positive = credit
	merchant: string;
	notes: string;
	tag: string | null;
	excludeFromCashflow: boolean;
	availableBalance: number | null;
	availableLimit: number | null;
	date: Date;
}

/** Parses bank transaction alert emails (UPI, IMPS, NEFT, ATM, Credit Card alerts). */
export function parseBankAlertEmail(input: {
	subject: string;
	from: string;
	body: string;
	dateHeader?: string;
}): ParsedEmailAlert | null {
	const combined = `${input.subject}\n${input.body}`.replace(/\s+/g, ' ').trim();
	const institution =
		inferInstitutionFromSender(input.from) ??
		inferInstitutionFromSender(input.subject) ??
		inferInstitutionFromSender(input.body.slice(0, 400));
	if (!institution) return null;

	// Skip statement attachments, support/grievance threads, e-mandate setups, or promotional/OTP emails
	if (
		/^\s*(?:re:|fwd?:|<auto>)/i.test(input.subject) ||
		/\b(?:customerservices|grievance\.redressal)\b/i.test(input.from) ||
		/\b(?:OTP|one time password|statement is ready|e-statement|e-mandate|set-up an e-mandate|query reference|Lifetime Free)\b/i.test(
			combined
		)
	) {
		return null;
	}

	const amountMatch = combined.match(/(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
	if (!amountMatch) return null;
	const absAmount = Number(amountMatch[1].replace(/,/g, ''));
	if (!absAmount || absAmount <= 0) return null;

	const isCreditCard =
		institution === 'AMERICAN EXPRESS' || // Amex alerts say "on your Card. Account ending: 1009", no "credit card" wording
		/\b(?:credit\s*card|rupay\s*cc|card\s*(?:ending|no\.?|xx))\b/i.test(combined);
	const acctMatch =
		combined.match(
			/(?:card|a\/c|acct|account)\s*\(?\s*(?:no\.?|number|ending(?:\s+with|\s+in)?|xx+|\*+)?\s*[:\-]?\s*[X*]*(\d{4})\b/i
		) ?? combined.match(/\b(?:XX|\*\*|xxxx)(\d{4})\b/i);
	if (!acctMatch) return null;
	const last4 = acctMatch[1];

	const isCredit = /\b(?:credited|received|deposited|refund|refunded|reversed)\b/i.test(combined);
	const isStrictDebit =
		/\b(?:debited|spent|paid|withdrawn|purchase of|transaction has been initiated)\b/i.test(
			combined
		);
	const isDebit = isStrictDebit || /\b(?:used|transaction of)\b/i.test(combined);
	if (!isCredit && !isDebit) return null;

	const amount = isCredit && !isStrictDebit ? absAmount : -absAmount;

	const merchantMatch =
		combined.match(/\bMerchant:\s*([A-Za-z0-9@&*_ -]{2,48}?)(?:[.,]\s*|\s+(?:Amount|Date):|$)/i) ??
		combined.match(
			/\b(?:Paid\s+to|VPA)\s+([A-Za-z0-9@._\- &*]{2,48}?)(?:\s+(?:on|via|using|Date)\b|\s+Avl|\s+Info|\.|,|$)/i
		) ??
		combined.match(
			/\b(?:at|to|towards|for)\s+([A-Za-z0-9@._\- &*]{2,48}?)(?:\s+(?:on|via|using|Date)\b|\s+Avl|\s+Info|\.|,|$)/i
		);
	const merchant = merchantMatch?.[1]?.trim() || input.subject.slice(0, 60);

	const availMatch = combined.match(
		/(?:Avl\.?\s*(?:Bal|Balance|Lmt|Limit)|Available\s*(?:Balance|Credit\s*Limit))\s*(?:is|:)?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i
	);
	const availVal = availMatch ? Number(availMatch[1].replace(/,/g, '')) : null;

	const meta = inferTransactionMeta(`${merchant} ${input.subject}`, amount);
	const transactionDate = combined.match(
		/\b(?:Date\s*:\s*|on\s+)(\d{1,2})[-/\s]+([A-Za-z]{3,9}|\d{1,2})[-/\s]+(\d{2,4})\b/i
	);
	let parsedDate: Date;
	if (transactionDate) {
		const [, rawDay, rawMonth, rawYear] = transactionDate;
		const day = Number(rawDay);
		const month =
			Number(rawMonth) ||
			['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(
				rawMonth.slice(0, 3).toUpperCase()
			) + 1;
		const year = Number(
			rawYear.length === 2 ? `${Number(rawYear) >= 70 ? '19' : '20'}${rawYear}` : rawYear
		);
		const check = new Date(Date.UTC(year, month - 1, day));
		parsedDate =
			check.getUTCFullYear() === year &&
			check.getUTCMonth() === month - 1 &&
			check.getUTCDate() === day
				? new Date(
						`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T12:00:00+05:30`
					)
				: input.dateHeader
					? new Date(input.dateHeader)
					: new Date();
	} else {
		parsedDate = input.dateHeader ? new Date(input.dateHeader) : new Date();
	}
	const date = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

	return {
		accountType: isCreditCard ? 'credit' : 'savings',
		institution,
		last4,
		amount,
		merchant,
		notes: input.subject,
		tag: meta.tag,
		excludeFromCashflow: meta.excludeFromCashflow,
		availableBalance: !isCreditCard ? availVal : null,
		availableLimit: isCreditCard ? availVal : null,
		date
	};
}
