import { z } from "zod";

/* ------------------------------------------------------------------------------------------------
 * Source bundle: everything captured in one lecture, on the shared session clock.
 * Generators may only use this material ("only what was taught").
 * ---------------------------------------------------------------------------------------------- */

export type SourceSegment = { id: string; startMs: number; endMs: number; text: string; tags: string[]; source: string };
export type SourceSlide = { id: string; index: number; deckTitle: string; title: string | null; body: string; notes: string | null; shownAtMs: number[] };
export type SourceBoardPage = { id: string; position: number; title: string | null; texts: string[]; extractions: { kind: string; content: string; needsReview: boolean }[]; slideIndex: number | null; firstActiveMs: number };
export type SourceBookmark = { atMs: number; label: string; note: string | null };

export type LectureSources = {
  lectureId: string;
  title: string;
  topic: string | null;
  courseCode: string;
  courseTitle: string;
  unit: string | null;
  language: string;
  durationMs: number;
  objectives: string[];
  segments: SourceSegment[];
  slides: SourceSlide[];
  boardPages: SourceBoardPage[];
  bookmarks: SourceBookmark[];
};

/* ------------------------------------------------------------------------------------------------
 * Structured outputs (validated with Zod; also sent as JSON schema to LLM providers)
 * ---------------------------------------------------------------------------------------------- */

export const sourceRefSchema = z.object({
  type: z.enum(["transcript", "slide", "board"]),
  /** transcript: start/end in ms on the session clock */
  startMs: z.number().int().nullable(),
  endMs: z.number().int().nullable(),
  /** slide: 1-based slide number · board: 1-based page number */
  number: z.number().int().nullable(),
});
export type GeneratedSourceRef = z.infer<typeof sourceRefSchema>;

export const NOTE_PARTS = ["quick_revision", "structured", "detailed", "revision_questions"] as const;
export type NotePart = (typeof NOTE_PARTS)[number];
export const NOTE_PART_LABEL: Record<NotePart, string> = {
  quick_revision: "Quick revision",
  structured: "Structured notes",
  detailed: "Detailed explanation",
  revision_questions: "Revision questions",
};

export const noteSectionSchema = z.object({
  part: z.enum(NOTE_PARTS),
  heading: z.string(),
  bodyMarkdown: z.string(),
  isAdditionalExplanation: z.boolean().describe("true only if the content goes beyond what was taught"),
  confidence: z.number().min(0).max(1),
  sources: z.array(sourceRefSchema),
});

export const notesOutputSchema = z.object({
  recap: z.string().describe("2–4 sentence recap of what was taught, for the email to students"),
  sections: z.array(noteSectionSchema).min(4),
});

/** Notes split into two smaller requests for local/small models (summary parts, then topic parts). */
export const notesSummaryPartsSchema = z.object({
  recap: z.string().describe("2–4 sentence recap of what was taught, for the email to students"),
  sections: z.array(noteSectionSchema).min(2).max(2),
});
export const notesTopicPartsSchema = z.object({
  sections: z.array(noteSectionSchema).min(2).max(24),
});
export type NotesOutput = z.infer<typeof notesOutputSchema>;

export const QUIZ_KINDS = ["recall", "apply", "explain"] as const;

export const quizOutputSchema = z.object({
  questions: z
    .array(
      z.object({
        kind: z.enum(QUIZ_KINDS),
        type: z.enum(["mcq_single", "mcq_multi", "true_false", "fill_blank", "short_answer"]),
        prompt: z.string(),
        options: z.array(z.object({ text: z.string(), correct: z.boolean() })).describe("MCQ: 4 options, exactly one correct · true_false: True/False · others: empty"),
        acceptedAnswers: z.array(z.string()).describe("fill_blank: accepted answers · short_answer: key points expected · others: empty"),
        explanation: z.string(),
        difficulty: z.enum(["easy", "medium", "hard"]),
        topic: z.string(),
        sources: z.array(sourceRefSchema),
      }),
    )
    .min(1)
    .max(10),
});
export type QuizOutput = z.infer<typeof quizOutputSchema>;

export const studyAidsOutputSchema = z.object({
  glossary: z.array(z.object({ term: z.string(), definition: z.string(), sources: z.array(sourceRefSchema) })).max(30),
  flashcards: z.array(z.object({ front: z.string(), back: z.string(), sources: z.array(sourceRefSchema) })).max(30),
});
export type StudyAidsOutput = z.infer<typeof studyAidsOutputSchema>;

export const qaOutputSchema = z.object({
  answered: z.boolean().describe("false if the lecture does not cover the question"),
  answer: z.string(),
  sources: z.array(sourceRefSchema),
});
export type QaOutput = z.infer<typeof qaOutputSchema>;

/* ------------------------------------------------------------------------------------------------
 * Provider-agnostic generator interfaces
 * ---------------------------------------------------------------------------------------------- */

export type GenerationMeta = { provider: string; model: string | null; promptVersion: string; isMock: boolean; inputTokens?: number; outputTokens?: number };

export interface LectureNotesGenerator {
  generateNotes(src: LectureSources): Promise<{ output: NotesOutput; meta: GenerationMeta }>;
}
export interface QuizGenerator {
  generateQuiz(src: LectureSources, opts: { count: number; avoid?: string[] }): Promise<{ output: QuizOutput; meta: GenerationMeta }>;
}
export interface StudyAidsGenerator {
  generateStudyAids(src: LectureSources): Promise<{ output: StudyAidsOutput; meta: GenerationMeta }>;
}
export interface LectureQa {
  answer(src: LectureSources, question: string): Promise<{ output: QaOutput; meta: GenerationMeta }>;
}
