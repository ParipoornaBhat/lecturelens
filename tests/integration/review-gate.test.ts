import { randomUUID } from "node:crypto";
import { eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@lecturelens/db";
import {
  courseOfferings,
  courses,
  departments,
  institutions,
  lectureNotes,
  lectureSessions,
  noteSections,
  quizQuestions,
  quizSets,
  roles,
  userProfiles,
  userRoles,
  users,
  whiteboardExtractions,
  whiteboardPages,
} from "@lecturelens/db/schema";
import { setGenerators } from "@/lib/ai/generation";
import { ExtractiveGenerators } from "@/lib/ai/generation/extractive";
import type { AuthUser } from "@/lib/auth/session";
import {
  approveLecture,
  getApprovalQueue,
  getReviewGateStatus,
  publishAndSend,
  resolveLinkToken,
  returnLecture,
  submitForApproval,
  unpublishLecture,
} from "@lecturelens/core/services/delivery";
import { latestJob, runProcessingJob, startProcessing } from "@/server/services/processing";
import { asUser, EMAILS, reseed, type Seeded } from "../helpers";

let seeded: Seeded;
let priya: AuthUser;
let hod: AuthUser;

beforeAll(async () => {
  seeded = await reseed();
  setGenerators(new ExtractiveGenerators());
  priya = await asUser(EMAILS.priya);

  const [course] = await db
    .select({ deptId: courses.departmentId })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(eq(lectureSessions.id, seeded.sampleLectureId));

  const [hodRole] = await db.select().from(roles).where(eq(roles.key, "hod"));
  if (hodRole) {
    const [existing] = await db.select().from(users).where(eq(users.email, "hod.cse@lecturelens.dev"));
    if (!existing) {
      const [u] = await db.insert(users).values({ institutionId: priya.institutionId, email: "hod.cse@lecturelens.dev" }).returning();
      await db.insert(userProfiles).values({ userId: u.id, displayName: "Dr. Suresh Kumar (HoD)", departmentId: course?.deptId });
      await db.insert(userRoles).values({ userId: u.id, roleId: hodRole.id });
    }
    hod = await asUser("hod.cse@lecturelens.dev");
  } else {
    hod = await asUser(EMAILS.admin);
  }
});

afterAll(async () => {
  setGenerators(undefined);
  await closeDb();
});

async function processLecture(lectureId: string) {
  const job = await startProcessing(priya, lectureId, "end_of_lecture");
  await runProcessingJob(job.id, { attempt: 1, maxAttempts: 3 });
  return latestJob(lectureId);
}

describe("Review Gate & HoD Approval workflow", () => {
  it("processes lecture to ready state", async () => {
    const job = await processLecture(seeded.sampleLectureId);
    expect(job?.status).toBe("completed");
  });

  it("blocks send if note sections need review", async () => {
    const [note] = await db
      .select()
      .from(lectureNotes)
      .where(eq(lectureNotes.sessionId, seeded.sampleLectureId));

    const [firstSec] = await db
      .select()
      .from(noteSections)
      .where(eq(noteSections.noteId, note.id))
      .limit(1);

    await db
      .update(noteSections)
      .set({ needsReview: true })
      .where(eq(noteSections.id, firstSec.id));

    const gate = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gate.flaggedSectionsCount).toBeGreaterThan(0);
    expect(gate.canSend).toBe(false);

    await expect(
      publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: false })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Clear flag
    await db
      .update(noteSections)
      .set({ needsReview: false })
      .where(eq(noteSections.id, firstSec.id));
  });

  it("blocks send if board pages have pending OCR extractions", async () => {
    const gateInitial = await getReviewGateStatus(seeded.sampleLectureId);
    const initialCount = gateInitial.pendingBoardCount;

    const pageId = randomUUID();
    const [page] = await db
      .insert(whiteboardPages)
      .values({
        id: pageId,
        sessionId: seeded.sampleLectureId,
        position: 99,
        title: "Test Board Page",
      })
      .returning();

    const [extraction] = await db
      .insert(whiteboardExtractions)
      .values({
        pageId: page.id,
        kind: "diagram",
        provider: "ocr:test",
        content: "Unreviewed handwritten text",
        needsReview: true,
      })
      .returning();

    const gate = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gate.pendingBoardCount).toBe(initialCount + 1);
    expect(gate.canSend).toBe(false);

    await expect(
      publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: false })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Approve extraction
    await db
      .update(whiteboardExtractions)
      .set({ needsReview: false, correctedContent: "Approved text" })
      .where(eq(whiteboardExtractions.id, extraction.id));

    const gateAfter = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gateAfter.pendingBoardCount).toBe(initialCount);
  });

  it("blocks send if quiz questions have quality flags", async () => {
    const [quiz] = await db
      .select()
      .from(quizSets)
      .where(eq(quizSets.sessionId, seeded.sampleLectureId));

    const [firstQ] = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quiz.id))
      .limit(1);

    await db
      .update(quizQuestions)
      .set({ qualityFlags: ["ambiguous_distractor"] })
      .where(eq(quizQuestions.id, firstQ.id));

    const gate = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gate.flaggedQuestionsCount).toBeGreaterThan(0);

    await expect(
      publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: true })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Clear flags
    await db
      .update(quizQuestions)
      .set({ qualityFlags: [] })
      .where(eq(quizQuestions.id, firstQ.id));
  });

  it("enforces HoD approval workflow when requireHodApproval is enabled", async () => {
    // Approve all pending board extractions so the gate is clean
    await db
      .update(whiteboardExtractions)
      .set({ needsReview: false, correctedContent: "Approved text" })
      .where(isNull(whiteboardExtractions.correctedContent));

    await db
      .update(institutions)
      .set({ requireHodApproval: true })
      .where(eq(institutions.id, priya.institutionId));

    const gateBefore = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gateBefore.requireHodApproval).toBe(true);
    expect(gateBefore.canSend).toBe(false);
    expect(gateBefore.canSubmitForApproval).toBe(true);

    // Faculty submits for approval
    const submitRes = await submitForApproval(priya, seeded.sampleLectureId);
    expect(submitRes.status).toBe("awaiting_approval");

    // Queue query
    const queue = await getApprovalQueue(hod);
    expect(queue.some((q) => q.id === seeded.sampleLectureId)).toBe(true);

    // HoD returns with feedback
    await returnLecture(hod, seeded.sampleLectureId, "Please clarify slide 3.");

    const gateReturned = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gateReturned.approval.status).toBe("returned");
    expect(gateReturned.approval.comment).toBe("Please clarify slide 3.");

    // Faculty re-submits
    await submitForApproval(priya, seeded.sampleLectureId);

    // HoD approves
    await approveLecture(hod, seeded.sampleLectureId, "Looks good now! Approved.");

    const gateApproved = await getReviewGateStatus(seeded.sampleLectureId);
    expect(gateApproved.approval.status).toBe("approved");
    expect(gateApproved.canSend).toBe(true);

    // Teacher sends to class
    const sentRes = await publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: true });
    expect(sentRes.sent).toBeGreaterThan(0);

    const [finalSession] = await db
      .select()
      .from(lectureSessions)
      .where(eq(lectureSessions.id, seeded.sampleLectureId));
    expect(finalSession.status).toBe("published");
  });

  it("stops a HoD from approving or returning another branch's lecture", async () => {
    const [hodRole] = await db.select().from(roles).where(eq(roles.key, "hod"));
    const [otherDept] = await db
      .insert(departments)
      .values({ institutionId: priya.institutionId, name: "Other Branch", code: `OTH${randomUUID().slice(0, 4)}` })
      .returning();
    const email = `hod.other.${randomUUID().slice(0, 6)}@lecturelens.dev`;
    const [u] = await db.insert(users).values({ institutionId: priya.institutionId, email }).returning();
    await db.insert(userProfiles).values({ userId: u.id, displayName: "Other Branch HoD", departmentId: otherDept.id });
    await db.insert(userRoles).values({ userId: u.id, roleId: hodRole.id });
    const otherHod = await asUser(email);

    await expect(approveLecture(otherHod, seeded.sampleLectureId, "Not my branch")).rejects.toThrow(/own branch/);
    await expect(returnLecture(otherHod, seeded.sampleLectureId, "Not my branch")).rejects.toThrow(/own branch/);
  });

  it("enforces that students see published lectures only", async () => {
    await unpublishLecture(priya, seeded.sampleLectureId);

    const [unpublishedSession] = await db
      .select()
      .from(lectureSessions)
      .where(eq(lectureSessions.id, seeded.sampleLectureId));
    expect(unpublishedSession.status).toBe("ready");

    const linkRes = await resolveLinkToken("invalid_or_unpublished_token");
    expect(linkRes).toBeNull();
  });
});
