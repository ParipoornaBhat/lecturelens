/**
 * Try the configured speech-to-text provider on the stored audio of a lecture (dev diagnostics).
 *   npx tsx --conditions=react-server scripts/try-stt.ts [lectureId]
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { asc, desc, eq } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { lectureAudioChunks, lectureSessions } from "@/db/schema";
import { speechToText } from "@/lib/ai/speech-to-text";
import { readFileAsset } from "@/server/services/files";

async function main() {
  const id = process.argv[2] ?? (await db.select({ id: lectureSessions.id }).from(lectureSessions).orderBy(desc(lectureSessions.createdAt)).limit(1))[0].id;
  const chunks = await db.select().from(lectureAudioChunks).where(eq(lectureAudioChunks.sessionId, id)).orderBy(asc(lectureAudioChunks.seq));
  const stt = speechToText();
  console.log(`provider=${stt.name} lecture=${id} chunks=${chunks.length}`);
  for (const c of chunks) {
    const file = c.fileAssetId ? await readFileAsset(c.fileAssetId) : null;
    if (!file) continue;
    const t = Date.now();
    const r = await stt.transcribe({ audio: file.body, mimeType: c.mimeType.split(";")[0], durationMs: c.endMs - c.startMs, language: "en" });
    console.log(`#${c.seq} ${((c.endMs - c.startMs) / 1000).toFixed(1)}s audio → ${((Date.now() - t) / 1000).toFixed(1)}s:`, r.segments.map((s) => s.text).join(" | ") || "(no speech)");
  }
  await closeDb();
}
main();
