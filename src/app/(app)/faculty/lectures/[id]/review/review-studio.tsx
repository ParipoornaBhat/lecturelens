"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Layers,
  ListChecks,
  Loader2,
  Mail,
  PenLine,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ProcessingTracker } from "@/components/lecture/processing-tracker";
import { Markdown } from "@/components/markdown";
import { LectureStatusBadge } from "@/components/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";
import { formatClock, formatDateTime } from "@/lib/format";
import type { ReviewContent } from "@/server/services/review";
import { AidsTab } from "./aids-tab";

type Job = Parameters<typeof ProcessingTracker>[0]["initial"];
type Section = ReviewContent["sections"][number];
type Question = ReviewContent["questions"][number];

const PARTS: { kind: string; label: string; hint: string }[] = [
  { kind: "recap", label: "Recap", hint: "Goes in the email to students" },
  { kind: "quick_revision", label: "Quick revision", hint: "Two-minute read" },
  { kind: "structured", label: "Structured notes", hint: "Topic by topic, in teaching order" },
  { kind: "detailed", label: "Detailed explanation", hint: "As explained in class" },
  { kind: "revision_questions", label: "Revision questions", hint: "Self-check questions" },
];

const TYPE_LABEL: Record<string, string> = { mcq_single: "Multiple choice", mcq_multi: "Multiple select", true_false: "True / false", fill_blank: "Fill in the blank", short_answer: "Short answer", match: "Match", scenario: "Scenario" };
const KIND_LABEL: Record<string, string> = { recall: "Recall", apply: "Apply the idea", explain: "Explain why" };

export function ReviewStudio({
  lecture,
  content,
  aids,
  job,
  enrolled,
  sentCount,
  permissions,
}: {
  aids: Parameters<typeof AidsTab>[0]["aids"];
  lecture: { id: string; title: string; status: string; sentAt: string | null; courseCode: string; courseTitle: string; section: string };
  content: ReviewContent;
  job: Job;
  enrolled: number;
  sentCount: number;
  permissions: { editNotes: boolean; editQuiz: boolean; publish: boolean };
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"notes" | "quiz" | "aids" | "board" | "send">("notes");
  const published = lecture.status === "published";
  const running = job && (job.status === "queued" || job.status === "running");
  const flaggedSections = content.sections.filter((s) => s.needsReview).length;
  const flaggedQuestions = content.questions.filter((q) => q.flags.length).length;
  const boardPending = content.extractions.filter((e) => e.needsReview).length;
  const extractive = content.quiz?.provider === "extractive";

  const regenerate = async (kind: "notes_only" | "quiz_only") => {
    try {
      await api(`/api/lectures/${lecture.id}/process`, { method: "POST", json: { kind } });
      toast.success(kind === "notes_only" ? "Regenerating notes…" : "Building a new quiz…");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const tabs = [
    { key: "notes" as const, label: "Notes", icon: FileText, badge: flaggedSections },
    { key: "quiz" as const, label: `Quiz${content.questions.length ? ` (${content.questions.length})` : ""}`, icon: ListChecks, badge: flaggedQuestions },
    { key: "aids" as const, label: "Flashcards & glossary", icon: Layers, badge: 0 },
    { key: "board" as const, label: "Board pages", icon: PenLine, badge: boardPending },
    { key: "send" as const, label: published ? "Sent" : "Send", icon: Send, badge: 0 },
  ];

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <Link href={`/faculty/lectures/${lecture.id}`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> Lecture overview
          </Link>
          <p className="font-mono text-sm text-primary">{lecture.courseCode} · Section {lecture.section}</p>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">{lecture.title} <LectureStatusBadge status={lecture.status} /></h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Nothing reaches students until you send it. Edit anything first.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/faculty/lectures/${lecture.id}/preview`} target="_blank" className={buttonVariants({ variant: "outline" })}>
            <Eye /> Preview student view
          </Link>
          <Link href={`/faculty/lectures/${lecture.id}/results`} className={buttonVariants({ variant: "outline" })}>
            <BarChart3 /> Results
          </Link>
          {permissions.publish && !published && (
            <Button onClick={() => setTab("send")} disabled={!content.note}>
              <Send /> Send to class
            </Button>
          )}
        </div>
      </div>

      {extractive && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning" />
          <p>
            Drafted by the <strong>offline generator</strong>, which reorganises the lecture&apos;s own words (no AI provider is configured). Polish the wording before sending, or set <code className="font-mono text-xs">LLM_PROVIDER</code> for fuller AI-written notes.
          </p>
        </div>
      )}
      {published && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/8 px-4 py-3 text-sm">
          <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" /> Sent to {sentCount} students{lecture.sentAt ? ` on ${formatDateTime(lecture.sentAt)}` : ""}. Editing is locked while students can see it.</span>
          {permissions.publish && <UnpublishButton lectureId={lecture.id} />}
        </div>
      )}
      {running && job && (
        <div className="mb-4 rounded-xl border bg-card p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-medium"><Loader2 className="size-4 animate-spin text-primary" /> Generating…</p>
          <ProcessingTracker lectureId={lecture.id} initial={job} canRetry={permissions.publish} />
        </div>
      )}
      {job?.status === "failed" && (
        <div className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <ProcessingTracker lectureId={lecture.id} initial={job} canRetry={permissions.publish} />
        </div>
      )}

      <div role="tablist" className="mb-5 flex flex-wrap gap-1 border-b">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors", tab === t.key ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            <t.icon className="size-4" /> {t.label}
            {t.badge > 0 && <span className="rounded-full bg-warning/25 px-1.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">{t.badge}</span>}
          </button>
        ))}
      </div>

      {tab === "notes" && (
        <NotesTab lectureId={lecture.id} sections={content.sections} canEdit={permissions.editNotes && !published} canRegenerate={permissions.publish && !published && !running} onRegenerate={() => regenerate("notes_only")} revisions={content.revisions} hasNote={!!content.note} />
      )}
      {tab === "quiz" && (
        <QuizTab lectureId={lecture.id} quiz={content.quiz} questions={content.questions} canEdit={permissions.editQuiz && !published} canRegenerate={permissions.publish && !published && !running} onRegenerate={() => regenerate("quiz_only")} />
      )}
      {tab === "aids" && <AidsTab lectureId={lecture.id} aids={aids} canEdit={permissions.editNotes && !published} />}
      {tab === "board" && <BoardTab lectureId={lecture.id} extractions={content.extractions} canEdit={permissions.editNotes} />}
      {tab === "send" && (
        <SendTab
          lectureId={lecture.id}
          published={published}
          enrolled={enrolled}
          sentCount={sentCount}
          canPublish={permissions.publish}
          checks={[
            { ok: !!content.note, label: "Notes generated", detail: `${content.sections.length} sections` },
            { ok: flaggedSections === 0, warn: true, label: "Note sections reviewed", detail: flaggedSections ? `${flaggedSections} section(s) flagged for review` : "Nothing flagged" },
            { ok: content.questions.length > 0, warn: true, label: "Practice quiz", detail: content.questions.length ? `${content.questions.length} questions${content.quiz?.required ? " · required" : ""}` : "No quiz" },
            { ok: flaggedQuestions === 0, warn: true, label: "Quiz quality checks", detail: flaggedQuestions ? `${flaggedQuestions} question(s) flagged` : "All checks passed" },
            { ok: boardPending === 0, warn: true, label: "Board pages described", detail: boardPending ? `${boardPending} page(s) with handwriting need a description` : "Done" },
            { ok: enrolled > 0, label: "Students enrolled", detail: `${enrolled} students in this section` },
          ]}
          hasQuiz={content.questions.length > 0}
          onSent={() => router.refresh()}
        />
      )}
    </div>
  );
}

/* --------------------------------- Notes --------------------------------- */

function RefChips({ refs }: { refs: Section["refs"] }) {
  if (!refs.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {refs.slice(0, 6).map((r, i) => (
        <span key={i} className="rounded-md border bg-surface px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {r.type === "transcript" ? `🎙 ${formatClock(r.startMs)}–${formatClock(r.endMs)}` : r.type === "slide" ? `▭ Slide ${r.index + 1}` : "✎ Board page"}
        </span>
      ))}
    </div>
  );
}

function NotesTab({ lectureId, sections, canEdit, canRegenerate, onRegenerate, revisions, hasNote }: { lectureId: string; sections: Section[]; canEdit: boolean; canRegenerate: boolean; onRegenerate: () => void; revisions: ReviewContent["revisions"]; hasNote: boolean }) {
  const [confirm, setConfirm] = useState(false);
  if (!hasNote) return <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No notes yet — they&apos;re generated when the lecture ends.</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="hidden lg:block">
        <nav className="sticky top-20 grid gap-1 text-sm">
          {PARTS.map((p) => {
            const n = sections.filter((s) => s.kind === p.kind).length;
            return n ? (
              <a key={p.kind} href={`#part-${p.kind}`} className="rounded-lg px-3 py-2 hover:bg-muted">
                <span className="font-medium">{p.label}</span>
                <span className="block text-xs text-muted-foreground">{n > 1 ? `${n} sections` : p.hint}</span>
              </a>
            ) : null;
          })}
          {canRegenerate && (
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setConfirm(true)}>
              <RefreshCw /> Regenerate notes
            </Button>
          )}
          {revisions.length > 0 && <p className="mt-3 px-3 text-xs text-muted-foreground">{revisions.length} earlier version{revisions.length === 1 ? "" : "s"} kept in history.</p>}
        </nav>
      </aside>
      <div className="grid gap-8">
        {PARTS.map((p) => {
          const list = sections.filter((s) => s.kind === p.kind);
          if (!list.length) return null;
          return (
            <section key={p.kind} id={`part-${p.kind}`} className="scroll-mt-20">
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{p.label}</h2>
              <div className="grid gap-3">
                {list.map((s) => (
                  <SectionEditor key={s.id} lectureId={lectureId} section={s} canEdit={canEdit} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Regenerate all notes?</AlertDialogTitle>
            <AlertDialogDescription>Your edits are replaced by a fresh draft. The current version is saved in the revision history.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirm(false); onRegenerate(); }}>Regenerate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SectionEditor({ lectureId, section, canEdit }: { lectureId: string; section: Section; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [heading, setHeading] = useState(section.heading);
  const [body, setBody] = useState(section.body);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/lectures/${lectureId}/notes/sections/${section.id}`, { method: "PATCH", json: { heading, body } });
      toast.success("Section saved");
      setEditing(false);
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <article className={cn("rounded-xl border bg-card", section.needsReview && "border-warning/50")}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          {editing ? <Input value={heading} onChange={(e) => setHeading(e.target.value)} className="h-8 font-medium" /> : <h3 className="font-medium">{section.heading}</h3>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {section.needsReview && <span className="flex items-center gap-1 rounded-md bg-warning/20 px-1.5 py-0.5 text-[11px] font-medium text-warning-foreground dark:text-warning"><AlertTriangle className="size-3" /> Check this</span>}
            {section.additional && <span className="rounded-md bg-info/12 px-1.5 py-0.5 text-[11px] font-medium text-info">Additional AI explanation</span>}
            <RefChips refs={section.refs} />
          </div>
        </div>
        {canEdit && !editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><PenLine /> Edit</Button>
        )}
      </header>
      <div className="px-4 py-3">
        {editing ? (
          <div className="grid gap-2">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(24, Math.max(6, body.split("\n").length + 2))} className="font-mono text-sm" />
            <p className="text-xs text-muted-foreground">Markdown: **bold**, - bullet, 1. numbered, ## heading, | tables |</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setHeading(section.heading); setBody(section.body); }}><Undo2 /> Cancel</Button>
              <Button size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Check />} Save</Button>
            </div>
          </div>
        ) : (
          <Markdown>{section.body}</Markdown>
        )}
      </div>
    </article>
  );
}

/* ---------------------------------- Quiz ---------------------------------- */

function QuizTab({ lectureId, quiz, questions, canEdit, canRegenerate, onRegenerate }: { lectureId: string; quiz: ReviewContent["quiz"]; questions: Question[]; canEdit: boolean; canRegenerate: boolean; onRegenerate: () => void }) {
  if (!quiz) return <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No quiz yet.</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="grid content-start gap-3">
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">{questions.length} questions · recall, applying the idea and explaining why · instant score for students</p>
          {canRegenerate && (
            <Button variant="outline" size="sm" onClick={onRegenerate} disabled={quiz.attempts > 0} title={quiz.attempts ? "Students have attempted this quiz" : undefined}>
              <RefreshCw /> Regenerate quiz
            </Button>
          )}
        </div>
        {questions.map((q, i) => (
          <QuestionEditor key={q.id} lectureId={lectureId} q={q} n={i + 1} canEdit={canEdit && quiz.attempts === 0} />
        ))}
      </div>
      <QuizSettings lectureId={lectureId} quiz={quiz} canEdit={canEdit} />
    </div>
  );
}

function QuestionEditor({ lectureId, q, n, canEdit }: { lectureId: string; q: Question; n: number; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ prompt: q.prompt, explanation: q.explanation ?? "", difficulty: q.difficulty, topic: q.topic ?? "", accepted: q.accepted.join(", "), options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })) });
  const [busy, setBusy] = useState(false);
  const hasOptions = ["mcq_single", "mcq_multi", "true_false"].includes(q.type);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ flags: string[] }>(`/api/lectures/${lectureId}/quiz/questions/${q.id}`, {
        method: "PATCH",
        json: { prompt: draft.prompt, explanation: draft.explanation, difficulty: draft.difficulty, topic: draft.topic || null, accepted: draft.accepted.split(",").map((s) => s.trim()).filter(Boolean), options: hasOptions ? draft.options : [] },
      });
      if (r.flags.length) toast.warning(`Saved with issues: ${r.flags.join("; ")}`);
      else toast.success("Question saved");
      setEditing(false);
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm("Delete this question?")) return;
    try {
      await api(`/api/lectures/${lectureId}/quiz/questions/${q.id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <article className={cn("rounded-xl border bg-card p-4", q.flags.length > 0 && "border-warning/50")}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{n}</span>
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium">{TYPE_LABEL[q.type] ?? q.type}</span>
        {q.kind && <span className="rounded-md bg-accent px-1.5 py-0.5 font-medium text-accent-foreground">{KIND_LABEL[q.kind] ?? q.kind}</span>}
        <span className="rounded-md bg-muted px-1.5 py-0.5 capitalize">{q.difficulty}</span>
        {q.topic && <span className="text-muted-foreground">· {q.topic}</span>}
        {canEdit && !editing && (
          <span className="ml-auto flex gap-1">
            <Button size="xs" variant="ghost" onClick={() => setEditing(true)}><PenLine /> Edit</Button>
            <Button size="xs" variant="ghost" onClick={remove} aria-label="Delete question"><Trash2 /></Button>
          </span>
        )}
      </div>
      {q.flags.length > 0 && (
        <ul className="mb-2 rounded-lg bg-warning/12 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
          {q.flags.map((f) => <li key={f} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {f}</li>)}
        </ul>
      )}
      {editing ? (
        <div className="grid gap-3">
          <Textarea value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} rows={2} aria-label="Question" />
          {hasOptions && (
            <div className="grid gap-1.5">
              {draft.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type={q.type === "mcq_multi" ? "checkbox" : "radio"}
                    name={`correct-${q.id}`}
                    checked={o.isCorrect}
                    onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, j) => (q.type === "mcq_multi" ? (j === i ? { ...x, isCorrect: e.target.checked } : x) : { ...x, isCorrect: j === i })) })}
                    className="size-4 accent-[var(--success)]"
                    aria-label={`Mark option ${i + 1} correct`}
                  />
                  <Input value={o.text} disabled={q.type === "true_false"} onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} className="h-8" />
                </div>
              ))}
            </div>
          )}
          {!hasOptions && (
            <label className="grid gap-1 text-xs text-muted-foreground">
              {q.type === "fill_blank" ? "Accepted answers (comma-separated)" : "Key points expected (comma-separated)"}
              <Input value={draft.accepted} onChange={(e) => setDraft({ ...draft, accepted: e.target.value })} className="h-8 text-sm text-foreground" />
            </label>
          )}
          <label className="grid gap-1 text-xs text-muted-foreground">
            Explanation shown after submitting
            <Textarea value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} rows={2} className="text-sm text-foreground" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as Question["difficulty"] })} className="h-8 rounded-lg border bg-transparent px-2 text-sm">
              <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
            </select>
            <Input value={draft.topic} onChange={(e) => setDraft({ ...draft, topic: e.target.value })} placeholder="Topic" className="h-8 w-48" />
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" onClick={save} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Save</Button>
            </span>
          </div>
        </div>
      ) : (
        <>
          <p className="font-medium leading-snug">{q.prompt}</p>
          {q.options.length > 0 && (
            <ul className="mt-2 grid gap-1">
              {q.options.map((o) => (
                <li key={o.id} className={cn("flex items-start gap-2 rounded-lg border px-3 py-1.5 text-sm", o.isCorrect ? "border-success/40 bg-success/8" : "")}>
                  {o.isCorrect ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-0.5 size-4 shrink-0 rounded-full border" />}
                  {o.text}
                </li>
              ))}
            </ul>
          )}
          {q.accepted.length > 0 && <p className="mt-2 text-sm"><span className="text-muted-foreground">{q.type === "fill_blank" ? "Accepted:" : "Key points:"}</span> {q.accepted.join(", ")}</p>}
          {q.explanation && <p className="mt-2 text-sm text-muted-foreground">{q.explanation}</p>}
        </>
      )}
    </article>
  );
}

function QuizSettings({ lectureId, quiz, canEdit }: { lectureId: string; quiz: NonNullable<ReviewContent["quiz"]>; canEdit: boolean }) {
  const router = useRouter();
  const [s, setS] = useState({
    required: quiz.required,
    attemptsAllowed: quiz.attemptsAllowed,
    timeLimitMin: quiz.timeLimitSec ? Math.round(quiz.timeLimitSec / 60) : null as number | null,
    revealPolicy: quiz.revealPolicy,
    shuffleQuestions: quiz.shuffleQuestions,
    shuffleOptions: quiz.shuffleOptions,
    availableUntil: quiz.availableUntil ? quiz.availableUntil.slice(0, 16) : "",
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/lectures/${lectureId}/quiz/settings`, { method: "PATCH", json: { quizId: quiz.id, ...s, availableUntil: s.availableUntil || null } });
      toast.success("Quiz settings saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="h-fit rounded-xl border bg-card p-4 lg:sticky lg:top-20">
      <h3 className="mb-3 font-medium">Quiz settings</h3>
      <div className="grid gap-3 text-sm">
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="font-medium">Required</span>
            <span className="block text-xs text-muted-foreground">Each student&apos;s attempt is recorded by name in results.</span>
          </span>
          <Switch checked={s.required} disabled={!canEdit} onCheckedChange={(v) => setS({ ...s, required: v })} />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Attempts allowed (retakes)</span>
          <Input type="number" min={1} max={20} value={s.attemptsAllowed} disabled={!canEdit} onChange={(e) => setS({ ...s, attemptsAllowed: Number(e.target.value) || 1 })} className="h-8" />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Time limit (minutes, blank = none)</span>
          <Input type="number" min={0} max={240} value={s.timeLimitMin ?? ""} disabled={!canEdit} onChange={(e) => setS({ ...s, timeLimitMin: e.target.value ? Number(e.target.value) : null })} className="h-8" />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Show answers & explanations</span>
          <select value={s.revealPolicy} disabled={!canEdit} onChange={(e) => setS({ ...s, revealPolicy: e.target.value as typeof s.revealPolicy })} className="h-8 rounded-lg border bg-transparent px-2">
            <option value="after_submit">Right after submitting</option>
            <option value="after_close">After the quiz closes</option>
            <option value="never">Never (score only)</option>
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Closes at (optional)</span>
          <Input type="datetime-local" value={s.availableUntil} disabled={!canEdit} onChange={(e) => setS({ ...s, availableUntil: e.target.value })} className="h-8" />
        </label>
        <label className="flex items-center justify-between"><span>Shuffle questions</span><Switch checked={s.shuffleQuestions} disabled={!canEdit} onCheckedChange={(v) => setS({ ...s, shuffleQuestions: v })} /></label>
        <label className="flex items-center justify-between"><span>Shuffle options</span><Switch checked={s.shuffleOptions} disabled={!canEdit} onCheckedChange={(v) => setS({ ...s, shuffleOptions: v })} /></label>
        {canEdit && <Button onClick={save} disabled={busy} className="mt-1">{busy && <Loader2 className="animate-spin" />} Save settings</Button>}
        {quiz.attempts > 0 && <p className="text-xs text-muted-foreground">{quiz.attempts} attempt(s) so far — questions are locked.</p>}
      </div>
    </aside>
  );
}

/* ---------------------------------- Board ---------------------------------- */

function BoardTab({ lectureId, extractions, canEdit }: { lectureId: string; extractions: ReviewContent["extractions"]; canEdit: boolean }) {
  const pending = extractions.filter((e) => e.needsReview || e.provider === "handwriting-pending");
  const done = extractions.filter((e) => !pending.includes(e));
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Typed board text is read exactly. Handwriting and board photos are read by the vision model and wait here for your approval; correct anything it misread. Where nothing could be read, describe the page yourself. Approved text is used when you regenerate notes, and students always see the board pages themselves.
      </p>
      {pending.length === 0 && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing needs your review.</p>}
      {pending.map((e) => <ExtractionEditor key={e.id} lectureId={lectureId} e={e} canEdit={canEdit} />)}
      {done.length > 0 && (
        <div className="rounded-xl border bg-card p-4">
          <p className="mb-2 text-sm font-medium">Text read from the board</p>
          <ul className="grid gap-1 text-sm">
            {done.map((e) => <li key={e.id}><span className="text-xs text-muted-foreground">Page {e.page}:</span> {e.content}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function ExtractionEditor({ lectureId, e, canEdit }: { lectureId: string; e: ReviewContent["extractions"][number]; canEdit: boolean }) {
  const router = useRouter();
  const isOcr = e.provider.startsWith("ocr:");
  const [text, setText] = useState(isOcr ? e.content : "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="rounded-xl border border-warning/50 bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{e.pageTitle ?? `Board page ${e.page}`}</p>
        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning-foreground">{isOcr ? `Read by ${e.provider.slice(4).split("/").pop()?.replace(":free", "")} · check it` : "Needs a description"}</span>
      </div>
      {!isOcr && <p className="mb-2 text-xs text-muted-foreground">{e.content}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {e.imageAssetId ? (
          <a href={`/api/media/${e.imageAssetId}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/media/${e.imageAssetId}`} alt={`Board page ${e.page}`} className="max-h-80 w-full object-contain" />
          </a>
        ) : (
          <a href={`/faculty/lectures/${lectureId}/live`} className="text-xs text-primary hover:underline">Open the board to look at it →</a>
        )}
        <Textarea value={text} onChange={(x) => setText(x.target.value)} rows={isOcr ? 10 : 4} className="font-mono text-xs leading-relaxed" placeholder="Type what's written or drawn" disabled={!canEdit} />
      </div>
      {canEdit && (
        <Button
          size="sm"
          className="mt-2"
          disabled={!text.trim() || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/lectures/${lectureId}/extractions/${e.id}`, { method: "PATCH", json: { content: text } });
              toast.success(isOcr ? "Approved. Regenerate notes to include it." : "Saved. Regenerate notes to include it.");
              router.refresh();
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {isOcr ? "Approve text" : "Save description"}
        </Button>
      )}
    </div>
  );
}

/* ---------------------------------- Send ---------------------------------- */

function SendTab({ lectureId, published, enrolled, sentCount, canPublish, checks, hasQuiz, onSent }: { lectureId: string; published: boolean; enrolled: number; sentCount: number; canPublish: boolean; checks: { ok: boolean; warn?: boolean; label: string; detail: string }[]; hasQuiz: boolean; onSent: () => void }) {
  const [includeQuiz, setIncludeQuiz] = useState(hasQuiz);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const blocking = checks.filter((c) => !c.ok && !c.warn);
  const newStudents = Math.max(0, enrolled - sentCount);

  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ sent: number; enrolled: number }>(`/api/lectures/${lectureId}/send`, { method: "POST", json: { includeQuiz } });
      toast.success(r.sent ? `Sent to ${r.sent} student${r.sent === 1 ? "" : "s"}.` : "Already sent to everyone enrolled.");
      setConfirm(false);
      onSent();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="rounded-xl border bg-card p-5">
        <h3 className="mb-4 font-medium">Before sending</h3>
        <ul className="grid gap-3">
          {checks.map((c) => (
            <li key={c.label} className="flex items-start gap-3 text-sm">
              {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : c.warn ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />}
              <div><p className="font-medium">{c.label}</p><p className="text-xs text-muted-foreground">{c.detail}</p></div>
            </li>
          ))}
        </ul>
      </div>
      <div className="h-fit rounded-xl border bg-card p-5">
        <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Mail className="size-5" /></span>
        <h3 className="mt-3 font-medium">{published ? "Sent to the class" : "Send to the class"}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Each student gets one email with a personal link — no login or app. It opens the recap, full notes, every slide and board page{includeQuiz ? ", the practice quiz" : ""} and Q&amp;A for this lecture.
        </p>
        {hasQuiz && !published && (
          <label className="mt-4 flex items-center justify-between rounded-lg border p-3 text-sm">
            Include the practice quiz
            <Switch checked={includeQuiz} onCheckedChange={setIncludeQuiz} />
          </label>
        )}
        {canPublish ? (
          <Button size="lg" className="mt-4 h-10 w-full" disabled={blocking.length > 0 || (published && newStudents === 0)} onClick={() => setConfirm(true)}>
            <Send /> {published ? (newStudents ? `Send to ${newStudents} new student${newStudents === 1 ? "" : "s"}` : `Sent to all ${sentCount}`) : `Send to ${enrolled} student${enrolled === 1 ? "" : "s"}`}
          </Button>
        ) : (
          <p className="mt-4 text-xs text-muted-foreground">Only the lecture&apos;s faculty can send.</p>
        )}
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send to {published ? newStudents : enrolled} students?</AlertDialogTitle>
            <AlertDialogDescription>This publishes the notes{includeQuiz ? " and quiz" : ""} and emails every enrolled student their personal link. You can unpublish later to make changes.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={send} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function UnpublishButton({ lectureId }: { lectureId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        if (!confirm("Unpublish? Students' links will show that the lecture isn't available until you send it again.")) return;
        setBusy(true);
        try {
          await api(`/api/lectures/${lectureId}/unpublish`, { method: "POST" });
          toast.success("Unpublished — you can edit again.");
          router.refresh();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      Unpublish to edit
    </Button>
  );
}
