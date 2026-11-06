import { formatClock, formatDuration } from "@/lib/format";
import { PROMPT_VERSIONS } from "./prompts";
import type {
  GeneratedSourceRef,
  GenerationMeta,
  LectureNotesGenerator,
  LectureQa,
  LectureSources,
  NotesOutput,
  QaOutput,
  QuizGenerator,
  QuizOutput,
  SourceSegment,
  StudyAidsGenerator,
  StudyAidsOutput,
} from "./types";

/**
 * Offline, deterministic "extractive" generator. It does not invent anything: every line comes
 * from the transcript, slides or whiteboard text of this lecture, reorganised into the four-part
 * notes format and a practice quiz. Used when no LLM provider is configured (and in tests).
 * Output is labelled as extractive so faculty know to polish it before sending.
 */

const STOP = new Set(
  "a an the and or but if of to in on at by for with from into onto as is are was were be been being this that these those it its we you they he she i our your their there here then than so such can could will would should may might must do does did done have has had not no yes very just also only about over under again more most less least each every all any some one two three what which who whom whose when where why how let lets let's okay ok right now today now going go get got see look like say said use used using thing things kind sort really basically actually because therefore".split(" "),
);

const meta = (task: keyof typeof PROMPT_VERSIONS): GenerationMeta => ({ provider: "extractive", model: null, promptVersion: `${PROMPT_VERSIONS[task]}-extractive`, isMock: true });

const clean = (t: string) => t.replace(/\[mock transcription\][^.]*\.?/gi, "").replace(/\s+/g, " ").trim();
const sentences = (t: string) => clean(t).split(/(?<=[.?!])\s+(?=[A-Z0-9“"(])/).map((s) => s.trim()).filter((s) => s.length > 12);
const words = (t: string) => t.toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const trimEnd = (s: string) => s.replace(/[\s,;:]+$/, "").replace(/\.$/, "");
const tRef = (s: { startMs: number; endMs: number }): GeneratedSourceRef => ({ type: "transcript", startMs: s.startMs, endMs: s.endMs, number: null });
const slideRef = (index: number): GeneratedSourceRef => ({ type: "slide", startMs: null, endMs: null, number: index + 1 });
const boardRef = (position: number): GeneratedSourceRef => ({ type: "board", startMs: null, endMs: null, number: position + 1 });

function keywords(texts: string[], n: number) {
  const freq = new Map<string, number>();
  for (const t of texts) for (const w of words(t)) freq.set(w, (freq.get(w) ?? 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, n).map(([w]) => w);
}

/** Most frequent 2–3 word phrase (no stop words), e.g. "binary search tree". */
function topPhrase(texts: string[], exclude: Set<string>) {
  const count = new Map<string, number>();
  for (const t of texts) {
    const toks = t.toLowerCase().match(/[a-z][a-z0-9'-]+/g) ?? [];
    for (let n = 3; n >= 2; n--) {
      for (let i = 0; i + n <= toks.length; i++) {
        const gram = toks.slice(i, i + n);
        if (gram.some((w) => STOP.has(w) || w.length < 3)) continue;
        const k = gram.join(" ");
        count.set(k, (count.get(k) ?? 0) + 1);
      }
    }
  }
  // Only phrases the teacher actually repeated make good headings; prefer longer ones.
  const best = [...count.entries()]
    .filter(([k, c]) => c >= 2 && !exclude.has(k))
    .sort((a, b) => b[1] * b[0].split(" ").length - a[1] * a[0].split(" ").length || b[0].length - a[0].length)[0];
  return best ? best[0] : null;
}

type Topic = { heading: string; slide?: LectureSources["slides"][number]; page?: LectureSources["boardPages"][number]; segments: SourceSegment[] };

/** Split the lecture into topics using slide changes, then board pages, then time windows. */
function topics(src: LectureSources): Topic[] {
  const segs = src.segments.filter((s) => clean(s.text));
  const shows = src.slides.flatMap((s) => s.shownAtMs.map((at) => ({ at, slide: s }))).sort((a, b) => a.at - b.at);
  if (shows.length) {
    const out: Topic[] = [];
    const before = segs.filter((s) => s.startMs < shows[0].at);
    if (before.length) out.push({ heading: "Introduction", segments: before });
    shows.forEach((sh, i) => {
      const end = shows[i + 1]?.at ?? Infinity;
      const inWin = segs.filter((s) => s.startMs >= sh.at && s.startMs < end);
      const existing = out.find((t) => t.slide?.id === sh.slide.id);
      if (existing) existing.segments.push(...inWin);
      else out.push({ heading: sh.slide.title ?? `Slide ${sh.slide.index + 1}`, slide: sh.slide, segments: inWin });
    });
    return out.filter((t) => t.segments.length || t.slide?.body);
  }
  if (src.slides.length && !segs.length) {
    return src.slides.map((s) => ({ heading: s.title ?? `Slide ${s.index + 1}`, slide: s, segments: [] }));
  }
  const pages = [...src.boardPages].sort((a, b) => a.firstActiveMs - b.firstActiveMs).filter((p, i) => i === 0 || p.firstActiveMs > 0);
  if (pages.length > 1) {
    return pages
      .map((p, i) => {
        const end = pages[i + 1]?.firstActiveMs ?? Infinity;
        return { heading: p.title && !/^Page \d+$/.test(p.title) ? p.title : `Part ${i + 1}`, page: p, segments: segs.filter((s) => s.startMs >= p.firstActiveMs && s.startMs < end) };
      })
      .filter((t) => t.segments.length || t.page?.texts.length);
  }
  // ~8-minute windows (merged until each has enough content), titled by their most frequent phrase.
  const out: Topic[] = [];
  const WINDOW = 8 * 60_000;
  for (const s of segs) {
    const idx = Math.floor(s.startMs / WINDOW);
    (out[idx] ??= { heading: "", segments: [] }).segments.push(s);
  }
  const compact: Topic[] = [];
  for (const t of out.filter(Boolean)) {
    const prev = compact.at(-1);
    if (prev && (prev.segments.length < 2 || t.segments.length < 2)) prev.segments.push(...t.segments);
    else compact.push(t);
  }
  const used = new Set<string>();
  compact.forEach((t, i) => {
    const phrase = topPhrase(t.segments.map((s) => s.text), used);
    if (phrase) {
      t.heading = cap(phrase);
      used.add(phrase);
      return;
    }
    // No repeated phrase: name the topic after the opening words of its key sentence.
    const key = t.segments.find((s) => s.tags.length) ?? t.segments[0];
    const first = key ? (sentences(key.text)[0] ?? clean(key.text)) : "";
    const words6 = first.replace(/[.?!]+$/, "").split(/\s+/).slice(0, 6);
    t.heading = words6.length ? cap(words6.join(" ")) + (first.split(/\s+/).length > 6 ? "…" : "") : `Part ${i + 1}`;
  });
  if (compact.length && pages[0]) compact[0].page = pages[0];
  return compact;
}

function tagged(src: LectureSources, ...tags: string[]) {
  return src.segments.filter((s) => s.tags.some((t) => tags.includes(t)) && clean(s.text));
}

function bullets(lines: string[]) {
  return [...new Set(lines.map((l) => trimEnd(l)).filter(Boolean))].map((l) => `- ${l}`).join("\n");
}

/** "A binary search tree is a …" → { term: "binary search tree", rest: "a …" } */
function splitDefinition(sentence: string) {
  const m = /^(?:so,?\s+|now,?\s+|and\s+)?(?:an?\s+|the\s+)?([A-Za-z][\w\s()'-]{2,48}?)\s+(?:is|are|means|refers to)\s+(.{12,})$/i.exec(trimEnd(sentence));
  if (!m) return null;
  const term = m[1].trim();
  if (words(term).length === 0 || term.split(" ").length > 6) return null;
  return { term, rest: trimEnd(m[2]) };
}

export class ExtractiveGenerators implements LectureNotesGenerator, QuizGenerator, LectureQa, StudyAidsGenerator {
  readonly parallel = true;
  async generateStudyAids(src: LectureSources): Promise<{ output: StudyAidsOutput; meta: GenerationMeta }> {
    const glossary: StudyAidsOutput["glossary"] = [];
    const seen = new Set<string>();
    const ordered = [...src.segments.filter((s) => s.tags.includes("definition")), ...src.segments.filter((s) => !s.tags.includes("definition"))];
    for (const s of ordered) {
      for (const sentence of sentences(s.text)) {
        const d = splitDefinition(sentence);
        if (!d) continue;
        const key = d.term.toLowerCase();
        if (seen.has(key) || /^(this|that|it|there|which|what)\b/i.test(d.term)) continue;
        seen.add(key);
        glossary.push({ term: cap(d.term), definition: cap(d.rest) + ".", sources: [tRef(s)] });
      }
    }
    for (const sl of src.slides) {
      for (const line of sl.body.split("\n")) {
        // Slide lines written as "Term: definition"
        const m = /^\s*([A-Z][\w\s-]{2,40}):\s+(.{8,})$/.exec(line);
        if (m && !seen.has(m[1].toLowerCase())) {
          seen.add(m[1].toLowerCase());
          glossary.push({ term: m[1].trim(), definition: trimEnd(m[2]) + ".", sources: [slideRef(sl.index)] });
        }
      }
    }
    const flashcards: StudyAidsOutput["flashcards"] = glossary.slice(0, 10).map((g) => ({ front: `What is meant by “${g.term}”?`, back: g.definition, sources: g.sources }));
    for (const s of src.segments.filter((x) => x.tags.some((t) => t === "exam" || t === "important"))) {
      const first = sentences(s.text)[0];
      if (!first || flashcards.length >= 15) continue;
      const kw = keywords([first], 3);
      flashcards.push({ front: `Key point: ${kw.length ? kw.join(", ") : "from class"} — what did the teacher say?`, back: first, sources: [tRef(s)] });
    }
    for (const s of src.segments.filter((x) => x.tags.includes("example"))) {
      if (flashcards.length >= 15) break;
      flashcards.push({ front: "Recall the example from class", back: clean(s.text), sources: [tRef(s)] });
    }
    return { output: { glossary: glossary.slice(0, 20), flashcards }, meta: meta("aids") };
  }

  async generateNotes(src: LectureSources): Promise<{ output: NotesOutput; meta: GenerationMeta }> {
    const tps = topics(src);
    const important = tagged(src, "important", "exam", "definition");
    const allText = src.segments.map((s) => s.text);
    const firstSentence = (s: SourceSegment) => sentences(s.text)[0] ?? clean(s.text);

    // 1. Quick revision
    const quick: string[] = [];
    for (const s of important) quick.push(firstSentence(s));
    for (const b of src.bookmarks) quick.push(b.label);
    for (const t of tps) if (t.slide?.body) quick.push(`${t.heading}: ${t.slide.body.split("\n")[0].trim()}`);
    if (quick.length < 5) for (const t of tps) for (const s of t.segments.slice(0, 2)) quick.push(firstSentence(s));
    const quickRefs = important.slice(0, 8).map(tRef);

    // 2. Structured + 3. Detailed, per topic
    const structured: NotesOutput["sections"] = [];
    const detailed: NotesOutput["sections"] = [];
    for (const t of tps) {
      const refs: GeneratedSourceRef[] = [];
      if (t.slide) refs.push(slideRef(t.slide.index));
      if (t.page) refs.push(boardRef(t.page.position));
      if (t.segments.length) refs.push({ type: "transcript", startMs: t.segments[0].startMs, endMs: t.segments.at(-1)!.endMs, number: null });

      const parts: string[] = [];
      if (t.slide?.body) parts.push(t.slide.body.split("\n").map((l) => `${l.startsWith("  ") ? "  " : ""}- ${l.trim()}`).join("\n"));
      const defs = t.segments.filter((s) => s.tags.includes("definition"));
      const examples = t.segments.filter((s) => s.tags.includes("example"));
      const keyPts = t.segments.filter((s) => s.tags.some((x) => x === "important" || x === "exam"));
      if (defs.length) parts.push(`**Definitions**\n${bullets(defs.map(firstSentence))}`);
      const points = (keyPts.length ? keyPts : t.segments.filter((s) => !s.tags.includes("definition") && !s.tags.includes("example"))).slice(0, 6);
      if (points.length) parts.push(`**Key points**\n${bullets(points.map(firstSentence))}`);
      if (examples.length) parts.push(`**Examples from class**\n${bullets(examples.map((s) => clean(s.text)))}`);
      const board = [...(t.page?.texts ?? []), ...(t.page?.extractions.filter((e) => !e.needsReview).map((e) => e.content) ?? [])];
      if (board.length) parts.push(`**On the board**\n${bullets(board)}`);
      if (t.slide?.notes) parts.push(`**Teacher's notes**\n${t.slide.notes}`);
      if (parts.length) structured.push({ part: "structured", heading: t.heading, bodyMarkdown: parts.join("\n\n"), isAdditionalExplanation: false, confidence: 0.7, sources: refs });

      if (t.segments.length) {
        const paras: string[] = [];
        for (let i = 0; i < t.segments.length; i += 4) {
          paras.push(t.segments.slice(i, i + 4).map((s) => clean(s.text)).filter(Boolean).join(" "));
        }
        detailed.push({ part: "detailed", heading: t.heading, bodyMarkdown: paras.filter(Boolean).join("\n\n"), isAdditionalExplanation: false, confidence: 0.75, sources: refs });
      }
    }

    // 4. Revision questions
    const qs: string[] = [];
    for (const s of tagged(src, "definition")) {
      const d = splitDefinition(firstSentence(s));
      if (d) qs.push(`What is meant by “${d.term}”?`);
    }
    for (const s of tagged(src, "exam", "important")) qs.push(`Explain: ${trimEnd(firstSentence(s))}.`);
    for (const t of tps) if (!/^(Introduction|Part \d+)$/.test(t.heading)) qs.push(`Explain “${t.heading}” as discussed in class.`);
    for (const o of src.objectives) qs.push(`Can you ${o.charAt(0).toLowerCase() + o.slice(1)}?`);

    const sections: NotesOutput["sections"] = [
      { part: "quick_revision", heading: "Quick revision", bodyMarkdown: bullets(quick.slice(0, 10)) || "- (No key points captured)", isAdditionalExplanation: false, confidence: 0.7, sources: quickRefs },
      ...(structured.length ? structured : [{ part: "structured" as const, heading: src.title, bodyMarkdown: bullets(allText.slice(0, 8).map((t) => sentences(t)[0] ?? t)), isAdditionalExplanation: false, confidence: 0.5, sources: [] }]),
      ...(detailed.length ? detailed : [{ part: "detailed" as const, heading: src.title, bodyMarkdown: "Not enough transcript was captured to write a detailed explanation.", isAdditionalExplanation: false, confidence: 0.2, sources: [] }]),
      { part: "revision_questions", heading: "Revision questions", bodyMarkdown: [...new Set(qs)].slice(0, 8).map((q, i) => `${i + 1}. ${q}`).join("\n") || "1. Summarise the main idea of this lecture.", isAdditionalExplanation: false, confidence: 0.65, sources: [] },
    ];

    // Only name proper topic phrases in the recap, not sentence-fragment headings.
    const topicList = tps.map((t) => t.heading).filter((h) => !/^(Introduction|Part \d+)$/.test(h) && !h.endsWith("…") && h.split(" ").length <= 6).slice(0, 5);
    const lead = important[0] ? ` Key idea: ${trimEnd(firstSentence(important[0]))}.` : "";
    const recap = `This ${formatDuration(src.durationMs)} lecture on ${src.title}${topicList.length ? ` covered ${topicList.join(", ")}` : ""}.${lead} Notes, the slides and board pages, and a practice quiz are below.`;
    return { output: { recap, sections }, meta: meta("notes") };
  }

  async generateQuiz(src: LectureSources, opts: { count: number; avoid?: string[] }): Promise<{ output: QuizOutput; meta: GenerationMeta }> {
    const avoid = new Set((opts.avoid ?? []).map((q) => q.toLowerCase()));
    const out: QuizOutput["questions"] = [];
    const push = (q: QuizOutput["questions"][number]) => {
      if (out.length < opts.count && !avoid.has(q.prompt.toLowerCase()) && !out.some((x) => x.prompt === q.prompt)) out.push(q);
    };
    // Topic labels match the notes' topic headings so students' breakdown lines up with the notes.
    const segTopic = new Map<string, string>();
    for (const t of topics(src)) for (const s of t.segments) segTopic.set(s.id, /^(Introduction|Part \d+)$/.test(t.heading) ? src.title : t.heading);
    const topicOf = (s: SourceSegment) => segTopic.get(s.id) ?? src.title;

    const candidates = [...tagged(src, "definition", "exam", "important"), ...src.segments.filter((s) => !s.tags.length)].filter((s) => clean(s.text));
    const defs = candidates.flatMap((s) => sentences(s.text).map((t) => ({ seg: s, d: splitDefinition(t), text: t }))).filter((x) => x.d);

    // Recall – MCQ from definitions with distractors from other definitions/slide text.
    const restPool = [...new Set([...defs.map((x) => x.d!.rest), ...src.slides.flatMap((s) => s.body.split("\n").map((l) => trimEnd(l.trim())))].filter((r) => r.length > 12 && r.length < 160))];
    for (const x of defs) {
      const distractors = restPool.filter((r) => r !== x.d!.rest && !r.toLowerCase().includes(x.d!.term.toLowerCase())).slice(0, 3);
      if (distractors.length < 3) continue;
      const correctIdx = (x.d!.term.length + out.length) % 4;
      const opts4 = [...distractors];
      opts4.splice(correctIdx, 0, x.d!.rest);
      push({
        kind: "recall",
        type: "mcq_single",
        prompt: `According to the lecture, which statement best describes “${x.d!.term}”?`,
        options: opts4.map((t, i) => ({ text: cap(t), correct: i === correctIdx })),
        acceptedAnswers: [],
        explanation: `In class: “${trimEnd(x.text)}.” (${formatClock(x.seg.startMs)})`,
        difficulty: "easy",
        topic: topicOf(x.seg),
        sources: [tRef(x.seg)],
      });
      if (out.filter((q) => q.kind === "recall").length >= 2) break;
    }

    // Recall/apply – fill in the blank on a key term.
    const kw = keywords(src.segments.map((s) => s.text), 25);
    const blankFrom = (s: SourceSegment, kind: "recall" | "apply") => {
      for (const sentence of sentences(s.text)) {
        const term = kw.find((k) => new RegExp(`\\b${k}\\b`, "i").test(sentence));
        if (!term || sentence.length < 30 || sentence.length > 220) continue;
        push({
          kind,
          type: "fill_blank",
          prompt: `Fill in the blank: ${sentence.replace(new RegExp(`\\b${term}\\b`, "i"), "_____")}`,
          options: [],
          acceptedAnswers: [term],
          explanation: `The teacher said: “${trimEnd(sentence)}.” (${formatClock(s.startMs)})`,
          difficulty: kind === "apply" ? "medium" : "easy",
          topic: topicOf(s),
          sources: [tRef(s)],
        });
        return true;
      }
      return false;
    };
    for (const s of tagged(src, "example")) if (blankFrom(s, "apply")) break;
    for (const s of candidates) {
      if (out.length >= opts.count - 2) break;
      blankFrom(s, "recall");
    }

    // True/false – a statement from the lecture, sometimes with a meaning-flipping swap.
    const SWAPS: [RegExp, string][] = [[/\bsmaller\b/i, "larger"], [/\blarger\b/i, "smaller"], [/\bleft\b/i, "right"], [/\bright\b/i, "left"], [/\bincrease(s)?\b/i, "decrease$1"], [/\bdecrease(s)?\b/i, "increase$1"], [/\balways\b/i, "never"], [/\bbefore\b/i, "after"], [/\bmore\b/i, "less"], [/\bminimum\b/i, "maximum"], [/\bmaximum\b/i, "minimum"]];
    for (const s of candidates) {
      if (out.length >= opts.count - 1) break;
      const sentence = sentences(s.text).find((t) => t.length > 30 && t.length < 200);
      if (!sentence) continue;
      const swap = SWAPS.find(([re]) => re.test(sentence));
      const isFalse = !!swap && out.length % 2 === 0;
      const statement = isFalse ? sentence.replace(swap![0], swap![1]) : sentence;
      push({
        kind: "recall",
        type: "true_false",
        prompt: `True or false: ${trimEnd(statement)}.`,
        options: [{ text: "True", correct: !isFalse }, { text: "False", correct: isFalse }],
        acceptedAnswers: [],
        explanation: `${isFalse ? "False." : "True."} In class: “${trimEnd(sentence)}.” (${formatClock(s.startMs)})`,
        difficulty: "medium",
        topic: topicOf(s),
        sources: [tRef(s)],
      });
    }

    // Explain why – short answer with the key points the teacher gave.
    const why = candidates.find((s) => /\b(because|so that|which means|therefore|that's why|this is why)\b/i.test(s.text)) ?? tagged(src, "exam", "important")[0] ?? candidates[0];
    if (why) {
      const sentence = sentences(why.text)[0] ?? clean(why.text);
      push({
        kind: "explain",
        type: "short_answer",
        prompt: `Explain in your own words: ${trimEnd(sentence)}. Why is this the case?`,
        options: [],
        acceptedAnswers: keywords([why.text], 4),
        explanation: `Key points from class: “${clean(why.text)}” (${formatClock(why.startMs)})`,
        difficulty: "hard",
        topic: topicOf(why),
        sources: [tRef(why)],
      });
    }
    return { output: { questions: out.length ? out : [] }, meta: meta("quiz") };
  }

  async answer(src: LectureSources, question: string): Promise<{ output: QaOutput; meta: GenerationMeta }> {
    const q = new Set(words(question));
    const score = (text: string) => words(text).reduce((a, w) => a + (q.has(w) ? 1 : 0), 0);
    const ranked = src.segments
      .map((s) => ({ s, score: score(s.text) + (s.tags.length ? 0.5 : 0) }))
      .filter((x) => x.score >= 1)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .sort((a, b) => a.s.startMs - b.s.startMs);
    const slides = src.slides.map((sl) => ({ sl, score: score(`${sl.title ?? ""} ${sl.body} ${sl.notes ?? ""}`) })).filter((x) => x.score >= 1).sort((a, b) => b.score - a.score).slice(0, 1);
    if (!ranked.length && !slides.length) {
      return { output: { answered: false, answer: "This doesn't seem to be covered in the lecture. Use “Ask the teacher” to send your question to your teacher.", sources: [] }, meta: meta("qa") };
    }
    const parts = ranked.map((x) => `At ${formatClock(x.s.startMs)} the teacher said: “${clean(x.s.text)}”`);
    for (const x of slides) parts.push(`Slide ${x.sl.index + 1}${x.sl.title ? ` (“${x.sl.title}”)` : ""}: ${x.sl.body.split("\n").slice(0, 3).join("; ")}`);
    return {
      output: {
        answered: true,
        answer: `Here's what the lecture says about this:\n\n${parts.join("\n\n")}`,
        sources: [...ranked.map((x) => tRef(x.s)), ...slides.map((x) => slideRef(x.sl.index))],
      },
      meta: meta("qa"),
    };
  }
}

