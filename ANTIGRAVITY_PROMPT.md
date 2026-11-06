# LectureLens → SaaS: multi-agent build brief

Paste everything below the line into Antigravity.

---

You are the **orchestrator** for turning **LectureLens** (`D:\Codes\Inspirante\lecturelens`) into a SaaS product that colleges can buy and that is ready to deploy. Run **Phase 0 alone first**, then run **Agents A–F in parallel**, then **Phase Z alone**. Each agent works only inside the files it owns (listed below). If an agent needs something outside its files, it writes a note in `docs/handoff/<agent>.md` instead of editing.

## Product in one paragraph
LectureLens lets a teacher teach as usual: live voice transcript, smart board, PPT/PDF slides. A teacher can also upload a phone recording, photos of the physical blackboard, or a slide deck afterwards. AI turns this into a recap, four-part notes, flashcards and a quiz. **Nothing reaches students until the teacher reviews and approves it** (and, optionally, the HoD). Students get a study hub per lecture. Colleges are organised as Institution → Branch (department) → Programme → Class (semester + section) → Students and Teachers. Colleges sign up on their own, start a trial, and pay with Razorpay.

## Current state (read before changing anything)
- Next.js 16.4 App Router, React 19, TypeScript, Tailwind 4, shadcn/ui on Base UI, Drizzle ORM + PostgreSQL, Zod 4.
- **Server actions and route handlers do all server work. Do not add Hono or a separate API server.**
- Background worker: `workers/index.ts`, with a Postgres `SKIP LOCKED` queue (`src/lib/queue`). It is long-running because jobs use ffmpeg and Whisper and take minutes.
- **This Next.js has breaking changes.** Read `AGENTS.md` and the relevant guide in `node_modules/next/dist/docs/` before writing Next code. The middleware file is `src/proxy.ts`. Route types come from `next typegen`.
- Already built (latest commit `feat(ai): add openrouter, groq, board ocr and material uploads`):
  - `src/lib/ai/config.ts`: resolved AI config, free OpenRouter model lists.
  - `src/lib/ai/generation/llm.ts`: `OpenAICompatibleModel` with a model fallback list, `extractJson`, `repairJson`.
  - `src/lib/ai/ocr.ts`: `readBoardImage` (vision OCR).
  - `src/lib/ai/speech-to-text/index.ts`: `groq` preset.
  - `src/server/services/materials.ts`: board-photo upload, and recording import (ffmpeg → 4-minute Opus chunks).
  - `src/components/lecture/materials-uploader.tsx`.
  - OCR runs inside `extractBoard` in `src/server/services/processing.ts`.
  - The review Board tab shows the board image next to the OCR text, with an Approve button.
  - `src/db/schema/classes.ts` (`class_groups`, `class_group_members`, `class_group_offerings`) and migration `0004`.
- Existing patterns to reuse:
  - `guarded()` and `assertInInstitution()` in `src/server/actions/admin.ts`
  - `requireUser`, `can`, `getLectureForUser` in `src/server/authz.ts`
  - `audit()` in `src/server/audit.ts`
  - `storeFile` and `readFileAsset` in `src/server/services/files.ts`
  - `PageHeader`, `SectionCard`, `StatCard`, `EmptyState` in `src/components/layout/page.tsx`
  - `FormDialog`, `ActionForm`, `TextField`, `SelectField` in `src/components/forms/*`
  - the permission catalogue in `src/lib/permissions`
- Local DB: PostgreSQL 17 on Windows (`postgres:postgres@localhost:5432`). Databases `lecturelens` and `lecturelens_test` exist. `.env.local` and `.env.test` exist and are git-ignored.
- Tests: Vitest (`tests/unit`, `tests/integration`, 50 passing) and Playwright (`tests/e2e`).

## Rules for every agent
1. Commit messages are **one line, Conventional Commits** (`feat(scope): …`, `fix: …`, `refactor: …`). **No body. No Co-Authored-By. No AI attribution.**
2. Use pnpm only. **Only Phase 0 runs `pnpm install` or adds dependencies.** If you need a package, ask in your handoff note.
3. **Only Phase 0 and Phase Z touch `packages/db/src/migrations`.** Parallel agents use the schema that Phase 0 creates and never run `db:generate`.
4. Files use CRLF line endings on Windows. Keep the existing style. Validate every input with Zod. Every query is scoped to the user's institution. Write an audit log entry for sensitive actions.
5. Before you finish, run `pnpm typecheck`, `pnpm lint` and `pnpm test`. Add or extend tests for what you built. Make 2–4 small commits on your own branch `agent/<letter>-<name>`.
6. Do not weaken security: CSRF/origin checks, signed media URLs, the read-only impersonation rule, and server-side authorization on every page and action.
7. UI is mobile-first and works in dark mode, with loading, empty and error states. Product tone: calm, academic and trustworthy, in the style of Linear, Notion or Coconote. Don't use flashy gradients everywhere.

---

## Phase 0: Monorepo and shared schema (one agent, runs first, everyone else waits)
**Goal:** a pnpm and Turborepo workspace with every shared schema change and dependency in place, so parallel agents never conflict.

1. Restructure the repository. Use thunder-stack (`D:\Codes\Working\thunder-stack`) only as inspiration: root scripts, `scripts/setup-env`, `local:dev`. Don't copy its folder layout.
   ```
   apps/web        ← src/app, src/components, src/server/actions, route handlers, proxy, public, next.config.ts
   apps/worker     ← workers/index.ts (+ job handler wiring)
   packages/db     ← @lecturelens/db: schema, relations, migrations, migrate.ts, seed.ts, client
   packages/ai     ← @lecturelens/ai: src/lib/ai/*
   packages/core   ← @lecturelens/core: env, services, queue, storage, mail, permissions, validation, logging, auth, errors, authz helpers
   packages/ui     ← @lecturelens/ui: src/components/ui/* + globals.css theme tokens
   packages/config ← tsconfig base, eslint preset
   ```
   - Internal packages export TypeScript source with no build step. Add `transpilePackages` in `apps/web/next.config.ts`.
   - Tailwind 4 `@source` must include `packages/ui`.
   - Keep the `@/` alias inside `apps/web` and use package imports across packages.
   - Keep the `server-only` stubs for tests.
2. Use one root `.env`: `apps/web/next.config.ts` calls `loadEnvConfig(repoRoot)`, and the worker and scripts use dotenv on the root file. Move `.env.local` to the root `.env`, and `.env.test` stays at the root.
3. Root scripts:
   - `pnpm dev` (turbo: web + worker)
   - `pnpm local:dev`: check Postgres, create the DB if it's missing, migrate, seed if empty, then run dev
   - `pnpm db:generate|migrate|seed|studio`
   - `pnpm build`, `typecheck`, `lint`, `test`, `test:e2e`
   - Delete `package-lock.json`.
4. Add **all** dependencies the parallel agents need now: `razorpay`, `arctic` (Google OAuth), `@serwist/next` or a hand-written service worker for the PWA, and `ts-fsrs` (spaced repetition). Add anything else listed under the agents below.
5. **Shared schema changes, generated as one migration `0005_saas`:**
   - `institutions`: `plan` (enum free/pro/campus), `status` (trial/active/past_due/cancelled/suspended), `trialEndsAt`, `seatLimit`, `aiMinutesLimit`, `logoAssetId`, `brandColor`, `gstin`, `billingAddress` (jsonb), `requireHodApproval` (bool)
   - `invitations` (institution, email, roleKey, departmentId, classGroupId, tokenHash, expiresAt, acceptedAt, invitedById)
   - `oauth_accounts` (userId, provider, providerAccountId)
   - `plans` (key, name, priceInrPaise, interval, seatLimit, aiMinutesLimit, features jsonb, razorpayPlanId, isPublic)
   - `subscriptions` (institutionId, planKey, razorpaySubscriptionId, status, currentPeriodEnd, cancelAtPeriodEnd)
   - `invoices` (institutionId, razorpayPaymentId, amountPaise, gstPaise, status, issuedAt, pdfAssetId)
   - `usage_counters` (institutionId, month `YYYY-MM`, audioSeconds, aiRuns, ocrPages, storageBytes; unique per institution and month)
   - `contact_leads` (name, email, phone, college, message, createdAt)
   - `notifications` (userId, kind, title, body, href, readAt)
   - `flashcard_reviews` (userId, flashcardId, FSRS state jsonb, dueAt)
   - `lecture_status` enum: add `awaiting_approval`
   - `user_profiles`: add `classGroupId`
   - Permissions to add to the catalogue and default roles: `platform.admin`, `lectures.approve`, `billing.manage`, `classes.manage`. Add a system role `hod`, scoped to its department.
6. Seed: three plans, one demo institution on a trial, two branches, two classes with students, an HoD, and a platform owner (`owner@lecturelens.dev`).
7. Make sure the app runs and every existing test passes. Commit: `refactor: convert to pnpm turborepo monorepo`, then `feat(db): add saas schema`.

---

## Parallel agents (start together after Phase 0)

### Agent A: AI provider chain (owns `packages/ai/**`, `packages/core/src/env.ts` AI section, `apps/web/src/server/actions/ai.ts`, `apps/web/src/app/(app)/admin/settings/**`)
- A provider registry with presets:
  - `groq` (`https://api.groq.com/openai/v1`)
  - `gemini` (`https://generativelanguage.googleapis.com/v1beta/openai`)
  - `openrouter`
  - `ollama`
  - `openai-compatible`
  - `extractive` (offline)
  - `local-whisper`
- Env chains: `AI_TEXT_CHAIN=groq,gemini,openrouter,extractive`, `AI_VISION_CHAIN=gemini,openrouter`, `AI_STT_CHAIN=groq,local-whisper`. Each provider has its own key and model list (`GROQ_API_KEY`, `GROQ_TEXT_MODELS`, `GEMINI_API_KEY`, `GEMINI_TEXT_MODELS`, `GEMINI_VISION_MODELS`, `OPENROUTER_API_KEY`, `OPENROUTER_TEXT_MODELS`, `OPENROUTER_VISION_MODELS`). Keep backward compatibility with `LLM_PROVIDER` and the related variables.
- On 429, 5xx, timeout, empty reply or a schema mismatch, fall back to the next model, then the next provider. Reuse `OpenAICompatibleModel.generate`.
- Add a per-provider cooldown in memory: after a 429, skip that provider for the `retry-after` period.
- Record which provider and model answered in `aiGenerationRuns`.
- Increment `usage_counters` (`aiRuns`, `ocrPages`, `audioSeconds`) through a small `recordUsage()` in `@lecturelens/core`. You own that function.
- Speed:
  - Parallel chunk transcription (`WORKER_CONCURRENCY`).
  - Parallel notes, quiz and study aids for hosted providers.
  - OCR three pages at a time.
  - A notes-translation function (`translateNotes(lectureId, lang: "kn" | "hi")`) for Agent E.
- Admin → Settings: show the chain per capability, and run the "Test providers" check against each provider in the chain.
- Tests: chain fallback, cooldown, and usage recording (mock `fetch`).

### Agent B: Divisions, classes and HoD (owns `apps/web/src/app/(app)/admin/classes/**`, `admin/structure/**`, `admin/import/**`, `admin/users/**`, `apps/web/src/server/actions/classes.ts`, `packages/core/src/services/classes.ts`, the department scope in `packages/core/src/authz*`)
- In the UI, call departments **"Branches"**.
- `/admin/classes`: classes grouped by branch, showing member counts and linked courses.
- `/admin/classes/[id]`:
  - add students by pasting emails or roll numbers, or by CSV
  - remove students
  - assign a class advisor
  - link course offerings: enroll every member, and students added later are enrolled automatically; removing a student from the class drops them from the class's courses
- HoD role:
  - sees and manages only their branch's classes, teachers, students, lectures and reports
  - can approve lectures (`lectures.approve`)
  - enforce this in authz as well as the nav
- Extend the CSV import with `branch, semester, section` columns. It creates or reuses the class, adds the student, and enrolls them.
- People page: filter by role, branch and class; an invite button (it calls Agent C's `createInvitation()`; if that isn't there yet, use a stub and leave a handoff note).
- Tests: enrollment sync, HoD scoping, CSV import.

### Agent C: SaaS, onboarding and auth (owns `apps/web/src/app/(marketing)/**`, `apps/web/src/app/(auth)/**`, `apps/web/src/app/onboarding/**`, `apps/web/src/app/api/auth/**`, `packages/core/src/services/{invitations,signup}.ts`, `packages/core/src/auth/oauth.ts`)
- **Marketing site**:
  - `/` landing page: hero, how it works (Teach → AI drafts → Teacher approves → Students study), features, for-teachers and for-students sections, security and privacy, FAQ, and a call to action
  - `/pricing`, built from the `plans` table
  - `/contact`, which stores a lead in `contact_leads` and emails sales
  - `/terms` and `/privacy`
  - fast and SEO-friendly: metadata, Open Graph image, sitemap, robots
- **Self-serve signup** (`/signup`): college name, admin name, email and password. This creates the institution (14-day trial on Pro limits) and the admin, then goes to `/onboarding`.
- **Onboarding wizard**: branches → academic year and semesters → invite teachers and import students by CSV → first course and class → done. It can be resumed, and shows a checklist on the admin dashboard.
- **Invitations**: `createInvitation()`, an email with a link to `/invite/[token]`, then set a password or continue with Google. The role, branch and class are applied when the invite is accepted.
- **Google sign-in** with `arctic`. Only existing users or emails with an invitation can sign in. Link the account to `oauth_accounts`. Reuse the session creation in `packages/core/src/auth/session.ts`.
- Show a trial banner and handle an expired trial (read-only plus an upgrade call to action). The banner component goes in `apps/web/src/components/billing/trial-banner.tsx`, which you own.

### Agent D: Billing, usage limits and platform console (owns `apps/web/src/app/(app)/admin/billing/**`, `apps/web/src/app/platform/**`, `apps/web/src/app/api/webhooks/razorpay/**`, `packages/core/src/services/{billing,limits,platform}.ts`)
- `limits.ts`: `assertWithinLimits(institutionId, kind)` checks seats, AI minutes a month and storage against the plan. It returns friendly `AppError`s with an upgrade link.
  - Call it from recording import, audio chunk receive, process start and user creation. Those call sites belong to other agents, so add only the one-line call and list it in your handoff note.
- **Razorpay**:
  - create plans and subscriptions from `/admin/billing` through Checkout
  - webhook `/api/webhooks/razorpay`: verify the signature, handle the events idempotently, and update `subscriptions`, `institutions.status`/`plan` and `invoices`
  - GST fields: GSTIN, address, 18% GST shown separately
  - an invoice PDF with `jspdf`
  - cancel and resume
  - test mode only during development
- `/admin/billing`: current plan, a usage meter for each limit (from `usage_counters`), a plan comparison, invoices, and billing details.
- **Platform owner console** at `/platform` (`platform.admin`):
  - tenant list with plan, status, usage and MRR
  - tenant detail: extend the trial, change the plan, suspend or resume, and open the admin as "view as" (reuse impersonation)
  - leads list
- Tests: webhook signature verification and idempotency, limit checks.

### Agent E: UI/UX and student experience (owns `packages/ui/**`, `apps/web/src/components/layout/**`, `apps/web/src/components/student/**`, `apps/web/src/app/(learn)/**`, `apps/web/src/app/(app)/student/**`, `apps/web/src/app/(app)/faculty/page.tsx`, `apps/web/src/app/(app)/faculty/lectures/new/**`, `apps/web/public/**`, the PWA manifest and service worker)
- Refresh the design tokens: brand colour, radius, elevation, typography scale, and subtle motion with `tw-animate-css`. Use consistent skeletons and empty states. Pass WCAG AA contrast in light and dark mode.
- **App shell**:
  - collapsible sidebar with branch and class context
  - ⌘K command palette (`cmdk`): lectures, courses, people, actions
  - notifications bell reading the `notifications` table
  - user menu
  - bottom tab bar on mobile
- **Teacher**:
  - the dashboard shows a review queue ("N lectures waiting for your review"), recent lectures and quick actions
  - `/faculty/lectures/new` becomes a three-way chooser: **Teach live**, **Upload a recording**, **Upload slides + board photos**. It reuses `MaterialsUploader`.
- **Student study hub** (`(learn)` lecture view):
  - tabs for Notes, Flashcards (FSRS spaced repetition with `ts-fsrs` and `flashcard_reviews`), Quiz, Ask AI (chat grounded on the lecture, using the existing `/api/learn/[lectureId]/ask`), Board & Slides
  - "Listen to notes" with browser `speechSynthesis`
  - translate notes to Kannada or Hindi (calls Agent A's `translateNotes`)
  - download as PDF
  - progress ring, and a streak on the student dashboard
- **PWA**: manifest, icons and an installable service worker. Cache the shell offline only, not private data.

### Agent F: Review gate, DevOps and docs (owns `packages/core/src/services/delivery.ts`, the Send tab in `apps/web/src/app/(app)/faculty/lectures/[id]/review/**`, `apps/web/src/app/(app)/hod/**` (approval queue), `docker/**`, `docker-compose.yml`, `.github/**`, `README.md`, `docs/**` except `docs/handoff`, `.env.example`)
- **Review gate**:
  - Send is blocked on the server while any of these are pending: OCR board text awaiting approval, note sections that need review, or quiz quality flags.
  - The Send tab shows a checklist with a link to each pending item.
  - If `institutions.requireHodApproval` is on, "Submit for approval" sets the lecture to `awaiting_approval`. The HoD gets a notification and approves or returns it with a comment at `/hod/approvals`, and the teacher is then notified. Only after approval can the lecture be sent.
  - Students see `published` lectures only. Verify this in `learning.ts`.
- **Docker**:
  - `docker/Dockerfile.web` (Next standalone) and `docker/Dockerfile.worker` (Node 22 + ffmpeg)
  - `docker-compose.yml` with `postgres:17`, `worker` and an optional `web`, plus health checks and volumes
  - `docker-compose.vps.yml` for production: Postgres + worker on a VPS, while the web app runs on Vercel
- **Storage**: document Cloudflare R2 with `STORAGE_DRIVER=s3` (endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`).
- **CI** (`.github/workflows/ci.yml`): pnpm with cache, a Postgres 17 service, then typecheck, lint, test and build.
- **README**: product overview, monorepo layout, `pnpm local:dev` quick start, the full env table (below), deploy guides (Vercel web + VPS worker/Postgres + R2, and an all-in-one Docker VPS), Razorpay setup and webhook URL, free-AI setup with limits, and the commit convention.
- `.env.example`: every variable, grouped and commented.

---

## Phase Z: Integration and QA (one agent, after A–F)
1. Merge the `agent/*` branches into `master` in this order: A, B, C, D, F, E. Resolve conflicts, then apply every `docs/handoff/*.md` request.
2. If an agent needed schema changes, generate one follow-up migration.
3. Run `pnpm typecheck && pnpm lint && pnpm test && pnpm build`. Fix all failures.
4. End-to-end check in a browser:
   - sign up a college, complete onboarding, create a branch and a class, import students, link a course
   - as a teacher: upload a recording and board photos, generate, approve the OCR text, confirm Send is blocked until approval, submit, HoD approves, send
   - as a student: open the lecture, study flashcards, take the quiz, ask the AI
   - billing upgrade in Razorpay test mode
   - platform console view of the tenant
5. Extend the Playwright tests to cover that flow. Commit `test: cover saas end-to-end flow`.
6. Write `docs/handoff/SUMMARY.md`: what was built, what's left, and any risks.

## Env the owner fills in (all free tiers)
| Variable | Get it from | Notes |
|---|---|---|
| `DATABASE_URL` | local Postgres / VPS Postgres | `postgres://postgres:postgres@localhost:5432/lecturelens` locally |
| `AUTH_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` | |
| `APP_URL`, `APP_NAME` | your domain | |
| `GROQ_API_KEY` | console.groq.com/keys | Whisper large-v3-turbo; free tier around 2,000 transcriptions a day (check console) |
| `GEMINI_API_KEY` | aistudio.google.com/apikey | Flash models for text and vision; limits shown per project in AI Studio |
| `OPENROUTER_API_KEY` | openrouter.ai/settings/keys | `:free` models, 20 req/min, 50/day (1,000/day after a one-time $10 credit) |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Cloudflare → R2 | 10 GB free |
| `RESEND_API_KEY` or `SMTP_URL` | resend.com / Gmail app password | |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | console.cloud.google.com → OAuth | redirect `${APP_URL}/api/auth/google/callback` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | dashboard.razorpay.com (test mode) | webhook `${APP_URL}/api/webhooks/razorpay` |

No hosted free AI tier is truly unlimited. The provider chain spreads load across Groq, Gemini and OpenRouter, and falls back to local Whisper and the offline extractive generator, which never run out.
