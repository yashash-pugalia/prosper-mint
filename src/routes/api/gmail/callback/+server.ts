import { type RequestEvent, redirect } from "@sveltejs/kit";
import { OAuth2RequestError } from "arctic";
import {
  createGmailOAuthClient,
  holdGmailGrant,
  saveGmailConnection,
} from "#lib/server/gmail.ts";

export async function GET(event: RequestEvent): Promise<Response> {
  if (!event.locals.user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const code = event.url.searchParams.get("code");
  const state = event.url.searchParams.get("state");
  const storedState = event.cookies.get("GMAIL_OAUTH_STATE");
  const storedCodeVerifier = event.cookies.get("GMAIL_OAUTH_CODE_VERIFIER");

  event.cookies.delete("GMAIL_OAUTH_STATE", { path: "/" });
  event.cookies.delete("GMAIL_OAUTH_CODE_VERIFIER", { path: "/" });

  if (
    !code ||
    !state ||
    !storedState ||
    !storedCodeVerifier ||
    state !== storedState
  ) {
    return new Response("Invalid OAuth state", { status: 400 });
  }

  try {
    const gmailOAuth = createGmailOAuthClient(event.url.origin);
    const tokens = await gmailOAuth.validateAuthorizationCode(
      code,
      storedCodeVerifier,
    );

    const accessToken = tokens.accessToken();

    const userInfoRes = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (!userInfoRes.ok) {
      return new Response("Failed to fetch Google userinfo", { status: 400 });
    }
    const googleUser: { email?: string } = await userInfoRes.json();
    if (!googleUser.email) {
      return new Response("No email returned from Google", { status: 400 });
    }

    const userId = event.locals.user.id;
    const grant = {
      email: googleUser.email,
      accessToken,
      refreshToken: tokens.hasRefreshToken() ? tokens.refreshToken() : null,
      expiresAt: tokens.accessTokenExpiresAt(),
    };

    // One user per Gmail: the Accounts page asks before moving it.
    const connection = await saveGmailConnection(userId, grant);
    if (connection.status === "taken") {
      holdGmailGrant(event.cookies, userId, {
        ...grant,
        previousConnectionId: connection.previousConnectionId,
      });
      return redirect(302, "/accounts");
    }
    if (connection.status === "retry")
      return new Response(
        "The Gmail connection changed. Connect Gmail again.",
        {
          status: 409,
        },
      );

    // Only a new connection opens account discovery; a reconnect goes back to Connected emails.
    redirect(
      302,
      connection.status === "created"
        ? "/accounts?gmail=connected&discover=1"
        : "/profile?gmail=connected",
    );
  } catch (e) {
    if (e instanceof OAuth2RequestError) {
      return new Response("OAuth2 request error", { status: 400 });
    }
    throw e;
  }
}
