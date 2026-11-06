import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  academicYears,
  classGroups,
  courses,
  departments,
  institutions,
  invitations,
  semesters,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { PageSkeleton } from "@/components/layout/page";
import { OnboardingWizard } from "./onboarding-wizard";

export const metadata: Metadata = {
  title: "Onboarding — LectureLens",
  description: "Set up your college branches, academic year, teachers, and classes.",
};

export const instant = false;

export default function OnboardingPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OnboardingContent />
    </Suspense>
  );
}

async function OnboardingContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/onboarding");
  }

  // Load current institution
  const [institution] = await db
    .select({
      id: institutions.id,
      name: institutions.name,
      slug: institutions.slug,
    })
    .from(institutions)
    .where(eq(institutions.id, user.institutionId))
    .limit(1);

  if (!institution) {
    redirect("/login");
  }

  // Load existing records to make wizard resumable
  const [existingDepts, existingYears, existingCourses, existingClasses, [inviteCountRow]] =
    await Promise.all([
      db
        .select({ id: departments.id, name: departments.name, code: departments.code })
        .from(departments)
        .where(eq(departments.institutionId, user.institutionId)),
      db
        .select({
          id: academicYears.id,
          label: academicYears.label,
          startsOn: academicYears.startsOn,
          endsOn: academicYears.endsOn,
        })
        .from(academicYears)
        .where(eq(academicYears.institutionId, user.institutionId)),
      db
        .select({ id: courses.id, code: courses.code, title: courses.title })
        .from(courses)
        .where(eq(courses.institutionId, user.institutionId)),
      db
        .select({ id: classGroups.id, name: classGroups.name, semesterNumber: classGroups.semesterNumber })
        .from(classGroups)
        .where(eq(classGroups.institutionId, user.institutionId)),
      db
        .select({ count: count() })
        .from(invitations)
        .where(eq(invitations.institutionId, user.institutionId)),
    ]);

  let existingSemesters: Array<{ id: string; number: number; name: string }> = [];
  if (existingYears.length > 0 && existingYears[0]?.id) {
    existingSemesters = await db
      .select({ id: semesters.id, number: semesters.number, name: semesters.name })
      .from(semesters)
      .where(eq(semesters.academicYearId, existingYears[0].id));
  }

  // Determine initial step
  let initialStep = 1;
  if (existingDepts.length === 0) {
    initialStep = 1;
  } else if (existingYears.length === 0) {
    initialStep = 2;
  } else if (inviteCountRow.count === 0) {
    initialStep = 3;
  } else if (existingCourses.length === 0 || existingClasses.length === 0) {
    initialStep = 4;
  } else {
    initialStep = 5;
  }

  return (
    <OnboardingWizard
      initial={{
        institution,
        departments: existingDepts,
        academicYears: existingYears,
        semesters: existingSemesters,
        invitationCount: inviteCountRow.count,
        courses: existingCourses,
        classGroups: existingClasses,
        initialStep,
      }}
    />
  );
}
