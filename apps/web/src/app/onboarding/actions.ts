"use server";

import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  academicYears,
  classGroupMembers,
  classGroupOfferings,
  classGroups,
  courseEnrollments,
  courseFaculty,
  courseOfferings,
  courses,
  departments,
  institutions,
  semesters,
  userProfiles,
  userRoles,
  users,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { createInvitation } from "@/lib/services/invitations";
import type { ActionResult } from "@/server/errors";

async function requireOnboardingUser() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/onboarding");
  }
  return user;
}

// -------------------------------------------------------------
// Step 1: Branches (Departments)
// -------------------------------------------------------------
const branchSchema = z.object({
  branches: z
    .array(
      z.object({
        name: z.string().min(2, "Branch name is required"),
        code: z.string().min(1, "Branch code is required").max(10),
      }),
    )
    .min(1, "Add at least one branch"),
});

export async function saveBranchesAction(data: { name: string; code: string }[]): Promise<ActionResult> {
  const user = await requireOnboardingUser();
  const parsed = branchSchema.safeParse({ branches: data });
  if (!parsed.success) {
    return { ok: false, error: "Please enter valid branch names and codes." };
  }

  for (const b of parsed.data.branches) {
    const code = b.code.toUpperCase().trim();
    const name = b.name.trim();

    // Upsert or insert branch
    await db
      .insert(departments)
      .values({
        institutionId: user.institutionId,
        name,
        code,
      })
      .onConflictDoNothing();
  }

  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "onboarding.save_branches",
    entityType: "institution",
    entityId: user.institutionId,
    metadata: { count: parsed.data.branches.length },
  });

  return { ok: true, message: "Branches saved successfully." };
}

// -------------------------------------------------------------
// Step 2: Academic Year & Semesters
// -------------------------------------------------------------
const academicYearSchema = z.object({
  label: z.string().min(4, "e.g. 2025-2026"),
  startsOn: z.string().min(10, "Start date required"),
  endsOn: z.string().min(10, "End date required"),
  semesterCount: z.coerce.number().int().min(1).max(12).default(8),
});

export async function saveAcademicYearAction(formData: FormData): Promise<ActionResult> {
  const user = await requireOnboardingUser();
  const raw = Object.fromEntries(formData);
  const parsed = academicYearSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Check academic year fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const { label, startsOn, endsOn, semesterCount } = parsed.data;

  // Insert or find academic year
  let [ay] = await db
    .select()
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, user.institutionId), eq(academicYears.label, label.trim())))
    .limit(1);

  if (!ay) {
    [ay] = await db
      .insert(academicYears)
      .values({
        institutionId: user.institutionId,
        label: label.trim(),
        startsOn,
        endsOn,
        isCurrent: true,
      })
      .returning();
  }

  // Create semesters (1..semesterCount)
  for (let num = 1; num <= semesterCount; num++) {
    await db
      .insert(semesters)
      .values({
        academicYearId: ay.id,
        number: num,
        name: `Semester ${num}`,
      })
      .onConflictDoNothing();
  }

  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "onboarding.save_academic_year",
    entityType: "academic_year",
    entityId: ay.id,
    metadata: { label, semesterCount },
  });

  return { ok: true, message: "Academic year and semesters configured." };
}

// -------------------------------------------------------------
// Step 3: Invite Teachers & Import Students CSV
// -------------------------------------------------------------
export async function inviteMembersAction(data: {
  teachers: { email: string; departmentId?: string }[];
  students: {
    name: string;
    email: string;
    rollNumber?: string;
    branchCode?: string;
    semester?: number;
    section?: string;
  }[];
}): Promise<ActionResult<{ invitedTeachers: number; importedStudents: number }>> {
  const user = await requireOnboardingUser();

  let teacherCount = 0;
  for (const t of data.teachers) {
    const email = t.email.trim().toLowerCase();
    if (email && email.includes("@")) {
      try {
        await createInvitation({
          institutionId: user.institutionId,
          invitedById: user.id,
          email,
          roleKey: "faculty",
          departmentId: t.departmentId || null,
        });
        teacherCount++;
      } catch {
        // Skip duplicate or conflicting invitations cleanly
      }
    }
  }

  let studentCount = 0;
  for (const s of data.students) {
    const email = s.email.trim().toLowerCase();
    if (email && email.includes("@")) {
      try {
        let departmentId: string | null = null;
        if (s.branchCode) {
          const [dept] = await db
            .select({ id: departments.id })
            .from(departments)
            .where(
              and(
                eq(departments.institutionId, user.institutionId),
                eq(departments.code, s.branchCode.toUpperCase().trim()),
              ),
            )
            .limit(1);
          if (dept) departmentId = dept.id;
        }

        await createInvitation({
          institutionId: user.institutionId,
          invitedById: user.id,
          email,
          roleKey: "student",
          departmentId,
        });
        studentCount++;
      } catch {
        // Skip duplicate
      }
    }
  }

  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "onboarding.invite_members",
    entityType: "institution",
    entityId: user.institutionId,
    metadata: { teacherCount, studentCount },
  });

  return {
    ok: true,
    data: { invitedTeachers: teacherCount, importedStudents: studentCount },
    message: `Invited ${teacherCount} teachers and ${studentCount} students.`,
  };
}

// -------------------------------------------------------------
// Step 4: First Course & Class Group
// -------------------------------------------------------------
const firstCourseClassSchema = z.object({
  courseCode: z.string().min(2, "e.g. CS201"),
  courseTitle: z.string().min(3, "e.g. Data Structures and Algorithms"),
  departmentId: z.string().uuid("Select a branch"),
  semesterNumber: z.coerce.number().int().min(1).max(12).default(1),
  section: z.string().min(1).default("A"),
  className: z.string().min(2, "e.g. CSE · Sem 1 · Sec A"),
});

export async function saveFirstCourseAndClassAction(formData: FormData): Promise<ActionResult> {
  const user = await requireOnboardingUser();
  const raw = Object.fromEntries(formData);
  const parsed = firstCourseClassSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Check the course and class details.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const { courseCode, courseTitle, departmentId, semesterNumber, section, className } = parsed.data;

  // 1. Create or get Course
  let [course] = await db
    .select()
    .from(courses)
    .where(and(eq(courses.institutionId, user.institutionId), eq(courses.code, courseCode.toUpperCase().trim())))
    .limit(1);

  if (!course) {
    [course] = await db
      .insert(courses)
      .values({
        institutionId: user.institutionId,
        departmentId,
        code: courseCode.toUpperCase().trim(),
        title: courseTitle.trim(),
        createdById: user.id,
      })
      .returning();
  }

  // 2. Find semester record
  const [currentYear] = await db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, user.institutionId), eq(academicYears.isCurrent, true)))
    .limit(1);

  let semesterId: string | null = null;
  if (currentYear) {
    const [sem] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(and(eq(semesters.academicYearId, currentYear.id), eq(semesters.number, semesterNumber)))
      .limit(1);
    if (sem) semesterId = sem.id;
  }

  // 3. Create course offering if semester exists
  let offeringId: string | null = null;
  if (semesterId) {
    let [offering] = await db
      .select()
      .from(courseOfferings)
      .where(
        and(
          eq(courseOfferings.courseId, course.id),
          eq(courseOfferings.semesterId, semesterId),
          eq(courseOfferings.section, section.toUpperCase().trim()),
        ),
      )
      .limit(1);

    if (!offering) {
      [offering] = await db
        .insert(courseOfferings)
        .values({
          courseId: course.id,
          semesterId,
          section: section.toUpperCase().trim(),
          status: "active",
        })
        .returning();
    }
    offeringId = offering.id;
  }

  // 4. Create class group
  const [classGroup] = await db
    .insert(classGroups)
    .values({
      institutionId: user.institutionId,
      departmentId,
      academicYearId: currentYear?.id ?? null,
      semesterNumber,
      section: section.toUpperCase().trim(),
      name: className.trim(),
      advisorId: user.id,
    })
    .onConflictDoNothing()
    .returning();

  // 5. Link class group to course offering
  const finalGroupId = classGroup?.id;
  if (finalGroupId && offeringId) {
    await db
      .insert(classGroupOfferings)
      .values({
        groupId: finalGroupId,
        offeringId,
      })
      .onConflictDoNothing();
  }

  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "onboarding.save_first_course_class",
    entityType: "course",
    entityId: course.id,
    metadata: { courseCode, className },
  });

  return { ok: true, message: "Course and class created and linked." };
}

// -------------------------------------------------------------
// Step 5: Finish Onboarding
// -------------------------------------------------------------
export async function finishOnboardingAction() {
  const user = await requireOnboardingUser();
  await audit({
    institutionId: user.institutionId,
    actorId: user.id,
    action: "onboarding.complete",
    entityType: "institution",
    entityId: user.institutionId,
  });

  redirect("/admin");
}
