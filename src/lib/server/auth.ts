import { dev } from "$app/env";
import {
  GITHUB_CLIENT_ID,
  GITHUB_CLIENT_SECRET,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REDIRECT_URI,
} from "$app/env/private";
import { DrizzlePostgreSQLAdapter } from "@lucia-auth/adapter-drizzle";
import { GitHub, Google } from "arctic";
import { Lucia } from "lucia";
import { db } from "./db";
import { sessionTable, userTable } from "./schema";

export const github = new GitHub(GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, null);
export const google = new Google(
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REDIRECT_URI,
);

// @lucia-auth/adapter-drizzle@1.1.0 types expect drizzle-orm>=0.30 column fields; runtime works on 0.29.5.
const adapter = new DrizzlePostgreSQLAdapter(
  db,
  sessionTable as unknown as ConstructorParameters<
    typeof DrizzlePostgreSQLAdapter
  >[1],
  userTable as unknown as ConstructorParameters<
    typeof DrizzlePostgreSQLAdapter
  >[2],
);

export const lucia = new Lucia(adapter, {
  sessionCookie: {
    attributes: {
      // set to `true` when using HTTPS
      secure: !dev,
    },
  },
  getUserAttributes: (attributes) => {
    // Lucia's adapter bypasses Drizzle's date mode:'string' mapper and may return a local-midnight Date
    const rawDob = attributes.dob as unknown;
    const dob =
      rawDob instanceof Date
        ? `${rawDob.getFullYear()}-${String(rawDob.getMonth() + 1).padStart(2, "0")}-${String(rawDob.getDate()).padStart(2, "0")}`
        : typeof rawDob === "string"
          ? rawDob
          : null;
    return {
      // attributes has the type of DatabaseUserAttributes
      name: attributes.name,
      email: attributes.email,
      dob,
      phone: attributes.phone ?? null,
    };
  },
});

declare module "lucia" {
  interface Register {
    Lucia: typeof lucia;
    UserId: number;
    DatabaseUserAttributes: DatabaseUserAttributes;
  }
}

interface DatabaseUserAttributes {
  name: string;
  email: string;
  dob: string | null;
  phone: string | null;
}
