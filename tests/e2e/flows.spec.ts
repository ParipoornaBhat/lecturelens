import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "Lecture123!";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|favicon/.test(m.text()) && errors.push(m.text()));
  return errors;
}

test("admin sees the console; a student is kept out of it", async ({ page, browser }) => {
  const errors = trackErrors(page);
  await login(page, "admin@lecturelens.dev");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Institution overview" })).toBeVisible();
  await page.getByRole("link", { name: "Courses & offerings" }).first().click();
  await expect(page.getByText("Data Structures")).toBeVisible();
  expect(errors).toEqual([]);

  const ctx = await browser.newContext();
  const student = await ctx.newPage();
  await login(student, "aarav.patel@lecturelens.dev");
  await expect(student).toHaveURL(/\/student$/);
  await student.goto("/admin");
  await expect(student.getByText("You don't have access to that page")).toBeVisible();
  await ctx.close();
});

test("faculty captures a lecture: board persists across refresh, audio is chunked and transcribed", async ({ page }) => {
  const errors = trackErrors(page);
  await login(page, "priya.sharma@lecturelens.dev");
  await expect(page.getByRole("heading", { name: /Good to see you/ })).toBeVisible();

  await page.goto("/faculty/lectures/new");
  const title = `E2E lecture ${Date.now()}`;
  await page.getByLabel("Lecture title").fill(title);
  await page.getByRole("button", { name: "Continue to live workspace" }).click();
  await page.waitForURL(/\/live$/);
  const lectureId = page.url().split("/").at(-2)!;

  // Draw a stroke with the pen tool.
  const canvas = page.getByRole("img", { name: "Smart board canvas" });
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.35);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.35 + i * 0.02), box.y + box.height * (0.35 + Math.sin(i) * 0.05));
  await page.mouse.up();
  await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 15_000 });

  const board = await page.request.get(`/api/lectures/${lectureId}/board`);
  expect((await board.json()).data.strokes).toHaveLength(1);

  // Refresh – the stroke is restored from the server.
  await page.reload();
  await expect(canvas).toBeVisible();
  const restored = await page.request.get(`/api/lectures/${lectureId}/board`);
  expect((await restored.json()).data.strokes).toHaveLength(1);

  // Start with consent → microphone (fake device) → wait for the first 15 s chunk.
  await page.getByRole("button", { name: "Start lecture" }).click();
  await page.getByText(/I confirm that classroom recording notice/).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.getByText("Recording", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/\[Mock transcription\]/).first()).toBeVisible({ timeout: 45_000 });

  // End the lecture.
  await page.getByRole("button", { name: "End" }).click();
  await page.getByRole("button", { name: "End lecture" }).click();
  await page.waitForURL(new RegExp(`/faculty/lectures/${lectureId}$`));
  await expect(page.getByText("Capture integrity")).toBeVisible();
  const state = await (await page.request.get(`/api/lectures/${lectureId}/state`)).json();
  // Ending starts notes/quiz generation automatically.
  expect(["ended", "processing", "ready"]).toContain(state.data.status);
  expect(errors).toEqual([]);
});

test("admin creates a custom role, assigns it, and views the portal as a faculty member (read-only)", async ({ page }) => {
  const errors = trackErrors(page);
  await login(page, "admin@lecturelens.dev");

  // Custom role, starting from Faculty permissions.
  await page.goto("/admin/roles");
  await page.getByRole("button", { name: "New role" }).click();
  const roleName = `Exam Coordinator ${Date.now() % 100000}`;
  await page.getByLabel("Role name").fill(roleName);
  await page.getByLabel("Start from").selectOption({ label: "Copy permissions of Faculty" });
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page.getByRole("columnheader", { name: new RegExp(roleName) })).toBeVisible();

  // Assign it to Rahul alongside Faculty.
  await page.goto("/admin/users?q=rahul");
  await page.getByRole("button", { name: "Actions for Rahul Verma" }).click();
  await page.getByRole("menuitem", { name: "Edit roles" }).click();
  await page.getByRole("checkbox", { name: new RegExp(roleName) }).check();
  await page.getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByRole("cell", { name: new RegExp(roleName) })).toBeVisible();

  // View as Priya (faculty).
  await page.goto("/admin/users?q=priya");
  await page.getByRole("button", { name: "Actions for Priya Sharma" }).click();
  await page.getByRole("menuitem", { name: /View as Priya/ }).click();
  await page.getByRole("button", { name: /View as Priya/ }).click();
  await page.waitForURL(/\/faculty$/);
  await expect(page.getByText(/you're viewing as/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Good to see you, Priya/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start new lecture" })).toHaveCount(0);

  // Writes are refused on the server, not just hidden.
  const res = await page.request.post(`/api/lectures/00000000-0000-0000-0000-000000000000/state`, {
    headers: { Origin: new URL(page.url()).origin },
    data: { action: "start", clientEventId: "imp-test-0001" },
  });
  expect(res.status()).toBe(403);

  // Admins themselves can't be impersonated (no nested escalation): return first.
  await page.getByRole("button", { name: "Return to my account" }).click();
  await page.waitForURL(/\/admin\/users/);
  await expect(page.getByText(/you're viewing as/i)).toHaveCount(0);

  await page.goto("/admin/audit?action=user");
  await expect(page.getByText("user.impersonate.start").first()).toBeVisible();
  await expect(page.getByText("user.impersonate.stop").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("faculty reviews generated material; a student opens the emailed link, takes the quiz and asks a question", async ({ page, browser }) => {
  const errors = trackErrors(page);
  // Review studio for the seeded lecture (generated + sent earlier in this dev database, or now).
  await login(page, "priya.sharma@lecturelens.dev");
  await page.goto("/faculty/lectures?q=Binary");
  await page.getByRole("link", { name: /Binary Search Trees/ }).first().click();
  await expect(page.getByText("Notes, recap & quiz")).toBeVisible();
  const lectureUrl = page.url();
  const lectureId = lectureUrl.split("/").pop()!;

  // Make sure there is something to review and send.
  const state = await (await page.request.get(`/api/lectures/${lectureId}/state`)).json();
  if (state.data.status === "ended") {
    await page.request.post(`/api/lectures/${lectureId}/process`, { headers: { Origin: new URL(lectureUrl).origin }, data: { kind: "end_of_lecture" } });
    await expect.poll(async () => (await (await page.request.get(`/api/lectures/${lectureId}/process`)).json()).data?.status, { timeout: 60_000 }).toBe("completed");
  }
  await page.goto(`/faculty/lectures/${lectureId}/review`);
  await expect(page.getByRole("tab", { name: /Notes/ })).toBeVisible();
  await expect(page.getByText("Quick revision").first()).toBeVisible();
  // Review gate: confirm note sections the generator flagged (saving a reviewed section clears its flag).
  const flaggedSections = page.locator('article[class*="border-warning"]');
  while ((await flaggedSections.count()) > 0) {
    const before = await flaggedSections.count();
    const card = flaggedSections.first();
    await card.getByRole("button", { name: "Edit" }).click();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(flaggedSections).toHaveCount(before - 1);
  }
  await page.getByRole("tab", { name: /Quiz/ }).click();
  await expect(page.getByText("Quiz settings")).toBeVisible();
  // Review gate: remove questions the quality checks flagged (a teacher could also edit them).
  page.on("dialog", (d) => d.accept());
  const flaggedCards = page.locator('article[class*="border-warning"]');
  while ((await flaggedCards.count()) > 0) {
    const before = await flaggedCards.count();
    await flaggedCards.first().getByRole("button", { name: "Delete question" }).click();
    await expect(flaggedCards).toHaveCount(before - 1);
  }

  await page.getByRole("tab", { name: /Sen[dt]/ }).click();
  // The teacher reviews and publishes directly: no HoD sign-off step by default.
  await expect(page.getByRole("button", { name: "Submit for HoD approval" })).toHaveCount(0);
  const sendBtn = page.getByRole("button", { name: /^Send to \d+ student/ });
  await expect(sendBtn).toBeVisible();
  await sendBtn.click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByText(/Sent to \d+ students/).first()).toBeVisible();
  expect(errors).toEqual([]);

  // Find Aarav's personal link in the outbox (MAIL_PROVIDER=log) via the admin console.
  const admin = await browser.newContext();
  const ap = await admin.newPage();
  await login(ap, "admin@lecturelens.dev");
  await ap.goto("/admin/outbox");
  await ap.getByRole("link", { name: /Binary Search Trees/ }).filter({ hasText: "aarav.patel" }).first().click();
  const html = await ap.locator("iframe").getAttribute("srcdoc");
  const link = /href="([^"]*\/l\/[A-Za-z0-9_-]+)"/.exec(html ?? "")?.[1];
  expect(link).toBeTruthy();
  await admin.close();

  // The student needs no login.
  const anon = await browser.newContext();
  const sp = await anon.newPage();
  const studentErrors = trackErrors(sp);
  await sp.goto(new URL(link!).pathname);
  await expect(sp.getByRole("heading", { name: /Binary Search Trees/ })).toBeVisible();
  await expect(sp.getByText(/Recap/).first()).toBeVisible();
  // The quiz lives in its own tab of the study hub.
  await sp.getByRole("tab", { name: /Quiz/ }).click();
  // The seeded student may already have used every attempt in earlier runs.
  const start = sp.getByRole("button", { name: /Start quiz|Retake quiz|No attempts remaining/ });
  await expect(start).toBeVisible();
  if (await start.isEnabled()) {
    await start.click();
    const radios = sp.locator('input[type="radio"]');
    const groups = new Set<string>();
    for (const r of await radios.all()) {
      const name = await r.getAttribute("name");
      if (name && !groups.has(name)) { groups.add(name); await r.check(); }
    }
    for (const t of await sp.locator('main input[placeholder="Your answer"], main textarea[placeholder^="Explain"]').all()) await t.fill("height");
    sp.once("dialog", (d) => d.accept());
    await sp.getByRole("button", { name: "Submit quiz" }).click();
    await expect(sp.getByText("Score", { exact: true })).toBeVisible();
  }
  await sp.getByRole("tab", { name: /Ask AI/ }).click();
  await sp.getByPlaceholder(/Ask a question about this lecture/).fill("What does search time depend on?");
  await sp.getByRole("button", { name: "Send question" }).click();
  await expect(sp.getByText("Here's what the lecture says")).toBeVisible();
  expect(studentErrors).toEqual([]);
  await anon.close();
});
