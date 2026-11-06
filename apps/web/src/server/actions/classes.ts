"use server";

import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  classGroups,
  invitations,
  users,
} from "@/db/schema";
import { hashToken, type AuthUser } from "@/lib/auth/session";
import type { Permission } from "@/lib/permissions";
import { audit } from "../audit";
import {
  assertDepartmentScope,
  assertNotImpersonating,
  assertPermission,
  getScopedDepartmentId,
  requireApiUser,
} from "../authz";
import { AppError, type ActionResult } from "../errors";
import {
  addStudentsToClass,
  assignClassAdvisor,
  createClassGroup,
  deleteClassGroup,
  importUsersAndClasses,
  type ImportUsersReport,
  linkCourseOfferingToClass,
  removeStudentFromClass,
  unlinkCourseOfferingFromClass,
  updateClassGroup,
} from "@lecturelens/core/services/classes";

type Form = FormData;
const fields = (f: Form) => Object.fromEntries(f);
const optUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || undefined);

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
    if (!parsed.success) {
      return {
        ok: false,
        error: "Check the highlighted fields.",
        fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
      };
    }
    return await fn(user, parsed.data);
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") return { ok: false, error: "A class with this branch, year, semester and section already exists." };
    if (code === "23503") return { ok: false, error: "This item is still referenced and cannot be removed." };
    console.error(err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const done = (path: string, message: string): ActionResult => {
  revalidatePath(path);
  return { ok: true, message };
};

/* --------------------------------- Classes -------------------------------- */

export async function createClassAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "classes.manage",
    z.object({
      departmentId: z.string().uuid("Choose a branch"),
      academicYearId: optUuid,
      programmeId: optUuid,
      semesterNumber: z.coerce.number().int().min(1).max(12),
      section: z.string().trim().min(1).max(10).toUpperCase(),
      name: z.string().trim().max(100).optional(),
      advisorId: optUuid,
    }),
    form,
    async (user, input) => {
      await assertDepartmentScope(user, input.departmentId);

      const created = await createClassGroup(user.institutionId, input);
      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "class.create",
        entityType: "class_group",
        entityId: created.id,
        metadata: { name: created.name, section: created.section, semesterNumber: created.semesterNumber },
      });
      return done("/admin/classes", `Class “${created.name}” created.`);
    },
  );
}

export async function updateClassAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "classes.manage",
    z.object({
      classId: z.string().uuid(),
      name: z.string().trim().min(1).max(100).optional(),
      semesterNumber: z.coerce.number().int().min(1).max(12).optional(),
      section: z.string().trim().min(1).max(10).optional(),
      advisorId: optUuid,
      programmeId: optUuid,
    }),
    form,
    async (user, input) => {
      const [cls] = await db
        .select({ id: classGroups.id, departmentId: classGroups.departmentId })
        .from(classGroups)
        .where(and(eq(classGroups.id, input.classId), eq(classGroups.institutionId, user.institutionId)))
        .limit(1);

      if (!cls) return { ok: false, error: "Class not found." };
      await assertDepartmentScope(user, cls.departmentId);

      const updated = await updateClassGroup(user.institutionId, input.classId, input);
      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "class.update",
        entityType: "class_group",
        entityId: updated.id,
        metadata: { name: updated.name },
      });
      revalidatePath(`/admin/classes/${input.classId}`);
      return done("/admin/classes", "Class details updated.");
    },
  );
}

export async function deleteClassAction(classId: string): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "classes.manage");

    const [cls] = await db
      .select({ id: classGroups.id, departmentId: classGroups.departmentId, name: classGroups.name })
      .from(classGroups)
      .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, user.institutionId)))
      .limit(1);

    if (!cls) return { ok: false, error: "Class not found." };
    await assertDepartmentScope(user, cls.departmentId);

    await deleteClassGroup(user.institutionId, classId);
    await audit({
      institutionId: user.institutionId,
      actorId: user.id,
      action: "class.delete",
      entityType: "class_group",
      entityId: classId,
      metadata: { name: cls.name },
    });
    return done("/admin/classes", `Class “${cls.name}” deleted.`);
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Could not delete class." };
  }
}

export async function assignClassAdvisorAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "classes.manage",
    z.object({
      classId: z.string().uuid(),
      advisorId: optUuid,
    }),
    form,
    async (user, input) => {
      const [cls] = await db
        .select({ id: classGroups.id, departmentId: classGroups.departmentId })
        .from(classGroups)
        .where(and(eq(classGroups.id, input.classId), eq(classGroups.institutionId, user.institutionId)))
        .limit(1);

      if (!cls) return { ok: false, error: "Class not found." };
      await assertDepartmentScope(user, cls.departmentId);

      await assignClassAdvisor(user.institutionId, input.classId, input.advisorId ?? null);
      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "class.advisor_assign",
        entityType: "class_group",
        entityId: input.classId,
        metadata: { advisorId: input.advisorId ?? null },
      });
      return done(`/admin/classes/${input.classId}`, "Class advisor updated.");
    },
  );
}

/* -------------------------------- Students -------------------------------- */

function parseStudentRows(text: string): Array<{ name?: string; email?: string; rollNumber?: string }> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];

  const first = lines[0].toLowerCase();
  const hasHeader = /name|email|usn|roll/.test(first) && first.includes(",");
  const body = hasHeader ? lines.slice(1) : lines;

  return body.map((line) => {
    if (line.includes(",") || line.includes("\t")) {
      const parts = line.split(/[,\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ""));
      if (parts.length >= 3) {
        const emailIdx = parts.findIndex((p) => z.string().email().safeParse(p.toLowerCase()).success);
        if (emailIdx >= 0) {
          const email = parts[emailIdx].toLowerCase();
          const nonEmail = parts.filter((_, idx) => idx !== emailIdx);
          return { name: nonEmail[0], rollNumber: nonEmail[1], email };
        }
        return { name: parts[0], rollNumber: parts[1], email: parts[2]?.toLowerCase() };
      }
      if (parts.length === 2) {
        if (z.string().email().safeParse(parts[1].toLowerCase()).success) {
          return { name: parts[0], email: parts[1].toLowerCase() };
        }
        if (z.string().email().safeParse(parts[0].toLowerCase()).success) {
          return { email: parts[0].toLowerCase(), rollNumber: parts[1] };
        }
        return { name: parts[0], rollNumber: parts[1] };
      }
    }

    if (z.string().email().safeParse(line.toLowerCase()).success) {
      return { email: line.toLowerCase() };
    }
    return { rollNumber: line };
  });
}

export async function addStudentsToClassAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "classes.manage",
    z.object({
      classId: z.string().uuid(),
      text: z.string().optional(),
    }),
    form,
    async (user, input) => {
      const [cls] = await db
        .select({ id: classGroups.id, departmentId: classGroups.departmentId, name: classGroups.name })
        .from(classGroups)
        .where(and(eq(classGroups.id, input.classId), eq(classGroups.institutionId, user.institutionId)))
        .limit(1);

      if (!cls) return { ok: false, error: "Class not found." };
      await assertDepartmentScope(user, cls.departmentId);

      const file = form.get("file");
      const text = file instanceof File && file.size ? await file.text() : String(input.text ?? "");
      const students = parseStudentRows(text);

      if (!students.length) {
        return { ok: false, error: "Paste emails/roll numbers or upload a CSV file with at least one student." };
      }

      const report = await addStudentsToClass(user.institutionId, input.classId, students);
      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "class.students_add",
        entityType: "class_group",
        entityId: input.classId,
        metadata: { added: report.added, existing: report.existing, skipped: report.skipped.length },
      });

      const msg = `Added ${report.added + report.existing} student(s) (${report.added} new accounts created). Member list and course enrollments synced.`;
      return done(`/admin/classes/${input.classId}`, msg);
    },
  );
}

export async function removeStudentFromClassAction(classId: string, userId: string): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "classes.manage");

    const [cls] = await db
      .select({ id: classGroups.id, departmentId: classGroups.departmentId })
      .from(classGroups)
      .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, user.institutionId)))
      .limit(1);

    if (!cls) return { ok: false, error: "Class not found." };
    await assertDepartmentScope(user, cls.departmentId);

    await removeStudentFromClass(user.institutionId, classId, userId);
    await audit({
      institutionId: user.institutionId,
      actorId: user.id,
      action: "class.student_remove",
      entityType: "class_group",
      entityId: classId,
      metadata: { userId },
    });

    return done(`/admin/classes/${classId}`, "Student removed from class and dropped from linked courses.");
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Could not remove student." };
  }
}

/* --------------------------- Course Offerings --------------------------- */

export async function linkCourseOfferingAction(_p: ActionResult | undefined, form: Form) {
  return guarded(
    "classes.manage",
    z.object({
      classId: z.string().uuid(),
      offeringId: z.string().uuid("Select a course offering"),
    }),
    form,
    async (user, input) => {
      const [cls] = await db
        .select({ id: classGroups.id, departmentId: classGroups.departmentId })
        .from(classGroups)
        .where(and(eq(classGroups.id, input.classId), eq(classGroups.institutionId, user.institutionId)))
        .limit(1);

      if (!cls) return { ok: false, error: "Class not found." };
      await assertDepartmentScope(user, cls.departmentId);

      const result = await linkCourseOfferingToClass(user.institutionId, input.classId, input.offeringId);
      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "class.offering_link",
        entityType: "class_group",
        entityId: input.classId,
        metadata: { offeringId: input.offeringId, enrolledMembers: result.enrolledCount },
      });

      return done(`/admin/classes/${input.classId}`, `Course linked. Enrolled ${result.enrolledCount} class member(s).`);
    },
  );
}

export async function unlinkCourseOfferingAction(classId: string, offeringId: string): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "classes.manage");

    const [cls] = await db
      .select({ id: classGroups.id, departmentId: classGroups.departmentId })
      .from(classGroups)
      .where(and(eq(classGroups.id, classId), eq(classGroups.institutionId, user.institutionId)))
      .limit(1);

    if (!cls) return { ok: false, error: "Class not found." };
    await assertDepartmentScope(user, cls.departmentId);

    await unlinkCourseOfferingFromClass(user.institutionId, classId, offeringId);
    await audit({
      institutionId: user.institutionId,
      actorId: user.id,
      action: "class.offering_unlink",
      entityType: "class_group",
      entityId: classId,
      metadata: { offeringId },
    });

    return done(`/admin/classes/${classId}`, "Course unlinked from class.");
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Could not unlink course." };
  }
}

/* -------------------------- CSV Import Extension -------------------------- */

/**
 * Extended CSV Import handling students and faculty.
 * For students: supports optional branch, semester, section columns.
 * It creates or reuses the class, adds the student, and enrolls them into linked courses.
 */
export async function extendedImportListAction(
  _p: ActionResult<ImportUsersReport> | undefined,
  form: Form,
): Promise<ActionResult<ImportUsersReport>> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "users.manage");

    const kind = z.enum(["students", "faculty"]).parse(form.get("kind"));
    const file = form.get("file");
    const text = file instanceof File && file.size ? await file.text() : String(form.get("text") ?? "");
    if (text.length > 2_000_000) return { ok: false, error: "File too large (2 MB max)." };

    const scopedDeptId = await getScopedDepartmentId(user);
    const formOfferingId = form.get("offeringId") ? String(form.get("offeringId")) : undefined;

    const report = await importUsersAndClasses({
      institutionId: user.institutionId,
      kind,
      text,
      offeringId: formOfferingId,
      scopedDepartmentId: scopedDeptId,
    });

    await audit({
      institutionId: user.institutionId,
      actorId: user.id,
      action: `import.${kind}`,
      entityType: "import",
      metadata: { ...report, skippedCount: report.skipped.length },
    });

    revalidatePath("/admin/users");
    revalidatePath("/admin/classes");

    const classMsg = report.classesCreated > 0 ? ` (${report.classesCreated} new class groups created)` : "";
    return {
      ok: true,
      data: report,
      message: `Imported ${report.created + report.existing} ${kind}${classMsg}. ${report.skipped.length ? `${report.skipped.length} row(s) skipped.` : ""}`,
    };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Invalid input" };
    console.error(err);
    return { ok: false, error: "Import failed. Please verify CSV columns." };
  }
}

/* ------------------------------- Invitations ------------------------------ */

export async function inviteUserAction(_p: ActionResult | undefined, form: Form): Promise<ActionResult> {
  return guarded(
    "users.manage",
    z.object({
      email: z.string().trim().email("Enter a valid email"),
      role: z.string().min(1, "Select a role"),
      departmentId: optUuid,
      classGroupId: optUuid,
    }),
    form,
    async (user, input) => {
      if (input.departmentId) {
        await assertDepartmentScope(user, input.departmentId);
      }

      // Check if user already exists
      const [existing] = await db
        .select({ id: users.id, institutionId: users.institutionId })
        .from(users)
        .where(sql`lower(${users.email}) = ${input.email.toLowerCase()}`)
        .limit(1);

      if (existing) {
        return { ok: false, error: "An account with this email address already exists." };
      }

      // Try Agent C's createInvitation service if available
      try {
        const invService: any = await import("@lecturelens/core/services/invitations" as any);
        if (typeof invService.createInvitation === "function") {
          await invService.createInvitation({
            institutionId: user.institutionId,
            email: input.email.toLowerCase(),
            roleKey: input.role,
            departmentId: input.departmentId ?? null,
            classGroupId: input.classGroupId ?? null,
            invitedById: user.id,
          });
          return done("/admin/users", `Invitation sent to ${input.email}.`);
        }
      } catch {
        // Graceful fallback inserting into invitations table
      }

      const rawToken = randomBytes(32).toString("base64url");
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000);

      await db.insert(invitations).values({
        institutionId: user.institutionId,
        email: input.email.toLowerCase(),
        roleKey: input.role,
        departmentId: input.departmentId ?? null,
        classGroupId: input.classGroupId ?? null,
        tokenHash,
        expiresAt,
        invitedById: user.id,
      });

      await audit({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "invitation.create",
        entityType: "invitation",
        metadata: { email: input.email, role: input.role, departmentId: input.departmentId },
      });

      return done("/admin/users", `Invitation created for ${input.email}.`);
    },
  );
}
