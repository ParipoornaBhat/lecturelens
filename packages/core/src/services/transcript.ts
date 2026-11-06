import "server-only";
import { and, asc, eq, exists, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@lecturelens/db";
import {
  aiGenerationRuns,
  lectureAudioChunks,
  lectureBookmarks,
  lectureSessions,

  transcriptAnnotations,
  transcriptRevisions,
  transcriptSegments,
} from "@lecturelens/db/schema";
import { speechToText } from "@lecturelens/ai/speech-to-text";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import { createLogger } from "../logging";
import { enqueue } from "../queue";
import type {
  annotationSchema,
  audioChunkMetaSchema,
  bookmarkSchema,
  browserSegmentsSchema,
  correctSegmentSchema,
} from "../validation/lecture";
import { AppError } from "../errors";
import { readFileAsset, sniff, storeFile } from "./files";
import type { Lecture } from "./lectures";
import { sessionMsAt } from "./session-clock";

const log = createLogger("transcript");
const LATE_UPLOAD_WINDOW_MS = 48 * 60 * 60 * 1000;

/* ------------------------------- Audio chunks ------------------------------- */

/**
 * Accept one audio chunk. Idempotent on (lecture, seq): a retried upload of a chunk the server
 * already has returns the stored record instead of creating a duplicate.
 */
export async function receiveAudioChunk(
  user: AuthUser,
  lecture: Lecture,
  meta: z.infer<typeof audioChunkMetaSchema>,
  body: Buffer,
) {
  const allowed =
    lecture.status === "live" ||
    lecture.status === "paused" ||
    (lecture.status === "ended" && lecture.endedAt && Date.now() - lecture.endedAt.getTime() < LATE_UPLOAD_WINDOW_MS);
  if (!allowed) throw new AppError("CONFLICT", "This lecture is not accepting audio.");
  if (meta.endMs < meta.startMs) throw new AppError("VALIDATION", "Chunk end is before its start.");
  if (meta.endMs - meta.startMs > 5 * 60_000) throw new AppError("VALIDATION", "Audio chunks must be 5 minutes or shorter.");
  if (meta.startMs > sessionMsAt(lecture) + 60_000) throw new AppError("VALIDATION", "Chunk timestamp is ahead of the lecture clock.");
  if (body.byteLength === 0) throw new AppError("VALIDATION", "Empty audio chunk.");
  if (body.byteLength > env().MAX_AUDIO_CHUNK_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Audio chunk is too large.");
  const kind = sniff(body);
  if (!["webm", "ogg", "mp4", "wav"].includes(kind)) throw new AppError("VALIDATION", "Unsupported audio format.");

  const [existing] = await db
    .select()
    .from(lectureAudioChunks)
    .where(and(eq(lectureAudioChunks.sessionId, lecture.id), eq(lectureAudioChunks.seq, meta.seq)));
  if (existing) return { chunk: existing, duplicate: true };

  const asset = await storeFile({
    institutionId: user.institutionId,
    lectureSessionId: lecture.id,
    kind: "audio_chunk",
    body,
    contentType: meta.mimeType.split(";")[0],
    uploadedById: user.id,
    extension: kind,
  });

  const [chunk] = await db
    .insert(lectureAudioChunks)
    .values({
      sessionId: lecture.id,
      seq: meta.seq,
      startMs: meta.startMs,
      endMs: meta.endMs,
      fileAssetId: asset.id,
      mimeType: meta.mimeType,
      sizeBytes: body.byteLength,
    })
    .onConflictDoNothing({ target: [lectureAudioChunks.sessionId, lectureAudioChunks.seq] })
    .returning();

  if (!chunk) {
    // Lost a race with a concurrent retry of the same chunk.
    const [winner] = await db
      .select()
      .from(lectureAudioChunks)
      .where(and(eq(lectureAudioChunks.sessionId, lecture.id), eq(lectureAudioChunks.seq, meta.seq)));
    return { chunk: winner, duplicate: true };
  }
  await enqueue("transcribe-chunk", { chunkId: chunk.id }, { dedupeKey: `chunk:${chunk.id}` });
  return { chunk, duplicate: false };
}

export async function retryChunkTranscription(lectureId: string, chunkId: string) {
  const [chunk] = await db
    .update(lectureAudioChunks)
    .set({ status: "received", error: null })
    .where(and(eq(lectureAudioChunks.id, chunkId), eq(lectureAudioChunks.sessionId, lectureId), eq(lectureAudioChunks.status, "failed")))
    .returning();
  if (!chunk) throw new AppError("CONFLICT", "Only failed chunks can be retried.");
  await enqueue("transcribe-chunk", { chunkId }, { dedupeKey: `chunk:${chunkId}` });
  return chunk;
}

/**
 * Re-run speech-to-text over a lecture's stored audio â€“ e.g. it was recorded while the mock
 * provider was active, or chunks failed. Placeholder (mock) segments are removed; real provider,
 * browser and manual segments (and faculty corrections) are kept.
 */
export async function retranscribeLecture(lectureId: string) {
  const stt = speechToText();
  if (stt.isMock) throw new AppError("CONFLICT", "Speech-to-text is in mock mode. Set SPEECH_TO_TEXT_PROVIDER (e.g. local-whisper) and restart the worker.");
  const [lecture] = await db.select({ status: lectureSessions.status }).from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (["live", "paused"].includes(lecture.status)) throw new AppError("CONFLICT", "End the lecture first.");
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before re-transcribing it.");
  return { chunks: await queueMissingTranscription(lectureId), provider: stt.name };
}

/**
 * Queue speech-to-text for every stored chunk that has no real provider text yet (removing mock
 * placeholders). Returns the number of chunks queued; 0 when the provider is mock or nothing is missing.
 */
export async function queueMissingTranscription(lectureId: string) {
  if (speechToText().isMock) return 0;
  const chunks = await db.transaction(async (tx) => {
    // Only chunks that got placeholder text or failed. A chunk a real provider found silent stays as is.
    const hasMock = exists(tx.select({ one: sql`1` }).from(transcriptSegments).where(and(eq(transcriptSegments.chunkId, lectureAudioChunks.id), eq(transcriptSegments.provider, "mock"))));
    const rows = await tx
      .update(lectureAudioChunks)
      .set({ status: "received", error: null, attempts: 0 })
      .where(
        and(
          eq(lectureAudioChunks.sessionId, lectureId),
          isNotNull(lectureAudioChunks.fileAssetId),
          or(hasMock, inArray(lectureAudioChunks.status, ["failed", "skipped"])),
        ),
      )
      .returning({ id: lectureAudioChunks.id });
    await tx.delete(transcriptSegments).where(and(eq(transcriptSegments.sessionId, lectureId), eq(transcriptSegments.provider, "mock")));
    return rows;
  });
  await Promise.all(chunks.map((c) => enqueue("transcribe-chunk", { chunkId: c.id }, { dedupeKey: `chunk:${c.id}` })));
  return chunks.length;
}

/** Worker job: transcribe one chunk. Safe to run repeatedly. */
export async function transcribeChunkJob(chunkId: string, opts: { finalAttempt: boolean }) {
  const [chunk] = await db.select().from(lectureAudioChunks).where(eq(lectureAudioChunks.id, chunkId));
  if (!chunk) return { skipped: "chunk deleted" };
  if (chunk.status === "transcribed") return { skipped: "already transcribed" };
  if (!chunk.fileAssetId) {
    await db.update(lectureAudioChunks).set({ status: "skipped", error: "Audio file no longer available" }).where(eq(lectureAudioChunks.id, chunkId));
    return { skipped: "no file" };
  }

  await db
    .update(lectureAudioChunks)
    .set({ status: "transcribing", attempts: chunk.attempts + 1 })
    .where(eq(lectureAudioChunks.id, chunkId));

  const provider = speechToText();
  const started = Date.now();
  try {
    const file = await readFileAsset(chunk.fileAssetId);
    if (!file) throw Object.assign(new Error("Audio file missing from storage"), { permanent: true });
    const [lec] = await db.select({ language: lectureSessions.language }).from(lectureSessions).where(eq(lectureSessions.id, chunk.sessionId));
    const lang = lec?.language === "kn-en" ? undefined : lec?.language;
    const result = await provider.transcribe({
      language: lang,
      audio: file.body,
      mimeType: chunk.mimeType.split(";")[0],
      durationMs: chunk.endMs - chunk.startMs,
    });

    await db.transaction(async (tx) => {
      if (result.segments.length) {
        await tx
          .insert(transcriptSegments)
          .values(
            result.segments.map((s, i) => ({
              sessionId: chunk.sessionId,
              chunkId: chunk.id,
              chunkIndex: i,
              startMs: chunk.startMs + Math.min(s.startMs, chunk.endMs - chunk.startMs),
              endMs: chunk.startMs + Math.min(s.endMs, chunk.endMs - chunk.startMs),
              rawText: s.text,
              status: "processed" as const,
              source: "provider" as const,
              provider: result.isMock ? "mock" : result.provider,
              speakerLabel: s.speaker ?? null,
              confidence: s.confidence ?? null,
            })),
          )
          .onConflictDoNothing({ target: [transcriptSegments.chunkId, transcriptSegments.chunkIndex] });
      }
      await tx.update(lectureAudioChunks).set({ status: "transcribed", error: null }).where(eq(lectureAudioChunks.id, chunk.id));
      await tx.insert(aiGenerationRuns).values({
        sessionId: chunk.sessionId,
        task: "transcribe",
        provider: result.provider,
        model: result.model,
        status: "completed",
        latencyMs: Date.now() - started,
        metadata: { chunkId: chunk.id, segments: result.segments.length, audioSeconds: result.usage?.audioSeconds, mock: result.isMock },
      });
    });
    return { segments: result.segments.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const permanent = !!(err as { permanent?: boolean }).permanent;
    log.warn("transcription failed", { chunkId, err, permanent });
    await db
      .update(lectureAudioChunks)
      .set({ status: opts.finalAttempt || permanent ? "failed" : "received", error: message.slice(0, 500) })
      .where(eq(lectureAudioChunks.id, chunkId));
    await db.insert(aiGenerationRuns).values({
      sessionId: chunk.sessionId,
      task: "transcribe",
      provider: provider.name,
      status: "failed",
      latencyMs: Date.now() - started,
      error: message.slice(0, 1000),
      metadata: { chunkId },
    });
    throw err;
  }
}

/* -------------------------------- Transcript -------------------------------- */

export async function getTranscript(lectureId: string, opts: { since?: Date } = {}) {
  const segments = await db
    .select()
    .from(transcriptSegments)
    .where(and(eq(transcriptSegments.sessionId, lectureId), opts.since ? gt(transcriptSegments.updatedAt, opts.since) : undefined))
    .orderBy(asc(transcriptSegments.startMs), asc(transcriptSegments.chunkIndex))
    .limit(opts.since ? 500 : 5000);

  const ids = segments.map((s) => s.id);
  const annotations = ids.length
    ? await db.select().from(transcriptAnnotations).where(inArray(transcriptAnnotations.segmentId, ids))
    : [];
  const chunks = await db
    .select({
      id: lectureAudioChunks.id,
      seq: lectureAudioChunks.seq,
      startMs: lectureAudioChunks.startMs,
      endMs: lectureAudioChunks.endMs,
      status: lectureAudioChunks.status,
      error: lectureAudioChunks.error,
    })
    .from(lectureAudioChunks)
    .where(eq(lectureAudioChunks.sessionId, lectureId))
    .orderBy(asc(lectureAudioChunks.seq));

  const byId = new Map<string, (typeof annotations)[number][]>();
  for (const a of annotations) byId.set(a.segmentId, [...(byId.get(a.segmentId) ?? []), a]);

  return {
    segments: segments.map((s) => ({
      id: s.id,
      startMs: s.startMs,
      endMs: s.endMs,
      rawText: s.rawText,
      correctedText: s.correctedText,
      status: s.status,
      source: s.source,
      provider: s.provider,
      speakerLabel: s.speakerLabel,
      confidence: s.confidence,
      updatedAt: s.updatedAt.toISOString(),
      annotations: (byId.get(s.id) ?? []).map((a) => ({ id: a.id, kind: a.kind, label: a.label, comment: a.comment })),
    })),
    chunks,
    provider: { name: speechToText().name, isMock: speechToText().isMock },
    cursor: segments.reduce((m, s) => (s.updatedAt > m ? s.updatedAt : m), opts.since ?? new Date(0)).toISOString(),
  };
}

export type TranscriptPayload = Awaited<ReturnType<typeof getTranscript>>;

/** Browser speech-recognition fallback segments (clearly labelled as such). */
export async function addBrowserSegments(lecture: Lecture, input: z.infer<typeof browserSegmentsSchema>) {
  if (!["live", "paused"].includes(lecture.status)) throw new AppError("CONFLICT", "Lecture is not being captured.");
  const rows = await db
    .insert(transcriptSegments)
    .values(
      input.segments.map((s) => ({
        sessionId: lecture.id,
        clientId: s.clientId,
        startMs: s.startMs,
        endMs: Math.max(s.endMs, s.startMs),
        rawText: s.text,
        status: "processed" as const,
        source: "browser_fallback" as const,
        provider: "browser-web-speech",
        confidence: s.confidence ?? null,
      })),
    )
    .onConflictDoNothing({ target: [transcriptSegments.sessionId, transcriptSegments.clientId] })
    .returning({ id: transcriptSegments.id });
  return { inserted: rows.length };
}

/** Correct (or revert) a segment. The raw provider text is never modified. */
export async function correctSegment(user: AuthUser, lectureId: string, segmentId: string, input: z.infer<typeof correctSegmentSchema>) {
  return db.transaction(async (tx) => {
    const [seg] = await tx
      .select()
      .from(transcriptSegments)
      .where(and(eq(transcriptSegments.id, segmentId), eq(transcriptSegments.sessionId, lectureId)))
      .for("update");
    if (!seg) throw new AppError("NOT_FOUND", "Segment not found");
    const current = seg.correctedText ?? seg.rawText;
    const next = input.action === "revert" ? seg.rawText : input.text;
    if (next === current) return seg;

    await tx.insert(transcriptRevisions).values({ segmentId, previousText: current, newText: next, editedById: user.id });
    const [updated] = await tx
      .update(transcriptSegments)
      .set(
        input.action === "revert"
          ? { correctedText: null, status: "processed" }
          : { correctedText: next === seg.rawText ? null : next, status: next === seg.rawText ? "processed" : "corrected" },
      )
      .where(eq(transcriptSegments.id, segmentId))
      .returning();
    return updated;
  });
}

export async function segmentRevisions(lectureId: string, segmentId: string) {
  const [seg] = await db
    .select({ id: transcriptSegments.id })
    .from(transcriptSegments)
    .where(and(eq(transcriptSegments.id, segmentId), eq(transcriptSegments.sessionId, lectureId)));
  if (!seg) throw new AppError("NOT_FOUND", "Segment not found");
  return db.select().from(transcriptRevisions).where(eq(transcriptRevisions.segmentId, segmentId)).orderBy(asc(transcriptRevisions.createdAt));
}

export async function addAnnotation(user: AuthUser, lectureId: string, segmentId: string, input: z.infer<typeof annotationSchema>) {
  const [seg] = await db
    .select({ id: transcriptSegments.id })
    .from(transcriptSegments)
    .where(and(eq(transcriptSegments.id, segmentId), eq(transcriptSegments.sessionId, lectureId)));
  if (!seg) throw new AppError("NOT_FOUND", "Segment not found");
  const [row] = await db
    .insert(transcriptAnnotations)
    .values({ sessionId: lectureId, segmentId, ...input, createdById: user.id })
    .returning();
  // Touch the segment so polling clients pick up the change.
  await db.update(transcriptSegments).set({ updatedAt: new Date() }).where(eq(transcriptSegments.id, segmentId));
  return row;
}

export async function removeAnnotation(lectureId: string, segmentId: string, annotationId: string) {
  const res = await db
    .delete(transcriptAnnotations)
    .where(
      and(
        eq(transcriptAnnotations.id, annotationId),
        eq(transcriptAnnotations.segmentId, segmentId),
        eq(transcriptAnnotations.sessionId, lectureId),
      ),
    )
    .returning({ id: transcriptAnnotations.id });
  if (!res.length) throw new AppError("NOT_FOUND", "Annotation not found");
  await db.update(transcriptSegments).set({ updatedAt: new Date() }).where(eq(transcriptSegments.id, segmentId));
}

/* -------------------------------- Bookmarks -------------------------------- */

export async function addBookmark(user: AuthUser, lecture: Lecture, input: z.infer<typeof bookmarkSchema>) {
  const [row] = await db
    .insert(lectureBookmarks)
    .values({ sessionId: lecture.id, ...input, createdById: user.id })
    .onConflictDoNothing({ target: [lectureBookmarks.sessionId, lectureBookmarks.clientId] })
    .returning();
  return row ?? null;
}

export async function listBookmarks(lectureId: string) {
  return db.select().from(lectureBookmarks).where(eq(lectureBookmarks.sessionId, lectureId)).orderBy(asc(lectureBookmarks.atMs));
}

export async function deleteBookmark(lectureId: string, bookmarkId: string) {
  await db.delete(lectureBookmarks).where(and(eq(lectureBookmarks.id, bookmarkId), eq(lectureBookmarks.sessionId, lectureId)));
}

