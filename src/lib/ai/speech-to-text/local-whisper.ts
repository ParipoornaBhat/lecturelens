import "server-only";
import { spawn } from "node:child_process";
import type { SpeechToTextProvider, TranscriptionResult, TranscriptionSegment } from "./index";

/**
 * Offline speech-to-text: Whisper running in-process (ONNX via transformers.js), no API key.
 * Audio chunks (webm/opus, ogg, mp4…) are decoded to 16 kHz mono PCM with a bundled ffmpeg.
 * The model is downloaded once on first use and cached (WHISPER_CACHE_DIR).
 */

type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { timestamp: [number, number | null]; text: string }[] }>;

const SAMPLE_RATE = 16_000;
let loading: Promise<Asr> | null = null;

async function ffmpegPath(): Promise<string> {
  const mod = (await import("ffmpeg-static")) as unknown as { default?: string } | string;
  const p = typeof mod === "string" ? mod : mod.default;
  if (!p) throw Object.assign(new Error("ffmpeg binary not found (ffmpeg-static)"), { permanent: true });
  return p;
}

/** Decode any browser audio container to Float32 PCM at 16 kHz mono. */
export async function decodeToPcm(audio: Buffer): Promise<Float32Array> {
  const bin = await ffmpegPath();
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "f32le", "pipe:1"], { windowsHide: true });
    const out: Buffer[] = [];
    let err = "";
    p.stdout.on("data", (d: Buffer) => out.push(d));
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) return reject(Object.assign(new Error(`Couldn't decode audio: ${err.trim().slice(0, 200) || `ffmpeg exit ${code}`}`), { permanent: true }));
      const buf = Buffer.concat(out);
      // Copy into an aligned buffer before viewing as float32.
      const pcm = new Float32Array(buf.byteLength / 4);
      new Uint8Array(pcm.buffer).set(buf.subarray(0, pcm.length * 4));
      resolve(pcm);
    });
    p.stdin.on("error", () => {}); // ffmpeg may close stdin early on bad input; the close handler reports it
    p.stdin.end(audio);
  });
}

export class LocalWhisperSpeechToText implements SpeechToTextProvider {
  readonly name = "local-whisper";
  readonly isMock = false;
  constructor(private cfg: { model: string; cacheDir?: string; language?: string }) {}

  private pipeline(): Promise<Asr> {
    loading ??= (async () => {
      const t = await import("@huggingface/transformers");
      if (this.cfg.cacheDir) t.env.cacheDir = this.cfg.cacheDir;
      t.env.allowLocalModels = false;
      const asr = await t.pipeline("automatic-speech-recognition", this.cfg.model, { dtype: "q8", device: "cpu" });
      return asr as unknown as Asr;
    })().catch((err) => {
      loading = null; // allow a later retry (e.g. after a network hiccup during the first download)
      throw err;
    });
    return loading;
  }

  async transcribe(input: { audio: Buffer; mimeType: string; durationMs: number; language?: string }): Promise<TranscriptionResult> {
    const pcm = await decodeToPcm(input.audio);
    const seconds = pcm.length / SAMPLE_RATE;
    if (seconds < 0.3) return { provider: this.name, model: this.cfg.model, isMock: false, segments: [], usage: { audioSeconds: seconds } };
    const asr = await this.pipeline();
    const lang = WHISPER_LANG[input.language ?? this.cfg.language ?? ""] ?? undefined;
    const english = this.cfg.model.endsWith(".en");
    const out = await asr(pcm, {
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
      ...(english ? {} : { task: "transcribe", ...(lang ? { language: lang } : {}) }),
    });
    const durMs = Math.round(seconds * 1000);
    const segments: TranscriptionSegment[] = (out.chunks?.length ? out.chunks : [{ timestamp: [0, seconds] as [number, number], text: out.text }])
      .map((c) => ({
        startMs: Math.max(0, Math.round((c.timestamp[0] ?? 0) * 1000)),
        endMs: Math.min(durMs, Math.round((c.timestamp[1] ?? seconds) * 1000)),
        text: c.text.trim(),
        confidence: null,
      }))
      .filter((s) => s.text && !HALLUCINATION.test(s.text))
      .map((s) => ({ ...s, endMs: Math.max(s.endMs, s.startMs) }));
    return { provider: this.name, model: this.cfg.model, language: lang ?? null, isMock: false, segments, usage: { audioSeconds: seconds } };
  }
}

const WHISPER_LANG: Record<string, string> = { en: "english", kn: "kannada", hi: "hindi" };
// Whisper's well-known output on silence/noise.
const HALLUCINATION = /^(\[.*\]|\(.*\)|thanks? (you )?for watching[.!]*|you|\.+)$/i;
