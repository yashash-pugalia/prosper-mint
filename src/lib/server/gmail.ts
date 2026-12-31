import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
} from "$app/env/private";
import type { Cookies } from "@sveltejs/kit";
import { Google } from "arctic";
import { and, eq, ne } from "drizzle-orm";
import { google } from "./auth";
import { decryptSecret, encryptSecret } from "./crypto";
import { db } from "./db";
import { gmailConnectionTable } from "./schema";
import { type ParsedTxAlert, parseTxAlertEmail } from "./txAlertParser";

export { extractPdfText } from "./pdfText";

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
    `${origin}/api/gmail/callback`,
  );
}

/** Revokes Google access for deleted connections. Best effort: never throws, so it can't fail the removal. */
/** The connection with that id, or with id 0 any active one; only the user's own. */
export async function findGmailConnection(
  userId: number,
  connectionId: number,
) {
  const [connection] = connectionId
    ? await db
        .select()
        .from(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.id, connectionId),
            eq(gmailConnectionTable.userId, userId),
          ),
        )
    : await db
        .select()
        .from(gmailConnectionTable)
        .where(
          and(
            eq(gmailConnectionTable.userId, userId),
            eq(gmailConnectionTable.status, "active"),
          ),
        );
  return connection ?? null;
}

export async function revokeGmailAccess(
  connections: (typeof gmailConnectionTable.$inferSelect)[],
): Promise<void> {
  const results = await Promise.allSettled(
    connections.map(async (c) => {
      const token = c.refreshToken ?? c.accessToken;
      if (token) await google.revokeToken(decryptSecret(token)!);
    }),
  );
  for (const r of results) {
    if (r.status === "rejected")
      console.error("Gmail token revoke failed:", r.reason);
  }
}

export interface GmailGrant {
  email: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
}

function gmailGrantValues(grant: GmailGrant) {
  return {
    accessToken: encryptSecret(grant.accessToken),
    refreshToken: grant.refreshToken
      ? encryptSecret(grant.refreshToken)
      : undefined,
    tokenExpiresAt: grant.expiresAt,
    status: "active" as const,
  };
}

export async function saveGmailConnection(userId: number, grant: GmailGrant) {
  const values = gmailGrantValues(grant);
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(gmailConnectionTable)
      .values({ userId, email: grant.email, ...values })
      .onConflictDoNothing({ target: gmailConnectionTable.email })
      .returning({ id: gmailConnectionTable.id });
    if (inserted) return { status: "created" } as const;

    const [existing] = await tx
      .select({
        id: gmailConnectionTable.id,
        userId: gmailConnectionTable.userId,
      })
      .from(gmailConnectionTable)
      .where(eq(gmailConnectionTable.email, grant.email))
      .for("update");
    if (!existing) return { status: "retry" } as const;
    if (existing.userId !== userId)
      return { status: "taken", previousConnectionId: existing.id } as const;

    await tx
      .update(gmailConnectionTable)
      .set(values)
      .where(eq(gmailConnectionTable.id, existing.id));
    return { status: "refreshed" } as const;
  });
}

type PendingGmailGrant = GmailGrant & { previousConnectionId: number };

// A grant for a taken address waits in an encrypted cookie until the user confirms the move.
const PENDING_COOKIE = "GMAIL_PENDING";

export function holdGmailGrant(
  cookies: Cookies,
  userId: number,
  grant: PendingGmailGrant,
) {
  cookies.set(PENDING_COOKIE, encryptSecret(JSON.stringify([userId, grant])), {
    path: "/",
    secure: import.meta.env.PROD,
    httpOnly: true,
    maxAge: 60 * 10,
    sameSite: "lax",
  });
}

export function heldGmailGrant(
  cookies: Cookies,
  userId: number,
): PendingGmailGrant | null {
  const value = cookies.get(PENDING_COOKIE);
  if (!value) return null;
  const [owner, grant] = JSON.parse(decryptSecret(value)!);
  if (owner !== userId || typeof grant.previousConnectionId !== "number")
    return null;
  return { ...grant, expiresAt: new Date(grant.expiresAt) };
}

export function dropGmailGrant(cookies: Cookies) {
  cookies.delete(PENDING_COOKIE, { path: "/" });
}

/** Moves the held address to this user. No revoke: that would end the new grant too. */
export async function moveGmailConnection(
  userId: number,
  grant: PendingGmailGrant,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(gmailConnectionTable)
      .where(
        and(
          eq(gmailConnectionTable.id, grant.previousConnectionId),
          eq(gmailConnectionTable.email, grant.email),
          ne(gmailConnectionTable.userId, userId),
        ),
      )
      .returning({ id: gmailConnectionTable.id });
    if (!removed) return false;

    await tx.insert(gmailConnectionTable).values({
      userId,
      email: grant.email,
      ...gmailGrantValues(grant),
    });
    return true;
  });
}

/** Thrown when Gmail rejects the access token (401), e.g. access revoked before tokenExpiresAt. */
export class GmailAuthError extends Error {}

/** Returns a non-expired access token, refreshing and persisting it when needed (or when `force`d). */
export async function getValidAccessToken(
  connection: typeof gmailConnectionTable.$inferSelect,
  origin: string,
  force = false,
): Promise<string> {
  const hasFreshToken =
    !force &&
    connection.accessToken &&
    connection.tokenExpiresAt &&
    connection.tokenExpiresAt.getTime() > Date.now() + 60_000;

  if (hasFreshToken && connection.accessToken)
    return decryptSecret(connection.accessToken)!;

  if (!connection.refreshToken) {
    throw new Error("Missing refresh token; reconnect Gmail.");
  }

  // Decrypt outside the try: a bad key or corrupt value must not mark the connection as errored.
  const refreshToken = decryptSecret(connection.refreshToken)!;
  const oauth = createGmailOAuthClient(origin);
  try {
    const refreshed = await oauth.refreshAccessToken(refreshToken);
    const accessToken = refreshed.accessToken();
    await db
      .update(gmailConnectionTable)
      .set({
        accessToken: encryptSecret(accessToken),
        tokenExpiresAt: refreshed.accessTokenExpiresAt(),
        status: "active",
      })
      .where(eq(gmailConnectionTable.id, connection.id));
    return accessToken;
  } catch (err) {
    await db
      .update(gmailConnectionTable)
      .set({ status: "error" })
      .where(eq(gmailConnectionTable.id, connection.id));
    throw new Error("Gmail access was revoked or expired; reconnect Gmail.", {
      cause: err,
    });
  }
}

/** Runs `fn` with a token; on a 401 force-refreshes once and retries (a failed refresh flags the connection `error`). */
export async function withGmailToken<T>(
  connection: typeof gmailConnectionTable.$inferSelect,
  origin: string,
  fn: (accessToken: string) => Promise<T>,
): Promise<T> {
  try {
    return await fn(await getValidAccessToken(connection, origin));
  } catch (err) {
    if (!(err instanceof GmailAuthError)) throw err;
    return fn(await getValidAccessToken(connection, origin, true));
  }
}

/** Searches Gmail messages matching `query` and returns subject/from/date metadata. */
export async function searchGmailMessages(
  accessToken: string,
  query: string,
  maxResults = 25,
): Promise<GmailEmailSummary[]> {
  const messageIds: string[] = [];
  let pageToken: string | undefined;
  while (messageIds.length < maxResults) {
    const listUrl = new URL(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages",
    );
    listUrl.searchParams.set("q", query);
    listUrl.searchParams.set(
      "maxResults",
      String(Math.min(500, maxResults - messageIds.length)),
    );
    if (pageToken) listUrl.searchParams.set("pageToken", pageToken);

    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (listRes.status === 401)
      throw new GmailAuthError("Gmail rejected the access token");
    if (!listRes.ok) {
      throw new Error(
        `Gmail list failed (${listRes.status}): ${await listRes.text()}`,
      );
    }

    const listData: { messages?: { id: string }[]; nextPageToken?: string } =
      await listRes.json();
    messageIds.push(...(listData.messages ?? []).map(({ id }) => id));
    pageToken = listData.nextPageToken;
    if (!pageToken) break;
  }
  if (messageIds.length === 0) return [];

  const details: GmailEmailSummary[] = [];
  for (let i = 0; i < messageIds.length; i += 20) {
    details.push(
      ...(await Promise.all(
        messageIds.slice(i, i + 20).map(async (id) => {
          const msgUrl = new URL(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}`,
          );
          msgUrl.searchParams.set("format", "metadata");
          msgUrl.searchParams.append("metadataHeaders", "Subject");
          msgUrl.searchParams.append("metadataHeaders", "From");
          msgUrl.searchParams.append("metadataHeaders", "Date");

          const msgRes = await fetch(msgUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (!msgRes.ok) {
            return {
              id,
              subject: `(failed to load: ${msgRes.status})`,
              from: "",
              date: "",
              snippet: "",
            };
          }
          const msg: {
            id: string;
            snippet?: string;
            payload?: { headers?: { name: string; value: string }[] };
          } = await msgRes.json();

          const headers = msg.payload?.headers ?? [];
          const getHeader = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())
              ?.value ?? "";

          return {
            id: msg.id,
            subject: getHeader("Subject") || "(No subject)",
            from: getHeader("From"),
            date: getHeader("Date"),
            snippet: msg.snippet ?? "",
          };
        }),
      )),
    );
  }

  return details;
}

interface GmailMessagePart {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; data?: string };
  parts?: GmailMessagePart[];
}

function findPdfPart(
  part?: GmailMessagePart,
): { filename: string; attachmentId: string } | null {
  if (!part) return null;
  const isPdf =
    part.mimeType === "application/pdf" ||
    part.filename?.toLowerCase().endsWith(".pdf");
  if (isPdf && part.body?.attachmentId) {
    return {
      filename: part.filename || "statement.pdf",
      attachmentId: part.body.attachmentId,
    };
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
  messageId: string,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const msgRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!msgRes.ok) {
    throw new Error(`Failed to fetch message (${msgRes.status})`);
  }

  const msg: { payload?: GmailMessagePart } = await msgRes.json();
  const pdfPart = findPdfPart(msg.payload);
  if (!pdfPart) {
    throw new Error("No PDF attachment found on this email.");
  }

  const attRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/attachments/${pdfPart.attachmentId}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!attRes.ok) {
    throw new Error(`Failed to download attachment (${attRes.status})`);
  }

  const att: { data?: string } = await attRes.json();
  if (!att.data) {
    throw new Error("Attachment payload was empty.");
  }

  const base64 = att.data.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  return { filename: pdfPart.filename, bytes };
}

interface FullGmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: FullGmailPart[];
}

function extractBodyText(part?: FullGmailPart): string {
  if (!part) return "";
  if (
    part.body?.data &&
    (part.mimeType === "text/plain" || part.mimeType === "text/html")
  ) {
    const raw = Buffer.from(
      part.body.data.replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8");
    return part.mimeType === "text/html"
      ? raw.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
      : raw;
  }
  for (const child of part.parts ?? []) {
    const text = extractBodyText(child);
    if (text) return text;
  }
  return "";
}

export interface SyncedTxAlert {
  messageId: string;
  receivedAt: Date;
  alert: ParsedTxAlert;
}

/** Searches and parses bank alert emails in the requested date window. */
// shortcut: 500 candidate alerts per sync, raise the cap if an active cycle exceeds this volume.
export async function fetchTxAlertEmails(
  accessToken: string,
  query: string,
  maxResults = 500,
): Promise<{ alerts: SyncedTxAlert[]; failedToLoad: number }> {
  const emails = await searchGmailMessages(accessToken, query, maxResults);
  const alerts: SyncedTxAlert[] = [];
  let failedToLoad = 0;
  for (let i = 0; i < emails.length; i += 10) {
    const parsedAlerts = await Promise.all(
      emails.slice(i, i + 10).map(async ({ id, date }) => {
        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!msgRes.ok) {
          console.error(`Alert email ${id} failed to load: ${msgRes.status}`);
          failedToLoad++;
          return null;
        }
        const msg: {
          payload?: FullGmailPart & {
            headers?: { name: string; value: string }[];
          };
        } = await msgRes.json();
        const headers = msg.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name.toLowerCase() === name.toLowerCase())
            ?.value ?? "";

        const alert = parseTxAlertEmail({
          subject: getHeader("Subject"),
          from: getHeader("From"),
          dateHeader: getHeader("Date"),
          body: extractBodyText(msg.payload),
        });
        if (!alert)
          console.warn(
            `Alert email ${id} not recognised, from ${getHeader("From")}`,
          );
        const receivedAt = new Date(date);
        return alert
          ? {
              messageId: id,
              receivedAt: Number.isNaN(receivedAt.getTime())
                ? alert.date
                : receivedAt,
              alert,
            }
          : null;
      }),
    );
    alerts.push(
      ...parsedAlerts.filter((alert): alert is SyncedTxAlert => Boolean(alert)),
    );
  }
  return { alerts, failedToLoad };
}
