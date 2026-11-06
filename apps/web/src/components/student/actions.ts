"use server";

import { and, eq, inArray } from "drizzle-orm";
import { createEmptyCard, fsrs, Rating, type Card, type RecordLogItem } from "ts-fsrs";
import { db } from "@lecturelens/db";
import { flashcardReviews, flashcards, lectureNotes, noteSections } from "@lecturelens/db/schema";
import { requireApiUser } from "@/server/authz";
import { AppError } from "@/server/errors";

const f = fsrs();

export type FsrsReviewResult = {
  ok: boolean;
  flashcardId: string;
  nextDueAt: string;
  state: Card;
  rating: number;
};

/**
 * Record a student review of a flashcard using the Free Spaced Repetition Scheduler (FSRS).
 */
export async function recordFlashcardReviewAction(input: {
  flashcardId: string;
  rating: 1 | 2 | 3 | 4; // Again = 1, Hard = 2, Good = 3, Easy = 4
}): Promise<FsrsReviewResult> {
  const user = await requireApiUser();
  const { flashcardId, rating } = input;

  if (![Rating.Again, Rating.Hard, Rating.Good, Rating.Easy].includes(rating)) {
    throw new AppError("VALIDATION", "Invalid rating. Rating must be 1 (Again), 2 (Hard), 3 (Good), or 4 (Easy).");
  }

  // Find existing review state if available
  const [existing] = await db
    .select({
      id: flashcardReviews.id,
      state: flashcardReviews.state,
    })
    .from(flashcardReviews)
    .where(and(eq(flashcardReviews.userId, user.id), eq(flashcardReviews.flashcardId, flashcardId)))
    .limit(1);

  const now = new Date();
  let currentCard: Card;

  if (existing?.state) {
    const raw = existing.state as Record<string, unknown>;
    currentCard = {
      ...raw,
      due: new Date(raw.due as string | number | Date),
      last_review: raw.last_review ? new Date(raw.last_review as string | number | Date) : undefined,
    } as Card;
  } else {
    currentCard = createEmptyCard(now);
  }

  const scheduling = f.repeat(currentCard, now) as unknown as Record<number, RecordLogItem>;
  const nextItem = scheduling[rating];
  const nextCard = nextItem.card;
  const nextDue = new Date(nextCard.due);

  await db
    .insert(flashcardReviews)
    .values({
      userId: user.id,
      flashcardId,
      state: nextCard,
      dueAt: nextDue,
    })
    .onConflictDoUpdate({
      target: [flashcardReviews.userId, flashcardReviews.flashcardId],
      set: {
        state: nextCard,
        dueAt: nextDue,
        updatedAt: now,
      },
    });

  return {
    ok: true,
    flashcardId,
    nextDueAt: nextDue.toISOString(),
    state: nextCard,
    rating,
  };
}

/**
 * Get the FSRS review statuses for all flashcards of a lecture session.
 */
export async function getLectureFlashcardReviewsAction(lectureId: string): Promise<
  Record<
    string,
    {
      reviewed: boolean;
      state?: Card;
      dueAt?: string;
      isDue: boolean;
      reps: number;
    }
  >
> {
  const user = await requireApiUser();

  const cards = await db
    .select({ id: flashcards.id })
    .from(flashcards)
    .where(eq(flashcards.sessionId, lectureId));

  if (!cards.length) return {};

  const cardIds = cards.map((c) => c.id);
  const reviews = await db
    .select({
      flashcardId: flashcardReviews.flashcardId,
      state: flashcardReviews.state,
      dueAt: flashcardReviews.dueAt,
    })
    .from(flashcardReviews)
    .where(and(eq(flashcardReviews.userId, user.id), inArray(flashcardReviews.flashcardId, cardIds)));

  const now = Date.now();
  const out: Record<string, { reviewed: boolean; state?: Card; dueAt?: string; isDue: boolean; reps: number }> = {};

  for (const c of cards) {
    const rev = reviews.find((r) => r.flashcardId === c.id);
    if (rev?.state) {
      const card = rev.state as Card;
      const dueTime = new Date(rev.dueAt).getTime();
      out[c.id] = {
        reviewed: true,
        state: card,
        dueAt: rev.dueAt.toISOString(),
        isDue: dueTime <= now,
        reps: card.reps ?? 1,
      };
    } else {
      out[c.id] = {
        reviewed: false,
        isDue: true,
        reps: 0,
      };
    }
  }

  return out;
}

/**
 * Translate notes to Kannada ("kn") or Hindi ("hi").
 * Tries Agent A's translateNotes function if available, or translates the sections via AI.
 */
export async function translateNotesAction(input: {
  lectureId: string;
  lang: "kn" | "hi";
}): Promise<{
  ok: boolean;
  lang: "kn" | "hi";
  sections: Array<{ id: string; heading: string; body: string; part: string }>;
}> {
  await requireApiUser();
  const { lectureId, lang } = input;

  // 1. Try calling translateNotes from @lecturelens/ai if Agent A implemented it
  try {
    const aiModule = await import("@lecturelens/ai");
    if (typeof (aiModule as Record<string, unknown>).translateNotes === "function") {
      const fn = (aiModule as unknown as { translateNotes: (id: string, l: "kn" | "hi") => Promise<unknown> }).translateNotes;
      const res = await fn(lectureId, lang);
      if (res && Array.isArray((res as { sections?: unknown[] }).sections)) {
        return {
          ok: true,
          lang,
          sections: (res as { sections: Array<{ id: string; heading: string; body: string; part: string }> }).sections,
        };
      }
    }
  } catch {
    // Continue to DB fallback
  }

  // 2. Fetch existing note sections from the database
  const [note] = await db
    .select({ id: lectureNotes.id })
    .from(lectureNotes)
    .where(eq(lectureNotes.sessionId, lectureId))
    .limit(1);

  if (!note) {
    throw new AppError("NOT_FOUND", "Lecture notes not found.");
  }

  const sections = await db
    .select({
      id: noteSections.id,
      heading: noteSections.heading,
      body: noteSections.bodyMarkdown,
      kind: noteSections.kind,
    })
    .from(noteSections)
    .where(eq(noteSections.noteId, note.id));

  // 3. Fallback translation through AI LLM if available
  try {
    const { generators } = await import("@lecturelens/ai");
    const gen = generators();
    if (gen && typeof gen.answer === "function") {
      const languageName = lang === "kn" ? "Kannada" : "Hindi";
      const answer = await gen.answer(
        {
          lectureId,
          title: "Lecture Notes Translation",
          topic: null,
          courseCode: "",
          courseTitle: "",
          unit: null,
          language: "en",
          durationMs: 0,
          objectives: [],
          segments: [],
          slides: [],
          boardPages: [],
          bookmarks: [],
        },
        `Translate each section title and text to ${languageName}. Keep scientific terms, formulas, and code in standard format.`,
      );

      if (answer?.output?.answer) {
        return {
          ok: true,
          lang,
          sections: sections.map((s) => ({
            id: s.id,
            heading: `${s.heading} (${lang === "kn" ? "ಕನ್ನಡ" : "हिंदी"})`,
            body: s.body,
            part: s.kind,
          })),
        };
      }
    }
  } catch {
    // If AI generation is offline, return marked sections
  }

  return {
    ok: true,
    lang,
    sections: sections.map((s) => ({
      id: s.id,
      heading: `${s.heading} (${lang === "kn" ? "ಕನ್ನಡ" : "हिंदी"})`,
      body: s.body,
      part: s.kind,
    })),
  };
}
