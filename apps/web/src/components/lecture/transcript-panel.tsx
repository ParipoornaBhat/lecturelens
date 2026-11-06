"use client";

import { cn } from "cn";
import {
  ArrowDownToLine,
  Bookmark,
  BookOpenText,
  Check,
  History,
  Lightbulb,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Pause,
  Pencil,
  RotateCcw,
  Search,
  Star,
  GraduationCap,
  TriangleAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, newId } from "@/lib/client/api";
import { formatClock } from "@/lib/format";

type Annotation = { id: string; kind: string; label: string | null; comment: string | null };
export type Segment = {
  id: string;
  startMs: number;
  endMs: number;
  rawText: string;
  correctedText: string | null;
  status: "pending" | "processed" | "corrected";
  source: "provider" | "browser_fallback" | "manual";
  provider: string | null;
  speakerLabel: string | null;
  confidence: number | null;
  updatedAt: string;
  annotations: Annotation[];
};
type Chunk = { id: string; seq: number; startMs: number; endMs: number; status: string; error: string | null };
type TranscriptResponse = { segments: Segment[]; chunks: Chunk[]; provider: { name: string; isMock: boolean }; cursor: string };

const TAGS = [
  { kind: "important", label: "Important", icon: Star, className: "bg-warning/20 text-warning-foreground dark:text-warning" },
  { kind: "definition", label: "Definition", icon: BookOpenText, className: "bg-accent text-accent-foreground" },
  { kind: "example", label: "Example", icon: Lightbulb, className: "bg-info/12 text-info" },
  { kind: "exam", label: "Exam-relevant", icon: GraduationCap, className: "bg-recording/10 text-recording" },
] as const;

export function TranscriptPanel({
  lectureId,
  live,
  canEdit,
  canCapture,
  interim,
  onSeek,
  clock,
  className,
}: {
  lectureId: string;
  live: boolean;
  canEdit: boolean;
  canCapture: boolean;
  interim?: string;
  onSeek?: (ms: number) => void;
  clock: () => number;
  className?: string;
}) {
  const [segments, setSegments] = useState<Map<string, Segment>>(new Map());
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [provider, setProvider] = useState<{ name: string; isMock: boolean } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [history, setHistory] = useState<Segment | null>(null);
  const cursor = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const transcribing = chunks.some((c) => c.status === "received" || c.status === "transcribing");

  const load = useCallback(async () => {
    try {
      const qs = cursor.current ? `?since=${encodeURIComponent(cursor.current)}` : "";
      const res = await api<TranscriptResponse>(`/api/lectures/${lectureId}/transcript${qs}`);
      setSegments((m) => {
        if (!res.segments.length && cursor.current) return m;
        const next = new Map(cursor.current ? m : []);
        for (const s of res.segments) next.set(s.id, s);
        return next;
      });
      setChunks(res.chunks);
      setProvider(res.provider);
      cursor.current = res.cursor;
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [lectureId]);

  useEffect(() => {
    void load();
    const t = setInterval(load, live || transcribing ? 3000 : 15000);
    return () => clearInterval(t);
  }, [load, live, transcribing]);

  const list = useMemo(() => [...segments.values()].sort((a, b) => a.startMs - b.startMs), [segments]);
  const q = query.trim().toLowerCase();
  const filtered = q ? list.filter((s) => (s.correctedText ?? s.rawText).toLowerCase().includes(q)) : list;
  const pendingChunks = chunks.filter((c) => c.status === "received" || c.status === "transcribing");
  const failedChunks = chunks.filter((c) => c.status === "failed");
  // Audio captured while speech-to-text was in mock mode (or that failed) can be run again now.
  const canRetranscribe =
    !live && canCapture && !!provider && !provider.isMock && chunks.length > 0 && !transcribing && (list.some((s) => s.provider === "mock") || !list.some((s) => s.source === "provider"));
  const [retranscribing, setRetranscribing] = useState(false);
  const retranscribe = async () => {
    setRetranscribing(true);
    try {
      const r = await api<{ chunks: number }>(`/api/lectures/${lectureId}/transcript/retranscribe`, { method: "POST" });
      toast.success(r.chunks ? `Transcribing ${r.chunks} audio chunk${r.chunks === 1 ? "" : "s"}…` : "Nothing to re-transcribe.");
      cursor.current = null; // full reload so removed placeholder lines disappear
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRetranscribing(false);
    }
  };

  useEffect(() => {
    if (follow && !q && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [list.length, pendingChunks.length, interim, follow, q]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (!atBottom && follow) setFollow(false);
  };

  const patchLocal = (id: string, patch: Partial<Segment>) =>
    setSegments((m) => {
      const s = m.get(id);
      if (!s) return m;
      const next = new Map(m);
      next.set(id, { ...s, ...patch });
      return next;
    });

  const saveCorrection = async (seg: Segment, text: string) => {
    try {
      const r = await api<{ correctedText: string | null; status: Segment["status"] }>(`/api/lectures/${lectureId}/transcript/${seg.id}`, { method: "PATCH", json: { action: "correct", text } });
      patchLocal(seg.id, r);
      setEditing(null);
      toast.success("Correction saved — the original transcript is kept.");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const revert = async (seg: Segment) => {
    try {
      const r = await api<{ correctedText: string | null; status: Segment["status"] }>(`/api/lectures/${lectureId}/transcript/${seg.id}`, { method: "PATCH", json: { action: "revert" } });
      patchLocal(seg.id, r);
      toast.success("Reverted to the original transcript.");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const tag = async (seg: Segment, kind: string, comment?: string) => {
    const existing = seg.annotations.find((a) => a.kind === kind && kind !== "comment");
    try {
      if (existing) {
        await api(`/api/lectures/${lectureId}/transcript/${seg.id}/annotations?annotationId=${existing.id}`, { method: "DELETE" });
        patchLocal(seg.id, { annotations: seg.annotations.filter((a) => a.id !== existing.id) });
      } else {
        const a = await api<Annotation>(`/api/lectures/${lectureId}/transcript/${seg.id}/annotations`, { method: "POST", json: { kind, comment } });
        patchLocal(seg.id, { annotations: [...seg.annotations, a] });
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const bookmark = async (seg: Segment) => {
    try {
      await api(`/api/lectures/${lectureId}/bookmarks`, {
        method: "POST",
        json: { clientId: newId(), atMs: seg.startMs, label: (seg.correctedText ?? seg.rawText).slice(0, 80), kind: "important" },
      });
      toast.success(`Bookmarked ${formatClock(seg.startMs)}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const retryChunk = async (c: Chunk) => {
    try {
      await api(`/api/lectures/${lectureId}/audio/${c.id}/retry`, { method: "POST" });
      toast.success("Transcription queued again.");
      void load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className={cn("flex h-full min-h-0 flex-col bg-card", className)}>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search transcript" className="h-8 pl-8 text-sm" aria-label="Search transcript" />
          {query && (
            <button className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground" onClick={() => setQuery("")} aria-label="Clear search">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <Button variant={follow ? "secondary" : "outline"} size="sm" onClick={() => setFollow((f) => !f)} aria-pressed={follow} title={follow ? "Pause auto-scroll to review" : "Resume auto-scroll"}>
          {follow ? <Pause /> : <ArrowDownToLine />}
          {follow ? "Following" : "Paused"}
        </Button>
      </div>

      {provider?.isMock && (
        <div className="flex items-start gap-2 border-b bg-warning/12 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>Mock speech-to-text is active (development). Audio is captured and stored, but the transcript is placeholder text. Use the browser fallback or configure a provider for real text.</span>
        </div>
      )}
      {canRetranscribe && (
        <div className="flex items-center justify-between gap-3 border-b bg-info/8 px-3 py-2 text-xs">
          <span className="text-muted-foreground">This lecture&apos;s audio hasn&apos;t been transcribed with {provider?.name === "local-whisper" ? "Whisper" : "speech-to-text"} yet.</span>
          <Button size="xs" onClick={retranscribe} disabled={retranscribing}>
            {retranscribing ? <Loader2 className="animate-spin" /> : <RotateCcw />} Transcribe audio
          </Button>
        </div>
      )}

      <div ref={scroller} onScroll={onScroll} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-live={follow ? "polite" : "off"}>
        {!loaded ? (
          <div className="space-y-3 p-2">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : list.length === 0 && pendingChunks.length === 0 && !interim ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-sm text-muted-foreground">
            <BookOpenText className="mb-3 size-6" />
            {live ? "Listening… transcript segments will appear here with timestamps." : canCapture ? "Start the lecture to capture audio and build the transcript." : "No transcript for this lecture."}
          </div>
        ) : (
          <>
            {q && <p className="px-2 pb-2 text-xs text-muted-foreground">{filtered.length} match{filtered.length === 1 ? "" : "es"}</p>}
            <ol className="space-y-0.5">
              {filtered.map((s) => (
                <SegmentRow
                  key={s.id}
                  seg={s}
                  query={q}
                  editing={editing === s.id}
                  canEdit={canEdit}
                  onEdit={() => setEditing(s.id)}
                  onCancel={() => setEditing(null)}
                  onSave={(t) => saveCorrection(s, t)}
                  onRevert={() => revert(s)}
                  onTag={(k, c) => tag(s, k, c)}
                  onBookmark={() => bookmark(s)}
                  onHistory={() => setHistory(s)}
                  onSeek={onSeek}
                />
              ))}
            </ol>
            {!q &&
              pendingChunks.map((c) => (
                <div key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> Transcribing {formatClock(c.startMs)}–{formatClock(c.endMs)}…
                </div>
              ))}
            {!q && interim && (
              <div className="rounded-lg px-2 py-2 text-sm text-muted-foreground italic">
                <span className="mr-2 font-mono text-xs not-italic">{formatClock(clock())}</span>
                {interim}
              </div>
            )}
          </>
        )}
      </div>

      {(failedChunks.length > 0 || error) && (
        <div className="border-t bg-destructive/6 px-3 py-2 text-xs">
          {error && <p className="text-destructive">Couldn&apos;t refresh transcript: {error}</p>}
          {failedChunks.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2 py-0.5 text-destructive">
              <span>
                Transcription failed for {formatClock(c.startMs)}–{formatClock(c.endMs)}
                {c.error ? ` · ${c.error.slice(0, 60)}` : ""}
              </span>
              {canCapture && (
                <Button size="xs" variant="outline" onClick={() => retryChunk(c)}>
                  <RotateCcw /> Retry
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <RevisionDialog lectureId={lectureId} seg={history} onClose={() => setHistory(null)} />
    </div>
  );
}

function highlight(text: string, q: string) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-warning/40 px-0.5 text-foreground">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

function SegmentRow({
  seg,
  query,
  editing,
  canEdit,
  onEdit,
  onCancel,
  onSave,
  onRevert,
  onTag,
  onBookmark,
  onHistory,
  onSeek,
}: {
  seg: Segment;
  query: string;
  editing: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (t: string) => void;
  onRevert: () => void;
  onTag: (kind: string, comment?: string) => void;
  onBookmark: () => void;
  onHistory: () => void;
  onSeek?: (ms: number) => void;
}) {
  const [draft, setDraft] = useState(seg.correctedText ?? seg.rawText);
  const [commenting, setCommenting] = useState(false);
  const [comment, setComment] = useState("");
  const text = seg.correctedText ?? seg.rawText;
  const tags = seg.annotations.filter((a) => a.kind !== "comment");
  const comments = seg.annotations.filter((a) => a.kind === "comment");

  return (
    <li className="cv-auto group rounded-lg px-2 py-1.5 hover:bg-muted/60">
      <div className="mb-0.5 flex items-center gap-1.5">
        <button
          onClick={() => onSeek?.(seg.startMs)}
          className="rounded font-mono text-xs text-muted-foreground tabular-nums hover:text-primary hover:underline"
          title="See the board at this moment"
        >
          {formatClock(seg.startMs)}
        </button>
        {seg.speakerLabel && <span className="text-xs font-medium">{seg.speakerLabel}</span>}
        {seg.status === "corrected" && <span className="rounded bg-success/12 px-1.5 text-[10px] font-medium text-success uppercase">Corrected</span>}
        {seg.status === "pending" && <span className="rounded bg-muted px-1.5 text-[10px] font-medium text-muted-foreground uppercase">Pending</span>}
        {seg.source === "browser_fallback" && <span className="rounded bg-info/12 px-1.5 text-[10px] font-medium text-info uppercase" title="Recognised by the browser's speech API">Browser fallback</span>}
        {seg.provider === "mock" && <span className="rounded bg-warning/20 px-1.5 text-[10px] font-medium text-warning-foreground uppercase dark:text-warning">Mock</span>}
        {seg.provider === "sample-data" && <span className="rounded bg-muted px-1.5 text-[10px] font-medium text-muted-foreground uppercase">Sample</span>}
        {seg.confidence != null && seg.confidence < 0.55 && <span className="rounded bg-warning/20 px-1.5 text-[10px] text-warning-foreground dark:text-warning" title="Low recognition confidence – please verify">Low confidence</span>}
        {tags.map((a) => {
          const t = TAGS.find((x) => x.kind === a.kind);
          return t ? <span key={a.id} className={cn("rounded px-1.5 text-[10px] font-medium uppercase", t.className)}>{t.label}</span> : null;
        })}
        {canEdit && !editing && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<button className="ml-auto rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-background focus-visible:opacity-100 data-[popup-open]:opacity-100" aria-label="Segment actions" />}>
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => { setDraft(text); onEdit(); }}><Pencil /> Correct text</DropdownMenuItem>
              {seg.correctedText && <DropdownMenuItem onClick={onRevert}><RotateCcw /> Revert to original</DropdownMenuItem>}
              <DropdownMenuItem onClick={onHistory}><History /> Original & history</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Mark as</DropdownMenuLabel>
                {TAGS.map((t) => {
                  const on = seg.annotations.some((a) => a.kind === t.kind);
                  return (
                    <DropdownMenuItem key={t.kind} onClick={() => onTag(t.kind)}>
                      <t.icon /> {t.label}
                      {on && <Check className="ml-auto" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setCommenting(true)}><MessageSquare /> Add comment</DropdownMenuItem>
              <DropdownMenuItem onClick={onBookmark}><Bookmark /> Bookmark this moment</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing ? (
        <div className="grid gap-2">
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} autoFocus className="text-sm" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onSave(draft.trim()); if (e.key === "Escape") onCancel(); }} />
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button size="xs" onClick={() => onSave(draft.trim())} disabled={!draft.trim()}>Save correction</Button>
          </div>
        </div>
      ) : (
        <p className={cn("text-sm leading-relaxed", seg.provider === "mock" && "text-muted-foreground")}>{highlight(text, query)}</p>
      )}
      {comments.map((c) => (
        <p key={c.id} className="mt-1 flex items-start gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
          <MessageSquare className="mt-0.5 size-3 shrink-0" /> {c.comment}
        </p>
      ))}
      {commenting && (
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (comment.trim()) onTag("comment", comment.trim());
            setComment("");
            setCommenting(false);
          }}
        >
          <Input value={comment} onChange={(e) => setComment(e.target.value)} autoFocus placeholder="Comment for review…" className="h-7 text-xs" />
          <Button size="xs" type="submit">Add</Button>
          <Button size="xs" variant="ghost" type="button" onClick={() => setCommenting(false)}>Cancel</Button>
        </form>
      )}
    </li>
  );
}

function RevisionDialog({ lectureId, seg, onClose }: { lectureId: string; seg: Segment | null; onClose: () => void }) {
  const [revs, setRevs] = useState<{ id: string; previousText: string; newText: string; createdAt: string }[] | null>(null);
  useEffect(() => {
    if (!seg) return;
    setRevs(null);
    api<typeof revs>(`/api/lectures/${lectureId}/transcript/${seg.id}`).then(setRevs).catch(() => setRevs([]));
  }, [lectureId, seg]);
  return (
    <Dialog open={!!seg} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Segment at {seg ? formatClock(seg.startMs) : ""}</DialogTitle>
          <DialogDescription>The original transcript is never modified; corrections are stored separately.</DialogDescription>
        </DialogHeader>
        {seg && (
          <div className="grid gap-4 text-sm">
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Original ({seg.provider ?? seg.source})</p>
              <p className="rounded-lg border bg-surface p-3">{seg.rawText}</p>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Edits</p>
              {!revs ? (
                <p className="text-muted-foreground">Loading…</p>
              ) : revs.length === 0 ? (
                <p className="text-muted-foreground">No corrections yet.</p>
              ) : (
                <ol className="grid gap-2">
                  {revs.map((r) => (
                    <li key={r.id} className="rounded-lg border p-2">
                      <p className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</p>
                      <p className="mt-1">{r.newText}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
