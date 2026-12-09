import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { aiConfig, openRouterHeaders } from "../config";
import { ChainedStructuredModel } from "../chain";

import { notesPrompt, notesSummaryPrompt, notesTopicsPrompt, PROMPT_VERSIONS, qaPrompt, quizPrompt, studyAidsPrompt, SYSTEM_GROUNDED } from "./prompts";
import {
  notesOutputSchema,
  notesSummaryPartsSchema,
  notesTopicPartsSchema,
  qaOutputSchema,
  quizOutputSchema,
  studyAidsOutputSchema,
  type StudyAidsGenerator,
  type GenerationMeta,
  type LectureNotesGenerator,
  type LectureQa,
  type LectureSources,
  type QuizGenerator,
} from "./types";

/** A model that returns JSON validated against a Zod schema. */
export interface StructuredModel {
  readonly provider: string;
  readonly model: string;
  /** Local/small models do better with several short requests than one long one. */
  readonly prefersSmallRequests?: boolean;
  generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<{ data: T; inputTokens?: number; outputTokens?: number; /** Model that actually answered (after fallbacks). */ model?: string; provider?: string }>;
}

export class GenerationError extends Error {
  constructor(message: string, public readonly retryable: boolean) {
    super(message);
  }
}

/** Claude via the official Anthropic SDK, with structured outputs and server-side refusal fallbacks. */
export class AnthropicModel implements StructuredModel {
  readonly provider = "anthropic";
  private client: Anthropic;
  constructor(apiKey: string, readonly model: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }
  async generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }) {
    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: opts.maxTokens ?? 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: opts.system,
        messages: [{ role: "user", content: opts.prompt }],
        output_config: { format: betaZodOutputFormat(opts.schema), effort: "medium" },
      });
      if (response.stop_reason === "refusal") throw new GenerationError("The model declined to generate this content.", false);
      if (response.stop_reason === "max_tokens") throw new GenerationError("The output was too long and got cut off.", true);
      if (!response.parsed_output) throw new GenerationError("The model returned output that didn't match the expected format.", true);
      return { data: response.parsed_output as T, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
    } catch (err) {
      if (err instanceof GenerationError) throw err;
      if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
        throw new GenerationError(`Language model temporarily unavailable: ${err.message}`, true);
      }
      if (err instanceof Anthropic.APIError) throw new GenerationError(`Language model error ${err.status}: ${err.message}`, (err.status ?? 0) >= 500);
      throw err;
    }
  }
}

/**
 * Pull a JSON object out of a model reply. Free models often wrap JSON in ```json fences or add a
 * sentence before it, and some ignore `response_format`.
 */
export function extractJson(content: string): unknown {
  const text = content
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .replace(/<think>[\s\S]*?(?=\{|\[|```)/gi, "")
    .replace(/<thought>[\s\S]*?(?=\{|\[|```)/gi, "")
    .replace(/<reasoning>[\s\S]*?(?=\{|\[|```)/gi, "")
    .replace(/^(?:thinking(?:\s+process)?|thought|reasoning):[\s\S]*?(?=\{|\[|```)/im, "")
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      /* fall through */
    }
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
  throw new SyntaxError("No JSON object in the reply");
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string | unknown[] };

/**
 * Any OpenAI-compatible chat-completions endpoint (OpenRouter, Groq, OpenAI, Together, …), validated
 * with Zod. `models` is tried in order: a rate-limited, unavailable or badly-formatted model falls
 * through to the next, which is what makes free tiers usable in practice.
 */
export class OpenAICompatibleModel implements StructuredModel {
  readonly model: string;
  constructor(
    private apiKey: string,
    private models: string[],
    private baseUrl: string,
    readonly provider = "openai-compatible",
  ) {
    this.model = models[0];
  }

  /** One chat call. Returns the reply text or throws a GenerationError. */
  async chat(model: string, messages: ChatMessage[], opts: { maxTokens?: number; json?: boolean; timeoutMs?: number }) {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json", ...openRouterHeaders(this.baseUrl) },
        body: JSON.stringify({
          model,
          max_tokens: opts.maxTokens ?? 12000,
          temperature: 0.2,
          ...(opts.json ? { response_format: { type: "json_object" } } : {}),
          messages,
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 240_000),
      });
    } catch (err) {
      const isTimeout = (err as Error).name === "TimeoutError" || (err as Error).name === "AbortError";
      if (isTimeout) {
        throw new GenerationError(`Provider ${this.provider} (${model}) timed out after ${(opts.timeoutMs ?? 240_000) / 1000}s`, true);
      }
      throw new GenerationError(`Can't reach ${model} (${this.provider}): ${(err as Error).message}`, true);
    }
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      const retryAfter = res.headers.get("retry-after");
      if (res.status === 429) {
        const waitHint = retryAfter ? ` (Retry-After: ${retryAfter}s)` : "";
        throw new GenerationError(`Provider ${this.provider} (${model}) rate limited (HTTP 429)${waitHint}: ${body}`, true);
      }
      if (res.status === 401 || res.status === 403) {
        throw new GenerationError(`Provider ${this.provider} (${model}) authentication failed (HTTP ${res.status}). Check API key.`, false);
      }
      throw new GenerationError(`Provider ${this.provider} (${model}) error ${res.status}: ${body}`, res.status >= 500 || res.status === 408 || res.status === 404 || res.status === 400);
    }
    const json = (await res.json()) as {
      model?: string;
      error?: { message?: string; code?: number };
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    // OpenRouter reports upstream failures inside a 200 response.
    if (json.error) throw new GenerationError(`${model}: ${json.error.message ?? "provider error"}`, true);
    const content = json.choices?.[0]?.message?.content ?? "";
    if (!content.trim()) throw new GenerationError(`${model} returned an empty reply.`, true);
    return { content, finish: json.choices?.[0]?.finish_reason, usedModel: json.model ?? model, inputTokens: json.usage?.prompt_tokens, outputTokens: json.usage?.completion_tokens };
  }

  async generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }) {
    const schemaJson = JSON.stringify(z.toJSONSchema(opts.schema));
    const errors: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    for (const model of this.models) {
      const messages: ChatMessage[] = [
        { role: "system", content: `${opts.system}\n\nRespond with a single JSON object (no prose, no code fences) matching this JSON schema:\n${schemaJson}` },
        { role: "user", content: opts.prompt },
      ];
      // Up to two tries per model: the second feeds the validation error back.
      for (let attempt = 0; attempt < 2; attempt++) {
        let r: Awaited<ReturnType<OpenAICompatibleModel["chat"]>>;
        try {
          r = await this.chat(model, messages, { maxTokens: opts.maxTokens, json: true });
        } catch (err) {
          errors.push((err as Error).message);
          if (err instanceof GenerationError && !err.retryable) throw err;
          break; // next model
        }
        inputTokens += r.inputTokens ?? 0;
        outputTokens += r.outputTokens ?? 0;
        let parsed: unknown;
        try {
          parsed = extractJson(r.content);
        } catch {
          const why = r.finish === "length" ? "the reply was cut off" : "the reply was not valid JSON";
          errors.push(`${model}: ${why}`);
          if (r.finish === "length") break;
          messages.push({ role: "assistant", content: r.content.slice(0, 6000) }, { role: "user", content: "That was not valid JSON. Reply again with only the JSON object." });
          continue;
        }
        const result = opts.schema.safeParse(repairJson(parsed));
        if (result.success) return { data: result.data, inputTokens, outputTokens, model: r.usedModel };
        const issues = result.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        errors.push(`${model}: format mismatch (${issues})`);
        messages.push({ role: "assistant", content: r.content.slice(0, 8000) }, { role: "user", content: `The JSON did not match the schema: ${issues}. Fix these problems and reply with the corrected JSON only.` });
      }
    }
    throw new GenerationError(`No model produced usable output. ${errors.slice(-4).join(" | ")}`.slice(0, 900), true);
  }
}

/**
 * Fix harmless formatting slips small models make (schema range constraints aren't enforced by
 * Ollama's grammar): confidence given as a percentage, null arrays, numbers sent as strings.
 */
export function repairJson(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => repairJson(v));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, repairJson(v, k)]));
  }
  if (key === "confidence") {
    const n = typeof value === "string" ? Number.parseFloat(value) : (value as number);
    if (typeof n === "number" && Number.isFinite(n)) return Math.max(0, Math.min(1, n > 1 ? n / 100 : n));
    return 0.5;
  }
  if ((key === "startMs" || key === "endMs" || key === "number") && typeof value === "string") {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : null;
  }
  if ((key === "sources" || key === "options" || key === "acceptedAnswers") && value == null) return [];
  return value;
}

/**
 * Local models via Ollama's native chat API with structured outputs (`format` = JSON schema),
 * which constrains decoding to the schema – far more reliable than prompt-only JSON on small models.
 * One retry feeds the validation error back to the model.
 */
export class OllamaModel implements StructuredModel {
  readonly provider = "ollama";
  readonly prefersSmallRequests = true;
  constructor(readonly model: string, private baseUrl: string, private numCtx: number) {}

  async generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }) {
    const base = this.baseUrl.replace(/\/(v1|api)\/?$/, "").replace(/\/$/, "");
    const format = z.toJSONSchema(opts.schema, { target: "draft-7" });
    const messages = [
      { role: "system", content: `${opts.system}\n\nRespond only with JSON that matches the provided schema.` },
      { role: "user", content: opts.prompt },
    ];
    let inputTokens = 0;
    let outputTokens = 0;
    let lastError = "";
    const maxOut = opts.maxTokens ?? 6000;
    // Size the context window to the lecture, not to each request. Every call for the same lecture
    // then uses the same window, so Ollama neither reloads the model (≈15 s each time) nor discards
    // its cache of the shared lecture text, which only has to be read once per lecture.
    // (The JSON schema is applied as a grammar and doesn't take up context.)
    const estIn = Math.ceil((opts.system.length + opts.prompt.length) / 3.2);
    const need = estIn + Math.max(maxOut, OLLAMA_OUTPUT_RESERVE) + 512;
    const numCtx = [this.numCtx, 8192, 16384, 32768, 65536].find((n) => n >= this.numCtx && n >= need) ?? 65536;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${base}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: this.model,
            messages,
            format,
            stream: false,
            // Stay loaded between the steps of a job (and between lectures) instead of the 5-minute default.
            keep_alive: "30m",
            options: { temperature: 0.2, num_ctx: numCtx, num_predict: maxOut },
          }),
          // Local generation of full notes can take several minutes on modest hardware.
          signal: AbortSignal.timeout(15 * 60_000),
        });
      } catch (err) {
        throw new GenerationError(`Can't reach Ollama at ${base}: ${(err as Error).message}. Is it running (ollama serve)?`, true);
      }
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        if (res.status === 404) throw new GenerationError(`Ollama model "${this.model}" isn't installed. Run: ollama pull ${this.model}`, false);
        throw new GenerationError(`Ollama error ${res.status}: ${body}`, res.status >= 500);
      }
      const json = (await res.json()) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number; done_reason?: string };
      inputTokens += json.prompt_eval_count ?? 0;
      outputTokens += json.eval_count ?? 0;
      const content = json.message?.content ?? "";
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        lastError = json.done_reason === "length" ? "The output was cut off (increase OLLAMA_NUM_CTX or shorten the lecture)." : "Invalid JSON.";
        messages.push({ role: "assistant", content: content.slice(0, 4000) }, { role: "user", content: `That was not valid JSON (${lastError}). Reply again with only valid JSON matching the schema.` });
        continue;
      }
      const result = opts.schema.safeParse(repairJson(parsed));
      if (result.success) return { data: result.data, inputTokens, outputTokens };
      lastError = result.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      messages.push({ role: "assistant", content: content.slice(0, 8000) }, { role: "user", content: `The JSON did not match the schema: ${lastError}. Fix these problems and reply with the corrected JSON only.` });
    }
    throw new GenerationError(`The local model's output didn't match the expected format (${lastError}).`, true);
  }
}

/** Largest output budget any request uses on a local model; reserved in every context window. */
const OLLAMA_OUTPUT_RESERVE = 4800;

/** Notes, quiz and Q&A backed by a language model. */
export class LlmGenerators implements LectureNotesGenerator, QuizGenerator, LectureQa, StudyAidsGenerator {
  readonly parallel: boolean;
  constructor(private llm: StructuredModel) {
    this.parallel = !llm.prefersSmallRequests;
  }
  private meta(version: string, r: { inputTokens?: number; outputTokens?: number; model?: string; provider?: string }): GenerationMeta {
    return { provider: r.provider ?? this.llm.provider, model: r.model ?? this.llm.model, promptVersion: version, isMock: false, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
  }
  private mapReduceSources(src: LectureSources): LectureSources {
    const CHUNK_SIZE = 20;
    const condensedSegments: typeof src.segments = [];
    for (let i = 0; i < src.segments.length; i += CHUNK_SIZE) {
      const chunk = src.segments.slice(i, i + CHUNK_SIZE);
      const startMs = chunk[0].startMs;
      const endMs = chunk[chunk.length - 1].endMs;
      const tags = Array.from(new Set(chunk.flatMap((s) => s.tags)));
      const text = chunk
        .map((s) => s.text.trim())
        .filter(Boolean)
        .join(' ');
      condensedSegments.push({
        id: chunk[0].id,
        startMs,
        endMs,
        text,
        tags,
        source: 'map-reduce',
      });
    }
    return { ...src, segments: condensedSegments };
  }

  async generateNotes(src: LectureSources) {
    const isLong = src.durationMs >= 45 * 60_000 || src.segments.length > 40;
    const effectiveSrc = isLong ? this.mapReduceSources(src) : src;
    if (!this.llm.prefersSmallRequests) {
      const r = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesPrompt(effectiveSrc), schema: notesOutputSchema });
      return { output: r.data, meta: this.meta(isLong ? `${PROMPT_VERSIONS.notes}-mapreduce` : PROMPT_VERSIONS.notes, r) };
    }
    // Small/local models: two shorter requests are faster (fit in GPU memory) and more reliable.
    const a = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesSummaryPrompt(effectiveSrc), schema: notesSummaryPartsSchema, maxTokens: 1800 });
    const b = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesTopicsPrompt(effectiveSrc), schema: notesTopicPartsSchema, maxTokens: 4800 });
    const quick = a.data.sections.filter((s) => s.part === "quick_revision");
    const questions = a.data.sections.filter((s) => s.part === "revision_questions");
    const structured = b.data.sections.filter((s) => s.part === "structured");
    const detailed = b.data.sections.filter((s) => s.part === "detailed");
    const output = {
      recap: a.data.recap,
      sections: [
        ...(quick.length ? quick : a.data.sections.slice(0, 1).map((s) => ({ ...s, part: "quick_revision" as const }))),
        ...structured,
        ...detailed,
        ...(questions.length ? questions : a.data.sections.slice(1).map((s) => ({ ...s, part: "revision_questions" as const }))),
      ],
    };
    return {
      output,
      meta: { ...this.meta(`${PROMPT_VERSIONS.notes}-split`, {}), inputTokens: (a.inputTokens ?? 0) + (b.inputTokens ?? 0), outputTokens: (a.outputTokens ?? 0) + (b.outputTokens ?? 0) },
    };
  }
  async generateQuiz(src: LectureSources, opts: { count: number; avoid?: string[] }) {
    const r = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: quizPrompt(src, opts.count, opts.avoid), schema: quizOutputSchema, maxTokens: this.llm.prefersSmallRequests ? 3000 : undefined });
    return { output: r.data, meta: this.meta(PROMPT_VERSIONS.quiz, r) };
  }
  async generateStudyAids(src: LectureSources) {
    const r = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: studyAidsPrompt(src, this.llm.prefersSmallRequests), schema: studyAidsOutputSchema, maxTokens: this.llm.prefersSmallRequests ? 2000 : undefined });
    return { output: r.data, meta: this.meta(PROMPT_VERSIONS.aids, r) };
  }
  async answer(src: LectureSources, question: string) {
    const r = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: qaPrompt(src, question), schema: qaOutputSchema, maxTokens: this.llm.prefersSmallRequests ? 700 : 2000 });
    return { output: r.data, meta: this.meta(PROMPT_VERSIONS.qa, r) };
  }
}

export function configuredModel(): StructuredModel | null {
  const provider = process.env.LLM_PROVIDER;
  // An explicit "mock" always means the offline generator, even when provider keys or a chain are configured.
  if (provider === "mock") return null;
  const apiKey = process.env.LLM_API_KEY || "";
  const { llm } = aiConfig();
  if (provider === "anthropic") return new AnthropicModel(apiKey, llm.models[0]);
  if (provider === "openai-compatible" || provider === "openrouter") return new OpenAICompatibleModel(apiKey, llm.models, llm.baseUrl, provider);
  if (provider === "ollama") return new OllamaModel(llm.models[0], (process.env.OLLAMA_BASE_URL || "http://localhost:11434"), Number(process.env.OLLAMA_NUM_CTX || 8192));
  const hasKeys = Boolean(
    process.env.AI_TEXT_CHAIN ||
    process.env.GROQ_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENAI_COMPATIBLE_API_KEY ||
    process.env.LLM_API_KEY
  );
  if (hasKeys) {
    return new ChainedStructuredModel();
  }
  return null;
}


