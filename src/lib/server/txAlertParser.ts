import { inferTransactionMeta } from '#lib/categories.ts';
import { senderFor, type InstitutionKey } from '#lib/institutions.ts';

export interface ParsedTxAlert {
	accountType: 'savings' | 'credit';
	institution: InstitutionKey;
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

interface AlertInput {
	subject: string;
	from: string;
	body: string;
	dateHeader?: string;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const num = (s: string) => Number(s.replace(/,/g, ''));

/** dd-mm-yy(yy) -> noon IST; falls back to the email's Date header when missing/invalid. */
function alertDate(dmy: RegExpMatchArray | null, dateHeader?: string): Date {
	if (dmy) {
		const [, d, m, y] = dmy;
		const year = y.length === 2 ? `20${y}` : y;
		const date = new Date(`${year}-${m}-${d}T12:00:00+05:30`);
		if (!Number.isNaN(date.getTime())) return date;
	}
	const header = dateHeader ? new Date(dateHeader) : new Date();
	return Number.isNaN(header.getTime()) ? new Date() : header;
}

function build(
	input: AlertInput,
	a: Pick<ParsedTxAlert, 'accountType' | 'institution' | 'last4' | 'merchant'> & {
		amount: number;
		date: Date;
	}
): ParsedTxAlert {
	const meta = inferTransactionMeta(`${a.merchant} ${input.subject}`, a.amount);
	return {
		...a,
		// Alert subjects are generic boilerplate ("You have done a UPI txn"), so they make poor notes.
		notes: '',
		tag: meta.tag,
		excludeFromCashflow: meta.excludeFromCashflow,
		availableBalance: null,
		availableLimit: null
	};
}

/** Masked UPI ids come with a bank-chosen run of stars; collapse to two so they read the same everywhere. */
const maskVpa = (vpa: string) => vpa.replace(/^\*+/, '**');

const AMT = String.raw`(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)`;
const DMY = /\b(\d{2})-(\d{2})-(\d{2,4})\b/;

/** HDFC savings: UPI debits and IMPS transfers out, from alerts@hdfcbank.bank.in. */
function parseHdfcSavingsTxAlert(input: AlertInput): ParsedTxAlert | null {
	const text = squash(input.body);
	const m = text.match(
		new RegExp(`${AMT}\\s+(?:is|has been) debited from your account ending\\s+[x*]*(\\d{4})`, 'i')
	);
	if (!m) return null;
	const upi = text.match(/\bVPA\s+(\S+)/i);
	const imps = text.match(/credited to the account ending\s+[x*]*(\d{4}) via (\w+)/i);
	const merchant =
		(upi && maskVpa(upi[1])) ??
		(imps ? `${imps[2]} to a/c ${imps[1]}` : input.subject.slice(0, 60));
	return build(input, {
		accountType: 'savings',
		institution: 'HDFC BANK',
		last4: m[2],
		amount: -num(m[1]),
		merchant,
		date: alertDate(text.match(new RegExp(`\\bon\\s+${DMY.source}`)), input.dateHeader)
	});
}

/** HDFC RuPay/credit card UPI debits, from alerts@hdfcbank.bank.in. */
function parseHdfcCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
	const text = squash(input.body);
	const m = text.match(
		new RegExp(
			`${AMT}\\s+has been debited from your (?:RuPay )?Credit Card \\(ending (\\d{4})\\)`,
			'i'
		)
	);
	if (!m) return null;
	return build(input, {
		accountType: 'credit',
		institution: 'HDFC BANK',
		last4: m[2],
		amount: -num(m[1]),
		merchant: maskVpa(text.match(/\bPaid to\s+(\S+)/i)?.[1] ?? input.subject.slice(0, 60)),
		date: alertDate(text.match(new RegExp(`\\bDate:\\s*${DMY.source}`)), input.dateHeader)
	});
}

/** Amex "Your transaction update" card alerts, from donotreply@communication.americanexpress.co.in. */
function parseAmexCreditTxAlert(input: AlertInput): ParsedTxAlert | null {
	const text = squash(input.body);
	const last4 = text.match(/Account ending:\s*(\d{4})/i)?.[1];
	const amount = text.match(/\bAmount:\s*INR\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
	const merchant = text.match(/\bMerchant:\s*(.+?)\s+Amount:/i)?.[1];
	if (!last4 || !amount || !merchant) return null;
	return build(input, {
		accountType: 'credit',
		institution: 'AMERICAN EXPRESS',
		last4,
		amount: -num(amount),
		merchant,
		date: alertDate(text.match(new RegExp(`\\bDate:\\s*${DMY.source}`)), input.dateHeader)
	});
}

const isFrom = (from: string, address?: string) =>
	!!address &&
	(from.trim() === address.toLowerCase() || from.includes(`<${address.toLowerCase()}>`));

/** Routes by exact sender address (from the institutions registry); a sender with no parser here yields null (not synced). */
export function parseTxAlertEmail(input: AlertInput): ParsedTxAlert | null {
	const from = input.from.toLowerCase();
	if (isFrom(from, senderFor('HDFC BANK', 'credit', 'txAlertSender'))) {
		return /credit card/i.test(input.body)
			? parseHdfcCreditTxAlert(input)
			: parseHdfcSavingsTxAlert(input);
	}
	if (isFrom(from, senderFor('AMERICAN EXPRESS', 'credit', 'txAlertSender'))) {
		return parseAmexCreditTxAlert(input);
	}
	return null;
}
