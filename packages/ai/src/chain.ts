import "server-only";
import { z } from "zod";
import {
  OPENROUTER_BASE_URL,
  GROQ_BASE_URL,
  OPENROUTER_FREE_TEXT_MODELS,
  OPENROUTER_FREE_VISION_MODELS,
  openRouterHeaders,
} from "./config";
import {
  extractJson,
  GenerationError,
  repairJson,
  type StructuredModel,
} from "./generation/llm";
import { ExtractiveGenerators } from "./generation/extractive";

export { extractJson } from "./generation/llm";

/* ------------------------------------------------------------------------------------------------
 * In-memory cooldown per provider on 429 rate limit
 * ---------------------------------------------------------------------------------------------- */

const cooldowns = new Map<string, number>();

export function isCoolingDown(provider: string): boolean {
  const until = cooldowns.get(provider.toLowerCase());
  if (!until) return false;
  if (Date.now() >= until) {
    cooldowns.delete(provider.toLowerCase());
    return false;
  }
  return true;
}

export function getCooldownRemaining(provider: string): number {
  const until = cooldowns.get(provider.toLowerCase());
  if (!until) return 0;
  const rem = until - Date.now();
  if (rem <= 0) {
    cooldowns.delete(provider.toLowerCase());
    return 0;
  }
  return rem;
}

export function setCooldown(provider: string, durationMs = 60_000) {
  const validDuration = Math.max(1_000, Math.min(durationMs, 3_600_000));
  cooldowns.set(provider.toLowerCase(), Date.now() + validDuration);
}

export function clearCooldowns() {
  cooldowns.clear();
}

export function getActiveCooldowns(): Record<string, number> {
  const now = Date.now();
  const active: Record<string, number> = {};
  for (const [p, until] of cooldowns.entries()) {
    if (until > now) {
      active[p] = Math.ceil((until - now) / 1000);
    } else {
      cooldowns.delete(p);
    }
  }
  return active;
}

export function parseRetryAfter(res: Response): number {
  const h = res.headers.get("retry-after");
  if (!h) return 60_000;
  const sec = Number(h);
  if (!isNaN(sec) && sec > 0) return sec * 1000;
  const date = Date.parse(h);
  if (!isNaN(date) && date > Date.now()) return Math.min(date - Date.now(), 3_600_000);
  return 60_000;
}

/* ------------------------------------------------------------------------------------------------
 * Provider registry & presets
 * ---------------------------------------------------------------------------------------------- */

const splitList = (val: string | undefined): string[] =>
  (val ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export interface ProviderPreset {
  name: string;
  baseUrl: string;
  defaultTextModels: string[];
  defaultVisionModels: string[];
  defaultSttModels: string[];
  getApiKey: () => string;
}

export function getLegacyKeyFor(provider: string): string {
  const p = provider.toLowerCase();
  const llmProvider = (process.env.LLM_PROVIDER || "").toLowerCase();
  const ocrProvider = (process.env.OCR_PROVIDER || "").toLowerCase();
  const sttProvider = (process.env.SPEECH_TO_TEXT_PROVIDER || "").toLowerCase();

  if (llmProvider === p && process.env.LLM_API_KEY) {
    return process.env.LLM_API_KEY;
  }
  if (ocrProvider === p && process.env.OCR_API_KEY) {
    return process.env.OCR_API_KEY;
  }
  if (sttProvider === p && process.env.SPEECH_TO_TEXT_API_KEY) {
    return process.env.SPEECH_TO_TEXT_API_KEY;
  }
  return "";
}

export function isProviderKeyPresent(provider: string): boolean {
  const p = provider.toLowerCase();
  if (p === "extractive" || p === "local-whisper" || p === "mock" || p === "off" || p === "ollama") {
    return true;
  }
  const preset = PRESETS[p];
  if (!preset) return false;
  return Boolean(preset.getApiKey());
}

export const PRESETS: Record<string, ProviderPreset> = {
  groq: {
    name: "groq",
    baseUrl: GROQ_BASE_URL,
    defaultTextModels: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
    // Qwen 3.8 accepts images: fast, accurate board OCR on the free tier.
    defaultVisionModels: ["qwen/qwen3.8-27b"],
    defaultSttModels: ["whisper-large-v3-turbo", "whisper-large-v3"],
    getApiKey: () => process.env.GROQ_API_KEY || getLegacyKeyFor("groq"),
  },
  gemini: {
    name: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    // gemini-2.x models are no longer available to new keys.
    defaultTextModels: ["gemini-3.8-flash", "gemini-flash-latest"],
    defaultVisionModels: ["gemini-3.8-flash", "gemini-flash-latest"],
    defaultSttModels: [],
    getApiKey: () => process.env.GEMINI_API_KEY || getLegacyKeyFor("gemini"),
  },
  openrouter: {
    name: "openrouter",
    baseUrl: OPENROUTER_BASE_URL,
    defaultTextModels: OPENROUTER_FREE_TEXT_MODELS,
    defaultVisionModels: OPENROUTER_FREE_VISION_MODELS,
    defaultSttModels: [],
    getApiKey: () => process.env.OPENROUTER_API_KEY || getLegacyKeyFor("openrouter"),
  },
  ollama: {
    name: "ollama",
    baseUrl: (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/+$/, "") + "/v1",
    defaultTextModels: ["qwen2.5:7b", "llama3.2:3b"],
    defaultVisionModels: ["llava:7b"],
    defaultSttModels: [],
    getApiKey: () => "ollama",
  },
  "openai-compatible": {
    name: "openai-compatible",
    baseUrl: process.env.OPENAI_COMPATIBLE_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1",
    defaultTextModels: ["gpt-4o-mini"],
    defaultVisionModels: ["gpt-4o-mini"],
    defaultSttModels: ["whisper-1"],
    getApiKey: () => process.env.OPENAI_COMPATIBLE_API_KEY || getLegacyKeyFor("openai-compatible"),
  },
  extractive: {
    name: "extractive",
    baseUrl: "",
    defaultTextModels: ["offline-extractive"],
    defaultVisionModels: [],
    defaultSttModels: [],
    getApiKey: () => "extractive",
  },
  "local-whisper": {
    name: "local-whisper",
    baseUrl: "",
    defaultTextModels: [],
    defaultVisionModels: [],
    defaultSttModels: [process.env.WHISPER_MODEL || "onnx-community/whisper-base"],
    getApiKey: () => "local-whisper",
  },
};

export function getConfiguredTextChain(): string[] {
  if (process.env.AI_TEXT_CHAIN) {
    return process.env.AI_TEXT_CHAIN.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  }
  if (process.env.LLM_PROVIDER && process.env.LLM_PROVIDER !== "mock") {
    return [process.env.LLM_PROVIDER.toLowerCase(), "extractive"];
  }
  return ["groq", "gemini", "openrouter", "extractive"];
}

export function getTextChain(): string[] {
  return getConfiguredTextChain().filter((p) => isProviderKeyPresent(p));
}

export function getConfiguredVisionChain(): string[] {
  if (process.env.AI_VISION_CHAIN) {
    return process.env.AI_VISION_CHAIN.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  }
  if (process.env.OCR_PROVIDER && process.env.OCR_PROVIDER !== "mock") {
    return [process.env.OCR_PROVIDER.toLowerCase()];
  }
  return ["groq", "openrouter", "gemini"];
}

export function getVisionChain(): string[] {
  return getConfiguredVisionChain().filter((p) => {
    if (p === "mock" || p === "off") return true;
    if (getProviderVisionModels(p).length === 0) return false;
    return isProviderKeyPresent(p);
  });
}

export function getConfiguredSttChain(): string[] {
  if (process.env.AI_STT_CHAIN) {
    return process.env.AI_STT_CHAIN.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  }
  if (process.env.SPEECH_TO_TEXT_PROVIDER && process.env.SPEECH_TO_TEXT_PROVIDER !== "mock") {
    return [process.env.SPEECH_TO_TEXT_PROVIDER.toLowerCase(), "local-whisper"];
  }
  return ["groq", "local-whisper"];
}

export function getSttChain(): string[] {
  return getConfiguredSttChain().filter((p) => isProviderKeyPresent(p));
}

export function getProviderTextModels(provider: string): string[] {
  const p = provider.toLowerCase();
  if (p === "groq") return splitList(process.env.GROQ_TEXT_MODELS).length ? splitList(process.env.GROQ_TEXT_MODELS) : PRESETS.groq.defaultTextModels;
  if (p === "gemini") return splitList(process.env.GEMINI_TEXT_MODELS).length ? splitList(process.env.GEMINI_TEXT_MODELS) : PRESETS.gemini.defaultTextModels;
  if (p === "openrouter") return splitList(process.env.OPENROUTER_TEXT_MODELS).length ? splitList(process.env.OPENROUTER_TEXT_MODELS) : PRESETS.openrouter.defaultTextModels;
  if (p === "ollama") return splitList(process.env.OLLAMA_TEXT_MODELS).length ? splitList(process.env.OLLAMA_TEXT_MODELS) : PRESETS.ollama.defaultTextModels;
  if (p === "openai-compatible") {
    const custom = splitList(process.env.OPENAI_COMPATIBLE_TEXT_MODELS);
    if (custom.length) return custom;
    const legacy = splitList(process.env.LLM_MODEL);
    if (legacy.length) return legacy;
    return PRESETS["openai-compatible"].defaultTextModels;
  }
  if (p === "extractive") return ["offline-extractive"];
  return [];
}

export function getProviderVisionModels(provider: string): string[] {
  const p = provider.toLowerCase();
  if (p === "gemini") return splitList(process.env.GEMINI_VISION_MODELS).length ? splitList(process.env.GEMINI_VISION_MODELS) : PRESETS.gemini.defaultVisionModels;
  if (p === "openrouter") return splitList(process.env.OPENROUTER_VISION_MODELS).length ? splitList(process.env.OPENROUTER_VISION_MODELS) : PRESETS.openrouter.defaultVisionModels;
  if (p === "groq") return splitList(process.env.GROQ_VISION_MODELS).length ? splitList(process.env.GROQ_VISION_MODELS) : PRESETS.groq.defaultVisionModels;
  if (p === "ollama") return splitList(process.env.OLLAMA_VISION_MODELS).length ? splitList(process.env.OLLAMA_VISION_MODELS) : PRESETS.ollama.defaultVisionModels;
  if (p === "openai-compatible") {
    const custom = splitList(process.env.OPENAI_COMPATIBLE_VISION_MODELS);
    if (custom.length) return custom;
    const legacy = splitList(process.env.OCR_MODEL);
    if (legacy.length) return legacy;
    return PRESETS["openai-compatible"].defaultVisionModels;
  }
  return [];
}

export function getProviderSttModels(provider: string): string[] {
  const p = provider.toLowerCase();
  if (p === "groq") return splitList(process.env.GROQ_STT_MODELS).length ? splitList(process.env.GROQ_STT_MODELS) : PRESETS.groq.defaultSttModels;
  if (p === "openai-compatible") {
    const legacy = splitList(process.env.SPEECH_TO_TEXT_MODEL);
    if (legacy.length) return legacy;
    return PRESETS["openai-compatible"].defaultSttModels;
  }
  if (p === "local-whisper") return [process.env.WHISPER_MODEL || "onnx-community/whisper-base"];
  return [];
}

/* ------------------------------------------------------------------------------------------------
 * Chained Structured Text Model
 * ---------------------------------------------------------------------------------------------- */

type ChatMessage = { role: "system" | "user" | "assistant"; content: string | unknown[] };

export class ChainedStructuredModel implements StructuredModel {
  readonly provider = "chain";
  readonly model = "chain";

  constructor(private customChain?: string[]) {}

  async generate<T>(opts: {
    system: string;
    prompt: string;
    schema: z.ZodType<T>;
    maxTokens?: number;
  }): Promise<{
    data: T;
    inputTokens?: number;
    outputTokens?: number;
    model: string;
    provider: string;
  }> {
    const chain = this.customChain ?? getTextChain();
    const schemaJson = JSON.stringify(z.toJSONSchema(opts.schema));
    const allErrors: string[] = [];

    for (const providerName of chain) {
      if (providerName === "extractive" || providerName === "mock") {
        continue;
      }

      if (isCoolingDown(providerName)) {
        allErrors.push(`${providerName}: cooling down (${Math.round(getCooldownRemaining(providerName) / 1000)}s left)`);
        continue;
      }

      const preset = PRESETS[providerName];
      if (!preset) continue;

      const apiKey = preset.getApiKey();
      if (!apiKey && providerName !== "ollama") {
        continue;
      }

      const models = getProviderTextModels(providerName);
      if (!models.length) continue;

      let providerFailed429 = false;

      for (const model of models) {
        const messages: ChatMessage[] = [
          {
            role: "system",
            content: `${opts.system}\n\nRespond with a single JSON object (no prose, no code fences) matching this JSON schema:\n${schemaJson}`,
          },
          { role: "user", content: opts.prompt },
        ];

        for (let attempt = 0; attempt < 2; attempt++) {
          let res: Response;
          try {
            res = await fetch(`${preset.baseUrl.replace(/\/$/, "")}/chat/completions`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                ...openRouterHeaders(preset.baseUrl),
              },
              body: JSON.stringify({
                model,
                max_tokens: opts.maxTokens ?? 12000,
                temperature: 0.2,
                response_format: { type: "json_object" },
                messages,
              }),
              signal: AbortSignal.timeout(60_000),
            });
          } catch (fetchErr) {
            allErrors.push(`${providerName}/${model}: network error ${(fetchErr as Error).message}`);
            break; // next model
          }

          if (res.status === 429) {
            const cooldownMs = parseRetryAfter(res);
            setCooldown(providerName, cooldownMs);
            allErrors.push(`${providerName}/${model}: 429 rate limit (cooling down for ${Math.round(cooldownMs / 1000)}s)`);
            providerFailed429 = true;
            break;
          }

          if (!res.ok) {
            const body = (await res.text().catch(() => "")).slice(0, 200);
            allErrors.push(`${providerName}/${model}: HTTP ${res.status} ${body}`);
            break; // next model
          }

          const json = (await res.json().catch(() => null)) as {
            model?: string;
            error?: { message?: string };
            choices?: { message?: { content?: string | null }; finish_reason?: string }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          } | null;

          if (!json || json.error) {
            allErrors.push(`${providerName}/${model}: ${json?.error?.message ?? "malformed reply"}`);
            break; // next model
          }

          const content = json.choices?.[0]?.message?.content ?? "";
          if (!content.trim()) {
            allErrors.push(`${providerName}/${model}: empty reply`);
            break; // next model
          }

          let parsed: unknown;
          try {
            parsed = extractJson(content);
          } catch {
            if (json.choices?.[0]?.finish_reason === "length") {
              allErrors.push(`${providerName}/${model}: response truncated`);
              break;
            }
            messages.push(
              { role: "assistant", content: content.slice(0, 4000) },
              { role: "user", content: "That was not valid JSON. Reply with only the single JSON object." }
            );
            continue;
          }

          const result = opts.schema.safeParse(repairJson(parsed));
          if (result.success) {
            return {
              data: result.data,
              inputTokens: json.usage?.prompt_tokens,
              outputTokens: json.usage?.completion_tokens,
              model: json.model ?? model,
              provider: providerName,
            };
          }

          const issues = result.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
          allErrors.push(`${providerName}/${model}: format mismatch (${issues})`);
          messages.push(
            { role: "assistant", content: content.slice(0, 4000) },
            { role: "user", content: `The JSON did not match schema: ${issues}. Fix and reply with valid JSON only.` }
          );
        }

        if (providerFailed429) break;
      }
    }

    throw new GenerationError(`All providers in text chain failed: ${allErrors.slice(-4).join(" | ")}`, true);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Provider Connectivity Testing (Admin Settings Check)
 * ---------------------------------------------------------------------------------------------- */

export interface ProviderCheckResult {
  name: string;
  provider: string;
  capability?: "text" | "vision" | "stt";
  keyPresent?: boolean;
  activeOrder?: number | null;
  cooldownActive?: boolean;
  cooldownSeconds?: number;
  ok: boolean;
  mock: boolean;
  detail: string;
  latencyMs?: number;
}

export async function testProvider(
  capability: "text" | "vision" | "stt",
  providerName: string,
): Promise<ProviderCheckResult> {
  const p = providerName.toLowerCase();
  const keyPresent = isProviderKeyPresent(p);
  const cooldownActive = isCoolingDown(p);
  const cooldownSeconds = cooldownActive ? Math.ceil(getCooldownRemaining(p) / 1000) : 0;
  const activeChain = capability === "text" ? getTextChain() : capability === "vision" ? getVisionChain() : getSttChain();
  const orderIdx = activeChain.indexOf(p);
  const activeOrder = orderIdx !== -1 ? orderIdx + 1 : null;

  const runCheck = async (): Promise<ProviderCheckResult> => {

  if (capability === "text") {
    if (p === "extractive") {
      const start = Date.now();
      const g = new ExtractiveGenerators();
      const r = await g.answer(
        {
          lectureId: "t",
          title: "Test",
          topic: null,
          courseCode: "T",
          courseTitle: "Test",
          unit: null,
          language: "en",
          durationMs: 60_000,
          objectives: [],
          segments: [{ id: "s", startMs: 0, endMs: 1000, text: "A heap is a complete binary tree.", tags: [], source: "test" }],
          slides: [],
          boardPages: [],
          bookmarks: [],
        },
        "What is a heap?",
      );
      return {
        name: "Text: Extractive (offline)",
        provider: "extractive",
        ok: r.output.answered,
        mock: true,
        detail: "Offline deterministic generator working.",
        latencyMs: Date.now() - start,
      };
    }

    if (isCoolingDown(p)) {
      return {
        name: `Text: ${p}`,
        provider: p,
        ok: false,
        mock: false,
        detail: `Cooling down (${Math.round(getCooldownRemaining(p) / 1000)}s remaining after rate limit).`,
      };
    }

    const preset = PRESETS[p];
    if (!preset) {
      return { name: `Text: ${p}`, provider: p, ok: false, mock: false, detail: `Unknown provider preset "${p}".` };
    }

    const apiKey = preset.getApiKey();
    if (!apiKey && p !== "ollama") {
      return { name: `Text: ${p}`, provider: p, ok: false, mock: false, detail: `API key not configured.` };
    }

    const models = getProviderTextModels(p);
    const model = models[0] || "default";
    const start = Date.now();

    try {
      const res = await fetch(`${preset.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...openRouterHeaders(preset.baseUrl),
        },
        body: JSON.stringify({
          model,
          max_tokens: 50,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Reply with JSON: {\"ok\": true}" },
            { role: "user", content: "ping" },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (res.status === 429) {
        const ms = parseRetryAfter(res);
        setCooldown(p, ms);
        return {
          name: `Text: ${p} · ${model}`,
          provider: p,
          ok: false,
          mock: false,
          detail: `Rate limited (429). Cooldown initiated for ${Math.round(ms / 1000)}s.`,
          latencyMs: Date.now() - start,
        };
      }

      if (!res.ok) {
        return {
          name: `Text: ${p} · ${model}`,
          provider: p,
          ok: false,
          mock: false,
          detail: `HTTP ${res.status}: ${await res.text().catch(() => "")}`,
          latencyMs: Date.now() - start,
        };
      }

      return {
        name: `Text: ${p} · ${model}`,
        provider: p,
        ok: true,
        mock: false,
        detail: `Connected — chat completion successful.`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        name: `Text: ${p} · ${model}`,
        provider: p,
        ok: false,
        mock: false,
        detail: (err as Error).message,
        latencyMs: Date.now() - start,
      };
    }
  }

  if (capability === "vision") {
    if (p === "mock" || p === "off") {
      return {
        name: "Vision: Mock / Off",
        provider: "mock",
        ok: true,
        mock: true,
        detail: "Handwriting OCR is off (faculty describe handwritten pages).",
      };
    }

    if (isCoolingDown(p)) {
      return {
        name: `Vision: ${p}`,
        provider: p,
        ok: false,
        mock: false,
        detail: `Cooling down (${Math.round(getCooldownRemaining(p) / 1000)}s remaining after rate limit).`,
      };
    }

    const preset = PRESETS[p];
    if (!preset) {
      return { name: `Vision: ${p}`, provider: p, ok: false, mock: false, detail: `Unknown provider preset "${p}".` };
    }

    const apiKey = preset.getApiKey();
    if (!apiKey && p !== "ollama") {
      return { name: `Vision: ${p}`, provider: p, ok: false, mock: false, detail: `API key not configured.` };
    }

    const models = getProviderVisionModels(p);
    const model = models[0] || "default";
    const start = Date.now();

    try {
      const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
      const res = await fetch(`${preset.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...openRouterHeaders(preset.baseUrl),
        },
        body: JSON.stringify({
          model,
          max_tokens: 50,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Reply with JSON: {\"ok\": true}" },
            {
              role: "user",
              content: [
                { type: "text", text: "Check connectivity" },
                { type: "image_url", image_url: { url: tinyPng } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (res.status === 429) {
        const ms = parseRetryAfter(res);
        setCooldown(p, ms);
        return {
          name: `Vision: ${p} · ${model}`,
          provider: p,
          ok: false,
          mock: false,
          detail: `Rate limited (429). Cooldown initiated for ${Math.round(ms / 1000)}s.`,
          latencyMs: Date.now() - start,
        };
      }

      if (!res.ok) {
        return {
          name: `Vision: ${p} · ${model}`,
          provider: p,
          ok: false,
          mock: false,
          detail: `HTTP ${res.status}: ${await res.text().catch(() => "")}`,
          latencyMs: Date.now() - start,
        };
      }

      return {
        name: `Vision: ${p} · ${model}`,
        provider: p,
        ok: true,
        mock: false,
        detail: `Connected — vision model accepts image inputs.`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        name: `Vision: ${p} · ${model}`,
        provider: p,
        ok: false,
        mock: false,
        detail: (err as Error).message,
        latencyMs: Date.now() - start,
      };
    }
  }

  if (capability === "stt") {
    if (p === "mock") {
      return {
        name: "STT: Mock",
        provider: "mock",
        ok: true,
        mock: true,
        detail: "Mock speech-to-text active (transcripts are placeholders).",
      };
    }

    if (p === "local-whisper") {
      const model = process.env.WHISPER_MODEL ?? "onnx-community/whisper-base";
      return {
        name: `STT: local-whisper · ${model}`,
        provider: "local-whisper",
        ok: true,
        mock: false,
        detail: "Runs inside worker on CPU (no API key required). Model downloads on first use.",
      };
    }

    if (isCoolingDown(p)) {
      return {
        name: `STT: ${p}`,
        provider: p,
        ok: false,
        mock: false,
        detail: `Cooling down (${Math.round(getCooldownRemaining(p) / 1000)}s remaining after rate limit).`,
      };
    }

    const preset = PRESETS[p];
    const apiKey = preset?.getApiKey() || process.env.SPEECH_TO_TEXT_API_KEY || "";
    if (!apiKey) {
      return { name: `STT: ${p}`, provider: p, ok: false, mock: false, detail: `API key not configured.` };
    }

    const baseUrl = preset?.baseUrl || GROQ_BASE_URL;
    const models = getProviderSttModels(p);
    const model = models[0] || "whisper-large-v3-turbo";
    const start = Date.now();

    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        return {
          name: `STT: ${p} · ${model}`,
          provider: p,
          ok: false,
          mock: false,
          detail: `Endpoint returned ${res.status}. Check API credentials.`,
          latencyMs: Date.now() - start,
        };
      }

      return {
        name: `STT: ${p} · ${model}`,
        provider: p,
        ok: true,
        mock: false,
        detail: `Credentials accepted by STT endpoint.`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        name: `STT: ${p} · ${model}`,
        provider: p,
        ok: false,
        mock: false,
        detail: (err as Error).message,
        latencyMs: Date.now() - start,
      };
    }
  }

    return { name: `${capability}: ${p}`, provider: p, ok: false, mock: false, detail: "Unsupported check" };
  };

  const res = await runCheck();
  return {
    ...res,
    capability,
    keyPresent,
    activeOrder,
    cooldownActive,
    cooldownSeconds,
  };
}

export interface ProviderStatusInfo {
  provider: string;
  name: string;
  keyPresent: boolean;
  activeOrder: {
    text: number | null;
    vision: number | null;
    stt: number | null;
  };
  isCoolingDown: boolean;
  cooldownRemaining: number;
}

export function getProviderStatuses(): ProviderStatusInfo[] {
  const configuredText = getConfiguredTextChain();
  const configuredVision = getConfiguredVisionChain();
  const configuredStt = getConfiguredSttChain();
  const activeText = getTextChain();
  const activeVision = getVisionChain();
  const activeStt = getSttChain();

  const all = Array.from(new Set([...configuredText, ...configuredVision, ...configuredStt, "groq", "gemini", "openrouter"]));

  return all.map((p) => {
    const textIdx = activeText.indexOf(p);
    const visionIdx = activeVision.indexOf(p);
    const sttIdx = activeStt.indexOf(p);

    return {
      provider: p,
      name: p,
      keyPresent: isProviderKeyPresent(p),
      activeOrder: {
        text: textIdx !== -1 ? textIdx + 1 : null,
        vision: visionIdx !== -1 ? visionIdx + 1 : null,
        stt: sttIdx !== -1 ? sttIdx + 1 : null,
      },
      isCoolingDown: isCoolingDown(p),
      cooldownRemaining: isCoolingDown(p) ? Math.round(getCooldownRemaining(p) / 1000) : 0,
    };
  });
}
