import "server-only";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  lectureSessions,
  lectureTimelineEvents,
  whiteboardObjects,
  whiteboardPages,
  whiteboardSnapshots,
  whiteboardStrokes,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import type { BoardOp } from "../validation/lecture";
import { AppError } from "../errors";
import { sniff, storeFile } from "./files";
import type { Lecture } from "./lectures";

const EDITABLE = ["draft", "live", "paused"];

export async function getBoard(lectureId: string) {
  const pages = await db
    .select()
    .from(whiteboardPages)
    .where(and(eq(whiteboardPages.sessionId, lectureId), isNull(whiteboardPages.deletedAtMs)))
    .orderBy(asc(whiteboardPages.position));
  const [strokes, objects] = await Promise.all([
    db
      .select()
      .from(whiteboardStrokes)
      .where(and(eq(whiteboardStrokes.sessionId, lectureId), isNull(whiteboardStrokes.deletedAtMs)))
      .orderBy(asc(whiteboardStrokes.startedAtMs)),
    db
      .select()
      .from(whiteboardObjects)
      .where(and(eq(whiteboardObjects.sessionId, lectureId), isNull(whiteboardObjects.deletedAtMs)))
      .orderBy(asc(whiteboardObjects.createdAtMs)),
  ]);
  return {
    pages: pages.map((p) => ({
      id: p.id,
      position: p.position,
      title: p.title,
      background: p.background,
      backgroundAssetId: p.backgroundAssetId,
      sourceSlideId: p.sourceSlideId,
      createdAtMs: p.createdAtMs,
    })),
    strokes: strokes.map((s) => ({
      id: s.id,
      pageId: s.pageId,
      tool: s.tool,
      color: s.color,
      width: s.width,
      opacity: s.opacity,
      points: s.points,
      inputType: s.inputType as "pen" | "touch" | "mouse" | null,
      startedAtMs: s.startedAtMs,
      endedAtMs: s.endedAtMs,
      deletedAtMs: s.deletedAtMs,
      version: s.version,
    })),
    objects: objects.map((o) => ({
      id: o.id,
      pageId: o.pageId,
      type: o.type,
      geometry: o.geometry,
      style: o.style,
      text: o.text,
      assetId: o.assetId,
      createdAtMs: o.createdAtMs,
      modifiedAtMs: o.modifiedAtMs,
      deletedAtMs: o.deletedAtMs,
      version: o.version,
    })),
  };
}

export type BoardPayload = Awaited<ReturnType<typeof getBoard>>;

/**
 * Board state as it looked at `atMs` on the session clock (for timeline navigation).
 * Includes elements erased *after* atMs, excludes elements created after it.
 */
export async function getBoardAt(lectureId: string, atMs: number) {
  const [pages, strokes, objects] = await Promise.all([
    db
      .select({ id: whiteboardPages.id, position: whiteboardPages.position, title: whiteboardPages.title, background: whiteboardPages.background, backgroundAssetId: whiteboardPages.backgroundAssetId })
      .from(whiteboardPages)
      .where(
        and(
          eq(whiteboardPages.sessionId, lectureId),
          lte(whiteboardPages.createdAtMs, atMs),
          sql`(${whiteboardPages.deletedAtMs} is null or ${whiteboardPages.deletedAtMs} > ${atMs})`,
        ),
      )
      .orderBy(asc(whiteboardPages.position)),
    db
      .select()
      .from(whiteboardStrokes)
      .where(
        and(
          eq(whiteboardStrokes.sessionId, lectureId),
          lte(whiteboardStrokes.startedAtMs, atMs),
          sql`(${whiteboardStrokes.deletedAtMs} is null or ${whiteboardStrokes.deletedAtMs} > ${atMs})`,
        ),
      ),
    db
      .select()
      .from(whiteboardObjects)
      .where(
        and(
          eq(whiteboardObjects.sessionId, lectureId),
          lte(whiteboardObjects.createdAtMs, atMs),
          sql`(${whiteboardObjects.deletedAtMs} is null or ${whiteboardObjects.deletedAtMs} > ${atMs})`,
        ),
      ),
  ]);
  // Which page was on screen at atMs?
  const [switchEvent] = await db
    .select({ pageId: lectureTimelineEvents.pageId })
    .from(lectureTimelineEvents)
    .where(
      and(
        eq(lectureTimelineEvents.sessionId, lectureId),
        inArray(lectureTimelineEvents.type, ["page_switched", "page_created"]),
        lte(lectureTimelineEvents.atMs, atMs),
      ),
    )
    .orderBy(sql`${lectureTimelineEvents.atMs} desc`)
    .limit(1);

  return {
    atMs,
    activePageId: switchEvent?.pageId ?? pages[0]?.id ?? null,
    pages,
    // Trim stroke points drawn after atMs (strokes in progress at that moment).
    strokes: strokes.map((s) => ({ ...s, points: s.points.filter((p) => p[3] <= atMs || p[3] === 0) })),
    objects,
  };
}

/**
 * Apply a batch of board operations. Every op is idempotent:
 *  - page/element upserts are last-writer-wins by `version`, scoped to this lecture;
 *  - page.activate/page.clear are de-duplicated by `opId`.
 */
export async function applyBoardOps(user: AuthUser, lecture: Lecture, ops: BoardOp[]) {
  if (!EDITABLE.includes(lecture.status)) throw new AppError("CONFLICT", "This lecture's board is read-only now.");

  return db.transaction(async (tx) => {
    const pageRows = await tx.select({ id: whiteboardPages.id, deletedAtMs: whiteboardPages.deletedAtMs }).from(whiteboardPages).where(eq(whiteboardPages.sessionId, lecture.id));
    const knownPages = new Set(pageRows.map((p) => p.id));
    let livePages = pageRows.filter((p) => p.deletedAtMs == null).length;
    let applied = 0;

    for (const op of ops) {
      switch (op.op) {
        case "page.upsert": {
          const p = op.page;
          if (!knownPages.has(p.id) && p.deletedAtMs == null) {
            if (livePages >= env().MAX_BOARD_PAGES) throw new AppError("VALIDATION", `A lecture can have up to ${env().MAX_BOARD_PAGES} board pages.`);
            livePages++;
          }
          if (!knownPages.has(p.id)) {
            const [clash] = await tx.select({ s: whiteboardPages.sessionId }).from(whiteboardPages).where(eq(whiteboardPages.id, p.id));
            if (clash) throw new AppError("FORBIDDEN", "Page belongs to another lecture.");
          }
          await tx
            .insert(whiteboardPages)
            .values({
              id: p.id,
              sessionId: lecture.id,
              position: p.position,
              title: p.title ?? null,
              background: p.background,
              backgroundAssetId: p.backgroundAssetId ?? null,
              sourceSlideId: p.sourceSlideId ?? null,
              createdAtMs: p.createdAtMs,
              deletedAtMs: p.deletedAtMs ?? null,
            })
            .onConflictDoUpdate({
              target: whiteboardPages.id,
              set: {
                position: p.position,
                title: p.title ?? null,
                background: p.background,
                backgroundAssetId: p.backgroundAssetId ?? null,
                deletedAtMs: p.deletedAtMs ?? null,
              },
              setWhere: eq(whiteboardPages.sessionId, lecture.id),
            });
          if (!knownPages.has(p.id)) {
            knownPages.add(p.id);
            await tx
              .insert(lectureTimelineEvents)
              .values({ sessionId: lecture.id, type: "page_created", atMs: p.createdAtMs, pageId: p.id, clientEventId: op.opId, createdById: user.id })
              .onConflictDoNothing();
          }
          applied++;
          break;
        }
        case "page.activate": {
          if (!knownPages.has(op.pageId)) throw new AppError("VALIDATION", "Unknown page");
          await tx.update(lectureSessions).set({ activePageId: op.pageId }).where(eq(lectureSessions.id, lecture.id));
          await tx
            .insert(lectureTimelineEvents)
            .values({ sessionId: lecture.id, type: "page_switched", atMs: op.atMs, pageId: op.pageId, clientEventId: op.opId, createdById: user.id })
            .onConflictDoNothing();
          applied++;
          break;
        }
        case "page.clear": {
          if (!knownPages.has(op.pageId)) throw new AppError("VALIDATION", "Unknown page");
          const inserted = await tx
            .insert(lectureTimelineEvents)
            .values({ sessionId: lecture.id, type: "page_cleared", atMs: op.atMs, pageId: op.pageId, clientEventId: op.opId, createdById: user.id })
            .onConflictDoNothing()
            .returning({ id: lectureTimelineEvents.id });
          if (inserted.length) {
            await tx
              .update(whiteboardStrokes)
              .set({ deletedAtMs: op.atMs, version: sql`${whiteboardStrokes.version} + 1` })
              .where(and(eq(whiteboardStrokes.pageId, op.pageId), isNull(whiteboardStrokes.deletedAtMs), lte(whiteboardStrokes.startedAtMs, op.atMs)));
            await tx
              .update(whiteboardObjects)
              .set({ deletedAtMs: op.atMs, version: sql`${whiteboardObjects.version} + 1` })
              .where(and(eq(whiteboardObjects.pageId, op.pageId), isNull(whiteboardObjects.deletedAtMs), lte(whiteboardObjects.createdAtMs, op.atMs)));
          }
          applied++;
          break;
        }
        case "stroke.upsert": {
          const s = op.stroke;
          if (!knownPages.has(s.pageId)) throw new AppError("VALIDATION", "Stroke references an unknown page");
          const res = await tx
            .insert(whiteboardStrokes)
            .values({ ...s, sessionId: lecture.id, inputType: s.inputType ?? null })
            .onConflictDoUpdate({
              target: whiteboardStrokes.id,
              set: {
                color: s.color,
                width: s.width,
                opacity: s.opacity,
                points: s.points,
                endedAtMs: s.endedAtMs,
                deletedAtMs: s.deletedAtMs,
                version: s.version,
                pageId: s.pageId,
              },
              setWhere: and(eq(whiteboardStrokes.sessionId, lecture.id), lte(whiteboardStrokes.version, s.version)),
            })
            .returning({ id: whiteboardStrokes.id });
          if (res.length) applied++;
          break;
        }
        case "object.upsert": {
          const o = op.object;
          if (!knownPages.has(o.pageId)) throw new AppError("VALIDATION", "Object references an unknown page");
          const res = await tx
            .insert(whiteboardObjects)
            .values({ ...o, sessionId: lecture.id, text: o.text ?? null, assetId: o.assetId ?? null })
            .onConflictDoUpdate({
              target: whiteboardObjects.id,
              set: {
                geometry: o.geometry,
                style: o.style,
                text: o.text ?? null,
                modifiedAtMs: o.modifiedAtMs,
                deletedAtMs: o.deletedAtMs,
                version: o.version,
                pageId: o.pageId,
              },
              setWhere: and(eq(whiteboardObjects.sessionId, lecture.id), lte(whiteboardObjects.version, o.version)),
            })
            .returning({ id: whiteboardObjects.id });
          if (res.length) applied++;
          break;
        }
      }
    }
    return { applied, received: ops.length };
  });
}

/** Store a rendered page image (periodic snapshot for previews, OCR and export). */
export async function saveSnapshot(
  user: AuthUser,
  lecture: Lecture,
  input: { pageId: string; atMs: number; width: number; height: number; elementCount: number; reason: string; png: Buffer },
) {
  if (input.png.byteLength > env().MAX_SNAPSHOT_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Snapshot is too large.");
  if (sniff(input.png) !== "png") throw new AppError("VALIDATION", "Snapshots must be PNG images.");
  const [page] = await db
    .select({ id: whiteboardPages.id })
    .from(whiteboardPages)
    .where(and(eq(whiteboardPages.id, input.pageId), eq(whiteboardPages.sessionId, lecture.id)));
  if (!page) throw new AppError("NOT_FOUND", "Page not found");

  const asset = await storeFile({
    institutionId: user.institutionId,
    lectureSessionId: lecture.id,
    kind: "board_snapshot",
    body: input.png,
    contentType: "image/png",
    uploadedById: user.id,
    extension: "png",
  });
  const [row] = await db
    .insert(whiteboardSnapshots)
    .values({
      pageId: input.pageId,
      sessionId: lecture.id,
      atMs: input.atMs,
      fileAssetId: asset.id,
      width: input.width,
      height: input.height,
      elementCount: input.elementCount,
      reason: input.reason.slice(0, 40),
    })
    .returning();
  return row;
}

/** Upload an image to use as a page background (e.g. a rendered PDF slide). */
export async function saveBackgroundImage(user: AuthUser, lecture: Lecture, body: Buffer) {
  const kind = sniff(body);
  if (kind !== "png" && kind !== "jpeg") throw new AppError("VALIDATION", "Background must be a PNG or JPEG image.");
  if (body.byteLength > env().MAX_SNAPSHOT_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Image is too large.");
  return storeFile({
    institutionId: user.institutionId,
    lectureSessionId: lecture.id,
    kind: "board_background",
    body,
    contentType: kind === "png" ? "image/png" : "image/jpeg",
    uploadedById: user.id,
    extension: kind === "png" ? "png" : "jpg",
  });
}

export async function latestSnapshots(lectureId: string) {
  return db
    .selectDistinctOn([whiteboardSnapshots.pageId], {
      id: whiteboardSnapshots.id,
      pageId: whiteboardSnapshots.pageId,
      fileAssetId: whiteboardSnapshots.fileAssetId,
      atMs: whiteboardSnapshots.atMs,
    })
    .from(whiteboardSnapshots)
    .where(eq(whiteboardSnapshots.sessionId, lectureId))
    .orderBy(whiteboardSnapshots.pageId, sql`${whiteboardSnapshots.atMs} desc`);
}
