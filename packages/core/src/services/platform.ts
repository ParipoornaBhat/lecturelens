import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@lecturelens/db";
import {
  contactLeads,
  institutions,
  invoices,
  plans,
  rolePermissions,
  roles,
  subscriptions,
  usageCounters,
  userProfiles,
  userRoles,
  users,
} from "@lecturelens/db/schema";
import {
  createSession,
  getCurrentUser,
  IMPERSONATION_RETURN_COOKIE,
  IMPERSONATION_TTL_MS,
  requestMeta,
  SESSION_COOKIE,
  setSessionCookie,
} from "../auth/session";
import { AppError, notFound } from "../errors";
import { getCurrentMonthKey } from "./limits";

/**
 * Lists all institutions with tenant metrics, usage meters, and MRR.
 */
export async function listTenantsWithMetrics() {
  const allInstitutions = await db
    .select()
    .from(institutions)
    .orderBy(desc(institutions.createdAt));

  const monthKey = getCurrentMonthKey();

  // Load all current-month usage counters
  const usages = await db
    .select()
    .from(usageCounters)
    .where(eq(usageCounters.month, monthKey));

  const usageByInst = new Map(usages.map((u) => [u.institutionId, u]));

  // Load active subscriptions
  const subs = await db.select().from(subscriptions);
  const subByInst = new Map(subs.map((s) => [s.institutionId, s]));

  // Load seat counts per institution
  const seatCounts = await db
    .select({
      institutionId: users.institutionId,
      count: sql<number>`count(*)::int`,
    })
    .from(users)
    .where(inArray(users.status, ["active", "invited"]))
    .groupBy(users.institutionId);

  const seatsByInst = new Map(seatCounts.map((s) => [s.institutionId, s.count]));

  // Plans lookup for MRR
  const allPlans = await db.select().from(plans);
  const planMap = new Map(allPlans.map((p) => [p.key, p]));

  let totalMrrPaise = 0;
  let totalSeats = 0;
  let activeTenants = 0;
  let trialTenants = 0;

  const tenants = allInstitutions.map((inst) => {
    const seats = seatsByInst.get(inst.id) ?? 0;
    const usage = usageByInst.get(inst.id);
    const sub = subByInst.get(inst.id);
    const plan = planMap.get(inst.plan);

    // Calculate MRR: Paid active plans contribute their monthly price
    let mrrPaise = 0;
    if (inst.status === "active" && plan && plan.priceInrPaise > 0) {
      mrrPaise = plan.priceInrPaise;
    }

    totalMrrPaise += mrrPaise;
    totalSeats += seats;
    if (inst.status === "active") activeTenants++;
    if (inst.status === "trial") trialTenants++;

    const audioSeconds = usage?.audioSeconds ?? 0;
    const aiMinutesUsed = Math.ceil(audioSeconds / 60);

    return {
      id: inst.id,
      name: inst.name,
      slug: inst.slug,
      plan: inst.plan,
      planName: plan?.name ?? inst.plan,
      status: inst.status,
      trialEndsAt: inst.trialEndsAt,
      seatsUsed: seats,
      seatLimit: inst.seatLimit,
      aiMinutesUsed,
      aiMinutesLimit: inst.aiMinutesLimit,
      storageBytes: usage?.storageBytes ?? 0,
      mrrInr: mrrPaise / 100,
      createdAt: inst.createdAt,
      subscriptionStatus: sub?.status ?? null,
    };
  });

  return {
    metrics: {
      totalTenants: allInstitutions.length,
      activeTenants,
      trialTenants,
      totalMrrInr: totalMrrPaise / 100,
      totalSeats,
    },
    tenants,
  };
}

/**
 * Returns full details of a tenant for the platform detail view.
 */
export async function getPlatformTenantDetail(institutionId: string) {
  const [inst] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.id, institutionId))
    .limit(1);

  if (!inst) throw notFound("Tenant institution");

  const [plan] = await db.select().from(plans).where(eq(plans.key, inst.plan)).limit(1);

  const monthKey = getCurrentMonthKey();
  const [usage] = await db
    .select()
    .from(usageCounters)
    .where(and(eq(usageCounters.institutionId, institutionId), eq(usageCounters.month, monthKey)))
    .limit(1);

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.institutionId, institutionId))
    .limit(1);

  const recentInvoices = await db
    .select()
    .from(invoices)
    .where(eq(invoices.institutionId, institutionId))
    .orderBy(desc(invoices.issuedAt))
    .limit(10);

  // Find admins of this institution for impersonation
  const adminUsers = await db
    .select({
      id: users.id,
      email: users.email,
      status: users.status,
      displayName: userProfiles.displayName,
    })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(
      and(
        eq(users.institutionId, institutionId),
        eq(users.status, "active"),
        sql`${roles.key} = 'admin' or ${rolePermissions.permission} = 'admin.access'`,
      ),
    )
    .groupBy(users.id, users.email, users.status, userProfiles.displayName);

  const [seatCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.institutionId, institutionId), inArray(users.status, ["active", "invited"])));

  return {
    institution: inst,
    plan,
    subscription: sub ?? null,
    invoices: recentInvoices,
    usage: usage ?? null,
    seatsUsed: seatCount?.count ?? 0,
    admins: adminUsers,
  };
}

/**
 * Extends the trial of a tenant by the specified number of days.
 */
export async function extendPlatformTenantTrial(institutionId: string, days: number) {
  const [inst] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.id, institutionId))
    .limit(1);

  if (!inst) throw notFound("Tenant institution");

  const currentEnd =
    inst.trialEndsAt && new Date(inst.trialEndsAt) > new Date()
      ? new Date(inst.trialEndsAt)
      : new Date();

  const newTrialEndsAt = new Date(currentEnd.getTime() + days * 24 * 3600 * 1000);

  const [updated] = await db
    .update(institutions)
    .set({
      trialEndsAt: newTrialEndsAt,
      status: "trial",
      updatedAt: new Date(),
    })
    .where(eq(institutions.id, institutionId))
    .returning();

  return updated;
}

/**
 * Changes a tenant's plan directly from the platform console.
 */
export async function updatePlatformTenantPlan(
  institutionId: string,
  planKey: "free" | "pro" | "campus",
) {
  const [plan] = await db.select().from(plans).where(eq(plans.key, planKey)).limit(1);
  if (!plan) throw notFound("Plan");

  const [updated] = await db
    .update(institutions)
    .set({
      plan: planKey,
      seatLimit: plan.seatLimit,
      aiMinutesLimit: plan.aiMinutesLimit,
      updatedAt: new Date(),
    })
    .where(eq(institutions.id, institutionId))
    .returning();

  const [existingSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.institutionId, institutionId))
    .limit(1);

  if (existingSub) {
    await db
      .update(subscriptions)
      .set({ planKey, updatedAt: new Date() })
      .where(eq(subscriptions.id, existingSub.id));
  }

  return updated;
}

/**
 * Updates a tenant's lifecycle status (e.g. suspend or resume).
 */
export async function updatePlatformTenantStatus(
  institutionId: string,
  newStatus: "trial" | "active" | "past_due" | "cancelled" | "suspended",
) {
  const [updated] = await db
    .update(institutions)
    .set({
      status: newStatus,
      updatedAt: new Date(),
    })
    .where(eq(institutions.id, institutionId))
    .returning();

  return updated;
}

/**
 * Lists sales and contact inquiry leads.
 */
export async function listPlatformContactLeads() {
  return db
    .select()
    .from(contactLeads)
    .orderBy(desc(contactLeads.createdAt));
}

/**
 * Opens an institution's admin console in "view as" impersonation mode for platform owners.
 */
export async function startPlatformTenantImpersonation(targetUserId: string) {
  const owner = await getCurrentUser();
  if (!owner) throw new AppError("UNAUTHENTICATED", "Sign in again.");
  if (!owner.permissions.includes("platform.admin")) {
    throw new AppError("FORBIDDEN", "Only platform administrators can impersonate tenants.");
  }

  const [target] = await db
    .select({ id: users.id, email: users.email, status: users.status, institutionId: users.institutionId })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!target) throw notFound("Target user");
  if (target.status !== "active") {
    throw new AppError("FORBIDDEN", "Only active accounts can be viewed.");
  }

  const jar = await cookies();
  const ownerToken = jar.get(SESSION_COOKIE)?.value;
  if (!ownerToken) throw new AppError("UNAUTHENTICATED", "Session missing.");

  const meta = await requestMeta();
  const { token, expiresAt } = await createSession(target.id, meta, {
    impersonatorId: owner.id,
    ttlMs: IMPERSONATION_TTL_MS,
  });

  await setSessionCookie(ownerToken, expiresAt, IMPERSONATION_RETURN_COOKIE);
  await setSessionCookie(token, expiresAt);

  return { ok: true, redirectUrl: "/admin" };
}
