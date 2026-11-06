/**
 * Free models on OpenRouter (ids ending in ":free" cost nothing). They are tried in order: if one is
 * rate-limited, down or returns bad JSON, the next one is used. `openrouter/free` is OpenRouter's own
 * router that picks any available free model, so it makes a good last resort.
 * Check https://openrouter.ai/models?max_price=0 for the current list – free models come and go.
 */
export const OPENROUTER_FREE_TEXT_MODELS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"];
/** Free models that accept images (for board handwriting and blackboard photos). */
export const OPENROUTER_FREE_VISION_MODELS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Resolved AI settings with per-provider defaults applied. Server only. */
export function aiConfig() {
  const e = {
    SPEECH_TO_TEXT_PROVIDER: process.env.SPEECH_TO_TEXT_PROVIDER ?? "local-whisper",
    SPEECH_TO_TEXT_BASE_URL: process.env.SPEECH_TO_TEXT_BASE_URL,
    SPEECH_TO_TEXT_MODEL: process.env.SPEECH_TO_TEXT_MODEL,
    WHISPER_MODEL: process.env.WHISPER_MODEL ?? "onnx-community/whisper-base",
    LLM_PROVIDER: process.env.LLM_PROVIDER ?? "mock",
    LLM_BASE_URL: process.env.LLM_BASE_URL,
    LLM_API_KEY: process.env.LLM_API_KEY ?? "",
    LLM_MODEL: process.env.LLM_MODEL,
    OCR_PROVIDER: process.env.OCR_PROVIDER ?? "mock",
    OCR_BASE_URL: process.env.OCR_BASE_URL,
    OCR_API_KEY: process.env.OCR_API_KEY,
    OCR_MODEL: process.env.OCR_MODEL,
  };
  const groq = e.SPEECH_TO_TEXT_PROVIDER === "groq";
  const stt = {
    provider: e.SPEECH_TO_TEXT_PROVIDER,
    baseUrl: e.SPEECH_TO_TEXT_BASE_URL || (groq ? GROQ_BASE_URL : "https://api.openai.com/v1"),
    // whisper-large-v3-turbo: Groq's fastest Whisper, free tier.
    model: e.SPEECH_TO_TEXT_PROVIDER === "local-whisper" ? e.WHISPER_MODEL : e.SPEECH_TO_TEXT_MODEL || (groq ? "whisper-large-v3-turbo" : "whisper-1"),
  };

  const llmModels = list(e.LLM_MODEL);
  const llm = {
    provider: e.LLM_PROVIDER,
    baseUrl: e.LLM_BASE_URL || (e.LLM_PROVIDER === "openrouter" ? OPENROUTER_BASE_URL : "https://api.openai.com/v1"),
    models: llmModels.length
      ? llmModels
      : e.LLM_PROVIDER === "openrouter"
        ? OPENROUTER_FREE_TEXT_MODELS
        : e.LLM_PROVIDER === "anthropic"
          ? ["claude-opus-5-5"]
          : e.LLM_PROVIDER === "ollama"
            ? ["qwen2.5:7b"]
            : ["gpt-4o-mini"],
  };

  const ocrModels = list(e.OCR_MODEL);
  const ocr = {
    provider: e.OCR_PROVIDER,
    apiKey: e.OCR_API_KEY || e.LLM_API_KEY || "",
    baseUrl: e.OCR_BASE_URL || (e.OCR_PROVIDER === "openrouter" ? OPENROUTER_BASE_URL : "https://api.openai.com/v1"),
    models: ocrModels.length ? ocrModels : e.OCR_PROVIDER === "openrouter" ? OPENROUTER_FREE_VISION_MODELS : ["gpt-4o-mini"],
  };

  return { stt, llm, ocr };
}

/** Headers OpenRouter uses to attribute traffic (optional but recommended). */
export function openRouterHeaders(baseUrl: string): Record<string, string> {
  if (!baseUrl.includes("openrouter.ai")) return {};
  return {
    "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
    "X-Title": process.env.APP_NAME || "LectureLens",
  };
}
