/** Inspect raw Ollama output for the split notes prompts (dev diagnostics). */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { sql } from "drizzle-orm";
import { z } from "zod";
import { closeDb, db } from "@/db";
import { lectureSessions } from "@/db/schema";
import { notesSummaryPrompt, notesTopicsPrompt, SYSTEM_GROUNDED } from "@/lib/ai/generation/prompts";
import { notesSummaryPartsSchema, notesTopicPartsSchema } from "@/lib/ai/generation/types";
import { loadLectureSources } from "@/server/services/sources";

async function main() {
  const which = process.argv[2] ?? "summary";
  const [l] = await db.select({ id: lectureSessions.id }).from(lectureSessions).where(sql`${lectureSessions.title} like 'Binary Search%'`);
  const src = await loadLectureSources(l.id);
  const prompt = which === "summary" ? notesSummaryPrompt(src) : notesTopicsPrompt(src);
  const schema = which === "summary" ? notesSummaryPartsSchema : notesTopicPartsSchema;
  const t0 = Date.now();
  const res = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({
      model: process.env.LLM_MODEL,
      stream: false,
      format: z.toJSONSchema(schema, { target: "draft-7" }),
      messages: [{ role: "system", content: SYSTEM_GROUNDED }, { role: "user", content: prompt }],
      options: { temperature: 0.2, num_ctx: 8192, num_predict: Number(process.argv[3] ?? 3000) },
    }),
  });
  const j = (await res.json()) as { message: { content: string }; done_reason: string; eval_count: number; prompt_eval_count: number };
  console.log({ secs: (Date.now() - t0) / 1000, done: j.done_reason, out: j.eval_count, in: j.prompt_eval_count, chars: j.message.content.length });
  console.log(j.message.content.slice(0, 1500));
  console.log("...TAIL:", JSON.stringify(j.message.content.slice(-300)));
  await closeDb();
}
main();
