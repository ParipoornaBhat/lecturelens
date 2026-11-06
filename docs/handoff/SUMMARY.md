# LectureLens Multi-Tenant SaaS Handoff & Architecture Summary

## 1. Executive Summary

LectureLens has been converted into a production-ready, multi-tenant B2B SaaS platform designed for Indian colleges and global higher-education institutions. The transformation was completed through a monorepo conversion and coordinated parallel engineering streams covering multi-provider AI fallback chains, academic division/class management with HoD scoping, self-serve SaaS onboarding and invitations, Razorpay billing with GST compliance and usage limits, a strict teacher review gate with HoD approvals, and a modern student study hub featuring FSRS spaced repetition and PWA capabilities.

---

## 2. Monorepo Architecture

The repository is structured as a **Turborepo** monorepo using **pnpm workspaces**:

```
lecturelens/
├── apps/
│   ├── web/                    # Next.js 16.4 App Router, Cache Components, React 19, Tailwind v4
│   └── worker/                 # Background processor for STT, Vision OCR, notes & quiz generation
├── packages/
│   ├── ai/                     # Multi-provider AI orchestration, chains, cooldowns & usage recording
│   ├── config/                 # Shared TypeScript configurations
│   ├── core/                   # Shared business services, domain logic, authz & session management
│   ├── db/                     # Drizzle ORM schema, migrations & seed scripts
│   └── ui/                     # Shared UI components, design tokens & shadcn primitives
├── docs/                       # Architectural handoff docs & deployment guides
└── docker-compose.yml          # Containerized web, worker, and PostgreSQL deployment
```

### Build & Test Status
- **Turborepo Build**: Successful across all 7 packages.
- **Next.js Production Build**: 60 static, partial prerender, and dynamic routes compiled with Turbopack.
- **Unit & Integration Tests**: 12 test suites, 89 tests passing (100% pass rate).
- **Static Analysis**: ESLint 0 errors, TypeScript typecheck passes across all packages.

---

## 3. Database & Schema (`0005_saas.sql`)

The database migration introduces comprehensive multi-tenancy and SaaS constructs:
- **Tenant Scoping**: All institutional data is strictly partitioned by `institution_id`.
- **Class Groups (`class_groups`)**: Academic divisions with section, semester number, academic year, and branch associations.
- **Class Enrollments & Course Sync (`class_enrollments`, `class_course_offerings`)**: Automatic bi-directional synchronization between class rosters and course offering enrollments.
- **SaaS Plans & Subscriptions (`plans`, `subscriptions`, `invoices`, `tenant_usage`)**: Tiered licensing (`free`, `pro`, `campus` — Free Trial, Department Pro, Campus Enterprise) with seat quotas, audio minutes tracking, and storage limits.
- **Invitations (`invitations`)**: Secure token-based staff, teacher, and student onboarding.
- **AI Usage Tracking (`ai_usage_records`)**: Per-tenant, per-provider token and audio-second auditing.
- **Review Gate & Approvals (`lectures.review_state`, `lecture_approvals`)**: Strict audit workflow preventing draft lectures, unreviewed OCR, and flagged quizzes from being delivered to students.
- **FSRS Flashcards (`student_flashcard_reviews`)**: Full FSRS spaced repetition state tracking (stability, difficulty, reps, lapses, state).

---

## 4. Subsystem Implementation Details

### A. Multi-Provider AI Fallback Chain (`@lecturelens/ai`)
- **Configurable Fallback Chains**:
  - **Speech-to-Text (`AI_STT_CHAIN`)**: Defaults to `groq,local-whisper`.
  - **Text Generation (`AI_TEXT_CHAIN`)**: Defaults to `groq,gemini,openrouter,extractive`.
  - **Vision OCR (`AI_VISION_CHAIN`)**: Defaults to `gemini,openrouter`.
- **429 Rate-Limit Cooldown**: In-memory timestamp tracker puts failing or rate-limited providers in cooldown for 60 seconds and seamlessly cascades to the next available provider.
- **Extractive Offline Generator**: Deterministic zero-API fallback that synthesizes structured notes and review quizzes directly from raw transcripts.
- **Usage Auditing**: Automatically records token counts, estimated costs, and durations into `ai_usage_records`.
- **Multilingual Translation**: On-demand translation of generated notes into Hindi, Marathi, Tamil, Telugu, and other regional languages.
- **Free Tier Documentation**: Explicitly documents Groq Whisper limits (2h audio/hr, 8h/day, 25MB max file, 20 files/min) in README and provider settings.

### B. Divisions, Classes & HoD Branch Scoping
- **Branch Naming**: Uses standard Indian engineering terminology ("Branch" instead of generic "Department").
- **Class Groups (`/admin/classes`)**:
  - Class creation with standard naming (`[Branch Code]-[Semester][Section]`, e.g., `CSE-4B`).
  - Class advisor assignment and roster management.
  - Course offering auto-enrollment synchronization when students are added or removed.
- **Bulk CSV Import (`/admin/import`)**:
  - Handles CSV uploads with headers: `name,email,reg_no,branch_code,semester,section`.
  - Auto-creates class groups if missing and enrolls students into matching branch/semester course offerings.
- **HoD Branch Scoping**: Head of Department role is strictly scoped to view and approve only lectures, courses, and classes within their assigned branch.

### C. SaaS Onboarding, Auth & Invitations
- **Marketing & Pricing**:
  - Public marketing site with Hero, Features, Live Workflow demo, Testimonials, FAQ, and CTA.
  - Pricing page with INR currency, annual discounts (2 months free), and comparison tables.
- **Self-Serve Onboarding (`/signup` & `/onboarding`)**:
  - 5-step guided wizard: Institution setup -> Branches -> Academic Year -> Teacher Invitations -> Sample Classes & Courses.
  - Resumable state persistence based on existing tenant records.
- **Invitations (`/invite/[token]`)**:
  - Tokenized invitations for Admins, HoDs, Faculty, and Students.
- **Google OAuth via Arctic**:
  - Secure OpenID Connect authentication restricted to existing active users or users with valid invitation tokens.
  - Auto-accepts invitations and provisions role permissions upon verified OAuth callback.

### D. Billing, Usage Limits & Platform Console
- **Subscription Engine**:
  - Tiered plans: Free Trial (`free`), Department Pro (`pro`, ₹4,999/mo), Campus Enterprise (`campus`, ₹19,999/mo).
  - Razorpay subscription integration with checkout modals and webhook verification (`subscription.activated`, `payment.captured`, etc.).
  - Itemized 18% GST (CGST 9% + SGST 9%) calculations with Indian Rupee formatting.
  - Server-side PDF invoice generation using `jspdf`.
- **Resource Limit Enforcement (`assertWithinLimits`)**:
  - Hard quotas on active seats, monthly processed audio minutes, and storage bytes.
  - Throws `AppError("PLAN_LIMIT_EXCEEDED")` with actionable upgrade links when exceeded.
- **Platform Owner Console (`/platform`)**:
  - Superadmin console for managing multi-tenant institutions, tracking aggregate MRR, extending trials, and reviewing contact leads.

### E. Teacher Review Gate & DevOps
- **Quality Review Gate**:
  - Blocks publishing or sending to students if there are pending OCR extractions, unreviewed note sections, or flagged quiz questions.
  - Configurable HoD approval requirement: When enabled, lectures must be submitted to and approved from `/hod/approvals`.
- **Containerization**:
  - Multi-stage `Dockerfile.web` and `Dockerfile.worker` leveraging pnpm workspaces and dumb-init.
  - `docker-compose.yml` for local all-in-one execution and `docker-compose.vps.yml` for single-node VPS hosting.
- **CI/CD Pipeline**:
  - GitHub Actions workflow (`.github/workflows/ci.yml`) executing linting, typechecking, database migrations, and vitest test runs on every pull request.

### F. Student Study Hub & UI/UX Experience
- **WCAG AA Compliance**: High-contrast modern design tokens with full light/dark mode support.
- **Collapsible App Shell**: Branch-aware navigation, command palette (`⌘K`), notification center, and mobile navigation bar.
- **Three-Way Teacher Chooser**: Intuitive capture screen allowing teachers to select:
  1. Live smartboard capture + voice.
  2. Slide deck upload + voice.
  3. Audio-only lecture recording.
- **Student Study Hub**:
  - Spaced repetition flashcards powered by the `ts-fsrs` algorithm (Again, Hard, Good, Easy ratings with calculated stability and difficulty).
  - Client-side text-to-speech reading with speed controls (0.75x to 2x).
  - One-click PDF lecture summary export.
  - PWA manifest (`manifest.webmanifest`) and service worker (`sw.js`) for mobile offline support.

---

## 5. Verification Commands

To verify the complete monorepo locally:

```bash
# 1. Monorepo dependencies & TypeScript typecheck
pnpm install
pnpm exec turbo run typecheck

# 2. Linting (0 errors)
pnpm exec eslint --quiet

# 3. Unit and Integration Test Suite (89 tests)
pnpm test

# 4. Production Monorepo Build (all packages)
pnpm build
```

---

## 6. Environment Reference

Ensure `.env` contains:
```env
APP_NAME=LectureLens
APP_URL=http://localhost:3000
DATABASE_URL=postgres://postgres:postgres@localhost:5432/lecturelens
AUTH_SECRET=<32+ character random secret>
STORAGE_DRIVER=local
LOCAL_STORAGE_DIR=./storage
QUEUE_DRIVER=postgres

# AI Chains
AI_TEXT_CHAIN=groq,gemini,openrouter,extractive
AI_VISION_CHAIN=gemini,openrouter
AI_STT_CHAIN=groq,local-whisper

# Keys
GROQ_API_KEY=gsk_...
GEMINI_API_KEY=AIza...
OPENROUTER_API_KEY=sk-or-v1-...

# Billing
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
```
