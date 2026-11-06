import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import {
  classGroupMembers,
  classGroups,
  courseEnrollments,
  courseOfferings,
  courses,
  departments,
  lectureSessions,
  roles,
  semesters,
  userProfiles,
  userRoles,
  users,
} from "@/db/schema";
import type { AuthUser } from "@/lib/auth/session";
import { assertDepartmentScope, getLectureForUser, getScopedDepartmentId, isHod } from "@lecturelens/core/authz";
import {
  addStudentsToClass,
  createClassGroup,
  getClassDetail,
  importUsersAndClasses,
  linkCourseOfferingToClass,
  listClasses,
  listClassesGroupedByBranch,
  listUsersFiltered,
  removeStudentFromClass,
} from "@lecturelens/core/services/classes";
import { asUser, reseed } from "../helpers";

let admin: AuthUser;
let hod: AuthUser;
let cseDeptId: string;
let eceDeptId: string;

beforeAll(async () => {
  await reseed();
  admin = await asUser("admin@lecturelens.dev");

  const [cse, ece] = await Promise.all([
    db.select().from(departments).where(and(eq(departments.institutionId, admin.institutionId), eq(departments.code, "CSE"))).limit(1),
    db.select().from(departments).where(and(eq(departments.institutionId, admin.institutionId), eq(departments.code, "ECE"))).limit(1),
  ]);
  cseDeptId = cse[0].id;
  eceDeptId = ece[0].id;

  // Ensure HoD role and user exist for testing
  let [hodRole] = await db.select().from(roles).where(eq(roles.key, "hod")).limit(1);
  if (!hodRole) {
    [hodRole] = await db.insert(roles).values({
      key: "hod",
      name: "Head of Department",
      isSystem: true,
    }).returning();
  }

  const [hodUser] = await db.select().from(users).where(sql`lower(${users.email}) = 'hod@lecturelens.dev'`).limit(1);
  if (!hodUser) {
    const [nu] = await db.insert(users).values({
      institutionId: admin.institutionId,
      email: "hod@lecturelens.dev",
    }).returning();
    await db.insert(userProfiles).values({
      userId: nu.id,
      displayName: "Dr. Suresh Kumar",
      departmentId: cseDeptId,
      title: "Head of Department",
    });
    await db.insert(userRoles).values({
      userId: nu.id,
      roleId: hodRole.id,
    });
  } else {
    await db.update(userProfiles).set({ departmentId: cseDeptId }).where(eq(userProfiles.userId, hodUser.id));
    await db.insert(userRoles).values({ userId: hodUser.id, roleId: hodRole.id }).onConflictDoNothing();
  }

  hod = await asUser("hod@lecturelens.dev");
});

afterAll(async () => {
  await closeDb();
});

describe("Class management & enrollment sync", () => {
  it("creates a class group with auto-generated name and links course offerings", async () => {
    // 1. Create a new class group
    const newClass = await createClassGroup(admin.institutionId, {
      departmentId: cseDeptId,
      semesterNumber: 5,
      section: "B",
    });

    expect(newClass.id).toBeDefined();
    expect(newClass.name).toBe("CSE · Sem 5 · B");
    expect(newClass.section).toBe("B");
    expect(newClass.semesterNumber).toBe(5);

    // 2. Fetch available course offering
    const [offering] = await db
      .select({ id: courseOfferings.id })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(courses.institutionId, admin.institutionId))
      .limit(1);

    expect(offering).toBeDefined();

    // 3. Link offering to the empty class
    const linkRes = await linkCourseOfferingToClass(admin.institutionId, newClass.id, offering.id);
    expect(linkRes.enrolledCount).toBe(0);

    // 4. Add a student to the class
    const studentEmail = "sync.student@college.edu";
    const studentRoll = "NB26TEST001";
    const addRes = await addStudentsToClass(admin.institutionId, newClass.id, [
      { name: "Sync Student", email: studentEmail, rollNumber: studentRoll },
    ]);

    expect(addRes.added).toBe(1);

    // Check student user exists and is a class member
    const [studentUser] = await db.select().from(users).where(eq(users.email, studentEmail));
    expect(studentUser).toBeDefined();

    const [memberRow] = await db
      .select()
      .from(classGroupMembers)
      .where(and(eq(classGroupMembers.groupId, newClass.id), eq(classGroupMembers.userId, studentUser.id)));
    expect(memberRow).toBeDefined();

    // 5. VERIFY ENROLLMENT SYNC: student should be automatically enrolled in offering
    const [enrollment] = await db
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.offeringId, offering.id), eq(courseEnrollments.userId, studentUser.id)));
    expect(enrollment).toBeDefined();
    expect(enrollment.status).toBe("active");

    // 6. Link a second course offering to class -> existing student should be enrolled automatically
    const [secondOffering] = await db
      .select({ id: courseOfferings.id })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(and(eq(courses.institutionId, admin.institutionId), sql`${courseOfferings.id} != ${offering.id}`))
      .limit(1);

    if (secondOffering) {
      const linkSecondRes = await linkCourseOfferingToClass(admin.institutionId, newClass.id, secondOffering.id);
      expect(linkSecondRes.enrolledCount).toBe(1);

      const [secondEnrollment] = await db
        .select()
        .from(courseEnrollments)
        .where(and(eq(courseEnrollments.offeringId, secondOffering.id), eq(courseEnrollments.userId, studentUser.id)));
      expect(secondEnrollment).toBeDefined();
      expect(secondEnrollment.status).toBe("active");
    }

    // 7. VERIFY DROPPED ENROLLMENTS ON REMOVAL:
    await removeStudentFromClass(admin.institutionId, newClass.id, studentUser.id);

    const [updatedEnrollment] = await db
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.offeringId, offering.id), eq(courseEnrollments.userId, studentUser.id)));
    expect(updatedEnrollment.status).toBe("dropped");
  });

  it("loads class detail with members and linked courses", async () => {
    const classes = await listClasses(admin.institutionId);
    expect(classes.length).toBeGreaterThan(0);

    const firstClass = classes[0];
    const detail = await getClassDetail(admin.institutionId, firstClass.id);

    expect(detail).not.toBeNull();
    expect(detail!.id).toBe(firstClass.id);
    expect(detail!.departmentName).toBeDefined();
    expect(Array.isArray(detail!.members)).toBe(true);
    expect(Array.isArray(detail!.offerings)).toBe(true);
  });
});

describe("HoD Role & Branch Scoping", () => {
  it("identifies HoD and scopes to their department", async () => {
    expect(isHod(hod)).toBe(true);
    expect(isHod(admin)).toBe(false);

    const hodDept = await getScopedDepartmentId(hod);
    expect(hodDept).toBe(cseDeptId);

    const adminDept = await getScopedDepartmentId(admin);
    expect(adminDept).toBeNull();

    await expect(assertDepartmentScope(hod, cseDeptId)).resolves.toBeUndefined();
    await expect(assertDepartmentScope(hod, eceDeptId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertDepartmentScope(admin, eceDeptId)).resolves.toBeUndefined();
  });

  it("scopes class queries to HoD branch", async () => {
    const allBranches = await listClassesGroupedByBranch(admin.institutionId);
    expect(allBranches.length).toBeGreaterThanOrEqual(2);

    const hodBranches = await listClassesGroupedByBranch(hod.institutionId, { departmentId: cseDeptId });
    expect(hodBranches.length).toBe(1);
    expect(hodBranches[0].id).toBe(cseDeptId);
    expect(hodBranches[0].classes.every((c) => c.departmentId === cseDeptId)).toBe(true);
  });

  it("allows HoD to review and approve lectures in their branch only", async () => {
    const [cseLecture] = await db
      .select({ id: lectureSessions.id })
      .from(lectureSessions)
      .innerJoin(courseOfferings, eq(courseOfferings.id, lectureSessions.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(and(eq(courses.institutionId, admin.institutionId), eq(courses.departmentId, cseDeptId)))
      .limit(1);

    expect(cseLecture).toBeDefined();

    const [hodRole] = await db.select().from(roles).where(eq(roles.key, "hod")).limit(1);
    const { rolePermissions } = await import("@/db/schema");
    await db.insert(rolePermissions).values([
      { roleId: hodRole.id, permission: "lectures.approve" },
      { roleId: hodRole.id, permission: "classes.manage" },
    ]).onConflictDoNothing();

    hod = await asUser("hod@lecturelens.dev");

    const accessed = await getLectureForUser(hod, cseLecture.id, "review");
    expect(accessed.id).toBe(cseLecture.id);

    const [eceCourse] = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.institutionId, admin.institutionId), eq(courses.departmentId, eceDeptId)))
      .limit(1);

    if (eceCourse) {
      const [sem] = await db.select({ id: semesters.id }).from(semesters).limit(1);
      const [eceOffering] = await db
        .insert(courseOfferings)
        .values({ courseId: eceCourse.id, semesterId: sem.id, section: "Z" })
        .returning();

      const [eceLecture] = await db
        .insert(lectureSessions)
        .values({
          offeringId: eceOffering.id,
          title: "ECE Test Lecture",
          facultyId: admin.id,
        })
        .returning();

      await expect(getLectureForUser(hod, eceLecture.id, "review")).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
  });

  it("filters people list by branch for HoD", async () => {
    const hodUsers = await listUsersFiltered(hod.institutionId, {
      isHod: true,
      hodDepartmentId: cseDeptId,
    });

    expect(hodUsers.rows.length).toBeGreaterThan(0);
    expect(hodUsers.rows.every((u) => u.departmentId === cseDeptId || !u.departmentId)).toBe(true);
  });
});

describe("CSV Import with branch, semester and section", () => {
  it("creates class, adds student, and enrolls in linked courses from CSV", async () => {
    const csv = `name,usn,email,branch,semester,section
Kiran Kumar,NB26CS901,kiran.kumar@college.edu,CSE,6,A
Sneha Reddy,NB26CS902,sneha.reddy@college.edu,CSE,6,A`;

    const res = await importUsersAndClasses({
      institutionId: admin.institutionId,
      kind: "students",
      text: csv,
    });

    expect(res.created).toBe(2);
    expect(res.classesCreated).toBe(1);
    expect(res.skipped).toHaveLength(0);

    const [createdClass] = await db
      .select()
      .from(classGroups)
      .where(
        and(
          eq(classGroups.institutionId, admin.institutionId),
          eq(classGroups.departmentId, cseDeptId),
          eq(classGroups.semesterNumber, 6),
          eq(classGroups.section, "A"),
        ),
      );

    expect(createdClass).toBeDefined();
    expect(createdClass.name).toBe("CSE · Sem 6 · A");

    const [offering] = await db
      .select({ id: courseOfferings.id })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(courses.institutionId, admin.institutionId))
      .limit(1);

    await linkCourseOfferingToClass(admin.institutionId, createdClass.id, offering.id);

    const csvSecond = `name,usn,email,branch,semester,section
Ramesh Rao,NB26CS903,ramesh.rao@college.edu,CSE,6,A`;

    const res2 = await importUsersAndClasses({
      institutionId: admin.institutionId,
      kind: "students",
      text: csvSecond,
    });

    expect(res2.created).toBe(1);
    expect(res2.classesCreated).toBe(0);
    expect(res2.enrolled).toBe(1);

    const [ramesh] = await db.select().from(users).where(eq(users.email, "ramesh.rao@college.edu"));
    expect(ramesh).toBeDefined();

    const [enr] = await db
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.offeringId, offering.id), eq(courseEnrollments.userId, ramesh.id)));
    expect(enr).toBeDefined();
    expect(enr.status).toBe("active");
  });

  it("enforces HoD branch restriction on CSV import", async () => {
    const csv = `name,usn,email,branch,semester,section
Amit Shah,NB26EC901,amit.shah@college.edu,ECE,4,A
Pooja Hegde,NB26CS904,pooja.hegde@college.edu,CSE,4,A`;

    const res = await importUsersAndClasses({
      institutionId: hod.institutionId,
      kind: "students",
      text: csv,
      scopedDepartmentId: cseDeptId,
    });

    expect(res.skipped.some((s) => s.includes("cannot import student outside your branch"))).toBe(true);
    expect(res.created).toBe(1);

    const [pooja] = await db.select().from(users).where(eq(users.email, "pooja.hegde@college.edu"));
    expect(pooja).toBeDefined();

    const [amit] = await db.select().from(users).where(eq(users.email, "amit.shah@college.edu"));
    expect(amit).toBeUndefined();
  });
});
