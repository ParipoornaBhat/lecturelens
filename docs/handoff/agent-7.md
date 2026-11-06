# Agent 7 Handoff — Core E2E Tests + Realistic Demo Data

## Executive Summary

Agent 7 has completed the full suite of Core E2E tests, realistic demo database seed, and high-fidelity demo assets for **LectureLens** in accordance with the specification in `ANTIGRAVITY_EXTRA.md`.

All generated assets are strictly `< 2MB`, the database seed script is fully deterministic and runnable via `pnpm db:seed:demo`, and Playwright tests are configured with fake media stream flags pointing to `demo/assets/lecture.wav` alongside a `--real-ai` switch for live model verification.

---

## Deliverables & Commands

### 1. Demo Database Seed
- **Script location**: `packages/db/src/seed-demo.ts`
- **Root command**:
  ```bash
  pnpm db:seed:demo
  ```
- **Package command**:
  ```bash
  pnpm --filter @lecturelens/db db:seed:demo
  ```

### 2. Core E2E Test Suite
- **Test file**: `tests/e2e/core-flow.spec.ts`
- **Config file**: `playwright.config.ts`
- **Commands**:
  ```bash
  # Run Playwright E2E tests against mock AI (default)
  pnpm test:e2e

  # Or run core flows specifically
  pnpm exec playwright test tests/e2e/core-flow.spec.ts

  # Or run against live Gemini / Deepgram AI providers using local .env
  pnpm test:e2e --real-ai
  # or
  REAL_AI=true pnpm test:e2e
  ```

### 3. Demo Assets in `demo/assets/` (< 2MB each)
| Asset | File | Size | Description |
|---|---|---|---|
| **Lecture Script** | `demo/assets/lecture-script.md` | ~2 KB | 75-second spoken lecture script covering Newton's 3 laws of motion |
| **Narration Audio** | `demo/assets/lecture.wav` | 1.7 MB (< 2MB) | 72.88s PCM 16-bit 12kHz mono WAV of teacher narration |
| **Blackboard Image** | `demo/assets/blackboard.jpg` | 160 KB (< 2MB) | Realistic chalk blackboard with free-body diagram and $F = ma$ |
| **Slide Deck** | `demo/assets/slides.pdf` | 285 KB (< 2MB) | 5 clean vector slides covering definitions, equations, and applications |

---

## Detailed Implementation Breakdown

### 1. Demo Seed (`packages/db/src/seed-demo.ts`)
The demo seed provisions a complete, realistic higher-education institution with rich interconnected data:

1. **Institution Profile**:
   - **Name**: `Inspirante Institute of Technology`
   - **Code**: `IIT-DEMO`
   - **Plan**: `pro` (with AI processing, custom roles, analytics, and HoD sign-off enabled)
2. **Academic Structure**:
   - **Branches**: Computer Science & Engineering (CSE), Electronics & Communication Engineering (ECE), Mechanical Engineering (MECH).
   - **Programmes**: B.Tech in CSE, ECE, and MECH.
   - **Classes**:
     - `MECH · Sem 1 · A` (First year mechanics cohort)
     - `CSE · Sem 3 · A` (Second year software engineering cohort)
     - `ECE · Sem 3 · A` (Second year electronics cohort)
3. **Users & Credentials** (Universal password: `Lecture123!`):
   - **Super Admin**: `admin@lecturelens.dev` (Dr. Arvind Swaminathan)
   - **HoD**: `hod@lecturelens.dev` (Dr. Vikram Malhotra — Head of Mechanical Engineering)
   - **Faculty 1**: `priya.sharma@lecturelens.dev` (Prof. Priya Sharma — Physics / Mechanics)
   - **Faculty 2**: `rajesh.sharma@lecturelens.dev` (Dr. Rajesh Sharma — Computer Science)
   - **30 Students**: Realistic diverse Indian student names (Aarav Patel, Diya Sharma, Rohan Verma, Ananya Iyer, Ishan Gupta, Sneha Nair, Aditya Joshi, Kavya Reddy, etc.) enrolled across MECH, CSE, and ECE.
4. **Showcase Lecture ("Newton's Laws of Motion")**:
   - Course: `PHY101 - Classical Mechanics`
   - Complete 72.88-second audio chunk record with transcribed timestamps.
   - Board snapshot linked to `demo/assets/blackboard.jpg` with OCR extractions ($F=ma$, $\Sigma F=0$, $F_{AB} = -F_{BA}$) approved and reviewed.
   - Slide deck registered with 5 slide records matching `demo/assets/slides.pdf`.
   - Comprehensive structured Markdown notes with KaTeX equations, revision points, and board citations.
   - 5-question practice quiz spanning `mcq_single`, `mcq_multi`, `true_false`, and `short_answer` types with detailed explanations.
   - Flashcards (Leitner/FSRS intervals) and full glossary.
   - 18 completed student quiz attempts with realistic score distributions for analytics and insights.
   - HoD approval record logged and verified.
5. **Draft Lecture ("Friction & Inclined Planes")**:
   - Status: `scheduled` / draft.
   - Ready for live classroom recording or demo video capture.

---

### 2. Playwright Configuration (`playwright.config.ts`)
Configured Chromium browser launch flags to support media stream emulation without requiring a physical webcam or microphone:
```typescript
const isRealAi = process.argv.includes("--real-ai") || process.env.REAL_AI === "true";
if (isRealAi) {
  process.env.REAL_AI = "true";
  process.argv = process.argv.filter((arg) => arg !== "--real-ai");
}

// Chromium launch arguments configured:
launchOptions: {
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${path.resolve("demo/assets/lecture.wav")}`,
  ],
}
```

---

### 3. Core E2E Tests (`tests/e2e/core-flow.spec.ts`)
Two complete end-to-end user journeys:

1. **Teacher Flow**:
   - Logs in as `priya.sharma@lecturelens.dev`.
   - Navigates to `/faculty/lectures/new` and initiates a live lecture.
   - Starts recording with consent confirmation using the fake microphone stream (`demo/assets/lecture.wav`).
   - Draws free-body diagrams and equations on the smartboard canvas and validates stroke persistence.
   - Changes presentation slides using `demo/assets/slides.pdf`.
   - Uploads high-res board snapshot from `demo/assets/blackboard.jpg` via `/api/lectures/:id/board/photo`.
   - Ends lecture and triggers processing pipeline (`/api/lectures/:id/process`).
   - Inspects review studio (`/faculty/lectures/:id/review`), approves board extractions, handles HoD sign-off, and publishes to enrolled students.
2. **Student Flow**:
   - Logs in as enrolled student (`aarav.patel@lecturelens.dev`).
   - Opens the showcase lecture "Newton's Laws of Motion".
   - Verifies synchronized replay tabs (Board Pages, Slides, Interactive Transcript).
   - Reads structured KaTeX notes with section headers.
   - Takes practice quiz, answers questions, submits, and checks final score.

---

## File Ownership & Changes

### Files Created & Owned by Agent 7
- `demo/assets/lecture-script.md`: Spoken teacher narration script.
- `demo/assets/lecture.wav`: 12kHz 16-bit mono PCM audio (< 2MB).
- `demo/assets/blackboard.jpg`: Realistic blackboard chalkboard diagram (< 2MB).
- `demo/assets/slides.pdf`: 5-slide PDF presentation (< 2MB).
- `packages/db/src/seed-demo.ts`: Complete demo database seeder.
- `tests/e2e/core-flow.spec.ts`: Core teacher and student E2E test specs.
- `docs/handoff/agent-7.md`: This handoff document.

### Shared Files Modified
- `playwright.config.ts`: Added fake media stream flags and `--real-ai` argument handler.
- `package.json` & `packages/db/package.json`: Added `db:seed:demo` npm script.

---

## Findings & Notes for Other Agents

### 1. Postgres Enum Constraints (for Agent 6 / Backend)
When seeding and interacting with database tables, verify strict enum matching:
- `file_kind`: `"audio_chunk"`, `"board_snapshot"`, `"board_background"`, `"slide_deck"`, `"slide_thumbnail"`, `"avatar"`, `"export"`. Note: `board_photo` and `raw_audio` are invalid enum values.
- `audio_chunk_status`: `"received"`, `"transcribing"`, `"transcribed"`, `"failed"`, `"skipped"`. (`processed` is invalid).
- `timeline_event_type`: `"session_started"`, `"session_paused"`, `"session_resumed"`, `"session_ended"`, `"capture_interrupted"`, `"page_created"`, `"page_switched"`, `"page_cleared"`, `"slide_changed"`, `"deck_uploaded"`, `"bookmark"`.
- `question_type`: `"mcq_single"`, `"mcq_multi"`, `"true_false"`, `"fill_blank"`, `"match"`, `"short_answer"`, `"scenario"`.

### 2. TypeScript Error in Worker / Core (Agent 6)
During build/typecheck validation, `packages/core/src/services/processing.ts` had two TypeScript type discrepancies:
- Line 288: Accessing `.id` on an object type where `id` was undefined in type definition.
- Line 397: Missing property `sourceHash` on the params object passed to `computeAssetHash`.
Agent 7 did not modify `packages/core` to respect strict file ownership boundaries.

### 3. Chromium Fake Audio Requirements
When running Playwright tests or automated screen recordings with `--use-file-for-fake-audio-capture`, the audio file must be 16-bit linear PCM WAV. The generated `demo/assets/lecture.wav` adheres strictly to this format at 12,000 Hz mono (1.7 MB).

### 4. Turbopack Dev Server Reload Loop on Windows (Orchestrator / Agent 6)
On Windows, when running under `npm run dev` with Turbopack, any process writing to `apps/web/.next/dev/logs/next-development.log` or file modifications in the root tree triggers Turbopack's file watcher, which broadcasts a full-page reload to all connected browser clients. Because page requests trigger additional log entries, this can cause a rapid reload loop under test runners.
- **Fix applied in Seed**: `seed-demo.ts` creates persistent session records with pre-computed tokens for all key demo users (`owner`, `admin`, `priya`, `rajesh`, `hod`, `aarav`), and `tests/e2e/core-flow.spec.ts` pre-injects the `ll_session` cookie to bypass form submission churn entirely.
- **Recommendation**: Ensure the active Next.js dev server has `logging: { browserToTerminal: false }` loaded and consider ignoring `.next/**` in watcher patterns, or run E2E against `pnpm build && pnpm start`.

