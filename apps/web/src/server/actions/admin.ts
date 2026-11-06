"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  academicYears,
  courseEnrollments,
  courseFaculty,
  courseOfferings,
  courses,
  courseUnits,
  departments,
  learningOutcomes,
  programmes,
  rolePermissions,
  roles,
  semesters,
  systemSettings,
  userProfiles,
  userRoles,
  users,
} from "@/db/schema";
import { hashPassword, passwordPolicy } from "@/lib/auth/password";
import { invalidateAllSessionsForUser, type AuthUser } from "@/lib/auth/session";
import { isPermission, LOCKED_ADMIN_PERMISSIONS, type Permission, type RoleKey } from "@/lib/permissions";
import { audit } from "../audit";
import { assertNotImpersonating, assertPermission, requireApiUser } from "../authz";
import { AppError, type ActionResult } from "../errors";
import { assertWithinLimits } from "@/lib/services/limits";

type Form = FormData;
const fields = (f: Form) => Object.fromEntries(f);
const optUuid = z.uuid().optional().or(z.literal("")).transform((v) => v || undefined);

/** Run an admin action with permission check + consistent error mapping. */
async function guarded<T extends z.ZodType>(
  permission: Permission,
  schema: T,
  form: Form,
  fn: (user: AuthUser, input: z.infer<T>) => Promise<ActionResult>,
): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, permission);
    const parsed = schema.safeParse(fields(form));
    if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
    return await fn(user, parsed.data);
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") return { ok: false, error: "That already exists — codes and emails must be unique." };
    if (code === "23503") return { ok: false, error: "This item is still in use and can't be removed." };
    console.error(err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Ensure an id belongs to the admin's institution. */
async function assertInInstitution(table: "department" | "programme" | "year" | "semester" | "course" | "offering" | "user", id: string, institutionId: string) {
  const q = {
    department: () => db.select({ i: departments.institutionId }).from(departments).where(eq(departments.id, id)),
    programme: () => db.select({ i: departments.institutionId }).from(programmes).innerJoin(departments, eq(departments.id, programmes.departmentId)).where(eq(programmes.id, id)),
    year: () => db.select({ i: academicYears.institutionId }).from(academicYears).where(eq(academicYears.id, id)),
    semester: () => db.select({ i: academicYears.institutionId }).from(semesters).innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId)).where(eq(semesters.id, id)),
    course: () => db.select({ i: courses.institutionId }).from(courses).where(eq(courses.id, id)),
    offering: () => db.select({ i: courses.institutionId }).from(courseOfferings).innerJoin(courses, eq(courses.id, courseOfferings.courseId)).where(eq(courseOfferings.id, id)),
    user: () => db.select({ i: users.institutionId }).from(users).where(eq(users.id, id)),
  }[table];
  const [row] = await q();
  if (!row || row.i !== institutionId) throw new AppError("NOT_FOUND", `That ${table} was not found.`);
}

const done = (path: string, message: string): ActionResult => {
  revalidatePath(path);
  return { ok: true, message };
};

/* ------------------------------ Institution ------------------------------ */

export async function createDepartmentAction(_p: ActionResult | undefined, form: Form) {
  return guarded("institution.manage", z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(2).max(12).toUpperCase() }), form, async (u, i) => {
    const [d] = await db.insert(departments).values({ institutionId: u.institutionId, ...i }).returning();
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "department.create", entityType: "department", entityId: d.id });
    return done("/admin/structure", `Department “${i.name}” created.`);
  });
}

export async function createProgrammeAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "institution.manage",
    z.object({
      departmentId: z.uuid("Choose a department"),
      name: z.string().trim().min(2).max(160),
      code: z.string().trim().min(2).max(12).toUpperCase(),
      level: z.enum(["undergraduate", "postgraduate", "doctoral", "diploma"]),
      durationYears: z.coerce.number().int().min(1).max(8).optional(),
    }),
    form,
    async (u, i) => {
      await assertInInstitution("department", i.departmentId, u.institutionId);
      const [p] = await db.insert(programmes).values(i).returning();
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "programme.create", entityType: "programme", entityId: p.id });
      return done("/admin/structure", `Programme “${i.name}” created.`);
    },
  );
}

export async function createAcademicYearAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "institution.manage",
    z
      .object({
        label: z.string().trim().min(4).max(20),
        startsOn: z.iso.date("Pick a start date"),
        endsOn: z.iso.date("Pick an end date"),
        isCurrent: z.string().optional().transform((v) => v === "on"),
        semesterCount: z.coerce.number().int().min(1).max(4).default(2),
      })
      .refine((v) => v.endsOn > v.startsOn, { path: ["endsOn"], message: "End must be after start" }),
    form,
    async (u, i) => {
      await db.transaction(async (tx) => {
        if (i.isCurrent) await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.institutionId, u.institutionId));
        const [y] = await tx
          .insert(academicYears)
          .values({ institutionId: u.institutionId, label: i.label, startsOn: i.startsOn, endsOn: i.endsOn, isCurrent: i.isCurrent })
          .returning();
        await tx.insert(semesters).values(Array.from({ length: i.semesterCount }, (_, n) => ({ academicYearId: y.id, name: `Semester ${n + 1} · ${i.label}`, number: n + 1 })));
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "academic_year.create", entityType: "academic_year", entityId: y.id }, tx);
      });
      return done("/admin/structure", `Academic year ${i.label} created with ${i.semesterCount} semesters.`);
    },
  );
}

export async function setCurrentYearAction(yearId: string) {
  const fd = new FormData();
  fd.set("yearId", yearId);
  return guarded("institution.manage", z.object({ yearId: z.uuid() }), fd, async (u, i) => {
    await assertInInstitution("year", i.yearId, u.institutionId);
    await db.transaction(async (tx) => {
      await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.institutionId, u.institutionId));
      await tx.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, i.yearId));
    });
    return done("/admin/structure", "Current academic year updated.");
  });
}

/* --------------------------------- Courses -------------------------------- */

export async function createCourseAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "courses.manage",
    z.object({
      code: z.string().trim().min(2).max(16).toUpperCase(),
      title: z.string().trim().min(3).max(200),
      description: z.string().trim().max(2000).optional(),
      credits: z.coerce.number().int().min(0).max(20).optional(),
      departmentId: optUuid,
      programmeId: optUuid,
      units: z.string().optional(),
      outcomes: z.string().optional(),
    }),
    form,
    async (u, i) => {
      if (i.departmentId) await assertInInstitution("department", i.departmentId, u.institutionId);
      if (i.programmeId) await assertInInstitution("programme", i.programmeId, u.institutionId);
      const lines = (s?: string) => (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
      const id = await db.transaction(async (tx) => {
        const [c] = await tx
          .insert(courses)
          .values({ institutionId: u.institutionId, code: i.code, title: i.title, description: i.description || null, credits: i.credits ?? null, departmentId: i.departmentId ?? null, programmeId: i.programmeId ?? null, createdById: u.id })
          .returning();
        const units = lines(i.units);
        if (units.length) await tx.insert(courseUnits).values(units.map((title, position) => ({ courseId: c.id, title, position })));
        const outcomes = lines(i.outcomes);
        if (outcomes.length) await tx.insert(learningOutcomes).values(outcomes.map((description, n) => ({ courseId: c.id, code: `CO${n + 1}`, description, position: n })));
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "course.create", entityType: "course", entityId: c.id }, tx);
        return c.id;
      });
      revalidatePath("/admin/courses");
      void id;
      return { ok: true, message: `Course ${i.code} created.` };
    },
  );
}

export async function createOfferingAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "courses.manage",
    z.object({ courseId: z.uuid(), semesterId: z.uuid("Choose a semester"), section: z.string().trim().min(1).max(8).toUpperCase() }),
    form,
    async (u, i) => {
      await assertInInstitution("course", i.courseId, u.institutionId);
      await assertInInstitution("semester", i.semesterId, u.institutionId);
      const [o] = await db.insert(courseOfferings).values(i).returning();
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.create", entityType: "offering", entityId: o.id });
      return done(`/admin/courses/${i.courseId}`, `Section ${i.section} created.`);
    },
  );
}

export async function addUnitAction(_p: ActionResult | undefined, form: Form) {
  return guarded("courses.manage", z.object({ courseId: z.uuid(), title: z.string().trim().min(2).max(200) }), form, async (u, i) => {
    await assertInInstitution("course", i.courseId, u.institutionId);
    const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${courseUnits.position}) + 1, 0)::int` }).from(courseUnits).where(eq(courseUnits.courseId, i.courseId));
    await db.insert(courseUnits).values({ courseId: i.courseId, title: i.title, position: n });
    return done(`/admin/courses/${i.courseId}`, "Unit added.");
  });
}

export async function assignStaffAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "enrollments.manage",
    z.object({
      courseId: z.uuid(),
      offeringId: z.uuid(),
      userId: z.uuid("Choose a person"),
      role: z.enum(["lead", "faculty", "ta"]),
      canReviewNotes: z.string().optional().transform((v) => v === "on"),
      canReviewQuizzes: z.string().optional().transform((v) => v === "on"),
    }),
    form,
    async (u, i) => {
      await assertInInstitution("offering", i.offeringId, u.institutionId);
      await assertInInstitution("user", i.userId, u.institutionId);
      const allowedRoles: RoleKey[] = i.role === "ta" ? ["ta", "faculty"] : ["faculty"];
      const [hasRole] = await db
        .select({ k: roles.key })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(and(eq(userRoles.userId, i.userId), inArray(roles.key, allowedRoles)));
      if (!hasRole) return { ok: false, error: i.role === "ta" ? "That person needs the TA or Faculty role." : "That person needs the Faculty role." };
      await db
        .insert(courseFaculty)
        .values({ offeringId: i.offeringId, userId: i.userId, role: i.role, canReviewNotes: i.canReviewNotes, canReviewQuizzes: i.canReviewQuizzes })
        .onConflictDoUpdate({ target: [courseFaculty.offeringId, courseFaculty.userId], set: { role: i.role, canReviewNotes: i.canReviewNotes, canReviewQuizzes: i.canReviewQuizzes } });
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.assign_staff", entityType: "offering", entityId: i.offeringId, metadata: { userId: i.userId, role: i.role } });
      return done(`/admin/courses/${i.courseId}`, "Teaching staff updated.");
    },
  );
}

export async function removeStaffAction(courseId: string, offeringId: string, userId: string) {
  const fd = new FormData();
  Object.entries({ courseId, offeringId, userId }).forEach(([k, v]) => fd.set(k, v));
  return guarded("enrollments.manage", z.object({ courseId: z.uuid(), offeringId: z.uuid(), userId: z.uuid() }), fd, async (u, i) => {
    await assertInInstitution("offering", i.offeringId, u.institutionId);
    await db.delete(courseFaculty).where(and(eq(courseFaculty.offeringId, i.offeringId), eq(courseFaculty.userId, i.userId)));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.remove_staff", entityType: "offering", entityId: i.offeringId, metadata: { userId: i.userId } });
    return done(`/admin/courses/${i.courseId}`, "Removed from teaching staff.");
  });
}

/** Enroll students by email list (one per line or comma-separated). */
export async function enrollStudentsAction(_p: ActionResult | undefined, form: Form) {
  return guarded("enrollments.manage", z.object({ courseId: z.uuid(), offeringId: z.uuid(), emails: z.string().min(3, "Paste at least one email") }), form, async (u, i) => {
    await assertInInstitution("offering", i.offeringId, u.institutionId);
    const emails = [...new Set(i.emails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
    const found = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, and(eq(roles.id, userRoles.roleId), eq(roles.key, "student")))
      .where(and(eq(users.institutionId, u.institutionId), inArray(sql`lower(${users.email})`, emails)));
    const missing = emails.filter((e) => !found.some((f) => f.email.toLowerCase() === e));
    if (found.length) {
      await db
        .insert(courseEnrollments)
        .values(found.map((f) => ({ offeringId: i.offeringId, userId: f.id })))
        .onConflictDoUpdate({ target: [courseEnrollments.offeringId, courseEnrollments.userId], set: { status: "active" } });
    }
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.enroll", entityType: "offering", entityId: i.offeringId, metadata: { count: found.length } });
    revalidatePath(`/admin/courses/${i.courseId}`);
    if (!found.length) return { ok: false, error: "None of those emails belong to student accounts." };
    return { ok: true, message: `Enrolled ${found.length} student${found.length === 1 ? "" : "s"}.${missing.length ? ` Not found: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}` : ""}` };
  });
}

export async function unenrollStudentAction(courseId: string, offeringId: string, userId: string) {
  const fd = new FormData();
  Object.entries({ courseId, offeringId, userId }).forEach(([k, v]) => fd.set(k, v));
  return guarded("enrollments.manage", z.object({ courseId: z.uuid(), offeringId: z.uuid(), userId: z.uuid() }), fd, async (u, i) => {
    await assertInInstitution("offering", i.offeringId, u.institutionId);
    await db.update(courseEnrollments).set({ status: "dropped" }).where(and(eq(courseEnrollments.offeringId, i.offeringId), eq(courseEnrollments.userId, i.userId)));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.unenroll", entityType: "offering", entityId: i.offeringId, metadata: { userId: i.userId } });
    return done(`/admin/courses/${i.courseId}`, "Student removed from this section.");
  });
}

/* ---------------------------------- Users --------------------------------- */

export async function createUserAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "users.manage",
    z.object({
      displayName: z.string().trim().min(2).max(120),
      email: z.email().transform((e) => e.toLowerCase().trim()),
      role: z.string().min(1, "Choose a role").max(60),
      title: z.string().trim().max(120).optional(),
      rollNumber: z.string().trim().max(40).optional(),
      departmentId: optUuid,
      password: z.string().refine(passwordPolicy.check, passwordPolicy.describe),
    }),
    form,
    async (u, i) => {
      if (i.departmentId) await assertInInstitution("department", i.departmentId, u.institutionId);
      const [role] = await db.select().from(roles).where(eq(roles.key, i.role));
      if (!role) return { ok: false, error: "That role doesn't exist." };
      await assertWithinLimits(u.institutionId, "seats", 1);
      const passwordHash = await hashPassword(i.password);
      await db.transaction(async (tx) => {
        const [nu] = await tx.insert(users).values({ institutionId: u.institutionId, email: i.email, passwordHash }).returning();
        await tx.insert(userProfiles).values({ userId: nu.id, displayName: i.displayName, title: i.title || null, rollNumber: i.rollNumber || null, departmentId: i.departmentId ?? null });
        await tx.insert(userRoles).values({ userId: nu.id, roleId: role.id });
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.create", entityType: "user", entityId: nu.id, metadata: { role: i.role } }, tx);
      });
      return done("/admin/users", `${i.displayName} can now sign in with ${i.email}.`);
    },
  );
}

export async function setUserStatusAction(userId: string, status: "active" | "suspended") {
  const fd = new FormData();
  fd.set("userId", userId);
  fd.set("status", status);
  return guarded("users.manage", z.object({ userId: z.uuid(), status: z.enum(["active", "suspended"]) }), fd, async (u, i) => {
    if (i.userId === u.id) return { ok: false, error: "You can't suspend your own account." };
    await assertInInstitution("user", i.userId, u.institutionId);
    await db.update(users).set({ status: i.status }).where(eq(users.id, i.userId));
    if (i.status === "suspended") await invalidateAllSessionsForUser(i.userId);
    await audit({ institutionId: u.institutionId, actorId: u.id, action: `user.${i.status === "active" ? "reactivate" : "suspend"}`, entityType: "user", entityId: i.userId });
    return done("/admin/users", i.status === "active" ? "Account reactivated." : "Account suspended and signed out everywhere.");
  });
}

export async function setUserRolesAction(userId: string, roleKeys: string[]) {
  const fd = new FormData();
  fd.set("userId", userId);
  fd.set("roles", roleKeys.join(","));
  return guarded("users.manage", z.object({ userId: z.uuid(), roles: z.string() }), fd, async (u, i) => {
    const keys = [...new Set(i.roles.split(",").filter(Boolean))];
    if (!keys.length) return { ok: false, error: "A user needs at least one role." };
    if (i.userId === u.id && !keys.includes("admin")) return { ok: false, error: "You can't remove your own administrator role." };
    await assertInInstitution("user", i.userId, u.institutionId);
    const roleRows = await db.select().from(roles).where(inArray(roles.key, keys));
    if (roleRows.length !== keys.length) return { ok: false, error: "One of those roles no longer exists." };
    await db.transaction(async (tx) => {
      await tx.delete(userRoles).where(eq(userRoles.userId, i.userId));
      await tx.insert(userRoles).values(roleRows.map((r) => ({ userId: i.userId, roleId: r.id })));
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.set_roles", entityType: "user", entityId: i.userId, metadata: { roles: keys } }, tx);
    });
    return done("/admin/users", "Roles updated.");
  });
}

/* ---------------------------------- Roles --------------------------------- */

export async function toggleRolePermissionAction(roleKey: string, permission: string, enabled: boolean) {
  const fd = new FormData();
  fd.set("roleKey", roleKey);
  fd.set("permission", permission);
  return guarded("roles.manage", z.object({ roleKey: z.string().min(1).max(60), permission: z.string() }), fd, async (u, i) => {
    if (!isPermission(i.permission)) return { ok: false, error: "Unknown permission." };
    if (i.roleKey === "admin" && !enabled && LOCKED_ADMIN_PERMISSIONS.includes(i.permission)) {
      return { ok: false, error: "This permission is required for administrators and can't be removed." };
    }
    const [role] = await db.select().from(roles).where(eq(roles.key, i.roleKey));
    if (!role) return { ok: false, error: "Role not found." };
    if (enabled) await db.insert(rolePermissions).values({ roleId: role.id, permission: i.permission }).onConflictDoNothing();
    else await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId, role.id), eq(rolePermissions.permission, i.permission)));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: enabled ? "role.grant" : "role.revoke", entityType: "role", entityId: role.id, metadata: { permission: i.permission } });
    return done("/admin/roles", `${enabled ? "Granted" : "Revoked"} “${i.permission}” for ${role.name}.`);
  });
}

/* ------------------------------ Custom roles ------------------------------ */

const slugify = (name: string) =>
  name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "role";

/** Create a custom role, optionally starting from another role's permissions. */
export async function createRoleAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "roles.manage",
    z.object({
      name: z.string().trim().min(2, "Give the role a name").max(80),
      description: z.string().trim().max(300).optional(),
      copyFrom: z.string().max(60).optional(),
    }),
    form,
    async (u, i) => {
      let key = `custom_${slugify(i.name)}`;
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(roles).where(sql`${roles.key} like ${key + "%"}`);
      if (n) key = `${key}_${n + 1}`;
      await db.transaction(async (tx) => {
        const [role] = await tx.insert(roles).values({ key, name: i.name, description: i.description || null, isSystem: false }).returning();
        if (i.copyFrom) {
          const [src] = await tx.select().from(roles).where(eq(roles.key, i.copyFrom));
          if (src) {
            const perms = await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, src.id));
            // Admin-only capabilities are never copied into custom roles automatically.
            const safe = perms.filter((p) => !LOCKED_ADMIN_PERMISSIONS.includes(p.permission as Permission) && p.permission !== "users.impersonate");
            if (safe.length) await tx.insert(rolePermissions).values(safe.map((p) => ({ roleId: role.id, permission: p.permission })));
          }
        }
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "role.create", entityType: "role", entityId: role.id, metadata: { key, copyFrom: i.copyFrom } }, tx);
      });
      return done("/admin/roles", `Role “${i.name}” created. Choose its permissions below.`);
    },
  );
}

export async function updateRoleAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "roles.manage",
    z.object({ roleKey: z.string().min(1), name: z.string().trim().min(2).max(80), description: z.string().trim().max(300).optional() }),
    form,
    async (u, i) => {
      const [role] = await db.select().from(roles).where(eq(roles.key, i.roleKey));
      if (!role) return { ok: false, error: "Role not found." };
      if (role.isSystem) return { ok: false, error: "Built-in roles can't be renamed." };
      await db.update(roles).set({ name: i.name, description: i.description || null }).where(eq(roles.id, role.id));
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "role.update", entityType: "role", entityId: role.id });
      return done("/admin/roles", "Role updated.");
    },
  );
}

export async function deleteRoleAction(roleKey: string) {
  const fd = new FormData();
  fd.set("roleKey", roleKey);
  return guarded("roles.manage", z.object({ roleKey: z.string().min(1) }), fd, async (u, i) => {
    const [role] = await db.select().from(roles).where(eq(roles.key, i.roleKey));
    if (!role) return { ok: false, error: "Role not found." };
    if (role.isSystem) return { ok: false, error: "Built-in roles can't be deleted." };
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(userRoles).where(eq(userRoles.roleId, role.id));
    if (n) return { ok: false, error: `${n} ${n === 1 ? "person has" : "people have"} this role. Reassign them first.` };
    await db.delete(roles).where(eq(roles.id, role.id));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "role.delete", entityType: "role", entityId: role.id, metadata: { key: role.key } });
    return done("/admin/roles", `Role “${role.name}” deleted.`);
  });
}

/* -------------------------------- Settings -------------------------------- */

export async function saveSettingsAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "settings.manage",
    z.object({
      rawAudioDays: z.coerce.number().int().min(0).max(3650),
      intermediateDays: z.coerce.number().int().min(0).max(3650),
      requireConsent: z.string().optional().transform((v) => v === "on"),
      allowTraining: z.string().optional().transform((v) => v === "on"),
    }),
    form,
    async (u, i) => {
      const entries: [string, unknown][] = [
        ["retention.raw_audio_days", i.rawAudioDays],
        ["retention.intermediate_days", i.intermediateDays],
        ["capture.require_consent_confirmation", i.requireConsent],
        ["ai.allow_external_training", i.allowTraining],
      ];
      await db.transaction(async (tx) => {
        for (const [key, value] of entries) {
          await tx
            .insert(systemSettings)
            .values({ institutionId: u.institutionId, key, value, updatedById: u.id })
            .onConflictDoUpdate({ target: [systemSettings.institutionId, systemSettings.key], set: { value, updatedById: u.id } });
        }
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "settings.update", entityType: "settings", metadata: Object.fromEntries(entries) }, tx);
      });
      return done("/admin/settings", "Settings saved.");
    },
  );
}

/* ------------------------------ List imports ------------------------------ */

/** Minimal CSV parser (quoted fields, commas, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === "\t") { row.push(cur.trim()); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim()); cur = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export type ImportReport = { created: number; existing: number; enrolled: number; skipped: string[] };

/**
 * Import a class list (name, USN, college email) into an offering, or a faculty list
 * (name, email, department code, course code, section). Existing accounts are reused.
 */
export async function importListAction(_p: ActionResult<ImportReport> | undefined, form: Form): Promise<ActionResult<ImportReport>> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "users.manage");
    assertPermission(user, "enrollments.manage");
    const kind = z.enum(["students", "faculty"]).parse(form.get("kind"));
    const file = form.get("file");
    const text = file instanceof File && file.size ? await file.text() : String(form.get("text") ?? "");
    if (text.length > 2_000_000) return { ok: false, error: "That file is too large (2 MB max)." };
    const rows = parseCsv(text);
    if (!rows.length) return { ok: false, error: "Paste or upload a CSV with at least one row." };
    const header = rows[0].map((h) => h.toLowerCase());
    const hasHeader = header.some((h) => /name|email|usn/.test(h));
    const body = hasHeader ? rows.slice(1) : rows;
    const col = (names: string[], fallback: number) => {
      const i = header.findIndex((h) => names.some((n) => h.includes(n)));
      return hasHeader && i >= 0 ? i : fallback;
    };
    const iName = col(["name"], 0);
    const report: ImportReport = { created: 0, existing: 0, enrolled: 0, skipped: [] };
    const roleKey = kind === "students" ? "student" : "faculty";
    const [role] = await db.select().from(roles).where(eq(roles.key, roleKey));

    let offeringId: string | undefined;
    if (kind === "students") {
      offeringId = z.uuid("Choose the course section to enroll into").parse(form.get("offeringId"));
      await assertInInstitution("offering", offeringId, user.institutionId);
    }
    const iUsn = col(["usn", "roll"], 1);
    const iEmail = col(["email", "mail"], kind === "students" ? 2 : 1);
    const iDept = col(["dept", "department"], 2);
    const iCourse = col(["course", "subject"], 3);
    const iSection = col(["section"], 4);

    const deps = await db.select().from(departments).where(eq(departments.institutionId, user.institutionId));
    const tempHash = await hashPassword(crypto.randomUUID() + "Aa1");

    const validEmails = Array.from(
      new Set(
        body
          .map((r) => r[iEmail]?.trim().toLowerCase())
          .filter((e): e is string => Boolean(e && z.email().safeParse(e).success)),
      ),
    );
    const existingUsers = validEmails.length > 0
      ? await db
          .select({ email: sql<string>`lower(${users.email})` })
          .from(users)
          .where(inArray(sql`lower(${users.email})`, validEmails))
      : [];
    const existingSet = new Set(existingUsers.map((u) => u.email));
    const newCount = validEmails.filter((e) => !existingSet.has(e)).length;
    if (newCount > 0) {
      await assertWithinLimits(user.institutionId, "seats", newCount);
    }

    for (const [n, r] of body.entries()) {
      const name = r[iName]?.trim();
      const email = r[iEmail]?.trim().toLowerCase();
      if (!name || !email || !z.email().safeParse(email).success) {
        report.skipped.push(`Row ${n + (hasHeader ? 2 : 1)}: missing name or valid email`);
        continue;
      }
      const [existing] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`);
      let userId: string;
      if (existing) {
        if (existing.institutionId !== user.institutionId) { report.skipped.push(`${email}: belongs to another institution`); continue; }
        userId = existing.id;
        report.existing++;
        await db.insert(userRoles).values({ userId, roleId: role.id }).onConflictDoNothing();
        if (kind === "students" && r[iUsn]) await db.update(userProfiles).set({ rollNumber: r[iUsn] }).where(eq(userProfiles.userId, userId));
      } else {
        const dept = kind === "faculty" ? deps.find((d) => d.code.toLowerCase() === (r[iDept] ?? "").toLowerCase()) : undefined;
        userId = await db.transaction(async (tx) => {
          const [nu] = await tx.insert(users).values({ institutionId: user.institutionId, email, passwordHash: tempHash }).returning();
          await tx.insert(userProfiles).values({ userId: nu.id, displayName: name, rollNumber: kind === "students" ? r[iUsn] || null : null, departmentId: dept?.id ?? null, title: kind === "faculty" ? "Faculty" : null });
          await tx.insert(userRoles).values({ userId: nu.id, roleId: role.id });
          return nu.id;
        });
        report.created++;
      }
      if (kind === "students" && offeringId) {
        await db.insert(courseEnrollments).values({ offeringId, userId }).onConflictDoUpdate({ target: [courseEnrollments.offeringId, courseEnrollments.userId], set: { status: "active" } });
        report.enrolled++;
      }
      if (kind === "faculty" && r[iCourse]) {
        const [off] = await db
          .select({ id: courseOfferings.id })
          .from(courseOfferings)
          .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
          .innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId))
          .innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId))
          .where(and(eq(courses.institutionId, user.institutionId), sql`lower(${courses.code}) = ${r[iCourse].toLowerCase()}`, eq(courseOfferings.section, (r[iSection] || "A").toUpperCase()), eq(academicYears.isCurrent, true)))
          .limit(1);
        if (off) {
          await db.insert(courseFaculty).values({ offeringId: off.id, userId, role: "faculty" }).onConflictDoNothing();
          report.enrolled++;
        } else report.skipped.push(`${email}: course ${r[iCourse]} section ${r[iSection] || "A"} not found in the current year`);
      }
    }
    await audit({ institutionId: user.institutionId, actorId: user.id, action: `import.${kind}`, entityType: "import", metadata: { ...report, skipped: report.skipped.length } });
    revalidatePath("/admin/users");
    return { ok: true, data: report, message: `Imported ${report.created + report.existing} ${kind} (${report.created} new). ${report.skipped.length ? `${report.skipped.length} rows skipped.` : ""}` };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Invalid input" };
    throw err;
  }
}
