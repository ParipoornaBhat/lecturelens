import { BookOpen } from "lucide-react";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { listTeachingOfferings, unitsForOfferings } from "@/server/services/courses";
import { NewLectureForm } from "./new-lecture-form";

export default function NewLecturePage({ searchParams }: PageProps<"/faculty/lectures/new">) {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <NewLecture searchParams={searchParams} />
    </Suspense>
  );
}

async function NewLecture({ searchParams }: { searchParams: PageProps<"/faculty/lectures/new">["searchParams"] }) {
  const user = await requirePagePermission("lectures.capture");
  const sp = await searchParams;
  const offerings = (await listTeachingOfferings(user)).filter((o) => o.staffRole !== "ta");
  const units = await unitsForOfferings(offerings.map((o) => o.offeringId));

  const initialMode =
    typeof sp.mode === "string" && ["live", "recording", "materials"].includes(sp.mode)
      ? (sp.mode as "live" | "recording" | "materials")
      : "live";

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        back={{ href: "/faculty/lectures", label: "Lectures" }}
        title="Add a lecture"
        description="Choose how you'd like to teach or import your material: live class, phone recording, or slides and board photos."
      />
      {offerings.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No courses to teach"
          description="Ask your administrator to assign you to a course section before creating lectures."
        />
      ) : (
        <NewLectureForm
          offerings={offerings.map((o) => ({
            id: o.offeringId,
            label: `${o.code} · ${o.title} — Section ${o.section}`,
            semester: o.semesterName,
          }))}
          units={units}
          defaultOffering={typeof sp.offering === "string" ? sp.offering : offerings[0].offeringId}
          initialMode={initialMode}
        />
      )}
    </div>
  );
}
