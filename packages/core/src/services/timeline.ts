import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { lectureBookmarks, lectureSlides, lectureTimelineEvents, transcriptAnnotations, transcriptSegments } from "@lecturelens/db/schema";

/**
 * Unified lecture timeline: session events, board page events, slide changes, bookmarks and
 * annotated transcript moments â€“ all on the shared session clock.
 */
export async function getTimeline(lectureId: string) {
  const [events, bookmarks, annotated] = await Promise.all([
    db
      .select({
        id: lectureTimelineEvents.id,
        type: lectureTimelineEvents.type,
        atMs: lectureTimelineEvents.atMs,
        pageId: lectureTimelineEvents.pageId,
        slideId: lectureTimelineEvents.slideId,
        payload: lectureTimelineEvents.payload,
        slideTitle: lectureSlides.title,
        slideIndex: lectureSlides.index,
      })
      .from(lectureTimelineEvents)
      .leftJoin(lectureSlides, eq(lectureSlides.id, lectureTimelineEvents.slideId))
      .where(eq(lectureTimelineEvents.sessionId, lectureId))
      .orderBy(asc(lectureTimelineEvents.atMs)),
    db.select().from(lectureBookmarks).where(eq(lectureBookmarks.sessionId, lectureId)).orderBy(asc(lectureBookmarks.atMs)),
    db
      .select({
        id: transcriptAnnotations.id,
        kind: transcriptAnnotations.kind,
        comment: transcriptAnnotations.comment,
        atMs: transcriptSegments.startMs,
        text: sql<string>`coalesce(${transcriptSegments.correctedText}, ${transcriptSegments.rawText})`,
      })
      .from(transcriptAnnotations)
      .innerJoin(transcriptSegments, eq(transcriptSegments.id, transcriptAnnotations.segmentId))
      .where(and(eq(transcriptAnnotations.sessionId, lectureId), inArray(transcriptAnnotations.kind, ["important", "definition", "example", "exam"])))
      .orderBy(asc(transcriptSegments.startMs)),
  ]);

  type Item = { id: string; atMs: number; kind: string; label: string; detail?: string | null; pageId?: string | null; slideId?: string | null };
  const items: Item[] = [
    ...events.map((e) => ({
      id: e.id,
      atMs: e.atMs,
      kind: e.type,
      label: describe(e.type, e.slideIndex, e.slideTitle),
      pageId: e.pageId,
      slideId: e.slideId,
    })),
    ...bookmarks.map((b) => ({ id: b.id, atMs: b.atMs, kind: "bookmark", label: b.label, detail: b.note })),
    ...annotated.map((a) => ({ id: a.id, atMs: a.atMs, kind: `annotation:${a.kind}`, label: a.text.slice(0, 120), detail: a.comment })),
  ];
  return items.sort((a, b) => a.atMs - b.atMs);
}

function describe(type: string, slideIndex: number | null, slideTitle: string | null) {
  switch (type) {
    case "session_started": return "Lecture started";
    case "session_paused": return "Paused";
    case "session_resumed": return "Resumed";
    case "session_ended": return "Lecture ended";
    case "capture_interrupted": return "Capture interrupted";
    case "page_created": return "New board page";
    case "page_switched": return "Switched board page";
    case "page_cleared": return "Board page cleared";
    case "slide_changed": return `Slide ${(slideIndex ?? 0) + 1}${slideTitle ? ` Â· ${slideTitle}` : ""}`;
    case "deck_uploaded": return "Slide deck added";
    default: return type;
  }
}

export type TimelineItem = Awaited<ReturnType<typeof getTimeline>>[number];
