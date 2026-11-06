import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_helpers";
import { courseOfferings, learningOutcomes } from "./academic";
import {
  attemptStatus,
  contentStatus,
  difficulty,
  jobStatus,
  noteStyle,
  questionType,
  resourceKind,
  revealPolicy,
  stepStatus,
} from "./enums";
import { users } from "./identity";
import { lectureSessions } from "./lecture";

/** Reference from generated content back to captured source material. */
export type SourceRef =
  | { type: "transcript"; startMs: number; endMs: number; segmentId?: string }
  | { type: "board"; pageId: string; atMs?: number; extractionId?: string }
  | { type: "slide"; slideId: string; index: number };

/* ------------------------------ AI processing ------------------------------ */

export const processingJobs = pgTable(
  "processing_jobs",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("end_of_lecture"),
    status: jobStatus("status").notNull().default("queued"),
    requestedById: uuid("requested_by_id").references(() => users.id, { onDelete: "set null" }),
    options: jsonb("options").$type<Record<string, unknown>>(),
    startedAt: ts("started_at"),
    completedAt: ts("completed_at"),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("processing_jobs_session_idx").on(t.sessionId, t.createdAt)],
);

export const processingJobSteps = pgTable(
  "processing_job_steps",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => processingJobs.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    position: integer("position").notNull(),
    status: stepStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    startedAt: ts("started_at"),
    completedAt: ts("completed_at"),
    error: text("error"),
    log: jsonb("log").$type<{ at: string; level: string; message: string }[]>().notNull().default([]),
    output: jsonb("output").$type<Record<string, unknown>>(),
  },
  (t) => [uniqueIndex("job_steps_job_key_uq").on(t.jobId, t.key)],
);

export const aiGenerationRuns = pgTable(
  "ai_generation_runs",
  {
    id: id(),
    sessionId: uuid("session_id").references(() => lectureSessions.id, { onDelete: "cascade" }),
    jobStepId: uuid("job_step_id").references(() => processingJobSteps.id, { onDelete: "set null" }),
    task: text("task").notNull(), // transcribe | ocr | notes | quiz | ...
    provider: text("provider").notNull(),
    model: text("model"),
    promptVersion: text("prompt_version"),
    status: jobStatus("status").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    latencyMs: integer("latency_ms"),
    error: text("error"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("ai_runs_session_idx").on(t.sessionId, t.task)],
);

/* --------------------------------- Notes ---------------------------------- */

export const lectureNotes = pgTable(
  "lecture_notes",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    style: noteStyle("style").notNull().default("detailed"),
    title: text("title").notNull(),
    status: contentStatus("status").notNull().default("draft"),
    revision: integer("revision").notNull().default(1),
    generationRunId: uuid("generation_run_id").references(() => aiGenerationRuns.id, {
      onDelete: "set null",
    }),
    approvedById: uuid("approved_by_id").references(() => users.id, { onDelete: "set null" }),
    approvedAt: ts("approved_at"),
    publishedAt: ts("published_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("notes_session_style_uq").on(t.sessionId, t.style)],
);

export const noteSections = pgTable(
  "note_sections",
  {
    id: id(),
    noteId: uuid("note_id")
      .notNull()
      .references(() => lectureNotes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind").notNull(), // objectives | overview | topic | definition | example | equation | summary | ...
    heading: text("heading").notNull(),
    level: integer("level").notNull().default(2),
    bodyMarkdown: text("body_markdown").notNull(),
    /** True when the content goes beyond what was taught ("Additional AI explanation"). */
    isAdditionalAi: boolean("is_additional_ai").notNull().default(false),
    sourceRefs: jsonb("source_refs").$type<SourceRef[]>().notNull().default([]),
    confidence: real("confidence"),
    needsReview: boolean("needs_review").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("note_sections_note_idx").on(t.noteId, t.position),
    index("note_sections_fts_idx").using("gin", sql`to_tsvector('simple', ${t.heading} || ' ' || ${t.bodyMarkdown})`),
  ],
);

export const noteRevisions = pgTable(
  "note_revisions",
  {
    id: id(),
    noteId: uuid("note_id")
      .notNull()
      .references(() => lectureNotes.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    snapshot: jsonb("snapshot").$type<unknown>().notNull(),
    summary: text("summary"),
    editedById: uuid("edited_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("note_revisions_note_rev_uq").on(t.noteId, t.revision)],
);

/* ---------------------------------- Quiz ---------------------------------- */

export const quizSets = pgTable(
  "quiz_sets",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    instructions: text("instructions"),
    status: contentStatus("status").notNull().default("draft"),
    timeLimitSec: integer("time_limit_sec"),
    attemptsAllowed: integer("attempts_allowed").notNull().default(3),
    /** Required quizzes record each student's attempt by name for the faculty report. */
    isRequired: boolean("is_required").notNull().default(false),
    shuffleQuestions: boolean("shuffle_questions").notNull().default(false),
    shuffleOptions: boolean("shuffle_options").notNull().default(false),
    availableFrom: ts("available_from"),
    availableUntil: ts("available_until"),
    revealPolicy: revealPolicy("reveal_policy").notNull().default("after_submit"),
    totalMarks: real("total_marks").notNull().default(0),
    generationConfig: jsonb("generation_config").$type<Record<string, unknown>>(),
    approvedById: uuid("approved_by_id").references(() => users.id, { onDelete: "set null" }),
    publishedAt: ts("published_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("quiz_sets_offering_idx").on(t.offeringId, t.status),
    index("quiz_sets_session_idx").on(t.sessionId, t.status),
    check("quiz_sets_attempts_positive", sql`${t.attemptsAllowed} >= 1`),
  ],
);

export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: id(),
    quizId: uuid("quiz_id")
      .notNull()
      .references(() => quizSets.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: questionType("type").notNull(),
    prompt: text("prompt").notNull(),
    /** Answer key for non-option types (fill_blank accepted answers, match pairs, short-answer rubric). */
    answerSpec: jsonb("answer_spec").$type<Record<string, unknown>>(),
    explanation: text("explanation"),
    difficulty: difficulty("difficulty").notNull().default("medium"),
    topic: text("topic"),
    outcomeId: uuid("outcome_id").references(() => learningOutcomes.id, { onDelete: "set null" }),
    marks: real("marks").notNull().default(1),
    negativeMarks: real("negative_marks").notNull().default(0),
    sourceRefs: jsonb("source_refs").$type<SourceRef[]>().notNull().default([]),
    needsReview: boolean("needs_review").notNull().default(false),
    qualityFlags: jsonb("quality_flags").$type<string[]>().notNull().default([]),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("quiz_questions_quiz_idx").on(t.quizId, t.position),
    check("quiz_questions_marks_nonneg", sql`${t.marks} >= 0 and ${t.negativeMarks} >= 0`),
  ],
);

export const quizOptions = pgTable(
  "quiz_options",
  {
    id: id(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => quizQuestions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    text: text("text").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
    /** For match questions: the right-hand item this option pairs with. */
    matchKey: text("match_key"),
  },
  (t) => [index("quiz_options_question_idx").on(t.questionId, t.position)],
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: id(),
    quizId: uuid("quiz_id")
      .notNull()
      .references(() => quizSets.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull(),
    status: attemptStatus("status").notNull().default("in_progress"),
    questionOrder: jsonb("question_order").$type<string[]>().notNull().default([]),
    startedAt: createdAt(),
    deadlineAt: ts("deadline_at"),
    submittedAt: ts("submitted_at"),
    gradedAt: ts("graded_at"),
    score: real("score"),
    maxScore: real("max_score"),
  },
  (t) => [
    uniqueIndex("quiz_attempts_uq").on(t.quizId, t.studentId, t.attemptNo),
    index("quiz_attempts_student_idx").on(t.studentId),
  ],
);

export const quizResponses = pgTable(
  "quiz_responses",
  {
    id: id(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => quizAttempts.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => quizQuestions.id, { onDelete: "cascade" }),
    response: jsonb("response").$type<unknown>(),
    isCorrect: boolean("is_correct"),
    awardedMarks: real("awarded_marks"),
    feedback: text("feedback"),
    gradedById: uuid("graded_by_id").references(() => users.id, { onDelete: "set null" }),
    savedAt: updatedAt(),
  },
  (t) => [uniqueIndex("quiz_responses_uq").on(t.attemptId, t.questionId)],
);

/* --------------------------- Other study resources -------------------------- */

export const flashcards = pgTable(
  "flashcards",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    front: text("front").notNull(),
    back: text("back").notNull(),
    status: contentStatus("status").notNull().default("draft"),
    sourceRefs: jsonb("source_refs").$type<SourceRef[]>().notNull().default([]),
    updatedAt: updatedAt(),
  },
  (t) => [index("flashcards_session_idx").on(t.sessionId)],
);

export const glossaryTerms = pgTable(
  "glossary_terms",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    term: text("term").notNull(),
    definition: text("definition").notNull(),
    status: contentStatus("status").notNull().default("draft"),
    sourceRefs: jsonb("source_refs").$type<SourceRef[]>().notNull().default([]),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("glossary_session_term_uq").on(t.sessionId, t.term),
    index("glossary_fts_idx").using("gin", sql`to_tsvector('simple', ${t.term} || ' ' || ${t.definition})`),
  ],
);

export const learningResources = pgTable(
  "learning_resources",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    kind: resourceKind("kind").notNull(),
    title: text("title").notNull(),
    /** Resource bodies differ by kind (FAQ list, concept-map graph, …) – genuinely flexible. */
    content: jsonb("content").$type<unknown>().notNull(),
    status: contentStatus("status").notNull().default("draft"),
    sourceRefs: jsonb("source_refs").$type<SourceRef[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("resources_session_idx").on(t.sessionId, t.kind)],
);

/* ------------------------------ Student delivery ----------------------------- */

/**
 * Personal, unguessable link per student per lecture (sent by email, no login needed).
 * Only the SHA-256 of the token is stored. Opening the link is recorded for "reach".
 */
export const lectureAccessLinks = pgTable(
  "lecture_access_links",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    firstOpenedAt: ts("first_opened_at"),
    lastOpenedAt: ts("last_opened_at"),
    openCount: integer("open_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("access_links_session_student_uq").on(t.sessionId, t.studentId),
    index("access_links_student_idx").on(t.studentId),
  ],
);

/** Each visit by a student to a lecture page (link or portal) – used for reach and return visits. */
export const lectureViews = pgTable(
  "lecture_views",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    via: text("via").notNull().default("link"), // link | portal
    createdAt: createdAt(),
  },
  (t) => [
    index("lecture_views_session_idx").on(t.sessionId, t.studentId),
    index("lecture_views_student_idx").on(t.studentId, t.createdAt),
  ],
);

/** Questions students ask about a lecture (answered from the lecture) and questions sent to the teacher. */
export const studentQuestions = pgTable(
  "student_questions",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer"),
    answerSources: jsonb("answer_sources").$type<SourceRef[]>().notNull().default([]),
    answeredBy: text("answered_by"), // provider name | "teacher"
    sentToTeacherAt: ts("sent_to_teacher_at"),
    teacherReply: text("teacher_reply"),
    teacherRepliedAt: ts("teacher_replied_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("student_questions_session_idx").on(t.sessionId, t.createdAt),
    index("student_questions_student_idx").on(t.studentId, t.createdAt),
  ],
);
