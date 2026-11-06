import { BookOpen, ChevronRight, GraduationCap, Layers, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getScopedDepartmentId, isHod, requirePagePermission } from "@/server/authz";
import { institutionStructure, staffCandidates } from "@/server/services/admin";
import { listClassesGroupedByBranch } from "@lecturelens/core/services/classes";
import { AddClassDialog, ClassRowActions } from "./class-forms";

export default function AdminClassesPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <ClassesList />
    </Suspense>
  );
}

async function ClassesList() {
  const user = await requirePagePermission("classes.manage");
  const scopedDeptId = await getScopedDepartmentId(user);
  const isUserHod = isHod(user);

  const [branches, structure, faculty] = await Promise.all([
    listClassesGroupedByBranch(user.institutionId, { departmentId: scopedDeptId }),
    institutionStructure(user.institutionId),
    staffCandidates(user.institutionId),
  ]);

  const activeDepartments = isUserHod && scopedDeptId
    ? structure.departments.filter((d) => d.id === scopedDeptId)
    : structure.departments;

  const deptOpts = activeDepartments.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` }));
  const yearOpts = structure.years.map((y) => ({ value: y.id, label: y.label }));
  const progOpts = structure.programmes.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }));
  const facultyOpts = faculty.map((f) => ({ value: f.id, label: `${f.name ?? f.email} (${f.role})` }));

  const totalClasses = branches.reduce((sum, b) => sum + b.classes.length, 0);

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Classes & Divisions"
        description={
          isUserHod
            ? "Manage class sections, student rosters, advisors and linked course offerings for your branch."
            : "Classes grouped by branch. Students enrolled in a class are automatically synced with linked course offerings."
        }
        actions={
          activeDepartments.length > 0 ? (
            <AddClassDialog
              departments={deptOpts}
              years={yearOpts}
              programmes={progOpts}
              faculty={facultyOpts}
              defaultDepartmentId={scopedDeptId}
            />
          ) : undefined
        }
      />

      {branches.length === 0 || totalClasses === 0 ? (
        <EmptyState
          icon={Layers}
          title="No classes created yet"
          description={
            activeDepartments.length === 0
              ? "Add a branch in Institution Structure before creating classes."
              : "Create your first class section (e.g. Sem 3 · Section A) to organise students and link courses."
          }
          action={
            activeDepartments.length > 0 ? (
              <AddClassDialog
                departments={deptOpts}
                years={yearOpts}
                programmes={progOpts}
                faculty={facultyOpts}
                defaultDepartmentId={scopedDeptId}
              />
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-8">
          {branches.map((branch) => (
            <SectionCard
              key={branch.id}
              title={`${branch.name} (${branch.code})`}
              description={`${branch.classes.length} ${branch.classes.length === 1 ? "class" : "classes"}`}
              bodyClassName="p-0"
            >
              {branch.classes.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">No classes in this branch yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {branch.classes.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-muted/30 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/classes/${c.id}`}
                            className="font-semibold text-base hover:underline text-foreground"
                          >
                            {c.name}
                          </Link>
                          <Badge variant="outline" className="text-xs">
                            Sem {c.semesterNumber} · Sec {c.section}
                          </Badge>
                          {c.academicYearLabel && (
                            <span className="text-xs text-muted-foreground font-mono">
                              {c.academicYearLabel}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
                            <Users className="size-3.5 text-muted-foreground" />
                            {c.memberCount} {c.memberCount === 1 ? "student" : "students"}
                          </span>

                          <span className="inline-flex items-center gap-1.5">
                            <BookOpen className="size-3.5 text-muted-foreground" />
                            {c.offerings.length === 0 ? (
                              <span>No courses linked</span>
                            ) : (
                              <span>
                                {c.offerings.length}{" "}
                                {c.offerings.length === 1 ? "course linked" : "courses linked"}
                                <span className="ml-1 text-muted-foreground/70 font-mono">
                                  ({c.offerings.map((o) => o.courseCode).join(", ")})
                                </span>
                              </span>
                            )}
                          </span>

                          <span className="inline-flex items-center gap-1.5">
                            <UserCheck className="size-3.5 text-muted-foreground" />
                            {c.advisorName ? (
                              <span>Advisor: {c.advisorName}</span>
                            ) : (
                              <span className="italic text-muted-foreground/70">No advisor assigned</span>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 sm:self-center">
                        <Link
                          href={`/admin/classes/${c.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          Manage class <ChevronRight className="size-3.5 ml-1" />
                        </Link>
                        <ClassRowActions
                          classId={c.id}
                          name={c.name}
                          semesterNumber={c.semesterNumber}
                          section={c.section}
                          advisorId={c.advisorId}
                          programmeId={c.programmeId}
                          programmes={progOpts}
                          faculty={facultyOpts}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          ))}
        </div>
      )}
    </>
  );
}
