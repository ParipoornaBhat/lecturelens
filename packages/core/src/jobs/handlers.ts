import "server-only";
import type { JobMap, JobName } from "../queue";
import { deliverEmailJob } from "../services/mail";
import { importRecordingJob } from "../services/materials";
import { runProcessingJob } from "../services/processing";
import { extractDeckJob } from "../services/slides";
import { transcribeChunkJob } from "../services/transcript";

export type JobContext = { attempt: number; maxAttempts: number };

/** Job handlers. Each must be idempotent: a job may run more than once. */
export const handlers: { [N in JobName]: (payload: JobMap[N], ctx: JobContext) => Promise<unknown> } = {
  "transcribe-chunk": (p, ctx) => transcribeChunkJob(p.chunkId, { finalAttempt: ctx.attempt >= ctx.maxAttempts }),
  "extract-deck": (p, ctx) => extractDeckJob(p.deckId, { finalAttempt: ctx.attempt >= ctx.maxAttempts }),
  "process-lecture": (p, ctx) => runProcessingJob(p.jobId, ctx),
  "send-email": (p, ctx) => deliverEmailJob(p.messageId, { finalAttempt: ctx.attempt >= ctx.maxAttempts }),
  "import-recording": (p) => importRecordingJob(p),
};

export async function runJob(name: string, payload: unknown, ctx: JobContext) {
  const handler = handlers[name as JobName] as ((p: unknown, c: JobContext) => Promise<unknown>) | undefined;
  if (!handler) throw Object.assign(new Error(`No handler for job "${name}"`), { permanent: true });
  return handler(payload, ctx);
}
