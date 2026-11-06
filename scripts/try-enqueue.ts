import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { JOB_QUEUE, enqueue } from "@/lib/queue";
import { closeDb } from "@/db";
async function main() {
  console.log("queue for process-lecture:", JOB_QUEUE["process-lecture"]);
  try { await enqueue("process-lecture", { jobId: "00000000-0000-0000-0000-000000000000" }, { dedupeKey: "test:x" }); console.log("enqueue ok"); }
  catch (e) { console.log("ERR", (e as Error & { cause?: Error }).cause?.message ?? (e as Error).message); }
  await closeDb();
}
main();
