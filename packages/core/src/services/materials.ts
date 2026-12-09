import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { appendFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { fileAssets, lectureAudioChunks, lectureSessions, whiteboardPages, whiteboardSnapshots } from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import { enqueue } from "../queue";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertWithinLimits } from "./limits";
import { sniff, storeFile } from "./files";
import { storage } from "../storage";
import type { Lecture } from "./lectures";

/**
 * Materials added outside the live workspace: photos of a physical blackboard and recordings made
 * on a phone or another app. Both feed the same pipeline as live capture (OCR → notes, Whisper →
 * transcript), and nothing reaches students until the teacher reviews and sends.
 */

const NOT_EDITABLE = ["processing", "published", "archived"];
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const SEGMENT_SECONDS = 240; // ≤ 5-minute chunks, like live capture

/** Width/height from a PNG or JPEG header (no image library needed). */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (sniff(buf) === "png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (sniff(buf) === "jpeg") {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      // SOF0–SOF15 except DHT (c4), JPG (c8), DAC (cc)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

function assertEditable(lecture: Lecture) {
  if (NOT_EDITABLE.includes(lecture.status)) {
    throw new AppError("CONFLICT", lecture.status === "published" ? "Unpublish the lecture before adding material." : "Wait for processing to finish before adding material.");
  }
}

/** Add a photo of a physical board as a new board page; it is read by OCR when notes are generated. */
export async function addBoardPhoto(user: AuthUser, lecture: Lecture, body: Buffer) {
  assertEditable(lecture);
  const kind = sniff(body);
  if (kind !== "png" && kind !== "jpeg") throw new AppError("VALIDATION", "Board photos must be JPEG or PNG images.");
  if (body.byteLength > MAX_PHOTO_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Photo is too large (max 15 MB).");
  await assertWithinLimits(user.institutionId, "storage", body.byteLength);
  const size = imageSize(body) ?? { width: 1600, height: 1200 };

  const [{ n, maxPos }] = await db
    .select({ n: sql<number>`count(*)::int`, maxPos: sql<number>`coalesce(max(${whiteboardPages.position}), -1)::int` })
    .from(whiteboardPages)
    .where(and(eq(whiteboardPages.sessionId, lecture.id), isNull(whiteboardPages.deletedAtMs)));
  if (n >= env().MAX_BOARD_PAGES) throw new AppError("VALIDATION", `A lecture can have up to ${env().MAX_BOARD_PAGES} board pages.`);
  const photoNo = (await db.select({ n: sql<number>`count(*)::int` }).from(whiteboardPages).where(and(eq(whiteboardPages.sessionId, lecture.id), sql`${whiteboardPages.title} like 'Board photo%'`)))[0].n + 1;

  const asset = await storeFile({
    institutionId: user.institutionId,
    lectureSessionId: lecture.id,
    kind: "board_background",
    body,
    contentType: kind === "png" ? "image/png" : "image/jpeg",
    uploadedById: user.id,
    extension: kind === "png" ? "png" : "jpg",
  });
  const pageId = randomUUID();
  const atMs = lecture.activeMs;
  await db.transaction(async (tx) => {
    await tx.insert(whiteboardPages).values({ id: pageId, sessionId: lecture.id, position: maxPos + 1, title: `Board photo ${photoNo}`, backgroundAssetId: asset.id, createdAtMs: atMs });
    // The photo itself is the page's snapshot: shown on the overview, to students, and read by OCR.
    await tx.insert(whiteboardSnapshots).values({ pageId, sessionId: lecture.id, atMs, fileAssetId: asset.id, width: size.width, height: size.height, elementCount: 0, reason: "photo" });
  });
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.board_photo.add", entityType: "lecture", entityId: lecture.id });
  return { pageId, title: `Board photo ${photoNo}` };
}

async function ffmpeg(args: string[]) {
  const mod = (await import("ffmpeg-static")) as unknown as { default?: string } | string;
  const bin = typeof mod === "string" ? mod : mod.default;
  if (!bin) throw new Error("ffmpeg is not available on the server (ffmpeg-static).");
  await new Promise<void>((resolve, reject) => {
    const p = spawn(bin, ["-hide_banner", "-loglevel", "error", ...args], { windowsHide: true });
    let err = "";
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new AppError("VALIDATION", `Couldn't read that audio file: ${err.trim().slice(0, 200) || `ffmpeg exit ${code}`}`))));
  });
}

/** Large recordings are uploaded in pieces: each request stays well inside serverless body and memory limits. */
// Vercel caps each request body at ~4.5 MB, so pieces stay at 4 MiB. Single-request uploads are limited to the same.
export const RECORDING_LIMITS = {
  maxBytes: 300 * 1024 * 1024,
  partBytes: 4 * 1024 * 1024,
  maxPartBytes: 4_400_000,
  singleRequestBytes: 3_500_000,
  maxParts: 100,
  abandonAfterMs: 24 * 3600_000,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const partName = (uploadId: string, index: number) => `upload:${uploadId.toLowerCase()}:${index}`;

function assertCanImport(lecture: Lecture) {
  assertEditable(lecture);
  if (["live", "paused"].includes(lecture.status)) throw new AppError("CONFLICT", "End the live lecture before importing a recording.");
}

/**
 * Store one piece of a recording upload. Pieces are private temporary files: the worker joins them,
 * converts the recording and deletes them. Retrying a piece replaces the earlier copy.
 */
export async function storeRecordingPart(
  user: AuthUser,
  lecture: Lecture,
  body: Buffer,
  meta: { uploadId: string; index: number; count: number; totalBytes: number },
) {
  assertCanImport(lecture);
  const { uploadId, index, count, totalBytes } = meta;
  if (!UUID.test(uploadId)) throw new AppError("VALIDATION", "Invalid upload id.");
  if (!Number.isInteger(count) || count < 1 || count > RECORDING_LIMITS.maxParts) throw new AppError("VALIDATION", "Invalid number of pieces.");
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new AppError("VALIDATION", "Invalid piece number.");
  if (!Number.isInteger(totalBytes) || totalBytes < 1) throw new AppError("VALIDATION", "Invalid recording size.");
  if (totalBytes > RECORDING_LIMITS.maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", `Recordings can be up to ${RECORDING_LIMITS.maxBytes / 1048576} MB.`);
  if (body.byteLength === 0) throw new AppError("VALIDATION", "That piece of the recording is empty.");
  if (body.byteLength > RECORDING_LIMITS.maxPartBytes) throw new AppError("PAYLOAD_TOO_LARGE", "That piece of the recording is too large.");
  if (index === 0) await assertWithinLimits(user.institutionId, "ai_minutes", 1);

  const name = partName(uploadId, index);
  const previous = await db
    .select({ id: fileAssets.id, storageKey: fileAssets.storageKey })
    .from(fileAssets)
    .where(and(eq(fileAssets.lectureSessionId, lecture.id), eq(fileAssets.kind, "recording_upload"), eq(fileAssets.originalName, name), isNull(fileAssets.deletedAt)));
  const asset = await storeFile({ institutionId: user.institutionId, lectureSessionId: lecture.id, kind: "recording_upload", body, contentType: "application/octet-stream", originalName: name, uploadedById: user.id, extension: "part" });
  // A retried piece replaces the copy from the failed attempt.
  for (const p of previous) await discardAsset(p.id, p.storageKey);
  return { assetId: asset.id, index, size: body.byteLength };
}

/** Check every piece is present, in order and complete, then queue the recording for the worker. */
export async function completeRecordingUpload(
  user: AuthUser,
  lecture: Lecture,
  input: { uploadId: string; assetIds: string[]; totalBytes: number; fileName: string },
) {
  assertCanImport(lecture);
  const { uploadId, assetIds, totalBytes } = input;
  if (!UUID.test(uploadId)) throw new AppError("VALIDATION", "Invalid upload id.");
  if (!assetIds.length || assetIds.length > RECORDING_LIMITS.maxParts || new Set(assetIds).size !== assetIds.length) throw new AppError("VALIDATION", "The upload is incomplete. Please try again.");
  const rows = await db.select().from(fileAssets).where(inArray(fileAssets.id, assetIds));
  const byId = new Map(rows.map((r) => [r.id, r]));
  let sum = 0;
  assetIds.forEach((id, i) => {
    const a = byId.get(id);
    const ok = a && !a.deletedAt && a.kind === "recording_upload" && a.lectureSessionId === lecture.id && a.uploadedById === user.id && a.originalName === partName(uploadId, i);
    if (!ok) throw new AppError("VALIDATION", "The upload is incomplete or expired. Please upload the recording again.");
    sum += Number(a.sizeBytes);
  });
  if (sum !== totalBytes) throw new AppError("VALIDATION", "Some of the recording didn't arrive. Please upload it again.");
  if (totalBytes > RECORDING_LIMITS.maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", `Recordings can be up to ${RECORDING_LIMITS.maxBytes / 1048576} MB.`);
  const fileName = (input.fileName || "recording").replace(/[\r\n/\\]/g, "_").slice(0, 200);
  await enqueue("import-recording", { lectureId: lecture.id, actorId: user.id, assetIds, fileName }, { dedupeKey: `recording:${uploadId.toLowerCase()}`, maxAttempts: 3 });
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.recording.upload", entityType: "lecture", entityId: lecture.id, metadata: { parts: assetIds.length, bytes: totalBytes } });
  return { queued: true, parts: assetIds.length, bytes: totalBytes };
}

async function discardAsset(id: string, storageKey: string) {
  await storage().delete(storageKey).catch(() => {});
  await db.update(fileAssets).set({ deletedAt: new Date() }).where(eq(fileAssets.id, id));
}

/**
 * Worker job: join the uploaded pieces on disk (never all in memory), check them against their
 * recorded hashes, convert and split the recording, then delete the pieces. Runs where ffmpeg exists.
 */
export async function importRecordingJob(payload: { lectureId: string; actorId: string; assetIds: string[]; fileName: string }) {
  const rows = await db.select().from(fileAssets).where(inArray(fileAssets.id, payload.assetIds));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const parts = payload.assetIds.map((id) => byId.get(id));
  if (parts.every((p) => !p || p.deletedAt)) return { skipped: "already imported or expired" };
  if (parts.some((p) => !p || p.deletedAt)) throw Object.assign(new Error("Some pieces of the recording are missing."), { permanent: true });

  const [lecture] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, payload.lectureId));
  if (!lecture) {
    for (const p of parts) await discardAsset(p!.id, p!.storageKey);
    return { skipped: "lecture deleted" };
  }
  const institutionId = parts[0]!.institutionId;
  const dir = await mkdtemp(path.join(os.tmpdir(), "ll-import-"));
  let permanent = false;
  try {
    const input = path.join(dir, `input${path.extname(payload.fileName).slice(0, 8).replace(/[^.a-z0-9]/gi, "") || ".bin"}`);
    for (const p of parts) {
      const buf = await storage().getBuffer(p!.storageKey);
      if (buf.byteLength !== Number(p!.sizeBytes) || createHash("sha256").update(buf).digest("hex") !== p!.sha256) {
        throw new Error(`Recording piece ${p!.id} failed its integrity check`);
      }
      await appendFile(input, buf);
    }
    try {
      const result = await importRecordingFromFile({ institutionId, actorId: payload.actorId }, lecture as Lecture, input);
      permanent = true; // done: the pieces are no longer needed
      return result;
    } catch (err) {
      // Unreadable media, a live lecture or exhausted plan minutes won't succeed on retry.
      if (err instanceof AppError) {
        permanent = true;
        throw Object.assign(new Error(err.message), { permanent: true });
      }
      throw err;
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    if (permanent) for (const p of parts) await discardAsset(p!.id, p!.storageKey);
  }
}

/** Delete pieces of uploads that were never completed. Run periodically by the worker. */
export async function cleanupAbandonedRecordingUploads(olderThanMs = RECORDING_LIMITS.abandonAfterMs) {
  const stale = await db
    .select({ id: fileAssets.id, storageKey: fileAssets.storageKey })
    .from(fileAssets)
    .where(and(eq(fileAssets.kind, "recording_upload"), isNull(fileAssets.deletedAt), lt(fileAssets.createdAt, new Date(Date.now() - olderThanMs))))
    .limit(500);
  for (const s of stale) await discardAsset(s.id, s.storageKey);
  return stale.length;
}

/**
 * Import a small recording in one request (tests and local use). Large files go through
 * storeRecordingPart + completeRecordingUpload and are imported by the worker.
 */
export async function importRecording(user: AuthUser, lecture: Lecture, body: Buffer, originalName: string) {
  assertCanImport(lecture);
  if (body.byteLength === 0) throw new AppError("VALIDATION", "The file is empty.");
  await assertWithinLimits(user.institutionId, "ai_minutes", 1);
  const dir = await mkdtemp(path.join(os.tmpdir(), "ll-import-"));
  try {
    const input = path.join(dir, `input${path.extname(originalName).slice(0, 8) || ".bin"}`);
    await writeFile(input, body);
    return await importRecordingFromFile({ institutionId: user.institutionId, actorId: user.id }, lecture, input);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Convert a recording file (mp3, m4a, wav, ogg, webm, even video) to compact 16 kHz mono Opus,
 * cut it into 4-minute chunks and queue each chunk for transcription.
 */
async function importRecordingFromFile(actor: { institutionId: string; actorId: string }, lecture: Lecture, input: string) {
  assertCanImport(lecture);
  const dir = await mkdtemp(path.join(os.tmpdir(), "ll-segments-"));
  try {
    await ffmpeg(["-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "24k", "-f", "segment", "-segment_time", String(SEGMENT_SECONDS), "-segment_list", path.join(dir, "list.csv"), "-segment_list_type", "csv", "-reset_timestamps", "1", path.join(dir, "part%03d.ogg")]);
    const list = (await readFile(path.join(dir, "list.csv"), "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const [file, start, end] = line.split(",");
        return { file, startMs: Math.round(Number(start) * 1000), endMs: Math.round(Number(end) * 1000) };
      })
      .filter((s) => s.file && s.endMs > s.startMs);
    if (!list.length) throw new AppError("VALIDATION", "No audio found in that file.");
    const totalDurationSeconds = Math.ceil(list[list.length - 1].endMs / 1000);
    await assertWithinLimits(actor.institutionId, "ai_minutes", Math.ceil(totalDurationSeconds / 60));
    const files = new Set(await readdir(dir));

    const [{ maxSeq, maxEnd }] = await db
      .select({ maxSeq: sql<number>`coalesce(max(${lectureAudioChunks.seq}), -1)::int`, maxEnd: sql<number>`coalesce(max(${lectureAudioChunks.endMs}), 0)::bigint` })
      .from(lectureAudioChunks)
      .where(eq(lectureAudioChunks.sessionId, lecture.id));
    const offset = Math.max(Number(maxEnd), lecture.activeMs);
    const chunkIds: string[] = [];
    for (const [i, seg] of list.entries()) {
      if (!files.has(seg.file)) continue;
      const part = await readFile(path.join(dir, seg.file));
      const asset = await storeFile({ institutionId: actor.institutionId, lectureSessionId: lecture.id, kind: "audio_chunk", body: part, contentType: "audio/ogg", uploadedById: actor.actorId, extension: "ogg" });
      const [chunk] = await db
        .insert(lectureAudioChunks)
        .values({ sessionId: lecture.id, seq: maxSeq + 1 + i, startMs: offset + seg.startMs, endMs: offset + seg.endMs, fileAssetId: asset.id, mimeType: "audio/ogg; codecs=opus", sizeBytes: part.byteLength })
        .returning({ id: lectureAudioChunks.id });
      chunkIds.push(chunk.id);
    }
    const totalMs = offset + list[list.length - 1].endMs;
    const now = new Date();
    await db
      .update(lectureSessions)
      .set({
        activeMs: Math.max(lecture.activeMs, totalMs),
        // A lecture that was never run live becomes an ended lecture made from the recording.
        ...(lecture.status === "draft" ? { status: "ended" as const, startedAt: now, endedAt: now, consentConfirmedAt: now, consentConfirmedById: actor.actorId } : {}),
      })
      .where(eq(lectureSessions.id, lecture.id));
    for (const id of chunkIds) await enqueue("transcribe-chunk", { chunkId: id }, { dedupeKey: `chunk:${id}` });
    await audit({ institutionId: actor.institutionId, actorId: actor.actorId, action: "lecture.recording.import", entityType: "lecture", entityId: lecture.id, metadata: { chunks: chunkIds.length, durationMs: totalMs - offset } });
    return { chunks: chunkIds.length, durationMs: totalMs - offset };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
