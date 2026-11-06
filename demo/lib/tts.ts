import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { getDuration, getFfmpegPath } from "./ffmpeg";
import type { TTSOptions } from "./types";

/**
 * Checks if Piper TTS is installed on the system or locally in demo/bin.
 */
export function findPiperExecutable(): string | null {
  if (process.env.PIPER_PATH && fs.existsSync(process.env.PIPER_PATH)) {
    return process.env.PIPER_PATH;
  }

  const localBin = path.join(
    process.cwd(),
    "demo",
    "bin",
    process.platform === "win32" ? "piper.exe" : "piper"
  );
  if (fs.existsSync(localBin)) {
    return localBin;
  }

  return null;
}

/**
 * Generates an audio voiceover using Piper TTS.
 */
async function generatePiperTTS(
  text: string,
  outputPath: string,
  _options: TTSOptions = {}
): Promise<string> {
  const piperBin = findPiperExecutable();
  if (!piperBin) {
    throw new Error("Piper TTS binary not found.");
  }

  const modelPath = process.env.PIPER_MODEL || "en_US-lessac-medium.onnx";

  return new Promise((resolve, reject) => {
    const proc = spawn(piperBin, ["--model", modelPath, "--output_file", outputPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    proc.stdin.write(text);
    proc.stdin.end();

    let stderr = "";
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        resolve(outputPath);
      } else {
        reject(new Error(`Piper exited with code ${code}: ${stderr}`));
      }
    });

    proc.on("error", (err) => {
      reject(err);
    });
  });
}

/**
 * Generates an audio voiceover using edge-tts (free, neural quality, no API key).
 */
async function generateEdgeTTS(
  text: string,
  outputPath: string,
  options: TTSOptions = {}
): Promise<string> {
  const voice = options.voice || "en-US-GuyNeural";
  const rate = options.rate || "-4%";

  const outDir = path.dirname(outputPath);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  // Candidates for spawning edge-tts
  const candidates: { cmd: string; args: string[] }[] =
    process.platform === "win32"
      ? [
          { cmd: "py", args: ["-m", "edge_tts", "--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
          { cmd: "python", args: ["-m", "edge_tts", "--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
          { cmd: "edge-tts", args: ["--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
        ]
      : [
          { cmd: "python3", args: ["-m", "edge_tts", "--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
          { cmd: "edge-tts", args: ["--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
          { cmd: "python", args: ["-m", "edge_tts", "--voice", voice, "--rate", rate, "--text", text, "--write-media", outputPath] },
        ];

  let lastError: Error | null = null;
  for (const { cmd, args } of candidates) {
    try {
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
        let stderr = "";

        proc.stderr.on("data", (chunk) => {
          stderr += chunk.toString();
        });

        proc.on("close", (code) => {
          if (code === 0 && fs.existsSync(outputPath)) {
            resolve();
          } else {
            reject(new Error(`${cmd} exited with code ${code}: ${stderr}`));
          }
        });

        proc.on("error", (err) => {
          reject(err);
        });
      });
      return outputPath;
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw lastError || new Error("Failed to run edge-tts across all candidate commands.");
}

/**
 * Fallback generator for silent audio when no TTS engine or network is available.
 * Calculates duration based on word count (~140 words per minute).
 */
export async function generateSilentAudio(
  durationSec: number,
  outputPath: string
): Promise<string> {
  const binary = getFfmpegPath();
  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  return new Promise((resolve, reject) => {
    const proc = spawn(
      binary,
      [
        "-y",
        "-f", "lavfi",
        "-i", "anullsrc=r=44100:cl=stereo",
        "-t", Math.max(1, durationSec).toFixed(2),
        outputPath,
      ],
      { stdio: "ignore" }
    );

    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        resolve(outputPath);
      } else {
        reject(new Error(`ffmpeg silent audio exited with code ${code}`));
      }
    });

    proc.on("error", (err) => {
      reject(err);
    });
  });
}

/**
 * Generates voiceover audio for given text.
 * Tries Piper TTS first if configured, then falls back to edge-tts,
 * and finally to generated silence so pipelines never fail completely.
 */
export async function generateVoiceover(
  text: string,
  outputPath: string,
  options: TTSOptions = {}
): Promise<{ path: string; durationSec: number }> {
  const piperBin = findPiperExecutable();

  if (piperBin) {
    try {
      await generatePiperTTS(text, outputPath, options);
      const durationSec = await getDuration(outputPath);
      return { path: outputPath, durationSec };
    } catch {
      // Piper failed, try edge-tts
    }
  }

  try {
    await generateEdgeTTS(text, outputPath, options);
    const durationSec = await getDuration(outputPath);
    return { path: outputPath, durationSec };
  } catch (edgeErr) {
    console.warn(`[tts] TTS engines failed, generating calibrated silence fallback: ${(edgeErr as Error).message}`);
    // Estimate ~140 wpm + 1s breathing space
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const estSec = Math.max(3.5, (wordCount / 140) * 60 + 1.2);
    await generateSilentAudio(estSec, outputPath);
    const durationSec = await getDuration(outputPath);
    return { path: outputPath, durationSec };
  }
}

/**
 * Pre-generates voiceover audio for a list of scenes.
 */
export async function generateBatchVoiceovers(
  scenes: { id: string; voiceover: string }[],
  outputDir: string,
  options: TTSOptions = {}
): Promise<Map<string, { path: string; durationSec: number }>> {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const results = new Map<string, { path: string; durationSec: number }>();

  for (const scene of scenes) {
    const audioPath = path.join(outputDir, `${scene.id}.mp3`);
    const res = await generateVoiceover(scene.voiceover, audioPath, options);
    results.set(scene.id, res);
  }

  return results;
}
