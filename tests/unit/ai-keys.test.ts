import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PRESETS,
  getTextChain,
  getVisionChain,
  getSttChain,
  getProviderStatuses,
  extractJson,
} from "@lecturelens/ai/chain";

describe("AI key isolation & hygiene", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Clear relevant environment variables
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENAI_COMPATIBLE_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_PROVIDER;
    delete process.env.OCR_API_KEY;
    delete process.env.OCR_PROVIDER;
    delete process.env.SPEECH_TO_TEXT_API_KEY;
    delete process.env.SPEECH_TO_TEXT_PROVIDER;
    delete process.env.AI_TEXT_CHAIN;
    delete process.env.AI_VISION_CHAIN;
    delete process.env.AI_STT_CHAIN;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("isolates provider keys so they are not leaked to unintended presets", () => {
    process.env.GROQ_API_KEY = "groq-secret";
    process.env.GEMINI_API_KEY = "gemini-secret";
    process.env.OPENROUTER_API_KEY = "openrouter-secret";

    expect(PRESETS.groq.getApiKey()).toBe("groq-secret");
    expect(PRESETS.gemini.getApiKey()).toBe("gemini-secret");
    expect(PRESETS.openrouter.getApiKey()).toBe("openrouter-secret");

    // Clear one key: others must not fill in the gap
    delete process.env.GROQ_API_KEY;
    expect(PRESETS.groq.getApiKey()).toBe("");
    expect(PRESETS.gemini.getApiKey()).toBe("gemini-secret");
    expect(PRESETS.openrouter.getApiKey()).toBe("openrouter-secret");
  });

  it("maps legacy LLM_API_KEY only to preset matching LLM_PROVIDER", () => {
    process.env.LLM_PROVIDER = "openrouter";
    process.env.LLM_API_KEY = "legacy-openrouter-key";

    expect(PRESETS.openrouter.getApiKey()).toBe("legacy-openrouter-key");
    expect(PRESETS.groq.getApiKey()).toBe("");
    expect(PRESETS.gemini.getApiKey()).toBe("");
  });

  it("maps legacy OCR_API_KEY only to preset matching OCR_PROVIDER", () => {
    process.env.OCR_PROVIDER = "gemini";
    process.env.OCR_API_KEY = "legacy-gemini-ocr-key";
    process.env.LLM_API_KEY = "unrelated-llm-key";

    expect(PRESETS.gemini.getApiKey()).toBe("legacy-gemini-ocr-key");
    expect(PRESETS.groq.getApiKey()).toBe("");
    expect(PRESETS.openrouter.getApiKey()).toBe("");
  });

  it("maps legacy SPEECH_TO_TEXT_API_KEY only to preset matching SPEECH_TO_TEXT_PROVIDER", () => {
    process.env.SPEECH_TO_TEXT_PROVIDER = "groq";
    process.env.SPEECH_TO_TEXT_API_KEY = "legacy-groq-stt-key";

    expect(PRESETS.groq.getApiKey()).toBe("legacy-groq-stt-key");
    expect(PRESETS.gemini.getApiKey()).toBe("");
    expect(PRESETS.openrouter.getApiKey()).toBe("");
  });

  it("skips providers in the chain when their keys are empty", () => {
    // With only openrouter configured, groq and gemini should be skipped
    process.env.OPENROUTER_API_KEY = "or-key";

    const textChain = getTextChain();
    expect(textChain).toContain("openrouter");
    expect(textChain).toContain("extractive");
    expect(textChain).not.toContain("groq");
    expect(textChain).not.toContain("gemini");

    const visionChain = getVisionChain();
    expect(visionChain).toContain("openrouter");
    expect(visionChain).not.toContain("gemini");

    const sttChain = getSttChain();
    expect(sttChain).toContain("local-whisper");
    expect(sttChain).not.toContain("groq");
  });

  it("updates PRESETS.groq defaults to modern models and removes stale ones", () => {
    const groq = PRESETS.groq;

    // Verify text models
    expect(groq.defaultTextModels).toEqual([
      "openai/gpt-oss-120b",
      "qwen/qwen3.8-27b",
      "openai/gpt-oss-20b",
    ]);
    expect(groq.defaultTextModels).not.toContain("llama-3.3-70b-versatile");
    expect(groq.defaultTextModels).not.toContain("llama-3.1-8b-instant");

    // Groq reads board images with Qwen 3.8 (the retired llama-3.2 vision previews are gone)
    expect(groq.defaultVisionModels).toEqual(["qwen/qwen3.8-27b"]);
    expect(groq.defaultVisionModels.some((m) => m.includes("llama-3.2"))).toBe(false);
  });

  it("returns per-provider status without revealing actual keys", () => {
    process.env.GROQ_API_KEY = "real-groq-key";
    delete process.env.GEMINI_API_KEY;

    const statuses = getProviderStatuses();
    const groqStatus = statuses.find((s) => s.provider === "groq");
    const geminiStatus = statuses.find((s) => s.provider === "gemini");

    expect(groqStatus).toBeDefined();
    expect(groqStatus?.keyPresent).toBe(true);
    expect(groqStatus?.activeOrder.text).toBe(1);

    expect(geminiStatus).toBeDefined();
    expect(geminiStatus?.keyPresent).toBe(false);
    expect(geminiStatus?.activeOrder.text).toBeNull();

    // Verify no status object leaks the actual key string
    for (const s of statuses) {
      expect(JSON.stringify(s)).not.toContain("real-groq-key");
    }
  });
});

describe("extractJson reasoning extraction", () => {
  it("strips closed <think>...</think> reasoning blocks", () => {
    const input = `<think>
I need to produce a JSON object with title and count.
The schema requires: { "title": string, "count": number }.
Let's assemble it now.
</think>
{"title": "Lecture 1", "count": 42}`;

    expect(extractJson(input)).toEqual({ title: "Lecture 1", count: 42 });
  });

  it("strips reasoning blocks containing braces that would break naïve index searches", () => {
    const input = `<think>
Consider candidate object { "invalid": true, "ignore": 123 } which is wrong.
</think>
{"valid": true, "answer": "correct"}`;

    expect(extractJson(input)).toEqual({ valid: true, answer: "correct" });
  });

  it("strips unclosed <think> tag preceding JSON or code fence", () => {
    const input = `<think>
Planning the output structure
{"status": "ok", "ready": true}`;

    expect(extractJson(input)).toEqual({ status: "ok", ready: true });
  });

  it("strips <thought> and <reasoning> blocks", () => {
    const thoughtInput = `<thought>Internal chain of thought</thought>{"answer": "A"}`;
    const reasoningInput = `<reasoning>Deductive reasoning</reasoning>{"answer": "B"}`;

    expect(extractJson(thoughtInput)).toEqual({ answer: "A" });
    expect(extractJson(reasoningInput)).toEqual({ answer: "B" });
  });

  it("strips Thinking Process: prefixes", () => {
    const input = `Thinking Process:
1. Parse problem
2. Return JSON
{"result": 100}`;

    expect(extractJson(input)).toEqual({ result: 100 });
  });
});
