/** Dev helper: print a session token for an email (for smoke-testing pages with curl). */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { sessions, users } from "@/db/schema";

async function main() {
  const email = process.argv[2] ?? "admin@lecturelens.dev";
  const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`);
  if (!u) throw new Error("no such user");
  const token = randomBytes(32).toString("base64url");
  await db.insert(sessions).values({ id: createHash("sha256").update(token).digest("hex"), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) });
  console.log(token);
  await closeDb();
}
main();
