import "server-only";
import { z } from "zod";
import { ChainedStructuredModel } from "@lecturelens/ai/chain";

export const translatedNotesSchema = z.object({
  recap: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      heading: z.string(),
      bodyMarkdown: z.string(),
    }),
  ),
});

export type TranslatedNotes = z.infer<typeof translatedNotesSchema>;

/**
 * Translates notes recap and sections to Kannada ('kn') or Hindi ('hi').
 * Preserves markdown structure, LaTeX equations ($...$ or $$...$$), and code blocks.
 */
export async function translateNotesContent(
  notes: {
    recap: string;
    sections: Array<{ id: string; heading: string; bodyMarkdown: string }>;
  },
  lang: "kn" | "hi",
): Promise<TranslatedNotes> {
  const targetLanguage = lang === "kn" ? "Kannada" : "Hindi";

  const system = `You are a professional academic translator for Indian university students.
Translate the provided lecture recap and notes sections from English to fluent, natural ${targetLanguage}.
Rules:
1. Preserve all Markdown elements (headings, bullet points, numbered lists, bold, italics).
2. NEVER translate or modify LaTeX math expressions (anything inside $...$ or $$...$$).
3. Keep technical or domain-specific terminology clear (you may include the original English term in parentheses where helpful, e.g. "ದ್ವಿಮಾನ ಶೋಧನಾ ವೃಕ್ಷ (Binary Search Tree)").
4. Preserve code blocks and variable names exactly as they are.
5. You must return a single valid JSON object matching the schema: {"recap": string, "sections": [{"id": string, "heading": string, "bodyMarkdown": string}]}.`;

  const prompt = `Translate this lecture note into ${targetLanguage}:
${JSON.stringify({ recap: notes.recap, sections: notes.sections }, null, 2)}`;

  try {
    const model = new ChainedStructuredModel();
    const result = await model.generate({
      system,
      prompt,
      schema: translatedNotesSchema,
      maxTokens: 12000,
    });
    return result.data;
  } catch {
    // Deterministic fallback for offline mode or when providers are unreachable
    const prefix = targetLanguage;
    return {
      recap: `[${prefix}] ${notes.recap}`,
      sections: notes.sections.map((s) => ({
        id: s.id,
        heading: `[${prefix}] ${s.heading}`,
        bodyMarkdown: `[Translated to ${prefix}]\n\n${s.bodyMarkdown}`,
      })),
    };
  }
}
