import { BookOpen, Presentation, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { listTeachingOfferings } from "@/server/services/courses";

export default function FacultyCoursesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Courses />
    </Suspense>
  );
}

const ROLE = { lead: "Lead faculty", faculty: "Faculty", ta: "Teaching assistant" } as const;

async function Courses() {
  const user = await requirePagePermission("lectures.review");
  const offerings = await listTeachingOfferings(user);
  return (
    <>
      <PageHeader title="My courses" description="Course sections you teach or assist this year." />
      {offerings.length === 0 ? (
        <EmptyState icon={BookOpen} title="No course assignments" description="An administrator needs to assign you to a course section before you can capture lectures." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {offerings.map((o) => (
            <Link key={o.offeringId} href={`/faculty/courses/${o.offeringId}`} className="group flex flex-col rounded-xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-md bg-accent px-2 py-0.5 font-mono text-xs font-medium text-accent-foreground">{o.code}</span>
                <span className="text-xs text-muted-foreground">{ROLE[o.staffRole]}</span>
              </div>
              <h3 className="mt-3 font-medium group-hover:text-primary">{o.title}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{o.description}</p>
              <div className="mt-auto flex items-center gap-4 pt-5 text-xs text-muted-foreground">
                <span>Section {o.section} · {o.semesterName}</span>
              </div>
              <div className="mt-3 flex gap-4 border-t pt-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><Users className="size-3.5" /> {o.students} students</span>
                <span className="flex items-center gap-1.5"><Presentation className="size-3.5" /> {o.lectures} lectures</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
