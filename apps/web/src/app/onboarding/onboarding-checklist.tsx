import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "cn";

export type OnboardingChecklistStatus = {
  hasBranches: boolean;
  hasAcademicYear: boolean;
  hasMembers: boolean;
  hasCourseAndClass: boolean;
};

export function OnboardingChecklist({
  status,
  className,
}: {
  status: OnboardingChecklistStatus;
  className?: string;
}) {
  const items = [
    { label: "Add college branches (departments)", done: status.hasBranches, step: 1 },
    { label: "Configure academic year and semesters", done: status.hasAcademicYear, step: 2 },
    { label: "Invite faculty members and students", done: status.hasMembers, step: 3 },
    { label: "Set up first course and class division", done: status.hasCourseAndClass, step: 4 },
  ];

  const completedCount = items.filter((i) => i.done).length;
  const isAllDone = completedCount === items.length;

  if (isAllDone) return null;

  const nextItem = items.find((i) => !i.done);

  return (
    <Card className={cn("p-5 border-indigo-500/20 bg-indigo-50/40 dark:bg-indigo-950/20", className)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h3 className="font-semibold text-foreground">Getting Started with LectureLens</h3>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {completedCount} of {items.length} completed
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Complete the onboarding steps to get your classrooms, teachers, and students ready for lecture capture.
          </p>
        </div>

        <Link
          href="/onboarding"
          className={cn(buttonVariants({ size: "sm" }), "h-8 text-xs font-semibold shadow-xs")}
        >
          Continue Setup <ArrowRight className="ml-1 size-3.5" />
        </Link>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {items.map((item) => (
          <div
            key={item.label}
            className={cn(
              "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs",
              item.done
                ? "border-emerald-500/20 bg-emerald-500/5 text-emerald-950 dark:text-emerald-300"
                : "border-border bg-card text-muted-foreground",
            )}
          >
            {item.done ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Circle className="size-4 shrink-0 text-muted-foreground/40" />
            )}
            <span className={item.done ? "line-through opacity-85" : "font-medium text-foreground"}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
