import "server-only";
import { ExtractiveGenerators } from "./extractive";
import { configuredModel, LlmGenerators } from "./llm";
import type {
  LectureNotesGenerator,
  LectureQa,
  QuizGenerator,
  StudyAidsGenerator,
  LectureSources,
} from "./types";

type Generators = LectureNotesGenerator &
  QuizGenerator &
  LectureQa &
  StudyAidsGenerator & {
    /** True when notes, quiz and study aids can be generated concurrently (hosted APIs, offline generator). */
    readonly parallel?: boolean;
  };

export class ChainedGenerators implements Generators {
  readonly parallel = true;
  constructor(
    private llmGen: LlmGenerators,
    private extractiveGen: ExtractiveGenerators = new ExtractiveGenerators(),
  ) {}

  async generateNotes(src: LectureSources) {
    try {
      return await this.llmGen.generateNotes(src);
    } catch {
      return await this.extractiveGen.generateNotes(src);
    }
  }

  async generateQuiz(src: LectureSources, opts: { count: number; avoid?: string[] }) {
    try {
      return await this.llmGen.generateQuiz(src, opts);
    } catch {
      return await this.extractiveGen.generateQuiz(src, opts);
    }
  }

  async generateStudyAids(src: LectureSources) {
    try {
      return await this.llmGen.generateStudyAids(src);
    } catch {
      return await this.extractiveGen.generateStudyAids(src);
    }
  }

  async answer(src: LectureSources, question: string) {
    try {
      return await this.llmGen.answer(src, question);
    } catch {
      return await this.extractiveGen.answer(src, question);
    }
  }
}

let cached: Generators | undefined;

/** Notes/quiz/Q&A generators for the configured provider chain (AI_TEXT_CHAIN). */
export function generators(): Generators {
  if (cached) return cached;
  const model = configuredModel();
  cached = model ? new ChainedGenerators(new LlmGenerators(model)) : new ExtractiveGenerators();
  return cached;
}

export function setGenerators(g: Generators | undefined) {
  cached = g;
}

export * from "./types";
export * from "./llm";
export * from "./extractive";
export * from "./translate";
