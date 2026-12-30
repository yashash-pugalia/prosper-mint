import { fail, redirect } from "@sveltejs/kit";
import { count, eq, sql } from "drizzle-orm";
import { loadAccounts } from "#lib/server/accounts.ts";
import { lucia } from "#lib/server/auth.ts";
import { db } from "#lib/server/db.ts";
import { revokeGmailAccess } from "#lib/server/gmail.ts";
import { deletePdfPrefix } from "#lib/server/r2.ts";
import {
  gmailConnectionTable,
  transactionTable,
  userTable,
} from "#lib/server/schema.ts";

export const load = async ({ locals, cookies, url, setHeaders }) => {
  const userId = locals.user?.id;
  let googleProfile: { dob: string; phone: string } | null = null;
  if (!userId) {
    return {
      googleProfile,
      accounts: [],
      gmailConnections: [],
      txnStats: { total: 0, tagged: 0, withMerchant: 0 },
    };
  }

  if (url.searchParams.get("welcome") === "1") {
    const cookie = `google-profile-${userId}`;
    const prefill = cookies.get(cookie);
    if (prefill) {
      setHeaders({ "cache-control": "private, no-store" });
      cookies.delete(cookie, { path: "/profile" });
      const [dob = "", phone = ""] = prefill.split("|");
      googleProfile = { dob, phone };
    }
  }

  const [accounts, gmailConnections, [txnStats]] = await Promise.all([
    loadAccounts(userId),
    db
      .select({
        id: gmailConnectionTable.id,
        email: gmailConnectionTable.email,
        status: gmailConnectionTable.status,
      })
      .from(gmailConnectionTable)
      .where(eq(gmailConnectionTable.userId, userId)),
    db
      .select({
        total: count(),
        tagged: sql<number>`count(*) filter (where ${transactionTable.tag} is not null and ${transactionTable.tag} <> '')::int`,
        withMerchant: sql<number>`count(*) filter (where ${transactionTable.merchant} is not null and ${transactionTable.merchant} <> '')::int`,
      })
      .from(transactionTable)
      .where(eq(transactionTable.userId, userId)),
  ]);

  return {
    googleProfile,
    accounts,
    gmailConnections,
    txnStats: txnStats ?? { total: 0, tagged: 0, withMerchant: 0 },
  };
};

export const actions = {
  update: async ({ request, locals }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    const formData = await request.formData();
    const name = formData.get("name")?.toString().trim();
    const dobRaw = formData.get("dob")?.toString().trim() || null;
    const phoneRaw = formData.get("phone")?.toString().trim() || null;

    if (!name) return fail(400, { message: "Name is required." });
    if (dobRaw) {
      const parsedDob = /^\d{4}-\d{2}-\d{2}$/.test(dobRaw)
        ? new Date(`${dobRaw}T00:00:00Z`)
        : null;
      if (
        !parsedDob ||
        Number.isNaN(parsedDob.getTime()) ||
        parsedDob.toISOString().slice(0, 10) !== dobRaw
      ) {
        return fail(400, { message: "Invalid DOB format." });
      }
    }
    if (phoneRaw && !/^\d{10}$/.test(phoneRaw)) {
      return fail(400, {
        message: "Enter a 10-digit mobile number (digits only).",
      });
    }

    try {
      await db
        .update(userTable)
        .set({ name, dob: dobRaw, phone: phoneRaw })
        .where(eq(userTable.id, userId));
      return { message: "Profile updated" };
    } catch (e) {
      console.error("Error updating profile:", e);
      return fail(500, { message: "Failed to update profile." });
    }
  },
  deleteAccount: async ({ locals, cookies }) => {
    const userId = locals.user?.id;
    if (!userId) return fail(401, { message: "Unauthorized" });

    try {
      const connections = await db
        .select()
        .from(gmailConnectionTable)
        .where(eq(gmailConnectionTable.userId, userId));

      // Files go first: if this fails the account is still there to retry from.
      await Promise.all([
        deletePdfPrefix(`statements/user-${userId}/`),
        deletePdfPrefix(`tmp-statements/user-${userId}/`),
      ]);

      // Every row keyed by user id cascades; the nightly cron clears leftover login codes.
      await db.delete(userTable).where(eq(userTable.id, userId));

      await revokeGmailAccess(connections);
    } catch (e) {
      console.error("Error deleting account:", e);
      return fail(500, { message: "Failed to delete your account." });
    }

    const sessionCookie = lucia.createBlankSessionCookie();
    cookies.set(sessionCookie.name, sessionCookie.value, {
      path: ".",
      ...sessionCookie.attributes,
    });
    redirect(303, "/");
  },
};
