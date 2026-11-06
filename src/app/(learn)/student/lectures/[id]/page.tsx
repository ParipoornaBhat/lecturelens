import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LectureSkeleton, LectureView } from "@/components/student/lecture-view";
import { requirePagePermission } from "@/server/authz";
import { AppError } from "@/server/errors";
import { getStudentLecture, recordView } from "@/server/services/learning";

export default function StudentLecturePage({ params }: PageProps<"/student/lectures/[id]">) {
  return (
    <Suspense fallback={<LectureSkeleton />}>
      <PortalLecture params={params} />
    </Suspense>
  );
}

async function PortalLecture({ params }: { params: PageProps<"/student/lectures/[id]">["params"] }) {
  const user = await requirePagePermission("learning.access");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const access = { lectureId: id, studentId: user.id, via: "portal" as const };
  try {
    const view = await getStudentLecture(access);
    if (!user.impersonator) await recordView(access);
    return <LectureView view={view} />;
  } catch (err) {
    if (err instanceof AppError) notFound();
    throw err;
  }
}
