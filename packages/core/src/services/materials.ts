import "server-only";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { lectureAudioChunks, lectureSessions, whiteboardPages, whiteboardSnapshots } from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import { enqueue } from "../queue";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertWithinLimits } from "./limits";
import { sniff, storeFile } from "./files";
import type { Lecture } from "./lectures";

/**
 * Materials added outside the live workspace: photos of a physical blackboard and recordings made
 * on a phone or another app. Both feed the same pipeline as live capture (OCR â†’ notes, Whisper â†’
 * transcript), and nothing reaches students until the teacher reviews and sends.
 */

const NOT_EDITABLE = ["processing", "published", "archived"];
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const SEGMENT_SECONDS = 240; // â‰¤ 5-minute chunks, like live capture

/** Width/height from a PNG or JPEG header (no image library needed). */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (sniff(buf) === "png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (sniff(buf) === "jpeg") {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      // SOF0â€“SOF15 except DHT (c4), JPG (c8), DAC (cc)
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

/**
 * Import a recording (mp3, m4a, wav, ogg, webm, even a video file). It is converted to compact
 * 16 kHz mono Opus and cut into 4-minute chunks that are transcribed in parallel by the worker.
 */
export async function importRecording(user: AuthUser, lecture: Lecture, body: Buffer, originalName: string) {
  assertEditable(lecture);
  if (["live", "paused"].includes(lecture.status)) throw new AppError("CONFLICT", "End the live lecture before importing a recording.");
  if (body.byteLength === 0) throw new AppError("VALIDATION", "The file is empty.");
  await assertWithinLimits(user.institutionId, "ai_minutes", 1);

  const dir = await mkdtemp(path.join(os.tmpdir(), "ll-import-"));
  try {
    const input = path.join(dir, `input${path.extname(originalName).slice(0, 8) || ".bin"}`);
    await writeFile(input, body);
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
    await assertWithinLimits(user.institutionId, "ai_minutes", Math.ceil(totalDurationSeconds / 60));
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
      const asset = await storeFile({ institutionId: user.institutionId, lectureSessionId: lecture.id, kind: "audio_chunk", body: part, contentType: "audio/ogg", uploadedById: user.id, extension: "ogg" });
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
        ...(lecture.status === "draft" ? { status: "ended" as const, startedAt: now, endedAt: now, consentConfirmedAt: now, consentConfirmedById: user.id } : {}),
      })
      .where(eq(lectureSessions.id, lecture.id));
    for (const id of chunkIds) await enqueue("transcribe-chunk", { chunkId: id }, { dedupeKey: `chunk:${id}` });
    await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.recording.import", entityType: "lecture", entityId: lecture.id, metadata: { chunks: chunkIds.length, durationMs: totalMs - offset } });
    return { chunks: chunkIds.length, durationMs: totalMs - offset };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
