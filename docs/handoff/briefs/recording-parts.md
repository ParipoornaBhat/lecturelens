# Brief: finish multi-part recording upload (LectureLens)

Repo: D:\Codes\Inspirante\lecturelens (pnpm + Turborepo, Next.js 16 App Router, Drizzle + Postgres).

## Goal
Large lecture recordings (up to 300 MB) must upload in parts from the browser, be joined and converted by the background worker, and be cleaned up when abandoned. Small uploads keep working through the existing single-request route.

## Already done (do not redo)
- `packages/core/src/services/materials.ts` now exports:
  - `RECORDING_LIMITS`
  - `storeRecordingPart(user, lecture, body, { uploadId, index, count, totalBytes })`
  - `completeRecordingUpload(user, lecture, { uploadId, assetIds, totalBytes, fileName })`, which calls `enqueue("import-recording", ...)`
  - `importRecordingJob(payload)`, the worker job
  - `cleanupAbandonedRecordingUploads(olderThanMs?)`
  - `importRecording(user, lecture, body, originalName)`, kept for small files
- `packages/db/src/schema/enums.ts` has the new file kind `recording_upload`, with migration `packages/db/src/migrations/0006_recording_uploads.sql`.
- `packages/core/src/storage/cloudinary.ts` and `packages/core/src/storage/index.ts` implement Cloudinary storage with chunking. Tests: `tests/unit/cloudinary-storage.test.ts`.

## Tasks, in order
1. **Register the job.** In `packages/core/src/queue/index.ts`, add `"import-recording": { lectureId: string; actorId: string; assetIds: string[]; fileName: string }` to `JobMap`. Put it on `QUEUES.processing` in `JOB_QUEUE`. In `packages/core/src/jobs/handlers.ts`, add `"import-recording": (p) => importRecordingJob(p)`. Keep `handlers` fully typed (`{ [N in JobName]: ... }`).
2. **Routes.** Under `apps/web/src/app/api/lectures/[id]/recording/`:
   - `parts/route.ts` (POST): read `uploadId`, `index`, `count`, `totalBytes` from the form fields and `file` (a Blob). Call `getLectureForUser(user, id, "capture")` and `storeRecordingPart`. Return 201 with `{ assetId, index, size }`. Use `apiHandler` and `ok` from `@/server/api`, as the existing `route.ts` does.
   - `complete/route.ts` (POST): JSON body `{ uploadId, assetIds, totalBytes, fileName }` validated with zod. Call `completeRecordingUpload`. Return 202 with the result.
   - Leave the existing `route.ts` unchanged.
3. **Uploader.** In `apps/web/src/components/lecture/materials-uploader.tsx`, for the `recording` kind only: files of 20 MB or less keep using the single POST to `/recording`. Larger files are split into 16 MB pieces. Upload pieces sequentially to `/recording/parts`, with up to 2 retries per piece. Then call `/recording/complete`. Show upload progress as "Uploading part 3 of 19…". Keep the existing toast behaviour.
4. **Worker cleanup.** In `apps/worker/src/index.ts`, next to the existing `recoverStaleJobs` interval, call `cleanupAbandonedRecordingUploads()` once every hour. Log errors and never crash the loop.
5. **Tests.** Add `tests/unit/recording-parts.test.ts`. Cover:
   - Splitting is handled by the client, so test the server side: `storeRecordingPart` rejects bad index, count, uuid, empty and oversized parts, and sizes above `RECORDING_LIMITS.maxBytes`.
   - `completeRecordingUpload` rejects missing parts, parts from another user, wrong order, and a size mismatch.
   - Use the existing test helpers in `tests/helpers.ts` (`reseed`, `asUser`) and the same setup as `tests/integration/review-gate.test.ts`. Mock `ffmpeg` if needed.
6. **Verify.** Run `pnpm typecheck` and `pnpm exec vitest run`. Both must pass. Do NOT run `pnpm build`, `next build` or any production build.

## Constraints
- TypeScript strict. Do not weaken types with `any`.
- Do not change the Cloudinary driver's behaviour or its tests.
- Do not touch billing, auth, or the seed files.
- Do not add dependencies.
- Keep every file under ~400 lines. Split if needed.
- Files use CRLF line endings. Keep them.

## Report back
List every file changed, the output of `pnpm typecheck` and `vitest`, and anything not verified.

## Git
If you commit, use a single-line Conventional Commits message `type(scope): summary` with type one of feat, fix, refactor, perf, docs, style, test, build, ci, chore. No body and no trailers. Never add a Co-Authored-By line or any AI or Antigravity attribution. Do not push. Do not commit in this run: Claude will review and commit.
