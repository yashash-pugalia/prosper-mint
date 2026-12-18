// Exact sender addresses per bank. Empty = unknown, add the exact "From" address before syncing that bank.
export const SENDERS = {
	statement: {
		savings: {
			// TODO: not sure this is the correct sender for HDFC savings statements, verify against a real email
			'HDFC BANK': 'hdfcbanksmartstatement@hdfcbank.bank.in',
			'DCB BANK': 'bankstatement@dcb.bank.in',
			'STATE BANK OF INDIA': 'cbssbi.cas@alerts.sbi.bank.in'
		} as Record<string, string>,
		credit: {
			'HDFC BANK': 'Emailstatements.cards@hdfcbank.bank.in',
			'ICICI BANK': 'credit_cards@icici.bank.in',
			'AXIS BANK': 'cc.statements@axis.bank.in',
			'KOTAK MAHINDRA BANK': 'cardstatement@kotak.bank.in',
			'IDFC FIRST BANK': 'statement@idfcfirst.bank.in',
			'INDUSIND BANK': 'creditcard.estatements@indusind.com'
			// TODO: add exact statement sender addresses for 'STATE BANK OF INDIA' (SBI Card) and 'FEDERAL BANK' once a real email confirms them; until then Add Account uses STATEMENT_SENDER_DOMAINS
		} as Record<string, string>
	},
	txAlert: {
		savings: {
			'HDFC BANK': 'alerts@hdfcbank.bank.in'
		} as Record<string, string>,
		credit: {
			'HDFC BANK': 'alerts@hdfcbank.bank.in',
			'AMERICAN EXPRESS': 'donotreply@communication.americanexpress.co.in'
		} as Record<string, string>
	}
};

// shortcut: domain-wide senders for banks without a confirmed exact address, replace with SENDERS entries once a real email confirms them.
export const STATEMENT_SENDER_DOMAINS: Record<string, string[]> = {
	'STATE BANK OF INDIA': ['sbicard.com'],
	'FEDERAL BANK': ['federalbank.co.in', 'federal.bank.in']
};

/** Gmail query for a bank's statement PDFs: its exact senders plus any fallback domains. */
export function statementProviderQuery(institution: string): string {
	const senders = [
		SENDERS.statement.savings[institution],
		SENDERS.statement.credit[institution],
		...(STATEMENT_SENDER_DOMAINS[institution] ?? [])
	].filter(Boolean);
	return `from:(${senders.join(' OR ')}) has:attachment filename:pdf newer_than:90d`;
}

const BANK_LABELS: Record<string, string> = {
	'HDFC BANK': 'HDFC Bank',
	'ICICI BANK': 'ICICI Bank',
	'STATE BANK OF INDIA': 'State Bank of India',
	'AXIS BANK': 'Axis Bank',
	'KOTAK MAHINDRA BANK': 'Kotak Mahindra Bank',
	'IDFC FIRST BANK': 'IDFC FIRST Bank',
	'FEDERAL BANK': 'Federal Bank',
	'DCB BANK': 'DCB Bank',
	'INDUSIND BANK': 'IndusInd Bank'
};

// Account types still in beta (domain-only senders, parsers untested on real PDFs).
const BETA_TYPES: Record<string, string[]> = {
	'STATE BANK OF INDIA': ['credit'],
	'FEDERAL BANK': ['credit']
};

/** Add Account banks, derived from the sender maps so a new sender entry shows up automatically. */
export const STATEMENT_PROVIDERS = [
	...new Set([
		...Object.keys(SENDERS.statement.savings),
		...Object.keys(SENDERS.statement.credit),
		...Object.keys(STATEMENT_SENDER_DOMAINS)
	])
].map((id) => ({
	id,
	label: BANK_LABELS[id] ?? id,
	supports: [
		...(SENDERS.statement.savings[id] ? ['savings'] : []),
		...(SENDERS.statement.credit[id] || STATEMENT_SENDER_DOMAINS[id] ? ['credit'] : [])
	],
	beta: BETA_TYPES[id] ?? [],
	query: statementProviderQuery(id)
}));
