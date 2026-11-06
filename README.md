# LectureLens

**Lecture capture, smart notes and practice quizzes, built only from what was taught.**

LectureLens is a web platform for colleges. Faculty teach as usual, with a live transcript, a smart board and their own slides. After class it turns the lecture into a recap, four-part study notes and a practice quiz. Faculty review the material, edit it if needed, and send it with one click. Every enrolled student gets a personal link by email that opens the lecture's slides, board pages, notes and quiz, with no login and no app to install. Heads of department and management get results, reach and semester reports ready for NAAC / NBA documentation.

The product name is configurable, so an institution can white-label it (`APP_NAME` / `NEXT_PUBLIC_APP_NAME`).

---

## Contents

- [Why LectureLens](#why-lecturelens)
- [Features](#features)
  - [In the classroom](#1-in-the-classroom)
  - [After class: the processing pipeline](#2-after-class-the-processing-pipeline)
  - [Faculty review and publishing](#3-faculty-review-and-publishing)
  - [For students](#4-for-students)
  - [Results, analytics and reports](#5-results-analytics-and-reports)
  - [Administration](#6-administration)
- [Roles and permissions](#roles-and-permissions)
- [AI providers](#ai-providers)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Architecture](#architecture)
- [Security and privacy](#security-and-privacy)
- [Testing](#testing)
- [Deployment notes](#deployment-notes)
- [Known limitations and roadmap](#known-limitations-and-roadmap)

---

## Why LectureLens

- **Grounded content.** Notes and quizzes are generated from the lecture's own transcript, slides and board, and nothing else. Each point can be traced to a moment ("at 12:40, slide 3, board page 2").
- **Faculty stay in control.** Nothing reaches students until a faculty member reviews and sends it. Every section and question can be edited.
- **Zero friction for students.** One email per lecture, one personal link, no account required. Students who do sign in also get a portal with all their courses.
- **Works on a college network.** Audio is uploaded in small chunks with an offline buffer and automatic retry, so a flaky connection doesn't lose the lecture.
- **Runs offline if needed.** Transcription (local Whisper) and note generation (Ollama, or the built-in extractive generator) can run with no cloud API keys.
- **Accreditation-ready.** Course and semester reports are built for NAAC Criterion II and NBA documentation.

---

## Features

### 1. In the classroom

The live workspace (`/faculty/lectures/<id>/live`) is a single screen with the transcript, board, slides and timeline side by side in resizable panels.

**Live transcript**
- The browser records audio and uploads it in 15-second chunks, so a long lecture is never one huge upload.
- An IndexedDB outbox keeps chunks on the device when the network drops and uploads them later. Every upload can be retried safely.
- Each chunk is transcribed in the background as it arrives, so the transcript builds up during class.
- A browser speech-recognition fallback, clearly labelled as such, keeps a transcript going when no speech-to-text service is available.
- Supports English, Kannada, mixed Kannada + English, and Hindi.
- Lectures can run up to 3 hours (configurable with `MAX_LECTURE_MINUTES`). Pause and resume are supported, and paused time doesn't count on the lecture clock.
- Faculty can bookmark important moments during class.

**Smart board**
- Multi-page board, up to 30 pages per lecture (`MAX_BOARD_PAGES`).
- Pen with stylus pressure (via `perfect-freehand`) and palm rejection.
- Highlighter, eraser, shapes, connectors, text and a laser pointer.
- Undo / redo, zoom, pan and pinch-to-zoom.
- Custom page backgrounds.
- Export pages as PNG or PDF.
- Every stroke is timestamped, so the board can be replayed: "see the board at this moment" from any point on the timeline.
- Board changes are saved in batches every 1.5 seconds, and simultaneous edits resolve by version (the latest change wins).

**Slides**
- Upload PPTX or PDF decks (up to 60 MB by default). Slides and speaker notes are extracted in the background.
- Slide changes are timestamped, so the notes know which slide was on screen when something was said.
- Annotate directly on a slide with the board tools.

**Unified timeline**
- One timeline holds transcript segments, slide changes, board activity and bookmarks.
- Jump to any moment to see what was said, which slide was showing and what the board looked like.

### 2. After class: the processing pipeline

When a lecture ends, a background worker runs an automatic pipeline. Each step is tracked, shown live to faculty, and can be retried on its own.

1. **Verify capture.** Waits for late audio chunks and checks the recording is complete.
2. **Read the board.** Typed board text is used exactly as written. Handwriting is flagged for faculty to describe; it is never guessed.
3. **Notes and recap.** Generates a short recap plus notes in four parts:
   - **Quick revision**: key points at a glance
   - **Structured notes**: organised by topic
   - **Detailed explanation**: a longer walkthrough
   - **Revision questions**: questions for self-study
4. **Quiz.** Five questions covering three skills: *recall*, *apply the idea* and *explain why*.
5. **Quality checks.** Each multiple-choice question has exactly one correct answer, there are no duplicates, every answer has an explanation and a source in the lecture, and negatively worded questions are flagged.

Failed steps retry automatically with backoff. If a step fails for good, faculty can press Retry and the pipeline resumes from that step without repeating the steps that already finished. Notes or the quiz can also be regenerated on their own.

Every AI run is recorded with its provider, model and prompt version (`notes-v1`, …) for traceability.

### 3. Faculty review and publishing

The review page (`/faculty/lectures/<id>/review`) lets faculty:

- Correct the transcript. The original text is kept, and corrections are stored as revisions.
- Annotate transcript segments.
- Describe handwritten board content that was flagged.
- Edit every notes section. Earlier versions are kept as note revisions.
- Edit, replace or regenerate any quiz question in one click.
- Mark the quiz as **required** for students.
- **Preview** exactly what students will see (`/faculty/lectures/<id>/preview`).
- **Send** to every enrolled student, or **unpublish** later.

### 4. For students

**Personal lecture link** (`/l/<token>`): one email per lecture, no login needed.
- Every slide and board page from the lecture.
- The recap and full four-part notes.
- **Practice quiz**: instant score, explanation for each answer, a topic-by-topic breakdown, and retakes (attempt limits enforced on the server).
- **Ask about this lecture**: questions answered from the lecture transcript only.
- **Ask the teacher**: sends a question to the faculty member by email. Faculty reply from the results page, and the reply is emailed to the student.

**Student portal** (`/student`), for students who sign in:
- All enrolled courses and their published lectures in one place.
- The same lecture view, notes and quizzes as the email link.

### 5. Results, analytics and reports

**Per lecture** (`/faculty/lectures/<id>/results`)
- Quiz scores and class average.
- Who hasn't attempted the quiz yet.
- Most-missed questions.
- Student questions and the teacher's replies.
- Reach: who opened the lecture, and returning visits.
- CSV export (with spreadsheet-formula protection).

**Per course / semester** (`/reports`)
- A report for any date range: lectures delivered, reach, quiz performance and engagement.
- Print to PDF, or download as a spreadsheet.
- Designed to support **NAAC Criterion II** and **NBA** documentation.

**Institution usage**
- A monthly usage report that can be emailed to the Principal.

**Search** (`/search`): full-text search across courses, lectures, transcripts and notes. Staff search the lectures they teach; students search only published material in their enrolled courses (raw transcripts are not included).

### 6. Administration

The admin console (`/admin`) covers:

- **Institution structure**: departments, programmes, academic years and semesters.
- **Courses**: courses, subjects, units, learning outcomes and course offerings, plus assigning faculty, TAs and students.
- **People**: create, edit and suspend accounts.
- **CSV import**: bulk-import faculty and class lists.
- **Roles and permissions**: edit what each built-in role can do, or create custom roles (for example HoD or Principal).
- **"View as"**: read-only, time-limited impersonation for support. It is audited and shows a visible banner.
- **Audit log**: a record of sensitive actions.
- **Settings**: AI providers, storage, retention and consent.
- **Email outbox**: every email the system has sent or queued. With `MAIL_PROVIDER=log`, this is where emails go in development.

---

## Roles and permissions

LectureLens ships with four built-in roles. Administrators can change their permissions or add custom roles.

| Role | Home | Default permissions |
|---|---|---|
| **Institution administrator** | `/admin` | Admin console, institution structure, users, impersonation, roles, all courses, enrollments, settings, usage reports, audit log |
| **Faculty** | `/faculty` | Create courses, capture lectures, review content, publish / unpublish, course analytics |
| **Teaching assistant** | `/faculty` | Review content on courses where faculty grant access |
| **Student** | `/student` | View published material for enrolled courses, attempt quizzes |

Role permissions are only half the check. Every request is also checked against the course: a faculty member must be assigned to the offering, and a student must be actively enrolled. A role permission alone never gives access to another course's data.

<details>
<summary>Full permission list</summary>

| Permission | Allows |
|---|---|
| `admin.access` | Open the administration console |
| `institution.manage` | Manage departments, programmes, academic years and semesters |
| `users.manage` | Create, edit and suspend user accounts |
| `users.impersonate` | View the portal as another (non-admin) user, read-only |
| `roles.manage` | Edit role permissions |
| `courses.manage` | Create and edit any course and offering |
| `courses.create` | Create courses (faculty) |
| `enrollments.manage` | Assign faculty and students to offerings |
| `settings.manage` | Configure institution-wide AI, storage and retention settings |
| `reports.view` | View institution usage reports |
| `audit.view` | View audit logs |
| `lectures.capture` | Start and capture lectures for assigned courses |
| `lectures.review` | Review transcripts, notes and quizzes for assigned courses |
| `content.publish` | Publish and unpublish learning material |
| `analytics.course` | View course and quiz analytics |
| `learning.access` | Access published material for enrolled courses |
| `quizzes.attempt` | Attempt published quizzes |

</details>

---

## AI providers

Each AI piece can be swapped independently through environment variables.

| Capability | Variable | Options |
|---|---|---|
| Speech-to-text | `SPEECH_TO_TEXT_PROVIDER` | `local-whisper` (runs inside the worker, offline, no API key; the model downloads once, about 80 MB) · `openai-compatible` (OpenAI Whisper, Groq, self-hosted faster-whisper) · `mock` |
| Notes, quiz and Q&A | `LLM_PROVIDER` | `anthropic` (Claude via the official SDK, structured outputs; notes, quiz and flashcards run in parallel) · `ollama` (local model, e.g. `qwen2.5:7b`, no API key) · `openai-compatible` · `mock` (offline extractive generator) |
| Handwriting / OCR | `OCR_PROVIDER` | `mock` · `openai-compatible` vision model (interface in place) |
| Email | `MAIL_PROVIDER` | `log` (stored only, see Admin → Email outbox) · `smtp` · `resend` |
| Embeddings | `EMBEDDING_PROVIDER` | `none` · `mock` · `openai-compatible` (planned) |

**About `mock`:** the extractive generator rearranges the lecture's own sentences into notes and a quiz, so it never invents content. Its output is labelled so faculty know to polish it. Mock transcripts are never used as source material. Lectures recorded while speech-to-text was set to `mock` are transcribed for real the next time you press Retry or Regenerate.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| UI | Tailwind CSS 4, shadcn/ui on Base UI, Lucide icons, Sonner toasts, next-themes (light / dark) |
| Database | PostgreSQL 14+ with Drizzle ORM and Drizzle Kit migrations |
| Background jobs | Postgres queue (`SKIP LOCKED`, no extra infrastructure) or BullMQ + Redis |
| Storage | Local disk with signed, expiring URLs (development) or any S3-compatible service (AWS S3, Cloudflare R2, MinIO, Backblaze B2) |
| Speech | Whisper via `@huggingface/transformers` (local) or an OpenAI-compatible API; `ffmpeg-static` for audio |
| AI | Anthropic SDK, Ollama, OpenAI-compatible APIs |
| Documents | `pdfjs-dist` / `unpdf` (PDF), `jszip` (PPTX), `jspdf` (PDF export) |
| Board | `perfect-freehand` pressure-sensitive strokes, canvas rendering |
| Validation | Zod 4 on every input |
| Email | Nodemailer (SMTP) or Resend |
| Testing | Vitest (unit + integration), Playwright (end-to-end, fake microphone) |

---

## Getting started

### Requirements

- **Node.js 22+**
- **PostgreSQL 14+**
- Optional: **Redis** (only if `QUEUE_DRIVER=bullmq`)
- Optional: **Ollama** (only if `LLM_PROVIDER=ollama`)

### Setup

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file
cp .env.example .env.local
#    Set at least DATABASE_URL and AUTH_SECRET. Generate a secret with:
#    node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Create the database tables
npm run db:migrate

# 4. (Optional) Load sample data: an institution, courses, people and one captured lecture
npm run db:seed

# 5. Start the web app and the background worker together
npm run dev
```

Open **http://localhost:3000**.

> **Port already in use?** Run on another port and tell the app its URL so origin checks still pass:
> `APP_URL=http://localhost:3005 npx concurrently -k "next dev -p 3005" "npm:worker:watch"`

### Sample accounts

After `npm run db:seed`, sign in with any of these (password `Lecture123!`):

| Role | Email |
|---|---|
| Administrator | `admin@lecturelens.dev` |
| Faculty | `priya.sharma@lecturelens.dev` |
| Teaching assistant | `neha.bose@lecturelens.dev` |
| Student | `aarav.patel@lecturelens.dev` |

> Keep `LOCAL_STORAGE_DIR` and `WHISPER_CACHE_DIR` **outside** the project folder. If uploads land inside it, the dev server treats every upload as a code change and pages keep reloading.

### A quick tour

1. Sign in as **faculty** → **Lectures → New lecture**, choose a course and language.
2. Open the live workspace, allow the microphone, and start talking. Draw on the board and upload a slide deck.
3. End the lecture and watch the pipeline run step by step.
4. Open **Review**: edit notes and quiz questions, preview the student view, and click **Send**.
5. Sign in as **admin** → **Email outbox** to open a student's personal link (with `MAIL_PROVIDER=log`).
6. Take the quiz as the student, then check **Results** as faculty.

---

## Configuration

All variables are validated at startup (`src/lib/env.ts`) with clear error messages. See [`.env.example`](.env.example) for the full annotated list.

| Group | Key variables |
|---|---|
| App | `APP_NAME`, `APP_URL`, `AUTH_SECRET`, `SESSION_TTL_DAYS` |
| Database | `DATABASE_URL` |
| Storage | `STORAGE_DRIVER` (`local` / `s3`), `LOCAL_STORAGE_DIR`, `OBJECT_STORAGE_*` |
| Queue | `QUEUE_DRIVER` (`postgres` / `bullmq`), `REDIS_URL` |
| Speech-to-text | `SPEECH_TO_TEXT_PROVIDER`, `WHISPER_MODEL`, `WHISPER_CACHE_DIR`, `SPEECH_TO_TEXT_API_KEY`, `SPEECH_TO_TEXT_BASE_URL`, `SPEECH_TO_TEXT_MODEL`, `SPEECH_TO_TEXT_LANGUAGE` |
| LLM | `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`, `OLLAMA_BASE_URL`, `OLLAMA_NUM_CTX` |
| OCR | `OCR_PROVIDER`, `OCR_API_KEY` |
| Email | `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_URL`, `RESEND_API_KEY`, `STUDENT_LINK_TTL_DAYS` |
| Limits | `MAX_AUDIO_CHUNK_BYTES` (8 MB), `MAX_DECK_BYTES` (60 MB), `MAX_SNAPSHOT_BYTES` (6 MB), `MAX_LECTURE_MINUTES` (180), `MAX_BOARD_PAGES` (30) |

Never commit `.env.local` or real credentials; `.gitignore` already excludes every `.env*` file except `.env.example`.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server + background worker (both in watch mode) |
| `npm run dev:web` | Web app only |
| `npm run worker` | Background worker only |
| `npm run build` / `npm start` | Production build / start |
| `npm run db:generate` | Create a migration after editing `src/db/schema` |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Reset and load sample data (development only) |
| `npm test` | Unit + integration tests (uses the `lecturelens_test` database from `.env.test`) |
| `npm run test:e2e` | Playwright browser tests with a fake microphone |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

Helper scripts in [`scripts/`](scripts/) check individual pieces from the command line, for example `try-stt.ts` (speech-to-text), `try-llm.ts` (LLM provider), `debug-ollama.ts` and `smoke.ts`. Run them with `npx tsx scripts/<name>.ts`.

---

## Project structure

```
src/
├── app/
│   ├── (auth)/          Login, forgot / reset password
│   ├── (app)/           Signed-in portal: admin, faculty, student, reports, search, settings
│   ├── (workspace)/     Live lecture workspace (transcript, board, slides)
│   ├── (learn)/         Student lecture view: personal link /l/<token>, portal, faculty preview
│   └── api/             Route handlers: lectures, board, audio, transcript, quiz, media, reports, health
├── components/          UI: lecture workspace, whiteboard, student views, forms, layout, shadcn/ui
├── db/
│   ├── schema/          Drizzle tables: identity, academic, lecture, content, governance, files
│   ├── migrations/      SQL migrations
│   └── seed.ts          Sample data
├── lib/
│   ├── ai/              Speech-to-text (local Whisper, OpenAI-compatible) and generators (LLM, extractive)
│   ├── auth/            Sessions, passwords, rate limiting
│   ├── permissions/     Permission catalogue and default role grants
│   ├── queue/           Postgres and BullMQ queue drivers
│   ├── slides/          PPTX / PDF extraction
│   ├── storage/         Local and S3 storage drivers
│   └── env.ts           Validated environment
├── server/
│   ├── services/        Business logic: lectures, board, transcript, processing, delivery, analytics …
│   ├── actions/         Server actions
│   ├── jobs/            Background job handlers
│   └── authz.ts         Authorization and course-scoped checks
└── proxy.ts             Request proxy (Next.js 16)
workers/index.ts         Background worker entry point
tests/                   unit/, integration/, e2e/
docs/ARCHITECTURE.md     Design, data model, security model, limitations
```

---

## Architecture

```
Browser (faculty workspace)          Browser (student link / portal)
  ├─ MediaRecorder → 15 s audio chunks ─┐      └─ /l/<token> · /student/lectures/<id>
  ├─ Board ops (batched 1.5 s) ─────────┤
  └─ IndexedDB outbox (offline safe) ───┤
                                        ▼
Next.js 16 (App Router) ── route handlers / server actions ── Zod validation
  │   auth: DB sessions (hashed tokens) · RBAC + course-scoped checks · audit log
  ▼
PostgreSQL (Drizzle) ◄──── background_jobs queue ────► Worker (workers/index.ts)
  │                                                     ├─ transcribe-chunk
Object storage (local signed URLs / S3)                 ├─ extract-deck (PPTX/PDF)
                                                        ├─ process-lecture (pipeline)
                                                        └─ send-email
```

Key design ideas:

- **One lecture clock.** Everything (audio chunks, transcript segments, every stroke point, slide changes, bookmarks) is timestamped in active lecture milliseconds, with pauses excluded. This lets notes cite exact moments and lets the board be replayed at any point.
- **Safe to retry everywhere.** Uploads, board edits, timeline events, jobs and sends each carry a unique key, so the client can retry anything without creating duplicates.
- **Raw data is never overwritten.** Transcript corrections, erasures and note edits are all stored as revisions or soft deletes.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design, the pipeline internals and the data model.

---

## Security and privacy

- **Server-side authorization** on every page, action and API route. Lectures a user can't access return 404 (not 403), so IDs can't be probed.
- **Student access** requires the lecture to be published *and* the student to be actively enrolled.
- **Personal links** are stored only as SHA-256 hashes, expire after `STUDENT_LINK_TTL_DAYS`, are limited to one lecture, are sent in a header rather than a cookie, and the page sets `Referrer-Policy: no-referrer` and `noindex`.
- **Quizzes are graded on the server.** Answers, rubrics and explanations are never sent to the browser before submission. Attempt limits are enforced under a database lock.
- **Media** is served only after an access check, through 5-minute signed URLs.
- **CSRF protection**: cookie-authenticated changes require a same-origin `Origin` header.
- **Login rate limiting** per email and per IP address. Session tokens are stored hashed.
- **"View as" impersonation** is read-only, can't target administrators, lasts 60 minutes, shows a banner and is audited.
- **CSV exports** neutralise spreadsheet formulas.
- **Retention and consent** settings are configurable by administrators.

---

## Testing

```bash
npm test             # Vitest: unit + integration (needs the lecturelens_test database)
npm run test:e2e     # Playwright: full browser flows with a fake microphone
npm run typecheck
```

- **Unit tests** (`tests/unit/`): core helpers and the note / quiz generators.
- **Integration tests** (`tests/integration/`): capture, delivery and feature flows against a real test database.
- **End-to-end tests** (`tests/e2e/`): admin console access control; capturing a lecture (board survives a refresh, audio is chunked and transcribed); custom roles and read-only "View as"; reviewing material, then a student opening the emailed link, taking the quiz and asking a question.

Create the test database once (for example `createdb lecturelens_test`) and point `.env.test` at it.

---

## Deployment notes

- Run **two processes**: the Next.js app (`npm run build && npm start`) and the worker (`npm run worker`).
- Use `STORAGE_DRIVER=s3` with any S3-compatible bucket in production.
- The Postgres queue needs no extra infrastructure. Switch to `QUEUE_DRIVER=bullmq` with Redis for high volume.
- Set `APP_URL` to the public URL; it is used for origin checks, email links and signed URLs.
- `GET /api/health` can be used for load-balancer health checks.
- Configure a real mail provider (`smtp` or `resend`) so students receive their links.

---

## Known limitations and roadmap

- Handwriting OCR is an interface only for now. Without a provider, handwritten board pages are flagged for faculty to describe; typed board text is read exactly.
- Kannada and mixed-language transcription quality depends on the speech-to-text provider. The browser fallback uses `kn-IN` / `en-IN` where the browser supports them.
- The monthly usage report is sent on demand (Reports → Institution usage). Schedule a cron job if you want it automated.
- Flashcards, glossary and concept maps have database tables but no generator or UI yet.
- Semantic search and single sign-on (SSO) are not implemented yet.
- Report PDFs use the browser's print-to-PDF; DOCX export is not implemented.

---

## License

Private project. All rights reserved.
