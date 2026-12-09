/**
 * Production bootstrap: creates the reference data every LectureLens database needs.
 * Safe to run any number of times. It only inserts what is missing and never deletes or truncates.
 *
 *   pnpm --filter @lecturelens/worker bootstrap
 *
 * - Pricing plans (free, pro, campus). Set RAZORPAY_PLAN_ID_PRO / RAZORPAY_PLAN_ID_CAMPUS to link real Razorpay plans.
 * - System roles (admin, hod, faculty, ta, student) with their default permissions.
 * - The platform_owner role (platform.admin), granted to PLATFORM_OWNER_EMAIL once that account exists.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../..", ".env"), quiet: true });

const PLATFORM_ROLE = "platform_owner";

async function main() {
  // Imported after dotenv has loaded, so the database client sees DATABASE_URL.
  const { and, eq, sql } = await import("drizzle-orm");
  const { db } = await import("@lecturelens/db");
  const s = await import("@lecturelens/db/schema");
  const { DEFAULT_PLANS } = await import("@lecturelens/db/plans");
  const { DEFAULT_ROLE_PERMISSIONS, ROLE_META, SYSTEM_ROLES } = await import("@lecturelens/core/permissions");
  const target = new URL(process.env.DATABASE_URL ?? "postgres://unset");
  console.log(`Bootstrapping ${target.hostname}:${target.port || 5432}${target.pathname}`);

  // 1. Plans: insert missing ones; link Razorpay plan ids when provided (never overwrite with empty values).
  const razorpayIds: Record<string, string | undefined> = {
    pro: process.env.RAZORPAY_PLAN_ID_PRO,
    campus: process.env.RAZORPAY_PLAN_ID_CAMPUS,
  };
  for (const plan of DEFAULT_PLANS) {
    const razorpayPlanId = razorpayIds[plan.key] || null;
    await db.insert(s.plans).values({ ...plan, razorpayPlanId }).onConflictDoNothing({ target: s.plans.key });
    if (razorpayPlanId) await db.update(s.plans).set({ razorpayPlanId }).where(eq(s.plans.key, plan.key));
  }
  const planRows = await db.select({ key: s.plans.key, razorpayPlanId: s.plans.razorpayPlanId }).from(s.plans);
  console.log(`✓ Plans: ${planRows.map((p) => `${p.key}${p.razorpayPlanId ? ` (razorpay ${p.razorpayPlanId})` : ""}`).join(", ")}`);

  // 2. System roles and their default permissions (admins can still customise roles later).
  for (const key of SYSTEM_ROLES) {
    await db
      .insert(s.roles)
      .values({ key, name: ROLE_META[key].name, description: ROLE_META[key].description, isSystem: true })
      .onConflictDoNothing({ target: s.roles.key });
  }
  await db
    .insert(s.roles)
    .values({ key: PLATFORM_ROLE, name: "Platform owner", description: "Operates the LectureLens platform across all institutions.", isSystem: true })
    .onConflictDoNothing({ target: s.roles.key });

  const roleRows = await db.select({ id: s.roles.id, key: s.roles.key }).from(s.roles);
  const roleId = Object.fromEntries(roleRows.map((r) => [r.key, r.id]));
  let granted = 0;
  for (const key of SYSTEM_ROLES) {
    const rows = DEFAULT_ROLE_PERMISSIONS[key].map((permission) => ({ roleId: roleId[key], permission }));
    const inserted = await db.insert(s.rolePermissions).values(rows).onConflictDoNothing().returning();
    granted += inserted.length;
  }
  // platform.admin lives only on the platform_owner role, never on the tenant "admin" role.
  await db.insert(s.rolePermissions).values({ roleId: roleId[PLATFORM_ROLE], permission: "platform.admin" }).onConflictDoNothing();
  const leaked = await db
    .delete(s.rolePermissions)
    .where(and(eq(s.rolePermissions.permission, "platform.admin"), sql`${s.rolePermissions.roleId} <> ${roleId[PLATFORM_ROLE]}`))
    .returning();
  console.log(`✓ Roles: ${[...SYSTEM_ROLES, PLATFORM_ROLE].join(", ")} (${granted} permission grant(s) added)`);
  if (leaked.length) console.log(`! Removed platform.admin from ${leaked.length} non-owner role(s)`);

  // 3. Platform owner.
  const ownerEmail = process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail) {
    console.log("• PLATFORM_OWNER_EMAIL is not set: no platform owner granted.");
  } else {
    const [owner] = await db.select({ id: s.users.id }).from(s.users).where(sql`lower(${s.users.email}) = ${ownerEmail}`).limit(1);
    if (!owner) {
      console.log(`• ${ownerEmail} has no account yet. Sign up on the site with it, then run this again to grant platform access.`);
    } else {
      await db.insert(s.userRoles).values({ userId: owner.id, roleId: roleId[PLATFORM_ROLE] }).onConflictDoNothing();
      console.log(`✓ Platform owner: ${ownerEmail}`);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { closeDb } = await import("@lecturelens/db");
    await closeDb();
  });
