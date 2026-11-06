import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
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
  programmes,
  rolePermissions,
  roles,
  semesters,
  userProfiles,
  userRoles,
  users,
} from "@lecturelens/db/schema";
import { hashPassword } from "../auth/password";
import { AppError, notFound } from "../errors";
import { assertWithinLimits } from "./limits";

export type ClassSummary = {
  id: string;
  name: string;
  section: string;
  semesterNumber: number;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  programmeId: string | null;
  programmeName: string | null;
  academicYearId: string | null;
  academicYearLabel: string | null;
  advisorId: string | null;
  advisorName: string | null;
  advisorEmail: string | null;
  memberCount: number;
  offerings: Array<{
    id: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    semesterName: string;
  }>;
};

export type BranchWithClasses = {
  id: string;
  name: string;
  code: string;
  classes: ClassSummary[];
};

/** List all classes for an institution, optionally scoped to a single branch (department). */
export async function listClasses(
  institutionId: string,
  opts?: { departmentId?: string | null },
): Promise<ClassSummary[]> {
  const whereConditions = [eq(classGroups.institutionId, institutionId)];
  if (opts?.departmentId) {
    whereConditions.push(eq(classGroups.departmentId, opts.departmentId));
  }

  const rows = await db
    .select({
      id: classGroups.id,
      name: classGroups.name,
      section: classGroups.section,
      semesterNumber: classGroups.semesterNumber,
      departmentId: classGroups.departmentId,
      departmentName: departments.name,
      departmentCode: departments.code,
      programmeId: classGroups.programmeId,
      programmeName: programmes.name,
      academicYearId: classGroups.academicYearId,
      academicYearLabel: academicYears.label,
      advisorId: classGroups.advisorId,
      advisorName: userProfiles.displayName,
      advisorEmail: users.email,
    })
    .from(classGroups)
    .innerJoin(departments, eq(departments.id, classGroups.departmentId))
    .leftJoin(programmes, eq(programmes.id, classGroups.programmeId))
    .leftJoin(academicYears, eq(academicYears.id, classGroups.academicYearId))
    .leftJoin(users, eq(users.id, classGroups.advisorId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(...whereConditions))
    .orderBy(asc(departments.name), asc(classGroups.semesterNumber), asc(classGroups.section));

  if (!rows.length) return [];

  const classIds = rows.map((r) => r.id);

  // Load member counts and linked courses in parallel
  const [memberCounts, linkedOfferings] = await Promise.all([
    db
      .select({ groupId: classGroupMembers.groupId, n: count() })
      .from(classGroupMembers)
      .where(inArray(classGroupMembers.groupId, classIds))
      .groupBy(classGroupMembers.groupId),
    db
      .select({
        groupId: classGroupOfferings.groupId,
        offeringId: courseOfferings.id,
        courseCode: courses.code,
        courseTitle: courses.title,
        section: courseOfferings.section,
        semesterName: semesters.name,
      })
      .from(classGroupOfferings)
      .innerJoin(courseOfferings, eq(courseOfferings.id, classGroupOfferings.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
      .where(inArray(classGroupOfferings.groupId, classIds))
      .orderBy(asc(courses.code), asc(courseOfferings.section)),
  ]);

  const countMap = new Map(memberCounts.map((m) => [m.groupId, m.n]));
  const offeringsMap = new Map<string, ClassSummary["offerings"]>();
  for (const o of linkedOfferings) {
    const list = offeringsMap.get(o.groupId) ?? [];
    list.push({
      id: o.offeringId,
      courseCode: o.courseCode,
      courseTitle: o.courseTitle,
      section: o.section,
      semesterName: o.semesterName,
    });
    offeringsMap.set(o.groupId, list);
  }

  return rows.map((r) => ({
    ...r,
    memberCount: countMap.get(r.id) ?? 0,
    offerings: offeringsMap.get(r.id) ?? [],
  }));
}

/** Group classes by branch (department). */
export async function listClassesGroupedByBranch(
  institutionId: string,
  opts?: { departmentId?: string | null },
): Promise<BranchWithClasses[]> {
  const classes = await listClasses(institutionId, opts);
  const deptWhere = [eq(departments.institutionId, institutionId)];
  if (opts?.departmentId) {
    deptWhere.push(eq(departments.id, opts.departmentId));
  }

  const depts = await db
    .select({ id: departments.id, name: departments.name, code: departments.code })
    .from(departments)
    .where(and(...deptWhere))
    .orderBy(asc(departments.name));

  return depts.map((d) => ({
    ...d,
    classes: classes.filter((c) => c.departmentId === d.id),
  }));
}

export type ClassDetail = {
  id: string;
  name: string;
  section: string;
  semesterNumber: number;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  programmeId: string | null;
  programmeName: string | null;
  academicYearId: string | null;
  academicYearLabel: string | null;
  advisorId: string | null;
  advisorName: string | null;
  advisorEmail: string | null;
  members: Array<{
    userId: string;
    displayName: string;
    email: string;
    rollNumber: string | null;
    addedAt: Date;
  }>;
  offerings: Array<{
    offeringId: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    semesterName: string;
    linkedAt: Date;
    faculty: Array<{ name: string; email: string; role: string }>;
  }>;
};

/** Get full details of a single class group. */
export async function getClassDetail(institutionId: string, classId: string): Promise<ClassDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(classId)) return null;

  const [row] = await db
    .select({
      id: classGroups.id,
      name: classGroups.name,
      section: classGroups.section,
      semesterNumber: classGroups.semesterNumber,
      departmentId: classGroups.departmentId,
      departmentName: departments.name,
      departmentCode: departments.code,
      programmeId: classGroups.programmeId,
      programmeName: programmes.name,
      academicYearId: classGroups.academicYearId,
      academicYearLabel: academicYears.label,
      advisorId: classGroups.advisorId,
      advisorName: userProfiles.displayName,
      advisorEmail: users.email,
    })
    .from(classGroups)
    .innerJoin(departments, eq(departments.id, classGroups.departmentId))
    .leftJoin(programmes, eq(programmes.id, classGroups.programmeId))
    .leftJoin(academicYears, eq(academicYears.id, classGroups.academicYearId))
    .leftJoin(users, eq(users.id, classGroups.advisorId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .limit(1);

  if (!row) return null;

  const [members, offerings] = await Promise.all([
    db
      .select({
        userId: users.id,
        displayName: userProfiles.displayName,
        email: users.email,
        rollNumber: userProfiles.rollNumber,
        addedAt: classGroupMembers.addedAt,
      })
      .from(classGroupMembers)
      .innerJoin(users, eq(users.id, classGroupMembers.userId))
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(classGroupMembers.groupId, classId))
      .orderBy(asc(userProfiles.displayName), asc(users.email)),
    db
      .select({
        offeringId: courseOfferings.id,
        courseId: courses.id,
        courseCode: courses.code,
        courseTitle: courses.title,
        section: courseOfferings.section,
        semesterName: semesters.name,
        linkedAt: classGroupOfferings.linkedAt,
      })
      .from(classGroupOfferings)
      .innerJoin(courseOfferings, eq(courseOfferings.id, classGroupOfferings.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
      .where(eq(classGroupOfferings.groupId, classId))
      .orderBy(asc(courses.code), asc(courseOfferings.section)),
  ]);

  const offeringIds = offerings.map((o) => o.offeringId);
  const facultyRows = offeringIds.length
    ? await db
        .select({
          offeringId: courseFaculty.offeringId,
          name: userProfiles.displayName,
          email: users.email,
          role: courseFaculty.role,
        })
        .from(courseFaculty)
        .innerJoin(users, eq(users.id, courseFaculty.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(inArray(courseFaculty.offeringId, offeringIds))
    : [];

  return {
    ...row,
    members: members.map((m) => ({
      userId: m.userId,
      displayName: m.displayName ?? m.email,
      email: m.email,
      rollNumber: m.rollNumber,
      addedAt: m.addedAt,
    })),
    offerings: offerings.map((o) => ({
      ...o,
      faculty: facultyRows
        .filter((f) => f.offeringId === o.offeringId)
        .map((f) => ({ name: f.name ?? f.email, email: f.email, role: f.role })),
    })),
  };
}

/** Create a new class group. */
export async function createClassGroup(
  institutionId: string,
  input: {
    departmentId: string;
    academicYearId?: string | null;
    programmeId?: string | null;
    semesterNumber: number;
    section: string;
    name?: string;
    advisorId?: string | null;
  },
) {
  const [dept] = await db
    .select({ id: departments.id, code: departments.code })
    .from(departments)
    .where(and(eq(departments.id, input.departmentId), eq(departments.institutionId, institutionId)))
    .limit(1);

  if (!dept) throw notFound("Branch");

  const section = (input.section || "A").trim().toUpperCase();
  const name =
    input.name?.trim() || `${dept.code} · Sem ${input.semesterNumber} · ${section}`;

  const [created] = await db
    .insert(classGroups)
    .values({
      institutionId,
      departmentId: input.departmentId,
      academicYearId: input.academicYearId || null,
      programmeId: input.programmeId || null,
      semesterNumber: input.semesterNumber,
      section,
      name,
      advisorId: input.advisorId || null,
    })
    .returning();

  return created;
}

/** Update class group metadata. */
export async function updateClassGroup(
  institutionId: string,
  classId: string,
  input: {
    name?: string;
    semesterNumber?: number;
    section?: string;
    advisorId?: string | null;
    programmeId?: string | null;
  },
) {
  const updateData: Record<string, unknown> = {};
  if (input.name !== undefined) updateData.name = input.name.trim();
  if (input.semesterNumber !== undefined) updateData.semesterNumber = input.semesterNumber;
  if (input.section !== undefined) updateData.section = input.section.trim().toUpperCase();
  if (input.advisorId !== undefined) updateData.advisorId = input.advisorId || null;
  if (input.programmeId !== undefined) updateData.programmeId = input.programmeId || null;

  const [updated] = await db
    .update(classGroups)
    .set(updateData)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .returning();

  if (!updated) throw notFound("Class");
  return updated;
}

/** Delete a class group and associated links. */
export async function deleteClassGroup(institutionId: string, classId: string) {
  const [deleted] = await db
    .delete(classGroups)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .returning();

  if (!deleted) throw notFound("Class");
  return deleted;
}

/** Assign or remove a class advisor. */
export async function assignClassAdvisor(
  institutionId: string,
  classId: string,
  advisorId: string | null,
) {
  if (advisorId) {
    const [adv] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, advisorId), eq(users.institutionId, institutionId)))
      .limit(1);
    if (!adv) throw notFound("Faculty member");
  }

  const [updated] = await db
    .update(classGroups)
    .set({ advisorId: advisorId || null })
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .returning();

  if (!updated) throw notFound("Class");
  return updated;
}

/**
 * Add students to a class by email or roll number.
 * Automatically enrolls all newly added students in all course offerings linked to this class.
 */
export async function addStudentsToClass(
  institutionId: string,
  classId: string,
  studentInputs: Array<{ email?: string; rollNumber?: string; name?: string }>,
) {
  const [cls] = await db
    .select({ id: classGroups.id, departmentId: classGroups.departmentId })
    .from(classGroups)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .limit(1);

  if (!cls) throw notFound("Class");

  // Get student role
  const [studentRole] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, "student")).limit(1);

  // Get currently linked course offerings
  const linkedOfferings = await db
    .select({ offeringId: classGroupOfferings.offeringId })
    .from(classGroupOfferings)
    .where(eq(classGroupOfferings.groupId, classId));
  const offeringIds = linkedOfferings.map((o) => o.offeringId);

  const report = { added: 0, existing: 0, skipped: [] as string[] };
  const addedUserIds: string[] = [];

  const candidateEmails = Array.from(
    new Set(
      studentInputs
        .map((s) => s.email?.trim().toLowerCase())
        .filter((e): e is string => Boolean(e && e.includes("@"))),
    ),
  );
  if (candidateEmails.length) {
    const existingUsers = await db
      .select({ email: sql<string>`lower(${users.email})` })
      .from(users)
      .where(inArray(sql`lower(${users.email})`, candidateEmails));
    const existingSet = new Set(existingUsers.map((u) => u.email));
    const newCount = candidateEmails.filter((e) => !existingSet.has(e)).length;
    if (newCount > 0) {
      await assertWithinLimits(institutionId, "seats", newCount);
    }
  }

  for (const item of studentInputs) {
    const email = item.email?.trim().toLowerCase();
    const roll = item.rollNumber?.trim();
    const name = item.name?.trim();

    if (!email && !roll) {
      report.skipped.push("Row has neither email nor roll number");
      continue;
    }

    // Try finding existing user by email or roll number
    let userRow: { id: string; institutionId: string } | undefined;
    if (email) {
      const [byEmail] = await db.select({ id: users.id, institutionId: users.institutionId }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
      userRow = byEmail;
    }
    if (!userRow && roll) {
      const [byRoll] = await db
        .select({ id: users.id, institutionId: users.institutionId })
        .from(users)
        .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(and(eq(users.institutionId, institutionId), sql`lower(${userProfiles.rollNumber}) = ${roll.toLowerCase()}`))
        .limit(1);
      userRow = byRoll;
    }

    let userId: string;
    if (userRow) {
      if (userRow.institutionId !== institutionId) {
        report.skipped.push(`${email ?? roll}: belongs to another institution`);
        continue;
      }
      userId = userRow.id;
      // Update profile with department & class group
      await db
        .update(userProfiles)
        .set({
          departmentId: cls.departmentId,
          classGroupId: classId,
          ...(roll ? { rollNumber: roll } : {}),
          ...(name ? { displayName: name } : {}),
        })
        .where(eq(userProfiles.userId, userId));
      report.existing++;
    } else {
      if (!email) {
        report.skipped.push(`${roll}: new user requires an email address`);
        continue;
      }
      const displayName = name || email.split("@")[0];
      const tempHash = await hashPassword(randomBytes(16).toString("hex") + "Aa1!");
      userId = await db.transaction(async (tx) => {
        const [nu] = await tx
          .insert(users)
          .values({ institutionId, email, passwordHash: tempHash })
          .returning();
        await tx.insert(userProfiles).values({
          userId: nu.id,
          displayName,
          rollNumber: roll || null,
          departmentId: cls.departmentId,
          classGroupId: classId,
        });
        if (studentRole) {
          await tx.insert(userRoles).values({ userId: nu.id, roleId: studentRole.id });
        }
        return nu.id;
      });
      report.added++;
    }

    // Add to class_group_members
    await db
      .insert(classGroupMembers)
      .values({ groupId: classId, userId })
      .onConflictDoNothing();

    addedUserIds.push(userId);
  }

  // Automatic course enrollment sync for newly added students
  if (addedUserIds.length && offeringIds.length) {
    const enrollmentsToUpsert = addedUserIds.flatMap((uid) =>
      offeringIds.map((offId) => ({
        offeringId: offId,
        userId: uid,
        status: "active" as const,
      })),
    );

    for (const enr of enrollmentsToUpsert) {
      await db
        .insert(courseEnrollments)
        .values(enr)
        .onConflictDoUpdate({
          target: [courseEnrollments.offeringId, courseEnrollments.userId],
          set: { status: "active" },
        });
    }
  }

  return report;
}

/**
 * Remove a student from a class.
 * Automatically drops the student from all course offerings linked to this class.
 */
export async function removeStudentFromClass(institutionId: string, classId: string, userId: string) {
  const [cls] = await db
    .select({ id: classGroups.id })
    .from(classGroups)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .limit(1);

  if (!cls) throw notFound("Class");

  // Remove member row
  await db
    .delete(classGroupMembers)
    .where(and(eq(classGroupMembers.groupId, classId), eq(classGroupMembers.userId, userId)));

  // If user profile references this class group, clear it
  await db
    .update(userProfiles)
    .set({ classGroupId: null })
    .where(and(eq(userProfiles.userId, userId), eq(userProfiles.classGroupId, classId)));

  // Drop student from course offerings linked to this class
  const linkedOfferings = await db
    .select({ offeringId: classGroupOfferings.offeringId })
    .from(classGroupOfferings)
    .where(eq(classGroupOfferings.groupId, classId));

  if (linkedOfferings.length) {
    const offIds = linkedOfferings.map((o) => o.offeringId);
    await db
      .update(courseEnrollments)
      .set({ status: "dropped" })
      .where(and(eq(courseEnrollments.userId, userId), inArray(courseEnrollments.offeringId, offIds)));
  }

  return { ok: true };
}

/**
 * Link a course offering to a class group.
 * Automatically enrolls every member of the class into the course offering.
 */
export async function linkCourseOfferingToClass(
  institutionId: string,
  classId: string,
  offeringId: string,
) {
  const [cls] = await db
    .select({ id: classGroups.id })
    .from(classGroups)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .limit(1);
  if (!cls) throw notFound("Class");

  // Verify offering belongs to institution
  const [offering] = await db
    .select({ id: courseOfferings.id })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(eq(courseOfferings.id, offeringId), eq(courses.institutionId, institutionId)))
    .limit(1);
  if (!offering) throw notFound("Course offering");

  // Insert link
  await db
    .insert(classGroupOfferings)
    .values({ groupId: classId, offeringId })
    .onConflictDoNothing();

  // Enroll every member of the class into this course offering
  const members = await db
    .select({ userId: classGroupMembers.userId })
    .from(classGroupMembers)
    .where(eq(classGroupMembers.groupId, classId));

  for (const m of members) {
    await db
      .insert(courseEnrollments)
      .values({ offeringId, userId: m.userId, status: "active" })
      .onConflictDoUpdate({
        target: [courseEnrollments.offeringId, courseEnrollments.userId],
        set: { status: "active" },
      });
  }

  return { enrolledCount: members.length };
}

/** Unlink a course offering from a class group. */
export async function unlinkCourseOfferingFromClass(
  institutionId: string,
  classId: string,
  offeringId: string,
) {
  const [cls] = await db
    .select({ id: classGroups.id })
    .from(classGroups)
    .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, institutionId)))
    .limit(1);
  if (!cls) throw notFound("Class");

  await db
    .delete(classGroupOfferings)
    .where(and(eq(classGroupOfferings.groupId, classId), eq(classGroupOfferings.offeringId, offeringId)));

  return { ok: true };
}

/** List course offerings available to be linked to a class. */
export async function listAvailableOfferingsForClass(institutionId: string, classId: string) {
  const linked = await db
    .select({ offeringId: classGroupOfferings.offeringId })
    .from(classGroupOfferings)
    .where(eq(classGroupOfferings.groupId, classId));
  const linkedIds = linked.map((l) => l.offeringId);

  const whereConditions = [eq(courses.institutionId, institutionId)];
  if (linkedIds.length) {
    whereConditions.push(sql`${courseOfferings.id} not in ${linkedIds}`);
  }

  return db
    .select({
      id: courseOfferings.id,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      semesterName: semesters.name,
    })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
    .where(and(...whereConditions))
    .orderBy(asc(courses.code), asc(courseOfferings.section));
}

/** Options for filtering or selecting classes. */
export async function classOptions(institutionId: string, departmentId?: string | null) {
  const where = [eq(classGroups.institutionId, institutionId)];
  if (departmentId) where.push(eq(classGroups.departmentId, departmentId));

  return db
    .select({
      id: classGroups.id,
      name: classGroups.name,
      departmentId: classGroups.departmentId,
      departmentCode: departments.code,
    })
    .from(classGroups)
    .innerJoin(departments, eq(departments.id, classGroups.departmentId))
    .where(and(...where))
    .orderBy(asc(departments.name), asc(classGroups.name));
}

/**
 * Filtered user query for the People page supporting role, branch and class filters,
 * with HoD department scoping.
 */
export async function listUsersFiltered(
  institutionId: string,
  f: {
    q?: string;
    role?: string;
    departmentId?: string;
    classGroupId?: string;
    page?: number;
    pageSize?: number;
    isHod?: boolean;
    hodDepartmentId?: string | null;
  },
) {
  const pageSize = f.pageSize ?? 25;
  const page = Math.max(1, f.page ?? 1);

  // If user is HoD, enforce their department scope
  const targetDeptId = f.isHod ? f.hodDepartmentId : f.departmentId;

  const roleFilter = f.role
    ? sql`exists (select 1 from ${userRoles} ur join ${roles} r on r.id = ur.role_id where ur.user_id = ${users.id} and r.key = ${f.role})`
    : undefined;

  const deptFilter = targetDeptId
    ? sql`(${userProfiles.departmentId} = ${targetDeptId} or exists (select 1 from ${classGroups} cg where cg.id = ${userProfiles.classGroupId} and cg.department_id = ${targetDeptId}))`
    : undefined;

  const classFilter = f.classGroupId
    ? sql`(${userProfiles.classGroupId} = ${f.classGroupId} or exists (select 1 from ${classGroupMembers} cgm where cgm.user_id = ${users.id} and cgm.group_id = ${f.classGroupId}))`
    : undefined;

  const searchFilter = f.q
    ? or(
        ilike(users.email, `%${f.q}%`),
        ilike(userProfiles.displayName, `%${f.q}%`),
        ilike(userProfiles.rollNumber, `%${f.q}%`),
      )
    : undefined;

  const where = and(
    eq(users.institutionId, institutionId),
    searchFilter,
    roleFilter,
    deptFilter,
    classFilter,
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
        departmentName: departments.name,
        classGroupId: userProfiles.classGroupId,
        className: classGroups.name,
        roles: sql<{ key: string; name: string }[]>`coalesce((select json_agg(json_build_object('key', r.key, 'name', r.name) order by r.is_system desc, r.name) from ${userRoles} ur join ${roles} r on r.id = ur.role_id where ur.user_id = ${users.id}), '[]'::json)`,
        isAdmin: sql<boolean>`exists (select 1 from ${userRoles} ur join ${rolePermissions} rp on rp.role_id = ur.role_id where ur.user_id = ${users.id} and rp.permission in ('admin.access','users.manage','roles.manage','users.impersonate'))`,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(departments, eq(departments.id, userProfiles.departmentId))
      .leftJoin(classGroups, eq(classGroups.id, userProfiles.classGroupId))
      .where(where)
      .orderBy(asc(userProfiles.displayName))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(where),
  ]);

  return { rows, total, page, pageSize };
}

/* -------------------------- CSV Import Service ---------------------------- */

function parseCsvGrid(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === "," || c === "\t") {
      row.push(cur.trim());
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim());
      cur = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else {
      cur += c;
    }
  }
  row.push(cur.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export type ImportUsersReport = {
  created: number;
  existing: number;
  enrolled: number;
  classesCreated: number;
  skipped: string[];
};

export async function importUsersAndClasses(opts: {
  institutionId: string;
  kind: "students" | "faculty";
  text: string;
  offeringId?: string | null;
  scopedDepartmentId?: string | null;
}): Promise<ImportUsersReport> {
  const { institutionId, kind, text, offeringId, scopedDepartmentId } = opts;
  const rows = parseCsvGrid(text);
  if (!rows.length) return { created: 0, existing: 0, enrolled: 0, classesCreated: 0, skipped: ["No rows found"] };

  const header = rows[0].map((h) => h.toLowerCase().trim());
  const hasHeader = header.some((h) => /name|email|usn|roll|branch|dept|sem|sec/.test(h));
  const body = hasHeader ? rows.slice(1) : rows;

  const findCol = (keys: string[], fallback: number) => {
    const idx = header.findIndex((h) => keys.some((k) => h.includes(k)));
    return hasHeader && idx >= 0 ? idx : fallback;
  };

  const iName = findCol(["name"], 0);
  const iEmail = findCol(["email", "mail"], kind === "students" ? 2 : 1);
  const iUsn = findCol(["usn", "roll"], 1);
  const iBranch = findCol(["branch", "dept", "department"], 3);
  const iSemester = findCol(["semester", "sem"], 4);
  const iSection = findCol(["section", "sec"], 5);

  const iFacultyDept = findCol(["dept", "department", "branch"], 2);
  const iCourse = findCol(["course", "subject"], 3);
  const iFacultySec = findCol(["section", "sec"], 4);

  const report: ImportUsersReport = {
    created: 0,
    existing: 0,
    enrolled: 0,
    classesCreated: 0,
    skipped: [],
  };

  const roleKey = kind === "students" ? "student" : "faculty";
  const [role] = await db.select().from(roles).where(eq(roles.key, roleKey)).limit(1);

  const deps = await db.select().from(departments).where(eq(departments.institutionId, institutionId));
  const [currentYear] = await db
    .select()
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, institutionId), eq(academicYears.isCurrent, true)))
    .limit(1);

  const tempPasswordHash = await hashPassword(randomBytes(16).toString("hex") + "Aa1!");

  const candidateEmails = Array.from(
    new Set(
      body
        .map((r) => r[iEmail]?.trim().toLowerCase())
        .filter((e): e is string => Boolean(e && e.includes("@"))),
    ),
  );
  if (candidateEmails.length) {
    const existingUsers = await db
      .select({ email: sql<string>`lower(${users.email})` })
      .from(users)
      .where(inArray(sql`lower(${users.email})`, candidateEmails));
    const existingSet = new Set(existingUsers.map((u) => u.email));
    const newCount = candidateEmails.filter((e) => !existingSet.has(e)).length;
    if (newCount > 0) {
      await assertWithinLimits(institutionId, "seats", newCount);
    }
  }

  for (const [idx, r] of body.entries()) {
    const rowNum = idx + (hasHeader ? 2 : 1);
    const name = r[iName]?.trim();
    const email = r[iEmail]?.trim().toLowerCase();

    if (!name || !email || !email.includes("@")) {
      report.skipped.push(`Row ${rowNum}: missing name or valid email address`);
      continue;
    }

    if (kind === "students") {
      const rawBranch = r[iBranch]?.trim();
      const rawSem = r[iSemester]?.trim();
      const rawSec = r[iSection]?.trim() || "A";

      let deptId = scopedDepartmentId;
      if (rawBranch) {
        const matchedDept = deps.find(
          (d) => d.code.toLowerCase() === rawBranch.toLowerCase() || d.name.toLowerCase() === rawBranch.toLowerCase(),
        );
        if (matchedDept) {
          deptId = matchedDept.id;
        } else {
          report.skipped.push(`Row ${rowNum}: branch “${rawBranch}” not found`);
          continue;
        }
      }

      if (scopedDepartmentId && deptId !== scopedDepartmentId) {
        report.skipped.push(`Row ${rowNum}: cannot import student outside your branch`);
        continue;
      }

      // Determine class group if branch & sem are provided
      let targetClassId: string | null = null;
      const semNum = rawSem ? parseInt(rawSem.replace(/\D/g, ""), 10) : NaN;
      if (deptId && !isNaN(semNum) && semNum >= 1) {
        const sec = rawSec.toUpperCase();
        const dept = deps.find((d) => d.id === deptId);
        // Look for existing class group
        const [existingClass] = await db
          .select({ id: classGroups.id })
          .from(classGroups)
          .where(
            and(
              eq(classGroups.institutionId, institutionId),
              eq(classGroups.departmentId, deptId),
              eq(classGroups.semesterNumber, semNum),
              eq(classGroups.section, sec),
            ),
          )
          .limit(1);

        if (existingClass) {
          targetClassId = existingClass.id;
        } else {
          // Create new class group
          const className = `${dept?.code ?? "Branch"} · Sem ${semNum} · ${sec}`;
          const [newCls] = await db
            .insert(classGroups)
            .values({
              institutionId,
              departmentId: deptId,
              academicYearId: currentYear?.id ?? null,
              semesterNumber: semNum,
              section: sec,
              name: className,
            })
            .returning();
          targetClassId = newCls.id;
          report.classesCreated++;
        }
      }

      // Find or create user
      const [existingUser] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
      let userId: string;
      if (existingUser) {
        if (existingUser.institutionId !== institutionId) {
          report.skipped.push(`Row ${rowNum}: ${email} belongs to another institution`);
          continue;
        }
        userId = existingUser.id;
        report.existing++;
        if (role) {
          await db.insert(userRoles).values({ userId, roleId: role.id }).onConflictDoNothing();
        }
        await db
          .update(userProfiles)
          .set({
            ...(r[iUsn] ? { rollNumber: r[iUsn].trim() } : {}),
            ...(deptId ? { departmentId: deptId } : {}),
            ...(targetClassId ? { classGroupId: targetClassId } : {}),
          })
          .where(eq(userProfiles.userId, userId));
      } else {
        userId = await db.transaction(async (tx) => {
          const [nu] = await tx
            .insert(users)
            .values({ institutionId, email, passwordHash: tempPasswordHash })
            .returning();
          await tx.insert(userProfiles).values({
            userId: nu.id,
            displayName: name,
            rollNumber: r[iUsn]?.trim() || null,
            departmentId: deptId || null,
            classGroupId: targetClassId || null,
          });
          if (role) {
            await tx.insert(userRoles).values({ userId: nu.id, roleId: role.id });
          }
          return nu.id;
        });
        report.created++;
      }

      // Link to class group
      if (targetClassId) {
        await db
          .insert(classGroupMembers)
          .values({ groupId: targetClassId, userId })
          .onConflictDoNothing();

        // Auto-enroll in all courses linked to the class
        const linkedOfferings = await db
          .select({ offeringId: classGroupOfferings.offeringId })
          .from(classGroupOfferings)
          .where(eq(classGroupOfferings.groupId, targetClassId));

        for (const lo of linkedOfferings) {
          await db
            .insert(courseEnrollments)
            .values({ offeringId: lo.offeringId, userId, status: "active" })
            .onConflictDoUpdate({
              target: [courseEnrollments.offeringId, courseEnrollments.userId],
              set: { status: "active" },
            });
          report.enrolled++;
        }
      }

      // If specific offering was selected in form, enroll there too
      if (offeringId) {
        await db
          .insert(courseEnrollments)
          .values({ offeringId, userId, status: "active" })
          .onConflictDoUpdate({
            target: [courseEnrollments.offeringId, courseEnrollments.userId],
            set: { status: "active" },
          });
        report.enrolled++;
      }
    } else {
      // Faculty branch & course mapping
      const rawDept = r[iFacultyDept]?.trim();
      const rawCourse = r[iCourse]?.trim();
      const rawSec = r[iFacultySec]?.trim() || "A";

      const dept = deps.find(
        (d) => d.code.toLowerCase() === (rawDept ?? "").toLowerCase() || d.name.toLowerCase() === (rawDept ?? "").toLowerCase(),
      );

      const [existingUser] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
      let userId: string;
      if (existingUser) {
        if (existingUser.institutionId !== institutionId) {
          report.skipped.push(`Row ${rowNum}: ${email} belongs to another institution`);
          continue;
        }
        userId = existingUser.id;
        report.existing++;
        if (role) {
          await db.insert(userRoles).values({ userId, roleId: role.id }).onConflictDoNothing();
        }
        if (dept) {
          await db.update(userProfiles).set({ departmentId: dept.id }).where(eq(userProfiles.userId, userId));
        }
      } else {
        userId = await db.transaction(async (tx) => {
          const [nu] = await tx
            .insert(users)
            .values({ institutionId, email, passwordHash: tempPasswordHash })
            .returning();
          await tx.insert(userProfiles).values({
            userId: nu.id,
            displayName: name,
            departmentId: dept?.id ?? null,
            title: "Faculty",
          });
          if (role) {
            await tx.insert(userRoles).values({ userId: nu.id, roleId: role.id });
          }
          return nu.id;
        });
        report.created++;
      }

      if (rawCourse) {
        const [off] = await db
          .select({ id: courseOfferings.id })
          .from(courseOfferings)
          .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
          .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
          .innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId))
          .where(
            and(
              eq(courses.institutionId, institutionId),
              sql`lower(${courses.code}) = ${rawCourse.toLowerCase()}`,
              eq(courseOfferings.section, rawSec.toUpperCase()),
              eq(academicYears.isCurrent, true),
            ),
          )
          .limit(1);

        if (off) {
          await db
            .insert(courseFaculty)
            .values({ offeringId: off.id, userId, role: "faculty" })
            .onConflictDoNothing();
          report.enrolled++;
        } else {
          report.skipped.push(`${email}: course ${rawCourse} section ${rawSec.toUpperCase()} not found`);
        }
      }
    }
  }

  return report;
}
