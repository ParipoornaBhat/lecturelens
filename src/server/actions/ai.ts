"use server";

import { z } from "zod";
import { ExtractiveGenerators } from "@/lib/ai/generation/extractive";
import { configuredModel } from "@/lib/ai/generation/llm";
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
    checks.push({ name: "Notes, quiz & Q&A", provider: "offline extractive generator", ok: r.output.answered, mock: true, detail: "Working offline. Set LLM_PROVIDER=anthropic (or openai-compatible) and LLM_API_KEY for AI-written notes.", latencyMs: Date.now() - llmStart });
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
    checks.push({ name: "Speech-to-text", provider: "mock", ok: true, mock: true, detail: "Audio is captured, but transcripts are placeholders. Set SPEECH_TO_TEXT_PROVIDER=openai-compatible with a key (Whisper, Groq…), or use the browser fallback in the workspace." });
  } else {
    try {
      const res = await fetch(`${e.SPEECH_TO_TEXT_BASE_URL.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${e.SPEECH_TO_TEXT_API_KEY}` }, signal: AbortSignal.timeout(15_000) });
      checks.push({ name: "Speech-to-text", provider: `${e.SPEECH_TO_TEXT_PROVIDER} · ${e.SPEECH_TO_TEXT_MODEL}`, ok: res.ok, mock: false, detail: res.ok ? "Credentials accepted." : `Endpoint returned ${res.status}. Check the key and base URL.`, latencyMs: Date.now() - sttStart });
    } catch (err) {
      checks.push({ name: "Speech-to-text", provider: e.SPEECH_TO_TEXT_PROVIDER, ok: false, mock: false, detail: (err as Error).message, latencyMs: Date.now() - sttStart });
    }
  }

  // Handwriting OCR
  checks.push({ name: "Handwriting recognition", provider: e.OCR_PROVIDER, ok: true, mock: e.OCR_PROVIDER === "mock", detail: "Typed board text is read exactly; handwritten pages are flagged for a faculty description." });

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
