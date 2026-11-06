import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  courseOfferings,
  courses,
  courseUnits,
  lectureBookmarks,
  lectureSessions,
  lectureSlideDecks,
  lectureSlides,
  lectureTimelineEvents,
  transcriptAnnotations,
  transcriptSegments,
  whiteboardExtractions,
  whiteboardObjects,
  whiteboardPages,
} from "@lecturelens/db/schema";
import type { LectureSources } from "@lecturelens/ai/generation";

/** Collect everything captured in a lecture into one bundle for generation. */
export async function loadLectureSources(lectureId: string): Promise<LectureSources> {
  const [lec] = await db
    .select({ l: lectureSessions, code: courses.code, ctitle: courses.title, unit: courseUnits.title })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .leftJoin(courseUnits, eq(courseUnits.id, lectureSessions.unitId))
    .where(eq(lectureSessions.id, lectureId));
  if (!lec) throw new Error("Lecture not found");

  const [segs, anns, decks, events, pages, bookmarks] = await Promise.all([
    db.select().from(transcriptSegments).where(eq(transcriptSegments.sessionId, lectureId)).orderBy(asc(transcriptSegments.startMs), asc(transcriptSegments.chunkIndex)),
    db.select({ segmentId: transcriptAnnotations.segmentId, kind: transcriptAnnotations.kind }).from(transcriptAnnotations).where(eq(transcriptAnnotations.sessionId, lectureId)),
    db.select().from(lectureSlideDecks).where(and(eq(lectureSlideDecks.sessionId, lectureId), eq(lectureSlideDecks.status, "ready"))).orderBy(asc(lectureSlideDecks.createdAt)),
    db.select().from(lectureTimelineEvents).where(and(eq(lectureTimelineEvents.sessionId, lectureId), inArray(lectureTimelineEvents.type, ["slide_changed", "page_switched", "page_created"]))).orderBy(asc(lectureTimelineEvents.atMs)),
    db.select().from(whiteboardPages).where(and(eq(whiteboardPages.sessionId, lectureId), isNull(whiteboardPages.deletedAtMs))).orderBy(asc(whiteboardPages.position)),
    db.select().from(lectureBookmarks).where(eq(lectureBookmarks.sessionId, lectureId)).orderBy(asc(lectureBookmarks.atMs)),
  ]);
  const slides = decks.length
    ? await db.select().from(lectureSlides).where(inArray(lectureSlides.deckId, decks.map((d) => d.id))).orderBy(asc(lectureSlides.index))
    : [];
  const pageIds = pages.map((p) => p.id);
  const [texts, extractions] = pageIds.length
    ? await Promise.all([
        db.select({ pageId: whiteboardObjects.pageId, text: whiteboardObjects.text }).from(whiteboardObjects).where(and(inArray(whiteboardObjects.pageId, pageIds), eq(whiteboardObjects.type, "text"), isNull(whiteboardObjects.deletedAtMs), sql`${whiteboardObjects.text} is not null`)),
        db.select().from(whiteboardExtractions).where(inArray(whiteboardExtractions.pageId, pageIds)),
      ])
    : [[], []];

  const tagsBySeg = new Map<string, string[]>();
  for (const a of anns) tagsBySeg.set(a.segmentId, [...(tagsBySeg.get(a.segmentId) ?? []), a.kind]);
  const deckTitle = new Map(decks.map((d) => [d.id, d.title]));

  return {
    lectureId,
    title: lec.l.title,
    topic: lec.l.topic,
    courseCode: lec.code,
    courseTitle: lec.ctitle,
    unit: lec.unit,
    language: lec.l.language,
    durationMs: lec.l.activeMs,
    objectives: lec.l.objectives,
    segments: segs.map((s) => ({
      id: s.id,
      startMs: s.startMs,
      endMs: s.endMs,
      text: s.correctedText ?? s.rawText,
      tags: (tagsBySeg.get(s.id) ?? []).filter((t) => t !== "comment"),
      source: s.provider ?? s.source,
    })).filter((s) => s.source !== "mock"),
    slides: slides.map((s) => ({
      id: s.id,
      index: s.index,
      deckTitle: deckTitle.get(s.deckId) ?? "",
      title: s.title,
      body: s.bodyText,
      notes: s.speakerNotes,
      shownAtMs: events.filter((e) => e.type === "slide_changed" && e.slideId === s.id).map((e) => e.atMs),
    })),
    boardPages: pages.map((p) => ({
      id: p.id,
      position: p.position,
      title: p.title,
      texts: texts.filter((t) => t.pageId === p.id).map((t) => t.text!).filter(Boolean),
      extractions: extractions.filter((e) => e.pageId === p.id && e.provider !== "board-text").map((e) => ({ kind: e.kind, content: e.correctedContent ?? e.content, needsReview: e.needsReview && !e.correctedContent })),
      slideIndex: p.sourceSlideId ? (slides.find((s) => s.id === p.sourceSlideId)?.index ?? null) : null,
      firstActiveMs: events.find((e) => e.pageId === p.id)?.atMs ?? p.createdAtMs,
    })),
    bookmarks: bookmarks.map((b) => ({ atMs: b.atMs, label: b.label, note: b.note })),
  };
}
