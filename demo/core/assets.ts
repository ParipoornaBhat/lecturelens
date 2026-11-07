import * as fs from "node:fs";
import * as path from "node:path";
import { chromium } from "@playwright/test";
import { runFfmpeg } from "../lib/ffmpeg";
import { generateVoiceover } from "../lib/tts";

/**
 * Returns the path to a demo asset, preferring demo/assets/ if present,
 * or falling back to demo/core/assets/.
 */
export function getAssetPath(filename: string): string {
  const rootDir = process.cwd();
  const primary = path.join(rootDir, "demo", "assets", filename);
  if (fs.existsSync(primary)) return primary;

  const fallback = path.join(rootDir, "demo", "core", "assets", filename);
  return fallback;
}

export const LECTURE_SCRIPT = `Good morning class. Today we explore Newton's Second Law of Motion.
In classical mechanics, Newton's second law is the mathematical bedrock: force equals mass times acceleration, written as F equals m a.
When a net external force acts on an object, it causes the object to accelerate in the direction of the force.
The acceleration is directly proportional to the magnitude of the net force and inversely proportional to the object's mass.
Let us examine the free body diagram on our board: a block resting on a horizontal surface subjected to an applied force F, opposing friction f, normal force N upwards, and gravity m g downwards.
Resolving these vectors allows us to predict the trajectory and dynamics with high precision.
Remember this key insight for your upcoming exam: if the net force is zero, the acceleration must be zero, confirming Newton's first law of inertia.
Let us now move to real world engineering applications.`;

/**
 * Ensures demo assets (lecture.wav, blackboard.jpg, slides.pdf) exist.
 * If not present in demo/assets/ or demo/core/assets/, generates them.
 */
export async function ensureDemoAssets(): Promise<{
  wavPath: string;
  blackboardPath: string;
  slidesPath: string;
}> {
  const targetDir = path.join(process.cwd(), "demo", "core", "assets");
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  const wavPath = getAssetPath("lecture.wav");
  const blackboardPath = getAssetPath("blackboard.jpg");
  const slidesPath = getAssetPath("slides.pdf");

  // 1. Generate lecture.wav if missing
  if (!fs.existsSync(wavPath)) {
    console.log("[assets] Generating demo audio (lecture.wav)...");
    const tempMp3 = path.join(targetDir, "lecture-temp.mp3");
    const targetWav = path.join(targetDir, "lecture.wav");

    await generateVoiceover(LECTURE_SCRIPT, tempMp3, {
      voice: "en-US-GuyNeural",
      rate: "-3%",
    });

    // Convert MP3 to 44.1kHz mono WAV for Chromium fake audio device
    await runFfmpeg([
      "-y",
      "-i", tempMp3,
      "-ar", "44100",
      "-ac", "1",
      targetWav,
    ]);

    if (fs.existsSync(tempMp3)) fs.unlinkSync(tempMp3);
    console.log(`[assets] Created ${targetWav}`);
  }

  // 2. Generate blackboard.jpg if missing
  if (!fs.existsSync(blackboardPath)) {
    console.log("[assets] Generating blackboard image (blackboard.jpg)...");
    const targetJpg = path.join(targetDir, "blackboard.jpg");

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          width: 1920px;
          height: 1080px;
          background-color: #1a2920;
          background-image: 
            radial-gradient(circle at 50% 40%, rgba(255, 255, 255, 0.08) 0%, transparent 60%),
            radial-gradient(circle at 20% 80%, rgba(255, 255, 255, 0.04) 0%, transparent 40%),
            radial-gradient(circle at 80% 20%, rgba(255, 255, 255, 0.05) 0%, transparent 50%);
          font-family: "Chalkboard", "Comic Sans MS", "Caveat", "Segoe Print", cursive, sans-serif;
          color: #f1f5f9;
          padding: 60px 80px;
          display: flex;
          flex-direction: column;
          border: 24px solid #4a3728;
          box-shadow: inset 0 0 100px rgba(0,0,0,0.85);
          position: relative;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          border-bottom: 3px dashed rgba(255,255,255,0.4);
          padding-bottom: 20px;
          margin-bottom: 40px;
        }
        .title {
          font-size: 54px;
          letter-spacing: 2px;
          text-shadow: 0 0 4px rgba(255,255,255,0.6);
        }
        .subtitle {
          font-size: 28px;
          color: #cbd5e1;
        }
        .content {
          display: grid;
          grid-template-columns: 1.2fr 1fr;
          gap: 60px;
          flex: 1;
          align-items: center;
        }
        .diagram-box {
          border: 2px solid rgba(255,255,255,0.3);
          border-radius: 16px;
          padding: 30px;
          background: rgba(0,0,0,0.2);
          display: flex;
          flex-direction: column;
          align-items: center;
          position: relative;
        }
        .diagram-title {
          font-size: 32px;
          margin-bottom: 24px;
          color: #fed7aa;
          text-shadow: 0 0 3px #fed7aa;
        }
        svg {
          filter: drop-shadow(0 0 2px rgba(255,255,255,0.8));
        }
        .formulas {
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .formula-card {
          background: rgba(255,255,255,0.05);
          border-left: 6px solid #38bdf8;
          padding: 20px 24px;
          border-radius: 8px;
        }
        .formula-main {
          font-size: 48px;
          font-weight: bold;
          color: #38bdf8;
          text-shadow: 0 0 8px rgba(56, 189, 248, 0.6);
          margin-bottom: 8px;
        }
        .formula-desc {
          font-size: 26px;
          color: #e2e8f0;
          line-height: 1.4;
        }
        .highlight-box {
          border: 3px solid #facc15;
          padding: 16px 24px;
          border-radius: 12px;
          font-size: 30px;
          color: #fef08a;
          margin-top: 20px;
          text-shadow: 0 0 5px rgba(250, 204, 21, 0.5);
        }
        .dust {
          position: absolute;
          bottom: 20px;
          right: 40px;
          font-size: 22px;
          color: rgba(255,255,255,0.35);
        }
      </style>
    </head>
    <body>
      <div class="header">
        <h1 class="title">NEWTON'S 2ND LAW OF MOTION</h1>
        <div class="subtitle">Physics 101 · Dr. Priya Sharma</div>
      </div>
      <div class="content">
        <div class="diagram-box">
          <div class="diagram-title">Free Body Diagram (FBD)</div>
          <svg width="600" height="420" viewBox="0 0 600 420">
            <!-- Surface line -->
            <line x1="50" y1="300" x2="550" y2="300" stroke="#f1f5f9" stroke-width="4" stroke-dasharray="12,8" />
            
            <!-- Block (mass m) -->
            <rect x="220" y="180" width="160" height="120" fill="rgba(255,255,255,0.15)" stroke="#ffffff" stroke-width="4" rx="8" />
            <text x="280" y="250" font-size="36" fill="#ffffff" font-weight="bold">m = 10 kg</text>

            <!-- Force F_app right -->
            <line x1="380" y1="240" x2="520" y2="240" stroke="#38bdf8" stroke-width="6" marker-end="url(#arrow-blue)" />
            <polygon points="520,240 500,230 500,250" fill="#38bdf8" />
            <text x="440" y="225" font-size="30" fill="#38bdf8" font-weight="bold">F = 50 N</text>

            <!-- Friction f_k left -->
            <line x1="220" y1="290" x2="100" y2="290" stroke="#f87171" stroke-width="5" />
            <polygon points="100,290 120,280 120,300" fill="#f87171" />
            <text x="95" y="275" font-size="28" fill="#f87171" font-weight="bold">f_k = 10 N</text>

            <!-- Normal force N up -->
            <line x1="300" y1="180" x2="300" y2="60" stroke="#4ade80" stroke-width="5" />
            <polygon points="300,60 290,80 310,80" fill="#4ade80" />
            <text x="315" y="90" font-size="28" fill="#4ade80" font-weight="bold">N = mg</text>

            <!-- Gravity W = mg down -->
            <line x1="300" y1="300" x2="300" y2="400" stroke="#fbbf24" stroke-width="5" />
            <polygon points="300,400 290,380 310,380" fill="#fbbf24" />
            <text x="315" y="380" font-size="28" fill="#fbbf24" font-weight="bold">W = mg</text>
          </svg>
        </div>

        <div class="formulas">
          <div class="formula-card">
            <div class="formula-main">F_net = m · a</div>
            <div class="formula-desc">Net Force = Mass × Acceleration</div>
          </div>

          <div class="formula-card" style="border-left-color: #a78bfa;">
            <div class="formula-main" style="color: #c4b5fd;">ΣF_x = F - f_k</div>
            <div class="formula-desc">50 N - 10 N = 40 N Net Forward Force</div>
          </div>

          <div class="highlight-box">
            a = F_net / m = 40 N / 10 kg = <strong>4.0 m/s²</strong>
          </div>
        </div>
      </div>
      <div class="dust">LectureLens Whiteboard OCR Showcase</div>
    </body>
    </html>
    `;

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.setContent(htmlContent, { waitUntil: "networkidle" });
    await page.screenshot({ path: targetJpg, quality: 90, type: "jpeg" });
    await browser.close();

    console.log(`[assets] Created ${targetJpg}`);
  }

  // 3. Generate slides.pdf if missing
  if (!fs.existsSync(slidesPath)) {
    console.log("[assets] Generating presentation slides (slides.pdf)...");
    const targetPdf = path.join(targetDir, "slides.pdf");

    const slidesHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        @page { size: 1920px 1080px; margin: 0; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; }
        .slide {
          width: 1920px;
          height: 1080px;
          page-break-after: always;
          display: flex;
          flex-direction: column;
          padding: 80px 120px;
          position: relative;
          background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%);
        }
        .slide-tag {
          font-size: 22px;
          font-weight: 700;
          color: #38bdf8;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          margin-bottom: 24px;
        }
        .slide-title {
          font-size: 64px;
          font-weight: 800;
          line-height: 1.15;
          margin-bottom: 40px;
          background: linear-gradient(180deg, #ffffff 40%, #cbd5e1 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }
        .slide-body {
          font-size: 32px;
          line-height: 1.6;
          color: #94a3b8;
          max-width: 1400px;
        }
        .bullet-list {
          margin-top: 32px;
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .bullet-item {
          display: flex;
          align-items: baseline;
          gap: 20px;
          color: #e2e8f0;
          font-size: 34px;
        }
        .bullet-dot {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #38bdf8;
          flex-shrink: 0;
        }
        .formula-callout {
          margin-top: 48px;
          padding: 32px 48px;
          background: rgba(56, 189, 248, 0.1);
          border: 2px solid rgba(56, 189, 248, 0.4);
          border-radius: 16px;
          font-size: 48px;
          font-weight: bold;
          color: #38bdf8;
          display: inline-block;
        }
        .footer {
          position: absolute;
          bottom: 50px;
          left: 120px;
          right: 120px;
          display: flex;
          justify-content: space-between;
          border-top: 1px solid rgba(255,255,255,0.1);
          padding-top: 24px;
          font-size: 20px;
          color: #64748b;
        }
      </style>
    </head>
    <body>
      <!-- Slide 1 -->
      <div class="slide">
        <div class="slide-tag">Lecture 4 · Physics 101</div>
        <div class="slide-title">Newton's Laws of Motion</div>
        <div class="slide-body">
          A fundamental framework governing the dynamics of physical bodies under the influence of forces.
          <div class="bullet-list">
            <div class="bullet-item"><div class="bullet-dot"></div><span>Dr. Priya Sharma — Department of Mechanical Engineering & Physics</span></div>
            <div class="bullet-item"><div class="bullet-dot"></div><span>Inspirante Institute of Technology</span></div>
          </div>
          <div class="formula-callout">F = m · a &nbsp;|&nbsp; Momentum: p = m · v</div>
        </div>
        <div class="footer"><span>LectureLens Classroom Edition</span><span>Slide 1 / 5</span></div>
      </div>

      <!-- Slide 2 -->
      <div class="slide">
        <div class="slide-tag">Core Concepts</div>
        <div class="slide-title">First Law: The Law of Inertia</div>
        <div class="slide-body">
          An object at rest stays at rest, and an object in uniform motion continues at constant velocity unless acted upon by a net external force.
          <div class="bullet-list">
            <div class="bullet-item"><div class="bullet-dot"></div><span>If ΣF = 0, then dv/dt = 0 (velocity is constant).</span></div>
            <div class="bullet-item"><div class="bullet-dot"></div><span>Inertia is directly quantified by an object's inertial mass.</span></div>
          </div>
        </div>
        <div class="footer"><span>LectureLens Classroom Edition</span><span>Slide 2 / 5</span></div>
      </div>

      <!-- Slide 3 -->
      <div class="slide">
        <div class="slide-tag">Mathematical Formulation</div>
        <div class="slide-title">Second Law: Force & Acceleration</div>
        <div class="slide-body">
          The rate of change of momentum of a body is directly proportional to the applied force.
          <div class="formula-callout">F_net = m · a &nbsp;(Vector Form: F⃗ = m · a⃗)</div>
          <div class="bullet-list" style="margin-top: 24px;">
            <div class="bullet-item"><div class="bullet-dot"></div><span>SI Unit of Force: Newton (1 N = 1 kg·m/s²)</span></div>
            <div class="bullet-item"><div class="bullet-dot"></div><span>Acceleration is inversely proportional to mass: a = F / m</span></div>
          </div>
        </div>
        <div class="footer"><span>LectureLens Classroom Edition</span><span>Slide 3 / 5</span></div>
      </div>

      <!-- Slide 4 -->
      <div class="slide">
        <div class="slide-tag">Analysis Techniques</div>
        <div class="slide-title">Free Body Diagrams (FBD)</div>
        <div class="slide-body">
          Isolate the body of interest and map all contact and non-contact forces acting upon it.
          <div class="bullet-list">
            <div class="bullet-item"><div class="bullet-dot"></div><span>Normal contact force N perpendicular to the plane.</span></div>
            <div class="bullet-item"><div class="bullet-dot"></div><span>Gravitational force W = mg acting toward center of earth.</span></div>
            <div class="bullet-item"><div class="bullet-dot"></div><span>Kinetic friction f_k = μ_k · N opposing motion.</span></div>
          </div>
        </div>
        <div class="footer"><span>LectureLens Classroom Edition</span><span>Slide 4 / 5</span></div>
      </div>

      <!-- Slide 5 -->
      <div class="slide">
        <div class="slide-tag">Interaction Principles</div>
        <div class="slide-title">Third Law: Action & Reaction</div>
        <div class="slide-body">
          When one body exerts a force on a second body, the second body simultaneously exerts a force equal in magnitude and opposite in direction.
          <div class="formula-callout">F_AB = - F_BA</div>
          <div class="bullet-list" style="margin-top: 24px;">
            <div class="bullet-item"><div class="bullet-dot"></div><span>Forces always exist in matched pairs; action and reaction act on different objects.</span></div>
          </div>
        </div>
        <div class="footer"><span>LectureLens Classroom Edition</span><span>Slide 5 / 5</span></div>
      </div>
    </body>
    </html>
    `;

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.setContent(slidesHtml, { waitUntil: "networkidle" });
    await page.pdf({
      path: targetPdf,
      width: "1920px",
      height: "1080px",
      printBackground: true,
    });
    await browser.close();

    console.log(`[assets] Created ${targetPdf}`);
  }

  return {
    wavPath: getAssetPath("lecture.wav"),
    blackboardPath: getAssetPath("blackboard.jpg"),
    slidesPath: getAssetPath("slides.pdf"),
  };
}
