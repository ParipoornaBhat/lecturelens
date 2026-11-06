import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { TOUR_SCENES } from "./tour";
import { startRecording } from "./lib/recorder";
import { generateBatchVoiceovers } from "./lib/tts";
import { composeVideo, concatAudio } from "./lib/ffmpeg";
import type { SceneContext } from "./lib/types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
    console.log(`[demo] App server detected and running at ${url}`);
    return () => {};
  }

  console.log(`[demo] No active server at ${url}. Starting local web server...`);
  const rootDir = path.resolve(__dirname, "..");
  const devProc = spawn("pnpm", ["dev"], {
    cwd: rootDir,
    shell: true,
    stdio: "inherit",
  });

  // Wait up to 60 seconds for server to be responsive
  const start = Date.now();
  while (Date.now() - start < 60000) {
    await new Promise((r) => setTimeout(r, 2000));
    if (await isServerRunning(url)) {
      console.log(`[demo] Web server is now ready at ${url}`);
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
  const onlyFlag = args.find((a) => a.startsWith("--only="))?.split("=")[1] || "tour";
  const baseUrl = args.find((a) => a.startsWith("--url="))?.split("=")[1] || "http://localhost:3000";

  console.log("==================================================");
  console.log(`  LectureLens Demo Video Generator: [${onlyFlag.toUpperCase()}]`);
  console.log("==================================================");

  if (onlyFlag === "core") {
    // If core is requested, check if Agent 8's demo/core exists
    const coreScript = path.join(__dirname, "core", "index.ts");
    if (fs.existsSync(coreScript)) {
      console.log("[demo] Delegating to demo/core/index.ts (Agent 8)...");
      const proc = spawn("npx", ["tsx", coreScript], { stdio: "inherit", shell: true });
      proc.on("close", (code) => process.exit(code ?? 0));
      return;
    } else {
      console.log("[demo] Note: Core video pipeline is managed by Agent 8 (demo/core). Generating SaaS tour walkthrough...");
    }
  }

  const outputDir = path.join(__dirname, "output");
  const audioDir = path.join(outputDir, "audio");
  const rawVideoDir = path.join(outputDir, "raw");
  const assetsDir = path.join(__dirname, "assets");

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  if (!fs.existsSync(audioDir)) fs.mkdirSync(audioDir, { recursive: true });
  if (!fs.existsSync(rawVideoDir)) fs.mkdirSync(rawVideoDir, { recursive: true });

  const stopServer = await ensureServer(baseUrl);

  try {
    // 1. Generate Voiceover Audio
    console.log(`\n[1/4] Generating natural voiceovers for ${TOUR_SCENES.length} tour scenes...`);
    const audioMap = await generateBatchVoiceovers(TOUR_SCENES, audioDir, {
      voice: "en-US-GuyNeural",
      rate: "-4%",
    });

    const audioPaths: string[] = [];
    let totalAudioSec = 0;
    for (const scene of TOUR_SCENES) {
      const audioInfo = audioMap.get(scene.id);
      if (audioInfo) {
        audioPaths.push(audioInfo.path);
        totalAudioSec += audioInfo.durationSec;
        console.log(`  ✓ ${scene.id} (${audioInfo.durationSec.toFixed(1)}s): "${scene.voiceover.slice(0, 52)}..."`);
      }
    }
    console.log(`[demo] Total narration duration: ${totalAudioSec.toFixed(1)}s (Target: ~60s)`);

    // Concatenate all voice clips into master audio track
    const masterAudio = path.join(audioDir, "master-tour.mp3");
    await concatAudio(audioPaths, masterAudio);

    // 2. Playwright Automation Recording
    console.log("\n[2/4] Recording 1080p Playwright automation with injected cursor and captions...");
    const session = await startRecording(rawVideoDir);
    const { page, helpers, stop } = session;

    const ctx: SceneContext = {
      baseUrl,
      assetsDir,
    };

    const sceneStartTimes: { scene: string; duration: number }[] = [];

    for (let i = 0; i < TOUR_SCENES.length; i++) {
      const scene = TOUR_SCENES[i];
      const audioInfo = audioMap.get(scene.id);
      const targetDurationMs = (audioInfo ? audioInfo.durationSec * 1000 : 6000) + 300; // Calibrated sync padding

      console.log(`  → Recording Scene ${i + 1}/${TOUR_SCENES.length}: ${scene.name} (~${(targetDurationMs / 1000).toFixed(1)}s)`);
      const sceneStart = Date.now();

      try {
        await scene.action(page, helpers, ctx);
      } catch (err) {
        console.warn(`    ⚠️ Scene action notice (${scene.id}): ${(err as Error).message}`);
      }

      // Ensure scene stays visible for the full voiceover duration
      const elapsed = Date.now() - sceneStart;
      const remaining = targetDurationMs - elapsed;
      if (remaining > 0) {
        await helpers.sleep(remaining);
      }

      sceneStartTimes.push({ scene: scene.id, duration: (Date.now() - sceneStart) / 1000 });
    }

    await helpers.hideCaption();
    await helpers.sleep(400);

    console.log("\n[3/4] Finalizing raw video capture...");
    const rawVideoPath = await stop();
    console.log(`  ✓ Raw video recorded: ${rawVideoPath}`);

    // 3. ffmpeg Composition & Encoding
    console.log("\n[4/4] Encoding production 1080p, 720p, and poster frame...");
    const final1080p = path.join(outputDir, "tour.mp4");
    const final720p = path.join(outputDir, "tour-720p.mp4");
    const finalPoster = path.join(outputDir, "tour-poster.png");

    const result = await composeVideo({
      videoInput: rawVideoPath,
      audioInput: masterAudio,
      output1080p: final1080p,
      output720p: final720p,
      posterOutput: finalPoster,
      options: {
        fps: 30,
        crf: 26,
        preset: "slow",
        audioBitrate: "96k",
      },
    });

    console.log("\n==================================================");
    console.log("  DEMO TOUR VIDEO RENDER COMPLETE! 🎉");
    console.log("==================================================");
    console.log(`  1080p Video : ${result.path1080p}`);
    console.log(`  File Size   : ${result.sizeMb.toFixed(2)} MB (Limit: 12 MB)`);
    console.log(`  Duration    : ${result.durationSec.toFixed(1)} seconds (Target: ~60s)`);
    console.log(`  720p Video  : ${final720p}`);
    console.log(`  Poster PNG  : ${finalPoster}`);
    console.log("==================================================\n");

    if (result.sizeMb > 12.0) {
      console.warn(`  ⚠️ Warning: Video size (${result.sizeMb.toFixed(2)} MB) exceeded 12 MB target.`);
    } else {
      console.log(`  ✅ File size check PASSED (${result.sizeMb.toFixed(2)} MB < 12 MB).`);
    }
  } finally {
    stopServer();
  }
}

main().catch((err) => {
  console.error("\n❌ Error generating demo video:", err);
  process.exit(1);
});
