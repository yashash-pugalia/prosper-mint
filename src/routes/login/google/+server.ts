import { redirect } from "@sveltejs/kit";
import type { RequestEvent } from "@sveltejs/kit";
import { generateCodeVerifier, generateState } from "arctic";
import { google } from "#lib/server/auth.ts";
import { googleProfileScopes } from "#lib/server/googleProfile.ts";

export async function GET(event: RequestEvent): Promise<Response> {
  const state = generateState();
  const codeVerifier = generateCodeVerifier();

  const url = google.createAuthorizationURL(state, codeVerifier, [
    "email",
    "profile",
    ...Object.values(googleProfileScopes),
  ]);

  event.cookies.set("GOOGLE_OAUTH_STATE", state, {
    path: "/",
    secure: import.meta.env.PROD,
    httpOnly: true,
    maxAge: 60 * 10,
    sameSite: "lax",
  });

  event.cookies.set("GOOGLE_OAUTH_CODE_VERIFIER", codeVerifier, {
    path: "/",
    secure: import.meta.env.PROD,
    httpOnly: true,
    maxAge: 60 * 10,
    sameSite: "lax",
  });

  redirect(302, url.toString(), { external: ["https://accounts.google.com"] });
}
