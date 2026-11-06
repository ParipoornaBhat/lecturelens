import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  courseEnrollments,
  courseOfferings,
  courses,
  fileAssets,
  flashcards,
  glossaryTerms,
  institutions,
  lectureNotes,
  lectureSessions,
  lectureSlideDecks,
  lectureSlides,
  lectureViews,
  noteSections,
  notifications,
  quizAttempts,
  quizOptions,
  quizQuestions,
  quizResponses,
  quizSets,
  studentQuestions,
  userBookmarks,
  userProfiles,
  users,
  whiteboardPages,
  whiteboardSnapshots,
  transcriptSegments,
} from "@lecturelens/db/schema";
import { generators } from "@lecturelens/ai/generation";
import { brand } from "../brand";
import { env } from "../env";
import { formatClock } from "../format";
import { AppError } from "../errors";
import type { StudentAccess } from "./delivery";
import { emailLayout, escapeHtml, queueEmail } from "./mail";
import { loadLectureSources } from "./sources";

/** Lecture must be published and the student still enrolled in its offering. */
async function assertAccess(a: StudentAccess) {
  const [row] = await db
    .select({ l: lectureSessions, institutionId: courses.institutionId })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(eq(lectureSessions.id, a.lectureId), isNull(lectureSessions.deletedAt)));
  if (!row || row.l.status !== "published") throw new AppError("NOT_FOUND", "This lecture isn't available.");
  const [enr] = await db
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(and(eq(courseEnrollments.offeringId, row.l.offeringId), eq(courseEnrollments.userId, a.studentId), eq(courseEnrollments.status, "active")));
  if (!enr) throw new AppError("NOT_FOUND", "This lecture isn't available.");
  return row;
}

async function publishedQuiz(lectureId: string) {
  const [q] = await db.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), eq(quizSets.status, "published"))).orderBy(desc(quizSets.createdAt)).limit(1);
  return q ?? null;
}

export async function recordView(a: StudentAccess) {
  await db.insert(lectureViews).values({ sessionId: a.lectureId, studentId: a.studentId, via: a.via });
}

/* --------------------------------- Lecture view --------------------------------- */

export async function getStudentLecture(a: StudentAccess) {
  const { l } = await assertAccess(a);
  return buildLectureView(l, a.studentId, false);
}

/** Faculty preview of the student page (works before publishing; shows draft notes). */
export async function previewLecture(lectureId: string) {
  const [l] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  if (!l) throw new AppError("NOT_FOUND", "Lecture not found");
  return buildLectureView(l, null, true);
}

async function buildLectureView(l: typeof lectureSessions.$inferSelect, studentId: string | null, preview: boolean) {
  const a = { studentId: studentId ?? "00000000-0000-0000-0000-000000000000" };
  const [[meta], [student], note, decks, pages, quiz, asked] = await Promise.all([
    db
      .select({ code: courses.code, ctitle: courses.title, section: courseOfferings.section, institution: institutions.name, faculty: userProfiles.displayName })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(institutions, eq(institutions.id, courses.institutionId))
      .leftJoin(userProfiles, eq(userProfiles.userId, l.facultyId))
      .where(eq(courseOfferings.id, l.offeringId)),
    db.select({ name: userProfiles.displayName }).from(userProfiles).where(eq(userProfiles.userId, a.studentId)),
    db.select().from(lectureNotes).where(and(eq(lectureNotes.sessionId, l.id), preview ? eq(lectureNotes.style, "detailed") : eq(lectureNotes.status, "published"))).then((r) => r[0]),
    db.select().from(lectureSlideDecks).where(and(eq(lectureSlideDecks.sessionId, l.id), eq(lectureSlideDecks.status, "ready"))).orderBy(asc(lectureSlideDecks.createdAt)),
    db.select().from(whiteboardPages).where(and(eq(whiteboardPages.sessionId, l.id), isNull(whiteboardPages.deletedAtMs))).orderBy(asc(whiteboardPages.position)),
    preview ? db.select().from(quizSets).where(and(eq(quizSets.sessionId, l.id), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1).then((r) => r[0] ?? null) : publishedQuiz(l.id),
    db.select().from(studentQuestions).where(and(eq(studentQuestions.sessionId, l.id), eq(studentQuestions.studentId, a.studentId))).orderBy(asc(studentQuestions.createdAt)),
  ]);
  const sections = note ? await db.select().from(noteSections).where(eq(noteSections.noteId, note.id)).orderBy(asc(noteSections.position)) : [];
  const aidStatus = preview ? undefined : ("published" as const);
  const [cards, terms, segments] = await Promise.all([
    db.select().from(flashcards).where(and(eq(flashcards.sessionId, l.id), aidStatus ? eq(flashcards.status, aidStatus) : undefined)).orderBy(asc(flashcards.position)),
    db.select().from(glossaryTerms).where(and(eq(glossaryTerms.sessionId, l.id), aidStatus ? eq(glossaryTerms.status, aidStatus) : undefined)).orderBy(asc(glossaryTerms.term)),
    db
      .select({
        id: transcriptSegments.id,
        startMs: transcriptSegments.startMs,
        endMs: transcriptSegments.endMs,
        text: sql<string>`coalesce(${transcriptSegments.correctedText}, ${transcriptSegments.rawText})`,
      })
      .from(transcriptSegments)
      .where(eq(transcriptSegments.sessionId, l.id))
      .orderBy(asc(transcriptSegments.startMs)),
  ]);
  const slides = decks.length ? await db.select().from(lectureSlides).where(inArray(lectureSlides.deckId, decks.map((d) => d.id))).orderBy(asc(lectureSlides.index)) : [];
  const snaps = pages.length
    ? await db
        .selectDistinctOn([whiteboardSnapshots.pageId], { pageId: whiteboardSnapshots.pageId, assetId: whiteboardSnapshots.fileAssetId })
        .from(whiteboardSnapshots)
        .where(inArray(whiteboardSnapshots.pageId, pages.map((p) => p.id)))
        .orderBy(whiteboardSnapshots.pageId, sql`${whiteboardSnapshots.atMs} desc`)
    : [];
  let quizInfo = null;
  if (quiz) {
    const [[{ n }], attempts] = await Promise.all([
      db.select({ n: count() }).from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)),
      db.select().from(quizAttempts).where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, a.studentId), ne(quizAttempts.status, "in_progress"))).orderBy(asc(quizAttempts.attemptNo)),
    ]);
    quizInfo = {
      id: quiz.id,
      title: quiz.title,
      questionCount: n,
      required: quiz.isRequired,
      attemptsAllowed: quiz.attemptsAllowed,
      timeLimitSec: quiz.timeLimitSec,
      attempts: attempts.map((t) => ({ no: t.attemptNo, score: t.score, maxScore: t.maxScore, submittedAt: t.submittedAt?.toISOString() ?? null })),
    };
  }
  const [savedRow] = studentId
    ? await db.select({ id: userBookmarks.id }).from(userBookmarks).where(and(eq(userBookmarks.userId, studentId), eq(userBookmarks.entityType, "lecture"), eq(userBookmarks.entityId, l.id)))
    : [];
  return {
    preview,
    saved: !!savedRow,
    lecture: {
      id: l.id,
      title: l.title,
      topic: l.topic,
      date: (l.startedAt ?? l.createdAt).toISOString(),
      durationMs: l.activeMs,
      objectives: l.objectives,
      courseCode: meta.code,
      courseTitle: meta.ctitle,
      section: meta.section,
      faculty: meta.faculty,
      institution: meta.institution,
      brand: brand.name,
    },
    studentName: student?.name ?? null,
    recap: sections.find((s) => s.kind === "recap")?.bodyMarkdown ?? null,
    sections: sections
      .filter((s) => s.kind !== "recap")
      .map((s) => ({ id: s.id, part: s.kind, heading: s.heading, body: s.bodyMarkdown, additional: s.isAdditionalAi, refs: s.sourceRefs })),
    decks: decks.map((d) => ({ id: d.id, title: d.title, kind: d.kind, fileAssetId: d.fileAssetId, slides: slides.filter((s) => s.deckId === d.id).map((s) => ({ index: s.index, title: s.title, body: s.bodyText })) })),
    boardPages: pages.map((p) => ({ id: p.id, position: p.position, title: p.title, snapshotAssetId: snaps.find((s) => s.pageId === p.id)?.assetId ?? null })),
    transcript: segments.map((s) => ({ id: s.id, startMs: Number(s.startMs), endMs: Number(s.endMs), text: s.text })),
    quiz: quizInfo,
    flashcards: cards.map((c) => ({ id: c.id, front: c.front, back: c.back })),
    glossary: terms.map((t) => ({ id: t.id, term: t.term, definition: t.definition })),
    questions: asked.map((q) => ({ id: q.id, question: q.question, answer: q.answer, sentToTeacher: !!q.sentToTeacherAt, teacherReply: q.teacherReply, createdAt: q.createdAt.toISOString() })),
  };
}

export type StudentLectureView = Awaited<ReturnType<typeof getStudentLecture>>;

/** Files a student may load for a lecture they can access. */
export async function studentAsset(a: StudentAccess, assetId: string) {
  await assertAccess(a);
  const [asset] = await db.select().from(fileAssets).where(and(eq(fileAssets.id, assetId), eq(fileAssets.lectureSessionId, a.lectureId), isNull(fileAssets.deletedAt)));
  if (!asset || !["board_snapshot", "board_background", "slide_deck"].includes(asset.kind)) throw new AppError("NOT_FOUND", "File not found");
  return asset;
}

/* ------------------------------------ Quiz ------------------------------------ */

const shuffle = <T,>(arr: T[], seed: number) => {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Questions for taking the quiz – never includes correct answers, rubrics or explanations. */
export async function getQuizForStudent(a: StudentAccess) {
  await assertAccess(a);
  const quiz = await publishedQuiz(a.lectureId);
  if (!quiz) throw new AppError("NOT_FOUND", "No quiz for this lecture.");
  if (quiz.availableFrom && quiz.availableFrom > new Date()) throw new AppError("CONFLICT", "This quiz isn't open yet.");
  const [{ used }] = await db.select({ used: count() }).from(quizAttempts).where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, a.studentId), ne(quizAttempts.status, "in_progress")));
  const qs = await db.select().from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)).orderBy(asc(quizQuestions.position));
  const opts = qs.length ? await db.select({ id: quizOptions.id, questionId: quizOptions.questionId, text: quizOptions.text, position: quizOptions.position }).from(quizOptions).where(inArray(quizOptions.questionId, qs.map((q) => q.id))).orderBy(asc(quizOptions.position)) : [];
  const seed = Date.now() % 100000;
  const ordered = quiz.shuffleQuestions ? shuffle(qs, seed) : qs;
  return {
    quizId: quiz.id,
    title: quiz.title,
    required: quiz.isRequired,
    attemptsAllowed: quiz.attemptsAllowed,
    attemptsUsed: used,
    timeLimitSec: quiz.timeLimitSec,
    closed: !!quiz.availableUntil && quiz.availableUntil < new Date(),
    questions: ordered.map((q) => {
      const o = opts.filter((x) => x.questionId === q.id).map(({ id, text }) => ({ id, text }));
      return { id: q.id, type: q.type, prompt: q.prompt, topic: q.topic, marks: q.marks, options: quiz.shuffleOptions && q.type !== "true_false" ? shuffle(o, seed + q.position) : o };
    }),
  };
}

export type QuizAnswer = { questionId: string; optionId?: string; optionIds?: string[]; text?: string };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();

/** Grade a submission. Pure function over the stored answer key (exported for tests). */
export function gradeQuestion(
  q: { type: string; marks: number; negativeMarks: number; answerSpec: unknown },
  options: { id: string; isCorrect: boolean }[],
  ans: QuizAnswer | undefined,
): { correct: boolean | null; awarded: number } {
  if (!ans) return { correct: false, awarded: 0 };
  const accepted = ((q.answerSpec as { accepted?: string[] } | null)?.accepted ?? []).map(norm).filter(Boolean);
  let correct: boolean;
  switch (q.type) {
    case "mcq_single":
    case "true_false":
      correct = !!options.find((o) => o.id === ans.optionId)?.isCorrect;
      break;
    case "mcq_multi": {
      const want = new Set(options.filter((o) => o.isCorrect).map((o) => o.id));
      const got = new Set(ans.optionIds ?? []);
      correct = want.size === got.size && [...want].every((id) => got.has(id));
      break;
    }
    case "fill_blank": {
      const t = norm(ans.text ?? "");
      correct = !!t && accepted.some((a) => a === t || a === t.replace(/s$/, "") || `${a}s` === t);
      break;
    }
    default: {
      // short answer / scenario: auto-checked against the key points; faculty can override later.
      const t = norm(ans.text ?? "");
      if (!t) return { correct: false, awarded: 0 };
      if (!accepted.length) return { correct: null, awarded: 0 };
      const hits = accepted.filter((a) => t.includes(a)).length;
      correct = hits / accepted.length >= 0.5;
    }
  }
  return { correct, awarded: correct ? q.marks : -Math.abs(q.negativeMarks ?? 0) };
}

export async function submitQuiz(a: StudentAccess, answers: QuizAnswer[]) {
  await assertAccess(a);
  const quiz = await publishedQuiz(a.lectureId);
  if (!quiz) throw new AppError("NOT_FOUND", "No quiz for this lecture.");
  if (quiz.availableUntil && quiz.availableUntil < new Date()) throw new AppError("CONFLICT", "This quiz has closed.");
  const qs = await db.select().from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)).orderBy(asc(quizQuestions.position));
  const opts = qs.length ? await db.select().from(quizOptions).where(inArray(quizOptions.questionId, qs.map((q) => q.id))) : [];
  const byQ = new Map(answers.map((x) => [x.questionId, x]));

  return db.transaction(async (tx) => {
    // Serialise attempts per student to enforce the attempt limit under concurrent submits.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${quiz.id + a.studentId}))`);
    const [{ used }] = await tx.select({ used: count() }).from(quizAttempts).where(and(eq(quizAttempts.quizId, quiz.id), eq(quizAttempts.studentId, a.studentId)));
    if (used >= quiz.attemptsAllowed) throw new AppError("CONFLICT", `You've used all ${quiz.attemptsAllowed} attempts for this quiz.`);

    let score = 0;
    let max = 0;
    const graded = qs.map((q) => {
      const r = gradeQuestion(q, opts.filter((o) => o.questionId === q.id), byQ.get(q.id));
      score += r.awarded;
      max += q.marks;
      return { q, ...r };
    });
    score = Math.max(0, score);
    const now = new Date();
    const [attempt] = await tx
      .insert(quizAttempts)
      .values({ quizId: quiz.id, studentId: a.studentId, attemptNo: used + 1, status: "graded", questionOrder: qs.map((q) => q.id), submittedAt: now, gradedAt: now, score, maxScore: max })
      .returning();
    if (graded.length) {
      await tx.insert(quizResponses).values(graded.map((g) => ({ attemptId: attempt.id, questionId: g.q.id, response: byQ.get(g.q.id) ?? null, isCorrect: g.correct, awardedMarks: g.awarded })));
    }
    const reveal = quiz.revealPolicy === "after_submit" || (quiz.revealPolicy === "after_close" && !!quiz.availableUntil && quiz.availableUntil < now);
    const topics = new Map<string, { correct: number; total: number }>();
    for (const g of graded) {
      const t = g.q.topic ?? "General";
      const cur = topics.get(t) ?? { correct: 0, total: 0 };
      cur.total++;
      if (g.correct) cur.correct++;
      topics.set(t, cur);
    }
    return {
      attemptNo: attempt.attemptNo,
      attemptsLeft: quiz.attemptsAllowed - attempt.attemptNo,
      score,
      maxScore: max,
      topics: [...topics.entries()].map(([topic, v]) => ({ topic, ...v })),
      results: graded.map((g) => ({
        questionId: g.q.id,
        correct: g.correct,
        awarded: g.awarded,
        ...(reveal
          ? {
              explanation: g.q.explanation,
              correctOptionIds: opts.filter((o) => o.questionId === g.q.id && o.isCorrect).map((o) => o.id),
              accepted: ((g.q.answerSpec as { accepted?: string[] } | null)?.accepted ?? []),
            }
          : {}),
      })),
    };
  });
}

/* --------------------------------- Questions --------------------------------- */

export async function askLecture(a: StudentAccess, question: string) {
  await assertAccess(a);
  const [{ recent }] = await db
    .select({ recent: count() })
    .from(studentQuestions)
    .where(and(eq(studentQuestions.studentId, a.studentId), gt(studentQuestions.createdAt, new Date(Date.now() - 3600_000))));
  if (recent >= 30) throw new AppError("RATE_LIMITED", "You've asked a lot of questions in the last hour. Please try again later.");
  const src = await loadLectureSources(a.lectureId);
  const { output, meta } = await generators().answer(src, question);
  const [row] = await db
    .insert(studentQuestions)
    .values({
      sessionId: a.lectureId,
      studentId: a.studentId,
      question,
      answer: output.answer,
      answeredBy: meta.isMock ? "lecture-search" : `${meta.provider}:${meta.model}`,
      answerSources: output.sources.filter((s) => s.type === "transcript" && s.startMs != null).map((s) => ({ type: "transcript" as const, startMs: s.startMs!, endMs: s.endMs ?? s.startMs! })),
    })
    .returning();
  return { id: row.id, answered: output.answered, answer: output.answer, sources: output.sources.map((s) => (s.type === "transcript" && s.startMs != null ? `at ${formatClock(s.startMs)}` : s.type === "slide" ? `slide ${s.number}` : `board page ${s.number}`)) };
}

/** "Still stuck? Ask the teacher" – emails the teacher with the student's question. */
export async function askTeacher(a: StudentAccess, input: { question: string; questionId?: string }) {
  const { l, institutionId } = await assertAccess(a);
  const [[student], [faculty], [course], [{ recent }]] = await Promise.all([
    db.select({ name: userProfiles.displayName, email: users.email, roll: userProfiles.rollNumber }).from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, a.studentId)),
    db.select({ name: userProfiles.displayName, email: users.email }).from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, l.facultyId)),
    db.select({ code: courses.code, institution: institutions.name }).from(courseOfferings).innerJoin(courses, eq(courses.id, courseOfferings.courseId)).innerJoin(institutions, eq(institutions.id, courses.institutionId)).where(eq(courseOfferings.id, l.offeringId)),
    db.select({ recent: count() }).from(studentQuestions).where(and(eq(studentQuestions.studentId, a.studentId), gt(studentQuestions.sentToTeacherAt, new Date(Date.now() - 86_400_000)))),
  ]);
  if (recent >= 10) throw new AppError("RATE_LIMITED", "You've sent several questions to your teacher today. Please wait for a reply.");

  let row;
  if (input.questionId) {
    [row] = await db
      .update(studentQuestions)
      .set({ sentToTeacherAt: new Date() })
      .where(and(eq(studentQuestions.id, input.questionId), eq(studentQuestions.studentId, a.studentId), eq(studentQuestions.sessionId, a.lectureId), isNull(studentQuestions.sentToTeacherAt)))
      .returning();
  }
  if (!row) [row] = await db.insert(studentQuestions).values({ sessionId: a.lectureId, studentId: a.studentId, question: input.question, sentToTeacherAt: new Date() }).returning();

  const link = `${env().APP_URL}/faculty/lectures/${l.id}/results#questions`;
  await queueEmail({
    institutionId,
    to: faculty.email,
    toName: faculty.name,
    replyTo: student.email,
    subject: `Question about “${l.title}” from ${student.name ?? "a student"}`,
    kind: "ask_teacher",
    relatedId: row.id,
    html: emailLayout({
      brand: brand.name,
      institution: course.institution,
      heading: "A student has a question",
      bodyHtml: `<p style="margin:0 0 10px;color:#6b7083;font-size:13px">${escapeHtml(course.code)} · ${escapeHtml(l.title)}</p>
<p style="margin:0 0 6px"><strong>${escapeHtml(student.name ?? student.email)}</strong>${student.roll ? ` (${escapeHtml(student.roll)})` : ""} asked:</p>
<blockquote style="margin:0 0 12px;padding:10px 14px;background:#f4f5fa;border-left:3px solid #4338ca;border-radius:6px">${escapeHtml(row.question)}</blockquote>
${row.answer ? `<p style="margin:0 0 6px;color:#6b7083;font-size:13px">Answer they saw from the lecture:</p><p style="margin:0;color:#6b7083;font-size:13px;white-space:pre-line">${escapeHtml(row.answer.slice(0, 800))}</p>` : ""}`,
      cta: { href: link, label: "Reply in " + brand.name },
      footer: "You can also reply to this email directly – it goes to the student.",
    }),
    text: `${student.name ?? "A student"} asked about "${l.title}":\n\n${row.question}\n\nReply: ${link} (or reply to this email)`,
  });
  await db.insert(notifications).values({ userId: l.facultyId, kind: "student_question", title: `New question on ${l.title}`, body: row.question.slice(0, 140), link: `/faculty/lectures/${l.id}/results#questions` });
  return { id: row.id };
}

/* ------------------------------- Student portal ------------------------------- */

/** Published lectures for a student's enrolled courses, with quiz status. */
export async function publishedLecturesForStudent(studentId: string, opts: { offeringId?: string; limit?: number } = {}) {
  const rows = await db
    .select({
      id: lectureSessions.id,
      title: lectureSessions.title,
      topic: lectureSessions.topic,
      date: lectureSessions.startedAt,
      sentAt: lectureSessions.sentAt,
      durationMs: lectureSessions.activeMs,
      offeringId: lectureSessions.offeringId,
      code: courses.code,
      courseTitle: courses.title,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(courseEnrollments, and(eq(courseEnrollments.offeringId, courseOfferings.id), eq(courseEnrollments.userId, studentId), eq(courseEnrollments.status, "active")))
    .where(and(eq(lectureSessions.status, "published"), isNull(lectureSessions.deletedAt), opts.offeringId ? eq(lectureSessions.offeringId, opts.offeringId) : undefined))
    .orderBy(desc(sql`coalesce(${lectureSessions.sentAt}, ${lectureSessions.startedAt})`))
    .limit(opts.limit ?? 200);
  const ids = rows.map((r) => r.id);
  const quizzes = ids.length
    ? await db
        .select({ sessionId: quizSets.sessionId, id: quizSets.id, required: quizSets.isRequired, total: quizSets.totalMarks })
        .from(quizSets)
        .where(and(inArray(quizSets.sessionId, ids), eq(quizSets.status, "published")))
    : [];
  const attempts = quizzes.length
    ? await db
        .select({ quizId: quizAttempts.quizId, best: sql<number | null>`max(${quizAttempts.score})`, n: count() })
        .from(quizAttempts)
        .where(and(inArray(quizAttempts.quizId, quizzes.map((q) => q.id)), eq(quizAttempts.studentId, studentId), ne(quizAttempts.status, "in_progress")))
        .groupBy(quizAttempts.quizId)
    : [];
  const savedIds = ids.length
    ? new Set((await db.select({ id: userBookmarks.entityId }).from(userBookmarks).where(and(eq(userBookmarks.userId, studentId), eq(userBookmarks.entityType, "lecture"), inArray(userBookmarks.entityId, ids)))).map((r) => r.id))
    : new Set<string>();
  const viewed = ids.length
    ? new Set((await db.selectDistinct({ s: lectureViews.sessionId }).from(lectureViews).where(and(inArray(lectureViews.sessionId, ids), eq(lectureViews.studentId, studentId)))).map((v) => v.s))
    : new Set<string>();
  return rows.map((r) => {
    const q = quizzes.find((x) => x.sessionId === r.id);
    const a = q ? attempts.find((x) => x.quizId === q.id) : undefined;
    return {
      ...r,
      date: (r.date ?? r.sentAt)?.toISOString() ?? null,
      viewed: viewed.has(r.id),
      saved: savedIds.has(r.id),
      quiz: q ? { required: q.required, attempted: !!a, best: a?.best ?? null, total: q.total } : null,
    };
  });
}
