"use client";

import { cn } from "cn";
import { CheckCircle2, CircleDashed, Loader2, RotateCcw, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

type Step = { id: string; key: string; label: string; status: string; error: string | null; attempts: number; output: Record<string, unknown> | null };
type Job = { id: string; kind: string; status: string; error: string | null; steps: Step[] } | null;

const describe = (s: Step) => {
  const o = s.output ?? {};
  if (s.key === "verify_capture" && s.status === "completed") return `${o.chunks ?? 0} audio chunks${o.failedChunks ? ` · ${o.failedChunks} failed` : ""}`;
  if (s.key === "board_extraction" && s.status === "completed") return `${o.pages ?? 0} pages${o.pagesNeedingDescription ? ` · ${o.pagesNeedingDescription} need a description` : ""}`;
  if (s.key === "generate_notes" && s.status === "completed") return `${o.sections ?? 0} sections${o.extractive ? " · offline generator" : ""}`;
  if (s.key === "generate_quiz" && s.status === "completed") return `${o.questions ?? 0} questions${o.extractive ? " · offline generator" : ""}`;
  if (s.key === "generate_study_aids" && s.status === "completed") return `${o.flashcards ?? 0} flashcards · ${o.glossary ?? 0} glossary terms`;
  if (s.key === "quality_check" && s.status === "completed") return `${o.flaggedQuestions ?? 0} questions · ${o.flaggedSections ?? 0} sections flagged`;
  return null;
};

/** Live view of the processing pipeline with per-step status and retry. */
export function ProcessingTracker({ lectureId, initial, canRetry }: { lectureId: string; initial: Job; canRetry: boolean }) {
  const router = useRouter();
  const [job, setJob] = useState<Job>(initial);
  const [retrying, setRetrying] = useState(false);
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

  const retry = async () => {
    setRetrying(true);
    try {
      await api(`/api/lectures/${lectureId}/process/retry`, { method: "POST", json: { jobId: job.id } });
      toast.success("Retrying from the failed step.");
      setJob({ ...job, status: "queued" });
      prevStatus.current = "queued";
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div>
      <ol className="grid gap-2.5">
        {job.steps.map((s) => {
          const waiting = s.status === "pending" && s.error && active;
          return (
            <li key={s.id} className="flex items-start gap-3 text-sm">
              {s.status === "completed" ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
              ) : s.status === "running" || waiting ? (
                <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
              ) : s.status === "failed" ? (
                <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
              ) : (
                <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0">
                <p className={cn("font-medium", s.status === "pending" && !waiting && "text-muted-foreground")}>{s.label}</p>
                {describe(s) && <p className="text-xs text-muted-foreground">{describe(s)}</p>}
                {s.error && (s.status === "failed" || waiting) && <p className={cn("text-xs", s.status === "failed" ? "text-destructive" : "text-muted-foreground")}>{s.error}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {job.status === "failed" && canRetry && (
        <Button size="sm" variant="outline" className="mt-4" onClick={retry} disabled={retrying}>
          {retrying ? <Loader2 className="animate-spin" /> : <RotateCcw />} Retry failed step
        </Button>
      )}
      {active && <p className="mt-3 text-xs text-muted-foreground">Runs in the background — you can leave this page.</p>}
    </div>
  );
}
