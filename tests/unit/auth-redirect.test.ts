import { describe, expect, it } from "vitest";
import { safeNext } from "@lecturelens/core/auth";
import { extractJson } from "@lecturelens/ai/generation";
import { PRESETS } from "@lecturelens/ai/chain";

describe("safeNext open redirect protection", () => {
  const appUrl = "http://localhost:3000";

  it("accepts valid relative internal paths", () => {
    expect(safeNext("/admin", appUrl)).toBe("/admin");
    expect(safeNext("/faculty/lectures?tab=quiz", appUrl)).toBe("/faculty/lectures?tab=quiz");
    expect(safeNext("/student/courses#syllabus", appUrl)).toBe("/student/courses#syllabus");
  });

  it("rejects malicious open redirect vectors", () => {
    // Protocol-relative
    expect(safeNext("//evil.com", appUrl)).toBe("/");
    expect(safeNext("//evil.com/path", appUrl)).toBe("/");

    // Backslash tricks
    expect(safeNext("/\\evil.com", appUrl)).toBe("/");
    expect(safeNext("/\\evil.com/login", appUrl)).toBe("/");
    expect(safeNext("/%5Cevil.com", appUrl)).toBe("/");
    expect(safeNext("/%5cevil.com", appUrl)).toBe("/");
    expect(safeNext("\\evil.com", appUrl)).toBe("/");

    // Absolute URLs to other origins
    expect(safeNext("https://evil.com", appUrl)).toBe("/");
    expect(safeNext("http://attacker.org/phish", appUrl)).toBe("/");
    expect(safeNext("javascript:alert(1)", appUrl)).toBe("/");
    expect(safeNext("data:text/html,attack", appUrl)).toBe("/");

    // Control characters
    expect(safeNext("/admin\n/evil", appUrl)).toBe("/");
    expect(safeNext("/admin\r\nevil", appUrl)).toBe("/");
    expect(safeNext("/admin\0evil", appUrl)).toBe("/");

    // Empty or non-string
    expect(safeNext("", appUrl)).toBe("/");
    expect(safeNext(null, appUrl)).toBe("/");
    expect(safeNext(undefined, appUrl)).toBe("/");
  });
});

describe("AI key isolation and preset hygiene", () => {
  const origEnv = { ...process.env };

  it("isolates provider keys and prevents OpenRouter key leaking to Groq or Gemini", () => {
    process.env.OPENROUTER_API_KEY = "sk-openrouter-secret";
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.LLM_API_KEY;

    expect(PRESETS.openrouter.getApiKey()).toBe("sk-openrouter-secret");
    expect(PRESETS.groq.getApiKey()).toBe("");
    expect(PRESETS.gemini.getApiKey()).toBe("");

    // Restore
    process.env = { ...origEnv };
  });

  it("maps legacy LLM_API_KEY only to the provider specified by LLM_PROVIDER", () => {
    process.env.LLM_PROVIDER = "groq";
    process.env.LLM_API_KEY = "legacy-groq-key";
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;

    expect(PRESETS.groq.getApiKey()).toBe("legacy-groq-key");
    expect(PRESETS.gemini.getApiKey()).toBe("");
    expect(PRESETS.openrouter.getApiKey()).toBe("");

    // Restore
    process.env = { ...origEnv };
  });

  it("uses updated Groq model defaults and reads board images with Qwen", () => {
    expect(PRESETS.groq.defaultTextModels).toEqual([
      "openai/gpt-oss-120b",
      "qwen/qwen3.8-27b",
      "openai/gpt-oss-20b",
    ]);
    expect(PRESETS.groq.defaultVisionModels).toEqual(["qwen/qwen3.8-27b"]);
  });
});

describe("extractJson reasoning extraction", () => {
  it("strips <think> tags and parses JSON object", () => {
    const raw = `<think>
Let's consider the student's question and structure a 3-part quiz.
Question 1 will be about velocity.
</think>
{"topic": "Physics", "questions": [{"q": "What is velocity?"}]}`;

    const parsed = extractJson(raw) as { topic: string; questions: Array<{ q: string }> };
    expect(parsed.topic).toBe("Physics");
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions[0].q).toBe("What is velocity?");
  });

  it("strips <thought> tags and markdown fences", () => {
    const raw = `<thought>Internal model monologue</thought>
\`\`\`json
{"answer": "42", "confidence": 0.99}
\`\`\``;
    const parsed = extractJson(raw) as { answer: string; confidence: number };
    expect(parsed.answer).toBe("42");
    expect(parsed.confidence).toBe(0.99);
  });
});
