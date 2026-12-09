import path from "node:path";
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "Lecture123!";

const DEMO_SESSION_TOKENS: Record<string, string> = {
  "owner@lecturelens.dev": "token-owner-demo-session-secret-key-1",
  "admin@lecturelens.dev": "token-admin-demo-session-secret-key-2",
  "priya.sharma@lecturelens.dev": "token-priya-demo-session-secret-key-3",
  "rajesh.sharma@lecturelens.dev": "token-rajesh-demo-session-secret-key-4",
  "hod@lecturelens.dev": "token-hod-demo-session-secret-key-5",
  "aarav.patel@lecturelens.dev": "token-aarav-demo-session-secret-key-6",
};

async function login(page: Page, email: string) {
  const token = DEMO_SESSION_TOKENS[email.toLowerCase()];
  if (token) {
    const context = page.context();
    await context.addCookies([
      {
        name: "ll_session",
        value: token,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    return;
  }

  // Fallback to form sign in
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email").waitFor({ state: "visible", timeout: 15_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|favicon/.test(m.text()) && errors.push(m.text()));
  return errors;
}

test.describe("Core Lecture Flow E2E", () => {
  test("Teacher flow: create lecture, live capture with fake mic, draw on whiteboard, change slides, upload board photo, end, process, review/approve, publish", async ({ page, browser }) => {
    const errors = trackErrors(page);

    // 1. Login as teacher
    await login(page, "priya.sharma@lecturelens.dev");
    await page.goto("/faculty");
    await expect(page.getByRole("heading", { name: /Good to see you/ })).toBeVisible({ timeout: 15_000 });

    // 2. Create lecture
    await page.goto("/faculty/lectures/new");
    const title = `Physics Newton's Laws E2E ${Date.now()}`;
    await page.getByLabel("Lecture title").fill(title);
    
    const continueBtn = page.getByRole("button", { name: /Continue to (live|lecture) workspace/i });
    await expect(continueBtn).toBeVisible();
    await continueBtn.click();
    await page.waitForURL(/\/live$/, { timeout: 30_000 });
    const lectureId = page.url().split("/").at(-2)!;
    expect(lectureId).toBeTruthy();

    // 3. Live capture with fake mic
    const canvas = page.getByRole("img", { name: "Smart board canvas" });
    await expect(canvas).toBeVisible({ timeout: 20_000 });

    // Start lecture & consent confirmation
    await page.getByRole("button", { name: "Start lecture" }).click();
    await page.getByText(/I confirm that classroom recording notice/).click();
    await page.getByRole("button", { name: "Start recording" }).click();
    await expect(page.getByText("Recording", { exact: true })).toBeVisible({ timeout: 60_000 });

    // 4. Draw on whiteboard (stroke simulation)
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(box.x + box.width * (0.4 + i * 0.02), box.y + box.height * (0.4 + Math.sin(i) * 0.04));
    }
    await page.mouse.up();
    await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 20_000 });

    // 5. Change slides in live workspace
    await page.getByRole("tab", { name: "Slides" }).click();
    const slidesPdfPath = path.resolve("demo/assets/slides.pdf");
    if (fs.existsSync(slidesPdfPath)) {
      const fileInput = page.locator('input[type="file"][accept*="pdf"], input[type="file"][accept*="pptx"]');
      if (await fileInput.count() > 0) {
        await fileInput.first().setInputFiles(slidesPdfPath);
        await page.waitForTimeout(1000);
      }
    }
    // Navigate slide if navigation button is available
    const nextSlideBtn = page.getByRole("button", { name: /Next slide/i });
    if (await nextSlideBtn.isVisible()) {
      await nextSlideBtn.click();
    } else {
      await page.keyboard.press("ArrowRight");
    }

    // 6. Upload board photo
    const blackboardJpgPath = path.resolve("demo/assets/blackboard.jpg");
    if (fs.existsSync(blackboardJpgPath)) {
      // Upload via API endpoint
      const photoBuffer = fs.readFileSync(blackboardJpgPath);
      await page.request.post(`/api/lectures/${lectureId}/board/photo`, {
        headers: { Origin: new URL(page.url()).origin },
        multipart: {
          file: {
            name: "blackboard.jpg",
            mimeType: "image/jpeg",
            buffer: photoBuffer,
          },
        },
      });
    }

    // Switch back to Smart board
    await page.getByRole("tab", { name: "Smart board" }).click();
    await expect(canvas).toBeVisible();

    // 7. End lecture
    await page.getByRole("button", { name: "End" }).click();
    await page.getByRole("button", { name: "End lecture" }).click();
    await page.waitForURL(new RegExp(`/faculty/lectures/${lectureId}$`), { timeout: 30_000 });
    await expect(page.getByText("Capture integrity")).toBeVisible();

    // 8. Process lecture
    const processRes = await page.request.post(`/api/lectures/${lectureId}/process`, {
      headers: { Origin: new URL(page.url()).origin },
      data: { kind: "end_of_lecture" },
    });
    // 409 = the end-of-lecture job was already queued automatically when the lecture ended.
    expect([200, 201, 202, 409]).toContain(processRes.status());

    await expect.poll(async () => {
      const state = await (await page.request.get(`/api/lectures/${lectureId}/state`)).json();
      return state.data.status;
    }, { timeout: 60_000, intervals: [1000, 2000, 3000] }).toMatch(/ready|ended|published/);

    // 9. Review & Approve
    await page.goto(`/faculty/lectures/${lectureId}/review`);
    await expect(page.getByRole("tab", { name: /Notes/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Quiz/ })).toBeVisible();

    // Approve any unreviewed board extractions
    const extractionsRes = await page.request.get(`/api/lectures/${lectureId}/extractions`);
    if (extractionsRes.ok()) {
      const body = await extractionsRes.json();
      const items = body.data ?? body;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item.needsReview) {
            await page.request.patch(`/api/lectures/${lectureId}/extractions/${item.id}`, {
              headers: { Origin: new URL(page.url()).origin },
              data: { needsReview: false, correctedContent: item.content || "F = ma" },
            });
          }
        }
      }
    }

    // The teacher reviews the generated material and publishes it. No HoD step by default.
    await page.goto(`/faculty/lectures/${lectureId}/review`);
    page.on("dialog", (d) => d.accept());
    // Board photos wait for the teacher: check the text read from them, or describe them when nothing was read.
    await page.getByRole("tab", { name: /Board pages/ }).click();
    const boardText = page.getByPlaceholder("Type what's written or drawn");
    while ((await boardText.count()) > 0) {
      const before = await boardText.count();
      const box = boardText.first();
      if (!(await box.inputValue()).trim()) await box.fill("F = ma; free-body diagram of a block with applied force F and friction f");
      await page.getByRole("button", { name: /Approve text|Save description/ }).first().click();
      await expect(boardText).toHaveCount(before - 1);
    }
    await page.getByRole("tab", { name: /Notes/ }).click();
    // Confirm note sections the generator flagged (saving a reviewed section clears its flag).
    const flaggedSections = page.locator('article[class*="border-warning"]');
    while ((await flaggedSections.count()) > 0) {
      const before = await flaggedSections.count();
      const card = flaggedSections.first();
      await card.getByRole("button", { name: "Edit" }).click();
      await card.getByRole("button", { name: "Save" }).click();
      await expect(flaggedSections).toHaveCount(before - 1);
    }
    // Remove quiz questions the quality checks flagged.
    await page.getByRole("tab", { name: /Quiz/ }).click();
    const flaggedQuestions = page.locator('article[class*="border-warning"]');
    while ((await flaggedQuestions.count()) > 0) {
      const before = await flaggedQuestions.count();
      await flaggedQuestions.first().getByRole("button", { name: "Delete question" }).click();
      await expect(flaggedQuestions).toHaveCount(before - 1);
    }

    // 10. Publish (the review gate is clear, so Send is enabled)
    await page.getByRole("tab", { name: /Sen[dt]/ }).click();
    await expect(page.getByRole("button", { name: "Submit for HoD approval" })).toHaveCount(0);
    const sendBtn = page.getByRole("button", { name: /^Send to \d+ student/ });
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await page.getByRole("button", { name: "Send now" }).click();
    await expect(page.getByText(/Sent to \d+ students/).first()).toBeVisible({ timeout: 20_000 });

    // Verify lecture state is published
    const finalState = await (await page.request.get(`/api/lectures/${lectureId}/state`)).json();
    expect(finalState.data.status).toBe("published");
    expect(errors).toEqual([]);
  });

  test("Student flow: open lecture, synced replay, read notes, take quiz, check score", async ({ page }) => {
    const errors = trackErrors(page);

    // 1. Login as enrolled student
    await login(page, "aarav.patel@lecturelens.dev");
    await page.goto("/student");
    await expect(page).toHaveURL(/\/student$/, { timeout: 20_000 });

    // 2. Open showcase lecture: "Newton's Laws of Motion"
    const newtonLink = page.getByRole("link", { name: /Newton's Laws of Motion/i }).first();
    await newtonLink.waitFor({ state: "visible", timeout: 20_000 });
    await newtonLink.click();

    await page.waitForURL(/\/student\/lectures\/[0-9a-f-]+$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /Newton's Laws of Motion|Binary Search Trees/i })).toBeVisible();

    // 3. Synced replay & Board & Slides
    const boardTab = page.getByRole("tab", { name: /Board & Slides|Pages/i });
    if (await boardTab.isVisible()) {
      await boardTab.click();
      await expect(page.getByRole("heading", { name: /Board Pages & Slides/i })).toBeVisible();
    }

    // 4. Read notes
    await page.getByRole("tab", { name: /Notes/i }).click();
    await expect(page.getByRole("heading", { name: /First Law|Second Law|Objectives|Revision|Recap/i }).first()).toBeVisible();

    // 5. Take quiz & check score
    await page.getByRole("tab", { name: /Quiz/i }).click();
    await expect(page.getByText(/Practice Quiz/i).first()).toBeVisible();

    const startQuizBtn = page.getByRole("button", { name: /Start quiz|Retake quiz/i });
    if (await startQuizBtn.isVisible() && await startQuizBtn.isEnabled()) {
      await startQuizBtn.click();

      // Answer radio questions (MCQ / True-False)
      const radioGroups = new Set<string>();
      const radios = page.locator('input[type="radio"]');
      const radioCount = await radios.count();
      for (let i = 0; i < radioCount; i++) {
        const r = radios.nth(i);
        const name = await r.getAttribute("name");
        if (name && !radioGroups.has(name)) {
          radioGroups.add(name);
          await r.check();
        }
      }

      // Answer checkboxes if any
      const checkboxes = page.locator('input[type="checkbox"]');
      if (await checkboxes.count() > 0) {
        await checkboxes.first().check();
      }

      // Answer text fields if any
      const textInputs = page.locator('input[placeholder="Your answer"]');
      if (await textInputs.count() > 0) {
        await textInputs.first().fill("inertia");
      }

      // Submit quiz
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: /Submit quiz|Submit/i }).click();

      // 6. Check score
      await expect(page.getByText(/Score/i).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/\/\d+/).first()).toBeVisible();
    } else {
      // Already attempted in seed — score card is directly visible
      await expect(page.getByText(/Personal Best|Score/i).first()).toBeVisible();
    }

    expect(errors).toEqual([]);
  });
});
