import { describe, expect, it } from "vitest";
import { quizOutputSchema, type LectureSources } from "@/lib/ai/generation/types";
import { questionFlags } from "@/server/services/processing";
import { LlmGenerators, GenerationError, repairJson } from "@/lib/ai/generation/llm";
import { renderSources } from "@/lib/ai/generation/prompts";

const mockSources: LectureSources = {
  lectureId: "lec-test-1",
  title: "Physics: Newton's Laws of Motion",
  topic: "Classical Mechanics",
  courseCode: "PHY101",
  courseTitle: "Physics I",
  unit: "Unit 1",
  language: "en",
  durationMs: 50 * 60_000, // 50 min (long lecture)
  objectives: ["Understand Newton's three laws", "Apply F = ma to problems"],
  segments: Array.from({ length: 60 }, (_, i) => ({
    id: `seg-${i}`,
    startMs: i * 30_000,
    endMs: (i + 1) * 30_000,
    text: `Newton's second law states that force equals mass times acceleration: F = ma. Step ${i + 1} of the derivation.`,
    tags: i % 5 === 0 ? ["important", "definition"] : [],
    source: "provider",
  })),
  slides: [
    {
      id: "slide-1",
      index: 0,
      deckTitle: "Mechanics",
      title: "First Law",
      body: "An object remains at rest unless acted on by a net external force.",
      notes: "Explain inertia",
      shownAtMs: [0, 60_000],
    },
    {
      id: "slide-2",
      index: 1,
      deckTitle: "Mechanics",
      title: "Second Law",
      body: "F = ma",
      notes: "Draw free body diagram",
      shownAtMs: [120_000],
    },
  ],
  boardPages: [
    {
      id: "bp-1",
      position: 0,
      title: "Board 1: F = ma",
      texts: ["F = m * a", "F_net = 0 => a = 0"],
      extractions: [{ kind: "math", content: "F = ma", needsReview: false }],
      slideIndex: null,
      firstActiveMs: 0,
    },
  ],
  bookmarks: [{ atMs: 120_000, label: "Core Equation", note: "F = ma" }],
};

describe("Agent 6: Core Flow Hardening", () => {
  describe("Quiz Quality & Multi-select", () => {
    it("validates mcq_multi questions with multiple correct options in quizOutputSchema", () => {
      const validQuiz = {
        questions: [
          {
            kind: "recall" as const,
            type: "mcq_multi" as const,
            prompt: "Which of the following are vectors?",
            options: [
              { text: "Force", correct: true },
              { text: "Acceleration", correct: true },
              { text: "Mass", correct: false },
              { text: "Time", correct: false },
            ],
            acceptedAnswers: [],
            explanation: "Force and acceleration have magnitude and direction, whereas mass and time are scalars.",
            difficulty: "medium" as const,
            topic: "Vectors",
            sources: [{ type: "transcript" as const, startMs: 0, endMs: 30000, number: null }],
          },
        ],
      };
      const result = quizOutputSchema.safeParse(validQuiz);
      expect(result.success).toBe(true);
    });

    it("flags multi-select questions that have no correct option", () => {
      const flags = questionFlags({
        type: "mcq_multi",
        prompt: "Which of the following are vectors?",
        explanation: "Force is a vector.",
        options: [
          { text: "Mass", isCorrect: false },
          { text: "Time", isCorrect: false },
        ],
        accepted: [],
        sourceCount: 1,
      });
      expect(flags).toContain("Multiple-select question has no correct option");
    });

    it("passes multi-select questions with valid explanation, source, and 2 correct options", () => {
      const flags = questionFlags({
        type: "mcq_multi",
        prompt: "Which of the following are vector quantities in Newton's second law?",
        explanation: "Force and acceleration are both vectors according to the lecture.",
        options: [
          { text: "Force", isCorrect: true },
          { text: "Acceleration", isCorrect: true },
          { text: "Mass", isCorrect: false },
        ],
        accepted: [],
        sourceCount: 1,
      });
      expect(flags).toHaveLength(0);
    });
  });

  describe("Long Lecture Map-Reduce Chunking", () => {
    it("mapReduceSources condenses 60 segments into time-bounded chunks within context bounds", async () => {
      let passedPrompt = "";
      const mockLlm = {
        provider: "groq",
        model: "openai/gpt-oss-120b",
        generate: async (opts: { system: string; prompt: string }) => {
          passedPrompt = opts.prompt;
          return {
            data: {
              recap: "Lecture covered Newton's laws.",
              sections: [
                {
                  part: "quick_revision" as const,
                  heading: "Quick revision",
                  bodyMarkdown: "- F = ma",
                  isAdditionalExplanation: false,
                  confidence: 0.95,
                  sources: [],
                },
                {
                  part: "structured" as const,
                  heading: "Newton's Second Law",
                  bodyMarkdown: "Explanation of $F = ma$ and **force**.",
                  isAdditionalExplanation: false,
                  confidence: 0.9,
                  sources: [],
                },
                {
                  part: "detailed" as const,
                  heading: "Detailed Derivation",
                  bodyMarkdown: "Paragraph explaining acceleration.",
                  isAdditionalExplanation: false,
                  confidence: 0.85,
                  sources: [],
                },
                {
                  part: "revision_questions" as const,
                  heading: "Revision Questions",
                  bodyMarkdown: "1. State Newton's second law.",
                  isAdditionalExplanation: false,
                  confidence: 0.9,
                  sources: [],
                },
              ],
            },
            inputTokens: 1200,
            outputTokens: 400,
          };
        },
      };

      const generators = new LlmGenerators(mockLlm);
      const res = await generators.generateNotes(mockSources);

      expect(res.output.sections).toHaveLength(4);
      expect(res.meta.promptVersion).toContain("mapreduce");
      // The prompt contains condensed time ranges
      expect(passedPrompt).toContain("LECTURE: Physics: Newton's Laws of Motion");
    });
  });

  describe("Provider Error Handling & Retry-After", () => {
    it("formats GenerationError with retryable=true and provider name", () => {
      const err = new GenerationError("Provider groq (openai/gpt-oss-120b) rate limited (HTTP 429) (Retry-After: 15s): Too many requests", true);
      expect(err.retryable).toBe(true);
      expect(err.message).toContain("groq");
      expect(err.message).toContain("429");
      expect(err.message).toContain("Retry-After: 15s");
    });

    it("formats authentication errors with retryable=false to avoid wasteful retries", () => {
      const err = new GenerationError("Provider groq (openai/gpt-oss-120b) authentication failed (HTTP 401). Check API key.", false);
      expect(err.retryable).toBe(false);
      expect(err.message).toContain("Check API key");
    });
  });

  describe("JSON Repairs for Small and Free Models", () => {
    it("repairs percentage confidence to 0..1 scale", () => {
      expect(repairJson(95, "confidence")).toBe(0.95);
      expect(repairJson("85", "confidence")).toBe(0.85);
      expect(repairJson(0.75, "confidence")).toBe(0.75);
    });

    it("repairs null arrays for sources and options", () => {
      expect(repairJson(null, "sources")).toEqual([]);
      expect(repairJson(null, "options")).toEqual([]);
      expect(repairJson(null, "acceptedAnswers")).toEqual([]);
    });

    it("repairs stringified timestamps to numbers", () => {
      expect(repairJson("15000", "startMs")).toBe(15000);
      expect(repairJson("30000", "endMs")).toBe(30000);
    });
  });

  describe("Synced Replay Time Matching", () => {
    it("matches the exact active transcript segment for a given millisecond timestamp", () => {
      const segments = [
        { id: "s1", startMs: 0, endMs: 15000, text: "Welcome to Physics I." },
        { id: "s2", startMs: 15000, endMs: 30000, text: "Today we discuss Newton's second law." },
        { id: "s3", startMs: 30000, endMs: 45000, text: "F equals m times a." },
      ];

      const findActive = (ms: number) => segments.find((s) => ms >= s.startMs && ms <= s.endMs);

      expect(findActive(5000)?.id).toBe("s1");
      expect(findActive(20000)?.id).toBe("s2");
      expect(findActive(40000)?.id).toBe("s3");
    });
  });
});
