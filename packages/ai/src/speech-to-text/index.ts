import "server-only";
import { aiConfig, GROQ_BASE_URL } from "../config";
import {
  getSttChain,
  getProviderSttModels,
  PRESETS,
  isCoolingDown,
  setCooldown,
  getCooldownRemaining,
} from "../chain";
import { LocalWhisperSpeechToText } from "./local-whisper";

export type TranscriptionSegment = {
  /** Offsets relative to the start of the audio passed in. */
  startMs: number;
  endMs: number;
  text: string;
  confidence?: number | null;
  /** Only set when the provider performs reliable diarization. */
  speaker?: string | null;
};

export type TranscriptionResult = {
  provider: string;
  model: string | null;
  language?: string | null;
  segments: TranscriptionSegment[];
  isMock: boolean;
  usage?: { audioSeconds?: number };
};

export interface SpeechToTextProvider {
  readonly name: string;
  readonly isMock: boolean;
  transcribe(input: { audio: Buffer; mimeType: string; durationMs: number; language?: string }): Promise<TranscriptionResult>;
}

/** Development provider – produces clearly-labelled placeholder text, never presented as real. */
export class MockSpeechToText implements SpeechToTextProvider {
  readonly name = "mock";
  readonly isMock = true;
  async transcribe(input: { audio: Buffer; durationMs: number }): Promise<TranscriptionResult> {
    const seconds = Math.max(1, Math.round(input.durationMs / 1000));
    const half = Math.round(input.durationMs / 2);
    return {
      provider: this.name,
      model: null,
      isMock: true,
      segments: [
        {
          startMs: 0,
          endMs: half,
          text: `[Mock transcription] ${seconds}s of audio received (${Math.round(input.audio.byteLength / 1024)} KB).`,
          confidence: null,
        },
        {
          startMs: half,
          endMs: input.durationMs,
          text: "[Mock transcription] Configure SPEECH_TO_TEXT_PROVIDER for real speech-to-text, or enable the browser fallback.",
          confidence: null,
        },
      ],
      usage: { audioSeconds: seconds },
    };
  }
}

/**
 * Works with any OpenAI-compatible `/audio/transcriptions` endpoint (OpenAI Whisper, Groq,
 * self-hosted faster-whisper servers, …) via `verbose_json` segment timestamps.
 */
export class OpenAICompatibleSpeechToText implements SpeechToTextProvider {
  readonly name: string;
  readonly isMock = false;
  constructor(
    private cfg: { name?: string; baseUrl: string; apiKey: string; model: string; language?: string },
  ) {
    this.name = cfg.name ?? "openai-compatible";
  }

  async transcribe(input: { audio: Buffer; mimeType: string; durationMs: number; language?: string }) {
    const ext = input.mimeType.includes("ogg") ? "ogg" : input.mimeType.includes("mp4") ? "mp4" : input.mimeType.includes("wav") ? "wav" : "webm";
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(input.audio)], { type: input.mimeType }), `chunk.${ext}`);
    form.set("model", this.cfg.model);
    form.set("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "segment");
    const lang = input.language ?? this.cfg.language;
    // The API takes one ISO-639-1 code; for mixed speech (e.g. "kn-en") Whisper detects the language itself.
    if (lang && /^[a-z]{2}$/.test(lang)) form.set("language", lang);

    const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
    if (res.status === 429) {
      const retryAfter = res.headers.get("retry-after");
      const ms = retryAfter ? (Number(retryAfter) || 60) * 1000 : 60_000;
      setCooldown(this.name, ms);
      const err = new Error(`Speech-to-text rate limited (429)`);
      (err as Error & { retryable?: boolean }).retryable = true;
      throw err;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(`Speech-to-text provider returned ${res.status}: ${body.slice(0, 300)}`);
      (err as Error & { retryable?: boolean }).retryable = res.status >= 500 || res.status === 429;
      throw err;
    }
    const json = (await res.json()) as {
      text?: string;
      language?: string;
      duration?: number;
      segments?: { start: number; end: number; text: string; avg_logprob?: number; no_speech_prob?: number }[];
    };
    const segments: TranscriptionSegment[] =
      json.segments
        ?.filter((s) => s.text.trim() && (s.no_speech_prob ?? 0) < 0.8)
        .map((s) => ({
          startMs: Math.round(s.start * 1000),
          endMs: Math.round(s.end * 1000),
          text: s.text.trim(),
          confidence: s.avg_logprob != null ? Math.max(0, Math.min(1, Math.exp(s.avg_logprob))) : null,
        })) ?? (json.text?.trim() ? [{ startMs: 0, endMs: input.durationMs, text: json.text.trim() }] : []);
    return {
      provider: this.name,
      model: this.cfg.model,
      language: json.language ?? null,
      isMock: false,
      segments,
      usage: { audioSeconds: json.duration },
    };
  }
}

/**
 * Chained STT provider: falls back across AI_STT_CHAIN (e.g. groq -> local-whisper).
 */
export class ChainedSpeechToText implements SpeechToTextProvider {
  readonly name = "chain";
  readonly isMock = false;

  async transcribe(input: { audio: Buffer; mimeType: string; durationMs: number; language?: string }): Promise<TranscriptionResult> {
    const chain = getSttChain();
    const errors: string[] = [];

    for (const providerName of chain) {
      if (providerName === "mock") return new MockSpeechToText().transcribe(input);

      if (isCoolingDown(providerName)) {
        errors.push(`${providerName}: cooling down (${Math.round(getCooldownRemaining(providerName) / 1000)}s)`);
        continue;
      }

      if (providerName === "local-whisper") {
        try {
          const local = new LocalWhisperSpeechToText({
            model: process.env.WHISPER_MODEL ?? "onnx-community/whisper-base",
            cacheDir: process.env.WHISPER_CACHE_DIR,
            language: input.language ?? process.env.SPEECH_TO_TEXT_LANGUAGE,
          });
          return await local.transcribe(input);
        } catch (err) {
          errors.push(`local-whisper: ${(err as Error).message}`);
          continue;
        }
      }

      const preset = PRESETS[providerName];
      const apiKey = preset?.getApiKey() || process.env.SPEECH_TO_TEXT_API_KEY || "";
      if (!apiKey) continue;

      const models = getProviderSttModels(providerName);
      const model = models[0] || "whisper-large-v3-turbo";

      try {
        const p = new OpenAICompatibleSpeechToText({
          name: providerName,
          baseUrl: preset?.baseUrl || GROQ_BASE_URL,
          apiKey,
          model,
          language: input.language ?? process.env.SPEECH_TO_TEXT_LANGUAGE,
        });
        return await p.transcribe(input);
      } catch (err) {
        errors.push(`${providerName}: ${(err as Error).message}`);
      }
    }

    if (process.env.NODE_ENV === "test" || process.env.SPEECH_TO_TEXT_PROVIDER === "mock") {
      return new MockSpeechToText().transcribe(input);
    }
    throw new Error(`Speech-to-text chain exhausted: ${errors.join(" | ")}`);
  }
}

let provider: SpeechToTextProvider | undefined;
export function speechToText(): SpeechToTextProvider {
  if (provider) return provider;
  const sttProvider = process.env.SPEECH_TO_TEXT_PROVIDER;
  if (sttProvider === "mock") {
    provider = new MockSpeechToText();
    return provider;
  }
  if (sttProvider === "local-whisper") {
    provider = new LocalWhisperSpeechToText({
      model: process.env.WHISPER_MODEL ?? "onnx-community/whisper-base",
      cacheDir: process.env.WHISPER_CACHE_DIR,
      language: process.env.SPEECH_TO_TEXT_LANGUAGE,
    });
    return provider;
  }
  if (sttProvider === "groq" || sttProvider === "openai-compatible") {
    const { stt } = aiConfig();
    provider = new OpenAICompatibleSpeechToText({
      name: sttProvider,
      baseUrl: stt.baseUrl,
      apiKey: process.env.GROQ_API_KEY || process.env.SPEECH_TO_TEXT_API_KEY || "",
      model: stt.model,
      language: process.env.SPEECH_TO_TEXT_LANGUAGE,
    });
    return provider;
  }

  // Default to chained STT provider
  provider = new ChainedSpeechToText();
  return provider;
}

/** For tests. */
export function setSpeechToTextProvider(p: SpeechToTextProvider | undefined) {
  provider = p;
}
