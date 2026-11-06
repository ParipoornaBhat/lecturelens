import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { desc, eq, sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { processingJobs, users } from "@/db/schema";
import { createSession, validateSessionToken } from "@/lib/auth/session";
import { retryProcessing, startProcessing } from "@/server/services/processing";

const LECTURE = process.argv[2]!;
(async () => {
  const [f] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = 'priya.sharma@lecturelens.dev'`);
  const { token } = await createSession(f.id, {}, { ttlMs: 10 * 60_000 });
  const user = (await validateSessionToken(token))!;
  const [job] = await db.select().from(processingJobs).where(eq(processingJobs.sessionId, LECTURE)).orderBy(desc(processingJobs.createdAt)).limit(1);
  console.log("latest job", job?.id, job?.status, job?.error);
  if (job?.status === "failed") await retryProcessing(user, LECTURE, job.id);
  else console.log("started", (await startProcessing(user, LECTURE)).id);
  await closeDb();
})();
