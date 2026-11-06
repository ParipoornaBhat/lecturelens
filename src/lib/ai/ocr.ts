import "server-only";
import { z } from "zod";
import { aiConfig } from "@/lib/ai/config";
import { env } from "@/lib/env";
import { extractJson, GenerationError, OpenAICompatibleModel, repairJson } from "./generation/llm";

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
  return env().OCR_PROVIDER !== "mock";
}

/**
 * Read a board image with the configured vision model(s). Models are tried in order; free models
 * that are busy or return bad JSON fall through to the next one.
 */
export async function readBoardImage(image: Buffer, mimeType: string, opts: { hint?: string } = {}): Promise<BoardReading & { model: string }> {
  const { ocr } = aiConfig();
  if (ocr.provider === "mock") throw new GenerationError("Handwriting recognition is off (OCR_PROVIDER=mock).", false);
  const client = new OpenAICompatibleModel(ocr.apiKey, ocr.models, ocr.baseUrl, ocr.provider);
  const dataUrl = `data:${mimeType};base64,${image.toString("base64")}`;
  const errors: string[] = [];
  for (const model of ocr.models) {
    try {
      const r = await client.chat(
        model,
        [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: `Transcribe this board.${opts.hint ? ` Context: ${opts.hint}.` : ""} Reply with JSON only.` },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
        { maxTokens: 4000, timeoutMs: 120_000 },
      );
      const parsed = boardReadingSchema.safeParse(repairJson(extractJson(r.content)));
      if (parsed.success) return { ...parsed.data, model: r.usedModel };
      errors.push(`${model}: unexpected format`);
    } catch (err) {
      errors.push((err as Error).message);
      if (err instanceof GenerationError && !err.retryable) throw err;
    }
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
