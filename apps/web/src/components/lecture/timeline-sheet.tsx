"use client";

import { cn } from "cn";
import { Bookmark, BookOpenText, Flag, GraduationCap, Layers, Lightbulb, Pause, Play, Presentation, Square, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/client/api";
import { formatClock } from "@/lib/format";

type Item = { id: string; atMs: number; kind: string; label: string; detail?: string | null; pageId?: string | null; slideId?: string | null };

const ICON: Record<string, { icon: typeof Play; className: string }> = {
  session_started: { icon: Play, className: "text-success" },
  session_paused: { icon: Pause, className: "text-warning-foreground dark:text-warning" },
  session_resumed: { icon: Play, className: "text-success" },
  session_ended: { icon: Square, className: "text-destructive" },
  page_created: { icon: Layers, className: "text-primary" },
  page_switched: { icon: Layers, className: "text-muted-foreground" },
  page_cleared: { icon: Trash2, className: "text-muted-foreground" },
  slide_changed: { icon: Presentation, className: "text-info" },
  deck_uploaded: { icon: Presentation, className: "text-muted-foreground" },
  bookmark: { icon: Bookmark, className: "text-primary" },
  "annotation:important": { icon: Star, className: "text-warning-foreground dark:text-warning" },
  "annotation:definition": { icon: BookOpenText, className: "text-accent-foreground" },
  "annotation:example": { icon: Lightbulb, className: "text-info" },
  "annotation:exam": { icon: GraduationCap, className: "text-recording" },
};

/** Unified timeline: session events, board pages, slide changes, bookmarks and tagged moments. */
export function TimelineSheet({ lectureId, open, onOpenChange, onSeek, canEdit = true }: { lectureId: string; open: boolean; onOpenChange: (o: boolean) => void; onSeek: (ms: number) => void; canEdit?: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [filter, setFilter] = useState<"all" | "moments" | "board" | "slides">("all");
  useEffect(() => {
    if (!open) return;
    setItems(null);
    api<Item[]>(`/api/lectures/${lectureId}/timeline`).then(setItems).catch(() => setItems([]));
  }, [open, lectureId]);

  const shown = (items ?? []).filter((i) =>
    filter === "all" ? true : filter === "moments" ? i.kind === "bookmark" || i.kind.startsWith("annotation") : filter === "board" ? i.kind.startsWith("page_") : i.kind.includes("slide") || i.kind === "deck_uploaded",
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Lecture timeline</SheetTitle>
          <SheetDescription>Everything on one clock. Select an item to see the board at that moment.</SheetDescription>
        </SheetHeader>
        <div className="flex gap-1 px-4">
          {(["all", "moments", "board", "slides"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn("rounded-full border px-3 py-1 text-xs capitalize", filter === f ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}>{f}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          {items === null ? (
            <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />)}</div>
          ) : shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground"><Flag className="mx-auto mb-2 size-5" />Nothing here yet.</p>
          ) : (
            <ol className="relative ml-3 border-l">
              {shown.map((i) => {
                const meta = ICON[i.kind] ?? { icon: Flag, className: "text-muted-foreground" };
                return (
                  <li key={i.id} className="relative pl-5">
                    <span className={cn("absolute top-3 -left-[9px] flex size-[18px] items-center justify-center rounded-full border bg-card", meta.className)}>
                      <meta.icon className="size-2.5" />
                    </span>
                    <div className="group flex items-start">
                      <button onClick={() => onSeek(i.atMs)} className="w-full rounded-lg px-2 py-2 text-left hover:bg-muted">
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatClock(i.atMs)}</span>
                        <p className="text-sm">{i.label}</p>
                        {i.detail && <p className="text-xs text-muted-foreground">{i.detail}</p>}
                      </button>
                      {canEdit && i.kind === "bookmark" && (
                        <button
                          aria-label="Remove bookmark"
                          className="mt-2 rounded p-1 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                          onClick={async () => {
                            await api(`/api/lectures/${lectureId}/bookmarks?bookmarkId=${i.id}`, { method: "DELETE" }).catch(() => {});
                            setItems((list) => (list ?? []).filter((x) => x.id !== i.id));
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
