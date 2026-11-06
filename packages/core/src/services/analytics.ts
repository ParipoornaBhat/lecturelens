import "server-only";
import { and, asc, between, count, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  courseEnrollments,
  courseOfferings,
  courses,
  departments,
  institutions,
  lectureAccessLinks,
  lectureNotes,
  lectureSessions,
  lectureSlideDecks,
  lectureSlides,
  lectureViews,
  quizAttempts,
  quizResponses,
  quizQuestions,
  quizSets,
  semesters,
  studentQuestions,
  userProfiles,
  users,
  whiteboardPages,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { brand } from "../brand";
import { env } from "../env";
import { formatDate, formatDuration } from "../format";
import { AppError } from "../errors";
import { emailLayout, escapeHtml, queueEmail } from "./mail";

/* ------------------------------------------------------------------------------------------------
 * Per-lecture results: reach, quiz results per student, not attempted, questions asked
 * ---------------------------------------------------------------------------------------------- */

export async function lectureResults(lectureId: string) {
  const [lecture] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, lectureId));
  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  const students = await db
    .select({ id: users.id, name: userProfiles.displayName, email: users.email, usn: userProfiles.rollNumber })
    .from(courseEnrollments)
    .innerJoin(users, eq(users.id, courseEnrollments.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(eq(courseEnrollments.offeringId, lecture.offeringId), eq(courseEnrollments.status, "active")))
    .orderBy(asc(userProfiles.displayName));

  const [links, views, quiz, questions] = await Promise.all([
    db.select().from(lectureAccessLinks).where(eq(lectureAccessLinks.sessionId, lectureId)),
    db
      .select({ studentId: lectureViews.studentId, visits: count(), days: sql<number>`count(distinct date(${lectureViews.createdAt}))::int`, last: sql<Date>`max(${lectureViews.createdAt})` })
      .from(lectureViews)
      .where(eq(lectureViews.sessionId, lectureId))
      .groupBy(lectureViews.studentId),
    db.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1).then((r) => r[0]),
    db
      .select({ q: studentQuestions, name: userProfiles.displayName, usn: userProfiles.rollNumber })
      .from(studentQuestions)
      .leftJoin(userProfiles, eq(userProfiles.userId, studentQuestions.studentId))
      .where(eq(studentQuestions.sessionId, lectureId))
      .orderBy(desc(studentQuestions.createdAt)),
  ]);
  const attempts = quiz ? await db.select().from(quizAttempts).where(and(eq(quizAttempts.quizId, quiz.id), ne(quizAttempts.status, "in_progress"))) : [];
  const qs = quiz ? await db.select().from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)).orderBy(asc(quizQuestions.position)) : [];
  const responses = attempts.length ? await db.select().from(quizResponses).where(inArray(quizResponses.attemptId, attempts.map((a) => a.id))) : [];

  const rows = students.map((s) => {
    const mine = attempts.filter((a) => a.studentId === s.id);
    const best = mine.reduce<number | null>((m, a) => (a.score != null && (m == null || a.score > m) ? a.score : m), null);
    const v = views.find((x) => x.studentId === s.id);
    const link = links.find((l) => l.studentId === s.id);
    return {
      ...s,
      opened: !!v || !!link?.firstOpenedAt,
      visits: v?.visits ?? 0,
      returning: (v?.days ?? 0) > 1,
      lastSeen: v?.last ? new Date(v.last).toISOString() : null,
      attempts: mine.length,
      bestScore: best,
      maxScore: mine[0]?.maxScore ?? (quiz?.totalMarks || null),
    };
  });
  const scored = rows.filter((r) => r.bestScore != null);
  const firstAttempts = attempts.filter((a) => a.attemptNo === 1);
  const perQuestion = qs.map((q) => {
    const rs = responses.filter((r) => r.questionId === q.id && firstAttempts.some((a) => a.id === r.attemptId));
    return { id: q.id, prompt: q.prompt, topic: q.topic, answered: rs.length, correct: rs.filter((r) => r.isCorrect).length };
  });

  return {
    lecture: { id: lecture.id, title: lecture.title, sentAt: lecture.sentAt?.toISOString() ?? null, status: lecture.status },
    enrolled: students.length,
    sent: links.length,
    opened: rows.filter((r) => r.opened).length,
    returning: rows.filter((r) => r.returning).length,
    quiz: quiz ? { id: quiz.id, title: quiz.title, required: quiz.isRequired, status: quiz.status, totalMarks: quiz.totalMarks } : null,
    attempted: rows.filter((r) => r.attempts > 0).length,
    averagePct: scored.length ? Math.round((scored.reduce((a, r) => a + (r.bestScore! / (r.maxScore || 1)), 0) / scored.length) * 100) : null,
    perQuestion,
    students: rows,
    questions: questions.map((x) => ({
      id: x.q.id,
      student: x.name,
      usn: x.usn,
      question: x.q.question,
      answer: x.q.answer,
      sentToTeacher: !!x.q.sentToTeacherAt,
      teacherReply: x.q.teacherReply,
      createdAt: x.q.createdAt.toISOString(),
    })),
  };
}

export type LectureResults = Awaited<ReturnType<typeof lectureResults>>;

export function csv(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map((c) => {
    const s = c == null ? "" : String(c);
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
  }).join(",")).join("\r\n");
}

export async function replyToQuestion(user: AuthUser, lectureId: string, questionId: string, reply: string) {
  const [row] = await db
    .select({ q: studentQuestions, email: users.email, name: userProfiles.displayName, title: lectureSessions.title })
    .from(studentQuestions)
    .innerJoin(users, eq(users.id, studentQuestions.studentId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .innerJoin(lectureSessions, eq(lectureSessions.id, studentQuestions.sessionId))
    .where(and(eq(studentQuestions.id, questionId), eq(studentQuestions.sessionId, lectureId)));
  if (!row) throw new AppError("NOT_FOUND", "Question not found");
  await db.update(studentQuestions).set({ teacherReply: reply, teacherRepliedAt: new Date() }).where(eq(studentQuestions.id, questionId));
  const [inst] = await db.select({ name: institutions.name }).from(institutions).where(eq(institutions.id, user.institutionId));
  const [link] = await db.select({ id: lectureAccessLinks.id }).from(lectureAccessLinks).where(and(eq(lectureAccessLinks.sessionId, lectureId), eq(lectureAccessLinks.studentId, row.q.studentId)));
  await queueEmail({
    institutionId: user.institutionId,
    to: row.email,
    toName: row.name,
    replyTo: user.email,
    subject: `Re: your question about â€œ${row.title}â€`,
    kind: "teacher_reply",
    relatedId: questionId,
    html: emailLayout({
      brand: brand.name,
      institution: inst?.name ?? "",
      heading: `${user.displayName} replied to your question`,
      bodyHtml: `<p style="margin:0 0 6px;color:#6b7083;font-size:13px">You asked:</p><blockquote style="margin:0 0 14px;padding:10px 14px;background:#f4f5fa;border-left:3px solid #c7c9d9;border-radius:6px">${escapeHtml(row.q.question)}</blockquote><p style="margin:0;line-height:1.6;white-space:pre-line">${escapeHtml(reply)}</p>${link ? `<p style="margin:14px 0 0;color:#6b7083;font-size:13px">The reply is also on your lecture page (use the link from the lecture email).</p>` : ""}`,
      footer: `Lecture: ${row.title}`,
    }),
    text: `You asked: ${row.q.question}\n\n${user.displayName} replied:\n${reply}`,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Semester report per course offering (NAAC / NBA documentation)
 * ---------------------------------------------------------------------------------------------- */

export async function courseReport(institutionId: string, offeringId: string, range: { from: Date; to: Date }) {
  const [off] = await db
    .select({ o: courseOfferings, code: courses.code, title: courses.title, sem: semesters.name, dept: departments.name, inst: institutions.name })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .innerJoin(institutions, eq(institutions.id, courses.institutionId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .where(and(eq(courseOfferings.id, offeringId), eq(courses.institutionId, institutionId)));
  if (!off) throw new AppError("NOT_FOUND", "Course not found");

  const lectures = await db
    .select({ l: lectureSessions, faculty: userProfiles.displayName })
    .from(lectureSessions)
    .leftJoin(userProfiles, eq(userProfiles.userId, lectureSessions.facultyId))
    .where(and(eq(lectureSessions.offeringId, offeringId), isNull(lectureSessions.deletedAt), sql`${lectureSessions.startedAt} is not null`, between(lectureSessions.startedAt, range.from, range.to)))
    .orderBy(asc(lectureSessions.startedAt));
  const ids = lectures.map((x) => x.l.id);
  const [{ enrolled }] = await db.select({ enrolled: count() }).from(courseEnrollments).where(and(eq(courseEnrollments.offeringId, offeringId), eq(courseEnrollments.status, "active")));

  const per = new Map<string, { pages: number; slides: number; reached: number; returning: number; attempts: number; attempters: number; avgPct: number | null; asked: number; toTeacher: number; notes: boolean; quiz: boolean }>();
  if (ids.length) {
    const [pages, slides, reach, quizzes, qs, notes] = await Promise.all([
      db.select({ s: whiteboardPages.sessionId, n: count() }).from(whiteboardPages).where(and(inArray(whiteboardPages.sessionId, ids), isNull(whiteboardPages.deletedAtMs))).groupBy(whiteboardPages.sessionId),
      db.select({ s: lectureSlideDecks.sessionId, n: count() }).from(lectureSlides).innerJoin(lectureSlideDecks, eq(lectureSlideDecks.id, lectureSlides.deckId)).where(inArray(lectureSlideDecks.sessionId, ids)).groupBy(lectureSlideDecks.sessionId),
      db
        .select({ s: lectureViews.sessionId, reached: sql<number>`count(distinct ${lectureViews.studentId})::int`, })
        .from(lectureViews)
        .where(inArray(lectureViews.sessionId, ids))
        .groupBy(lectureViews.sessionId),
      db
        .select({ s: quizSets.sessionId, attempts: count(quizAttempts.id), attempters: sql<number>`count(distinct ${quizAttempts.studentId})::int`, avg: sql<number | null>`avg(${quizAttempts.score} / nullif(${quizAttempts.maxScore},0))` })
        .from(quizSets)
        .leftJoin(quizAttempts, eq(quizAttempts.quizId, quizSets.id))
        .where(and(inArray(quizSets.sessionId, ids), eq(quizSets.status, "published")))
        .groupBy(quizSets.sessionId),
      db.select({ s: studentQuestions.sessionId, asked: count(), toTeacher: sql<number>`count(*) filter (where ${studentQuestions.sentToTeacherAt} is not null)::int` }).from(studentQuestions).where(inArray(studentQuestions.sessionId, ids)).groupBy(studentQuestions.sessionId),
      db.select({ s: lectureNotes.sessionId }).from(lectureNotes).where(and(inArray(lectureNotes.sessionId, ids), eq(lectureNotes.status, "published"))),
    ]);
    // Students who opened a lecture on more than one day.
    const perStudent = await db
      .select({ s: lectureViews.sessionId, days: sql<number>`count(distinct date(${lectureViews.createdAt}))::int` })
      .from(lectureViews)
      .where(inArray(lectureViews.sessionId, ids))
      .groupBy(lectureViews.sessionId, lectureViews.studentId);
    const returningRows = ids.map((id) => ({ s: id, n: perStudent.filter((p) => p.s === id && p.days > 1).length }));
    for (const id of ids) {
      const q = quizzes.find((x) => x.s === id);
      per.set(id, {
        pages: pages.find((x) => x.s === id)?.n ?? 0,
        slides: slides.find((x) => x.s === id)?.n ?? 0,
        reached: reach.find((x) => x.s === id)?.reached ?? 0,
        returning: returningRows.find((x) => x.s === id)?.n ?? 0,
        attempts: q?.attempts ?? 0,
        attempters: q?.attempters ?? 0,
        avgPct: q?.avg != null ? Math.round(Number(q.avg) * 100) : null,
        asked: qs.find((x) => x.s === id)?.asked ?? 0,
        toTeacher: qs.find((x) => x.s === id)?.toTeacher ?? 0,
        notes: notes.some((n) => n.s === id),
        quiz: !!q,
      });
    }
  }

  const log = lectures.map(({ l, faculty }) => ({ id: l.id, date: l.startedAt!.toISOString(), title: l.title, faculty, durationMs: l.activeMs, sent: !!l.sentAt, ...per.get(l.id)! }));
  const byFaculty = new Map<string, { lectures: number; ms: number }>();
  for (const x of log) {
    const k = x.faculty ?? "Unknown";
    const cur = byFaculty.get(k) ?? { lectures: 0, ms: 0 };
    cur.lectures++;
    cur.ms += x.durationMs;
    byFaculty.set(k, cur);
  }
  const quizLectures = log.filter((x) => x.quiz);
  return {
    course: { code: off.code, title: off.title, section: off.o.section, semester: off.sem, department: off.dept, institution: off.inst },
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    enrolled,
    totals: {
      lectures: log.length,
      teachingMs: log.reduce((a, x) => a + x.durationMs, 0),
      notesPublished: log.filter((x) => x.notes).length,
      sent: log.filter((x) => x.sent).length,
      pages: log.reduce((a, x) => a + x.pages, 0),
      slides: log.reduce((a, x) => a + x.slides, 0),
      quizzes: quizLectures.length,
      attempts: log.reduce((a, x) => a + x.attempts, 0),
      avgPct: quizLectures.filter((x) => x.avgPct != null).length ? Math.round(quizLectures.filter((x) => x.avgPct != null).reduce((a, x) => a + x.avgPct!, 0) / quizLectures.filter((x) => x.avgPct != null).length) : null,
      avgReachPct: log.length && enrolled ? Math.round((log.reduce((a, x) => a + x.reached, 0) / (log.length * enrolled)) * 100) : null,
      returning: log.reduce((a, x) => a + x.returning, 0),
      asked: log.reduce((a, x) => a + x.asked, 0),
      toTeacher: log.reduce((a, x) => a + x.toTeacher, 0),
    },
    byFaculty: [...byFaculty.entries()].map(([name, v]) => ({ name, ...v })),
    log,
  };
}

export type CourseReport = Awaited<ReturnType<typeof courseReport>>;

/** Offerings visible in reports: all (reports.view) or the ones the user teaches. */
export async function reportableOfferings(user: AuthUser) {
  const base = db
    .select({ id: courseOfferings.id, code: courses.code, title: courses.title, section: courseOfferings.section, semester: semesters.name, department: departments.name, startsOn: semesters.startsOn, endsOn: semesters.endsOn })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .leftJoin(departments, eq(departments.id, courses.departmentId));
  if (user.permissions.includes("reports.view")) return base.where(eq(courses.institutionId, user.institutionId)).orderBy(asc(courses.code));
  return base
    .where(and(eq(courses.institutionId, user.institutionId), sql`${courseOfferings.id} in (select offering_id from course_faculty where user_id = ${user.id})`))
    .orderBy(asc(courses.code));
}

/* ------------------------------------------------------------------------------------------------
 * Monthly usage report for the Principal
 * ---------------------------------------------------------------------------------------------- */

export async function usageReport(institutionId: string, range: { from: Date; to: Date }) {
  const rows = await db
    .select({
      department: sql<string>`coalesce(${departments.name}, 'Unassigned')`,
      lectures: sql<number>`count(distinct ${lectureSessions.id})::int`,
      ms: sql<number>`coalesce(sum(${lectureSessions.activeMs}),0)::bigint`,
      faculty: sql<number>`count(distinct ${lectureSessions.facultyId})::int`,
      sent: sql<number>`count(distinct ${lectureSessions.id}) filter (where ${lectureSessions.sentAt} is not null)::int`,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .where(and(eq(courses.institutionId, institutionId), isNull(lectureSessions.deletedAt), gte(lectureSessions.startedAt, range.from), lte(lectureSessions.startedAt, range.to)))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const [[views], [quiz], [asked]] = await Promise.all([
    db
      .select({ students: sql<number>`count(distinct ${lectureViews.studentId})::int`, visits: count() })
      .from(lectureViews)
      .innerJoin(lectureSessions, eq(lectureSessions.id, lectureViews.sessionId))
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(and(eq(courses.institutionId, institutionId), gte(lectureViews.createdAt, range.from), lte(lectureViews.createdAt, range.to))),
    db
      .select({ attempts: count(), avg: sql<number | null>`avg(${quizAttempts.score} / nullif(${quizAttempts.maxScore},0))` })
      .from(quizAttempts)
      .innerJoin(quizSets, eq(quizSets.id, quizAttempts.quizId))
      .innerJoin(courseOfferings, eq(courseOfferings.id, quizSets.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(and(eq(courses.institutionId, institutionId), gte(quizAttempts.startedAt, range.from), lte(quizAttempts.startedAt, range.to))),
    db
      .select({ n: count() })
      .from(studentQuestions)
      .innerJoin(lectureSessions, eq(lectureSessions.id, studentQuestions.sessionId))
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(and(eq(courses.institutionId, institutionId), gte(studentQuestions.createdAt, range.from), lte(studentQuestions.createdAt, range.to))),
  ]);
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    departments: rows.map((r) => ({ ...r, ms: Number(r.ms) })),
    totals: {
      lectures: rows.reduce((a, r) => a + r.lectures, 0),
      ms: rows.reduce((a, r) => a + Number(r.ms), 0),
      sent: rows.reduce((a, r) => a + r.sent, 0),
      studentsReached: views.students,
      visits: views.visits,
      quizAttempts: quiz.attempts,
      avgScorePct: quiz.avg != null ? Math.round(Number(quiz.avg) * 100) : null,
      questions: asked.n,
    },
  };
}

export async function emailUsageReport(user: AuthUser, to: string, range: { from: Date; to: Date }) {
  const r = await usageReport(user.institutionId, range);
  const [inst] = await db.select({ name: institutions.name }).from(institutions).where(eq(institutions.id, user.institutionId));
  const rowsHtml = r.departments
    .map((d) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #eceef5">${escapeHtml(d.department)}</td><td style="padding:6px 8px;border-bottom:1px solid #eceef5;text-align:right">${d.lectures}</td><td style="padding:6px 8px;border-bottom:1px solid #eceef5;text-align:right">${escapeHtml(formatDuration(d.ms))}</td><td style="padding:6px 8px;border-bottom:1px solid #eceef5;text-align:right">${d.faculty}</td></tr>`)
    .join("");
  await queueEmail({
    institutionId: user.institutionId,
    to,
    subject: `${brand.name} usage report Â· ${formatDate(range.from)} â€“ ${formatDate(range.to)}`,
    kind: "usage_report",
    html: emailLayout({
      brand: brand.name,
      institution: inst?.name ?? "",
      heading: "Monthly usage report",
      bodyHtml: `<p style="margin:0 0 12px;color:#6b7083">${escapeHtml(formatDate(range.from))} â€“ ${escapeHtml(formatDate(range.to))}</p>
<p style="margin:0 0 12px;line-height:1.7"><strong>${r.totals.lectures}</strong> lectures recorded (${escapeHtml(formatDuration(r.totals.ms))}), <strong>${r.totals.sent}</strong> sent to students. <strong>${r.totals.studentsReached}</strong> students opened lecture material (${r.totals.visits} visits). <strong>${r.totals.quizAttempts}</strong> quiz attempts${r.totals.avgScorePct != null ? `, average ${r.totals.avgScorePct}%` : ""}. <strong>${r.totals.questions}</strong> questions asked by students.</p>
<table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="background:#f4f5fa"><th style="padding:6px 8px;text-align:left">Department</th><th style="padding:6px 8px;text-align:right">Lectures</th><th style="padding:6px 8px;text-align:right">Teaching time</th><th style="padding:6px 8px;text-align:right">Faculty</th></tr>${rowsHtml}</table>`,
      cta: { href: `${env().APP_URL}/reports`, label: "Open reports" },
      footer: `Sent by ${user.displayName} from ${brand.name}.`,
    }),
    text: `Usage ${formatDate(range.from)} â€“ ${formatDate(range.to)}: ${r.totals.lectures} lectures, ${r.totals.sent} sent, ${r.totals.studentsReached} students reached, ${r.totals.quizAttempts} quiz attempts.`,
  });
}
