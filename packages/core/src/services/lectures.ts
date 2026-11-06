import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@lecturelens/db";
import {
  courseFaculty,
  courseOfferings,
  courses,
  courseUnits,
  lectureAudioChunks,
  lectureBookmarks,
  lectureSessions,
  lectureSlideDecks,
  lectureTimelineEvents,
  processingJobs,
  semesters,
  studentQuestions,
  transcriptSegments,
  whiteboardPages,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import type { createLectureSchema, transitionSchema, updateLectureMetaSchema } from "../validation/lecture";
import { audit } from "../audit";
import { assertOfferingStaff, can } from "../authz";
import { AppError } from "../errors";
import { applyTransition, canTransition, sessionMsAt, type Transition } from "./session-clock";

export type Lecture = typeof lectureSessions.$inferSelect;

type CreateLectureInput = Omit<z.infer<typeof createLectureSchema>, "unitId" | "subjectId" | "scheduledAt" | "language"> &
  Partial<Pick<z.infer<typeof createLectureSchema>, "unitId" | "subjectId" | "scheduledAt" | "language">>;

export async function createLecture(user: AuthUser, input: CreateLectureInput) {
  if (!can(user, "lectures.capture")) throw new AppError("FORBIDDEN", "Your role cannot capture lectures.");
  await assertOfferingStaff(user, input.offeringId);
  const [off] = await db.select({ status: courseOfferings.status }).from(courseOfferings).where(eq(courseOfferings.id, input.offeringId));
  if (off?.status === "archived") throw new AppError("CONFLICT", "This course section is archived. Ask an administrator to reactivate it.");

  if (input.unitId) {
    const [unit] = await db
      .select({ id: courseUnits.id })
      .from(courseUnits)
      .innerJoin(courseOfferings, eq(courseOfferings.courseId, courseUnits.courseId))
      .where(and(eq(courseUnits.id, input.unitId), eq(courseOfferings.id, input.offeringId)));
    if (!unit) throw new AppError("VALIDATION", "That unit does not belong to this course.");
  }

  return db.transaction(async (tx) => {
    const [lecture] = await tx
      .insert(lectureSessions)
      .values({
        offeringId: input.offeringId,
        unitId: input.unitId ?? null,
        subjectId: input.subjectId ?? null,
        facultyId: user.id,
        title: input.title,
        topic: input.topic || null,
        objectives: input.objectives,
        language: input.language ?? "en",
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      })
      .returning();
    const pageId = randomUUID();
    await tx.insert(whiteboardPages).values({ id: pageId, sessionId: lecture.id, position: 0, title: "Page 1" });
    await tx.update(lectureSessions).set({ activePageId: pageId }).where(eq(lectureSessions.id, lecture.id));
    await audit(
      { institutionId: user.institutionId, actorId: user.id, action: "lecture.create", entityType: "lecture", entityId: lecture.id },
      tx,
    );
    return lecture;
  });
}

export async function updateLectureMeta(user: AuthUser, lecture: Lecture, input: z.infer<typeof updateLectureMetaSchema>) {
  if (input.unitId) {
    const [unit] = await db
      .select({ id: courseUnits.id })
      .from(courseUnits)
      .innerJoin(courseOfferings, eq(courseOfferings.courseId, courseUnits.courseId))
      .where(and(eq(courseUnits.id, input.unitId), eq(courseOfferings.id, lecture.offeringId)));
    if (!unit) throw new AppError("VALIDATION", "That unit does not belong to this course.");
  }
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before changing its details.");
  const [row] = await db
    .update(lectureSessions)
    .set({
      ...(input.title !== undefined && { title: input.title }),
      ...(input.topic !== undefined && { topic: input.topic }),
      ...(input.unitId !== undefined && { unitId: input.unitId }),
      ...(input.objectives !== undefined && { objectives: input.objectives }),
      ...(input.language !== undefined && { language: input.language }),
    })
    .where(eq(lectureSessions.id, lecture.id))
    .returning();
  return row;
}

export function lectureClock(lecture: Lecture, now = new Date()) {
  return {
    status: lecture.status,
    sessionMs: sessionMsAt(lecture, now),
    serverTime: now.toISOString(),
    startedAt: lecture.startedAt?.toISOString() ?? null,
    endedAt: lecture.endedAt?.toISOString() ?? null,
    consentConfirmedAt: lecture.consentConfirmedAt?.toISOString() ?? null,
    maxSessionMs: env().MAX_LECTURE_MINUTES * 60_000,
  };
}

const EVENT_FOR: Record<Transition, "session_started" | "session_paused" | "session_resumed" | "session_ended"> = {
  start: "session_started",
  pause: "session_paused",
  resume: "session_resumed",
  end: "session_ended",
};

/**
 * Start / pause / resume / end. Idempotent per `clientEventId`: replaying a transition the server
 * already applied (e.g. after a dropped response) returns the current state instead of erroring.
 */
export async function transitionLecture(user: AuthUser, lectureId: string, input: z.infer<typeof transitionSchema>) {
  const updated = await applyTransitionTx(user, lectureId, input);
  if (input.action === "end" && updated.status === "ended") {
    // Notes and quiz are generated automatically; the pipeline waits for late audio uploads.
    const { startProcessing } = await import("./processing");
    await startProcessing(user, lectureId).catch(() => {});
  }
  return updated;
}

async function applyTransitionTx(user: AuthUser, lectureId: string, input: z.infer<typeof transitionSchema>) {
  return db.transaction(async (tx) => {
    const [lecture] = await tx.select().from(lectureSessions).where(eq(lectureSessions.id, lectureId)).for("update");
    if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");

    const [dup] = await tx
      .select({ id: lectureTimelineEvents.id })
      .from(lectureTimelineEvents)
      .where(and(eq(lectureTimelineEvents.sessionId, lectureId), eq(lectureTimelineEvents.clientEventId, input.clientEventId)));
    if (dup) return lecture;

    if (!canTransition(lecture.status, input.action)) {
      throw new AppError("CONFLICT", `This lecture is ${lecture.status}; it cannot be ${input.action === "end" ? "ended" : input.action + "d"} now.`);
    }
    if (input.action === "start" && !input.consentConfirmed && !lecture.consentConfirmedAt) {
      throw new AppError("VALIDATION", "Confirm that classroom recording notice and consent procedures have been followed.");
    }

    const now = new Date();
    const next = applyTransition(lecture, input.action, now);
    const [updated] = await tx
      .update(lectureSessions)
      .set({
        status: next.status,
        activeMs: next.activeMs,
        lastResumedAt: next.lastResumedAt,
        ...(input.action === "start" && {
          startedAt: lecture.startedAt ?? now,
          consentConfirmedAt: lecture.consentConfirmedAt ?? now,
          consentConfirmedById: lecture.consentConfirmedById ?? user.id,
        }),
        ...(input.action === "end" && { endedAt: now }),
      })
      .where(eq(lectureSessions.id, lectureId))
      .returning();

    await tx.insert(lectureTimelineEvents).values({
      sessionId: lectureId,
      type: EVENT_FOR[input.action],
      atMs: next.atMs,
      clientEventId: input.clientEventId,
      createdById: user.id,
    });
    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: `lecture.${input.action}`,
        entityType: "lecture",
        entityId: lectureId,
        metadata: input.action === "start" ? { consentConfirmed: true } : undefined,
      },
      tx,
    );
    return updated;
  });
}

/* ------------------------------- Read models ------------------------------- */

export type LectureListFilters = {
  offeringId?: string;
  status?: string;
  semesterId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
};

/** Lectures visible to a faculty member / TA (their own + offerings they teach). */
export async function listLecturesForStaff(user: AuthUser, f: LectureListFilters = {}) {
  const pageSize = Math.min(f.pageSize ?? 20, 100);
  const page = Math.max(1, f.page ?? 1);
  const staffOfferings = db
    .select({ id: courseFaculty.offeringId })
    .from(courseFaculty)
    .where(eq(courseFaculty.userId, user.id));

  const where = and(
    isNull(lectureSessions.deletedAt),
    eq(courses.institutionId, user.institutionId),
    can(user, "courses.manage")
      ? undefined
      : sql`(${lectureSessions.facultyId} = ${user.id} OR ${lectureSessions.offeringId} IN ${staffOfferings})`,
    f.offeringId ? eq(lectureSessions.offeringId, f.offeringId) : undefined,
    f.semesterId ? eq(courseOfferings.semesterId, f.semesterId) : undefined,
    f.status ? eq(lectureSessions.status, f.status as Lecture["status"]) : undefined,
    f.q ? sql`(${lectureSessions.title} ILIKE ${"%" + f.q + "%"} OR ${lectureSessions.topic} ILIKE ${"%" + f.q + "%"})` : undefined,
  );

  const base = db
    .select({
      id: lectureSessions.id,
      title: lectureSessions.title,
      topic: lectureSessions.topic,
      unitId: lectureSessions.unitId,
      facultyId: lectureSessions.facultyId,
      language: lectureSessions.language,
      objectives: lectureSessions.objectives,
      status: lectureSessions.status,
      activeMs: lectureSessions.activeMs,
      startedAt: lectureSessions.startedAt,
      scheduledAt: lectureSessions.scheduledAt,
      createdAt: lectureSessions.createdAt,
      offeringId: courseOfferings.id,
      section: courseOfferings.section,
      courseCode: courses.code,
      courseTitle: courses.title,
      semesterName: semesters.name,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .where(where);

  const [rows, [{ total }]] = await Promise.all([
    base
      .orderBy(desc(sql`coalesce(${lectureSessions.startedAt}, ${lectureSessions.scheduledAt}, ${lectureSessions.createdAt})`))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(lectureSessions)
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(where),
  ]);
  return { rows, total, page, pageSize };
}

/** Capture summary for the lecture overview page. */
export async function lectureCaptureSummary(lectureId: string) {
  const [chunks, [segments], [bookmarks], pages, decks] = await Promise.all([
    db
      .select({ status: lectureAudioChunks.status, n: count(), bytes: sql<number>`coalesce(sum(${lectureAudioChunks.sizeBytes}),0)::int` })
      .from(lectureAudioChunks)
      .where(eq(lectureAudioChunks.sessionId, lectureId))
      .groupBy(lectureAudioChunks.status),
    db
      .select({
        total: count(),
        corrected: sql<number>`count(*) filter (where ${transcriptSegments.correctedText} is not null)::int`,
        fallback: sql<number>`count(*) filter (where ${transcriptSegments.source} = 'browser_fallback')::int`,
      })
      .from(transcriptSegments)
      .where(eq(transcriptSegments.sessionId, lectureId)),
    db.select({ n: count() }).from(lectureBookmarks).where(eq(lectureBookmarks.sessionId, lectureId)),
    db
      .select({ id: whiteboardPages.id, position: whiteboardPages.position, title: whiteboardPages.title })
      .from(whiteboardPages)
      .where(and(eq(whiteboardPages.sessionId, lectureId), isNull(whiteboardPages.deletedAtMs)))
      .orderBy(asc(whiteboardPages.position)),
    db
      .select({ id: lectureSlideDecks.id, title: lectureSlideDecks.title, kind: lectureSlideDecks.kind, slideCount: lectureSlideDecks.slideCount, status: lectureSlideDecks.status })
      .from(lectureSlideDecks)
      .where(eq(lectureSlideDecks.sessionId, lectureId)),
  ]);
  const chunkBy = Object.fromEntries(chunks.map((c) => [c.status, c.n])) as Record<string, number>;
  return {
    audio: {
      total: chunks.reduce((a, c) => a + c.n, 0),
      bytes: chunks.reduce((a, c) => a + c.bytes, 0),
      transcribed: chunkBy.transcribed ?? 0,
      pending: (chunkBy.received ?? 0) + (chunkBy.transcribing ?? 0),
      failed: chunkBy.failed ?? 0,
    },
    transcript: segments,
    bookmarks: bookmarks.n,
    pages,
    decks,
  };
}

export async function dashboardCountsForStaff(user: AuthUser) {
  const offeringIds = (
    await db.select({ id: courseFaculty.offeringId }).from(courseFaculty).where(eq(courseFaculty.userId, user.id))
  ).map((r) => r.id);
  const scope = offeringIds.length
    ? sql`(${lectureSessions.facultyId} = ${user.id} OR ${inArray(lectureSessions.offeringId, offeringIds)})`
    : eq(lectureSessions.facultyId, user.id);
  const [row] = await db
    .select({
      total: count(),
      live: sql<number>`count(*) filter (where ${lectureSessions.status} in ('live','paused'))::int`,
      ended: sql<number>`count(*) filter (where ${lectureSessions.status} = 'ended')::int`,
      drafts: sql<number>`count(*) filter (where ${lectureSessions.status} = 'ready')::int`,
      published: sql<number>`count(*) filter (where ${lectureSessions.status} = 'published')::int`,
      minutes: sql<number>`coalesce(sum(${lectureSessions.activeMs}),0)::bigint / 60000`,
    })
    .from(lectureSessions)
    .where(and(isNull(lectureSessions.deletedAt), scope));
  return { ...row, minutes: Number(row.minutes), offerings: offeringIds.length };
}

/** Things a faculty member should act on: drafts to review, failed processing, unanswered questions. */
export async function facultyAttention(user: AuthUser) {
  const mine = sql`${lectureSessions.facultyId} = ${user.id} and ${lectureSessions.deletedAt} is null`;
  const [ready, failed, questions, running] = await Promise.all([
    db.select({ id: lectureSessions.id, title: lectureSessions.title, updatedAt: lectureSessions.updatedAt }).from(lectureSessions).where(and(mine, eq(lectureSessions.status, "ready"))).orderBy(desc(lectureSessions.updatedAt)).limit(5),
    db
      .select({ id: lectureSessions.id, title: lectureSessions.title, error: processingJobs.error })
      .from(processingJobs)
      .innerJoin(lectureSessions, eq(lectureSessions.id, processingJobs.sessionId))
      .where(and(mine, eq(processingJobs.status, "failed"), sql`${processingJobs.createdAt} = (select max(created_at) from processing_jobs pj where pj.session_id = ${lectureSessions.id})`))
      .limit(5),
    db
      .select({ lectureId: studentQuestions.sessionId, title: lectureSessions.title, n: count() })
      .from(studentQuestions)
      .innerJoin(lectureSessions, eq(lectureSessions.id, studentQuestions.sessionId))
      .where(and(mine, sql`${studentQuestions.sentToTeacherAt} is not null and ${studentQuestions.teacherReply} is null`))
      .groupBy(studentQuestions.sessionId, lectureSessions.title)
      .limit(5),
    db.select({ id: lectureSessions.id, title: lectureSessions.title }).from(lectureSessions).where(and(mine, eq(lectureSessions.status, "processing"))).limit(5),
  ]);
  return { ready, failed, questions, running };
}
