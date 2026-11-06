import "server-only";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { institutions, roles, userProfiles, userRoles, users } from "@lecturelens/db/schema";
import { hashPassword, passwordPolicy } from "../auth/password";
import { audit } from "../audit";
import { AppError } from "../errors";
import { assertWithinLimits } from "./limits";

export { acceptInvitation } from "./invitations";

export type SelfServeSignupInput = {
  collegeName: string;
  adminName: string;
  email: string;
  password: string;
};

export function slugifyCollege(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "college";
}

export async function selfServeSignup(input: SelfServeSignupInput, meta?: { ip?: string | null }) {
  const collegeName = input.collegeName.trim();
  const adminName = input.adminName.trim();
  const email = input.email.toLowerCase().trim();
  const password = input.password;

  if (collegeName.length < 2) {
    throw new AppError("VALIDATION", "College name must be at least 2 characters.");
  }
  if (adminName.length < 2) {
    throw new AppError("VALIDATION", "Admin name must be at least 2 characters.");
  }
  if (!email.includes("@")) {
    throw new AppError("VALIDATION", "Please enter a valid email address.");
  }
  if (!passwordPolicy.check(password)) {
    throw new AppError("VALIDATION", passwordPolicy.describe);
  }

  // Check if user already exists
  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (existingUser) {
    throw new AppError("CONFLICT", "An account with this email already exists. Please sign in instead.");
  }

  // Determine unique slug
  let slug = slugifyCollege(collegeName);
  const [existingSlug] = await db
    .select({ id: institutions.id })
    .from(institutions)
    .where(eq(institutions.slug, slug))
    .limit(1);

  if (existingSlug) {
    slug = `${slug}-${randomBytes(3).toString("hex")}`;
  }

  const passwordHash = await hashPassword(password);
  const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000); // 14-day trial on Pro limits

  // Execute in transaction
  return await db.transaction(async (tx) => {
    // 1. Create institution with 14-day trial on Pro limits
    const [institution] = await tx
      .insert(institutions)
      .values({
        name: collegeName,
        slug,
        plan: "pro",
        status: "trial",
        trialEndsAt,
        seatLimit: 150,
        aiMinutesLimit: 1800,
      })
      .returning();

    // 2. Create admin user
    await assertWithinLimits(institution.id, "seats", 1);
    const [user] = await tx
      .insert(users)
      .values({
        institutionId: institution.id,
        email,
        passwordHash,
        status: "active",
      })
      .returning();

    // 3. Create user profile
    await tx.insert(userProfiles).values({
      userId: user.id,
      displayName: adminName,
    });

    // 4. Assign admin role
    const [adminRole] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "admin"))
      .limit(1);

    if (adminRole) {
      await tx.insert(userRoles).values({
        userId: user.id,
        roleId: adminRole.id,
      });
    }

    // 5. Audit log
    await audit(
      {
        institutionId: institution.id,
        actorId: user.id,
        action: "institution.signup",
        entityType: "institution",
        entityId: institution.id,
        ip: meta?.ip,
        metadata: {
          plan: "pro",
          trialDays: 14,
        },
      },
      tx,
    );

    return {
      institution,
      user,
    };
  });
}
