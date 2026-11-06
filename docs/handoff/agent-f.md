# Agent F Handoff: Review Gate & DevOps

Commit: `ca1d2af` (`feat(review): add review gate, hod approval queue, docker and devops configs`)

## Scope & Owned Files
- `packages/core/src/services/delivery.ts` (Review gate status & enforcement)
- `apps/web/src/app/(app)/hod/approvals/**` (HoD approval dashboard & review queue)
- `docs/REVIEW_GATE.md` & `docs/DEPLOYMENT.md`
- `docker/Dockerfile.web` & `docker/Dockerfile.worker`
- `docker-compose.yml` & `docker-compose.vps.yml`
- `.github/workflows/ci.yml`
- `tests/integration/review-gate.test.ts`

---

## What was Built

### 1. Quality Review Gate (`packages/core/src/services/delivery.ts`)
- **Strict Pre-Send Validation (`publishAndSend`)**:
  - Enforces that no AI-generated content reaches students without faculty review:
    1. **Board Pages & Handwriting Approval**: All OCR vision extractions from blackboard/whiteboard photos must be explicitly approved.
    2. **Note Sections Review**: All low-confidence sections (`needsReview: true`) must be reviewed and accepted.
    3. **Practice Quiz Quality Checks**: Questions with quality flags (e.g., ambiguous distractors or missing explanations) must be corrected.
    4. **Enrollment Check**: The class section must have active enrolled students.
  - Rejects attempts to publish prematurely with typed `AppError("CONFLICT", ...)`.
- **Public Link Gating (`resolveLinkToken`)**:
  - Validates that access tokens only grant access if `lectureSessions.status === "published"`.
  - Blocks access to draft, processing, or pending approval sessions.

### 2. Head of Department (HoD) Approval Queue (`/hod/approvals`)
- Optional institutional governance gate toggled by `institutions.requireHodApproval = true`.
- **Workflow State Machine**:
  - On submission, lectures transition to `awaiting_approval`.
  - Accessible to HoDs under `/hod/approvals`, scoped to courses matching the HoD's assigned department (`userProfiles.departmentId`).
  - HoDs can inspect generated notes, board extractions, and quizzes before taking action:
    - **Approve (`approveLecture`)**: Transitions lecture to `published` and triggers distribution to students.
    - **Return with Feedback (`returnLecture`)**: Reverts lecture to `ready` status with mandatory audit feedback comments for the faculty member.

### 3. Containerization & Production Docker
- **`docker/Dockerfile.web`**:
  - Multi-stage Next.js 16 build utilizing Alpine Linux and `dumb-init`.
  - Leverages pnpm workspaces, pruned lockfiles, and Next.js standalone server output.
- **`docker/Dockerfile.worker`**:
  - Background asynchronous worker running under Node 22 Alpine.
  - Bundles native `ffmpeg` binaries and ONNX Whisper dependencies for offline audio transcription and media slicing.
- **Compose Topologies**:
  - `docker-compose.yml`: All-in-one local setup running Web, Worker, PostgreSQL, and storage.
  - `docker-compose.vps.yml`: Hardened production single-node deployment configuration with healthchecks and restart policies.

### 4. CI/CD Automation (`.github/workflows/ci.yml`)
- Automated GitHub Actions workflow triggered on pull requests and pushes to `main`:
  - Runs linting (`pnpm lint`), type checking across all workspace packages (`pnpm typecheck`), database migration checks, and full Vitest test execution (`pnpm test`).

---

## Verification
- Review gate integration test: `pnpm exec vitest run tests/integration/review-gate.test.ts` passes.
- Docker configuration syntax and Compose files validated.
