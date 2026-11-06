/**
 * Time the main page data loaders straight against the database (no Next.js rendering), and count
 * the SQL statements each one issues.
 *   npx tsx --conditions=react-server scripts/db-timing.ts
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
process.env.DB_COUNT_QUERIES = "1";
import { sql } from "drizzle-orm";
import { closeDb, db, queryCount } from "@/db";
import { users } from "@/db/schema";
import { createSession, validateSessionToken } from "@/lib/auth/session";
import * as admin from "@/server/services/admin";
import { getBoard } from "@/server/services/board";
import { previewLecture } from "@/server/services/learning";
import { getReviewContent, getStudyAids } from "@/server/services/review";
import { loadLectureSources } from "@/server/services/sources";

async function time(label: string, fn: () => Promise<unknown>) {
  await fn(); // warm (prepared statements, pool)
  const q0 = queryCount();
  const t = performance.now();
  for (let i = 0; i < 5; i++) await fn();
  console.log(`${label.padEnd(28)} ${((performance.now() - t) / 5).toFixed(1).padStart(7)} ms   ${String((queryCount() - q0) / 5).padStart(3)} queries`);
}

async function main() {
  const [{ id: lectureId }] = (await db.execute(sql`select id from lecture_sessions where title like 'Binary Search%' limit 1`)) as unknown as { id: string }[];
  const [a] = await db.select({ id: users.id, inst: users.institutionId }).from(users).where(sql`lower(${users.email}) = 'admin@lecturelens.dev'`);
  const [f] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = 'priya.sharma@lecturelens.dev'`);
  const { token } = await createSession(f.id, {}, { ttlMs: 10 * 60_000 });
  const fac = (await validateSessionToken(token))!;
  await time("session check (every page)", () => validateSessionToken(token));
  await time("adminOverview", () => admin.adminOverview(a.inst));
  await time("institutionStructure", () => admin.institutionStructure(a.inst));
  await time("listCoursesAdmin", () => admin.listCoursesAdmin(a.inst));
  await time("listUsersAdmin", () => admin.listUsersAdmin(a.inst, {}));
  await time("roleMatrix", () => admin.roleMatrix());
  await time("listAudit", () => admin.listAudit(a.inst, {}));
  void fac; // lecture-list loaders import next/navigation (via authz) and can't run outside Next.js
  await time("getBoard", () => getBoard(lectureId));
  await time("getReviewContent", () => getReviewContent(lectureId));
  await time("getStudyAids", () => getStudyAids(lectureId));
  await time("previewLecture", () => previewLecture(lectureId));
  await time("loadLectureSources", () => loadLectureSources(lectureId));
  await closeDb();
}
main();
