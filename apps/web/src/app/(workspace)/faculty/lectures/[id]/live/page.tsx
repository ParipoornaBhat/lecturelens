import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LectureWorkspace } from "@/components/lecture/workspace";
import { ImpersonationBanner } from "@/components/layout/impersonation-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { courseOfferings, courses } from "@/db/schema";
import { speechToText } from "@/lib/ai/speech-to-text";
import { env } from "@/lib/env";
import { can, getLectureForUser, getStaffMembership, requireUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { getBoard } from "@/server/services/board";
import { lectureClock } from "@/server/services/lectures";

export const metadata: Metadata = { title: "Lecture workspace" };

export default function LiveLecturePage({ params }: PageProps<"/faculty/lectures/[id]/live">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <Workspace params={params} />
    </Suspense>
  );
}

async function Workspace({ params }: { params: PageProps<"/faculty/lectures/[id]/live">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const lecture = await getLectureForUser(user, id, "review").catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const membership = await getStaffMembership(user.id, lecture.offeringId);
  const canCapture = !user.impersonator && can(user, "lectures.capture") && (lecture.facultyId === user.id || (!!membership && membership.role !== "ta"));
  const [[course], board] = await Promise.all([
    db
      .select({ code: courses.code, title: courses.title, section: courseOfferings.section })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(courseOfferings.id, lecture.offeringId)),
    getBoard(lecture.id),
  ]);
  const stt = speechToText();

  return (
    <>
    {user.impersonator && <ImpersonationBanner viewingAs={user.displayName} adminName={user.impersonator.name} />}
    <LectureWorkspace
      lecture={{ id: lecture.id, title: lecture.title, topic: lecture.topic, courseCode: course.code, courseTitle: course.title, section: course.section, offeringId: lecture.offeringId, language: lecture.language }}
      maxPages={env().MAX_BOARD_PAGES}
      initialState={lectureClock(lecture)}
      board={{
        pages: board.pages,
        elements: [
          ...board.strokes.map((s) => ({ ...s, kind: "stroke" as const })),
          ...board.objects.map((o) => ({ ...o, kind: "object" as const })),
        ],
        activePageId: lecture.activePageId,
      }}
      canCapture={canCapture}
      canReview={!user.impersonator && (canCapture || !!membership?.canReviewNotes)}
      sttProvider={{ name: stt.name, isMock: stt.isMock }}
    />
    </>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-dvh flex-col">
      <div className="flex h-14 items-center gap-3 border-b px-3">
        <Skeleton className="h-8 w-8" />
        <Skeleton className="h-6 w-72" />
        <Skeleton className="ml-auto h-8 w-40 rounded-full" />
        <Skeleton className="h-9 w-32" />
      </div>
      <div className="flex flex-1">
        <div className="w-[30%] space-y-3 border-r p-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}
        </div>
        <div className="flex flex-1 items-center justify-center bg-surface p-6">
          <Skeleton className="aspect-video w-full max-w-4xl rounded-xl" />
        </div>
      </div>
    </div>
  );
}
