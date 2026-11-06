import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import * as fs from "node:fs";
import { initCursor, moveCursor, clickCursor, moveAndClick, highlightElement } from "./cursor";
import { initCaptions, setCaption, hideCaption } from "./captions";
import type { SceneHelpers } from "./types";

export interface RecorderOptions {
  fakeAudioCapturePath?: string;
  viewport?: { width: number; height: number };
}

export interface RecorderSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  helpers: SceneHelpers;
  stop: () => Promise<string>;
}

export const DEMO_PASSWORD = "Lecture123!";

/**
 * Creates an interactive Playwright recording session configured at 1080p (1920x1080).
 * Supports fake media stream and fake audio capture files (for Agent 8 core demo).
 */
export async function startRecording(
  outputDir: string,
  options: RecorderOptions = {}
): Promise<RecorderSession> {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const width = options.viewport?.width ?? 1920;
  const height = options.viewport?.height ?? 1080;

  const launchArgs = [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--window-size=${width},${height}`,
  ];

  if (options.fakeAudioCapturePath && fs.existsSync(options.fakeAudioCapturePath)) {
    launchArgs.push(`--use-file-for-fake-audio-capture=${options.fakeAudioCapturePath}`);
  }

  const browser = await chromium.launch({
    headless: true,
    args: launchArgs,
  });

  const context = await browser.newContext({
    viewport: { width, height },
    recordVideo: {
      dir: outputDir,
      size: { width, height },
    },
    permissions: ["microphone"],
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();

  // Re-inject overlays whenever page loads or navigates
  page.on("load", async () => {
    try {
      await initCursor(page);
      await initCaptions(page);
    } catch {
      // Ignore if page navigated away quickly
    }
  });

  const helpers: SceneHelpers = {
    moveSmooth: async (x: number, y: number, durationMs?: number) => {
      await moveCursor(page, x, y, durationMs);
    },
    clickPoint: async (x: number, y: number) => {
      await clickCursor(page, x, y);
    },
    moveAndClick: async (target, label) => {
      await moveAndClick(page, target, label);
    },
    highlight: async (target) => {
      await highlightElement(page, target);
    },
    showCaption: async (text: string) => {
      await setCaption(page, text);
    },
    hideCaption: async () => {
      await hideCaption(page);
    },
    sleep: async (ms: number) => {
      await page.waitForTimeout(ms);
    },
  };

  const stop = async (): Promise<string> => {
    await page.close();
    await context.close();
    await browser.close();

    const video = page.video();
    if (!video) {
      throw new Error("No recorded video found in Playwright session.");
    }
    const videoPath = await video.path();
    return videoPath;
  };

  return { browser, context, page, helpers, stop };
}

/**
 * Signs in as the specified user email via the /login form.
 * Clears cookies first to ensure a clean session switch between demo roles.
 */
export async function loginAs(
  page: Page,
  email: string,
  helpers: SceneHelpers,
  baseUrl = "http://localhost:3000"
): Promise<void> {
  await page.context().clearCookies();
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await initCursor(page);
  await initCaptions(page);

  const emailInput = page.getByLabel("Email").or(page.locator("input[type='email'], input[name='email']")).first();
  const passwordInput = page.getByLabel("Password").or(page.locator("input[type='password'], input[name='password']")).first();

  const isFormVisible = await emailInput.isVisible({ timeout: 6000 }).catch(() => false);
  if (isFormVisible) {
    await helpers.moveAndClick(emailInput, "Email input");
    await emailInput.fill(email);
    await helpers.sleep(150);

    await helpers.moveAndClick(passwordInput, "Password input");
    await passwordInput.fill(DEMO_PASSWORD);
    await helpers.sleep(150);

    const submitBtn = page.getByRole("button", { name: /Sign in|Log in/i }).first();
    await helpers.moveAndClick(submitBtn, "Sign in button");

    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 12000 }).catch(() => {});
    await page.waitForLoadState("domcontentloaded").catch(() => {});
  }

  await initCursor(page);
  await initCaptions(page);
}
