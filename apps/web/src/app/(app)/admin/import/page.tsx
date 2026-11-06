import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { db } from "@/db";
import { courseOfferings, courses, semesters } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { ImportForms } from "./import-forms";

export default function ImportPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <Import />
    </Suspense>
  );
}

async function Import() {
  const user = await requirePagePermission("users.manage");
  const offerings = await db
    .select({ id: courseOfferings.id, code: courses.code, title: courses.title, section: courseOfferings.section, semester: semesters.name })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .where(eq(courses.institutionId, user.institutionId))
    .orderBy(asc(courses.code), asc(courseOfferings.section));
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Import faculty and class lists"
        description="Load the lists your departments share (CSV or pasted from a spreadsheet). Existing accounts are reused; students don't need passwords — they get each lecture by college email."
      />
      <ImportForms offerings={offerings.map((o) => ({ value: o.id, label: `${o.code} · ${o.title} — Section ${o.section} (${o.semester})` }))} />
    </>
  );
}
