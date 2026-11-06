"use client";

import { cn } from "cn";
import { ChevronLeft, ChevronRight, FileUp, Loader2, PenLine, Presentation, StickyNote, Trash2, TriangleAlert } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, newId } from "@/lib/client/api";

export type Slide = { id: string; index: number; title: string | null; bodyText: string; speakerNotes: string | null };
export type Deck = { id: string; title: string; kind: "pptx" | "pdf"; status: "processing" | "ready" | "failed"; error: string | null; slideCount: number; fileAssetId: string | null; slides: Slide[] };

type PdfDoc = { numPages: number; getPage: (n: number) => Promise<{ getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: unknown) => { promise: Promise<void> } }> };

const pdfCache = new Map<string, Promise<PdfDoc>>();

async function loadPdf(assetId: string): Promise<PdfDoc> {
  let p = pdfCache.get(assetId);
  if (!p) {
    p = (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const res = await fetch(`/api/media/${assetId}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Couldn't load the PDF");
      const data = new Uint8Array(await res.arrayBuffer());
      return (await pdfjs.getDocument({ data }).promise) as unknown as PdfDoc;
    })();
    pdfCache.set(assetId, p);
  }
  return p;
}

async function renderPdfPage(assetId: string, index: number, canvas: HTMLCanvasElement, targetWidth: number) {
  const pdf = await loadPdf(assetId);
  const page = await pdf.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: targetWidth / base.width });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d")!;
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
}

/** Draw a text-only slide (PPTX) to a canvas so it can be annotated on the board. */
function renderTextSlide(slide: Slide, canvas: HTMLCanvasElement) {
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = "#4338ca";
  ctx.fillRect(0, 0, 1600, 10);
  ctx.fillStyle = "#111827";
  ctx.font = "600 56px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText((slide.title ?? `Slide ${slide.index + 1}`).slice(0, 60), 90, 140);
  ctx.font = "34px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#374151";
  let y = 230;
  for (const raw of slide.bodyText.split("\n").slice(0, 14)) {
    const indent = (raw.match(/^ */)?.[0].length ?? 0) * 18;
    ctx.fillText(`•  ${raw.trim()}`.slice(0, 80), 100 + indent, y);
    y += 50;
  }
}

export function SlidesPanel({
  lectureId,
  canCapture,
  recordChanges,
  clock,
  onAnnotate,
  className,
}: {
  lectureId: string;
  canCapture: boolean;
  recordChanges: boolean;
  clock: () => number;
  onAnnotate: (image: Blob, slide: Slide, deck: Deck) => Promise<void>;
  className?: string;
}) {
  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api<Deck[]>(`/api/lectures/${lectureId}/slides`).catch(() => null);
    if (d) {
      setDecks(d);
      setDeckId((cur) => (cur && d.some((x) => x.id === cur) ? cur : d.find((x) => x.status === "ready")?.id ?? d[0]?.id ?? null));
    }
  }, [lectureId]);

  useEffect(() => {
    void load();
  }, [load]);

  const deck = decks?.find((d) => d.id === deckId) ?? null;
  const processing = decks?.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [processing, load]);

  const slide = deck?.slides[index] ?? null;

  // Render the current slide
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !deck || !slide) return;
    setRenderError(null);
    if (deck.kind === "pdf" && deck.fileAssetId) {
      const w = Math.min(1600, (stageRef.current?.clientWidth ?? 800) * (window.devicePixelRatio || 1));
      renderPdfPage(deck.fileAssetId, slide.index, canvas, w).catch((e) => setRenderError((e as Error).message));
    } else {
      renderTextSlide(slide, canvas);
    }
  }, [deck, slide]);

  const go = useCallback(
    (next: number) => {
      if (!deck) return;
      const i = Math.max(0, Math.min(deck.slides.length - 1, next));
      if (i === index) return;
      setIndex(i);
      const s = deck.slides[i];
      if (recordChanges && s) {
        api(`/api/lectures/${lectureId}/slides/change`, { method: "POST", json: { slideId: s.id, atMs: clock(), clientEventId: newId() } }).catch(() => {});
      }
    },
    [clock, deck, index, lectureId, recordChanges],
  );

  // Arrow keys / presenter clickers (PageUp/PageDown) while this panel is visible.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA"].includes(t.tagName) || t.isContentEditable) return;
      if (!stageRef.current?.offsetParent) return;
      if (e.key === "PageDown" || e.key === "ArrowRight") { e.preventDefault(); go(index + 1); }
      if (e.key === "PageUp" || e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  const upload = async (file: File) => {
    if (!/\.(pptx|pdf)$/i.test(file.name)) {
      toast.error("Choose a PowerPoint (.pptx) or PDF file.");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const r = await api<{ id: string }>(`/api/lectures/${lectureId}/slides`, { method: "POST", body: form });
      setDeckId(r.id);
      setIndex(0);
      toast.success("Slides uploaded — extracting slide text and speaker notes…");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const annotate = async () => {
    if (!deck || !slide) return;
    setAnnotating(true);
    try {
      const canvas = document.createElement("canvas");
      if (deck.kind === "pdf" && deck.fileAssetId) await renderPdfPage(deck.fileAssetId, slide.index, canvas, 1600);
      else renderTextSlide(slide, canvas);
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Render failed"))), "image/png"));
      await onAnnotate(blob, slide, deck);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setAnnotating(false);
    }
  };

  return (
    <div className={cn("flex h-full min-h-0 flex-col bg-surface", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
        {decks && decks.length > 1 ? (
          <select value={deckId ?? ""} onChange={(e) => { setDeckId(e.target.value); setIndex(0); }} className="h-8 max-w-56 rounded-lg border bg-transparent px-2 text-sm">
            {decks.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        ) : (
          <p className="truncate text-sm font-medium">{deck?.title ?? "Slides"}</p>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {deck?.status === "ready" && (
            <>
              <Button size="sm" variant={showNotes ? "secondary" : "ghost"} onClick={() => setShowNotes((s) => !s)} aria-pressed={showNotes}>
                <StickyNote /> Notes
              </Button>
              {canCapture && (
                <Button size="sm" variant="outline" onClick={annotate} disabled={annotating}>
                  {annotating ? <Loader2 className="animate-spin" /> : <PenLine />} Annotate on board
                </Button>
              )}
            </>
          )}
          {canCapture && deck && (
            <ConfirmAction
              trigger={<Button size="sm" variant="ghost" aria-label="Remove this deck" title="Remove this deck"><Trash2 /></Button>}
              title={`Remove “${deck.title}”?`}
              description="The slides are removed from this lecture. Slide changes already recorded stay in the timeline."
              confirmLabel="Remove deck"
              onConfirm={async () => {
                await api(`/api/lectures/${lectureId}/slides?deckId=${deck.id}`, { method: "DELETE" });
                setDeckId(null);
                setIndex(0);
                await load();
                return { ok: true, message: "Deck removed" };
              }}
            />
          )}
          {canCapture && (
            <>
              <input ref={fileRef} type="file" accept=".pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <Button size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <FileUp />} {decks?.length ? "Add deck" : "Upload slides"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {decks === null ? (
          <div className="m-4 aspect-video animate-pulse rounded-xl bg-muted" />
        ) : !deck ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Presentation className="size-6" /></span>
            <h3 className="mt-4 font-medium">Present your slides here</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Upload a PowerPoint (.pptx) or PDF. Slide text and speaker notes are extracted, and every slide change is timestamped so notes can combine your slides with what you said.
            </p>
            {canCapture && <Button className="mt-5" onClick={() => fileRef.current?.click()} disabled={uploading}><FileUp /> Upload slides</Button>}
            <p className="mt-3 text-xs text-muted-foreground">Tip: export to PDF to keep slide visuals; .pptx keeps text and speaker notes.</p>
          </div>
        ) : deck.status === "processing" ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="size-6 animate-spin text-primary" /> Extracting slides from “{deck.title}”…
          </div>
        ) : deck.status === "failed" ? (
          <div className="m-4 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/6 p-4 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" /> Couldn&apos;t read this deck: {deck.error ?? "unknown error"}. Try exporting it again as .pptx or PDF.
          </div>
        ) : (
          <div className="grid gap-3 p-3">
            <div ref={stageRef} className="relative overflow-hidden rounded-xl border bg-white shadow-sm">
              <canvas ref={canvasRef} className="block aspect-video h-auto w-full object-contain" />
              {renderError && <p className="absolute inset-x-0 bottom-0 bg-destructive/10 p-2 text-xs text-destructive">{renderError}</p>}
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous slide"><ChevronLeft /> Prev</Button>
              <span className="text-sm text-muted-foreground tabular-nums">Slide {index + 1} / {deck.slides.length}</span>
              <Button variant="outline" size="sm" onClick={() => go(index + 1)} disabled={index >= deck.slides.length - 1} aria-label="Next slide">Next <ChevronRight /></Button>
            </div>
            {deck.kind === "pdf" && slide && (slide.title || slide.bodyText) && (
              <details className="rounded-lg border bg-card p-3 text-sm">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Extracted slide text</summary>
                <p className="mt-2 font-medium">{slide.title}</p>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">{slide.bodyText}</p>
              </details>
            )}
            {showNotes && (
              <div className="rounded-lg border bg-card p-3 text-sm">
                <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Speaker notes</p>
                <p className="whitespace-pre-line">{slide?.speakerNotes ?? <span className="text-muted-foreground">No speaker notes on this slide.</span>}</p>
              </div>
            )}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {deck.slides.map((s, i) => (
                <button key={s.id} onClick={() => go(i)} className={cn("w-28 shrink-0 rounded-lg border bg-card p-2 text-left text-[11px] leading-tight", i === index ? "border-primary ring-2 ring-primary/30" : "hover:border-primary/40")}>
                  <span className="font-mono text-muted-foreground">{i + 1}</span>
                  <span className="mt-1 line-clamp-2 block">{s.title ?? "Untitled"}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
