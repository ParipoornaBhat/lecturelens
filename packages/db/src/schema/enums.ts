import { pgEnum } from "drizzle-orm/pg-core";

export const institutionPlan = pgEnum("institution_plan", ["free", "pro", "campus"]);
export const institutionStatus = pgEnum("institution_status", ["trial", "active", "past_due", "cancelled", "suspended"]);


export const userStatus = pgEnum("user_status", ["active", "invited", "suspended"]);

export const offeringStatus = pgEnum("offering_status", ["active", "archived"]);
export const courseStaffRole = pgEnum("course_staff_role", ["lead", "faculty", "ta"]);
export const enrollmentStatus = pgEnum("enrollment_status", ["active", "dropped", "completed"]);

export const lectureStatus = pgEnum("lecture_status", [
  "draft", // created, not started
  "live", // capture running
  "paused",
  "ended", // capture finished, awaiting processing
  "processing",
  "ready", // drafts generated, awaiting review
  "awaiting_approval",
  "published",
  "archived",
]);

export const audioChunkStatus = pgEnum("audio_chunk_status", [
  "received",
  "transcribing",
  "transcribed",
  "failed",
  "skipped",
]);

export const segmentStatus = pgEnum("segment_status", ["pending", "processed", "corrected"]);
export const segmentSource = pgEnum("segment_source", ["provider", "browser_fallback", "manual"]);

export const annotationKind = pgEnum("annotation_kind", [
  "important",
  "definition",
  "example",
  "exam",
  "comment",
  "tag",
]);

export const boardBackground = pgEnum("board_background", ["plain", "grid", "dots", "lines"]);
export const strokeTool = pgEnum("stroke_tool", ["pen", "highlighter"]);
export const boardObjectType = pgEnum("board_object_type", [
  "text",
  "line",
  "arrow",
  "rect",
  "ellipse",
  "connector",
  "image",
]);

export const deckKind = pgEnum("deck_kind", ["pptx", "pdf"]);
export const deckStatus = pgEnum("deck_status", ["processing", "ready", "failed"]);

export const timelineEventType = pgEnum("timeline_event_type", [
  "session_started",
  "session_paused",
  "session_resumed",
  "session_ended",
  "capture_interrupted",
  "page_created",
  "page_switched",
  "page_cleared",
  "slide_changed",
  "deck_uploaded",
  "bookmark",
]);

export const jobStatus = pgEnum("job_status", ["queued", "running", "completed", "failed", "cancelled"]);
export const stepStatus = pgEnum("step_status", ["pending", "running", "completed", "failed", "skipped"]);

export const contentStatus = pgEnum("content_status", [
  "draft",
  "in_review",
  "approved",
  "published",
  "unpublished",
  "archived",
]);

export const noteStyle = pgEnum("note_style", ["detailed", "concise", "topic_wise", "simplified"]);

export const questionType = pgEnum("question_type", [
  "mcq_single",
  "mcq_multi",
  "true_false",
  "fill_blank",
  "match",
  "short_answer",
  "scenario",
]);
export const difficulty = pgEnum("difficulty", ["easy", "medium", "hard"]);
export const revealPolicy = pgEnum("reveal_policy", ["never", "after_submit", "after_close"]);
export const attemptStatus = pgEnum("attempt_status", ["in_progress", "submitted", "graded", "expired"]);

export const resourceKind = pgEnum("resource_kind", [
  "faq",
  "concept_map",
  "revision_sheet",
  "discussion_prompts",
  "followup_topics",
]);

export const fileKind = pgEnum("file_kind", [
  "audio_chunk",
  "board_snapshot",
  "board_background",
  "slide_deck",
  "slide_thumbnail",
  "avatar",
  "export",
  // Temporary piece of a large recording upload; joined and deleted by the worker.
  "recording_upload",
]);
