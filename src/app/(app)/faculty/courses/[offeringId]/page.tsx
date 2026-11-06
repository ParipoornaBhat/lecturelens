import { Plus, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { LectureTable } from "@/components/lecture/lecture-table";
import { buttonVariants } from "@/components/ui/button";
import { formatDuration } from "@/lib/format";
import { can, requirePagePermission } from "@/server/authz";
import { AppError } from "@/server/errors";
import { getOfferingForStaff } from "@/server/services/courses";
import { listLecturesForStaff } from "@/server/services/lectures";

export default function FacultyCoursePage({ params }: PageProps<"/faculty/courses/[offeringId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Course params={params} />
    </Suspense>
  );
}

async function Course({ params }: { params: PageProps<"/faculty/courses/[offeringId]">["params"] }) {
  const user = await requirePagePermission("lectures.review");
  const { offeringId } = await params;
  const o = await getOfferingForStaff(user, offeringId).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const lectures = await listLecturesForStaff(user, { offeringId, pageSize: 100 });
  const minutes = lectures.rows.reduce((a, l) => a + l.activeMs, 0);
  const canCapture = can(user, "lectures.capture") && o.myRole !== "ta" && !user.impersonator;

  return (
    <>
      <PageHeader
        back={{ href: "/faculty/courses", label: "My courses" }}
        eyebrow={<span className="font-mono">{o.code} · Section {o.section}</span>}
        title={o.title}
        description={o.description ?? undefined}
        actions={
          canCapture && (
            <Link href={`/faculty/lectures/new?offering=${o.offeringId}`} className={buttonVariants({ size: "lg", className: "h-10" })}>
              <Plus /> New lecture
            </Link>
          )
        }
      />
      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Students enrolled" value={o.students} icon={Users} tone="primary" />
        <StatCard label="Lectures" value={o.lectures} hint={o.semesterName} />
        <StatCard label="Captured teaching time" value={formatDuration(minutes)} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <h2 className="mb-3 font-medium">Lecture history</h2>
          <LectureTable
            rows={lectures.rows.map((r) => ({ ...r, canManage: canCapture && r.facultyId === user.id }))}
            units={{ [o.offeringId]: o.units.map((u) => ({ id: u.id, title: u.title })) }}
            showCourse={false}
          />
        </div>
        <div className="grid content-start gap-6">
          <SectionCard title="Units" bodyClassName="p-0">
            <ol className="divide-y">
              {o.units.map((u, i) => {
                const n = lectures.rows.filter((l) => l.unitId === u.id).length;
                return (
                  <li key={u.id} className="flex gap-3 px-5 py-2.5 text-sm">
                    <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="flex-1">{u.title}</span>
                    {n > 0 && <span className="text-xs text-muted-foreground">{n}</span>}
                  </li>
                );
              })}
              {o.units.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No units defined.</li>}
            </ol>
          </SectionCard>
          <SectionCard title="Learning outcomes" bodyClassName="p-0">
            <ul className="divide-y">
              {o.outcomes.map((x) => (
                <li key={x.id} className="flex gap-3 px-5 py-2.5 text-sm"><span className="font-mono text-xs text-primary">{x.code}</span>{x.description}</li>
              ))}
              {o.outcomes.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No outcomes defined.</li>}
            </ul>
          </SectionCard>
          <SectionCard title="Teaching team" bodyClassName="p-0">
            <ul className="divide-y">
              {o.staff.map((s) => (
                <li key={s.userId} className="px-5 py-2.5 text-sm">
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground capitalize">{s.role === "ta" ? "Teaching assistant" : s.role}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
