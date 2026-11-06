import { AudioLines, Bookmark, CheckCircle2, CircleDashed, FileAudio, Layers, PenLine, Presentation, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { LectureStatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { courseOfferings, courses, courseUnits } from "@/db/schema";
import { formatBytes, formatClock, formatDateTime, formatDuration } from "@/lib/format";
import { getLectureForUser, requireUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { latestSnapshots } from "@/server/services/board";
import { lectureCaptureSummary } from "@/server/services/lectures";
import { getTimeline } from "@/server/services/timeline";
import { latestJob } from "@/server/services/processing";
import { ProcessingTracker } from "@/components/lecture/processing-tracker";
import { GenerateButton } from "./generate-button";
import { MaterialsUploader } from "@/components/lecture/materials-uploader";
import { LectureManageMenu } from "@/components/lecture/lecture-manage";
import { asc } from "drizzle-orm";
import { can } from "@/server/authz";

export default function LectureOverviewPage({ params }: PageProps<"/faculty/lectures/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}

async function Overview({ params }: { params: PageProps<"/faculty/lectures/[id]">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const lecture = await getLectureForUser(user, id, "review").catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const canCapture = can(user, "lectures.capture") && !user.impersonator && lecture.facultyId === user.id;
  const [[course], summary, snapshots, timeline, job] = await Promise.all([
    db
      .select({ code: courses.code, title: courses.title, section: courseOfferings.section, unit: courseUnits.title })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .leftJoin(courseUnits, eq(courseUnits.id, lecture.unitId ?? "00000000-0000-0000-0000-000000000000"))
      .where(eq(courseOfferings.id, lecture.offeringId)),
    lectureCaptureSummary(lecture.id),
    latestSnapshots(lecture.id),
    getTimeline(lecture.id),
    latestJob(lecture.id),
  ]);
  const units = await db
    .select({ id: courseUnits.id, title: courseUnits.title })
    .from(courseUnits)
    .innerJoin(courseOfferings, eq(courseOfferings.courseId, courseUnits.courseId))
    .where(eq(courseOfferings.id, lecture.offeringId))
    .orderBy(asc(courseUnits.position));
  const snapByPage = new Map(snapshots.map((s) => [s.pageId, s]));
  const capturing = ["draft", "live", "paused"].includes(lecture.status);
  const allUploaded = summary.audio.pending === 0 && summary.audio.failed === 0;
  const moments = timeline.filter((t) => t.kind === "bookmark" || t.kind.startsWith("annotation"));
  const slideChanges = timeline.filter((t) => t.kind === "slide_changed").length;

  const checks = [
    { ok: summary.audio.total > 0 || summary.transcript.total > 0, label: "Audio received", detail: summary.audio.total ? `${summary.audio.total} chunks · ${formatBytes(summary.audio.bytes)}` : summary.transcript.total ? "Transcript present (no audio chunks)" : "No audio captured" },
    { ok: allUploaded, warn: summary.audio.failed > 0, label: "Transcription", detail: summary.audio.failed ? `${summary.audio.failed} chunk(s) failed — retry from the workspace transcript` : summary.audio.pending ? `${summary.audio.pending} chunk(s) still processing` : `${summary.transcript.total} segments` },
    { ok: summary.pages.length > 0, label: "Board pages saved", detail: `${summary.pages.length} page${summary.pages.length === 1 ? "" : "s"} · ${snapshots.length} with snapshots` },
    { ok: true, label: "Slides", detail: summary.decks.length ? `${summary.decks.map((d) => `${d.title} (${d.slideCount})`).join(", ")} · ${slideChanges} slide changes` : "No deck attached" },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/faculty/lectures", label: "Lectures" }}
        eyebrow={<span className="font-mono">{course.code} · Section {course.section}{course.unit ? ` · ${course.unit}` : ""}</span>}
        title={<span className="flex flex-wrap items-center gap-3">{lecture.title} <LectureStatusBadge status={lecture.status} /></span>}
        description={lecture.topic ?? undefined}
        actions={
          <>
            <Link href={`/faculty/lectures/${lecture.id}/live`} className={buttonVariants({ size: "lg", variant: capturing ? "default" : "outline", className: "h-10" })}>
              {capturing ? "Open workspace" : "Transcript & board"}
            </Link>
            {["ready", "published"].includes(lecture.status) && (
              <Link href={`/faculty/lectures/${lecture.id}/review`} className={buttonVariants({ size: "lg", className: "h-10" })}>
                {lecture.status === "published" ? "Sent material" : "Review & send"}
              </Link>
            )}
            {canCapture && (
              <LectureManageMenu
                lecture={{ id: lecture.id, title: lecture.title, topic: lecture.topic, status: lecture.status, unitId: lecture.unitId, language: lecture.language, objectives: lecture.objectives }}
                units={units}
                afterDelete="/faculty/lectures"
              />
            )}
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Duration" value={formatDuration(lecture.activeMs)} icon={AudioLines} tone="primary" hint={lecture.startedAt ? formatDateTime(lecture.startedAt) : "Not started"} />
        <StatCard label="Transcript segments" value={summary.transcript.total} icon={FileAudio} hint={`${summary.transcript.corrected} corrected${summary.transcript.fallback ? ` · ${summary.transcript.fallback} browser fallback` : ""}`} />
        <StatCard label="Board pages" value={summary.pages.length} icon={PenLine} />
        <StatCard label="Marked moments" value={moments.length} icon={Bookmark} hint={`${summary.bookmarks} bookmarks`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <SectionCard title="Board pages" description="Latest saved snapshot of each page" bodyClassName="p-4">
            {summary.pages.length === 0 ? (
              <p className="text-sm text-muted-foreground">No board pages.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {summary.pages.map((p, i) => {
                  const snap = snapByPage.get(p.id);
                  return (
                    <div key={p.id} className="overflow-hidden rounded-lg border bg-surface">
                      {snap ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/media/${snap.fileAssetId}`} alt={`Board page ${i + 1}`} className="aspect-video w-full bg-white object-contain" />
                      ) : (
                        <div className="flex aspect-video items-center justify-center bg-white text-xs text-muted-foreground"><Layers className="mr-1.5 size-4" /> Snapshot pending</div>
                      )}
                      <p className="border-t bg-card px-3 py-2 text-xs"><span className="font-medium">{p.title ?? `Page ${i + 1}`}</span>{snap && <span className="text-muted-foreground"> · {formatClock(snap.atMs)}</span>}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Key moments" description="Bookmarks and tagged transcript passages" bodyClassName="p-0">
            {moments.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Mark moments during the lecture (Shift+M) or tag transcript passages as definitions, examples or exam-relevant.</p>
            ) : (
              <ul className="divide-y">
                {moments.map((m) => (
                  <li key={m.id} className="flex gap-3 px-5 py-3 text-sm">
                    <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{formatClock(m.atMs)}</span>
                    <div className="min-w-0">
                      <span className="mr-2 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground uppercase">{m.kind.replace("annotation:", "")}</span>
                      {m.label}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="grid content-start gap-6">
          <SectionCard title="Capture integrity" description="Checked before AI processing">
            <ul className="grid gap-3">
              {checks.map((c) => (
                <li key={c.label} className="flex items-start gap-3 text-sm">
                  {c.warn ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <div>
                    <p className="font-medium">{c.label}</p>
                    <p className="text-xs text-muted-foreground">{c.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </SectionCard>
          {canCapture && !["processing", "published", "archived", "live", "paused"].includes(lecture.status) && (
            <SectionCard title="Add material" description="Slides, photos of the classroom board, or a recording from your phone">
              <MaterialsUploader lectureId={lecture.id} hasGenerated={Boolean(job)} />
            </SectionCard>
          )}
          <SectionCard
            title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Notes, recap & quiz</span>}
            description={job ? undefined : "Built only from this lecture's transcript, slides and board."}
          >
            {job ? (
              <>
                <ProcessingTracker lectureId={lecture.id} initial={job} canRetry={canCapture} />
                {canCapture && ["ready", "ended"].includes(lecture.status) && !["queued", "running"].includes(job.status) && (
                  <div className="mt-3">
                    <GenerateButton lectureId={lecture.id} label="Regenerate with latest material" variant="outline" />
                  </div>
                )}
              </>
            ) : capturing && lecture.status !== "draft" ? (
              <p className="text-sm text-muted-foreground">Generation starts automatically when the lecture ends.</p>
            ) : (
              <GenerateButton lectureId={lecture.id} />
            )}
            {["ready", "published"].includes(lecture.status) && (
              <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                <Link href={`/faculty/lectures/${lecture.id}/review`} className={buttonVariants({ size: "sm" })}>
                  {lecture.status === "published" ? "View sent material" : "Review & send"}
                </Link>
                <Link href={`/faculty/lectures/${lecture.id}/results`} className={buttonVariants({ size: "sm", variant: "outline" })}>Results & questions</Link>
              </div>
            )}
          </SectionCard>
          {summary.decks.length > 0 && (
            <SectionCard title="Slide decks" bodyClassName="p-0">
              <ul className="divide-y">
                {summary.decks.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <Presentation className="size-4 text-muted-foreground" />
                    <span className="flex-1 truncate">{d.title}</span>
                    <span className="text-xs text-muted-foreground uppercase">{d.kind} · {d.slideCount}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </div>
      </div>
    </>
  );
}
