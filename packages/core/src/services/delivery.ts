import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  courseEnrollments,
  courseOfferings,
  courses,
  flashcards,
  glossaryTerms,
  institutions,
  lectureAccessLinks,
  lectureNotes,
  lectureSessions,
  noteSections,
  quizQuestions,
  quizSets,
  userProfiles,
  users,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { brand } from "../brand";
import { env } from "../env";
import { formatDate, formatDuration } from "../format";
import { audit } from "../audit";
import { AppError } from "../errors";
import { emailLayout, enqueueEmailDelivery, escapeHtml, queueEmail } from "./mail";

export const hashLinkToken = (t: string) => createHash("sha256").update(t).digest("hex");

async function currentContent(lectureId: string) {
  const [note] = await db.select().from(lectureNotes).where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
  const [quiz] = await db.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1);
  return { note, quiz };
}

/**
 * One-click Send: approve + publish the notes (and quiz, if any) and email every enrolled student
 * a personal link. Re-sending only emails students who haven't been sent a link yet.
 */
export async function publishAndSend(user: AuthUser, lectureId: string, opts: { includeQuiz: boolean }) {
  const [lecture] = await db
    .select({ l: lectureSessions, code: courses.code, ctitle: courses.title, institution: institutions.name })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(institutions, eq(institutions.id, courses.institutionId))
    .where(eq(lectureSessions.id, lectureId));
  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (!["ready", "published", "ended"].includes(lecture.l.status)) throw new AppError("CONFLICT", "Notes aren't ready to send yet.");
  const { note, quiz } = await currentContent(lectureId);
  if (!note) throw new AppError("CONFLICT", "Generate notes before sending.");
  const [recap] = await db.select({ body: noteSections.bodyMarkdown }).from(noteSections).where(and(eq(noteSections.noteId, note.id), eq(noteSections.kind, "recap")));
  const quizCount = quiz ? (await db.select({ n: sql<number>`count(*)::int` }).from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)))[0].n : 0;

  const students = await db
    .select({ id: users.id, email: users.email, name: userProfiles.displayName })
    .from(courseEnrollments)
    .innerJoin(users, eq(users.id, courseEnrollments.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(eq(courseEnrollments.offeringId, lecture.l.offeringId), eq(courseEnrollments.status, "active"), eq(users.status, "active")));

  const [faculty] = await db.select({ name: userProfiles.displayName, email: users.email }).from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, lecture.l.facultyId));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env().STUDENT_LINK_TTL_DAYS * 86_400_000);

  const emailIds: string[] = [];
  const result = await db.transaction(async (tx) => {
    await tx.update(lectureNotes).set({ status: "published", publishedAt: note.publishedAt ?? now, approvedAt: note.approvedAt ?? now, approvedById: note.approvedById ?? user.id }).where(eq(lectureNotes.id, note.id));
    if (quiz && opts.includeQuiz && quizCount > 0) {
      await tx.update(quizSets).set({ status: "published", publishedAt: quiz.publishedAt ?? now, approvedById: quiz.approvedById ?? user.id }).where(eq(quizSets.id, quiz.id));
    }
    await tx.update(flashcards).set({ status: "published" }).where(eq(flashcards.sessionId, lectureId));
    await tx.update(glossaryTerms).set({ status: "published" }).where(eq(glossaryTerms.sessionId, lectureId));
    await tx.update(lectureSessions).set({ status: "published", sentAt: lecture.l.sentAt ?? now }).where(eq(lectureSessions.id, lectureId));

    const existing = await tx.select({ studentId: lectureAccessLinks.studentId }).from(lectureAccessLinks).where(eq(lectureAccessLinks.sessionId, lectureId));
    const already = new Set(existing.map((e) => e.studentId));
    let sent = 0;
    for (const s of students) {
      if (already.has(s.id)) continue;
      const token = randomBytes(24).toString("base64url");
      await tx.insert(lectureAccessLinks).values({ tokenHash: hashLinkToken(token), sessionId: lectureId, studentId: s.id, expiresAt });
      const link = `${env().APP_URL}/l/${token}`;
      const subject = `${lecture.code}: ${lecture.l.title} â€” notes${quiz && opts.includeQuiz && quizCount ? " & quiz" : ""}`;
      const recapText = recap?.body ?? "";
      const id = await queueEmail(
        {
          institutionId: user.institutionId,
          to: s.email,
          toName: s.name,
          replyTo: faculty?.email,
          subject,
          kind: "lecture_delivery",
          relatedId: lectureId,
          html: emailLayout({
            brand: brand.name,
            institution: lecture.institution,
            heading: lecture.l.title,
            bodyHtml: `<p style="margin:0 0 6px;color:#6b7083;font-size:13px">${escapeHtml(lecture.code)} Â· ${escapeHtml(lecture.ctitle)} Â· ${escapeHtml(formatDate(lecture.l.startedAt ?? now))} Â· ${escapeHtml(formatDuration(lecture.l.activeMs))}</p>
<p style="margin:14px 0;line-height:1.6">Hi ${escapeHtml(s.name?.split(" ")[0] ?? "there")},</p>
<p style="margin:0 0 14px;line-height:1.6">${escapeHtml(recapText)}</p>
<p style="margin:0;line-height:1.6">Your link has the full notes, every slide and board page from class${quizCount && opts.includeQuiz ? `, a ${quizCount}-question practice quiz${quiz?.isRequired ? " (<strong>required</strong>)" : ""}` : ""}, and a place to ask questions about this lecture.</p>`,
            cta: { href: link, label: "Open the lecture" },
            footer: `Sent on behalf of ${faculty?.name ?? "your teacher"}. This link is personal to you â€” please don't forward it. Notes are generated from the lecture and reviewed by your teacher.`,
          }),
          text: `${lecture.l.title} (${lecture.code})\n\n${recapText}\n\nOpen the lecture: ${link}\n\nThis link is personal to you.`,
        },
        tx,
      );
      emailIds.push(id);
      sent++;
    }
    await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.send", entityType: "lecture", entityId: lectureId, metadata: { recipients: sent, enrolled: students.length } }, tx);
    return { sent, enrolled: students.length, alreadySent: already.size };
  });
  await enqueueEmailDelivery(emailIds);
  return result;
}

export async function unpublishLecture(user: AuthUser, lectureId: string) {
  await db.transaction(async (tx) => {
    await tx.update(lectureSessions).set({ status: "ready" }).where(and(eq(lectureSessions.id, lectureId), eq(lectureSessions.status, "published")));
    await tx.update(lectureNotes).set({ status: "unpublished" }).where(eq(lectureNotes.sessionId, lectureId));
    await tx.update(flashcards).set({ status: "unpublished" }).where(eq(flashcards.sessionId, lectureId));
    await tx.update(glossaryTerms).set({ status: "unpublished" }).where(eq(glossaryTerms.sessionId, lectureId));
    await tx.update(quizSets).set({ status: "unpublished" }).where(and(eq(quizSets.sessionId, lectureId), eq(quizSets.status, "published")));
    await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.unpublish", entityType: "lecture", entityId: lectureId }, tx);
  });
}

/* --------------------------------- Student access --------------------------------- */

export type StudentAccess = { lectureId: string; studentId: string; via: "link" | "portal"; linkId?: string };

/** Resolve a personal link token. Records the open. Returns null if invalid, expired or revoked. */
export async function resolveLinkToken(token: string, opts: { recordOpen: boolean } = { recordOpen: false }): Promise<StudentAccess | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [link] = await db
    .select()
    .from(lectureAccessLinks)
    .where(and(eq(lectureAccessLinks.tokenHash, hashLinkToken(token)), isNull(lectureAccessLinks.revokedAt), gt(lectureAccessLinks.expiresAt, new Date())));
  if (!link) return null;
  const [student] = await db.select({ status: users.status }).from(users).where(eq(users.id, link.studentId));
  if (!student || student.status !== "active") return null;
  if (opts.recordOpen) {
    await db
      .update(lectureAccessLinks)
      .set({ openCount: sql`${lectureAccessLinks.openCount} + 1`, firstOpenedAt: link.firstOpenedAt ?? new Date(), lastOpenedAt: new Date() })
      .where(eq(lectureAccessLinks.id, link.id));
  }
  return { lectureId: link.sessionId, studentId: link.studentId, via: "link", linkId: link.id };
}
