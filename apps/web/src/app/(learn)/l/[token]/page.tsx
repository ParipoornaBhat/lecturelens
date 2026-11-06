import { Link2Off } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LectureSkeleton, LectureView } from "@/components/student/lecture-view";
import { AppError } from "@/server/errors";
import { resolveLinkToken } from "@/server/services/delivery";
import { getStudentLecture, recordView } from "@/server/services/learning";

// Personal links must never leak through the Referer header or be indexed.
export const metadata: Metadata = { title: "Lecture", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function LecturLinkPage({ params }: PageProps<"/l/[token]">) {
  return (
    <Suspense fallback={<LectureSkeleton />}>
      <LinkLecture params={params} />
    </Suspense>
  );
}

async function LinkLecture({ params }: { params: PageProps<"/l/[token]">["params"] }) {
  const { token } = await params;
  await connection(); // link expiry is time-dependent: always resolve at request time
  const access = await resolveLinkToken(token, { recordOpen: true });
  if (!access) return <Unavailable reason="This link is invalid or has expired." />;
  try {
    const view = await getStudentLecture(access);
    await recordView(access);
    return <LectureView view={view} token={token} />;
  } catch (err) {
    if (err instanceof AppError) return <Unavailable reason="This lecture isn't available right now. Your teacher may be updating it." />;
    throw err;
  }
}

function Unavailable({ reason }: { reason: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Link2Off className="size-6" /></span>
      <h1 className="mt-4 text-xl font-semibold">Lecture unavailable</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{reason} If you think this is a mistake, contact your teacher.</p>
    </div>
  );
}

