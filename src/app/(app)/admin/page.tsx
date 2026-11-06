import { AlertTriangle, BookOpen, Database, GraduationCap, Presentation, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { env } from "@/lib/env";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import { queueStats } from "@/lib/queue";
import { requirePagePermission } from "@/server/authz";
import { adminOverview } from "@/server/services/admin";

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const user = await requirePagePermission("admin.access");
  const [o, queues] = await Promise.all([adminOverview(user.institutionId), queueStats()]);
  const e = env();
  const providers = [
    { label: "Speech-to-text", value: e.SPEECH_TO_TEXT_PROVIDER },
    { label: "Handwriting / OCR", value: e.OCR_PROVIDER },
    { label: "Notes & quiz generation", value: e.LLM_PROVIDER },
    { label: "Object storage", value: e.STORAGE_DRIVER },
    { label: "Job queue", value: e.QUEUE_DRIVER },
  ];
  const transcribeOk = o.aiRuns.filter((r) => r.task === "transcribe" && r.status === "completed").reduce((a, r) => a + r.n, 0);
  const transcribeFail = o.aiRuns.filter((r) => r.task === "transcribe" && r.status === "failed").reduce((a, r) => a + r.n, 0);

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Institution overview"
        description="Adoption, usage and system health at a glance."
        actions={
          <>
            <Link href="/admin/users" className={buttonVariants({ variant: "outline" })}>Manage people</Link>
            <Link href="/admin/courses" className={buttonVariants()}>Courses & offerings</Link>
          </>
        }
      />
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Faculty & TAs" value={(o.roles.faculty ?? 0) + (o.roles.ta ?? 0)} icon={Users} tone="primary" hint={`${o.activeUsers7d} people active in the last 7 days`} />
        <StatCard label="Students" value={o.roles.student ?? 0} icon={GraduationCap} />
        <StatCard label="Courses" value={o.courses} icon={BookOpen} hint={`${o.offerings} offerings this year`} />
        <StatCard label="Lectures captured" value={o.lectures} icon={Presentation} tone="success" hint={formatDuration(o.lectureMs)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <SectionCard title="System health" description="Processing and storage" className="lg:col-span-1">
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Storage used</dt><dd className="font-medium tabular-nums">{formatBytes(o.storageBytes)} · {o.files} files</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Transcription runs</dt><dd className="font-medium tabular-nums">{transcribeOk} ok · {transcribeFail} failed</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Failed background jobs</dt><dd className={o.failedJobs ? "font-medium text-destructive" : "font-medium"}>{o.failedJobs}</dd></div>
            {queues.length > 0 && (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground uppercase">Queues</p>
                {queues.map((q) => (
                  <div key={q.queue + q.status} className="flex justify-between text-xs"><span>{q.queue} · {q.status}</span><span className="tabular-nums">{q.count}</span></div>
                ))}
              </div>
            )}
          </dl>
          {o.failedJobs > 0 && (
            <p className="mt-4 flex items-start gap-2 rounded-lg bg-destructive/8 p-3 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Some jobs exhausted their retries. Faculty can retry failed transcription from the lecture page.
            </p>
          )}
        </SectionCard>

        <SectionCard title="AI & infrastructure providers" description="Configured by environment" className="lg:col-span-1">
          <ul className="grid gap-2.5 text-sm">
            {providers.map((p) => (
              <li key={p.label} className="flex items-center justify-between">
                <span className="text-muted-foreground">{p.label}</span>
                <span className={p.value === "mock" ? "rounded-md bg-warning/20 px-2 py-0.5 text-xs font-medium text-warning-foreground dark:text-warning" : "rounded-md bg-muted px-2 py-0.5 font-mono text-xs"}>
                  {p.value === "mock" ? "Mock (development)" : p.value}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
            <Database className="size-3.5" /> Change providers in the server environment; see .env.example.
          </p>
        </SectionCard>

        <SectionCard title="Recent activity" actions={<Link href="/admin/audit" className="text-sm text-primary hover:underline">Audit log</Link>} bodyClassName="p-0" className="lg:col-span-1">
          <ul className="divide-y">
            {o.recentAudit.map((a) => (
              <li key={a.id} className="px-5 py-2.5 text-sm">
                <p><span className="font-medium">{a.actorName ?? "System"}</span> <span className="text-muted-foreground">{a.action.replace(/[._]/g, " ")}</span></p>
                <p className="text-xs text-muted-foreground">{formatDateTime(a.createdAt)}</p>
              </li>
            ))}
            {o.recentAudit.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">No activity yet.</li>}
          </ul>
        </SectionCard>
      </div>
    </>
  );
}
