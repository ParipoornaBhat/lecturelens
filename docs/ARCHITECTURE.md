# Architecture

## Overview

```
Browser (faculty workspace)          Browser (student link / portal)
  ├─ MediaRecorder → 15 s audio chunks ─┐      └─ /l/<token> · /student/lectures/<id>
  ├─ Board ops (batched 1.5 s) ─────────┤
  └─ IndexedDB outbox (offline safe) ───┤
                                        ▼
Next.js 16 (App Router, Cache Components) ── route handlers / server actions ── Zod validation
  │   auth: DB sessions (hashed tokens) · RBAC + course-scoped checks · audit log
  ▼
PostgreSQL (Drizzle) ◄──── background_jobs (SKIP LOCKED queue) ────► Worker (workers/index.ts)
  │                                                                     ├─ transcribe-chunk (STT provider)
Object storage (local signed URLs / S3)                                 ├─ extract-deck (PPTX/PDF)
                                                                        ├─ process-lecture (pipeline)
                                                                        └─ send-email (mail provider)
```

* **Session clock.** Everything is timestamped in active lecture milliseconds (pauses don't count): audio chunks, transcript segments, every stroke point, slide changes, bookmarks. This is what lets notes cite "at 12:40 / slide 3 / board page 2" and lets the board be replayed at any moment.
* **Idempotency everywhere.** Chunk uploads are keyed by `(lecture, seq)`, board elements are upserted last-writer-wins by `version`, transitions and timeline events by client event id, jobs by `dedupeKey`, sends by `(lecture, student)`. The client can retry anything safely.
* **Raw data is never overwritten.** Transcript corrections go to `corrected_text` and `transcript_revisions`. Erasing is a soft delete on the session clock. Note edits snapshot into `note_revisions`.

## Processing pipeline

`processing_jobs` + `processing_job_steps`: verify capture (waits for late audio) → board extraction (typed text is exact; handwriting is flagged for faculty to describe, never guessed) → notes (recap + four parts) → quiz (5 questions: recall / apply / explain) → quality checks (one correct MCQ answer, duplicates, explanations, sources, negative wording). Failed steps retry with backoff. A permanent failure stops the job, and retrying resumes from the failed step without repeating completed ones. Regenerating notes or the quiz alone uses the same runner.

Generators implement `LectureNotesGenerator`, `QuizGenerator` and `LectureQa` (`src/lib/ai/generation`). There are two implementations:
* `LlmGenerators` over a `StructuredModel`: Anthropic (official SDK, `messages.parse` + Zod schema, `fallbacks: "default"`) or any OpenAI-compatible endpoint (JSON mode + Zod validation). Prompts are versioned (`notes-v1`, …) and recorded in `ai_generation_runs`.
* `ExtractiveGenerators`: offline and deterministic. It uses only sentences from the lecture, organised into topics by slide changes, then board pages, then time windows.

## Security model

* Server-side authorization on every page, action and API. Unauthorized lecture access returns 404, not 403, so ids can't be probed.
* Students reach lectures only when the lecture is **published** *and* they are actively **enrolled**. Personal links store only the SHA-256 hash, expire (`STUDENT_LINK_TTL_DAYS`), are scoped to one lecture, and are sent in a header (no CSRF exposure). The link page sets `Referrer-Policy: no-referrer` and `noindex`.
* Quiz payloads never include answers, rubrics or explanations. Grading happens on the server. Attempt limits are enforced under an advisory lock.
* Media is served via `/api/media/<id>` or `/api/learn/<lecture>/media/<id>` after an access check, then a 5-minute signed URL.
* Cookie-authenticated mutations require a same-origin `Origin` header. Logins are rate-limited per email and IP.
* "View as" impersonation: requires `users.impersonate`, can't target administrators, is read-only (all mutations rejected server-side), lasts 60 minutes, shows an always-visible banner, and is audited at start and stop.
* CSV exports neutralise spreadsheet formulas.

## Data model (main tables)

Identity: `institutions, departments, programmes, academic_years, semesters, users, user_profiles, roles (system + custom), role_permissions, user_roles, sessions (impersonator_id), password_reset_tokens, login_attempts`.
Academic: `courses, subjects, course_units, learning_outcomes, course_offerings, course_faculty, course_enrollments`.
Capture: `lecture_sessions (language, sent_at), lecture_audio_chunks, transcript_segments, transcript_revisions, transcript_annotations, lecture_bookmarks, lecture_slide_decks, lecture_slides, whiteboard_pages, whiteboard_strokes, whiteboard_objects, whiteboard_snapshots, whiteboard_extractions, lecture_timeline_events`.
Content: `processing_jobs, processing_job_steps, ai_generation_runs, lecture_notes, note_sections, note_revisions, quiz_sets (is_required), quiz_questions, quiz_options, quiz_attempts, quiz_responses, flashcards, glossary_terms, learning_resources`.
Delivery & insight: `lecture_access_links, lecture_views, student_questions, email_messages, notifications, audit_logs, user_bookmarks, file_assets, system_settings, background_jobs`.

## Known limitations

* Handwriting OCR / vision is an interface only. Without a provider, pages with handwriting are flagged for a faculty description (typed board text is read exactly).
* Real Kannada / mixed-language transcription depends on the configured STT provider. The browser fallback uses `kn-IN` / `en-IN` where the browser supports them.
* The monthly usage report is sent on demand (Reports → Institution usage). Schedule it with a cron calling the same action if you need it automated.
* Flashcards, glossary and concept maps have tables but no generator/UI yet; semantic search and SSO are not implemented.
* PDF export of reports uses the browser's print-to-PDF; DOCX export is not implemented.
