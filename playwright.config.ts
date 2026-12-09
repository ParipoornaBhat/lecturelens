import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { config, parse } from "dotenv";
import { readFileSync } from "node:fs";

// Handle --real-ai flag or REAL_AI env var
const realAiIndex = process.argv.indexOf("--real-ai");
const isRealAi = realAiIndex !== -1 || process.env.REAL_AI === "true";
if (realAiIndex !== -1) {
  process.argv.splice(realAiIndex, 1);
}

// E2E always runs against the *_test database, even with --real-ai (which only borrows the AI keys from .env).
const testEnv = parse(readFileSync(".env.test"));
if (isRealAi) {
  config({ path: ".env", override: true, quiet: true });
  process.env.REAL_AI = "true";
} else {
  config({ path: ".env.test", override: true, quiet: true });
  process.env.SPEECH_TO_TEXT_PROVIDER = "mock";
  process.env.LLM_PROVIDER = "mock";
  process.env.OCR_PROVIDER = "mock";
}
process.env.DATABASE_URL = testEnv.DATABASE_URL;

// A dedicated port so the suite never reuses a dev server that points at another database.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

// Web server and worker must share one database, or jobs queued by the web app are never picked up.
const serverEnv: Record<string, string> = {
  DATABASE_URL: testEnv.DATABASE_URL,
  APP_URL: BASE_URL,
  ...(isRealAi
    ? {}
    : {
        SPEECH_TO_TEXT_PROVIDER: "mock",
        LLM_PROVIDER: "mock",
        OCR_PROVIDER: "mock",
        // The suite runs a production build, which refuses mock providers unless explicitly allowed.
        ALLOW_MOCK_PROVIDERS_IN_PRODUCTION: "true",
      }),
};

const wavPath = path.resolve(process.cwd(), "demo/assets/lecture.wav").replace(/\\/g, "/");

/**
 * End-to-end tests run a production build of the web app on port 3100 plus the background worker,
 * both on the *_test database, which global setup re-seeds with demo data before every run.
 * A production build is used because `next dev` 16.4.5 throws a dev-only cookies InvariantError in
 * server actions, and because it matches what users run. It also runs alongside a normal dev server.
 * Chromium uses fake media device & UI flags and streams demo/assets/lecture.wav.
 */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "../lecturelens-data/test-results",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 300_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    permissions: ["microphone"],
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            `--use-file-for-fake-audio-capture=${wavPath}`,
          ],
        },
      },
    },
  ],
  webServer: [
    {
      command: `pnpm --filter @lecturelens/web exec next build && pnpm --filter @lecturelens/web exec next start -p ${PORT}`,
      url: `${BASE_URL}/api/health`,
      env: serverEnv,
      // Never reuse: a stale server on this port could point at another database or old code.
      reuseExistingServer: false,
      timeout: 600_000,
    },
    {
      // The background worker transcribes audio and generates notes/quizzes. Without it, jobs stay queued.
      command: "pnpm --filter @lecturelens/worker start",
      env: serverEnv,
      wait: { stdout: /worker starting/ },
      timeout: 180_000,
    },
  ],
});
