import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock3,
  FileAudio,
  FileCheck2,
  Loader2,
  MessageCircleQuestion,
  Mic,
  Plus,
  Presentation,
  Radio,
  Sparkles,
  Upload,
} from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { LectureStatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDateTime, formatDuration } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { listTeachingOfferings } from "@/server/services/courses";
import { dashboardCountsForStaff, facultyAttention, listLecturesForStaff } from "@/server/services/lectures";

export default function FacultyDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const user = await requirePagePermission("lectures.review");
  const [counts, recent, offerings, attention] = await Promise.all([
    dashboardCountsForStaff(user),
    listLecturesForStaff(user, { pageSize: 8 }),
    listTeachingOfferings(user),
    facultyAttention(user),
  ]);

  const active = recent.rows.filter((l) => l.status === "live" || l.status === "paused");
  const upcoming = recent.rows.filter((l) => l.status === "draft");
  const firstName = user.displayName.split(" ")[0];
  const waitingReviewCount = attention.ready.length;

  return (
    <>
      <PageHeader
        eyebrow={user.title ?? "Faculty"}
        title={`Good to see you, ${firstName}`}
        description="Capture lectures, review AI drafts before students see them, and manage your courses."
        actions={
          user.permissions.includes("lectures.capture") && !user.impersonator && (
            <Link
              href="/faculty/lectures/new"
              className={buttonVariants({ size: "lg", className: "h-10 px-4 rounded-xl shadow-xs font-medium" })}
            >
              <Plus className="size-4 mr-1.5" /> Start new lecture
            </Link>
          )
        }
      />

      {/* Active Live Lecture Alert */}
      {active.length > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-recording/30 bg-recording/5 p-4 sm:flex-row sm:items-center sm:justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-recording/15 text-recording">
              <Radio className="size-5 animate-pulse" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {active[0].title} is {active[0].status === "live" ? "currently recording" : "paused"}
              </p>
              <p className="text-xs text-muted-foreground">
                {active[0].courseCode} · {active[0].courseTitle}
              </p>
            </div>
          </div>
          <Link
            href={`/faculty/lectures/${active[0].id}/live`}
            className={buttonVariants({ variant: "outline", className: "rounded-xl" })}
          >
            Return to live workspace
          </Link>
        </div>
      )}

      {/* Teacher Review Queue ("N lectures waiting for your review") */}
      {waitingReviewCount > 0 && (
        <section className="mb-6 rounded-2xl border border-primary/25 bg-primary/5 p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-primary/10">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Sparkles className="size-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {waitingReviewCount} lecture{waitingReviewCount === 1 ? "" : "s"} waiting for your review
                </h2>
                <p className="text-xs text-muted-foreground">
                  AI drafts notes & quizzes for you. Review, edit, and publish when ready for students.
                </p>
              </div>
            </div>
            {waitingReviewCount > 1 && (
              <span className="text-xs font-medium text-primary">
                Review queue ({waitingReviewCount})
              </span>
            )}
          </div>
          <ul className="mt-3 divide-y divide-primary/10">
            {attention.ready.map((l) => (
              <li key={`r-${l.id}`} className="py-2.5 first:pt-1 last:pb-1">
                <Link
                  href={`/faculty/lectures/${l.id}/review`}
                  className="flex items-center justify-between gap-3 rounded-xl p-2 transition-colors hover:bg-primary/10"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{l.title}</p>
                    <p className="text-xs text-muted-foreground">
                      Notes, flashcards & quiz ready for your sign-off
                    </p>
                  </div>
                  <span className={cn(buttonVariants({ size: "sm" }), "rounded-lg text-xs font-medium")}>
                    Review & send →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Other Attention Items (running, failed, student questions) */}
      {(attention.running.length > 0 || attention.failed.length > 0 || attention.questions.length > 0) && (
        <section className="mb-6 rounded-2xl border bg-card p-4 shadow-xs">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 px-1">
            Processing & Questions
          </h2>
          <ul className="divide-y divide-border/60 text-sm">
            {attention.running.map((l) => (
              <li key={`p-${l.id}`}>
                <Link href={`/faculty/lectures/${l.id}`} className="flex items-center gap-3 py-3 px-2 rounded-lg hover:bg-muted/50">
                  <Loader2 className="size-4 shrink-0 animate-spin text-info" />
                  <span className="flex-1 truncate">
                    <span className="font-medium text-foreground">{l.title}</span> — generating notes, flashcards & quiz…
                  </span>
                  <span className="text-xs text-muted-foreground">In progress</span>
                </Link>
              </li>
            ))}
            {attention.failed.map((l) => (
              <li key={`f-${l.id}`}>
                <Link href={`/faculty/lectures/${l.id}`} className="flex items-center gap-3 py-3 px-2 rounded-lg hover:bg-muted/50">
                  <AlertTriangle className="size-4 shrink-0 text-destructive" />
                  <span className="flex-1 truncate">
                    <span className="font-medium text-foreground">{l.title}</span> — processing failed{l.error ? `: ${l.error.slice(0, 80)}` : ""}
                  </span>
                  <span className="text-xs font-medium text-destructive">Retry →</span>
                </Link>
              </li>
            ))}
            {attention.questions.map((q) => (
              <li key={`q-${q.lectureId}`}>
                <Link href={`/faculty/lectures/${q.lectureId}/results#questions`} className="flex items-center gap-3 py-3 px-2 rounded-lg hover:bg-muted/50">
                  <MessageCircleQuestion className="size-4 shrink-0 text-warning-foreground dark:text-warning" />
                  <span className="flex-1 truncate">
                    <span className="font-semibold">{q.n}</span> student question{q.n === 1 ? "" : "s"} waiting on <span className="font-medium">{q.title}</span>
                  </span>
                  <span className="text-xs font-medium text-primary">Reply →</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Quick Actions Row */}
      <div className="mb-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link
          href="/faculty/lectures/new?mode=live"
          className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-xs transition-all hover:border-primary/50 hover:bg-accent/20 group"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
            <Mic className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Teach Live</p>
            <p className="text-xs text-muted-foreground">Audio transcript, smart board & slides</p>
          </div>
        </Link>

        <Link
          href="/faculty/lectures/new?mode=recording"
          className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-xs transition-all hover:border-primary/50 hover:bg-accent/20 group"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
            <FileAudio className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Upload Recording</p>
            <p className="text-xs text-muted-foreground">Import phone audio/video</p>
          </div>
        </Link>

        <Link
          href="/faculty/lectures/new?mode=materials"
          className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-xs transition-all hover:border-primary/50 hover:bg-accent/20 group"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
            <Camera className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Slides + Board Photos</p>
            <p className="text-xs text-muted-foreground">Upload deck & blackboard photos</p>
          </div>
        </Link>
      </div>

      {/* Key Metric Stat Cards */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Courses taught" value={offerings.length} icon={BookOpen} tone="primary" hint="This semester" />
        <StatCard label="Lectures captured" value={counts.total - upcoming.length} icon={Mic} hint={`${counts.ended} awaiting processing`} />
        <StatCard label="Teaching time captured" value={formatDuration(counts.minutes * 60_000)} icon={Clock3} />
        <StatCard label="Published" value={counts.published} icon={FileCheck2} tone="success" hint={`${counts.drafts} drafts to review`} />
      </div>

      {/* Recent Lectures & Sidebar Info */}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <SectionCard
          title="Recent lectures"
          description="Your latest sessions across all courses"
          actions={
            <Link href="/faculty/lectures" className="text-sm font-medium text-primary hover:underline">
              View all
            </Link>
          }
          bodyClassName="p-0"
        >
          {recent.rows.length === 0 ? (
            <EmptyState
              className="m-5"
              icon={Presentation}
              title="No lectures yet"
              description="Start your first lecture to capture speech, board work and slides together."
              action={
                <Link href="/faculty/lectures/new" className={buttonVariants({ className: "rounded-xl" })}>
                  <Plus className="size-4 mr-1.5" /> Start new lecture
                </Link>
              }
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {recent.rows.map((l) => (
                <li key={l.id}>
                  <Link
                    href={
                      l.status === "live" || l.status === "paused" || l.status === "draft"
                        ? `/faculty/lectures/${l.id}/live`
                        : `/faculty/lectures/${l.id}`
                    }
                    className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted/60"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{l.title}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {l.courseCode} · {l.courseTitle} · {formatDateTime(l.startedAt ?? l.scheduledAt ?? l.createdAt)}
                      </p>
                    </div>
                    {l.activeMs > 0 && (
                      <span className="hidden text-xs text-muted-foreground tabular-nums sm:block">
                        {formatDuration(l.activeMs)}
                      </span>
                    )}
                    <LectureStatusBadge status={l.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="grid content-start gap-6">
          <SectionCard title="Up next" bodyClassName="p-0">
            {upcoming.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">
                No scheduled lectures. Plan one ahead from “Start new lecture”.
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {upcoming.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-3.5">
                    <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{l.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {l.courseCode} · {formatDateTime(l.scheduledAt)}
                      </p>
                    </div>
                    <Link
                      href={`/faculty/lectures/${l.id}/live`}
                      className={buttonVariants({ size: "sm", variant: "outline", className: "rounded-lg" })}
                    >
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Your courses" bodyClassName="p-0">
            <ul className="divide-y divide-border/60">
              {offerings.map((o) => (
                <li key={o.offeringId}>
                  <Link
                    href={`/faculty/courses/${o.offeringId}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {o.code} · {o.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Section {o.section} · {o.students} students
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {o.lectures} lectures
                    </span>
                  </Link>
                </li>
              ))}
              {offerings.length === 0 && (
                <li className="px-5 py-6 text-sm text-muted-foreground">
                  You haven&apos;t been assigned to a course yet.
                </li>
              )}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
