import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import ffmpegPath from "ffmpeg-static";

const demoDir = path.resolve("demo/assets");
if (!fs.existsSync(demoDir)) {
  fs.mkdirSync(demoDir, { recursive: true });
}

async function generateBlackboard() {
  console.log("Generating blackboard.jpg...");
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=Kalam:wght@400;700&family=Permanent+Marker&display=swap');
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 1920px;
      height: 1080px;
      background: #1b261e;
      position: relative;
      overflow: hidden;
      font-family: 'Kalam', 'Caveat', cursive, sans-serif;
      color: #f1f5f0;
      padding: 60px 80px;
      border: 24px solid #4a2e18;
      box-shadow: inset 0 0 100px rgba(0,0,0,0.8), inset 0 0 30px rgba(0,0,0,0.9);
    }
    /* Chalkboard texture smudges */
    .smudge {
      position: absolute;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 70%);
      pointer-events: none;
    }
    .chalk-title {
      font-size: 56px;
      font-weight: 700;
      text-align: center;
      letter-spacing: 2px;
      color: #ffffff;
      text-shadow: 0 0 3px rgba(255,255,255,0.8), 2px 2px 2px rgba(0,0,0,0.5);
      margin-bottom: 24px;
      border-bottom: 3px dashed rgba(255,255,255,0.4);
      padding-bottom: 16px;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 60px;
      height: 800px;
      align-items: center;
    }
    .left-col {
      display: flex;
      flex-direction: column;
      gap: 30px;
    }
    .law-card {
      background: rgba(255,255,255,0.03);
      border: 2px solid rgba(255,255,255,0.3);
      border-radius: 12px;
      padding: 24px 30px;
      box-shadow: 2px 2px 10px rgba(0,0,0,0.3);
    }
    .law-title {
      font-size: 38px;
      color: #ffe066;
      font-weight: 700;
      margin-bottom: 12px;
      text-shadow: 0 0 2px #ffe066;
    }
    .law-formula {
      font-size: 72px;
      font-weight: 700;
      color: #fffae6;
      text-align: center;
      margin: 16px 0;
      text-shadow: 0 0 8px rgba(255,255,255,0.7), 2px 2px 0 rgba(0,0,0,0.6);
      font-family: 'Permanent Marker', cursive;
    }
    .formula-desc {
      font-size: 26px;
      color: #d1fae5;
      text-align: center;
    }
    .fbd-container {
      background: rgba(255,255,255,0.03);
      border: 2px solid rgba(255,255,255,0.3);
      border-radius: 12px;
      padding: 30px;
      display: flex;
      flex-direction: column;
      align-items: center;
      position: relative;
    }
    .fbd-title {
      font-size: 34px;
      color: #93c5fd;
      font-weight: 700;
      margin-bottom: 20px;
      align-self: flex-start;
    }
    svg text {
      font-family: 'Kalam', cursive;
      font-weight: 700;
      fill: #ffffff;
      text-shadow: 0 0 2px rgba(255,255,255,0.8);
    }
    .eqs {
      margin-top: 24px;
      font-size: 28px;
      color: #fef08a;
      line-height: 1.6;
      width: 100%;
    }
    .chalk-note {
      position: absolute;
      bottom: 20px;
      right: 40px;
      color: #fca5a5;
      font-size: 26px;
      transform: rotate(-3deg);
    }
  </style>
</head>
<body>
  <div class="smudge" style="top: 100px; left: 200px; width: 600px; height: 400px;"></div>
  <div class="smudge" style="top: 400px; right: 150px; width: 700px; height: 500px;"></div>

  <div class="chalk-title">NEWTON'S LAWS OF MOTION &bull; CLASSICAL MECHANICS</div>

  <div class="grid">
    <div class="left-col">
      <div class="law-card">
        <div class="law-title">1st Law: Law of Inertia</div>
        <div class="formula-desc">&Sigma;F = 0 &rArr; v = constant (Equilibrium)</div>
      </div>

      <div class="law-card">
        <div class="law-title">2nd Law: Fundamental Law of Dynamics</div>
        <div class="law-formula">F = m &middot; a</div>
        <div class="formula-desc">&Sigma;F<sub>net</sub> = dp/dt = m(dv/dt) = ma</div>
      </div>

      <div class="law-card">
        <div class="law-title">3rd Law: Action &amp; Reaction</div>
        <div class="formula-desc">F<sub>AB</sub> = -F<sub>BA</sub> (Equal &amp; Opposite)</div>
      </div>
    </div>

    <div class="fbd-container">
      <div class="fbd-title">Free Body Diagram (FBD)</div>
      <svg width="680" height="420" viewBox="0 0 680 420">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ffffff" />
          </marker>
          <marker id="arrow-yellow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ffe066" />
          </marker>
          <marker id="arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#93c5fd" />
          </marker>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#fca5a5" />
          </marker>
        </defs>

        <!-- Ground plane -->
        <line x1="80" y1="280" x2="600" y2="280" stroke="#ffffff" stroke-width="4" stroke-dasharray="1 1" />
        <line x1="120" y1="280" x2="100" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="180" y1="280" x2="160" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="240" y1="280" x2="220" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="300" y1="280" x2="280" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="360" y1="280" x2="340" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="420" y1="280" x2="400" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="480" y1="280" x2="460" y2="305" stroke="#94a3b8" stroke-width="2" />
        <line x1="540" y1="280" x2="520" y2="305" stroke="#94a3b8" stroke-width="2" />

        <!-- Mass Block m -->
        <rect x="240" y="150" width="180" height="130" fill="rgba(255,255,255,0.06)" stroke="#ffffff" stroke-width="4" rx="4" />
        <text x="315" y="225" font-size="44" fill="#ffffff">m</text>

        <!-- Normal Force N (up) -->
        <line x1="330" y1="150" x2="330" y2="40" stroke="#93c5fd" stroke-width="5" marker-end="url(#arrow-blue)" />
        <text x="345" y="60" font-size="32" fill="#93c5fd">N (Normal)</text>

        <!-- Gravity W = mg (down) -->
        <line x1="330" y1="280" x2="330" y2="390" stroke="#93c5fd" stroke-width="5" marker-end="url(#arrow-blue)" />
        <text x="345" y="380" font-size="32" fill="#93c5fd">W = mg</text>

        <!-- Applied Force F_app (right) -->
        <line x1="420" y1="215" x2="580" y2="215" stroke="#ffe066" stroke-width="5" marker-end="url(#arrow-yellow)" />
        <text x="480" y="195" font-size="34" fill="#ffe066">F_app &rarr;</text>

        <!-- Friction f_k (left) -->
        <line x1="240" y1="275" x2="110" y2="275" stroke="#fca5a5" stroke-width="5" marker-end="url(#arrow-red)" />
        <text x="120" y="255" font-size="32" fill="#fca5a5">&larr; f_k = &mu;_k N</text>
      </svg>

      <div class="eqs">
        <div>&bull; Y-axis Equilibrium: &Sigma;F<sub>y</sub> = N - mg = 0 &rArr; N = mg</div>
        <div>&bull; X-axis Motion: &Sigma;F<sub>x</sub> = F<sub>app</sub> - f<sub>k</sub> = m &middot; a</div>
      </div>

      <div class="chalk-note">&star; Exam key point: Always resolve vectors first!</div>
    </div>
  </div>
</body>
</html>`;

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.setContent(html, { waitUntil: "networkidle" });
  // Wait a moment for fonts to load
  await page.waitForTimeout(1000);
  const outPath = path.join(demoDir, "blackboard.jpg");
  await page.screenshot({ path: outPath, type: "jpeg", quality: 85 });
  await browser.close();
  const stats = fs.statSync(outPath);
  console.log(`Saved blackboard.jpg (${(stats.size / 1024).toFixed(1)} KB)`);
}

async function generateSlides() {
  console.log("Generating slides.pdf...");
  const slidesHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap');
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .slide {
      width: 1920px;
      height: 1080px;
      page-break-after: always;
      padding: 100px 140px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
      position: relative;
      box-sizing: border-box;
    }
    .slide-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 30px;
    }
    .course-badge {
      font-size: 20px;
      font-weight: 700;
      color: #4f46e5;
      text-transform: uppercase;
      letter-spacing: 1.5px;
    }
    .inst-badge {
      font-size: 18px;
      color: #64748b;
      font-weight: 500;
    }
    .slide-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 40px 0;
    }
    .slide-title {
      font-size: 56px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 24px;
      line-height: 1.2;
    }
    .slide-subtitle {
      font-size: 28px;
      color: #475569;
      line-height: 1.5;
      margin-bottom: 40px;
    }
    .content-box {
      background: #f1f5f9;
      border-left: 6px solid #4f46e5;
      border-radius: 8px;
      padding: 36px 44px;
      font-size: 32px;
      line-height: 1.6;
      color: #1e293b;
    }
    .formula-banner {
      background: linear-gradient(135deg, #4f46e5 0%, #3730a3 100%);
      color: #ffffff;
      padding: 40px 50px;
      border-radius: 16px;
      text-align: center;
      font-family: 'JetBrains Mono', monospace;
      font-size: 54px;
      font-weight: 700;
      letter-spacing: 2px;
      margin: 30px 0;
      box-shadow: 0 10px 25px rgba(79, 70, 229, 0.25);
    }
    .bullet-list {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .bullet-list li {
      font-size: 28px;
      line-height: 1.5;
      color: #334155;
      display: flex;
      align-items: flex-start;
      gap: 20px;
    }
    .bullet-list li::before {
      content: "•";
      color: #4f46e5;
      font-size: 40px;
      line-height: 28px;
    }
    .slide-footer {
      border-top: 1px solid #e2e8f0;
      padding-top: 24px;
      display: flex;
      justify-content: space-between;
      color: #94a3b8;
      font-size: 18px;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <!-- Slide 1 -->
  <div class="slide">
    <div class="slide-header">
      <span class="course-badge">Engineering Physics &bull; PHY101</span>
      <span class="inst-badge">Inspirante Institute of Technology</span>
    </div>
    <div class="slide-body">
      <h1 class="slide-title">Newton's Laws of Motion</h1>
      <p class="slide-subtitle">The Principles and Mathematical Foundations of Classical Dynamics</p>
      <div class="content-box">
        <strong>Lecture Objectives:</strong>
        <ul class="bullet-list" style="margin-top: 16px;">
          <li>Understand the concept of inertia and reference frames</li>
          <li>Derive and apply Newton's Second Law: <strong>F = ma</strong></li>
          <li>Construct and solve Free Body Diagrams (FBD)</li>
          <li>Distinguish action-reaction force pairs from equilibrium forces</li>
        </ul>
      </div>
    </div>
    <div class="slide-footer">
      <span>Prof. Rajesh Sharma &bull; Dept. of Mechanical Engineering</span>
      <span>Slide 1 / 5</span>
    </div>
  </div>

  <!-- Slide 2 -->
  <div class="slide">
    <div class="slide-header">
      <span class="course-badge">Engineering Physics &bull; PHY101</span>
      <span class="inst-badge">Inspirante Institute of Technology</span>
    </div>
    <div class="slide-body">
      <h1 class="slide-title">First Law of Motion: Law of Inertia</h1>
      <p class="slide-subtitle">Behavior of objects in the absence of a net external force</p>
      <div class="content-box">
        "Every body continues in its state of rest, or of uniform motion in a straight line, unless it is compelled to change that state by forces impressed upon it."
      </div>
      <div class="formula-banner">
        &Sigma;F = 0 &rArr; a = 0 &rArr; v = constant
      </div>
      <ul class="bullet-list">
        <li>Inertia is the inherent resistance of matter to changes in velocity.</li>
        <li>Mass (m) is the scalar quantitative measure of an object's inertia.</li>
        <li>Holds strictly in <em>inertial frames of reference</em>.</li>
      </ul>
    </div>
    <div class="slide-footer">
      <span>Prof. Rajesh Sharma &bull; Dept. of Mechanical Engineering</span>
      <span>Slide 2 / 5</span>
    </div>
  </div>

  <!-- Slide 3 -->
  <div class="slide">
    <div class="slide-header">
      <span class="course-badge">Engineering Physics &bull; PHY101</span>
      <span class="inst-badge">Inspirante Institute of Technology</span>
    </div>
    <div class="slide-body">
      <h1 class="slide-title">Second Law: Force &amp; Acceleration</h1>
      <p class="slide-subtitle">Fundamental equation describing non-zero net force and momentum</p>
      <div class="formula-banner">
        F_net = dp / dt = m &middot; a
      </div>
      <ul class="bullet-list">
        <li><strong>F_net:</strong> Vector sum of all external forces acting on the particle (Newtons, N).</li>
        <li><strong>m:</strong> Inertial mass of the body (kg).</li>
        <li><strong>a:</strong> Acceleration vector produced in the direction of the net force (m/s&sup2;).</li>
        <li>Decomposes into component scalar equations: &Sigma;F_x = m a_x, &Sigma;F_y = m a_y.</li>
      </ul>
    </div>
    <div class="slide-footer">
      <span>Prof. Rajesh Sharma &bull; Dept. of Mechanical Engineering</span>
      <span>Slide 3 / 5</span>
    </div>
  </div>

  <!-- Slide 4 -->
  <div class="slide">
    <div class="slide-header">
      <span class="course-badge">Engineering Physics &bull; PHY101</span>
      <span class="inst-badge">Inspirante Institute of Technology</span>
    </div>
    <div class="slide-body">
      <h1 class="slide-title">Third Law: Action &amp; Reaction</h1>
      <p class="slide-subtitle">Symmetry of fundamental physical interactions</p>
      <div class="formula-banner">
        F_A&rarr;B = - F_B&rarr;A
      </div>
      <div class="content-box">
        "Whenever object A exerts a force on object B, object B simultaneously exerts an equal and opposite force on object A."
      </div>
      <ul class="bullet-list" style="margin-top: 24px;">
        <li>Forces always occur in matched interaction pairs &mdash; no isolated monopole force exists.</li>
        <li>Action and reaction forces act on <strong>different bodies</strong> and never cancel each other out.</li>
      </ul>
    </div>
    <div class="slide-footer">
      <span>Prof. Rajesh Sharma &bull; Dept. of Mechanical Engineering</span>
      <span>Slide 4 / 5</span>
    </div>
  </div>

  <!-- Slide 5 -->
  <div class="slide">
    <div class="slide-header">
      <span class="course-badge">Engineering Physics &bull; PHY101</span>
      <span class="inst-badge">Inspirante Institute of Technology</span>
    </div>
    <div class="slide-body">
      <h1 class="slide-title">Summary &amp; Engineering Applications</h1>
      <p class="slide-subtitle">Connecting mechanics principles to engineering systems</p>
      <ul class="bullet-list">
        <li><strong>Structural Analysis:</strong> Static equilibrium (&Sigma;F = 0) determines bridge &amp; truss load capacities.</li>
        <li><strong>Aerospace &amp; Automotive:</strong> Dynamic acceleration (&Sigma;F = ma) models crash safety, engine thrust &amp; aerodynamics.</li>
        <li><strong>Rocket Propulsion:</strong> Third law exhaust reaction generates orbital launch acceleration.</li>
        <li><strong>Next Topic:</strong> Friction forces, inclined planes &amp; circular dynamics.</li>
      </ul>
    </div>
    <div class="slide-footer">
      <span>Prof. Rajesh Sharma &bull; Dept. of Mechanical Engineering</span>
      <span>Slide 5 / 5</span>
    </div>
  </div>
</body>
</html>`;

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(slidesHtml, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const outPath = path.join(demoDir, "slides.pdf");
  await page.pdf({
    path: outPath,
    width: "1920px",
    height: "1080px",
    printBackground: true,
  });
  await browser.close();
  const stats = fs.statSync(outPath);
  console.log(`Saved slides.pdf (${(stats.size / 1024).toFixed(1)} KB)`);
}

async function generateAudio() {
  console.log("Generating lecture.wav...");
  const scriptText = `Good morning class. Today we explore Newton's Laws of Motion, the foundational cornerstone of classical mechanics.
Isaac Newton's First Law, known as the Law of Inertia, states that every object continues in its state of rest or uniform motion in a straight line unless compelled to change that state by an external net force.
The Second Law establishes the relationship between force, mass, and acceleration. It defines force as the rate of change of momentum, which simplifies to the classic formula: F equals m times a. As force increases, acceleration increases proportionately; as mass increases, acceleration decreases.
Look at the blackboard. In this free body diagram, a block of mass m rests on a horizontal plane. The downward gravitational force, m g, is balanced by the upward normal force N. An applied pulling force F is opposed by kinetic friction f along the contact interface.
Finally, Newton's Third Law governs interactions: For every action, there is an equal and opposite reaction. Forces always occur in matched pairs acting on different bodies.
Keep these principles in mind as you study the smart notes and attempt the review quiz.`;

  const tempMp3 = path.join(demoDir, "temp-lecture.mp3");
  const outWav = path.join(demoDir, "lecture.wav");

  try {
    console.log("Running edge-tts to generate voiceover...");
    execSync(`py -m edge_tts --voice en-US-GuyNeural --rate -2% --text "${scriptText.replace(/"/g, '\\"')}" --write-media "${tempMp3}"`, { stdio: "inherit" });
    
    console.log("Converting mp3 to 16kHz 16-bit mono PCM WAV using ffmpeg...");
    // 16kHz 16-bit mono PCM WAV is ideal for Chromium fake audio capture and stays well under 2MB (~1.8 MB for ~65s)
    execSync(`"${ffmpegPath}" -y -i "${tempMp3}" -ar 16000 -ac 1 -c:a pcm_s16le "${outWav}"`, { stdio: "inherit" });
    
    if (fs.existsSync(tempMp3)) fs.unlinkSync(tempMp3);
  } catch (err) {
    console.warn("TTS or conversion failed, generating synthetic speech waveform PCM WAV fallback:", err.message);
    generatePcmWavFallback(outWav, 65, 16000);
  }

  const stats = fs.statSync(outWav);
  console.log(`Saved lecture.wav (${(stats.size / (1024 * 1024)).toFixed(2)} MB, ${stats.size} bytes)`);
}

function generatePcmWavFallback(outPath, durationSec, sampleRate) {
  const numSamples = durationSec * sampleRate;
  const blockAlign = 2; // 16-bit mono = 2 bytes
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);

  // fmt subchunk
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // subchunk1 size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34); // bits per sample

  // data subchunk
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Generate gentle speech-like vowel harmonic formant oscillations
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Cadence modulation
    const cadence = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.5 * t);
    // Vowel formants at 220Hz, 440Hz, 880Hz
    const val = (Math.sin(2 * Math.PI * 220 * t) * 0.5 +
                 Math.sin(2 * Math.PI * 440 * t) * 0.3 +
                 Math.sin(2 * Math.PI * 880 * t) * 0.2) * cadence * 12000;
    buffer.writeInt16LE(Math.floor(val), offset);
    offset += 2;
  }

  fs.writeFileSync(outPath, buffer);
}

async function main() {
  await generateBlackboard();
  await generateSlides();
  await generateAudio();
  console.log("All assets generated successfully!");
}

main().catch((err) => {
  console.error("Asset generation error:", err);
  process.exit(1);
});
