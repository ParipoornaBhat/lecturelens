"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/format";
import type { getApprovalQueue } from "@/server/services/delivery";
import { approveLectureAction, returnLectureAction } from "../actions";

type QueueItem = Awaited<ReturnType<typeof getApprovalQueue>>[number];

export function ApprovalsClient({ items }: { items: QueueItem[] }) {
  const router = useRouter();
  const [selectedLecture, setSelectedLecture] = useState<QueueItem | null>(null);
  const [modalMode, setModalMode] = useState<"approve" | "return" | null>(null);
  const [comment, setComment] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleOpenApprove = (lecture: QueueItem) => {
    setSelectedLecture(lecture);
    setComment("");
    setModalMode("approve");
  };

  const handleOpenReturn = (lecture: QueueItem) => {
    setSelectedLecture(lecture);
    setComment("");
    setModalMode("return");
  };

  const handleClose = () => {
    setSelectedLecture(null);
    setModalMode(null);
    setComment("");
  };

  const handleConfirmAction = () => {
    if (!selectedLecture) return;
    const lectureId = selectedLecture.id;

    if (modalMode === "return" && !comment.trim()) {
      toast.error("Please enter feedback explaining why the lecture is being returned.");
      return;
    }

    startTransition(async () => {
      try {
        if (modalMode === "approve") {
          await approveLectureAction(lectureId, comment.trim() || undefined);
          toast.success(`Approved "${selectedLecture.title}". Faculty has been notified.`);
        } else if (modalMode === "return") {
          await returnLectureAction(lectureId, comment.trim());
          toast.success(`Returned "${selectedLecture.title}" to faculty with feedback.`);
        }
        handleClose();
        router.refresh();
      } catch (err) {
        toast.error((err as Error).message);
      }
    });
  };

  return (
    <div className="space-y-4">
      {items.map((lecture) => (
        <div
          key={lecture.id}
          className="group rounded-xl border bg-card p-5 transition-shadow hover:shadow-sm"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-primary">
                  {lecture.courseCode} · Section {lecture.section}
                </span>
                {lecture.departmentName && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    {lecture.departmentName}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning-foreground">
                  <Clock className="size-3" /> Awaiting Approval
                </span>
              </div>

              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {lecture.title}
              </h2>

              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <User className="size-3.5" /> {lecture.facultyName ?? "Faculty"}
                </span>
                <span>·</span>
                <span>
                  Submitted{" "}
                  {lecture.submittedAt ? formatDateTime(lecture.submittedAt) : "recently"}
                </span>
              </div>
            </div>

            {/* Quick Metrics */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-1">
                <FileText className="size-3.5 text-primary" /> {lecture.sectionsCount} sections
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-1">
                <HelpCircle className="size-3.5 text-primary" /> {lecture.questionsCount} questions
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-1">
                <Layers className="size-3.5 text-primary" /> {lecture.boardPagesCount} board pages
              </span>
            </div>
          </div>

          {/* Action Footer */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Link
              href={`/faculty/lectures/${lecture.id}/preview`}
              target="_blank"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ExternalLink className="mr-1.5 size-3.5" /> Preview student view
            </Link>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleOpenReturn(lecture)}
                disabled={isPending}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <RotateCcw className="mr-1.5 size-3.5" /> Return with feedback
              </Button>
              <Button
                size="sm"
                onClick={() => handleOpenApprove(lecture)}
                disabled={isPending}
                className="bg-success text-success-foreground hover:bg-success/90"
              >
                <CheckCircle2 className="mr-1.5 size-3.5" /> Approve lecture
              </Button>
            </div>
          </div>
        </div>
      ))}

      {/* Modal Dialog for Approve / Return */}
      <Dialog open={modalMode !== null} onOpenChange={(open) => !open && handleClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {modalMode === "approve" ? (
                <>
                  <ShieldCheck className="size-5 text-success" />
                  Approve &ldquo;{selectedLecture?.title}&rdquo;
                </>
              ) : (
                <>
                  <RotateCcw className="size-5 text-destructive" />
                  Return &ldquo;{selectedLecture?.title}&rdquo;
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {modalMode === "approve"
                ? "Approving this lecture confirms that notes, board extractions, and quizzes meet department quality standards. The faculty member will be notified that they can now publish it."
                : "Returning this lecture will notify the faculty member to make revisions before re-submitting for approval."}
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            <label className="mb-1.5 block text-xs font-medium text-foreground">
              {modalMode === "approve" ? "Optional note for faculty" : "Feedback & required changes *"}
            </label>
            <Textarea
              rows={4}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                modalMode === "approve"
                  ? "e.g. Great coverage of topic, clear blackboard diagrams. Approved."
                  : "e.g. Please clarify the derivation on board page 2 and remove the duplicate question."
              }
              className="text-sm leading-relaxed"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={handleClose} disabled={isPending}>
              Cancel
            </Button>
            <Button
              onClick={handleConfirmAction}
              disabled={isPending || (modalMode === "return" && !comment.trim())}
              className={
                modalMode === "approve"
                  ? "bg-success text-success-foreground hover:bg-success/90"
                  : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              }
            >
              {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              {modalMode === "approve" ? "Confirm Approval" : "Return to Faculty"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
