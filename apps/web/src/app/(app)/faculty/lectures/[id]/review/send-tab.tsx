"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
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
import type { ReviewGateStatus } from "@/server/services/delivery";
import {
  sendLectureAction,
  submitForApprovalAction,
} from "./actions";

export function SendTab({
  lectureId,
  published,
  enrolled,
  sentCount,
  canPublish,
  gate,
  hasQuiz,
  onSelectTab,
  onSent,
}: {
  lectureId: string;
  published: boolean;
  enrolled: number;
  sentCount: number;
  canPublish: boolean;
  gate: ReviewGateStatus;
  hasQuiz: boolean;
  onSelectTab: (tab: "notes" | "quiz" | "aids" | "board" | "send") => void;
  onSent: () => void;
}) {
  const router = useRouter();
  const [includeQuiz, setIncludeQuiz] = useState(hasQuiz);
  const [confirmSend, setConfirmSend] = useState(false);
  const [isPending, startTransition] = useTransition();

  const newStudents = Math.max(0, enrolled - sentCount);
  const isAwaitingApproval = gate.status === "awaiting_approval";
  const isApproved = gate.approval.status === "approved";
  const isReturned = gate.approval.status === "returned";

  const handleSend = () => {
    startTransition(async () => {
      try {
        const res = await sendLectureAction(lectureId, { includeQuiz });
        toast.success(
          res.sent
            ? `Sent to ${res.sent} student${res.sent === 1 ? "" : "s"}.`
            : "Already sent to everyone enrolled."
        );
        setConfirmSend(false);
        onSent();
        router.refresh();
      } catch (err) {
        toast.error((err as Error).message);
      }
    });
  };

  const handleSubmitForApproval = () => {
    startTransition(async () => {
      try {
        await submitForApprovalAction(lectureId);
        toast.success("Submitted for Head of Department approval!");
        router.refresh();
      } catch (err) {
        toast.error((err as Error).message);
      }
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      {/* Left Column: Review Gate Checklist */}
      <div className="space-y-6">
        {/* Returned Warning Banner */}
        {isReturned && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
              <div>
                <p className="font-semibold text-destructive">
                  Returned by {gate.approval.returnedBy ?? "HoD"} for Revisions
                </p>
                <p className="mt-1 text-muted-foreground">
                  Feedback: &ldquo;{gate.approval.comment}&rdquo;
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Please address the feedback in the Notes, Quiz, or Board tabs, then re-submit below.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Approved Banner */}
        {isApproved && (
          <div className="rounded-xl border border-success/30 bg-success/10 p-4 text-sm">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" />
              <div>
                <p className="font-semibold text-success">
                  Approved by {gate.approval.approvedBy ?? "Head of Department"}
                </p>
                {gate.approval.comment && (
                  <p className="mt-1 text-muted-foreground">
                    Note: &ldquo;{gate.approval.comment}&rdquo;
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  This lecture has been authorized and is ready to send to enrolled students.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold">Review Gate Checklist</h3>
            <span className="text-xs text-muted-foreground">
              All items must pass before sending
            </span>
          </div>

          <ul className="grid gap-4 divide-y divide-border/40">
            {/* 1. Notes Generated */}
            <li className="flex items-start justify-between gap-3 pt-3 first:pt-0">
              <div className="flex items-start gap-3">
                {gate.hasNote ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <div>
                  <p className="font-medium text-sm">Notes Generated</p>
                  <p className="text-xs text-muted-foreground">
                    {gate.hasNote
                      ? `${gate.sectionsCount} section(s) generated`
                      : "Detailed notes are missing"}
                  </p>
                </div>
              </div>
              {!gate.hasNote && (
                <button
                  type="button"
                  onClick={() => onSelectTab("notes")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Generate <ArrowRight className="size-3" />
                </button>
              )}
            </li>

            {/* 2. Note Sections Reviewed */}
            <li className="flex items-start justify-between gap-3 pt-3">
              <div className="flex items-start gap-3">
                {gate.flaggedSectionsCount === 0 ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <div>
                  <p className="font-medium text-sm">Note Sections Reviewed</p>
                  <p className="text-xs text-muted-foreground">
                    {gate.flaggedSectionsCount === 0
                      ? "All sections reviewed and confirmed"
                      : `${gate.flaggedSectionsCount} section(s) flagged for teacher review`}
                  </p>
                </div>
              </div>
              {gate.flaggedSectionsCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectTab("notes")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                >
                  Review ({gate.flaggedSectionsCount}) <ArrowRight className="size-3" />
                </button>
              )}
            </li>

            {/* 3. Board Pages & OCR text approved */}
            <li className="flex items-start justify-between gap-3 pt-3">
              <div className="flex items-start gap-3">
                {gate.pendingBoardCount === 0 ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <div>
                  <p className="font-medium text-sm">Board Pages &amp; OCR Text</p>
                  <p className="text-xs text-muted-foreground">
                    {gate.pendingBoardCount === 0
                      ? "All board OCR pages approved"
                      : `${gate.pendingBoardCount} board page OCR item(s) awaiting approval`}
                  </p>
                </div>
              </div>
              {gate.pendingBoardCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectTab("board")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                >
                  Approve ({gate.pendingBoardCount}) <ArrowRight className="size-3" />
                </button>
              )}
            </li>

            {/* 4. Quiz Quality Checks */}
            <li className="flex items-start justify-between gap-3 pt-3">
              <div className="flex items-start gap-3">
                {gate.flaggedQuestionsCount === 0 ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                )}
                <div>
                  <p className="font-medium text-sm">Quiz Quality Checks</p>
                  <p className="text-xs text-muted-foreground">
                    {!gate.hasQuiz
                      ? "No quiz created"
                      : gate.flaggedQuestionsCount === 0
                        ? `${gate.questionsCount} questions passed all quality checks`
                        : `${gate.flaggedQuestionsCount} question(s) flagged with quality issues`}
                  </p>
                </div>
              </div>
              {gate.flaggedQuestionsCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectTab("quiz")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                >
                  Fix flags ({gate.flaggedQuestionsCount}) <ArrowRight className="size-3" />
                </button>
              )}
            </li>

            {/* 5. Enrolled Students */}
            <li className="flex items-start justify-between gap-3 pt-3">
              <div className="flex items-start gap-3">
                {enrolled > 0 ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning" />
                )}
                <div>
                  <p className="font-medium text-sm">Students Enrolled</p>
                  <p className="text-xs text-muted-foreground">
                    {enrolled} student{enrolled === 1 ? "" : "s"} enrolled in this section
                  </p>
                </div>
              </div>
            </li>

            {/* 6. HoD Approval (if required) */}
            {gate.requireHodApproval && (
              <li className="flex items-start justify-between gap-3 pt-3">
                <div className="flex items-start gap-3">
                  {isApproved ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                  ) : isAwaitingApproval ? (
                    <Clock className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning" />
                  ) : (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  )}
                  <div>
                    <p className="font-medium text-sm">Head of Department Approval</p>
                    <p className="text-xs text-muted-foreground">
                      {isApproved
                        ? `Approved by ${gate.approval.approvedBy}`
                        : isAwaitingApproval
                          ? "Submitted, awaiting review at /hod/approvals"
                          : isReturned
                            ? `Returned: "${gate.approval.comment}"`
                            : "Mandatory institution policy before publishing"}
                    </p>
                  </div>
                </div>
                {isAwaitingApproval && (
                  <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning-foreground">
                    Pending HoD
                  </span>
                )}
              </li>
            )}
          </ul>
        </div>
      </div>

      {/* Right Column: Action Box */}
      <div className="h-fit rounded-xl border bg-card p-5">
        <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Mail className="size-5" />
        </span>
        <h3 className="mt-3 font-semibold">
          {published ? "Sent to the class" : "Send to the class"}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
          Each student receives an email with their personal link — no login or app required.
          It gives them access to recap, full notes, all board pages, slides
          {includeQuiz ? ", the practice quiz" : ""} and interactive Q&amp;A.
        </p>

        {hasQuiz && !published && (
          <label className="mt-4 flex items-center justify-between rounded-lg border p-3 text-sm cursor-pointer">
            <span className="font-medium">Include practice quiz</span>
            <Switch checked={includeQuiz} onCheckedChange={setIncludeQuiz} />
          </label>
        )}

        {/* Buttons State Matrix */}
        {!canPublish ? (
          <p className="mt-4 text-xs text-muted-foreground">
            Only the lecture&apos;s assigned faculty can publish or submit for approval.
          </p>
        ) : published ? (
          <Button
            size="lg"
            className="mt-5 h-10 w-full"
            disabled={newStudents === 0 || isPending}
            onClick={() => setConfirmSend(true)}
          >
            {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {newStudents > 0
              ? `Send to ${newStudents} new student${newStudents === 1 ? "" : "s"}`
              : `Sent to all ${sentCount}`}
          </Button>
        ) : gate.requireHodApproval && !isApproved ? (
          isAwaitingApproval ? (
            <div className="mt-5 space-y-2">
              <Button size="lg" className="h-10 w-full" disabled>
                <Clock className="mr-2 size-4 animate-pulse text-warning-foreground" />
                Awaiting HoD approval
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Your HoD has been notified. You can send to students once approved.
              </p>
            </div>
          ) : (
            <div className="mt-5 space-y-2">
              <Button
                size="lg"
                className="h-10 w-full"
                disabled={!gate.canSubmitForApproval || isPending}
                onClick={handleSubmitForApproval}
              >
                {isPending ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Send className="mr-2 size-4" />
                )}
                Submit for HoD approval
              </Button>
              {!gate.canSubmitForApproval && (
                <p className="text-center text-xs text-destructive">
                  Resolve all checklist flags above to enable submission.
                </p>
              )}
            </div>
          )
        ) : (
          <div className="mt-5 space-y-2">
            <Button
              size="lg"
              className="h-10 w-full"
              disabled={!gate.canSend || isPending}
              onClick={() => setConfirmSend(true)}
            >
              {isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <Send className="mr-2 size-4" />
              )}
              Send to {enrolled} student{enrolled === 1 ? "" : "s"}
            </Button>
            {!gate.canSend && (
              <p className="text-center text-xs text-destructive">
                {gate.blockingReasons[0] ?? "Review gates must pass before sending."}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Confirmation Dialog */}
      <AlertDialog open={confirmSend} onOpenChange={setConfirmSend}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Send to {published ? newStudents : enrolled} student
              {(published ? newStudents : enrolled) === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This publishes the notes{includeQuiz ? " and practice quiz" : ""} and emails
              every enrolled student their personal study link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSend} disabled={isPending}>
              {isPending && <Loader2 className="mr-2 size-4 animate-spin" />} Send now
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
