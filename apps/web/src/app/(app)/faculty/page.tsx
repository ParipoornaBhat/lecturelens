import { BookOpen, CalendarClock, Clock3, FileCheck2, Mic, Plus, Presentation, Radio } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { LectureStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime, formatDuration } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { listTeachingOfferings } from "@/server/services/courses";
import { dashboardCountsForStaff, facultyAttention, listLecturesForStaff } from "@/server/services/lectures";
import { AlertTriangle, Loader2, MessageCircleQuestion, Sparkles } from "lucide-react";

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
  const attentionCount = attention.ready.length + attention.failed.length + attention.questions.length + attention.running.length;
  const active = recent.rows.filter((l) => l.status === "live" || l.status === "paused");
  const upcoming = recent.rows.filter((l) => l.status === "draft");
  const firstName = user.displayName.split(" ")[0];

  return (
    <>
      <PageHeader
        eyebrow={user.title ?? "Faculty"}
        title={`Good to see you, ${firstName}`}
        description="Capture today's lecture, review drafts and keep an eye on processing."
        actions={
          user.permissions.includes("lectures.capture") && !user.impersonator && (
            <Link href="/faculty/lectures/new" className={buttonVariants({ size: "lg", className: "h-10 px-4" })}>
              <Plus /> Start new lecture
            </Link>
          )
        }
      />

      {active.length > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-recording/30 bg-recording/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-recording/12 text-recording">
              <Radio className="size-4" />
            </span>
            <div>
              <p className="text-sm font-medium">{active[0].title} is still {active[0].status === "live" ? "recording" : "paused"}</p>
              <p className="text-xs text-muted-foreground">{active[0].courseCode} · {active[0].courseTitle}</p>
            </div>
          </div>
          <Link href={`/faculty/lectures/${active[0].id}/live`} className={buttonVariants({ variant: "outline" })}>
            Return to lecture
          </Link>
        </div>
      )}

      {attentionCount > 0 && (
        <section className="mb-6 rounded-xl border bg-card">
          <h2 className="border-b px-5 py-3 text-sm font-medium">Needs your attention</h2>
          <ul className="divide-y text-sm">
            {attention.ready.map((l) => (
              <li key={`r-${l.id}`}>
                <Link href={`/faculty/lectures/${l.id}/review`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                  <Sparkles className="size-4 shrink-0 text-primary" />
                  <span className="flex-1 truncate"><span className="font-medium">{l.title}</span> — notes & quiz ready to review and send</span>
                  <span className="text-xs text-primary">Review →</span>
                </Link>
              </li>
            ))}
            {attention.running.map((l) => (
              <li key={`p-${l.id}`}>
                <Link href={`/faculty/lectures/${l.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                  <Loader2 className="size-4 shrink-0 animate-spin text-info" />
                  <span className="flex-1 truncate"><span className="font-medium">{l.title}</span> — generating notes and quiz…</span>
                </Link>
              </li>
            ))}
            {attention.failed.map((l) => (
              <li key={`f-${l.id}`}>
                <Link href={`/faculty/lectures/${l.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                  <AlertTriangle className="size-4 shrink-0 text-destructive" />
                  <span className="flex-1 truncate"><span className="font-medium">{l.title}</span> — processing failed{l.error ? `: ${l.error.slice(0, 80)}` : ""}</span>
                  <span className="text-xs text-primary">Retry →</span>
                </Link>
              </li>
            ))}
            {attention.questions.map((q) => (
              <li key={`q-${q.lectureId}`}>
                <Link href={`/faculty/lectures/${q.lectureId}/results#questions`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                  <MessageCircleQuestion className="size-4 shrink-0 text-warning-foreground dark:text-warning" />
                  <span className="flex-1 truncate">{q.n} student question{q.n === 1 ? "" : "s"} waiting on <span className="font-medium">{q.title}</span></span>
                  <span className="text-xs text-primary">Reply →</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Courses taught" value={offerings.length} icon={BookOpen} tone="primary" hint="This semester" />
        <StatCard label="Lectures captured" value={counts.total - upcoming.length} icon={Mic} hint={`${counts.ended} awaiting processing`} />
        <StatCard label="Teaching time captured" value={formatDuration(counts.minutes * 60_000)} icon={Clock3} />
        <StatCard label="Published" value={counts.published} icon={FileCheck2} tone="success" hint={`${counts.drafts} drafts to review`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <SectionCard
          title="Recent lectures"
          description="Your latest sessions across all courses"
          actions={<Link href="/faculty/lectures" className="text-sm text-primary hover:underline">View all</Link>}
          bodyClassName="p-0"
        >
          {recent.rows.length === 0 ? (
            <EmptyState
              className="m-5"
              icon={Presentation}
              title="No lectures yet"
              description="Start your first lecture to capture speech, board work and slides together."
              action={<Link href="/faculty/lectures/new" className={buttonVariants()}><Plus /> Start new lecture</Link>}
            />
          ) : (
            <ul className="divide-y">
              {recent.rows.map((l) => (
                <li key={l.id}>
                  <Link
                    href={l.status === "live" || l.status === "paused" || l.status === "draft" ? `/faculty/lectures/${l.id}/live` : `/faculty/lectures/${l.id}`}
                    className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted/60"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.title}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {l.courseCode} · {l.courseTitle} · {formatDateTime(l.startedAt ?? l.scheduledAt ?? l.createdAt)}
                      </p>
                    </div>
                    {l.activeMs > 0 && <span className="hidden text-xs text-muted-foreground tabular-nums sm:block">{formatDuration(l.activeMs)}</span>}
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
              <p className="px-5 py-6 text-sm text-muted-foreground">No scheduled lectures. Plan one ahead from “Start new lecture”.</p>
            ) : (
              <ul className="divide-y">
                {upcoming.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-3.5">
                    <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.title}</p>
                      <p className="text-xs text-muted-foreground">{l.courseCode} · {formatDateTime(l.scheduledAt)}</p>
                    </div>
                    <Link href={`/faculty/lectures/${l.id}/live`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Your courses" bodyClassName="p-0">
            <ul className="divide-y">
              {offerings.map((o) => (
                <li key={o.offeringId}>
                  <Link href={`/faculty/courses/${o.offeringId}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/60">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{o.code} · {o.title}</p>
                      <p className="text-xs text-muted-foreground">Section {o.section} · {o.students} students</p>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">{o.lectures} lectures</span>
                  </Link>
                </li>
              ))}
              {offerings.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">You haven&apos;t been assigned to a course yet.</li>}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
