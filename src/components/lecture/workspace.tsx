"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudOff,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Presentation,
  RefreshCw,
  ShieldCheck,
  Square,
  SquarePen,
  Wifi,
  Waves,
  History,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, newId } from "@/lib/client/api";
import { browserSpeechAvailable } from "@/lib/client/browser-speech";
import { formatClock } from "@/lib/format";
import { LECTURE_LANGUAGES } from "@/lib/validation/lecture";
import { SlidesPanel } from "./slides-panel";
import { TimelineSheet } from "./timeline-sheet";
import { TranscriptPanel } from "./transcript-panel";
import { useCapture, type LectureState } from "./use-capture";
import type { BoardElement, BoardPage } from "./whiteboard/types";
import { Whiteboard, type BoardHandle, type ReplayState } from "./whiteboard/whiteboard";

export type WorkspaceProps = {
  lecture: { id: string; title: string; topic: string | null; courseCode: string; courseTitle: string; section: string; offeringId: string; language: string };
  maxPages: number;
  initialState: LectureState;
  board: { pages: BoardPage[]; elements: BoardElement[]; activePageId: string | null };
  canCapture: boolean;
  canReview: boolean;
  sttProvider: { name: string; isMock: boolean };
};

export function LectureWorkspace({ lecture, initialState, board, canCapture, canReview, sttProvider, maxPages }: WorkspaceProps) {
  const router = useRouter();
  const cap = useCapture(lecture.id, initialState, { canCapture, language: lecture.language });
  const { state } = cap;
  const boardRef = useRef<BoardHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"board" | "slides">("board");
  const [showTranscript, setShowTranscript] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [replay, setReplay] = useState<ReplayState>(null);
  const [title, setTitle] = useState(lecture.title);
  const [ending, setEnding] = useState(false);

  const live = state.status === "live";
  const paused = state.status === "paused";
  const capturing = live || paused;
  const editable = canCapture && ["draft", "live", "paused"].includes(state.status);

  /* ------------------------------ elapsed timer ------------------------------ */
  const [elapsed, setElapsed] = useState(cap.clock());
  const [level, setLevel] = useState(0);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 120) {
        setElapsed(cap.clock());
        setLevel(cap.level());
        last = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [cap]);

  /* ---------------------------------- full screen ---------------------------------- */
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => toast.error("Full screen isn't available here."));
  };

  /* ---------------------------------- metadata ---------------------------------- */
  const saveTitle = async () => {
    const t = title.trim();
    if (t.length < 3 || t === lecture.title) {
      setTitle(lecture.title);
      return;
    }
    try {
      await api(`/api/lectures/${lecture.id}/meta`, { method: "PATCH", json: { title: t } });
      lecture.title = t;
      toast.success("Title saved");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  /* --------------------------------- actions --------------------------------- */

  const markMoment = useCallback(async () => {
    try {
      await api(`/api/lectures/${lecture.id}/bookmarks`, {
        method: "POST",
        json: { clientId: newId(), atMs: cap.clock(), label: `Important moment at ${formatClock(cap.clock())}`, kind: "important" },
      });
      toast.success(`Marked ${formatClock(cap.clock())} as important`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [cap, lecture.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      if (e.key.toLowerCase() === "m" && e.shiftKey && capturing) { e.preventDefault(); void markMoment(); }
      if (e.key.toLowerCase() === "f" && e.shiftKey) { e.preventDefault(); toggleFullscreen(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const start = async () => {
    setConsentOpen(false);
    try {
      await cap.transition("start", { consentConfirmed: true });
    } catch {
      /* toast shown */
    }
  };

  const end = async () => {
    setEnding(true);
    try {
      const pageId = boardRef.current?.activePageId();
      if (pageId) await boardRef.current?.snapshotPage(pageId, "lecture_end");
      await cap.transition("end");
      toast.success("Lecture ended. Uploads are finishing in the background.");
      router.push(`/faculty/lectures/${lecture.id}`);
    } catch {
      setEnding(false);
    } finally {
      setEndOpen(false);
    }
  };

  const seek = useCallback(async (atMs: number) => {
    try {
      const at = await api<{
        atMs: number;
        activePageId: string | null;
        pages: BoardPage[];
        strokes: (Omit<Extract<BoardElement, { kind: "stroke" }>, "kind">)[];
        objects: (Omit<Extract<BoardElement, { kind: "object" }>, "kind">)[];
      }>(`/api/lectures/${lecture.id}/board/at?atMs=${Math.round(atMs)}`);
      setReplay({
        atMs: at.atMs,
        activePageId: at.activePageId,
        pages: at.pages.map((p) => ({ ...p, sourceSlideId: null, createdAtMs: 0 })),
        elements: [
          ...at.strokes.map((s) => ({ ...s, kind: "stroke" as const, deletedAtMs: null })),
          ...at.objects.map((o) => ({ ...o, kind: "object" as const, deletedAtMs: null })),
        ],
      });
      setView("board");
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [lecture.id]);

  const annotateSlide = useCallback(async (image: Blob, slide: { id: string; index: number; title: string | null }) => {
    const form = new FormData();
    form.set("file", image, "slide.png");
    const r = await api<{ assetId: string }>(`/api/lectures/${lecture.id}/board/backgrounds`, { method: "POST", body: form });
    boardRef.current?.addPageWithBackground(r.assetId, { title: `Slide ${slide.index + 1}${slide.title ? ` · ${slide.title}` : ""}`.slice(0, 120), sourceSlideId: slide.id });
    setView("board");
    toast.success("Slide added as a new board page — annotate away.");
  }, [lecture.id]);

  /* -------------------------------- status bits -------------------------------- */

  const chunkList = [...cap.chunks.values()];
  const unsent = chunkList.filter((c) => c.state !== "uploaded").length;
  const uploadErr = chunkList.find((c) => c.state === "error");
  const nearLimit = state.maxSessionMs - elapsed < 10 * 60_000 && capturing;

  return (
    <div ref={rootRef} className="flex h-dvh flex-col bg-background">
      {/* ---------------------------------- Header ---------------------------------- */}
      <header className={cn("flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-3 py-2", live && "border-b-recording/40")}>
        <Link href="/faculty/lectures" className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Back to lectures">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {editable ? (
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={saveTitle}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1 text-[15px] font-semibold outline-none hover:bg-muted focus:bg-muted"
                aria-label="Lecture title"
              />
            ) : (
              <h1 className="truncate px-1 text-[15px] font-semibold">{title}</h1>
            )}
          </div>
          <p className="truncate px-1 text-xs text-muted-foreground">{lecture.courseCode} · {lecture.courseTitle} · Section {lecture.section} · {LECTURE_LANGUAGES[lecture.language as keyof typeof LECTURE_LANGUAGES] ?? lecture.language}</p>
        </div>

        {/* Recording indicator + clock */}
        <div className={cn("flex items-center gap-2 rounded-full px-3 py-1", live ? "bg-recording/10 text-recording" : paused ? "bg-warning/18 text-warning-foreground dark:text-warning" : "bg-muted text-muted-foreground")}>
          {live ? <span className="animate-rec size-2.5 rounded-full bg-recording" /> : paused ? <Pause className="size-3.5" /> : <Clock className="size-3.5" />}
          <span className="text-xs font-semibold tracking-wide uppercase">{live ? "Recording" : paused ? "Paused" : state.status === "draft" ? "Not started" : "Ended"}</span>
          <span className="font-mono text-sm font-semibold tabular-nums" aria-label="Elapsed lecture time">{formatClock(elapsed)}</span>
        </div>

        {/* Mic */}
        {canCapture && state.status !== "ended" && <MicStatus cap={cap} level={level} />}

        {/* Network + sync */}
        <Tooltip>
          <TooltipTrigger render={<span className={cn("flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs", !cap.online ? "bg-destructive/10 text-destructive" : unsent || cap.boardSync.pending ? "text-muted-foreground" : "text-success")} />}>
            {!cap.online ? <CloudOff className="size-3.5" /> : unsent || cap.boardSync.pending ? <RefreshCw className="size-3.5 animate-spin [animation-duration:2.5s]" /> : <Wifi className="size-3.5" />}
            <span className="hidden lg:inline">{!cap.online ? "Offline — saving locally" : unsent ? `Uploading ${unsent} chunk${unsent === 1 ? "" : "s"}` : cap.boardSync.pending ? "Saving board…" : "All changes saved"}</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">
            {cap.online ? "Connected." : "No connection. Audio and board changes are kept in this browser and upload automatically when you're back online."}
            {uploadErr && <><br />Last upload error: {uploadErr.error}</>}
            {cap.boardSync.error && <><br />Board sync: {cap.boardSync.error}</>}
          </TooltipContent>
        </Tooltip>

        {/* Controls */}
        <div className="flex items-center gap-1.5">
          {capturing && (
            <Button variant="outline" size="lg" className="h-9" onClick={markMoment} title="Mark important moment (Shift+M)">
              <Bookmark /> <span className="hidden xl:inline">Mark moment</span>
            </Button>
          )}
          {canCapture && state.status === "draft" && (
            <Button size="lg" className="h-9 bg-recording px-4 text-white hover:bg-recording/90" onClick={() => setConsentOpen(true)} disabled={cap.busy}>
              {cap.busy ? <Loader2 className="animate-spin" /> : <Mic />} Start lecture
            </Button>
          )}
          {canCapture && live && (
            <Button variant="secondary" size="lg" className="h-9" onClick={() => cap.transition("pause")} disabled={cap.busy}>
              <Pause /> Pause
            </Button>
          )}
          {canCapture && paused && (
            <Button size="lg" className="h-9" onClick={() => cap.transition("resume")} disabled={cap.busy}>
              <Play /> Resume
            </Button>
          )}
          {canCapture && capturing && (
            <Button variant="destructive" size="lg" className="h-9" onClick={() => setEndOpen(true)} disabled={cap.busy}>
              <Square /> End
            </Button>
          )}
          {!["draft", "live", "paused"].includes(state.status) && (
            <Link href={`/faculty/lectures/${lecture.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground">
              <CheckCircle2 className="size-4" /> View captured lecture
            </Link>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More options" />}>
              <MoreVertical />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem onClick={() => setTimelineOpen(true)}><History /> Lecture timeline</DropdownMenuItem>
              <DropdownMenuItem onClick={toggleFullscreen}>{fullscreen ? <Minimize2 /> : <Maximize2 />} {fullscreen ? "Exit full screen" : "Full screen"} <span className="ml-auto text-xs text-muted-foreground">Shift F</span></DropdownMenuItem>
              <DropdownMenuItem onClick={() => setShowTranscript((s) => !s)}>{showTranscript ? <PanelLeftClose /> : <PanelLeftOpen />} {showTranscript ? "Hide transcript" : "Show transcript"}</DropdownMenuItem>
              {canCapture && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Transcription</DropdownMenuLabel>
                    <DropdownMenuCheckboxItem
                      checked={cap.fallbackOn}
                      disabled={!browserSpeechAvailable() || !capturing}
                      onCheckedChange={(on) => (on ? cap.startFallback() : cap.stopFallback())}
                    >
                      Browser speech fallback
                    </DropdownMenuCheckboxItem>
                    <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                      {browserSpeechAvailable()
                        ? "Adds near-live text from the browser's own recogniser (labelled “browser fallback”). Your browser vendor may process the audio."
                        : "Not available in this browser (try Chrome or Edge)."}
                      {" "}Main provider: {sttProvider.isMock ? "mock (development)" : sttProvider.name}.
                    </p>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {nearLimit && (
        <div className="bg-warning/20 px-4 py-1.5 text-center text-xs text-warning-foreground dark:text-warning">
          This lecture is approaching the {Math.round(state.maxSessionMs / 60000)}-minute limit. Consider ending and starting a new session.
        </div>
      )}
      {cap.mic === "interrupted" && capturing && canCapture && (
        <div className="flex items-center justify-center gap-3 bg-recording/10 px-4 py-2 text-sm text-recording">
          <MicOff className="size-4" /> Audio capture isn&apos;t running{state.status === "live" ? " — the lecture clock is still going" : ""}.
          {live && <Button size="sm" onClick={() => cap.startMic()}>Reconnect microphone</Button>}
        </div>
      )}
      {(cap.mic === "denied" || cap.mic === "unsupported" || cap.mic === "error") && capturing && (
        <div className="flex items-center justify-center gap-3 bg-destructive/8 px-4 py-2 text-sm text-destructive">
          <MicOff className="size-4" /> {cap.micError}
          {live && cap.mic !== "unsupported" && <Button size="sm" variant="outline" onClick={() => cap.startMic()}>Try again</Button>}
        </div>
      )}

      {/* ---------------------------------- Body ---------------------------------- */}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup orientation="horizontal" id="lecture-workspace">
          {showTranscript && (
            <>
              <ResizablePanel id="transcript" defaultSize="30%" minSize="18%" maxSize="55%">
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b bg-card px-3 py-2">
                    <p className="flex items-center gap-2 text-sm font-medium"><Waves className="size-4 text-primary" /> Live transcript</p>
                    <Button variant="ghost" size="icon-sm" onClick={() => setShowTranscript(false)} aria-label="Hide transcript"><PanelLeftClose /></Button>
                  </div>
                  <TranscriptPanel lectureId={lecture.id} live={capturing} canEdit={canReview} canCapture={canCapture} interim={cap.interim} onSeek={seek} clock={cap.clock} className="min-h-0 flex-1" />
                </div>
              </ResizablePanel>
              <ResizableHandle withHandle />
            </>
          )}
          <ResizablePanel id="main" minSize="40%">
            <div className="flex h-full flex-col">
              <div className="flex items-center gap-2 border-b bg-card px-3 py-1.5">
                {!showTranscript && (
                  <Button variant="ghost" size="icon-sm" onClick={() => setShowTranscript(true)} aria-label="Show transcript"><PanelLeftOpen /></Button>
                )}
                <div role="tablist" className="flex rounded-lg bg-muted p-0.5">
                  {([["board", "Smart board", SquarePen], ["slides", "Slides", Presentation]] as const).map(([k, label, Icon]) => (
                    <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors", view === k ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                      <Icon className="size-4" /> {label}
                    </button>
                  ))}
                </div>
                <span className="ml-auto hidden text-xs text-muted-foreground md:inline">
                  {editable ? "Pen, stylus and touch supported · two fingers to pan/zoom · Space to pan" : "Read-only"}
                </span>
                <Button variant="ghost" size="icon-sm" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Full screen"}>
                  {fullscreen ? <Minimize2 /> : <Maximize2 />}
                </Button>
              </div>
              <div className="relative min-h-0 flex-1">
                <div className={cn("absolute inset-0", view !== "board" && "invisible")}>
                  <Whiteboard
                    ref={boardRef}
                    readOnly={!editable}
                    clock={cap.clock}
                    initialPages={board.pages}
                    initialElements={board.elements}
                    initialActivePageId={board.activePageId}
                    onOps={cap.queueOps}
                    onSnapshot={(page, blob, count, reason) => void cap.uploadSnapshot(page.id, blob, count, reason)}
                    replay={replay}
                    onExitReplay={() => setReplay(null)}
                    maxPages={maxPages}
                  />
                </div>
                <div className={cn("absolute inset-0", view !== "slides" && "invisible")}>
                  <SlidesPanel lectureId={lecture.id} canCapture={editable} recordChanges={capturing} clock={cap.clock} onAnnotate={annotateSlide} />
                </div>
              </div>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* --------------------------------- Dialogs --------------------------------- */}
      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} onConfirm={start} />
      <AlertDialog open={endOpen} onOpenChange={setEndOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End this lecture?</AlertDialogTitle>
            <AlertDialogDescription>
              Recording stops and the board becomes read-only. Any audio still uploading will finish in the background — keep this tab open for a moment if you&apos;re offline.
              {unsent > 0 && <span className="mt-2 block font-medium text-foreground">{unsent} audio chunk{unsent === 1 ? " is" : "s are"} still waiting to upload.</span>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep teaching</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={end} disabled={ending}>
              {ending && <Loader2 className="animate-spin" />} End lecture
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <TimelineSheet lectureId={lecture.id} open={timelineOpen} onOpenChange={setTimelineOpen} onSeek={(ms) => { setTimelineOpen(false); void seek(ms); }} />
    </div>
  );
}

function MicStatus({ cap, level }: { cap: ReturnType<typeof useCapture>; level: number }) {
  const recording = cap.mic === "recording";
  return (
    <Popover>
      <PopoverTrigger render={<button className={cn("flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs", recording ? "border-success/30" : "")} aria-label="Microphone settings" />}>
        {recording ? <Mic className="size-3.5 text-success" /> : <MicOff className="size-3.5 text-muted-foreground" />}
        <span className="flex h-3 items-end gap-0.5" aria-hidden>
          {[0.15, 0.35, 0.55, 0.75].map((th) => (
            <span key={th} className={cn("w-1 rounded-sm transition-colors", recording && level > th ? "bg-success" : "bg-border")} style={{ height: `${(th + 0.25) * 100}%` }} />
          ))}
        </span>
        <ChevronDown className="size-3 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <p className="text-sm font-medium">Microphone</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {recording
            ? "Capturing in 15-second chunks. Each chunk is stored in this browser until the server confirms it."
            : cap.mic === "requesting"
              ? "Waiting for permission…"
              : cap.micError ?? "The microphone is requested only when you start or resume the lecture."}
        </p>
        {cap.devices.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-xs font-medium text-muted-foreground">Input device</p>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="w-full justify-between" />}>
                <span className="truncate">{cap.devices.find((d) => d.deviceId === cap.deviceId)?.label || "System default"}</span>
                <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-72">
                <DropdownMenuRadioGroup value={cap.deviceId ?? ""} onValueChange={(v) => void cap.switchDevice(v as string)}>
                  {cap.devices.map((d, i) => (
                    <DropdownMenuRadioItem key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {!cap.devices.some((d) => d.label) && <p className="mt-1 text-xs text-muted-foreground">Device names appear after microphone permission is granted.</p>}
          </div>
        )}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
          {(["pending", "uploading", "uploaded"] as const).map((s) => (
            <div key={s} className="rounded-lg bg-muted px-2 py-1.5">
              <p className="font-semibold tabular-nums">{[...cap.chunks.values()].filter((c) => c.state === s || (s === "pending" && c.state === "error")).length}</p>
              <p className="text-muted-foreground capitalize">{s}</p>
            </div>
          ))}
        </div>
        {[...cap.chunks.values()].some((c) => c.state === "error") && (
          <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => void cap.retryUploads()}>
            <RefreshCw /> Retry uploads now
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ConsentDialog({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void }) {
  const [checked, setChecked] = useState(false);
  useEffect(() => { if (!open) setChecked(false); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-recording/10 text-recording"><ShieldCheck className="size-5" /></span>
          <DialogTitle>Before you start recording</DialogTitle>
          <DialogDescription>
            Your browser will ask for microphone access. A recording indicator stays visible for the whole session, and you can pause at any time.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-3 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-accent/40">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>I confirm that classroom recording notice and any required consent procedures of my institution have been followed for this session.</span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="bg-recording text-white hover:bg-recording/90" disabled={!checked} onClick={onConfirm}>
            <Mic /> Start recording
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
