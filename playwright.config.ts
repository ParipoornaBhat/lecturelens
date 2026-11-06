import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the dev server (npm run dev) with seeded data.
 * Chromium uses a fake microphone so audio capture can be exercised headlessly.
 */
export default defineConfig({
  testDir: "tests/e2e",
  // Keep artefacts outside the project so the dev server does not see file changes.
  outputDir: "../lecturelens-data/test-results",
  // Generous: on a cold dev server each new route compiles on first visit.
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
        launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
      },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
