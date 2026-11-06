import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import { backgroundJobs, lectureAudioChunks, lectureSessions, transcriptRevisions, transcriptSegments, whiteboardStrokes } from "@/db/schema";
import { MockSpeechToText, setSpeechToTextProvider, type SpeechToTextProvider } from "@/lib/ai/speech-to-text";
import type { AuthUser } from "@/lib/auth/session";
import { claimNextJob, completeJob, enqueue, failJob, QUEUES } from "@/lib/queue";
import { getLectureForUser } from "@/server/authz";
import { applyBoardOps, getBoard, getBoardAt } from "@/server/services/board";
import { createLecture, transitionLecture } from "@/server/services/lectures";
import { correctSegment, getTranscript, receiveAudioChunk, retranscribeLecture, retryChunkTranscription, transcribeChunkJob } from "@/server/services/transcript";
import { asUser, clientId, EMAILS, fakeWebm, reseed, type Seeded } from "../helpers";

let seeded: Seeded;
let priya: AuthUser, rahul: AuthUser, anjali: AuthUser, neha: AuthUser, aarav: AuthUser;

beforeAll(async () => {
  seeded = await reseed();
  [priya, rahul, anjali, neha, aarav] = await Promise.all([EMAILS.priya, EMAILS.rahul, EMAILS.anjali, EMAILS.neha, EMAILS.aarav].map(asUser));
});
afterAll(async () => {
  setSpeechToTextProvider(undefined);
  await closeDb();
});
beforeEach(() => setSpeechToTextProvider(new MockSpeechToText()));

async function newLiveLecture(user = priya) {
  const lecture = await createLecture(user, { offeringId: seeded.dsOfferingId, title: "Test lecture", objectives: [] });
  await transitionLecture(user, lecture.id, { action: "start", consentConfirmed: true, clientEventId: clientId() });
  return (await db.select().from(lectureSessions).where(eq(lectureSessions.id, lecture.id)))[0];
}

describe("authorization", () => {
  it("lets assigned faculty capture and blocks everyone else with NOT_FOUND", async () => {
    const id = seeded.sampleLectureId;
    await expect(getLectureForUser(priya, id, "capture")).resolves.toMatchObject({ id });
    await expect(getLectureForUser(aarav, id, "review")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getLectureForUser(anjali, id, "review")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getLectureForUser(priya, "not-a-uuid", "review")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("allows a TA with review rights to review but never to capture", async () => {
    await expect(getLectureForUser(neha, seeded.sampleLectureId, "review")).resolves.toBeTruthy();
    await expect(getLectureForUser(neha, seeded.sampleLectureId, "capture")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("only lets staff of an offering create lectures for it", async () => {
    await expect(createLecture(anjali, { offeringId: seeded.dsOfferingId, title: "Nope", objectives: [] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createLecture(neha, { offeringId: seeded.dsOfferingId, title: "Nope", objectives: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createLecture(aarav, { offeringId: seeded.dsOfferingId, title: "Nope", objectives: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Rahul co-teaches nothing in CS201 but is lead in CS305
    await expect(createLecture(rahul, { offeringId: seeded.osOfferingId, title: "Scheduling", objectives: [] })).resolves.toBeTruthy();
  });
});

describe("lecture lifecycle", () => {
  it("requires consent, is idempotent per client event, and keeps the clock across pauses", async () => {
    const lecture = await createLecture(priya, { offeringId: seeded.dsOfferingId, title: "Lifecycle", objectives: ["one"] });
    await expect(transitionLecture(priya, lecture.id, { action: "start", clientEventId: clientId() })).rejects.toMatchObject({ code: "VALIDATION" });

    const evt = clientId();
    const started = await transitionLecture(priya, lecture.id, { action: "start", consentConfirmed: true, clientEventId: evt });
    expect(started.status).toBe("live");
    expect(started.consentConfirmedAt).toBeTruthy();
    // Replaying the same request (e.g. after a dropped response) is a no-op.
    const replay = await transitionLecture(priya, lecture.id, { action: "start", consentConfirmed: true, clientEventId: evt });
    expect(replay.status).toBe("live");

    await expect(transitionLecture(priya, lecture.id, { action: "resume", clientEventId: clientId() })).rejects.toMatchObject({ code: "CONFLICT" });
    const paused = await transitionLecture(priya, lecture.id, { action: "pause", clientEventId: clientId() });
    expect(paused.status).toBe("paused");
    const ended = await transitionLecture(priya, lecture.id, { action: "end", clientEventId: clientId() });
    expect(ended.status).toBe("ended");
    expect(ended.activeMs).toBeGreaterThanOrEqual(paused.activeMs);
  });
});

describe("audio capture and transcription", () => {
  it("stores chunks idempotently and transcribes each exactly once", async () => {
    const lecture = await newLiveLecture();
    const meta = { seq: 0, startMs: 0, endMs: 15_000, mimeType: "audio/webm" };
    const first = await receiveAudioChunk(priya, lecture, meta, fakeWebm());
    const again = await receiveAudioChunk(priya, lecture, meta, fakeWebm());
    expect(first.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(again.chunk.id).toBe(first.chunk.id);
    expect(await db.select().from(lectureAudioChunks).where(eq(lectureAudioChunks.sessionId, lecture.id))).toHaveLength(1);

    // A transcription job was enqueued (deduplicated per chunk).
    const jobs = await db.select().from(backgroundJobs).where(eq(backgroundJobs.dedupeKey, `chunk:${first.chunk.id}`));
    expect(jobs).toHaveLength(1);

    await transcribeChunkJob(first.chunk.id, { finalAttempt: false });
    await transcribeChunkJob(first.chunk.id, { finalAttempt: false }); // retried job must not duplicate
    const segs = await db.select().from(transcriptSegments).where(eq(transcriptSegments.sessionId, lecture.id));
    expect(segs).toHaveLength(2);
    expect(segs.every((s) => s.provider === "mock" && s.startMs >= 0 && s.endMs <= 15_000)).toBe(true);
  });

  it("rejects non-audio payloads and chunks from the future", async () => {
    const lecture = await newLiveLecture();
    await expect(receiveAudioChunk(priya, lecture, { seq: 0, startMs: 0, endMs: 1000, mimeType: "audio/webm" }, Buffer.from("hello world"))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(receiveAudioChunk(priya, lecture, { seq: 1, startMs: 3_600_000, endMs: 3_610_000, mimeType: "audio/webm" }, fakeWebm())).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("marks a chunk failed after the final attempt and can retry it without touching others", async () => {
    const lecture = await newLiveLecture();
    const ok = await receiveAudioChunk(priya, lecture, { seq: 0, startMs: 0, endMs: 10_000, mimeType: "audio/webm" }, fakeWebm());
    await transcribeChunkJob(ok.chunk.id, { finalAttempt: false });
    const bad = await receiveAudioChunk(priya, lecture, { seq: 1, startMs: 10_000, endMs: 20_000, mimeType: "audio/webm" }, fakeWebm());

    const failing: SpeechToTextProvider = { name: "failing", isMock: false, transcribe: async () => { throw new Error("provider down"); } };
    setSpeechToTextProvider(failing);
    await expect(transcribeChunkJob(bad.chunk.id, { finalAttempt: true })).rejects.toThrow("provider down");
    const [failed] = await db.select().from(lectureAudioChunks).where(eq(lectureAudioChunks.id, bad.chunk.id));
    expect(failed.status).toBe("failed");

    setSpeechToTextProvider(new MockSpeechToText());
    await retryChunkTranscription(lecture.id, bad.chunk.id);
    await expect(retryChunkTranscription(lecture.id, ok.chunk.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await transcribeChunkJob(bad.chunk.id, { finalAttempt: false });
    const t = await getTranscript(lecture.id);
    expect(t.segments).toHaveLength(4);
    expect(t.chunks.map((c) => c.status)).toEqual(["transcribed", "transcribed"]);
  });

  it("re-transcribes audio recorded in mock mode once a real provider is configured", async () => {
    const lecture = await newLiveLecture();
    const a = await receiveAudioChunk(priya, lecture, { seq: 0, startMs: 0, endMs: 10_000, mimeType: "audio/webm" }, fakeWebm());
    await transcribeChunkJob(a.chunk.id, { finalAttempt: false }); // mock placeholder text
    await transitionLecture(priya, lecture.id, { action: "end", clientEventId: clientId() });

    await expect(retranscribeLecture(lecture.id)).rejects.toMatchObject({ code: "CONFLICT" }); // still mock
    const real: SpeechToTextProvider = { name: "real", isMock: false, transcribe: async () => ({ provider: "real", model: "m", isMock: false, segments: [{ startMs: 0, endMs: 4000, text: "Arrays store items of one type." }] }) };
    setSpeechToTextProvider(real);
    await expect(retranscribeLecture(lecture.id)).resolves.toMatchObject({ chunks: 1 });
    await transcribeChunkJob(a.chunk.id, { finalAttempt: false });
    const t = await getTranscript(lecture.id);
    expect(t.segments.map((s) => s.rawText)).toEqual(["Arrays store items of one type."]);
    // Nothing left to redo: real text is kept.
    await expect(retranscribeLecture(lecture.id)).resolves.toMatchObject({ chunks: 0 });
  });

  it("corrects transcript text without altering the raw source and records revisions", async () => {
    const [seg] = await db.select().from(transcriptSegments).where(eq(transcriptSegments.sessionId, seeded.sampleLectureId)).limit(1);
    const updated = await correctSegment(priya, seeded.sampleLectureId, seg.id, { action: "correct", text: "Corrected wording." });
    expect(updated.correctedText).toBe("Corrected wording.");
    expect(updated.rawText).toBe(seg.rawText);
    expect(updated.status).toBe("corrected");
    const reverted = await correctSegment(priya, seeded.sampleLectureId, seg.id, { action: "revert" });
    expect(reverted.correctedText).toBeNull();
    expect(await db.select().from(transcriptRevisions).where(eq(transcriptRevisions.segmentId, seg.id))).toHaveLength(2);
    // Segments can't be edited through another lecture id.
    await expect(correctSegment(priya, seeded.draftLectureId, seg.id, { action: "correct", text: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("whiteboard persistence", () => {
  it("persists strokes idempotently with last-writer-wins versions and restores them", async () => {
    const lecture = await newLiveLecture();
    const pageId = lecture.activePageId!;
    const stroke = { id: randomUUID(), pageId, tool: "pen" as const, color: "#111827", width: 4, opacity: 1, points: [[1, 1, 0.5, 100], [5, 5, 0.5, 200]] as [number, number, number, number][], inputType: "pen" as const, startedAtMs: 100, endedAtMs: 200, deletedAtMs: null, version: 1 };
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "1", stroke }]);
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "1", stroke }]); // retry
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "2", stroke: { ...stroke, color: "#dc2626", version: 3 } }]);
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "3", stroke: { ...stroke, color: "#16a34a", version: 2 } }]); // stale, ignored
    const board = await getBoard(lecture.id);
    expect(board.strokes).toHaveLength(1);
    expect(board.strokes[0].color).toBe("#dc2626");

    // Erase at t=500 (soft delete) → gone from the live board, still visible "at" t=300.
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "4", stroke: { ...stroke, color: "#dc2626", deletedAtMs: 500, version: 4 } }]);
    expect((await getBoard(lecture.id)).strokes).toHaveLength(0);
    expect((await getBoardAt(lecture.id, 300)).strokes).toHaveLength(1);
    expect((await getBoardAt(lecture.id, 50)).strokes).toHaveLength(0);
  });

  it("rejects writes to pages of another lecture", async () => {
    const a = await newLiveLecture();
    const b = await newLiveLecture();
    const stroke = { id: randomUUID(), pageId: b.activePageId!, tool: "pen" as const, color: "#111827", width: 4, opacity: 1, points: [[1, 1, 0.5, 1]] as [number, number, number, number][], inputType: null, startedAtMs: 1, endedAtMs: 1, deletedAtMs: null, version: 1 };
    await expect(applyBoardOps(priya, a, [{ op: "stroke.upsert", opId: "x", stroke }])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(applyBoardOps(priya, a, [{ op: "page.upsert", opId: "y", page: { id: b.activePageId!, position: 1, background: "plain", createdAtMs: 0 } }])).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await db.select().from(whiteboardStrokes).where(and(eq(whiteboardStrokes.sessionId, a.id)))).toHaveLength(0);
  });

  it("clears a page once per op id and refuses edits after the lecture ends", async () => {
    const lecture = await newLiveLecture();
    const pageId = lecture.activePageId!;
    const mk = () => ({ id: randomUUID(), pageId, tool: "pen" as const, color: "#111827", width: 2, opacity: 1, points: [[0, 0, 0.5, 10]] as [number, number, number, number][], inputType: null, startedAtMs: 10, endedAtMs: 10, deletedAtMs: null, version: 1 });
    await applyBoardOps(priya, lecture, [{ op: "stroke.upsert", opId: "a", stroke: mk() }, { op: "stroke.upsert", opId: "b", stroke: mk() }]);
    await applyBoardOps(priya, lecture, [{ op: "page.clear", opId: "clear-1", pageId, atMs: 1000 }]);
    expect((await getBoard(lecture.id)).strokes).toHaveLength(0);
    expect((await getBoardAt(lecture.id, 999)).strokes).toHaveLength(2);

    const ended = await transitionLecture(priya, lecture.id, { action: "end", clientEventId: clientId() });
    await expect(applyBoardOps(priya, ended, [{ op: "stroke.upsert", opId: "c", stroke: mk() }])).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("job queue", () => {
  it("deduplicates, claims with SKIP LOCKED, backs off and re-enqueues finished jobs", async () => {
    await db.delete(backgroundJobs);
    await enqueue("extract-deck", { deckId: randomUUID() }, { dedupeKey: "deck:test", maxAttempts: 2 });
    await enqueue("extract-deck", { deckId: randomUUID() }, { dedupeKey: "deck:test", maxAttempts: 2 });
    expect(await db.select().from(backgroundJobs)).toHaveLength(1);

    const job = await claimNextJob([QUEUES.slides], "test-worker");
    expect(job).toBeTruthy();
    expect(await claimNextJob([QUEUES.slides], "other-worker")).toBeNull(); // locked

    expect(await failJob(job!, "boom")).toBe(false); // attempt 1 of 2 → requeued with backoff
    const [requeued] = await db.select().from(backgroundJobs);
    expect(requeued.status).toBe("queued");
    expect(requeued.runAt.getTime()).toBeGreaterThan(Date.now());

    await db.update(backgroundJobs).set({ runAt: new Date(0) });
    const second = await claimNextJob([QUEUES.slides], "test-worker");
    await completeJob(second!.id);
    await enqueue("extract-deck", { deckId: randomUUID() }, { dedupeKey: "deck:test" });
    const [again] = await db.select().from(backgroundJobs);
    expect(again.status).toBe("queued");
  });
});
