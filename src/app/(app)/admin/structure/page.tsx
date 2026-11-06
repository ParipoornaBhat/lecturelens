import { Building2, CalendarRange, GraduationCap } from "lucide-react";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { formatDate } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { institutionStructure } from "@/server/services/admin";
import { DepartmentActions, ProgrammeActions, SemesterForm, YearActions } from "./manage-rows";
import { AddDepartment, AddProgramme, AddYear, MakeCurrentButton } from "./structure-forms";

export default function StructurePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Structure />
    </Suspense>
  );
}

async function Structure() {
  const user = await requirePagePermission("institution.manage");
  const s = await institutionStructure(user.institutionId);
  const deptOpts = s.departments.map((d) => ({ value: d.id, label: d.name }));
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Institution structure"
        description="Institution → Department → Programme → Academic year / Semester → Course → Lecture."
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Departments" description={`${s.departments.length} departments`} actions={<AddDepartment />} bodyClassName="p-0">
          {s.departments.length === 0 ? (
            <EmptyState className="m-5" icon={Building2} title="No departments yet" description="Add your first department to start organising programmes and courses." />
          ) : (
            <ul className="divide-y">
              {s.departments.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                  <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs">{d.code}</span>
                  <span className="flex-1 font-medium">{d.name}</span>
                  <DepartmentActions d={d} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Programmes" description={`${s.programmes.length} programmes`} actions={<AddProgramme departments={deptOpts} />} bodyClassName="p-0">
          {s.programmes.length === 0 ? (
            <EmptyState className="m-5" icon={GraduationCap} title="No programmes yet" />
          ) : (
            <ul className="divide-y">
              {s.programmes.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                  <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs">{p.code}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground capitalize">{p.departmentName} · {p.level}{p.durationYears ? ` · ${p.durationYears} years` : ""}</p>
                  </div>
                  <ProgrammeActions p={p} departments={deptOpts} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Academic years & semesters" actions={<AddYear />} className="xl:col-span-2" bodyClassName="p-0">
          {s.years.length === 0 ? (
            <EmptyState className="m-5" icon={CalendarRange} title="No academic years yet" description="Create an academic year to schedule course offerings." />
          ) : (
            <ul className="divide-y">
              {s.years.map((y) => (
                <li key={y.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{y.label}</p>
                      {y.isCurrent && <span className="rounded-full bg-success/12 px-2 py-0.5 text-xs font-medium text-success">Current</span>}
                      <span className="text-xs text-muted-foreground">{formatDate(y.startsOn)} – {formatDate(y.endsOn)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {!y.isCurrent && <MakeCurrentButton yearId={y.id} />}
                      <SemesterForm yearId={y.id} nextNumber={y.semesters.length + 1} />
                      <YearActions y={y} />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {y.semesters.map((sem) => (
                      <span key={sem.id} className="inline-flex items-center gap-1 rounded-lg border bg-surface py-0.5 pr-0.5 pl-3 text-xs">
                        {sem.name}
                        {sem.startsOn && <span className="text-muted-foreground"> · {formatDate(sem.startsOn)}</span>}
                        <SemesterForm yearId={y.id} s={sem} />
                      </span>
                    ))}
                    {y.semesters.length === 0 && <span className="text-xs text-muted-foreground">No semesters.</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
