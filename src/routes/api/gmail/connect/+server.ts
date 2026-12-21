import { type RequestEvent, redirect } from "@sveltejs/kit";
import { generateCodeVerifier, generateState } from "arctic";
import { createGmailOAuthClient } from "#lib/server/gmail.ts";

export async function GET(event: RequestEvent): Promise<Response> {
  if (!event.locals.user) {
    redirect(303, "/login");
  }

  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const gmailOAuth = createGmailOAuthClient(event.url.origin);

  const url = gmailOAuth.createAuthorizationURL(state, codeVerifier, [
    "email",
    "https://www.googleapis.com/auth/gmail.readonly",
  ]);
  // Request offline access + consent so Google returns a refresh_token for background/later sync
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  // Preselect the account when reconnecting so a wrong pick doesn't create a second connection.
  const hint = event.url.searchParams.get("email");
  if (hint) url.searchParams.set("login_hint", hint);

  event.cookies.set("GMAIL_OAUTH_STATE", state, {
    path: "/",
    secure: import.meta.env.PROD,
    httpOnly: true,
    maxAge: 60 * 10,
    sameSite: "lax",
  });

  event.cookies.set("GMAIL_OAUTH_CODE_VERIFIER", codeVerifier, {
    path: "/",
    secure: import.meta.env.PROD,
    httpOnly: true,
    maxAge: 60 * 10,
    sameSite: "lax",
  });

  redirect(302, url.toString(), { external: ["https://accounts.google.com"] });
}
