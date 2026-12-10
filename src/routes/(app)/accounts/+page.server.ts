import { db } from '#lib/server/db.ts';
import {
	extractPdfText,
	fetchBankAlertEmails,
	fetchPdfAttachment,
	getValidAccessToken,
	searchGmailMessages
} from '#lib/server/gmail.ts';
import {
	getCandidatePdfPasswords,
	inferAccountTypeFromHeader,
	inferInstitutionFromSender
} from '#lib/server/pdfPasswords.ts';
import { decryptPdfBytes } from '#lib/server/pdfDecrypt.ts';
import { parseStatementPdf, type ParsedAccountCandidate } from '#lib/server/statementParser.ts';
import {
	buildStatementStorageKey,
	deletePdfObject,
	isR2Configured,
	putPdfObject,
	sha256Hex
} from '#lib/server/r2.ts';
import {
	DEFAULT_STATEMENT_QUERY,
	findOrCreateStatementAccount,
	persistStatementRecordAndPdf,
	syncStatementsForConnection
} from '#lib/server/statementSync.ts';
import {
	accountTable,
	creditCardCycleTable,
	gmailConnectionTable,
	transactionTable,
	userTable
} from '#lib/server/schema.ts';
import { fail } from '@sveltejs/kit';
import { and, desc, eq, inArray } from 'drizzle-orm';

type DiscoveredStatementFields = {
	gmailMessageId?: string;
	gmailConnectionId?: number;
	filename?: string;
	stagedStorageKey?: string | null;
	sha256?: string | null;
	sizeBytes?: number | null;
};

type DiscoveredCandidate = ParsedAccountCandidate &
	DiscoveredStatementFields & {
		alreadyAdded: boolean;
		extraStatements?: (ParsedAccountCandidate & DiscoveredStatementFields)[];
	};

async function findGmailConnection(userId: number, connectionId: number) {
	const [connection] = connectionId
		? await db
				.select()
				.from(gmailConnectionTable)
				.where(
					and(eq(gmailConnectionTable.id, connectionId), eq(gmailConnectionTable.userId, userId))
				)
		: await db
				.select()
				.from(gmailConnectionTable)
				.where(
					and(eq(gmailConnectionTable.userId, userId), eq(gmailConnectionTable.status, 'active'))
				);
	return connection ?? null;
}

function isValidIsoDate(ymd: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
	const parsed = new Date(`${ymd}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === ymd;
}

async function resolveUnlockProfile(
	formData: FormData,
	user: { id: number; dob?: string | null; phone?: string | null; customerId?: string | null }
): Promise<{ dob: string | null; phone: string | null; customerId: string | null }> {
	const dobInput = formData.get('dob')?.toString().trim() || null;
	const phoneInput = formData.get('phone')?.toString().trim() || null;
	const customerIdInput = formData.get('customerId')?.toString().trim() || null;

	const patch: Partial<typeof userTable.$inferInsert> = {};
	let dob = user.dob ?? null;
	if (dobInput && isValidIsoDate(dobInput) && dobInput !== dob) {
		patch.dob = dobInput;
		dob = dobInput;
	}
	let phone = user.phone ?? null;
	if (phoneInput && phoneInput.replace(/\D/g, '').length >= 5 && phoneInput !== phone) {
		patch.phone = phoneInput;
		phone = phoneInput;
	}
	let customerId = user.customerId ?? null;
	if (customerIdInput && customerIdInput !== customerId) {
		patch.customerId = customerIdInput;
		customerId = customerIdInput;
	}
	if (Object.keys(patch).length > 0) {
		await db.update(userTable).set(patch).where(eq(userTable.id, user.id));
	}
	return { dob, phone, customerId };
}

export const load = async ({ locals }) => {
	const userId = locals.user?.id;
	if (!userId) return { gmailConnections: [], accountTransactions: [], cardCycles: [] };

	const [gmailConnections, statementAccounts, accountTransactions] = await Promise.all([
		db
			.select({
				id: gmailConnectionTable.id,
				email: gmailConnectionTable.email,
				status: gmailConnectionTable.status,
				lastSyncedAt: gmailConnectionTable.lastSyncedAt
			})
			.from(gmailConnectionTable)
			.where(eq(gmailConnectionTable.userId, userId)),
		db
			.select({ id: accountTable.id })
			.from(accountTable)
			.where(
				and(eq(accountTable.userId, userId), inArray(accountTable.type, ['savings', 'credit']))
			),
		db
			.select()
			.from(transactionTable)
			.where(eq(transactionTable.userId, userId))
			.orderBy(desc(transactionTable.createdAt))
	]);

	const statementAccountIds = statementAccounts.map((a) => a.id);
	const cardCycles = statementAccountIds.length
		? await db
				.select()
				.from(creditCardCycleTable)
				.where(
					and(
						eq(creditCardCycleTable.userId, userId),
						inArray(creditCardCycleTable.accountId, statementAccountIds)
					)
				)
				.orderBy(desc(creditCardCycleTable.statementDate), desc(creditCardCycleTable.createdAt))
		: [];

	return { gmailConnections, accountTransactions, cardCycles };
};

export const actions = {
	delete: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Account id is required.' });

		try {
			const storedRows = isR2Configured()
				? await db
						.select({ storageKey: creditCardCycleTable.storageKey })
						.from(creditCardCycleTable)
						.where(
							and(eq(creditCardCycleTable.accountId, id), eq(creditCardCycleTable.userId, userId))
						)
				: [];

			await db
				.delete(accountTable)
				.where(and(eq(accountTable.id, id), eq(accountTable.userId, userId)));

			if (storedRows.length > 0) {
				await Promise.allSettled(
					storedRows
						.map((r) => r.storageKey)
						.filter((k): k is string => Boolean(k))
						.map((k) => deletePdfObject(k))
				);
			}
			return { message: 'Account deleted successfully' };
		} catch (e) {
			return fail(500, { message: `Error deleting Account: ${e}` });
		}
	},

	addWalletOrCash: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const type = formData.get('type')?.toString() === 'cash' ? 'cash' : 'wallet';
		const nickname =
			formData.get('nickname')?.toString().trim() || (type === 'cash' ? 'Cash on Hand' : 'Wallet');
		const balance = Number(formData.get('balance') ?? 0) || 0;
		const accountNo =
			formData.get('accountNo')?.toString().trim() || nickname.slice(0, 4).toUpperCase();

		await db.insert(accountTable).values({
			userId,
			type,
			institution: type === 'cash' ? 'CASH' : 'WALLET',
			nickname,
			accountNo,
			balance,
			includeInNetWorth: true
		});

		return { message: `${nickname} added.` };
	},

	updateAccountMeta: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!id) return fail(400, { message: 'Account id is required.' });

		const patch: Partial<typeof accountTable.$inferInsert> = {};
		if (formData.has('nickname')) {
			patch.nickname = formData.get('nickname')?.toString().trim() || null;
		}
		if (formData.has('cardName')) {
			patch.cardName = formData.get('cardName')?.toString().trim() || null;
		}
		if (formData.has('balance')) {
			const bal = Number(formData.get('balance'));
			if (!Number.isNaN(bal)) patch.balance = bal;
		}
		if (formData.has('includeInNetWorth')) {
			patch.includeInNetWorth = formData.get('includeInNetWorth') === 'true';
		}
		if (formData.has('isClosed')) {
			patch.isClosed = formData.get('isClosed') === 'true';
		}
		if (formData.has('parentAccountId')) {
			const p = Number(formData.get('parentAccountId'));
			if (Number.isInteger(p) && p > 0 && p !== id) {
				const [parent] = await db
					.select({ id: accountTable.id })
					.from(accountTable)
					.where(and(eq(accountTable.id, p), eq(accountTable.userId, userId)));
				patch.parentAccountId = parent?.id ?? null;
			} else {
				patch.parentAccountId = null;
			}
		}

		if (Object.keys(patch).length === 0) return { message: 'No changes.' };

		await db
			.update(accountTable)
			.set(patch)
			.where(and(eq(accountTable.id, id), eq(accountTable.userId, userId)));

		return { message: 'Account updated.' };
	},

	toggleCyclePaid: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const cycleId = Number(formData.get('cycleId'));
		const paid = formData.get('paid') === 'true';
		if (!cycleId) return fail(400, { message: 'Cycle id is required.' });

		const [cycle] = await db
			.select()
			.from(creditCardCycleTable)
			.where(and(eq(creditCardCycleTable.id, cycleId), eq(creditCardCycleTable.userId, userId)));
		if (!cycle) return fail(404, { message: 'Cycle not found.' });

		await db
			.update(creditCardCycleTable)
			.set({
				paid,
				amountPaid: paid ? cycle.totalAmountDue : 0
			})
			.where(and(eq(creditCardCycleTable.id, cycleId), eq(creditCardCycleTable.userId, userId)));

		return { message: paid ? 'Marked cycle as paid.' : 'Marked cycle as unpaid.' };
	},

	disconnectGmail: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const connectionId = Number(formData.get('connectionId'));
		if (!connectionId) return fail(400, { message: 'Gmail connection ID is required.' });

		try {
			await db
				.delete(gmailConnectionTable)
				.where(
					and(eq(gmailConnectionTable.id, connectionId), eq(gmailConnectionTable.userId, userId))
				);
			return { message: 'Gmail disconnected' };
		} catch (e) {
			return fail(500, { message: `Error disconnecting Gmail: ${e}` });
		}
	},

	syncAlerts: async ({ request, locals, url }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const connection = await findGmailConnection(userId, Number(formData.get('connectionId')));

		if (!connection) return fail(404, { message: 'No active Gmail connection found.' });

		try {
			const accessToken = await getValidAccessToken(connection, url.origin);
			const { alerts, newHistoryId } = await fetchBankAlertEmails(
				accessToken,
				connection.historyId
			);

			const existingAccounts = await db
				.select()
				.from(accountTable)
				.where(eq(accountTable.userId, userId));

			let insertedCount = 0;
			let createdAccounts = 0;

			for (const { messageId, alert } of alerts) {
				let account = existingAccounts.find(
					(a) =>
						a.type === alert.accountType &&
						a.institution === alert.institution &&
						a.accountNo.slice(-4) === alert.last4
				);

				if (!account) {
					const [created] = await db
						.insert(accountTable)
						.values({
							userId,
							type: alert.accountType,
							institution: alert.institution,
							accountNo: alert.last4,
							balance:
								alert.availableBalance ??
								(alert.accountType === 'credit' ? Math.abs(alert.amount) : 0),
							availableLimit: alert.availableLimit,
							lastSyncedAt: new Date()
						})
						.returning();
					account = created;
					existingAccounts.push(created);
					createdAccounts++;
				} else {
					const patch: Partial<typeof accountTable.$inferInsert> = { lastSyncedAt: new Date() };
					if (alert.availableBalance !== null) patch.balance = alert.availableBalance;
					if (alert.availableLimit !== null) patch.availableLimit = alert.availableLimit;
					await db.update(accountTable).set(patch).where(eq(accountTable.id, account.id));
				}

				const inserted = await db
					.insert(transactionTable)
					.values({
						userId,
						accountId: account.id,
						amount: alert.amount,
						createdAt: alert.date,
						merchant: alert.merchant,
						notes: alert.notes,
						tag: alert.tag,
						excludeFromCashflow: alert.excludeFromCashflow,
						source: 'email',
						gmailConnectionId: connection.id,
						gmailMessageId: `alert:${messageId}`
					})
					.onConflictDoNothing({ target: transactionTable.gmailMessageId })
					.returning({ id: transactionTable.id });

				insertedCount += inserted.length;
			}

			await db
				.update(gmailConnectionTable)
				.set({
					historyId: newHistoryId ?? connection.historyId,
					lastSyncedAt: new Date()
				})
				.where(eq(gmailConnectionTable.id, connection.id));

			return {
				message: `Synced ${insertedCount} new alert transaction(s)${createdAccounts ? ` and ${createdAccounts} new account(s)` : ''}.`
			};
		} catch (e) {
			return fail(500, { message: `Alert sync failed: ${e}` });
		}
	},

	syncStatements: async ({ request, locals, url }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const connection = await findGmailConnection(userId, Number(formData.get('connectionId')));

		if (!connection) return fail(404, { message: 'No active Gmail connection found.' });

		try {
			const res = await syncStatementsForConnection({
				connection,
				user: {
					id: userId,
					name: locals.user?.name ?? null,
					dob: locals.user?.dob ?? null,
					phone: locals.user?.phone ?? null,
					customerId: locals.user?.customerId ?? null
				},
				origin: url.origin,
				query: DEFAULT_STATEMENT_QUERY,
				maxEmails: 15,
				maxToProcess: 8
			});
			const parts = [
				`Saved ${res.saved} statement PDF(s)`,
				res.backfilled ? `backfilled ${res.backfilled}` : '',
				res.importedTxns ? `imported ${res.importedTxns} transaction(s)` : '',
				res.locked ? `${res.locked} password-locked` : ''
			].filter(Boolean);
			return { message: `${parts.join(', ')}.` };
		} catch (e) {
			return fail(500, { message: `Statement sync failed: ${e}` });
		}
	},

	uploadPdf: async ({ request, locals }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const file = formData.get('pdf');
		const customPassword = formData.get('customPassword')?.toString() || null;

		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { message: 'Please select a PDF file.' });
		}

		const {
			dob: effectiveDob,
			phone: effectivePhone,
			customerId: effectiveCustomerId
		} = await resolveUnlockProfile(formData, {
			id: userId,
			dob: locals.user?.dob,
			phone: locals.user?.phone,
			customerId: locals.user?.customerId
		});

		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const passwords = getCandidatePdfPasswords({
				name: locals.user?.name,
				dob: effectiveDob,
				phone: effectivePhone,
				customerId: effectiveCustomerId,
				accountType: inferAccountTypeFromHeader(file.name),
				customPassword
			});
			const { text, matchedPassword } = await extractPdfText(bytes, passwords);
			const parsed = parseStatementPdf({ text, subject: file.name });

			if (!parsed) {
				return fail(400, {
					message: `Unsupported statement format in ${file.name}.`
				});
			}

			const sha256 = sha256Hex(bytes);
			let uploadBytes: Uint8Array = bytes;
			let stagedStorageKey: string | null = null;
			if (isR2Configured()) {
				({ bytes: uploadBytes } = await decryptPdfBytes(bytes, matchedPassword));
				stagedStorageKey = buildStatementStorageKey({
					userId,
					accountId: 'uploads',
					statementDate: parsed.statementDate,
					uniquePart: sha256.slice(0, 16)
				});
				await putPdfObject(stagedStorageKey, uploadBytes);
			}
			const sizeBytes = uploadBytes.byteLength;

			const existingAccounts = await db
				.select()
				.from(accountTable)
				.where(eq(accountTable.userId, userId));

			const alreadyAdded = existingAccounts.some(
				(a) =>
					a.type === parsed.type &&
					a.institution === parsed.institution &&
					a.accountNo.slice(-4) === parsed.accountNo.slice(-4)
			);

			return {
				discovery: {
					connectionId: 0,
					connectionEmail: `Upload: ${file.name}`,
					query: file.name,
					emailCount: 1,
					needsDobOrPassword: false,
					accounts: [
						{
							...parsed,
							alreadyAdded,
							filename: file.name,
							stagedStorageKey,
							sha256,
							sizeBytes
						}
					] as DiscoveredCandidate[],
					lockedSubjects: [] as string[],
					errors: [] as string[]
				}
			};
		} catch (e) {
			if (e instanceof Error && e.message === 'PDF_PASSWORD_FAILED') {
				return fail(400, {
					message:
						'Could not unlock PDF. Check your DOB / Customer ID or enter the custom PDF password.'
				});
			}
			return fail(500, { message: `Error parsing PDF: ${e}` });
		}
	},

	discoverAccounts: async ({ request, locals, url }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const query = formData.get('query')?.toString().trim() || DEFAULT_STATEMENT_QUERY;
		const customPassword = formData.get('customPassword')?.toString() || null;

		const connection = await findGmailConnection(userId, Number(formData.get('connectionId')));

		if (!connection) return fail(404, { message: 'No active Gmail connection found.' });

		const {
			dob: effectiveDob,
			phone: effectivePhone,
			customerId: effectiveCustomerId
		} = await resolveUnlockProfile(formData, {
			id: userId,
			dob: locals.user?.dob,
			phone: locals.user?.phone,
			customerId: locals.user?.customerId
		});

		try {
			const accessToken = await getValidAccessToken(connection, url.origin);
			const emails = await searchGmailMessages(accessToken, query, 15);

			if (!effectiveDob && !effectiveCustomerId && !customPassword) {
				return {
					discovery: {
						connectionId: connection.id,
						connectionEmail: connection.email,
						query,
						emailCount: emails.length,
						needsDobOrPassword: emails.length > 0,
						accounts: [] as DiscoveredCandidate[],
						lockedSubjects: emails.map((e) => e.subject),
						errors: [] as string[]
					}
				};
			}

			const existingAccounts = await db
				.select()
				.from(accountTable)
				.where(eq(accountTable.userId, userId));

			const discoveredMap = new Map<string, DiscoveredCandidate>();
			const lockedSubjects: string[] = [];
			const errors: string[] = [];

			const scanEmail = async (email: (typeof emails)[number]) => {
				try {
					const { filename, bytes } = await fetchPdfAttachment(accessToken, email.id);
					const institution = inferInstitutionFromSender(email.from);
					const accountType = inferAccountTypeFromHeader(
						`${email.from} ${email.subject} ${filename}`
					);
					const passwords = getCandidatePdfPasswords({
						name: locals.user?.name,
						dob: effectiveDob,
						phone: effectivePhone,
						customerId: effectiveCustomerId,
						institution,
						accountType,
						customPassword
					});
					const { text } = await extractPdfText(bytes, passwords);
					const parsed = parseStatementPdf({ text, from: email.from, subject: email.subject });
					if (!parsed) return { error: `Unrecognized format: ${email.subject}` };

					return {
						candidate: {
							...parsed,
							alreadyAdded: existingAccounts.some(
								(a) =>
									a.type === parsed.type &&
									a.institution === parsed.institution &&
									a.accountNo.slice(-4) === parsed.accountNo.slice(-4)
							),
							gmailMessageId: email.id,
							gmailConnectionId: connection.id,
							filename
						}
					};
				} catch (err) {
					if (err instanceof Error && err.message === 'PDF_PASSWORD_FAILED') {
						return { locked: email.subject };
					} else {
						const msg = err instanceof Error ? err.message : String(err);
						console.error('discoverAccounts error:', email.subject, err);
						return { error: `${email.subject}: ${msg}` };
					}
				}
			};

			// Keep the scan bounded while avoiding a slow serial download/decrypt loop.
			for (let i = 0; i < emails.length; i += 3) {
				const results = await Promise.all(emails.slice(i, i + 3).map(scanEmail));
				for (const result of results) {
					if (result.locked) lockedSubjects.push(result.locked);
					if (result.error) errors.push(result.error);
					if (!result.candidate) continue;
					const candidate = result.candidate;
					const key = `${candidate.type}:${candidate.institution}:${candidate.accountNo}`;
					const existingCandidate = discoveredMap.get(key);
					if (existingCandidate) {
						existingCandidate.extraStatements ??= [];
						existingCandidate.extraStatements.push(candidate);
					} else {
						discoveredMap.set(key, { ...candidate, extraStatements: [] });
					}
				}
			}

			return {
				discovery: {
					connectionId: connection.id,
					connectionEmail: connection.email,
					query,
					emailCount: emails.length,
					needsDobOrPassword: discoveredMap.size === 0 && lockedSubjects.length > 0,
					accounts: [...discoveredMap.values()],
					lockedSubjects,
					errors
				}
			};
		} catch (e) {
			return fail(500, { message: `Error discovering accounts: ${e}` });
		}
	},

	confirmAccounts: async ({ request, locals, url }) => {
		const userId = locals.user?.id;
		if (!userId) return fail(401, { message: 'Unauthorized' });

		const formData = await request.formData();
		const raw = formData.get('accounts');
		const customPassword = formData.get('customPassword')?.toString() || null;
		if (typeof raw !== 'string') {
			return fail(400, { message: 'No accounts selected.' });
		}

		let selected: DiscoveredCandidate[];
		try {
			selected = JSON.parse(raw);
		} catch {
			return fail(400, { message: 'Invalid accounts payload.' });
		}

		if (!Array.isArray(selected) || selected.length !== 1) {
			return fail(400, { message: 'Review and add one account at a time.' });
		}

		const existing = await db.select().from(accountTable).where(eq(accountTable.userId, userId));
		const tokenCache = new Map<number, string>();
		const r2Enabled = isR2Configured();

		let added = 0;
		let updated = 0;
		let importedTxns = 0;
		let savedPdfs = 0;

		for (const item of selected) {
			const { account, created } = await findOrCreateStatementAccount({
				userId,
				item,
				existingAccounts: existing
			});
			if (created) added++;
			else updated++;

			const statements = [item, ...(item.extraStatements ?? [])];
			for (const stmt of statements) {
				// Only trust staged R2 keys created under the authenticated user's upload prefix.
				const stagedStorageKey =
					typeof stmt.stagedStorageKey === 'string' &&
					stmt.stagedStorageKey.startsWith(`statements/${userId}/uploads/`) &&
					!stmt.stagedStorageKey.includes('..')
						? stmt.stagedStorageKey
						: null;
				let pdfBytes: Uint8Array | null = null;
				let rawSha256: string | null = null;
				if (r2Enabled && stmt.gmailMessageId && stmt.gmailConnectionId && !stagedStorageKey) {
					const [existingRow] = await db
						.select({ storageKey: creditCardCycleTable.storageKey })
						.from(creditCardCycleTable)
						.where(
							and(
								eq(creditCardCycleTable.accountId, account.id),
								eq(creditCardCycleTable.gmailMessageId, stmt.gmailMessageId)
							)
						);
					if (!existingRow?.storageKey) {
						let accessToken = tokenCache.get(stmt.gmailConnectionId);
						if (!accessToken) {
							const [conn] = await db
								.select()
								.from(gmailConnectionTable)
								.where(
									and(
										eq(gmailConnectionTable.id, stmt.gmailConnectionId),
										eq(gmailConnectionTable.userId, userId)
									)
								);
							if (conn) {
								accessToken = await getValidAccessToken(conn, url.origin);
								tokenCache.set(conn.id, accessToken);
							}
						}
						if (accessToken) {
							try {
								const att = await fetchPdfAttachment(accessToken, stmt.gmailMessageId);
								rawSha256 = sha256Hex(att.bytes);
								const passwords = getCandidatePdfPasswords({
									name: locals.user?.name,
									dob: locals.user?.dob,
									phone: locals.user?.phone,
									customerId: locals.user?.customerId,
									institution: stmt.institution,
									accountType: stmt.type,
									customPassword
								});
								({ bytes: pdfBytes } = await decryptPdfBytes(att.bytes, passwords));
							} catch (err) {
								console.error('Failed to fetch statement PDF for R2:', stmt.gmailMessageId, err);
							}
						}
					}
				}

				const saved = await persistStatementRecordAndPdf({
					userId,
					accountId: account.id,
					parsed: stmt,
					source: stmt.gmailMessageId ? 'gmail' : 'upload',
					gmailConnectionId: stmt.gmailConnectionId ?? null,
					gmailMessageId: stmt.gmailMessageId ?? null,
					filename: stmt.filename ?? null,
					pdfBytes,
					stagedStorageKey,
					sha256: rawSha256 ?? stmt.sha256 ?? null,
					sizeBytes: stmt.sizeBytes ?? null
				});
				if (saved.savedPdf || saved.backfilled) savedPdfs++;
				importedTxns += saved.importedTxns;
			}
		}

		return {
			message: `Added ${added} account(s)${updated ? `, updated ${updated}` : ''}${savedPdfs ? `, saved ${savedPdfs} PDF(s)` : ''}, imported ${importedTxns} transaction(s).`,
			confirmedAccount: {
				type: selected[0].type,
				institution: selected[0].institution,
				accountNo: selected[0].accountNo
			}
		};
	}
};
