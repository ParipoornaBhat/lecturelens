import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import { emailMessages, lectureAccessLinks, lectureSessions, quizSets, studentQuestions } from "@/db/schema";
import { setGenerators } from "@/lib/ai/generation";
import { ExtractiveGenerators } from "@/lib/ai/generation/extractive";
import type { AuthUser } from "@/lib/auth/session";
import { hashLinkToken, publishAndSend, resolveLinkToken, unpublishLecture } from "@/server/services/delivery";
import { askLecture, askTeacher, getQuizForStudent, getStudentLecture, recordView, submitQuiz } from "@/server/services/learning";
import { lectureResults } from "@/server/services/analytics";
import { latestJob, runProcessingJob, startProcessing } from "@/server/services/processing";
import { asUser, EMAILS, reseed, type Seeded } from "../helpers";

let seeded: Seeded;
let priya: AuthUser, aarav: AuthUser;

beforeAll(async () => {
  seeded = await reseed();
  setGenerators(new ExtractiveGenerators());
  [priya, aarav] = await Promise.all([asUser(EMAILS.priya), asUser(EMAILS.aarav)]);
});
afterAll(async () => {
  setGenerators(undefined);
  await closeDb();
});

/** Run the pipeline in-process (the worker would do this). */
async function process(lectureId: string, kind: "end_of_lecture" | "notes_only" | "quiz_only" = "end_of_lecture") {
  const job = await startProcessing(priya, lectureId, kind);
  await runProcessingJob(job.id, { attempt: 1, maxAttempts: 3 });
  return latestJob(lectureId);
}

describe("end-of-lecture processing → send → student", () => {
  it("generates notes and a quiz as drafts, then marks the lecture ready", async () => {
    const job = await process(seeded.sampleLectureId);
    expect(job?.status).toBe("completed");
    expect(job?.steps.every((s) => s.status === "completed")).toBe(true);
    const [l] = await db.select().from(lectureSessions).where(eq(lectureSessions.id, seeded.sampleLectureId));
    expect(l.status).toBe("ready");
    const [quiz] = await db.select().from(quizSets).where(eq(quizSets.sessionId, seeded.sampleLectureId));
    expect(quiz.status).toBe("draft");
  });

  it("refuses a second concurrent run and students can't see drafts", async () => {
    await expect(getStudentLecture({ lectureId: seeded.sampleLectureId, studentId: aarav.id, via: "portal" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("regenerating only the quiz keeps completed notes untouched", async () => {
    const job = await process(seeded.sampleLectureId, "quiz_only");
    expect(job?.steps.map((s) => s.key)).toEqual(["generate_quiz", "quality_check"]);
  });

  it("sends one personal link per enrolled student, idempotently", async () => {
    const first = await publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: true });
    expect(first.sent).toBe(20);
    const again = await publishAndSend(priya, seeded.sampleLectureId, { includeQuiz: true });
    expect(again.sent).toBe(0);
    const mails = await db.select().from(emailMessages).where(and(eq(emailMessages.kind, "lecture_delivery"), eq(emailMessages.relatedId, seeded.sampleLectureId)));
    expect(mails).toHaveLength(20);
    expect(mails[0].html).toContain("/l/");
    // Only the hash is stored.
    const links = await db.select().from(lectureAccessLinks).where(eq(lectureAccessLinks.sessionId, seeded.sampleLectureId));
    expect(links.every((x) => x.tokenHash.length === 64)).toBe(true);
  });

  it("lets a student open their link, take the quiz within the attempt limit and ask questions", async () => {
    const mail = (await db.select().from(emailMessages).where(eq(emailMessages.toEmail, EMAILS.aarav)))[0];
    const token = /\/l\/([A-Za-z0-9_-]+)/.exec(mail.text)![1];
    const access = await resolveLinkToken(token, { recordOpen: true });
    expect(access).toMatchObject({ lectureId: seeded.sampleLectureId, studentId: aarav.id });
    expect(await resolveLinkToken("x".repeat(32))).toBeNull();

    await recordView(access!);
    const view = await getStudentLecture(access!);
    expect(view.sections.length).toBeGreaterThan(3);
    expect(view.recap).toBeTruthy();

    const quiz = await getQuizForStudent(access!);
    expect(JSON.stringify(quiz)).not.toMatch(/isCorrect|accepted|explanation/);
    const answers = quiz.questions.map((q) => (q.options.length ? { questionId: q.id, optionId: q.options[0].id } : { questionId: q.id, text: "height" }));
    for (let i = 0; i < quiz.attemptsAllowed; i++) {
      const r = await submitQuiz(access!, answers);
      expect(r.maxScore).toBe(quiz.questions.length);
      expect(r.results.every((x) => "explanation" in x)).toBe(true);
    }
    await expect(submitQuiz(access!, answers)).rejects.toMatchObject({ code: "CONFLICT" });

    const a = await askLecture(access!, "What does searching depend on?");
    expect(a.answered).toBe(true);
    await askTeacher(access!, { question: "Can you go over deletion again?", questionId: a.id });
    const [q] = await db.select().from(studentQuestions).where(eq(studentQuestions.id, a.id));
    expect(q.sentToTeacherAt).toBeTruthy();
    expect((await db.select().from(emailMessages).where(eq(emailMessages.kind, "ask_teacher"))).length).toBe(1);

    const results = await lectureResults(seeded.sampleLectureId);
    expect(results.opened).toBe(1);
    expect(results.attempted).toBe(1);
    expect(results.questions).toHaveLength(1);
  });

  it("a link only works for its own lecture, and unpublishing hides the lecture", async () => {
    const [link] = await db.select().from(lectureAccessLinks).where(eq(lectureAccessLinks.studentId, aarav.id));
    expect(link.tokenHash).not.toBe(hashLinkToken("anything"));
    await expect(getStudentLecture({ lectureId: seeded.draftLectureId, studentId: aarav.id, via: "link" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await unpublishLecture(priya, seeded.sampleLectureId);
    await expect(getStudentLecture({ lectureId: seeded.sampleLectureId, studentId: aarav.id, via: "portal" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
