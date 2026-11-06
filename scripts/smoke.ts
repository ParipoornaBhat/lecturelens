/**
 * Dev smoke test: loads every page for each role and reports HTTP status / render errors.
 *   npx tsx --conditions=react-server scripts/smoke.ts
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { courseOfferings, courses, lectureSessions, sessions, users } from "@/db/schema";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";

async function token(email: string) {
  const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`);
  const t = randomBytes(32).toString("base64url");
  await db.insert(sessions).values({ id: createHash("sha256").update(t).digest("hex"), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) });
  return t;
}

async function check(label: string, path: string, t: string) {
  const started = Date.now();
  const res = await fetch(BASE + path, { headers: { Cookie: `ll_session=${t}` }, redirect: "manual" });
  const html = res.status === 200 ? await res.text() : "";
  const bad = /Application error|Internal Server Error|digest":"|NEXT_HTTP_ERROR/.test(html) || res.status >= 500;
  const redirect = res.status >= 300 && res.status < 400 ? ` → ${res.headers.get("location")}` : "";
  console.log(`${bad ? "✗" : "✓"} ${label.padEnd(8)} ${String(res.status)} ${String(Date.now() - started).padStart(5)}ms ${path}${redirect}`);
  return !bad;
}

async function main() {
  const [lec] = await db
    .select({ id: lectureSessions.id, offeringId: lectureSessions.offeringId, courseId: courses.id })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(sql`${lectureSessions.title} like 'Binary Search%'`, isNull(lectureSessions.deletedAt)));
  const admin = await token("admin@lecturelens.dev");
  const fac = await token("priya.sharma@lecturelens.dev");
  const stu = await token("aarav.patel@lecturelens.dev");
  const pages: [string, string, string][] = [
    ["admin", "/admin", admin], ["admin", "/admin/structure", admin], ["admin", "/admin/courses", admin], ["admin", `/admin/courses/${lec.courseId}`, admin],
    ["admin", "/admin/users", admin], ["admin", "/admin/roles", admin], ["admin", "/admin/import", admin], ["admin", "/admin/outbox", admin],
    ["admin", "/admin/audit", admin], ["admin", "/admin/settings", admin], ["admin", "/reports", admin], ["admin", "/reports?tab=usage", admin], ["admin", "/search?q=tree", admin], ["admin", "/settings", admin],
    ["faculty", "/faculty", fac], ["faculty", "/faculty/courses", fac], ["faculty", `/faculty/courses/${lec.offeringId}`, fac], ["faculty", "/faculty/lectures", fac],
    ["faculty", "/faculty/lectures/new", fac], ["faculty", `/faculty/lectures/${lec.id}`, fac], ["faculty", `/faculty/lectures/${lec.id}/live`, fac],
    ["faculty", `/faculty/lectures/${lec.id}/review`, fac], ["faculty", `/faculty/lectures/${lec.id}/results`, fac], ["faculty", `/faculty/lectures/${lec.id}/preview`, fac],
    ["faculty", "/reports", fac], ["faculty", "/search?q=successor", fac], ["faculty", "/settings", fac],
    ["student", "/student", stu], ["student", "/student/courses", stu], ["student", `/student/courses/${lec.offeringId}`, stu], ["student", `/student/lectures/${lec.id}`, stu],
    ["student", "/search?q=tree", stu], ["student", "/settings", stu], ["student", "/admin", stu], ["student", `/faculty/lectures/${lec.id}`, stu],
  ];
  let failures = 0;
  for (const [label, path, t] of pages) if (!(await check(label, path, t))) failures++;
  console.log(failures ? `\n${failures} page(s) failed` : "\nAll pages rendered");
  await closeDb();
  process.exit(failures ? 1 : 0);
}
main();
