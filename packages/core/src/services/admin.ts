import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertWithinLimits } from "./limits";
import {
  academicYears,
  aiGenerationRuns,
  auditLogs,
  backgroundJobs,
  courseEnrollments,
  courseFaculty,
  courseOfferings,
  courses,
  courseUnits,
  departments,
  fileAssets,
  learningOutcomes,
  lectureSessions,
  programmes,
  rolePermissions,
  roles,
  semesters,
  sessions,
  systemSettings,
  userProfiles,
  userRoles,
  users,
} from "@lecturelens/db/schema";

export async function adminOverview(institutionId: string) {
  const [roleCounts, [courseN], [offeringN], [lectureN], [storage], [failedJobs], aiRuns, [activeUsers], recentAudit] = await Promise.all([
    db
      .select({ key: roles.key, n: count() })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(eq(users.institutionId, institutionId))
      .groupBy(roles.key),
    db.select({ n: count() }).from(courses).where(eq(courses.institutionId, institutionId)),
    db.select({ n: count() }).from(courseOfferings).innerJoin(courses, eq(courses.id, courseOfferings.courseId)).where(eq(courses.institutionId, institutionId)),
    db
      .select({ n: count(), ms: sql<number>`coalesce(sum(${lectureSessions.activeMs}),0)::bigint` })
      .from(lectureSessions)
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(courses.institutionId, institutionId)),
    db
      .select({ bytes: sql<number>`coalesce(sum(${fileAssets.sizeBytes}),0)::bigint`, n: count() })
      .from(fileAssets)
      .where(and(eq(fileAssets.institutionId, institutionId), sql`${fileAssets.deletedAt} is null`)),
    db.select({ n: count() }).from(backgroundJobs).where(eq(backgroundJobs.status, "failed")),
    db
      .select({ task: aiGenerationRuns.task, status: aiGenerationRuns.status, n: count() })
      .from(aiGenerationRuns)
      .groupBy(aiGenerationRuns.task, aiGenerationRuns.status),
    db
      .select({ n: sql<number>`count(distinct ${sessions.userId})::int` })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(users.institutionId, institutionId), sql`${sessions.lastSeenAt} > now() - interval '7 days'`)),
    listAudit(institutionId, { pageSize: 8 }),
  ]);
  return {
    roles: Object.fromEntries(roleCounts.map((r) => [r.key, r.n])) as Partial<Record<string, number>>,
    courses: courseN.n,
    offerings: offeringN.n,
    lectures: lectureN.n,
    lectureMs: Number(lectureN.ms),
    storageBytes: Number(storage.bytes),
    files: storage.n,
    failedJobs: failedJobs.n,
    aiRuns,
    activeUsers7d: activeUsers.n,
    recentAudit: recentAudit.rows,
  };
}

export async function institutionStructure(institutionId: string) {
  const [deps, progs, years, sems] = await Promise.all([
    db.select().from(departments).where(eq(departments.institutionId, institutionId)).orderBy(asc(departments.name)),
    db
      .select({ p: programmes, deptName: departments.name })
      .from(programmes)
      .innerJoin(departments, eq(departments.id, programmes.departmentId))
      .where(eq(departments.institutionId, institutionId))
      .orderBy(asc(programmes.name)),
    db.select().from(academicYears).where(eq(academicYears.institutionId, institutionId)).orderBy(desc(academicYears.startsOn)),
    db
      .select({ s: semesters })
      .from(semesters)
      .innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId))
      .where(eq(academicYears.institutionId, institutionId))
      .orderBy(asc(semesters.number)),
  ]);
  return {
    departments: deps,
    programmes: progs.map((r) => ({ ...r.p, departmentName: r.deptName })),
    years: years.map((y) => ({ ...y, semesters: sems.map((s) => s.s).filter((s) => s.academicYearId === y.id) })),
  };
}

export async function listCoursesAdmin(institutionId: string, q?: string) {
  return db
    .select({
      id: courses.id,
      code: courses.code,
      title: courses.title,
      description: courses.description,
      credits: courses.credits,
      departmentId: courses.departmentId,
      programmeId: courses.programmeId,
      departmentName: departments.name,
      programmeName: programmes.name,
      offerings: sql<number>`(select count(*)::int from ${courseOfferings} where ${courseOfferings.courseId} = ${courses.id})`,
      students: sql<number>`(select count(*)::int from ${courseEnrollments} e join ${courseOfferings} o on o.id = e.offering_id where o.course_id = ${courses.id} and e.status = 'active')`,
    })
    .from(courses)
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .leftJoin(programmes, eq(programmes.id, courses.programmeId))
    .where(and(eq(courses.institutionId, institutionId), q ? or(ilike(courses.code, `%${q}%`), ilike(courses.title, `%${q}%`)) : undefined))
    .orderBy(asc(courses.code));
}

export async function courseDetailAdmin(institutionId: string, courseId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(courseId)) return null;
  const [course] = await db
    .select({ c: courses, departmentName: departments.name, programmeName: programmes.name })
    .from(courses)
    .leftJoin(departments, eq(departments.id, courses.departmentId))
    .leftJoin(programmes, eq(programmes.id, courses.programmeId))
    .where(and(eq(courses.id, courseId), eq(courses.institutionId, institutionId)));
  if (!course) return null;
  const [units, outcomes, offerings] = await Promise.all([
    db.select().from(courseUnits).where(eq(courseUnits.courseId, courseId)).orderBy(asc(courseUnits.position)),
    db.select().from(learningOutcomes).where(eq(learningOutcomes.courseId, courseId)).orderBy(asc(learningOutcomes.position)),
    db
      .select({ o: courseOfferings, semesterName: semesters.name })
      .from(courseOfferings)
      .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
      .where(eq(courseOfferings.courseId, courseId))
      .orderBy(asc(courseOfferings.section)),
  ]);
  const offeringIds = offerings.map((o) => o.o.id);
  const [staff, students] = offeringIds.length
    ? await Promise.all([
        db
          .select({ offeringId: courseFaculty.offeringId, userId: users.id, name: userProfiles.displayName, email: users.email, role: courseFaculty.role, canReviewNotes: courseFaculty.canReviewNotes, canReviewQuizzes: courseFaculty.canReviewQuizzes })
          .from(courseFaculty)
          .innerJoin(users, eq(users.id, courseFaculty.userId))
          .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
          .where(inArray(courseFaculty.offeringId, offeringIds)),
        db
          .select({ offeringId: courseEnrollments.offeringId, userId: users.id, name: userProfiles.displayName, email: users.email, rollNumber: userProfiles.rollNumber })
          .from(courseEnrollments)
          .innerJoin(users, eq(users.id, courseEnrollments.userId))
          .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
          .where(and(inArray(courseEnrollments.offeringId, offeringIds), eq(courseEnrollments.status, "active")))
          .orderBy(asc(userProfiles.displayName)),
      ])
    : [[], []];
  return {
    ...course.c,
    departmentName: course.departmentName,
    programmeName: course.programmeName,
    units,
    outcomes,
    offerings: offerings.map(({ o, semesterName }) => ({
      ...o,
      semesterName,
      staff: staff.filter((s) => s.offeringId === o.id),
      students: students.filter((s) => s.offeringId === o.id),
    })),
  };
}

export async function semesterOptions(institutionId: string) {
  return db
    .select({ id: semesters.id, name: semesters.name, year: academicYears.label, isCurrent: academicYears.isCurrent })
    .from(semesters)
    .innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId))
    .where(eq(academicYears.institutionId, institutionId))
    .orderBy(desc(academicYears.startsOn), asc(semesters.number));
}

export async function listUsersAdmin(institutionId: string, f: { q?: string; role?: string; page?: number }) {
  const pageSize = 25;
  const page = Math.max(1, f.page ?? 1);
  const roleFilter = f.role
    ? sql`exists (select 1 from ${userRoles} ur join ${roles} r on r.id = ur.role_id where ur.user_id = ${users.id} and r.key = ${f.role})`
    : undefined;
  const where = and(
    eq(users.institutionId, institutionId),
    f.q ? or(ilike(users.email, `%${f.q}%`), ilike(userProfiles.displayName, `%${f.q}%`), ilike(userProfiles.rollNumber, `%${f.q}%`)) : undefined,
    roleFilter,
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        name: userProfiles.displayName,
        title: userProfiles.title,
        rollNumber: userProfiles.rollNumber,
        departmentId: userProfiles.departmentId,
        roles: sql<{ key: string; name: string }[]>`coalesce((select json_agg(json_build_object('key', r.key, 'name', r.name) order by r.is_system desc, r.name) from ${userRoles} ur join ${roles} r on r.id = ur.role_id where ur.user_id = ${users.id}), '[]'::json)`,
        isAdmin: sql<boolean>`exists (select 1 from ${userRoles} ur join ${rolePermissions} rp on rp.role_id = ur.role_id where ur.user_id = ${users.id} and rp.permission in ('admin.access','users.manage','roles.manage','users.impersonate'))`,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(where)
      .orderBy(asc(userProfiles.displayName))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(where),
  ]);
  return { rows, total, page, pageSize };
}

export async function staffCandidates(institutionId: string) {
  return db
    .select({ id: users.id, name: userProfiles.displayName, email: users.email, role: roles.key })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(eq(users.institutionId, institutionId), inArray(roles.key, ["faculty", "ta"]), eq(users.status, "active")))
    .orderBy(asc(userProfiles.displayName));
}

const SYSTEM_ORDER = ["admin", "faculty", "ta", "student"];

export async function roleMatrix() {
  const [roleRows, perms, counts] = await Promise.all([
    db.select().from(roles),
    db.select().from(rolePermissions),
    db.select({ roleId: userRoles.roleId, n: count() }).from(userRoles).groupBy(userRoles.roleId),
  ]);
  return roleRows
    .sort((a, b) => (a.isSystem === b.isSystem ? (a.isSystem ? SYSTEM_ORDER.indexOf(a.key) - SYSTEM_ORDER.indexOf(b.key) : a.createdAt.getTime() - b.createdAt.getTime()) : a.isSystem ? -1 : 1))
    .map((r) => ({
      ...r,
      members: counts.find((c) => c.roleId === r.id)?.n ?? 0,
      permissions: perms.filter((p) => p.roleId === r.id).map((p) => p.permission),
    }));
}

export async function roleOptions() {
  const rows = await roleMatrix();
  return rows.map((r) => ({ key: r.key, name: r.name, description: r.description, isSystem: r.isSystem }));
}

export async function listAudit(institutionId: string, f: { page?: number; pageSize?: number; action?: string }) {
  const pageSize = f.pageSize ?? 30;
  const page = Math.max(1, f.page ?? 1);
  const where = and(eq(auditLogs.institutionId, institutionId), f.action ? ilike(auditLogs.action, `${f.action}%`) : undefined);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ a: auditLogs, actorName: userProfiles.displayName, actorEmail: users.email })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .leftJoin(userProfiles, eq(userProfiles.userId, auditLogs.actorId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(auditLogs).where(where),
  ]);
  return { rows: rows.map((r) => ({ ...r.a, actorName: r.actorName, actorEmail: r.actorEmail })), total, page, pageSize };
}

export async function getSettings(institutionId: string) {
  const rows = await db.select().from(systemSettings).where(eq(systemSettings.institutionId, institutionId));
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
}

export async function createUserAdmin(
  institutionId: string,
  input: {
    displayName: string;
    email: string;
    roleKey: string;
    passwordHash: string;
    title?: string | null;
    rollNumber?: string | null;
    departmentId?: string | null;
  },
  actorId?: string,
) {
  await assertWithinLimits(institutionId, "seats", 1);
  const [role] = await db.select().from(roles).where(eq(roles.key, input.roleKey)).limit(1);
  if (!role) throw new AppError("VALIDATION", "That role doesn't exist.");
  return await db.transaction(async (tx) => {
    const [nu] = await tx
      .insert(users)
      .values({ institutionId, email: input.email.toLowerCase().trim(), passwordHash: input.passwordHash })
      .returning();
    await tx.insert(userProfiles).values({
      userId: nu.id,
      displayName: input.displayName,
      title: input.title ?? null,
      rollNumber: input.rollNumber ?? null,
      departmentId: input.departmentId ?? null,
    });
    await tx.insert(userRoles).values({ userId: nu.id, roleId: role.id });
    if (actorId) {
      await audit(
        { institutionId, actorId, action: "user.create", entityType: "user", entityId: nu.id, metadata: { role: input.roleKey } },
        tx,
      );
    }
    return nu;
  });
}

export const createUser = createUserAdmin;
}
