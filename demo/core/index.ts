import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { CORE_SCENES } from "./scenes";
import { ensureDemoAssets } from "./assets";
import { seedCoreLecture } from "./seed";
import { startCoreRecording } from "./recorder";
import { generateBatchVoiceovers } from "../lib/tts";
import { composeVideo, concatAudio } from "../lib/ffmpeg";
import type { SceneContext } from "../lib/types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../..");

async function isServerRunning(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/health`).catch(() => fetch(url));
    return res.status < 500;
  } catch {
    return false;
  }
}

async function ensureServer(url: string): Promise<() => void> {
  const running = await isServerRunning(url);
  if (running) {
    console.log(`[core-demo] App server detected and running at ${url}`);
    return () => {};
  }

  console.log(`[core-demo] No active server at ${url}. Starting local web server with pnpm dev...`);
  const devProc = spawn("pnpm", ["dev"], {
    cwd: rootDir,
    shell: true,
    stdio: "inherit",
  });

  const start = Date.now();
  while (Date.now() - start < 75000) {
    await new Promise((r) => setTimeout(r, 2000));
    if (await isServerRunning(url)) {
      console.log(`[core-demo] Web server is now ready at ${url}`);
      return () => {
        try {
          if (process.platform === "win32" && devProc.pid) {
            spawn("taskkill", ["/pid", devProc.pid.toString(), "/t", "/f"]);
          } else {
            devProc.kill();
          }
        } catch {}
      };
    }
  }

  throw new Error(`Timed out waiting for web server at ${url}. Please start with 'pnpm dev' first.`);
}

async function main() {
  const args = process.argv.slice(2);
  const baseUrl = args.find((a) => a.startsWith("--url="))?.split("=")[1] || "http://localhost:3000";

  console.log("===============================================================================");
  console.log("  LectureLens Core Feature Video Pipeline: [core.mp4]");
  console.log("  Target: ~90s, 1080p, <20 MB, libx264 crf 26 slow, AAC 96k, +faststart");
  console.log("===============================================================================");

  const outputDir = path.join(rootDir, "demo", "output");
  const audioDir = path.join(outputDir, "core-audio");
  const rawVideoDir = path.join(outputDir, "core-raw");
  const assetsDir = path.join(rootDir, "demo", "assets");

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  if (!fs.existsSync(audioDir)) fs.mkdirSync(audioDir, { recursive: true });
  if (!fs.existsSync(rawVideoDir)) fs.mkdirSync(rawVideoDir, { recursive: true });

  // 1. Ensure demo assets (lecture.wav, blackboard.jpg, slides.pdf)
  console.log("\n[1/5] Verifying demo assets (lecture.wav, blackboard.jpg, slides.pdf)...");
  const assets = await ensureDemoAssets();
  console.log(`  Audio asset:      ${assets.wavPath}`);
  console.log(`  Blackboard image: ${assets.blackboardPath}`);
  console.log(`  Slides PDF:       ${assets.slidesPath}`);

  // 2. Ensure database seed for Newton's Laws showcase
  console.log("\n[2/5] Seeding Newton's Laws lecture session for deterministic video recording...");
  const seed = await seedCoreLecture();
  console.log(`  Lecture ID:  ${seed.lectureId}`);
  console.log(`  Teacher:     ${seed.teacherEmail}`);
  console.log(`  Student:     ${seed.studentEmail}`);

  // 3. Pre-generate Natural Voiceover Audio
  console.log("\n[3/5] Generating natural voiceovers for 12 scripted scenes...");
  const audioMap = await generateBatchVoiceovers(CORE_SCENES, audioDir, {
    voice: "en-US-GuyNeural",
    rate: "-3%",
  });

  const audioPaths: string[] = [];
  let totalAudioSec = 0;
  for (const scene of CORE_SCENES) {
    const audioInfo = audioMap.get(scene.id);
    if (audioInfo) {
      audioPaths.push(audioInfo.path);
      totalAudioSec += audioInfo.durationSec;
      console.log(`  ✓ ${scene.id.padEnd(28)} : ${audioInfo.durationSec.toFixed(1)}s — "${scene.voiceover.slice(0, 52)}..."`);
    }
  }

  console.log(`  Total Voiceover Duration: ${totalAudioSec.toFixed(1)} seconds (~${Math.round(totalAudioSec)}s)`);

  const masterAudioPath = path.join(outputDir, "core-master-audio.mp3");
  await concatAudio(audioPaths, masterAudioPath);
  console.log(`  Concatenated Master Audio: ${masterAudioPath}`);

  // 4. Ensure Web Server is Live
  const stopServer = await ensureServer(baseUrl);

  try {
    // 5. Record Video with Playwright
    console.log("\n[4/5] Launching Playwright session (1920x1080) with fake audio capture...");
    const recorder = await startCoreRecording(rawVideoDir, assets.wavPath);

    const sceneCtx: SceneContext = {
      baseUrl,
      lectureId: seed.lectureId,
      assetsDir,
    };

    console.log("\n  Executing scripted scenes with smooth cursor and floating captions:");
    for (let i = 0; i < CORE_SCENES.length; i++) {
      const scene = CORE_SCENES[i];
      const audioInfo = audioMap.get(scene.id);
      const targetDurationMs = (audioInfo ? audioInfo.durationSec : 7.0) * 1000;

      console.log(`  [Scene ${i + 1}/${CORE_SCENES.length}] ${scene.name} (${(targetDurationMs / 1000).toFixed(1)}s)`);

      const sceneStart = Date.now();
      try {
        await scene.action(recorder.page, recorder.helpers, sceneCtx);
      } catch (err) {
        console.warn(`    Warning in scene "${scene.id}": ${(err as Error).message}`);
      }

      // Pad scene if Playwright actions finished faster than voiceover
      const elapsed = Date.now() - sceneStart;
      if (elapsed < targetDurationMs) {
        const remaining = targetDurationMs - elapsed;
        await recorder.helpers.sleep(remaining);
      }

      await recorder.helpers.hideCaption();
      await recorder.helpers.sleep(300);
    }

    console.log("\n  Finalizing Playwright capture...");
    const rawVideoPath = await recorder.stop();
    console.log(`  Raw Video Saved: ${rawVideoPath}`);

    // 6. FFmpeg Muxing and Optimization
    console.log("\n[5/5] Encoding 1080p, 720p, and poster image via ffmpeg-static...");
    const output1080p = path.join(outputDir, "core.mp4");
    const output720p = path.join(outputDir, "core-720p.mp4");
    const posterOutput = path.join(outputDir, "core-poster.png");

    const result = await composeVideo({
      videoInput: rawVideoPath,
      audioInput: masterAudioPath,
      output1080p,
      output720p,
      posterOutput,
      options: {
        fps: 30,
        crf: 26,
        preset: "slow",
        audioBitrate: "96k",
      },
    });

    // Cleanup raw video
    if (fs.existsSync(rawVideoPath)) {
      try {
        fs.unlinkSync(rawVideoPath);
      } catch {}
    }

    const stats720 = fs.existsSync(output720p) ? fs.statSync(output720p).size / (1024 * 1024) : 0;
    const statsPoster = fs.existsSync(posterOutput) ? fs.statSync(posterOutput).size / 1024 : 0;

    console.log("\n===============================================================================");
    console.log("  🎉 Core Feature Video Generation Complete!");
    console.log("===============================================================================");
    console.log(`  1080p Master Video: ${output1080p}`);
    console.log(`  Size:               ${result.sizeMb.toFixed(2)} MB (Limit: <20 MB) — ${result.sizeMb < 20 ? "PASS ✓" : "FAIL ✗"}`);
    console.log(`  Duration:           ${result.durationSec.toFixed(1)} seconds (~90s specification)`);
    console.log(`  720p Mobile Video:  ${output720p} (${stats720.toFixed(2)} MB)`);
    console.log(`  Poster Frame:       ${posterOutput} (${statsPoster.toFixed(1)} KB)`);
    console.log("===============================================================================\n");
  } finally {
    stopServer();
  }
}

main().catch((err) => {
  console.error("\n[core-demo] Fatal error during video generation:\n", err);
  process.exit(1);
});
