import "server-only";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  courseEnrollments,
  courseFaculty,
  courseOfferings,
  courses,
  courseUnits,
  departments,
  learningOutcomes,
  lectureSessions,
  semesters,
  subjects,
  userProfiles,
  users,
} from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { can } from "../authz";
import { notFound } from "../errors";

const lectureCount = sql<number>`(select count(*)::int from ${lectureSessions} where ${lectureSessions.offeringId} = ${courseOfferings.id} and ${lectureSessions.deletedAt} is null)`;
const studentCount = sql<number>`(select count(*)::int from ${courseEnrollments} where ${courseEnrollments.offeringId} = ${courseOfferings.id} and ${courseEnrollments.status} = 'active')`;

function offeringSelect() {
  return {
    offeringId: courseOfferings.id,
    section: courseOfferings.section,
    status: courseOfferings.status,
    courseId: courses.id,
    code: courses.code,
    title: courses.title,
    description: courses.description,
    credits: courses.credits,
    semesterId: semesters.id,
    semesterName: semesters.name,
    departmentName: departments.name,
    lectures: lectureCount,
    students: studentCount,
  };
}

/** Offerings the user teaches (or all offerings for course managers). */
export async function listTeachingOfferings(user: AuthUser) {
  const q = db
    .select({ ...offeringSelect(), staffRole: courseFaculty.role })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .innerJoin(courseFaculty, and(eq(courseFaculty.offeringId, courseOfferings.id), eq(courseFaculty.userId, user.id)))
    .where(eq(courses.institutionId, user.institutionId))
    .orderBy(asc(courses.code));
  return q;
}

/** Offerings a student is enrolled in. */
export async function listEnrolledOfferings(user: AuthUser) {
  return db
    .select(offeringSelect())
    .from(courseEnrollments)
    .innerJoin(courseOfferings, eq(courseOfferings.id, courseEnrollments.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .where(and(eq(courseEnrollments.userId, user.id), eq(courseEnrollments.status, "active"), eq(courses.institutionId, user.institutionId)))
    .orderBy(asc(courses.code));
}

/** Offering detail for staff. Throws NOT_FOUND for users without access. */
export async function getOfferingForStaff(user: AuthUser, offeringId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(offeringId)) throw notFound("Course");
  const [row] = await db
    .select(offeringSelect())
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .where(and(eq(courseOfferings.id, offeringId), eq(courses.institutionId, user.institutionId)));
  if (!row) throw notFound("Course");

  const staff = await db
    .select({ userId: courseFaculty.userId, role: courseFaculty.role, name: userProfiles.displayName, email: users.email, canReviewNotes: courseFaculty.canReviewNotes })
    .from(courseFaculty)
    .innerJoin(users, eq(users.id, courseFaculty.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(courseFaculty.offeringId, offeringId));
  const me = staff.find((s) => s.userId === user.id);
  if (!me && !can(user, "courses.manage")) throw notFound("Course");

  const [units, outcomes, subjectRows] = await Promise.all([
    db.select().from(courseUnits).where(eq(courseUnits.courseId, row.courseId)).orderBy(asc(courseUnits.position)),
    db.select().from(learningOutcomes).where(eq(learningOutcomes.courseId, row.courseId)).orderBy(asc(learningOutcomes.position)),
    db.select().from(subjects).where(eq(subjects.courseId, row.courseId)),
  ]);
  return { ...row, staff, myRole: me?.role ?? "lead", units, outcomes, subjects: subjectRows };
}

export async function unitsForOfferings(offeringIds: string[]) {
  if (!offeringIds.length) return [];
  return db
    .select({ offeringId: courseOfferings.id, unitId: courseUnits.id, title: courseUnits.title, position: courseUnits.position })
    .from(courseUnits)
    .innerJoin(courseOfferings, eq(courseOfferings.courseId, courseUnits.courseId))
    .where(inArray(courseOfferings.id, offeringIds))
    .orderBy(asc(courseUnits.position));
}

export async function enrollmentCount(offeringId: string) {
  const [r] = await db.select({ n: count() }).from(courseEnrollments).where(eq(courseEnrollments.offeringId, offeringId));
  return r.n;
}
