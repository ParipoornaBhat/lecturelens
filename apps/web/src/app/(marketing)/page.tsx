import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  BookOpenCheck,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Cpu,
  FileCheck2,
  FileText,
  GraduationCap,
  HelpCircle,
  Languages,
  Layers,
  ListChecks,
  Lock,
  Mic,
  PenTool,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users2,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { cn } from "cn";

export const metadata: Metadata = {
  title: "LectureLens — AI Lecture Capture, Smart Board OCR & Study Hubs",
  description:
    "Teach as usual. LectureLens captures voice, smart boards, and slides into accurate revision notes and quizzes held behind an educator review gate before students study.",
  openGraph: {
    title: "LectureLens — AI Lecture Intelligence for Colleges",
    description:
      "Captures voice, smart board writing, and slides into teacher-approved study hubs. Start your 14-day trial.",
  },
};

export default function LandingPage() {
  return (
    <div className="flex flex-col">
      {/* 1. Hero Section */}
      <section className="relative overflow-hidden border-b border-border/40">
        <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
        <div className="relative mx-auto max-w-5xl px-5 pt-20 pb-16 text-center md:pt-28">
          <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1 text-xs font-semibold text-primary shadow-xs">
            <Sparkles className="size-3.5" />
            <span>Voice + Smart Board + Slides → Teacher-Approved Notes & Quizzes</span>
          </div>

          <h1 className="mx-auto max-w-4xl text-4xl font-bold tracking-tight text-balance md:text-6xl lg:leading-[1.15]">
            Teach once. <span className="text-primary">Every student</span> gets the complete lecture.
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground text-pretty">
            {brand.name} captures what you say, what you write on the board, and the slides you present — then turns it
            into accurate, source-linked study notes and quizzes.{" "}
            <strong className="text-foreground">Nothing reaches students until you review and approve it.</strong>
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className={cn(buttonVariants({ size: "lg" }), "h-11 px-6 text-base font-semibold shadow-md")}
            >
              Start 14-Day Free Trial <ArrowRight className="ml-1.5 size-4" />
            </Link>
            <Link
              href="/pricing"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-5 text-base")}
            >
              View Pricing Plans
            </Link>
          </div>

          <div className="mt-5 flex items-center justify-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <CheckCircle2 className="size-3.5 text-emerald-500" /> 14-day full Pro trial
            </span>
            <span className="flex items-center gap-1">
              <CheckCircle2 className="size-3.5 text-emerald-500" /> No credit card required
            </span>
            <span className="flex items-center gap-1">
              <CheckCircle2 className="size-3.5 text-emerald-500" /> Self-serve setup in 3 mins
            </span>
          </div>
        </div>

        {/* Live Interactive Classroom Workspace Preview */}
        <div className="relative mx-auto max-w-5xl px-5 pb-20">
          <ProductPreview />
        </div>
      </section>

      {/* 2. How it works (Teach -> AI drafts -> Teacher approves -> Students study) */}
      <section id="how" className="border-b border-border/60 bg-surface/40 py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="text-center">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">Pedagogical Workflow</span>
            <h2 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">
              From classroom bell to study guide in 4 steps
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
              Built around one core principle: AI serves the teacher, and the teacher maintains absolute authority over
              what is published to students.
            </p>
          </div>

          <div className="mt-16 grid gap-6 md:grid-cols-4">
            {[
              {
                step: "01",
                badge: "Teach",
                title: "Teach as usual",
                desc: "Speak naturally, write equations on the smart board, and advance your slides. You can also import phone recordings and board photos later.",
                icon: Mic,
              },
              {
                step: "02",
                badge: "AI Drafts",
                title: "Multimodal Processing",
                desc: "Audio is transcribed with Whisper, handwriting is digitized via Vision OCR, and notes & quizzes are grounded strictly in your sources.",
                icon: BrainCircuit,
              },
              {
                step: "03",
                badge: "Approval Gate",
                title: "Teacher Reviews & Approves",
                desc: "Inspect side-by-side drafts against transcript and board photos. Edit, re-roll questions, or get HoD sign-off. Zero hallucinations reach students.",
                icon: FileCheck2,
              },
              {
                step: "04",
                badge: "Study",
                title: "Students Master the Material",
                desc: "Enrolled students receive instant study hubs: structured notes, spaced repetition flashcards (FSRS), practice quizzes, and an AI tutor.",
                icon: GraduationCap,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.step}
                  className="relative rounded-2xl border border-border bg-card p-6 shadow-xs transition hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-primary">{card.step}</span>
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                      {card.badge}
                    </span>
                  </div>
                  <div className="mt-5 flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <Icon className="size-5" />
                  </div>
                  <h3 className="mt-4 font-semibold text-foreground">{card.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{card.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Features Section */}
      <section id="features" className="border-b border-border/60 py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="max-w-2xl">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">Engineered for Higher Ed</span>
            <h2 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">
              Everything your classrooms produce, synthesized
            </h2>
            <p className="mt-3 text-muted-foreground">
              Designed for real campus environments — unstable Wi-Fi, complex mathematical formulas, physical
              blackboards, and diverse regional languages.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: AudioLines,
                title: "Resilient Audio Capture",
                body: "Chunked 4-minute Opus recording buffers offline and handles disconnections. Transcribes speaker voice with Whisper large models.",
              },
              {
                icon: PenTool,
                title: "Vector Smart Board & OCR",
                body: "Draw with pen, stylus, or touch. OCR reads blackboard photos and handwriting diagrams, turning formulas into editable LaTeX text.",
              },
              {
                icon: Clock,
                title: "Unified Lecture Clock",
                body: "Audio, blackboard strokes, and slide transitions share a single synchronized timeline. Click any sentence to jump to that moment.",
              },
              {
                icon: FileText,
                title: "Four-Part Study Notes",
                body: "Generates comprehensive, concise, simplified, and formula recap notes. Every claim links back to the original transcript or board page.",
              },
              {
                icon: ListChecks,
                title: "FSRS Flashcards & Quizzes",
                body: "Grounded multiple-choice questions, fill-in-the-blanks, and Free Spaced Repetition (FSRS) flashcards that schedule daily student reviews.",
              },
              {
                icon: Languages,
                title: "Regional Translations",
                body: "One-click translation of approved lecture notes into Kannada and Hindi, making technical concepts accessible to all students.",
              },
            ].map((f) => (
              <div
                key={f.title}
                className="group rounded-2xl border border-border bg-card p-6 shadow-xs transition hover:border-primary/50 hover:shadow-md"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:scale-105">
                  <f.icon className="size-5" />
                </div>
                <h3 className="mt-4 font-semibold text-foreground">{f.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. For Teachers & For Students */}
      <section className="border-b border-border/60 bg-surface/40 py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="grid gap-12 lg:grid-cols-2">
            {/* For Teachers */}
            <div id="teachers" className="rounded-3xl border border-border bg-card p-8 md:p-10">
              <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                <BookOpenCheck className="size-3.5" /> For Faculty & HoDs
              </div>
              <h3 className="mt-4 text-2xl font-bold tracking-tight">Complete Control Over Every Word Published</h3>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Teachers never have to worry about AI hallucinating incorrect explanations or test questions. You review
                the drafts in an intuitive Review Studio, tweak anything in seconds, and publish only when satisfied.
              </p>
              <ul className="mt-6 space-y-3.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>HoD Approval Gate:</strong> Institutions can mandate department head sign-off before
                    lectures go live.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>Automated Quiz Grading:</strong> Quizzes are auto-graded with performance heatmaps showing
                    which topics students struggled with.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>Multiple Ingestion Modes:</strong> Teach live on screen, upload phone voice memos, or
                    photograph traditional chalkboards.
                  </span>
                </li>
              </ul>
            </div>

            {/* For Students */}
            <div id="students" className="rounded-3xl border border-border bg-card p-8 md:p-10">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                <GraduationCap className="size-3.5" /> For Enrolled Students
              </div>
              <h3 className="mt-4 text-2xl font-bold tracking-tight">A Personal Study Hub for Every Lecture</h3>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Students can focus on listening in class instead of frantically scribbling down blackboard notes.
                Everything is organized into their class dashboard, backed by spaced repetition to guarantee exam
                readiness.
              </p>
              <ul className="mt-6 space-y-3.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>Grounded AI Tutor:</strong> Students can ask questions answered exclusively using their
                    teacher&apos;s verified lecture context.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>Daily FSRS Flashcard Streaks:</strong> Science-backed spaced repetition algorithm schedules
                    flashcard reviews before exams.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>
                    <strong>Listen Anywhere:</strong> Built-in text-to-speech audio player to review notes during campus
                    commutes.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Security & Privacy */}
      <section id="security" className="border-b border-border/60 py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">Enterprise Grade</span>
              <h2 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">
                Classroom data is sensitive. We treat it like medical records.
              </h2>
              <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
                Colleges and universities handle intellectual property and student privacy. LectureLens enforces strict
                tenant isolation, explicit microphone consent, and tamper-evident audit logs.
              </p>

              <div className="mt-6 flex flex-wrap gap-4 text-xs font-medium text-foreground">
                <span className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5">
                  <ShieldCheck className="size-4 text-emerald-500" /> DPDP & FERPA Aligned
                </span>
                <span className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5">
                  <Lock className="size-4 text-indigo-500" /> Short-lived Signed Media
                </span>
                <span className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5">
                  <Cpu className="size-4 text-amber-500" /> Zero AI Training on Student Data
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  title: "Tenant Isolation",
                  desc: "Every database query is strictly scoped to the college's institutionId with cascading security rules.",
                },
                {
                  title: "Explicit Consent",
                  desc: "Faculty confirm audio recording consent per session, with prominent in-browser recording badges.",
                },
                {
                  title: "Immutable Sources",
                  desc: "Original audio chunks and blackboard stroke vectors are permanently preserved; edits never overwrite sources.",
                },
                {
                  title: "Audit Trail",
                  desc: "All logins, invites, approvals, and content modifications are logged with actor, timestamp, and IP.",
                },
              ].map((s) => (
                <div key={s.title} className="rounded-xl border border-border bg-card p-4">
                  <h4 className="text-sm font-semibold text-foreground">{s.title}</h4>
                  <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. FAQ Section */}
      <section className="border-b border-border/60 bg-surface/30 py-24">
        <div className="mx-auto max-w-4xl px-5">
          <div className="text-center">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">Frequently Asked Questions</span>
            <h2 className="mt-2 text-3xl font-bold tracking-tight">Got questions? We have answers.</h2>
          </div>

          <div className="mt-12 space-y-4">
            {[
              {
                q: "How does the 14-day free trial work?",
                a: "When you sign up your college or department, you instantly receive 14 days of access on the Pro plan with 150 active seats and 30 hours of AI processing. No credit card is required to sign up.",
              },
              {
                q: "What hardware is required in our classrooms?",
                a: "Nothing proprietary! LectureLens runs in any modern web browser on standard laptops, iPads, tablets, or interactive smart boards (ViewSonic, Promethean, Samsung Flip). You can also upload audio recordings and blackboard photos after class.",
              },
              {
                q: "Can LectureLens handle mathematical formulas and equations?",
                a: "Yes. Our Vision OCR and LLM pipelines are specially prompted to preserve LaTeX notation and chemical formulas from chalkboard photos and stylus handwriting.",
              },
              {
                q: "Can the AI generate content without teacher review?",
                a: "Never. LectureLens enforces a mandatory review gate. AI drafts notes, quizzes, and flashcards, but they remain strictly unpublished until the assigned professor (and optionally HoD) clicks Approve.",
              },
              {
                q: "How are student accounts imported?",
                a: "Administrators or professors can paste a list of emails, upload a CSV with branch/semester/section columns, or send one-click invitation links that support Google Sign-In.",
              },
              {
                q: "What payment methods are supported?",
                a: "We support Razorpay Checkout for institutional credit cards, debit cards, UPI, net banking, and corporate GST invoicing for colleges across India and internationally.",
              },
            ].map((faq, i) => (
              <details
                key={i}
                className="group rounded-2xl border border-border bg-card p-5 transition hover:border-border/80 open:border-primary/40 open:bg-card"
              >
                <summary className="flex cursor-pointer items-center justify-between text-sm font-semibold text-foreground">
                  <span>{faq.q}</span>
                  <span className="ml-4 size-5 shrink-0 rounded-full border border-border flex items-center justify-center text-xs group-open:rotate-45 transition">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground border-t border-border/60 pt-3">
                  {faq.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Call To Action (CTA) */}
      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className="relative overflow-hidden rounded-3xl bg-primary px-8 py-16 text-center text-primary-foreground shadow-2xl">
          <div className="bg-grid absolute inset-0 opacity-20" />
          <h2 className="relative text-3xl font-bold tracking-tight md:text-5xl">
            Bring LectureLens to your campus today.
          </h2>
          <p className="relative mx-auto mt-4 max-w-xl text-base text-primary-foreground/85">
            Empower your faculty with automated lecture intelligence while guaranteeing students verified, high-yield
            revision hubs.
          </p>

          <div className="relative mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className={cn(
                buttonVariants({ variant: "secondary", size: "lg" }),
                "h-12 px-7 text-base font-semibold shadow-lg text-primary",
              )}
            >
              Start 14-Day Free Pro Trial <ArrowRight className="ml-1.5 size-4" />
            </Link>
            <Link
              href="/contact"
              className="inline-flex h-12 items-center justify-center rounded-lg border border-primary-foreground/30 bg-primary-foreground/10 px-6 text-base font-medium text-primary-foreground transition hover:bg-primary-foreground/20"
            >
              Talk to College Sales
            </Link>
          </div>
          <p className="relative mt-4 text-xs text-primary-foreground/70">
            No credit card required · Instant setup in under 3 minutes
          </p>
        </div>
      </section>
    </div>
  );
}

/** Product preview mockup */
function ProductPreview() {
  return (
    <div className="mx-auto overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-primary/10 ring-1 ring-border">
      <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-2.5">
        <div className="flex items-center gap-3 text-sm">
          <span className="flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <span className="size-2 rounded-full bg-rose-500 animate-pulse" /> Live Capture
          </span>
          <span className="font-medium text-foreground">CS201 · Binary Search Trees & AVL Rotations</span>
        </div>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">00:38:42</span>
      </div>

      <div className="grid md:grid-cols-[340px_1fr]">
        <div className="hidden border-r border-border p-4 text-left text-xs md:block bg-surface/30">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-semibold uppercase tracking-wider text-muted-foreground text-[10px]">
              Live Transcription
            </p>
            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">
              Whisper V3
            </span>
          </div>

          {[
            {
              time: "37:12",
              text: "When an unbalanced insertion occurs in the right subtree of the right child...",
              tag: "concept",
            },
            {
              time: "37:45",
              text: "...we perform a single left rotation around the pivot node to restore balance factor.",
              tag: "formula",
            },
            {
              time: "38:20",
              text: "Notice that tree height remains logarithmic: O(log N) worst case search.",
              tag: "exam tip",
            },
          ].map((item, i) => (
            <div key={i} className="mb-2.5 rounded-lg border border-border/60 bg-card p-2.5 shadow-2xs">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-mono text-[10px] text-muted-foreground">{item.time}</span>
                <span className="rounded bg-primary/10 px-1.5 py-0.2 text-[9px] font-semibold text-primary uppercase">
                  {item.tag}
                </span>
              </div>
              <p className="leading-relaxed text-foreground">{item.text}</p>
            </div>
          ))}
        </div>

        {/* Board visualizer */}
        <div className="relative aspect-[16/9] bg-white dark:bg-neutral-950 p-6 flex flex-col justify-between">
          <div className="bg-grid absolute inset-0 opacity-40" />

          <svg viewBox="0 0 640 320" className="relative size-full">
            <g fill="none" strokeLinecap="round" strokeWidth="2.5" className="stroke-indigo-600 dark:stroke-indigo-400">
              <circle cx="320" cy="50" r="22" />
              <circle cx="220" cy="130" r="22" />
              <circle cx="420" cy="130" r="22" />
              <circle cx="170" cy="210" r="22" />
              <circle cx="270" cy="210" r="22" />
              <circle cx="470" cy="210" r="22" className="stroke-rose-500" />
              <path d="M305 66 235 114M335 66l70 48M205 146l-20 48M235 146l20 48M435 146l20 48" />
            </g>
            <g
              className="fill-neutral-900 dark:fill-neutral-100"
              fontFamily="ui-sans-serif"
              fontSize="14"
              textAnchor="middle"
              fontWeight="600"
            >
              <text x="320" y="55">50</text>
              <text x="220" y="135">30</text>
              <text x="420" y="135">70</text>
              <text x="170" y="215">20</text>
              <text x="270" y="215">40</text>
              <text x="470" y="215">85</text>
            </g>
            <rect x="460" y="25" width="160" height="40" rx="8" className="fill-amber-400/20 stroke-amber-500/40" />
            <text
              x="540"
              y="50"
              textAnchor="middle"
              fontSize="12"
              className="fill-amber-700 dark:fill-amber-300 font-mono font-medium"
            >
              Left Rotation (RR case)
            </text>
          </svg>

          <div className="relative flex items-center justify-between rounded-xl border border-border bg-card/90 px-4 py-2 backdrop-blur-xs text-xs">
            <span className="text-muted-foreground">Smart Board: Page 2 of 4</span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">OCR Vector Sync Active</span>
          </div>
        </div>
      </div>
    </div>
  );
}
