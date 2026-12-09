import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  auditLogs,
  courseEnrollments,
  courseOfferings,
  courses,
  departments,
  flashcards,
  glossaryTerms,
  institutions,
  lectureAccessLinks,
  lectureNotes,
  lectureSessions,
  noteSections,
  notifications,
  quizQuestions,
  quizSets,
  rolePermissions,
  userProfiles,
  userRoles,
  users,
  whiteboardExtractions,
  whiteboardPages,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { brand } from "../brand";
import { env } from "../env";
import { formatDate, formatDuration } from "../format";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertDepartmentScope } from "../authz";
import { emailLayout, enqueueEmailDelivery, escapeHtml, queueEmail } from "./mail";

export const hashLinkToken = (t: string) => createHash("sha256").update(t).digest("hex");

async function currentContent(lectureId: string) {
  const [note] = await db
    .select()
    .from(lectureNotes)
    .where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
  const [quiz] = await db
    .select()
    .from(quizSets)
    .where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived")))
    .orderBy(desc(quizSets.createdAt))
    .limit(1);
  return { note, quiz };
}

export type ReviewGateStatus = {
  canSend: boolean;
  canSubmitForApproval: boolean;
  requireHodApproval: boolean;
  status: string;
  hasNote: boolean;
  sectionsCount: number;
  flaggedSectionsCount: number;
  hasQuiz: boolean;
  questionsCount: number;
  flaggedQuestionsCount: number;
  boardPagesCount: number;
  pendingBoardCount: number;
  enrolledCount: number;
  approval: {
    status: "none" | "awaiting_approval" | "approved" | "returned";
    approvedBy?: string;
    approvedAt?: string;
    returnedBy?: string;
    returnedAt?: string;
    comment?: string;
  };
  blockingReasons: string[];
};

/**
 * Evaluates all review gates and HoD approval status for a lecture.
 */
export async function getReviewGateStatus(lectureId: string): Promise<ReviewGateStatus> {
  const [lecture] = await db
    .select({
      l: lectureSessions,
      requireHodApproval: institutions.requireHodApproval,
      offeringId: lectureSessions.offeringId,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(institutions, eq(institutions.id, courses.institutionId))
    .where(eq(lectureSessions.id, lectureId));

  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");

  const { note, quiz } = await currentContent(lectureId);

  const sections = note
    ? await db
        .select({ id: noteSections.id, needsReview: noteSections.needsReview })
        .from(noteSections)
        .where(eq(noteSections.noteId, note.id))
    : [];

  const flaggedSectionsCount = sections.filter((s) => s.needsReview).length;

  const questions = quiz
    ? await db
        .select({ id: quizQuestions.id, flags: quizQuestions.qualityFlags })
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quiz.id))
    : [];

  const flaggedQuestionsCount = questions.filter(
    (q) => Array.isArray(q.flags) && q.flags.length > 0
  ).length;

  const pendingExtractions = await db
    .select({ id: whiteboardExtractions.id })
    .from(whiteboardExtractions)
    .innerJoin(whiteboardPages, eq(whiteboardPages.id, whiteboardExtractions.pageId))
    .where(
      and(
        eq(whiteboardPages.sessionId, lectureId),
        eq(whiteboardExtractions.needsReview, true),
        isNull(whiteboardExtractions.correctedContent)
      )
    );

  const [{ boardPagesCount }] = await db
    .select({ boardPagesCount: sql<number>`count(*)::int` })
    .from(whiteboardPages)
    .where(eq(whiteboardPages.sessionId, lectureId));

  const [{ enrolledCount }] = await db
    .select({ enrolledCount: sql<number>`count(*)::int` })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.offeringId, lecture.offeringId),
        eq(courseEnrollments.status, "active")
      )
    );

  // Approval history from audit logs
  const [lastApproval] = await db
    .select({
      id: auditLogs.id,
      actorId: auditLogs.actorId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entityType, "lecture"),
        eq(auditLogs.entityId, lectureId),
        eq(auditLogs.action, "lecture.approve")
      )
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);

  const [lastReturn] = await db
    .select({
      id: auditLogs.id,
      actorId: auditLogs.actorId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entityType, "lecture"),
        eq(auditLogs.entityId, lectureId),
        eq(auditLogs.action, "lecture.return")
      )
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);

  let approvalState: ReviewGateStatus["approval"] = { status: "none" };
  if (lecture.l.status === "awaiting_approval") {
    approvalState = { status: "awaiting_approval" };
  } else if (lastReturn && (!lastApproval || lastReturn.createdAt > lastApproval.createdAt)) {
    const [returner] = lastReturn.actorId
      ? await db
          .select({ name: userProfiles.displayName })
          .from(userProfiles)
          .where(eq(userProfiles.userId, lastReturn.actorId))
      : [{ name: "HoD" }];
    const comment = (lastReturn.metadata as { comment?: string } | null)?.comment;
    approvalState = {
      status: "returned",
      returnedBy: returner?.name ?? "HoD",
      returnedAt: lastReturn.createdAt.toISOString(),
      comment,
    };
  } else if (lastApproval) {
    const [approver] = lastApproval.actorId
      ? await db
          .select({ name: userProfiles.displayName })
          .from(userProfiles)
          .where(eq(userProfiles.userId, lastApproval.actorId))
      : [{ name: "HoD" }];
    const comment = (lastApproval.metadata as { comment?: string } | null)?.comment;
    approvalState = {
      status: "approved",
      approvedBy: approver?.name ?? "HoD",
      approvedAt: lastApproval.createdAt.toISOString(),
      comment,
    };
  }

  const blockingReasons: string[] = [];
  if (!note) blockingReasons.push("Detailed notes must be generated before sending.");
  if (flaggedSectionsCount > 0)
    blockingReasons.push(
      `${flaggedSectionsCount} note section(s) require teacher review and confirmation.`
    );
  if (pendingExtractions.length > 0)
    blockingReasons.push(
      `${pendingExtractions.length} board page OCR item(s) are awaiting approval or text description.`
    );
  if (flaggedQuestionsCount > 0)
    blockingReasons.push(
      `${flaggedQuestionsCount} quiz question(s) have quality flags that must be resolved.`
    );

  const canSubmitForApproval =
    blockingReasons.length === 0 &&
    lecture.requireHodApproval &&
    lecture.l.status !== "awaiting_approval" &&
    approvalState.status !== "approved";

  let canSend = blockingReasons.length === 0 && lecture.l.status !== "awaiting_approval";
  if (lecture.requireHodApproval && approvalState.status !== "approved") {
    canSend = false;
    blockingReasons.push("HoD approval is required before this lecture can be sent to students.");
  }

  return {
    canSend,
    canSubmitForApproval,
    requireHodApproval: lecture.requireHodApproval,
    status: lecture.l.status,
    hasNote: !!note,
    sectionsCount: sections.length,
    flaggedSectionsCount,
    hasQuiz: !!quiz,
    questionsCount: questions.length,
    flaggedQuestionsCount,
    boardPagesCount,
    pendingBoardCount: pendingExtractions.length,
    enrolledCount,
    approval: approvalState,
    blockingReasons,
  };
}

/**
 * One-click Send: approve + publish the notes (and quiz, if any) and email every enrolled student
 * a personal link. Re-sending only emails students who haven't been sent a link yet.
 */
export async function publishAndSend(
  user: AuthUser,
  lectureId: string,
  opts: { includeQuiz: boolean }
) {
  const [lecture] = await db
    .select({
      l: lectureSessions,
      code: courses.code,
      ctitle: courses.title,
      institution: institutions.name,
      requireHodApproval: institutions.requireHodApproval,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(institutions, eq(institutions.id, courses.institutionId))
    .where(eq(lectureSessions.id, lectureId));

  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");

  if (lecture.l.status === "awaiting_approval") {
    throw new AppError("CONFLICT", "This lecture is currently awaiting HoD approval.");
  }
  if (!["ready", "published", "ended"].includes(lecture.l.status)) {
    throw new AppError("CONFLICT", "Notes aren't ready to send yet.");
  }

  const { note, quiz } = await currentContent(lectureId);
  if (!note) throw new AppError("CONFLICT", "Generate notes before sending.");

  // Review Gate 1: OCR board extractions awaiting review
  const pendingExtractions = await db
    .select({ id: whiteboardExtractions.id })
    .from(whiteboardExtractions)
    .innerJoin(whiteboardPages, eq(whiteboardPages.id, whiteboardExtractions.pageId))
    .where(
      and(
        eq(whiteboardPages.sessionId, lectureId),
        eq(whiteboardExtractions.needsReview, true),
        isNull(whiteboardExtractions.correctedContent)
      )
    );
  if (pendingExtractions.length > 0) {
    throw new AppError(
      "CONFLICT",
      `${pendingExtractions.length} board page OCR item(s) are awaiting approval or text description.`
    );
  }

  // Review Gate 2: Note sections needing review
  const pendingSections = await db
    .select({ id: noteSections.id })
    .from(noteSections)
    .where(and(eq(noteSections.noteId, note.id), eq(noteSections.needsReview, true)));
  if (pendingSections.length > 0) {
    throw new AppError(
      "CONFLICT",
      `${pendingSections.length} note section(s) require review before sending.`
    );
  }

  // Review Gate 3: Quiz quality flags
  const quizCount = quiz
    ? (
        await db
          .select({ n: sql<number>`count(*)::int` })
          .from(quizQuestions)
          .where(eq(quizQuestions.quizId, quiz.id))
      )[0].n
    : 0;

  if (quiz && opts.includeQuiz && quizCount > 0) {
    const flaggedQuestions = await db
      .select({ id: quizQuestions.id, flags: quizQuestions.qualityFlags })
      .from(quizQuestions)
      .where(
        and(
          eq(quizQuestions.quizId, quiz.id),
          sql`jsonb_array_length(${quizQuestions.qualityFlags}) > 0`
        )
      );
    if (flaggedQuestions.length > 0) {
      throw new AppError(
        "CONFLICT",
        `${flaggedQuestions.length} quiz question(s) have unresolved quality flags.`
      );
    }
  }

  // Review Gate 4: HoD approval if required by institution
  if (lecture.requireHodApproval) {
    const [lastApproval] = await db
      .select({ id: auditLogs.id, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "lecture"),
          eq(auditLogs.entityId, lectureId),
          eq(auditLogs.action, "lecture.approve")
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    const [lastReturn] = await db
      .select({ id: auditLogs.id, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "lecture"),
          eq(auditLogs.entityId, lectureId),
          eq(auditLogs.action, "lecture.return")
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    const isApproved =
      lastApproval && (!lastReturn || lastApproval.createdAt > lastReturn.createdAt);
    if (!isApproved) {
      throw new AppError(
        "CONFLICT",
        "This lecture requires HoD approval before it can be sent to students."
      );
    }
  }

  const [recap] = await db
    .select({ body: noteSections.bodyMarkdown })
    .from(noteSections)
    .where(and(eq(noteSections.noteId, note.id), eq(noteSections.kind, "recap")));

  const students = await db
    .select({ id: users.id, email: users.email, name: userProfiles.displayName })
    .from(courseEnrollments)
    .innerJoin(users, eq(users.id, courseEnrollments.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(
      and(
        eq(courseEnrollments.offeringId, lecture.l.offeringId),
        eq(courseEnrollments.status, "active"),
        eq(users.status, "active")
      )
    );

  const [faculty] = await db
    .select({ name: userProfiles.displayName, email: users.email })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, lecture.l.facultyId));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env().STUDENT_LINK_TTL_DAYS * 86_400_000);

  const emailIds: string[] = [];
  const result = await db.transaction(async (tx) => {
    await tx
      .update(lectureNotes)
      .set({
        status: "published",
        publishedAt: note.publishedAt ?? now,
        approvedAt: note.approvedAt ?? now,
        approvedById: note.approvedById ?? user.id,
      })
      .where(eq(lectureNotes.id, note.id));
    if (quiz && opts.includeQuiz && quizCount > 0) {
      await tx
        .update(quizSets)
        .set({
          status: "published",
          publishedAt: quiz.publishedAt ?? now,
          approvedById: quiz.approvedById ?? user.id,
        })
        .where(eq(quizSets.id, quiz.id));
    }
    await tx.update(flashcards).set({ status: "published" }).where(eq(flashcards.sessionId, lectureId));
    await tx.update(glossaryTerms).set({ status: "published" }).where(eq(glossaryTerms.sessionId, lectureId));
    await tx
      .update(lectureSessions)
      .set({ status: "published", sentAt: lecture.l.sentAt ?? now })
      .where(eq(lectureSessions.id, lectureId));

    const existing = await tx
      .select({ studentId: lectureAccessLinks.studentId })
      .from(lectureAccessLinks)
      .where(eq(lectureAccessLinks.sessionId, lectureId));
    const already = new Set(existing.map((e) => e.studentId));
    let sent = 0;
    for (const s of students) {
      if (already.has(s.id)) continue;
      const token = randomBytes(24).toString("base64url");
      await tx
        .insert(lectureAccessLinks)
        .values({ tokenHash: hashLinkToken(token), sessionId: lectureId, studentId: s.id, expiresAt });
      const link = `${env().APP_URL}/l/${token}`;
      const subject = `${lecture.code}: ${lecture.l.title} — notes${quiz && opts.includeQuiz && quizCount ? " & quiz" : ""}`;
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
            bodyHtml: `<p style="margin:0 0 6px;color:#6b7083;font-size:13px">${escapeHtml(lecture.code)} · ${escapeHtml(lecture.ctitle)} · ${escapeHtml(formatDate(lecture.l.startedAt ?? now))} · ${escapeHtml(formatDuration(lecture.l.activeMs))}</p>
<p style="margin:14px 0;line-height:1.6">Hi ${escapeHtml(s.name?.split(" ")[0] ?? "there")},</p>
<p style="margin:0 0 14px;line-height:1.6">${escapeHtml(recapText)}</p>
<p style="margin:0;line-height:1.6">Your link has the full notes, every slide and board page from class${quizCount && opts.includeQuiz ? `, a ${quizCount}-question practice quiz${quiz?.isRequired ? " (<strong>required</strong>)" : ""}` : ""}, and a place to ask questions about this lecture.</p>`,
            cta: { href: link, label: "Open the lecture" },
            footer: `Sent on behalf of ${faculty?.name ?? "your teacher"}. This link is personal to you — please don't forward it. Notes are generated from the lecture and reviewed by your teacher.`,
          }),
          text: `${lecture.l.title} (${lecture.code})\n\n${recapText}\n\nOpen the lecture: ${link}\n\nThis link is personal to you.`,
        },
        tx
      );
      emailIds.push(id);
      sent++;
    }
    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: "lecture.send",
        entityType: "lecture",
        entityId: lectureId,
        metadata: { recipients: sent, enrolled: students.length },
      },
      tx
    );
    return { sent, enrolled: students.length, alreadySent: already.size };
  });
  await enqueueEmailDelivery(emailIds);
  return result;
}

/**
 * Teacher submits lecture for HoD approval when requireHodApproval is enabled.
 */
export async function submitForApproval(user: AuthUser, lectureId: string) {
  const [lecture] = await db
    .select({
      l: lectureSessions,
      code: courses.code,
      title: courses.title,
      departmentId: courses.departmentId,
      institutionId: courses.institutionId,
      requireHodApproval: institutions.requireHodApproval,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(institutions, eq(institutions.id, courses.institutionId))
    .where(eq(lectureSessions.id, lectureId));

  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (!lecture.requireHodApproval) {
    throw new AppError("CONFLICT", "HoD approval is not required for this institution.");
  }
  if (lecture.l.status === "awaiting_approval") {
    throw new AppError("CONFLICT", "Lecture is already awaiting HoD approval.");
  }

  const { note, quiz } = await currentContent(lectureId);
  if (!note) throw new AppError("CONFLICT", "Generate notes before submitting for approval.");

  // Check gates
  const pendingExtractions = await db
    .select({ id: whiteboardExtractions.id })
    .from(whiteboardExtractions)
    .innerJoin(whiteboardPages, eq(whiteboardPages.id, whiteboardExtractions.pageId))
    .where(
      and(
        eq(whiteboardPages.sessionId, lectureId),
        eq(whiteboardExtractions.needsReview, true),
        isNull(whiteboardExtractions.correctedContent)
      )
    );
  if (pendingExtractions.length > 0) {
    throw new AppError(
      "CONFLICT",
      `${pendingExtractions.length} board page OCR item(s) are awaiting approval or text description.`
    );
  }

  const pendingSections = await db
    .select({ id: noteSections.id })
    .from(noteSections)
    .where(and(eq(noteSections.noteId, note.id), eq(noteSections.needsReview, true)));
  if (pendingSections.length > 0) {
    throw new AppError(
      "CONFLICT",
      `${pendingSections.length} note section(s) require review before submitting.`
    );
  }

  if (quiz) {
    const flaggedQuestions = await db
      .select({ id: quizQuestions.id })
      .from(quizQuestions)
      .where(
        and(
          eq(quizQuestions.quizId, quiz.id),
          sql`jsonb_array_length(${quizQuestions.qualityFlags}) > 0`
        )
      );
    if (flaggedQuestions.length > 0) {
      throw new AppError(
        "CONFLICT",
        `${flaggedQuestions.length} quiz question(s) have quality flags that must be resolved.`
      );
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .update(lectureSessions)
      .set({ status: "awaiting_approval" })
      .where(eq(lectureSessions.id, lectureId));

    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: "lecture.submit_approval",
        entityType: "lecture",
        entityId: lectureId,
        metadata: { submittedById: user.id },
      },
      tx
    );

    // Notify HoD(s) of this branch/institution
    const hodCandidates = await tx
      .select({
        id: users.id,
        departmentId: userProfiles.departmentId,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
      .where(
        and(
          eq(users.institutionId, lecture.institutionId),
          eq(users.status, "active"),
          eq(rolePermissions.permission, "lectures.approve")
        )
      );

    // Filter for department-matching HoD, or fallback to all institution HoDs
    let matchingHods = hodCandidates;
    if (lecture.departmentId) {
      const deptHods = hodCandidates.filter((h) => h.departmentId === lecture.departmentId);
      if (deptHods.length > 0) matchingHods = deptHods;
    }

    const uniqueHodIds = Array.from(new Set(matchingHods.map((h) => h.id)));
    for (const hodId of uniqueHodIds) {
      await tx.insert(notifications).values({
        userId: hodId,
        kind: "lecture_approval_requested",
        title: "Lecture awaiting approval",
        body: `${user.displayName} submitted "${lecture.l.title}" (${lecture.code}) for your approval.`,
        href: `/hod/approvals`,
        link: `/hod/approvals`,
      });
    }
  });

  return { ok: true, status: "awaiting_approval" };
}

/**
 * HoD approves a lecture from /hod/approvals.
 */
export async function approveLecture(user: AuthUser, lectureId: string, comment?: string) {
  if (!user.permissions.includes("lectures.approve")) {
    throw new AppError("FORBIDDEN", "Only Heads of Department can approve lectures.");
  }

  const [lecture] = await db
    .select({
      l: lectureSessions,
      code: courses.code,
      title: courses.title,
      facultyId: lectureSessions.facultyId,
      institutionId: courses.institutionId,
      departmentId: courses.departmentId,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(eq(lectureSessions.id, lectureId));

  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (lecture.institutionId !== user.institutionId) throw new AppError("FORBIDDEN", "Access denied");
  // HoDs may only approve or return lectures from their own branch.
  await assertDepartmentScope(user, lecture.departmentId);

  const [note] = await db
    .select()
    .from(lectureNotes)
    .where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));

  await db.transaction(async (tx) => {
    await tx
      .update(lectureSessions)
      .set({ status: "ready" })
      .where(eq(lectureSessions.id, lectureId));

    if (note) {
      await tx
        .update(lectureNotes)
        .set({
          status: "approved",
          approvedById: user.id,
          approvedAt: new Date(),
        })
        .where(eq(lectureNotes.id, note.id));
    }

    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: "lecture.approve",
        entityType: "lecture",
        entityId: lectureId,
        metadata: { approvedById: user.id, comment },
      },
      tx
    );

    // Notify the teacher
    await tx.insert(notifications).values({
      userId: lecture.facultyId,
      kind: "lecture_approved",
      title: "Lecture approved",
      body: `Your lecture "${lecture.l.title}" (${lecture.code}) was approved by ${user.displayName}.${comment ? ` Note: "${comment}"` : ""} You can now send it to students.`,
      href: `/faculty/lectures/${lectureId}/review`,
      link: `/faculty/lectures/${lectureId}/review`,
    });
  });

  return { ok: true, status: "ready" };
}

/**
 * HoD returns a lecture with comments requesting revisions.
 */
export async function returnLecture(user: AuthUser, lectureId: string, comment: string) {
  if (!user.permissions.includes("lectures.approve")) {
    throw new AppError("FORBIDDEN", "Only Heads of Department can review lectures.");
  }
  const cleanComment = comment?.trim();
  if (!cleanComment) {
    throw new AppError("BAD_REQUEST", "Please provide a reason or comment when returning a lecture.");
  }

  const [lecture] = await db
    .select({
      l: lectureSessions,
      code: courses.code,
      title: courses.title,
      facultyId: lectureSessions.facultyId,
      institutionId: courses.institutionId,
      departmentId: courses.departmentId,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(eq(lectureSessions.id, lectureId));

  if (!lecture) throw new AppError("NOT_FOUND", "Lecture not found");
  if (lecture.institutionId !== user.institutionId) throw new AppError("FORBIDDEN", "Access denied");
  // HoDs may only approve or return lectures from their own branch.
  await assertDepartmentScope(user, lecture.departmentId);

  await db.transaction(async (tx) => {
    await tx
      .update(lectureSessions)
      .set({ status: "ready" })
      .where(eq(lectureSessions.id, lectureId));

    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: "lecture.return",
        entityType: "lecture",
        entityId: lectureId,
        metadata: { returnedById: user.id, comment: cleanComment },
      },
      tx
    );

    await tx.insert(notifications).values({
      userId: lecture.facultyId,
      kind: "lecture_returned",
      title: "Lecture returned for changes",
      body: `${user.displayName} returned "${lecture.l.title}" (${lecture.code}) with feedback: "${cleanComment}"`,
      href: `/faculty/lectures/${lectureId}/review`,
      link: `/faculty/lectures/${lectureId}/review`,
    });
  });

  return { ok: true, status: "ready" };
}

/**
 * HoD approval queue: lists all lectures awaiting approval for the HoD's department/institution.
 */
export async function getApprovalQueue(user: AuthUser) {
  if (!user.permissions.includes("lectures.approve")) {
    throw new AppError("FORBIDDEN", "Access denied");
  }

  const [profile] = await db
    .select({ departmentId: userProfiles.departmentId })
    .from(userProfiles)
    .where(eq(userProfiles.userId, user.id));

  // Base conditions: institution matches, status is awaiting_approval, non-deleted
  const conditions = [
    eq(courses.institutionId, user.institutionId),
    eq(lectureSessions.status, "awaiting_approval"),
    isNull(lectureSessions.deletedAt),
  ];

  if (profile?.departmentId) {
    conditions.push(eq(courses.departmentId, profile.departmentId));
  }

  const rows = await db
    .select({
      id: lectureSessions.id,
      title: lectureSessions.title,
      status: lectureSessions.status,
      startedAt: lectureSessions.startedAt,
      activeMs: lectureSessions.activeMs,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      facultyId: lectureSessions.facultyId,
      facultyName: userProfiles.displayName,
      departmentName: departments.name,
      updatedAt: lectureSessions.updatedAt,
    })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .innerJoin(users, eq(users.id, lectureSessions.facultyId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(...conditions))
    .orderBy(desc(lectureSessions.updatedAt));

  const items = await Promise.all(
    rows.map(async (row) => {
      const { note, quiz } = await currentContent(row.id);
      const [{ sectionsCount }] = note
        ? await db
            .select({ sectionsCount: sql<number>`count(*)::int` })
            .from(noteSections)
            .where(eq(noteSections.noteId, note.id))
        : [{ sectionsCount: 0 }];
      const [{ questionsCount }] = quiz
        ? await db
            .select({ questionsCount: sql<number>`count(*)::int` })
            .from(quizQuestions)
            .where(eq(quizQuestions.quizId, quiz.id))
        : [{ questionsCount: 0 }];
      const [{ boardPagesCount }] = await db
        .select({ boardPagesCount: sql<number>`count(*)::int` })
        .from(whiteboardPages)
        .where(eq(whiteboardPages.sessionId, row.id));

      const [submission] = await db
        .select({ createdAt: auditLogs.createdAt })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, "lecture"),
            eq(auditLogs.entityId, row.id),
            eq(auditLogs.action, "lecture.submit_approval")
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(1);

      return {
        ...row,
        startedAt: row.startedAt?.toISOString() ?? null,
        submittedAt: submission?.createdAt?.toISOString() ?? row.updatedAt?.toISOString() ?? null,
        sectionsCount,
        questionsCount,
        boardPagesCount,
      };
    })
  );

  return items;
}

export async function unpublishLecture(user: AuthUser, lectureId: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(lectureSessions)
      .set({ status: "ready" })
      .where(and(eq(lectureSessions.id, lectureId), eq(lectureSessions.status, "published")));
    await tx.update(lectureNotes).set({ status: "unpublished" }).where(eq(lectureNotes.sessionId, lectureId));
    await tx.update(flashcards).set({ status: "unpublished" }).where(eq(flashcards.sessionId, lectureId));
    await tx.update(glossaryTerms).set({ status: "unpublished" }).where(eq(glossaryTerms.sessionId, lectureId));
    await tx
      .update(quizSets)
      .set({ status: "unpublished" })
      .where(and(eq(quizSets.sessionId, lectureId), eq(quizSets.status, "published")));
    await audit(
      {
        institutionId: user.institutionId,
        actorId: user.id,
        action: "lecture.unpublish",
        entityType: "lecture",
        entityId: lectureId,
      },
      tx
    );
  });
}

/* --------------------------------- Student access --------------------------------- */

export type StudentAccess = { lectureId: string; studentId: string; via: "link" | "portal"; linkId?: string };

/**
 * Resolve a personal link token. Records the open.
 * Returns null if invalid, expired, revoked, student inactive, or lecture NOT published.
 */
export async function resolveLinkToken(
  token: string,
  opts: { recordOpen: boolean } = { recordOpen: false }
): Promise<StudentAccess | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [link] = await db
    .select()
    .from(lectureAccessLinks)
    .where(
      and(
        eq(lectureAccessLinks.tokenHash, hashLinkToken(token)),
        isNull(lectureAccessLinks.revokedAt),
        gt(lectureAccessLinks.expiresAt, new Date())
      )
    );
  if (!link) return null;
  const [student] = await db.select({ status: users.status }).from(users).where(eq(users.id, link.studentId));
  if (!student || student.status !== "active") return null;

  // Strict enforcement: Students see published, non-deleted lectures only
  const [lecture] = await db
    .select({ status: lectureSessions.status, deletedAt: lectureSessions.deletedAt })
    .from(lectureSessions)
    .where(eq(lectureSessions.id, link.sessionId));

  if (!lecture || lecture.status !== "published" || lecture.deletedAt !== null) {
    return null;
  }

  if (opts.recordOpen) {
    await db
      .update(lectureAccessLinks)
      .set({
        openCount: sql`${lectureAccessLinks.openCount} + 1`,
        firstOpenedAt: link.firstOpenedAt ?? new Date(),
        lastOpenedAt: new Date(),
      })
      .where(eq(lectureAccessLinks.id, link.id));
  }
  return { lectureId: link.sessionId, studentId: link.studentId, via: "link", linkId: link.id };
}
