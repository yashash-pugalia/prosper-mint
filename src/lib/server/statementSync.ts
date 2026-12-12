import { and, eq, inArray } from 'drizzle-orm';
import { encryptSecret } from './crypto';
import { db } from './db';
import {
	extractPdfText,
	fetchPdfAttachment,
	getValidAccessToken,
	searchGmailMessages
} from './gmail';
import {
	getCandidatePdfPasswords,
	getSavedAccountPdfPasswords,
	inferAccountTypeFromHeader,
	inferInstitutionFromSender
} from './pdfPasswords';
import { decryptPdfBytes } from './pdfDecrypt';
import { buildStatementStorageKey, isR2Configured, putPdfObject, sha256Hex } from './r2';
import {
	accountTable,
	accountStatementTable,
	gmailConnectionTable,
	transactionTable,
	userTable
} from './schema';
import { parseStatementPdf, type ParsedAccountCandidate } from './statementParser';

export const DEFAULT_STATEMENT_QUERY =
	'from:(bank.in OR bankstatement@dcb.bank.in OR yonobysbi@alerts.sbi.bank.in OR Emailstatements.cards@hdfcbank.bank.in OR credit_cards@icici.bank.in OR cc.statements@axis.bank.in OR cardstatement@kotak.bank.in OR statement@idfcfirst.bank.in OR creditcard.estatements@indusind.com) has:attachment filename:pdf newer_than:90d';

type AccountRow = typeof accountTable.$inferSelect;

function isNewerStatement(
	incomingDate: string | null | undefined,
	existingDate: string | null | undefined
): boolean {
	if (!existingDate) return true;
	if (!incomingDate) return false;
	return incomingDate >= existingDate;
}

/** Finds a matching account for a parsed statement or creates a new one, updating balances when newer. */
export async function findOrCreateStatementAccount(opts: {
	userId: number;
	item: ParsedAccountCandidate;
	existingAccounts: AccountRow[];
	pdfPassword?: string | null;
}): Promise<{ account: AccountRow; created: boolean }> {
	const trimmedPdfPassword = opts.pdfPassword?.trim() || null;
	const encryptedPdfPassword = trimmedPdfPassword ? encryptSecret(trimmedPdfPassword) : null;
	const institution = opts.item.institution.toUpperCase();
	const match = opts.existingAccounts.find(
		(a) =>
			a.type === opts.item.type &&
			a.institution === institution &&
			a.accountNo.slice(-4) === opts.item.accountNo.slice(-4)
	);

	if (match) {
		const shouldUpdateBalance = isNewerStatement(opts.item.statementDate, match.statementDate);
		const [updated] = await db
			.update(accountTable)
			.set({
				...(shouldUpdateBalance
					? {
							balance: opts.item.balance,
							creditLimit: opts.item.creditLimit ?? match.creditLimit,
							availableLimit: opts.item.availableLimit ?? match.availableLimit,
							minimumDue: opts.item.minimumDue ?? match.minimumDue,
							dueDate: opts.item.dueDate ?? match.dueDate,
							statementDate: opts.item.statementDate ?? match.statementDate
						}
					: {}),
				productName: match.productName ?? opts.item.productName,
				ifsc: opts.item.ifsc ?? match.ifsc,
				...(encryptedPdfPassword ? { pdfPassword: encryptedPdfPassword } : {}),
				lastSyncedAt: new Date()
			})
			.where(and(eq(accountTable.id, match.id), eq(accountTable.userId, opts.userId)))
			.returning();
		Object.assign(match, updated);
		return { account: updated, created: false };
	}

	const [created] = await db
		.insert(accountTable)
		.values({
			userId: opts.userId,
			type: opts.item.type === 'credit' ? 'credit' : 'savings',
			institution,
			accountNo: opts.item.accountNo,
			ifsc: opts.item.ifsc ?? null,
			balance: opts.item.balance ?? 0,
			creditLimit: opts.item.creditLimit ?? null,
			availableLimit: opts.item.availableLimit ?? null,
			productName: opts.item.productName ?? null,
			minimumDue: opts.item.minimumDue ?? null,
			dueDate: opts.item.dueDate ?? null,
			statementDate: opts.item.statementDate ?? null,
			pdfPassword: encryptedPdfPassword,
			lastSyncedAt: new Date()
		})
		.returning();
	opts.existingAccounts.push(created);
	return { account: created, created: true };
}

/** Saves statement metadata, uploads PDF bytes to R2 (when configured), and imports transactions. */
export async function persistStatementRecordAndPdf(opts: {
	userId: number;
	accountId: number;
	parsed: ParsedAccountCandidate;
	source: 'gmail' | 'upload';
	gmailConnectionId?: number | null;
	gmailMessageId?: string | null;
	filename?: string | null;
	pdfBytes?: Uint8Array | null;
	stagedStorageKey?: string | null;
	sha256?: string | null;
	sizeBytes?: number | null;
}): Promise<{ savedPdf: boolean; importedTxns: number; backfilled: boolean }> {
	const sha256 = opts.sha256 ?? (opts.pdfBytes ? sha256Hex(opts.pdfBytes) : null);
	const sizeBytes = opts.pdfBytes ? opts.pdfBytes.byteLength : (opts.sizeBytes ?? null);

	const [existingByMsg] = opts.gmailMessageId
		? await db
				.select()
				.from(accountStatementTable)
				.where(
					and(
						eq(accountStatementTable.accountId, opts.accountId),
						eq(accountStatementTable.gmailMessageId, opts.gmailMessageId)
					)
				)
		: [];

	const [existingBySha] =
		!existingByMsg && sha256
			? await db
					.select()
					.from(accountStatementTable)
					.where(
						and(
							eq(accountStatementTable.accountId, opts.accountId),
							eq(accountStatementTable.sha256, sha256)
						)
					)
			: [];

	const existing = existingByMsg ?? existingBySha ?? null;
	let storageKey = existing?.storageKey ?? opts.stagedStorageKey ?? null;
	let savedPdf = false;
	let backfilled = false;

	if (!storageKey && opts.pdfBytes && isR2Configured()) {
		storageKey = buildStatementStorageKey({
			userId: opts.userId,
			accountId: opts.accountId,
			statementDate: opts.parsed.statementDate,
			uniquePart: opts.gmailMessageId || sha256?.slice(0, 12) || String(Date.now())
		});
		await putPdfObject(storageKey, opts.pdfBytes);
		savedPdf = true;
		if (existing) backfilled = true;
	} else if (storageKey && !existing) {
		savedPdf = true;
	}

	if (existing) {
		if ((storageKey && !existing.storageKey) || (sha256 && !existing.sha256)) {
			await db
				.update(accountStatementTable)
				.set({
					storageKey: existing.storageKey ?? storageKey,
					sha256: existing.sha256 ?? (existingBySha ? existing.sha256 : sha256),
					sizeBytes: existing.sizeBytes ?? sizeBytes,
					filename: existing.filename ?? opts.filename ?? null
				})
				.where(eq(accountStatementTable.id, existing.id));
		}
	} else {
		await db.insert(accountStatementTable).values({
			userId: opts.userId,
			accountId: opts.accountId,
			statementDate: opts.parsed.statementDate ?? null,
			periodStart: opts.parsed.periodStart ?? null,
			dueDate: opts.parsed.dueDate ?? null,
			totalAmountDue: opts.parsed.type === 'credit' ? (opts.parsed.balance ?? 0) : 0,
			minimumAmountDue: opts.parsed.minimumDue ?? null,
			closingBalance: opts.parsed.type === 'savings' ? (opts.parsed.balance ?? null) : null,
			source: opts.source,
			gmailConnectionId: opts.gmailConnectionId ?? null,
			gmailMessageId: opts.gmailMessageId ?? null,
			filename: opts.filename ?? null,
			storageKey,
			sha256,
			sizeBytes
		});
	}

	let importedTxns = 0;
	const txnPrefix = opts.gmailMessageId ?? (sha256 ? `upload:${sha256}` : null);
	if (opts.parsed.transactions?.length && txnPrefix) {
		const rows = opts.parsed.transactions.map((t, idx) => ({
			amount: t.amount,
			accountId: opts.accountId,
			userId: opts.userId,
			createdAt: new Date(t.date),
			merchant: t.merchant,
			notes: t.description,
			tag: t.tag ?? null,
			excludeFromCashflow: Boolean(t.excludeFromCashflow),
			source: 'email' as const,
			gmailConnectionId: opts.gmailConnectionId ?? null,
			gmailMessageId: `${txnPrefix}:${idx}`
		}));
		const inserted = await db
			.insert(transactionTable)
			.values(rows)
			.onConflictDoNothing({ target: transactionTable.gmailMessageId })
			.returning({ id: transactionTable.id });
		importedTxns = inserted.length;
	}

	return { savedPdf, importedTxns, backfilled };
}

/** Syncs recent bank & credit card statement PDFs from Gmail to R2 and Postgres. */
export async function syncStatementsForConnection(opts: {
	connection: typeof gmailConnectionTable.$inferSelect;
	user: Pick<typeof userTable.$inferSelect, 'id' | 'name' | 'dob' | 'phone'>;
	origin: string;
	query?: string;
	maxEmails?: number;
	maxToProcess?: number;
}): Promise<{
	scanned: number;
	saved: number;
	backfilled: number;
	importedTxns: number;
	locked: number;
	errors: string[];
}> {
	const accessToken = await getValidAccessToken(opts.connection, opts.origin);
	const query = opts.query ?? DEFAULT_STATEMENT_QUERY;
	const emails = await searchGmailMessages(accessToken, query, opts.maxEmails ?? 15);
	if (emails.length === 0) {
		return { scanned: 0, saved: 0, backfilled: 0, importedTxns: 0, locked: 0, errors: [] };
	}

	const existingCycles = await db
		.select({
			gmailMessageId: accountStatementTable.gmailMessageId,
			storageKey: accountStatementTable.storageKey
		})
		.from(accountStatementTable)
		.where(
			and(
				eq(accountStatementTable.userId, opts.user.id),
				inArray(
					accountStatementTable.gmailMessageId,
					emails.map((e) => e.id)
				)
			)
		);

	const r2Enabled = isR2Configured();
	const doneIds = new Set(
		existingCycles
			.filter((c) => c.gmailMessageId && (!r2Enabled || Boolean(c.storageKey)))
			.map((c) => c.gmailMessageId as string)
	);

	const existingAccounts = await db
		.select()
		.from(accountTable)
		.where(eq(accountTable.userId, opts.user.id));

	let saved = 0;
	let backfilled = 0;
	let importedTxns = 0;
	let locked = 0;
	const errors: string[] = [];

	const pending = emails.filter((e) => !doneIds.has(e.id)).slice(0, opts.maxToProcess ?? 6);
	for (const email of pending) {
		try {
			const { filename, bytes } = await fetchPdfAttachment(accessToken, email.id);
			const institution = inferInstitutionFromSender(email.from);
			const accountType = inferAccountTypeFromHeader(`${email.from} ${email.subject} ${filename}`);
			const passwords = getCandidatePdfPasswords({
				name: opts.user.name,
				dob: opts.user.dob,
				phone: opts.user.phone,
				institution,
				accountType,
				customPasswords: getSavedAccountPdfPasswords(existingAccounts, institution, accountType)
			});
			const { text, matchedPassword } = await extractPdfText(bytes, passwords);
			const parsed = parseStatementPdf({ text, from: email.from, subject: email.subject, filename });
			if (!parsed || parsed.unsupported) continue;

			const { account } = await findOrCreateStatementAccount({
				userId: opts.user.id,
				item: parsed,
				existingAccounts
			});
			const { bytes: cleanBytes } = r2Enabled
				? await decryptPdfBytes(bytes, matchedPassword)
				: { bytes };
			const res = await persistStatementRecordAndPdf({
				userId: opts.user.id,
				accountId: account.id,
				parsed,
				source: 'gmail',
				gmailConnectionId: opts.connection.id,
				gmailMessageId: email.id,
				filename,
				pdfBytes: cleanBytes,
				sha256: sha256Hex(bytes)
			});
			if (res.backfilled) backfilled++;
			else if (res.savedPdf || !existingCycles.some((c) => c.gmailMessageId === email.id)) saved++;
			importedTxns += res.importedTxns;
		} catch (err) {
			if (err instanceof Error && err.message === 'PDF_PASSWORD_FAILED') {
				locked++;
			} else {
				errors.push(`${email.subject}: ${err instanceof Error ? err.message : String(err)}`);
			}
		}
	}

	return { scanned: emails.length, saved, backfilled, importedTxns, locked, errors };
}
