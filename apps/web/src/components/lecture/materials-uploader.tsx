"use client";

import { Camera, FileAudio, Loader2, Presentation, UploadCloud } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api, newId } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type Kind = "slides" | "photos" | "recording";

const KINDS: Record<Kind, { title: string; hint: string; accept: string; multiple: boolean; icon: typeof Camera; url: (id: string) => string }> = {
  slides: { title: "Slides", hint: "PPTX or PDF", accept: ".pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation", multiple: false, icon: Presentation, url: (id) => `/api/lectures/${id}/slides` },
  photos: { title: "Board photos", hint: "JPEG / PNG, up to 10", accept: "image/jpeg,image/png", multiple: true, icon: Camera, url: (id) => `/api/lectures/${id}/board/photo` },
  recording: { title: "Recording", hint: "MP3, M4A, WAV, OGG, MP4", accept: "audio/*,video/*,.m4a,.mp3,.wav,.ogg,.webm,.mp4", multiple: false, icon: FileAudio, url: (id) => `/api/lectures/${id}/recording` },
};

/** Must match RECORDING_LIMITS.partBytes on the server (4 MiB keeps every request under the host body limit). */
const RECORDING_PART_BYTES = 4 * 1024 * 1024;

/**
 * Upload any recording the same way, whatever its size: split into pieces, retry each piece, then
 * hand the joined recording to the background worker. The user sees one upload with progress.
 */
async function uploadRecording(lectureId: string, file: File, onProgress: (done: number, total: number) => void) {
  const uploadId = newId();
  const count = Math.max(1, Math.ceil(file.size / RECORDING_PART_BYTES));
  const assetIds: string[] = [];
  for (let index = 0; index < count; index++) {
    const piece = file.slice(index * RECORDING_PART_BYTES, (index + 1) * RECORDING_PART_BYTES);
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const form = new FormData();
        form.append("uploadId", uploadId);
        form.append("index", String(index));
        form.append("count", String(count));
        form.append("totalBytes", String(file.size));
        form.append("file", piece, `part-${index}`);
        const r = await api<{ assetId: string }>(`/api/lectures/${lectureId}/recording/parts`, { method: "POST", body: form });
        assetIds.push(r.assetId);
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((res) => setTimeout(res, 1000 * 2 ** attempt));
      }
    }
    if (lastError) throw lastError;
    onProgress(index + 1, count);
  }
  await api(`/api/lectures/${lectureId}/recording/complete`, {
    method: "POST",
    json: { uploadId, assetIds, totalBytes: file.size, fileName: file.name },
  });
}

/**
 * Add material to a lecture outside the live workspace: a slide deck, photos of a physical board
 * (read by OCR), or a recording made on a phone (transcribed by Whisper).
 */
export function MaterialsUploader({ lectureId, hasGenerated }: { lectureId: string; hasGenerated: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Kind | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [over, setOver] = useState<Kind | null>(null);
  const inputs = useRef<Partial<Record<Kind, HTMLInputElement | null>>>({});

  async function upload(kind: Kind, files: File[]) {
    if (!files.length) return;
    const cfg = KINDS[kind];
    setBusy(kind);
    let photoCount = 1;
    try {
      if (kind === "recording") {
        await uploadRecording(lectureId, files[0], (done, total) => setProgress(`Uploading ${done} of ${total}…`));
      } else {
        const form = new FormData();
        for (const f of cfg.multiple ? files.slice(0, 10) : files.slice(0, 1)) form.append("file", f);
        const r = await api<{ pages?: unknown[] }>(cfg.url(lectureId), { method: "POST", body: form });
        photoCount = r.pages?.length ?? 1;
      }
      const msg =
        kind === "recording"
          ? "Recording received. It's being prepared and transcribed in the background."
          : kind === "photos"
            ? `${photoCount} board photo${photoCount === 1 ? "" : "s"} added. They're read automatically when notes are generated.`
            : "Slides uploaded. Text and speaker notes are being extracted.";
      toast.success(msg, { description: hasGenerated ? "Regenerate the notes to include the new material." : undefined });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
      setProgress(null);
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
              <span className="block text-xs text-muted-foreground">{busy === kind ? (kind === "recording" && progress ? progress : "Uploading…") : cfg.hint}</span>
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
