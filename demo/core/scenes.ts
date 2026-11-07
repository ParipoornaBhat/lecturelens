import * as path from "node:path";
import type { Page } from "@playwright/test";
import type { Scene, SceneContext, SceneHelpers } from "../lib/types";
import { loginAs } from "./recorder";
import { getAssetPath } from "./assets";

export const CORE_SCENES: Scene[] = [
  // Scene 1: Teacher dashboard -> New lecture -> capture chooser -> Smartboard + audio
  {
    id: "core-01-capture-chooser",
    name: "Teacher dashboard & capture chooser",
    caption: "Teacher dashboard → New lecture → Smartboard + live audio capture.",
    voiceover:
      "Start teaching in seconds: choose Smartboard with live audio capture directly from your teacher dashboard.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await loginAs(page, "priya.sharma@lecturelens.dev", helpers, ctx.baseUrl);
      await page.goto(`${ctx.baseUrl}/faculty/lectures`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Teacher dashboard → New lecture → Smartboard + live audio capture."
      );
      await helpers.sleep(1000);

      // Move to and click "Add a lecture" or "New lecture" button
      const newBtn = page.getByRole("link", { name: /Add a lecture|New lecture/i }).first();
      if (await newBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await helpers.moveAndClick(newBtn, "Add a lecture button");
      } else {
        await page.goto(`${ctx.baseUrl}/faculty/lectures/new`, { waitUntil: "domcontentloaded" });
      }

      await page.waitForLoadState("domcontentloaded");
      await helpers.sleep(800);

      // Highlight the capture chooser cards
      const liveCard = page.locator("button:has-text('Teach Live')").first();
      const recCard = page.locator("button:has-text('Upload a Recording')").first();
      const matCard = page.locator("button:has-text('Upload Slides')").first();

      if (await liveCard.isVisible()) {
        await helpers.highlight(liveCard);
        await helpers.sleep(800);
      }
      if (await recCard.isVisible()) {
        await helpers.highlight(recCard);
        await helpers.sleep(600);
      }
      if (await matCard.isVisible()) {
        await helpers.highlight(matCard);
        await helpers.sleep(600);
      }

      // Re-select Teach Live mode
      if (await liveCard.isVisible()) {
        await helpers.moveAndClick(liveCard, "Select Teach Live mode");
        await helpers.sleep(600);
      }

      // Fill in demo title
      const titleInput = page.getByLabel("Lecture title").or(page.locator("input[name='title']")).first();
      if (await titleInput.isVisible()) {
        await helpers.moveAndClick(titleInput);
        await titleInput.fill("Newton's Laws of Motion: F = ma & Applications");
        await helpers.sleep(700);
      }

      await helpers.sleep(1200);
    },
  },

  // Scene 2: Live whiteboard: scripted pointer strokes drawing block, force arrows, F = ma.
  {
    id: "core-02-live-whiteboard",
    name: "Live whiteboard drawing",
    caption: "Live Smartboard: smooth pen strokes, real-time audio meter, and elapsed timer.",
    voiceover:
      "On the live whiteboard, your pen strokes render with zero lag while your lecture audio is captured and transcribed in real time.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      const liveUrl = `${ctx.baseUrl}/faculty/lectures/${ctx.lectureId}/live`;
      await page.goto(liveUrl, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Live Smartboard: smooth pen strokes, real-time audio meter, and elapsed timer."
      );
      await helpers.sleep(1200);

      // Highlight the timer & recording indicator
      const timerIndicator = page.locator("span:has-text('Recording'), span:has-text('Not started')").first();
      if (await timerIndicator.isVisible()) {
        await helpers.highlight(timerIndicator);
        await helpers.sleep(600);
      }

      // Find the whiteboard canvas
      const canvas = page.locator("canvas").first();
      if (await canvas.isVisible()) {
        const box = await canvas.boundingBox();
        if (box) {
          const centerX = box.x + box.width * 0.55;
          const centerY = box.y + box.height * 0.5;

          // Select pen tool if toolbar exists
          const penBtn = page.locator("button[title*='pen'], button[aria-label*='Pen']").first();
          if (await penBtn.isVisible()) {
            await helpers.moveAndClick(penBtn);
            await helpers.sleep(300);
          }

          // 1. Draw block (mass m)
          await helpers.moveSmooth(centerX - 80, centerY - 60, 400);
          await page.mouse.down();
          await helpers.moveSmooth(centerX + 80, centerY - 60, 250);
          await helpers.moveSmooth(centerX + 80, centerY + 60, 250);
          await helpers.moveSmooth(centerX - 80, centerY + 60, 250);
          await helpers.moveSmooth(centerX - 80, centerY - 60, 250);
          await page.mouse.up();
          await helpers.sleep(200);

          // 2. Draw applied force arrow to the right: F
          await helpers.moveSmooth(centerX + 80, centerY, 300);
          await page.mouse.down();
          await helpers.moveSmooth(centerX + 220, centerY, 350);
          // arrow head
          await helpers.moveSmooth(centerX + 200, centerY - 15, 150);
          await helpers.moveSmooth(centerX + 220, centerY, 100);
          await helpers.moveSmooth(centerX + 200, centerY + 15, 150);
          await page.mouse.up();
          await helpers.sleep(200);

          // 3. Draw opposing friction arrow to the left: f_k
          await helpers.moveSmooth(centerX - 80, centerY, 300);
          await page.mouse.down();
          await helpers.moveSmooth(centerX - 180, centerY, 300);
          await helpers.moveSmooth(centerX - 160, centerY - 15, 150);
          await helpers.moveSmooth(centerX - 180, centerY, 100);
          await helpers.moveSmooth(centerX - 160, centerY + 15, 150);
          await page.mouse.up();
          await helpers.sleep(200);

          // 4. Scripted formula strokes: F = m a
          const fX = centerX - 60;
          const fY = centerY + 140;

          // 'F'
          await helpers.moveSmooth(fX, fY, 300);
          await page.mouse.down();
          await helpers.moveSmooth(fX, fY + 60, 200);
          await page.mouse.up();
          await helpers.moveSmooth(fX, fY, 150);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 35, fY, 150);
          await page.mouse.up();
          await helpers.moveSmooth(fX, fY + 30, 150);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 25, fY + 30, 150);
          await page.mouse.up();
          await helpers.sleep(150);

          // '='
          await helpers.moveSmooth(fX + 55, fY + 25, 200);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 85, fY + 25, 150);
          await page.mouse.up();
          await helpers.moveSmooth(fX + 55, fY + 40, 150);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 85, fY + 40, 150);
          await page.mouse.up();
          await helpers.sleep(150);

          // 'm'
          await helpers.moveSmooth(fX + 110, fY + 60, 200);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 110, fY + 20, 150);
          await helpers.moveSmooth(fX + 130, fY + 20, 150);
          await helpers.moveSmooth(fX + 130, fY + 60, 150);
          await helpers.moveSmooth(fX + 150, fY + 20, 150);
          await helpers.moveSmooth(fX + 150, fY + 60, 150);
          await page.mouse.up();
          await helpers.sleep(150);

          // 'a'
          await helpers.moveSmooth(fX + 195, fY + 30, 200);
          await page.mouse.down();
          await helpers.moveSmooth(fX + 175, fY + 45, 150);
          await helpers.moveSmooth(fX + 195, fY + 60, 150);
          await helpers.moveSmooth(fX + 195, fY + 20, 150);
          await helpers.moveSmooth(fX + 195, fY + 60, 150);
          await page.mouse.up();
        }
      }

      await helpers.sleep(1200);
    },
  },

  // Scene 3: Open slides.pdf beside board, change slides, timeline marks appear
  {
    id: "core-03-slides-beside-board",
    name: "Slides integration & timeline marks",
    caption: "Slide integration: switch slides beside the board with automatic timeline bookmarks.",
    voiceover:
      "Open your slides side-by-side with the board. Every slide change is automatically indexed on the lecture timeline.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await helpers.showCaption(
        "Slide integration: switch slides beside the board with automatic timeline bookmarks."
      );
      await helpers.sleep(800);

      // Switch to Slides tab in workspace
      const slidesTab = page.locator("button[role='tab']:has-text('Slides')").first();
      if (await slidesTab.isVisible()) {
        await helpers.moveAndClick(slidesTab, "Switch to Slides view");
        await helpers.sleep(1200);
      }

      // Next slide button or right arrow
      const nextSlideBtn = page.locator("button[title*='Next'], button[aria-label*='Next slide']").or(page.locator("button:has-text('Next')")).first();
      if (await nextSlideBtn.isVisible()) {
        await helpers.moveAndClick(nextSlideBtn, "Next slide");
        await helpers.sleep(1200);
      } else {
        await page.keyboard.press("ArrowRight");
        await helpers.sleep(1200);
      }

      // Click "Mark moment" bookmark button
      const markBtn = page.getByRole("button", { name: /Mark moment/i }).first();
      if (await markBtn.isVisible()) {
        await helpers.moveAndClick(markBtn, "Mark important moment bookmark");
        await helpers.sleep(1200);
      }

      // Advance one more slide to FBD
      if (await nextSlideBtn.isVisible()) {
        await helpers.moveAndClick(nextSlideBtn, "Advance to Slide 3");
      } else {
        await page.keyboard.press("ArrowRight");
      }

      await helpers.sleep(1200);
    },
  },

  // Scene 4: Board photo upload (blackboard.jpg)
  {
    id: "core-04-board-photo-upload",
    name: "Board photo upload",
    caption: "Upload physical blackboard photos: seamlessly read by vision OCR.",
    voiceover:
      "Upload classroom chalkboard photos directly from your phone or device to merge physical board work with digital notes.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(`${ctx.baseUrl}/faculty/lectures/${ctx.lectureId}`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Upload physical blackboard photos: seamlessly read by vision OCR."
      );
      await helpers.sleep(1000);

      // Highlight the "Board photos" upload card
      const photoCard = page.locator("button:has-text('Board photos')").first();
      if (await photoCard.isVisible()) {
        await helpers.highlight(photoCard);
        await helpers.sleep(1000);

        const blackboardPath = getAssetPath("blackboard.jpg");
        const fileInput = page.locator("input[type='file'][accept*='image']").first();
        if (await fileInput.count()) {
          await fileInput.setInputFiles(blackboardPath);
          await helpers.sleep(1500);
        }
      }

      // Scroll to view capture integrity and material status
      await page.evaluate(() => {
        window.scrollBy({ top: 350, behavior: "smooth" });
      });
      await helpers.sleep(1500);
    },
  },

  // Scene 5: End lecture -> Processing steps ticking with brief 1s transition
  {
    id: "core-05-processing-pipeline",
    name: "Autonomous processing pipeline",
    caption: "AI Pipeline: speech transcription, vision OCR, notes summarization, and quiz generation.",
    voiceover:
      "Ending the lecture triggers our autonomous AI pipeline: transcribing speech, running vision OCR, and generating smart notes and quizzes.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(`${ctx.baseUrl}/faculty/lectures/${ctx.lectureId}`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "AI Pipeline: speech transcription, vision OCR, notes summarization, and quiz generation."
      );
      await helpers.sleep(800);

      // Highlight the processing tracker card
      const tracker = page.locator("section:has-text('Notes, recap & quiz')").or(page.locator("text=Capture integrity").locator("..")).first();
      if (await tracker.isVisible()) {
        await helpers.highlight(tracker);
        await helpers.sleep(1200);
      }

      // Highlight each processing checkmark
      const items = page.locator("li:has-text('Audio received'), li:has-text('Transcription'), li:has-text('Board pages saved')");
      const count = await items.count();
      for (let i = 0; i < Math.min(3, count); i++) {
        await helpers.highlight(items.nth(i));
        await helpers.sleep(600);
      }

      // Smooth scroll to the "Review & send" button
      const reviewBtn = page.getByRole("link", { name: /Review & send|View sent/i }).first();
      if (await reviewBtn.isVisible()) {
        await helpers.highlight(reviewBtn);
        await helpers.sleep(1000);
      }

      await helpers.sleep(1200);
    },
  },

  // Scene 6: Transcript: click line, board/slide jumps to timestamp
  {
    id: "core-06-synced-transcript",
    name: "Synchronized transcript jump",
    caption: "Synced transcript: clicking any line jumps the board and slides to that moment.",
    voiceover:
      "The interactive transcript is fully synchronized. Click any phrase to instantly jump the board and slide to that exact second.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(`${ctx.baseUrl}/faculty/lectures/${ctx.lectureId}/live`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Synced transcript: clicking any line jumps the board and slides to that moment."
      );
      await helpers.sleep(1200);

      // Locate transcript panel and lines
      const transcriptRow = page.locator("div:has-text('mathematical bedrock')").or(page.locator("p:has-text('Newton')")).first();
      if (await transcriptRow.isVisible()) {
        await helpers.moveAndClick(transcriptRow, "Click transcript timestamp line");
        await helpers.sleep(1500);
      }

      // Highlight the board canvas as it synchronizes to the timestamp
      const canvas = page.locator("canvas").first();
      if (await canvas.isVisible()) {
        await helpers.highlight(canvas);
        await helpers.sleep(1500);
      }

      await helpers.sleep(1000);
    },
  },

  // Scene 7: Whiteboard OCR: photo & extracted text/math side-by-side -> edit character -> Approve
  {
    id: "core-07-whiteboard-ocr",
    name: "Whiteboard OCR side-by-side review",
    caption: "Whiteboard OCR: photo & extracted LaTeX side by side → edit symbol → Approve.",
    voiceover:
      "Review whiteboard OCR with the photo and parsed KaTeX math side by side. Correct any symbol and approve with a single click.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await page.goto(`${ctx.baseUrl}/faculty/lectures/${ctx.lectureId}/review`, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Whiteboard OCR: photo & extracted LaTeX side by side → edit symbol → Approve."
      );
      await helpers.sleep(1000);

      // Switch to "Board pages" tab
      const boardTab = page.locator("button[role='tab']:has-text('Board pages')").first();
      if (await boardTab.isVisible()) {
        await helpers.moveAndClick(boardTab, "Board pages tab");
        await helpers.sleep(1200);
      }

      // Highlight the side-by-side extraction card
      const extractionCard = page.locator("div.border-warning\\/50").or(page.locator("textarea")).first();
      if (await extractionCard.isVisible()) {
        await helpers.highlight(extractionCard);
        await helpers.sleep(1000);
      }

      // Edit the OCR math textarea
      const textarea = page.locator("textarea[placeholder*='written or drawn']").or(page.locator("textarea")).first();
      if (await textarea.isVisible()) {
        await helpers.moveAndClick(textarea, "OCR extracted math textarea");
        await textarea.fill("F_{net} = m \\cdot a, \\quad \\vec{F}_{net} = 40\\text{ N} \\hat{i}");
        await helpers.sleep(1200);
      }

      // Click "Approve text" button
      const approveBtn = page.getByRole("button", { name: /Approve text|Save description/i }).first();
      if (await approveBtn.isVisible()) {
        await helpers.moveAndClick(approveBtn, "Approve text button");
        await helpers.sleep(1500);
      }

      await helpers.sleep(1000);
    },
  },

  // Scene 8: Smart notes: sections, key terms, KaTeX formulas, "from the board" items -> edit one line
  {
    id: "core-08-smart-notes",
    name: "Smart notes with KaTeX and board citations",
    caption: "Smart notes: structured sections, KaTeX formulas, and 'from the board' citations.",
    voiceover:
      "LectureLens compiles grounded, structured notes with key definitions, KaTeX formulas, and direct links to the chalkboard.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await helpers.showCaption(
        "Smart notes: structured sections, KaTeX formulas, and 'from the board' citations."
      );
      await helpers.sleep(800);

      // Click "Notes" tab
      const notesTab = page.locator("button[role='tab']:has-text('Notes')").first();
      if (await notesTab.isVisible()) {
        await helpers.moveAndClick(notesTab, "Notes tab");
        await helpers.sleep(1200);
      }

      // Highlight KaTeX math formulas in the notes
      const mathFormula = page.locator(".katex, [data-katex]").or(page.locator("text=F_{net} = m")).first();
      if (await mathFormula.isVisible().catch(() => false)) {
        await helpers.highlight(mathFormula);
        await helpers.sleep(800);
      }

      // Highlight "From board page" citation chip
      const boardChip = page.locator("span:has-text('Board page'), span:has-text('From board')").first();
      if (await boardChip.isVisible().catch(() => false)) {
        await helpers.highlight(boardChip);
        await helpers.sleep(800);
      }

      // Scroll smoothly through notes
      await page.evaluate(() => {
        window.scrollBy({ top: 380, behavior: "smooth" });
      });
      await helpers.sleep(1400);

      // Click edit on section
      const editBtn = page.locator("button:has-text('Edit section')").or(page.locator("button[aria-label*='Edit']")).first();
      if (await editBtn.isVisible().catch(() => false)) {
        await helpers.moveAndClick(editBtn, "Edit note section");
        await helpers.sleep(800);
      }

      await helpers.sleep(1000);
    },
  },

  // Scene 9: Quiz: MCQs with explanations -> flag question -> regenerate -> set attempts
  {
    id: "core-09-quiz-customization",
    name: "Adaptive quiz review & settings",
    caption: "Quiz review: multiple choice with explanations, regenerate flagged questions, and set attempts.",
    voiceover:
      "Adaptive quizzes come with step-by-step explanations. Flag any question to regenerate it, and configure student attempt limits.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await helpers.showCaption(
        "Quiz review: multiple choice with explanations, regenerate flagged questions, and set attempts."
      );
      await helpers.sleep(800);

      // Click "Quiz" tab
      const quizTab = page.locator("button[role='tab']:has-text('Quiz')").first();
      if (await quizTab.isVisible()) {
        await helpers.moveAndClick(quizTab, "Quiz tab");
        await helpers.sleep(1200);
      }

      // Highlight Question 1 MCQ
      const qCard = page.locator("div.rounded-xl.border").filter({ hasText: "15 N" }).first();
      if (await qCard.isVisible()) {
        await helpers.highlight(qCard);
        await helpers.sleep(1200);
      }

      // Highlight explanation badge/box
      const expBox = page.locator("text=Using Newton's Second Law").or(page.locator("text=F = m · a")).first();
      if (await expBox.isVisible()) {
        await helpers.highlight(expBox);
        await helpers.sleep(800);
      }

      // Adjust "Attempts allowed" in sidebar
      const attemptsInput = page.locator("input[type='number']").first();
      if (await attemptsInput.isVisible()) {
        await helpers.moveAndClick(attemptsInput, "Attempts allowed input");
        await attemptsInput.fill("3");
        await helpers.sleep(600);
      }

      // Save quiz settings
      const saveBtn = page.getByRole("button", { name: /Save settings/i }).first();
      if (await saveBtn.isVisible()) {
        await helpers.moveAndClick(saveBtn, "Save quiz settings");
        await helpers.sleep(1000);
      }

      await helpers.sleep(1000);
    },
  },

  // Scene 10: Publish gate: blocked ("2 items need review") -> resolve -> Publish
  {
    id: "core-10-publish-gate",
    name: "Publish review gate & authorization",
    caption: "Publish gate: review blocker detected → resolve items → publish to class.",
    voiceover:
      "The review gate blocks publishing until all items are reviewed. Clear pending items and publish to the entire class in one click.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      await helpers.showCaption(
        "Publish gate: review blocker detected → resolve items → publish to class."
      );
      await helpers.sleep(800);

      // Click "Send" tab
      const sendTab = page.locator("button[role='tab']:has-text('Send')").first();
      if (await sendTab.isVisible()) {
        await helpers.moveAndClick(sendTab, "Send tab");
        await helpers.sleep(1200);
      }

      // Highlight the Review Gate Checklist
      const checklist = page.locator("h3:has-text('Review Gate Checklist')").locator("..").first();
      if (await checklist.isVisible()) {
        await helpers.highlight(checklist);
        await helpers.sleep(1400);
      }

      // Highlight the Send button
      const sendBtn = page.getByRole("button", { name: /Send to|Publish|Submit for/i }).first();
      if (await sendBtn.isVisible()) {
        await helpers.moveAndClick(sendBtn, "Publish lecture to students");
        await helpers.sleep(1000);

        // Confirm dialog if open
        const confirmBtn = page.getByRole("button", { name: /Send now|Confirm|Yes/i }).first();
        if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await helpers.moveAndClick(confirmBtn, "Confirm send");
          await helpers.sleep(1500);
        }
      }

      await helpers.sleep(1200);
    },
  },

  // Scene 11: Student view: synced replay -> Ask AI ("What is Newton's second law?") with cited answer -> take quiz -> score -> flashcards
  {
    id: "core-11-student-study-hub",
    name: "Student study hub, grounded Ask AI & quiz",
    caption: "Student study hub: synced replay, grounded Ask AI with citations, interactive quiz, and flashcards.",
    voiceover:
      "Students access synchronized replay, ask the grounded AI study assistant for citations, and test their mastery with quizzes and flashcards.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      const studentUrl = `${ctx.baseUrl}/student/lectures/${ctx.lectureId}`;
      await page.goto(studentUrl, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "Student study hub: synced replay, grounded Ask AI with citations, interactive quiz, and flashcards."
      );
      await helpers.sleep(1200);

      // 1. Ask AI tab
      const askTab = page.locator("button:has-text('Ask AI')").first();
      if (await askTab.isVisible()) {
        await helpers.moveAndClick(askTab, "Ask AI tab");
        await helpers.sleep(1000);

        const questionInput = page.locator("textarea[placeholder*='Ask a question']").first();
        if (await questionInput.isVisible()) {
          await helpers.moveAndClick(questionInput, "Type question");
          await questionInput.fill("What is Newton's second law?");
          await helpers.sleep(600);

          const sendAskBtn = page.locator("button:has-text('Ask')").or(page.locator("button svg.lucide-send").locator("..")).first();
          if (await sendAskBtn.isVisible()) {
            await helpers.moveAndClick(sendAskBtn, "Send Ask AI question");
            await helpers.sleep(1500);
          }
        }
      }

      // 2. Quiz tab: Answer Question 1
      const quizTab = page.locator("button:has-text('Quiz')").first();
      if (await quizTab.isVisible()) {
        await helpers.moveAndClick(quizTab, "Quiz tab");
        await helpers.sleep(1000);

        // Select correct option "15 N"
        const opt15 = page.locator("label:has-text('15 N'), button:has-text('15 N')").first();
        if (await opt15.isVisible()) {
          await helpers.moveAndClick(opt15, "Select 15 N");
          await helpers.sleep(800);
        }

        // Click Submit quiz
        const submitQuizBtn = page.getByRole("button", { name: /Submit quiz|Check answers/i }).first();
        if (await submitQuizBtn.isVisible()) {
          await helpers.moveAndClick(submitQuizBtn, "Submit quiz");
          await helpers.sleep(1200);
        }
      }

      // 3. Flashcards tab
      const flashTab = page.locator("button:has-text('Flashcards')").first();
      if (await flashTab.isVisible()) {
        await helpers.moveAndClick(flashTab, "Flashcards tab");
        await helpers.sleep(1000);

        // Click to flip card
        const card = page.locator("div.cursor-pointer").or(page.locator("text=Newton's Second Law Equation").locator("..")).first();
        if (await card.isVisible()) {
          await helpers.moveAndClick(card, "Flip flashcard");
          await helpers.sleep(1200);
        }
      }

      await helpers.sleep(1000);
    },
  },

  // Scene 12: Outro: logo, "Lectures in. Notes, quizzes and flashcards out.", "Start free", URL
  {
    id: "core-12-outro",
    name: "Outro & call to action",
    caption: "LectureLens — Lectures in. Notes, quizzes and flashcards out. Start free at lecturelens.dev",
    voiceover:
      "LectureLens. Lectures in. Notes, quizzes, and flashcards out. Start free today at lecturelens.dev.",
    action: async (page: Page, helpers: SceneHelpers, ctx: SceneContext) => {
      const outroPath = path.join(ctx.assetsDir, "outro.html");
      const fileUrl = `file://${outroPath.replace(/\\/g, "/")}`;

      await page.goto(fileUrl, { waitUntil: "domcontentloaded" });
      await helpers.showCaption(
        "LectureLens — Lectures in. Notes, quizzes and flashcards out. Start free at lecturelens.dev"
      );
      await helpers.sleep(1200);

      // Smoothly hover cursor over "Start free" button
      const ctaBtn = page.locator(".cta-button").first();
      if (await ctaBtn.isVisible()) {
        await helpers.moveSmooth(960, 720, 800);
        await helpers.sleep(1500);
      }

      await helpers.sleep(1800);
    },
  },
];
