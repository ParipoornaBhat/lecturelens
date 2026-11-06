"use server";

import { z } from "zod";
import { ExtractiveGenerators } from "@/lib/ai/generation/extractive";
import { configuredModel } from "@/lib/ai/generation/llm";
import { aiConfig } from "@/lib/ai/config";
import { readBoardImage } from "@/lib/ai/ocr";
import { env } from "@/lib/env";
import { audit } from "../audit";
import { assertPermission, requireApiUser } from "../authz";

export type ProviderCheck = { name: string; provider: string; ok: boolean; mock: boolean; detail: string; latencyMs?: number };

/** Live check of every configured AI / delivery provider (admin only). */
export async function testProvidersAction(): Promise<{ ok: true; checks: ProviderCheck[] } | { ok: false; error: string }> {
  const user = await requireApiUser();
  try {
    assertPermission(user, "settings.manage");
  } catch {
    return { ok: false, error: "You don't have permission to test providers." };
  }
  const e = env();
  const ai = aiConfig();
  const checks: ProviderCheck[] = [];

  // Language model (notes, quiz, Q&A, flashcards)
  const llmStart = Date.now();
  const model = configuredModel();
  if (!model) {
    const g = new ExtractiveGenerators();
    const r = await g.answer(
      { lectureId: "t", title: "Test", topic: null, courseCode: "T", courseTitle: "Test", unit: null, language: "en", durationMs: 60_000, objectives: [], segments: [{ id: "s", startMs: 0, endMs: 1000, text: "A heap is a complete binary tree.", tags: [], source: "test" }], slides: [], boardPages: [], bookmarks: [] },
      "What is a heap?",
    );
    checks.push({ name: "Notes, quiz & Q&A", provider: "offline extractive generator", ok: r.output.answered, mock: true, detail: "Working offline. Set LLM_PROVIDER=openrouter and LLM_API_KEY (free key from openrouter.ai) for AI-written notes.", latencyMs: Date.now() - llmStart });
  } else {
    try {
      const r = await model.generate({
        system: "You are a connectivity check. Reply only with the requested JSON.",
        prompt: 'Return {"ok": true, "word": "ready"}.',
        schema: z.object({ ok: z.boolean(), word: z.string() }),
        maxTokens: 200,
      });
      checks.push({ name: "Notes, quiz & Q&A", provider: `${model.provider} · ${model.model}`, ok: r.data.ok === true, mock: false, detail: `Connected — structured output works (${r.inputTokens ?? "?"} in / ${r.outputTokens ?? "?"} out tokens).`, latencyMs: Date.now() - llmStart });
    } catch (err) {
      checks.push({ name: "Notes, quiz & Q&A", provider: `${model.provider} · ${model.model}`, ok: false, mock: false, detail: (err as Error).message.slice(0, 300), latencyMs: Date.now() - llmStart });
    }
  }

  // Speech-to-text
  const sttStart = Date.now();
  if (e.SPEECH_TO_TEXT_PROVIDER === "mock") {
    checks.push({ name: "Speech-to-text", provider: "mock", ok: true, mock: true, detail: "Audio is captured, but transcripts are placeholders. Set SPEECH_TO_TEXT_PROVIDER=groq with a free key from console.groq.com (or local-whisper), or use the browser fallback in the workspace." });
  } else if (e.SPEECH_TO_TEXT_PROVIDER === "local-whisper") {
    checks.push({ name: "Speech-to-text", provider: `local-whisper · ${ai.stt.model}`, ok: true, mock: false, detail: "Runs inside the worker on this machine (no API key). The model downloads on first use." });
  } else {
    try {
      const res = await fetch(`${ai.stt.baseUrl.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${e.SPEECH_TO_TEXT_API_KEY}` }, signal: AbortSignal.timeout(15_000) });
      checks.push({ name: "Speech-to-text", provider: `${e.SPEECH_TO_TEXT_PROVIDER} · ${ai.stt.model}`, ok: res.ok, mock: false, detail: res.ok ? "Credentials accepted." : `Endpoint returned ${res.status}. Check the key and base URL.`, latencyMs: Date.now() - sttStart });
    } catch (err) {
      checks.push({ name: "Speech-to-text", provider: e.SPEECH_TO_TEXT_PROVIDER, ok: false, mock: false, detail: (err as Error).message, latencyMs: Date.now() - sttStart });
    }
  }

  // Handwriting OCR
  if (e.OCR_PROVIDER === "mock") {
    checks.push({ name: "Handwriting recognition", provider: "off", ok: true, mock: true, detail: "Typed board text is read exactly; handwritten pages and board photos are flagged for a faculty description. Set OCR_PROVIDER=openrouter to read them automatically with a free vision model." });
  } else {
    const ocrStart = Date.now();
    try {
      // A tiny white PNG: checks credentials and that the model accepts images.
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
      const r = await readBoardImage(png, "image/png");
      checks.push({ name: "Handwriting recognition", provider: `${e.OCR_PROVIDER} · ${r.model}`, ok: true, mock: false, detail: "Vision model reachable — board pages and photos will be read automatically.", latencyMs: Date.now() - ocrStart });
    } catch (err) {
      checks.push({ name: "Handwriting recognition", provider: e.OCR_PROVIDER, ok: false, mock: false, detail: (err as Error).message.slice(0, 300), latencyMs: Date.now() - ocrStart });
    }
  }

  // Email
  if (e.MAIL_PROVIDER === "log") {
    checks.push({ name: "Email delivery", provider: "log (stored only)", ok: true, mock: true, detail: "Emails are stored in Admin → Email outbox but not delivered. Set MAIL_PROVIDER=smtp or resend to send." });
  } else if (e.MAIL_PROVIDER === "smtp") {
    try {
      const nodemailer = await import("nodemailer");
      await nodemailer.createTransport(e.SMTP_URL!).verify();
      checks.push({ name: "Email delivery", provider: "smtp", ok: true, mock: false, detail: "SMTP server accepted the connection." });
    } catch (err) {
      checks.push({ name: "Email delivery", provider: "smtp", ok: false, mock: false, detail: (err as Error).message });
    }
  } else {
    checks.push({ name: "Email delivery", provider: "resend", ok: !!e.RESEND_API_KEY, mock: false, detail: "Resend API key configured." });
  }

  await audit({ institutionId: user.institutionId, actorId: user.id, action: "settings.providers_tested", entityType: "settings", metadata: { results: checks.map((c) => `${c.name}:${c.ok ? "ok" : "fail"}`) } });
  return { ok: true, checks };
}
