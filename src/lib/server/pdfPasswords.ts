import { decryptSecret } from './crypto';

export interface PasswordRuleInput {
	name?: string | null;
	dob?: string | Date | null; // YYYY-MM-DD
	phone?: string | null;
	institution?: string | null;
	accountType?: 'savings' | 'credit' | null;
	customPassword?: string | null;
	customPasswords?: (string | null | undefined)[];
}

type PasswordGenerator = (ctx: {
	first4: string;
	ddmm: string;
	ddmmyy: string;
	ddmmyyyy: string;
	mobileLast5: string;
	accountType: 'savings' | 'credit' | null;
}) => string[];

const nameDobRule: PasswordGenerator = ({ first4, ddmm }) =>
	first4.length === 4 && ddmm
		? [`${first4.toUpperCase()}${ddmm}`, `${first4.toLowerCase()}${ddmm}`]
		: [];

/** Static per-bank statement PDF password rules. */
const BANK_PASSWORD_RULES: Record<string, PasswordGenerator> = {
	'HDFC BANK': (ctx) => (ctx.accountType === 'savings' ? [] : nameDobRule(ctx)),
	'ICICI BANK': ({ first4, ddmm }) =>
		first4.length === 4 && ddmm
			? [`${first4.toLowerCase()}${ddmm}`, `${first4.toUpperCase()}${ddmm}`]
			: [],
	'AXIS BANK': (ctx) => [...nameDobRule(ctx), ...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : [])],
	'KOTAK MAHINDRA BANK': (ctx) => [...nameDobRule(ctx), ...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : [])],
	'IDFC FIRST BANK': ({ ddmm, ddmmyyyy }) => (ddmm ? [ddmm, ddmmyyyy] : []),
	'YES BANK': (ctx) => [...nameDobRule(ctx), ...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : [])],
	'INDUSIND BANK': nameDobRule,
	'STATE BANK OF INDIA': (ctx) => [
		...(ctx.mobileLast5 && ctx.ddmmyy ? [`${ctx.mobileLast5}${ctx.ddmmyy}`] : []),
		...(ctx.ddmmyyyy ? [ctx.ddmmyyyy] : []),
		...(ctx.first4.length === 4 && ctx.ddmm ? [`${ctx.first4.toUpperCase()}${ctx.ddmm}`] : [])
	]
};

const BANK_PASSWORD_HINTS: Record<string, string> = {
	'DCB BANK': 'Your password is your Customer ID or 10-digit PAN in uppercase.'
};

/** Returns a user-facing PDF password hint for banks that cannot be auto-unlocked. */
export function getPdfPasswordHint(institution?: string | null): string | null {
	if (!institution) return null;
	return BANK_PASSWORD_HINTS[institution.toUpperCase()] ?? null;
}

/** Infers statement account type from email headers or filename when unambiguous. */
export function inferAccountTypeFromHeader(header: string): 'savings' | 'credit' | null {
	const lower = header.toLowerCase();
	if (lower.includes('credit card') || lower.includes('.cards@')) return 'credit';
	if (lower.includes('savings') || lower.includes('current account')) return 'savings';
	return null;
}

/** Infers a bank key from a sender email/name or PDF text. */
export function inferInstitutionFromSender(from: string): string | null {
	const upper = from.toUpperCase();
	if (upper.includes('AMERICAN EXPRESS') || upper.includes('AMEX')) return 'AMERICAN EXPRESS';
	if (upper.includes('HDFC')) return 'HDFC BANK';
	if (upper.includes('ICICI')) return 'ICICI BANK';
	if (upper.includes('AXIS')) return 'AXIS BANK';
	if (upper.includes('KOTAK')) return 'KOTAK MAHINDRA BANK';
	if (upper.includes('IDFC')) return 'IDFC FIRST BANK';
	if (upper.includes('YESBANK') || upper.includes('YES BANK')) return 'YES BANK';
	if (upper.includes('INDUSIND')) return 'INDUSIND BANK';
	if (upper.includes('DCB')) return 'DCB BANK';
	if (
		upper.includes('SBI') ||
		upper.includes('STATE BANK') ||
		upper.includes('SBIN0') ||
		upper.includes('YONO')
	)
		return 'STATE BANK OF INDIA';
	if (upper.includes('FEDERAL')) return 'FEDERAL BANK';
	return null;
}

/** Collects saved per-account PDF passwords matching the inferred bank/type (or all if unknown). */
export function getSavedAccountPdfPasswords(
	accounts: { institution: string; type: string; pdfPassword: string | null }[],
	institution?: string | null,
	accountType?: 'savings' | 'credit' | null
): string[] {
	const inst = institution?.toUpperCase() ?? null;
	return accounts
		.filter(
			(a) =>
				Boolean(a.pdfPassword?.trim()) &&
				(!inst || a.institution.toUpperCase() === inst) &&
				(!accountType || a.type === accountType)
		)
		.map((a) => decryptSecret(a.pdfPassword))
		.filter((pwd): pwd is string => Boolean(pwd));
}

/** Builds an ordered, deduplicated list of candidate PDF passwords to try. */
export function getCandidatePdfPasswords(input: PasswordRuleInput): string[] {
	const candidates: string[] = [];
	if (input.customPassword?.trim()) {
		candidates.push(input.customPassword.trim());
	}
	for (const pwd of input.customPasswords ?? []) {
		if (pwd?.trim()) candidates.push(pwd.trim());
	}

	const letters = (input.name ?? '').replace(/[^a-zA-Z]/g, '');
	const first4 = letters.slice(0, 4);
	const phoneDigits = (input.phone ?? '').replace(/\D/g, '');
	const mobileLast5 = phoneDigits.length >= 5 ? phoneDigits.slice(-5) : '';

	const dobStr =
		input.dob instanceof Date
			? `${input.dob.getFullYear()}-${String(input.dob.getMonth() + 1).padStart(2, '0')}-${String(input.dob.getDate()).padStart(2, '0')}`
			: typeof input.dob === 'string'
				? input.dob
				: '';
	const dobMatch = dobStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	const [, yyyy = '', mm = '', dd = ''] = dobMatch ?? [];
	const ddmm = dobMatch ? `${dd}${mm}` : '';
	const ddmmyy = dobMatch ? `${dd}${mm}${yyyy.slice(-2)}` : '';
	const ddmmyyyy = dobMatch ? `${dd}${mm}${yyyy}` : '';
	const ctx = {
		first4,
		ddmm,
		ddmmyy,
		ddmmyyyy,
		mobileLast5,
		accountType: input.accountType ?? null
	};

	const inst = input.institution?.toUpperCase();
	const rule = inst ? BANK_PASSWORD_RULES[inst] : undefined;
	if (rule) {
		candidates.push(...rule(ctx));
	} else {
		for (const gen of Object.values(BANK_PASSWORD_RULES)) {
			candidates.push(...gen(ctx));
		}
	}
	if (dobMatch && first4.length !== 4 && !(inst === 'HDFC BANK' && ctx.accountType === 'savings')) {
		candidates.push(ddmmyyyy, ddmm);
	}

	return [...new Set(candidates)];
}
