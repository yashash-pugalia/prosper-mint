import { db } from '#lib/server/db.ts';
import { gmailConnectionTable, userTable } from '#lib/server/schema.ts';
import { syncStatementsForConnection } from '#lib/server/statementSync.ts';
import type { RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';

export const GET: RequestHandler = async ({ request, url }) => {
	const secret = process.env.CRON_SECRET?.trim();
	if (!secret) {
		return new Response('CRON_SECRET is not configured', { status: 500 });
	}
	const expected = Buffer.from(`Bearer ${secret}`);
	const provided = Buffer.from(request.headers.get('authorization') ?? '');
	if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
		return new Response('Unauthorized', { status: 401 });
	}

	const activeConnections = await db
		.select({
			connection: gmailConnectionTable,
			user: {
				id: userTable.id,
				name: userTable.name,
				dob: userTable.dob,
				phone: userTable.phone,
				customerId: userTable.customerId
			}
		})
		.from(gmailConnectionTable)
		.innerJoin(userTable, eq(gmailConnectionTable.userId, userTable.id))
		.where(eq(gmailConnectionTable.status, 'active'));

	const results = [];
	for (const row of activeConnections) {
		try {
			const summary = await syncStatementsForConnection({
				connection: row.connection,
				user: row.user,
				origin: url.origin,
				maxEmails: 10,
				maxToProcess: 5
			});
			results.push({ connectionId: row.connection.id, ...summary });
		} catch (err) {
			results.push({
				connectionId: row.connection.id,
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}

	return Response.json({ syncedConnections: activeConnections.length, results });
};
