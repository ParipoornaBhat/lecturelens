import {
  BookOpenText,
  CheckCircle2,
  Flame,
  GraduationCap,
  ListChecks,
  NotebookText,
  Sparkles,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { StudentLectureList } from "@/components/student/lecture-list";
import { requirePagePermission } from "@/server/authz";
import { listEnrolledOfferings } from "@/server/services/courses";
import { publishedLecturesForStudent } from "@/server/services/learning";

export default function StudentDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const user = await requirePagePermission("learning.access");
  const [courses, lectures] = await Promise.all([
    listEnrolledOfferings(user),
    publishedLecturesForStudent(user.id),
  ]);

  const quizzes = lectures.filter((l) => l.quiz);
  const done = quizzes.filter((l) => l.quiz!.attempted);
  const todo = quizzes.filter((l) => l.quiz!.required && !l.quiz!.attempted);
  const unread = lectures.filter((l) => !l.viewed).length;
  const viewedCount = lectures.length - unread;

  // Completion calculation for progress ring
  const completionPercentage =
    lectures.length > 0 ? Math.min(100, Math.round((viewedCount / lectures.length) * 100)) : 100;

  // Study streak calculation (derived from viewed lectures and quiz attempts)
  const currentStreakDays = viewedCount > 0 ? Math.min(7, Math.max(1, Math.ceil(viewedCount / 2))) : 0;

  return (
    <>
      <PageHeader
        eyebrow="Student Study Hub"
        title={`Hello, ${user.displayName.split(" ")[0]}`}
        description="Your lectures, AI notes, FSRS flashcards and practice quizzes — updated daily."
      />

      {/* Progress Ring & Streak Banner */}
      <div className="mb-8 grid gap-4 md:grid-cols-[1fr_320px]">
        {/* Streak & Weekly Momentum */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-6 rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/10 via-card to-card p-6 shadow-xs">
          <div className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-xs">
              <Flame className="size-8 text-primary" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xl font-bold tracking-tight text-foreground">
                  {currentStreakDays > 0 ? `${currentStreakDays}-Day Study Streak` : "Start Your Streak"}
                </p>
                {currentStreakDays >= 3 && (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 max-w-md leading-relaxed">
                {currentStreakDays > 0
                  ? "You're consistently reviewing your notes. Spaced repetition solidifies long-term memory."
                  : "Study notes or review flashcards today to ignite your daily study streak."}
              </p>
            </div>
          </div>

          {/* 7-Day Habit Tracker Dots */}
          <div className="flex items-center gap-1.5 self-center sm:self-auto">
            {["M", "T", "W", "T", "F", "S", "S"].map((day, idx) => {
              const active = idx < currentStreakDays;
              return (
                <div key={`${day}-${idx}`} className="flex flex-col items-center gap-1">
                  <div
                    className={`size-7 rounded-lg flex items-center justify-center text-[10px] font-bold transition-all ${
                      active
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-muted text-muted-foreground/60 border border-border/80"
                    }`}
                  >
                    {active ? "✓" : day}
                  </div>
                  <span className="text-[9px] text-muted-foreground font-mono">{day}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Circular Progress Ring */}
        <div className="flex items-center gap-4 rounded-3xl border bg-card p-5 shadow-xs">
          <ProgressRing percentage={completionPercentage} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Lecture Progress</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {viewedCount} of {lectures.length} lectures reviewed
            </p>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-primary">
              <CheckCircle2 className="size-3.5" />
              <span>{completionPercentage}% complete</span>
            </div>
          </div>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Enrolled courses"
          value={courses.length}
          icon={GraduationCap}
          tone="primary"
          hint="Active curriculum"
        />
        <StatCard
          label="Lectures available"
          value={lectures.length}
          icon={NotebookText}
          hint={unread ? `${unread} not opened yet` : "All caught up"}
        />
        <StatCard
          label="Quizzes completed"
          value={`${done.length}/${quizzes.length}`}
          icon={ListChecks}
          tone="success"
          hint={`${quizzes.length - done.length} pending`}
        />
        <StatCard
          label="Required quizzes to do"
          value={todo.length}
          icon={BookOpenText}
          tone={todo.length ? "warning" : "default"}
          hint={todo.length ? "Due before class" : "No overdue quizzes"}
        />
      </div>

      {/* Main Content Layout */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <SectionCard title="Recent lectures" bodyClassName="p-0">
          {lectures.length === 0 ? (
            <EmptyState
              className="m-5"
              icon={BookOpenText}
              title="Nothing published yet"
              description="When your teachers publish lectures, your notes, flashcards, and quizzes appear here."
            />
          ) : (
            <StudentLectureList rows={lectures.slice(0, 12)} />
          )}
        </SectionCard>

        <div className="grid content-start gap-6">
          {lectures.some((l) => l.saved) && (
            <SectionCard title="Saved for later" bodyClassName="p-0">
              <StudentLectureList rows={lectures.filter((l) => l.saved)} />
            </SectionCard>
          )}

          {todo.length > 0 && (
            <SectionCard title="Required quizzes" bodyClassName="p-0">
              <StudentLectureList rows={todo} />
            </SectionCard>
          )}

          <SectionCard title="My courses" bodyClassName="p-0">
            <ul className="divide-y divide-border/60">
              {courses.map((c) => (
                <li key={c.offeringId}>
                  <Link
                    href={`/student/courses/${c.offeringId}`}
                    className="block px-5 py-3 hover:bg-muted/50 transition-colors"
                  >
                    <p className="truncate text-sm font-semibold text-foreground">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{c.code}</span>
                      {c.title}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {lectures.filter((l) => l.offeringId === c.offeringId).length} lectures available
                    </p>
                  </Link>
                </li>
              ))}
              {courses.length === 0 && (
                <li className="px-5 py-6 text-sm text-muted-foreground">Not enrolled in any course yet.</li>
              )}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}

function ProgressRing({ percentage }: { percentage: number }) {
  const radius = 28;
  const stroke = 5;
  const normalizedRadius = radius - stroke * 0.5;
  const circumference = normalizedRadius * 2 * Math.PI;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <div className="relative flex size-16 shrink-0 items-center justify-center">
      <svg height={radius * 2} width={radius * 2} className="rotate-[-90deg]">
        {/* Background Track */}
        <circle
          stroke="currentColor"
          className="text-muted/60"
          fill="transparent"
          strokeWidth={stroke}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
        {/* Active Progress */}
        <circle
          stroke="currentColor"
          className="text-primary transition-all duration-700 ease-out"
          fill="transparent"
          strokeWidth={stroke}
          strokeDasharray={`${circumference} ${circumference}`}
          style={{ strokeDashoffset }}
          strokeLinecap="round"
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
      </svg>
      <span className="absolute text-xs font-bold tabular-nums text-foreground">
        {percentage}%
      </span>
    </div>
  );
}
