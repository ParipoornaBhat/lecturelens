"use client";

import { Camera, FileAudio, Loader2, Presentation, UploadCloud } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type Kind = "slides" | "photos" | "recording";

const KINDS: Record<Kind, { title: string; hint: string; accept: string; multiple: boolean; icon: typeof Camera; url: (id: string) => string }> = {
  slides: { title: "Slides", hint: "PPTX or PDF", accept: ".pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation", multiple: false, icon: Presentation, url: (id) => `/api/lectures/${id}/slides` },
  photos: { title: "Board photos", hint: "JPEG / PNG, up to 10", accept: "image/jpeg,image/png", multiple: true, icon: Camera, url: (id) => `/api/lectures/${id}/board/photo` },
  recording: { title: "Recording", hint: "MP3, M4A, WAV, OGG, MP4", accept: "audio/*,video/*,.m4a,.mp3,.wav,.ogg,.webm,.mp4", multiple: false, icon: FileAudio, url: (id) => `/api/lectures/${id}/recording` },
};

/**
 * Add material to a lecture outside the live workspace: a slide deck, photos of a physical board
 * (read by OCR), or a recording made on a phone (transcribed by Whisper).
 */
export function MaterialsUploader({ lectureId, hasGenerated }: { lectureId: string; hasGenerated: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Kind | null>(null);
  const [over, setOver] = useState<Kind | null>(null);
  const inputs = useRef<Partial<Record<Kind, HTMLInputElement | null>>>({});

  async function upload(kind: Kind, files: File[]) {
    if (!files.length) return;
    const cfg = KINDS[kind];
    const form = new FormData();
    for (const f of cfg.multiple ? files.slice(0, 10) : files.slice(0, 1)) form.append("file", f);
    setBusy(kind);
    try {
      const r = await api<{ chunks?: number; durationMs?: number; pages?: unknown[] }>(cfg.url(lectureId), { method: "POST", body: form });
      const msg =
        kind === "recording"
          ? `Recording imported (${Math.round((r.durationMs ?? 0) / 60000)} min). Transcribing in the background…`
          : kind === "photos"
            ? `${r.pages?.length ?? 1} board photo${(r.pages?.length ?? 1) === 1 ? "" : "s"} added. They're read automatically when notes are generated.`
            : "Slides uploaded. Text and speaker notes are being extracted.";
      toast.success(msg, { description: hasGenerated ? "Regenerate the notes to include the new material." : undefined });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-2.5">
      {(Object.keys(KINDS) as Kind[]).map((kind) => {
        const cfg = KINDS[kind];
        const Icon = busy === kind ? Loader2 : cfg.icon;
        return (
          <button
            key={kind}
            type="button"
            disabled={busy !== null}
            onClick={() => inputs.current[kind]?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(kind);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              void upload(kind, Array.from(e.dataTransfer.files));
            }}
            className={cn(
              "group flex items-center gap-3 rounded-xl border border-dashed bg-surface/60 px-3.5 py-3 text-left transition-colors hover:border-primary/60 hover:bg-primary/5 disabled:opacity-60",
              over === kind && "border-primary bg-primary/10",
            )}
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className={cn("size-4", busy === kind && "animate-spin")} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{cfg.title}</span>
              <span className="block text-xs text-muted-foreground">{busy === kind ? "Uploading…" : cfg.hint}</span>
            </span>
            <UploadCloud className="size-4 text-muted-foreground transition-colors group-hover:text-primary" />
            <input
              ref={(el) => {
                inputs.current[kind] = el;
              }}
              type="file"
              hidden
              accept={cfg.accept}
              multiple={cfg.multiple}
              {...(kind === "photos" ? { capture: "environment" as const } : {})}
              onChange={(e) => {
                void upload(kind, Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </button>
        );
      })}
      <p className="text-xs text-muted-foreground">Drop files here or click to choose. Nothing is shared with students until you review and send.</p>
    </div>
  );
}
