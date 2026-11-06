import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { loginAs } from "./lib/recorder";
import type { Scene, SceneContext, SceneHelpers } from "./lib/types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * SaaS Tour Video (tour.mp4) scenes:
 * 1. Landing page ("LectureLens turns every lecture into reviewed notes, quizzes and flashcards.")
 * 2. Capture modes: slides + audio and audio-only uploads (PDF + recording)
 * 3. HoD approvals queue -> approve
 * 4. Student study hub: translate notes to Hindi, listen (TTS), PDF export
 * 5. Admin: branches -> classes -> CSV import of students -> send invitation
 * 6. Admin billing: plan, usage meters, Razorpay checkout modal (test mode, stop before payment)
 * 7. Platform console: MRR and tenants
 * 8. Outro: logo + "Start free" + URL
 */
export const TOUR_SCENES: Scene[] = [
  // Scene 1: Landing page
  {
    id: "scene-01-landing",
    name: "Landing page",
    caption: "LectureLens turns every lecture into reviewed notes, quizzes and flashcards.",
    voiceover:
      "LectureLens turns every classroom lecture into reviewed notes, adaptive quizzes, and interactive flashcards.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(ctx.baseUrl, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "LectureLens turns every lecture into reviewed notes, quizzes and flashcards."
      );
      await helpers.sleep(800);

      // Smooth scroll down to highlight value proposition features
      await page.evaluate(() => {
        window.scrollBy({ top: 480, behavior: "smooth" });
      });
      await helpers.sleep(1600);

      // Scroll smoothly back up toward the hero CTA
      await page.evaluate(() => {
        window.scrollBy({ top: -300, behavior: "smooth" });
      });
      await helpers.sleep(1000);

      const heroCta = page.getByRole("link", { name: /Start free|Get started|Try demo/i }).first();
      if (await heroCta.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(heroCta);
        await helpers.sleep(1000);
      }
    },
  },

  // Scene 2: Capture modes: slides + audio and audio-only uploads (PDF + recording)
  {
    id: "scene-02-capture-modes",
    name: "Capture modes & uploads",
    caption: "Capture modes: slides + audio and audio-only uploads (PDF + recording).",
    voiceover:
      "Flexible capture modes let teachers record live smartboard audio, upload existing voice recordings, or drop slide decks and materials.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "priya.sharma@lecturelens.dev", helpers, ctx.baseUrl);
      await page.goto(`${ctx.baseUrl}/faculty/lectures/new`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Capture modes: slides + audio and audio-only uploads (PDF + recording)."
      );
      await helpers.sleep(1000);

      // Highlight the capture chooser cards
      const liveMode = page.locator("button:has-text('Teach Live')").first();
      const recordingMode = page.locator("button:has-text('Upload a Recording')").first();
      const materialsMode = page.locator("button:has-text('Upload Materials')").or(page.locator("button:has-text('Materials')")).first();

      if (await liveMode.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(liveMode);
        await helpers.sleep(700);
      }

      // Click Upload a Recording (audio-only upload mode)
      if (await recordingMode.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(recordingMode, "Audio recording mode");
        await helpers.sleep(900);
      }

      // Click Materials & Slides mode
      if (await materialsMode.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(materialsMode, "Slides + Materials mode");
        await helpers.sleep(900);
      }

      // Enter lecture title
      const titleInput = page.getByLabel("Lecture title").or(page.locator("input[placeholder*='title' i]")).first();
      if (await titleInput.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(titleInput);
        await titleInput.fill("Operating Systems: Process Scheduling & CPU Queues");
        await helpers.sleep(600);
      }
    },
  },

  // Scene 3: HoD approvals queue -> approve
  {
    id: "scene-03-hod-approvals",
    name: "HoD approvals queue",
    caption: "HoD approvals queue: department review before release.",
    voiceover:
      "Department heads review faculty submissions in the HoD approvals queue and release verified lectures with a single click.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "hod@lecturelens.dev", helpers, ctx.baseUrl);
      await page.goto(`${ctx.baseUrl}/hod/approvals`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "HoD approvals queue: department review before release."
      );
      await helpers.sleep(1000);

      // Highlight the review gate policy banner
      const statGate = page.locator("text=Review Policy").or(page.locator("text=HoD Gate Active")).first();
      if (await statGate.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(statGate);
        await helpers.sleep(800);
      }

      // If an approval card exists, click Approve lecture -> Confirm in modal
      const approveBtn = page.getByRole("button", { name: /Approve lecture|Approve/i }).first();
      if (await approveBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
        await helpers.moveAndClick(approveBtn, "Approve lecture button");
        await helpers.sleep(800);

        // Confirm in dialog if opened
        const confirmBtn = page.getByRole("button", { name: /Confirm|Release|Approve/i }).last();
        if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await helpers.moveAndClick(confirmBtn, "Confirm approval");
          await helpers.sleep(1200);
        }
      } else {
        // Queue clear empty state display
        const emptyBadge = page.locator("text=All caught up").or(page.locator("text=Queue is clear")).first();
        if (await emptyBadge.isVisible({ timeout: 2000 }).catch(() => false)) {
          await helpers.highlight(emptyBadge);
        }
        await helpers.sleep(1800);
      }
    },
  },

  // Scene 4: Student study hub: translate notes to Hindi, listen (TTS), PDF export
  {
    id: "scene-04-student-study-hub",
    name: "Student study hub",
    caption: "Student study hub: translate notes to Hindi, listen (TTS), and PDF export.",
    voiceover:
      "In the student study hub, learners can translate notes to Hindi, listen with built-in voice playback, and export beautiful offline PDFs.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "aarav.patel@lecturelens.dev", helpers, ctx.baseUrl);
      await page.goto(`${ctx.baseUrl}/student`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Student study hub: translate notes to Hindi, listen (TTS), and PDF export."
      );
      await helpers.sleep(900);

      // Navigate to first lecture view
      const firstLecture = page.locator("a[href*='/student/lectures/']").first();
      if (await firstLecture.isVisible({ timeout: 3000 }).catch(() => false)) {
        await helpers.moveAndClick(firstLecture);
        await page.waitForLoadState("domcontentloaded").catch(() => {});
      } else {
        // Direct fallback to seeded lecture
        await page.goto(`${ctx.baseUrl}/student`, { waitUntil: "domcontentloaded" });
      }
      await helpers.sleep(1000);

      // 1. Highlight and click Hindi translation button
      const hindiBtn = page.locator("button:has-text('हिंदी')").or(page.locator("button:has-text('Hindi')")).first();
      if (await hindiBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(hindiBtn, "Translate to Hindi");
        await helpers.sleep(1200);
      }

      // 2. Highlight Listen to notes TTS button
      const listenBtn = page.getByRole("button", { name: /Listen to notes|Listen/i }).first();
      if (await listenBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(listenBtn);
        await helpers.sleep(900);
      }

      // 3. Highlight Download / Export PDF button
      const pdfBtn = page.getByRole("button", { name: /Download PDF|Export PDF|PDF/i }).first();
      if (await pdfBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(pdfBtn);
        await helpers.sleep(900);
      }
    },
  },

  // Scene 5: Admin: branches -> classes -> CSV import of students -> send invitation
  {
    id: "scene-05-admin-structure-roster",
    name: "Admin structure & roster import",
    caption: "Admin: branches -> classes -> CSV import of students -> send invitation.",
    voiceover:
      "College administrators manage departments and class divisions, bulk-import student rosters via CSV, and send automated email invitations.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "admin@lecturelens.dev", helpers, ctx.baseUrl);

      // 1. Branches / Department structure
      await page.goto(`${ctx.baseUrl}/admin/structure`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Admin: branches -> classes -> CSV import of students -> send invitation."
      );
      await helpers.sleep(1000);
      const branchRow = page.locator("text=Computer Science").or(page.locator("text=CSE")).first();
      if (await branchRow.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(branchRow);
        await helpers.sleep(700);
      }

      // 2. Classes view
      await page.goto(`${ctx.baseUrl}/admin/classes`, { waitUntil: "domcontentloaded" });
      await helpers.sleep(800);
      const classRow = page.locator("text=CSE · Sem 3 · A").or(page.locator("text=Section A")).first();
      if (await classRow.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(classRow);
        await helpers.sleep(700);
      }

      // 3. CSV Import
      await page.goto(`${ctx.baseUrl}/admin/import`, { waitUntil: "domcontentloaded" });
      await helpers.sleep(800);
      const csvBox = page.locator("textarea").or(page.locator("text=Drag & drop")).first();
      if (await csvBox.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(csvBox);
        await helpers.sleep(700);
      }

      // 4. Send Invitation in Users
      await page.goto(`${ctx.baseUrl}/admin/users`, { waitUntil: "domcontentloaded" });
      await helpers.sleep(800);
      const inviteBtn = page.getByRole("button", { name: /Invite|Add user|Send invitation/i }).or(page.locator("text=Invite")).first();
      if (await inviteBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(inviteBtn);
        await helpers.sleep(900);
      }
    },
  },

  // Scene 6: Admin billing: plan, usage meters, Razorpay checkout modal (test mode, stop before payment)
  {
    id: "scene-06-admin-billing",
    name: "Admin billing & usage meters",
    caption: "Admin billing: plan, usage meters, Razorpay checkout modal (test mode, stop before payment).",
    voiceover:
      "Usage meters monitor active enrolled seats and AI transcription hours in real time, with seamless self-service upgrades via Razorpay.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(`${ctx.baseUrl}/admin/billing`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Admin billing: plan, usage meters, Razorpay checkout modal (test mode, stop before payment)."
      );
      await helpers.sleep(1000);

      // Highlight active plan card & status
      const planHeader = page.locator("text=Department Pro").or(page.locator("text=Free Trial")).first();
      if (await planHeader.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(planHeader);
        await helpers.sleep(700);
      }

      // Highlight meters
      const meters = page.locator("text=Active seats").or(page.locator("text=AI transcription")).first();
      if (await meters.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(meters);
        await helpers.sleep(900);
      }

      // Click Plan upgrade / checkout button to trigger Razorpay checkout modal
      const checkoutBtn = page.getByRole("button", { name: /Upgrade to|Subscribe|Change plan/i }).first();
      if (await checkoutBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(checkoutBtn, "Razorpay checkout trigger");
        await helpers.sleep(1400);

        // Ground rule: Stop before payment! Close modal or dismiss
        const dismissBtn = page.getByRole("button", { name: /Close|Cancel/i }).first();
        if (await dismissBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
          await dismissBtn.click().catch(() => {});
        }
      } else {
        await helpers.sleep(1500);
      }
    },
  },

  // Scene 7: Platform console: MRR and tenants
  {
    id: "scene-07-platform-console",
    name: "Platform console",
    caption: "Platform console: multi-tenant fleet overview, active colleges, and MRR.",
    voiceover:
      "The superadmin console tracks the entire institutional fleet, active colleges, and monthly recurring revenue at a glance.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "owner@lecturelens.dev", helpers, ctx.baseUrl);
      await page.goto(`${ctx.baseUrl}/platform`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Platform console: multi-tenant fleet overview, active colleges, and MRR."
      );
      await helpers.sleep(1000);

      // Highlight Monthly recurring revenue stat card
      const mrrCard = page.locator("text=Monthly recurring revenue").first();
      if (await mrrCard.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(mrrCard);
        await helpers.sleep(1200);
      }

      // Highlight tenants table
      const tenantRow = page.locator("text=Northbridge Institute of Technology").or(page.locator("table")).first();
      if (await tenantRow.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(tenantRow);
        await helpers.sleep(1400);
      }
    },
  },

  // Scene 8: Outro: logo + "Start free" + URL
  {
    id: "scene-08-outro",
    name: "Outro",
    caption: "LectureLens — Lectures in. Notes, quizzes and flashcards out. Start free at lecturelens.dev",
    voiceover:
      "LectureLens: turning every lecture into reviewed notes, quizzes, and flashcards. Start free today at lecturelens.dev.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      const outroPath = path.join(ctx.assetsDir, "outro.html");
      const outroUrl = `file://${outroPath.replace(/\\/g, "/")}`;
      await page.goto(outroUrl, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "LectureLens — Lectures in. Notes, quizzes and flashcards out. Start free at lecturelens.dev"
      );
      await helpers.sleep(1000);

      const ctaBtn = page.locator(".cta-button").first();
      if (await ctaBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.highlight(ctaBtn);
        await helpers.sleep(1500);
      }
      await helpers.sleep(1500);
    },
  },
];
