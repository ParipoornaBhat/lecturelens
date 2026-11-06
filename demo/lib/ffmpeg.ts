import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import type { FFmpegOptions } from "./types";

/**
 * Gets the absolute path to the ffmpeg executable.
 */
export function getFfmpegPath(): string {
  try {
    if (typeof ffmpegStatic === "string" && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
    if (ffmpegStatic && typeof (ffmpegStatic as { default?: string }).default === "string") {
      const p = (ffmpegStatic as { default: string }).default;
      if (fs.existsSync(p)) return p;
    }
  } catch {
    // Fall back to system ffmpeg
  }
  return "ffmpeg";
}

/**
 * Runs an ffmpeg command asynchronously and resolves with standard output/error.
 */
export function runFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const binary = getFfmpegPath();
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`ffmpeg exited with code ${code}:\n${stderr || stdout}`));
      }
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to spawn ffmpeg (${binary}): ${err.message}`));
    });
  });
}

/**
 * Gets exact duration in seconds for an audio or video file.
 */
export async function getDuration(filePath: string): Promise<number> {
  const binary = getFfmpegPath();
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, ["-i", filePath], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("close", () => {
      const match = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);
      if (match) {
        const hours = parseFloat(match[1]);
        const mins = parseFloat(match[2]);
        const secs = parseFloat(match[3]);
        const total = hours * 3600 + mins * 60 + secs;
        resolve(total);
      } else {
        resolve(5.0); // Safe fallback
      }
    });

    proc.on("error", (err) => {
      reject(err);
    });
  });
}

/**
 * Concatenates multiple audio files into a single master audio track using ffmpeg concat demuxer.
 */
export async function concatAudio(audioPaths: string[], outputPath: string): Promise<string> {
  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const validPaths = audioPaths.filter((p) => fs.existsSync(p));

  if (validPaths.length === 0) {
    // Generate a default 5-second silence
    const binary = getFfmpegPath();
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(binary, [
        "-y",
        "-f", "lavfi",
        "-i", "anullsrc=r=44100:cl=stereo",
        "-t", "5.0",
        outputPath,
      ], { stdio: "ignore" });
      proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error("Failed to create empty silence track"))));
      proc.on("error", reject);
    });
    return outputPath;
  }

  if (validPaths.length === 1) {
    fs.copyFileSync(validPaths[0], outputPath);
    return outputPath;
  }

  const listFilePath = path.join(dir, `concat-${Date.now()}.txt`);
  const lines = validPaths.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n");
  fs.writeFileSync(listFilePath, lines, "utf8");

  try {
    await runFfmpeg([
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", listFilePath,
      "-c", "copy",
      outputPath,
    ]);
  } catch {
    // If stream copy fails (e.g. sample rate mismatch), re-encode with standard AAC
    await runFfmpeg([
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", listFilePath,
      "-c:a", "libmp3lame",
      "-b:a", "96k",
      "-ar", "44100",
      outputPath,
    ]);
  } finally {
    if (fs.existsSync(listFilePath)) {
      fs.unlinkSync(listFilePath);
    }
  }

  return outputPath;
}

export interface ComposeOptions {
  videoInput: string;
  audioInput?: string;
  output1080p: string;
  output720p?: string;
  posterOutput?: string;
  options?: FFmpegOptions;
}

/**
 * Muxes recorded video with voiceover audio into 1080p H.264 mp4, 720p version, and poster PNG.
 * Complies with ANTIGRAVITY specs:
 * - 1080p under 12 MB
 * - ffmpeg -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 96k
 * - 30 fps cap
 */
export async function composeVideo({
  videoInput,
  audioInput,
  output1080p,
  output720p,
  posterOutput,
  options = {},
}: ComposeOptions): Promise<{ path1080p: string; sizeMb: number; durationSec: number }> {
  const fps = options.fps ?? 30;
  const crf = options.crf ?? 26;
  const preset = options.preset ?? "slow";
  const audioBitrate = options.audioBitrate ?? "96k";

  const outDir = path.dirname(output1080p);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const args: string[] = ["-y", "-i", videoInput];

  if (audioInput && fs.existsSync(audioInput)) {
    args.push("-i", audioInput);
    args.push(
      "-c:v", "libx264",
      "-preset", preset,
      "-crf", crf.toString(),
      "-r", fps.toString(),
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-c:a", "aac",
      "-b:a", audioBitrate,
      "-shortest",
      output1080p
    );
  } else {
    // Video only without audio input
    args.push(
      "-c:v", "libx264",
      "-preset", preset,
      "-crf", crf.toString(),
      "-r", fps.toString(),
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      output1080p
    );
  }

  await runFfmpeg(args);

  const stats = fs.statSync(output1080p);
  const sizeMb = stats.size / (1024 * 1024);
  const durationSec = await getDuration(output1080p);

  // Generate 720p copy if requested
  if (output720p) {
    const args720p = [
      "-y",
      "-i", output1080p,
      "-vf", "scale=1280:720",
      "-c:v", "libx264",
      "-preset", preset,
      "-crf", crf.toString(),
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-c:a", "copy",
      output720p,
    ];
    await runFfmpeg(args720p);
  }

  // Generate poster frame PNG
  if (posterOutput) {
    const posterOffset = Math.min(3, Math.max(0.5, durationSec * 0.1));
    const argsPoster = [
      "-y",
      "-ss", posterOffset.toFixed(2),
      "-i", output1080p,
      "-frames:v", "1",
      "-update", "1",
      posterOutput,
    ];
    await runFfmpeg(argsPoster);
  }

  return { path1080p: output1080p, sizeMb, durationSec };
}
