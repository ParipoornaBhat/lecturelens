import * as fs from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { initCursor, moveCursor, clickCursor, moveAndClick, highlightElement } from "../lib/cursor";
import { initCaptions, setCaption, hideCaption } from "../lib/captions";
import { DEMO_PASSWORD, DEMO_SESSION_TOKENS } from "../lib/recorder";
import type { SceneHelpers } from "../lib/types";
import { getAssetPath } from "./assets";

export interface CoreRecorderSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  helpers: SceneHelpers;
  stop: () => Promise<string>;
}

/**
 * Creates a Playwright recording session configured at 1080p (1920x1080)
 * with fake audio capture hooked to lecture.wav.
 */
export async function startCoreRecording(
  outputDir: string,
  audioFilePath?: string
): Promise<CoreRecorderSession> {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const wavFile = audioFilePath || getAssetPath("lecture.wav");
  const args = [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--window-size=1920,1080",
  ];

  if (fs.existsSync(wavFile)) {
    args.push(`--use-file-for-fake-audio-capture=${wavFile}`);
  }

  const browser = await chromium.launch({
    headless: true,
    args,
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: {
      dir: outputDir,
      size: { width: 1920, height: 1080 },
    },
    permissions: ["microphone"],
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();

  page.on("load", async () => {
    try {
      await initCursor(page);
      await initCaptions(page);
    } catch {
      // Ignore navigation races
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
    return await video.path();
  };

  return { browser, context, page, helpers, stop };
}

/**
 * Signs in as specified user via the /login form.
 */
export async function loginAs(
  page: Page,
  email: string,
  helpers: SceneHelpers,
  baseUrl = "http://localhost:3000"
): Promise<void> {
  const token = DEMO_SESSION_TOKENS[email.toLowerCase()];
  const urlObj = new URL(baseUrl);

  // Clear existing cookies
  await page.context().clearCookies();

  // Pre-seed authenticated session cookie for bulletproof authentication
  if (token) {
    await page.context().addCookies([
      {
        name: "ll_session",
        value: token,
        domain: urlObj.hostname,
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
  }

  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await initCursor(page);
  await initCaptions(page);

  // If still on /login, animate form fill
  if (page.url().includes("/login")) {
    const emailInput = page.getByLabel("Email").or(page.locator("input[type='email'], input[name='email']")).first();
    const passwordInput = page.getByLabel("Password").or(page.locator("input[type='password'], input[name='password']")).first();

    const isFormVisible = await emailInput.isVisible({ timeout: 2000 }).catch(() => false);
    if (isFormVisible) {
      await helpers.moveAndClick(emailInput, "Email input");
      await emailInput.fill(email);
      await helpers.sleep(150);

      await helpers.moveAndClick(passwordInput, "Password input");
      await passwordInput.fill(DEMO_PASSWORD);
      await helpers.sleep(150);

      const submitBtn = page.getByRole("button", { name: /Sign in|Log in/i }).first();
      await helpers.moveAndClick(submitBtn, "Sign in button");
      await helpers.sleep(400);
    }
  }

  await initCursor(page);
  await initCaptions(page);
}
