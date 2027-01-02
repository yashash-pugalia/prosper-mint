import { createPool } from "@vercel/postgres";
import * as dotenv from "dotenv";
import { drizzle } from "drizzle-orm/vercel-postgres";
import * as schema from "./schema";

dotenv.config();

// A real pool: drizzle can't tell the lazy `sql` export is one, so its transactions span connections.
export const db = drizzle(createPool(), { schema });
