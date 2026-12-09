import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@lecturelens/db";
import { backgroundJobs, fileAssets, lectureSessions } from "@lecturelens/db/schema";
import { importRecordingJob, completeRecordingUpload, RECORDING_LIMITS, storeRecordingPart } from "@lecturelens/core/services/materials";
import type { Lecture } from "@lecturelens/core/services/lectures";
import type { AuthUser } from "@lecturelens/core/auth/session";
import { asUser, EMAILS, reseed, type Seeded } from "../helpers";

let seeded: Seeded;
let priya: AuthUser;
let draft: Lecture;

beforeAll(async () => {
  seeded = await reseed();
  priya = await asUser(EMAILS.priya);
  const [row] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, seeded.draftLectureId));
  draft = row as unknown as Lecture;
});

afterAll(async () => {
  await closeDb();
});

const bytes = (n: number) => Buffer.alloc(n, 3);

describe("recording pieces: server checks", () => {
  it("rejects malformed upload ids, indexes, counts and sizes", async () => {
    const base = { uploadId: randomUUID(), index: 0, count: 2, totalBytes: 2000 };
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, uploadId: "not-a-uuid" })).rejects.toThrow(/upload id/i);
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, index: 2 })).rejects.toThrow(/piece number/i);
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, index: -1 })).rejects.toThrow(/piece number/i);
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, count: 0 })).rejects.toThrow(/pieces/i);
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, count: RECORDING_LIMITS.maxParts + 1 })).rejects.toThrow(/pieces/i);
    await expect(storeRecordingPart(priya, draft, bytes(1000), { ...base, totalBytes: RECORDING_LIMITS.maxBytes + 1 })).rejects.toThrow(/up to/i);
  });

  it("rejects empty and oversized pieces", async () => {
    const meta = { uploadId: randomUUID(), index: 0, count: 1, totalBytes: 10 };
    await expect(storeRecordingPart(priya, draft, Buffer.alloc(0), meta)).rejects.toThrow(/empty/i);
    await expect(storeRecordingPart(priya, draft, bytes(RECORDING_LIMITS.maxPartBytes + 1), { ...meta, totalBytes: RECORDING_LIMITS.maxPartBytes + 1 })).rejects.toThrow(/too large/i);
  });

  it("refuses to take recordings for a live lecture", async () => {
    const live = { ...draft, status: "live" } as unknown as Lecture;
    await expect(storeRecordingPart(priya, live, bytes(100), { uploadId: randomUUID(), index: 0, count: 1, totalBytes: 100 })).rejects.toThrow(/End the live lecture/);
  });

  it("refuses to complete an upload whose pieces are missing or incomplete", async () => {
    const uploadId = randomUUID();
    await expect(
      completeRecordingUpload(priya, draft, { uploadId, assetIds: [randomUUID()], totalBytes: 100, fileName: "a.webm" }),
    ).rejects.toThrow(/incomplete or expired/);
  });
});

describe("recording pieces: happy path", () => {
  it("stores pieces, completes the upload and queues one background import", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(1000), { uploadId, index: 0, count: 2, totalBytes: 1600 });
    const b = await storeRecordingPart(priya, draft, bytes(600), { uploadId, index: 1, count: 2, totalBytes: 1600 });
    // A retried piece replaces the earlier copy instead of duplicating it.
    const retry = await storeRecordingPart(priya, draft, bytes(1000), { uploadId, index: 0, count: 2, totalBytes: 1600 });
    expect(retry.assetId).not.toBe(a.assetId);
    const live = await db
      .select({ id: fileAssets.id })
      .from(fileAssets)
      .where(and(eq(fileAssets.originalName, `upload:${uploadId}:0`), isNull(fileAssets.deletedAt)));
    expect(live.map((r) => r.id)).toEqual([retry.assetId]);

    const done = await completeRecordingUpload(priya, draft, { uploadId, assetIds: [retry.assetId, b.assetId], totalBytes: 1600, fileName: "lecture.webm" });
    expect(done).toEqual({ queued: true, parts: 2, bytes: 1600 });
    const [job] = await db.select().from(backgroundJobs).where(eq(backgroundJobs.dedupeKey, `recording:${uploadId.toLowerCase()}`));
    expect(job?.name).toBe("import-recording");
  });

  it("rejects a completed upload whose sizes do not add up", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(500), { uploadId, index: 0, count: 1, totalBytes: 999 });
    await expect(completeRecordingUpload(priya, draft, { uploadId, assetIds: [a.assetId], totalBytes: 999, fileName: "x.webm" })).rejects.toThrow(/didn't arrive/);
  });

  it("rejects pieces that were uploaded by someone else", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(500), { uploadId, index: 0, count: 1, totalBytes: 500 });
    const other = { ...priya, id: randomUUID() } as AuthUser;
    await expect(completeRecordingUpload(other, draft, { uploadId, assetIds: [a.assetId], totalBytes: 500, fileName: "x.webm" })).rejects.toThrow(/incomplete or expired/);
  });

  it("the worker skips an upload whose pieces were all removed (already imported or abandoned)", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(500), { uploadId, index: 0, count: 1, totalBytes: 500 });
    await db.update(fileAssets).set({ deletedAt: new Date() }).where(eq(fileAssets.id, a.assetId));
    await expect(importRecordingJob({ lectureId: draft.id, actorId: priya.id, assetIds: [a.assetId], fileName: "x.webm" })).resolves.toMatchObject({ skipped: expect.any(String) });
  });

  it("the worker treats a partly removed upload as permanently broken, never retrying it", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(500), { uploadId, index: 0, count: 2, totalBytes: 900 });
    const b = await storeRecordingPart(priya, draft, bytes(400), { uploadId, index: 1, count: 2, totalBytes: 900 });
    await db.update(fileAssets).set({ deletedAt: new Date() }).where(eq(fileAssets.id, a.assetId));
    await expect(importRecordingJob({ lectureId: draft.id, actorId: priya.id, assetIds: [a.assetId, b.assetId], fileName: "x.webm" })).rejects.toMatchObject({ permanent: true });
  });

  it("the worker fails a corrupt piece instead of converting bad audio", async () => {
    const uploadId = randomUUID();
    const a = await storeRecordingPart(priya, draft, bytes(500), { uploadId, index: 0, count: 1, totalBytes: 500 });
    await db.update(fileAssets).set({ sha256: "0".repeat(64) }).where(eq(fileAssets.id, a.assetId));
    await expect(importRecordingJob({ lectureId: draft.id, actorId: priya.id, assetIds: [a.assetId], fileName: "x.webm" })).rejects.toThrow(/integrity/);
    const [still] = await db.select({ deletedAt: fileAssets.deletedAt }).from(fileAssets).where(eq(fileAssets.id, a.assetId));
    expect(still.deletedAt).toBeNull(); // kept so a retry can still be diagnosed
  });
});
