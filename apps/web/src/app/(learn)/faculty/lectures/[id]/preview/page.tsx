import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LectureSkeleton, LectureView } from "@/components/student/lecture-view";
import { getLectureForUser, requireUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { previewLecture } from "@/server/services/learning";

export default function PreviewPage({ params }: PageProps<"/faculty/lectures/[id]/preview">) {
  return (
    <Suspense fallback={<LectureSkeleton />}>
      <Preview params={params} />
    </Suspense>
  );
}

async function Preview({ params }: { params: PageProps<"/faculty/lectures/[id]/preview">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const lecture = await getLectureForUser(user, id, "review").catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <LectureView view={await previewLecture(lecture.id)} />;
}
