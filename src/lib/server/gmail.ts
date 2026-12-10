import { GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET } from '$env/static/private';
import { Google } from 'arctic';
import { eq } from 'drizzle-orm';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { db } from './db';
import { parseBankAlertEmail, type ParsedEmailAlert } from './emailAlertParser';
import { gmailConnectionTable } from './schema';

export interface GmailEmailSummary {
	id: string;
	subject: string;
	from: string;
	date: string;
	snippet: string;
}

export function createGmailOAuthClient(origin: string) {
	return new Google(
		GOOGLE_OAUTH_CLIENT_ID,
		GOOGLE_OAUTH_CLIENT_SECRET,
		`${origin}/api/gmail/callback`
	);
}

/** Returns a non-expired access token, refreshing and persisting it when needed. */
export async function getValidAccessToken(
	connection: typeof gmailConnectionTable.$inferSelect,
	origin: string
): Promise<string> {
	const hasFreshToken =
		connection.accessToken &&
		connection.tokenExpiresAt &&
		connection.tokenExpiresAt.getTime() > Date.now() + 60_000;

	if (hasFreshToken && connection.accessToken) {
		return connection.accessToken;
	}

	if (!connection.refreshToken) {
		throw new Error('Missing refresh token; reconnect Gmail.');
	}

	const oauth = createGmailOAuthClient(origin);
	try {
		const refreshed = await oauth.refreshAccessToken(connection.refreshToken);
		await db
			.update(gmailConnectionTable)
			.set({
				accessToken: refreshed.accessToken,
				tokenExpiresAt: refreshed.accessTokenExpiresAt,
				status: 'active'
			})
			.where(eq(gmailConnectionTable.id, connection.id));
		return refreshed.accessToken;
	} catch (err) {
		await db
			.update(gmailConnectionTable)
			.set({ status: 'revoked' })
			.where(eq(gmailConnectionTable.id, connection.id));
		throw err;
	}
}

/** Searches Gmail messages matching `query` and returns subject/from/date metadata. */
export async function searchGmailMessages(
	accessToken: string,
	query: string,
	maxResults = 25
): Promise<GmailEmailSummary[]> {
	const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
	listUrl.searchParams.set('q', query);
	listUrl.searchParams.set('maxResults', String(maxResults));

	const listRes = await fetch(listUrl, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});
	if (!listRes.ok) {
		throw new Error(`Gmail list failed (${listRes.status}): ${await listRes.text()}`);
	}

	const listData: { messages?: { id: string }[] } = await listRes.json();
	const messageIds = listData.messages ?? [];
	if (messageIds.length === 0) return [];

	const details = await Promise.all(
		messageIds.map(async ({ id }) => {
			const msgUrl = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}`);
			msgUrl.searchParams.set('format', 'metadata');
			msgUrl.searchParams.append('metadataHeaders', 'Subject');
			msgUrl.searchParams.append('metadataHeaders', 'From');
			msgUrl.searchParams.append('metadataHeaders', 'Date');

			const msgRes = await fetch(msgUrl, {
				headers: { Authorization: `Bearer ${accessToken}` }
			});
			if (!msgRes.ok) {
				return {
					id,
					subject: `(failed to load: ${msgRes.status})`,
					from: '',
					date: '',
					snippet: ''
				};
			}
			const msg: {
				id: string;
				snippet?: string;
				payload?: { headers?: { name: string; value: string }[] };
			} = await msgRes.json();

			const headers = msg.payload?.headers ?? [];
			const getHeader = (name: string) =>
				headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

			return {
				id: msg.id,
				subject: getHeader('Subject') || '(No subject)',
				from: getHeader('From'),
				date: getHeader('Date'),
				snippet: msg.snippet ?? ''
			};
		})
	);

	return details;
}

interface GmailMessagePart {
	filename?: string;
	mimeType?: string;
	body?: { attachmentId?: string; data?: string };
	parts?: GmailMessagePart[];
}

function findPdfPart(part?: GmailMessagePart): { filename: string; attachmentId: string } | null {
	if (!part) return null;
	const isPdf =
		part.mimeType === 'application/pdf' || part.filename?.toLowerCase().endsWith('.pdf');
	if (isPdf && part.body?.attachmentId) {
		return { filename: part.filename || 'statement.pdf', attachmentId: part.body.attachmentId };
	}
	for (const child of part.parts ?? []) {
		const found = findPdfPart(child);
		if (found) return found;
	}
	return null;
}

/** Downloads the first PDF attachment from a Gmail message. */
export async function fetchPdfAttachment(
	accessToken: string,
	messageId: string
): Promise<{ filename: string; bytes: Uint8Array }> {
	const msgRes = await fetch(
		`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`,
		{ headers: { Authorization: `Bearer ${accessToken}` } }
	);
	if (!msgRes.ok) {
		throw new Error(`Failed to fetch message (${msgRes.status})`);
	}

	const msg: { payload?: GmailMessagePart } = await msgRes.json();
	const pdfPart = findPdfPart(msg.payload);
	if (!pdfPart) {
		throw new Error('No PDF attachment found on this email.');
	}

	const attRes = await fetch(
		`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/attachments/${pdfPart.attachmentId}`,
		{ headers: { Authorization: `Bearer ${accessToken}` } }
	);
	if (!attRes.ok) {
		throw new Error(`Failed to download attachment (${attRes.status})`);
	}

	const att: { data?: string } = await attRes.json();
	if (!att.data) {
		throw new Error('Attachment payload was empty.');
	}

	const base64 = att.data.replace(/-/g, '+').replace(/_/g, '/');
	const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
	return { filename: pdfPart.filename, bytes };
}

/** Attempts to unlock `pdfBytes` with `passwords` (and unencrypted) and extracts text. */
export async function extractPdfText(
	pdfBytes: Uint8Array,
	passwords: string[]
): Promise<{ text: string; pageCount: number; matchedPassword: string }> {
	const attempts = ['', ...passwords];

	for (const password of attempts) {
		try {
			// Pass a copy because pdfjs transfers/detaches the underlying ArrayBuffer
			const doc = await getDocument({
				data: pdfBytes.slice(),
				password: password || undefined,
				useSystemFonts: true
			}).promise;

			try {
				const pages: string[] = [];
				for (let i = 1; i <= doc.numPages; i++) {
					const page = await doc.getPage(i);
					const content = await page.getTextContent();
					let pageText = '';
					for (const item of content.items) {
						if ('str' in item) {
							pageText += item.str + (item.hasEOL ? '\n' : ' ');
						}
					}
					pages.push(pageText.trim());
				}
				return {
					text: pages.join('\n\n--- PAGE ---\n\n'),
					pageCount: doc.numPages,
					matchedPassword: password
				};
			} finally {
				await doc.cleanup();
			}
		} catch (err) {
			const name = err instanceof Error ? err.name : '';
			if (name === 'PasswordException') {
				continue;
			}
			throw err;
		}
	}

	throw new Error('PDF_PASSWORD_FAILED');
}

interface FullGmailPart {
	mimeType?: string;
	body?: { data?: string };
	parts?: FullGmailPart[];
}

function extractBodyText(part?: FullGmailPart): string {
	if (!part) return '';
	if (part.body?.data && (part.mimeType === 'text/plain' || part.mimeType === 'text/html')) {
		const raw = Buffer.from(
			part.body.data.replace(/-/g, '+').replace(/_/g, '/'),
			'base64'
		).toString('utf8');
		return part.mimeType === 'text/html'
			? raw.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
			: raw;
	}
	for (const child of part.parts ?? []) {
		const text = extractBodyText(child);
		if (text) return text;
	}
	return '';
}

export interface SyncedGmailAlert {
	messageId: string;
	alert: ParsedEmailAlert;
}

/** Incrementally fetches bank alert emails using Gmail `historyId` (with recent search fallback). */
export async function fetchBankAlertEmails(
	accessToken: string,
	historyId: string | null
): Promise<{ alerts: SyncedGmailAlert[]; newHistoryId: string | null }> {
	let messageIds: string[] = [];
	let newHistoryId: string | null = null;

	if (historyId) {
		const histUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/history');
		histUrl.searchParams.set('startHistoryId', historyId);
		histUrl.searchParams.set('historyTypes', 'messageAdded');
		histUrl.searchParams.set('maxResults', '50');
		const histRes = await fetch(histUrl, {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (histRes.ok) {
			const data: {
				historyId?: string;
				history?: { messagesAdded?: { message: { id: string } }[] }[];
			} = await histRes.json();
			newHistoryId = data.historyId ?? historyId;
			const idSet = new Set<string>();
			for (const entry of data.history ?? []) {
				for (const item of entry.messagesAdded ?? []) {
					if (item.message?.id) idSet.add(item.message.id);
				}
			}
			messageIds = [...idSet].slice(0, 30);
		}
	}

	if (!historyId || (!newHistoryId && messageIds.length === 0)) {
		const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (profileRes.ok) {
			const profile: { historyId?: string } = await profileRes.json();
			newHistoryId = profile.historyId ?? newHistoryId;
		}
		const recent = await searchGmailMessages(
			accessToken,
			'(from:bank.in OR from:hdfcbank.net OR from:icicibank.com OR from:axisbank.com OR from:sbi.co.in) newer_than:14d -filename:pdf',
			20
		);
		messageIds = recent.map((m) => m.id);
	}

	const alerts: SyncedGmailAlert[] = [];
	for (const id of messageIds) {
		const msgRes = await fetch(
			`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
			{ headers: { Authorization: `Bearer ${accessToken}` } }
		);
		if (!msgRes.ok) continue;
		const msg: {
			payload?: FullGmailPart & { headers?: { name: string; value: string }[] };
		} = await msgRes.json();
		const headers = msg.payload?.headers ?? [];
		const getHeader = (name: string) =>
			headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

		const parsed = parseBankAlertEmail({
			subject: getHeader('Subject'),
			from: getHeader('From'),
			dateHeader: getHeader('Date'),
			body: extractBodyText(msg.payload)
		});
		if (parsed) {
			alerts.push({ messageId: id, alert: parsed });
		}
	}

	return { alerts, newHistoryId };
}
