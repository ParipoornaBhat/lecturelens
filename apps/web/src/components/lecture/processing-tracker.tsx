"use client";

import { cn } from "cn";
import { CheckCircle2, CircleDashed, Loader2, RotateCcw, XCircle, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

type Step = { id: string; key: string; label: string; status: string; error: string | null; attempts: number; output: Record<string, unknown> | null };
type Job = { id: string; kind: string; status: string; error: string | null; steps: Step[] } | null;

const describe = (s: Step) => {
  const o = s.output ?? {};
  const provider = (o.provider as string) || (s.key === "verify_capture" ? "whisper" : s.key === "board_extraction" ? "ocr:vision" : null);
  const model = o.model as string | undefined;
  const provStr = provider ? ` · Provider: ${provider}${model ? ` (${model})` : ""}` : "";

  if (s.key === "verify_capture" && s.status === "completed") {
    return `${o.chunks ?? 0} audio chunks${o.failedChunks ? ` · ${o.failedChunks} failed` : ""}${provStr}`;
  }
  if (s.key === "board_extraction" && s.status === "completed") {
    return `${o.pages ?? 0} pages${o.pagesNeedingDescription ? ` · ${o.pagesNeedingDescription} need a description` : ""}${provStr}`;
  }
  if (s.key === "generate_notes" && s.status === "completed") {
    return `${o.sections ?? 0} sections${o.cached ? " (cached)" : ""}${o.extractive ? " · offline generator" : ""}${provStr}`;
  }
  if (s.key === "generate_quiz" && s.status === "completed") {
    return `${o.questions ?? 0} questions${o.extractive ? " · offline generator" : ""}${provStr}`;
  }
  if (s.key === "generate_study_aids" && s.status === "completed") {
    return `${o.flashcards ?? 0} flashcards · ${o.glossary ?? 0} glossary terms${provStr}`;
  }
  if (s.key === "quality_check" && s.status === "completed") {
    return `${o.flaggedQuestions ?? 0} questions · ${o.flaggedSections ?? 0} sections flagged`;
  }
  return null;
};

/** Live view of the processing pipeline with per-step status, provider details, and individual step retry. */
export function ProcessingTracker({ lectureId, initial, canRetry }: { lectureId: string; initial: Job; canRetry: boolean }) {
  const router = useRouter();
  const [job, setJob] = useState<Job>(initial);
  const [retrying, setRetrying] = useState<string | null>(null);
  const prevStatus = useRef(initial?.status);

  const poll = useCallback(async () => {
    try {
      const j = await api<Job>(`/api/lectures/${lectureId}/process`);
      setJob(j);
      if (prevStatus.current && prevStatus.current !== j?.status && (j?.status === "completed" || j?.status === "failed")) router.refresh();
      prevStatus.current = j?.status;
    } catch {
      /* keep last state */
    }
  }, [lectureId, router]);

  const active = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!active) return;
    const t = setInterval(poll, 2000);
    return () => clearInterval(t);
  }, [active, poll]);

  if (!job) return null;

  const retryStep = async (stepId?: string) => {
    setRetrying(stepId ?? "all");
    try {
      await api(`/api/lectures/${lectureId}/process/retry`, { method: "POST", json: { jobId: job.id, stepId } });
      toast.success(stepId ? "Retrying step in background…" : "Retrying from failed step…");
      setJob({ ...job, status: "queued" });
      prevStatus.current = "queued";
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRetrying(null);
    }
  };

  return (
    <div>
      <ol className="grid gap-2.5">
        {job.steps.map((s) => {
          const waiting = s.status === "pending" && s.error && active;
          const isFailed = s.status === "failed";
          const isRunning = s.status === "running" || waiting;
          const isStepRetrying = retrying === s.id;

          return (
            <li key={s.id} className="flex items-start justify-between gap-3 text-sm rounded-lg p-1.5 hover:bg-muted/40 transition-colors">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                {s.status === "completed" ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : isRunning ? (
                  <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
                ) : isFailed ? (
                  <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                ) : (
                  <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className={cn("font-medium", s.status === "pending" && !waiting && "text-muted-foreground")}>{s.label}</p>
                    {Boolean(s.output?.provider) && (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {String(s.output?.provider)}{s.output?.model ? `/${String(s.output.model)}` : ""}
                      </span>
                    )}
                  </div>
                  {describe(s) && <p className="text-xs text-muted-foreground">{describe(s)}</p>}
                  {s.error && (isFailed || waiting) && (
                    <div className="mt-1 rounded border border-destructive/20 bg-destructive/5 px-2 py-1 text-xs text-destructive">
                      <span className="font-semibold">Failure reason:</span> {s.error}
                    </div>
                  )}
                </div>
              </div>

              {canRetry && isFailed && !active && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0"
                  onClick={() => retryStep(s.id)}
                  disabled={retrying !== null}
                >
                  {isStepRetrying ? <Loader2 className="size-3 animate-spin mr-1" /> : <RotateCcw className="size-3 mr-1" />}
                  Retry step
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {job.status === "failed" && canRetry && (
        <Button size="sm" variant="outline" className="mt-4" onClick={() => retryStep()} disabled={retrying !== null}>
          {retrying === "all" ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : <RotateCcw className="size-3.5 mr-1.5" />}
          Retry whole pipeline from failed step
        </Button>
      )}
      {active && <p className="mt-3 text-xs text-muted-foreground">Runs in the background — you can leave this page.</p>}
    </div>
  );
}
