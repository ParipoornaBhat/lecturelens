import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@lecturelens/db";
import { institutions } from "@lecturelens/db/schema";
import {
  ChainedStructuredModel,
  setCooldown,
  isCoolingDown,
  getCooldownRemaining,
  clearCooldowns,
  parseRetryAfter,
} from "@lecturelens/ai/chain";
import { translateNotesContent } from "@lecturelens/ai/generation/translate";
import { recordUsage, getUsage } from "@lecturelens/core/services/usage";

describe("AI provider fallback chain & cooldown", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    clearCooldowns();
    process.env.GROQ_API_KEY = "mock-groq-key";
    process.env.GEMINI_API_KEY = "mock-gemini-key";
    process.env.OPENROUTER_API_KEY = "mock-openrouter-key";
    process.env.OPENAI_COMPATIBLE_API_KEY = "mock-compat-key";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCooldowns();
    process.env = { ...originalEnv };
  });

  it("falls back from 429 rate limit to next provider, sets cooldown, and records answering provider/model", async () => {
    const attemptedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        attemptedUrls.push(url);

        // 1. Groq returns 429 Rate Limit with retry-after header
        if (url.includes("groq.com")) {
          return new Response("Too many requests", {
            status: 429,
            headers: { "retry-after": "60" },
          });
        }

        // 2. Gemini returns 503 Service Unavailable
        if (url.includes("googleapis.com")) {
          return new Response("Service unavailable", { status: 503 });
        }

        // 3. OpenRouter succeeds
        if (url.includes("openrouter.ai")) {
          return Response.json({
            model: "openrouter/free",
            choices: [{ message: { content: '{"answer": "A binary tree invariant", "confidence": 0.95}' } }],
            usage: { prompt_tokens: 120, completion_tokens: 30 },
          });
        }

        return new Response("Not found", { status: 404 });
      }),
    );

    const model = new ChainedStructuredModel(["groq", "gemini", "openrouter"]);
    const schema = z.object({ answer: z.string(), confidence: z.number() });

    const result = await model.generate({
      system: "You are an educator.",
      prompt: "Define a BST.",
      schema,
    });

    expect(result.data.answer).toBe("A binary tree invariant");
    expect(result.provider).toBe("openrouter");
    expect(result.model).toBe("openrouter/free");
    expect(result.inputTokens).toBe(120);

    // Verify groq was placed in cooldown for 60 seconds
    expect(isCoolingDown("groq")).toBe(true);
    expect(getCooldownRemaining("groq")).toBeGreaterThan(50_000);

    // On a subsequent call, groq should be skipped entirely
    attemptedUrls.length = 0;
    await model.generate({
      system: "You are an educator.",
      prompt: "Define a BST again.",
      schema,
    });

    expect(attemptedUrls.some((u) => u.includes("groq.com"))).toBe(false);
    expect(attemptedUrls.some((u) => u.includes("googleapis.com"))).toBe(true);
    expect(attemptedUrls.some((u) => u.includes("openrouter.ai"))).toBe(true);
  });

  it("handles empty replies and schema mismatches by attempting repair and falling to next model/provider", async () => {
    process.env.OPENAI_COMPATIBLE_TEXT_MODELS = "empty-model,good-model";
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        callCount++;
        if (callCount === 1) {
          // Model 1 ("empty-model") returns empty reply -> falls through to next model
          return Response.json({ choices: [{ message: { content: "" } }] });
        }
        if (callCount === 2) {
          // Model 2 ("good-model"), attempt 1: schema mismatch -> retry with feedback
          return Response.json({ choices: [{ message: { content: '{"status": "unknown"}' } }] });
        }
        // Model 2 ("good-model"), attempt 2: corrected schema
        return Response.json({
          model: "good-model",
          choices: [{ message: { content: '{"status": "ok", "value": 42}' } }],
        });
      }),
    );

    const model = new ChainedStructuredModel(["openai-compatible"]);
    const res = await model.generate({
      system: "Sys",
      prompt: "Prompt",
      schema: z.object({ status: z.literal("ok"), value: z.number() }),
    });

    expect(res.data.status).toBe("ok");
    expect(res.data.value).toBe(42);
    expect(res.model).toBe("good-model");
  });

  it("parses numeric and date retry-after headers correctly", () => {
    const resNumeric = new Response(null, { headers: { "retry-after": "120" } });
    expect(parseRetryAfter(resNumeric)).toBe(120_000);

    const futureDate = new Date(Date.now() + 45_000).toUTCString();
    const resDate = new Response(null, { headers: { "retry-after": futureDate } });
    const parsedDateMs = parseRetryAfter(resDate);
    expect(parsedDateMs).toBeGreaterThan(40_000);
    expect(parsedDateMs).toBeLessThanOrEqual(46_000);

    const resEmpty = new Response(null);
    expect(parseRetryAfter(resEmpty)).toBe(60_000);
  });
});

describe("Usage recording (usage_counters)", () => {
  it("atomically records and increments usage counters for an institution", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Usage Test Institution",
      slug: `usage-${instId.slice(0, 8)}`,
      plan: "pro",
      status: "active",
    });

    await recordUsage(instId, {
      aiRuns: 3,
      ocrPages: 5,
      audioSeconds: 240,
      storageBytes: 1024,
    });

    const current = await getUsage(instId);
    expect(current.aiRuns).toBe(3);
    expect(current.ocrPages).toBe(5);
    expect(current.audioSeconds).toBe(240);
    expect(current.storageBytes).toBe(1024);

    // Second increment
    await recordUsage(instId, {
      aiRuns: 2,
      ocrPages: 3,
      audioSeconds: 60,
    });

    const updated = await getUsage(instId);
    expect(updated.aiRuns).toBe(5);
    expect(updated.ocrPages).toBe(8);
    expect(updated.audioSeconds).toBe(300);
  });

  it("ignores zero or negative increments safely", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Usage Test Institution 2",
      slug: `usage-${instId.slice(0, 8)}`,
      plan: "free",
      status: "active",
    });

    const before = await getUsage(instId);
    await recordUsage(instId, {
      aiRuns: 0,
      ocrPages: -5,
      audioSeconds: 0,
    });
    const after = await getUsage(instId);
    expect(after.aiRuns).toBe(before.aiRuns);
    expect(after.ocrPages).toBe(before.ocrPages);
  });
});

describe("Notes translation", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    clearCooldowns();
    process.env.GROQ_API_KEY = "mock-groq-key";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCooldowns();
    process.env = { ...originalEnv };
  });

  it("translates notes recap and sections to Kannada with structure preserved", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          model: "llama-3.3-70b-versatile",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  recap: "ದ್ವಿಮಾನ ಶೋಧನಾ ವೃಕ್ಷಗಳ (BST) ಸಾರಾಂಶ",
                  sections: [
                    {
                      id: "sec-1",
                      heading: "ಮೂಲ ಪರಿಕಲ್ಪನೆಗಳು",
                      bodyMarkdown: "- ಎಡ ಉಪವೃಕ್ಷವು ಸಣ್ಣ ಮೌಲ್ಯಗಳನ್ನು ಒಳಗೊಂಡಿರುತ್ತದೆ\n- $O(\\log n)$ ಸಮಯ ಸಂಕೀರ್ಣತೆ",
                    },
                  ],
                }),
              },
            },
          ],
        }),
      ),
    );

    const input = {
      recap: "Summary of Binary Search Trees (BST)",
      sections: [
        {
          id: "sec-1",
          heading: "Core concepts",
          bodyMarkdown: "- Left subtree contains smaller keys\n- $O(\\log n)$ time complexity",
        },
      ],
    };

    const res = await translateNotesContent(input, "kn");
    expect(res.recap).toContain("ದ್ವಿಮಾನ");
    expect(res.sections[0].heading).toContain("ಮೂಲ");
    expect(res.sections[0].bodyMarkdown).toContain("$O(\\log n)$");
  });

  it("provides deterministic fallback when translation AI is offline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Network offline");
      }),
    );

    const input = {
      recap: "Recap text",
      sections: [{ id: "s1", heading: "Heading", bodyMarkdown: "Body" }],
    };

    const res = await translateNotesContent(input, "hi");
    expect(res.recap).toContain("[Hindi]");
    expect(res.sections[0].heading).toContain("[Hindi]");
  });
});
