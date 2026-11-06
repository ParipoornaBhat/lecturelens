import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { institutions, plans, usageCounters, users } from "@lecturelens/db/schema";
import { AppError, notFound } from "../errors";
import { formatBytes } from "../format";

export type LimitKind = "seats" | "ai_minutes" | "storage";

export const DEFAULT_STORAGE_LIMITS: Record<string, number> = {
  free: 5 * 1024 * 1024 * 1024, // 5 GB
  pro: 50 * 1024 * 1024 * 1024, // 50 GB
  campus: 500 * 1024 * 1024 * 1024, // 500 GB
};

export function getCurrentMonthKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Checks if the institution is within its plan limits for the requested resource kind.
 * Throws a friendly AppError with an upgrade link if any limit is exceeded or
 * if the account is expired/suspended.
 */
export async function assertWithinLimits(
  institutionId: string,
  kind: LimitKind,
  quantityToAdd: number = 1,
): Promise<{ ok: true; current: number; limit: number }> {
  const [inst] = await db
    .select({
      id: institutions.id,
      plan: institutions.plan,
      status: institutions.status,
      trialEndsAt: institutions.trialEndsAt,
      seatLimit: institutions.seatLimit,
      aiMinutesLimit: institutions.aiMinutesLimit,
    })
    .from(institutions)
    .where(eq(institutions.id, institutionId))
    .limit(1);

  if (!inst) throw notFound("Institution");

  if (inst.status === "suspended") {
    throw new AppError(
      "FORBIDDEN",
      "This institution account has been suspended. Please contact support to restore access.",
      { kind, code: "INSTITUTION_SUSPENDED", upgradeUrl: "/admin/billing" },
    );
  }

  const isTrialExpired =
    inst.status === "trial" && inst.trialEndsAt ? new Date() > new Date(inst.trialEndsAt) : false;

  if (isTrialExpired || inst.status === "cancelled" || inst.status === "past_due") {
    throw new AppError(
      "FORBIDDEN",
      "Your trial or subscription has ended. Upgrade your plan at /admin/billing to continue using LectureLens.",
      { kind, code: "SUBSCRIPTION_REQUIRED", upgradeUrl: "/admin/billing" },
    );
  }

  // Get plan defaults if limits are not set specifically on the institution
  const [plan] = await db
    .select({
      key: plans.key,
      seatLimit: plans.seatLimit,
      aiMinutesLimit: plans.aiMinutesLimit,
    })
    .from(plans)
    .where(eq(plans.key, inst.plan))
    .limit(1);

  const effectiveSeatLimit = inst.seatLimit ?? plan?.seatLimit ?? 50;
  const effectiveAiMinutesLimit = inst.aiMinutesLimit ?? plan?.aiMinutesLimit ?? 300;
  const effectiveStorageBytes = DEFAULT_STORAGE_LIMITS[inst.plan] ?? DEFAULT_STORAGE_LIMITS.free;

  const monthKey = getCurrentMonthKey();
  const [usage] = await db
    .select()
    .from(usageCounters)
    .where(and(eq(usageCounters.institutionId, institutionId), eq(usageCounters.month, monthKey)))
    .limit(1);

  if (kind === "seats") {
    const [seatCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.institutionId, institutionId), inArray(users.status, ["active", "invited"])));

    const currentSeats = seatCount?.count ?? 0;
    if (currentSeats + quantityToAdd > effectiveSeatLimit) {
      throw new AppError(
        "FORBIDDEN",
        `Seat limit reached (${currentSeats}/${effectiveSeatLimit} active users). Upgrade your plan at /admin/billing to add more members.`,
        { kind: "seats", current: currentSeats, limit: effectiveSeatLimit, upgradeUrl: "/admin/billing" },
      );
    }
    return { ok: true, current: currentSeats, limit: effectiveSeatLimit };
  }

  if (kind === "ai_minutes") {
    const audioSeconds = usage?.audioSeconds ?? 0;
    const currentMinutes = Math.ceil(audioSeconds / 60);
    if (currentMinutes + quantityToAdd > effectiveAiMinutesLimit) {
      throw new AppError(
        "FORBIDDEN",
        `Monthly AI audio limit reached (${currentMinutes}/${effectiveAiMinutesLimit} minutes used this month). Upgrade your plan at /admin/billing for more transcription hours.`,
        { kind: "ai_minutes", current: currentMinutes, limit: effectiveAiMinutesLimit, upgradeUrl: "/admin/billing" },
      );
    }
    return { ok: true, current: currentMinutes, limit: effectiveAiMinutesLimit };
  }

  if (kind === "storage") {
    const currentBytes = usage?.storageBytes ?? 0;
    if (currentBytes + quantityToAdd > effectiveStorageBytes) {
      throw new AppError(
        "FORBIDDEN",
        `Storage limit reached (${formatBytes(currentBytes)} / ${formatBytes(effectiveStorageBytes)} used). Upgrade your plan at /admin/billing for more storage.`,
        { kind: "storage", current: currentBytes, limit: effectiveStorageBytes, upgradeUrl: "/admin/billing" },
      );
    }
    return { ok: true, current: currentBytes, limit: effectiveStorageBytes };
  }

  return { ok: true, current: 0, limit: 0 };
}

/**
 * Returns comprehensive usage statistics and limit meters for the institution admin billing dashboard.
 */
export async function getInstitutionLimitsAndUsage(institutionId: string) {
  const [inst] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.id, institutionId))
    .limit(1);

  if (!inst) throw notFound("Institution");

  const [plan] = await db
    .select()
    .from(plans)
    .where(eq(plans.key, inst.plan))
    .limit(1);

  const monthKey = getCurrentMonthKey();
  const [usage] = await db
    .select()
    .from(usageCounters)
    .where(and(eq(usageCounters.institutionId, institutionId), eq(usageCounters.month, monthKey)))
    .limit(1);

  const [seatCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.institutionId, institutionId), inArray(users.status, ["active", "invited"])));

  const currentSeats = seatCount?.count ?? 0;
  const effectiveSeatLimit = inst.seatLimit ?? plan?.seatLimit ?? 50;

  const audioSeconds = usage?.audioSeconds ?? 0;
  const currentAiMinutes = Math.ceil(audioSeconds / 60);
  const effectiveAiMinutesLimit = inst.aiMinutesLimit ?? plan?.aiMinutesLimit ?? 300;

  const currentStorageBytes = usage?.storageBytes ?? 0;
  const effectiveStorageBytes = DEFAULT_STORAGE_LIMITS[inst.plan] ?? DEFAULT_STORAGE_LIMITS.free;

  const isTrial = inst.status === "trial";
  const now = new Date();
  const trialEndsAt = inst.trialEndsAt ? new Date(inst.trialEndsAt) : null;
  const isTrialExpired = isTrial && trialEndsAt ? now > trialEndsAt : false;
  const daysLeftInTrial =
    isTrial && trialEndsAt && !isTrialExpired
      ? Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / (24 * 3600 * 1000)))
      : 0;

  return {
    institution: {
      id: inst.id,
      name: inst.name,
      plan: inst.plan,
      status: inst.status,
      trialEndsAt: inst.trialEndsAt,
      isTrial,
      isTrialExpired,
      daysLeftInTrial,
      gstin: inst.gstin,
      billingAddress: inst.billingAddress,
    },
    plan: plan ?? {
      key: inst.plan,
      name: inst.plan === "campus" ? "Campus Enterprise" : inst.plan === "pro" ? "Department Pro" : "Free Trial",
      priceInrPaise: inst.plan === "campus" ? 1999900 : inst.plan === "pro" ? 499900 : 0,
      interval: "month",
      seatLimit: effectiveSeatLimit,
      aiMinutesLimit: effectiveAiMinutesLimit,
      features: [],
    },
    meters: {
      seats: {
        current: currentSeats,
        limit: effectiveSeatLimit,
        percentage: Math.min(100, Math.round((currentSeats / Math.max(1, effectiveSeatLimit)) * 100)),
        isExceeded: currentSeats >= effectiveSeatLimit,
      },
      aiMinutes: {
        current: currentAiMinutes,
        limit: effectiveAiMinutesLimit,
        percentage: Math.min(100, Math.round((currentAiMinutes / Math.max(1, effectiveAiMinutesLimit)) * 100)),
        isExceeded: currentAiMinutes >= effectiveAiMinutesLimit,
      },
      storage: {
        currentBytes: currentStorageBytes,
        limitBytes: effectiveStorageBytes,
        currentFormatted: formatBytes(currentStorageBytes),
        limitFormatted: formatBytes(effectiveStorageBytes),
        percentage: Math.min(100, Math.round((currentStorageBytes / Math.max(1, effectiveStorageBytes)) * 100)),
        isExceeded: currentStorageBytes >= effectiveStorageBytes,
      },
    },
    rawCounters: {
      month: monthKey,
      audioSeconds,
      aiRuns: usage?.aiRuns ?? 0,
      ocrPages: usage?.ocrPages ?? 0,
      storageBytes: currentStorageBytes,
    },
  };
}
