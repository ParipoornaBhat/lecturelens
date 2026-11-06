import { describe, expect, it } from "vitest";
import { ExtractiveGenerators } from "@/lib/ai/generation/extractive";
import { notesOutputSchema, quizOutputSchema, type LectureSources } from "@/lib/ai/generation/types";
import { csv } from "@/server/services/analytics";
import { gradeQuestion } from "@/server/services/learning";
import { questionFlags } from "@/server/services/processing";

const src: LectureSources = {
  lectureId: "l1",
  title: "Binary search trees",
  topic: null,
  courseCode: "CS201",
  courseTitle: "Data Structures",
  unit: null,
  language: "en",
  durationMs: 40 * 60_000,
  objectives: ["State the BST invariant"],
  segments: [
    { id: "s1", startMs: 10_000, endMs: 20_000, text: "A binary search tree is a binary tree where left keys are smaller and right keys are larger.", tags: ["definition"], source: "provider" },
    { id: "s2", startMs: 60_000, endMs: 70_000, text: "Searching follows one path from the root, so it takes time proportional to the height.", tags: ["exam"], source: "provider" },
    { id: "s3", startMs: 400_000, endMs: 410_000, text: "A heap is a complete binary tree that satisfies the heap property.", tags: ["definition"], source: "provider" },
    { id: "s4", startMs: 700_000, endMs: 710_000, text: "For example, inserting 42 into the tree places it as a leaf on the right side.", tags: ["example"], source: "provider" },
    { id: "s5", startMs: 900_000, endMs: 910_000, text: "Balanced trees keep the height logarithmic because rotations restore the shape after inserts.", tags: [], source: "provider" },
  ],
  slides: [
    { id: "sl1", index: 0, deckTitle: "Deck", title: "BST basics", body: "Ordered binary tree\n  Left smaller, right larger", notes: "Stress the invariant", shownAtMs: [5_000] },
    { id: "sl2", index: 1, deckTitle: "Deck", title: "Heaps", body: "Complete binary tree with heap order", notes: null, shownAtMs: [380_000] },
  ],
  boardPages: [{ id: "p1", position: 0, title: "Page 1", texts: ["50 → 30, 70"], extractions: [], slideIndex: null, firstActiveMs: 0 }],
  bookmarks: [{ atMs: 60_000, label: "Exam point", note: null }],
};

describe("extractive generator (offline, lecture-only)", () => {
  const g = new ExtractiveGenerators();

  it("produces valid four-part notes using only lecture material, with sources", async () => {
    const { output, meta } = await g.generateNotes(src);
    expect(notesOutputSchema.safeParse(output).success).toBe(true);
    expect(meta.isMock).toBe(true);
    const parts = new Set(output.sections.map((s) => s.part));
    expect([...parts]).toEqual(expect.arrayContaining(["quick_revision", "structured", "detailed", "revision_questions"]));
    // Topics follow the slides that were shown.
    expect(output.sections.filter((s) => s.part === "structured").map((s) => s.heading)).toEqual(["BST basics", "Heaps"]);
    expect(output.sections.find((s) => s.heading === "BST basics")?.sources.some((r) => r.type === "slide")).toBe(true);
    expect(output.sections.every((s) => !s.isAdditionalExplanation)).toBe(true);
    expect(output.recap).toContain("Binary search trees");
    // Nothing outside the lecture: every structured bullet comes from a segment, slide or board text.
    const corpus = [...src.segments.map((s) => s.text), ...src.slides.flatMap((s) => [s.title, s.body, s.notes]), ...src.boardPages.flatMap((p) => p.texts)].join(" ").toLowerCase();
    for (const line of output.sections.filter((s) => s.part === "structured").flatMap((s) => s.bodyMarkdown.split("\n")).filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim().toLowerCase())) {
      expect(corpus).toContain(line.slice(0, 20));
    }
  });

  it("builds a 5-question quiz mixing recall, apply and explain", async () => {
    const { output } = await g.generateQuiz(src, { count: 5 });
    expect(quizOutputSchema.safeParse(output).success).toBe(true);
    expect(output.questions.length).toBeGreaterThanOrEqual(3);
    expect(output.questions.length).toBeLessThanOrEqual(5);
    expect(new Set(output.questions.map((q) => q.kind)).size).toBeGreaterThanOrEqual(2);
    for (const q of output.questions.filter((q) => q.type === "mcq_single" || q.type === "true_false")) {
      expect(q.options.filter((o) => o.correct)).toHaveLength(1);
    }
    expect(output.questions.every((q) => q.sources.length > 0 && q.explanation.length > 0)).toBe(true);
  });

  it("does not repeat questions it was told to avoid", async () => {
    const first = await g.generateQuiz(src, { count: 5 });
    const second = await g.generateQuiz(src, { count: 5, avoid: first.output.questions.map((q) => q.prompt) });
    const firstPrompts = new Set(first.output.questions.map((q) => q.prompt));
    expect(second.output.questions.some((q) => firstPrompts.has(q.prompt))).toBe(false);
  });

  it("answers questions from the transcript, and admits when something wasn't covered", async () => {
    const yes = await g.answer(src, "Why does search time depend on the height?");
    expect(yes.output.answered).toBe(true);
    expect(yes.output.answer).toContain("proportional to the height");
    const no = await g.answer(src, "Explain quantum entanglement");
    expect(no.output.answered).toBe(false);
  });
});

describe("grading", () => {
  const opts = [{ id: "a", isCorrect: false }, { id: "b", isCorrect: true }];
  it("grades objective questions and applies negative marks", () => {
    expect(gradeQuestion({ type: "mcq_single", marks: 2, negativeMarks: 0.5, answerSpec: null }, opts, { questionId: "q", optionId: "b" })).toEqual({ correct: true, awarded: 2 });
    expect(gradeQuestion({ type: "mcq_single", marks: 2, negativeMarks: 0.5, answerSpec: null }, opts, { questionId: "q", optionId: "a" })).toEqual({ correct: false, awarded: -0.5 });
    expect(gradeQuestion({ type: "mcq_single", marks: 1, negativeMarks: 0, answerSpec: null }, opts, undefined).correct).toBe(false);
  });
  it("accepts fill-in answers case- and punctuation-insensitively", () => {
    const q = { type: "fill_blank", marks: 1, negativeMarks: 0, answerSpec: { accepted: ["Height"] } };
    expect(gradeQuestion(q, [], { questionId: "q", text: " height. " }).correct).toBe(true);
    expect(gradeQuestion(q, [], { questionId: "q", text: "heights" }).correct).toBe(true);
    expect(gradeQuestion(q, [], { questionId: "q", text: "depth" }).correct).toBe(false);
  });
  it("auto-checks short answers against key points", () => {
    const q = { type: "short_answer", marks: 1, negativeMarks: 0, answerSpec: { accepted: ["height", "logarithmic", "rotation"] } };
    expect(gradeQuestion(q, [], { questionId: "q", text: "Rotations keep the height logarithmic" }).correct).toBe(true);
    expect(gradeQuestion(q, [], { questionId: "q", text: "Because of trees" }).correct).toBe(false);
  });
});

describe("quiz quality rules", () => {
  it("flags MCQs without exactly one correct answer, missing explanations and sources", () => {
    const flags = questionFlags({ type: "mcq_single", prompt: "Which is NOT true?", explanation: "", options: [{ text: "a", isCorrect: true }, { text: "b", isCorrect: true }, { text: "c", isCorrect: false }], accepted: [], sourceCount: 0 });
    expect(flags.join(" ")).toMatch(/exactly one correct/);
    expect(flags.join(" ")).toMatch(/Missing explanation/);
    expect(flags.join(" ")).toMatch(/No source/);
    expect(flags.join(" ")).toMatch(/Negative wording/);
  });
  it("passes a well-formed question", () => {
    expect(questionFlags({ type: "true_false", prompt: "True or false: x", explanation: "Because", options: [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }], accepted: [], sourceCount: 1 })).toEqual([]);
  });
});

describe("csv export", () => {
  it("quotes fields and neutralises spreadsheet formulas", () => {
    expect(csv([["a,b", 'say "hi"', "=HYPERLINK(1)", null, 3]])).toBe(`"a,b","say ""hi""","'=HYPERLINK(1)",,3`);
  });
});
