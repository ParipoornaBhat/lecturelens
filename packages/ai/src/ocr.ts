import "server-only";
import { z } from "zod";
import {
  getVisionChain,
  getProviderVisionModels,
  PRESETS,
  isCoolingDown,
  setCooldown,
  getCooldownRemaining,
} from "./chain";
import { openRouterHeaders } from "./config";
import { extractJson, GenerationError, repairJson } from "./generation/llm";

/** What a vision model read from one board page or blackboard photo. */
export const boardReadingSchema = z.object({
  /** Everything legible, in reading order, as Markdown (headings, lists, tables). */
  text: z.string(),
  /** Equations in LaTeX, one per item. */
  math: z.array(z.string()).default([]),
  /** Short plain-language descriptions of diagrams, graphs or figures. */
  diagrams: z.array(z.string()).default([]),
  /** 0–1: how legible the board was overall. */
  confidence: z.number().min(0).max(1).default(0.5),
});
export type BoardReading = z.infer<typeof boardReadingSchema>;

const SYSTEM = `You transcribe classroom boards (whiteboards, blackboards, smart-board pages, photos of boards).
Rules:
- Write down only what is actually on the board. Never add explanations, examples or facts that are not written there.
- Keep the teacher's structure: headings, numbered steps, bullet points, tables, arrows ("→").
- Put every equation in LaTeX in "math" as well as inline in "text" (wrapped in $…$).
- Describe each diagram, graph or figure briefly in "diagrams" (what it shows, its labels).
- If something is illegible write [illegible] instead of guessing.
- If the image is blank or not a board, return empty text and confidence 0.
Respond with one JSON object: {"text": string, "math": string[], "diagrams": string[], "confidence": number}.`;

export function ocrEnabled() {
  const prov = process.env.OCR_PROVIDER;
  // An explicit "mock" always turns OCR off, even when vision keys are configured.
  if (prov === "mock") return false;
  if (prov) return true;
  return Boolean(process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OCR_API_KEY);
}

/**
 * Read a board image using the vision chain (AI_VISION_CHAIN=gemini,openrouter by default).
 * Falls back to the next model, then the next provider on failure or 429 rate limit.
 */
export async function readBoardImage(
  image: Buffer,
  mimeType: string,
  opts: { hint?: string } = {},
): Promise<BoardReading & { model: string; provider: string }> {
  if (!ocrEnabled()) {
    throw new GenerationError("Handwriting recognition is off (OCR_PROVIDER=mock).", false);
  }

  const chain = getVisionChain();
  const dataUrl = `data:${mimeType};base64,${image.toString("base64")}`;
  const errors: string[] = [];

  for (const providerName of chain) {
    if (providerName === "mock" || providerName === "off") continue;

    if (isCoolingDown(providerName)) {
      errors.push(`${providerName}: cooling down (${Math.round(getCooldownRemaining(providerName) / 1000)}s)`);
      continue;
    }

    const preset = PRESETS[providerName];
    if (!preset) continue;

    const apiKey = preset.getApiKey();
    if (!apiKey && providerName !== "ollama") continue;

    const models = getProviderVisionModels(providerName);
    if (!models.length) continue;

    let provider429 = false;

    for (const model of models) {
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
            max_tokens: 4000,
            temperature: 0.2,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: SYSTEM },
              {
                role: "user",
                content: [
                  { type: "text", text: `Transcribe this board.${opts.hint ? ` Context: ${opts.hint}.` : ""} Reply with JSON only.` },
                  { type: "image_url", image_url: { url: dataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(120_000),
        });

        if (res.status === 429) {
          const retryAfter = res.headers.get("retry-after");
          const ms = retryAfter ? (Number(retryAfter) || 60) * 1000 : 60_000;
          setCooldown(providerName, ms);
          errors.push(`${providerName}/${model}: 429 rate limit (cooling down)`);
          provider429 = true;
          break;
        }

        if (!res.ok) {
          const body = (await res.text().catch(() => "")).slice(0, 200);
          errors.push(`${providerName}/${model}: HTTP ${res.status} ${body}`);
          continue;
        }

        const json = (await res.json().catch(() => null)) as {
          model?: string;
          error?: { message?: string };
          choices?: { message?: { content?: string | null } }[];
        } | null;

        if (!json || json.error) {
          errors.push(`${providerName}/${model}: ${json?.error?.message ?? "empty reply"}`);
          continue;
        }

        const content = json.choices?.[0]?.message?.content ?? "";
        const parsed = boardReadingSchema.safeParse(repairJson(extractJson(content)));
        if (parsed.success) {
          return { ...parsed.data, model: json.model ?? model, provider: providerName };
        }
        errors.push(`${providerName}/${model}: invalid schema output`);
      } catch (err) {
        errors.push(`${providerName}/${model}: ${(err as Error).message}`);
      }
    }

    if (provider429) continue;
  }

  throw new GenerationError(`Couldn't read the board image. ${errors.slice(-3).join(" | ")}`.slice(0, 600), true);
}

/** Flatten a reading into the text that goes into the notes' sources. */
export function readingToText(r: BoardReading) {
  const parts = [r.text.trim()];
  const mathNotInText = r.math.filter((m) => !r.text.includes(m));
  if (mathNotInText.length) parts.push(`Equations:\n${mathNotInText.map((m) => `- $${m}$`).join("\n")}`);
  if (r.diagrams.length) parts.push(`Diagrams:\n${r.diagrams.map((d) => `- ${d}`).join("\n")}`);
  return parts.filter(Boolean).join("\n\n");
}
