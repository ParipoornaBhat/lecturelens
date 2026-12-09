import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { backgroundJobs } from "@lecturelens/db/schema";
import { env } from "../env";
import { createLogger } from "../logging";

/**
 * Durable background job queue with two interchangeable drivers:
 *  - postgres (default): jobs live in `background_jobs`, claimed with FOR UPDATE SKIP LOCKED.
 *  - bullmq: Redis-backed, for higher throughput. Selected with QUEUE_DRIVER=bullmq.
 * Handlers must be idempotent – every job may run more than once.
 */

export const QUEUES = {
  transcription: "transcription",
  slides: "slides",
  processing: "lecture-processing",
  email: "email",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export type JobMap = {
  "transcribe-chunk": { chunkId: string };
  "extract-deck": { deckId: string };
  "process-lecture": { jobId: string };
  "send-email": { messageId: string };
  "import-recording": { lectureId: string; actorId: string; assetIds: string[]; fileName: string };
};
export type JobName = keyof JobMap;

export const JOB_QUEUE: Record<JobName, QueueName> = {
  "transcribe-chunk": QUEUES.transcription,
  "extract-deck": QUEUES.slides,
  "process-lecture": QUEUES.processing,
  "send-email": QUEUES.email,
  "import-recording": QUEUES.processing,
};

export type EnqueueOptions = { dedupeKey?: string; delayMs?: number; maxAttempts?: number };

const log = createLogger("queue");

export async function enqueue<N extends JobName>(name: N, payload: JobMap[N], opts: EnqueueOptions = {}) {
  const queue = JOB_QUEUE[name];
  if (env().QUEUE_DRIVER === "bullmq") {
    const { bullQueue } = await import("./bullmq");
    await (await bullQueue(queue)).add(name, payload, {
      jobId: opts.dedupeKey,
      delay: opts.delayMs,
      attempts: opts.maxAttempts ?? 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
    return;
  }
  const runAt = new Date(Date.now() + (opts.delayMs ?? 0));
  await db
    .insert(backgroundJobs)
    .values({ queue, name, payload, runAt, maxAttempts: opts.maxAttempts ?? 5, dedupeKey: opts.dedupeKey ?? null })
    .onConflictDoUpdate({
      target: [backgroundJobs.queue, backgroundJobs.dedupeKey],
      // Re-enqueue a finished job (e.g. manual retry); leave queued/running jobs untouched.
      set: { status: "queued", attempts: 0, runAt, lastError: null, payload },
      setWhere: inArray(backgroundJobs.status, ["completed", "failed", "cancelled"]),
    });
  log.debug("enqueued", { name, dedupeKey: opts.dedupeKey });
}

/* ------------------------- Postgres driver: worker side ------------------------ */

export type ClaimedJob = typeof backgroundJobs.$inferSelect;

export async function claimNextJob(queues: QueueName[], workerId: string): Promise<ClaimedJob | null> {
  const rows = await db.execute<ClaimedJob>(sql`
    UPDATE ${backgroundJobs}
       SET status = 'running', locked_at = now(), locked_by = ${workerId}, attempts = attempts + 1, updated_at = now()
     WHERE id = (
       SELECT id FROM ${backgroundJobs}
        WHERE queue IN ${queues} AND status = 'queued' AND run_at <= now()
        ORDER BY run_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1)
    RETURNING id, queue, name, payload, attempts, max_attempts AS "maxAttempts", dedupe_key AS "dedupeKey"`);
  return (rows[0] as ClaimedJob | undefined) ?? null;
}

export async function completeJob(id: string) {
  await db
    .update(backgroundJobs)
    .set({ status: "completed", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null })
    .where(eq(backgroundJobs.id, id));
}

export async function failJob(job: Pick<ClaimedJob, "id" | "attempts" | "maxAttempts">, error: string, permanent = false) {
  const exhausted = permanent || job.attempts >= job.maxAttempts;
  const backoffMs = Math.min(5 * 60_000, 2 ** job.attempts * 2_000);
  await db
    .update(backgroundJobs)
    .set({
      status: exhausted ? "failed" : "queued",
      lastError: error.slice(0, 2000),
      runAt: new Date(Date.now() + backoffMs),
      lockedAt: null,
      lockedBy: null,
    })
    .where(eq(backgroundJobs.id, job.id));
  return exhausted;
}

/** Re-check a job later without counting this run as a failed attempt (it was waiting on other work). */
export async function deferJob(job: Pick<ClaimedJob, "id">, delayMs: number, note: string) {
  await db
    .update(backgroundJobs)
    .set({ status: "queued", attempts: sql`greatest(${backgroundJobs.attempts} - 1, 0)`, lastError: note.slice(0, 2000), runAt: new Date(Date.now() + delayMs), lockedAt: null, lockedBy: null })
    .where(eq(backgroundJobs.id, job.id));
}

/** Requeue jobs whose worker died mid-run. */
/** Requeue jobs whose worker died mid-run (window covers slow local-LLM generations). */
export async function recoverStaleJobs(staleAfterMs = 30 * 60_000) {
  const res = await db
    .update(backgroundJobs)
    .set({ status: "queued", lockedAt: null, lockedBy: null, lastError: "Recovered after worker timeout" })
    .where(and(eq(backgroundJobs.status, "running"), lt(backgroundJobs.lockedAt, new Date(Date.now() - staleAfterMs))))
    .returning({ id: backgroundJobs.id });
  if (res.length) log.warn("recovered stale jobs", { count: res.length });
  return res.length;
}

export async function queueStats() {
  const rows = await db
    .select({ queue: backgroundJobs.queue, status: backgroundJobs.status, count: sql<number>`count(*)::int` })
    .from(backgroundJobs)
    .groupBy(backgroundJobs.queue, backgroundJobs.status);
  return rows;
}
