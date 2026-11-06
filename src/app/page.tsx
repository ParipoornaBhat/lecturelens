import {
  ArrowRight,
  AudioLines,
  BookOpenCheck,
  CheckCircle2,
  FileText,
  Layers,
  ListChecks,
  Lock,
  Mic,
  PenTool,
  Presentation,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { cn } from "cn";

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#trust" className="hover:text-foreground">Privacy & security</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "lg" })}>Sign in</Link>
            <Link href="/login" className={cn(buttonVariants({ size: "lg" }), "px-4")}>
              Get started <ArrowRight />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" />
          <div className="relative mx-auto max-w-6xl px-5 pt-20 pb-16 text-center md:pt-28">
            <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs">
              <Sparkles className="size-3.5 text-primary" />
              Voice + smart board + slides → study-ready notes
            </div>
            <h1 className="mx-auto max-w-4xl text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              Teach once. <span className="text-primary">Every student</span> gets the whole lecture.
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
              {brand.name} captures what you say, what you write on the board and the slides you present —
              then turns it into accurate, source-linked notes and quizzes you review before anything is published.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link href="/login" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
                Start capturing <ArrowRight />
              </Link>
              <a href="#how" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-5 text-base")}>
                See how it works
              </a>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Works in modern browsers on laptops, tablets and interactive displays.</p>
          </div>
          <div className="relative mx-auto max-w-6xl px-5 pb-24">
            <ProductPreview />
          </div>
        </section>

        {/* Sources */}
        <section className="border-y bg-surface/60">
          <div className="mx-auto grid max-w-6xl gap-px overflow-hidden px-5 py-12 md:grid-cols-3">
            {[
              { icon: Mic, title: "Spoken explanation", body: "Chunked, resilient audio capture with live, timestamped transcript and easy corrections." },
              { icon: PenTool, title: "Smart-board writing", body: "Pen, stylus or touch. Strokes are stored as vectors with timestamps — not just screenshots." },
              { icon: Presentation, title: "Your slide deck", body: "Upload PPTX or PDF. Slide text and speaker notes are aligned to the moment each slide was shown." },
            ].map((f) => (
              <div key={f.title} className="flex gap-4 p-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <f.icon className="size-5" />
                </div>
                <div>
                  <h3 className="font-medium">{f.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl px-5 py-24">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-primary">Built for the classroom</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">Everything a lecture produces, in one place</h2>
            <p className="mt-4 text-muted-foreground">
              Designed with faculty for real teaching conditions — patchy campus Wi-Fi, mid-lecture pauses, and boards full of equations.
            </p>
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: AudioLines, title: "Live transcript", body: "Near-live, timestamped transcript. Mark definitions, examples and exam-relevant moments as you go." },
              { icon: Layers, title: "Multi-page smart board", body: "Highlighter, shapes, connectors, text, zoom, pan, undo/redo and full-screen mode for large displays." },
              { icon: Timer, title: "One lecture clock", body: "Audio, board strokes and slide changes share one timeline — click a sentence to see the board at that moment." },
              { icon: FileText, title: "Source-linked notes", body: "Detailed, concise or simplified notes, every section linked back to the transcript, board page or slide." },
              { icon: ListChecks, title: "Grounded quizzes", body: "MCQs, true/false, fill-ins and more — each with answer, explanation, difficulty and source." },
              { icon: BookOpenCheck, title: "Faculty stays in control", body: "Everything AI-generated is a draft. Edit, regenerate sections and approve before students see it." },
            ].map((f) => (
              <div key={f.title} className="group rounded-2xl border bg-card p-6 transition-shadow hover:shadow-md">
                <f.icon className="size-5 text-primary" />
                <h3 className="mt-4 font-medium">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-y bg-surface/60">
          <div className="mx-auto max-w-6xl px-5 py-24">
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">From bell to study guide in four steps</h2>
            <ol className="mt-12 grid gap-6 md:grid-cols-4">
              {[
                ["Set up", "Pick the course and unit, add a title and learning outcomes, attach your slides."],
                ["Teach", "Start capture after confirming consent. Speak, write and present as usual."],
                ["Process", "When you end the lecture, transcription, handwriting recognition and generation run in the background."],
                ["Review & publish", "Compare drafts with the sources, edit, approve and publish to enrolled students."],
              ].map(([title, body], i) => (
                <li key={title} className="relative rounded-2xl border bg-card p-6">
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                  <h3 className="mt-4 font-medium">{title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Trust */}
        <section id="trust" className="mx-auto max-w-6xl px-5 py-24">
          <div className="grid items-start gap-10 md:grid-cols-2">
            <div>
              <p className="text-sm font-medium text-primary">Privacy by design</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">Classroom recordings are sensitive. We treat them that way.</h2>
              <p className="mt-4 text-muted-foreground">
                Configurable controls help your institution align with its own policies and applicable law.
              </p>
            </div>
            <ul className="grid gap-3">
              {[
                [ShieldCheck, "Role-based access enforced on the server, scoped to course membership"],
                [Lock, "Private media served only through short-lived signed links"],
                [Mic, "Microphone is requested only when faculty explicitly start capture"],
                [CheckCircle2, "Consent confirmation and a clear recording indicator throughout"],
                [Layers, "Original audio, transcript and board data are never overwritten by edits"],
                [FileText, "Audit logs, retention settings and provider choice controlled by your institution"],
              ].map(([Icon, text]) => {
                const I = Icon as typeof Lock;
                return (
                  <li key={text as string} className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm">
                    <I className="mt-0.5 size-4 shrink-0 text-success" />
                    {text as string}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-24">
          <div className="relative overflow-hidden rounded-3xl bg-primary px-8 py-14 text-center text-primary-foreground">
            <div className="bg-grid absolute inset-0 opacity-20" />
            <h2 className="relative text-3xl font-semibold tracking-tight">Bring every lecture to every student.</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-primary-foreground/80">Sign in with your institution account to get started.</p>
            <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "relative mt-8 h-11 px-6 text-base")}>
              Sign in <ArrowRight />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground md:flex-row">
          <Logo className="text-foreground" />
          <p>© {brand.name}. Lecture intelligence for institutions.</p>
        </div>
      </footer>
    </div>
  );
}

/** Static, illustrative preview of the lecture workspace (pure markup, no screenshots). */
function ProductPreview() {
  return (
    <div className="mx-auto overflow-hidden rounded-2xl border bg-card shadow-2xl shadow-primary/10 ring-1 ring-black/5">
      <div className="flex items-center justify-between border-b bg-surface px-4 py-2.5">
        <div className="flex items-center gap-3 text-sm">
          <span className="flex items-center gap-1.5 rounded-full bg-recording/10 px-2.5 py-0.5 text-xs font-medium text-recording">
            <span className="animate-rec size-2 rounded-full bg-recording" /> Recording
          </span>
          <span className="font-medium">CS201 · Binary Search Trees</span>
        </div>
        <span className="font-mono text-sm tabular-nums text-muted-foreground">00:24:17</span>
      </div>
      <div className="grid md:grid-cols-[320px_1fr]">
        <div className="hidden border-r p-4 text-left text-sm md:block">
          <p className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">Live transcript</p>
          {[
            ["23:41", "A binary search tree keeps every left child smaller than its parent…", "definition"],
            ["23:58", "…so searching only follows one path from the root.", null],
            ["24:09", "Let's insert 42 and trace where it lands.", "example"],
          ].map(([t, text, tag]) => (
            <div key={t} className="mb-3 rounded-lg p-2 hover:bg-muted">
              <div className="mb-1 flex items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">{t}</span>
                {tag && <span className="rounded bg-accent px-1.5 text-[10px] font-medium text-accent-foreground uppercase">{tag}</span>}
              </div>
              <p className="leading-snug">{text}</p>
            </div>
          ))}
        </div>
        <div className="relative aspect-[16/9] bg-white dark:bg-neutral-950">
          <div className="bg-grid absolute inset-0 opacity-60" />
          <svg viewBox="0 0 640 360" className="absolute inset-0 size-full">
            <g fill="none" strokeLinecap="round" strokeWidth="3" className="stroke-indigo-600 dark:stroke-indigo-400">
              <circle cx="320" cy="70" r="24" />
              <circle cx="220" cy="160" r="24" />
              <circle cx="420" cy="160" r="24" />
              <circle cx="170" cy="250" r="24" />
              <circle cx="270" cy="250" r="24" />
              <circle cx="470" cy="250" r="24" className="stroke-rose-500" />
              <path d="M302 87 238 143M338 87l64 56M205 178l-22 52M235 178l22 52M435 178l22 52" />
            </g>
            <g className="fill-neutral-800 dark:fill-neutral-200" fontFamily="ui-sans-serif" fontSize="16" textAnchor="middle" fontWeight="600">
              <text x="320" y="76">50</text><text x="220" y="166">30</text><text x="420" y="166">70</text>
              <text x="170" y="256">20</text><text x="270" y="256">40</text><text x="470" y="256">80</text>
            </g>
            <rect x="490" y="40" width="130" height="46" rx="8" className="fill-yellow-300/50" />
            <text x="555" y="69" textAnchor="middle" fontSize="15" className="fill-neutral-800 dark:fill-neutral-200" fontFamily="ui-sans-serif">left &lt; root &lt; right</text>
          </svg>
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border bg-card/95 p-1.5 shadow-lg">
            {["bg-neutral-900", "bg-indigo-600", "bg-rose-500", "bg-emerald-600"].map((c) => (
              <span key={c} className={cn("size-5 rounded-full ring-2 ring-card", c)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
