# LectureLens

Lecture capture, smart notes and quizzes. Faculty teach with a live transcript, a smart board and their slides; after class, the platform turns the lecture into a recap, four-part notes and a practice quiz built **only from what was taught**. Faculty review and send it in one click, and every student gets a personal link by email (no login, no app). HoDs and management get results, reach and NAAC/NBA-ready semester reports.

The product name is configurable (`NEXT_PUBLIC_APP_NAME`).

## Quick start (local)

Requirements: Node 22+, PostgreSQL 14+ (Redis optional).

```bash
npm install
cp .env.example .env.local          # set DATABASE_URL and AUTH_SECRET
npm run db:migrate
npm run db:seed                     # sample institution, courses, people, one captured lecture
npm run dev                         # web (http://localhost:3000) + background worker
```

Sign in with the seeded accounts (password `Lecture123!`):

| Role | Email |
|---|---|
| Administrator | admin@lecturelens.dev |
| Faculty | priya.sharma@lecturelens.dev |
| Teaching assistant | neha.bose@lecturelens.dev |
| Student | aarav.patel@lecturelens.dev |

> Keep `LOCAL_STORAGE_DIR` **outside** the project folder. If uploads land inside it, the dev server treats every upload as a code change and pages keep reloading.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js + worker (watch mode) |
| `npm run dev:web` / `npm run worker` | Run them separately |
| `npm run db:generate` | Create a migration after editing `src/db/schema` |
| `npm run db:migrate` / `db:seed` | Apply migrations / reset sample data (dev only) |
| `npm test` | Unit + integration tests (uses `lecturelens_test` from `.env.test`) |
| `npm run test:e2e` | Playwright browser tests (fake microphone) |
| `npm run typecheck` | TypeScript |

## What's in the box

**Classroom**: live transcript (chunked audio, offline buffering and retry, plus a labelled browser speech fallback); a multi-page smart board (up to 30 pages) with pen/stylus pressure, palm rejection, highlighter, eraser, shapes, connectors, text, laser pointer, undo/redo, zoom/pan/pinch and PNG/PDF export; PPTX/PDF slides with speaker notes, timestamped slide changes and annotate-on-slide; a unified timeline with "see the board at this moment"; English, Kannada, mixed Kannada + English, or Hindi; lectures up to 3 hours.

**After class**: an automatic pipeline (verify capture → read board → notes & recap → 5-question quiz → quality checks) with per-step retry. Notes come in four parts: quick revision, structured notes, detailed explanation and revision questions. The quiz covers recall, applying the idea and explaining why, with one-click regenerate. Faculty can edit every section and question, mark a quiz as required, and Send.

**Students**: one email per lecture with a personal link that needs no login. It has every slide and board page, the full notes, a practice quiz (instant score, explanations, topic breakdown, retakes), Ask about this lecture (answered from the transcript) and Ask the teacher (sent by email). Signed-in students also get a portal.

**HoDs & management**: per-lecture results (scores, class average, who hasn't attempted, CSV export, most-missed questions, student questions with replies, reach and returning visits); a per-course semester report for any date range (print to PDF + spreadsheet) supporting NAAC Criterion II / NBA documentation; a monthly usage report emailed to the Principal; faculty and class list import (CSV).

**Administration**: institution structure, courses/offerings/units/outcomes, people, custom roles and permissions, read-only time-limited "View as" impersonation, audit log, retention/consent settings and an email outbox.

## AI providers

| Variable | Options |
|---|---|
| `SPEECH_TO_TEXT_PROVIDER` | `mock` · `openai-compatible` (Whisper, Groq, self-hosted) |
| `LLM_PROVIDER` | `mock` (offline extractive generator) · `anthropic` (Claude, default model `claude-opus-5-5`, structured outputs with server-side refusal fallback) · `openai-compatible` |
| `MAIL_PROVIDER` | `log` (store only; see Admin → Email outbox) · `smtp` · `resend` |

With `LLM_PROVIDER=mock` the generator rearranges the lecture's own sentences into notes and a quiz, so it never invents content. Its output is labelled for faculty to polish. Mock transcripts are never used as source material.

See `docs/ARCHITECTURE.md` for the design, data model, security model and known limitations.
