import { generators } from "@lecturelens/ai/generation";
import { loadLectureSources } from "./sources";
﻿import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@lecturelens/db";
import {
  flashcards,
  glossaryTerms,
  lectureNotes,
  noteRevisions,
  noteSections,
  quizAttempts,
  quizOptions,
  quizQuestions,
  quizSets,
  whiteboardExtractions,
  whiteboardPages,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { AppError } from "../errors";
import { latestSnapshots } from "./board";
import { questionFlags } from "./processing";

export async function getReviewContent(lectureId: string) {
  const [note] = await db.select().from(lectureNotes).where(and(eq(lectureNotes.sessionId, lectureId), eq(lectureNotes.style, "detailed")));
  const sections = note ? await db.select().from(noteSections).where(eq(noteSections.noteId, note.id)).orderBy(asc(noteSections.position)) : [];
  const [quiz] = await db.select().from(quizSets).where(and(eq(quizSets.sessionId, lectureId), ne(quizSets.status, "archived"))).orderBy(desc(quizSets.createdAt)).limit(1);
  const questions = quiz ? await db.select().from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id)).orderBy(asc(quizQuestions.position)) : [];
  const options = questions.length ? await db.select().from(quizOptions).where(inArray(quizOptions.questionId, questions.map((q) => q.id))).orderBy(asc(quizOptions.position)) : [];
  const [{ attempts }] = quiz ? await db.select({ attempts: sql<number>`count(*)::int` }).from(quizAttempts).where(eq(quizAttempts.quizId, quiz.id)) : [{ attempts: 0 }];
  const pages = await db.select({ id: whiteboardPages.id, position: whiteboardPages.position, title: whiteboardPages.title }).from(whiteboardPages).where(eq(whiteboardPages.sessionId, lectureId)).orderBy(asc(whiteboardPages.position));
  const extractions = pages.length ? await db.select().from(whiteboardExtractions).where(inArray(whiteboardExtractions.pageId, pages.map((p) => p.id))) : [];
  const snapByPage = new Map(pages.length ? (await latestSnapshots(lectureId)).map((s) => [s.pageId, s.fileAssetId]) : []);
  const revisions = note ? await db.select({ id: noteRevisions.id, revision: noteRevisions.revision, summary: noteRevisions.summary, createdAt: noteRevisions.createdAt }).from(noteRevisions).where(eq(noteRevisions.noteId, note.id)).orderBy(desc(noteRevisions.createdAt)).limit(20) : [];

  return {
    note: note ? { id: note.id, status: note.status, revision: note.revision, approvedAt: note.approvedAt?.toISOString() ?? null } : null,
    sections: sections.map((s) => ({ id: s.id, kind: s.kind, heading: s.heading, body: s.bodyMarkdown, additional: s.isAdditionalAi, needsReview: s.needsReview, confidence: s.confidence, refs: s.sourceRefs, updatedAt: s.updatedAt.toISOString() })),
    quiz: quiz
      ? {
          id: quiz.id,
          status: quiz.status,
          required: quiz.isRequired,
          attemptsAllowed: quiz.attemptsAllowed,
          timeLimitSec: quiz.timeLimitSec,
          revealPolicy: quiz.revealPolicy,
          shuffleQuestions: quiz.shuffleQuestions,
          shuffleOptions: quiz.shuffleOptions,
          availableUntil: quiz.availableUntil?.toISOString() ?? null,
          attempts,
          provider: (quiz.generationConfig as { provider?: string } | null)?.provider ?? null,
        }
      : null,
    questions: questions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      explanation: q.explanation,
      difficulty: q.difficulty,
      topic: q.topic,
      kind: (q.answerSpec as { kind?: string } | null)?.kind ?? null,
      accepted: (q.answerSpec as { accepted?: string[] } | null)?.accepted ?? [],
      flags: q.qualityFlags,
      refs: q.sourceRefs,
      options: options.filter((o) => o.questionId === q.id).map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
    })),
    extractions: extractions.map((e) => ({ id: e.id, pageId: e.pageId, page: (pages.find((p) => p.id === e.pageId)?.position ?? 0) + 1, kind: e.kind, provider: e.provider, content: e.correctedContent ?? e.content, needsReview: e.needsReview && !e.correctedContent, imageAssetId: snapByPage.get(e.pageId) ?? null, pageTitle: pages.find((p) => p.id === e.pageId)?.title ?? null })),
    revisions: revisions.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}

export type ReviewContent = Awaited<ReturnType<typeof getReviewContent>>;

/** Edit a note section. Generated text is versioned; the transcript/board/audio are never touched. */
export async function updateSection(user: AuthUser, lectureId: string, sectionId: string, input: { heading: string; body: string }) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ s: noteSections, note: lectureNotes })
      .from(noteSections)
      .innerJoin(lectureNotes, eq(lectureNotes.id, noteSections.noteId))
      .where(and(eq(noteSections.id, sectionId), eq(lectureNotes.sessionId, lectureId)));
    if (!row) throw new AppError("NOT_FOUND", "Section not found");
    const all = await tx.select().from(noteSections).where(eq(noteSections.noteId, row.note.id)).orderBy(asc(noteSections.position));
    await tx.insert(noteRevisions).values({ noteId: row.note.id, revision: row.note.revision, snapshot: all, summary: `Edited â€œ${row.s.heading}â€`, editedById: user.id }).onConflictDoNothing();
    await tx.update(lectureNotes).set({ revision: row.note.revision + 1 }).where(eq(lectureNotes.id, row.note.id));
    const [updated] = await tx.update(noteSections).set({ heading: input.heading, bodyMarkdown: input.body, needsReview: false }).where(eq(noteSections.id, sectionId)).returning();
    return updated;
  });
}

export async function describeExtraction(lectureId: string, extractionId: string, content: string, user: AuthUser) {
  const [row] = await db
    .select({ id: whiteboardExtractions.id })
    .from(whiteboardExtractions)
    .innerJoin(whiteboardPages, eq(whiteboardPages.id, whiteboardExtractions.pageId))
    .where(and(eq(whiteboardExtractions.id, extractionId), eq(whiteboardPages.sessionId, lectureId)));
  if (!row) throw new AppError("NOT_FOUND", "Not found");
  await db.update(whiteboardExtractions).set({ correctedContent: content, needsReview: false, reviewedById: user.id }).where(eq(whiteboardExtractions.id, extractionId));
}

export const questionEditSchema = z.object({
  prompt: z.string().trim().min(5).max(2000),
  explanation: z.string().trim().max(3000),
  difficulty: z.enum(["easy", "medium", "hard"]),
  topic: z.string().trim().max(120).nullable(),
  accepted: z.array(z.string().trim().min(1).max(200)).max(10),
  options: z.array(z.object({ text: z.string().trim().min(1).max(500), isCorrect: z.boolean() })).max(8),
});

async function quizForQuestion(lectureId: string, questionId: string) {
  const [row] = await db
    .select({ q: quizQuestions, quiz: quizSets })
    .from(quizQuestions)
    .innerJoin(quizSets, eq(quizSets.id, quizQuestions.quizId))
    .where(and(eq(quizQuestions.id, questionId), eq(quizSets.sessionId, lectureId)));
  if (!row) throw new AppError("NOT_FOUND", "Question not found");
  return row;
}

export async function updateQuestion(lectureId: string, questionId: string, input: z.infer<typeof questionEditSchema>) {
  const { q } = await quizForQuestion(lectureId, questionId);
  const flags = questionFlags({ type: q.type, prompt: input.prompt, explanation: input.explanation, options: input.options, accepted: input.accepted, sourceCount: q.sourceRefs.length }).filter((f) => !f.startsWith("No source"));
  await db.transaction(async (tx) => {
    await tx
      .update(quizQuestions)
      .set({ prompt: input.prompt, explanation: input.explanation, difficulty: input.difficulty, topic: input.topic, answerSpec: { ...((q.answerSpec as object) ?? {}), accepted: input.accepted }, qualityFlags: flags, needsReview: flags.length > 0 })
      .where(eq(quizQuestions.id, questionId));
    if (["mcq_single", "mcq_multi", "true_false"].includes(q.type)) {
      await tx.delete(quizOptions).where(eq(quizOptions.questionId, questionId));
      if (input.options.length) await tx.insert(quizOptions).values(input.options.map((o, i) => ({ questionId, position: i, text: o.text, isCorrect: o.isCorrect })));
    }
  });
  return { flags };
}

export async function deleteQuestion(lectureId: string, questionId: string) {
  const { quiz } = await quizForQuestion(lectureId, questionId);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(quizAttempts).where(eq(quizAttempts.quizId, quiz.id));
  if (n) throw new AppError("CONFLICT", "Students have already attempted this quiz; questions can't be removed.");
  await db.delete(quizQuestions).where(eq(quizQuestions.id, questionId));
}

export const quizSettingsSchema = z.object({
  required: z.boolean(),
  attemptsAllowed: z.number().int().min(1).max(20),
  timeLimitMin: z.number().int().min(0).max(240).nullable(),
  revealPolicy: z.enum(["never", "after_submit", "after_close"]),
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
  availableUntil: z.iso.datetime({ local: true }).nullable().or(z.literal("")).transform((v) => v || null),
});

export async function updateQuizSettings(lectureId: string, quizId: string, input: z.infer<typeof quizSettingsSchema>) {
  const res = await db
    .update(quizSets)
    .set({
      isRequired: input.required,
      attemptsAllowed: input.attemptsAllowed,
      timeLimitSec: input.timeLimitMin ? input.timeLimitMin * 60 : null,
      revealPolicy: input.revealPolicy,
      shuffleQuestions: input.shuffleQuestions,
      shuffleOptions: input.shuffleOptions,
      availableUntil: input.availableUntil ? new Date(input.availableUntil) : null,
    })
    .where(and(eq(quizSets.id, quizId), eq(quizSets.sessionId, lectureId)))
    .returning({ id: quizSets.id });
  if (!res.length) throw new AppError("NOT_FOUND", "Quiz not found");
}

/* ----------------------------- Flashcards & glossary ----------------------------- */

export async function getStudyAids(lectureId: string) {
  const [cards, terms] = await Promise.all([
    db.select().from(flashcards).where(eq(flashcards.sessionId, lectureId)).orderBy(asc(flashcards.position)),
    db.select().from(glossaryTerms).where(eq(glossaryTerms.sessionId, lectureId)).orderBy(asc(glossaryTerms.term)),
  ]);
  return {
    flashcards: cards.map((c) => ({ id: c.id, front: c.front, back: c.back })),
    glossary: terms.map((t) => ({ id: t.id, term: t.term, definition: t.definition })),
  };
}

export const aidSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flashcard"), id: z.uuid().optional(), front: z.string().trim().min(1).max(500), back: z.string().trim().min(1).max(2000) }),
  z.object({ kind: z.literal("glossary"), id: z.uuid().optional(), term: z.string().trim().min(1).max(200), definition: z.string().trim().min(1).max(2000) }),
]);

export async function saveAid(lectureId: string, input: z.infer<typeof aidSchema>) {
  if (input.kind === "flashcard") {
    if (input.id) {
      const r = await db.update(flashcards).set({ front: input.front, back: input.back }).where(and(eq(flashcards.id, input.id), eq(flashcards.sessionId, lectureId))).returning({ id: flashcards.id });
      if (!r.length) throw new AppError("NOT_FOUND", "Flashcard not found");
      return r[0];
    }
    const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${flashcards.position}) + 1, 0)::int` }).from(flashcards).where(eq(flashcards.sessionId, lectureId));
    const [row] = await db.insert(flashcards).values({ sessionId: lectureId, position: n, front: input.front, back: input.back }).returning({ id: flashcards.id });
    return row;
  }
  if (input.id) {
    const r = await db.update(glossaryTerms).set({ term: input.term, definition: input.definition }).where(and(eq(glossaryTerms.id, input.id), eq(glossaryTerms.sessionId, lectureId))).returning({ id: glossaryTerms.id });
    if (!r.length) throw new AppError("NOT_FOUND", "Term not found");
    return r[0];
  }
  const [row] = await db
    .insert(glossaryTerms)
    .values({ sessionId: lectureId, term: input.term, definition: input.definition })
    .onConflictDoUpdate({ target: [glossaryTerms.sessionId, glossaryTerms.term], set: { definition: input.definition } })
    .returning({ id: glossaryTerms.id });
  return row;
}

export async function deleteAid(lectureId: string, kind: "flashcard" | "glossary", id: string) {
  if (kind === "flashcard") await db.delete(flashcards).where(and(eq(flashcards.id, id), eq(flashcards.sessionId, lectureId)));
  else await db.delete(glossaryTerms).where(and(eq(glossaryTerms.id, id), eq(glossaryTerms.sessionId, lectureId)));
}

export async function regenerateSingleQuestion(lectureId: string, questionId: string) {
  const { q, quiz } = await quizForQuestion(lectureId, questionId);
  const existing = await db.select({ p: quizQuestions.prompt }).from(quizQuestions).where(eq(quizQuestions.quizId, quiz.id));
  const avoid = existing.map((x) => x.p);
  const src = await loadLectureSources(lectureId);
  const { output } = await generators().generateQuiz(src, { count: 1, avoid });
  const newQ = output.questions[0];
  if (!newQ) throw new AppError("BAD_REQUEST", "Could not generate a replacement question.");

  return db.transaction(async (tx) => {
    await tx.delete(quizOptions).where(eq(quizOptions.questionId, questionId));
    await tx
      .update(quizQuestions)
      .set({
        type: newQ.type,
        prompt: newQ.prompt,
        answerSpec: { kind: newQ.kind, accepted: newQ.acceptedAnswers },
        explanation: newQ.explanation,
        difficulty: newQ.difficulty,
        topic: newQ.topic,
        qualityFlags: [],
        needsReview: false,
      })
      .where(eq(quizQuestions.id, questionId));
    if (newQ.options.length) {
      await tx.insert(quizOptions).values(
        newQ.options.map((o, j) => ({
          questionId,
          position: j,
          text: o.text,
          isCorrect: o.correct,
        }))
      );
    }
    return { id: questionId, prompt: newQ.prompt };
  });
}

export async function reorderQuestions(lectureId: string, questionIds: string[]) {
  if (!questionIds.length) return;
  const { quiz } = await quizForQuestion(lectureId, questionIds[0]);
  await db.transaction(async (tx) => {
    for (let pos = 0; pos < questionIds.length; pos++) {
      await tx
        .update(quizQuestions)
        .set({ position: pos })
        .where(and(eq(quizQuestions.id, questionIds[pos]), eq(quizQuestions.quizId, quiz.id)));
    }
  });
}

export async function approveQuestion(lectureId: string, questionId: string) {
  await quizForQuestion(lectureId, questionId);
  await db
    .update(quizQuestions)
    .set({ needsReview: false, qualityFlags: [] })
    .where(eq(quizQuestions.id, questionId));
}

export async function approveSection(lectureId: string, sectionId: string) {
  const [row] = await db
    .select({ s: noteSections })
    .from(noteSections)
    .innerJoin(lectureNotes, eq(lectureNotes.id, noteSections.noteId))
    .where(and(eq(noteSections.id, sectionId), eq(lectureNotes.sessionId, lectureId)));
  if (!row) throw new AppError("NOT_FOUND", "Section not found");
  await db
    .update(noteSections)
    .set({ needsReview: false })
    .where(eq(noteSections.id, sectionId));
}

export async function approveExtraction(lectureId: string, extractionId: string) {
  const [row] = await db
    .select({ id: whiteboardExtractions.id })
    .from(whiteboardExtractions)
    .innerJoin(whiteboardPages, eq(whiteboardPages.id, whiteboardExtractions.pageId))
    .where(and(eq(whiteboardExtractions.id, extractionId), eq(whiteboardPages.sessionId, lectureId)));
  if (!row) throw new AppError("NOT_FOUND", "Extraction not found");
  await db
    .update(whiteboardExtractions)
    .set({ needsReview: false })
    .where(eq(whiteboardExtractions.id, extractionId));
}
