import { GraduationCap } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { listEnrolledOfferings } from "@/server/services/courses";

export default function StudentCoursesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Courses />
    </Suspense>
  );
}

async function Courses() {
  const user = await requirePagePermission("learning.access");
  const courses = await listEnrolledOfferings(user);
  return (
    <>
      <PageHeader title="My courses" description="Course sections you're enrolled in." />
      {courses.length === 0 ? (
        <EmptyState icon={GraduationCap} title="Not enrolled yet" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => (
            <Link key={c.offeringId} href={`/student/courses/${c.offeringId}`} className="rounded-xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-md">
              <span className="rounded-md bg-accent px-2 py-0.5 font-mono text-xs text-accent-foreground">{c.code}</span>
              <h3 className="mt-3 font-medium">{c.title}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>
              <p className="mt-4 text-xs text-muted-foreground">Section {c.section} · {c.semesterName}</p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
