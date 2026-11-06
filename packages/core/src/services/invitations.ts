import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  classGroupMembers,
  classGroupOfferings,
  classGroups,
  courseEnrollments,
  departments,
  institutions,
  invitations,
  oauthAccounts,
  roles,
  userProfiles,
  userRoles,
  users,
} from "@lecturelens/db/schema";
import { hashPassword, passwordPolicy } from "../auth/password";
import { createSession, hashToken } from "../auth/session";
import { audit } from "../audit";
import { env } from "../env";
import { AppError } from "../errors";
import { emailLayout, queueEmail } from "./mail";
import { assertWithinLimits } from "./limits";

export type CreateInvitationInput = {
  institutionId: string;
  invitedById: string;
  email: string;
  roleKey: string;
  departmentId?: string | null;
  classGroupId?: string | null;
  expiresInDays?: number;
};

export async function createInvitation(input: CreateInvitationInput, meta?: { ip?: string | null }) {
  const email = input.email.toLowerCase().trim();
  if (!email || !email.includes("@")) {
    throw new AppError("VALIDATION", "A valid email address is required.");
  }

  // Verify institution exists
  const [institution] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.id, input.institutionId))
    .limit(1);

  if (!institution) {
    throw new AppError("NOT_FOUND", "Institution not found.");
  }

  // Check if user is already an active member of this institution
  const [existingUser] = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(and(eq(users.institutionId, input.institutionId), sql`lower(${users.email}) = ${email}`))
    .limit(1);

  if (existingUser && existingUser.status === "active") {
    throw new AppError("CONFLICT", "User is already an active member of this institution.");
  }

  // Check if role exists
  const [role] = await db
    .select()
    .from(roles)
    .where(eq(roles.key, input.roleKey))
    .limit(1);

  if (!role) {
    throw new AppError("VALIDATION", `Invalid role: ${input.roleKey}`);
  }

  await assertWithinLimits(input.institutionId, "seats", 1);

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresInDays = input.expiresInDays ?? 7;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  const [invitation] = await db
    .insert(invitations)
    .values({
      institutionId: input.institutionId,
      email,
      roleKey: input.roleKey,
      departmentId: input.departmentId ?? null,
      classGroupId: input.classGroupId ?? null,
      tokenHash,
      expiresAt,
      invitedById: input.invitedById,
    })
    .returning();

  // Send invitation email
  const inviteUrl = `${env().APP_URL}/invite/${rawToken}`;
  const roleName = role.name || input.roleKey;
  const emailHtml = emailLayout({
    brand: env().APP_NAME,
    institution: institution.name,
    heading: `Join ${institution.name} on ${env().APP_NAME}`,
    bodyHtml: `<p>You have been invited to join <strong>${institution.name}</strong> as a <strong>${roleName}</strong>.</p>
<p>LectureLens allows you to access lectures, study notes, smart board summaries, and quizzes created for your courses.</p>`,
    cta: {
      href: inviteUrl,
      label: "Accept Invitation",
    },
    footer: `This invitation link will expire in ${expiresInDays} days. If you did not expect this invitation, you can ignore this email.`,
  });

  await queueEmail({
    institutionId: institution.id,
    to: email,
    subject: `Invitation to join ${institution.name} on ${env().APP_NAME}`,
    html: emailHtml,
    text: `You have been invited to join ${institution.name} as a ${roleName} on ${env().APP_NAME}.\n\nAccept your invitation here:\n${inviteUrl}\n\nThis invitation expires in ${expiresInDays} days.`,
    kind: "invitation",
    relatedId: invitation.id,
  });

  await audit({
    institutionId: input.institutionId,
    actorId: input.invitedById,
    action: "invitation.create",
    entityType: "invitation",
    entityId: invitation.id,
    ip: meta?.ip,
    metadata: {
      email,
      roleKey: input.roleKey,
      departmentId: input.departmentId,
      classGroupId: input.classGroupId,
    },
  });

  return {
    id: invitation.id,
    token: rawToken,
    email,
    roleKey: input.roleKey,
    expiresAt,
  };
}

export async function getInvitationByToken(rawToken: string) {
  if (!rawToken || rawToken.trim().length === 0) return null;
  const tokenHash = hashToken(rawToken.trim());

  const [row] = await db
    .select({
      invitation: invitations,
      institution: institutions,
      department: departments,
      classGroup: classGroups,
      role: roles,
    })
    .from(invitations)
    .innerJoin(institutions, eq(institutions.id, invitations.institutionId))
    .leftJoin(departments, eq(departments.id, invitations.departmentId))
    .leftJoin(classGroups, eq(classGroups.id, invitations.classGroupId))
    .leftJoin(roles, eq(roles.key, invitations.roleKey))
    .where(
      and(
        eq(invitations.tokenHash, tokenHash),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!row) return null;

  return {
    id: row.invitation.id,
    email: row.invitation.email,
    roleKey: row.invitation.roleKey,
    roleName: row.role?.name ?? row.invitation.roleKey,
    departmentId: row.invitation.departmentId,
    departmentName: row.department?.name ?? null,
    departmentCode: row.department?.code ?? null,
    classGroupId: row.invitation.classGroupId,
    classGroupName: row.classGroup?.name ?? null,
    institution: {
      id: row.institution.id,
      name: row.institution.name,
      slug: row.institution.slug,
      brandColor: row.institution.brandColor,
    },
    expiresAt: row.invitation.expiresAt,
  };
}

type AcceptInvitationOptions = {
  password?: string;
  displayName?: string;
  oauth?: {
    provider: string;
    providerAccountId: string;
  };
};

export async function acceptInvitation(
  rawToken: string,
  opts: AcceptInvitationOptions,
  meta?: { ip?: string | null; userAgent?: string | null },
) {
  const invite = await getInvitationByToken(rawToken);
  if (!invite) {
    throw new AppError("NOT_FOUND", "This invitation link is invalid or has expired.");
  }

  if (opts.password && !passwordPolicy.check(opts.password)) {
    throw new AppError("VALIDATION", passwordPolicy.describe);
  }

  return await db.transaction(async (tx) => {
    // 1. Check if user already exists
    const [existing] = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${invite.email.toLowerCase()}`)
      .limit(1);

    let userId: string;

    if (existing) {
      if (existing.institutionId !== invite.institution.id) {
        throw new AppError("CONFLICT", "This email is registered to a different institution.");
      }
      userId = existing.id;

      // Update password if supplied and user had none
      if (opts.password && !existing.passwordHash) {
        const hash = await hashPassword(opts.password);
        await tx.update(users).set({ passwordHash: hash }).where(eq(users.id, userId));
      }

      // Update profile with department / class if missing
      await tx
        .update(userProfiles)
        .set({
          departmentId: invite.departmentId ?? undefined,
          classGroupId: invite.classGroupId ?? undefined,
        })
        .where(eq(userProfiles.userId, userId));
    } else {
      // Create user
      await assertWithinLimits(invite.institution.id, "seats", 1);
      const passwordHash = opts.password ? await hashPassword(opts.password) : null;
      const [newUser] = await tx
        .insert(users)
        .values({
          institutionId: invite.institution.id,
          email: invite.email.toLowerCase(),
          passwordHash,
          status: "active",
        })
        .returning();

      userId = newUser.id;

      // Create profile
      const displayName = opts.displayName?.trim() || invite.email.split("@")[0] || "User";
      await tx.insert(userProfiles).values({
        userId,
        displayName,
        departmentId: invite.departmentId ?? null,
        classGroupId: invite.classGroupId ?? null,
      });
    }

    // 2. Assign role
    const [role] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, invite.roleKey))
      .limit(1);

    if (role) {
      await tx
        .insert(userRoles)
        .values({ userId, roleId: role.id })
        .onConflictDoNothing();
    }

    // 3. Link OAuth account if accepting via OAuth
    if (opts.oauth) {
      await tx
        .insert(oauthAccounts)
        .values({
          userId,
          provider: opts.oauth.provider,
          providerAccountId: opts.oauth.providerAccountId,
        })
        .onConflictDoNothing();
    }

    // 4. If class group specified, add to class group and auto-enroll into class courses
    if (invite.classGroupId) {
      await tx
        .insert(classGroupMembers)
        .values({
          groupId: invite.classGroupId,
          userId,
        })
        .onConflictDoNothing();

      // Check linked offerings for this class group
      const offerings = await tx
        .select({ offeringId: classGroupOfferings.offeringId })
        .from(classGroupOfferings)
        .where(eq(classGroupOfferings.groupId, invite.classGroupId));

      for (const off of offerings) {
        await tx
          .insert(courseEnrollments)
          .values({
            offeringId: off.offeringId,
            userId,
            status: "active",
          })
          .onConflictDoNothing();
      }
    }

    // 5. Mark invitation as accepted
    await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(invitations.id, invite.id));

    // 6. Audit
    await audit(
      {
        institutionId: invite.institution.id,
        actorId: userId,
        action: "invitation.accept",
        entityType: "invitation",
        entityId: invite.id,
        ip: meta?.ip,
        metadata: {
          roleKey: invite.roleKey,
          viaOAuth: Boolean(opts.oauth),
        },
      },
      tx,
    );

    // 7. Create session
    const session = await createSession(userId, {
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });

    return {
      userId,
      roleKey: invite.roleKey,
      institution: invite.institution,
      session,
    };
  });
}

export async function listInvitations(institutionId: string) {
  return await db
    .select({
      id: invitations.id,
      email: invitations.email,
      roleKey: invitations.roleKey,
      departmentId: invitations.departmentId,
      departmentName: departments.name,
      classGroupId: invitations.classGroupId,
      classGroupName: classGroups.name,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      createdAt: invitations.createdAt,
    })
    .from(invitations)
    .leftJoin(departments, eq(departments.id, invitations.departmentId))
    .leftJoin(classGroups, eq(classGroups.id, invitations.classGroupId))
    .where(eq(invitations.institutionId, institutionId))
    .orderBy(sql`${invitations.createdAt} DESC`);
}

export async function revokeInvitation(invitationId: string, institutionId: string) {
  await db
    .delete(invitations)
    .where(and(eq(invitations.id, invitationId), eq(invitations.institutionId, institutionId)));
}
