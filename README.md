# LectureLens

**Lecture capture, grounded smart notes, practice quizzes, and college SaaS platform.**

LectureLens enables college faculty to teach as usual — with live voice, interactive smart board, and slides. After class, an automatic processing pipeline converts the captured lecture into a concise recap, four-part structured study notes, flashcards with spaced repetition, and an interactive practice quiz.

**Nothing reaches students until reviewed and approved.** The teacher inspects and edits any note section, confirms handwriting OCR extractions, and resolves quiz flags. If institution policy requires department oversight (`requireHodApproval`), the Head of Department approves the lecture via `/hod/approvals` before one-click delivery sends personal, no-login study links to every enrolled student.

---

## Contents

- [Key Highlights](#key-highlights)
- [Monorepo Architecture](#monorepo-architecture)
- [Quick Start (`pnpm local:dev`)](#quick-start-pnpm-localdev)
- [Seed Accounts & Roles](#seed-accounts--roles)
- [Environment Configuration Table](#environment-configuration-table)
- [Free-AI Setup & Quotas](#free-ai-setup--quotas)
- [Review Gate & HoD Approval Workflow](#review-gate--hod-approval-workflow)
- [Payment & Razorpay Setup](#payment--razorpay-setup)
- [Production Deployment Guides](#production-deployment-guides)
  - [Strategy A: Hybrid (Vercel Web + VPS Worker/Postgres + Cloudflare R2)](#strategy-a-hybrid-vercel-web--vps-worker--postgres--cloudflare-r2)
  - [Strategy B: All-in-One Docker Host](#strategy-b-all-in-one-docker-host)
- [Cloudflare R2 Object Storage](#cloudflare-r2-object-storage)
- [Git Commit Convention](#git-commit-convention)

---

## Key Highlights

- **100% Grounded Content**: Study notes, revision questions, and quizzes are derived exclusively from class transcript, slides, and board pages. Every bullet links back to a timestamped moment.
- **Strict Quality Review Gate**: Server-enforced publishing blocker. OCR board text, flagged sections, and quiz quality flags must be reviewed before sending.
- **HoD Approval Queue (`/hod/approvals`)**: Department heads review submissions, request revisions with comments, or authorize publication for their branch.
- **Zero Friction for Students**: One email per lecture, one personal token link (`/l/[token]`). No app installation or mandatory login required.
- **Spaced Repetition Flashcards**: Automatic FSRS-based flashcard review schedule with due dates.
- **Accreditation Ready**: Pre-formatted course outcomes, attendance, and reach metrics for NAAC / NBA documentation.
- **Cost-Effective SaaS**: Runs on free AI tiers (Groq, Gemini, OpenRouter) or 100% offline (local Whisper + extractive generation).

---

## Monorepo Architecture

LectureLens is structured as a Turborepo + pnpm workspace:

```
lecturelens/
├── apps/
│   ├── web/            # Next.js 16.4 App Router, Base UI, Tailwind 4, Server Actions
│   └── worker/         # Node 22 long-running processing worker, ffmpeg slicer, queue
├── packages/
│   ├── ai/             # AI provider registry, model fallback chains (Groq, Gemini, OpenRouter)
│   ├── config/         # Shared TypeScript configs and ESLint presets
│   ├── core/           # Core domain services (delivery, review gate, storage, mail, authz)
│   ├── db/             # Drizzle ORM schema, relations, migrations (0005_saas), seeds
│   └── ui/             # Reusable Base UI / Tailwind 4 component primitives
├── docker/
│   ├── Dockerfile.web     # Next.js standalone container
│   └── Dockerfile.worker  # Node 22 + ffmpeg background processing container
├── docker-compose.yml     # Local dev compose (Postgres 17, worker, web)
├── docker-compose.vps.yml # Production VPS compose (Postgres 17 + worker)
└── .github/workflows/ci.yml # GitHub Actions CI pipeline
```

---

## Quick Start (`pnpm local:dev`)

### Prerequisites
- Node.js 22+ (LTS)
- `pnpm` 9+ (`corepack enable pnpm`)
- PostgreSQL 17 running locally or via Docker
- `ffmpeg` installed on your system PATH (for audio chunking)

### Installation & Launch

1. Clone repository:
   ```bash
   git clone https://github.com/your-org/lecturelens.git
   cd lecturelens
   ```

2. Install dependencies:
   ```bash
   pnpm install
   ```

3. Configure environment:
   ```bash
   cp .env.example .env
   ```
   *Edit `.env` to verify your PostgreSQL connection (`DATABASE_URL`).*

4. Run the automated local startup script:
   ```bash
   pnpm local:dev
   ```
   `local:dev` automatically:
   - Verifies PostgreSQL connectivity
   - Creates the database if missing
   - Executes pending Drizzle migrations
   - Seeds realistic college data (institutions, branches, classes, students, HoDs, plans)
   - Starts both the Next.js web app (`localhost:3000`) and the processing worker simultaneously.

---

## Seed Accounts & Roles

Password for all seeded development accounts is: `Lecture123!`

| Role | Email | Purpose & Scope | Default Home |
| :--- | :--- | :--- | :--- |
| **Platform Owner** | `owner@lecturelens.dev` | Tenant list, MRR, usage meters, plan overrides | `/platform` |
| **Institution Admin** | `admin@lecturelens.dev` | Branches, semesters, classes, staff, billing | `/admin` |
| **Head of Department** | `hod@lecturelens.dev` | Department classes, faculty, review & approvals | `/hod/approvals` |
| **Faculty (Teacher)** | `priya.sharma@lecturelens.dev` | Capture lectures, smart board, review & send | `/faculty` |
| **Teaching Assistant**| `neha.bose@lecturelens.dev` | Assists with note review & section annotations | `/faculty` |
| **Student** | `aarav.patel@lecturelens.dev` | Study hub, flashcards, quizzes, lecture Q&A | `/student` |

---

## Environment Configuration Table

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `development` | Runtime environment: `development` / `test` / `production` |
| `APP_NAME` | No | `LectureLens` | Displayed product name in UI and emails (white-labeling) |
| `APP_URL` | Yes | `http://localhost:3000`| Canonical base URL for CSRF validation and student links |
| `DATABASE_URL` | Yes | — | PostgreSQL connection URI (`postgres://user:pass@host:5432/db`) |
| `AUTH_SECRET` | Yes | — | 32+ character random secret for session encryption and HMAC |
| `SESSION_TTL_DAYS` | No | `14` | Web session lifetime before re-authentication |
| `STORAGE_DRIVER` | Yes | `local` | `local` (disk) or `s3` (Cloudflare R2 / AWS S3) |
| `LOCAL_STORAGE_DIR` | If local | `../storage` | Directory for local file storage (keep outside git root) |
| `OBJECT_STORAGE_ENDPOINT`| If s3 | — | R2 endpoint: `https://<id>.r2.cloudflarestorage.com` |
| `OBJECT_STORAGE_REGION` | If s3 | `auto` | Set to `auto` for Cloudflare R2 |
| `OBJECT_STORAGE_BUCKET` | If s3 | — | Name of R2/S3 bucket |
| `OBJECT_STORAGE_ACCESS_KEY`| If s3 | — | R2 Access Key ID |
| `OBJECT_STORAGE_SECRET_KEY`| If s3 | — | R2 Secret Access Key |
| `QUEUE_DRIVER` | No | `postgres` | `postgres` (SKIP LOCKED) or `bullmq` (Redis) |
| `WORKER_CONCURRENCY` | No | `3` | Parallel step processing tasks per worker instance |
| `AI_TEXT_CHAIN` | No | `groq,gemini,openrouter,extractive` | Ordered fallback providers for notes & quizzes |
| `AI_VISION_CHAIN` | No | `gemini,openrouter` | Ordered providers for smart board OCR & diagrams |
| `AI_STT_CHAIN` | No | `groq,local-whisper` | Ordered providers for speech-to-text audio chunking |
| `GROQ_API_KEY` | Optional | — | Groq API key for high-speed transcription & LLM |
| `GEMINI_API_KEY` | Optional | — | Google Gemini API key for Flash multimodal processing |
| `OPENROUTER_API_KEY` | Optional | — | OpenRouter API key for free `:free` model tier |
| `GOOGLE_CLIENT_ID` | Optional | — | Google OAuth Client ID for Arctic authentication |
| `GOOGLE_CLIENT_SECRET` | Optional | — | Google OAuth Client Secret |
| `RAZORPAY_KEY_ID` | Optional | — | Razorpay checkout key ID |
| `RAZORPAY_KEY_SECRET` | Optional | — | Razorpay API secret key |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | — | Secret to verify Razorpay webhook signatures |
| `MAIL_PROVIDER` | No | `log` | `log` (stores in DB outbox), `smtp`, or `resend` |
| `RESEND_API_KEY` | If resend | — | API key for Resend email delivery |
| `STUDENT_LINK_TTL_DAYS` | No | `180` | Validity window of student personal lecture access links |

---

## Free-AI Setup & Quotas

LectureLens is engineered so colleges can run with zero recurring AI costs by utilizing generous hosted developer tiers:

1. **Speech-to-Text (Transcription)**:
   - **Groq Whisper (`whisper-large-v3-turbo`)**: Free tier limits explained in plain English:
     • **Short audio blocks**: You can only transcribe about 2 hours of audio every hour.
     • **Daily audio blocks**: You can only transcribe about 8 hours of audio total per day.
     • **File size**: Your audio file must be smaller than 25 MB.
     • **Speed limit**: You cannot send more than 20 audio files in a single minute.
   - **Local Whisper (`onnx-community/whisper-base`)**: Built-in offline ONNX model running inside the worker with zero external dependencies.

2. **Multimodal Board OCR (Handwriting & Diagrams)**:
   - **Google Gemini 2.0 Flash**: Generous free tier (up to 1,500 requests/day, 15 RPM) for transcribing board handwritten equations and diagrams.
   - **OpenRouter Free Vision**: `google/gemma-4-31b-it:free` and `nvidia/nemotron-3.5-super-vl:free`.

3. **Notes, Recap & Quiz Generation**:
   - **Google Gemini 2.0 Flash** + **Groq Llama 3.3 70B Versatile**: Instant notes and multi-part quiz generation.
   - **Extractive Offline Generator**: Offline rule-based summarizer that reconstructs notes from transcript segments without external API calls.

4. **Automatic Fallback & Cooldown**:
   - On 429 rate limit or network timeout, the provider registry enters cooldown and fails over to the next provider in the chain automatically.

---

## Review Gate & HoD Approval Workflow

Quality assurance is enforced at the core database and service layers:

```
[Lecture Ended] ──► [AI Draft Pipeline] ──► [Teacher Review Studio]
                                                    │
                                        ┌───────────┴───────────┐
                                        │ All 3 Gates Cleared?  │
                                        │ • Board OCR Approved  │
                                        │ • Note Sections OK    │
                                        │ • Quiz Quality OK     │
                                        └───────────┬───────────┘
                                                    │
                                  ┌─────────────────┴─────────────────┐
                                  ▼                                   ▼
                       [requireHodApproval = true]        [requireHodApproval = false]
                                  │                                   │
                                  ▼                                   │
                      [Submit for HoD Approval]                       │
                                  │                                   │
                        ┌─────────┴─────────┐                         │
                        ▼                   ▼                         │
                 [HoD Returns]        [HoD Approves]                  │
                 (With Feedback)     (At /hod/approvals)              │
                        │                   │                         │
                        └─────────► ◄───────┘                         │
                                    │                                 │
                                    └───────────────┬─────────────────┘
                                                    │
                                                    ▼
                                         [Send to Class via Email]
```

- **Server-Side Enforcement**: `packages/core/src/services/delivery.ts` blocks any attempt to publish unapproved extractions or lectures awaiting approval.
- **Student Privacy & Isolation**: Students can never view lectures unless in `published` status (`resolveLinkToken` and `learning.ts`).

---

## Payment & Razorpay Setup

LectureLens includes native subscription billing with Razorpay for college departments and campus plans.

### 1. Razorpay Dashboard Configuration
1. Obtain your API keys from [Razorpay Dashboard > Settings > API Keys](https://dashboard.razorpay.com/app/keys).
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in your `.env`.

### 2. Configure Webhook
1. Go to **Settings > Webhooks** in Razorpay Dashboard.
2. Click **Add New Webhook**.
3. Set Webhook URL:
   ```
   https://app.your-college.edu/api/webhooks/razorpay
   ```
4. Set Secret to a secure string and copy to `RAZORPAY_WEBHOOK_SECRET`.
5. Select active events:
   - `subscription.authenticated`
   - `subscription.activated`
   - `subscription.charged`
   - `subscription.cancelled`
   - `payment.captured`
   - `payment.failed`

### 3. GST & Tax Invoices
- All plan payments calculate 18% GST with GSTIN validation.
- Automated PDF tax invoices are generated via `jspdf` and stored in object storage.

---

## Production Deployment Guides

### Strategy A: Hybrid (Vercel Web + VPS Worker & Postgres + Cloudflare R2)

The recommended production architecture for maximum cost efficiency and scale:

1. **Deploy Background Worker & PostgreSQL on VPS**:
   ```bash
   git clone https://github.com/your-org/lecturelens.git /opt/lecturelens
   cd /opt/lecturelens
   cp .env.example .env.production
   # Populate .env.production with secure production credentials
   docker compose -f docker-compose.vps.yml up -d --build
   ```

2. **Deploy Web App on Vercel**:
   - Connect repository to Vercel with root directory set to `apps/web`.
   - Configure environment variables matching `.env.production`.
   - Vercel handles global edge distribution while the VPS worker handles ffmpeg audio processing.

### Strategy B: All-in-One Docker Host

Run all services (Next.js standalone + Worker + Postgres 17) on a single Linux server:

```bash
docker compose --profile web up -d --build
```
Apply migrations:
```bash
docker compose exec worker pnpm --filter @lecturelens/db db:migrate
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for detailed instructions.

---

## Cloudflare R2 Object Storage

LectureLens uses S3-compatible object storage for audio chunks, whiteboard images, PDF slide decks, and exported notes.

- Endpoint: `https://<account_id>.r2.cloudflarestorage.com`
- Region: `auto`
- Zero egress bandwidth charges.

See [docs/STORAGE_R2.md](docs/STORAGE_R2.md) for the complete configuration and CORS setup guide.

---

## Git Commit Convention

All commits in this repository strictly adhere to **Conventional Commits**:
- **Format**: `<type>(<scope>): <subject>` (e.g. `feat(delivery): enforce review gates on server`)
- **Strict rules**:
  - Exactly **one line** only.
  - **No commit body** or multi-line descriptions.
  - **No Co-Authored-By** trailers or AI attribution lines.
