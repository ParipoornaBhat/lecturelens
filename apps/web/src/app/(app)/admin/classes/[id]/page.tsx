import { ArrowLeft, BookOpen, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { assertDepartmentScope, requirePagePermission } from "@/server/authz";
import { staffCandidates } from "@/server/services/admin";
import { getClassDetail, listAvailableOfferingsForClass } from "@lecturelens/core/services/classes";
import {
  AddStudentsDialog,
  AssignAdvisorButton,
  LinkCourseDialog,
  RemoveStudentButton,
  UnlinkCourseButton,
} from "./class-detail-client";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ClassDetailPage({ params }: PageProps) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <ClassDetailLoader classId={id} />
    </Suspense>
  );
}

async function ClassDetailLoader({ classId }: { classId: string }) {
  const user = await requirePagePermission("classes.manage");
  const detail = await getClassDetail(user.institutionId, classId);

  if (!detail) {
    notFound();
  }

  // Enforce HoD branch scoping
  await assertDepartmentScope(user, detail.departmentId).catch(() => notFound());

  const [availableOfferings, facultyList] = await Promise.all([
    listAvailableOfferingsForClass(user.institutionId, classId),
    staffCandidates(user.institutionId),
  ]);

  const offeringOpts = availableOfferings.map((o) => ({
    value: o.id,
    label: `${o.courseCode} · ${o.courseTitle} (Sec ${o.section} — ${o.semesterName})`,
  }));

  const facultyOpts = facultyList.map((f) => ({
    value: f.id,
    label: `${f.name ?? f.email} (${f.role})`,
  }));

  return (
    <>
      <div className="mb-4">
        <Link
          href="/admin/classes"
          className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="mr-1.5 size-4" /> Back to classes
        </Link>
      </div>

      <PageHeader
        eyebrow="Class Details"
        title={detail.name}
        description={`Branch: ${detail.departmentName} (${detail.departmentCode}) · Semester ${detail.semesterNumber} · Section ${detail.section}${
          detail.academicYearLabel ? ` · Academic Year ${detail.academicYearLabel}` : ""
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AssignAdvisorButton
              classId={detail.id}
              currentAdvisorId={detail.advisorId}
              faculty={facultyOpts}
            />
            <AddStudentsDialog classId={detail.id} className={detail.name} />
          </div>
        }
      />

      <div className="grid gap-6">
        {/* Summary banner */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Users className="size-4" /> Total Students
            </div>
            <p className="mt-1 text-2xl font-bold">{detail.members.length}</p>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <BookOpen className="size-4" /> Linked Courses
            </div>
            <p className="mt-1 text-2xl font-bold">{detail.offerings.length}</p>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <UserCheck className="size-4" /> Class Advisor
            </div>
            <p className="mt-1 font-semibold truncate">
              {detail.advisorName ? detail.advisorName : <span className="text-muted-foreground font-normal">Not assigned</span>}
            </p>
            {detail.advisorEmail && <p className="text-xs text-muted-foreground truncate">{detail.advisorEmail}</p>}
          </div>
        </div>

        {/* Linked Courses Section */}
        <SectionCard
          title="Linked Course Offerings"
          description="Members of this class are automatically enrolled into linked course offerings. Adding new students enrolls them immediately."
          actions={
            availableOfferings.length > 0 ? (
              <LinkCourseDialog
                classId={detail.id}
                memberCount={detail.members.length}
                availableOfferings={offeringOpts}
              />
            ) : undefined
          }
          bodyClassName="p-0"
        >
          {detail.offerings.length === 0 ? (
            <EmptyState
              className="m-5"
              icon={BookOpen}
              title="No courses linked to this class"
              description="Link a course offering to automatically enroll every student in this section."
              action={
                availableOfferings.length > 0 ? (
                  <LinkCourseDialog
                    classId={detail.id}
                    memberCount={detail.members.length}
                    availableOfferings={offeringOpts}
                  />
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Course</TableHead>
                    <TableHead>Section & Semester</TableHead>
                    <TableHead>Teaching Faculty</TableHead>
                    <TableHead>Linked Date</TableHead>
                    <TableHead className="pr-5 text-right"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.offerings.map((off) => (
                    <TableRow key={off.offeringId}>
                      <TableCell className="pl-5">
                        <p className="font-medium">{off.courseCode} · {off.courseTitle}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="mr-2">Sec {off.section}</Badge>
                        <span className="text-xs text-muted-foreground">{off.semesterName}</span>
                      </TableCell>
                      <TableCell>
                        {off.faculty.length === 0 ? (
                          <span className="text-xs text-muted-foreground italic">None assigned</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 text-xs">
                            {off.faculty.map((f) => (
                              <span key={f.email} className="rounded bg-muted px-1.5 py-0.5">
                                {f.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(off.linkedAt)}
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <UnlinkCourseButton
                          classId={detail.id}
                          offeringId={off.offeringId}
                          courseTitle={`${off.courseCode} (${off.section})`}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>

        {/* Student Roster Section */}
        <SectionCard
          title="Student Roster"
          description={`${detail.members.length} student(s) enrolled in this section.`}
          actions={<AddStudentsDialog classId={detail.id} className={detail.name} />}
          bodyClassName="p-0"
        >
          {detail.members.length === 0 ? (
            <EmptyState
              className="m-5"
              icon={Users}
              title="No students added yet"
              description="Add students by pasting college emails, USNs, or uploading a CSV file."
              action={<AddStudentsDialog classId={detail.id} className={detail.name} />}
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Name & Email</TableHead>
                    <TableHead>Roll Number / USN</TableHead>
                    <TableHead>Enrolled On</TableHead>
                    <TableHead className="pr-5 text-right"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.members.map((student) => (
                    <TableRow key={student.userId}>
                      <TableCell className="pl-5">
                        <p className="font-medium">{student.displayName}</p>
                        <p className="text-xs text-muted-foreground">{student.email}</p>
                      </TableCell>
                      <TableCell>
                        {student.rollNumber ? (
                          <span className="font-mono text-xs">{student.rollNumber}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(student.addedAt)}
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <RemoveStudentButton
                          classId={detail.id}
                          userId={student.userId}
                          studentName={student.displayName}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>
      </div>
    </>
  );
}
