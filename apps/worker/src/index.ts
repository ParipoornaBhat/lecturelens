/**
 * Background worker: transcription, slide extraction and (Phase 3) AI processing.
 *   pnpm worker
 * Uses the Postgres queue by default, or BullMQ when QUEUE_DRIVER=bullmq.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../..");

config({ path: path.join(rootDir, process.env.NODE_ENV === "test" ? ".env.test" : ".env"), quiet: true });

import { hostname } from "node:os";
import { closeDb } from "@lecturelens/db";
import { env } from "@lecturelens/core/env";
import { createLogger } from "@lecturelens/core/logging";
import { claimNextJob, completeJob, deferJob, failJob, QUEUES, recoverStaleJobs, type QueueName } from "@lecturelens/core/queue";
import { runJob } from "@lecturelens/core/jobs/handlers";
import { cleanupAbandonedRecordingUploads } from "@lecturelens/core/services/materials";

const log = createLogger("worker");
const workerId = `${hostname()}:${process.pid}`;
const queues = Object.values(QUEUES) as QueueName[];
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 3);
let stopping = false;

async function postgresLoop(slot: number) {
  let idleMs = 500;
  while (!stopping) {
    let job;
    try {
      job = await claimNextJob(queues, `${workerId}#${slot}`);
    } catch (err) {
      log.error("claim failed", { err });
      await sleep(3000);
      continue;
    }
    if (!job) {
      await sleep(idleMs);
      idleMs = Math.min(idleMs * 1.5, 3000);
      continue;
    }
    idleMs = 300;
    const started = Date.now();
    try {
      const result = await runJob(job.name, job.payload, { attempt: job.attempts, maxAttempts: job.maxAttempts });
      await completeJob(job.id);
      log.info("job completed", { name: job.name, id: job.id, ms: Date.now() - started, result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const waitMs = (err as { waitMs?: number }).waitMs;
      if (waitMs) {
        await deferJob(job, waitMs, message);
        log.info("job waiting", { name: job.name, id: job.id, message });
        continue;
      }
      const exhausted = await failJob(job, message, !!(err as { permanent?: boolean }).permanent);
      log[exhausted ? "error" : "warn"](exhausted ? "job failed permanently" : "job failed, will retry", {
        name: job.name,
        id: job.id,
        attempt: job.attempts,
        err,
      });
    }
  }
}

async function bullmqWorkers() {
  const { Worker } = await import("bullmq");
  const { redisConnection } = await import("@lecturelens/core/queue/bullmq");
  const workers = queues.map(
    (q) =>
      new Worker(q, (job) => runJob(job.name, job.data, { attempt: job.attemptsMade + 1, maxAttempts: job.opts.attempts ?? 5 }), {
        connection: redisConnection(),
        concurrency: CONCURRENCY,
      }),
  );
  for (const w of workers) w.on("failed", (job, err) => log.warn("job failed", { name: job?.name, err }));
  return workers;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const e = env();
  log.info("worker starting", { workerId, driver: e.QUEUE_DRIVER, stt: e.SPEECH_TO_TEXT_PROVIDER, concurrency: CONCURRENCY });
  if (e.QUEUE_DRIVER === "bullmq") {
    const workers = await bullmqWorkers();
    const shutdown = async () => {
      stopping = true;
      await Promise.all(workers.map((w) => w.close()));
      await closeDb();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  await recoverStaleJobs();
  const recovery = setInterval(() => recoverStaleJobs().catch((err) => log.error("recovery failed", { err })), 60_000);
  // Recording pieces from uploads that were never completed. Runs hourly; failures never stop the worker.
  const cleanup = setInterval(
    () => cleanupAbandonedRecordingUploads().then((n) => n && log.info("removed abandoned recording pieces", { count: n })).catch((err) => log.error("upload cleanup failed", { err })),
    60 * 60_000,
  );
  const loops = Array.from({ length: CONCURRENCY }, (_, i) => postgresLoop(i));
  const shutdown = async () => {
    if (stopping) return;
    log.info("worker stopping…");
    stopping = true;
    clearInterval(recovery);
    clearInterval(cleanup);
    await Promise.race([Promise.all(loops), sleep(15_000)]);
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  log.error("worker crashed", { err });
  process.exit(1);
});
