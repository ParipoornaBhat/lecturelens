import { NotebookText } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { StudentLectureList } from "@/components/student/lecture-list";
import { isEnrolled, requirePagePermission } from "@/server/authz";
import { listEnrolledOfferings } from "@/server/services/courses";
import { publishedLecturesForStudent } from "@/server/services/learning";

export default function StudentCoursePage({ params }: PageProps<"/student/courses/[offeringId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Course params={params} />
    </Suspense>
  );
}

async function Course({ params }: { params: PageProps<"/student/courses/[offeringId]">["params"] }) {
  const user = await requirePagePermission("learning.access");
  const { offeringId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(offeringId) || !(await isEnrolled(user.id, offeringId))) notFound();
  const [course] = (await listEnrolledOfferings(user)).filter((c) => c.offeringId === offeringId);
  if (!course) notFound();
  const lectures = await publishedLecturesForStudent(user.id, { offeringId });
  return (
    <>
      <PageHeader back={{ href: "/student/courses", label: "My courses" }} eyebrow={<span className="font-mono">{course.code} · Section {course.section}</span>} title={course.title} description={course.description ?? undefined} />
      {lectures.length === 0 ? (
        <EmptyState icon={NotebookText} title="No published lectures yet" description="Only material your teachers have reviewed and sent appears here. Drafts are never visible to students." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <StudentLectureList rows={lectures} showCourse={false} />
        </div>
      )}
    </>
  );
}
