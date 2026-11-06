import { sql } from "drizzle-orm";
import {
  bigint,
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
import { courseOfferings, courseUnits, subjects } from "./academic";
import {
  annotationKind,
  audioChunkStatus,
  boardBackground,
  boardObjectType,
  deckKind,
  deckStatus,
  lectureStatus,
  segmentSource,
  segmentStatus,
  strokeTool,
  timelineEventType,
} from "./enums";
import { fileAssets } from "./files";
import { users } from "./identity";

/**
 * Timing model: every captured artefact carries a `*Ms` offset on the *session clock* –
 * milliseconds of active (non-paused) lecture time since the first start. Pauses do not
 * advance the clock, so audio, transcript, strokes and slide changes share one timeline
 * regardless of reconnects or late uploads.
 */
export const lectureSessions = pgTable(
  "lecture_sessions",
  {
    id: id(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "restrict" }),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    unitId: uuid("unit_id").references(() => courseUnits.id, { onDelete: "set null" }),
    facultyId: uuid("faculty_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    topic: text("topic"),
    objectives: jsonb("objectives").$type<string[]>().notNull().default([]),
    status: lectureStatus("status").notNull().default("draft"),
    scheduledAt: ts("scheduled_at"),
    startedAt: ts("started_at"),
    endedAt: ts("ended_at"),
    /** Active milliseconds accumulated up to `lastResumedAt`. */
    activeMs: bigint("active_ms", { mode: "number" }).notNull().default(0),
    lastResumedAt: ts("last_resumed_at"),
    consentConfirmedAt: ts("consent_confirmed_at"),
    consentConfirmedById: uuid("consent_confirmed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    keepRawAudio: boolean("keep_raw_audio").notNull().default(true),
    /** Spoken language(s): en | kn | kn-en (mixed, teachers who switch mid-sentence) | hi | … */
    language: text("language").notNull().default("en"),
    /** When the lecture was emailed to the class (one-click Send). */
    sentAt: ts("sent_at"),
    activePageId: uuid("active_page_id"),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("lectures_offering_idx").on(t.offeringId, t.createdAt),
    index("lectures_faculty_idx").on(t.facultyId, t.status),
    // Student-facing lists only ever read published, non-deleted lectures.
    index("lectures_published_idx").on(t.offeringId, t.sentAt).where(sql`${t.status} = 'published' and ${t.deletedAt} is null`),
    check("lectures_active_ms_nonneg", sql`${t.activeMs} >= 0`),
  ],
);

export const lectureAudioChunks = pgTable(
  "lecture_audio_chunks",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    startMs: bigint("start_ms", { mode: "number" }).notNull(),
    endMs: bigint("end_ms", { mode: "number" }).notNull(),
    fileAssetId: uuid("file_asset_id").references(() => fileAssets.id, { onDelete: "set null" }),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    status: audioChunkStatus("status").notNull().default("received"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("audio_chunks_session_seq_uq").on(t.sessionId, t.seq),
    index("audio_chunks_status_idx").on(t.sessionId, t.status),
    check("audio_chunks_range", sql`${t.endMs} >= ${t.startMs}`),
  ],
);

export const transcriptSegments = pgTable(
  "transcript_segments",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    chunkId: uuid("chunk_id").references(() => lectureAudioChunks.id, { onDelete: "set null" }),
    /** Position within its chunk – (chunkId, chunkIndex) makes re-transcription idempotent. */
    chunkIndex: integer("chunk_index").notNull().default(0),
    /** Client-generated id for browser-fallback segments (idempotent posting). */
    clientId: text("client_id"),
    startMs: bigint("start_ms", { mode: "number" }).notNull(),
    endMs: bigint("end_ms", { mode: "number" }).notNull(),
    /** Immutable text as produced by the provider. Never edited. */
    rawText: text("raw_text").notNull(),
    /** Faculty correction (null = uncorrected). */
    correctedText: text("corrected_text"),
    status: segmentStatus("status").notNull().default("processed"),
    source: segmentSource("source").notNull().default("provider"),
    provider: text("provider"),
    speakerLabel: text("speaker_label"),
    confidence: real("confidence"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("segments_session_time_idx").on(t.sessionId, t.startMs),
    uniqueIndex("segments_chunk_index_uq").on(t.chunkId, t.chunkIndex),
    uniqueIndex("segments_client_id_uq").on(t.sessionId, t.clientId),
    index("segments_fts_idx").using("gin", sql`to_tsvector('simple', coalesce(${t.correctedText}, ${t.rawText}))`),
    check("segments_range", sql`${t.endMs} >= ${t.startMs}`),
  ],
);

export const transcriptRevisions = pgTable(
  "transcript_revisions",
  {
    id: id(),
    segmentId: uuid("segment_id")
      .notNull()
      .references(() => transcriptSegments.id, { onDelete: "cascade" }),
    previousText: text("previous_text").notNull(),
    newText: text("new_text").notNull(),
    editedById: uuid("edited_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("transcript_revisions_segment_idx").on(t.segmentId)],
);

export const transcriptAnnotations = pgTable(
  "transcript_annotations",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    segmentId: uuid("segment_id")
      .notNull()
      .references(() => transcriptSegments.id, { onDelete: "cascade" }),
    kind: annotationKind("kind").notNull(),
    label: text("label"),
    comment: text("comment"),
    /** Optional character range of the selected passage within the segment text. */
    selectionStart: integer("selection_start"),
    selectionEnd: integer("selection_end"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("annotations_segment_idx").on(t.segmentId), index("annotations_session_idx").on(t.sessionId)],
);

export const lectureBookmarks = pgTable(
  "lecture_bookmarks",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    atMs: bigint("at_ms", { mode: "number" }).notNull(),
    label: text("label").notNull(),
    note: text("note"),
    kind: annotationKind("kind").notNull().default("important"),
    clientId: text("client_id"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("bookmarks_session_idx").on(t.sessionId, t.atMs),
    uniqueIndex("bookmarks_client_uq").on(t.sessionId, t.clientId),
  ],
);

/* ---------------------------------- Slides --------------------------------- */

export const lectureSlideDecks = pgTable(
  "lecture_slide_decks",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    fileAssetId: uuid("file_asset_id").references(() => fileAssets.id, { onDelete: "set null" }),
    kind: deckKind("kind").notNull(),
    title: text("title").notNull(),
    slideCount: integer("slide_count").notNull().default(0),
    status: deckStatus("status").notNull().default("processing"),
    error: text("error"),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("decks_session_idx").on(t.sessionId)],
);

export const lectureSlides = pgTable(
  "lecture_slides",
  {
    id: id(),
    deckId: uuid("deck_id")
      .notNull()
      .references(() => lectureSlideDecks.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    title: text("title"),
    bodyText: text("body_text").notNull().default(""),
    speakerNotes: text("speaker_notes"),
  },
  (t) => [uniqueIndex("slides_deck_index_uq").on(t.deckId, t.index)],
);

/* -------------------------------- Whiteboard ------------------------------- */

/** Board pages and elements use client-generated UUIDs so offline edits can be replayed idempotently. */
export const whiteboardPages = pgTable(
  "whiteboard_pages",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title"),
    background: boardBackground("background").notNull().default("plain"),
    backgroundAssetId: uuid("background_asset_id").references(() => fileAssets.id, {
      onDelete: "set null",
    }),
    sourceSlideId: uuid("source_slide_id").references(() => lectureSlides.id, { onDelete: "set null" }),
    createdAtMs: bigint("created_at_ms", { mode: "number" }).notNull().default(0),
    deletedAtMs: bigint("deleted_at_ms", { mode: "number" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("pages_session_idx").on(t.sessionId, t.position)],
);

export type StrokePoint = [x: number, y: number, pressure: number, tMs: number];

export const whiteboardStrokes = pgTable(
  "whiteboard_strokes",
  {
    id: uuid("id").primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => whiteboardPages.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    tool: strokeTool("tool").notNull(),
    color: text("color").notNull(),
    width: real("width").notNull(),
    opacity: real("opacity").notNull().default(1),
    /** Vector stroke payload: [x, y, pressure, sessionMs] tuples in page coordinates. */
    points: jsonb("points").$type<StrokePoint[]>().notNull(),
    inputType: text("input_type"), // pen | touch | mouse
    startedAtMs: bigint("started_at_ms", { mode: "number" }).notNull(),
    endedAtMs: bigint("ended_at_ms", { mode: "number" }).notNull(),
    /** Erase is a soft delete on the session clock so the board can be replayed at any time. */
    deletedAtMs: bigint("deleted_at_ms", { mode: "number" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("strokes_page_idx").on(t.pageId, t.startedAtMs), index("strokes_session_idx").on(t.sessionId)],
);

export type BoardGeometry = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** For line/arrow/connector: absolute endpoints. */
  x2?: number;
  y2?: number;
  startBinding?: string | null;
  endBinding?: string | null;
};
export type BoardStyle = {
  stroke: string;
  fill?: string | null;
  strokeWidth: number;
  fontSize?: number;
  dash?: boolean;
};

export const whiteboardObjects = pgTable(
  "whiteboard_objects",
  {
    id: uuid("id").primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => whiteboardPages.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    type: boardObjectType("type").notNull(),
    geometry: jsonb("geometry").$type<BoardGeometry>().notNull(),
    style: jsonb("style").$type<BoardStyle>().notNull(),
    text: text("text"),
    assetId: uuid("asset_id").references(() => fileAssets.id, { onDelete: "set null" }),
    createdAtMs: bigint("created_at_ms", { mode: "number" }).notNull(),
    modifiedAtMs: bigint("modified_at_ms", { mode: "number" }).notNull(),
    deletedAtMs: bigint("deleted_at_ms", { mode: "number" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("objects_page_idx").on(t.pageId)],
);

export const whiteboardSnapshots = pgTable(
  "whiteboard_snapshots",
  {
    id: id(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => whiteboardPages.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    atMs: bigint("at_ms", { mode: "number" }).notNull(),
    fileAssetId: uuid("file_asset_id")
      .notNull()
      .references(() => fileAssets.id, { onDelete: "cascade" }),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    elementCount: integer("element_count").notNull().default(0),
    reason: text("reason").notNull().default("periodic"),
    createdAt: createdAt(),
  },
  (t) => [index("snapshots_page_idx").on(t.pageId, t.atMs)],
);

export const whiteboardExtractions = pgTable(
  "whiteboard_extractions",
  {
    id: id(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => whiteboardPages.id, { onDelete: "cascade" }),
    snapshotId: uuid("snapshot_id").references(() => whiteboardSnapshots.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    kind: text("kind").notNull(), // text | math | diagram | table | label
    content: text("content").notNull(),
    latex: text("latex"),
    region: jsonb("region").$type<{ x: number; y: number; w: number; h: number }>(),
    confidence: real("confidence"),
    needsReview: boolean("needs_review").notNull().default(false),
    correctedContent: text("corrected_content"),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("extractions_page_idx").on(t.pageId)],
);

export const lectureTimelineEvents = pgTable(
  "lecture_timeline_events",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    type: timelineEventType("type").notNull(),
    atMs: bigint("at_ms", { mode: "number" }).notNull(),
    pageId: uuid("page_id"),
    slideId: uuid("slide_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    /** Client-generated id so retried event uploads are not duplicated. */
    clientEventId: text("client_event_id"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("timeline_session_idx").on(t.sessionId, t.atMs),
    index("timeline_session_type_idx").on(t.sessionId, t.type, t.atMs),
    uniqueIndex("timeline_client_event_uq").on(t.sessionId, t.clientEventId),
  ],
);
