import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

// Handle --real-ai flag or REAL_AI env var
const realAiIndex = process.argv.indexOf("--real-ai");
const isRealAi = realAiIndex !== -1 || process.env.REAL_AI === "true";
if (realAiIndex !== -1) {
  process.argv.splice(realAiIndex, 1);
}

if (isRealAi) {
  config({ path: ".env", override: true, quiet: true });
  process.env.REAL_AI = "true";
} else {
  config({ path: ".env.test", override: false, quiet: true });
  process.env.SPEECH_TO_TEXT_PROVIDER = process.env.SPEECH_TO_TEXT_PROVIDER || "mock";
  process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "mock";
  process.env.OCR_PROVIDER = process.env.OCR_PROVIDER || "mock";
}

const wavPath = path.resolve(process.cwd(), "demo/assets/lecture.wav").replace(/\\/g, "/");

/**
 * End-to-end tests run against the dev server (npm run dev) with seeded data.
 * Chromium uses fake media device & UI flags and streams demo/assets/lecture.wav.
 */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "../lecturelens-data/test-results",
  timeout: 300_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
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
  webServer: {
    command: isRealAi
      ? "npm run dev"
      : "cross-env SPEECH_TO_TEXT_PROVIDER=mock LLM_PROVIDER=mock OCR_PROVIDER=mock npm run dev",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
