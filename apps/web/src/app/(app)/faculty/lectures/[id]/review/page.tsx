import { and, count, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/page";
import { db } from "@/db";
import { courseEnrollments, courseOfferings, courses, lectureAccessLinks } from "@/db/schema";
import { can, getLectureForUser, getStaffMembership, requireUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { getReviewGateStatus } from "@/server/services/delivery";
import { latestJob } from "@/server/services/processing";
import { getReviewContent, getStudyAids } from "@/server/services/review";
import { ReviewStudio } from "./review-studio";

export default function ReviewPage({ params }: PageProps<"/faculty/lectures/[id]/review">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Review params={params} />
    </Suspense>
  );
}

async function Review({ params }: { params: PageProps<"/faculty/lectures/[id]/review">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const lecture = await getLectureForUser(user, id, "review").catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const membership = await getStaffMembership(user.id, lecture.offeringId);
  const isOwner = lecture.facultyId === user.id || (membership && membership.role !== "ta");
  const [content, job, [course], [{ enrolled }], [{ sent }], aids, gate] = await Promise.all([
    getReviewContent(lecture.id),
    latestJob(lecture.id),
    db.select({ code: courses.code, title: courses.title, section: courseOfferings.section }).from(courseOfferings).innerJoin(courses, eq(courses.id, courseOfferings.courseId)).where(eq(courseOfferings.id, lecture.offeringId)),
    db.select({ enrolled: count() }).from(courseEnrollments).where(and(eq(courseEnrollments.offeringId, lecture.offeringId), eq(courseEnrollments.status, "active"))),
    db.select({ sent: count() }).from(lectureAccessLinks).where(eq(lectureAccessLinks.sessionId, lecture.id)),
    getStudyAids(lecture.id),
    getReviewGateStatus(lecture.id),
  ]);

  return (
    <ReviewStudio
      lecture={{ id: lecture.id, title: lecture.title, status: lecture.status, sentAt: lecture.sentAt?.toISOString() ?? null, courseCode: course.code, courseTitle: course.title, section: course.section }}
      content={content}
      aids={aids}
      job={job}
      enrolled={enrolled}
      sentCount={sent}
      gate={gate}
      permissions={{
        editNotes: !user.impersonator && (!!isOwner || !!membership?.canReviewNotes),
        editQuiz: !user.impersonator && (!!isOwner || !!membership?.canReviewQuizzes),
        publish: !user.impersonator && !!isOwner && can(user, "content.publish"),
      }}
    />
  );
}
