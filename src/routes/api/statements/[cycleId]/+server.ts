import { db } from '#lib/server/db.ts';
import { decryptSecret } from '#lib/server/crypto.ts';
import { fetchPdfAttachment, getValidAccessToken } from '#lib/server/gmail.ts';
import { decryptPdfBytes } from '#lib/server/pdfDecrypt.ts';
import { getCandidatePdfPasswords } from '#lib/server/pdfPasswords.ts';
import {
	buildStatementStorageKey,
	createPresignedPdfUrl,
	isR2Configured,
	putPdfObject,
	sha256Hex
} from '#lib/server/r2.ts';
import { accountTable, accountStatementTable, gmailConnectionTable } from '#lib/server/schema.ts';
import type { RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const userId = locals.user?.id;
	if (!userId) return new Response('Unauthorized', { status: 401 });

	const cycleId = Number(params.cycleId);
	if (!Number.isInteger(cycleId) || cycleId <= 0) {
		return new Response('Invalid cycle ID', { status: 400 });
	}

	const [cycle] = await db
		.select()
		.from(accountStatementTable)
		.where(and(eq(accountStatementTable.id, cycleId), eq(accountStatementTable.userId, userId)));

	if (!cycle) {
		return new Response('Statement not found', { status: 404 });
	}

	const wantsJson = url.searchParams.get('format') === 'json';

	if (cycle.storageKey && isR2Configured()) {
		const signedUrl = createPresignedPdfUrl(
			cycle.storageKey,
			cycle.filename || 'statement.pdf',
			60
		);
		return wantsJson ? Response.json({ url: signedUrl }) : Response.redirect(signedUrl, 302);
	}

	if (!cycle.gmailMessageId || !cycle.gmailConnectionId) {
		return new Response('Statement PDF is not stored', { status: 404 });
	}

	const [connection] = await db
		.select()
		.from(gmailConnectionTable)
		.where(
			and(
				eq(gmailConnectionTable.id, cycle.gmailConnectionId),
				eq(gmailConnectionTable.userId, userId)
			)
		);

	if (!connection) {
		return new Response('Gmail connection not found', { status: 404 });
	}

	const accessToken = await getValidAccessToken(connection, url.origin);
	const { filename, bytes } = await fetchPdfAttachment(accessToken, cycle.gmailMessageId);
	const [account] = await db
		.select({
			institution: accountTable.institution,
			type: accountTable.type,
			pdfPassword: accountTable.pdfPassword
		})
		.from(accountTable)
		.where(and(eq(accountTable.id, cycle.accountId), eq(accountTable.userId, userId)));
	const passwords = getCandidatePdfPasswords({
		name: locals.user?.name,
		dob: locals.user?.dob,
		phone: locals.user?.phone,
		customPassword: decryptSecret(account?.pdfPassword),
		institution: account?.institution,
		accountType: account?.type === 'credit' || account?.type === 'savings' ? account.type : null
	});
	const { bytes: uploadBytes } = await decryptPdfBytes(bytes, passwords);

	// Lazy-backfill older Gmail-only cycles to R2 on first view.
	let backfilledKey: string | null = null;
	if (isR2Configured()) {
		try {
			const storageKey = buildStatementStorageKey({
				userId,
				accountId: cycle.accountId,
				statementDate: cycle.statementDate,
				uniquePart: cycle.gmailMessageId
			});
			await putPdfObject(storageKey, uploadBytes);
			await db
				.update(accountStatementTable)
				.set({
					storageKey,
					sha256: cycle.sha256 ?? sha256Hex(bytes),
					sizeBytes: uploadBytes.byteLength,
					filename: cycle.filename ?? filename
				})
				.where(eq(accountStatementTable.id, cycle.id));
			backfilledKey = storageKey;
		} catch (err) {
			console.error('Lazy R2 backfill failed:', err);
		}
	}

	if (wantsJson) {
		const targetUrl = backfilledKey
			? createPresignedPdfUrl(backfilledKey, cycle.filename || filename, 60)
			: `/api/statements/${cycle.id}`;
		return Response.json({ url: targetUrl });
	}

	const safeDownloadName = (cycle.filename || filename).replace(/["\r\n]/g, '') || 'statement.pdf';
	return new Response(Buffer.from(uploadBytes), {
		headers: {
			'Content-Type': 'application/pdf',
			'Content-Disposition': `inline; filename="${safeDownloadName}"`
		}
	});
};
