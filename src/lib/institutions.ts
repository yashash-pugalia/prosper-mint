// Single registry of every institution (bank or card issuer) the app knows about.
// Keys are the `institution` strings stored in the DB, so never rename them.
// Order matters for `inferInstitution`: earlier entries win when several `match` the same text.

export type AccountKind = 'savings' | 'credit';

export interface PasswordContext {
	first4: string;
	ddmm: string;
	ddmmyy: string;
	ddmmyyyy: string;
	mobileLast5: string;
}
export type PasswordRule = (ctx: PasswordContext) => string[];

export interface KindConfig {
	/** Exact "From" address of statement emails. */
	statementSender?: string;
	/** Domain-wide fallback until a real email confirms the exact statementSender. */
	statementSenderDomains?: string[];
	/** Exact "From" address of transaction alert emails. */
	txAlertSender?: string;
	/** Parser exists but is not validated on real PDFs. */
	beta?: boolean;
	/** Statement PDF password candidates from the user's name, DOB and phone; null = never auto-unlock (nor guess from DOB). */
	pdfPassword?: PasswordRule | null;
	/** Shown when the password can't be derived. */
	pdfPasswordHint?: string;
}

export interface Institution {
	name: string;
	/** Uppercase substrings that identify this institution in a sender, subject or PDF text. */
	match: string[];
	/** Public path of the logo image; omit to show initials. */
	logo?: string;
	savings?: KindConfig;
	credit?: KindConfig;
}

const nameDobRule: PasswordRule = ({ first4, ddmm }) =>
	first4.length === 4 && ddmm
		? [`${first4.toUpperCase()}${ddmm}`, `${first4.toLowerCase()}${ddmm}`]
		: [];
const nameDobYearRule: PasswordRule = (ctx) => [
	...nameDobRule(ctx),
	...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : [])
];

const iciciRule: PasswordRule = ({ first4, ddmm }) =>
	first4.length === 4 && ddmm
		? [`${first4.toLowerCase()}${ddmm}`, `${first4.toUpperCase()}${ddmm}`]
		: [];
const idfcRule: PasswordRule = ({ ddmm, ddmmyyyy }) => (ddmm ? [ddmm, ddmmyyyy] : []);
const sbiRule: PasswordRule = (ctx) => [
	...(ctx.mobileLast5 && ctx.ddmmyy ? [`${ctx.mobileLast5}${ctx.ddmmyy}`] : []),
	...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : []),
	...(ctx.first4.length === 4 && ctx.ddmm ? [`${ctx.first4.toUpperCase()}${ctx.ddmm}`] : [])
];

export const INSTITUTIONS: Record<string, Institution> = {
	'AMERICAN EXPRESS': {
		name: 'American Express',
		match: ['AMERICAN EXPRESS', 'AMEX'],
		credit: { txAlertSender: 'donotreply@communication.americanexpress.co.in' }
	},
	'HDFC BANK': {
		name: 'HDFC Bank',
		match: ['HDFC'],
		logo: '/institution-logos/hdfc-bank.png',
		savings: {
			// TODO: not sure this is the correct sender for HDFC savings statements, verify against a real email
			statementSender: 'hdfcbanksmartstatement@hdfcbank.bank.in',
			txAlertSender: 'alerts@hdfcbank.bank.in',
			pdfPassword: null
		},
		credit: {
			statementSender: 'Emailstatements.cards@hdfcbank.bank.in',
			txAlertSender: 'alerts@hdfcbank.bank.in',
			pdfPassword: nameDobRule,
			pdfPasswordHint: 'First 4 letters of your name + DDMM of your date of birth.'
		}
	},
	'ICICI BANK': {
		name: 'ICICI Bank',
		match: ['ICICI'],
		logo: '/institution-logos/icici-bank.png',
		credit: {
			statementSender: 'credit_cards@icici.bank.in',
			pdfPassword: iciciRule,
			pdfPasswordHint: 'First 4 letters of your name in lowercase + DDMM of your date of birth.'
		}
	},
	'AXIS BANK': {
		name: 'Axis Bank',
		match: ['AXIS'],
		logo: '/institution-logos/axis-bank.png',
		credit: {
			statementSender: 'cc.statements@axis.bank.in',
			pdfPassword: nameDobYearRule,
			pdfPasswordHint:
				'First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.'
		}
	},
	'KOTAK MAHINDRA BANK': {
		name: 'Kotak Mahindra Bank',
		match: ['KOTAK'],
		logo: '/institution-logos/kotak-mahindra-bank.png',
		credit: {
			statementSender: 'cardstatement@kotak.bank.in',
			pdfPassword: nameDobYearRule,
			pdfPasswordHint:
				'First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.'
		}
	},
	'IDFC FIRST BANK': {
		name: 'IDFC FIRST Bank',
		match: ['IDFC'],
		logo: '/institution-logos/idfc-first-bank.png',
		credit: {
			statementSender: 'statement@idfcfirst.bank.in',
			pdfPassword: idfcRule,
			pdfPasswordHint: 'Your date of birth as DDMM or DDMMYYYY.'
		}
	},
	// TODO(#42): Yes Bank has no statement parser yet, so it is disabled (old r/CreditCardsIndia thread: estatement@yesbank.in, alerts@yesbank.in; unverified). Re-enable once both exist.
	// 'YES BANK': {
	// 	name: 'Yes Bank',
	// 	match: ['YESBANK', 'YES BANK'],
	// 	logo: '/institution-logos/yes-bank.png',
	// 	savings: {
	// 		pdfPassword: nameDobYearRule,
	// 		pdfPasswordHint:
	// 			'First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.'
	// 	},
	// 	credit: {
	// 		pdfPassword: nameDobYearRule,
	// 		pdfPasswordHint:
	// 			'First 4 letters of your name + DDMM of your date of birth, or your date of birth as DDMMYYYY.'
	// 	}
	// },
	'INDUSIND BANK': {
		name: 'IndusInd Bank',
		match: ['INDUSIND'],
		logo: '/institution-logos/indusind-bank.png',
		credit: {
			statementSender: 'creditcard.estatements@indusind.com',
			pdfPassword: nameDobRule,
			pdfPasswordHint: 'First 4 letters of your name + DDMM of your date of birth.'
		}
	},
	'DCB BANK': {
		name: 'DCB Bank',
		match: ['DCB'],
		savings: {
			statementSender: 'bankstatement@dcb.bank.in',
			pdfPasswordHint: 'Your password is your Customer ID or 10-digit PAN in uppercase.'
		}
	},
	'STATE BANK OF INDIA': {
		name: 'State Bank of India',
		match: ['SBI', 'STATE BANK', 'SBIN0', 'YONO'],
		logo: '/institution-logos/state-bank-of-india.png',
		savings: {
			statementSender: 'cbssbi.cas@alerts.sbi.bank.in',
			pdfPassword: sbiRule,
			pdfPasswordHint:
				'Last 5 digits of your registered mobile + DDMMYY of your date of birth, or DDMMYYYY.'
		},
		// TODO: replace the domain with SBI Card's exact statement sender once a real email confirms it (an old r/CreditCardsIndia thread says Statements@sbicard.com)
		credit: { statementSenderDomains: ['sbicard.com'], beta: true }
	},
	'FEDERAL BANK': {
		name: 'Federal Bank',
		match: ['FEDERAL'],
		// TODO: replace the domains with Federal's exact statement sender once a real email confirms it (an old r/CreditCardsIndia thread says fedmail@federalbank.co.in)
		credit: { statementSenderDomains: ['federalbank.co.in', 'federal.bank.in'], beta: true }
	}
};

/** Keys are plain strings (the DB values); a typo in a key is not caught by the compiler. */
export type InstitutionKey = string;

export function getInstitution(key?: string | null): Institution | undefined {
	return key ? INSTITUTIONS[key.toUpperCase().trim()] : undefined;
}

/** Finds the institution whose `match` text appears in a sender email/name or PDF text. */
export function inferInstitution(text: string): InstitutionKey | null {
	const upper = text.toUpperCase();
	for (const [key, inst] of Object.entries(INSTITUTIONS)) {
		if (inst.match.some((m) => upper.includes(m))) return key as InstitutionKey;
	}
	return null;
}

/** Exact sender address for an institution + account type, or undefined while unknown. */
export function senderFor(
	institution: string,
	type: AccountKind,
	email: 'statementSender' | 'txAlertSender'
): string | undefined {
	return getInstitution(institution)?.[type]?.[email];
}

/** Password rule for an institution + type (type unknown = both types combined). undefined = no rule, null = never auto-unlock. */
export function passwordRuleFor(
	inst: Institution,
	type: AccountKind | null
): PasswordRule | null | undefined {
	if (type) return inst[type]?.pdfPassword;
	const rules = [inst.savings?.pdfPassword, inst.credit?.pdfPassword];
	const fns = rules.filter((r): r is PasswordRule => typeof r === 'function');
	if (fns.length) return (ctx) => fns.flatMap((fn) => fn(ctx));
	return rules.includes(null) ? null : undefined;
}

/** Statement senders for an institution + type: the exact address plus any fallback domains. Shared by Add Account and background sync. */
export function statementSendersFor(institution: string, type: AccountKind): string[] {
	const cfg = getInstitution(institution)?.[type];
	return [cfg?.statementSender, ...(cfg?.statementSenderDomains ?? [])].filter(
		(s): s is string => !!s
	);
}

/** Gmail query for the statement PDFs of the given institutions (both account types). */
export function statementProviderQuery(...institutions: string[]): string {
	const senders = institutions.flatMap((i) =>
		(['savings', 'credit'] as const).flatMap((t) => statementSendersFor(i, t))
	);
	return `from:(${senders.join(' OR ')}) has:attachment filename:pdf newer_than:90d`;
}

/** Add Account list: every institution with a statement sender, so a new entry shows up automatically. */
export const STATEMENT_PROVIDERS = Object.entries(INSTITUTIONS).flatMap(([id, inst]) => {
	const kinds = (['savings', 'credit'] as const).filter(
		(t) => inst[t]?.statementSender || inst[t]?.statementSenderDomains
	);
	return kinds.length
		? [
				{
					id,
					label: inst.name,
					supports: kinds as string[],
					beta: kinds.filter((t) => inst[t]?.beta) as string[],
					query: statementProviderQuery(id)
				}
			]
		: [];
});

/** "All" option: every provider's senders, not a loose domain match that catches bounce notices. */
export const ALL_STATEMENTS_QUERY = statementProviderQuery(...STATEMENT_PROVIDERS.map((p) => p.id));
