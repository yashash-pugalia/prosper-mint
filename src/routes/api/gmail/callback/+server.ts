import { db } from '#lib/server/db.ts';
import { createGmailOAuthClient } from '#lib/server/gmail.ts';
import { gmailConnectionTable } from '#lib/server/schema.ts';
import { redirect, type RequestEvent } from '@sveltejs/kit';
import { OAuth2RequestError } from 'arctic';
import { and, eq } from 'drizzle-orm';

export async function GET(event: RequestEvent): Promise<Response> {
	if (!event.locals.user) {
		return new Response('Unauthorized', { status: 401 });
	}

	const code = event.url.searchParams.get('code');
	const state = event.url.searchParams.get('state');
	const storedState = event.cookies.get('GMAIL_OAUTH_STATE');
	const storedCodeVerifier = event.cookies.get('GMAIL_OAUTH_CODE_VERIFIER');

	event.cookies.delete('GMAIL_OAUTH_STATE', { path: '/' });
	event.cookies.delete('GMAIL_OAUTH_CODE_VERIFIER', { path: '/' });

	if (!code || !state || !storedState || !storedCodeVerifier || state !== storedState) {
		return new Response('Invalid OAuth state', { status: 400 });
	}

	try {
		const gmailOAuth = createGmailOAuthClient(event.url.origin);
		const tokens = await gmailOAuth.validateAuthorizationCode(code, storedCodeVerifier);

		const accessToken = tokens.accessToken();
		const refreshToken = tokens.hasRefreshToken() ? tokens.refreshToken() : null;
		const tokenExpiresAt = tokens.accessTokenExpiresAt();

		const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (!userInfoRes.ok) {
			return new Response('Failed to fetch Google userinfo', { status: 400 });
		}
		const googleUser: { email?: string } = await userInfoRes.json();
		if (!googleUser.email) {
			return new Response('No email returned from Google', { status: 400 });
		}

		let historyId: string | null = null;
		const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (profileRes.ok) {
			const profile: { historyId?: string } = await profileRes.json();
			historyId = profile.historyId ?? null;
		}

		const [existing] = await db
			.select()
			.from(gmailConnectionTable)
			.where(
				and(
					eq(gmailConnectionTable.userId, event.locals.user.id),
					eq(gmailConnectionTable.email, googleUser.email)
				)
			);

		if (existing) {
			await db
				.update(gmailConnectionTable)
				.set({
					accessToken,
					refreshToken: refreshToken ?? existing.refreshToken,
					tokenExpiresAt,
					historyId: historyId ?? existing.historyId,
					status: 'active'
				})
				.where(eq(gmailConnectionTable.id, existing.id));
		} else {
			await db.insert(gmailConnectionTable).values({
				userId: event.locals.user.id,
				email: googleUser.email,
				accessToken,
				refreshToken,
				tokenExpiresAt,
				historyId,
				status: 'active'
			});
		}

		redirect(302, '/accounts?gmail=connected&discover=1');
	} catch (e) {
		if (e instanceof OAuth2RequestError) {
			return new Response('OAuth2 request error', { status: 400 });
		}
		throw e;
	}
}
