import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { StatusPill } from "@/components/status-badge";
import { requirePagePermission } from "@/server/authz";
import { courseDetailAdmin, institutionStructure, semesterOptions, staffCandidates } from "@/server/services/admin";
import { AddOffering, AddUnit, AssignStaff, EnrollStudents, RemoveStaffButton, UnenrollButton } from "../course-forms";
import { AddOutcome, CourseHeaderActions, OfferingActions, OutcomeRowActions, UnitRowActions } from "../course-manage";

export default function AdminCoursePage({ params }: PageProps<"/admin/courses/[courseId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Course params={params} />
    </Suspense>
  );
}

const ROLE_LABEL = { lead: "Lead", faculty: "Faculty", ta: "TA" } as const;

async function Course({ params }: { params: PageProps<"/admin/courses/[courseId]">["params"] }) {
  const user = await requirePagePermission("courses.manage");
  const { courseId } = await params;
  const [c, sems, candidates, structure] = await Promise.all([courseDetailAdmin(user.institutionId, courseId), semesterOptions(user.institutionId), staffCandidates(user.institutionId), institutionStructure(user.institutionId)]);
  if (!c) notFound();
  const semOpts = sems.map((s) => ({ value: s.id, label: `${s.name}${s.isCurrent ? " (current year)" : ""}` }));
  const deptOpts = structure.departments.map((d) => ({ value: d.id, label: d.name }));
  const progOpts = structure.programmes.map((p) => ({ value: p.id, label: p.name }));
  const candidateOpts = [...new Map(candidates.map((p) => [p.id, { value: p.id, label: `${p.name ?? p.email} (${p.role === "ta" ? "TA" : "Faculty"})` }])).values()];

  return (
    <>
      <PageHeader
        back={{ href: "/admin/courses", label: "Courses" }}
        eyebrow={<span className="font-mono">{c.code}</span>}
        title={c.title}
        description={c.description ?? undefined}
        actions={
          <>
            <CourseHeaderActions c={c} departments={deptOpts} programmes={progOpts} afterDelete="/admin/courses" />
            <AddOffering courseId={c.id} semesters={semOpts} />
          </>
        }
      />
      <div className="mb-6 flex flex-wrap gap-2 text-xs">
        {c.departmentName && <span className="rounded-full border px-2.5 py-1">{c.departmentName}</span>}
        {c.programmeName && <span className="rounded-full border px-2.5 py-1">{c.programmeName}</span>}
        {c.credits != null && <span className="rounded-full border px-2.5 py-1">{c.credits} credits</span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-6">
          {c.offerings.length === 0 && (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No sections yet. Open a section for a semester to assign faculty and enroll students.</div>
          )}
          {c.offerings.map((o) => (
            <SectionCard
              key={o.id}
              title={<span className="flex items-center gap-2">Section {o.section} <StatusPill status={o.status} /></span>}
              description={o.semesterName}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <AssignStaff courseId={c.id} offeringId={o.id} candidates={candidateOpts} />
                  <EnrollStudents courseId={c.id} offeringId={o.id} />
                  <OfferingActions courseId={c.id} o={o} semesters={semOpts} />
                </div>
              }
            >
              <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Teaching staff</p>
              {o.staff.length === 0 ? (
                <p className="mb-5 text-sm text-muted-foreground">No one assigned yet.</p>
              ) : (
                <ul className="mb-5 grid gap-2 sm:grid-cols-2">
                  {o.staff.map((s) => (
                    <li key={s.userId} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{s.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {ROLE_LABEL[s.role]}
                          {s.role === "ta" && ` · ${[s.canReviewNotes && "notes", s.canReviewQuizzes && "quizzes"].filter(Boolean).join(", ") || "view only"}`}
                        </p>
                      </div>
                      <RemoveStaffButton courseId={c.id} offeringId={o.id} userId={s.userId} />
                    </li>
                  ))}
                </ul>
              )}
              <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Students · {o.students.length}</p>
              {o.students.length === 0 ? (
                <p className="text-sm text-muted-foreground">No students enrolled.</p>
              ) : (
                <ul className="grid max-h-72 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                  {o.students.map((s) => (
                    <li key={s.userId} className="flex items-center justify-between rounded-md px-2 py-1 text-sm hover:bg-muted">
                      <span className="truncate">{s.name} {s.rollNumber && <span className="font-mono text-xs text-muted-foreground">{s.rollNumber}</span>}</span>
                      <UnenrollButton courseId={c.id} offeringId={o.id} userId={s.userId} name={s.name ?? s.email} />
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          ))}
        </div>

        <div className="grid content-start gap-6">
          <SectionCard title="Units" actions={<AddUnit courseId={c.id} />} bodyClassName="p-0">
            <ol className="divide-y">
              {c.units.map((u, i) => (
                <li key={u.id} className="group flex items-center gap-3 py-1.5 pr-2 pl-5 text-sm">
                  <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                  <span className="flex-1">{u.title}</span>
                  <UnitRowActions courseId={c.id} unit={u} first={i === 0} last={i === c.units.length - 1} />
                </li>
              ))}
              {c.units.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No units defined.</li>}
            </ol>
          </SectionCard>
          <SectionCard title="Learning outcomes" actions={<AddOutcome courseId={c.id} />} bodyClassName="p-0">
            <ul className="divide-y">
              {c.outcomes.map((o) => (
                <li key={o.id} className="group flex items-start gap-3 py-2 pr-2 pl-5 text-sm">
                  <span className="mt-0.5 font-mono text-xs text-primary">{o.code}</span>
                  <span className="flex-1">{o.description}</span>
                  <OutcomeRowActions courseId={c.id} o={o} />
                </li>
              ))}
              {c.outcomes.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No outcomes defined.</li>}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
