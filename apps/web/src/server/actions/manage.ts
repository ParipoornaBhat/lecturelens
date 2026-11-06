"use server";

import { and, count, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  academicYears,
  courseOfferings,
  courses,
  courseUnits,
  departments,
  learningOutcomes,
  lectureSessions,
  notifications,
  programmes,
  semesters,
  sessions,
  userBookmarks,
  userProfiles,
  users,
} from "@/db/schema";
import { hashPassword, passwordPolicy } from "@/lib/auth/password";
import { getCurrentUser, hashToken, invalidateAllSessionsForUser, SESSION_COOKIE, type AuthUser } from "@/lib/auth/session";
import type { Permission } from "@/lib/permissions";
import { cookies } from "next/headers";
import { audit } from "../audit";
import { assertNotImpersonating, assertPermission, requireApiUser } from "../authz";
import { AppError, type ActionResult } from "../errors";

const uuid = z.uuid();
const optUuid = z.uuid().optional().or(z.literal("")).transform((v) => v || null);

/** Permission-checked, impersonation-blocked action with uniform error mapping. */
async function run<T extends z.ZodType>(permission: Permission | null, schema: T, input: unknown, fn: (u: AuthUser, i: z.infer<T>) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    if (permission) assertPermission(user, permission);
    const parsed = schema.safeParse(input instanceof FormData ? Object.fromEntries(input) : input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
    return await fn(user, parsed.data);
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    const code = (err as { cause?: { code?: string }; code?: string }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") return { ok: false, error: "That already exists — codes and emails must be unique." };
    if (code === "23503") return { ok: false, error: "This is still in use elsewhere, so it can't be deleted." };
    console.error(err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const done = (paths: string[], message: string): ActionResult => {
  for (const p of paths) revalidatePath(p);
  return { ok: true, message };
};

async function owned(kind: "department" | "programme" | "year" | "semester" | "course" | "offering" | "unit" | "outcome" | "user", id: string, inst: string) {
  const q = {
    department: () => db.select({ i: departments.institutionId }).from(departments).where(eq(departments.id, id)),
    programme: () => db.select({ i: departments.institutionId }).from(programmes).innerJoin(departments, eq(departments.id, programmes.departmentId)).where(eq(programmes.id, id)),
    year: () => db.select({ i: academicYears.institutionId }).from(academicYears).where(eq(academicYears.id, id)),
    semester: () => db.select({ i: academicYears.institutionId }).from(semesters).innerJoin(academicYears, eq(academicYears.id, semesters.academicYearId)).where(eq(semesters.id, id)),
    course: () => db.select({ i: courses.institutionId }).from(courses).where(eq(courses.id, id)),
    offering: () => db.select({ i: courses.institutionId }).from(courseOfferings).innerJoin(courses, eq(courses.id, courseOfferings.courseId)).where(eq(courseOfferings.id, id)),
    unit: () => db.select({ i: courses.institutionId }).from(courseUnits).innerJoin(courses, eq(courses.id, courseUnits.courseId)).where(eq(courseUnits.id, id)),
    outcome: () => db.select({ i: courses.institutionId }).from(learningOutcomes).innerJoin(courses, eq(courses.id, learningOutcomes.courseId)).where(eq(learningOutcomes.id, id)),
    user: () => db.select({ i: users.institutionId }).from(users).where(eq(users.id, id)),
  }[kind];
  const [row] = await q();
  if (!row || row.i !== inst) throw new AppError("NOT_FOUND", `That ${kind} was not found.`);
}

async function lecturesIn(offeringIds: string[]) {
  if (!offeringIds.length) return 0;
  const [{ n }] = await db.select({ n: count() }).from(lectureSessions).where(and(inArray(lectureSessions.offeringId, offeringIds), sql`${lectureSessions.deletedAt} is null`));
  return n;
}

/* ------------------------------- Institution ------------------------------- */

export async function updateDepartmentAction(_p: ActionResult | undefined, form: FormData) {
  return run("institution.manage", z.object({ id: uuid, name: z.string().trim().min(2).max(120), code: z.string().trim().min(2).max(12).toUpperCase() }), form, async (u, i) => {
    await owned("department", i.id, u.institutionId);
    await db.update(departments).set({ name: i.name, code: i.code }).where(eq(departments.id, i.id));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "department.update", entityType: "department", entityId: i.id });
    return done(["/admin/structure"], "Department updated.");
  });
}

export async function deleteDepartmentAction(id: string) {
  return run("institution.manage", uuid, id, async (u, i) => {
    await owned("department", i, u.institutionId);
    const [[p], [c]] = await Promise.all([
      db.select({ n: count() }).from(programmes).where(eq(programmes.departmentId, i)),
      db.select({ n: count() }).from(courses).where(eq(courses.departmentId, i)),
    ]);
    if (p.n || c.n) return { ok: false, error: `This department still has ${p.n} programme(s) and ${c.n} course(s). Move or delete them first.` };
    await db.delete(departments).where(eq(departments.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "department.delete", entityType: "department", entityId: i });
    return done(["/admin/structure"], "Department deleted.");
  });
}

export async function updateProgrammeAction(_p: ActionResult | undefined, form: FormData) {
  return run(
    "institution.manage",
    z.object({ id: uuid, departmentId: uuid, name: z.string().trim().min(2).max(160), code: z.string().trim().min(2).max(12).toUpperCase(), level: z.enum(["undergraduate", "postgraduate", "doctoral", "diploma"]), durationYears: z.coerce.number().int().min(1).max(8).optional() }),
    form,
    async (u, i) => {
      await owned("programme", i.id, u.institutionId);
      await owned("department", i.departmentId, u.institutionId);
      await db.update(programmes).set({ departmentId: i.departmentId, name: i.name, code: i.code, level: i.level, durationYears: i.durationYears ?? null }).where(eq(programmes.id, i.id));
      return done(["/admin/structure"], "Programme updated.");
    },
  );
}

export async function deleteProgrammeAction(id: string) {
  return run("institution.manage", uuid, id, async (u, i) => {
    await owned("programme", i, u.institutionId);
    const [c] = await db.select({ n: count() }).from(courses).where(eq(courses.programmeId, i));
    if (c.n) return { ok: false, error: `${c.n} course(s) belong to this programme. Reassign them first.` };
    await db.delete(programmes).where(eq(programmes.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "programme.delete", entityType: "programme", entityId: i });
    return done(["/admin/structure"], "Programme deleted.");
  });
}

export async function updateAcademicYearAction(_p: ActionResult | undefined, form: FormData) {
  return run(
    "institution.manage",
    z.object({ id: uuid, label: z.string().trim().min(4).max(20), startsOn: z.iso.date(), endsOn: z.iso.date() }).refine((v) => v.endsOn > v.startsOn, { path: ["endsOn"], message: "End must be after start" }),
    form,
    async (u, i) => {
      await owned("year", i.id, u.institutionId);
      await db.update(academicYears).set({ label: i.label, startsOn: i.startsOn, endsOn: i.endsOn }).where(eq(academicYears.id, i.id));
      return done(["/admin/structure"], "Academic year updated.");
    },
  );
}

export async function deleteAcademicYearAction(id: string) {
  return run("institution.manage", uuid, id, async (u, i) => {
    await owned("year", i, u.institutionId);
    const [o] = await db.select({ n: count() }).from(courseOfferings).innerJoin(semesters, eq(semesters.id, courseOfferings.semesterId)).where(eq(semesters.academicYearId, i));
    if (o.n) return { ok: false, error: `${o.n} course section(s) run in this year. Delete or move them first.` };
    await db.delete(academicYears).where(eq(academicYears.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "academic_year.delete", entityType: "academic_year", entityId: i });
    return done(["/admin/structure"], "Academic year deleted.");
  });
}

export async function upsertSemesterAction(_p: ActionResult | undefined, form: FormData) {
  return run(
    "institution.manage",
    z.object({ id: optUuid, academicYearId: uuid, name: z.string().trim().min(2).max(80), number: z.coerce.number().int().min(1).max(6), startsOn: z.iso.date().optional().or(z.literal("")).transform((v) => v || null), endsOn: z.iso.date().optional().or(z.literal("")).transform((v) => v || null) }),
    form,
    async (u, i) => {
      await owned("year", i.academicYearId, u.institutionId);
      if (i.id) {
        await owned("semester", i.id, u.institutionId);
        await db.update(semesters).set({ name: i.name, number: i.number, startsOn: i.startsOn, endsOn: i.endsOn }).where(eq(semesters.id, i.id));
      } else {
        await db.insert(semesters).values({ academicYearId: i.academicYearId, name: i.name, number: i.number, startsOn: i.startsOn, endsOn: i.endsOn });
      }
      return done(["/admin/structure"], i.id ? "Semester updated." : "Semester added.");
    },
  );
}

export async function deleteSemesterAction(id: string) {
  return run("institution.manage", uuid, id, async (u, i) => {
    await owned("semester", i, u.institutionId);
    const [o] = await db.select({ n: count() }).from(courseOfferings).where(eq(courseOfferings.semesterId, i));
    if (o.n) return { ok: false, error: `${o.n} course section(s) run in this semester.` };
    await db.delete(semesters).where(eq(semesters.id, i));
    return done(["/admin/structure"], "Semester deleted.");
  });
}

/* ---------------------------------- Courses --------------------------------- */

export async function updateCourseAction(_p: ActionResult | undefined, form: FormData) {
  return run(
    "courses.manage",
    z.object({ id: uuid, code: z.string().trim().min(2).max(16).toUpperCase(), title: z.string().trim().min(3).max(200), description: z.string().trim().max(2000).optional(), credits: z.coerce.number().int().min(0).max(20).optional().or(z.literal("")).transform((v) => (v === "" || v === undefined ? null : v)), departmentId: optUuid, programmeId: optUuid }),
    form,
    async (u, i) => {
      await owned("course", i.id, u.institutionId);
      if (i.departmentId) await owned("department", i.departmentId, u.institutionId);
      if (i.programmeId) await owned("programme", i.programmeId, u.institutionId);
      await db.update(courses).set({ code: i.code, title: i.title, description: i.description || null, credits: i.credits as number | null, departmentId: i.departmentId, programmeId: i.programmeId }).where(eq(courses.id, i.id));
      await audit({ institutionId: u.institutionId, actorId: u.id, action: "course.update", entityType: "course", entityId: i.id });
      return done(["/admin/courses", `/admin/courses/${i.id}`], "Course updated.");
    },
  );
}

export async function deleteCourseAction(id: string) {
  return run("courses.manage", uuid, id, async (u, i) => {
    await owned("course", i, u.institutionId);
    const offs = (await db.select({ id: courseOfferings.id }).from(courseOfferings).where(eq(courseOfferings.courseId, i))).map((o) => o.id);
    const n = await lecturesIn(offs);
    if (n) return { ok: false, error: `This course has ${n} recorded lecture(s). Archive its sections instead of deleting.` };
    await db.delete(courses).where(eq(courses.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "course.delete", entityType: "course", entityId: i });
    return done(["/admin/courses"], "Course deleted.");
  });
}

export async function updateUnitAction(_p: ActionResult | undefined, form: FormData) {
  return run("courses.manage", z.object({ id: uuid, courseId: uuid, title: z.string().trim().min(2).max(200) }), form, async (u, i) => {
    await owned("unit", i.id, u.institutionId);
    await db.update(courseUnits).set({ title: i.title }).where(eq(courseUnits.id, i.id));
    return done([`/admin/courses/${i.courseId}`], "Unit renamed.");
  });
}

export async function deleteUnitAction(id: string, courseId: string) {
  return run("courses.manage", uuid, id, async (u, i) => {
    await owned("unit", i, u.institutionId);
    await db.delete(courseUnits).where(eq(courseUnits.id, i));
    return done([`/admin/courses/${courseId}`], "Unit removed. Lectures linked to it keep their content.");
  });
}

export async function moveUnitAction(id: string, courseId: string, direction: "up" | "down") {
  return run("courses.manage", uuid, id, async (u, i) => {
    await owned("unit", i, u.institutionId);
    const units = await db.select().from(courseUnits).where(eq(courseUnits.courseId, courseId)).orderBy(courseUnits.position);
    const idx = units.findIndex((x) => x.id === i);
    const swap = units[idx + (direction === "up" ? -1 : 1)];
    if (idx < 0 || !swap) return { ok: true };
    await db.transaction(async (tx) => {
      const ordered = [...units];
      [ordered[idx], ordered[ordered.indexOf(swap)]] = [swap, units[idx]];
      for (const [pos, unit] of ordered.entries()) await tx.update(courseUnits).set({ position: pos }).where(eq(courseUnits.id, unit.id));
    });
    return done([`/admin/courses/${courseId}`], "");
  });
}

export async function upsertOutcomeAction(_p: ActionResult | undefined, form: FormData) {
  return run("courses.manage", z.object({ id: optUuid, courseId: uuid, code: z.string().trim().max(12).optional(), description: z.string().trim().min(3).max(500) }), form, async (u, i) => {
    await owned("course", i.courseId, u.institutionId);
    if (i.id) {
      await owned("outcome", i.id, u.institutionId);
      await db.update(learningOutcomes).set({ description: i.description, ...(i.code ? { code: i.code.toUpperCase() } : {}) }).where(eq(learningOutcomes.id, i.id));
    } else {
      const [{ n }] = await db.select({ n: count() }).from(learningOutcomes).where(eq(learningOutcomes.courseId, i.courseId));
      await db.insert(learningOutcomes).values({ courseId: i.courseId, code: (i.code || `CO${n + 1}`).toUpperCase(), description: i.description, position: n });
    }
    return done([`/admin/courses/${i.courseId}`], i.id ? "Outcome updated." : "Outcome added.");
  });
}

export async function deleteOutcomeAction(id: string, courseId: string) {
  return run("courses.manage", uuid, id, async (u, i) => {
    await owned("outcome", i, u.institutionId);
    await db.delete(learningOutcomes).where(eq(learningOutcomes.id, i));
    return done([`/admin/courses/${courseId}`], "Outcome removed.");
  });
}

export async function updateOfferingAction(_p: ActionResult | undefined, form: FormData) {
  return run("courses.manage", z.object({ id: uuid, courseId: uuid, semesterId: uuid, section: z.string().trim().min(1).max(8).toUpperCase(), status: z.enum(["active", "archived"]) }), form, async (u, i) => {
    await owned("offering", i.id, u.institutionId);
    await owned("semester", i.semesterId, u.institutionId);
    await db.update(courseOfferings).set({ semesterId: i.semesterId, section: i.section, status: i.status }).where(eq(courseOfferings.id, i.id));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.update", entityType: "offering", entityId: i.id, metadata: { status: i.status } });
    return done([`/admin/courses/${i.courseId}`], "Section updated.");
  });
}

export async function deleteOfferingAction(id: string, courseId: string) {
  return run("courses.manage", uuid, id, async (u, i) => {
    await owned("offering", i, u.institutionId);
    const n = await lecturesIn([i]);
    if (n) return { ok: false, error: `This section has ${n} recorded lecture(s). Archive it instead.` };
    await db.delete(courseOfferings).where(eq(courseOfferings.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "offering.delete", entityType: "offering", entityId: i });
    return done([`/admin/courses/${courseId}`], "Section deleted.");
  });
}

/* ----------------------------------- People ---------------------------------- */

export async function updateUserAction(_p: ActionResult | undefined, form: FormData) {
  return run(
    "users.manage",
    z.object({ id: uuid, displayName: z.string().trim().min(2).max(120), email: z.email().transform((e) => e.toLowerCase().trim()), title: z.string().trim().max(120).optional(), rollNumber: z.string().trim().max(40).optional(), departmentId: optUuid }),
    form,
    async (u, i) => {
      await owned("user", i.id, u.institutionId);
      if (i.departmentId) await owned("department", i.departmentId, u.institutionId);
      await db.transaction(async (tx) => {
        await tx.update(users).set({ email: i.email }).where(eq(users.id, i.id));
        await tx
          .insert(userProfiles)
          .values({ userId: i.id, displayName: i.displayName, title: i.title || null, rollNumber: i.rollNumber || null, departmentId: i.departmentId })
          .onConflictDoUpdate({ target: userProfiles.userId, set: { displayName: i.displayName, title: i.title || null, rollNumber: i.rollNumber || null, departmentId: i.departmentId } });
        await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.update", entityType: "user", entityId: i.id }, tx);
      });
      return done(["/admin/users"], "Account updated.");
    },
  );
}

export async function resetUserPasswordAction(_p: ActionResult | undefined, form: FormData) {
  return run("users.manage", z.object({ id: uuid, password: z.string().refine(passwordPolicy.check, passwordPolicy.describe) }), form, async (u, i) => {
    await owned("user", i.id, u.institutionId);
    await db.update(users).set({ passwordHash: await hashPassword(i.password), passwordChangedAt: new Date() }).where(eq(users.id, i.id));
    await invalidateAllSessionsForUser(i.id);
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.password_reset_by_admin", entityType: "user", entityId: i.id });
    return done(["/admin/users"], "Password reset. They've been signed out everywhere.");
  });
}

export async function revokeUserSessionsAction(id: string) {
  return run("users.manage", uuid, id, async (u, i) => {
    await owned("user", i, u.institutionId);
    await invalidateAllSessionsForUser(i);
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.sessions_revoked", entityType: "user", entityId: i });
    return done(["/admin/users"], "Signed out of all devices.");
  });
}

/** Permanently delete an account and its personal records (data-erasure requests). */
export async function deleteUserAction(id: string) {
  return run("users.manage", uuid, id, async (u, i) => {
    if (i === u.id) return { ok: false, error: "You can't delete your own account." };
    await owned("user", i, u.institutionId);
    const [l] = await db.select({ n: count() }).from(lectureSessions).where(eq(lectureSessions.facultyId, i));
    if (l.n) return { ok: false, error: `This person recorded ${l.n} lecture(s). Suspend the account instead, or reassign the lectures first.` };
    await db.delete(users).where(eq(users.id, i));
    await audit({ institutionId: u.institutionId, actorId: u.id, action: "user.delete", entityType: "user", entityId: i });
    return done(["/admin/users"], "Account and personal records deleted.");
  });
}

/* --------------------------- Notifications, saved, sessions --------------------------- */

export async function markNotificationsReadAction(ids: string[] | "all") {
  return run(null, z.union([z.literal("all"), z.array(uuid).max(100)]), ids, async (u, i) => {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, u.id), sql`${notifications.readAt} is null`, i === "all" ? undefined : inArray(notifications.id, i)));
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function toggleSavedLectureAction(lectureId: string) {
  return run("learning.access", uuid, lectureId, async (u, i) => {
    const [existing] = await db.select().from(userBookmarks).where(and(eq(userBookmarks.userId, u.id), eq(userBookmarks.entityType, "lecture"), eq(userBookmarks.entityId, i)));
    if (existing) await db.delete(userBookmarks).where(eq(userBookmarks.id, existing.id));
    else await db.insert(userBookmarks).values({ userId: u.id, entityType: "lecture", entityId: i });
    revalidatePath("/student");
    return { ok: true, message: existing ? "Removed from saved" : "Saved for later" };
  });
}

export async function signOutOtherDevicesAction() {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please sign in again." } as ActionResult;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return { ok: false, error: "Please sign in again." } as ActionResult;
  const keep = hashToken(token);
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), sql`${sessions.id} <> ${keep}`));
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "auth.signed_out_other_devices", entityType: "user", entityId: user.id });
  revalidatePath("/settings");
  return { ok: true, message: "Signed out of all other devices." } as ActionResult;
}
