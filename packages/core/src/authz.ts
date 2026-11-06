import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@lecturelens/db";
import { courseEnrollments, courseFaculty, courseOfferings, courses, lectureSessions, userProfiles } from "@lecturelens/db/schema";
import { getCurrentUser, type AuthUser } from "./auth/session";
import type { Permission } from "./permissions";
import { AppError, forbidden, notFound } from "./errors";

export const can = (user: AuthUser, permission: Permission) => user.permissions.includes(permission);
export const isHod = (user: AuthUser) => user.roles.includes("hod");
export const isAdmin = (user: AuthUser) => user.roles.includes("admin") || can(user, "platform.admin");

/** Get the branch/department ID assigned to a user's profile. */
export async function getUserDepartment(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ departmentId: userProfiles.departmentId })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  return row?.departmentId ?? null;
}

/**
 * Returns the branch/department ID scope for the user:
 * - If admin, returns null (unrestricted scope across the whole institution).
 * - If HoD, returns the user's assigned department ID.
 */
export async function getScopedDepartmentId(user: AuthUser): Promise<string | null> {
  if (isAdmin(user)) return null;
  if (isHod(user)) {
    return getUserDepartment(user.id);
  }
  return null;
}

/**
 * Asserts that the target department/branch is within the user's scope.
 * Admins can access any department. HoD can only access their own department.
 */
export async function assertDepartmentScope(user: AuthUser, departmentId: string | null | undefined): Promise<void> {
  if (isAdmin(user)) return;
  if (isHod(user)) {
    const hodDeptId = await getUserDepartment(user.id);
    if (!hodDeptId || !departmentId || hodDeptId !== departmentId) {
      throw forbidden("You may only view and manage your own branch.");
    }
    return;
  }
}

/** For pages/layouts: redirect to login when signed out. */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For pages: signed in *and* holding a permission, else go to the user's home. */
export async function requirePagePermission(permission: Permission): Promise<AuthUser> {
  const user = await requireUser();
  if (!can(user, permission)) redirect("/access-denied");
  return user;
}

/** For actions and route handlers. */
export async function requireApiUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new AppError("UNAUTHENTICATED", "Please sign in again.");
  return user;
}

export function assertPermission(user: AuthUser, permission: Permission) {
  if (!can(user, permission)) throw forbidden();
}

/** "View as" sessions are strictly read-only: block every state-changing operation. */
export function assertNotImpersonating(user: AuthUser) {
  if (user.impersonator) {
    throw new AppError("FORBIDDEN", `You're viewing as ${user.displayName}. Changes are disabled — return to your own account to make changes.`);
  }
}

export type StaffMembership = { role: "lead" | "faculty" | "ta"; canReviewNotes: boolean; canReviewQuizzes: boolean };

export async function getStaffMembership(userId: string, offeringId: string): Promise<StaffMembership | null> {
  const [row] = await db
    .select({ role: courseFaculty.role, canReviewNotes: courseFaculty.canReviewNotes, canReviewQuizzes: courseFaculty.canReviewQuizzes })
    .from(courseFaculty)
    .where(and(eq(courseFaculty.userId, userId), eq(courseFaculty.offeringId, offeringId)))
    .limit(1);
  return row ?? null;
}

export async function isEnrolled(userId: string, offeringId: string) {
  const [row] = await db
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.userId, userId),
        eq(courseEnrollments.offeringId, offeringId),
        eq(courseEnrollments.status, "active"),
      ),
    )
    .limit(1);
  return !!row;
}

/** Offering must belong to the user's institution. Admin with courses.manage can act on any offering. */
export async function assertOfferingStaff(user: AuthUser, offeringId: string, opts: { allowTa?: boolean } = {}) {
  const [offering] = await db
    .select({ id: courseOfferings.id, institutionId: courses.institutionId, departmentId: courses.departmentId })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(eq(courseOfferings.id, offeringId))
    .limit(1);
  if (!offering || offering.institutionId !== user.institutionId) throw notFound("Course offering");
  if (can(user, "courses.manage")) return { role: "lead", canReviewNotes: true, canReviewQuizzes: true } as const;
  if (isHod(user) && can(user, "classes.manage")) {
    const hodDept = await getUserDepartment(user.id);
    if (hodDept && offering.departmentId === hodDept) {
      return { role: "lead", canReviewNotes: true, canReviewQuizzes: true } as const;
    }
  }
  const membership = await getStaffMembership(user.id, offeringId);
  if (!membership) throw notFound("Course offering");
  if (membership.role === "ta" && !opts.allowTa) throw forbidden("Teaching assistants cannot perform this action.");
  return membership;
}

export type LectureAccessMode = "capture" | "review" | "approve";

/**
 * Load a lecture and verify the caller may act on it. Unauthorized callers get NOT_FOUND
 * (not FORBIDDEN) so lecture ids cannot be probed.
 */
export async function getLectureForUser(user: AuthUser, lectureId: string, mode: LectureAccessMode) {
  if (!/^[0-9a-f-]{36}$/i.test(lectureId)) throw notFound("Lecture");
  const [lecture] = await db
    .select({ lecture: lectureSessions, institutionId: courses.institutionId, departmentId: courses.departmentId })
    .from(lectureSessions)
    .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(eq(lectureSessions.id, lectureId), isNull(lectureSessions.deletedAt)))
    .limit(1);
  if (!lecture || lecture.institutionId !== user.institutionId) throw notFound("Lecture");

  const l = lecture.lecture;
  if (mode === "capture") {
    if (!can(user, "lectures.capture")) throw notFound("Lecture");
    if (l.facultyId === user.id) return l;
    const m = await getStaffMembership(user.id, l.offeringId);
    if (m && m.role !== "ta") return l;
    throw notFound("Lecture");
  }

  // review / approve
  if (can(user, "lectures.approve")) {
    if (isAdmin(user) || can(user, "courses.manage")) return l;
    if (isHod(user)) {
      const hodDeptId = await getUserDepartment(user.id);
      if (hodDeptId && lecture.departmentId === hodDeptId) return l;
    }
  }

  if (!can(user, "lectures.review") && !can(user, "lectures.capture")) throw notFound("Lecture");
  if (l.facultyId === user.id) return l;
  const m = await getStaffMembership(user.id, l.offeringId);
  if (m && (m.role !== "ta" || m.canReviewNotes || m.canReviewQuizzes)) return l;
  throw notFound("Lecture");
}
