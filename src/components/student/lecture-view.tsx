"use client";

import { cn } from "cn";
import {
  BookOpenText,
  CheckCircle2,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  ChevronLeft,
  ChevronRight,
  MessageCircleQuestion,
  Repeat,
  RotateCcw,
  Search,
  Shuffle,
  Send,
  Sparkles,
  Timer,
  User,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatDuration } from "@/lib/format";
import type { StudentLectureView } from "@/server/services/learning";
import { toggleSavedLectureAction } from "@/server/actions/manage";
import { Bookmark, BookmarkCheck } from "lucide-react";

type View = StudentLectureView;

const PARTS = [
  { kind: "quick_revision", label: "Quick revision" },
  { kind: "structured", label: "Notes" },
  { kind: "detailed", label: "Detailed explanation" },
  { kind: "revision_questions", label: "Revision questions" },
];

/** Shared student lecture page (personal email link, student portal, faculty preview). */
export function LectureView({ view, token }: { view: View; token?: string }) {
  const base = `/api/learn/${view.lecture.id}`;
  const headers = useMemo(() => {
    const h: Record<string, string> = {};
    if (token) h["X-Lecture-Token"] = token;
    return h;
  }, [token]);
  const media = (assetId: string) => (view.preview ? `/api/media/${assetId}` : `${base}/media/${assetId}${token ? `?t=${encodeURIComponent(token)}` : ""}`);

  const call = useCallback(
    async <T,>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> => {
      const res = await fetch(`${base}${path}`, {
        method: init.method ?? "GET",
        headers: { ...headers, ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
        credentials: "same-origin",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? "Something went wrong. Please try again.");
      return body.data as T;
    },
    [base, headers],
  );

  const l = view.lecture;
  const hasPages = view.boardPages.some((p) => p.snapshotAssetId) || view.decks.length > 0;

  return (
    <div className="min-h-screen bg-background">
      {view.preview && (
        <div className="sticky top-0 z-40 bg-info px-4 py-2 text-center text-sm text-white">Preview — this is how students will see this lecture. Quiz and questions are disabled here.</div>
      )}
      <header className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-3xl px-5 pt-5 pb-8">
          <p className="text-sm font-medium opacity-90">{l.institution} <span className="opacity-60">· {l.brand}</span></p>
          <p className="mt-6 font-mono text-sm opacity-80">{l.courseCode} · {l.courseTitle}</p>
          <h1 className="mt-1 text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">{l.title}</h1>
          {!token && !view.preview && <SaveButton lectureId={l.id} initial={view.saved} />}
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm opacity-85">
            {l.faculty && <span className="flex items-center gap-1.5"><User className="size-4" /> {l.faculty}</span>}
            <span className="flex items-center gap-1.5"><Clock className="size-4" /> {formatDate(l.date)} · {formatDuration(l.durationMs)}</span>
          </div>
        </div>
      </header>

      <nav className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl gap-1 overflow-x-auto px-3 py-2 text-sm">
          {[
            ["notes", "Notes", BookOpenText],
            ...(view.flashcards.length || view.glossary.length ? [["revise", "Revise", Repeat]] : []),
            ...(hasPages ? [["pages", "Slides & board", Layers]] : []),
            ...(view.quiz ? [["quiz", "Quiz", GraduationCap]] : []),
            ["ask", "Ask", MessageCircleQuestion],
          ].map(([id, label, Icon]) => {
            const I = Icon as typeof BookOpenText;
            return (
              <a key={id as string} href={`#${id}`} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-muted">
                <I className="size-4" /> {label as string}
              </a>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto grid max-w-3xl gap-10 px-5 py-8">
        {view.studentName && <p className="-mb-4 text-sm text-muted-foreground">Hi {view.studentName.split(" ")[0]} — here&apos;s everything from this lecture.</p>}
        {view.recap && (
          <section className="rounded-2xl border bg-accent/40 p-5">
            <p className="mb-1 text-xs font-semibold tracking-wide text-accent-foreground uppercase">Recap</p>
            <p className="leading-relaxed">{view.recap}</p>
            {view.quiz?.required && <p className="mt-3 text-sm font-medium text-recording">Your teacher has marked the quiz as required.</p>}
          </section>
        )}
        <NotesSection view={view} />
        {(view.flashcards.length > 0 || view.glossary.length > 0) && <ReviseSection view={view} />}
        {hasPages && <PagesSection view={view} media={media} />}
        {view.quiz && <QuizSection quiz={view.quiz} call={call} disabled={view.preview} />}
        <AskSection view={view} call={call} disabled={view.preview} />
        <footer className="border-t pt-6 text-center text-xs text-muted-foreground">
          Notes are generated from the lecture and reviewed by your teacher. They&apos;re a study aid, not a substitute for class.
        </footer>
      </main>
    </div>
  );
}

function SaveButton({ lectureId, initial }: { lectureId: string; initial: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await toggleSavedLectureAction(lectureId);
        setBusy(false);
        if (r.ok) {
          setSaved((s) => !s);
          toast.success(r.message ?? "Saved");
        } else toast.error(r.error);
      }}
      className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-medium hover:bg-white/25"
    >
      {saved ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}
      {saved ? "Saved" : "Save for later"}
    </button>
  );
}

/* --------------------------------- Notes --------------------------------- */

function NotesSection({ view }: { view: View }) {
  const available = PARTS.filter((p) => view.sections.some((s) => s.part === p.kind));
  const [part, setPart] = useState(available[0]?.kind ?? "structured");
  const list = view.sections.filter((s) => s.part === part);
  return (
    <section id="notes" className="scroll-mt-16">
      <h2 className="mb-3 text-lg font-semibold">Notes</h2>
      {view.lecture.objectives.length > 0 && (
        <div className="mb-4 rounded-xl border bg-card p-4 text-sm">
          <p className="mb-1.5 font-medium">After this lecture you should be able to</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{view.lecture.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
        </div>
      )}
      {available.length === 0 ? (
        <p className="text-sm text-muted-foreground">Notes aren&apos;t available yet.</p>
      ) : (
        <>
          <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
            {available.map((p) => (
              <button key={p.kind} role="tab" aria-selected={part === p.kind} onClick={() => setPart(p.kind)} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm transition-colors", part === p.kind ? "bg-card font-medium shadow-sm" : "text-muted-foreground")}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="grid gap-4">
            {list.map((s) => (
              <article key={s.id} className="rounded-2xl border bg-card p-5">
                {(list.length > 1 || part === "structured" || part === "detailed") && <h3 className="mb-2 text-base font-semibold">{s.heading}</h3>}
                {s.additional && <p className="mb-2 inline-block rounded-md bg-info/12 px-2 py-0.5 text-xs font-medium text-info">Additional explanation (beyond what was taught)</p>}
                <Markdown>{s.body}</Markdown>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/* --------------------------------- Revise --------------------------------- */

function ReviseSection({ view }: { view: View }) {
  const [order, setOrder] = useState(() => view.flashcards.map((_, i) => i));
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [q, setQ] = useState("");
  const card = view.flashcards[order[i]];
  const go = (d: number) => {
    setFlipped(false);
    setI((x) => (x + d + order.length) % order.length);
  };
  const terms = view.glossary.filter((t) => !q || `${t.term} ${t.definition}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <section id="revise" className="scroll-mt-16">
      <h2 className="mb-3 text-lg font-semibold">Revise</h2>
      {card && (
        <div className="mb-6">
          <button
            onClick={() => setFlipped((f) => !f)}
            aria-label={flipped ? "Show question" : "Show answer"}
            className="flex min-h-48 w-full flex-col items-center justify-center rounded-2xl border bg-card p-6 text-center shadow-sm transition-colors hover:border-primary/40"
          >
            <span className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{flipped ? "Answer" : "Question"} · {i + 1}/{order.length}</span>
            <span className={cn("leading-relaxed", flipped ? "text-base" : "text-lg font-medium")}>{flipped ? card.back : card.front}</span>
            {!flipped && <span className="mt-4 text-xs text-muted-foreground">Tap to reveal</span>}
          </button>
          <div className="mt-3 flex items-center justify-between">
            <Button variant="outline" size="sm" onClick={() => go(-1)}><ChevronLeft /> Prev</Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOrder((o) => [...o].sort(() => Math.random() - 0.5));
                setI(0);
                setFlipped(false);
              }}
            >
              <Shuffle /> Shuffle
            </Button>
            <Button variant="outline" size="sm" onClick={() => go(1)}>Next <ChevronRight /></Button>
          </div>
        </div>
      )}
      {view.glossary.length > 0 && (
        <div className="rounded-2xl border bg-card">
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <p className="flex-1 font-medium">Glossary</p>
            <div className="relative w-44">
              <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a term" className="h-8 pl-8 text-sm" />
            </div>
          </div>
          <dl className="divide-y">
            {terms.map((t) => (
              <div key={t.id} className="px-4 py-3 text-sm">
                <dt className="font-medium">{t.term}</dt>
                <dd className="mt-0.5 text-muted-foreground">{t.definition}</dd>
              </div>
            ))}
            {terms.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No matching terms.</p>}
          </dl>
        </div>
      )}
    </section>
  );
}

/* --------------------------------- Pages --------------------------------- */

function PagesSection({ view, media }: { view: View; media: (id: string) => string }) {
  const boards = view.boardPages.filter((p) => p.snapshotAssetId);
  return (
    <section id="pages" className="scroll-mt-16">
      <h2 className="mb-3 text-lg font-semibold">Slides & board pages</h2>
      <div className="grid gap-6">
        {view.decks.map((d) => (
          <div key={d.id}>
            <p className="mb-2 text-sm font-medium text-muted-foreground">{d.title}</p>
            {d.kind === "pdf" && d.fileAssetId ? <PdfPages url={media(d.fileAssetId)} /> : (
              <div className="grid gap-3 sm:grid-cols-2">
                {d.slides.map((s) => (
                  <div key={s.index} className="aspect-video overflow-hidden rounded-xl border bg-white p-4 text-neutral-800 shadow-sm">
                    <p className="text-[11px] text-neutral-400">Slide {s.index + 1}</p>
                    <p className="font-semibold">{s.title}</p>
                    <p className="mt-1 line-clamp-5 text-xs whitespace-pre-line text-neutral-600">{s.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {boards.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-medium text-muted-foreground">Whiteboard, with the teacher&apos;s writing</p>
            <div className="grid gap-3">
              {boards.map((p, i) => (
                <figure key={p.id} className="overflow-hidden rounded-xl border bg-white shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={media(p.snapshotAssetId!)} alt={`Board page ${i + 1}`} loading="lazy" className="aspect-video w-full object-contain" />
                  <figcaption className="border-t bg-card px-3 py-1.5 text-xs text-muted-foreground">{p.title ?? `Page ${i + 1}`}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function PdfPages({ url }: { url: string }) {
  const [pages, setPages] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const res = await fetch(url, { credentials: "same-origin" });
        if (!res.ok) throw new Error("Couldn't load the slides.");
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
        const out: string[] = [];
        for (let i = 1; i <= Math.min(pdf.numPages, 80) && !cancelled; i++) {
          const page = await pdf.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 1100 / base.width });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext("2d")!, canvas, viewport }).promise;
          out.push(canvas.toDataURL("image/jpeg", 0.85));
          if (!cancelled) setPages([...out]);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!pages) return <div className="aspect-video animate-pulse rounded-xl bg-muted" />;
  return (
    <div className="grid gap-3">
      {pages.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={src} alt={`Slide ${i + 1}`} className="w-full rounded-xl border bg-white shadow-sm" />
      ))}
    </div>
  );
}

/* ---------------------------------- Quiz ---------------------------------- */

type QuizQ = { id: string; type: string; prompt: string; topic: string | null; marks: number; options: { id: string; text: string }[] };
type QuizData = { quizId: string; title: string; required: boolean; attemptsAllowed: number; attemptsUsed: number; timeLimitSec: number | null; closed: boolean; questions: QuizQ[] };
type Result = {
  attemptNo: number;
  attemptsLeft: number;
  score: number;
  maxScore: number;
  topics: { topic: string; correct: number; total: number }[];
  results: { questionId: string; correct: boolean | null; awarded: number; explanation?: string | null; correctOptionIds?: string[]; accepted?: string[] }[];
};
type Answer = { questionId: string; optionId?: string; optionIds?: string[]; text?: string };

function QuizSection({ quiz, call, disabled }: { quiz: NonNullable<View["quiz"]>; call: <T>(p: string, i?: { method?: string; json?: unknown }) => Promise<T>; disabled: boolean }) {
  const [data, setData] = useState<QuizData | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState(quiz.attempts);
  const [loading, setLoading] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const submitting = useRef(false);
  const best = history.reduce<number | null>((m, a) => (a.score != null && (m == null || a.score > m) ? a.score : m), null);
  const attemptsLeft = quiz.attemptsAllowed - history.length;

  const start = async () => {
    setLoading(true);
    try {
      const d = await call<QuizData>("/quiz");
      setData(d);
      setAnswers({});
      setResult(null);
      setDeadline(d.timeLimitSec ? Date.now() + d.timeLimitSec * 1000 : null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const submit = useCallback(async () => {
    if (!data || submitting.current) return;
    submitting.current = true;
    setLoading(true);
    try {
      const r = await call<Result>("/quiz/submit", { method: "POST", json: { answers: Object.values(answers) } });
      setResult(r);
      setHistory((h) => [...h, { no: r.attemptNo, score: r.score, maxScore: r.maxScore, submittedAt: new Date().toISOString() }]);
      setDeadline(null);
      document.getElementById("quiz")?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }, [answers, call, data]);

  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) void submit();
    }, 1000);
    return () => clearInterval(t);
  }, [deadline, submit]);

  const set = (a: Answer) => setAnswers((m) => ({ ...m, [a.questionId]: a }));
  const answered = data ? data.questions.filter((q) => answers[q.id]?.optionId || answers[q.id]?.optionIds?.length || answers[q.id]?.text?.trim()).length : 0;
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;

  return (
    <section id="quiz" className="scroll-mt-16">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Practice quiz</h2>
          <p className="text-sm text-muted-foreground">{quiz.questionCount} questions · instant score · {quiz.attemptsAllowed} attempt{quiz.attemptsAllowed === 1 ? "" : "s"}{quiz.required ? " · required" : ""}</p>
        </div>
        {best != null && <p className="text-sm">Best: <strong>{best}/{history[0]?.maxScore ?? quiz.questionCount}</strong></p>}
      </div>

      {!data && !result && (
        <div className="rounded-2xl border bg-card p-6 text-center">
          <GraduationCap className="mx-auto size-8 text-primary" />
          <p className="mt-2 font-medium">{history.length ? `You've taken this quiz ${history.length} time${history.length === 1 ? "" : "s"}.` : "Check what you learned."}</p>
          {quiz.timeLimitSec && <p className="mt-1 text-sm text-muted-foreground">Time limit: {Math.round(quiz.timeLimitSec / 60)} minutes</p>}
          <Button className="mt-4" size="lg" onClick={start} disabled={disabled || loading || attemptsLeft <= 0}>
            {loading ? <Loader2 className="animate-spin" /> : null}
            {attemptsLeft <= 0 ? "No attempts left" : history.length ? "Retake quiz" : "Start quiz"}
          </Button>
        </div>
      )}

      {data && !result && (
        <div className="grid gap-4">
          {remaining != null && (
            <div className={cn("sticky top-12 z-20 flex items-center justify-center gap-2 rounded-xl border bg-card py-2 text-sm font-medium shadow-sm", remaining < 60 && "text-destructive")}>
              <Timer className="size-4" /> {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} left
            </div>
          )}
          {data.questions.map((q, i) => (
            <div key={q.id} className="rounded-2xl border bg-card p-5">
              <p className="mb-3 font-medium leading-snug"><span className="mr-2 text-muted-foreground">{i + 1}.</span>{q.prompt}</p>
              {(q.type === "mcq_single" || q.type === "true_false") && (
                <div className="grid gap-2">
                  {q.options.map((o) => (
                    <label key={o.id} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-sm transition-colors", answers[q.id]?.optionId === o.id ? "border-primary bg-accent/60" : "hover:bg-muted")}>
                      <input type="radio" name={q.id} className="mt-0.5 size-4 accent-[var(--primary)]" checked={answers[q.id]?.optionId === o.id} onChange={() => set({ questionId: q.id, optionId: o.id })} />
                      {o.text}
                    </label>
                  ))}
                </div>
              )}
              {q.type === "mcq_multi" && (
                <div className="grid gap-2">
                  {q.options.map((o) => {
                    const sel = answers[q.id]?.optionIds ?? [];
                    return (
                      <label key={o.id} className="flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-sm">
                        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={sel.includes(o.id)} onChange={(e) => set({ questionId: q.id, optionIds: e.target.checked ? [...sel, o.id] : sel.filter((x) => x !== o.id) })} />
                        {o.text}
                      </label>
                    );
                  })}
                </div>
              )}
              {q.type === "fill_blank" && <Input placeholder="Your answer" value={answers[q.id]?.text ?? ""} onChange={(e) => set({ questionId: q.id, text: e.target.value })} className="h-10" />}
              {(q.type === "short_answer" || q.type === "scenario") && <Textarea placeholder="Explain in a few sentences" rows={4} value={answers[q.id]?.text ?? ""} onChange={(e) => set({ questionId: q.id, text: e.target.value })} />}
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{answered} of {data.questions.length} answered</p>
            <Button size="lg" onClick={() => (answered < data.questions.length && !confirm("Some questions are unanswered. Submit anyway?") ? null : submit())} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <Send />} Submit
            </Button>
          </div>
        </div>
      )}

      {result && data && (
        <div className="grid gap-4">
          <div className="rounded-2xl border bg-card p-6 text-center">
            <p className="text-sm text-muted-foreground">Your score</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums">{result.score}<span className="text-xl text-muted-foreground">/{result.maxScore}</span></p>
            <p className="mt-1 text-sm text-muted-foreground">{Math.round((result.score / (result.maxScore || 1)) * 100)}% · attempt {result.attemptNo}</p>
            {result.topics.length > 1 && (
              <div className="mx-auto mt-5 grid max-w-sm gap-2 text-left text-sm">
                {result.topics.map((t) => (
                  <div key={t.topic}>
                    <div className="mb-1 flex justify-between"><span className="truncate">{t.topic}</span><span className="tabular-nums text-muted-foreground">{t.correct}/{t.total}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(t.correct / t.total) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            )}
            {result.attemptsLeft > 0 && <Button variant="outline" className="mt-5" onClick={start}><RotateCcw /> Retake ({result.attemptsLeft} left)</Button>}
          </div>
          {data.questions.map((q, i) => {
            const r = result.results.find((x) => x.questionId === q.id);
            return (
              <div key={q.id} className={cn("rounded-2xl border bg-card p-5", r?.correct ? "border-success/40" : r?.correct === false ? "border-destructive/30" : "")}>
                <div className="flex items-start gap-2">
                  {r?.correct ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" /> : r?.correct === false ? <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" /> : <Sparkles className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
                  <p className="font-medium leading-snug">{i + 1}. {q.prompt}</p>
                </div>
                {q.options.length > 0 && r?.correctOptionIds && (
                  <ul className="mt-3 grid gap-1.5 text-sm">
                    {q.options.map((o) => {
                      const mine = answers[q.id]?.optionId === o.id || answers[q.id]?.optionIds?.includes(o.id);
                      const right = r.correctOptionIds!.includes(o.id);
                      return <li key={o.id} className={cn("rounded-lg border px-3 py-2", right && "border-success/40 bg-success/8", mine && !right && "border-destructive/30 bg-destructive/6")}>{o.text}{mine && <span className="ml-2 text-xs text-muted-foreground">(your answer)</span>}</li>;
                    })}
                  </ul>
                )}
                {!q.options.length && <p className="mt-2 text-sm"><span className="text-muted-foreground">Your answer:</span> {answers[q.id]?.text || "—"}</p>}
                {r?.accepted && r.accepted.length > 0 && !q.options.length && <p className="mt-1 text-sm"><span className="text-muted-foreground">{q.type === "fill_blank" ? "Answer:" : "Key points:"}</span> {r.accepted.join(", ")}</p>}
                {r?.explanation && <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-sm">{r.explanation}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ----------------------------------- Ask ----------------------------------- */

function AskSection({ view, call, disabled }: { view: View; call: <T>(p: string, i?: { method?: string; json?: unknown }) => Promise<T>; disabled: boolean }) {
  const [items, setItems] = useState(view.questions);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ id: string; answered: boolean; answer: string; sources: string[]; question: string } | null>(null);

  const ask = async () => {
    const question = q.trim();
    if (question.length < 3) return;
    setBusy(true);
    try {
      const r = await call<{ id: string; answered: boolean; answer: string; sources: string[] }>("/ask", { method: "POST", json: { question } });
      setLast({ ...r, question });
      setItems((it) => [...it, { id: r.id, question, answer: r.answer, sentToTeacher: false, teacherReply: null, createdAt: new Date().toISOString() }]);
      setQ("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toTeacher = async (question: string, questionId?: string) => {
    setBusy(true);
    try {
      await call("/ask-teacher", { method: "POST", json: { question, questionId } });
      toast.success("Sent to your teacher. You'll get the reply by email.");
      setItems((it) => it.map((x) => (x.id === questionId ? { ...x, sentToTeacher: true } : x)));
      if (!questionId) setItems((it) => [...it, { id: crypto.randomUUID(), question, answer: null, sentToTeacher: true, teacherReply: null, createdAt: new Date().toISOString() }]);
      setLast(null);
      setQ("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="ask" className="scroll-mt-16">
      <h2 className="mb-1 text-lg font-semibold">Ask about this lecture</h2>
      <p className="mb-3 text-sm text-muted-foreground">Answers come from what your teacher said in class. Still stuck? Send it to your teacher.</p>
      <div className="rounded-2xl border bg-card p-4">
        <Textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} placeholder="e.g. Why does inserting sorted keys make the tree slow?" disabled={disabled} onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && ask()} />
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={disabled || busy || q.trim().length < 3} onClick={() => toTeacher(q.trim())}><Send /> Ask the teacher</Button>
          <Button disabled={disabled || busy || q.trim().length < 3} onClick={ask}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Get answer</Button>
        </div>
      </div>
      {last && (
        <div className="mt-4 rounded-2xl border border-primary/30 bg-accent/30 p-5">
          <p className="text-sm text-muted-foreground">You asked: {last.question}</p>
          <div className="mt-2 text-sm leading-relaxed whitespace-pre-line">{last.answer}</div>
          {last.sources.length > 0 && <p className="mt-2 text-xs text-muted-foreground">From the lecture: {last.sources.join(" · ")}</p>}
          <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => toTeacher(last.question, last.id)}>Still stuck? Ask the teacher</Button>
        </div>
      )}
      {items.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-sm font-medium">Your questions</p>
          <ul className="grid gap-2">
            {[...items].reverse().map((x) => (
              <li key={x.id} className="rounded-xl border bg-card p-3 text-sm">
                <p className="font-medium">{x.question}</p>
                {x.teacherReply && <p className="mt-2 rounded-lg bg-success/10 px-3 py-2"><span className="font-medium">Teacher:</span> {x.teacherReply}</p>}
                {!x.teacherReply && x.sentToTeacher && <p className="mt-1 text-xs text-muted-foreground">Sent to your teacher — waiting for a reply.</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function LectureSkeleton() {
  return (
    <div>
      <div className="h-48 bg-primary/80" />
      <div className="mx-auto grid max-w-3xl gap-4 px-5 py-8">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
