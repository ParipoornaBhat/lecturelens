import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { extractJson, OpenAICompatibleModel } from "@/lib/ai/generation/llm";
import { readingToText } from "@/lib/ai/ocr";
import { imageSize } from "@/server/services/materials";

describe("extractJson", () => {
  it("parses plain, fenced and prose-wrapped JSON", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJson('Sure! Here it is: {"a":3} Hope that helps.')).toEqual({ a: 3 });
    expect(extractJson('<think>hmm {"no":true}</think>{"a":4}')).toEqual({ a: 4 });
  });
  it("throws when there is no JSON", () => {
    expect(() => extractJson("no json here")).toThrow();
  });
});

describe("OpenAICompatibleModel fallback", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls through a rate-limited model to the next one", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { model } = JSON.parse(String(init.body)) as { model: string };
        calls.push(model);
        if (model === "busy:free") return new Response("rate limited", { status: 429 });
        return Response.json({ model, choices: [{ message: { content: '```json\n{"ok": true}\n```' } }] });
      }),
    );
    const m = new OpenAICompatibleModel("k", ["busy:free", "good:free"], "https://openrouter.ai/api/v1", "openrouter");
    const r = await m.generate({ system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }) });
    expect(r.data.ok).toBe(true);
    expect(r.model).toBe("good:free");
    expect(calls).toEqual(["busy:free", "good:free"]);
  });

  it("feeds a schema mismatch back to the same model once", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ choices: [{ message: { content: n++ === 0 ? '{"ok": "yes"}' : '{"ok": true}' } }] })),
    );
    const m = new OpenAICompatibleModel("k", ["only:free"], "https://example.test/v1");
    const r = await m.generate({ system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }) });
    expect(r.data.ok).toBe(true);
    expect(n).toBe(2);
  });
});

describe("board helpers", () => {
  it("reads PNG dimensions from the header", () => {
    const png = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a", "hex").copy(png, 0);
    png.writeUInt32BE(1280, 16);
    png.writeUInt32BE(720, 20);
    expect(imageSize(png)).toEqual({ width: 1280, height: 720 });
  });

  it("flattens an OCR reading without duplicating inline math", () => {
    const text = readingToText({ text: "Newton: $F = ma$", math: ["F = ma", "E = mc^2"], diagrams: ["Free-body diagram of a block"], confidence: 0.9 });
    expect(text).toContain("$E = mc^2$");
    expect(text.match(/F = ma/g)).toHaveLength(1);
    expect(text).toContain("Free-body diagram");
  });
});
