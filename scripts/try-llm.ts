/**
 * Try the configured LLM provider on the seeded sample lecture without touching the database content.
 *   npx tsx --conditions=react-server scripts/try-llm.ts [notes|quiz|aids|qa]
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { lectureSessions } from "@/db/schema";
import { generators } from "@/lib/ai/generation";
import { loadLectureSources } from "@/server/services/sources";

async function main() {
  const task = process.argv[2] ?? "quiz";
  const [l] = await db.select({ id: lectureSessions.id }).from(lectureSessions).where(sql`${lectureSessions.title} like 'Binary Search%'`);
  const src = await loadLectureSources(l.id);
  const g = generators();
  const t0 = Date.now();
  const out =
    task === "notes" ? await g.generateNotes(src)
    : task === "aids" ? await g.generateStudyAids(src)
    : task === "qa" ? await g.answer(src, "Why does inserting sorted keys make a BST slow?")
    : await g.generateQuiz(src, { count: 5 });
  console.log(JSON.stringify(out.meta));
  console.log(`took ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(JSON.stringify(out.output, null, 2).slice(0, 4000));
  await closeDb();
}
main().catch(async (e) => {
  console.error("FAILED:", e.message);
  await closeDb();
  process.exit(1);
});
