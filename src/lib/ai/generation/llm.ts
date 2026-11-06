import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { env } from "@/lib/env";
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
  generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<{ data: T; inputTokens?: number; outputTokens?: number }>;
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

/** Any OpenAI-compatible chat-completions endpoint in JSON mode, validated with Zod. */
export class OpenAICompatibleModel implements StructuredModel {
  readonly provider = "openai-compatible";
  constructor(private apiKey: string, readonly model: string, private baseUrl: string) {}
  async generate<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }) {
    const schemaJson = JSON.stringify(z.toJSONSchema(opts.schema));
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        max_tokens: opts.maxTokens ?? 16000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${opts.system}\n\nRespond with a single JSON object matching this JSON schema:\n${schemaJson}` },
          { role: "user", content: opts.prompt },
        ],
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new GenerationError(`Language model error ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status >= 500 || res.status === 429);
    const json = (await res.json()) as { choices: { message: { content: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    let parsed: unknown;
    try {
      parsed = JSON.parse(json.choices[0]?.message.content ?? "");
    } catch {
      throw new GenerationError("The model returned invalid JSON.", true);
    }
    const result = opts.schema.safeParse(parsed);
    if (!result.success) throw new GenerationError("The model returned output that didn't match the expected format.", true);
    return { data: result.data, inputTokens: json.usage?.prompt_tokens, outputTokens: json.usage?.completion_tokens };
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
  private meta(version: string, r: { inputTokens?: number; outputTokens?: number }): GenerationMeta {
    return { provider: this.llm.provider, model: this.llm.model, promptVersion: version, isMock: false, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
  }
  async generateNotes(src: LectureSources) {
    if (!this.llm.prefersSmallRequests) {
      const r = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesPrompt(src), schema: notesOutputSchema });
      return { output: r.data, meta: this.meta(PROMPT_VERSIONS.notes, r) };
    }
    // Small/local models: two shorter requests are faster (fit in GPU memory) and more reliable.
    const a = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesSummaryPrompt(src), schema: notesSummaryPartsSchema, maxTokens: 1800 });
    const b = await this.llm.generate({ system: SYSTEM_GROUNDED, prompt: notesTopicsPrompt(src), schema: notesTopicPartsSchema, maxTokens: 4800 });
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
  const e = env();
  if (e.LLM_PROVIDER === "anthropic") return new AnthropicModel(e.LLM_API_KEY!, e.LLM_MODEL || "claude-opus-5-5");
  if (e.LLM_PROVIDER === "openai-compatible") return new OpenAICompatibleModel(e.LLM_API_KEY!, e.LLM_MODEL || "gpt-4o-mini", e.LLM_BASE_URL);
  if (e.LLM_PROVIDER === "ollama") return new OllamaModel(e.LLM_MODEL || "qwen2.5:7b", e.OLLAMA_BASE_URL, e.OLLAMA_NUM_CTX);
  return null;
}
