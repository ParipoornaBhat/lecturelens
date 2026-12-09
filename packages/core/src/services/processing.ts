import { createHash } from "node:crypto";
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notInArray, sql } from "drizzle-orm";
import { db, type Tx } from "@lecturelens/db";
import {
  aiGenerationRuns,
  courseOfferings,
  courses,
  flashcards,
  glossaryTerms,
  lectureAudioChunks,
  lectureNotes,
  lectureSessions,
  noteRevisions,
  noteSections,
  notifications,
  processingJobs,
  processingJobSteps,
  quizAttempts,
  quizOptions,
  quizQuestions,
  quizSets,
  whiteboardExtractions,
  whiteboardObjects,
  whiteboardPages,
  whiteboardStrokes,
  type SourceRef,
} from "@lecturelens/db/schema";
import { generators, type GeneratedSourceRef, type LectureSources, type NotesOutput, type QuizOutput } from "@lecturelens/ai/generation";
import { ocrEnabled, readBoardImage, readingToText } from "@lecturelens/ai/ocr";
import { latestSnapshots } from "./board";
import { readFileAsset } from "./files";
import type { AuthUser } from "../auth/session";
import { createLogger } from "../logging";
import { enqueue } from "../queue";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertWithinLimits } from "./limits";
import { loadLectureSources } from "./sources";
import { queueMissingTranscription } from "./transcript";

const log = createLogger("processing");

export type JobKind = "end_of_lecture" | "notes_only" | "quiz_only";
export const STEPS: Record<JobKind, string[]> = {
  end_of_lecture: ["verify_capture", "board_extraction", "generate_notes", "generate_quiz", "generate_study_aids", "quality_check"],
  notes_only: ["generate_notes", "generate_study_aids", "quality_check"],
  quiz_only: ["generate_quiz", "quality_check"],
};
export const STEP_LABEL: Record<string, string> = {
  verify_capture: "Finalise uploads & verify capture",
  board_extraction: "Read whiteboard pages",
  generate_notes: "Write notes & recap",
  generate_quiz: "Build practice quiz",
  generate_study_aids: "Flashcards & glossary",
  quality_check: "Quality checks",
};

const QUIZ_SIZE = 5;

/* ------------------------------------------------------------------------------------------------
 * Starting and retrying
 * ---------------------------------------------------------------------------------------------- */

export async function startProcessing(user: AuthUser | null, lectureId: string, kind: JobKind = "end_of_lecture") {
  const [lecture] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (["live", "paused"].includes(lecture.status)) throw new AppError("CONFLICT", "End the lecture before generating notes.");
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before regenerating its material.");

  const [running] = await db
    .select({ id: processingJobs.id })
    .from(processingJobs)
    .where(and(eq(processingJobs.sessionId, lectureId), inArray(processingJobs.status, ["queued", "running"])));
  if (running) throw new AppError("CONFLICT", "Processing is already running for this lecture.");

  let institutionId = user?.institutionId;
  if (!institutionId) {
    const [instRow] = await db
      .select({ institutionId: courses.institutionId })
      .from(lectureSessions)
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(lectureSessions.id, lectureId))
      .limit(1);
    institutionId = instRow?.institutionId;
  }
  if (institutionId) {
    const durationInSeconds = Math.round((lecture.activeMs ?? 0) / 1000);
    await assertWithinLimits(institutionId, "ai_minutes", Math.ceil(durationInSeconds / 60));
  }

  const job = await db.transaction(async (tx) => {
    const [j] = await tx.insert(processingJobs).values({ sessionId: lectureId, kind, requestedById: user?.id ?? null }).returning();
    await tx.insert(processingJobSteps).values(STEPS[kind].map((key, position) => ({ jobId: j.id, key, position })));
    // A draft that was never run live (material uploaded afterwards) is closed here.
    if (kind === "end_of_lecture") await tx.update(lectureSessions).set({ status: "processing", ...(lecture.status === "draft" ? { startedAt: lecture.startedAt ?? new Date(), endedAt: new Date() } : {}) }).where(eq(lectureSessions.id, lectureId));
    return j;
  });
  await enqueue("process-lecture", { jobId: job.id }, { dedupeKey: `job:${job.id}`, maxAttempts: 10 });
  if (user) await audit({ institutionId: user.institutionId, actorId: user.id, action: `lecture.process.${kind}`, entityType: "lecture", entityId: lectureId });
  return job;
}

/** Retry a failed job from its failed step. Completed steps are not repeated. */
export async function retryProcessing(user: AuthUser, lectureId: string, jobId: string, stepId?: string) {
  const [job] = await db.select().from(processingJobs).where(and(eq(processingJobs.id, jobId), eq(processingJobs.sessionId, lectureId)));
  if (!job) throw new AppError("NOT_FOUND", "Job not found");
  if (job.status !== "failed" && !stepId) throw new AppError("CONFLICT", "Only failed jobs can be retried.");
  await db.transaction(async (tx) => {
    if (stepId) {
      await tx.update(processingJobSteps).set({ status: "pending", error: null }).where(and(eq(processingJobSteps.jobId, jobId), eq(processingJobSteps.id, stepId)));
    } else {
      await tx.update(processingJobSteps).set({ status: "pending", error: null }).where(and(eq(processingJobSteps.jobId, jobId), inArray(processingJobSteps.status, ["failed", "running"])));
    }
    await tx.update(processingJobs).set({ status: "queued", error: null }).where(eq(processingJobs.id, jobId));
    if (job.kind === "end_of_lecture") await tx.update(lectureSessions).set({ status: "processing" }).where(eq(lectureSessions.id, lectureId));
  });
  await enqueue("process-lecture", { jobId }, { dedupeKey: `job:${jobId}`, maxAttempts: 10 });
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.process.retry", entityType: "lecture", entityId: lectureId, metadata: { jobId, stepId } });
}

export async function latestJob(lectureId: string) {
  const [job] = await db.select().from(processingJobs).where(eq(processingJobs.sessionId, lectureId)).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!job) return null;
  const steps = await db.select().from(processingJobSteps).where(eq(processingJobSteps.jobId, job.id)).orderBy(asc(processingJobSteps.position));
  return { ...job, steps: steps.map((s) => ({ ...s, label: STEP_LABEL[s.key] ?? s.key })) };
}

/* ------------------------------------------------------------------------------------------------
 * Worker entry point
 * ---------------------------------------------------------------------------------------------- */

/** Not a failure: the step depends on work still in progress. The worker re-checks shortly without using up an attempt. */
class Waiting extends Error {
  readonly waitMs = 5_000;
}

export async function runProcessingJob(jobId: string, ctx: { attempt: number; maxAttempts: number }) {
  const [job] = await db.select().from(processingJobs).where(eq(processingJobs.id, jobId));
  if (!job || job.status === "completed" || job.status === "cancelled") return { skipped: true };
  await db.update(processingJobs).set({ status: "running", startedAt: job.startedAt ?? new Date() }).where(eq(processingJobs.id, jobId));

  const steps = await db.select().from(processingJobSteps).where(eq(processingJobSteps.jobId, jobId)).orderBy(asc(processingJobSteps.position));
  let sources: LectureSources | null = null;
  const getSources = async () => (sources ??= await loadLectureSources(job.sessionId));

  const pending = steps.filter((s) => s.status !== "completed" && s.status !== "skipped");
  // Notes, quiz and study aids only read the lecture, so hosted models can write them concurrently
  // (≈3× faster). A local model on one GPU gains nothing from that, so it runs them in order.
  const concurrent = generators().parallel === true;
  for (let i = 0; i < pending.length; ) {
    let group = [pending[i]];
    if (concurrent && GENERATION_STEPS.has(pending[i].key)) {
      group = [];
      while (i + group.length < pending.length && GENERATION_STEPS.has(pending[i + group.length].key)) group.push(pending[i + group.length]);
    }
    i += group.length;
    if (group.length === 1) {
      await execStep(group[0]);
      continue;
    }
    await getSources(); // load once, before the concurrent steps share it
    const results = await Promise.allSettled(group.map(execStep));
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason as Error & { permanent?: boolean });
    if (failures.length) throw failures.find((f) => f.permanent) ?? failures[0];
  }

  await db.update(processingJobs).set({ status: "completed", completedAt: new Date() }).where(eq(processingJobs.id, jobId));
  await db.update(lectureSessions).set({ status: "ready" }).where(and(eq(lectureSessions.id, job.sessionId), ne(lectureSessions.status, "published")));
  await notifyFaculty(job.sessionId, "Notes and quiz are ready for review", "Review, edit and send them to your class.");
  return { completed: true };

  async function execStep(step: (typeof steps)[number]) {
    const started = new Date();
    await db.update(processingJobSteps).set({ status: "running", startedAt: started, attempts: step.attempts + 1 }).where(eq(processingJobSteps.id, step.id));
    try {
      const output = await runStep(step.key, job.sessionId, step.id, getSources, () => (sources = null));
      await db
        .update(processingJobSteps)
        .set({ status: "completed", completedAt: new Date(), error: null, output, log: sql`${processingJobSteps.log} || ${JSON.stringify([{ at: new Date().toISOString(), level: "info", message: "completed" }])}::jsonb` })
        .where(eq(processingJobSteps.id, step.id));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const waiting = err instanceof Waiting;
      const finalAttempt = !waiting && (ctx.attempt >= ctx.maxAttempts || (err as { retryable?: boolean }).retryable === false);
      await db
        .update(processingJobSteps)
        .set({
          status: finalAttempt ? "failed" : "pending",
          error: message.slice(0, 1000),
          log: sql`${processingJobSteps.log} || ${JSON.stringify([{ at: new Date().toISOString(), level: waiting ? "info" : "error", message }])}::jsonb`,
        })
        .where(eq(processingJobSteps.id, step.id));
      if (finalAttempt) {
        await db.update(processingJobs).set({ status: "failed", error: `${STEP_LABEL[step.key]}: ${message}`.slice(0, 1000) }).where(eq(processingJobs.id, jobId));
        if (job.kind === "end_of_lecture") await db.update(lectureSessions).set({ status: "ended" }).where(eq(lectureSessions.id, job.sessionId));
        await notifyFaculty(job.sessionId, "Processing needs attention", `“${STEP_LABEL[step.key]}” failed: ${message.slice(0, 140)}. You can retry from the lecture page.`);
        log.error("processing step failed", { jobId, step: step.key, err });
        throw Object.assign(new Error(message), { permanent: true });
      }
      throw err; // retry later with backoff (completed steps are skipped next time)
    }
  }
}

const GENERATION_STEPS = new Set(["generate_notes", "generate_quiz", "generate_study_aids"]);

async function notifyFaculty(lectureId: string, title: string, body: string) {
  const [l] = await db.select({ facultyId: lectureSessions.facultyId, title: lectureSessions.title }).from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  if (!l) return;
  await db.insert(notifications).values({ userId: l.facultyId, kind: "processing", title: `${l.title}: ${title}`, body, link: `/faculty/lectures/${lectureId}/review` });
}

async function runStep(key: string, lectureId: string, stepId: string, getSources: () => Promise<LectureSources>, invalidate: () => void): Promise<Record<string, unknown>> {
  switch (key) {
    case "verify_capture":
      return verifyCapture(lectureId);
    case "board_extraction": {
      const r = await extractBoard(lectureId);
      invalidate();
      return r;
    }
    case "generate_notes":
      return generateNotes(lectureId, stepId, await getSources());
    case "generate_quiz":
      return generateQuiz(lectureId, stepId, await getSources());
    case "generate_study_aids":
      return generateStudyAids(lectureId, stepId, await getSources());
    case "quality_check":
      return qualityCheck(lectureId);
    default:
      throw Object.assign(new Error(`Unknown step ${key}`), { retryable: false });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Steps
 * ---------------------------------------------------------------------------------------------- */

async function verifyCapture(lectureId: string) {
  // Audio recorded while speech-to-text was in mock mode (or that failed) gets a real pass first.
  const queued = await queueMissingTranscription(lectureId);
  if (queued) throw new Waiting(`Transcribing ${queued} audio chunk${queued === 1 ? "" : "s"}`);
  const chunks = await db.select({ status: lectureAudioChunks.status }).from(lectureAudioChunks).where(eq(lectureAudioChunks.sessionId, lectureId));
  const pending = chunks.filter((c) => c.status === "received" || c.status === "transcribing").length;
  if (pending) throw new Waiting(`Waiting for ${pending} audio chunk${pending === 1 ? "" : "s"} to finish transcribing`);
  return { chunks: chunks.length, failedChunks: chunks.filter((c) => c.status === "failed").length, provider: "speech-to-text" };
}

/**
 * Whiteboard → text. Typed text objects are exact. Handwriting and blackboard photos are read by the
 * OCR vision model (OCR_PROVIDER) and always marked for faculty review; without OCR, or when it
 * fails, those pages are flagged for faculty to describe instead of guessing.
 */
async function extractBoard(lectureId: string) {
  const pages = await db.select({ id: whiteboardPages.id, position: whiteboardPages.position, title: whiteboardPages.title, isPhoto: sql<boolean>`${whiteboardPages.title} like 'Board photo%'` }).from(whiteboardPages).where(and(eq(whiteboardPages.sessionId, lectureId), isNull(whiteboardPages.deletedAtMs)));
  if (!pages.length) return { pages: 0, pagesNeedingDescription: 0 };
  const ids = pages.map((p) => p.id);
  // A fixed number of queries per lecture, however many pages it has.
  const [strokeCounts, texts, corrected] = await Promise.all([
    db.select({ pageId: whiteboardStrokes.pageId, n: sql<number>`count(*)::int` }).from(whiteboardStrokes).where(and(inArray(whiteboardStrokes.pageId, ids), isNull(whiteboardStrokes.deletedAtMs))).groupBy(whiteboardStrokes.pageId),
    db.select({ pageId: whiteboardObjects.pageId, text: whiteboardObjects.text }).from(whiteboardObjects).where(and(inArray(whiteboardObjects.pageId, ids), eq(whiteboardObjects.type, "text"), isNull(whiteboardObjects.deletedAtMs))),
    db.selectDistinct({ pageId: whiteboardExtractions.pageId }).from(whiteboardExtractions).where(and(inArray(whiteboardExtractions.pageId, ids), isNotNull(whiteboardExtractions.correctedContent))),
  ]);
  const strokesOn = new Map(strokeCounts.map((s) => [s.pageId, s.n]));
  const hasCorrection = new Set(corrected.map((c) => c.pageId));
  const rows: (typeof whiteboardExtractions.$inferInsert)[] = texts
    .filter((t) => t.text?.trim())
    .map((t) => ({ pageId: t.pageId, provider: "board-text", kind: "text" as const, content: t.text!.trim(), confidence: 1 }));
  let flagged = 0;
  let read = 0;
  const snaps = ocrEnabled() ? new Map((await latestSnapshots(lectureId)).map((s) => [s.pageId, s])) : new Map<string, { fileAssetId: string; id?: string }>();
  const toRead = pages.filter((p) => ((strokesOn.get(p.id) ?? 0) > 0 || p.isPhoto) && !hasCorrection.has(p.id));
  // Read pages a few at a time: fast, but gentle on free-tier rate limits.
  const existingExtractions = await db
    .select()
    .from(whiteboardExtractions)
    .where(and(inArray(whiteboardExtractions.pageId, ids), isNotNull(whiteboardExtractions.snapshotId)));
  const cachedBySnap = new Map(existingExtractions.filter((e) => e.snapshotId).map((e) => [e.snapshotId!, e]));

  const readings = new Map<string, { content: string; confidence: number; model: string }>();
  for (let i = 0; i < toRead.length; i += 3) {
    await Promise.all(
      toRead.slice(i, i + 3).map(async (p) => {
        const snap = snaps.get(p.id);
        if (!snap) return;
        if (snap.id && cachedBySnap.has(snap.id)) {
          const cached = cachedBySnap.get(snap.id)!;
          readings.set(p.id, { content: cached.content, confidence: cached.confidence ?? 0.8, model: cached.provider.replace(/^ocr:/, "") });
          log.info("reusing cached board OCR", { lectureId, pageId: p.id, snapshotId: snap.id });
          return;
        }
        try {
          const file = await readFileAsset(snap.fileAssetId);
          if (!file) return;
          const r = await readBoardImage(file.body, file.asset.contentType, { hint: p.isPhoto ? "photo of a classroom board" : `smart-board page ${p.position + 1}` });
          const content = readingToText(r);
          if (content.trim()) readings.set(p.id, { content, confidence: r.confidence, model: r.model });
        } catch (err) {
          log.warn("board OCR failed", { lectureId, pageId: p.id, error: (err as Error).message });
        }
      }),
    );
  }
  for (const p of pages) {
    const strokes = strokesOn.get(p.id) ?? 0;
    const reading = readings.get(p.id);
    if (reading) {
      read++;
      rows.push({ pageId: p.id, snapshotId: snaps.get(p.id)?.id ?? null, provider: `ocr:${reading.model}`.slice(0, 120), kind: "text", content: reading.content, confidence: reading.confidence, needsReview: true });
      continue;
    }
    if ((strokes > 0 || p.isPhoto) && !hasCorrection.has(p.id)) {
      flagged++;
      rows.push({
        pageId: p.id,
        provider: "handwriting-pending",
        kind: "diagram",
        content: p.isPhoto
          ? `Board photo on page ${p.position + 1} — type what's written so it can be used in the notes${ocrEnabled() ? " (automatic reading failed)" : ""}.`
          : `Handwritten content on board page ${p.position + 1} (${strokes} strokes) — add a description so it can be used in the notes.`,
        confidence: 0,
        needsReview: true,
      });
    }
  }
  await db.transaction(async (tx) => {
    await tx.delete(whiteboardExtractions).where(and(inArray(whiteboardExtractions.pageId, ids), sql`(${whiteboardExtractions.provider} in ('board-text', 'handwriting-pending') or ${whiteboardExtractions.provider} like 'ocr:%')`, isNull(whiteboardExtractions.correctedContent)));
    if (rows.length) await tx.insert(whiteboardExtractions).values(rows);
  });
  return { pages: pages.length, pagesReadByOcr: read, pagesNeedingDescription: flagged, provider: ocrEnabled() ? "ocr:vision" : "board-text" };
}

/** Map generator source refs (slide/page numbers) to stored references (ids). */
function toSourceRefs(refs: GeneratedSourceRef[], src: LectureSources): SourceRef[] {
  const out: SourceRef[] = [];
  for (const r of refs) {
    if (r.type === "transcript" && r.startMs != null) out.push({ type: "transcript", startMs: r.startMs, endMs: r.endMs ?? r.startMs });
    if (r.type === "slide" && r.number != null) {
      const s = src.slides[r.number - 1] ?? src.slides.find((x) => x.index === r.number! - 1);
      if (s) out.push({ type: "slide", slideId: s.id, index: s.index });
    }
    if (r.type === "board" && r.number != null) {
      const p = src.boardPages.find((x) => x.position === r.number! - 1);
      if (p) out.push({ type: "board", pageId: p.id });
    }
  }
  return out;
}

async function recordRun(tx: Tx, lectureId: string, stepId: string, task: string, meta: { provider: string; model: string | null; promptVersion: string; isMock: boolean; inputTokens?: number; outputTokens?: number; sourceHash?: string }, latencyMs: number) {
  const [run] = await tx
    .insert(aiGenerationRuns)
    .values({ sessionId: lectureId, jobStepId: stepId, task, provider: meta.provider, model: meta.model, promptVersion: meta.promptVersion, status: "completed", inputTokens: meta.inputTokens, outputTokens: meta.outputTokens, latencyMs, metadata: { extractive: meta.isMock, sourceHash: (meta as { sourceHash?: string }).sourceHash } })
    .returning();
  return run;
}

async function generateNotes(lectureId: string, stepId: string, src: LectureSources) {
  const rawInput = JSON.stringify({
    title: src.title,
    segments: src.segments.map((s) => s.text),
    slides: src.slides.map((s) => s.body),
    board: src.boardPages.flatMap((p) => p.texts),
  });
  const sourceHash = createHash("sha256").update(rawInput).digest("hex");

  const [existingNote] = await db.select().from(lectureNotes).where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
  if (existingNote?.generationRunId) {
    const [lastRun] = await db.select().from(aiGenerationRuns).where(eq(aiGenerationRuns.id, existingNote.generationRunId));
    if ((lastRun?.metadata as { sourceHash?: string })?.sourceHash === sourceHash) {
      log.info("notes input unchanged (hash match); keeping current notes", { lectureId, sourceHash });
      const count = await db.select({ n: sql<number>`count(*)::int` }).from(noteSections).where(eq(noteSections.noteId, existingNote.id));
      return { sections: count[0]?.n ?? 0, provider: lastRun.provider, extractive: false, cached: true };
    }
  }
  if (!src.segments.length && !src.slides.length && !src.boardPages.some((p) => p.texts.length)) {
    // A retry after switching to a real speech-to-text provider: transcribe the stored audio, then continue.
    const queued = await queueMissingTranscription(lectureId);
    if (queued) throw new Waiting(`Transcribing ${queued} audio chunk${queued === 1 ? "" : "s"} first`);
    const [{ pending }] = await db.select({ pending: sql<number>`count(*)::int` }).from(lectureAudioChunks).where(and(eq(lectureAudioChunks.sessionId, lectureId), inArray(lectureAudioChunks.status, ["received", "transcribing"])));
    if (pending) throw new Waiting(`Waiting for ${pending} audio chunk${pending === 1 ? "" : "s"} to finish transcribing`);
    // Right after a lecture ends, its last audio chunk can still be uploading: wait for it instead of failing.
    const [ended] = await db.select({ endedAt: lectureSessions.endedAt }).from(lectureSessions).where(eq(lectureSessions.id, lectureId));
    if (ended?.endedAt && Date.now() - ended.endedAt.getTime() < 120_000) throw new Waiting("Waiting for the last audio upload to arrive");
    throw Object.assign(new Error("There's no transcript, slide text or board text to build notes from. Configure speech-to-text or use the browser fallback, then regenerate."), { retryable: false });
  }
  const started = Date.now();
  let result: { output: NotesOutput; meta: Parameters<typeof recordRun>[4] };
  try {
    result = await generators().generateNotes(src);
  } catch (err) {
    await db.insert(aiGenerationRuns).values({ sessionId: lectureId, jobStepId: stepId, task: "notes", provider: "llm", status: "failed", error: (err as Error).message.slice(0, 1000) });
    throw err;
  }
  const { output, meta } = result;

  return db.transaction(async (tx) => {
    const run = await recordRun(tx, lectureId, stepId, "notes", { ...meta, sourceHash }, Date.now() - started);
    const [existing] = await tx.select().from(lectureNotes).where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
    let noteId: string;
    if (existing) {
      // Keep the previous version in history before replacing it.
      const prev = await tx.select().from(noteSections).where(eq(noteSections.noteId, existing.id)).orderBy(asc(noteSections.position));
      await tx.insert(noteRevisions).values({ noteId: existing.id, revision: existing.revision, snapshot: prev, summary: "Before regeneration" }).onConflictDoNothing();
      await tx.delete(noteSections).where(eq(noteSections.noteId, existing.id));
      await tx.update(lectureNotes).set({ revision: existing.revision + 1, status: "draft", generationRunId: run.id, approvedAt: null, approvedById: null }).where(eq(lectureNotes.id, existing.id));
      noteId = existing.id;
    } else {
      const [n] = await tx.insert(lectureNotes).values({ sessionId: lectureId, style: "detailed", title: src.title, generationRunId: run.id }).returning();
      noteId = n.id;
    }
    await tx.insert(noteSections).values([
      { noteId, position: 0, kind: "recap", heading: "Recap", level: 2, bodyMarkdown: output.recap, sourceRefs: [], confidence: 0.8 },
      ...output.sections.map((s, i) => ({
        noteId,
        position: i + 1,
        kind: s.part,
        heading: s.heading,
        level: 2,
        bodyMarkdown: s.bodyMarkdown,
        isAdditionalAi: s.isAdditionalExplanation,
        sourceRefs: toSourceRefs(s.sources, src),
        confidence: s.confidence,
        needsReview: s.confidence < 0.5,
      })),
    ]);
    return { sections: output.sections.length + 1, provider: meta.provider, extractive: meta.isMock };
  });
}

async function generateQuiz(lectureId: string, stepId: string, src: LectureSources) {
  const [lecture] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  const [existing] = await db.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1);
  const avoid = existing ? (await db.select({ p: quizQuestions.prompt }).from(quizQuestions).where(eq(quizQuestions.quizId, existing.id))).map((q) => q.p) : [];

  const started = Date.now();
  const { output, meta } = await generators().generateQuiz(src, { count: QUIZ_SIZE, avoid });
  if (!output.questions.length) {
    throw Object.assign(new Error("Not enough lecture content to write quiz questions. Add or correct transcript text, then regenerate."), { retryable: false });
  }

  return db.transaction(async (tx) => {
    const run = await recordRun(tx, lectureId, stepId, "quiz", meta, Date.now() - started);
    let quizId: string;
    const [attempted] = existing ? await tx.select({ id: quizAttempts.id }).from(quizAttempts).where(eq(quizAttempts.quizId, existing.id)).limit(1) : [];
    if (existing && !attempted) {
      await tx.delete(quizQuestions).where(eq(quizQuestions.quizId, existing.id));
      await tx.update(quizSets).set({ status: "draft", generationConfig: { runId: run.id, provider: meta.provider } }).where(eq(quizSets.id, existing.id));
      quizId = existing.id;
    } else {
      // Keep attempted quizzes for the record; start a fresh draft.
      if (existing) await tx.update(quizSets).set({ status: "archived" }).where(eq(quizSets.id, existing.id));
      const [q] = await tx
        .insert(quizSets)
        .values({ sessionId: lectureId, offeringId: lecture.offeringId, title: `Practice quiz · ${src.title}`, isRequired: existing?.isRequired ?? false, generationConfig: { runId: run.id, provider: meta.provider } })
        .returning();
      quizId = q.id;
    }
    await insertQuestions(tx, quizId, output.questions, src);
    return { questions: output.questions.length, provider: meta.provider, extractive: meta.isMock };
  });
}

async function generateStudyAids(lectureId: string, stepId: string, src: LectureSources) {
  const started = Date.now();
  const { output, meta } = await generators().generateStudyAids(src);
  return db.transaction(async (tx) => {
    await recordRun(tx, lectureId, stepId, "study_aids", meta, Date.now() - started);
    await tx.delete(flashcards).where(eq(flashcards.sessionId, lectureId));
    await tx.delete(glossaryTerms).where(eq(glossaryTerms.sessionId, lectureId));
    const seen = new Set<string>();
    const terms = output.glossary.filter((g) => {
      const k = g.term.trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (terms.length) await tx.insert(glossaryTerms).values(terms.map((g) => ({ sessionId: lectureId, term: g.term.trim().slice(0, 200), definition: g.definition, sourceRefs: toSourceRefs(g.sources, src) })));
    if (output.flashcards.length) await tx.insert(flashcards).values(output.flashcards.map((c, i) => ({ sessionId: lectureId, position: i, front: c.front, back: c.back, sourceRefs: toSourceRefs(c.sources, src) })));
    return { flashcards: output.flashcards.length, glossary: terms.length, extractive: meta.isMock };
  });
}

export async function insertQuestions(tx: Tx, quizId: string, questions: QuizOutput["questions"], src: LectureSources | null, startPosition = 0) {
  if (questions.length) {
    // Two inserts for the whole quiz (questions, then all options) instead of two per question.
    const rows = await tx
      .insert(quizQuestions)
      .values(
        questions.map((q, i) => ({
          quizId,
          position: startPosition + i,
          type: q.type,
          prompt: q.prompt,
          answerSpec: { kind: q.kind, accepted: q.acceptedAnswers },
          explanation: q.explanation,
          difficulty: q.difficulty,
          topic: q.topic,
          marks: 1,
          sourceRefs: src ? toSourceRefs(q.sources, src) : [],
        })),
      )
      .returning({ id: quizQuestions.id, position: quizQuestions.position });
    const idAt = new Map(rows.map((r) => [r.position, r.id]));
    const options = questions.flatMap((q, i) => q.options.map((o, j) => ({ questionId: idAt.get(startPosition + i)!, position: j, text: o.text, isCorrect: o.correct })));
    if (options.length) await tx.insert(quizOptions).values(options);
  }
  await tx
    .update(quizSets)
    .set({ totalMarks: sql`(select coalesce(sum(${quizQuestions.marks}), 0)::real from ${quizQuestions} where ${quizQuestions.quizId} = ${quizId})` })
    .where(eq(quizSets.id, quizId));
}

/** Pure quality rules for a question (exported for tests). */
export function questionFlags(q: { type: string; prompt: string; explanation: string | null; options: { isCorrect: boolean; text: string }[]; accepted: string[]; sourceCount: number }) {
  const flags: string[] = [];
  const correct = q.options.filter((o) => o.isCorrect).length;
  if (q.type === "mcq_single" && (q.options.length < 3 || correct !== 1)) flags.push("MCQ must have at least 3 options and exactly one correct answer");
  if (q.type === "mcq_multi" && correct < 1) flags.push("Multiple-select question has no correct option");
  if (q.type === "true_false" && (q.options.length !== 2 || correct !== 1)) flags.push("True/false must have exactly one correct answer");
  if (q.type === "fill_blank" && (!q.accepted.length || !q.prompt.includes("_"))) flags.push("Fill-in-the-blank needs a blank and an accepted answer");
  if (q.type === "short_answer" && !q.accepted.length) flags.push("Short answer needs key points for marking");
  if (new Set(q.options.map((o) => o.text.trim().toLowerCase())).size !== q.options.length) flags.push("Duplicate options");
  if (!q.explanation?.trim()) flags.push("Missing explanation");
  if (!q.sourceCount) flags.push("No source reference — check it was taught");
  if (/\b(not|never|except)\b/i.test(q.prompt) && q.type === "mcq_single") flags.push("Negative wording — check it isn't a trick question");
  return flags;
}

async function qualityCheck(lectureId: string) {
  let flaggedQuestions = 0;
  let flaggedSections = 0;
  await db.transaction(async (tx) => {
    const [quiz] = await tx.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1);
    if (quiz) {
      const qs = await tx.select().from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)).orderBy(asc(quizQuestions.position));
      const opts = qs.length ? await tx.select().from(quizOptions).where(inArray(quizOptions.questionId, qs.map((q) => q.id))) : [];
      const seen = new Set<string>();
      const updates: { id: string; flags: string[] }[] = [];
      for (const q of qs) {
        const flags = questionFlags({
          type: q.type,
          prompt: q.prompt,
          explanation: q.explanation,
          options: opts.filter((o) => o.questionId === q.id),
          accepted: ((q.answerSpec as { accepted?: string[] } | null)?.accepted ?? []),
          sourceCount: q.sourceRefs.length,
        });
        const norm = q.prompt.toLowerCase().replace(/\W+/g, " ").trim();
        if (seen.has(norm)) flags.push("Duplicate question");
        seen.add(norm);
        if (flags.length) flaggedQuestions++;
        updates.push({ id: q.id, flags });
      }
      if (updates.length) {
        // One statement for every question.
        await tx.execute(sql`
          update ${quizQuestions} set quality_flags = d.flags, needs_review = jsonb_array_length(d.flags) > 0
          from jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) as d(id uuid, flags jsonb)
          where ${quizQuestions.id} = d.id`);
      }
    }
    const [note] = await tx.select({ id: lectureNotes.id }).from(lectureNotes).where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
    if (note) {
      const secs = await tx.select({ id: noteSections.id, kind: noteSections.kind, sourceRefs: noteSections.sourceRefs, confidence: noteSections.confidence, isAdditionalAi: noteSections.isAdditionalAi }).from(noteSections).where(eq(noteSections.noteId, note.id));
      const flagged = secs.filter((s) => s.kind !== "recap" && s.kind !== "revision_questions" && (s.sourceRefs.length === 0 || (s.confidence ?? 1) < 0.5 || s.isAdditionalAi)).map((s) => s.id);
      flaggedSections = flagged.length;
      await tx.update(noteSections).set({ needsReview: false }).where(and(eq(noteSections.noteId, note.id), flagged.length ? notInArray(noteSections.id, flagged) : undefined));
      if (flagged.length) await tx.update(noteSections).set({ needsReview: true }).where(inArray(noteSections.id, flagged));
    }
  });
  return { flaggedQuestions, flaggedSections };
}
