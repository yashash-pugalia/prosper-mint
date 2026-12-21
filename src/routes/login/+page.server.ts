import { dev } from "$app/env";
import { RESEND_API_KEY, RESEND_FROM } from "$app/env/private";
import { fail, redirect } from "@sveltejs/kit";
import { eq, sql } from "drizzle-orm";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { lucia } from "#lib/server/auth.ts";
import { db } from "#lib/server/db.ts";
import { emailOtpTable, userTable } from "#lib/server/schema.ts";

function hashOtp(email: string, code: string): string {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}

export const actions = {
  sendOtp: async ({ request }) => {
    const formData = await request.formData();
    const email = formData.get("email")?.toString().trim().toLowerCase() ?? "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail(400, { message: "Enter a valid email address." });
    }
    if (!dev && !RESEND_API_KEY) {
      return fail(500, { message: "Email login is not configured." });
    }

    const code = randomInt(100000, 1000000).toString();
    const codeHash = hashOtp(email, code);
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    await db
      .insert(emailOtpTable)
      .values({ email, codeHash, expiresAt, attempts: 0 })
      .onConflictDoUpdate({
        target: emailOtpTable.email,
        set: { codeHash, expiresAt, attempts: 0 },
      });

    if (RESEND_API_KEY) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: RESEND_FROM || "Prosper Mint <login@mail.prosper.yashash.com>",
          to: [email],
          subject: `Your Prosper Mint login code: ${code}`,
          text: `Your one-time login code is ${code}. It expires in 10 minutes.`,
        }),
      });
      if (!res.ok) {
        return fail(500, {
          message: "Failed to send login email. Check RESEND_API_KEY.",
        });
      }
    } else {
      console.log(`[email-otp] ${email} -> ${code}`);
    }

    return {
      otpSent: true,
      email,
      message: `One-time code sent to ${email}`,
      ...(dev && !RESEND_API_KEY ? { devCode: code } : {}),
    };
  },

  verifyOtp: async ({ request, cookies }) => {
    const formData = await request.formData();
    const email = formData.get("email")?.toString().trim().toLowerCase() ?? "";
    const code = formData.get("code")?.toString().trim() ?? "";

    if (!email || !/^\d{6}$/.test(code)) {
      return fail(400, {
        otpSent: true,
        email,
        message: "Enter the 6-digit code.",
      });
    }

    const [record] = await db
      .select()
      .from(emailOtpTable)
      .where(eq(emailOtpTable.email, email));

    if (!record || record.expiresAt.getTime() < Date.now()) {
      return fail(400, {
        otpSent: false,
        email,
        message: "Code expired or not found. Request a new one.",
      });
    }

    if (record.attempts >= 5) {
      await db.delete(emailOtpTable).where(eq(emailOtpTable.id, record.id));
      return fail(429, {
        otpSent: false,
        email,
        message: "Too many attempts. Request a new code.",
      });
    }

    const expected = Buffer.from(record.codeHash, "hex");
    const actual = Buffer.from(hashOtp(email, code), "hex");
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      await db
        .update(emailOtpTable)
        .set({ attempts: sql`${emailOtpTable.attempts} + 1` })
        .where(eq(emailOtpTable.id, record.id));
      return fail(400, { otpSent: true, email, message: "Invalid code." });
    }

    await db.delete(emailOtpTable).where(eq(emailOtpTable.id, record.id));

    let [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.email, email));
    if (!user) {
      [user] = await db
        .insert(userTable)
        .values({ email, name: email.split("@")[0] })
        .returning();
    }

    const session = await lucia.createSession(user.id, {});
    const sessionCookie = lucia.createSessionCookie(session.id);
    cookies.set(sessionCookie.name, sessionCookie.value, {
      path: ".",
      ...sessionCookie.attributes,
    });

    redirect(303, "/home");
  },
};
