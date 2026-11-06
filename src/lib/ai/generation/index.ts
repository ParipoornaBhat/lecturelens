import "server-only";
import { ExtractiveGenerators } from "./extractive";
import { configuredModel, LlmGenerators } from "./llm";
import type { LectureNotesGenerator, LectureQa, QuizGenerator, StudyAidsGenerator } from "./types";

type Generators = LectureNotesGenerator &
  QuizGenerator &
  LectureQa &
  StudyAidsGenerator & {
    /** True when notes, quiz and study aids can be generated concurrently (hosted APIs, offline generator). */
    readonly parallel?: boolean;
  };
let cached: Generators | undefined;

/** Notes/quiz/Q&A generators for the configured provider (LLM_PROVIDER). */
export function generators(): Generators {
  if (cached) return cached;
  const model = configuredModel();
  cached = model ? new LlmGenerators(model) : new ExtractiveGenerators();
  return cached;
}

export function setGenerators(g: Generators | undefined) {
  cached = g;
}

export * from "./types";
