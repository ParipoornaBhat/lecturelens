"use client";

import { cn } from "cn";
import {
  Bookmark,
  BookmarkCheck,
  BookOpenText,
  Bot,
  Brain,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  GraduationCap,
  Languages,
  Layers,
  Loader2,
  MessageCircleQuestion,
  Pause,
  Presentation,
  Play,
  Repeat,
  RotateCcw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Square,
  Timer,
  User,
  Volume2,
  Waves,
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
import { toggleSavedLectureAction } from "@/server/actions/manage";
import type { StudentLectureView } from "@/server/services/learning";
import {
  getLectureFlashcardReviewsAction,
  recordFlashcardReviewAction,
  translateNotesAction,
} from "./actions";
import { downloadNotesPdf } from "./pdf-export";

type View = StudentLectureView;

const NOTE_PARTS = [
  { kind: "quick_revision", label: "Quick revision" },
  { kind: "structured", label: "Notes" },
  { kind: "detailed", label: "Detailed explanation" },
  { kind: "revision_questions", label: "Revision questions" },
];

export type HubTab = "replay" | "notes" | "flashcards" | "quiz" | "ask" | "pages";

/**
 * Modern student study hub per lecture:
 * - Tabs for Notes, Flashcards (FSRS spaced repetition), Quiz, Ask AI, Board & Slides
 * - Speech synthesis "Listen to notes"
 * - Instant translation to Kannada or Hindi
 * - PDF download
 */
export function LectureView({ view, token }: { view: View; token?: string }) {
  const [activeTab, setActiveTab] = useState<HubTab>("notes");

  const base = `/api/learn/${view.lecture.id}`;
  const headers = useMemo(() => {
    const h: Record<string, string> = {};
    if (token) h["X-Lecture-Token"] = token;
    return h;
  }, [token]);

  const media = (assetId: string) =>
    view.preview
      ? `/api/media/${assetId}`
      : `${base}/media/${assetId}${token ? `?t=${encodeURIComponent(token)}` : ""}`;

  const call = useCallback(
    async <T,>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> => {
      const res = await fetch(`${base}${path}`, {
        method: init.method ?? "GET",
        headers: {
          ...headers,
          ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
        credentials: "same-origin",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        throw new Error(body?.error?.message ?? "Something went wrong. Please try again.");
      }
      return body.data as T;
    },
    [base, headers],
  );

  const l = view.lecture;
  const hasPages = view.boardPages.some((p) => p.snapshotAssetId) || view.decks.length > 0;

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      {view.preview && (
        <div className="sticky top-0 z-40 bg-info px-4 py-2 text-center text-sm font-medium text-white shadow-xs">
          Preview Mode — This is how students see this lecture. Quizzes and questions are simulated.
        </div>
      )}

      {/* Header Banner */}
      <header className="border-b bg-primary text-primary-foreground">
        <div className="mx-auto max-w-4xl px-5 pt-6 pb-8">
          <div className="flex items-center justify-between text-xs font-semibold opacity-90 uppercase tracking-wider">
            <span>
              {l.institution} <span className="opacity-60">· {l.brand}</span>
            </span>
            <span className="font-mono">{l.courseCode}</span>
          </div>
          <p className="mt-4 font-mono text-xs opacity-85">{l.courseTitle}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-balance sm:text-3xl leading-snug">
            {l.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm opacity-90">
            {l.faculty && (
              <span className="flex items-center gap-1.5">
                <User className="size-4" /> {l.faculty}
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <Clock className="size-4" /> {formatDate(l.date)} · {formatDuration(l.durationMs)}
            </span>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {!token && !view.preview && <SaveButton lectureId={l.id} initial={view.saved} />}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void downloadNotesPdf(view)}
              className="h-8 rounded-full text-xs font-medium shadow-xs"
            >
              <Download className="size-3.5 mr-1.5" /> Download PDF
            </Button>
          </div>
        </div>
      </header>

      {/* Sticky Tab Navigation Bar */}
      <nav className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div role="tablist" aria-label="Study sections" className="mx-auto flex max-w-4xl items-center gap-1.5 overflow-x-auto px-4 py-2.5 text-sm">
          {[
            { id: "replay" as const, label: "Replay", icon: Play },
            { id: "notes" as const, label: "Notes", icon: BookOpenText },
            {
              id: "flashcards" as const,
              label: `Flashcards${view.flashcards.length ? ` (${view.flashcards.length})` : ""}`,
              icon: Brain,
            },
            ...(view.quiz ? [{ id: "quiz" as const, label: "Quiz", icon: GraduationCap }] : []),
            { id: "ask" as const, label: "Ask AI", icon: MessageCircleQuestion },
            ...(hasPages ? [{ id: "pages" as const, label: "Board & Slides", icon: Layers }] : []),
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`study-tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls="study-panel"
              onClick={() => setActiveTab(id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 font-medium transition-all",
                activeTab === id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* Main Study Hub Tabs Content */}
      <main id="study-panel" role="tabpanel" aria-labelledby={`study-tab-${activeTab}`} className="mx-auto max-w-4xl px-4 py-8 md:px-6">
        {view.recap && (
          <section className="mb-8 rounded-2xl border border-primary/20 bg-accent/30 p-5 shadow-xs">
            <p className="text-xs font-semibold tracking-wider text-accent-foreground uppercase mb-1">
              Lecture Recap
            </p>
            <p className="text-sm leading-relaxed text-foreground">{view.recap}</p>
            {view.quiz?.required && (
              <p className="mt-2.5 text-xs font-semibold text-recording">
                * Your teacher marked the practice quiz as required.
              </p>
            )}
          </section>
        )}

        {activeTab === "replay" && <ReplayTab view={view} media={media} onSeekTopic={(_ms) => {}} />}
        {activeTab === "notes" && <NotesTab view={view} />}
        {activeTab === "flashcards" && <FlashcardsTab view={view} disabled={view.preview} />}
        {activeTab === "quiz" && view.quiz && (
          <QuizTab quiz={view.quiz} call={call} disabled={view.preview} />
        )}
        {activeTab === "ask" && <AskAiTab view={view} call={call} disabled={view.preview} />}
        {activeTab === "pages" && hasPages && <BoardAndSlidesTab view={view} media={media} />}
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
      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium hover:bg-white/25 transition-colors"
    >
      {saved ? <BookmarkCheck className="size-3.5" /> : <Bookmark className="size-3.5" />}
      {saved ? "Saved" : "Save for later"}
    </button>
  );
}

/* ========================================================================= */
/* 1. NOTES TAB (Listen to Notes TTS + Kannada/Hindi Translate + PDF Export)  */
/* ========================================================================= */

function NotesTab({ view }: { view: View }) {
  const available = NOTE_PARTS.filter((p) => view.sections.some((s) => s.part === p.kind));
  const [part, setPart] = useState(available[0]?.kind ?? "structured");

  // Translation state: original | "kn" | "hi"
  const [lang, setLang] = useState<"original" | "kn" | "hi">("original");
  const [translatedSections, setTranslatedSections] = useState<
    Array<{ id: string; heading: string; body: string; part: string }>
  >([]);
  const [isTranslating, setIsTranslating] = useState(false);

  // Speech synthesis state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const activeSections = useMemo(() => {
    const source = lang === "original" ? view.sections : translatedSections;
    return source.filter((s) => s.part === part);
  }, [lang, part, view.sections, translatedSections]);

  const handleTranslate = async (targetLang: "original" | "kn" | "hi") => {
    if (targetLang === "original") {
      setLang("original");
      return;
    }
    setIsTranslating(true);
    try {
      const res = await translateNotesAction({ lectureId: view.lecture.id, lang: targetLang });
      if (res.ok && res.sections) {
        setTranslatedSections(res.sections);
        setLang(targetLang);
        toast.success(`Notes translated to ${targetLang === "kn" ? "Kannada (ಕನ್ನಡ)" : "Hindi (हिंदी)"}`);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setIsTranslating(false);
    }
  };

  // Web Speech synthesis implementation
  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      setIsPlaying(false);
      setIsPaused(false);
    }
  }, []);

  const togglePlay = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      toast.error("Speech synthesis is not supported in this browser.");
      return;
    }

    if (isPlaying) {
      if (isPaused) {
        window.speechSynthesis.resume();
        setIsPaused(false);
      } else {
        window.speechSynthesis.pause();
        setIsPaused(true);
      }
      return;
    }

    // Build plain speech text from current active sections
    const textToRead = activeSections
      .map((s) => `${s.heading}. ${s.body.replace(/[#*`[\]()]/g, "")}`)
      .join(". ");

    if (!textToRead.trim()) {
      toast.error("No notes text to read.");
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.rate = speechRate;
    if (lang === "kn") utterance.lang = "kn-IN";
    else if (lang === "hi") utterance.lang = "hi-IN";
    else utterance.lang = "en-IN";

    utterance.onend = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };
    utterance.onerror = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
    setIsPlaying(true);
    setIsPaused(false);
  };

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, [stopSpeech]);

  return (
    <div className="space-y-6">
      {/* Learning Objectives banner */}
      {view.lecture.objectives.length > 0 && (
        <div className="rounded-2xl border bg-card p-4 text-sm shadow-xs">
          <p className="mb-2 font-semibold text-foreground">Learning Objectives</p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground leading-relaxed">
            {view.lecture.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Action Bar: Audio TTS & Language translation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/60 p-3 shadow-xs">
        {/* Listen to Notes Controls */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={togglePlay}
            className={cn("rounded-xl text-xs font-medium h-9", isPlaying && !isPaused && "bg-recording hover:bg-recording/90")}
          >
            {isPlaying && !isPaused ? (
              <>
                <Pause className="size-3.5 mr-1.5" /> Pause reading
              </>
            ) : isPaused ? (
              <>
                <Play className="size-3.5 mr-1.5" /> Resume reading
              </>
            ) : (
              <>
                <Volume2 className="size-3.5 mr-1.5" /> Listen to notes
              </>
            )}
          </Button>

          {isPlaying && (
            <Button size="icon" variant="ghost" onClick={stopSpeech} className="size-9 rounded-xl" aria-label="Stop audio">
              <Square className="size-3.5 text-muted-foreground" />
            </Button>
          )}

          {/* Speed Selector */}
          <select
            value={speechRate}
            onChange={(e) => {
              const r = parseFloat(e.target.value);
              setSpeechRate(r);
              if (isPlaying) {
                stopSpeech();
              }
            }}
            className="h-8 rounded-lg border border-input bg-card px-2 text-xs text-muted-foreground"
            aria-label="Audio rate"
          >
            <option value="1.0">1.0x</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
          </select>
        </div>

        {/* Translation Selector */}
        <div className="flex items-center gap-2">
          <Languages className="size-4 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground hidden sm:inline">Language:</span>
          <div className="inline-flex rounded-lg border border-border/80 bg-muted/60 p-0.5 text-xs">
            <button
              onClick={() => handleTranslate("original")}
              className={cn("px-2.5 py-1 rounded-md transition-colors", lang === "original" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground")}
            >
              English
            </button>
            <button
              disabled={isTranslating}
              onClick={() => handleTranslate("kn")}
              className={cn("px-2.5 py-1 rounded-md transition-colors", lang === "kn" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground")}
            >
              ಕನ್ನಡ
            </button>
            <button
              disabled={isTranslating}
              onClick={() => handleTranslate("hi")}
              className={cn("px-2.5 py-1 rounded-md transition-colors", lang === "hi" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground")}
            >
              हिंदी
            </button>
          </div>
          {isTranslating && <Loader2 className="size-4 animate-spin text-primary" />}
        </div>
      </div>

      {/* Note Parts Sub-tabs */}
      {available.length > 0 && (
        <div role="tablist" className="flex gap-1.5 overflow-x-auto rounded-xl bg-muted p-1">
          {available.map((p) => (
            <button
              key={p.kind}
              role="tab"
              aria-selected={part === p.kind}
              onClick={() => setPart(p.kind)}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                part === p.kind ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Sections Content */}
      {activeSections.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">Notes aren&apos;t available yet for this section.</p>
      ) : (
        <div className="grid gap-5">
          {activeSections.map((s) => (
            <article key={s.id} className="rounded-2xl border bg-card p-6 shadow-xs">
              <h3 className="mb-3 text-lg font-semibold tracking-tight text-foreground">{s.heading}</h3>
              <div className="notes-prose text-sm text-foreground/90">
                <Markdown>{s.body}</Markdown>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* ========================================================================= */
/* 2. FLASHCARDS TAB (FSRS Spaced Repetition via ts-fsrs & flashcard_reviews) */
/* ========================================================================= */

function FlashcardsTab({ view, disabled }: { view: View; disabled?: boolean }) {
  const cards = view.flashcards;
  const [order, setOrder] = useState(() => cards.map((_, idx) => idx));
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isRating, setIsRating] = useState(false);

  // Review states map: flashcardId -> { reps, dueAt, isDue }
  const [reviewsMap, setReviewsMap] = useState<
    Record<string, { reviewed: boolean; reps: number; dueAt?: string; isDue: boolean }>
  >({});

  // Glossary search query
  const [glossaryQuery, setGlossaryQuery] = useState("");

  useEffect(() => {
    let active = true;
    void getLectureFlashcardReviewsAction(view.lecture.id)
      .then((data) => {
        if (active) setReviewsMap(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [view.lecture.id]);

  if (!cards.length) {
    return (
      <div className="rounded-2xl border border-dashed p-10 text-center">
        <Brain className="mx-auto size-8 text-muted-foreground" />
        <h3 className="mt-3 font-semibold">No flashcards available</h3>
        <p className="text-xs text-muted-foreground mt-1">Flashcards will appear here when generated from the lecture.</p>
      </div>
    );
  }

  const currentCard = cards[order[currentIdx]];
  const currentCardReview = currentCard ? reviewsMap[currentCard.id] : null;

  const handleRate = async (rating: 1 | 2 | 3 | 4) => {
    if (!currentCard || disabled) return;
    setIsRating(true);
    try {
      const res = await recordFlashcardReviewAction({
        flashcardId: currentCard.id,
        rating,
      });

      if (res.ok) {
        setReviewsMap((prev) => ({
          ...prev,
          [currentCard.id]: {
            reviewed: true,
            reps: (prev[currentCard.id]?.reps ?? 0) + 1,
            dueAt: res.nextDueAt,
            isDue: false,
          },
        }));

        toast.success("Card review saved", {
          description: `Scheduled next review for ${new Date(res.nextDueAt).toLocaleDateString()}`,
        });

        // Advance to next card
        setIsFlipped(false);
        setCurrentIdx((prev) => (prev + 1) % order.length);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setIsRating(false);
    }
  };

  const go = (step: number) => {
    setIsFlipped(false);
    setCurrentIdx((curr) => (curr + step + order.length) % order.length);
  };

  const shuffleCards = () => {
    setOrder((prev) => [...prev].sort(() => Math.random() - 0.5));
    setCurrentIdx(0);
    setIsFlipped(false);
  };

  const filteredGlossary = view.glossary.filter(
    (g) =>
      !glossaryQuery ||
      `${g.term} ${g.definition}`.toLowerCase().includes(glossaryQuery.toLowerCase()),
  );

  return (
    <div className="space-y-8">
      {/* Spaced repetition status overview */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">FSRS Spaced Repetition</span>
          <span>·</span>
          <span>
            Card {currentIdx + 1} of {order.length}
          </span>
        </div>
        {currentCardReview?.reviewed && (
          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-0.5 font-medium text-success">
            <CheckCircle2 className="size-3" /> Reviewed {currentCardReview.reps} time
            {currentCardReview.reps === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {/* Flashcard Surface */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsFlipped((f) => !f)}
          aria-label={isFlipped ? "Show question side" : "Show answer side"}
          className={cn(
            "flex min-h-60 w-full flex-col items-center justify-center rounded-3xl border p-8 text-center shadow-md transition-all duration-200 select-none",
            isFlipped
              ? "border-primary/50 bg-accent/25 hover:border-primary"
              : "border-border/80 bg-card hover:border-border",
          )}
        >
          <span className="mb-4 text-xs font-bold tracking-widest text-muted-foreground uppercase">
            {isFlipped ? "Answer" : "Question"}
          </span>
          <p className={cn("max-w-xl text-balance leading-relaxed", isFlipped ? "text-base font-normal text-foreground" : "text-xl font-semibold text-foreground")}>
            {isFlipped ? currentCard.back : currentCard.front}
          </p>
          <span className="mt-6 text-xs text-muted-foreground/80 flex items-center gap-1">
            <Repeat className="size-3" /> Tap or click to flip
          </span>
        </button>
      </div>

      {/* FSRS Rating Buttons (Shown after flipping) */}
      {isFlipped ? (
        <div className="space-y-2">
          <p className="text-center text-xs font-medium text-muted-foreground">
            How well did you know this concept? (FSRS scheduling)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <Button
              variant="outline"
              size="lg"
              disabled={isRating || disabled}
              onClick={() => handleRate(1)}
              className="flex flex-col h-auto py-2.5 rounded-2xl border-destructive/40 hover:bg-destructive/10 text-destructive"
            >
              <span className="font-semibold text-sm">Again</span>
              <span className="text-[11px] opacity-80">&lt; 10 mins</span>
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={isRating || disabled}
              onClick={() => handleRate(2)}
              className="flex flex-col h-auto py-2.5 rounded-2xl border-warning/40 hover:bg-warning/10 text-warning-foreground dark:text-warning"
            >
              <span className="font-semibold text-sm">Hard</span>
              <span className="text-[11px] opacity-80">1 day</span>
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={isRating || disabled}
              onClick={() => handleRate(3)}
              className="flex flex-col h-auto py-2.5 rounded-2xl border-primary/40 hover:bg-primary/10 text-primary"
            >
              <span className="font-semibold text-sm">Good</span>
              <span className="text-[11px] opacity-80">3 days</span>
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={isRating || disabled}
              onClick={() => handleRate(4)}
              className="flex flex-col h-auto py-2.5 rounded-2xl border-success/40 hover:bg-success/10 text-success"
            >
              <span className="font-semibold text-sm">Easy</span>
              <span className="text-[11px] opacity-80">7 days</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={() => go(-1)} className="rounded-xl">
            <ChevronLeft className="size-4 mr-1" /> Previous
          </Button>
          <Button variant="ghost" size="sm" onClick={shuffleCards} className="rounded-xl">
            <Shuffle className="size-3.5 mr-1.5" /> Shuffle
          </Button>
          <Button variant="outline" size="sm" onClick={() => go(1)} className="rounded-xl">
            Next <ChevronRight className="size-4 ml-1" />
          </Button>
        </div>
      )}

      {/* Glossary Section */}
      {view.glossary.length > 0 && (
        <section className="mt-12 rounded-2xl border bg-card shadow-xs">
          <div className="flex items-center justify-between gap-3 border-b border-border/80 px-5 py-3.5">
            <h3 className="font-semibold text-foreground text-sm">Key Terminology Glossary</h3>
            <div className="relative w-48">
              <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={glossaryQuery}
                onChange={(e) => setGlossaryQuery(e.target.value)}
                placeholder="Filter terms…"
                className="h-8 pl-8 text-xs rounded-lg"
              />
            </div>
          </div>
          <dl className="divide-y divide-border/60">
            {filteredGlossary.map((t) => (
              <div key={t.id} className="px-5 py-3 text-sm">
                <dt className="font-semibold text-foreground">{t.term}</dt>
                <dd className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{t.definition}</dd>
              </div>
            ))}
            {filteredGlossary.length === 0 && (
              <p className="px-5 py-6 text-center text-xs text-muted-foreground">No matching terms.</p>
            )}
          </dl>
        </section>
      )}
    </div>
  );
}

/* ========================================================================= */
/* 3. QUIZ TAB                                                               */
/* ========================================================================= */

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

function QuizTab({
  quiz,
  call,
  disabled,
}: {
  quiz: NonNullable<View["quiz"]>;
  call: <T>(p: string, i?: { method?: string; json?: unknown }) => Promise<T>;
  disabled: boolean;
}) {
  const [data, setData] = useState<QuizData | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState(quiz.attempts);
  const [loading, setLoading] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const submitting = useRef(false);

  const best = history.reduce<number | null>(
    (m, a) => (a.score != null && (m == null || a.score > m) ? a.score : m),
    null,
  );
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
      const r = await call<Result>("/quiz/submit", {
        method: "POST",
        json: { answers: Object.values(answers) },
      });
      setResult(r);
      setHistory((h) => [
        ...h,
        {
          no: r.attemptNo,
          score: r.score,
          maxScore: r.maxScore,
          submittedAt: new Date().toISOString(),
        },
      ]);
      setDeadline(null);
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
  const answered = data
    ? data.questions.filter((q) => answers[q.id]?.optionId || answers[q.id]?.optionIds?.length || answers[q.id]?.text?.trim()).length
    : 0;
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3 border-b border-border/80 pb-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Practice Quiz</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {quiz.questionCount} questions · {quiz.attemptsAllowed} attempt
            {quiz.attemptsAllowed === 1 ? "" : "s"}
            {quiz.required ? " · Required" : ""}
          </p>
        </div>
        {best != null && (
          <p className="text-xs text-muted-foreground">
            Personal Best: <strong className="text-foreground">{best}/{history[0]?.maxScore ?? quiz.questionCount}</strong>
          </p>
        )}
      </div>

      {!data && !result && (
        <div className="rounded-2xl border bg-card p-8 text-center shadow-xs">
          <GraduationCap className="mx-auto size-10 text-primary" />
          <h3 className="mt-3 font-semibold text-base">Check Your Understanding</h3>
          <p className="mt-1 text-xs text-muted-foreground max-w-sm mx-auto">
            {history.length
              ? `You've completed this quiz ${history.length} time${history.length === 1 ? "" : "s"}.`
              : "Questions test key lecture principles and equations."}
          </p>
          <Button
            className="mt-5 rounded-xl px-6 font-medium"
            size="lg"
            onClick={start}
            disabled={disabled || loading || attemptsLeft <= 0}
          >
            {loading ? <Loader2 className="animate-spin size-4 mr-2" /> : null}
            {attemptsLeft <= 0 ? "No attempts remaining" : history.length ? "Retake quiz" : "Start quiz"}
          </Button>
        </div>
      )}

      {data && !result && (
        <div className="space-y-4">
          {remaining != null && (
            <div
              className={cn(
                "sticky top-14 z-20 flex items-center justify-center gap-2 rounded-xl border bg-card py-2 text-sm font-semibold shadow-xs",
                remaining < 60 && "text-destructive border-destructive/30",
              )}
            >
              <Timer className="size-4" /> {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")} left
            </div>
          )}

          {data.questions.map((q, i) => (
            <div key={q.id} className="rounded-2xl border bg-card p-5 shadow-xs">
              <p className="mb-3 font-medium text-sm leading-snug">
                <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                {q.prompt}
              </p>
              {(q.type === "mcq_single" || q.type === "true_false") && (
                <div className="grid gap-2">
                  {q.options.map((o) => (
                    <label
                      key={o.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-xs transition-colors",
                        answers[q.id]?.optionId === o.id
                          ? "border-primary bg-accent/60 font-medium"
                          : "hover:bg-muted",
                      )}
                    >
                      <input
                        type="radio"
                        name={q.id}
                        className="mt-0.5 size-4 accent-[var(--primary)]"
                        checked={answers[q.id]?.optionId === o.id}
                        onChange={() => set({ questionId: q.id, optionId: o.id })}
                      />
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
                      <label
                        key={o.id}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-xs"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 accent-[var(--primary)]"
                          checked={sel.includes(o.id)}
                          onChange={(e) =>
                            set({
                              questionId: q.id,
                              optionIds: e.target.checked
                                ? [...sel, o.id]
                                : sel.filter((x) => x !== o.id),
                            })
                          }
                        />
                        {o.text}
                      </label>
                    );
                  })}
                </div>
              )}
              {q.type === "fill_blank" && (
                <Input
                  placeholder="Your answer"
                  value={answers[q.id]?.text ?? ""}
                  onChange={(e) => set({ questionId: q.id, text: e.target.value })}
                  className="h-9 text-xs"
                />
              )}
            </div>
          ))}

          <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-xs">
            <p className="text-xs text-muted-foreground">
              {answered} of {data.questions.length} answered
            </p>
            <Button
              size="default"
              onClick={() =>
                answered < data.questions.length &&
                !confirm("Some questions are unanswered. Submit anyway?")
                  ? null
                  : submit()
              }
              disabled={loading}
              className="rounded-xl px-5"
            >
              {loading ? <Loader2 className="animate-spin size-4 mr-1.5" /> : <Send className="size-4 mr-1.5" />}
              Submit quiz
            </Button>
          </div>
        </div>
      )}

      {result && data && (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-6 text-center shadow-xs">
            <p className="text-xs text-muted-foreground">Score</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-foreground">
              {result.score}
              <span className="text-lg text-muted-foreground">/{result.maxScore}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {Math.round((result.score / (result.maxScore || 1)) * 100)}% · attempt {result.attemptNo}
            </p>
            {result.attemptsLeft > 0 && (
              <Button variant="outline" className="mt-4 rounded-xl" onClick={start}>
                <RotateCcw className="size-3.5 mr-1.5" /> Retake ({result.attemptsLeft} attempts left)
              </Button>
            )}
          </div>

          {data.questions.map((q, i) => {
            const r = result.results.find((x) => x.questionId === q.id);
            return (
              <div
                key={q.id}
                className={cn(
                  "rounded-2xl border bg-card p-5 shadow-xs",
                  r?.correct ? "border-success/40" : r?.correct === false ? "border-destructive/30" : "",
                )}
              >
                <div className="flex items-start gap-2">
                  {r?.correct ? (
                    <CheckCircle2 className="mt-0.5 size-4 text-success shrink-0" />
                  ) : r?.correct === false ? (
                    <XCircle className="mt-0.5 size-4 text-destructive shrink-0" />
                  ) : (
                    <Sparkles className="mt-0.5 size-4 text-muted-foreground shrink-0" />
                  )}
                  <p className="font-semibold text-sm leading-snug">
                    {i + 1}. {q.prompt}
                  </p>
                </div>
                {r?.explanation && (
                  <p className="mt-2.5 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground leading-relaxed">
                    {r.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ========================================================================= */
/* 4. ASK AI TAB (Grounded Chat using /api/learn/[lectureId]/ask)             */
/* ========================================================================= */

function AskAiTab({
  view,
  call,
  disabled,
}: {
  view: View;
  call: <T>(p: string, i?: { method?: string; json?: unknown }) => Promise<T>;
  disabled: boolean;
}) {
  const [messages, setMessages] = useState<
    Array<{
      id: string;
      role: "user" | "assistant";
      text: string;
      sources?: string[];
      sentToTeacher?: boolean;
    }>
  >(() =>
    view.questions.flatMap((q) => [
      { id: `u-${q.id}`, role: "user" as const, text: q.question },
      ...(q.answer
        ? [
            {
              id: `a-${q.id}`,
              role: "assistant" as const,
              text: q.answer,
              sentToTeacher: q.sentToTeacher,
            },
          ]
        : []),
    ]),
  );

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const ask = async () => {
    const q = input.trim();
    if (q.length < 3 || busy) return;

    setInput("");
    const userMsgId = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: userMsgId, role: "user", text: q }]);
    setBusy(true);

    try {
      const r = await call<{
        id: string;
        answered: boolean;
        answer: string;
        sources: string[];
      }>("/ask", {
        method: "POST",
        json: { question: q },
      });

      setMessages((prev) => [
        ...prev,
        {
          id: r.id,
          role: "assistant",
          text: r.answer,
          sources: r.sources,
        },
      ]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
      scrollRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const forwardToTeacher = async (questionText: string, messageId: string) => {
    try {
      await call("/ask-teacher", {
        method: "POST",
        json: { question: questionText, questionId: messageId },
      });
      toast.success("Question escalated to your teacher. You'll receive their answer by email.");
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, sentToTeacher: true } : m)),
      );
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Ask AI Study Assistant</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Answers are strictly grounded in your teacher&apos;s speech, smart board notes, and presented slides.
        </p>
      </div>

      {/* Chat Messages Log */}
      <div role="log" aria-live="polite" aria-label="Conversation" className="min-h-72 max-h-[500px] overflow-y-auto space-y-4 rounded-2xl border bg-card/50 p-4 shadow-xs">
        {messages.length === 0 ? (
          <div className="py-16 text-center text-xs text-muted-foreground">
            <Bot className="mx-auto size-8 text-primary/70 mb-2" />
            <p className="font-semibold text-foreground">Have a question about this lecture?</p>
            <p className="mt-1 max-w-xs mx-auto">
              Ask about complex proofs, definitions, code examples, or exam topics.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={cn("flex flex-col gap-1.5", m.role === "user" ? "items-end" : "items-start")}
            >
              <div
                className={cn(
                  "max-w-xl rounded-2xl p-4 text-xs leading-relaxed shadow-xs",
                  m.role === "user"
                    ? "bg-primary text-primary-foreground font-medium rounded-tr-sm"
                    : "bg-card border border-border/80 text-foreground rounded-tl-sm",
                )}
              >
                <p className="whitespace-pre-line">{m.text}</p>
                {m.sources && m.sources.length > 0 && (
                  <p className="mt-2.5 pt-2 border-t border-border/50 text-[10px] text-muted-foreground">
                    Sources: {m.sources.join(" · ")}
                  </p>
                )}
              </div>

              {m.role === "assistant" && !m.sentToTeacher && (
                <button
                  type="button"
                  onClick={() => forwardToTeacher(m.text, m.id)}
                  className="text-[11px] text-primary hover:underline px-1"
                >
                  Still stuck? Forward question to teacher
                </button>
              )}
              {m.sentToTeacher && (
                <span className="text-[10px] text-success px-1 flex items-center gap-1">
                  <CheckCircle2 className="size-3" /> Forwarded to teacher
                </span>
              )}
            </div>
          ))
        )}
        <div ref={scrollRef} />
      </div>

      {/* Input box */}
      <div className="flex gap-2">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={disabled || busy}
          rows={2}
          placeholder="Ask a question about this lecture… (Ctrl+Enter to send)"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void ask();
            }
          }}
          className="resize-none rounded-xl text-xs"
        />
        <Button
          onClick={ask}
          aria-label="Send question"
          disabled={disabled || busy || input.trim().length < 3}
          className="h-auto px-5 rounded-xl font-medium"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </Button>
      </div>
    </div>
  );
}

/* ========================================================================= */
/* 5. BOARD & SLIDES TAB                                                     */
/* ========================================================================= */

function BoardAndSlidesTab({ view, media }: { view: View; media: (id: string) => string }) {
  const boards = view.boardPages.filter((p) => p.snapshotAssetId);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Board Pages & Slides</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          High-resolution smart whiteboard drawings and lecture slide presentations.
        </p>
      </div>

      {/* Decks */}
      {view.decks.map((deck) => (
        <div key={deck.id} className="space-y-3">
          <p className="text-sm font-semibold text-foreground">{deck.title}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {deck.slides.map((s) => (
              <div
                key={s.index}
                className="aspect-video overflow-hidden rounded-2xl border bg-card p-4 text-foreground shadow-xs flex flex-col justify-between"
              >
                <div>
                  <p className="text-[10px] font-mono text-muted-foreground uppercase">
                    Slide {s.index + 1}
                  </p>
                  <p className="mt-1 font-semibold text-sm line-clamp-2">{s.title}</p>
                  <p className="mt-1 line-clamp-4 text-xs whitespace-pre-line text-muted-foreground leading-relaxed">
                    {s.body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Whiteboard Drawings */}
      {boards.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-foreground">Teacher&apos;s Whiteboard</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {boards.map((p, i) => (
              <figure key={p.id} className="overflow-hidden rounded-2xl border bg-white shadow-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={media(p.snapshotAssetId!)}
                  alt={`Board page ${i + 1}`}
                  loading="lazy"
                  className="aspect-video w-full object-contain bg-white"
                />
                <figcaption className="border-t bg-card px-3.5 py-2 text-xs text-muted-foreground font-medium">
                  {p.title ?? `Page ${i + 1}`}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function LectureSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <div className="h-48 bg-primary/70" />
      <div className="mx-auto grid max-w-4xl gap-4 px-5 py-8">
        <Skeleton className="h-10 w-48 rounded-xl" />
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}



/* ========================================================================= */
/* 0. REPLAY TAB (Synchronized Audio + Board Snapshots + Slides + Transcript) */
/* ========================================================================= */

function ReplayTab({
  view,
  media,
  onSeekTopic: _onSeekTopic,
}: {
  view: View;
  media: (assetId: string) => string;
  onSeekTopic?: (ms: number) => void;
}) {
  const durationMs = view.lecture.durationMs || (view.transcript?.length ? Math.max(...view.transcript.map((s) => s.endMs)) : 60_000);
  const [currentMs, setCurrentMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [activeMedia, setActiveMedia] = useState<"board" | "slides">("board");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeSegRef = useRef<HTMLDivElement | null>(null);

  // Synchronized active segment
  const activeSegment = view.transcript?.find(
    (s) => currentMs >= s.startMs && currentMs <= s.endMs,
  ) ?? view.transcript?.[0] ?? null;

  // Auto-scroll transcript to active segment
  useEffect(() => {
    activeSegRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeSegment?.id]);

  // Audio time update sync
  const onTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentMs(Math.round(audioRef.current.currentTime * 1000));
    }
  };

  // Timer loop fallback when audio element doesn't have an audio file
  useEffect(() => {
    if (!isPlaying) return;
    if (audioRef.current && !audioRef.current.paused) return; // audio element handles it
    const start = Date.now();
    const initialMs = currentMs;
    const interval = setInterval(() => {
      const elapsed = (Date.now() - start) * playbackRate;
      const nextMs = initialMs + elapsed;
      if (nextMs >= durationMs) {
        setCurrentMs(durationMs);
        setIsPlaying(false);
      } else {
        setCurrentMs(nextMs);
      }
    }, 100);
    return () => clearInterval(interval);
  }, [isPlaying, currentMs, durationMs, playbackRate]);

  const togglePlay = () => {
    if (audioRef.current && audioRef.current.src) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(true));
      }
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const seek = (ms: number) => {
    const clamped = Math.max(0, Math.min(durationMs, ms));
    setCurrentMs(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped / 1000;
    }
  };

  // Active snapshot for current timestamp
  const activeSnapshot = view.boardPages?.find((p) => p.snapshotAssetId) ?? null;
  const activeSlide = view.decks?.[0]?.slides?.[0] ?? null;

  const formatTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-6">
      {/* Hidden audio element pointing to lecture recording */}
      <audio
        ref={audioRef}
        src={`/api/lectures/${view.lecture.id}/recording`}
        onTimeUpdate={onTimeUpdate}
        onEnded={() => setIsPlaying(false)}
        onError={() => {/* fallback timer used */}}
      />

      {/* Main synchronized display: Media on Left / Transcript on Right */}
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Media Player Card */}
        <div className="flex flex-col rounded-2xl border bg-card overflow-hidden shadow-xs">
          <div className="flex items-center justify-between border-b px-4 py-2.5 bg-muted/30">
            <div className="flex gap-1.5 rounded-lg bg-muted p-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveMedia("board")}
                className={cn(
                  "px-3 py-1 rounded-md font-medium transition-colors",
                  activeMedia === "board" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Whiteboard
              </button>
              <button
                type="button"
                onClick={() => setActiveMedia("slides")}
                className={cn(
                  "px-3 py-1 rounded-md font-medium transition-colors",
                  activeMedia === "slides" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Slides
              </button>
            </div>
            <span className="text-xs font-mono text-muted-foreground tabular-nums">
              {formatTime(currentMs)} / {formatTime(durationMs)}
            </span>
          </div>

          {/* Visual content container */}
          <div className="flex-1 min-h-[320px] max-h-[460px] flex items-center justify-center bg-muted/10 p-4">
            {activeMedia === "board" ? (
              activeSnapshot?.snapshotAssetId ? (
                <img
                  src={media(activeSnapshot.snapshotAssetId)}
                  alt="Board snapshot"
                  className="max-h-[400px] w-full object-contain rounded-lg border bg-white shadow-xs"
                />
              ) : (
                <div className="text-center p-8 text-muted-foreground">
                  <Layers className="size-10 mx-auto opacity-50 mb-2" />
                  <p className="text-sm font-medium">Smartboard Notes & Diagrams</p>
                  <p className="text-xs">Drawings and equations from class are synchronized here.</p>
                </div>
              )
            ) : activeSlide ? (
              <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-xs">
                <h3 className="font-semibold text-base text-foreground mb-3">{activeSlide.title ?? "Slide"}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap">{activeSlide.body}</p>
              </div>
            ) : (
              <div className="text-center p-8 text-muted-foreground">
                <Presentation className="size-10 mx-auto opacity-50 mb-2" />
                <p className="text-sm font-medium">Slide Deck</p>
                <p className="text-xs">Slides presented during class appear in sync with the audio.</p>
              </div>
            )}
          </div>

          {/* Replay Audio Controller */}
          <div className="border-t bg-card p-4 space-y-3">
            {/* Scrubber slider */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono tabular-nums text-muted-foreground w-10 text-right">{formatTime(currentMs)}</span>
              <input
                type="range"
                min={0}
                max={durationMs}
                value={currentMs}
                onChange={(e) => seek(Number(e.target.value))}
                className="flex-1 h-1.5 accent-primary cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums text-muted-foreground w-10">{formatTime(durationMs)}</span>
            </div>

            {/* Playback Controls */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => seek(currentMs - 10_000)}>
                  -10s
                </Button>
                <Button size="sm" className="h-9 px-4 rounded-full" onClick={togglePlay}>
                  {isPlaying ? <Pause className="size-4 mr-1.5" /> : <Play className="size-4 mr-1.5" />}
                  {isPlaying ? "Pause" : "Play"}
                </Button>
                <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => seek(currentMs + 10_000)}>
                  +10s
                </Button>
              </div>

              {/* Playback Speed selector */}
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Speed:</span>
                <select
                  value={playbackRate}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    setPlaybackRate(r);
                    if (audioRef.current) audioRef.current.playbackRate = r;
                  }}
                  className="rounded-md border bg-transparent px-2 py-1 text-xs"
                >
                  <option value={0.75}>0.75x</option>
                  <option value={1.0}>1.0x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                  <option value={2.0}>2.0x</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Live Synchronized Transcript */}
        <div className="flex flex-col rounded-2xl border bg-card overflow-hidden shadow-xs max-h-[560px]">
          <div className="border-b px-4 py-3 bg-muted/30">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <Waves className="size-4 text-primary" /> Synced Transcript
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">Click any timestamp or line to jump replay there.</p>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2 divide-y divide-border/20">
            {view.transcript && view.transcript.length > 0 ? (
              view.transcript.map((s) => {
                const isActive = activeSegment?.id === s.id;
                return (
                  <div
                    key={s.id}
                    ref={isActive ? activeSegRef : null}
                    onClick={() => seek(s.startMs)}
                    className={cn(
                      "cursor-pointer rounded-xl p-2.5 text-xs leading-relaxed transition-all",
                      isActive
                        ? "bg-primary/10 border-l-4 border-primary font-medium text-foreground shadow-xs"
                        : "hover:bg-muted/60 text-muted-foreground",
                    )}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-[10px] text-primary/80 font-semibold bg-primary/8 rounded px-1.5 py-0.5">
                        {formatTime(s.startMs)}
                      </span>
                    </div>
                    <p className="text-foreground">{s.text}</p>
                  </div>
                );
              })
            ) : (
              <p className="text-center p-8 text-xs text-muted-foreground">No transcript segments recorded.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

