import { formatClock } from "@/lib/format";
import type { LectureSources } from "./types";

/**
 * Versioned prompts. Bump the version whenever the wording changes so generation runs can be
 * traced to the exact prompt that produced them (stored in ai_generation_runs.prompt_version).
 */
export const PROMPT_VERSIONS = { notes: "notes-v1", quiz: "quiz-v1", qa: "qa-v1", aids: "aids-v2" } as const;

const LANG: Record<string, string> = { en: "English", kn: "Kannada", "kn-en": "Kannada and English (the teacher switches between them)", hi: "Hindi" };

export const SYSTEM_GROUNDED = `You turn a recorded classroom lecture into study material for the students who attended (or missed) it.

Ground rules:
- Use ONLY the lecture material provided: the transcript of what the teacher said, the slide text and speaker notes, and the text read from the whiteboard. Do not add facts, examples, formulas or citations from outside the lecture.
- Follow the teacher's own order, terminology and examples.
- If something important is unclear or seems mis-transcribed, keep it out or phrase it cautiously and lower the confidence – never guess.
- If you add any explanation that goes beyond what was taught, put it in its own section with isAdditionalExplanation=true. Otherwise isAdditionalExplanation=false.
- Write all output in English. The lecture may mix Kannada and English; translate Kannada passages faithfully.
- Attach source references: transcript start/end times (milliseconds), slide numbers and whiteboard page numbers that support each section or question.`;

/** Compact, timestamped rendering of the lecture for the model. */
export function renderSources(src: LectureSources) {
  const lines: string[] = [];
  lines.push(`LECTURE: ${src.title}${src.topic ? ` — ${src.topic}` : ""}`);
  lines.push(`COURSE: ${src.courseCode} ${src.courseTitle}${src.unit ? ` · Unit: ${src.unit}` : ""}`);
  lines.push(`SPOKEN LANGUAGE: ${LANG[src.language] ?? src.language}`);
  if (src.objectives.length) lines.push(`LEARNING OBJECTIVES:\n${src.objectives.map((o) => `- ${o}`).join("\n")}`);
  if (src.slides.length) {
    lines.push("\nSLIDES (number · title · text · speaker notes · times shown):");
    for (const s of src.slides) {
      lines.push(`[Slide ${s.index + 1}] ${s.title ?? "(untitled)"}${s.shownAtMs.length ? ` (shown at ${s.shownAtMs.map((t) => `${t}ms`).join(", ")})` : ""}`);
      if (s.body) lines.push(s.body);
      if (s.notes) lines.push(`Speaker notes: ${s.notes}`);
    }
  }
  const boardText = src.boardPages.filter((p) => p.texts.length || p.extractions.length);
  if (boardText.length) {
    lines.push("\nWHITEBOARD (page · text written on the board):");
    for (const p of boardText) {
      lines.push(`[Board page ${p.position + 1}] ${p.title ?? ""}`);
      for (const t of p.texts) lines.push(`- ${t}`);
      for (const e of p.extractions) lines.push(`- (${e.kind}${e.needsReview ? ", unverified" : ""}) ${e.content}`);
    }
  }
  if (src.bookmarks.length) {
    lines.push("\nMOMENTS THE TEACHER MARKED AS IMPORTANT:");
    for (const b of src.bookmarks) lines.push(`- at ${b.atMs}ms: ${b.label}${b.note ? ` — ${b.note}` : ""}`);
  }
  lines.push("\nTRANSCRIPT (startMs–endMs [tags] text):");
  for (const s of src.segments) {
    lines.push(`${s.startMs}–${s.endMs}${s.tags.length ? ` [${s.tags.join(",")}]` : ""} ${s.text}`);
  }
  return lines.join("\n");
}

export function notesPrompt(src: LectureSources) {
  return `${renderSources(src)}

TASK: Write the lecture notes in four parts, in this order:
1. part="quick_revision": one section, 5–10 bullet points a student can read in two minutes.
2. part="structured": one section per topic the teacher covered, in teaching order, with headings, bullet points, definitions, bolded **key terms**, steps, KaTeX formulas ($formula$ inline or $$formula$$ on its own line) and the teacher's examples. Include "From the board:" points for any content written on the whiteboard/blackboard, linked to its board page source.
3. part="detailed": a fuller explanation of each topic in paragraphs, as the teacher explained it, with highlighted key terms and KaTeX formulas.
4. part="revision_questions": one section listing 5–8 questions a student should be able to answer after this lecture (no answers).
Also write a 2–4 sentence "recap" for the email sent to students (lecture duration was ${formatClock(src.durationMs)}).
Tags in the transcript mark passages the teacher flagged: definition, example, exam (exam-relevant), important – give these prominence.`;
}

/** First half of the notes for small models: recap, quick revision and revision questions. */
export function notesSummaryPrompt(src: LectureSources) {
  return `${renderSources(src)}

TASK: Write exactly two note sections plus a recap:
1. part="quick_revision", heading "Quick revision": 5–10 bullet points a student can read in two minutes.
2. part="revision_questions", heading "Revision questions": a numbered list of 5–8 questions a student should be able to answer after this lecture (no answers).
Also write a 2–4 sentence "recap" for the email to students (lecture duration was ${formatClock(src.durationMs)}).
Give prominence to passages tagged definition, example, exam or important.
Use at most 3 source references per section and set confidence between 0 and 1.`;
}

/** Second half of the notes for small models: topic-by-topic structured notes and explanations. */
export function notesTopicsPrompt(src: LectureSources) {
  return `${renderSources(src)}

TASK: Identify the 2–5 main topics the teacher covered, in teaching order. For EACH topic write two sections:
- part="structured": heading = the topic name; body = concise bullet points with definitions, steps, formulas (plain text or LaTeX between $…$) and the teacher's examples.
- part="detailed": heading = the same topic name; body = 1–2 short paragraphs explaining it as the teacher did.
Keep each body under 150 words. Give prominence to passages tagged definition, example, exam or important.
Use at most 3 source references per section and set confidence between 0 and 1.`;
}

export function quizPrompt(src: LectureSources, count: number, avoid: string[] = []) {
  return `${renderSources(src)}

TASK: Write a ${count}-question practice quiz answerable ONLY from this lecture:
- Mix the kinds: "recall" (remembering a fact or definition), "apply" (using the idea on a small new case taken from the teacher's examples), "explain" (explaining why).
- Prefer "mcq_single" (4 options, exactly one correct, plausible distractors drawn from the lecture), "mcq_multi" (multiple options correct for questions with multiple valid properties), and "true_false"; use "short_answer" for at most one "explain" question, with acceptedAnswers listing the key points expected.
- No trick wording, no ambiguity, no repeated questions, nothing that wasn't taught.
- Every question needs an explanation that cites the lecture, a difficulty and a short topic label.${avoid.length ? `\n- Do not repeat these existing questions:\n${avoid.map((q) => `  * ${q}`).join("\n")}` : ""}`;
}

export function qaPrompt(src: LectureSources, question: string) {
  return `${renderSources(src)}

A student asked about this lecture: """${question.slice(0, 1000)}"""

TASK: Answer in 2–6 sentences using only what was taught, quoting the teacher's explanation where helpful, with source references. If the lecture does not cover it, set answered=false and say briefly that it wasn't covered and suggest asking the teacher.`;
}

/** `compact` = fewer items and references, for local models where every output token costs time. */
export function studyAidsPrompt(src: LectureSources, compact = false) {
  return `${renderSources(src)}

TASK: Build revision aids from this lecture only:
- "glossary": ${compact ? "the key terms the teacher defined (up to 10)" : "every term the teacher defined or relied on (up to 20)"}, with a one-sentence definition in the teacher's words.
- "flashcards": ${compact ? "6–8" : "8–15"} cards. Front = a short question or term; back = the answer in one or two sentences. Cover definitions, key steps, exam-relevant points and the teacher's examples.
${compact ? "Attach one source reference to each item." : "Attach source references to each item."}`;
}

